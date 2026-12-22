// The derby hall the board stands in (#8435).
//
// Two glow-ups polished the pieces and left the board a slab floating in an
// empty blue void, which is what a player sees first. This is the place: a
// raised deck over a furnace drop, a hazard-striped apron round it, stands of
// robot spectators, light towers, a big screen, and a shop floor beyond.
//
// It is scenery, so it obeys three rules:
//   - It never hides the board. Everything tall stands back far enough that the
//     flattest camera still sees over it; `arenaPlan` is pure and tested for it.
//   - It is a handful of draw calls whatever the board size: static pieces merge
//     by material, the crowd is instanced, the floor's light pools and contact
//     shadows are painted into one canvas instead of being lit.
//   - It says one true thing about the rules: the rim is a drop, not a wall
//     (Todd, 12/21: "Are the edges of the board walls or are they pits?").

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from './quality';
import { furnaceMaterial } from './surfaces';

// ------------------------------------------------------------------- the plan

/** Gap between the deck's rim and the apron: the drop. */
export const MOAT = 1.5;
/** Width of the walkway round the drop. */
export const APRON = 1.25;
/** Height of the apron and the shop floor; the deck top is 0. */
export const APRON_Y = -0.62;
export const FLOOR_Y = -1.25;
/** Bottom of the drop. */
const MOAT_Y = -3.4;
/** The deck's rim is this much wider than the tiles (boardMesh's rim). */
const RIM = 0.16;

const ROWS = 4;
const ROW_DEPTH = 0.95;
const ROW_RISE = 0.42;

export interface ArenaBox {
  /** Centre and half-size on the ground, and the height of its top. */
  x: number;
  z: number;
  hw: number;
  hd: number;
  top: number;
}

export interface ArenaPlan {
  /** Half-size of the apron's outer edge, from the board's centre. */
  apron: { hw: number; hd: number };
  stands: (ArenaBox & { side: -1 | 1 })[];
  towers: ArenaBox[];
  screen: ArenaBox;
  props: (ArenaBox & { kind: 'crate' | 'barrel' | 'fan' | 'pipe' })[];
}

/** Small deterministic stream, so a board always gets the same hall. */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function overlaps(a: ArenaBox, b: ArenaBox, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) < a.hw + b.hw + gap && Math.abs(a.z - b.z) < a.hd + b.hd + gap
  );
}

/** Where everything stands round a `w` x `h` board, centred on the origin. */
export function arenaPlan(w: number, h: number): ArenaPlan {
  const hw = w / 2 + RIM + MOAT + APRON;
  const hd = h / 2 + RIM + MOAT + APRON;
  const standDepth = (ROWS * ROW_DEPTH) / 2;
  const standX = hw + 0.9 + standDepth;
  const standTop = FLOOR_Y + ROWS * ROW_RISE + 0.7;
  const stands = ([-1, 1] as const).map((side) => ({
    side,
    x: side * standX,
    z: -h * 0.04,
    hw: standDepth,
    hd: Math.max(3, h / 2 - 0.4),
    top: standTop,
  }));
  const towers = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => ({
      x: sx * (hw + 1.2),
      // The tall pair stand well back, so no camera angle puts one over the deck.
      z: sz < 0 ? -(hd + 4.4) : hd + 0.7,
      hw: 0.5,
      hd: 0.5,
      top: sz < 0 ? 2.1 : 1.1,
    })),
  );
  const screen: ArenaBox = {
    x: 0,
    z: -(hd + 3.1),
    hw: Math.min(4.6, w * 0.42),
    hd: 1,
    top: 1.5,
  };

  const taken: ArenaBox[] = [{ x: 0, z: 0, hw, hd, top: 0 }, ...stands, ...towers, screen];
  const props: ArenaPlan['props'] = [];
  const rand = stream(w * 73 + h * 179);
  const reachX = hw + 13;
  const reachZ = hd + 7;
  for (let i = 0; i < 260 && props.length < 64; i++) {
    const roll = rand();
    const kind = roll < 0.5 ? 'crate' : roll < 0.74 ? 'barrel' : roll < 0.86 ? 'fan' : 'pipe';
    const size = kind === 'fan' ? 0.95 : kind === 'pipe' ? 0.22 : 0.26 + rand() * 0.3;
    const box: ArenaPlan['props'][number] = {
      kind,
      x: (rand() * 2 - 1) * reachX,
      z: (rand() * 2 - 1) * reachZ,
      hw: size,
      hd: kind === 'pipe' ? 1.6 + rand() * 1.6 : size,
      top: FLOOR_Y + (kind === 'fan' ? 0.08 : kind === 'pipe' ? 0.4 : size * (1.5 + rand())),
    };
    if (taken.some((t) => overlaps(t, box, 0.35))) continue;
    taken.push(box);
    props.push(box);
  }
  return { apron: { hw, hd }, stands, towers, screen, props };
}

