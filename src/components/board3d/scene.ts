// The imperative three.js side of the 3D board. React owns the <canvas>;
// everything below this line is plain three.js driven by a VisualState.
//
// This module is the lazy boundary: Board3D reaches it through
// `await import('./scene')`, and it is the only place that imports `three`
// statically — so the lobby, editor, rules and gallery never download it.
//
// Render-on-demand: the rAF loop runs only while something is actually
// moving (robot eases, the camera, scrolling belts). An idle board costs one
// frame and then nothing.

import * as THREE from 'three';
import { createArena, screenCorners } from './arena';
import { hallEnvironment } from './hallEnv';
import { detectQuality, QUALITY, qualityPinned } from './quality';
import { FrameGovernor } from './frameGovernor';
import type { BoardDef, Direction, EngineEvent, EventLog, PlayerId, Position } from '../../engine';
import type { RobotVisual, VisualState } from '../replay/visualState';
import { samePos } from '../../engine'; // #8405
import { stackIndex } from '../replay/stacking'; // #8405
import { logFlowEvent } from '../../services/telemetry';
import {
  getFocusPlayer,
  getViewTarget,
  setViewTarget,
  getView,
  resetView,
  setView,
  subscribe,
} from '../../services/viewSettings';
import { buildBoard, laserMuzzle, type BoardMeshes } from './boardMesh';
import { CameraDirector, cellCentre, cellShot, HERO_TILT, ROBOT_RADIUS } from './camera';
import { attachViewControls } from './controls';
import {
  LOOKAHEAD,
  lookaheadWindow,
  MIN_RADIUS,
  planShot,
  REEL_RADIUS,
  shouldReplace,
  type DirectorContext,
  type Shot,
} from './directorMath';
import {
  BEAM_OVERSHOOT,
  clamp01,
  DIR_STEP,
  edgeFallDir,
  shaftFall,
  projectToViewport,
  robotMuzzle,
  ROBOT_MUZZLE,
  segment,
  vecToDir,
} from './effectMath';
import { EffectField } from './effects';
import { createElementAnimator, type ElementKind } from './elementAnim';
import {
  FLAME_SECONDS,
  KEY_REST,
  flameScale,
  nudgeLight,
  startNudge,
  stepNudge,
  type Nudge,
} from './lightMath';
import { loadChassis, RobotRig, SEAT_COLORS } from './robots';
import { colourOf } from '../../online/robotColours';
import { loadTileKit } from './tileKit';
import { createPhaseMarks } from './phaseMarks';
import { createLaserLines } from './laserLines';
import { ParticleField } from './particles';
import { playFrameFor, registerPath } from './derbyFraming';
import { framed, frameFor, planFrame, roomy, type Frame } from './playCamera';
import { Burns, Wreckage } from './aftermath';
import { Heft, overPit, shovedAlong } from './heft';
import { buildAstra } from './astra';
import { Beacon } from './beacon';
import { loadDeckPlates } from './surfaces';
import { dressRobot, oneCoat, ROBOT_SCALE, SMOKES_AT, SPARKS_AT, type RobotDress } from './robotDress';
import { classicPhasePieces, liveRegister } from '../board/phaseTimed';
import type { FollowMode } from './viewMath';
import { PARTY_SECONDS, victoryPose } from './flourishMath';
import { ghostCoversRobot, type GhostMark } from '../board/ghosts';
import { bumpRingRiders } from '../replay/eventPresentation';

interface GhostSlot {
  rig: RobotRig;
  badge: THREE.Sprite;
  /** Label the badge texture was drawn for, so it redraws only on change. */
  key: string;
}

/** World height of a ghost's register badge, and where it floats. */
const GHOST_BADGE_SIZE = 0.34;
const GHOST_BADGE_HEIGHT = 0.95;
/** Just above the floor and belt chevrons, under the robots. */
const GHOST_TRAIL_HEIGHT = 0.08;

/** A pill with the register number(s): dark for a live ghost, red + ✕ for the death square. */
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

export interface BoardSceneInput {
  board: BoardDef;
  visual: VisualState;
  currentEvent?: EngineEvent | null;
  /** Programming preview: one translucent, register-numbered ghost per square. */
  ghosts?: { marks: GhostMark[]; seat: number; trail: Position[] };
  /**
   * Replay look-ahead: the whole turn's log and the replay cursor. Optional —
   * the live views (programming, online) have no future to look at and simply
   * don't pass them, which leaves the director reacting to `currentEvent`
   * alone, exactly as it should there.
   *
   * This is the whole reason the 3D-5 director can be still when the laser
   * fires instead of setting off toward it as the beam ends. See
   * ./directorMath's header.
   */
  events?: EventLog;
  /** Events already applied. `events[cursor - 1]` is what is on screen. */
  cursor?: number;
  /**
   * Present only while a HighlightReel is driving this board (Phase 3D-6).
   *
   * It buys the two things a reel may do and the live camera may not. FRAME
   * TIGHT: the live camera is obliged to keep everyone's robot findable, a reel
   * is not, and that single freedom is why reels are a separate thing rather
   * than a camera mode. HARD CUT: when `beat` changes the camera does not ease,
   * it cuts — legitimate only because the reel's beat counter ticks over on the
   * same frame and cues it.
   *
   * `until` is the beat's exclusive end. Without it the look-ahead would reach
   * past the beat and frame an event the reel is never going to show — which,
   * at a beat that ends on a destruction, means drifting off the climax.
   */
  reel?: { beat: number; until: number };
}

/** Where a robot's speech bubble should sit, in CSS pixels over the canvas. */
export interface BubbleAnchor {
  player: PlayerId;
  x: number;
  y: number;
  visible: boolean;
}

export interface BoardSceneHooks {
  /**
   * Called on every rendered frame with a bubble anchor per robot. The array is
   * REUSED between calls, so read it synchronously — Board3D writes the numbers
   * straight onto DOM refs and never puts them in React state.
   */
  onAnchors?(anchors: BubbleAnchor[]): void;
}

export interface BoardScene {
  update(input: BoardSceneInput): void;
  dispose(): void;
  /**
   * Verification hooks for the spike. `probe` reports where each rig actually
   * ended up in world space (not what it was told), so Playwright can check
   * robots land on the right cells — and, since 3D-4, that none is left
   * airborne (`height` > 0) or invisible after a backwards scrub. `settled` is
   * false while anything is still easing or any effect is running, which is what
   * a screenshot should wait for.
   *
   * 3D-5 adds `screen`: the same rig projected to canvas CSS pixels, with
   * `onScreen` false once it leaves the canvas. That is how the south-rim fall
   * is checked — "did the robot stay in the picture" is a question about pixels,
   * and answering it from a screenshot is exactly the eyeballing the rim
   * overhang was added to stop.
   */
  probe(): {
    player: PlayerId;
    x: number;
    y: number;
    height: number;
    visible: boolean;
    screen: { x: number; y: number; onScreen: boolean };
    /**
     * 47 adds `parts`: the `anim_*` groups this rig resolved out of its .glb,
     * with the mesh count each costs. A part that didn't resolve is invisible
     * as a bug — the chassis simply goes back to being the static model it was
     * — so "did the animation art land" has to be askable by name.
     */
    parts: { name: string; meshes: number }[];
  }[];
  settled(): boolean;
  /**
   * The live camera state, so a Playwright drag can assert the camera moved
   * rather than trusting a screenshot. `subject` is in board coordinates and is
   * clamped to keep the framing over the board (with 3D-5's rim overhang), so
   * near an edge it lags the shot's centre by design.
   *
   * `shot` is what the director decided and `cuts` counts how many times it has
   * re-aimed since the scene started — the number this phase exists to bring
   * down, and the one worth asserting on because a screenshot cannot show it.
   *
   * 3D-6 adds `hardCuts`: of those re-aims, how many were CUTS rather than
   * eases. It is zero for the whole of a normal replay and equal to the beat
   * count in a reel, which is the only honest way to check "cuts only on a
   * beat boundary" — `cuts` alone counts both kinds and cannot tell them apart.
   *
   * 49 adds `flourishYaw` and `fov`, the two additive layers. Neither shows up
   * in `yaw` or in `cuts` BY DESIGN — the win sweep is not the player's
   * viewpoint and is not a re-aim — so without these a probe would report a
   * dead-still camera through the entire victory lap.
   */
  view(): {
    yaw: number;
    tilt: number;
    zoom: number;
    follow: FollowMode;
    subject: { x: number; y: number };
    shot: Shot | null;
    cuts: number;
    hardCuts: number;
    /** Degrees of win sweep on top of `yaw`. 0 unless a win is playing. */
    flourishYaw: number;
    /** The LIVE field of view — widened while the director is whipping. */
    fov: number;
  };
  /**
   * What the last rendered frame actually cost, straight off `renderer.info`.
   *
   * There is no other way to check the merge budget from outside: robots.ts
   * holds its animated sub-parts OUT of the by-material merge, and "did that
   * stay at ~3-4 draw calls a robot" is a question a screenshot cannot answer.
   * Since #8435 it covers the whole frame: shadow map, scene and every
   * post-processing pass, so it reads higher than numbers quoted before then.
   *
   * 48 adds `stolen`: how many times an effect has been cut short because every
   * slot in its pool was busy. It is a VISIBLE glitch and it is invisible in a
   * screenshot — the effect that disappears is the one you weren't looking at —
   * so the pool sizes are only justified by this staying at 0 over a whole game.
   */
  stats(): { calls: number; triangles: number; stolen: number };
  /** The board square under a viewport point (ray onto the deck plane), or null (#16450). */
  cellAt(clientX: number, clientY: number): Position | null;
}

