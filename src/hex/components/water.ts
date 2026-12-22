// The garden's streams, ponds and whirlpools (#8436): one surface over all the
// water on the course, a wandering soil bank round it, and what the current
// carries. ./waterLayout.ts says where and which way; this file only draws.
//
// The surface is opaque. The pebbly bed under it, its depth, the bend of the
// light and the mirrored bank are all worked out in the shader, so shallow
// water costs one draw call and no second pass. It hooks a standard material
// rather than replacing it: the sun, its shadows, the sky and the haze then
// fall on the water exactly as they do on the grass beside it.
//
// Guard every pow() and normalize(): one NaN blacks out the whole bloom pass.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FACINGS, hexKey, step } from '../engine';
import type { HexBoardDef } from '../engine';
import { SKY_LOW, SKY_TOP, SUN_DIR } from './daylight';
import { edgeMidpoint, facingVector, hexCorners, hexToWorld, type Ground } from './hexLayout';
import { lump } from './woodlandGeometry';
import { hash01 } from './woodlandLayout';
import {
  WHIRL_RADIUS,
  bankStones,
  cornerSides,
  flowAt,
  groundNoise,
  hexKeyAt,
  shoreline,
  waterMap,
  type Mouth,
  type Shore,
  type WaterHex,
  type WaterMap,
} from './waterLayout';
import { pebbleTexture, rippleTexture } from './waterTextures';

/** The surface runs this far below the grass. */
const WATER_Y = -0.062;
/** How deep a whirlpool's funnel goes. Nothing is drawn under the water, so there is room. */
const FUNNEL_DEPTH = 0.34;
/** Tiles a second a real current carries its foam. */
const SPEED = 0.42;
/** Seconds already on the clock, so a still picture has its foam and leaves in place. */
const START = 7.3;
/** Where falling water lands: the ditch round the course, or a pit's floor. */
const DITCH_FLOOR = -1;
const PIT_FLOOR = -0.8;

const RIPPLES = 8;
const WADERS = 6;
const RIPPLE_LIFE = 1.5;
const DROPS = 96;
const GRAVITY = 5.2;

export interface WaterOptions {
  /** The TV and desktop: finer banks, more light in the water. */
  high: boolean;
}

export interface Water {
  group: THREE.Group;
  /** Run the current. Not called with reduced motion: the first frame is a finished picture. */
  tick(dt: number): void;
  /** Droplets and a widening ring at a ground point, `delay` seconds from now. */
  splash(at: Ground, strength: number, delay?: number): void;
  /** Where racers stand right now; the ones in water get rings and a wake. */
  wade(at: readonly Ground[]): void;
  /** Run splashes; true while any is still playing. */
  step(dt: number): boolean;
  dispose(): void;
}

const smooth = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

// --------------------------------------------------------------- geometry
/** A small triangle of a hex: ground position, and how much each corner of its fan slice weighs. */
type FanVertex = [x: number, z: number, corner: number, side: number];

/**
 * A hex as twelve slices (middle, corner, side), each cut into m x m triangles.
 * A slice lies between exactly three hexes: this one and the two that meet at
 * the corner, `other` being the side it touches.
 */
function eachSlice(pos: { q: number; r: number }, m: number, emit: (corner: number, side: 0 | 1, tri: FanVertex[]) => void) {
  const c = hexToWorld(pos);
  const corners = hexCorners(pos);
  for (let i = 0; i < 6; i++) {
    for (const s of [0, 1] as const) {
      const mid = edgeMidpoint(pos, cornerSides(i)[s]);
      const at = (u: number, v: number): FanVertex => [
        c.x + (corners[i].x - c.x) * u + (mid.x - c.x) * v,
        c.z + (corners[i].z - c.z) * u + (mid.z - c.z) * v,
        u,
        v,
      ];
      const add = (a: FanVertex, b: FanVertex, d: FanVertex) => {
        // Wound to face up, whichever way round the slice lies.
        const up = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]);
        emit(i, s, up > 0 ? [a, b, d] : [a, d, b]);
      };
      for (let a = 0; a < m; a++) {
        for (let b = 0; a + b < m; b++) {
          add(at(a / m, b / m), at((a + 1) / m, b / m), at(a / m, (b + 1) / m));
          if (a + b < m - 1) add(at((a + 1) / m, b / m), at((a + 1) / m, (b + 1) / m), at(a / m, (b + 1) / m));
        }
      }
    }
  }
}

const buffer = (list: number[], size: number) => new THREE.BufferAttribute(new Float32Array(list), size);

/** Slope of the ground distance to the waterline: points out over the water. */
const EPS = 0.012;
const gradient = ({ line }: Shore, x: number, z: number): Ground => ({
  x: (line(x + EPS, z) - line(x - EPS, z)) / (2 * EPS),
  z: (line(x, z + EPS) - line(x, z - EPS)) / (2 * EPS),
});

const funnel = (r: number) => {
  const u = Math.max(0, 1 - r / WHIRL_RADIUS);
  return -FUNNEL_DEPTH * u * u;
};

