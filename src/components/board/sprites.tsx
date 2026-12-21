// Inline SVG sprites for board elements and robots. All sprites share a
// 52x52 viewBox (the desktop tile size) and scale to their container via
// the .sprite class (width/height 100%), so mobile tileFit sizing needs no
// changes here. Colors come from the existing CSS palette / custom
// properties so themes keep working. No external assets, no canvas.

import { useId } from 'react';

import type { Direction, PortalColor } from '../../engine';

const DIR_ANGLE: Record<Direction, number> = { N: 0, E: 90, S: 180, W: 270 };

export function PitSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      {/* hazard-striped rim, then the hole falling away to black */}
      <circle
        cx="26"
        cy="26"
        r="21.5"
        fill="none"
        stroke="var(--wall)"
        strokeWidth="3"
        strokeDasharray="5.2 6"
        opacity="0.5"
      />
      <circle cx="26" cy="26" r="17.5" fill="#0a0b11" />
      <circle cx="26" cy="26" r="17.5" fill="none" stroke="rgba(0, 0, 0, 0.8)" strokeWidth="3" />
      <circle cx="26" cy="26" r="11" fill="#04050a" />
      <path
        d="M 13.5 20.5 A 14.5 14.5 0 0 1 20.5 13.5"
        fill="none"
        stroke="rgba(255, 255, 255, 0.1)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Drain (Radioactive): a pit with a grate — engine-identical, art-distinct. */
const DRAIN_BARS = [-12, -6, 0, 6, 12].map((dy) => ({
  y: 26 + dy,
  hw: Math.sqrt(18 * 18 - dy * dy),
}));

export function DrainSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r="21" fill="#0a0b11" stroke="#4a5069" strokeWidth="2.5" />
      {DRAIN_BARS.map(({ y, hw }) => (
        <line
          key={y}
          x1={26 - hw}
          y1={y}
          x2={26 + hw}
          y2={y}
          stroke="#39415a"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ))}
      <circle cx="26" cy="26" r="21" fill="none" stroke="rgba(0, 0, 0, 0.6)" strokeWidth="4" />
    </svg>
  );
}

/**
 * Trap-door pit: a closed square hatch with hinges, hazard rim, and its
 * register schedule stamped on the cover. Open state is engine-side only —
 * the DOM board shows the fall via the robot vanishing (robot-fell).
 */
export function TrapdoorSprite({ registers }: { registers: number[] }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="44"
        height="44"
        rx="4"
        fill="none"
        stroke="var(--wall)"
        strokeWidth="3"
        strokeDasharray="6 5"
        opacity="0.55"
      />
      <rect x="8" y="8" width="36" height="36" rx="2" fill="#20242f" />
      <line x1="26" y1="8" x2="26" y2="44" stroke="#0a0b11" strokeWidth="2.5" />
      {[13, 33].map((y) => (
        <g key={y}>
          <rect x="9.5" y={y} width="3.5" height="7" rx="1.5" fill="#4a5069" />
          <rect x="39" y={y} width="3.5" height="7" rx="1.5" fill="#4a5069" />
        </g>
      ))}
      <text
        x="26"
        y="27"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#e0b341"
        fontSize="12"
        fontWeight="700"
        letterSpacing="2"
      >
        {registers.join(' ')}
      </text>
    </svg>
  );
}

/** One blade of the radiation trefoil, drawn pointing N and rotated. */
const RADIATION_BLADE =
  'M 22 19.1 L 16 8.7 A 20 20 0 0 1 36 8.7 L 30 19.1 A 8 8 0 0 0 22 19.1 Z';

export function RadiationSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r="21.5" fill="rgba(184, 214, 60, 0.1)" stroke="#8a9c2e" strokeWidth="2" />
      {[0, 120, 240].map((a) => (
        <path key={a} d={RADIATION_BLADE} fill="#d3e34a" transform={`rotate(${a} 26 26)`} />
      ))}
      <circle cx="26" cy="26" r="4" fill="#d3e34a" />
    </svg>
  );
}

/**
 * A pit or oil square that touches another of its kind (12/15 playtest: "they
 * need to look as if they are part of a long pool"). The art runs edge to edge
 * on the joined sides, and only the exposed sides get an outline and rounded
 * corners, so a row of pits reads as one trench and oil as one slick.
 * `joined` holds the compass letters of the like neighbours, e.g. "NE".
 */
