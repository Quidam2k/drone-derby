// What makes a racer an animal: breathing, blinking, ears and tail that lag
// behind, a run with real legs, and a mood when something happens to it.
//
// This sits ON TOP of RobotRig, which owns where the racer is and which way it
// faces. RobotRig glides; an animal gathers, leaps and lands. So the body trails
// the rig on a spring and catches it up exactly, and everything else hangs off
// that motion. Nothing here moves the rig, and only the head turns to look at
// anything.
//
// The clock is the caller's, the "random" is a hash of the seat: the same race
// films the same twice. Bones come from scripts/blender/critters.py, `anim_*`,
// with no rest rotation: +x pitches the nose up and an ear or tail back/down,
// +y turns left, +z rolls. The model faces -Z.

import * as THREE from 'three';
import { hash01 } from './woodlandLayout';

export type Mood = 'hit' | 'cheer' | 'claim' | 'startle' | 'fall' | 'land' | 'carried';

export interface LifeOptions {
  seat: number;
  /** The coat's shader knobs, which breathe with the animal. */
  coat?: { uTime: { value: number }; uPuff: { value: number }; uGlow: { value: number } };
  /** Who it glances back at. */
  camera?: THREE.Object3D;
}

/** How a species runs (critters.py GAITS), in hexes. */
interface Run {
  gait: 'trot' | 'bound' | 'lope' | 'scurry';
  cycle: number;
  hop: number;
  flex: number;
}

const { PI } = Math;
const clamp = THREE.MathUtils.clamp;
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
/** Longest step the springs are stable at; a slower frame is cut into several. */
const MAX_STEP = 1 / 90;
/** How quickly the body catches the rig up, per second. Slow enough to read as gathering for the leap. */
const CHASE = 17;
/** Speed at which the run is at full stretch, hexes a second. */
const FULL_RUN = 1.6;
/** Below this a run is over. */
const RUN_EPS = 0.02;
const GRAVITY = 9;

/** A damped spring. `k` is stiffness, `c` damping; 2*sqrt(k) is critical. */
class Spring {
  x = 0;
  v = 0;
  constructor(private readonly k: number, private readonly c: number) {}
  step(dt: number, to: number): number {
    this.v += ((to - this.x) * this.k - this.v * this.c) * dt;
    this.x += this.v * dt;
    return this.x;
  }
  zero(): void {
    this.x = this.v = 0;
  }
}

interface Leg {
  up: THREE.Object3D;
  shin: THREE.Object3D;
  paw: THREE.Object3D;
  front: boolean;
  side: number;
  /** Offset into the stride, 0..1. */
  phase: number;
  /** Rest geometry, in the model's own units. */
  foot: THREE.Vector3;
  la: number;
  lb: number;
  angleA: number;
  angleB: number;
  /** Which way the knee bends: +1 or -1, as sculpted. */
  fold: number;
}

/** Things an idle animal does, and how often it picks each. */
const HABITS = ['look', 'look', 'glance', 'glance', 'ears', 'sniff', 'shake', 'tail', 'shift'] as const;
type Habit = (typeof HABITS)[number];

export class CritterLife {
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly rest = new Map<THREE.Object3D, THREE.Vector3>();
  private readonly legs: Leg[] = [];
  private readonly tails: THREE.Object3D[] = [];
  private readonly lids: { bone: THREE.Object3D; axis: THREE.Vector3 }[] = [];
  private readonly run: Run;
  private readonly scale: number;
  /** The rig's own group: read for position and heading, never written. */
  private readonly rig: THREE.Object3D;
  private beam: { mesh: THREE.Object3D; x: number; z: number } | null = null;

  private still = false;
  private asleep = false;
  private t = 0;
  private placed = false;
  // Where the body is, in the world, trailing the rig.
  private x = 0;
  private z = 0;
  private vx = 0;
  private vz = 0;
  private yaw = 0;
  private yawRate = 0;
  /** Distance into the current stride, 0..1. */
  private stride = 0;
  private pace = 0;
  private wasPace = 0;
  /** Feet off the ground on purpose: height and speed of a hop, in hexes. */
  private air = 0;
  private airV = 0;

