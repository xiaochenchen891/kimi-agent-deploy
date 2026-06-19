// Technical indicator calculations.
// This file no longer contains hardcoded sector definitions, factor weights, or ML model params.
// Those are loaded from external configuration (environment or database) when needed.

export interface SectorDefinition {
  name: string;
  stocks: string[];
  stockNames: string[];
}

let configuredSectorDefinitions: SectorDefinition[] = [];

export function setSectorDefinitions(defs: SectorDefinition[]) {
  configuredSectorDefinitions = defs;
}

export function getSectorDefinitions(): SectorDefinition[] {
  return configuredSectorDefinitions;
}

const FACTOR_NAMES = [
  "f_momentum_5d",
  "f_momentum_10d",
  "f_momentum_20d",
  "f_rsi",
  "f_macd",
  "f_ma_align",
  "f_volume",
  "f_bb",
  "f_dist_low",
  "f_breadth",
  "f_volatility",
];

export function getDefaultWeights(): Record<string, number> {
  const weight = 1 / FACTOR_NAMES.length;
  return Object.fromEntries(FACTOR_NAMES.map((f) => [f, weight]));
}

export interface MLModelParams {
  coefficients: number[];
  intercept: number;
  scalerMean: number[];
  scalerScale: number[];
  featureNames: string[];
}

function loadModelParamsFromEnv(): MLModelParams | null {
  try {
    const raw = process.env.ML_MODEL_PARAMS;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MLModelParams;
    if (
      Array.isArray(parsed.coefficients) &&
      typeof parsed.intercept === "number" &&
      Array.isArray(parsed.scalerMean) &&
      Array.isArray(parsed.scalerScale) &&
      Array.isArray(parsed.featureNames)
    ) {
      return parsed;
    }
  } catch {
    // ignore invalid env JSON
  }
  return null;
}

let configuredModelParams: MLModelParams | null = loadModelParamsFromEnv();

export function setModelParams(params: MLModelParams | null) {
  configuredModelParams = params;
}

export function getModelParams(): MLModelParams | null {
  return configuredModelParams;
}

