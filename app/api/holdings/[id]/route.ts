import { NextRequest, NextResponse } from "next/server";
import { assertDatabaseUrl } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError, jsonError } from "@/lib/utils/api-utils";
import { getUserPreferredCurrency } from "@/lib/data/user-settings-data";
import { applyHoldingsToAccounts, serializeHolding, tryQuote } from "@/lib/data/holdings-data";
import { holdingValue } from "@/lib/domain/holdings";
import { revalidateFinancePages } from "@/lib/utils/revalidate-pages";
import { validateHoldingBody } from "@/lib/validation/holding-validation";
import { allowedHoldingKinds } from "@/lib/domain/account-net-worth";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const { id } = await context.params;
    const existing = await prisma.holding.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) return jsonError("Holding not found", 404);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid JSON body", 400);
    }
    const validation = validateHoldingBody(body);
    if (!validation.success) return jsonError(validation.error, 400);
    const input = validation.data;

    // A holding created before stocks and crypto were split may keep its kind; changing
    // kind must respect what the account allows.
    if (input.kind !== existing.kind) {
      const account = await prisma.financeAccount.findFirst({
        where: { id: existing.accountId, userId: auth.userId },
        select: { type: true },
      });
      if (!account || !allowedHoldingKinds(account.type).includes(input.kind)) {
        return jsonError("That type of holding doesn't belong in this account.", 400);
      }
    }

    let priced: Record<string, unknown>;
    if (input.kind === "CASH") {
      priced = {
        name: "Cash",
        lastPrice: null,
        priceCurrency: null,
        lastValue: input.quantity,
        dayChangePercent: null,
        pricedAt: new Date(),
      };
    } else if (
      input.kind !== existing.kind ||
      input.symbol !== existing.symbol ||
      existing.lastValue === null
    ) {
      const currency = await getUserPreferredCurrency(auth.userId);
      const { quote, notFound, error } = await tryQuote(input.kind, input.symbol, currency);
      if (notFound) {
        return jsonError(`Couldn't find ${input.symbol}. Check the symbol and market.`, 400);
      }
      if (!quote) {
        return jsonError(`Live prices are unavailable right now (${error}). Try again shortly.`, 502);
      }
      priced = {
        name: quote.name,
        lastPrice: quote.price,
        priceCurrency: quote.currency,
        lastValue: holdingValue(input.kind, input.quantity, quote.price, quote.fxRate),
        dayChangePercent: quote.dayChangePercent,
        pricedAt: new Date(),
      };
    } else {
      // Same symbol, new quantity: rescale the last value rather than re-fetching.
      const perUnit = existing.quantity > 0 ? existing.lastValue / existing.quantity : 0;
      priced = { lastValue: Math.round(perUnit * input.quantity * 100) / 100 };
    }

    const holding = await prisma.holding.update({ where: { id }, data: { ...input, ...priced } });
    await applyHoldingsToAccounts(auth.userId, existing.accountId);
    revalidateFinancePages();
    return NextResponse.json(serializeHolding(holding));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const { id } = await context.params;
    const existing = await prisma.holding.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) return jsonError("Holding not found", 404);

    await prisma.holding.delete({ where: { id } });
    // Remaining holdings still drive the value; with none left the balance stays where it was.
    await applyHoldingsToAccounts(auth.userId, existing.accountId);
    revalidateFinancePages();
    return NextResponse.json({ success: true, id });
  } catch (error) {
    return handleApiError(error);
  }
}
