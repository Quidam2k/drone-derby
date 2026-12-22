// The winners' podium on the game-over screen: the winner on the tallest tree
// stump in a glade, the runners-up beside it, petals coming down. Its own
// small scene, loaded on demand like ./hexScene, so nothing pays for three.js
// until a race is won.

import * as THREE from 'three';
import { SEAT_COLORS } from '../../components/board3d/robots';
import type { RacerId } from '../engine';
import { detectQuality } from '../../components/board3d/quality';
import type { CritterLife } from './critterLife';
import { loadRacerModels, makeCritter } from './racerModels';
import {
  LEAF,
  PETAL_HUES,
  bushGeometry,
  firGeometry,
  flowerGeometry,
  lump,
  mushroomGeometry,
  oakGeometry,
  part,
  petalGeometry,
  stumpGeometry,
  tuftGeometry,
  type Geo,
} from './woodlandGeometry';
import { hash01 } from './woodlandLayout';

/** A racer on the podium, best first. */
export interface PodiumRacer {
  species: RacerId;
  seat: number;
}

/** Stump heights and places: winner in the middle, second left, third right, the rest on the grass. */
const PLACES = [
  { x: 0, z: 0, h: 0.62, r: 0.46 },
  { x: -1.12, z: 0.12, h: 0.36, r: 0.4 },
  { x: 1.12, z: 0.18, h: 0.22, r: 0.38 },
  { x: -2.0, z: -0.35, h: 0, r: 0 },
  { x: 2.0, z: -0.3, h: 0, r: 0 },
  { x: 2.75, z: -0.75, h: 0, r: 0 },
] as const;
const PETALS = 70;

