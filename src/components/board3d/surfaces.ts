// What the board is made of (#8435, glow-up 3 P3): worn deck plate, moving
// liquid, ribbed rubber belts and pits that drop to the furnace.
//
// Everything here is a shader on geometry the board already instances, so a
// 12x17 board gains no draw calls. Motion comes from one shared clock that
// boardMesh's tick() writes; under reduced motion nothing ticks and it all
// holds still.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoardDef, Position, TileDef } from '../../engine';

export interface Clock {
  value: number;
}

export const NOISE = `
  float ddHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float ddNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ddHash(i), ddHash(i + vec2(1, 0)), f.x),
               mix(ddHash(i + vec2(0, 1)), ddHash(i + vec2(1, 1)), f.x), f.y);
  }`;

/** The furnace under the board: slow and dim. A pit is `close`: finer and hotter. */
export function furnaceMaterial(time: Clock, close = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: time, uScale: { value: close ? 2.4 : 1 }, uHeat: { value: close ? 1.7 : 1.5 } },
    vertexShader: `
      varying vec2 vP;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vP = w.xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uHeat;
      uniform float uScale;
      varying vec2 vP;
      ${NOISE}
      void main() {
        vec2 p = vP * uScale;
        float n = ddNoise(p * 0.9 + uTime * 0.07) * 0.6 + ddNoise(p * 2.3 - uTime * 0.11) * 0.4;
        float vein = smoothstep(0.55, 0.86, n);
        vec3 col = mix(vec3(0.05, 0.007, 0.003), vec3(1.5, 0.36, 0.05), vein * vein) * uHeat;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Clone a standard material and splice GLSL into it. */
function spliced(
  base: THREE.Material,
  key: string,
  uniforms: Record<string, THREE.IUniform>,
  attributes: string,
  toFragment: string,
  edits: Record<string, string>,
): THREE.Material {
  const m = base.clone();
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const varyings = `varying vec3 ddLocal;\nvarying vec2 ddWorld;\n${attributes ? 'varying float ddAttr;' : ''}`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${varyings}\n${attributes}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ddLocal = position;
        #ifdef USE_INSTANCING
          ddWorld = (instanceMatrix * vec4(position, 1.0)).xz;
        #else
          ddWorld = position.xz;
        #endif
        ${attributes ? 'ddAttr = aCell;' : ''}`,
      );
    let f = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>\n${varyings}\nuniform float uTime;\n${NOISE}\n${toFragment}`,
    );
    for (const [chunk, code] of Object.entries(edits)) {
      f = f.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
    }
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const ATTR = 'attribute float aCell;';

/** Give each instance of a mesh one number its shader can read as `ddAttr`. */
export function setCellAttribute(mesh: THREE.InstancedMesh | null, values: number[]): void {
  mesh?.geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(values), 1));
}

/**
 * Deck plate that has been driven on: uneven paint, oil stains, bare metal
 * along the edges, a few polished patches. Seams are lifted so the grid stays
 * countable without shouting. Worn in world space, so no two squares match.
 */
export function deckMaterial(base: THREE.Material): THREE.Material {
  return spliced(base, 'dd-deck', { uTime: { value: 0 } }, '', '', {
    color_fragment: `
      float ddEdge = max(abs(ddLocal.x), abs(ddLocal.z));
      float ddLum = dot(diffuseColor.rgb, vec3(0.333));
      diffuseColor.rgb += vec3(0.028, 0.034, 0.046) * (1.0 - smoothstep(0.02, 0.08, ddLum));
      float ddPaint = ddNoise(ddWorld * 0.7) * 0.6 + ddNoise(ddWorld * 2.9 + 4.0) * 0.4;
      diffuseColor.rgb *= 0.62 + 0.76 * ddPaint;
      diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.5, 0.9, ddNoise(ddWorld * 1.35 + 11.0));
      float ddBare = smoothstep(0.33, 0.415, ddEdge) * (1.0 - smoothstep(0.42, 0.43, ddEdge))
        * smoothstep(0.5, 0.8, ddNoise(ddWorld * 8.0));
      float ddScratch = smoothstep(0.86, 0.95, ddNoise(vec2(ddWorld.x * 2.0 + ddWorld.y * 1.4, ddWorld.y * 26.0 - ddWorld.x * 19.0)))
        * smoothstep(0.45, 0.7, ddNoise(ddWorld * 1.1 + 30.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.225, 0.22), max(ddBare * 0.42, ddScratch * 0.22));`,
    roughnessmap_fragment: `
      roughnessFactor = mix(roughnessFactor, 0.24, 0.7 * smoothstep(0.52, 0.78, ddNoise(ddWorld * 0.85 + 3.0)));`,
  });
}

/**
 * Paint that has taken knocks, for the pieces standing on the deck: grime in
 * patches, chips down to dark metal. Keeps each piece's own colour readable.
 */
export function wornMaterial(base: THREE.Material): THREE.Material {
  return spliced(base, 'dd-worn', { uTime: { value: 0 } }, '', '', {
    color_fragment: `
      vec2 ddAt = ddWorld + ddLocal.y * vec2(0.83, 0.57);
      float ddGrime = ddNoise(ddAt * 3.1) * 0.6 + ddNoise(ddAt * 9.0 + 5.0) * 0.4;
      diffuseColor.rgb *= 0.62 + 0.62 * ddGrime;
      float ddChip = smoothstep(0.71, 0.76, ddNoise(ddAt * 11.0 + 17.0) * 0.6 + ddNoise(ddAt * 31.0) * 0.4);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.07, 0.066), 0.85 * ddChip);`,
    roughnessmap_fragment: 'roughnessFactor = clamp(mix(0.62 - 0.4 * ddGrime, 0.42, ddChip), 0.1, 1.0);',
    metalnessmap_fragment: 'metalnessFactor = mix(max(metalnessFactor, 0.3), 0.85, ddChip);',
  });
}

/**
 * Paint laid on steel, for the arrows on belts and gears: scuffed to bare metal
 * in places. Worn in its own space, because the belts' arrows travel.
 */
export function stencilMaterial(base: THREE.Material): THREE.Material {
  return spliced(base, 'dd-stencil', { uTime: { value: 0 } }, '', '', {
    color_fragment: `
      float ddGrime = ddNoise(ddLocal.xz * 9.0) * 0.6 + ddNoise(ddLocal.xz * 23.0 + 5.0) * 0.4;
      float ddChip = smoothstep(0.76, 0.84, ddNoise(ddLocal.xz * 27.0 + 17.0) * 0.65 + ddNoise(ddLocal.xz * 67.0) * 0.35);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.7 + 0.45 * ddGrime), vec3(0.12, 0.12, 0.12), 0.7 * ddChip);`,
    roughnessmap_fragment: 'roughnessFactor = mix(0.55, 0.3, ddChip);',
    metalnessmap_fragment: 'metalnessFactor = mix(0.15, 0.9, ddChip);',
    emissivemap_fragment: 'totalEmissiveRadiance *= (0.75 + 0.35 * ddGrime) * (1.0 - 0.8 * ddChip);',
  });
}

export interface DeckPlates {
  color: THREE.Texture;
  relief: THREE.Texture;
}

/** The baked steel plates (scripts/art/deck_plates.py), or null for the painted deck above. */
export async function loadDeckPlates(): Promise<DeckPlates | null> {
  const loader = new THREE.TextureLoader();
  const load = async (name: string) => {
    const t = await loader.loadAsync(`/textures/derby/${name}.webp`);
    t.flipY = false;
    t.anisotropy = 8;
    return t;
  };
  try {
    const [color, relief] = await Promise.all([load('deck-color'), load('deck-relief')]);
    color.colorSpace = THREE.SRGBColorSpace;
    return { color, relief };
  } catch {
    return null;
  }
}

/** A flat plate for `platedDeckMaterial`: its rivets and bevels are in the texture. */
export const plateGeometry = () => new THREE.BoxGeometry(0.99, 0.05, 0.99);

/**
 * Real worn steel. Each square picks one of the atlas's 64 plates and a quarter
 * turn from its own coordinates; slopes, bare metal and grease come with it.
 */
export function platedDeckMaterial(plates: DeckPlates): THREE.Material {
  const base = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.3 });
  const material = spliced(
    base,
    'dd-plates',
    { uTime: { value: 0 }, uPlate: { value: plates.color }, uRelief: { value: plates.relief } },
    '',
    'uniform sampler2D uPlate;\nuniform sampler2D uRelief;',
    {
      color_fragment: `
        vec2 ddCell = floor(ddWorld);
        float ddPick = ddHash(ddCell + 0.5);
        float ddTurn = floor(fract(ddPick * 191.7) * 4.0) * 1.5707963;
        mat2 ddSpin = mat2(cos(ddTurn), sin(ddTurn), -sin(ddTurn), cos(ddTurn));
        vec2 ddFlat = ddLocal.xz;
        float ddIndex = floor(ddPick * 64.0);
        vec2 ddUv = (vec2(mod(ddIndex, 8.0), floor(ddIndex / 8.0)) + clamp(ddSpin * ddFlat + 0.5, 0.004, 0.996)) / 8.0;
        vec2 ddDx = ddSpin * dFdx(ddFlat) / 8.0, ddDy = ddSpin * dFdy(ddFlat) / 8.0;
        vec3 ddPlate = textureGrad(uPlate, ddUv, ddDx, ddDy).rgb;
        vec3 ddRelief = textureGrad(uRelief, ddUv, ddDx, ddDy).rgb;
        float ddWear = ddNoise(ddWorld * 0.42 + 7.0) * 0.65 + ddNoise(ddWorld * 1.6) * 0.35;
        diffuseColor.rgb *= ddPlate * vec3(0.95, 1.0, 1.1) * (1.36 + 0.45 * ddWear);
        float ddBare = smoothstep(0.09, 0.26, dot(ddPlate, vec3(0.333)));`,
      roughnessmap_fragment: 'roughnessFactor = clamp(ddRelief.b + 0.16 * (ddWear - 0.5), 0.08, 1.0);',
      metalnessmap_fragment: 'metalnessFactor = mix(0.12, 0.95, ddBare);',
      normal_fragment_maps: `
        vec2 ddSlope = (ddRelief.rg * 2.0 - 1.0) * ddSpin;
        float ddTop = step(0.02, ddLocal.y);
        normal = normalize(mix(normal, (viewMatrix * vec4(normalize(vec3(-ddSlope.x, 1.0, -ddSlope.y)), 0.0)).xyz, ddTop));`,
    },
  );
  base.dispose();
  return material;
}

/**
 * Black ribbed rubber in a belt's bed. `ddAttr` is the cell's signed speed in
 * tiles a second; on a curve the ribs run round the corner it turns about, and
 * a negative speed runs them the other way.
 */
export function beltMaterial(base: THREE.Material, time: Clock, curve: boolean): THREE.Material {
  const travel = curve
    ? `vec2 ddArm = vec2(0.5 - ddLocal.x, ddLocal.z + 0.5);
       float ddAcross = length(ddArm) - 0.5;
       float ddAlong = atan(ddArm.y, ddArm.x) * 0.637;`
    : `float ddAcross = ddLocal.x;
       float ddAlong = ddLocal.z;`;
  return spliced(base, `dd-belt-${curve}`, { uTime: time }, ATTR, '', {
    color_fragment: `
      ${travel}
      float ddBed = (1.0 - smoothstep(0.325, 0.34, abs(ddAcross))) * step(ddLocal.y, 0.028);
      float ddRib = smoothstep(0.25, 0.4, abs(fract((ddAlong + uTime * ddAttr) * 9.0) - 0.5));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.007, 0.008, 0.011), vec3(0.05, 0.055, 0.068), ddRib), ddBed);`,
    roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.72, ddBed);',
    metalnessmap_fragment: 'metalnessFactor *= 1.0 - ddBed;',
  });
}

// ------------------------------------------------------------------- liquids

export type Liquid = 'waste' | 'oil' | 'water';

/** Neighbour offsets, in mask-bit order: N E S W, then NE SE SW NW. */
const AROUND = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

/**
 * Which of a square's eight neighbours hold the same liquid, one bit each, so
 * pools run together instead of sitting as one blob per square.
 */
export function liquidMask(board: BoardDef, x: number, y: number, same: (t: TileDef) => boolean): number {
  return AROUND.reduce((mask, [dx, dy], bit) => {
    const t = board.tiles[y + dy]?.[x + dx];
    return t && same(t) ? mask | (1 << bit) : mask;
  }, 0);
}

/** Signed distance to the pool's edge, negative inside. */
const POOL = `
  float ddBit(float bit) { return mod(floor((ddAttr + 0.5) / bit), 2.0); }
  float ddArmTo(vec2 p, vec2 dir) {
    float along = dot(p, dir);
    return max(abs(dot(p, vec2(-dir.y, dir.x))) - 0.37, -along);
  }
  float ddMeld(float a, float b) {
    float h = clamp(0.5 + 0.5 * (b - a) / 0.12, 0.0, 1.0);
    return mix(b, a, h) - 0.12 * h * (1.0 - h);
  }
  float ddPool() {
    vec2 p = ddLocal.xz;
    float n = ddBit(1.0), e = ddBit(2.0), s = ddBit(4.0), w = ddBit(8.0);
    float d = length(p) - 0.4;
    if (n > 0.5) d = ddMeld(d, ddArmTo(p, vec2(0, -1)));
    if (e > 0.5) d = ddMeld(d, ddArmTo(p, vec2(1, 0)));
    if (s > 0.5) d = ddMeld(d, ddArmTo(p, vec2(0, 1)));
    if (w > 0.5) d = ddMeld(d, ddArmTo(p, vec2(-1, 0)));
    if (n * e * ddBit(16.0) > 0.5 && p.x > 0.0 && p.y < 0.0) d = min(d, -0.2);
    if (e * s * ddBit(32.0) > 0.5 && p.x > 0.0 && p.y > 0.0) d = min(d, -0.2);
    if (s * w * ddBit(64.0) > 0.5 && p.x < 0.0 && p.y > 0.0) d = min(d, -0.2);
    if (w * n * ddBit(128.0) > 0.5 && p.x < 0.0 && p.y < 0.0) d = min(d, -0.2);
    return d + (ddNoise(ddWorld * 5.0) - 0.5) * 0.13;
  }`;

const LOOK: Record<Liquid, { shape: string; color: string; glow: string; roughness: number; /** How strongly it mirrors the hall and how high its ripples stand; 1 when left out. */ calm?: number }> = {
  // Acid: dark and thick, bright veins, a hot rim, bubbles that swell and pop.
  waste: {
    shape: 'float ddD = ddPool(); if (ddD > 0.0) discard;',
    color: 'mix(vec3(0.006, 0.03, 0.006), vec3(0.05, 0.19, 0.016), ddFlow) * mix(1.0, 0.55, smoothstep(-0.05, -0.32, ddD))',
    glow: `vec3(0.24, 0.85, 0.05) * (0.11 * smoothstep(0.55, 0.9, ddFlow)
      + 0.3 * smoothstep(-0.05, -0.012, ddD) + 0.38 * ddBubbles())`,
    roughness: 0.13,
    calm: 0.7,
  },
  // Oil: near black, with a thin rainbow where the light slides over it.
  oil: {
    shape: 'float ddD = ddPool(); if (ddD > 0.0) discard;',
    color: 'vec3(0.006, 0.006, 0.009)',
    glow: `(0.5 + 0.5 * cos(6.283 * (ddFlow * 2.2 + vec3(0.0, 0.33, 0.67)))) * 0.085
      * smoothstep(0.35, 0.7, ddFlow) * smoothstep(0.0, -0.1, ddD)`,
    roughness: 0.07,
  },
  // Water fills its square edge to edge.
  water: {
    shape: 'float ddD = -1.0;',
    color: 'mix(vec3(0.006, 0.035, 0.1), vec3(0.018, 0.12, 0.26), ddFlow)',
    glow: 'vec3(0.25, 0.65, 0.95) * 0.2 * pow(1.0 - abs(ddFlow * 2.0 - 1.0), 7.0)',
    roughness: 0.1,
  },
};

export function liquidMaterial(kind: Liquid, time: Clock): THREE.Material {
  const look = LOOK[kind];
  const calm = (look.calm ?? 1).toFixed(2);
  const base = new THREE.MeshStandardMaterial({ roughness: look.roughness, metalness: 0 });
  const material = spliced(
    base,
    `dd-liquid-${kind}`,
    { uTime: time },
    ATTR,
    `${POOL}
    float ddRipple(vec2 p) {
      return ddNoise(p * 2.6 + uTime * 0.16 + 1.6 * ddNoise(p * 1.7 - uTime * 0.1));
    }
    float ddBubbles() {
      vec2 cell = floor(ddWorld * 5.0);
      float seed = ddHash(cell);
      float age = fract(uTime * 0.28 + seed * 7.0);
      vec2 at = fract(ddWorld * 5.0) - 0.5 - (vec2(ddHash(cell + 3.0), ddHash(cell + 9.0)) - 0.5) * 0.4;
      float ring = 1.0 - smoothstep(0.03, 0.09, abs(length(at) - age * 0.26));
      return ring * step(0.62, seed) * (1.0 - age);
    }`,
    {
      color_fragment: `
        ${look.shape}
        float ddFlow = ddRipple(ddWorld);
        diffuseColor.rgb = ${look.color};`,
      normal_fragment_maps: `
        vec2 ddSlope = vec2(ddRipple(ddWorld + vec2(0.05, 0.0)), ddRipple(ddWorld + vec2(0.0, 0.05))) - ddFlow;
        normal = normalize(normal - (viewMatrix * vec4(ddSlope.x, 0.0, ddSlope.y, 0.0)).xyz * 1.6 * ${calm});`,
      lights_fragment_maps: `radiance *= ${calm};`,
      emissivemap_fragment: `totalEmissiveRadiance += ${look.glow};`,
    },
  );
  base.dispose();
  return material;
}

/** One square of liquid, lying flat. */
export function liquidGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
}

// ---------------------------------------------------------------------- pits

/** How far a pit drops. Well above the hall's own furnace (./arena). */
const PIT_DEPTH = 1;

const isPit = (t: TileDef | undefined): t is TileDef & { kind: 'pit' } => t?.kind === 'pit';

/**
 * The four sides of a pit square that have an edge to fall over. Pits side by
 * side are one hole (12/15 playtest), but a drain keeps its own rim.
 */
export function pitEdges(board: BoardDef, { x, y }: Position): { dx: number; dy: number }[] {
  const here = board.tiles[y][x];
  return AROUND.slice(0, 4)
    .filter(([dx, dy]) => {
      const next = board.tiles[y + dy]?.[x + dx];
      return !(isPit(here) && isPit(next) && here.style !== 'drain' && next.style !== 'drain');
    })
    .map(([dx, dy]) => ({ dx, dy }));
}

/**
 * The lining, top to bottom: depth (0-1) and colour. A black lip, so it reads as
 * a hole, then embers, shallow enough that every pit shows them from the play camera.
 */
const LINING: [number, THREE.Color][] = [
  [0, new THREE.Color(0x10131c)],
  [0.3, new THREE.Color(0x05060a)],
  [0.5, new THREE.Color(0x2a0c06)],
  [0.75, new THREE.Color(0x8a2606)],
  [1, new THREE.Color(0xe0560e)],
];
const STRIPES = [new THREE.Color(0xf2b632), new THREE.Color(0x14161d)];

/**
 * Every pit on the board as three merged pieces: walls that redden on the way
 * down (unlit), the furnace floor, and a hazard-striped kerb along each edge
 * you can fall over (lit). Null when the board has no pits.
 */
export function pitGeometry(
  board: BoardDef,
): { walls: THREE.BufferGeometry; floor: THREE.BufferGeometry; kerbs: THREE.BufferGeometry } | null {
  const pos: number[] = [];
  const col: number[] = [];
  const floors: THREE.BufferGeometry[] = [];
  const kerbs: THREE.BufferGeometry[] = [];
  const kerb = (x: number, z: number, w: number, d: number, c: THREE.Color) => {
    const g = new THREE.BoxGeometry(w, 0.07, d).translate(x, 0.02, z);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => c.toArray()).flat(), 3));
    kerbs.push(g);
  };
  board.tiles.forEach((row, y) =>
    row.forEach((t, x) => {
      if (!isPit(t)) return;
      const cx = x + 0.5;
      const cz = y + 0.5;
      floors.push(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(cx, -PIT_DEPTH, cz));
      for (const { dx, dy } of pitEdges(board, { x, y })) {
        // Just inside the neighbouring slab, so the two faces can't fight.
        const ex = cx + dx * 0.49;
        const ez = cz + dy * 0.49;
        // A touch over-long, so two sides meeting at a corner leave no slit.
        const a = [ex - dy * 0.51, ez + dx * 0.51];
        const b = [ex + dy * 0.51, ez - dx * 0.51];
        LINING.slice(1).forEach(([low, lowC], i) => {
          const [high, highC] = LINING[i];
          for (const [[px, pz], depth, c] of [
            [a, high, highC], [a, low, lowC], [b, low, lowC],
            [a, high, highC], [b, low, lowC], [b, high, highC],
          ] as const) {
            pos.push(px, -PIT_DEPTH * depth, pz);
            col.push(c.r, c.g, c.b);
          }
        });
        for (let i = 0; i < 6; i++) {
          const along = (i + 0.5) / 6 - 0.5;
          const x0 = cx + dx * 0.455 + dy * along;
          const z0 = cz + dy * 0.455 + dx * along;
          kerb(x0, z0, dx ? 0.09 : 1 / 6, dx ? 1 / 6 : 0.09, STRIPES[i % 2]);
        }
      }
    }),
  );
  if (!floors.length) return null;
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const merge = (parts: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged;
  };
  return { walls, floor: merge(floors), kerbs: merge(kerbs) };
}
