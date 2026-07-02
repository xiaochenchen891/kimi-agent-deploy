#!/usr/bin/env node
/**
 * 一键数据真实性、部署一致性与决策一致性检查
 * 用法：
 *   npm run integrity:check
 *   API_BASE=http://app:3000 TICKER=688313.SH npm run integrity:check
 */

import { spawnSync } from "node:child_process";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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

function info(msg) {
  console.log(`  ℹ️  ${msg}`);
}

async function getJson(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, opts);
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

function runCmdQuiet(cmd, opts = {}) {
  try {
    return execSync(cmd, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...opts }).trim();
  } catch {
    return "";
  }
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
    { label: "静默 return 50", cmd: "grep", args: ["-Rns", "return 50", "api/lib/analyzers/", "api/lib/momentum-pullback/", "src/lib/indicators.ts"] },
    { label: "静默 score = 50", cmd: "sh", args: ["-c", "grep -Rns 'score = 50' api/lib/analyzers/ api/lib/momentum-pullback/ src/lib/indicators.ts | grep -v 'baseline-neutral' || true"] },
    { label: "空数组兜底", cmd: "grep", args: ["-Rns", "return []", "api/lib/analyzers/", "api/lib/momentum-pullback/", "src/lib/indicators.ts"] },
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

function checkSourceFabrication() {
  section("3. 源码编造/hardcode/mock 数据扫描");
  const patterns = [
    { label: "mock 数据残留（业务数据）", cmd: "sh", args: ["-c", "grep -Rins 'mockdata\\|mock_data\\|MOCK' api/ src/ --include='*.ts' --include='*.tsx' | grep -v node_modules | grep -vi 'sms\\|test\\|spec' | head -20 || true"] },
    { label: "硬编码固定价格", cmd: "sh", args: ["-c", "grep -Rns 'close: *\\([0-9]\\+\\.[0-9]\\+\\|price: *\\([0-9]\\+\\.[0-9]\\+\\)' api/ src/ --include='*.ts' --include='*.tsx' | grep -v node_modules | grep -vi 'test\\|spec\\|storybook' | head -20 || true"] },
    { label: "硬编码数组作为数据兜底", cmd: "sh", args: ["-c", "grep -Rns 'return \\[' api/lib/analyzers/ api/lib/social-scraper.ts api/lib/market-data-cache.ts src/lib/indicators.ts --include='*.ts' | grep -v 'test\\|spec' | head -20 || true"] },
    { label: "TODO/FIXME 假数据", cmd: "sh", args: ["-c", "grep -Rins 'todo.*fake\\|fixme.*fake\\|假数据\\|占位数据\\|placeholder.*data' api/ src/ --include='*.ts' --include='*.tsx' | grep -v node_modules | grep -vi 'shadcn\\|select.tsx\\|不再使用\\|不显示' | head -20 || true"] },
    { label: "操作建议文案写死趋势方向", cmd: "sh", args: ["-c", "grep -Rns '上升趋势中\\|下降趋势中' api/ src/ --include='*.ts' --include='*.tsx' | grep -v node_modules | grep -v 'test\\|spec' | head -20 || true"] },
  ];

  for (const p of patterns) {
    const { stdout } = runCmd(p.cmd, p.args);
    const hits = stdout.split("\n").filter(Boolean);
    if (hits.length > 0) {
      warn(`${p.label} 命中 ${hits.length} 处：`);
      hits.slice(0, 5).forEach((h) => console.log(`     ${h}`));
    } else {
      ok(`未发现 ${p.label}`);
    }
  }
}

