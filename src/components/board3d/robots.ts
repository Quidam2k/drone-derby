// The six seat robots as meshes, and the rig that eases one around the board.
// Since #8197 the seats are the Astra racing bots, built at runtime from their
// three.js modules by ./astra (the same modules the sprites are rendered from,
// `npm run art`). The hex racers still arrive as Blender .glb files and go
// through the same mergeByMaterial + RobotRig below.
//
// Phase 47 makes the chassis MOVE — rolling treads, an alternating tripod
// gait, spinning wheels, a hovercraft bob. Three rules keep that honest:
//
//  * The motion is derived from the rig's own eased position, never from a
//    clock, so it stops when the robot settles and ./scene.ts's on-demand
//    render loop can still go to sleep. See ./robotAnim.ts.
//  * The moving parts are named in Blender (`anim_*` empties) and pulled out of
//    the by-material merge below, at ~3-4 extra draw calls per robot. A .glb
//    without them merges exactly as it always did and the robot is static —
//    a broken model costs you the animation, never the board.
//  * `setStill` (prefers-reduced-motion) parks every part at its rest pose.
//
// Phase 3D-4 gives the rig a small presentation state machine — a fall, a
// respawn drop, a bump recoil — on top of the ease. Two rules keep it honest:
//
//  1. The VisualState reducer hides a robot on `robot-fell`/`robot-destroyed` in
//     the SAME update that delivers the event, so a death animation has to be
//     allowed to keep drawing through `setVisible(false)` and only honour the
//     hide when it finishes.
//  2. These animations are presentation only. The VisualState is always the
//     truth, so scene.ts force-finishes them the moment the next event arrives
//     (which is also what makes scrubbing backwards safe).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Direction, Position } from '../../engine';
import { buildAstra } from './astra';
import { DIR_YAW } from './boardMesh';
import { clamp01, DIR_STEP, edgeFall, pitFall, vecToDir, type FallPose } from './effectMath';
import {
  blinkLevel,
  bodyHop,
  gait,
  gaitPhase,
  hoverPose,
  idleBob,
  idleHeadYaw,
  lungeShape,
  motionEnvelope,
  thrustGlow,
  treadOffset,
  wheelSpin,
} from './robotAnim';
import { STACK_SHIFT } from '../replay/stacking';

export const SEATS = 6;

/** --player-0..5 from index.css, as hex. Shared with the beam colour. */
export const SEAT_COLORS = [0xf94144, 0xf9c74f, 0x43aa8b, 0x9d6bf2, 0xdfe3ea, 0x3a86ff];

/**
 * Node names the rig animates. The seat bots get them from the table in
 * ./astra/index.ts and the hex racers from `anim_group(...)` calls in
 * scripts/blender/critters.py; ./robotAnim.parity.test.ts checks the bots.
 *
 * A hovercraft needs none: its bob IS the whole body.
 */
export const ANIM_PARTS = [
  'anim_tread_l',
  'anim_tread_r',
  'anim_tripod_a',
  'anim_tripod_b',
  'anim_wheel_0',
  'anim_wheel_1',
  'anim_wheel_2',
  'anim_wheel_3',
  // Glow-up 2 R2 (#7970): every chassis's sensor head, swivelled at idle.
  'anim_head',
] as const;

const ANIM_PREFIX = 'anim_';

/** The nearest `anim_*` ancestor of a node, or null if it is static geometry. */
function animOwner(o: THREE.Object3D): THREE.Object3D | null {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) {
    if (n.name.startsWith(ANIM_PREFIX)) return n;
  }
  return null;
}

/** Collapse one bucket of same-material geometries into as few meshes as possible. */
function emitMerged(target: THREE.Object3D, byMaterial: Map<THREE.Material, THREE.BufferGeometry[]>): void {
  for (const [material, list] of byMaterial) {
    // mergeGeometries needs all-indexed or all-not. A .glb is all indexed; the
    // procedural bots mix spheres (indexed) with extrusions (not).
    const mixed = list.some((g) => g.index) && list.some((g) => !g.index);
    const geoms = mixed ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list;
    if (mixed) for (const g of list) if (g.index) g.dispose();
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
    if (!merged) {
      // mergeGeometries returns null on mismatched attributes — keep the parts
      // rather than losing them.
      for (const g of geoms) target.add(new THREE.Mesh(g, material));
      continue;
    }
    if (merged !== geoms[0]) for (const g of geoms) g.dispose();
    target.add(new THREE.Mesh(merged, material));
  }
}

/**
 * Each chassis is built from 30-60 separate Blender objects, which would be
 * 30-60 draw calls per robot. They only use seven materials between them, so
 * merging by material takes a four-robot board from ~200 draw calls to ~28.
 *
 * Anything under an `anim_*` empty is held back from that merge and gets its
 * own group instead, since a part the rig has to move independently cannot
 * share a buffer with the hull. It is still merged by material WITHIN the part,
 * so a wheel's 12 objects are 2 draw calls and a chassis pays ~3-4 over the
 * static case, not 30.
 *
 * Each part's geometry is baked into a frame whose ORIGIN is the empty's pivot
 * but whose AXES are the chassis's, which is what makes ./robotAnim's numbers
 * directly usable: -Z is where the robot is pointing, +Y is up, and a wheel
 * spins about local X.
 */
