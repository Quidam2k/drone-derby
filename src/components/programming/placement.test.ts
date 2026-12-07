import { describe, expect, it } from 'vitest';
import { firstFree, placeCard } from './placement';

const card = (id: string) => ({ id });
const a = card('a');
const b = card('b');
const unlocked = () => false;

describe('firstFree', () => {
  it('finds the first empty, unlocked register', () => {
    expect(firstFree([a, null, null], unlocked)).toBe(1);
    expect(firstFree([a, null, null], (i) => i === 1)).toBe(2);
  });

  it('is -1 when every register is full or locked', () => {
    expect(firstFree([a, b], unlocked)).toBe(-1);
    expect(firstFree([a, null], (i) => i === 1)).toBe(-1);
  });
});

describe('placeCard', () => {
  it('puts the card in an empty register', () => {
    expect(placeCard([null, null], a, 1, unlocked)).toEqual([null, a]);
  });

  it('dropping on a filled register sends the old card back to the hand', () => {
    expect(placeCard([b, null], a, 0, unlocked)).toEqual([a, null]);
  });

  it('moves a card already in another register instead of copying it', () => {
    expect(placeCard([a, null, b], a, 1, unlocked)).toEqual([null, a, b]);
  });

  it('refuses a locked register and an index off the end', () => {
    expect(placeCard([null, null], a, 0, (i) => i === 0)).toEqual([null, null]);
    expect(placeCard([null, null], a, 5, unlocked)).toEqual([null, null]);
    expect(placeCard([null, null], a, -1, unlocked)).toEqual([null, null]);
  });

  it('never mutates the slots it was given', () => {
    const slots = [b, null];
    placeCard(slots, a, 0, unlocked);
    expect(slots).toEqual([b, null]);
  });
});
