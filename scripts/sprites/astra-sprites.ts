import * as THREE from 'three';
import { buildAstra } from '/src/components/board3d/astra/index.ts';
import { SEAT_COLORS, SEATS } from '/src/components/board3d/robots.ts';

declare global {
  interface Window {
    __astraSprites?: { sprites: string[]; portraits: string[]; hero: string };
    __astraSpritesError?: string;
  }
}

const RENDER_SIZE = 384; // supersampled render size
const SPRITE_SIZE = 192; // final sprite size
const HALF_SIZE = 0.56; // starting ortho half-size; each sprite is refitted below
/**
 * How much of the sprite each bot fills, along its longer side. The flat board
 * draws the sprite at 88% of a tile (.robot-body), so 0.94 puts a bot across
 * about 83% of its cell, as the old Blender chassis were. Each bot is fitted
 * on its own: the slim unicycle and the wide beetle both read at a phone's
 * tile size. The 3% margin each side is antialiasing room, not padding.
 */
const FILL = 0.94;
const ELEVATION = THREE.MathUtils.degToRad(66);
const DISTANCE = 4;
const AIM = new THREE.Vector3(0, 0.34, 0);

/** The three-quarter portrait on player cards, the TV lobby and the winner screen. */
const PORTRAIT_SIZE = 400;

const HERO_W = 1200;
const HERO_H = 260;

/** Dispose geometries, materials and any textures held by materials. */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      for (const value of Object.values(m)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      m.dispose();
    }
  });
}

/** Add a directional light positioned relative to the aim point, aimed at it. */
function addDirectional(
  scene: THREE.Scene,
  color: number,
  intensity: number,
  offset: THREE.Vector3,
): void {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.copy(AIM).add(offset);
  light.target.position.copy(AIM);
  scene.add(light.target); // target must be in the scene for its matrix to update
  scene.add(light);
}

/**
 * Aim the sprite camera at the bot's vertical middle, straight above its
 * turning centre (the sprite is CSS-rotated about the image centre, so that
 * centre must stay the bot's pivot), and size the square frustum so the bot's
 * furthest point from it sits at FILL of the half-width. Nothing clips.
 */
function fitCamera(camera: THREE.OrthographicCamera, bot: THREE.Object3D): void {
  const box = new THREE.Box3().setFromObject(bot, true);
  const aim = new THREE.Vector3(0, (box.min.y + box.max.y) / 2, 0);
  camera.position.set(
    aim.x,
    aim.y + DISTANCE * Math.sin(ELEVATION),
    aim.z + DISTANCE * Math.cos(ELEVATION),
  );
  camera.lookAt(aim);
  camera.updateMatrixWorld(true);
  const centre = aim.clone().applyMatrix4(camera.matrixWorldInverse);
  let reach = 0;
  const v = new THREE.Vector3();
  bot.updateMatrixWorld(true);
  bot.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      reach = Math.max(reach, Math.abs(v.x - centre.x), Math.abs(v.y - centre.y));
    }
  });
  const half = reach / FILL;
  camera.left = -half;
  camera.right = half;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
}

function buildScene(): THREE.Scene {
  const scene = new THREE.Scene(); // no background, no ground, no shadows
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4050, 1.3));
  // Key is kept high so the highlight doesn't swing when the sprite is CSS-rotated.
  addDirectional(scene, 0xffffff, 2.4, new THREE.Vector3(-1.3, 2.8, -0.9));
  addDirectional(scene, 0xb8ccff, 0.8, new THREE.Vector3(1.9, 1.4, 0.6)); // fill
  addDirectional(scene, 0xb3dbff, 1.2, new THREE.Vector3(0.5, 1.9, 2.0)); // rim
  return scene;
}

/**
 * A hero shot: the bot three-quarters on, seen from a little above, with a hard
 * rim light so its outline holds against a dark panel. Same angle for all six,
 * each fitted to the frame and centred on what the camera sees of it.
 */
