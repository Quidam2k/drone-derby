import type { Facing, Hex } from './types';

export const FACINGS: readonly Facing[] = [0, 1, 2, 3, 4, 5];

/** Axial step for each facing, clockwise. Opposite facings are negatives. */
export const FACING_VECTORS: Readonly<Record<Facing, Hex>> = {
  0: { q: 0, r: -1 },
  1: { q: 1, r: -1 },
  2: { q: 1, r: 0 },
  3: { q: 0, r: 1 },
  4: { q: -1, r: 1 },
  5: { q: -1, r: 0 },
};

/** Rotate a facing by sixth turns (60° each); positive = clockwise. */
export function rotate(f: Facing, sixthTurnsCW: number): Facing {
  return ((((f + sixthTurnsCW) % 6) + 6) % 6) as Facing;
}

export function opposite(f: Facing): Facing {
  return rotate(f, 3);
}

export function step(pos: Hex, f: Facing): Hex {
  const v = FACING_VECTORS[f];
  return { q: pos.q + v.q, r: pos.r + v.r };
}

export function sameHex(a: Hex, b: Hex): boolean {
  return a.q === b.q && a.r === b.r;
}

/** Key of a hex in a sparse cell map: `"q,r"`. */
export function hexKey(pos: Hex): string {
  return `${pos.q},${pos.r}`;
}

export function parseKey(key: string): Hex {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

/** Steps between two hexes, ignoring walls. */
export function distance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** The six adjacent hexes, in facing order 0..5. */
export function neighbors(pos: Hex): Hex[] {
  return FACINGS.map((f) => step(pos, f));
}

/**
 * Signed sixth-turns clockwise that take `from` to `to`, by the short way:
 * -2..3 (an about-face is 3).
 */
export function turnBetween(from: Facing, to: Facing): number {
  const cw = (((to - from) % 6) + 6) % 6;
  return cw > 3 ? cw - 6 : cw;
}
