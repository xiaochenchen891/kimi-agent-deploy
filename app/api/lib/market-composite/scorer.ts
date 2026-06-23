import type { CompositeDimension, MarketCompositeResult, RawDimension, SourceStatus } from "./types";

export const DIMENSION_WEIGHTS: Record<string, number> = {
  citicFutures: 0.25,
  northbound: 0.20,
  margin: 0.15,
  futuresBasis: 0.15,
  marketBreadth: 0.10,
};

function scoreCiticFutures(net: number): number {
  if (net >= 30000) return 80;
  if (net >= 10000) return 50;
  if (net >= 0) return 20;
  if (net >= -10000) return -20;
  if (net >= -30000) return -50;
  return -80;
}

function scoreNorthbound(net: number): number {
  // unit: 百万元
  if (net >= 50000) return 80;
  if (net >= 10000) return 40;
  if (net >= -10000) return 0;
  if (net >= -50000) return -40;
  return -80;
}

function scoreMarginChange(changePct: number): number {
  if (changePct >= 0.5) return 60;
  if (changePct >= 0) return 30;
  if (changePct >= -0.5) return -30;
  return -60;
}

function scoreFuturesBasis(basisPct: number): number {
  if (basisPct >= 0.5) return 60;
  if (basisPct >= 0) return 30;
  if (basisPct >= -0.5) return -30;
  return -60;
}

function scoreMarketBreadth(ratio: number): number {
  if (ratio >= 2) return 80;
  if (ratio >= 1.5) return 50;
  if (ratio >= 0.67) return 0;
  if (ratio >= 0.5) return -50;
  return -80;
}

function buildDimension(name: string, raw: RawDimension, prev: RawDimension | null): CompositeDimension {
  let score = 0;
  switch (name) {
    case "citicFutures":
      score = scoreCiticFutures(raw.value);
      break;
    case "northbound":
      score = scoreNorthbound(raw.value);
      break;
    case "margin": {
      const changePct =
        prev?.status === "ok" && raw.status === "ok" && prev.value > 0
          ? ((raw.value - prev.value) / prev.value) * 100
          : 0;
      score = scoreMarginChange(changePct);
      break;
    }
    case "futuresBasis":
      score = scoreFuturesBasis(raw.value);
      break;
    case "marketBreadth":
      score = scoreMarketBreadth(raw.value);
      break;
  }

  const labels: Record<string, string> = {
    citicFutures: "中信期指",
    northbound: "北向资金",
    margin: "融资融券",
    futuresBasis: "期指基差",
    marketBreadth: "市场广度",
  };
  const units: Record<string, string> = {
    citicFutures: "手",
    northbound: "百万元",
    margin: "元",
    futuresBasis: "%",
    marketBreadth: "ratio",
  };

  return {
    name: name as CompositeDimension["name"],
    label: labels[name],
    value: raw.value,
    unit: units[name],
    score: raw.status === "error" ? 0 : score,
    weight: DIMENSION_WEIGHTS[name],
    status: raw.status,
    evidence: raw.evidence,
  };
}

function signalFromScore(score: number): MarketCompositeResult["signal"] {
  if (score >= 60) return "strong_bull";
  if (score >= 30) return "bull";
  if (score >= -30) return "neutral";
  if (score >= -60) return "bear";
  return "strong_bear";
}

function getSignalLabel(signal: MarketCompositeResult["signal"]): string {
  const map: Record<string, string> = {
    strong_bull: "强烈看多",
    bull: "看多",
    neutral: "震荡",
    bear: "看空",
    strong_bear: "强烈看空",
  };
  return map[signal];
}

function mainForceDirection(
  compositeScore: number,
  changeFromPrev: number | null,
  dimensions: CompositeDimension[],
): { mainForce: MarketCompositeResult["mainForce"]; label: string } {
  if (changeFromPrev === null) {
    return { mainForce: "neutral", label: "暂无环比数据，主力方向待观察" };
  }

  const strong = Math.abs(changeFromPrev) >= 10;
  const directions = dimensions
    .filter((d) => d.status === "ok" && ["citicFutures", "northbound", "margin"].includes(d.name))
    .map((d) => (d.score > 0 ? "bull" : d.score < 0 ? "bear" : "neutral"));

  const bullCount = directions.filter((d) => d === "bull").length;
  const bearCount = directions.filter((d) => d === "bear").length;

  if (compositeScore >= 30 && changeFromPrev > 0 && bullCount >= 2) {
    return {
      mainForce: "inflow",
      label: strong ? "主力大幅进场" : "主力进场",
    };
  }
  if (compositeScore <= -30 && changeFromPrev < 0 && bearCount >= 2) {
    return {
      mainForce: "outflow",
      label: strong ? "主力大幅离场" : "主力离场",
    };
  }
  return { mainForce: "neutral", label: "主力观望 / 分歧" };
}

export function computeComposite(
  date: string,
  rawMap: Record<string, RawDimension>,
  prevRawMap: Record<string, RawDimension> | null,
): MarketCompositeResult {
  const dimensionNames = Object.keys(DIMENSION_WEIGHTS);
  const dimensions = dimensionNames.map((name) =>
    buildDimension(name, rawMap[name], prevRawMap?.[name] ?? null),
  );

  const available = dimensions.filter((d) => d.status === "ok");
  const totalWeight = available.reduce((sum, d) => sum + d.weight, 0);

  let compositeScore = 0;
  if (totalWeight > 0) {
    compositeScore = Math.round(
      available.reduce((sum, d) => sum + d.score * (d.weight / totalWeight), 0),
    );
  }

  let prevScore: number | null = null;
  if (prevRawMap) {
    const prevDims = dimensionNames.map((name) =>
      buildDimension(name, prevRawMap[name], null),
    );
    const prevAvailable = prevDims.filter((d) => d.status === "ok");
    const prevTotalWeight = prevAvailable.reduce((sum, d) => sum + d.weight, 0);
    if (prevTotalWeight > 0) {
      prevScore = Math.round(
        prevAvailable.reduce((sum, d) => sum + d.score * (d.weight / prevTotalWeight), 0),
      );
    }
  }

  const changeFromPrev = prevScore !== null ? compositeScore - prevScore : null;
  const signal = signalFromScore(compositeScore);
  const signalLabel = getSignalLabel(signal);
  const { mainForce, label: mainForceLabel } = mainForceDirection(compositeScore, changeFromPrev, dimensions);

  const sourceStatus: Record<string, SourceStatus> = {};
  for (const d of dimensions) {
    sourceStatus[d.label] = d.status;
  }

  return {
    date,
    compositeScore,
    signal,
    signalLabel,
    mainForce,
    mainForceLabel,
    changeFromPrev,
    dimensions,
    sourceStatus,
  };
}
