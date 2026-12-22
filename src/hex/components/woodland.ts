// The garden itself: hedges for walls, banners for flags, toadstool rings for
// portals, a mender's basket on each wrench hex, and everything that grows
// round the course. Placement is ./woodlandLayout (pure), the plants are
// ./foliage and the walls, path and glasshouse ./surroundings.
//
// Everything repeated is one InstancedMesh, so a whole garden costs a few dozen
// draw calls. The wind is a vertex shader nudge: no geometry is touched per
// frame, and under reduced motion `tick` is simply never called.

import * as THREE from 'three';
import { hexKey, parseKey } from '../engine';
import type { Hex, HexBoardDef } from '../engine';
import { boardBounds, edgeMidpoint, facingVector, facingYaw, hexToWorld, type Ground } from './hexLayout';
import {
  BANNER,
  DITCH_Y,
  HEDGE_VARIANTS,
  bannerHides,
  gladeFor,
  groundHeight,
  hash01,
  hedgeFor,
  meadowSpots,
  reedSpots,
  rimDistance,
  type Spot,
} from './woodlandLayout';
import {
  CELL,
  appleTreeGeometry,
  brambleGeometry,
  broadGeometry,
  daisyGeometry,
  fernGeometry,
  foxgloveGeometry,
  Plant,
  hedgeGeometry,
  hedgeHeartGeometry,
  lavenderGeometry,
  leafAtlas,
  leafMaterial,
  poppyGeometry,
  reedGeometry,
  roseGeometry,
  shrubGeometry,
  tuftGeometry,
  wingGeometry,
  type Wind,
} from './foliage';
import { buildGround, buildSurroundings, craftMaterial, grainTexture } from './surroundings';
import {
  PETAL_HUES,
  basketGeometry,
  petalGeometry,
  poleGeometry,
  ramGeometry,
  stileGeometry,
  toadstoolGeometry,
  type Geo,
} from './woodlandGeometry';

export interface WoodlandOptions {
  /** The grass texture, if it loaded. */
  grass: THREE.Texture | null;
  /** 'high' = TV and desktop; 'standard' = phones: a thinner garden, fewer shadows. */
  high: boolean;
  portalColor: (color: string) => string;
}

export interface Woodland {
  group: THREE.Group;
  /** Wind, swirling portals, fireflies, butterflies, drifting seeds. */
  tick(dt: number): void;
  /** A shower of petals, and the banner there leaps; `big` is the winner's. */
  celebrate(pos: Hex, big: boolean): void;
  /** Drive the pusher's log at `pos`, if there is one. */
  ram(pos: Hex): void;
  /** Run the logs; true while one is still moving. */
  step(dt: number): boolean;
  /** Turn the banners to a camera at this yaw (radians), and lift away any wall it is behind. Cheap; every frame. */
  face(yaw: number): void;
  /** Thin out any banner hanging between the eye and a racer; true while one is changing. */
  unveil(dt: number, eye: THREE.Vector3, racers: readonly Ground[]): boolean;
  dispose(): void;
}