export function PoolSprite({ kind, joined }: { kind: 'pit' | 'oil'; joined: string }) {
  const n = joined.includes('N'), e = joined.includes('E'), s = joined.includes('S'), w = joined.includes('W');
  const pad = 4;
  const r = 12;
  const x0 = w ? 0 : pad, x1 = e ? 52 : 52 - pad, y0 = n ? 0 : pad, y1 = s ? 52 : 52 - pad;
  // A corner rounds only when both of its sides are exposed.
  const rTL = !n && !w ? r : 0, rTR = !n && !e ? r : 0, rBR = !s && !e ? r : 0, rBL = !s && !w ? r : 0;
  const body =
    `M ${x0 + rTL} ${y0} L ${x1 - rTR} ${y0} ` + (rTR ? `A ${rTR} ${rTR} 0 0 1 ${x1} ${y0 + rTR} ` : '') +
    `L ${x1} ${y1 - rBR} ` + (rBR ? `A ${rBR} ${rBR} 0 0 1 ${x1 - rBR} ${y1} ` : '') +
    `L ${x0 + rBL} ${y1} ` + (rBL ? `A ${rBL} ${rBL} 0 0 1 ${x0} ${y1 - rBL} ` : '') +
    `L ${x0} ${y0 + rTL} ` + (rTL ? `A ${rTL} ${rTL} 0 0 1 ${x0 + rTL} ${y0} ` : '') + 'Z';
  const pit = kind === 'pit';
  // The outline is drawn only along exposed sides.
  const edges: string[] = [];
  if (!n) edges.push(`M ${x0 + rTL} ${y0} L ${x1 - rTR} ${y0}`);
  if (!e) edges.push(`M ${x1} ${y0 + rTR} L ${x1} ${y1 - rBR}`);
  if (!s) edges.push(`M ${x0 + rBL} ${y1} L ${x1 - rBR} ${y1}`);
  if (!w) edges.push(`M ${x0} ${y0 + rTL} L ${x0} ${y1 - rBL}`);
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true" data-pool={joined}>
      <path d={body} fill={pit ? '#04050a' : '#121216'} />
      {edges.length > 0 && (
        <path
          d={edges.join(' ')}
          fill="none"
          stroke={pit ? 'var(--wall)' : '#3a3a48'}
          strokeWidth={pit ? 3 : 2}
          strokeDasharray={pit ? '5.2 6' : undefined}
          strokeLinecap="round"
          opacity={pit ? 0.55 : 1}
        />
      )}
      {pit ? (
        <circle cx="26" cy="26" r="8" fill="#000" opacity="0.5" />
      ) : (
        <path d="M 17 22 C 21 17, 29 16, 33 19" fill="none" stroke="#6a6f8a" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      )}
    </svg>
  );
}

/** Oil slick (house rule): a glossy black splat with a sheen. */
export function OilSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <path
        d="M 8 26 C 6 16, 16 10, 24 12 C 32 6, 44 12, 43 21 C 49 27, 44 38, 35 39 C 29 46, 15 44, 13 37 C 7 35, 6 30, 8 26 Z"
        fill="#121216"
        stroke="#2c2c36"
        strokeWidth="1.5"
      />
      <path d="M 17 22 C 21 17, 29 16, 33 19" fill="none" stroke="#6a6f8a" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      <circle cx="31" cy="31" r="2" fill="#6a6f8a" opacity="0.5" />
    </svg>
  );
}

