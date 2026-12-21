// #/join/<code> — where an invite link lands. Shows who's already in,
// asks for a name, joins, and forwards to the game screen.

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { clientStamp } from '../../services/telemetry';
import { api } from '../../../convex/_generated/api';
import { markCouchGame } from '../../services/couchGames';
import { navigate } from '../../services/route';
import { CenterNote, errorMessage, SignInGate, useSavedName } from './common';
import { defaultPlayerName } from '../../online/playerNames';
import { ReasonButton } from '../ReasonButton';
import './lobbyTools.css';
import { allSavedRanks } from '../../online/savedRanks';

/** `couch`: arrived through the TV's QR, so this phone is a controller for this game. */
export function JoinScreen({ code, couch = false }: { code: string; couch?: boolean }) {
  return (
    <SignInGate>
      <JoinInner code={code} couch={couch} />
    </SignInGate>
  );
}

function JoinInner({ code, couch }: { code: string; couch: boolean }) {
  const info = useQuery(api.games.gameByInvite, { inviteCode: code });
  const joinGame = useMutation(api.games.joinGame);
  const rejoinGame = useMutation(api.games.rejoinGame);
  const [name, setName] = useSavedName();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Already a member (e.g. clicked the link twice): straight to the game.
  useEffect(() => {
    if (info?.alreadyJoined) {
      if (couch) markCouchGame(info.gameId);
      navigate(`#/game/${info.gameId}`);
    }
  }, [info?.alreadyJoined, info?.gameId, couch]);

  if (info === undefined) return <CenterNote>Looking up the game…</CenterNote>;
  if (info === null) {
    return (
      <div className="screen center-screen">
        <h1>No game found</h1>
        <p className="setup-hint">The invite code “{code}” doesn't match any game.</p>
        <a className="primary-link" href="#/">
          ‹ Back to the lobby
        </a>
      </div>
    );
  }
  if (info.alreadyJoined) return <CenterNote>Rejoining…</CenterNote>;

  const blocked = info.joinRefusal;

  const join = () => {
    setBusy(true);
    setError(null);
    joinGame({ inviteCode: code, name, ranks: allSavedRanks(), client: clientStamp() })
      .then(({ gameId }) => {
        if (couch) markCouchGame(gameId);
        navigate(`#/game/${gameId}`);
      })
      .catch((e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      });
  };

  // #8401: a player whose phone dropped takes their seat back on this device.
  const rejoin = (seat: number) => {
    setBusy(true);
    setError(null);
    rejoinGame({ inviteCode: code, seat, client: clientStamp() })
      .then(({ gameId }) => {
        if (couch) markCouchGame(gameId);
        navigate(`#/game/${gameId}`);
      })
      .catch((e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      });
  };
  const rejoinBox = info.status === 'active' && (
    <div className="rejoin-box" data-testid="rejoin-box">
      <p className="setup-hint">Dropped out? Tap your name to take your seat back on this device.</p>
      <div className="rejoin-names">
        {info.playerNames.map((n, i) => (
          <ReasonButton
            key={info.playerSeats[i]}
            disabledReason={busy ? 'Taking the seat…' : null}
            onClick={() => rejoin(info.playerSeats[i])}
            data-testid={`rejoin-seat-${info.playerSeats[i]}`}
          >
            {n}
          </ReasonButton>
        ))}
      </div>
    </div>
  );

  return (
    <div className="screen center-screen join-screen">
      <h1 className="title">{info.gameKind === 'hex' ? 'Join the hustle' : 'Join the derby'}</h1>
      <p className="subtitle">
        {info.boardName} · {info.playerNames.join(', ')} {info.playerNames.length === 1 ? 'is' : 'are'} in
      </p>
      {blocked ? (
        <>
          <p className="setup-hint">{blocked}</p>
          {rejoinBox}
          {error && <p className="error-note">{error}</p>}
          <a className="primary-link" href="#/">
            ‹ Back to the lobby
          </a>
        </>
      ) : (
        <>
          <input
            value={name}
            placeholder={`Your name (blank = ${defaultPlayerName(info.playerNames.length)})`}
            maxLength={16}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) join();
            }}
            data-testid="join-name"
          />
          <ReasonButton
            className="primary big"
            disabledReason={busy ? 'Joining…' : null}
            onClick={join}
            data-testid="join-game"
          >
            Join game
          </ReasonButton>
          {error && <p className="error-note">{error}</p>}
          {info.status === 'active' && (
            <p className="setup-hint" data-testid="late-join-note">
              This game has started, but its first turn hasn’t played yet, so you can still join.
              Everyone gets new cards for turn 1.
            </p>
          )}
          {rejoinBox}
          {info.gameKind === 'hex' ? (
            <p className="setup-hint">Hedgerow Hustle — you pick your racer after joining.</p>
          ) : (
            <a className="quiet-link" href="#/rules" data-testid="rules-link">
              First time? Read <em>Your first game</em> — 2 minutes
            </a>
          )}
        </>
      )}
    </div>
  );
}
