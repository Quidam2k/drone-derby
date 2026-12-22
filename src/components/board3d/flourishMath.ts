// The two CAMERA FLOURISHES, deliberately free of `three`.
//
// Fourth module in the ./viewMath, ./directorMath, ./lightMath pattern: plain
// numbers in, plain numbers out, node-testable without a DOM or a GPU.
// ./camera.ts holds only the three.js that composes these onto the live pose.
//
// Everything before this phase framed the action competently and never
// *performed*: winning the game looked exactly like claiming a checkpoint, and
// a cross-board whip re-aim looked exactly like a two-tile nudge apart from
// being faster. These are the two curves that close that gap, and they are both
// deliberately small — a camera flourish only reads if it is subtle.
//
// THE ONE RULE, shared with ./lightMath and for the same reason: BOTH CURVES
// RETURN EXACTLY THEIR RESTING VALUE OUTSIDE THEIR LIVE RANGE, from a branch
// rather than from the tail of a sine. ./scene.ts's render loop sleeps when
// nothing reports movement, so a flourish that decayed asymptotically would
// hold the loop open forever, and one that ended a float epsilon off would
// leave the player's camera permanently a hair rotated or a hair wide. That is
// invisible in the browser — every builtin board has belts and never settles —
// so the tests are the only place the guarantee is observable.

import { WHIP_DISTANCE } from './directorMath';
import { nudgeCurve } from './lightMath';

// ------------------------------------------------------------------ win orbit
/**
 * How long the victory sweep lasts. Long enough to read as a deliberate move
 * rather than a jolt, short enough that it is over before the player reaches
 * for the results screen.
 */
export const ORBIT_SECONDS = 1.8;
/**
 * How far the sweep reaches, in RADIANS — about 32 degrees.
 *
 * A SWEEP, NOT AN ORBIT, and the distinction is the whole design. A full
 * revolution swings the camera behind the board and shows the far rim and the
 * backs of every tile; that is not a victory lap, it is a bug report. A third
 * of a right angle is enough parallax to say "something happened" while every
 * piece on the board stays the way up the player left it.
 *
 * Radians because that is what the curve is written in; ./camera.ts converts
 * once at its boundary, where viewMath's degrees begin.
 */
export const ORBIT_PEAK_RAD = 0.55;

/**
 * Radians of yaw offset `t` seconds into a win orbit. EXACTLY 0 outside.
 *
 * Borrows `nudgeCurve`'s shape — up and back down once, zero from a branch at
 * both ends — because the sweep has to come back to PRECISELY where the player
 * left it. This offset is composed on top of the player's own yaw and never
 * written into it, so "precisely" is not a nicety: an orbit that ended at
 * 1e-16 rad would leave the camera fighting its own ease forever.
 */
export function orbitYaw(t: number): number {
  return ORBIT_PEAK_RAD * nudgeCurve(t, ORBIT_SECONDS);
}

// ------------------------------------------------------------------ FOV widen
/**
 * Degrees the field of view opens at the top of a full-length whip.
 *
 * Two degrees on a 20-degree lens, which is about as far as this can go before
 * it stops reading as speed and starts reading as the board changing size. The
 * effect is the projection widening while the framing stays solved at rest —
 * see `fit()` in ./camera.ts, which must keep using the RESTING value or the
 * pull-back compensates and cancels this exactly.
 */
export const FOV_WIDEN_DEG = 2.2;

/**
 * Degrees to add to the resting FOV for a re-aim of `travel` tiles.
 *
 * Scales on the same `min(1, travel / WHIP_DISTANCE)` ramp `easeTau` uses, so
 * "what counts as a whip" has ONE definition rather than two that drift apart.
 * Exactly 0 at travel 0 — a settled camera does no projection work at all.
 */
export function fovWiden(travel: number): number {
  if (!Number.isFinite(travel) || travel <= 0) return 0;
  return FOV_WIDEN_DEG * Math.min(1, travel / WHIP_DISTANCE);
}

