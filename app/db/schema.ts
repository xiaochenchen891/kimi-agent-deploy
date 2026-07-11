import {
  mysqlTable,
  serial,
  varchar,
  text,
  longtext,
  timestamp,
  decimal,
  date,
  boolean,
  bigint,
  int,
  tinyint,
  mysqlEnum,
} from "drizzle-orm/mysql-core";

// Stocks table - tracked stocks
export const stocks = mysqlTable("stocks", {
  id: serial("id").primaryKey(),
  ticker: varchar("ticker", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 50 }).notNull(),
  sector: varchar("sector", { length: 30 }),
  totalShares: bigint("total_shares", { mode: "number", unsigned: true }),
  floatShares: bigint("float_shares", { mode: "number", unsigned: true }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// National team holders - major institutional holders
export const nationalTeamHolders = mysqlTable("national_team_holders", {
  id: serial("id").primaryKey(),
  stockId: bigint("stock_id", { mode: "number", unsigned: true }).notNull(),
  holderName: varchar("holder_name", { length: 100 }).notNull(),
  holderType: varchar("holder_type", { length: 30 }),
  heldNum: bigint("held_num", { mode: "number", unsigned: true }),
  heldRatio: decimal("held_ratio", { precision: 10, scale: 4 }),
  heldMv: decimal("held_mv", { precision: 20, scale: 2 }),
  reportDate: date("report_date"),
  isNationalTeam: boolean("is_national_team").default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Holder changes - track historical changes
export const holderChanges = mysqlTable("holder_changes", {
  id: serial("id").primaryKey(),
  stockId: bigint("stock_id", { mode: "number", unsigned: true }).notNull(),
  holderName: varchar("holder_name", { length: 100 }).notNull(),
  prevHeldNum: bigint("prev_held_num", { mode: "number", unsigned: true }),
  currHeldNum: bigint("curr_held_num", { mode: "number", unsigned: true }),
  changeNum: bigint("change_num", { mode: "number", unsigned: true }),
  changeRatio: decimal("change_ratio", { precision: 10, scale: 4 }),
  changeType: varchar("change_type", { length: 10 }),
  prevReportDate: date("prev_report_date"),
  currReportDate: date("curr_report_date"),
  isAlerted: boolean("is_alerted").default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Alerts - change alerts/warnings
export const alerts = mysqlTable("alerts", {
  id: serial("id").primaryKey(),
  stockId: bigint("stock_id", { mode: "number", unsigned: true }).notNull(),
  alertType: varchar("alert_type", { length: 20 }).notNull(),
  alertLevel: varchar("alert_level", { length: 10 }).notNull(),
  title: varchar("title", { length: 200 }),
  description: text("description"),
  prevHeldNum: bigint("prev_held_num", { mode: "number", unsigned: true }),
  currHeldNum: bigint("curr_held_num", { mode: "number", unsigned: true }),
  changeRatio: decimal("change_ratio", { precision: 10, scale: 4 }),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── Callback Risk Prediction System ─────────────────────────

// Signal predictions - daily prediction records for holdings
export const signalPredictions = mysqlTable("signal_predictions", {
  id: serial("id").primaryKey(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  predictDate: date("predict_date").notNull(),
  closePrice: decimal("close_price", { precision: 12, scale: 2 }),
  score: decimal("score", { precision: 5, scale: 1 }),
  prediction: varchar("prediction", { length: 10 }), // 看涨/看跌
  confidence: decimal("confidence", { precision: 5, scale: 1 }),
  // Factor values
  bias5: decimal("bias5", { precision: 8, scale: 2 }),
  bias20: decimal("bias20", { precision: 8, scale: 2 }),
  rsi: decimal("rsi", { precision: 5, scale: 1 }),
  macdHist: decimal("macd_hist", { precision: 10, scale: 4 }),
  volRatio: decimal("vol_ratio", { precision: 6, scale: 2 }),
  bbPos: decimal("bb_pos", { precision: 6, scale: 3 }),
  ret5dMean: decimal("ret5d_mean", { precision: 8, scale: 2 }),
  signals: text("signals"), // JSON array of triggered signals
  // Verification
  actualDirection: varchar("actual_direction", { length: 10 }), // 涨/跌/待验证
  actualRet5d: decimal("actual_ret5d", { precision: 8, scale: 2 }),
  isCorrect: boolean("is_correct"),
  verifiedAt: date("verified_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Backtest results - historical backtest performance
export const backtestResults = mysqlTable("backtest_results", {
  id: serial("id").primaryKey(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }),
  modelVersion: varchar("model_version", { length: 10 }).default("1.0"),
  // Backtest period
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  totalSamples: bigint("total_samples", { mode: "number", unsigned: true }),
  // Accuracy metrics
  overallAccuracy: decimal("overall_accuracy", { precision: 5, scale: 1 }),
  bullishAccuracy: decimal("bullish_accuracy", { precision: 5, scale: 1 }),
  bearishAccuracy: decimal("bearish_accuracy", { precision: 5, scale: 1 }),
  // Threshold used
  optimalThreshold: decimal("optimal_threshold", { precision: 5, scale: 1 }),
  // Weights config (JSON)
  weightsConfig: text("weights_config"),
  // Factor performance (JSON)
  factorPerformance: text("factor_performance"),
  generatedAt: timestamp("generated_at").notNull().defaultNow(),
});

// User positions - saved portfolio allocations
export const userPositions = mysqlTable("user_positions", {
  id: serial("id").primaryKey(),
  // Use a user identifier (can be device ID or session ID)
  userKey: varchar("user_key", { length: 100 }).notNull(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  percentage: int("percentage").notNull().default(25),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Calibration history - weight adjustment log
export const calibrationHistory = mysqlTable("calibration_history", {
  id: serial("id").primaryKey(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  calibrateDate: date("calibrate_date").notNull(),
  action: varchar("action", { length: 50 }).notNull(), // 初始校准/权重调整/阈值调整
  prevAccuracy: decimal("prev_accuracy", { precision: 5, scale: 1 }),
  newAccuracy: decimal("new_accuracy", { precision: 5, scale: 1 }),
  totalSamples: bigint("total_samples", { mode: "number", unsigned: true }),
  reason: text("reason"),
  weightsSnapshot: text("weights_snapshot"), // JSON
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  unionId: varchar("unionId", { length: 255 }),
  wechatOpenId: varchar("wechat_open_id", { length: 100 }),
  name: varchar("name", { length: 255 }),
  phone: varchar("phone", { length: 20 }).unique(),   // ← 新增字段
  email: varchar("email", { length: 320 }),
  avatar: text("avatar"),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
  lastSignInAt: timestamp("lastSignInAt").defaultNow().notNull(),
});

// User's self-selected stocks - each user can only see their own stocks
export const userStocks = mysqlTable("user_stocks", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  sector: varchar("sector", { length: 30 }),
  // Store raw JSON data for the stock (price history, indicators, etc.)
  stockData: text("stock_data"),
  // Position percentage
  positionPct: int("position_pct").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Share links - short tokens for WeChat sharing
export const shareLinks = mysqlTable("share_links", {
  id: serial("id").primaryKey(),
  token: varchar("token", { length: 16 }).notNull().unique(),
  data: longtext("data").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── Momentum Pullback Evolution System ─────────────────────────

// Daily generated signals from momentum-pullback strategies
export const strategySignals = mysqlTable("strategy_signals", {
  id: serial("id").primaryKey(),
  strategyName: varchar("strategy_name", { length: 50 }).notNull(),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  industry: varchar("industry", { length: 50 }),
  signalDate: date("signal_date").notNull(),
  tradeDate: date("trade_date").notNull(),
  entryPrice: decimal("entry_price", { precision: 12, scale: 4 }),
  triggerGapPct: decimal("trigger_gap_pct", { precision: 8, scale: 2 }),
  totalScore: decimal("total_score", { precision: 6, scale: 2 }),
  subScores: text("sub_scores"), // JSON
  paramsSnapshot: text("params_snapshot"), // JSON
  operability: varchar("operability", { length: 20 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Parameter optimization history for momentum-pullback strategies
export const paramOptimizationHistory = mysqlTable("param_optimization_history", {
  id: serial("id").primaryKey(),
  strategyName: varchar("strategy_name", { length: 50 }).notNull(),
  optimizedDate: date("optimized_date").notNull(),
  params: text("params").notNull(), // JSON
  metrics: text("metrics").notNull(), // JSON
  backtestStartDate: date("backtest_start_date").notNull(),
  backtestEndDate: date("backtest_end_date").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Actual outcome tracking for generated signals (prediction vs reality)
export const strategyOutcomes = mysqlTable("strategy_outcomes", {
  id: serial("id").primaryKey(),
  strategyName: varchar("strategy_name", { length: 50 }).notNull(),
  signalId: bigint("signal_id", { mode: "number", unsigned: true }),
  ticker: varchar("ticker", { length: 20 }).notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  signalDate: date("signal_date").notNull(),
  tradeDate: date("trade_date").notNull(),
  entryPrice: decimal("entry_price", { precision: 12, scale: 4 }),
  triggerPrice: decimal("trigger_price", { precision: 12, scale: 4 }),
  predictedNextOpenReturn: decimal("predicted_next_open_return", { precision: 8, scale: 4 }),
  predictedNextCloseReturn: decimal("predicted_next_close_return", { precision: 8, scale: 4 }),
  actualNextOpen: decimal("actual_next_open", { precision: 12, scale: 4 }),
  actualNextClose: decimal("actual_next_close", { precision: 12, scale: 4 }),
  actualNextOpenReturn: decimal("actual_next_open_return", { precision: 8, scale: 4 }),
  actualNextCloseReturn: decimal("actual_next_close_return", { precision: 8, scale: 4 }),
  actualHit: tinyint("actual_hit"), // 1=触发并持有, 0=未触发, -1=止损放弃
  paramsSnapshot: text("params_snapshot"), // JSON
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export type ParamOptimizationHistory = typeof paramOptimizationHistory.$inferSelect;
export type InsertParamOptimizationHistory = typeof paramOptimizationHistory.$inferInsert;

export type StrategySignal = typeof strategySignals.$inferSelect;
export type InsertStrategySignal = typeof strategySignals.$inferInsert;

export type StrategyOutcome = typeof strategyOutcomes.$inferSelect;
export type InsertStrategyOutcome = typeof strategyOutcomes.$inferInsert;

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type ShareLink = typeof shareLinks.$inferSelect;
export type InsertShareLink = typeof shareLinks.$inferInsert;