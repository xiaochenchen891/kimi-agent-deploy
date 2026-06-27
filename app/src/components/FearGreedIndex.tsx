import type { MarketSentimentData } from "@/components/MarketSentimentPanel";

interface FearGreedIndexProps {
  marketSentiment?: MarketSentimentData | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function FearGreedIndex({ marketSentiment }: FearGreedIndexProps) {
  const { value, label, color } = (() => {
    if (!marketSentiment) {
      return { value: 50, label: "数据加载中", color: "#9ca3af" };
    }

    const ratio = marketSentiment.upDownRatio ?? 1;
    const limitUp = marketSentiment.limitUpCount ?? 0;
    const limitDown = marketSentiment.limitDownCount ?? 0;
    const totalLimit = limitUp + limitDown || 1;

    // 涨跌家数比映射到 0-100，1.0 为中性 50
    const breadthScore = clamp((ratio / 2) * 100, 0, 100);

    // 涨停跌停比映射到 0-100，涨停多=贪婪，跌停多=恐慌
    const limitScore = clamp((limitUp / totalLimit) * 100, 0, 100);

    // 昨日涨停收益映射到 0-100
    const yest = marketSentiment.yesterdayLimitUpReturn;
    const yestScore = yest && yest.count >= 5
      ? clamp(50 + yest.avgReturn * 2000, 0, 100)
      : 50;

    // 主线板块强度映射到 0-100
    const mainline = marketSentiment.mainlineSectorStats;
    const mainlineScore = mainline
      ? clamp(50 + mainline.avgPctChg * 1500, 0, 100)
      : 50;

    const raw =
      breadthScore * 0.35 +
      limitScore * 0.25 +
      yestScore * 0.2 +
      mainlineScore * 0.2;

    const finalValue = Math.round(raw);

    if (finalValue <= 20) return { value: finalValue, label: "极度恐慌", color: "#991b1b" };
    if (finalValue <= 40) return { value: finalValue, label: "恐慌", color: "#dc2626" };
    if (finalValue <= 60) return { value: finalValue, label: "中性", color: "#ca8a04" };
    if (finalValue <= 80) return { value: finalValue, label: "贪婪", color: "#16a34a" };
    return { value: finalValue, label: "极度贪婪", color: "#15803d" };
  })();

  const description =
    value <= 20
      ? "市场情绪极度悲观，可能接近底部"
      : value <= 40
      ? "市场情绪偏悲观，谨慎操作"
      : value <= 60
      ? "市场情绪中性，按规则交易"
      : value <= 80
      ? "市场情绪偏乐观，注意风险"
      : "市场情绪极度乐观，警惕回调";

  return (
    <div className="p-4 bg-white rounded-2xl border border-slate-100 text-center">
      <div className="text-xs text-muted-foreground mb-3">市场情绪指数</div>
      <div
        className="w-[120px] h-[120px] rounded-full border-8 flex items-center justify-center mx-auto mb-3"
        style={{ borderColor: color }}
      >
        <div className="text-[28px] font-bold" style={{ color }}>
          {value}
        </div>
      </div>
      <div className="font-bold text-base" style={{ color }}>
        {label}
      </div>
      <div className="text-xs text-slate-400 mt-2">{description}</div>
    </div>
  );
}
