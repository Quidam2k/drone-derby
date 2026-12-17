// A review filmstrip for #8197: each seat bot driving FORWARD, caught at four
// moments 8 ms apart, seen from its right side with the camera following it.
// The gap is short on purpose: a whole 60 fps frame turns a small slick past
// one spoke spacing, and the strip would show it spinning backwards. Forward is
// screen-right, so a wheel's key or spoke should travel clockwise (top moving
// right), legs should be mid-stride and the pogo off the deck. The real
// RobotRig drives the parts, exactly as on the board.
//
// Opened headlessly by scripts/e2e/astra_sprites.py --gaits <png>.
import * as THREE from 'three';
import { mergeByMaterial, RobotRig, SEAT_COLORS, SEATS } from '/src/components/board3d/robots.ts';
import { buildAstra } from '/src/components/board3d/astra/index.ts';

declare global {
  interface Window {
    __astraGaits?: string;
    __astraGaitsError?: string;
  }
}

const CELL_W = 260;
const CELL_H = 200;
const WARMUP = 3; // full frames before the first shot, so it is up to speed
const FRAME = 1 / 60;
const GAP = 0.008; // seconds between shots
const SHOTS = 4;

function main(): void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(CELL_W, CELL_H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const out = document.createElement('canvas');
  out.width = CELL_W * SHOTS;
  out.height = CELL_H * SEATS;
  const ctx = out.getContext('2d')!;
  document.body.appendChild(out);

  for (let seat = 0; seat < SEATS; seat++) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x252b3a);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 5, 2);
    scene.add(sun);
    // Tile grid on the floor, so the travel itself is visible.
    const grid = new THREE.GridHelper(12, 12, 0x5b6478, 0x3a4152);
    grid.position.set(0.5, 0.001, -2.5);
    scene.add(grid);

    const rig = new RobotRig(mergeByMaterial(buildAstra(seat, SEAT_COLORS[seat])), seat);
    scene.add(rig.object);
    // Facing north (-Z), then one tile forward.
    rig.setTarget({ x: 0, y: 0 }, 'N');
    rig.snap();
    rig.setTarget({ x: 0, y: -1 }, 'N');

    const cam = new THREE.PerspectiveCamera(30, CELL_W / CELL_H, 0.05, 50);
    for (let i = 0; i < WARMUP; i++) rig.step(FRAME);
    for (let col = 0; col < SHOTS; col++) {
      if (col > 0) rig.step(GAP);
      const at = rig.object.position;
      // From the bot's right (+X), a little above: forward (-Z) is screen-right.
      cam.position.set(at.x + 2.2, 0.75, at.z);
      cam.lookAt(at.x, 0.3, at.z);
      renderer.render(scene, cam);
      ctx.drawImage(renderer.domElement, col * CELL_W, seat * CELL_H);
      ctx.fillStyle = '#f2ead8';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(`seat ${seat} - +${col * GAP * 1000} ms`, col * CELL_W + 8, seat * CELL_H + 18);
    }
    rig.dispose();
  }
  renderer.dispose();
  window.__astraGaits = out.toDataURL('image/png');
}

try {
  main();
} catch (err) {
  window.__astraGaitsError = String(err);
}
