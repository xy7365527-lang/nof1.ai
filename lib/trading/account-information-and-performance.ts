import { Position } from "ccxt";
import { binance, ensureMarketsLoaded, toFuturesSymbol } from "./biance";

export interface AccountInformationAndPerformance {
  currentPositionsValue: number;
  contractValue: number;
  totalCashValue: number;
  availableCash: number;
  currentTotalReturn: number;
  positions: Position[];
  sharpeRatio: number;
}

export async function getAccountInformationAndPerformance(
  initialCapital: number
): Promise<AccountInformationAndPerformance> {
  await ensureMarketsLoaded();
  const positions = await binance.fetchPositions();

  const currentPositionsValue = positions.reduce((acc, position) => {
    return acc + (Number(position.initialMargin) || 0) + (Number(position.unrealizedPnl) || 0);
  }, 0);

  const contractValue = positions.reduce((acc, position) => {
    return acc + (Number(position.contracts) || 0);
  }, 0);

  const currentCashValue = await binance.fetchBalance({ type: "future" });
  const totalCashValue = Number(currentCashValue.USDT?.total || 0);
  const availableCash = Number(currentCashValue.USDT?.free || 0);
  const currentTotalReturn =
    initialCapital === 0 ? 0 : (totalCashValue - initialCapital) / initialCapital;

  const unrealizedSum = positions.reduce((acc, position) => {
    return acc + (Number(position.unrealizedPnl) || 0);
  }, 0);

  const denominator = initialCapital === 0 ? 1 : unrealizedSum / initialCapital || 1;
  const sharpeRatio = denominator === 0 ? 0 : currentTotalReturn / denominator;

  return {
    currentPositionsValue,
    contractValue,
    totalCashValue,
    availableCash,
    currentTotalReturn,
    positions,
    sharpeRatio,
  };
}

export function formatAccountPerformance(
  accountPerformance: AccountInformationAndPerformance
) {
  const { currentTotalReturn, availableCash, totalCashValue, positions } = accountPerformance;

  const positionLines = positions
    .map((position) =>
      JSON.stringify({
        symbol: position.symbol ?? toFuturesSymbol("BTC/USDT"),
        quantity: position.contracts,
        entry_price: position.entryPrice,
        current_price: position.markPrice,
        liquidation_price: position.liquidationPrice,
        unrealized_pnl: position.unrealizedPnl,
        leverage: position.leverage,
        notional_usd: position.notional,
        side: position.side,
        stopLoss: position.info?.stopLossPrice,
        takeProfit: position.info?.takeProfitPrice,
      })
    )
    .join("\n");

  return `## HERE IS YOUR ACCOUNT INFORMATION & PERFORMANCE
Current Total Return (percent): ${(currentTotalReturn * 100).toFixed(2)}%
Available Cash: ${availableCash}
Current Account Value: ${totalCashValue}
Positions: ${positionLines}`;
}
