"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import ArrowDownwardRoundedIcon from "@mui/icons-material/ArrowDownwardRounded";
import ArrowUpwardRoundedIcon from "@mui/icons-material/ArrowUpwardRounded";
import CurrencyBitcoinOutlinedIcon from "@mui/icons-material/CurrencyBitcoinOutlined";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import { WidgetInlineLink, WidgetLinkButton } from "@/components/dashboard/widget-actions";
import { Sparkline } from "@/components/shared/ui/viz/sparkline";
import { formatCurrency } from "@/lib/utils/format";
import type { PerformancePeriod } from "@/lib/currency/market-history";
import { portfolioChange } from "@/lib/domain/holdings";
import type { PerformanceResponse, PerformanceRow } from "@/lib/types";

const PERIODS: Array<{ value: PerformancePeriod; label: string; long: string }> = [
  { value: "1d", label: "1D", long: "today" },
  { value: "1mo", label: "1M", long: "this month" },
  { value: "1y", label: "1Y", long: "this year" },
];

type SortMode = "value" | "movers";
type AssetClass = "STOCK" | "CRYPTO";

const ASSET_CLASSES: Array<{ value: AssetClass; label: string; icon: typeof ShowChartOutlinedIcon }> = [
  { value: "STOCK", label: "Stocks", icon: ShowChartOutlinedIcon },
  { value: "CRYPTO", label: "Crypto", icon: CurrencyBitcoinOutlinedIcon },
];

function ChangePill({ percent }: { percent: number | null }) {
  const theme = useTheme();
  if (percent === null) {
    return (
      <Typography variant="caption" color="text.secondary" sx={{ minWidth: 76, textAlign: "right" }}>
        n/a
      </Typography>
    );
  }
  const direction = percent > 0.005 ? "up" : percent < -0.005 ? "down" : "flat";
  const color =
    direction === "up" ? theme.palette.success.main : direction === "down" ? theme.palette.error.main : theme.palette.text.secondary;
  const Icon = direction === "up" ? ArrowUpwardRoundedIcon : direction === "down" ? ArrowDownwardRoundedIcon : RemoveRoundedIcon;

  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 0.25,
        minWidth: 76,
        px: 0.75,
        py: 0.25,
        borderRadius: 1.5,
        bgcolor: alpha(color, 0.12),
        color,
        fontWeight: 700,
        fontSize: 13,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <Icon sx={{ fontSize: 14 }} />
      {/* Sign + arrow carry direction, so colour is never the only cue. */}
      {`${percent > 0 ? "+" : ""}${percent.toFixed(2)}%`}
    </Box>
  );
}

function PositionRowView({ row }: { row: PerformanceRow }) {
  const theme = useTheme();
  const Icon = row.kind === "CRYPTO" ? CurrencyBitcoinOutlinedIcon : ShowChartOutlinedIcon;
  const trendColor =
    row.changePercent === null || Math.abs(row.changePercent) < 0.005
      ? theme.palette.text.secondary
      : row.changePercent > 0
        ? theme.palette.success.main
        : theme.palette.error.main;
  const ticker = row.symbol.replace(/\.(TO|V|NE)$/, "");

  return (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 1.25 }}>
      <Box
        aria-hidden
        sx={{
          width: 36,
          height: 36,
          borderRadius: 1.5,
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          color: "primary.main",
          bgcolor: alpha(theme.palette.primary.main, 0.12),
        }}
      >
        <Icon sx={{ fontSize: 20 }} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={700} noWrap>
          {ticker}
          {row.symbol !== ticker && (
            <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
              {row.symbol.slice(ticker.length + 1)}
            </Typography>
          )}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
          {row.name ?? (row.kind === "CRYPTO" ? "Crypto" : "Stock")}
          {row.price !== null && ` · ${formatCurrency(row.price, row.priceCurrency ?? undefined)}`}
        </Typography>
      </Box>
      <Box sx={{ display: { xs: "none", sm: "block" }, flexShrink: 0 }}>
        {row.points.length > 1 && <Sparkline values={row.points} color={trendColor} width={88} height={28} area={false} />}
      </Box>
      <Typography
        variant="body2"
        fontWeight={700}
        sx={{ width: { xs: 86, sm: 104 }, textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}
      >
        {formatCurrency(row.value)}
      </Typography>
      <ChangePill percent={row.changePercent} />
    </Stack>
  );
}

