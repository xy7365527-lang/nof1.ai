import { EMA, MACD, RSI, ATR } from "technicalindicators";
import { binance, ensureMarketsLoaded, toFuturesSymbol } from "./biance";

export interface MarketState {
  current_price: number;
  current_ema20: number;
  current_macd: number;
  current_rsi: number;
  open_interest: {
    latest: number;
    average: number;
  };
  funding_rate: number;
  intraday: {
    mid_prices: number[];
    ema_20: number[];
    macd: number[];
    rsi_7: number[];
    rsi_14: number[];
  };
  longer_term: {
    ema_20: number;
    ema_50: number;
    atr_3: number;
    atr_14: number;
    current_volume: number;
    average_volume: number;
    macd: number[];
    rsi_14: number[];
  };
}

function calculateEMA(values: number[], period: number): number[] {
  return EMA.calculate({ values, period });
}

function calculateMACD(values: number[], fastPeriod = 12, slowPeriod = 26, signalPeriod = 9): number[] {
  const macdValues = MACD.calculate({
    values,
    fastPeriod,
    slowPeriod,
    signalPeriod,
    SimpleMAOscillator: false,
    SimpleMASignal: false,
  });
  return macdValues.map((v) => v.MACD || 0);
}

function calculateRSI(values: number[], period: number): number[] {
  return RSI.calculate({ values, period });
}

function calculateATR(high: number[], low: number[], close: number[], period: number): number[] {
  return ATR.calculate({ high, low, close, period });
}

export async function getCurrentMarketState(symbol: string): Promise<MarketState> {
  await ensureMarketsLoaded();

  const normalizedSymbol = symbol.includes("/") ? symbol : `${symbol}/USDT`;
  const futuresSymbol = toFuturesSymbol(normalizedSymbol);

  const ohlcv1m = await binance.fetchOHLCV(normalizedSymbol, "1m", undefined, 100);
  const ohlcv4h = await binance.fetchOHLCV(normalizedSymbol, "4h", undefined, 100);

  const closes1m = ohlcv1m.map((candle) => Number(candle[4]));
  const closes4h = ohlcv4h.map((candle) => Number(candle[4]));
  const highs4h = ohlcv4h.map((candle) => Number(candle[2]));
  const lows4h = ohlcv4h.map((candle) => Number(candle[3]));
  const volumes4h = ohlcv4h.map((candle) => Number(candle[5]));

  const ema20_1m = calculateEMA(closes1m, 20);
  const macd_1m = calculateMACD(closes1m);
  const rsi7_1m = calculateRSI(closes1m, 7);
  const rsi14_1m = calculateRSI(closes1m, 14);

  const ema20_4h = calculateEMA(closes4h, 20);
  const ema50_4h = calculateEMA(closes4h, 50);
  const atr3_4h = calculateATR(highs4h, lows4h, closes4h, 3);
  const atr14_4h = calculateATR(highs4h, lows4h, closes4h, 14);
  const macd_4h = calculateMACD(closes4h);
  const rsi14_4h = calculateRSI(closes4h, 14);

  const last10MidPrices = closes1m.slice(-10);
  const last10EMA20 = ema20_1m.slice(-10).map((v) => Number(v) || 0);
  const last10MACD = macd_1m.slice(-10).map((v) => Number(v) || 0);
  const last10RSI7 = rsi7_1m.slice(-10).map((v) => Number(v) || 0);
  const last10RSI14 = rsi14_1m.slice(-10).map((v) => Number(v) || 0);

  const last10MACD4h = macd_4h.slice(-10).map((v) => Number(v) || 0);
  const last10RSI14_4h = rsi14_4h.slice(-10).map((v) => Number(v) || 0);

  const current_price = Number(closes1m[closes1m.length - 1]) || 0;
  const current_ema20 = Number(ema20_1m[ema20_1m.length - 1]) || 0;
  const current_macd = Number(macd_1m[macd_1m.length - 1]) || 0;
  const current_rsi = Number(rsi7_1m[rsi7_1m.length - 1]) || 0;

  const openInterestData = { latest: 0, average: 0 };
  let fundingRate = 0;

  try {
    const perpSymbol = normalizedSymbol.replace("/", "");
    const openInterest = await binance.fetchOpenInterest(perpSymbol);

    if (openInterest && typeof openInterest.openInterestAmount === "number") {
      openInterestData.latest = openInterest.openInterestAmount;
      openInterestData.average = openInterest.openInterestAmount;
    }

    const fundingRates = await binance.fetchFundingRate(futuresSymbol);
    if (fundingRates && typeof fundingRates.fundingRate === "number") {
      fundingRate = fundingRates.fundingRate;
    }
  } catch (error) {
    console.warn("Could not fetch open interest or funding rate:", error);
  }

  const averageVolume4h =
    volumes4h.reduce((sum, vol) => sum + vol, 0) / Math.max(volumes4h.length, 1);
  const currentVolume4h = volumes4h[volumes4h.length - 1] || 0;

  return {
    current_price,
    current_ema20,
    current_macd,
    current_rsi,
    open_interest: openInterestData,
    funding_rate: fundingRate,
    intraday: {
      mid_prices: last10MidPrices,
      ema_20: last10EMA20,
      macd: last10MACD,
      rsi_7: last10RSI7,
      rsi_14: last10RSI14,
    },
    longer_term: {
      ema_20: Number(ema20_4h[ema20_4h.length - 1]) || 0,
      ema_50: Number(ema50_4h[ema50_4h.length - 1]) || 0,
      atr_3: Number(atr3_4h[atr3_4h.length - 1]) || 0,
      atr_14: Number(atr14_4h[atr14_4h.length - 1]) || 0,
      current_volume: currentVolume4h,
      average_volume: averageVolume4h,
      macd: last10MACD4h,
      rsi_14: last10RSI14_4h,
    },
  };
}

