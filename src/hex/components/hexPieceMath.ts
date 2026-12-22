// Pure motion for the hex board's living pieces: the army-ant columns on the
// belts and the Trapdoor Spider's lunge. No three.js here, so it is tested on
// its own (hexPieceMath.test.ts) and hexScene.ts only applies the numbers.

/** World units an ant walks along its hex: edge to edge, less a margin. */
export const ANT_SPAN = 0.84;
/** Ambient walking speed on a normal belt, world units per second. */
export const ANT_SPEED = 0.3;
/** Express belts march this many times faster, and carry more ants. */
export const ANT_EXPRESS_SPEED = 2;
/** Ants per lane per hex. */
export const ANTS_PER_LANE = { normal: 2, express: 3 } as const;
/** Two lanes, down the verges: the middle is left clear for the trail's arrow. */
export const ANT_LANES = [-0.31, 0.31] as const;
/** Fraction of the walk spent shrinking in or out at the hex's edges. */
const ANT_FADE = 0.12;

export interface AntPose {
  /** Along the belt's facing, from the hex centre. */
  along: number;
  /** Across it (positive = to the belt's right). */
  across: number;
  /** 0 at the hex edges, 1 in the middle: ants dip in and out between hexes. */
  scale: number;
  /** Small side-to-side yaw, radians: the scurry. */
  wiggle: number;
}

const frac = (x: number) => x - Math.floor(x);

/**
 * Where ant `slot` of lane `lane` is after the column has marched `distance`
 * world units. Lanes are staggered half a gap so the two never march in step.
 */
export function antPose(distance: number, lane: number, slot: number, perLane: number): AntPose {
  const t = frac(distance / ANT_SPAN + (slot + (lane % 2) * 0.5) / perLane);
  const edge = Math.min(t, 1 - t) / ANT_FADE;
  return {
    along: -ANT_SPAN / 2 + ANT_SPAN * t,
    across: ANT_LANES[lane % ANT_LANES.length],
    scale: Math.min(1, Math.max(0, edge)),
    wiggle: 0.22 * Math.sin(2 * Math.PI * (t * 4 + slot * 0.37 + lane * 0.21)),
  };
}

/** How long a belt event hurries the ants, seconds (the boost's time constant). */
const HURRY_TAU = 0.5;
/** Peak speed multiplier the moment a belt carries a racer. */
const HURRY_PEAK = 3;

/** Speed multiplier `since` seconds after a belt moved someone. */
export function hurryFactor(since: number): number {
  if (!(since >= 0) || !Number.isFinite(since)) return 1;
  return 1 + HURRY_PEAK * Math.exp(-since / HURRY_TAU);
}

// ------------------------------------------------------------ trapdoor spider

/** The whole lunge, seconds: lid flies open, spider rears up, drops, lid shuts. */
export const SPIDER_POP = 1.4;
/** The lid rests a crack open -- trapdoor spiders wait with it ajar. */
export const LID_REST = 0.14;
const LID_OPEN = 1.9;
/** How high the spider rears, world units above its resting height. */
const SPIDER_RISE = 0.2;

const ease = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));

/**
 * The lunge at `t` seconds: the lid's opening angle (radians) and how far the
 * spider has risen. Rest before 0 and from SPIDER_POP on, so it always settles.
 */
export function spiderPop(t: number): { lid: number; rise: number } {
  if (!(t > 0) || t >= SPIDER_POP) return { lid: LID_REST, rise: 0 };
  const open = t < 0.22 ? ease(t / 0.22) : t < 1.0 ? 1 : 1 - ease(clamp01((t - 1.0) / 0.4));
  const u = clamp01((t - 0.08) / 1.0);
  return {
    lid: LID_REST + (LID_OPEN - LID_REST) * open,
    rise: SPIDER_RISE * Math.sin(Math.PI * u),
  };
}
