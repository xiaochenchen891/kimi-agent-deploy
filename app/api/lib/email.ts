import nodemailer from "nodemailer";
import { env } from "./env";

export async function sendEmailCode(to: string, code: string): Promise<boolean> {
  const {
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    smtpFrom,
  } = env;

  const missingVars = [
    !smtpHost && "SMTP_HOST",
    !smtpPort && "SMTP_PORT",
    !smtpUser && "SMTP_USER",
    !smtpPass && "SMTP_PASS",
    !smtpFrom && "SMTP_FROM",
  ].filter(Boolean);

  if (missingVars.length > 0) {
    throw new Error(
      `邮件服务环境变量未配置：${missingVars.join("、")}`,
    );
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  await transporter.sendMail({
    from: smtpFrom,
    to,
    subject: "登录验证码",
    text: `您的登录验证码是：${code}，5分钟内有效。如非本人操作，请忽略。`,
    html: `<p>您的登录验证码是：<strong>${code}</strong></p><p>5分钟内有效。如非本人操作，请忽略。</p>`,
  });

  return true;
}
