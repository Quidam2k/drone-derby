// The made things of the garden: stiles, baskets, battering logs, pots, stones.
// Each is one merged, vertex-coloured geometry, so a kind of thing is one draw
// call however many parts it has. `crafted` parts carry coordinates for the
// grain texture (./surroundings), laid along the wood or round the clay.
//
// The simple trees and bushes further down stand behind the podium
// (./podiumScene); the garden's own plants are ./foliage.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HEX_SIZE } from './hexLayout';
import { hash01 } from './woodlandLayout';

export type Geo = THREE.BufferGeometry;

/** Ready a part for merging: flat-shaded, coloured top-light to bottom-dark. */
export function part(geom: Geo, color: string, shade = 0.35): Geo {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (g !== geom) geom.dispose();
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute('position');
  const base = new THREE.Color(color);
  const c = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = max.y > min.y ? (pos.getY(i) - min.y) / (max.y - min.y) : 1;
    const k = 1 - shade + shade * t;
    c[i * 3] = base.r * k;
    c[i * 3 + 1] = base.g * k;
    c[i * 3 + 2] = base.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export interface Craft {
  /** Grain repeats per unit along x, y, z: low along the wood, high across it. */
  grain?: [number, number, number];
  shade?: number;
  /** Keep the rounded normals the shape came with. */
  round?: boolean;
  /** Turned things: run the grain round them this many times, and up them this many. */
  wrap?: [number, number];
}

/** Ready a part for the grain material: coloured like `part`, plus grain coordinates. */
export function crafted(geom: Geo, color: string, o: Craft = {}): Geo {
  const { grain = [1.4, 1.4, 1.4], shade = 0.35, round = false, wrap } = o;
  const src = geom.index ? geom.toNonIndexed() : geom;
  const was = round ? src.getAttribute('normal').clone() : null;
  const own = wrap ? src.getAttribute('uv').clone() : null;
  const g = part(src, color, shade);
  if (src !== geom) geom.dispose();
  const pos = g.getAttribute('position');
  const flat = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    if (own && wrap) {
      uv[i * 2] = own.getX(i) * wrap[0];
      uv[i * 2 + 1] = own.getY(i) * wrap[1];
      continue;
    }
    // One projection per triangle, or the grain smears across a turn.
    const f = i - (i % 3);
    const n = [Math.abs(flat.getX(f)), Math.abs(flat.getY(f)), Math.abs(flat.getZ(f))];
    const p = [pos.getX(i) * grain[0], pos.getY(i) * grain[1], pos.getZ(i) * grain[2]];
    const [a, b] = n[1] >= n[0] && n[1] >= n[2] ? [0, 2] : n[0] >= n[2] ? [2, 1] : [0, 1];
    uv[i * 2] = p[a];
    uv[i * 2 + 1] = p[b];
  }
  if (was) g.setAttribute('normal', was);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A worn block: `square` 1 is an egg, small is nearly a brick. Rounded, pitted, never twice the same. */
export function block(w: number, h: number, d: number, square: number, seed: number, detail = 1): Geo {
  const src = new THREE.IcosahedronGeometry(1, detail);
  src.deleteAttribute('uv');
  src.deleteAttribute('normal');
  const g = mergeVertices(src);
  src.dispose();
  const pos = g.getAttribute('position');
  const push = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), square);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const k = 0.5 * (0.88 + hash01(x, y, z, seed) * 0.24);
    pos.setXYZ(i, push(x) * w * k, push(y) * h * k, push(z) * d * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Turned on a wheel: `outline` is [radius, height] from the foot up. */
const turned = (outline: [number, number][], sides: number) => new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** A lumpy ball: leaves, a rock, a berry. */
export function lump(radius: number, detail: number, rough: number, seed: number): Geo {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    // Same corner, same push: shared corners stay shared, so no cracks open.
    const k = 1 + (hash01(x / radius, y / radius, z / radius, seed) - 0.5) * rough;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}

export function merged(parts: Geo[]): Geo {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** Leaves are near-white-green so the instance tint decides the hue. */
export const LEAF = '#e4f2cf';

export function oakGeometry(detail: number): Geo {
  const crown: [number, number, number, number][] = [
    [0, 1.25, 0, 0.55],
    [0.38, 1.02, 0.1, 0.4],
    [-0.34, 1.05, 0.18, 0.42],
    [0.02, 1.0, -0.36, 0.4],
    [0.05, 1.62, 0.02, 0.36],
  ];
  return merged([
    part(new THREE.CylinderGeometry(0.09, 0.16, 0.95, 7).translate(0, 0.45, 0), '#8a6a4c'),
    ...crown.map(([x, y, z, r], i) => part(lump(r, i === 0 || i === 4 ? detail : 0, 0.3, i + 1).translate(x, y, z), LEAF, 0.45)),
  ]);
}

export function firGeometry(): Geo {
  const tiers: [number, number, number][] = [
    [0.55, 0.55, 0.8],
    [1.0, 0.43, 0.72],
    [1.42, 0.29, 0.62],
  ];
  return merged([
    part(new THREE.CylinderGeometry(0.07, 0.1, 0.4, 6).translate(0, 0.18, 0), '#74553c'),
    ...tiers.map(([y, r, h]) => part(new THREE.ConeGeometry(r, h, 8).translate(0, y, 0), '#b9d3a6', 0.5)),
  ]);
}

export function tuftGeometry(): Geo {
  const blades: Geo[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    blades.push(
      part(
        new THREE.ConeGeometry(0.016, 0.13 + (i % 2) * 0.05, 3, 1, true)
          .translate(0, 0.07, 0)
          .rotateX(0.35)
          .rotateY(a)
          .translate(Math.sin(a) * 0.03, 0, Math.cos(a) * 0.03),
        LEAF,
        0.5,
      ),
    );
  }
  return merged(blades);
}

/** Stem, five petals, a yellow eye. Petals are white so the instance tint colours them. */
export function flowerGeometry(stem: boolean): Geo {
  const y = stem ? 0.12 : 0;
  const parts: Geo[] = [part(new THREE.OctahedronGeometry(0.016).translate(0, y + 0.008, 0), '#f6c945', 0)];
  if (stem) parts.push(part(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4).translate(0, 0.06, 0), '#7da65c', 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(
      part(
        new THREE.OctahedronGeometry(0.024).scale(1, 0.35, 1).translate(Math.cos(a) * 0.03, y, Math.sin(a) * 0.03),
        '#ffffff',
        0.1,
      ),
    );
  }
  return merged(parts);
}

export function mushroomGeometry(cap: string): Geo {
  const parts = [
    part(new THREE.CylinderGeometry(0.018, 0.026, 0.08, 6).translate(0, 0.04, 0), '#f3e9d2'),
    part(new THREE.SphereGeometry(0.062, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1).translate(0, 0.07, 0), cap, 0.3),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1;
    parts.push(part(new THREE.OctahedronGeometry(0.011).translate(Math.cos(a) * 0.035, 0.112, Math.sin(a) * 0.035), '#ffffff', 0));
  }
  return merged(parts);
}

/** A bush: a few overlapping lumps, so it reads as leaves and not as a boulder. */
export function bushGeometry(detail: number): Geo {
  const lumps: [number, number, number, number][] = [
    [0, 0.45, 0, 0.72],
    [0.62, 0.3, 0.15, 0.5],
    [-0.55, 0.32, 0.25, 0.52],
    [0.08, 0.28, -0.58, 0.5],
    [0.1, 0.3, 0.6, 0.46],
  ];
  return merged(lumps.map(([x, y, z, r], i) => part(lump(r, i === 0 ? detail : 0, 0.22, 50 + i).translate(x, y, z), LEAF, 0.5)));
}

/** A woven wicker basket: stakes, rows of weave, a plaited rim. `r` across the top, `h` tall. */
export function wickerParts(r: number, h: number, stakes: number, rows: number): Geo[] {
  const parts: Geo[] = [];
  const wide = (t: number) => r * (0.72 + 0.28 * Math.sin((t * Math.PI) / 2));
  parts.push(crafted(new THREE.CylinderGeometry(r * 0.93, r * 0.68, h * 0.96, stakes).translate(0, h * 0.48, 0), '#5d3d1f', { shade: 0.5 }));
  for (let i = 0; i < rows; i++) {
    // Each strand passes in front of one stake and behind the next; the next row does the opposite.
    const t = (i + 0.5) / rows;
    const ring = new THREE.TorusGeometry(wide(t), (h / rows) * 0.56, 4, stakes * 2).rotateX(Math.PI / 2);
    const pos = ring.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const a = Math.atan2(pos.getZ(k), pos.getX(k));
      const w = 1 + 0.055 * Math.cos(a * stakes + (i % 2) * Math.PI);
      pos.setXYZ(k, pos.getX(k) * w, pos.getY(k), pos.getZ(k) * w);
    }
    ring.computeVertexNormals();
    parts.push(crafted(ring.translate(0, h * t, 0), i % 2 ? '#c08f50' : '#a97840', { shade: 0.15, round: true, grain: [3, 9, 3] }));
  }
  const rim = new THREE.TorusGeometry(r * 1.02, h * 0.075, 5, stakes * 3).rotateX(Math.PI / 2);
  const pos = rim.getAttribute('position');
  for (let k = 0; k < pos.count; k++) pos.setY(k, pos.getY(k) + Math.sin(Math.atan2(pos.getZ(k), pos.getX(k)) * stakes * 1.5) * h * 0.035);
  rim.computeVertexNormals();
  parts.push(crafted(rim.translate(0, h, 0), '#d2a262', { shade: 0.1, round: true, grain: [3, 9, 3] }));
  return parts;
}

/** The mender's basket: wicker, under a white cloth with a red cross. */
export function basketGeometry(rows: number): Geo {
  const cloth = new THREE.SphereGeometry(0.098, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.48, 1);
  const pos = cloth.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // Folds, deepest at the hem.
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const hem = 1 - pos.getY(i) / 0.047;
    const k = 1 + Math.sin(a * 7) * 0.05 * hem;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) - hem * hem * 0.012, pos.getZ(i) * k);
  }
  cloth.computeVertexNormals();
  return merged([
    ...wickerParts(0.1, 0.095, 9, rows),
    crafted(cloth.translate(0, 0.095, 0), '#fffaf0', { shade: 0.2, round: true, grain: [5, 5, 5] }),
    crafted(new THREE.BoxGeometry(0.105, 0.012, 0.034).translate(0, 0.143, 0), '#d8323c', { shade: 0 }),
    crafted(new THREE.BoxGeometry(0.034, 0.012, 0.105).translate(0, 0.143, 0), '#d8323c', { shade: 0 }),
  ]);
}

