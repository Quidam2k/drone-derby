// #/game/<id> — one online game. Drives the async loop:
//   lobby → (host starts) → per-turn: replay unseen turns oldest-first,
//   then program, then wait for the others; server executes and the next
//   replay appears reactively. ProgrammingView and ReplayPlayer are the
//   same components hot-seat uses — here they run on server state.

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { clientStamp } from '../../services/telemetry';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import type { Direction, EventLog, GameState, Program } from '../../engine';
import { countCheckpoints } from '../../engine';
import { TV_SHORT_ADDRESS, tvUrl } from '../../services/route';
import { InviteBox } from './InviteBox';
import { setFocusPlayer, setView, useControllerMode } from '../../services/viewSettings';
import { markCouchGame, unmarkCouchGame, useCouchGame } from '../../services/couchGames';
import { BoardView } from '../board/BoardView';
import { BoardThumb } from '../board/BoardThumb';
import { PlayerStrip } from '../board/PlayerStrip';
import { initialVisual } from '../replay/visualState';
import { ProgrammingView } from '../programming/ProgrammingView';
import { GameOverScreen } from '../programming/GameOverScreen';
import { ReplayPlayer } from '../replay/ReplayPlayer';
import { ResultHold, useResultHold } from './ResultHold';
import { CenterNote, errorMessage, SignInGate, useSavedName } from './common';
import { TvScreen } from '../tv/TvScreen';
import { HistoryBrowser } from './HistoryBrowser';
import { NotificationsButton } from './NotificationsButton';
import { TimerPicker, timerLabel, TurnTimer } from './TurnTimer';
import { HexOnlineGame } from '../../hex/components/online/HexOnlineGame';
import { ReasonButton } from '../ReasonButton';
import { PlayAgainButton } from './PlayAgain';
import { ChangeBoard, HardModeToggle, LateJoinNotice, SeatAction, SeatMoved } from './LobbyTools';
import { programmingKey } from '../../online/seats';
import { allSavedRanks } from '../../online/savedRanks';
import { ColourRanker } from './ColourRanker';
import { ROBOT_COLOURS } from '../../online/robotColours';

export function OnlineGameScreen({ gameId }: { gameId: string }) {
  return (
    <SignInGate>
      <GameInner gameId={gameId as Id<'games'>} />
    </SignInGate>
  );
}

export type GameView = NonNullable<ReturnType<typeof useQuery<typeof api.games.game>>>;

function GameInner({ gameId }: { gameId: Id<'games'> }) {
  const g = useQuery(api.games.game, { gameId });
  // A host without a seat (#8387) runs the game: once it starts, this screen
  // is the TV. Nothing below here ever sees a game with no seat of mine.
  if (g?.hostOnly && g.status !== 'lobby') return <HostTvView g={g} />;
  // Hedgerow Hustle has its own screens (hex board, racers); everything below
  // this line is classic Drone Derby and reads classic state.
  if (g?.gameKind === 'hex') return <HexOnlineGame g={g} />;
  return <ClassicGame g={g} gameId={gameId} />;
}

