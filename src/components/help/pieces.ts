// The board pieces a player can meet, as one text table shared by every
// place that explains them: the DOM tiles' hover titles, the "What's on this
// board?" legend under both games' boards, and the hex SVG board's titles.
// Wording is neutral ("you", "space", "a step") so the same line is true in
// Drone Derby (squares, 90°) and Hedgerow Hustle (hexes, 60°/120°).
// Pure data — no React — so it is unit-testable and engine-agnostic.

/** Every piece the legend can list, in the order it lists them. */
export const PIECE_ORDER = [
  'checkpoint',
  'wrench',
  'spawn',
  'conveyor',
  'express',
  'gear',
  'pit',
  'drain',
  'trapdoor',
  'laser',
  'pusher',
  'crusher',
  'flamer',
  'radiation',
  'waste',
  'portal',
  'teleporter',
  'repulsor',
  'oil',
  'water',
  'whirlpool',
  'wall',
  'oneWay',
] as const;

export type PieceKey = (typeof PIECE_ORDER)[number];

/**
 * One line per piece: name, then what it does to you. The flag line is the
 * engine's rule exactly (touchCheckpoints runs after each register's moves
 * and board elements, and claims only flag `checkpoints + 1`) — rulesText.test
 * pins that behaviour so the words can't drift from it.
 */
export const PIECE_TIP: Record<PieceKey, string> = {
  checkpoint:
    'Flag: end a register ON the next flag, in number order, to claim it — passing over it mid-move does not count. Any flag you stop on becomes your respawn point.',
  wrench: 'Wrench (not a flag): end the turn here to repair 1 damage. It also becomes your respawn point, but it is not one of the flags you race to.',
  spawn: 'Start square: where you begin, and your respawn point until you stop on a flag or wrench.',
  conveyor: 'Belt: carries you 1 space every register, after the cards. Carried onto a belt that turns — a curve, or one joining from the side — you turn with it.',
  express: 'Express belt: the fast belt, carries you 2 spaces every register (a plain belt carries 1).',
  gear: 'Gear: turns you on the spot every register, after the belts.',
  pit: 'Pit: fall in — walking, pushed or carried — and you lose a life.',
  drain: 'Drain: a pit with a grate on it. Still a pit.',
  trapdoor: 'Trap door: opens into a pit on the registers printed on it.',
  laser: 'Board laser: fires every register; the first one in its line takes the damage.',
  pusher: 'Pusher: shoves you 1 space on the registers printed on it.',
  crusher: 'Crusher: destroys whoever is under it on the registers printed on it.',
  flamer: 'Flamer: live on its printed registers — moving through, turning on or ending a register on it burns 1 damage.',
  radiation: 'Radiation: end the turn here and take 1 damage.',
  waste: 'Toxic waste: end any register here and take 1 damage.',
  portal: 'Portal: step in and come out of the same-colour twin, still moving.',
  teleporter:
    'Teleporter: play a move card while standing here and you jump the card\'s spaces + 2, straight ahead, over whatever is between (Move 1 lands 3 on; Back Up jumps 2 forward). A robot on the landing square cancels the jump.',
  repulsor: 'Repulsor: a move card that runs into it bounces you straight back as many squares as the card says (Move 2 = 2 back), and the rest of that move is lost.',
  oil: 'Oil: end a move card here and you slide on, the same way.',
  water: 'Water: a move card started here goes 1 space less. An arrow is a current that carries you like a belt.',
  whirlpool: 'Whirlpool: turns you like a gear, and ending a register here costs 1 damage.',
  wall: 'Wall: blocks moves, pushes, belts and lasers.',
  oneWay: 'One-way wall: blocks crossing in one direction only.',
};

/**
 * A virtual robot (#8405): respawned onto a square another robot holds. Shown
 * on its sprite in both games.
 */
export const VIRTUAL_TIP =
  'Virtual: came back on a shared start square. Other robots pass through it — no pushing, blocking or shooting — until it starts a turn alone.';

/** The short name, i.e. the tip up to its colon. */
export function pieceName(key: PieceKey): string {
  return PIECE_TIP[key].split(':')[0];
}

/** The piece key a tile kind stands for (floor has none). */
export function tilePiece(tile: { kind: string; express?: boolean; style?: string }): PieceKey | null {
  switch (tile.kind) {
    case 'floor':
      return null;
    case 'conveyor':
      return tile.express ? 'express' : 'conveyor';
    case 'pit':
      return tile.style === 'drain' ? 'drain' : 'pit';
    default:
      return (PIECE_ORDER as readonly string[]).includes(tile.kind) ? (tile.kind as PieceKey) : null;
  }
}

export type PhaseKind = 'trapdoor' | 'pusher' | 'crusher' | 'flamer';

/** "register 3", "registers 2 and 4", "registers 1, 3 and 5", "every register". */
export function registersPhrase(registers: number[]): string {
  const rs = [...new Set(registers)].sort((a, b) => a - b);
  if (rs.length === 5 && rs[0] === 1 && rs[4] === 5) return 'every register';
  if (rs.length === 1) return `register ${rs[0]}`;
  return `registers ${rs.slice(0, -1).join(', ')} and ${rs[rs.length - 1]}`;
}

/** The compact badge printed on the piece: "2·4". */
export function registersBadge(registers: number[]): string {
  return [...new Set(registers)].sort((a, b) => a - b).join('·');
}

/**
 * The tooltip line for a phase-timed piece, naming its exact registers:
 * "Pusher: shoves you 1 space on registers 2 and 4."
 */
export function phaseText(kind: PhaseKind, registers: number[]): string {
  const phrase = registersPhrase(registers);
  return PIECE_TIP[kind]
    .replace('the registers printed on it', phrase)
    .replace('its printed registers', phrase);
}

/** Hover text for one tile: its piece's tip, with the flag/start number in it. */
export function tileTitle(tile: {
  kind: string;
  express?: boolean;
  style?: string;
  n?: number;
  registers?: number[];
}): string | undefined {
  const k = tilePiece(tile);
  if (!k) return undefined;
  if (k === 'trapdoor' && tile.registers) return phaseText(k, tile.registers);
  const tip = PIECE_TIP[k];
  return tile.n !== undefined ? tip.replace(':', ` ${tile.n}:`) : tip;
}

/** The fields of either game's board that put pieces on it. */
export interface PieceSource {
  tiles: Iterable<{ kind: string; express?: boolean; style?: string }>;
  walls: readonly { oneWay?: 'in' | 'out' }[];
  lasers?: readonly unknown[];
  pushers?: readonly unknown[];
  crushers?: readonly unknown[];
  flamers?: readonly unknown[];
  flags?: readonly unknown[];
}

/** The pieces actually on this board, in legend order. */
export function piecesOn(board: PieceSource): PieceKey[] {
  const found = new Set<PieceKey>();
  for (const t of board.tiles) {
    const k = tilePiece(t);
    if (k) found.add(k);
  }
  for (const w of board.walls) found.add(w.oneWay ? 'oneWay' : 'wall');
  if (board.lasers?.length) found.add('laser');
  if (board.pushers?.length) found.add('pusher');
  if (board.crushers?.length) found.add('crusher');
  if (board.flamers?.length) found.add('flamer');
  if (board.flags?.length) found.add('checkpoint');
  return PIECE_ORDER.filter((k) => found.has(k));
}
