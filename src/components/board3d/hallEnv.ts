// What the derby's metal reflects (#8435): the hall itself, not three's stock
// grey room. A dark box with warm lamp banks overhead, the two cyan kerbs, the
// amber stands and the furnace glow from underneath, blurred into one small
// environment map when the scene starts.
//
// A flat deck seen from the default camera reflects the band of ceiling north
// of the board, 30 to 60 degrees up, so that is where the lamps hang.

import * as THREE from 'three';

interface Panel {
  at: [number, number, number];
  size: [number, number, number];
  color: number;
  power: number;
}

const PANELS: readonly Panel[] = [
  // The lamp banks the key light stands in for, and a dimmer pair further back.
  { at: [-7, 9, -5], size: [5, 0.2, 1.4], color: 0xffd9a8, power: 26 },
  { at: [6, 9.6, -7.5], size: [7, 0.2, 0.7], color: 0xffe6c8, power: 13 },
  { at: [-2, 9.6, 4], size: [9, 0.2, 0.5], color: 0xdfe9ff, power: 7 },
  // The kerbs and the stands' step lights.
  { at: [-9.8, 0.4, 0], size: [0.2, 0.5, 18], color: 0x3fd0ff, power: 9 },
  { at: [9.8, 0.4, 0], size: [0.2, 0.5, 18], color: 0x3fd0ff, power: 9 },
  { at: [-9.8, 2.4, 0], size: [0.2, 0.3, 14], color: 0xff9a3c, power: 6 },
  { at: [9.8, 2.4, 0], size: [0.2, 0.3, 14], color: 0xff9a3c, power: 6 },
  // The big screen, and a cool wash that edges everything from behind.
  { at: [0, 4.2, -9.8], size: [8, 2.4, 0.2], color: 0x58d6ff, power: 3.2 },
  { at: [8, 6.5, -9.4], size: [3, 4, 0.2], color: 0x7fb4ff, power: 5 },
  // The furnace, down the drop.
  { at: [0, -9.6, 0], size: [18, 0.2, 18], color: 0xff5a1c, power: 0.55 },
];

/** Render the hall into a reflection map. The caller owns (and disposes) the target. */
export function hallEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mats: THREE.Material[] = [];
  const room = new THREE.MeshBasicMaterial({ color: 0x0b1020, side: THREE.BackSide });
  mats.push(room);
  const shell = new THREE.Mesh(box, room);
  shell.scale.set(20, 20, 20);
  scene.add(shell);
  for (const p of PANELS) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.power) });
    mats.push(m);
    const mesh = new THREE.Mesh(box, m);
    mesh.position.set(...p.at);
    mesh.scale.set(...p.size);
    scene.add(mesh);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  box.dispose();
  for (const m of mats) m.dispose();
  return target;
}
