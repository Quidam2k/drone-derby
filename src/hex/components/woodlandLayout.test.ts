import { describe, expect, it } from 'vitest';
import { HEX_BOARDS, hexKey, parseKey } from '../engine';
import { HEX_SIZE, boardBounds, edgeMidpoint, hexToWorld, nearestHex } from './hexLayout';
import {
  CLEAR_RADIUS,
  DITCH_Y,
  HEDGE_HALF,
  HEDGE_HEIGHT,
  HEIGHT,
  OPENING_LOW,
  PATH,
  SIGHT,
  SPREAD,
  TREE_CLEAR,
  WALL,
  bannerHides,
  crowdLane,
  gladeFor,
  groundHeight,
  hedgeFor,
  meadowSpots,
  openingView,
  outside,
  pathDistance,
  plainHexes,
  reedSpots,
  rimDistance,
  ringSpots,
  type Planting,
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
        // No thicker than the edge has room for, measured square across the wall.
        const c = hexToWorld(w);
        const across = ((leaf.x - mid.x) * (mid.x - c.x) + (leaf.z - mid.z) * (mid.z - c.z)) / 0.5;
        expect(Math.abs(across) + leaf.scale).toBeLessThanOrEqual(HEDGE_HALF + 0.001);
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

  const b = boardBounds(board);
  const planted = (density: number) =>
    (Object.entries(gladeFor(centres, b, density)) as [Planting, { x: number; y: number; z: number; scale: number }[]][]).flatMap(([kind, list]) =>
      list.map((s) => ({ ...s, kind, top: s.y + s.scale * HEIGHT[kind] })),
    );

  it('keeps everything south of the course under the camera\'s sight line', () => {
    for (const s of planted(1)) {
      if (s.z <= b.maxZ || s.x < b.minX - 0.4 || s.x > b.maxX + 0.4) continue;
      expect(s.top).toBeLessThanOrEqual(SIGHT * rimDistance(centres, s.x, s.z) + 0.05);
    }
  });

  it('leaves the opening shot a clear look at the start line', () => {
    const seen = planted(1).filter((s) => openingView(b, s.x, s.z));
    expect(seen.length).toBeGreaterThan(20);
    for (const s of seen) expect(s.top).toBeLessThanOrEqual(OPENING_LOW + 0.001);
    // Nor does the east wall reach into it.
    expect(openingView(b, b.maxX + WALL.side, b.maxZ + 1.5)).toBe(false);
  });

  it('hangs no leaf over a hex', () => {
    for (const s of planted(1)) {
      const d = rimDistance(centres, s.x, s.z);
      if (d < 2) expect(s.scale * (SPREAD[s.kind] ?? 0)).toBeLessThanOrEqual(d + 0.001);
    }
  });

  it('leaves the crowd its bank and the path its paving', () => {
    for (const s of planted(1)) {
      if (['grass', 'daisies', 'stones'].includes(s.kind)) continue;
      expect(crowdLane(b, s.x, s.z)).toBe(false);
      if (rimDistance(centres, s.x, s.z) > 2) expect(pathDistance(b, s.x, s.z)).toBeGreaterThan(PATH.half);
    }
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

describe('the opening view', () => {
  const b = boardBounds(HEX_BOARDS[0]);
  const at = (back: number, yaw: number) => ({ x: b.centre.x + Math.sin((yaw * Math.PI) / 180) * back, z: b.maxZ - 0.5 + Math.cos((yaw * Math.PI) / 180) * back });
  const sees = (p: { x: number; z: number }) => openingView(b, p.x, p.z);

  it('covers the ground between its camera and the course, and nothing behind either', () => {
    for (const back of [4, 12, 20]) expect(sees(at(back, 34))).toBe(true);
    expect(sees(at(23, 34))).toBe(false);
    expect(sees(at(14, 214))).toBe(false);
    expect(sees(b.centre)).toBe(false);
  });

  it('leaves room at the far left and right for framing', () => {
    expect(sees(at(14, 80))).toBe(false);
    expect(sees(at(14, -20))).toBe(false);
  });
});

it('walks the whole way round the bed, evenly', () => {
  const b = boardBounds(HEX_BOARDS[0]);
  const ring = ringSpots(b, 1.2, 0.4);
  ring.forEach((p, i) => {
    expect(outside(b, p.x, p.z)).toBeCloseTo(1.2, 5);
    const next = ring[(i + 1) % ring.length];
    expect(Math.hypot(next.x - p.x, next.z - p.z)).toBeLessThan(0.42);
  });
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

describe('pits stay in plain sight (#8436)', () => {
  it.each(HEX_BOARDS.map((b) => [b.name, b] as const))('nothing grows over a pit on %s', (_name, board) => {
    const pits = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'pit').map((k) => hexToWorld(parseKey(k)));
    const { tufts, flowers } = meadowSpots(board);
    for (const s of [...tufts, ...flowers, ...reedSpots(board)]) {
      for (const p of pits) expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(0.75);
    }
  });
});
