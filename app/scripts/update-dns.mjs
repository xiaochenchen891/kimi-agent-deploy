#!/usr/bin/env node
/**
 * 自动更新阿里云 DNS 解析记录
 * 用法：node scripts/update-dns.mjs
 * 需要 .env 里有 ALIYUN_ACCESS_KEY 和 ALIYUN_ACCESS_SECRET
 */
import "dotenv/config";
import { Config } from "@alicloud/openapi-client";
import module from "module";

const require = module.createRequire(import.meta.url);
const { default: Client, DescribeDomainRecordsRequest, UpdateDomainRecordRequest, AddDomainRecordRequest, SetDomainRecordStatusRequest } = require("@alicloud/alidns20150109");

const DOMAIN = "datastock.work";
const IP = "47.122.120.40";

async function main() {
  const accessKeyId = process.env.ALIYUN_ACCESS_KEY;
  const accessKeySecret = process.env.ALIYUN_ACCESS_SECRET;

  if (!accessKeyId || !accessKeySecret) {
    console.error("缺少 ALIYUN_ACCESS_KEY 或 ALIYUN_ACCESS_SECRET");
    process.exit(1);
  }

  const config = new Config({
    accessKeyId,
    accessKeySecret,
    endpoint: "alidns.cn-hangzhou.aliyuncs.com",
  });

  const client = new Client(config);

  for (const rr of ["@", "www"]) {
    console.log(`\n处理 ${rr === "@" ? DOMAIN : rr + "." + DOMAIN} ...`);

    const listReq = new DescribeDomainRecordsRequest({
      domainName: DOMAIN,
      RRKeyWord: rr,
      type: "A",
    });

    const listRes = await client.describeDomainRecords(listReq);
    const records = listRes.body.domainRecords.record;
    const record = records.find((r) => r.RR === rr && r.type === "A");

    if (record) {
      if (record.value === IP) {
        console.log(`  已指向 ${IP}，无需修改`);
      } else {
        console.log(`  发现记录指向 ${record.value}，准备修改为 ${IP}`);
        const updateReq = new UpdateDomainRecordRequest({
          recordId: record.recordId,
          RR: rr,
          type: "A",
          value: IP,
        });
        await client.updateDomainRecords(updateReq);
        console.log(`  已更新为 ${IP}`);
      }

      if (record.status === "DISABLE") {
        console.log(`  记录处于暂停状态，准备启用`);
        const statusReq = new SetDomainRecordStatusRequest({
          recordId: record.recordId,
          status: "ENABLE",
        });
        await client.setDomainRecordStatus(statusReq);
        console.log(`  已启用记录`);
      }
    } else {
      console.log(`  未找到 A 记录，准备添加 ${IP}`);
      const addReq = new AddDomainRecordRequest({
        domainName: DOMAIN,
        RR: rr,
        type: "A",
        value: IP,
      });
      await client.addDomainRecord(addReq);
      console.log(`  已添加 A 记录 ${IP}`);
    }
  }

  console.log("\n完成。DNS 生效可能需要几分钟。");
}

main().catch((err) => {
  console.error("失败:", err.message || err);
  process.exit(1);
});