/** A split log or rail along x: uneven, bark on the back, pale where it was cleft. */
function cleft(len: number, r: number, seed: number, color: string): Geo {
  const g = new THREE.CylinderGeometry(r, r * 0.92, len, 6, 3).rotateZ(Math.PI / 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    // Same spot, same push, so the ends stay closed.
    const k = 0.8 + 0.4 * hash01(x, y * 10, z * 10, seed);
    const sag = Math.sin((x / len + 0.5) * Math.PI) * r * 0.35;
    pos.setXYZ(i, x, y * k - sag, z * k);
  }
  return crafted(g, color, { grain: [1.1, 11, 11], shade: 0.3 });
}

/** A pusher's battering log: a bound trunk on two forked posts, driving along -z. */
export function ramGeometry(): Geo {
  const parts: Geo[] = [
    crafted(new THREE.CylinderGeometry(0.076, 0.082, 0.3, 11, 2).rotateX(Math.PI / 2).translate(0, 0.125, 0), '#7a5233', { grain: [11, 11, 1.4], round: true }),
    // End grain: rings, darker heart.
    crafted(new THREE.CylinderGeometry(0.07, 0.074, 0.012, 11).rotateX(Math.PI / 2).translate(0, 0.125, 0.154), '#d9b27a', { shade: 0.1 }),
    crafted(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 8).rotateX(Math.PI / 2).translate(0, 0.125, 0.156), '#a87a48', { shade: 0 }),
    // The striking face, shod in brass.
    crafted(new THREE.CylinderGeometry(0.088, 0.088, 0.05, 11).rotateX(Math.PI / 2).translate(0, 0.125, -0.145), '#dba63c', { shade: 0.25, round: true, grain: [3, 3, 3] }),
    crafted(new THREE.SphereGeometry(0.05, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1).rotateX(-Math.PI / 2).translate(0, 0.125, -0.168), '#f0c860', { shade: 0.15, round: true }),
  ];
  for (const z of [-0.06, 0.08]) {
    for (const dz of [-0.011, 0, 0.011]) parts.push(crafted(new THREE.TorusGeometry(0.083, 0.0075, 4, 12).translate(0, 0.125, z + dz), '#d8c08a', { shade: 0.2, round: true, grain: [9, 9, 9] }));
  }
  for (const x of [-0.1, 0.1]) {
    parts.push(crafted(new THREE.CylinderGeometry(0.016, 0.022, 0.23, 6).rotateZ(-x * 1.2).translate(x, 0.11, 0.02), '#5d4229', { grain: [11, 1.2, 11] }));
  }
  return merged(parts);
}

