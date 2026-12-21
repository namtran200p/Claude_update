import type { Dispatch, SetStateAction } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/card";
import { formatViDayMonth } from "@/engine/dates";
import { displayMoney, displayPrice } from "@/lib/display";
import { formatQty } from "@/engine/money";
import type {
  AssetType,
  LedgerSnapshot,
  PortfolioState,
  Transaction,
} from "@/engine/types";
import type { DisplayCurrency } from "@/lib/ui-store";

type AssetTransactionHistoryProps = {
  assetType: AssetType;
  txs: Transaction[];
  ledger: LedgerSnapshot;
  state: PortfolioState;
  currency: DisplayCurrency;
  usd: number;
  txFilterSymbols: string[];
  setTxFilterSymbols: Dispatch<SetStateAction<string[]>>;
  showTxFilter: boolean;
  setShowTxFilter: Dispatch<SetStateAction<boolean>>;
  collapsedTxYears: Record<string, boolean>;
  setCollapsedTxYears: Dispatch<SetStateAction<Record<string, boolean>>>;
  editTx: (transaction: Transaction) => void;
  setDeleteTarget: Dispatch<
    SetStateAction<{ transaction: Transaction; symbol: string } | null>
  >;
};

export function AssetTransactionHistory({
  assetType,
  txs,
  ledger,
  state,
  currency,
  usd,
  txFilterSymbols,
  setTxFilterSymbols,
  showTxFilter,
  setShowTxFilter,
  collapsedTxYears,
  setCollapsedTxYears,
  editTx,
  setDeleteTarget,
}: AssetTransactionHistoryProps) {
  return (
    <>
      {(() => {
        const txSymbols = Array.from(
          new Set(
            txs
              .map((t) => ledger.assets.find((a) => a.id === t.assetId)?.symbol)
              .filter(Boolean) as string[],
          ),
        ).sort();
        const filteredTxs =
          txFilterSymbols.length > 0
            ? txs.filter((t) => {
                const a = ledger.assets.find((a) => a.id === t.assetId);
                return a && txFilterSymbols.includes(a.symbol);
              })
            : txs;
        const sortedTxs = filteredTxs
          .slice()
          .sort(
            (a, b) =>
              b.txDate.localeCompare(a.txDate) ||
              b.createdAt.localeCompare(a.createdAt),
          );
        const transactionYears: { year: string; items: Transaction[] }[] = [];
        for (const transaction of sortedTxs) {
          const year = transaction.txDate.slice(0, 4);
          const last = transactionYears[transactionYears.length - 1];
          if (last?.year === year) last.items.push(transaction);
          else transactionYears.push({ year, items: [transaction] });
        }

        return (
          <CollapsibleCard
            title="Lịch sử giao dịch"
            defaultOpen={false}
            headerAction={
              (assetType === "STOCK" || assetType === "CRYPTO") &&
              txSymbols.length > 0 ? (
                <Button
                  size="sm"
                  variant={txFilterSymbols.length > 0 ? "secondary" : "ghost"}
                  className="h-8 text-xs px-3 font-medium"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTxFilter((prev) => !prev);
                  }}
                >
                  {txFilterSymbols.length > 0
                    ? `Đã lọc (${txFilterSymbols.length})`
                    : "Lọc mã"}
                </Button>
              ) : undefined
            }
          >
            {showTxFilter &&
              (assetType === "STOCK" || assetType === "CRYPTO") &&
              txSymbols.length > 0 && (
                <div className="flex flex-wrap gap-1.5 p-3 border-b border-border bg-muted/20">
                  <span className="text-xs text-muted-foreground self-center mr-1">
                    Lọc theo:
                  </span>
                  {txSymbols.map((sym) => {
                    const active = txFilterSymbols.includes(sym);
                    return (
                      <Button
                        key={sym}
                        size="sm"
                        variant={active ? "default" : "outline"}
                        className="h-7 text-xs rounded-full px-3"
                        onClick={() =>
                          setTxFilterSymbols((prev) =>
                            prev.includes(sym)
                              ? prev.filter((s) => s !== sym)
                              : [...prev, sym],
                          )
                        }
                      >
                        {sym}
                      </Button>
                    );
                  })}
                  {txFilterSymbols.length > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs rounded-full px-3 text-muted-foreground hover:text-foreground"
                      onClick={() => setTxFilterSymbols([])}
                    >
                      Bỏ lọc
                    </Button>
                  )}
                </div>
              )}
            <div className="table-scroll max-h-125 overflow-y-auto p-4">
              {transactionYears.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#94A3B8] bg-[#CDD5DF] px-3 py-6 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                  Chưa có giao dịch.
                </p>
              ) : (
                <div className="space-y-4">
                  {transactionYears.map((group) => {
                    const byDate = group.items.reduce<
                      Record<string, Transaction[]>
                    >((acc, transaction) => {
                      acc[transaction.txDate] ??= [];
                      acc[transaction.txDate].push(transaction);
                      return acc;
                    }, {});
                    const isCollapsed = !!collapsedTxYears[group.year];

                    return (
                      <section key={group.year} className="relative last:mb-0">
                        <div className="relative flex items-center gap-2 pl-1">
                          <div className="absolute left-0 top-1/2 h-px w-5 -translate-y-1/2 bg-[#CBD5E1] dark:bg-[#334155]" />
                          <div className="absolute left-[calc(100%-0.2rem)] top-1/2 h-px w-4 -translate-y-1/2 bg-[#CBD5E1] dark:bg-[#334155]" />
                          <button
                            type="button"
                            aria-expanded={!isCollapsed}
                            onClick={() =>
                              setCollapsedTxYears((prev) => ({
                                ...prev,
                                [group.year]: !prev[group.year],
                              }))
                            }
                            className="relative z-10 flex items-center rounded-xl border border-[#0F172A] bg-[#0F172A] px-3 py-2 text-left shadow-sm transition hover:bg-[#1E293B] dark:border-[#94A3B8] dark:bg-[#354969] dark:hover:bg-[#475569]"
                          >
                            <span className="text-[11px] font-bold tabular-nums tracking-[0.14em] text-white">
                              {group.year}
                            </span>
                          </button>
                        </div>

                        {!isCollapsed && (
                          <div className="relative mt-2 ml-4 border-l border-[#CBD5E1] pl-3 dark:border-[#334155]">
                            {Object.entries(byDate).map(
                              ([date, transactions]) => (
                                <div key={date} className="pb-6 last:pb-0">
                                  <div className="flex items-center gap-2 text-[11px] font-semibold tabular-nums tracking-[0.08em] text-[#475569] dark:text-[#94A3B8]">
                                    <span className="inline-block h-2 w-2 rounded-full bg-[#94A3B8] dark:bg-[#64748B]" />
                                    <span>{formatViDayMonth(date)}</span>
                                  </div>

                                  <div className="mt-1 ml-4 border-l border-[#E2E8F0] pl-3 dark:border-[#334155]">
                                    {transactions.map((transaction) => {
                                      const asset = ledger.assets.find(
                                        (item) =>
                                          item.id === transaction.assetId,
                                      );
                                      const typeLabel =
                                        transaction.txType === "BUY"
                                          ? "MUA"
                                          : transaction.txType === "SELL"
                                            ? "BÁN"
                                            : transaction.txType ===
                                                "CASH_DIVIDEND"
                                              ? "CỔ TỨC TIỀN"
                                              : "CỔ TỨC CỔ PHIẾU";
                                      const tone =
                                        transaction.txType === "BUY"
                                          ? "profit"
                                          : transaction.txType === "SELL"
                                            ? "loss"
                                            : "muted";
                                      const buyLotCost =
                                        transaction.txType === "BUY" &&
                                        assetType === "STOCK"
                                          ? state.holdings
                                              .find(
                                                (holding) =>
                                                  holding.assetId ===
                                                  transaction.assetId,
                                              )
                                              ?.buyLotCosts.find(
                                                (lot) =>
                                                  lot.buyTxId ===
                                                  transaction.id,
                                              )
                                          : undefined;
                                      const displayedBuyPrice =
                                        buyLotCost && transaction.price != null
                                          ? buyLotCost.adjustedPrice
                                          : transaction.price;

                                      return (
                                        <div
                                          key={transaction.id}
                                          className="relative py-1 pl-3.5"
                                        >
                                          <span className="absolute left-0 top-[0.8rem] h-1 w-1 rounded-full bg-[#64748B] dark:bg-[#94A3B8]" />
                                          <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0 flex-1">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge tone={tone}>
                                                  {typeLabel}
                                                </Badge>
                                                <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                                                  {asset?.symbol ?? "—"}
                                                </span>
                                                {transaction.tradeTplus && (
                                                  <Badge tone="navy">T+</Badge>
                                                )}
                                              </div>
                                              <p className="mt-1 text-xs leading-5 text-[#475569] dark:text-[#CBD5E1]">
                                                SL{" "}
                                                {transaction.quantity != null
                                                  ? formatQty(
                                                      transaction.quantity,
                                                      assetType,
                                                    )
                                                  : "—"}
                                                {" · "}
                                                {displayedBuyPrice != null
                                                  ? displayPrice(
                                                      displayedBuyPrice,
                                                      assetType,
                                                      currency,
                                                      usd,
                                                    )
                                                  : displayMoney(
                                                      transaction.amount,
                                                      currency,
                                                      usd,
                                                    )}
                                                {buyLotCost &&
                                                  transaction.price != null &&
                                                  Math.abs(
                                                    buyLotCost.adjustedPrice -
                                                      transaction.price,
                                                  ) > 0.5 && (
                                                    <span className="ml-1 text-[10px] text-muted-foreground">
                                                      (giá vốn đã điều chỉnh)
                                                    </span>
                                                  )}
                                              </p>
                                            </div>
                                            <div className="flex shrink-0 gap-1">
                                              <Button
                                                size="icon"
                                                variant="outline"
                                                className="h-8 w-8 min-h-8 p-0"
                                                title="Sửa"
                                                aria-label="Sửa"
                                                onClick={() =>
                                                  editTx(transaction)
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
                                                onClick={() =>
                                                  setDeleteTarget({
                                                    transaction,
                                                    symbol: asset?.symbol ?? "",
                                                  })
                                                }
                                              >
                                                <Trash2 />
                                              </Button>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ),
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          </CollapsibleCard>
        );
      })()}
    </>
  );
}
