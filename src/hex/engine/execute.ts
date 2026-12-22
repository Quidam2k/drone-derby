import type { Card, Facing, GameState, Hex, HexTileDef, PlayerId, Program } from './types';
import type { DamageSource, HexEvent, HexEventLog } from './events';
import {
  allHexes,
  countCheckpoints,
  flagAt,
  inBounds,
  lineOfFire,
  tileAt,
  twinPortal,
  wallBlocked,
} from './board';
import { FACINGS, distance, opposite, rotate, sameHex, step, turnBetween } from './hex';
import { dealHands, discardHand } from './deck';
import { createRng } from '../../engine/rng';
import { hasTrait, isLockedAt, lockedCountAt, statsOf } from './racers';

export const RESPAWN_DAMAGE = 2;
/** The plain racer's blowgun; a racer's own value is `statsOf(r).shotStrength`. */
export const RACER_LASER_STRENGTH = 1;
/** Facing a racer re-enters play with until its player picks one. */
export const RESPAWN_FACING: Facing = 0;

export interface TurnResult {
  state: GameState;
  events: HexEventLog;
}

/**
 * Optional per-player choices riding the turn's program submissions. Each is
 * gated by a RacerState flag, so stale or bogus entries are inert.
 */
export interface TurnChoices {
  /** Re-entry facing (any of six) for just-respawned racers; applied at turn start. */
  respawnFacing?: Record<PlayerId, Facing>;
  /** Players announcing a power-down for NEXT turn, or staying down. */
  powerDown?: PlayerId[];
}

interface Ctx {
  s: GameState;
  events: HexEvent[];
  /** Effective card per register this turn (locked card wins over program). */
  effective: Map<PlayerId, (Card | null)[]>;
  /** Highest checkpoint on the board = winning target. */
  target: number;
  /** Register currently executing (1–5); 0 outside the register loop. */
  register: number;
  /** True while a movement card is executing: gates flamer move-through
   * burns, portals and repulsors. Belts and pushers leave it false. */
  cardMove: boolean;
  /** Hexes on the executing movement card — the repulsor fling distance. */
  cardValue: number;
  /** True while a repulsor fling is in flight. */
  repulsing: boolean;
  /** Index of the racer whose executing Move 1 may cross a wall (the
   * `climber` trait); -1 otherwise. */
  climber: number;
  /** Shove damage already dealt by the executing card (`spines`, `bully`):
   * each pairing hurts once per card, however many hexes the shove covers. */
  shoveHurt: Set<string>;
}

/**
 * Execute one full turn: 5 registers of (racers move by priority → board
 * elements → lasers → checkpoints → win check), then respawns and the next
 * deal. Pure: the input state is never mutated; same inputs → same outputs.
 *
 * Per register (the classic order, docs/game_mechanics_md.md):
 *  a. reveal cards, sort by priority desc (plus the racer's `initiative`);
 *     ties go to a `winsTies` racer, then by seat order from
 *     state.startPlayerIndex (rotates each turn)
 *  b. execute each card; moves resolve step by step with wall blocking and
 *     chain pushing; pits/edges kill the moment a racer enters/exits
 *  c. express belts pulse, all belts pulse, pushers fire, gears turn,
 *     crushers slam
 *  d. board + racer lasers fire in one simultaneous segment, then hazard
 *     floors burn (radiation only on register 5)
 *  e. checkpoints: touching any updates the archive; claiming is in order
 *  f. win check: all checkpoints claimed, or last racer standing
 */
export function executeTurn(
  state: GameState,
  programs: Record<PlayerId, Program>,
  seed: number,
  choices?: TurnChoices,
): TurnResult {
  if (isGameOver(state)) throw new Error('executeTurn: game is already over');

  const s = structuredClone(state);
  const ctx: Ctx = {
    s,
    events: [],
    effective: new Map(),
    target: countCheckpoints(s.board),
    register: 0,
    cardMove: false,
    cardValue: 0,
    repulsing: false,
    climber: -1,
    shoveHurt: new Set(),
  };

  prepareTurn(ctx, programs);
  emit(ctx, { type: 'turn-started', turn: s.turn });
  materializeRacers(ctx);
  applyRespawnFacing(ctx, choices?.respawnFacing);
  powerDownRepair(ctx);

  for (let register = 1; register <= 5; register++) {
    ctx.register = register;
    emit(ctx, { type: 'register-started', register });

    openTrapdoors(ctx);
    if (gameEnded(ctx)) break;

    const order = actingOrder(ctx, register);
    for (const { idx, card } of order) {
      emit(ctx, { type: 'card-revealed', player: s.racers[idx].player, register, card });
    }
    for (const { idx, card } of order) {
      if (!isActive(ctx, idx)) continue;
      executeCard(ctx, idx, card);
      if (gameEnded(ctx)) break;
    }
    if (gameEnded(ctx)) break;

    conveyorPulse(ctx, true);
    conveyorPulse(ctx, false);
    firePushers(ctx, register);
    rotateGears(ctx);
    fireCrushers(ctx, register);
    if (gameEnded(ctx)) break;

    fireLasers(ctx);
    hazardFloorDamage(ctx, register);
    if (gameEnded(ctx)) break;

    touchCheckpoints(ctx);
    if (gameEnded(ctx)) break;
  }
  ctx.register = 0; // end-of-turn phases run with no register hazards live

  // Card cleanup runs even when the game ended mid-register: the 84-card
  // invariant has to hold for the final state too.
  if (!gameEnded(ctx)) {
    repairRacers(ctx);
    applyPowerDownChoices(ctx, choices?.powerDown);
    respawnRacers(ctx);
  }
  cleanUpCards(ctx);
  if (!gameEnded(ctx)) {
    s.turn += 1;
    s.startPlayerIndex = (s.startPlayerIndex + 1) % s.racers.length;
    dealHands(s, createRng(seed));
  }

  emit(ctx, { type: 'turn-ended', turn: state.turn });
  return { state: s, events: ctx.events };
}

