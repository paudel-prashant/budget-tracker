import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertDatabaseUrl } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError, jsonError } from "@/lib/utils/api-utils";
import {
  applyHoldingsToAccounts,
  serializeHolding,
  setAccountMarketValue,
} from "@/lib/data/holdings-data";
import { syncAllFinanceAccountBalances } from "@/lib/data/finance-account-data";
import { allowedHoldingKinds } from "@/lib/domain/account-net-worth";
import { roundMoney } from "@/lib/domain/holdings";
import { revalidateFinancePages } from "@/lib/utils/revalidate-pages";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const moveSchema = z.object({ accountId: z.string().min(1, "Choose an account") });

/**
 * Moves a holding to another of the user's accounts (e.g. BTC out of a TFSA into a crypto
 * account). Both accounts' values follow: the new one gains the holding's value, the old
 * one loses it — even when it has no holdings left to recompute from.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const { id } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid JSON body", 400);
    }
    const parsed = moveSchema.safeParse(body);
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid body", 400);

    const holding = await prisma.holding.findFirst({ where: { id, userId: auth.userId } });
    if (!holding) return jsonError("Holding not found", 404);
    if (holding.accountId === parsed.data.accountId) return NextResponse.json(serializeHolding(holding));

    const target = await prisma.financeAccount.findFirst({
      where: { id: parsed.data.accountId, userId: auth.userId },
      select: { id: true, type: true },
    });
    if (!target) return jsonError("Account not found", 404);
    if (!allowedHoldingKinds(target.type).includes(holding.kind)) {
      return jsonError("That account can't hold this type of investment.", 400);
    }

    const sourceId = holding.accountId;
    const moved = await prisma.holding.update({
      where: { id },
      data: { accountId: target.id },
    });

    const remaining = await prisma.holding.count({ where: { userId: auth.userId, accountId: sourceId } });
    if (remaining > 0) {
      await applyHoldingsToAccounts(auth.userId, sourceId);
    } else if (holding.lastValue !== null) {
      // Nothing left to sum, so take the moved value out of the old account directly.
      const balances = await syncAllFinanceAccountBalances(auth.userId);
      await setAccountMarketValue(
        auth.userId,
        sourceId,
        roundMoney((balances.get(sourceId) ?? 0) - holding.lastValue)
      );
    }
    await applyHoldingsToAccounts(auth.userId, target.id);

    revalidateFinancePages();
    return NextResponse.json(serializeHolding(moved));
  } catch (error) {
    return handleApiError(error);
  }
}
