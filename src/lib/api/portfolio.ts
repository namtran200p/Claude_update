import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type SqlQuery } from "@/lib/db";
import { replayOriginalByBucket, replayPortfolio } from "@/engine/replay";
import { formatVnd } from "@/engine/money";
import { replayBank } from "@/engine/bank";
import { todayVnYmd, todayYmd } from "@/engine/dates";
import { loadLedgerSnapshot } from "@/lib/api/load-snapshot";
import type { LedgerSnapshot, PortfolioState } from "@/engine/types";
import { validateEditedSellQuantity } from "@/lib/tx-validation.js";

export type PortfolioPayload = {
  ledger: LedgerSnapshot;
  state: PortfolioState;
};

function notFutureDate(label: string) {
  return z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((date) => date <= todayVnYmd(), {
      message: `${label} không được ở tương lai.`,
    });
}

async function getTransactionMatchGroup(
  sql: SqlQuery,
  transactionId: string,
): Promise<string[]> {
  const matches = await sql<{ buy_tx_id: string; sell_tx_id: string }>`
    select buy_tx_id, sell_tx_id from tplus_matches
  `;
  const linkedById = new Map<string, Set<string>>();
  for (const match of matches) {
    linkedById.set(
      match.buy_tx_id,
      (linkedById.get(match.buy_tx_id) ?? new Set()).add(match.sell_tx_id),
    );
    linkedById.set(
      match.sell_tx_id,
      (linkedById.get(match.sell_tx_id) ?? new Set()).add(match.buy_tx_id),
    );
  }

  const group = new Set([transactionId]);
  const pending = [transactionId];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const linkedId of linkedById.get(current) ?? []) {
      if (group.has(linkedId)) continue;
      group.add(linkedId);
      pending.push(linkedId);
    }
  }
  return [...group];
}

