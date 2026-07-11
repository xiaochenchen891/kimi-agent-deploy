#!/bin/bash
# 磁盘清理脚本
# 建议通过 cron 每日运行：0 3 * * * /root/kimi-agent-deploy/scripts/disk-cleanup.sh

set -e

LOG_FILE="/var/log/disk-cleanup.log"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

log "开始磁盘清理..."
BEFORE=$(df -h / | awk 'NR==2 {print $5}')
log "清理前磁盘使用率: $BEFORE"

# 1. 清理 journal 日志（保留最近 7 天）
log "清理 journal 日志..."
journalctl --vacuum-time=7d >> "$LOG_FILE" 2>&1 || true

# 2. 清理 Docker build cache
log "清理 Docker build cache..."
docker builder prune -f >> "$LOG_FILE" 2>&1 || true
docker buildx prune -f -a >> "$LOG_FILE" 2>&1 || true

# 3. 清理 dangling Docker 镜像
log "清理 dangling Docker 镜像..."
docker image prune -f >> "$LOG_FILE" 2>&1 || true

# 4. 清理 npm 缓存
log "清理 npm 缓存..."
npm cache clean --force >> "$LOG_FILE" 2>&1 || true

# 5. 清理 /tmp 下超过 7 天的文件
log "清理旧临时文件..."
find /tmp -type f -mtime +7 -delete >> "$LOG_FILE" 2>&1 || true

# 6. 清理 Tushare 缓存中超过 90 天的旧文件
log "清理旧 Tushare 缓存..."
find /root/kimi-agent-deploy/app/.cache/tushare -type f -mtime +90 -delete >> "$LOG_FILE" 2>&1 || true

# 6.1 清理容器内 Tushare 缓存：市场日线保留近两年，个股缓存保留 90 天
log "清理容器内 Tushare 缓存..."
TWO_YEARS_AGO=$(date -d '2 years ago' +%Y%m%d)
docker exec kimi-app sh -c "
  find /app/.cache/tushare/market -type f -name '*.json' 2>/dev/null | while read f; do
    d=\$(basename \$f .json);
    if [ \"\$d\" -lt \"$TWO_YEARS_AGO\" ] 2>/dev/null; then rm -f \$f; fi
  done
  find /app/.cache/tushare/stock -type f -name '*.json' -mtime +90 -delete 2>/dev/null || true
" >> "$LOG_FILE" 2>&1 || true

# 7. 清理 VS Code Server 旧版本（保留最近 5 个）
log "清理旧 VS Code Server..."
VSCODE_CLI_DIR="/root/.vscode-server/cli"
if [ -d "$VSCODE_CLI_DIR" ]; then
  ls -t "$VSCODE_CLI_DIR" | tail -n +6 | while read -r dir; do
    rm -rf "$VSCODE_CLI_DIR/$dir"
  done
fi

AFTER=$(df -h / | awk 'NR==2 {print $5}')
log "清理后磁盘使用率: $AFTER"
log "磁盘清理完成。"
