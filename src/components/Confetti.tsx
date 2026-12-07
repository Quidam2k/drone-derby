/*
 * Game-over celebration (glow-up G4, ask #7555).
 * Decoration only. */
import { useMemo, type CSSProperties } from 'react';
import './confetti.css';

export type Piece = {
  left: number;
  delay: number;
  duration: number;
  drift: number;
  rot: number;
  spin: number;
  w: number;
  h: number;
  color: string;
};

const DEFAULT_COLORS: [string, ...string[]] = [
  '#ff5a5f', '#ffc145', '#4fd1c5', '#5aa9ff', '#b57bff', '#ff7ac6', '#9be564',
];

function mulberry32(seed: number) {
  let state = seed | 0;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

export function confettiPieces(seed: number, count: number, colors: string[]): Piece[] {
  const random = mulberry32(seed);
  const palette = colors.length ? colors : DEFAULT_COLORS;

  return Array.from({ length: count }, () => ({
    left: random() * 100,
    delay: random() * 1.2,
    duration: 2.6 + random() * 1.6,
    drift: random() * 120 - 60,
    rot: random() * 360,
    spin: 360 + random() * 720,
    w: 6 + random() * 5,
    h: 10 + random() * 6,
    color: palette[Math.floor(random() * palette.length)] ?? DEFAULT_COLORS[0],
  }));
}

export function Confetti({
  seed = 1,
  count = 70,
  colors = DEFAULT_COLORS,
}: {
  seed?: number;
  count?: number;
  colors?: string[];
}) {
  const pieces = useMemo(() => confettiPieces(seed, count, colors), [seed, count, colors]);

  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((piece, index) => (
        <span
          key={index}
          className="confetti-piece"
          style={{
            left: `${piece.left}%`,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.duration}s`,
            '--drift': `${piece.drift}px`,
            '--rot': `${piece.rot}deg`,
            '--spin': `${piece.spin}deg`,
            width: `${piece.w}px`,
            height: `${piece.h}px`,
            backgroundColor: piece.color,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}
