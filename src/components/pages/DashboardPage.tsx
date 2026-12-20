import { AllocChart } from "@/components/AllocChart";
import { DepositCapitalButton } from "@/components/DepositCapitalButton";
import { HoldingsTable } from "@/components/HoldingsTable";
import { NavCapitalChart } from "@/components/NavCapitalChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard, CollapsibleCardGroup } from "@/components/ui/card";
import { formatViDate } from "@/engine/dates";
import { NavOriginalCard, PnlCard, TplusLoweredCard } from "@/components/NavOriginalCards";
import { signedClass } from "@/engine/money";
import { displayMoney } from "@/lib/display";
import { formatUsd } from "@/engine/money";
import { usePortfolio, usePortfolioMutation } from "@/lib/use-portfolio";
import { useUiStore } from "@/lib/ui-store";
import { deleteCapital } from "@/lib/api/portfolio";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterMenu } from "@/components/FilterMenu";
import { Pencil, Trash2 } from "lucide-react";
import { askEditPin } from "@/lib/edit-pin";
import { useMemo } from "react";

const CAT_ORDER = ["DCDS", "ETF", "STOCK", "CRYPTO", "BANK"] as const;
const CAT_LABEL: Record<string, string> = {
  DCDS: "DCDS",
  ETF: "ETF",
  STOCK: "Stock",
  CRYPTO: "Crypto",
  BANK: "Bank",
};