export const fetchPortfolio = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<PortfolioPayload> => {
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const updateCryptoUsdtBalance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ pin: z.string(), amount: z.number().finite().nonnegative() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    await sql.transaction(async (tx) => {
      await tx`
        insert into app_meta (key, value, updated_at)
        values ('crypto_usdt_balance', ${String(data.amount)}, now())
        on conflict (key) do update set value = excluded.value, updated_at = now()
      `;
      await tx`
        insert into crypto_usdt_balance_history (effective_date, amount, updated_at)
        values (${todayYmd()}, ${data.amount}, now())
        on conflict (effective_date) do update
        set amount = excluded.amount, updated_at = now()
      `;
    });
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

const capitalSchema = z.object({
  kind: z.enum(["DEPOSIT", "WITHDRAW"]),
  amount: z.number().positive(),
  fxRate: z.number().positive().nullable().optional(),
  movementDate: notFutureDate("Ngày vốn"),
  notes: z.string().optional(),
  bucket: z.enum(["DCDS", "ETF", "VPS", "SSI", "CRYPTO", "BANK"]),
});

export const saveCapital = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(capitalSchema)
  .handler(async ({ data }) => {
    if (data.bucket === "CRYPTO" && !(data.fxRate && data.fxRate > 0)) {
      throw new Error("Vui lòng nhập tỷ giá VND/USD cho vốn Crypto.");
    }
    const sql = await getSql();
    const id = crypto.randomUUID();
    let notes = data.notes?.trim() ? data.notes.trim() : null;
    if (data.kind === "WITHDRAW") {
      const current = await loadLedgerSnapshot();
      const originalBefore =
        replayOriginalByBucket(current.capital)[data.bucket] ?? 0;
      const excess = data.amount - originalBefore;
      if (excess > 0) {
        const core = `đã chốt lãi ${formatVnd(excess)}`;
        notes = notes ? `${core} · ${notes}` : core;
      }
    }
    await sql`
      insert into capital_movements (id, kind, amount, fx_rate, movement_date, notes, bucket)
      values (${id}, ${data.kind}, ${data.amount}, ${data.bucket === "CRYPTO" ? data.fxRate : null}, ${data.movementDate}, ${notes}, ${data.bucket})
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const deleteCapital = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.string(), pin: z.string() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    const linkedRedemption = await sql`
      select id from capital_movements
      where id = ${data.id} and source_type = 'BANK_REDEMPTION' and deleted_at is null
    `;
    if (linkedRedemption.length > 0) {
      throw new Error("Hãy xóa hoặc sửa lệnh tất toán từ lịch sử sổ tiết kiệm.");
    }
    await sql`update capital_movements set deleted_at = now() where id = ${data.id}`;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

const updateCapitalSchema = z.object({
  id: z.string(),
  pin: z.string(),
  amount: z.number().positive(),
  fxRate: z.number().positive().nullable().optional(),
  movementDate: notFutureDate("Ngày vốn"),
  notes: z.string().optional(),
  bucket: z.enum(["DCDS", "ETF", "VPS", "SSI", "CRYPTO", "BANK"]),
});

/** Sửa số tiền / ngày / ghi chú / danh mục. Không đổi Nạp ↔ Rút. */
export const updateCapital = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(updateCapitalSchema)
  .handler(async ({ data }) => {
    if (data.bucket === "CRYPTO" && !(data.fxRate && data.fxRate > 0)) {
      throw new Error("Vui lòng nhập tỷ giá VND/USD cho vốn Crypto.");
    }
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    const linkedRedemption = await sql`
      select id from capital_movements
      where id = ${data.id} and source_type = 'BANK_REDEMPTION' and deleted_at is null
    `;
    if (linkedRedemption.length > 0) {
      throw new Error("Hãy sửa lệnh tất toán từ lịch sử sổ tiết kiệm.");
    }
    const notes = data.notes?.trim() ? data.notes.trim() : null;
    await sql`
      update capital_movements set
        amount = ${data.amount},
        fx_rate = ${data.bucket === "CRYPTO" ? data.fxRate : null},
        movement_date = ${data.movementDate},
        notes = ${notes},
        bucket = ${data.bucket}
      where id = ${data.id} and deleted_at is null
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

const assetSchema = z.object({
  accountId: z.string(),
  symbol: z.string().min(1),
  name: z.string().optional(),
  assetType: z.enum(["STOCK", "ETF", "DCDS", "CRYPTO"]),
  currency: z.string(),
  currentPrice: z.number().optional(),
});

export const upsertAsset = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(assetSchema)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const symbol = data.symbol.trim().toUpperCase();
    const id = `${data.accountId}:${symbol}`;
    await sql`
      insert into assets (id, account_id, symbol, name, asset_type, currency, current_price, price_updated_at)
      values (
        ${id}, ${data.accountId}, ${symbol}, ${data.name?.trim() || symbol},
        ${data.assetType}, ${data.currency}, ${data.currentPrice ?? null},
        ${data.currentPrice != null ? new Date().toISOString() : null}
      )
      on conflict (id) do update set
        name = excluded.name,
        current_price = coalesce(excluded.current_price, assets.current_price),
        price_updated_at = coalesce(excluded.price_updated_at, assets.price_updated_at)
    `;
    return { id, symbol };
  });

const txSchema = z.object({
  id: z.string().optional(),
  pin: z.string().optional(),
  accountId: z.string(),
  symbol: z.string().min(1),
  name: z.string().optional(),
  assetType: z.enum(["STOCK", "ETF", "DCDS", "CRYPTO"]),
  currency: z.string(),
  txType: z.enum(["BUY", "SELL", "CASH_DIVIDEND", "STOCK_DIVIDEND"]),
  txDate: notFutureDate("Ngày giao dịch"),
  quantity: z.number().nullable(),
  price: z.number().nullable(),
  amount: z.number(),
  fee: z.number(),
  tax: z.number(),
  tradeTplus: z.boolean(),
  fxRate: z.number().nullable(),
  dividendPerShare: z.number().nullable(),
  stockDivQty: z.number().nullable(),
  corporateActionId: z.string().nullable().optional(),
  notes: z.string().optional(),
  currentPrice: z.number().optional(),
  matches: z
    .array(z.object({ buyTxId: z.string(), quantity: z.number().positive() }))
    .optional(),
  createOriginalDeposit: z.boolean().optional(),
});

export const saveTransaction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(txSchema)
  .handler(async ({ data }) => {
    const sql = await getSql();
    if (data.assetType === "CRYPTO" && data.symbol.trim().toUpperCase() === "USDT") {
      throw new Error("USDT chỉ dùng để nhập số dư, không hỗ trợ giao dịch.");
    }
    if (
      data.createOriginalDeposit &&
      (data.txType !== "BUY" ||
        (data.assetType !== "DCDS" && data.assetType !== "ETF"))
    ) {
      throw new Error("Nạp vốn gốc chỉ áp dụng cho lệnh Buy DCDS hoặc ETF.");
    }
    if (data.corporateActionId) {
      if (data.txType !== "CASH_DIVIDEND") {
        throw new Error("Chỉ có thể gắn sự kiện GDKHQ với giao dịch cổ tức tiền mặt.");
      }
      const linkedAction = await sql`
        select symbol, ex_date, action_type
        from corporate_actions
        where id = ${data.corporateActionId} and deleted_at is null
        limit 1
      `;
      const action = linkedAction[0] as
        | { symbol: string; ex_date: string; action_type: string }
        | undefined;
      if (
        !action ||
        action.action_type !== "CASH_DIVIDEND" ||
        String(action.symbol).toUpperCase() !== data.symbol.trim().toUpperCase() ||
        String(action.ex_date).slice(0, 10) > data.txDate
      ) {
        throw new Error("Sự kiện GDKHQ đã chọn không khớp mã hoặc ngày nhận cổ tức.");
      }
    }
    if (data.id)
      await (
        await import("@/lib/auth/edit-pin.server")
      ).requireEditPin(sql, data.pin ?? "");
    const symbol = data.symbol.trim().toUpperCase();
    const assetId = `${data.accountId}:${symbol}`;
    const id = data.id ?? crypto.randomUUID();
    await sql.transaction(async (tx) => {
      const existingTransaction = data.id
        ? await tx<{
            tx_type: string;
            quantity: number | string | null;
            account_id: string;
            asset_id: string | null;
          }>`
            select tx_type, quantity, account_id, asset_id
            from transactions
            where id = ${data.id} and deleted_at is null
            for update
          `
        : [];
      if (data.id && existingTransaction.length === 0) {
        throw new Error("Không tìm thấy giao dịch cần sửa.");
      }
      const originalTransaction = existingTransaction[0];
      if (
        (data.txType === "CASH_DIVIDEND" ||
          data.txType === "STOCK_DIVIDEND") &&
        (!originalTransaction ||
          originalTransaction.tx_type !== data.txType)
      ) {
        throw new Error(
          "Cổ tức được ghi nhận từ sự kiện GDKHQ; không tạo giao dịch cổ tức riêng.",
        );
      }
      const editingSell = originalTransaction?.tx_type === "SELL";
      if (originalTransaction) {
        const quantityCheck = validateEditedSellQuantity({
          originalTxType: originalTransaction.tx_type,
          txType: data.txType,
          originalQty:
            originalTransaction.quantity == null
              ? null
              : Number(originalTransaction.quantity),
          quantity: data.quantity,
        });
        if (!quantityCheck.ok) throw new Error(quantityCheck.message);
      }
      const preserveMatches =
        editingSell &&
        data.txType === "SELL" &&
        data.accountId === originalTransaction?.account_id &&
        assetId === originalTransaction?.asset_id;
      await tx`
        insert into assets (id, account_id, symbol, name, asset_type, currency, current_price, price_updated_at)
        values (
          ${assetId}, ${data.accountId}, ${symbol}, ${data.name?.trim() || symbol},
          ${data.assetType}, ${data.currency}, ${data.currentPrice ?? data.price},
          ${new Date().toISOString()}
        )
        on conflict (id) do update set
          name = case when excluded.name <> excluded.symbol then excluded.name else assets.name end
      `;
      if (data.id) {
        if (!preserveMatches) {
          await tx`delete from tplus_matches where sell_tx_id = ${id}`;
        }
        await tx`
          update transactions set
            account_id = ${data.accountId},
            asset_id = ${assetId},
            tx_type = ${data.txType},
            tx_date = ${data.txDate},
            quantity = ${data.quantity},
            price = ${data.price},
            amount = ${data.amount},
            fee = ${data.fee},
            tax = ${data.tax},
            trade_tplus = ${data.tradeTplus},
            fx_rate = ${data.fxRate},
            dividend_per_share = ${data.dividendPerShare},
            stock_div_qty = ${data.stockDivQty},
            corporate_action_id = ${data.corporateActionId ?? null},
            notes = ${data.notes ?? null}
          where id = ${id}
        `;
      } else {
        await tx`
          insert into transactions (
            id, account_id, asset_id, tx_type, tx_date, quantity, price, amount,
            fee, tax, trade_tplus, fx_rate, dividend_per_share, stock_div_qty,
            corporate_action_id, notes
          ) values (
            ${id}, ${data.accountId}, ${assetId}, ${data.txType}, ${data.txDate},
            ${data.quantity}, ${data.price}, ${data.amount}, ${data.fee}, ${data.tax},
            ${data.tradeTplus}, ${data.fxRate}, ${data.dividendPerShare}, ${data.stockDivQty},
            ${data.corporateActionId ?? null},
            ${data.notes ?? null}
          )
        `;
      }
      if (!preserveMatches) {
        for (const m of data.matches ?? []) {
          await tx`
            insert into tplus_matches (id, sell_tx_id, buy_tx_id, quantity)
            values (${crypto.randomUUID()}, ${id}, ${m.buyTxId}, ${m.quantity})
          `;
        }
      }
      if (data.createOriginalDeposit) {
        await tx`
          insert into capital_movements (id, kind, amount, movement_date, notes, bucket)
          values (${crypto.randomUUID()}, 'DEPOSIT', ${data.amount}, ${data.txDate}, ${null}, ${data.assetType})
        `;
      }
    });
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const deleteTransaction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.string(),
      pin: z.string(),
      cascade: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);

    await sql.transaction(async (tx) => {
      const matchGroup = data.cascade
        ? await getTransactionMatchGroup(tx, data.id)
        : [data.id];
      await tx.query(
        "delete from tplus_matches where sell_tx_id = any($1::text[]) or buy_tx_id = any($1::text[])",
        [matchGroup],
      );
      await tx.query(
        "update transactions set deleted_at = now() where id = any($1::text[]) and deleted_at is null",
        [matchGroup],
      );
    });

    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const checkTxLinks = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    const matchGroup = await getTransactionMatchGroup(sql, data.id);
    const linkedIds = matchGroup.filter((id) => id !== data.id);
    if (linkedIds.length === 0)
      return { linkedCount: 0, linkedTransactions: [] };

    const linkedTransactions = await sql.query<{
      id: string;
      tx_type: string;
      tx_date: string;
      quantity: number | string | null;
      symbol: string | null;
    }>(
      `
      select t.id, t.tx_type, t.tx_date::text as tx_date, t.quantity, a.symbol
      from transactions t
      left join assets a on a.id = t.asset_id
      where t.id = any($1::text[]) and t.deleted_at is null
      order by t.tx_date, t.created_at
    `,
      [linkedIds],
    );
    return {
      linkedCount: linkedTransactions.length,
      linkedTransactions: linkedTransactions.map((transaction) => ({
        id: transaction.id,
        txType: transaction.tx_type,
        txDate: transaction.tx_date,
        quantity:
          transaction.quantity == null ? null : Number(transaction.quantity),
        symbol: transaction.symbol,
      })),
    };
  });

