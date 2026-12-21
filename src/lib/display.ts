import { formatBrokerPrice, formatUsd, formatVnd } from "@/engine/money";
import type { DisplayCurrency } from "./ui-store";

export function displayMoney(vnd: number, currency: DisplayCurrency, usdVnd: number): string {
  if (currency === "USD") return formatUsd(usdVnd > 0 ? vnd / usdVnd : 0);
  return formatVnd(vnd);
}

export function displayPrice(
  stored: number,
  assetType: string,
  currency: DisplayCurrency,
  usdVnd: number,
): string {
  if (assetType === "CRYPTO") {
    if (currency === "VND") return formatVnd(stored * usdVnd);
    return formatUsd(stored, stored < 1 ? 6 : 2);
  }
  if (currency === "USD") return formatUsd(usdVnd > 0 ? stored / usdVnd : 0);
  if (assetType === "DCDS") return formatVnd(stored);
  return formatBrokerPrice(stored);
}