/** Every water hex in one mesh, each vertex knowing its three hexes' currents and how far the bank is. */
function surfaceGeometry(map: WaterMap, shore: Shore, m: number): THREE.BufferGeometry {
  const position: number[] = [];
  const local: number[] = [];
  const weight: number[] = [];
  const wet: number[] = [];
  const flowA: number[] = [];
  const flowB: number[] = [];
  const bank: number[] = [];
  const slopes = new Map<string, Ground>();
  const slopeAt = (x: number, z: number) => {
    const k = `${x.toFixed(3)},${z.toFixed(3)}`;
    let g = slopes.get(k);
    if (!g) slopes.set(k, (g = gradient(shore, x, z)));
    return g;
  };
  for (const hex of map.hexes.values()) {
    const beside = FACINGS.map((f) => map.hexes.get(hexKey(step(hex.pos, f))));
    eachSlice(hex.pos, hex.spin ? m * 2 : m, (corner, side, tri) => {
      const [n1, n2] = cornerSides(corner).map((f) => beside[f]);
      for (const [x, z, u, v] of tri) {
        const dx = x - hex.centre.x;
        const dz = z - hex.centre.z;
        position.push(x, WATER_Y + (hex.spin ? funnel(Math.hypot(dx, dz)) : 0), z);
        local.push(dx, dz, hex.spin);
        // The corner is a third of each hex, the side's middle half of two.
        const w1 = u / 3 + (side === 0 ? v / 2 : 0);
        const w2 = u / 3 + (side === 1 ? v / 2 : 0);
        weight.push(1 - w1 - w2, w1, w2);
        wet.push(1, n1 ? 1 : 0, n2 ? 1 : 0);
        flowA.push(hex.flow.x, hex.flow.z, n1?.flow.x ?? 0, n1?.flow.z ?? 0);
        flowB.push(n2?.flow.x ?? 0, n2?.flow.z ?? 0);
        const g = slopeAt(x, z);
        bank.push(shore.line(x, z), g.x, g.z);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', buffer(position, 3));
  g.setAttribute('normal', buffer(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aLocal', buffer(local, 3));
  g.setAttribute('aWeight', buffer(weight, 3));
  g.setAttribute('aWet', buffer(wet, 3));
  g.setAttribute('aFlowA', buffer(flowA, 4));
  g.setAttribute('aFlowB', buffer(flowB, 2));
  g.setAttribute('aBank', buffer(bank, 3));
  return g;
}

/** The bank's height: up out of the water, over a rounded lip, level to the hex's edge, then down under the turf. */
function bankHeight(shore: Shore, x: number, z: number): number {
  const d = shore.line(x, z);
  if (d >= 0) return WATER_Y - 0.1 * smooth(0, 0.09, d);
  const lip = 0.02 + groundNoise(x * 9, z * 9, 73) * 0.012;
  const rise = Math.sin((Math.min(1, -d / 0.05) * Math.PI) / 2);
  return WATER_Y + (lip - WATER_Y) * rise - 0.012 * smooth(0.06, 0.14, -d) - 0.03 * smooth(-0.01, 0.07, -shore.edge(x, z));
}

/** The soil cliff of the course takes over below this. */
const CUT_Y = -0.15;

const SOIL = new THREE.Color('#6a4a2e');
const SOIL_DARK = new THREE.Color('#463020');
const MOSS = new THREE.Color('#5f7c22');
const MOSS_DARK = new THREE.Color('#3c5a1c');
const LAWN = new THREE.Color('#557f2a');
const STONES = ['#a39c90', '#8b8378', '#b5a58c', '#78756e', '#9c8a72'].map((c) => new THREE.Color(c));

/** A stone without the underside, which is always sunk in the soil. */
function topHalf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const kept: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)) < -0.1) continue;
    for (let n = i; n < i + 3; n++) kept.push(pos.getX(n), pos.getY(n), pos.getZ(n));
  }
  g.dispose();
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', buffer(kept, 3));
  top.setAttribute('normal', buffer(kept, 3));
  return top;
}

function bankGeometry(map: WaterMap, shore: Shore, high: boolean): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const colour: number[] = [];
  const c = new THREE.Color();
  const paint = (x: number, z: number, d: number) => {
    const n = groundNoise(x * 4.1, z * 4.1, 74) * 0.65 + groundNoise(x * 13, z * 13, 75) * 0.35;
    c.copy(SOIL).lerp(SOIL_DARK, 0.5 + 0.5 * groundNoise(x * 11, z * 11, 76));
    // Moss keeps to the top of the lip, in patches, and thickens toward the grass.
    const moss = smooth(-0.12, 0.25, n + smooth(0.02, 0.1, -d) * 0.45 - 0.2) * smooth(0.012, 0.035, -d);
    c.lerp(n > 0 ? MOSS : MOSS_DARK, moss * 0.92);
    // Out in the hexagon's corners it is as good as lawn.
    c.lerp(LAWN, smooth(0.07, 0.17, -d + n * 0.04) * 0.85);
    colour.push(c.r, c.g, c.b);
  };
  const vertex = (x: number, z: number) => {
    const d = shore.line(x, z);
    const h = (px: number, pz: number) => bankHeight(shore, px, pz);
    const nx = h(x - EPS, z) - h(x + EPS, z);
    const nz = h(x, z - EPS) - h(x, z + EPS);
    const len = Math.hypot(nx, 2 * EPS, nz);
    position.push(x, h(x, z), z);
    normal.push(nx / len, (2 * EPS) / len, nz / len);
    paint(x, z, d);
  };

  const m = high ? 7 : 4;
  const cells = new Set(map.hexes.keys());
  for (const e of map.banks) if (e.solid) cells.add(hexKey(step(e.hex.pos, e.side)));
  for (const key of cells) {
    const [q, r] = key.split(',').map(Number);
    eachSlice({ q, r }, m, (_c, _s, tri) => {
      const ds = tri.map(([x, z]) => shore.line(x, z));
      if (Math.min(...ds) > 0.05 || (!map.hexes.has(key) && Math.max(...ds) < -0.16)) return;
      for (const [x, z] of tri) vertex(x, z);
    });
  }
  // Where the board stops at the water, the bank's cut side.
  for (const e of map.banks) {
    if (e.solid) continue;
    const v = facingVector(e.side);
    const cuts = high ? 8 : 4;
    const point = (t: number) => {
      const x = e.a.x + (e.b.x - e.a.x) * t;
      const z = e.a.z + (e.b.z - e.a.z) * t;
      return { x, z, y: bankHeight(shore, x, z) };
    };
    for (let i = 0; i < cuts; i++) {
      const p = point(i / cuts);
      const n = point((i + 1) / cuts);
      for (const [o, y] of [[p, p.y], [n, n.y], [p, CUT_Y], [n, n.y], [n, CUT_Y], [p, CUT_Y]] as const) {
        position.push(o.x, y, o.z);
        normal.push(v.x, 0, v.z);
        c.copy(SOIL_DARK);
        colour.push(c.r, c.g, c.b);
      }
    }
  }
  const lip = new THREE.BufferGeometry();
  lip.setAttribute('position', buffer(position, 3));
  lip.setAttribute('normal', buffer(normal, 3));
  lip.setAttribute('color', buffer(colour, 3));
  lip.setAttribute('aStone', buffer(new Array<number>(position.length / 3).fill(0), 1));

  // Stones, baked into the same mesh so they cost no draw call.
  const parts = [lip];
  const p = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  bankStones(map, shore).forEach((s, i) => {
    if (s.size < (high ? 0.024 : 0.036)) return;
    const g = topHalf(lump(1, 1, 0.26, i % 9));
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const tint: number[] = [];
    const stretch = { x: 1.25 - s.tint * 0.3, y: 0.62 + s.moss * 0.2, z: 0.85 + s.tint * 0.2 };
    const y = bankHeight(shore, s.x, s.z) + s.size * 0.18;
    spin.setFromAxisAngle(up, s.yaw);
    for (let n = 0; n < pos.count; n++) {
      p.fromBufferAttribute(pos, n);
      const top = p.y;
      const grain = hash01(p.x * 3, p.y * 3, p.z * 3, i) - 0.5;
      nor.setXYZ(n, ...p.clone().set(p.x / stretch.x, p.y / stretch.y, p.z / stretch.z).normalize().applyQuaternion(spin).toArray());
      p.set(p.x * stretch.x, p.y * stretch.y, p.z * stretch.z).multiplyScalar(s.size).applyQuaternion(spin);
      pos.setXYZ(n, p.x + s.x, p.y + y, p.z + s.z);
      c.copy(STONES[Math.floor(s.tint * STONES.length)]).multiplyScalar(0.92 + grain * 0.3);
      c.lerp(MOSS, smooth(0.25, 0.75, top + grain * 0.7) * (s.moss > 0.45 ? 0.85 : 0));
      tint.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', buffer(tint, 3));
    g.setAttribute('aStone', buffer(new Array<number>(pos.count).fill(1), 1));
    parts.push(g);
  });
  const all = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return all;
}

// ---------------------------------------------------------------- shaders
type Uniforms = Record<string, THREE.IUniform>;

/** Swap chunks of three's standard shader for ours. */
function hook(mat: THREE.MeshStandardMaterial, key: string, uniforms: Uniforms, vertex: [string, string][], fragment: [string, string][]) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    for (const [at, code] of vertex) shader.vertexShader = shader.vertexShader.replace(at, `${at}\n${code}`);
    for (const [at, code] of fragment) shader.fragmentShader = shader.fragmentShader.replace(at, `${at}\n${code}`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const SURFACE_VERTEX = /* glsl */ `
  attribute vec3 aLocal, aWeight, aWet, aBank;
  attribute vec4 aFlowA;
  attribute vec2 aFlowB;
  varying vec3 vPlace, vLocal, vWeight, vWet, vBank;
  varying vec4 vFlowA;
  varying vec2 vFlowB;`;

const SURFACE_PARS = /* glsl */ `
  uniform sampler2D uRipple, uPebble;
  uniform float uTime;
  uniform vec3 uSkyTop, uSkyLow, uSun;
  uniform vec4 uRing[${RIPPLES}];
  uniform vec3 uWader[${WADERS}];
  varying vec3 vPlace, vLocal, vWeight, vWet, vBank;
  varying vec4 vFlowA;
  varying vec2 vFlowB;

  float bedDepth(float d) { return 0.30 * smoothstep(-0.01, 0.30, d); }
  vec2 turned(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

  /** One hex's water, drawn in the frame of its own current so foam streaks lie along it. */
  void current(vec2 p, vec2 flow, float w, inout vec2 slope, inout float streak) {
    float speed = length(flow);
    vec2 along = speed > 0.01 ? flow / speed : vec2(0.5, 0.866);
    vec2 across = vec2(-along.y, along.x);
    vec2 q = vec2(dot(p, across), dot(p, along));
    float gone = uTime * (0.035 + ${SPEED.toFixed(2)} * speed);
    vec2 a = texture2D(uRipple, vec2(q.x * 0.95, (q.y - gone) * 0.55)).xy * 2.0 - 1.0;
    vec2 b = texture2D(uRipple, vec2(q.x * 2.1 + 0.37, (q.y - gone * 1.3) * 1.5 + 0.61 + uTime * 0.02)).xy * 2.0 - 1.0;
    vec2 s = a * vec2(0.9, 0.5) + b * 0.55;
    slope += w * (across * s.x + along * s.y) * (0.45 + 0.55 * speed);
    #ifdef WATER_HIGH
      float n = texture2D(uRipple, vec2(q.x * 1.7 + 0.2, (q.y - gone) * 0.24)).z * 0.62
              + texture2D(uRipple, vec2(q.x * 3.9, (q.y - gone * 1.12) * 0.5 + 0.4)).z * 0.38;
    #else
      float n = texture2D(uRipple, vec2(q.x * 1.9 + 0.2, (q.y - gone) * 0.26)).z;
    #endif
    streak += w * n * smoothstep(0.4, 0.9, speed);
  }`;

const SURFACE_COLOUR = /* glsl */ `
  if (vBank.x < -0.03) discard; // under the bank
  vec2 wAt = vPlace.xz;
  vec3 wEye = normalize(vPlace - cameraPosition);
  float wShore = vBank.x;
  vec3 wMix = vWeight * vWeight * (3.0 - 2.0 * vWeight) * vWet;
  wMix /= max(wMix.x + wMix.y + wMix.z, 1e-4);
  vec2 wFlow = vFlowA.xy * wMix.x + vFlowA.zw * wMix.y + vFlowB * wMix.z;
  float wSpeed = length(wFlow);
  vec2 wSlope = vec2(0.0);
  float wStreak = 0.0;
  current(wAt, vFlowA.xy, wMix.x, wSlope, wStreak);
  current(wAt, vFlowA.zw, wMix.y, wSlope, wStreak);
  current(wAt, vFlowB, wMix.z, wSlope, wStreak);
  wSlope *= 0.46 * smoothstep(-0.02, 0.12, wShore);
  vec2 wGrain = texture2D(uRipple, wAt * 1.6 + vec2(uTime * 0.021, -uTime * 0.017)).zw;

  // ---- foam: along the bank, streaks on a current, a chevron per hex
  float wLap = 0.5 + 0.5 * sin(uTime * 1.1 + wGrain.x * 9.0);
  float wFoam = smoothstep(0.034, 0.0, wShore - (wGrain.x - 0.5) * 0.045) * 0.85;
  wFoam = max(wFoam, 0.42 * smoothstep(0.012, 0.0, abs(wShore - 0.055 - 0.018 * wLap - (wGrain.x - 0.5) * 0.05)) * smoothstep(0.42, 0.6, wGrain.x));
  float wMid = smoothstep(0.02, 0.13, wShore);
  wFoam = max(wFoam, smoothstep(0.55, 0.72, wStreak) * 0.46 * wMid);
  float wInk = 0.0;
  float wOwn = length(vFlowA.xy);
  if (wOwn > 0.9) {
    vec2 along = vFlowA.xy / wOwn;
    float a = fract(dot(vLocal.xy, along) - uTime * ${SPEED.toFixed(2)} + 0.5) - 0.5;
    float c = abs(dot(vLocal.xy, vec2(-along.y, along.x)));
    // A bow wave of foam, and a fainter one after it.
    float line = a + c * 0.72 + c * c * 0.5 - 0.10 + (wGrain.x - 0.5) * 0.045;
    float ends = smoothstep(0.235, 0.12, c + (wGrain.x - 0.5) * 0.1);
    float mark = smoothstep(0.058, 0.018, abs(line)) * ends;
    mark = max(mark, 0.55 * smoothstep(0.032, 0.004, abs(line + 0.115)) * ends);
    // It rides from hex to hex; where the current bends it melts and forms again.
    float wStraight = 1.0 - smoothstep(0.12, 0.5, length(wFlow - vFlowA.xy));
    mark *= wStraight;
    mark *= smoothstep(0.5, 0.36, abs(a)) * (0.75 + 0.35 * wGrain.x + 0.4 * smoothstep(0.34, 0.6, wStreak));
    // Clear water round it, so it stands out from the streaks.
    wFoam *= 1.0 - 0.9 * smoothstep(0.26, 0.05, abs(line)) * ends;
    // And deep water under its edge, so the arrow reads against foam from the sofa.
    wInk = smoothstep(0.17, 0.05, abs(line)) * ends * smoothstep(0.02, 0.1, wShore) * wStraight;
    wFoam = max(wFoam, mark * smoothstep(0.0, 0.08, wShore));
  }

  // ---- whirlpool
  float wDrain = 0.0;
  if (abs(vLocal.z) > 0.5) {
    vec2 l = vLocal.xy;
    float r = max(length(l), 0.004);
    float in01 = smoothstep(${(WHIRL_RADIUS + 0.04).toFixed(2)}, 0.26, r);
    float spin = sign(vLocal.z);
    float wind = spin * (1.9 * log(r + 0.05) - uTime * 1.5);
    vec2 q = turned(l, wind);
    vec4 n = texture2D(uRipple, q * 1.9 + 0.31);
    vec2 dirn = q / r;
    float arms = 4.0 * dirn.x * dirn.x * dirn.x - 3.0 * dirn.x;
    float foam = smoothstep(-0.1, 0.95, arms + (n.z - 0.5) * 2.6) * smoothstep(0.04, 0.15, r) * smoothstep(${(WHIRL_RADIUS + 0.02).toFixed(2)}, 0.36, r);
    vec2 s = turned((n.xy * 2.0 - 1.0) * 0.34, -wind);
    float u = max(0.0, 1.0 - r / ${WHIRL_RADIUS.toFixed(2)});
    wSlope = mix(wSlope, s, in01) + l / r * (2.0 * ${FUNNEL_DEPTH.toFixed(2)} / ${WHIRL_RADIUS.toFixed(2)}) * u;
    wDrain = smoothstep(0.30, 0.03, r);
    wFoam = max(wFoam * (1.0 - in01), foam * 0.75);
  }

  // ---- splashes, and racers standing in it
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 ring = uRing[i];
    if (ring.w <= 0.0) continue;
    vec2 to = wAt - ring.xy;
    float d = max(length(to), 0.001);
    float off = d - 0.14 - ring.z * 0.55;
    float fade = ring.w * (1.0 - ring.z / ${RIPPLE_LIFE.toFixed(1)});
    float band = exp(-off * off * 190.0) * fade;
    wSlope += to / d * cos(off * 46.0) * band * 0.75;
    wFoam = max(wFoam, smoothstep(0.35, 0.95, exp(-off * off * 1500.0) * fade * 1.7) * 0.85);
  }
  for (int i = 0; i < ${WADERS}; i++) {
    vec3 who = uWader[i];
    if (who.z <= 0.0) continue;
    vec2 to = wAt - who.xy;
    float d = max(length(to), 0.001);
    if (d > 0.7) continue;
    float body = 0.25 + (wGrain.x - 0.5) * 0.05;
    wFoam = max(wFoam, smoothstep(0.03, 0.0, abs(d - body)) * 0.7 * who.z);
    wSlope += to / d * cos((d - uTime * 0.16) * 62.0) * smoothstep(0.7, 0.25, d) * 0.26 * who.z;
    if (wSpeed > 0.5) {
      vec2 along = wFlow / max(wSpeed, 1e-3);
      float down = dot(to, along);
      float side = abs(dot(to, vec2(-along.y, along.x)));
      float wake = smoothstep(0.045, 0.0, abs(side - 0.2 - down * 0.3)) * smoothstep(0.0, 0.12, down) * smoothstep(0.66, 0.3, down);
      wFoam = max(wFoam, wake * (0.35 + wGrain.x * 0.6) * who.z);
    }
  }

  // ---- down through the surface to the bed
  vec3 wUp = normalize(vec3(-wSlope.x, 1.0, -wSlope.y));
  float wDepth = bedDepth(wShore);
  vec3 wBent = refract(wEye, wUp, 0.75);
  vec2 wSlide = wBent.xz / max(-wBent.y, 0.35);
  float wBedShore = wShore + dot(vBank.yz, wSlide * wDepth);
  wDepth = bedDepth(mix(wShore, wBedShore, 0.8));
  vec2 wBed = wAt + wSlide * (wDepth + 0.02) + wSlope * 0.05;
  vec4 wStone = texture2D(uPebble, wBed * 0.72);
  vec3 wColour = wStone.rgb * vec3(1.12, 0.94, 0.70);
  #ifdef WATER_HIGH
    float wNet = texture2D(uRipple, wBed * 0.95 + wSlope * 0.18 + vec2(uTime * 0.03, uTime * 0.022)).w
               * texture2D(uRipple, wBed * 0.83 - wSlope * 0.18 - vec2(uTime * 0.026, -uTime * 0.019) + 0.4).w;
    wColour *= 0.85 + 3.2 * wNet * smoothstep(0.02, 0.1, wDepth);
    // Stones show less the deeper they lie.
    wColour = mix(wColour, vec3(0.2, 0.2, 0.14), 0.65 * smoothstep(0.1, 0.3, wDepth));
  #endif
  // Amber in the shallows, green-blue where it deepens.
  float wPath = wDepth * (1.0 + 0.6 * length(wSlide));
  vec3 wClear = exp(-wPath * vec3(8.6, 3.1, 3.4));
  vec3 wDeep = mix(vec3(0.034, 0.150, 0.138), vec3(0.012, 0.066, 0.068), smoothstep(0.16, 0.34, wPath));
  wColour = wColour * wClear + wDeep * (1.0 - wClear);
  wColour *= (1.0 - 0.88 * wDrain) * (1.0 - 0.6 * wInk);

  // ---- what it mirrors: the sky, or the bank just beyond
  float wFacing = clamp(-dot(wEye, wUp), 0.0, 1.0);
  float wFresnel = 0.09 + 0.91 * pow(1.0 - wFacing + 1e-4, 4.0);
  vec3 wSee = reflect(wEye, wUp);
  float wHigh = clamp(wSee.y, 0.0, 1.0);
  vec3 wSky = mix(uSkyLow, uSkyTop, pow(wHigh + 1e-4, 0.55)) * 1.5;
  float wBeyond = wShore + dot(vBank.yz, wSee.xz / max(wSee.y, 0.2)) * 0.13;
  wSky = mix(vec3(0.035, 0.055, 0.018), wSky, smoothstep(-0.07, 0.03, wBeyond));

  // ---- the lip's own shadow on the water, worked out here rather than drawn into the shadow map
  float wSunward = wShore + dot(vBank.yz, uSun.xz / max(uSun.y, 0.2)) * 0.085;
  float wShade = 1.0 - 0.6 * smoothstep(0.025, -0.03, wSunward);

  // ---- where one hex ends and the next begins, only just
  vec2 wSeam = (vWeight.xx - vWeight.yz) * 0.5;
  float wEdge = max(vWet.y * smoothstep(0.013, 0.003, wSeam.x), vWet.z * smoothstep(0.013, 0.003, wSeam.y));
  wEdge *= smoothstep(0.03, 0.12, wShore);

  wFoam = clamp(wFoam, 0.0, 1.0);
  wFresnel *= (1.0 - wFoam) * (1.0 - 0.8 * wDrain);
  wColour = mix(wColour * (1.0 - wFresnel), vec3(0.55, 0.57, 0.53), wFoam * 0.92);
  wColour = mix(wColour, vec3(0.34, 0.46, 0.46), wEdge * 0.16);
  // Foam is a froth, not a mirror: it takes the light as if it lay flat.
  vec3 wLit = normalize(mix(wUp, vec3(0.0, 1.0, 0.0), 0.35 + 0.5 * wFoam));
  diffuseColor.rgb = wColour * wShade;`;

/** Sharp sparks of the low sun on the steepest ripples. `directLight` is the sun, already shaded. */
const SURFACE_GLINT = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    vec3 gUp = normalize((viewMatrix * vec4(normalize(vec3(-wSlope.x * 1.7, 1.0, -wSlope.y * 1.7)), 0.0)).xyz);
    vec3 gHalf = normalize(directLight.direction + geometryViewDir + vec3(0.0, 1e-4, 0.0));
    float gSpark = pow(clamp(dot(gUp, gHalf), 0.0, 1.0) + 1e-5, 420.0);
    reflectedLight.directSpecular += directLight.color * min(gSpark, 1.0) * 0.55 * (1.0 - wFoam) * (1.0 - wDrain) * smoothstep(0.0, 0.06, wShore);
  #endif`;

function surfaceMaterial(uniforms: Uniforms, high: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14, metalness: 0 });
  if (high) mat.defines = { ...mat.defines, WATER_HIGH: '' };
  return hook(
    mat,
    `hex-water-${high ? 'high' : 'standard'}`,
    uniforms,
    [
      ['#include <common>', SURFACE_VERTEX],
      [
        '#include <begin_vertex>',
        `vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
        vLocal = aLocal; vWeight = aWeight; vWet = aWet; vBank = aBank; vFlowA = aFlowA; vFlowB = aFlowB;`,
      ],
    ],
    [
      ['#include <common>', SURFACE_PARS],
      ['#include <map_fragment>', SURFACE_COLOUR],
      ['#include <roughnessmap_fragment>', 'roughnessFactor = mix(roughnessFactor, 0.85, wFoam);'],
      ['#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wLit, 0.0)).xyz);'],
      ['#include <lights_fragment_begin>', SURFACE_GLINT],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += wSky * wFresnel;'],
    ],
  );
}

