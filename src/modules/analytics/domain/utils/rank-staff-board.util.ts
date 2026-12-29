import { IStaffBoard } from "../interfaces/staff-board.interface";

const TOP = 3;

/**
 * Ranks by `value`, highest first; ties share a place (10, 10, 7 → 1, 1, 3). Nobody with 0 is ranked —
 * an empty shift should not crown anyone.
 */
export function rankStaffBoard(rows: { memberId: string; name: string; value: number }[], viewerMemberId: string): IStaffBoard {
  const ranked = rows
    .filter(row => row.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map((row, _index, all) => ({ ...row, rank: all.findIndex(other => other.value === row.value) + 1 }));

  const mine = ranked.find(row => row.memberId === viewerMemberId);
  const value = mine?.value ?? 0;
  const nextUp = ranked.filter(row => row.value > value).at(-1);

  return {
    top: ranked.filter(row => row.rank <= TOP),
    me: { rank: mine?.rank ?? null, value, behindBy: nextUp ? nextUp.value - value : null },
  };
}
