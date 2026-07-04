import nodemailer from "nodemailer";
import { env } from "./env";

function createTransporter() {
  const { smtpHost, smtpPort, smtpUser, smtpPass } = env;
  if (!smtpHost || !smtpUser || !smtpPass) {
    throw new Error("邮件服务环境变量未配置：SMTP_HOST、SMTP_USER、SMTP_PASS");
  }
  return nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });
}

export async function sendEmailCode(to: string, code: string): Promise<boolean> {
  const { smtpFrom } = env;
  if (!smtpFrom) throw new Error("邮件服务环境变量未配置：SMTP_FROM");

  await createTransporter().sendMail({
    from: smtpFrom,
    to,
    subject: "登录验证码",
    text: `您的登录验证码是：${code}，5分钟内有效。如非本人操作，请忽略。`,
    html: `<p>您的登录验证码是：<strong>${code}</strong></p><p>5分钟内有效。如非本人操作，请忽略。</p>`,
  });

  return true;
}

export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  html?: string,
): Promise<boolean> {
  const { smtpFrom } = env;
  if (!smtpFrom) throw new Error("邮件服务环境变量未配置：SMTP_FROM");

  await createTransporter().sendMail({
    from: smtpFrom,
    to,
    subject,
    text,
    html: html ?? text,
  });

  return true;
}
