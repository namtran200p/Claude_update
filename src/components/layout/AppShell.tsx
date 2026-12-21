import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  Building2,
  Calculator,
  CalendarDays,
  UserRound,
  CandlestickChart,
  Coins,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  MoreVertical,
  NotebookPen,
  PieChart,
  RefreshCw,
  Settings,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { signOut } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { LoginScreen } from "@/components/LoginScreen";
import { useUiStore } from "@/lib/ui-store";
import { refreshMarketPrices } from "@/lib/api/prices";
import { useQueryClient } from "@tanstack/react-query";
import { PORTFOLIO_KEY, usePortfolio } from "@/lib/use-portfolio";
import { toast } from "sonner";
import { NotificationFooter, NotifyBell } from "@/components/NotificationFooter";
import { cn } from "@/lib/utils";
import { EditPinDialog } from "@/components/EditPinDialog";
import {
  DeferredDragon,
  DeferredPixelAssistant,
  LazyBankDialog,
  LazyCapitalDialog,
  LazyNotesCard,
  LazyTxDialog,
  PrefetchShellChunks,
} from "@/components/layout/LazyShellParts";

const NAV_HOME = [{ to: "/", label: "Dashboard", icon: LayoutDashboard }] as const;

const NAV_ASSETS = [
  { to: "/dcds", label: "DCDS", icon: Landmark },
  { to: "/etf", label: "ETF", icon: PieChart },
  { to: "/stock", label: "Stock", icon: CandlestickChart },
  { to: "/crypto", label: "Crypto", icon: Coins },
  { to: "/bank", label: "Bank", icon: Building2 },
] as const;

const NAV_TOOLS = [
  { to: "/tplus", label: "Trade T+", icon: BarChart3 },
  { to: "/simulation", label: "Simulation", icon: Calculator },
  { to: "/reports", label: "Reports", icon: Wallet },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/profile", label: "Profile", icon: UserRound },
] as const;

const NAV_SETTINGS = [{ to: "/settings", label: "Settings", icon: Settings }] as const;
const APP_VERSION = "ver 1.0.0";

const StableOutlet = memo(function StableOutlet() {
  return <Outlet />;
});