/** Game is over once someone won or every racer is eliminated. */
export function isGameOver(state: GameState): boolean {
  return state.winner !== null || state.racers.every((r) => r.eliminated);
}

function emit(ctx: Ctx, event: HexEvent): void {
  ctx.events.push(event);
}

function gameEnded(ctx: Ctx): boolean {
  return isGameOver(ctx.s);
}

/** Racer participates in the world: on the board, not fallen, not out. */
function isActive(ctx: Ctx, idx: number): boolean {
  const r = ctx.s.racers[idx];
  return !r.destroyed && !r.eliminated;
}

/**
 * The solid racer at `pos`, or -1. Virtual racers (#8405) are not there to
 * other racers, so they are never returned; and a virtual `viewer` sees
 * nobody — it passes through everything.
 */
function racerIndexAt(ctx: Ctx, pos: Hex, viewer?: number): number {
  if (viewer !== undefined && ctx.s.racers[viewer].virtual) return -1;
  return ctx.s.racers.findIndex(
    (r) => !r.destroyed && !r.eliminated && !r.virtual && sameHex(r.pos, pos),
  );
}

/** Every racer in play at `pos`, solid or virtual, in seat order. */
function racersAt(ctx: Ctx, pos: Hex): number[] {
  const out: number[] = [];
  ctx.s.racers.forEach((r, idx) => {
    if (!r.destroyed && !r.eliminated && sameHex(r.pos, pos)) out.push(idx);
  });
  return out;
}

/**
 * Virtual racers (#8405): one that respawned onto a shared archive becomes
 * solid at the start of the first turn it begins alone on its hex. Checked
 * once per turn, never mid-turn.
 */
function materializeRacers(ctx: Ctx): void {
  ctx.s.racers.forEach((racer, idx) => {
    if (!racer.virtual || !isActive(ctx, idx)) return;
    if (racersAt(ctx, racer.pos).length > 1) return;
    delete racer.virtual;
    emit(ctx, { type: 'racer-materialized', player: racer.player, pos: { ...racer.pos } });
  });
}

/** Tile kind under an on-board hex ('floor' off the board — never asked). */
function kindAt(ctx: Ctx, pos: Hex): HexTileDef['kind'] {
  return tileAt(ctx.s.board, pos)?.kind ?? 'floor';
}

/** Pits always; trap-doors only while their schedule lists this register. */
function fallsAt(ctx: Ctx, pos: Hex): boolean {
  const tile = tileAt(ctx.s.board, pos);
  if (!tile) return false;
  return (
    tile.kind === 'pit' || (tile.kind === 'trapdoor' && tile.registers.includes(ctx.register))
  );
}

// ---------------------------------------------------------------------------
// Turn preparation

function prepareTurn(ctx: Ctx, programs: Record<PlayerId, Program>): void {
  const { s } = ctx;
  for (const racer of s.racers) {
    if (racer.eliminated) continue;
    // A powered-down racer has no hand and needs no program.
    if (racer.poweredDown) continue;
    const program = programs[racer.player];
    if (!program || program.length !== 5) {
      throw new Error(`executeTurn: player ${racer.player} needs a 5-slot program`);
    }
    const hand = s.hands[racer.player];
    const effective: (Card | null)[] = [];
    const { lockFrom } = statsOf(racer);
    for (let r = 1; r <= 5; r++) {
      if (isLockedAt(racer.damage, r, lockFrom)) {
        effective.push(racer.lockedRegisters[r - 1]);
        continue;
      }
      const card = program[r - 1];
      if (card !== null) {
        const i = hand.findIndex((c) => c.id === card.id);
        if (i === -1) {
          throw new Error(
            `executeTurn: player ${racer.player} programmed ${card.id} which is not in hand`,
          );
        }
        hand.splice(i, 1);
      }
      effective.push(card);
    }
    ctx.effective.set(racer.player, effective);
  }
}

function actingOrder(ctx: Ctx, register: number): { idx: number; card: Card }[] {
  const { s } = ctx;
  const n = s.racers.length;
  // `order` is the card's priority shifted by the racer's initiative: it
  // decides who acts first and nothing else — the card keeps its number.
  const entries: { idx: number; card: Card; order: number; tieRank: number; seatRank: number }[] =
    [];
  for (let idx = 0; idx < n; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    const card = ctx.effective.get(racer.player)?.[register - 1] ?? null;
    if (card === null) continue; // idle slot (or empty locked register)
    entries.push({
      idx,
      card,
      order: card.priority + statsOf(racer).initiative,
      tieRank: hasTrait(racer, 'winsTies') ? 0 : 1,
      seatRank: (idx - s.startPlayerIndex + n) % n,
    });
  }
  entries.sort((a, b) => b.order - a.order || a.tieRank - b.tieRank || a.seatRank - b.seatRank);
  return entries;
}

// ---------------------------------------------------------------------------
// Card execution

/** Sixth-turns clockwise for each turn card: soft 60°, hard 120°, about-face 180°. */
const TURN_SIXTHS: Partial<Record<Card['type'], number>> = {
  softLeft: -1,
  softRight: 1,
  hardLeft: -2,
  hardRight: 2,
  aboutFace: 3,
};

