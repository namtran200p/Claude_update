import { useEffect } from "react";

export function PwaRegistration() {
  useEffect(() => {
    if (
      !import.meta.env.PROD ||
      !("serviceWorker" in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }

    let active = true;
    const update = () => {
      if (active && document.visibilityState === "visible") {
        void navigator.serviceWorker
          .getRegistration("/")
          .then((registration) => registration?.update())
          .catch((error: unknown) => {
            console.warn("[PWA] Không thể kiểm tra cập nhật", error);
          });
      }
    };

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => {
        if (!active) return;
        document.addEventListener("visibilitychange", update);
        window.addEventListener("pageshow", update);
      })
      .catch((error: unknown) => {
        console.warn("[PWA] Không thể đăng ký Service Worker", error);
      });

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);

  return null;
}