/** Water (house rule): rippled blue; a current shows as an arrow of flow. */
export function WaterSprite({ current }: { current?: Direction }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect x="0" y="0" width="52" height="52" fill="#2d5f9e" opacity="0.85" />
      {[14, 26, 38].map((y) => (
        <path key={y} d={`M 4 ${y} q 6 -4 11 0 t 11 0 t 11 0 t 11 0`} fill="none" stroke="#7fb3ea" strokeWidth="1.6" opacity="0.6" />
      ))}
      {current && (
        <g transform={`rotate(${DIR_ANGLE[current]} 26 26)`}>
          <path d="M 26 40 L 26 14 M 18 22 L 26 13 L 34 22" fill="none" stroke="#d9ecff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

/** Whirlpool (house rule): a spiral in water, drawn CW and mirrored for CCW. */
export function WhirlpoolSprite({ cw }: { cw: boolean }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect x="0" y="0" width="52" height="52" fill="#2d5f9e" opacity="0.85" />
      <g transform={cw ? undefined : 'matrix(-1 0 0 1 52 0)'}>
        <path
          d="M 26 26 m 0 -3 a 3 3 0 1 1 -3 3 a 7 7 0 0 1 7 -7 a 11 11 0 0 1 11 11 a 15 15 0 0 1 -15 15 a 19 19 0 0 1 -19 -19"
          fill="none"
          stroke="#cfe6ff"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <polygon points="5,22 2,30 10,29" fill="#cfe6ff" />
      </g>
    </svg>
  );
}

/** Radioactive-waste sludge: an irregular glowing green puddle. */
export function WasteSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <path
        d="M 10 22 C 8 12, 20 6, 28 9 C 38 5, 46 14, 44 22 C 48 30, 42 42, 32 43 C 24 47, 12 44, 10 35 C 6 30, 7 26, 10 22 Z"
        fill="#3f7d36"
        stroke="#8bd44a"
        strokeWidth="2"
        opacity="0.92"
      />
      {[
        [18, 20, 3],
        [33, 16, 2.2],
        [30, 33, 3.4],
        [17, 34, 2],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} fill="#8bd44a" opacity="0.7" />
      ))}
    </svg>
  );
}

const PORTAL_FILL: Record<PortalColor, string> = {
  red: '#e05555',
  blue: '#57a7e8',
  green: '#58c470',
  purple: '#a06ae0',
  orange: '#e09a4a',
  yellow: '#e8d24a',
};

/** Portal: hex housing with a color-keyed swirl — twins share the color. */
export function PortalSprite({ color }: { color: PortalColor }) {
  const c = PORTAL_FILL[color];
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <polygon
        points="26,5 44.2,15.5 44.2,36.5 26,47 7.8,36.5 7.8,15.5"
        fill="#2c3145"
        stroke={c}
        strokeWidth="2.5"
      />
      <circle cx="26" cy="26" r="12.5" fill="#0a0b11" />
      {[0, 120, 240].map((a) => (
        <path
          key={a}
          d="M 26 15.5 A 10.5 10.5 0 0 1 36.5 26"
          fill="none"
          stroke={c}
          strokeWidth="3.5"
          strokeLinecap="round"
          transform={`rotate(${a} 26 26)`}
        />
      ))}
      <circle cx="26" cy="26" r="4" fill={c} />
    </svg>
  );
}

/** Teleporter: the Radioactive red-rimmed disc with a blue swirl core. */
export function TeleporterSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r="21" fill="#7d3436" stroke="#4d1f21" strokeWidth="2" />
      <circle cx="26" cy="26" r="14.5" fill="#141826" />
      {[0, 180].map((a) => (
        <path
          key={a}
          d="M 26 13.5 A 12.5 12.5 0 0 1 38.5 26 A 6.5 6.5 0 0 1 32 32.5"
          fill="none"
          stroke="#57a7e8"
          strokeWidth="3"
          strokeLinecap="round"
          transform={`rotate(${a} 26 26)`}
        />
      ))}
      <circle cx="26" cy="26" r="3.5" fill="#dde3f2" />
    </svg>
  );
}

/** Repulsor field: dark octagonal device arcing with orange energy. */
export function RepulsorSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <polygon
        points="34,6.6 45.4,18 45.4,34 34,45.4 18,45.4 6.6,34 6.6,18 18,6.6"
        fill="#33241f"
        stroke="#5a4436"
        strokeWidth="2.5"
      />
      {[
        '13,20 24,25 19,32 30,37',
        '39,20 28,25 33,32 22,37',
        '26,10 22,18 30,22 26,29',
      ].map((pts) => (
        <polyline
          key={pts}
          points={pts}
          fill="none"
          stroke="#ff7847"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      <circle cx="26" cy="26" r="3" fill="#ffb347" />
    </svg>
  );
}

/**
 * Overhead crusher: corner posts and a hovering press plate with its
 * register schedule. A cell overlay (like PusherSprite), not a tile kind —
 * the floor beneath stays whatever it is.
 */
export function CrusherSprite({ registers }: { registers: number[] }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      {[
        [3, 3],
        [42, 3],
        [3, 42],
        [42, 42],
      ].map(([x, y]) => (
        <rect key={`${x},${y}`} x={x} y={y} width="7" height="7" rx="1.5" fill="#4a5069" />
      ))}
      <rect
        x="10"
        y="10"
        width="32"
        height="32"
        rx="3"
        fill="#5a6180"
        stroke="#2c3145"
        strokeWidth="2"
        opacity="0.92"
      />
      {[15, 25, 35].map((x) => (
        <path key={x} d={`M ${x} 40.5 l 6 -6`} stroke="rgba(224, 179, 65, 0.75)" strokeWidth="3" />
      ))}
      <text
        x="26"
        y="24"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#dde3f2"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2"
      >
        {registers.join(' ')}
      </text>
    </svg>
  );
}