function executeCard(ctx: Ctx, idx: number, card: Card): void {
  const racer = ctx.s.racers[idx];
  ctx.shoveHurt.clear();
  const sixths = TURN_SIXTHS[card.type];
  if (sixths !== undefined) {
    rotateRacer(ctx, idx, sixths);
    // Executing a turn card ON an active flamer burns 1.
    if (flamerActiveAt(ctx, ctx.s.racers[idx].pos)) applyDamage(ctx, idx, 1, 'flamer');
    return;
  }
  switch (card.type) {
    case 'move1':
      cardMoveRacer(ctx, idx, 1, false, { climb: hasTrait(racer, 'climber') });
      break;
    case 'move2':
      cardMoveRacer(ctx, idx, 2, false);
      break;
    case 'move3':
      cardMoveRacer(ctx, idx, statsOf(racer).move3Steps, false, {
        leap: hasTrait(racer, 'leap'),
      });
      break;
    case 'backUp':
      cardMoveRacer(ctx, idx, 1, true);
      break;
  }
}

/**
 * A movement card executing — the only movement that triggers teleporters,
 * portals, repulsors and flamer move-through burns.
 */
function cardMoveRacer(
  ctx: Ctx,
  idx: number,
  steps: number,
  backward: boolean,
  opts: { leap?: boolean; climb?: boolean } = {},
): void {
  const racer = ctx.s.racers[idx];
  const start = kindAt(ctx, racer.pos);
  // Teleporter underfoot: appear (card + 2) forward — Back-Up appears 2
  // FORWARD — ignoring everything between. Destination occupied → the card
  // executes normally.
  if (start === 'teleporter' && teleportJump(ctx, idx, backward ? 2 : steps + 2)) return;
  // Water: a card begun in water moves one hex less (not a swimmer's).
  const slowed = (start === 'water' || start === 'whirlpool') && !hasTrait(racer, 'swimmer');
  const moves = slowed ? steps - 1 : steps;
  ctx.cardMove = true;
  ctx.cardValue = steps;
  if (opts.climb) ctx.climber = idx;
  // Leap: the first two hexes are one bound. A bound that can't land ends
  // the card like any blocked step.
  if (opts.leap && moves >= 2) {
    if (tryStep(ctx, idx, racer.facing, false, true)) moveRacer(ctx, idx, moves - 2, backward);
  } else {
    moveRacer(ctx, idx, moves, backward);
  }
  ctx.climber = -1;
  // Oil: ending the card's movement on oil slides the racer on the same
  // way, hex by hex, until it leaves the oil or is stopped. Capped by the
  // cell count so a ring of oil can't loop.
  if (moves > 0) {
    const dir = backward ? opposite(racer.facing) : racer.facing;
    const cap = Object.keys(ctx.s.board.cells).length;
    for (let i = 0; i < cap; i++) {
      if (!isActive(ctx, idx) || kindAt(ctx, racer.pos) !== 'oil') break;
      if (!tryStep(ctx, idx, dir)) break;
    }
  }
  ctx.cardMove = false;
  ctx.cardValue = 0;
}

/**
 * Teleporter jump: `hexes` cells in the racer's facing, ignoring everything
 * between. Returns false when the teleporter doesn't operate (destination
 * occupied → move normally). A destination off the board is an edge death,
 * framed at the last on-board cell walking out along the jump line.
 */
function teleportJump(ctx: Ctx, idx: number, hexes: number): boolean {
  const { s } = ctx;
  const racer = s.racers[idx];
  const from = { ...racer.pos };
  let dest = from;
  for (let i = 0; i < hexes; i++) dest = step(dest, racer.facing);
  if (!inBounds(s.board, dest)) {
    let last = from;
    for (;;) {
      const next = step(last, racer.facing);
      if (!inBounds(s.board, next)) break;
      last = next;
    }
    killRacer(ctx, idx, { type: 'racer-fell', player: racer.player, cause: 'edge', at: last });
    return true;
  }
  if (racerIndexAt(ctx, dest, idx) !== -1) return false;
  racer.pos = { ...dest };
  emit(ctx, {
    type: 'racer-teleported',
    player: racer.player,
    from,
    to: { ...dest },
    via: 'teleporter',
  });
  if (fallsAt(ctx, dest)) {
    killRacer(ctx, idx, { type: 'racer-fell', player: racer.player, cause: 'pit', at: dest });
  }
  return true;
}

function flamerActiveAt(ctx: Ctx, pos: Hex): boolean {
  return (ctx.s.board.flamers ?? []).some(
    (f) => sameHex(f.pos, pos) && f.registers.includes(ctx.register),
  );
}

function rotateRacer(ctx: Ctx, idx: number, sixthTurnsCW: number): void {
  const racer = ctx.s.racers[idx];
  const from = racer.facing;
  racer.facing = rotate(from, sixthTurnsCW);
  emit(ctx, { type: 'racer-rotated', player: racer.player, from, to: racer.facing });
}

function moveRacer(ctx: Ctx, idx: number, steps: number, backward: boolean): void {
  for (let i = 0; i < steps; i++) {
    if (!isActive(ctx, idx)) return; // fell mid-move
    const facing = ctx.s.racers[idx].facing;
    if (!tryStep(ctx, idx, backward ? opposite(facing) : facing)) return; // blocked
  }
}

/**
 * Move one racer one hex in `dir`, chain-pushing any racers in the way. A
 * wall anywhere along the chain blocks the whole chain. Racers pushed over a
 * pit or off the board fall. Returns false only when blocked. `moverPushed`
 * marks the mover itself as shoved (pushers, repulsors, a shoved slide).
 *
 * `leap` makes the mover's step a single bound of two hexes: the hex between
 * is flown over (its pit, racer, repulsor and flamer are ignored), a wall on
 * either edge crossed still blocks, and whoever stands on the landing hex is
 * shoved as usual.
 */
