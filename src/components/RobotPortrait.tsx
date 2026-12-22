// A seat robot's three-quarter portrait (#8435), rendered by `npm run art`.
// The flat board draws /robots/robot-N.png instead: that one is seen from above.
// Decoration beside a name, so it is hidden from screen readers.

export function RobotPortrait({ colour, className = '' }: { colour: number; className?: string }) {
  return (
    <img
      className={`robot-portrait ${className}`.trim()}
      src={`/robots/portrait-${colour % 6}.webp`}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}
