---
name: health-check
description: Run a comprehensive health check on the project. Use when the user says "check", "health check", "检查下项目", or wants a one-stop review covering code quality, Docker deployment consistency, and server disk cleanup.
---

# 项目健康检查（一键 check）

用户说 "check" 时，按顺序执行以下三项检查，给出一份汇总报告：

1. **代码审查**：找出当前代码中最需要优化的 1 个点。
2. **Docker 部署一致性**：确认运行容器是否使用了最新本地代码。
3. **服务器磁盘清理**：检查磁盘/Docker 占用并释放可回收空间。

## 触发词

- "check"
- "health check"
- "检查下项目"
- "一键检查"
- "全面检查"

## 1. 代码审查

每次只找 **1 个最需要优化的点**，优先级：

1. 业务逻辑错误 / 决策风险
2. 性能瓶颈（重复计算、低效循环）
3. 类型安全 / 空值处理
4. 可维护性 / 重复代码

扫描范围：
- `app/src/lib/`
- `app/api/lib/analyzers/`
- `app/api/routers/`
- 配置一致性

输出格式：

```
## 代码：最需要优化的 1 个点
**位置**：`app/xxx/xxx.ts:行号`
**问题**：一句话描述
**影响**：为什么这是最要紧的
**建议**：具体怎么改
**是否可自动修复**：是 / 否
```

## 2. Docker 部署一致性检查 + 自动重建

检查本地代码、Docker 镜像、运行容器是否一致。

```bash
cd /root/kimi-agent-deploy

# 本地代码提交时间
git log -1 --format="%cd" --date=iso

# 本地镜像
docker inspect --format='创建时间: {{.Created}}\n镜像ID: {{.Id}}' kimi-agent-deploy-app:latest 2>/dev/null || echo "镜像不存在"

# 运行容器
docker inspect --format='状态: {{.State.Status}}\n使用镜像: {{.Image}}' kimi-app 2>/dev/null || echo "容器未运行"
```

判断：
- 镜像创建时间 < 代码提交时间 → 需要重新 build
- 容器 image id ≠ 本地镜像 id → 需要重启容器
- 容器未运行 → 需要启动

**只要检查发现不一致，check 的最后一步就是自动执行重建：**

```bash
cd /root/kimi-agent-deploy
docker compose down app
docker compose up -d --build app
```

重建完成后再次检查容器状态和镜像 ID，确认服务已启动。

## 3. 服务器磁盘与 Docker 清理

说明：Docker 镜像/容器/缓存默认存在 `/var/lib/docker`，通常与根分区 `/` 是同一块磁盘。

检查命令：

```bash
df -h /
docker system df -v
find /var/lib/docker/containers -name '*.log' -size +100M -exec ls -lh {} \; 2>/dev/null
```

安全清理（优先执行）：

```bash
# 清理已停止容器、悬空镜像、悬空构建缓存、未使用网络
docker system prune -f

# 清理 npm 缓存
npm cache clean --force

# 清空大于 100MB 的容器日志
find /var/lib/docker/containers -name '*.log' -size +100M -exec sh -c 'truncate -s 0 "$1"' _ {} \;

# 清理 /tmp 下超过 7 天的临时文件
find /tmp -type f -atime +7 -delete 2>/dev/null
```

深度清理（需用户确认）：

```bash
# 删除所有未使用镜像、容器、网络、卷、缓存
docker system prune -a --volumes -f
```

## 输出汇总格式

```
# 项目健康检查报告

## 1. 代码审查
[发现问题 / 当前无明显缺陷]
位置/问题/建议...

## 2. Docker 部署一致性
[一致 / 不一致]
本地代码：...
本地镜像：...
运行容器：...
结论：...

## 3. 磁盘清理
磁盘使用率：...
Docker 可回收：...
清理结果：...

## 后续行动
- [ ] 修复代码问题
- [ ] 重新部署 Docker
- [ ] 执行深度清理
```

## 规则

- 先检查，再清理；深度清理前必须确认。
- 代码审查只找 1 个点，不罗列。
- 部署不一致时给出明确的重新部署命令。
- 磁盘不紧张时只做检查，不自动清理。