function tryStep(ctx: Ctx, idx: number, dir: Facing, moverPushed = false, leap = false): boolean {
  const { s } = ctx;
  const mover = s.racers[idx];
  const blocked = () => {
    emit(ctx, { type: 'racer-blocked', player: mover.player, at: mover.pos, dir });
    return false;
  };
  const chain = [idx];
  let scan = mover.pos;
  if (leap) {
    if (wallBlocked(s.board, scan, dir)) return blocked();
    scan = step(scan, dir);
  }
  for (;;) {
    // Climber: its own Move 1 crosses the wall on the edge it leaves by.
    // Walls further down a chain it pushes still hold.
    const climbs = ctx.climber === idx && !moverPushed && chain.length === 1;
    if (!climbs && wallBlocked(s.board, scan, dir)) return blocked();
    const next = step(scan, dir);
    if (!inBounds(s.board, next)) break; // chain head gets shoved off the board
    // Repulsor (card movement only; a fling doesn't re-trigger): whoever
    // would enter is flung straight back, chain-pushing everything behind
    // it, and the card's remaining movement is lost.
    if (ctx.cardMove && !ctx.repulsing && kindAt(ctx, next) === 'repulsor') {
      repulse(ctx, chain[chain.length - 1], dir);
      return false;
    }
    const occupant = racerIndexAt(ctx, next, idx);
    if (occupant === -1) break;
    // Immovable: a racer's shove stops dead against it. Pushers fire outside
    // card movement, so they still move it.
    if (ctx.cardMove && hasTrait(s.racers[occupant], 'immovable')) return blocked();
    chain.push(occupant);
    scan = next;
  }

  // Move far end first so nobody overlaps mid-shift.
  for (let i = chain.length - 1; i >= 0; i--) {
    const racer = s.racers[chain[i]];
    const from = racer.pos;
    const leaping = leap && i === 0;
    const over = step(from, dir);
    const to = leaping ? step(over, dir) : over;
    if (!inBounds(s.board, to)) {
      // Edge deaths are framed at the last on-board cell.
      const at = leaping && inBounds(s.board, over) ? over : from;
      killRacer(ctx, chain[i], { type: 'racer-fell', player: racer.player, cause: 'edge', at });
      continue;
    }
    racer.pos = to;
    emit(ctx, {
      type: 'racer-moved',
      player: racer.player,
      from,
      to,
      pushed: i > 0 || moverPushed,
      ...(leaping ? { leap: true as const } : {}),
    });
    if (ctx.cardMove) {
      if (flamerActiveAt(ctx, to)) applyDamage(ctx, chain[i], 1, 'flamer');
      if (!racer.destroyed && !ctx.repulsing) maybePortal(ctx, chain[i]);
    }
    if (!racer.destroyed && fallsAt(ctx, racer.pos)) {
      killRacer(ctx, chain[i], {
        type: 'racer-fell',
        player: racer.player,
        cause: 'pit',
        at: { ...racer.pos },
      });
    }
  }
  // Only a racer's card movement is a shove; belts never push and a pusher's
  // chain is the board's doing.
  if (ctx.cardMove && chain.length > 1) shoveEffects(ctx, chain, dir, moverPushed);
  return true;
}

/**
 * What a shove does beyond moving the chain one hex: spines prick whoever is
 * pressed against them, a bully hurts everyone it moves under its own card,
 * and a racer with `shovedSlide` > 1 keeps sliding (far end first, shoving
 * whatever is ahead of it).
 */
function shoveEffects(ctx: Ctx, chain: number[], dir: Facing, moverPushed: boolean): void {
  const { s } = ctx;
  const hurtOnce = (key: string, target: number, source: DamageSource) => {
    if (ctx.shoveHurt.has(key)) return;
    ctx.shoveHurt.add(key);
    applyDamage(ctx, target, 1, source);
  };
  const bully = !moverPushed && hasTrait(s.racers[chain[0]], 'bully');
  for (let i = 1; i < chain.length; i++) {
    if (hasTrait(s.racers[chain[i]], 'spines')) {
      hurtOnce(`spines:${chain[i]}:${chain[i - 1]}`, chain[i - 1], 'spines');
    }
    if (bully) hurtOnce(`bully:${chain[i]}`, chain[i], 'bully');
  }
  for (let i = chain.length - 1; i >= 1; i--) {
    const extra = statsOf(s.racers[chain[i]]).shovedSlide - 1;
    for (let k = 0; k < extra; k++) {
      if (!isActive(ctx, chain[i]) || !tryStep(ctx, chain[i], dir, true)) break;
    }
  }
}

/**
 * Repulsor fling: the racer that ran (or was pushed) into the field is shoved
 * directly away by the moving racer's card value, with normal chain pushing,
 * wall blocking and falls. The summary event trails its racer-moved steps.
 */
function repulse(ctx: Ctx, idx: number, dir: Facing): void {
  const racer = ctx.s.racers[idx];
  const from = { ...racer.pos };
  const back = opposite(dir);
  ctx.repulsing = true;
  for (let i = 0; i < ctx.cardValue; i++) {
    if (!isActive(ctx, idx)) break;
    if (!tryStep(ctx, idx, back, true)) break;
  }
  ctx.repulsing = false;
  emit(ctx, { type: 'repulsed', player: racer.player, from, to: { ...racer.pos } });
}

/** Relocate a racer standing on a portal to its twin, if the twin is free. */
function maybePortal(ctx: Ctx, idx: number): void {
  const { s } = ctx;
  const racer = s.racers[idx];
  const tile = tileAt(s.board, racer.pos);
  if (tile?.kind !== 'portal') return;
  const twin = twinPortal(s.board, racer.pos, tile.color);
  if (!twin || racerIndexAt(ctx, twin, idx) !== -1) return; // unpaired/occupied → inert
  const from = { ...racer.pos };
  racer.pos = { ...twin };
  emit(ctx, { type: 'racer-teleported', player: racer.player, from, to: { ...twin }, via: 'portal' });
}

