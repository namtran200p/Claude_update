import { Checkbox } from "@/components/ui/checkbox";
import { formatQty, formatPct, signedClass } from "@/engine/money";
import type { AssetType, OpenTplusLot } from "@/engine/types";
import { formatViDate } from "@/engine/dates";
import { displayMoney, displayPrice } from "@/lib/display";
import type { DisplayCurrency } from "@/lib/ui-store";

type TplusLotMatcherProps = {
  openLots: OpenTplusLot[];
  selectedLotIds: string[];
  parsedQty: number;
  tplusCovered: boolean;
  parsedPrice: number;
  holdingCurrentPrice: number | undefined;
  defaultFeePct: number;
  defaultTaxPct: number;
  assetType: AssetType;
  currency: DisplayCurrency;
  usdVnd: number;
  onToggleLot: (buyTxId: string) => void;
};

export function TplusLotMatcher({
  openLots,
  selectedLotIds,
  parsedQty,
  tplusCovered,
  parsedPrice,
  holdingCurrentPrice,
  defaultFeePct,
  defaultTaxPct,
  assetType,
  currency,
  usdVnd,
  onToggleLot: toggleLot,
}: TplusLotMatcherProps) {
  const holding = { currentPrice: holdingCurrentPrice };

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Chọn lệnh BUY T+ đang OPEN để khớp</p>
      <p className="text-xs text-muted-foreground">
        {parsedQty <= 0
          ? "Nhập khối lượng bán trước, rồi tick lô. Tick vừa đủ số bán thì không tick thêm."
          : tplusCovered
            ? "Đã đủ số lượng bán. Bỏ tick nếu muốn chọn lô khác."
            : "Tick lô đến khi vừa đủ số lượng bán. Phần chưa tick (nếu còn) trừ vị thế gốc."}
      </p>
      {openLots.map((l) => {
        const checked = selectedLotIds.includes(l.buyTxId);
        const locked = parsedQty <= 0 || (!checked && tplusCovered);
        // Đây là preview cho lệnh Sell đang nhập, bao gồm thuế phí
        const previewSellPrice =
          parsedPrice > 0 ? parsedPrice : (holding?.currentPrice ?? 0);
        const buyFeeAlloc =
          l.qtyOriginal > 0 ? (l.buyFee * l.qtyRemaining) / l.qtyOriginal : 0;
        const sellNotional = l.qtyRemaining * previewSellPrice;
        const estSellFee = (sellNotional * defaultFeePct) / 100;
        const estSellTax = (sellNotional * defaultTaxPct) / 100;

        const netGross = sellNotional - l.qtyRemaining * l.buyPrice;
        const pnl = netGross - buyFeeAlloc - estSellFee - estSellTax;
        const totalCost = l.qtyRemaining * l.buyPrice + buyFeeAlloc;
        const pct = totalCost > 0 ? (pnl / totalCost) * 100 : 0;
        return (
          <label
            key={l.buyTxId}
            className={`flex items-start gap-2 text-sm ${locked ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
          >
            <Checkbox
              className="mt-0.5 shrink-0"
              checked={checked}
              disabled={locked}
              onCheckedChange={() => toggleLot(l.buyTxId)}
            />
            <span className="min-w-0 flex-1 whitespace-normal break-words leading-5">
              {formatViDate(l.buyDate)} · {formatQty(l.qtyRemaining, assetType)}
              /{formatQty(l.qtyOriginal, assetType)} @{" "}
              {displayPrice(l.buyPrice, assetType, currency, usdVnd)}
              {" · "}
              <span className={signedClass(pnl)}>
                {displayMoney(pnl, currency, usdVnd)}
              </span>{" "}
              <span className={signedClass(pct)}>{formatPct(pct)}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
