import { YAHOO_CHART_URL } from "@/lib/currency/market-prices";

export const PERFORMANCE_PERIODS = ["1d", "1mo", "1y"] as const;
export type PerformancePeriod = (typeof PERFORMANCE_PERIODS)[number];

export function isPerformancePeriod(value: string): value is PerformancePeriod {
  return (PERFORMANCE_PERIODS as readonly string[]).includes(value);
}

/** Chart resolution and cache lifetime per period: intraday moves fast, a year barely. */
const PERIOD_CONFIG: Record<PerformancePeriod, { interval: string; revalidate: number }> = {
  "1d": { interval: "5m", revalidate: 120 },
  "1mo": { interval: "1d", revalidate: 30 * 60 },
  "1y": { interval: "1wk", revalidate: 6 * 60 * 60 },
};

export type PricePerformance = {
  symbol: string;
  currency: string;
  price: number;
  /** Close just before the period started. */
  referencePrice: number;
  changePercent: number;
  /** Closes across the period, oldest first, for a sparkline. */
  points: number[];
};

/**
 * Yahoo chart symbol for a holding. Crypto trades as a pair there ("BTC-CAD"), so history
 * comes back in the user's currency like the Coinbase spot price does.
 */
export function historySymbol(kind: "STOCK" | "CRYPTO", symbol: string, userCurrency: string): string {
  return kind === "CRYPTO" ? `${symbol}-${userCurrency}` : symbol;
}

type ChartResponse = {
  chart?: {
    result?: Array<{
      meta?: { currency?: string; regularMarketPrice?: number; chartPreviousClose?: number };
      indicators?: { quote?: Array<{ close?: Array<number | null> }> };
    }> | null;
  };
};

/** Price change over the period, measured from the close before it began. */
export async function fetchPerformance(symbol: string, period: PerformancePeriod): Promise<PricePerformance> {
  const { interval, revalidate } = PERIOD_CONFIG[period];
  const response = await fetch(
    `${YAHOO_CHART_URL}/${encodeURIComponent(symbol)}?range=${period}&interval=${interval}`,
    {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; budget-app)" },
      next: { revalidate },
    }
  );
  if (!response.ok) throw new Error(`History request failed for ${symbol} (${response.status})`);

  const result = ((await response.json()) as ChartResponse).chart?.result?.[0];
  const meta = result?.meta;
  const closes = (result?.indicators?.quote?.[0]?.close ?? []).filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value)
  );
  const price = Number(meta?.regularMarketPrice ?? closes[closes.length - 1]);
  const reference = Number(meta?.chartPreviousClose ?? closes[0]);
  if (!meta || !Number.isFinite(price) || !Number.isFinite(reference) || reference <= 0) {
    throw new Error(`No price history for ${symbol}`);
  }

  // Start the sparkline at the reference close so its shape matches the % change.
  const points = [reference, ...closes];
  if (points[points.length - 1] !== price) points.push(price);

  return {
    symbol,
    currency: meta.currency ?? "",
    price,
    referencePrice: reference,
    changePercent: ((price - reference) / reference) * 100,
    points,
  };
}
