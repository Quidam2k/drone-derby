// The six seat robots (#8197): the Astra racing bots (#7809), built at runtime
// from their three.js modules and dressed as the chassis ../robots.ts rigs.
//
// The modules are kept exactly as designed apart from two switches (base:
// false, and a lamp material named 'eye'). Everything the game needs on top of
// that happens HERE, in one table, so a bot's mapping is one place to read:
//
//  * turned to face -Z (the rig's forward) and scaled to the family's one size;
//  * stood on the deck (lowest point at y = 0);
//  * its moving joints renamed to the rig's `anim_*` names, or several joints
//    gathered under one `anim_*` group (a tripod of legs) with their world pose
//    kept, so every pivot stays at its true hip or axle;
//  * the motion numbers the rig reads as extras: a wheel's radius, a gait's
//    stride/lift/hop — the same extras the woodland racers' .glb carry.
//
// ../robots.ts then merges it by material exactly as it did the Blender .glb,
// so the rig, idle life, falls, power-down and headlight are unchanged.

import {
  Box3,
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { ANIM_PARTS } from '../robots';
import type { AstraModule, AstraThree } from './types';
import * as grudge from './grudge.js';
import * as rollo from './rollo.js';
import * as slip from './slip.js';
import * as sprig from './sprig.js';
import * as tack from './tack.js';
import * as zephyr from './zephyr.js';

type AnimName = (typeof ANIM_PARTS)[number];

/** What the modules get instead of `import * as THREE` (see AstraThree). */
const KIT: AstraThree = {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
};

/**
 * Model units to board tiles, one number for the whole family so the bots stay
 * in proportion to each other. 0.88 reads about as big as the old chassis did and still
 * keeps the widest (Tack's legs) and longest (Zephyr) inside their tile.
 */
export const ASTRA_SCALE = 0.88;

export interface AstraSeat {
  bot: AstraModule;
  /** Which way the module draws its nose. Five face +Z; Zephyr faces -Z. */
  facesPlusZ: boolean;
  /** Rig part -> the module joints that move as it. */
  parts: Partial<Record<AnimName, readonly string[]>>;
  /** Wheel radius per wheel part, in MODEL units (scaled here). */
  wheelRadius?: Partial<Record<AnimName, number>>;
  /** Gait extras in WORLD tiles, on the chassis root (the rig reads them there). */
  gait?: { gait_stride?: number; gait_lift?: number; gait_hop?: number };
  /** meta.parts joints deliberately left static (or riding on a moving parent). */
  still: readonly string[];
}

/** Seat order follows the seat colours: red, yellow, green, purple, silver, blue. */
export const ASTRA_SEATS: readonly AstraSeat[] = [
  {
    // A unicycle: the one big tyre rolls, the helmet looks round.
    bot: rollo,
    facesPlusZ: true,
    parts: { anim_wheel_0: ['wheel'], anim_head: ['head'] },
    // The rolling radius: the tread lugs stand 0.01 proud of the 0.329 tyre.
    wheelRadius: { anim_wheel_0: 0.339 },
    still: [],
  },
  {
    // Two axles roll inside static track pods; the plow stays put.
    bot: grudge,
    facesPlusZ: true,
    parts: { anim_wheel_0: ['axle_front'], anim_wheel_1: ['axle_rear'], anim_head: ['head'] },
    wheelRadius: { anim_wheel_0: 0.11, anim_wheel_1: 0.11 },
    still: ['plow'],
  },
  {
    // The classic alternating tripod: LF+RM+LR, then RF+LM+RR.
    bot: tack,
    facesPlusZ: true,
    parts: {
      anim_tripod_a: ['leg_LF', 'leg_RM', 'leg_LR'],
      anim_tripod_b: ['leg_RF', 'leg_LM', 'leg_RR'],
      anim_head: ['head'],
    },
    still: ['antenna_L', 'antenna_R'],
  },
  {
    // A skater: each leg strokes with the opposite arm, long and low.
    bot: slip,
    facesPlusZ: true,
    parts: {
      anim_tripod_a: ['leg_L', 'arm_R'],
      anim_tripod_b: ['leg_R', 'arm_L'],
      anim_head: ['head'],
    },
    gait: { gait_stride: 0.12, gait_lift: 0.015 },
    still: ['ski_L', 'ski_R', 'scarf'],
  },
  {
    // A pogo: the whole bot bounds once per step; the face looks round.
    bot: sprig,
    facesPlusZ: true,
    parts: { anim_head: ['head'] },
    gait: { gait_stride: 0.25, gait_hop: 0.09 },
    still: ['foot', 'spring', 'crown'],
  },
  {
    // Four racing slicks, smaller at the front.
    bot: zephyr,
    facesPlusZ: false,
    parts: {
      anim_wheel_0: ['wheel_FL'],
      anim_wheel_1: ['wheel_FR'],
      anim_wheel_2: ['wheel_RL'],
      anim_wheel_3: ['wheel_RR'],
      anim_head: ['head'],
    },
    wheelRadius: { anim_wheel_0: 0.118, anim_wheel_1: 0.118, anim_wheel_2: 0.146, anim_wheel_3: 0.146 },
    still: [], // its 'headlight' joint isn't in meta.parts and stays static
  },
];

/**
 * The bot as built, turned, scaled and stood on the deck, before any joint is
 * renamed or regrouped. Exported so the tests can compare pivots against it.
 */
export function placeAstra(seat: number, color: number): { chassis: Group; model: Group } {
  const spec = ASTRA_SEATS[seat % ASTRA_SEATS.length];
  const model = spec.bot.build(KIT, { color, base: false });
  model.rotation.y = spec.facesPlusZ ? Math.PI : 0;
  model.scale.setScalar(ASTRA_SCALE);
  const chassis = new Group();
  chassis.name = `astra-${spec.bot.meta.id}`;
  chassis.add(model);
  chassis.updateMatrixWorld(true);
  model.position.y = -new Box3().setFromObject(model).min.y;
  chassis.updateMatrixWorld(true);
  return { chassis, model };
}

/** Seat `seat`'s bot in the rig's frame, with its `anim_*` parts named. */
export function buildAstra(seat: number, color: number): Group {
  const spec = ASTRA_SEATS[seat % ASTRA_SEATS.length];
  const { chassis, model } = placeAstra(seat, color);

  for (const [anim, joints] of Object.entries(spec.parts) as [AnimName, readonly string[]][]) {
    const nodes = joints.map((name) => {
      const node = model.getObjectByName(name);
      if (!node) throw new Error(`astra ${spec.bot.meta.id}: no joint '${name}'`);
      return node;
    });
    let part: Object3D;
    if (nodes.length === 1) {
      // One joint: it already sits at its pivot, so it just takes the rig's name.
      part = nodes[0];
      part.name = anim;
    } else {
      // Several joints moving as one: gather them under a group at the chassis
      // origin. attach() keeps each joint's world pose, so nothing moves.
      part = new Group();
      part.name = anim;
      chassis.add(part);
      for (const node of nodes) part.attach(node);
    }
    const r = spec.wheelRadius?.[anim];
    if (r !== undefined) part.userData.wheel_radius = r * ASTRA_SCALE;
  }
  if (spec.gait) chassis.userData = { ...spec.gait };
  chassis.updateMatrixWorld(true);
  return chassis;
}
