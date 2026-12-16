// The in-game help text (#16322) teaches rules, so a wording drift teaches
// players the wrong game. Each rule the text states is checked here against
// the engine doing it, next to the words that claim it.

import { describe, expect, it } from 'vitest';
import { emptyBoard, setTile } from '../../engine/board';
import { card, eventsOf, makeState, prog, robot, robotOf, run } from '../../engine/__tests__/helpers';
import { markTurnsHelpSeen, turnsHelpSeen } from './HelpPanels';
import { PIECE_ORDER, PIECE_TIP, piecesOn, tileTitle } from './pieces';
import { FLAG_RULE, TURN_ORDER_CLASSIC, turnLines } from './turnsText';

const flagBoard = () => {
  const b = emptyBoard('cp', 10, 10);
  setTile(b, 5, 4, { kind: 'checkpoint', n: 1 });
  setTile(b, 5, 2, { kind: 'checkpoint', n: 2 });
  return b;
};

describe('the flag rule the help text states', () => {
  it('says: end a register ON the next flag, in number order; passing over does not count', () => {
    expect(PIECE_TIP.checkpoint).toContain('end a register ON the next flag, in number order');
    expect(PIECE_TIP.checkpoint).toContain('passing over it mid-move does not count');
    expect(FLAG_RULE.startsWith('Flags: end a register ON the next flag')).toBe(true);
    expect(turnLines('classic', 9).some((l) => l.includes(FLAG_RULE))).toBe(true);
    expect(turnLines('hex', 9).some((l) => l.includes(FLAG_RULE))).toBe(true);
  });

  it('engine: ending a register on the next flag claims it', () => {
    const r = run(makeState(flagBoard(), [robot('a', 5, 5, 'N')]), { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').checkpoints).toBe(1);
  });

  it('engine: passing over a flag mid-move does not claim it', () => {
    const r = run(makeState(flagBoard(), [robot('a', 5, 5, 'N')]), { a: prog(card('move2', 700)) });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
  });

  it('engine: a flag out of order is not claimed, but becomes the respawn point', () => {
    const r = run(makeState(flagBoard(), [robot('a', 5, 3, 'N')]), { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').checkpoints).toBe(0);
    expect(robotOf(r, 'a').archive).toEqual({ x: 5, y: 2 });
  });
});

describe('the repair rule the help text states', () => {
  it('says a wrench or a flag at turn end repairs 1', () => {
    expect(turnLines('classic', 9).join(' ')).toContain('End the turn on a wrench or a flag to repair 1 damage');
    expect(PIECE_TIP.wrench).toContain('end the turn here to repair 1 damage');
  });

  it('engine: ending the turn on a wrench repairs exactly 1', () => {
    const b = emptyBoard('w', 10, 10);
    setTile(b, 5, 4, { kind: 'wrench' });
    const s = makeState(b, [robot('a', 5, 5, 'N', { damage: 3 })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').damage).toBe(2);
    expect(robotOf(r, 'a').archive).toEqual({ x: 5, y: 4 });
  });
});

describe('piecesOn', () => {
  it('lists only what is on the board, in legend order, floor excluded', () => {
    const b = emptyBoard('p', 6, 6);
    setTile(b, 0, 0, { kind: 'conveyor', dir: 'N', express: true });
    setTile(b, 1, 0, { kind: 'pit' });
    setTile(b, 2, 0, { kind: 'wrench' });
    b.walls = [{ x: 0, y: 0, side: 'E', oneWay: 'in' }];
    b.flags = [{ pos: { x: 0, y: 0 }, n: 1 }];
    expect(piecesOn({ ...b, tiles: b.tiles.flat() })).toEqual(['checkpoint', 'wrench', 'express', 'pit', 'oneWay']);
  });

  it('every piece has a "Name: what it does" tip', () => {
    for (const k of PIECE_ORDER) expect(PIECE_TIP[k]).toMatch(/^[A-Z][^:]+: .+/);
  });

  it('tile titles carry the flag number', () => {
    expect(tileTitle({ kind: 'checkpoint', n: 3 })).toMatch(/^Flag 3: end a register/);
    expect(tileTitle({ kind: 'floor' })).toBeUndefined();
  });
});

describe('turns panel first-turn memory', () => {
  it('opens once per game kind per device', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(turnsHelpSeen('classic', storage)).toBe(false);
    markTurnsHelpSeen('classic', storage);
    expect(turnsHelpSeen('classic', storage)).toBe(true);
    expect(turnsHelpSeen('hex', storage)).toBe(false);
  });
});

describe('the teleporter and repulsor lines (12/15 playtest, #8182)', () => {
  it('engine: Move 1 played on a teleporter lands 3 squares on, as the tip says', () => {
    const b = emptyBoard('t', 10, 10);
    setTile(b, 5, 5, { kind: 'teleporter' });
    const r = run(makeState(b, [robot('a', 5, 5, 'N')]), { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').pos).toEqual({ x: 5, y: 2 });
    expect(PIECE_TIP.teleporter).toContain('Move 1 lands 3 on');
  });

  it('engine: Move 2 into a repulsor bounces 2 back and loses the rest, as the tip says', () => {
    const b = emptyBoard('r', 10, 10);
    setTile(b, 5, 4, { kind: 'repulsor' });
    const r = run(makeState(b, [robot('a', 5, 5, 'N')]), { a: prog(card('move2', 500)) });
    expect(robotOf(r, 'a').pos).toEqual({ x: 5, y: 7 });
    expect(PIECE_TIP.repulsor).toContain('Move 2 = 2 back');
  });
});

describe('the turn-order card', () => {
  it('lists the engine order: cards, belts, pushers, gears, crushers, lasers, waste, flags', () => {
    const words = ['Cards', 'belts', 'Pushers', 'Gears', 'Crushers', 'Lasers', 'waste', 'Flags'];
    expect(TURN_ORDER_CLASSIC).toHaveLength(words.length);
    words.forEach((w, i) => expect(TURN_ORDER_CLASSIC[i]).toContain(w));
  });
});
