/**
 * 获取客户端真实 IP。
 *
 * 默认假设服务前面有 1 层反向代理（TRUSTED_PROXIES_COUNT=1）。
 * 此时 x-forwarded-for 大致为 "client, proxy1, proxy2, ..."，从右往左跳过可信代理后取客户端 IP。
 *
 * 如果未配置可信代理或 x-forwarded-for 不可信，直接回退到 socket remoteAddress。
 */
export function getClientIp(
  req: Request,
  remoteAddress?: string,
): string {
  const trustedProxyCount = Math.max(
    0,
    parseInt(process.env.TRUSTED_PROXIES_COUNT || "1", 10) || 0,
  );

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const ips = forwarded
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean);

    if (ips.length > 0) {
      // 可信代理数量 < 实际代理数量：从右侧跳过可信代理取客户端 IP
      const clientIndex = Math.max(0, ips.length - trustedProxyCount - 1);
      const candidate = ips[clientIndex];
      if (candidate) return candidate;
    }
  }

  return remoteAddress || "unknown";
}
