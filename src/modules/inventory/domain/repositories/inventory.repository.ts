import { DishKind, ExpenseKind, PaymentMethod, StockMovementReason, WasteReason } from "@prisma/client";
import { PrismaTransaction } from "../../../../common/prisma";
import {
  IExpiringLot,
  IPurchase,
  IIngredientSummary,
  IUsagePage,
  IConsumptionPage,
  IConsumptionQuery,
  IIngredient,
  IRecipeLine,
  IReturnableLot,
  IWasteEntry,
} from "../interfaces/inventory.interface";
import { IUsage } from "../utils/forecast.util";
import { IRecipeCostLine, IUnitCost } from "../utils/margin.util";
import { ILotAllocation, IOpenLot } from "../utils/lot.util";
import { IRecipeLineRule } from "../utils/recipe.util";

export interface IIngredientCreate {
  restaurantId: string;
  branchId: string;
  name: string;
  unit: string;
  quantity: number;
  parLevel: number;
}

export interface IMovementCreate {
  reason: StockMovementReason;
  supplier?: string;
  cost?: number;
  orderItemId?: string;
  dishId?: string;
  note?: string;
  createdBy?: string;
  /** WASTE only. */
  wasteReason?: WasteReason;
  /** WASTE only: null when the lots could not price it. */
  wasteCost?: number | null;
  /** Defaults to now; a late-entered delivery carries the day it really arrived. */
  createdAt?: Date;
}

export interface IStockExpenseCreate {
  restaurantId: string;
  branchId: string;
  kind: ExpenseKind;
  amount: number;
  method: PaymentMethod;
  accountId?: string | null;
  category: string;
  note: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Date;
  /** The delivery lot this purchase paid for, so removing the expense can take that stock back out. */
  stockLotId?: string;
  /** The supplier return this money-back belongs to, so removing the expense can undo the return. */
  supplierReturnId?: string;
}

export interface ILotCreate {
  ingredientId: string;
  /** Defaults to now. A transferred lot keeps its original date, so it stays in the same place in line. */
  receivedAt?: Date;
  supplier?: string;
  cost?: number;
  /** Knocked off the price; `cost` is already net of it. */
  discount?: number;
  quantity: number;
  createdBy?: string;
  /** Sent from another branch: not a delivery here, so it stays out of supplier totals. */
  fromTransfer?: boolean;
  /** Bought on credit: the supplier is owed `cost` until paid. */
  onCredit?: boolean;
  expiresAt?: Date;
}

/** A lot with something left, with enough of its history to carry it to another branch. */
export interface IOpenLotDetail extends IOpenLot {
  supplier: string | null;
  cost: number | null;
  quantity: number;
  receivedAt: Date;
  expiresAt: Date | null;
}

/** One lot's share of one order line, with the ids a review is reached through. */
export interface ILotUse {
  lotId: string;
  ingredientId: string;
  ingredientName: string;
  supplier: string | null;
  receivedAt: Date;
  /** Stock from this delivery is still here and can go back to its supplier. */
  canReturn: boolean;
  orderId: string;
  dishId: string;
}

export interface IReviewScores {
  orderId: string;
  dishId: string;
  taste: number;
  overall: number;
}

/** Where an ingredient was last bought, and what it cost per base unit. */
export interface ILastPurchase {
  ingredientId: string;
  supplier: string;
  /** Minor units for the whole lot, and how much the lot held — cost per unit is cost / quantity. */
  cost: number | null;
  quantity: number;
}

/** A dish with its recipe, for costing. Add-on lines are left out: an add-on is priced by the diner. */
export interface IDishRecipe {
  id: string;
  name: string;
  price: number;
  variants: { id: string; name: string; price: number }[];
  baseLines: IRecipeCostLine[];
  variantLines: (IRecipeCostLine & { variantId: string })[];
}

/** A dish whose base recipe uses a changed ingredient, with the live stock of everything in that recipe. */
export interface IDishStock {
  id: string;
  isAvailable: boolean;
  autoSoldOut: boolean;
  baseLines: { quantity: number; ingredient: { quantity: number } }[];
}

export interface ILotForReturn {
  id: string;
  ingredientId: string;
  supplier: string | null;
  cost: number | null;
  quantity: number;
  remaining: number;
  onCredit: boolean;
  fromTransfer: boolean;
}

export interface ISupplierReturnCreate {
  restaurantId: string;
  branchId: string;
  ingredientId: string;
  lotId: string;
  supplier: string;
  quantity: number;
  amount: number;
  onCredit: boolean;
  /** The part of `amount` that came off what the supplier is owed. */
  owedOffset: number;
  method: PaymentMethod;
  note: string;
  createdBy: string;
}

