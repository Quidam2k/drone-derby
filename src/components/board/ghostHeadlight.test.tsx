// #8390: a preview ghost wears a headlight so you can see which way it ends up facing.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Board } from './Board';
import { createGame, spinCycle } from '../../engine';
import { ghostCoversRobot, ghostMarks } from './ghosts';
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

describe('stacked headlights (#8403)', () => {
  const marks = ghostMarks([
    { register: 1, pos: { x: 3, y: 3 }, facing: 'E', alive: true },
    { register: 2, pos: { x: 3, y: 3 }, facing: 'S', alive: true },
  ]);

  it('two ghosts on one square are one mark with the latest facing', () => {
    expect(marks).toHaveLength(1);
    expect(marks[0].facing).toBe('S');
  });

  it('the live robot only yields its beam to a ghost of its own seat on its square', () => {
    const g = { marks, seat: 0 };
    expect(ghostCoversRobot(g, 0, { x: 3, y: 3 })).toBe(true);
    expect(ghostCoversRobot(g, 0, { x: 4, y: 3 })).toBe(false);
    expect(ghostCoversRobot(g, 1, { x: 3, y: 3 })).toBe(false);
    expect(ghostCoversRobot(undefined, 0, { x: 3, y: 3 })).toBe(false);
  });

  it('the flat board tags a covered robot so its headlight is hidden', () => {
    const game = createGame(spinCycle(), ['a', 'b'], 7);
    const visual = initialVisual(game);
    const here = visual.robots[0].pos;
    const covering = ghostMarks([{ register: 1, pos: here, facing: 'W', alive: true }]);
    const html = renderToStaticMarkup(
      <Board board={game.board} visual={visual} ghosts={{ marks: covering, seat: 0, trail: [] }} />,
    );
    expect(html).toContain('headlight-covered');
    expect(renderToStaticMarkup(<Board board={game.board} visual={visual} />)).not.toContain('headlight-covered');
  });
});

