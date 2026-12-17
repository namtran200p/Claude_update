import { CollapsibleCard } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "monthly_invest_allocator_tr_v4";
const ROUND_STEP = 100_000;

const CATEGORIES = [
  { id: "dcds", name: "DCDS", color: "#2563eb" },
  { id: "etf", name: "ETF", color: "#0891b2" },
  { id: "stock", name: "Stock", color: "#10b981" },
  { id: "crypto", name: "Crypto", color: "#7c3aed" },
  { id: "bank", name: "Bank", color: "#64748b" },
] as const;

type Mode = "empty" | "pct" | "locked";
type AllocationItem = {
  id: string;
  mode: Mode;
  pctInput: string;
  amtInput: string;
};

function emptyItems(): AllocationItem[] {
  return CATEGORIES.map((category) => ({
    id: category.id,
    mode: "empty",
    pctInput: "",
    amtInput: "",
  }));
}

function parseMillionsToVnd(value: string) {
  let cleaned = value
    .trim()
    .toLowerCase()
    .replace(/triệu|trieu|tr|đ|vnd|\s+/g, "")
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length > 2) {
    cleaned = `${parts[0]}.${parts.slice(1).join("")}`;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.round(parsed * 1_000_000)
    : 0;
}

function parsePercent(value: string) {
  if (!value.trim()) return null;
  let cleaned = value.replace(",", ".").replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length > 2) {
    cleaned = `${parts[0]}.${parts.slice(1).join("")}`;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatTr(value: number, withUnit = true) {
  if (!Number.isFinite(value) || value === 0) return withUnit ? "0tr" : "";
  const sign = value < 0 ? "-" : "";
  const number = Number((Math.abs(value) / 1_000_000).toFixed(3)).toString();
  return `${sign}${number}${withUnit ? "tr" : ""}`;
}

function formatPercent(value: number) {
  return `${(Math.round(value * 100) / 100).toLocaleString("vi-VN", {
    maximumFractionDigits: 2,
  })}%`;
}

function loadAllocation(): { totalRaw: string; items: AllocationItem[] } {
  if (typeof window === "undefined") {
    return { totalRaw: "", items: emptyItems() };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { totalRaw: "", items: emptyItems() };
    const saved = JSON.parse(raw) as {
      totalRaw?: unknown;
      items?: unknown;
    };
    const items = Array.isArray(saved.items) ? saved.items : [];
    return {
      totalRaw: typeof saved.totalRaw === "string" ? saved.totalRaw : "",
      items: CATEGORIES.map((category, index) => {
        const item = items[index] as Partial<AllocationItem> | undefined;
        const mode: Mode =
          item?.mode === "pct" || item?.mode === "locked" ? item.mode : "empty";
        return {
          id: category.id,
          mode,
          pctInput: typeof item?.pctInput === "string" ? item.pctInput : "",
          amtInput: typeof item?.amtInput === "string" ? item.amtInput : "",
        };
      }),
    };
  } catch (error) {
    console.warn("Không thể tải dữ liệu phân bổ", error);
    return { totalRaw: "", items: emptyItems() };
  }
}

export function AllocationCard() {
  const [loaded, setLoaded] = useState(false);
  const [totalRaw, setTotalRaw] = useState("");
  const [items, setItems] = useState<AllocationItem[]>(emptyItems);

  useEffect(() => {
    const saved = loadAllocation();
    setTotalRaw(saved.totalRaw);
    setItems(saved.items);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ totalRaw, items }),
      );
    } catch (error) {
      console.warn("Không thể lưu dữ liệu phân bổ", error);
    }
  }, [items, loaded, totalRaw]);

  const calculation = useMemo(() => {
    const totalVnd = parseMillionsToVnd(totalRaw);
    const lockedSum = items.reduce(
      (sum, item) =>
        item.mode === "locked" ? sum + parseMillionsToVnd(item.amtInput) : sum,
      0,
    );
    const remainingPool = totalVnd - lockedSum;
    const pctIndices = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.mode === "pct")
      .filter(({ item }) => {
        const percent = parsePercent(item.pctInput);
        return percent !== null && percent >= 0;
      })
      .map(({ index }) => index);
    const activePctIndices = pctIndices.filter(
      (index) => (parsePercent(items[index].pctInput) ?? 0) > 0,
    );
    const totalPercent = pctIndices.reduce(
      (sum, index) => sum + (parsePercent(items[index].pctInput) ?? 0),
      0,
    );
    const amounts = items.map((item) =>
      item.mode === "locked" ? parseMillionsToVnd(item.amtInput) : 0,
    );

    if (remainingPool > 0 && activePctIndices.length > 0) {
      let roundedSum = 0;
      activePctIndices.forEach((index) => {
        const percent = parsePercent(items[index].pctInput) ?? 0;
        const rawAmount = (remainingPool * percent) / 100;
        const rounded = Math.round(rawAmount / ROUND_STEP) * ROUND_STEP;
        amounts[index] = rounded;
        roundedSum += rounded;
      });
      if (Math.abs(totalPercent - 100) < 0.001) {
        const lastIndex = activePctIndices.at(-1);
        if (lastIndex !== undefined) {
          amounts[lastIndex] = Math.max(
            0,
            amounts[lastIndex] + remainingPool - roundedSum,
          );
        }
      }
    }

    const totalAllocated = amounts.reduce((sum, amount) => sum + amount, 0);
    const unallocated = totalVnd - totalAllocated;
    const denom = Math.max(totalVnd, totalAllocated);
    const shares = amounts.map((amount) =>
      denom > 0 ? (amount / denom) * 100 : 0,
    );
    return {
      totalVnd,
      lockedSum,
      remainingPool,
      totalPercent,
      amounts,
      totalAllocated,
      unallocated,
      shares,
      overBudget: totalVnd > 0 && lockedSum > totalVnd,
    };
  }, [items, totalRaw]);

  function updatePercent(index: number, value: string) {
    setItems((previous) =>
      previous.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        if (!value.trim()) {
          return item.mode === "pct"
            ? { ...item, pctInput: "", mode: "empty", amtInput: "" }
            : item;
        }
        return { ...item, pctInput: value, mode: "pct", amtInput: "" };
      }),
    );
  }

  function updateAmount(index: number, value: string) {
    setItems((previous) =>
      previous.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        if (!value.trim()) {
          return { ...item, mode: "empty", pctInput: "", amtInput: "" };
        }
        return { ...item, mode: "locked", pctInput: "0", amtInput: value };
      }),
    );
  }

  function splitEven() {
    setItems((previous) => {
      let usedPercent = 0;
      const emptyIndices: number[] = [];
      const unlockedIndices: number[] = [];
      previous.forEach((item, index) => {
        if (item.mode === "locked") return;
        unlockedIndices.push(index);
        const percent = parsePercent(item.pctInput);
        if (item.mode === "pct" && percent !== null && percent > 0) {
          usedPercent += percent;
        } else {
          emptyIndices.push(index);
        }
      });
      const recipients =
        emptyIndices.length > 0 ? emptyIndices : unlockedIndices;
      const remainingPercent =
        emptyIndices.length > 0 ? Math.max(0, 100 - usedPercent) : 100;
      if (!recipients.length || remainingPercent <= 0) return previous;
      let assigned = 0;
      return previous.map((item, index) => {
        const position = recipients.indexOf(index);
        if (position < 0) return item;
        const value =
          position === recipients.length - 1
            ? Math.round((remainingPercent - assigned) * 100) / 100
            : Math.floor((remainingPercent / recipients.length) * 100) / 100;
        assigned += value;
        return {
          ...item,
          mode: "pct",
          pctInput: String(value),
          amtInput: "",
        };
      });
    });
  }

  function keepTemplate() {
    setTotalRaw("");
    setItems((previous) =>
      previous.map((item) =>
        item.mode === "locked"
          ? { ...item, mode: "empty", pctInput: "", amtInput: "" }
          : { ...item, amtInput: "" },
      ),
    );
  }

  function clearAll() {
    setTotalRaw("");
    setItems(emptyItems());
  }

  function formatTotal() {
    const value = parseMillionsToVnd(totalRaw);
    if (value > 0) setTotalRaw(formatTr(value, false));
  }

  function formatAmount(index: number) {
    setItems((previous) =>
      previous.map((item, itemIndex) => {
        if (itemIndex !== index || item.mode !== "locked") return item;
        const value = parseMillionsToVnd(item.amtInput);
        return value > 0 ? { ...item, amtInput: formatTr(value, false) } : item;
      }),
    );
  }

  function focusNextAllocationInput(field: "pct" | "amt", index: number) {
    const nextIndex = (index + 1) % CATEGORIES.length;
    const nextId = `allocation-${field}-${CATEGORIES[nextIndex].id}`;
    document.getElementById(nextId)?.focus();
  }

  const alert = calculation.overBudget
    ? `Cảnh báo: Tổng tiền khóa cứng (${formatTr(calculation.lockedSum)}) đang vượt tổng tiền nhàn rỗi ${formatTr(calculation.lockedSum - calculation.totalVnd)}.`
    : calculation.totalPercent > 100
      ? `Cảnh báo: Tổng % quỹ đang là ${formatPercent(calculation.totalPercent)}, vượt quá 100% (cần giảm ${formatPercent(calculation.totalPercent - 100)}).`
      : "";

  const allocatedShareSum = calculation.shares.reduce(
    (sum, share) => sum + share,
    0,
  );
  const unallocatedPercent = Math.max(0, 100 - allocatedShareSum);

  return (
    <CollapsibleCard
      title="Phân bổ vốn đầu tư hàng tháng"
      description="Chia tiền nhàn rỗi theo tỷ lệ hoặc khóa số tiền cho từng danh mục."
      defaultOpen={false}
    >
      <div className="space-y-4">
        <label
          htmlFor="allocation-total"
          className="flex flex-col gap-1.5 text-sm"
        >
          <span className="flex items-center justify-between gap-2 text-muted-foreground">
            <span>Tổng tiền nhàn rỗi tháng này</span>
            {calculation.totalVnd > 0 && (
              <span className="text-primary">
                = {calculation.totalVnd.toLocaleString("vi-VN")} đ
              </span>
            )}
          </span>
          <span className="relative">
            <input
              id="allocation-total"
              type="text"
              inputMode="decimal"
              value={totalRaw}
              onChange={(event) => setTotalRaw(event.target.value)}
              onBlur={formatTotal}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                formatTotal();
                document.getElementById("allocation-pct-dcds")?.focus();
              }}
              placeholder="Ví dụ: 18 hoặc 18tr"
              className="h-10 w-full rounded-lg border border-border bg-muted/40 px-3 pr-10 font-mono tabular-nums outline-none focus:border-primary"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              tr
            </span>
          </span>
        </label>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">
              Quỹ còn lại chia theo %
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {formatTr(Math.max(0, calculation.remainingPool))}
            </p>
            <p className="text-xs text-muted-foreground">
              Đã khóa cứng: {formatTr(calculation.lockedSum)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Tổng đã phân bổ</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {formatTr(calculation.totalAllocated)}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatPercent(
                calculation.totalVnd > 0
                  ? (calculation.totalAllocated / calculation.totalVnd) * 100
                  : 0,
              )}{" "}
              tổng tiền nhàn rỗi
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Tiền chưa chia / Dư</p>
            <p
              className={cn(
                "mt-1 text-xl font-semibold tabular-nums",
                calculation.unallocated < 0
                  ? "text-loss"
                  : calculation.unallocated === 0 && calculation.totalVnd > 0
                    ? "text-profit"
                    : "",
              )}
            >
              {formatTr(calculation.unallocated)}
            </p>
            <p className="text-xs text-muted-foreground">
              {calculation.unallocated < 0
                ? `Vượt ngân sách ${formatTr(Math.abs(calculation.unallocated))}`
                : calculation.totalVnd === 0
                  ? "Nhập tổng tiền để bắt đầu"
                  : calculation.unallocated === 0
                    ? "Đã chia khít 100% tiền nhàn rỗi"
                    : "Sẵn sàng phân bổ tiếp"}
            </p>
          </div>
        </div>

        {alert && (
          <p className="rounded-lg bg-loss/10 px-3 py-2 text-sm text-loss">
            {alert}
          </p>
        )}

        <div
          className="flex h-8 overflow-hidden rounded-lg bg-muted"
          role="img"
          aria-label="Biểu đồ tỷ trọng phân bổ vốn"
        >
          {CATEGORIES.map((category, index) => {
            const share = calculation.shares[index];
            return share > 0 ? (
              <div
                key={category.id}
                className="flex items-center justify-center overflow-hidden text-xs font-semibold text-white"
                style={{
                  width: `${share}%`,
                  background: category.color,
                }}
                title={`${category.name}: ${formatTr(calculation.amounts[index])} (${formatPercent(share)})`}
              >
                {share >= 9 ? `${category.name} ${Math.round(share)}%` : ""}
              </div>
            ) : null;
          })}
          {unallocatedPercent > 0.01 && (
            <div
              className="flex items-center justify-center overflow-hidden bg-slate-300 text-xs font-semibold text-slate-700"
              style={{ width: `${unallocatedPercent}%` }}
              title={`Chưa phân bổ: ${formatTr(Math.max(0, calculation.unallocated))} (${formatPercent(unallocatedPercent)})`}
            >
              {unallocatedPercent >= 14
                ? `Chưa phân bổ ${Math.round(unallocatedPercent)}%`
                : unallocatedPercent >= 7
                  ? `${Math.round(unallocatedPercent)}%`
                  : ""}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
          {CATEGORIES.map((category, index) => (
            <span key={category.id}>
              <i
                className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full"
                style={{ background: category.color }}
              />
              {category.name}: {formatTr(calculation.amounts[index])}
            </span>
          ))}
          <span>
            <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-slate-300" />
            Chưa phân bổ: {formatTr(Math.max(0, calculation.unallocated))} (
            {formatPercent(unallocatedPercent)})
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={splitEven}
            className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/15"
          >
            Chia đều % còn lại
          </button>
          <button
            type="button"
            onClick={keepTemplate}
            className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            Xóa tiền, giữ % mẫu
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-loss hover:bg-loss/10"
          >
            Xóa trắng tất cả
          </button>
        </div>

        <div className="table-scroll">
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[24%]" />
              <col className="w-[20%]" />
              <col className="w-[18%]" />
              <col className="w-[22%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead className="text-xs uppercase text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-2 py-2">Danh mục</th>
                <th className="px-2 py-2">Chế độ</th>
                <th className="px-2 py-2 text-right">% Quỹ còn lại</th>
                <th className="px-2 py-2 text-right">Số tiền đưa vào (tr)</th>
                <th className="px-2 py-2 text-right">Tỷ trọng thực tế</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((category, index) => {
                const item = items[index];
                const amount = calculation.amounts[index];
                const amountValue =
                  item.mode === "locked"
                    ? item.amtInput
                    : item.mode === "pct" && amount > 0
                      ? formatTr(amount, false)
                      : "";
                return (
                  <tr key={category.id} className="border-b border-border/70">
                    <td className="px-2 py-2 font-medium">
                      <span
                        className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                        style={{ background: category.color }}
                      />
                      {category.name}
                    </td>
                    <td className="px-2 py-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          item.mode === "locked"
                            ? "bg-primary/10 text-primary"
                            : item.mode === "pct"
                              ? "bg-muted"
                              : "text-muted-foreground",
                        )}
                      >
                        {item.mode === "locked"
                          ? "Khóa số tiền"
                          : item.mode === "pct"
                            ? "Chia theo %"
                            : "Chưa nhập"}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        id={`allocation-pct-${category.id}`}
                        type="text"
                        inputMode="decimal"
                        value={
                          item.mode === "locked"
                            ? "0"
                            : item.mode === "pct"
                              ? item.pctInput
                              : ""
                        }
                        onChange={(event) =>
                          updatePercent(index, event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          focusNextAllocationInput("pct", index);
                        }}
                        placeholder="%"
                        aria-label={`Phần trăm ${category.name}`}
                        className="ml-auto block h-9 w-full max-w-24 rounded-lg border border-border bg-muted/40 px-2 text-right font-mono tabular-nums outline-none focus:border-primary"
                      />
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        id={`allocation-amt-${category.id}`}
                        type="text"
                        inputMode="decimal"
                        value={amountValue}
                        onChange={(event) =>
                          updateAmount(index, event.target.value)
                        }
                        onBlur={() => formatAmount(index)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          formatAmount(index);
                          focusNextAllocationInput("amt", index);
                        }}
                        placeholder="0"
                        aria-label={`Số tiền ${category.name}`}
                        className="ml-auto block h-9 w-full max-w-28 rounded-lg border border-border bg-muted/40 px-2 text-right font-mono tabular-nums outline-none focus:border-primary"
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">
                      {calculation.totalVnd > 0 && amount > 0
                        ? formatPercent((amount / calculation.totalVnd) * 100)
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Mặc định làm tròn 100.000đ (0.1tr), phần chênh lệch dồn vào danh mục
            chia theo % cuối cùng.
          </span>
          <span>Tự động lưu trên trình duyệt</span>
        </div>
      </div>
    </CollapsibleCard>
  );
}
