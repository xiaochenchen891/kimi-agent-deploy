/**
 * 按用户隔离的 localStorage 封装。
 *
 * 问题背景：同一台设备上多个邮箱用户登录时，如果使用全局固定的 localStorage key，
 * 后登录的用户会读取到前一个用户留下的自选股、仓位、关键词等数据。
 * 本模块通过把 userId 作为 key 前缀，保证不同用户数据互不干扰。
 */

const LEGACY_KEYS = [
  "stock_data",
  "position_pcts",
  "focus_keywords",
  "price_history",
  "volume_history",
  "high_history",
  "low_history",
  "date_history",
  "selected_ticker",
  "current_date",
];

/** 构造带用户前缀的 key。未登录时使用临时匿名命名空间。 */
export function userStorageKey(userId: string | null | undefined, key: string): string {
  const ns = userId && userId.trim() ? `u:${userId}` : "u:anonymous";
  return `${ns}:${key}`;
}

/** 读取当前用户的 localStorage 值。 */
export function getUserItem(userId: string | null | undefined, key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(userStorageKey(userId, key));
  } catch {
    return null;
  }
}

/** 写入当前用户的 localStorage 值。 */
export function setUserItem(userId: string | null | undefined, key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(userStorageKey(userId, key), value);
  } catch {
    /* ignore */
  }
}

/** 移除当前用户的 localStorage 值。 */
export function removeUserItem(userId: string | null | undefined, key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(userStorageKey(userId, key));
  } catch {
    /* ignore */
  }
}

/** 清理当前用户的所有业务 localStorage。 */
export function clearUserStorage(userId: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEGACY_KEYS) {
      localStorage.removeItem(userStorageKey(userId, key));
    }
  } catch {
    /* ignore */
  }
}

/** 清理遗留的全局 key（旧版本数据）。 */
export function clearLegacyStorage(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEGACY_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    /* ignore */
  }
}
