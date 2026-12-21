// #8396 — in TV play, a phone must not reveal who won before the TV has played
// the final replay. Pure decision so it is testable without Convex or React.

/** How long a phone waits on the TV before showing the result anyway. */
export const RESULT_HOLD_MAX_MS = 150_000;

export interface ResultHoldInput {
  /** This phone is a controller (board on a TV): it does not replay turns itself. */
  controller: boolean;
  status: 'lobby' | 'active' | 'finished';
  currentTurn: number;
  /**
   * Last turn a TV reported having played (games.tvPlayed). null = no TV has
   * ever reported for this game: nothing to wait for, so nothing is held.
   */
  tvPlayedThrough: number | null;
  /** The player tapped "Show the result now" or the wait timed out. */
  released: boolean;
}

/** True while the phone should show "the final replay is on the TV" instead of the winner. */
export function holdResult(i: ResultHoldInput): boolean {
  if (!i.controller || i.released || i.status !== 'finished') return false;
  if (i.tvPlayedThrough === null) return false;
  return i.tvPlayedThrough < i.currentTurn - 1;
}
