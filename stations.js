// The Metrorail network: each line's stations in order, plus where each
// station is. The board uses it for the setup screen and to tell which way a
// train is going; the Worker uses it to refuse made-up station codes.
//
// The order of stations on each line is written out below rather than taken
// from WMATA's jLines/jPath: in December 2026 those returned Blue as six
// stations (Franconia straight to Benning Road), Orange as four, and Silver
// without the stations past Wiehle-Reston. Station names and locations still
// come from WMATA's jStations, which is complete.
//
// When a station opens, add its code here in its place on each line it serves.

const ORDER = {
  RD: { name: "Red", stations:
    "A15 A14 A13 A12 A11 A10 A09 A08 A07 A06 A05 A04 A03 A02 A01 B01 B02 B03 B35 B04 B05 B06 B07 B08 B09 B10 B11" },
  OR: { name: "Orange", stations:
    "K08 K07 K06 K05 K04 K03 K02 K01 C05 C04 C03 C02 C01 D01 D02 D03 D04 D05 D06 D07 D08 D09 D10 D11 D12 D13" },
  SV: { name: "Silver", stations:
    "N12 N11 N10 N09 N08 N07 N06 N04 N03 N02 N01 K05 K04 K03 K02 K01 C05 C04 C03 C02 C01 D01 D02 D03 D04 D05 D06 D07 D08 G01 G02 G03 G04 G05" },
  BL: { name: "Blue", stations:
    "J03 J02 C13 C12 C11 C10 C09 C08 C07 C06 C05 C04 C03 C02 C01 D01 D02 D03 D04 D05 D06 D07 D08 G01 G02 G03 G04 G05" },
  YL: { name: "Yellow", stations:
    "C15 C14 C13 C12 C11 C10 C09 C08 C07 F03 F02 F01 E01" },
  GR: { name: "Green", stations:
    "F11 F10 F09 F08 F07 F06 F05 F04 F03 F02 F01 E01 E02 E03 E04 E05 E06 E07 E08 E09 E10" },
};

// Kept for a week: in memory, and in the TIMETABLE KV namespace across
// restarts. ("v2": v1 held WMATA's broken paths.)
const NET_TTL_S = 7 * 24 * 3600;
const NET_KEY = "net:v2";
let MEM = null;

const CODE = /^[A-Z]\d\d$/;

/**
 * { lines: [{ code, name, stations: [{ code, name, lat, lon }] }], builtAt }
 * Each line's stations from one end to the other. One WMATA call:
 * jStations { Stations: [{ Code, Name, Lat, Lon }] }. A station WMATA doesn't
 * list (not open yet, say) is left out.
 */
export async function network(env) {
  if (MEM && Date.now() - MEM.builtAt < NET_TTL_S * 1000) return MEM;
  if (env.TIMETABLE) {
    try {
      const k = await env.TIMETABLE.get(NET_KEY, "json");
      if (k && Array.isArray(k.lines) && Date.now() - k.builtAt < NET_TTL_S * 1000) { MEM = k; return k; }
    } catch (e) { /* KV trouble just means asking WMATA */ }
  }

  const r = await fetch("https://api.wmata.com/Rail.svc/json/jStations",
    { headers: { api_key: env.WMATA_KEY }, cache: "no-store" });
  if (!r.ok) throw new Error("WMATA returned " + r.status + " for the station list");
  const where = {};
  for (const s of (await r.json()).Stations || []) where[s.Code] = s;
  if (!Object.keys(where).length) throw new Error("WMATA gave no stations");

  const lines = Object.entries(ORDER).map(([code, l]) => ({
    code,
    name: l.name,
    stations: l.stations.split(" ").filter(c => where[c]).map(c => ({
      code: c, name: where[c].Name || c, lat: Number(where[c].Lat) || null, lon: Number(where[c].Lon) || null,
    })),
  })).filter(l => l.stations.length >= 2);

  const built = { lines, builtAt: Date.now() };
  MEM = built;
  if (env.TIMETABLE) {
    try { await env.TIMETABLE.put(NET_KEY, JSON.stringify(built), { expirationTtl: NET_TTL_S }); }
    catch (e) { /* still cached in memory */ }
  }
  return built;
}

/** The station with this code, on any line, or null. Never calls WMATA for a malformed code. */
export async function station(env, code) {
  if (!CODE.test(code || "")) return null;
  const net = await network(env);
  for (const l of net.lines) for (const s of l.stations) if (s.code === code) return s;
  return null;
}
