// #8405: a virtual robot is drawn see-through with its tooltip, and robots
// sharing a square are nudged apart so neither hides the other.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Board } from './Board';
import { createGame, spinCycle } from '../../engine';
import { initialVisual } from '../replay/visualState';
import { VIRTUAL_TIP } from '../help/pieces';

function robotTag(html: string, player: string): string {
  const at = html.indexOf(`data-testid="robot-${player}"`);
  return html.slice(html.lastIndexOf('<div', at), html.indexOf('>', at) + 1);
}

describe('virtual robots on the DOM board (#8405)', () => {
  const game = createGame(spinCycle(), ['a', 'b'], 7);
  const visual = initialVisual(game);
  visual.robots[1] = { ...visual.robots[1], pos: { ...visual.robots[0].pos }, virtual: true };
  const html = renderToStaticMarkup(<Board board={game.board} visual={visual} />);

  it('marks the virtual robot and gives it the tooltip; the solid one gets neither', () => {
    const b = robotTag(html, 'b');
    expect(b).toContain('data-virtual="true"');
    expect(b).toContain(`title="${VIRTUAL_TIP}"`);
    const a = robotTag(html, 'a');
    expect(a).not.toContain('data-virtual');
    expect(a).not.toContain('title=');
  });

  it('nudges the second robot on a square aside, and leaves the first where it is', () => {
    const { x, y } = visual.robots[0].pos;
    expect(robotTag(html, 'a')).toContain(`translate(calc(var(--tile) * ${x}), calc(var(--tile) * ${y}))`);
    expect(robotTag(html, 'b')).toContain(
      `translate(calc(var(--tile) * ${x + 0.22}), calc(var(--tile) * ${y - 0.22}))`,
    );
  });
});
