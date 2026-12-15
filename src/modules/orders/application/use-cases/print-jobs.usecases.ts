import { Injectable } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { OrderType } from "@prisma/client";
import { NotFoundException } from "../../../../common/exceptions";
import { AuthEntity, isInActiveBranch } from "../../../../common/interfaces";
import { ORDER_ERROR_MESSAGES } from "../../domain/constants";
import { IPrintJob } from "../../domain/interfaces/print-job.interface";
import { KitchenTicketRepository } from "../../domain/repositories/kitchen-ticket.repository";
import { OrderRepository } from "../../domain/repositories/order.repository";
import { IPrintJobRow, PrintJobRepository } from "../../domain/repositories/print-job.repository";
import { PrinterRepository } from "../../../printers/domain/repositories/printer.repository";
import { routePrintJobs } from "../../domain/utils/print-routing.util";
import { KITCHEN_TICKET_UPDATED, PRINT_QUEUED } from "../kitchen-ticket.service";
import { COOKING } from "./reprint-kitchen-tickets.usecase";

/** A job nobody has printed after this long is dropped from the queue — a slip hours old is just noise. */
export const PENDING_WINDOW_MS = 6 * 60 * 60 * 1000;
/** How long a claim holds before another PC may take the job (the first died mid-print). Long enough to outlast QZ's "allow this site" prompt. */
const CLAIM_TTL_MS = 5 * 60 * 1000;
/**
 * How long a claim holds against a person pressing Resend. No print attempt holds a slip longer than about 45 s (a 15 s
 * claim, then a 30 s print timeout, on web and phone alike), so a claim older than this was abandoned (a tab reloaded or
 * closed mid-print) and is taken back, while one younger may really be printing and is left alone.
 */
const RESEND_HOLD_MS = 60 * 1000;

async function ownJob(repo: PrintJobRepository, id: string, authEntity: AuthEntity): Promise<IPrintJobRow> {
  const job = await repo.findRowById(id);
  if (!job || job.branchId !== authEntity.branchId) throw new NotFoundException(ORDER_ERROR_MESSAGES.PRINT_JOB_NOT_FOUND);
  return job;
}

/** What the printing PC loads on connect and after every ticket event. */
@Injectable()
export class FetchPendingPrintJobsUsecase {
  constructor(private readonly jobs: PrintJobRepository) {}

  execute(authEntity: AuthEntity): Promise<IPrintJob[]> {
    return this.jobs.findPending(authEntity.branchId, new Date(Date.now() - PENDING_WINDOW_MS));
  }
}

/** Two PCs running the same dashboard must not print the same slip twice — whoever claims it prints it. */
@Injectable()
export class ClaimPrintJobUsecase {
  constructor(private readonly jobs: PrintJobRepository) {}

  async execute(id: string, claimant: string, authEntity: AuthEntity): Promise<{ claimed: boolean }> {
    await ownJob(this.jobs, id, authEntity);
    const now = new Date();
    return { claimed: await this.jobs.claim(id, claimant, now, new Date(now.getTime() - CLAIM_TTL_MS)) };
  }
}

/** The slip came out: the job is done, and its tickets count as received so the kitchen warning stands down. */
@Injectable()
export class CompletePrintJobUsecase {
  constructor(
    private readonly jobs: PrintJobRepository,
    private readonly ticketRepository: KitchenTicketRepository,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(id: string, authEntity: AuthEntity): Promise<void> {
    const job = await ownJob(this.jobs, id, authEntity);
    const at = new Date();
    // Both writes are idempotent and deliberately not short-circuited on `printedAt`: if the second threw
    // last time, the retry must still get to it, or the tickets would stay "unprinted" for good.
    await this.jobs.complete(id, at);
    await this.ticketRepository.markPrintedMany(job.ticketIds, at);
    if (job.printedAt) return;
    for (const ticket of await this.ticketRepository.findManyByIds(job.ticketIds)) this.eventEmitter.emit(KITCHEN_TICKET_UPDATED, ticket);
  }
}

@Injectable()
export class FailPrintJobUsecase {
  constructor(
    private readonly jobs: PrintJobRepository,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async execute(id: string, claimant: string, error: string, authEntity: AuthEntity): Promise<void> {
    const job = await ownJob(this.jobs, id, authEntity);
    // Unclaimed again: another PC (one that can reach that printer) may take it now rather than at its next look.
    // Only when it really was given back, so devices that all can't reach a printer don't keep waking each other.
    if (await this.jobs.fail(id, claimant, error)) this.eventEmitter.emit(PRINT_QUEUED, { branchId: job.branchId });
  }
}

/**
 * "Resend" on a ticket whose slip would not print or never went out: the unprinted jobs go back in the queue, and a
 * ticket no job ever took (no printer was on, or none set for its station, when it was made) is routed to the printers
 * as they are set up now. The printing PC is woken.
 */
@Injectable()
export class RetryFailedPrintJobsUsecase {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly jobs: PrintJobRepository,
    private readonly ticketRepository: KitchenTicketRepository,
    private readonly printerRepository: PrinterRepository,
    private readonly eventEmitter: EventEmitter2
  ) {}

  /** `jobs`: tickets queued to print again. `held`: tickets a printer is on right now, left to it. */
  async execute(orderId: string, authEntity: AuthEntity): Promise<{ jobs: number; held: number }> {
    const order = await this.orderRepository.findById(orderId);
    if (!order || !isInActiveBranch(authEntity, order)) throw new NotFoundException(ORDER_ERROR_MESSAGES.NOT_FOUND);

    const now = new Date();
    const requeued = await this.jobs.retryFailedByOrder(orderId, now, new Date(now.getTime() - RESEND_HOLD_MS));
    // Every ticket some unprinted job carries; less the ones just re-queued, a printer holds it this very minute.
    const carried = new Set(await this.jobs.unprintedTicketIdsByOrder(orderId));
    const held = [...carried].filter(id => !requeued.includes(id)).length;
    const routed = COOKING.includes(order.status) ? await this.routeOrphans(order, carried) : [];
    const ticketIds = [...new Set([...requeued, ...routed])];
    if (ticketIds.length) this.eventEmitter.emit(PRINT_QUEUED, { branchId: order.branchId });
    // Printing apps released before `print.queued` still wake on a ticket event.
    for (const ticket of await this.ticketRepository.findManyByIds(ticketIds)) this.eventEmitter.emit(KITCHEN_TICKET_UPDATED, ticket);
    return { jobs: ticketIds.length, held };
  }

  /**
   * Tickets that never reached a printer or a screen and that no unprinted job carries: queued now, routed exactly as a
   * first print is. Each is a round the kitchen never saw, so all of them go, oldest first, not only the latest.
   */
  private async routeOrphans(
    order: { id: string; branchId: string; tableId: string | null; floorId: string | null; orderType: OrderType },
    carried: Set<string>
  ): Promise<string[]> {
    const orphans = (await this.ticketRepository.findByOrder(order.id)).filter(
      ticket => !ticket.printedAt && !ticket.acknowledgedAt && !ticket.readyAt && !carried.has(ticket.id)
    );
    if (!orphans.length) return [];
    const printers = await this.printerRepository.findByBranch(order.branchId, { activeOnly: true });
    const jobs = routePrintJobs(orphans, { tableId: order.tableId, floorId: order.floorId, orderType: order.orderType }, printers);
    if (!jobs.length) return [];
    await this.jobs.createMany(jobs.map(job => ({ ...job, branchId: order.branchId, orderId: order.id })));
    return jobs.flatMap(job => job.ticketIds);
  }
}