/** A race banner on linen: hemmed, stitched, a little faded. The last flag is the finish: chequered. */
function bannerTexture(n: number, last: boolean): THREE.CanvasTexture {
  const w = 512;
  const h = 336;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const outline = (inset: number) => {
      ctx.beginPath();
      ctx.moveTo(inset, inset);
      ctx.lineTo(w - inset * 2.2, inset);
      ctx.lineTo(w - 88 - inset * 1.2, h / 2);
      ctx.lineTo(w - inset * 2.2, h - inset);
      ctx.lineTo(inset, h - inset);
      ctx.closePath();
    };
    outline(0);
    ctx.clip();
    ctx.fillStyle = last ? '#b3262f' : '#eeab1c';
    ctx.fillRect(0, 0, w, h);
    if (last) {
      // Sewn-on checks, top and bottom.
      const s = 28;
      for (let x = 0; x * s < w; x++) {
        for (const row of [0, 1]) {
          ctx.fillStyle = (x + row) % 2 ? '#fdf6e6' : '#231a1c';
          ctx.fillRect(x * s, row * s, s, s);
          ctx.fillRect(x * s, h - (row + 1) * s, s, s);
        }
      }
    } else {
      ctx.fillStyle = '#fdf0c8';
      ctx.fillRect(0, 0, w, 26);
      ctx.fillRect(0, h - 26, w, 26);
    }
    // The weave: threads over and under.
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = x % 8 ? 'rgba(255,255,255,0.07)' : 'rgba(60,20,0,0.09)';
      ctx.fillRect(x, 0, 2, h);
    }
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = y % 8 ? 'rgba(255,255,255,0.06)' : 'rgba(60,20,0,0.09)';
      ctx.fillRect(0, y, w, 2);
    }
    // The hem: a darker fold with running stitch along it.
    outline(5);
    ctx.lineWidth = 11;
    ctx.strokeStyle = 'rgba(70,25,5,0.28)';
    ctx.stroke();
    outline(17);
    ctx.setLineDash([13, 9]);
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = last ? '#ffe9c4' : '#8a4a08';
    ctx.stroke();
    ctx.setLineDash([]);
    // The number, cut from felt and stitched on.
    ctx.font = `900 ${last ? 224 : 262}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const at = [w * 0.41, h * 0.545] as const;
    ctx.lineWidth = 16;
    ctx.strokeStyle = last ? 'rgba(60,5,10,0.85)' : '#fdf0c8';
    ctx.strokeText(String(n), ...at);
    ctx.fillStyle = last ? '#fffaf0' : '#2e1804';
    ctx.fillText(String(n), ...at);
    // Brass eyelets where the ties go through.
    for (const y of [30, h - 30]) {
      ctx.fillStyle = '#caa04a';
      ctx.beginPath();
      ctx.arc(24, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2410';
      ctx.beginPath();
      ctx.arc(24, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Cloth on the wind: the ripple grows toward the free end, and the light follows it. */
function rippling(mat: THREE.MeshStandardMaterial, wind: Wind): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float loose = max(position.x, 0.0);
        float a1 = position.x * 9.0 - uWind * 4.0 + position.y * 1.6;
        float a2 = position.x * 5.0 - uWind * 2.3 - position.y * 3.0;
        objectNormal = normalize(vec3(-loose * (0.63 * cos(a1) + 0.25 * cos(a2)), 0.12 * loose * cos(a2), 1.0));`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.z += loose * (0.07 * sin(a1) + 0.05 * sin(a2));
        transformed.y += loose * (0.035 * sin(a2 + 1.0) - 0.04);`,
      );
  };
  mat.customProgramCacheKey = () => 'banner-cloth';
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
    g.addColorStop(0.16, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }
  return new THREE.CanvasTexture(canvas);
}

// Tints over a plant's own colours, picked by an instance's 0-1 dial.
const FRESH = ['#ffffff', '#f2ffd8', '#dff0d2', '#fff2c8'];
const GRASSES = ['#ffffff', '#d9f0c4', '#fff0b4', '#c4dcb4'];
const TREES = ['#ffffff', '#e6ffd0', '#ffe9a8', '#d4e8c8'];
const ROSES = ['#fff6ea', '#ffc2d2', '#ff9cb8', '#ffe8c8'];
const pick = (list: string[], t: number) => list[Math.min(list.length - 1, Math.floor(t * list.length))];

const RAM_SECONDS = 0.6;
const PETALS_FLAG = 26;
const PETALS_WIN = 90;
const PETAL_SECONDS = 2.4;
const BANNER_LEAP = 0.9;
const { w: BANNER_W, h: BANNER_H, pole: POLE_H } = BANNER;
/** How far a banner thins out while a racer is behind it, and how fast. */
const BANNER_VEIL = 0.22;
const VEIL_PER_SECOND = 5;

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
  const atlas = keep(leafAtlas(opts.high ? 256 : 128));
  const leaf = keep(leafMaterial({ wind, atlas }));
  const grain = keep(grainTexture(opts.high ? 256 : 128));
  const craft = keep(craftMaterial(grain, 0, 0.4));
  const mossy = keep(craftMaterial(grain, 0.85, 0.9));

  interface Drop {
    name: string;
    shadow?: boolean;
    hues?: string[];
  }
  const scatter = (geom: Geo, mat: THREE.Material, spots: Spot[], o: Drop) => {
    keep(geom);
    if (!spots.length) return;
    const mesh = keep(new THREE.InstancedMesh(geom, mat, spots.length));
    spots.forEach((s, i) => {
      quat.setFromAxisAngle(up, s.yaw);
      mesh.setMatrixAt(i, m.compose(at.set(s.x, s.y, s.z), quat, size.setScalar(s.scale)));
      if (o.hues) mesh.setColorAt(i, color.set(pick(o.hues, s.tint)));
    });
    mesh.name = o.name;
    mesh.castShadow = o.shadow === true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  /** Many kinds of plant set out as one still mesh, one draw call: for what is far off, or on a phone. */
  const bed = (name: string, plants: [Geo, Spot[], string[]?][], into = group) => {
    const all = new Plant();
    for (const [geom, spots, hues] of plants) {
      for (const s of spots) {
        quat.setFromAxisAngle(up, s.yaw);
        all.graft(geom, m.compose(at.set(s.x, s.y, s.z), quat, size.setScalar(s.scale)), hues && color.set(pick(hues, s.tint)));
      }
      geom.dispose();
    }
    const mesh = new THREE.Mesh(keep(all.build()), leaf);
    mesh.name = name;
    mesh.receiveShadow = true;
    into.add(mesh);
  };
  const hi = opts.high;

  // ------------------------------------------------------------------ hedges
  const hedges = board.walls.filter((w) => !w.oneWay).map(hedgeFor);
  if (hedges.length) {
    // Phones make do with one set of leaves for them all.
    const sets = hi ? HEDGE_VARIANTS : 1;
    for (let v = 0; v < sets; v++) scatter(hedgeGeometry(v, hi ? 1 : 0), leaf, hedges.filter((h) => h.variant % sets === v).map((h) => h.spot), { name: 'hedges' });
    scatter(hedgeHeartGeometry(), leaf, hedges.map((h) => h.spot), { name: 'hedge hearts', shadow: true });
    scatter(roseGeometry(hi), leaf, hedges.flatMap((h) => h.flowers), { name: 'hedge roses', hues: ROSES });
  }

  const stiles = board.walls.filter((w) => w.oneWay);
  if (stiles.length) {
    const spots = stiles.map((w): Spot => {
      const mid = edgeMidpoint(w, w.side);
      const v = facingVector(w.side);
      return { x: mid.x, y: 0, z: mid.z, scale: 1, yaw: Math.atan2(-v.x, -v.z), tint: 0 };
    });
    scatter(stileGeometry(), craft, spots, { name: 'stiles', shadow: true });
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
  // The TV's turf (./turf) has real blades of its own; a phone's has only these.
  bed('meadow', [
    [tuftGeometry(5, 0.17, 3), hi ? [] : meadow.tufts, GRASSES],
    [daisyGeometry(0.15, 0.11, hi ? 3 : 0), meadow.flowers],
    [reedGeometry(hi), reedSpots(board)],
  ]);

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

  const banners: { flag: THREE.Group; cloth: THREE.Mesh; mat: THREE.MeshStandardMaterial; key: string; t: number }[] = [];
  if (flags.length) {
    const poles: Spot[] = [];
    // Cloth hangs from the pole (x = 0) and ripples more the further out it is.
    const clothGeom = keep(new THREE.PlaneGeometry(BANNER_W, BANNER_H, 16, 4).translate(BANNER_W / 2 + 0.02, 0, 0));
    for (const f of flags) {
      const c = hexToWorld(f.pos);
      const flag = new THREE.Group();
      // The back corner, so a racer standing on the flag hides neither.
      flag.position.set(c.x - 0.27, 0, c.z - 0.33);
      poles.push({ x: flag.position.x, y: 0, z: flag.position.z, scale: 1, yaw: f.n * 1.3, tint: 0 });
      const clothMat = keep(
        new THREE.MeshStandardMaterial({
          map: keep(bannerTexture(f.n, f.n === lastFlag)),
          alphaTest: 0.5,
          transparent: true,
          side: THREE.DoubleSide,
          roughness: 0.9,
          // Backlit linen: enough glow to read the number against the sun.
          emissive: '#ffffff',
          emissiveIntensity: 0.22,
        }),
      );
      clothMat.emissiveMap = clothMat.map;
      rippling(clothMat, wind);
      const cloth = new THREE.Mesh(clothGeom, clothMat);
      cloth.position.y = POLE_H - BANNER_H / 2 - 0.03;
      cloth.castShadow = true;
      flag.add(cloth);
      group.add(flag);
      banners.push({ flag, cloth, mat: clothMat, key: hexKey(f.pos), t: -1 });
    }
    scatter(poleGeometry(POLE_H, hi ? [POLE_H - 0.07, POLE_H - BANNER_H + 0.02] : []), craft, poles, { name: 'poles', shadow: true });
    // A ring of flowers marks the flag's own hex from any angle.
    const ring: Spot[] = [];
    for (const f of flags) {
      const c = hexToWorld(f.pos);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        ring.push({ x: c.x + Math.cos(a) * 0.42, y: 0, z: c.z + Math.sin(a) * 0.42, scale: 0.85 + (i % 3) * 0.12, yaw: a, tint: (i % 2) * 0.6 });
      }
    }
    scatter(daisyGeometry(0.12, 0.105, 0), leaf, ring, { name: 'flag ring', hues: ['#ffd23f', '#ffffff'] });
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
      const log = new THREE.Mesh(geom, craft);
      log.position.set(c.x - dir.x * 0.4, 0, c.z - dir.z * 0.4);
      log.rotation.y = facingYaw(p.facing);
      log.castShadow = true;
      group.add(log);
      rams.set(hexKey(p.pos), { log, home: log.position.clone(), dir, t: -1 });
    }
  }

  // ----------------------------------------------------------- mender's baskets
  scatter(
    basketGeometry(hi ? 5 : 2),
    craft,
    wrenches.map((h) => {
      const c = hexToWorld(h);
      return { x: c.x + 0.24, y: 0, z: c.z - 0.28, scale: 1.55, yaw: 0.5, tint: 0 };
    }),
    { name: 'baskets', shadow: true },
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
      const glowCap = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, emissive: hue, emissiveIntensity: 0.3 }));
      scatter(toadstoolGeometry(hue, hi ? 11 : 5), glowCap, ring, { name: 'toadstools', shadow: true });
    }
  }

  // -------------------------------------------------------------- the garden
  const centres = Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)));
  group.add(buildGround(bounds, centres, opts.high, opts.grass, keep));
  const glade = gladeFor(centres, bounds, hi ? 1 : 0.36);
  const { group: dressing, sides } = buildSurroundings({ bounds, centres, high: hi, stones: glade.stones, craft, mossy, keep });
  group.add(dressing);
  // The big soft leaves that frame the picture, one clump in each near corner.
  for (const [x, z, scale, yaw] of [[bounds.minX - 1.05, bounds.maxZ + 0.35, 1.1, 0.4], [bounds.maxX + 1.0, bounds.maxZ + 0.3, 1.0, 2.1]] as const) {
    glade.broads.push({ x, y: groundHeight(rimDistance(centres, x, z), x, z) - 0.04, z, scale, yaw, tint: 0.2 });
  }
  const pale = (s: Spot) => hi && s.tint >= 0.72;
  const byBed = (s: Spot) => rimDistance(centres, s.x, s.z) < 2;
  const lawn = tuftGeometry(hi ? 4 : 3, 0.26, 5);
  const bramble = brambleGeometry(hi ? 44 : 18, hi ? 3 : 2);
  const broad = broadGeometry(hi ? 7 : 5, hi ? 3 : 2);
  const border: [Geo, Spot[], string[]?][] = [
    [daisyGeometry(0.3, 0.2, hi ? 2 : 0), glade.daisies],
    [fernGeometry(hi ? 7 : 6, 2), hi ? glade.ferns.filter((s) => !byBed(s)) : glade.ferns, FRESH],
    [foxgloveGeometry(hi ? 13 : 6, hi ? 4 : 3), glade.foxgloves.filter((s) => !pale(s)), ['#ffffff', '#ffd8ec']],
    [foxgloveGeometry(13, 4, '#d8c2a0', '#fff4e0'), glade.foxgloves.filter(pale)],
    [lavenderGeometry(hi ? 24 : 10), glade.lavender, ['#ffffff', '#f0e4ff', '#dfe6ff']],
    [poppyGeometry(hi ? 2 : 1), glade.poppies],
    [shrubGeometry(hi ? 42 : 16, '#ffc4d2'), glade.shrubs, FRESH],
    [bramble, glade.brambles, FRESH],
  ];
  if (hi) {
    bed('borders', border);
    scatter(lawn, leaf, glade.grass, { name: 'lawn', hues: GRASSES });
    // Shadows only from what stands close enough to be seen casting one.
    scatter(fernGeometry(9, 3), leaf, glade.ferns.filter(byBed), { name: 'ferns', shadow: true, hues: FRESH });
    scatter(broad, leaf, glade.broads, { name: 'broad leaves', shadow: true, hues: FRESH });
  } else {
    bed('borders', [...border, [lawn, glade.grass, GRASSES], [broad, glade.broads, FRESH]]);
  }

  // The orchard, by which wall it stands over: it goes when its wall does.
  const overWall = (s: Spot) => {
    const beside = Math.max(bounds.minX - s.x, s.x - bounds.maxX);
    return bounds.minZ - s.z > beside ? 0 : Math.sign(s.x - bounds.centre.x);
  };
  const here: Spot = { x: 0, y: 0, z: 0, scale: 1, yaw: 0, tint: 0 };
  for (const side of sides) {
    const trees = glade.trees.filter((s) => overWall(s) === side.x);
    bed('greenery', [[appleTreeGeometry(hi ? 40 : 14, hi), trees, TREES], ...side.climbers.map((c): [Geo, Spot[]] => [c, [here]])], side.group);
  }

  // The contact-shade pass draws leaf cards as solid squares, and never reaches the walls.
  group.traverse((o) => {
    if ((o as THREE.Mesh).material === leaf) o.userData.noAO = true;
  });
  for (const side of [...sides.map((x) => x.group), dressing]) side.traverse((o) => void (o.userData.noAO = true));

  // ------------------------------------------------- fireflies and butterflies
  const flies = opts.high ? 36 : 16;
  const flyPos = new Float32Array(flies * 3);
  const flyGeom = keep(new THREE.BufferGeometry());
  flyGeom.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flyMat = keep(
    new THREE.PointsMaterial({ map: keep(dotTexture()), color: '#ffdf8a', size: 0.15, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  const points = new THREE.Points(flyGeom, flyMat);
  points.frustumCulled = false;
  group.add(points);

  const wings = keep(
    new THREE.InstancedMesh(keep(wingGeometry()), keep(new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, emissive: '#ffffff', emissiveMap: atlas, emissiveIntensity: 0.06 })), 6),
  );
  ['#ff9b3d', '#8fc7ff', '#fff0b0'].forEach((hue, i) => {
    wings.setColorAt(i * 2, color.set(hue));
    wings.setColorAt(i * 2 + 1, color);
  });
  wings.name = 'butterflies';
  wings.frustumCulled = false;
  wings.userData.noAO = true;
  group.add(wings);
  const flight = new THREE.Vector3();
  const roll = new THREE.Euler(0, 0, 0, 'YXZ');

  // Dandelion seeds, drifting over on the same breeze.
  const seedGeom = keep(new THREE.PlaneGeometry(0.13, 0.13));
  {
    // The one cell of the atlas a seed wears.
    const uv = seedGeom.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((CELL.seed % 4) + uv.getX(i)) / 4, (Math.floor(CELL.seed / 4) + 1 - uv.getY(i)) / 4);
  }
  const seedMat = keep(new THREE.MeshStandardMaterial({ map: atlas, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 1, emissive: '#fff0d0', emissiveMap: atlas, emissiveIntensity: 0.35 }));
  const seeds = keep(new THREE.InstancedMesh(seedGeom, seedMat, hi ? 22 : 8));
  seeds.name = 'seeds';
  seeds.frustumCulled = false;
  group.add(seeds);
  const drift = new THREE.Euler();
  /** Which way the camera sits, for the banners and the seeds. */
  let facing = 0;

  // ------------------------------------------------------------------ petals
  // One pool for the biggest shower; idle petals are scaled to nothing.
  const petals = keep(new THREE.InstancedMesh(keep(petalGeometry()), matte, PETALS_WIN));
  petals.frustumCulled = false;
  petals.visible = false;
  for (let i = 0; i < PETALS_WIN; i++) petals.setColorAt(i, color.set(PETAL_HUES[i % PETAL_HUES.length]));
  group.add(petals);
  const shower = { t: -1, count: 0, x: 0, z: 0, spread: 1 };
  const tumble = new THREE.Euler();
  /** Up and out from the flag, then a slow flutter down. */
  const posePetals = () => {
    const u = shower.t / PETAL_SECONDS;
    for (let i = 0; i < PETALS_WIN; i++) {
      const a = hash01(i, 120) * Math.PI * 2;
      const reach = (0.25 + hash01(i, 121)) * shower.spread * (1 - (1 - u) ** 3);
      const top = 0.9 + hash01(i, 122) * 0.9;
      const y = 0.5 + top * 4 * u * (1 - u) * (1 - u * 0.4) - u * 0.5;
      const flutter = Math.sin(shower.t * 6 + i) * 0.06;
      tumble.set(shower.t * (2 + (i % 5)), a, shower.t * (3 - (i % 4)));
      const k = i < shower.count && y > 0 ? 1 - u ** 4 : 0;
      m.compose(at.set(shower.x + Math.cos(a) * reach + flutter, Math.max(0, y), shower.z + Math.sin(a) * reach), quat.setFromEuler(tumble), size.setScalar(k));
      petals.setMatrixAt(i, m);
    }
    petals.instanceMatrix.needsUpdate = true;
  };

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
    for (let i = 0; i < 3; i++) {
      const path = (now: number) => {
        const t = now * 0.16 + i * 11.7;
        return flight.set(
          centre.x + Math.sin(t) * width * 0.5 + Math.sin(t * 3.7) * 0.8,
          0.75 + Math.sin(t * 9) * 0.14,
          centre.z + Math.cos(t * 0.8) * depth * 0.5 + Math.cos(t * 4.3) * 0.6,
        );
      };
      const { x: x1, z: z1 } = path(time + 0.05);
      const { x, y, z } = path(time);
      const heading = Math.atan2(x - x1, z - z1);
      // Beat, beat, glide.
      const flap = 0.3 + Math.abs(Math.sin(time * 9 + i * 11.7)) * (0.35 + 0.75 * (0.5 + 0.5 * Math.sin(time * 1.3 + i * 2)));
      for (const side of [0, 1]) {
        // The left wing is the right one turned over: the pattern is the same both sides.
        quat.setFromEuler(roll.set(0, heading, side ? Math.PI - flap : flap));
        wings.setMatrixAt(i * 2 + side, m.compose(at.set(x, y, z), quat, size.setScalar(1)));
      }
    }
    wings.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < seeds.count; i++) {
      // Across from the sun's side, off one edge and back on at the other.
      const run = (hash01(i, 131) + time * (0.012 + hash01(i, 132) * 0.01)) % 1;
      const x = bounds.minX - 5 + run * (width + 10);
      const z = bounds.minZ - 3 + hash01(i, 133) * (depth + 5) + run * 3 + Math.sin(time * 0.5 + i) * 0.4;
      drift.set(0.3 + Math.sin(time * 0.9 + i * 2) * 0.35, facing, Math.sin(time * 0.7 + i) * 0.5);
      m.compose(at.set(x, 0.7 + hash01(i, 134) * 1.5 + Math.sin(time * 0.6 + i * 1.3) * 0.3, z), quat.setFromEuler(drift), size.setScalar(0.8 + hash01(i, 135) * 0.6));
      seeds.setMatrixAt(i, m);
    }
    seeds.instanceMatrix.needsUpdate = true;
    swirls.forEach((s, i) => (s.rotation.y = time * (i % 2 ? -0.8 : 0.8)));
  };
  pose();

  return {
    group,
    tick(dt) {
      time += dt;
      pose();
    },
    celebrate(pos, big) {
      const c = hexToWorld(pos);
      Object.assign(shower, { t: 0, count: big ? PETALS_WIN : PETALS_FLAG, x: c.x, z: c.z, spread: big ? 2.6 : 1.1 });
      petals.visible = true;
      for (const b of banners) if (big || b.key === hexKey(pos)) b.t = 0;
    },
    ram(pos) {
      const r = rams.get(hexKey(pos));
      if (r) r.t = 0;
    },
    step(dt) {
      let moving = false;
      if (shower.t >= 0) {
        shower.t += dt;
        if (shower.t >= PETAL_SECONDS) {
          shower.t = -1;
          petals.visible = false;
        } else {
          moving = true;
          posePetals();
        }
      }
      for (const b of banners) {
        if (b.t < 0) continue;
        b.t += dt;
        if (b.t >= BANNER_LEAP) b.t = -1;
        else moving = true;
        // A leap and a settle, exactly 1 at both ends.
        const u = b.t < 0 ? 1 : b.t / BANNER_LEAP;
        b.cloth.scale.setScalar(1 + 0.45 * Math.sin(Math.PI * u) * Math.abs(Math.cos(Math.PI * 1.5 * u)));
      }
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
      facing = yaw;
      for (const b of banners) b.flag.rotation.y = yaw;
      // A wall between the camera and the course is lifted away, trees and all.
      for (const side of sides) side.group.visible = side.x * Math.sin(yaw) + side.z * Math.cos(yaw) < 0.42;
    },
    unveil(dt, eye, racers) {
      let changing = false;
      for (const b of banners) {
        const hides = racers.some((r) => bannerHides(eye, b.flag.position, b.flag.rotation.y, r));
        const want = hides ? BANNER_VEIL : 1;
        if (b.mat.opacity === want) continue;
        const reach = VEIL_PER_SECOND * dt;
        b.mat.opacity += THREE.MathUtils.clamp(want - b.mat.opacity, -reach, reach);
        // The cut-out edge is tested after opacity is applied, so it scales too.
        b.mat.alphaTest = 0.5 * b.mat.opacity;
        changing = true;
      }
      return changing;
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}

/** How deep the course's own earth goes: down to the ditch, so the slab is a cliff. */
export const CLIFF_DEPTH = -DITCH_Y;
