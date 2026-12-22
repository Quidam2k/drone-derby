// The imperative three.js side of the hex board. React owns the <canvas>;
// everything here is plain three.js driven by a HexVisual.
//
// This module is the lazy boundary, the twin of board3d/scene.ts: HexBoard3D
// reaches it through `await import('./hexScene')`, so `three` stays out of the
// main chunk. It reuses the square board's rig, effect pool, gestures and view
// math; the board itself is instanced flat-top hex prisms wearing the woodland
// textures (scripts/blender/hex_textures.py) over their rule colours, sitting
// in a slab of earth, and the racers are the ten Blender animals
// (scripts/blender/critters.py) with their scarf in the seat colour.
//
// Render-on-demand: the rAF loop runs only while something is moving.

import * as THREE from 'three';
import { FrameGovernor } from '../../components/board3d/frameGovernor';
import { detectQuality, QUALITY, qualityPinned } from '../../components/board3d/quality';
import { attachViewControls } from '../../components/board3d/controls';
import { EffectField } from '../../components/board3d/effects';
import { loadChassis, RobotRig, SEAT_COLORS } from '../../components/board3d/robots';
import {
  cameraOffset,
  composeDistance,
  panOffset,
  TILT_MAX,
  type View,
} from '../../components/board3d/viewMath';
import { logFlowEvent } from '../../services/telemetry';
import {
  getFocusPlayer,
  getView,
  resetView,
  setView,
  subscribe,
  type FollowMode,
} from '../../services/viewSettings';
import {
  blend,
  frameFor,
  nextFlags,
  openingLeft,
  openingPose,
  OPENING_SECONDS,
  planFrame,
  registerPoints,
  spring,
  WIN_SECONDS,
  winPose,
  winShare,
  type Frame,
  type Lens,
  type Pose,
} from './hexCamera';
import { FACINGS, RACER_IDS, hexKey, inBounds, opposite, parseKey, sameHex, step } from '../engine';
import { stackIndex } from '../../components/replay/stacking';
import type { Facing, Hex, HexBoardDef, HexEvent, PlayerId, PortalColor } from '../engine';
import {
  DANGER_COLOR,
  HEX_SURFACES,
  hexTextureUrl,
  tileLook,
  tileSurface,
  type HexBoardProps,
  type HexSurface,
} from './hexBoardShared';
import {
  ANTS_PER_LANE,
  ANT_EXPRESS_SPEED,
  ANT_LANES,
  ANT_SPEED,
  LID_REST,
  SPIDER_POP,
  antPose,
  hurryFactor,
  spiderPop,
} from './hexPieceMath';
import { loadHexPieces, type HexPieces } from './hexPieces';
import { createPhaseMarks } from '../../components/board3d/phaseMarks';
import { hexPhasePieces, liveRegister } from '../../components/board/phaseTimed';
import {
  HEX_SIZE,
  boardBounds,
  facingVector,
  facingYaw,
  hexToWorld,
  nearestHex,
  type BoardBounds,
} from './hexLayout';
import { lightLantern, loadRacerModels, RacerRig } from './racerModels';
import { buildSpectators } from './spectators';
import { buildWoodland, type Woodland } from './woodland';
import { createDaylight } from './daylight';
import { buildTurf } from './turf';
import { bumpRingRiders } from '../../components/replay/eventPresentation';

/** Steps the picture down on a slow device; one per page, so it settles once, not every turn. */
const governor = new FrameGovernor();

/** Courses that have already had their opening flyover on this page. */
const flownCourses = new Set<string>();

export type HexSceneInput = HexBoardProps;

export interface HexScene {
  update(input: HexSceneInput): void;
  dispose(): void;
  /** Where each rig actually is, in world units (see hexLayout.hexToWorld). */
  probe(): { player: PlayerId; x: number; z: number; height: number; visible: boolean }[];
  /** False while anything is still easing or any effect is running. */
  settled(): boolean;
  stats(): { calls: number; triangles: number };
  /** The board hex under a viewport point (ray onto the deck plane), or null (#16450). */
  cellAt(clientX: number, clientY: number): Hex | null;
}

const FOV = 20;
const TILE_HEIGHT = 0.14;
/** Streams run a little below their banks. */
const WATER_Y = -0.055;
/** Deep enough that a pit reads as a drop, not a dark tile. */
const PIT_FLOOR_Y = -0.85;
const BEAM_HEIGHT = 0.42;
const MAX_DT = 0.05;
/** Shortest gap between frames while nothing but the ambience moves. */
const AMBIENT_FRAME_MS = 30;
/** The shared finishing pass, turned down for daylight: shade keeps its detail, greens stay calm. */
const DAYLIGHT_GRADE = {
  bloom: { strength: 0.28 },
  grade: { saturation: 0.98, contrast: 0.35, vignette: 0.4 },
  ao: { radius: 0.4, intensity: 0.9 },
};
const VIEW_TAU = 0.12;
/** How quickly the play camera settles: about a second and a half, whatever the distance. */
const CAMERA_RATE = 3.2;
/** How far back the follow-my-racer camera stands. */
const ROBOT_DISTANCE = 24;
const GHOST_BADGE_SIZE = 0.34;
const BEAM_AXIS = new THREE.Vector3(1, 0, 0);
/** The Trapdoor Spider's burrow: rim top (the lid's hinge height), lid radius. */
const LID_HINGE_Y = 0.042;
const LID_RADIUS = 0.3;
/** The spider waits sunk in the tile, front legs just under the ajar lid. */
const SPIDER_REST_Y = -0.07;
/** Stream ripples drift this fast, texture repeats per second (one repeat ~ one hex). */
const STREAM_SPEED = 0.22;

const REDUCED_MOTION =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

