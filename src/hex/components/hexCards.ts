import type { CardType } from '../engine';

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
