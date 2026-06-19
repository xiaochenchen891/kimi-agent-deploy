import { z } from "zod";
import { createRouter, authedQuery } from "../middleware";
import { getDb } from "../queries/connection";
import { userPositions } from "@db/schema";
import { eq } from "drizzle-orm";

export const positionRouter = createRouter({
  // Get saved positions for the current user
  getPositions: authedQuery.query(async ({ ctx }) => {
    const userKey = String(ctx.user.id);
    const db = getDb();
    const rows = await db
      .select()
      .from(userPositions)
      .where(eq(userPositions.userKey, userKey));

    if (rows.length === 0) {
      // 不再返回硬编码默认仓位，避免给用户展示未真实配置的示例数据
      return { exists: false, positions: [] };
    }

    return {
      exists: true,
      positions: rows.map(r => ({
        ticker: r.ticker,
        name: r.name,
        percentage: r.percentage,
      })),
    };
  }),

  // Save positions for the current user
  savePositions: authedQuery
    .input(
      z.object({
        positions: z.array(
          z.object({
            ticker: z.string(),
            name: z.string(),
            percentage: z.number().min(0).max(100),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userKey = String(ctx.user.id);
      const db = getDb();

      // Delete existing positions for this user
      await db.delete(userPositions).where(eq(userPositions.userKey, userKey));

      // Insert new positions
      for (const p of input.positions) {
        await db.insert(userPositions).values({
          userKey,
          ticker: p.ticker,
          name: p.name,
          percentage: p.percentage,
        });
      }

      return { success: true, saved: input.positions.length };
    }),

  // Reset to defaults for the current user
  resetPositions: authedQuery.mutation(async ({ ctx }) => {
    const userKey = String(ctx.user.id);
    const db = getDb();
    await db.delete(userPositions).where(eq(userPositions.userKey, userKey));
    return { success: true };
  }),
});
