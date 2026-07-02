import { createRouter, publicQuery } from "./middleware";
import { userStocksRouter } from "./routers/user-stocks";
import { authRouter } from "./auth-router";
import { smsRouter } from "./routers/sms";
import { emailRouter } from "./routers/email";
import { stockRouter } from "./routers/stock";
import { aiRouter } from "./routers/ai";
import { fundamentalRouter } from "./routers/fundamental";
import { predictionRouter } from "./routers/prediction";
import { shareRouter } from "./routers/share";
import { marketCompositeRouter } from "./routers/market-composite";
import { momentumPullbackRouter } from "./routers/momentum-pullback";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  userStocks: userStocksRouter,
  sms: smsRouter,
  email: emailRouter,
  stock: stockRouter,
  ai: aiRouter,
  fundamental: fundamentalRouter,
  prediction: predictionRouter,
  share: shareRouter,
  marketComposite: marketCompositeRouter,
  momentumPullback: momentumPullbackRouter,
});

export type AppRouter = typeof appRouter;