function bankMaterial(uniforms: Uniforms): THREE.MeshStandardMaterial {
  return hook(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }),
    'hex-water-bank',
    uniforms,
    [
      ['#include <common>', 'attribute float aStone;\nvarying vec3 vPlace;\nvarying float vStone;'],
      ['#include <begin_vertex>', 'vPlace = (modelMatrix * vec4(position, 1.0)).xyz;\nvStone = aStone;'],
    ],
    [
      ['#include <common>', 'uniform sampler2D uRipple, uPebble;\nvarying vec3 vPlace;\nvarying float vStone;'],
      [
        '#include <color_fragment>',
        `vec2 bAt = vPlace.xz + vec2(0.6, 1.5) * vPlace.y;
        vec4 bGrit = texture2D(uPebble, bAt * 1.9);
        float bNoise = texture2D(uRipple, bAt * 2.3).z;
        diffuseColor.rgb *= mix(0.55 + 0.75 * bGrit.a + 0.3 * bNoise, 0.8 + 0.4 * bNoise, vStone);
        diffuseColor.rgb = mix(diffuseColor.rgb, bGrit.rgb * 0.55, (1.0 - vStone) * 0.3);
        // The water darkens and shines whatever it has reached.
        float bWet = smoothstep(${(WATER_Y + 0.05).toFixed(3)}, ${(WATER_Y + 0.012).toFixed(3)}, vPlace.y + (bNoise - 0.5) * 0.03);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.46, 0.42, 0.38), bWet);`,
      ],
      ['#include <roughnessmap_fragment>', 'roughnessFactor = mix(roughnessFactor, 0.34, bWet);'],
    ],
  );
}

