// Glow-up 2 R2 (#7970): the robots' idle life — head look-around, blink,
// breathing bob. The promises a screenshot cannot check: it stays inside its
// sweep, it never holds the render loop open by itself, it fades out and
// settles when switched off, and reduced motion / power-down park it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { blinkLevel, HEAD_SWEEP, idleBob, idleHeadYaw } from './robotAnim';
import { RobotRig } from './robots';

const FRAME = 1 / 60;

function chassis(opts: { thrust?: boolean } = {}): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.6), new THREE.MeshStandardMaterial({ name: 'body' })));
  const head = new THREE.Group();
  head.name = 'anim_head';
  head.position.set(0, 0.8, 0.1);
  const eye = new THREE.MeshStandardMaterial({ name: 'eye', emissive: 0x8eeaff, emissiveIntensity: 6 });
  head.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), eye));
  g.add(head);
  if (opts.thrust) {
    const thrust = new THREE.MeshStandardMaterial({ name: 'thrust', emissive: 0xff7a3d, emissiveIntensity: 7 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), thrust));
  }
  return g;
}

function eyeOf(rig: RobotRig): THREE.MeshStandardMaterial {
  const head = rig.object.getObjectByName('anim_head')!;
  return (head.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
}

function placed(rig: RobotRig): RobotRig {
  rig.setTarget({ x: 2, y: 2 }, 'N');
  rig.snap();
  return rig;
}

describe('idle maths', () => {
  it('the head never sweeps past HEAD_SWEEP', () => {
    for (let t = 0; t < 120; t += 0.05) {
      for (const seed of [0, 1.37, 6.85]) expect(Math.abs(idleHeadYaw(t, seed))).toBeLessThanOrEqual(HEAD_SWEEP);
    }
  });

  it('the hovercraft floats but never sinks into the deck; a grounded chassis barely breathes', () => {
    for (let t = 0; t < 20; t += 0.03) {
      expect(idleBob(t, 2.74, true)).toBeGreaterThanOrEqual(0);
      expect(Math.abs(idleBob(t, 2.74, false))).toBeLessThanOrEqual(0.006);
    }
  });

  it('blinks briefly: open most of the time, dipping below 0.2 at the bottom', () => {
    let open = 0;
    let min = 1;
    const n = 3700;
    for (let i = 0; i < n; i++) {
      const v = blinkLevel(i / 1000, 0);
      if (v === 1) open++;
      min = Math.min(min, v);
    }
    expect(open / n).toBeGreaterThan(0.9);
    expect(min).toBeLessThan(0.2);
  });

  it('non-finite clocks are harmless', () => {
    expect(idleHeadYaw(NaN, 0)).toBe(0);
    expect(idleBob(Infinity, 0, true)).toBe(0);
    expect(blinkLevel(NaN, 0)).toBe(1);
  });
});

describe('RobotRig idle life', () => {
  it('is off by default: a placed robot is a statue and settles at once', () => {
    const rig = placed(new RobotRig(chassis(), 0));
    expect(rig.step(FRAME)).toBe(false);
    expect(rig.object.getObjectByName('anim_head')!.rotation.y).toBe(0);
  });

  it('on: the head looks round and the eyes blink, without reporting motion', () => {
    const rig = placed(new RobotRig(chassis(), 1));
    rig.setIdle(true);
    let maxYaw = 0;
    let minEye = Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      expect(rig.step(FRAME)).toBe(false); // the scene keeps the loop awake, not the idle
      maxYaw = Math.max(maxYaw, Math.abs(rig.object.getObjectByName('anim_head')!.rotation.y));
      minEye = Math.min(minEye, eyeOf(rig).emissiveIntensity);
    }
    expect(maxYaw).toBeGreaterThan(0.1);
    expect(maxYaw).toBeLessThanOrEqual(HEAD_SWEEP);
    expect(minEye).toBeLessThan(6 * 0.3);
  });

  it('off again: fades out, reports motion while it does, then settles at rest', () => {
    const rig = placed(new RobotRig(chassis(), 2));
    rig.setIdle(true);
    for (let i = 0; i < 120; i++) rig.step(FRAME);
    rig.setIdle(false);
    let frames = 0;
    while (rig.step(FRAME) && frames < 600) frames++;
    expect(frames).toBeLessThan(240);
    expect(Math.abs(rig.object.getObjectByName('anim_head')!.rotation.y)).toBeLessThan(0.01);
  });

  it('reduced motion parks the head and restores the eyes', () => {
    const rig = placed(new RobotRig(chassis(), 3));
    rig.setIdle(true);
    for (let i = 0; i < 90; i++) rig.step(FRAME);
    rig.setStill(true);
    expect(rig.object.getObjectByName('anim_head')!.rotation.y).toBe(0);
    expect(eyeOf(rig).emissiveIntensity).toBe(6);
    for (let i = 0; i < 30; i++) rig.step(FRAME);
    expect(rig.object.getObjectByName('anim_head')!.rotation.y).toBe(0);
  });

  it('a powered-down robot does not idle', () => {
    const rig = placed(new RobotRig(chassis(), 4));
    rig.setPoweredDown(true);
    rig.setIdle(true);
    for (let i = 0; i < 120; i++) rig.step(FRAME);
    expect(rig.object.getObjectByName('anim_head')!.rotation.y).toBe(0);
    expect(eyeOf(rig).emissiveIntensity).toBe(0);
  });

  it('the hovercraft floats at idle and comes back down when idle stops', () => {
    const rig = placed(new RobotRig(chassis({ thrust: true }), 2));
    rig.setIdle(true);
    let maxY = 0;
    for (let i = 0; i < 240; i++) {
      rig.step(FRAME);
      maxY = Math.max(maxY, rig.object.children[0].position.y);
      expect(rig.object.children[0].position.y).toBeGreaterThanOrEqual(-1e-9);
    }
    expect(maxY).toBeGreaterThan(0.01);
    expect(rig.cell().height).toBe(0); // the wrapper, which Playwright checks, stays on the deck
    rig.setIdle(false);
    for (let i = 0; i < 300; i++) rig.step(FRAME);
    expect(rig.object.children[0].position.y).toBeLessThan(0.002);
  });
});
