import type { Stock, StockInput, EarlyWarning } from "@/types/stock";
import {
  calcMA,
  calcRSI,
  calcMACD,
  calcMACDFull,
  detectMACDCross,
  calcMACDHistSlope,
  calcKDJ,
  calcOBV,
  calcDMI,
  detectKDJCross,
  calcBBPos,
  calcVolRatio,
  calcConsecutive,
} from "./indicators";
import { calcKeyLevels } from "./levels";
import { backtestDivergence, renderDivergenceWhy, type DivergenceStats } from "./signal-probability";
import { getSectorTechnicalThresholds } from "./config/technical-config";
import { getRiskConfig } from "./config/risk-config";

export function createPlaceholderStock(
  base: StockInput,
): Stock {
  return {
    ...base,
    close: 0,
    prevClose: 0,
    ret1d: 0,
    ret5d: 0,
    ret20d: 0,
    ma5: 0,
    ma10: 0,
    ma20: 0,
    bias5: 0,
    bias20: 0,
    rsi: 0,
    macd: 0,
    macdDea: 0,
    macdHist: 0,
    kdjK: null,
    kdjD: null,
    kdjJ: null,
    obv: 0,
    obvMa5: 0,
    obvMa10: 0,
    pdi: null,
    mdi: null,
    adx: null,
    adxr: null,
    volRatio: 0,
    bbPos: 0,
    consecutive: 0,
    predScore: 0,
    riskScore: 0,
    signals: [],
    riskFactors: [],
    entryZone: "",
    dim: { bias: 0, rsi: 0, up: 0, vol: 0, bb: 0, macd: 0, macdHist: 0, kdj: 0, obv: 0, adx: 0 },
    isPlaceholder: true,
  };
}

export interface PredScoreCalibration {
  /** 回测超额收益（%），用于动态校准看多基准 */
  excessReturnPct?: number;
  /** 回测胜率（%），用于动态校准看多基准 */
  winRatePct?: number;
}

export interface RecalcOptions {
  riskAppetite?: number;
  currentPrice?: number; // 实时价；若提供，关键价位以实时价作为当前价计算
  highs?: number[]; // 最高价序列，用于计算 KDJ / DMI
  lows?: number[]; // 最低价序列，用于计算 KDJ / DMI
  predScoreCalibration?: PredScoreCalibration;
}

