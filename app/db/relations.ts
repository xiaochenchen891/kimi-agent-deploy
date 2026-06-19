import { relations } from "drizzle-orm";
import { stocks, nationalTeamHolders, holderChanges, alerts, users, userStocks } from "./schema";

export const stocksRelations = relations(stocks, ({ many }) => ({
  holders: many(nationalTeamHolders),
  changes: many(holderChanges),
  alerts: many(alerts),
}));

export const holdersRelations = relations(nationalTeamHolders, ({ one }) => ({
  stock: one(stocks, {
    fields: [nationalTeamHolders.stockId],
    references: [stocks.id],
  }),
}));

export const changesRelations = relations(holderChanges, ({ one }) => ({
  stock: one(stocks, {
    fields: [holderChanges.stockId],
    references: [stocks.id],
  }),
}));

export const alertsRelations = relations(alerts, ({ one }) => ({
  stock: one(stocks, {
    fields: [alerts.stockId],
    references: [stocks.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  stocks: many(userStocks),
}));

export const userStocksRelations = relations(userStocks, ({ one }) => ({
  user: one(users, {
    fields: [userStocks.userId],
    references: [users.id],
  }),
}));
