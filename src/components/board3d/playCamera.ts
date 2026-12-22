// Where the camera wants to be during play, for both games (#8435, #8436).
// Pure numbers, no three.js: each scene eases toward these and owns its lens.
//
// Todd's rule (msg 80404): everyone stays in the picture, it draws in only when
// they are close together, and it never drifts, spins or shakes. So a scene
// plans once per REGISTER, over everywhere everyone will be before the next one
// starts, and holds still. A new plan the current frame already covers is
// ignored.

/** A point on the ground, in world units. */
export interface Ground {
  x: number;
  z: number;
  /** How tall the thing standing here is; a racer's height when left out. */
  h?: number;
}

export interface Frame {
  /** The ground point aimed at, and how far back the camera stands. */
  x: number;
  z: number;
  distance: number;
}

export interface Lens {
  /** Degrees. */
  yaw: number;
  tilt: number;
  fov: number;
  aspect: number;
}

/** Share of the half-picture the action may fill, its margin included. */
const FILL = 0.94;
/** Clear ground kept on every side of every racer, in tiles (msg 80404: "seems to zoom in too much"). */
export const MARGIN = 1.5;
/** A racer's height with its ears up, so heads are never cropped. */
const HEAD = 0.75;
/** Closest the play camera comes, however tightly they bunch up. For a 20 degree lens. */
const NEAREST = 21;
const RAD = Math.PI / 180;

/** Where a ground point lands on the picture, in half-pictures (-1 to 1). */
function project(p: Ground, height: number, f: Frame, lens: Lens): { x: number; y: number } {
  const yaw = lens.yaw * RAD;
  const tilt = lens.tilt * RAD;
  const tan = Math.tan((lens.fov * RAD) / 2);
  const dx = p.x - f.x;
  const dz = p.z - f.z;
  const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const near = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  const depth = Math.max(0.5, f.distance - near * Math.cos(tilt) - height * Math.sin(tilt));
  return { x: side / (depth * tan * lens.aspect), y: (height * Math.cos(tilt) - near * Math.sin(tilt)) / (depth * tan) };
}

/** The picture's extremes over some points: feet for the bottom, heads for the top. */
function extent(points: readonly Ground[], f: Frame, lens: Lens) {
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  for (const p of points) {
    const foot = project(p, 0, f, lens);
    const head = project(p, p.h ?? HEAD, f, lens);
    left = Math.min(left, foot.x, head.x);
    right = Math.max(right, foot.x, head.x);
    top = Math.max(top, head.y);
    bottom = Math.min(bottom, foot.y);
  }
  return { left, right, top, bottom };
}

/** The closest frame that holds every point, solved in true perspective. */
export function frameFor(points: readonly Ground[], lens: Lens, nearest = NEAREST, fill = FILL): Frame | null {
  if (!points.length) return null;
  const yaw = lens.yaw * RAD;
  const tan = Math.tan((lens.fov * RAD) / 2);
  const mid = (k: 'x' | 'z') => (Math.min(...points.map((p) => p[k])) + Math.max(...points.map((p) => p[k]))) / 2;
  const f: Frame = { x: mid('x'), z: mid('z'), distance: nearest * 2 };
  for (let i = 0; i < 24; i++) {
    const e = extent(points, f, lens);
    // Slide until the action is centred, then come as close as it allows.
    const side = ((e.left + e.right) / 2) * f.distance * tan * lens.aspect;
    const up = ((e.top + e.bottom) / 2) * f.distance * tan / Math.sin(lens.tilt * RAD);
    f.x += side * Math.cos(yaw) - up * Math.sin(yaw);
    f.z += -side * Math.sin(yaw) - up * Math.cos(yaw);
    const need = Math.max(e.right - e.left, e.top - e.bottom) / 2 / fill;
    f.distance = Math.max(nearest, f.distance * (1 + (need - 1) * 0.7));
  }
  return f;
}

