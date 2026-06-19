import { eq } from "drizzle-orm";
import * as schema from "@db/schema";
import type { InsertUser } from "@db/schema";
import { getDb } from "./connection";
import { env } from "../lib/env";

export async function findUserByUnionId(unionId: string) {
  const rows = await getDb()
    .select()
    .from(schema.users)
    .where(eq(schema.users.unionId, unionId))
    .limit(1);
  return rows.at(0);
}

export async function findUserByWechatOpenId(wechatOpenId: string) {
  const rows = await getDb()
    .select()
    .from(schema.users)
    .where(eq(schema.users.wechatOpenId, wechatOpenId))
    .limit(1);
  return rows.at(0);
}

export async function upsertUser(data: InsertUser) {
  const values = { ...data };
  const updateSet: Partial<InsertUser> = {
    lastSignInAt: new Date(),
    ...data,
  };

  if (
    values.role === undefined &&
    values.unionId &&
    values.unionId === env.ownerUnionId
  ) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  await getDb()
    .insert(schema.users)
    .values(values)
    .onDuplicateKeyUpdate({ set: updateSet });
}

export async function upsertWechatUser(data: {
  wechatOpenId: string;
  name?: string;
  avatar?: string;
}) {
  const existing = await findUserByWechatOpenId(data.wechatOpenId);

  if (existing) {
    // Update lastSignInAt
    await getDb()
      .update(schema.users)
      .set({
        name: data.name || existing.name,
        avatar: data.avatar || existing.avatar,
        lastSignInAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(schema.users.id, existing.id));
    return existing.id;
  }

  // Insert new user
  await getDb()
    .insert(schema.users)
    .values({
      wechatOpenId: data.wechatOpenId,
      name: data.name,
      avatar: data.avatar,
      lastSignInAt: new Date(),
    });

  const inserted = await findUserByWechatOpenId(data.wechatOpenId);
  return inserted?.id;
}
