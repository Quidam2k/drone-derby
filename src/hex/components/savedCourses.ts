// Saved Hedgerow Hustle courses (hex rows of the Convex `boards` table) as
// course-picker entries. Their picker key is `custom:<boardId>`, which the
// online create card turns back into `createGame({ boardId })`.

import type { HexBoardDef } from '../engine';
import type { ExtraCourse } from './HexCoursePicker';

export const CUSTOM_COURSE_PREFIX = 'custom:';

/** The boardId inside a `custom:<boardId>` picker key, or null for any other key. */
export function customCourseId(key: string): string | null {
  return key.startsWith(CUSTOM_COURSE_PREFIX) ? key.slice(CUSTOM_COURSE_PREFIX.length) : null;
}

/** `boards.myBoards({ gameKind: 'hex' })` rows (undefined while loading) as picker entries. */
export function savedCourseOptions(
  rows: readonly { boardId: string; board: unknown }[] | undefined,
): ExtraCourse[] {
  return (rows ?? []).map((r) => ({
    key: `${CUSTOM_COURSE_PREFIX}${r.boardId}`,
    board: r.board as HexBoardDef,
    badge: 'mine',
  }));
}
