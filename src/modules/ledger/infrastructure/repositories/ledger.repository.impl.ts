import { Injectable } from "@nestjs/common";
import { Prisma, StockMovementReason, TenderStatus } from "@prisma/client";
import { ConflictException } from "../../../../common/exceptions";
import { LEDGER_ERROR_MESSAGES } from "../../domain/constants";
import { buildPaginationQuery } from "../../../../common/helpers";
import { IPaginationOptions, PaginatedResponse } from "../../../../common/interfaces";
import { PrismaService, PrismaTransaction } from "../../../../common/prisma";
import { IAccountBaseline, IAccountRef, ICashClose, IExpense, ISaleLine } from "../../domain/interfaces/ledger.interface";
import {
  ICashCloseAccountCreate,
  ICashCloseCreate,
  IExpenseCreate,
  ILedgerScope,
  IPeriodActivity,
  LedgerRepository,
} from "../../domain/repositories/ledger.repository";
import { accountActivity } from "../../domain/utils/account-activity.util";

/** Accounts the branch can use: the restaurant's shared ones (no branch) and the ones pinned to this branch. */
function visibleTo(scope: ILedgerScope): Prisma.MoneyAccountWhereInput {
  return { restaurantId: scope.restaurantId, OR: [{ branchId: null }, { branchId: scope.branchId }] };
}

@Injectable()
class LedgerRepositoryImpl implements LedgerRepository {
  constructor(private prisma: PrismaService) {}

  async $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findLastClose(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<ICashClose | null> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.cashClose.findFirst({ where: scope, orderBy: { closedAt: "desc" } });
  }

  async findLastCloseAtOrBefore(scope: ILedgerScope, at: Date): Promise<ICashClose | null> {
    return this.prisma.cashClose.findFirst({ where: { ...scope, closedAt: { lte: at } }, orderBy: { closedAt: "desc" } });
  }

  async countCloses(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<number> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.cashClose.count({ where: scope });
  }

  async deleteClose(id: string, options?: { tx?: PrismaTransaction }): Promise<void> {
    const prisma = options?.tx ?? this.prisma;
    await prisma.cashClose.delete({ where: { id } });
  }