  private readonly s = {
    crouch: new Spring(210, 17),
    squash: new Spring(260, 15),
    pitch: new Spring(160, 18),
    roll: new Spring(110, 13),
    bend: new Spring(90, 13),
    rear: new Spring(70, 12),
    headYaw: new Spring(85, 15),
    headPitch: new Spring(110, 15),
    headRoll: new Spring(100, 11),
    earL: new Spring(230, 13),
    earR: new Spring(230, 13),
    earOut: new Spring(120, 13),
    lampX: new Spring(75, 3.2),
    lampZ: new Spring(75, 3.2),
    cloth: new Spring(60, 9),
    clothYaw: new Spring(45, 7),
    puff: new Spring(130, 14),
    lid: new Spring(520, 42),
  };
  private readonly tailPitch: Spring[] = [];
  private readonly tailYaw: Spring[] = [];

  /** Seconds left of each mood; absent = not in it. */
  private readonly moods = new Map<Mood, number>();
  private moodT = 0;
  private habit: Habit | null = null;
  private habitT = 0;
  private habitEnd = 0;
  private habitSide = 1;
  private nextHabit: number;
  private nextBlink: number;
  private picks = 0;

  constructor(private readonly body: THREE.Object3D, private readonly o: LifeOptions) {
    this.rig = body.parent ?? body;
    this.scale = body.scale.x || 1;
    const u = body.userData as Partial<Run>;
    this.run = { gait: u.gait ?? 'trot', cycle: u.cycle || 0.5, hop: u.hop ?? 0.05, flex: u.flex ?? 0.1 };
    body.traverse((n) => {
      if (!n.name.startsWith('anim_')) return;
      this.bones.set(n.name.slice(5), n);
      this.rest.set(n, n.position.clone());
    });
    for (let i = 1; this.bones.has(`tail${i}`); i++) {
      this.tails.push(this.bones.get(`tail${i}`)!);
      // The tip is lighter on its spring than the root, so a flick runs down the tail.
      this.tailPitch.push(new Spring(70 - i * 9, 9 - i));
      this.tailYaw.push(new Spring(58 - i * 8, 7.5 - i * 0.9));
    }
    for (const n of ['lid_l', 'lid_r']) {
      const bone = this.bones.get(n);
      const axis = bone?.userData.axis as [number, number, number] | undefined;
      if (bone && axis) this.lids.push({ bone, axis: new THREE.Vector3(...axis) });
    }
    this.findLegs();
    this.nextHabit = 0.6 + 2.5 * this.dice();
    this.nextBlink = 0.8 + 3 * this.dice();
  }

