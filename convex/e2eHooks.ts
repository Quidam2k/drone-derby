// Internal-only shortcuts for the headless e2e scripts (scripts/e2e/). Not
// callable from any browser: internal functions run only from the dashboard or
// `npx convex run`, which needs the deploy key. Point them at the DEV
// deployment only.

import { v } from 'convex/values';
import { internalMutation } from './_generated/server';

/**
 * End an active game now, first seat the winner, so the game-over screens
 * (and "Play again", #8397) can be tested without racing a robot to every
 * flag. `npx convex run e2eHooks:finishGame '{"inviteCode":"abc234"}'`
 */
export const finishGame = internalMutation({
  args: { inviteCode: v.string() },
  handler: async (ctx, args) => {
    const game = await ctx.db
      .query('games')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', args.inviteCode.toLowerCase().trim()))
      .unique();
    if (!game || game.status !== 'active') throw new Error('No active game for that code');
    const first = (await ctx.db
      .query('players')
      .withIndex('by_game', (q) => q.eq('gameId', game._id))
      .collect()).sort((a, b) => a.seat - b.seat)[0];
    const winner = first?.name ?? null;
    const state = game.state as { winner?: string | null } | undefined;
    await ctx.db.patch(game._id, {
      status: 'finished',
      winner,
      ...(state ? { state: { ...state, winner } } : {}),
      turnDeadline: undefined,
    });
  },
});
