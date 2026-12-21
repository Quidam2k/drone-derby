// "Play again" (#8397): a finished game hands everyone a fresh lobby. Pure, so
// both the Convex mutation and the tests run it; the server adds the fresh seed
// and invite code.

/** The parts of a games row a rematch carries over. */
export interface RematchSource<UserId> {
  createdBy: UserId;
  boardName: string;
  board?: unknown;
  gameKind?: 'classic' | 'hex';
  turnTimerMs?: number;
  /** Hard mode (#8402) carries into the rematch. */
  hardMode?: boolean;
}

/** The parts of a players row a rematch carries over. */
export interface RematchSeat<UserId> {
  userId: UserId;
  name: string;
  seat: number;
  /** Favourite robot colours / racers (#8411): carried, so the rematch deals by them too. */
  ranks?: string[];
}

/**
 * Same host, same board snapshot (custom flags and combined courses
 * included), same game, turn timer and hard mode. Everything else starts over.
 */
export function rematchGame<U>(old: RematchSource<U>) {
  return {
    createdBy: old.createdBy,
    boardName: old.boardName,
    status: 'lobby' as const,
    currentTurn: 0,
    ...(old.board !== undefined ? { board: old.board } : {}),
    ...(old.gameKind ? { gameKind: old.gameKind } : {}),
    ...(old.turnTimerMs ? { turnTimerMs: old.turnTimerMs } : {}),
    ...(old.hardMode ? { hardMode: true } : {}),
  };
}

/**
 * Everyone who played sits down again in the same order and under the same
 * name. Seats are re-packed 0..n-1. Favourites carry over (#8411); what was
 * dealt does not, so the new lobby deals afresh from them (and anyone can
 * re-rank there). A seatless host (#8387) had no row, so stays seatless.
 */
export function rematchSeats<U>(players: readonly RematchSeat<U>[]) {
  return [...players]
    .sort((a, b) => a.seat - b.seat)
    .map((p, seat) => ({
      userId: p.userId,
      name: p.name,
      seat,
      lastSeenTurn: 0,
      ...(p.ranks?.length ? { ranks: p.ranks } : {}),
    }));
}
