// The only thing that mounts either hex board. Same decision as the classic
// board/BoardView, made by the same pure `chooseRenderer`: `?render=dom` →
// capability (no WebGL2, or a scene that threw this page load) → `?render=3d`
// → the player's persisted preference (default 3D).

import { useEffect, useState } from 'react';
import { chooseRenderer, parseRenderOverride } from '../../components/board/rendererChoice';
import {
  getView,
  renderer3dFailed,
  setView,
  subscribe,
  type Renderer,
} from '../../services/viewSettings';
import { HexBoard3D } from './HexBoard3D';
import { HexBoardSvg } from './HexBoardSvg';
import type { HexBoardProps } from './hexBoardShared';
import { ReasonButton } from '../../components/ReasonButton';
import { BoardTooltip } from '../../components/board/BoardTooltip';
import { hexCellTips } from '../../components/board/boardTips';
import { cellAtPoint } from '../../components/board/cellLocator';

const OVERRIDE = typeof window === 'undefined' ? null : parseRenderOverride(window.location.href);

const WEBGL2 = ((): boolean => {
  try {
    if (typeof document === 'undefined') return false;
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();

/** Which renderer the hex screens should use right now. */
export function resolveHexRenderer(): Renderer {
  return chooseRenderer({
    override: OVERRIDE,
    preference: getView().renderer,
    webgl2: WEBGL2,
    failed: renderer3dFailed(),
  });
}

const CHOICES: { renderer: Renderer; label: string; title: string }[] = [
  { renderer: '3d', label: '3D', title: 'Render the board in 3D' },
  { renderer: 'dom', label: '2D', title: 'Render the flat board — lighter on old devices' },
];

export function HexBoardView(props: HexBoardProps) {
  const [renderer, setRenderer] = useState<Renderer>(resolveHexRenderer);

  useEffect(() => {
    const sync = () => setRenderer(resolveHexRenderer());
    sync();
    return subscribe(sync);
  }, []);

  // The toggle shows what is on screen and says why 3D is out of reach.
  const reason = !WEBGL2
    ? "3D isn't available on this device (no WebGL2)"
    : renderer3dFailed()
      ? 'The 3D board failed to start on this page — reload to try again'
      : OVERRIDE === 'dom'
        ? 'Forced off by ?render=dom in the URL'
        : null;

  return (
    <div className="board-view" data-testid="hex-board-view" data-renderer={renderer}>
      <BoardTooltip
        tipsAt={(cx, cy) => {
          const cell = cellAtPoint<{ q: number; r: number }>(cx, cy);
          return cell ? hexCellTips(props.board, cell) : null;
        }}
      >
        {renderer === '3d' ? <HexBoard3D {...props} /> : <HexBoardSvg {...props} />}
      </BoardTooltip>
      <div className="board-overlay-controls board-view-controls" data-testid="renderer-toggle">
        <div className="renderer-seg" role="group" aria-label="Board renderer">
          {CHOICES.map((c) => {
            const blocked = c.renderer === '3d' && reason !== null;
            return (
              <ReasonButton
                key={c.renderer}
                type="button"
                className={renderer === c.renderer ? 'selected' : ''}
                aria-pressed={renderer === c.renderer}
                disabledReason={blocked ? reason : null}
                title={c.title}
                data-testid={`renderer-${c.renderer}`}
                onClick={() => setView({ renderer: c.renderer })}
              >
                {c.label}
              </ReasonButton>
            );
          })}
        </div>
      </div>
    </div>
  );
}
