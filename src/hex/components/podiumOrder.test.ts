import { expect, it } from 'vitest';
import type { RacerState } from '../engine';
import { podiumOrder } from './podiumOrder';

const racer = (player: string, over: Partial<RacerState>): RacerState =>
  ({ player, species: 'fox', checkpoints: 0, lives: 3, eliminated: false, ...over }) as RacerState;

it('puts the winner first, then most flags, then whoever is still racing', () => {
  const racers = [
    racer('a', { checkpoints: 2, eliminated: true, lives: 0 }),
    racer('b', { checkpoints: 2, lives: 1 }),
    racer('c', { checkpoints: 1 }),
    // Last one standing can win with fewer flags than a racer who is out.
    racer('d', { checkpoints: 0 }),
  ];
  expect(podiumOrder({ racers, winner: 'd' }).map((p) => p.seat)).toEqual([3, 1, 0, 2]);
});

it('leaves out racers with no animal (old saves)', () => {
  expect(podiumOrder({ racers: [racer('a', { species: undefined })], winner: 'a' })).toEqual([]);
});