/**
 * Flamer jet: a floor nozzle with a flame column and the registers it is
 * live on stamped in the fire. A cell overlay like CrusherSprite.
 */
export function FlamerSprite({ registers }: { registers: number[] }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect x="14" y="42" width="24" height="7" rx="2" fill="#4a5069" />
      {[18, 26, 34].map((x) => (
        <rect key={x} x={x - 1.5} y="43.5" width="3" height="4" fill="#2c3145" />
      ))}
      <path
        d="M 26 5 C 35 14, 39 23, 36 32 C 34 39, 30 42, 26 42 C 22 42, 18 39, 16 32 C 13 23, 17 14, 26 5 Z"
        fill="#ff9636"
        stroke="#c2571d"
        strokeWidth="1.5"
      />
      <path
        d="M 26 16 C 31 22, 33 27, 31 32 C 30 37, 28 39, 26 39 C 24 39, 22 37, 21 32 C 19 27, 21 22, 26 16 Z"
        fill="#ffd05a"
      />
      <text
        x="26"
        y="30"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#7d1d10"
        fontSize="10.5"
        fontWeight="700"
        letterSpacing="1"
      >
        {registers.join(' ')}
      </text>
    </svg>
  );
}

/** Express (fast) belt lane tint and rail colour, shared by the straight and curved sprites. */
const EXPRESS_LANE = 'rgba(40, 170, 230, 0.26)';
const EXPRESS_RAIL = 'rgba(90, 225, 255, 0.9)';

/**
 * Curved belt section. Drawn in a canonical frame — exit N through the top
 * edge — then rotated to the exit `dir` like the straight sprite. In that
 * frame a CW curve is entered from the east edge (the rider travels W, turns
 * to N), so the band is a quarter annulus centred on the tile's NE corner
 * (52, 0); the CCW curve is its horizontal mirror. Chevrons sit ON the arc
 * and march entry → exit as a staggered opacity cycle (see index.css) —
 * rotating a group would need transform-origin gymnastics for zero gain.
 */
function CurvedConveyor({ express, curve }: { express: boolean; curve: 'cw' | 'ccw' }) {
  const color = express ? 'var(--accent)' : '#8ea0c9';
  // Chevron angles back from the exit edge along the arc; entry-side first
  // so index order is march order.
  const angles = express ? [78.75, 56.25, 33.75, 11.25] : [75, 45, 15];
  const periodS = express ? 0.9 : 1.8;
  return (
    <g transform={curve === 'ccw' ? 'matrix(-1 0 0 1 52 0)' : undefined}>
      {/* band: quarter annulus, radii 10–42 about the NE corner */}
      <path
        d="M 10 0 A 42 42 0 0 0 52 42 L 52 10 A 10 10 0 0 1 42 0 Z"
        fill={express ? EXPRESS_LANE : 'rgba(0, 0, 0, 0.22)'}
      />
      {/* rails, matching the straight sprite's side strips (#8391: bright on express) */}
      <path
        d="M 8.5 0 A 43.5 43.5 0 0 0 52 43.5"
        fill="none"
        stroke={express ? EXPRESS_RAIL : 'rgba(255, 255, 255, 0.14)'}
        strokeWidth="3"
      />
      <path
        d="M 43.5 0 A 8.5 8.5 0 0 0 52 8.5"
        fill="none"
        stroke={express ? EXPRESS_RAIL : 'rgba(255, 255, 255, 0.14)'}
        strokeWidth="3"
      />
      <g className={`conveyor-curve-chevrons conveyor-${express ? 'express' : 'normal'}`}>
        {angles.map((a, i) => (
          <polyline
            key={a}
            transform={`rotate(${-a} 52 0) translate(26 0)`}
            points="-10,4 0,-4 10,4"
            fill="none"
            stroke={color}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ animationDelay: `${(i / angles.length - 1) * periodS}s` }}
          />
        ))}
      </g>
    </g>
  );
}

