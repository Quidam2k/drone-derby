// The promise that matters: whatever a hit leaves behind goes quiet, so the
// on-demand render loop can sleep, and the pieces really are the robot's own.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Burns, WRECK_SECONDS, Wreckage } from './aftermath';
import { buildAstra } from './astra';
import { Beacon } from './beacon';

const run = (thing: { step(dt: number): boolean }, seconds: number) => {
  let live = true;
  for (let t = 0; t < seconds; t += 1 / 30) live = thing.step(1 / 30);
  return live;
};

describe('what a hit leaves behind (#8435)', () => {
  it.each([0, 1, 2, 3, 4, 5])('breaks bot %i into its own parts, which land on the deck and then go', (seat) => {
    const w = new Wreckage();
    const at = new THREE.Vector3(4.5, 0, 6.5);
    w.scatter(buildAstra(seat, 0xff0000), new THREE.Matrix4().setPosition(at));
    expect(w.group.children.length).toBeGreaterThan(6);
    for (const p of w.group.children) expect(p.position.distanceTo(at)).toBeLessThan(1);
    expect(run(w, 2.5)).toBe(true);
    for (const p of w.group.children) {
      expect(p.position.y).toBeGreaterThan(0);
      expect(p.position.y).toBeLessThan(0.6);
      expect(p.position.distanceTo(at)).toBeLessThan(4);
    }
    expect(run(w, WRECK_SECONDS)).toBe(false);
    expect(w.group.children).toHaveLength(0);
  });

  it('loses pieces down a hole instead of leaving them hanging over it', () => {
    const w = new Wreckage(() => false);
    w.scatter(buildAstra(0, 0xff0000), new THREE.Matrix4());
    expect(run(w, 3)).toBe(false);
  });

  it('cools a burn but leaves it on the deck', () => {
    const b = new Burns();
    b.add(new THREE.Vector3(1, 0, 1), 1);
    expect(b.step(0.1)).toBe(true);
    expect(run(b, 4)).toBe(false);
    expect(b.mesh.visible).toBe(true);
    b.clear();
    expect(b.mesh.visible).toBe(false);
  });

  it('puts a flag’s light out by itself, and lets the winner’s stand still', () => {
    const flag = new Beacon();
    flag.on(new THREE.Vector3(), 0xffffff, 1.5);
    expect(run(flag, 2)).toBe(false);
    expect(flag.mesh.visible).toBe(false);
    const win = new Beacon();
    win.on(new THREE.Vector3(), 0xffffff, Infinity);
    expect(run(win, 2)).toBe(false);
    expect(win.mesh.visible).toBe(true);
  });
});
