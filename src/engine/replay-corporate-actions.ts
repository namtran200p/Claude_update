import {
  CASH_DIVIDEND_NET_FACTOR,
  openQty,
  syncCoreLotCosts,
  type Pos,
} from "./replay-positions";
import type { CorporateAction } from "./types";

export function applyCorporateAction(
  action: CorporateAction,
  positions: Map<string, Pos>,
): void {
  for (const p of positions.values()) {
    if (p.asset.assetType !== "STOCK" || p.asset.symbol !== action.symbol)
      continue;
    if (action.actionType === "RIGHTS_ISSUE") {
      const subscribedQty =
        p.accountId === "vps"
          ? action.vpsSubscribedQty
          : p.accountId === "ssi"
            ? action.ssiSubscribedQty
            : 0;
      const subscriptionPrice = action.subscriptionPrice ?? 0;
      if (subscribedQty <= 0 || subscriptionPrice <= 0) continue;
      const subscriptionCost = subscribedQty * subscriptionPrice;
      p.coreQty += subscribedQty;
      p.coreCostTotal += subscriptionCost;
      p.coreCostVndTotal += subscriptionCost;
      p.coreOriginalCostVndTotal += subscriptionCost;
      p.totalInvested += subscriptionCost;
      p.coreCostLots.push({
        buyTxId: `rights:${action.id}:${p.accountId}`,
        quantity: subscribedQty,
        adjustedCost: subscriptionCost,
      });
      syncCoreLotCosts(p);
      continue;
    }
    const eligibleQty = p.coreQty + openQty(p);
    if (eligibleQty <= 1e-12) continue;

    if (action.actionType === "CASH_DIVIDEND") {
      const grossCashPerShare = 10_000 * (action.distributionPct / 100);
      const netCashPerShare = grossCashPerShare * CASH_DIVIDEND_NET_FACTOR;
      p.cashDividend += eligibleQty * grossCashPerShare;
      let coreCostReduction = 0;
      for (const lot of p.coreCostLots) {
        if (lot.quantity <= 1e-12) continue;
        const reduction = Math.min(
          lot.adjustedCost,
          netCashPerShare * lot.quantity,
        );
        lot.adjustedCost -= reduction;
        coreCostReduction += reduction;
      }
      p.coreCostTotal = Math.max(0, p.coreCostTotal - coreCostReduction);
      p.coreCostVndTotal = Math.max(0, p.coreCostVndTotal - coreCostReduction);
      let dividendProfit = Math.max(
        0,
        p.coreQty * netCashPerShare - coreCostReduction,
      );
      for (const lot of p.openLots) {
        const reduction = Math.min(lot.buyPrice, netCashPerShare);
        dividendProfit += (netCashPerShare - reduction) * lot.qtyRemaining;
        lot.buyPrice -= reduction;
      }
      p.realizedTradePnl += dividendProfit;
      continue;
    }

    const bonusQty = Math.floor(
      eligibleQty * (action.distributionPct / 100) + 1e-9,
    );
    if (bonusQty <= 0) continue;
    const shareFactor = (eligibleQty + bonusQty) / eligibleQty;
    p.coreQty *= shareFactor;
    p.stockDividendQty += bonusQty;
    for (const lot of p.coreCostLots) lot.quantity *= shareFactor;
    for (const lot of p.openLots) {
      lot.qtyRemaining *= shareFactor;
      lot.qtyOriginal *= shareFactor;
      lot.buyPrice /= shareFactor;
    }
  }
}