/** One-way wall: a low stile of split wood, with gaps you can see through. */
export function stileGeometry(): Geo {
  const w = HEX_SIZE * 0.94;
  const parts: Geo[] = [];
  [-1, 0, 1].forEach((s, i) => {
    const h = 0.33 + hash01(i, 5) * 0.04;
    const post = cleft(h, 0.03, 40 + i, '#8a6a47');
    // Stood on end, a little out of true, its top cut on the slant.
    post.rotateZ(Math.PI / 2).rotateX((hash01(i, 6) - 0.5) * 0.12).translate((s * w) / 2, h / 2 - 0.01, 0);
    parts.push(post);
    parts.push(crafted(new THREE.CylinderGeometry(0.026, 0.029, 0.012, 6).rotateZ(0.25).translate((s * w) / 2, h - 0.006, 0), '#cfae7c', { shade: 0 }));
  });
  [0.12, 0.25].forEach((y, i) => parts.push(cleft(w * 1.08, 0.023, 50 + i, i ? '#b08a5c' : '#9c784e').rotateZ(i ? -0.035 : 0.03).translate(0, y, i ? 0.024 : -0.022)));
  return merged(parts);
}

/** A flag's pole: peeled ash, a rope binding where the cloth is tied, a gilt acorn on top. */
export function poleGeometry(height: number, ties: number[]): Geo {
  const acorn: [number, number][] = [[0, -0.006], [0.04, 0], [0.046, 0.024], [0.038, 0.03], [0.036, 0.05], [0.018, 0.088], [0, 0.1]];
  const parts: Geo[] = [
    crafted(new THREE.CylinderGeometry(0.02, 0.031, height, 8, 3).translate(0, height / 2, 0), '#d9c39a', { round: true, grain: [9, 0.9, 9], shade: 0.4 }),
    crafted(turned(acorn, 10).translate(0, height, 0), '#f2bd3c', { round: true, shade: 0.35 }),
    crafted(block(0.17, 0.09, 0.17, 0.8, 7).translate(0, 0.02, 0), '#8d8a7c', { round: true }),
  ];
  for (const y of ties) for (const dy of [-0.012, 0, 0.012]) parts.push(crafted(new THREE.TorusGeometry(0.029, 0.0065, 3, 7).rotateX(Math.PI / 2 + 0.12).translate(0, y + dy, 0), '#e8d8ae', { round: true, shade: 0.2 }));
  return merged(parts);
}

