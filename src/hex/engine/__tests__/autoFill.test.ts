import { describe, expect, it } from 'vitest';
import { autoFillProgram, buildDeck, isRegisterLocked } from '../deck';
import { createRng } from '../../../engine/rng';

const hand = buildDeck().slice(0, 9);

describe('autoFillProgram (turn timer ran out)', () => {
  it('fills all five registers with distinct hand cards', () => {
    const program = autoFillProgram(hand, 0, [null, null, null, null, null], createRng(1));
    expect(program).toHaveLength(5);
    const ids = program.map((c) => c!.id);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(hand.some((c) => c.id === id)).toBe(true);
  });

  it('leaves locked registers null', () => {
    const damage = 7; // registers 3-5 locked, hand of 2
    const small = hand.slice(0, 2);
    const program = autoFillProgram(small, damage, [null, null, null, null, null], createRng(2));
    program.forEach((card, i) => {
      if (isRegisterLocked(damage, i + 1)) expect(card).toBeNull();
      else expect(card).not.toBeNull();
    });
    expect(program.map((c) => c?.id ?? null).slice(0, 2).sort()).toEqual(
      small.map((c) => c.id).sort(),
    );
  });

  it('keeps already-placed cards and never reuses them', () => {
    const partial = [hand[4], null, null, hand[0], null];
    const program = autoFillProgram(hand, 0, partial, createRng(3));
    expect(program[0]).toEqual(hand[4]);
    expect(program[3]).toEqual(hand[0]);
    expect(new Set(program.map((c) => c!.id)).size).toBe(5);
  });

  it('drops a partial card that sits in a locked register', () => {
    const program = autoFillProgram(
      hand.slice(0, 4),
      5,
      [null, null, null, null, hand[0]],
      createRng(4),
    );
    expect(program[4]).toBeNull();
  });

  it('with fewer cards than free registers, leaves the rest idle', () => {
    const program = autoFillProgram(hand.slice(0, 3), 0, [null, null, null, null, null], createRng(6));
    expect(program.filter((c) => c !== null)).toHaveLength(3);
    expect(program.filter((c) => c === null)).toHaveLength(2);
  });

  it('with a full partial program changes nothing', () => {
    const full = hand.slice(0, 5);
    expect(autoFillProgram(hand, 0, full, createRng(8))).toEqual(full);
  });

  it('works with every hex turn card type in hand', () => {
    const turnHand = buildDeck().filter((c) => /Left|Right|aboutFace/.test(c.type)).slice(0, 9);
    const program = autoFillProgram(turnHand, 0, [null, null, null, null, null], createRng(10));
    expect(new Set(program.map((c) => c!.id)).size).toBe(5);
    for (const c of program) expect(turnHand).toContainEqual(c);
  });

  it('is deterministic for the same seed and varies with it', () => {
    const empty = [null, null, null, null, null];
    const a = autoFillProgram(hand, 2, empty, createRng(42));
    const b = autoFillProgram(hand, 2, empty, createRng(42));
    expect(a).toEqual(b);
    const others = [1, 2, 3, 4, 5].map((seed) => autoFillProgram(hand, 2, empty, createRng(seed)));
    expect(others.some((p) => JSON.stringify(p) !== JSON.stringify(a))).toBe(true);
  });

  it('does not mutate its inputs', () => {
    const before = JSON.stringify(hand);
    const partial = [null, null, null, null, null];
    autoFillProgram(hand, 0, partial, createRng(5));
    expect(JSON.stringify(hand)).toBe(before);
    expect(partial).toEqual([null, null, null, null, null]);
  });
});
