import { Injectable } from "@nestjs/common";
import { NotFoundException } from "../../../../common/exceptions";
import { PrismaService } from "../../../../common/prisma";
import { PublicBranchService } from "../../../branches/application/public-branch.service";
import { RESTAURANT_ERROR_MESSAGES } from "../../../restaurants/domain/constants";
import { RestaurantRepository } from "../../../restaurants/domain/repositories/restaurant.repository";
import { IPairRow, PAIRING_MIN_CO_ORDERS, scorePairs } from "../../domain/utils/pairings.util";
import { FetchMenuHighlightsQuery } from "../../interfaces/http/validations/fetch-menu-highlights.validation";

const CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * `dishId -> dishIds ordered with it most`, from what this branch's diners actually put in the same
 * dining session. The diner app already holds the menu, so it filters availability and ranks against
 * the live cart itself; this only supplies the pairs.
 *
 * ponytail: computed on demand over the last 180 days and cached in memory per instance. Move to a table + cron past ~100k order items.
 */
@Injectable()
export class FetchMenuPairingsUsecase {
  private readonly cache = new Map<string, { at: number; data: Promise<Record<string, string[]>> }>();

  constructor(
    private readonly restaurantRepository: RestaurantRepository,
    private readonly publicBranchService: PublicBranchService,
    private readonly prisma: PrismaService
  ) {}

  async execute(restaurantSlug: string, query: FetchMenuHighlightsQuery = {}): Promise<Record<string, string[]>> {
    const restaurant = await this.restaurantRepository.findBySlug(restaurantSlug);
    if (!restaurant || !restaurant.isActive) throw new NotFoundException(RESTAURANT_ERROR_MESSAGES.NOT_FOUND);
    const branch = await this.publicBranchService.resolveOrDefault(restaurant.id, query);
    return this.forBranch(branch.id);
  }

  /** For staff, whose token already says which branch they are working in. */
  forBranch(branchId: string): Promise<Record<string, string[]>> {
    const hit = this.cache.get(branchId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

    // The promise itself is cached, so concurrent cold requests share one query; a failure is not kept.
    const data = this.compute(branchId);
    this.cache.set(branchId, { at: Date.now(), data });
    data.catch(() => this.cache.delete(branchId));
    return data;
  }

  private async compute(branchId: string): Promise<Record<string, string[]>> {
    const rows = await this.prisma.$queryRaw<IPairRow[]>`
      WITH basket AS (
        SELECT DISTINCT o.session_id AS s, oi.dish_id AS d
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN dishes di ON di.id = oi.dish_id
        WHERE o.branch_id = ${branchId}::uuid
          AND o.created_at > now() - interval '180 days'
          AND o.status <> 'CANCELLED' AND oi.status <> 'CANCELLED'
          AND di.kind = 'SINGLE' AND di.is_archived = false
      ), cnt AS (SELECT d, COUNT(*) AS n FROM basket GROUP BY d),
      tot AS (SELECT COUNT(DISTINCT s) AS n FROM basket)
      SELECT x.d::text AS a, y.d::text AS b, COUNT(*)::int AS co, ca.n::int AS na, cb.n::int AS nb, (SELECT n FROM tot)::int AS total
      FROM basket x
      JOIN basket y ON y.s = x.s AND y.d <> x.d
      JOIN cnt ca ON ca.d = x.d
      JOIN cnt cb ON cb.d = y.d
      GROUP BY x.d, y.d, ca.n, cb.n
      HAVING COUNT(*) >= ${PAIRING_MIN_CO_ORDERS}`;

    return scorePairs(rows);
  }
}
