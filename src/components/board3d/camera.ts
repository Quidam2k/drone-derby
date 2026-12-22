// Camera for the 3D board — the three.js half of the director.
//
// WHAT DECIDES and WHAT EXECUTES are split. `./directorMath` decides: it scores
// events, clusters them into a Shot, and applies the dwell rule, all as pure
// data so a whole turn can be folded in a node test. This module executes: it
// eases onto whatever Shot it is handed, solves the pull-back that keeps the
// Shot's radius in frame, and composes all of that with the player's viewpoint.
//
// Phase 3D-2 split ownership between director and player and that is unchanged:
// the director owns the *subject* (which cells, and how close the action wants
// to be) while the player owns the *viewpoint* (yaw, tilt, and a zoom
// multiplier on whatever distance the director asked for — see ./viewMath).
// They compose, so a player who has orbited 40 degrees to see behind a wall
// keeps that angle while the camera still flies to the laser hit. Only panning
// takes the subject away from the director, and that is what flips the mode to
// `free`.
//
// Phase 3D-5 changes three things here. `focus()` takes a Shot instead of a
// bare cell, so a shot can ask for more than MIN_RADIUS and get it. The clamp
// that keeps the framing over the board gains a bounded OVERHANG, so a robot
// thrown off the south rim has canvas to be thrown into. And the ease is
// distance-adaptive, so a cross-board re-aim reads as a whip instead of a slow
// drift past everything in between.
//
// Phase 49 adds the two FLOURISHES from ./flourishMath — a sweep on a win and a
// field-of-view widen while whipping. Both are strictly ADDITIVE layers on top
// of the pose solved above, and that is not a style choice:
//
//   - The orbit is composed at `apply()` time and NEVER touches `view.yaw` or
//     `wantedView.yaw`. Those are the PLAYER's viewpoint, eased toward the
//     persisted `viewSettings` value — an orbit written into them would fight
//     its own ease and would leave the player's saved camera permanently
//     rotated after the win.
//   - The widen changes the live `camera.fov` while `fit()` keeps solving the
//     pull-back from the RESTING one. That is the whole trick: `fit()` derives
//     distance from the FOV, so a widened `fit()` would pull the camera in to
//     compensate and cancel the effect exactly.
//
// Both land on their resting values from a branch and then report `false`, so
// the on-demand render loop still sleeps; both are skipped entirely under
// reduced motion, where `setStill` has already pinned the framing.
//
// World space: one unit = one tile. Board cell (x, y) centres on
// (x + 0.5, 0, y + 0.5), so +X is east and +Z is south — the same orientation
// the DOM board reads in, with north up-screen.

import * as THREE from 'three';
import type { BoardDef, Position } from '../../engine';
import { easeTau, MIN_RADIUS, type Shot } from './directorMath';
import { ORBIT_SECONDS, flyoverOffset, FLYOVER_SECONDS, fovWiden, orbitYaw, SWAY_DEG, tvSway } from './flourishMath';
import { spring, type Frame, type Lens } from './playCamera';
import {
  boardHalfExtents,
  cameraOffset,
  composeDistance,
  DEFAULT_VIEW,
  panOffset,
  TILT_MAX,
  TILT_MIN,
  wholeBoardFit,
  wrapYaw,
  type View,
} from './viewMath';

/**
 * The RESTING field of view: narrow and far back rather than wide and close —
 * "orthographic-ish". At 34 degrees the near rank of a 17-row board rendered
 * twice the size of the far one and the top of the board became unreadable;
 * this keeps tiles roughly uniform while still giving the chassis some
 * perspective to sit in.
 *
 * Since 49 this is the resting value, not the only value: `camera.fov` opens by
 * `fovWiden(travel)` while the director is whipping. Read this one for anything
 * that solves FRAMING (`fit()`, and so every pull-back) and the live one for
 * anything that reads the current PROJECTION (`pan()`).
 */
// Glow-up 2 (#7970): 20 -> 27, with the default tilt 52 -> 42 (viewMath), for
// a board that reads as a lit model on a table rather than a plan view. 27 is
// still well short of the 34 that made a 17-row board's far rank unreadable.
export const FOV = 27;
/** Wider than a single event: "lock to my bot's *area*" wants the pushes and
 * the incoming lasers in frame too, not just the chassis. */
