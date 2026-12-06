// The name a seat plays under when nobody typed one: the same "Player N" its
// name box shows as a placeholder. Shared by both hot-seat setups and the
// Convex create/join mutations, so a blank name never blocks a game.

export function defaultPlayerName(seat: number): string {
  return `Player ${seat + 1}`;
}

/**
 * `defaultPlayerName(seat)`, or the next free "Player N" after it when that
 * one is taken (compared case-blind, as the server compares names).
 */
export function freeDefaultName(seat: number, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  for (let s = seat; ; s++) {
    const name = defaultPlayerName(s);
    if (!used.has(name.toLowerCase())) return name;
  }
}
