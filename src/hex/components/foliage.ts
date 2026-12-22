// Everything that grows: one leaf atlas drawn in a canvas, one leaf material
// (sun shining through, wind passing over) and the plants built from it.
//
// A plant is a handful of small curved cards wearing a cell of the atlas, plus
// tubes for stems, merged into one geometry. So a hedge, a fern and a foxglove
// share one material, and a hundred ferns are one draw call.

import * as THREE from 'three';
import { SUN_COLOR } from './daylight';
import { HEDGE_HEIGHT, hedgeLeaves, seeded } from './woodlandLayout';

type Vec = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Compass point `a` radians round, lifted by `lift`; unit length. */
const around = (a: number, lift = 0): Vec => V(Math.cos(a), lift, Math.sin(a)).normalize();

// ------------------------------------------------------------------- atlas
/** Which cell of the atlas each drawing lives in. Leaves grow from the bottom middle to the top. */
export const CELL = {
  leaf: 0,
  broad: 1,
  cluster: 3,
  fern: 4,
  rose: 5,
  daisy: 6,
  ivy: 7,
  lavender: 8,
  bramble: 9,
  plain: 10,
  wing: 11,
  poppy: 12,
  seed: 14,
} as const;
const GRID = 4;

type Ctx = CanvasRenderingContext2D;
interface LeafPen {
  x: number;
  y: number;
  /** Radians from straight up, clockwise. */
  turn: number;
  len: number;
  wid: number;
  /** Depth of the saw teeth, 0-1. */
  teeth?: number;
  /** 0 dark (behind) to 1 light (in front). */
  light?: number;
  veins?: number;
}

const grey = (l: number, warm = 0) => {
  // Near-white green: the vertex colour decides the real hue.
  const g = Math.min(255, 255 * l);
  return `rgb(${g * (0.9 + warm)}, ${g}, ${g * (0.72 - warm)})`;
};

/** One leaf: two halves catching light differently, a pale midrib and side veins. */
function drawLeaf(ctx: Ctx, p: LeafPen): void {
  const { len, wid, teeth = 0.12, light = 1, veins = 6 } = p;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.turn);
  const half = (t: number) => (wid / 2) * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.78)), 0.85);
  const steps = 26;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const saw = 1 - teeth * (((t * 11) % 1) * 0.9);
      ctx.lineTo(side * half(Math.min(t, 0.9999)) * saw, -t * len);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, (side * wid) / 2, 0);
    g.addColorStop(0, grey(light * (side < 0 ? 0.8 : 0.62)));
    g.addColorStop(0.75, grey(light * (side < 0 ? 0.95 : 0.74)));
    g.addColorStop(1, grey(light * (side < 0 ? 0.84 : 0.66), 0.08));
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < veins; i++) {
    const t = 0.1 + (i / veins) * 0.72;
    for (const side of [-1, 1]) {
      const reach = half(Math.min(0.98, t + 0.14)) * 0.86;
      for (const [dy, w, l] of [[0.012, 0.03, 0.5], [0, 0.017, 1]] as const) {
        ctx.strokeStyle = grey(light * l);
        ctx.lineWidth = wid * w;
        ctx.beginPath();
        ctx.moveTo(0, -t * len + dy * len);
        ctx.quadraticCurveTo(side * reach * 0.5, -(t + 0.05) * len + dy * len, side * reach, -(t + 0.15) * len + dy * len);
        ctx.stroke();
      }
    }
  }
  ctx.strokeStyle = grey(light, 0.04);
  ctx.lineWidth = Math.max(0.6, wid * 0.035);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -len * 0.95);
  ctx.stroke();
  ctx.restore();
}

