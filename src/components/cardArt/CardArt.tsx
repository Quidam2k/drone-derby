// Shared SVG card picture for both games (glow-up G2, #7555). Colour comes
// from CSS via data-family; see .card-face in index.css.
import type { JSX } from 'react';

export type CardMotion =
  | { kind: 'forward'; steps: 1 | 2 | 3 }
  | { kind: 'back' }
  | { kind: 'turn'; degrees: number };

export type CardFamily = 'move' | 'back' | 'left' | 'right' | 'around';

const STROKE_WIDTH = 4.5;

const FORWARD_CHEVRONS = {
  1: { halfWidth: 12, halfHeight: 6, spacing: 0 },
  2: { halfWidth: 12, halfHeight: 5, spacing: 13 },
  3: { halfWidth: 11, halfHeight: 4, spacing: 11 },
};

export function cardFamily(m: CardMotion): CardFamily {
  switch (m.kind) {
    case 'forward':
      return 'move';
    case 'back':
      return 'back';
    case 'turn':
      if (Math.abs(m.degrees) >= 180) return 'around';
      return m.degrees < 0 ? 'left' : 'right';
  }
}

export function turnPath(degrees: number): { d: string; head: string } {
  const direction = degrees < 0 ? -1 : 1;
  const sweep = Math.abs(degrees);
  const angle = (sweep * Math.PI) / 180;

  // Calculate a right turn in screen coordinates, then reflect x for a left turn.
  const tangentX = Math.sin(angle);
  const tangentY = -Math.cos(angle);
  const tipLength = 5;
  const baseInset = 2.5;
  const halfHeadWidth = 4.5;

  // Tighten wider turns so the arrowhead and stroke fit beside the centered stem.
  const headReach = Math.max(
    tipLength * tangentX,
    -baseInset * tangentX + halfHeadWidth * Math.abs(tangentY),
  );
  const arcOffset = 1 - Math.cos(angle);
  const radius = Math.min(
    12,
    (20 - Math.max(headReach, STROKE_WIDTH / 2)) / arcOffset,
  );

  const endX = radius * arcOffset;
  const endY = 25 - radius * tangentX;
  const baseX = endX - baseInset * tangentX;
  const baseY = endY - baseInset * tangentY;
  const sideX = -halfHeadWidth * tangentY;
  const sideY = halfHeadWidth * tangentX;
  const point = (x: number, y: number) => `${24 + direction * x} ${y}`;

  const tip = point(endX + tipLength * tangentX, endY + tipLength * tangentY);
  const baseA = point(baseX + sideX, baseY + sideY);
  const baseB = point(baseX - sideX, baseY - sideY);

  return {
    d: `M 24 40 L 24 25 A ${radius} ${radius} 0 ${sweep > 180 ? 1 : 0} ${direction > 0 ? 1 : 0} ${point(endX, endY)}`,
    head: `M ${tip} L ${baseA} L ${baseB} Z`,
  };
}

export function CardArt({
  motion,
  size = 48,
  className,
}: {
  motion: CardMotion;
  size?: number;
  className?: string;
}): JSX.Element {
  let art: JSX.Element;

  switch (motion.kind) {
    case 'forward': {
      const { steps } = motion;
      const { halfWidth, halfHeight, spacing } = FORWARD_CHEVRONS[steps];
      const d = Array.from({ length: steps }, (_, index) => {
        const centerY = 24 + (index - (steps - 1) / 2) * spacing;
        const bottomY = centerY + halfHeight;
        return `M ${24 - halfWidth} ${bottomY} L 24 ${centerY - halfHeight} L ${24 + halfWidth} ${bottomY}`;
      }).join(' ');

      art = <path d={d} stroke="currentColor" />;
      break;
    }
    case 'back':
      art = <path d="M 24 11 V 17 M 13 24 L 24 35 L 35 24" stroke="currentColor" />;
      break;
    case 'turn': {
      const { d, head } = turnPath(motion.degrees);
      art = (
        <>
          <path d={d} stroke="currentColor" />
          <path d={head} fill="currentColor" />
        </>
      );
      break;
    }
  }

  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={`card-art ${className ?? ''}`.trim()}
      data-family={cardFamily(motion)}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={STROKE_WIDTH}
    >
      {art}
    </svg>
  );
}
