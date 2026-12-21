// The Metrorail network: each line's stations in order, plus where each
// station is. The board uses it for the setup screen and to tell which way a
// train is going; the Worker uses it to refuse made-up station codes.
//
// It changes only when a station opens, so it's kept for a week: in memory,
// and in the TIMETABLE KV namespace across restarts. Building it takes eight
// WMATA calls (the lines, the stations, and one path per line).

const NET_TTL_S = 7 * 24 * 3600;
const NET_KEY = "net:v1";
let MEM = null;

const CODE = /^[A-Z]\d\d$/;
const api = (env, path) => fetch("https://api.wmata.com/Rail.svc/json/" + path,
  { headers: { api_key: env.WMATA_KEY }, cache: "no-store" }).then(r => {
    if (!r.ok) throw new Error("WMATA returned " + r.status + " for the station list");
    return r.json();
  });

/**
 * { lines: [{ code, name, stations: [{ code, name, lat, lon }] }], builtAt }
 * Lines in WMATA's order; each line's stations from one end to the other.
 * WMATA's responses: jLines { Lines: [{ LineCode, DisplayName, StartStationCode,
 * EndStationCode }] }, jPath { Path: [{ StationCode, StationName, SeqNum }] },
 * jStations { Stations: [{ Code, Name, Lat, Lon }] }.
 */
export async function network(env) {
  if (MEM && Date.now() - MEM.builtAt < NET_TTL_S * 1000) return MEM;
  if (env.TIMETABLE) {
    try {
      const k = await env.TIMETABLE.get(NET_KEY, "json");
      if (k && Array.isArray(k.lines) && Date.now() - k.builtAt < NET_TTL_S * 1000) { MEM = k; return k; }
    } catch (e) { /* KV trouble just means asking WMATA */ }
  }

  const [{ Lines = [] }, { Stations = [] }] = await Promise.all([api(env, "jLines"), api(env, "jStations")]);
  const where = {};
  for (const s of Stations) where[s.Code] = s;
  const lines = await Promise.all(Lines.map(async l => {
    const { Path = [] } = await api(env, "jPath?FromStationCode=" + l.StartStationCode +
      "&ToStationCode=" + l.EndStationCode);
    return {
      code: l.LineCode,
      name: l.DisplayName || l.LineCode,
      stations: Path.slice().sort((a, b) => a.SeqNum - b.SeqNum).map(p => {
        const s = where[p.StationCode] || {};
        return { code: p.StationCode, name: p.StationName || s.Name || p.StationCode,
                 lat: Number(s.Lat) || null, lon: Number(s.Lon) || null };
      }),
    };
  }));
  const built = { lines: lines.filter(l => l.stations.length), builtAt: Date.now() };
  if (!built.lines.some(l => l.stations.length)) throw new Error("WMATA gave no stations");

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
