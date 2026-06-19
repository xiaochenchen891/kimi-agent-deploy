import type { Stock } from "@/types/stock";
import type { ActionType } from "@/types/decision";
import { getVolatilityClass } from "./ticker";
import { getAllocationConfig } from "./config/allocation-config";

export function calcAllocMax(stock: Stock): number {
  const cfg = getAllocationConfig();
  if (stock.isPlaceholder || stock.riskScore >= cfg.maxAllocationRiskThreshold) return 0;
  const cls = getVolatilityClass(stock.ticker, stock.sector);
  let max = cfg.volatilityMax.normal;
  switch (cls) {
    case "low":
      max = cfg.volatilityMax.low;
      break;
    case "normal":
      max = cfg.volatilityMax.normal;
      break;
    case "high":
      max = cfg.volatilityMax.high;
      break;
    case "very-high":
      max = cfg.volatilityMax.veryHigh;
      break;
  }
  if (stock.riskScore >= cfg.riskScoreThresholds.high) max -= cfg.riskScoreDeductions.high;
  else if (stock.riskScore >= cfg.riskScoreThresholds.medium) max -= cfg.riskScoreDeductions.medium;
  return Math.max(0, max);
}

export function calcAllocMin(stock: Stock): number {
  const cfg = getAllocationConfig();
  if (stock.isPlaceholder || stock.riskScore >= cfg.extremeRiskThreshold) return 0;
  return 0;
}

export function calcAlloc(stock: Stock, userPct: number, options?: { action?: ActionType }): number {
  const cfg = getAllocationConfig();
  // 真实数据未加载时不给出仓位建议
  if (stock.isPlaceholder) return 0;

  // 决策明确清仓或个股风险极高时，组合权重应为 0%，避免与决策面板冲突
  if (options?.action === "sell" || stock.riskScore >= cfg.extremeRiskThreshold) return 0;

  const maxPct = calcAllocMax(stock);
  const minPct = calcAllocMin(stock);

  // 基础仓位：风险越低越高
  let base = Math.max(0, 100 - stock.riskScore) * cfg.baseMultiplier;

  // 用户仓位调整：你仓位很低→AI建议你多加
  if (userPct < 15) base += cfg.userPctAdjustments.under15;
  else if (userPct < 25) base += cfg.userPctAdjustments.under25;
  else if (userPct > 40) base += cfg.userPctAdjustments.over40;

  // 价格位置调整（乖离率）
  if (stock.bias5 < -5) base += cfg.bias5Adjustments.belowMinus5;
  else if (stock.bias5 < -3) base += cfg.bias5Adjustments.belowMinus3;
  else if (stock.bias5 > 5) base += cfg.bias5Adjustments.above5;
  else if (stock.bias5 > 3) base += cfg.bias5Adjustments.above3;

  // 结合支撑位距离：离支撑越近→越该加仓
  const support = stock.support ?? stock.ma10 * cfg.supportDist.fallbackMultiplier;
  const supportDist = ((stock.close - support) / stock.close) * 100;
  if (supportDist < cfg.supportDist.near) base += cfg.supportDist.nearBonus;
  else if (supportDist > cfg.supportDist.far) base += cfg.supportDist.farPenalty;

  return Math.max(minPct, Math.min(maxPct, Math.round(base)));
}

export function normalizeAllocs(
  allocs: number[],
  options?: { floors?: number[]; maxPcts?: number[] }
): number[] {
  const cfg = getAllocationConfig().normalization;
  const n = allocs.length;
  if (n === 0) return [];

  const floors = options?.floors ?? allocs.map((a) => (a === 0 ? 0 : cfg.defaultFloor));
  const maxPcts = options?.maxPcts ?? allocs.map(() => cfg.defaultMax);
  const minPct = (i: number) => floors[i] ?? cfg.defaultFloor;
  const maxPct = (i: number) => maxPcts[i] ?? cfg.defaultMax;

  const sum = allocs.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    const base = Math.floor(100 / n);
    const rem = 100 - base * n;
    return allocs.map((_, i) => base + (i < rem ? 1 : 0));
  }

  const vals = allocs.map(a => (a / sum) * 100);
  const EPS = cfg.eps;

  for (let iter = 0; iter < cfg.maxIterations; iter++) {
    const lows = vals.map((v, i) => (v < minPct(i) ? i : -1)).filter((i): i is number => i >= 0);
    const highs = vals.map((v, i) => (v > maxPct(i) ? i : -1)).filter((i): i is number => i >= 0);
    const deficit = lows.reduce((s, i) => s + (minPct(i) - vals[i]), 0);
    const excess = highs.reduce((s, i) => s + (vals[i] - maxPct(i)), 0);
    const net = excess - deficit;

    if (Math.abs(net) < EPS && lows.length === 0 && highs.length === 0) break;

    for (const i of lows) vals[i] = minPct(i);
    for (const i of highs) vals[i] = maxPct(i);

    const freeIdx = vals.map((v, i) => (v > minPct(i) && v < maxPct(i) ? i : -1)).filter((i): i is number => i >= 0);
    if (freeIdx.length === 0) break;

    const freeSum = freeIdx.reduce((s, i) => s + vals[i], 0);
    if (freeSum === 0) {
      const adj = net / freeIdx.length;
      for (const i of freeIdx) {
        vals[i] = Math.max(minPct(i), Math.min(maxPct(i), vals[i] + adj));
      }
    } else {
      for (const i of freeIdx) {
        const adj = net * (vals[i] / freeSum);
        vals[i] = Math.max(minPct(i), Math.min(maxPct(i), vals[i] + adj));
      }
    }
  }

  const fs = vals.reduce((a, b) => a + b, 0);
  if (fs === 0) {
    const base = Math.floor(100 / n);
    const rem = 100 - base * n;
    return vals.map((_, i) => base + (i < rem ? 1 : 0));
  }

  const rounded = vals.map(v => Math.round((v / fs) * 100));
  const diff = 100 - rounded.reduce((a, b) => a + b, 0);
  if (diff !== 0) {
    const idx = rounded.indexOf(Math.max(...rounded));
    rounded[idx] += diff;
  }
  return rounded;
}

export function calcRiskAppetite(aiPct: number, userPct: number): number {
  const cfg = getAllocationConfig().riskAppetite;
  let appetite = 0;
  // AI suggests heavy loading → high appetite (AI sees value at this price)
  if (aiPct >= cfg.aiPctThresholds.v35) appetite += cfg.aiPctBonuses.v35;
  else if (aiPct >= cfg.aiPctThresholds.v28) appetite += cfg.aiPctBonuses.v28;
  else if (aiPct >= cfg.aiPctThresholds.v20) appetite += cfg.aiPctBonuses.v20;
  else if (aiPct >= cfg.aiPctThresholds.v15) appetite += cfg.aiPctBonuses.v15;

  // User is underweight → should be more aggressive to catch up
  const gap = aiPct - userPct;
  if (gap > cfg.gapThresholds.high) appetite += cfg.gapBonuses.high;
  else if (gap > cfg.gapThresholds.medium) appetite += cfg.gapBonuses.medium;

  // User nearly empty → strong signal to be aggressive
  if (userPct < cfg.underweightThresholds.veryLow) appetite += cfg.underweightBonuses.veryLow;
  else if (userPct < cfg.underweightThresholds.low) appetite += cfg.underweightBonuses.low;

  return Math.min(cfg.cap, appetite);
}