// -------------------------------------------------------------- waterfall
/** Water leaving the board: a sheet that curves over the edge, and mist where it lands. */
function fallGeometry(mouths: Mouth[]): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  /** Across (-1..1), down (0..1), kind (0 sheet, 1 mist), a number of its own. */
  const drop: number[] = [];
  const index: number[] = [];
  mouths.forEach((mouth, k) => {
    const side = { x: -mouth.dir.z, z: mouth.dir.x };
    const floor = mouth.pit ? PIT_FLOOR : DITCH_FLOOR;
    const reach = mouth.pit ? 0.2 : 0.34;
    const nx = 10;
    const ny = 16;
    const base = position.length / 3;
    for (let j = 0; j <= ny; j++) {
      const t = j / ny;
      for (let i = 0; i <= nx; i++) {
        const u = (i / nx) * 2 - 1;
        const half = 0.285 * (1 - 0.12 * Math.sin(t * Math.PI));
        const bow = (1 - u * u) * 0.05 * t;
        const out = -0.06 + reach * t + bow;
        position.push(mouth.at.x + side.x * u * half + mouth.dir.x * out, WATER_Y + 0.004 + (floor - WATER_Y) * t * t, mouth.at.z + side.z * u * half + mouth.dir.z * out);
        const n = new THREE.Vector3(mouth.dir.x + side.x * u * 0.4, 0.9 - t * 0.8, mouth.dir.z + side.z * u * 0.4).normalize();
        normal.push(n.x, n.y, n.z);
        drop.push(u, t, 0, k);
        if (i < nx && j < ny) {
          const a = base + j * (nx + 1) + i;
          index.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
        }
      }
    }
    for (let p = 0; p < 5; p++) {
      const a = position.length / 3;
      const u = (p - 2) * 0.11;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        position.push(mouth.at.x + side.x * u + mouth.dir.x * reach, floor + 0.07, mouth.at.z + side.z * u + mouth.dir.z * reach);
        normal.push(0, 1, 0);
        drop.push(cx, cy, 1, p + k * 5);
      }
      index.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', buffer(position, 3));
  g.setAttribute('normal', buffer(normal, 3));
  g.setAttribute('aDrop', buffer(drop, 4));
  g.setIndex(index);
  return g;
}

function fallMaterial(uniforms: Uniforms): THREE.MeshStandardMaterial {
  return hook(
    new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    'hex-waterfall',
    uniforms,
    [
      ['#include <common>', 'attribute vec4 aDrop;\nvarying vec4 vDrop;\nuniform float uTime;'],
      ['#include <begin_vertex>', 'vDrop = aDrop;'],
      [
        '#include <project_vertex>',
        `if (aDrop.z > 0.5) {
          float puff = fract(uTime * 0.45 + aDrop.w * 0.37);
          mvPosition.xy += aDrop.xy * (0.10 + 0.14 * puff) + vec2(0.0, puff * 0.12);
          gl_Position = projectionMatrix * mvPosition;
        }`,
      ],
    ],
    [
      ['#include <common>', 'uniform sampler2D uRipple;\nuniform float uTime;\nvarying vec4 vDrop;'],
      [
        '#include <map_fragment>',
        `if (vDrop.z > 0.5) {
          float puff = fract(uTime * 0.45 + vDrop.w * 0.37);
          float soft = smoothstep(1.0, 0.1, length(vDrop.xy));
          float n = texture2D(uRipple, vDrop.xy * 0.22 + vDrop.w * 0.31).z;
          diffuseColor = vec4(vec3(0.62, 0.66, 0.66), soft * (0.25 + 0.7 * n) * (1.0 - puff) * smoothstep(0.0, 0.2, puff) * 0.6);
        } else {
          // It gathers speed: the streaks stretch as they drop.
          float down = sqrt(vDrop.y + 0.02);
          float n = texture2D(uRipple, vec2(vDrop.x * 0.42 + vDrop.w * 0.3, down * 0.55 - uTime * 0.62)).z * 0.6
                  + texture2D(uRipple, vec2(vDrop.x * 1.05, down * 0.9 - uTime * 0.95)).z * 0.4;
          float foam = smoothstep(0.46, 0.66, n + vDrop.y * 0.16);
          float edge = 1.0 - smoothstep(0.8, 1.0, abs(vDrop.x) + (n - 0.5) * 0.4);
          diffuseColor.rgb = mix(vec3(0.05, 0.17, 0.18), vec3(0.62, 0.66, 0.64), foam);
          diffuseColor.a = edge * mix(0.6, 0.95, foam) * smoothstep(0.0, 0.05, vDrop.y) * (1.0 - smoothstep(0.86, 1.0, vDrop.y));
        }`,
      ],
    ],
  );
}

// -------------------------------------------------------------- passengers
interface Drifter {
  x: number;
  z: number;
  yaw: number;
  age: number;
  life: number;
  size: number;
  /** Which start it takes next. */
  turn: number;
}
const LEAF_HUES = ['#d98a2b', '#c4622a', '#e2b04a', '#f0dcc4', '#e59ab0', '#b5a13a'].map((c) => new THREE.Color(c));

/** A curled little leaf, long way along z. */
function leafGeometry(): THREE.BufferGeometry {
  const rows = [
    [-1, 0],
    [-0.45, 0.42],
    [0.2, 0.46],
    [1, 0],
  ];
  const position: number[] = [];
  const index: number[] = [];
  for (const [z, w] of rows) {
    const y = z * z * 0.22;
    position.push(-w, y + w * 0.3, z, 0, y, z, w, y + w * 0.3, z);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const a = i * 3;
    for (const s of [0, 1]) index.push(a + s, a + s + 3, a + s + 1, a + s + 1, a + s + 3, a + s + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', buffer(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ water
/** The course's water, or null when it has none. */
export function buildWater(board: HexBoardDef, { high }: WaterOptions): Water | null {
  const map = waterMap(board);
  if (!map.hexes.size) return null;
  const shore = shoreline(map);
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };

  const rings = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));
  const waders = Array.from({ length: WADERS }, () => new THREE.Vector3(0, 0, 0));
  const uniforms = {
    uTime: { value: START },
    uRipple: { value: keep(rippleTexture(high ? 256 : 128)) },
    uPebble: { value: keep(pebbleTexture(high ? 512 : 256)) },
    uSkyTop: { value: SKY_TOP },
    uSkyLow: { value: SKY_LOW },
    uSun: { value: SUN_DIR },
    uRing: { value: rings },
    uWader: { value: waders },
  };

  const surface = new THREE.Mesh(keep(surfaceGeometry(map, shore, high ? 5 : 3)), keep(surfaceMaterial(uniforms, high)));
  surface.name = 'water';
  surface.receiveShadow = true;
  const bank = new THREE.Mesh(keep(bankGeometry(map, shore, high)), keep(bankMaterial(uniforms)));
  bank.name = 'banks';
  bank.receiveShadow = true;
  group.add(bank, surface);
  if (map.mouths.length) {
    const fall = new THREE.Mesh(keep(fallGeometry(map.mouths)), keep(fallMaterial(uniforms)));
    fall.name = 'waterfalls';
    fall.renderOrder = 1;
    fall.userData.noAO = true;
    group.add(fall);
  }

  // Leaves and petals riding the current, each from one of the hexes that has one.
  const starts = [...map.hexes.values()].filter((h) => h.current !== null);
  const count = starts.length ? Math.min(high ? 16 : 9, 2 + starts.length) : 0;
  const drifters: Drifter[] = [];
  const launch = (d: Drifter, i: number, hex: WaterHex) => {
    d.turn++;
    const v = hex.flow;
    const off = (hash01(i, d.turn, 51) - 0.5) * 0.42;
    const back = hash01(i, d.turn, 52) * 0.7 - 0.35;
    d.x = hex.centre.x - v.z * off + v.x * back;
    d.z = hex.centre.z + v.x * off + v.z * back;
    d.yaw = hash01(i, d.turn, 53) * Math.PI * 2;
    d.age = 0;
    d.life = 14 + hash01(i, d.turn, 54) * 14;
    d.size = 0.034 + hash01(i, d.turn, 55) * 0.022;
  };
  let leaves: THREE.InstancedMesh | null = null;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const place = new THREE.Vector3();
  const scale = new THREE.Vector3();
  if (count) {
    leaves = new THREE.InstancedMesh(
      keep(leafGeometry()),
      keep(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide })),
      count,
    );
    leaves.frustumCulled = false;
    leaves.userData.noAO = true;
    owned.push(leaves);
    group.add(leaves);
    for (let i = 0; i < count; i++) {
      const d: Drifter = { x: 0, z: 0, yaw: 0, age: 0, life: 1, size: 0, turn: 0 };
      launch(d, i, starts[Math.floor((i / count) * starts.length)]);
      d.age = 1 + hash01(i, 56) * 6;
      drifters.push(d);
      leaves.setColorAt(i, LEAF_HUES[Math.floor(hash01(i, 57) * LEAF_HUES.length)]);
    }
  }
  const float = (dt: number) => {
    if (!leaves) return;
    drifters.forEach((d, i) => {
      d.age += dt;
      const hex = map.hexes.get(hexKeyAt(d.x, d.z));
      let down = 0;
      if (hex?.spin) {
        const r = Math.hypot(d.x - hex.centre.x, d.z - hex.centre.z);
        down = funnel(r);
        // Swallowed.
        if (r < 0.09) d.age = Math.max(d.age, d.life - 0.3);
      }
      if (!hex || d.age >= d.life) launch(d, i, starts[Math.floor(hash01(i, d.turn, 58) * starts.length)]);
      const v = flowAt(map, d.x, d.z);
      // Gone before it would hang over the edge of a fall.
      if (!map.hexes.has(hexKeyAt(d.x + v.x * 0.14, d.z + v.z * 0.14))) d.age = Math.max(d.age, d.life - 0.4);
      d.x += v.x * SPEED * dt;
      d.z += v.z * SPEED * dt;
      const near = 0.1 - shore.line(d.x, d.z);
      if (near > 0) {
        // The bank turns it back into the stream.
        const g = gradient(shore, d.x, d.z);
        d.x += g.x * near * Math.min(1, dt * 5);
        d.z += g.z * near * Math.min(1, dt * 5);
      }
      const clock = uniforms.uTime.value + i * 1.7;
      d.yaw += dt * (Math.sin(clock * 0.6) * 0.5 + (hex?.spin ?? 0) * -2);
      const grow = smooth(0, 0.8, d.age) * smooth(0, 0.5, d.life - d.age);
      q.setFromEuler(e.set(Math.sin(clock * 1.9) * 0.12, d.yaw, Math.cos(clock * 1.6) * 0.14, 'YXZ'));
      m.compose(place.set(d.x, WATER_Y + down + 0.012, d.z), q, scale.setScalar(Math.max(1e-4, d.size * grow)));
      leaves!.setMatrixAt(i, m);
    });
    leaves.instanceMatrix.needsUpdate = true;
  };
  float(0);

  // --------------------------------------------------------------- splashes
  interface Drop {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    size: number;
    /** Seconds until it leaves the water; Infinity = spent. */
    wait: number;
  }
  const drops: Drop[] = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, wait: Infinity }));
  const spray = new THREE.InstancedMesh(
    keep(new THREE.IcosahedronGeometry(1, 0)),
    keep(new THREE.MeshStandardMaterial({ color: '#e8f2f0', emissive: '#7fa3a6', emissiveIntensity: 0.35, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.82 })),
    DROPS,
  );
  spray.frustumCulled = false;
  spray.userData.noAO = true;
  spray.visible = false;
  owned.push(spray);
  group.add(spray);
  const UP = new THREE.Vector3(0, 1, 0);
  const heading = new THREE.Vector3();
  let nextDrop = 0;
  let nextRing = 0;
  let splashes = 0;
  /** Rings that have not started yet hold their strength here. */
  const pending = rings.map(() => ({ wait: 0, strength: 0 }));

  const ring = (at: Ground, strength: number, wait: number) => {
    rings[nextRing].set(at.x, at.z, 0, 0);
    pending[nextRing] = { wait, strength };
    nextRing = (nextRing + 1) % RIPPLES;
  };

  return {
    group,
    tick(dt) {
      uniforms.uTime.value += dt;
      float(dt);
    },
    splash(at, strength, delay = 0) {
      splashes++;
      ring(at, strength, delay);
      ring(at, strength * 0.6, delay + 0.16);
      const n = Math.round(12 + 24 * strength);
      for (let i = 0; i < n; i++) {
        const d = drops[nextDrop];
        nextDrop = (nextDrop + 1) % DROPS;
        const a = ((i + hash01(splashes, i, 61)) / n) * Math.PI * 2;
        const out = 0.4 + hash01(splashes, i, 62) * 0.6;
        d.x = at.x + Math.cos(a) * 0.22;
        d.z = at.z + Math.sin(a) * 0.22;
        d.y = WATER_Y;
        d.vx = Math.cos(a) * out * strength;
        d.vz = Math.sin(a) * out * strength;
        d.vy = (1.35 + hash01(splashes, i, 63) * 1.3) * Math.sqrt(Math.max(0, strength));
        d.size = 0.007 + hash01(splashes, i, 64) ** 2 * 0.016;
        d.wait = delay + hash01(splashes, i, 65) * 0.06;
      }
    },
    wade(at) {
      let n = 0;
      for (const p of at) {
        if (n >= WADERS) break;
        if (map.hexes.has(hexKeyAt(p.x, p.z)) && shore.line(p.x, p.z) > 0) waders[n++].set(p.x, p.z, 1);
      }
      for (; n < WADERS; n++) waders[n].z = 0;
    },
    step(dt) {
      let moving = false;
      rings.forEach((r, i) => {
        const p = pending[i];
        if (p.strength > 0) {
          moving = true;
          p.wait -= dt;
          if (p.wait > 0) return;
          r.w = p.strength;
          p.strength = 0;
        }
        if (r.w <= 0) return;
        r.z += dt;
        if (r.z >= RIPPLE_LIFE) r.w = 0;
        else moving = true;
      });
      let flying = false;
      drops.forEach((d, i) => {
        let size = 0;
        if (d.wait !== Infinity) {
          flying = true;
          if (d.wait > 0) d.wait -= dt;
          else {
            d.vy -= GRAVITY * dt;
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            size = d.size;
            if (d.y < WATER_Y && d.vy < 0) d.wait = Infinity;
          }
        }
        // Stretched along the way it is going, as a flung drop is.
        heading.set(d.vx, d.vy, d.vz);
        const speed = heading.length();
        q.setFromUnitVectors(UP, speed > 1e-4 ? heading.divideScalar(speed) : UP);
        m.compose(place.set(d.x, d.y, d.z), q, scale.set(size, size * (1.2 + Math.min(2.2, speed * 1.4)), size));
        spray.setMatrixAt(i, m);
      });
      spray.visible = flying;
      if (flying) spray.instanceMatrix.needsUpdate = true;
      return moving || flying;
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}
