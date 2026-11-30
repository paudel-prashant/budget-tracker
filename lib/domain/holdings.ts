/**
 * Investment holding helpers — dependency-free so forms and the server share them.
 */

export type HoldingKind = "STOCK" | "CRYPTO" | "CASH";

/** Where a stock trades; picks the quote suffix (Yahoo convention). */
export const STOCK_MARKETS = [
  { value: "TSX", label: "TSX (Canada)", suffix: ".TO" },
  { value: "TSXV", label: "TSX Venture", suffix: ".V" },
  { value: "NEO", label: "Cboe Canada (NEO)", suffix: ".NE" },
  { value: "US", label: "US (NYSE, Nasdaq)", suffix: "" },
] as const;

export type StockMarket = (typeof STOCK_MARKETS)[number]["value"];

const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/;

/**
 * Turns what a user types into a quote symbol: "xeqt" on TSX → "XEQT.TO", "btc-cad" → "BTC".
 * Returns null for anything that can't be a symbol.
 */
export function normalizeSymbol(kind: HoldingKind, raw: string, market: StockMarket = "US"): string | null {
  if (kind === "CASH") return "";
  let symbol = raw.trim().toUpperCase().replace(/\s+/g, "");

  if (kind === "CRYPTO") {
    symbol = symbol.replace(/[-/](CAD|USD|USDT|EUR)$/, "");
    return /^[A-Z0-9]{2,10}$/.test(symbol) ? symbol : null;
  }

  // TSX share classes are written "BRK.B" by people but "BRK-B" by quote feeds.
  const hasSuffix = /\.(TO|V|NE|CN)$/.test(symbol);
  if (!hasSuffix) {
    symbol = symbol.replace(/\./g, "-");
    symbol += STOCK_MARKETS.find((m) => m.value === market)?.suffix ?? "";
  }
  return SYMBOL_PATTERN.test(symbol) ? symbol : null;
}

/** Inverse of the suffix rule, for prefilling the edit form. */
export function splitSymbol(symbol: string): { ticker: string; market: StockMarket } {
  for (const market of STOCK_MARKETS) {
    if (market.suffix && symbol.endsWith(market.suffix)) {
      return { ticker: symbol.slice(0, -market.suffix.length), market: market.value };
    }
  }
  return { ticker: symbol, market: "US" };
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Value in the user's currency. CASH is held at face value. */
export function holdingValue(kind: HoldingKind, quantity: number, price: number | null, fxRate = 1): number | null {
  if (kind === "CASH") return roundMoney(quantity);
  if (price === null || !Number.isFinite(price)) return null;
  return roundMoney(quantity * price * fxRate);
}

export type HoldingLike = {
  kind: HoldingKind;
  lastValue: number | null;
  costBasis: number | null;
  dayChangePercent: number | null;
};

export type HoldingsSummary = {
  totalValue: number;
  /** Holdings never priced yet (excluded from totals). */
  unpricedCount: number;
  /** Gain on holdings that have a cost basis. */
  gain: number | null;
  gainPercent: number | null;
  /** Today's move in currency, from each holding's day change. */
  dayChange: number | null;
  dayChangePercent: number | null;
};

export function summarizeHoldings(holdings: HoldingLike[]): HoldingsSummary {
  let totalValue = 0;
  let unpricedCount = 0;
  let costed = 0;
  let costedValue = 0;
  let dayChange = 0;
  let hasDayChange = false;

  for (const holding of holdings) {
    if (holding.lastValue === null) {
      unpricedCount += 1;
      continue;
    }
    totalValue += holding.lastValue;
    if (holding.costBasis !== null) {
      costed += holding.costBasis;
      costedValue += holding.lastValue;
    }
    if (holding.dayChangePercent !== null && holding.kind !== "CASH") {
      // value today = value yesterday × (1 + p) → change = value × p / (1 + p)
      const p = holding.dayChangePercent / 100;
      dayChange += (holding.lastValue * p) / (1 + p);
      hasDayChange = true;
    }
  }

  const gain = costed > 0 ? roundMoney(costedValue - costed) : null;
  const yesterday = totalValue - dayChange;

  return {
    totalValue: roundMoney(totalValue),
    unpricedCount,
    gain,
    gainPercent: gain !== null && costed > 0 ? Math.round((gain / costed) * 1000) / 10 : null,
    dayChange: hasDayChange ? roundMoney(dayChange) : null,
    dayChangePercent:
      hasDayChange && yesterday > 0 ? Math.round((dayChange / yesterday) * 10000) / 100 : null,
  };
}

export type PositionRow = {
  key: string;
  kind: HoldingKind;
  symbol: string;
  name: string | null;
  quantity: number;
  value: number;
};

/** Same symbol held in several accounts (TFSA + RRSP) → one row. Cash is excluded. */
export function aggregatePositions(
  holdings: Array<{ kind: HoldingKind; symbol: string; name: string | null; quantity: number; lastValue: number | null }>
): PositionRow[] {
  const rows = new Map<string, PositionRow>();
  for (const holding of holdings) {
    if (holding.kind === "CASH" || holding.lastValue === null) continue;
    const key = `${holding.kind}:${holding.symbol}`;
    const existing = rows.get(key);
    rows.set(key, {
      key,
      kind: holding.kind,
      symbol: holding.symbol,
      name: existing?.name ?? holding.name,
      quantity: (existing?.quantity ?? 0) + holding.quantity,
      value: roundMoney((existing?.value ?? 0) + holding.lastValue),
    });
  }
  return [...rows.values()].sort((a, b) => b.value - a.value);
}

/**
 * Portfolio move over a period from each position's current value and % change:
 * start value = value / (1 + p), so the total % is value-weighted correctly.
 */
export function portfolioChange(rows: Array<{ value: number; changePercent: number | null }>): {
  change: number;
  changePercent: number | null;
} {
  let now = 0;
  let start = 0;
  for (const row of rows) {
    if (row.changePercent === null) continue;
    now += row.value;
    start += row.value / (1 + row.changePercent / 100);
  }
  return {
    change: roundMoney(now - start),
    changePercent: start > 0 ? Math.round(((now - start) / start) * 10000) / 100 : null,
  };
}
