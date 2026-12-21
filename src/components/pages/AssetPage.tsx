import { AllocChart } from "@/components/AllocChart";
import { BrokerPieChart } from "@/components/BrokerPieChart";
import { HoldingsTable } from "@/components/HoldingsTable";
import { Button } from "@/components/ui/button";
import { Card, CardDesc, CardTitle, CollapsibleCard } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { formatViDate } from "@/engine/dates";
import { displayMoney, displayPrice } from "@/lib/display";
import { formatPct, formatQty, signedClass } from "@/engine/money";
import { usePortfolio, usePortfolioMutation } from "@/lib/use-portfolio";
import { useUiStore } from "@/lib/ui-store";
import type { AssetType, Transaction } from "@/engine/types";
import { Skeleton } from "@/components/ui/skeleton";
import { SmartDeleteTransactionDialog } from "@/components/SmartDeleteTransactionDialog";
import { NavOriginalCard, PnlCard, TplusLoweredCard } from "@/components/NavOriginalCards";
import { FilterMenu } from "@/components/FilterMenu";
import { Input } from "@/components/ui/input";
import { updateCryptoUsdtBalance } from "@/lib/api/portfolio";
import { askEditPin } from "@/lib/edit-pin";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AssetTransactionHistory } from "@/components/pages/AssetTransactionHistory";

const TITLE: Record<AssetType, { title: string; sub: string }> = {
  DCDS: { title: "DCDS", sub: "Quỹ mở · số CCQ = tiền / giá, làm tròn 4 số" },
  ETF: { title: "ETF", sub: "Quỹ ETF" },
  STOCK: { title: "Stock", sub: "VPS và SSI độc lập về holdings, giá vốn, P&L và T+" },
  CRYPTO: { title: "Crypto", sub: "Giá USD · tỷ giá VND khóa theo từng lệnh" },
};

