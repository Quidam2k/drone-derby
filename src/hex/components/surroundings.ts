// The garden the course stands in: a brick-edged bed, a worn path round it,
// stone walls with an orchard over them, a glasshouse in the corner, and the
// gardener's things left lying about. We are mouse-sized, so a flowerpot towers.
//
// Everything made of wood, clay, stone or tin is merged into a few meshes by
// where it stands, wearing one grain texture. The high things stand in three
// groups, north, east and west, so whichever one the camera swings behind can
// be lifted out of the way.

import * as THREE from 'three';
import type { BoardBounds, Ground } from './hexLayout';
import { climberGeometry } from './foliage';
import {
  EDGING,
  GLADE_REACH,
  PATH,
  WALL,
  gateX,
  groundHeight,
  hash01,
  outside,
  pathDistance,
  rimDistance,
  ringSpots,
  seeded,
  type Spot,
} from './woodlandLayout';
import { block, crafted, merged, potParts, wateringCanParts, wickerParts, type Geo } from './woodlandGeometry';

// ---------------------------------------------------------------- textures
/** Smooth noise that tiles every `period` steps. */
function tiledNoise(x: number, y: number, period: number, seed: number): number {
  const at = (i: number, j: number) => hash01(((i % period) + period) % period, ((j % period) + period) % period, seed);
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const s = u * u * (3 - 2 * u);
  const t = v * v * (3 - 2 * v);
  return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
}

