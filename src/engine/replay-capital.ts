import { todayYmd } from "./dates";
import type { CapitalBucket, CapitalMovement } from "./types";

export function emptyBuckets(): Record<CapitalBucket, number> {
  return { DCDS: 0, ETF: 0, VPS: 0, SSI: 0, CRYPTO: 0, BANK: 0 };
}

/** Original từng ô: nạp cộng, rút trừ, không âm. Original Capital = tổng 6 ô. */
export function replayOriginalByBucket(
  capital: CapitalMovement[],
  asOf = todayYmd(),
): Record<CapitalBucket, number> {
  const o = emptyBuckets();
  const rows = capital
    .filter((c) => !c.deletedAt && c.movementDate <= asOf)
    .slice()
    .sort(
      (a, b) =>
        a.movementDate.localeCompare(b.movementDate) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  for (const c of rows) {
    if (!(c.bucket in o)) continue;
    if (c.kind === "DEPOSIT") o[c.bucket] += c.amount;
    else o[c.bucket] = Math.max(0, o[c.bucket] - c.amount);
  }
  return o;
}

export function replayOriginalByBucketUsd(
  capital: CapitalMovement[],
  fallbackRate: number,
  asOf = todayYmd(),
): Record<CapitalBucket, number> {
  const original = emptyBuckets();
  const rows = capital
    .filter((c) => !c.deletedAt && c.movementDate <= asOf)
    .slice()
    .sort(
      (a, b) =>
        a.movementDate.localeCompare(b.movementDate) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  for (const c of rows) {
    if (!(c.bucket in original)) continue;
    const amount =
      c.bucket === "CRYPTO" ? c.amount / (c.fxRate ?? fallbackRate) : c.amount;
    if (c.kind === "DEPOSIT") original[c.bucket] += amount;
    else original[c.bucket] = Math.max(0, original[c.bucket] - amount);
  }
  return original;
}