const bankSchema = z.object({
  id: z.string().optional(),
  pin: z.string().optional(),
  bankName: z.string().min(1),
  principal: z.number().positive(),
  startDate: notFutureDate("Ngày gửi"),
  termMonths: z.number().int().positive(),
  interestRate: z.number().nonnegative(),
  autoRollover: z.boolean(),
  notes: z.string().optional(),
  createOriginalDeposit: z.boolean().optional(),
});

export const saveBank = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bankSchema)
  .handler(async ({ data }) => {
    const sql = await getSql();
    if (data.id)
      await (
        await import("@/lib/auth/edit-pin.server")
      ).requireEditPin(sql, data.pin ?? "");
    const id = data.id ?? crypto.randomUUID();
    await sql.transaction(async (tx) => {
      if (data.id) {
        await tx`
          update bank_deposits set
            bank_name = ${data.bankName},
            principal = ${data.principal},
            start_date = ${data.startDate},
            term_months = ${data.termMonths},
            interest_rate = ${data.interestRate},
            auto_rollover = ${data.autoRollover},
            notes = ${data.notes ?? null}
          where id = ${id} and status = 'ACTIVE'
        `;
      } else {
        await tx`
          insert into bank_deposits (
            id, bank_name, principal, start_date, term_months, interest_rate, auto_rollover, notes
          ) values (
            ${id}, ${data.bankName}, ${data.principal}, ${data.startDate}, ${data.termMonths},
            ${data.interestRate}, ${data.autoRollover}, ${data.notes ?? null}
          )
        `;
      }
      if (data.createOriginalDeposit) {
        await tx`
          insert into capital_movements (id, kind, amount, movement_date, notes, bucket)
          values (${crypto.randomUUID()}, 'DEPOSIT', ${data.principal}, ${data.startDate}, ${null}, 'BANK')
        `;
      }
    });
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const confirmBankRate = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      depositId: z.string(),
      periodNumber: z.number().int(),
      interestRate: z.number(),
      pin: z.string(),
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    await sql`
      insert into bank_rate_updates (id, deposit_id, period_number, interest_rate)
      values (${crypto.randomUUID()}, ${data.depositId}, ${data.periodNumber}, ${data.interestRate})
      on conflict (deposit_id, period_number) do update set interest_rate = excluded.interest_rate, confirmed_at = now()
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

/** Xác nhận lãi suất từ nhắc việc: đã đăng nhập nhưng không yêu cầu PIN. */
export const confirmBankRateFromNotification = createServerFn({
  method: "POST",
})
  .middleware([authMiddleware])
  .validator(
    z.object({
      depositId: z.string(),
      periodNumber: z.number().int(),
      interestRate: z.number(),
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    await sql`
      insert into bank_rate_updates (id, deposit_id, period_number, interest_rate)
      values (${crypto.randomUUID()}, ${data.depositId}, ${data.periodNumber}, ${data.interestRate})
      on conflict (deposit_id, period_number) do update set interest_rate = excluded.interest_rate, confirmed_at = now()
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const redeemBank = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.string(), pin: z.string() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    const ledger = await loadLedgerSnapshot();
    const dep = ledger.banks.find((b) => b.id === data.id);
    if (!dep) throw new Error("Không tìm thấy sổ");
    const view = replayBank(
      dep,
      ledger.bankRates.filter((r) => r.depositId === dep.id),
      todayYmd(),
    );
    await sql.transaction(async (tx) => {
      const redeemed = await tx<{ id: string }>`
        update bank_deposits set
          status = 'REDEEMED',
          redeemed_at = ${todayYmd()},
          redeemed_principal = ${view.currentPrincipal},
          redeemed_interest = ${view.accumulatedInterest}
        where id = ${data.id} and status = 'ACTIVE' and deleted_at is null
        returning id
      `;
      if (redeemed.length === 0) {
        throw new Error("Sổ đã được tất toán hoặc không còn hoạt động.");
      }
      await tx`
        insert into capital_movements (
          id, kind, amount, movement_date, notes, bucket, source_type, source_id
        ) values (
          ${crypto.randomUUID()}, 'WITHDRAW', ${dep.principal}, ${todayYmd()},
          ${`Tất toán sổ ${dep.bankName}`}, 'BANK', 'BANK_REDEMPTION', ${dep.id}
        )
      `;
    });
    const next = await loadLedgerSnapshot();
    return { ledger: next, state: replayPortfolio(next) };
  });

