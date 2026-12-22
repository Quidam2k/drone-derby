// The timing and paths behind the garden's effects (./hexFx), free of `three`
// so the tests can hold them to the replay's clock.
//
// The clock to beat: the replay shows an event only for as long as the NEXT
// event asks for (HexReplayPlayer), so a shot that hits is on screen for the
// 300 ms its `damage` takes. Everything an event has to SAY lands inside that;
// what follows is only aftermath, and nothing waits for it.

import { edgeFall } from '../../components/board3d/effectMath';

export const clamp01 = (t: number) => (t > 0 ? (t < 1 ? t : 1) : 0);

export function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a || 1));
  return t * t * (3 - 2 * t);
}

/** Seconds: the breath leaves the pipe, the dart leaves with it and lands. */
export const DART = { leave: 0.04, land: 0.16, stuck: 1.1, streak: 0.78 } as const;
/** Magic Missiles gather in the crystal a little longer, and weave as they fly. */
export const MISSILE = { leave: 0.06, land: 0.21, trail: 0.85 } as const;

export interface Streak {
  /** Where along the path (0-1) the streak starts and ends. */
  tail: number;
  head: number;
  alpha: number;
}

/**
 * The line a shot leaves: its head flies with the dart, and the WHOLE path stays
 * drawn for the shot's event; only then does the tail catch up.
 */
export function shotStreak(t: number, leave: number, land: number, life: number): Streak {
  const held = 0.55;
  return {
    head: clamp01((t - leave) / (land - leave)),
    tail: 0.85 * smooth(held, life, t),
    alpha: t < leave ? 0 : 1 - 0.35 * smooth(land + 0.1, held, t) - 0.65 * smooth(held, life, t),
  };
}

/** Sideways and upward weave of one of the two missiles, `s` hexes along its path. Nothing at either end. */
export function braid(s: number, length: number, strand: 0 | 1): { side: number; up: number } {
  const ends = smooth(0, 0.35, s) * smooth(0, 0.35, length - s);
  const a = s * 4.6 + strand * Math.PI;
  return { side: Math.sin(a) * 0.17 * ends, up: Math.cos(a) * 0.1 * ends };
}

/** A stuck dart shivers this far (radians) at first, and is still within the second (the shader, pose `aim`). */
export const QUIVER = 0.42;

/** The rig eases to its next hex with this time constant (board3d/robots). */
const RUN_TAU = 0.1;
/** When a running racer has covered `f` (0-1) of the step to its next hex. */
export function reachedAt(f: number): number {
  return -RUN_TAU * Math.log(1 - Math.min(0.99, Math.max(0, f)));
}

/** Seconds the rig's tumble off the edge lasts (board3d/robots), and how deep the ditch is. */
const EDGE_SECONDS = 0.72;
/** When a racer over the edge meets the brambles `depth` below, and how far out. */
export function brambleLanding(depth: number): { t: number; out: number } {
  for (let u = 0.3; u < 1; u += 0.01) {
    const p = edgeFall(u);
    if (p.y <= -depth) return { t: u * EDGE_SECONDS, out: p.out };
  }
  return { t: EDGE_SECONDS, out: edgeFall(1).out };
}

/** Height of the light that jumps between two portals `length` apart, `s` (0-1) of the way. */
export function portalArc(s: number, length: number): number {
  return 0.25 + 4 * s * (1 - s) * Math.min(1.9, 0.55 + length * 0.16);
}

/** How long the winner's finale runs, and when each of the flags goes up. */
export const FINALE_SECONDS = 5;
export function finaleBursts(flags: number): number[] {
  if (flags <= 0) return [];
  // The first at once, for a TV that moves on early; the last with a second and a half to fall.
  const step = Math.min(0.55, (FINALE_SECONDS - 2.1) / flags);
  return Array.from({ length: flags }, (_, i) => 0.35 + i * step);
}

/** A repeatable stream of numbers in [0, 1), so an event always looks the same. */
export function dice(...seed: number[]): () => number {
  let h = 2166136261;
  for (const v of seed) h = Math.imul(h ^ Math.round(v * 100), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
