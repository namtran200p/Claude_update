// Bộ sinh sổ giao dịch giả lập cho replay-golden.test.mjs. Cùng seed -> cùng dữ liệu.
export const AS_OF_DATES = ["2025-07-15", "2026-03-31", "2027-12-31"];

/** @param {number} seed */
export function makeLedger(seed) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  const maybe = (p, v, other = null) => (rnd() < p ? v : other);
  // Ít ngày khác nhau để hay trùng ngày (kiểm tra thứ tự xử lý).
  const DAYS = ["2025-01-10", "2025-03-04", "2025-06-30", "2025-09-15",
    "2026-01-05", "2026-02-20", "2026-05-11", "2026-10-01"];
  const day = () => pick(DAYS);
  const stamp = () => `${day()}T0${int(0, 9)}:00:00Z`;
  const deleted = () => maybe(0.06, "2026-01-01T00:00:00Z");

  const accounts = [
    { id: "vps", name: "VPS", kind: "STOCK_VPS", currency: "VND" },
    { id: "ssi", name: "SSI", kind: "STOCK_SSI", currency: "VND" },
    { id: "crypto", name: "Binance", kind: "CRYPTO", currency: "USD" },
    { id: "etf", name: "ETF", kind: "ETF", currency: "VND" },
    { id: "dcds", name: "DCDS", kind: "DCDS", currency: "VND" },
    { id: "bank", name: "Bank", kind: "BANK", currency: "VND" },
  ];
  const defs = [
    ["vps", "ABC", "STOCK"], ["vps", "XYZ", "STOCK"], ["ssi", "ABC", "STOCK"],
    ["crypto", "BTC", "CRYPTO"], ["etf", "E1", "ETF"], ["dcds", "DCDS", "DCDS"],
    ["ghost", "ABC", "STOCK"],
  ];
  const assets = defs
    .filter(() => rnd() < 0.85)
    .map(([accountId, symbol, assetType]) => ({
      id: `${accountId}:${symbol}`, accountId, symbol, name: maybe(0.8, symbol, ""),
      assetType, currency: assetType === "CRYPTO" ? "USD" : "VND",
      currentPrice: maybe(0.75, int(5, 40) * 1000, maybe(0.5, 0)), priceUpdatedAt: null,
    }));

  const corporateActions = Array.from({ length: int(0, 5) }, (_, i) => {
    const actionType = pick(["CASH_DIVIDEND", "STOCK_DIVIDEND", "RIGHTS_ISSUE"]);
    return {
      id: `ca${i}`, symbol: pick(["ABC", "XYZ"]), exDate: day(), recordDate: null,
      paymentDate: maybe(0.7, day()), actionType,
      distributionPct: pick([0, 5, 10, 15, 50, 100]),
      referencePrice: maybe(0.8, int(10, 40) * 1000),
      subscriptionPrice: maybe(0.85, int(1, 15) * 1000),
      vpsSubscribedQty: maybe(0.6, int(1, 200), 0), ssiSubscribedQty: maybe(0.6, int(1, 200), 0),
      notes: null, source: "MANUAL", sourceKey: null, deletedAt: deleted(), createdAt: stamp(),
    };
  });

  const transactions = [];
  const matches = [];
  const count = int(0, 45);
  for (let i = 0; i < count && assets.length; i += 1) {
    const asset = pick(assets);
    const txType = pick(["BUY", "BUY", "BUY", "BUY", "SELL", "SELL", "SELL",
      "CASH_DIVIDEND", "STOCK_DIVIDEND"]);
    const isCrypto = asset.assetType === "CRYPTO";
    const quantity = maybe(0.95, isCrypto ? int(1, 4000) / 1000 : int(1, 300));
    const price = maybe(0.95, int(5, 40) * 1000);
    const tx = {
      id: `t${i}`, accountId: maybe(0.95, asset.accountId, "nowhere"),
      assetId: maybe(0.96, asset.id, maybe(0.5, "missing")), txType, txDate: day(),
      quantity, price,
      amount: maybe(0.5, (quantity ?? 1) * (price ?? 1000), 0),
      fee: maybe(0.6, int(0, 3000), 0), tax: maybe(0.4, int(0, 2000), 0),
      tradeTplus: rnd() < 0.55, fxRate: maybe(0.6, int(23, 27) * 1000),
      dividendPerShare: maybe(0.3, int(0, 2000)), stockDivQty: maybe(0.3, int(0, 30)),
      corporateActionId: corporateActions.length ? maybe(0.3, pick(corporateActions).id) : null,
      notes: null, deletedAt: deleted(), createdAt: stamp(),
    };
    if (txType === "SELL") {
      const buys = transactions.filter((t) => t.txType === "BUY" && t.assetId === asset.id);
      for (let m = int(0, 3); m > 0 && buys.length; m -= 1) {
        const buy = pick(buys);
        matches.push({ id: `m${matches.length}`, sellTxId: tx.id, buyTxId: buy.id,
          quantity: maybe(0.6, buy.quantity ?? 1, int(0, 100)) });
      }
    }
    transactions.push(tx);
  }

  const buckets = ["DCDS", "ETF", "VPS", "SSI", "CRYPTO", "BANK", "OTHER"];
  const capital = Array.from({ length: int(0, 14) }, (_, i) => ({
    id: `c${i}`, kind: pick(["DEPOSIT", "DEPOSIT", "WITHDRAW"]),
    amount: int(1, 500) * 100_000, fxRate: maybe(0.5, int(23, 27) * 1000),
    movementDate: day(), bucket: pick(buckets.slice(0, rnd() < 0.05 ? 7 : 6)),
    notes: null, deletedAt: deleted(), createdAt: stamp(), sourceType: null, sourceId: null,
  })).filter((c) => c.bucket !== "OTHER");

  const banks = Array.from({ length: int(0, 3) }, (_, i) => {
    const status = pick(["ACTIVE", "ACTIVE", "REDEEMED"]);
    return {
      id: `b${i}`, bankName: pick(["ACB", "VCB", "TCB"]), principal: int(1, 500) * 1_000_000,
      startDate: day(), termMonths: pick([1, 3, 6, 12]), interestRate: int(30, 80) / 10,
      autoRollover: rnd() < 0.5, status,
      redeemedAt: status === "REDEEMED" ? day() : null,
      redeemedPrincipal: maybe(0.5, int(1, 500) * 1_000_000),
      redeemedInterest: maybe(0.5, int(0, 500) * 10_000),
      notes: null, deletedAt: deleted(), createdAt: stamp(),
    };
  });

  return {
    accounts, assets,
    usdtBalance: maybe(0.5, int(0, 5000), 0),
    usdtBalanceHistory: rnd() < 0.4
      ? [{ effectiveDate: "2025-06-30", amount: int(0, 900) },
         { effectiveDate: "2026-05-11", amount: int(0, 900) }]
      : [],
    capital, transactions, corporateActions, matches, banks,
    bankRates: banks.filter(() => rnd() < 0.4).map((b, i) => (
      { id: `r${i}`, depositId: b.id, periodNumber: int(1, 3), interestRate: int(30, 80) / 10 })),
    fees: ["STOCK_VPS", "STOCK_SSI", "CRYPTO", "DCDS", "ETF"].filter(() => rnd() < 0.8)
      .map((profile) => ({ profile, buyFeePct: 0.15, sellFeePct: pick([0, 0.15, 0.4, 60]),
        sellTaxPct: pick([0, 0.1, 50]) })),
    usdVnd: int(23, 27) * 1000,
  };
}
