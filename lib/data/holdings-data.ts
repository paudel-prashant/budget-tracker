import type { Holding as HoldingRow } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { syncAllFinanceAccountBalances } from "@/lib/data/finance-account-data";
import { getUserPreferredCurrency } from "@/lib/data/user-settings-data";
import { QuoteNotFoundError, fetchQuote, type MarketQuote } from "@/lib/currency/market-prices";
import { holdingValue, roundMoney, summarizeHoldings } from "@/lib/domain/holdings";
import type { Holding } from "@/lib/types";

/** Quotes younger than this are reused, so page loads don't hammer the price feeds. */
export const PRICE_MAX_AGE_MS = 5 * 60 * 1000;

export function serializeHolding(row: HoldingRow): Holding {
  return {
    id: row.id,
    accountId: row.accountId,
    kind: row.kind,
    symbol: row.symbol,
    name: row.name,
    quantity: row.quantity,
    costBasis: row.costBasis,
    lastPrice: row.lastPrice,
    priceCurrency: row.priceCurrency,
    lastValue: row.lastValue,
    dayChangePercent: row.dayChangePercent,
    pricedAt: row.pricedAt?.toISOString() ?? null,
  };
}

/**
 * Sets an account's balance (e.g. an investment's market value) by shifting its opening
 * balance, so the change never shows up as income or spending.
 */
export async function setAccountMarketValue(userId: string, accountId: string, value: number) {
  const account = await prisma.financeAccount.findFirst({
    where: { id: accountId, userId },
    select: { openingBalance: true },
  });
  if (!account) return;

  const balances = await syncAllFinanceAccountBalances(userId);
  const current = balances.get(accountId) ?? 0;
  const difference = roundMoney(value - current);
  if (Math.abs(difference) < 0.01) return;

  await prisma.financeAccount.update({
    where: { id: accountId },
    data: { openingBalance: roundMoney(account.openingBalance + difference) },
  });
  await syncAllFinanceAccountBalances(userId);
}

/** Look up a quote; returns null (not throw) for unknown symbols or a down feed. */
export async function tryQuote(
  kind: "STOCK" | "CRYPTO",
  symbol: string,
  currency: string
): Promise<{ quote: MarketQuote | null; notFound: boolean; error: string | null }> {
  try {
    return { quote: await fetchQuote(kind, symbol, currency), notFound: false, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Price lookup failed";
    return { quote: null, notFound: error instanceof QuoteNotFoundError, error: message };
  }
}

/**
 * Re-prices stale holdings and sets each holdings-driven account to its market value.
 * Holdings that fail to price keep their last value; an account with a never-priced
 * holding keeps its balance rather than dropping that position to zero.
 */
export async function refreshHoldingPrices(
  userId: string,
  options: { maxAgeMs?: number; accountId?: string } = {}
): Promise<{ refreshed: number; failed: number }> {
  const maxAgeMs = options.maxAgeMs ?? PRICE_MAX_AGE_MS;
  const holdings = await prisma.holding.findMany({
    where: { userId, ...(options.accountId ? { accountId: options.accountId } : {}) },
  });
  if (holdings.length === 0) return { refreshed: 0, failed: 0 };

  const currency = await getUserPreferredCurrency(userId);
  const cutoff = Date.now() - maxAgeMs;
  const stale = holdings.filter(
    (h) => h.kind !== "CASH" && (!h.pricedAt || h.pricedAt.getTime() < cutoff)
  );

  // One lookup per distinct symbol, even if it's held in several accounts.
  const keys = [...new Set(stale.map((h) => `${h.kind}:${h.symbol}`))];
  const results = new Map<string, MarketQuote | null>();
  await Promise.all(
    keys.map(async (key) => {
      const [kind, symbol] = key.split(":") as ["STOCK" | "CRYPTO", string];
      results.set(key, (await tryQuote(kind, symbol, currency)).quote);
    })
  );

  let refreshed = 0;
  let failed = 0;
  const now = new Date();
  const updates = [];
  for (const holding of holdings) {
    if (holding.kind === "CASH") {
      if (holding.lastValue !== roundMoney(holding.quantity)) {
        updates.push(
          prisma.holding.update({
            where: { id: holding.id },
            data: { lastValue: roundMoney(holding.quantity), pricedAt: now },
          })
        );
      }
      continue;
    }
    if (!stale.includes(holding)) continue;
    const quote = results.get(`${holding.kind}:${holding.symbol}`);
    if (!quote) {
      failed += 1;
      continue;
    }
    refreshed += 1;
    updates.push(
      prisma.holding.update({
        where: { id: holding.id },
        data: {
          lastPrice: quote.price,
          priceCurrency: quote.currency,
          lastValue: holdingValue(holding.kind, holding.quantity, quote.price, quote.fxRate),
          dayChangePercent: quote.dayChangePercent,
          name: holding.name ?? quote.name,
          pricedAt: now,
        },
      })
    );
  }
  if (updates.length > 0) await prisma.$transaction(updates);

  await applyHoldingsToAccounts(userId, options.accountId);
  return { refreshed, failed };
}

/** Sets every account that has holdings to the sum of their market values. */
export async function applyHoldingsToAccounts(userId: string, accountId?: string) {
  const holdings = await prisma.holding.findMany({
    where: { userId, ...(accountId ? { accountId } : {}) },
  });
  const byAccount = new Map<string, HoldingRow[]>();
  for (const holding of holdings) {
    byAccount.set(holding.accountId, [...(byAccount.get(holding.accountId) ?? []), holding]);
  }

  for (const [id, rows] of byAccount) {
    const summary = summarizeHoldings(rows);
    if (summary.unpricedCount > 0) continue;
    await setAccountMarketValue(userId, id, summary.totalValue);
  }
}

/** Never throws: pricing is a nice-to-have on page loads. */
export async function refreshHoldingPricesQuietly(userId: string) {
  try {
    await refreshHoldingPrices(userId);
  } catch (error) {
    console.error("Holding price refresh failed", error);
  }
}
