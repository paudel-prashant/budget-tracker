import { NextRequest, NextResponse } from "next/server";
import { assertDatabaseUrl } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError, jsonError } from "@/lib/utils/api-utils";
import { getUserPreferredCurrency } from "@/lib/data/user-settings-data";
import {
  applyHoldingsToAccounts,
  refreshHoldingPricesQuietly,
  serializeHolding,
  tryQuote,
} from "@/lib/data/holdings-data";
import { holdingValue, summarizeHoldings } from "@/lib/domain/holdings";
import { revalidateFinancePages } from "@/lib/utils/revalidate-pages";
import { validateHoldingBody } from "@/lib/validation/holding-validation";
import { allowedHoldingKinds } from "@/lib/domain/account-net-worth";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function findAccount(userId: string, id: string) {
  return prisma.financeAccount.findFirst({
    where: { id, userId },
    select: { id: true, type: true },
  });
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const { id } = await context.params;
    if (!(await findAccount(auth.userId, id))) return jsonError("Account not found", 404);

    await refreshHoldingPricesQuietly(auth.userId);
    const rows = await prisma.holding.findMany({
      where: { userId: auth.userId, accountId: id },
      orderBy: [{ lastValue: "desc" }, { createdAt: "asc" }],
    });
    const holdings = rows.map(serializeHolding);
    return NextResponse.json({ holdings, summary: summarizeHoldings(holdings) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const { id } = await context.params;
    const account = await findAccount(auth.userId, id);
    if (!account) return jsonError("Account not found", 404);
    const allowed = allowedHoldingKinds(account.type);
    if (allowed.length === 0) {
      return jsonError("Holdings can only be added to investment or crypto accounts", 400);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid JSON body", 400);
    }
    const validation = validateHoldingBody(body);
    if (!validation.success) return jsonError(validation.error, 400);
    const input = validation.data;
    if (!allowed.includes(input.kind)) {
      return jsonError(
        input.kind === "CRYPTO"
          ? "Crypto goes in a crypto account, not an investment account like a TFSA."
          : "Stocks and ETFs go in an investment account, not a crypto account.",
        400
      );
    }

    // Price it now: confirms the symbol exists and gives the account a value immediately.
    let priced: Record<string, unknown>;
    if (input.kind === "CASH") {
      priced = { name: "Cash", lastValue: input.quantity, pricedAt: new Date() };
    } else {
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
    }

    const holding = await prisma.holding.create({
      data: { ...input, ...priced, userId: auth.userId, accountId: id },
    });

    await applyHoldingsToAccounts(auth.userId, id);
    revalidateFinancePages();
    return NextResponse.json(serializeHolding(holding), { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
