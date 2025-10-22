import { generateObject } from "ai";
import { generateUserPrompt, tradingPrompt } from "./prompt";
import { getCurrentMarketState } from "../trading/current-market-state";
import { z } from "zod";
import { deepseekR1 } from "./model";
import { getAccountInformationAndPerformance } from "../trading/account-information-and-performance";
import { prisma } from "../prisma";
import { Opeartion, Symbol } from "@prisma/client";
import { buy } from "../trading/buy";
import { sell } from "../trading/sell";
import { adjustStops } from "../trading/order-executor";

const DEFAULT_TRADE_AMOUNT = Number(process.env.DEFAULT_TRADE_AMOUNT ?? "0.001");

const symbolToMarket: Record<Symbol, string> = {
  [Symbol.BTC]: "BTC/USDT",
  [Symbol.ETH]: "ETH/USDT",
  [Symbol.BNB]: "BNB/USDT",
  [Symbol.SOL]: "SOL/USDT",
  [Symbol.DOGE]: "DOGE/USDT",
};

/**
 * Run the DeepSeek trading loop – invoked via cron every 3 minutes.
 */
export async function run(initialCapital: number) {
  const marketSymbol = symbolToMarket[Symbol.BTC];
  const currentMarketState = await getCurrentMarketState(marketSymbol);
  const accountInformationAndPerformance =
    await getAccountInformationAndPerformance(initialCapital);
  const userPrompt = generateUserPrompt({
    currentMarketState,
    accountInformationAndPerformance,
    startTime: new Date(),
  });

  const { object, reasoning } = await generateObject({
    model: deepseekR1,
    system: tradingPrompt,
    prompt: userPrompt,
    output: "object",
    mode: "json",
    schema: z.object({
      opeartion: z.nativeEnum(Opeartion),
      buy: z
        .object({
          pricing: z.number().describe("The pricing of you want to buy in."),
          amount: z.number().optional(),
          leverage: z.number().min(1).max(20).optional(),
        })
        .optional()
        .describe("If opeartion is buy, generate object"),
      sell: z
        .object({
          percentage: z
            .number()
            .min(0)
            .max(100)
            .describe("Percentage of position to sell"),
          amount: z.number().optional(),
          leverage: z.number().min(1).max(20).optional(),
        })
        .optional()
        .describe("If opeartion is sell, generate object"),
      adjustProfit: z
        .object({
          stopLoss: z
            .number()
            .optional()
            .describe("The stop loss of you want to set."),
          takeProfit: z
            .number()
            .optional()
            .describe("The take profit of you want to set."),
        })
        .optional()
        .describe(
          "If opeartion is hold and you want to adjust the profit, generate object"
        ),
      chat: z
        .string()
        .describe(
          "The reason why you do this opeartion, and tell me your anlyaise, for example: Currently holding all my positions in ETH, SOL, XRP, BTC, DOGE, and BNB as none of my invalidation conditions have been triggered, though XRP and BNB are showing slight unrealized losses. My overall account is up 10.51% with $4927.64 in cash, so I'll continue to monitor my existing trades."
        ),
    }),
  });

  if (object.opeartion === Opeartion.Buy) {
    await prisma.chat.create({
      data: {
        reasoning: reasoning || "<no reasoning>",
        chat: object.chat || "<no chat>",
        userPrompt,
        tradings: {
          createMany: {
            data: {
              symbol: Symbol.BTC,
              opeartion: object.opeartion,
              pricing: object.buy?.pricing,
              amount: object.buy?.amount ?? DEFAULT_TRADE_AMOUNT,
              leverage: object.buy?.leverage ?? null,
            },
          },
        },
      },
    });

    try {
      await buy({
        symbol: marketSymbol,
        amount: object.buy?.amount ?? DEFAULT_TRADE_AMOUNT,
        leverage: object.buy?.leverage ?? undefined,
      });
    } catch (error) {
      console.error("Failed to execute buy order", error);
    }
  }

  if (object.opeartion === Opeartion.Sell) {
    await prisma.chat.create({
      data: {
        reasoning: reasoning || "<no reasoning>",
        chat: object.chat || "<no chat>",
        userPrompt,
        tradings: {
          createMany: {
            data: {
              symbol: Symbol.BTC,
              opeartion: object.opeartion,
              pricing: null,
              amount: object.sell?.amount ?? null,
              leverage: object.sell?.leverage ?? null,
            },
          },
        },
      },
    });

    try {
      await sell({
        symbol: marketSymbol,
        amount: object.sell?.amount ?? DEFAULT_TRADE_AMOUNT,
        leverage: object.sell?.leverage ?? undefined,
        percentage: object.sell?.percentage,
      });
    } catch (error) {
      console.error("Failed to execute sell order", error);
    }
  }

  if (object.opeartion === Opeartion.Hold) {
    await prisma.chat.create({
      data: {
        reasoning: reasoning || "<no reasoning>",
        chat: object.chat || "<no chat>",
        userPrompt,
        tradings: {
          createMany: {
            data: {
              symbol: Symbol.BTC,
              opeartion: object.opeartion,
              stopLoss: object.adjustProfit?.stopLoss ?? null,
              takeProfit: object.adjustProfit?.takeProfit ?? null,
            },
          },
        },
      },
    });

    if (object.adjustProfit?.stopLoss || object.adjustProfit?.takeProfit) {
      try {
        await adjustStops({
          symbol: marketSymbol,
          stopLoss: object.adjustProfit?.stopLoss ?? undefined,
          takeProfit: object.adjustProfit?.takeProfit ?? undefined,
        });
      } catch (error) {
        console.error("Failed to adjust take-profit / stop-loss orders", error);
      }
    }
  }
}
