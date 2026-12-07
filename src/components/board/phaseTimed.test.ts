import { describe, expect, it } from 'vitest';
import {
  classicPhasePieces,
  hexPhasePieces,
  isArmed,
  liveRegister,
  phaseText,
  registerAt,
  registersBadge,
  registersPhrase,
} from './phaseTimed';

describe('phaseTimed', () => {
  it('lists every phase-timed piece on a classic board', () => {
    const board = {
      tiles: [
        [{ kind: 'floor' }, { kind: 'trapdoor', registers: [2, 4] }],
        [{ kind: 'pit' }, { kind: 'floor' }],
      ],
      pushers: [{ pos: { x: 0, y: 0 }, facing: 'N', registers: [1, 3, 5] }],
      crushers: [{ pos: { x: 1, y: 1 }, registers: [3] }],
      flamers: [{ pos: { x: 0, y: 1 }, registers: [1, 2, 3, 4, 5] }],
    };
    expect(classicPhasePieces(board)).toEqual([
      { kind: 'trapdoor', at: { x: 1, y: 0 }, registers: [2, 4] },
      { kind: 'pusher', at: { x: 0, y: 0 }, registers: [1, 3, 5], facing: 'N' },
      { kind: 'crusher', at: { x: 1, y: 1 }, registers: [3] },
      { kind: 'flamer', at: { x: 0, y: 1 }, registers: [1, 2, 3, 4, 5] },
    ]);
  });

  it('lists every phase-timed piece on a hex board, boards without overlays too', () => {
    const board = { cells: { '0,0': { kind: 'floor' }, '-1,2': { kind: 'trapdoor', registers: [5] } } };
    expect(hexPhasePieces(board)).toEqual([{ kind: 'trapdoor', at: { q: -1, r: 2 }, registers: [5] }]);
    expect(hexPhasePieces({ ...board, flamers: [{ pos: { q: 0, r: 0 }, registers: [2] }] })).toHaveLength(2);
  });

  it('names registers the way a person says them', () => {
    expect(registersPhrase([3])).toBe('register 3');
    expect(registersPhrase([4, 2])).toBe('registers 2 and 4');
    expect(registersPhrase([1, 3, 5])).toBe('registers 1, 3 and 5');
    expect(registersPhrase([5, 4, 3, 2, 1])).toBe('every register');
    expect(registersBadge([4, 2, 2])).toBe('2·4');
  });

  it('every phase-timed tooltip names its exact registers', () => {
    expect(phaseText('pusher', [2, 4])).toBe('Pusher: shoves you 1 space on registers 2 and 4.');
    expect(phaseText('trapdoor', [1, 3, 5])).toBe('Trap door: opens into a pit on registers 1, 3 and 5.');
    expect(phaseText('crusher', [3])).toContain('on register 3.');
    expect(phaseText('flamer', [2])).toMatch(/^Flamer: live on register 2 /);
    for (const kind of ['trapdoor', 'pusher', 'crusher', 'flamer'] as const) {
      expect(phaseText(kind, [2])).not.toMatch(/printed/);
    }
  });

  it('reads the playing register from the EventLog markers only', () => {
    const events = [
      { type: 'turn-started' },
      { type: 'register-started', register: 1 },
      { type: 'robot-moved' },
      { type: 'register-started', register: 2 },
      { type: 'pusher-fired' },
      { type: 'turn-ended' },
    ];
    expect(registerAt(events, -1)).toBeNull();
    expect(registerAt(events, 0)).toBeNull();
    expect(registerAt(events, 2)).toBe(1);
    expect(registerAt(events, 4)).toBe(2);
    expect(registerAt(events, 5)).toBeNull();
    expect(registerAt(events, 99)).toBeNull();
    expect(isArmed([2, 4], 2)).toBe(true);
    expect(isArmed([2, 4], 3)).toBe(false);
    expect(isArmed([2, 4], null)).toBe(false);
    expect(liveRegister(5, { type: 'damage' })).toBe(5);
    expect(liveRegister(5, { type: 'turn-ended' })).toBeNull();
    expect(liveRegister(0, null)).toBeNull();
  });
});