export function formatMarketState(state: MarketState): string {
  return `
Current Market State:
current_price = ${state.current_price}, current_ema20 = ${state.current_ema20.toFixed(
    3
  )}, current_macd = ${state.current_macd.toFixed(
    3
  )}, current_rsi (7 period) = ${state.current_rsi.toFixed(3)}

In addition, here is the latest BTC open interest and funding rate for perps:

Open Interest: Latest: ${state.open_interest.latest.toFixed(
    2
  )} Average: ${state.open_interest.average.toFixed(2)}

Funding Rate: ${state.funding_rate.toExponential(2)}

Intraday series (by minute, oldest → latest):

Mid prices: [${state.intraday.mid_prices.map((v) => v.toFixed(1)).join(", ")}]

EMA indicators (20-period): [${state.intraday.ema_20
    .map((v) => v.toFixed(3))
    .join(", ")}]

MACD indicators: [${state.intraday.macd.map((v) => v.toFixed(3)).join(", ")}]

RSI indicators (7-Period): [${state.intraday.rsi_7
    .map((v) => v.toFixed(3))
    .join(", ")}]

RSI indicators (14-Period): [${state.intraday.rsi_14
    .map((v) => v.toFixed(3))
    .join(", ")}]

Longer-term context (4-hour timeframe):

20-Period EMA: ${state.longer_term.ema_20.toFixed(
    3
  )} vs. 50-Period EMA: ${state.longer_term.ema_50.toFixed(3)}

3-Period ATR: ${state.longer_term.atr_3.toFixed(
    3
  )} vs. 14-Period ATR: ${state.longer_term.atr_14.toFixed(3)}

Current Volume: ${state.longer_term.current_volume.toFixed(
    3
  )} vs. Average Volume: ${state.longer_term.average_volume.toFixed(3)}

MACD indicators: [${state.longer_term.macd.map((v) => v.toFixed(3)).join(", ")}]

RSI indicators (14-Period): [${state.longer_term.rsi_14
    .map((v) => v.toFixed(3))
    .join(", ")}]
`.trim();
}
