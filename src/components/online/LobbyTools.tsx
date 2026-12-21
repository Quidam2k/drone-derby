// Game-lobby tools for the rematch (#8397): the host changes the board, a
// player leaves, the host clears a seat someone left behind. Shared by the
// Drone Derby and Hedgerow Hustle lobbies.

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { clientStamp } from '../../services/telemetry';
import { navigate } from '../../services/route';
import type { GameKind } from '../../online/gameKinds';
import { ReasonButton } from '../ReasonButton';
import { useBoardChoice } from './BoardChoice';
import { errorMessage } from './common';
import './lobbyTools.css';

interface LobbyGame {
  gameId: Id<'games'>;
  gameKind: GameKind;
  isHost: boolean;
  myName: string | null;
}

/** Host only: "Change board" opens the same picker as New online game. */
export function ChangeBoard({ g }: { g: LobbyGame }) {
  const [open, setOpen] = useState(false);
  if (!g.isHost) return null;
  return open ? (
    <ChangeBoardPanel g={g} onDone={() => setOpen(false)} />
  ) : (
    <button className="quiet" onClick={() => setOpen(true)} data-testid="change-board">
      🗺️ Change board
    </button>
  );
}

function ChangeBoardPanel({ g, onDone }: { g: LobbyGame; onDone: () => void }) {
  const choice = useBoardChoice(g.gameKind);
  const setGameBoard = useMutation(api.games.setGameBoard);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const use = () => {
    setBusy(true);
    setError(null);
    setGameBoard({ gameId: g.gameId, ...choice.args, client: clientStamp() })
      .then(onDone)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="lobby-card change-board-panel" data-testid="change-board-panel">
      <h3>Change board</h3>
      <div className="lobby-create-board">{choice.picker}</div>
      <div className="change-board-go">
        <button className="quiet" onClick={onDone}>
          Cancel
        </button>
        <ReasonButton
          className="primary"
          disabledReason={busy ? 'Changing the board…' : choice.reason}
          onClick={use}
          data-testid="change-board-use"
        >
          Use this board
        </ReasonButton>
      </div>
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}

/**
 * The small button at the end of a lobby seat row: "Leave" on your own seat,
 * ✕ on anyone else's for the host. Nothing for everyone else.
 */
export function SeatAction({ g, seat, name }: { g: LobbyGame; seat: number; name: string }) {
  const leaveLobby = useMutation(api.games.leaveLobby);
  const mine = name === g.myName;
  if (!mine && !g.isHost) return null;
  const act = () => {
    const ask = mine ? 'Leave this game?' : `Take ${name} out of this game?`;
    if (!window.confirm(ask)) return;
    leaveLobby({ gameId: g.gameId, ...(mine ? {} : { seat }), client: clientStamp() })
      // A player who left has nothing more here; the host still runs the game.
      .then(() => {
        if (mine && !g.isHost) navigate('#/');
      })
      .catch((e: unknown) => window.alert(errorMessage(e)));
  };
  return (
    <button
      className="quiet seat-action"
      onClick={act}
      title={mine ? 'Leave this game' : `Take ${name} out of this game`}
      data-testid={`seat-action-${seat}`}
    >
      {mine ? 'Leave' : '✕'}
    </button>
  );
}

/**
 * #8400: someone joined after the start, so turn 1 was dealt again. Said
 * plainly on every phone while turn 1 is still being programmed.
 */
export function LateJoinNotice({ names, currentTurn }: { names: string[]; currentTurn: number }) {
  if (currentTurn !== 1 || names.length === 0) return null;
  const who = names.join(' and ');
  return (
    <p className="late-join-notice" data-testid="late-join-notice">
      {who} joined late, so everyone got new cards for turn 1. Pick your cards again.
    </p>
  );
}

/**
 * #8401: this device is no longer in the game because its seat moved to
 * another device. Says where it went and offers to take it back; `fallback`
 * is shown when that is not what happened.
 */
export function SeatMoved({ gameId, fallback }: { gameId: Id<'games'>; fallback: ReactNode }) {
  const moved = useQuery(api.games.seatMoved, { gameId });
  const rejoinGame = useMutation(api.games.rejoinGame);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (moved === undefined) return null;
  if (moved === null) return <>{fallback}</>;
  const takeBack = () => {
    setBusy(true);
    setError(null);
    rejoinGame({ inviteCode: moved.inviteCode, seat: moved.seat, client: clientStamp() })
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="screen center-screen" data-testid="seat-moved">
      <h1>{moved.name} is playing on another device</h1>
      <p className="setup-hint">Your seat moved there. If that was you, carry on over there.</p>
      <ReasonButton
        className="primary"
        disabledReason={busy ? 'Taking it back…' : null}
        onClick={takeBack}
        data-testid="seat-take-back"
      >
        Take it back to this device
      </ReasonButton>
      {error && <p className="error-note">{error}</p>}
      <a className="primary-link" href="#/">
        ‹ Back to the lobby
      </a>
    </div>
  );
}

/**
 * Hard mode (#8402): the host ticks it before the start; everyone else sees
 * which way it is set. The programming screens then show no ghosts.
 */
export function HardModeToggle({ g }: { g: LobbyGame & { hardMode: boolean } }) {
  const setHardMode = useMutation(api.games.setHardMode);
  const [error, setError] = useState<string | null>(null);
  if (!g.isHost) {
    return g.hardMode ? (
      <p className="setup-hint" data-testid="hard-mode-note">
        🎯 Hard mode: no ghost preview this game.
      </p>
    ) : null;
  }
  return (
    <>
      <label
        className="host-no-seat"
        title="Old-school play: nobody sees the numbered ghosts showing where their program ends up."
      >
        <input
          type="checkbox"
          checked={g.hardMode}
          onChange={(e) => {
            setError(null);
            setHardMode({ gameId: g.gameId, hardMode: e.target.checked, client: clientStamp() }).catch(
              (err: unknown) => setError(errorMessage(err)),
            );
          }}
          data-testid="hard-mode"
        />
        🎯 Hard mode: no ghost preview
      </label>
      {error && <p className="error-note">{error}</p>}
    </>
  );
}
