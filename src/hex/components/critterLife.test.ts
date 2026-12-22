// The racers as shipped: each .glb keeps the promises racerModels.ts and
// critterLife.ts rely on, and the life never argues with the rig that carries it.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { RACER_IDS, type RacerId } from '../engine';
import { racerModelUrl } from './hexBoardShared';
import { RacerRig, racerTemplate } from './racerModels';

const file = (id: RacerId) => readFileSync(path.join(__dirname, '../../../public', racerModelUrl(id)));

async function parse(id: RacerId): Promise<THREE.Object3D> {
  const b = file(id);
  const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  return (await new GLTFLoader().parseAsync(bytes, '')).scene;
}

const triangles = (o: THREE.Object3D, name: string) => {
  let n = 0;
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.Material).name === name) n += m.geometry.index!.count / 3;
  });
  return n;
};

const BONES = [
  'root', 'spine', 'chest', 'hips', 'head', 'ear_l', 'ear_r', 'lid_l', 'lid_r', 'tail1', 'scarf1', 'scarf2', 'lantern',
  'tripod_a', 'tripod_b',
  ...['fl', 'fr', 'bl', 'br'].flatMap((l) => [`leg_${l}`, `shin_${l}`, `paw_${l}`]),
];

/** Every bone's turn and place, flattened. */
function stance(rig: RacerRig): number[] {
  const out: number[] = [];
  rig.object.traverse((o) => {
    if (o.name.startsWith('anim_')) out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
  });
  return out;
}

/** World position of a named bone. */
const at = (rig: RacerRig, name: string) => {
  rig.object.updateMatrixWorld(true);
  return rig.object.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
};

const rigOf = async (id: RacerId, seat = 1) => new RacerRig(racerTemplate(await parse(id)), { seat });

describe.each(RACER_IDS)('%s', (id) => {
  it('has its coats, its scarf and every bone, within budget', async () => {
    const scene = await parse(id);
    // Moles have no ears to speak of, hedgehogs no tail.
    const without = { mole: ['ear_l', 'ear_r'], hedgehog: ['tail1'] }[id as string] ?? [];
    for (const b of BONES.filter((n) => !without.includes(n))) expect(scene.getObjectByName(`anim_${b}`), b).toBeTruthy();
    // Counted three times a frame on a TV (picture, shadow, contact shade).
    expect(triangles(scene, 'coat')).toBeLessThanOrEqual(3800);
    expect(triangles(scene, 'lite')).toBeLessThanOrEqual(1500);
    // The numbers RobotRig and the run read off the file itself.
    for (const leg of ['anim_tripod_a', 'anim_tripod_b']) {
      expect(scene.getObjectByName(leg)!.userData).toMatchObject({ gait_stride: expect.any(Number), gait_lift: expect.any(Number) });
    }
    const run = scene.getObjectByName('racer')!.userData;
    expect(1 / run.cycle, 'whole strides to a hex').toBeCloseTo(Math.round(1 / run.cycle), 2);
    expect(triangles(scene, 'scarf')).toBeGreaterThan(200);
    expect(triangles(scene, 'scarf')).toBeLessThanOrEqual(760);
    expect(file(id).byteLength).toBeLessThan(250 * 1024);
    // One zero normal is one NaN pixel, and the bloom spreads it over the whole screen.
    scene.traverse((o) => {
      const n = (o as THREE.Mesh).geometry?.getAttribute('normal');
      for (let i = 0; n && i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeGreaterThan(0.5);
    });
  });

  it('stands on the ground, faces north and fits its hex', async () => {
    const rig = await rigOf(id);
    rig.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.object.children[0], true);
    expect(Math.abs(box.min.y)).toBeLessThan(0.05);
    // The nose may lean out over the edge (0.5 away), never as far as the next hex's marking.
    expect(at(rig, 'anim_head').z).toBeLessThan(0);
    expect(box.min.z).toBeGreaterThan(-0.74);
    expect(box.max.x - box.min.x).toBeLessThan(0.95);
  });
});

describe('critter life', () => {
  const settle = (rig: RacerRig, seconds: number, dt = 1 / 60) => {
    let moving = true;
    for (let t = 0; t < seconds; t += dt) moving = rig.step(dt);
    return moving;
  };

  it('never moves the rig, and catches it up exactly', async () => {
    const rig = await rigOf('fox');
    rig.setWorldTarget(0, 0, 0);
    rig.snap();
    settle(rig, 0.2);
    rig.setWorldTarget(0, -1, 0);
    const [body] = rig.object.children;
    let trailed = 0;
    for (let i = 0; i < 15; i++) {
      rig.step(1 / 60);
      trailed = Math.max(trailed, body.position.z);
    }
    // It hangs back as it gathers itself, never as far as a hex.
    expect(trailed).toBeGreaterThan(0.05);
    expect(trailed).toBeLessThan(0.6);
    expect(settle(rig, 3)).toBe(false);
    expect(rig.object.position.toArray()).toEqual([0, 0, -1]);
    expect(rig.object.rotation.y).toBe(0);
    expect(body.position.x).toBeCloseTo(0, 6);
    expect(body.position.z).toBeCloseTo(0, 6);
    expect(body.position.y).toBe(0);
  });

  it('keeps its paws on the ground while it breathes', async () => {
    const rig = await rigOf('hare');
    const before = ['fl', 'fr', 'bl', 'br'].map((l) => at(rig, `anim_paw_${l}`));
    settle(rig, 2);
    ['fl', 'fr', 'bl', 'br'].forEach((l, i) => {
      expect(at(rig, `anim_paw_${l}`).distanceTo(before[i])).toBeLessThan(0.03);
    });
  });

  it('is a statue under reduced motion, whatever happens to it', async () => {
    const rig = await rigOf('badger');
    const rest = stance(rig);
    settle(rig, 1);
    expect(stance(rig)).not.toEqual(rest);
    rig.setStill(true);
    rig.life.react('cheer');
    expect(settle(rig, 1)).toBe(false);
    stance(rig).forEach((v, i) => expect(v).toBeCloseTo(rest[i], 6));
  });

  it('plays every mood and comes back down', async () => {
    const rig = await rigOf('squirrel');
    for (const mood of ['hit', 'startle', 'claim', 'cheer', 'land', 'carried'] as const) {
      rig.life.react(mood);
      expect(rig.step(1 / 60)).toBe(true);
      expect(settle(rig, 8)).toBe(false);
      expect(rig.object.children[0].position.y, mood).toBe(0);
      expect(stance(rig).every(Number.isFinite), mood).toBe(true);
    }
  });

  it('cheers for at least four seconds', async () => {
    const rig = await rigOf('mole');
    rig.life.react('cheer');
    expect(settle(rig, 4)).toBe(true);
  });

  it('drops its fur while see-through, and for good once shaved', async () => {
    const rig = new RacerRig(racerTemplate(await parse('fox')), { seat: 1, fur: true });
    const fur = () => rig.object.getObjectByName('fur')?.visible ?? false;
    expect(fur()).toBe(true);
    rig.setVirtual(true);
    expect(fur()).toBe(false);
    rig.setVirtual(false);
    expect(fur()).toBe(true);
    rig.critter.shave();
    rig.setVirtual(false);
    expect(fur()).toBe(false);
  });

  it('does the same thing twice', async () => {
    const [a, b] = [await rigOf('stoat', 3), await rigOf('stoat', 3)];
    settle(a, 7);
    settle(b, 7);
    expect(stance(a)).toEqual(stance(b));
  });
});
