// `npm run art`: re-render the six seat-robot sprites (public/robots/robot-N.png)
// from the Astra bot modules (src/components/board3d/astra), headlessly.
//
// Since #8197 the seat robots are three.js modules, not Blender models, so the
// sprites are rendered by three.js too: scripts/e2e/astra_sprites.py opens
// scripts/sprites/astra-sprites.html on a running dev server and saves what it
// draws. Start `npm run dev` first. Set PLAYWRIGHT_PYTHON to a Python that has
// Playwright installed (a venv, never the global interpreter).
//
//   npm run art -- --base http://localhost:5173/
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const python = process.env.PLAYWRIGHT_PYTHON || 'python';
const r = spawnSync(python, [path.join(root, 'scripts/e2e/astra_sprites.py'), ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(r.status ?? 1);
