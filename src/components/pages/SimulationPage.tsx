import { Card, CollapsibleCard } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { AllocationCard } from "@/components/pages/AllocationCard";

const STORAGE_KEY = "stock_dca_calc_v1";

type SimulationState = {
  ticker: string;
  currentValue: string;
  oldAverage: string;
  marketPrice: string;
  addedMillions: number;
  buyPrice: number;
  targetPrice: number;
};

const DEFAULT_STATE: SimulationState = {
  ticker: "PLX",
  currentValue: "25",
  oldAverage: "38.22",
  marketPrice: "29.5",
  addedMillions: 4,
  buyPrice: 29.5,
  targetPrice: 42.2,
};

function finiteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function positiveNumber(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function computeStep(max: number) {
  if (max <= 30) return 0.05;
  if (max <= 120) return 0.1;
  if (max <= 350) return 0.5;
  return 1;
}

function formatNumber(value: number, digits = 2) {
  return value.toLocaleString("vi-VN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function loadState(): SimulationState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const saved = JSON.parse(raw) as Partial<SimulationState> & {
      curValOld?: unknown;
      oldAvgPrice?: unknown;
      mktPrice?: unknown;
    };
    return {
      ticker:
        typeof saved.ticker === "string" && saved.ticker.trim()
          ? saved.ticker.trim().toUpperCase()
          : DEFAULT_STATE.ticker,
      currentValue:
        typeof saved.currentValue === "string"
          ? saved.currentValue
          : String(finiteNumber(saved.currentValue ?? saved.curValOld, 25)),
      oldAverage:
        typeof saved.oldAverage === "string"
          ? saved.oldAverage
          : String(finiteNumber(saved.oldAverage ?? saved.oldAvgPrice, 38.22)),
      marketPrice:
        typeof saved.marketPrice === "string"
          ? saved.marketPrice
          : String(finiteNumber(saved.marketPrice ?? saved.mktPrice, 29.5)),
      addedMillions: clamp(
        finiteNumber(saved.addedMillions, DEFAULT_STATE.addedMillions),
        0,
        50,
      ),
      buyPrice: finiteNumber(saved.buyPrice, DEFAULT_STATE.buyPrice),
      targetPrice: finiteNumber(saved.targetPrice, DEFAULT_STATE.targetPrice),
    };
  } catch (error) {
    console.warn("Could not load simulation values", error);
    return DEFAULT_STATE;
  }
}

function Field({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step,
  type = "number",
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step: number;
  type?: "number" | "text";
  maxLength?: number;
}) {
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="truncate text-muted-foreground">{label}</span>
      <input
        id={id}
        type={type}
        value={value}
        min={min}
        max={max}
        step={step}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-border bg-muted/40 px-3 font-mono tabular-nums outline-none transition focus:border-primary"
      />
    </label>
  );
}

function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const progress = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <label htmlFor={id} className="flex flex-col gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-3">
        <input
          id={id}
          type="range"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-1.5 w-full cursor-pointer accent-primary"
          style={{
            background: `linear-gradient(to right, var(--primary) 0%, var(--primary) ${progress}%, var(--muted) ${progress}%, var(--muted) 100%)`,
          }}
        />
        <output
          htmlFor={id}
          className="min-w-20 rounded-lg bg-muted px-2 py-1.5 text-center font-mono text-sm font-semibold tabular-nums"
        >
          {display}
        </output>
      </span>
    </label>
  );
}

