import { describe, expect, it } from 'vitest';
import { lateJoinRefusal, programmingKey, rejoinRefusal } from './seats';

const base = { status: 'lobby' as const, currentTurn: 0, turnOnePlayed: false, seated: 2, seats: 4 };

describe('late join (#8400)', () => {
  it('a lobby with a free seat takes a joiner', () => {
    expect(lateJoinRefusal(base)).toBeNull();
  });

  it('a started game takes a joiner while turn 1 is still being programmed', () => {
    expect(lateJoinRefusal({ ...base, status: 'active', currentTurn: 1 })).toBeNull();
  });

  it('refuses once turn 1 has played', () => {
    expect(lateJoinRefusal({ ...base, status: 'active', currentTurn: 1, turnOnePlayed: true })).toMatch(
      /past its first turn/,
    );
    expect(lateJoinRefusal({ ...base, status: 'active', currentTurn: 2 })).toMatch(/past its first turn/);
  });

  it('refuses a full game, started or not', () => {
    expect(lateJoinRefusal({ ...base, seated: 4 })).toMatch(/full \(4/);
    expect(lateJoinRefusal({ ...base, status: 'active', currentTurn: 1, seated: 4 })).toMatch(/full/);
  });

  it('refuses a finished game', () => {
    expect(lateJoinRefusal({ ...base, status: 'finished', currentTurn: 5 })).toMatch(/over/);
  });

  it('the programming screen restarts when a late joiner changes the player count', () => {
    expect(programmingKey(1, 2)).not.toBe(programmingKey(1, 3));
    expect(programmingKey(1, 3)).toBe(programmingKey(1, 3));
  });
});

describe('rejoin a seat from another device (#8401)', () => {
  const on = { status: 'active' as const, callerSeated: false, seatTaken: true };
  it('a newcomer may take over a seat in a game under way', () => {
    expect(rejoinRefusal(on)).toBeNull();
  });
  it('not in the lobby (join instead) and not once it is over', () => {
    expect(rejoinRefusal({ ...on, status: 'lobby' })).toMatch(/join it instead/);
    expect(rejoinRefusal({ ...on, status: 'finished' })).toMatch(/over/);
  });
  it('not a second seat, and not an empty one', () => {
    expect(rejoinRefusal({ ...on, callerSeated: true })).toMatch(/already have a seat/);
    expect(rejoinRefusal({ ...on, seatTaken: false })).toMatch(/Nobody/);
  });
});
