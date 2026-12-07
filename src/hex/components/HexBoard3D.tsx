// WebGL hex board. React owns exactly one thing here: the <canvas>. Everything
// else is imperative three.js in ./hexScene, reached through a dynamic import
// so `three` lands in its own chunk. A scene that fails to start says so to
// viewSettings, and the mounted HexBoardView swaps in the SVG board on the spot.

import { useEffect, useRef, type CSSProperties } from 'react';
import { logFlowEvent, logTelemetry } from '../../services/telemetry';
import { markRenderer3dFailed, resetView } from '../../services/viewSettings';
import type { HexBoardProps } from './hexBoardShared';
import { boardBounds } from './hexLayout';
import type { HexScene, HexSceneInput } from './hexScene';

/** sin(default camera tilt): how much of its depth the tilted board keeps. */
const SQUASH = 0.788;
/** World units of headroom for racer height and the far rim. */
const HEADROOM = 1.6;

// Every prop on HexBoardProps is destructured here and forwarded to the scene.
export function HexBoard3D({ board, visual, currentEvent, ghosts }: HexBoardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HexScene | null>(null);
  // The scene loads asynchronously; props that arrive first are held here.
  const inputRef = useRef<HexSceneInput>({ board, visual, currentEvent, ghosts });
  inputRef.current = { board, visual, currentEvent, ghosts };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let scene: HexScene | null = null;

    void (async () => {
      try {
        const { createHexScene } = await import('./hexScene');
        if (cancelled) return;
        scene = await createHexScene(canvas, inputRef.current);
        if (cancelled) {
          scene.dispose();
          return;
        }
        sceneRef.current = scene;
        scene.update(inputRef.current);
        (window as unknown as { __hexBoard3d?: HexScene }).__hexBoard3d = scene;
      } catch (err) {
        console.error('[hex board3d] failed to start', err);
        const error = err instanceof Error ? err.message : String(err);
        logTelemetry('error', '[hex board3d] scene failed to start', {
          error,
          stack: err instanceof Error ? err.stack : undefined,
        });
        logFlowEvent('renderer-fallback', { error, board: 'hex' });
        markRenderer3dFailed();
      }
    })();

    return () => {
      cancelled = true;
      scene?.dispose();
      sceneRef.current = null;
      delete (window as unknown as { __hexBoard3d?: HexScene }).__hexBoard3d;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.update({ board, visual, currentEvent, ghosts });
  });

  // As wide as the viewport allows, as tall as the tilted board needs.
  const b = boardBounds(board);
  const aspect = b.width / (b.depth * SQUASH + HEADROOM);
  const style: CSSProperties = {
    width: `min(calc(100vw - var(--fit-w, 3rem)), calc((100dvh - var(--fit-h, 12rem)) * ${aspect.toFixed(3)}), calc(var(--hex-max-scale, 1) * ${Math.round(b.width * 62)}px))`,
    aspectRatio: aspect.toFixed(3),
    overflow: 'hidden',
    position: 'relative',
  };

  return (
    <div className="hex-board-3d" style={style} data-testid="hex-board-3d">
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
        aria-hidden="true"
      />
      <div className="board-overlay-controls board-3d-controls">
        <button
          type="button"
          className="reset-view"
          title="Reset the view (drag to orbit, wheel to zoom, right-drag to pan)"
          aria-label="Reset the view"
          data-testid="hex-reset-view"
          onClick={() => resetView()}
        >
          ↺
        </button>
      </div>
    </div>
  );
}
