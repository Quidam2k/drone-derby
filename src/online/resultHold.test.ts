import { describe, expect, it } from 'vitest';
import { holdResult, minProgramMs, RESULT_HOLD_MIN_PROGRAM_MS, type ResultHoldInput, tvStartTurn, unseenTurns } from './resultHold';

const base: ResultHoldInput = {
  controller: true,
  status: 'finished',
  currentTurn: 8,
  tvPlayedThrough: 6,
  releasedThrough: 0,
  turnDeadline: null,
  turnTimerMs: null,
  now: 1_000_000,
};

describe('holdResult: the winner (#8396)', () => {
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
    expect(holdResult({ ...base, releasedThrough: 7 })).toBe(false);
  });
  it('never holds in the lobby', () => {
    expect(holdResult({ ...base, status: 'lobby' })).toBe(false);
  });
});

describe('holdResult: every turn (#8414)', () => {
  const active: ResultHoldInput = { ...base, status: 'active', currentTurn: 4, tvPlayedThrough: 2 };

  it('holds the new hand and damage while the TV replays the turn', () => {
    expect(holdResult(active)).toBe(true);
  });
  it('lets go once the TV has played it', () => {
    expect(holdResult({ ...active, tvPlayedThrough: 3 })).toBe(false);
  });
  it('holds nothing before the first turn has run', () => {
    expect(holdResult({ ...active, currentTurn: 1, tvPlayedThrough: 0 })).toBe(false);
  });
  it('a skip only covers its own turn', () => {
    expect(holdResult({ ...active, releasedThrough: 3 })).toBe(false);
    expect(holdResult({ ...active, currentTurn: 5, tvPlayedThrough: 3, releasedThrough: 3 })).toBe(true);
  });
  it('never holds a phone that replays turns itself, or with no TV', () => {
    expect(holdResult({ ...active, controller: false })).toBe(false);
    expect(holdResult({ ...active, tvPlayedThrough: null })).toBe(false);
  });
  it('lets go in a timed game when the programming time runs low', () => {
    const timed = { ...active, turnTimerMs: 120_000 };
    const deadline = active.now + RESULT_HOLD_MIN_PROGRAM_MS;
    expect(holdResult({ ...timed, turnDeadline: deadline + 1 })).toBe(true);
    expect(holdResult({ ...timed, turnDeadline: deadline })).toBe(false);
  });
  it('a short timer keeps half its time for programming', () => {
    expect(minProgramMs(30_000)).toBe(15_000);
    expect(minProgramMs(60_000)).toBe(RESULT_HOLD_MIN_PROGRAM_MS);
    expect(minProgramMs(null)).toBe(RESULT_HOLD_MIN_PROGRAM_MS);
    const short = { ...active, turnTimerMs: 30_000 };
    expect(holdResult({ ...short, turnDeadline: active.now + 20_000 })).toBe(true);
    expect(holdResult({ ...short, turnDeadline: active.now + 15_000 })).toBe(false);
  });
  it('ignores a TV that fell more than a turn behind (closed or asleep)', () => {
    expect(holdResult({ ...active, tvPlayedThrough: 1 })).toBe(false);
    expect(holdResult({ ...base, tvPlayedThrough: 5 })).toBe(false);
  });
  it('the turn clock never cuts short the winner hold', () => {
    expect(holdResult({ ...base, turnDeadline: base.now })).toBe(true);
  });
});

describe('unseenTurns: what the lobby list may reveal', () => {
  it('a host without a seat has seen only what the TV has played', () => {
    // Turn 7 just ended the game; the TV is still playing it.
    expect(unseenTurns(8, 6)).toBe(1);
    expect(unseenTurns(8, 7)).toBe(0);
  });
  it('no TV has ever reported: nothing to wait for', () => {
    expect(unseenTurns(8, null)).toBe(0);
  });
  it('never goes negative', () => {
    expect(unseenTurns(1, 5)).toBe(0);
  });
});

describe('tvStartTurn: a TV that opens or reloads', () => {
  it('mid-replay of the newest turn, plays that turn and keeps the phones holding', () => {
    // Turn 7 just ended; one TV is still on it (reported 6).
    const start = tvStartTurn(8, 6);
    expect(start).toBe(6);
    expect(holdResult({ ...base, tvPlayedThrough: Math.max(6, start) })).toBe(true);
  });
  it('covers turn 1 too', () => {
    expect(tvStartTurn(2, 0)).toBe(0);
  });
  it('skips the backlog when the newest turn has already played', () => {
    expect(tvStartTurn(8, 7)).toBe(7);
  });
  it('skips the backlog on the first TV ever, and after a long gap', () => {
    expect(tvStartTurn(8, null)).toBe(7);
    expect(tvStartTurn(8, 3)).toBe(7);
  });
  it('a fresh game starts with nothing to play', () => {
    expect(tvStartTurn(1, null)).toBe(0);
    expect(tvStartTurn(1, 0)).toBe(0);
  });
});
