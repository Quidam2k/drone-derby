// Putting a card into a register: the one rule both programming views share,
// whichever way the card arrived (tap a register, tap the card twice, drag,
// Enter/Space). Pure, so it is tested without a DOM.

/** Index of the first register that is empty and not locked, or -1. */
export function firstFree<C>(slots: readonly (C | null)[], isLocked: (i: number) => boolean): number {
  return slots.findIndex((c, i) => c === null && !isLocked(i));
}

/**
 * `card` into register `i`. A card already there goes back to the hand (the
 * hand shows whatever no register holds); the same card in another register
 * moves rather than duplicates. A locked register refuses.
 */
export function placeCard<C extends { id: string }>(
  slots: readonly (C | null)[],
  card: C,
  i: number,
  isLocked: (i: number) => boolean,
): (C | null)[] {
  if (i < 0 || i >= slots.length || isLocked(i)) return [...slots];
  return slots.map((c, j) => (j === i ? card : c?.id === card.id ? null : c));
}
