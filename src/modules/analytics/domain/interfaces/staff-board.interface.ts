export interface IStaffBoardEntry {
  memberId: string;
  name: string;
  rank: number;
  value: number;
}

/** One race: the top three, and where the viewer stands. No revenue — this is shown to every staff member. */
export interface IStaffBoard {
  top: IStaffBoardEntry[];
  /** Null rank until the viewer has anything on the board; `behindBy` is the gap to the next place up, null at #1. */
  me: { rank: number | null; value: number; behindBy: number | null };
}

export interface IStaffBoards {
  period: "today" | "week";
  /** Orders they took (put at least one line on). */
  orders: IStaffBoard;
  /** Suggested dishes they sold. */
  suggestions: IStaffBoard;
}
