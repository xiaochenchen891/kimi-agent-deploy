import type { Stock } from "@/types/stock";

interface TradeReviewProps {
  stock: Stock;
  entryPrice: number;
  entryDate: string;
  positionPct?: number;
  currentPrice?: number;
}

export function TradeReview({ stock, entryPrice, entryDate, positionPct, currentPrice }: TradeReviewProps) {
  const price = currentPrice ?? stock.close;
  const pnl = ((price - entryPrice) / entryPrice) * 100;
  const isLoss = price < entryPrice;

  if (!isLoss || pnl > -5) return null;

  const reviews: { text: string; type: "bad" | "warn" | "tip" }[] = [];

  // 1. 入场价位分析
  if (entryPrice > (stock.resistance ?? stock.ma5 * 1.02)) {
    reviews.push({
      type: "bad",
      text: "入场时机不佳：买入价接近或高于压力位，追涨风险大",
    });
  } else if (entryPrice > stock.ma20) {
    reviews.push({
      type: "warn",
      text: "买入价高于20日均线，成本相对偏高",
    });
  }

  // 2. 仓位分析
  if (positionPct !== undefined && positionPct > 30) {
    reviews.push({
      type: "bad",
      text: `仓位过重：单票 ${positionPct}% 超过安全线 30%，放大亏损`,
    });
  } else if (positionPct !== undefined && positionPct > 15) {
    reviews.push({
      type: "warn",
      text: `单票仓位 ${positionPct}% 偏高，注意集中度`,
    });
  }

  // 3. 止损分析
  if (!stock.stopLoss) {
    reviews.push({
      type: "bad",
      text: "未设止损：没有止损纪律，亏损容易扩大",
    });
  } else if (price <= stock.stopLoss) {
    reviews.push({
      type: "bad",
      text: `已跌破止损位 ${stock.stopLoss.toFixed(2)} 元，建议执行风控`,
    });
  }

  // 4. 技术形态分析
  if (stock.ma5 < stock.ma10 && stock.ma10 < stock.ma20) {
    reviews.push({
      type: "bad",
      text: "均线空头排列：买入后趋势明显走坏",
    });
  }

  // 5. 板块分析
  if (stock.ret5d < -5) {
    reviews.push({
      type: "warn",
      text: `个股5日跌 ${stock.ret5d.toFixed(1)}%，短期动能较弱`,
    });
  }

  // 6. 改进建议
  reviews.push({
    type: "tip",
    text: "改进建议：单票仓位建议≤30%，买入前在支撑位附近设好止损位",
  });

  return (
    <div className="mt-4 p-4 bg-rose-50 border border-rose-200 rounded-xl">
      <div className="font-bold text-rose-700 text-sm mb-3">
        📋 AI 交易复盘（自 {entryDate} 买入，当前亏损 {pnl.toFixed(1)}%）
      </div>
      <div className="space-y-2">
        {reviews.map((item, idx) => (
          <div
            key={idx}
            className={`text-xs pl-3 border-l-2 ${
              item.type === "bad"
                ? "text-rose-700 border-rose-500"
                : item.type === "warn"
                ? "text-orange-700 border-orange-500"
                : "text-emerald-700 border-emerald-500"
            }`}
          >
            {item.text}
          </div>
        ))}
      </div>
    </div>
  );
}
