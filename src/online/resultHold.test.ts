import { describe, expect, it } from 'vitest';
import { holdResult, type ResultHoldInput } from './resultHold';

const base: ResultHoldInput = {
  controller: true,
  status: 'finished',
  currentTurn: 8,
  tvPlayedThrough: 6,
  released: false,
};

describe('holdResult (#8396)', () => {
  it('holds while the TV is still on a turn before the last', () => {
    expect(holdResult(base)).toBe(true);
  });
  it('lets go once the TV has played the final turn', () => {
    expect(holdResult({ ...base, tvPlayedThrough: 7 })).toBe(false);
  });
  it('never holds a phone that replays turns itself', () => {
    expect(holdResult({ ...base, controller: false })).toBe(false);
  });
  it('does not wait on a TV that never reported', () => {
    expect(holdResult({ ...base, tvPlayedThrough: null })).toBe(false);
  });
  it('lets the player skip the wait', () => {
    expect(holdResult({ ...base, released: true })).toBe(false);
  });
  it('only applies once the game is finished', () => {
    expect(holdResult({ ...base, status: 'active' })).toBe(false);
  });
});
