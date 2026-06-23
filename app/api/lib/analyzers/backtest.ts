/**
 * 做T回测：基于历史价格逐日运行技术信号，评估“核心仓位 + 做T”的有效性。
 *
 * 逻辑：
 * 1. 始终保留 corePositionPct 的核心仓位不动；
 * 2. 根据技术面评分做 T：低阈值触发加/减仓，提高信号频率；
 * 3. 每笔 T 交易有独立的止损/止盈，控制单笔亏损；
 * 4. 对比“核心仓位”和“满仓买入持有”的收益。
 */

import { analyzeTechnical } from "./technical";
import { calcMA, calcRSI, calcMACD, calcBBPos, calcVolRatio, calcConsecutive } from "@/lib/indicators";
import type { BacktestResult } from "@/types/decision";

export interface BacktestInput {
  ticker: string;
  prices: number[];
  volumes: number[];
  days?: number;
  corePositionPct?: number;
  maxPositionPct?: number;
  minPositionPct?: number;
  txCostPct?: number;
  // T 交易参数
  stopLossPct?: number;       // 单笔 T 止损，默认 2%
  takeProfitPct?: number;     // 单笔 T 止盈，默认 3%
  maxTacticalPct?: number;    // 最大做T仓位，默认 30
  tacticalStepPct?: number;   // 每次加/减仓步长，默认 10
  // 情绪面分数序列（与 prices 同序，缺失或获取失败时为 null）
  sentimentScores?: (number | null)[];
}

interface Lot {
  size: number;      // 占总投资市值的比例
  entryPrice: number;
}

function computeIndicators(prices: number[], volumes: number[]) {
  const close = prices[prices.length - 1];
  const ma5 = calcMA(prices, 5);
  const ma10 = calcMA(prices, 10);
  const ma20 = calcMA(prices, 20);
  const rsi = calcRSI(prices)!;
  const macd = calcMACD(prices)!;
  const bbPos = calcBBPos(prices)!;
  const volRatio = calcVolRatio(volumes)!;
  const consecutive = calcConsecutive(prices);
  const bias5 = ((close - ma5) / ma5) * 100;
  const bias20 = ((close - ma20) / ma20) * 100;
  const prevClose = prices[prices.length - 2] ?? close;
  const ret1d = ((close - prevClose) / prevClose) * 100;
  const close5d = prices[prices.length - 6] ?? prices[0];
  const close20d = prices[prices.length - 21] ?? prices[0];
  const ret5d = ((close - close5d) / close5d) * 100;
  const ret20d = ((close - close20d) / close20d) * 100;
  return {
    close, ma5, ma10, ma20, rsi, macd, bbPos, volRatio, consecutive, bias5, bias20, ret1d, ret5d, ret20d,
  };
}

function sumLots(lots: Lot[]): number {
  return lots.reduce((s, l) => s + l.size, 0);
}

function avgCost(lots: Lot[]): number {
  const total = sumLots(lots);
  if (total <= 0) return 0;
  return lots.reduce((s, l) => s + l.size * l.entryPrice, 0) / total;
}

/**
 * 根据技术面评分生成做T目标仓位。
 * 阈值比主决策引擎低， purposely 提高交易频率来测试做T能力。
 */
function targetTacticalFromScore(
  score: number,
  currentTactical: number,
  maxTactical: number,
  step: number
): number {
  if (score >= 70) return maxTactical;
  if (score >= 60) return Math.min(maxTactical, currentTactical + step * 2);
  if (score >= 55) return Math.min(maxTactical, currentTactical + step);
  if (score <= 40) return 0;
  if (score <= 45) return Math.max(0, currentTactical - step);
  return currentTactical;
}