function ClassicGame({ g, gameId }: { g: GameView | null | undefined; gameId: Id<'games'> }) {
  const submitProgram = useMutation(api.games.submitProgram);
  const pickRespawnFacing = useMutation(api.games.pickRespawnFacing);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // On for every game (the old global toggle), or for this game only (joined
  // through the TV's QR, or ticked here since #7127).
  const globalController = useControllerMode();
  const couchGame = useCouchGame(gameId);
  const controller = globalController || couchGame;
  const markTurnSeen = useMutation(api.games.markTurnSeen);

  // Online always has a local player, so the 3D camera's My-robot lock works
  // on every screen here — replays and the waiting view included. Deliberately
  // re-asserted on every render rather than on a dependency: ProgrammingView
  // clears the seat as it unmounts (for hot-seat's sake) and this has to put
  // it straight back, which only happens if the effect runs every commit.
  const mySeat = g && g.status !== 'lobby' ? g.mySeat : null;
  useEffect(() => {
    if (mySeat === null || !g) return;
    setFocusPlayer((g.state as GameState | null)?.robots[mySeat]?.player ?? null);
  });

  // TV play: keep every turn's result (the winner too) off the phone until the
  // TV has replayed that turn (#8396, #8414).
  const resultHold = useResultHold({
    controller,
    status: g?.status ?? 'lobby',
    currentTurn: g?.currentTurn ?? 0,
    tvPlayedThrough: g?.tvPlayedThrough ?? null,
    turnDeadline: g?.turnDeadline ?? null,
    turnTimerMs: g?.turnTimerMs ?? null,
    seenThrough: g?.myLastSeenTurn ?? 0,
  });

  // Controller mode: the TV plays the turn, so this phone marks it watched
  // instead of replaying it (HistoryBrowser still has every turn) — once the
  // hold lets go, so the lobby doesn't show the result early either (#8414).
  const unseenThrough =
    g && g.status !== 'lobby' && g.myLastSeenTurn !== null && g.myLastSeenTurn < g.currentTurn - 1
      ? g.currentTurn - 1
      : null;
  useEffect(() => {
    if (controller && g && unseenThrough !== null && !resultHold.holding) {
      void markTurnSeen({ gameId: g.gameId, turn: unseenThrough });
    }
  }, [controller, g?.gameId, unseenThrough, resultHold.holding]);

  if (g === undefined) return <CenterNote>Loading game…</CenterNote>;
  if (g === null) {
    return (
      <SeatMoved
        gameId={gameId}
        fallback={
          <div className="screen center-screen">
            <h1>Game not found</h1>
            <p className="setup-hint">It may not exist, or you're not one of its players.</p>
            <a className="primary-link" href="#/">
              ‹ Back to the lobby
            </a>
          </div>
        }
      />
    );
  }

  if (g.status === 'lobby') return <GameLobby g={g} />;
  // GameInner sends a seatless host to the TV view; this only narrows the type.
  if (g.mySeat === null || g.myLastSeenTurn === null) return null;

  // The hold comes first, so "Watch past turns" can't show a turn early (#8414).
  if (resultHold.holding) {
    return (
      <ResultHold
        onRelease={resultHold.release}
        finished={g.status === 'finished'}
        turn={resultHold.turn}
        msLeft={resultHold.msLeft}
      />
    );
  }

  // History is deliberately checked before the unseen-turn catch-up: it never
  // touches markTurnSeen, and closing it drops straight back into that logic.
  const executedThrough = g.currentTurn - 1;
  if (historyOpen && executedThrough >= 1) {
    return (
      <HistoryBrowser
        gameId={g.gameId}
        lastTurn={executedThrough}
        onClose={() => setHistoryOpen(false)}
      />
    );
  }

  // Catch up on turns this player hasn't watched yet, oldest first.
  if (g.myLastSeenTurn < executedThrough && !controller) {
    return <TurnReplay gameId={g.gameId} turn={g.myLastSeenTurn + 1} />;
  }

  if (g.status === 'finished') {
    return (
      <GameOverScreen winner={g.winner} finalState={g.state as GameState}>
        <PlayAgainButton gameId={g.gameId} inviteCode={g.inviteCode} nextGameId={g.nextGameId} />
        {executedThrough >= 1 && (
          <button className="quiet" onClick={() => setHistoryOpen(true)} data-testid="open-history">
            Watch past turns
          </button>
        )}
      </GameOverScreen>
    );
  }

  const state = g.state as GameState; // sanitized: my hand only, deck emptied
  const myRobot = state.robots[g.mySeat];

  if (myRobot.eliminated || g.mySubmitted) {
    return (
      <WaitingView
        g={g}
        state={state}
        spectating={myRobot.eliminated}
        onHistory={executedThrough >= 1 ? () => setHistoryOpen(true) : undefined}
      />
    );
  }

  const submit = (
    program: Program,
    taunt?: string,
    respawnFacing?: Direction,
    powerDown?: boolean,
  ) => {
    setError(null);
    // expectedTurn: if the server has already moved on (OCC retry after someone
    // else's submission executed the turn), the result comes back stale and we
    // drop it silently — the reactive query is already rendering the new turn.
    submitProgram({
      gameId: g.gameId,
      program,
      taunt,
      respawnFacing,
      powerDown,
      expectedTurn: g.currentTurn,
      client: clientStamp(),
    }).catch((e: unknown) => setError(errorMessage(e)));
  };

  return (
    <>
      {error && <p className="error-note floating">{error}</p>}
      <LateJoinNotice names={g.lateJoiners} currentTurn={g.currentTurn} />
      <ProgrammingView
        key={programmingKey(g.currentTurn, g.players.length)}
        game={state}
        seat={g.mySeat}
        onSubmit={submit}
        turnDeadline={g.turnDeadline}
        compactBoard={controller}
        noGhosts={g.hardMode}
        onFacingPick={(facing) => {
          // Display-only for the TV (#8409): never blocks or fails the submit.
          pickRespawnFacing({ gameId: g.gameId, facing, expectedTurn: g.currentTurn }).catch(() => {});
        }}
      />
    </>
  );
}