export function ConveyorSprite({
  dir,
  express,
  curve,
}: {
  dir: Direction;
  express: boolean;
  curve?: 'cw' | 'ccw';
}) {
  // #8391: fast and slow belts must read apart at a glance, with the animation
  // off too: an express belt is a cyan-tinted lane with bright rails and DOUBLE
  // chevrons; a plain belt is a dark lane with faint rails and single grey ones.
  const chevronYs = express ? [14, 28, 42] : [23.5, 36.5];
  const color = express ? 'var(--accent)' : '#8ea0c9';
  const period = express ? 14 : 13;
  // Per-instance id: a shared id would make every belt on the board resolve
  // url(#…) to whichever tile rendered first, and break when it unmounts.
  // useId's raw value carries punctuation that isn't URL-fragment safe.
  // Called before the curve branch — hooks must not sit behind a return.
  const clipId = `conveyor-clip${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (curve) {
    return (
      <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
        <g transform={`rotate(${DIR_ANGLE[dir]} 26 26)`}>
          <CurvedConveyor express={express} curve={curve} />
        </g>
      </svg>
    );
  }
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      {/* drawn pointing N, rotated per direction */}
      <g transform={`rotate(${DIR_ANGLE[dir]} 26 26)`}>
        <rect x="10" y="0" width="32" height="52" fill={express ? EXPRESS_LANE : 'rgba(0, 0, 0, 0.22)'} />
        <rect x="7" y="0" width="3" height={52} fill={express ? EXPRESS_RAIL : 'rgba(255, 255, 255, 0.14)'} />
        <rect x="42" y="0" width="3" height={52} fill={express ? EXPRESS_RAIL : 'rgba(255, 255, 255, 0.14)'} />
        {/* Chevron group scrolls upward, clipped to tile */}
        <defs>
          <clipPath id={clipId}>
            <rect x="10" y="0" width="32" height="52" />
          </clipPath>
        </defs>
        <g
          className={`conveyor-chevrons conveyor-${express ? 'express' : 'normal'}`}
          clipPath={`url(#${clipId})`}
          style={{ '--conveyor-period': `${period}px` } as React.CSSProperties}
        >
          {/* One extra stack above and below for the seamless wrap */}
          {[chevronYs[0] - period, ...chevronYs, chevronYs[chevronYs.length - 1] + period].map((y) => (
            <g key={y}>
              <polyline
                points={`16,${y} 26,${y - 8} 36,${y}`}
                fill="none"
                stroke={color}
                strokeWidth={express ? 4 : 3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {express && (
                <polyline
                  points={`16,${y + 5.5} 26,${y - 2.5} 36,${y + 5.5}`}
                  fill="none"
                  stroke={color}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

/** Toothed-ring outline as a polygon: straight flanks are fine at tile size. */
function gearPoints(cx: number, cy: number, rOuter: number, rInner: number, teeth: number): string {
  const pts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const corners: [number, number][] = [
      [a + 0.08 * step, rOuter],
      [a + 0.42 * step, rOuter],
      [a + 0.5 * step, rInner],
      [a + step, rInner],
    ];
    for (const [ang, r] of corners) {
      pts.push(`${(cx + r * Math.sin(ang)).toFixed(2)},${(cy - r * Math.cos(ang)).toFixed(2)}`);
    }
  }
  return pts.join(' ');
}

const GEAR_OUTLINE = gearPoints(26, 26, 23, 17, 8);

/**
 * #8393: the turn direction also rides in the tile's four corners, outside the
 * gear's teeth and clear of a robot standing on it (the centre arrow is
 * drawn over the rim arrows, under the robot's art). One clockwise arc + arrowhead per corner, in the
 * gear's own (clockwise) drawing frame; the CCW gear mirrors the whole group.
 */
const RIM_R = 26.5;
const RIM_ARROWS = [45, 135, 225, 315].map((deg) => {
  const th = (deg * Math.PI) / 180;
  const at = (a: number, r: number): [number, number] => [26 + r * Math.sin(a), 26 - r * Math.cos(a)];
  const [ax, ay] = at(th - 0.26, RIM_R);
  const [bx, by] = at(th + 0.0, RIM_R);
  // Arrowhead at the clockwise end: tip ahead of b along the tangent.
  const t: [number, number] = [Math.cos(th), Math.sin(th)];
  const n: [number, number] = [-t[1], t[0]];
  const tip: [number, number] = [bx + 5.5 * t[0], by + 5.5 * t[1]];
  const l: [number, number] = [bx + 4.2 * n[0], by + 4.2 * n[1]];
  const r: [number, number] = [bx - 4.2 * n[0], by - 4.2 * n[1]];
  return {
    arc: `M ${ax.toFixed(2)} ${ay.toFixed(2)} A ${RIM_R} ${RIM_R} 0 0 1 ${bx.toFixed(2)} ${by.toFixed(2)}`,
    head: `${tip[0].toFixed(2)},${tip[1].toFixed(2)} ${l[0].toFixed(2)},${l[1].toFixed(2)} ${r[0].toFixed(2)},${r[1].toFixed(2)}`,
  };
});

export function GearSprite({ cw }: { cw: boolean }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      {/* drawn CW; mirrored horizontally for CCW (the gear is symmetric) */}
      <g transform={cw ? undefined : 'matrix(-1 0 0 1 52 0)'}>
        {/* Glow-up 2 (#7970): coloured by turn, as the 3D board's GEAR_TINT is —
            violet = Turn Right (clockwise), amber = Turn Left. */}
        <polygon
          points={GEAR_OUTLINE}
          fill={cw ? '#a07cf6' : '#f2a53a'}
          stroke={cw ? '#5b3fb0' : '#9a6420'}
          strokeWidth="1.5"
        />
        <circle cx="26" cy="26" r="6" fill="rgba(0, 0, 0, 0.45)" />
        {/* 12/15 playtest: the turn arrow was too faint to read. A pale arc and
            head over a dark underlay read on both the violet and the amber. */}
        <path
          d="M 26 14.5 A 11.5 11.5 0 1 1 14.5 26"
          fill="none"
          stroke="rgba(20, 16, 40, 0.75)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <polygon points="14.5,15 8,27.5 21,27.5" fill="rgba(20, 16, 40, 0.75)" stroke="rgba(20, 16, 40, 0.75)" strokeWidth="3" strokeLinejoin="round" />
        <path
          d="M 26 14.5 A 11.5 11.5 0 1 1 14.5 26"
          fill="none"
          stroke="#f6f7fb"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <polygon points="14.5,17 10,26.5 19,26.5" fill="#f6f7fb" />
        {RIM_ARROWS.map((a, i) => (
          <g key={i} data-testid="gear-rim-arrow">
            <path d={a.arc} fill="none" stroke="rgba(20, 16, 40, 0.8)" strokeWidth="5.5" strokeLinecap="round" />
            <polygon points={a.head} fill="rgba(20, 16, 40, 0.8)" stroke="rgba(20, 16, 40, 0.8)" strokeWidth="2" strokeLinejoin="round" />
            <path d={a.arc} fill="none" stroke="#f6f7fb" strokeWidth="3" strokeLinecap="round" />
            <polygon points={a.head} fill="#f6f7fb" />
          </g>
        ))}
      </g>
    </svg>
  );
}

const CHECKPOINT_TICKS: [number, number, number, number][] = [
  [26, 6.5, 26, 2],
  [26, 45.5, 26, 50],
  [6.5, 26, 2, 26],
  [45.5, 26, 50, 26],
];

export function CheckpointSprite({ n }: { n: number }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      {CHECKPOINT_TICKS.map(([x1, y1, x2, y2]) => (
        <line
          key={`${x1},${y1}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke="#43aa8b"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      ))}
      <circle cx="26" cy="26" r="16.5" fill="rgba(67, 170, 139, 0.13)" stroke="#43aa8b" strokeWidth="3" />
      <text
        x="26"
        y="27"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#6fe3bd"
        fontSize="19"
        fontWeight="700"
      >
        {n}
      </text>
    </svg>
  );
}

/**
 * Repair site: an open-end wrench at 45° on a service hatch. Drawn from two
 * strokes (handle + jaw arc) so it stays legible at the 24px mobile tile.
 */
export function WrenchSprite() {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect
        x="8"
        y="8"
        width="36"
        height="36"
        rx="7"
        fill="rgba(111, 227, 189, 0.07)"
        stroke="#43aa8b"
        strokeWidth="2"
        strokeDasharray="6 4"
      />
      <g transform="rotate(45 26 26)">
        {/* handle */}
        <rect x="22.5" y="16" width="7" height="24" rx="3" fill="#8ea0c9" />
        {/* head: a ring with the jaw notched out of the top */}
        <circle cx="26" cy="14.5" r="7.5" fill="#8ea0c9" />
        <rect x="22.6" y="4" width="6.8" height="12" fill="var(--panel, #1f2230)" />
        <circle cx="26" cy="41" r="4.6" fill="#8ea0c9" />
      </g>
    </svg>
  );
}

const SPAWN_BOLTS: [number, number][] = [
  [14, 14],
  [38, 14],
  [14, 38],
  [38, 38],
];

export function SpawnSprite({ n }: { n: number }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <rect
        x="9"
        y="9"
        width="34"
        height="34"
        rx="6"
        fill="rgba(255, 255, 255, 0.03)"
        stroke="var(--line)"
        strokeWidth="2"
        strokeDasharray="5 4"
      />
      {SPAWN_BOLTS.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r="1.7" fill="var(--text-dim)" opacity="0.55" />
      ))}
      <text
        x="26"
        y="27"
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--text-dim)"
        fontSize="14"
        fontWeight="600"
      >
        {n}
      </text>
    </svg>
  );
}

/**
 * Robot chassis, rendered in Blender and baked to a transparent PNG.
 * See scripts/blender/robots.py; regenerate with `npm run art`.
 *
 * Each seat is its OWN Astra bot (#8197) as well as its own colour -- Rollo,
 * Grudge, Tack, Slip, Sprig, Zephyr -- so the six are told apart by
 * silhouette, which is the only cue that survives the 24px mobile tile.
 * Rendered from the 3D modules by `npm run art`; colour is baked in, so there
 * is no `--seat` custom property here.
 *
 * All face N in the image; facing rotation is CSS on .robot-body. The
 * contact shadow deliberately is NOT baked in -- it lives on the
 * non-rotating .robot wrapper so it can't swing around as the robot turns.
 */
export function RobotSprite({ colour = 0 }: { colour?: number }) {
  return <img className="sprite" src={`/robots/robot-${colour % 6}.png`} alt="" aria-hidden="true" />;
}

/**
 * Wall-mounted pusher piston: housing on the mounted edge, hazard-striped
 * plate poised to shove, register numbers ("1 3 5" / "2 4") on the housing.
 * Drawn pushing N (housing on the S edge) and rotated to `facing`; odd and
 * even variants are told apart by plate colour as well as the numbers.
 */
export function PusherSprite({ facing, registers }: { facing: Direction; registers: number[] }) {
  const odd = registers.includes(1);
  const plate = odd ? '#e0b341' : '#8ea0c9';
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <g transform={`rotate(${DIR_ANGLE[facing]} 26 26)`}>
        {/* piston rods, retracted against the housing */}
        <rect x="14.5" y="36" width="5" height="9" fill="#2c3145" />
        <rect x="32.5" y="36" width="5" height="9" fill="#2c3145" />
        {/* plate with hazard chevrons */}
        <rect x="8" y="30" width="36" height="7" rx="2" fill={plate} />
        {[14, 24, 34].map((x) => (
          <path
            key={x}
            d={`M ${x} 37 l 5 -7`}
            stroke="rgba(0, 0, 0, 0.4)"
            strokeWidth="3.5"
          />
        ))}
        {/* housing on the mounted wall, numbers readable on its face */}
        <rect x="6" y="43" width="40" height="9" rx="2" fill="#4a5069" />
        <text
          x="26"
          y="47.8"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#dde3f2"
          fontSize="8"
          fontWeight="700"
          letterSpacing="2"
        >
          {registers.join(' ')}
        </text>
      </g>
    </svg>
  );
}

/** Wall-mounted laser barrel, drawn firing E and rotated to the facing. */
const EMITTER_ANGLE: Record<Direction, number> = { E: 0, S: 90, W: 180, N: 270 };

export function EmitterSprite({ facing }: { facing: Direction }) {
  return (
    <svg className="sprite" viewBox="0 0 52 52" aria-hidden="true">
      <g transform={`rotate(${EMITTER_ANGLE[facing]} 26 26)`}>
        <rect x="0" y="12" width="9" height="28" rx="2" fill="#4a5069" />
        <rect x="7" y="19" width="26" height="14" rx="5" fill="#7d3436" />
        <rect x="30" y="22" width="12" height="8" rx="2" fill="var(--danger)" />
        <circle cx="43" cy="26" r="5" fill="var(--danger)" />
      </g>
    </svg>
  );
}
