// Workers entry point. Serves the /api/ routes itself and hands everything
// else to the static assets (index.html, sw.js, icons).

import { scheduledDepartures, scheduleDiagnose } from "./schedule.js";
import { rideMinutes, forecast, incidents, opmStatus } from "./extras.js";
import { network, station as findStation } from "./stations.js";

// WMATA's old shared demo key no longer works, so without a WMATA_KEY
// secret there is nothing to call with. Say so plainly.
const NO_KEY = "No WMATA key set. Add your key as the WMATA_KEY secret in " +
  "Cloudflare (Workers & Pages → metro-widget → Settings → Variables and Secrets).";
// Any real Metrorail station is allowed, from WMATA's own station list.
// A made-up code is refused (400) before anything is proxied or downloaded;
// if the list itself can't be loaded, that's said instead (`failStatus`).
// Returns an error Response, or the stations when they're all real.
async function checkStations(env, codes, failStatus) {
  try {
    const found = [];
    for (const c of codes) {
      const st = await findStation(env, c);
      if (!st) return { error: json({ error: "unknown station " + (c || "(none)") }, 400) };
      found.push(st);
    }
    return { found };
  } catch (e) {
    return { error: json({ error: "Couldn't load WMATA's station list: " + String(e && e.message || e) }, failStatus) };
  }
}
const param = (url, name, d = "") => (url.searchParams.get(name) || d).toUpperCase();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/stations") {
      if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
      try { return json(await network(env), 200, 3600); }
      catch (e) { return json({ error: String(e && e.message || e) }, 200); }
    }
    if (url.pathname === "/api/trains") {
      return trains(url, env);
    }
    if (url.pathname === "/api/schedule") {
      return schedule(url, env);
    }
    if (url.pathname === "/api/schedule/debug") {
      // Same station check as the other routes: every new station code means
      // a full GTFS download and a KV write, so only the known ones are allowed.
      const station = param(url, "station", "C09");
      if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
      const chk = await checkStations(env, [station], 200);
      if (chk.error) return chk.error;
      try { return json(await scheduleDiagnose(env, station), 200); }
      catch (e) { return json({ error: String(e && e.message || e), needsOwnKey: !!e.needsOwnKey }, 200); }
    }
    if (url.pathname === "/api/ride") {
      return ride(url, env);
    }
    if (url.pathname === "/api/weather") {
      return weather(url, env);
    }
    if (url.pathname === "/api/incidents") {
      return disruptions(url, env);
    }
    if (url.pathname === "/api/opm") {
      try { return json(await opmStatus(), 200); }
      catch (e) { return json({ error: String(e && e.message || e) }, 200); }
    }
    // Not an API route — let the static assets handle it.
    return env.ASSETS.fetch(request);
  },
};

async function trains(url, env) {
  const station = param(url, "station", "C09");
  if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 503);
  const chk = await checkStations(env, [station], 502);
  if (chk.error) return chk.error;
  const key = env.WMATA_KEY;

  try {
    const r = await fetch(
      `https://api.wmata.com/StationPrediction.svc/json/GetPrediction/${station}`,
      { headers: { api_key: key }, cf: { cacheTtl: 15, cacheEverything: true } }
    );
    if (!r.ok) {
      // Pass WMATA's own explanation through. Without it the board can only
      // say "502", which doesn't tell a bad key from an outage.
      const detail = (await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
      let why;
      if (r.status === 401 || r.status === 403) {
        why = "WMATA rejected your WMATA_KEY (" + r.status + "). Check the secret in Cloudflare matches your primary key.";
      } else if (r.status === 429) {
        why = "WMATA rate limit (429).";
      } else {
        why = "WMATA returned " + r.status + (r.status >= 500 ? " — their API is having trouble." : ".");
      }
      return json({ error: why, wmataStatus: r.status, detail }, r.status === 429 ? 429 : 502);
    }
    return json(await r.json(), 200);
  } catch (e) {
    return json({ error: "Couldn't reach WMATA: " + String(e && e.message || e) }, 502);
  }
}

// Timetable beyond the live prediction horizon. Kept on its own endpoint so
// a GTFS failure can never take the live board down with it.
async function schedule(url, env) {
  const station = param(url, "station", "C09");
  const to = param(url, "to");
  const line = url.searchParams.get("line") || "";
  const headsign = url.searchParams.get("headsign") || "";
  const horizonMin = Math.min(180, Math.max(10, +url.searchParams.get("horizon") || 90));
  if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
  const chk = await checkStations(env, to ? [station, to] : [station], 200);
  if (chk.error) return chk.error;

  try {
    return json(await scheduledDepartures({ env, station, to: to || undefined, line, headsign, horizonMin }), 200);
  } catch (e) {
    return json({ error: String(e && e.message || e), needsOwnKey: !!e.needsOwnKey }, 200);
  }
}

// Scheduled ride time between the board's two stations, for arrival times.
async function ride(url, env) {
  const from = param(url, "from"), to = param(url, "to");
  if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
  if (from === to) return json({ error: "pick two different stations" }, 400);
  const chk = await checkStations(env, [from, to], 200);
  if (chk.error) return chk.error;
  try { return json({ from, to, minutes: await rideMinutes(env, from, to) }, 200); }
  catch (e) { return json({ error: String(e && e.message || e) }, 200); }
}

// Today's weather at a station. Open-Meteo needs no key; the station's
// location comes from WMATA's station list, which does.
async function weather(url, env) {
  const station = param(url, "station");
  if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
  const chk = await checkStations(env, [station], 200);
  if (chk.error) return chk.error;
  try { return json(await forecast(station, chk.found[0]), 200); }
  catch (e) { return json({ error: String(e && e.message || e) }, 200); }
}

// Current WMATA incidents for one line (the board only asks about BL).
const LINES = new Set(["BL", "OR", "SV", "RD", "YL", "GR"]);
async function disruptions(url, env) {
  const line = (url.searchParams.get("line") || "").toUpperCase();
  if (!LINES.has(line)) return json({ error: "unknown line" }, 400);
  if (!env.WMATA_KEY) return json({ error: NO_KEY, noKey: true }, 200);
  try { return json({ line, incidents: await incidents(env, line) }, 200); }
  catch (e) { return json({ error: String(e && e.message || e) }, 200); }
}

function json(body, status, maxAge = 15) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=" + maxAge,
    },
  });
}
