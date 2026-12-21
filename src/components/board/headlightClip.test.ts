// #8392: an edge robot's headlight must not spill off the board and add scroll
// bars, so the robots layer clips; speech bubbles live in their own layer so
// they are not clipped with it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('headlight clipping (DOM board)', () => {
  const css = readFileSync('src/index.css', 'utf8');
  const tsx = readFileSync('src/components/board/Board.tsx', 'utf8');

  it('the robots layer clips to the board', () => {
    expect(css).toMatch(/\.robots-layer\s*\{[^}]*overflow:\s*clip/);
  });

  it('speech bubbles render in a separate, unclipped layer', () => {
    expect(css).toMatch(/\.bubbles-layer\s*\{/);
    const robotsLayer = tsx.slice(tsx.indexOf('className="robots-layer"'), tsx.indexOf('className="bubbles-layer"'));
    expect(robotsLayer).not.toContain('speech-bubble');
    expect(tsx.slice(tsx.indexOf('className="bubbles-layer"'))).toContain('speech-bubble');
  });
});
