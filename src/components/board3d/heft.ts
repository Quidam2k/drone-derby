// Weight for the classic board's robots (#8435, round three). RobotRig eases a
// robot from square to square as if it weighed nothing; this rides on top of
// that. The robot trails the ease a little, its body leans back as it
// sets off and pitches forward as it stops, a turn swings past its mark, a
// shove or a hit rocks it, and a landing squashes it.
//
// Kept out of RobotRig because the hex board drives the same rig. Every spring
// snaps to exactly nothing once it has died down, so the render loop can sleep.

import * as THREE from 'three';
import type { EngineEvent, PlayerId, Position } from '../../engine';
import { samePos } from '../../engine';
import type { RobotVisual } from '../replay/visualState';

/** A damped spring: `w` is how fast it pulls (rad/s), `damping` 1 has no overshoot. */
export interface Spring {
  x: number;
  v: number;
}
const FOLLOW = { w: 21, damping: 0.62 };
const TURN = { w: 21, damping: 0.55 };
const LEAN = { w: 19, damping: 0.36 };
const SQUASH = { w: 24, damping: 0.32 };

/** Radians of lean per tile/s² of push, and the most it ever leans. */
const LEAN_GAIN = 0.0034;
const LEAN_MAX = 0.24;
/** A robot that covers more than this in one step was put there, not driven. */
const JUMP = 0.8;
const STEP = 1 / 240;

/** Tipping over a pit's edge: how long it stands there, then how far it sinks before the fall takes over. */
const TEETER = 0.14;
const TIP_SINK = 0.4;
const TIP_GRAVITY = 9;
const TIP_LEAN = 0.42;

export function pull(s: Spring, target: number, { w, damping }: { w: number; damping: number }, dt: number): number {
  const a = w * w * (target - s.x) - 2 * damping * w * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
  return a;
}

/** True, and exactly at `target`, once there is nothing left to see. */
export function rest(s: Spring, target: number): boolean {
  if (Math.abs(s.x - target) > 6e-4 || Math.abs(s.v) > 0.012) return false;
  s.x = target;
  s.v = 0;
  return true;
}

/** How far a robot over a pit has sunk, `t` seconds after it got there. */
export function tipSink(t: number): number {
  const u = Math.max(0, t - TEETER);
  return Math.min(TIP_SINK, 0.5 * TIP_GRAVITY * u * u);
}

/** Robots standing on nothing: over a pit the log is about to drop them down. */
export function overPit(robots: readonly RobotVisual[], events: readonly EngineEvent[] | undefined, cursor: number): Set<PlayerId> {
  const over = new Set<PlayerId>();
  for (let i = cursor; events && i < events.length; i++) {
    const e = events[i];
    if (e.type === 'robot-fell') {
      const r = robots.find((o) => o.player === e.player);
      if (e.cause === 'pit' && r?.visible && samePos(r.pos, e.at)) over.add(e.player);
    } else if (e.type !== 'robot-moved' && e.type !== 'conveyor-moved') break;
  }
  return over;
}

/**
 * A shove is logged as one step after another: first the robot in front moves,
 * then the one that pushed it. Shown like that they never touch, so while the
 * first step plays everyone behind it moves as well. Returns where they go.
 */
export function shovedAlong(events: readonly EngineEvent[] | undefined, cursor: number): Map<PlayerId, Position> {
  const going = new Map<PlayerId, Position>();
  let front = events?.[cursor - 1];
  for (let i = cursor; events && front?.type === 'robot-moved' && front.pushed; i++) {
    const next = events[i];
    if (next?.type !== 'robot-moved' || !samePos(next.to, front.from)) break;
    going.set(next.player, next.to);
    front = next;
  }
  return going;
}

export class Heft {
  /** Between the rig's object and its body: only the body leans, never the ring or the arrow on the floor. */
  private readonly pivot = new THREE.Group();
  private readonly x: Spring = { x: 0, v: 0 };
  private readonly z: Spring = { x: 0, v: 0 };
  private readonly yaw: Spring = { x: 0, v: 0 };
  /** Which way the top of the robot leans, in world radians. */
  private readonly leanX: Spring = { x: 0, v: 0 };
  private readonly leanZ: Spring = { x: 0, v: 0 };
  /** How much taller it stands than it should. */
  private readonly tall: Spring = { x: 0, v: 0 };
  private wasX = 0;
  private wasZ = 0;
  private wasY = 0;
  private placed = false;
  private tipT = -1;
  private readonly tipDir = { x: 0, z: 0 };

