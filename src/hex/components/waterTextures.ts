// The two tiling pictures the garden's water is made from, computed once per
// page from fixed recipes: no files, no canvas, no Math.random().

import * as THREE from 'three';
import { hash01 } from './woodlandLayout';

const smooth = (t: number) => t * t * (3 - 2 * t);
const wrap = (n: number, m: number) => ((n % m) + m) % m;

/** Noise in [0, 1] that repeats every `cells`, at u, v in [0, 1). */
function tileNoise(u: number, v: number, cells: number, salt: number): number {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const sx = smooth(x - ix);
  const sy = smooth(y - iy);
  const at = (i: number, j: number) => hash01(wrap(ix + i, cells), wrap(iy + j, cells), salt);
  const a = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
  const b = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
  return a + (b - a) * sy;
}

interface Cell {
  /** Distance to the nearest point, in cells, and to the runner-up. */
  d1: number;
  d2: number;
  i: number;
  j: number;
}

/** The nearest jittered grid points, on a grid that repeats every `cells`. */
function tileCells(u: number, v: number, cells: number, salt: number, points: Float32Array): Cell {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const out: Cell = { d1: 9, d2: 9, i: 0, j: 0 };
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const i = wrap(ix + di, cells);
      const j = wrap(iy + dj, cells);
      const n = (j * cells + i) * 2;
      if (Number.isNaN(points[n])) {
        points[n] = hash01(i, j, salt);
        points[n + 1] = hash01(i, j, salt, 1);
      }
      const d = Math.hypot(ix + di + 0.15 + points[n] * 0.7 - x, iy + dj + 0.15 + points[n + 1] * 0.7 - y);
      if (d < out.d1) {
        out.d2 = out.d1;
        out.d1 = d;
        out.i = i;
        out.j = j;
      } else if (d < out.d2) out.d2 = d;
    }
  }
  return out;
}

function tiling(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** RG: the slope of small waves. B: soft noise, for foam. A: the bright net sunlight throws on a stream bed. */
export function rippleTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const waves = Array.from({ length: 22 }, (_, i) => {
    const angle = hash01(i, 81) * Math.PI * 2;
    const k = 2 + Math.floor(hash01(i, 82) * 8);
    return {
      kx: Math.round(Math.cos(angle) * k),
      ky: Math.round(Math.sin(angle) * k),
      amp: 1 / (k + 1),
      phase: hash01(i, 83) * Math.PI * 2,
    };
  });
  const slopes = new Float32Array(size * size * 2);
  let most = 1e-6;
  const points = new Float32Array(7 * 7 * 2).fill(NaN);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      let sx = 0;
      let sy = 0;
      for (const w of waves) {
        // Crests sharper than troughs, as on real water.
        const p = (w.kx * u + w.ky * v) * Math.PI * 2 + w.phase;
        const c = Math.cos(p) * Math.exp(Math.sin(p) - 0.6) * w.amp;
        sx += w.kx * c;
        sy += w.ky * c;
      }
      const at = (j * size + i) * 2;
      slopes[at] = sx;
      slopes[at + 1] = sy;
      most = Math.max(most, Math.abs(sx), Math.abs(sy));
      const cell = tileCells(u, v, 7, 91, points);
      const net = 1 - Math.min(1, (cell.d2 - cell.d1) / 0.42);
      const noise = tileNoise(u, v, 6, 84) * 0.5 + tileNoise(u, v, 14, 85) * 0.3 + tileNoise(u, v, 31, 86) * 0.2;
      data[at * 2 + 2] = noise * 255;
      data[at * 2 + 3] = net * net * 255;
    }
  }
  for (let n = 0; n < size * size; n++) {
    data[n * 4] = (slopes[n * 2] / most) * 127 + 128;
    data[n * 4 + 1] = (slopes[n * 2 + 1] / most) * 127 + 128;
  }
  return tiling(data, size, false);
}

const PEBBLES = ['#b9a284', '#8d8172', '#c9b893', '#6f6a63', '#a5815a', '#d8cbb0', '#7f8a86', '#94694a'];
const PEBBLE_CELLS = 11;

/** RGB: a bed of rounded pebbles in sand. A: how high each stands. */
export function pebbleTexture(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const colours = PEBBLES.map((c) => new THREE.Color(c).convertLinearToSRGB());
  const big = new Float32Array(PEBBLE_CELLS * PEBBLE_CELLS * 2).fill(NaN);
  const small = new Float32Array(26 * 26 * 2).fill(NaN);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      const grit = tileNoise(u, v, 64, 95);
      let cell = tileCells(u, v, PEBBLE_CELLS, 92, big);
      let reach = 0.36 + hash01(cell.i, cell.j, 93) * 0.2;
      let edge = Math.min(1 - cell.d1 / reach, (cell.d2 - cell.d1) * 2.6);
      let salt = 0;
      let scale = 1;
      if (edge <= 0.02) {
        // Between the big ones, small ones.
        cell = tileCells(u, v, 26, 94, small);
        reach = 0.52;
        edge = Math.min(1 - cell.d1 / reach, (cell.d2 - cell.d1) * 2.2);
        salt = 50;
        scale = 0.5;
      }
      const dome = Math.sqrt(Math.max(0, Math.min(1, edge * 1.6)));
      const height = dome * scale;
      const c = colours[Math.floor(hash01(cell.i, cell.j, salt, 96) * colours.length)];
      const shade = (0.3 + 0.7 * dome) * (0.78 + 0.3 * hash01(cell.i, cell.j, salt, 97)) * (0.88 + grit * 0.24);
      const n = (j * size + i) * 4;
      data[n] = Math.min(255, c.r * shade * 255);
      data[n + 1] = Math.min(255, c.g * shade * 255);
      data[n + 2] = Math.min(255, c.b * shade * 255);
      data[n + 3] = height * 255;
    }
  }
  return tiling(data, size, true);
}
