// Glow-up 2 R4b (#7970): the opening flyover and the couch TV's attract sway.
// What a screenshot can't check: both land EXACTLY back on the player's view,
// neither writes into it, the flyover ends (so the loop can sleep), the sway
// never counts as motion, and reduced motion skips both.

import { describe, expect, it } from 'vitest';

import { BUILTIN_BOARDS, type BoardDef } from '../../engine';
import { screenCorners } from './arena';
import { CameraDirector } from './camera';
import { FLYOVER_SECONDS, flyoverOffset, flyoverWeight, SWAY_DEG, tvSway } from './flourishMath';
import { framed } from './playCamera';

const FRAME = 1 / 60;

function board(): BoardDef {
  return { name: 'Test', width: 12, height: 12, tiles: [], walls: [], lasers: [] } as unknown as BoardDef;
}

function settledDirector(): CameraDirector {
  const d = new CameraDirector(board(), 16 / 9);
  for (let i = 0; i < 600 && d.step(FRAME); i++);
  return d;
}

describe('flyover maths', () => {
  it('starts full, ends at exactly zero, and never overshoots', () => {
    expect(flyoverWeight(0)).toBe(1);
    expect(flyoverWeight(FLYOVER_SECONDS)).toBe(0);
    expect(flyoverWeight(NaN)).toBe(0);
    let prev = 1;
    for (let t = 0; t <= FLYOVER_SECONDS; t += 0.05) {
      const w = flyoverWeight(t);
      expect(w).toBeLessThanOrEqual(prev + 1e-12);
      expect(w).toBeGreaterThanOrEqual(0);
      prev = w;
    }
    const { tilt, pull } = flyoverOffset(FLYOVER_SECONDS);
    expect(Math.abs(tilt) + Math.abs(pull)).toBe(0);
  });

  it('opens on the whole sign, keeps the whole deck, and settles with the sign out of the picture, on every board', () => {
    for (const { factory } of Object.values(BUILTIN_BOARDS)) {
      const b = factory();
      const d = new CameraDirector(b, 16 / 9);
      const [whole, lens] = [d.wholeFrame(), d.lens()];
      const deck = [[0, 0], [b.width, 0], [b.width, b.height], [0, b.height]].map(([x, z]) => ({ x, y: 0, z }));
      for (let t = 0; t <= FLYOVER_SECONDS; t += 0.1) {
        const { tilt, pull } = flyoverOffset(t);
        const at = { ...whole, distance: whole.distance * (1 + pull) };
        const from = { ...lens, tilt: lens.tilt + tilt };
        const sign = framed(screenCorners(b.width, b.height), at, from);
        if (t < 0.7) expect(sign, b.name).toBe('whole');
        if (t > 1.9) expect(sign, b.name).toBe('out');
        expect(framed(deck, at, from), b.name).toBe('whole');
      }
    }
  });

  it('the TV sway stays inside SWAY_DEG and starts from zero', () => {
    expect(tvSway(0)).toBe(0);
    for (let t = 0; t < 200; t += 0.25) expect(Math.abs(tvSway(t))).toBeLessThanOrEqual(SWAY_DEG);
  });
});

describe('CameraDirector flyover', () => {
  it('moves the camera, ends inside its time, and lands exactly where it started', () => {
    const d = settledDirector();
    const rest = d.camera.position.clone();
    const view = d.currentView();
    d.introFlyover();
    expect(d.step(FRAME)).toBe(true);
    expect(d.camera.position.distanceTo(rest)).toBeGreaterThan(1);
    let frames = 1;
    while (d.step(FRAME) && frames < 600) frames++;
    expect(frames).toBeLessThanOrEqual(Math.ceil(FLYOVER_SECONDS / FRAME) + 2);
    expect(d.flyingIn()).toBe(false);
    expect(d.camera.position.distanceTo(rest)).toBeLessThan(1e-9);
    expect(d.currentView()).toEqual(view); // the player's view is never written
  });

  it('reduced motion skips it', () => {
    const d = settledDirector();
    d.setStill(true);
    for (let i = 0; i < 600 && d.step(FRAME); i++);
    d.introFlyover();
    expect(d.flyingIn()).toBe(false);
    expect(d.step(FRAME)).toBe(false);
  });

  it('turning reduced motion on mid-flight drops it', () => {
    const d = settledDirector();
    d.introFlyover();
    d.step(FRAME);
    d.setStill(true);
    expect(d.flyingIn()).toBe(false);
  });
});

describe('CameraDirector TV sway', () => {
  it('drifts the camera without ever reporting motion, and switching off restores the pose', () => {
    const d = settledDirector();
    const rest = d.camera.position.clone();
    d.setSway(true);
    // Switching it on eases the pull-back out once (framing for the swing);
    // after that the drift itself never counts as motion.
    let ease = 0;
    while (d.step(FRAME) && ease < 600) ease++;
    expect(ease).toBeLessThan(600);
    let moved = 0;
    for (let i = 0; i < 60 * 12; i++) {
      expect(d.step(FRAME)).toBe(false);
      moved = Math.max(moved, d.camera.position.distanceTo(rest));
    }
    expect(moved).toBeGreaterThan(0.5);
    d.setSway(false);
    for (let i = 0; i < 600 && d.step(FRAME); i++);
    expect(d.camera.position.distanceTo(rest)).toBeLessThan(1e-9);
  });

  it('frames for the whole swing, so the pull-back is wider with it on (#7970 review)', () => {
    const off = settledDirector();
    const on = settledDirector();
    on.setSway(true);
    for (let i = 0; i < 600; i++) on.step(FRAME);
    const target = { x: 6, y: 0, z: 6 };
    const dist = (d: CameraDirector) =>
      Math.hypot(d.camera.position.x - target.x, d.camera.position.y - target.y, d.camera.position.z - target.z);
    expect(dist(on)).toBeGreaterThan(dist(off) * 1.01);
  });

  it('is refused under reduced motion', () => {
    const d = settledDirector();
    d.setStill(true);
    const rest = d.camera.position.clone();
    d.setSway(true);
    for (let i = 0; i < 300; i++) d.step(FRAME);
    expect(d.camera.position.distanceTo(rest)).toBeLessThan(1e-9);
  });
});