// ---------------------------------------------------------------------------
// Board elements

function conveyorPulse(ctx: Ctx, expressOnly: boolean): void {
  const { s } = ctx;
  interface Proposal {
    idx: number;
    from: Hex;
    to: Hex;
    /** Travel direction this pulse — the source belt's exit facing. */
    dir: Facing;
    express: boolean;
    cancelled: boolean;
    /** Why it stayed put, and which contest it belongs to (#8413). */
    bump?: { reason: 'clash' | 'swap' | 'robot'; group: string };
  }
  const proposals: Proposal[] = [];
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const pos = s.racers[idx].pos;
    const tile = tileAt(s.board, pos);
    // A water current pulses with the normal belts.
    const belt =
      tile?.kind === 'conveyor' ? tile
      : tile?.kind === 'water' && tile.current !== undefined
        ? { dir: tile.current, express: false }
      : null;
    if (!belt) continue;
    if (expressOnly && !belt.express) continue;
    if (wallBlocked(s.board, pos, belt.dir)) continue;
    proposals.push({
      idx,
      from: pos,
      to: step(pos, belt.dir),
      dir: belt.dir,
      express: belt.express,
      cancelled: false,
    });
  }

  const live = () => proposals.filter((p) => !p.cancelled);
  // Two riders only contend when both are solid: a virtual racer ignores
  // the others and they ignore it (#8405).
  const contend = (p: Proposal, q: Proposal) =>
    q !== p && !s.racers[p.idx].virtual && !s.racers[q.idx].virtual;
  const hasLiveProposal = (idx: number) => live().some((p) => p.idx === idx);

  // Cancel until stable: converging racers, head-on swaps, and moves into a
  // racer that is not itself moving all stay put.
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of live()) {
      const blockerIdx = racerIndexAt(ctx, p.to, p.idx);
      if (blockerIdx !== -1 && blockerIdx !== p.idx && !hasLiveProposal(blockerIdx)) {
        p.cancelled = true;
        p.bump ??= { reason: 'robot', group: 'robot' };
        changed = true;
        continue;
      }
      // Nobody contests a hex that isn't there: two riders carried over the same
      // edge both fall, instead of holding each other on the board (#8418).
      const rival = inBounds(s.board, p.to) && live().find((q) => contend(p, q) && sameHex(q.to, p.to));
      if (rival) {
        p.cancelled = true;
        rival.cancelled = true;
        const group = `clash:${p.to.q},${p.to.r}`;
        p.bump ??= { reason: 'clash', group };
        rival.bump ??= { reason: 'clash', group };
        changed = true;
        continue;
      }
      const swapper = live().find(
        (q) => contend(p, q) && sameHex(q.to, p.from) && sameHex(p.to, q.from),
      );
      if (swapper) {
        p.cancelled = true;
        swapper.cancelled = true;
        const group = `swap:${Math.min(p.idx, swapper.idx)}`;
        p.bump ??= { reason: 'swap', group };
        swapper.bump ??= { reason: 'swap', group };
        changed = true;
      }
    }
  }

  // The riders that stayed put bump toward where they were going and slide
  // back (#8413), one event per contest so they bump together.
  const contests = new Map<string, Proposal[]>();
  for (const p of proposals) {
    if (!p.bump) continue;
    const riders = contests.get(p.bump.group);
    if (riders) riders.push(p);
    else contests.set(p.bump.group, [p]);
  }
  // An express rider pulses twice a register: the same bump again adds nothing.
  const bumpKey = (player: PlayerId, from: Hex, to: Hex) =>
    `${player}|${from.q},${from.r}|${to.q},${to.r}`;
  const bumpedThisRegister = new Set<string>();
  for (let i = ctx.events.length - 1; i >= 0; i--) {
    const e = ctx.events[i];
    if (e.type === 'register-started') break;
    if (e.type === 'conveyor-bumped') {
      for (const r of e.riders) bumpedThisRegister.add(bumpKey(r.player, r.from, r.to));
    }
  }
  for (const contest of contests.values()) {
    const riders = contest
      .map((p) => ({ player: s.racers[p.idx].player, from: { ...p.from }, to: { ...p.to } }))
    // Skip only a contest that already played out whole: one with a new
    // rider (an express rider meeting a normal one on the second pulse)
    // bumps again with all its riders, so a clash never shows one robot.
    if (riders.every((r) => bumpedThisRegister.has(bumpKey(r.player, r.from, r.to)))) continue;
    emit(ctx, { type: 'conveyor-bumped', reason: contest[0].bump!.reason, riders });
  }

  // Survivors have distinct destinations; apply simultaneously.
  for (const p of live()) {
    const racer = s.racers[p.idx];
    if (!inBounds(s.board, p.to)) {
      killRacer(ctx, p.idx, { type: 'racer-fell', player: racer.player, cause: 'edge', at: p.from });
      continue;
    }
    racer.pos = p.to;
    emit(ctx, {
      type: 'conveyor-moved',
      player: racer.player,
      from: p.from,
      to: p.to,
      express: p.express,
    });
    // Belt bend: a racer the BELT carries onto a belt pointing another way
    // turns with it, by the difference (60° soft bend or 120° hard bend).
    // Walking, pushing and respawning onto a belt never turn (they don't
    // come through here), and neither does a head-on belt (180°).
    const dest = tileAt(s.board, p.to);
    if (dest?.kind === 'conveyor' && !hasTrait(racer, 'swimmer')) {
      const bend = turnBetween(p.dir, dest.dir);
      if (bend !== 0 && bend !== 3) {
        const from = racer.facing;
        racer.facing = rotate(from, bend);
        emit(ctx, {
          type: 'conveyor-rotated',
          player: racer.player,
          cw: bend > 0,
          from,
          to: racer.facing,
        });
      }
    }
    if (fallsAt(ctx, p.to)) {
      killRacer(ctx, p.idx, { type: 'racer-fell', player: racer.player, cause: 'pit', at: p.to });
    }
  }
}

