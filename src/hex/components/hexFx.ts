// What every event on the garden course looks like (#8436): a dart and its
// thistledown, brambles that throw up leaves, a flag that bursts into blossom.
//
// `play` turns one HexEvent into specks, ribbons and clods (./hexFxPool), then
// forgets it: an effect may outlive its event, and the next never waits for
// it. Each has a short wind-up, a peak with a shape of its own that reads with
// bloom off, and something that lingers. Nothing here is random: an event
// always looks the same.
//
// Reduced motion: `play` leaves one still mark per event and throws nothing.

import * as THREE from 'three';
import { bumpRingRiders } from '../../components/replay/eventPresentation';
import { SEAT_COLORS } from '../../components/board3d/robots';
import { flagAt, hexKey, parseKey, sameHex, tileAt, wallBlocked } from '../engine';
import type { Facing, Hex, HexBoardDef, HexEvent, PlayerId, RacerId } from '../engine';
import { tileLook } from './hexBoardShared';
import type { RacerVisual } from './hexVisualState';
import { facingVector, hexToWorld, type Ground } from './hexLayout';
import { Clods, Ribbons, Specks, type Speck } from './hexFxPool';
import type { ShapeName } from './hexFxArt';
import {
  brambleLanding,
  braid,
  clamp01,
  DART,
  dice,
  finaleBursts,
  FINALE_SECONDS,
  MISSILE,
  portalArc,
  QUIVER,
  reachedAt,
  shotStreak,
  smooth,
} from './hexFxMath';
import { DITCH_Y } from './woodlandLayout';

export interface FxWorld {
  board(): HexBoardDef;
  /** The racers as they stand after the event, in seat order. */
  racers(): readonly RacerVisual[];
  /** Which way a racer left the board. */
  edge(at: Hex, facing: Facing | undefined): Facing | null;
}

type V3 = [number, number, number];
type ShotEvent = Extract<HexEvent, { type: 'laser-fired' }>;

/** Linear colour, `k` times as bright: past 1.6 it glows on the TV. */
const hue = (c: THREE.ColorRepresentation, k = 1) => new THREE.Color(c).multiplyScalar(k);

const CREAM = hue('#fff3d6', 1.5);
const FLASH = hue('#fff0c0', 2.4);
const INK = hue('#1c120a');
const DUST = hue('#e2c08e', 1.25);
const DUST_END = hue('#a8845a');
const SOIL = hue('#8a5a34');
const SOIL_DARK = hue('#54331d');
const DUG = hue('#7a4e2c');
/** Dust out of the brambles, not off the lawn. */
const DUFF = hue('#a89468');
const DUFF_END = hue('#5c5a3a');
const TURF = hue('#6f9a34');
const GRASS = hue('#9cc64a', 1.1);
const SMOKE = hue('#a39a92');
const WATER = hue('#cfeaff', 1.5);
const GOLD = hue('#ffc434', 1.9);
const POLLEN = hue('#ffc93c', 1.55);
const LEAVES = [hue('#5f9a34', 1.2), hue('#86b83c', 1.2), hue('#3f7a34', 1.2), hue('#c9a632', 1.2)];
const BRAMBLE = [hue('#5c8a3a', 1.3), hue('#8fb048', 1.3), hue('#b5703a', 1.3)];
const BLOSSOM = [hue('#fff4e2', 1.6), hue('#ff6fa6', 1.5), hue('#ff9cc0', 1.5), hue('#d63a86', 1.4)];
const EMBER = hue('#ff7a26', 3);
const RED = hue('#ff3b2a', 2.6);
const PUFFS: readonly ShapeName[] = ['puffA', 'puffB', 'puffC'];

const FUR: Record<RacerId, string> = {
  hare: '#b08a5e',
  badger: '#8c8c92',
  otter: '#8a5c38',
  mouse: '#c4b6aa',
  squirrel: '#d96a2c',
  mole: '#5a5660',
  hedgehog: '#a07c54',
  fox: '#ea842e',
  shrew: '#9a7a66',
  stoat: '#d2924e',
};

/** The height a shot flies at: chest high on a mouse. */
const SHOT_Y = 0.4;
/** The winner's petals keep falling until the next screen takes over, or this long. */
const RAIN_SECONDS = 25;
/** How long a reduced-motion mark stays. */
const STILL_SECONDS = 0.7;

export class HexFx {
  readonly group = new THREE.Group();
  private readonly specks: Specks;
  private readonly ribbons: Ribbons;
  private readonly clods: Clods | null;
  /** One warm lamp for the biggest moments, on the TV only. Always in the scene: adding a light rebuilds every shader. */
  private readonly lamp: THREE.PointLight | null;
  private lampLife = 0;
  private lampAge = 1;
  private lampPeak = 0;
  private now = 0;
  private d = dice(0);
  private finaleOn = false;
  /** Petals still to rain on the winner: when the next shower is due, and when to stop. */
  private rain: { c: Ground; color: THREE.Color; next: number; until: number } | null = null;

  constructor(
    private readonly world: FxWorld,
    private readonly high: boolean,
  ) {
    this.specks = new Specks(high ? 1300 : 520);
    this.ribbons = new Ribbons(high ? 30 : 14);
    this.clods = high ? new Clods(40, true) : null;
    this.group.add(this.ribbons.mesh, this.specks.mesh);
    if (this.clods) this.group.add(this.clods.mesh);
    this.lamp = high ? new THREE.PointLight('#ffb45a', 0, 4.5, 1.6) : null;
    if (this.lamp) this.group.add(this.lamp);
  }

