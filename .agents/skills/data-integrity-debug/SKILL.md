---
name: data-integrity-debug
description: Verify that the A-share decision system is using real data instead of fallback/placeholder/neutral values, that decisions/actions are actually driven by the fetched data, and that operation advice is not self-contradictory. Use after deploying changes, when debugging suspicious AI advice, or when the user explicitly says "no fake data" / "no fallback data". For general server health (code review, Docker deployment, disk cleanup), use the `health-check` skill instead.
---

# 数据真实性与决策一致性排查

部署后或怀疑“AI 建议跟数据对不上”时，优先运行一键检查：

```bash
cd app
npm run integrity:check
```

可改目标环境/股票：

```bash
API_BASE=http://app:3000 TICKER=688313.SH npm run integrity:check
```

脚本会自动检查：
1. 大盘研判、市场情绪、趋势研究接口返回是否真实。
2. 源码中是否有静默 `return 50` / `score = 50` / `return []` 等兜底。
3. `advisor` / `decision-consistency` 测试是否通过。
4. **（新增）** 操作建议是否与行情数据自相矛盾（如大跌却提示“上升趋势”）。
5. **（新增）** 源码中是否存在硬编码/编造数据、mock 数据残留。

> 部署一致性、磁盘清理已合并到 `health-check` skill。用户说 "check" 时会优先执行。

结果解读：
- 全部 ✅：数据一致性、部署一致性、建议一致性基本没问题。
- 出现 ❌：按提示逐项排查。

## 常见 ❌ 含义

| 提示 | 含义 | 处理方向 |
|------|------|----------|
| `marketScore 为空` | Tushare `limit_list_d` 配额耗尽或当日无数据 | 确认日志/等待配额恢复 |
| `limitUpCount/limitDownCount 同时为 0` | 同上 | 同上 |
| `失败维度存在静默中性兜底（score=50）` | 某维度出错后仍返回 50 分 | 改为 `null` 或抛错，让调用方显式处理 |
| `静默 return 50` / `静默 score = 50` | 数据不足时默认给中性分 | 改为 `null` 并在 UI 提示“数据未获取” |
| `操作建议与行情矛盾` | 如 `ret1d < -3%` 但建议文案含“上升趋势/拿住/突破” | 检查 `decision-engine-config.ts` 中的 `fullPositionLabel` 等文案是否趋势无关/错误 |
| `操作建议与见顶/企稳信号矛盾` | 如存在 strong `top` 信号但建议 `strong_buy` | 检查决策引擎是否读取了 `topSignals/bottomSignals` |
| `发现硬编码/mock 数据` | 源码中存在 `MOCK`、`mockData`、`hardcoded`、固定价格数组等 | 删除或改为配置化/从接口获取 |

## 手动复核（可选）

如果一键检查通过但仍不放心，可手动抽查：

```bash
# 大盘研判
curl -s 'http://localhost:3000/api/trpc/marketComposite.getComposite?input=%7B%7D' | python3 -m json.tool

# 市场情绪
curl -s 'http://localhost:3000/api/trpc/stock.getMarketSentiment?input=%7B%22json%22%3A%7B%7D%7D' | python3 -m json.tool

# 个股趋势研究
curl -s 'http://localhost:3000/api/trpc/stock.getTrendResearchScore?input=%7B%22json%22%3A%7B%22ticker%22%3A%22000001.SZ%22%7D%7D' | python3 -m json.tool

# 个股决策（检查建议是否与数据矛盾）
curl -s -X POST 'http://localhost:3000/api/trpc/ai.analyzeStockDecision' \
  -H 'Content-Type: application/json' \
  -d '{"json":{"ticker":"000001.SZ","prices":[10,10.1,10.2,10.3,10.4,10.5,10.6,10.7,10.8,10.9,11,10.9,10.7,10.5,10.3,10.1,9.9,9.7,9.5,9.3,9.1,8.9,8.7,8.5,8.3,8.1,7.9,7.7,7.5,7.3,7.1],"volumes":[1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000],"close":7.1,"rsi":30,"macd":-0.5,"macdDea":-0.3,"macdHist":-0.2,"ma5":7.5,"ma10":8.0,"ma20":8.5,"volRatio":0.8,"ret1d":-5.0,"ret5d":-10.0,"bbPos":20,"bias5":-5.0,"userPositionPct":100}}' | python3 -m json.tool
```

抽查重点：
- 每个维度的 `status` 为 `"ok"` 才参与得分；`"error"` 时不能有 50/0 等假分数。
- `compositeScore` 与 `techScore×45% + sentimentScore×25% + fundamentalScore×30%` 一致。
- `ai.analyzeStockDecisions` 的 `evidence`/`trigger`/`riskCheck.messages` 都引用真实输入字段。
- 如果 `unavailable: true`，前端必须显示“AI 服务不可用”。
- **建议文案必须与行情方向一致**：大跌时不能出现“上升趋势中拿住”，大涨时不能出现“下降趋势中观望”。
- **见顶/企稳信号必须与操作建议不矛盾**：出现 `topSignals` 时不应建议加仓，出现 `bottomSignals` 时不应建议清仓。

## 与其他 skill 的分工

- 用户说 **"check"** → 使用 `health-check` skill，覆盖代码审查 + Docker 部署一致性 + 磁盘清理。
- 用户说 **"no fake data" / "检查数据真实性" / "建议跟数据矛盾"** → 使用本 skill。

## 修复原则

1. **不要静默返回中性值**：数据缺失时返回 `null` 或抛错。
2. **AI 建议必须带 `dataEvidence`**：没有证据的建议视为无效。
3. **操作建议方向必须与 evidence 一致**：我们已经加了后端一致性校验 `validateAdviceConsistency`，如果再发现冲突，优先补关键词或调整校验规则。
4. **前端对 `null` / `undefined` / `unavailable` 必须显式提示**，不能伪装成正常数据。
5. **部署后先运行 `health-check`，再运行本 skill**：确认服务器代码已更新、无兜底/编造数据、建议不自相矛盾。