/** Live holdings with their move over 1D / 1M / 1Y. */
export function InvestmentsWidget() {
  const [period, setPeriod] = useState<PerformancePeriod>("1d");
  const [sort, setSort] = useState<SortMode>("value");
  const [assetClass, setAssetClass] = useState<AssetClass>("STOCK");
  // Open on whichever side the user actually holds (stocks first), once.
  const [classChosen, setClassChosen] = useState(false);
  const [data, setData] = useState<PerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/holdings/performance?period=${period}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Couldn't load investments");
        if (!cancelled) setData(body as PerformanceResponse);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't load investments"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [period]);

  useEffect(() => {
    if (!data || classChosen) return;
    const hasStocks = data.rows.some((row) => row.kind === "STOCK");
    const hasCrypto = data.rows.some((row) => row.kind === "CRYPTO");
    if (!hasStocks && hasCrypto) setAssetClass("CRYPTO");
    setClassChosen(true);
  }, [data, classChosen]);

  const counts = useMemo(
    () => ({
      STOCK: data?.rows.filter((row) => row.kind === "STOCK").length ?? 0,
      CRYPTO: data?.rows.filter((row) => row.kind === "CRYPTO").length ?? 0,
    }),
    [data]
  );

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.rows.filter((row) => row.kind === assetClass);
    if (sort === "movers") {
      list.sort((a, b) => Math.abs(b.changePercent ?? -1) - Math.abs(a.changePercent ?? -1));
    }
    return list;
  }, [data, sort, assetClass]);

  const periodMeta = PERIODS.find((p) => p.value === period)!;
  // Each side gets its own total and value-weighted move; stocks and crypto never mix.
  const total = useMemo(() => {
    if (rows.length === 0) return null;
    return {
      value: Math.round(rows.reduce((sum, row) => sum + row.value, 0) * 100) / 100,
      ...portfolioChange(rows),
    };
  }, [rows]);
  const unavailable = (data?.unavailable ?? []).filter((symbol) => rows.some((row) => row.symbol === symbol));

  return (
    <Box sx={{ width: "100%", minWidth: 0 }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "stretch", sm: "center" }}
        spacing={1.5}
        sx={{ mb: 1.5 }}
      >
        <Box sx={{ minWidth: 0 }}>
          {total ? (
            <>
              <Typography variant="h5" fontWeight={800} sx={{ letterSpacing: "-0.02em" }}>
                {formatCurrency(total.value)}
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <ChangePill percent={total.changePercent} />
                <Typography variant="caption" color="text.secondary">
                  {total.changePercent !== null
                    ? `${total.change >= 0 ? "+" : "−"}${formatCurrency(Math.abs(total.change))} ${periodMeta.long}`
                    : `Change ${periodMeta.long} unavailable`}
                </Typography>
              </Stack>
            </>
          ) : loading ? (
            <Skeleton width={180} height={48} />
          ) : null}
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={assetClass}
            onChange={(_, value: AssetClass | null) => value && setAssetClass(value)}
            aria-label="Stocks or crypto"
          >
            {ASSET_CLASSES.map((option) => {
              const Icon = option.icon;
              return (
                <ToggleButton key={option.value} value={option.value} sx={{ px: 1.25, gap: 0.5 }}>
                  <Icon sx={{ fontSize: 16 }} />
                  {option.label}
                  {counts[option.value] > 0 && (
                    <Typography component="span" variant="caption" color="text.secondary">
                      {counts[option.value]}
                    </Typography>
                  )}
                </ToggleButton>
              );
            })}
          </ToggleButtonGroup>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={sort}
            onChange={(_, value: SortMode | null) => value && setSort(value)}
            aria-label="Sort holdings"
          >
            <ToggleButton value="value" sx={{ px: 1.25 }}>
              Value
            </ToggleButton>
            <ToggleButton value="movers" sx={{ px: 1.25 }}>
              Movers
            </ToggleButton>
          </ToggleButtonGroup>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={period}
            onChange={(_, value: PerformancePeriod | null) => value && setPeriod(value)}
            aria-label="Change period"
          >
            {PERIODS.map((p) => (
              <ToggleButton key={p.value} value={p.value} sx={{ px: 1.5, fontWeight: 700 }} aria-label={`Change ${p.long}`}>
                {p.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" variant="outlined" sx={{ mb: 1 }}>
          {error}
        </Alert>
      )}

      {loading && !data ? (
        <Stack spacing={1}>
          {[1, 2, 3].map((key) => (
            <Skeleton key={key} variant="rounded" height={44} />
          ))}
        </Stack>
      ) : data && rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {assetClass === "STOCK"
            ? "No stocks or ETFs yet. Add an Investment account (TFSA, RRSP…) on "
            : "No crypto yet. Add a Crypto account on "}
          <WidgetInlineLink href="/accounts">Accounts</WidgetInlineLink> and enter your holdings to
          see how they&apos;re moving.
        </Typography>
      ) : (
        <Box sx={{ opacity: loading ? 0.6 : 1, transition: "opacity 0.2s ease" }}>
          <Stack divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
            {rows.map((row) => (
              <PositionRowView key={row.key} row={row} />
            ))}
          </Stack>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 1 }}>
            <Typography variant="caption" color="text.secondary">
              {unavailable.length
                ? `History unavailable for ${unavailable.join(", ")}`
                : "Values in your currency · prices via Yahoo Finance & Coinbase"}
            </Typography>
            <WidgetLinkButton href="/accounts">Manage holdings</WidgetLinkButton>
          </Stack>
        </Box>
      )}
    </Box>
  );
}
