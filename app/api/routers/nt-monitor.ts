import { z } from "zod";
import { createRouter, publicQuery, authedQuery } from "../middleware";
import { getDb } from "../queries/connection";
import { stocks, nationalTeamHolders, holderChanges, alerts } from "@db/schema";
import { eq, desc, and } from "drizzle-orm";

export const ntMonitorRouter = createRouter({
  // Get all tracked stocks
  listStocks: authedQuery.query(async () => {
    const db = getDb();
    const allStocks = await db.select().from(stocks);
    return allStocks;
  }),

  // Get holder info for a stock
  getHolders: authedQuery
    .input(z.object({ stockId: z.number() }))
    .query(async ({ input }) => {
      const db = getDb();
      const stock = await db.select().from(stocks).where(eq(stocks.id, input.stockId)).limit(1);
      if (stock.length === 0) return null;

      const holders = await db
        .select()
        .from(nationalTeamHolders)
        .where(eq(nationalTeamHolders.stockId, input.stockId))
        .orderBy(desc(nationalTeamHolders.heldRatio));

      // National team total
      const ntHolders = holders.filter((h) => h.isNationalTeam);
      const ntTotalShares = ntHolders.reduce((s, h) => s + (Number(h.heldNum) || 0), 0);
      const ntTotalRatio = ntHolders.reduce((s, h) => s + (Number(h.heldRatio) || 0), 0);

      return {
        stock: stock[0],
        nationalTeamRatio: ntTotalRatio,
        nationalTeamShares: ntTotalShares,
        holders,
      };
    }),

  // Get changes for a stock
  getChanges: authedQuery
    .input(z.object({ stockId: z.number().optional() }))
    .query(async ({ input }) => {
      const db = getDb();

      let changes;
      if (input.stockId) {
        changes = await db
          .select()
          .from(holderChanges)
          .where(eq(holderChanges.stockId, input.stockId))
          .orderBy(desc(holderChanges.createdAt));
      } else {
        changes = await db
          .select()
          .from(holderChanges)
          .orderBy(desc(holderChanges.createdAt));
      }

      const allStocks = await db.select().from(stocks);
      const stockMap = new Map(allStocks.map((s) => [s.id, s]));

      return changes.map((c) => ({
        ...c,
        stockName: stockMap.get(c.stockId)?.name || "Unknown",
        ticker: stockMap.get(c.stockId)?.ticker || "",
      }));
    }),

  // Get all alerts
  getAlerts: authedQuery
    .input(z.object({ 
      type: z.string().optional(),
      level: z.string().optional(),
      unreadOnly: z.boolean().default(false)
    }))
    .query(async ({ input }) => {
      const db = getDb();

      // Build where conditions
      const conditions = [];
      if (input.type) conditions.push(eq(alerts.alertType, input.type));
      if (input.level) conditions.push(eq(alerts.alertLevel, input.level));
      if (input.unreadOnly) conditions.push(eq(alerts.isRead, false));

      let results;
      if (conditions.length > 0) {
        results = await db.select().from(alerts).where(and(...conditions)).orderBy(desc(alerts.createdAt));
      } else {
        results = await db.select().from(alerts).orderBy(desc(alerts.createdAt));
      }

      const allStocks = await db.select().from(stocks);
      const stockMap = new Map(allStocks.map((s) => [s.id, s]));

      return results.map((a) => ({
        ...a,
        stockName: stockMap.get(a.stockId)?.name || "Unknown",
        ticker: stockMap.get(a.stockId)?.ticker || "",
      }));
    }),

  // Mark alert as read
  markAlertRead: authedQuery
    .input(z.object({ alertId: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.update(alerts).set({ isRead: true }).where(eq(alerts.id, input.alertId));
      return { success: true };
    }),

  // Get dashboard summary
  getDashboard: authedQuery.query(async () => {
    const db = getDb();

    const allStocks = await db.select().from(stocks);
    const allHolders = await db.select().from(nationalTeamHolders);
    const allChanges = await db.select().from(holderChanges);
    const allAlerts = await db.select().from(alerts);

    // National team stats
    const ntHolders = allHolders.filter((h) => h.isNationalTeam);
    const ntTotalMV = ntHolders.reduce((s, h) => s + (Number(h.heldMv) || 0), 0);

    // Change stats
    const increaseCount = allChanges.filter((c) => c.changeType === "增持").length;
    const decreaseCount = allChanges.filter((c) => c.changeType === "减持").length;
    const holdCount = allChanges.filter((c) => c.changeType === "持平").length;

    // Alert stats
    const unreadAlerts = allAlerts.filter((a) => !a.isRead);
    const highAlerts = allAlerts.filter((a) => a.alertLevel === "高");

    // Per-stock national team ratio
    const stockNT = [];
    for (const s of allStocks) {
      const sh = allHolders.filter((h) => h.stockId === s.id && h.isNationalTeam);
      const ratio = sh.reduce((sum, h) => sum + (Number(h.heldRatio) || 0), 0);
      stockNT.push({
        id: s.id,
        name: s.name,
        ticker: s.ticker,
        sector: s.sector,
        ratio,
        trend: ratio > 30 ? "高控盘" : ratio > 10 ? "中度控盘" : "低控盘",
      });
    }

    return {
      totalStocks: allStocks.length,
      trackedHolders: allHolders.length,
      ntTotalMV: Number(ntTotalMV.toFixed(2)),
      changeStats: { increase: increaseCount, decrease: decreaseCount, hold: holdCount },
      alertStats: { total: allAlerts.length, unread: unreadAlerts.length, high: highAlerts.length },
      stockNT,
    };
  }),
});
