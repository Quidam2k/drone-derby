/**
 * Robots sharing a square (#8405): a virtual robot sits on the same square as
 * another, and the one drawn on top would hide the one under it. Each robot
 * after the first on its square is nudged by STACK_SHIFT of a tile per step,
 * so both stay visible. Shared by the 2D and 3D boards of both games.
 */
export const STACK_SHIFT = 0.22;

/** How many earlier visible items share item `i`'s square — 0 for the first. */
export function stackIndex<T extends { visible: boolean }>(
  items: readonly T[],
  i: number,
  same: (a: T, b: T) => boolean,
): number {
  let k = 0;
  for (let j = 0; j < i; j++) if (items[j].visible && same(items[j], items[i])) k++;
  return k;
}
