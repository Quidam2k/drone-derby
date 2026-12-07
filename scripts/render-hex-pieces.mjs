// Drives the Hedgerow Hustle 3D tile pieces: `npm run art:hex-pieces`.
// Writes public/models/hex-pieces.glb -- ants, the Magic Missile plinth and
// crystal, the Trapdoor Spider's burrow, lid and spider. Nothing is rendered.
import path from 'node:path';
import { root, runBlender } from './blender-path.mjs';

runBlender('hex_pieces.py', ['--out', path.join(root, 'public/models/hex-pieces.glb')], 'hex pieces');
