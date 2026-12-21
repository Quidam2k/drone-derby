// #8389: a couch controller phone shows the board AND the cards together.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProgrammingView } from './ProgrammingView';
import { createGame, spinCycle } from '../../engine';

describe('controller phone layout (#8389)', () => {
  const game = createGame(spinCycle(), ['a', 'b'], 7);
  const html = (compactBoard: boolean) =>
    renderToStaticMarkup(<ProgrammingView game={game} seat={0} onSubmit={() => {}} compactBoard={compactBoard} />);

  it('compact mode renders the board, registers and hand at once, with no view switch', () => {
    const out = html(true);
    expect(out).toContain('compact-board');
    expect(out).toContain('game-layout');
    expect(out).toContain('data-testid="registers"');
    expect(out).toContain('data-testid="hand"');
    expect(out).not.toContain('couch-view-switch');
  });

  it('the normal view is not tagged compact', () => {
    expect(html(false)).not.toContain('compact-board');
  });

  it('the hex programming view tags compact mode the same way and has no switch', () => {
    const src = readFileSync('src/hex/components/HexProgrammingView.tsx', 'utf8');
    expect(src).toContain('compact-board');
    expect(src).not.toContain('CouchViewSwitch');
  });
});
