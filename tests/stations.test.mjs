// The Metrorail station list, and the timetable's direction-by-destination,
// which together let anyone set up their own commute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeKV, mockFetch, fresh, wmataNetwork, withNetwork, makeZip, gtfsTimeIn } from "./helpers.mjs";

test("station list: each line in our order, named and placed from WMATA's stations; cached", async t => {
  const calls = mockFetch(t, url => wmataNetwork(url));
  const kv = fakeKV();
  let m = await fresh("../stations.js");
  const net = await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  const bl = net.lines.find(l => l.code === "BL");
  assert.equal(bl.name, "Blue");
  assert.deepEqual(bl.stations.map(s => s.code), ["J03", "J02", "C13", "C10", "C09", "C05", "C01", "G05"]);
  assert.deepEqual(bl.stations[0], { code: "J03", name: "Franconia-Springfield", lat: 38.7663, lon: -77.168 });
  assert.equal(calls.length, 1, "one call: WMATA's station list");
  assert.match(calls[0].url, /jStations$/);
  assert.equal(calls[0].init.headers.api_key, "k");
  // Stations WMATA doesn't list are left out; a line needs two to be offered.
  assert.deepEqual(net.lines.map(l => l.code), ["RD", "OR", "SV", "BL", "YL"]);
  assert.deepEqual(net.lines.find(l => l.code === "YL").stations.map(s => s.code), ["C13", "C10", "C09"]);
  await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  m = await fresh("../stations.js");                          // a cold Worker instance
  await m.network({ WMATA_KEY: "k", TIMETABLE: kv });
  assert.equal(calls.length, 1, "then memory, then KV");
  assert.equal(kv.store.get("net:v2").opts.expirationTtl, 7 * 24 * 3600);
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
  assert.deepEqual((await r.json()).lines.map(l => l.code), ["RD", "OR", "SV", "BL", "YL"]);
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

test("the full network: every line runs end to end with no gaps (the Dec 2026 jPath bug)", async t => {
  // WMATA's station list with every code the board orders, so nothing is dropped.
  const all = "A01 A02 A03 A04 A05 A06 A07 A08 A09 A10 A11 A12 A13 A14 A15 B01 B02 B03 B04 B05 B06 B07 B08 B09 B10 B11 B35 " +
    "C01 C02 C03 C04 C05 C06 C07 C08 C09 C10 C11 C12 C13 C14 C15 D01 D02 D03 D04 D05 D06 D07 D08 D09 D10 D11 D12 D13 " +
    "E01 E02 E03 E04 E05 E06 E07 E08 E09 E10 F01 F02 F03 F04 F05 F06 F07 F08 F09 F10 F11 G01 G02 G03 G04 G05 J02 J03 " +
    "K01 K02 K03 K04 K05 K06 K07 K08 N01 N02 N03 N04 N06 N07 N08 N09 N10 N11 N12";
  mockFetch(t, () => new Response(JSON.stringify({ Stations: all.split(" ").map(Code => ({ Code, Name: Code, Lat: 38.9, Lon: -77 })) })));
  const m = await fresh("../stations.js");
  const net = await m.network({ WMATA_KEY: "k" });
  const codes = c => net.lines.find(l => l.code === c).stations.map(s => s.code);
  assert.equal(codes("BL").length, 28);
  assert.deepEqual(codes("BL").slice(0, 7), ["J03", "J02", "C13", "C12", "C11", "C10", "C09"], "Franconia to Crystal City");
  assert.deepEqual(codes("BL").slice(-5), ["G01", "G02", "G03", "G04", "G05"]);
  assert.equal(codes("OR").length, 26);
  assert.equal(codes("SV")[0], "N12", "Silver starts at Ashburn");
  assert.equal(codes("SV").length, 34);
  assert.equal(codes("RD").length, 27);
  assert.equal(codes("GR").length, 21);
  assert.deepEqual(codes("YL").slice(-4), ["F03", "F02", "F01", "E01"], "Yellow ends at Mt Vernon Sq");
  // Every code appears on some line.
  const used = new Set(net.lines.flatMap(l => l.stations.map(s => s.code)));
  assert.deepEqual(all.split(" ").filter(c => !used.has(c)), []);
});
