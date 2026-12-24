import { Injectable } from "@nestjs/common";
import { AuditAction, DishKind, OrderItemStatus, OrderStatus, OrderType } from "@prisma/client";
import { BadRequestException, NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { PrismaTransaction } from "../../../../common/prisma";
import { AddOnRepository } from "../../../add-ons/domain/repositories/add-on.repository";
import { CUSTOMER_ERROR_MESSAGES } from "../../../customers/domain/constants";
import { CustomerRepository } from "../../../customers/domain/repositories/customer.repository";
import { AuditLogService } from "../../../audit-logs/application/audit-log.service";
import { DishOffersService } from "../../../dish-offers/application/dish-offers.service";
import { IDishVariant } from "../../../dish-variants/domain/interfaces/dish-variant.interface";
import { DishVariantRepository } from "../../../dish-variants/domain/repositories/dish-variant.repository";
import { DiningSessionRepository } from "../../../dining-sessions/domain/repositories/dining-session.repository";
import { comboLineSnapshot } from "../../domain/utils/combo-line.util";
import { DishRepository } from "../../../dishes/domain/repositories/dish.repository";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { DiningTableRepository } from "../../../tables/domain/repositories/dining-table.repository";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IOrderItemAddOn, IOrderWithItems } from "../../domain/interfaces/order.interface";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { IKitchenTicket } from "../../domain/interfaces/kitchen-ticket.interface";
import { KitchenTicketService } from "../kitchen-ticket.service";
import { UpdateOrderStatusUsecase } from "./update-order-status.usecase";
import { calculateOrderTotals, recalculateOrderTotals } from "../../domain/utils/money.util";
import { deriveOrderStatus, isOrderOpen } from "../../domain/utils/order-status.util";
import { AddOrderItemInput, AddOrderItemsInput } from "../../interfaces/http/validations/add-order-item.validation";

/** Two lines of the same dish are only the same line while their add-on selections match too. */
function sameAddOnSet(existing: IOrderItemAddOn[], requestedIds: string[]): boolean {
  const existingIds = existing.map(addOn => addOn.addOnId).sort();
  const sortedRequested = [...requestedIds].sort();
  return existingIds.length === sortedRequested.length && existingIds.every((id, index) => id === sortedRequested[index]);
}

/**
 * Staff can still adjust a live tab — a guest asked for one more plate — right
 * from the payment sheet. It lands on the table's most recent order *of its
 * currently open visit*, but only while that order is still open itself
 * (§20 below covers per-item detail). Once that order has been settled or
 * cancelled, a new plate is a new round of service, not a correction to a
 * closed-out ticket — so it starts a fresh order instead of reopening the
 * old one, the same way starting completely fresh (see the final paragraph)
 * already does.
 *
 * A table's `tableId` outlives any one visit — a completed order from a visit
 * that ended sessions ago is still "this table's latest order" by timestamp
 * alone, so the lookup is scoped to the open session, never just the table.
 * Otherwise a table seated fresh after sitting empty could silently reopen a
 * stranger's old, already-settled ticket instead of starting a new one.
 *
 * §20 — merging into an existing line only makes sense while the kitchen
 * hasn't touched it yet: bumping the quantity on a line that's already
 * PREPARING/READY/SERVED would silently mark the new unit as already cooked.
 * So a repeat of a dish only merges into a still-PENDING line for it; once
 * that line has started, a second helping gets its own fresh PENDING line —
 * the same way a real kitchen treats a re-order as a new ticket.
 *
 * A table staff just seated (see `StartTableSessionUsecase`) has an open visit
 * but nobody has ordered yet — there is no order to land on, so the first dish
 * starts one instead, the same way a diner's own first checkout would.
 */
