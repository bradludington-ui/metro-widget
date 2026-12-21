// Worker tests: every route answers without throwing, missing keys are
// explained, and WMATA failures are reported in plain words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { railGtfs, mockFetch, withNetwork } from "./helpers.mjs";
import worker from "../worker.js";

const ASSETS = { fetch: async req => new Response("asset:" + new URL(req.url).pathname, { status: 404 }) };
const call = async (path, env) => {
  const r = await worker.fetch(new Request("https://board.example" + path), { ASSETS, ...env });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body };
};

// The drive page broke because worker.js routed to functions that no longer
// existed. Calling every route, with and without a key, catches that.
test("every route answers, with or without a key", async t => {
  mockFetch(t, withNetwork(url => url.includes("gtfs")
    ? new Response(railGtfs())
    : new Response(JSON.stringify({ Trains: [] }))));
  const routes = ["/api/stations", "/api/trains?station=J03", "/api/schedule?station=J03&line=BL&headsign=Largo",
                  "/api/schedule?station=J03&to=C09&line=BL",
                  "/api/schedule/debug?station=J03", "/", "/index.html", "/sw.js"];
  for (const env of [{}, { WMATA_KEY: "k" }]) {
    for (const path of routes) {
      const r = await call(path, env);
      assert.ok(r.status < 500 || r.status === 503, `${path} ${JSON.stringify(env)} -> ${r.status}`);
    }
  }
});

test("no WMATA_KEY: every WMATA route says so, and nothing calls WMATA", async t => {
  const calls = mockFetch(t, () => { throw new Error("should not be called"); });
  const trains = await call("/api/trains?station=J03", {});
  assert.equal(trains.status, 503);
  assert.match(trains.body.error, /No WMATA key set/);
  for (const path of ["/api/schedule?station=J03", "/api/schedule/debug", "/api/stations", "/api/weather?station=J03"]) {
    const r = await call(path, {});
    assert.equal(r.body.noKey, true, path);
  }
  assert.equal(calls.length, 0);
});

test("trains: passes WMATA's predictions through", async t => {
  const calls = mockFetch(t, withNetwork(() => new Response(JSON.stringify({ Trains: [{ Line: "BL", Min: "4" }] }))));
  const r = await call("/api/trains?station=c09", { WMATA_KEY: "k" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.Trains, [{ Line: "BL", Min: "4" }]);
  const pred = calls.find(c => c.url.includes("GetPrediction"));
  assert.match(pred.url, /GetPrediction\/C09$/);
  assert.equal(pred.init.headers.api_key, "k");
});

test("trains: any real station works; made-up codes are refused without asking WMATA for them", async t => {
  const calls = mockFetch(t, withNetwork(() => new Response(JSON.stringify({ Trains: [] }))));
  for (const st of ["Z99", "X1", "zz", "_", "A99"])
    assert.equal((await call("/api/trains?station=" + st, { WMATA_KEY: "k" })).status, 400, st);
  assert.ok(!calls.some(c => c.url.includes("GetPrediction")));
  for (const st of ["A01", "G05", "C13"])
    assert.equal((await call("/api/trains?station=" + st, { WMATA_KEY: "k" })).status, 200, st);
});

test("trains: WMATA failures are explained", async t => {
  const cases = [
    [401, 502, /rejected your WMATA_KEY \(401\)/],
    [403, 502, /rejected your WMATA_KEY \(403\)/],
    [429, 429, /rate limit/],
    [503, 502, /having trouble/],
  ];
  for (const [wmata, status, msg] of cases) {
    mockFetch(t, withNetwork(() => new Response("detail text", { status: wmata })));
    const r = await call("/api/trains?station=J03", { WMATA_KEY: "k" });
    assert.equal(r.status, status, `WMATA ${wmata}`);
    assert.match(r.body.error, msg);
    assert.equal(r.body.detail, "detail text");
  }
  mockFetch(t, withNetwork(() => { throw new Error("connection reset"); }));
  const r = await call("/api/trains?station=J03", { WMATA_KEY: "k" });
  assert.equal(r.status, 502);
  assert.match(r.body.error, /Couldn't reach WMATA: connection reset/);
});

test("schedule: returns departures for the board", async t => {
  mockFetch(t, withNetwork(() => new Response(railGtfs())));
  const r = await call("/api/schedule?station=J03&line=BL&headsign=Downtown%20Largo&horizon=60", { WMATA_KEY: "k2" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.departures.map(d => d.trip), ["BL_LARGO_25", "BL_LARGO_40"]);
});

test("routes that were removed fall through to the static files", async t => {
  mockFetch(t, () => { throw new Error("should not be called"); });
  for (const path of ["/api/traffic", "/drive.html"]) {
    const r = await call(path, { WMATA_KEY: "k" });
    assert.equal(r.body, "asset:" + path);
  }
});

test("schedule debug: only known stations, so made-up codes can't trigger downloads", async t => {
  const calls = mockFetch(t, withNetwork(() => new Response(railGtfs())));
  for (const st of ["X1", "zz", "_", "A99"]) {
    const r = await call("/api/schedule/debug?station=" + st, { WMATA_KEY: "k" });
    assert.equal(r.status, 400, st);
  }
  assert.ok(!calls.some(c => c.url.includes("gtfs")));
  const ok = await call("/api/schedule/debug?station=j03", { WMATA_KEY: "k-debug" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.rowsForStation, 5);
});
