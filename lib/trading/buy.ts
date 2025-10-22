import { executeBuy, TradeExecutionOptions } from "./order-executor";

export async function buy(options: TradeExecutionOptions = {}) {
  await executeBuy(options);
}
