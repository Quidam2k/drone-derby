// The racers' 3D models, shared by the board, the crowd and the winners' podium,
// and the rig that puts one on the board: RobotRig still owns where a racer is
// and which way it faces; ./critterLife makes it an animal.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RobotRig, SEAT_COLORS } from '../../components/board3d/robots';
import type { RacerId } from '../engine';
import { CritterLife } from './critterLife';
import { racerModelUrl } from './hexBoardShared';
import { coatUniforms, dressCoat, growFur, type CoatUniforms } from './racerFur';

/** critters.py models in its own units; the board wants them filling their hex. */
const RACER_SCALE = 1.8;
/** How solid a planned move's ghost is. */
const GHOST_OPACITY = 0.55;

/**
 * The named racers' models. One that fails to load is absent, and the caller falls back.
 * `lite` draws them in a third of the triangles: a phone's racers.
 */
export async function loadRacerModels(ids: readonly RacerId[], lite = false): Promise<Map<RacerId, THREE.Group>> {
  const loader = new GLTFLoader();
  const loaded = await Promise.all(
    ids.map((id) =>
      loader
        .loadAsync(racerModelUrl(id))
        .then((gltf) => [id, racerTemplate(gltf.scene, lite)] as const)
        .catch((err) => {
          console.warn(`[hex3d] racer ${id} failed to load`, err);
          return null;
        }),
    ),
  );
  // In the order asked for, not the order the downloads happened to finish.
  return new Map(loaded.filter((x) => x !== null));
}

/** Each full coat's low-poly twin: the crowd wears it, and fur shells grow from it. */
const liteOf = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** A loaded .glb, sized for the board and ready to be cloned: one coat, one scarf, and the bones. */
export function racerTemplate(scene: THREE.Object3D, lite = false): THREE.Group {
  const racer = scene.getObjectByName('racer') ?? scene;
  const body = new THREE.Group();
  body.add(racer);
  // The run (critters.py GAITS), for ./critterLife.
  body.userData = { ...racer.userData };
  body.scale.setScalar(RACER_SCALE);
  const coat = skins(body).find((m) => (m.material as THREE.Material).name === 'coat');
  const thin = skins(body).find((m) => (m.material as THREE.Material).name === 'lite');
  if (coat && thin) {
    if (lite) {
      coat.geometry.dispose();
      coat.geometry = thin.geometry;
    }
    liteOf.set(coat.geometry, thin.geometry);
    thin.removeFromParent();
  }
  body.traverse((o) => {
    // Bones move the vertices well outside the box three measured once.
    o.frustumCulled = false;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.noAO = (mesh.material as THREE.Material).name === 'scarf';
  });
  body.updateMatrixWorld(true);
  return body;
}

const skins = (root: THREE.Object3D): THREE.SkinnedMesh[] => {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) found.push(o as THREE.SkinnedMesh);
  });
  return found;
};

/** Give a cloned racer its own bones: Object3D.clone() leaves it tied to the template's. */
function ownSkeleton(body: THREE.Object3D): THREE.Skeleton | null {
  let skeleton: THREE.Skeleton | null = null;
  for (const mesh of skins(body)) {
    skeleton ??= new THREE.Skeleton(
      mesh.skeleton.bones.map((b) => body.getObjectByName(b.name) as THREE.Bone),
      mesh.skeleton.boneInverses,
    );
    mesh.bind(skeleton, mesh.bindMatrix);
  }
  return skeleton;
}

export interface DressOptions {
  seat: number;
  /** Real fur over the coat: the high tier only. */
  fur?: boolean;
  /** Wear the low-poly coat: the crowd, and preview ghosts. */
  lite?: boolean;
  /** A scarf that is not the seat's colour: those belong to the racers. */
  scarf?: THREE.ColorRepresentation;
  /** Who the racer glances back at. */
  camera?: THREE.Object3D;
}

/** A cloned racer with its own bones, coat, scarf colour and mind. */
export class Critter {
  readonly life: CritterLife;
  readonly uniforms: CoatUniforms = coatUniforms();
  private readonly skeleton: THREE.Skeleton | null;
  private fur: THREE.SkinnedMesh | null = null;

  /** `body` is a clone of a template whose materials are already its own. */
  constructor(body: THREE.Object3D, o: DressOptions) {
    this.skeleton = ownSkeleton(body);
    for (const mesh of skins(body)) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (material.name === 'scarf') {
        material.color.set(o.scarf ?? SEAT_COLORS[o.seat % SEAT_COLORS.length]);
        // It lies on the coat, whose shadow is shadow enough. (RobotRig turns every caster on.)
        mesh.castShadow = false;
        continue;
      }
      const thin = liteOf.get(mesh.geometry) ?? mesh.geometry;
      dressCoat(mesh, this.uniforms);
      if (o.fur) this.fur = growFur(mesh, thin, this.uniforms);
      if (o.lite) mesh.geometry = thin;
    }
    this.life = new CritterLife(body, { seat: o.seat, coat: this.uniforms, camera: o.camera });
  }

  /** Fur on or off: off while see-through, when its layers would show through each other. */
  setFurry(on: boolean): void {
    if (!this.fur) return;
    this.fur.visible = on;
    this.uniforms.uFurred.value = on ? 1 : 0;
  }

  /** For good: one of the first things to go when the device cannot keep up. */
  shave(): void {
    this.setFurry(false);
    this.fur?.removeFromParent();
    (this.fur?.material as THREE.Material | undefined)?.dispose();
    this.fur = null;
  }

  /** The materials are the caller's (RobotRig disposes its own); the bones are ours. */
  dispose(): void {
    this.skeleton?.dispose();
  }
}

