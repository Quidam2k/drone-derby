// #8396 — the phone's stand-in for the game-over screen while the TV is still
// playing the final replay, so nobody learns the winner from their pocket.

import { useEffect, useState } from 'react';
import { holdResult, RESULT_HOLD_MAX_MS, type ResultHoldInput } from '../../online/resultHold';

/**
 * True while the result should stay hidden; `release` shows it at once. Gives
 * up by itself after RESULT_HOLD_MAX_MS so a closed TV can't hide it forever.
 */
export function useResultHold(input: Omit<ResultHoldInput, 'released'>) {
  const [released, setReleased] = useState(false);
  const holding = holdResult({ ...input, released });
  useEffect(() => {
    if (!holding) return;
    const t = setTimeout(() => setReleased(true), RESULT_HOLD_MAX_MS);
    return () => clearTimeout(t);
  }, [holding]);
  return { holding, release: () => setReleased(true) };
}

export function ResultHold({ onRelease }: { onRelease: () => void }) {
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
