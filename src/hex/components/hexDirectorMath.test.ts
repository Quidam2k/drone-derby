import { describe, expect, it } from 'vitest';
import { axialBoard, naiveProgram } from '../engine/__tests__/helpers';
import { setTile } from '../engine/board';
import {
  FIRST_MEADOW,
  createGame,
  executeTurn,
  isGameOver,
  type GameState,
  type Hex,
  type HexEvent,
  type PlayerId,
  type Program,
} from '../engine';
import {
  contains,
  lookaheadWindow,
  MIN_INTEREST,
  MIN_RADIUS,
  OVERHANG_TILES,
  shouldReplace,
} from '../../components/board3d/directorMath';
import {
  hexEventPoints,
  hexInterestOf,
  planHexShot,
  type HexDirectorContext,
  type HexShot,
} from './hexDirectorMath';
import { eventDuration } from './hexEventPresentation';
import { hexToWorld } from './hexLayout';
import { initialVisual, visualAt } from './hexVisualState';

const board = axialBoard(8, 8);
const ctx = (where: Record<PlayerId, Hex> = {}): HexDirectorContext => ({
  board,
  racerAt: (p) => where[p] ?? null,
});
const w = (h: Hex) => {
  const g = hexToWorld(h);
  return { x: g.x, y: g.z };
};

describe('hex director: scoring and points', () => {
  it('card reveals and the bookkeeping events can never move the camera', () => {
    const card = { id: 'c1', type: 'move1', priority: 500 } as never;
    expect(hexInterestOf({ type: 'card-revealed', player: 'a', register: 1, card })).toBeLessThan(
      MIN_INTEREST,
    );
    expect(hexInterestOf({ type: 'life-lost', player: 'a', remaining: 2 })).toBe(0);
    expect(planHexShot([{ type: 'register-started', register: 1 }], ctx())).toBeNull();
  });

  it('a hit outranks a missed blowgun, which outranks missiles into empty hexes', () => {
    const beam = { type: 'laser-fired' as const, path: [], origin: { q: 0, r: 0 }, facing: 0 as const, strength: 1 };
    const hit = hexInterestOf({ ...beam, source: 'board', hit: 'a' });
    const dart = hexInterestOf({ ...beam, source: 'racer', shooter: 'a' });
    const scenery = hexInterestOf({ ...beam, source: 'board' });
    expect(hit).toBeGreaterThan(dart);
    expect(dart).toBeGreaterThan(scenery);
    expect(scenery).toBeLessThan(MIN_INTEREST);
  });

  it('a move frames both ends, in world ground coordinates', () => {
    const from = { q: 2, r: 2 };
    const to = { q: 3, r: 2 };
    expect(hexEventPoints({ type: 'racer-moved', player: 'a', from, to, pushed: false }, ctx())).toEqual([
      w(from),
      w(to),
    ]);
  });

  it('a beam frames its muzzle and its impact', () => {
    const origin = { q: 1, r: 1 };
    const end = { q: 1, r: 5 };
    const pts = hexEventPoints(
      { type: 'laser-fired', source: 'board', origin, facing: 3, path: [{ q: 1, r: 2 }, end], strength: 1 },
      ctx(),
    );
    expect(pts).toEqual([w(origin), w(end)]);
  });

  it('an edge fall reaches past the rim on the open sides only', () => {
    const at = { q: 0, r: 3 }; // west column of the axial board
    const pts = hexEventPoints({ type: 'racer-fell', player: 'a', cause: 'edge', at }, ctx());
    const c = w(at);
    expect(pts[0]).toEqual(c);
    expect(pts.length).toBeGreaterThan(1);
    for (const p of pts.slice(1)) {
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(OVERHANG_TILES, 5);
      expect(p.x).toBeLessThan(c.x + 1e-9); // off the west side, never inward east
    }
    // A pit fall stays on its hex.
    expect(hexEventPoints({ type: 'racer-fell', player: 'a', cause: 'pit', at }, ctx())).toEqual([c]);
  });

  it('player-only events frame that racer, and nothing when it is off the board', () => {
    const e: HexEvent = { type: 'damage', player: 'a', amount: 1, total: 1 };
    expect(hexEventPoints(e, ctx({ a: { q: 4, r: 4 } }))).toEqual([w({ q: 4, r: 4 })]);
    expect(hexEventPoints(e, ctx())).toEqual([]);
  });
});

