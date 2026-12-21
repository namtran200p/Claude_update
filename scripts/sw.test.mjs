import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SW_SOURCE = readFileSync(join(ROOT, "public/sw.js"), "utf8");
const ORIGIN = "https://app.example";

// Runs public/sw.js in a sandbox with a fake cache + network.
function loadServiceWorker({ cached = {}, network = {} } = {}) {
  const handlers = {};
  const store = new Map(Object.entries(cached)); // url -> response
  const fetched = [];
  const deleted = [];
  let existingKeys = [];

  const fakeResponse = (body, init = {}) => ({
    status: init.status ?? 200,
    type: init.type ?? "basic",
    headers: new Headers(init.headers ?? {}),
    body,
    clone() {
      return this;
    },
  });

  const sandbox = {
    URL,
    Headers,
    Promise,
    self: {
      location: { origin: ORIGIN },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
      addEventListener: (type, fn) => {
        handlers[type] = fn;
      },
    },
    caches: {
      open: async () => ({
        addAll: async () => undefined,
        put: async (request, response) => {
          store.set(request.url, response);
        },
      }),
      match: async (request) => store.get(request.url),
      keys: async () => existingKeys,
      delete: async (key) => {
        deleted.push(key);
        return true;
      },
    },
    fetch: async (request) => {
      fetched.push(request.url);
      const entry = network[request.url];
      if (entry === "fail") throw new Error("offline");
      return entry ?? fakeResponse("from-network");
    },
  };
  vm.runInNewContext(SW_SOURCE, sandbox);

  // Fires a fetch event; returns { handled, response, waits }.
  async function request(path, init = {}) {
    const url = path.startsWith("http") ? path : ORIGIN + path;
    const waits = [];
    let responded;
    const event = {
      request: {
        url,
        method: init.method ?? "GET",
        mode: init.mode ?? "no-cors",
        destination: init.destination ?? "",
        headers: new Headers(init.headers ?? {}),
      },
      respondWith: (promise) => {
        responded = promise;
      },
      waitUntil: (promise) => waits.push(promise),
    };
    handlers.fetch(event);
    const response = responded ? await responded : undefined;
    await Promise.all(waits);
    return { handled: Boolean(responded), response, url };
  }

  return {
    request,
    store,
    fetched,
    deleted,
    fakeResponse,
    handlers,
    setExistingKeys: (keys) => {
      existingKeys = keys;
    },
  };
}

test("never touches pages, API, auth, manifest, the worker itself, or non-GET", async () => {
  const sw = loadServiceWorker();
  const untouched = [
    ["/", { mode: "navigate", destination: "document" }],
    ["/login", { mode: "navigate", destination: "document" }],
    ["/api/auth/get-session", { destination: "image" }],
    ["/api/login-theme", {}],
    ["/api/dcds-nav", { destination: "script" }],
    ["/auth/popup", { destination: "image" }],
    ["/sw.js", { destination: "script" }],
    ["/__grok/manifest.webmanifest", { destination: "image" }],
    ["/__grok/manifest.json", {}],
    ["/assets/index-DhcIKJWG.js", { method: "POST" }],
    ["https://other.example/assets/index-DhcIKJWG.js", { destination: "script" }],
    ["/assets/video-DhcIKJWG.mp4", { headers: { range: "bytes=0-" } }],
    ["/some-data-endpoint", {}],
  ];
  for (const [path, init] of untouched) {
    const result = await sw.request(path, init);
    assert.equal(result.handled, false, `${path} must not be handled`);
  }
  assert.equal(sw.fetched.length, 0);
  assert.equal(sw.store.size, 0);
});

test("hashed /assets files are cache-first", async () => {
  const hit = ORIGIN + "/assets/index-DhcIKJWG.js";
  const cachedResponse = { marker: "cached" };
  const sw = loadServiceWorker({ cached: { [hit]: cachedResponse } });

  const cachedResult = await sw.request("/assets/index-DhcIKJWG.js", {
    destination: "script",
  });
  assert.equal(cachedResult.response, cachedResponse);
  assert.equal(sw.fetched.length, 0, "cached hashed file must not hit the network");

  // fetch()-loaded hashed files (wasm/data have no destination) are covered too.
  const miss = await sw.request("/assets/pglite-CY5zdaUl.data", {});
  assert.equal(miss.handled, true);
  assert.deepEqual(sw.fetched, [ORIGIN + "/assets/pglite-CY5zdaUl.data"]);
  assert.ok(sw.store.has(ORIGIN + "/assets/pglite-CY5zdaUl.data"));
});

