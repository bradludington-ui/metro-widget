// The Metrorail station list, and the timetable's direction-by-destination,
// which together let anyone set up their own commute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeKV, mockFetch, fresh, wmataNetwork, withNetwork, makeZip, gtfsTimeIn } from "./helpers.mjs";

test("station list: each line in order, with locations; kept in memory and KV", async t => {
  const calls = mockFetch(t, url => wmataNetwork(url));
  const kv = fakeKV();
  let m = await fresh("../stations.js");
  const net = await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  const bl = net.lines.find(l => l.code === "BL");
  assert.equal(bl.name, "Blue");
  assert.deepEqual(bl.stations.map(s => s.code), ["J03", "J02", "C13", "C10", "C09", "C05", "C01", "G05"]);
  assert.deepEqual(bl.stations[0], { code: "J03", name: "Franconia-Springfield", lat: 38.7663, lon: -77.168 });
  assert.equal(calls.length, 4, "lines, stations, and one path per line");
  assert.equal(calls[0].init.headers.api_key, "k");
  await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  m = await fresh("../stations.js");                          // a cold Worker instance
  await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  assert.equal(calls.length, 4, "then memory, then KV");
  assert.equal(kv.store.get("net:v1").opts.expirationTtl, 7 * 24 * 3600);
});

test("station lookup: real codes on any line; malformed codes never reach WMATA", async t => {
  const calls = mockFetch(t, url => wmataNetwork(url));
  const m = await fresh("../stations.js");
  assert.equal(await m.station({ WMATA_KEY: "k" }, "x1"), null);
  assert.equal(calls.length, 0);
  assert.equal((await m.station({ WMATA_KEY: "k" }, "A01")).name, "Metro Center");
  assert.equal(await m.station({ WMATA_KEY: "k" }, "Z99"), null);
});

test("stations route: needs a key; serves the list with a longer cache", async t => {
  mockFetch(t, withNetwork(() => new Response("{}")));
  const worker = (await fresh("../worker.js")).default;
  const ASSETS = { fetch: async () => new Response("", { status: 404 }) };
  const noKey = await worker.fetch(new Request("https://b.example/api/stations"), { ASSETS });
  assert.equal((await noKey.json()).noKey, true);
  const r = await worker.fetch(new Request("https://b.example/api/stations"), { ASSETS, WMATA_KEY: "k" });
  assert.equal(r.headers.get("cache-control"), "public, max-age=3600");
  assert.deepEqual((await r.json()).lines.map(l => l.code), ["BL", "RD"]);
});

// Blue Line trips past Franconia (J03), Crystal City (C09) and King St (C13):
// toward Largo, toward Franconia, and one that turns back at King St.
function twoStationGtfs() {
  const t = gtfsTimeIn;
  const stop = (trip, min, code, seq) => `"${trip}","${t(min)}","${t(min)}","PF_${code}_1","${seq}"\r\n`;
  return makeZip({
    "routes.txt": 'route_id,route_short_name,route_long_name\r\n"BLUE","B",""\r\n',
    "trips.txt": 'route_id,service_id,trip_id,trip_headsign\r\n' +
      '"BLUE","ALL","NORTH_20","Largo"\r\n"BLUE","ALL","SOUTH_25","Franconia-Springfield"\r\n' +
      '"BLUE","ALL","NORTH_SHORT_30","King St"\r\n"BLUE","ALL","NORTH_45","Largo"\r\n',
    "stop_times.txt": 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\r\n' +
      stop("NORTH_20", 20, "J03", 1) + stop("NORTH_20", 39, "C09", 8) +
      stop("SOUTH_25", 5, "C09", 20) + stop("SOUTH_25", 25, "J03", 27) +
      stop("NORTH_SHORT_30", 30, "J03", 1) + stop("NORTH_SHORT_30", 38, "C13", 4) +
      stop("NORTH_45", 45, "J03", 1) + stop("NORTH_45", 64, "C09", 8),
    "calendar.txt": 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\r\n' +
      '"ALL","1","1","1","1","1","1","1","20000101","20991231"\r\n',
    "calendar_dates.txt": "service_id,date,exception_type\r\n",
  });
}

test("timetable by destination: only trips that reach it after leaving the start", async t => {
  mockFetch(t, () => new Response(twoStationGtfs()));
  const { scheduledDepartures } = await fresh("../schedule.js");
  const env = { WMATA_KEY: "k" };
  const am = await scheduledDepartures({ env, station: "J03", to: "C09", line: "BL", horizonMin: 60 });
  // Not the southbound trip, not the one that turns back at King St.
  assert.deepEqual(am.departures.map(d => d.trip), ["NORTH_20", "NORTH_45"]);
  const pm = await scheduledDepartures({ env, station: "C09", to: "J03", line: "BL", horizonMin: 60 });
  assert.deepEqual(pm.departures.map(d => d.trip), ["SOUTH_25"]);
  const shortOk = await scheduledDepartures({ env, station: "J03", to: "C13", line: "BL", horizonMin: 60 });
  assert.deepEqual(shortOk.departures.map(d => d.trip), ["NORTH_SHORT_30"], "the short trip does reach King St");
});
