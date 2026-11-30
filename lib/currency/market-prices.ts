import { getExchangeRate } from "@/lib/currency/exchange-rates";
import { isSupportedCurrency } from "@/lib/currency/constants";

/**
 * Live quotes for investment holdings. Both sources are free and keyless:
 *  - Crypto: Coinbase public spot price, quoted directly in the user's currency.
 *  - Stocks/ETFs: Yahoo Finance chart endpoint (unofficial — can rate-limit; callers must
 *    tolerate failure and keep the last known price).
 */
export const COINBASE_SPOT_URL = "https://api.coinbase.com/v2/prices";
export const YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
export const QUOTE_REVALIDATE_SECONDS = 60;

export type MarketQuote = {
  symbol: string;
  name: string | null;
  /** Price in `currency`. */
  price: number;
  currency: string;
  dayChangePercent: number | null;
  /** Multiply `price` by this to get the user's currency. */
  fxRate: number;
  provider: "coinbase" | "yahoo";
};

export class QuoteNotFoundError extends Error {
  override name = "QuoteNotFoundError";
}

async function fetchJson(url: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; budget-app)" },
    next: { revalidate: QUOTE_REVALIDATE_SECONDS },
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON error page.
  }
  return { ok: response.ok, status: response.status, body };
}

export async function fetchCryptoQuote(symbol: string, userCurrency: string): Promise<MarketQuote> {
  const pair = `${encodeURIComponent(symbol)}-${encodeURIComponent(userCurrency)}`;
  const { ok, status, body } = await fetchJson(`${COINBASE_SPOT_URL}/${pair}/spot`);
  const amount = Number((body as { data?: { amount?: string } } | null)?.data?.amount);

  if (status === 404 || (body as { code?: number } | null)?.code === 5) {
    throw new QuoteNotFoundError(`No crypto price found for ${symbol}`);
  }
  if (!ok || !Number.isFinite(amount) || amount <= 0) {
    throw new Error(`Crypto price request failed for ${symbol} (${status})`);
  }

  return {
    symbol,
    name: null,
    price: amount,
    currency: userCurrency,
    dayChangePercent: null,
    fxRate: 1,
    provider: "coinbase",
  };
}

type YahooMeta = {
  currency?: string;
  symbol?: string;
  longName?: string;
  shortName?: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  regularMarketChangePercent?: number;
};

export async function fetchStockQuote(symbol: string, userCurrency: string): Promise<MarketQuote> {
  const { ok, status, body } = await fetchJson(
    `${YAHOO_CHART_URL}/${encodeURIComponent(symbol)}?range=1d&interval=1d`
  );
  const chart = (body as { chart?: { result?: Array<{ meta?: YahooMeta }> | null; error?: unknown } } | null)
    ?.chart;

  if (status === 404 || (chart && !chart.result && chart.error)) {
    throw new QuoteNotFoundError(`No stock or ETF found for ${symbol}`);
  }

  const meta = chart?.result?.[0]?.meta;
  let price = Number(meta?.regularMarketPrice);
  let currency = meta?.currency ?? "";
  if (!ok || !meta || !Number.isFinite(price) || price <= 0 || !currency) {
    throw new Error(`Stock price request failed for ${symbol} (${status})`);
  }

  // London listings quote in pence.
  if (currency === "GBp" || currency === "GBX") {
    price /= 100;
    currency = "GBP";
  }
  currency = currency.toUpperCase();
  if (!isSupportedCurrency(currency)) {
    throw new Error(`${symbol} trades in ${currency}, which can't be converted yet`);
  }

  const previous = Number(meta.chartPreviousClose);
  const dayChangePercent = Number.isFinite(meta.regularMarketChangePercent)
    ? Number(meta.regularMarketChangePercent)
    : Number.isFinite(previous) && previous > 0
      ? ((price - previous) / previous) * 100
      : null;

  return {
    symbol: meta.symbol ?? symbol,
    name: meta.longName ?? meta.shortName ?? null,
    price,
    currency,
    dayChangePercent,
    fxRate: currency === userCurrency ? 1 : await getExchangeRate(currency, userCurrency),
    provider: "yahoo",
  };
}

export function fetchQuote(kind: "STOCK" | "CRYPTO", symbol: string, userCurrency: string) {
  return kind === "CRYPTO" ? fetchCryptoQuote(symbol, userCurrency) : fetchStockQuote(symbol, userCurrency);
}
