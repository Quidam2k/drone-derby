// "How turns work" — the six lines on the programming screen, for both games.
// Read from the engines, not the README: hand = 9 − damage (classic deck.ts
// handSize; Hedgerow racers have their own hand size), registers lock from
// the last one back, belts → pushers → gears → lasers after every register,
// flags claimed by touchCheckpoints only at a register's end and only the
// next number, repair on a wrench or flag at turn end. rulesText.test pins
// the flag and repair lines to engine behaviour.

import { PIECE_TIP } from './pieces';

export type GameKind = 'classic' | 'hex';

/** The flag rule, word for word the same as the legend's flag line. */
export const FLAG_RULE = PIECE_TIP.checkpoint.replace(/^Flag: /, 'Flags: ');

export function turnLines(game: GameKind, handSize: number): string[] {
  const who = game === 'hex' ? 'racer' : 'robot';
  return [
    game === 'hex'
      ? `You hold ${handSize} cards (your racer's hand, minus 1 per damage). Fill the 5 registers, one card each (a locked register keeps its card), then submit.`
      : `You hold ${handSize} cards (9, minus 1 per damage). Fill the 5 registers, one card each (a locked register keeps its card), then submit.`,
    `When everyone has submitted, registers 1 to 5 run in order. In each one, every ${who}'s card goes, the highest priority number first${game === 'hex' ? " (some racers' initiative shifts their cards earlier or later)" : ''}.`,
    'After the cards, the board moves: belts carry, pushers shove, gears turn, then every laser fires.',
    `${FLAG_RULE} Claim them all to win.`,
    game === 'hex'
      ? 'End the turn on a wrench or a flag to repair 1 damage (the Fox heals on flags only).'
      : 'End the turn on a wrench or a flag to repair 1 damage.',
    'Cards are used up: you get a new hand every turn. Damage shrinks your hand, and heavy damage locks registers from the last one back.',
    game === 'hex'
      ? "Too much damage, or a pit, costs a life; your racer's card shows how many it has."
      : '10 damage, or a pit, costs one of your 3 lives.',
  ];
}

/**
 * The order things happen inside EACH of the five registers (classic rules,
 * engine/execute.ts "Resolution order per register"), as a reference card.
 * Hedgerow Hustle runs its own order, so this card is classic only.
 */
export const TURN_ORDER_CLASSIC: string[] = [
  'Cards: every robot plays this register\'s card, the highest priority number first.',
  'Express belts carry 1 square, then every belt carries 1 (so an express belt moves you 2 in all).',
  'Pushers shove, on the registers printed on them.',
  'Gears turn.',
  'Crushers slam, on the registers printed on them.',
  'Lasers fire: board lasers and robot lasers together.',
  'Toxic waste burns whoever ended the register on it (radiation only after register 5).',
  'Flags and wrenches: you claim the next flag only if you END the register on it.',
];

/** What happens once, after register 5. */
export const AFTER_REGISTERS_CLASSIC =
  'After register 5: robots on a wrench or flag repair 1 damage, destroyed robots return, and everyone is dealt a new hand.';
