import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { replayPortfolio } from "@/engine/replay";
import type { LedgerSnapshot } from "@/engine/types";
import { Skeleton } from "@/components/ui/skeleton";
import { formatViDate, todayYmd, toDate, ymd } from "@/engine/dates";
import { subMonths } from "date-fns";
import type { NavPoint } from "./NavCapitalChartCanvas";

// Recharts khá nặng nên chỉ tải khi biểu đồ thật sự cần vẽ.
const NavCapitalChartCanvas = lazy(() => import("./NavCapitalChartCanvas"));

type Point = NavPoint;

function buildHistory(ledger: LedgerSnapshot, end: string, months = 6): Point[] {
  const startDate = ymd(subMonths(toDate(end), months));
  const dateSet = new Set<string>();
  for (const c of ledger.capital) {
    if (!c.deletedAt && c.movementDate >= startDate) dateSet.add(c.movementDate);
  }
  for (const t of ledger.transactions) {
    if (!t.deletedAt && t.txDate >= startDate) dateSet.add(t.txDate);
  }
  for (const snapshot of ledger.usdtBalanceHistory) {
    if (snapshot.effectiveDate >= startDate) dateSet.add(snapshot.effectiveDate);
  }
  dateSet.add(end);

  const points: Point[] = [];
  for (const d of Array.from(dateSet).sort()) {
    const sliced: LedgerSnapshot = {
      ...ledger,
      capital: ledger.capital.filter((c) => !c.deletedAt && c.movementDate <= d),
      transactions: ledger.transactions.filter((t) => !t.deletedAt && t.txDate <= d),
      matches: ledger.matches.filter((m) => {
        const sell = ledger.transactions.find((t) => t.id === m.sellTxId);
        return Boolean(sell && !sell.deletedAt && sell.txDate <= d);
      }),
      banks: ledger.banks.filter((b) => !b.deletedAt && b.startDate <= d),
    };
    const state = replayPortfolio(sliced, d);
    points.push({
      date: d,
      label: formatViDate(d),
      nav: state.nav,
      originalCapital: state.originalCapital,
    });
  }
  return points;
}

export function NavCapitalChart({
  ledger,
  usdVnd,
}: {
  ledger: LedgerSnapshot;
  usdVnd: number;
}) {
  // Sang ngày mới thì tính lại, dù dữ liệu không đổi.
  const today = todayYmd();
  const data = useMemo(() => buildHistory(ledger, today, 6), [ledger, today]);
  const [isMobile, setIsMobile] = useState(false);
  // Chỉ vẽ biểu đồ sau khi trang đã chạy trên trình duyệt: server và lần vẽ đầu luôn giống nhau (khung chờ).
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const apply = () => setIsMobile(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  if (data.length === 0) {
    return (
      <div className="grid h-48 place-items-center text-sm text-muted-foreground">
        Chưa có dữ liệu trong 6 tháng
      </div>
    );
  }

  return (
        <div className="mx-auto h-[260px] w-full text-muted-foreground">
      {mounted ? (
        <Suspense fallback={<Skeleton className="h-full w-full" />}>
          <NavCapitalChartCanvas data={data} isMobile={isMobile} usdVnd={usdVnd} />
        </Suspense>
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}