/** The big screen leans back so the tilted camera reads it. Relative to the board's centre. */
const screenLean = (screen: ArenaBox) => new THREE.Matrix4().makeRotationX(-0.75).setPosition(screen.x, 0.2, screen.z);

/** The four corners of the big screen, frame included, in board coordinates. */
export function screenCorners(w: number, h: number): THREE.Vector3[] {
  const { screen } = arenaPlan(w, h);
  const lean = screenLean(screen);
  const [x, y] = [screen.hw + 0.15, screen.hw * 0.25 + 0.15];
  return [[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) =>
    new THREE.Vector3(a, b, 0).applyMatrix4(lean).add(new THREE.Vector3(w / 2, 0, h / 2)));
}

// ----------------------------------------------------------------- the pieces

const COL = {
  steel: 0x3a4458,
  steelDark: 0x1d2433,
  steelLight: 0x64708a,
  seat: 0x28324a,
  yellow: 0xf2b632,
  black: 0x15171f,
  teal: 0x1f6f86,
  rust: 0x8a4a2c,
  crate: [0x7a5a36, 0x56606f, 0x2f6272, 0x8c4a34],
  barrel: [0xb8862c, 0x2d6f9a, 0x9a3b34],
} as const;

/** Lamp colours are above 1 so the bloom pass (./post) picks them out. */
const LAMP = {
  cyan: new THREE.Color(0x4fd8ff).multiplyScalar(1.75),
  warm: new THREE.Color(0xffd9a0).multiplyScalar(3.6),
  red: new THREE.Color(0xff4a3a).multiplyScalar(3.4),
  amber: new THREE.Color(0xffa02e).multiplyScalar(1.7),
};

/** The hall is lit less than the deck: the board is the brightest thing in it. */
const HALL_DIM = 0xaab2c4;

const CROWD_DUSK = 0x4a5878;
const CROWD = [0xe4574f, 0xf0bf4c, 0x4fb596, 0x9a78e8, 0xd9dee8, 0x4d93f0, 0xf08c4a, 0x56c8d8];

