// The front door's picture: the ten racers lined up on a hill under the
// title. Plain images and one inline SVG, so it is there on the first paint
// and costs a phone nothing.

import { useLayoutEffect } from 'react';
import type { RacerId } from '../engine';
import { racerPortraitUrl } from './hexBoardShared';
import '../hedgerow.css';

let mounted = 0;

/** Dress the page in the woodland palette while a Hedgerow screen is up. */
export function useHedgerowTheme(): void {
  // Counted, because screens overlap for a moment when one replaces another.
  useLayoutEffect(() => {
    mounted++;
    document.documentElement.classList.add('hedgerow');
    return () => {
      if (--mounted === 0) document.documentElement.classList.remove('hedgerow');
    };
  }, []);
}

/** Small ones at the ends, the tall ears in the middle. */
const CAST: RacerId[] = ['shrew', 'mole', 'otter', 'badger', 'hare', 'squirrel', 'fox', 'hedgehog', 'stoat', 'mouse'];

export function HedgerowHero({ children }: { children?: React.ReactNode }) {
  return (
    <header className="hedgerow-hero">
      <svg className="hedgerow-hills" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle cx="820" cy="70" r="44" fill="#fff3c4" opacity="0.9" />
        <path d="M0 190 Q150 110 330 175 T680 150 T1000 180 V300 H0Z" fill="#8fb86a" />
        <g fill="#5d8a49">
          {[40, 95, 170, 905, 960, 845].map((x, i) => (
            <path key={x} d={`M${x - 26} 214 L${x} ${118 + (i % 3) * 14} L${x + 26} 214Z`} />
          ))}
          {[235, 285, 740, 795].map((x) => (
            <circle key={x} cx={x} cy={176} r={30} />
          ))}
        </g>
        <path d="M0 226 Q260 168 520 206 T1000 212 V300 H0Z" fill="#6c9b4c" />
        <path d="M0 262 Q300 226 560 250 T1000 246 V300 H0Z" fill="#54823c" />
      </svg>
      <h1 className="title hedgerow-title">Hedgerow Hustle</h1>
      {children}
      <div className="hedgerow-cast" aria-hidden="true">
        {CAST.map((id, i) => (
          <img key={id} src={racerPortraitUrl(id)} alt="" draggable={false} style={{ animationDelay: `${(i * 0.37) % 1.6}s` }} />
        ))}
      </div>
    </header>
  );
}