function dataTexture(size: number, paint: (u: number, v: number) => [number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = paint(x / size, y / size);
      for (let k = 0; k < 3; k++) data[(y * size + x) * 4 + k] = Math.max(0, Math.min(255, c[k] * 255));
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Wear and tear, near white: blotches, streaks and pits, for wood, clay, tin and stone alike. */
export function grainTexture(size: number): THREE.DataTexture {
  return dataTexture(size, (u, v) => {
    const soft = tiledNoise(u * 4, v * 4, 4, 1) * 0.5 + tiledNoise(u * 9, v * 9, 9, 2) * 0.3 + tiledNoise(u * 21, v * 21, 21, 3) * 0.2;
    const fine = tiledNoise(u * 58, v * 58, 58, 4);
    const pit = Math.max(0, tiledNoise(u * 30, v * 30, 30, 5) - 0.74) * 2.4;
    const l = 0.62 + soft * 0.4 + (fine - 0.5) * 0.16 - pit;
    return [l, l * (0.985 + soft * 0.02), l * 0.965];
  });
}

/** Old stone laid dry: courses of uneven stones, dark joints, lichen. One tile is 4 units long, 2 high. */
function wallTexture(size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size / 2;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(size / 400, size / 400);
    ctx.fillStyle = '#332d23';
    ctx.fillRect(0, 0, 400, 200);
    const rnd = seeded(12);
    const hues = ['#9a8f7a', '#857c6b', '#a89a80', '#766f62', '#8f8672', '#a08c70'];
    const rows = [0, 27, 50, 80, 104, 132, 155, 178, 200];
    for (let r = 0; r < rows.length - 1; r++) {
      const y = rows[r];
      const h = rows[r + 1] - y;
      let x = rnd() * 30;
      const end = x + 400;
      while (x < end - 8) {
        const w = Math.min(end - x, 24 + rnd() * 44);
        const hue = hues[Math.floor(rnd() * hues.length)];
        const jog = (rnd() - 0.5) * 4;
        const knobs = Array.from({ length: 14 }, () => 0.88 + rnd() * 0.12);
        const flecks = Array.from({ length: 16 }, () => [rnd(), rnd(), rnd()]);
        // Drawn twice, a tile apart, so stones wrap round the seam.
        for (const dx of [0, -400]) {
          const cx = x + dx + w / 2;
          const cy = y + h / 2 + jog * 0.4;
          ctx.beginPath();
          for (let k = 0; k <= 14; k++) {
            const a = (k / 14) * Math.PI * 2;
            const sq = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), 0.28);
            const px = cx + sq(Math.cos(a)) * (w / 2 - 0.5) * knobs[k % 14];
            const py = cy + sq(Math.sin(a)) * (h / 2 - 0.3) * knobs[(k + 3) % 14];
            if (k) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
          }
          ctx.closePath();
          ctx.save();
          ctx.clip();
          const g = ctx.createLinearGradient(cx - w * 0.3, cy - h / 2, cx + w * 0.2, cy + h / 2);
          g.addColorStop(0, '#bdb196');
          g.addColorStop(0.22, hue);
          g.addColorStop(0.8, hue);
          g.addColorStop(1, '#5c5546');
          ctx.fillStyle = g;
          ctx.fillRect(cx - w, cy - h, w * 2, h * 2);
          for (const [a, b, c] of flecks) {
            ctx.fillStyle = c < 0.3 ? 'rgba(196,190,120,0.35)' : c < 0.6 ? 'rgba(40,36,28,0.3)' : 'rgba(235,225,200,0.2)';
            ctx.beginPath();
            ctx.ellipse(cx + (a - 0.5) * w, cy + (b - 0.5) * h, 1 + c * 3.4, 0.8 + c * 2, a * 3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        x += w;
      }
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Bare ground: trodden earth with grit, pebbles, bark and fallen leaves in it. */
function litterTexture(size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(size / 256, size / 256);
    ctx.fillStyle = '#7a614a';
    ctx.fillRect(0, 0, 256, 256);
    const rnd = seeded(29);
    const wrapped = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
      for (const dx of [0, x < r ? 256 : x > 256 - r ? -256 : 0]) for (const dy of [0, y < r ? 256 : y > 256 - r ? -256 : 0]) draw(x + dx, y + dy);
    };
    for (let i = 0; i < 520; i++) {
      const r = 3 + rnd() * 15;
      const dark = rnd() < 0.5;
      const turn = rnd() * 3;
      wrapped(rnd() * 256, rnd() * 256, 20, (x, y) => {
        ctx.fillStyle = dark ? 'rgba(52,38,26,0.16)' : 'rgba(178,146,106,0.13)';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.6, turn, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    for (let i = 0; i < 420; i++) {
      const r = 0.8 + rnd() ** 3 * 5.5;
      const l = 105 + rnd() * 90;
      const turn = rnd() * 3;
      wrapped(rnd() * 256, rnd() * 256, 8, (x, y) => {
        ctx.fillStyle = 'rgba(30,20,12,0.5)';
        ctx.beginPath();
        ctx.ellipse(x + r * 0.25, y + r * 0.35, r * 1.06, r * 0.8, turn, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${l},${l * 0.92},${l * 0.78})`;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.72, turn, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    for (let i = 0; i < 46; i++) {
      const hue = ['#a8772e', '#8c5a26', '#6f7a34', '#b8923e'][Math.floor(rnd() * 4)];
      const turn = rnd() * 6;
      const r = 4 + rnd() * 4;
      wrapped(rnd() * 256, rnd() * 256, 10, (x, y) => {
        ctx.fillStyle = hue;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.42, turn, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// --------------------------------------------------------------- materials
/** The grain material for made things. `moss` 0-1 lets green settle on whatever faces the sky. */
export function craftMaterial(grain: THREE.Texture, moss: number, relief: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, bumpMap: grain, bumpScale: relief, roughness: 0.86, metalness: 0 });
  if (moss > 0) {
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float up = inverseTransformDirection(normal, viewMatrix).y;
          float patchy = texture2D(map, vMapUv * 0.37 + 0.2).r;
          float moss = smoothstep(0.25, 0.75, up + (patchy - 0.82) * 2.6) * ${moss.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.13, 0.03) * (0.6 + patchy * 0.8), moss);
        }`,
      );
    };
    mat.customProgramCacheKey = () => `moss-${moss}`;
  }
  return mat;
}

// ------------------------------------------------------------------ ground
/** Rolling lawn, bare ditch and trodden path, with the course's own hole left out. */
export function buildGround(b: BoardBounds, centres: readonly Ground[], high: boolean, grass: THREE.Texture | null, keep: <T extends { dispose(): void }>(x: T) => T): THREE.Mesh {
  const reach = GLADE_REACH + 3;
  const step = high ? 0.42 : 0.66;
  // Fine where the path and the ditch are, coarse in the distance.
  const line = (from: number, to: number) => {
    const out: number[] = [];
    let v = from - reach;
    while (v < to + reach) {
      out.push(v);
      const away = Math.max(from - v, v - to, 0);
      v += step * (1 + Math.max(0, away - 4.6) * 0.45);
    }
    out.push(to + reach);
    return out;
  };
  const xs = line(b.minX, b.maxX);
  const zs = line(b.minZ, b.maxZ);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const near: boolean[] = [];
  const c = new THREE.Color();
  const lawn = new THREE.Color('#7d9a48');
  const shady = new THREE.Color('#4f6b35');
  const s = THREE.MathUtils.smoothstep;
  for (const z of zs) {
    for (const x of xs) {
      const d = rimDistance(centres, x, z);
      const path = pathDistance(b, x, z);
      const beds = s(d, 4.2, 5.2) * s(path, 0.8, 1.2) * 0.75;
      const bare = Math.max(1 - s(d, 0.7, 1.35), 1 - s(path, PATH.half * 0.55, PATH.half * 1.25), beds);
      const fade = 1 - s(outside(b, x, z), reach - 4, reach - 0.5);
      pos.push(x, groundHeight(d, x, z) - (1 - s(path, 0.2, PATH.half * 1.2)) * 0.05, z);
      uv.push(x * 0.42, z * 0.42);
      c.copy(shady).lerp(lawn, 0.5 + 0.5 * Math.sin(x * 0.8 + 1) * Math.cos(z * 0.7));
      // Wet and dark at the bottom of the ditch.
      const damp = 0.42 + 0.58 * s(d, 0.1, 1.2);
      col.push(c.r, c.g, c.b, fade, bare, damp);
      near.push(d < -0.35);
    }
  }
  const w = xs.length;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      if (near[a] && near[a + 1] && near[a + w] && near[a + w + 1]) continue;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const geom = keep(new THREE.BufferGeometry());
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const pack = new THREE.InterleavedBuffer(new Float32Array(col), 6);
  geom.setAttribute('color', new THREE.InterleavedBufferAttribute(pack, 4, 0));
  geom.setAttribute('aGround', new THREE.InterleavedBufferAttribute(pack, 2, 4));
  geom.setIndex(idx);
  geom.computeVertexNormals();

  let turf: THREE.Texture | null = null;
  if (grass) {
    // The tiles use this texture once each; the lawn needs its own repeating copy.
    turf = keep(grass.clone());
    turf.wrapS = turf.wrapT = THREE.RepeatWrapping;
  }
  const litter = keep(litterTexture(high ? 512 : 256));
  const mat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: turf ?? litter, bumpMap: litter, bumpScale: 3, roughness: 1, transparent: true }));
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLitter = { value: litter };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aGround;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = aGround;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uLitter;\nvarying vec2 vGround;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 earth = texture2D(uLitter, vMapUv).rgb;
          float grit = texture2D(uLitter, vMapUv * 0.31).r;
          // Grass creeps into bare ground in tufts, never along a line.
          float bare = smoothstep(0.34, 0.66, vGround.x + (grit - 0.45) * 1.1);
          diffuseColor.rgb = mix(diffuseColor.rgb, earth * vec3(0.95, 0.86, 0.74), bare) * vGround.y;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'garden-ground';
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

// ------------------------------------------------------------ set dressing
export interface SurroundingsOptions {
  bounds: BoardBounds;
  centres: readonly Ground[];
  high: boolean;
  /** Loose stones lying about. */
  stones: readonly Spot[];
  /** Clay, wood and tin. */
  craft: THREE.Material;
  /** The same, left out in the rain for a hundred years. */
  mossy: THREE.Material;
  keep: <T extends { dispose(): void }>(x: T) => T;
}

/** A group of high things, and the way out to it from the course. */
export interface GardenSide {
  group: THREE.Group;
  x: number;
  z: number;
  /** What climbs on its wall, already in place: planted out in one go with the trees behind. */
  climbers: Geo[];
}

export interface Surroundings {
  group: THREE.Group;
  sides: GardenSide[];
}

export function buildSurroundings(o: SurroundingsOptions): Surroundings {
  const { bounds: b, centres, high, keep } = o;
  const group = new THREE.Group();
  const ground = (x: number, z: number) => groundHeight(rimDistance(centres, x, z), x, z);
  const add = (to: THREE.Group, name: string, parts: Geo[], mat: THREE.Material, shadow: boolean) => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(keep(merged(parts)), mat);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    to.add(mesh);
  };
  /** Stand something on the ground at (x, z). */
  const stand = (parts: Geo[], x: number, z: number, yaw: number, scale = 1, lift = 0) =>
    parts.map((p) => p.scale(scale, scale, scale).rotateY(yaw).translate(x, ground(x, z) + lift, z));

  // ------------------------------------------------- edging and stepping stones
  const old: Geo[] = [];
  const stones = ['#8c8270', '#9b8f79', '#7a7263', '#94755f', '#86614e'];
  const hue = (i: number) => stones[Math.floor(hash01(i, 406) * stones.length)];
  ringSpots(b, EDGING, high ? 0.5 : 0.6).forEach((s, i) => {
    // Field stones and odd bricks, set end to end and sunk in the turf.
    const g = block((high ? 0.48 : 0.58) + hash01(i, 401) * 0.12, 0.26 + hash01(i, 407) * 0.08, 0.25 + hash01(i, 408) * 0.08, 0.5, i % 9, high ? 1 : 0);
    g.rotateZ((hash01(i, 402) - 0.5) * 0.2).rotateX((hash01(i, 403) - 0.5) * 0.3).rotateY(s.yaw + (hash01(i, 404) - 0.5) * 0.35);
    g.translate(s.x, ground(s.x, s.z) + 0.02 - hash01(i, 405) * 0.05, s.z);
    old.push(crafted(g, hue(i), { round: true, shade: 0.5, grain: [1.6, 1.6, 1.6] }));
  });
  o.stones.forEach((s, i) => {
    const g = block(s.scale * 2, s.scale * 1.4, s.scale * 1.7, 0.75, i % 17, high && s.scale > 0.12 ? 1 : 0).rotateY(s.yaw).translate(s.x, s.y, s.z);
    old.push(crafted(g, hue(i + 500), { round: true, shade: 0.45, grain: [1.6, 1.6, 1.6] }));
  });
  const slab = (x: number, z: number, yaw: number, i: number) => {
    const g = block(0.86 + hash01(i, 411) * 0.25, 0.14, 0.7 + hash01(i, 412) * 0.2, 0.42, 20 + (i % 11), high ? 1 : 0);
    g.rotateY(yaw + (hash01(i, 413) - 0.5) * 0.5).translate(x, ground(x, z) - 0.03, z);
    old.push(crafted(g, ['#a39a88', '#8e8676', '#b0a48c'][i % 3], { round: true, shade: 0.2, grain: [1.2, 1.2, 1.2] }));
  };
  ringSpots(b, PATH.ring, 1.22).forEach((s, i) => slab(s.x, s.z, s.yaw, i));
  for (let i = 0; i < 4; i++) slab(gateX(b) + Math.sin(i * 2) * 0.12, b.minZ - PATH.ring - 1.15 * (i + 1), 0, 60 + i);
  add(group, 'edging', old, o.mossy, false);

  // ------------------------------------------------------ the gardener's things
  const sides = high ? 16 : 9;
  const things: Geo[] = [];
  const west = b.minX;
  const east = b.maxX;
  // North-west: a big pot and a small one beside the path.
  things.push(...stand(potParts(0.62, 1.15, sides), west - 3.05, b.minZ + 0.25, 0));
  things.push(...stand(potParts(0.36, 0.62, sides), west - 2.75, b.minZ + 1.35, 0.4));
  // West, by the start line: one tipped over, its earth spilt toward the course.
  const tipped = potParts(0.5, 0.95, sides, false).map((p) => p.rotateZ(-Math.PI / 2 + 0.06).translate(-0.48, 0.47, 0));
  things.push(...stand(tipped, west - 1.75, b.maxZ - 2.1, -0.5));
  for (let i = 0; i < (high ? 16 : 7); i++) {
    const a = hash01(i, 421) * 6.28;
    const r = hash01(i, 422) * 0.42;
    const size = 0.1 + hash01(i, 423) * 0.2 * (1 - r);
    things.push(...stand([crafted(block(size * 1.4, size, size * 1.3, 0.9, i, 1), '#3a2a1c', { round: true })], west - 1.6 + Math.cos(a) * r, b.maxZ - 1.95 + Math.sin(a) * r * 0.8, a));
  }
  // East: the watering can, its spout over the edging.
  things.push(...stand(wateringCanParts(sides), east + 2.15, b.maxZ - 2.6, 0.35, 1.05));
  // North-east: windfall apples in a basket.
  things.push(...stand(wickerParts(0.72, 0.72, high ? 14 : 10, high ? 9 : 5), east + 3.0, b.minZ + 0.5, 0.3));
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 0.17 * Math.sqrt(i);
    const apple = crafted(new THREE.IcosahedronGeometry(0.17, 1).scale(1, 0.92, 1), ['#b5342a', '#c9552e', '#a8a23a'][i % 3], { round: true, shade: 0.45 });
    things.push(...stand([apple], east + 3.0 + Math.cos(a) * r, b.minZ + 0.5 + Math.sin(a) * r, a, 1, 0.76 - r * 0.24));
  }
  // The gardener's fork, stood in the border by the gate.
  const fork: Geo[] = [
    crafted(new THREE.CylinderGeometry(0.045, 0.05, 2.1, 8).translate(0, 1.75, 0), '#a87d4e', { round: true, grain: [9, 0.8, 9] }),
    crafted(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8).rotateZ(Math.PI / 2).translate(0, 2.82, 0), '#a87d4e', { round: true, grain: [0.8, 9, 9] }),
    crafted(new THREE.BoxGeometry(0.62, 0.07, 0.06).translate(0, 0.72, 0), '#5b6060'),
  ];
  for (const x of [-0.28, -0.095, 0.095, 0.28]) fork.push(crafted(new THREE.BoxGeometry(0.045, 0.75, 0.04).translate(x, 0.36, 0), '#5b6060'));
  things.push(...stand(fork.map((p) => p.rotateX(-0.12)), gateX(b) + 3.1, b.minZ - 5.2, -0.4));
  
  // -------------------------------------------------------------- the sign
  const sign: Geo[] = [
    crafted(new THREE.CylinderGeometry(0.07, 0.09, 1.7, 7, 3).translate(0, 0.75, 0), '#7b5d3f', { grain: [7, 0.8, 7] }),
    ...[0, 1].map((i) => crafted(new THREE.BoxGeometry(1.7, 0.3, 0.07, 5, 1, 1).rotateZ(i ? 0.012 : -0.02).translate(0.05, 1.18 + i * 0.32, 0.09), i ? '#a5825a' : '#94734d', { grain: [0.7, 7, 7], shade: 0.15 })),
  ];
  const signX = east + 1.5;
  const signZ = b.minZ - 1.75;
  things.push(...stand(sign, signX, signZ, -0.22));
  add(group, 'things', things, o.craft, high);
  const words = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.6, 0.6)), keep(new THREE.MeshStandardMaterial({ map: keep(signTexture()), transparent: true, depthWrite: false, roughness: 0.9 })));
  words.position.set(signX, ground(signX, signZ) + 1.34, signZ);
  words.rotation.y = -0.22;
  words.translateX(0.05).translateZ(0.13);
  words.name = 'sign words';
  group.add(words);

  // ------------------------------------------------------------ the high walls
  const stoneMap = keep(wallTexture(high ? 1024 : 512));
  const stone = keep(new THREE.MeshStandardMaterial({ map: stoneMap, bumpMap: stoneMap, bumpScale: 5, roughness: 0.95 }));
  const wallN = b.minZ - WALL.north;
  const wallE = b.maxX + WALL.side;
  const wallW = b.minX - WALL.side;
  const south = b.maxZ + 1.5;
  const roses = ['#ffd9e2', '#f58aa6', '#fff1d6'];

  interface Run {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }
  const side = (name: string, x: number, z: number, runs: Run[], extra?: (g: THREE.Group, stones: Geo[], wood: Geo[]) => void): GardenSide => {
    const g = new THREE.Group();
    const faces: Geo[] = [];
    const caps: Geo[] = [];
    const green: Geo[] = [];
    runs.forEach((r, n) => {
      const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      const yaw = Math.atan2(-(r.z1 - r.z0), r.x1 - r.x0);
      const mx = (r.x0 + r.x1) / 2;
      const mz = (r.z0 + r.z1) / 2;
      const base = 0;
      const wall = new THREE.BoxGeometry(len, WALL.height + 0.8, 0.62);
      const p = wall.getAttribute('position');
      const uv = wall.getAttribute('uv');
      for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.abs(p.getX(i)) === len / 2 && Math.abs(wall.getAttribute('normal').getX(i)) > 0.5 ? p.getZ(i) : p.getX(i) + n * 1.7) / 4, p.getY(i) / 2);
      faces.push(wall.rotateY(yaw).translate(mx, base + (WALL.height - 0.8) / 2, mz));
      // Stones set on edge along the top, no two the same height.
      const count = Math.round(len / (high ? 0.36 : 0.6));
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const tall = 0.42 + hash01(i, n, x, 431) * 0.26;
        const cap = block(high ? 0.38 : 0.62, tall, 0.74, 0.5, i % 13, 0).rotateZ((hash01(i, n, 432) - 0.5) * 0.3);
        cap.rotateY(yaw).translate(r.x0 + (r.x1 - r.x0) * t, base + WALL.height + tall * 0.3, r.z0 + (r.z1 - r.z0) * t);
        caps.push(crafted(cap, ['#8b8271', '#a0957f', '#756e60'][i % 3], { round: true, shade: 0.4 }));
      }
      // Ivy and climbing roses spill over the top toward the course.
      for (let i = 0; i < Math.round(len / 5); i++) {
        const t = (i + 0.3 + hash01(i, n, x, 441) * 0.5) / Math.round(len / 5);
        const px = r.x0 + (r.x1 - r.x0) * t;
        const pz = r.z0 + (r.z1 - r.z0) * t;
        const mat = climberGeometry(3 + hash01(i, 442) * 2, 2.4, high ? 110 : 40, i % 2 ? roses[(i + n) % 3] : null, 450 + i + n * 7 + Math.round(x + z));
        green.push(mat.translate(0, 0, 0.33).rotateY(Math.atan2(-x, -z)).translate(px, base + WALL.height + 0.25, pz));
      }
    });
    const wall = new THREE.Mesh(keep(merged(faces)), stone);
    wall.name = `${name} wall`;
    wall.receiveShadow = true;
    g.add(wall);
    const wood: Geo[] = [];
    extra?.(g, caps, wood);
    add(g, `${name} stones`, caps, o.mossy, false);
    add(g, `${name} woodwork`, wood, o.craft, false);
    group.add(g);
    return { group: g, x, z, climbers: green };
  };

  const gate = gateX(b);
  const north = side('north', 0, -1, [
    { x0: wallW, z0: wallN, x1: gate - 1.15, z1: wallN },
    { x0: gate + 1.15, z0: wallN, x1: wallE, z1: wallN },
  ], (_g, pillars, wood) => {
    const y = ground(gate, wallN);
    for (let i = 0; i < 7; i++) {
      const h = 2.55 + Math.sin(((i + 0.5) / 7) * Math.PI) * 0.4;
      wood.push(crafted(new THREE.BoxGeometry(0.235, h, 0.07).translate(gate - 0.75 + i * 0.25, y + h / 2 + 0.06, wallN + 0.05), i % 2 ? '#5d7f78' : '#547369', { grain: [5, 0.6, 5], shade: 0.35 }));
    }
    for (const h of [0.6, 2.05]) wood.push(crafted(new THREE.BoxGeometry(1.72, 0.2, 0.06).translate(gate, y + h, wallN + 0.11), '#4a665d', { grain: [0.6, 5, 5] }));
    wood.push(crafted(new THREE.TorusGeometry(0.1, 0.022, 5, 12).translate(gate + 0.6, y + 1.35, wallN + 0.13), '#2b2a28', { round: true }));
    for (const dx of [-1.15, 1.15]) {
      pillars.push(crafted(block(0.78, WALL.height * 1.25, 0.86, 0.16, 5, 2).translate(gate + dx, WALL.height * 0.5, wallN), '#98907e', { round: true, shade: 0.4 }));
      pillars.push(crafted(block(1, 0.24, 1.05, 0.3, 6, 2).translate(gate + dx, WALL.height * 1.13, wallN), '#a99f8b', { round: true }));
      pillars.push(crafted(new THREE.IcosahedronGeometry(0.36, 2).translate(gate + dx, WALL.height * 1.13 + 0.44, wallN), '#a99f8b', { round: true, shade: 0.5 }));
    }
  });
  const westSide = side('west', -1, 0, [{ x0: wallW, z0: south, x1: wallW, z1: wallN }], glasshouse);
  const eastSide = side('east', 1, 0, [{ x0: wallE, z0: wallN, x1: wallE, z1: south }]);

  /** Lean, white and old, in the north-west corner with the sun behind it. */
  function glasshouse(g: THREE.Group, stones: Geo[], wood: Geo[]): void {
    const cx = b.minX - 5.9;
    const cz = b.minZ - 2.6;
    const w = 3.4;
    const d = 5.2;
    const sill = 0.95;
    const eave = 2.6;
    const ridge = 4.1;
    const brick: Geo[] = [];
    const frame: Geo[] = [];
    const panes: number[] = [];
    for (const [px, pz, sx, sz] of [[0, d / 2, w, 0.2], [0, -d / 2, w, 0.2], [w / 2, 0, 0.2, d], [-w / 2, 0, 0.2, d]] as const) {
      brick.push(crafted(new THREE.BoxGeometry(sx, sill + 0.4, sz).translate(px, (sill - 0.4) / 2, pz), '#8d5340', { grain: [1.3, 2.6, 1.3], shade: 0.3 }));
    }
    const bar = (a: [number, number, number], z: [number, number, number], r = 0.045) => {
      const p = new THREE.Vector3(...a);
      const q = new THREE.Vector3(...z);
      const len = p.distanceTo(q);
      const m = new THREE.Matrix4().compose(p.clone().lerp(q, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()), new THREE.Vector3(1, 1, 1));
      frame.push(crafted(new THREE.BoxGeometry(r * 2, len, r * 2).applyMatrix4(m), '#efe9d8', { shade: 0.12, grain: [3, 1, 3] }));
    };
    const pane = (...p: [number, number, number][]) => {
      for (const i of [0, 1, 2, 0, 2, 3]) if (p[i]) panes.push(...p[i]);
    };
    const bays = high ? 6 : 4;
    for (const s of [-1, 1]) {
      const x = (s * w) / 2;
      for (let i = 0; i <= bays; i++) {
        const z = -d / 2 + (d * i) / bays;
        bar([x, sill, z], [x, eave, z]);
        bar([x, eave, z], [0, ridge, z]);
        if (i < bays) {
          const z1 = z + d / bays;
          pane([x, sill, z], [x, sill, z1], [x, eave, z1], [x, eave, z]);
          // One roof light propped open on the warm side.
          const up = s > 0 && i === 2 ? 0.42 : 0;
          pane([x, eave + up, z], [x, eave + up, z1], [0, ridge, z1], [0, ridge, z]);
        }
      }
      bar([x, sill, -d / 2], [x, sill, d / 2], 0.06);
      bar([x, eave, -d / 2], [x, eave, d / 2], 0.06);
      for (const e of [-1, 1]) {
        const z = (e * d) / 2;
        bar([x * 0.36, sill, z], [x * 0.36, eave + 0.96, z]);
        pane([0, sill, z], [x, sill, z], [x, eave, z], [0, ridge, z]);
      }
    }
    bar([0, ridge, -d / 2 - 0.1], [0, ridge, d / 2 + 0.1], 0.08);
    for (const e of [-1, 1]) bar([-w / 2, sill, (e * d) / 2], [w / 2, sill, (e * d) / 2], 0.06);
    // Staging inside, with pots along it: shapes behind the glass.
    frame.push(crafted(new THREE.BoxGeometry(0.7, 0.07, d * 0.9).translate(0.9, sill + 0.3, 0), '#8c6d49', { grain: [5, 5, 0.6] }));
    for (let i = 0; i < 6; i++) frame.push(...potParts(0.2, 0.32, 9).map((p) => p.translate(0.9, sill + 0.34, -2 + i * 0.8)));
    stones.push(...stand(brick, cx, cz, 0.12));
    wood.push(...stand(frame, cx, cz, 0.12));
    const glass = new THREE.BufferGeometry();
    glass.setAttribute('position', new THREE.Float32BufferAttribute(panes, 3));
    glass.computeVertexNormals();
    const mesh = new THREE.Mesh(
      keep(glass),
      keep(new THREE.MeshStandardMaterial({ color: '#bcd6cc', roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.2, emissive: '#ffb45e', emissiveIntensity: 0.12 })),
    );
    mesh.position.set(cx, ground(cx, cz), cz);
    mesh.rotation.y = 0.12;
    mesh.name = 'glass';
    g.add(mesh);
  }

  return { group, sides: [north, westSide, eastSide] };
}

/** The painted words on the garden sign. */
function signTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fbf0d2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "700 78px Georgia, 'Times New Roman', serif";
    ctx.fillText('Hedgerow', 256, 50, 480);
    ctx.fillText('Hustle', 256, 146, 480);
    // Weather has been at the paint.
    ctx.globalCompositeOperation = 'destination-out';
    const rnd = seeded(77);
    for (let i = 0; i < 500; i++) ctx.fillRect(rnd() * 512, rnd() * 192, 3 + rnd() * 16, 1.4);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
