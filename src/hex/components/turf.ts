// The ground the race is run on (#8436): mown turf with real blades on it, worn
// ant trails, dressed millstones, and the cliff of soil the whole course is cut
// from. One instanced tile mesh carries every dry hex, and one shader paints
// them by kind from world-space noise, so no two hexes match and none repeat.
//
// What a tile DOES is painted by the same shader: a trail's chevrons run the
// way it carries you, faster on a fast one. Nothing here is decoration on a hex
// that does something else.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FACINGS, hexKey, parseKey, step } from '../engine';
import type { HexBoardDef, HexTileDef } from '../engine';
import { HEX_SIZE, facingVector, hexCorners, hexToWorld } from './hexLayout';
import { tileLook } from './hexBoardShared';
import { hash01, nearPit } from './woodlandLayout';
import { lump, part } from './woodlandGeometry';

export interface Turf {
  group: THREE.Group;
  /** Run the trails and sway the grass. */
  tick(dt: number): void;
  dispose(): void;
}

/** What the tile shader paints. */
const TURF = 0;
const TRAIL = 1;
const STONE = 2;
/** Everything else keeps its rule colour, over mossy ground. */
const TINTED = 3;
const START = 4;

function paintOf(tile: HexTileDef): number {
  switch (tile.kind) {
    case 'floor':
    case 'checkpoint':
    case 'wrench':
      return TURF;
    case 'spawn':
      return START;
    case 'conveyor':
      return TRAIL;
    case 'gear':
      return STONE;
    default:
      return TINTED;
  }
}

/** Is this a hex the tile mesh draws? Pits are holes, and water is ./water's or the old prism's. */
export const isDry = (tile: HexTileDef) => tile.kind !== 'pit' && tile.kind !== 'water' && tile.kind !== 'whirlpool';

/** Trails are worn a little below the grass. */
const TRAIL_Y = -0.02;
/** How far down the cliff goes, and a pit's walls. */
const CLIFF = 1.12;
export const PIT_DEPTH = 0.95;
/** Blades of grass on a plain hex, on the TV and desktop. */
const BLADES = 330;
const TRAIL_SPEED = { normal: 0.34, express: 0.8 } as const;

const NOISE = /* glsl */ `
  float tHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float tNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
               mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float tFbm(vec2 p) {
    return tNoise(p) * 0.5 + tNoise(p * 2.13 + 7.1) * 0.27 + tNoise(p * 4.41 + 3.3) * 0.15 + tNoise(p * 9.7) * 0.08;
  }`;

/** The turf's own colours, shared by the tile shader and the blades standing on it. */
const GRASS = { sun: '#7b9449', deep: '#466a38', dry: '#a3965c' } as const;

