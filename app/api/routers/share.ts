import { z } from "zod";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, publicQuery } from "../middleware";
import { getDb } from "../queries/connection";
import { shareLinks } from "@db/schema";

const SHARE_LINK_TTL_DAYS = 30;
const TOKEN_LENGTH = 10;

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  // Fallback; real client IP usually provided by reverse proxy
  return "unknown";
}

// Simple in-memory sliding-window rate limiter for creating share links.
// In a multi-process deployment this should be replaced with Redis.
const createWindowMs = 60 * 1000;
const createLimitPerWindow = 10;
const rateLimitMap = new Map<string, number[]>();

function checkCreateRateLimit(ip: string): boolean {
  const now = Date.now();
  const timestamps = rateLimitMap.get(ip) ?? [];
  const windowStart = now - createWindowMs;
  const recent = timestamps.filter((t) => t > windowStart);
  if (recent.length >= createLimitPerWindow) {
    rateLimitMap.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateLimitMap.set(ip, recent);
  return true;
}

async function createUniqueToken(): Promise<string> {
  const db = getDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = nanoid(TOKEN_LENGTH);
    const existing = await db
      .select({ id: shareLinks.id })
      .from(shareLinks)
      .where(eq(shareLinks.token, token))
      .limit(1);
    if (existing.length === 0) return token;
  }
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Failed to generate unique share token",
  });
}

export const shareRouter = createRouter({
  createShareLink: publicQuery
    .input(
      z.object({
        data: z.string().min(1).max(5 * 1024 * 1024), // max 5 MB compressed payload
      })
    )
    .mutation(async ({ input, ctx }) => {
      const ip = getClientIp(ctx.req);
      if (!checkCreateRateLimit(ip)) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "分享链接生成过于频繁，请稍后再试",
        });
      }

      const db = getDb();
      const token = await createUniqueToken();
      const expiresAt = new Date(Date.now() + SHARE_LINK_TTL_DAYS * 24 * 60 * 60 * 1000);

      await db.insert(shareLinks).values({
        token,
        data: input.data,
        expiresAt,
      });

      return {
        token,
        expiresAt: expiresAt.toISOString(),
      };
    }),

  getShareLink: publicQuery
    .input(z.string().min(1).max(20))
    .query(async ({ input }) => {
      const db = getDb();
      const now = new Date();
      const rows = await db
        .select({ data: shareLinks.data, expiresAt: shareLinks.expiresAt })
        .from(shareLinks)
        .where(eq(shareLinks.token, input))
        .limit(1);

      const row = rows[0];
      if (!row) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "分享链接不存在或已过期",
        });
      }

      // Check expiration explicitly (index on expiresAt would help at scale)
      if (row.expiresAt && row.expiresAt <= now) {
        // Best-effort cleanup
        try {
          await db.delete(shareLinks).where(eq(shareLinks.token, input));
        } catch {
          // ignore cleanup errors
        }
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "分享链接已过期",
        });
      }

      return {
        data: row.data,
        expiresAt: row.expiresAt?.toISOString() ?? null,
      };
    }),
});
