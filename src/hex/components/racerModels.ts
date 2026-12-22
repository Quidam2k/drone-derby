// The racers' 3D models, shared by the board and the winners' podium.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeByMaterial, SEAT_COLORS } from '../../components/board3d/robots';
import type { RacerId } from '../engine';
import { racerModelUrl } from './hexBoardShared';

/** critters.py models at portrait proportions; the board wants them bigger. */
const RACER_SCALE = 1.45;

/** The named racers' models. One that fails to load is absent, and the caller falls back. */
export async function loadRacerModels(ids: readonly RacerId[]): Promise<Map<RacerId, THREE.Group>> {
  const loader = new GLTFLoader();
  const loaded = await Promise.all(
    ids.map((id) =>
      loader
        .loadAsync(racerModelUrl(id))
        .then((gltf) => {
          const body = mergeByMaterial(gltf.scene);
          body.scale.setScalar(RACER_SCALE);
          return [id, body] as const;
        })
        .catch((err) => {
          console.warn(`[hex3d] racer ${id} failed to load`, err);
          return null;
        }),
    ),
  );
  // In the order asked for, not the order the downloads happened to finish.
  return new Map(loaded.filter((x) => x !== null));
}

/** Tint a racer's scarf (Blender material `scarf`) to its seat colour. */
export function tintScarf(racer: THREE.Object3D, seat: number): void {
  racer.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (m.name === 'scarf') m.color.set(SEAT_COLORS[seat % SEAT_COLORS.length]);
  });
}
