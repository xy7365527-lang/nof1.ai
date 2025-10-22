import ccxt from "ccxt";

const defaultType = "future";

/**
 * Shared Binance Futures client (ccxt).
 * The original project calls this file `biance.ts`, so we keep the name for compatibility.
 */
export const binance = new ccxt.binance({
  apiKey: process.env.BINANCE_API_KEY,
  secret: process.env.BINANCE_API_SECRET,
  enableRateLimit: true,
  options: {
    defaultType,
  },
});

let marketsLoaded = false;

/**
 * Ensure markets are loaded only once per runtime to avoid redundant API calls.
 */
export async function ensureMarketsLoaded(): Promise<void> {
  if (!marketsLoaded) {
    await binance.loadMarkets();
    marketsLoaded = true;
  }
}

/**
 * Translate a human readable symbol (e.g. BTC/USDT) into Binance futures format (BTC/USDT:USDT).
 */
export function toFuturesSymbol(symbol: string): string {
  if (symbol.includes(":")) {
    return symbol;
  }
  return symbol.endsWith(":USDT") ? symbol : `${symbol}:USDT`;
}

/**
 * Translate a futures symbol back to Binance's raw market id (e.g. BTC/USDT -> BTCUSDT).
 */
export function toMarketId(symbol: string): string {
  return symbol.replace("/", "").replace(":USDT", "USDT");
}

/**
 * Attempt to set leverage for a market. Binance expects futures market id (BTCUSDT).
 */
export async function ensureLeverage(symbol: string, leverage?: number) {
  if (!leverage || leverage <= 0) {
    return;
  }

  const marketId = toMarketId(symbol);
  try {
    await binance.setLeverage(leverage, marketId);
  } catch (error) {
    console.warn(`Failed to set leverage ${leverage} for ${marketId}:`, error);
  }
}
