import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { KitchenStation } from "@prisma/client";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules, PlatformGuard } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { buildHttpResponse } from "../../../../common/utils";
import { type IDiningSession } from "../../../dining-sessions/domain/interfaces/dining-session.interface";
import { DinerSession } from "../../../dining-sessions/interfaces/http/decorators/diner-session.decorator";
import { DinerSessionGuard } from "../../../dining-sessions/interfaces/http/guards/diner-session.guard";
import {
  branchOrdersScope,
  branchStationScope,
  OutboxPruneResultDto,
  OutboxStatsDto,
  RealtimeOutboxService,
  sessionScope,
  SyncResponseDto,
} from "../../application/realtime-outbox.service";

const SYNC_OK = { key: "REALTIME_SYNC_FETCHED", message: "Realtime events fetched." };
const OUTBOX_STATS_OK = { key: "REALTIME_OUTBOX_STATS", message: "Realtime outbox stats fetched." };
const OUTBOX_PRUNED_OK = { key: "REALTIME_OUTBOX_PRUNED", message: "Realtime outbox pruned." };

@Controller()
export class RealtimeSyncController {
  constructor(private readonly outbox: RealtimeOutboxService) {}

  /** Staff cursor sync for the branch pass (`station` omitted) or a single kitchen/bar screen (`station=KITCHEN|BAR`). */
  @Get("restaurant/sync")
  @UseGuards(AuthGuard, AbilityGuard)
  @CheckPolicies(checkPermissionRules([["orders:view"]]))
  async syncStaff(
    @AuthUser() authEntity: AuthEntity,
    @Query("after") after?: string,
    @Query("station") station?: string
  ): Promise<IHttpResponse<SyncResponseDto>> {
    const validStation = station && Object.values(KitchenStation).includes(station as KitchenStation) ? (station as KitchenStation) : null;
    const scope = validStation ? branchStationScope(authEntity.branchId, validStation) : branchOrdersScope(authEntity.branchId);
    const result = await this.outbox.fetchSince(scope, after);
    return buildHttpResponse(result, SYNC_OK);
  }

  /** Diner cursor sync for the active table/floor/delivery visit (`order.updated` and `session.ended`). */
  @Get("public/sync")
  @UseGuards(DinerSessionGuard)
  async syncDiner(@DinerSession() session: IDiningSession, @Query("after") after?: string): Promise<IHttpResponse<SyncResponseDto>> {
    const result = await this.outbox.fetchSince(sessionScope(session.id), after);
    return buildHttpResponse(result, SYNC_OK);
  }

  /** Platform operator: inspect realtime outbox row count and oldest entry. */
  @Get("platform/realtime-outbox")
  @UseGuards(PlatformGuard)
  async outboxStats(): Promise<IHttpResponse<OutboxStatsDto>> {
    const stats = await this.outbox.stats();
    return buildHttpResponse(stats, OUTBOX_STATS_OK);
  }

  /** Platform operator: prune old rows from the realtime outbox (`olderThanMinutes: 0` clears all). */
  @Post("platform/realtime-outbox/prune")
  @HttpCode(HttpStatus.OK)
  @UseGuards(PlatformGuard)
  async pruneOutbox(@Body() body?: { olderThanMinutes?: number }): Promise<IHttpResponse<OutboxPruneResultDto>> {
    const result = await this.outbox.prune(body?.olderThanMinutes);
    return buildHttpResponse(result, OUTBOX_PRUNED_OK);
  }
}
