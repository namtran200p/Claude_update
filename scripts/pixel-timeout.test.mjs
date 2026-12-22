// Kiểm tra giới hạn thời gian của Pixel: key AI treo thì chuyển key kế, tra web treo thì
// trả lời không kèm nguồn, người dùng bấm huỷ thì dừng hẳn (không chuyển key).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { createServer } from "vite";

/** @type {import("vite").ViteDevServer | undefined} */
let vite;
/** @type {any} */
let ai;
/** @type {any} */
let search;
const realFetch = globalThis.fetch;

before(async () => {
  vite = await createServer({
    configFile: false,
    root: process.cwd(),
    appType: "custom",
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
    server: { middlewareMode: true },
    logLevel: "error",
  });
  ai = await vite.ssrLoadModule("/src/lib/pixel-ai.server.ts");
  search = await vite.ssrLoadModule("/src/lib/pixel-search.server.ts");
});

after(async () => {
  await vite?.close();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** fetch "treo": không bao giờ trả lời, chỉ kết thúc khi bị huỷ (đúng như mạng thật). */
function hang(/** @type {RequestInit | undefined} */ init) {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) return;
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

const json = (/** @type {unknown} */ body) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const baseArgs = {
  prompt: "xin chào",
  portfolioContext: "",
  mandatoryRules: "",
  memories: "",
  history: [{ role: "user", content: "xin chào" }],
  webSources: [],
  webSearchPerformed: false,
  onKeyStatus: async () => {},
};

test("key AI đầu tiên treo quá giờ thì chuyển sang key kế và trả lời bình thường", async () => {
  const calledWith = [];
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    calledWith.push(String(url));
    if (String(url).includes("groq.com")) return hang(init);
    return Promise.resolve(json({ choices: [{ message: { content: "Trả lời từ key hai" }, finish_reason: "stop" }] }));
  });
  const started = Date.now();
  const reply = await ai.askWithKeys({
    ...baseArgs,
    keys: [
      { id: "k1", name: "Groq", provider: "groq", value: "x" },
      { id: "k2", name: "OpenRouter", provider: "openrouter", value: "y" },
    ],
    requestTimeoutMs: 80,
  });
  assert.equal(reply.answer, "Trả lời từ key hai");
  assert.equal(calledWith.length, 2);
  assert.ok(Date.now() - started < 2000, "không được chờ lâu hơn hạn chót nhiều");
});

test("mọi key đều treo thì báo lỗi nói rõ quá bao nhiêu giây", async () => {
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => hang(init));
  await assert.rejects(
    ai.askWithKeys({
      ...baseArgs,
      keys: [{ id: "k1", name: "Groq", provider: "groq", value: "x" }],
      requestTimeoutMs: 1000,
    }),
    /Groq \(groq\): quá 1 giây không phản hồi/,
  );
});

test("OpenRouter hạ max_tokens khi tài khoản không đủ credits", async () => {
  const requestedTokens = [];
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
    const body = JSON.parse(String(init.body));
    requestedTokens.push(body.max_tokens);
    if (requestedTokens.length === 1) {
      return Promise.resolve(new Response(JSON.stringify({
        error: { message: "This request requires more credits, or fewer max_tokens. You requested up to 4096 tokens, but can only afford 2442." },
      }), { status: 400, headers: { "Content-Type": "application/json" } }));
    }
    return Promise.resolve(json({ choices: [{ message: { content: "Trả lời từ OpenRouter" }, finish_reason: "stop" }] }));
  });
  const reply = await ai.askWithKeys({
    ...baseArgs,
    prompt: "Hãy phân tích chi tiết rủi ro của danh mục.",
    history: [{ role: "user", content: "Hãy phân tích chi tiết rủi ro của danh mục." }],
    keys: [{ id: "k1", name: "OpenRouter", provider: "openrouter", value: "x" }],
  });
  assert.equal(reply.answer, "Trả lời từ OpenRouter");
  assert.deepEqual(requestedTokens, [2048, 1024]);
});

