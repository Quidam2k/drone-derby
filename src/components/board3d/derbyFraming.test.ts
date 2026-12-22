import { describe, expect, it } from 'vitest';
import { BUILTIN_BOARDS, autoFillProgram, checkpointPositions, createGame, createRng, executeTurn, spawnPos } from '../../engine';
import type { EngineEvent, GameState, Program } from '../../engine';
import { initialVisual, visualAt } from '../replay/visualState';
import { DERBY_FRAMING, emittersNear, nextFlags, playFrameFor, registerPath } from './derbyFraming';
import { clearFloor, holds, type Frame, type Lens } from './playCamera';
import { FOV } from './camera';
import { wholeBoardFit } from './viewMath';

/** Real turns of a random game. */
function* turns(state: GameState, seed: number, count: number) {
  const rng = createRng(seed);
  for (let t = 0; t < count && !state.winner; t++) {
    const programs: Record<string, Program> = {};
    for (const r of state.robots) {
      if (r.eliminated) continue;
      programs[r.player] = autoFillProgram(state.hands[r.player], r.damage, r.lockedRegisters, rng);
    }
    const out = executeTurn(state, programs, seed + t);
    yield { before: state, events: out.events };
    state = out.state;
  }
}

describe("the derby's play camera (#8435)", () => {
  it('makes room for a robot coming back just before it lands, not from the top of the register', () => {
    const events = [
      { type: 'register-started', register: 5 },
      { type: 'player-eliminated', player: 'B' },
      { type: 'life-lost', player: 'A', remaining: 2 },
      { type: 'robot-respawned', player: 'A', pos: { x: 11, y: 15 }, facing: 'N' },
    ] as unknown as EngineEvent[];
    expect(registerPath([], events, 0)).toEqual([]);
    expect(registerPath([], events, 1)).toEqual([]);
    expect(registerPath([], events, 3)).toEqual([{ x: 11.5, z: 15.5 }]);
  });

  // The board's window on a 16:9 TV at 1080p, 720p and 540p, and a tall phone.
  it.each([1516 / 916, 1000 / 600, 740 / 440, 0.78])(
    'keeps clear floor round every robot and rarely moves, at aspect %f',
    (aspect) => {
      const lens: Lens = { yaw: 0, tilt: 42, fov: FOV, aspect };
      let closer = 0;
      let plans = 0;
      for (const { factory } of Object.values(BUILTIN_BOARDS)) {
        const board = factory();
        const fit = wholeBoardFit(board.width, board.height, 0, 42, FOV, aspect);
        const whole: Frame = { x: board.width / 2, z: board.height / 2 + fit.nudge, distance: fit.distance };
        const names = ['A', 'B', 'C', 'D', 'E', 'F'].filter((_, i) => spawnPos(board, i + 1));
        for (const { before, events } of turns(createGame(board, names, 5), 5, 4)) {
          const initial = initialVisual(before);
          let now = whole;
          let moves = 0;
          for (let cursor = 0; cursor <= events.length; cursor++) {
            const { robots } = visualAt(initial, events, cursor);
            const next = playFrameFor(board, robots, events, cursor, now, whole, lens);
            if (next !== now && next.distance !== now.distance) moves++;
            now = next;
            if (now === whole) continue;
            closer++;
            const on = robots.filter((r) => r.visible).map((r) => ({ x: r.pos.x + 0.5, z: r.pos.y + 0.5 }));
            expect(holds(clearFloor(on, DERBY_FRAMING.margin, board), now, lens)).toBe(true);
          }
          plans += events.length;
          expect(moves).toBeLessThanOrEqual(7);
        }
      }
      // On a wide screen it has to be worth having: closer than the whole board much of the time.
      if (aspect > 1) expect(closer / plans).toBeGreaterThan(0.3);
      else expect(closer).toBe(0);
    },
    60000,
  );

  it('starts a turn on the front row without a picture of the pit', () => {
    const lens: Lens = { yaw: 0, tilt: 42, fov: FOV, aspect: 1516 / 916 };
    for (const { factory } of Object.values(BUILTIN_BOARDS)) {
      const board = factory();
      const fit = wholeBoardFit(board.width, board.height, 0, 42, FOV, lens.aspect);
      const whole: Frame = { x: board.width / 2, z: board.height / 2 + fit.nudge, distance: fit.distance };
      const names = ['A', 'B', 'C'].filter((_, i) => spawnPos(board, i + 1));
      const [{ before, events }] = turns(createGame(board, names, 2), 2, 1);
      const f = playFrameFor(board, initialVisual(before).robots, events, 0, whole, whole, lens);
      if (f === whole) continue;
      expect(holds([{ x: f.x, z: board.height + 2 }], f, lens)).toBe(false);
    }
  });

  it('knows whose beams cross the floor the robots are on', () => {
    const board = BUILTIN_BOARDS[Object.keys(BUILTIN_BOARDS)[0]].factory();
    const [laser] = board.lasers;
    expect(emittersNear(board, [{ x: laser.pos.x + 0.5, z: laser.pos.y + 0.5 }]).length).toBeGreaterThan(0);
    expect(emittersNear({ ...board, lasers: [] }, [{ x: 1, z: 1 }])).toEqual([]);
  });

  it('looks for the flag each robot needs next, and stops at the last', () => {
    const board = BUILTIN_BOARDS[Object.keys(BUILTIN_BOARDS)[0]].factory();
    const { robots } = initialVisual(createGame(board, ['A', 'B'], 1));
    const [first] = checkpointPositions(board);
    expect(nextFlags(board, robots)).toEqual([{ x: first.x + 0.5, z: first.y + 0.5, h: 1.15 }]);
    expect(nextFlags(board, robots.map((r) => ({ ...r, checkpoints: 99 })))).toEqual([]);
  });
});
