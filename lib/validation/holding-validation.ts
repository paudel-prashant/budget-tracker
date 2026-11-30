import { z } from "zod";
import { normalizeSymbol, STOCK_MARKETS, type StockMarket } from "@/lib/domain/holdings";
import { toValidationResult, type ValidationResult } from "@/lib/validation/zod-helpers";

export type HoldingInput = {
  kind: "STOCK" | "CRYPTO" | "CASH";
  symbol: string;
  quantity: number;
  costBasis: number | null;
};

const holdingSchema = z.object({
  kind: z.enum(["STOCK", "CRYPTO", "CASH"], { message: "Choose stock, crypto, or cash" }),
  symbol: z.string().trim().max(20).optional().default(""),
  market: z
    .enum(STOCK_MARKETS.map((m) => m.value) as [StockMarket, ...StockMarket[]])
    .optional()
    .default("US"),
  quantity: z.coerce
    .number()
    .finite("Quantity must be a number")
    .positive("Quantity must be greater than zero"),
  costBasis: z
    .union([z.literal(""), z.null(), z.coerce.number().finite().nonnegative("Cost can't be negative")])
    .optional()
    .transform((value) => (value === "" || value === null || value === undefined ? null : value)),
});

export function validateHoldingBody(body: unknown): ValidationResult<HoldingInput> {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Request body must be a JSON object" };
  }
  const parsed = toValidationResult(holdingSchema.safeParse(body));
  if (!parsed.success) return parsed;

  const { kind, market, quantity, costBasis } = parsed.data;
  const symbol = normalizeSymbol(kind, parsed.data.symbol, market);
  if (symbol === null || (kind !== "CASH" && !symbol)) {
    return {
      success: false,
      error: kind === "CRYPTO" ? "Enter a crypto symbol like BTC or ETH" : "Enter a ticker like XEQT or AAPL",
    };
  }

  return {
    success: true,
    data: {
      kind,
      symbol,
      // Crypto trades in tiny fractions; cash in cents.
      quantity: kind === "CASH" ? Math.round(quantity * 100) / 100 : Math.round(quantity * 1e8) / 1e8,
      costBasis: costBasis === null ? null : Math.round(costBasis * 100) / 100,
    },
  };
}
