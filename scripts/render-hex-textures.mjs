// Drives the Hedgerow Hustle board textures: `npm run art:hex-textures`.
// Writes public/textures/hex/*.png -- near-white detail passes the tile
// colours tint. Nothing is rendered.
import path from 'node:path';
import { root, runBlender } from './blender-path.mjs';

runBlender('hex_textures.py', ['--out-dir', path.join(root, 'public/textures/hex')], 'hex textures');