const bankRedemptionSchema = z.object({
  id: z.string(),
  pin: z.string(),
  redeemedAt: notFutureDate("Ngày tất toán"),
  originalPrincipal: z.number().positive(),
  redeemedPrincipal: z.number().nonnegative(),
  redeemedInterest: z.number().nonnegative(),
});

export const updateBankRedemption = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bankRedemptionSchema)
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    await sql.transaction(async (tx) => {
      const deposits = await tx<{
        bank_name: string;
        principal: number | string;
        start_date: string;
        redeemed_at: string | null;
        status: string;
      }>`
        select bank_name, principal, start_date, redeemed_at, status
        from bank_deposits
        where id = ${data.id} and deleted_at is null
        for update
      `;
      const deposit = deposits[0];
      if (!deposit || deposit.status !== "REDEEMED" || !deposit.redeemed_at) {
        throw new Error("Không tìm thấy lệnh tất toán cần sửa.");
      }
      if (data.redeemedAt < String(deposit.start_date).slice(0, 10)) {
        throw new Error("Ngày tất toán không thể trước ngày mở sổ.");
      }

      const linked = await tx<{ id: string }>`
        select id from capital_movements
        where source_type = 'BANK_REDEMPTION' and source_id = ${data.id}
          and kind = 'WITHDRAW' and bucket = 'BANK' and deleted_at is null
        for update
      `;
      let capitalId = linked[0]?.id;
      if (linked.length > 1) {
        throw new Error("Có nhiều lệnh Original liên kết với sổ này; không thể sửa tự động.");
      }

      if (!capitalId) {
        const legacy = await tx<{ id: string }>`
          select id from capital_movements
          where source_type is null and kind = 'WITHDRAW' and bucket = 'BANK'
            and amount = ${deposit.principal}
            and movement_date = ${String(deposit.redeemed_at).slice(0, 10)}
            and notes = ${`Tất toán sổ ${deposit.bank_name}`}
            and deleted_at is null
          for update
        `;
        if (legacy.length > 1) {
          throw new Error("Không xác định được lệnh Original của sổ này do có nhiều dòng trùng khớp.");
        }
        capitalId = legacy[0]?.id;
      }

      await tx`
        update bank_deposits set
          redeemed_at = ${data.redeemedAt},
          redeemed_principal = ${data.redeemedPrincipal},
          redeemed_interest = ${data.redeemedInterest}
        where id = ${data.id} and status = 'REDEEMED' and deleted_at is null
      `;

      if (capitalId) {
        await tx`
          update capital_movements set
            amount = ${data.originalPrincipal},
            movement_date = ${data.redeemedAt},
            bucket = 'BANK',
            source_type = 'BANK_REDEMPTION',
            source_id = ${data.id}
          where id = ${capitalId} and deleted_at is null
        `;
      } else {
        await tx`
          insert into capital_movements (
            id, kind, amount, movement_date, notes, bucket, source_type, source_id
          ) values (
            ${crypto.randomUUID()}, 'WITHDRAW', ${data.originalPrincipal}, ${data.redeemedAt},
            ${`Tất toán sổ ${deposit.bank_name}`}, 'BANK', 'BANK_REDEMPTION', ${data.id}
          )
        `;
      }
    });
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const deleteBank = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.string(), pin: z.string() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await (
      await import("@/lib/auth/edit-pin.server")
    ).requireEditPin(sql, data.pin);
    await sql`update bank_deposits set deleted_at = now() where id = ${data.id}`;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const saveFees = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      profile: z.enum(["STOCK_VPS", "STOCK_SSI", "CRYPTO", "DCDS", "ETF"]),
      buyFeePct: z.number(),
      sellFeePct: z.number(),
      sellTaxPct: z.number(),
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    await sql`
      update fee_settings set
        buy_fee_pct = ${data.buyFeePct},
        sell_fee_pct = ${data.sellFeePct},
        sell_tax_pct = ${data.sellTaxPct},
        updated_at = now()
      where profile = ${data.profile}
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const setAssetPrice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ assetId: z.string(), price: z.number().nonnegative() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await sql`
      update assets set current_price = ${data.price}, price_updated_at = now()
      where id = ${data.assetId}
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });

export const setUsdVnd = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ rate: z.number().positive() }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    await sql`
      insert into app_meta (key, value, updated_at) values ('usd_vnd', ${String(data.rate)}, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()
    `;
    const ledger = await loadLedgerSnapshot();
    return { ledger, state: replayPortfolio(ledger) };
  });
