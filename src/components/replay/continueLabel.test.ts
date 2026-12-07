import { describe, expect, it } from 'vitest';
import { continueLabel } from './continueLabel';

describe('continueLabel', () => {
  it('names the next turn', () => {
    expect(continueLabel(3, [{ type: 'register-started' }], 2)).toBe('On to turn 4 →');
  });

  it('points at the result when the turn was won', () => {
    expect(continueLabel(7, [{ type: 'game-won' }], 2)).toBe('See how it ended →');
  });

  it('points at the result when everyone left was eliminated (no game-won event)', () => {
    const events = [{ type: 'player-eliminated' }, { type: 'player-eliminated' }];
    expect(continueLabel(5, events, 2)).toBe('See how it ended →');
    expect(continueLabel(5, events.slice(1), 2)).toBe('On to turn 6 →');
  });
});
