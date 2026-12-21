// #8390: a preview ghost wears a headlight so you can see which way it ends up facing.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Board } from './Board';
import { createGame, spinCycle } from '../../engine';
import { ghostMarks } from './ghosts';
import { initialVisual } from '../replay/visualState';

describe('ghost headlight (DOM board)', () => {
  it('draws a headlight on every live ghost, and none on the death wreck', () => {
    const game = createGame(spinCycle(), ['a', 'b'], 7);
    const marks = ghostMarks([
      { register: 1, pos: { x: 2, y: 2 }, facing: 'E', alive: true },
      { register: 2, pos: { x: 4, y: 2 }, facing: 'S', alive: true },
      { register: 3, pos: { x: 6, y: 2 }, facing: 'S', alive: false },
    ]);
    const html = renderToStaticMarkup(
      <Board
        board={game.board}
        visual={initialVisual(game)}
        ghosts={{ marks, seat: 0, trail: [] }}
      />,
    );
    const ghostHtml = html.slice(html.indexOf('robot ghost'));
    const ghosts = ghostHtml.split('data-testid="robot-ghost"').slice(1);
    expect(ghosts).toHaveLength(3);
    expect(ghosts.filter((g) => g.includes('robot-headlight'))).toHaveLength(2);
  });
});
