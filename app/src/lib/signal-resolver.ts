import type { EarlyWarning, SignalDimension } from "@/types/stock";

export interface ResolveSignalsInput {
  /** 候选信号（已分类为 top / bottom / neutral） */
  candidates: EarlyWarning[];
  /** 最新一日成交量 */
  latestVolume: number;
  /** 近 5 日成交量均值 */
  avgVolume5: number;
  /** 近 20 日成交量均值 */
  avgVolume20: number;
  /** 当日涨跌幅 % */
  ret1d: number;
  /** 量比 */
  volRatio: number;
  /** 最新收盘价 */
  close: number;
  /** 20 日均线 */
  ma20: number;
}

const LEVEL_ORDER: Record<EarlyWarning["level"], number> = { critical: 3, warning: 2, caution: 1 };
const LEVEL_FROM_ORDER: Record<number, EarlyWarning["level"]> = { 3: "critical", 2: "warning", 1: "caution" };

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function uniqueDimensions(signals: EarlyWarning[]): SignalDimension[] {
  const dims = new Set<SignalDimension>();
  for (const s of signals) {
    if (s.dimension && s.dimension !== "neutral") {
      dims.add(s.dimension);
    }
  }
  return Array.from(dims);
}

function isVolumeConfirmed(s: EarlyWarning, input: ResolveSignalsInput): boolean {
  const { latestVolume, avgVolume5, avgVolume20, volRatio } = input;
  const avgVol = avgVolume5 || avgVolume20;
  if (!avgVol || avgVol <= 0) return true; // 无成交量数据时不拦截

  // 见顶的价格结构信号：需要放量滞涨或正常量能，不能是极度缩量（缩量见顶不可靠）
  if (s.category === "top" && s.dimension === "price") {
    return latestVolume >= avgVol * 0.75 || volRatio >= 0.7;
  }

  // 企稳的 K 线形态：经典底部需要放量确认
  if (s.category === "bottom" && s.dimension === "price") {
    return latestVolume >= avgVol * 0.95 || volRatio >= 0.9;
  }

  return true;
}

function adjustByHistory(s: EarlyWarning): EarlyWarning {
  // 当前 whyBrief 中如果包含历史回测胜率信息，可用胜率做降级。
  // 简单启发式：whyBrief 里出现“正收益概率”且数值 < 45% 时降级。
  if (s.dimension !== "divergence") return s;
  const match = s.whyBrief.match(/正收益概率\s*([\d.]+)%/);
  if (!match) return s;
  const winRate = parseFloat(match[1]);
  if (Number.isNaN(winRate)) return s;

  // 胜率过低：该信号在历史上并不灵验，降级一级
  if (winRate < 45 && LEVEL_ORDER[s.level] > 1) {
    return { ...s, level: LEVEL_FROM_ORDER[LEVEL_ORDER[s.level] - 1] };
  }
  return s;
}

/**
 * 对候选信号做“共振 + 量价 + 历史胜率”过滤，避免单指标轻易下结论。
 *
 * 规则：
 * 1. 先按历史胜率对背离类信号做降级。
 * 2. 价格结构类信号（K 线形态、长上影线等）需要成交量确认，否则降级。
 * 3. 统计独立维度数量：
 *    - ≥3 个维度：保留当前 level（允许 critical）。
 *    - 2 个维度：最高 warning，critical 降级为 warning。
 *    - 1 个维度：最高 caution；单一动量/位置类信号降级为 caution。
 *    - 单一 divergence 信号若历史胜率 ≥55% 可保留原 level。
 */
export function resolveSignals(input: ResolveSignalsInput): EarlyWarning[] {
  const { candidates, close, ma20 } = input;
  if (candidates.length === 0) return [];

  // 第一步：历史胜率 + 量价确认
  let signals = candidates.map((s) => adjustByHistory({ ...s }));
  signals = signals.map((s) => {
    if (!isVolumeConfirmed(s, input)) {
      if (LEVEL_ORDER[s.level] > 1) {
        return { ...s, level: LEVEL_FROM_ORDER[LEVEL_ORDER[s.level] - 1] };
      }
    }
    return s;
  });

  // 第二步：按 category 分组做共振判断
  const priceVsMA20 = close && ma20 ? (close - ma20) / ma20 : 0;
  const byCategory: Record<"top" | "bottom" | "neutral", EarlyWarning[]> = {
    top: [],
    bottom: [],
    neutral: [],
  };
  for (const s of signals) {
    const cat = s.category ?? "neutral";
    byCategory[cat].push(s);
  }

  const resolved: EarlyWarning[] = [];

  for (const cat of ["top", "bottom", "neutral"] as const) {
    const group = byCategory[cat];
    if (group.length === 0) continue;

    // 趋势方向过滤：见顶信号在价格显著低于 MA20 时有效性下降；企稳信号在显著高于 MA20 时有效性下降
    const effectiveGroup = group.filter(() => {
      if (cat === "top" && priceVsMA20 < -0.05) {
        // 价格远低于 MA20 时，见顶信号通常不可靠（处于下跌趋势反弹中）
        return false;
      }
      if (cat === "bottom" && priceVsMA20 > 0.05) {
        // 价格远高于 MA20 时，企稳信号通常不可靠（处于上升趋势回调中）
        return false;
      }
      return true;
    });

    const dims = uniqueDimensions(effectiveGroup);
    const dimCount = dims.length;

    for (const s of effectiveGroup) {
      const baseLevel = LEVEL_ORDER[s.level];
      let finalLevel = baseLevel;

      if (dimCount >= 3) {
        // 多维度共振：保留原 level
        finalLevel = baseLevel;
      } else if (dimCount === 2) {
        // 两维度：最高 warning
        finalLevel = Math.min(baseLevel, LEVEL_ORDER.warning);
      } else {
        // 单一维度
        if (s.dimension === "divergence") {
          // 背离类信号历史胜率已经处理过，允许保留 warning，但不单独给 critical
          finalLevel = Math.min(baseLevel, LEVEL_ORDER.warning);
        } else if (s.dimension === "volume") {
          // 量能信号单独出现也不下重结论
          finalLevel = Math.min(baseLevel, LEVEL_ORDER.warning);
        } else {
          // 单一 price / momentum / position 信号，最多 caution
          finalLevel = Math.min(baseLevel, LEVEL_ORDER.caution);
        }
      }

      if (finalLevel !== baseLevel) {
        resolved.push({ ...s, level: LEVEL_FROM_ORDER[finalLevel] });
      } else {
        resolved.push(s);
      }
    }
  }

  return resolved;
}

/**
 * 从价格/成交量序列计算近 N 日均量。
 */
export function calcAvgVolume(volumes: number[], days = 5): number {
  return avg(volumes.slice(-days));
}
