import { Injectable } from "@nestjs/common";
import { NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IKitchenTicket } from "../../domain/interfaces/kitchen-ticket.interface";
import { IOrderWithItems } from "../../domain/interfaces/order.interface";
import { KitchenTicketRepository } from "../../domain/repositories/kitchen-ticket.repository";
import { PrintJobRepository } from "../../domain/repositories/print-job.repository";
import { OrderRepository } from "../../domain/repositories/order.repository";

/** What the order page shows of a ticket: who it went to, how far it got, and which order lines it carried (so dishes can sit under their ticket). */
export type IOrderKitchenTicket = Pick<IKitchenTicket, "id" | "station" | "number" | "createdAt" | "acknowledgedAt" | "printedAt"> & {
  readyAt: Date | null;
  /** Why a printing PC could not print its slip; null if it never failed. */
  printError: string | null;
  lines: { orderItemId: string | null; qtyDelta: number }[];
};

@Injectable()
export class FetchOrderByIdUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly kitchenTicketRepository: KitchenTicketRepository,
    private readonly printJobRepository: PrintJobRepository
  ) {}

  async execute(id: string, authEntity: AuthEntity): Promise<IOrderWithItems & { kitchenTickets: IOrderKitchenTicket[] }> {
    const order = await this.orderRepository.findById(id);
    if (!order || !isInActiveBranch(authEntity, order)) {
      throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);
    }

    const [tickets, failures] = await Promise.all([
      this.kitchenTicketRepository.findByOrder(id),
      this.printJobRepository.findFailedByOrder(id),
    ]);
    const printErrors = new Map(failures.flatMap(f => f.ticketIds.map(ticketId => [ticketId, f.lastError] as const)));
    return {
      ...order,
      kitchenTickets: tickets.map(({ id, station, number, createdAt, acknowledgedAt, readyAt, printedAt, lines }) => ({
        id,
        station,
        number,
        createdAt,
        acknowledgedAt,
        readyAt: readyAt ?? null,
        printedAt,
        printError: printErrors.get(id) ?? null,
        lines: lines.map(({ orderItemId, qtyDelta }) => ({ orderItemId, qtyDelta })),
      })),
    };
  }
}
