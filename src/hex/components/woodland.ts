// The woodland itself: hedges for walls, banners for flags, mushroom rings
// for portals, a mender's basket on each wrench hex, and the glade the course
// stands in. Placement is ./woodlandLayout (pure); this file is the three.js.
//
// Everything repeated is one InstancedMesh, so a whole wood costs a couple of
// dozen draw calls. The wind is a vertex shader nudge: no geometry is touched
// per frame, and under reduced motion `tick` is simply never called.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexKey, parseKey } from '../engine';
import type { Hex, HexBoardDef } from '../engine';
import { HEX_SIZE, boardBounds, edgeMidpoint, facingVector, facingYaw, hexToWorld } from './hexLayout';
import {
  DITCH_Y,
  GLADE_REACH,
  gladeFor,
  groundHeight,
  hash01,
  hedgeFor,
  meadowSpots,
  reedSpots,
  rimDistance,
  type Spot,
} from './woodlandLayout';

export interface WoodlandOptions {
  /** The grass texture, if it loaded. */
  grass: THREE.Texture | null;
  /** 'high' = TV and desktop; 'standard' = phones: a thinner wood, no tree shadows. */
  high: boolean;
  portalColor: (color: string) => string;
}

export interface Woodland {
  group: THREE.Group;
  /** Wind, swirling portals, fireflies, butterflies. */
  tick(dt: number): void;
  /** Drive the pusher's log at `pos`, if there is one. */
  ram(pos: Hex): void;
  /** Run the logs; true while one is still moving. */
  step(dt: number): boolean;
  /** Turn the banners to a camera sitting at this yaw (radians). Cheap; every frame. */
  face(yaw: number): void;
  dispose(): void;
}

type Geo = THREE.BufferGeometry;

