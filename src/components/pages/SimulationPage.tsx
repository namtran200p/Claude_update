import { Card, CollapsibleCard } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useEffect, useMemo, useRef, useState } from "react";
import { AllocationCard } from "@/components/pages/AllocationCard";

const STORAGE_KEY = "stock_dca_calc_v3";
const LEGACY_KEYS = ["stock_dca_calc_v2", "stock_dca_calc_v1"];

type SimulationState = {
  curValOld: string;
  oldAvgPrice: string;
  mktPrice: string;
  addMillions: string;
  buyPrice: string;
  targetPrice: string;
};

const DEFAULT_STATE: SimulationState = {
  curValOld: "25",
  oldAvgPrice: "38.22",
  mktPrice: "29.5",
  addMillions: "4",
  buyPrice: "29.5",
  targetPrice: "42.2",
};

function unknownNumber(value: unknown, fallback: number) {
  if (typeof value !== "number" && typeof value !== "string") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function numberValue(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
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
    const raw = [STORAGE_KEY, ...LEGACY_KEYS]
      .map((key) => window.localStorage.getItem(key))
      .find(Boolean);
    if (!raw) return DEFAULT_STATE;
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const currentValue =
      saved.curValOld ?? saved.currentValue ?? DEFAULT_STATE.curValOld;
    const oldAverage =
      saved.oldAvgPrice ?? saved.oldAverage ?? DEFAULT_STATE.oldAvgPrice;
    const marketPrice =
      saved.mktPrice ?? saved.marketPrice ?? DEFAULT_STATE.mktPrice;
    return {
      curValOld: String(
        unknownNumber(currentValue, Number(DEFAULT_STATE.curValOld)),
      ),
      oldAvgPrice: String(
        unknownNumber(oldAverage, Number(DEFAULT_STATE.oldAvgPrice)),
      ),
      mktPrice: String(
        unknownNumber(marketPrice, Number(DEFAULT_STATE.mktPrice)),
      ),
      addMillions: String(
        unknownNumber(saved.addMillions, Number(DEFAULT_STATE.addMillions)),
      ),
      buyPrice: String(
        unknownNumber(saved.buyPrice, Number(DEFAULT_STATE.buyPrice)),
      ),
      targetPrice: String(
        unknownNumber(saved.targetPrice, Number(DEFAULT_STATE.targetPrice)),
      ),
    };
  } catch (error) {
    console.warn("Không thể tải dữ liệu giả lập", error);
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
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step: number;
}) {
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="truncate text-muted-foreground">{label}</span>
      <input
        id={id}
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-border bg-muted/40 px-3 font-mono tabular-nums outline-none transition focus:border-primary"
      />
    </label>
  );
}

function SliderRow({
  id,
  label,
  value,
  min,
  max,
  step,
  numberMax,
  numberStep,
  quickLabel,
  onQuick,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  min: number;
  max: number;
  step: number;
  numberMax: number;
  numberStep: number;
  quickLabel: string;
  onQuick: () => void;
  onChange: (value: string) => void;
}) {
  const numericValue = numberValue(value, min);
  const progress =
    max > min ? clamp(((numericValue - min) / (max - min)) * 100, 0, 100) : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm text-muted-foreground">
          {label}
        </label>
        <button
          type="button"
          onClick={onQuick}
          className="rounded-full border border-border bg-muted px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
        >
          {quickLabel}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="range"
          value={clamp(numericValue, min, max)}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(event.target.value)}
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary"
          style={{
            background: `linear-gradient(to right, var(--primary) 0%, var(--primary) ${progress}%, var(--muted) ${progress}%, var(--muted) 100%)`,
          }}
        />
        <input
          type="number"
          value={value}
          min={min}
          max={numberMax}
          step={numberStep}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
          className="h-8 w-20 rounded-lg border border-border bg-muted/40 px-2 text-right font-mono text-sm font-semibold tabular-nums outline-none focus:border-primary"
        />
      </div>
    </div>
  );
}

