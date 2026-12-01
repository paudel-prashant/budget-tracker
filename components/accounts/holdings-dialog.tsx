"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import type { SvgIconComponent } from "@mui/icons-material";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import CurrencyBitcoinOutlinedIcon from "@mui/icons-material/CurrencyBitcoinOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import PaymentsOutlinedIcon from "@mui/icons-material/PaymentsOutlined";
import RefreshOutlinedIcon from "@mui/icons-material/RefreshOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import { DialogShell } from "@/components/shared/ui/dialog-shell";
import { MiniStat } from "@/components/shared/ui/viz/mini-stat";
import { useSnackbar } from "@/components/shared/providers/snackbar-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formTextFieldProps } from "@/lib/theme/form-field";
import {
  STOCK_MARKETS,
  splitSymbol,
  type HoldingKind,
  type HoldingsSummary,
  type StockMarket,
} from "@/lib/domain/holdings";
import { formatCurrency } from "@/lib/utils/format";
import { allowedHoldingKinds } from "@/lib/domain/account-net-worth";
import type { FinanceAccountSummary, Holding } from "@/lib/types";

type HoldingsDialogProps = {
  account: FinanceAccountSummary | null;
  /** All accounts — to offer a home for holdings that belong in another account type. */
  accounts: FinanceAccountSummary[];
  onClose: () => void;
  /** Called after any change so the accounts page can reload balances. */
  onChanged: () => void | Promise<void>;
};

const KIND_META: Record<HoldingKind, { label: string; icon: SvgIconComponent; quantityLabel: string }> = {
  STOCK: { label: "Stock / ETF", icon: ShowChartOutlinedIcon, quantityLabel: "Shares" },
  CRYPTO: { label: "Crypto", icon: CurrencyBitcoinOutlinedIcon, quantityLabel: "Units (e.g. 0.05)" },
  CASH: { label: "Cash", icon: PaymentsOutlinedIcon, quantityLabel: "Cash amount" },
};

type FormState = {
  id: string | null;
  kind: HoldingKind;
  market: StockMarket;
  symbol: string;
  quantity: string;
  costBasis: string;
};

const emptyForm = (kind: HoldingKind = "STOCK"): FormState => ({
  id: null,
  kind,
  market: "TSX",
  symbol: "",
  quantity: "",
  costBasis: "",
});

type QuotePreview = {
  symbol: string;
  name: string | null;
  price: number;
  currency: string;
  priceInUserCurrency: number;
  userCurrency: string;
  dayChangePercent: number | null;
};

function signed(value: number, format: (v: number) => string) {
  return `${value >= 0 ? "+" : "−"}${format(Math.abs(value))}`;
}

