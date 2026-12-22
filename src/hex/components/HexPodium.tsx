// The podium's mount point. The winner's portrait shows until the 3D scene is
// up, and stays if it never is (no WebGL, 2D chosen, a model that won't load).

import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../engine';
import { resolveHexRenderer } from './HexBoardView';
import { RacerPortrait } from './RacerPortrait';
import { podiumOrder } from './podiumOrder';

export function HexPodium({ game }: { game: GameState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>(() =>
    resolveHexRenderer() === '3d' ? 'loading' : 'flat',
  );
  // The race is over: the first order is the only one.
  const [order] = useState(() => podiumOrder(game));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || order.length === 0) return;
    let gone = false;
    let podium: { dispose(): void } | null = null;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    import('./podiumScene')
      .then(({ createPodium }) => (gone ? null : createPodium(canvas, order, still)))
      .then((p) => {
        if (gone) p?.dispose();
        else if (p) {
          podium = p;
          setState('ready');
        }
      })
      .catch((err) => {
        console.warn('[hex podium] staying with the portrait', err);
        if (!gone) setState('flat');
      });
    return () => {
      gone = true;
      podium?.dispose();
    };
  }, [order]);

  if (order.length === 0) return null;
  return (
    <div className={`hex-podium ${state}`} data-testid="hex-podium" data-state={state}>
      {state !== 'flat' && <canvas ref={canvasRef} aria-hidden="true" />}
      {state !== 'ready' && (
        <div className="gameover-winner-portrait">
          <RacerPortrait species={order[0].species} seat={order[0].seat} size="lg" />
        </div>
      )}
    </div>
  );
}