function formatPriceAgoShort(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const ms = Date.now() - then;
  if (ms < 60_000) return "vừa xong";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export function AppShell() {
  const { user, isPending } = useCurrentUserState();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const [isPhone, setIsPhone] = useState(false);
  const [headerActionsOpen, setHeaderActionsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [pixelOpen, setPixelOpen] = useState(false);
  const theme = useUiStore((s) => s.theme);
  const cardOpacity = useUiStore((s) => s.cardOpacity);
  const currency = useUiStore((s) => s.currency);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleCurrency = useUiStore((s) => s.toggleCurrency);
  const qc = useQueryClient();
  const { data: portfolio, refetch: refetchPortfolio } = usePortfolio();
  const headerActionsRef = useRef<HTMLDivElement>(null);

  const lastPriceAt = useMemo(() => {
    const times = (portfolio?.ledger.assets ?? [])
      .map((a) => a.priceUpdatedAt)
      .filter((t): t is string => Boolean(t))
      .map((t) => new Date(t).getTime())
      .filter((n) => Number.isFinite(n));
    if (times.length === 0) return null;
    return new Date(Math.max(...times)).toISOString();
  }, [portfolio]);

  const stale = lastPriceAt != null && Date.now() - new Date(lastPriceAt).getTime() > 24 * 60 * 60 * 1000;
  const [refreshing, setRefreshing] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const apply = () => setIsPhone(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !event.altKey || event.ctrlKey || event.metaKey || event.code !== "Digit1") return;
      event.preventDefault();
      setNotesOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!headerActionsOpen) return;
    const close = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !headerActionsRef.current?.contains(event.target)
      ) {
        setHeaderActionsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHeaderActionsOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [headerActionsOpen]);

  if (isPending) return <LoginScreen />;
  if (!user) return <RedirectToSignIn />;

  const email = user.primaryEmail ?? user.displayName ?? "Account";

  async function onRefresh() {
    setRefreshing(true);
    try {
      const res = await refreshMarketPrices();
      qc.setQueryData(PORTFOLIO_KEY, { ledger: res.ledger, state: res.state });

      const entries = Object.values(res.status ?? {});
      if (entries.length > 0) {
        for (const entry of entries) {
          const msg = `${entry.label}: ${entry.ok ? "thành công" : "thất bại"}${entry.detail ? ` (${entry.detail})` : ""}`;
          if (entry.ok) {
            toast.success(msg);
          } else {
            toast.warning(msg);
          }
        }
      } else {
        const summary = res.notes.join(" · ");
        toast.success(summary || "Cập nhật giá xong");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không cập nhật được giá");
    } finally {
      setRefreshing(false);
    }
  }

  async function onRecalculatePortfolio() {
    setRecalculating(true);
    try {
      const result = await refetchPortfolio();
      if (result.isError) {
        throw result.error ?? new Error("Không thể tính lại danh mục");
      }
      toast.success("Đã tính lại danh mục từ toàn bộ sổ giao dịch");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Không thể tính lại danh mục",
      );
    } finally {
      setRecalculating(false);
    }
  }

  function renderItems(items: typeof NAV_HOME | typeof NAV_ASSETS | typeof NAV_TOOLS | typeof NAV_SETTINGS, variant: "default" | "soft" = "default") {
    return items.map((item) => {
      const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
      const Icon = item.icon;
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={() => setMobile(false)}
          className={cn(
            "flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
            variant === "soft"
              ? active
                ? "bg-[#3b5a7d] text-white shadow-sm"
                : "text-sidebar-foreground/75 hover:bg-[#2d4667]/80 hover:text-white"
              : active
                ? "bg-white/12 text-white"
                : "text-sidebar-foreground/75 hover:bg-white/8 hover:text-white"
          )}
        >
          <Icon className="h-4 w-4 shrink-0" />
          {item.label}
        </Link>
      );
    });
  }

  return (
    <div className="relative isolate min-h-dvh bg-background text-foreground">
      <DeferredDragon pixelOpen={pixelOpen} />
      {mobile && (
        <button
          className="fixed inset-0 z-120 bg-black/50 md:hidden"
          onClick={() => setMobile(false)}
          aria-label="Đóng menu"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 flex w-68 flex-col border-r border-white/10 bg-sidebar text-sidebar-foreground",
          pathname.startsWith("/profile") && !isPhone
            ? "profile-aside"
            : "transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
          mobile ? "translate-x-0 shadow-2xl" : "max-md:-translate-x-full",
          !mobile && "md:inset-y-0"
        )}
        style={{
          zIndex: mobile ? 130 : 50,
        }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-5">
          <Link to="/" onClick={() => setMobile(false)} className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/10">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-base font-semibold leading-tight">Portfolio Manager</p>
              <p className="text-sm text-white/50">Sổ cái thuần tài sản</p>
            </div>
          </Link>
          <button className="grid h-10 w-10 place-items-center md:hidden" onClick={() => setMobile(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex flex-1 flex-col p-3">
          <div className="flex flex-1 flex-col gap-1">
            {renderItems(NAV_HOME)}
            <div className="my-1 rounded-xl bg-[#0F172A]/95 p-1 ring-1 ring-inset ring-white/8">
              {renderItems(NAV_ASSETS, "soft")}
            </div>
            <div className="mx-3 my-1.5 h-px bg-white/10" aria-hidden />
            {renderItems(NAV_TOOLS)}
          </div>

          <div className="mt-3 border-t border-white/10 pt-2">
            {renderItems(NAV_SETTINGS)}
            <div className="mt-1 flex items-center gap-1 px-2 py-1">
              <div className="min-w-0 flex-1 px-1">
                <p className="truncate text-xs text-white/55" title={email}>{email}</p>
                <p className="text-[11px] text-white/35">{APP_VERSION}</p>
              </div>
              <Tooltip content="Đăng xuất">
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => {
                    setSigningOut(true);
                    void signOut().catch(() => setSigningOut(false));
                  }}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
                  aria-label="Đăng xuất"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </Tooltip>
            </div>
          </div>
        </nav>
      </aside>

      <div className="relative z-10 md:pl-68 [--sidebar-w:0px] md:[--sidebar-w:17rem]">
        <header className="sticky top-0 z-50 border-b bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 w-full items-center justify-between gap-2 px-3 md:px-5">
            <div className="flex items-center gap-2">
              {!mobile && (
                <button
                  className="grid h-10 w-10 place-items-center rounded-md hover:bg-muted md:hidden"
                  onClick={() => setMobile(true)}
                  aria-label="Menu"
                >
                  <Menu className="h-5 w-5" />
                </button>
              )}
              <span className="hidden text-sm font-semibold sm:inline">Portfolio Manager</span>
            </div>

            <div className="flex items-center gap-2">
              <div className="mr-1 hidden min-w-0 flex-col items-end leading-tight sm:flex">
                <span className={cn("max-w-44 truncate text-[11px]", stale || !lastPriceAt ? "text-orange-500" : "text-muted-foreground")}>
                  {lastPriceAt ? formatPriceAgoShort(lastPriceAt) : "Chưa cập nhật"}
                </span>
                {!lastPriceAt && (
                  <span className="text-[10px] text-muted-foreground">Đang dùng giá vốn</span>
                )}
              </div>
              
              <div ref={headerActionsRef} className="relative sm:hidden">
                <Button
                  size="icon"
                  variant="outline"
                  aria-label="Mở các thao tác"
                  aria-expanded={headerActionsOpen}
                  onClick={() => setHeaderActionsOpen((open) => !open)}
                  className="h-9 w-9"
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
                {headerActionsOpen && (
                  <div className="fixed-surface absolute right-0 top-[calc(100%+0.5rem)] z-[70] flex w-52 flex-col gap-1 rounded-xl border border-border p-2 shadow-[var(--shadow-card)]">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeaderActionsOpen(false);
                        void onRefresh();
                      }}
                      disabled={refreshing}
                      className="h-10 w-full justify-start gap-2 px-3"
                    >
                      <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                      <span>{refreshing ? "Đang cập nhật…" : "Cập nhật giá"}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeaderActionsOpen(false);
                        void onRecalculatePortfolio();
                      }}
                      disabled={recalculating}
                      className="h-10 w-full justify-start gap-2 px-3"
                    >
                      <Calculator className={cn("h-4 w-4", recalculating && "animate-pulse")} />
                      <span>{recalculating ? "Đang tính…" : "Tính lại danh mục"}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeaderActionsOpen(false);
                        toggleCurrency();
                      }}
                      className="h-10 w-full justify-start gap-2 px-3"
                    >
                      <span className="w-4 text-center text-xs font-semibold">{currency === "VND" ? "₫" : "$"}</span>
                      <span>Đơn vị {currency}</span>
                    </Button>
                    <div
                      className="flex h-10 items-center gap-2 rounded-md px-3 hover:bg-muted"
                      onClick={() => setHeaderActionsOpen(false)}
                    >
                      <NotifyBell />
                      <span className="text-sm">Thông báo</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeaderActionsOpen(false);
                        setNotesOpen(true);
                      }}
                      className="h-10 w-full justify-start gap-2 px-3"
                    >
                      <NotebookPen className="h-4 w-4" />
                      <span>Ghi chú chung</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeaderActionsOpen(false);
                        toggleTheme();
                      }}
                      className="h-10 w-full justify-start gap-2 px-3"
                    >
                      {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                      <span>{theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}</span>
                    </Button>
                  </div>
                )}
              </div>

              {/* Header Actions Direct JSX */}
              <div className="hidden items-center gap-1 sm:flex sm:gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRefresh}
                  disabled={refreshing}
                  aria-label="Cập nhật giá thị trường"
                  title={`Cập nhật giá thị trường${lastPriceAt ? ` · lần gần nhất ${formatPriceAgoShort(lastPriceAt)}` : ""}`}
                  className={cn("relative h-9 min-h-9 gap-1.5 px-2.5", pathname.startsWith("/profile") && "bg-background/80")}
                >
                  <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                  <span className="text-xs tabular-nums">
                    {refreshing ? "…" : formatPriceAgoShort(lastPriceAt) || "Giá"}
                  </span>
                  <span
                    className={cn(
                      "absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-background",
                      !lastPriceAt || stale ? "bg-orange-500" : "bg-emerald-500"
                    )}
                    aria-hidden
                  />
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRecalculatePortfolio}
                  disabled={recalculating}
                  aria-label="Tính lại danh mục từ toàn bộ giao dịch"
                  title="Tính lại danh mục từ đầu theo toàn bộ sổ giao dịch"
                  className={cn("h-9 min-h-9 gap-1.5 px-2.5", pathname.startsWith("/profile") && "bg-background/80")}
                >
                  <Calculator className={cn("h-4 w-4", recalculating && "animate-pulse")} />
                  <span className="text-xs">
                    {recalculating ? "Đang tính…" : "Tính lại"}
                  </span>
                </Button>

                <Button size="sm" variant="outline" onClick={toggleCurrency} title="Chuyển VND / USD" className={cn(pathname.startsWith("/profile") && "bg-background/80")}>
                  <span className={currency === "VND" ? "font-semibold" : "text-muted-foreground"}>VND</span>
                  <span className="text-muted-foreground">/</span>
                  <span className={currency === "USD" ? "font-semibold" : "text-muted-foreground"}>USD</span>
                </Button>

                <NotifyBell />

                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setNotesOpen(true)}
                  title="Ghi chú chung · Alt+1"
                  aria-label="Mở ghi chú chung"
                  className={cn(pathname.startsWith("/profile") && "bg-background/80")}
                >
                  <NotebookPen className="h-4 w-4" />
                </Button>

                <Button size="icon" variant="outline" onClick={toggleTheme} title="Theme" className={cn(pathname.startsWith("/profile") && "bg-background/80")}>
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              </div>

            </div>
          </div>
        </header>

        <main
          className={cn(
            "min-w-0",
            pathname.startsWith("/profile")
              ? "min-h-dvh overflow-x-hidden overflow-y-auto p-0 pb-4 touch-pan-y"
              : pathname.startsWith("/calendar")
                ? "overflow-x-hidden p-3 pb-4 lg:flex lg:h-[calc(100dvh-3.5rem)] lg:max-h-[calc(100dvh-3.5rem)] lg:overflow-hidden lg:p-6"
                : "overflow-x-hidden p-3 pb-4 md:p-6",
          )}
        >
          <div
            className="app-page-content w-full"
            style={{ "--app-card-opacity": `${cardOpacity}%` } as CSSProperties}
          >
            <StableOutlet />
          </div>
        </main>
        <NotificationFooter />
      </div>

      <DeferredPixelAssistant portfolio={portfolio} onOpenChange={setPixelOpen} />
      <LazyNotesCard open={notesOpen} onOpenChange={setNotesOpen} />

      <LazyTxDialog />
      <LazyCapitalDialog />
      <LazyBankDialog />
      <EditPinDialog />
      <PrefetchShellChunks />
    </div>
  );
}