export abstract class InventoryRepository {
  abstract $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T>;
  abstract findIngredients(branchId: string): Promise<IIngredient[]>;
  abstract findIngredient(id: string, options?: { tx?: PrismaTransaction }): Promise<IIngredient | null>;
  /** Takes a row lock on the ingredient until the transaction ends, so two writers of its stock and lots run one after the other. */
  abstract lockIngredient(id: string, tx: PrismaTransaction): Promise<void>;
  abstract findIngredientsByIds(ids: string[], branchId: string): Promise<IIngredient[]>;
  abstract createIngredient(data: IIngredientCreate, options?: { tx?: PrismaTransaction }): Promise<IIngredient>;
  abstract updateIngredient(
    id: string,
    data: Partial<Pick<IIngredient, "name" | "unit" | "parLevel" | "isArchived">>,
    options?: { tx?: PrismaTransaction }
  ): Promise<IIngredient>;
  /** Archived ones included — a transfer revives an ingredient rather than clashing with its name. */
  abstract findIngredientByName(branchId: string, name: string, tx: PrismaTransaction): Promise<IIngredient | null>;
  /** The saved supplier this name refers to, matched without regard to case, so one supplier never splits in two. */
  abstract findSupplierName(restaurantId: string, name: string): Promise<string | null>;
  abstract findLot(id: string, tx: PrismaTransaction): Promise<ILotForReturn | null>;
  /** Takes `quantity` off what is left of a lot, as stock sent back rather than used. False (and nothing taken) if that much is no longer there. */
  abstract reduceLot(id: string, quantity: number, tx: PrismaTransaction): Promise<boolean>;
  /** Minor units already given back for earlier returns from one lot. */
  abstract findLotRefunded(lotId: string, tx: PrismaTransaction): Promise<number>;
  /** What this branch still owes a supplier for credit deliveries, after returns and payments. */
  abstract findSupplierOwed(branchId: string, supplier: string, tx: PrismaTransaction): Promise<number>;
  abstract createSupplierReturn(data: ISupplierReturnCreate, tx: PrismaTransaction): Promise<string>;
  /** Deliveries of an ingredient with stock left and a named supplier, newest first. */
  abstract findReturnableLots(ingredientId: string): Promise<IReturnableLot[]>;
  abstract findBranch(id: string): Promise<{ id: string; restaurantId: string; name: string; isActive: boolean } | null>;
  /** Waste entries for the branch in a range, newest first (capped). */
  abstract findWaste(branchId: string, from: Date, to: Date): Promise<IWasteEntry[]>;
  abstract findOpenLotDetails(ingredientId: string, tx: PrismaTransaction): Promise<IOpenLotDetail[]>;
  /** Moves the running quantity by `delta` and writes the movement that explains it, atomically with the caller's tx. */
  abstract applyMovement(ingredientId: string, delta: number, data: IMovementCreate, tx: PrismaTransaction): Promise<IIngredient>;
  abstract createStockExpense(data: IStockExpenseCreate, tx: PrismaTransaction): Promise<void>;
  /** Lots of this branch with stock left that expire before `before` (already-expired ones included), soonest first. */
  abstract findExpiringLots(branchId: string, before: Date): Promise<IExpiringLot[]>;
  abstract createLot(data: ILotCreate, tx: PrismaTransaction): Promise<string>;
  /** Lots with something left, oldest first. */
  abstract findOpenLots(ingredientId: string, tx: PrismaTransaction): Promise<IOpenLot[]>;
  /** Takes from each lot's `remaining`; with an `orderItemId`, also records which order line used it. */
  /** Empties every lot of an ingredient: used when a removed ingredient comes back, so old batches don't haunt the new stock. */
  abstract closeOpenLots(ingredientId: string, tx: PrismaTransaction): Promise<void>;
  abstract clearRecipeLines(ingredientId: string, tx: PrismaTransaction): Promise<void>;
  abstract applyLotUse(allocations: ILotAllocation[], orderItemId: string | undefined, tx: PrismaTransaction): Promise<void>;
  abstract findLotUses(branchId: string, since: Date): Promise<ILotUse[]>;
  /** Undoes what starting an order line took: puts its stock and lot use back and erases the ORDER movements, as if it never started. Returns the ingredients it touched. */
  abstract releaseOrderItemUse(orderItemId: string, tx: PrismaTransaction): Promise<string[]>;
  abstract findReviewScores(restaurantId: string, orderIds: string[], dishIds: string[]): Promise<IReviewScores[]>;
  /** Ingredient use (order deductions) since `since`, per ingredient. */
  abstract findUsage(branchId: string, since: Date): Promise<Map<string, IUsage[]>>;
  abstract findIngredientSummary(ingredientId: string, since: Date): Promise<Omit<IIngredientSummary, "days">>;
  /** Deliveries of one ingredient and the stock sent back to suppliers, newest first. */
  abstract findPurchases(ingredientId: string, limit: number): Promise<IPurchase[]>;
  /** Order deductions of one ingredient, newest first, with the dish each was for. */
  /** The branch-wide stock-out feed, filtered and paged, newest first. */
  abstract findConsumption(branchId: string, query: IConsumptionQuery): Promise<IConsumptionPage>;
  abstract findIngredientUsage(ingredientId: string, page: number, pageSize: number): Promise<IUsagePage>;
  abstract findDishNames(ids: string[]): Promise<Map<string, string>>;
  abstract findLastPurchases(branchId: string): Promise<Map<string, ILastPurchase>>;
  abstract findBranchTimezone(branchId: string): Promise<string>;
  abstract findUnitCosts(branchId: string): Promise<Map<string, IUnitCost>>;
  abstract findDishRecipes(branchId: string): Promise<IDishRecipe[]>;
  abstract findDishInBranch(dishId: string, branchId: string): Promise<{ id: string; kind: DishKind } | null>;
  abstract findRecipeLines(dishId: string, options?: { tx?: PrismaTransaction }): Promise<IRecipeLine[]>;
  /** The auto-consume switch at each level above this dish, for `resolveAutoConsume`. */
  abstract findAutoConsumeSettings(
    dishId: string,
    tx: PrismaTransaction
  ): Promise<{ restaurantId: string; dish: boolean | null; branch: boolean | null; restaurant: boolean } | null>;
  abstract findRecipeRules(dishId: string, tx: PrismaTransaction): Promise<IRecipeLineRule[]>;
  abstract replaceRecipe(dishId: string, lines: IRecipeLineRule[]): Promise<IRecipeLine[]>;
  abstract findDishesUsingBase(branchId: string, ingredientIds: string[], tx: PrismaTransaction): Promise<IDishStock[]>;
  abstract setDishAvailability(dishId: string, data: { isAvailable: boolean; autoSoldOut: boolean }, tx: PrismaTransaction): Promise<void>;
}
