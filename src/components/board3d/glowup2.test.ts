// Glow-up 2 (#7970): a gear's colour says which way it turns, and both
// renderers have to say it the same way.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BELT_LED, GEAR_TINT } from './boardMesh';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

describe('glow-up 2 piece colours', () => {
  it('turn directions get different gear colours', () => {
    expect(GEAR_TINT.cw).not.toBe(GEAR_TINT.ccw);
  });

  it('the DOM gear sprite uses the 3D gear tints', () => {
    const sprites = readFileSync('src/components/board/sprites.tsx', 'utf8');
    expect(sprites).toContain(`cw ? '${hex(GEAR_TINT.cw)}' : '${hex(GEAR_TINT.ccw)}'`);
  });

  it('express belts light up differently from normal belts', () => {
    expect(BELT_LED.express).not.toBe(BELT_LED.normal);
  });
});
