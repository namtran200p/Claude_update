import { num } from "./money";
import {
  accountBucket,
  adjustedAvg,
  applyCoreSell,
  cryptoGross,
  ensurePos,
  netCashDividend,
  originalAvg,
  syncCoreLotCosts,
  type Pos,
} from "./replay-positions";
import type {
  Asset,
  CapitalBucket,
  CorporateAction,
  LedgerSnapshot,
  Transaction,
} from "./types";

export interface TxContext {
  ledger: LedgerSnapshot;
  assets: Map<string, Asset>;
  positions: Map<string, Pos>;
  cashByBucket: Record<CapitalBucket, number>;
  corporateActionReceivableByBucket: Record<CapitalBucket, number>;
  cashDividendActions: CorporateAction[];
  cashDividendEntitlements: Map<string, Map<string, number>>;
  matchesBySell: Map<string, LedgerSnapshot["matches"]>;
}

/** Áp một giao dịch vào tiền mặt và vị thế (theo thứ tự timeline). */
export function applyTransaction(tx: Transaction, ctx: TxContext): void {
  const {
    ledger,
    assets,
    positions,
    cashByBucket,
    corporateActionReceivableByBucket,
    cashDividendActions,
    cashDividendEntitlements,
    matchesBySell,
  } = ctx;
  const txAsset = tx.assetId ? assets.get(tx.assetId) : undefined;
  const bucket = accountBucket(tx.accountId, ledger.accounts);
  if (bucket) {
    const fx = tx.fxRate ?? ledger.usdVnd;
    const currencyMultiplier = txAsset?.assetType === "CRYPTO" ? fx : 1;
    const qty = num(tx.quantity);
    const price = num(tx.price);
    const grossAmount = num(tx.amount) || qty * price;
    if (tx.txType === "BUY") {
      cashByBucket[bucket] -= (grossAmount + num(tx.fee)) * currencyMultiplier;
    } else if (tx.txType === "SELL") {
      cashByBucket[bucket] +=
        (grossAmount - num(tx.fee) - num(tx.tax)) * currencyMultiplier;
    } else if (tx.txType === "CASH_DIVIDEND") {
      const matchingAction = cashDividendActions.find(
        (action) =>
          txAsset?.symbol === action.symbol &&
          (tx.corporateActionId === action.id ||
            tx.txDate === (action.paymentDate ?? action.exDate)),
      );
      if (matchingAction) {
        const entitlement =
          cashDividendEntitlements.get(matchingAction.id)?.get(tx.accountId) ??
          0;
        const receivable = Math.min(
          entitlement,
          corporateActionReceivableByBucket[bucket],
        );
        corporateActionReceivableByBucket[bucket] -= receivable;
      }
      cashByBucket[bucket] += netCashDividend(num(tx.amount), num(tx.tax));
    }
  }
  if (!tx.assetId) return;
  const asset = assets.get(tx.assetId);
  if (!asset) return;
  const p = ensurePos(positions, asset, ledger.accounts);
  const qty = num(tx.quantity);
  const price = num(tx.price);
  const fee = num(tx.fee);
  const tax = num(tx.tax);

  if (tx.txType === "BUY") {
    const isCrypto = asset.assetType === "CRYPTO";
    const fx = tx.fxRate ?? ledger.usdVnd;
    const buyCostNative = qty * price + fee;
    const buyCostVnd = isCrypto ? buyCostNative * fx : buyCostNative;
    p.totalInvested += buyCostVnd;

    const allowTplus =
      tx.tradeTplus &&
      (asset.assetType === "STOCK" || asset.assetType === "CRYPTO") &&
      p.coreQty > 1e-12;
    if (allowTplus) {
      p.openLots.push({
        buyTxId: tx.id,
        buyDate: tx.txDate,
        qtyRemaining: qty,
        qtyOriginal: qty,
        buyPrice: price,
        buyFee: fee,
        originalCostVnd: buyCostVnd,
        fxRate: tx.fxRate,
      });
    } else {
      p.coreCostTotal += buyCostNative;
      p.coreCostVndTotal += buyCostVnd;
      p.coreOriginalCostVndTotal += buyCostVnd;
      p.coreQty += qty;
      p.coreCostLots.push({
        buyTxId: tx.id,
        quantity: qty,
        adjustedCost: buyCostNative,
      });
      syncCoreLotCosts(p);
    }
    return;
  }

  if (tx.txType === "CASH_DIVIDEND") {
    const net = netCashDividend(num(tx.amount), tax);
    const coveredByCorporateAction = ledger.corporateActions.some(
      (action) =>
        !action.deletedAt &&
        action.actionType === "CASH_DIVIDEND" &&
        action.symbol === asset.symbol &&
        (action.id === tx.corporateActionId ||
          action.paymentDate === tx.txDate),
    );
    if (!coveredByCorporateAction) p.cashDividend += net;
    if (!coveredByCorporateAction) {
      if (net >= p.coreCostTotal) {
        const excess = net - p.coreCostTotal;
        p.coreCostTotal = 0;
        p.coreCostVndTotal = 0;
        if (excess > 0) p.realizedTradePnl += excess;
      } else {
        p.coreCostTotal -= net;
        p.coreCostVndTotal -= net;
      }
    }
    syncCoreLotCosts(p);
    return;
  }

  if (tx.txType === "STOCK_DIVIDEND") {
    const coveredByCorporateAction = ledger.corporateActions.some(
      (action) =>
        !action.deletedAt &&
        action.actionType === "STOCK_DIVIDEND" &&
        action.symbol === asset.symbol &&
        (action.paymentDate ?? action.exDate) === tx.txDate,
    );
    if (coveredByCorporateAction) return;
    const add =
      num(tx.stockDivQty) ||
      (num(tx.dividendPerShare) > 0
        ? p.coreQty * num(tx.dividendPerShare)
        : qty);
    const coreQtyBeforeDividend = p.coreQty;
    p.coreQty += add;
    if (coreQtyBeforeDividend > 0) {
      const ratio = p.coreQty / coreQtyBeforeDividend;
      for (const lot of p.coreCostLots) lot.quantity *= ratio;
    }
    p.stockDividendQty += add;
    return;
  }

  if (tx.txType !== "SELL") return;

  const matched = matchesBySell.get(tx.id) ?? [];
  let matchedQty = 0;
  const avgBefore = adjustedAvg(p);
  const origBefore = originalAvg(p);
  const holdingBefore = p.coreQty;

  for (const m of matched) {
    const lot = p.openLots.find(
      (l) => l.buyTxId === m.buyTxId && l.qtyRemaining > 0,
    );
    if (!lot) continue;
    const take = Math.min(m.quantity, lot.qtyRemaining, qty - matchedQty);
    if (take <= 0) continue;

    const buyFeeAlloc =
      lot.qtyOriginal > 0 ? (lot.buyFee * take) / lot.qtyOriginal : 0;
    const sellFeeAlloc = qty > 0 ? (fee * take) / qty : 0;
    const sellTaxAlloc = qty > 0 ? (tax * take) / qty : 0;
    const buyFx = lot.fxRate ?? ledger.usdVnd;
    const sellFx = tx.fxRate ?? ledger.usdVnd;
    const grossNative = (price - lot.buyPrice) * take;
    let grossVnd: number;
    if (asset.assetType === "CRYPTO") {
      grossVnd = cryptoGross(lot.buyPrice, buyFx, price, sellFx, take);
    } else {
      grossVnd = grossNative;
    }
    const netNative = grossNative - buyFeeAlloc - sellFeeAlloc - sellTaxAlloc;
    const netVnd =
      grossVnd -
      (asset.assetType === "CRYPTO"
        ? buyFeeAlloc * buyFx + (sellFeeAlloc + sellTaxAlloc) * sellFx
        : buyFeeAlloc + sellFeeAlloc + sellTaxAlloc);
    lot.qtyRemaining -= take;
    matchedQty += take;
    p.tplusReduction += netNative;
    p.tplusReductionVnd += netVnd;
    syncCoreLotCosts(p);

    const avgAfter = adjustedAvg(p);
    p.cycles.push({
      id: `${tx.id}:${lot.buyTxId}:${take}`,
      assetId: asset.id,
      symbol: asset.symbol,
      assetType: asset.assetType,
      accountId: p.accountId,
      accountName: p.accountName,
      buyTxId: lot.buyTxId,
      sellTxId: tx.id,
      buyDate: lot.buyDate,
      sellDate: tx.txDate,
      holdingBefore,
      buyQuantity: lot.qtyOriginal,
      buyPrice: lot.buyPrice,
      sellQuantity: take,
      sellPrice: price,
      fees: buyFeeAlloc + sellFeeAlloc,
      tax: sellTaxAlloc,
      grossProfit: grossVnd,
      netProfit: netVnd,
      cryptoNetProfitUsd: asset.assetType === "CRYPTO" ? netNative : undefined,
      avgCostBefore: avgBefore || origBefore,
      avgCostAfter: avgAfter,
      costReduction: (avgBefore || origBefore) - avgAfter,
      remainingHolding: p.coreQty,
      remainingUnrealized: 0,
      status: lot.qtyRemaining > 0 ? "PARTIAL" : "COMPLETED",
    });
  }

  p.openLots = p.openLots.filter((l) => l.qtyRemaining > 1e-12);
  const leftover = qty - matchedQty;
  if (leftover > 1e-12) {
    const netProceedsNative =
      leftover * price - (qty > 0 ? ((fee + tax) * leftover) / qty : 0);
    const sellFx = tx.fxRate ?? ledger.usdVnd;
    const netProceedsVnd =
      asset.assetType === "CRYPTO"
        ? netProceedsNative * sellFx
        : netProceedsNative;
    applyCoreSell(p, leftover, netProceedsVnd);
  }
}