export interface StockDailyData {
  ticker: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SectorIndicator {
  sector: string;
  date: string;
  return1d: number | null;
  return5d: number | null;
  return10d: number | null;
  return20d: number | null;
  rsi6: number | null;
  rsi14: number | null;
  macdHist: number | null;
  maAlignment: number | null;
  bbPosition: number | null;
  volumeRatio: number | null;
  atrRatio: number | null;
  distFromLow: number | null;
  distFromHigh: number | null;
  volatility: number | null;
  breadth1d: number | null;
  breadth5d: number | null;
  numStocks: number;
}

export interface FactorScore {
  sector: string;
  date: string;
  f_momentum_5d: number;
  f_momentum_10d: number;
  f_momentum_20d: number;
  f_rsi: number;
  f_macd: number;
  f_ma_align: number;
  f_volume: number;
  f_bb: number;
  f_dist_low: number;
  f_breadth: number;
  f_volatility: number;
  compositeScore: number;
  upProbability: number;
  mlProbability: number | null;
}

function calculateRSI(prices: number[], period: number): number | null {
  if (prices.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = prices.length - period; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    if (diff > 0) gains += diff;
    else losses += -diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calculateEMA(prices: number[], span: number): number[] {
  const k = 2 / (span + 1);
  const ema: number[] = [prices[0]];
  for (let i = 1; i < prices.length; i++) {
    ema.push(prices[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function calculateSMA(prices: number[], period: number): number | null {
  if (prices.length < period) return null;
  const slice = prices.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

function calculateStdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function calculateATR(highs: number[], lows: number[], closes: number[], period: number): number | null {
  if (highs.length < period + 1 || lows.length < period + 1 || closes.length < period + 1) return null;
  let trSum = 0;
  for (let i = highs.length - period; i < highs.length; i++) {
    const tr1 = highs[i] - lows[i];
    const tr2 = Math.abs(highs[i] - closes[i - 1]);
    const tr3 = Math.abs(lows[i] - closes[i - 1]);
    trSum += Math.max(tr1, tr2, tr3);
  }
  return trSum / period;
}

export function calculateStockIndicators(
  data: StockDailyData[]
): Array<StockDailyData & { [key: string]: number | null | string }> {
  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const closes = sorted.map((d) => d.close);
  const highs = sorted.map((d) => d.high);
  const lows = sorted.map((d) => d.low);
  const volumes = sorted.map((d) => d.volume);

  return sorted.map((row, i) => {
    const sliceCloses = closes.slice(0, i + 1);
    const sliceHighs = highs.slice(0, i + 1);
    const sliceLows = lows.slice(0, i + 1);
    const sliceVolumes = volumes.slice(0, i + 1);

    const ret1d = i > 0 ? (closes[i] - closes[i - 1]) / closes[i - 1] : null;
    const ret3d = i >= 3 ? (closes[i] - closes[i - 3]) / closes[i - 3] : null;
    const ret5d = i >= 5 ? (closes[i] - closes[i - 5]) / closes[i - 5] : null;
    const ret10d = i >= 10 ? (closes[i] - closes[i - 10]) / closes[i - 10] : null;
    const ret20d = i >= 20 ? (closes[i] - closes[i - 20]) / closes[i - 20] : null;

    const ma5 = calculateSMA(sliceCloses, 5);
    const ma10 = calculateSMA(sliceCloses, 10);
    const ma20 = calculateSMA(sliceCloses, 20);

    let maAlignment: number | null = null;
    if (ma5 !== null && ma10 !== null && ma20 !== null) {
      if (ma5 > ma10 && ma10 > ma20) maAlignment = 1;
      else if (ma5 < ma10 && ma10 < ma20) maAlignment = -1;
      else maAlignment = 0;
    }

    const rsi6 = calculateRSI(sliceCloses, 6);
    const rsi14 = calculateRSI(sliceCloses, 14);

    const ema12 = calculateEMA(sliceCloses, 12);
    const ema26 = calculateEMA(sliceCloses, 26);
    const dif = ema12[i] - ema26[i];
    const deaSlice = ema12.map((v, idx) => v - ema26[idx]);
    const dea = calculateEMA(deaSlice, 9);
    const macdHist = dif - dea[i];

    const bbMid = calculateSMA(sliceCloses, 20);
    let bbPosition: number | null = null;
    if (bbMid !== null && sliceCloses.length >= 20) {
      const std = calculateStdDev(sliceCloses.slice(-20));
      if (std !== null && std > 0) {
        const upper = bbMid + 2 * std;
        const lower = bbMid - 2 * std;
        bbPosition = (closes[i] - lower) / (upper - lower);
      }
    }

    let volumeRatio: number | null = null;
    if (sliceVolumes.length >= 20) {
      const avgVol = sliceVolumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
      volumeRatio = volumes[i] / avgVol;
    }

    const atr14 = calculateATR(sliceHighs, sliceLows, sliceCloses, 14);
    const atrRatio = atr14 !== null ? atr14 / closes[i] : null;

    let distFromHigh: number | null = null;
    let distFromLow: number | null = null;
    if (sliceHighs.length >= 20 && sliceLows.length >= 20) {
      const high20 = Math.max(...sliceHighs.slice(-20));
      const low20 = Math.min(...sliceLows.slice(-20));
      distFromHigh = (closes[i] - high20) / high20;
      distFromLow = (closes[i] - low20) / low20;
    }

    let volatility: number | null = null;
    if (sliceCloses.length >= 21) {
      const rets: number[] = [];
      for (let j = sliceCloses.length - 20; j < sliceCloses.length; j++) {
        rets.push((sliceCloses[j] - sliceCloses[j - 1]) / sliceCloses[j - 1]);
      }
      const std = calculateStdDev(rets);
      if (std !== null) volatility = std * Math.sqrt(252);
    }

    return {
      ...row,
      ret1d,
      ret3d,
      ret5d,
      ret10d,
      ret20d,
      ma5,
      ma10,
      ma20,
      maAlignment,
      rsi6,
      rsi14,
      macdHist,
      bbPosition,
      volumeRatio,
      atrRatio,
      distFromHigh,
      distFromLow,
      volatility,
    };
  });
}

export function aggregateSectorIndicators(
  stockIndicators: Array<{ [key: string]: number | null | string }>,
  date: string
): SectorIndicator | null {
  const dayData = stockIndicators.filter((d) => d.date === date);
  if (dayData.length === 0) return null;

  const avg = (vals: (number | null)[]): number | null => {
    const valid = vals.filter((v) => v !== null && !isNaN(v)) as number[];
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  };

  const countPositive = (vals: (number | null)[]): number | null => {
    const valid = vals.filter((v) => v !== null && !isNaN(v)) as number[];
    if (valid.length === 0) return null;
    return valid.filter((v) => v > 0).length / valid.length;
  };

  return {
    sector: "",
    date,
    return1d: avg(dayData.map((d) => d.ret1d as number | null)),
    return5d: avg(dayData.map((d) => d.ret5d as number | null)),
    return10d: avg(dayData.map((d) => d.ret10d as number | null)),
    return20d: avg(dayData.map((d) => d.ret20d as number | null)),
    rsi6: avg(dayData.map((d) => d.rsi6 as number | null)),
    rsi14: avg(dayData.map((d) => d.rsi14 as number | null)),
    macdHist: avg(dayData.map((d) => d.macdHist as number | null)),
    maAlignment: avg(dayData.map((d) => d.maAlignment as number | null)),
    bbPosition: avg(dayData.map((d) => d.bbPosition as number | null)),
    volumeRatio: avg(dayData.map((d) => d.volumeRatio as number | null)),
    atrRatio: avg(dayData.map((d) => d.atrRatio as number | null)),
    distFromLow: avg(dayData.map((d) => d.distFromLow as number | null)),
    distFromHigh: avg(dayData.map((d) => d.distFromHigh as number | null)),
    volatility: avg(dayData.map((d) => d.volatility as number | null)),
    breadth1d: countPositive(dayData.map((d) => d.ret1d as number | null)),
    breadth5d: countPositive(dayData.map((d) => d.ret5d as number | null)),
    numStocks: dayData.length,
  };
}

export function calculateFactorScores(
  sectorsData: SectorIndicator[],
  date: string,
  weights?: Record<string, number>
): FactorScore[] {
  const dayData = sectorsData.filter((d) => d.date === date);
  if (dayData.length < 3) return [];

  const effectiveWeights = weights && Object.keys(weights).length > 0 ? weights : getDefaultWeights();

  const mean = (vals: (number | null)[]): number => {
    const valid = vals.filter((v) => v !== null && !isNaN(v)) as number[];
    return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : 0;
  };

  const std = (vals: (number | null)[]): number => {
    const valid = vals.filter((v) => v !== null && !isNaN(v)) as number[];
    if (valid.length < 2) return 1;
    const m = mean(vals);
    const variance = valid.reduce((sum, v) => sum + (v - m) ** 2, 0) / valid.length;
    return Math.sqrt(variance) || 1;
  };

  const zscore = (val: number | null, m: number, s: number): number => {
    if (val === null || typeof val !== "number" || isNaN(val) || s === 0) return 0;
    return (val - m) / s;
  };

  const m5 = mean(dayData.map((d) => d.return5d));
  const s5 = std(dayData.map((d) => d.return5d));
  const m10 = mean(dayData.map((d) => d.return10d));
  const s10 = std(dayData.map((d) => d.return10d));
  const m20 = mean(dayData.map((d) => d.return20d));
  const s20 = std(dayData.map((d) => d.return20d));
  const mRsi = mean(dayData.map((d) => d.rsi14));
  const sRsi = std(dayData.map((d) => d.rsi14));
  const mMacd = mean(dayData.map((d) => d.macdHist));
  const sMacd = std(dayData.map((d) => d.macdHist));
  const mMa = mean(dayData.map((d) => d.maAlignment));
  const sMa = std(dayData.map((d) => d.maAlignment));
  const mVol = mean(dayData.map((d) => d.volumeRatio));
  const sVol = std(dayData.map((d) => d.volumeRatio));
  const mBb = mean(dayData.map((d) => d.bbPosition));
  const sBb = std(dayData.map((d) => d.bbPosition));
  const mDist = mean(dayData.map((d) => d.distFromLow));
  const sDist = std(dayData.map((d) => d.distFromLow));
  const mVola = mean(dayData.map((d) => d.volatility));
  const sVola = std(dayData.map((d) => d.volatility));

  return dayData.map((sector) => {
    const f_momentum_5d = zscore(sector.return5d, m5, s5);
    const f_momentum_10d = zscore(sector.return10d, m10, s10);
    const f_momentum_20d = zscore(sector.return20d, m20, s20);

    const rsiRaw = sector.rsi14 !== null ? (sector.rsi14 - 50) / 25 : 0;
    const f_rsi = zscore(rsiRaw, (mRsi - 50) / 25, sRsi / 25 || 1);

    const macdRaw = sector.macdHist !== null ? (sector.macdHist > 0 ? 1 : -1) * Math.min(Math.abs(sector.macdHist) * 100, 2) : 0;
    const f_macd = zscore(macdRaw, mMacd !== null ? (mMacd > 0 ? 1 : -1) * Math.min(Math.abs(mMacd) * 100, 2) : 0, sMacd !== null ? Math.abs(sMacd) * 100 || 1 : 1);

    const f_ma_align = zscore(sector.maAlignment, mMa, sMa);

    const volRaw = sector.volumeRatio !== null ? (sector.volumeRatio - 1) * 2 : 0;
    const f_volume = zscore(volRaw, mVol !== null ? (mVol - 1) * 2 : 0, sVol !== null ? Math.abs(sVol) * 2 || 1 : 1);

    const bbRaw = sector.bbPosition !== null ? (0.5 - sector.bbPosition) * 4 : 0;
    const f_bb = zscore(bbRaw, mBb !== null ? (0.5 - mBb) * 4 : 0, sBb !== null ? Math.abs(sBb) * 4 || 1 : 1);

    const distRaw = sector.distFromLow !== null ? -sector.distFromLow * 10 : 0;
    const f_dist_low = zscore(distRaw, mDist !== null ? -mDist * 10 : 0, sDist !== null ? Math.abs(sDist) * 10 || 1 : 1);

    const f_breadth = sector.breadth5d !== null ? (sector.breadth5d - 0.5) * 4 : 0;

    const volaRaw = sector.volatility !== null ? -sector.volatility * 2 : 0;
    const f_volatility = zscore(volaRaw, mVola !== null ? -mVola * 2 : 0, sVola !== null ? Math.abs(sVola) * 2 || 1 : 1);

    const compositeScore =
      f_momentum_5d * (effectiveWeights.f_momentum_5d ?? 0) +
      f_momentum_10d * (effectiveWeights.f_momentum_10d ?? 0) +
      f_momentum_20d * (effectiveWeights.f_momentum_20d ?? 0) +
      f_rsi * (effectiveWeights.f_rsi ?? 0) +
      f_macd * (effectiveWeights.f_macd ?? 0) +
      f_ma_align * (effectiveWeights.f_ma_align ?? 0) +
      f_volume * (effectiveWeights.f_volume ?? 0) +
      f_bb * (effectiveWeights.f_bb ?? 0) +
      f_dist_low * (effectiveWeights.f_dist_low ?? 0) +
      f_breadth * (effectiveWeights.f_breadth ?? 0) +
      f_volatility * (effectiveWeights.f_volatility ?? 0);

    const upProbability = 1 / (1 + Math.exp(-compositeScore * 1.5));

    const params = getModelParams();
    let mlProbability: number | null = null;
    if (params) {
      const features = [
        sector.return5d ?? 0,
        sector.return10d ?? 0,
        sector.return20d ?? 0,
        sector.rsi14 ?? 50,
        sector.macdHist ?? 0,
        sector.maAlignment ?? 0,
        sector.volumeRatio ?? 1,
        sector.bbPosition ?? 0.5,
        sector.distFromLow ?? 0,
        sector.breadth5d ?? 0.5,
        sector.volatility ?? 0.3,
      ];
      const scaled = features.map((f, i) => (f - params.scalerMean[i]) / params.scalerScale[i]);
      const logit = params.intercept + scaled.reduce((sum, v, i) => sum + v * params.coefficients[i], 0);
      mlProbability = 1 / (1 + Math.exp(-logit));
    }

    return {
      sector: sector.sector,
      date,
      f_momentum_5d,
      f_momentum_10d,
      f_momentum_20d,
      f_rsi,
      f_macd,
      f_ma_align,
      f_volume,
      f_bb,
      f_dist_low,
      f_breadth,
      f_volatility,
      compositeScore,
      upProbability,
      mlProbability,
    };
  });
}

export function predictSectors(
  allStockData: Record<string, StockDailyData[]>,
  date: string,
  sectorDefs?: SectorDefinition[],
  weights?: Record<string, number>
): FactorScore[] {
  const defs = sectorDefs && sectorDefs.length > 0 ? sectorDefs : getSectorDefinitions();
  const sectorIndicators: SectorIndicator[] = [];

  for (const def of defs) {
    const sectorStockData: StockDailyData[] = [];
    for (const ticker of def.stocks) {
      if (allStockData[ticker]) {
        sectorStockData.push(...allStockData[ticker]);
      }
    }

    if (sectorStockData.length === 0) continue;

    const stockInds = calculateStockIndicators(sectorStockData);
    const agg = aggregateSectorIndicators(stockInds, date);
    if (agg) {
      agg.sector = def.name;
      sectorIndicators.push(agg);
    }
  }

  return calculateFactorScores(sectorIndicators, date, weights);
}

export function calibrateWeights(
  predictions: Array<{
    factorScores: Record<string, number>;
    correct: boolean;
    actualReturn: number;
  }>,
  currentWeights: Record<string, number>
): { weights: Record<string, number>; improvement: number } {
  if (predictions.length < 10) return { weights: currentWeights, improvement: 0 };

  const factorNames = Object.keys(currentWeights);
  const learningRate = 0.02;
  const newWeights = { ...currentWeights };

  for (const factor of factorNames) {
    const correctWithFactor = predictions
      .filter((p) => p.factorScores[factor] !== undefined)
      .map((p) => ({
        factor: p.factorScores[factor],
        correct: p.correct ? 1 : -1,
      }));

    if (correctWithFactor.length < 5) continue;

    const meanFactor = correctWithFactor.reduce((s, v) => s + v.factor, 0) / correctWithFactor.length;
    const meanCorrect = correctWithFactor.reduce((s, v) => s + v.correct, 0) / correctWithFactor.length;

    let numerator = 0;
    let denomFactor = 0;
    let denomCorrect = 0;

    for (const v of correctWithFactor) {
      const df = v.factor - meanFactor;
      const dc = v.correct - meanCorrect;
      numerator += df * dc;
      denomFactor += df * df;
      denomCorrect += dc * dc;
    }

    const correlation = denomFactor > 0 && denomCorrect > 0 ? numerator / Math.sqrt(denomFactor * denomCorrect) : 0;
    const adjustment = correlation * learningRate;
    newWeights[factor] = Math.max(0.01, Math.min(0.5, currentWeights[factor] + adjustment));
  }

  const total = Object.values(newWeights).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(newWeights)) {
    newWeights[k] /= total;
  }

  return { weights: newWeights, improvement: 0 };
}
