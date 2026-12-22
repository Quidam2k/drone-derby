// The shapes the garden's effects are made of (./hexFxPool): one picture, drawn
// once in code, sixteen-odd cut-outs with a dark edge each, so every speck
// reads as a leaf or a tuft of fur with bloom off and on any colour of grass.
//
// The picture is a set of masks, not colours:
//   red    how lit this part is (the sun is up and to the left)
//   green  the dark outline
//   blue   for shapes that burn away (PUFF, FLAME): how thick, thin parts go
//          first. For the rest: 1 = the speck's own colour, 0 = cream and gold
//          (a flower's eye, a dart's needle).

import * as THREE from 'three';
import { dice } from './hexFxMath';

const COLS = 8;
const ROWS = 4;
const CELL = 128;
export const ATLAS = { cols: COLS, rows: ROWS } as const;

/** Where each shape sits in the picture. */
export const SHAPE = {
  puffA: 0,
  puffB: 1,
  puffC: 2,
  flame: 3,
  leaf: 4,
  petal: 5,
  blossom: 6,
  seed: 7,
  fur: 8,
  spark: 9,
  ring: 10,
  drop: 11,
  bubble: 12,
  quill: 13,
  glow: 14,
  star: 15,
  splat: 16,
  dart: 17,
  leafB: 18,
  crack: 19,
} as const;
export type ShapeName = keyof typeof SHAPE;

type Ctx = CanvasRenderingContext2D;
const ink = (lit: number, edge: number, own: number, a = 1) =>
  `rgba(${Math.round(lit * 255)},${Math.round(edge * 255)},${Math.round(own * 255)},${a})`;

/** Fill a path twice: fat and dark, then its own shape lit from the upper left. */
function cut(ctx: Ctx, path: () => void, edge = 9, own = 1, lit: [number, number] = [1, 0.45]): void {
  ctx.lineJoin = ctx.lineCap = 'round';
  path();
  ctx.lineWidth = edge * 2;
  ctx.strokeStyle = ink(0, 1, own);
  ctx.stroke();
  path();
  const g = ctx.createLinearGradient(30, 22, 98, 106);
  g.addColorStop(0, ink(lit[0], 0, own));
  g.addColorStop(1, ink(lit[1], 0, own));
  ctx.fillStyle = g;
  ctx.fill();
}

/** A cloud of round lumps, shaded as if solid; `lumps` are [x, y, radius] in -1..1. */
function cloud(ctx: Ctx, lumps: [number, number, number][], flame = false): void {
  const img = ctx.createImageData(CELL, CELL);
  const h = new Float32Array(CELL * CELL);
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) {
      const px = (x + 0.5) / CELL * 2 - 1;
      const py = (y + 0.5) / CELL * 2 - 1;
      let top = 0;
      for (const [lx, ly, r] of lumps) {
        const d2 = ((px - lx) ** 2 + (py - ly) ** 2) / (r * r);
        if (d2 < 1) top = Math.max(top, r * Math.sqrt(1 - d2));
      }
      h[y * CELL + x] = top;
    }
  const at = (x: number, y: number) => h[Math.min(CELL - 1, Math.max(0, y)) * CELL + Math.min(CELL - 1, Math.max(0, x))];
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) {
      const v = at(x, y);
      if (v <= 0) continue;
      const nx = (at(x - 2, y) - at(x + 2, y)) * CELL * 0.125;
      const ny = (at(x, y - 2) - at(x, y + 2)) * CELL * 0.125;
      const len = Math.hypot(nx, ny, 1);
      const lit = 0.42 + 0.62 * ((-nx * 0.66 - ny * 0.66 + 0.36) / len) - 0.18 * Math.max(0, (y / CELL) * 2 - 1);
      // Thickness, broken up a little so an edge that burns away is ragged.
      const grain = 0.07 * Math.sin(x * 0.31 + Math.sin(y * 0.23) * 2) * Math.sin(y * 0.27 + 1.3);
      const thick = Math.min(1, Math.max(0, v * (flame ? 1.9 : 1.55) + grain));
      const i = (y * CELL + x) * 4;
      img.data[i] = 255 * Math.min(1, Math.max(0, flame ? thick : lit));
      img.data[i + 1] = 0;
      img.data[i + 2] = 255 * thick;
      img.data[i + 3] = 255 * Math.min(1, v * 9);
    }
  // putImageData ignores the transform, so go through a cell-sized scratch.
  const scratch = document.createElement('canvas');
  scratch.width = scratch.height = CELL;
  scratch.getContext('2d')?.putImageData(img, 0, 0);
  ctx.drawImage(scratch, 0, 0);
}

