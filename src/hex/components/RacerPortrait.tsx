// The racer's portrait: a render of the same Blender model the 3D board shows
// (`npm run art:racers`), in a meadow-green roundel ringed in the seat colour.
// Used by the pick cards, the player strip and the game-over screen.

import type { RacerId } from '../engine';
import { racerPortraitUrl } from './hexBoardShared';
import './racerPortrait.css';

export function RacerPortrait({
  species,
  seat,
  size = 'md',
}: {
  species: RacerId | undefined;
  /** Rings the roundel in this seat's colour; absent = a neutral ring. */
  seat?: number;
  size?: 'sm' | 'md' | 'lg';
}) {
  if (!species) return null;
  return (
    <span
      className={`racer-portrait racer-portrait-${size}`}
      style={seat === undefined || seat < 0 ? undefined : { borderColor: `var(--player-${seat})` }}
      data-testid={`racer-portrait-${species}`}
      aria-hidden
    >
      <img
        src={racerPortraitUrl(species)}
        alt=""
        draggable={false}
        // The art is optional: a missing file leaves the empty roundel.
        onError={(e) => {
          e.currentTarget.style.visibility = 'hidden';
        }}
      />
    </span>
  );
}
