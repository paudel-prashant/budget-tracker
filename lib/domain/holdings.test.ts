import { describe, expect, it } from "vitest";
import {
  aggregatePositions,
  holdingValue,
  normalizeSymbol,
  portfolioChange,
  splitSymbol,
  summarizeHoldings,
} from "@/lib/domain/holdings";

describe("normalizeSymbol", () => {
  it("adds the market suffix for stocks", () => {
    expect(normalizeSymbol("STOCK", " xeqt ", "TSX")).toBe("XEQT.TO");
    expect(normalizeSymbol("STOCK", "aapl", "US")).toBe("AAPL");
    expect(normalizeSymbol("STOCK", "brk.b", "US")).toBe("BRK-B");
    expect(normalizeSymbol("STOCK", "VFV.TO", "US")).toBe("VFV.TO");
  });

  it("cleans crypto pairs and rejects junk", () => {
    expect(normalizeSymbol("CRYPTO", "btc-cad")).toBe("BTC");
    expect(normalizeSymbol("CRYPTO", "eth")).toBe("ETH");
    expect(normalizeSymbol("CRYPTO", "not a coin!")).toBeNull();
    expect(normalizeSymbol("STOCK", "$$$")).toBeNull();
  });

  it("round-trips through splitSymbol", () => {
    expect(splitSymbol("XEQT.TO")).toEqual({ ticker: "XEQT", market: "TSX" });
    expect(splitSymbol("AAPL")).toEqual({ ticker: "AAPL", market: "US" });
  });
});

describe("holdingValue", () => {
  it("converts through the FX rate and holds cash at face value", () => {
    expect(holdingValue("STOCK", 10, 354, 1.4)).toBe(4956);
    expect(holdingValue("CASH", 250.5, null)).toBe(250.5);
    expect(holdingValue("CRYPTO", 0.5, null)).toBeNull();
  });
});

describe("summarizeHoldings", () => {
  it("totals value, gain on costed holdings, and today's move", () => {
    const summary = summarizeHoldings([
      { kind: "STOCK", lastValue: 1100, costBasis: 1000, dayChangePercent: 10 },
      { kind: "CASH", lastValue: 200, costBasis: null, dayChangePercent: null },
      { kind: "CRYPTO", lastValue: null, costBasis: 500, dayChangePercent: null },
    ]);
    expect(summary.totalValue).toBe(1300);
    expect(summary.unpricedCount).toBe(1);
    expect(summary.gain).toBe(100);
    expect(summary.gainPercent).toBe(10);
    expect(summary.dayChange).toBe(100);
  });
});

describe("aggregatePositions / portfolioChange", () => {
  it("merges the same symbol across accounts and skips cash", () => {
    const rows = aggregatePositions([
      { kind: "STOCK", symbol: "XEQT.TO", name: "iShares", quantity: 10, lastValue: 442.1 },
      { kind: "STOCK", symbol: "XEQT.TO", name: null, quantity: 5, lastValue: 221.05 },
      { kind: "CASH", symbol: "", name: "Cash", quantity: 100, lastValue: 100 },
    ]);
    expect(rows.length).toBe(1);
    expect(rows[0].quantity).toBe(15);
    expect(rows[0].value).toBe(663.15);
  });

  it("weights the portfolio % by value", () => {
    // 1100 now after +10%, 900 now after -10% → started 1000 + 1000 → 0% overall, +0 change.
    const result = portfolioChange([
      { value: 1100, changePercent: 10 },
      { value: 900, changePercent: -10 },
    ]);
    expect(result.change).toBe(0);
    expect(result.changePercent).toBe(0);
  });
});