export function mergeByMaterial(root: THREE.Object3D): THREE.Group {
  /** Keyed by owning `anim_*` node; `null` is the static chassis. */
  const buckets = new Map<THREE.Object3D | null, Map<THREE.Material, THREE.BufferGeometry[]>>();
  const pivot = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const owner = animOwner(mesh);
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (owner) {
      pivot.setFromMatrixPosition(owner.matrixWorld);
      g.translate(-pivot.x, -pivot.y, -pivot.z);
    }
    // Merging needs identical attribute sets; UVs exist on some parts only.
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    let bucket = buckets.get(owner);
    if (!bucket) buckets.set(owner, (bucket = new Map()));
    const list = bucket.get(material);
    if (list) list.push(g);
    else bucket.set(material, [g]);
  });

  const group = new THREE.Group();
  // Whole-chassis extras (a pogo's hop) ride along like a part's do.
  group.userData = { ...root.userData };
  for (const [owner, byMaterial] of buckets) {
    if (!owner) {
      emitMerged(group, byMaterial);
      continue;
    }
    const part = new THREE.Group();
    part.name = owner.name;
    // glTF extras on the empty (the critters' gait numbers) ride along.
    part.userData = { ...owner.userData };
    part.position.setFromMatrixPosition(owner.matrixWorld);
    emitMerged(part, byMaterial);
    group.add(part);
  }
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = false;
  });
  return group;
}

/**
 * Every seat's chassis, merged for drawing. A bot that fails to build resolves
 * to null (the rig then shows the placeholder box), never breaks the board.
 * Async only for the callers' sake: it used to fetch .glb files.
 */
export async function loadChassis(): Promise<(THREE.Group | null)[]> {
  return Array.from({ length: SEATS }, (_, seat) => {
    try {
      return mergeByMaterial(buildAstra(seat, SEAT_COLORS[seat]));
    } catch (err) {
      console.warn(`[board3d] chassis ${seat} failed to build`, err);
      return null;
    }
  });
}

/** Fallback body so a failed .glb load still shows something on the board. */
function placeholder(seat: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.4, 0.7),
    new THREE.MeshStandardMaterial({ color: SEAT_COLORS[seat % SEAT_COLORS.length], roughness: 0.5 }),
  );
  body.position.y = 0.2;
  body.castShadow = true;
  g.add(body);
  return g;
}

/** Seconds to cover ~63% of the remaining distance — tuned to the DOM board's
 *  `transition: transform 0.32s ease`. */
const TAU = 0.1;
const FLASH_SECONDS = 0.32;

// Fixed durations, sized to ReplayPlayer's eventDuration at 1x with a little
// headroom: robot-fell holds 750ms, robot-respawned 550ms, robot-blocked 450ms.
const PIT_SECONDS = 0.68;
const EDGE_SECONDS = 0.72;
const DROP_SECONDS = 0.42;
/** Tiles above its dock a respawning robot materialises. */
const DROP_HEIGHT = 1.7;
const RECOIL_SECONDS = 0.26;
/** Tiles the chassis rocks back off a wall. A few centimetres, not a bounce. */
const RECOIL_TILES = 0.11;
/**
 * A belt bump (#8413): the rider slides this far toward the square it couldn't
 * have — far enough to read as "tried to go", short of touching its rival —
 * and back, inside conveyor-bumped's 650ms.
 */
const LUNGE_SECONDS = 0.55;
const LUNGE_TILES = 0.36;

// ---------------------------------------------------------------- animation
// Every number here is a measurement off the Blender model, so a change in
// robots.py has to be mirrored here or the motion stops matching the mesh.
/** Gap between the tracked chassis's tread ribs. */
const TREAD_SPACING = 0.067;
/** Tiles a hexapod foot reaches either side of its rest pose. */
const GAIT_STRIDE = 0.085;
/** Tiles a swinging tripod clears the deck by. */
const GAIT_LIFT = 0.07;
/** Tyre radius for a wheel part without a `wheel_radius` extra. */
const WHEEL_RADIUS = 0.175;
/** Seconds for the smoothed travel speed to cover ~63% of a change. */
const SPEED_TAU = 0.08;
/**
 * Tiles/second below which the robot counts as stopped and the smoothed speed
 * is snapped to exactly zero.
 *
 * Load-bearing, not a tidiness threshold: an exponential decay never reaches 0
 * on its own, and a speed that stays a hair above it would keep every rig
 * reporting `moving` — and scene.ts's on-demand render loop awake — forever.
 * At 0.01 tiles/s the tail is ~0.4s and nothing on screen is moving.
 */
const SPEED_EPS = 0.01;
/** Seconds for the idle life to fade in or out (~63%). */
const IDLE_TAU = 0.35;
/** Idle amplitude below which it counts as off and snaps to exactly zero. */
const IDLE_EPS = 0.002;

