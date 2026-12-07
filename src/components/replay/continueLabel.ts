// What the replay's Continue button says (#16315: after the replay Todd could
// not tell what came next). It names the next step instead of "Continue".

/**
 * The button label once turn `turn`'s replay has played. `aliveBefore` is how
 * many robots were still in the game when the turn began: the game also ends,
 * with no `game-won` event, when every one of them is eliminated.
 */
export function continueLabel(
  turn: number,
  events: readonly { type: string }[],
  aliveBefore: number,
): string {
  const won = events.some((e) => e.type === 'game-won');
  const eliminated = events.filter((e) => e.type === 'player-eliminated').length;
  return won || (aliveBefore > 0 && eliminated >= aliveBefore)
    ? 'See how it ended →'
    : `On to turn ${turn + 1} →`;
}

export const REPLAY_STILL_PLAYING = 'Replay still playing. ⏩ skips to the end.';