export const ROBOT_RADIUS = 4.6;
const PADDING = 1.1;
/** Headroom above the board for robot height and the far rim, in tiles. */
const RIM = 0.6;
/**
 * Tiles the subject may sit OUTSIDE the board.
 *
 * 3D-4 left a known hole: the viewport is sized to the board with headroom only
 * *above* it, and `focus()` clamped the subject so the framing stayed over the
 * board — so a robot thrown off the SOUTH rim fell out of the bottom of the
 * canvas with nothing to see. A bounded overhang gives a rim shot somewhere to
 * put the throw. Bounded, because unbounded is a camera that can be panned into
 * empty space by an event.
 */
const OVERHANG = 1.5;
/**
 * The player's own input eases three times faster than the director's. A drag
 * has to feel like it is attached to your finger; an automatic fly-in has to
 * feel cinematic. One time constant cannot be both.
 */
const VIEW_TAU = 0.12;
/** How briskly the play camera glides to a new frame, per second. About 1.3 s to arrive. */
const PLAY_RATE = 3.4;
/** The win looks the champion in the eye: degrees the camera drops at most, and how fast. */
export const HERO_TILT = -17;
const HERO_RATE = 2.6;

export function cellCentre(p: Position, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(p.x + 0.5, 0, p.y + 0.5);
}

/** Wall clock, so the dwell rule does not depend on frames being rendered. */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Two shots that frame the same thing. Interest and reason are deliberately
 * ignored: they explain a shot, they do not change where the camera points, and
 * counting a reason change as a re-aim would make `cuts()` meaningless.
 */
function sameShot(a: Shot | null, b: Shot | null): boolean {
  if (!a || !b) return !a && !b;
  return (
    Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3 && Math.abs(a.radius - b.radius) < 1e-3
  );
}

/** A whole-cell Shot, for the callers that still think in single cells. */
export function cellShot(pos: Position, radius = MIN_RADIUS, reason: Shot['reason'] = 'robot'): Shot {
  return { x: pos.x, y: pos.y, radius, content: 0, interest: 1, reason };
}

/** Fraction of the TV frame the board picture is lifted by (see setFrameLift). Both scenes use it. */
export const TV_FRAME_LIFT = 0.08;