function checkTests() {
  section("4. 运行一致性校验测试");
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

function checkDeployment() {
  section("5. 部署一致性检查（本地代码 vs Docker 镜像/容器）");

  const projectRoot = path.resolve(process.cwd(), "..");

  // 5.1 git HEAD 时间
  const gitTimeStr = runCmdQuiet("git log -1 --format=%cI", { cwd: projectRoot });
  const gitCommit = runCmdQuiet("git rev-parse --short HEAD", { cwd: projectRoot });
  if (!gitTimeStr || !gitCommit) {
    warn("无法读取本地 git 提交信息");
    return;
  }
  const gitTime = new Date(gitTimeStr);
  info(`本地代码最新提交：${gitCommit} @ ${gitTime.toLocaleString()}`);

  // 5.2 Docker 镜像时间
  const imageInspect = runCmdQuiet("docker inspect --format='{{.Created}} {{.Id}}' kimi-agent-deploy-app:latest", { cwd: projectRoot });
  if (!imageInspect) {
    warn("本地未找到 Docker 镜像 kimi-agent-deploy-app:latest，可能尚未构建");
    return;
  }
  const [imageTimeStr, imageId] = imageInspect.split(" ");
  const imageTime = new Date(imageTimeStr);
  info(`本地镜像构建时间：${imageTime.toLocaleString()}，ID: ${imageId?.slice(0, 12) ?? "--"}`);

  if (imageTime < gitTime) {
    warn("Docker 镜像未包含最新代码（镜像构建时间早于 git 提交时间）");
  } else {
    ok("Docker 镜像构建时间不早于最新代码提交");
  }

  // 5.3 运行中容器使用的镜像
  const runningImage = runCmdQuiet("docker inspect --format='{{.Image}}' kimi-app", { cwd: projectRoot });
  if (!runningImage) {
    warn("未找到运行中的容器 kimi-app");
    return;
  }
  info(`运行中容器 image：${runningImage.slice(0, 12)}`);

  if (runningImage !== imageId) {
    warn("运行容器 kimi-app 使用的镜像与本地最新镜像不一致，服务器可能未更新");
  } else {
    ok("运行容器使用的是本地最新镜像");
  }
}

async function checkAdviceConsistency() {
  section("6. 操作建议一致性检查（建议 vs 行情数据是否矛盾）");

  // 构造两个极端场景：大跌满仓、大涨空仓
  const bearishInput = {
    ticker: "TEST.BEAR",
    prices: [10, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 11, 10.9, 10.7, 10.5, 10.3, 10.1, 9.9, 9.7, 9.5, 9.3, 9.1, 8.9, 8.7, 8.5, 8.3, 8.1, 7.9, 7.7, 7.5, 7.3, 7.1],
    volumes: Array(31).fill(1000),
    close: 7.1,
    rsi: 28,
    macd: -0.5,
    macdDea: -0.3,
    macdHist: -0.2,
    ma5: 7.5,
    ma10: 8.0,
    ma20: 8.5,
    volRatio: 0.8,
    ret1d: -5.5,
    ret5d: -12.0,
    bbPos: 20,
    bias5: -5.5,
    userPositionPct: 100,
  };

  const bullishInput = {
    ticker: "TEST.BULL",
    prices: bearishInput.prices.slice().reverse(),
    volumes: Array(31).fill(1000),
    close: 11.0,
    rsi: 72,
    macd: 0.5,
    macdDea: 0.3,
    macdHist: 0.2,
    ma5: 10.5,
    ma10: 10.0,
    ma20: 9.5,
    volRatio: 1.8,
    ret1d: 5.5,
    ret5d: 12.0,
    bbPos: 80,
    bias5: 5.5,
    userPositionPct: 0,
  };

  // 关键矛盾场景：均线仍多头排列（系统判为上升趋势），但当日大跌且满仓
  const mixedInput = {
    ticker: "TEST.MIXED",
    prices: [9.0, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 10.0, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 11.0, 11.1, 11.2, 11.1, 11.0, 10.9, 10.8, 10.7, 10.6, 10.5, 10.3],
    volumes: Array(31).fill(1000),
    close: 10.3,
    rsi: 45,
    macd: 0.1,
    macdDea: 0.05,
    macdHist: 0.05,
    ma5: 10.5,
    ma10: 10.2,
    ma20: 10.0,
    volRatio: 1.0,
    ret1d: -4.6,
    ret5d: -2.0,
    bbPos: 55,
    bias5: -1.9,
    userPositionPct: 100,
  };

  // 只检查方向性话术：大涨时不能唱空，大跌时不能唱多；减仓/观望/做T本身不一定是矛盾
  const bullishWords = ["上升趋势", "上升趋势中", "拿住", "积极做多"];
  const bearishWords = ["下降趋势", "下降趋势中", "止损", "清仓"];

  try {
    const payload = { json: [bearishInput, bullishInput, mixedInput] };
    const res = await getJson("/api/trpc/ai.analyzeStockDecisions?input=" + encodeURIComponent(JSON.stringify(payload)));
    const batch = jsonPath(res);
    const results = batch?.results || {};

    for (const { input, direction } of [{ input: bearishInput, direction: "bearish" }, { input: bullishInput, direction: "bullish" }, { input: mixedInput, direction: "mixed" }]) {
      const data = results[input.ticker];
      if (!data) {
        warn(`${input.ticker} 决策接口无返回`);
        continue;
      }
      const text = `${data.finalActionLabel || ""} ${data.actionLabel || ""} ${(data.evidence || []).join(" ")} ${data.trigger || ""} ${(data.riskCheck?.messages || []).join(" ")}`;
      const contradictions = [];
      if (direction === "bearish") {
        for (const w of bullishWords) {
          if (text.includes(w)) contradictions.push(w);
        }
      } else if (direction === "bullish") {
        for (const w of bearishWords) {
          if (text.includes(w)) contradictions.push(w);
        }
      } else if (direction === "mixed") {
        // 均线多头排列但当日大跌+满仓，若仍提示“上升趋势中”属于典型话术矛盾
        if (input.ret1d < -3 && text.includes("上升趋势")) {
          contradictions.push("上升趋势");
        }
        if (input.ret1d > 3 && text.includes("下降趋势")) {
          contradictions.push("下降趋势");
        }
      }
      if (contradictions.length > 0) {
        const labelMap = { bearish: "大跌", bullish: "大涨", mixed: "大跌但均线偏多" };
        warn(`${input.ticker}（${labelMap[direction]}）建议文案出现矛盾关键词：${[...new Set(contradictions)].join("、")}`);
      } else {
        ok(`${input.ticker} 建议文案未出现明显矛盾（finalAction=${data.finalAction}）`);
      }

      // 额外检查：见顶/企稳信号是否与动作矛盾（如果未来接口返回）
      if (data.signals && data.signals.length > 0) {
        const hasTop = data.signals.some((s) => /顶|见顶|top/i.test(s));
        const hasBottom = data.signals.some((s) => /底|企稳|bottom/i.test(s));
        if (hasTop && ["strong_buy", "buy"].includes(data.finalAction)) {
          warn(`${input.ticker} 存在见顶信号但建议买入，矛盾`);
        }
        if (hasBottom && ["sell"].includes(data.finalAction)) {
          warn(`${input.ticker} 存在企稳信号但建议清仓，矛盾`);
        }
      }
    }
  } catch (e) {
    warn(`决策接口调用失败：${e.message}`);
  }
}

function checkDiskSpace() {
  section("7. 服务器空间检查");

  const threshold = 80; // %

  // 根分区使用率
  const dfRoot = runCmdQuiet("df -h / | awk 'NR==2 {print $5,$4}'");
  if (dfRoot) {
    const [usePct, avail] = dfRoot.split(" ");
    const pct = parseInt(usePct.replace("%", ""), 10);
    info(`根分区使用率 ${usePct}，可用 ${avail}`);
    if (pct > threshold) {
      warn(`根分区使用率 ${usePct} 超过 ${threshold}%，建议清理`);
    } else {
      ok(`根分区空间充足`);
    }
  }

  // Docker 空间
  const dockerDf = runCmdQuiet("docker system df --format '{{.Type}} {{.TotalCount}} {{.Size}} {{.Reclaimable}}'");
  if (dockerDf) {
    info("Docker 空间占用：");
    dockerDf.split("\n").forEach((line) => info(`  ${line}`));
    const imagesLine = dockerDf.split("\n").find((l) => l.startsWith("Images"));
    if (imagesLine) {
      const parts = imagesLine.split(" ");
      const reclaimable = parts[3] || "";
      if (reclaimable.includes("GB") || reclaimable.includes("MB")) {
        const mb = parseFloat(reclaimable.replace(/[^0-9.]/g, "")) * (reclaimable.includes("GB") ? 1024 : 1);
        if (mb > 500) {
          warn(`Docker 镜像可回收空间 ${reclaimable}，可运行 docker image prune -f 或 docker system prune -a --volumes -f`);
        }
      }
    }
  }

  // 大日志文件
  const bigLogs = runCmdQuiet("find /var/lib/docker/containers -name '*.log' -size +50M 2>/dev/null | head -5");
  if (bigLogs) {
    const count = bigLogs.split("\n").filter(Boolean).length;
    warn(`发现 ${count} 个大于 50MB 的容器日志，建议 truncate 清理`);
  } else {
    ok("未发现超大容器日志");
  }
}

async function main() {
  console.log(`数据真实性检查 | API_BASE=${API_BASE} TICKER=${TICKER}`);
  await checkApi();
  checkSourceFallbacks();
  checkSourceFabrication();
  checkTests();
  checkDeployment();
  await checkAdviceConsistency();
  checkDiskSpace();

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
