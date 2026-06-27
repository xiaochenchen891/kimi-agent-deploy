import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { createRouter, authedQuery } from "../middleware";
import { getDb } from "../queries/connection";
import * as schema from "@db/schema";
import { normalizeTicker } from "../lib/ticker";

export const userStocksRouter = createRouter({
  // List all stocks for the current user
  list: authedQuery.query(async ({ ctx }) => {
    const userId = ctx.user.id;
    const stocks = await getDb()
      .select()
      .from(schema.userStocks)
      .where(eq(schema.userStocks.userId, userId));
    // Normalize legacy tickers on the way out and de-duplicate by ticker
    const seen = new Set<string>();
    return stocks
      .map(s => ({ ...s, ticker: normalizeTicker(s.ticker) }))
      .filter(s => {
        if (seen.has(s.ticker)) return false;
        seen.add(s.ticker);
        return true;
      });
  }),

  // Add a stock to user's watchlist
  add: authedQuery
    .input(
      z.object({
        ticker: z.string().min(1).max(20),
        name: z.string().min(1).max(50),
        sector: z.string().max(30).optional(),
        stockData: z.string().optional(),
        positionPct: z.number().int().min(0).max(100).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const ticker = normalizeTicker(input.ticker);

      // Check if stock already exists for this user
      const existing = await getDb()
        .select()
        .from(schema.userStocks)
        .where(
          and(
            eq(schema.userStocks.userId, userId),
            eq(schema.userStocks.ticker, ticker)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        // Update existing：未传 positionPct 时不覆盖已有仓位
        const updateData: Partial<typeof schema.userStocks.$inferInsert> = {
          name: input.name,
          sector: input.sector || existing[0].sector,
          stockData: input.stockData || existing[0].stockData,
          updatedAt: new Date(),
        };
        if (input.positionPct !== undefined) {
          updateData.positionPct = input.positionPct;
        }
        await getDb()
          .update(schema.userStocks)
          .set(updateData)
          .where(eq(schema.userStocks.id, existing[0].id));
        return { ...existing[0], ...input, ticker, updatedAt: new Date() };
      }

      // Insert new：未传 positionPct 时默认 0
      await getDb().insert(schema.userStocks).values({
        userId,
        ticker,
        name: input.name,
        sector: input.sector,
        stockData: input.stockData,
        positionPct: input.positionPct ?? 0,
      });

      const inserted = await getDb()
        .select()
        .from(schema.userStocks)
        .where(
          and(
            eq(schema.userStocks.userId, userId),
            eq(schema.userStocks.ticker, ticker)
          )
        )
        .limit(1);

      return inserted[0];
    }),

  // Remove a stock from user's watchlist
  remove: authedQuery
    .input(z.object({ ticker: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const ticker = normalizeTicker(input.ticker);
      await getDb()
        .delete(schema.userStocks)
        .where(
          and(
            eq(schema.userStocks.userId, userId),
            eq(schema.userStocks.ticker, ticker)
          )
        );
      return { success: true };
    }),

  // Update stock data (price history, indicators, etc.)
  updateData: authedQuery
    .input(
      z.object({
        ticker: z.string().min(1),
        stockData: z.string(),
        positionPct: z.number().int().min(0).max(100).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const ticker = normalizeTicker(input.ticker);
      const updateData: Partial<typeof schema.userStocks.$inferInsert> = {
        stockData: input.stockData,
        updatedAt: new Date(),
      };
      if (input.positionPct !== undefined) {
        updateData.positionPct = input.positionPct;
      }

      await getDb()
        .update(schema.userStocks)
        .set(updateData)
        .where(
          and(
            eq(schema.userStocks.userId, userId),
            eq(schema.userStocks.ticker, ticker)
          )
        );
      return { success: true };
    }),

  // Get a single stock
  get: authedQuery
    .input(z.object({ ticker: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const ticker = normalizeTicker(input.ticker);
      const stocks = await getDb()
        .select()
        .from(schema.userStocks)
        .where(
          and(
            eq(schema.userStocks.userId, userId),
            eq(schema.userStocks.ticker, ticker)
          )
        )
        .limit(1);
      return stocks[0] || null;
    }),
});
