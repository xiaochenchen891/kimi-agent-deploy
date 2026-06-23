#!/usr/bin/env node
/**
 * 一键数据真实性 & 决策一致性检查
 * 用法：
 *   npm run integrity:check
 *   API_BASE=http://app:3000 TICKER=688313.SH npm run integrity:check
 */

import { spawnSync } from "node:child_process";

const API_BASE = process.env.API_BASE || "http://localhost:3000";
const TICKER = process.env.TICKER || "000001.SZ";
const issues = [];

function ok(msg) {
  console.log(`  ✅ ${msg}`);
}

function warn(msg) {
  console.log(`  ❌ ${msg}`);
  issues.push(msg);
}

async function getJson(path) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function jsonPath(res) {
  return res?.result?.data?.json;
}

function section(title) {
  console.log(`\n${title}`);
}

function runCmd(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    shell: false,
    ...opts,
  });
  return {
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    status: result.status,
  };
}

async function checkApi() {
  section("1. API 数据真实性检查");

  // 大盘研判
  try {
    const data = jsonPath(await getJson("/api/trpc/marketComposite.getComposite?input=%7B%7D"));
    if (!data) {
      warn("marketComposite.getComposite 无返回");
    } else {
      const okDims = data.dimensions?.filter((d) => d.status === "ok") || [];
      const errDims = data.dimensions?.filter((d) => d.status === "error") || [];
      if (okDims.length === 0) {
        warn("所有大盘研判维度均失败");
      } else {
        ok(`大盘研判 ${okDims.length}/${data.dimensions.length} 个维度正常，综合分 ${data.compositeScore}`);
      }
      const fakeNeutral = errDims.some((d) => d.score === 50);
      if (fakeNeutral) {
        warn(`失败维度存在静默中性兜底（score=50）：${errDims.filter((d) => d.score === 50).map((d) => d.name).join(", ")}`);
      }
    }
  } catch (e) {
    warn(`marketComposite.getComposite 调用失败：${e.message}`);
  }

  // 市场情绪
  try {
    const data = jsonPath(await getJson("/api/trpc/stock.getMarketSentiment?input=%7B%22json%22%3A%7B%7D%7D"));
    if (!data) {
      warn("stock.getMarketSentiment 无返回");
    } else {
      if (data.marketScore == null) {
        const reasonMap = {
          quota_exhausted: "Tushare 配额耗尽或接口异常",
          no_data: "当日无涨跌停数据",
          no_matching_rule: "无匹配评分规则",
        };
        const reason = reasonMap[data.marketDataStatus] || data.marketScoreSource || "未说明原因";
        warn(`marketScore 为空（${reason}）`);
      } else {
        ok(`marketScore=${data.marketScore}`);
      }
      if (data.limitUpCount === 0 && data.limitDownCount === 0) {
        warn("limitUpCount/limitDownCount 同时为 0，可能是 limit_list_d 配额耗尽");
      }
    }
  } catch (e) {
    warn(`stock.getMarketSentiment 调用失败：${e.message}`);
  }

  // 趋势研究
  try {
    const input = encodeURIComponent(JSON.stringify({ json: { ticker: TICKER } }));
    const data = jsonPath(await getJson(`/api/trpc/stock.getTrendResearchScore?input=${input}`));
    if (!data) {
      warn("stock.getTrendResearchScore 无返回");
    } else {
      const expected = Math.round(
        data.techScore * 0.45 + data.sentimentScore * 0.25 + data.fundamentalScore * 0.30
      );
      if (Math.abs(data.compositeScore - expected) > 1) {
        warn(`综合分 ${data.compositeScore} 与公式结果 ${expected} 不一致`);
      } else {
        ok(`趋势研究综合分 ${data.compositeScore}，三维度公式一致`);
      }
    }
  } catch (e) {
    warn(`stock.getTrendResearchScore 调用失败：${e.message}`);
  }
}

function checkSourceFallbacks() {
  section("2. 源码兜底模式扫描");
  const patterns = [
    { label: "静默 return 50", cmd: "grep", args: ["-Rns", "return 50", "api/lib/analyzers/", "src/lib/indicators.ts"] },
    { label: "静默 score = 50", cmd: "sh", args: ["-c", "grep -Rns 'score = 50' api/lib/analyzers/ src/lib/indicators.ts | grep -v 'baseline-neutral' || true"] },
    { label: "空数组兜底", cmd: "grep", args: ["-Rns", "return []", "api/lib/analyzers/", "src/lib/indicators.ts"] },
  ];

  for (const p of patterns) {
    const { stdout, status } = runCmd(p.cmd, p.args);
    const hits = stdout.split("\n").filter(Boolean);
    if (status === 0 && hits.length > 0) {
      warn(`${p.label} 命中 ${hits.length} 处：`);
      hits.slice(0, 5).forEach((h) => console.log(`     ${h}`));
    } else {
      ok(`未发现 ${p.label}`);
    }
  }
}

function checkTests() {
  section("3. 运行一致性校验测试");
  const { status, stdout, stderr } = runCmd("npm", [
    "test",
    "--",
    "api/lib/advisor.test.ts",
    "api/lib/analyzers/decision-consistency.test.ts",
  ]);
  if (status !== 0) {
    warn("一致性测试未通过");
    console.log(stderr || stdout);
  } else {
    ok("advisor / decision-consistency 测试通过");
  }
}

async function main() {
  console.log(`数据真实性检查 | API_BASE=${API_BASE} TICKER=${TICKER}`);
  await checkApi();
  checkSourceFallbacks();
  checkTests();

  section("结果");
  if (issues.length === 0) {
    console.log("✅ 未发现明显数据一致性问题");
    process.exit(0);
  } else {
    console.log(`❌ 发现 ${issues.length} 个问题，请逐项排查`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
