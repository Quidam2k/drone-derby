import { describe, expect, it } from 'vitest';
import { createGame, provingGrounds } from '../engine';
import type { GameState } from '../engine';
import { opsFor, DEFAULT_HEX_COURSE, HEX_COURSES } from './gameKinds';
import { sanitizeState, viewerRole } from './viewer';

describe('viewerRole (#8387 seatless host)', () => {
  it('a seat makes you a player, host or not', () => {
    expect(viewerRole(true, true)).toBe('player');
    expect(viewerRole(true, false)).toBe('player');
  });
  it('the creator without a seat is the host', () => {
    expect(viewerRole(false, true)).toBe('host');
  });
  it('anyone else sees nothing', () => {
    expect(viewerRole(false, false)).toBeNull();
  });
});

describe('sanitizeState', () => {
  const classic = createGame(provingGrounds(), ['Ann', 'Bo', 'Cy'], 7);
  const hex = opsFor({ gameKind: 'hex' }).createState(
    HEX_COURSES[DEFAULT_HEX_COURSE],
    ['Ann', 'Bo'],
    7,
  ) as unknown as GameState;

  for (const [label, state] of [
    ['classic', classic],
    ['hex', hex],
  ] as const) {
    it(`${label}: a seatless viewer gets no hand and no deck`, () => {
      expect(Object.keys(state.hands).length).toBeGreaterThan(0);
      const out = sanitizeState(state, null);
      expect(out.hands).toEqual({});
      expect(out.deck).toEqual({ drawPile: [], discardPile: [] });
    });

    it(`${label}: a player keeps only their own hand`, () => {
      const out = sanitizeState(state, 'Ann');
      expect(Object.keys(out.hands)).toEqual(['Ann']);
      expect(out.hands.Ann).toEqual(state.hands.Ann);
      expect(out.deck.drawPile).toEqual([]);
    });

    it(`${label}: the input state is not touched`, () => {
      const before = JSON.stringify(state);
      sanitizeState(state, null);
      expect(JSON.stringify(state)).toBe(before);
    });
  }
});
