import { executeSell, TradeExecutionOptions } from "./order-executor";

export async function sell(options: TradeExecutionOptions = {}) {
  await executeSell(options);
}