/** Add, edit and view the live-priced positions inside one investment account. */
export function HoldingsDialog({ account, accounts, onClose, onChanged }: HoldingsDialogProps) {
  const theme = useTheme();
  const { showSuccess, showError } = useSnackbar();
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [summary, setSummary] = useState<HoldingsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  const allowedKinds: HoldingKind[] = account ? allowedHoldingKinds(account.type) : ["STOCK", "CASH"];
  const defaultKind = allowedKinds[0] ?? "STOCK";
  const misplaced = holdings.filter((h) => !allowedKinds.includes(h.kind));

  const load = useCallback(async () => {
    if (!account) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/accounts/${account.id}/holdings`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Failed to load holdings");
      setHoldings(data.holdings);
      setSummary(data.summary);
      if (data.holdings.length === 0) setForm(emptyForm(account ? allowedHoldingKinds(account.type)[0] : "STOCK"));
    } catch (err) {
      showError(err instanceof Error ? err.message : "Failed to load holdings");
    } finally {
      setLoading(false);
    }
  }, [account, showError]);

  useEffect(() => {
    if (account) {
      setForm(null);
      setFormError(null);
      void load();
    }
  }, [account, load]);

  // Live price preview while typing a symbol.
  const debouncedSymbol = useDebouncedValue(form?.symbol ?? "", 600);
  const previewKind = form?.kind;
  const previewMarket = form?.market;
  useEffect(() => {
    setPreview(null);
    setPreviewError(null);
    if (!previewKind || previewKind === "CASH" || debouncedSymbol.trim().length < 1) return;

    let cancelled = false;
    setPreviewLoading(true);
    const params = new URLSearchParams({ kind: previewKind, symbol: debouncedSymbol, market: previewMarket ?? "US" });
    fetch(`/api/market/quote?${params.toString()}`)
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (response.ok) setPreview(data as QuotePreview);
        else setPreviewError(data.error ?? "Couldn't look that up");
      })
      .catch(() => !cancelled && setPreviewError("Couldn't reach the price feed"))
      .finally(() => !cancelled && setPreviewLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debouncedSymbol, previewKind, previewMarket]);

  const refreshPrices = async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/holdings/refresh", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Refresh failed");
      if (data.failed > 0) showError(`${data.failed} price${data.failed === 1 ? "" : "s"} couldn't be updated; showing the last known value.`);
      else showSuccess("Prices updated");
      await load();
      await onChanged();
    } catch (err) {
      showError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  };

  const save = async () => {
    if (!account || !form) return;
    setSaving(true);
    setFormError(null);
    try {
      const response = await fetch(form.id ? `/api/holdings/${form.id}` : `/api/accounts/${account.id}/holdings`, {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: form.kind,
          market: form.market,
          symbol: form.symbol,
          quantity: form.quantity,
          costBasis: form.costBasis,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn't save the holding");
      showSuccess(form.id ? "Holding updated" : "Holding added");
      setForm(null);
      await load();
      await onChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't save the holding");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (holding: Holding) => {
    if (!window.confirm(`Remove ${holding.kind === "CASH" ? "cash" : holding.symbol} from this account?`)) return;
    try {
      const response = await fetch(`/api/holdings/${holding.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json()).error ?? "Delete failed");
      showSuccess("Holding removed");
      await load();
      await onChanged();
    } catch (err) {
      showError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  /** Move a holding into an account that allows its kind, creating one if needed. */
  const moveHolding = async (holding: Holding, targetId: string | null) => {
    setMovingId(holding.id);
    try {
      let destination = targetId;
      if (!destination) {
        const created = await fetch("/api/accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Crypto", type: "CRYPTO", openingBalance: 0 }),
        });
        const body = await created.json();
        if (!created.ok) throw new Error(body.error ?? "Couldn't create a crypto account");
        destination = body.id as string;
      }
      const response = await fetch(`/api/holdings/${holding.id}/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: destination }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn't move the holding");
      const name = accounts.find((a) => a.id === destination)?.name ?? "your new Crypto account";
      showSuccess(`Moved ${holding.symbol} to ${name}`);
      await load();
      await onChanged();
    } catch (err) {
      showError(err instanceof Error ? err.message : "Couldn't move the holding");
    } finally {
      setMovingId(null);
    }
  };

  const edit = (holding: Holding) => {
    const { ticker, market } = splitSymbol(holding.symbol);
    setFormError(null);
    setForm({
      id: holding.id,
      kind: holding.kind,
      market,
      symbol: holding.kind === "STOCK" ? ticker : holding.symbol,
      quantity: String(holding.quantity),
      costBasis: holding.costBasis !== null ? String(holding.costBasis) : "",
    });
  };

  const quantity = Number(form?.quantity);
  const previewValue = preview && Number.isFinite(quantity) && quantity > 0 ? preview.priceInUserCurrency * quantity : null;

  return (
    <DialogShell
      open={Boolean(account)}
      onClose={() => !saving && onClose()}
      fullWidth
      maxWidth="sm"
      title={account ? `${account.name} holdings` : "Holdings"}
      subtitle={
        account?.type === "CRYPTO"
          ? "Add your coins and the account follows live crypto prices."
          : "Add your stocks and ETFs and the account follows live market prices."
      }
    >
      <DialogContent sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Stack spacing={2.5} sx={{ py: 1 }}>
          {loading && holdings.length === 0 ? (
            <Skeleton variant="rounded" height={120} />
          ) : holdings.length > 0 && summary ? (
            <>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: 2,
                    flex: 1,
                  }}
                >
                  <MiniStat label="Market value" value={formatCurrency(summary.totalValue)} />
                  <MiniStat
                    label="Today"
                    value={
                      summary.dayChange !== null
                        ? `${signed(summary.dayChange, formatCurrency)}${summary.dayChangePercent !== null ? ` (${summary.dayChangePercent.toFixed(2)}%)` : ""}`
                        : "—"
                    }
                  />
                  <MiniStat
                    label="Gain / loss"
                    value={
                      summary.gain !== null
                        ? `${signed(summary.gain, formatCurrency)}${summary.gainPercent !== null ? ` (${summary.gainPercent.toFixed(1)}%)` : ""}`
                        : "Add cost to track"
                    }
                  />
                </Box>
                <Tooltip title="Refresh prices now">
                  <span>
                    <IconButton aria-label="Refresh prices" onClick={() => void refreshPrices()} disabled={refreshing}>
                      {refreshing ? <CircularProgress size={18} /> : <RefreshOutlinedIcon fontSize="small" />}
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>

              {misplaced.map((holding) => {
                const homes = accounts.filter(
                  (a) => a.id !== account?.id && allowedHoldingKinds(a.type).includes(holding.kind)
                );
                return (
                  <Alert
                    key={`misplaced-${holding.id}`}
                    severity="warning"
                    variant="outlined"
                    action={
                      <Stack direction="row" spacing={0.5} flexWrap="wrap" justifyContent="flex-end" useFlexGap>
                        {homes.length > 0 ? (
                          homes.map((home) => (
                            <Button
                              key={home.id}
                              size="small"
                              color="inherit"
                              disabled={movingId !== null}
                              onClick={() => void moveHolding(holding, home.id)}
                            >
                              Move to {home.name}
                            </Button>
                          ))
                        ) : (
                          <Button
                            size="small"
                            color="inherit"
                            disabled={movingId !== null}
                            onClick={() => void moveHolding(holding, null)}
                          >
                            {movingId === holding.id ? "Moving…" : "Create crypto account & move"}
                          </Button>
                        )}
                      </Stack>
                    }
                  >
                    {holding.kind === "CRYPTO"
                      ? `${holding.symbol} is crypto, but ${account?.name ?? "this"} is a stock account. Crypto now lives in its own account so the two stay separate.`
                      : `${holding.symbol} is a stock, but ${account?.name ?? "this"} is a crypto account. Stocks belong in an investment account.`}
                  </Alert>
                );
              })}

              <Stack divider={<Divider flexItem />} sx={{ border: 1, borderColor: "divider", borderRadius: 2 }}>
                {holdings.map((holding) => {
                  const meta = KIND_META[holding.kind];
                  const Icon = meta.icon;
                  const gain =
                    holding.costBasis !== null && holding.lastValue !== null ? holding.lastValue - holding.costBasis : null;
                  return (
                    <Stack key={holding.id} direction="row" spacing={1.5} alignItems="center" sx={{ px: 1.5, py: 1.25 }}>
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
                          {holding.kind === "CASH" ? "Cash" : holding.symbol}
                          {holding.name && holding.kind !== "CASH" && (
                            <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                              {holding.name}
                            </Typography>
                          )}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                          {holding.kind === "CASH"
                            ? "Uninvested cash"
                            : holding.lastPrice !== null
                              ? `${holding.quantity.toLocaleString(undefined, { maximumFractionDigits: 8 })} × ${formatCurrency(holding.lastPrice, holding.priceCurrency ?? undefined)}`
                              : `${holding.quantity} · price pending`}
                          {holding.dayChangePercent !== null &&
                            ` · ${holding.dayChangePercent >= 0 ? "+" : ""}${holding.dayChangePercent.toFixed(2)}% today`}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                        <Typography variant="body2" fontWeight={700}>
                          {holding.lastValue !== null ? formatCurrency(holding.lastValue) : "—"}
                        </Typography>
                        {gain !== null && (
                          <Typography variant="caption" color={gain >= 0 ? "success.main" : "error.main"}>
                            {signed(gain, formatCurrency)}
                          </Typography>
                        )}
                      </Box>
                      <Stack direction="row">
                        <IconButton size="small" aria-label={`Edit ${holding.symbol || "cash"}`} onClick={() => edit(holding)}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" aria-label={`Remove ${holding.symbol || "cash"}`} onClick={() => void remove(holding)}>
                          <DeleteOutlineOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Stack>
                  );
                })}
              </Stack>
            </>
          ) : (
            <Alert severity="info" variant="outlined">
              No holdings yet. Add your first one below. Once an account has holdings, its value
              follows live prices instead of the balance you entered.
            </Alert>
          )}

          {form ? (
            <Stack spacing={2} sx={{ p: 2, borderRadius: 2, bgcolor: alpha(theme.palette.primary.main, 0.04), border: 1, borderColor: "divider" }}>
              <Typography variant="subtitle2">{form.id ? "Edit holding" : "Add a holding"}</Typography>
              {formError && <Alert severity="error">{formError}</Alert>}
              <ToggleButtonGroup
                exclusive
                size="small"
                value={form.kind}
                onChange={(_, kind: HoldingKind | null) => kind && setForm({ ...form, kind, symbol: kind === form.kind ? form.symbol : "" })}
                aria-label="Holding type"
              >
                {allowedKinds.map((kind) => {
                  const Icon = KIND_META[kind].icon;
                  return (
                    <ToggleButton key={kind} value={kind} sx={{ gap: 0.75, px: 1.5 }}>
                      <Icon sx={{ fontSize: 18 }} />
                      {KIND_META[kind].label}
                    </ToggleButton>
                  );
                })}
              </ToggleButtonGroup>

              {form.kind !== "CASH" && (
                <Stack direction="row" spacing={1.5}>
                  {form.kind === "STOCK" && (
                    <TextField
                      {...formTextFieldProps}
                      select
                      label="Market"
                      value={form.market}
                      onChange={(e) => setForm({ ...form, market: e.target.value as StockMarket })}
                      sx={{ width: 190, flexShrink: 0 }}
                    >
                      {STOCK_MARKETS.map((market) => (
                        <MenuItem key={market.value} value={market.value}>
                          {market.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                  <TextField
                    {...formTextFieldProps}
                    label={form.kind === "CRYPTO" ? "Symbol (BTC, ETH, SOL…)" : "Ticker (XEQT, VFV, AAPL…)"}
                    value={form.symbol}
                    onChange={(e) => setForm({ ...form, symbol: e.target.value })}
                    required
                    sx={{ flex: 1 }}
                  />
                </Stack>
              )}

              {form.kind !== "CASH" && (previewLoading || preview || previewError) && (
                <Typography variant="caption" color={previewError ? "error.main" : "text.secondary"} sx={{ mt: -1 }}>
                  {previewLoading
                    ? "Looking up live price…"
                    : previewError
                      ? previewError
                      : preview
                        ? `${preview.symbol}${preview.name ? ` · ${preview.name}` : ""} · ${formatCurrency(preview.price, preview.currency)}${preview.currency !== preview.userCurrency ? ` (≈ ${formatCurrency(preview.priceInUserCurrency, preview.userCurrency)})` : ""}`
                        : null}
                </Typography>
              )}

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <TextField
                  {...formTextFieldProps}
                  label={KIND_META[form.kind].quantityLabel}
                  type="number"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  slotProps={{ ...formTextFieldProps.slotProps, htmlInput: { min: 0, step: "any" } }}
                  required
                  sx={{ flex: 1 }}
                />
                {form.kind !== "CASH" && (
                  <TextField
                    {...formTextFieldProps}
                    label="Total paid (optional)"
                    type="number"
                    value={form.costBasis}
                    onChange={(e) => setForm({ ...form, costBasis: e.target.value })}
                    slotProps={{ ...formTextFieldProps.slotProps, htmlInput: { min: 0, step: "0.01" } }}
                    sx={{ flex: 1 }}
                  />
                )}
              </Stack>

              {previewValue !== null && (
                <Typography variant="body2">
                  Worth about <strong>{formatCurrency(previewValue)}</strong> right now
                </Typography>
              )}

              <Stack direction="row" spacing={1} justifyContent="flex-end">
                {holdings.length > 0 && (
                  <Button onClick={() => setForm(null)} disabled={saving}>
                    Cancel
                  </Button>
                )}
                <Button
                  variant="contained"
                  onClick={() => void save()}
                  disabled={saving || !form.quantity || (form.kind !== "CASH" && !form.symbol.trim())}
                  startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                >
                  {saving ? "Saving…" : form.id ? "Save" : "Add holding"}
                </Button>
              </Stack>
            </Stack>
          ) : (
            <Button startIcon={<AddOutlinedIcon />} onClick={() => setForm(emptyForm(defaultKind))} sx={{ alignSelf: "flex-start" }}>
              Add holding
            </Button>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          Prices: Yahoo Finance (stocks, ETFs) and Coinbase (crypto). Refreshed every few minutes.
        </Typography>
        <Button onClick={onClose} disabled={saving}>
          Done
        </Button>
      </DialogActions>
    </DialogShell>
  );
}
