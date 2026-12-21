import { replayBank } from "./bank";
import { todayYmd } from "./dates";
import { roundTo4 } from "./money";
import {
  emptyBuckets,
  replayOriginalByBucket,
  replayOriginalByBucketUsd,
} from "./replay-capital";
import { applyCorporateAction } from "./replay-corporate-actions";
import { buildHoldings } from "./replay-holdings";
import {
  accountBucket,
  CASH_DIVIDEND_NET_FACTOR,
  openQty,
  sortTx,
  type Pos,
} from "./replay-positions";
import { applyTransaction } from "./replay-transactions";
import type { LedgerSnapshot, PortfolioState } from "./types";
import { CAPITAL_BUCKETS } from "./types";

export { emptyBuckets, replayOriginalByBucket, replayOriginalByBucketUsd };

/**
 * Shared Calculation Engine. UI must never compute P&L / holdings itself.
 * Replay is deterministic from the ledger (soft-deleted rows excluded).
 */
export function replayPortfolio(
  ledger: LedgerSnapshot,
  asOf = todayYmd(),
): PortfolioState {
  const originalByBucket = replayOriginalByBucket(ledger.capital, asOf);
  const originalByBucketUsd = replayOriginalByBucketUsd(
    ledger.capital,
    ledger.usdVnd,
    asOf,
  );
  const originalCapital = CAPITAL_BUCKETS.reduce(
    (s, b) => s + originalByBucket[b],
    0,
  );

  const assets = new Map(ledger.assets.map((a) => [a.id, a]));
  const positions = new Map<string, Pos>();
  const cashByBucket = emptyBuckets();
  const corporateActionReceivableByBucket = emptyBuckets();
  const txs = ledger.transactions
    .filter((t) => !t.deletedAt)
    .slice()
    .sort(sortTx);
  const cashDividendActions = ledger.corporateActions.filter(
    (action) =>
      !action.deletedAt &&
      action.actionType === "CASH_DIVIDEND" &&
      action.exDate <= asOf,
  );
  const cashDividendEntitlements = new Map<string, Map<string, number>>();
  const rightsEntitlements = new Map<string, Map<string, number>>();
  const timeline = [
    ...ledger.capital
      .filter(
        (movement) =>
          !movement.deletedAt &&
          movement.bucket !== "BANK" &&
          movement.movementDate <= asOf,
      )
      .map((movement) => ({
        date: movement.movementDate,
        priority: -1,
        createdAt: movement.createdAt,
        id: movement.id,
        capitalMovement: movement,
      })),
    ...ledger.corporateActions
      .filter(
        (action) =>
          !action.deletedAt &&
          (action.actionType === "RIGHTS_ISSUE"
            ? (action.paymentDate ?? action.exDate) <= asOf
            : action.exDate <= asOf),
      )
      .map((action) => ({
        date:
          action.actionType === "RIGHTS_ISSUE"
            ? (action.paymentDate ?? action.exDate)
            : action.exDate,
        priority: action.actionType === "RIGHTS_ISSUE" ? 1 : 0,
        createdAt: action.createdAt,
        id: action.id,
        action,
      })),
    ...ledger.corporateActions
      .filter(
        (action) =>
          !action.deletedAt &&
          action.actionType === "RIGHTS_ISSUE" &&
          action.exDate <= asOf,
      )
      .map((action) => ({
        date: action.exDate,
        priority: 0,
        createdAt: action.createdAt,
        id: `${action.id}:rights-entitlement`,
        rightsEntitlement: action,
      })),
    ...cashDividendActions
      .filter((action) => (action.paymentDate ?? action.exDate) <= asOf)
      .map((action) => ({
        date: action.paymentDate ?? action.exDate,
        priority: 1,
        createdAt: action.createdAt,
        id: `${action.id}:cash-payment`,
        dividendPayment: action,
      })),
    ...txs
      .filter((tx) => tx.txDate <= asOf)
      .map((tx) => ({
        date: tx.txDate,
        priority: 2,
        createdAt: tx.createdAt,
        id: tx.id,
        transaction: tx,
      })),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.priority - b.priority ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  const matchesBySell = new Map<string, typeof ledger.matches>();
  for (const m of ledger.matches) {
    const list = matchesBySell.get(m.sellTxId) ?? [];
    list.push(m);
    matchesBySell.set(m.sellTxId, list);
  }

  for (const item of timeline) {
    if ("capitalMovement" in item) {
      const movement = item.capitalMovement;
      cashByBucket[movement.bucket] +=
        movement.kind === "DEPOSIT" ? movement.amount : -movement.amount;
      continue;
    }
    if ("dividendPayment" in item) {
      const action = item.dividendPayment;
      const entitlements = cashDividendEntitlements.get(action.id);
      for (const [accountId, amount] of entitlements ?? []) {
        const hasLinkedPayment = txs.some(
          (tx) =>
            tx.txType === "CASH_DIVIDEND" &&
            tx.accountId === accountId &&
            tx.assetId != null &&
            assets.get(tx.assetId)?.symbol === action.symbol &&
            (tx.corporateActionId === action.id ||
              tx.txDate === (action.paymentDate ?? action.exDate)),
        );
        if (hasLinkedPayment) continue;
        const bucket = accountBucket(accountId, ledger.accounts);
        if (!bucket || amount === 0) continue;
        const receivable = Math.min(
          amount,
          corporateActionReceivableByBucket[bucket],
        );
        corporateActionReceivableByBucket[bucket] -= receivable;
        cashByBucket[bucket] += receivable;
      }
      continue;
    }
    if ("rightsEntitlement" in item) {
      const action = item.rightsEntitlement;
      const entitlements = new Map<string, number>();
      const referencePrice = action.referencePrice ?? 0;
      const subscriptionPrice = action.subscriptionPrice ?? 0;
      const ratio = action.distributionPct / 100;
      const theoreticalExPrice =
        referencePrice > 0 && ratio > 0
          ? (referencePrice + ratio * subscriptionPrice) / (1 + ratio)
          : 0;
      const rightValuePerShare = Math.max(
        0,
        theoreticalExPrice - subscriptionPrice,
      );
      for (const position of positions.values()) {
        if (
          position.asset.assetType !== "STOCK" ||
          position.asset.symbol !== action.symbol
        ) {
          continue;
        }
        const subscribedQty =
          position.accountId === "vps"
            ? action.vpsSubscribedQty
            : position.accountId === "ssi"
              ? action.ssiSubscribedQty
              : 0;
        const eligibleQty = position.coreQty + openQty(position);
        const maxEntitlement = Math.floor(eligibleQty * ratio + 1e-9);
        const recognizedQty = Math.min(subscribedQty, maxEntitlement);
        const amount = recognizedQty * rightValuePerShare;
        const bucket = accountBucket(position.accountId, ledger.accounts);
        if (!bucket || amount <= 0) continue;
        entitlements.set(
          position.accountId,
          (entitlements.get(position.accountId) ?? 0) + amount,
        );
        corporateActionReceivableByBucket[bucket] += amount;
      }
      rightsEntitlements.set(action.id, entitlements);
      continue;
    }
    if ("action" in item) {
      const action = item.action;
      if (action.actionType === "CASH_DIVIDEND") {
        const entitlement = new Map<string, number>();
        for (const position of positions.values()) {
          if (
            position.asset.assetType !== "STOCK" ||
            position.asset.symbol !== action.symbol
          ) {
            continue;
          }
          const bucket = accountBucket(position.accountId, ledger.accounts);
          if (!bucket) continue;
          const eligibleQty = position.coreQty + openQty(position);
          const amount =
            eligibleQty *
            10_000 *
            (action.distributionPct / 100) *
            CASH_DIVIDEND_NET_FACTOR;
          entitlement.set(
            position.accountId,
            (entitlement.get(position.accountId) ?? 0) + amount,
          );
          corporateActionReceivableByBucket[bucket] += amount;
        }
        cashDividendEntitlements.set(action.id, entitlement);
      } else if (action.actionType === "RIGHTS_ISSUE") {
        const entitlements = rightsEntitlements.get(action.id);
        for (const [accountId, amount] of entitlements ?? []) {
          const bucket = accountBucket(accountId, ledger.accounts);
          if (!bucket) continue;
          corporateActionReceivableByBucket[bucket] -= Math.min(
            amount,
            corporateActionReceivableByBucket[bucket],
          );
        }
        cashByBucket.VPS -=
          action.vpsSubscribedQty * (action.subscriptionPrice ?? 0);
        cashByBucket.SSI -=
          action.ssiSubscribedQty * (action.subscriptionPrice ?? 0);
      }
      applyCorporateAction(item.action, positions);
      continue;
    }
    applyTransaction(item.transaction, {
      ledger,
      assets,
      positions,
      cashByBucket,
      corporateActionReceivableByBucket,
      cashDividendActions,
      cashDividendEntitlements,
      matchesBySell,
    });
  }

  const { holdings, tplusCards, tplusHistory } = buildHoldings(
    positions,
    ledger,
  );

  const activeBanks = ledger.banks
    .filter((b) => !b.deletedAt && b.status === "ACTIVE" && b.startDate <= asOf)
    .map((b) =>
      replayBank(
        b,
        ledger.bankRates.filter((r) => r.depositId === b.id),
        asOf,
      ),
    )
    .sort(
      (a, b) =>
        a.remainingDays - b.remainingDays ||
        a.bankName.localeCompare(b.bankName),
    );

  const redeemedBanks = ledger.banks
    .filter(
      (b) => !b.deletedAt && b.status === "REDEEMED" && b.startDate <= asOf,
    )
    .map((b) =>
      replayBank(
        b,
        ledger.bankRates.filter((r) => r.depositId === b.id),
        asOf,
      ),
    );

  const bankValue = [...activeBanks, ...redeemedBanks].reduce(
    (s, b) => s + b.currentValue,
    0,
  );
  const bankInterest =
    activeBanks.reduce((s, b) => s + b.accumulatedInterest, 0) +
    redeemedBanks.reduce((s, b) => s + b.accumulatedInterest, 0);

  const cat: Record<string, number> = {
    DCDS: cashByBucket.DCDS + corporateActionReceivableByBucket.DCDS,
    ETF: cashByBucket.ETF + corporateActionReceivableByBucket.ETF,
    STOCK: 0,
    CRYPTO: cashByBucket.CRYPTO + corporateActionReceivableByBucket.CRYPTO,
    BANK: bankValue,
  };
  for (const h of holdings) {
    if (h.assetType === "DCDS") cat.DCDS += h.marketValue;
    else if (h.assetType === "ETF") cat.ETF += h.marketValue;
    else if (h.assetType === "STOCK") cat.STOCK += h.marketValue;
    else if (h.assetType === "CRYPTO") cat.CRYPTO += h.marketValue;
  }
  const usdtHistory = ledger.usdtBalanceHistory;
  const pastUsdt = usdtHistory.filter(
    (snapshot) => snapshot.effectiveDate <= asOf,
  );
  const historicalUsdt = pastUsdt[pastUsdt.length - 1];
  const usdtBalance =
    usdtHistory.length > 0 ? (historicalUsdt?.amount ?? 0) : ledger.usdtBalance;
  const usdtNav = usdtBalance * ledger.usdVnd;
  cat.CRYPTO += usdtNav;
  const vpsCash = cashByBucket.VPS + corporateActionReceivableByBucket.VPS;
  const ssiCash = cashByBucket.SSI + corporateActionReceivableByBucket.SSI;
  const nav =
    cat.DCDS +
    cat.ETF +
    cat.CRYPTO +
    cat.BANK +
    holdings
      .filter((h) => h.assetType === "STOCK" && h.accountId === "vps")
      .reduce((sum, h) => sum + h.marketValue, 0) +
    holdings
      .filter((h) => h.assetType === "STOCK" && h.accountId === "ssi")
      .reduce((sum, h) => sum + h.marketValue, 0) +
    vpsCash +
    ssiCash;
  cat.STOCK += vpsCash + ssiCash;
  const allocation: PortfolioState["allocation"] = {};
  for (const key of ["DCDS", "ETF", "STOCK", "CRYPTO", "BANK"]) {
    allocation[key] = {
      value: cat[key],
      pct: nav > 0 ? (cat[key] / nav) * 100 : 0,
    };
  }

  const realizedTradePnl = holdings.reduce((s, h) => s + h.realizedTradePnl, 0);
  const unrealizedPnl = holdings.reduce((s, h) => s + h.unrealizedPnl, 0);
  const cashDividend = holdings.reduce((s, h) => s + h.cashDividend, 0);
  const stockDividendQty = holdings.reduce((s, h) => s + h.stockDividendQty, 0);
  const tplusProfit = holdings.reduce((s, h) => s + h.tplusProfitCompleted, 0);
  const navByBucket = emptyBuckets();
  navByBucket.DCDS = cat.DCDS;
  navByBucket.ETF = cat.ETF;
  navByBucket.CRYPTO = cat.CRYPTO;
  navByBucket.BANK = cat.BANK;
  navByBucket.VPS = holdings
    .filter((h) => h.accountId === "vps")
    .reduce((s, h) => s + h.marketValue, vpsCash);
  navByBucket.SSI = holdings
    .filter((h) => h.accountId === "ssi")
    .reduce((s, h) => s + h.marketValue, ssiCash);
  const tplusByBucket = {
    VPS: holdings
      .filter((h) => h.accountId === "vps")
      .reduce((s, h) => s + h.tplusProfitCompleted, 0),
    SSI: holdings
      .filter((h) => h.accountId === "ssi")
      .reduce((s, h) => s + h.tplusProfitCompleted, 0),
    CRYPTO: holdings
      .filter((h) => h.assetType === "CRYPTO")
      .reduce((s, h) => s + h.tplusProfitCompleted, 0),
  };
  const totalPnl = nav - originalCapital;
  const totalReturnPct =
    originalCapital > 0 ? (totalPnl / originalCapital) * 100 : 0;

  holdings.sort((a, b) => {
    const order = ["DCDS", "ETF", "STOCK", "CRYPTO"];
    const d = order.indexOf(a.assetType) - order.indexOf(b.assetType);
    if (d !== 0) return d;
    return (
      a.symbol.localeCompare(b.symbol) ||
      a.accountName.localeCompare(b.accountName)
    );
  });

  tplusCards.sort((a, b) => a.symbol.localeCompare(b.symbol));
  tplusHistory.sort((a, b) => b.sellDate.localeCompare(a.sellDate));

  return {
    asOf,
    originalCapital,
    originalByBucket,
    originalByBucketUsd,
    cashByBucket,
    corporateActionReceivableByBucket,
    nav,
    navByBucket,
    tplusByBucket,
    totalPnl,
    totalReturnPct,
    realizedTradePnl,
    unrealizedPnl,
    cashDividend,
    stockDividendQty,
    tplusProfit,
    bankInterest,
    bankValue,
    usdVnd: ledger.usdVnd,
    holdings,
    banks: activeBanks,
    redeemedBanks,
    tplusCards,
    tplusHistory,
    allocation,
  };
}

export function dcdsQty(amount: number, navPrice: number): number {
  if (navPrice <= 0) return 0;
  return roundTo4(amount / navPrice);
}