/** Rejects if the winner's model is missing, so the caller keeps the portrait. */
export async function createPodium(
  canvas: HTMLCanvasElement,
  racers: PodiumRacer[],
  /** The reduced-motion query, if the browser has one: followed live. */
  motion: MediaQueryList | undefined,
): Promise<{ dispose(): void }> {
  const shown = racers.slice(0, PLACES.length);
  const models = await loadRacerModels(shown.map((r) => r.species));
  if (!models.has(shown[0].species)) throw new Error('no model for the winner');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x6a6a40, 2.1));
  const sun = new THREE.DirectionalLight(0xffdba3, 3.2);
  sun.position.set(-4, 5, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 16 });
  scene.add(sun);

  const matte = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  const add = (geom: Geo, x: number, y: number, z: number, scale = 1, hue?: THREE.ColorRepresentation) => {
    let mat = matte;
    if (hue) {
      mat = keep(matte.clone());
      mat.color.set(hue);
    }
    const mesh = new THREE.Mesh(keep(geom), mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    mesh.rotation.y = hash01(x, z) * 6;
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  // A grassy mound, and the wood behind it.
  add(part(lump(1, 3, 0.03, 5), LEAF, 0.2), 0, -0.62, -0.4, 1, '#6f9c49').scale.set(4.6, 0.62, 2.6);
  for (const [x, z, s, hue] of [[-3.1, -2.2, 1.15, '#6d9a3f'], [2.5, -2.5, 1.25, '#86ad48'], [0.9, -3, 1.1, '#c9a23f']] as const) {
    add(oakGeometry(1), x, -0.25, z, s, hue);
  }
  for (const [x, z, s] of [[-1.6, -2.7, 1.2], [3.6, -1.9, 1], [-4.1, -1.6, 0.95]] as const) add(firGeometry(), x, -0.25, z, s, '#3f7050');
  for (const [x, z, s] of [[-2.6, -1.1, 0.34], [1.8, -1.4, 0.3], [3.1, -0.9, 0.3]] as const) add(bushGeometry(1), x, -0.1, z, s, '#5f8f3f');
  for (let i = 0; i < 26; i++) {
    const x = (hash01(i, 1) - 0.5) * 5.6;
    const z = 0.35 + hash01(i, 2) * 0.95;
    const y = -0.02 - z * z * 0.09 - x * x * 0.018;
    if (i % 3 === 0) add(flowerGeometry(true), x, y, z, 1.4);
    else if (i % 11 === 1) add(mushroomGeometry('#d2453a'), x, y, z, 1.5);
    else add(tuftGeometry(), x, y, z, 1.3, '#6b9440');
  }

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  const bodies = shown.map((r, i) => {
    const place = PLACES[i];
    if (place.h) add(stumpGeometry(place.r, place.h), place.x, 0, place.z);
    const body = new THREE.Group();
    const model = models.get(r.species);
    let life: CritterLife | null = null;
    if (model) {
      const { object, critter } = makeCritter(model, { seat: r.seat, fur: detectQuality() === 'high', camera });
      object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) keep((o as THREE.Mesh).material as THREE.Material);
      });
      keep(critter);
      life = critter.life;
      body.add(object);
    }
    body.scale.setScalar(i === 0 ? 1.02 : 0.88);
    body.position.set(place.x, place.h, place.z);
    // Turned to the camera, each a little toward the winner.
    body.rotation.y = Math.PI + (i === 0 ? -0.35 : place.x * 0.22);
    scene.add(body);
    return { body, life, next: 0.3 + i * 0.4 };
  });

  // The winner's own colour, as a rosette on the stump.
  const rosette = add(part(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14).rotateX(Math.PI / 2), '#ffffff', 0), 0, 0.33, 0.5, 1, SEAT_COLORS[shown[0].seat % SEAT_COLORS.length]);
  rosette.rotation.y = 0;
  add(part(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 14).rotateX(Math.PI / 2), '#f5c542', 0), 0, 0.33, 0.51).rotation.y = 0;

  const petals = keep(new THREE.InstancedMesh(keep(petalGeometry()), matte, PETALS));
  petals.frustumCulled = false;
  const color = new THREE.Color();
  for (let i = 0; i < PETALS; i++) petals.setColorAt(i, color.set(PETAL_HUES[i % PETAL_HUES.length]));
  scene.add(petals);

  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const one = new THREE.Vector3(0.8, 0.8, 0.8);

  const still = () => motion?.matches ?? false;

  function draw(t: number, dt = 0): void {
    bodies.forEach((b, i) => {
      if (!b.life) return;
      b.life.setStill(still());
      // The winner takes bow after bow; the others clap along now and then.
      if (!still() && (b.next -= dt) <= 0) {
        b.life.react(i === 0 || i % 2 ? 'cheer' : 'claim', i === 0 ? 5 : 1.6);
        b.next = i === 0 ? 6.5 : 4 + i * 0.7;
      }
      b.life.step(still() ? 0 : dt);
    });
    for (let i = 0; i < PETALS; i++) {
      const fall = (hash01(i, 11) * 3.4 + t * (0.32 + hash01(i, 12) * 0.25)) % 3.4;
      at.set((hash01(i, 13) - 0.5) * 7 + Math.sin(t * 1.1 + i) * 0.25, 3 - fall, (hash01(i, 14) - 0.6) * 2.6);
      euler.set(t * 1.4 + i, i, t * 1.1);
      petals.setMatrixAt(i, m.compose(at, quat.setFromEuler(euler), one));
    }
    petals.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function resize(): void {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Wide enough for everyone on the podium, however narrow the screen.
    const half = shown.length > 5 ? 3.2 : shown.length > 3 ? 2.6 : shown.length > 1 ? 1.75 : 1.1;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(1.15 / tan, half / (tan * camera.aspect));
    camera.position.set(0, 0.75 + distance * 0.2, distance);
    camera.lookAt(0, 0.72, 0);
    camera.updateProjectionMatrix();
    draw(clock);
  }

  let clock = 1.2;
  let last = 0;
  let raf = 0;
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  function frame(now: number): void {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    clock += dt;
    last = now;
    draw(clock, dt);
    // A still podium draws this once and stops.
    raf = still() ? 0 : requestAnimationFrame(frame);
  }
  function wake(): void {
    last = 0;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  motion?.addEventListener?.('change', wake);
  wake();

  return {
    dispose() {
      cancelAnimationFrame(raf);
      motion?.removeEventListener?.('change', wake);
      observer.disconnect();
      for (const o of owned) o.dispose();
      for (const model of models.values()) {
        model.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      }
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}