  async findBranchTimezone(branchId: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId }, select: { timezone: true } });
    return branch?.timezone ?? "Asia/Kathmandu";
  }

  async findBranchInfo(branchId: string): Promise<{ name: string; timezone: string }> {
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, timezone: true } });
    return { name: branch?.name ?? "Branch", timezone: branch?.timezone ?? "Asia/Kathmandu" };
  }

  async findBranchCreatedAt(branchId: string): Promise<Date> {
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId }, select: { createdAt: true } });
    return branch?.createdAt ?? new Date();
  }

  async periodActivity(
    scope: ILedgerScope,
    since: Date | null,
    until: Date,
    options?: { tx?: PrismaTransaction }
  ): Promise<IPeriodActivity> {
    const prisma = options?.tx ?? this.prisma;
    const createdAt = { ...(since && { gt: since }), lte: until };

    // Money in is what was actually collected (successful tenders, by the moment they were taken) — never the sale's total,
    // so a credit sale adds nothing until it is paid and a later settlement lands in the period it was settled.
    const [accounts, sales, expenses] = await Promise.all([
      this.findBranchAccounts(scope, options),
      prisma.paymentTender.groupBy({
        by: ["accountId", "method"],
        where: { ...scope, status: TenderStatus.SUCCEEDED, paidAt: createdAt },
        _sum: { amount: true },
      }),
      prisma.expense.groupBy({
        by: ["accountId", "toAccountId", "method", "kind"],
        where: { ...scope, createdAt },
        _sum: { amount: true },
      }),
    ]);

    return accountActivity(
      accounts,
      sales.map(r => ({ accountId: r.accountId, method: r.method, amount: r._sum.amount ?? 0 })),
      expenses.map(r => ({
        accountId: r.accountId,
        toAccountId: r.toAccountId,
        method: r.method,
        kind: r.kind,
        amount: r._sum.amount ?? 0,
      }))
    );
  }

  async findBranchAccounts(scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<IAccountRef[]> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.moneyAccount.findMany({
      where: visibleTo(scope),
      select: { id: true, name: true, type: true, isDefault: true, openingBalance: true, archivedAt: true },
      orderBy: { createdAt: "asc" },
    });
  }

  async findAccount(id: string, scope: ILedgerScope, options?: { tx?: PrismaTransaction }): Promise<IAccountRef | null> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.moneyAccount.findFirst({
      where: { id, ...visibleTo(scope) },
      select: { id: true, name: true, type: true, isDefault: true, openingBalance: true, archivedAt: true },
    });
  }

  // ponytail: one query per account per call; fine for the handful of accounts a branch runs. Batch if a branch grows past ~10.
  async findAccountBaseline(
    scope: ILedgerScope,
    accountId: string,
    at: Date,
    options?: { tx?: PrismaTransaction }
  ): Promise<IAccountBaseline | null> {
    const prisma = options?.tx ?? this.prisma;
    const row = await prisma.cashCloseAccount.findFirst({
      where: { accountId, cashClose: { restaurantId: scope.restaurantId, branchId: scope.branchId, closedAt: { lte: at } } },
      orderBy: { cashClose: { closedAt: "desc" } },
      select: { counted: true, cashClose: { select: { closedAt: true } } },
    });
    return row ? { counted: row.counted, closedAt: row.cashClose.closedAt } : null;
  }

  async findCloseAccountCounts(cashCloseId: string): Promise<{ accountId: string; counted: number }[]> {
    return this.prisma.cashCloseAccount.findMany({
      where: { cashCloseId },
      select: { accountId: true, counted: true },
    });
  }

  /** One line per successful collection — a split bill is two lines, a settled credit sale shows when it was settled. */
  async fetchSales(scope: ILedgerScope, since: Date | null, until?: Date): Promise<ISaleLine[]> {
    const rows = await this.prisma.paymentTender.findMany({
      where: {
        ...scope,
        status: TenderStatus.SUCCEEDED,
        ...((since || until) && { paidAt: { ...(since && { gt: since }), ...(until && { lte: until }) } }),
      },
      orderBy: { paidAt: "asc" },
      select: {
        id: true,
        paidAt: true,
        amount: true,
        method: true,
        accountId: true,
        paymentId: true,
        reference: true,
        payment: { select: { table: { select: { name: true } }, items: { select: { dishNameSnapshot: true, quantity: true } } } },
      },
    });
    return rows.map(({ payment, paidAt, amount, ...tender }) => ({
      ...tender,
      createdAt: paidAt,
      total: amount,
      tableName: payment.table?.name ?? null,
      items: payment.items,
    }));
  }

  async fetchAllExpenses(scope: ILedgerScope, since: Date | null, until?: Date): Promise<IExpense[]> {
    const createdAt = { ...(since && { gt: since }), ...(until && { lte: until }) };
    return this.prisma.expense.findMany({ where: { ...scope, ...((since || until) && { createdAt }) }, orderBy: { createdAt: "asc" } });
  }

  async createClose(
    data: ICashCloseCreate,
    options?: { tx?: PrismaTransaction; accounts?: ICashCloseAccountCreate[] }
  ): Promise<ICashClose> {
    const prisma = options?.tx ?? this.prisma;
    return prisma.cashClose.create({
      data: { ...data, accounts: options?.accounts?.length ? { create: options.accounts } : undefined },
    });
  }

  async fetchCloses(scope: ILedgerScope, options?: IPaginationOptions): Promise<PaginatedResponse<ICashClose>> {
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"closedAt">(options ?? {});
    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve<ICashClose[]>([])
        : this.prisma.cashClose
            .findMany({
              where: scope,
              ...paginationQuery,
              orderBy: orderBy ?? { closedAt: "desc" },
              include: {
                accounts: {
                  include: { account: { select: { name: true, type: true } } },
                  orderBy: { account: { createdAt: "asc" } },
                },
              },
            })
            .then(list =>
              list.map(
                ({ accounts, ...close }): ICashClose => ({
                  ...close,
                  accounts: accounts.map(a => ({
                    accountId: a.accountId,
                    name: a.account.name,
                    type: a.account.type,
                    expected: a.expected,
                    counted: a.counted,
                    variance: a.variance,
                  })),
                })
              )
            ),
      options?.returnCount === false ? Promise.resolve(-1) : this.prisma.cashClose.count({ where: scope }),
    ]);
    return { rows, count };
  }

  async createExpense(data: IExpenseCreate, options?: { tx?: PrismaTransaction }): Promise<IExpense> {
    return (options?.tx ?? this.prisma).expense.create({ data });
  }

  async fetchExpenses(scope: ILedgerScope, since: Date | null, options?: IPaginationOptions): Promise<PaginatedResponse<IExpense>> {
    const { orderBy, ...paginationQuery } = buildPaginationQuery<"createdAt">(options ?? {});
    const where: Prisma.ExpenseWhereInput = { ...scope, ...(since && { createdAt: { gt: since } }) };
    const [rows, count] = await Promise.all([
      options?.returnData === false
        ? Promise.resolve([])
        : this.prisma.expense.findMany({ where, ...paginationQuery, orderBy: orderBy ?? { createdAt: "desc" } }),
      options?.returnCount === false ? Promise.resolve(-1) : this.prisma.expense.count({ where }),
    ]);
    return { rows, count };
  }

  async findExpense(id: string): Promise<IExpense | null> {
    return this.prisma.expense.findUnique({ where: { id } });
  }

  /** Puts a returned delivery back: the stock returns to its lot and the shelf, and the supplier's books lose the return. */
  private async undoSupplierReturn(id: string, tx: PrismaTransaction): Promise<void> {
    const ret = await tx.supplierReturn.delete({ where: { id } });
    await tx.stockLot.updateMany({ where: { id: ret.lotId }, data: { remaining: { increment: ret.quantity } } });
    await tx.stockMovement.create({
      data: {
        ingredientId: ret.ingredientId,
        delta: ret.quantity,
        reason: StockMovementReason.ADJUSTMENT,
        note: "Return removed from the daybook",
      },
    });
    await tx.ingredient.update({ where: { id: ret.ingredientId }, data: { quantity: { increment: ret.quantity } } });
  }

  async deleteExpense(id: string): Promise<void> {
    await this.prisma.$transaction(async tx => {
      const { stockLotId, supplierReturnId } = await tx.expense.delete({
        where: { id },
        select: { stockLotId: true, supplierReturnId: true },
      });
      if (supplierReturnId) return this.undoSupplierReturn(supplierReturnId, tx);
      if (!stockLotId) return;
      // A purchase from a delivery: take that delivery's stock back out, as if it never arrived.
      const lot = await tx.stockLot.findUnique({ where: { id: stockLotId } });
      if (!lot) return;
      if (lot.remaining < lot.quantity) throw new ConflictException(LEDGER_ERROR_MESSAGES.EXPENSE_STOCK_USED);
      await tx.stockLot.delete({ where: { id: lot.id } });
      await tx.stockMovement.create({
        data: {
          ingredientId: lot.ingredientId,
          delta: -lot.quantity,
          reason: StockMovementReason.ADJUSTMENT,
          note: "Purchase removed from the daybook",
        },
      });
      await tx.ingredient.update({ where: { id: lot.ingredientId }, data: { quantity: { decrement: lot.quantity } } });
    });
  }
}

export default LedgerRepositoryImpl;