// --------------------------------------------------- opening flyover (#7970)
// The first time a board appears on this page the camera opens low and further
// back, with the lit sign and the hall in the picture, then rises onto the
// player's own view. Straight on, never round the side: Todd asked for no
// needless turning (msg 80404). Additive, like the win sweep: it never touches
// the persisted view.

/** Seconds the opening flyover takes. */
export const FLYOVER_SECONDS = 2.4;
/** Where it starts, as offsets from the player's view. */
const FLY_TILT_DEG = -15;
/** Extra pull-back at the start, as a fraction of the settled distance. */
const FLY_PULL = 0.3;

/**
 * How much of the flyover is left: 1 at the start, exactly 0 from
 * FLYOVER_SECONDS on. Ease-in-out, so it leaves gently and lands softly.
 */
export function flyoverWeight(t: number): number {
  if (!Number.isFinite(t) || t >= FLYOVER_SECONDS) return 0;
  if (t <= 0) return 1;
  const u = t / FLYOVER_SECONDS;
  const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  return 1 - e;
}

/** The flyover's offsets at `t`: tilt in DEGREES, pull as a distance fraction. */
export function flyoverOffset(t: number): { tilt: number; pull: number } {
  const w = flyoverWeight(t);
  return { tilt: FLY_TILT_DEG * w, pull: FLY_PULL * w };
}

// ------------------------------------------------------ TV attract sway (#7970)
/** Degrees the couch TV's camera drifts either side, and the seconds per swing. */
export const SWAY_DEG = 14;
const SWAY_PERIOD = 46;
const SWAY_FADE_SECONDS = 4;

/**
 * The couch TV's slow attract drift, in DEGREES of yaw. A sway, not an orbit,
 * for the win sweep's reason: a full turn shows the backs of tiles. Fades in
 * so switching it on never jumps.
 */
export function tvSway(t: number): number {
  if (!Number.isFinite(t) || t <= 0) return 0;
  const fade = Math.min(1, t / SWAY_FADE_SECONDS);
  return SWAY_DEG * fade * Math.sin((2 * Math.PI * t) / SWAY_PERIOD);
}

// ---------------------------------------------------- the winner's dance (#8435)
/** Seconds the winner celebrates before it stands still and the loop may sleep. */
export const PARTY_SECONDS = 14;
const HOP_SECONDS = 0.8;
const HOP_TILES = 0.34;

/**
 * The winner hopping: height in tiles, extra turn in radians, and how tall it
 * stands (1 is its own height). Every third hop is a full spin, which leaves it
 * facing the way it was. Exactly at rest before the start and from the end on.
 */
export function victoryPose(t: number): { y: number; turn: number; tall: number } {
  if (!(t > 0 && t < PARTY_SECONDS)) return { y: 0, turn: 0, tall: 1 };
  const hop = Math.floor(t / HOP_SECONDS);
  // The last hop would be cut off half way: stand still instead.
  if ((hop + 1) * HOP_SECONDS > PARTY_SECONDS) return { y: 0, turn: 0, tall: 1 };
  const u = t / HOP_SECONDS - hop;
  // The first and last fifth of a hop are on the ground: crouch, then land.
  const air = Math.min(1, Math.max(0, (u - 0.2) / 0.6));
  const crouch = u < 0.2 ? Math.sin((u / 0.2) * Math.PI) : u > 0.8 ? Math.sin(((u - 0.8) / 0.2) * Math.PI) : 0;
  const spin = hop % 3 === 2;
  return {
    y: HOP_TILES * (spin ? 1.5 : 1) * 4 * air * (1 - air),
    turn: spin ? air * air * (3 - 2 * air) * Math.PI * 2 : 0,
    tall: 1 - 0.16 * crouch + 0.1 * Math.sin(air * Math.PI),
  };
}
