import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
import { fetchFundamentalData } from "../lib/fundamental-fetcher";
import { analyzeFundamental } from "../lib/analyzers/fundamental";

export const fundamentalRouter = createRouter({
  getFundamental: publicQuery
    .input(z.object({ ticker: z.string() }))
    .query(async ({ input }) => {
      const data = await fetchFundamentalData(input.ticker);
      const analysis = analyzeFundamental(data);
      return {
        ticker: data.ticker,
        raw: data.latestIndicator,
        forecast: data.forecast,
        express: data.express,
        analysis,
      };
    }),
});