function renderPortrait(renderer: THREE.WebGLRenderer, seat: number): string {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x2a2438, 1.0));
  addDirectional(scene, 0xfff1dc, 3.2, new THREE.Vector3(-1.6, 2.2, -2.2)); // key, camera left
  addDirectional(scene, SEAT_COLORS[seat], 1.6, new THREE.Vector3(2.4, 0.5, -0.8)); // own-colour fill
  addDirectional(scene, 0x9fdcff, 4.5, new THREE.Vector3(1.2, 1.6, 2.4)); // rim
  const bot = buildAstra(seat, SEAT_COLORS[seat]);
  bot.rotation.y = THREE.MathUtils.degToRad(32);
  scene.add(bot);
  bot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(bot, true);
  const aim = box.getCenter(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  camera.position.copy(aim).addScaledVector(new THREE.Vector3(0, 0.42, -1).normalize(), 4);
  camera.lookAt(aim);
  camera.updateMatrixWorld(true);
  const seen = new THREE.Box2();
  const v = new THREE.Vector3();
  bot.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(camera);
      seen.expandByPoint(new THREE.Vector2(v.x, v.y));
    }
  });
  // Crop the frame to the bot: a window on the full view, square, FILL full.
  const size = seen.getSize(new THREE.Vector2());
  const mid = seen.getCenter(new THREE.Vector2());
  const side = Math.max(size.x, size.y) / 2 / FILL; // in frame widths
  camera.setViewOffset(1, 1, (mid.x + 1) / 2 - side / 2, (1 - mid.y) / 2 - side / 2, side, side);

  renderer.setSize(PORTRAIT_SIZE * 2, PORTRAIT_SIZE * 2, false);
  renderer.render(scene, camera);
  const out = document.createElement('canvas');
  out.width = out.height = PORTRAIT_SIZE;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(renderer.domElement, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
  disposeObject(bot);
  return out.toDataURL('image/webp', 0.88);
}

async function main(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  document.body.appendChild(renderer.domElement);

  const scene = buildScene();

  // ---- Per-seat sprites ----
  const camera = new THREE.OrthographicCamera(-HALF_SIZE, HALF_SIZE, HALF_SIZE, -HALF_SIZE, 0.1, 20);
  // Behind the robot (+Z side) so its nose (-Z) points up the image.
  camera.position.set(
    AIM.x,
    AIM.y + DISTANCE * Math.sin(ELEVATION),
    AIM.z + DISTANCE * Math.cos(ELEVATION),
  );
  camera.lookAt(AIM);

  const out = document.createElement('canvas');
  out.width = SPRITE_SIZE;
  out.height = SPRITE_SIZE;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sprites: string[] = [];
  renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
  for (let seat = 0; seat < SEATS; seat++) {
    const bot = buildAstra(seat, SEAT_COLORS[seat]);
    scene.add(bot);
    fitCamera(camera, bot);
    renderer.render(scene, camera);
    ctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    ctx.drawImage(renderer.domElement, 0, 0, SPRITE_SIZE, SPRITE_SIZE);
    sprites.push(out.toDataURL('image/png'));
    scene.remove(bot);
    disposeObject(bot);
  }

  const portraits = SEAT_COLORS.map((_, seat) => renderPortrait(renderer, seat));

  // ---- Hero strip (review contact sheet) ----
  const SPACING = 1.05;
  const bots: THREE.Group[] = [];
  for (let seat = 0; seat < SEATS; seat++) {
    const bot = buildAstra(seat, SEAT_COLORS[seat]);
    // The camera looks along +Z, so +X is screen LEFT: negate to put seat 0 on the left.
    bot.position.x = -(seat - (SEATS - 1) / 2) * SPACING;
    // Bots face -Z; a +35 degree yaw swings the nose toward -X, i.e. toward
    // the front-left camera below.
    bot.rotation.y = THREE.MathUtils.degToRad(35);
    scene.add(bot);
    bots.push(bot);
  }

  const heroCam = new THREE.PerspectiveCamera(30, HERO_W / HERO_H, 0.1, 50);
  const heroTarget = new THREE.Vector3(0, 0.35, 0);
  // Square-on to the row from the front (-Z) and a little above, so the six
  // stand in one straight line; each bot's own yaw gives the 3/4 view.
  const viewDir = new THREE.Vector3(0, 0.35, -1).normalize();
  heroCam.position.copy(heroTarget).addScaledVector(viewDir, 2.9);
  heroCam.lookAt(heroTarget);

  // A review sheet, not a game asset: an opaque dark backdrop reads better.
  renderer.setClearColor(0x1b1f2a, 1);
  renderer.setSize(HERO_W, HERO_H, false);
  renderer.render(scene, heroCam);
  const hero = renderer.domElement.toDataURL('image/png');

  for (const bot of bots) {
    scene.remove(bot);
    disposeObject(bot);
  }
  renderer.dispose();

  window.__astraSprites = { sprites, portraits, hero };
}

main().catch((err) => {
  window.__astraSpritesError = String(err);
});