  constructor(private readonly object: THREE.Object3D, body: THREE.Object3D) {
    object.add(this.pivot);
    this.pivot.add(body);
  }

  /** A shove or a hit: the top goes the way `dir` points. */
  jolt(dir: { x: number; z: number }, strength = 1): void {
    this.leanX.v += dir.x * 3.6 * strength;
    this.leanZ.v += dir.z * 3.6 * strength;
    this.tall.v -= 1.1 * strength;
  }

  /** Over a pit, or no longer. */
  tip(over: boolean): void {
    if (over === this.tipT >= 0) return;
    this.tipT = over ? 0 : -1;
    // The way it was going, or straight down.
    const speed = Math.hypot(this.x.v, this.z.v);
    this.tipDir.x = speed > 0.2 ? this.x.v / speed : 0;
    this.tipDir.z = speed > 0.2 ? this.z.v / speed : 0;
  }

  /** Forget everything: the robot is wherever the rig says, standing up. */
  settle(): void {
    const { position: p, rotation } = this.object;
    Object.assign(this.x, { x: p.x, v: 0 });
    Object.assign(this.z, { x: p.z, v: 0 });
    Object.assign(this.yaw, { x: rotation.y, v: 0 });
    for (const s of [this.leanX, this.leanZ, this.tall]) Object.assign(s, { x: 0, v: 0 });
    this.wasX = p.x;
    this.wasZ = p.z;
    this.wasY = p.y;
    this.tipT = -1;
    this.pose();
  }

  /**
   * After the rig's own step, which has just put the object where the ease is.
   * `falling`: the rig is playing a fall and owns the way down; a robot that
   * tipped over the edge keeps the lean it went over with.
   */
  step(dt: number, falling: boolean, still: boolean): boolean {
    const { position: p, rotation } = this.object;
    if (still || !this.placed || (!falling && Math.hypot(p.x - this.wasX, p.z - this.wasZ) > JUMP)) {
      this.placed = true;
      const over = this.tipT;
      this.settle();
      this.tipT = still ? -1 : over;
      return false;
    }
    const landed = this.wasY > 0.05 && p.y <= 0.05 && !falling;
    this.wasY = p.y;
    this.wasX = p.x;
    this.wasZ = p.z;
    if (falling) {
      if (this.tipT >= 0) p.y -= tipSink(this.tipT);
      return true;
    }
    if (landed) this.tall.v -= 5.5;

    const steps = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ax = pull(this.x, p.x, FOLLOW, h);
      const az = pull(this.z, p.z, FOLLOW, h);
      pull(this.yaw, rotation.y, TURN, h);
      // Pushed one way, its top hangs back the other.
      const tip = this.tipT >= 0 ? TIP_LEAN * (tipSink(this.tipT) / TIP_SINK) : 0;
      pull(this.leanX, clampLean(-ax * LEAN_GAIN) + this.tipDir.x * tip, LEAN, h);
      pull(this.leanZ, clampLean(-az * LEAN_GAIN) + this.tipDir.z * tip, LEAN, h);
      pull(this.tall, 0, SQUASH, h);
      if (this.tipT >= 0) this.tipT += h;
    }
    const done = [
      rest(this.x, p.x),
      rest(this.z, p.z),
      rest(this.yaw, rotation.y),
      this.tipT < 0 && rest(this.leanX, 0),
      this.tipT < 0 && rest(this.leanZ, 0),
      rest(this.tall, 0),
    ].every(Boolean);
    p.x = this.x.x;
    p.z = this.z.x;
    rotation.y = this.yaw.x;
    if (this.tipT >= 0) p.y -= tipSink(this.tipT);
    this.pose();
    // A robot hanging over a pit in a paused replay has nothing more to do.
    return !done && !(this.tipT > 1.5);
  }

  private pose(): void {
    // World lean into the robot's own frame, which is turned by its yaw.
    const { rotation } = this.object;
    const c = Math.cos(rotation.y);
    const s = Math.sin(rotation.y);
    this.pivot.rotation.x = this.leanX.x * s + this.leanZ.x * c;
    this.pivot.rotation.z = -(this.leanX.x * c - this.leanZ.x * s);
    // It leans on its outer edge, not through the floor.
    this.pivot.position.y = 0.28 * Math.min(LEAN_MAX, Math.hypot(this.leanX.x, this.leanZ.x));
    const tall = 1 + THREE.MathUtils.clamp(this.tall.x, -0.24, 0.16);
    this.pivot.scale.set(1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall));
  }
}

const clampLean = (a: number) => THREE.MathUtils.clamp(a, -LEAN_MAX, LEAN_MAX);
