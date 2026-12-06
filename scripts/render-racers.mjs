// Drives the Blender racer art for Hedgerow Hustle: `npm run art:racers`.
// Writes public/models/racer-<species>.glb (the 3D board) and
// public/racers/<species>.png (the portraits) from the same build, CPU only.
import path from 'node:path';
import { root, runBlender } from './blender-path.mjs';

runBlender(
  'critters.py',
  ['--export-glb', '--portraits', '--glb-dir', path.join(root, 'public/models'), '--png-dir', path.join(root, 'public/racers')],
  'racers',
);