/** A trap-door listed for this register drops whoever stands on it at phase start. */
function openTrapdoors(ctx: Ctx): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    if (fallsAt(ctx, racer.pos)) {
      killRacer(ctx, idx, {
        type: 'racer-fell',
        player: racer.player,
        cause: 'pit',
        at: { ...racer.pos },
      });
    }
  }
}

/** Pushers shove the racer in their cell one hex, with normal chain pushing. */
function firePushers(ctx: Ctx, register: number): void {
  for (const pusher of ctx.s.board.pushers ?? []) {
    if (!pusher.registers.includes(register)) continue;
    // A virtual racer sharing the hex is shoved too, on its own (#8405).
    for (const idx of racersAt(ctx, pusher.pos)) {
      emit(ctx, {
        type: 'pusher-fired',
        at: { ...pusher.pos },
        dir: pusher.facing,
        player: ctx.s.racers[idx].player,
      });
      tryStep(ctx, idx, pusher.facing, true);
    }
  }
}

/** Crushers destroy the racer in their cell outright (after gears). */
function fireCrushers(ctx: Ctx, register: number): void {
  for (const crusher of ctx.s.board.crushers ?? []) {
    if (!crusher.registers.includes(register)) continue;
    for (const idx of racersAt(ctx, crusher.pos)) {
      const racer = ctx.s.racers[idx];
      emit(ctx, { type: 'crusher-crushed', player: racer.player, at: { ...crusher.pos } });
      killRacer(ctx, idx, { type: 'racer-destroyed', player: racer.player, at: { ...racer.pos } });
    }
  }
}

/** Gears and whirlpools turn their rider one sixth (60°), or two with `turns: 2`. */
function rotateGears(ctx: Ctx): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    const tile = tileAt(s.board, racer.pos);
    if (tile?.kind !== 'gear' && tile?.kind !== 'whirlpool') continue;
    const from = racer.facing;
    racer.facing = rotate(from, (tile.cw ? 1 : -1) * (tile.turns ?? 1));
    emit(ctx, { type: 'gear-rotated', player: racer.player, cw: tile.cw, from, to: racer.facing });
  }
}

// ---------------------------------------------------------------------------
// Lasers and damage

/**
 * Trace a beam; returns cells crossed and the index of the racer hit (-1 if
 * none). A board laser's beam starts in its own cell (`includeStart`); a
 * racer's starts in the next one. `range` caps how many hexes the shot
 * enters (a racer stat); a target further off is not hit.
 */
function traceBeam(
  ctx: Ctx,
  start: Hex,
  facing: Facing,
  includeStart: boolean,
  range = Infinity,
): { path: Hex[]; hit: number; virtualHits: number[] } {
  // Only a board beam (includeStart) burns virtual racers (#8405) — every
  // one on a hex it reaches, including the hex a solid racer stops it on —
  // and none of them ever stops a beam. Racer shots ignore virtual racers.
  const virtualsOn = (path: Hex[]) =>
    includeStart
      ? path.flatMap((h) => racersAt(ctx, h).filter((i) => ctx.s.racers[i].virtual))
      : [];
  if (includeStart) {
    const here = racerIndexAt(ctx, start);
    if (here !== -1) return { path: [start], hit: here, virtualHits: virtualsOn([start]) };
  }
  const fire = lineOfFire(ctx.s.board, start, facing, (p) => racerIndexAt(ctx, p) !== -1);
  const reached = fire.path.length <= range;
  const path = reached ? fire.path : fire.path.slice(0, range);
  const full = includeStart ? [start, ...path] : path;
  return {
    path: full,
    hit: fire.hit && reached ? racerIndexAt(ctx, fire.hit) : -1,
    virtualHits: virtualsOn(full),
  };
}

/**
 * Board AND racer lasers fire in ONE simultaneous segment: every beam is
 * traced from the same position snapshot before any damage lands, so a racer
 * destroyed by a board laser still returns fire, and its body still blocks
 * other beams. Events: board shots, then racer shots, then all damage.
 */
function fireLasers(ctx: Ctx): void {
  const { s } = ctx;
  const shots: { event: HexEvent; hit: number; virtualHits: number[]; strength: number }[] = [];
  for (const laser of s.board.lasers ?? []) {
    const { path, hit, virtualHits } = traceBeam(ctx, laser.pos, laser.facing, true);
    shots.push({
      event: {
        type: 'laser-fired',
        source: 'board',
        path,
        origin: { ...laser.pos },
        facing: laser.facing,
        hit: hit === -1 ? undefined : s.racers[hit].player,
        strength: laser.strength,
      },
      hit,
      virtualHits,
      strength: laser.strength,
    });
  }
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    if (racer.poweredDown) continue; // systems off: doesn't fire, still gets hit
    if (racer.virtual) continue; // not there to other racers: neither fires nor is shot
    const { shotRange, shotStrength } = statsOf(racer);
    const { path, hit } = traceBeam(ctx, racer.pos, racer.facing, false, shotRange);
    shots.push({
      event: {
        type: 'laser-fired',
        source: 'racer',
        shooter: racer.player,
        path,
        origin: { ...racer.pos },
        facing: racer.facing,
        hit: hit === -1 ? undefined : s.racers[hit].player,
        strength: shotStrength,
      },
      hit,
      virtualHits: [],
      strength: shotStrength,
    });
  }
  for (const shot of shots) emit(ctx, shot.event);
  for (const shot of shots) {
    if (shot.hit !== -1) applyDamage(ctx, shot.hit, shot.strength);
    for (const idx of shot.virtualHits) applyDamage(ctx, idx, shot.strength);
  }
}