/** A finite number above zero: what a gait extra from a .glb must be to be used. */
function positive(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/** One `anim_*` group from the .glb, with the pose the model was built in. */
interface AnimPart {
  node: THREE.Object3D;
  rest: THREE.Vector3;
  /** Wheels only: tyre radius in world tiles. */
  radius?: number;
}

interface Death {
  cause: 'pit' | 'edge';
  t: number;
  life: number;
  /** Outward direction for an edge fall; zero for a pit. */
  dir: { x: number; z: number };
  base: THREE.Vector3;
}

/**
 * The headlight (12/15 playtest: "make sure it's super obvious which is
 * front"). A soft additive wedge on the floor from the robot's nose, fading out
 * after ~1.5 cells. One shared gradient texture; null where there is no canvas
 * (the unit tests), in which case a robot simply has no beam.
 */
const BEAM_WIDTH = 1.0;
const BEAM_LENGTH = 1.5;
/** Where the wedge starts ahead of the robot's centre, at least; a longer nose pushes it out. */
const BEAM_NOSE = 0.34;
/** Gap left between the chassis's front-most point and the wedge. */
const BEAM_GAP = 0.02;
/** A preview ghost's beam strength relative to a live robot's. */
const GHOST_BEAM_OPACITY = 0.6;
/** A virtual robot (#8405) is drawn see-through until it materialises. */
const VIRTUAL_OPACITY = 0.45;
let beamTexture: THREE.Texture | null | undefined;
function headlightTexture(): THREE.Texture | null {
  if (beamTexture !== undefined) return beamTexture;
  beamTexture = null;
  try {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const g = c.getContext('2d');
    if (!g) return null;
    // Narrow at the lamp (bottom), wide and faded at the far end (top).
    const fade = g.createLinearGradient(0, 128, 0, 0);
    fade.addColorStop(0, 'rgba(255, 244, 190, 0.8)');
    fade.addColorStop(1, 'rgba(255, 244, 190, 0)');
    g.fillStyle = fade;
    g.beginPath();
    g.moveTo(25, 128);
    g.lineTo(39, 128);
    g.lineTo(64, 0);
    g.lineTo(0, 0);
    g.closePath();
    g.fill();
    // Feather the long edges.
    g.globalCompositeOperation = 'destination-in';
    const side = g.createLinearGradient(0, 0, 64, 0);
    side.addColorStop(0, 'rgba(0, 0, 0, 0)');
    side.addColorStop(0.3, 'rgba(0, 0, 0, 1)');
    side.addColorStop(0.7, 'rgba(0, 0, 0, 1)');
    side.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = side;
    g.fillRect(0, 0, 64, 128);
    beamTexture = new THREE.CanvasTexture(c);
    beamTexture.colorSpace = THREE.SRGBColorSpace;
  } catch {
    beamTexture = null;
  }
  return beamTexture;
}

/**
 * How far ahead of the robot's centre its headlight wedge starts: BEAM_NOSE,
 * or just past the chassis's front-most point if that reaches further (Zephyr's
 * splitter) — plus `reach`, how far a striding leg swings past its rest pose —
 * so no part of a long or striding racer pokes through the floor wedge.
 */
export function headlightNose(body: THREE.Object3D, reach = 0): number {
  // Precise: per vertex, not a box around each rotated part.
  return Math.max(BEAM_NOSE, -new THREE.Box3().setFromObject(body, true).min.z + reach + BEAM_GAP);
}

/** One robot on the 3D board: eased position, shortest-path facing, hit flash. */
export class RobotRig {
  readonly object: THREE.Group;

  /**
   * The chassis, inside `object`. The wrapper exists purely so the hovercraft
   * has somewhere to bob: `cell()` reports `object.position.y` as height above
   * the deck and Playwright asserts no robot is left airborne, so body-local
   * motion must not touch it. Everything else — the death trajectory, the
   * respawn drop, opacity, visibility, dispose — still owns `object`.
   */
  private readonly body: THREE.Group;
  /**
   * Tiles ahead of the robot's centre where the headlight wedge begins (its
   * near edge, toward -Z). Kept even where there is no canvas for the wedge,
   * so the tests can check nothing on the chassis reaches into it.
   */
  readonly headlightStart: number;
  /** The headlight wedge, hidden while powered down. */
  private readonly beam: THREE.Mesh | null = null;
  private readonly treads: AnimPart[] = [];
  /** Each tripod with its offset into the gait cycle: 0 and pi. */
  private readonly tripods: { part: AnimPart; phase: number }[] = [];
  /**
   * The walk, in WORLD tiles: the hexapod's constants unless the chassis root
   * or a tripod carries `gait_stride` / `gait_lift` / `gait_hop` extras (the
   * woodland racers, scripts/blender/critters.py; the Astra skater and pogo).
   * `hop` bobs the whole body once per step — the hare's and squirrel's bound,
   * and the pogo's, which has no legs at all and bounds on the hop alone.
   */
  private gaitStride = GAIT_STRIDE;
  private gaitLift = GAIT_LIFT;
  private gaitHop = 0;
  private readonly wheels: AnimPart[] = [];
  /** The sensor head the idle look-around swivels, if this .glb has one. */
  private head: AnimPart | null = null;
  /** The `eye` materials, for the idle blink. */
  private readonly eyes: { material: THREE.MeshStandardMaterial; intensity: number }[] = [];
  /** Whether the scene wants idle life (its loop is awake anyway). */
  private idle = false;
  /** Eased 0..1 strength of the idle life; exactly 0 when off and settled. */
  private idleAmp = 0;
  /** Seconds of idle clock. */
  private idleT = 0;
  /** The body bob last applied, so it can be swapped rather than accumulated. */
  private idleLift = 0;
  /** Staggers the seats so the robots never look round in step. */
  private readonly seed: number;
  /** The nozzle materials, by their Blender name, for the speed pulse. */
  private readonly thrusters: { material: THREE.MeshStandardMaterial; intensity: number }[] = [];
  /**
   * A chassis with thrusters and no named moving parts is the hovercraft, whose
   * animation IS the whole body — which is exactly why it has no parts.
   * Derived rather than keyed off the seat, so a placeholder box (or a .glb
   * that failed to load) simply never bobs.
   */
  private readonly hovers: boolean;
  /** Signed tiles travelled along the chassis's own facing. The anim clock. */
  private dist = 0;
  /** Smoothed travel speed, tiles/second. Exactly 0 once settled. */
  private speed = 0;
  /** Seconds of wall clock, advanced only while actually moving. */
  private animT = 0;
  /** Reduced motion: every part parked at its rest pose. */
  private still = false;

  private readonly pos = new THREE.Vector3();
  private readonly wanted = new THREE.Vector3();
  /** Cumulative, so a W->N turn goes 90 degrees CW instead of 270 back. */
  private angle = 0;
  private wantedAngle = 0;
  private flash = 0;
  private readonly emissives: {
    material: THREE.MeshStandardMaterial;
    color: THREE.Color;
    intensity: number;
  }[] = [];
  /** Every cloned material, for the fade a fall needs. */
  private readonly fades: { material: THREE.Material; opacity: number; transparent: boolean }[] = [];

  private death: Death | null = null;
  /** How it goes down a pit; the classic board's pits are deeper. */
  pitPose: (t: number) => FallPose = pitFall;
  /** Seconds into a respawn drop, or -1. */
  private dropT = -1;
  /** Seconds into a bump recoil, or -1. */
  private recoilT = -1;
  private readonly recoilDir = { x: 0, z: 0 };
  /** The recoil is a belt bump's lunge forward (#8413), not a wall's rock back. */
  private recoilLunge = false;
  /** What the VisualState last said. A death animation overrides it until done. */
  private wantVisible = true;
  /** Powered down: lamps and thrusters off — the chassis reads as dead metal. */
  private poweredDown = false;
  /** Virtual (#8405): drawn see-through; other robots pass through it. */
  private virtual = false;
  /** Robots already on this square before it (#8405): nudged aside per step. */
  private stackShift = 0;
  /** Last non-zero step of `wanted`, for breaking edge-fall corner ties. */
  private travelX = 0;
  private travelZ = 0;
  private facing: Direction = 'N';
  private placed = false;

  constructor(chassis: THREE.Group | null, seat: number, ghost = false) {
    const source = chassis ?? placeholder(seat);
    this.seed = seat * 1.37;
    this.object = new THREE.Group();
    this.body = source.clone(true);
    this.object.add(this.body);
    const tex = headlightTexture();
    if (tex) {
      // A ghost's beam is dimmer than a live robot's but still shows which
      // way that ghost ends up facing (#8390).
      const beamOpacity = ghost ? GHOST_BEAM_OPACITY : 1;
      const material = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: beamOpacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(BEAM_WIDTH, BEAM_LENGTH).rotateX(-Math.PI / 2), material);
      // Plane +Y becomes -Z, the chassis's front. Placed along Z once the
      // moving parts are known, below: see `headlightStart`.
      beam.position.y = 0.07;
      beam.renderOrder = 2;
      beam.name = 'headlight';
      this.object.add(beam);
      this.beam = beam;
      this.fades.push({ material, opacity: beamOpacity, transparent: true });
    }
    // Clone materials so a damage flash (or the ghost's transparency) touches
    // this robot only — Object3D.clone() shares material references.
    this.body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = (
        Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      ).clone() as THREE.MeshStandardMaterial;
      mesh.material = material;
      mesh.castShadow = !ghost;
      if (ghost) {
        material.transparent = true;
        material.opacity = 0.3;
        material.depthWrite = false;
      } else if (material.emissive) {
        this.emissives.push({
          material,
          color: material.emissive.clone(),
          intensity: material.emissiveIntensity,
        });
        // Named in Blender (`Mats.THRUST`) and carried through the glTF, so the
        // pulse can pick the nozzles out of the seven materials without a
        // second list to keep in step.
        if (material.name === 'thrust') {
          this.thrusters.push({ material, intensity: material.emissiveIntensity });
        }
        if (material.name === 'eye') {
          this.eyes.push({ material, intensity: material.emissiveIntensity });
        }
      }
      this.fades.push({
        material,
        opacity: material.opacity,
        transparent: material.transparent,
      });
    });

    // Whole-chassis gait extras first; a tripod's own extras override them.
    this.readGait(source.userData as Record<string, unknown>);

    // The moving parts, if this chassis has them. A name that isn't there just
    // leaves its list empty and that part of the chassis stays static.
    for (const name of ANIM_PARTS) {
      const node = this.body.getObjectByName(name);
      if (!node) continue;
      const part: AnimPart = { node, rest: node.position.clone() };
      if (name.startsWith('anim_tread')) this.treads.push(part);
      else if (name.startsWith('anim_tripod')) {
        // Half a cycle apart — that IS the alternating tripod gait.
        this.tripods.push({ part, phase: name.endsWith('_b') ? Math.PI : 0 });
        this.readGait(node.userData as Record<string, unknown>);
      } else if (name.startsWith('anim_wheel')) {
        const r = (node.userData as Record<string, unknown>).wheel_radius;
        part.radius = positive(r) ? r : WHEEL_RADIUS;
        this.wheels.push(part);
      } else if (name === 'anim_head') this.head = part;
    }
    this.hovers =
      this.thrusters.length > 0 &&
      this.treads.length === 0 &&
      this.tripods.length === 0 &&
      this.wheels.length === 0;
    // A striding tripod swings up to one stride ahead of its rest pose.
    this.headlightStart = chassis
      ? headlightNose(this.body, this.tripods.length ? this.gaitStride : 0)
      : BEAM_NOSE;
    this.beam?.position.setZ(-(this.headlightStart + BEAM_LENGTH / 2));
  }

  private readGait(u: Record<string, unknown>): void {
    if (positive(u.gait_stride)) this.gaitStride = u.gait_stride;
    if (positive(u.gait_lift)) this.gaitLift = u.gait_lift;
    if (positive(u.gait_hop)) this.gaitHop = u.gait_hop;
  }

  /**
   * Reduced motion: park every moving part at the pose it was modelled in and
   * stop deriving new ones. Mirrors `setPoweredDown` — scene.ts calls both from
   * `update()` — and is idempotent, so it is safe on every frame's input.
   */
  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    if (still) this.restPose();
  }

  /**
   * Idle life on or off: the head look-around, the blink and the breathing bob.
   * scene.ts turns it on only while its render loop is awake regardless
   * (scrolling belts, or the couch TV), because unlike the gait its clock is
   * wall time — on a sleeping board it would hold the loop open forever. Off
   * fades it out rather than popping the head back.
   */
  setIdle(on: boolean): void {
    this.idle = on;
  }

  setTarget(pos: Position, facing: Direction): void {
    this.facing = facing;
    this.setWorldTarget(pos.x + 0.5, pos.y + 0.5, DIR_YAW[facing]);
  }

  /**
   * The same ease, addressed in world space: a ground point and a yaw (0 faces
   * -Z, negative is clockwise, as DIR_YAW is). `setTarget` is this on the
   * square grid; the hex board (src/hex) has six facings and its own cell
   * layout, so it comes straight here.
   */
  setWorldTarget(x: number, z: number, target: number): void {
    // Only a genuine change counts as travel; the first placement isn't a move.
    if (this.placed && (Math.abs(x - this.wanted.x) > 1e-6 || Math.abs(z - this.wanted.z) > 1e-6)) {
      this.travelX = x - this.wanted.x;
      this.travelZ = z - this.wanted.z;
    }
    this.placed = true;
    this.wanted.set(x, 0, z);
    let delta = (((target - this.angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    this.wantedAngle = this.angle + delta;
  }

  /**
   * The board direction this rig was last moving in, or null if it hasn't moved.
   * Only used to break an edge-fall corner tie, behind the facing — an edge fall
   * has no `robot-moved` before it, so travel may be a register stale.
   */
  travelDirection(): Direction | null {
    return vecToDir(this.travelX, this.travelZ);
  }

  /** Where the chassis is pointing. The better edge-fall corner tie-breaker. */
  facingDirection(): Direction {
    return this.facing;
  }

  /**
   * Which `anim_*` groups this rig actually found in its .glb, and how many
   * meshes each one costs.
   *
   * A verification hook, for the same reason `cell()` is one: a part that
   * didn't resolve is INVISIBLE as a bug — the robot just goes back to being
   * the static model it was before Phase 47, with no warning anywhere. And
   * since every part held out of the by-material merge is a draw call, the mesh
   * count is the merge budget, measurable from Playwright rather than guessed.
   */
  animParts(): { name: string; meshes: number }[] {
    const parts = [
      ...this.treads,
      ...this.tripods.map((t) => t.part),
      ...this.wheels,
      ...(this.head ? [this.head] : []),
    ];
    return parts.map((p) => ({
      name: p.node.name,
      meshes: p.node.children.length,
    }));
  }

  /**
   * What the VisualState says. A running death animation keeps drawing through
   * a `false` — the reducer hides the robot on the same update that delivers
   * `robot-fell`, and the fall has to be allowed to play.
   */
  setVisible(visible: boolean): void {
    this.wantVisible = visible;
    this.object.visible = visible || this.death !== null;
  }

  /** Red pulse on a hit. Purely cosmetic; the state change is the event's. */
  hit(): void {
    this.flash = FLASH_SECONDS;
  }

  /** A ghost of this seat stands on this robot's square: its beam is the one that shows (#8403). */
  setBeamCovered(covered: boolean): void {
    if (covered === this.beamCovered) return;
    this.beamCovered = covered;
    this.syncBeam();
  }

  private beamCovered = false;

  private syncBeam(): void {
    if (this.beam) this.beam.visible = !this.poweredDown && !this.beamCovered;
  }

  /**
   * All systems off while powered down: every self-lit part (lamps,
   * thrusters) goes dark. The damage flash still plays over it — a hit on a
   * sleeping robot should read — and its own restore respects this state.
   */
  setPoweredDown(down: boolean): void {
    if (down === this.poweredDown) return;
    this.poweredDown = down;
    this.syncBeam();
    if (this.flash > 0) return; // stepFlash's restore applies the new state
    for (const e of this.emissives) {
      e.material.emissiveIntensity = down ? 0 : e.intensity;
    }
  }

  /** See-through while virtual (#8405). A death fade multiplies with it. */
  setVirtual(virtual: boolean): void {
    if (virtual === this.virtual) return;
    this.virtual = virtual;
    if (!this.death) this.setOpacity(1);
  }

  /**
   * Nudge aside when other robots share its square (#8405): `k` is how many
   * were drawn there before it, from stackIndex.
   */
  setStack(k: number): void {
    this.stackShift = k * STACK_SHIFT;
  }

  /** Rock back off the wall it just hit. `dir` is the direction it tried to go. */
  recoil(dir: Direction, still = false): void {
    this.recoilWorld(DIR_STEP[dir], still);
  }

  /** `recoil` along any unit ground vector (the hex board's six directions). */
  recoilWorld(dir: { x: number; z: number }, still = false): void {
    if (still) return;
    this.recoilDir.x = dir.x;
    this.recoilDir.z = dir.z;
    this.recoilLunge = false;
    this.recoilT = 0;
  }

  /**
   * Belt bump (#8413): slide toward where the belt was taking it, bump, slide
   * back. `dir` is the unit ground vector toward that square.
   */
  lungeWorld(dir: { x: number; z: number }, still = false): void {
    if (still) return;
    this.recoilDir.x = dir.x;
    this.recoilDir.z = dir.z;
    this.recoilLunge = true;
    this.recoilT = 0;
  }

  /** Into the pit, or off the rim. `dir` is the outward direction for an edge. */
  fall(cause: 'pit' | 'edge', dir: Direction | null, still = false): void {
    this.fallWorld(cause, dir ? DIR_STEP[dir] : null, still);
  }

  /** `fall` with the outward direction as any unit ground vector. */
  fallWorld(cause: 'pit' | 'edge', dir: { x: number; z: number } | null, still = false): void {
    this.dropT = -1;
    this.recoilT = -1;
    if (still) {
      // Reduced motion: skip straight to the end state, which for a fall is
      // simply gone. The caption and the player strip carry the information.
      this.finishDeath();
      return;
    }
    this.death = {
      cause,
      t: 0,
      life: cause === 'pit' ? PIT_SECONDS : EDGE_SECONDS,
      dir: dir ? { x: dir.x, z: dir.z } : { x: 0, z: 0 },
      // From the cell it fell INTO, not from wherever the move's ease had got
      // to: `robot-fell` follows a `robot-moved` whose ease may still be running,
      // and a pit swallows you at the cell, not halfway there.
      base: this.wanted.clone(),
    };
    this.object.visible = true;
  }

  /** A fall is playing: the trajectory owns the transform. */
  falling(): boolean {
    return this.death !== null;
  }

  /**
   * Blown up. The blast effect covers the disappearance, so the chassis goes on
   * the first frame rather than animating — this only makes sure no half-played
   * fall is left holding it on screen.
   */
  explode(): void {
    this.finishDeath();
  }

  /**
   * Respawn: teleport to the dock at height and drop in. A teleport, not an
   * ease — otherwise the corpse slides across the board to its dock.
   */
  respawnAt(pos: Position, facing: Direction, still = false): void {
    this.setTarget(pos, facing);
    this.dropIn(still);
  }

  /** `respawnAt` in world space; see `setWorldTarget`. */
  respawnAtWorld(x: number, z: number, yaw: number, still = false): void {
    this.setWorldTarget(x, z, yaw);
    this.dropIn(still);
  }

  private dropIn(still: boolean): void {
    this.death = null;
    this.recoilT = -1;
    this.setOpacity(1);
    this.pos.copy(this.wanted);
    this.angle = this.wantedAngle;
    this.travelX = 0;
    this.travelZ = 0;
    this.speed = 0;
    this.dropT = still ? -1 : 0;
    this.object.visible = this.wantVisible;
    this.applyTransform();
  }

  /**
   * Force-finish whatever is running. Called when the next event arrives, which
   * is both how the fixed durations stay inside the replay clock's budget and
   * how a backwards scrub can never leave a rig invisible or mid-air.
   */
  finishAnim(): void {
    if (this.death) this.finishDeath();
    this.dropT = -1;
    this.recoilT = -1;
    this.applyTransform();
  }

  /** Advance the ease. Returns true while still moving. */
  step(dt: number): boolean {
    let moving = this.stepFlash(dt);

    if (this.death) {
      // The trajectory owns the transform outright while a fall is playing.
      return this.stepDeath(dt) || moving;
    }

    const fromX = this.pos.x;
    const fromZ = this.pos.z;
    const k = 1 - Math.exp(-dt / TAU);
    this.pos.lerp(this.wanted, k);
    this.angle += (this.wantedAngle - this.angle) * k;

    if (
      this.pos.distanceToSquared(this.wanted) > 1e-6 ||
      Math.abs(this.wantedAngle - this.angle) > 1e-3
    ) {
      moving = true;
    } else {
      this.pos.copy(this.wanted);
      this.angle = this.wantedAngle;
    }

    if (this.dropT >= 0) {
      this.dropT += dt;
      if (this.dropT >= DROP_SECONDS) this.dropT = -1;
      moving = true;
    }
    if (this.recoilT >= 0) {
      this.recoilT += dt;
      if (this.recoilT >= (this.recoilLunge ? LUNGE_SECONDS : RECOIL_SECONDS)) this.recoilT = -1;
      moving = true;
    }

    this.applyTransform();
    // After applyTransform: the hovercraft's bob writes body-local values that
    // the transform above would otherwise clear.
    moving = this.stepAnim(dt, this.pos.x - fromX, this.pos.z - fromZ) || moving;
    return this.stepIdle(dt) || moving;
  }

  /**
   * The idle life. Returns true only while it is FADING OUT, so a board that
   * turns idle off settles cleanly; a running idle does not count as moving
   * (scene.ts keeps its loop awake for the reasons it turned idle on).
   */
  private stepIdle(dt: number): boolean {
    const want =
      this.idle && !this.still && !this.poweredDown && !this.death && this.dropT < 0
        ? 1 - motionEnvelope(this.speed)
        : 0;
    if (want === 0 && this.idleAmp === 0) return false;
    this.idleAmp += (want - this.idleAmp) * (1 - Math.exp(-dt / IDLE_TAU));
    if (want === 0 && this.idleAmp < IDLE_EPS) this.idleAmp = 0;
    this.idleT += dt;
    const a = this.idleAmp;

    if (this.head) this.head.node.rotation.y = a * idleHeadYaw(this.idleT, this.seed);
    const lift = a * idleBob(this.idleT, this.seed, this.hovers);
    // The hover bob and the bounding gait write the body's height outright each
    // frame (stepAnim, just before this), so there the idle lift goes on top;
    // otherwise swap last frame's lift for this one's.
    const motionOwnsY = this.hovers || this.gaitHop > 0;
    this.body.position.y += lift - (motionOwnsY ? 0 : this.idleLift);
    this.idleLift = lift;
    // stepFlash owns the emissives during a hit; asleep, the eyes are dark.
    if (this.flash <= 0 && !this.poweredDown) {
      const level = a > 0.5 ? blinkLevel(this.idleT, this.seed) : 1;
      for (const e of this.eyes) e.material.emissiveIntensity = e.intensity * level;
    }
    return want === 0 && this.idleAmp > 0;
  }

  /**
   * Drive the moving parts off this frame's displacement of the ease.
   *
   * Returns true while anything is still animating. That has to become false
   * shortly after the ease settles or scene.ts's render loop never sleeps —
   * which is why the speed is snapped to zero at SPEED_EPS and why the treads,
   * legs and wheels are functions of DISTANCE: with the chassis stopped, the
   * distance stops, and their pose is simply constant.
   */
  private stepAnim(dt: number, dx: number, dz: number): boolean {
    if (this.still) return false;

    // Signed along the chassis's own facing, so reversing scrolls the treads
    // and spins the wheels backwards. A model at yaw 0 faces -Z (DIR_YAW.N is
    // 0) because Blender's +Y is three.js's -Z.
    this.dist += dx * -Math.sin(this.angle) + dz * -Math.cos(this.angle);

    // Smoothed, with its own decay, so the speed-driven flourishes fade out
    // instead of popping off on the frame the ease happens to finish.
    const target = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / SPEED_TAU));
    if (this.speed < SPEED_EPS) this.speed = 0;
    else this.animT += dt;

    if (this.treads.length) {
      const off = treadOffset(this.dist, TREAD_SPACING);
      for (const t of this.treads) t.node.position.set(t.rest.x, t.rest.y, t.rest.z - off);
    }
    if (this.tripods.length || this.gaitHop > 0) {
      // Phase from world distance and world stride, so the planted feet never
      // skate; the offsets go into the body's own (possibly scaled) frame.
      const phase = gaitPhase(this.dist, this.gaitStride);
      // Scaled by speed so the legs settle back into the pose they were
      // sculpted in rather than freezing mid-stride when the robot stops.
      const env = motionEnvelope(this.speed);
      const k = env / (this.body.scale.x || 1);
      for (const t of this.tripods) {
        const g = gait(phase + t.phase, this.gaitStride, this.gaitLift);
        t.part.node.position.set(
          t.part.rest.x,
          t.part.rest.y + g.lift * k,
          t.part.rest.z - g.forward * k,
        );
      }
      if (this.gaitHop > 0) this.body.position.y = bodyHop(phase, this.gaitHop) * env;
    }
    if (this.wheels.length) {
      // Negative: rotating about +X swings the top of a wheel toward +Z, and
      // forward is -Z.
      for (const w of this.wheels) w.node.rotation.x = -wheelSpin(this.dist, w.radius ?? WHEEL_RADIUS);
    }
    if (this.hovers) {
      const pose = hoverPose(this.speed, this.animT);
      this.body.position.y = pose.bob;
      this.body.rotation.x = pose.pitch;
    }
    // stepFlash owns emissiveIntensity while a hit is playing, and a sleeping
    // robot's thrusters stay dark whatever it is doing.
    if (this.flash <= 0 && !this.poweredDown) {
      for (const t of this.thrusters) {
        t.material.emissiveIntensity = thrustGlow(this.speed, this.animT, t.intensity);
      }
    }
    return this.speed > 0;
  }

  /** Every moving part back to the pose the .glb was built in. */
  private restPose(): void {
    for (const t of this.treads) t.node.position.copy(t.rest);
    for (const t of this.tripods) t.part.node.position.copy(t.part.rest);
    for (const w of this.wheels) {
      w.node.position.copy(w.rest);
      w.node.rotation.x = 0;
    }
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    if (this.head) this.head.node.rotation.set(0, 0, 0);
    this.idleAmp = 0;
    this.idleLift = 0;
    if (this.flash <= 0) {
      for (const e of this.eyes) {
        e.material.emissiveIntensity = this.poweredDown ? 0 : e.intensity;
      }
      for (const t of this.thrusters) {
        t.material.emissiveIntensity = this.poweredDown ? 0 : t.intensity;
      }
    }
    this.speed = 0;
    this.animT = 0;
  }

  /** The damage pulse, which has to keep decaying through a fall. */
  private stepFlash(dt: number): boolean {
    if (this.flash <= 0) return false;
    this.flash = Math.max(0, this.flash - dt);
    const t = this.flash / FLASH_SECONDS;
    for (const e of this.emissives) {
      if (this.flash === 0) {
        // Restore the colour too: several chassis parts are lamps and
        // thrusters that emit on their own (unless the robot is powered down).
        e.material.emissive.copy(e.color);
        e.material.emissiveIntensity = this.poweredDown ? 0 : e.intensity;
      } else {
        e.material.emissive.setHex(0xff2b2b);
        e.material.emissiveIntensity = 0.15 + t * 1.6;
      }
    }
    return true;
  }

  private stepDeath(dt: number): boolean {
    const d = this.death;
    if (!d) return false;
    d.t += dt;
    const u = clamp01(d.life > 0 ? d.t / d.life : 1);
    const pose = d.cause === 'pit' ? this.pitPose(u) : edgeFall(u);
    this.object.position.set(
      d.base.x + d.dir.x * pose.out,
      pose.y,
      d.base.z + d.dir.z * pose.out,
    );
    this.object.rotation.set(pose.tilt, this.angle + pose.spin, 0);
    this.setOpacity(pose.opacity);
    if (u >= 1) {
      this.finishDeath();
      return false;
    }
    return true;
  }

  private finishDeath(): void {
    this.death = null;
    // The fall bypasses stepAnim entirely, so the speed it was carrying when it
    // went over would otherwise still be there when it comes back.
    this.speed = 0;
    // ...and nor does its pose: a racer that went over mid-hop or mid-stride
    // would otherwise come back floating or bent, frozen until it next moves.
    this.restPose();
    this.setOpacity(1);
    // Back to the cell the VisualState says it is on — which, for a robot that
    // is about to respawn, is where the reducer will move it anyway.
    this.snap();
    this.object.visible = this.wantVisible;
  }

  /** Fade the whole chassis. `transparent` toggles do not recompile a shader. */
  private setOpacity(o: number): void {
    const k = this.virtual ? o * VIRTUAL_OPACITY : o;
    const solid = k >= 1;
    for (const f of this.fades) {
      f.material.transparent = solid ? f.transparent : true;
      f.material.opacity = solid ? f.opacity : f.opacity * k;
    }
  }

  private applyTransform(): void {
    this.object.position.copy(this.pos);
    // Diagonal, so it reads the same on the square and the hex board.
    this.object.position.x += this.stackShift;
    this.object.position.z -= this.stackShift;
    if (this.dropT >= 0) {
      // Accelerating downward: still at the top, fastest at touchdown.
      const u = clamp01(this.dropT / DROP_SECONDS);
      this.object.position.y += DROP_HEIGHT * (1 - u * u);
    }
    if (this.recoilT >= 0 && this.recoilLunge) {
      // Toward the square the belt couldn't deliver it to, and home again.
      const k = lungeShape(this.recoilT / LUNGE_SECONDS) * LUNGE_TILES;
      this.object.position.x += this.recoilDir.x * k;
      this.object.position.z += this.recoilDir.z * k;
    } else if (this.recoilT >= 0) {
      // Back off the wall and settle again, so it reads as a bounce rather than
      // a teleport into the neighbouring cell.
      const k = Math.sin(Math.PI * clamp01(this.recoilT / RECOIL_SECONDS)) * RECOIL_TILES;
      this.object.position.x -= this.recoilDir.x * k;
      this.object.position.z -= this.recoilDir.z * k;
    }
    this.object.rotation.set(0, this.angle, 0);
  }

  /**
   * Where this rig actually is, in board cells. Fractional mid-ease. `height` is
   * in tiles above the deck — 0 unless a fall or a respawn drop is playing,
   * which is what makes "no robot is left airborne after a scrub" checkable.
   */
  cell(): { x: number; y: number; height: number; visible: boolean } {
    return {
      x: this.object.position.x - 0.5,
      y: this.object.position.z - 0.5,
      height: this.object.position.y,
      visible: this.object.visible,
    };
  }

  snap(): void {
    this.pos.copy(this.wanted);
    this.angle = this.wantedAngle;
    this.dropT = -1;
    this.recoilT = -1;
    this.applyTransform();
  }

  dispose(): void {
    this.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of material) m.dispose();
    });
  }
}
