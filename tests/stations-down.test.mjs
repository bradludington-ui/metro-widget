// Its own file, so it runs in a fresh process: the station list is cached in
// memory for a week, and another test loading it would hide the failure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mockFetch } from "./helpers.mjs";
import worker from "../worker.js";

test("if WMATA's station list can't be loaded, routes say so rather than 'unknown station'", async t => {
  mockFetch(t, url => (url.includes("Rail.svc") ? new Response("down", { status: 500 }) : new Response("{}")));
  const ASSETS = { fetch: async () => new Response("", { status: 404 }) };
  const r = await worker.fetch(new Request("https://b.example/api/trains?station=J03"), { ASSETS, WMATA_KEY: "k" });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /Couldn't load WMATA's station list: WMATA returned 500/);
});
