import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { useUiStore } from "@/lib/ui-store";
import { fetchSharedLoginTheme } from "@/lib/api/login-theme";
import { useEffect } from "react";
import { PwaRegistration } from "@/components/PwaRegistration";

function ThemeSync() {
  const theme = useUiStore((s) => s.theme);
  const syncLoginTheme = useUiStore((s) => s.syncLoginTheme);
  const setLoginTheme = useUiStore((s) => s.setLoginTheme);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  useEffect(() => {
    syncLoginTheme();
  }, [syncLoginTheme]);
  useEffect(() => {
    void fetchSharedLoginTheme().then((loginTheme) => {
      if (loginTheme) setLoginTheme(loginTheme);
    });
  }, [setLoginTheme]);
  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <PwaRegistration />
        <ThemeSync />
        {children}
        <Toaster
          position="top-center"
          offset={88}
          richColors
          closeButton
          toastOptions={{ className: "mx-auto" }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
