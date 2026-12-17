// The six Astra bots as seat chassis (#8197). What a screenshot can't prove:
//
//  * the mapping table in ./index.ts agrees with each module's own meta.parts
//    and with the rig's ANIM_PARTS (the job robotAnim.parity.test.ts did for
//    the retired Blender chassis);
//  * regrouping and the 180-degree turn leave every pivot at its true axle or
//    hip, and the wheels roll FORWARD when the bot drives forward;
//  * every bot faces -Z, stands on the deck, fits its tile, and starts its
//    headlight wedge clear of its nose even with the head turned.
//
// `three` is plain maths in node, so the bots are built for real here.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HEAD_SWEEP } from '../robotAnim';
import { ANIM_PARTS, headlightNose, loadChassis, mergeByMaterial, RobotRig, SEAT_COLORS, SEATS } from '../robots';
import { ASTRA_SEATS, buildAstra, placeAstra } from '.';

const FRAME = 1 / 60;
const seats = Array.from({ length: SEATS }, (_, seat) => seat);
const label = (seat: number) => `seat ${seat} (${ASTRA_SEATS[seat].bot.meta.id})`;

function merged(seat: number): THREE.Group {
  return mergeByMaterial(buildAstra(seat, SEAT_COLORS[seat]));
}

function worldPos(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

describe('the mapping table', () => {
  it('has a bot for every seat', () => {
    expect(ASTRA_SEATS.length).toBe(SEATS);
  });

  it.each(seats)('%i: every joint the module names is moved or deliberately still, and no other', (seat) => {
    const spec = ASTRA_SEATS[seat];
    const mapped = Object.values(spec.parts).flat();
    expect([...mapped, ...spec.still].sort(), label(seat)).toEqual([...spec.bot.meta.parts].sort());
  });

  it.each(seats)('%i: every rig part it produces is one the rig animates', (seat) => {
    for (const name of Object.keys(ASTRA_SEATS[seat].parts)) {
      expect(ANIM_PARTS as readonly string[], label(seat)).toContain(name);
    }
  });

  it.each(seats)('%i: the rig finds exactly the mapped parts', (seat) => {
    const rig = new RobotRig(merged(seat), seat);
    expect(rig.animParts().map((p) => p.name).sort(), label(seat)).toEqual(
      Object.keys(ASTRA_SEATS[seat].parts).sort(),
    );
    for (const p of rig.animParts()) expect(p.meshes, `${label(seat)} ${p.name}`).toBeGreaterThan(0);
  });

  it('loadChassis builds all six', async () => {
    const chassis = await loadChassis();
    expect(chassis).toHaveLength(SEATS);
    for (const c of chassis) expect(c).not.toBeNull();
  });
});

describe('pivots stay where the designer put them', () => {
  it.each(seats)('%i: each moving part pivots at its source joint', (seat) => {
    const spec = ASTRA_SEATS[seat];
    const { model: source } = placeAstra(seat, SEAT_COLORS[seat]);
    const built = buildAstra(seat, SEAT_COLORS[seat]);
    const parts = mergeByMaterial(built);
    for (const [anim, joints] of Object.entries(spec.parts)) {
      if (joints.length === 1) {
        // The merged part group sits at the joint's pivot: axle, hip or neck.
        const want = worldPos(source.getObjectByName(joints[0])!);
        const got = parts.getObjectByName(anim)!.position;
        expect(got.distanceTo(want), `${label(seat)} ${anim}`).toBeLessThan(1e-6);
      } else {
        // A gathered tripod moves as one; every member joint kept its place.
        for (const joint of joints) {
          const want = worldPos(source.getObjectByName(joint)!);
          const got = worldPos(built.getObjectByName(joint)!);
          expect(got.distanceTo(want), `${label(seat)} ${joint}`).toBeLessThan(1e-6);
        }
      }
    }
  });
});

describe('how each bot stands', () => {
  it.each(seats)('%i: faces -Z (its lamps are in front)', (seat) => {
    const box = new THREE.Box3();
    merged(seat).traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material).name === 'eye') box.expandByObject(mesh);
    });
    expect(box.isEmpty(), label(seat)).toBe(false);
    expect(box.getCenter(new THREE.Vector3()).z, label(seat)).toBeLessThan(0);
  });

  it.each(seats)('%i: stands on the deck and fits inside its tile', (seat) => {
    const box = new THREE.Box3().setFromObject(merged(seat));
    expect(box.min.y, label(seat)).toBeCloseTo(0, 6);
    for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) {
      expect(Math.abs(v), label(seat)).toBeLessThanOrEqual(0.45);
    }
    expect(box.max.y, label(seat)).toBeLessThan(0.9);
  });

  it.each(seats)('%i: the headlight wedge starts clear of the nose, head turned either way', (seat) => {
    const chassis = merged(seat);
    // The wedge's near edge is `headlightNose` ahead of centre, toward -Z.
    const nearEdge = -headlightNose(chassis);
    const head = chassis.getObjectByName('anim_head')!;
    for (const yaw of [-HEAD_SWEEP, 0, HEAD_SWEEP]) {
      head.rotation.y = yaw;
      chassis.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(chassis);
      expect(box.min.z, `${label(seat)} yaw ${yaw}`).toBeGreaterThan(nearEdge);
    }
  });
});

