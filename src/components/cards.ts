import type { CardType } from '../engine';
import type { CardMotion } from './cardArt/CardArt';

export const CARD_LABEL: Record<CardType, string> = {
  move1: 'Move 1',
  move2: 'Move 2',
  move3: 'Move 3',
  backUp: 'Back Up',
  turnLeft: 'Turn Left',
  turnRight: 'Turn Right',
  uTurn: 'U-Turn',
};

export const CARD_GLYPH: Record<CardType, string> = {
  move1: '↑',
  move2: '↑↑',
  move3: '↑↑↑',
  backUp: '↓',
  turnLeft: '↰',
  turnRight: '↱',
  uTurn: '⟲',
};

/** The card's picture (glow-up G2, #7555): square grid, 90-degree turns. */
export const CARD_MOTION: Record<CardType, CardMotion> = {
  move1: { kind: 'forward', steps: 1 },
  move2: { kind: 'forward', steps: 2 },
  move3: { kind: 'forward', steps: 3 },
  backUp: { kind: 'back' },
  turnLeft: { kind: 'turn', degrees: -90 },
  turnRight: { kind: 'turn', degrees: 90 },
  uTurn: { kind: 'turn', degrees: 180 },
};

/** What each card does, for hover titles and the board legend. */
export const CARD_HELP: Record<CardType, string> = {
  move1: 'drive 1 space forward',
  move2: 'drive 2 spaces forward',
  move3: 'drive 3 spaces forward',
  backUp: 'reverse 1 space, no turning',
  turnLeft: 'turn 90° left on the spot',
  turnRight: 'turn 90° right on the spot',
  uTurn: 'turn around on the spot',
};

/** Hover text for one card: what it does and what its priority means. */
export function cardTitle(
  label: string,
  help: string,
  priority: number,
  order = 'higher goes first in a register',
): string {
  return `${label}: ${help}. Priority ${priority} (${order}).`;
}