function CryptoUsdtBalanceEditor({
  balance,
  open,
  onOpenChange,
}: {
  balance: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState(String(balance));
  const mutation = usePortfolioMutation(
    (d: Parameters<typeof updateCryptoUsdtBalance>[0]) => updateCryptoUsdtBalance(d),
    "Đã cập nhật số dư USDT",
  );

  useEffect(() => {
    if (open) setDraft(String(balance));
  }, [balance, open]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(draft);
    if (!Number.isFinite(amount) || amount < 0) return;
    const pin = await askEditPin();
    if (!pin) return;
    try {
      await mutation.mutateAsync({ data: { pin, amount } });
      onOpenChange(false);
    } catch {
      // The mutation reports the server error through the shared toast handler.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Sửa số dư USDT">
        <p className="mb-3 text-sm text-muted-foreground">
          Số USD này được cộng vào NAV Crypto.
        </p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void save(event)}>
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">
            Số USD
            <Input
              aria-label="Số dư USDT (USD)"
              type="number"
              min="0"
              step="any"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              required
            />
          </label>
          <Button type="submit" disabled={mutation.isPending || draft === ""}>
            {mutation.isPending ? "Đang lưu…" : "Lưu số dư"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AssetPage({ assetType }: { assetType: AssetType }) {
  const { data, isPending } = usePortfolio();
  const currency = useUiStore((s) => s.currency);
  const stockFilter = useUiStore((s) => s.stockFilter);
  const setStockFilter = useUiStore((s) => s.setStockFilter);
  const openTx = useUiStore((s) => s.openTx);
  const [deleteTarget, setDeleteTarget] = useState<{ transaction: Transaction; symbol: string } | null>(null);
  const [txFilterSymbols, setTxFilterSymbols] = useState<string[]>([]);
  const [showTxFilter, setShowTxFilter] = useState(false);
  const [collapsedTxYears, setCollapsedTxYears] = useState<Record<string, boolean>>({});
  const [usdtEditOpen, setUsdtEditOpen] = useState(false);
  const handleOpenUsdtEdit = useCallback(() => setUsdtEditOpen(true), []);

  const holdings = useMemo(() => {
    const rows = data?.state.holdings ?? [];
    const byType = rows.filter((h) => h.assetType === assetType);
    return assetType === "STOCK" && stockFilter !== "ALL"
      ? byType.filter((h) => h.accountId === stockFilter)
      : byType;
  }, [data?.state.holdings, assetType, stockFilter]);

  const activeHoldings = useMemo(
    () => holdings.filter((h) => (h.quantity ?? 0) > 1e-12),
    [holdings],
  );
  const cryptoHoldings = useMemo(
    () => activeHoldings.filter((h) => h.marketValue > 0),
    [activeHoldings],
  );
  const usdtValue = (data?.ledger.usdtBalance ?? 0) * (data?.state.usdVnd ?? 0);
  const cryptoTotal = useMemo(
    () => cryptoHoldings.reduce((sum, h) => sum + h.marketValue, 0) + usdtValue,
    [cryptoHoldings, usdtValue],
  );
  const pie = useMemo(
    () =>
      [...cryptoHoldings]
        .sort((a, b) => b.marketValue - a.marketValue)
        .map((h) => ({
          key: "CRYPTO",
          label: h.symbol,
          value: h.marketValue,
          pct: cryptoTotal > 0 ? (h.marketValue / cryptoTotal) * 100 : 0,
        }))
        .concat([{
          key: "USDT",
          label: "USDT",
          value: usdtValue,
          pct: cryptoTotal > 0 ? (usdtValue / cryptoTotal) * 100 : 0,
        }]),
    [cryptoHoldings, cryptoTotal, usdtValue],
  );
  const vpsPie = useMemo(
    () =>
      [...activeHoldings]
        .filter((h) => h.accountId === "vps")
        .sort((a, b) => b.marketValue - a.marketValue)
        .map((h) => {
          const tot = activeHoldings.filter((x) => x.accountId === "vps").reduce((sum, x) => sum + x.marketValue, 0);
          return { key: h.assetId, label: h.symbol, value: h.marketValue, pct: tot ? (h.marketValue / tot) * 100 : 0 };
        }),
    [activeHoldings],
  );
  const ssiPie = useMemo(
    () =>
      [...activeHoldings]
        .filter((h) => h.accountId === "ssi")
        .sort((a, b) => b.marketValue - a.marketValue)
        .map((h) => {
          const tot = activeHoldings.filter((x) => x.accountId === "ssi").reduce((sum, x) => sum + x.marketValue, 0);
          return { key: h.assetId, label: h.symbol, value: h.marketValue, pct: tot ? (h.marketValue / tot) * 100 : 0 };
        }),
    [activeHoldings],
  );
  const originalCompare = useMemo(() => {
    const original = data?.state.originalByBucket;
    if (!original) return [];
    const total = original.VPS + original.SSI;
    return [
      { key: "VPS", label: "VPS", value: original.VPS, pct: total > 0 ? (original.VPS / total) * 100 : 0 },
      { key: "SSI", label: "SSI", value: original.SSI, pct: total > 0 ? (original.SSI / total) * 100 : 0 },
    ];
  }, [data?.state.originalByBucket]);
  const navCompare = useMemo(() => {
    const nav = data?.state.navByBucket;
    if (!nav) return [];
    const total = nav.VPS + nav.SSI;
    return [
      { key: "VPS", label: "VPS", value: nav.VPS, pct: total > 0 ? (nav.VPS / total) * 100 : 0 },
      { key: "SSI", label: "SSI", value: nav.SSI, pct: total > 0 ? (nav.SSI / total) * 100 : 0 },
    ];
  }, [data?.state.navByBucket]);

  if (isPending || !data) return <Skeleton className="h-64" />;
  const { state, ledger } = data;
  const usd = state.usdVnd;
    const meta = TITLE[assetType];
    const ob = state.originalByBucket;
  const originalByBucketUsd = state.originalByBucketUsd;
  const nb = state.navByBucket;
  const tb = state.tplusByBucket;
  let sliceNav = 0;
  let sliceOriginal = 0;
  let sliceOriginalUsd: number | undefined;
  let sliceName = meta.title;
    const tplusSlice: { key: string; title: string; amount: number; hint: string }[] = [];

  function editTx(t: Transaction) {
    const a = ledger.assets.find((x) => x.id === t.assetId);
    openTx({
      id: t.id,
      accountId: t.accountId,
      symbol: a?.symbol,
      name: a?.name,
      assetType: a?.assetType ?? assetType,
      txType: t.txType,
      tradeTplus: t.tradeTplus,
      price: t.price ?? undefined,
      txDate: t.txDate,
      quantity: t.quantity,
      amount: t.amount,
      fee: t.fee,
      tax: t.tax,
      fxRate: t.fxRate,
      stockDivQty: t.stockDivQty,
      corporateActionId: t.corporateActionId,
      notes: t.notes,
      matches: ledger.matches
        .filter((m) => m.sellTxId === t.id)
        .map((m) => ({ buyTxId: m.buyTxId, quantity: m.quantity })),
    });
  }

  if (assetType === "DCDS") {
    sliceNav = nb.DCDS;
    sliceOriginal = ob.DCDS;
    sliceName = "DCDS";
  } else if (assetType === "ETF") {
    sliceNav = nb.ETF;
    sliceOriginal = ob.ETF;
    sliceName = "ETF";
  } else if (assetType === "CRYPTO") {
    sliceNav = nb.CRYPTO;
    sliceOriginal = ob.CRYPTO;
    sliceOriginalUsd = originalByBucketUsd.CRYPTO;
    sliceName = "Crypto";
    tplusSlice.push({
      key: "crypto",
      title: "T+ đã hạ vốn",
      amount: tb.CRYPTO,
      hint: "Crypto · lợi nhuận T+ ròng đã COMPLETED",
    });
  } else if (assetType === "STOCK") {
    if (stockFilter === "vps") {
      sliceNav = nb.VPS;
      sliceOriginal = ob.VPS;
      sliceName = "VPS";
      tplusSlice.push({
        key: "vps",
        title: "T+ đã hạ vốn",
        amount: tb.VPS,
        hint: "VPS · lợi nhuận T+ ròng đã COMPLETED",
      });
    } else if (stockFilter === "ssi") {
      sliceNav = nb.SSI;
      sliceOriginal = ob.SSI;
      sliceName = "SSI";
      tplusSlice.push({
        key: "ssi",
        title: "T+ đã hạ vốn",
        amount: tb.SSI,
        hint: "SSI · lợi nhuận T+ ròng đã COMPLETED",
      });
    } else {
      sliceNav = nb.VPS + nb.SSI;
      sliceOriginal = ob.VPS + ob.SSI;
      sliceName = "Stock";
      tplusSlice.push(
        {
          key: "vps",
          title: "T+ đã hạ vốn · VPS",
          amount: tb.VPS,
          hint: "VPS · lợi nhuận T+ ròng đã COMPLETED",
        },
        {
          key: "ssi",
          title: "T+ đã hạ vốn · SSI",
          amount: tb.SSI,
          hint: "SSI · lợi nhuận T+ ròng đã COMPLETED",
        },
      );
    }
  }

  const kpiGrid =
    assetType === "STOCK" && stockFilter === "ALL"
      ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4 md:items-stretch"
      : tplusSlice.length > 0
        ? "grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-stretch"
        : "grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:items-stretch";



  const txs = ledger.transactions.filter((t) => {
    const a = ledger.assets.find((x) => x.id === t.assetId);
    if (!a || a.assetType !== assetType) return false;
    if (assetType === "STOCK" && stockFilter !== "ALL") return t.accountId === stockFilter;
    return true;
  });



  return (
    <div className="space-y-5">
      <SmartDeleteTransactionDialog
        transaction={deleteTarget?.transaction ?? null}
        symbol={deleteTarget?.symbol ?? ""}
        onClose={() => setDeleteTarget(null)}
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-semibold">{meta.title}</h1>
          <p className="text-sm text-muted-foreground">{meta.sub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {assetType === "STOCK" && (
              <FilterMenu
                value={stockFilter}
                onChange={setStockFilter}
                options={[
                  { id: "ALL", label: "All" },
                  { id: "vps", label: "VPS" },
                  { id: "ssi", label: "SSI" },
                ]}
              />
            )}
          <Button onClick={() => openTx({ assetType, accountId: assetType === "STOCK" ? (stockFilter === "ssi" ? "ssi" : "vps") : undefined, txType: "BUY" })}>
            Buy
          </Button>
              <Button
          variant="outline"
          onClick={() =>
            openTx({
              assetType,
              accountId: assetType === "STOCK" ? (stockFilter === "ssi" ? "ssi" : "vps") : undefined,
              txType: "SELL",
            })
          }
        >
          Sell
        </Button>
        </div>
      </div>
      <div className={kpiGrid}>
        <NavOriginalCard
          title={`NAV / Original ${sliceName}`}
          originalLabel={`Original ${sliceName}`}
          nav={sliceNav}
          original={sliceOriginal}
          usdVnd={usd}
          originalUsd={sliceOriginalUsd}
        />
        <PnlCard
          pnl={sliceNav - sliceOriginal}
          original={sliceOriginal}
          subtitle={`NAV − Original ${sliceName}`}
          usdVnd={usd}
          pnlUsd={sliceOriginalUsd != null ? sliceNav / usd - sliceOriginalUsd : undefined}
          originalUsd={sliceOriginalUsd}
        />
        {tplusSlice.map((c) => (
          <TplusLoweredCard key={c.key} title={c.title} amount={c.amount} hint={c.hint} usdVnd={usd} />
        ))}
      </div>
            {assetType === "STOCK" && stockFilter === "ALL" && (
                <div className="flex flex-wrap items-start gap-4">
          <Card className="w-full sm:w-[32rem]">
            <CardTitle>Original VPS / SSI</CardTitle>
            <CardDesc className="mb-3">Vốn gốc theo tài khoản · % trên tổng Original Stock</CardDesc>
            <BrokerPieChart data={originalCompare} usdVnd={usd} centerLabel="Original" />
          </Card>
          <Card className="w-full sm:w-[32rem]">
            <CardTitle>NAV VPS / SSI</CardTitle>
            <CardDesc className="mb-3">Giá trị hiện tại theo tài khoản · % trên tổng NAV Stock</CardDesc>
            <BrokerPieChart data={navCompare} usdVnd={usd} centerLabel="NAV" />
          </Card>
        </div>
      )}
                  {assetType === "STOCK" && (
        <div className="grid gap-4 md:grid-cols-10">
          <Card className={stockFilter === "ssi" ? "md:col-span-3" : stockFilter === "vps" ? "md:col-span-7" : "md:col-span-5"}>
            <CardTitle>VPS</CardTitle>
            <AllocChart data={vpsPie} usdVnd={usd} />
          </Card>
          <Card className={stockFilter === "vps" ? "md:col-span-3" : stockFilter === "ssi" ? "md:col-span-7" : "md:col-span-5"}>
            <CardTitle>SSI</CardTitle>
            <AllocChart data={ssiPie} usdVnd={usd} />
          </Card>
        </div>
      )}

      {assetType === "CRYPTO" && (
        <CollapsibleCard title="Phân bổ mã" defaultOpen>
          <AllocChart
            usdVnd={usd}
            data={pie}
          />
        </CollapsibleCard>
      )}

      {assetType === "DCDS" || assetType === "ETF" ? (() => {
        const openLots = [];
        for (const h of holdings) {
          const assetTxs = txs
            .filter((t) => t.assetId === h.assetId)
            .sort((a, b) => a.txDate.localeCompare(b.txDate) || a.createdAt.localeCompare(b.createdAt));
          const buys = assetTxs.filter((t) => t.txType === "BUY").map((t) => ({ ...t, remaining: t.quantity || 0 }));
          const sells = assetTxs.filter((t) => t.txType === "SELL");

          for (const sell of sells) {
            let sellQty = sell.quantity || 0;
            for (const buy of buys) {
              if (sellQty <= 0) break;
              if (buy.remaining > 0) {
                const take = Math.min(buy.remaining, sellQty);
                buy.remaining -= take;
                sellQty -= take;
              }
            }
          }

          openLots.push(
            ...buys
              .filter((b) => b.remaining > 1e-12)
              .map((b) => ({
                ...b,
                symbol: h.symbol,
                currentPrice: h.currentPrice,
              }))
          );
        }

        openLots.sort((a, b) => b.txDate.localeCompare(a.txDate) || b.createdAt.localeCompare(a.createdAt));

        const totalQty = openLots.reduce((s, b) => s + b.remaining, 0);
        const totalCost = openLots.reduce((s, b) => s + b.remaining * (b.price || 0), 0);
        const avgCost = totalQty > 0 ? totalCost / totalQty : 0;

        return (
          <CollapsibleCard
            title="Vị thế"
            description={`Tổng số lượng: ${formatQty(totalQty, assetType)} · Giá vốn TB: ${displayPrice(avgCost, assetType, currency, usd)}`}
            defaultOpen
          >
            <div className="table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-2 py-2 font-medium">Ngày</th>
                    <th className="px-2 py-2 font-medium text-right">SL</th>
                    <th className="px-2 py-2 font-medium text-right">Giá mua</th>
                    <th className="px-2 py-2 font-medium text-right">Lãi/lỗ</th>
                    <th className="px-2 py-2 font-medium text-right">NAV</th>
                    <th className="px-2 py-2 font-medium text-right">P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {openLots.map((b) => {
                    const price = b.price || 0;
                    const navVal = b.remaining * b.currentPrice;
                    const pnl = b.remaining * (b.currentPrice - price);
                    const costBasis = b.remaining * price;
                    const pct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
                    return (
                      <tr key={b.id} className="border-b border-border/70 hover:bg-muted/50">
                        <td className="px-2 py-2 font-medium">{formatViDate(b.txDate)}</td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums">{formatQty(b.remaining, assetType)}</td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums">{displayPrice(price, assetType, currency, usd)}</td>
                        <td className={`px-2 py-2 text-right font-mono tabular-nums ${signedClass(pnl)}`}>
                          {formatPct(pct)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums">{displayMoney(navVal, currency, usd)}</td>
                        <td className={`px-2 py-2 text-right font-mono tabular-nums ${signedClass(pnl)}`}>
                          {displayMoney(pnl, currency, usd)}
                        </td>
                      </tr>
                    );
                  })}
                  {openLots.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-sm text-muted-foreground">
                        Chưa có vị thế.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CollapsibleCard>
        );
      })() : (
        <CollapsibleCard
          title="Vị thế"
          description="Giá vốn đã gồm hạ vốn T+ đã COMPLETED"
          defaultOpen
        >
          <HoldingsTable
            rows={holdings}
            usdVnd={usd}
            usdtBalance={assetType === "CRYPTO" ? ledger.usdtBalance : undefined}
            onEditUsdt={assetType === "CRYPTO" ? handleOpenUsdtEdit : undefined}
          />
        </CollapsibleCard>
      )}
      {assetType === "CRYPTO" && (
        <CryptoUsdtBalanceEditor
          balance={ledger.usdtBalance}
          open={usdtEditOpen}
          onOpenChange={setUsdtEditOpen}
        />
      )}

      {assetType === "STOCK" && (() => {
        const dividendRows = holdings
          .filter((h) => Math.abs(h.cashDividend) > 0 || h.stockDividendQty > 0)
          .sort((a, b) => {
            const aTotal = Math.abs(a.cashDividend) + a.stockDividendQty * 1000;
            const bTotal = Math.abs(b.cashDividend) + b.stockDividendQty * 1000;
            return bTotal - aTotal;
          });

        const groups = [
          { key: "vps", label: "VPS", rows: dividendRows.filter((h) => h.accountId === "vps") },
          { key: "ssi", label: "SSI", rows: dividendRows.filter((h) => h.accountId === "ssi") },
        ].filter((group) => group.rows.length > 0);

        if (groups.length === 0) {
          return (
            <CollapsibleCard title="Cổ tức lũy kế" defaultOpen>
              <p className="text-sm text-muted-foreground">Chưa có cổ tức.</p>
            </CollapsibleCard>
          );
        }

        return (
          <CollapsibleCard title="Cổ tức lũy kế" defaultOpen>
            <div className="space-y-5">
              {groups.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0F172A] dark:text-white">{group.label}</div>
                  <div className="hidden sm:block">
                    <table className="w-full table-fixed text-left text-xs">
                      <thead className="text-[10px] uppercase text-muted-foreground">
                        <tr className="border-b border-border">
                          <th className="px-2 py-2 font-medium">Mã</th>
                          <th className="px-2 py-2 text-right font-medium">Tiền mặt</th>
                          <th className="px-2 py-2 text-right font-medium">CP thưởng</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.rows.map((h) => (
                          <tr key={`${group.key}-${h.assetId}`} className="border-b border-border/70">
                            <td className="px-2 py-2 font-medium">{h.symbol}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums">
                              {h.cashDividend > 0 ? displayMoney(h.cashDividend, currency, usd) : "—"}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums">
                              {h.stockDividendQty > 0 ? formatQty(h.stockDividendQty, "STOCK") : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-2 sm:hidden">
                    {group.rows.map((h) => (
                      <div
                        key={`${group.key}-${h.assetId}`}
                        className="grid grid-cols-[minmax(0,0.55fr)_minmax(0,1fr)_minmax(0,0.85fr)] items-center gap-1.5 border-b border-border/70 py-2 text-[11px] last:border-0"
                      >
                        <span className="min-w-0 truncate font-semibold">{h.symbol}</span>
                        <span className="min-w-0 text-right">
                          <span className="block text-[9px] text-muted-foreground">Tiền mặt</span>
                          <span className="break-words font-mono tabular-nums">
                            {h.cashDividend > 0 ? displayMoney(h.cashDividend, currency, usd) : "—"}
                          </span>
                        </span>
                        <span className="min-w-0 text-right">
                          <span className="block text-[9px] text-muted-foreground">CP thưởng</span>
                          <span className="break-words font-mono tabular-nums">
                            {h.stockDividendQty > 0 ? formatQty(h.stockDividendQty, "STOCK") : "—"}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleCard>
        );
      })()}

      <AssetTransactionHistory
        assetType={assetType}
        txs={txs}
        ledger={ledger}
        state={state}
        currency={currency}
        usd={usd}
        txFilterSymbols={txFilterSymbols}
        setTxFilterSymbols={setTxFilterSymbols}
        showTxFilter={showTxFilter}
        setShowTxFilter={setShowTxFilter}
        collapsedTxYears={collapsedTxYears}
        setCollapsedTxYears={setCollapsedTxYears}
        editTx={editTx}
        setDeleteTarget={setDeleteTarget}
      />
    </div>
  );
}
