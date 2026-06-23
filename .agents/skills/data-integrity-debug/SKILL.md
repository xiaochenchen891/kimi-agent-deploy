---
name: data-integrity-debug
description: Verify that the A-share decision system is using real data instead of fallback/placeholder/neutral values, and that decisions/actions are actually driven by the fetched data. Use after deploying changes, when debugging suspicious AI advice, or when the user explicitly says "no fake data" / "no fallback data".
---

# 数据真实性 & 决策一致性排查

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

结果解读：
- 全部 ✅：数据一致性基本没问题。
- 出现 ❌：按提示逐项排查。

## 常见 ❌ 含义

| 提示 | 含义 | 处理方向 |
|------|------|----------|
| `marketScore 为空` | Tushare `limit_list_d` 配额耗尽或当日无数据 | 确认日志/等待配额恢复 |
| `limitUpCount/limitDownCount 同时为 0` | 同上 | 同上 |
| `失败维度存在静默中性兜底（score=50）` | 某维度出错后仍返回 50 分 | 改为 `null` 或抛错，让调用方显式处理 |
| `静默 return 50` / `静默 score = 50` | 数据不足时默认给中性分 | 改为 `null` 并在 UI 提示“数据未获取” |
| `一致性测试未通过` | 决策输出与输入数据不一致 | 检查 `evidence`/`trigger`/`riskCheck.messages` |

## 手动复核（可选）

如果一键检查通过但仍不放心，可手动抽查：

```bash
# 大盘研判
curl -s 'http://localhost:3000/api/trpc/marketComposite.getComposite?input=%7B%7D' | python3 -m json.tool

# 市场情绪
curl -s 'http://localhost:3000/api/trpc/stock.getMarketSentiment?input=%7B%22json%22%3A%7B%7D%7D' | python3 -m json.tool

# 个股趋势研究
curl -s 'http://localhost:3000/api/trpc/stock.getTrendResearchScore?input=%7B%22json%22%3A%7B%22ticker%22%3A%22000001.SZ%22%7D%7D' | python3 -m json.tool
```

抽查重点：
- 每个维度的 `status` 为 `"ok"` 才参与得分；`"error"` 时不能有 50/0 等假分数。
- `compositeScore` 与 `techScore×45% + sentimentScore×25% + fundamentalScore×30%` 一致。
- `ai.analyzeStockDecisions` 的 `evidence`/`trigger`/`riskCheck.messages` 都引用真实输入字段。
- 如果 `unavailable: true`，前端必须显示“AI 服务不可用”。

## 修复原则

1. **不要静默返回中性值**：数据缺失时返回 `null` 或抛错。
2. **AI 建议必须带 `dataEvidence`**：没有证据的建议视为无效。
3. **操作建议方向必须与 evidence 一致**：我们已经加了后端一致性校验 `validateAdviceConsistency`，如果再发现冲突，优先补关键词或调整校验规则。
4. **前端对 `null` / `undefined` / `unavailable` 必须显式提示**，不能伪装成正常数据。