/** A racer standing on its own (the crowd, the podium): move `object`, never the body inside it. */
export function makeCritter(template: THREE.Object3D, o: DressOptions): { object: THREE.Group; critter: Critter } {
  const object = new THREE.Group();
  const body = template.clone(true);
  object.add(body);
  for (const mesh of skins(body)) mesh.material = (mesh.material as THREE.Material).clone();
  return { object, critter: new Critter(body, o) };
}

let lanternTexture: THREE.Texture | null | undefined;
/** Lantern light on the ground: a warm pool, soft on every side, gone by the next hex. */
function lanternLight(): THREE.Texture | null {
  if (lanternTexture !== undefined) return lanternTexture;
  const c = typeof document === 'undefined' ? null : document.createElement('canvas');
  const g = c?.getContext('2d');
  if (!c || !g) return (lanternTexture = null);
  const w = (c.width = 96);
  const h = (c.height = 144);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const along = 1 - (y + 0.5) / h; // 0 at the lamp, 1 at the far end
      // A spreading bell, nought at the picture's edges, so there is never a line to see.
      const side = ((x + 0.5) / w - 0.5) / (0.10 + 0.17 * along);
      const across = Math.exp(-side * side) * Math.max(0, 1 - Math.abs((x + 0.5) / w - 0.5) * 2) ** 0.5;
      const lamp = THREE.MathUtils.smoothstep(along, 0, 0.3) * (1 - along) ** 1.5 * 2;
      const i = (y * w + x) * 4;
      img.data.set([255, 178 + 34 * across, 88 + 44 * across, 255 * Math.min(1, across * lamp)], i);
    }
  }
  g.putImageData(img, 0, 0);
  lanternTexture = new THREE.CanvasTexture(c);
  lanternTexture.colorSpace = THREE.SRGBColorSpace;
  return lanternTexture;
}

/**
 * Turn RobotRig's headlamp wedge into lantern light, on anything that carries one. Without the
 * finishing pass (`graded` false) it adds straight onto the green, so it goes on redder and weaker.
 */
export function lightLantern(rig: RobotRig, graded: boolean): THREE.Mesh | null {
  const beam = rig.object.children.find((c) => c.renderOrder === 2) as THREE.Mesh | undefined;
  if (!beam) return null;
  const material = beam.material as THREE.MeshBasicMaterial;
  material.map = lanternLight();
  if (graded) material.color.setScalar(0.85);
  else material.color.setRGB(0.42, 0.27, 0.2);
  beam.userData.noAO = true;
  return beam;
}

/** A racer on the board. RobotRig carries it from hex to hex; the critter inside does the living. */
export class RacerRig extends RobotRig {
  readonly critter: Critter;

  constructor(template: THREE.Group, o: DressOptions, ghost = false) {
    super(template, o.seat, ghost);
    const [body] = this.object.children;
    this.critter = new Critter(body, { ...o, fur: o.fur && !ghost, lite: o.lite || ghost });
    const beam = lightLantern(this, !!o.fur);
    if (ghost) this.object.traverse((n) => {
      // RobotRig's ghosts are pale; on bright grass a furry one vanished.
      if ((n as THREE.SkinnedMesh).isSkinnedMesh) ((n as THREE.Mesh).material as THREE.Material).opacity = GHOST_OPACITY;
    });
    if (beam) this.life.follow(beam);
  }

  get life(): CritterLife {
    return this.critter.life;
  }

  override step(dt: number): boolean {
    const moving = super.step(dt);
    return this.life.step(dt) || moving;
  }

  override hit(): void {
    super.hit();
    this.life.react('hit');
  }

  override setStill(still: boolean): void {
    super.setStill(still);
    this.life.setStill(still);
  }

  override setPoweredDown(down: boolean): void {
    super.setPoweredDown(down);
    this.life.setAsleep(down);
  }

  override setVirtual(virtual: boolean): void {
    super.setVirtual(virtual);
    this.critter.setFurry(!virtual);
  }

  override recoilWorld(dir: { x: number; z: number }, still = false): void {
    super.recoilWorld(dir, still);
    if (!still) this.life.react('startle');
  }

  override fallWorld(cause: 'pit' | 'edge', dir: { x: number; z: number } | null, still = false): void {
    super.fallWorld(cause, dir, still);
    if (!still) this.life.react('fall');
  }

  /** Put down somewhere new: nothing left over from where it was. */
  override snap(): void {
    super.snap();
    // Also called by RobotRig's own constructor path, before there is a critter.
    this.critter?.life.reset();
  }

  override respawnAtWorld(x: number, z: number, yaw: number, still = false): void {
    super.respawnAtWorld(x, z, yaw, still);
    this.life.reset();
    if (!still) this.life.react('land');
  }

  override dispose(): void {
    super.dispose();
    this.critter.dispose();
  }
}
