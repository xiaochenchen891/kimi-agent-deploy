import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
const smsCodes: Record<string, { code: string; expire: number }> = {};
export const smsAuthRouter = createRouter({
  sendSmsCode: publicQuery.input(z.object({ phone: z.string().regex(/^1[3-9]\d{9}$/) })).mutation(async ({ input }) => {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    smsCodes[input.phone] = { code, expire: Date.now() + 5*60*1000 };
    console.log(`[SMS Demo] Code for ${input.phone}: ${code}`);
    return { success: true, message: "验证码已发送（测试模式）" };
  }),
  loginWithSms: publicQuery.input(z.object({ phone: z.string(), code: z.string().length(6) })).mutation(async ({ input }) => {
    const record = smsCodes[input.phone];
    if (!record || Date.now() > record.expire) return { success: false, error: "验证码无效或已过期" };
    if (record.code !== input.code) return { success: false, error: "验证码错误" };
    delete smsCodes[input.phone];
    return { success: true, message: "登录成功（测试模式）", phone: input.phone };
  }),
});