  /** Something on the ground that goes with the body: the lantern light. */
  follow(mesh: THREE.Object3D): void {
    this.beam = { mesh, x: mesh.position.x, z: mesh.position.z };
  }

  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    this.calm();
  }

  /** Powered down: lies down, shuts its eyes, puts its lantern out. */
  setAsleep(asleep: boolean): void {
    if (asleep === this.asleep) return;
    this.asleep = asleep;
    if (this.still) this.calm();
  }

  /** Something happened to it. `seconds` stretches a cheer. */
  react(kind: Mood, seconds?: number): void {
    if (this.still) return;
    const { s } = this;
    this.habit = null;
    const side = this.dice() < 0.5 ? -1 : 1;
    if (kind !== 'carried') this.moodT = 0;
    switch (kind) {
      case 'hit':
        this.moods.set(kind, 0.55);
        s.crouch.v -= 0.9;
        s.roll.v += side * 4.5;
        s.headPitch.v -= 5;
        s.puff.v += 14;
        break;
      case 'startle':
        this.moods.set(kind, 0.4);
        this.airV = Math.max(this.airV, 1.1);
        s.puff.v += 8;
        break;
      case 'claim':
        this.moods.set(kind, 1.5);
        this.airV = 2.3;
        s.squash.v += 3;
        break;
      case 'cheer':
        this.moods.set(kind, seconds ?? 4.6);
        this.airV = 2.1;
        break;
      case 'fall':
        this.moods.set(kind, 1);
        s.puff.v += 10;
        break;
      case 'land':
        // RobotRig drops it from a height over 0.42 s; brace for the ground.
        this.moods.set(kind, 0.42);
        break;
      case 'carried':
        this.moods.set(kind, 0.5);
        s.roll.v += side * 1.6;
        break;
    }
  }

  /** Put down somewhere new: forget the way here. */
  reset(): void {
    this.placed = false;
    this.moods.delete('fall');
    this.air = this.airV = 0;
    this.pace = this.stride = 0;
  }

  /** Advance. True while it is doing something the board should wait for; mere breathing is not. */
  step(dt: number): boolean {
    if (this.still || !(dt > 0)) {
      // No clock, no trailing: be exactly where the rig is.
      this.track(0);
      return false;
    }
    for (let left = dt; left > 1e-6; left -= MAX_STEP) this.tick(Math.min(left, MAX_STEP));
    this.pose();
    const { coat } = this.o;
    if (coat) {
      coat.uTime.value = this.t;
      coat.uPuff.value = clamp(1 + this.s.puff.x, 0.6, 2.2);
      const lit = this.asleep ? 0 : 1;
      coat.uGlow.value += (lit - coat.uGlow.value) * (1 - Math.exp(-dt * 6));
    }
    const p = this.rig.position;
    return (
      this.pace > RUN_EPS ||
      this.air > 0 ||
      this.moods.size > 0 ||
      Math.abs(this.x - p.x) + Math.abs(this.z - p.z) > 1e-3 ||
      Math.abs(this.s.squash.v) > 0.25
    );
  }

  // ------------------------------------------------------------- the mind

  private dice(): number {
    return hash01(this.o.seat * 17 + 3, this.picks++, 977);
  }

  /** Follow the rig on a spring, and note how fast and which way. */
  private track(dt: number): void {
    const { position: p, rotation: r } = this.rig;
    if (!this.placed || dt === 0) {
      this.placed = true;
      this.x = p.x;
      this.z = p.z;
      this.vx = this.vz = this.yawRate = 0;
      this.yaw = r.y;
      this.carry();
      return;
    }
    // In a fall RobotRig's own arc is the show: stay on it.
    const w = this.moods.has('fall') ? 60 : CHASE;
    this.vx += ((p.x - this.x) * w * w - 2 * w * this.vx) * dt;
    this.vz += ((p.z - this.z) * w * w - 2 * w * this.vz) * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    if (Math.abs(this.x - p.x) + Math.abs(this.z - p.z) < 1e-4 && Math.hypot(this.vx, this.vz) < 1e-2) {
      this.x = p.x;
      this.z = p.z;
      this.vx = this.vz = 0;
    }
  }

  /** Hang the body (and its light) back from the rig by however far it still has to come. */
  private carry(): void {
    const dx = this.x - this.rig.position.x;
    const dz = this.z - this.rig.position.z;
    const c = Math.cos(this.rig.rotation.y);
    const n = Math.sin(this.rig.rotation.y);
    const lx = dx * c - dz * n;
    const lz = dx * n + dz * c;
    this.body.position.set(lx, this.body.position.y, lz);
    if (this.beam) {
      this.beam.mesh.position.x = this.beam.x + lx;
      this.beam.mesh.position.z = this.beam.z + lz;
    }
  }

  private tick(dt: number): void {
    const { s } = this;
    this.t += dt;
    this.moodT += dt;
    for (const [m, left] of this.moods) {
      if (left - dt <= 0) this.moods.delete(m);
      else this.moods.set(m, left - dt);
    }
    this.track(dt);

    const turned = this.rig.rotation.y - this.yaw;
    this.yaw = this.rig.rotation.y;
    this.yawRate += (clamp(turned / dt, -14, 14) - this.yawRate) * (1 - Math.exp(-dt * 30));
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const ahead = -this.vx * sin - this.vz * cos;
    const aside = this.vx * cos - this.vz * sin;
    const speed = Math.hypot(this.vx, this.vz);
    const has = (m: Mood) => this.moods.has(m);
    const cheer = has('cheer');
    const claim = has('claim');
    const fall = has('fall');

    // The run. Carried by ants or shoved, it braces instead of running.
    const legs = has('carried') || fall ? 0 : 1;
    const pace = legs * clamp(speed / FULL_RUN + Math.abs(this.yawRate) * 0.12, 0, 1);
    this.pace += (pace - this.pace) * (1 - Math.exp(-dt * 26));
    if (pace === 0 && this.pace < RUN_EPS) this.pace = this.stride = 0;
    this.stride += (Math.sign(ahead || 1) * speed * dt) / this.run.cycle + (Math.abs(this.yawRate) * dt) / (PI * 0.6);
    const accel = this.pace - this.wasPace;
    this.wasPace = this.pace;
    // Coming to a stop: the weight arrives after the feet.
    if (accel < 0 && this.pace > 0.05) s.squash.v += -accel * 2.4;

    // A hop, under gravity, with a landing that is felt.
    if (this.airV !== 0 || this.air > 0) {
      this.airV -= GRAVITY * dt;
      this.air += this.airV * dt;
      if (this.air <= 0) {
        s.squash.v += Math.min(4.5, -this.airV * 1.5);
        this.air = this.airV = 0;
        // A cheer is hop after hop until it is over.
        if (cheer && this.moods.get('cheer')! > 0.7) this.airV = 0.8 + 0.5 * this.dice();
      }
    }

    this.think(dt, speed);
    const h = this.habit;
    const u = h ? this.habitT / this.habitEnd : 0;
    const nod = (hz: number, amp: number) => Math.sin(this.habitT * hz * 2 * PI) * amp * Math.sin(PI * u);
    const hush = 1 - this.pace;
    const breath = Math.sin(this.t * (this.asleep ? 1.6 : 2.7) + this.o.seat * 1.9);

    // ---- body
    let crouch = this.asleep ? -0.072 : breath * 0.0035 * hush;
    if (has('hit')) crouch -= 0.035;
    if (has('land')) crouch -= 0.03;
    s.crouch.step(dt, crouch);
    s.squash.step(dt, clamp(-this.airV * 0.028, -0.09, 0.06) - 0.05 * this.pace);
    s.pitch.step(dt, clamp(-ahead * 0.028, -0.1, 0.06) + (h === 'shift' ? 0.03 : 0));
    s.roll.step(dt, clamp(-this.yawRate * 0.035, -0.22, 0.22) + clamp(aside * 0.06, -0.2, 0.2) + (h === 'shift' ? this.habitSide * 0.05 : 0));
    s.bend.step(dt, clamp(this.yawRate * 0.07, -0.4, 0.4));
    // Up on the hind legs: the whole of a cheer, the first proud second of a flag.
    const proud = claim && this.moodT > 0.42 ? 0.24 : 0;
    s.rear.step(dt, cheer && this.moodT > 0.45 && this.moods.get('cheer')! > 0.55 ? 0.92 : proud);

    // ---- head
    let yaw = clamp(this.yawRate * 0.12, -0.6, 0.6);
    let pitch = s.pitch.x * -0.6 - s.rear.x * 0.75;
    let roll = 0;
    if (h === 'look') {
      yaw += this.habitSide * (0.45 + 0.3 * hash01(this.picks, 5));
      pitch += 0.08;
    } else if (h === 'glance' || cheer || proud) {
      const [gy, gp] = this.towardCamera();
      yaw += gy;
      pitch += gp;
      roll += h === 'glance' ? -this.habitSide * 0.14 : Math.sin(this.t * 7) * 0.12;
    } else if (h === 'sniff') {
      pitch += -0.32 * Math.sin(PI * Math.min(1, u * 1.4)) + nod(6, 0.09);
    } else if (h === 'shake') {
      roll += nod(6.5, 0.55);
      yaw += nod(6.5, 0.2);
    }
    if (has('hit')) {
      pitch -= 0.25;
      roll += this.habitSide * 0.2;
    }
    if (this.asleep) {
      pitch -= 0.42;
      yaw += 0.25;
    }
    s.headYaw.step(dt, yaw * (1 - 0.6 * this.pace));
    s.headPitch.step(dt, pitch);
    s.headRoll.step(dt, roll);

    // ---- ears: pricked at rest, flat in a sprint, down when hurt
    const flat = 0.75 * this.pace + (has('hit') ? 0.9 : 0) + (this.asleep ? 0.5 : 0) - (has('startle') || cheer || claim ? 0.18 : 0);
    const vy = this.airV * 0.05;
    s.earL.step(dt, flat + vy);
    s.earR.step(dt, flat + vy);
    s.earOut.step(dt, (this.asleep || has('hit') ? 0.35 : 0) + (h === 'look' ? this.habitSide * 0.16 : 0));

    // ---- tail: each joint a little behind the one before it
    const wag = cheer || claim ? Math.sin(this.t * 13) * 0.42 : Math.sin(this.t * 1.5 + this.o.seat) * 0.09 * hush;
    const flick = h === 'tail' ? Math.sin(PI * u) * this.habitSide * 0.5 : 0;
    this.tails.forEach((_, i) => {
      const down = 0.34 * this.pace + this.airV * 0.09 + (this.asleep ? 0.3 : 0) - (has('startle') || claim ? 0.16 : 0);
      this.tailPitch[i].step(dt, down / (1 + i * 0.35) + Math.sin(this.t * 1.1 + i * 0.9 + this.o.seat) * 0.035 * hush);
      this.tailYaw[i].step(dt, wag * (0.6 + i * 0.35) + flick * (0.4 + i * 0.4) - clamp(this.yawRate * 0.075, -0.45, 0.45) + clamp(aside * 0.12, -0.3, 0.3));
    });

    // ---- things that dangle
    s.lampX.step(dt, clamp(ahead * 0.16 - s.pitch.x - s.rear.x * 0.8, -1.1, 0.9) + (this.pace > 0.1 ? Math.sin(this.t * 21) * 0.25 * this.pace : 0));
    s.lampZ.step(dt, clamp(-aside * 0.2 - this.yawRate * 0.05 - s.roll.x, -0.7, 0.7));
    const gust = 0.5 + 0.5 * Math.sin(this.t * 0.83 + this.o.seat * 2.1);
    s.cloth.step(dt, -0.07 * gust - 0.17 * this.pace + this.airV * 0.09 + Math.sin(this.t * 17) * 0.09 * this.pace);
    s.clothYaw.step(dt, clamp(-this.yawRate * 0.08, -0.5, 0.5) + Math.sin(this.t * 1.9) * 0.06);
    s.puff.step(dt, has('hit') ? 0.7 : has('startle') || fall ? 0.45 : 0);

    // ---- eyes
    this.nextBlink -= dt;
    if (this.nextBlink < -0.11) this.nextBlink = this.dice() < 0.2 ? 0.14 : 1.8 + 4 * this.dice();
    const squint = has('hit') || h === 'shake' ? 1 : cheer || proud ? 0.1 : has('startle') || fall ? -0.12 : 0;
    s.lid.step(dt, this.asleep || this.nextBlink < 0 ? 1 : squint);
  }

  /** Pick the next little thing to do, when there is nothing else going on. */
  private think(dt: number, speed: number): void {
    if (this.habit) {
      this.habitT += dt;
      if (this.habitT >= this.habitEnd || speed > 0.3) {
        this.habit = null;
        this.nextHabit = 0.5 + 2.6 * this.dice();
      }
      return;
    }
    if (this.asleep || speed > 0.05 || this.moods.size > 0) return;
    this.nextHabit -= dt;
    if (this.nextHabit > 0) return;
    this.habit = HABITS[Math.floor(this.dice() * HABITS.length) % HABITS.length];
    this.habitSide = this.dice() < 0.5 ? -1 : 1;
    this.habitT = 0;
    this.habitEnd = { look: 1.1, glance: 1.5, ears: 0.5, sniff: 0.9, shake: 0.55, tail: 0.7, shift: 1.4 }[this.habit] * (0.8 + 0.6 * this.dice());
    if (this.habit === 'ears') this.s[this.habitSide < 0 ? 'earL' : 'earR'].v += 9;
    if (this.habit === 'glance') {
      const [yaw] = this.towardCamera();
      this.habitSide = Math.sign(yaw) || 1;
    }
  }

  /** How far to turn and lift the head to look at the camera, as far as a neck goes. */
  private towardCamera(): [number, number] {
    const cam = this.o.camera?.position;
    if (!cam) return [this.habitSide * 0.9, 0.12];
    const p = this.rig.position;
    const dx = cam.x - p.x;
    const dz = cam.z - p.z;
    let yaw = Math.atan2(-dx, -dz) - this.rig.rotation.y;
    yaw = (((yaw % (2 * PI)) + 3 * PI) % (2 * PI)) - PI;
    // Dead astern, either shoulder will do: keep to the one already chosen.
    if (Math.abs(yaw) > 2.7) yaw = Math.abs(yaw) * this.habitSide;
    const lift = Math.atan2(cam.y - 0.5, Math.hypot(dx, dz));
    return [clamp(yaw, -1.25, 1.25), clamp(lift, 0, 0.7) * 0.6];
  }

  // ------------------------------------------------------------- the body

  private set(name: string, x: number, y = 0, z = 0): void {
    this.bones.get(name)?.rotation.set(x, y, z);
  }

  private pose(): void {
    const { s, run } = this;
    this.carry();
    const amp = this.pace;
    const u = this.stride - Math.floor(this.stride);
    const leaping = run.gait === 'bound' || run.gait === 'lope';
    const arc = Math.sin(PI * u);

    // The whole animal leaves the ground in a leap or a hop.
    const leap = leaping ? run.hop * arc * amp : 0;
    this.body.position.y = leap + this.air;

    const spine = this.bones.get('spine');
    if (!spine) return;
    const base = this.rest.get(spine)!;
    // A trot rises twice a stride over planted feet.
    const rise = leaping ? 0 : (run.hop / this.scale) * Math.abs(Math.sin(2 * PI * u)) * amp;
    const flex = run.flex * amp * (leaping ? -Math.cos(2 * PI * u) * 0.5 - 0.1 : Math.sin(4 * PI * u) * 0.4);
    const rock = leaping ? Math.sin(2 * PI * u) * 0.24 * amp : 0;
    const waddle = leaping ? 0 : Math.sin(2 * PI * u) * 0.09 * amp;
    const squash = clamp(s.squash.x, -0.22, 0.26);
    const breath = Math.sin(this.t * (this.asleep ? 1.6 : 2.7) + this.o.seat * 1.9) * (1 - amp) * 0.012;

    // Rearing turns about the haunches, not the middle of the back.
    const hips = this.bones.get('hips');
    const haunch = hips ? this.rest.get(hips)!.z + 0.10 : 0.1;
    const up = s.rear.x;
    const tilt = up + s.pitch.x + rock;
    spine.position.set(
      base.x,
      base.y + s.crouch.x + rise - squash * 0.05 + haunch * Math.sin(up) - 0.03 * up,
      base.z + haunch * (1 - Math.cos(up)),
    );
    spine.rotation.set(tilt, 0, s.roll.x + waddle);
    spine.scale.set(1 + squash * 0.45 + breath, 1 - squash, 1 + squash * 0.35);
    this.set('chest', flex, s.bend.x + clamp(s.headYaw.x, -1.3, 1.3) * 0.16, 0);
    this.set('hips', -flex, -s.bend.x, -waddle * 0.6);

    // ---- head, held level while the back bucks
    const headX = clamp(s.headPitch.x, -0.8, 0.75) - (rock + flex) * 0.8;
    this.bones.get('head')?.rotation.set(headX, clamp(s.headYaw.x, -1.25, 1.25), clamp(s.headRoll.x, -0.7, 0.7), 'YXZ');
    this.set('ear_l', s.earL.x, 0, clamp(s.earOut.x, -0.6, 0.6));
    this.set('ear_r', s.earR.x, 0, -clamp(s.earOut.x, -0.6, 0.6));
    this.set('eartip_l', s.earL.v * 0.02 + s.earL.x * 0.4);
    this.set('eartip_r', s.earR.v * 0.02 + s.earR.x * 0.4);
    const shut = clamp(s.lid.x, -0.15, 1);
    for (const l of this.lids) l.bone.quaternion.setFromAxisAngle(l.axis, -1.42 * shut);

    this.tails.forEach((b, i) => {
      b.rotation.set(clamp(this.tailPitch[i].x, -0.7, 0.8), clamp(this.tailYaw[i].x, -0.8, 0.8), 0);
    });
    // Streaming means level with the back, not standing up from it.
    this.set('scarf1', clamp(s.cloth.x, -0.34, 0.1), s.clothYaw.x * 0.6, 0);
    this.set('scarf2', clamp(-s.cloth.x * 0.35 + Math.sin(this.t * 3.1) * 0.05 + Math.sin(this.t * 15) * 0.16 * amp, -0.3, 0.25), s.clothYaw.x, Math.sin(this.t * 2.3) * 0.08);
    this.set('lantern', s.lampX.x, 0, s.lampZ.x);

    this.stand(u, amp, leaping);
  }

  // ------------------------------------------------------------- the legs

  private findLegs(): void {
    const at = (n: string) => {
      const v = new THREE.Vector3();
      for (let b = this.bones.get(n) as THREE.Object3D | null; b && this.rest.has(b); b = b.parent) v.add(this.rest.get(b)!);
      return v;
    };
    const pair = this.run.gait === 'bound' || this.run.gait === 'lope';
    for (const [n, front, side, trot] of [['fl', true, -1, 0], ['fr', true, 1, 0.5], ['bl', false, -1, 0.5], ['br', false, 1, 0]] as const) {
      const up = this.bones.get(`leg_${n}`);
      const shin = this.bones.get(`shin_${n}`);
      const paw = this.bones.get(`paw_${n}`);
      if (!up || !shin || !paw) continue;
      const a = this.rest.get(shin)!;
      const b = this.rest.get(paw)!;
      const reach = new THREE.Vector2(a.y + b.y, a.z + b.z);
      this.legs.push({
        up, shin, paw, front, side,
        phase: pair ? 0 : trot,
        foot: at(`paw_${n}`),
        la: Math.hypot(a.y, a.z),
        lb: Math.hypot(b.y, b.z),
        angleA: Math.atan2(a.z, a.y),
        angleB: Math.atan2(b.z, b.y),
        fold: Math.sign(Math.sin(Math.atan2(a.z, a.y) - Math.atan2(reach.y, reach.x))) || 1,
      });
    }
  }

  private readonly m = new THREE.Matrix4();
  private readonly target = new THREE.Vector3();

  /** Put every paw where it belongs and bend the leg to reach it. */
  private stand(u: number, amp: number, leaping: boolean): void {
    const root = this.bones.get('root');
    if (!root) return;
    // Half a stride of ground passes under a planted paw, in the model's own units.
    const swing = (this.run.cycle * 0.25) / this.scale;
    const lift = (leaping ? 0.05 : 0.055) / this.scale + swing * 0.12;
    const cheer = this.moods.has('cheer');
    const fall = this.moods.has('fall');
    for (const l of this.legs) {
      const t = this.target.copy(l.foot);
      if (leaping) {
        // Gather, stretch out over the leap, gather again: rest pose at both ends.
        const arc = Math.sin(PI * u);
        t.z += (l.front ? -1 : 1) * Math.min(0.13, swing * 0.9) * arc * amp;
        t.y += lift * arc * amp * (l.front ? 1.3 : 0.7);
        t.x *= 1 - 0.12 * arc * amp;
      } else {
        const p = (u + l.phase) % 1;
        const planted = p < 0.5;
        t.z += (planted ? -swing + 4 * swing * p : swing - 4 * swing * (p - 0.5)) * amp;
        if (!planted) t.y += lift * Math.sin(2 * PI * (p - 0.5)) * amp;
      }
      // In the air the paws dangle and tuck.
      if (this.air > 0) t.y += Math.min(0.03, this.air * 0.12);
      if (this.asleep) {
        t.z += l.front ? -0.03 : -0.02;
        t.x *= 1.12;
      }
      const paddle = fall || (cheer && l.front) ? this.t * (fall ? 26 : 15) + l.side * 1.4 + (l.front ? 0 : 2) : 0;
      if (fall) {
        t.y += 0.045 + Math.sin(paddle) * 0.03;
        t.z += Math.cos(paddle) * 0.05;
      }

      // Into the frame the leg hangs from, wherever the back has carried it.
      const parent = l.up.parent!;
      this.m.identity();
      for (let b: THREE.Object3D | null = parent; b && b !== root; b = b.parent) {
        b.updateMatrix();
        this.m.premultiply(b.matrix);
      }
      t.applyMatrix4(this.m.invert());
      const hip = this.rest.get(l.up)!;
      let y = t.y - hip.y;
      let z = t.z - hip.z;
      if (l.front && this.s.rear.x > 0.3) {
        // Reared up: the front paws are its own, tucked and waving.
        const k = smooth(0.3, 0.7, this.s.rear.x);
        y += (-(l.la + l.lb) * 0.45 - y) * k + Math.sin(paddle) * 0.045 * k;
        z += (-(l.la + l.lb) * 0.62 - z) * k;
      }
      const d = clamp(Math.hypot(y, z), Math.abs(l.la - l.lb) + 1e-3, (l.la + l.lb) * 0.999);
      const toFoot = Math.atan2(z, y);
      const open = Math.acos(clamp((l.la * l.la + d * d - l.lb * l.lb) / (2 * l.la * d), -1, 1));
      const a = toFoot + l.fold * open;
      const kneeY = l.la * Math.cos(a);
      const kneeZ = l.la * Math.sin(a);
      const b = Math.atan2(d * Math.sin(toFoot) - kneeZ, d * Math.cos(toFoot) - kneeY);
      const upper = wrap(a - l.angleA);
      const lower = wrap(b - l.angleB) - upper;
      l.up.rotation.x = upper;
      l.shin.rotation.x = lower;
      // The sole stays flat on the ground, toes trailing as it leaves.
      const back = this.bones.get('spine')!.rotation.x + parent.rotation.x;
      const toe = this.air > 0 || (leaping && amp > 0.1) ? -0.45 * Math.min(1, amp * Math.sin(PI * u) + this.air * 3) : 0;
      l.paw.rotation.x = -(upper + lower) - back * (l.front && this.s.rear.x > 0.3 ? 0 : 1) + toe;
    }
  }

  /** Everything exactly as it was sculpted. Asleep and still, its eyes stay shut. */
  private calm(): void {
    for (const s of Object.values(this.s)) s.zero();
    for (const s of [...this.tailPitch, ...this.tailYaw]) s.zero();
    this.moods.clear();
    this.habit = null;
    this.reset();
    this.track(0);
    this.body.position.set(0, 0, 0);
    for (const [bone, at] of this.rest) {
      bone.position.copy(at);
      bone.rotation.set(0, 0, 0);
      bone.scale.set(1, 1, 1);
    }
    if (this.asleep) for (const l of this.lids) l.bone.quaternion.setFromAxisAngle(l.axis, -1.42);
    const { coat } = this.o;
    if (coat) {
      coat.uPuff.value = 1;
      coat.uGlow.value = this.asleep ? 0 : 1;
    }
  }
}

function wrap(a: number): number {
  return ((((a + PI) % (2 * PI)) + 2 * PI) % (2 * PI)) - PI;
}