/** A fairy-ring toadstool: domed spotted cap over pale gills, a skirt round the stalk. */
export function toadstoolGeometry(cap: string, sides: number): Geo {
  const parts = [
    crafted(turned([[0.027, 0], [0.02, 0.02], [0.016, 0.05], [0.018, 0.085]], sides), '#f3e9d2', { round: true, grain: [9, 2, 9] }),
    crafted(new THREE.ConeGeometry(0.03, 0.014, sides, 1, true).translate(0, 0.055, 0), '#fff6e0', { shade: 0.1 }),
    crafted(turned([[0.016, 0.084], [0.05, 0.076], [0.066, 0.07]], sides), '#d9c7a2', { round: true, shade: 0, grain: [16, 2, 16] }),
    crafted(turned([[0.066, 0.07], [0.07, 0.078], [0.064, 0.1], [0.044, 0.122], [0.02, 0.132], [0, 0.134]], sides), cap, { round: true, shade: 0.4 }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4;
    const r = i ? 0.024 + (i % 3) * 0.013 : 0;
    parts.push(crafted(new THREE.OctahedronGeometry(0.0085 + (i % 2) * 0.003).scale(1, 0.5, 1).translate(Math.cos(a) * r, 0.133 - r * r * 9, Math.sin(a) * r), '#fffaf0', { shade: 0 }));
  }
  return merged(parts);
}

/** A terracotta pot standing on y = 0: `r` across the lip, `h` tall, with earth in it. */
export function potParts(r: number, h: number, sides: number, soil = true): Geo[] {
  const lip = h * 0.2;
  const clay = turned(
    [[0, 0.01], [r * 0.6, 0], [r * 0.64, 0.02], [r * 0.87, h - lip], [r * 0.97, h - lip], [r, h - lip * 0.8], [r, h - 0.03], [r * 0.96, h], [r * 0.87, h], [r * 0.84, h - 0.04], [r * 0.58, h * 0.08], [0, h * 0.09]],
    sides,
  );
  const parts = [crafted(clay, '#cb7449', { round: true, shade: 0.3, wrap: [3, 1.5] })];
  if (soil) parts.push(crafted(new THREE.CylinderGeometry(r * 0.85, r * 0.8, 0.05, sides).translate(0, h * 0.84, 0), '#2c2016', { shade: 0 }));
  return parts;
}

/** A dented zinc watering can, about 1.2 tall, its spout along -x. */
export function wateringCanParts(sides: number): Geo[] {
  const zinc = '#8fa09c';
  const pipe = (pts: [number, number, number][], r: number, n = 14, s = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, s);
  const rose = new THREE.CylinderGeometry(0.2, 0.09, 0.2, sides).rotateZ(Math.PI / 2 - 0.5).translate(-1.36, 1.2, 0);
  return [
    crafted(turned([[0, 0], [0.5, 0], [0.52, 0.03], [0.5, 0.07], [0.49, 0.45], [0.52, 0.48], [0.49, 0.51], [0.47, 0.86], [0.5, 0.9], [0.45, 0.92], [0.42, 0.9], [0.4, 0.6]], sides), zinc, { round: true, shade: 0.4, wrap: [2, 1] }),
    crafted(pipe([[-0.42, 0.22, 0], [-0.75, 0.42, 0], [-1.02, 0.85, 0], [-1.28, 1.16, 0]], 0.075), zinc, { round: true, shade: 0.3, wrap: [1.5, 1] }),
    crafted(rose, '#c9963e', { shade: 0.35 }),
    crafted(pipe([[-0.36, 0.86, 0], [-0.3, 1.24, 0], [0.12, 1.34, 0], [0.42, 1.08, 0], [0.6, 0.7, 0], [0.47, 0.32, 0]], 0.042, 20), '#76867f', { round: true, shade: 0.2 }),
    crafted(pipe([[-0.98, 0.8, 0], [-0.7, 0.92, 0], [-0.42, 0.82, 0]], 0.024, 8, 4), '#76867f', { round: true, shade: 0.1 }),
  ];
}

/** A sawn tree stump, `h` tall and `r` across the top, standing on y = 0. */
export function stumpGeometry(r: number, h: number): Geo {
  return merged([
    part(new THREE.CylinderGeometry(r, r * 1.14, h, 12).translate(0, h / 2, 0), '#7a5638', 0.4),
    part(new THREE.CylinderGeometry(r * 0.93, r * 0.93, 0.02, 12).translate(0, h + 0.008, 0), '#e0bd87', 0),
    part(new THREE.TorusGeometry(r * 0.6, 0.008, 3, 14).rotateX(Math.PI / 2).translate(0, h + 0.018, 0), '#b98d58', 0),
    part(new THREE.TorusGeometry(r * 0.3, 0.008, 3, 10).rotateX(Math.PI / 2).translate(0, h + 0.018, 0), '#b98d58', 0),
  ]);
}

/** Petal colours: strong enough to show against grass. */
export const PETAL_HUES = ['#ff8fb8', '#ffffff', '#ffc93c', '#b99bff'];

/** One petal, for the showers a flag or a win sets off: cupped, narrow at the foot, paler at the rim. */
export function petalGeometry(): Geo {
  const src = new THREE.IcosahedronGeometry(1, 1);
  src.deleteAttribute('uv');
  src.deleteAttribute('normal');
  const g = mergeVertices(src);
  src.dispose();
  const pos = g.getAttribute('position');
  const color = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const across = pos.getZ(i) * (0.34 + 0.3 * Math.sin(((x + 1) / 2) * Math.PI * 0.8));
    pos.setXYZ(i, x * 0.075, (pos.getY(i) * 0.07 + (x * x + across * across * 4) * 0.22) * 0.075, across * 0.12);
    color.fill(0.78 + 0.22 * ((x + 1) / 2), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

/** A whole model as one vertex-coloured geometry: one draw call, no moving parts. */
export function bakeModel(model: THREE.Object3D): Geo {
  const parts: Geo[] = [];
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const g = src.applyMatrix4(mesh.matrixWorld);
    for (const attr of Object.keys(g.attributes)) if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    const { color } = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(g);
  });
  return merged(parts);
}