function segmentLabel(percent: number, fullLabel: string, trackWidth: number) {
  if (percent <= 0.05) return "";
  const segmentWidth = (percent / 100) * trackWidth;
  const fullText = `${fullLabel} ${Math.round(percent)}%`;
  if (segmentWidth >= fullText.length * 7.6 + 12) return fullText;
  return segmentWidth >= 30 ? `${Math.round(percent)}%` : "";
}

export function SimulationPage() {
  const [state, setState] = useState<SimulationState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [trackWidth, setTrackWidth] = useState(640);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setState(loadState());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            curValOld: Math.max(
              0,
              numberValue(state.curValOld, Number(DEFAULT_STATE.curValOld)),
            ),
            oldAvgPrice: Math.max(
              0.01,
              numberValue(state.oldAvgPrice, Number(DEFAULT_STATE.oldAvgPrice)),
            ),
            mktPrice: Math.max(
              0.01,
              numberValue(state.mktPrice, Number(DEFAULT_STATE.mktPrice)),
            ),
            addMillions: Math.max(
              0,
              numberValue(state.addMillions, Number(DEFAULT_STATE.addMillions)),
            ),
            buyPrice: Math.max(
              0.05,
              numberValue(state.buyPrice, Number(DEFAULT_STATE.buyPrice)),
            ),
            targetPrice: Math.max(
              0,
              numberValue(state.targetPrice, Number(DEFAULT_STATE.targetPrice)),
            ),
          }),
        );
      } catch (error) {
        console.warn("Không thể lưu dữ liệu giả lập", error);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [hydrated, state]);

  useEffect(() => {
    const element = trackRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setTrackWidth(entry.contentRect.width || 640),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const result = useMemo(() => {
    const curValOld = Math.max(
      0,
      numberValue(state.curValOld, Number(DEFAULT_STATE.curValOld)),
    );
    const oldAvgPrice = Math.max(
      0.01,
      numberValue(state.oldAvgPrice, Number(DEFAULT_STATE.oldAvgPrice)),
    );
    const mktPrice = Math.max(
      0.01,
      numberValue(state.mktPrice, Number(DEFAULT_STATE.mktPrice)),
    );
    const addAmt = Math.max(
      0,
      numberValue(state.addMillions, Number(DEFAULT_STATE.addMillions)),
    );
    const buyPrice = Math.max(
      0.05,
      numberValue(state.buyPrice, Number(DEFAULT_STATE.buyPrice)),
    );
    const targetPrice = Math.max(
      0,
      numberValue(state.targetPrice, Number(DEFAULT_STATE.targetPrice)),
    );

    const oldShares = (curValOld * 1000) / mktPrice;
    const oldCost = (oldShares * oldAvgPrice) / 1000;
    const currentPnlPercent =
      oldCost > 0 ? ((curValOld - oldCost) / oldCost) * 100 : 0;
    const newShares = (addAmt * 1000) / buyPrice;
    const totalShares = oldShares + newShares;
    const totalCost = oldCost + addAmt;
    const newAverage =
      totalShares > 0 ? (totalCost * 1000) / totalShares : oldAvgPrice;
    const totalValue = (totalShares * targetPrice) / 1000;
    const pnl = totalValue - totalCost;
    const pnlPercent = totalCost > 0 ? (pnl / totalCost) * 100 : 0;
    const lossAmt = pnl < 0 ? Math.abs(pnl) : 0;
    const profitAmt = pnl > 0 ? pnl : 0;
    const scaleTotal = Math.max(totalValue + lossAmt, totalCost, 0.01);
    let oldPercent: number;
    let newPercent: number;
    let differencePercent: number;
    if (pnl >= 0) {
      oldPercent = (oldCost / scaleTotal) * 100;
      newPercent = (addAmt / scaleTotal) * 100;
      differencePercent = (profitAmt / scaleTotal) * 100;
    } else {
      const remainingRatio = totalValue / scaleTotal;
      oldPercent =
        totalCost > 0 ? (oldCost / totalCost) * remainingRatio * 100 : 0;
      newPercent =
        totalCost > 0 ? (addAmt / totalCost) * remainingRatio * 100 : 0;
      differencePercent = (lossAmt / scaleTotal) * 100;
    }
    return {
      curValOld,
      oldAvgPrice,
      mktPrice,
      addAmt,
      buyPrice,
      targetPrice,
      oldCost,
      currentPnlPercent,
      totalShares,
      totalCost,
      newAverage,
      totalValue,
      pnl,
      pnlPercent,
      profitAmt,
      lossAmt,
      oldPercent,
      newPercent,
      differencePercent,
    };
  }, [state]);

  const highReference = Math.max(result.mktPrice, result.oldAvgPrice, 1);
  const addMax = Math.max(
    100,
    Math.ceil(Math.max(result.curValOld * 3, result.addAmt * 1.25) / 10) * 10,
  );
  const buyMax = Math.max(1, Number((highReference * 1.5).toFixed(2)));
  const targetMax = Math.max(1, Number((highReference * 3).toFixed(2)));
  const addStep = addMax <= 100 ? 0.5 : addMax <= 500 ? 1 : 5;
  const buyStep = computeStep(buyMax);
  const targetStep = computeStep(targetMax);

  function update(key: keyof SimulationState, value: string) {
    setState((previous) => ({ ...previous, [key]: value }));
  }

  function updateMarketPrice(value: string) {
    setState((previous) => ({
      ...previous,
      mktPrice: value,
      buyPrice: value,
    }));
  }

  function reset() {
    try {
      [STORAGE_KEY, ...LEGACY_KEYS].forEach((key) =>
        window.localStorage.removeItem(key),
      );
    } catch (error) {
      console.warn("Không thể xóa dữ liệu giả lập", error);
    }
    setState(DEFAULT_STATE);
  }

  const averageDifference = result.oldAvgPrice - result.newAverage;
  const pnlSign = result.pnl > 0 ? "+" : "";
  const status =
    result.oldCost <= 0
      ? "Mua mới 100%"
      : result.currentPnlPercent > 0.005
        ? `Đang lãi ${formatNumber(result.currentPnlPercent)}%`
        : result.currentPnlPercent < -0.005
          ? `Đang lỗ ${formatNumber(Math.abs(result.currentPnlPercent))}%`
          : "Đang hòa vốn";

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
        title="Tính trung bình giá & lợi nhuận mục tiêu"
        description="Giả lập nạp thêm, giá mua và giá mục tiêu."
        defaultOpen
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">Tự động lưu</p>
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Đặt lại
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <p className="text-xs text-muted-foreground">
                Lãi / Lỗ tại giá chốt
              </p>
              <p
                className={cn(
                  "mt-2 text-2xl font-semibold tabular-nums",
                  result.pnl > 0
                    ? "text-profit"
                    : result.pnl < 0
                      ? "text-loss"
                      : "",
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
                {Math.abs(averageDifference) < 0.005
                  ? `Giữ nguyên so với ${formatNumber(result.oldAvgPrice)}`
                  : averageDifference > 0
                    ? `Giảm ${formatNumber(averageDifference)} giá so với ${formatNumber(result.oldAvgPrice)}`
                    : `Tăng ${formatNumber(Math.abs(averageDifference))} giá so với ${formatNumber(result.oldAvgPrice)}`}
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
                Cơ cấu danh mục tại giá mục tiêu
              </p>
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold",
                  result.currentPnlPercent > 0.005
                    ? "bg-profit/15 text-profit"
                    : result.currentPnlPercent < -0.005
                      ? "bg-loss/15 text-loss"
                      : "bg-primary/10 text-primary",
                )}
              >
                {status}
              </span>
            </div>
            <div
              ref={trackRef}
              className="flex h-7 overflow-hidden rounded-lg bg-muted"
              role="img"
              aria-label="Tỷ trọng vốn cũ, vốn nạp thêm và lãi lỗ ròng"
            >
              <div
                className="flex items-center justify-center overflow-hidden bg-slate-500 text-xs font-semibold text-white"
                style={{ width: `${result.oldPercent}%` }}
              >
                {segmentLabel(result.oldPercent, "Vốn cũ", trackWidth)}
              </div>
              <div
                className="flex items-center justify-center overflow-hidden bg-primary text-xs font-semibold text-primary-foreground"
                style={{ width: `${result.newPercent}%` }}
              >
                {segmentLabel(result.newPercent, "Nạp", trackWidth)}
              </div>
              <div
                className={cn(
                  "flex items-center justify-center overflow-hidden text-xs font-semibold text-white",
                  result.pnl >= 0 ? "bg-profit" : "bg-loss",
                )}
                style={{ width: `${result.differencePercent}%` }}
              >
                {segmentLabel(
                  result.differencePercent,
                  result.pnl >= 0 ? "Lãi" : "Lỗ",
                  trackWidth,
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span>
                <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
                Vốn cũ ({formatNumber(result.oldCost)} tr)
              </span>
              <span>
                <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-primary" />
                Nạp thêm ({formatNumber(result.addAmt)} tr)
              </span>
              <span>
                <i
                  className={cn(
                    "mr-1.5 inline-block h-2.5 w-2.5 rounded-full",
                    result.pnl >= 0 ? "bg-profit" : "bg-loss",
                  )}
                />
                {result.pnl >= 0 ? "Lãi" : "Lỗ"} ròng (
                {result.pnl >= 0 ? "+" : "-"}
                {formatNumber(
                  result.pnl >= 0 ? result.profitAmt : result.lossAmt,
                )}{" "}
                tr)
              </span>
            </div>
          </Card>

          <Card className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                id="simulation-current-value"
                label="Giá trị hiện có (tr)"
                value={state.curValOld}
                onChange={(value) => update("curValOld", value)}
                min={0}
                max={100000}
                step={0.5}
              />
              <Field
                id="simulation-old-average"
                label="Giá vốn (nghìn đ)"
                value={state.oldAvgPrice}
                onChange={(value) => update("oldAvgPrice", value)}
                min={0.1}
                max={5000}
                step={0.05}
              />
              <Field
                id="simulation-market-price"
                label="Giá TT hiện tại (nghìn đ)"
                value={state.mktPrice}
                onChange={updateMarketPrice}
                min={0.1}
                max={5000}
                step={0.05}
              />
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              <SliderRow
                id="simulation-added"
                label="Tiền nạp thêm (tr)"
                value={state.addMillions}
                min={0}
                max={addMax}
                step={addStep}
                numberMax={100000}
                numberStep={0.5}
                quickLabel="0 tr"
                onQuick={() => update("addMillions", "0")}
                onChange={(value) => update("addMillions", value)}
              />
              <SliderRow
                id="simulation-buy-price"
                label="Giá mua thêm (nghìn đ)"
                value={state.buyPrice}
                min={0.1}
                max={buyMax}
                step={buyStep}
                numberMax={5000}
                numberStep={0.05}
                quickLabel="Giá TT"
                onQuick={() => update("buyPrice", state.mktPrice)}
                onChange={(value) => update("buyPrice", value)}
              />
              <SliderRow
                id="simulation-target-price"
                label="Giá mục tiêu (nghìn đ)"
                value={state.targetPrice}
                min={0}
                max={targetMax}
                step={targetStep}
                numberMax={5000}
                numberStep={0.05}
                quickLabel="Hòa vốn"
                onQuick={() =>
                  update("targetPrice", result.newAverage.toFixed(2))
                }
                onChange={(value) => update("targetPrice", value)}
              />
            </div>
          </Card>
        </div>
      </CollapsibleCard>

      <AllocationCard />
    </div>
  );
}