const DANGER = 0xf25c54;
/** Longest a frame may advance the eases — a backgrounded tab must not jump. */
const MAX_DT = 0.05;
/** The key is one big lamp over the deck: its pool falls off to the corners. */
const KEY_ANGLE = 0.56;
/** The deck plates are darker than the lightMath numbers were tuned for. */
const KEY_GAIN = 2.35;
/** Share of the big lamp that goes off for the winner. */
const DIM_KEY = 0.72;
/** How strongly everything mirrors the hall. */
const HALL_LIGHT = 0.55;
/** Seconds between handfuls of paper over the winner. */
const SHOWER_EVERY = 0.25;
/** Seconds from the start of a pit fall to the lava. */
const SPLASH_AFTER = 0.24;
/** How close the play camera comes to the champion. */
const WIN_DISTANCE = 10;
/**
 * Seconds a beam spends fat and bright before settling to its steady width.
 * NUDGES.laser in ./lightMath is deliberately the same number — the beam's
 * flare and the key light's pulse have to read as one flash.
 */
const BEAM_PUNCH = 0.14;
/**
 * The pose a reduced-motion flamer flame holds instead of animating. The same
 * 0.35 of its life EffectField freezes its rings at, so every Phase 48 beat
 * has a still pose and they all pick it at the same point in the curve.
 */
const FLAME_STILL_SCALE = flameScale(FLAME_SECONDS * 0.35);
/** Tiles above the chassis a speech bubble is anchored. */
const BUBBLE_HEIGHT = 0.95;
/**
 * Pixels a bubble anchor is kept inside the canvas so the bubble isn't cut off.
 * The bubble hangs upward from its anchor and is centred on it, so x has to
 * cover half its width and y only its height.
 *
 * Half-width, not a constant: index.css caps a bubble at `min(11rem, 34%)` of
 * the canvas, so on a phone the clamp has to shrink with it or bubbles are held
 * so far from the rim that they detach from their robots.
 */
const BUBBLE_MARGIN_MAX_X = 96;
const BUBBLE_MARGIN_Y = 34;
function bubbleMargin(width: number): { x: number; y: number } {
  return { x: Math.min(BUBBLE_MARGIN_MAX_X, width * 0.19), y: BUBBLE_MARGIN_Y };
}
/** Local axis of the beam cylinder, which is built lying along +X. */
const BEAM_AXIS = new THREE.Vector3(1, 0, 0);
const WHITE = new THREE.Color(0xffffff);

// Queried on every update now that the director consults it too, so hold the
// MediaQueryList rather than building one each time.
const REDUCED_MOTION =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

/**
 * Boards that have already had their opening flyover on this page (#7970 R4b).
 * Module-level so it survives the screen remounts between programming, replay
 * and the next turn: the swoop is a "here is the board" moment, once, not a
 * tax on every turn.
 */
const flownBoards = new Set<string>();

/**
 * Steps the picture down on a device that can't keep up (#8417). Module-level
 * for the same reason: a slow phone finds its level once, not every turn.
 */
const governor = new FrameGovernor();

function prefersReducedMotion(): boolean {
  return REDUCED_MOTION?.matches ?? false;
}

// POST-PROCESSING is ./post, on the 'high' tier only and behind its own dynamic
// import. Phase 48 measured bloom and turned it down; that file's header says
// what each objection was and how it is answered now.

