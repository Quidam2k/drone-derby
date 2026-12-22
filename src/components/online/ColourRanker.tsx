// The lobby's favourite-robot picker (#8411). Each player taps the robots they
// like in order; nothing is held, so two players can both put Blue first. The
// start deals everyone their best pick still free, choosing in a seeded random
// order — join order never matters — and the lobby already shows that deal
// (the "→ name" under each robot), because it is computed from the same seed.

import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { GameKind } from '../../online/gameKinds';
import { ordinal, toggleRank } from '../../online/rankAssign';
import { ROBOT_COLOURS } from '../../online/robotColours';
import { saveRanks } from '../../online/savedRanks';
import { RobotPortrait } from '../RobotPortrait';
import { errorMessage } from './common';
import type { GameView } from './OnlineGameScreen';

/** My ranking in this lobby: shown at once on tap, saved on the device and sent to the server. */
export function useLobbyRanks(g: GameView, kind: GameKind) {
  const setRanksMutation = useMutation(api.games.setRanks);
  const serverRanks = g.players.find((p) => p.seat === g.mySeat)?.ranks ?? [];
  const serverKey = serverRanks.join(',');
  const [ranks, setLocal] = useState<string[]>(serverRanks);
  const [error, setError] = useState<string | null>(null);
  // Follow the server (another tab, a rematch) whenever its copy changes.
  useEffect(() => setLocal(serverKey ? serverKey.split(',') : []), [serverKey]);

  const set = (next: string[]) => {
    setLocal(next);
    setError(null);
    saveRanks(kind, next);
    setRanksMutation({ gameId: g.gameId, ranks: next }).catch((e: unknown) => setError(errorMessage(e)));
  };
  return {
    ranks,
    error,
    toggle: (id: string) => set(toggleRank(ranks, id)),
    clear: () => set([]),
  };
}

export function ColourRanker({ g }: { g: GameView }) {
  const { ranks, error, toggle, clear } = useLobbyRanks(g, 'classic');
  return (
    <div className="colour-ranker" data-testid="colour-ranker">
      <p className="setup-hint">
        Tap your favourite robots in order. When the game starts everyone gets their best pick
        still free; if two people want the same one, a random draw decides, so it never matters who
        joined first.
      </p>
      <div className="colour-ranker-chips">
        {ROBOT_COLOURS.map((c, i) => {
          const rank = ranks.indexOf(c.id);
          const holder = g.players.find((p) => p.pick === c.id);
          return (
            <button
              key={c.id}
              className={`colour-chip${rank >= 0 ? ' ranked' : ''}`}
              style={{ borderColor: `var(--player-${i})` }}
              title={rank >= 0 ? `Your ${ordinal(rank + 1)} choice. Tap to drop it.` : `Rank ${c.name}`}
              onClick={() => toggle(c.id)}
              data-testid={`colour-rank-${c.id}`}
            >
              {rank >= 0 && <span className="colour-chip-rank">{ordinal(rank + 1)}</span>}
              <RobotPortrait colour={i} />
              <span className="colour-chip-name">{c.name}</span>
              <span className="colour-chip-bot">{c.bot}</span>
              <span className="colour-chip-holder" data-testid={`colour-holder-${c.id}`}>
                {holder ? `→ ${holder.name}` : ' '}
              </span>
            </button>
          );
        })}
      </div>
      {ranks.length > 0 && (
        <button className="quiet" onClick={clear} data-testid="colour-rank-clear">
          Clear my picks
        </button>
      )}
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}
