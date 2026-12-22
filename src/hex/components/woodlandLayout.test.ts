import { describe, expect, it } from 'vitest';
import { HEX_BOARDS, hexKey } from '../engine';
import { HEX_SIZE, boardBounds, edgeMidpoint, hexToWorld, nearestHex } from './hexLayout';
import {
  CLEAR_RADIUS,
  DITCH_Y,
  HEDGE_HEIGHT,
  TREE_CLEAR,
  bannerHides,
  gladeFor,
  groundHeight,
  hedgeFor,
  meadowSpots,
  plainHexes,
  reedSpots,
  rimDistance,
} from './woodlandLayout';

describe.each(HEX_BOARDS.map((b) => [b.name, b] as const))('woodland on %s', (_name, board) => {
  const centres = Object.keys(board.cells).map((k) => {
    const [q, r] = k.split(',').map(Number);
    return hexToWorld({ q, r });
  });

  it('decorates plain grass only, and leaves the middle of each hex clear', () => {
    const plain = new Set(plainHexes(board));
    const { tufts, flowers } = meadowSpots(board);
    expect(tufts.length + flowers.length).toBeGreaterThan(10);
    for (const s of [...tufts, ...flowers, ...reedSpots(board)]) {
      const h = nearestHex(board, s)!;
      expect(h && plain.has(hexKey(h))).toBe(true);
      const c = hexToWorld(h);
      expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeGreaterThan(CLEAR_RADIUS);
    }
  });

  it('keeps each hedge on its own edge and below the beams', () => {
    for (const w of board.walls) {
      const mid = edgeMidpoint(w, w.side);
      for (const leaf of hedgeFor(w).leaves) {
        expect(Math.hypot(leaf.x - mid.x, leaf.z - mid.z)).toBeLessThan(HEX_SIZE / 2 + 0.05);
        expect(leaf.y + leaf.scale).toBeLessThanOrEqual(HEDGE_HEIGHT + 0.001);
      }
    }
  });

  it('grows nothing on the course, and no tree close enough to cover it', () => {
    const glade = gladeFor(centres, boardBounds(board), 1);
    expect(glade.trees.length).toBeGreaterThan(20);
    for (const t of glade.trees) expect(rimDistance(centres, t.x, t.z)).toBeGreaterThanOrEqual(TREE_CLEAR);
    for (const s of Object.values(glade).flat()) expect(rimDistance(centres, s.x, s.z)).toBeGreaterThan(0.1);
    expect(gladeFor(centres, boardBounds(board), 0.5).trees.length).toBeLessThan(glade.trees.length);
  });

  it('is the same every time', () => {
    expect(gladeFor(centres, boardBounds(board), 1)).toEqual(gladeFor(centres, boardBounds(board), 1));
    expect(meadowSpots(board)).toEqual(meadowSpots(board));
  });
});

it('drops from the rim into a ditch, then climbs back to woodland', () => {
  expect(groundHeight(0, 0, 0)).toBeCloseTo(DITCH_Y);
  expect(groundHeight(3, 0, 0)).toBeGreaterThan(-0.4);
});

describe('a banner thins out only for a racer it hides', () => {
  const flag = hexToWorld({ q: 4, r: 4 });
  const pole = { x: flag.x - 0.27, z: flag.z - 0.33 };
  // The default view: due south of the course, 42 degrees up.
  const eye = { x: flag.x, y: 12 * Math.sin((42 * Math.PI) / 180), z: flag.z + 12 * Math.cos((42 * Math.PI) / 180) };

  it('hides the hex behind the flag, not the flag hex or the one in front', () => {
    expect(bannerHides(eye, pole, 0, hexToWorld({ q: 4, r: 3 }))).toBe(true);
    expect(bannerHides(eye, pole, 0, flag)).toBe(false);
    expect(bannerHides(eye, pole, 0, hexToWorld({ q: 4, r: 5 }))).toBe(false);
    expect(bannerHides(eye, pole, 0, hexToWorld({ q: 4, r: 0 }))).toBe(false);
  });

  it('follows the camera round', () => {
    const north = { ...eye, z: flag.z - (eye.z - flag.z) };
    expect(bannerHides(north, pole, Math.PI, hexToWorld({ q: 4, r: 3 }))).toBe(false);
  });
});
