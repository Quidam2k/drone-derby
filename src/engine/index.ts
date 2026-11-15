// Public engine API. Pure and dependency-free; shared verbatim between the
// client (hot-seat, previews, replay) and Convex functions (authoritative
// turn execution). Never import DOM, IO, Date.now, or Math.random here.

export * from './types';
export type { EngineEvent, EventLog } from './events';

export { createGame, STARTING_LIVES } from './setup';
export {
  executeTurn,
  isGameOver,
  RESPAWN_DAMAGE,
  ROBOT_LASER_STRENGTH,
  type TurnChoices,
  type TurnResult,
} from './execute';
export {
  autoFillProgram,
  buildDeck,
  dealHands,
  drawCards,
  handSize,
  isRegisterLocked,
  lockedRegisterCount,
} from './deck';
export { createRng, shuffle, type Rng } from './rng';
export { previewPoses, previewProgram } from './preview';
export type { GhostPose } from './preview';
export {
  countCheckpoints,
  DIR_VECTORS,
  flagAt,
  DIRECTIONS,
  emptyBoard,
  inBounds,
  NO_FLAG_KINDS,
  opposite,
  rotate,
  samePos,
  setTile,
  spawnPos,
  step,
  tileAt,
  wallBlocked,
} from './board';
export {
  BUILTIN_BOARDS,
  buildGridBoard,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  PART_BOARDS,
  provingGrounds,
  spinCycle,
} from './boards';
export { applyFlagPlacements, checkpointPositions } from './placement';
export { composeBoards, composeGrid } from './compose';
export {
  MAX_BOARD_SIZE,
  MAX_COMPOSED_SIZE,
  MAX_SPAWNS,
  MIN_BOARD_SIZE,
  MIN_SPAWNS,
  validateBoard,
  type BoardValidation,
} from './validate';
