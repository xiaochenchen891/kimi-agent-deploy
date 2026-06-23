/**
 * 市场压力/极端行情检测配置
 *
 * 把 market-stress.ts 中的硬编码阈值抽取为有序规则表，
 * 按“最严重优先”顺序匹配，匹配到即停止。
 */

import type { MarketStressLevel } from "@/types/decision";

export interface MarketStressRule {
  level: MarketStressLevel;
  reason: string | ((value: number) => string);
  /** 市场综合分阈值：marketScore <= threshold */
  marketScoreLe?: number;
  /** 跌停家数阈值：limitDownCount > threshold */
  limitDownGt?: number;
  /** 涨停家数阈值：limitUpCount > threshold */
  limitUpGt?: number;
  /** 上涨/下跌家数比阈值：upCount / downCount < threshold */
  upDownRatioLt?: number;
  /** 大盘研判综合得分阈值：compositeScore <= threshold */
  compositeScoreLe?: number;
}

export interface MarketStressConfig {
  rules: MarketStressRule[];
  /** 个股单日涨跌幅阈值（%），绝对值超过此值视为触及涨跌停 */
  individualLimitMoveThreshold: number;
}

function reason(template: string): (value: number) => string {
  return (value: number) => template.replace("{value}", String(value));
}

export const DEFAULT_MARKET_STRESS_CONFIG: MarketStressConfig = {
  rules: [
    {
      level: "extreme",
      compositeScoreLe: -60,
      reason: reason("大盘研判综合得分 {value}，处于极端弱势"),
    },
    {
      level: "extreme",
      marketScoreLe: 10,
      reason: reason("市场综合分数 {value}，处于极端状态"),
    },
    {
      level: "extreme",
      limitDownGt: 100,
      reason: reason("跌停家数 {value} 超过 100 家，市场恐慌"),
    },
    {
      level: "extreme",
      upDownRatioLt: 0.3,
      reason: reason("上涨/下跌家数比 {value}，市场普跌"),
    },
    {
      level: "elevated",
      compositeScoreLe: -30,
      reason: reason("大盘研判综合得分 {value}，市场情绪承压"),
    },
    {
      level: "elevated",
      marketScoreLe: 30,
      reason: reason("市场综合分数 {value}，情绪低迷"),
    },
    {
      level: "elevated",
      limitDownGt: 20,
      reason: reason("跌停家数 {value} 较多，谨慎操作"),
    },
    {
      level: "elevated",
      limitUpGt: 200,
      reason: reason("涨停家数 {value} 过多，情绪过热"),
    },
  ],
  individualLimitMoveThreshold: 10,
};

let configuredMarketStressConfig: MarketStressConfig = DEFAULT_MARKET_STRESS_CONFIG;

export function setMarketStressConfig(config: MarketStressConfig): void {
  configuredMarketStressConfig = config;
}

export function getMarketStressConfig(): MarketStressConfig {
  return configuredMarketStressConfig;
}
