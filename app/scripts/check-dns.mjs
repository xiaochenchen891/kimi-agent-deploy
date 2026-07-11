#!/usr/bin/env node
import "dotenv/config";
import { Config } from "@alicloud/openapi-client";
import module from "module";

const require = module.createRequire(import.meta.url);
const { default: Client, DescribeDomainRecordsRequest } = require("@alicloud/alidns20150109");

const DOMAIN = "datastock.work";

async function main() {
  const accessKeyId = process.env.ALIYUN_ACCESS_KEY;
  const accessKeySecret = process.env.ALIYUN_ACCESS_SECRET;

  const config = new Config({
    accessKeyId,
    accessKeySecret,
    endpoint: "alidns.cn-hangzhou.aliyuncs.com",
  });

  const client = new Client(config);
  const req = new DescribeDomainRecordsRequest({ domainName: DOMAIN });
  const res = await client.describeDomainRecords(req);

  console.log(`域名: ${DOMAIN}`);
  console.log(`总记录数: ${res.body.totalCount}`);
  console.log("\n解析记录详情:");
  for (const r of res.body.domainRecords.record) {
    console.log(`  主机记录: ${r.RR}`);
    console.log(`  类型: ${r.type}`);
    console.log(`  记录值: ${r.value}`);
    console.log(`  状态: ${r.status}`);
    console.log(`  TTL: ${r.TTL}`);
    console.log(`  记录ID: ${r.recordId}`);
    console.log("---");
  }
}

main().catch((err) => {
  console.error("失败:", err.message || err);
  process.exit(1);
});