/** Big soft lumps in the middle, small busy ones round the rim, no two puffs alike. */
function billow(seed: number): [number, number, number][] {
  const d = dice(seed);
  const lumps: [number, number, number][] = [[0, 0.04, 0.5]];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + d();
    lumps.push([Math.cos(a) * 0.36, Math.sin(a) * 0.34, 0.3 + d() * 0.12]);
  }
  for (let i = 0; i < 11; i++) {
    const a = i * 0.571 + d() * 0.4;
    const out = 0.6 + d() * 0.14;
    lumps.push([Math.cos(a) * out, Math.sin(a) * out, 0.13 + d() * 0.11]);
  }
  return lumps;
}

/** A lick of flame: circles shrinking up an S-bend. */
function tongue(x: number, y: number, tall: number, wide: number, bend: 1 | -1): [number, number, number][] {
  return Array.from({ length: 16 }, (_, i) => {
    const u = i / 15;
    return [x + bend * Math.sin(u * 4.4) * 0.15 * u ** 0.7, y - tall * u, wide * (1 - u) ** 0.8 + 0.02];
  });
}

function spikes(ctx: Ctx, n: number, inner: number, outer: (i: number) => number, turn = 0): void {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : outer(i / 2);
    const a = (i / (n * 2)) * Math.PI * 2 + turn;
    ctx[i ? 'lineTo' : 'moveTo'](64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  ctx.closePath();
}

const DRAW: Record<ShapeName, (ctx: Ctx) => void> = {
  puffA: (c) => cloud(c, billow(1)),
  puffB: (c) => cloud(c, billow(2)),
  puffC: (c) => cloud(c, billow(3)),
  flame: (c) => cloud(c, [...tongue(0, 0.52, 1.45, 0.44, 1), ...tongue(-0.38, 0.5, 0.8, 0.25, -1), ...tongue(0.38, 0.5, 0.95, 0.26, 1)], true),
  leaf: (c) => {
    cut(c, () => {
      c.beginPath();
      c.moveTo(12, 64);
      c.bezierCurveTo(34, 22, 84, 22, 118, 64);
      c.bezierCurveTo(84, 106, 34, 106, 12, 64);
    }, 7);
    c.strokeStyle = ink(0.1, 0.55, 1);
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(4, 64);
    c.lineTo(104, 64);
    for (const x of [40, 62, 84]) {
      c.moveTo(x, 64);
      c.lineTo(x + 14, 46);
      c.moveTo(x, 64);
      c.lineTo(x + 14, 82);
    }
    c.stroke();
  },
  // An oak's lobes.
  leafB: (c) => {
    cut(c, () => {
      c.beginPath();
      c.moveTo(14, 64);
      c.bezierCurveTo(24, 30, 40, 34, 46, 44);
      c.bezierCurveTo(52, 18, 72, 22, 76, 42);
      c.bezierCurveTo(88, 26, 108, 36, 116, 64);
      c.bezierCurveTo(108, 92, 88, 102, 76, 86);
      c.bezierCurveTo(72, 106, 52, 110, 46, 84);
      c.bezierCurveTo(40, 94, 24, 98, 14, 64);
    }, 7);
    c.strokeStyle = ink(0.1, 0.55, 1);
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(4, 64);
    c.lineTo(102, 64);
    c.stroke();
  },
  petal: (c) => {
    cut(c, () => {
      c.beginPath();
      c.moveTo(16, 64);
      c.bezierCurveTo(36, 14, 100, 6, 112, 46);
      c.quadraticCurveTo(100, 64, 112, 82);
      c.bezierCurveTo(100, 122, 36, 114, 16, 64);
    }, 7, 1, [1, 0.7]);
  },
  blossom: (c) => {
    const petals = (r: number) => {
      c.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        c.moveTo(64, 64);
        c.ellipse(64 + Math.cos(a) * 31, 64 + Math.sin(a) * 31, 26 + r, 20 + r, a, 0, Math.PI * 2);
      }
    };
    petals(6);
    c.fillStyle = ink(0, 1, 1);
    c.fill();
    petals(0);
    const g = c.createLinearGradient(20, 16, 106, 112);
    g.addColorStop(0, ink(1, 0, 1));
    g.addColorStop(1, ink(0.62, 0, 1));
    c.fillStyle = g;
    c.fill();
    c.fillStyle = ink(0.95, 0, 0);
    c.beginPath();
    c.arc(64, 64, 15, 0, Math.PI * 2);
    c.fill();
  },
  // Thistledown: a fan of fine hairs over one seed.
  seed: (c) => {
    for (const [w, style] of [[8, ink(0, 0.8, 1, 0.75)], [3.6, ink(1, 0, 1)]] as const) {
      c.strokeStyle = style;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i < 13; i++) {
        const a = -Math.PI / 2 + (i / 12 - 0.5) * 3.4;
        c.moveTo(64, 68);
        c.quadraticCurveTo(64 + Math.cos(a) * 24, 62 + Math.sin(a) * 30, 64 + Math.cos(a) * 52, 64 + Math.sin(a) * 50);
      }
      c.moveTo(64, 68);
      c.lineTo(64, 100);
      c.stroke();
    }
    c.fillStyle = ink(0.15, 0.6, 0);
    c.beginPath();
    c.ellipse(64, 106, 7, 13, 0, 0, Math.PI * 2);
    c.fill();
  },
  // A pinch of fluff: a wisp of fine hairs from one root, ragged at the tip.
  fur: (c) => {
    const d = dice(3);
    const hairs = Array.from({ length: 34 }, (_, i) => ({ u: i / 33 - 0.5, long: (1 - Math.abs(i / 33 - 0.5) * 0.7) * (66 + d() * 34), bend: d() * 18 - 9 }));
    for (const [fat, style] of [[9, () => ink(0.1, 0.7, 1)], [5, () => ink(0.35 + d() * 0.65, 0, 1)]] as const)
      for (const { u, long, bend } of hairs) {
        c.strokeStyle = style();
        c.lineWidth = fat;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(16 + Math.abs(u) * 14, 70 + u * 12);
        c.quadraticCurveTo(16 + long * 0.45, 68 + u * 74, 18 + long, 54 + u * 104 + bend);
        c.stroke();
      }
  },
  spark: (c) => {
    spikes(c, 8, 15, (i) => (i % 2 ? 36 : 61));
    const g = c.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0, ink(1, 0, 0));
    g.addColorStop(0.3, ink(1, 0, 0.55));
    g.addColorStop(1, ink(0.9, 0, 1));
    c.fillStyle = g;
    c.fill();
  },
  // The dark shape under a blow: the same burst, ragged and heavier.
  crack: (c) => {
    spikes(c, 10, 30, (i) => [62, 46, 58, 40, 60, 50, 55, 44, 62, 48][i], 0.2);
    c.fillStyle = ink(1, 0, 1);
    c.fill();
  },
  // A brushed ring, thicker on one side.
  ring: (c) => {
    for (const [grow, style] of [[3.5, ink(0, 0.75, 1, 0.8)], [0, ink(1, 0, 1)]] as const) {
      c.fillStyle = style;
      c.beginPath();
      c.arc(64, 64, 57 + grow, 0, Math.PI * 2);
      c.ellipse(66.5, 62, 49 - grow, 48 - grow, 0.6, 0, Math.PI * 2, true);
      c.fill();
    }
  },
  drop: (c) => {
    cut(c, () => {
      c.beginPath();
      c.moveTo(8, 64);
      c.bezierCurveTo(44, 56, 60, 32, 86, 32);
      c.arc(86, 64, 32, -Math.PI / 2, Math.PI / 2);
      c.bezierCurveTo(60, 96, 44, 72, 8, 64);
    }, 6, 1, [1, 0.6]);
    c.fillStyle = ink(1, 0, 0.25);
    c.beginPath();
    c.ellipse(82, 50, 13, 7, -0.4, 0, Math.PI * 2);
    c.fill();
  },
  bubble: (c) => {
    c.lineWidth = 13;
    c.strokeStyle = ink(0, 0.8, 1);
    c.beginPath();
    c.arc(64, 64, 51, 0, Math.PI * 2);
    c.stroke();
    const g = c.createRadialGradient(54, 50, 4, 64, 64, 52);
    g.addColorStop(0, ink(1, 0, 1, 0.12));
    g.addColorStop(0.7, ink(0.8, 0, 1, 0.38));
    g.addColorStop(1, ink(1, 0, 1, 1));
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 50, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = ink(1, 0, 0.1);
    c.beginPath();
    c.ellipse(46, 40, 14, 9, -0.7, 0, Math.PI * 2);
    c.fill();
  },
  quill: (c) =>
    cut(c, () => {
      c.beginPath();
      c.moveTo(6, 64);
      c.quadraticCurveTo(50, 44, 122, 62);
      c.quadraticCurveTo(50, 84, 6, 64);
    }, 5),
  glow: (c) => {
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, ink(1, 0, 0.2, 1));
    g.addColorStop(0.09, ink(1, 0, 0.6, 1));
    g.addColorStop(0.2, ink(1, 0, 1, 0.5));
    g.addColorStop(0.45, ink(1, 0, 1, 0.14));
    g.addColorStop(1, ink(1, 0, 1, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, CELL, CELL);
  },
  // The star a racer sees.
  star: (c) => cut(c, () => spikes(c, 5, 25, () => 50, -Math.PI / 2), 9, 1, [1, 0.7]),
  // Turned earth: crumbs, thick in the middle and scattered at the edge.
  splat: (c) => {
    const d = dice(7);
    for (let i = 0; i < 190; i++) {
      const out = Math.sqrt(d()) * 58;
      const a = d() * Math.PI * 2;
      const r = (1 - out / 64) * 9 + 1.6 + d() * 2.4;
      const x = 64 + Math.cos(a) * out;
      const y = 64 + Math.sin(a) * out * 0.92;
      c.fillStyle = ink(0.1, 0.3, 1, 0.8);
      c.beginPath();
      c.arc(x + 1.5, y + 1.8, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = ink(0.45 + d() * 0.55, 0, 1);
      c.beginPath();
      c.arc(x, y, r * 0.88, 0, Math.PI * 2);
      c.fill();
    }
  },
  // Points right: a needle of cream wood, bound in the shooter's colour, thistle fluff behind.
  dart: (c) => {
    const fluff = (grow: number) => {
      c.beginPath();
      c.moveTo(58, 64 - 4 - grow);
      for (const [x, y] of [[34, 38], [30, 48], [10, 34], [18, 50], [2, 52], [12, 62], [0, 66], [14, 72], [4, 82], [20, 80], [12, 96], [32, 82], [36, 90]]) c.lineTo(x - grow * 0.6, 64 + (y - 64) * (1 + grow * 0.04));
      c.lineTo(58, 64 + 4 + grow);
      c.closePath();
    };
    fluff(5);
    c.fillStyle = ink(0, 1, 1);
    c.fill();
    c.fillRect(46, 52, 34, 24);
    c.beginPath();
    c.moveTo(70, 54);
    c.lineTo(128, 64);
    c.lineTo(70, 74);
    c.fill();
    fluff(0);
    c.fillStyle = ink(1, 0, 1);
    c.fill();
    c.fillStyle = ink(0.75, 0, 1);
    c.fillRect(50, 57, 24, 14);
    c.fillStyle = ink(1, 0, 0);
    c.beginPath();
    c.moveTo(73, 59);
    c.lineTo(120, 64);
    c.lineTo(73, 69);
    c.fill();
  },
};

export function shapeAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (const name of Object.keys(SHAPE) as ShapeName[]) {
      const i = SHAPE[name];
      ctx.save();
      ctx.translate((i % COLS) * CELL, Math.floor(i / COLS) * CELL);
      ctx.beginPath();
      ctx.rect(0, 0, CELL, CELL);
      ctx.clip();
      // A margin, so neighbours never bleed into each other in the small mip levels.
      ctx.translate(CELL * 0.04, CELL * 0.04);
      ctx.scale(0.92, 0.92);
      DRAW[name](ctx);
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  // Masks, so no colour space; premultiplied, so mip levels keep clean edges.
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = true;
  texture.flipY = false;
  texture.anisotropy = 2;
  return texture;
}