export function runBacktest(input: BacktestInput): BacktestResult {
  const {
    ticker,
    prices,
    volumes,
    days: requestedDays = 60,
    corePositionPct = 50,
    maxPositionPct = 90,
    txCostPct = 0.15,
    stopLossPct = 2,
    takeProfitPct = 3,
    maxTacticalPct = 30,
    tacticalStepPct = 10,
    sentimentScores,
  } = input;

  // 做T仓位上限不能超过总仓位上限与核心仓位的差额
  const maxTactical = Math.min(maxTacticalPct, maxPositionPct - corePositionPct);
  const step = tacticalStepPct;

  const totalDays = prices.length;
  const availableDays = Math.max(0, totalDays - 30);
  const days = Math.min(requestedDays, availableDays);

  if (days <= 0 || totalDays < 60) {
    return {
      ticker,
      days: 0,
      totalReturnPct: 0,
      annualizedReturnPct: 0,
      maxDrawdownPct: 0,
      winRatePct: 0,
      tradeCount: 0,
      equityCurve: [],
      corePositionPct,
      buyAndHoldReturnPct: 0,
      coreReturnPct: 0,
      excessReturnPct: 0,
      txCostPct,
      trades: [],
    };
  }

  const startIdx = totalDays - days - 1;
  const trades: BacktestResult["trades"] = [];
  const equityCurve: BacktestResult["equityCurve"] = [];
  let equity = 100;
  let equityCore = 100;
  let equityBuyAndHold = 100;
  let peak = equity;
  let maxDrawdown = 0;
  let wins = 0;
  let tradeCount = 0;
  let lots: Lot[] = [];

  for (let i = startIdx; i < totalDays - 1; i++) {
    const windowPrices = prices.slice(i - 29, i + 1);
    const windowVols = volumes.slice(i - 29, i + 1);
    if (windowPrices.length < 30) continue;

    const ind = computeIndicators(windowPrices, windowVols);
    const technical = analyzeTechnical({
      prices: windowPrices,
      volumes: windowVols,
      close: ind.close,
      rsi: ind.rsi,
      macd: ind.macd,
      ma5: ind.ma5,
      ma10: ind.ma10,
      ma20: ind.ma20,
      volRatio: ind.volRatio,
      ret1d: ind.ret1d,
      ret5d: ind.ret5d,
      bbPos: ind.bbPos,
      bias5: ind.bias5,
    });

    const rawSentimentScore = sentimentScores?.[i];
    const sentimentScore = rawSentimentScore ?? 50;
    const score = Math.round(technical.score * 0.7 + sentimentScore * 0.3);

    // 1) 先检查已有做T仓位的止损/止盈
    const tacticalBefore = sumLots(lots);
    if (tacticalBefore > 0) {
      const cost = avgCost(lots);
      const unrealizedRetPct = ((ind.close - cost) / cost) * 100;
      if (unrealizedRetPct <= -stopLossPct || unrealizedRetPct >= takeProfitPct) {
        // 全部平仓
        while (lots.length > 0) {
          const lot = lots.shift()!;
          tradeCount++;
          const breakeven = lot.entryPrice * (1 + 2 * txCostPct / 100);
          if (ind.close > breakeven) wins++;
          trades.push({
            day: i - startIdx + 1,
            action: ind.close > lot.entryPrice ? "buy" : "sell",
            actionLabel: ind.close > lot.entryPrice ? "T仓止盈平仓" : "T仓止损平仓",
            price: Math.round(ind.close * 100) / 100,
            next1dReturnPct: 0,
            signalReturnPct: Math.round(((ind.close - lot.entryPrice) / lot.entryPrice) * 10000) / 100,
            positionPctBefore: Math.round((corePositionPct + tacticalBefore) * 100) / 100,
            positionPctAfter: corePositionPct,
            txCostPct: Math.round(lot.size * txCostPct * 100) / 100,
          });
        }
      }
    }

    // 2) 根据技术评分决定目标做T仓位
    const currentTactical = sumLots(lots);
    let targetTactical = targetTacticalFromScore(score, currentTactical, maxTactical, step);
    targetTactical = Math.max(0, Math.min(maxTactical, targetTactical));

    // 3) 执行调仓（FIFO 管理每笔 T 的独立成本）
    const delta = targetTactical - currentTactical;
    let tradeCostPct = 0;

    if (delta > 0) {
      // 加仓：开新 T 仓
      lots.push({ size: delta, entryPrice: ind.close });
      tradeCostPct = delta * txCostPct;
      trades.push({
        day: i - startIdx + 1,
        action: score >= 60 ? "strong_buy" : "buy",
        actionLabel: score >= 60 ? "T仓大幅加仓" : "T仓小幅加仓",
        price: Math.round(ind.close * 100) / 100,
        next1dReturnPct: 0,
        signalReturnPct: -Math.round(tradeCostPct * 100) / 100,
        positionPctBefore: Math.round((corePositionPct + currentTactical) * 100) / 100,
        positionPctAfter: Math.round((corePositionPct + targetTactical) * 100) / 100,
        txCostPct: Math.round(tradeCostPct * 100) / 100,
      });
    } else if (delta < 0) {
      // 减仓：平掉部分 T 仓
      let remaining = -delta;
      while (remaining > 0 && lots.length > 0) {
        const lot = lots[0];
        const closedSize = Math.min(remaining, lot.size);
        tradeCount++;
        const breakeven = lot.entryPrice * (1 + 2 * txCostPct / 100);
        if (ind.close > breakeven) wins++;

        trades.push({
          day: i - startIdx + 1,
          action: score <= 40 ? "sell" : "reduce",
          actionLabel: score <= 40 ? "T仓清仓" : "T仓减仓",
          price: Math.round(ind.close * 100) / 100,
          next1dReturnPct: 0,
          signalReturnPct: Math.round(((ind.close - lot.entryPrice) / lot.entryPrice) * 10000) / 100,
          positionPctBefore: Math.round((corePositionPct + currentTactical) * 100) / 100,
          positionPctAfter: Math.round((corePositionPct + targetTactical) * 100) / 100,
          txCostPct: Math.round(closedSize * txCostPct * 100) / 100,
        });

        remaining -= closedSize;
        if (closedSize >= lot.size - 0.0001) {
          lots.shift();
        } else {
          lot.size -= closedSize;
        }
      }
      tradeCostPct = Math.abs(delta) * txCostPct;
    }

    // 4) 计算次日收益
    const nextPrice = prices[i + 1];
    const next1dReturnPct = ((nextPrice - ind.close) / ind.close) * 100;
    const totalPosition = corePositionPct + sumLots(lots);
    const strategyReturnPct = (totalPosition * next1dReturnPct) / 100 - tradeCostPct / 100;

    equity *= 1 + strategyReturnPct / 100;
    equityCore *= 1 + (corePositionPct * next1dReturnPct) / 10000;
    equityBuyAndHold *= 1 + next1dReturnPct / 100;

    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);

    equityCurve.push({ day: i - startIdx + 1, equity: Math.round(equity * 100) / 100 });
  }

  // 回测结束，如果还有未平 T 仓，按最后一天收盘价强制平仓（不纳入胜率，仅影响最终权益）
  if (lots.length > 0) {
    const finalPrice = prices[prices.length - 1];
    while (lots.length > 0) {
      const lot = lots.shift()!;
      tradeCount++;
      const breakeven = lot.entryPrice * (1 + 2 * txCostPct / 100);
      if (finalPrice > breakeven) wins++;
    }
  }

  const totalReturnPct = equity - 100;
  const annualizedReturnPct = days > 0 ? (totalReturnPct / days) * 252 : 0;
  const winRatePct = tradeCount > 0 ? (wins / tradeCount) * 100 : 0;
  const buyAndHoldReturnPct = equityBuyAndHold - 100;
  const coreReturnPct = equityCore - 100;
  const excessReturnPct = totalReturnPct - coreReturnPct;

  return {
    ticker,
    days: trades.length,
    totalReturnPct: Math.round(totalReturnPct * 100) / 100,
    annualizedReturnPct: Math.round(annualizedReturnPct * 100) / 100,
    maxDrawdownPct: Math.round(maxDrawdown * 10000) / 100,
    winRatePct: Math.round(winRatePct * 100) / 100,
    tradeCount,
    equityCurve,
    corePositionPct,
    buyAndHoldReturnPct: Math.round(buyAndHoldReturnPct * 100) / 100,
    coreReturnPct: Math.round(coreReturnPct * 100) / 100,
    excessReturnPct: Math.round(excessReturnPct * 100) / 100,
    txCostPct,
    trades,
  };
}
