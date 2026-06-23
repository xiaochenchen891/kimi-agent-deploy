/**
 * 市场压力 / 极端行情检测
 * 基于 marketSentiment 与个股涨跌幅判断当前市场状态。
 */

import type { MarketStress, MarketStressLevel } from "@/types/decision";
import { getMarketStressConfig, type MarketStressRule } from "../config/market-stress-config";

export interface MarketStressInput {
  marketScore: number | null;
  limitUpCount: number;
  limitDownCount: number;
  upCount?: number;
  downCount?: number;
  ret1d: number;
  /** 大盘研判综合得分（-100 ~ +100），用于辅助识别极端行情 */
  compositeScore?: number;
}

function formatReason(rule: MarketStressRule, value: number): string {
  return typeof rule.reason === "function" ? rule.reason(value) : rule.reason;
}

export function detectMarketStress(input: MarketStressInput): MarketStress {
  const { marketScore, limitUpCount, limitDownCount, upCount = 0, downCount = 0, ret1d, compositeScore } = input;
  const config = getMarketStressConfig();
  const reasons: string[] = [];
  let triggeredRule: MarketStressRule | undefined;

  // Market-wide stress: check most severe first
  for (const rule of config.rules) {
    if (
      rule.compositeScoreLe !== undefined &&
      compositeScore !== undefined &&
      compositeScore <= rule.compositeScoreLe
    ) {
      reasons.push(formatReason(rule, compositeScore));
      triggeredRule = rule;
      break;
    }
    if (rule.marketScoreLe !== undefined && marketScore !== null && marketScore <= rule.marketScoreLe) {
      reasons.push(formatReason(rule, marketScore));
      triggeredRule = rule;
      break;
    }
    if (rule.limitDownGt !== undefined && limitDownCount > rule.limitDownGt) {
      reasons.push(formatReason(rule, limitDownCount));
      triggeredRule = rule;
      break;
    }
    if (rule.upDownRatioLt !== undefined && downCount > 0 && upCount / downCount < rule.upDownRatioLt) {
      reasons.push(formatReason(rule, upCount / downCount));
      triggeredRule = rule;
      break;
    }
    if (rule.limitUpGt !== undefined && limitUpCount > rule.limitUpGt) {
      reasons.push(formatReason(rule, limitUpCount));
      triggeredRule = rule;
      break;
    }
  }

  let level: MarketStressLevel = "normal";
  if (triggeredRule?.level) {
    level = triggeredRule.level;
  } else if (reasons.some((r) => r.includes("极端") || r.includes("恐慌") || r.includes("普跌"))) {
    level = "extreme";
  } else if (reasons.length > 0) {
    level = "elevated";
  }

  // Individual limit move
  const threshold = config.individualLimitMoveThreshold;
  const individualLimitMove = ret1d >= threshold || ret1d <= -threshold;
  if (individualLimitMove) {
    reasons.push(`个股单日涨跌幅 ${ret1d.toFixed(2)}% 触及涨跌停，波动剧烈`);
  }

  return {
    level,
    reasons,
    individualLimitMove,
  };
}