/** Where an upright rectangle (a sign) is in this frame, from its corners: all of it, none of it, or cut by an edge. */
export function framed(corners: readonly { x: number; y: number; z: number }[], f: Frame, lens: Lens): 'whole' | 'cut' | 'out' {
  const at = corners.map((c) => project(c, c.y, f, lens));
  if (at.every((p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1)) return 'whole';
  const past = (k: 'x' | 'y', side: 1 | -1) => at.every((p) => p[k] * side >= 1);
  return past('x', 1) || past('x', -1) || past('y', 1) || past('y', -1) ? 'out' : 'cut';
}

/** Is every point comfortably inside this frame? */
export function holds(points: readonly Ground[], f: Frame, lens: Lens): boolean {
  if (!points.length) return true;
  const e = extent(points, f, lens);
  return e.left >= -1 && e.right <= 1 && e.top <= 1 && e.bottom >= -1;
}

/** A point with its clear margin round it. */
export const roomy = (points: readonly Ground[], by = MARGIN): Ground[] =>
  points.flatMap(({ x, z, h }) => [{ x: x - by, z, h }, { x: x + by, z, h }, { x, z: z - by, h }, { x, z: z + by, h }]);

/** The board's size, in tiles from the origin. */
interface Bounds {
  width: number;
  height: number;
}

/** How far past the board's edge a margin still counts. */
const RIM_ROOM = 0.6;
/** The floor every racer keeps round it, cut off just past the board's edge. */
export function clearFloor(points: readonly Ground[], margin: number, bounds?: Bounds): Ground[] {
  const all = roomy(points, margin);
  if (!bounds) return all;
  const clip = (v: number, size: number) => Math.min(size + RIM_ROOM, Math.max(-RIM_ROOM, v));
  return all.map((p) => ({ ...p, x: clip(p.x, bounds.width), z: clip(p.z, bounds.height) }));
}

/** Come in only for a clearly closer picture; a small difference is not worth moving for. */
const WORTH_CLOSING = 0.75;
/** Flags are kept in while the picture stays at least this much closer than the whole course. */
const FLAG_LIMIT = 0.9;

/** Is this thing partly in the picture and partly out of it? */
function cutOff(thing: Ground, f: Frame, lens: Lens): boolean {
  const e = extent(roomy([thing], 0.5), f, lens);
  const whole = e.left >= -1 && e.right <= 1 && e.top <= 1 && e.bottom >= -1;
  const gone = e.right <= -1 || e.left >= 1 || e.top <= -1 || e.bottom >= 1;
  return !whole && !gone;
}

/** Clear ground shown past the board's near edge, in tiles. More than this is a picture of nothing. */
const APRON_SHOWN = 1.1;

/** How much more than that strip this frame shows, in half-pictures; 0 or less is fine. */
function below(f: Frame, { width, height }: Bounds, lens: Lens): number {
  const a = APRON_SHOWN;
  const corners = [{ x: -a, z: -a }, { x: width + a, z: -a }, { x: -a, z: height + a }, { x: width + a, z: height + a }];
  return extent(corners, f, lens).bottom + 1;
}

/** Slide a frame, into whatever room `must` leaves, so that fewer things are cut off by its edge. */
function tidy(f: Frame, must: readonly Ground[], things: readonly Ground[], lens: Lens, bounds?: Bounds): Frame {
  const floor = (at: Frame) => (bounds ? below(at, bounds, lens) : 0);
  const most = Math.max(0, floor(f));
  const count = (at: Frame) => things.filter((t) => cutOff(t, at, lens)).length;
  let best = f;
  let fewest = count(f);
  const slides = [];
  for (let x = -2; x <= 2; x += 0.25) for (let z = -2; z <= 2; z += 0.25) slides.push({ x, z });
  // Shortest slide first, so a tie never moves the picture further than it has to.
  slides.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  for (const { x, z } of slides) {
    if (!fewest) break;
    const at = { ...f, x: f.x + x, z: f.z + z };
    const cut = count(at);
    if (cut < fewest && holds(must, at, lens) && floor(at) <= most) {
      best = at;
      fewest = cut;
    }
  }
  return best;
}

/** Slide a frame toward having `points` in the middle, as far as `must` allows. */
function centred(f: Frame, points: readonly Ground[], must: readonly Ground[], lens: Lens): Frame {
  const e = extent(points, f, lens);
  const tan = Math.tan((lens.fov * RAD) / 2);
  const up = (((e.top + e.bottom) / 2) * f.distance * tan) / Math.sin(lens.tilt * RAD);
  const yaw = lens.yaw * RAD;
  for (let k = 1; k > 0; k -= 0.125) {
    const at = { ...f, x: f.x - up * k * Math.sin(yaw), z: f.z - up * k * Math.cos(yaw) };
    if (holds(must, at, lens)) return at;
  }
  return f;
}

/** Slide a frame away from the viewer until no more than a strip shows below the board. */
function grounded(f: Frame, must: readonly Ground[], bounds: Bounds, lens: Lens): Frame {
  const yaw = lens.yaw * RAD;
  let at = f;
  for (let i = 0; i < 40 && below(at, bounds, lens) > 0; i++) {
    const next = { ...at, x: at.x - 0.25 * Math.sin(yaw), z: at.z - 0.25 * Math.cos(yaw) };
    // The near row grows as it slides down the picture, so step back a touch to keep it whole.
    while (!holds(must, next, lens) && next.distance < f.distance * 1.15) next.distance *= 1.01;
    if (!holds(must, next, lens)) break;
    at = next;
  }
  return at;
}

export interface PlanOptions {
  nearest?: number;
  fill?: number;
  margin?: number;
  /** Flags, pads: kept whole or right out where there is room. */
  things?: readonly Ground[];
  /** Kept in the picture like flags, right after the nearest one, each only if it fits under `stretch`. */
  extras?: readonly Ground[];
  /** Flags and extras may push the camera back this many times as far as the racers alone need. */
  stretch?: number;
  /** Put the racers, not their margins, in the middle from top to bottom. */
  centre?: boolean;
  /** The board's size: a margin past its edge is not floor anyone needs to see. */
  bounds?: Bounds;
}

/**
 * The frame to hold for this register. Keeps `now` when it already shows every
 * racer with room to spare and a new one would not be clearly closer; never
 * wider than `whole`. A screen taller than it is wide always gets the whole
 * board.
 */
export function planFrame(
  points: readonly Ground[],
  flags: readonly Ground[],
  now: Frame,
  whole: Frame,
  lens: Lens,
  { nearest = NEAREST, fill = FILL, margin = MARGIN, things = [], extras = [], stretch = Infinity, centre = false, bounds }: PlanOptions = {},
): Frame {
  if (lens.aspect < 1) return whole;
  const must = clearFloor(points, margin, bounds);
  let next = frameFor(must, lens, nearest, fill);
  if (!next || next.distance >= whole.distance * 0.96) return whole;
  const limit = Math.min(whole.distance * FLAG_LIMIT, next.distance * stretch);
  const kept = [...must];
  const keep = (thing: Ground): boolean => {
    const wider = frameFor([...kept, ...roomy([thing], 0.6)], lens, nearest, fill);
    if (!wider || wider.distance > limit) return false;
    kept.push(...roomy([thing], 0.6));
    next = wider;
    return true;
  };
  const [first, ...rest] = flags;
  const more = !!first && keep(first);
  const lamps = extras.filter(keep);
  if (more) rest.every(keep);
  if (holds([...must, ...lamps], now, lens) && next.distance > now.distance * WORTH_CLOSING) return now;
  if (centre) next = centred(next, points, kept, lens);
  if (bounds) next = grounded(next, kept, bounds, lens);
  if (next.distance >= whole.distance) return whole;
  return tidy(next, kept, things, lens, bounds);
}

/** One step of a critically damped spring: leaves gently, lands gently, never overshoots. */
export function spring(value: number, speed: number, target: number, rate: number, dt: number): { value: number; speed: number } {
  const gap = value - target;
  const push = (speed + rate * gap) * dt;
  const fade = Math.exp(-rate * dt);
  return { value: target + (gap + push) * fade, speed: (speed - rate * push) * fade };
}

/** A whole camera pose: a frame, the height it looks at, and the angle it is seen from. */
export interface Pose extends Frame {
  y: number;
  yaw: number;
  tilt: number;
}

/** From one pose to another. Distances blend by ratio, so a long pull-back feels even. */
export function blend(a: Pose, b: Pose, k: number): Pose {
  const mix = (p: number, q: number) => p + (q - p) * k;
  const turn = ((((b.yaw - a.yaw) % 360) + 540) % 360) - 180;
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    z: mix(a.z, b.z),
    distance: a.distance * Math.pow(b.distance / a.distance, k),
    yaw: a.yaw + turn * k,
    tilt: mix(a.tilt, b.tilt),
  };
}