function GameLobby({ g }: { g: GameView }) {
  const startGame = useMutation(api.games.startGame);
  const setTurnTimer = useMutation(api.games.setTurnTimer);
  const [error, setError] = useState<string | null>(null);
  // Seats come from the board's spawn docks (2–6), not a hardcoded count.
  const openSeats = Array.from({ length: Math.max(0, g.seats - g.players.length) }, (_, i) =>
    g.players.length + i,
  );

  return (
    <div className="screen center-screen game-lobby">
      <h1 className="title">Game lobby</h1>
      <p className="subtitle">{g.boardName} · first to all checkpoints wins</p>
      {g.board && <BoardThumb board={g.board} tilePx={14} maxPx={240} />}
      <ChangeBoard g={g} />

      <div className="setup-players">
        {g.players.map((p) => (
          <div key={p.seat} className="setup-row" data-testid={`lobby-seat-${p.seat}`}>
            {/* The robot they would get if the game started now (#8411). */}
            <span className="player-swatch" style={{ background: `var(--player-${p.colour})` }} />
            <span className="lobby-player-name">
              {p.name}
              {p.isHost ? ' ⭐' : ''}
              {p.name === g.myName ? ' (you)' : ''}
            </span>
            <SeatAction g={g} seat={p.seat} name={p.name} />
            <span className="lobby-racer" data-testid={`lobby-colour-${p.seat}`}>
              {ROBOT_COLOURS[p.colour]?.name}
            </span>
          </div>
        ))}
        {openSeats.map((seat) => (
          <div key={seat} className="setup-row open-seat">
            <span className="player-swatch" style={{ background: 'var(--panel-2)' }} />
            <span className="lobby-player-name">open seat</span>
          </div>
        ))}
      </div>

      {g.mySeat !== null && <ColourRanker g={g} />}

      <InviteBox code={g.inviteCode} />
      <a
        className="quiet-link"
        href={tvUrl(g.inviteCode)}
        target="_blank"
        rel="noopener"
        title="Open this on the TV's browser (or type the code into Watch on a TV) — it shows the board and plays every turn"
        data-testid="show-on-tv"
        onClick={() => markCouchGame(g.gameId)}
      >
        📺 Show on TV
      </a>
      <p className="setup-hint" data-testid="tv-short-address">
        On the TV, open {TV_SHORT_ADDRESS} and type {g.inviteCode}
      </p>

      {g.isHost ? (
        <TimerPicker
          value={g.turnTimerMs}
          onChange={(ms) => {
            setError(null);
            setTurnTimer({
              gameId: g.gameId,
              ...(ms ? { turnTimerMs: ms } : {}),
              client: clientStamp(),
            }).catch((e: unknown) => setError(errorMessage(e)));
          }}
        />
      ) : (
        <p className="setup-hint" data-testid="timer-note">
          {g.turnTimerMs
            ? `Turn timer: ${timerLabel(g.turnTimerMs)} per turn`
            : 'Untimed turns'}
        </p>
      )}
      <HardModeToggle g={g} />
      {g.hostOnly ? <SeatlessHostBox g={g} /> : <ControllerToggle gameId={g.gameId} />}

      {g.isHost ? (
        <ReasonButton
          className="primary big"
          disabledReason={
            g.players.length < 2 ? 'Needs a second player. Send them the join link above.' : null
          }
          data-testid="start-online-game"
          onClick={() => {
            setError(null);
            startGame({ gameId: g.gameId, client: clientStamp() }).catch((e: unknown) =>
              setError(errorMessage(e)),
            );
          }}
        >
          {g.players.length < 2 ? 'Waiting for players…' : 'Start game'}
        </ReasonButton>
      ) : (
        <p className="setup-hint">Waiting for {hostLabel(g)} to start…</p>
      )}
      {error && <p className="error-note">{error}</p>}
      <NotificationsButton />
      <a className="quiet-link" href="#/">
        ‹ Back to the lobby
      </a>
    </div>
  );
}