test("câu hỏi đơn giản dùng max_tokens 1024", async () => {
  const requestedTokens = [];
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
    const body = JSON.parse(String(init.body));
    requestedTokens.push(body.max_tokens);
    return Promise.resolve(json({ choices: [{ message: { content: "Xin chào!" }, finish_reason: "stop" }] }));
  });
  const reply = await ai.askWithKeys({
    ...baseArgs,
    keys: [{ id: "k1", name: "OpenRouter", provider: "openrouter", value: "x" }],
  });
  assert.equal(reply.answer, "Xin chào!");
  assert.deepEqual(requestedTokens, [1024]);
});

test("streamWithKeys ghép từng chunk SSE thành câu trả lời", async () => {
  const chunks = [];
  const sse = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Xin "}]}}]}',
    "",
    'data: {"candidates":[{"content":{"parts":[{"text":"chào!"}]}}]}',
    "",
    "",
  ].join("\n");
  globalThis.fetch = /** @type {any} */ (() =>
    Promise.resolve(new Response(sse, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    })));
  const reply = await ai.streamWithKeys({
    ...baseArgs,
    keys: [{ id: "k1", name: "Gemini", provider: "gemini", value: "x" }],
    onChunk: (text) => chunks.push(text),
  });
  assert.equal(reply.answer, "Xin chào!");
  assert.deepEqual(chunks, ["Xin ", "chào!"]);
});

test("người dùng bấm huỷ thì dừng ngay, không chuyển sang key kế", async () => {
  let calls = 0;
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
    calls += 1;
    return hang(init);
  });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(
    ai.askWithKeys({
      ...baseArgs,
      keys: [
        { id: "k1", name: "Groq", provider: "groq", value: "x" },
        { id: "k2", name: "OpenRouter", provider: "openrouter", value: "y" },
      ],
      signal: controller.signal,
      requestTimeoutMs: 5000,
    }),
  );
  assert.equal(calls, 1);
});

test("tra web quá giờ: báo PixelSearchTimeoutError để trả lời không kèm nguồn", async () => {
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => hang(init));
  await assert.rejects(
    search.searchPixelWeb([{ provider: "tavily", name: "t", value: "k" }], "cổ tức ABC", undefined, 60),
    (/** @type {Error} */ error) => error instanceof search.PixelSearchTimeoutError,
  );
});

test("Tavily xong nhưng Jina đọc trang treo: giữ đoạn trích Tavily thay vì bỏ hết", async () => {
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    if (String(url).includes("tavily.com")) {
      return Promise.resolve(
        json({ results: [{ title: "Tin ABC", url: "https://example.com/abc", content: "Đoạn trích Tavily" }] }),
      );
    }
    return hang(init);
  });
  const sources = await search.searchPixelWeb(
    [
      { provider: "tavily", name: "t", value: "k" },
      { provider: "jina", name: "j", value: "k" },
    ],
    "cổ tức ABC",
    undefined,
    120,
  );
  assert.equal(sources.length, 1);
  assert.equal(sources[0].content, "Đoạn trích Tavily");
});

test("không đặt hạn chót thì tra web chạy y như cũ (đọc 2 trang bằng Jina)", async () => {
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ url) => {
    if (String(url).includes("tavily.com")) {
      return Promise.resolve(
        json({
          results: [
            { title: "A", url: "https://example.com/a", content: "tóm tắt A" },
            { title: "B", url: "https://example.com/b", content: "tóm tắt B" },
            { title: "C", url: "https://example.com/c", content: "tóm tắt C" },
          ],
        }),
      );
    }
    return Promise.resolve(new Response(`trang đầy đủ ${String(url).slice(-1)}`, { status: 200 }));
  });
  const sources = await search.searchPixelWeb(
    [
      { provider: "tavily", name: "t", value: "k" },
      { provider: "jina", name: "j", value: "k" },
    ],
    "cổ tức",
  );
  assert.deepEqual(
    sources.map((source) => source.content),
    ["trang đầy đủ a", "trang đầy đủ b", "tóm tắt C"],
  );
});