/** A hex tile: a level top that rounds off into a narrow mown seam, then a skirt into the soil. */
function tileGeometry(): THREE.BufferGeometry {
  const rings = [
    [0, 0],
    [0.5, 0],
    [0.88, 0],
    [0.955, -0.008],
    [0.99, -0.034],
    [1.002, -0.2],
  ];
  // The sides are straight, so one piece to a side is enough.
  const seg = 6;
  const pos: number[] = [0, 0, 0];
  const index: number[] = [];
  rings.slice(1).forEach(([r, y], k) => {
    for (let i = 0; i < seg; i++) {
      // Walk the hexagon's edge, not a circle.
      const side = Math.floor((i / seg) * 6);
      const t = (i / seg) * 6 - side;
      const a = (side * Math.PI) / 3;
      const b = ((side + 1) * Math.PI) / 3;
      const s = HEX_SIZE * r;
      pos.push(s * (Math.cos(a) * (1 - t) + Math.cos(b) * t), y, s * (Math.sin(a) * (1 - t) + Math.sin(b) * t));
      const here = 1 + k * seg + i;
      const next = 1 + k * seg + ((i + 1) % seg);
      if (k === 0) index.push(0, next, here);
      else index.push(here - seg, next - seg, next, here - seg, next, here);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function tileMaterial(uTime: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTurfTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTile;
        varying vec4 vTile;
        varying vec3 vTurf;
        varying vec2 vLocal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTile = aTile;
        vLocal = position.xz;
        vTurf = (instanceMatrix * vec4(position, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vTile;
        varying vec3 vTurf;
        varying vec2 vLocal;
        uniform float uTurfTime;
        ${NOISE}
        /** Relief of loose ground (pack 0) or beaten ground with pebbles in it (pack 1). */
        float tRelief(vec2 p, float pack) {
          return mix(tNoise(p * 24.0) * 0.5 + tNoise(p * 9.0) * 0.5, tNoise(p * 8.0) * 0.7 + smoothstep(0.7, 0.85, tNoise(p * 15.0)) * 0.5, pack);
        }
        float tEdge(vec2 p) {
          vec2 q = abs(p);
          return max(q.y, q.x * 0.8660254 + q.y * 0.5) / 0.5;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `
        vec2 tp = vTurf.xz;
        float tMacro = tFbm(tp * 0.55);
        float tFine = tFbm(tp * 7.0);
        float tGrit = tNoise(tp * 46.0);
        // Blade grain: long thin noise lying two ways, one or the other on top. (Turned
        // smoothly from way to way it curls into thumbprints close up.)
        float tBlade = mix(
          tNoise(mat2(0.94, -0.34, 0.34, 0.94) * tp * vec2(74.0, 15.0)),
          tNoise(mat2(0.77, 0.64, -0.64, 0.77) * tp * vec2(66.0, 13.0) + 7.3),
          smoothstep(0.42, 0.58, tNoise(tp * 5.0)));
        float tPack = 0.0, tBump = 0.012;
        vec3 tSun = ${glsl(GRASS.sun)}, tDeep = ${glsl(GRASS.deep)}, tDry = ${glsl(GRASS.dry)};
        vec3 tGrass = mix(tDeep, tSun, smoothstep(0.3, 0.68, tMacro));
        tGrass = mix(tGrass, tDry, smoothstep(0.62, 0.85, tFine) * 0.35);
        tGrass *= 0.62 + 0.55 * tBlade;
        vec3 tSoil = mix(vec3(0.115, 0.062, 0.032), vec3(0.24, 0.142, 0.078), tFine);
        float tPebble = smoothstep(0.72, 0.8, tNoise(tp * 15.0));
        tSoil = mix(tSoil, vec3(0.33, 0.27, 0.2) * (0.7 + 0.5 * tGrit), tPebble * 0.55);
        float tRim = tEdge(vLocal);
        vec3 tCol = tGrass;
        float tRough = 0.95;
        if (vTile.x > 0.5 && vTile.x < 1.5) {
          // A worn trail: beaten earth, softer where the grass creeps in, and
          // pale chevrons of scuffed dust running the way it carries you.
          vec2 tDir = vTile.yz;
          float along = dot(tp, tDir), across = dot(vLocal, vec2(-tDir.y, tDir.x));
          float worn = smoothstep(0.46, 0.2, abs(across) + (tFine - 0.5) * 0.14);
          // One bold arrowhead to a hex (two on a fast trail), so a still picture says which way.
          float beat = vTile.w > 0.5 ? 2.0 : 1.0;
          float ph = fract((dot(vLocal, tDir) + abs(across) * 0.9 - uTurfTime * vTile.w) * beat + 0.62) / beat;
          float arm = abs(across);
          float chev = smoothstep(0.0, 0.02, ph - 0.03) * smoothstep(0.0, 0.02, 0.23 - ph) * smoothstep(0.0, 0.02, 0.215 - arm);
          float rimmed = smoothstep(0.0, 0.02, ph) * smoothstep(0.0, 0.02, 0.26 - ph) * smoothstep(0.0, 0.02, 0.245 - arm);
          vec3 tDust = mix(vec3(0.15, 0.085, 0.045), vec3(0.21, 0.125, 0.068), tFine);
          tCol = mix(tSoil * 0.8, tDust, worn);
          tCol *= 1.0 - 0.6 * rimmed;
          tCol = mix(tCol, vec3(0.74, 0.55, 0.31) * (0.85 + 0.25 * tFine), chev);
          tPack = 1.0;
          tBump = 0.03 * (1.0 - 0.6 * worn);
        } else if (vTile.x > 1.5 && vTile.x < 2.5) {
          // A millstone: radial dressing, an eye, a worn ring.
          float r = length(vLocal), a = atan(vLocal.y, vLocal.x) + uTurfTime * vTile.w;
          float furrow = pow(abs(sin(a * 6.0 + r * 7.0)) + 1e-4, 10.0);
          float disc = smoothstep(0.455, 0.44, r);
          vec3 st = mix(vec3(0.2, 0.19, 0.17), vec3(0.42, 0.39, 0.33), tFine) * (0.85 + 0.25 * tGrit);
          st *= 1.0 - 0.6 * furrow * step(0.12, r) - 0.55 * smoothstep(0.02, 0.0, abs(r - 0.12));
          tCol = mix(tGrass, st, disc);
          tRough = mix(0.95, 0.7, disc);
        } else if (vTile.x > 2.5 && vTile.x < 3.5) {
          vec3 tint = vColor.rgb * (0.7 + 0.6 * tFine);
          tCol = mix(tGrass, tint, smoothstep(0.97, 0.8, tRim + (tFine - 0.5) * 0.22));
          tPack = 1.0;
        } else if (vTile.x > 3.5) {
          // A start square: grass mown short and pale, so its number reads.
          tCol = mix(tGrass, mix(tDeep, tSun, 0.35) * (0.8 + 0.3 * tBlade), smoothstep(0.96, 0.84, tRim));
        }
        // The seam between hexes: a thin worn line, broken up, never ruled.
        float seam = smoothstep(0.915, 0.975, tRim + (tFine - 0.5) * 0.05);
        tCol = mix(tCol, tSoil * 0.55, seam * (vTile.x > 0.5 && vTile.x < 1.5 ? 0.4 : 0.8));
        // Down the skirt the turf turns to roots and soil.
        tCol = mix(tCol, tSoil * 0.7, smoothstep(-0.04, -0.09, vTurf.y));
        diffuseColor.rgb = tCol;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Bumps from the painted relief, so grain and pebbles catch the low sun.
          float e = 0.012;
          float h0 = tRelief(tp, tPack);
          vec2 slope = vec2(tRelief(tp + vec2(e, 0.0), tPack) - h0, tRelief(tp + vec2(0.0, e), tPack) - h0) / e;
          normal = normalize(normal - mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y) * tBump * step(-0.05, vTurf.y));
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'hh-turf';
  return mat;
}

/** Cut soil: crumbs, stones and layers, over the vertex colours. */
function soilMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSoil;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSoil;\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 sp = vec2(vSoil.x * 0.8 + vSoil.z * 0.6, vSoil.y);
        float crumb = tFbm(sp * vec2(9.0, 13.0)), layer = tNoise(vec2(sp.x * 1.6, sp.y * 11.0 + tNoise(sp * 3.0) * 2.0));
        diffuseColor.rgb *= (0.42 + 1.0 * crumb) * (0.72 + 0.5 * layer);
        // Damp and dark straight under the turf.
        diffuseColor.rgb *= mix(1.0, 0.45, smoothstep(-0.2, -0.03, vSoil.y));`,
      );
  };
  mat.customProgramCacheKey = () => 'hh-soil';
  return mat;
}

const glsl = (hex: string) => {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

/** One bent blade of grass, root at the origin, a unit tall, bending toward +z. */
function bladeGeometry(): THREE.BufferGeometry {
  const w = 0.085;
  const at = [
    [-w, 0, 0],
    [w, 0, 0],
    [-w * 0.8, 0.5, 0.08],
    [w * 0.8, 0.5, 0.08],
    [0, 1, 0.34],
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at.flat(), 3));
  // Lit as if it were the ground it grows from, so a lawn shades as one surface.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(at.flatMap(() => [0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  return g;
}

function bladeMaterial(uTime: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTurfTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTurfTime;\nvarying float vUp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vUp = position.y;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 gw = instanceMatrix * vec4(transformed, 1.0);
        // Gusts cross the lawn as waves; the root never moves.
        float gust = sin(gw.x * 0.9 + gw.z * 0.5 - uTurfTime * 1.5) * 0.5 + 0.5;
        float lean = vUp * vUp * length(instanceMatrix[1].xyz);
        gw.x += lean * (0.12 + 0.34 * gust * gust) + lean * 0.12 * sin(uTurfTime * 5.0 + gw.x * 9.0 + gw.z * 7.0);
        vec4 mvPosition = modelViewMatrix * gw;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      // Dark at the root, sun coming through the tip.
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.34, 1.32, vUp);')
      // Both faces are the lawn: never flip the normal for a back face.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'hh-blade';
  return mat;
}

/** Turf blades start this far from the middle of a pit. */
const PIT_CLEAR = HEX_SIZE + 0.14;
/** How thick the earth wall is behind a pit on the course's rim. */
const PIT_WALL = 0.13;

/** The faces of soil showing wherever a hex stands next to nothing, or next to a pit. */
function cliffGeometry(board: HexBoardDef): { geom: THREE.BufferGeometry | null; faces: CliffFace[] } {
  const faces: CliffFace[] = [];
  for (const key of Object.keys(board.cells)) {
    const tile = board.cells[key];
    const pit = tile.kind === 'pit';
    const h = parseKey(key);
    const c = hexCorners(h);
    for (const f of FACINGS) {
      const next = board.cells[hexKey(step(h, f))];
      if (next && (pit || next.kind !== 'pit')) continue;
      const out = facingVector(f);
      const mid = hexToWorld(h);
      // The two corners of this side: the pair whose midpoint lies along `out`.
      const i = c.findIndex((p, k) => {
        const q = c[(k + 1) % 6];
        return ((p.x + q.x) / 2 - mid.x) * out.x + ((p.z + q.z) / 2 - mid.z) * out.z > 0.499 * 0.999;
      });
      const [a, b] = [c[i], c[(i + 1) % 6]];
      if (pit) {
        // Nothing stands behind this side, so a wall of earth does: a hole has to look like one all round.
        const grow = 1 + PIT_WALL * 2; // out from the pit's middle, so its ends meet the walls next door
        const off = (p: { x: number; z: number }) => ({ x: mid.x + (p.x - mid.x) * grow, z: mid.z + (p.z - mid.z) * grow });
        faces.push({ a: b, b: a, out: { x: -out.x, z: -out.z }, depth: PIT_DEPTH, top: -0.03, pit: true, grass: false });
        faces.push({ a: off(a), b: off(b), out, depth: CLIFF, top: -0.03, pit: false, grass: false, ledge: { a, b } });
        continue;
      }
      // No grass over a pit: its edge is the one line on the course nobody may misread.
      faces.push({ a, b, out, depth: next ? PIT_DEPTH : CLIFF, top: isDry(tile) ? -0.03 : -0.12, pit: !!next, grass: !next && paintOf(tile) !== TRAIL && isDry(tile) });
    }
  }
  if (!faces.length) return { geom: null, faces };
  const across = 7;
  const down = 7;
  const wobble = (x: number, y: number, z: number, k: number) =>
    Math.sin(x * 7.3 + k * 2.1 + y * 3.1) * Math.cos(z * 6.1 - k * 1.7 + y * 4.3) * 0.6 + Math.sin(x * 17 + z * 13 + y * 11 + k) * 0.4;
  const strata = [new THREE.Color('#3a2616'), new THREE.Color('#6b442a'), new THREE.Color('#84573a'), new THREE.Color('#5a3a25')];
  const tone = new THREE.Color();
  const parts = faces.map((s) => {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= down; j++) {
      const v = j / down;
      for (let i = 0; i <= across; i++) {
        const u = i / across;
        const x = s.a.x + (s.b.x - s.a.x) * u;
        const z = s.a.z + (s.b.z - s.a.z) * u;
        const y = s.top - v * (s.depth + s.top);
        // One field of bumps for the whole course, so neighbouring faces meet without a crack.
        const amp = 0.075 * Math.min(1, v * 5);
        pos.push(x + wobble(x, y, z, 1) * amp, y, z + wobble(x, y, z, 2) * amp);
        const band = Math.min(2.999, v * 3 + wobble(x, y, z, 3) * 0.35 + 0.1);
        const lo = Math.max(0, Math.floor(band));
        tone.copy(strata[lo]).lerp(strata[lo + 1], Math.max(0, band - lo));
        // A pit swallows the light on the way down.
        const k = (0.86 + 0.28 * hash01(x, y, z)) * (s.pit ? 1 - 0.72 * v : 1 - 0.3 * v);
        col.push(tone.r * k, tone.g * k, tone.b * k);
        if (i < across && j < down) {
          const p = j * (across + 1) + i;
          idx.push(p, p + 1, p + across + 1, p + 1, p + across + 2, p + across + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
  // The tops of the walls behind the rim's pits.
  for (const { a, b, ledge, top } of faces) {
    if (!ledge) continue;
    const g = new THREE.BufferGeometry();
    const ring = [ledge.a, ledge.b, b, a];
    g.setAttribute('position', new THREE.Float32BufferAttribute(ring.flatMap((p) => [p.x, top, p.z]), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(ring.flatMap(() => strata[2].toArray()), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    parts.push(g);
  }
  const geom = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return { geom, faces };
}

interface CliffFace {
  a: { x: number; z: number };
  b: { x: number; z: number };
  out: { x: number; z: number };
  depth: number;
  top: number;
  pit: boolean;
  grass: boolean;
  /** The inner edge of the wall's top, when this is the back of a pit's wall. */
  ledge?: { a: { x: number; z: number }; b: { x: number; z: number } };
}

/** A root hanging out of the soil, unit sized, curling down from the origin toward +z. */
function rootGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.1, -0.15),
    new THREE.Vector3(0, 0, 0.12),
    new THREE.Vector3(0.12, -0.35, 0.2),
    new THREE.Vector3(-0.06, -0.72, 0.1),
    new THREE.Vector3(0.05, -1, 0.16),
  ]);
  const g = new THREE.TubeGeometry(curve, 9, 0.035, 4);
  const pos = g.getAttribute('position');
  // Thinner toward the tip.
  for (let i = 0; i < pos.count; i++) {
    const c = curve.getPoint(Math.floor(i / 5) / 9);
    const k = 1 - 0.75 * (Math.floor(i / 5) / 9);
    pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * k, c.y + (pos.getY(i) - c.y) * k, c.z + (pos.getZ(i) - c.z) * k);
  }
  return part(g, '#8a6a48', 0.4);
}

export function buildTurf(board: HexBoardDef, opts: { high: boolean }): Turf {
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const time = { value: 0 };
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const color = new THREE.Color();
  const euler = new THREE.Euler();

  // ------------------------------------------------------------------- tiles
  const dry = Object.keys(board.cells).filter((k) => isDry(board.cells[k]));
  if (dry.length) {
    const geom = keep(tileGeometry());
    const info = new Float32Array(dry.length * 4);
    const tiles = keep(new THREE.InstancedMesh(geom, keep(tileMaterial(time)), dry.length));
    dry.forEach((key, i) => {
      const pos = parseKey(key);
      const tile = board.cells[key];
      const c = hexToWorld(pos);
      tiles.setMatrixAt(i, m.makeTranslation(c.x, tile.kind === 'conveyor' ? TRAIL_Y : 0, c.z));
      tiles.setColorAt(i, color.set(tileLook(tile, pos).color));
      info[i * 4] = paintOf(tile);
      if (tile.kind === 'conveyor') {
        const v = facingVector(tile.dir);
        info.set([v.x, v.z, tile.express ? TRAIL_SPEED.express : TRAIL_SPEED.normal], i * 4 + 1);
      } else if (tile.kind === 'gear') {
        info[i * 4 + 3] = tile.cw ? -0.35 : 0.35;
      }
    });
    geom.setAttribute('aTile', new THREE.InstancedBufferAttribute(info, 4));
    tiles.name = 'tiles';
    tiles.receiveShadow = true;
    group.add(tiles);
  }

  // ------------------------------------------------------------------- cliff
  const { geom: cliff, faces } = cliffGeometry(board);
  if (cliff) {
    const soil = new THREE.Mesh(keep(cliff), keep(soilMaterial()));
    soil.name = 'cliff';
    soil.receiveShadow = true;
    soil.castShadow = opts.high;
    group.add(soil);

    const stones: THREE.Matrix4[] = [];
    const roots: THREE.Matrix4[] = [];
    faces.forEach((s, f) => {
      if (s.pit) return;
      const along = Math.atan2(s.out.x, s.out.z);
      for (let i = 0; i < (opts.high ? 6 : 4); i++) {
        const u = hash01(f, i, 301);
        const v = 0.12 + hash01(f, i, 302) * 0.8;
        const r = 0.025 + hash01(f, i, 303) ** 2 * 0.075;
        at.set(s.a.x + (s.b.x - s.a.x) * u, s.top - v * s.depth, s.a.z + (s.b.z - s.a.z) * u);
        quat.setFromEuler(euler.set(hash01(f, i, 304) * 6, hash01(f, i, 305) * 6, 0));
        stones.push(new THREE.Matrix4().compose(at, quat, size.set(r * 1.3, r * 0.8, r)));
      }
      for (let i = 0; i < 3; i++) {
        if (hash01(f, i, 311) < 0.45) continue;
        const u = 0.12 + hash01(f, i, 312) * 0.76;
        at.set(s.a.x + (s.b.x - s.a.x) * u, s.top - 0.05 - hash01(f, i, 313) * 0.2, s.a.z + (s.b.z - s.a.z) * u);
        quat.setFromEuler(euler.set(0, along + (hash01(f, i, 314) - 0.5) * 0.9, 0));
        const k = 0.18 + hash01(f, i, 315) * 0.3;
        roots.push(new THREE.Matrix4().compose(at, quat, size.set(k, k, k * 0.8)));
      }
    });
    const matte = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    for (const [geom, list, hues] of [
      [part(lump(1, opts.high ? 1 : 0, 0.45, 77), '#ffffff', 0.3), stones, ['#8d8372', '#a39681', '#6f675c', '#9a7f63']],
      [rootGeometry(), roots, ['#ffffff', '#d9c7a8', '#b79c78']],
    ] as const) {
      keep(geom);
      if (!list.length || (!opts.high && list === roots)) continue;
      const mesh = keep(new THREE.InstancedMesh(geom, matte, list.length));
      list.forEach((x, i) => {
        mesh.setMatrixAt(i, x);
        mesh.setColorAt(i, color.set(hues[Math.floor(hash01(i, 321) * hues.length)]));
      });
      mesh.name = list === roots ? 'cliff roots' : 'cliff stones';
      mesh.receiveShadow = true;
      // Too small for contact shade to show on.
      mesh.userData.noAO = true;
      group.add(mesh);
    }
  }

  // The bottom of each pit: bare dark soil, no light reaches it.
  const pits = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'pit');
  if (pits.length) {
    const floor = keep(new THREE.InstancedMesh(
      keep(new THREE.CircleGeometry(HEX_SIZE * 1.12, 6).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshStandardMaterial({ color: '#060403', roughness: 1 })),
      pits.length,
    ));
    pits.forEach((key, i) => {
      const c = hexToWorld(parseKey(key));
      floor.setMatrixAt(i, m.makeTranslation(c.x, -PIT_DEPTH + 0.02, c.z));
    });
    floor.name = 'pit floors';
    floor.userData.noAO = true;
    group.add(floor);
  }

  // ------------------------------------------------------------------ blades
  if (opts.high) {
    const sun = new THREE.Color(GRASS.sun);
    const deep = new THREE.Color(GRASS.deep);
    const straw = new THREE.Color(GRASS.dry);
    const spots: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const blade = (x: number, y: number, z: number, yaw: number, tilt: number, tall: number, seed: number, shade = 1) => {
      quat.setFromEuler(euler.set(tilt, yaw, 0, 'YXZ'));
      const wide = 0.13 + hash01(seed, 341) * 0.07;
      const patch = 0.5 + 0.5 * Math.sin(x * 1.1 + 1.7) * Math.cos(z * 0.9 + x * 0.35);
      const c = new THREE.Color().copy(deep).lerp(sun, Math.min(1, patch * 0.75 + hash01(seed, 342) * 0.4));
      if (hash01(seed, 343) > 0.92) c.lerp(straw, 0.7);
      spots.push({ m: new THREE.Matrix4().compose(at.set(x, y, z), quat, size.set(wide, tall, tall)), c: c.multiplyScalar(shade) });
    };
    const pitBy = nearPit(board);
    let n = 0;
    for (const key of dry) {
      const tile = board.cells[key];
      const paint = paintOf(tile);
      if (paint !== TURF && paint !== START) continue;
      const { q, r } = parseKey(key);
      const c = hexToWorld({ q, r });
      // Marked hexes are mown in the middle, so the flag, cross or number stays clear.
      const mown = tile.kind !== 'floor';
      for (let i = 0; i < BLADES; i++) {
        n++;
        const x = (hash01(q, r, i, 331) * 2 - 1) * HEX_SIZE;
        const z = (hash01(q, r, i, 332) - 0.5) * 1;
        const edge = Math.max(Math.abs(z), Math.abs(x) * 0.8660254 + Math.abs(z) * 0.5) / 0.5;
        // Short, and shorter still toward the seam, so the hexes stay countable.
        if (edge > 0.9 || (mown && edge < 0.7)) continue;
        if (pitBy({ x: c.x + x, z: c.z + z }, PIT_CLEAR)) continue;
        blade(c.x + x, -0.004, c.z + z, hash01(q, r, i, 333) * 6.283, hash01(q, r, i, 334) * 0.3, (0.05 + hash01(q, r, i, 335) * 0.045) * (edge > 0.76 ? 0.65 : 1), n);
      }
    }
    // Long grass hanging over every outer edge of the course.
    faces.forEach((s, f) => {
      if (!s.grass) return;
      const yaw = Math.atan2(s.out.x, s.out.z);
      for (let i = 0; i < 46; i++) {
        n++;
        const u = hash01(f, i, 351);
        const back = 0.01 + hash01(f, i, 352) * 0.05;
        blade(
          s.a.x + (s.b.x - s.a.x) * u - s.out.x * back,
          -0.025,
          s.a.z + (s.b.z - s.a.z) * u - s.out.z * back,
          yaw + (hash01(f, i, 353) - 0.5) * 1.1,
          0.7 + hash01(f, i, 354) * 1.1,
          0.1 + hash01(f, i, 355) * 0.13,
          n,
          0.85,
        );
      }
    });
    if (spots.length) {
      const grass = keep(new THREE.InstancedMesh(keep(bladeGeometry()), keep(bladeMaterial(time)), spots.length));
      spots.forEach((b, i) => {
        grass.setMatrixAt(i, b.m);
        grass.setColorAt(i, b.c);
      });
      grass.name = 'turf grass';
      grass.receiveShadow = true;
      grass.frustumCulled = false;
      grass.userData.noAO = true;
      group.add(grass);
    }
  }

  return {
    group,
    tick(dt) {
      time.value += dt;
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}
