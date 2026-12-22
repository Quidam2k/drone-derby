// #/tv/<code> is the shared big-screen view, with no sign-in.
// The invite code is the key to the game's public state and replays.
// Plays each new turn once in order, skipping the backlog on first load.
// The camera never follows a seat.

import { type CSSProperties, useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { EventLog, GameState } from '../../engine';
import { countCheckpoints } from '../../engine';
import { couchInviteUrl } from '../../services/route';
import { setFocusPlayer } from '../../services/viewSettings';
import { BoardView } from '../board/BoardView';
import { BoardThumb } from '../board/BoardThumb';
import { PlayerStrip, type SeatStatus } from '../board/PlayerStrip';
import { ClassicBoardLegend } from '../help/ClassicBoardLegend';
import { initialVisual } from '../replay/visualState';
import { applyPendingFacings } from './pendingFacing';
import { ReplayPlayer } from '../replay/ReplayPlayer';
import { SoundButton } from '../replay/SoundButton';
import { GameOverScreen } from '../programming/GameOverScreen';
import { TvPlayAgain } from '../online/PlayAgain';
import { CenterNote } from '../online/common';
import { timerLabel, TurnTimer } from '../online/TurnTimer';
import { HexTvScreen } from '../../hex/components/online/HexTvScreen';
import { QrCode } from './QrCode';
import { tvStartTurn } from '../../online/resultHold';
import { ROBOT_COLOURS } from '../../online/robotColours';
import { RobotPortrait } from '../RobotPortrait';

/**
 * `embedded`: the seatless host's screen (HostTvView) shows this TV inside its
 * own page and carries its own Play again, so the TV's is left out there.
 */
export function TvScreen({ code, embedded = false }: { code: string; embedded?: boolean }) {
  const g = useQuery(api.games.tvGame, { inviteCode: code });
  const [played, setPlayed] = useState<number | null>(null);

  useEffect(() => setFocusPlayer(null));

  // TV sizing (#7127): rem and the board's tile cap scale to the screen.
  useEffect(() => {
    document.documentElement.classList.add('tv-mode');
    return () => document.documentElement.classList.remove('tv-mode');
  }, []);

  useEffect(() => {
    if (played === null && g && g.status !== 'lobby') {
      setPlayed(tvStartTurn(g.currentTurn, g.tvPlayedThrough));
    }
  }, [g, played]);

  // Tell the phones how far this TV has replayed (#8396): a controller phone
  // keeps the winner hidden until the final turn has played out here.
  const reportPlayed = useMutation(api.games.tvPlayed);
  useEffect(() => {
    if (played !== null) void reportPlayed({ inviteCode: code, turn: played });
  }, [played, code, reportPlayed]);

  // Until the cursor is set, a TV reloaded mid-replay would flash the turn's result.
  if (g === undefined || (g && g.status !== 'lobby' && played === null)) {
    return <CenterNote>Connecting to the game…</CenterNote>;
  }
  if (g === null) {
    return (
      <div className="screen center-screen">
        <h1>No game for code {code}</h1>
        <a className="primary-link" href="#/">
          ‹ Back to the lobby
        </a>
      </div>
    );
  }

  // Hedgerow Hustle has its own TV screens (hex board, racers); everything
  // below reads classic boards and robots.
  if (g.gameKind === 'hex') {
    return <HexTvScreen g={g} code={code} played={played} onPlayed={setPlayed} embedded={embedded} />;
  }

  if (g.status === 'lobby') {
    const openSeats = Array.from({ length: Math.max(0, g.seats - g.players.length) }, (_, i) =>
      g.players.length + i,
    );

    return (
      <div className="screen tv-screen tv-lobby derby-lobby">
        <header className="derby-title">
          <h1 className="title brand">Drone Derby</h1>
          <p className="subtitle">Program your robot. Survive the factory. Beat your friends.</p>
        </header>

        <div className="derby-stage">
          <section className="derby-panel derby-join">
            <h2>Scan to join</h2>
            <QrCode text={couchInviteUrl(g.inviteCode)} size={280} />
            <p>or enter code</p>
            <strong className="tv-code" data-testid="tv-invite-code">
              {g.inviteCode}
            </strong>
          </section>

          <div className="setup-players derby-grid">
            {g.players.map((p) => (
              <div
                key={p.seat}
                className="setup-row derby-seat"
                style={{ '--seat': `var(--player-${p.colour})` } as CSSProperties}
              >
                <RobotPortrait colour={p.colour} />
                <span className="lobby-player-name">
                  {p.name}
                  {p.isHost ? ' ⭐' : ''}
                </span>
                <span className="derby-seat-bot">{ROBOT_COLOURS[p.colour]?.bot}</span>
              </div>
            ))}
            {openSeats.map((seat) => (
              <div key={seat} className="setup-row open-seat derby-seat">
                <span className="lobby-player-name">open seat</span>
              </div>
            ))}
          </div>

          <section className="derby-panel derby-board">
            <h2>{g.boardName}</h2>
            {g.board && <BoardThumb board={g.board} tilePx={28} maxPx={520} />}
            <p>{g.turnTimerMs ? `Turn timer: ${timerLabel(g.turnTimerMs)}` : 'Untimed turns'}</p>
          </section>
        </div>

        <footer className="derby-foot">
          <span>The host starts the game from their phone.</span>
          <SoundButton />
        </footer>
      </div>
    );
  }

  if (played !== null && played < g.currentTurn - 1) {
    return <TvTurn code={code} turn={played + 1} onDone={() => setPlayed(played + 1)} />;
  }

  if (g.status === 'finished') {
    return (
      <GameOverScreen winner={g.winner} finalState={g.state as GameState | null}>
        {!embedded && <TvPlayAgain inviteCode={code} nextInviteCode={g.nextInviteCode} />}
      </GameOverScreen>
    );
  }

  const state = g.state as GameState;
  // A respawned robot turns as soon as its player taps a facing (#8409).
  const visual = applyPendingFacings(initialVisual(state), g.players);
  const seatStatus: SeatStatus = (seat) => {
    const p = g.players.find((q) => q.seat === seat);
    if (!p || state.robots[seat]?.eliminated) return null;
    return p.submitted ? { text: '✓ ready', ready: true } : { text: '⏳ thinking', ready: false };
  };

  return (
    <div className="screen tv-screen tv-active">
      <header className="programming-header tv-header">
        <h2>Turn {g.currentTurn}</h2>
        <TurnTimer deadline={g.turnDeadline} className="tv-timer" />
        <SoundButton />
        <span className="tv-code-small">
          Join: <strong>{g.inviteCode}</strong>
        </span>
      </header>

      {/* #8388: the board takes the screen; the done/waiting badge rides on the
          player cards and the key fills the spare column. */}
      <div className="game-layout">
        <BoardView board={state.board} visual={visual} />
        <PlayerStrip
          visual={visual}
          checkpointTarget={countCheckpoints(state.board)}
          status={seatStatus}
        />
        <div className="tv-legend">
          <ClassicBoardLegend board={state.board} open />
        </div>
      </div>
      <p className="waiting-note">
        {g.waitingOn.length > 0 ? `Waiting on ${g.waitingOn.join(', ')}` : 'Executing the turn…'}
      </p>
    </div>
  );
}

function TvTurn({ code, turn, onDone }: { code: string; turn: number; onDone: () => void }) {
  const data = useQuery(api.games.tvTurn, { inviteCode: code, turn });

  useEffect(() => {
    if (data === null) onDone();
  }, [data, onDone]);

  if (data === undefined || data === null) return <CenterNote>Loading turn {turn}…</CenterNote>;

  return (
    <ReplayPlayer
      key={turn}
      prevState={data.prevState as GameState}
      events={data.events as EventLog}
      taunts={data.taunts}
      onDone={onDone}
      autoContinue
    />
  );
}
