import { describe, expect, it } from 'vitest';
import { HEX_BOARDS } from '../engine';
import { simulateRace } from '../engine/__tests__/courseSim';
import {
  OPENING_SECONDS,
  flagPoints,
  frameFor,
  holds,
  nextFlags,
  openingLeft,
  openingPose,
  planFrame,
  registerPoints,
  roomy,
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

  it('comes closer for a tight bunch than for a spread one, but not past its floor', () => {
    const lens = LENSES[0];
    const near = frameFor([{ x: 1, z: 1 }], lens)!.distance;
    const far = frameFor([{ x: 0, z: 0 }, { x: 16, z: 12 }], lens)!.distance;
    expect(near).toBeCloseTo(21);
    expect(far).toBeGreaterThan(near * 1.3);
  });

  // The board's window on a 16:9 TV at 1080p, 720p and 540p, and a 4:3-ish one.
  it.each([1516 / 916, 1000 / 600, 740 / 440, 1.25])(
    'keeps a clear margin round every racer, all race long, at aspect %f',
    (aspect) => {
      const lens: Lens = { yaw: 0, tilt: 42, fov: 20, aspect };
      for (const board of HEX_BOARDS) {
        const whole = frameFor(roomy(Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)))), lens)!;
        for (let players = 2; players <= 6; players++) {
          for (const { prevState, events } of simulateRace(board, players, players, 4).turns) {
            const initial = initialVisual(prevState);
            let now: Frame = whole;
            let moves = 0;
            for (let cursor = 0; cursor <= events.length; cursor++) {
              const on = visualAt(initial, events, cursor).racers.filter((r) => r.visible);
              const path = registerPoints(board, on.map((r) => r.pos), events, cursor);
              const next = planFrame(path, nextFlags(board, on), now, whole, lens, { things: [...flagPoints(board).values()] });
              if (next.x !== now.x || next.z !== now.z || next.distance !== now.distance) moves++;
              now = next;
              expect(holds(roomy(on.map((r) => hexToWorld(r.pos))), now, lens)).toBe(true);
            }
            expect(moves).toBeLessThanOrEqual(6);
          }
        }
      }
    },
    60000,
  );

  it('never tightens on a phone held upright', () => {
    const lens = LENSES[1];
    const board = HEX_BOARDS[0];
    const whole = frameFor(roomy(Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)))), lens)!;
    expect(planFrame([{ x: 1, z: 1 }], [], whole, whole, lens)).toEqual(whole);
  });

  it('eases without overshooting, and stops', () => {
    let s = { value: 0, speed: 0 };
    for (let i = 0; i < 300; i++) {
      s = spring(s.value, s.speed, 1, 3.2, 1 / 30);
      expect(s.value).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(s.value).toBeCloseTo(1, 5);
  });

  it('shows every racer in the first frame of the opening, and leaves nothing behind', () => {
    const lens = LENSES[0];
    for (const board of HEX_BOARDS) {
      const racers = simulateRace(board, 6, 0, 1).turns[0].prevState.racers.map((r) => hexToWorld(r.pos));
      const pose = openingPose(racers, lens);
      expect(holds(racers, pose, { ...lens, yaw: pose.yaw, tilt: pose.tilt })).toBe(true);
    }
    expect(openingLeft(0)).toBe(1);
    expect(openingLeft(OPENING_SECONDS)).toBe(0);
    expect(openingLeft(OPENING_SECONDS - 1e-3)).toBeCloseTo(0, 5);
  });
});
