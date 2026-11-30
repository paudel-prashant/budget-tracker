import { NextRequest, NextResponse } from "next/server";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError, jsonError } from "@/lib/utils/api-utils";
import { getUserPreferredCurrency } from "@/lib/data/user-settings-data";
import { tryQuote } from "@/lib/data/holdings-data";
import { normalizeSymbol, STOCK_MARKETS, type StockMarket } from "@/lib/domain/holdings";

export const runtime = "nodejs";

/** Live price preview for the add-holding form. */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const params = request.nextUrl.searchParams;
    const kind = params.get("kind") === "CRYPTO" ? "CRYPTO" : "STOCK";
    const marketParam = params.get("market") ?? "US";
    const market = (STOCK_MARKETS.some((m) => m.value === marketParam) ? marketParam : "US") as StockMarket;
    const symbol = normalizeSymbol(kind, params.get("symbol") ?? "", market);
    if (!symbol) return jsonError("Enter a valid symbol", 400);

    const currency = await getUserPreferredCurrency(auth.userId);
    const { quote, notFound, error } = await tryQuote(kind, symbol, currency);
    if (notFound) return jsonError(`Couldn't find ${symbol}`, 404);
    if (!quote) return jsonError(error ?? "Live prices are unavailable", 502);

    return NextResponse.json({
      ...quote,
      userCurrency: currency,
      priceInUserCurrency: quote.price * quote.fxRate,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
