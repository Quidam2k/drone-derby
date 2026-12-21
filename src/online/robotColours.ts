// The six classic robots a player can rank (#8411). Index = the colour index
// every renderer uses (--player-N, SEAT_COLORS[N], /robots/robot-N.png, the
// Astra bot N), so a robot's look is one number end to end. The id is what a
// player's ranking stores, so it reads in the database and logs.

export const ROBOT_COLOURS = [
  { id: 'red', name: 'Red', bot: 'Rollo' },
  { id: 'yellow', name: 'Yellow', bot: 'Grudge' },
  { id: 'green', name: 'Green', bot: 'Tack' },
  { id: 'purple', name: 'Purple', bot: 'Slip' },
  { id: 'silver', name: 'Silver', bot: 'Sprig' },
  { id: 'blue', name: 'Blue', bot: 'Zephyr' },
] as const;

export type ColourId = (typeof ROBOT_COLOURS)[number]['id'];

export const COLOUR_IDS: readonly ColourId[] = ROBOT_COLOURS.map((c) => c.id);

export function isColourId(id: unknown): id is ColourId {
  return typeof id === 'string' && (COLOUR_IDS as readonly string[]).includes(id);
}

/** The colour index of a colour id; -1 when it is not one. */
export function colourIndex(id: string | null | undefined): number {
  return id ? (COLOUR_IDS as readonly string[]).indexOf(id) : -1;
}

/**
 * The colour a robot is drawn in: the one it was dealt, else its seat (every
 * game from before #8411, hot-seat, saved replays). Renderers call this, never
 * index a palette by seat directly.
 */
export function colourOf(robot: { colour?: number } | null | undefined, seat: number): number {
  return robot?.colour ?? seat;
}
