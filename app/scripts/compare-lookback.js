const params = {
  startDate: "20260401",
  endDate: "20260703",
  backtestDays: 240,
  universeSize: 300,
  topCount: 10,
  minSlopeAngle: 40,
  minVolumeExpansion: 1.2,
  minBodySize: 2,
  min10DayReturn: 20,
  max10DayReturn: 80,
  minTrendScore: 60,
  minTotalScore: 65,
  minIndustryRankPct: 20,
  minMarketAdvancerRatio: 0.25,
  stopLossPct: -3,
  takeProfitPct: 0,
  entryMode: "breakout",
  exitMode: "nextOpen",
  entryBreakoutMult: 1.001,
  excludeSt: true,
  minPrice: 5,
  excludeLimitUp: false,
  minAmount: 100000000,
  maxEntryGapPct: 5,
  weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
};

async function run(lookbackDays) {
  const input = {
    json: {
      ...params,
      lookbackDays,
      entryLookbackDays: lookbackDays,
    },
  };
  const url = `http://localhost:3000/api/trpc/momentumPullback.walkForward?input=${encodeURIComponent(JSON.stringify(input))}`;
  const start = Date.now();
  const res = await fetch(url);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    console.error("Parse error:", text.slice(0, 200));
    throw e;
  }
  const payload = data?.result?.data?.json;
  const duration = Date.now() - start;
  return {
    lookbackDays,
    signals: payload?.totalSignals ?? 0,
    winRateOpen: payload?.overall?.winRateOpen ?? 0,
    avgOpenReturn: payload?.overall?.avgOpenReturn ?? 0,
    winRateClose: payload?.overall?.winRateClose ?? 0,
    avgCloseReturn: payload?.overall?.avgCloseReturn ?? 0,
    maxDrawdownOpen: payload?.overall?.maxDrawdownOpen ?? 0,
    duration,
  };
}

async function main() {
  console.log("对比 lookbackDays: 20, 30, 50（突破前高买入，次日开盘卖出）");
  console.log("区间：2026-04-01 ~ 2026-07-03");
  console.log("============================================================");
  for (const lookback of [20, 30, 50]) {
    try {
      const r = await run(lookback);
      console.log(`\nlookbackDays=${lookback}:`);
      console.log(`  信号数: ${r.signals}`);
      console.log(`  胜率(Open): ${r.winRateOpen.toFixed(1)}%`);
      console.log(`  平均收益(Open): ${r.avgOpenReturn.toFixed(2)}%`);
      console.log(`  胜率(Close): ${r.winRateClose.toFixed(1)}%`);
      console.log(`  平均收益(Close): ${r.avgCloseReturn.toFixed(2)}%`);
      console.log(`  最大单笔回撤: ${r.maxDrawdownOpen.toFixed(2)}%`);
      console.log(`  耗时: ${r.duration}ms`);
    } catch (e) {
      console.error(`lookbackDays=${lookback} 失败:`, e.message);
    }
  }
}

main();