export function recalcFromHistory(
  stock: Stock,
  prices: number[],
  volumes: number[],
  options: RecalcOptions = {},
): Stock {
  const highs = options.highs ?? prices;
  const lows = options.lows ?? prices;
  const riskAppetite = options.riskAppetite ?? 0;

  // 没有足够真实历史数据时，保持占位状态
  if (!prices || prices.length < 10) {
    return createPlaceholderStock(stock);
  }

  const close = prices[prices.length - 1];
  const prevClose = prices[prices.length - 2] ?? close;
  const close5d = prices[prices.length - 6] ?? prices[0];
  const close20d = prices[prices.length - 21] ?? prices[0];
  const ma5 = calcMA(prices, 5);
  const ma10 = calcMA(prices, 10);
  const ma20 = calcMA(prices, 20);
  const bias5 = ((close - ma5) / ma5) * 100;
  const bias20 = ((close - ma20) / ma20) * 100;
  const rsi = calcRSI(prices);
  const macd = calcMACD(prices);
  const macdFull = calcMACDFull(prices);
  const bbPos = calcBBPos(prices);
  const obv = calcOBV(prices, volumes);
  const volRatio = calcVolRatio(volumes);

  // 任一核心指标无法计算时返回占位，不静默使用中性值
  if (rsi === null || macd === null || macdFull === null || bbPos === null || obv === null || volRatio === null) {
    return createPlaceholderStock(stock);
  }

  const macdDea = macdFull.dea;
  const macdHist = macdFull.hist;
  const macdCrossRaw = macdFull.prevDif !== undefined && macdFull.prevDea !== undefined
    ? detectMACDCross(
        [macdFull.prevDif, macdFull.dif],
        [macdFull.prevDea, macdFull.dea],
      )
    : "none";
  const macdCross: "golden" | "dead" | undefined = macdCrossRaw === "golden" || macdCrossRaw === "dead" ? macdCrossRaw : undefined;
  // 构造一个最小可用的 hist 序列用于计算斜率；若数据不足则退化到 0
  const histForSlope = macdFull.prevHist !== undefined ? [macdFull.prevHist, macdFull.hist] : [macdFull.hist];
  const macdHistSlope = calcMACDHistSlope(histForSlope, 1);

  // KDJ / DMI（需要 highs/lows，缺失时置为 null，跳过相关风险维度）
  const hasHighLow = highs.length === prices.length && lows.length === prices.length && prices.length >= 10;
  const kdj = hasHighLow ? calcKDJ(prices, highs, lows) : null;
  const kdjCross = kdj !== null && prices.length >= 2
    ? (() => {
        const kYesterday = calcKDJ(prices.slice(0, -1), highs.slice(0, -1), lows.slice(0, -1));
        const dYesterday = kYesterday !== null ? calcKDJ(prices.slice(0, -1), highs.slice(0, -1), lows.slice(0, -1)) : null;
        if (kYesterday === null || dYesterday === null) return "none";
        return detectKDJCross([kYesterday.k, kdj.k], [dYesterday.d, kdj.d]);
      })()
    : "none";
  const kdjCrossClean: "golden" | "dead" | undefined = kdjCross === "golden" || kdjCross === "dead" ? kdjCross : undefined;
  const dmi = hasHighLow ? calcDMI(highs, lows, prices) : null;

  const consecutive = calcConsecutive(prices);
  const ret1d = ((close - prevClose) / prevClose) * 100;
  const ret5d = ((close - close5d) / close5d) * 100;
  const ret20d = ((close - close20d) / close20d) * 100;

  // Risk dimensions (0-100)
  const cfg = getSectorTechnicalThresholds(stock.sector);
  const rc = getRiskConfig().dimensions;
  const db = Math.min(rc.bias.max, Math.max(0, Math.abs(bias5) * rc.bias.multiplier));
  let dr = 0;
  if (rsi > cfg.rsi.overboughtCritical) dr = rc.rsi.overboughtCriticalScore;
  else if (rsi > cfg.rsi.overboughtWarning) dr = rc.rsi.overboughtWarningScore;
  else if (rsi > cfg.rsi.overbought) dr = rc.rsi.overboughtScore;
  else if (rsi < cfg.rsi.oversold) dr = rc.rsi.oversoldScore;
  else if (rsi < cfg.rsi.oversoldWarning) dr = rc.rsi.oversoldWarningScore;
  const du = Math.min(rc.consecutive.max, consecutive * rc.consecutive.multiplier);
  let dv = 0;
  if (volRatio < cfg.volRatio.low && ret1d > 0) dv = rc.volRatio.lowWithPositiveRet;
  else if (volRatio < cfg.volRatio.low) dv = rc.volRatio.low;
  else if (volRatio > cfg.volRatio.high) dv = rc.volRatio.high;
  let dbb = 0;
  if (bbPos > cfg.bbPos.upperHigh) dbb = rc.bbPos.upperHigh;
  else if (bbPos > cfg.bbPos.upper) dbb = rc.bbPos.upper;
  else if (bbPos > cfg.bbPos.upperWarning) dbb = rc.bbPos.upperWarning;
  else if (bbPos < cfg.bbPos.lowerExtreme) dbb = rc.bbPos.lowerExtreme;
  // MACD 风险：以柱状图（红柱/绿柱）为准，红柱=多头动能=低风险，绿柱=空头动能=高风险
  let dm = 0;
  const histAbs = Math.abs(macdHist);
  if (macdHist > 0) {
    dm = Math.max(rc.macd.positiveMin, rc.macd.positiveBase - Math.min(rc.macd.positiveSlopeCap, histAbs * rc.macd.positiveMultiplier));
  } else {
    dm = Math.min(10, rc.macd.negativeBase + Math.min(rc.macd.negativeSlopeCap, histAbs * rc.macd.negativeMultiplier));
  }
  // MACD 柱状图风险：红柱缩短或绿柱扩大增加风险
  let dmHist = 0;
  if (macdHist > 0 && macdHistSlope < 0) dmHist = Math.min(10, Math.abs(macdHistSlope) / rc.macdHist.redShortenDivisor);
  else if (macdHist < 0) dmHist = Math.min(10, rc.macdHist.greenExpandBase + Math.abs(macdHist) * rc.macdHist.greenExpandMultiplier);

  // KDJ 风险：J>100 或 J<0 为极端区（数据缺失时不计分）
  let dKdj = 0;
  if (kdj !== null) {
    if (kdj.j > 100) dKdj = Math.min(rc.kdj.max, (kdj.j - 100) * rc.kdj.perUnit);
    else if (kdj.j < 0) dKdj = Math.min(rc.kdj.max, Math.abs(kdj.j) * rc.kdj.perUnit);
  }

  // OBV 风险：价涨 OBV 却跌破均线，量价背离
  let dObv = 0;
  if (ret1d > 0 && obv.obv < obv.obvMa5) dObv = rc.obv.positiveDivergence;
  else if (ret1d < 0 && obv.obv > obv.obvMa5) dObv = rc.obv.negativeDivergence;

  // ADX 风险：趋势极强时乖离/RSI 风险放大（数据缺失时不计分）
  let dAdx = 0;
  if (dmi !== null && dmi.adx > cfg.adx.trendStrong) {
    dAdx = dmi.pdi > dmi.mdi ? rc.adx.uptrend : rc.adx.downtrend; // 上升趋势风险小，下降趋势风险大
  }

  const rawRisk = Math.round(db + dr + du + dv + dbb + dm);
  const riskCfg = getRiskConfig();
  const riskScore = Math.max(riskCfg.riskScoreMin, rawRisk - riskAppetite * riskCfg.riskAppetiteFactor);

  // Prediction score：默认基准 52，根据历史回测超额收益与胜率动态校准
  const psCfg = riskCfg.predScore;
  const baseOffset = calcPredScoreBaseOffset(options.predScoreCalibration);
  let ps = psCfg.base + baseOffset;
  if (rsi > cfg.rsi.overbought) ps += psCfg.rsiOverboughtBonus;
  else if (rsi > 60) ps += psCfg.rsi60Bonus;
  if (macd > cfg.macd.neutralThreshold) ps += psCfg.macdNeutralBonus;
  else ps -= psCfg.macdNeutralBonus;
  if (ret1d > cfg.ret1d.significant) ps += psCfg.ret1dBonus;
  else if (ret1d < cfg.ret1d.significantFall) ps -= psCfg.ret1dBonus;
  if (bias5 > cfg.bias5.overbought) ps += psCfg.bias5Bonus;
  else if (bias5 < -3) ps += psCfg.bias5Bonus;
  ps += Math.round(riskAppetite * psCfg.riskAppetiteFactor);
  const predScore = Math.max(psCfg.clampMin, Math.min(psCfg.clampMax, ps));

  function calcPredScoreBaseOffset(cal?: PredScoreCalibration): number {
    if (!cal || (cal.excessReturnPct === undefined && cal.winRatePct === undefined)) {
      return psCfg.defaultOffset; // 保持原默认基准
    }
    const excess = cal.excessReturnPct ?? 0;
    const winRate = cal.winRatePct ?? 50;
    const offset = Math.round(excess * 0.5 + (winRate - 50) * 0.2);
    return Math.max(psCfg.clampMin - psCfg.base, Math.min(psCfg.clampMax - psCfg.base, offset));
  }

  const signals: string[] = [];
  const riskFactors: string[] = [];
  if (bias5 < cfg.bias5.oversold) signals.push(`乖离${bias5.toFixed(1)}%偏低`);
  else if (bias5 > cfg.bias5.overbought) signals.push(`乖离${bias5.toFixed(1)}%偏高`);
  if (rsi > cfg.rsi.overbought) signals.push("RSI超买");
  else if (rsi < cfg.rsi.oversoldCritical) signals.push("RSI超卖");
  if (macdHist > cfg.macd.neutralThreshold) signals.push("MACD红柱");
  else signals.push("MACD绿柱");
  if (volRatio > cfg.volRatio.weak) signals.push("放量");
  else if (volRatio < cfg.volRatio.low) signals.push("缩量");
  if (bbPos > cfg.bbPos.upper) signals.push("触及上轨");
  else if (bbPos < cfg.bbPos.lower) signals.push("触及下轨");
  const stCfg = riskCfg.signalThresholds;
  if (ret1d > stCfg.ret1dBigMove) signals.push(`+${ret1d.toFixed(1)}%大涨`);
  else if (ret1d < -stCfg.ret1dBigMove) signals.push(`${ret1d.toFixed(1)}%大跌`);

  if (Math.abs(ret5d) > stCfg.ret5dTrend) {
    riskFactors.push(`5日${ret5d > 0 ? "涨" : "跌"}${Math.abs(ret5d).toFixed(1)}%趋势${ret5d > 0 ? "偏强" : "偏弱"}`);
  }
  if (Math.abs(bias20) > stCfg.bias20Deviation) {
    riskFactors.push(`偏离20日线${bias20 > 0 ? "+" : ""}${bias20.toFixed(1)}%${bias20 > 0 ? "仍偏高" : "仍偏低"}`);
  }
  if (rsi > cfg.rsi.overbought) riskFactors.push(`RSI${rsi.toFixed(1)}偏高`);
  else if (rsi < cfg.rsi.oversoldWarning) riskFactors.push(`RSI${rsi.toFixed(1)}偏低`);
  if (macdHist < cfg.macd.neutralThreshold && macdHistSlope < 0) riskFactors.push("MACD绿柱扩大");

  // 关键价位（先计算，确保 entryZone 与 PriceChart 蓝色区同源）
  const levels = calcKeyLevels(prices, volumes, options.currentPrice, stock.ticker, stock.sector);

  // Entry zone：使用与 PriceChart 蓝色区一致的 addZoneLow/addZoneHigh/stopLoss
  const addLow = levels.addZoneLow;
  const addHigh = levels.addZoneHigh;
  const stopLoss = levels.stopLoss;
  const ezCfg = riskCfg.entryZone;
  let entryZone = "";
  if (riskScore >= ezCfg.veryHighThreshold) {
    entryZone = ezCfg.veryHighText;
  } else if (riskScore >= ezCfg.highThreshold) {
    entryZone = ezCfg.highText;
  } else if (riskScore >= ezCfg.mediumThreshold) {
    entryZone = ezCfg.mediumText(addLow, addHigh, stopLoss);
  } else {
    entryZone = ezCfg.lowText(stopLoss, addLow);
  }

  const signalStats = backtestDivergence(prices, riskCfg.divergence);
  const warnings = calcEarlyWarnings({
    prices,
    vols: volumes,
    rsi,
    macd,
    macdDea,
    macdHist,
    macdCross,
    kdjK: kdj?.k ?? null,
    kdjD: kdj?.d ?? null,
    kdjJ: kdj?.j ?? null,
    kdjCross: kdjCrossClean,
    obv: obv.obv,
    obvMa5: obv.obvMa5,
    pdi: dmi?.pdi ?? null,
    mdi: dmi?.mdi ?? null,
    adx: dmi?.adx ?? null,
    bias20,
    volRatio,
    bbPos,
    consecutive,
    close,
    ret1d,
    ma5,
    ma10,
    ma20,
    sector: stock.sector,
    signalStats,
  });

  return {
    ...stock,
    ...levels,
    close,
    prevClose,
    ret1d,
    ret5d,
    ret20d,
    ma5,
    ma10,
    ma20,
    bias5,
    bias20,
    rsi,
    macd,
    macdDea,
    macdHist,
    macdCross,
    kdjK: kdj?.k ?? null,
    kdjD: kdj?.d ?? null,
    kdjJ: kdj?.j ?? null,
    kdjCross: kdjCrossClean,
    obv: obv.obv,
    obvMa5: obv.obvMa5,
    obvMa10: obv.obvMa10,
    pdi: dmi?.pdi ?? null,
    mdi: dmi?.mdi ?? null,
    adx: dmi?.adx ?? null,
    adxr: dmi?.adxr ?? null,
    volRatio,
    bbPos,
    consecutive,
    predScore,
    riskScore,
    signals,
    riskFactors,
    entryZone,
    dim: {
      bias: Math.round(db),
      rsi: Math.round(dr),
      up: Math.round(du),
      vol: Math.round(dv),
      bb: Math.round(dbb),
      macd: Math.round(dm),
      macdHist: Math.round(dmHist),
      kdj: Math.round(dKdj),
      obv: Math.round(dObv),
      adx: Math.round(dAdx),
    },
    warnings,
    isPlaceholder: false,
  };
}

