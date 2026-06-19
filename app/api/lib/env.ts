import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

export const env = {
  appId: required("APP_ID"),
  appSecret: required("APP_SECRET"),
  isProduction: process.env.NODE_ENV === "production",
  databaseUrl: required("DATABASE_URL"),
  kimiAuthUrl: required("KIMI_AUTH_URL"),
  kimiOpenUrl: required("KIMI_OPEN_URL"),
  ownerUnionId: process.env.OWNER_UNION_ID ?? "",
  wechatAppId: process.env.WECHAT_APP_ID ?? "",
  wechatAppSecret: process.env.WECHAT_APP_SECRET ?? "",
  wechatRedirectUri:
    process.env.WECHAT_REDIRECT_URI ??
    (process.env.NODE_ENV === "production"
      ? "https://your-domain.com"
      : "http://localhost:5173"),
  openaiApiKey: process.env.OPENAI_API_KEY || process.env.KIMI_API_KEY || "",
  openaiBaseUrl: process.env.OPENAI_BASE_URL || process.env.KIMI_BASE_URL || "https://api.moonshot.cn/v1",
  openaiModel: process.env.OPENAI_MODEL || process.env.KIMI_MODEL || "moonshot-v1-8k",
  aliyunAccessKey: process.env.ALIYUN_ACCESS_KEY ?? "",
  aliyunAccessSecret: process.env.ALIYUN_ACCESS_SECRET ?? "",
  smsSignName: process.env.SMS_SIGN_NAME ?? "",
  smsTemplateCode: process.env.SMS_TEMPLATE_CODE ?? "",
  smsMockMode: process.env.SMS_MOCK_MODE === "true",
  smtpHost: process.env.SMTP_HOST ?? "",
  smtpPort: process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587,
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  smtpFrom: process.env.SMTP_FROM ?? "",
};
