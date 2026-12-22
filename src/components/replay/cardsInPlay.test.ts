import { describe, expect, it } from 'vitest';
import type { Card, EventLog } from '../../engine';
import { cardsInPlay } from './cardsInPlay';

const card = (id: string): Card => ({ id, type: 'move1', priority: 500 }) as unknown as Card;
const events = [
  { type: 'turn-started', turn: 1 },
  { type: 'register-started', register: 1 },
  { type: 'card-revealed', player: 'a', register: 1, card: card('a1') },
  { type: 'card-revealed', player: 'b', register: 1, card: card('b1') },
  { type: 'register-started', register: 2 },
  { type: 'card-revealed', player: 'a', register: 2, card: card('a2') },
] as unknown as EventLog;

describe('cardsInPlay', () => {
  it('never shows a card before its reveal has played', () => {
    expect(cardsInPlay(events, 0)).toEqual({});
    expect(cardsInPlay(events, 2)).toEqual({});
    expect(cardsInPlay(events, 3)).toEqual({ a: card('a1') });
    expect(cardsInPlay(events, 4)).toEqual({ a: card('a1'), b: card('b1') });
  });

  it('clears the table when the next register starts', () => {
    expect(cardsInPlay(events, 5)).toEqual({});
    expect(cardsInPlay(events, events.length)).toEqual({ a: card('a2') });
  });
});