interface WarningInput {
  prices: number[];
  vols: number[];
  rsi: number;
  macd: number;
  macdDea?: number;
  macdHist?: number;
  macdCross?: "golden" | "dead" | "none";
  kdjK?: number | null;
  kdjD?: number | null;
  kdjJ?: number | null;
  kdjCross?: "golden" | "dead" | "none";
  obv?: number;
  obvMa5?: number;
  pdi?: number | null;
  mdi?: number | null;
  adx?: number | null;
  bias20: number;
  volRatio: number;
  bbPos: number;
  consecutive: number;
  close: number;
  ret1d: number;
  ma5: number;
  ma10: number;
  ma20: number;
  sector?: string;
  /** 可选：历史回测概率，用于替代 whyBrief 中的硬编码文案 */
  signalStats?: DivergenceStats;
}

export function calcEarlyWarnings(o: WarningInput): EarlyWarning[] {
  const cfg = getSectorTechnicalThresholds(o.sector);
  const w: EarlyWarning[] = [];
  const p = o.prices;
  const v = o.vols;
  const n = p.length;
  if (n < 10) return w;

  // 1. 顶背离
  const recent5 = p.slice(-5);
  const maxP5 = Math.max(...recent5);
  const lastIdx = n - 1;
  if (p[lastIdx] >= maxP5 * 0.995) {
    const rsiHist: number[] = [];
    const macdHist: number[] = [];
    for (let i = Math.max(14, n - 10); i <= lastIdx; i++) {
      const slice = p.slice(0, i + 1);
      const rsiVal = calcRSI(slice);
      const macdVal = calcMACD(slice);
      if (rsiVal !== null) rsiHist.push(rsiVal);
      if (macdVal !== null) macdHist.push(macdVal);
    }
    const maxRsiRecent = Math.max(...rsiHist.slice(0, -1));
    const maxMacdRecent = Math.max(...macdHist.slice(0, -1));
    if (o.rsi < maxRsiRecent * 0.97) {
      w.push({
        level: "critical",
        type: "顶背离",
        msg: `价格新高${o.close.toFixed(1)}但RSI走弱(${o.rsi.toFixed(1)}<${maxRsiRecent.toFixed(1)})，大跌前兆`,
        whyBrief:
          renderDivergenceWhy("rsi", o.signalStats) ??
          "价格创新高但RSI没跟上=上涨动能衰竭，历史经验中顶背离后短期回调风险较高",
      });
    }
    if (o.macd < maxMacdRecent * 0.9) {
      w.push({
        level: "critical",
        type: "MACD顶背离",
        msg: `价格新高但MACD动能衰竭(${o.macd.toFixed(2)}<${maxMacdRecent.toFixed(2)})`,
        whyBrief:
          renderDivergenceWhy("macd", o.signalStats) ??
          "MACD代表动能，价格新高但动能没跟上=上涨无力，历史经验中后续回调风险较高",
      });
    }
  }

  // 2. 量价背离
  if (o.ret1d > 0 && o.volRatio < 0.65) {
    w.push({
      level: "warning",
      type: "量价背离",
      msg: `上涨${o.ret1d.toFixed(1)}%但量比仅${o.volRatio.toFixed(2)}，缩量上涨动能不足`,
      whyBrief: "无量上涨=虚涨，没有真金白银进场，涨上去也会跌回来",
    });
  }
  if (n >= 3 && o.ret1d > 0) {
    const v1 = v[n - 1];
    const v2 = v[n - 2];
    const v3 = v[n - 3];
    const avg3 = (v1 + v2 + v3) / 3;
    if (v1 < avg3 * 0.7 && p[n - 1] > p[n - 2] && p[n - 2] > p[n - 3]) {
      w.push({
        level: "warning",
        type: "连续缩量涨",
        msg: "连续上涨但成交量萎缩，假突破风险",
        whyBrief: "价涨量缩是经典假突破信号，主力资金可能在出货",
      });
    }
  }

  // 3. MACD 死叉 / 红柱缩短 / DIF-DEA 收敛
  if (o.macdCross === "dead" && o.macdHist !== undefined && o.macdHist < 0) {
    w.push({
      level: "critical",
      type: "MACD死叉",
      msg: `MACD死叉形成，DIF(${o.macd.toFixed(2)})下穿DEA(${o.macdDea?.toFixed(2) ?? "--"})，趋势转空`,
      whyBrief: "DIF下穿DEA=短期均线跌破长期均线，动能由多转空，是典型减仓信号",
    });
  }
  if (n >= 3) {
    const macdYesterday = calcMACD(p.slice(0, -1));
    const macd2dAgo = calcMACD(p.slice(0, -2));
    if (macdYesterday !== null && macd2dAgo !== null && o.macd > 0 && o.macd < macdYesterday && macdYesterday < macd2dAgo) {
      w.push({
        level: "warning",
        type: "MACD缩短",
        msg: `MACD红柱连续3天缩短(${macd2dAgo.toFixed(2)}→${macdYesterday.toFixed(2)}→${o.macd.toFixed(2)})，动能衰竭`,
        whyBrief: "MACD红柱连续缩短=多头力量在消退，类似于汽车加速但油门在松",
      });
    } else if (macdYesterday !== null && o.macd > 0 && o.macd < macdYesterday * 0.85) {
      w.push({
        level: "warning",
        type: "MACD缩短",
        msg: `MACD红柱大幅缩短(${macdYesterday.toFixed(2)}→${o.macd.toFixed(2)})，上涨动能减弱`,
        whyBrief: "MACD红柱大幅缩短=多头力量快速消退，短期大概率回调",
      });
    }
  }
  // DIF-DEA 收敛预警：距离快速收窄且仍在零轴上方
  if (o.macdDea !== undefined && o.macdDea !== 0) {
    const distance = ((o.macd - o.macdDea) / Math.abs(o.macdDea)) * 100;
    if (o.macd > 0 && distance > 0 && distance < 5) {
      w.push({
        level: "caution",
        type: "MACD收敛",
        msg: `DIF 与 DEA 极度收敛，多头动能即将耗尽`,
        whyBrief: "DIF 贴近 DEA 意味着上涨动能减弱，一旦死叉趋势大概率转空",
      });
    }
  }

  // 4. KDJ 金叉/死叉/超买超卖
  if (o.kdjCross === "golden") {
    w.push({ level: "caution", type: "KDJ金叉", msg: `KDJ金叉形成(K=${o.kdjK?.toFixed(1)}, D=${o.kdjD?.toFixed(1)})，短线偏多`, whyBrief: "KDJ金叉是短线动能转多信号，结合J值位置判断强弱" });
  } else if (o.kdjCross === "dead") {
    w.push({ level: "warning", type: "KDJ死叉", msg: `KDJ死叉形成(K=${o.kdjK?.toFixed(1)}, D=${o.kdjD?.toFixed(1)})，短线偏空`, whyBrief: "KDJ死叉是短线动能转空信号，尤其J>100时死叉杀伤力大" });
  }
  if (o.kdjJ !== undefined && o.kdjJ !== null && o.kdjJ > 100) {
    w.push({ level: "warning", type: "KDJ超买", msg: `KDJ-J=${o.kdjJ.toFixed(1)} 进入极端超买区`, whyBrief: "J>100 是KDJ极端超买，短线随时可能回调" });
  } else if (o.kdjJ !== undefined && o.kdjJ !== null && o.kdjJ < 0) {
    w.push({ level: "caution", type: "KDJ超卖", msg: `KDJ-J=${o.kdjJ.toFixed(1)} 进入极端超卖区`, whyBrief: "J<0 是KDJ极端超卖，短线反弹概率上升" });
  }

  // 5. OBV 量价背离
  if (o.obv !== undefined && o.obvMa5 !== undefined) {
    if (o.ret1d > 0 && o.obv < o.obvMa5) {
      w.push({ level: "warning", type: "OBV背离", msg: "价格上涨但OBV跌破均线，量价背离", whyBrief: "OBV代表资金累计流向，价涨OBV跌说明上涨缺乏资金配合" });
    } else if (o.ret1d < 0 && o.obv > o.obvMa5) {
      w.push({ level: "caution", type: "OBV背离", msg: "价格下跌但OBV站上均线，下跌动能不足", whyBrief: "价跌OBV涨说明有资金在逢低吸纳，短期可能企稳" });
    }
  }

  // 6. ADX 趋势强度
  if (o.adx !== undefined && o.adx !== null && o.adx > cfg.adx.trendStrong) {
    const dir = o.pdi !== undefined && o.pdi !== null && o.mdi !== undefined && o.mdi !== null && o.pdi > o.mdi ? "上升" : "下降";
    w.push({ level: "caution", type: "趋势强化", msg: `ADX=${o.adx.toFixed(1)}，${dir}趋势较强`, whyBrief: "ADX>25 表示趋势较强，此时应顺势而为，避免逆势操作" });
  }

  // 7. RSI超买
  if (o.rsi > cfg.rsi.overboughtCritical) {
    w.push({
      level: "critical",
      type: "RSI超买",
      msg: `RSI=${o.rsi.toFixed(1)}严重超买，随时可能回调`,
      whyBrief: "RSI>80是严重超买区，意味着短期涨幅过大，获利盘随时会卖出落袋",
    });
  } else if (o.rsi > cfg.rsi.overboughtWarning) {
    w.push({
      level: "warning",
      type: "RSI超买",
      msg: `RSI=${o.rsi.toFixed(1)}超买，注意回落风险`,
      whyBrief: "RSI>75进入超买区，短期涨多了需要歇一歇，不要追高",
    });
  }

  // 5. 乖离率过高
  if (o.bias20 > cfg.bias20.critical) {
    w.push({
      level: "critical",
      type: "乖离过高",
      msg: `偏离20日线+${o.bias20.toFixed(1)}%，极度超买，均值回归风险极大`,
      whyBrief: "偏离MA20超过25%=极端偏离，历史数据显示这种情况下5日内回调概率>80%",
    });
  } else if (o.bias20 > cfg.bias20.high) {
    w.push({
      level: "warning",
      type: "乖离过高",
      msg: `偏离20日线+${o.bias20.toFixed(1)}%，偏高，有回调压力`,
      whyBrief: "偏离MA20超过18%=明显偏高，价格像橡皮筋拉远了会回弹到均线附近",
    });
  } else if (o.bias20 > cfg.bias20.warning) {
    w.push({
      level: "caution",
      type: "乖离偏高",
      msg: `偏离20日线+${o.bias20.toFixed(1)}%，注意回调`,
      whyBrief: "偏离MA20超过12%=轻度偏高，不宜再追高了",
    });
  }

  // 6. BB位置过高
  if (o.bbPos > cfg.bbPos.upperCritical) {
    w.push({
      level: "warning",
      type: "触及上轨",
      msg: `布林带位置${o.bbPos.toFixed(0)}%，极度接近上轨，压力巨大`,
      whyBrief: "价格触及布林带上轨=处于高位压力区，短线回调概率大",
    });
  } else if (o.bbPos > cfg.bbPos.upperWarning) {
    w.push({
      level: "caution",
      type: "接近上轨",
      msg: `布林带位置${o.bbPos.toFixed(0)}%，接近上轨`,
      whyBrief: "价格接近布林带上轨=偏高区域，不宜追高",
    });
  }

  // 7. 缩量创新高
  if (o.ret1d > 0 && o.volRatio < cfg.volRatio.low && o.bbPos > cfg.bbPos.upper) {
    w.push({
      level: "critical",
      type: "缩量新高",
      msg: `缩量(${o.volRatio.toFixed(2)})创新高+接近上轨，假突破概率高，随时大跌`,
      whyBrief: "无量创新高=庄家拉指数出货，散户跟风盘不足，随时掉头向下",
    });
  }

  // 8. 均线乖离过大
  const maSpread = ((o.ma5 - o.ma10) / o.ma10) * 100;
  if (maSpread > 8) {
    w.push({
      level: "caution",
      type: "均线乖离",
      msg: `MA5比MA10高${maSpread.toFixed(1)}%，短期涨幅过大，有回归需求`,
      whyBrief: "MA5远离MA10=短期涨太快，两条均线会像磁铁一样互相吸引回归",
    });
  }

  // 9. 连涨天数阈值预警
  if (o.consecutive >= cfg.consecutive.critical) {
    w.push({
      level: "critical",
      type: "连涨过长",
      msg: `连涨${o.consecutive}天，历史规律显示连涨9天+后3日内回调概率>75%`,
      whyBrief: "连涨9天+=获利盘极其丰厚，稍微风吹草动就会引发集体抛售",
    });
  } else if (o.consecutive >= cfg.consecutive.warning) {
    w.push({
      level: "warning",
      type: "连涨偏长",
      msg: `连涨${o.consecutive}天，获利盘积累，随时可能回调`,
      whyBrief: "连涨7天=大量短线客有止盈需求，抛压随时出现",
    });
  } else if (o.consecutive >= cfg.consecutive.caution && o.rsi > cfg.rsi.overbought) {
    w.push({
      level: "caution",
      type: "连涨+超买",
      msg: `连涨${o.consecutive}天且RSI超买，双重压力`,
      whyBrief: "连涨多日+RSI超买=技术面双重压力，回调概率大增",
    });
  }

  // 10. 波动率收缩预警
  if (n >= 25) {
    const calcBBWidth = (prices: number[]) => {
      const w = prices.slice(-20);
      if (w.length < 10) return null;
      const ma = w.reduce((a, b) => a + b, 0) / w.length;
      const std = Math.sqrt(w.reduce((s, x) => s + Math.pow(x - ma, 2), 0) / w.length);
      return { width: 4 * std, ma, std };
    };
    const bbNow = calcBBWidth(p);
    const bb5dAgo = calcBBWidth(p.slice(0, -5));
    const bb10dAgo = calcBBWidth(p.slice(0, -10));
    if (bbNow && bb5dAgo && bb10dAgo) {
      const widthNow = bbNow.width;
      const width5d = bb5dAgo.width;
      const width10d = bb10dAgo.width;
      if (widthNow < width5d * 0.65 && width10d > widthNow * 1.8) {
        const width3d = calcBBWidth(p.slice(0, -3));
        if (width3d && widthNow > width3d.width * 1.15) {
          const dir = p[n - 1] > p[n - 5] ? "上" : "下";
          w.push({
            level: "critical",
            type: "布林带变盘",
            msg: `布林带收口后开口，${dir}突破！波动率扩张中，趋势将加速`,
            whyBrief: "布林带收口=市场在憋大招，开口后方向就是新趋势的起点",
          });
        } else {
          w.push({
            level: "warning",
            type: "布林带收口",
            msg: `布林带极度收口（带宽${widthNow.toFixed(2)} vs 10日前${width10d.toFixed(2)}），大行情即将爆发`,
            whyBrief: "布林带收口到极致=变盘在即，向上向下都有可能，建议减仓等方向明确",
          });
        }
      }
    }
  }

  // 11. K线形态识别
  if (n >= 3) {
    const body = Math.abs(p[n - 1] - p[n - 2]);
    const range = Math.max(...p.slice(-3)) - Math.min(...p.slice(-3));
    if (range > 0) {
      const upperShadow = Math.max(...p.slice(-2)) - Math.max(p[n - 1], p[n - 2]);
      if (upperShadow > body * 2 && (upperShadow / o.close) * 100 > 2.5) {
        w.push({
          level: "warning",
          type: "长上影线",
          msg: "出现长上影线，上方抛压沉重，短期见顶信号",
          whyBrief: "长上影线=盘中冲高回落，上方有大量卖盘在等，短期难以突破",
        });
      }
    }
    if (n >= 3 && p[n - 2] > p[n - 3] && p[n - 1] < p[n - 2]) {
      const prevBody = p[n - 2] - p[n - 3];
      const todayBody = p[n - 2] - p[n - 1];
      if (todayBody > prevBody * 1.2 && p[n - 1] < p[n - 3]) {
        w.push({
          level: "critical",
          type: "看跌吞噬",
          msg: "看跌吞噬形态！阴线完全覆盖前日阳线，趋势可能反转",
          whyBrief: "看跌吞噬=空头力量完全压倒多头，趋势反转信号，减仓避险",
        });
      }
    }
  }

  return w;
}
