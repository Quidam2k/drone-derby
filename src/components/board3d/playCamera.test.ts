import { describe, expect, it } from 'vitest';
import { clearFloor, framed, holds, planFrame, roomy, type Frame, type Lens } from './playCamera';

const lens: Lens = { yaw: 0, tilt: 42, fov: 27, aspect: 1.65 };
const whole: Frame = { x: 6, z: 8, distance: 40 };
const racers = [{ x: 4, z: 6 }, { x: 8, z: 7 }];

describe('the shared play camera (asg 19174)', () => {
  it('keeps an extra in the picture only while the racers stay big', () => {
    const opts = { nearest: 10, fill: 1, stretch: 1.2 };
    const alone = planFrame(racers, [], whole, whole, lens, opts);
    const near = { x: 10.6, z: 6 };
    const far = { x: 24, z: 6 };
    expect(holds([near], alone, lens)).toBe(false);
    const f = planFrame(racers, [], whole, whole, lens, { ...opts, extras: [far, near] });
    expect(holds([near], f, lens)).toBe(true);
    expect(holds([far], f, lens)).toBe(false);
    expect(f.distance).toBeLessThanOrEqual(alone.distance * 1.2);
  });

  it('puts the racers in the middle, not their margins, and keeps those too', () => {
    const f = planFrame(racers, [], whole, whole, lens, { nearest: 10, fill: 1, centre: true });
    const plain = planFrame(racers, [], whole, whole, lens, { nearest: 10, fill: 1 });
    expect(f.z).toBeGreaterThan(plain.z - 2);
    expect(f.z).not.toBe(plain.z);
    expect(holds(roomy(racers), f, lens)).toBe(true);
  });

  it('does not fill the picture with what is below the board', () => {
    const bounds = { width: 12, height: 16 };
    const row = [{ x: 2, z: 15.5 }, { x: 10, z: 15.5 }];
    const opts = { nearest: 10, fill: 1, margin: 1.7, centre: true };
    const far = { x: 6, z: 8, distance: 60 };
    const past = [{ x: 6, z: 18.5 }];
    expect(holds(past, planFrame(row, [], far, far, lens, opts), lens)).toBe(true);
    const f = planFrame(row, [], far, far, lens, { ...opts, bounds });
    expect(holds(past, f, lens)).toBe(false);
    expect(holds(clearFloor(row, 1.7, bounds), f, lens)).toBe(true);
  });

  it('needs no floor beyond the board', () => {
    const floor = clearFloor([{ x: 0.5, z: 0.5 }], 2, { width: 12, height: 12 });
    expect(Math.min(...floor.map((p) => p.x))).toBeGreaterThan(-1);
    expect(clearFloor([{ x: 0.5, z: 0.5 }], 2)).toEqual(roomy([{ x: 0.5, z: 0.5 }], 2));
  });

  it('tells a whole sign from a cut one and one out of sight', () => {
    const sign = (x: number, z: number) => [{ x, y: 0, z }, { x: x + 2, y: 0, z }, { x, y: 1, z }, { x: x + 2, y: 1, z }];
    const f = { x: 6, z: 6, distance: 20 };
    expect(framed(sign(5, 6), f, lens)).toBe('whole');
    expect(framed(sign(60, 6), f, lens)).toBe('out');
    const edge = Array.from({ length: 200 }, (_, i) => framed(sign(6 + i * 0.1, 6), f, lens));
    expect(edge).toContain('cut');
  });

  it('never tightens on a screen taller than it is wide', () => {
    expect(planFrame(racers, [], whole, whole, { ...lens, aspect: 0.99 })).toBe(whole);
    expect(planFrame(racers, [], whole, whole, lens, { nearest: 10 })).not.toBe(whole);
  });

  it('leaves room for the top of a tall flag', () => {
    const f = planFrame(racers, [], whole, whole, lens, { nearest: 10, fill: 1 });
    // A flag just inside the far edge: its foot fits, and its cloth would not.
    const far = [-1, -2, -3, -4, -5, -6].map((z) => ({ x: 6, z })).find((p) => !holds([{ ...p, h: 1.35 }], f, lens))!;
    const flag = { ...far, h: 1.35 };
    const wider = planFrame(racers, [flag], whole, whole, lens, { nearest: 10, fill: 1 });
    expect(holds([flag], wider, lens)).toBe(true);
  });

  it('slides so that a thing at the edge is whole, without losing a racer', () => {
    const opts = { nearest: 14, fill: 0.98 };
    const plain = planFrame(racers, [], whole, whole, lens, opts);
    // Walk something toward the edge until the picture would cut it in half.
    const half = Array.from({ length: 60 }, (_, i) => ({ x: 6, z: 8 + i * 0.1, h: 1 })).find((p) => !holds(roomy([p], 0.5), plain, lens))!;
    const slid = planFrame(racers, [], whole, whole, lens, { ...opts, things: [half] });
    expect(holds(roomy([half], 0.5), slid, lens)).toBe(true);
    expect(holds(roomy(racers), slid, lens)).toBe(true);
    expect(slid.distance).toBe(plain.distance);
  });
});