describe('hex director: planning', () => {
  it('looks ahead: a register opening on card reveals is already framed on the move to come', () => {
    const card = { id: 'c1', type: 'move1', priority: 500 } as never;
    const from = { q: 5, r: 5 };
    const to = { q: 5, r: 4 };
    const window: HexEvent[] = [
      { type: 'register-started', register: 1 },
      { type: 'card-revealed', player: 'a', register: 1, card },
      { type: 'card-revealed', player: 'b', register: 1, card },
      { type: 'racer-moved', player: 'a', from, to, pushed: false },
    ];
    const shot = planHexShot(window, ctx());
    expect(shot?.reason).toBe('racer-moved');
    const mid = { x: (w(from).x + w(to).x) / 2, y: (w(from).y + w(to).y) / 2 };
    expect(shot?.x).toBeCloseTo(mid.x, 6);
    expect(shot?.y).toBeCloseTo(mid.y, 6);
    expect(shot?.radius).toBe(MIN_RADIUS);
  });

  it('does not average two far-apart moments into a shot of neither', () => {
    const near: HexEvent = { type: 'racer-destroyed', player: 'a', at: { q: 0, r: 0 } };
    const far: HexEvent = { type: 'racer-moved', player: 'b', from: { q: 7, r: 7 }, to: { q: 7, r: 6 }, pushed: false };
    const shot = planHexShot([near, far], ctx())!;
    expect(shot.reason).toBe('racer-destroyed');
    expect(shot.x).toBeCloseTo(w(near.at).x, 6);
    expect(shot.content).toBe(0);
  });

  it('a water hex makes no difference to framing (only sound cares)', () => {
    const b = axialBoard(6, 6);
    setTile(b, { q: 2, r: 2 }, { kind: 'water', current: 0 });
    const e: HexEvent = { type: 'conveyor-moved', player: 'a', from: { q: 2, r: 2 }, to: { q: 2, r: 1 }, express: false };
    expect(planHexShot([e], { board: b, racerAt: () => null })).toEqual(planHexShot([e], ctx()));
  });
});

// The headline property, measured on a real game rather than judged by eye:
// folding every turn of the hex golden game through the planner + dwell rule
// the scene runs, the camera re-aims about as often as classic's does (classic
// measured ~once every two seconds), never once per event.
describe('hex director: a whole game', () => {
  function playTurns(): { prev: GameState; events: HexEvent[] }[] {
    let state = createGame(FIRST_MEADOW, ['a', 'b', 'c'], 350);
    const turns: { prev: GameState; events: HexEvent[] }[] = [];
    while (!isGameOver(state) && turns.length < 40) {
      const programs: Record<PlayerId, Program> = {};
      for (const r of state.racers) if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
      const result = executeTurn(state, programs, 350 + state.turn);
      turns.push({ prev: state, events: result.events });
      state = result.state;
    }
    return turns;
  }

  it('re-aims rarely, and frames every knockout and every edge fall when it happens', () => {
    let reAims = 0;
    let seconds = 0;
    let events = 0;
    for (const { prev, events: log } of playTurns()) {
      const start = initialVisual(prev);
      let shot: HexShot | null = null;
      let heldFrom = 0;
      let clock = 0;
      for (let cursor = 1; cursor <= log.length; cursor++) {
        const visual = visualAt(start, log, cursor);
        const c: HexDirectorContext = {
          board: prev.board,
          racerAt: (p) => {
            const r = visual.racers.find((x) => x.player === p);
            return r && r.visible ? r.pos : null;
          },
        };
        const next = planHexShot(lookaheadWindow(log, cursor), c);
        if (shouldReplace(shot, next, clock - heldFrom)) {
          shot = next;
          heldFrom = clock;
          reAims++;
        }
        const e = log[cursor - 1];
        // A knockout or a fall cuts through the dwell, so it is on screen.
        if (e.type === 'racer-destroyed' || e.type === 'racer-fell') {
          const own = planHexShot([e], c)!;
          expect(shot && contains(shot, own, 0), `${e.type} framed`).toBe(true);
        }
        clock += eventDuration(e) / 1000;
        events++;
      }
      seconds += clock;
    }
    expect(events).toBeGreaterThan(200);
    // Measured 2026-12-06: 110 re-aims over 273 s of replay (578 events), one
    // every ~2.5 s — classic's own figure is about one every two seconds. One
    // per event would be over two a second.
    expect(reAims / seconds).toBeLessThan(0.6);
  });
});
