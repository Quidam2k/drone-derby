import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HEX_BOARDS } from '../engine';
import { simulateRace } from '../engine/__tests__/courseSim';
import { initialVisual } from './hexVisualState';
import { atTheStart, noteRace, opensNow } from './openingShot';

const turns = simulateRace(HEX_BOARDS[0], 6, 0).turns;
const shown = (turn: number) => ({ board: HEX_BOARDS[0], visual: initialVisual(turns[turn].prevState) });

describe('when the opening plays (#8436)', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    return () => vi.unstubAllGlobals();
  });

  it('plays once at the start of a game, and not again after a reload', () => {
    expect(opensNow(shown(0))).toBe(true);
    expect(opensNow(shown(0))).toBe(false);
  });

  it('never plays mid-race, nor over a replay of turn 1', () => {
    expect(opensNow(shown(3))).toBe(false);
    expect(opensNow({ ...shown(0), events: turns[0].events })).toBe(false);
  });

  it('plays for the next game on the same course', () => {
    opensNow(shown(0));
    noteRace({ ...shown(0), events: turns[0].events });
    expect(opensNow(shown(0))).toBe(false);
    noteRace(shown(3));
    expect(opensNow(shown(0))).toBe(true);
  });

  it('knows the start on every course', () => {
    for (const board of HEX_BOARDS) {
      expect(atTheStart({ board, visual: initialVisual(simulateRace(board, 6, 0).turns[0].prevState) }), board.name).toBe(true);
    }
  });

  it('stays quiet where nothing can be remembered', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(opensNow(shown(0))).toBe(false);
  });
});