/** Flat text on a transparent square, cached per (text, colour). */
function markTexture(cache: Map<string, THREE.CanvasTexture>, text: string, color: string) {
  const key = `${color}|${text}`;
  let texture = cache.get(key);
  if (!texture) {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = color;
      ctx.font = `700 ${text.length > 2 ? 44 : 68}px 'Segoe UI Symbol', 'Segoe UI', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, size / 2, size / 2 + 4);
    }
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    cache.set(key, texture);
  }
  return texture;
}

/** A pill with the register number(s): dark for a live ghost, red + ✕ for the death hex. */
function badgeTexture(label: string, alive: boolean): { texture: THREE.CanvasTexture; aspect: number } {
  const text = alive ? label : `✕ ${label}`;
  const h = 64;
  const w = Math.max(h, 26 + text.length * 30);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = alive ? 'rgba(14, 18, 30, 0.88)' : 'rgba(170, 32, 32, 0.92)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, (h - 4) / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${h * 0.6}px 'Segoe UI', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h * 0.54);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: w / h };
}

interface BoardMeshes {
  group: THREE.Group;
  /** Advance the ambient motion by `dt` seconds. */
  tick(dt: number): void;
  /** A belt just carried someone: the ants hurry, then calm down. */
  hurry(): void;
  /** Spring the Trapdoor Spider at `pos`, if there is one there. */
  pop(pos: Hex): void;
  /** Run event-driven element motion; true while any is still playing. */
  step(dt: number): boolean;
  dispose(): void;
}

/** The woodland tile textures. A missing one leaves that surface flat-coloured. */
interface BoardArt {
  surfaces: Partial<Record<HexSurface, THREE.Texture>>;
}

async function loadBoardArt(renderer: THREE.WebGLRenderer): Promise<BoardArt> {
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const load = (name: string) =>
    loader
      .loadAsync(hexTextureUrl(name))
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = anisotropy;
        return t;
      })
      .catch((err) => {
        console.warn(`[hex3d] texture ${name} failed to load`, err);
        return null;
      });
  const maps = await Promise.all(HEX_SURFACES.map(load));
  const surfaces: BoardArt['surfaces'] = {};
  HEX_SURFACES.forEach((s, i) => {
    const t = maps[i];
    if (t) surfaces[s] = t;
  });
  return { surfaces };
}

/**
 * Light streaks on transparent, tiling vertically: the ripple a current drags
 * across its water. Deterministic -- the streaks are a fixed recipe, not noise.
 */
function streakTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const x = 6 + ((i * 47) % 116);
      const y = (i * 71) % size;
      const len = 16 + ((i * 29) % 26);
      ctx.globalAlpha = 0.35 + ((i * 13) % 10) / 20;
      ctx.lineWidth = 1.5 + (i % 3);
      // Drawn twice, a tile apart, so a streak crossing the seam wraps.
      for (const dy of [0, -size]) {
        ctx.beginPath();
        ctx.moveTo(x, y + dy);
        ctx.lineTo(x, y + dy + len);
        ctx.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Ants are drawn half as big again as they are modelled, to be seen from the sofa. */
const ANT_SIZE = 1.5;
const CARGO = ['#8fbf3f', '#6fa83a', '#f2b8cf', '#a9cf5a', '#f6e27a', '#7fb544', '#ffffff'];

/** A curled bit of leaf held up over an ant's back, in the ant's own frame (it faces -z). */
function cargoGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.045, 0);
  shape.quadraticCurveTo(-0.11, 0.09, -0.02, 0.17);
  shape.quadraticCurveTo(0.09, 0.15, 0.075, 0.05);
  shape.quadraticCurveTo(0.05, 0.0, -0.045, 0);
  const g = new THREE.ShapeGeometry(shape, 5);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setZ(i, 9 * pos.getX(i) ** 2 - 0.3 * pos.getY(i));
  g.rotateY(0.7).translate(0, 0.055, -0.03);
  g.computeVertexNormals();
  return g;
}

/** A whole-number hash of a hex, for picking each tile's texture turn. */
const hexTurn = (pos: Hex) => ((((pos.q * 7 + pos.r * 13) % 6) + 6) % 6) * (Math.PI / 3);

/**
 * The board: one instanced prism per cell, sunk dark prisms for pits, a flat
 * mark per special tile, flag poles, walls on edges, and the pieces from
 * hex-pieces.glb -- ant columns marching the belts, ripples drifting down the
 * streams, Magic Missile stones, Trapdoor Spider burrows. A piece the kit
 * lacks leaves what was drawn before it existed: the mark, the emitter box.
 */
function buildHexBoard(board: HexBoardDef, art: BoardArt, pieces: HexPieces | null, high: boolean): BoardMeshes {
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const textures = new Map<string, THREE.CanvasTexture>();
  const keep = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };

  // CylinderGeometry puts a corner on +z; a twelfth-turn puts corners on ±x,
  // which is flat-top with north up.
  const prism = keep(
    new THREE.CylinderGeometry(HEX_SIZE * 0.97, HEX_SIZE * 0.97, TILE_HEIGHT, 6).rotateY(Math.PI / 6),
  );
  const keys = Object.keys(board.cells);
  // Only the water is still a tile of its own; ./turf draws the ground.
  const wet = keys.filter((k) => board.cells[k].kind === 'water' || board.cells[k].kind === 'whirlpool');
  const m = new THREE.Matrix4();
  const color = new THREE.Color();

  // One instanced mesh per surface texture. The rule colour rides in the
  // instance colour and multiplies the near-white texture, so the art adds
  // grain and never changes what a tile says.
  const bySurface = new Map<HexSurface, string[]>();
  for (const key of wet) {
    const s = tileSurface(board.cells[key]);
    const list = bySurface.get(s);
    if (list) list.push(key);
    else bySurface.set(s, [key]);
  }
  const instanced: THREE.InstancedMesh[] = [];
  for (const [surface, list] of bySurface) {
    const map = surface === 'none' ? null : (art.surfaces[surface] ?? null);
    const mat = keep(new THREE.MeshStandardMaterial({ roughness: surface === 'water' ? 0.12 : 0.92, metalness: 0, map }));
    const mesh = new THREE.InstancedMesh(prism, mat, list.length);
    mesh.receiveShadow = true;
    list.forEach((key, i) => {
      const pos = parseKey(key);
      const look = tileLook(board.cells[key], pos);
      const c = hexToWorld(pos);
      // Each hex turned by a multiple of 60 degrees: the same shape, a
      // different face of the texture, so neighbours don't repeat.
      m.makeRotationY(hexTurn(pos)).setPosition(c.x, look.sunk ? PIT_FLOOR_Y : (surface === 'water' ? WATER_Y : 0) - TILE_HEIGHT / 2, c.z);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.set(look.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
    instanced.push(mesh);
  }

  const turf = keep(buildTurf(board, { high }));
  group.add(turf.group);

  const markGeom = keep(new THREE.PlaneGeometry(0.72, 0.72).rotateX(-Math.PI / 2));
  const addMark = (pos: Hex, text: string, tint: string, dir: Facing | undefined, lift = 0.012) => {
    const mat = keep(
      new THREE.MeshBasicMaterial({
        map: markTexture(textures, text, tint),
        transparent: true,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(markGeom, mat);
    const c = hexToWorld(pos);
    mesh.position.set(c.x, lift, c.z);
    if (dir !== undefined) mesh.rotation.y = facingYaw(dir);
    group.add(mesh);
  };

  for (const key of keys) {
    const pos = parseKey(key);
    const tile = board.cells[key];
    const look = tileLook(tile, pos);
    // A burrow stands proud of the tile: its register numbers float above the lid.
    const burrow = tile.kind === 'trapdoor' && pieces?.trapdoor_rim;
    // A portal's swirl and mushroom ring (./woodland) say it better than a glyph.
    // The trail's own chevrons, the millstone's turn and the banner's number say it better than a glyph.
    const spoken = tile.kind === 'portal' || tile.kind === 'conveyor' || tile.kind === 'checkpoint' || (tile.kind === 'trapdoor' && burrow);
    if (look.mark && !spoken) addMark(pos, look.mark, look.markColor ?? '#f3f1e6', look.dir, burrow ? 0.18 : 0.012);
  }

  for (const f of board.flags ?? []) {
    addMark(f.pos, `⚑${f.n}`, '#ffe27a', undefined, 0.02);
  }

  if (board.lasers?.length) {
    // Magic Missiles: a crystal on a mossy standing stone. No crystal in the
    // kit -> the old emitter box; no stone -> the crystal hangs on its own.
    const crystal = pieces?.missile_crystal ?? null;
    const plinth = pieces?.missile_plinth ?? null;
    const emitterGeom = crystal ? crystal.geometry : keep(new THREE.BoxGeometry(0.2, 0.2, 0.26));
    const emitterMat = keep(
      crystal
        ? new THREE.MeshStandardMaterial({
            // Dark body, moderate glow: anything brighter clips to pink under ACES.
            color: '#5a0f0c',
            emissive: DANGER_COLOR,
            emissiveIntensity: 0.75,
            roughness: 0.15,
            flatShading: true,
          })
        : new THREE.MeshStandardMaterial({ color: 0x3a3340, emissive: DANGER_COLOR, emissiveIntensity: 0.6 }),
    );
    for (const l of board.lasers) {
      const c = hexToWorld(l.pos);
      const v = facingVector(l.facing);
      const at = (mesh: THREE.Mesh) => {
        mesh.position.set(c.x - v.x * 0.36, BEAM_HEIGHT, c.z - v.z * 0.36);
        mesh.rotation.y = facingYaw(l.facing);
        mesh.castShadow = true;
        group.add(mesh);
      };
      at(new THREE.Mesh(emitterGeom, emitterMat));
      if (plinth) at(new THREE.Mesh(plinth.geometry, plinth.material));
    }
  }
  for (const p of board.pushers ?? []) addMark(p.pos, '⇧', '#ffd9a0', p.facing, 0.02);
  for (const p of board.crushers ?? []) addMark(p.pos, '▼', '#e8e8f0', undefined, 0.02);
  for (const p of board.flamers ?? []) addMark(p.pos, '♨', '#ff9a4a', undefined, 0.02);

  // ------------------------------------------------------ army-ant columns
  interface Column {
    x: number;
    z: number;
    /** Unit vector along the belt. */
    vx: number;
    vz: number;
    yaw: number;
    express: boolean;
  }
  const columns: Column[] = [];
  if (pieces?.ant) {
    for (const key of keys) {
      const tile = board.cells[key];
      if (tile.kind !== 'conveyor') continue;
      const c = hexToWorld(parseKey(key));
      const v = facingVector(tile.dir);
      const len = Math.hypot(v.x, v.z) || 1;
      columns.push({ x: c.x, z: c.z, vx: v.x / len, vz: v.z / len, yaw: facingYaw(tile.dir), express: tile.express });
    }
  }
  const perLane = (col: Column) => (col.express ? ANTS_PER_LANE.express : ANTS_PER_LANE.normal);
  const antCount = columns.reduce((n, col) => n + perLane(col) * ANT_LANES.length, 0);
  const ants =
    pieces?.ant && antCount > 0 ? new THREE.InstancedMesh(pieces.ant.geometry, pieces.ant.material, antCount) : null;
  if (ants) {
    // Instances wander over the whole board; the template's bounds don't.
    ants.frustumCulled = false;
    group.add(ants);
    instanced.push(ants);
  }
  // Most of them carry a snipped leaf or petal overhead, like a sail: the part
  // of an ant column that can be seen from a sofa.
  const cargo = ants ? new THREE.InstancedMesh(keep(cargoGeometry()), keep(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide })), antCount) : null;
  if (cargo) {
    cargo.frustumCulled = false;
    for (let i = 0; i < antCount; i++) cargo.setColorAt(i, color.set(CARGO[(i * 7) % CARGO.length]));
    group.add(cargo);
    instanced.push(cargo);
  }
  const antScale = new THREE.Vector3();
  let marched = 0;
  let sinceHurry = Infinity;
  const placeAnts = () => {
    if (!ants) return;
    let i = 0;
    for (const col of columns) {
      const n = perLane(col);
      const distance = col.express ? marched * ANT_EXPRESS_SPEED : marched;
      for (let lane = 0; lane < ANT_LANES.length; lane++) {
        for (let slot = 0; slot < n; slot++) {
          const p = antPose(distance, lane, slot, n);
          // Right of the facing, seen from above: (-vz, vx).
          const x = col.x + col.vx * p.along - col.vz * p.across;
          const z = col.z + col.vz * p.along + col.vx * p.across;
          m.makeRotationY(col.yaw + p.wiggle * 0.6).scale(antScale.setScalar(p.scale * ANT_SIZE)).setPosition(x, -0.015, z);
          ants.setMatrixAt(i, m);
          // One in four walks empty-handed.
          if (i % 4 === 3) m.scale(antScale.setScalar(0));
          cargo?.setMatrixAt(i, m);
          i++;
        }
      }
    }
    ants.instanceMatrix.needsUpdate = true;
    if (cargo) cargo.instanceMatrix.needsUpdate = true;
  };
  placeAnts();

  // --------------------------------------------------------------- streams
  // One ripple overlay per current hex, each turned to its current, so one
  // texture scroll moves every stream its own way.
  const currents: { key: string; dir: Facing }[] = [];
  for (const key of keys) {
    const t = board.cells[key];
    if (t.kind === 'water' && t.current !== undefined) currents.push({ key, dir: t.current });
  }
  let streamTex: THREE.CanvasTexture | null = null;
  if (currents.length) {
    streamTex = keep(streakTexture());
    const geom = keep(new THREE.CircleGeometry(HEX_SIZE * 0.94, 6).rotateX(-Math.PI / 2));
    const mat = keep(
      new THREE.MeshBasicMaterial({ map: streamTex, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    const ripples = new THREE.InstancedMesh(geom, mat, currents.length);
    currents.forEach(({ key, dir }, i) => {
      const c = hexToWorld(parseKey(key));
      m.makeRotationY(facingYaw(dir)).setPosition(c.x, WATER_Y + 0.006, c.z);
      ripples.setMatrixAt(i, m);
    });
    ripples.instanceMatrix.needsUpdate = true;
    group.add(ripples);
    instanced.push(ripples);
  }
  let rippled = 0;

  // ------------------------------------------------------ trapdoor spiders
  interface Burrow {
    lid: THREE.Object3D | null;
    spider: THREE.Object3D | null;
    /** Seconds into the lunge; negative = at rest. */
    t: number;
  }
  const burrows = new Map<string, Burrow>();
  if (pieces?.trapdoor_rim) {
    const { trapdoor_rim: rim, trapdoor_lid: lidPiece, spider: spiderPiece } = pieces;
    for (const key of keys) {
      if (board.cells[key].kind !== 'trapdoor') continue;
      const c = hexToWorld(parseKey(key));
      const rimMesh = new THREE.Mesh(rim.geometry, rim.material);
      rimMesh.position.set(c.x, 0, c.z);
      rimMesh.receiveShadow = true;
      group.add(rimMesh);
      let lid: THREE.Object3D | null = null;
      if (lidPiece) {
        // The lid's origin is its hinge, on the burrow's north edge.
        lid = new THREE.Mesh(lidPiece.geometry, lidPiece.material);
        lid.position.set(c.x, LID_HINGE_Y, c.z - LID_RADIUS);
        lid.rotation.x = -LID_REST;
        lid.castShadow = true;
        group.add(lid);
      }
      let spider: THREE.Object3D | null = null;
      if (spiderPiece) {
        spider = new THREE.Mesh(spiderPiece.geometry, spiderPiece.material);
        // Facing south, out of the lid's open side.
        spider.position.set(c.x, SPIDER_REST_Y, c.z);
        spider.rotation.y = Math.PI;
        spider.castShadow = true;
        group.add(spider);
      }
      burrows.set(key, { lid, spider, t: -1 });
    }
  }
  const poseBurrow = (b: Burrow) => {
    const pose = spiderPop(b.t);
    if (b.lid) b.lid.rotation.x = -pose.lid;
    if (b.spider) b.spider.position.y = SPIDER_REST_Y + pose.rise;
  };

  return {
    group,
    tick(dt) {
      turf.tick(dt);
      sinceHurry += dt;
      marched += dt * ANT_SPEED * hurryFactor(sinceHurry);
      placeAnts();
      if (streamTex) {
        rippled = (rippled + dt * STREAM_SPEED) % 1;
        streamTex.offset.y = -rippled;
      }
    },
    hurry() {
      sinceHurry = 0;
    },
    pop(pos) {
      const b = burrows.get(hexKey(pos));
      if (b) b.t = 0;
    },
    step(dt) {
      let moving = false;
      for (const b of burrows.values()) {
        if (b.t < 0) continue;
        b.t += dt;
        if (b.t >= SPIDER_POP) b.t = -1;
        else moving = true;
        poseBurrow(b);
      }
      return moving;
    },
    dispose() {
      for (const o of owned) o.dispose();
      for (const t of textures.values()) t.dispose();
      for (const mesh of instanced) mesh.dispose();
    },
  };
}

interface GhostSlot {
  rig: RobotRig;
  badge: THREE.Sprite;
  key: string;
}

export async function createHexScene(
  canvas: HTMLCanvasElement,
  first: HexSceneInput,
): Promise<HexScene> {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  // An eviction (too many live contexts) is silent otherwise; our own
  // forceContextLoss() on unmount is flagged so it is not mistaken for one.
  let teardown = false;
  canvas.addEventListener('webglcontextlost', (event) => {
    if (!teardown) event.preventDefault();
    logFlowEvent('webgl-context-lost', { deliberate: teardown, board: 'hex' });
  });
  // Counted by hand: the finishing pass draws several times a frame.
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMappingExposure = 1.35;
  // Redrawn by hand (see frame()): ants and ripples cast nothing, so frames
  // where only they move reuse the last shadow map instead of re-rendering it.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const quality = detectQuality();
  const tier = QUALITY[quality];
  const day = createDaylight(renderer, scene, { size: tier.shadowMapSize, radius: tier.shadowRadius });
  const key = day.sun;
  key.castShadow = governor.step.shadows;

  const beamGeom = new THREE.CylinderGeometry(0.05, 0.05, 1, 8).rotateZ(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: DANGER_COLOR,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beam = new THREE.Mesh(beamGeom, beamMat);
  beam.visible = false;
  scene.add(beam);

  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const effects = new EffectField(fxGroup);

  const [chassis, racerModels, art, pieces, postModule] = await Promise.all([
    loadChassis(),
    loadRacerModels(RACER_IDS, quality !== 'high'),
    loadBoardArt(renderer),
    loadHexPieces(),
    // The finishing pass (bloom, grade) is for the TV and desktop only.
    quality === 'high' && governor.step.post ? import('../../components/board3d/post').catch(() => null) : null,
  ]);

  /** A racer's body: its animal, or the robot chassis if that model is missing. */
  function makeRig(seat: number, ghost = false): RobotRig {
    const species = current.visual.racers[seat]?.species;
    const model = species ? racerModels.get(species) : undefined;
    if (model) return new RacerRig(model, { seat, fur: quality === 'high' && governor.step.post, camera }, ghost);
    const robot = new RobotRig(chassis[seat % chassis.length] ?? null, seat, ghost);
    lightLantern(robot, 0.5);
    return robot;
  }

  let board = first.board;
  let boardJson = JSON.stringify(board);
  let bounds: BoardBounds = boardBounds(board);
  let meshes = buildHexBoard(board, art, pieces, quality === 'high');
  scene.add(meshes.group);
  const woodlandFor = (b: HexBoardDef): Woodland =>
    buildWoodland(b, {
      grass: art.surfaces.grass ?? null,
      high: quality === 'high',
      portalColor: (c) => tileLook({ kind: 'portal', color: c as PortalColor }, { q: 0, r: 0 }).color,
    });
  let woodland = woodlandFor(board);
  scene.add(woodland.group);
  // #8388/#8394: the couch TV frames the whole course and keeps it there.
  const tvMode =
    typeof document !== 'undefined' && document.documentElement.classList.contains('tv-mode');
  // The racers sitting this one out watch from the bank.
  const racing = new Set(first.visual.racers.map((r) => r.species));
  const crowdFor = (b: HexBoardDef) =>
    buildSpectators(
      [...racerModels].filter(([id]) => !racing.has(id)).map(([, model]) => model).slice(0, quality === 'high' ? 10 : 4),
      b,
      tvMode,
    );
  let crowd = crowdFor(board);
  scene.add(crowd.group);
  /** Register badges + armed rings on phase-timed pieces (#16452). */
  const marksFor = (b: HexBoardDef) =>
    createPhaseMarks(
      hexPhasePieces(b).map((p) => {
        const w = hexToWorld(p.at);
        return { x: w.x, z: w.z, registers: p.registers };
      }),
      0.4,
    );
  let marks = marksFor(board);
  scene.add(marks.group);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200);
  let post = postModule?.createPost(renderer, scene, camera, DAYLIGHT_GRADE) ?? null;
  /** The player's eased viewpoint (yaw, tilt, zoom). */
  const view: View = { ...getView() };
  /** The frame the camera is easing toward (or a pan put it on), and where it is now. */
  const wanted: Frame = { x: bounds.centre.x, z: bounds.centre.z, distance: 30 };
  const held: Frame = { ...wanted };
  const drift: Frame = { x: 0, z: 0, distance: 0 };
  /** The point looked at, flourishes included. */
  const subject = new THREE.Vector3();
  let distance = 30;
  let cameraPlaced = false;
  /** Seconds into the opening, or null when it is not playing. */
  let openT: number | null = null;
  /** The win: how long ago, and where. */
  let win: { t: number; x: number; z: number } | null = null;
  /** So a follow-mode change re-aims even when the frame would do. */
  let lastMode: FollowMode | null = null;

  const rigs = new Map<PlayerId, RobotRig>();
  /** The animal inside a rig, to tell it what just happened. */
  const lifeOf = (player: PlayerId) => {
    const rig = rigs.get(player);
    return rig instanceof RacerRig ? rig.life : undefined;
  };
  let ghostSlots: GhostSlot[] = [];
  let ghostSeat = -1;
  let ghostTrail: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial> | null = null;
  let ghostTrailKey = '';
  let current = first;
  let lastEvent: HexEvent | null | undefined;
  let settled = false;
  const tmp = new THREE.Vector3();
  const tmpTo = new THREE.Vector3();

  const still = () => REDUCED_MOTION?.matches ?? false;
  const ground = (h: Hex, out = tmp) => {
    const c = hexToWorld(h);
    return out.set(c.x, 0, c.z);
  };

  day.aim(bounds);

  function rebuildBoard(next: HexBoardDef): void {
    effects.reset();
    scene.remove(meshes.group);
    meshes.dispose();
    board = next;
    bounds = boardBounds(board);
    meshes = buildHexBoard(board, art, pieces, quality === 'high');
    scene.add(meshes.group);
    scene.remove(woodland.group);
    woodland.dispose();
    woodland = woodlandFor(board);
    scene.add(woodland.group);
    scene.remove(crowd.group);
    crowd.dispose();
    crowd = crowdFor(board);
    scene.add(crowd.group);
    scene.remove(marks.group);
    marks.dispose();
    marks = marksFor(board);
    scene.add(marks.group);
    cameraPlaced = false;
    lastMode = null;
    win = null;
    day.aim(bounds);
    flyIfNew();
  }

  /** Open low in the grass the first time a course appears on this page. */
  function flyIfNew(): void {
    if (still() || flownCourses.has(board.name)) return;
    flownCourses.add(board.name);
    openT = 0;
  }

  // ---------------------------------------------------------------- camera
  // The PLAYER owns yaw, tilt and a zoom multiplier; ./hexCamera decides what
  // is framed. Only a pan takes that away, which flips the follow mode to `free`.

  const lens = (): Lens => ({ yaw: view.yaw, tilt: view.tilt, fov: FOV, aspect: camera.aspect });

  /** The whole course, with its cliff in front. */
  function wholeFrame(): Frame {
    const points = Object.keys(board.cells).flatMap((k) => {
      const c = hexToWorld(parseKey(k));
      return [{ x: c.x - 0.5, z: c.z - 0.3 }, { x: c.x + 0.5, z: c.z - 0.3 }, { x: c.x, z: c.z + 0.85 }];
    });
    return frameFor(points, lens()) ?? wanted;
  }

  /** Point the camera where the follow mode says. Runs on every update, and rarely moves. */
  function refocus(): void {
    const mode = getView().follow;
    const changed = mode !== lastMode;
    lastMode = mode;
    if (mode === 'free' && !changed) return;
    const whole = wholeFrame();
    if (mode === 'free') {
      if (!cameraPlaced) Object.assign(wanted, whole);
      return;
    }
    if (still()) {
      Object.assign(wanted, whole);
      return;
    }
    if (mode === 'robot') {
      const me = getFocusPlayer();
      const racer = me ? current.visual.racers.find((r) => r.player === me) : undefined;
      if (racer?.visible) {
        Object.assign(wanted, frameFor([hexToWorld(racer.pos)], lens(), Math.min(ROBOT_DISTANCE, whole.distance)));
        return;
      }
      // Knocked out, or no local player: watch the race instead of an empty hex.
    }
    // Choosing moves, or the turn is over: the whole course, starts and pads included.
    if (!current.events || current.currentEvent?.type === 'turn-ended') {
      Object.assign(wanted, whole);
      return;
    }
    const on = current.visual.racers.filter((r) => r.visible);
    const path = registerPoints(board, on.map((r) => r.pos), current.events, current.cursor ?? 0);
    Object.assign(wanted, planFrame(path, nextFlags(board, on), wanted, whole, lens()));
  }

  /** Ease the camera. Returns true while moving. */
  function stepCamera(dt: number): boolean {
    const want = getView();
    const kv = cameraPlaced ? 1 - Math.exp(-dt / VIEW_TAU) : 1;
    // Yaw wraps: take the short way round.
    let dYaw = (((want.yaw - view.yaw) % 360) + 540) % 360 - 180;
    if (Math.abs(dYaw) < 1e-3) dYaw = 0;
    view.yaw += dYaw * kv;
    view.tilt += (want.tilt - view.tilt) * kv;
    view.zoom += (want.zoom - view.zoom) * kv;
    const turning = Math.abs(dYaw) > 0.02 || Math.abs(want.tilt - view.tilt) > 0.02;
    // The best frame depends on the angle it is seen from.
    if (turning && want.follow !== 'free') refocus();

    let gliding = false;
    for (const k of ['x', 'z', 'distance'] as const) {
      const s = cameraPlaced ? spring(held[k], drift[k], wanted[k], CAMERA_RATE, dt) : { value: wanted[k], speed: 0 };
      const near = Math.abs(s.value - wanted[k]) < 2e-3 && Math.abs(s.speed) < 2e-3;
      held[k] = near ? wanted[k] : s.value;
      drift[k] = near ? 0 : s.speed;
      if (!near) gliding = true;
    }
    cameraPlaced = true;

    // The opening and the win lie on top: the player's own view never moves.
    let pose: Pose = { ...held, distance: composeDistance(held.distance, view.zoom), y: 0, yaw: view.yaw, tilt: view.tilt };
    if (win) {
      win.t += dt;
      pose = blend(pose, winPose(win), winShare(win.t));
    } else if (openT !== null) {
      openT += dt;
      if (still() || openT >= OPENING_SECONDS) openT = null;
      else pose = blend(pose, openingPose(current.visual.racers.map((r) => hexToWorld(r.pos)), lens()), openingLeft(openT));
    }
    subject.set(pose.x, pose.y, pose.z);
    distance = pose.distance;
    const off = cameraOffset(pose.yaw, Math.min(TILT_MAX, pose.tilt), distance);
    camera.position.set(subject.x + off.x, subject.y + off.y, subject.z + off.z);
    camera.lookAt(subject);
    return openT !== null || (win !== null && win.t < WIN_SECONDS) || turning || gliding || Math.abs(want.zoom - view.zoom) > 0.002;
  }

  // ---------------------------------------------------------------- racers
  function place(rig: RobotRig, pos: Hex, facing: Facing): void {
    const c = hexToWorld(pos);
    rig.setWorldTarget(c.x, c.z, facingYaw(facing));
  }

  function rigFor(player: PlayerId, seat: number, pos: Hex, facing: Facing): RobotRig {
    let rig = rigs.get(player);
    if (!rig) {
      rig = makeRig(seat);
      rigs.set(player, rig);
      scene.add(rig.object);
      place(rig, pos, facing);
      rig.snap();
    }
    return rig;
  }

  const racerOf = (player: PlayerId | undefined) =>
    current.visual.racers.find((r) => r.player === player);

  /** Which way a racer left the board from `at`: its heading, else backwards, else any gap. */
  function edgeDirection(at: Hex, facing: Facing | undefined): Facing | null {
    const off = (f: Facing) => !inBounds(board, step(at, f));
    if (facing !== undefined) {
      if (off(facing)) return facing;
      if (off(opposite(facing))) return opposite(facing);
    }
    return FACINGS.find(off) ?? null;
  }

  function updateBeam(e: HexEvent | null | undefined): void {
    if (!e || e.type !== 'laser-fired' || e.path.length === 0) {
      beam.visible = false;
      return;
    }
    const v = facingVector(e.facing);
    const from = ground(e.origin).setY(BEAM_HEIGHT);
    let color: THREE.ColorRepresentation = DANGER_COLOR;
    if (e.source === 'racer') {
      const seat = Math.max(0, current.visual.racers.findIndex((r) => r.player === e.shooter));
      color = SEAT_COLORS[seat % SEAT_COLORS.length];
      // Start at the muzzle, not the middle of the shooter.
      from.x += v.x * 0.3;
      from.z += v.z * 0.3;
    }
    const to = ground(e.path[e.path.length - 1], tmpTo).setY(BEAM_HEIGHT);
    if (!e.hit) {
      // Nothing stopped it: carry on to the far side of the last hex.
      to.x += v.x * 0.45;
      to.z += v.z * 0.45;
    }
    const length = from.distanceTo(to);
    if (length < 0.01) {
      beam.visible = false;
      return;
    }
    beam.position.copy(from).lerp(to, 0.5);
    beam.scale.set(length, 1, 1);
    beam.quaternion.setFromUnitVectors(BEAM_AXIS, to.clone().sub(from).normalize());
    beamMat.color.set(color);
    beam.visible = true;
    if (e.hit) effects.impact(to);
  }

  /** One new event → its visible consequence. All fixed-length, all cosmetic. */
  function dispatch(e: HexEvent | null | undefined, isStill: boolean): void {
    updateBeam(e);
    if (!e) return;
    switch (e.type) {
      case 'damage': {
        rigs.get(e.player)?.hit();
        const hurt = racerOf(e.player);
        // Spines and bully are racer-on-racer: the hit flinch above is enough.
        if (hurt && e.source && e.source !== 'spines' && e.source !== 'bully') {
          effects.hazardPulse(ground(hurt.pos), e.source);
        }
        break;
      }
      case 'repair': {
        const fixed = racerOf(e.player);
        if (fixed) effects.repair(ground(fixed.pos));
        break;
      }
      case 'racer-blocked': {
        const v = facingVector(e.dir);
        effects.bump(ground(e.at), v);
        rigs.get(e.player)?.recoilWorld(v, isStill);
        break;
      }
      case 'pusher-fired':
        effects.bump(ground(e.at), facingVector(e.dir));
        if (!isStill) woodland.ram(e.at);
        break;
      case 'racer-moved':
        if (e.pushed) lifeOf(e.player)?.react('carried');
        break;
      case 'conveyor-moved':
        lifeOf(e.player)?.react('carried');
        // Currents carry racers through this event too; only a belt has ants.
        if (board.cells[hexKey(e.from)]?.kind === 'conveyor') meshes.hurry();
        break;
      case 'conveyor-bumped': {
        // #8413: every rider lunges toward the hex it couldn't have and slides
        // back, together. The ring marks where they met: the contested hex for
        // a clash, the shared edge otherwise (one ring for a swap).
        for (const r of e.riders) {
          const from = hexToWorld(r.from);
          const to = hexToWorld(r.to);
          const len = Math.hypot(to.x - from.x, to.z - from.z) || 1;
          rigs.get(r.player)?.lungeWorld({ x: (to.x - from.x) / len, z: (to.z - from.z) / len }, isStill);
        }
        for (const r of bumpRingRiders(e)) {
          const from = hexToWorld(r.from);
          const to = hexToWorld(r.to);
          if (e.reason === 'clash') effects.bump(ground(r.to), null);
          else effects.bump(tmpTo.set((from.x + to.x) / 2, 0, (from.z + to.z) / 2), null);
        }
        if (e.riders.some((r) => board.cells[hexKey(r.from)]?.kind === 'conveyor')) meshes.hurry();
        break;
      }
      case 'crusher-crushed':
        effects.slam(ground(e.at));
        effects.impact(ground(e.at));
        break;
      case 'racer-teleported':
        rigs.get(e.player)?.snap();
        effects.repair(ground(e.from));
        effects.land(ground(e.to, tmpTo));
        effects.teleport(ground(e.from), tmpTo);
        break;
      case 'repulsed':
        effects.bump(ground(e.from), null);
        break;
      case 'racer-fell': {
        const rig = rigs.get(e.player);
        if (!rig) break;
        const dir = e.cause === 'edge' ? edgeDirection(e.at, racerOf(e.player)?.facing) : null;
        rig.fallWorld(e.cause, dir === null ? null : facingVector(dir), isStill);
        if (e.cause === 'pit' && !isStill) meshes.pop(e.at);
        break;
      }
      case 'racer-destroyed':
        rigs.get(e.player)?.explode();
        effects.blast(ground(e.at));
        break;
      case 'racer-respawned': {
        const c = hexToWorld(e.pos);
        rigs.get(e.player)?.respawnAtWorld(c.x, c.z, facingYaw(e.facing), isStill);
        effects.land(ground(e.pos));
        break;
      }
      case 'checkpoint-claimed': {
        const at = racerOf(e.player);
        if (at) {
          effects.checkpointPop(ground(at.pos), null);
          if (!isStill) {
            woodland.celebrate(at.pos, false);
            crowd.cheer(1.6);
            lifeOf(e.player)?.react('claim');
          }
        }
        break;
      }
      case 'game-won': {
        const winner = racerOf(e.player);
        if (winner) {
          const at = hexToWorld(winner.pos);
          if (!isStill) win = { t: 0, x: at.x, z: at.z };
          effects.winBurst(ground(winner.pos));
          if (!isStill) {
            woodland.celebrate(winner.pos, true);
            crowd.cheer(4);
            lifeOf(e.player)?.react('cheer', 9);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- ghosts
  function dropGhost(g: GhostSlot): void {
    scene.remove(g.rig.object, g.badge);
    g.rig.dispose();
    g.badge.material.map?.dispose();
    g.badge.material.dispose();
  }
  function dropTrail(): void {
    if (!ghostTrail) return;
    scene.remove(ghostTrail);
    ghostTrail.geometry.dispose();
    ghostTrail.material.dispose();
    ghostTrail = null;
  }

  function updateGhosts(next: HexSceneInput, isStill: boolean): void {
    const marks = next.ghosts?.marks ?? [];
    const seat = next.ghosts?.seat ?? -1;
    if (seat !== ghostSeat) {
      for (const g of ghostSlots) dropGhost(g);
      ghostSlots = [];
      ghostSeat = seat;
    }
    while (ghostSlots.length > marks.length) dropGhost(ghostSlots.pop()!);
    marks.forEach((mark, i) => {
      let g = ghostSlots[i];
      if (!g) {
        const rig = makeRig(seat, true);
        place(rig, mark.pos, mark.facing);
        rig.snap();
        const badge = new THREE.Sprite(
          new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true }),
        );
        badge.renderOrder = 10;
        scene.add(rig.object, badge);
        g = { rig, badge, key: '' };
        ghostSlots.push(g);
      }
      place(g.rig, mark.pos, mark.facing);
      g.rig.setVisible(mark.alive);
      g.rig.setStill(isStill);
      const badgeKey = `${mark.alive ? '' : 'x'}${mark.label}`;
      if (g.key !== badgeKey) {
        g.key = badgeKey;
        const { texture, aspect } = badgeTexture(mark.label, mark.alive);
        g.badge.material.map?.dispose();
        g.badge.material.map = texture;
        g.badge.material.needsUpdate = true;
        g.badge.scale.set(GHOST_BADGE_SIZE * aspect, GHOST_BADGE_SIZE, 1);
      }
      const c = hexToWorld(mark.pos);
      g.badge.position.set(c.x, mark.alive ? 0.95 : 0.25, c.z);
    });

    const trail = next.ghosts?.trail ?? [];
    const trailKey = `${seat}:${trail.map(hexKey).join(';')}`;
    if (trailKey === ghostTrailKey) return;
    ghostTrailKey = trailKey;
    dropTrail();
    if (trail.length < 2) return;
    ghostTrail = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(trail.map((h) => ground(h, new THREE.Vector3()).setY(0.08))),
      new THREE.LineDashedMaterial({
        color: SEAT_COLORS[seat % SEAT_COLORS.length],
        dashSize: 0.16,
        gapSize: 0.12,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    ghostTrail.computeLineDistances();
    scene.add(ghostTrail);
  }

  // ----------------------------------------------------------- render loop
  let raf = 0;
  let last = 0;
  let disposed = false;

  const pinned = qualityPinned();
  let shadowsFresh = false;
  /** Wind, ants and ripples keep the loop running, but never hold `settled` false. */
  const ambient = () => !still();

  function frame(now: number): void {
    raf = 0;
    if (disposed) return;
    // Only the wind is moving: 30 frames a second is plenty, and half the heat.
    if (settled && last && now - last < AMBIENT_FRAME_MS) {
      raf = requestAnimationFrame(frame);
      return;
    }
    // Idle frames are held to 30 a second above, so only moving ones say how fast this device is.
    if (!settled && last && !pinned && governor.sample(now - last)) stepDown();
    const dt = Math.min(MAX_DT, last ? (now - last) / 1000 : 0);
    last = now;
    let moving = stepCamera(dt);
    for (const rig of rigs.values()) moving = rig.step(dt) || moving;
    for (const g of ghostSlots) moving = g.rig.step(dt) || moving;
    moving = effects.step(dt, camera.quaternion) || moving;
    moving = meshes.step(dt) || moving;
    moving = woodland.step(dt) || moving;
    woodland.face(Math.atan2(camera.position.x - subject.x, camera.position.z - subject.z));
    const standing = [...rigs.values()].map((r) => r.object).filter((o) => o.visible).map((o) => o.position);
    moving = woodland.unveil(dt, camera.position, standing) || moving;
    moving = crowd.step(still() ? 0 : dt) || moving;
    moving = marks.step(dt) || moving;
    const alive = ambient();
    if (alive) {
      meshes.tick(dt);
      woodland.tick(dt);
    }
    // Shadows on any frame something real moved, and once more on the first
    // still frame (or after requestFrame) so they land on the final poses.
    renderer.shadowMap.needsUpdate = moving || !shadowsFresh;
    shadowsFresh = !moving;
    camera.updateMatrixWorld();
    day.tick(alive ? dt : 0, camera);
    renderer.info.reset();
    if (post) post.render();
    else renderer.render(scene, camera);
    settled = !moving;
    if (moving || alive) raf = requestAnimationFrame(frame);
    else last = 0;
  }

  /** One notch cheaper, after a run of slow frames. */
  function stepDown(): void {
    key.castShadow = governor.step.shadows;
    if (!governor.step.post) {
      post?.dispose();
      post = null;
      for (const rig of rigs.values()) if (rig instanceof RacerRig) rig.critter.shave();
    }
    logFlowEvent('render-step-down', { level: governor.level, quality, board: 'hex' });
    resize();
  }

  function requestFrame(): void {
    settled = false;
    shadowsFresh = false;
    if (!raf && !disposed) raf = requestAnimationFrame(frame);
  }
  // Turning reduce-motion off while the board is idle restarts the ants.
  REDUCED_MOTION?.addEventListener?.('change', requestFrame);

  function resize(): void {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, governor.step.maxPixelRatio));
    renderer.setSize(w, h, false);
    post?.setSize(w, h, renderer.getPixelRatio());
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // A new shape of window needs a new frame, taken at once.
    lastMode = null;
    refocus();
    if (openT === null && !win) cameraPlaced = false;
    requestFrame();
  }
  // Any tap or key ends the opening: nobody waits for it.
  const skipOpening = () => {
    if (openT !== null) openT = Math.max(openT, OPENING_SECONDS - 0.7);
  };
  window.addEventListener('pointerdown', skipOpening);
  window.addEventListener('keydown', skipOpening);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  const controls = attachViewControls(canvas, {
    orbit(dYaw, dTilt) {
      const v = getView();
      setView({ yaw: v.yaw + dYaw, tilt: v.tilt + dTilt });
    },
    zoom(factor) {
      setView({ zoom: getView().zoom * factor });
    },
    pan(dx, dy) {
      // World units per viewport-height of drag, at the subject's distance.
      const scale = 2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
      const off = panOffset(view.yaw, dx, dy, scale);
      // A tile of slack past the rim: pushable to an edge, not into empty space.
      wanted.x = THREE.MathUtils.clamp(wanted.x + off.x, bounds.minX - 1, bounds.maxX + 1);
      wanted.z = THREE.MathUtils.clamp(wanted.z + off.z, bounds.minZ - 1, bounds.maxZ + 1);
      // Panning takes the subject off the director, so say so: the camera is
      // now Free, and the overlay shows it, rather than a mysteriously stuck view.
      if (getView().follow !== 'free') setView({ follow: 'free' });
      requestFrame();
    },
    reset() {
      resetView();
      requestFrame();
    },
  });
  // The overlay's follow buttons and the reset write to the same service the
  // gestures do, so this is the single path from settings to camera.
  const unsubscribe = subscribe(() => {
    refocus();
    requestFrame();
  });

  function update(next: HexSceneInput): void {
    current = next;
    if (next.board !== board) {
      // Convex hands over a fresh copy of the same board on every update.
      const json = JSON.stringify(next.board);
      if (json !== boardJson) rebuildBoard(next.board);
      board = next.board;
      boardJson = json;
    }
    const isStill = still();

    next.visual.racers.forEach((r, seat) => {
      const rig = rigFor(r.player, seat, r.pos, r.facing);
      place(rig, r.pos, r.facing);
      // The winner turns to take its bow; the race is over, so its facing no longer matters.
      if (r.player === next.visual.winner && !isStill) {
        const at = hexToWorld(r.pos);
        rig.setWorldTarget(at.x, at.z, Math.PI + THREE.MathUtils.degToRad(view.yaw + winPose(at).yaw + 24));
      }
      rig.setVisible(r.visible);
      rig.setPoweredDown(r.poweredDown === true);
      rig.setVirtual(r.virtual === true);
      rig.setStack(stackIndex(next.visual.racers, seat, (a, b) => sameHex(a.pos, b.pos)));
      rig.setStill(isStill);
    });
    updateGhosts(next, isStill);
    refocus();

    const e = next.currentEvent;
    if (e !== lastEvent) {
      lastEvent = e;
      effects.still = isStill;
      // The visual state is always the truth: finish whatever was playing
      // before starting the next thing, so a scrub can never strand a rig.
      for (const rig of rigs.values()) rig.finishAnim();
      // Stepping back from the win gives the course its camera back.
      if (e?.type !== 'game-won' && e?.type !== 'turn-ended') win = null;
      dispatch(e, isStill);
    }
    day.bless(scene);
    marks.setRegister(liveRegister(next.visual.register, next.currentEvent), isStill);
    requestFrame();
  }

  resize();
  flyIfNew();
  update(first);

  // Tooltip picking (#16450): a ray from the camera onto the deck plane.
  const deckPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const picker = new THREE.Raycaster();
  const pickHit = new THREE.Vector3();
  function deckPoint(clientX: number, clientY: number, cam: THREE.Camera): THREE.Vector3 | null {
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    picker.setFromCamera(ndc, cam);
    return picker.ray.intersectPlane(deckPlane, pickHit);
  }

  return {
    update,
    settled: () => settled,
    cellAt(clientX, clientY) {
      const p = deckPoint(clientX, clientY, camera);
      return p ? nearestHex(board, { x: p.x, z: p.z }) : null;
    },
    probe: () =>
      [...rigs.entries()].map(([player, rig]) => ({
        player,
        x: rig.object.position.x,
        z: rig.object.position.z,
        height: rig.object.position.y,
        visible: rig.object.visible,
      })),
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    }),
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      controls.dispose();
      unsubscribe();
      REDUCED_MOTION?.removeEventListener?.('change', requestFrame);
      observer.disconnect();
      window.removeEventListener('pointerdown', skipOpening);
      window.removeEventListener('keydown', skipOpening);
      for (const rig of rigs.values()) rig.dispose();
      for (const g of ghostSlots) dropGhost(g);
      dropTrail();
      effects.dispose();
      meshes.dispose();
      woodland.dispose();
      crowd.dispose();
      marks.dispose();
      pieces?.dispose();
      for (const t of Object.values(art.surfaces)) t.dispose();
      beamGeom.dispose();
      beamMat.dispose();
      post?.dispose();
      day.dispose();
      renderer.dispose();
      // Hand the context back: browsers cap live contexts, and the board
      // remounts on every screen change.
      teardown = true;
      renderer.forceContextLoss?.();
    },
  };
}
