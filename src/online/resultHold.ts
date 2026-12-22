// #8396, #8414 — in TV play, a phone must not reveal the result of a turn (the
// winner, damage, a smaller hand, new positions, anything) before the TV has
// played that turn's replay. Pure decision so it is testable without Convex or
// React.

/** How long a phone waits on the TV before showing the result anyway. */
export const RESULT_HOLD_MAX_MS = 150_000;

/** In a timed game the hold lets go when this little programming time is left. */
export const RESULT_HOLD_MIN_PROGRAM_MS = 30_000;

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
  /**
   * Last turn the player let go of (tapped "show me now", the wait timed out,
   * or already marked seen). Per turn, so skipping one turn's wait never skips
   * the next one.
   */
  releasedThrough: number;
  /** When the current turn auto-fills (timed games); null = untimed. */
  turnDeadline: number | null;
  /** The game's per-turn limit (ms); null = untimed. */
  turnTimerMs: number | null;
  now: number;
}

/** How much programming time a hold always leaves: 30s, or half a short timer. */
export function minProgramMs(turnTimerMs: number | null): number {
  return turnTimerMs === null
    ? RESULT_HOLD_MIN_PROGRAM_MS
    : Math.min(RESULT_HOLD_MIN_PROGRAM_MS, turnTimerMs / 2);
}

/**
 * Executed turns this viewer has not watched. `seenThrough` is a player's
 * lastSeenTurn, or the TV's for a host without a seat; null = no TV has ever
 * reported, so there is no replay to wait for.
 */
export function unseenTurns(currentTurn: number, seenThrough: number | null): number {
  return seenThrough === null ? 0 : Math.max(0, currentTurn - 1 - seenThrough);
}

/**
 * Where a TV that just opened (or reloaded) starts: the last turn it counts as
 * already played. It skips the backlog, except when the newest turn has not
 * finished on any TV yet: then it plays that turn itself, so its first report
 * never releases the phones while the replay is still running.
 */
export function tvStartTurn(currentTurn: number, tvPlayedThrough: number | null): number {
  const latest = currentTurn - 1;
  return tvPlayedThrough === latest - 1 ? latest - 1 : latest;
}

/** True while the phone should show "that turn is playing on the TV" instead of its result. */
export function holdResult(i: ResultHoldInput): boolean {
  if (!i.controller || i.status === 'lobby') return false;
  if (i.tvPlayedThrough === null) return false;
  const latest = i.currentTurn - 1;
  if (latest < 1 || i.releasedThrough >= latest) return false;
  if (i.tvPlayedThrough >= latest) return false;
  // Only a TV that kept up: one more than a turn behind has been closed or
  // gone to sleep, and must not cost every phone the wait on every turn.
  if (i.tvPlayedThrough < latest - 1) return false;
  // A timed turn keeps running while the TV plays; never let the hold eat it.
  if (
    i.status === 'active' &&
    i.turnDeadline !== null &&
    i.turnDeadline - i.now <= minProgramMs(i.turnTimerMs)
  ) {
    return false;
  }
  return true;
}
