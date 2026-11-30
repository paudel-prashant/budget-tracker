import { NextRequest, NextResponse } from "next/server";
import { assertDatabaseUrl } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError, jsonError } from "@/lib/utils/api-utils";
import { getUserPreferredCurrency } from "@/lib/data/user-settings-data";
import { refreshHoldingPricesQuietly } from "@/lib/data/holdings-data";
import {
  fetchPerformance,
  historySymbol,
  isPerformancePeriod,
} from "@/lib/currency/market-history";
import { aggregatePositions, portfolioChange } from "@/lib/domain/holdings";
import type { PerformanceResponse, PerformanceRow } from "@/lib/types";

export const runtime = "nodejs";

/** Each position's move over 1d / 1mo / 1y, aggregated across accounts. */
export async function GET(request: NextRequest) {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const period = request.nextUrl.searchParams.get("period") ?? "1d";
    if (!isPerformancePeriod(period)) return jsonError("Period must be 1d, 1mo, or 1y", 400);

    await refreshHoldingPricesQuietly(auth.userId);
    const [currency, holdings] = await Promise.all([
      getUserPreferredCurrency(auth.userId),
      prisma.holding.findMany({ where: { userId: auth.userId } }),
    ]);
    const positions = aggregatePositions(holdings);

    const unavailable: string[] = [];
    const rows: PerformanceRow[] = await Promise.all(
      positions.map(async (position) => {
        const kind = position.kind as "STOCK" | "CRYPTO";
        try {
          const perf = await fetchPerformance(historySymbol(kind, position.symbol, currency), period);
          return {
            ...position,
            kind,
            price: perf.price,
            priceCurrency: perf.currency || null,
            changePercent: Math.round(perf.changePercent * 100) / 100,
            points: perf.points,
          };
        } catch {
          unavailable.push(position.symbol);
          const latest = holdings.find((h) => h.kind === kind && h.symbol === position.symbol);
          return {
            ...position,
            kind,
            price: latest?.lastPrice ?? null,
            priceCurrency: latest?.priceCurrency ?? null,
            changePercent: null,
            points: [],
          };
        }
      })
    );

    const body: PerformanceResponse = {
      period,
      currency,
      rows,
      total: {
        value: Math.round(rows.reduce((sum, row) => sum + row.value, 0) * 100) / 100,
        ...portfolioChange(rows),
      },
      unavailable,
    };
    return NextResponse.json(body);
  } catch (error) {
    return handleApiError(error);
  }
}