/** Spectators against the light: dark bodies with a cool edge, and a warm one from the stands' step lights. */
function crowdMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float ddEdge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);
      totalEmissiveRadiance += (diffuseColor.rgb * 1.6 + mix(vec3(0.12, 0.07, 0.03), vec3(0.05, 0.16, 0.24), saturate(normal.y * 0.5 + 0.5))) * ddEdge;`,
    );
  };
  return m;
}

/** The kerbs' light, lying on the walkway beside them and, over the drop, on the first two tiles of the deck. */
function spillGeometry(w: number, h: number): THREE.BufferGeometry {
  const position: number[] = [];
  const glow: number[] = [];
  /** A frame `reach` wide, brightest at its outer edge. */
  const ring = (x: number, z: number, reach: number, y: number, power: number) => {
    const outer = [[-x, -z], [x, -z], [x, z], [-x, z]];
    const inner = outer.map(([px, pz]) => [px - Math.sign(px) * reach, pz - Math.sign(pz) * reach]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      for (const [[px, pz], k] of [[outer[i], power], [inner[i], 0], [outer[j], power], [outer[j], power], [inner[i], 0], [inner[j], 0]] as [number[], number][]) {
        position.push(px, y, pz);
        glow.push(k);
      }
    }
  };
  ring(w / 2 + RIM, h / 2 + RIM, 1.9, 0.012, 1);
  ring(w / 2 + RIM + MOAT + APRON - 0.1, h / 2 + RIM + MOAT + APRON - 0.1, APRON - 0.1, APRON_Y + 0.04, 1.2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  return g;
}

/** Collects coloured geometry and bakes it into one mesh. */
class Bag {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4): void {
    const geom = g.index ? g.toNonIndexed() : g;
    if (geom !== g) g.dispose();
    if (m) geom.applyMatrix4(m);
    geom.deleteAttribute('uv');
    const c = new THREE.Color(color);
    const n = geom.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(geom);
  }

  /** A box by centre and full size. */
  box(
    x: number, y: number, z: number,
    w: number, h: number, d: number,
    color: THREE.ColorRepresentation,
    yaw = 0,
  ): void {
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    this.add(new THREE.BoxGeometry(w, h, d), color, m);
  }

  build(material: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    return merged ? new THREE.Mesh(merged, material) : null;
  }
}

/**
 * The shop floor, painted: slabs, worn lane markings, pools of light under the
 * towers and a soft contact shadow round everything that stands on it. Fades to
 * the hall's darkness at the edges, so there is no visible end to it.
 */
function paintFloor(plan: ArenaPlan, sizeX: number, sizeZ: number, px: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const scale = px / Math.max(sizeX, sizeZ);
  canvas.width = Math.round(sizeX * scale);
  canvas.height = Math.round(sizeZ * scale);
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (!ctx) return texture;
  const rand = stream(977);
  const X = (x: number) => (x + sizeX / 2) * scale;
  const Z = (z: number) => (z + sizeZ / 2) * scale;

  ctx.fillStyle = '#232a3a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Cast slabs, each a slightly different grey, with dark joints.
  const slab = 2.5;
  for (let z = -sizeZ / 2; z < sizeZ / 2; z += slab) {
    for (let x = -sizeX / 2; x < sizeX / 2; x += slab) {
      const l = 15 + rand() * 7;
      ctx.fillStyle = `hsl(${218 + rand() * 14} 22% ${l}%)`;
      ctx.fillRect(X(x) + 1, Z(z) + 1, slab * scale - 2, slab * scale - 2);
    }
  }
  // Oil stains and scuffs.
  for (let i = 0; i < 90; i++) {
    const r = (0.3 + rand() * 1.3) * scale;
    const x = rand() * canvas.width;
    const z = rand() * canvas.height;
    const g = ctx.createRadialGradient(x, z, 0, x, z, r);
    g.addColorStop(0, `rgba(6,8,14,${0.15 + rand() * 0.3})`);
    g.addColorStop(1, 'rgba(6,8,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, z - r, r * 2, r * 2);
  }
  // A worn yellow lane round the apron.
  const lane = 0.55;
  ctx.strokeStyle = 'rgba(214,164,52,0.55)';
  ctx.lineWidth = 0.09 * scale;
  ctx.setLineDash([1.1 * scale, 0.35 * scale]);
  ctx.strokeRect(
    X(-plan.apron.hw - lane), Z(-plan.apron.hd - lane),
    (plan.apron.hw + lane) * 2 * scale, (plan.apron.hd + lane) * 2 * scale,
  );
  ctx.setLineDash([]);
  // The kerb's neon on the floor beside it.
  ctx.globalCompositeOperation = 'lighter';
  for (const [wide, light] of [[5, 0.05], [3, 0.07], [1.6, 0.1]]) {
    ctx.strokeStyle = `rgba(60,170,220,${light})`;
    ctx.lineWidth = wide * scale;
    ctx.strokeRect(X(-plan.apron.hw), Z(-plan.apron.hd), plan.apron.hw * 2 * scale, plan.apron.hd * 2 * scale);
  }
  ctx.globalCompositeOperation = 'source-over';
  // Pools of light from the towers, cool at the back and warm at the front.
  ctx.globalCompositeOperation = 'lighter';
  for (const t of plan.towers) {
    const r = 5.5 * scale;
    const g = ctx.createRadialGradient(X(t.x), Z(t.z), 0, X(t.x), Z(t.z), r);
    g.addColorStop(0, t.z < 0 ? 'rgba(80,140,200,0.6)' : 'rgba(190,130,70,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(X(t.x) - r, Z(t.z) - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  // Contact shadows.
  ctx.shadowColor = 'rgba(2,3,8,0.95)';
  ctx.fillStyle = 'rgba(4,6,12,0.9)';
  ctx.shadowBlur = 0.7 * scale;
  for (const b of [...plan.stands, ...plan.towers, plan.screen, ...plan.props]) {
    ctx.fillRect(X(b.x - b.hw), Z(b.z - b.hd), b.hw * 2 * scale, b.hd * 2 * scale);
  }
  ctx.shadowBlur = 1.2 * scale;
  ctx.fillRect(
    X(-plan.apron.hw), Z(-plan.apron.hd),
    plan.apron.hw * 2 * scale, plan.apron.hd * 2 * scale,
  );
  ctx.shadowBlur = 0;
  // Into the dark.
  const fade = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) * 0.3,
    canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.56,
  );
  fade.addColorStop(0, 'rgba(8,10,18,0)');
  fade.addColorStop(1, 'rgba(8,10,18,1)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return texture;
}

/** A vertical gradient wall lit from below by the furnace. */
function moatWalls(bw: number, bd: number, plan: ArenaPlan): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const lo = new THREE.Color(0x5c2208);
  const hi = new THREE.Color(0x0b0e16);
  const quad = (x0: number, z0: number, x1: number, z1: number, yTop: number) => {
    const v = [
      [x0, yTop, z0, hi], [x0, MOAT_Y, z0, lo], [x1, MOAT_Y, z1, lo],
      [x0, yTop, z0, hi], [x1, MOAT_Y, z1, lo], [x1, yTop, z1, hi],
    ] as const;
    for (const [x, y, z, c] of v) {
      pos.push(x, y, z);
      col.push(c.r, c.g, c.b);
    }
  };
  const ring = (hx: number, hz: number, top: number, inward: boolean) => {
    const p = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
    for (let i = 0; i < 4; i++) {
      const a = p[i];
      const b = p[(i + 1) % 4];
      if (inward) quad(a[0], a[1], b[0], b[1], top);
      else quad(b[0], b[1], a[0], a[1], top);
    }
  };
  ring(bw - 0.18, bd - 0.18, -0.55, false);
  ring(plan.apron.hw - APRON, plan.apron.hd - APRON, APRON_Y, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export interface Arena {
  group: THREE.Group;
  /** Build the hall for a board of this size (a no-op when it already fits). */
  fit(width: number, height: number): void;
  /** What the big screen reads. */
  setScreen(line: string): void;
  /** The stands jump: a claimed flag is worth 1, a wreck 0.7, a win 3. */
  cheer(energy: number): void;
  /** Advance the crowd; true while anyone is still jumping. */
  step(dt: number): boolean;
  /** Ambient movement (furnace, fans). Only called when the loop is awake. */
  tick(elapsed: number): void;
  dispose(): void;
}

export function createArena(quality: Quality): Arena {
  const group = new THREE.Group();
  const time = { value: 0 };
  const mats: THREE.Material[] = [];
  const keep = <M extends THREE.Material>(m: M): M => {
    mats.push(m);
    return m;
  };
  const metal = keep(
    new THREE.MeshStandardMaterial({ vertexColors: true, color: HALL_DIM, roughness: 0.55, metalness: 0.45 }),
  );
  const glow = keep(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const wall = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const furnace = keep(furnaceMaterial(time));
  const crowdMat = keep(crowdMaterial());
  const eyeMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xaef2ff).multiplyScalar(0.55) }));
  const floorMat = keep(new THREE.MeshStandardMaterial({ color: HALL_DIM, roughness: 0.62, metalness: 0.15 }));
  const beamMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `
        varying float vT; varying vec3 vC; varying vec3 vN; varying vec3 vV;
        void main() {
          vT = uv.y; vC = instanceColor;
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        varying float vT; varying vec3 vC; varying vec3 vN; varying vec3 vV;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 3.0);
          gl_FragColor = vec4(vC * edge * vT * vT * 0.2, 1.0);
        }`,
    }),
  );

  const spillMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aGlow; varying float vGlow; void main() { vGlow = aGlow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vGlow; void main() { gl_FragColor = vec4(vec3(0.03, 0.115, 0.16) * vGlow * vGlow * vGlow, 1.0); }',
    }),
  );

  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 1024;
  screenCanvas.height = 256;
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = keep(
    new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.5, 1.5, 1.5) }),
  );
  let screenLine = '';
  function drawScreen(line: string): void {
    const ctx = screenCanvas.getContext('2d');
    if (!ctx) return;
    const { width: w, height: h } = screenCanvas;
    ctx.fillStyle = '#050a14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#5fe0ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let px = 170;
    do {
      ctx.font = `800 ${px}px 'Segoe UI', system-ui, sans-serif`;
      px -= 8;
    } while (px > 40 && ctx.measureText(line).width > w - 60);
    ctx.fillText(line, w / 2, h * 0.53);
    // LED rows.
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    screenTex.needsUpdate = true;
  }

  let built: { key: string; geometries: THREE.BufferGeometry[]; meshes: THREE.Object3D[] } | null = null;
  let floorTex: THREE.CanvasTexture | null = null;
  let crowd: THREE.InstancedMesh | null = null;
  let eyes: THREE.InstancedMesh | null = null;
  let fans: THREE.InstancedMesh | null = null;
  let seats: { p: THREE.Vector3; yaw: number; phase: number; size: number }[] = [];
  let fanAt: THREE.Vector3[] = [];
  let energy = 0;
  let cheerT = 0;

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  function clear(): void {
    if (!built) return;
    for (const m of built.meshes) {
      group.remove(m);
      if (m instanceof THREE.InstancedMesh) m.dispose();
    }
    for (const g of built.geometries) g.dispose();
    floorTex?.dispose();
    floorTex = null;
    crowd = eyes = fans = null;
    built = null;
  }

  function poseCrowd(): void {
    if (!crowd || !eyes) return;
    seats.forEach((seat, i) => {
      const hop = energy > 0 ? Math.abs(Math.sin(cheerT * 9 + seat.phase)) * 0.42 * Math.min(1, energy) : 0;
      q.setFromAxisAngle(up, seat.yaw);
      m4.compose(v.copy(seat.p).setY(seat.p.y + hop), q, s.setScalar(seat.size));
      crowd!.setMatrixAt(i, m4);
      eyes!.setMatrixAt(i, m4);
    });
    crowd.instanceMatrix.needsUpdate = true;
    eyes.instanceMatrix.needsUpdate = true;
  }

  function poseFans(elapsed: number): void {
    if (!fans) return;
    fanAt.forEach((p, i) => {
      q.setFromAxisAngle(up, elapsed * 1.6 + i);
      fans!.setMatrixAt(i, m4.compose(p, q, s.setScalar(1)));
    });
    fans.instanceMatrix.needsUpdate = true;
  }

  function build(w: number, h: number): void {
    const plan = arenaPlan(w, h);
    const { apron, stands, towers, screen, props } = plan;
    const bw = w / 2 + RIM;
    const bd = h / 2 + RIM;
    const solid = new Bag();
    const lit = new Bag();
    const geometries: THREE.BufferGeometry[] = [];
    const meshes: THREE.Object3D[] = [];
    const put = (mesh: THREE.Mesh | null, opts: { cast?: boolean; receive?: boolean } = {}) => {
      if (!mesh) return;
      mesh.castShadow = !!opts.cast;
      mesh.receiveShadow = !!opts.receive;
      mesh.frustumCulled = false;
      geometries.push(mesh.geometry);
      meshes.push(mesh);
      group.add(mesh);
    };

    // The drop.
    const drop = [
      new THREE.Mesh(moatWalls(bw, bd, plan), wall),
      new THREE.Mesh(
        new THREE.PlaneGeometry(apron.hw * 2, apron.hd * 2).rotateX(-Math.PI / 2).translate(0, MOAT_Y, 0),
        furnace,
      ),
    ];
    for (const mesh of drop) put(mesh);
    // Piers holding the deck up, seen down the drop.
    for (const [len, half, alongX] of [[w, bd, true], [h, bw, false]] as const) {
      const n = Math.max(2, Math.round(len / 3));
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n - 0.5) * len;
        for (const side of [-1, 1]) {
          const x = alongX ? a : side * (half - 0.05);
          const z = alongX ? side * (half - 0.05) : a;
          solid.box(x, -1.9, z, 0.34, 2.8, 0.34, COL.steelDark);
        }
      }
    }

    // The apron: plates, a hazard lip on the drop, a kerb light outside.
    const strip = (len: number, half: number, alongX: boolean) => {
      for (const side of [-1, 1]) {
        const at = side * (half - APRON / 2);
        const place = (o: number, y: number, along: number, a: number, b: number, c: THREE.ColorRepresentation, bag = solid, tall = 0.06) =>
          alongX ? bag.box(along, y, at + o, a, tall, b, c) : bag.box(at + o, y, along, b, tall, a, c);
        const plates = Math.max(3, Math.round(len / 1.7));
        for (let i = 0; i < plates; i++) {
          const a = ((i + 0.5) / plates - 0.5) * len;
          place(0, APRON_Y - 0.03, a, len / plates - 0.05, APRON, i % 2 ? COL.steel : 0x333c50);
        }
        const dashes = Math.round(len / 0.55);
        for (let i = 0; i < dashes; i++) {
          const a = ((i + 0.5) / dashes - 0.5) * len;
          place(-side * (APRON / 2 - 0.13), APRON_Y + 0.015, a, len / dashes, 0.26, i % 2 ? COL.black : COL.yellow);
        }
        place(side * (APRON / 2 - 0.05), APRON_Y + 0.05, 0, len, 0.06, LAMP.cyan, lit);
        // Under the walkway, down to the shop floor.
        place(side * (APRON / 2 - 0.02), (APRON_Y + FLOOR_Y) / 2, 0, len, 0.05, COL.steelDark, solid, APRON_Y - FLOOR_Y);
      }
    };
    strip(apron.hw * 2, apron.hd, true);
    strip(apron.hd * 2 - APRON * 2, apron.hw, false);

    put(new THREE.Mesh(spillGeometry(w, h), spillMat));

    // Stands.
    const seatGap = 0.62;
    seats = [];
    const rand = stream(w * 31 + h * 7);
    const colors: number[] = [];
    for (const st of stands) {
      for (let r = 0; r < ROWS; r++) {
        const x = st.x + st.side * ((r + 0.5) * ROW_DEPTH - st.hw);
        const top = FLOOR_Y + 0.35 + r * ROW_RISE;
        solid.box(x, (top + FLOOR_Y) / 2, st.z, ROW_DEPTH, top - FLOOR_Y, st.hd * 2, r % 2 ? COL.seat : COL.steelDark);
        lit.box(x - st.side * (ROW_DEPTH / 2 - 0.02), top - 0.02, st.z, 0.05, 0.05, st.hd * 2, r === 0 ? LAMP.amber : new THREE.Color(0x2b5f86));
        const n = Math.floor((st.hd * 2) / seatGap);
        for (let i = 0; i < n; i++) {
          if (rand() < 0.16) continue;
          seats.push({
            p: new THREE.Vector3(x + st.side * 0.1, top, st.z - st.hd + (i + 0.5) * ((st.hd * 2) / n)),
            // Everyone looks at the board, give or take.
            yaw: (st.side < 0 ? -Math.PI / 2 : Math.PI / 2) + (rand() - 0.5) * 0.7,
            phase: rand() * Math.PI * 2,
            size: 0.85 + rand() * 0.35,
          });
          colors.push(CROWD[Math.floor(rand() * CROWD.length)]);
        }
      }
      solid.box(st.x + st.side * (st.hw + 0.06), (st.top + FLOOR_Y) / 2, st.z, 0.12, st.top - FLOOR_Y, st.hd * 2, COL.steel);
    }

    // Light towers: a post, a lamp head leaning at the board, and its beam.
    const beamGeom = new THREE.CylinderGeometry(0.28, 2.1, 1, 20, 1, true).translate(0, -0.5, 0);
    geometries.push(beamGeom);
    const beams = new THREE.InstancedMesh(beamGeom, beamMat, towers.length);
    beams.frustumCulled = false;
    towers.forEach((t, i) => {
      const tall = t.top - FLOOR_Y;
      solid.box(t.x, FLOOR_Y + 0.12, t.z, 1, 0.24, 1, COL.steelDark);
      for (const dx of [-0.16, 0.16]) solid.box(t.x + dx, FLOOR_Y + tall / 2, t.z, 0.09, tall, 0.09, COL.steelLight);
      for (let y = 0.5; y < tall; y += 0.55) solid.box(t.x, FLOOR_Y + y, t.z, 0.4, 0.05, 0.06, COL.steel);
      const from = new THREE.Vector3(t.x, t.top, t.z);
      const to = new THREE.Vector3(t.x * 0.42, 0, t.z * 0.42);
      const dir = to.clone().sub(from);
      const len = dir.length();
      q.setFromUnitVectors(up, dir.clone().normalize().negate());
      const head = new THREE.Matrix4().compose(from, q, s.setScalar(1));
      solid.add(new THREE.BoxGeometry(0.95, 0.3, 0.6), COL.steelDark, head);
      for (const lx of [-0.27, 0.27]) {
        lit.add(new THREE.BoxGeometry(0.36, 0.04, 0.42).translate(lx, -0.17, 0), LAMP.warm, head);
      }
      beams.setMatrixAt(i, m4.compose(from, q, s.set(1, len, 1)));
      beams.setColorAt(i, new THREE.Color(t.z < 0 ? 0x8fc4ff : 0xffd9a8));
    });
    if (quality === 'high') {
      beams.renderOrder = 5;
      meshes.push(beams);
      group.add(beams);
    } else beams.dispose();

    // The big screen.
    const lean = screenLean(screen);
    solid.add(new THREE.BoxGeometry(screen.hw * 2 + 0.3, screen.hw * 0.5 + 0.3, 0.2).translate(0, 0, -0.12), COL.steelDark, lean);
    for (const sx of [-1, 1]) solid.box(sx * screen.hw * 0.7, -0.6, screen.z - 0.35, 0.18, 1.5, 0.18, COL.steelLight);
    put(new THREE.Mesh(new THREE.PlaneGeometry(screen.hw * 2, screen.hw * 0.5).applyMatrix4(lean), screenMat));

    // Shop floor clutter.
    fanAt = [];
    for (const p of props) {
      const mid = (p.top + FLOOR_Y) / 2;
      const tall = p.top - FLOOR_Y;
      if (p.kind === 'crate') {
        const c = COL.crate[Math.floor(rand() * COL.crate.length)];
        const yaw = (rand() - 0.5) * 0.5;
        solid.box(p.x, mid, p.z, p.hw * 1.7, tall, p.hd * 1.7, c, yaw);
        solid.box(p.x, p.top, p.z, p.hw * 1.8, 0.05, p.hd * 0.35, COL.steelDark, yaw);
      } else if (p.kind === 'barrel') {
        const c = COL.barrel[Math.floor(rand() * COL.barrel.length)];
        const at = new THREE.Matrix4().setPosition(p.x, mid, p.z);
        solid.add(new THREE.CylinderGeometry(p.hw * 0.8, p.hw * 0.8, tall, 14), c, at);
        solid.add(new THREE.CylinderGeometry(p.hw * 0.84, p.hw * 0.84, tall * 0.1, 14), COL.steelLight, at);
      } else if (p.kind === 'pipe') {
        const at = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(p.x, mid, p.z);
        solid.add(new THREE.CylinderGeometry(p.hw, p.hw, p.hd * 2, 12), COL.teal, at);
        for (const e of [-0.8, 0, 0.8]) {
          solid.add(
            new THREE.CylinderGeometry(p.hw * 1.25, p.hw * 1.25, 0.12, 12), COL.steelLight,
            new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(p.x, mid, p.z + e * p.hd),
          );
        }
      } else {
        // An extractor fan let into the floor, lit from underneath.
        const at = new THREE.Matrix4().setPosition(p.x, FLOOR_Y + 0.03, p.z);
        solid.add(new THREE.TorusGeometry(p.hw * 0.86, 0.09, 6, 28).rotateX(Math.PI / 2), COL.steelLight, at);
        lit.add(new THREE.CircleGeometry(p.hw * 0.82, 28).rotateX(-Math.PI / 2), new THREE.Color(0x1d5f78), at);
        fanAt.push(new THREE.Vector3(p.x, FLOOR_Y + 0.07, p.z));
      }
    }
    if (fanAt.length) {
      const blade = new THREE.BoxGeometry(1.5, 0.03, 0.26);
      const blades = mergeGeometries([0, 1, 2].map((i) => blade.clone().rotateY((i * Math.PI) / 3)), false);
      blade.dispose();
      if (blades) {
        geometries.push(blades);
        fans = new THREE.InstancedMesh(blades, crowdMat, fanAt.length);
        const dark = new THREE.Color(0x141a26);
        fanAt.forEach((_, i) => fans!.setColorAt(i, dark));
        fans.frustumCulled = false;
        meshes.push(fans);
        group.add(fans);
        poseFans(0);
      }
    }

    put(solid.build(metal), { receive: true });
    put(lit.build(glow));

    // The crowd: a body with a head, and a visor that glows.
    const body = mergeGeometries(
      [
        new THREE.CylinderGeometry(0.13, 0.17, 0.26, 10).translate(0, 0.13, 0),
        new THREE.SphereGeometry(0.14, 12, 8).translate(0, 0.36, 0),
        new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5).translate(0.05, 0.53, 0),
      ].map((g) => g.toNonIndexed()),
      false,
    );
    const visor = new THREE.BoxGeometry(0.17, 0.055, 0.05).translate(0, 0.38, -0.12);
    if (body && seats.length) {
      geometries.push(body, visor);
      crowd = new THREE.InstancedMesh(body, crowdMat, seats.length);
      eyes = new THREE.InstancedMesh(visor, eyeMat, seats.length);
      const c = new THREE.Color();
      // Dim and greyed: the brightest colours in the hall belong to the robots.
      const dusk = new THREE.Color(CROWD_DUSK);
      seats.forEach((_, i) => crowd!.setColorAt(i, c.setHex(colors[i]).lerp(dusk, 0.4).multiplyScalar(0.5)));
      for (const mesh of [crowd, eyes]) {
        mesh.frustumCulled = false;
        meshes.push(mesh);
        group.add(mesh);
      }
      poseCrowd();
    }

    // The shop floor, last: one plane, everything painted.
    const sizeX = apron.hw * 2 + 44;
    const sizeZ = apron.hd * 2 + 40;
    floorTex = paintFloor(plan, sizeX, sizeZ, quality === 'high' ? 2048 : 1024);
    floorMat.map = floorTex;
    floorMat.needsUpdate = true;
    // A frame, not a sheet: the drop has to be open to be seen into.
    const shape = new THREE.Shape([
      new THREE.Vector2(-sizeX / 2, -sizeZ / 2), new THREE.Vector2(sizeX / 2, -sizeZ / 2),
      new THREE.Vector2(sizeX / 2, sizeZ / 2), new THREE.Vector2(-sizeX / 2, sizeZ / 2),
    ]);
    const hx = apron.hw - 0.1;
    const hz = apron.hd - 0.1;
    shape.holes.push(
      new THREE.Path([
        new THREE.Vector2(-hx, -hz), new THREE.Vector2(-hx, hz),
        new THREE.Vector2(hx, hz), new THREE.Vector2(hx, -hz),
      ]),
    );
    const floor = new THREE.ShapeGeometry(shape);
    const fp = floor.getAttribute('position');
    const uv = floor.getAttribute('uv');
    // Shape y becomes -z once laid flat; the canvas's v runs the same way.
    for (let i = 0; i < fp.count; i++) uv.setXY(i, fp.getX(i) / sizeX + 0.5, fp.getY(i) / sizeZ + 0.5);
    floor.rotateX(-Math.PI / 2).translate(0, FLOOR_Y, 0);
    put(new THREE.Mesh(floor, floorMat), { receive: true });

    built = { key: `${w}x${h}`, geometries, meshes };
  }

  drawScreen('DRONE DERBY');
  screenLine = 'DRONE DERBY';

  return {
    group,
    fit(w, h) {
      group.position.set(w / 2, 0, h / 2);
      if (built?.key === `${w}x${h}`) return;
      clear();
      build(w, h);
    },
    setScreen(line) {
      if (line === screenLine) return;
      screenLine = line;
      drawScreen(line);
    },
    cheer(e) {
      energy = Math.max(energy, e);
    },
    step(dt) {
      if (energy <= 0) return false;
      cheerT += dt;
      energy = Math.max(0, energy - dt);
      poseCrowd();
      return energy > 0;
    },
    tick(elapsed) {
      time.value = elapsed;
      poseFans(elapsed);
    },
    dispose() {
      clear();
      for (const m of mats) m.dispose();
      screenTex.dispose();
    },
  };
}
