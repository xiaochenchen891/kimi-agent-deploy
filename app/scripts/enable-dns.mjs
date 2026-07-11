#!/usr/bin/env node
import "dotenv/config";
import { Config } from "@alicloud/openapi-client";
import module from "module";

const require = module.createRequire(import.meta.url);
const {
  default: Client,
  SetDomainRecordStatusRequest,
} = require("@alicloud/alidns20150109");

const RECORD_IDS = [
  "2071200143672076288", // @
  "2071200144413961216", // www
];

async function main() {
  const accessKeyId = process.env.ALIYUN_ACCESS_KEY;
  const accessKeySecret = process.env.ALIYUN_ACCESS_SECRET;

  const config = new Config({
    accessKeyId,
    accessKeySecret,
    endpoint: "alidns.cn-hangzhou.aliyuncs.com",
  });

  const client = new Client(config);

  for (const id of RECORD_IDS) {
    const req = new SetDomainRecordStatusRequest({
      recordId: id,
      status: "ENABLE",
    });
    await client.setDomainRecordStatus(req);
    console.log(`已启用记录 ${id}`);
  }
}

main().catch((err) => {
  console.error("失败:", err.message || err);
  process.exit(1);
});
