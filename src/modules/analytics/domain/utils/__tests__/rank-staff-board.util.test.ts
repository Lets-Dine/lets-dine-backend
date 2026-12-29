import { rankStaffBoard } from "../rank-staff-board.util";

const row = (memberId: string, value: number) => ({ memberId, name: memberId, value });

describe("rankStaffBoard", () => {
  it("should share a place on a tie and keep everyone tied for third in the top", () => {
    // Arrange / Act
    const board = rankStaffBoard([row("a", 10), row("b", 10), row("c", 7), row("d", 5), row("e", 5), row("f", 1)], "f");

    // Assert
    expect(board.top.map(entry => [entry.memberId, entry.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ]);
    expect(board.me).toEqual({ rank: 6, value: 1, behindBy: 4 });
  });

  it("should give the leader no gap and never rank anyone on zero", () => {
    // Arrange / Act
    const leader = rankStaffBoard([row("a", 4), row("b", 0)], "a");
    const idle = rankStaffBoard([row("a", 4), row("b", 0)], "b");
    const absent = rankStaffBoard([row("a", 4)], "z");

    // Assert
    expect(leader.me).toEqual({ rank: 1, value: 4, behindBy: null });
    expect(idle.top.map(entry => entry.memberId)).toEqual(["a"]);
    expect(idle.me).toEqual({ rank: null, value: 0, behindBy: 4 });
    expect(absent.me).toEqual({ rank: null, value: 0, behindBy: 4 });
  });

  it("should measure the gap to the next place up, not to the leader", () => {
    // Arrange / Act
    const board = rankStaffBoard([row("a", 9), row("b", 6), row("c", 2)], "c");

    // Assert
    expect(board.me).toEqual({ rank: 3, value: 2, behindBy: 4 });
  });
});