/**
 * Environmental floor damage, part of the laser segment: waste and
 * whirlpools burn a racer ending ANY register on them, radiation only one
 * ending the TURN there, and an active flamer burns 1 more.
 */
function hazardFloorDamage(ctx: Ctx, register: number): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const pos = s.racers[idx].pos;
    const kind = kindAt(ctx, pos);
    if (kind === 'waste') applyDamage(ctx, idx, 1, 'waste');
    else if (kind === 'whirlpool') applyDamage(ctx, idx, 1, 'whirlpool');
    else if (kind === 'radiation' && register === 5) applyDamage(ctx, idx, 1, 'radiation');
    if (flamerActiveAt(ctx, pos)) applyDamage(ctx, idx, 1, 'flamer');
  }
}

function applyDamage(
  ctx: Ctx,
  idx: number,
  amount: number,
  source?: DamageSource,
): void {
  const racer = ctx.s.racers[idx];
  if (racer.destroyed || racer.eliminated) return;
  const { destroyAt, lockFrom } = statsOf(racer);
  const before = racer.damage;
  racer.damage = Math.min(destroyAt, racer.damage + amount);
  emit(ctx, {
    type: 'damage',
    player: racer.player,
    amount,
    total: racer.damage,
    ...(source ? { source } : {}),
  });

  if (racer.damage >= destroyAt) {
    killRacer(ctx, idx, { type: 'racer-destroyed', player: racer.player, at: racer.pos });
    return;
  }

  // Registers lock from 5 downward as damage crosses 5, 6, 7, 8 (from the
  // racer's `lockFrom`), each with the card it holds THIS turn, which then
  // repeats until the lock clears.
  const wasLocked = lockedCountAt(before, lockFrom);
  const nowLocked = lockedCountAt(racer.damage, lockFrom);
  const effective = ctx.effective.get(racer.player);
  for (let k = wasLocked + 1; k <= nowLocked; k++) {
    const register = 6 - k; // k-th lock claims register 5, then 4, ...
    const card = effective?.[register - 1] ?? null;
    racer.lockedRegisters[register - 1] = card;
    emit(ctx, { type: 'register-locked', player: racer.player, register, card });
  }
}

// ---------------------------------------------------------------------------
// Death, elimination, respawn

/**
 * Shared death path for pits, edges, crushers and destruction by damage.
 * `causeEvent` is emitted first, then life-lost and, if out of lives,
 * player-eliminated. Locked cards return to the discard via cleanUpCards.
 */
function killRacer(ctx: Ctx, idx: number, causeEvent: HexEvent): void {
  const racer = ctx.s.racers[idx];
  emit(ctx, causeEvent);
  racer.destroyed = true;
  racer.lockedRegisters = [null, null, null, null, null];
  delete racer.poweredDown; // destruction ends a power-down
  delete racer.virtual; // decided afresh when it respawns
  // Burrower: a pit is just a hole to it — out for the turn, but no life lost.
  if (
    causeEvent.type === 'racer-fell' &&
    causeEvent.cause === 'pit' &&
    hasTrait(racer, 'burrower')
  ) {
    return;
  }
  racer.lives -= 1;
  emit(ctx, { type: 'life-lost', player: racer.player, remaining: racer.lives });
  if (racer.lives <= 0) {
    racer.eliminated = true;
    emit(ctx, { type: 'player-eliminated', player: racer.player });
    checkLastStanding(ctx);
  }
}

function checkLastStanding(ctx: Ctx): void {
  const { s } = ctx;
  if (s.winner !== null || s.racers.length < 2) return;
  const alive = s.racers.filter((r) => !r.eliminated);
  if (alive.length === 1) {
    s.winner = alive[0].player;
    emit(ctx, { type: 'game-won', player: alive[0].player, reason: 'last-standing' });
  }
}

function touchCheckpoints(ctx: Ctx): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    const flag = flagAt(s.board, racer.pos);
    if (flag === null) continue;
    racer.archive = { ...racer.pos }; // any checkpoint updates the respawn point
    if (flag === racer.checkpoints + 1) {
      racer.checkpoints = flag;
      emit(ctx, { type: 'checkpoint-claimed', player: racer.player, checkpoint: flag });
      if (racer.checkpoints === ctx.target && s.winner === null) {
        s.winner = racer.player;
        emit(ctx, { type: 'game-won', player: racer.player, reason: 'checkpoints' });
        return;
      }
    }
  }
}

/**
 * End-of-turn repair: a racer ending the turn on a wrench or a flag discards
 * 1 damage and moves its archive there. Runs before respawn and before
 * cleanUpCards, so a register this unlocks releases its card the same turn.
 */
function repairRacers(ctx: Ctx): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    if (!isActive(ctx, idx)) continue;
    const racer = s.racers[idx];
    const onFlag = flagAt(s.board, racer.pos) !== null;
    if (kindAt(ctx, racer.pos) !== 'wrench' && !onFlag) continue;
    racer.archive = { ...racer.pos };
    if (!onFlag && hasTrait(racer, 'noWrenchHeal')) continue;
    if (racer.damage <= 0) continue;
    const { lockFrom } = statsOf(racer);
    const before = racer.damage;
    racer.damage -= 1;
    emit(ctx, { type: 'repair', player: racer.player, amount: 1, total: racer.damage });
    for (let register = 1; register <= 5; register++) {
      if (
        isLockedAt(before, register, lockFrom) &&
        !isLockedAt(racer.damage, register, lockFrom)
      ) {
        const card = racer.lockedRegisters[register - 1];
        racer.lockedRegisters[register - 1] = null;
        emit(ctx, { type: 'register-unlocked', player: racer.player, register, card });
      }
    }
  }
}

