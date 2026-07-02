import { getDb } from "../api/queries/connection";

async function main() {
  const db = getDb();
  const tables = await db.execute("show tables");
  console.log("Tables:", (tables.rows as any[]).map((r) => Object.values(r)[0]).slice(0, 30));

  const allTables = (tables.rows as any[]).map((r) => String(Object.values(r)[0]));
  const relevant = allTables.filter((t) => /daily|price|bar|market|stock|kline/i.test(t));
  console.log("\nRelevant tables:", relevant);

  for (const t of relevant) {
    try {
      const cols = await db.execute(`show columns from \`${t}\``);
      const colNames = (cols.rows as any[]).map((r) => r.Field);
      if (colNames.includes("trade_date") || colNames.includes("date") || colNames.includes("tradeDate")) {
        const dateCol = colNames.includes("trade_date") ? "trade_date" : colNames.includes("date") ? "date" : "tradeDate";
        const minmax = await db.execute(`select min(\`${dateCol}\`) as min_dt, max(\`${dateCol}\`) as max_dt, count(*) as cnt from \`${t}\``);
        console.log(`\nTable ${t} (${dateCol}):`, minmax.rows[0]);
      }
    } catch (e: any) {
      console.log(`skip ${t}: ${e.message}`);
    }
  }

  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
