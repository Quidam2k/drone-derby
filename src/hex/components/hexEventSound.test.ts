import { describe, expect, it } from 'vitest';
import { axialBoard } from '../engine/__tests__/helpers';
import { setTile } from '../engine/board';
import type { HexEvent } from '../engine';
import { SOUND_NAMES } from '../../services/audio';
import { eventSound } from './hexEventPresentation';

const at = { q: 2, r: 2 };
const to = { q: 3, r: 2 };
const carried = (express = false): HexEvent => ({
  type: 'conveyor-moved',
  player: 'a',
  from: at,
  to,
  express,
});

describe('hex woodland sounds', () => {
  it('a water current splashes; an ant column rustles, faster when express', () => {
    const water = axialBoard(6, 6);
    setTile(water, at, { kind: 'water', current: 0 });
    expect(eventSound(carried(), water)?.name).toBe('hh-splash');

    const ants = axialBoard(6, 6);
    setTile(ants, at, { kind: 'conveyor', dir: 0, express: true });
    expect(eventSound(carried(true), ants)).toEqual({ name: 'hh-rustle', pitch: 1.3 });
    // No board to look at: every belt rustles.
    expect(eventSound(carried())).toEqual({ name: 'hh-rustle', pitch: 1 });
  });

  it('magic missiles and blowguns sound different', () => {
    const beam = { type: 'laser-fired' as const, path: [], origin: at, facing: 0 as const, strength: 1 };
    expect(eventSound({ ...beam, source: 'board' })?.name).toBe('hh-missile');
    expect(eventSound({ ...beam, source: 'racer', shooter: 'a' })?.name).toBe('hh-puff');
  });

  it('a trapdoor pit snaps, falling off the edge whistles, a hit squeaks', () => {
    expect(eventSound({ type: 'racer-fell', player: 'a', cause: 'pit', at })?.name).toBe('hh-snap');
    expect(eventSound({ type: 'racer-fell', player: 'a', cause: 'edge', at })?.name).toBe('hh-fall');
    expect(eventSound({ type: 'damage', player: 'a', amount: 1, total: 1 })?.name).toBe('hh-squeak');
  });

  it('a step scampers, a leap scampers lower, a shove bumps', () => {
    const move = { type: 'racer-moved', player: 'a', from: at, to } as const;
    expect(eventSound({ ...move, pushed: false })).toEqual({ name: 'hh-scamper' });
    expect(eventSound({ ...move, pushed: false, leap: true })).toEqual({
      name: 'hh-scamper',
      pitch: 0.85,
    });
    expect(eventSound({ ...move, pushed: true })?.name).toBe('bump');
  });

  it('every woodland clip on disk is used by some hex event', () => {
    const used = new Set<string>();
    const board = axialBoard(6, 6);
    setTile(board, at, { kind: 'water' });
    const samples: HexEvent[] = [
      carried(),
      { type: 'racer-moved', player: 'a', from: at, to, pushed: false },
      { type: 'laser-fired', source: 'board', path: [], origin: at, facing: 0, strength: 1 },
      { type: 'laser-fired', source: 'racer', shooter: 'a', path: [], origin: at, facing: 0, strength: 1 },
      { type: 'racer-fell', player: 'a', cause: 'pit', at },
      { type: 'racer-fell', player: 'a', cause: 'edge', at },
      { type: 'damage', player: 'a', amount: 1, total: 1 },
    ];
    for (const e of samples) used.add(eventSound(e, board)?.name ?? '');
    used.add(eventSound(carried())?.name ?? ''); // the ant column
    const woodland = SOUND_NAMES.filter((n) => n.startsWith('hh-'));
    expect(woodland.filter((n) => !used.has(n))).toEqual([]);
  });
});
