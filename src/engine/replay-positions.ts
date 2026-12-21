import { num } from "./money";
import type {
  Asset,
  CapitalBucket,
  FeeSetting,
  HoldingView,
  LedgerSnapshot,
  OpenTplusLot,
  TplusCycleRecord,
  Transaction,
} from "./types";

export const CASH_DIVIDEND_NET_FACTOR = 0.95;

export function netCashDividend(gross: number, declaredTax: number): number {
  const tax =
    declaredTax > 0 ? declaredTax : gross * (1 - CASH_DIVIDEND_NET_FACTOR);
  return Math.max(0, gross - tax);
}

export interface Pos {
  asset: Asset;
  accountId: string;
  accountName: string;
  accountKind: HoldingView["accountKind"];
  coreQty: number;
  coreCostTotal: number;
  coreCostVndTotal: number;
  coreOriginalCostVndTotal: number;
  tplusReduction: number;
  tplusReductionVnd: number;
  realizedTradePnl: number;
  cashDividend: number;
  stockDividendQty: number;
  totalInvested: number;
  coreCostLots: { buyTxId: string; quantity: number; adjustedCost: number }[];
  openLots: OpenTplusLot[];
  cycles: TplusCycleRecord[];
}

export function feeProfileFor(kind: string): FeeSetting["profile"] | null {
  if (kind === "STOCK_VPS") return "STOCK_VPS";
  if (kind === "STOCK_SSI") return "STOCK_SSI";
  if (kind === "CRYPTO") return "CRYPTO";
  if (kind === "DCDS") return "DCDS";
  if (kind === "ETF") return "ETF";
  return null;
}

export function sellRates(
  fees: FeeSetting[],
  kind: string,
): { feePct: number; taxPct: number } {
  const p = feeProfileFor(kind);
  const row = fees.find((f) => f.profile === p);
  return { feePct: row?.sellFeePct ?? 0, taxPct: row?.sellTaxPct ?? 0 };
}

export function adjustedAvg(p: Pos): number {
  if (p.coreQty <= 0) return 0;
  return Math.max(0, p.coreCostTotal - p.tplusReduction) / p.coreQty;
}

export function originalAvg(p: Pos): number {
  if (p.coreQty <= 0) return 0;
  return Math.max(0, p.coreCostTotal) / p.coreQty;
}

export function syncCoreLotCosts(p: Pos): void {
  const targetCost = Math.max(0, p.coreCostTotal - p.tplusReduction);
  const currentCost = p.coreCostLots.reduce(
    (sum, lot) => sum + lot.adjustedCost,
    0,
  );
  if (currentCost > 0) {
    const ratio = targetCost / currentCost;
    for (const lot of p.coreCostLots) lot.adjustedCost *= ratio;
  } else if (targetCost > 0) {
    const totalQty = p.coreCostLots.reduce((sum, lot) => sum + lot.quantity, 0);
    if (totalQty > 0) {
      for (const lot of p.coreCostLots) {
        lot.adjustedCost = (targetCost * lot.quantity) / totalQty;
      }
    }
  }
}

export function openQty(p: Pos): number {
  return p.openLots.reduce((s, l) => s + l.qtyRemaining, 0);
}

export function openCost(p: Pos): number {
  return p.openLots.reduce((s, l) => {
    const feeShare =
      l.qtyOriginal > 0 ? (l.buyFee * l.qtyRemaining) / l.qtyOriginal : 0;
    return s + l.qtyRemaining * l.buyPrice + feeShare;
  }, 0);
}

export function cryptoGross(
  buyPrice: number,
  buyFx: number,
  sellPrice: number,
  sellFx: number,
  qty: number,
): number {
  return sellPrice * sellFx * qty - buyPrice * buyFx * qty;
}

export function ensurePos(
  map: Map<string, Pos>,
  asset: Asset,
  accounts: LedgerSnapshot["accounts"],
): Pos {
  let p = map.get(asset.id);
  if (p) return p;
  const acc = accounts.find((a) => a.id === asset.accountId);
  p = {
    asset,
    accountId: asset.accountId,
    accountName: acc?.name ?? asset.accountId,
    accountKind: (acc?.kind ?? "STOCK_VPS") as Pos["accountKind"],
    coreQty: 0,
    coreCostTotal: 0,
    coreCostVndTotal: 0,
    coreOriginalCostVndTotal: 0,
    tplusReduction: 0,
    tplusReductionVnd: 0,
    realizedTradePnl: 0,
    cashDividend: 0,
    stockDividendQty: 0,
    totalInvested: 0,
    coreCostLots: [],
    openLots: [],
    cycles: [],
  };
  map.set(asset.id, p);
  return p;
}

export function sortTx(a: Transaction, b: Transaction): number {
  const d = a.txDate.localeCompare(b.txDate);
  if (d !== 0) return d;
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export function accountBucket(
  accountId: string,
  accounts: LedgerSnapshot["accounts"],
): CapitalBucket | null {
  const kind = accounts.find((account) => account.id === accountId)?.kind;
  if (kind === "STOCK_VPS") return "VPS";
  if (kind === "STOCK_SSI") return "SSI";
  if (kind === "CRYPTO") return "CRYPTO";
  if (kind === "ETF") return "ETF";
  if (kind === "DCDS") return "DCDS";
  return null;
}

export function applyCoreSell(p: Pos, qty: number, netProceedsVnd: number) {
  if (p.coreQty <= 0 || qty <= 0) return;
  const sellQty = Math.min(qty, p.coreQty);
  const frac = sellQty / p.coreQty;
  const costVnd = (p.coreCostVndTotal - p.tplusReductionVnd) * frac;
  p.realizedTradePnl += netProceedsVnd * (sellQty / qty) - costVnd;
  p.coreCostTotal -= p.coreCostTotal * frac;
  p.coreCostVndTotal -= p.coreCostVndTotal * frac;
  p.coreOriginalCostVndTotal -= p.coreOriginalCostVndTotal * frac;
  p.tplusReduction -= p.tplusReduction * frac;
  p.tplusReductionVnd -= p.tplusReductionVnd * frac;
  for (const lot of p.coreCostLots) {
    lot.quantity *= 1 - frac;
    lot.adjustedCost *= 1 - frac;
  }
  p.coreCostLots = p.coreCostLots.filter((lot) => lot.quantity > 1e-12);
  p.coreQty -= sellQty;
}
