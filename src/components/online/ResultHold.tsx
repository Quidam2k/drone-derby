// #8396, #8414 — the phone's stand-in while the TV is still replaying a turn,
// so nobody learns a result (the winner, damage, a new hand) from their pocket.

import { useEffect, useState } from 'react';
import {
  holdResult,
  RESULT_HOLD_MAX_MS,
  minProgramMs,
  type ResultHoldInput,
} from '../../online/resultHold';

/**
 * Whether the latest turn's result should stay hidden; `release` shows it at
 * once. Gives up by itself after RESULT_HOLD_MAX_MS per turn so a closed TV
 * can't hide it forever, and (timed games) when little programming time is left.
 */
export function useResultHold({
  seenThrough,
  ...input
}: Omit<ResultHoldInput, 'releasedThrough' | 'now'> & {
  /** The player's last seen turn: a turn already let go of stays let go after a reload. */
  seenThrough: number;
}) {
  const latest = input.currentTurn - 1;
  const [skipped, setSkipped] = useState(0);
  const releasedThrough = Math.max(skipped, seenThrough);
  const [now, setNow] = useState(() => Date.now());
  const holding = holdResult({ ...input, releasedThrough, now });
  const release = () => setSkipped((r) => Math.max(r, latest));

  useEffect(() => {
    if (!holding) return;
    setNow(Date.now());
    const giveUp = setTimeout(() => setSkipped((r) => Math.max(r, latest)), RESULT_HOLD_MAX_MS);
    // A timed turn: tick the countdown, and let go when it runs low.
    const tick = input.turnDeadline !== null ? setInterval(() => setNow(Date.now()), 1000) : undefined;
    return () => {
      clearTimeout(giveUp);
      if (tick !== undefined) clearInterval(tick);
    };
  }, [holding, latest, input.turnDeadline]);

  // Seconds until the hold lets go for the turn timer (timed games only).
  const msLeft =
    input.turnDeadline !== null
      ? Math.max(0, input.turnDeadline - now - minProgramMs(input.turnTimerMs))
      : null;
  return { holding, release, turn: latest, msLeft };
}

export function ResultHold({
  onRelease,
  finished = true,
  turn,
  msLeft = null,
}: {
  onRelease: () => void;
  /** The game is over (the winner is what is held) — else a mid-game turn. */
  finished?: boolean;
  turn?: number;
  /** Time until the hold lets go for the turn timer (timed games). */
  msLeft?: number | null;
}) {
  if (finished) {
    return (
      <div className="screen center-screen result-hold" data-testid="result-hold">
        <h1 className="title">🏁 That's the finish!</h1>
        <p className="subtitle">The final replay is on the TV. Watch it to see who won.</p>
        <button className="quiet" onClick={onRelease} data-testid="result-hold-skip">
          Show the result now
        </button>
      </div>
    );
  }
  const secs = msLeft !== null ? Math.ceil(msLeft / 1000) : null;
  return (
    <div className="screen center-screen result-hold" data-testid="result-hold">
      <h1 className="title">📺 Turn {turn} is playing on the TV</h1>
      {/* Same words for everyone: "your next cards" would tell a robot
          scrapped in this very turn that it wasn't. */}
      <p className="subtitle">Watch it there. Your phone catches up when it's done.</p>
      {secs !== null && secs > 0 && (
        <p className="setup-hint" data-testid="result-hold-timer">
          Your phone catches up anyway in {secs}s, so you still have time to program.
        </p>
      )}
      <button className="quiet" onClick={onRelease} data-testid="result-hold-skip">
        Show me now
      </button>
    </div>
  );
}
