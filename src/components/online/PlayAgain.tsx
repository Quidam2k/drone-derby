// "Play again" at game over (#8397). Anyone can press it — a phone, the
// seatless host, the TV — and everyone still on the finished game follows the
// rematch lobby once it exists: same host, same players, same board, which the
// host can change in that lobby.

import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { clientStamp } from '../../services/telemetry';
import { navigate } from '../../services/route';
import { isCouchGame, markCouchGame } from '../../services/couchGames';
import { ReasonButton } from '../ReasonButton';
import { errorMessage } from './common';
import './playAgain.css';

/** How long the game-over screen stays up once someone else opened the rematch. */
export const REMATCH_FOLLOW_MS = 4000;

/**
 * Presses Play again, and follows a rematch someone else opened after
 * REMATCH_FOLLOW_MS. `go` gets the new game's id and invite code: a phone
 * opens #/game/<id>, the TV #/tv/<code>.
 */
export function usePlayAgain(
  inviteCode: string,
  next: { gameId: string; inviteCode: string } | null,
  go: (next: { gameId: string; inviteCode: string }) => void,
) {
  const playAgain = useMutation(api.games.playAgain);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextKey = next ? `${next.gameId}|${next.inviteCode}` : null;

  useEffect(() => {
    if (!next) return;
    const t = setTimeout(() => go(next), REMATCH_FOLLOW_MS);
    return () => clearTimeout(t);
    // go is a fresh closure each render; the rematch identity is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey]);

  const start = () => {
    if (next) return go(next);
    setBusy(true);
    setError(null);
    playAgain({ inviteCode, client: clientStamp() })
      .then((created) => go({ gameId: created.gameId, inviteCode: created.inviteCode }))
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };
  return { start, busy, error, following: next !== null };
}

/**
 * The TV's Play again (both games): opens the rematch lobby on the big screen
 * (#/tv/<new code>), and follows one a phone opened. The seatless host's
 * embedded TV leaves this out; that screen has its own PlayAgainButton.
 */
export function TvPlayAgain({
  inviteCode,
  nextInviteCode,
}: {
  inviteCode: string;
  nextInviteCode: string | null;
}) {
  // The TV only needs the invite code; the game id is unused on this path.
  const { start, busy, error, following } = usePlayAgain(
    inviteCode,
    nextInviteCode ? { gameId: '', inviteCode: nextInviteCode } : null,
    (n) => navigate(`#/tv/${n.inviteCode}`),
  );
  return (
    <div className="play-again" data-testid="tv-play-again-box">
      <ReasonButton
        className="primary big"
        disabledReason={busy ? 'Opening the rematch lobby…' : null}
        onClick={start}
        data-testid="tv-play-again"
      >
        {following ? 'Go to the rematch' : 'Play again'}
      </ReasonButton>
      <p className="setup-hint">
        {following
          ? 'Rematch lobby is open. Taking the TV there…'
          : 'Same players, same board. Everyone’s phone follows to the new lobby.'}
      </p>
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}

/** The game-over Play again button for the player screens (both games). */
export function PlayAgainButton({
  gameId,
  inviteCode,
  nextGameId,
}: {
  gameId: string;
  inviteCode: string;
  nextGameId: string | null;
}) {
  // The phone only needs the id; the invite code is unused on this path.
  const { start, busy, error, following } = usePlayAgain(
    inviteCode,
    nextGameId ? { gameId: nextGameId, inviteCode: '' } : null,
    (n) => {
      // A phone that was a controller for the TV stays one in the rematch.
      if (isCouchGame(gameId)) markCouchGame(n.gameId);
      navigate(`#/game/${n.gameId}`);
    },
  );
  return (
    <div className="play-again" data-testid="play-again-box">
      <ReasonButton
        className="primary big"
        disabledReason={busy ? 'Opening the rematch lobby…' : null}
        onClick={start}
        data-testid="play-again"
      >
        {following ? 'Join the rematch' : 'Play again'}
      </ReasonButton>
      <p className="setup-hint" data-testid="play-again-note">
        {following
          ? 'Rematch lobby is open. Taking you there…'
          : 'Everyone goes to a new lobby together, same board. The host can change it there.'}
      </p>
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}
