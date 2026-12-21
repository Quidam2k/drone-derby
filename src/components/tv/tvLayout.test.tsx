// #8388: the TV folds the done/waiting badge into the player cards and shows
// the board key open.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlayerStrip, type SeatStatus } from '../board/PlayerStrip';
import { ClassicBoardLegend } from '../help/ClassicBoardLegend';
import { createGame, spinCycle } from '../../engine';
import { initialVisual } from '../replay/visualState';

describe('TV player cards and key', () => {
  const game = createGame(spinCycle(), ['a', 'b'], 7);
  const visual = initialVisual(game);

  it('wears a ready / thinking badge per seat and tags the strip tv-status', () => {
    const status: SeatStatus = (seat) =>
      seat === 0 ? { text: '✓ ready', ready: true } : { text: '⏳ thinking', ready: false };
    const html = renderToStaticMarkup(<PlayerStrip visual={visual} checkpointTarget={3} status={status} />);
    expect(html).toContain('data-testid="tv-status"');
    expect(html).toContain('✓ ready');
    expect(html).toContain('⏳ thinking');
    expect(html.match(/player-card[^"]* ready/g)).toHaveLength(1);
  });

  it('a phone strip has no badge and no tv-status tag', () => {
    const html = renderToStaticMarkup(<PlayerStrip visual={visual} checkpointTarget={3} />);
    expect(html).not.toContain('tv-status');
    expect(html).not.toContain('seat-status');
  });

  it('the key renders open only when asked', () => {
    expect(renderToStaticMarkup(<ClassicBoardLegend board={game.board} open />)).toMatch(/<details[^>]* open/);
    expect(renderToStaticMarkup(<ClassicBoardLegend board={game.board} />)).not.toMatch(/<details[^>]* open/);
  });
});
