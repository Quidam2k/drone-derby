import { describe, expect, it } from 'vitest';
import { rematchGame, rematchSeats } from './rematch';

describe('rematch (#8397)', () => {
  it('keeps the host, board snapshot, game kind and timer; restarts the rest', () => {
    const board = { name: 'Custom', flags: [] };
    expect(
      rematchGame({ createdBy: 'u1', boardName: 'Custom', board, gameKind: 'hex', turnTimerMs: 60_000 }),
    ).toEqual({
      createdBy: 'u1',
      boardName: 'Custom',
      status: 'lobby',
      currentTurn: 0,
      board,
      gameKind: 'hex',
      turnTimerMs: 60_000,
    });
  });

  it('carries hard mode (#8402)', () => {
    expect(rematchGame({ createdBy: 'u1', boardName: 'B', hardMode: true }).hardMode).toBe(true);
  });

  it('adds no optional fields the old game did not have', () => {
    expect(rematchGame({ createdBy: 'u1', boardName: 'Proving Grounds' })).toEqual({
      createdBy: 'u1',
      boardName: 'Proving Grounds',
      status: 'lobby',
      currentTurn: 0,
    });
  });

  it('seats everyone again in seat order with packed seats and no racer', () => {
    // Shaped like players rows, racer picks included.
    const players = [
      { userId: 'c', name: 'Cy', seat: 3, species: 'hare' },
      { userId: 'a', name: 'Ann', seat: 0, species: 'otter' },
      { userId: 'b', name: 'Bo', seat: 1 },
    ];
    const seats = rematchSeats(players);
    expect(seats).toEqual([
      { userId: 'a', name: 'Ann', seat: 0, lastSeenTurn: 0 },
      { userId: 'b', name: 'Bo', seat: 1, lastSeenTurn: 0 },
      { userId: 'c', name: 'Cy', seat: 2, lastSeenTurn: 0 },
    ]);
  });

  it('a seatless host stays seatless: only the old seats come across', () => {
    // #8387: the host had no players row, so the rematch has none for them.
    const host = 'host';
    const old = rematchGame({ createdBy: host, boardName: 'B' });
    const seats = rematchSeats([
      { userId: 'p1', name: 'Player 1', seat: 0 },
      { userId: 'p2', name: 'Player 2', seat: 1 },
    ]);
    expect(old.createdBy).toBe(host);
    expect(seats.map((s) => s.userId)).not.toContain(host);
    expect(seats).toHaveLength(2);
  });

  it('carries favourite colours / racers into the rematch, not what was dealt (#8411)', () => {
    const seats = rematchSeats([
      { userId: 'a', name: 'Ann', seat: 0, ranks: ['blue', 'red'] },
      { userId: 'b', name: 'Bo', seat: 1, ranks: [] },
    ]);
    expect(seats[0]).toEqual({ userId: 'a', name: 'Ann', seat: 0, lastSeenTurn: 0, ranks: ['blue', 'red'] });
    expect(seats[1]).toEqual({ userId: 'b', name: 'Bo', seat: 1, lastSeenTurn: 0 });
  });
});