describe('motion', () => {
  /** Place facing north, then drive one tile forward (north is -Z). */
  function driveForward(seat: number) {
    const rig = new RobotRig(merged(seat), seat);
    rig.setTarget({ x: 2, y: 3 }, 'N');
    rig.snap();
    rig.setTarget({ x: 2, y: 2 }, 'N');
    return rig;
  }

  it.each(seats.filter((s) => Object.keys(ASTRA_SEATS[s].parts).some((n) => n.startsWith('anim_wheel'))))(
    '%i: wheels roll forward when the bot drives forward',
    (seat) => {
      const rig = driveForward(seat);
      // One millisecond: ~0.01 tiles, so even the smallest tyre turns well
      // under a quarter turn and the direction can't alias.
      rig.step(0.001);
      const wheels = Object.keys(ASTRA_SEATS[seat].parts).filter((n) => n.startsWith('anim_wheel'));
      for (const name of wheels) {
        const wheel = rig.object.getObjectByName(name)!;
        // The top of a rolling tyre moves the way the bot is going: -Z.
        expect(Math.abs(wheel.rotation.x), `${label(seat)} ${name}`).toBeLessThan(Math.PI / 2);
        const top = new THREE.Vector3(0, 1, 0).applyEuler(wheel.rotation);
        expect(top.z, `${label(seat)} ${name}`).toBeLessThan(0);
      }
    },
  );

  it.each(seats)('%i: nothing reaches into the headlight wedge while driving', (seat) => {
    const rig = driveForward(seat);
    const local = new THREE.Box3();
    for (let i = 0; i < 60; i++) {
      rig.step(FRAME);
      local.setFromObject(rig.object, true); // per vertex: a spun wheel's loose box would lie
      // Into the rig's own frame: it faces north, so only z needs the offset.
      const front = local.min.z - rig.object.position.z;
      expect(front, `${label(seat)} frame ${i}`).toBeGreaterThan(-rig.headlightStart);
    }
  });

  it('a bigger wheel turns less for the same distance (each wheel has its own radius)', () => {
    const rig = driveForward(5); // Zephyr: small front slicks, big rears
    for (let i = 0; i < 6; i++) rig.step(FRAME);
    const front = Math.abs(rig.object.getObjectByName('anim_wheel_0')!.rotation.x);
    const rear = Math.abs(rig.object.getObjectByName('anim_wheel_2')!.rotation.x);
    expect(front).toBeGreaterThan(rear * 1.15);
  });

  it.each([2, 3])('%i: the legs stride while moving and settle back at rest', (seat) => {
    const rig = driveForward(seat);
    const leg = rig.object.getObjectByName('anim_tripod_a')!;
    const rest = leg.position.clone();
    let swing = 0;
    for (let i = 0; i < 40; i++) {
      rig.step(FRAME);
      swing = Math.max(swing, leg.position.distanceTo(rest));
    }
    expect(swing, label(seat)).toBeGreaterThan(0.005);
    for (let i = 0; i < 600 && rig.step(FRAME); i++);
    expect(leg.position.distanceTo(rest), label(seat)).toBeLessThan(1e-3);
  });

  it('the pogo bounds on the body, never lifts the height probe, and lands when it stops', () => {
    const rig = driveForward(4);
    const body = rig.object.children.find((o) => !(o as THREE.Mesh).isMesh)!;
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      rig.step(FRAME);
      peak = Math.max(peak, body.position.y);
      expect(rig.cell().height).toBe(0);
    }
    expect(peak).toBeGreaterThan(0.01);
    for (let i = 0; i < 600 && rig.step(FRAME); i++);
    expect(body.position.y).toBeCloseTo(0, 6);
  });
});
