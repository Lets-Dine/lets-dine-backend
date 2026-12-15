import { PrismaTransaction } from "../../../../common/prisma";
import { IPrintJob } from "../interfaces/print-job.interface";

export interface IPrintJobCreate {
  branchId: string;
  printerId: string;
  orderId: string;
  ticketIds: string[];
  /** Reserved for the phone that placed the order: others can't take it until the claim goes stale. */
  claimedAt?: Date;
  claimedBy?: string;
}

export interface IPrintJobRow {
  id: string;
  branchId: string;
  printedAt: Date | null;
  ticketIds: string[];
}

export interface IPrintJobFailure {
  ticketIds: string[];
  lastError: string;
}

export abstract class PrintJobRepository {
  abstract createMany(jobs: IPrintJobCreate[], options?: { tx?: PrismaTransaction }): Promise<void>;
  abstract findRowById(id: string, options?: { tx?: PrismaTransaction }): Promise<IPrintJobRow | null>;
  /** Unprinted jobs younger than `since`, oldest first, each with its printer and tickets. */
  abstract findPending(branchId: string, since: Date, options?: { tx?: PrismaTransaction }): Promise<IPrintJob[]>;
  /** True only for the one caller that got it — a job already claimed within `staleBefore` is left alone. */
  abstract claim(id: string, claimant: string, now: Date, staleBefore: Date, options?: { tx?: PrismaTransaction }): Promise<boolean>;
  /** Ticket ids that have a slip still waiting on an active printer, so the front of house can warn about them. */
  abstract findPendingTicketIds(branchId: string, since: Date, options?: { tx?: PrismaTransaction }): Promise<string[]>;
  /** Jobs for this order that a printing PC tried and could not finish — still unprinted, with the reason. */
  abstract findFailedByOrder(orderId: string, options?: { tx?: PrismaTransaction }): Promise<IPrintJobFailure[]>;
  /** Puts every unprinted job of this order back in the queue as new, unless a PC holds a live claim (after `staleBefore`); returns the tickets they carry. */
  abstract retryFailedByOrder(orderId: string, now: Date, staleBefore: Date, options?: { tx?: PrismaTransaction }): Promise<string[]>;
  /** Tickets of this order that some unprinted job still carries (waiting, failed or mid-print). */
  abstract unprintedTicketIdsByOrder(orderId: string, options?: { tx?: PrismaTransaction }): Promise<string[]>;
  abstract complete(id: string, at: Date, options?: { tx?: PrismaTransaction }): Promise<void>;
  /** Releases the claim — but only if `claimant` still holds it, so a slow PC can't undo another's live print. */
  /** True when this claimant held it and it was given back; false when it held nothing to give back. */
  abstract fail(id: string, claimant: string, error: string, options?: { tx?: PrismaTransaction }): Promise<boolean>;
}
