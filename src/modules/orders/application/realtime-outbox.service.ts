import { Injectable, Logger } from "@nestjs/common";
import { OnEvent } from "@nestjs/event-emitter";
import { KitchenStation, Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { type IDiningSession, type IServiceRequest } from "../../dining-sessions/domain/interfaces/dining-session.interface";
import { KITCHEN_TICKET_CREATED, KITCHEN_TICKET_READY, KITCHEN_TICKET_UPDATED, PRINT_QUEUED } from "./kitchen-ticket.service";
import { type IKitchenTicket } from "../domain/interfaces/kitchen-ticket.interface";
import { type IOrderWithItems } from "../domain/interfaces/order.interface";

export const branchOrdersScope = (branchId: string) => `branch:${branchId}:orders`;
export const branchStationScope = (branchId: string, station: KitchenStation) => `branch:${branchId}:station:${station}`;
export const sessionScope = (sessionId: string) => `session:${sessionId}`;

export interface SyncEventDto {
  id: string;
  event: string;
  payload: unknown;
}

export interface SyncResponseDto {
  cursor: string;
  events: SyncEventDto[];
  reset: boolean;
}

export interface OutboxStatsDto {
  total: number;
  oldestAt: string | null;
}

export interface OutboxPruneResultDto {
  deleted: number;
  remaining: number;
}

const MAX_BATCH = 200;
const RETENTION_MS = 15 * 60_000;

/**
 * Mirrors `OrdersGateway` into a Postgres outbox table so clients running in
 * websocketless/polling mode (e.g. serverless Vercel without Fluid) receive the
 * exact same events via `GET /restaurant/sync` and `GET /public/sync`.
 */
@Injectable()
export class RealtimeOutboxService {
  private readonly logger = new Logger(RealtimeOutboxService.name);

  constructor(private readonly prisma: PrismaService) {}

  private append(rows: { scope: string; event: string; payload: unknown }[]): void {
    const data = rows.map(row => ({
      scope: row.scope,
      event: row.event,
      payload: row.payload as Prisma.InputJsonValue,
    }));
    void this.prisma.realtimeEvent
      .createMany({ data })
      .then(() => {
        // ponytail: probabilistic prune on 1% of writes — no cron needed on serverless; move to a scheduled job if write volume gets high.
        if (Math.random() < 0.01) {
          void this.prisma.realtimeEvent
            .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } } })
            .catch(() => {});
        }
      })
      .catch(err => this.logger.warn(`Failed to write realtime outbox: ${err instanceof Error ? err.message : String(err)}`));
  }

  @OnEvent("order.created")
  handleOrderCreated(order: IOrderWithItems): void {
    this.append([{ scope: branchOrdersScope(order.branchId), event: "order.created", payload: order }]);
  }

  @OnEvent("order.updated")
  handleOrderUpdated(order: IOrderWithItems): void {
    const rows: { scope: string; event: string; payload: unknown }[] = [
      { scope: branchOrdersScope(order.branchId), event: "order.updated", payload: order },
    ];
    if (order.sessionId) rows.push({ scope: sessionScope(order.sessionId), event: "order.updated", payload: order });
    this.append(rows);
  }

  @OnEvent(KITCHEN_TICKET_CREATED)
  handleKitchenTicketCreated(ticket: IKitchenTicket): void {
    this.appendStation(ticket, KITCHEN_TICKET_CREATED);
  }

  @OnEvent(KITCHEN_TICKET_UPDATED)
  handleKitchenTicketUpdated(ticket: IKitchenTicket): void {
    this.appendStation(ticket, KITCHEN_TICKET_UPDATED);
  }

  @OnEvent(KITCHEN_TICKET_READY)
  handleKitchenTicketReady(ticket: IKitchenTicket): void {
    this.appendStation(ticket, KITCHEN_TICKET_READY);
  }

  @OnEvent(PRINT_QUEUED)
  handlePrintQueued({ branchId }: { branchId: string }): void {
    this.append([{ scope: branchOrdersScope(branchId), event: PRINT_QUEUED, payload: {} }]);
  }

  @OnEvent("session.ended")
  handleSessionEnded(session: IDiningSession): void {
    this.append([{ scope: sessionScope(session.id), event: "session.ended", payload: session }]);
  }

  @OnEvent("session.billed")
  handleSessionBilled({ branchId, sessionId }: { restaurantId: string; branchId: string; sessionId: string }): void {
    this.append([{ scope: branchOrdersScope(branchId), event: "session.billed", payload: { sessionId } }]);
  }

  @OnEvent("service.requested")
  handleServiceRequested(request: IServiceRequest): void {
    this.append([{ scope: branchOrdersScope(request.branchId), event: "service.requested", payload: request }]);
  }

  private appendStation(ticket: IKitchenTicket, event: string): void {
    this.append([
      { scope: branchStationScope(ticket.branchId, ticket.station), event, payload: ticket },
      { scope: branchOrdersScope(ticket.branchId), event, payload: ticket },
    ]);
  }

  async fetchSince(scope: string, afterRaw?: string): Promise<SyncResponseDto> {
    const after = afterRaw && /^\d+$/.test(afterRaw) ? BigInt(afterRaw) : null;

    if (after === null) {
      const latest = await this.prisma.realtimeEvent.findFirst({
        where: { scope },
        orderBy: { id: "desc" },
        select: { id: true },
      });
      return { cursor: latest ? latest.id.toString() : "0", events: [], reset: false };
    }

    const rows = await this.prisma.realtimeEvent.findMany({
      where: { scope, id: { gt: after } },
      orderBy: { id: "asc" },
      take: MAX_BATCH + 1,
      select: { id: true, event: true, payload: true },
    });

    if (rows.length > MAX_BATCH) {
      const latest = await this.prisma.realtimeEvent.findFirst({
        where: { scope },
        orderBy: { id: "desc" },
        select: { id: true },
      });
      return { cursor: latest ? latest.id.toString() : after.toString(), events: [], reset: true };
    }

    const cursor = rows.length > 0 ? rows[rows.length - 1].id.toString() : after.toString();
    return {
      cursor,
      events: rows.map(r => ({ id: r.id.toString(), event: r.event, payload: r.payload })),
      reset: false,
    };
  }

  async stats(): Promise<OutboxStatsDto> {
    const agg = await this.prisma.realtimeEvent.aggregate({
      _count: { _all: true },
      _min: { createdAt: true },
    });
    return {
      total: agg._count._all,
      oldestAt: agg._min.createdAt ? agg._min.createdAt.toISOString() : null,
    };
  }

  async prune(olderThanMinutes = 15): Promise<OutboxPruneResultDto> {
    const mins = Number.isFinite(olderThanMinutes) && olderThanMinutes >= 0 ? olderThanMinutes : 15;
    const where = mins === 0 ? {} : { createdAt: { lt: new Date(Date.now() - mins * 60_000) } };
    const [{ count: deleted }, remaining] = await Promise.all([
      this.prisma.realtimeEvent.deleteMany({ where }),
      this.prisma.realtimeEvent.count({ where: mins === 0 ? { id: { lt: 0n } } : { createdAt: { gte: new Date(Date.now() - mins * 60_000) } } }),
    ]);
    return { deleted, remaining };
  }
}
