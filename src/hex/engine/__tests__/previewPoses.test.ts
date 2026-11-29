import { describe, expect, it } from 'vitest';
import type { Card, GameState, HexBoardDef, Program, RacerState } from '../types';
import { setTile } from '../board';
import { previewPoses } from '../preview';
import { axialBoard, card, makeState, prog, racer } from './helpers';

/** A state with the program's cards in A's hand so validation passes. */
function setup(board: HexBoardDef, racers: RacerState[], program: Program): GameState {
  const state = makeState(board, racers);
  state.hands['A'] = program.filter((c): c is Card => c !== null);
  return state;
}

const board8 = () => axialBoard(8, 8);

describe('previewPoses', () => {
  it('moves: one alive pose per register, at the end hex', () => {
    const program = prog(card('move1', 500), card('move2', 510));
    const state = setup(board8(), [racer('A', 3, 6, 0)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 5 }, facing: 0, alive: true },
      { register: 2, pos: { q: 3, r: 3 }, facing: 0, alive: true },
    ]);
  });

  it('every turn card changes facing in place by its number of sixth-turns', () => {
    const program = prog(
      card('softRight', 80),
      card('softLeft', 70),
      card('hardRight', 120),
      card('hardLeft', 110),
      card('aboutFace', 50),
    );
    const state = setup(board8(), [racer('A', 3, 3, 0)], program);
    const poses = previewPoses(state, 'A', program);
    // 0 -> +1 -> 0 -> +2 -> 0 -> +3
    expect(poses.map((p) => p.facing)).toEqual([1, 0, 2, 0, 3]);
    for (const p of poses) expect(p.pos).toEqual({ q: 3, r: 3 });
  });

  it('turn cards wrap around the six facings', () => {
    const program = prog(card('softLeft', 70), card('hardLeft', 110));
    const state = setup(board8(), [racer('A', 3, 3, 0)], program);
    expect(previewPoses(state, 'A', program).map((p) => p.facing)).toEqual([5, 3]);
  });

  it('back-up moves one hex behind, keeping facing', () => {
    const program = prog(card('backUp', 430));
    const state = setup(board8(), [racer('A', 3, 3, 0)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 4 }, facing: 0, alive: true },
    ]);
  });

  it('moves along a diagonal facing', () => {
    const program = prog(card('move2', 700), card('backUp', 430));
    const state = setup(board8(), [racer('A', 2, 5, 1)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 4, r: 3 }, facing: 1, alive: true },
      { register: 2, pos: { q: 3, r: 4 }, facing: 1, alive: true },
    ]);
  });

  it('a wall stops the move short', () => {
    const board = board8();
    board.walls.push({ q: 2, r: 3, side: 2 });
    const program = prog(card('move3', 800));
    const state = setup(board, [racer('A', 1, 3, 2)], program);
    expect(previewPoses(state, 'A', program)[0].pos).toEqual({ q: 2, r: 3 });
  });

  it('a pit ends the ghost: dead pose on the pit, nothing after', () => {
    const board = board8();
    setTile(board, { q: 3, r: 2 }, { kind: 'pit' });
    const program = prog(card('move1', 500), card('move2', 700), card('softLeft', 70));
    const state = setup(board, [racer('A', 3, 4, 0)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 3 }, facing: 0, alive: true },
      { register: 2, pos: { q: 3, r: 2 }, facing: 0, alive: false },
    ]);
  });

  it('driving off the board edge dies on the last in-bounds hex', () => {
    const program = prog(card('move3', 800));
    const state = setup(board8(), [racer('A', 3, 1, 0)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 0 }, facing: 0, alive: false },
    ]);
  });

  it('driving off a slanted edge dies on the last in-bounds hex', () => {
    // From (6,5) facing 1 the next hex is (7,4); (8,3) is off the 8-wide board.
    const program = prog(card('move3', 800));
    const state = setup(board8(), [racer('A', 6, 5, 1)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 7, r: 4 }, facing: 1, alive: false },
    ]);
  });

  it('empty registers get no ghost', () => {
    const program = prog(card('move1', 500), null, card('move1', 510));
    const state = setup(board8(), [racer('A', 3, 6, 0)], program);
    const poses = previewPoses(state, 'A', program);
    expect(poses.map((p) => p.register)).toEqual([1, 3]);
    expect(poses[1].pos).toEqual({ q: 3, r: 4 });
  });

  it('locked registers get a ghost from their known card', () => {
    const locked = card('move1', 520);
    const program = prog(card('move1', 500));
    const state = setup(
      board8(),
      [racer('A', 3, 6, 0, { damage: 5, lockedRegisters: [null, null, null, null, locked] })],
      program,
    );
    const poses = previewPoses(state, 'A', program);
    expect(poses.map((p) => p.register)).toEqual([1, 5]);
    expect(poses[1].pos).toEqual({ q: 3, r: 4 });
  });

  it('board elements are included: a belt carries the ghost', () => {
    const board = board8();
    setTile(board, { q: 3, r: 3 }, { kind: 'conveyor', dir: 2, express: false });
    const program = prog(card('move1', 500));
    const state = setup(board, [racer('A', 3, 4, 0)], program);
    expect(previewPoses(state, 'A', program)[0].pos).toEqual({ q: 4, r: 3 });
  });

  it('a belt bend turns the ghost: carried onto a belt pointing another way', () => {
    const board = board8();
    setTile(board, { q: 3, r: 3 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 4, r: 3 }, { kind: 'conveyor', dir: 1, express: false });
    const program = prog(card('move1', 500));
    const state = setup(board, [racer('A', 3, 4, 0)], program);
    // Carried east onto a belt that exits facing 1: a 60-degree left bend (0 -> 5).
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 4, r: 3 }, facing: 5, alive: true },
    ]);
  });

  it('a gear turns the ghost one sixth', () => {
    const board = board8();
    setTile(board, { q: 3, r: 3 }, { kind: 'gear', cw: false });
    const program = prog(card('move1', 500));
    const state = setup(board, [racer('A', 3, 4, 0)], program);
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 3 }, facing: 5, alive: true },
    ]);
  });

  it('a teleporter jump is a pose at the landing hex', () => {
    const board = board8();
    setTile(board, { q: 3, r: 5 }, { kind: 'teleporter' });
    const program = prog(card('move1', 500));
    const state = setup(board, [racer('A', 3, 5, 0)], program);
    // card value 1 + 2 = 3 hexes forward
    expect(previewPoses(state, 'A', program)).toEqual([
      { register: 1, pos: { q: 3, r: 2 }, facing: 0, alive: true },
    ]);
  });

  it('nothing placed means no ghosts', () => {
    const state = setup(board8(), [racer('A', 3, 6, 0)], prog());
    expect(previewPoses(state, 'A', prog())).toEqual([]);
  });

  it('rival racers are ignored — the ghost passes through, no push', () => {
    const program = prog(card('move1', 500));
    const state = setup(board8(), [racer('A', 3, 6, 0), racer('B', 3, 5, 0)], program);
    expect(previewPoses(state, 'A', program)[0].pos).toEqual({ q: 3, r: 5 });
  });

  it('a just-respawned ghost uses the chosen facing for every pose', () => {
    const program = prog(card('move1', 500), card('move1', 510));
    const state = setup(board8(), [racer('A', 3, 3, 0, { justRespawned: true })], program);
    expect(previewPoses(state, 'A', program, 3)).toEqual([
      { register: 1, pos: { q: 3, r: 4 }, facing: 3, alive: true },
      { register: 2, pos: { q: 3, r: 5 }, facing: 3, alive: true },
    ]);
  });
});