export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;

  private board: BoardDef;
  private aspect = 1;
  private readonly target = new THREE.Vector3();
  /** `target` plus the nudge: what the lens actually points at. */
  private readonly aim = new THREE.Vector3();
  private readonly wanted = new THREE.Vector3();
  /** The director's own pull-back, before the player's zoom multiplier. */
  private base = 12;
  private distance = 12;
  /** False once focus() is on a shot rather than the whole board. */
  private wide = true;
  /** Half-extent the current focus wants in frame. */
  private radius = MIN_RADIUS;
  /** The shot the director is on, or null for the whole board. */
  private shot: Shot | null = null;
  /**
   * When the current shot was taken, on the wall clock.
   *
   * NOT accumulated from `step(dt)`, which would be the obvious thing and is
   * wrong: this scene renders on demand, so the rAF loop stops entirely once
   * the camera, the rigs and the effects have all settled. A dwell clock ticked
   * by frames would therefore run at somewhere between 100% and 5% of real
   * time depending on whether the board happens to have a conveyor animating —
   * and a camera that freezes on its first shot of the turn on the boards
   * without conveyors is a very confusing bug to find.
   */
  private shotAt = now();
  /** Shots taken since the scene started. Only a counter, for assertions. */
  private cutCount = 0;
  /**
   * Of those, how many were HARD cuts (`cutTo`) rather than eases.
   *
   * Separate because `cutCount` alone cannot answer the question the reel has
   * to be held to — "does it cut only on a beat boundary?" — and inferring the
   * answer from a re-aim count is exactly the eyeballing 3D-5 replaced.
   */
  private hardCutCount = 0;
  /**
   * prefers-reduced-motion: pin the whole-board framing and take the director
   * out of the loop entirely. Camera motion is the biggest vestibular offender
   * in this scene — 3D-2 shipped the player controls without handling it, and
   * 3D-4's effects already have their still-mark rule. Player control still
   * works: someone who asks for reduced motion has not asked to lose the orbit.
   */
  private still = false;
  /** The play camera's frame (./playCamera), or null while a Shot is in charge. */
  private play: Frame | null = null;
  private readonly glide = { x: 0, z: 0, distance: 0 };
  /** Degrees the win tilts the view down, eased; laid over the player's tilt like the sweep. */
  private hero = 0;
  private heroSpeed = 0;
  private heroWanted = 0;
  /** Eased viewpoint, and where the player has asked it to go. */
  private readonly view: View = { ...DEFAULT_VIEW };
  private readonly wantedView: View = { ...DEFAULT_VIEW };
  /** Seconds into the win sweep, or null when there isn't one. */
  private orbitT: number | null = null;
  /**
   * DEGREES of sweep to add to the player's yaw right now — the boundary where
   * `orbitYaw`'s radians become viewMath's degrees, converted once so no other
   * call site has to know the difference.
   *
   * Additive and separate from `view.yaw` on purpose; see the module header.
   */
  private flourishYaw = 0;
  /** Seconds into the opening flyover (#7970 R4b), or null. Additive, like the sweep. */
  private flyT: number | null = null;
  private readonly fly = { yaw: 0, tilt: 0, pull: 0 };
  /** The couch TV's attract drift: on/off, its clock, and the degrees it adds. */
  private swayOn = false;
  private swayT = 0;
  private swayYaw = 0;

  constructor(board: BoardDef, aspect: number) {
    this.board = board;
    this.aspect = aspect;
    this.camera = new THREE.PerspectiveCamera(FOV, aspect, 0.5, 200);
    this.setBoard(board);
    this.snap();
  }

  setBoard(board: BoardDef): void {
    this.board = board;
    this.clearFlourish();
    // Not focus(null): the shot may ALREADY be null, and focus() is idempotent
    // — it would skip the re-centring the new board's dimensions need.
    this.shot = null;
    this.release();
    this.setHero(0);
    this.shotAt = now();
    this.wide = true;
    this.radius = MIN_RADIUS;
    this.wanted.set(board.width / 2, 0, board.height / 2);
  }

  /** Solve the whole-board framing in true perspective; see `setExactFit`. */
  private exact = false;
  /** Tiles the aim is slid toward the viewer in the whole-board shot, eased. */
  private nudge = 0;

  /**
   * Frame the whole board with `wholeBoardFit` (#8435) instead of the flat
   * estimate below plus a frame lift. Opt-in: the hex board still uses those.
   */
  setExactFit(on: boolean): void {
    this.exact = on;
    this.snap();
  }

  private exactFit(): { distance: number; nudge: number } {
    return wholeBoardFit(this.board.width, this.board.height, this.view.yaw, this.view.tilt, FOV, this.aspect);
  }

  private wantedNudge(): number {
    return !this.play && this.exact && this.wide ? this.exactFit().nudge : 0;
  }

  /** Fraction of the frame height the picture is slid UP (#8388), 0 = centred. */
  private lift = 0;


  /**
   * Slide the framed picture up by a fraction of the frame's height. The tilted
   * board's near edge is bigger on screen than its far edge, so a camera aimed
   * at the board's centre leaves a gap above and clips the front rim; the TV
   * (a big fixed frame that must show the whole board) lifts the picture to
   * balance the two.
   */
  setFrameLift(lift: number): void {
    this.lift = lift;
    this.applyLift();
  }

  private applyLift(): void {
    if (!this.lift) {
      this.camera.clearViewOffset();
      return;
    }
    const h = 1000;
    const w = h * this.aspect;
    this.camera.setViewOffset(w, h, 0, this.lift * h, w, h);
  }

  setAspect(aspect: number): void {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.lift) this.applyLift();
    // No refit needed: the pull-back is re-solved from the live aspect and
    // view every step, so the ease carries the camera to the new framing.
  }

  /** The player's target viewpoint. Already clamped by the settings service. */
  setView(view: View): void {
    this.wantedView.yaw = view.yaw;
    this.wantedView.tilt = view.tilt;
    this.wantedView.zoom = view.zoom;
  }

  /** Read-only copy of the eased viewpoint — used by the probe. */
  currentView(): View {
    return { ...this.view };
  }

  /**
   * Degrees of win sweep currently layered ON TOP of `currentView().yaw`.
   *
   * Reported separately because it is separate: the player's yaw deliberately
   * does not move during a flourish, so a probe that only read `currentView()`
   * would report a perfectly still camera through the whole victory lap. This
   * is the only place the sweep is observable from outside.
   */
  flourishDegrees(): number {
    return this.flourishYaw;
  }

  /** The shot being held, or null for the whole board. */
  currentShot(): Shot | null {
    return this.shot ? { ...this.shot } : null;
  }

  /** Seconds the current shot has been held — the dwell rule's input. */
  heldSeconds(): number {
    return (now() - this.shotAt) / 1000;
  }

  /** How many times the director has re-aimed. The headline number. */
  cuts(): number {
    return this.cutCount;
  }

  /** Of those, how many were hard cuts. Only a reel ever makes one. */
  hardCuts(): number {
    return this.hardCutCount;
  }

  /** Reduced motion pins the whole-board framing; see `still`. */
  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    if (still) {
      this.clearFlourish();
      this.swayOn = false;
      this.swayYaw = 0;
      this.focus(null);
    }
  }

  /**
   * Take a victory lap: a short additive sweep of the camera around the
   * subject, out and straight back to exactly where the player left it.
   *
   * The one moment in a game that is allowed a flourish for its own sake —
   * before this, winning framed identically to claiming a checkpoint. It is NOT
   * a re-aim: the subject, the pull-back and `cuts()` are all untouched, and a
   * player dragging through the sweep keeps full control.
   */
  winFlourish(): void {
    if (this.still) return;
    this.orbitT = 0;
    this.flourishYaw = 0;
  }

  /** Back to no sweep at all, with the offset zeroed rather than left mid-arc. */
  private clearFlourish(): void {
    this.orbitT = null;
    this.flourishYaw = 0;
    this.flyT = null;
    this.fly.yaw = this.fly.tilt = this.fly.pull = 0;
  }

  /**
   * The opening flyover: swoop in from high, wide and round to one side, and
   * land on the player's view. Like the win sweep it is a layer on top — the
   * player's yaw/tilt/zoom never move — and reduced motion skips it.
   */
  introFlyover(): void {
    if (this.still) return;
    this.flyT = 0;
    Object.assign(this.fly, flyoverOffset(0));
  }

  /** True while the opening flyover is playing. For probes. */
  flyingIn(): boolean {
    return this.flyT !== null;
  }

  /**
   * The couch TV's slow attract drift (#7970 R4b). It does NOT count as
   * motion in `step()` — scene.ts keeps the TV's loop awake for its own
   * reasons — and switching it off drops it at once (only reduced motion or an
   * unmount does).
   */
  setSway(on: boolean): void {
    if (on === this.swayOn) return;
    this.swayOn = on && !this.still;
    this.swayT = 0;
    this.swayYaw = 0;
  }

  /** The view the play camera solves for: where the player's is heading, win tilt included. */
  lens(): Lens {
    return { yaw: this.wantedView.yaw, tilt: this.wantedView.tilt + this.heroWanted, fov: FOV, aspect: this.aspect };
  }

  /** The whole board, as a play-camera frame. */
  wholeFrame(): Frame {
    const { yaw, tilt } = this.lens();
    const { distance, nudge } = wholeBoardFit(this.board.width, this.board.height, yaw, tilt, FOV, this.aspect);
    const y = THREE.MathUtils.degToRad(yaw);
    return { x: this.board.width / 2 + Math.sin(y) * nudge, z: this.board.height / 2 + Math.cos(y) * nudge, distance };
  }

  /** What the play camera is holding, or null. */
  playFrame(): Frame | null {
    return this.play;
  }

  /** Glide to a frame and hold it. Handing back the frame it is already on costs nothing. */
  hold(frame: Frame): void {
    if (this.still || frame === this.play) return;
    if (!this.play) {
      // Carry on from exactly where the lens points now.
      this.target.set(this.aim.x, 0, this.aim.z);
      this.nudge = 0;
    }
    if (!this.play || Math.abs(frame.x - this.play.x) + Math.abs(frame.z - this.play.z) + Math.abs(frame.distance - this.play.distance) > 1e-3) {
      this.cutCount++;
    }
    this.play = frame;
    this.shot = null;
    this.wide = false;
    this.wanted.set(frame.x, 0, frame.z);
  }

  private release(): void {
    this.play = null;
    this.glide.x = this.glide.z = this.glide.distance = 0;
  }

  /** Tip toward the winner's eye line by this many degrees (negative is lower), or 0 to come back up. */
  setHero(drop: number): void {
    this.heroWanted = this.still ? 0 : drop;
  }

  /** The framed cell, in board coordinates. */
  subject(): { x: number; y: number } {
    return { x: this.wanted.x - 0.5, y: this.wanted.z - 0.5 };
  }

  /**
   * Distance at which a halfW x halfH slab centred on the target just fits.
   *
   * Deliberately the RESTING FOV, never `camera.fov`. This solves the pull-back
   * FROM the field of view, so feeding it the widened value would pull the
   * camera in by exactly as much as the lens opened and cancel the whole
   * effect. The framing is solved at rest; only the projection widens.
   */
  private fit(halfW: number, halfH: number): number {
    const vHalf = THREE.MathUtils.degToRad(FOV) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * this.aspect);
    return Math.max(halfH / Math.tan(vHalf), halfW / Math.tan(hHalf)) * PADDING;
  }

  private wholeBoardDistance(): number {
    if (this.exact) return this.exactFit().distance;
    // Orbiting turns the board's diagonal toward the camera and tilting
    // foreshortens its depth, so both half-extents follow the live view.
    const at = (yaw: number) => {
      const { halfW, halfH } = boardHalfExtents(this.board.width, this.board.height, yaw, this.view.tilt);
      return this.fit(halfW, halfH + RIM);
    };
    // The TV sway (#7970) turns the board up to SWAY_DEG either way; frame for
    // the worst of the swing, a constant, so corners never clip at a peak and
    // the camera doesn't breathe in and out with it.
    if (!this.swayOn) return at(this.view.yaw);
    return Math.max(at(this.view.yaw), at(this.view.yaw + SWAY_DEG), at(this.view.yaw - SWAY_DEG));
  }

  /** What the director wants, before the player's zoom. */
  private baseDistance(): number {
    if (this.play) return this.play.distance;
    const whole = this.wholeBoardDistance();
    // Never "zoom in" past the whole-board framing — on a small board that
    // would push the camera backwards and read as a lurch.
    return this.wide ? whole : Math.min(this.fit(this.radius, this.radius), whole);
  }

  /**
   * Take a shot. `null` frames the whole board.
   *
   * Idempotent by design: re-handing the director the shot it is already on
   * costs nothing and does NOT reset the dwell clock, because callers re-run
   * the follow rule on every update and a dwell timer that restarts 120 times a
   * turn is not a dwell timer.
   */
  focus(shot: Shot | null): void {
    if (this.still) shot = null;
    if (!this.play && sameShot(this.shot, shot)) return;
    this.release();
    this.shot = shot ? { ...shot } : null;
    this.shotAt = now();
    this.cutCount++;
    this.wide = !shot;
    this.radius = shot?.radius ?? MIN_RADIUS;
    if (!shot) {
      this.wanted.set(this.board.width / 2, 0, this.board.height / 2);
      return;
    }
    this.wanted.set(shot.x + 0.5, 0, shot.y + 0.5);
    // Keep the framing over the board rather than sliding off its corner —
    // but with OVERHANG tiles of give, so a shot that deliberately reaches past
    // the rim (an edge fall) is not clamped back onto the board it left.
    const margin = Math.min(this.radius, this.board.width / 2);
    const marginZ = Math.min(this.radius, this.board.height / 2);
    this.wanted.x = THREE.MathUtils.clamp(
      this.wanted.x,
      margin - OVERHANG,
      this.board.width - margin + OVERHANG,
    );
    this.wanted.z = THREE.MathUtils.clamp(
      this.wanted.z,
      marginZ - OVERHANG,
      this.board.height - marginZ + OVERHANG,
    );
  }

  /**
   * Take a shot WITHOUT easing onto it — a hard cut.
   *
   * The only caller is the highlight reel, on a beat boundary, and that is the
   * whole justification. `easeTau`'s header says a hard cut with no
   * shot-change cue reads as a rendering bug in a viewport this small; a reel
   * has the cue, because its beat counter ticks over on exactly this frame.
   *
   * The subject and the pull-back snap; the player's yaw/tilt/zoom deliberately
   * keep easing, because those belong to whoever is dragging and a cut is not
   * an excuse to yank their viewpoint. Under reduced motion `focus()` has
   * already coerced the shot to null and the framing does not move at all.
   */
  cutTo(shot: Shot | null): void {
    const before = this.cutCount;
    this.focus(shot);
    // Only if the framing actually changed. `focus()` is idempotent, and under
    // reduced motion it coerces every shot to null — so a pinned camera counts
    // zero hard cuts, which is the assertion that matters there.
    if (this.cutCount !== before) this.hardCutCount++;
    this.target.copy(this.wanted);
    this.base = this.baseDistance();
    this.nudge = this.wantedNudge();
    this.distance = composeDistance(this.base, this.view.zoom);
    this.apply();
  }

  /**
   * Slide the subject under a drag. This is the one gesture that takes the
   * subject off the director, which is why the caller flips to `free` mode —
   * a frozen camera should be a visible state, not a mystery.
   */
  pan(dxFrac: number, dyFrac: number): void {
    // World units spanned by the viewport's height at the current distance.
    // The LIVE fov, unlike `fit()`: this converts a screen fraction into world
    // units, which is a genuine question about the projection on screen right
    // now. Dragging mid-whip through a widened lens must move the board by what
    // the player sees, not by what it will be worth when the camera settles.
    const scale = 2 * this.distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    // Plus the flourish, for the same reason: during a win sweep the board is
    // rotated on screen, and a drag has to follow the finger through it.
    const d = panOffset(this.view.yaw + this.flourishYaw + this.fly.yaw + this.swayYaw, dxFrac, dyFrac, scale);
    // A tile of slack past the rim, so the board can be pushed to an edge but
    // not flung into empty space.
    this.wanted.x = THREE.MathUtils.clamp(this.wanted.x + d.x, -1, this.board.width + 1);
    this.wanted.z = THREE.MathUtils.clamp(this.wanted.z + d.z, -1, this.board.height + 1);
    if (this.play) this.play = { ...this.play, x: this.wanted.x, z: this.wanted.z };
  }

  private apply(): void {
    // At yaw 0 the camera sits south of and above the target, looking north —
    // so a robot facing N (its modelled forward) points away from the viewer,
    // exactly as it reads on the DOM board.
    // `view.yaw` is the player's; `flourishYaw` is the win sweep layered on top
    // and is zero at rest, so this is bit-identical to the pre-49 pose whenever
    // nothing is performing.
    // R4b (#7970): the opening flyover and the TV sway layer on the same way;
    // all three are zero at rest.
    const yaw = this.view.yaw + this.flourishYaw + this.fly.yaw + this.swayYaw;
    const off = cameraOffset(
      yaw,
      THREE.MathUtils.clamp(this.view.tilt + this.fly.tilt + this.hero, TILT_MIN, TILT_MAX),
      this.distance * (1 + this.fly.pull),
    );
    const y = THREE.MathUtils.degToRad(yaw);
    this.aim.set(
      this.target.x + Math.sin(y) * this.nudge,
      this.target.y,
      this.target.z + Math.cos(y) * this.nudge,
    );
    this.camera.position.set(this.aim.x + off.x, this.aim.y + off.y, this.aim.z + off.z);
    this.camera.lookAt(this.aim);
  }

  /** Advance the ease. Returns true while the camera is still moving. */
  step(dt: number): boolean {
    // Distance-adaptive: a long re-aim whips, a short one drifts. Measured from
    // where the camera IS to where it is going, so a re-aim interrupted
    // mid-flight slows down as it closes rather than snapping.
    const travel = Math.hypot(this.wanted.x - this.target.x, this.wanted.z - this.target.z);
    const k = 1 - Math.exp(-dt / easeTau(travel));
    const kv = 1 - Math.exp(-dt / VIEW_TAU);

    // Viewpoint: the player's, eased fast. Yaw goes the short way round so a
    // drag through +180 doesn't unwind the whole board.
    const dYaw = wrapYaw(this.wantedView.yaw - this.view.yaw);
    const dTilt = this.wantedView.tilt - this.view.tilt;
    const dZoom = this.wantedView.zoom - this.view.zoom;
    this.view.yaw = wrapYaw(this.view.yaw + dYaw * kv);
    this.view.tilt += dTilt * kv;
    this.view.zoom += dZoom * kv;

    // Subject and pull-back: the director's, eased slow.
    const wantedBase = this.baseDistance();
    if (this.play) {
      const ease = (k: 'x' | 'z' | 'distance', at: number, to: number) => {
        const s = spring(at, this.glide[k], to, PLAY_RATE, dt);
        this.glide[k] = s.speed;
        return s.value;
      };
      this.target.set(ease('x', this.target.x, this.wanted.x), 0, ease('z', this.target.z, this.wanted.z));
      this.base = ease('distance', this.base, wantedBase);
    } else {
      this.target.lerp(this.wanted, k);
      this.base += (wantedBase - this.base) * k;
    }
    const drop = spring(this.hero, this.heroSpeed, this.heroWanted, HERO_RATE, dt);
    this.hero = drop.value;
    this.heroSpeed = drop.speed;
    const dNudge = this.wantedNudge() - this.nudge;
    this.nudge += dNudge * k;
    this.distance = composeDistance(this.base, this.view.zoom);

    // The win sweep, advanced on the same clock. `!(t < ORBIT_SECONDS)` rather
    // than `t >= ORBIT_SECONDS` so a NaN dt ends the sweep instead of leaving
    // `orbitT` NaN forever — which would hold `moving` true and the render loop
    // awake for the rest of the page's life.
    if (this.orbitT !== null) {
      if (Number.isFinite(dt)) this.orbitT += dt;
      if (!(this.orbitT < ORBIT_SECONDS)) this.orbitT = null;
    }
    this.flourishYaw =
      this.orbitT === null ? 0 : THREE.MathUtils.radToDeg(orbitYaw(this.orbitT));

    // The opening flyover, on the same clock and with the same NaN guard.
    if (this.flyT !== null) {
      if (Number.isFinite(dt)) this.flyT += dt;
      if (!(this.flyT < FLYOVER_SECONDS)) this.flyT = null;
    }
    Object.assign(this.fly, flyoverOffset(this.flyT ?? FLYOVER_SECONDS));
    if (this.swayOn && Number.isFinite(dt)) {
      this.swayT += dt;
      this.swayYaw = tvSway(this.swayT);
    }

    const moving =
      this.flyT !== null ||
      this.orbitT !== null ||
      Math.abs(this.heroWanted - this.hero) > 0.01 ||
      this.target.distanceToSquared(this.wanted) > 1e-6 ||
      Math.abs(wantedBase - this.base) > 1e-3 ||
      Math.abs(dNudge) > 1e-3 ||
      Math.abs(dYaw) > 0.01 ||
      Math.abs(dTilt) > 0.01 ||
      Math.abs(dZoom) > 1e-4;
    if (!moving) {
      // Restores the resting FOV too, so a settled projection is exact rather
      // than merely close.
      this.snapValues();
    } else {
      // Only ever WIDER than rest, and only while re-aiming: `travel` shrinks
      // as the ease closes, so the widen decays on its own and is already back
      // to FOV by the time the shot lands.
      this.setFov(FOV + (this.still || this.play ? 0 : fovWiden(travel)));
    }
    this.apply();
    return moving;
  }

  /** Change the projection only when it actually changed. */
  private setFov(fov: number): void {
    if (this.camera.fov === fov) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private snapValues(): void {
    this.clearFlourish();
    this.setFov(FOV);
    this.hero = this.heroWanted;
    this.heroSpeed = this.glide.x = this.glide.z = this.glide.distance = 0;
    // View first: the pull-back is solved from the yaw and tilt.
    this.view.yaw = this.wantedView.yaw;
    this.view.tilt = this.wantedView.tilt;
    this.view.zoom = this.wantedView.zoom;
    this.target.copy(this.wanted);
    this.base = this.baseDistance();
    this.nudge = this.wantedNudge();
    this.distance = composeDistance(this.base, this.view.zoom);
  }

  snap(): void {
    this.snapValues();
    this.apply();
  }
}
