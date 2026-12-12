import { Kpi } from "@/components/Kpi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatViDate, todayYmd } from "@/engine/dates";
import { formatThousandsInput, formatPct, formatQty, parseVndAmount, signedClass } from "@/engine/money";
import {
  CAPITAL_BUCKETS,
  type CapitalBucket,
  type HoldingView,
  type Transaction,
} from "@/engine/types";
import { displayMoney, displayPrice } from "@/lib/display";
import type { DisplayCurrency } from "@/lib/ui-store";
import { SmartDeleteTransactionDialog } from "@/components/SmartDeleteTransactionDialog";
import {
  buildReportRows,
  filterReportRows,
  REPORT_BUCKETS,
  REPORT_KINDS,
  type ReportKind,
} from "@/lib/report-history";
import { usePortfolio } from "@/lib/use-portfolio";
import { usePortfolioMutation } from "@/lib/use-portfolio";
import { deleteCapital, deleteBank, updateBankRedemption } from "@/lib/api/portfolio";
import { deleteCorporateAction } from "@/lib/api/corporate-actions";
import { useUiStore } from "@/lib/ui-store";
import { askEditPin } from "@/lib/edit-pin";
import { ChevronDown, Pencil, Trash2, TrendingUp, TrendingDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

function RealizedProfitCard({
  holding,
  currency,
  usd,
}: {
  holding: HoldingView;
  currency: DisplayCurrency;
  usd: number;
}) {
  const totalPnl = holding.realizedTradePnl + holding.tplusProfitCompleted;
  const pnlPct = holding.totalInvested > 0 ? (totalPnl / holding.totalInvested) * 100 : 0;
  const isProfit = totalPnl >= 0;

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-lg font-bold">{holding.symbol}</span>
        <Badge className={isProfit ? "border-emerald-500 text-emerald-600" : "border-rose-500 text-rose-600"}>
          {isProfit ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
          {formatPct(pnlPct)}
        </Badge>
      </div>
      <div className="mt-1 flex flex-col">
        <span className="text-xs text-muted-foreground uppercase tracking-wider">
          Lãi/Lỗ đã chốt (gồm tác động cổ tức)
        </span>
        <span className={`text-xl font-mono font-bold ${signedClass(totalPnl)}`}>
          {displayMoney(totalPnl, currency, usd)}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-muted-foreground border-t border-border/50 pt-2">
        <div>
          <span>Tổng giá trị mua: </span>
          <span className="font-mono">{displayMoney(holding.totalInvested, currency, usd)}</span>
        </div>
        <div className="text-right">
          <span>Cổ tức gộp (đã phản ánh vào Lãi/Lỗ): </span>
          <span className="font-mono text-emerald-600">{displayMoney(holding.cashDividend, currency, usd)}</span>
        </div>
      </div>
    </div>
  );
}

export function ReportsPage() {
  const { data, isPending } = usePortfolio();
  const currency = useUiStore((s) => s.currency);
  const openTx = useUiStore((s) => s.openTx);
  const openCapitalEdit = useUiStore((s) => s.openCapitalEdit);
  const openBank = useUiStore((s) => s.openBank);
  const deleteCapitalMut = usePortfolioMutation((d: Parameters<typeof deleteCapital>[0]) => deleteCapital(d), "Đã xóa dòng vốn");
  const deleteBankMut = usePortfolioMutation((d: Parameters<typeof deleteBank>[0]) => deleteBank(d), "Đã xóa sổ");
  const deleteActionMut = usePortfolioMutation(
    (d: Parameters<typeof deleteCorporateAction>[0]) => deleteCorporateAction(d),
    "Đã xóa sự kiện GDKHQ",
    true,
  );
  const [deleteTarget, setDeleteTarget] = useState<{ transaction: Transaction; symbol: string } | null>(null);
  const [bucket, setBucket] = useState<"ALL" | CapitalBucket>("ALL");
  const [kind, setKind] = useState<"ALL" | ReportKind>("ALL");
  const [symbol, setSymbol] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [redemptionEditId, setRedemptionEditId] = useState<string | null>(null);
  const [redemptionDate, setRedemptionDate] = useState("");
  const [originalPrincipal, setOriginalPrincipal] = useState("");
  const [redeemedPrincipal, setRedeemedPrincipal] = useState("");
  const [redeemedInterest, setRedeemedInterest] = useState("");
  const updateRedemptionMut = usePortfolioMutation(
    (d: Parameters<typeof updateBankRedemption>[0]) => updateBankRedemption(d),
    "Đã cập nhật lệnh tất toán",
  );

  const allRows = useMemo(() => (data ? buildReportRows(data.ledger, data.state.asOf) : []), [data]);
  const redemptionDeposit = data?.ledger.banks.find((bank) => bank.id === redemptionEditId);
  useEffect(() => {
    if (!redemptionDeposit?.redeemedAt) return;
    setRedemptionDate(redemptionDeposit.redeemedAt);
    setOriginalPrincipal(formatThousandsInput(String(Math.round(redemptionDeposit.principal))));
    setRedeemedPrincipal(formatThousandsInput(String(Math.round(redemptionDeposit.redeemedPrincipal ?? 0))));
    setRedeemedInterest(formatThousandsInput(String(Math.round(redemptionDeposit.redeemedInterest ?? 0))));
  }, [redemptionDeposit]);
  const reportSymbols = useMemo(
    () => [...new Set(
      allRows
        .filter((row) => bucket === "ALL" || row.bucket === bucket)
        .map((row) => row.symbol)
        .filter((value) => value !== "—"),
    )].sort((a, b) => a.localeCompare(b)),
    [allRows, bucket],
  );
  const rows = useMemo(
    () => filterReportRows(allRows, { bucket, kind, symbol, from, to }),
    [allRows, bucket, kind, symbol, from, to],
  );

  if (isPending || !data) return <Skeleton className="h-64" />;
  const s = data.state;
  const usd = s.usdVnd;
  const cashAndReceivables = CAPITAL_BUCKETS.filter(
    (capitalBucket) => capitalBucket !== "BANK",
  ).reduce(
    (sum, capitalBucket) =>
      sum +
      s.cashByBucket[capitalBucket] +
      s.corporateActionReceivableByBucket[capitalBucket],
    0,
  );

  const sumIn = rows.filter((r) => r.kind === "DEPOSIT").reduce((n, r) => n + r.amount, 0);
  const sumOut = rows.filter((r) => r.kind === "WITHDRAW").reduce((n, r) => n + r.amount, 0);

  const realizedHoldings = s.holdings.filter(
    (h) =>
      h.totalInvested > 0 &&
      Math.abs(h.realizedTradePnl + h.tplusProfitCompleted) > 1e-12,
  );

  const vpsRealized = realizedHoldings.filter((h) => h.accountId === "vps");
  const ssiRealized = realizedHoldings.filter((h) => h.accountId === "ssi");
  const cryptoRealized = realizedHoldings.filter((h) => h.assetType === "CRYPTO");

  function openBankRedemptionEdit(depositId: string | undefined) {
    if (!depositId || !data?.ledger.banks.some((bank) => bank.id === depositId)) return;
    setRedemptionEditId(depositId);
  }

  async function submitBankRedemptionEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!redemptionDeposit || !redemptionDate) return;
    const original = parseVndAmount(originalPrincipal);
    const principal = parseVndAmount(redeemedPrincipal);
    const interest = parseVndAmount(redeemedInterest);
    if (original <= 0 || principal < 0 || interest < 0) return;
    const pin = await askEditPin();
    if (!pin) return;
    updateRedemptionMut.mutate(
      {
        data: {
          id: redemptionDeposit.id,
          pin,
          redeemedAt: redemptionDate,
          originalPrincipal: original,
          redeemedPrincipal: principal,
          redeemedInterest: interest,
        },
      },
      { onSuccess: () => setRedemptionEditId(null) },
    );
  }

  return (
    <div className="space-y-5">
      <Dialog
        open={Boolean(redemptionEditId)}
        onOpenChange={(open) => !open && setRedemptionEditId(null)}
      >
        <DialogContent title="Sửa lệnh tất toán sổ">
          <form className="space-y-3" onSubmit={submitBankRedemptionEdit}>
            <p className="text-sm text-muted-foreground">
              Gốc trừ Original được đồng bộ với vốn gốc; gốc nhận về có thể đã gồm lãi tái tục.
            </p>
            <div className="space-y-1">
              <Label>Ngày tất toán</Label>
              <Input
                type="date"
                value={redemptionDate}
                max={todayYmd()}
                onChange={(e) => setRedemptionDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Gốc trừ khỏi Original (VND)</Label>
              <Input
                value={originalPrincipal}
                onChange={(e) => setOriginalPrincipal(formatThousandsInput(e.target.value))}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Gốc nhận về (VND)</Label>
              <Input
                value={redeemedPrincipal}
                onChange={(e) => setRedeemedPrincipal(formatThousandsInput(e.target.value))}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Lãi nhận về (VND)</Label>
              <Input
                value={redeemedInterest}
                onChange={(e) => setRedeemedInterest(formatThousandsInput(e.target.value))}
                required
              />
            </div>
            <Button className="w-full" type="submit" disabled={updateRedemptionMut.isPending}>
              {updateRedemptionMut.isPending ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <SmartDeleteTransactionDialog
        transaction={deleteTarget?.transaction ?? null}
        symbol={deleteTarget?.symbol ?? ""}
        onClose={() => setDeleteTarget(null)}
      />
      <div>
        <h1 className="text-4xl font-semibold tracking-tight">Reports</h1>
        <p className="text-sm text-muted-foreground">Sổ lịch sử toàn danh mục · sửa/xóa cần mã bảo vệ 6 số</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <Kpi label="Original Capital" value={displayMoney(s.originalCapital, currency, usd)} />
        </div>
        <div className="min-w-0">
          <Kpi
            label="Tiền mặt & quyền/cổ tức chờ về"
            value={displayMoney(cashAndReceivables, currency, usd)}
            hint={
              cashAndReceivables < 0
                ? "Âm: kiểm tra vốn nạp hoặc giao dịch đã nhập"
                : "Gồm tiền bán chưa tái đầu tư"
            }
          />
        </div>
        <div className="min-w-0">
          <Kpi label="NAV" value={displayMoney(s.nav, currency, usd)} />
        </div>
        <div className="min-w-0">
          <Kpi
            label="Hiệu suất"
            value={s.originalCapital > 0 ? formatPct(s.totalReturnPct) : displayMoney(s.totalPnl, currency, usd)}
            hint={s.originalCapital > 0 ? displayMoney(s.totalPnl, currency, usd) : "Original Capital = 0 · toàn bộ NAV là lãi/lỗ"}
            tone={s.totalPnl > 0 ? "profit" : s.totalPnl < 0 ? "loss" : "default"}
          />
        </div>
      </div>

      {realizedHoldings.length > 0 && (
        <Card className="p-4">
          <CardTitle className="mb-4">Lãi/lỗ đã chốt lũy kế (Realized P&L)</CardTitle>
          <p className="mb-4 text-sm text-muted-foreground">
            Cộng dồn các lệnh đã chốt theo mã; vị thế đang mở không tính lãi/lỗ chưa thực hiện.
          </p>
          <Tabs defaultValue="vps">
            <TabsList className="mb-4">
              <TabsTrigger value="vps">Stock (VPS)</TabsTrigger>
              <TabsTrigger value="ssi">Stock (SSI)</TabsTrigger>
              <TabsTrigger value="crypto">Crypto</TabsTrigger>
            </TabsList>
            <TabsContent value="vps">
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                {vpsRealized.length > 0 ? (
                  vpsRealized.map((h) => <RealizedProfitCard key={h.assetId} holding={h} currency={currency} usd={usd} />)
                ) : (
                  <p className="text-sm text-muted-foreground col-span-full py-4 text-center">Chưa có lãi/lỗ đã chốt ở VPS</p>
                )}
              </div>
            </TabsContent>
            <TabsContent value="ssi">
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                {ssiRealized.length > 0 ? (
                  ssiRealized.map((h) => <RealizedProfitCard key={h.assetId} holding={h} currency={currency} usd={usd} />)
                ) : (
                  <p className="text-sm text-muted-foreground col-span-full py-4 text-center">Chưa có lãi/lỗ đã chốt ở SSI</p>
                )}
              </div>
            </TabsContent>
            <TabsContent value="crypto">
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                {cryptoRealized.length > 0 ? (
                  cryptoRealized.map((h) => <RealizedProfitCard key={h.assetId} holding={h} currency={currency} usd={usd} />)
                ) : (
                  <p className="text-sm text-muted-foreground col-span-full py-4 text-center">Chưa có lãi/lỗ đã chốt ở Crypto</p>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </Card>
      )}

      <Card>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Lịch sử</CardTitle>
          <Button
            type="button"
            variant="outline"
            aria-expanded={filtersOpen}
            aria-controls="report-history-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            Bộ lọc
            <ChevronDown className={`ml-2 h-4 w-4 transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
          </Button>
        </div>
        {filtersOpen && <div id="report-history-filters" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <Label>Danh mục</Label>
            <Select
              value={bucket}
              onValueChange={(v) => {
                setBucket(v as "ALL" | CapitalBucket);
                setSymbol("ALL");
              }}
              options={REPORT_BUCKETS}
            />
          </div>
          <div className="space-y-1">
            <Label>Loại</Label>
            <Select
              value={kind}
              onValueChange={(v) => setKind(v as "ALL" | ReportKind)}
              options={REPORT_KINDS}
            />
          </div>
          <div className="space-y-1">
            <Label>Mã</Label>
            <Select
              value={symbol}
              onValueChange={setSymbol}
              options={[
                { value: "ALL", label: "All" },
                ...reportSymbols.map((value) => ({ value, label: value })),
              ]}
            />
          </div>
          <div className="space-y-1">
            <Label>Từ ngày</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Đến ngày</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {rows.length} lệnh giao dịch
            {sumIn !== 0 || sumOut !== 0
              ? ` · Nạp ${displayMoney(sumIn, currency, usd)} · Rút ${displayMoney(sumOut, currency, usd)}`
              : ""}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setBucket("ALL");
              setKind("ALL");
              setSymbol("ALL");
              setFrom("");
              setTo("");
            }}
          >
            Xóa bộ lọc
          </Button>
        </div>

        <div className="table-scroll mt-3 max-h-125 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-card text-xs uppercase text-muted-foreground">
              <tr className="border-b border-border">
                <th className="w-12 px-2 py-2">STT</th>
                <th className="px-2 py-2">Ngày</th>
                <th className="px-2 py-2">Danh mục</th>
                <th className="px-2 py-2">Mã</th>
                <th className="px-2 py-2">Loại</th>
                <th className="px-2 py-2 text-right">SL</th>
                <th className="px-2 py-2 text-right">Giá quy đổi / gốc</th>
                <th className="px-2 py-2 text-right">Số tiền</th>
                <th className="px-2 py-2">Ghi chú</th>
                <th className="w-24 px-2 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={r.id} className="border-b border-border/70">
                  <td className="px-2 py-2 text-center font-mono tabular-nums">{idx + 1}</td>
                  <td className="whitespace-nowrap px-2 py-2">{formatViDate(r.date)}</td>
                  <td className="px-2 py-2">{r.bucket === "CRYPTO" ? "Crypto" : r.bucket}</td>
                  <td className="px-2 py-2 font-medium">
                    {r.symbol}
                    {(r.kind === "BUY_TPLUS" || r.kind === "SELL_TPLUS") && (
                      <Badge tone="navy" className="ml-1">
                        T+
                      </Badge>
                    )}
                  </td>
                  <td className="px-2 py-2">{r.kindLabel}</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {r.quantity != null ? formatQty(r.quantity, r.assetType === "ORIGINAL" ? "STOCK" : r.assetType) : "—"}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {r.price != null && r.assetType !== "ORIGINAL" && r.assetType !== "BANK" ? (
                      <div>
                        <div>
                          {displayPrice(
                            r.adjustedPrice ?? r.price,
                            r.assetType,
                            currency,
                            usd,
                          )}
                        </div>
                        {r.adjustedPrice != null &&
                          Math.abs(r.adjustedPrice - r.price) > 0.5 && (
                            <div className="text-[10px] text-muted-foreground">
                              gốc {displayPrice(r.price, r.assetType, currency, usd)}
                            </div>
                          )}
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={`px-2 py-2 text-right font-mono tabular-nums ${signedClass(r.amount)}`}>
                    {r.amount !== 0 ? displayMoney(Math.abs(r.amount), currency, usd) : "—"}
                    {r.amount < 0 ? "" : r.amount > 0 && (r.kind === "DEPOSIT" || r.kind === "SELL" || r.kind === "SELL_TPLUS" || r.kind === "CASH_DIVIDEND") ? "" : ""}
                  </td>
                  <td className="max-w-[16rem] truncate px-2 py-2 text-xs text-muted-foreground" title={r.notes ?? ""}>
                    {r.notes ?? "—"}
                  </td>
                  <td className="px-2 py-2">
                    {r.kind !== "BANK_ROLLOVER" && (
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          className="grid h-9 w-9 place-items-center rounded-md hover:bg-muted"
                          aria-label="Sửa dòng lịch sử"
                          onClick={() => {
                            if (r.kind === "DEPOSIT" || r.kind === "WITHDRAW") {
                              const c = data.ledger.capital.find((item) => item.id === r.id);
                              if (c?.sourceType === "BANK_REDEMPTION") {
                                openBankRedemptionEdit(c.sourceId ?? undefined);
                              } else if (c) {
                                openCapitalEdit(c);
                              }
                              return;
                            }
                            if (r.kind === "BANK_REDEEM") {
                              openBankRedemptionEdit(r.bankDepositId);
                              return;
                            }
                            if (r.kind === "BANK_OPEN") {
                              openBank(r.id.replace(/:open$/, ""));
                              return;
                            }
                            if (r.kind === "EX_RIGHTS" && r.corporateAction) {
                              const action = r.corporateAction;
                              openTx({
                                id: action.id,
                                formKind: "STOCK",
                                assetType: "STOCK",
                                txType: "EX_RIGHTS",
                                symbol: action.symbol,
                                name: action.notes ?? "",
                                txDate: action.exDate,
                                corporateActionType: action.actionType,
                                distributionPct: action.distributionPct,
                                referencePrice: action.referencePrice ?? undefined,
                                subscriptionPrice: action.subscriptionPrice ?? undefined,
                                vpsSubscribedQty: action.vpsSubscribedQty,
                                ssiSubscribedQty: action.ssiSubscribedQty,
                                recordDate: action.recordDate,
                                paymentDate: action.paymentDate,
                              });
                              return;
                            }
                            const t = data.ledger.transactions.find((item) => item.id === r.id);
                            const asset = t ? data.ledger.assets.find((item) => item.id === t.assetId) : undefined;
                            if (t) openTx({ id: t.id, accountId: t.accountId, symbol: asset?.symbol, name: asset?.name, assetType: asset?.assetType, txType: t.txType, txDate: t.txDate, quantity: t.quantity, price: t.price ?? undefined, amount: t.amount, fee: t.fee, tax: t.tax, tradeTplus: t.tradeTplus, fxRate: t.fxRate, stockDivQty: t.stockDivQty, corporateActionId: t.corporateActionId, notes: t.notes, matches: data.ledger.matches.filter((m) => m.sellTxId === t.id).map((m) => ({ buyTxId: m.buyTxId, quantity: m.quantity })) });
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        {r.kind !== "BANK_REDEEM" && !(
                          (r.kind === "DEPOSIT" || r.kind === "WITHDRAW") &&
                          data.ledger.capital.find((item) => item.id === r.id)?.sourceType === "BANK_REDEMPTION"
                        ) && <button
                          type="button"
                          className="grid h-9 w-9 place-items-center rounded-md text-destructive hover:bg-destructive/10"
                          aria-label="Xóa dòng lịch sử"
                          onClick={async () => {
                            if (r.kind === "EX_RIGHTS") {
                              const pin = await askEditPin();
                              if (pin) deleteActionMut.mutate({ data: { id: r.id, pin } });
                              return;
                            }
                            if (r.kind !== "DEPOSIT" && r.kind !== "WITHDRAW" && r.kind !== "BANK_OPEN") {
                              const transaction = data.ledger.transactions.find((item) => item.id === r.id);
                              const asset = transaction ? data.ledger.assets.find((item) => item.id === transaction.assetId) : undefined;
                              if (transaction) setDeleteTarget({ transaction, symbol: asset?.symbol ?? "" });
                              return;
                            }
                            const pin = await askEditPin();
                            if (!pin) return;
                            if (r.kind === "DEPOSIT" || r.kind === "WITHDRAW") deleteCapitalMut.mutate({ data: { id: r.id, pin } });
                            else deleteBankMut.mutate({ data: { id: r.id.replace(/:open$/, ""), pin } });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-2 py-8 text-center text-muted-foreground">
                    Không có dòng nào khớp bộ lọc
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}