/** Who the lobby is waiting on: the seated host's name, or "the host" (#8387). */
export function hostLabel(g: GameView): string {
  return g.players.find((p) => p.isHost)?.name ?? 'the host';
}

/**
 * A seatless host's lobby (#8387): says what that means, and lets them change
 * their mind while a seat is open (joinGame admits the creator like anyone).
 */
export function SeatlessHostBox({ g }: { g: GameView }) {
  const joinGame = useMutation(api.games.joinGame);
  const [name] = useSavedName();
  const [error, setError] = useState<string | null>(null);
  const full = g.players.length >= g.seats;
  return (
    <div className="seatless-host" data-testid="seatless-host-note">
      <p className="setup-hint">
        You’re running this game without a seat: every seat goes to the players who join. Once it
        starts, this screen shows the board like the TV does.
      </p>
      <ReasonButton
        className="quiet"
        disabledReason={full ? 'Every seat is taken.' : null}
        data-testid="take-seat"
        onClick={() => {
          setError(null);
          joinGame({ inviteCode: g.inviteCode, name, ranks: allSavedRanks(), client: clientStamp() }).catch((e: unknown) =>
            setError(errorMessage(e)),
          );
        }}
      >
        🪑 Take a seat myself
      </ReasonButton>
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}

/** A started game seen by its seatless host (#8387): the TV view, plus a way out. */
function HostTvView({ g }: { g: GameView }) {
  return (
    <>
      <TvScreen code={g.inviteCode} embedded />
      {/* The host runs this screen, so the rematch button lives here (#8397). */}
      {g.status === 'finished' && (
        <div className="host-tv-rematch">
          <PlayAgainButton gameId={g.gameId} inviteCode={g.inviteCode} nextGameId={g.nextGameId} />
        </div>
      )}
      <a className="quiet-link host-tv-exit" href="#/" data-testid="host-tv-exit">
        ‹ Lobby
      </a>
    </>
  );
}

function TurnReplay({ gameId, turn }: { gameId: Id<'games'>; turn: number }) {
  const data = useQuery(api.games.turn, { gameId, turn });
  const markTurnSeen = useMutation(api.games.markTurnSeen);
  const done = () => void markTurnSeen({ gameId, turn });

  if (data === undefined) return <CenterNote>Loading turn {turn} replay…</CenterNote>;
  if (data === null) {
    // Shouldn't happen (executed turns always have a row) — don't strand the player.
    return (
      <div className="screen center-screen">
        <p className="setup-hint">Turn {turn} replay is unavailable.</p>
        <button className="primary" onClick={done}>
          Skip ahead
        </button>
      </div>
    );
  }
  return (
    <ReplayPlayer
      key={turn}
      prevState={data.prevState as GameState}
      events={data.events as EventLog}
      taunts={data.taunts}
      onDone={done}
    />
  );
}

export function NudgeButton({ g }: { g: GameView }) {
  const nudge = useMutation(api.games.nudge);
  const [note, setNote] = useState<string | null>(null);
  // Nothing else re-renders this component when the cooldown lapses, so tick
  // it ourselves the moment it expires (the query only changes on a new nudge).
  const [now, setNow] = useState(() => Date.now());
  const coolingDown = now < g.nudgeAvailableAt;

  useEffect(() => {
    const remaining = g.nudgeAvailableAt - Date.now();
    if (remaining <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), remaining);
    return () => clearTimeout(t);
  }, [g.nudgeAvailableAt]);

  return (
    <span className="nudge-box">
      <ReasonButton
        className="quiet"
        disabledReason={
          coolingDown
            ? `One nudge per 12h — next at ${new Date(g.nudgeAvailableAt).toLocaleString()}`
            : null
        }
        title="Send a push notification to the players you are waiting on"
        data-testid="nudge-button"
        onClick={() => {
          setNote(null);
          nudge({ gameId: g.gameId, client: clientStamp() })
            .then(() =>
              setNote(g.waitingOn.length ? `Nudge sent to ${g.waitingOn.join(', ')}.` : 'Nudge sent.'),
            )
            .catch((e: unknown) => {
              const msg = errorMessage(e);
              // Said plainly: a nudge that finds nobody waiting is "not needed",
              // not a silent nothing (12/15 playtest).
              setNote(/nobody to nudge/i.test(msg) ? 'Not needed: everyone has already submitted.' : msg);
            });
        }}
      >
        👉 Nudge {coolingDown ? '(sent)' : ''}
      </ReasonButton>
      {note && <span className="nudge-note">{note}</span>}
    </span>
  );
}

