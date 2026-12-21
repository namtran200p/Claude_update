// Khoá kết quả của engine tính tiền: sổ giao dịch giả lập (cố định theo seed),
// băm toàn bộ đầu ra. Tách file hay dọn code mà lệch dù một chữ số là test fail.
// Chỉ cập nhật GOLDEN khi CỐ Ý đổi cách tính (chạy với REPLAY_GOLDEN_PRINT=1).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { makeLedger, AS_OF_DATES } from "./replay-golden-ledgers.mjs";

/** @type {import("vite").ViteDevServer | undefined} */
let vite;
/** @type {any} */
let engine;

before(async () => {
  vite = await createServer({
    configFile: false,
    root: process.cwd(),
    appType: "custom",
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
    server: { middlewareMode: true },
  });
  engine = await vite.ssrLoadModule("/src/engine/replay.ts");
});

after(async () => {
  await vite?.close();
});

/** JSON.stringify biến NaN/Infinity/-0 thành giá trị khác, nên ghi rõ ra. */
const exact = (/** @type {unknown} */ value) =>
  JSON.stringify(value, (_key, v) =>
    typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0))
      ? `num:${Object.is(v, -0) ? "-0" : v}`
      : v === undefined
        ? "undefined"
        : v,
  );

/** @param {number} from @param {number} count */
function digest(from, count) {
  const hash = createHash("sha256");
  for (let seed = from; seed < from + count; seed += 1) {
    const ledger = makeLedger(seed);
    for (const asOf of AS_OF_DATES) {
      hash.update(exact(engine.replayPortfolio(ledger, asOf)));
      hash.update(exact(engine.replayOriginalByBucket(ledger.capital, asOf)));
      hash.update(
        exact(engine.replayOriginalByBucketUsd(ledger.capital, ledger.usdVnd, asOf)),
      );
    }
    // Engine không được sửa dữ liệu đầu vào.
    assert.equal(exact(ledger), exact(makeLedger(seed)));
  }
  return hash.digest("hex").slice(0, 16);
}

const GOLDEN = ["a178f31168be2355","4c23e733bf0728a7","8002965c5cf3bde5","3b2853ad8a4d9a47","a7dad5039ed0f24f","7947d00d46b841e9","f39ca32603d9e0bc","b1757d71cc860d79","9f099e380c531991","c24be19ba5edbd85","cad87750b33d040b","2a6945a9238ae477"];

test("replay engine output is unchanged on 600 generated ledgers", () => {
  const actual = Array.from({ length: 12 }, (_, i) => digest(i * 50 + 1, 50));
  if (process.env.REPLAY_GOLDEN_PRINT) console.log(JSON.stringify(actual));
  assert.deepEqual(actual, GOLDEN);
});

test("emptyBuckets and dcdsQty are unchanged", () => {
  assert.deepEqual(engine.emptyBuckets(), {
    DCDS: 0, ETF: 0, VPS: 0, SSI: 0, CRYPTO: 0, BANK: 0,
  });
  assert.equal(engine.dcdsQty(1_000_000, 33_333), 30.0003);
  assert.equal(engine.dcdsQty(1_000_000, 0), 0);
  assert.equal(engine.dcdsQty(1_000_000, -5), 0);
});
