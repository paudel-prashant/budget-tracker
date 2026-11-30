import { describe, expect, it } from "vitest";
import { holdingValue, normalizeSymbol, splitSymbol, summarizeHoldings } from "@/lib/domain/holdings";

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
