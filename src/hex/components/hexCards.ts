import type { CardType } from '../engine';
import type { CardMotion } from '../../components/cardArt/CardArt';

export const CARD_LABEL: Record<CardType, string> = {
  move1: 'Move 1',
  move2: 'Move 2',
  move3: 'Move 3',
  backUp: 'Back Up',
  softLeft: 'Soft Left',
  softRight: 'Soft Right',
  hardLeft: 'Hard Left',
  hardRight: 'Hard Right',
  aboutFace: 'About-Face',
};

/** Soft turns lean (60°), hard turns hook (120°). */
export const CARD_GLYPH: Record<CardType, string> = {
  move1: '↑',
  move2: '↑↑',
  move3: '↑↑↑',
  backUp: '↓',
  softLeft: '↖',
  softRight: '↗',
  hardLeft: '↰',
  hardRight: '↱',
  aboutFace: '⟲',
};

/** The card's picture (glow-up G2, #7555): soft turns 60, hard turns 120. */
export const CARD_MOTION: Record<CardType, CardMotion> = {
  move1: { kind: 'forward', steps: 1 },
  move2: { kind: 'forward', steps: 2 },
  move3: { kind: 'forward', steps: 3 },
  backUp: { kind: 'back' },
  softLeft: { kind: 'turn', degrees: -60 },
  softRight: { kind: 'turn', degrees: 60 },
  hardLeft: { kind: 'turn', degrees: -120 },
  hardRight: { kind: 'turn', degrees: 120 },
  aboutFace: { kind: 'turn', degrees: 180 },
};

/** What each card does, for hover titles and the board legend. */
export const CARD_HELP: Record<CardType, string> = {
  move1: 'move 1 hex forward',
  move2: 'move 2 hexes forward',
  move3: 'move 3 hexes forward',
  backUp: 'step 1 hex back, no turning',
  softLeft: 'turn 60° left on the spot',
  softRight: 'turn 60° right on the spot',
  hardLeft: 'turn 120° left on the spot',
  hardRight: 'turn 120° right on the spot',
  aboutFace: 'turn around on the spot',
};
