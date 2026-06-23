import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
import { getMarketComposite } from "../lib/market-composite";

const sourceStatusSchema = z.record(z.string(), z.enum(["ok", "error"]));

const dimensionSchema = z.object({
  name: z.enum(["citicFutures", "northbound", "margin", "futuresBasis", "marketBreadth"]),
  label: z.string(),
  value: z.number(),
  unit: z.string(),
  score: z.number().min(-100).max(100),
  weight: z.number(),
  status: z.enum(["ok", "error"]),
  evidence: z.string(),
});

export const marketCompositeRouter = createRouter({
  getComposite: publicQuery
    .input(z.object({}).optional())
    .output(
      z.object({
        date: z.string(),
        compositeScore: z.number(),
        signal: z.enum(["strong_bull", "bull", "neutral", "bear", "strong_bear"]),
        signalLabel: z.string(),
        mainForce: z.enum(["inflow", "outflow", "neutral"]),
        mainForceLabel: z.string(),
        changeFromPrev: z.number().nullable(),
        dimensions: z.array(dimensionSchema),
        sourceStatus: sourceStatusSchema,
      })
    )
    .query(async () => {
      const start = Date.now();
      const result = await getMarketComposite();
      console.log(`[marketComposite.getComposite] score=${result.compositeScore} signal=${result.signal} mainForce=${result.mainForce} duration=${Date.now() - start}ms`);
      return result;
    }),
});
