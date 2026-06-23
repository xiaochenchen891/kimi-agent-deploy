import { eq } from "drizzle-orm";
import { getDb } from "../api/queries/connection";
import { users } from "../db/schema";
import { env } from "../api/lib/env";
import { signSessionToken } from "../api/kimi/session";

const TEST_EMAIL = "testuser@example.com";

async function main() {
  const db = getDb();

  let user = await db.query.users.findFirst({
    where: eq(users.email, TEST_EMAIL),
  });

  if (!user) {
    const [inserted] = await db.insert(users).values({
      email: TEST_EMAIL,
      name: "测试用户",
      role: "user",
      lastSignInAt: new Date(),
    });
    const userId = Number(inserted.insertId);
    user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  }

  if (!user) {
    throw new Error("创建/查询测试用户失败");
  }

  const payload = {
    id: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    clientId: env.appId,
  };

  const token = await signSessionToken(payload);
  console.log("userId:", user.id);
  console.log("email:", user.email);
  console.log("token:", token);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