// ---------------------------------------------------------------- geometry
/** Ready a part for merging: flat-shaded, coloured top-light to bottom-dark. */
function part(geom: Geo, color: string, shade = 0.35): Geo {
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
function lump(radius: number, detail: number, rough: number, seed: number): Geo {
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

function merged(parts: Geo[]): Geo {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** Leaves are near-white-green so the instance tint decides the hue. */
const LEAF = '#e4f2cf';

function oakGeometry(detail: number): Geo {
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

function tallTreeGeometry(detail: number): Geo {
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

function firGeometry(): Geo {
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

function tuftGeometry(): Geo {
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
function flowerGeometry(stem: boolean): Geo {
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

function reedGeometry(): Geo {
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

function mushroomGeometry(cap: string): Geo {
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
function bushGeometry(detail: number): Geo {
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
function brambleGeometry(): Geo {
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
function basketGeometry(): Geo {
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
function ramGeometry(): Geo {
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
function stileGeometry(): Geo {
  const w = HEX_SIZE * 0.94;
  const parts = [-1, 0, 1].map((s) =>
    part(new THREE.CylinderGeometry(0.024, 0.03, 0.34, 6).translate((s * w) / 2, 0.17, 0), '#9a7348'),
  );
  for (const y of [0.13, 0.26]) parts.push(part(new THREE.BoxGeometry(w, 0.035, 0.028).translate(0, y, 0), '#b88c5a', 0.2));
  return merged(parts);
}

// --------------------------------------------------------------- materials
interface Wind {
  time: { value: number };
}

/** Add a line of vertex motion that can read `uWind`, the wind's clock in seconds. */
function moving<M extends THREE.Material>(mat: M, wind: Wind, key: string, glsl: string): M {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${glsl}`);
  };
  // three shares compiled programs by this key, so each motion needs its own.
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Lean whatever is high up in the instance; the root never moves. */
const windy = (mat: THREE.MeshStandardMaterial, wind: Wind, strength: number) =>
  moving(
    mat,
    wind,
    `wind-${strength}`,
    `#ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.6;
      float lean = max(0.0, transformed.y) * ${strength.toFixed(3)};
      transformed.x += (sin(uWind * 1.3 + ph) + 0.4 * sin(uWind * 3.1 + ph * 2.0)) * lean;
      transformed.z += sin(uWind * 1.1 + ph * 1.7) * lean * 0.6;
    #endif`,
  );

/** A swallow-tailed race banner with its number. The last flag is the finish: chequered. */
function bannerTexture(n: number, last: boolean): THREE.CanvasTexture {
  const w = 256;
  const h = 168;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w - 44, h / 2);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = last ? '#c22f3a' : '#f5b921';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = last ? '#ffffff' : '#fff3cd';
    const s = 14;
    for (let x = 0; x * s < w; x++) {
      if (last) {
        for (const row of [0, 1]) if ((x + row) % 2 === 0) {
          ctx.fillRect(x * s, row * s, s, s);
          ctx.fillRect(x * s, h - (row + 1) * s, s, s);
        }
      } else if (x === 0) {
        ctx.fillRect(0, 0, w, 10);
        ctx.fillRect(0, h - 10, w, 10);
      }
    }
    ctx.fillStyle = last ? '#ffffff' : '#3a2206';
    ctx.font = `900 ${last ? 120 : 150}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), w * 0.42, h * 0.54);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The portal's slow spiral, white so the portal's own colour tints it. */
function swirlTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const glow = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    glow.addColorStop(0, 'rgba(255,255,255,0.95)');
    glow.addColorStop(0.35, 'rgba(255,255,255,0.4)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 3; arm++) {
      for (let i = 0; i < 40; i++) {
        const a0 = (arm * Math.PI * 2) / 3 + i * 0.11;
        const r0 = 10 + i * 2.6;
        ctx.globalAlpha = 1 - i / 42;
        ctx.lineWidth = 9 - i * 0.18;
        ctx.beginPath();
        ctx.moveTo(size / 2 + Math.cos(a0) * r0, size / 2 + Math.sin(a0) * r0);
        ctx.lineTo(size / 2 + Math.cos(a0 + 0.11) * (r0 + 2.6), size / 2 + Math.sin(a0 + 0.11) * (r0 + 2.6));
        ctx.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round dot, for fireflies. */
function dotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }
  return new THREE.CanvasTexture(canvas);
}

// Leaf hues, picked by an instance's 0-1 tint.
// Darker and bluer than the grass: a wall has to read as a wall at a glance.
const HEDGE_GREENS = ['#2f6130', '#38703a', '#28552b', '#447a38'];
const TREE_GREENS = ['#6d9a3f', '#86ad48', '#5c8a45', '#a3b24a', '#c9a23f', '#7ba355'];
const FIR_GREENS = ['#3f7050', '#4c7d55', '#37644a'];
const BUSH_GREENS = ['#6b9440', '#7fa34a', '#557f3c'];
const PETALS = ['#ffffff', '#ffd1e3', '#fff0a8', '#d9c6ff'];
const pick = (list: string[], t: number) => list[Math.min(list.length - 1, Math.floor(t * list.length))];

const RAM_SECONDS = 0.6;
const BANNER_W = 0.84;
const BANNER_H = 0.55;
const POLE_H = 1.3;

export function buildWoodland(board: HexBoardDef, opts: WoodlandOptions): Woodland {
  const bounds = boardBounds(board);
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const wind: Wind = { time: { value: 0 } };
  const m = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const color = new THREE.Color();

  const matte = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  const leafMat = keep(windy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), wind, 0.022));
  const grassMat = keep(windy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), wind, 0.16));

  interface Drop {
    shadow?: boolean;
    receive?: boolean;
    hues?: string[];
    squash?: number;
  }
  const scatter = (geom: Geo, mat: THREE.Material, spots: Spot[], o: Drop = {}) => {
    keep(geom);
    if (!spots.length) return;
    const mesh = keep(new THREE.InstancedMesh(geom, mat, spots.length));
    spots.forEach((s, i) => {
      quat.setFromAxisAngle(up, s.yaw);
      mesh.setMatrixAt(i, m.compose(at.set(s.x, s.y, s.z), quat, size.set(s.scale, s.scale * (o.squash ?? 1), s.scale)));
      if (o.hues) mesh.setColorAt(i, color.set(pick(o.hues, s.tint)));
    });
    mesh.castShadow = o.shadow === true;
    mesh.receiveShadow = o.receive === true;
    group.add(mesh);
  };

  // ------------------------------------------------------------------ hedges
  const hedges = board.walls.filter((w) => !w.oneWay).map(hedgeFor);
  scatter(part(lump(1, 1, 0.32, 60), LEAF, 0.5), leafMat, hedges.flatMap((h) => h.leaves), {
    shadow: true,
    receive: true,
    hues: HEDGE_GREENS,
  });
  scatter(flowerGeometry(false), matte, hedges.flatMap((h) => h.flowers), { hues: PETALS });

  const stiles = board.walls.filter((w) => w.oneWay);
  if (stiles.length) {
    const spots = stiles.map((w): Spot => {
      const mid = edgeMidpoint(w, w.side);
      const v = facingVector(w.side);
      return { x: mid.x, y: 0, z: mid.z, scale: 1, yaw: Math.atan2(-v.x, -v.z), tint: 0 };
    });
    scatter(stileGeometry(), matte, spots, { shadow: true });
    // A chalk arrow over the stile, pointing the way that is open.
    const arrow = new THREE.Shape();
    arrow.moveTo(0, 0.15);
    arrow.lineTo(0.09, 0.02);
    arrow.lineTo(0.035, 0.02);
    arrow.lineTo(0.035, -0.13);
    arrow.lineTo(-0.035, -0.13);
    arrow.lineTo(-0.035, 0.02);
    arrow.lineTo(-0.09, 0.02);
    const geom = keep(new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2));
    const mat = keep(new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.9, depthWrite: false }));
    for (const w of stiles) {
      const mid = edgeMidpoint(w, w.side);
      // 'out' stops leaving this cell, so the open way is inward.
      const open = w.oneWay === 'out' ? (((w.side + 3) % 6) as typeof w.side) : w.side;
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(mid.x, 0.02, mid.z);
      mesh.rotation.y = facingYaw(open);
      group.add(mesh);
    }
  }

  // --------------------------------------------------- grass, flowers, reeds
  const meadow = meadowSpots(board);
  scatter(tuftGeometry(), grassMat, meadow.tufts, { hues: BUSH_GREENS });
  scatter(flowerGeometry(true), grassMat, meadow.flowers, { hues: PETALS });
  scatter(reedGeometry(), grassMat, reedSpots(board));

  // ------------------------------------------------------------------- flags
  const flags: { pos: Hex; n: number }[] = [];
  const portals: { pos: Hex; color: string }[] = [];
  const wrenches: Hex[] = [];
  for (const key of Object.keys(board.cells)) {
    const t = board.cells[key];
    if (t.kind === 'checkpoint') flags.push({ pos: parseKey(key), n: t.n });
    else if (t.kind === 'portal') portals.push({ pos: parseKey(key), color: t.color });
    else if (t.kind === 'wrench') wrenches.push(parseKey(key));
  }
  for (const f of board.flags ?? []) flags.push({ pos: f.pos, n: f.n });
  const lastFlag = Math.max(0, ...flags.map((f) => f.n));

  const banners: THREE.Group[] = [];
  if (flags.length) {
    const poleGeom = keep(
      merged([
        part(new THREE.CylinderGeometry(0.022, 0.03, POLE_H, 7).translate(0, POLE_H / 2, 0), '#e9dcc0'),
        part(new THREE.IcosahedronGeometry(0.05, 1).translate(0, POLE_H + 0.03, 0), '#f5c542', 0.2),
      ]),
    );
    // Cloth hangs from the pole (x = 0) and ripples more the further out it is.
    const clothGeom = keep(new THREE.PlaneGeometry(BANNER_W, BANNER_H, 10, 1).translate(BANNER_W / 2 + 0.02, 0, 0));
    for (const f of flags) {
      const c = hexToWorld(f.pos);
      const flag = new THREE.Group();
      // The back corner, so a racer standing on the flag hides neither.
      flag.position.set(c.x - 0.27, 0, c.z - 0.33);
      const pole = new THREE.Mesh(poleGeom, matte);
      pole.castShadow = true;
      const clothMat = keep(
        new THREE.MeshStandardMaterial({
          map: keep(bannerTexture(f.n, f.n === lastFlag)),
          alphaTest: 0.5,
          side: THREE.DoubleSide,
          roughness: 0.8,
          emissive: '#ffffff',
          emissiveIntensity: 0.12,
        }),
      );
      clothMat.emissiveMap = clothMat.map;
      moving(clothMat, wind, 'banner-wave', 'transformed.z += sin(uWind * 4.0 - position.x * 9.0) * position.x * 0.09;');
      const cloth = new THREE.Mesh(clothGeom, clothMat);
      cloth.position.y = POLE_H - BANNER_H / 2 - 0.03;
      cloth.castShadow = true;
      flag.add(pole, cloth);
      group.add(flag);
      banners.push(flag);
    }
    // A ring of flowers marks the flag's own hex from any angle.
    const ring: Spot[] = [];
    for (const f of flags) {
      const c = hexToWorld(f.pos);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        ring.push({ x: c.x + Math.cos(a) * 0.42, y: 0, z: c.z + Math.sin(a) * 0.42, scale: 0.85 + (i % 3) * 0.12, yaw: a, tint: (i % 2) * 0.6 });
      }
    }
    scatter(flowerGeometry(true), grassMat, ring, { hues: ['#ffd23f', '#ffffff'] });
  }

  // ------------------------------------------------------------------ pushers
  interface Ram {
    log: THREE.Mesh;
    home: THREE.Vector3;
    dir: { x: number; z: number };
    /** Seconds into the shove; negative = at rest. */
    t: number;
  }
  const rams = new Map<string, Ram>();
  if (board.pushers?.length) {
    const geom = keep(ramGeometry());
    for (const p of board.pushers) {
      const c = hexToWorld(p.pos);
      const dir = facingVector(p.facing);
      const log = new THREE.Mesh(geom, matte);
      log.position.set(c.x - dir.x * 0.4, 0, c.z - dir.z * 0.4);
      log.rotation.y = facingYaw(p.facing);
      log.castShadow = true;
      group.add(log);
      rams.set(hexKey(p.pos), { log, home: log.position.clone(), dir, t: -1 });
    }
  }

  // ----------------------------------------------------------- mender's baskets
  scatter(
    basketGeometry(),
    matte,
    wrenches.map((h) => {
      const c = hexToWorld(h);
      return { x: c.x + 0.24, y: 0, z: c.z - 0.28, scale: 1.55, yaw: 0.5, tint: 0 };
    }),
    { shadow: true },
  );

  // ---------------------------------------------------------- portals: fairy rings
  const swirls: THREE.Mesh[] = [];
  if (portals.length) {
    const tex = keep(swirlTexture());
    const discGeom = keep(new THREE.CircleGeometry(0.4, 28).rotateX(-Math.PI / 2));
    const byColor = new Map<string, Hex[]>();
    for (const p of portals) byColor.set(p.color, [...(byColor.get(p.color) ?? []), p.pos]);
    for (const [name, list] of byColor) {
      const hue = opts.portalColor(name);
      const discMat = keep(
        new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(hue).lerp(new THREE.Color('#fff'), 0.35), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      const ring: Spot[] = [];
      for (const pos of list) {
        const c = hexToWorld(pos);
        const disc = new THREE.Mesh(discGeom, discMat);
        disc.position.set(c.x, 0.014, c.z);
        group.add(disc);
        swirls.push(disc);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + 0.2;
          ring.push({ x: c.x + Math.cos(a) * 0.4, y: 0, z: c.z + Math.sin(a) * 0.4, scale: 0.9 + hash01(pos.q, pos.r, i, 70) * 0.6, yaw: a * 3, tint: 0 });
        }
      }
      const glowCap = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: hue, emissiveIntensity: 0.35 }));
      scatter(mushroomGeometry(hue), glowCap, ring, { shadow: true });
    }
  }

  // --------------------------------------------------------------- the glade
  const centres = Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)));
  const glade = gladeFor(centres, bounds, opts.high ? 1 : 0.55);

  const reach = GLADE_REACH + 7;
  const gw = bounds.width + reach * 2;
  const gd = bounds.depth + reach * 2;
  const cells = opts.high ? 84 : 52;
  const ground = keep(new THREE.PlaneGeometry(gw, gd, cells, cells).rotateX(-Math.PI / 2));
  ground.translate(bounds.centre.x, 0, bounds.centre.z);
  {
    const pos = ground.getAttribute('position');
    const uv = ground.getAttribute('uv');
    const c = new Float32Array(pos.count * 4);
    const soil = new THREE.Color('#3c3020');
    const grass = new THREE.Color('#5f8a42');
    const wood = new THREE.Color('#3f6236');
    const haze = new THREE.Color('#9dbb84');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const d = rimDistance(centres, x, z);
      pos.setY(i, groundHeight(d, x, z));
      uv.setXY(i, x * 0.5, z * 0.5);
      const s = THREE.MathUtils.smoothstep;
      color.copy(soil).lerp(grass, s(d, 0.5, 1.7)).lerp(wood, s(d, 3, 7)).lerp(haze, s(d, 9, reach - 1));
      const mottled = 0.92 + 0.14 * hash01(Math.round(x * 2), Math.round(z * 2), 80);
      c.set([color.r * mottled, color.g * mottled, color.b * mottled, 1 - s(d, reach - 5, reach - 1)], i * 4);
    }
    ground.setAttribute('color', new THREE.BufferAttribute(c, 4));
    ground.computeVertexNormals();
  }
  // Transparent only so the far edge can dissolve into the stage behind it.
  // The tiles use this texture once each; the ground needs its own repeating copy.
  let groundMap: THREE.Texture | null = null;
  if (opts.grass) {
    groundMap = keep(opts.grass.clone());
    groundMap.wrapS = groundMap.wrapT = THREE.RepeatWrapping;
  }
  const groundMat = keep(
    new THREE.MeshStandardMaterial({ vertexColors: true, map: groundMap, roughness: 1, transparent: true }),
  );
  const floor = new THREE.Mesh(ground, groundMat);
  floor.receiveShadow = true;
  floor.renderOrder = -2;
  group.add(floor);

  const detail = opts.high ? 1 : 0;
  const kind = (k: number) => glade.trees.filter((s) => Math.floor(hash01(s.x, s.z, 90) * 3) === k);
  scatter(oakGeometry(detail), leafMat, kind(0), { shadow: opts.high, hues: TREE_GREENS });
  scatter(tallTreeGeometry(detail), leafMat, kind(1), { shadow: opts.high, hues: TREE_GREENS });
  scatter(firGeometry(), leafMat, kind(2), { shadow: opts.high, hues: FIR_GREENS });
  scatter(bushGeometry(detail), leafMat, glade.bushes, { shadow: opts.high, hues: BUSH_GREENS, squash: 0.8 });
  scatter(brambleGeometry(), matte, glade.brambles, { hues: ['#ffffff', '#d8d2c0', '#c9d6b8'] });
  scatter(part(lump(1, 0, 0.5, 52), '#a7a598', 0.4), matte, glade.rocks, { shadow: opts.high, squash: 0.7, hues: ['#ffffff', '#dcd8cc', '#c4c8bd'] });
  scatter(mushroomGeometry('#d2453a'), matte, glade.mushrooms, {});
  scatter(tuftGeometry(), grassMat, glade.tufts, { hues: BUSH_GREENS });

  // ------------------------------------------------- fireflies and butterflies
  const flies = opts.high ? 36 : 16;
  const flyPos = new Float32Array(flies * 3);
  const flyGeom = keep(new THREE.BufferGeometry());
  flyGeom.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flyMat = keep(
    new THREE.PointsMaterial({ map: keep(dotTexture()), color: '#ffe79a', size: 0.17, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  const points = new THREE.Points(flyGeom, flyMat);
  points.frustumCulled = false;
  group.add(points);

  interface Butterfly {
    body: THREE.Group;
    wings: [THREE.Mesh, THREE.Mesh];
    seed: number;
  }
  const butterflies: Butterfly[] = [];
  const wing = new THREE.Shape();
  wing.moveTo(0, -0.05);
  wing.quadraticCurveTo(0.1, -0.1, 0.09, -0.01);
  wing.quadraticCurveTo(0.14, 0.09, 0.03, 0.07);
  wing.lineTo(0, 0.02);
  const wingGeom = keep(new THREE.ShapeGeometry(wing, 4).rotateX(-Math.PI / 2));
  ['#ff9b3d', '#8fc7ff', '#ffe066'].forEach((hue, i) => {
    const mat = keep(new THREE.MeshStandardMaterial({ color: hue, side: THREE.DoubleSide, roughness: 0.8, emissive: hue, emissiveIntensity: 0.25 }));
    const body = new THREE.Group();
    const right = new THREE.Mesh(wingGeom, mat);
    const left = new THREE.Mesh(wingGeom, mat);
    left.scale.x = -1;
    body.add(left, right);
    group.add(body);
    butterflies.push({ body, wings: [left, right], seed: i * 11.7 });
  });

  let time = 0;
  const pose = () => {
    wind.time.value = time;
    const { centre, width, depth } = bounds;
    for (let i = 0; i < flies; i++) {
      const a = hash01(i, 101) * Math.PI * 2;
      const out = 0.52 + hash01(i, 102) * 0.35;
      flyPos[i * 3] = centre.x + Math.cos(a) * width * out + Math.sin(time * 0.31 + i * 2.1) * 0.7;
      flyPos[i * 3 + 1] = 0.35 + hash01(i, 103) * 0.9 + Math.sin(time * 0.7 + i) * 0.25;
      flyPos[i * 3 + 2] = centre.z + Math.sin(a) * depth * out + Math.cos(time * 0.27 + i * 1.7) * 0.7;
    }
    flyGeom.getAttribute('position').needsUpdate = true;
    flyMat.opacity = 0.75 + 0.2 * Math.sin(time * 1.9);
    for (const b of butterflies) {
      const t = time * 0.16 + b.seed;
      const x = centre.x + Math.sin(t) * width * 0.5 + Math.sin(t * 3.7) * 0.8;
      const z = centre.z + Math.cos(t * 0.8) * depth * 0.5 + Math.cos(t * 4.3) * 0.6;
      b.body.rotation.y = Math.atan2(x - b.body.position.x, z - b.body.position.z) + Math.PI;
      b.body.position.set(x, 0.75 + Math.sin(t * 9) * 0.14, z);
      const flap = 0.25 + Math.abs(Math.sin(time * 9 + b.seed)) * 1.05;
      b.wings[0].rotation.z = -flap;
      b.wings[1].rotation.z = flap;
    }
    swirls.forEach((s, i) => (s.rotation.y = time * (i % 2 ? -0.8 : 0.8)));
  };
  pose();

  return {
    group,
    tick(dt) {
      time += dt;
      pose();
    },
    ram(pos) {
      const r = rams.get(hexKey(pos));
      if (r) r.t = 0;
    },
    step(dt) {
      let moving = false;
      for (const r of rams.values()) {
        if (r.t < 0) continue;
        r.t += dt;
        if (r.t >= RAM_SECONDS) r.t = -1;
        else moving = true;
        // Out fast, back slow.
        const u = r.t < 0 ? 1 : r.t / RAM_SECONDS;
        const out = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;
        r.log.position.set(r.home.x + r.dir.x * out * 0.35, 0, r.home.z + r.dir.z * out * 0.35);
      }
      return moving;
    },
    face(yaw) {
      for (const b of banners) b.rotation.y = yaw;
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}

/** How deep the course's own earth goes: down to the ditch, so the slab is a cliff. */
export const CLIFF_DEPTH = -DITCH_Y;
