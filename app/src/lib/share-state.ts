import LZString from "lz-string";
import type { Stock } from "@/types/stock";

export const SHARE_DATA_VERSION = 3;
export const SHARE_DATA_VERSION_FALLBACK = 2;

export interface SharePayload {
  d: string; // date string YYYY-MM-DD
  sd: Stock[];
  ph: Record<string, number[]>;
  vh: Record<string, number[]>;
  up: number[];
  v: number;
}

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getRealToday(): Date {
  const now = new Date();
  const day = now.getDay();
  if (day === 0) {
    // Sunday -> Friday
    const d = new Date(now);
    d.setDate(d.getDate() - 2);
    return d;
  }
  if (day === 6) {
    // Saturday -> Friday
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return d;
  }
  return now;
}

export function isStaleDate(d: Date): boolean {
  const today = getRealToday();
  const diffDays = (today.getTime() - d.getTime()) / 86400000;
  return Math.abs(diffDays) > 2;
}

export function clampUserPct(n: number): number {
  if (n === null || n === undefined || Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

export function buildSharePayload({
  date,
  stockData,
  priceHistory,
  volumeHistory,
  userPcts,
}: {
  date: Date;
  stockData: Stock[];
  priceHistory: Record<string, number[]>;
  volumeHistory: Record<string, number[]>;
  userPcts: number[];
}): SharePayload {
  return {
    d: formatDate(date),
    sd: stockData,
    ph: priceHistory,
    vh: volumeHistory,
    up: userPcts,
    v: SHARE_DATA_VERSION,
  };
}

export function encodeShareData(payload: SharePayload): string {
  const json = JSON.stringify(payload);
  return LZString.compressToEncodedURIComponent(json);
}

export function decodeShareData(raw: string): string | null {
  // v3: lz-string encoded
  const lz = LZString.decompressFromEncodedURIComponent(raw);
  if (lz) return lz;
  // v2 fallback: base64 encoded
  try {
    const bin = atob(raw);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function parseSharePayload(json: string): SharePayload | null {
  try {
    const data = JSON.parse(json) as SharePayload;
    if (data.v !== SHARE_DATA_VERSION && data.v !== SHARE_DATA_VERSION_FALLBACK) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