export async function createBoardScene(
  canvas: HTMLCanvasElement,
  first: BoardSceneInput,
  hooks: BoardSceneHooks = {},
): Promise<BoardScene> {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });

  // Context-loss alarm. b99ef67 leaked contexts for three phases before anyone
  // noticed, because the browser's answer to exceeding its ~16-context cap is
  // to evict the oldest and console.warn — no throw, so window.onerror never
  // fires and Board3D's mount-time catch is long past. This listener is the
  // only signal that names it. `deliberate` is load-bearing, not decoration:
  // our own forceContextLoss() below fires this on EVERY unmount, so without
  // the flag the event is 100% noise. An eviction is a loss we did not ask for.
  let teardown = false;
  canvas.addEventListener('webglcontextlost', (event) => {
    // Preventing the default is what lets a context be restored at all; only
    // worth asking for when we did not throw this one away on purpose.
    if (!teardown) event.preventDefault();
    logFlowEvent('webgl-context-lost', { deliberate: teardown });
  });
  canvas.addEventListener('webglcontextrestored', () => {
    logFlowEvent('webgl-context-restored');
  });
  // Every pass and the shadow map count toward one frame's cost; see stats().
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Glow-up G1 (#7555): a touch brighter overall; the deck still reads darker
  // than the hazard yellow and the belt arrows.
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  // PCFSoftShadowMap is deprecated in r185 and silently falls back to PCF.
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();

  // Metal parts render black without something to reflect: the hall (./hallEnv).
  const envRT = hallEnvironment(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = HALL_LIGHT;

  // One hard key, very little fill: what the lamps miss goes dark, and the
  // reflections above are what keeps it from going black.
  scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x3a1c10, 0.16));
  const key = new THREE.SpotLight(KEY_REST.color, KEY_REST.intensity * KEY_GAIN, 0, KEY_ANGLE, 0.85, 0);
  key.castShadow = governor.step.shadows;
  // #7970: TV and desktop get a bigger, softer shadow; phones are unchanged.
  const quality = detectQuality();
  const tier = QUALITY[quality];
  const arena = createArena(quality);
  scene.add(arena.group);
  key.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);
  key.shadow.radius = tier.shadowRadius;
  key.shadow.bias = -0.0015;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x9fdcff, 2.1);
  scene.add(rim, rim.target);

  // A thin hot wire in a faint sheath: it must never hide the robots it crosses.
  const beamGeom = new THREE.CylinderGeometry(0.024, 0.024, 1, 8).rotateZ(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: DANGER,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beam = new THREE.Mesh(beamGeom, beamMat);
  beam.visible = false;
  const sheathGeom = new THREE.CylinderGeometry(0.075, 0.075, 1, 12).rotateZ(Math.PI / 2);
  const sheathMat = beamMat.clone();
  beam.add(new THREE.Mesh(sheathGeom, sheathMat));
  scene.add(beam);

  // Every transient effect lives under one group, pooled and hidden rather than
  // allocated per event. See ./effects.ts.
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const effects = new EffectField(fxGroup);
  const particles = new ParticleField();
  scene.add(particles.group);
  const burns = new Burns();
  const wreckage = new Wreckage((x, z) => (board.tiles[Math.floor(z)]?.[Math.floor(x)]?.kind ?? 'pit') !== 'pit');
  const beacon = new Beacon();
  scene.add(burns.mesh, wreckage.group, beacon.mesh);
  /** One lamp, thrown at whatever just went off. A light per pixel, so not on phones. */
  const flare = quality === 'high' ? new THREE.PointLight(0xffa860, 0, 9, 1.5) : null;
  if (flare) scene.add(flare);

  // Both fetches are in flight together: the kit is one file, and the board
  // can't be built until it has resolved either way.
  const [chassis, kit, postModule, plates] = await Promise.all([
    loadChassis(),
    loadTileKit(),
    // No finishing pass is a plainer picture, never a missing board.
    quality === 'high' && governor.step.post ? import('./post').catch(() => null) : null,
    quality === 'high' ? loadDeckPlates() : null,
  ]);

  let board = first.board;
  /** The last board object handed in; often a fresh copy of `board` (see update). */
  let boardSeen = board;
  let meshes: BoardMeshes = buildBoard(board, kit, quality, plates);
  scene.add(meshes.group);
  /** Register badges + armed rings on phase-timed pieces (#16452). */
  const marksFor = (b: BoardDef) =>
    createPhaseMarks(classicPhasePieces(b).map((p) => ({ x: p.at.x + 0.5, z: p.at.y + 0.5, registers: p.registers })));
  let phaseMarks = marksFor(board);
  let laserLines = createLaserLines(board);
  scene.add(laserLines.group);
  scene.add(phaseMarks.group);

  const director = new CameraDirector(board, aspect());
  // Every square of the board in frame, front row included, on any screen shape.
  director.setExactFit(true);
  let post = postModule?.createPost(renderer, scene, director.camera, { ao: { sharedDepth: true } }) ?? null;
  const pinned = qualityPinned();
  const rigs = new Map<PlayerId, RobotRig>();
  const dresses = new Map<PlayerId, RobotDress>();
  const hefts = new Map<PlayerId, Heft>();
  /** Preview ghosts, pooled by index; all rebuilt when the seat changes. */
  let ghostSlots: GhostSlot[] = [];
  let ghostSeat = -1;
  /** Dashed route through the ghosts, rebuilt only when the route changes. */
  let ghostTrail: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial> | null = null;
  let ghostTrailKey = '';
  function dropTrail(): void {
    if (!ghostTrail) return;
    scene.remove(ghostTrail);
    ghostTrail.geometry.dispose();
    ghostTrail.material.dispose();
    ghostTrail = null;
  }
  function dropGhost(g: GhostSlot): void {
    scene.remove(g.rig.object, g.badge);
    g.rig.dispose();
    g.badge.material.map?.dispose();
    g.badge.material.dispose();
  }
  let lastEvent: EngineEvent | null | undefined;
  let settled = false;
  /** Last input seen, so the follow rule can be re-applied on a mode change. */
  let current = first;
  /** Seconds since the beam appeared, or -1 when there is no beam. */
  let beamAge = -1;
  /**
   * The key light's current reaction, or null when it is at rest.
   *
   * ONE slot, newest wins. Events arrive one at a time from the replay clock,
   * so there is never a second reaction that wants to be blended with this one
   * — and a queue would mean a burst of damage in one register kept the board
   * flickering after the register had visibly ended.
   */
  let nudge: Nudge | null = null;
  /** The flamer currently flaring, and how far into its burst it is. */
  let flame: { pos: Position; t: number } | null = null;
  /** The winner's dance: who, and how far into it. */
  let party: { player: PlayerId; t: number } | null = null;
  /** How far the hall has dimmed for the winner, 0 to 1. */
  let dimmed = 0;
  /** A robot on its way down a pit, and the seconds until it hits the lava. */
  let splash: { at: Position; wait: number } | null = null;
  /** Scratch, so dispatching an event allocates nothing. */
  const tmpPos = new THREE.Vector3();
  const tmpTo = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  function aspect(): number {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    return w / h;
  }

  function aimLights(): void {
    const span = Math.max(board.width, board.height);
    const cx = board.width / 2;
    const cz = board.height / 2;
    key.target.position.set(cx, 0, cz);
    // #7970: lower than the old 1.15 so pieces throw readable shadows.
    key.position.set(cx - span * 0.6, span * 1.02, cz + span * 0.5);
    key.shadow.camera.near = span * 0.4;
    key.shadow.camera.far = span * 2.2;
    key.shadow.camera.updateProjectionMatrix();
    rim.target.position.set(cx, 0, cz);
    rim.position.set(cx + span * 0.7, span * 0.24, cz - span * 0.9);
    arena.fit(board.width, board.height);
  }
  aimLights();

  /**
   * The opening flyover (#7970 R4b), once per board per page. Called after the
   * init `director.snap()` (which would otherwise cancel it before the first
   * frame) and after an in-scene board switch.
   */
  function flyIfNew(): void {
    if (prefersReducedMotion() || flownBoards.has(board.name)) return;
    flownBoards.add(board.name);
    director.introFlyover();
    requestFrame();
  }

  function rebuildBoard(next: BoardDef): void {
    // The checkpoint flare borrows the board's own ring geometry, which is about
    // to be disposed — and the flame flare holds an instance index into a mesh
    // that is about to stop existing.
    effects.reset();
    flame = null;
    scene.remove(meshes.group);
    meshes.dispose();
    board = next;
    meshes = buildBoard(board, kit, quality, plates);
    scene.add(meshes.group);
    scene.remove(phaseMarks.group);
    phaseMarks.dispose();
    phaseMarks = marksFor(board);
    scene.add(phaseMarks.group);
    scene.remove(laserLines.group);
    laserLines.dispose();
    laserLines = createLaserLines(board);
    scene.add(laserLines.group);
    director.setBoard(board);
    aimLights();
  }

  /** Chassis ready for a dressed robot, built once per look. */
  const coats = new Map<number, THREE.Group | null>();
  function coated(look: number): THREE.Group | null {
    const plain = chassis[look % chassis.length] ?? null;
    if (!coats.has(look)) coats.set(look, plain && oneCoat(plain, look));
    return coats.get(look) ?? null;
  }

  function rigFor(r: RobotVisual, seat: number): RobotRig {
    let rig = rigs.get(r.player);
    if (!rig) {
      // The player's own robot (#8411): bot and colour follow what they were dealt.
      const look = colourOf(r, seat);
      rig = new RobotRig(coated(look), look);
      rigs.set(r.player, rig);
      dresses.set(r.player, dressRobot(rig.object, look));
      rig.pitPose = shaftFall;
      hefts.set(r.player, new Heft(rig.object, rig.object.children[0]));
      scene.add(rig.object);
      rig.setTarget(r.pos, r.facing);
      rig.snap();
    }
    return rig;
  }

  /** A bot in separate, charred parts for ./aftermath to throw about. Built once per look. */
  const broken = new Map<number, THREE.Object3D>();
  function brokenBot(look: number): THREE.Object3D {
    let bot = broken.get(look);
    if (!bot) {
      bot = new THREE.Group().add(buildAstra(look, SEAT_COLORS[look % SEAT_COLORS.length]));
      bot.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m?.isMeshStandardMaterial || m.userData.charred) return;
        m.userData.charred = true;
        m.color.multiplyScalar(0.6);
        m.emissiveIntensity = 0;
        m.roughness = 0.7;
      });
      broken.set(look, bot);
    }
    return bot;
  }

  // --------------------------------------------------------------- lasers
  /** A player's robot colour index (#8411: dealt, else their seat's). */
  function colourOfPlayer(player: PlayerId | undefined): number {
    if (!player) return 0;
    const i = current.visual.robots.findIndex((r) => r.player === player);
    return i < 0 ? 0 : colourOf(current.visual.robots[i], i);
  }

  function facingOf(player: PlayerId | undefined): Direction | null {
    if (!player) return null;
    return current.visual.robots.find((r) => r.player === player)?.facing ?? null;
  }

  /**
   * The beam, from the real muzzle to whatever stopped it.
   *
   * Board shots start at `laserMuzzle()` — the same function that placed the
   * modelled `laser_lens`, so the beam cannot drift off the emitter — and stay
   * --danger red. Robot shots start at the shooter rig's chassis muzzle and take
   * the shooter's seat colour, so you can see who fired.
   */
  function updateBeam(e: EngineEvent | null | undefined): void {
    if (!e || e.type !== 'laser-fired' || e.path.length === 0) {
      beam.visible = false;
      beamAge = -1;
      return;
    }
    const first = e.path[0];
    const last = e.path[e.path.length - 1];
    // The path names the direction, unless the beam never left its own cell.
    let dir =
      e.path.length >= 2 ? vecToDir(e.path[1].x - first.x, e.path[1].y - first.y) : null;

    const from = new THREE.Vector3();
    let color = DANGER;
    if (e.source === 'board') {
      const onCell = board.lasers.filter((l) => l.pos.x === first.x && l.pos.y === first.y);
      const emitter = onCell.find((l) => !dir || l.facing === dir) ?? onCell[0];
      dir ??= emitter?.facing ?? null;
      if (emitter) from.copy(laserMuzzle(emitter));
      else cellCentre(first, from).setY(ROBOT_MUZZLE.height);
    } else {
      color = SEAT_COLORS[colourOfPlayer(e.shooter) % SEAT_COLORS.length];
      const facing = facingOf(e.shooter) ?? dir ?? 'N';
      dir ??= facing;
      // The rig's LIVE position, not the cell centre: mid-ease the muzzle is
      // wherever the chassis has actually got to.
      const rig = e.shooter ? rigs.get(e.shooter) : undefined;
      const at = rig
        ? { x: rig.object.position.x, z: rig.object.position.z }
        : { x: first.x + 0.5, z: first.y + 0.5 };
      const m = robotMuzzle(at, facing);
      from.set(m.x, m.y, m.z);
    }

    const to = new THREE.Vector3(last.x + 0.5, from.y, last.y + 0.5);
    if (e.hit) {
      // End on the victim's turret line, and at where the victim actually is.
      const victim = rigs.get(e.hit);
      if (victim) {
        to.x = victim.object.position.x;
        to.z = victim.object.position.z;
      }
      to.y = ROBOT_MUZZLE.height;
    } else if (dir) {
      // Nothing stopped it: carry on out of the last cell.
      to.x += DIR_STEP[dir].x * BEAM_OVERSHOOT;
      to.z += DIR_STEP[dir].z * BEAM_OVERSHOOT;
    }

    const s = segment(from, to);
    beam.position.set(s.mid.x, s.mid.y, s.mid.z);
    beam.scale.set(Math.max(s.length, 0.01), 1, 1);
    beam.quaternion.setFromUnitVectors(BEAM_AXIS, tmpDir.set(s.dir.x, s.dir.y, s.dir.z));
    // Hotter than white where ./post is there to make it glow.
    // The wire is nearly white; the sheath carries whose shot it was.
    beamMat.color.setHex(color).lerp(WHITE, 0.55).multiplyScalar(post ? 2.4 : 1);
    sheathMat.color.setHex(color);
    beam.visible = true;
    beamAge = 0;
    flash(from, color, 5);
    if (!prefersReducedMotion()) {
      if (e.hit) hefts.get(e.hit)?.jolt(s.dir, e.source === 'robot' ? 1 : 0.8);
      if (e.source === 'robot' && e.shooter) hefts.get(e.shooter)?.jolt({ x: -s.dir.x, z: -s.dir.z }, 0.6);
    }
    if (e.hit) {
      effects.impact(to);
      particles.strike(to, { x: -s.dir.x, z: -s.dir.z });
      // Scored into the deck just past whoever was hit.
      burns.add(tmpPos.set(to.x + s.dir.x * 0.42, 0, to.z + s.dir.z * 0.42), 0.62, 1, s.dir);
      flash(to, color, 9);
    }
  }

  /** Light the deck round `at` for a moment (see stepFlare). */
  function flash(at: THREE.Vector3, color: number, intensity: number, y = 0.9): void {
    if (!flare || prefersReducedMotion()) return;
    flare.position.set(at.x, y, at.z);
    flare.color.setHex(color);
    flare.intensity = intensity;
  }

  /** The cell carrying checkpoint `n`, so a claim can flare the right ring. */
  function checkpointCell(n: number): Position | null {
    for (let y = 0; y < board.height; y++) {
      for (let x = 0; x < board.width; x++) {
        const tile = board.tiles[y][x];
        if (tile.kind === 'checkpoint' && tile.n === n) return { x, y };
      }
    }
    return board.flags?.find((f) => f.n === n)?.pos ?? null;
  }

  /**
   * One new event -> its visible consequence on the board.
   *
   * Effects have FIXED durations sized to ReplayPlayer's eventDuration budget:
   * nothing here can make the replay clock wait, because `eventDuration` is
   * shared with the DOM board and Board3D has to stay a drop-in swap. Rig
   * animations are force-finished by the caller when the next event arrives;
   * world-space effects are all shorter than their event's 1x budget and simply
   * expire.
   *
   * Deliberately absent: card-revealed, register-locked, register-unlocked,
   * life-lost, player-eliminated, turn-* and register-started. They have no
   * place on the board — the caption, the register strip and the player strip
   * show them.
   */
  function dispatch(e: EngineEvent | null | undefined, still: boolean): void {
    updateBeam(e);
    if (!e) return;
    switch (e.type) {
      case 'damage': {
        rigs.get(e.player)?.hit();
        if (!still) nudge = startNudge('damage');
        // `damage` carries no position — the robot's own cell is where it was
        // hurt, and for the environmental sources it is also the hazard's cell.
        const hurt = current.visual.robots.find((r) => r.player === e.player);
        if (hurt && e.source) {
          effects.hazardPulse(cellCentre(hurt.pos, tmpPos), e.source);
          if (e.source === 'flamer') startFlame(hurt.pos);
        }
        break;
      }
      case 'laser-fired':
        // Only when a beam actually appeared: a zero-length path draws nothing,
        // and a key pulse with no beam under it reads as a dropped frame.
        if (!still && e.path.length) nudge = startNudge('laser');
        break;
      case 'repair': {
        const fixed = current.visual.robots.find((r) => r.player === e.player);
        if (fixed) effects.repair(cellCentre(fixed.pos, tmpPos));
        break;
      }
      case 'robot-moved':
        // #7970: dust off a driven step (a push gets the pusher's own beat).
        if (!still && e.pushed) {
          const way = { x: Math.sign(e.to.x - e.from.x), z: Math.sign(e.to.y - e.from.y) };
          hefts.get(e.player)?.jolt(way, 2);
          for (const [player, to] of shovedAlong(current.events, current.cursor ?? 0)) {
            hefts.get(player)?.jolt(way, -1);
            effects.kick(tmpPos.set(to.x + 0.5 - way.x, 0, to.y + 0.5 - way.z), way);
          }
          cellCentre(e.from, tmpPos);
          effects.sparks(tmpPos.set(tmpPos.x - way.x * 0.4, tmpPos.y, tmpPos.z - way.z * 0.4), way);
        }
        // The one that did the shoving has already made this step: see shovedAlong.
        if (!still && !e.pushed && !shovedAlong(current.events, (current.cursor ?? 0) - 1).has(e.player)) {
          effects.kick(cellCentre(e.from, tmpPos), { x: Math.sign(e.to.x - e.from.x), z: Math.sign(e.to.y - e.from.y) });
        }
        break;
      case 'robot-blocked':
        effects.bump(cellCentre(e.at, tmpPos), DIR_STEP[e.dir]);
        if (!still) effects.sparks(cellCentre(e.at, tmpPos), DIR_STEP[e.dir]);
        rigs.get(e.player)?.recoil(e.dir, still);
        if (!still) hefts.get(e.player)?.jolt(DIR_STEP[e.dir], 1.1);
        break;
      case 'pusher-fired':
        // The piston slam reuses the wall-bump ring, kicked the way the shove
        // goes; the movement itself arrives as robot-moved right after. Since
        // PA the piston itself throws out and draws back under the ring.
        effects.bump(cellCentre(e.at, tmpPos), DIR_STEP[e.dir]);
        fireElement('pusher', e.at.x, e.at.y);
        break;
      case 'gear-rotated': {
        // The one event with no position of its own: the union is
        // {player, cw, from, to}. The robot is standing on the gear, so its
        // cell is the gear's, and `gearAt` returning false is the check —
        // the same reasoning `damage` uses to find what hurt a robot.
        const turned = current.visual.robots.find((r) => r.player === e.player);
        if (turned) fireElement('gear', turned.pos.x, turned.pos.y, e.cw);
        break;
      }
      case 'conveyor-moved':
        // The belt that did the carrying is the one that hurries: `from` is
        // definitionally a conveyor, because the engine emitted this from it.
        fireElement('belt', e.from.x, e.from.y);
        break;
      case 'conveyor-bumped': {
        // #8413: every rider lunges toward the square it couldn't have and
        // slides back, together. The ring marks where they met: the contested
        // square for a clash, the shared edge otherwise (one ring for a swap).
        for (const r of e.riders) {
          rigs.get(r.player)?.lungeWorld({ x: r.to.x - r.from.x, z: r.to.y - r.from.y }, still);
          fireElement('belt', r.from.x, r.from.y);
        }
        for (const r of bumpRingRiders(e)) {
          const at = e.reason === 'clash' ? r.to : { x: (r.from.x + r.to.x) / 2, y: (r.from.y + r.to.y) / 2 };
          effects.bump(cellCentre(at, tmpPos), null);
        }
        break;
      }
      case 'crusher-crushed':
        // The press coming DOWN, then the slam itself; the kill follows as
        // robot-destroyed (explosion). The inward ring goes first because it is
        // the anticipation — without it the impact flash read as a small
        // explosion rather than as a mass arriving from above.
        effects.slam(cellCentre(e.at, tmpPos));
        effects.impact(cellCentre(e.at, tmpPos));
        effects.bump(cellCentre(e.at, tmpPos), null);
        fireElement('crusher', e.at.x, e.at.y);
        break;
      case 'robot-teleported': {
        // A blink, not a drive: snap the rig to the destination (setTarget
        // already pointed it there this update) and mark both ends — plus an
        // arc between them, which is the only thing saying the two marks belong
        // to the same robot.
        const rig = rigs.get(e.player);
        if (rig) rig.snap();
        effects.repair(cellCentre(e.from, tmpPos));
        effects.land(cellCentre(e.to, tmpTo));
        effects.teleport(tmpPos, tmpTo);
        break;
      }
      case 'repulsed': {
        // The fling's motion already arrived as robot-moved steps; this is
        // the field's discharge, kicked the way the robot flew.
        const kick = { x: Math.sign(e.to.x - e.from.x), z: Math.sign(e.to.y - e.from.y) };
        effects.bump(cellCentre(e.from, tmpPos), kick.x || kick.z ? kick : null);
        break;
      }
      case 'robot-fell': {
        const rig = rigs.get(e.player);
        if (!rig) break;
        // `at` is the last in-bounds cell, so which edge it touches names the
        // way it went; on a corner the rig's facing, then its travel, breaks the
        // tie.
        const dir =
          e.cause === 'edge'
            ? edgeFallDir(
                e.at,
                board.width,
                board.height,
                rig.facingDirection(),
                rig.travelDirection(),
              )
            : null;
        rig.fall(e.cause, dir, still);
        if (e.cause === 'pit') {
          splash = { at: e.at, wait: still ? 0 : SPLASH_AFTER };
        }
        break;
      }
      case 'robot-destroyed':
        if (!still) {
          const lost = rigs.get(e.player);
          if (lost) {
            lost.object.updateWorldMatrix(true, false);
            wreckage.scatter(brokenBot(colourOfPlayer(e.player)), lost.object.matrixWorld);
          }
        }
        rigs.get(e.player)?.explode();
        effects.blast(cellCentre(e.at, tmpPos));
        burns.add(tmpPos, 1.7);
        particles.explode(tmpPos, SEAT_COLORS[colourOfPlayer(e.player) % SEAT_COLORS.length]);
        flash(tmpPos, 0xffa860, 40);
        if (!still) nudge = startNudge('destroyed');
        if (!still) arena.cheer(0.9);
        break;
      case 'robot-respawned':
        rigs.get(e.player)?.respawnAt(e.pos, e.facing, still);
        effects.land(cellCentre(e.pos, tmpPos));
        break;
      case 'checkpoint-claimed': {
        const cell = checkpointCell(e.checkpoint);
        if (cell) {
          effects.checkpointPop(cellCentre(cell, tmpPos), meshes.checkpointRing(cell.x, cell.y));
        }
        if (cell) {
          const color = SEAT_COLORS[colourOfPlayer(e.player) % SEAT_COLORS.length];
          particles.confetti(cellCentre(cell, tmpPos), color);
          if (!still) beacon.on(tmpPos, color, 1.5);
        }
        if (!still) arena.cheer(1.4);
        break;
      }
      case 'game-won': {
        const winner = current.visual.robots.find((r) => r.player === e.player);
        if (winner) {
          effects.winBurst(cellCentre(winner.pos, tmpPos));
          if (!still) beacon.on(tmpPos, 0xffd48a, Infinity, 0.22);
        }
        if (!still) nudge = startNudge('win');
        if (!still) arena.cheer(4);
        particles.celebrate(board.width, board.height);
        if (!still) party = { player: e.player, t: 0 };
        // The one moment the camera gets to perform. Additive and short; see
        // ./flourishMath. `director` refuses it under reduced motion anyway,
        // but the guard keeps the three win reactions reading as one rule.
        // Live, the camera goes to the winner instead (see refocus)
        if (!still && current.reel) director.winFlourish();
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------ render loop
  let raf = 0;
  let last = 0;
  let elapsed = 0;
  let disposed = false;
  const belts = () => meshes.animated && !prefersReducedMotion();
  // Glow-up 2 R2 (#7970): the couch TV is a show piece on a mains-powered box,
  // so its loop stays awake for the robots' idle life even on a beltless board.
  const tvMode =
    typeof document !== 'undefined' && document.documentElement.classList.contains('tv-mode');
  const tvIdle = () => tvMode && !prefersReducedMotion();
  /** Robots idle (look round, blink, breathe) only while the loop is awake anyway. */
  const idleLife = () => belts() || tvIdle();

  /** The beam's opening punch: fat and bright, then its steady width. */
  function stepBeam(dt: number): boolean {
    if (beamAge < 0 || !beam.visible) return false;
    beamAge += dt;
    const u = clamp01(beamAge / BEAM_PUNCH);
    // scale.x is the beam's LENGTH; y and z are its thickness.
    beam.scale.y = beam.scale.z = 1 + 0.85 * (1 - u);
    // A short flash, then the line dies back so the hit itself can be seen.
    const left = 1 - 0.8 * clamp01((beamAge - BEAM_PUNCH) / 0.34);
    beamMat.opacity = left;
    sheathMat.opacity = 0.3 * left;
    if (left > 0.2) return true;
    beamAge = -1;
    return false;
  }

  /** The thrown light dies away fast, to exactly 0 so the loop can sleep. */
  function stepFlare(dt: number): boolean {
    if (!flare?.intensity || dimmed) return false; // it is on the winner
    flare.intensity *= Math.exp(-dt * 7);
    if (flare.intensity < 0.05) flare.intensity = 0;
    return flare.intensity > 0;
  }

  /** Hops, spins and paper for the winner. Runs after the rigs, which put it back on the ground each frame. */
  function stepParty(dt: number): boolean {
    if (!party) return false;
    const before = party.t;
    party.t += dt;
    const rig = rigs.get(party.player);
    if (!rig) return false;
    const { y, turn, tall } = victoryPose(party.t);
    rig.object.position.y += y;
    rig.object.rotation.y += turn;
    rig.object.scale.set(ROBOT_SCALE * (2 - tall), ROBOT_SCALE * tall, ROBOT_SCALE * (2 - tall));
    if (Math.floor(party.t / SHOWER_EVERY) !== Math.floor(before / SHOWER_EVERY)) particles.shower(rig.object.position);
    dimHall(Math.min(1, party.t / 1.2), rig.object.position);
    if (party.t >= PARTY_SECONDS) party = null;
    return true;
  }

  /** Turn the hall down by `k` and the one free lamp onto the winner. Everything goes back at 0. */
  function dimHall(k: number, at?: THREE.Vector3): void {
    dimmed = k;
    scene.environmentIntensity = HALL_LIGHT * (1 - 0.55 * k);
    if (!nudge) key.intensity = KEY_REST.intensity * KEY_GAIN * (1 - DIM_KEY * k);
    if (!flare) return;
    flare.intensity = 7 * k;
    flare.color.setHex(0xfff0d8);
    if (at) flare.position.set(at.x + 0.5, 2.3, at.z + 1.3);
  }

  /** The furnace takes it: fire and light come back up the shaft, once the robot is down there. */
  function stepSplash(dt: number): boolean {
    if (!splash) return false;
    splash.wait -= dt;
    if (splash.wait > 0) return true;
    particles.embers(cellCentre(splash.at, tmpPos));
    flash(tmpPos, 0xff5a18, 45, 0.35);
    if (!prefersReducedMotion()) {
      beacon.on(tmpPos, 0xff5a18, 1.1, 1.1);
      arena.cheer(0.9);
    }
    splash = null;
    return true;
  }

  function endParty(): void {
    if (dimmed) dimHall(0);
    if (party) rigs.get(party.player)?.object.scale.setScalar(ROBOT_SCALE);
    party = null;
  }

  /** Seconds since hurt robots last puffed. */
  let puffAge = 0;
  /**
   * Hurt robots trail smoke, thicker the worse they are. Only while the loop is
   * awake for something else: smoke must never be what keeps a phone rendering.
   */
  function smokeFromTheHurt(dt: number): void {
    puffAge += dt;
    if (puffAge < 0.16) return;
    puffAge = 0;
    for (const r of current.visual.robots) {
      const rig = rigs.get(r.player);
      if (!rig || !r.visible || r.virtual || r.damage < SMOKES_AT) continue;
      particles.wound(tmpPos.copy(rig.object.position).setY(0.5), r.damage >= SPARKS_AT);
    }
  }

  /**
   * The key light's reaction to whatever just happened: a red dip on damage, a
   * 20% dim on a destruction, a pulse under the beam punch, the win lift.
   *
   * The curves are in ./lightMath and unit tested there, and the property those
   * tests exist for is the one this function depends on: a spent nudge gives
   * back `KEY_REST` EXACTLY, so the last frame of a reaction puts the light
   * back where it started and the render loop is free to sleep.
   */
  function stepKey(dt: number): boolean {
    if (!nudge) return false;
    if (!stepNudge(nudge, dt)) nudge = null;
    const lit = nudgeLight(nudge);
    key.intensity = lit.intensity * KEY_GAIN * (1 - DIM_KEY * dimmed);
    key.color.setHex(lit.color);
    return nudge !== null;
  }

  /**
   * A flamer's burst. The cone is already on the board — `boardMesh` instances
   * one over every flamer — so this only has to say WHEN, which is exactly what
   * makes it free: no idle flicker, and nothing keeping a flamer board awake
   * between bursts.
   */
  function startFlame(pos: Position): void {
    // `damage` has no position, so the robot's cell is a guess about what hurt
    // it; the mesh confirming there is a flamer there is the check.
    if (meshes.flameAt(pos.x, pos.y, 1)) flame = { pos, t: 0 };
  }

  function stepFlame(dt: number, still: boolean): boolean {
    if (!flame) return false;
    flame.t += dt;
    const live = flame.t < FLAME_SECONDS;
    // Reduced motion holds the burst's shape rather than playing it — but it
    // still ENDS, exactly as EffectField's frozen rings still expire, and the
    // last write has to be the resting size whichever branch got there. A held
    // pose that is never released is a flamer left permanently twice its size.
    const scale = !live ? flameScale(FLAME_SECONDS) : still ? FLAME_STILL_SCALE : flameScale(flame.t);
    meshes.flameAt(flame.pos.x, flame.pos.y, scale);
    if (!live) flame = null;
    return live;
  }

  /**
   * Board elements performing their own action — a pusher extending, a gear
   * turning, a crusher pressing, a belt hurrying as it carries. Built to the
   * flame's shape above and for the flame's reason: the geometry is already on
   * the board, so this only has to say WHEN, and — the part that matters —
   * when to STOP. `elementAnim.step` reports live:false on the frame the last
   * pose settles, so a board carrying pushers and gears but no belts still
   * goes back to sleep between turns instead of rendering forever.
   */
  const elementAnim = createElementAnimator();

  function fireElement(kind: ElementKind, x: number, y: number, cw?: boolean): void {
    // Reduced motion holds every element at rest, exactly as it stops belts.
    if (prefersReducedMotion()) return;
    // No existence probe: the engine emitted the event BECAUSE the tile is
    // that tile, so the element is there by construction. The accessor's false
    // is the safety net for a mesh built from a different board, not the
    // normal path — the same role flameAt's false plays.
    elementAnim.fire(kind, x, y, cw);
  }

  function stepElements(dt: number): boolean {
    const { poses, live } = elementAnim.step(dt);
    for (const pose of poses) {
      switch (pose.kind) {
        case 'pusher':
          meshes.pusherAt(pose.x, pose.y, pose.value);
          break;
        case 'gear':
          meshes.gearAt(pose.x, pose.y, pose.value);
          break;
        case 'crusher':
          meshes.crusherAt(pose.x, pose.y, pose.value);
          break;
        case 'belt':
          meshes.beltSurgeAt(pose.x, pose.y, pose.value);
          break;
      }
    }
    return live;
  }

  /**
   * Speech-bubble anchors, in CSS pixels over the canvas. Reported after the
   * render because `project()` needs the camera's inverse world matrix, which
   * the renderer is what updates.
   */
  const anchors: BubbleAnchor[] = [];
  function reportAnchors(): void {
    if (!hooks.onAnchors) return;
    anchors.length = 0;
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const margin = bubbleMargin(w);
    for (const [player, rig] of rigs) {
      tmpDir.copy(rig.object.position);
      tmpDir.y += BUBBLE_HEIGHT;
      tmpDir.project(director.camera);
      const p = projectToViewport(tmpDir, w, h, margin);
      anchors.push({ player, x: p.x, y: p.y, visible: p.visible && rig.object.visible });
    }
    hooks.onAnchors(anchors);
  }

  /** One notch cheaper, after a window of slow frames. */
  function stepDown(): void {
    const { post: keepPost, shadows } = governor.step;
    if (!keepPost) {
      post?.dispose();
      post = null;
    }
    key.castShadow = shadows;
    logFlowEvent('render-step-down', { level: governor.level, quality });
    resize();
  }

  function frame(now: number): void {
    if (disposed) return;
    if (last && !pinned && governor.sample(now - last)) stepDown();
    const dt = last ? Math.min((now - last) / 1000, MAX_DT) : 1 / 60;
    last = now;
    elapsed += dt;

    let moving = director.step(dt);
    for (const [player, rig] of rigs) {
      moving = rig.step(dt) || moving;
      moving = hefts.get(player)?.step(dt, rig.falling(), prefersReducedMotion()) || moving;
    }
    moving = stepParty(dt) || moving;
    moving = stepSplash(dt) || moving;
    for (const g of ghostSlots) moving = g.rig.step(dt) || moving;
    // Effects, the beam punch and the key lift all keep the loop alive — without
    // this a Playwright screenshot lands mid-animation, and half an effect is
    // worse than none.
    moving = effects.step(dt, director.camera.quaternion) || moving;
    moving = stepBeam(dt) || moving;
    moving = stepKey(dt) || moving;
    moving = stepFlare(dt) || moving;
    if (idleLife()) smokeFromTheHurt(dt);
    moving = particles.step(dt) || moving;
    moving = burns.step(dt) || moving;
    moving = wreckage.step(dt) || moving;
    moving = beacon.step(dt) || moving;
    moving = stepFlame(dt, prefersReducedMotion()) || moving;
    moving = stepElements(dt) || moving;
    moving = phaseMarks.step(dt) || moving;
    // Flags ride the same tick, so on the TV they wave even on a beltless board.
    if (belts() || tvIdle()) {
      meshes.tick(elapsed);
      arena.tick(elapsed);
    }
    moving = arena.step(dt) || moving;

    renderer.info.reset();
    if (post) post.render();
    else renderer.render(scene, director.camera);
    reportAnchors();

    if (moving || belts() || tvIdle()) raf = requestAnimationFrame(frame);
    else {
      raf = 0;
      settled = true;
    }
  }

  function requestFrame(): void {
    settled = false;
    if (!raf && !disposed) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  // -------------------------------------------------------------- lifecycle
  function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, governor.step.maxPixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    post?.setSize(w, h, ratio);
    director.setAspect(w / h);
    refocus();
    requestFrame();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  // ------------------------------------------------------- who owns the subject
  /** What ./directorMath needs to know about the board besides the events. */
  const directorCtx: DirectorContext = {
    get width() {
      return board.width;
    },
    get height() {
      return board.height;
    },
    robotAt: (player) => current.visual.robots.find((r) => r.player === player)?.pos ?? null,
  };

  /** So a follow-mode change can force a re-aim past the dwell rule. */
  let lastMode: FollowMode | null = null;
  /** The turn the play camera last planned for; a new one is planned for even mid-register. */
  let framedTurn: BoardSceneInput['events'];
  /** Beat index the reel camera is on, so a change can be seen as a cut. */
  let lastBeat: number | null = null;

  /**
   * Events of look-ahead the planner may use.
   *
   * The full LOOKAHEAD normally. In a reel it is clipped to the end of the
   * current beat: the reel is a SUBSEQUENCE, so events past `until` are not
   * about to happen — they are never going to happen — and letting them pull
   * the framing is how a tight shot of a destruction drifts off it.
   */
  function lookaheadSpan(): number {
    const reel = current.reel;
    if (!reel) return LOOKAHEAD;
    const start = Math.max(0, (current.cursor ?? 0) - 1);
    return Math.max(1, Math.min(LOOKAHEAD, reel.until - start));
  }

  /** Low and close on the champion, as low as keeps the big screen whole or right out of the picture. */
  function winFrame(champion: RobotVisual): Frame {
    const at = registerPath([champion], [], 0);
    const sign = screenCorners(board.width, board.height);
    let frame: Frame | null = null;
    for (let drop = HERO_TILT; drop <= 6 && !frame; drop++) {
      director.setHero(drop);
      const whole = director.wholeFrame();
      // A tall screen shows the whole board in play, but this moment is the winner's there too.
      const shot =
        director.lens().aspect < 1
          ? frameFor(roomy(at, 2.6), director.lens(), WIN_DISTANCE)!
          : planFrame(at, [], whole, whole, director.lens(), { nearest: WIN_DISTANCE, margin: 0.8 });
      if (shot === whole || framed(sign, shot, director.lens()) !== 'cut') frame = shot;
    }
    return frame ?? director.wholeFrame();
  }

  /**
   * Point the director at whatever the current follow mode says. Idempotent, so
   * it is safe to call on every update as well as on a mode change — and in
   * `free` mode it deliberately does nothing at all, which is what keeps a
   * panned camera where the player left it.
   *
   * `action` is the mode 3D-5 rewrites. It no longer flies to the current
   * event: it plans a shot over a LOOK-AHEAD WINDOW and then asks the dwell
   * rule whether that shot is worth abandoning the one it is on. Both halves
   * are pure and live in ./directorMath, where a whole turn can be folded
   * through them in a node test rather than judged by eye.
   *
   * 3D-6 adds the reel branch: same planner, tighter floor, no dwell, and a
   * hard cut on a beat boundary. See `BoardSceneInput.reel`.
   */
  function refocus(): void {
    // A robot picked by clicking its player card overrides the saved follow mode
    // without rewriting it.
    const target = getViewTarget();
    const mode = target ? 'robot' : getView().follow;
    // Reduced motion pins the whole-board framing whatever the mode says.
    director.setStill(prefersReducedMotion());
    const modeChanged = mode !== lastMode;
    lastMode = mode;
    if (mode === 'free') return;
    if (mode === 'robot') {
      const find = (who: PlayerId | null) =>
        who ? current.visual.robots.find((r) => r.player === who) : undefined;
      // A stale or missing target falls back to "my robot".
      const robot = find(target) ?? find(getFocusPlayer());
      // A wider radius than a single event: "my bot's area" has to keep the
      // pushes and the incoming lasers in frame, not just the chassis. The
      // planner is bypassed entirely — the player has said what to look at.
      if (robot?.visible) {
        director.focus(cellShot(robot.pos, ROBOT_RADIUS, 'robot'));
        return;
      }
      // Destroyed, eliminated, or no local player: fall back to the action
      // rather than freezing on an empty cell.
    }
    const reel = current.reel;
    // Todd's rule (msg 80404): every robot stays in the picture and the camera
    // moves at most once a register (./playCamera). Only a reel chases moments.
    if (!reel && (tvMode || current.events) && !prefersReducedMotion()) {
      const { robots, winner } = current.visual;
      const champion = winner ? robots.find((r) => r.player === winner && r.visible) : undefined;
      director.setHero(0);
      const whole = director.wholeFrame();
      // Choosing moves, or the turn is over: the whole board.
      if (!champion && (!current.events || current.currentEvent?.type === 'turn-ended')) {
        director.hold(whole);
        return;
      }
      if (champion) director.hold(winFrame(champion));
      else {
        const now = director.playFrame() ?? whole;
        director.hold(playFrameFor(board, robots, current.events ?? [], current.cursor ?? 0, now, whole, director.lens(), current.events !== framedTurn));
      }
      framedTurn = current.events;
      return;
    }
    director.setHero(0);
    const window = current.events
      ? lookaheadWindow(current.events, current.cursor ?? 0, lookaheadSpan())
      : // Live views and any caller that hasn't opted into look-ahead: the
        // current event alone, which is the 3D-1 behaviour minus the events
        // that were never worth a shot.
        current.currentEvent
        ? [current.currentEvent]
        : [];
    const next = planShot(window, directorCtx, reel ? REEL_RADIUS : MIN_RADIUS);

    if (reel) {
      // The BEAT is the dwell. MIN_DWELL exists to stop the live camera
      // thrashing between unrelated moments; inside a beat there is only one
      // moment, so the hysteresis has nothing left to protect and would only
      // stop the camera keeping up with a push it is already framing. Hence
      // `Infinity` — hold nothing back, but still don't re-aim for something
      // already comfortably in frame, which is what `contains` decides.
      const beatChanged = reel.beat !== lastBeat;
      lastBeat = reel.beat;
      if (beatChanged || modeChanged) {
        director.cutTo(next);
      } else if (next && shouldReplace(director.currentShot(), next, Infinity)) {
        // `next &&`, not just shouldReplace: a beat's lead-out is routinely
        // life-lost then turn-ended, none of which is worth a shot, and the
        // live rule answers that with the whole-board framing. In a reel that
        // is a zoom-OUT over the last second of the climax — measured, and it
        // undid exactly the tight framing the reel exists for. The beat holds
        // its shot to the end; the next cut is the next beat.
        director.focus(next);
      }
      return;
    }
    lastBeat = null;

    // A mode change is the player asking for the camera back; it does not wait
    // out a dwell timer that the previous mode started.
    if (modeChanged || shouldReplace(director.currentShot(), next, director.heldSeconds())) {
      director.focus(next);
    }
  }

  const controls = attachViewControls(canvas, {
    orbit(dYaw, dTilt) {
      const v = getView();
      setView({ yaw: v.yaw + dYaw, tilt: v.tilt + dTilt });
      requestFrame();
    },
    zoom(factor) {
      setView({ zoom: getView().zoom * factor });
      requestFrame();
    },
    pan(dx, dy) {
      director.pan(dx, dy);
      // Panning is the one gesture that takes the subject off the director,
      // so say so out loud instead of leaving a mysteriously stuck camera.
      setViewTarget(null); // a card-click focus gives way to the pan too
      setView({ follow: 'free' });
      requestFrame();
    },
    reset() {
      resetView();
      requestFrame();
    },
  });

  // The overlay's follow buttons and ↺ write to the same service the gestures
  // do, so this is the single path from settings to camera.
  const unsubscribe = subscribe(() => {
    director.setView(getView());
    refocus();
    requestFrame();
  });
  director.setView(getView());

  function update(next: BoardSceneInput): void {
    // Another turn, or this one wound back: what the last one left is swept away.
    if (next.events !== current.events || (next.cursor ?? 0) < (current.cursor ?? 0)) {
      wreckage.clear();
      if (next.events && next.events === current.events) burns.clear();
      beacon.off();
      splash = null;
      endParty();
    }
    current = next;
    // Online, every query update brings a fresh copy of the same board. Only a
    // board that reads differently is worth rebuilding the scene for.
    if (next.board !== boardSeen) {
      boardSeen = next.board;
      if (JSON.stringify(boardSeen) !== JSON.stringify(board)) {
        rebuildBoard(boardSeen);
        flyIfNew();
      }
    }
    const still = prefersReducedMotion();
    // #8394: the TV no longer drifts. The sway is still in the camera for anyone
    // who wants it back; nothing turns it on.
    director.setSway(false);

    const along = shovedAlong(next.events, next.cursor ?? 0);
    const doomed = overPit(next.visual.robots, next.events, next.cursor ?? 0);
    next.visual.robots.forEach((r, seat) => {
      const rig = rigFor(r, seat);
      rig.setTarget(along.get(r.player) ?? r.pos, r.facing);
      // The winner turns to take its bow; the game is over, so its facing no longer matters.
      if (r.player === next.visual.winner && !still && !next.reel) {
        rig.setWorldTarget(r.pos.x + 0.5, r.pos.y + 0.5, Math.PI + THREE.MathUtils.degToRad(getView().yaw + 26));
      }
      rig.setVisible(r.visible);
      rig.setPoweredDown(r.poweredDown === true);
      rig.setVirtual(r.virtual === true); // #8405
      dresses.get(r.player)?.update({
        damage: r.damage,
        lit: r.visible && !r.poweredDown && !r.virtual && !doomed.has(r.player),
        facing: r.visible && !next.visual.winner && !doomed.has(r.player),
      });
      // Once it is falling the edge it went over is behind it, not gone.
      if (r.visible) hefts.get(r.player)?.tip(doomed.has(r.player));
      rig.setStack(stackIndex(next.visual.robots, seat, (a, b) => samePos(a.pos, b.pos))); // #8405
      rig.setBeamCovered(ghostCoversRobot(next.ghosts, seat, r.pos));
      // Treads, gait, wheels and the hover bob, or their rest poses.
      rig.setStill(still);
      rig.setIdle(idleLife());
    });

    // A virtual robot never stops a beam (#8405).
    laserLines.aim((cell) => next.visual.robots.some((r) => r.visible && !r.virtual && samePos(r.pos, cell)));

    const marks = next.ghosts?.marks ?? [];
    const seat = next.ghosts?.seat ?? -1;
    // The ghosts wear the previewing player's robot and colour (#8411).
    const look = seat < 0 ? 0 : colourOf(next.visual.robots[seat], seat);
    if (seat !== ghostSeat) {
      for (const g of ghostSlots) dropGhost(g);
      dropTrail();
      ghostSlots = [];
      ghostSeat = seat;
    }
    while (ghostSlots.length > marks.length) dropGhost(ghostSlots.pop()!);
    marks.forEach((m, i) => {
      let g = ghostSlots[i];
      if (!g) {
        const rig = new RobotRig(chassis[look % chassis.length] ?? null, look, true);
        rig.object.scale.setScalar(ROBOT_SCALE);
        rig.setTarget(m.pos, m.facing);
        rig.snap();
        const badge = new THREE.Sprite(
          new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true }),
        );
        badge.renderOrder = 10;
        scene.add(rig.object, badge);
        g = { rig, badge, key: '' };
        ghostSlots.push(g);
      }
      g.rig.setTarget(m.pos, m.facing);
      g.rig.setVisible(m.alive);
      g.rig.setStill(still);
      const key = `${m.alive ? '' : 'x'}${m.label}`;
      if (g.key !== key) {
        g.key = key;
        const { texture, aspect } = badgeTexture(m.label, m.alive);
        g.badge.material.map?.dispose();
        g.badge.material.map = texture;
        g.badge.material.needsUpdate = true;
        g.badge.scale.set(GHOST_BADGE_SIZE * aspect, GHOST_BADGE_SIZE, 1);
      }
      g.badge.position.set(m.pos.x + 0.5, m.alive ? GHOST_BADGE_HEIGHT : 0.25, m.pos.y + 0.5);
    });

    const trail = next.ghosts?.trail ?? [];
    const trailKey = `${seat}:${trail.map((p) => `${p.x},${p.y}`).join(';')}`;
    if (trailKey !== ghostTrailKey) {
      ghostTrailKey = trailKey;
      dropTrail();
      if (trail.length > 1) {
        const points = trail.map((p) => new THREE.Vector3(p.x + 0.5, GHOST_TRAIL_HEIGHT, p.y + 0.5));
        ghostTrail = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineDashedMaterial({
            color: SEAT_COLORS[look % SEAT_COLORS.length],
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
    }

    const e = next.currentEvent;
    if (e !== lastEvent) {
      lastEvent = e;
      effects.still = particles.still = still;
      // Force-finish every rig animation before starting a new one. That is both
      // how the fixed durations stay inside the replay clock's budget (the DOM
      // board's CSS animations end the same way when the cursor advances
      // underneath them) and why scrubbing BACKWARDS is safe: the VisualState is
      // always the truth, so no rig can be left invisible or mid-air.
      for (const rig of rigs.values()) rig.finishAnim();
      dispatch(e, still);
    }

    // From the visual, never the log: a replay's screen can't get ahead of it.
    const { register, winner } = next.visual;
    arena.setScreen(winner ? `${winner} WINS!` : register > 0 ? `REGISTER ${register}` : 'DRONE DERBY');
    phaseMarks.setRegister(liveRegister(next.visual.register, next.currentEvent), still);
    refocus();
    requestFrame();
  }

  update(first);
  resize();
  director.snap();
  flyIfNew();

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
      const p = deckPoint(clientX, clientY, director.camera);
      if (!p) return null;
      const x = Math.floor(p.x);
      const y = Math.floor(p.z);
      return x >= 0 && y >= 0 && x < board.width && y < board.height ? { x, y } : null;
    },
    probe: () =>
      [...rigs.entries()].map(([player, rig]) => {
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        // No margin: this asks whether the chassis is on the canvas at all, not
        // whether a bubble over it would be clipped.
        tmpDir.copy(rig.object.position).project(director.camera);
        const p = projectToViewport(tmpDir, w, h, { x: 0, y: 0 });
        return {
          player,
          ...rig.cell(),
          screen: { x: p.x, y: p.y, onScreen: p.visible },
          parts: rig.animParts(),
        };
      }),
    // Angles come from the camera itself, not the settings, so this reports
    // where the camera *is* — mid-ease it lags the player's input and settles
    // onto it exactly, which is what makes it worth asserting on.
    view: () => ({
      ...director.currentView(),
      follow: getView().follow,
      subject: director.subject(),
      shot: director.currentShot(),
      cuts: director.cuts(),
      hardCuts: director.hardCuts(),
      flourishYaw: director.flourishDegrees(),
      fov: director.camera.fov,
    }),
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      stolen: effects.stolen(),
    }),
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      controls.dispose();
      unsubscribe();
      setViewTarget(null); // a card-click focus never outlives its board
      observer.disconnect();
      for (const rig of rigs.values()) rig.dispose();
      for (const g of ghostSlots) dropGhost(g);
      effects.dispose();
      particles.dispose();
      meshes.dispose();
      phaseMarks.dispose();
      laserLines.dispose();
      arena.dispose();
      kit?.dispose();
      plates?.color.dispose();
      plates?.relief.dispose();
      beamGeom.dispose();
      beamMat.dispose();
      sheathGeom.dispose();
      sheathMat.dispose();
      burns.dispose();
      wreckage.clear();
      for (const bot of coats.values()) bot?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      for (const bot of broken.values()) {
        bot.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        });
      }
      beacon.dispose();
      envRT.dispose();
      post?.dispose();
      renderer.dispose();
      // dispose() frees GL objects but leaves the CONTEXT alive, and browsers
      // cap how many may exist at once (~16 in Chrome). Board3D remounts on
      // every screen change, so a 5-turn hot-seat game opened ~25 and the
      // oldest were silently killed — which is a live board going black on a
      // screen that is still mounted. forceContextLoss() is the only way to
      // hand one back. It must come after every dispose() above, or those free
      // against a dead context; it is absent on some headless/mocked contexts.
      // Flag it first so the webglcontextlost listener above reports this as
      // deliberate rather than raising the eviction alarm.
      teardown = true;
      renderer.forceContextLoss?.();
    },
  };
}
