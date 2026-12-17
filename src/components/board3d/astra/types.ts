// The shape of one Astra bot module (./rollo.js etc.): a GPT-6.3 design
// (#7809) drawn procedurally with three.js. Each module has a sibling .d.ts
// that points here, so the plain-JS modules stay exactly as designed and
// TypeScript still checks every call into them.
import type * as THREE from 'three';

export interface AstraMeta {
  id: string;
  name: string;
  tagline: string;
  silhouette: string;
  /** The named joints (THREE.Group) the module builds for animation. */
  parts: string[];
}

export interface AstraOpts {
  /** Main paint. Defaults to the design's own colour. */
  color?: number;
  accent?: number;
  /** The contact sheet's display puck. The game passes false. */
  base?: boolean;
}

/**
 * The slice of three.js the modules draw with. The game hands them exactly
 * this, never the whole namespace: a namespace object passed into a function
 * defeats tree-shaking and drags all of three.js (~150 KB) into the bundle.
 * A module that starts using another class fails the typecheck here first.
 */
export type AstraThree = Pick<
  typeof THREE,
  | 'BoxGeometry'
  | 'CatmullRomCurve3'
  | 'CylinderGeometry'
  | 'ExtrudeGeometry'
  | 'Group'
  | 'LatheGeometry'
  | 'Mesh'
  | 'MeshStandardMaterial'
  | 'Shape'
  | 'SphereGeometry'
  | 'TorusGeometry'
  | 'TubeGeometry'
  | 'Vector2'
  | 'Vector3'
>;

export type AstraBuild = (three: AstraThree, opts?: AstraOpts) => THREE.Group;

export interface AstraModule {
  meta: AstraMeta;
  build: AstraBuild;
}