test("an /assets file without a hash in its name is not treated as immutable", async () => {
  const sw = loadServiceWorker();
  const result = await sw.request("/assets/readme.txt", {});
  assert.equal(result.handled, false);
});

test("same-name static files are served from cache and refreshed behind it", async () => {
  const url = ORIGIN + "/login/spring-day.webp";
  const oldCopy = { marker: "old" };
  const fresh = loadServiceWorker().fakeResponse("fresh");
  const swWithFresh = loadServiceWorker({
    cached: { [url]: oldCopy },
    network: { [url]: fresh },
  });

  const result = await swWithFresh.request("/login/spring-day.webp", {
    destination: "image",
  });
  assert.equal(result.response, oldCopy, "answers instantly from cache");
  assert.deepEqual(swWithFresh.fetched, [url], "and refreshes in the background");
  assert.equal(swWithFresh.store.get(url), fresh, "cache now holds the new file");
});

test("static file not cached yet goes to the network and is stored", async () => {
  const sw = loadServiceWorker();
  const result = await sw.request("/__grok/install/assets/homescreen/ob-phone.webp", {
    destination: "image",
  });
  assert.equal(result.handled, true);
  assert.equal(sw.store.size, 1);
});

test("offline with a cached copy still answers; offline without one fails like before", async () => {
  const url = ORIGIN + "/dragon.svg";
  const cachedCopy = { marker: "cached" };
  const offline = loadServiceWorker({
    cached: { [url]: cachedCopy },
    network: { [url]: "fail" },
  });
  const ok = await offline.request("/dragon.svg", { destination: "image" });
  assert.equal(ok.response, cachedCopy);

  const nothing = loadServiceWorker({ network: { [ORIGIN + "/x.png"]: "fail" } });
  await assert.rejects(() => nothing.request("/x.png", { destination: "image" }));
});

test("only complete, shareable answers are stored", async () => {
  const sw = loadServiceWorker();
  const cases = {
    "/a.png": { status: 206 },
    "/b.png": { status: 404 },
    "/c.png": { headers: { "cache-control": "no-store" } },
    "/d.png": { headers: { "cache-control": "private, max-age=60" } },
    "/e.png": { type: "opaque" },
  };
  for (const [path, init] of Object.entries(cases)) {
    sw.fetched.length = 0;
    const loader = loadServiceWorker({
      network: { [ORIGIN + path]: sw.fakeResponse("x", init) },
    });
    const result = await loader.request(path, { destination: "image" });
    assert.equal(result.handled, true);
    assert.equal(loader.store.size, 0, `${path} must not be stored`);
  }
  const good = loadServiceWorker({
    network: { [ORIGIN + "/ok.png"]: sw.fakeResponse("x", { headers: { "cache-control": "public, max-age=0, must-revalidate" } }) },
  });
  await good.request("/ok.png", { destination: "image" });
  assert.equal(good.store.size, 1);
});

test("activate deletes only older portfolio-manager caches", async () => {
  const sw = loadServiceWorker();
  sw.setExistingKeys([
    "portfolio-manager-static-v1",
    "portfolio-manager-static-v2",
    "someone-elses-cache",
  ]);
  const waits = [];
  sw.handlers.activate({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.deepEqual(sw.deleted, ["portfolio-manager-static-v1"]);
});

test("install page images exist as webp and the page points at them", () => {
  const html = readFileSync(join(ROOT, "scripts/install-page.html"), "utf8");
  for (const name of ["ob-phone", "ob-ipad"]) {
    assert.match(html, new RegExp(`homescreen/${name}\\.webp`));
    assert.doesNotMatch(html, new RegExp(`homescreen/${name}\\.png`));
    const bytes = readFileSync(
      join(ROOT, `public/__grok/install/assets/homescreen/${name}.webp`),
    );
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP");
  }
});
