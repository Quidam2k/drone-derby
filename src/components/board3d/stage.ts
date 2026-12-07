// The board's stage (glow-up G1, #7555): a shadow-catching ground plane under
// the board, so it sits on something instead of floating in the page colour.
//
// The backdrop itself is CSS (.stage-factory / .stage-meadow on the viewport,
// behind the transparent canvas), which costs no draw call. This plane is the
// one draw call that grounds the board: a ShadowMaterial draws nothing but the
// shadow the board and its pieces cast past their own edges.
import * as THREE from 'three';

export interface GroundShadow {
  /** Centre the plane under a board of `span` tiles, `y` below its top. */
  fit(cx: number, cz: number, span: number, y: number): void;
  dispose(): void;
}

export function addGroundShadow(scene: THREE.Scene, opacity = 0.32): GroundShadow {
  const geom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.ShadowMaterial({ opacity, depthWrite: false });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  scene.add(mesh);
  return {
    fit(cx, cz, span, y) {
      mesh.position.set(cx, y, cz);
      // Wide enough to catch the shadow the key light throws off the far side.
      mesh.scale.setScalar(span * 3);
    },
    dispose() {
      scene.remove(mesh);
      geom.dispose();
      mat.dispose();
    },
  };
}
