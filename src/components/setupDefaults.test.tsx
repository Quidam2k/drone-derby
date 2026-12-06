// #16232/#16235: a blank name box plays as its "Player N" placeholder, so a
// fresh setup screen can start with zero typing, and a greyed-out Start always
// says why on screen (not only on hover).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SetupScreen } from './programming/SetupScreen';
import { HexSetup } from '../hex/components/HexScreens';
import { HEX_COURSES, DEFAULT_HEX_COURSE } from '../online/gameKinds';
import { defaultPlayerName, freeDefaultName } from '../online/playerNames';

/** The <button> carrying this data-testid, as markup. */
function buttonTag(html: string, testId: string): string {
  const m = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  if (!m) throw new Error(`no button ${testId}`);
  return m[0];
}

describe('default player names', () => {
  it('a seat defaults to the "Player N" its box shows', () => {
    expect([0, 1, 2].map(defaultPlayerName)).toEqual(['Player 1', 'Player 2', 'Player 3']);
  });

  it('skips a default someone already typed, case-blind', () => {
    expect(freeDefaultName(2, ['Ann', 'player 3'])).toBe('Player 4');
    expect(freeDefaultName(1, ['Player 1'])).toBe('Player 2');
  });
});

describe('classic hot-seat setup', () => {
  it('blank names: Start game is enabled with no reason line', () => {
    const html = renderToStaticMarkup(<SetupScreen onStart={() => {}} />);
    expect(buttonTag(html, 'start-game')).not.toContain('disabled');
    expect(html).not.toContain('data-testid="start-reason"');
  });
});

describe('Hedgerow Hustle hot-seat setup', () => {
  it('blank names: Start race waits only on racers, and says so on screen and on hover', () => {
    const html = renderToStaticMarkup(
      <HexSetup board={HEX_COURSES[DEFAULT_HEX_COURSE]} onStart={() => {}} />,
    );
    const start = buttonTag(html, 'start-game');
    expect(start).toContain('disabled');
    expect(start).toMatch(/title="Everyone needs a racer/);
    expect(html).toMatch(/data-testid="start-reason"[^>]*>Everyone needs a racer/);
    // The names are not the blocker: nothing on screen asks for one.
    expect(html).not.toMatch(/same name|non-empty name/);
  });
});
