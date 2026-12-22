import { describe, expect, it } from 'vitest';
import { HEX_BOARDS } from '../engine';
import { simulateRace } from '../engine/__tests__/courseSim';
import {
  NO_FLOURISH,
  OPENING_SECONDS,
  frameFor,
  holds,
  opening,
  planFrame,
  registerPoints,
  spring,
  type Frame,
  type Lens,
} from './hexCamera';
import { hexToWorld } from './hexLayout';
import { parseKey } from '../engine';
import { initialVisual, visualAt } from './hexVisualState';

const LENSES: Lens[] = [
  { yaw: 0, tilt: 42, fov: 20, aspect: 1.65 },
  { yaw: 0, tilt: 42, fov: 20, aspect: 0.8 },
  { yaw: 50, tilt: 30, fov: 20, aspect: 1.2 },
];

describe('the play camera (#8436)', () => {
  it.each(LENSES)('frames every point it is given, from any angle %#', (lens) => {
    const points = [{ x: 0, z: 0 }, { x: 6, z: 1 }, { x: 2, z: 7 }];
    expect(holds(points, frameFor(points, lens)!, lens)).toBe(true);
  });

  it('comes closer for a tight bunch than for a spread one, but not past its limit', () => {
    const lens = LENSES[0];
    const near = frameFor([{ x: 1, z: 1 }], lens)!.distance;
    const far = frameFor([{ x: 0, z: 0 }, { x: 9, z: 9 }], lens)!.distance;
    expect(near).toBeCloseTo(13.5);
    expect(far).toBeGreaterThan(near * 1.5);
  });

  it('holds every racer in frame through whole races, and moves at most once a register', () => {
    const lens = LENSES[0];
    for (const board of HEX_BOARDS) {
      const whole = frameFor(Object.keys(board.cells).map((k) => hexToWorld(parseKey(k))), lens)!;
      for (const { prevState, events } of simulateRace(board, 6, 0).turns.slice(0, 5)) {
        const initial = initialVisual(prevState);
        let now: Frame = whole;
        let moves = 0;
        for (let cursor = 0; cursor <= events.length; cursor++) {
          const on = visualAt(initial, events, cursor).racers.filter((r) => r.visible).map((r) => r.pos);
          const next = planFrame(registerPoints(board, on, events, cursor), now, whole, lens);
          if (next.x !== now.x || next.z !== now.z || next.distance !== now.distance) moves++;
          now = next;
          expect(holds(on.map(hexToWorld), now, lens)).toBe(true);
        }
        expect(moves).toBeLessThanOrEqual(6);
      }
    }
  });

  it('eases without overshooting, and stops', () => {
    let s = { value: 0, speed: 0 };
    for (let i = 0; i < 300; i++) {
      s = spring(s.value, s.speed, 1, 3.2, 1 / 30);
      expect(s.value).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(s.value).toBeCloseTo(1, 5);
  });

  it('leaves nothing behind when the opening ends', () => {
    expect(opening(OPENING_SECONDS, 42)).toBe(NO_FLOURISH);
    const last = opening(OPENING_SECONDS - 1e-3, 42);
    expect(last.yaw).toBeCloseTo(0, 5);
    expect(last.reach).toBeCloseTo(1, 5);
  });
});
