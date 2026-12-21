// Who may take a seat in a game that has already started. Pure, so the Convex
// mutations and the tests share it.

export interface LateJoinInput {
  status: 'lobby' | 'active' | 'finished';
  currentTurn: number;
  /** A turns row exists for turn 1: the first turn has been played out. */
  turnOnePlayed: boolean;
  seated: number;
  seats: number;
}

/**
 * #8400: a game started too early still takes new players until its first
 * turn has played; turn 1 is then dealt again with them in it. null = may
 * join; otherwise the reason, said to the joiner.
 */
export function lateJoinRefusal(i: LateJoinInput): string | null {
  if (i.status === 'finished') return 'That game is over.';
  if (i.status === 'active' && (i.currentTurn !== 1 || i.turnOnePlayed)) {
    return 'That game is past its first turn, so it has no room for new players.';
  }
  if (i.seated >= i.seats) return `That game is full (${i.seats} players max).`;
  return null;
}

/** Key for a programming screen: it starts fresh when turn 1 is dealt again for a late joiner. */
export function programmingKey(currentTurn: number, playerCount: number): string {
  return `${currentTurn}:${playerCount}`;
}

export interface RejoinInput {
  status: 'lobby' | 'active' | 'finished';
  /** The caller already holds a seat in this game. */
  callerSeated: boolean;
  /** Somebody sits in the seat asked for. */
  seatTaken: boolean;
}

/**
 * #8401, Jackbox-style: a player whose phone dropped (new phone, cleared
 * browser) picks their name to move their seat to this device. Only while the
 * game is on; a lobby seat is simply joined again. null = allowed.
 */
export function rejoinRefusal(i: RejoinInput): string | null {
  if (i.status === 'lobby') return 'That game hasn’t started; join it instead.';
  if (i.status === 'finished') return 'That game is over.';
  if (i.callerSeated) return 'You already have a seat in this game.';
  if (!i.seatTaken) return 'Nobody is in that seat.';
  return null;
}
