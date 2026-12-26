/** One co-ordered pair from the basket query: how often A and B shared a dining session, against how often each sold alone. */
export interface IPairRow {
  a: string;
  b: string;
  co: number;
  na: number;
  nb: number;
  total: number;
}

export const PAIRING_MIN_CO_ORDERS = 3;
export const PAIRING_TOP_N = 8;

/**
 * "Goes with" per dish: lift (how much likelier B is with A than overall) weighted by ln(1 + co)
 * so a pair seen 3 times can't outrank one seen 80 times. Lift <= 1 is no better than chance, so it is dropped.
 */
export function scorePairs(rows: IPairRow[], minCo = PAIRING_MIN_CO_ORDERS, topN = PAIRING_TOP_N): Record<string, string[]> {
  const scored = new Map<string, { b: string; score: number }[]>();
  for (const { a, b, co, na, nb, total } of rows) {
    if (co < minCo) continue;
    const lift = (co * total) / (na * nb);
    if (lift <= 1) continue;
    const list = scored.get(a) ?? [];
    list.push({ b, score: lift * Math.log(1 + co) });
    scored.set(a, list);
  }
  const out: Record<string, string[]> = {};
  for (const [a, list] of scored)
    out[a] = list
      .sort((x, y) => y.score - x.score)
      .slice(0, topN)
      .map(p => p.b);
  return out;
}