/**
 * A just-respawned racer's player picks its facing (any of six) while
 * programming the next turn; the choice lands here, right after
 * turn-started, as a plain racer-rotated. The justRespawned flag gates it
 * and clears whether or not a choice arrived.
 */
function applyRespawnFacing(ctx: Ctx, choices: Record<PlayerId, Facing> | undefined): void {
  const { s } = ctx;
  for (let idx = 0; idx < s.racers.length; idx++) {
    const racer = s.racers[idx];
    if (!racer.justRespawned) continue;
    const to = choices?.[racer.player];
    if (isActive(ctx, idx) && to !== undefined && FACINGS.includes(to) && to !== racer.facing) {
      const from = racer.facing;
      racer.facing = to;
      emit(ctx, { type: 'racer-rotated', player: racer.player, from, to });
    }
    delete racer.justRespawned;
  }
}

/**
 * A powered-down racer sheds ALL damage at the start of the turn it spends
 * down. Its locked cards go straight to the discard pile: it has no
 * effective program for cleanUpCards to sweep.
 */
function powerDownRepair(ctx: Ctx): void {
  const { s } = ctx;
  for (const racer of s.racers) {
    if (!racer.poweredDown || racer.eliminated) continue;
    if (racer.damage <= 0) continue;
    const { lockFrom } = statsOf(racer);
    const before = racer.damage;
    racer.damage = 0;
    emit(ctx, { type: 'repair', player: racer.player, amount: before, total: 0 });
    for (let register = 1; register <= 5; register++) {
      if (!isLockedAt(before, register, lockFrom)) continue;
      const card = racer.lockedRegisters[register - 1];
      racer.lockedRegisters[register - 1] = null;
      emit(ctx, { type: 'register-unlocked', player: racer.player, register, card });
      if (card !== null) s.deck.discardPile.push(card);
    }
  }
}

/**
 * End-of-turn power-down bookkeeping: named players go (or stay) down next
 * turn; a racer down this turn whose player is not named wakes. A racer
 * destroyed this turn is in neither branch.
 */
function applyPowerDownChoices(ctx: Ctx, names: PlayerId[] | undefined): void {
  const { s } = ctx;
  const chosen = new Set(names ?? []);
  for (let idx = 0; idx < s.racers.length; idx++) {
    const racer = s.racers[idx];
    if (!isActive(ctx, idx)) continue;
    if (racer.poweredDown) {
      if (!chosen.has(racer.player)) {
        delete racer.poweredDown;
        emit(ctx, { type: 'racer-powered-up', player: racer.player });
      }
    } else if (chosen.has(racer.player)) {
      racer.poweredDown = true;
      emit(ctx, { type: 'racer-powered-down', player: racer.player });
    }
  }
}

/**
 * Respawn on the archive (#8405): a racer coming back onto an archive
 * another racer is standing on, or that another racer is coming back to at
 * the same time, comes back VIRTUAL — it shares the hex and passes through
 * racers until it starts a turn alone. Nobody is bumped.
 */
function respawnRacers(ctx: Ctx): void {
  const { s } = ctx;
  const returning = s.racers.filter((r) => r.destroyed && !r.eliminated);
  for (let idx = 0; idx < s.racers.length; idx++) {
    const racer = s.racers[idx];
    if (!racer.destroyed || racer.eliminated) continue;
    racer.pos = respawnSpot(ctx, racer.archive);
    const shared =
      racersAt(ctx, racer.pos).length > 0 ||
      (sameHex(racer.pos, racer.archive) &&
        returning.some((r) => r !== racer && sameHex(r.archive, racer.archive)));
    racer.facing = RESPAWN_FACING; // the player's choice arrives with next turn's program
    racer.damage = RESPAWN_DAMAGE;
    racer.destroyed = false;
    racer.justRespawned = true;
    if (shared) racer.virtual = true;
    emit(ctx, {
      type: 'racer-respawned',
      player: racer.player,
      pos: { ...racer.pos },
      facing: racer.facing,
      ...(shared ? { virtual: true as const } : {}),
    });
  }
}

/**
 * The archive cell — shared, if need be (see respawnRacers). Only an archive
 * that is off the board or a pit falls back to the nearest empty non-pit
 * hex by hex distance (ties: lowest q, then lowest r — deterministic).
 */
function respawnSpot(ctx: Ctx, archive: Hex): Hex {
  const { s } = ctx;
  const standable = (p: Hex) => inBounds(s.board, p) && kindAt(ctx, p) !== 'pit';
  if (standable(archive)) return { ...archive };
  const free = (p: Hex) => standable(p) && racersAt(ctx, p).length === 0;
  let best: Hex | null = null;
  for (const h of allHexes(s.board)) {
    if (!free(h)) continue;
    if (best === null || distance(h, archive) < distance(best, archive)) best = h;
  }
  return best ?? { ...archive }; // board completely full — should never happen
}

// ---------------------------------------------------------------------------
// End-of-turn card bookkeeping

/**
 * Discard leftover hands and every card played this turn that did not end
 * the turn held by a locked register, all into the shared discard pile.
 */
function cleanUpCards(ctx: Ctx): void {
  const { s } = ctx;
  for (const racer of s.racers) {
    discardHand(s, racer.player);
    const effective = ctx.effective.get(racer.player);
    if (!effective) continue;
    const stillLocked = new Set(
      racer.lockedRegisters.filter((c): c is Card => c !== null).map((c) => c.id),
    );
    for (const card of effective) {
      if (card !== null && !stillLocked.has(card.id)) {
        s.deck.discardPile.push(card);
      }
    }
  }
}
