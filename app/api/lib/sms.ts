import { Config } from "@alicloud/openapi-client";
import { env } from "./env";
import module from "module";

// 阿里云 SDK 是 CJS，ESM 直接 import 经常拿不到构造函数，用 createRequire 最稳
const require = module.createRequire(import.meta.url);
const $Dysmsapi20170525: any = require("@alicloud/dysmsapi20170525");
const Dysmsapi20170525: any = $Dysmsapi20170525.default ?? $Dysmsapi20170525;

export async function sendSmsCode(phone: string, code: string): Promise<boolean> {
  const {
    aliyunAccessKey,
    aliyunAccessSecret,
    smsSignName,
    smsTemplateCode,
    smsMockMode,
  } = env;

  // 测试模式：不调用真实短信接口，直接把验证码打印到服务端日志
  if (smsMockMode) {
    console.log(`[SMS MOCK] 手机号: ${phone}, 验证码: ${code}`);
    return true;
  }

  const missingVars = [
    !aliyunAccessKey && "ALIYUN_ACCESS_KEY",
    !aliyunAccessSecret && "ALIYUN_ACCESS_SECRET",
    !smsSignName && "SMS_SIGN_NAME",
    !smsTemplateCode && "SMS_TEMPLATE_CODE",
  ].filter(Boolean);

  if (missingVars.length > 0) {
    throw new Error(
      `阿里云短信环境变量未配置：${missingVars.join("、")}。如需本地测试，可设置 SMS_MOCK_MODE=true 开启模拟模式。`,
    );
  }

  const config = new Config({
    accessKeyId: aliyunAccessKey,
    accessKeySecret: aliyunAccessSecret,
    endpoint: "dysmsapi.aliyuncs.com",
  });

  const client = new Dysmsapi20170525(config);
  const request = new $Dysmsapi20170525.SendSmsRequest({
    phoneNumbers: phone,
    signName: smsSignName,
    templateCode: smsTemplateCode,
    templateParam: JSON.stringify({ code }),
  });

  const response = await client.sendSms(request);
  const body = response.body;
  if (body?.code !== "OK") {
    throw new Error(
      `短信发送失败: ${body?.code} - ${body?.message || "unknown"} (RequestId: ${body?.requestId || "-"})`,
    );
  }

  return true;
}