@Injectable()
export class AddOrderItemUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly diningTableRepository: DiningTableRepository,
    private readonly diningSessionRepository: DiningSessionRepository,
    private readonly dishRepository: DishRepository,
    private readonly addOnRepository: AddOnRepository,
    private readonly dishVariantRepository: DishVariantRepository,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly customerRepository: CustomerRepository,
    private readonly auditLogService: AuditLogService,
    private readonly kitchenTicketService: KitchenTicketService,
    private readonly updateOrderStatusUsecase: UpdateOrderStatusUsecase,
    private readonly dishOffers: DishOffersService
  ) {}

  async execute(tableId: string, dto: AddOrderItemInput, authEntity: AuthEntity): Promise<IOrderWithItems> {
    return this.executeMany(tableId, [{ ...dto, quantity: 1 }], authEntity);
  }

  /** Several dishes in one send: they share one transaction and one kitchen ticket, not one per unit. */
  async executeMany(tableId: string, lines: AddOrderItemsInput["lines"], authEntity: AuthEntity): Promise<IOrderWithItems> {
    let tickets: IKitchenTicket[] = [];
    let opened = false;
    const result = await this.orderRepository.$transaction(async tx => {
      const table = await this.diningTableRepository.findById(tableId, { tx });
      if (!table || !isInActiveBranch(authEntity, table)) {
        throw new NotFoundException(ORDER_ERROR_MESSAGES.TABLE_NOT_FOUND);
      }
      // Same lock a payment takes, so a dish added while the last share is paid is either on that bill or after it.
      await this.diningTableRepository.lockById(table.id, { tx });

      let final!: IOrderWithItems;
      for (const { quantity, ...dto } of lines) {
        const { dish, line, unitPrice, restaurant, variantId, comboSnapshot } = await this.buildLine(dto, table.branchId, authEntity, tx);

        const session = await this.diningSessionRepository.findOpenByTableId(tableId, { tx });
        const latest = await this.orderRepository.findLatestByTableId(tableId, authEntity.restaurantId, { tx });
        const order = latest && session && latest.sessionId === session.id && isOrderOpen(latest.status) ? latest : null;

        if (!order) {
          if (!session) throw new NotFoundException(ORDER_ERROR_MESSAGES.NO_OPEN_VISIT_FOR_TABLE);

          // Staff adding to a table inherits whoever the visit is already for; failing that, the regular it was seated for.
          const inherited = latest?.sessionId === session.id ? latest.customerId : null;
          const seatedFor =
            !inherited && dto.customerId ? await this.customerRepository.findById(dto.customerId, authEntity.restaurantId, { tx }) : null;
          if (!inherited && dto.customerId && !seatedFor) throw new NotFoundException(CUSTOMER_ERROR_MESSAGES.CUSTOMER_NOT_FOUND);

          const totals = calculateOrderTotals([{ unitPrice, quantity }], restaurant);
          const created = await this.orderRepository.create(
            {
              restaurantId: authEntity.restaurantId,
              branchId: table.branchId,
              tableId,
              sessionId: session.id,
              customerId: inherited ?? seatedFor?.id ?? null,
              currency: restaurant.currency,
              items: [{ ...line, quantity }],
              ...totals,
            },
            { tx }
          );

          await this.auditLogService.record(
            { action: AuditAction.order_item_added, subject: `Order ${created.reference}`, detail: `+${quantity} ${dish.name}` },
            authEntity,
            tx
          );

          opened = true;
          final = created;
          continue;
        }

        // A repeat order only merges into an existing PENDING line for the *same* dish+variant
        // combination — otherwise a repeat order of "Small" could silently merge quantity into
        // an existing "Large" line.
        const mergeable = order.items.find(
          item =>
            item.dishId === dish.id &&
            item.variantId === variantId &&
            // A unit added under a different price (an offer started or ended) is its own line, never averaged into the old one.
            item.unitPrice === unitPrice &&
            item.status === OrderItemStatus.PENDING &&
            // Same dish, different instruction ("no onion") is a different line.
            item.notes === (dto.note ?? "") &&
            // A combo whose parts changed since the line was added is a different line.
            JSON.stringify(item.comboSnapshot ?? null) === JSON.stringify(comboSnapshot ?? null) &&
            sameAddOnSet(item.addOns, dto.addOnIds)
        );

        const resultingLines = mergeable
          ? order.items.map(item => (item.id === mergeable.id ? { ...item, quantity: item.quantity + quantity } : item))
          : [...order.items, { dishId: dish.id, unitPrice, quantity }];

        const totals = calculateOrderTotals(resultingLines, restaurant);
        const updated = await this.orderRepository.syncItems(
          order.id,
          {
            create: mergeable
              ? []
              : [{ ...line, quantity }],
            updateQuantity: mergeable ? [{ id: mergeable.id, quantity: mergeable.quantity + quantity }] : [],
            deleteIds: [],
          },
          totals,
          { tx }
        );

        await this.auditLogService.record(
          { action: AuditAction.order_item_added, subject: `Order ${order.reference}`, detail: `+${quantity} ${dish.name}` },
          authEntity,
          tx
        );

        final = updated;
      }
      // A PENDING order sends nothing yet (accepting it will) — only an accepted tab gets a ticket for the new plates.
      tickets = await this.kitchenTicketService.reconcile(final.id, tx);
      return final;
    });
    this.kitchenTicketService.announce(tickets);
    // Staff placed it, so it goes straight to the kitchen. The order is already committed: if accepting fails
    // (someone accepted it on the pass first), it still exists — hand back its current state.
    if (opened && result.status === OrderStatus.PENDING) {
      try {
        return await this.updateOrderStatusUsecase.execute(result.id, { status: OrderStatus.ACCEPTED }, authEntity);
      } catch {
        return (await this.orderRepository.findById(result.id)) ?? result;
      }
    }
    return result;
  }

  /** Re-resolves dish, variant, add-ons and price server-side — shared by the table path and the pickup/delivery path. */
  private async buildLine(dto: AddOrderItemInput, branchId: string, authEntity: AuthEntity, tx: PrismaTransaction) {
      const dish = await this.dishRepository.findById(dto.dishId, { tx });
      // A dish belongs to one branch's menu; the table's branch decides which menu it must come from.
      if (!dish || dish.branchId !== branchId) {
        throw new NotFoundException({ ...ORDER_ERROR_MESSAGES.DISH_NOT_FOUND, detail: { dishId: dto.dishId } });
      }

      // §36 — never trust a client-sent price/name for the variant either; it's re-resolved
      // against this dish's own non-archived variants, same rule as dishes and add-ons.
      const dishVariants = await this.dishVariantRepository.findByDishId(dish.id, { isArchived: false, tx });
      let variant: IDishVariant | undefined;
      if (dto.variantId) {
        variant = dishVariants.find(candidate => candidate.id === dto.variantId && candidate.isAvailable);
        if (!variant) {
          throw new BadRequestException({
            ...ORDER_ERROR_MESSAGES.VARIANT_UNAVAILABLE,
            detail: { variantId: dto.variantId, dishId: dish.id },
          });
        }
      } else if (dishVariants.length > 0) {
        throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.VARIANT_REQUIRED, detail: { dishId: dish.id } });
      }

      // §36 — every add-on is re-resolved against this dish's own linked add-ons, never
      // trusted from the client; restaurant scoping is inherited transitively through the
      // dish-add-on link.
      const linkedAddOns = dto.addOnIds.length ? await this.addOnRepository.findLinkedToDish(dish.id, { tx }) : [];
      const selectedAddOns = dto.addOnIds.map(id => {
        const addOn = linkedAddOns.find(candidate => candidate.id === id);
        if (!addOn || addOn.isArchived || !addOn.isAvailable) {
          throw new BadRequestException({ ...ORDER_ERROR_MESSAGES.ADD_ON_UNAVAILABLE, detail: { addOnId: id, dishId: dish.id } });
        }
        return addOn;
      });
      const addOnsPrice = selectedAddOns.reduce((sum, addOn) => sum + addOn.price, 0);
      const addOnSnapshots: IOrderItemAddOn[] = selectedAddOns.map(addOn => ({
        addOnId: addOn.id,
        nameSnapshot: addOn.name,
        priceSnapshot: addOn.price,
      }));
      const variantId = variant?.id ?? null;
      const variantNameSnapshot = variant?.name ?? null;
      const variantPriceSnapshot = variant?.price ?? null;

      const parts = dish.kind === DishKind.COMBO ? (await this.dishRepository.findComponents([dish.id], { tx })).get(dish.id) : undefined;
      const comboSnapshot = comboLineSnapshot(dish, parts, dto.comboChoices);

      const restaurant = await this.restaurantRepository.findByIdForBranch(authEntity.restaurantId, branchId, { tx });
      if (!restaurant) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);
      // A scheduled offer discounts the base (dish or variant) price; add-ons stack on top, undiscounted.
      const priceOf = await this.dishOffers.pricer(branchId, { tx });
      const unitPrice = priceOf(variant ? variant.price : dish.price, dish).price + addOnsPrice;

      const line = {
        dishId: dish.id,
        dishNameSnapshot: dish.name,
        imageUrlSnapshot: dish.imageUrl,
        unitPrice,
        quantity: 1,
        notes: dto.note ?? "",
        variantId,
        variantNameSnapshot,
        variantPriceSnapshot,
        addOns: addOnSnapshots,
        comboSnapshot,
      };
      return { dish, line, unitPrice, restaurant, variantId, comboSnapshot };
  }

  /**
   * Pickup and delivery orders have no table, so a dish is added to the order itself. Only while the kitchen
   * can still take it: not once a delivery is out, and never after it is paid, billed or closed.
   */
  async executeForOrder(orderId: string, lines: AddOrderItemsInput["lines"], authEntity: AuthEntity): Promise<IOrderWithItems> {
    let tickets: IKitchenTicket[] = [];
    const result = await this.orderRepository.$transaction(async tx => {
      let final!: IOrderWithItems;
      const added: string[] = [];
      for (const { quantity, ...dto } of lines) {
        // Re-read per line so a repeat of the same dish in one send merges into the line just made.
        const order = await this.orderRepository.findById(orderId, { tx });
        if (!order || !isInActiveBranch(authEntity, order)) throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
        const editable: OrderStatus[] = [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY];
        if (
          (order.orderType !== OrderType.PICKUP && order.orderType !== OrderType.DELIVERY) ||
          !editable.includes(order.status) ||
          order.paidAt ||
          (await this.orderRepository.hasDispatchBill(order.id, { tx }))
        ) {
          throw new BadRequestException(ORDER_ERROR_MESSAGES.ITEM_NOT_ADDABLE);
        }

        const { line, unitPrice, restaurant, variantId, comboSnapshot } = await this.buildLine(dto, order.branchId, authEntity, tx);
        const mergeable = order.items.find(
          item =>
            item.dishId === line.dishId &&
            item.variantId === variantId &&
            item.unitPrice === unitPrice &&
            item.status === OrderItemStatus.PENDING &&
            item.notes === line.notes &&
            JSON.stringify(item.comboSnapshot ?? null) === JSON.stringify(comboSnapshot ?? null) &&
            sameAddOnSet(item.addOns, dto.addOnIds)
        );
        const priced = [
          ...order.items
            .filter(i => i.status !== OrderItemStatus.CANCELLED)
            .map(i => ({ unitPrice: i.unitPrice, quantity: i.quantity + (i.id === mergeable?.id ? quantity : 0) })),
          ...(mergeable ? [] : [{ unitPrice, quantity }]),
        ];
        const totals = recalculateOrderTotals(priced, restaurant, order.discount, order.deliveryFee ?? 0);
        const updated = await this.orderRepository.syncItems(
          order.id,
          {
            create: mergeable ? [] : [{ ...line, quantity }],
            updateQuantity: mergeable ? [{ id: mergeable.id, quantity: mergeable.quantity + quantity }] : [],
            deleteIds: [],
          },
          totals,
          { tx }
        );
        // A READY order with a new unmade plate is back in the kitchen.
        const status = deriveOrderStatus(updated.items, order.cancelledAt, order.orderType, { paidAt: order.paidAt });
        final = status && status !== order.status ? await this.orderRepository.update(order.id, { status }, { tx }) : updated;
        added.push(`+${quantity} ${line.dishNameSnapshot}`);
      }

      await this.auditLogService.record(
        { action: AuditAction.order_item_added, subject: `Order ${final.reference}`, detail: added.join(", ") },
        authEntity,
        tx
      );
      // One reconcile for the whole send: every new plate lands on a single KOT.
      tickets = await this.kitchenTicketService.reconcile(orderId, tx);
      return final;
    });
    this.kitchenTicketService.announce(tickets);
    return result;
  }
}
