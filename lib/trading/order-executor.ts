import { binance, ensureLeverage, ensureMarketsLoaded, toFuturesSymbol } from "./biance";

type TradeSide = "long" | "short";

export interface TradeExecutionOptions {
  symbol?: string;
  amount?: number;
  leverage?: number;
  stopLoss?: number;
  takeProfit?: number;
  percentage?: number;
}

interface PositionSnapshot {
  side: TradeSide;
  size: number;
  entryPrice: number;
  markPrice: number;
}

const DEFAULT_SYMBOL = process.env.DEFAULT_TRADE_SYMBOL ?? "BTC/USDT";
const DEFAULT_AMOUNT = Number(process.env.DEFAULT_TRADE_AMOUNT ?? "0.001");

/**
 * Fetch the current futures position for a symbol.
 */
async function fetchCurrentPosition(symbol: string): Promise<PositionSnapshot | null> {
  await ensureMarketsLoaded();

  const futuresSymbol = toFuturesSymbol(symbol);
  const positions = await binance.fetchPositions([futuresSymbol]);
  const match = positions.find((pos) => {
    if (pos.symbol === futuresSymbol) return true;
    if (typeof pos.info?.symbol === "string") {
      return pos.info.symbol === futuresSymbol.replace("/", "");
    }
    return false;
  });

  if (!match) {
    return null;
  }

  const rawAmt =
    typeof match.info?.positionAmt !== "undefined"
      ? Number(match.info.positionAmt)
      : typeof match.contracts !== "undefined"
      ? Number(match.contracts)
      : 0;

  if (!rawAmt) {
    return null;
  }

  const side: TradeSide = rawAmt > 0 ? "long" : "short";
  const size = Math.abs(rawAmt);
  const entryPrice = Number(match.entryPrice ?? match.info?.entryPrice ?? 0);
  const markPrice = Number(match.markPrice ?? match.info?.markPrice ?? 0);

  return { side, size, entryPrice, markPrice };
}

async function closePosition(symbol: string, position: PositionSnapshot, percentage = 100) {
  const futuresSymbol = toFuturesSymbol(symbol);
  const qty = position.size * Math.min(Math.max(percentage, 0), 100) * 0.01;

  if (qty <= 0) {
    return;
  }

  const orderSide = position.side === "long" ? "sell" : "buy";
  await binance.createOrder(futuresSymbol, "market", orderSide, qty, undefined, {
    reduceOnly: true,
  });
}

async function openPosition(symbol: string, side: TradeSide, amount: number, leverage?: number) {
  const futuresSymbol = toFuturesSymbol(symbol);

  await ensureLeverage(futuresSymbol, leverage);
  if (amount <= 0) {
    return;
  }

  const orderSide = side === "long" ? "buy" : "sell";
  await binance.createOrder(futuresSymbol, "market", orderSide, amount, undefined, {
    reduceOnly: false,
  });
}

async function applyStops(
  symbol: string,
  side: TradeSide,
  amount: number,
  stops: { stopLoss?: number; takeProfit?: number }
) {
  const futuresSymbol = toFuturesSymbol(symbol);
  const counterSide = side === "long" ? "sell" : "buy";
  const params = { reduceOnly: true, closePosition: true };

  if (stops.stopLoss && stops.stopLoss > 0) {
    await binance.createOrder(
      futuresSymbol,
      "STOP_MARKET",
      counterSide,
      amount,
      undefined,
      { ...params, stopPrice: stops.stopLoss }
    );
  }

  if (stops.takeProfit && stops.takeProfit > 0) {
    await binance.createOrder(
      futuresSymbol,
      "TAKE_PROFIT_MARKET",
      counterSide,
      amount,
      undefined,
      { ...params, stopPrice: stops.takeProfit }
    );
  }
}

export async function executeBuy(options: TradeExecutionOptions = {}) {
  const symbol = options.symbol ?? DEFAULT_SYMBOL;
  const tradeAmount = options.amount ?? DEFAULT_AMOUNT;

  const current = await fetchCurrentPosition(symbol);

  if (current && current.side === "short") {
    await closePosition(symbol, current, 100);
  }

  await openPosition(symbol, "long", tradeAmount, options.leverage);

  const updated = await fetchCurrentPosition(symbol);

  if (updated) {
    await applyStops(symbol, "long", updated.size, {
      stopLoss: options.stopLoss,
      takeProfit: options.takeProfit,
    });
  }
}

export async function executeSell(options: TradeExecutionOptions = {}) {
  const symbol = options.symbol ?? DEFAULT_SYMBOL;
  const current = await fetchCurrentPosition(symbol);

  const percentage = typeof options.percentage === "number" ? options.percentage : 100;

  if (current && current.side === "long") {
    await closePosition(symbol, current, percentage);

    if (percentage < 100) {
      return;
    }
  }

  const tradeAmount = options.amount ?? DEFAULT_AMOUNT;
  await openPosition(symbol, "short", tradeAmount, options.leverage);

  const updated = await fetchCurrentPosition(symbol);
  if (updated) {
    await applyStops(symbol, "short", updated.size, {
      stopLoss: options.stopLoss,
      takeProfit: options.takeProfit,
    });
  }
}

export async function adjustStops(options: TradeExecutionOptions = {}) {
  const symbol = options.symbol ?? DEFAULT_SYMBOL;
  const current = await fetchCurrentPosition(symbol);
  if (!current) {
    return;
  }
  const { stopLoss, takeProfit } = options;
  if (!stopLoss && !takeProfit) {
    return;
  }
  await applyStops(symbol, current.side, current.size, { stopLoss, takeProfit });
}
