import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react";
import { useUiStore } from "@/lib/ui-store";

/**
 * Các phần nặng của AppShell được tải riêng, sau khi trang chính đã hiện,
 * thay vì nằm trong file JS đầu tiên của mọi trang.
 *
 * - Pixel và Dragon luôn hiện trên màn hình: tải khi trình duyệt rảnh.
 * - Dialog và Ghi chú chỉ hiện khi người dùng mở: tải ở lần mở đầu tiên
 *   (và được tải sẵn lúc rảnh để lần mở đầu không bị chờ).
 */

const loadTxDialog = () => import("@/components/forms/TxDialog").then((m) => ({ default: m.TxDialog }));
const loadCapitalDialog = () =>
  import("@/components/forms/CapitalDialog").then((m) => ({ default: m.CapitalDialog }));
const loadBankDialog = () => import("@/components/forms/BankDialog").then((m) => ({ default: m.BankDialog }));
const loadNotesCard = () =>
  import("@/components/SharedNotesCard").then((m) => ({ default: m.SharedNotesCard }));
const loadPixelAssistant = () =>
  import("@/components/PixelAssistant").then((m) => ({ default: m.PixelAssistant }));
const loadDragon = () =>
  import("@/components/InteractiveDragon").then((m) => ({ default: m.InteractiveDragon }));

const TxDialog = lazy(loadTxDialog);
const CapitalDialog = lazy(loadCapitalDialog);
const BankDialog = lazy(loadBankDialog);
const SharedNotesCard = lazy(loadNotesCard);
const PixelAssistant = lazy(loadPixelAssistant);
const InteractiveDragon = lazy(loadDragon);

/** Trả về true sau khi trình duyệt rảnh (hoặc tối đa `timeoutMs`). Luôn false ở lần vẽ đầu và khi chạy trên server. */
function useAfterIdle(timeoutMs: number): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setReady(true), { timeout: timeoutMs });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setReady(true), 200);
    return () => window.clearTimeout(id);
  }, [timeoutMs]);
  return ready;
}

/** Trở thành true khi `value` true lần đầu và giữ nguyên true (để dialog còn chạy hiệu ứng đóng). */
function useEverTrue(value: boolean): boolean {
  const [seen, setSeen] = useState(value);
  if (value && !seen) setSeen(true);
  return seen;
}

export function DeferredDragon(props: ComponentProps<typeof InteractiveDragon>) {
  const ready = useAfterIdle(1000);
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <InteractiveDragon {...props} />
    </Suspense>
  );
}

export function DeferredPixelAssistant(props: ComponentProps<typeof PixelAssistant>) {
  const ready = useAfterIdle(1000);
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <PixelAssistant {...props} />
    </Suspense>
  );
}

export function LazyNotesCard(props: ComponentProps<typeof SharedNotesCard>) {
  const wanted = useEverTrue(props.open);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <SharedNotesCard {...props} />
    </Suspense>
  );
}

export function LazyTxDialog() {
  const wanted = useEverTrue(useUiStore((s) => s.txOpen !== null));
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <TxDialog />
    </Suspense>
  );
}

export function LazyCapitalDialog() {
  const wanted = useEverTrue(useUiStore((s) => s.capitalOpen !== null));
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <CapitalDialog />
    </Suspense>
  );
}

export function LazyBankDialog() {
  const wanted = useEverTrue(useUiStore((s) => s.bankOpen));
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <BankDialog />
    </Suspense>
  );
}

/** Tải sẵn các dialog và Ghi chú lúc trình duyệt rảnh để lần mở đầu tiên hiện ngay. Không hiển thị gì. */
export function PrefetchShellChunks() {
  const ready = useAfterIdle(4000);
  useEffect(() => {
    if (!ready) return;
    for (const load of [loadTxDialog, loadCapitalDialog, loadBankDialog, loadNotesCard]) {
      void load().catch(() => {
        /* lỗi mạng: sẽ thử lại khi người dùng thật sự mở */
      });
    }
  }, [ready]);
  return null;
}