/** Petals round a middle, seen from above. */
function drawFlower(ctx: Ctx, n: number, len: number, wid: number, notch: number, edge: string, throat: string): void {
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(50, 50);
    ctx.rotate((i / n) * Math.PI * 2);
    const g = ctx.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0.1, throat);
    g.addColorStop(0.55, edge);
    g.addColorStop(1, edge);
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(120,95,110,0.35)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-wid * 0.55, -len * 0.35, -wid * 0.72, -len * 1.02, -wid * 0.12, -len);
    ctx.lineTo(0, -len * (1 - notch));
    ctx.lineTo(wid * 0.12, -len);
    ctx.bezierCurveTo(wid * 0.72, -len * 1.02, wid * 0.55, -len * 0.35, 0, 0);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 0.25;
    for (const k of [-0.2, 0, 0.2]) {
      ctx.beginPath();
      ctx.moveTo(0, -len * 0.2);
      ctx.lineTo(k * wid, -len * 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Dots crowded into a disc: a flower's eye, a bramble's berry. */
function drawDots(ctx: Ctx, r: number, n: number, dot: number, dark: string, light: string): void {
  const rnd = seeded(n * 7 + 3);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const d = r * Math.sqrt(i / n);
    ctx.fillStyle = rnd() < 0.45 ? dark : light;
    ctx.beginPath();
    ctx.arc(50 + Math.cos(a) * d, 50 + Math.sin(a) * d, dot, 0, Math.PI * 2);
    ctx.fill();
  }
}

const DRAW: Record<keyof typeof CELL, (ctx: Ctx) => void> = {
  leaf: (c) => drawLeaf(c, { x: 50, y: 98, turn: 0, len: 95, wid: 74, teeth: 0.13, veins: 7 }),
  broad: (c) => {
    drawLeaf(c, { x: 50, y: 98, turn: 0, len: 95, wid: 84, teeth: 0.02, veins: 9 });
    // Slug holes and a brown edge: nothing in a real garden is perfect.
    c.globalCompositeOperation = 'destination-out';
    for (const [x, y, r] of [[34, 38, 3.4], [38, 43, 2.4], [66, 58, 3], [71, 33, 2.2]] as const) {
      c.beginPath();
      c.ellipse(x, y, r, r * 1.5, 0.5, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  },
  cluster: (c) => {
    const rnd = seeded(41);
    for (let i = 0; i < 46; i++) {
      const u = i / 46;
      const a = i * 2.39996;
      const r = 36 * (1 - u * 0.75);
      drawLeaf(c, {
        x: 50 + Math.cos(a) * r * 0.72,
        y: 50 + Math.sin(a) * r * 0.72,
        turn: a + Math.PI / 2 + (rnd() - 0.5) * 1.1,
        len: 22 + rnd() * 8,
        wid: 13 + rnd() * 4,
        light: 0.4 + u * 0.6,
        veins: 3,
      });
    }
  },
  fern: (c) => {
    c.strokeStyle = grey(0.8, 0.1);
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(50, 98);
    c.lineTo(50, 4);
    c.stroke();
    for (let i = 0; i < 22; i++) {
      const t = i / 22;
      const y = 90 - t * 85;
      const len = 45 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) + 2;
      for (const side of [-1, 1]) {
        drawLeaf(c, { x: 50, y, turn: side * (1.32 - t * 0.35), len, wid: Math.max(2.4, 6.2 - t * 3), teeth: 0.5, light: side < 0 ? 0.98 : 0.8, veins: 0 });
      }
    }
  },
  rose: (c) => {
    drawFlower(c, 5, 47, 46, 0.13, '#ffffff', '#fff3cf');
    drawDots(c, 11, 34, 1.7, '#c98a1c', '#ffd75a');
  },
  daisy: (c) => {
    drawFlower(c, 17, 47, 13, 0.02, '#ffffff', '#e9ecda');
    drawDots(c, 13, 90, 1.5, '#d18a10', '#ffcf3a');
  },
  ivy: (c) => {
    c.beginPath();
    c.moveTo(50, 98);
    for (const [x, y, cx, cy] of [[8, 80, 26, 92], [22, 58, 20, 68], [10, 34, 12, 46], [36, 34, 26, 32], [50, 4, 40, 18], [64, 34, 60, 18], [90, 34, 74, 32], [78, 58, 88, 46], [92, 80, 80, 68], [50, 98, 74, 92]] as const) {
      c.quadraticCurveTo(cx, cy, x, y);
    }
    const g = c.createLinearGradient(10, 0, 90, 60);
    g.addColorStop(0, grey(0.95));
    g.addColorStop(1, grey(0.6));
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = grey(1);
    c.lineWidth = 1.8;
    for (const [x, y] of [[14, 77], [16, 38], [50, 10], [84, 38], [86, 77]] as const) {
      c.beginPath();
      c.moveTo(50, 92);
      c.quadraticCurveTo(50, 62, x, y);
      c.stroke();
    }
  },
  lavender: (c) => {
    c.strokeStyle = '#9fb08a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(50, 98);
    c.lineTo(50, 30);
    c.stroke();
    const rnd = seeded(8);
    for (let i = 0; i < 11; i++) {
      const y = 66 - i * 6;
      const w = 17 * Math.sin(Math.PI * (0.22 + (i / 11) * 0.72));
      for (let k = 0; k < 7; k++) {
        c.fillStyle = ['#7a5cc0', '#9a7ce0', '#b9a1f4', '#5f46a4'][Math.floor(rnd() * 4)];
        c.beginPath();
        c.ellipse(50 + ((k - 3) / 3) * w, y + rnd() * 4, 4, 5.2, (k - 3) * 0.3, 0, Math.PI * 2);
        c.fill();
      }
    }
  },
  bramble: (c) => {
    drawLeaf(c, { x: 48, y: 62, turn: -1.15, len: 46, wid: 32, teeth: 0.26, light: 0.78 });
    drawLeaf(c, { x: 52, y: 62, turn: 1.15, len: 46, wid: 32, teeth: 0.26, light: 0.86 });
    drawLeaf(c, { x: 50, y: 66, turn: 0, len: 62, wid: 42, teeth: 0.26 });
    c.strokeStyle = '#b98a74';
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(50, 98);
    c.lineTo(50, 60);
    c.stroke();
  },
  plain: (c) => {
    c.fillStyle = '#ffffff';
    c.fillRect(-2, -2, 104, 104);
  },
  wing: (c) => {
    // Body edge at the left; fore wing up, hind wing down.
    for (const [cy, rx, ry, tilt] of [[70, 34, 25, 0.35], [36, 44, 30, -0.45]] as const) {
      const g = c.createRadialGradient(20, 52, 5, 46, cy, 52);
      g.addColorStop(0, '#8a7a6a');
      g.addColorStop(0.3, '#ffffff');
      g.addColorStop(0.72, '#f0e6dc');
      g.addColorStop(0.86, '#3a2a24');
      g.addColorStop(1, '#201612');
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(4 + rx, cy, rx, ry, tilt, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#ffffff';
    for (const [x, y, r] of [[78, 16, 3], [84, 26, 2.4], [62, 88, 2.4]] as const) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#4b3a58';
    c.beginPath();
    c.arc(56, 32, 5, 0, Math.PI * 2);
    c.fill();
  },
  poppy: (c) => {
    // One crumpled petal: dark blotch at the foot, paper-thin rim.
    const g = c.createLinearGradient(0, 98, 0, 4);
    g.addColorStop(0, '#1d0c10');
    g.addColorStop(0.2, '#3a0d10');
    g.addColorStop(0.32, '#d8281a');
    g.addColorStop(1, '#ff6a3c');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(42, 98);
    c.bezierCurveTo(2, 78, -4, 26, 20, 10);
    c.quadraticCurveTo(30, 16, 40, 6);
    c.quadraticCurveTo(54, 12, 64, 5);
    c.quadraticCurveTo(74, 14, 84, 12);
    c.bezierCurveTo(104, 30, 98, 78, 58, 98);
    c.fill();
    c.strokeStyle = 'rgba(120,10,10,0.3)';
    c.lineWidth = 0.9;
    for (let i = -5; i <= 5; i++) {
      c.beginPath();
      c.moveTo(50 + i * 1.2, 80);
      c.quadraticCurveTo(50 + i * 5, 50, 50 + i * 7.6, 14);
      c.stroke();
    }
  },
  seed: (c) => {
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(50, 92);
    c.lineTo(50, 44);
    c.stroke();
    for (let i = -7; i <= 7; i++) {
      c.beginPath();
      c.moveTo(50, 44);
      c.quadraticCurveTo(50 + i * 3, 30, 50 + i * 6, 16 + Math.abs(i) * 1.6);
      c.stroke();
    }
  },
};

/** The leaf atlas: `cell` pixels to a drawing. */
export function leafAtlas(cell: number): THREE.DataTexture {
  const size = cell * GRID;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let data = new Uint8Array(size * size * 4);
  if (ctx) {
    for (const [name, i] of Object.entries(CELL)) {
      ctx.save();
      ctx.translate((i % GRID) * cell, Math.floor(i / GRID) * cell);
      ctx.scale(cell / 100, cell / 100);
      ctx.beginPath();
      ctx.rect(0, 0, 100, 100);
      ctx.clip();
      DRAW[name as keyof typeof CELL](ctx);
      ctx.restore();
    }
    data = new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer);
    bleed(data, size, cell);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Fill see-through pixels with their cell's average colour, or small copies grow black edges. */
function bleed(data: Uint8Array, size: number, cell: number): void {
  for (let i = 0; i < GRID * GRID; i++) {
    const x0 = (i % GRID) * cell;
    const y0 = Math.floor(i / GRID) * cell;
    const sum = [0, 0, 0, 0];
    const each = (fn: (at: number) => void) => {
      for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) fn((y * size + x) * 4);
    };
    each((at) => {
      if (data[at + 3] < 200) return;
      for (let k = 0; k < 3; k++) sum[k] += data[at + k];
      sum[3]++;
    });
    if (!sum[3]) continue;
    each((at) => {
      const a = data[at + 3] / 255;
      for (let k = 0; k < 3; k++) data[at + k] = data[at + k] * a + (sum[k] / sum[3]) * (1 - a);
    });
  }
}

// ---------------------------------------------------------------- material
export interface Wind {
  /** The wind's clock, in seconds. */
  time: { value: number };
}

/** A breeze from the sun's side: gusts roll across the whole garden, tips lag and shiver. */
const WIND_VERTEX = /* glsl */ `
  {
    #ifdef USE_INSTANCING
      mat3 im = mat3(instanceMatrix);
      vec3 wp = (instanceMatrix * vec4(transformed, 1.0)).xyz;
    #else
      mat3 im = mat3(1.0);
      vec3 wp = transformed;
    #endif
    float sc = max(length(im[0]), 1e-4);
    float roll = sin(dot(wp.xz, vec2(0.42, 0.23)) - uWind * 1.25) + 0.6 * sin(dot(wp.xz, vec2(-0.17, 0.51)) - uWind * 0.71);
    float gust = smoothstep(-0.5, 1.4, roll);
    float bend = aWind.x * sc;
    float shiver = sin(uWind * (2.2 + aWind.y * 2.6) + aWind.y * 40.0 + wp.x * 1.7) * (0.12 + 0.3 * gust);
    vec3 push = bend * vec3(0.2 + gust + shiver, -0.22 * gust, 0.35 * gust + shiver * 0.8);
    transformed += (push * im) / (sc * sc);
  }`;

const LEAF_LIGHT = /* glsl */ `
  uniform vec3 uThrough;
  void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    // Sun through the leaf: when it is lit from behind, and more so looking toward the sun.
    float behind = saturate( 0.25 - dot( geometryNormal, directLight.direction ) );
    float toward = saturate( dot( -geometryViewDir, directLight.direction ) );
    reflectedLight.directDiffuse += directLight.color * uThrough * material.diffuseContribution * RECIPROCAL_PI * ( 0.5 * behind + 0.6 * toward * toward );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Leaf`;

/** The one material every plant wears. */
export function leafMaterial(o: { wind: Wind; atlas: THREE.DataTexture }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: o.atlas,
    vertexColors: true,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0,
    envMapIntensity: 0.7,
    // Leaf edges are smoothed by the multisampling. Coverage comes from alpha,
    // but the picture's own alpha must stay solid.
    alphaToCoverage: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  // Young green with the blue taken out: what sunlight is after a leaf.
  const through = { value: new THREE.Color(1.15, 1.6, 0.32).multiply(SUN_COLOR) };
  const size = o.atlas.image.width as number;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = o.wind.time;
    shader.uniforms.uThrough = through;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nattribute vec2 aWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      // Leaves carry the light of the clump they belong to, whichever way each card faces.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
      // Small copies lose their thin parts, so far leaves are cut a little fatter.
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec2 px = vMapUv * ${size.toFixed(1)};
          float lod = 0.5 * log2(max(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))), 1e-4));
          diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + max(0.0, lod) * 0.28));
        }`,
      );
  };
  mat.customProgramCacheKey = () => `leaf-${size}`;
  return mat;
}

// ----------------------------------------------------------------- builder
interface LeafShape {
  /** Where it joins the plant, which way it grows, and which way its face looks. */
  at: Vec;
  dir: Vec;
  face: Vec;
  len: number;
  wid: number;
  cell: number;
  color: THREE.ColorRepresentation;
  /** Colour at the far end; the same as `color` if left out. */
  tip?: THREE.ColorRepresentation;
  /** How far the end droops away from the face, as a share of the length. */
  curl?: number;
  /** How far the edges fold up, as a share of the width. */
  cup?: number;
  rows?: number;
  /** Light it as part of a bigger shape facing this way, by `softness` 0-1. */
  soft?: Vec;
  softness?: number;
  /** How far the wind carries its foot and its end. */
  sway?: [number, number];
  phase?: number;
}

const shade = (c: THREE.ColorRepresentation, k: number) => new THREE.Color(c).multiplyScalar(k);

/** Collects cards, tubes and lumps into one geometry. */
export class Plant {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private wind: number[] = [];
  private idx: number[] = [];

  private vertex(p: Vec, n: Vec, u: number, v: number, cell: number, c: THREE.Color, sway: number, phase: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    // 2% in from the cell's edge; canvas rows run down, so the foot is at the bottom.
    this.uv.push(((cell % GRID) + 0.02 + u * 0.96) / GRID, (Math.floor(cell / GRID) + 0.98 - v * 0.96) / GRID);
    this.col.push(c.r, c.g, c.b);
    this.wind.push(sway, phase);
    return this.pos.length / 3 - 1;
  }

  leaf(s: LeafShape): this {
    const dir = s.dir.clone().normalize();
    const side = dir.clone().cross(s.face);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const face = side.clone().cross(dir).normalize();
    const { curl = 0, cup = 0, rows = 1, softness = 0.6, sway = [0, 0], phase = 0 } = s;
    const cols = cup ? 2 : 1;
    const from = new THREE.Color(s.color);
    const to = new THREE.Color(s.tip ?? s.color);
    const c = new THREE.Color();
    const first = this.pos.length / 3;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      for (let k = 0; k <= cols; k++) {
        const a = (k / cols) * 2 - 1;
        const p = s.at
          .clone()
          .addScaledVector(dir, s.len * t)
          .addScaledVector(face, -curl * s.len * t * t + cup * s.wid * Math.abs(a))
          .addScaledVector(side, (s.wid / 2) * a);
        const n = face.clone().addScaledVector(dir, 2 * curl * t).addScaledVector(side, -2 * cup * a).normalize();
        if (s.soft) n.lerp(s.soft, softness).normalize();
        this.vertex(p, n, k / cols, t, s.cell, c.copy(from).lerp(to, t), sway[0] + (sway[1] - sway[0]) * t, phase);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const a = first + r * (cols + 1) + k;
        const b = a + cols + 1;
        this.idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return this;
  }

  /** A blade of grass: a tapering strip that bends over. */
  blade(at: Vec, dir: Vec, len: number, wid: number, bend: number, foot: THREE.ColorRepresentation, end: THREE.ColorRepresentation, sway: number, phase: number, rows = 2): this {
    const side = V(-dir.z, 0, dir.x);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const c = new THREE.Color();
    const a = new THREE.Color(foot);
    const b = new THREE.Color(end);
    const out = V(dir.x, 0, dir.z);
    const n = V(-dir.x * 0.4, 1, -dir.z * 0.4).normalize();
    const first = this.pos.length / 3;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const p = at.clone().addScaledVector(dir, len * t).addScaledVector(out, bend * len * t * t).addScaledVector(UP, -bend * len * 0.5 * t * t);
      c.copy(a).lerp(b, t);
      if (r === rows) this.vertex(p, n, 0.5, 0.5, CELL.plain, c, sway, phase);
      else for (const k of [-1, 1]) this.vertex(p.clone().addScaledVector(side, (k * wid * (1 - t * 0.55)) / 2), n, 0.5, 0.5, CELL.plain, c, sway * t * t, phase);
    }
    for (let r = 0; r < rows; r++) {
      const v = first + r * 2;
      if (r === rows - 1) this.idx.push(v, v + 1, v + 2);
      else this.idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    return this;
  }

  /** A stem or a cane through `points`, thinning from r0 to r1. */
  tube(points: Vec[], r0: number, r1: number, color: THREE.ColorRepresentation, sway: [number, number] = [0, 0], sides = 3, phase = 0): this {
    const first = this.pos.length / 3;
    const c = new THREE.Color(color);
    points.forEach((p, i) => {
      const t = i / (points.length - 1);
      const dir = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
      const x = dir.clone().cross(Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : UP).normalize();
      const y = x.clone().cross(dir);
      const r = r0 + (r1 - r0) * t;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a));
        this.vertex(p.clone().addScaledVector(n, r), n, 0.5, 0.5, CELL.plain, c, sway[0] + (sway[1] - sway[0]) * t * t, phase);
      }
    });
    for (let i = 0; i < points.length - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const a = first + i * sides + k;
        const b = first + i * sides + ((k + 1) % sides);
        this.idx.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
    return this;
  }

  /** A soft round thing: the dark inside of a bush, an apple, a berry. */
  ball(at: Vec, size: Vec, color: THREE.ColorRepresentation, detail = 1, low = 0.45, sway = 0): this {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.getAttribute('position');
    const base = new THREE.Color(color);
    const c = new THREE.Color();
    const first = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const n = V(p.getX(i), p.getY(i), p.getZ(i));
      c.copy(base).multiplyScalar(low + (1 - low) * (n.y * 0.5 + 0.5));
      this.vertex(n.clone().multiply(size).add(at), n.clone().divide(size).normalize(), 0.5, 0.5, CELL.plain, c, sway, 0);
      this.idx.push(first + i);
    }
    g.dispose();
    return this;
  }

  /** A foxglove's bell: an open cone hanging from `at` along `dir`. */
  bell(at: Vec, dir: Vec, len: number, r: number, foot: THREE.ColorRepresentation, lip: THREE.ColorRepresentation, sides: number, sway: number, phase: number): this {
    const first = this.pos.length / 3;
    const x = dir.clone().cross(UP);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    const y = x.clone().cross(dir).normalize();
    const rings: [number, number, THREE.Color][] = [
      [0, 0.25, new THREE.Color(foot)],
      [0.65, 0.72, new THREE.Color(foot).lerp(new THREE.Color(lip), 0.4)],
      [1, 1.15, new THREE.Color(lip)],
    ];
    for (const [t, k, c] of rings) {
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a));
        this.vertex(at.clone().addScaledVector(dir, len * t).addScaledVector(n, r * k), n, 0.5, 0.5, CELL.plain, c, sway, phase);
      }
    }
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < sides; i++) {
        const a = first + j * sides + i;
        const b = first + j * sides + ((i + 1) % sides);
        this.idx.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
    return this;
  }

  /** Copy another plant in, moved, turned and tinted: how a border becomes one draw call. */
  graft(g: THREE.BufferGeometry, m: THREE.Matrix4, tint?: THREE.Color): this {
    const first = this.pos.length / 3;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = g.getAttribute('color');
    const v = V(0, 0, 0);
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.col.push(c.getX(i) * (tint?.r ?? 1), c.getY(i) * (tint?.g ?? 1), c.getZ(i) * (tint?.b ?? 1));
    }
    this.uv.push(...(g.getAttribute('uv').array as unknown as number[]));
    const grown = Math.hypot(m.elements[0], m.elements[1], m.elements[2]);
    const wind = g.getAttribute('aWind');
    for (let i = 0; i < wind.count; i++) this.wind.push(wind.getX(i) * grown, wind.getY(i));
    for (const i of g.index!.array) this.idx.push(first + i);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.wind, 2));
    g.setIndex(this.idx);
    return g;
  }
}

// ------------------------------------------------------------------ plants
/** Deep and a little blue: a wall has to read as a wall at a glance. */
const HEDGE = ['#1f4a22', '#2a5c27', '#17401f', '#356a2a', '#28562f'];
const HEDGE_TIP = ['#5f9438', '#6fa23c', '#4d8436'];

/** One hedge along x, centred on its edge; `variant` picks its own set of leaves. */
export function hedgeGeometry(variant: number, detail: 0 | 1): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(500 + variant);
  hedgeLeaves(variant, detail ? 1 : 0.42).forEach((l, i) => {
    const high = l.up / HEDGE_HEIGHT;
    const out = V(l.out.x, l.out.y, l.out.z);
    // Grows out of the hedge and up, its face to the sky and outward.
    const dir = out.clone().multiplyScalar(0.75).add(V((rnd() - 0.5) * 1.3, 0.35 + rnd() * 0.5, (rnd() - 0.5) * 0.9)).normalize();
    const face = out.clone().addScaledVector(UP, 0.55).add(V((rnd() - 0.5) * 0.7, 0, (rnd() - 0.5) * 0.7)).normalize();
    // Leaves low down and deep in sit in the hedge's own shade; the top ones are new growth.
    const k = (0.72 + 0.5 * high) * (0.8 + rnd() * 0.4);
    const young = high > 0.72 && l.tint > 0.45;
    const wide = l.size * (0.62 + rnd() * 0.2);
    const len = l.size * 1.15;
    plant.leaf({
      at: V(l.along, l.up, l.across).addScaledVector(dir, -len * 0.5),
      dir,
      face,
      len,
      wid: wide,
      cell: CELL.leaf,
      color: shade(HEDGE[i % HEDGE.length], k * 0.75),
      tip: shade(young ? HEDGE_TIP[i % HEDGE_TIP.length] : HEDGE[(i + 2) % HEDGE.length], k * 1.15),
      curl: 0.22,
      cup: detail ? 0.16 : 0,
      soft: out,
      softness: 0.55,
      sway: [0, l.tint > 0.86 ? 0.03 : 0.006],
      phase: l.tint,
    });
  });
  return plant.build();
}

/** The dark inside of a hedge and its woody feet: nothing shows through it, and it throws the shadow. */
export function hedgeHeartGeometry(): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(500);
  for (let i = 0; i < 4; i++) {
    plant.ball(V((i / 3 - 0.5) * 0.36, 0.17, (rnd() - 0.5) * 0.02), V(0.11, 0.17, 0.12), '#1c3b18', 0, 0.35);
    const x = (i / 3 - 0.5) * 0.4 + (rnd() - 0.5) * 0.05;
    plant.tube([V(x, -0.01, 0.02), V(x - 0.01, 0.16, 0)], 0.018, 0.011, '#5a4230', [0, 0], 4);
  }
  return plant.build();
}

/** A five-petal dog rose on two leaves, facing +z, as big as a hedge wants it. */
export function roseGeometry(petals: boolean): THREE.BufferGeometry {
  const plant = new Plant();
  if (!petals) {
    return plant.leaf({ at: V(0, -0.052, 0.015), dir: UP, face: V(0, 0, 1), len: 0.104, wid: 0.104, cell: CELL.rose, color: '#ffffff', soft: V(0, 0.5, 0.86) }).build();
  }
  for (let i = 0; i < 5; i++) {
    // Each petal is its own cupped slice of the flower.
    const a = (i / 5) * Math.PI * 2;
    plant.leaf({
      at: V(0, 0, 0.012),
      dir: V(Math.cos(a), Math.sin(a), 0.32),
      face: V(-Math.cos(a) * 0.3, -Math.sin(a) * 0.3, 1),
      len: 0.052,
      wid: 0.056,
      cell: CELL.plain,
      color: '#ffe9c0',
      tip: '#ffffff',
      curl: 0.25,
      cup: 0.1,
      soft: V(0, 0.5, 0.86),
      softness: 0.3,
    });
  }
  // Its gold eye.
  plant.leaf({ at: V(0, -0.014, 0.024), dir: V(0.5, 1, 0), face: V(0, 0, 1), len: 0.026, wid: 0.026, cell: CELL.plain, color: '#f2b32a' });
  return plant.build();
}

/** A tuft of grass. */
export function tuftGeometry(blades: number, height: number, seed: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(seed);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rnd() * 0.9;
    const lean = 0.12 + rnd() * 0.5;
    plant.blade(
      V(Math.cos(a) * 0.018 * rnd() * 2, -0.01, Math.sin(a) * 0.018 * rnd() * 2),
      V(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(),
      height * (0.6 + rnd() * 0.55),
      height * 0.085,
      0.25 + rnd() * 0.4,
      '#3c5a22',
      i % 4 === 3 ? '#e8e29a' : '#c8e27c',
      height * 0.22,
      rnd(),
    );
  }
  return plant.build();
}

/** A daisy: ray petals with a gold eye, on a thin stem. Tint it for a buttercup. */
export function daisyGeometry(height: number, size: number, leaves: number): THREE.BufferGeometry {
  const sway = height * 0.16;
  const top = V(height * 0.1, height, height * 0.04);
  const face = new Plant().leaf({ at: V(0, 0, -size / 2), dir: V(0, 0, 1), face: UP.clone(), len: size, wid: size, cell: CELL.daisy, color: '#ffffff', cup: 0.1, rows: 2, sway: [sway, sway] });
  const bloom = new Plant();
  bloom.tube([V(0, 0, 0), V(0.01, height * 0.55, 0), top], size * 0.05, size * 0.04, '#7fa04a', [0, sway], 3);
  bloom.graft(face.build(), new THREE.Matrix4().makeRotationZ(-0.18).setPosition(top.x, top.y, top.z));
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.4;
    bloom.leaf({ at: V(0, 0.005, 0), dir: around(a, 0.35), face: UP, len: height * 0.5, wid: height * 0.2, cell: CELL.leaf, color: '#48702c', tip: '#7ba23e', curl: 0.2 });
  }
  return bloom.build();
}

/** Bulrushes and their long leaves, at the water's edge. */
export function reedGeometry(fine: boolean): THREE.BufferGeometry {
  const plant = new Plant();
  for (let i = 0; i < 3; i++) {
    const h = 0.27 + i * 0.055;
    const x = (i - 1) * 0.04;
    const z = (i % 2) * 0.035;
    const top = V(x * 1.5, h, z);
    plant.tube([V(x, 0, z), V(x * 1.2, h * 0.6, z), top], 0.007, 0.004, '#8fa850', [0, 0.05], 3);
    plant.tube([top.clone().add(V(0, -0.02, 0)), top.clone().add(V(0.003, 0.064, 0))], 0.013, 0.012, '#6b3f22', [0.05, 0.05], fine ? 6 : 4);
    plant.tube([top.clone().add(V(0.003, 0.06, 0)), top.clone().add(V(0.005, 0.1, 0))], 0.012, 0.001, '#c9b06a', [0.05, 0.055], 3);
  }
  for (let i = 0; i < (fine ? 6 : 3); i++) {
    const a = i * (fine ? 1.1 : 2.1) + 0.3;
    plant.blade(V(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03), V(Math.cos(a) * 0.22, 1, Math.sin(a) * 0.22).normalize(), 0.3 + (i % 3) * 0.05, 0.017, 0.3, '#4c6b2c', '#b9cf6c', 0.05, i / 6);
  }
  return plant.build();
}

/** A shuttlecock of fern fronds, one unit tall. */
export function fernGeometry(fronds: number, rows: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(61);
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rnd() * 0.4;
    const lift = 1.1 + rnd() * 1.1;
    plant.leaf({
      at: V(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05),
      dir: around(a, lift),
      face: V(-Math.cos(a) * lift, 1, -Math.sin(a) * lift),
      len: 1.05 + rnd() * 0.3,
      wid: 0.5,
      cell: CELL.fern,
      color: '#2f5426',
      tip: i % 3 ? '#86ad46' : '#a8bc50',
      curl: 0.42 + rnd() * 0.2,
      cup: 0.08,
      rows,
      soft: UP,
      softness: 0.35,
      sway: [0, 0.12],
      phase: rnd(),
    });
  }
  return plant.build();
}

/** Burdock, hostas: the big soft leaves of the foreground. One unit tall. */
export function broadGeometry(leaves: number, rows: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(77);
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + rnd() * 0.7;
    const lift = 0.7 + rnd() * 1.3;
    const mid = around(a, lift).multiplyScalar(0.34 + rnd() * 0.1);
    plant.tube([V(0, 0, 0), mid.clone().multiplyScalar(0.5).add(V(0, 0.04, 0)), mid], 0.026, 0.017, '#8a9a58', [0, 0.02], 3);
    plant.leaf({
      at: mid,
      dir: around(a, lift * 0.45),
      face: V(-Math.cos(a) * 0.5, 1, -Math.sin(a) * 0.5),
      len: 0.72 + rnd() * 0.25,
      wid: 0.5 + rnd() * 0.14,
      cell: CELL.broad,
      color: '#35602c',
      tip: '#7fa445',
      curl: 0.32 + rnd() * 0.2,
      cup: 0.13,
      rows,
      soft: UP,
      softness: 0.25,
      sway: [0.02, 0.07],
      phase: rnd(),
    });
  }
  return plant.build();
}

/** A foxglove: a spire of hanging bells over a rosette. One unit tall. */
export function foxgloveGeometry(bells: number, sides: number, foot = '#a8307e', lip = '#ff9fd0'): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(93);
  const sway = 0.1;
  const spine = (t: number) => V(0.035 * Math.sin(t * 2.4), t, 0.02 * t);
  plant.tube([0, 0.3, 0.6, 1].map(spine), 0.017, 0.004, '#7d9a4a', [0, sway], 4);
  for (let i = 0; i < bells; i++) {
    const t = 0.36 + 0.6 * (i / bells);
    const young = Math.max(0, (t - 0.72) / 0.28);
    const a = i * 2.39996;
    const size = 1 - young * 0.72;
    const dir = V(Math.cos(a), -0.75 + young * 0.6, Math.sin(a)).normalize();
    plant.bell(spine(t).addScaledVector(dir, 0.008), dir, 0.085 * size, 0.03 * size, foot, young > 0.6 ? '#c9cf8a' : lip, sides, sway * t * t, 0.3);
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + rnd() * 0.3;
    plant.leaf({
      at: spine(0.02 + (i % 3) * 0.08),
      dir: around(a, 0.75),
      face: V(-Math.cos(a) * 0.4, 1, -Math.sin(a) * 0.4),
      len: 0.3 - (i % 3) * 0.05,
      wid: 0.13,
      cell: CELL.leaf,
      color: '#3c642e',
      tip: '#80a34a',
      curl: 0.45,
      cup: 0.1,
      rows: 2,
      sway: [0, 0.03],
      phase: rnd(),
    });
  }
  return plant.build();
}

/** A cushion of lavender, about one unit tall. */
export function lavenderGeometry(stems: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(107);
  for (let i = 0; i < stems; i++) {
    const a = i * 2.39996;
    const r = Math.sqrt(i / stems);
    const lean = r * 0.62;
    const dir = V(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize();
    plant.leaf({
      at: V(Math.cos(a) * r * 0.18, 0.12, Math.sin(a) * r * 0.18),
      dir,
      face: around(a + 1.3 + rnd(), 0.2),
      len: 0.72 + rnd() * 0.22,
      wid: 0.24,
      cell: CELL.lavender,
      color: '#ffffff',
      soft: V(Math.cos(a) * r, 1, Math.sin(a) * r).normalize(),
      softness: 0.8,
      sway: [0, 0.1],
      phase: rnd(),
    });
  }
  for (let i = 0; i < stems * 0.7; i++) {
    const a = i * 2.39996 + 1;
    const lean = 0.3 + rnd() * 0.8;
    plant.blade(V(0, 0, 0), V(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), 0.42, 0.035, 0.2, '#4c6248', '#a9bd98', 0.03, rnd());
  }
  return plant.build();
}

/** Three poppies and their feathery leaves, one unit tall. */
export function poppyGeometry(blooms: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(119);
  for (let i = 0; i < blooms; i++) {
    const a = i * 2.2;
    const h = 1 - i * 0.17;
    const top = V(Math.cos(a) * 0.2, h, Math.sin(a) * 0.2);
    const phase = rnd();
    plant.tube([V(0, 0, 0), V(top.x * 0.4, h * 0.55, top.z * 0.4), top], 0.012, 0.008, '#7e9a52', [0, 0.12], 3, phase);
    for (let k = 0; k < 4; k++) {
      const b = k * (Math.PI / 2) + i;
      plant.leaf({
        at: top.clone(),
        dir: around(b, k % 2 ? 0.75 : 0.55),
        face: V(-Math.cos(b) * 0.7, 1, -Math.sin(b) * 0.7),
        len: 0.17,
        wid: 0.21,
        cell: CELL.poppy,
        color: '#ffffff',
        curl: 0.1,
        cup: 0.16,
        sway: [0.12, 0.13],
        phase,
      });
    }
    plant.ball(top.clone().add(V(0, 0.035, 0)), V(0.024, 0.03, 0.024), '#3d4a2c', 0, 0.6, 0.12);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.4;
    plant.leaf({ at: V(0, 0.01, 0), dir: around(a, 1), face: V(-Math.cos(a), 1, -Math.sin(a)), len: 0.42, wid: 0.17, cell: CELL.fern, color: '#4a6b3a', tip: '#8eab5c', curl: 0.35, rows: 2, sway: [0, 0.04], phase: rnd() });
  }
  return plant.build();
}

/** A bramble: canes arching out of a thicket of three-part leaves, berries at every stage. */
export function brambleGeometry(leaves: number, canes: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(131);
  plant.ball(V(0, 0.22, 0), V(0.52, 0.36, 0.46), '#152311', 0, 0.3);
  for (let i = 0; i < canes; i++) {
    const a = (i / canes) * Math.PI * 2 + 0.4;
    const far = 0.85 + rnd() * 0.35;
    const h = 0.52 + rnd() * 0.25;
    const arc = [0, 0.25, 0.5, 0.75, 1].map((t) => V(Math.cos(a) * far * t, h * Math.sin(Math.PI * (0.08 + t * 0.86)), Math.sin(a) * far * t));
    plant.tube(arc, 0.02, 0.008, '#4c4a2c', [0, 0.05], 3);
    for (let k = 0; k < 2; k++) {
      const p = arc[2 + (k % 2)].clone().add(V((rnd() - 0.5) * 0.12, -0.03, (rnd() - 0.5) * 0.12));
      plant.ball(p, V(0.034, 0.04, 0.034), ['#2a1026', '#8d1a35', '#c23b3b'][(i + k) % 3], 0, 0.5, 0.03);
    }
  }
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.39996;
    const up = 1 - (i + 0.5) / leaves;
    const flat = Math.sqrt(1 - up * up);
    const out = V(Math.cos(a) * flat, up, Math.sin(a) * flat);
    const at = out.clone().multiply(V(0.6, 0.44, 0.54)).add(V(0, 0.16, 0));
    plant.leaf({
      at,
      dir: out.clone().add(V((rnd() - 0.5) * 0.9, 0.1, (rnd() - 0.5) * 0.9)),
      face: out.clone().addScaledVector(UP, 0.9).normalize(),
      len: 0.34 + rnd() * 0.12,
      wid: 0.32,
      cell: CELL.bramble,
      color: shade('#2c4a20', 0.5 + up * 0.6),
      tip: shade(['#5b7f34', '#6d8c38', '#8a7a3a'][i % 3], 0.55 + up * 0.6),
      curl: 0.25,
      soft: out,
      softness: 0.5,
      sway: [0, 0.03],
      phase: rnd(),
    });
  }
  return plant.build();
}

/** A round leafy mass on `cards` clusters: a shrub, or one bough of a tree. */
function crown(plant: Plant, at: Vec, size: Vec, cards: number, card: number, seed: number, dark: string, lit: string, extra?: (p: Vec, out: Vec, i: number) => void): void {
  const rnd = seeded(seed);
  plant.ball(at, size.clone().multiplyScalar(0.8), shade(dark, 0.4), cards > 50 ? 1 : 0, 0.35);
  for (let i = 0; i < cards; i++) {
    const a = i * 2.39996 + rnd() * 0.5;
    const y = 1 - (1.72 * (i + 0.5)) / cards;
    const flat = Math.sqrt(Math.max(0, 1 - y * y));
    const out = V(Math.cos(a) * flat, y, Math.sin(a) * flat);
    const p = out.clone().multiplyScalar(0.84 + rnd() * 0.22).multiply(size).add(at);
    const spin = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(out).normalize();
    const k = 0.5 + 0.5 * (y * 0.5 + 0.5) + rnd() * 0.12;
    const s = card * (0.8 + rnd() * 0.5);
    const face = out.clone().add(V((rnd() - 0.5) * 0.9, 0.35, (rnd() - 0.5) * 0.9)).normalize();
    plant.leaf({
      at: p.clone().addScaledVector(spin, -s / 2),
      dir: spin,
      face,
      len: s,
      wid: s,
      cell: CELL.cluster,
      color: shade(dark, k),
      tip: shade(lit, k),
      soft: out,
      softness: 0.75,
      sway: [0.03, 0.05],
      phase: rnd(),
    });
    extra?.(p, out, i);
  }
}

/** A shrub in flower: roses if `blossom`, else plain leaf. About one unit across and tall. */
export function shrubGeometry(cards: number, blossom: string | null): THREE.BufferGeometry {
  const plant = new Plant();
  const flowers = (p: Vec, out: Vec, i: number) => {
    if (!blossom || i % 2 || out.y < -0.1) return;
    plant.leaf({ at: p.clone().addScaledVector(out, 0.05).add(V(0, -0.07, 0)), dir: V(0.1, 1, -0.5 * out.y), face: out, len: 0.15, wid: 0.15, cell: CELL.rose, color: blossom, soft: out, softness: 0.6, sway: [0.03, 0.05] });
  };
  crown(plant, V(0, 0.48, 0), V(0.5, 0.46, 0.5), cards, 0.4, 151, '#2f5526', '#6f9440', flowers);
  crown(plant, V(0.36, 0.3, 0.2), V(0.34, 0.3, 0.32), Math.round(cards * 0.45), 0.36, 152, '#2b4f24', '#64893a', flowers);
  crown(plant, V(-0.34, 0.32, 0.14), V(0.36, 0.32, 0.34), Math.round(cards * 0.45), 0.36, 153, '#2b4f24', '#64893a', flowers);
  return plant.build();
}

/** An old apple tree: a leaning trunk, boughs, and fruit in the leaves. About 6 units tall. */
export function appleTreeGeometry(cards: number, fine: boolean): THREE.BufferGeometry {
  const plant = new Plant();
  const bark = '#6b5442';
  plant.tube([V(0, -0.3, 0), V(0.12, 0.9, 0.05), V(-0.1, 2, 0), V(0.05, 3.1, 0.05)], 0.42, 0.24, bark, [0, 0], fine ? 7 : 4);
  const boughs: [Vec, Vec][] = [
    [V(0, 4.9, 0), V(1.7, 1.25, 1.6)],
    [V(1.6, 3.9, 0.4), V(1.35, 1, 1.2)],
    [V(-1.6, 4.1, -0.2), V(1.4, 1.05, 1.25)],
    [V(0.2, 4.0, 1.5), V(1.2, 0.95, 1.1)],
    [V(-0.1, 4.1, -1.5), V(1.2, 0.95, 1.1)],
  ];
  boughs.forEach(([at, size], b) => {
    plant.tube([V(-0.05, 2.1, 0), V(at.x * 0.55, 3, at.z * 0.55), at], 0.17, 0.06, bark, [0, 0.02], 3);
    crown(plant, at, size, b ? Math.round(cards * 0.75) : cards, 1.25, 170 + b, '#33582a', '#84a344', (p, out, i) => {
      if (!fine || i % 11 || out.y > 0.55) return;
      plant.ball(p.clone().addScaledVector(out, 0.1), V(0.15, 0.14, 0.15), '#c8402c', 0, 0.5, 0.04);
    });
  });
  return plant.build();
}

/** Ivy and a climbing rose spilling over a wall top: a mat `w` wide hanging `h` down, facing +z. */
export function climberGeometry(w: number, h: number, leaves: number, blossom: string | null, seed: number): THREE.BufferGeometry {
  const plant = new Plant();
  const rnd = seeded(seed);
  for (let i = 0; i < leaves; i++) {
    const x = (rnd() + rnd() - 1) * w * 0.5;
    const reach = h * (0.45 + 0.55 * Math.sin(x * 2.1 + seed) ** 2);
    const y = 0.16 - reach * rnd() ** 1.3;
    const top = y > 0;
    const rose = blossom !== null && i % 6 === 0;
    const s = rose ? 0.3 : 0.26 + rnd() * 0.14;
    const lit = 0.65 + rnd() * 0.5;
    plant.leaf({
      at: V(x, y, top ? rnd() * 0.3 - 0.2 : 0.05 + rnd() * 0.1),
      dir: V((rnd() - 0.5) * 1.4, rose ? 0.6 : -0.7, 0.35),
      face: V((rnd() - 0.5) * 0.6, top ? 1 : 0.35, 1),
      len: s,
      wid: s,
      cell: rose ? CELL.rose : CELL.ivy,
      color: rose ? blossom : shade('#3c6a34', lit),
      tip: rose ? blossom : shade('#6b9140', lit),
      cup: 0.08,
      soft: V(0, 0.5, 0.85),
      softness: 0.4,
      sway: [0, 0.03],
      phase: rnd(),
    });
  }
  return plant.build();
}

/** One butterfly wing, root at the origin, reaching +x. */
export function wingGeometry(): THREE.BufferGeometry {
  return new Plant().leaf({ at: V(0, 0, 0.11), dir: V(0, 0, -1), face: UP, len: 0.22, wid: 0.2, cell: CELL.wing, color: '#ffffff' }).build().translate(0.1, 0, 0);
}