function WaitingView({
  g,
  state,
  spectating,
  onHistory,
}: {
  g: GameView;
  state: GameState;
  spectating: boolean;
  onHistory?: () => void;
}) {
  const visual = initialVisual(state);
  return (
    <div className="screen waiting-screen">
      <header className="programming-header">
        <h2>
          Turn {g.currentTurn} — {spectating ? 'spectating' : 'program locked in'}
        </h2>
        <TurnTimer deadline={g.turnDeadline} />
      </header>
      <div className="game-layout">
        <BoardView board={state.board} visual={visual} />
        <PlayerStrip visual={visual} checkpointTarget={countCheckpoints(state.board)} />
      </div>
      <p className="waiting-note" data-testid="waiting-note">
        {g.waitingOn.length > 0 ? (
          <>
            ✓ Your program is in. Waiting for {g.waitingOn.join(', ')} — the replay starts as soon as
            everyone's in.{' '}
            <NudgeButton g={g} />
          </>
        ) : (
          'Executing the turn…'
        )}
      </p>
      {onHistory && (
        <button className="quiet history-link" onClick={onHistory} data-testid="open-history">
          Watch past turns
        </button>
      )}
      <ControllerToggle gameId={g.gameId} />
      <NotificationsButton />
      <a className="quiet-link" href="#/">
        ‹ Back to the lobby (your program is saved)
      </a>
    </div>
  );
}

/**
 * Per-game switch for TV play: skip replays (the TV shows them), cards first.
 * Ticking it marks THIS game only. A player who turned on the old all-games
 * setting still sees it ticked, labelled as such; unticking it then is their
 * explicit choice to turn that setting off.
 */
export function ControllerToggle({ gameId }: { gameId: Id<'games'> }) {
  const everyGame = useControllerMode();
  const thisGame = useCouchGame(gameId);
  return (
    <label
      className="controller-toggle"
      title="Playing with the board on a TV? This phone skips the turn replays and shows your cards first."
    >
      <input
        type="checkbox"
        checked={everyGame || thisGame}
        onChange={(e) => {
          if (e.target.checked) {
            markCouchGame(gameId);
          } else {
            unmarkCouchGame(gameId);
            if (everyGame) setView({ controllerMode: false });
          }
        }}
        data-testid="controller-mode"
      />
      🎮 Controller mode (board is on a TV){everyGame ? ' · on for all your games' : ''}
    </label>
  );
}
