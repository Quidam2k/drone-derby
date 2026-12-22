import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { EngineEvent } from '../../engine';
import type { RobotVisual } from '../replay/visualState';
import { Heft, overPit, shovedAlong, tipSink } from './heft';

const DT = 1 / 60;

/** A robot the rig eases one tile east, as RobotRig does, from a standstill. */
function drive(seconds: number, setup: (h: Heft) => void = () => {}) {
  const object = new THREE.Group();
  const body = new THREE.Group();
  object.add(body);
  const heft = new Heft(object, body);
  let eased = 0;
  const seen: { x: number; lean: number; moving: boolean }[] = [];
  heft.step(DT, false, false);
  setup(heft);
  for (let t = 0; t < seconds; t += DT) {
    eased += (1 - eased) * (1 - Math.exp(-DT / 0.1));
    if (1 - eased < 1e-3) eased = 1;
    object.position.set(eased, 0, 0);
    object.rotation.set(0, 0, 0);
    const moving = heft.step(DT, false, false);
    // Facing north, a lean to the east is a turn about -Z.
    seen.push({ x: object.position.x, lean: -body.parent!.rotation.z, moving });
  }
  return { seen, object, pivot: body.parent! };
}

describe('the weight of a classic robot (#8435)', () => {
  it('leans back as it sets off, forward as it stops, and is on its square in time', () => {
    const { seen } = drive(0.7);
    const back = seen.findIndex((s) => s.lean < -0.05);
    const forward = seen.findIndex((s) => s.lean > 0.05);
    expect(back).toBeGreaterThanOrEqual(0);
    expect(forward).toBeGreaterThan(back);
    // Never so far past that it stands in the next square.
    expect(Math.max(...seen.map((s) => s.x))).toBeLessThan(1.1);
    // Before the next event (420 ms).
    expect(Math.abs(seen[25].x - 1)).toBeLessThan(0.06);
  });

  it('comes to rest exactly, so the picture can stop drawing', () => {
    const { seen, object, pivot } = drive(3, (h) => h.jolt({ x: 0, z: 1 }));
    expect(seen.at(-1)!.moving).toBe(false);
    expect(object.position.toArray()).toEqual([1, 0, 0]);
    expect(pivot.rotation.x).toBeCloseTo(0, 10);
    expect(pivot.scale.y).toBe(1);
  });

  it('is put, not driven, when the rig jumps, and holds still under reduced motion', () => {
    const object = new THREE.Group();
    const body = new THREE.Group();
    object.add(body);
    const heft = new Heft(object, body);
    heft.step(DT, false, false);
    object.position.x = 6;
    expect(heft.step(DT, false, false)).toBe(false);
    expect(object.position.x).toBe(6);
    heft.jolt({ x: 1, z: 0 });
    expect(heft.step(DT, false, true)).toBe(false);
    expect(body.parent!.rotation.z).toBeCloseTo(0, 10);
  });

  it('tips over a pit and waits there, and stands up again when the replay is wound back', () => {
    const { seen, object } = drive(2.5, (h) => h.tip(true));
    expect(object.position.y).toBe(-tipSink(9));
    expect(tipSink(0.1)).toBe(0);
    expect(seen.at(-1)!.moving).toBe(false);
  });

  it('knows who stands on nothing: only a robot already over the pit the log drops it down', () => {
    const at = { x: 3, y: 3 };
    const robots = [
      { player: 'A', pos: at, visible: true },
      { player: 'B', pos: { x: 3, y: 4 }, visible: true },
    ] as RobotVisual[];
    const events = [
      { type: 'robot-moved', player: 'A', from: { x: 3, y: 2 }, to: at },
      { type: 'robot-moved', player: 'B', from: { x: 3, y: 5 }, to: { x: 3, y: 4 } },
      { type: 'robot-fell', player: 'A', at, cause: 'pit' },
      { type: 'register-started', register: 2 },
      { type: 'robot-fell', player: 'B', at: { x: 3, y: 4 }, cause: 'pit' },
    ] as unknown as EngineEvent[];
    expect([...overPit(robots, events, 1)]).toEqual(['A']);
    expect(overPit([{ ...robots[0], pos: { x: 3, y: 2 } }], events, 0).size).toBe(0);
    expect(overPit(robots, undefined, 0).size).toBe(0);
  });

  it('moves a whole shove at once, and nobody who only happens to move next', () => {
    const cell = (x: number) => ({ x, y: 0 });
    const step = (player: string, x: number, pushed: boolean) => ({ type: 'robot-moved', player, from: cell(x), to: cell(x + 1), pushed });
    const events = [step('C', 3, true), step('B', 2, true), step('A', 1, false), step('D', 0, false)] as unknown as EngineEvent[];
    expect([...shovedAlong(events, 1)]).toEqual([['B', cell(3)], ['A', cell(2)]]);
    // The later steps have only what is still to come.
    expect([...shovedAlong(events, 2)]).toEqual([['A', cell(2)]]);
    expect(shovedAlong(events, 3).size).toBe(0);
    expect(shovedAlong(events, 0).size).toBe(0);
    expect(shovedAlong(undefined, 1).size).toBe(0);
  });
});
