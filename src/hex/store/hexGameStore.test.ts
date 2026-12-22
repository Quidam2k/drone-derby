import { describe, expect, it } from 'vitest';
import { FIRST_MEADOW, createGame } from '../engine';
import { resumeSave } from './hexGameStore';

const saved = (over: object = {}) =>
  ({
    version: 2,
    screen: 'handoff',
    game: createGame(FIRST_MEADOW, ['Ann', 'Bo'], 7, ['fox', 'hare']),
    initialSeed: 7,
    currentSeat: 1,
    pendingPrograms: {},
    pendingFacings: {},
    pendingPowerDown: [],
    ...over,
  }) as Parameters<typeof resumeSave>[0];

describe('resuming a hot-seat save', () => {
  it('goes back to the same seat, behind the pass-the-device screen', () => {
    for (const screen of ['handoff', 'programming']) {
      expect(resumeSave(saved({ screen }))).toMatchObject({ screen: 'handoff', currentSeat: 1 });
    }
  });

  it('resumes a replay at the first seat of the next turn', () => {
    expect(resumeSave(saved({ screen: 'replay' }))).toMatchObject({ screen: 'handoff', currentSeat: 0 });
  });

  it('keeps a finished game finished', () => {
    expect(resumeSave(saved({ screen: 'gameover' }))).toMatchObject({ screen: 'gameover' });
  });

  it('starts clean on a save it could not play: old, bad seat, no racers, no hands', () => {
    const game = saved().game!;
    expect(resumeSave(saved({ version: 1 }))).toBeNull();
    expect(resumeSave(saved({ currentSeat: 9 }))).toBeNull();
    expect(resumeSave(saved({ game: { ...game, racers: [] } }))).toBeNull();
    expect(resumeSave(saved({ game: { ...game, hands: undefined } }))).toBeNull();
    expect(resumeSave(saved({ screen: 'zzz' }))).toMatchObject({ screen: 'handoff', currentSeat: 0 });
  });
});