  // --------------------------------------------------------------- the pool
  /** How many of something: phones throw about half. */
  private n(count: number): number {
    return this.high ? count : Math.ceil(count * 0.5);
  }
  private r(a: number, b: number): number {
    return a + (b - a) * this.d();
  }
  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.d() * list.length)];
  }
  private speck(s: Speck): void {
    this.specks.add(this.now, s);
  }
  private light(at: V3, peak: number, life: number, color: THREE.ColorRepresentation = '#ffb45a', delay = 0): void {
    if (!this.lamp) return;
    this.lamp.position.set(...at);
    this.lamp.color.set(color);
    [this.lampPeak, this.lampLife, this.lampAge] = [peak, life, -delay];
  }

  // ----------------------------------------------------- things often thrown
  /** Dust that billows out from `at`, leaning along `dir`. */
  private dust(
    at: V3,
    count: number,
    o: { out?: number; up?: number; dir?: Ground; lean?: number; size?: number; life?: number; delay?: number; spread?: number; color?: THREE.Color; end?: THREE.Color } = {},
  ): void {
    const { out = 0.8, up = 0.5, dir, lean = 1, size = 0.5, life = 0.7, delay = 0, spread = 0.1, color = DUST, end = DUST_END } = o;
    const start = this.d() * 6.28;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = start + (i / n) * Math.PI * 2 + this.r(-0.3, 0.3);
      const s = out * this.r(0.55, 1);
      const big = size * this.r(0.7, 1.15);
      this.speck({
        shape: this.pick(PUFFS),
        at: [at[0] + Math.cos(a) * spread, at[1] + this.r(0, 0.05), at[2] + Math.sin(a) * spread],
        v: [Math.cos(a) * s + (dir?.x ?? 0) * lean, up * this.r(0.4, 1), Math.sin(a) * s + (dir?.z ?? 0) * lean],
        life: life * this.r(0.65, 1),
        delay: delay + this.r(0, 0.05),
        size: [big * 0.35, big],
        color,
        end,
        g: -0.15,
        drag: 3.2,
        turn: this.r(-0.4, 0.4),
        spin: this.r(-0.5, 0.5),
        fade: [0.02, 0.75],
      });
    }
  }

  /** Cut-outs that fly up, turn over in the light and come down to lie on the ground. */
  private flutter(
    shapes: readonly ShapeName[],
    colors: readonly THREE.Color[],
    at: V3,
    count: number,
    o: { out?: number; up?: number; dir?: Ground; lean?: number; size?: number; life?: number; delay?: number; spread?: number; g?: number; drag?: number; floor?: number; sway?: number; stagger?: number } = {},
  ): void {
    const { out = 1, up = 2, dir, lean = 1, size = 0.18, life = 1.4, delay = 0, spread = 0.1, g = 4, drag = 1.6, floor = 0.02, sway = 0.08, stagger = 0.06 } = o;
    const start = this.d() * 6.28;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = start + (i / n) * Math.PI * 2 + this.r(-0.3, 0.3);
      const s = out * this.r(0.4, 1);
      const big = size * this.r(0.75, 1.2);
      this.speck({
        shape: this.pick(shapes),
        pose: 'tumble',
        at: [at[0] + Math.cos(a) * spread, at[1], at[2] + Math.sin(a) * spread],
        v: [Math.cos(a) * s + (dir?.x ?? 0) * lean, up * this.r(0.55, 1.1), Math.sin(a) * s + (dir?.z ?? 0) * lean],
        life: life * this.r(0.75, 1.1),
        delay: delay + this.r(0, stagger),
        size: [big, big * 0.92],
        color: this.pick(colors),
        g,
        drag,
        sway,
        turn: this.r(0, 6),
        spin: this.r(4, 9) * (i % 2 ? 1 : -1),
        floor: floor + i * 0.0006,
        fade: [0.02, 0.22],
      });
    }
  }

  private earth(at: V3, count: number, o: { out?: number; up?: number; dir?: Ground; lean?: number; size?: number; life?: number; delay?: number; floor?: number; spread?: number } = {}): void {
    const { out = 1, up = 2.4, dir, lean = 1, size = 0.07, life = 1.3, delay = 0, floor = 0, spread = 0.12 } = o;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(0, 0.9);
      const s = out * this.r(0.4, 1);
      const c = {
        at: [at[0] + Math.cos(a) * spread, at[1], at[2] + Math.sin(a) * spread] as V3,
        v: [Math.cos(a) * s + (dir?.x ?? 0) * lean, up * this.r(0.5, 1.1), Math.sin(a) * s + (dir?.z ?? 0) * lean] as V3,
        color: this.pick([SOIL, SOIL_DARK, TURF]),
        life: life * this.r(0.7, 1.1),
        delay: delay + this.r(0, 0.05),
        spin: this.r(-14, 14),
        floor,
      };
      const big = size * this.r(0.6, 1.3);
      // Real solids on the TV; on a phone they ride along with the specks, for no draw call of their own.
      if (this.clods) this.clods.add(this.now, { ...c, size: big });
      else this.speck({ ...c, shape: 'puffC', size: [big * 2.2, big * 2], g: 9, spin: c.spin * 0.3, fade: [0, 0.12] });
    }
  }

  /** The instant of a blow: a dark ragged shape, and a hard bright star on it. */
  private smack(at: V3, size: number, color: THREE.Color, delay = 0): void {
    this.speck({ shape: 'crack', at, life: 0.17, delay, size: [size * 1.0, size * 1.6], color: INK, turn: this.r(0, 1), fade: [0, 0.3] });
    this.speck({ shape: 'spark', at, life: 0.26, delay, size: [size * 0.7, size * 1.15], color, end: hue('#ffd890', 1.3), turn: this.r(0, 0.7), spin: 1, fade: [0, 0.45] });
  }

  private ring(at: V3, size: [number, number], color: THREE.Color, life: number, delay = 0, end?: THREE.Color): void {
    this.speck({ shape: 'ring', pose: 'flat', at, life, delay, size, color, end, turn: this.r(0, 6), fade: [0.02, 0.6], floor: at[1] });
  }

  /** A mark on the ground that takes its time to go. */
  private stain(at: V3, size: number, color: THREE.Color, life: number, delay = 0): void {
    this.speck({ shape: 'splat', pose: 'flat', at, life, delay, size: [size * 0.92, size], color, cover: 1, turn: this.r(0, 6), fade: [0.02, 0.6], floor: at[1] });
  }

  private motes(at: V3, count: number, o: { color?: THREE.Color; out?: number; up?: number; size?: number; life?: number; delay?: number; spread?: number; stagger?: number; g?: number }): void {
    const { color = POLLEN, out = 0.5, up = 1, size = 0.2, life = 1.6, delay = 0, spread = 0.3, stagger = 0.2, g = 0 } = o;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = i * 2.4 + this.r(0, 0.5);
      const from = spread * Math.sqrt(this.d());
      const s = out * this.r(0.3, 1);
      const big = size * this.r(0.6, 1.3);
      this.speck({
        shape: 'glow',
        at: [at[0] + Math.cos(a) * from, at[1] + this.r(0, 0.15), at[2] + Math.sin(a) * from],
        v: [Math.cos(a) * s, up * this.r(0.4, 1.1), Math.sin(a) * s],
        life: life * this.r(0.6, 1),
        delay: delay + this.r(0, stagger),
        size: [big, big * 0.5],
        color,
        cover: 0.25,
        g,
        drag: 1.5,
        sway: 0.12,
        fade: [0.05, 0.6],
      });
    }
  }

  // ------------------------------------------------------------------ shots
  private racer(player: PlayerId | undefined): RacerVisual | undefined {
    return this.world.racers().find((r) => r.player === player);
  }
  private seatColor(player: PlayerId | undefined, k = 1.5): THREE.Color {
    const seat = Math.max(0, this.world.racers().findIndex((r) => r.player === player));
    return hue(SEAT_COLORS[seat % SEAT_COLORS.length], k);
  }
  private furOf(player: PlayerId | undefined): THREE.Color {
    const species = this.racer(player)?.species;
    return hue(species ? FUR[species] : '#b08a5e', 1.35);
  }

  private shot(e: ShotEvent, still: boolean): void {
    if (!e.path.length) return;
    const v = facingVector(e.facing);
    const from = hexToWorld(e.origin);
    const racer = e.source === 'racer';
    const reach = racer ? 0.34 : -0.36;
    const a: V3 = [from.x + v.x * reach, SHOT_Y, from.z + v.z * reach];
    const last = e.path[e.path.length - 1];
    const end = hexToWorld(last);
    const hedge = !e.hit && wallBlocked(this.world.board(), last, e.facing);
    // Into the racer, into the hedge on the last hex's far side, or down into the soil at the rim.
    const past = e.hit ? -0.14 : 0.44;
    const b: V3 = [end.x + v.x * past, e.hit ? 0.36 : hedge ? 0.24 : 0.05, end.z + v.z * past];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (length < 0.05) return;
    if (racer) this.dart(e, a, b, v, length, hedge, still);
    else this.missiles(e, a, b, v, length, hedge, still);
  }

  private dart(e: ShotEvent, a: V3, b: V3, v: Ground, length: number, hedge: boolean, still: boolean): void {
    const color = this.seatColor(e.shooter);
    const along = (s: number): V3 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s + Math.sin(s * Math.PI) * 0.05 * length, a[2] + (b[2] - a[2]) * s];
    this.ribbons.add(this.now, {
      life: still ? STILL_SECONDS : DART.streak,
      frozen: still ? 0.3 : undefined,
      color,
      core: hue('#fffbe8', 2.6),
      shape: (t, s, out) => {
        const k = shotStreak(t, DART.leave, DART.land, DART.streak);
        [out.x, out.y, out.z] = along(k.tail + (k.head - k.tail) * s);
        out.w = 0.03 + 0.11 * smooth(0, 0.6, s);
        out.a = k.alpha * smooth(0, 0.1, s);
        out.lit = 1;
      },
    });
    const dir: V3 = [b[0] - a[0], b[1] - a[1] - (e.hit ? 0 : 0.35 * length), b[2] - a[2]];
    this.speck({ shape: 'dart', pose: 'aim', at: b, v: dir, g: 1, life: still ? STILL_SECONDS : DART.stuck, delay: still ? 0 : DART.land, size: [0.5, 0.5], color, sway: still ? 0 : QUIVER, fade: [0, 0.25], frozen: still ? 0.3 : undefined });
    if (still) {
      if (e.hit) this.speck({ shape: 'spark', at: b, life: STILL_SECONDS, size: [0.6, 0.6], color: CREAM, frozen: 0.25 });
      return;
    }
    const flight = DART.land - DART.leave;
    this.speck({ shape: 'dart', pose: 'fly', at: a, v: [(b[0] - a[0]) / flight, (b[1] - a[1]) / flight, (b[2] - a[2]) / flight], life: flight, delay: DART.leave, size: [0.5, 0.5], color, fade: [0, 0] });
    // The breath that sent it.
    this.dust(a, 6, { dir: v, lean: 1.5, out: 0.35, up: 0.3, size: 0.34, life: 0.5, spread: 0.02, color: CREAM, end: hue('#cfc4b0') });
    // Thistledown shaken loose all along the way, curling off to either side.
    const every = this.high ? 0.17 : 0.34;
    for (let d = 0.2; d < length - 0.1; d += every) {
      const s = d / length;
      const side = this.r(-0.7, 0.7);
      this.speck({
        shape: 'seed',
        at: along(s),
        v: [-v.z * side + v.x * 0.5, this.r(0.1, 0.55), v.x * side + v.z * 0.5],
        life: this.r(0.8, 1.6),
        delay: DART.leave + flight * s,
        size: [0.13, this.r(0.15, 0.21)],
        color: CREAM,
        g: 0.25,
        drag: 2.2,
        sway: 0.14,
        turn: this.r(-0.7, 0.7),
        spin: this.r(-1.6, 1.6),
        floor: 0.05,
        fade: [0.05, 0.4],
      });
    }
    // A glint rides at its head and lights the lawn it passes over.
    this.speck({ shape: 'glow', at: a, v: [(b[0] - a[0]) / flight, (b[1] - a[1]) / flight, (b[2] - a[2]) / flight], life: flight, delay: DART.leave, size: [0.5, 0.75], color: hue('#fff0c0', 2.2), cover: 0.1, fade: [0, 0.2] });
    if (e.hit) {
      this.wounded(b, v, e.hit, color, DART.land);
      this.light([b[0], 0.55, b[2]], 3.4, 0.45, this.seatColor(e.shooter), DART.land);
    } else this.missed(b, v, hedge, DART.land);
  }

  /** Two motes weaving round each other out of the crystal, red and amber. */
  private missiles(e: ShotEvent, a: V3, b: V3, v: Ground, length: number, hedge: boolean, still: boolean): void {
    const path = (s: number, strand: 0 | 1): V3 => {
      const w = braid(s * length, length, strand);
      return [a[0] + (b[0] - a[0]) * s - v.z * w.side, a[1] + 0.05 + (b[1] - a[1]) * s + w.up, a[2] + (b[2] - a[2]) * s + v.x * w.side];
    };
    const strands = [
      { color: hue('#e01d12', 1.5), core: hue('#ff7a4a', 2), glow: RED },
      { color: hue('#ff8c12', 1.3), core: hue('#ffe08a', 1.6), glow: GOLD },
    ];
    const flight = MISSILE.land - MISSILE.leave;
    strands.forEach(({ color, core, glow }, i) => {
      const strand = i as 0 | 1;
      this.ribbons.add(this.now, {
        life: still ? STILL_SECONDS : MISSILE.trail,
        frozen: still ? 0.3 : undefined,
        color,
        core,
        cover: 0.85,
        shape: (t, s, out) => {
          const k = shotStreak(t, MISSILE.leave, MISSILE.land, MISSILE.trail);
          [out.x, out.y, out.z] = path(k.tail + (k.head - k.tail) * s, strand);
          out.w = (0.03 + 0.04 * s) * (1 - 0.5 * smooth(0.5, 0.85, t));
          out.a = k.alpha;
          out.lit = 1;
        },
      });
      if (still) return;
      // Sparks shed on the way, dying to embers.
      for (let d = 0.15; d < length; d += this.high ? 0.14 : 0.3) {
        const s = d / length;
        this.speck({ shape: 'glow', at: path(s, strand), v: [this.r(-0.3, 0.3), this.r(0, 0.5), this.r(-0.3, 0.3)], life: this.r(0.35, 0.9), delay: MISSILE.leave + flight * s, size: [0.3, 0.08], color: glow, end: hue('#c22a10', 1.5), cover: 0.2, g: 0.6, drag: 2, sway: 0.05, fade: [0, 0.6] });
      }
    });
    if (still) {
      if (e.hit) this.speck({ shape: 'spark', at: b, life: STILL_SECONDS, size: [0.65, 0.65], color: hue('#ff9a50', 1.6), frozen: 0.25 });
      return;
    }
    // The crystal gathers itself.
    this.speck({ shape: 'spark', at: [a[0], a[1] + 0.12, a[2]], life: 0.3, size: [0.1, 0.62], color: hue('#ff8050', 3), turn: 0.3, spin: 2, fade: [0, 0.7] });
    this.speck({ shape: 'glow', at: [a[0], a[1] + 0.1, a[2]], life: 0.5, size: [1, 0.4], color: hue('#ff4a20', 1.3), cover: 0, fade: [0.05, 0.7] });
    if (e.hit) {
      this.wounded(b, v, e.hit, hue('#ff5a30', 1.6), MISSILE.land);
      this.motes(b, 14, { color: EMBER, out: 1.7, up: 1.8, g: 4, size: 0.22, life: 0.8, delay: MISSILE.land, spread: 0.05, stagger: 0.02 });
      this.light([b[0], 0.5, b[2]], 5, 0.4, '#ff7a3a', MISSILE.land);
    } else {
      this.missed(b, v, hedge, MISSILE.land);
      this.stain([b[0] - v.x * 0.15, 0.022, b[2] - v.z * 0.15], 0.4, DUG, 3, MISSILE.land);
    }
  }

  /** A blow that landed on fur. */
  private wounded(at: V3, v: Ground, player: PlayerId, color: THREE.Color, delay: number): void {
    this.smack(at, 1.05, FLASH, delay);
    this.ring([at[0], 0.05, at[2]], [0.3, 1.5], color, 0.4, delay);
    this.seeStars([at[0], 0.85, at[2]], 3, 0.9, delay + 0.08);
    // Quick strokes flung out all round, in the shooter's colour.
    for (let i = 0, n = this.n(9); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      this.speck({ shape: 'quill', pose: 'fly', at, v: [Math.cos(a) * 4.6, 2.2 * Math.sin(i * 2.4), Math.sin(a) * 4.6], life: 0.26, delay, size: [0.34, 0.2], color, drag: 6, fade: [0, 0.5] });
    }
    this.flutter(['fur'], [this.furOf(player), this.furOf(player), hue('#f6ead2', 1.2)], at, 12, { out: 1.5, up: 2.3, dir: v, lean: -0.5, size: 0.21, life: 1.5, delay, g: 3.2, drag: 2.2, sway: 0.14, stagger: 0.02 });
    for (let i = 0; i < this.n(6); i++) {
      const a = i * 1.05;
      this.speck({ shape: 'seed', at, v: [Math.cos(a) * 1.4, this.r(0.7, 1.6), Math.sin(a) * 1.4], life: this.r(1.1, 1.8), delay, size: [0.14, 0.2], color: CREAM, g: 0.5, drag: 2.6, sway: 0.16, turn: this.r(-1, 1), spin: this.r(-2, 2), floor: 0.05, fade: [0.02, 0.4] });
    }
  }

  private missed(at: V3, v: Ground, hedge: boolean, delay: number): void {
    const back = { x: -v.x, z: -v.z };
    if (hedge) {
      this.flutter(['leaf', 'leafB'], LEAVES, at, 12, { out: 0.8, up: 1.9, dir: back, lean: 0.4, size: 0.18, delay, life: 1.5, g: 3.4 });
      this.smack(at, 0.4, CREAM, delay);
    } else {
      this.dust(at, 8, { dir: back, lean: 0.5, out: 0.7, up: 1.1, size: 0.42, life: 0.7, delay });
      this.earth(at, 6, { out: 0.8, up: 2.3, dir: back, lean: 0.3, size: 0.05, delay, life: 1 });
    }
  }

  // ----------------------------------------------------------------- hazards
  private hurt(e: Extract<HexEvent, { type: 'damage' }>, still: boolean): void {
    const who = this.racer(e.player);
    if (!who || !e.source) return; // a dart or a missile has already said it
    const c = hexToWorld(who.pos);
    const body: V3 = [c.x, 0.34, c.z];
    if (still) {
      const marks: Record<NonNullable<typeof e.source>, [ShapeName, THREE.Color]> = {
        flamer: ['flame', EMBER],
        radiation: ['glow', hue('#b478ff', 2)],
        waste: ['bubble', hue('#b8dc3a', 1.4)],
        whirlpool: ['drop', WATER],
        spines: ['spark', CREAM],
        bully: ['star', GOLD],
      };
      const [shape, color] = marks[e.source];
      this.speck({ shape, at: [c.x, 0.85, c.z], life: STILL_SECONDS, size: [0.5, 0.5], color, frozen: 0.25 });
      return;
    }
    switch (e.source) {
      case 'flamer':
        return this.flames(c);
      case 'radiation':
        // Toadstool spores: a slow violet smother with sickly sparks in it.
        this.dust([c.x, 0.12, c.z], 9, { out: 0.5, up: 1.1, size: 0.62, life: 1.1, spread: 0.3, color: hue('#a06ad8', 1.3), end: hue('#4a2a78') });
        for (let i = 0, n = this.n(16); i < n; i++)
          this.speck({ shape: 'glow', at: [c.x, this.r(0.05, 0.35), c.z], orbit: true, v: [this.r(0.35, 0.6), 0.12, 0.7], g: this.r(0.5, 1.1), turn: i * 2.4, life: this.r(0.7, 1.3), delay: this.r(0, 0.25), size: [0.3, 0.14], color: hue('#d8ff5a', 2), cover: 0.3, fade: [0.05, 0.5] });
        return;
      case 'waste':
        for (let i = 0, n = this.n(15); i < n; i++) {
          const a = i * 2.4;
          const far = this.r(0.1, 0.46);
          this.speck({ shape: 'bubble', at: [c.x + Math.cos(a) * far, 0.04, c.z + Math.sin(a) * far], v: [0, this.r(0.5, 1.3), 0], life: this.r(0.5, 1.2), delay: this.r(0, 0.35), size: [0.07, this.r(0.16, 0.34)], color: hue('#a4dc34', 1.4), drag: 1, sway: 0.08, fade: [0.05, 0.06] });
        }
        this.dust([c.x, 0.06, c.z], 8, { out: 0.55, up: 0.7, size: 0.5, life: 0.9, spread: 0.28, color: hue('#a8b83a', 1.2), end: hue('#5a6a1e') });
        return;
      case 'whirlpool':
        // The pool turns on whoever is in it, then throws up what it has.
        for (let i = 0, n = this.n(21); i < n; i++)
          this.speck({ shape: this.pick(PUFFS), orbit: true, at: [c.x, 0.02, c.z], v: [0.62 - (i % 3) * 0.05, 0.25, 1.1], g: 0.35, turn: (i % 3) * 2.09 + (i / n) * 1.6, life: 0.62, delay: (i / n) * 0.12, size: [0.12, 0.3], color: hue('#f2faff', 1.3), end: hue('#9ccbe8', 1.1), fade: [0.05, 0.6] });
        return this.splash(c, 22, 1.8, 0.08);
      case 'spines':
        this.smack(body, 0.5, CREAM);
        for (let i = 0, n = this.n(12); i < n; i++) {
          const a = (i / n) * Math.PI * 2 + 0.2;
          this.speck({ shape: 'quill', pose: 'fly', at: body, v: [Math.cos(a) * 3.4, this.r(0.8, 2), Math.sin(a) * 3.4], life: this.r(0.4, 0.65), size: [0.3, 0.26], color: i % 2 ? hue('#f0dcb4', 1.4) : hue('#8a6238', 1.2), g: 7, drag: 2.4, floor: 0.03, fade: [0, 0.3] });
        }
        return;
      case 'bully':
        this.dust([c.x, 0.08, c.z], 8, { out: 1, up: 0.5, size: 0.42, life: 0.6, spread: 0.2 });
        this.seeStars([c.x, 0.8, c.z], 4, 0.9);
    }
  }

  private flames(c: Ground): void {
    this.stain([c.x, 0.021, c.z], 0.95, hue('#3a281c'), 4);
    for (let i = 0, n = this.n(18); i < n; i++) {
      const a = i * 2.4;
      const far = 0.1 + 0.36 * Math.sqrt(i / n);
      const tall = this.r(0.75, 1.05) * (1.15 - far);
      this.speck({
        shape: 'flame',
        at: [c.x + Math.cos(a) * far, tall * 0.36, c.z + Math.sin(a) * far],
        v: [0, this.r(0.5, 1), 0],
        life: this.r(0.3, 0.55),
        delay: (i / n) * 0.36,
        size: [tall * 0.75, tall],
        color: hue('#ffb02e', 2.1),
        end: hue('#f0560e', 1.6),
        cover: 0.9,
        drag: 1.2,
        turn: this.r(-0.16, 0.16),
        fade: [0.1, 0.8],
      });
    }
    this.dust([c.x, 0.5, c.z], 7, { out: 0.3, up: 1.5, size: 0.6, life: 1.4, delay: 0.2, color: SMOKE, end: hue('#57504a') });
    this.motes([c.x, 0.3, c.z], 14, { color: EMBER, out: 0.7, up: 2, size: 0.17, life: 1.1, stagger: 0.3 });
    this.light([c.x, 0.7, c.z], 3, 0.6, '#ff8a30');
  }

  /** Water thrown up by a blow; ./water makes the rings, and the splashes of whoever wades in. */
  private splash(c: Ground, count: number, up: number, delay = 0, y = 0): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = i * 2.4 + this.r(0, 0.4);
      const s = this.r(0.5, 1.3);
      const big = this.r(0.08, 0.16);
      this.speck({ shape: 'drop', pose: 'fly', at: [c.x + Math.cos(a) * 0.22, y + 0.03, c.z + Math.sin(a) * 0.22], v: [Math.cos(a) * s, up * this.r(1, 2), Math.sin(a) * s], life: this.r(0.45, 0.75), delay: delay + this.r(0, 0.08), size: [big, big * 0.8], color: WATER, g: 8, drag: 0.5, floor: y - 0.02, fade: [0, 0.15] });
    }
    this.dust([c.x, y + 0.04, c.z], Math.ceil(count / 3), { out: 0.8, up: 0.7, size: 0.34, life: 0.5, delay, spread: 0.2, color: hue('#eef8ff', 1.4), end: hue('#9cc4e0') });
  }

  private seeStars(at: V3, count: number, life: number, delay = 0): void {
    for (let i = 0; i < count; i++)
      this.speck({ shape: 'star', at, orbit: true, v: [0.12, 0.42, 1.1], turn: (i / count) * Math.PI * 2, spin: 3, life, delay, size: [0.2, 0.27], color: GOLD, fade: [0.08, 0.25] });
  }

  // ------------------------------------------------------------------ mending
  private mend(player: PlayerId, still: boolean): void {
    const who = this.racer(player);
    if (!who) return;
    const c = hexToWorld(who.pos);
    if (still) return this.speck({ shape: 'leaf', at: [c.x, 0.85, c.z], life: STILL_SECONDS, size: [0.5, 0.5], color: GRASS, turn: 1.2, frozen: 0.25 });
    // Leaves spiral in and up, and the last of them light up as they close on the fur.
    for (let i = 0, n = this.n(20); i < n; i++)
      this.speck({ shape: i % 3 ? 'leaf' : 'leafB', pose: 'tumble', orbit: true, at: [c.x, 0.04 + (i / n) * 0.2, c.z], v: [0.95, 0.12, 0.85], g: 0.75, turn: (i / n) * Math.PI * 2 * 2.6, spin: 5, life: 0.85, delay: (i / n) * 0.25, size: [0.36, 0.2], color: this.pick([hue('#58b02c', 1.4), hue('#a8d83a', 1.4), hue('#ffc83a', 1.6)]), fade: [0.12, 0.2] });
    this.motes([c.x, 0.3, c.z], 14, { color: hue('#c8f060', 1.8), out: 0.45, up: 1.1, size: 0.2, life: 1.3, delay: 0.25, spread: 0.32 });
    this.speck({ shape: 'glow', at: [c.x, 0.35, c.z], life: 0.55, delay: 0.3, size: [0.5, 1.1], color: hue('#d8f070', 0.45), cover: 0, fade: [0.2, 0.7] });
  }

  // ------------------------------------------------------------------- bumps
  private blocked(at: Hex, dir: Facing, still: boolean): void {
    const c = hexToWorld(at);
    const v = facingVector(dir);
    const hit: V3 = [c.x + v.x * 0.4, 0.28, c.z + v.z * 0.4];
    if (still) return this.speck({ shape: 'spark', at: hit, life: STILL_SECONDS, size: [0.5, 0.5], color: CREAM, frozen: 0.2 });
    const back = { x: -v.x, z: -v.z };
    this.smack(hit, 0.46, CREAM, 0.03);
    if (wallBlocked(this.world.board(), at, dir)) {
      // The whole length of the hedge shakes, not just the spot that was struck.
      const side = { x: -v.z, z: v.x };
      for (const k of [-0.22, 0, 0.22])
        this.flutter(['leaf', 'leafB'], LEAVES, [c.x + v.x * 0.5 + side.x * k, 0.36, c.z + v.z * 0.5 + side.z * k], k ? 6 : 8, { out: 0.8, up: 2.1, dir: back, lean: 0.35, size: 0.19, delay: 0.03, life: 1.7, g: 3.6, drag: 1.8 });
      this.flutter(['petal'], [BLOSSOM[0], BLOSSOM[1]], [hit[0], 0.4, hit[2]], 5, { out: 0.8, up: 1.7, size: 0.13, delay: 0.04, life: 1.8, g: 2.4 });
    }
    else this.seeStars([hit[0], 0.62, hit[2]], 3, 0.7, 0.05);
    this.dust([c.x + v.x * 0.35, 0.05, c.z + v.z * 0.35], 9, { out: 1.2, up: 0.4, dir: back, lean: 0.3, size: 0.42, life: 0.6, spread: 0.2 });
  }

  /** Two riders wanted the same place. */
  private met(x: number, z: number, still: boolean): void {
    const at: V3 = [x, 0.36, z];
    if (still) return this.speck({ shape: 'spark', at, life: STILL_SECONDS, size: [0.6, 0.6], color: CREAM, frozen: 0.2 });
    // They meet where the rig's lunge peaks, not when it starts.
    const delay = 0.2;
    this.smack(at, 0.62, FLASH, delay);
    this.dust([x, 0.06, z], 10, { out: 1.2, up: 0.4, size: 0.42, life: 0.65, delay });
    this.earth([x, 0.05, z], 4, { out: 0.9, up: 1.8, size: 0.045, delay, life: 0.8 });
    this.seeStars([x, 0.75, z], 3, 0.75, delay);
  }

  /** The pusher's log comes home. */
  private thump(at: Hex, dir: Facing, still: boolean): void {
    const c = hexToWorld(at);
    const v = facingVector(dir);
    const hit: V3 = [c.x - v.x * 0.12, 0.26, c.z - v.z * 0.12];
    if (still) return this.speck({ shape: 'spark', at: hit, life: STILL_SECONDS, size: [0.6, 0.6], color: CREAM, frozen: 0.2 });
    this.smack(hit, 0.62, FLASH, 0.05);
    this.dust([c.x - v.x * 0.3, 0.06, c.z - v.z * 0.3], 14, { out: 1.1, up: 0.55, dir: v, lean: 1.3, size: 0.55, life: 0.75, spread: 0.2, delay: 0.03 });
    this.earth([c.x - v.x * 0.2, 0.05, c.z - v.z * 0.2], 5, { out: 0.6, up: 2, dir: v, lean: 1.1, size: 0.05, delay: 0.05 });
    // Chips of bark.
    this.flutter(['quill'], [SOIL, hue('#c89a60', 1.2)], hit, 7, { out: 1, up: 2, dir: v, lean: 0.8, size: 0.16, g: 6, life: 0.9, delay: 0.05 });
  }

  private slam(at: Hex, still: boolean): void {
    const c = hexToWorld(at);
    if (still) return this.speck({ shape: 'crack', pose: 'flat', at: [c.x, 0.03, c.z], life: STILL_SECONDS, size: [1.1, 1.1], color: SOIL_DARK, floor: 0.03, frozen: 0.2 });
    this.stain([c.x, 0.024, c.z], 1.3, DUG, 3.8);
    this.smack([c.x, 0.2, c.z], 1, FLASH);
    // A wall of dust that rolls out along the ground.
    this.dust([c.x, 0.08, c.z], 22, { out: 2.9, up: 0.35, size: 0.72, life: 0.95, spread: 0.3 });
    this.earth([c.x, 0.1, c.z], 14, { out: 1.6, up: 3.6, size: 0.08, spread: 0.3 });
    this.light([c.x, 0.5, c.z], 3, 0.25);
  }

  // ------------------------------------------------------------------- falls
  private overTheEdge(at: Hex, facing: Facing | undefined, still: boolean): void {
    const dir = this.world.edge(at, facing);
    const c = hexToWorld(at);
    const v = dir === null ? { x: 0, z: 1 } : facingVector(dir);
    const lip: V3 = [c.x + v.x * 0.46, 0.02, c.z + v.z * 0.46];
    if (still) return this.speck({ shape: 'puffA', at: [lip[0], 0.3, lip[2]], life: STILL_SECONDS, size: [0.8, 0.8], color: DUST, frozen: 0.1 });
    const side = { x: -v.z, z: v.x };
    // Claws in the turf, and the turf gives way.
    this.stain([c.x + v.x * 0.3, 0.021, c.z + v.z * 0.3], 0.62, DUG, 4.5);
    this.dust([c.x + v.x * 0.25, 0.05, c.z + v.z * 0.25], 9, { out: 0.6, up: 0.9, dir: { x: -v.x, z: -v.z }, lean: 0.5, size: 0.48, life: 0.75, spread: 0.2 });
    for (const k of [-0.28, 0, 0.28]) {
      this.earth([lip[0] + side.x * k, 0, lip[2] + side.z * k], 5, { out: 0.35, up: 1.6, dir: v, lean: this.r(0.5, 1), size: 0.085, delay: 0.04 + Math.abs(k) * 0.4, floor: DITCH_Y, life: 1.7 });
      this.dust([lip[0] + side.x * k, -0.1, lip[2] + side.z * k], 3, { out: 0.2, up: -0.5, dir: v, lean: 0.5, size: 0.42, life: 0.9, delay: 0.08 });
    }
    this.flutter(['quill'], [GRASS, TURF], [lip[0], 0.06, lip[2]], 12, { out: 0.8, up: 2, dir: v, lean: 0.4, size: 0.2, g: 5, life: 1.2, floor: DITCH_Y });
    // The brambles take delivery.
    const { t, out } = brambleLanding(-DITCH_Y);
    const pit: V3 = [c.x + v.x * out, DITCH_Y + 0.15, c.z + v.z * out];
    this.smack([pit[0], pit[1] + 0.3, pit[2]], 0.7, CREAM, t);
    this.flutter(['leaf', 'leafB'], BRAMBLE, pit, 30, { out: 1.5, up: 4.6, size: 0.25, delay: t, g: 5, drag: 1.1, life: 1.9, floor: DITCH_Y + 0.05, spread: 0.25, sway: 0.12 });
    this.flutter(['quill'], [hue('#a0562a', 1.2)], pit, 8, { out: 1.4, up: 3.8, size: 0.24, delay: t, g: 6, life: 1.3, floor: DITCH_Y });
    this.dust([pit[0], pit[1] + 0.1, pit[2]], 9, { out: 1.1, up: 1.5, size: 0.6, life: 0.8, delay: t, spread: 0.2, color: DUFF, end: DUFF_END });
  }

  private downThePit(at: Hex, player: PlayerId, still: boolean): void {
    const c = hexToWorld(at);
    if (still) return this.speck({ shape: 'puffA', at: [c.x, 0.2, c.z], life: STILL_SECONDS, size: [0.8, 0.8], color: DUST, frozen: 0.1 });
    // Sucked down...
    for (let i = 0, n = this.n(16); i < n; i++)
      this.speck({ shape: this.pick(PUFFS), orbit: true, at: [c.x, 0.12, c.z], v: [0.72, 0.1, 0.9], g: -1.1, turn: (i / n) * 6.28, life: 0.5, delay: (i / n) * 0.12, size: [0.36, 0.12], color: DUST, end: SOIL, fade: [0.1, 0.4] });
    this.earth([c.x, 0.05, c.z], 7, { out: 0.15, up: 1, size: 0.06, spread: 0.45, floor: -0.85, life: 1.1 });
    this.flutter(['fur'], [this.furOf(player)], [c.x, 0.3, c.z], 5, { out: 0.4, up: 1.2, size: 0.18, g: 2.5, life: 1.5, floor: -0.8 });
    // ...a held breath, then up it comes.
    const t = 0.5;
    for (let i = 0, n = this.n(18); i < n; i++) {
      const u = i / n;
      const a = i * 2.4;
      this.speck({ shape: this.pick(PUFFS), at: [c.x + Math.cos(a) * 0.12, -0.45, c.z + Math.sin(a) * 0.12], v: [Math.cos(a) * (0.35 + u * 0.7), 4.6 - u * 2.6, Math.sin(a) * (0.35 + u * 0.7)], life: this.r(0.7, 1.15), delay: t + u * 0.08, size: [0.22, this.r(0.5, 0.82)], color: DUST, end: DUST_END, g: 0.8, drag: 3.6, turn: this.r(-0.4, 0.4), fade: [0.02, 0.7] });
    }
    this.earth([c.x, -0.3, c.z], 8, { out: 0.8, up: 5, size: 0.06, delay: t, life: 1.3 });
  }

  /** Knocked out: a rolling scrap of dust with fur, leaves and stars flying out of it. */
  private tumble(at: Hex, player: PlayerId, still: boolean): void {
    const c = hexToWorld(at);
    if (still) return this.speck({ shape: 'star', at: [c.x, 0.5, c.z], life: STILL_SECONDS, size: [0.7, 0.7], color: GOLD, frozen: 0.2 });
    // The mark goes down first, so the scrap rolls over it. Water keeps no marks.
    if (this.wet(at)) this.splash(c, 16, 1.7, 0, -0.05);
    else {
      this.stain([c.x, 0.021, c.z], 0.95, DUG, 4);
      this.earth([c.x, 0.1, c.z], 6, { out: 1.4, up: 2.8, size: 0.055 });
    }
    this.smack([c.x, 0.4, c.z], 1.1, FLASH);
    // The scrap itself: big lumps rolling round one another, tightest and tallest in the middle.
    for (let i = 0, n = this.n(26); i < n; i++) {
      const ringed = i % 3;
      const big = [0.85, 0.7, 0.55][ringed] * this.r(0.85, 1.15);
      this.speck({ shape: this.pick(PUFFS), orbit: true, at: [c.x, [0.55, 0.32, 0.14][ringed], c.z], v: [0.12 + ringed * 0.16, 0.24 + ringed * 0.34, ringed % 2 ? -0.75 : 0.6], g: 0.35 - ringed * 0.12, turn: i * 2.4, spin: this.r(-1.5, 1.5), life: this.r(0.75, 1.2), delay: ringed * 0.02 + this.r(0, 0.08), size: [big * 0.5, big], color: hue('#efd2a2', 1.3), end: DUST_END, fade: [0.02, 0.55] });
    }
    this.flutter(['fur'], [this.furOf(player), this.furOf(player), hue('#f6ead2', 1.2)], [c.x, 0.4, c.z], 20, { out: 1.7, up: 3.2, size: 0.25, g: 3.4, drag: 1.7, life: 2.4, sway: 0.15, stagger: 0.35, spread: 0.2 });
    for (let i = 0, n = this.n(12); i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.speck({ shape: 'star', at: [c.x, 0.45, c.z], v: [Math.cos(a) * 2.1, this.r(1.8, 3), Math.sin(a) * 2.1], life: this.r(0.8, 1.2), delay: 0.04 + this.r(0, 0.3), size: [0.2, 0.32], color: i % 3 ? GOLD : hue('#ffffff', 1.3), g: 4.5, drag: 1.6, spin: this.r(-6, 6), fade: [0.02, 0.25] });
    }
    this.seeStars([c.x, 0.55, c.z], 5, 1.1, 0.75);
    if (!this.wet(at)) this.light([c.x, 0.7, c.z], 3, 0.35);
  }

  /** Back in the race: a shoot unfolds, and the racer drops into it. */
  private sprout(at: Hex, player: PlayerId, still: boolean): void {
    const c = hexToWorld(at);
    const color = this.seatColor(player);
    if (still) return this.ring([c.x, 0.04, c.z], [1.15, 1.15], color, STILL_SECONDS);
    for (let i = 0, n = this.high ? 11 : 7; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      const inner = i % 2;
      this.speck({ shape: 'leaf', pose: 'aim', g: -1, at: [c.x + Math.cos(a) * 0.24, 0.02, c.z + Math.sin(a) * 0.24], v: [Math.cos(a) * (inner ? 0.5 : 1), inner ? 1 : 0.55, Math.sin(a) * (inner ? 0.5 : 1)], life: 0.95, delay: i * 0.012, size: [0.05, inner ? 0.42 : 0.52], color: this.pick([hue('#6cb02c', 1.2), hue('#4c8a2a', 1.2), hue('#94c83c', 1.2)]), sway: 0.3, fade: [0.02, 0.18] });
    }
    // Light up the middle, the way the racer comes down.
    for (const [w, k] of [[0.3, 0.35], [0.1, 0.9]])
      this.ribbons.add(this.now, {
        life: 0.75,
        color: hue('#ffe08a', k),
        core: hue('#fff6d0', k),
        cover: 0,
        shape: (t, s, out) => {
          Object.assign(out, { x: c.x, y: 0.02 + s * 2.6 * smooth(0, 0.14, t), z: c.z, w: w * (1 - 0.5 * s) * (1 - smooth(0.35, 0.75, t)), a: (1 - s) * (1 - smooth(0.3, 0.75, t)), lit: 1 });
        },
      });
    this.earth([c.x, 0.03, c.z], 7, { out: 0.9, up: 2.2, size: 0.05, spread: 0.2 });
    this.motes([c.x, 0.1, c.z], 22, { out: 0.35, up: 1.5, size: 0.2, life: 1.5, spread: 0.4, stagger: 0.4 });
    // Four paws land.
    this.dust([c.x, 0.05, c.z], 9, { out: 1.2, up: 0.3, size: 0.36, life: 0.55, delay: 0.38 });
    this.flutter(['petal'], [color, BLOSSOM[0]], [c.x, 0.2, c.z], 10, { out: 1.1, up: 2.2, size: 0.16, delay: 0.36, g: 3, life: 1.7 });
    this.light([c.x, 0.8, c.z], 4, 0.6, '#ffe08a');
  }

  // ----------------------------------------------------------------- portals
  private portal(from: Hex, to: Hex, still: boolean): void {
    const tile = tileAt(this.world.board(), from);
    const base = tile?.kind === 'portal' ? tileLook(tile, from).color : '#9a5fd0';
    const color = hue(base, 1.5);
    const glow = hue(base, 3).lerp(hue('#ffffff', 2), 0.25);
    const [a, b] = [hexToWorld(from), hexToWorld(to)];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const arc = (s: number): V3 => [a.x + (b.x - a.x) * s, portalArc(s, length), a.z + (b.z - a.z) * s];
    const [leave, land] = [0.03, 0.26];
    this.ribbons.add(this.now, {
      life: still ? STILL_SECONDS : 0.95,
      frozen: still ? 0.3 : undefined,
      color,
      core: hue(base, 1.2).lerp(hue('#ffffff', 1.7), 0.6),
      cover: 0.9,
      shape: (t, s, out) => {
        const k = shotStreak(t, leave, land, 0.95);
        [out.x, out.y, out.z] = arc(k.tail + (k.head - k.tail) * s);
        out.w = 0.025 + 0.085 * Math.sin(Math.PI * clamp01(s * 0.92 + 0.04));
        out.a = k.alpha;
        out.lit = 1;
      },
    });
    if (still) return;
    for (let i = 0, n = this.n(Math.min(40, 10 + length * 5)); i < n; i++) {
      const s = (i + 0.5) / n;
      const petal = i % 3 > 0;
      this.speck({ shape: petal ? 'petal' : 'glow', pose: petal ? 'tumble' : 'face', at: arc(s), v: [this.r(-0.35, 0.35), this.r(-0.2, 0.4), this.r(-0.35, 0.35)], life: this.r(0.7, 1.4), delay: leave + (land - leave) * s, size: petal ? [0.24, 0.18] : [0.32, 0.1], color: petal ? color : glow, cover: petal ? 1 : 0.25, g: 0.7, drag: 1.4, sway: 0.1, spin: 5, floor: 0.03, fade: [0, 0.5] });
    }
    // In at one ring, out at the other: the same spiral run backwards.
    const spiral = (c: Ground, inward: boolean, delay: number) => {
      for (let i = 0, n = this.n(24); i < n; i++) {
        const arm = i % 3;
        const u = Math.floor(i / 3) / (n / 3);
        this.speck({ shape: i % 2 ? 'petal' : 'blossom', pose: 'tumble', orbit: true, at: [c.x, 0.05, c.z], v: inward ? [0.8, 0.06, 1.15] : [0.08, 0.95, 1.05], g: inward ? 0.9 : 1.15 - u * 0.5, turn: (arm / 3) * Math.PI * 2 + u * 3.4 + this.r(-0.15, 0.15), spin: 6, life: inward ? 0.6 : 1.05, delay: delay + u * 0.3, size: inward ? [0.25, 0.1] : [0.12, 0.26], color: this.pick([color, hue(base, 1.2).lerp(BLOSSOM[0], 0.55), BLOSSOM[0]]), fade: [0.05, 0.3] });
      }
      this.speck({ shape: 'spark', at: [c.x, 0.3, c.z], life: 0.32, delay, size: inward ? [0.9, 0.2] : [0.3, 1.05], color: glow, spin: 3, fade: [0, 0.6] });
      this.motes([c.x, 0.1, c.z], 12, { color: glow, out: 0.4, up: 1.3, size: 0.22, life: 1.4, delay, spread: 0.35 });
    };
    spiral(a, true, 0);
    spiral(b, false, 0.05);
    this.light([b.x, 0.7, b.z], 5, 0.5, base);
  }

  /** Hurled on by a teleporter tile: a gust of leaves from here to there. */
  private hurled(from: Hex, to: Hex, still: boolean): void {
    const [a, b] = [hexToWorld(from), hexToWorld(to)];
    if (still) return this.ring([b.x, 0.04, b.z], [1.1, 1.1], CREAM, STILL_SECONDS);
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    for (let i = 0, n = this.n(18); i < n; i++) {
      const s = i / n;
      this.speck({ shape: i % 2 ? 'leaf' : 'leafB', pose: 'tumble', at: [a.x + dx * s, 0.25 + Math.sin(s * 3.1) * 0.5, a.z + dz * s], v: [dx * 1.2, this.r(0, 0.6), dz * 1.2], life: this.r(0.6, 1.1), delay: s * 0.2, size: [0.18, 0.16], color: this.pick(LEAVES), g: 2, drag: 2.5, spin: 8, floor: 0.02, fade: [0.03, 0.3] });
    }
    this.dust([a.x, 0.06, a.z], 9, { out: 0.9, up: 0.6, size: 0.45 });
    this.landing(b, 0.12);
  }

  // ----------------------------------------------------------------- running
  private wet(h: Hex): boolean {
    const kind = tileAt(this.world.board(), h)?.kind;
    return kind === 'water' || kind === 'whirlpool';
  }

  private run(e: Extract<HexEvent, { type: 'racer-moved' }>): void {
    const [a, b] = [hexToWorld(e.from), hexToWorld(e.to)];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const back = { x: -dx, z: -dz };
    if (e.leap) {
      if (!this.wet(e.from)) this.dust([a.x, 0.05, a.z], 8, { out: 0.7, up: 0.45, dir: back, lean: 0.5, size: 0.42, life: 0.6 });
      if (!this.wet(e.to)) this.landing(b, 0.2);
      return;
    }
    const steps = this.high ? [0.08, 0.3, 0.5, 0.68, 0.84] : [0.15, 0.55];
    steps.forEach((s, i) => {
      const side = i % 2 ? 0.08 : -0.08;
      const at: V3 = [a.x + dx * s + side * dz, 0.05, a.z + dz * s - side * dx];
      const delay = reachedAt(s);
      if (this.wet(s < 0.5 ? e.from : e.to)) return; // ./water splashes for itself
      this.dust(at, 2, { out: 0.18, up: 0.45, dir: back, lean: 0.55, size: e.pushed ? 0.4 : 0.32, life: 0.6, delay, spread: 0.04 });
      this.flutter(['quill'], [GRASS, TURF], at, 2, { out: 0.4, up: 1.3, dir: back, lean: 0.5, size: 0.13, g: 5, life: 0.7, delay });
    });
  }

  /** Something heavy comes down here. */
  private landing(c: Ground, delay: number): void {
    this.dust([c.x, 0.05, c.z], 14, { out: 1.7, up: 0.4, size: 0.48, life: 0.7, delay, spread: 0.18 });
    this.flutter(['quill'], [GRASS, TURF], [c.x, 0.06, c.z], 12, { out: 1.3, up: 2, size: 0.18, g: 5.5, life: 1, delay, spread: 0.2 });
    this.earth([c.x, 0.04, c.z], 4, { out: 1, up: 1.9, size: 0.045, delay });
  }

  // ------------------------------------------------------------- celebrations
  /** Ribbons that shoot up from `c`, arch over and stream down, twisting. */
  private streamers(c: Ground, count: number, colors: readonly THREE.Color[], delay: number, power: number, life: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.r(0, 0.8);
      const out = power * this.r(0.22, 0.42);
      const up = power * this.r(0.9, 1.15);
      const phase = this.r(0, 6);
      const across = { x: -Math.sin(a), z: Math.cos(a) };
      this.ribbons.add(this.now, {
        life,
        delay,
        color: colors[i % colors.length],
        shape: (t, s, p) => {
          // The far end follows where the near end was a moment ago.
          const k = 1.5;
          const lag = Math.max(0, t - s * (0.2 + 0.2 * clamp01(t)));
          const far = (1 - Math.exp(-k * lag)) / k;
          const y = up * far - (3.4 * (lag - far)) / k;
          const wave = s * 10 + t * 5 + phase;
          const curl = Math.sin(wave) * 0.1 * smooth(0.1, 0.9, t);
          p.x = c.x + Math.cos(a) * out * far + across.x * curl;
          p.y = Math.max(0.03, 0.25 + y + Math.cos(wave) * 0.05);
          p.z = c.z + Math.sin(a) * out * far + across.z * curl;
          const turn = Math.cos(wave);
          p.w = 0.07 * (0.35 + 0.65 * Math.abs(turn)) * smooth(0, 0.08, s) * (1 - smooth(0.85, 1, s));
          p.a = 1 - smooth(life * 0.75, life, t);
          // One side in the sun, the other in its own shade.
          p.lit = turn > 0 ? 1.15 : 0.42;
        },
      });
    }
  }

  /** A fountain of flowers. `behind`: none on the camera's side, where they would cross a face. */
  private blossoms(c: Ground, count: number, delay: number, power: number, life: number, { out = power * 0.42, behind = false } = {}): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = behind ? Math.PI * (1.02 + 0.96 * (i / n)) : (i / n) * Math.PI * 2;
      const wide = i % 2 ? 1 : 0.62;
      const big = this.r(0.23, 0.33);
      this.speck({ shape: i % 4 === 3 ? 'petal' : 'blossom', pose: 'tumble', at: [c.x + Math.cos(a) * 0.42, 0.08, c.z + Math.sin(a) * 0.42], v: [Math.cos(a) * out * wide, power * this.r(0.88, 1.08) * (i % 2 ? 0.86 : 1.1), Math.sin(a) * out * wide], life: life * this.r(0.8, 1.05), delay: delay + (i % 2) * 0.05, size: [big * 0.6, big], color: BLOSSOM[i % BLOSSOM.length], g: 3.3, drag: 1.7, sway: 0.14, turn: this.r(0, 6), spin: this.r(2.5, 5) * (i % 2 ? 1 : -1), floor: 0.025 + i * 0.0007, fade: [0.01, 0.2] });
    }
  }

  /** The shout itself, in the racer's colour: petals racing outward over the grass. */
  private petalRing(c: Ground, color: THREE.Color, delay = 0, reach = 1): void {
    for (let i = 0, n = this.n(26); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.2, 0.2);
      const s = reach * this.r(2.2, 5);
      const big = this.r(0.14, 0.24);
      this.speck({ shape: 'petal', pose: i % 3 ? 'tumble' : 'fly', at: [c.x + Math.cos(a) * 0.4, 0.09, c.z + Math.sin(a) * 0.4], v: [Math.cos(a) * s, this.r(0.4, 1.5), Math.sin(a) * s], life: this.r(0.8, 1.7), delay: delay + this.r(0, 0.06), size: [big * 0.8, big], color: i % 3 ? color : BLOSSOM[3], g: 2, drag: 3.2, spin: this.r(4, 9), turn: this.r(0, 6), sway: 0.06, floor: 0.03 + i * 0.0006, fade: [0, 0.3] });
    }
  }

  private claim(player: PlayerId, still: boolean): void {
    const who = this.racer(player);
    if (!who) return;
    const c = hexToWorld(who.pos);
    const color = this.seatColor(player, 1.6);
    if (still) {
      this.ring([c.x, 0.04, c.z], [1.35, 1.35], color, STILL_SECONDS);
      return this.speck({ shape: 'blossom', at: [c.x, 1, c.z], life: STILL_SECONDS, size: [0.6, 0.6], color: BLOSSOM[0], frozen: 0.25 });
    }
    this.speck({ shape: 'spark', at: [c.x, 0.4, c.z], life: 0.36, size: [0.4, 1.3], color: hue('#ffe9a0', 1.35), spin: 1.2, fade: [0, 0.7] });
    // Out wide and low: the number on the banner is what everyone looks for.
    this.blossoms(c, 50, 0, 2.7, 2.6, { out: 2.3 });
    this.petalRing(c, color);
    this.pollen(c, 46, 0.15, 2.4);
    this.light([c.x, 0.6, c.z + 0.5], 1.6, 0.9);
  }

  /** Gold dust that goes up with the shout and hangs there. */
  private pollen(c: Ground, count: number, delay: number, life: number): void {
    this.motes([c.x, 0.3, c.z], count, { out: 2.1, up: 3.2, size: 0.19, life, delay, spread: 0.5, stagger: 0.7, g: 0.35 });
  }

  /** One second of petals coming down round and behind the winner, and the next one booked. */
  private shower(): void {
    const { rain } = this;
    if (!rain) return;
    const { c, color } = rain;
    for (let i = 0, n = this.n(80); i < n; i++) {
      const big = this.r(0.08, 0.15);
      this.speck({ shape: i % 5 ? 'petal' : 'blossom', pose: 'tumble', at: [c.x + this.r(-3, 3), this.r(1.1, 2.4), c.z + this.r(-3.6, -0.5)], v: [0.2, -0.25, 0.05], life: this.r(2.6, 3.8), delay: i / n, size: [big, big], color: i % 6 === 5 ? color : BLOSSOM[i % 4], g: 1.2, drag: 1.7, sway: 0.3, turn: this.r(0, 6), spin: this.r(2, 4), floor: 0.02 + i * 0.0003, fade: [0.08, 0.15] });
    }
    this.motes([c.x, 0.2, c.z - 0.6], 8, { out: 0.9, up: 0.6, life: 2.6, spread: 1.6, stagger: 1, size: 0.13 });
    rain.next = this.now + 1;
    if (rain.next > rain.until) this.rain = null;
  }

  /** Every flag goes up in turn, the winner's first and last, while petals rain and fireflies rise. */
  private finale(player: PlayerId, still: boolean): void {
    const who = this.racer(player);
    if (!who) return;
    const c = hexToWorld(who.pos);
    const color = this.seatColor(player, 1.6);
    if (still) {
      this.ring([c.x, 0.04, c.z], [1.6, 1.6], color, 1.2);
      for (let i = 0; i < 6; i++) this.speck({ shape: 'blossom', at: [c.x + Math.cos(i * 1.05) * 0.8, 0.9 + (i % 2) * 0.25, c.z + Math.sin(i * 1.05) * 0.8], life: 1.2, size: [0.45, 0.45], color: BLOSSOM[i % 4], turn: i, frozen: 0.25 });
      return;
    }
    this.finaleOn = true;
    const board = this.world.board();
    // Not out of a pit, where a glow would look like a prize, nor in the winner's face.
    const hexes = Object.keys(board.cells).map(parseKey).filter((h) => board.cells[hexKey(h)].kind !== 'pit' && !sameHex(h, who.pos));
    const colors = [hue('#ff7fae', 1.4), hue('#ffc848', 1.5)];
    // The winner, in light.
    this.speck({ shape: 'spark', at: [c.x, 0.45, c.z], life: 0.5, size: [0.6, 2.4], color: hue('#ffe9a0', 1.7), spin: 0.8, fade: [0, 0.7] });
    for (const [size, life, delay] of [[3.4, 2.4, 0], [2.4, FINALE_SECONDS - 0.6, 0.6]])
      this.speck({ shape: 'glow', at: [c.x, 0.6, c.z - 0.4], life, delay, size: [size * 0.6, size], color: hue('#ffb848', 0.07), cover: 0, fade: [0.12, 0.6] });
    this.petalRing(c, color, 0, 1.3);
    this.blossoms(c, 44, 0, 5.4, 3.6, { behind: true });
    this.pollen(c, 40, 0.2, 3.4);
    // The camera comes down to look the winner in the eye, so the thick of it is around and behind:
    // two fountains at the winner's shoulders, and petals raining from overhead until the end.
    for (const [x, t] of [[-1.15, 1.1], [1.15, 1.45], [0, 2.6]]) {
      const at = { x: c.x + x, z: c.z - 1.3 };
      this.blossoms(at, 24, t, 5, 2.8, { behind: true });
      this.streamers(at, this.high ? 3 : 1, colors, t, 5.6, 2.3);
    }
    this.rain = { c, color, next: this.now + 0.4, until: this.now + RAIN_SECONDS };
    const others = hexes.filter((h) => flagAt(board, h) !== null).sort((p, q) => (flagAt(board, p) ?? 0) - (flagAt(board, q) ?? 0));
    finaleBursts(others.length + 1).forEach((t, i) => {
      // The last word is the winner's.
      const at = i < others.length ? hexToWorld(others[i]) : c;
      this.blossoms(at, 26, t, 4.8, 2.8, { behind: at === c });
      if (at !== c) this.streamers(at, this.high ? 4 : 2, colors, t, 5.8, 2.3);
      this.motes([at.x, 0.4, at.z], 18, { out: 1.6, up: 2.8, life: 2.2, delay: t, size: 0.2 });
    });
    for (let i = 0, n = this.n(80); i < n; i++) {
      const h = hexToWorld(hexes[Math.floor((i / n) * hexes.length)]);
      const big = this.r(0.2, 0.34);
      this.speck({ shape: 'glow', at: [h.x + this.r(-0.4, 0.4), 0.05, h.z + this.r(-0.4, 0.4)], v: [0, this.r(0.35, 0.85), 0], life: this.r(2.2, 3.4), delay: this.r(0.2, 1.7), size: [big, big * 0.7], color: hue('#ffe07a', 2.8), cover: 0.2, drag: 0.2, sway: 0.3, fade: [0.2, 0.4] });
    }
    // Behind, as a rim: the sun is already full on that face.
    this.light([c.x, 0.8, c.z - 0.8], 1.1, FINALE_SECONDS, '#ffbe62');
  }

  // --------------------------------------------------------------- the switch
  /** Show what `e` did. `still`: reduced motion, one quiet mark. */
  play(e: HexEvent, still: boolean): void {
    if (e.type === 'register-started' || (e.type === 'turn-started' && this.finaleOn)) {
      // Skipped back out of a finale: what has not gone up yet never does.
      this.finaleOn = false;
      for (const p of [this.specks, this.ribbons, this.clods]) p?.cancelPending(this.now);
    }
    const seed = 'at' in e ? e.at : 'player' in e ? this.racer(e.player)?.pos : undefined;
    if (e.type !== 'game-won' && e.type !== 'turn-ended') this.rain = null;
    this.d = dice(e.type.length, seed?.q ?? 0, seed?.r ?? 0);
    switch (e.type) {
      case 'laser-fired':
        return this.shot(e, still);
      case 'damage':
        return this.hurt(e, still);
      case 'repair':
        return this.mend(e.player, still);
      case 'racer-moved':
        return still ? undefined : this.run(e);
      case 'racer-blocked':
        return this.blocked(e.at, e.dir, still);
      case 'conveyor-bumped':
        for (const r of bumpRingRiders(e)) {
          const [a, b] = [hexToWorld(r.from), hexToWorld(r.to)];
          if (e.reason === 'clash') this.met(b.x, b.z, still);
          else this.met((a.x + b.x) / 2, (a.z + b.z) / 2, still);
        }
        return;
      case 'pusher-fired':
        return this.thump(e.at, e.dir, still);
      case 'crusher-crushed':
        return this.slam(e.at, still);
      case 'racer-teleported':
        return e.via === 'portal' ? this.portal(e.from, e.to, still) : this.hurled(e.from, e.to, still);
      case 'repulsed': {
        const c = hexToWorld(e.from);
        if (still) return this.ring([c.x, 0.04, c.z], [1.1, 1.1], CREAM, STILL_SECONDS);
        this.smack([c.x, 0.3, c.z], 0.6, FLASH);
        return this.landing(c, 0);
      }
      case 'racer-fell':
        return e.cause === 'pit' ? this.downThePit(e.at, e.player, still) : this.overTheEdge(e.at, this.racer(e.player)?.facing, still);
      case 'racer-destroyed':
        return this.tumble(e.at, e.player, still);
      case 'racer-respawned':
        return this.sprout(e.pos, e.player, still);
      case 'checkpoint-claimed':
        return this.claim(e.player, still);
      case 'game-won':
        return this.finale(e.player, still);
      default:
    }
  }

  /** True while anything is in the air. */
  step(dt: number): boolean {
    this.now += dt;
    if (this.lamp && this.lampAge < this.lampLife) {
      this.lampAge += dt;
      const u = clamp01(this.lampAge / this.lampLife);
      this.lamp.intensity = this.lampPeak * smooth(0, 0.08, u) * (1 - u) ** 1.5;
    }
    const specks = this.specks.step(this.now);
    const ribbons = this.ribbons.step(this.now);
    const clods = this.clods?.step(this.now, dt) ?? false;
    if (this.rain && this.now >= this.rain.next) this.shower();
    const busy = specks || ribbons || clods || this.rain !== null;
    if (!busy) this.now = 0; // keeps the shader's clock small, and so exact
    return busy;
  }

  reset(): void {
    this.specks.clear();
    this.ribbons.clear();
    this.clods?.clear();
    this.now = 0;
    this.rain = null;
    this.lampAge = this.lampLife;
    if (this.lamp) this.lamp.intensity = 0;
  }

  dispose(): void {
    this.specks.dispose();
    this.ribbons.dispose();
    this.clods?.dispose();
    this.lamp?.dispose();
  }
}
