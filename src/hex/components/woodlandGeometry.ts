// The shapes the woodland is built from: trees, bushes, flowers, mushrooms,
// baskets, logs. Each is one merged, flat-shaded, vertex-coloured geometry, so
// a kind of thing is one draw call however many parts it has or copies stand
// about. Foliage is near-white: the instance colour decides the hue.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

export function tallTreeGeometry(detail: number): Geo {
  const crown: [number, number, number][] = [
    [0.95, 0.42, 0],
    [1.4, 0.38, 0.08],
    [1.82, 0.26, -0.04],
  ];
  return merged([
    part(new THREE.CylinderGeometry(0.05, 0.09, 1.1, 6).translate(0, 0.5, 0), '#d8cdb8'),
    ...crown.map(([y, r, x], i) => part(lump(r, detail, 0.28, i + 9).scale(1, 1.15, 1).translate(x, y, 0), LEAF, 0.45)),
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

export function reedGeometry(): Geo {
  const parts: Geo[] = [];
  for (let i = 0; i < 3; i++) {
    const h = 0.26 + i * 0.05;
    const x = (i - 1) * 0.035;
    const z = (i % 2) * 0.03;
    parts.push(part(new THREE.CylinderGeometry(0.005, 0.008, h, 4).translate(x, h / 2, z), '#a9c26a'));
    parts.push(part(new THREE.CylinderGeometry(0.015, 0.015, 0.07, 6).translate(x, h, z), '#7a4a2a', 0.2));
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

/** A bramble: a dark thicket, canes arching out of it, blackberries. */
export function brambleGeometry(): Geo {
  const parts = [
    part(lump(0.75, 1, 0.3, 40).translate(0, 0.25, 0), '#41552c', 0.55),
    part(lump(0.6, 0, 0.3, 41).translate(0.6, 0.12, 0.3), '#4b6033', 0.55),
    part(lump(0.55, 0, 0.3, 42).translate(-0.55, 0.12, -0.25), '#394b28', 0.55),
  ];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    parts.push(
      part(new THREE.TorusGeometry(0.8, 0.028, 3, 5, Math.PI).translate(0.8, 0.1, 0).rotateY(a), '#6b4436', 0.2),
      part(new THREE.OctahedronGeometry(0.075).translate(Math.cos(a) * 0.62, 0.72, Math.sin(a) * 0.62), '#5a1f52', 0.2),
      part(new THREE.OctahedronGeometry(0.06).translate(Math.cos(a + 0.6) * 0.8, 0.45, Math.sin(a + 0.6) * 0.8), '#8d2449', 0.2),
    );
  }
  return merged(parts);
}

/** A woven basket under a white first-aid cloth. */
export function basketGeometry(): Geo {
  const parts = [
    part(new THREE.CylinderGeometry(0.1, 0.075, 0.09, 10).translate(0, 0.045, 0), '#c08a4a', 0.4),
    part(new THREE.TorusGeometry(0.1, 0.012, 5, 12).rotateX(Math.PI / 2).translate(0, 0.09, 0), '#a8743a', 0),
  ];
  // A white cloth with a red cross: it is the ✚ hex, and reads as one from above.
  parts.push(
    part(new THREE.SphereGeometry(0.092, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1).translate(0, 0.088, 0), '#ffffff', 0.12),
    part(new THREE.BoxGeometry(0.1, 0.012, 0.032).translate(0, 0.13, 0), '#d8323c', 0),
    part(new THREE.BoxGeometry(0.032, 0.012, 0.1).translate(0, 0.13, 0), '#d8323c', 0),
  );
  return merged(parts);
}

/** A pusher's battering log: two posts and a bound log, driving along -z. */
export function ramGeometry(): Geo {
  const bark = new THREE.CylinderGeometry(0.075, 0.075, 0.3, 9).rotateX(Math.PI / 2).translate(0, 0.12, 0);
  const cap = new THREE.CylinderGeometry(0.085, 0.085, 0.035, 9).rotateX(Math.PI / 2).translate(0, 0.12, -0.15);
  return merged([
    part(bark, '#8b5e3a', 0.35),
    part(cap, '#d9a441', 0.2),
    part(new THREE.BoxGeometry(0.03, 0.2, 0.03).translate(0.1, 0.1, 0.06), '#5d4229', 0.2),
    part(new THREE.BoxGeometry(0.03, 0.2, 0.03).translate(-0.1, 0.1, 0.06), '#5d4229', 0.2),
  ]);
}

/** One-way wall: a low stile with a gap you can see through. */
export function stileGeometry(): Geo {
  const w = HEX_SIZE * 0.94;
  const parts = [-1, 0, 1].map((s) =>
    part(new THREE.CylinderGeometry(0.024, 0.03, 0.34, 6).translate((s * w) / 2, 0.17, 0), '#9a7348'),
  );
  for (const y of [0.13, 0.26]) parts.push(part(new THREE.BoxGeometry(w, 0.035, 0.028).translate(0, y, 0), '#b88c5a', 0.2));
  return merged(parts);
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

/** One petal, for the showers a flag or a win sets off. */
export function petalGeometry(): Geo {
  return part(new THREE.OctahedronGeometry(0.075).scale(1, 0.16, 0.6), '#ffffff', 0);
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