export function DashboardPage() {
  const { data, isPending } = usePortfolio();
  const currency = useUiStore((s) => s.currency);
  const stockFilter = useUiStore((s) => s.stockFilter);
  const setStockFilter = useUiStore((s) => s.setStockFilter);
  const openCapital = useUiStore((s) => s.openCapital);
  const openCapitalEdit = useUiStore((s) => s.openCapitalEdit);
  const openTx = useUiStore((s) => s.openTx);
  const delCapital = usePortfolioMutation(
    (d: Parameters<typeof deleteCapital>[0]) => deleteCapital(d),
    "Đã xóa dòng vốn gốc",
  );

  const holdings = useMemo(
    () =>
      data?.state.holdings.filter((h) => {
        if (stockFilter === "ALL") return true;
        if (h.assetType !== "STOCK") return true;
        return h.accountId === stockFilter;
      }) ?? [],
    [data?.state.holdings, stockFilter],
  );

  const alloc = useMemo(
    () =>
      CAT_ORDER.map((k) => ({
        key: k,
        label: CAT_LABEL[k],
        value: data?.state.allocation[k]?.value ?? 0,
        pct: data?.state.allocation[k]?.pct ?? 0,
      })),
    [data?.state.allocation],
  );

  if (isPending || !data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  }

  const { state, ledger } = data;
  const usd = state.usdVnd;


  const recent = [...ledger.transactions].sort((a, b) => b.txDate.localeCompare(a.txDate) || b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Sổ cái giao dịch và dòng tiền</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DepositCapitalButton
            originalByBucket={state.originalByBucket}
            usdVnd={usd}
            onDeposit={() => openCapital("DEPOSIT")}
          />
          <Button variant="outline" onClick={() => openCapital("WITHDRAW")}>
            Rút vốn gốc
          </Button>
          <Button variant="outline" onClick={() => openTx()}>
            Giao dịch
          </Button>
        </div>
      </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-stretch">
        <NavOriginalCard
          title="NAV / Original Capital"
          originalLabel="Original Capital"
          nav={state.nav}
          original={state.originalCapital}
          usdVnd={usd}
        />
        <PnlCard
          pnl={state.totalPnl}
          original={state.originalCapital}
          subtitle="NAV (gồm tiền và cổ tức) − Original Capital"
          usdVnd={usd}
        />
        <TplusLoweredCard
          amount={state.tplusProfit}
          hint="Lợi nhuận T+ ròng đã COMPLETED"
          usdVnd={usd}
        />
      </div>
            {/* Hàng biểu đồ: Phân bổ (cột ngang) + NAV/Vốn gốc 6 tháng */}
      <CollapsibleCardGroup defaultOpen>
        <div className="grid gap-4 lg:grid-cols-2">
          <CollapsibleCard
            title="Phân bổ danh mục"
            description="DCDS → ETF → Stock → Crypto → Bank · hiển thị % và giá trị"
            defaultOpen
          >
            <AllocChart data={alloc} usdVnd={usd} />
          </CollapsibleCard>

          <CollapsibleCard
            title="NAV & Original Capital"
            description="6 tháng gần nhất · chỉ các mốc có thay đổi (nạp/rút hoặc giao dịch)"
            defaultOpen
          >
            <NavCapitalChart ledger={ledger} usdVnd={usd} />
          </CollapsibleCard>
        </div>
      </CollapsibleCardGroup>

      {/* Bảng Holdings full chiều ngang */}
      <CollapsibleCard
        title="Holdings"
        description="VPS / SSI độc lập · T+ OPEN cộng vào SL"
        defaultOpen
        headerAction={
          <div className="flex gap-1">
            <FilterMenu
              value={stockFilter}
              onChange={setStockFilter}
              options={[
                { id: "ALL", label: "All" },
                { id: "vps", label: "VPS" },
                { id: "ssi", label: "SSI" },
              ]}
            />
          </div>
        }
      >
        <HoldingsTable rows={holdings} usdVnd={usd} />
      </CollapsibleCard>

      <CollapsibleCardGroup defaultOpen>
        <div className="grid gap-4 lg:grid-cols-2">
          <CollapsibleCard
            title="Vốn gốc"
            description="Nạp / Rút · Sửa số tiền, ngày, danh mục, ghi chú"
            defaultOpen
          >
          <ul className="max-h-[13.5rem] space-y-2 overflow-y-auto pr-1 text-sm">
            {ledger.capital.length === 0 && (
              <li className="text-muted-foreground">Chưa nạp vốn. Bấm Nạp vốn gốc.</li>
            )}
            {ledger.capital
              .slice()
              .reverse()
              .map((c) => (
                <li key={c.id} className="flex items-start gap-2 border-b border-border/50 pb-2 last:border-0">
                  <span className="min-w-0 flex-1">
                    {formatViDate(c.movementDate)} · {c.kind === "DEPOSIT" ? "Nạp" : "Rút"} · {c.bucket}
                    {c.notes ? (
                      <span className="mt-0.5 block text-xs text-muted-foreground">{c.notes}</span>
                    ) : null}
                  </span>
                  <span className={`shrink-0 font-mono tabular-nums ${c.kind === "DEPOSIT" ? "text-profit" : "text-loss"}`}>
                    {c.kind === "DEPOSIT" ? "+" : "−"}
                    {c.bucket === "CRYPTO" && currency === "USD"
                      ? formatUsd(c.amount / (c.fxRate ?? usd))
                      : displayMoney(c.amount, currency, usd)}
                  </span>
                  {c.sourceType !== "BANK_REDEMPTION" && <div className="flex shrink-0 gap-0.5">
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 min-h-8 p-0"
                      title="Sửa"
                      aria-label="Sửa"
                      onClick={() =>
                        openCapitalEdit({
                          id: c.id,
                          kind: c.kind,
                          amount: c.amount,
                          fxRate: c.fxRate,
                          movementDate: c.movementDate,
                          notes: c.notes,
                          bucket: c.bucket,
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 min-h-8 p-0"
                      title="Xóa"
                      aria-label="Xóa"
                      disabled={delCapital.isPending}
                      onClick={async () => {
                        if (!window.confirm("Bạn chắc chưa? Xóa dòng vốn gốc này?")) return;
                        const pin = await askEditPin();
                        if (pin) delCapital.mutate({ data: { id: c.id, pin } });
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>}
                </li>
              ))}
          </ul>
          </CollapsibleCard>
          <CollapsibleCard title="Giao dịch gần đây" defaultOpen>
            <ul className="max-h-[13.5rem] space-y-2 overflow-y-auto pr-2 text-sm">
            {recent.length === 0 && <li className="text-muted-foreground">Chưa có lệnh. Sổ cái đang trống.</li>}
            {recent.map((t) => {
              const asset = ledger.assets.find((a) => a.id === t.assetId);
              return (
                <li key={t.id} className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 break-words pr-1 leading-5">
                    {formatViDate(t.txDate)} · {t.txType} {asset?.symbol ?? ""} {t.tradeTplus ? <Badge tone="navy">T+</Badge> : null}
                  </span>
                  <span className={`shrink-0 min-w-[3.75rem] text-right font-mono tabular-nums ${signedClass(t.txType === "SELL" ? 1 : -1)}`}>
                    {t.quantity ?? ""}
                  </span>
                </li>
              );
            })}
            </ul>
          </CollapsibleCard>
        </div>
      </CollapsibleCardGroup>
    </div>
  );
}
