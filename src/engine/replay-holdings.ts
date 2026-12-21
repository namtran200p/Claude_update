import { num } from "./money";
import {
  adjustedAvg,
  openCost,
  openQty,
  originalAvg,
  sellRates,
  type Pos,
} from "./replay-positions";
import type {
  HoldingView,
  LedgerSnapshot,
  TplusCard,
  TplusCycleRecord,
} from "./types";

/** Từ vị thế sau khi chạy timeline, dựng danh sách mã đang giữ và T+. */
export function buildHoldings(
  positions: Map<string, Pos>,
  ledger: LedgerSnapshot,
) {
  const holdings: HoldingView[] = [];
  const tplusCards: TplusCard[] = [];
  const tplusHistory: TplusCycleRecord[] = [];

  for (const p of positions.values()) {
    const totalQty = p.coreQty + openQty(p);
    const price = num(p.asset.currentPrice) || adjustedAvg(p) || originalAvg(p);
    const isCrypto = p.asset.assetType === "CRYPTO";
    const fx = ledger.usdVnd;
    const mv = isCrypto ? totalQty * price * fx : totalQty * price;
    const coreBasisNative = Math.max(0, p.coreCostTotal - p.tplusReduction);
    const coreBasisVnd = Math.max(0, p.coreCostVndTotal - p.tplusReductionVnd);
    const tplusBasis = isCrypto
      ? p.openLots.reduce((s, l) => {
          const fxBuy = l.fxRate ?? fx;
          const feeShare =
            l.qtyOriginal > 0 ? (l.buyFee * l.qtyRemaining) / l.qtyOriginal : 0;
          return s + l.qtyRemaining * l.buyPrice * fxBuy + feeShare * fxBuy;
        }, 0)
      : openCost(p);
    const tplusBasisNative = isCrypto
      ? p.openLots.reduce((s, l) => {
          const feeShare =
            l.qtyOriginal > 0 ? (l.buyFee * l.qtyRemaining) / l.qtyOriginal : 0;
          return s + l.qtyRemaining * l.buyPrice + feeShare;
        }, 0)
      : openCost(p);
    const costBasis = coreBasisVnd + tplusBasis;
    const originalOpenCostBasis = p.openLots.reduce(
      (sum, lot) =>
        sum +
        (lot.qtyOriginal > 0
          ? (lot.originalCostVnd * lot.qtyRemaining) / lot.qtyOriginal
          : 0),
      0,
    );
    const originalCostBasis =
      p.coreOriginalCostVndTotal + originalOpenCostBasis;
    const unreal = mv - costBasis;
    const cryptoCostBasisUsd = isCrypto
      ? coreBasisNative + tplusBasisNative
      : undefined;
    const cryptoUnrealizedPnlUsd = isCrypto
      ? totalQty * price - (cryptoCostBasisUsd ?? 0)
      : undefined;
    const adj = adjustedAvg(p);
    const orig = originalAvg(p);

    for (const c of p.cycles) {
      c.remainingUnrealized = unreal;
      tplusHistory.push(c);
    }

    if (
      totalQty > 1e-12 ||
      p.realizedTradePnl !== 0 ||
      p.tplusReductionVnd !== 0 ||
      p.cashDividend !== 0
    ) {
      holdings.push({
        assetId: p.asset.id,
        accountId: p.accountId,
        accountName: p.accountName,
        accountKind: p.accountKind,
        symbol: p.asset.symbol,
        name: p.asset.name || p.asset.symbol,
        assetType: p.asset.assetType,
        currency: p.asset.currency,
        coreQty: p.coreQty,
        openTplusQty: openQty(p),
        quantity: totalQty,
        originalAvgCost: orig,
        adjustedAvgCost: adj,
        currentPrice: price,
        marketValue: mv,
        costBasis,
        originalCostBasis,
        unrealizedPnl: unreal,
        cryptoCostBasisUsd,
        cryptoUnrealizedPnlUsd,
        realizedTradePnl: p.realizedTradePnl,
        cashDividend: p.cashDividend,
        stockDividendQty: p.stockDividendQty,
        tplusProfitCompleted: p.tplusReductionVnd,
        totalInvested: p.totalInvested,
        openLots: p.openLots,
        buyLotCosts: p.coreCostLots
          .filter((lot) => lot.quantity > 1e-12)
          .map((lot) => ({
            buyTxId: lot.buyTxId,
            remainingQty: lot.quantity,
            adjustedPrice: lot.adjustedCost / lot.quantity,
          })),
      });
    }

    const oq = openQty(p);
    if (oq > 1e-12) {
      const weightedBuy =
        p.openLots.reduce((s, l) => s + l.qtyRemaining * l.buyPrice, 0) / oq;
      const mult = p.asset.assetType === "CRYPTO" ? 1.05 : 1.03;
      const { feePct, taxPct } = sellRates(ledger.fees, p.accountKind);
      const totalQtyBe = p.coreQty + oq;
      const drag = 1 - (feePct + taxPct) / 100;
      let breakEven = 0;
      if (totalQtyBe > 0 && drag > 0) {
        if (isCrypto) {
          breakEven = (cryptoCostBasisUsd ?? 0) / (totalQtyBe * drag);
        } else {
          breakEven = costBasis / (totalQtyBe * drag);
        }
      }
      tplusCards.push({
        assetId: p.asset.id,
        accountId: p.accountId,
        accountName: p.accountName,
        symbol: p.asset.symbol,
        name: p.asset.name || p.asset.symbol,
        assetType: p.asset.assetType,
        coreQty: p.coreQty,
        openTplusQty: oq,
        tradePrice: weightedBuy,
        originalAvgCost: orig,
        adjustedAvgCost: adj,
        currentPrice: price,
        suggestedSell: weightedBuy * mult,
        breakEvenPrice: breakEven,
        remainingUnrealized: unreal,
        cryptoRemainingUnrealizedUsd: cryptoUnrealizedPnlUsd,
        tplusProfitCompleted: p.tplusReductionVnd,
        openLots: p.openLots,
      });
    }
  }

  return { holdings, tplusCards, tplusHistory };
}
