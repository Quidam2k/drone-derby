// EventLog-driven replay. Consumes ONLY the event stream plus the state the
// turn started from — never state diffs.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useUpdateHold } from '../../services/useUpdateHold'; // #8234
import type { GameState, HexEventLog } from '../engine';
import { countCheckpoints, statsOf } from '../engine';
import { isMuted, play, setMuted } from '../../services/audio';
import { HexBoardView } from './HexBoardView';
import { HexPlayerStrip } from './HexScreens';
import { caption, eventDuration, eventSound } from './hexEventPresentation';
import { initialVisual, visualAt } from './hexVisualState';
import { ReasonButton } from '../../components/ReasonButton';
import { continueLabel, REPLAY_STILL_PLAYING } from '../../components/replay/continueLabel';

const SPEEDS = [0.5, 1, 2, 4] as const;

interface HexReplayPlayerProps {
  /** State the turn started from; the replay folds events on top of it. */
  prevState: GameState;
  events: HexEventLog;
  onDone: () => void;
  /** Overrides the Continue label (history: back to the list). */
  doneLabel?: string;
  /** TV: nobody is there to tap Continue — hold the end briefly, then move on. */
  autoContinue?: boolean;
}

const AUTO_CONTINUE_MS = 2000;

export function HexReplayPlayer({
  prevState,
  events,
  onDone,
  doneLabel,
  autoContinue,
}: HexReplayPlayerProps) {
  const initial = useMemo(() => initialVisual(prevState), [prevState]);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  useUpdateHold(playing); // #8234: never reload mid-replay
  const [speed, setSpeed] = useState<number>(1);
  const [muted, setMutedLocal] = useState(() => isMuted());

  const atEnd = cursor >= events.length;
  const visual = useMemo(() => visualAt(initial, events, cursor), [initial, events, cursor]);
  const currentEvent = cursor > 0 ? events[cursor - 1] : null;
  const limitOf = (player: string) =>
    statsOf(prevState.racers.find((r) => r.player === player) ?? {}).destroyAt;

  useEffect(() => {
    if (!playing) return;
    if (cursor >= events.length) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(
      () => setCursor((c) => Math.min(c + 1, events.length)),
      eventDuration(events[cursor]) / speed,
    );
    return () => clearTimeout(t);
  }, [playing, cursor, speed, events]);

  // Through a ref so a parent re-rendering with a fresh onDone closure (the TV
  // re-renders on every submission) never restarts the countdown.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (!autoContinue || !atEnd) return;
    const t = setTimeout(() => onDoneRef.current(), AUTO_CONTINUE_MS);
    return () => clearTimeout(t);
  }, [autoContinue, atEnd]);

  useEffect(() => {
    const sound = currentEvent && eventSound(currentEvent, prevState.board);
    if (sound) play(sound.name, sound.pitch ? { pitch: sound.pitch } : undefined);
    // Keyed on the cursor: the same event object replays its sound on a rewatch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  return (
    <div className="screen replay-screen">
      <header className="replay-header">
        <h2>Turn {prevState.turn} replay</h2>
        <span className="register-indicator" data-testid="register-indicator">
          {visual.register > 0 ? `Register ${visual.register} of 5` : 'Starting…'}
        </span>
      </header>

      <div className="game-layout">
        <HexBoardView
          board={prevState.board}
          visual={visual}
          currentEvent={currentEvent}
          events={events}
          cursor={cursor}
        />
        <HexPlayerStrip visual={visual} checkpointTarget={countCheckpoints(prevState.board)} />
      </div>

      <div className="caption" data-testid="replay-caption">
        {currentEvent ? caption(currentEvent, limitOf) : ' '}
      </div>

      <div className="replay-controls">
        <button onClick={() => setCursor((c) => Math.max(0, c - 1))} title="step back">
          ⏮
        </button>
        <button
          className="play-btn"
          onClick={() => {
            if (atEnd) setCursor(0);
            setPlaying((p) => atEnd || !p);
          }}
          title={playing ? 'pause' : 'play'}
        >
          {playing ? '⏸' : '▶'}
        </button>
        <button
          onClick={() => {
            setPlaying(false);
            setCursor((c) => Math.min(events.length, c + 1));
          }}
          title="step forward"
        >
          ⏭
        </button>
        <button
          onClick={() => {
            setPlaying(false);
            setCursor(events.length);
          }}
          title="skip to end"
          data-testid="skip-to-end"
        >
          ⏩
        </button>
        <button
          onClick={() => {
            setCursor(0);
            setPlaying(true);
          }}
          title="watch again"
          data-testid="watch-again"
        >
          ↺
        </button>
        <span className="speed-buttons">
          {SPEEDS.map((s) => (
            <button key={s} className={speed === s ? 'selected' : ''} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </span>
        <button
          className="mute-btn"
          onClick={() => {
            setMuted(!muted);
            setMutedLocal(!muted);
          }}
          title={muted ? 'unmute' : 'mute'}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        <ReasonButton
          className={`primary continue-btn${atEnd ? ' continue-ready' : ''}`}
          disabledReason={atEnd ? null : REPLAY_STILL_PLAYING}
          onClick={onDone}
          data-testid="replay-continue"
        >
          {doneLabel ??
            continueLabel(prevState.turn, events, prevState.racers.filter((r) => !r.eliminated).length)}
        </ReasonButton>
      </div>
    </div>
  );
}
