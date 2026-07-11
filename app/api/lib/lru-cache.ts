/**
 * 简单的 LRU 缓存
 * - 支持最大容量限制，超过时淘汰最久未使用的条目
 * - 支持可选的 TTL（毫秒）
 */
export class LRUCache<K, V> {
  readonly maxSize: number;
  #cache = new Map<K, { value: V; expiresAt?: number }>();

  constructor(maxSize: number) {
    if (maxSize <= 0) throw new Error("LRUCache maxSize must be positive");
    this.maxSize = maxSize;
  }

  get(key: K): V | undefined {
    const entry = this.#cache.get(key);
    if (!entry) return undefined;

    if (entry.expiresAt !== undefined && Date.now() > entry.expiresAt) {
      this.#cache.delete(key);
      return undefined;
    }

    // 访问后移到最新位置
    this.#cache.delete(key);
    this.#cache.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs?: number): void {
    // 如果 key 已存在，先删除以保持最新顺序
    if (this.#cache.has(key)) {
      this.#cache.delete(key);
    } else if (this.#cache.size >= this.maxSize) {
      // 淘汰最久未使用的（Map 的第一个 key）
      const oldestKey = this.#cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.#cache.delete(oldestKey);
      }
    }

    const expiresAt = ttlMs !== undefined ? Date.now() + ttlMs : undefined;
    this.#cache.set(key, { value, expiresAt });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: K): boolean {
    return this.#cache.delete(key);
  }

  clear(): void {
    this.#cache.clear();
  }

  get size(): number {
    return this.#cache.size;
  }
}
