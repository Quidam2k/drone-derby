// HEX_PIECE_NAMES and hex_pieces.py's PIECES table are the same list written
// twice, once per language, with nothing linking them -- the trap
// tileKit.pieces.test.ts exists for. A name only one side knows is a piece
// that silently never loads, and the board quietly keeps its flat marks.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { HEX_PIECE_NAMES } from './hexPieces';

const py = readFileSync(
  fileURLToPath(new URL('../../../scripts/blender/hex_pieces.py', import.meta.url)),
  'utf8',
);

function piecesInBlenderScript(): string[] {
  const table = py.match(/^PIECES = \[$([\s\S]*?)^\]$/m);
  if (!table) throw new Error('hex_pieces.py has no PIECES table -- did the export shape change?');
  return [...table[1].matchAll(/^\s*\('([a-z_]+)',/gm)].map((m) => m[1]);
}

describe('the hex piece list matches hex_pieces.py', () => {
  const blender = piecesInBlenderScript();

  it('parsed a plausible table', () => {
    expect(blender).toContain('ant');
    expect(blender).toContain('spider');
  });

  it('is the same list on both sides, no duplicates', () => {
    expect([...HEX_PIECE_NAMES].sort()).toEqual([...blender].sort());
    expect(new Set(HEX_PIECE_NAMES).size).toBe(HEX_PIECE_NAMES.length);
  });

  it('the npm script that builds it exists', () => {
    const pkg = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts['art:hex-pieces']).toContain('render-hex-pieces');
  });
});