export function SimulationPage() {
  const [state, setState] = useState<SimulationState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setState(loadState());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn("Could not save simulation values", error);
    }
  }, [hydrated, state]);

  const marketPrice = positiveNumber(state.marketPrice, 0.01);
  const oldAverage = positiveNumber(state.oldAverage, 0.01);
  const currentValue = positiveNumber(state.currentValue, 0.01);
  const lowReference = Math.min(marketPrice, oldAverage);
  const highReference = Math.max(marketPrice, oldAverage);
  const targetMin = Math.max(0, lowReference - 2 * lowReference);
  const targetMax = Math.max(1, highReference * 3);
  const buyMax = Math.max(1, highReference * 1.5);
  const targetStep = computeStep(targetMax);
  const buyStep = computeStep(buyMax);

  useEffect(() => {
    setState((previous) => ({
      ...previous,
      buyPrice: clamp(previous.buyPrice, 0.1, buyMax),
      targetPrice: clamp(previous.targetPrice, targetMin, targetMax),
    }));
  }, [buyMax, targetMax, targetMin]);

  const result = useMemo(() => {
    const oldShares = (currentValue * 1000) / marketPrice;
    const oldCost = (oldShares * oldAverage) / 1000;
    const currentPnlPercent =
      oldCost > 0 ? ((currentValue - oldCost) / oldCost) * 100 : 0;
    const newShares = (state.addedMillions * 1000) / state.buyPrice;
    const totalShares = oldShares + newShares;
    const totalCost = oldCost + state.addedMillions;
    const newAverage =
      totalShares > 0 ? (totalCost * 1000) / totalShares : oldAverage;
    const totalValue = (totalShares * state.targetPrice) / 1000;
    const pnl = totalValue - totalCost;
    const pnlPercent = totalCost > 0 ? (pnl / totalCost) * 100 : 0;
    const baseTotal = Math.max(totalValue, totalCost, 0.01);
    return {
      oldShares,
      oldCost,
      currentPnlPercent,
      totalShares,
      totalCost,
      newAverage,
      totalValue,
      pnl,
      pnlPercent,
      oldSharePercent: (oldCost / baseTotal) * 100,
      newSharePercent: (state.addedMillions / baseTotal) * 100,
      profitSharePercent: pnl > 0 ? (pnl / baseTotal) * 100 : 0,
    };
  }, [
    currentValue,
    marketPrice,
    oldAverage,
    state.addedMillions,
    state.buyPrice,
    state.targetPrice,
  ]);

  const ticker = state.ticker.trim().toUpperCase() || "MÃ CP";
  const averageDifference = oldAverage - result.newAverage;
  const pnlSign = result.pnl >= 0 ? "+" : "";
  const currentStatus =
    result.currentPnlPercent >= 0
      ? `${ticker} · Đang lãi ${formatNumber(result.currentPnlPercent)}%`
      : `${ticker} · Đang lỗ ${formatNumber(Math.abs(result.currentPnlPercent))}%`;

  function updateField(
    key: "ticker" | "currentValue" | "oldAverage" | "marketPrice",
    value: string,
  ) {
    setState((previous) => ({ ...previous, [key]: value }));
  }

  function updateMarketPrice(value: string) {
    setState((previous) => ({
      ...previous,
      marketPrice: value,
      buyPrice: positiveNumber(value, 0.01),
    }));
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-4xl font-semibold">Giả lập</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Công cụ tính trung bình giá &amp; lợi nhuận mục tiêu · tự động lưu
          trên trình duyệt
        </p>
      </div>

      <CollapsibleCard
        title="Giả lập trung bình giá"
        description="Tính trung bình giá, P&L mục tiêu và cơ cấu danh mục."
        defaultOpen
      >
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <p className="text-xs text-muted-foreground">
                Lãi / Lỗ tại giá chốt · {ticker}
              </p>
              <p
                className={cn(
                  "mt-2 text-2xl font-semibold tabular-nums",
                  result.pnl >= 0 ? "text-profit" : "text-loss",
                )}
              >
                {pnlSign}
                {formatNumber(result.pnl)} tr
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {pnlSign}
                {formatNumber(result.pnlPercent)}% trên tổng vốn{" "}
                {formatNumber(result.totalCost)} tr
              </p>
            </Card>
            <Card>
              <p className="text-xs text-muted-foreground">
                Giá vốn mới (hòa vốn)
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">
                {formatNumber(result.newAverage)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {averageDifference >= 0 ? "Giảm" : "Tăng"}{" "}
                {formatNumber(Math.abs(averageDifference))} giá so với{" "}
                {formatNumber(oldAverage)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-muted-foreground">
                Tổng giá trị tại giá chốt
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">
                {formatNumber(result.totalValue)} tr
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Tổng ~{Math.round(result.totalShares).toLocaleString("vi-VN")}{" "}
                cổ phiếu
              </p>
            </Card>
          </div>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Cơ cấu tổng giá trị danh mục tại giá mục tiêu
              </p>
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold">
                {currentStatus}
              </span>
            </div>
            <div
              className="flex h-8 overflow-hidden rounded-lg bg-muted"
              role="img"
              aria-label="Tỷ trọng vốn cũ, vốn nạp thêm và lợi nhuận"
            >
              <div
                className="flex items-center justify-center overflow-hidden bg-slate-500 text-xs font-semibold text-white transition-[width] duration-150"
                style={{ width: `${result.oldSharePercent}%` }}
              >
                {result.oldSharePercent >= 14
                  ? `Vốn cũ ${Math.round(result.oldSharePercent)}%`
                  : ""}
              </div>
              <div
                className="flex items-center justify-center overflow-hidden bg-primary text-xs font-semibold text-primary-foreground transition-[width] duration-150"
                style={{ width: `${result.newSharePercent}%` }}
              >
                {result.newSharePercent >= 12
                  ? `Nạp ${Math.round(result.newSharePercent)}%`
                  : ""}
              </div>
              <div
                className={cn(
                  "flex items-center justify-center overflow-hidden text-xs font-semibold text-white transition-[width] duration-150",
                  result.pnl >= 0 ? "bg-profit" : "bg-loss",
                )}
                style={{ width: `${result.profitSharePercent}%` }}
              >
                {result.profitSharePercent >= 12
                  ? `Lãi ${Math.round(result.profitSharePercent)}%`
                  : ""}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span>
                <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
                Vốn cũ ({formatNumber(result.oldCost)} tr)
              </span>
              <span>
                <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-primary" />
                Vốn nạp thêm ({formatNumber(state.addedMillions)} tr)
              </span>
              <span>
                <i
                  className={cn(
                    "mr-1.5 inline-block h-2.5 w-2.5 rounded-full",
                    result.pnl >= 0 ? "bg-profit" : "bg-loss",
                  )}
                />
                Lợi nhuận ròng
              </span>
            </div>
          </Card>

          <Card className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field
                id="simulation-ticker"
                label="Tên mã CP"
                value={state.ticker}
                onChange={(value) => updateField("ticker", value)}
                min={0}
                max={0}
                step={1}
                type="text"
                maxLength={10}
              />
              <Field
                id="simulation-current-value"
                label="Giá trị hiện có (triệu)"
                value={state.currentValue}
                onChange={(value) => updateField("currentValue", value)}
                min={0.1}
                max={100000}
                step={0.5}
              />
              <Field
                id="simulation-old-average"
                label="Giá vốn (nghìn đồng)"
                value={state.oldAverage}
                onChange={(value) => updateField("oldAverage", value)}
                min={0.1}
                max={5000}
                step={0.05}
              />
              <Field
                id="simulation-market-price"
                label="Giá TT hiện tại (nghìn đồng)"
                value={state.marketPrice}
                onChange={updateMarketPrice}
                min={0.1}
                max={5000}
                step={0.05}
              />
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              <Slider
                id="simulation-added"
                label="Tiền nạp mua thêm (triệu)"
                value={state.addedMillions}
                min={0}
                max={50}
                step={0.5}
                display={`${formatNumber(state.addedMillions, 1)} tr`}
                onChange={(value) =>
                  setState((previous) => ({
                    ...previous,
                    addedMillions: value,
                  }))
                }
              />
              <Slider
                id="simulation-buy-price"
                label="Giá mua thêm (nghìn đồng)"
                value={state.buyPrice}
                min={0.1}
                max={buyMax}
                step={buyStep}
                display={formatNumber(state.buyPrice)}
                onChange={(value) =>
                  setState((previous) => ({ ...previous, buyPrice: value }))
                }
              />
              <Slider
                id="simulation-target-price"
                label="Giá mục tiêu (nghìn đồng)"
                value={state.targetPrice}
                min={targetMin}
                max={targetMax}
                step={targetStep}
                display={formatNumber(state.targetPrice)}
                onChange={(value) =>
                  setState((previous) => ({ ...previous, targetPrice: value }))
                }
              />
            </div>
          </Card>
        </div>
      </CollapsibleCard>

      <AllocationCard />
    </div>
  );
}
