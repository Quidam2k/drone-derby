// Custom board persistence (level editor "Save online") and the public
// gallery. Boards are gated server-side by the same pure validators the
// editors use live, through checkSavedBoard — only playable boards get saved
// or published. Editing stays creator-only; published boards are readable
// (and playable) by everyone via gallery/createGame.
//
// Classic boards and Hedgerow Hustle courses share this table; a row's
// `gameKind` ('hex', absent = classic) says which. Every read takes the kind
// it wants (absent = classic) and only ever returns rows of that kind, so the
// classic editor, gallery and lobby never see a hex course, and the reverse.

import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { getAuthUserId } from '@convex-dev/auth/server';
import { requireUserId } from './helpers';
import type { BoardDef } from '../src/engine';
import type { HexBoardDef } from '../src/hex/engine';
import { BOARD_NAME_MAX_LENGTH, boardKindOf, checkSavedBoard } from '../src/online/boardKinds';
import type { BoardKind } from '../src/online/boardKinds';

const MAX_BOARDS_PER_USER = 50;

const gameKindArg = v.optional(v.literal('hex'));
const kindArg = (gameKind: 'hex' | undefined): BoardKind => (gameKind === 'hex' ? 'hex' : 'classic');

/** Insert a new board, or update one of the caller's own when boardId given. */
export const save = mutation({
  args: {
    boardId: v.optional(v.id('boards')),
    board: v.any(),
    /** Which editor is saving; absent = classic. An update must match the row. */
    gameKind: gameKindArg,
    /** Fork attribution, honored on insert only — a fork is always a new row. */
    forkedFrom: v.optional(v.object({ name: v.string(), authorName: v.string() })),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const kind = kindArg(args.gameKind);

    const refusal = checkSavedBoard(kind, args.board);
    if (refusal) throw new Error(refusal);
    const board = args.board as { name: string };
    const name = board.name.trim();
    board.name = name;

    if (args.boardId) {
      const existing = await ctx.db.get(args.boardId);
      // A hex save never overwrites a classic row, nor the reverse.
      if (!existing || existing.createdBy !== userId || boardKindOf(existing) !== kind) {
        throw new Error('Board not found');
      }
      await ctx.db.patch(args.boardId, { name, board, updatedAt: Date.now() });
      return { boardId: args.boardId };
    }

    // Per kind: each editor only lists (and so can only free) its own kind.
    const mine = (
      await ctx.db
        .query('boards')
        .withIndex('by_creator', (q) => q.eq('createdBy', userId))
        .collect()
    ).filter((b) => boardKindOf(b) === kind);
    if (mine.length >= MAX_BOARDS_PER_USER) {
      throw new Error(`Board limit reached (${MAX_BOARDS_PER_USER}) — delete an old one first`);
    }

    const boardId = await ctx.db.insert('boards', {
      name,
      createdBy: userId,
      board,
      updatedAt: Date.now(),
      forkedFrom: args.forkedFrom,
      ...(kind === 'hex' ? { gameKind: 'hex' as const } : {}),
    });
    return { boardId };
  },
});

/** Share a board in the gallery. Re-runs validation; re-publish updates the byline. */
export const publish = mutation({
  args: { boardId: v.id('boards'), authorName: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const doc = await ctx.db.get(args.boardId);
    if (!doc || doc.createdBy !== userId) throw new Error('Board not found');

    const authorName = args.authorName.trim();
    if (authorName.length === 0 || authorName.length > BOARD_NAME_MAX_LENGTH) {
      throw new Error(`Author name must be 1–${BOARD_NAME_MAX_LENGTH} characters`);
    }

    const refusal = checkSavedBoard(boardKindOf(doc), doc.board);
    if (refusal) throw new Error(refusal);

    await ctx.db.patch(args.boardId, { publishedAt: Date.now(), authorName });
  },
});

export const unpublish = mutation({
  args: { boardId: v.id('boards') },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const doc = await ctx.db.get(args.boardId);
    if (!doc || doc.createdBy !== userId) throw new Error('Board not found');
    await ctx.db.patch(args.boardId, { publishedAt: undefined, authorName: undefined });
  },
});

export const remove = mutation({
  args: { boardId: v.id('boards') },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const board = await ctx.db.get(args.boardId);
    if (!board || board.createdBy !== userId) throw new Error('Board not found');
    await ctx.db.delete(args.boardId);
  },
});

/**
 * The caller's boards of one kind (with defs for picker thumbnails),
 * newest-edited first. Classic rows carry width/height; hex rows don't.
 */
export const myBoards = query({
  args: { gameKind: gameKindArg },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const kind = kindArg(args.gameKind);
    const boards = (
      await ctx.db
        .query('boards')
        .withIndex('by_creator', (q) => q.eq('createdBy', userId))
        .collect()
    ).filter((b) => boardKindOf(b) === kind);
    return boards
      .map((b) => {
        const common = {
          boardId: b._id,
          name: b.name,
          updatedAt: b.updatedAt,
          publishedAt: b.publishedAt ?? null,
        };
        if (kind === 'hex') return { ...common, board: b.board as HexBoardDef };
        const def = b.board as BoardDef;
        return { ...common, width: def.width, height: def.height, board: def };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

/** Full def of one of the caller's own boards of this kind; null if missing/foreign/other kind. */
export const get = query({
  args: { boardId: v.id('boards'), gameKind: gameKindArg },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const board = await ctx.db.get(args.boardId);
    if (!board || board.createdBy !== userId || boardKindOf(board) !== kindArg(args.gameKind)) {
      return null;
    }
    return {
      boardId: board._id,
      name: board.name,
      board: board.board as BoardDef,
      publishedAt: board.publishedAt ?? null,
    };
  },
});

/** Published boards of one kind for the gallery, newest-first. Signed-in only. */
export const gallery = query({
  args: { gameKind: gameKindArg },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const published = await ctx.db
      .query('boards')
      .withIndex('by_publishedAt', (q) => q.gt('publishedAt', 0))
      .order('desc')
      // Before take(), so published hex courses never crowd classic boards out.
      .filter((q) => q.eq(q.field('gameKind'), args.gameKind))
      .take(50);
    return published.map((b) => ({
      boardId: b._id,
      name: b.name,
      board: b.board as BoardDef,
      authorName: b.authorName ?? '',
      publishedAt: b.publishedAt as number,
      mine: b.createdBy === userId,
      forkedFrom: b.forkedFrom ?? null,
    }));
  },
});
