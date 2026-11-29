/**
 * The Hedgerow Hustle roster. Every racer is one perk and one flaw, both
 * passive, expressed as DATA: a stat that differs from the default, or a named
 * trait the engine checks at the one place the rule applies. `execute.ts`
 * never asks which species a racer is — it asks `statsOf` / `hasTrait`.
 *
 * A racer with no `species` is the plain racer: all defaults, no traits.
 */

export type RacerId =
  | 'hare'
  | 'badger'
  | 'otter'
  | 'mouse'
  | 'squirrel'
  | 'mole'
  | 'hedgehog'
  | 'fox'
  | 'shrew'
  | 'stoat';

export interface RacerStats {
  /** Cards dealt at 0 damage; each damage point is one card fewer. */
  handSize: number;
  lives: number;
  /** Damage total that destroys the racer. */
  destroyAt: number;
  /** Damage at which register 5 locks; each further point locks one more. */
  lockFrom: number;
  /** Hexes the blowgun reaches. */
  shotRange: number;
  /** Damage one blowgun hit deals. */
  shotStrength: number;
  /** Added to a card's priority when ordering a register. Order only: the
   * card keeps its printed number. */
  initiative: number;
  /** Hexes a Move 3 card moves. */
  move3Steps: number;
  /** Hexes it travels when another racer shoves it. */
  shovedSlide: number;
}

export const DEFAULT_STATS: Readonly<RacerStats> = {
  handSize: 9,
  lives: 3,
  destroyAt: 10,
  lockFrom: 5,
  shotRange: Infinity,
  shotStrength: 1,
  initiative: 0,
  move3Steps: 3,
  shovedSlide: 1,
};

export type RacerTrait =
  /** A Move 3 jumps its first hex: one bound of 2, over a pit or a racer. */
  | 'leap'
  /** Another racer's shove can't move it; the shove is blocked like a wall. */
  | 'immovable'
  /** No movement penalty starting in water; belt bends never turn it. */
  | 'swimmer'
  /** A Move 1 crosses a wall on the edge it leaves through. */
  | 'climber'
  /** Falling in a pit costs no life. */
  | 'burrower'
  /** A racer that shoves it takes 1 damage. */
  | 'spines'
  /** Acts first when acting order is tied. */
  | 'winsTies'
  /** Wrenches heal it nothing (flags still do). */
  | 'noWrenchHeal'
  /** A racer it shoves takes 1 damage. */
  | 'bully';

export interface RacerDef {
  id: RacerId;
  name: string;
  /** One line each, shown on the pick card. */
  perk: string;
  flaw: string;
  stats: Partial<RacerStats>;
  traits: readonly RacerTrait[];
}

export const RACERS: readonly RacerDef[] = [
  {
    id: 'hare',
    name: 'Hare',
    perk: 'Leap: a Move 3 starts with a bound of 2, clearing a pit or a racer in between.',
    flaw: 'Holds 8 cards.',
    stats: { handSize: 8 },
    traits: ['leap'],
  },
  {
    id: 'badger',
    name: 'Badger',
    perk: 'Immovable: other racers cannot shove it.',
    flaw: 'Its Move 3 only moves 2.',
    stats: { move3Steps: 2 },
    traits: ['immovable'],
  },
  {
    id: 'otter',
    name: 'Otter',
    perk: 'Swimmer: water never slows it and belt bends never turn it.',
    flaw: 'Its blowgun only reaches 3 hexes.',
    stats: { shotRange: 3 },
    traits: ['swimmer'],
  },
  {
    id: 'mouse',
    name: 'Mouse',
    perk: 'Draws 10 cards.',
    flaw: 'A shove sends it sliding 2 hexes.',
    stats: { handSize: 10, shovedSlide: 2 },
    traits: [],
  },
  {
    id: 'squirrel',
    name: 'Squirrel',
    perk: 'Climber: a Move 1 crosses a wall.',
    flaw: 'Registers start locking at 4 damage.',
    stats: { lockFrom: 4 },
    traits: ['climber'],
  },
  {
    id: 'mole',
    name: 'Mole',
    perk: 'Burrower: falling in a pit costs no life.',
    flaw: 'Its blowgun only hits the next hex.',
    stats: { shotRange: 1 },
    traits: ['burrower'],
  },
  {
    id: 'hedgehog',
    name: 'Hedgehog',
    perk: 'Spines: a racer that shoves it takes 1 damage.',
    flaw: 'Every card acts 100 later.',
    stats: { initiative: -100 },
    traits: ['spines'],
  },
  {
    id: 'fox',
    name: 'Fox',
    perk: 'Every card acts 50 earlier, and it wins ties.',
    flaw: 'Wrenches heal it nothing (flags still do).',
    stats: { initiative: 50 },
    traits: ['winsTies', 'noWrenchHeal'],
  },
  {
    id: 'shrew',
    name: 'Shrew',
    perk: 'Its blowgun deals 2 damage.',
    flaw: 'Only 2 lives.',
    stats: { shotStrength: 2, lives: 2 },
    traits: [],
  },
  {
    id: 'stoat',
    name: 'Stoat',
    perk: 'Bully: a racer it shoves takes 1 damage.',
    flaw: 'Destroyed at 8 damage.',
    stats: { destroyAt: 8 },
    traits: ['bully'],
  },
];

export const RACER_IDS: readonly RacerId[] = RACERS.map((r) => r.id);

/** Anything carrying an optional species — a RacerState, or a bare pick. */
export interface HasSpecies {
  species?: RacerId;
}

export function racerDef(id: RacerId | undefined): RacerDef | undefined {
  return id === undefined ? undefined : RACERS.find((r) => r.id === id);
}

/** The racer's full stat block: defaults with its species' overrides. */
export function statsOf(racer: HasSpecies): RacerStats {
  const def = racerDef(racer.species);
  return def ? { ...DEFAULT_STATS, ...def.stats } : { ...DEFAULT_STATS };
}

export function hasTrait(racer: HasSpecies, trait: RacerTrait): boolean {
  return racerDef(racer.species)?.traits.includes(trait) ?? false;
}

/** Registers locked at `damage` when register 5 locks at `lockFrom` (locks
 * fill from 5 downward, one more per further point). */
export function lockedCountAt(damage: number, lockFrom: number): number {
  return Math.max(0, Math.min(5, damage - (lockFrom - 1)));
}

/** Is 1-based register r locked at `damage` for a racer locking from `lockFrom`? */
export function isLockedAt(damage: number, register: number, lockFrom: number): boolean {
  return register > 5 - lockedCountAt(damage, lockFrom);
}

/** Registers locked at this racer's current damage. */
export function lockedCount(racer: HasSpecies & { damage: number }): number {
  return lockedCountAt(racer.damage, statsOf(racer).lockFrom);
}

/** Is 1-based register r locked for this racer right now? */
export function isLocked(racer: HasSpecies & { damage: number }, register: number): boolean {
  return isLockedAt(racer.damage, register, statsOf(racer).lockFrom);
}

/** Cards this racer is dealt at its current damage. */
export function handSizeOf(racer: HasSpecies & { damage: number }): number {
  return Math.max(0, statsOf(racer).handSize - racer.damage);
}
