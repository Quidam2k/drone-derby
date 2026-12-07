// The 3D board's camera overlay: the follow toggle (Action / My robot / Free)
// and a reset. Shared by the classic Board3D and Hedgerow Hustle's HexBoard3D;
// both scenes read the same viewSettings service, so one control serves both.

import { useEffect, useState } from 'react';
import {
  getFocusPlayer,
  getView,
  resetView,
  setView,
  subscribe,
  type FollowMode,
} from '../../services/viewSettings';
import { ReasonButton } from '../ReasonButton';

/** What the local player drives: a robot (classic) or a racer (hex). */
export type FollowPiece = 'robot' | 'racer';

function followLabels(piece: FollowPiece): { mode: FollowMode; label: string; title: string }[] {
  return [
    { mode: 'action', label: 'Action', title: 'Follow whatever is happening' },
    { mode: 'robot', label: `My ${piece}`, title: `Lock the view to your ${piece}'s area` },
    { mode: 'free', label: 'Free', title: 'Leave the camera where you put it' },
  ];
}

/**
 * The follow toggle Todd asked for, plus a way back to the default view.
 * Only `follow` and the local player can change what this renders, so it
 * subscribes rather than re-rendering on every frame of a drag — the yaw and
 * tilt a gesture writes 60 times a second never reach React at all.
 */
export function ViewControls({ piece = 'robot' }: { piece?: FollowPiece }) {
  const [follow, setFollow] = useState<FollowMode>(() => getView().follow);
  const [me, setMe] = useState(() => getFocusPlayer());

  useEffect(() => {
    const sync = () => {
      setFollow(getView().follow);
      setMe(getFocusPlayer());
    };
    // Re-read before subscribing. The useState initialisers ran during render,
    // and the screen we are replacing clears its seat in its effect *cleanup*
    // — which lands between the two. Without this catch-up, a hot-seat replay
    // inherits the last programmer as "me" and wrongly offers the lock.
    sync();
    return subscribe(sync);
  }, []);

  return (
    <div
      className="board-overlay-controls board-3d-controls"
      data-testid="board-3d-controls"
    >
      <div className="follow-seg" role="group" aria-label="Camera follow">
        {followLabels(piece).map(({ mode, label, title }) => {
          // Pass-and-play has no single local player during a replay, so
          // there is no "my robot" to lock onto. Say why rather than
          // following someone arbitrary.
          const noLocal = mode === 'robot' && !me;
          return (
            <ReasonButton
              key={mode}
              type="button"
              className={follow === mode ? 'selected' : ''}
              aria-pressed={follow === mode}
              disabledReason={noLocal ? 'No local player on this screen (pass-and-play replay)' : null}
              title={title}
              data-testid={`follow-${mode}`}
              onClick={() => setView({ follow: mode })}
            >
              {label}
            </ReasonButton>
          );
        })}
      </div>
      <button
        type="button"
        className="reset-view"
        title="Reset the view"
        aria-label="Reset the view"
        data-testid="reset-view"
        onClick={() => resetView()}
      >
        ↺
      </button>
    </div>
  );
}
