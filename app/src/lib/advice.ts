import type { ActionType } from "@/types/decision";
export interface AdviceLevels {
  support: number;
  resistance: number;
  addPrice: number;
  reducePrice: number;
  stopLoss: number;
  exitPrice: number;
}

/**
 * 根据操作动作、关键价位、当前仓位和信号冲突状态，生成条件化交易建议。
 * 用于解决“减仓 + 企稳信号”这类表面矛盾：把矛盾摊开成触发条件，
 * 让用户知道不同价格走势下该怎么操作。
 */
export function buildConditionalAdvice(
  action: ActionType,
  levels: AdviceLevels,
  userPositionPct: number,
  hasSignalConflict: boolean,
): string {
  const { support, resistance, addPrice, reducePrice, stopLoss, exitPrice } = levels;
  const add = addPrice.toFixed(2);
  const reduce = reducePrice.toFixed(2);
  const stop = stopLoss.toFixed(2);
  const exit = exitPrice.toFixed(2);
  const sup = support.toFixed(2);
  const res = resistance.toFixed(2);

  switch (action) {
    case "strong_buy":
    case "buy":
      return hasSignalConflict
        ? `短线有企稳信号，但尚未确认反转。回踩 ${add} 企稳可加仓，放量突破 ${res} 可追，跌破 ${stop} 止损。`
        : `回踩 ${add} 企稳可加仓，放量突破 ${res} 可追，跌破 ${stop} 止损。`;
    case "reduce":
      return hasSignalConflict
        ? `技术有企稳迹象，但当前仓位 ${userPositionPct}% 偏高。若反弹至 ${reduce} 附近减仓做T；若跌破 ${stop} 则进一步减仓；若回踩 ${add} 站稳可暂缓减仓。`
        : `价格涨至 ${reduce} 附近可减仓做T，守住利润；若跌破 ${stop} 则进一步减仓止损。`;
    case "sell":
      return `价格跌破 ${exit} 立即清仓止损。`;
    case "hold":
    default:
      return hasSignalConflict
        ? `当前仓位 ${userPositionPct}%，多空信号交织。若站稳 ${sup} 持有观望，反弹至 ${res} 可减仓，跌破 ${stop} 止损。`
        : `当前仓位 ${userPositionPct}%，趋势未走坏则持有，等待突破 ${res} 或回踩 ${add} 再做T。`;
  }
}
