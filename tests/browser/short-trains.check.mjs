// Trains that end before your stop (track work, short turns).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const st = (code, name) => ({ code, name, lat: 38.9, lon: -77.1 });
const NET = { lines: [ { code:'BL', name:'Blue', stations:[st('J03','Franconia-Springfield'), st('C13','King St-Old Town'), st('C09','Crystal City'),
  st('C05','Rosslyn'), st('C04','Foggy Bottom-GWU'), st('C01','Metro Center'), st('G05','Downtown Largo')] } ] };
const tr = (DestinationCode, DestinationName, Min) => ({ Line:'BL', DestinationCode, DestinationName, Car:'8', Group:'1', Min:String(Min) });
const out = []; const check = (n, ok, d) => out.push([n, ok, d]);
async function open(trains, shot) {
  const ctx = await newContext(b, { viewport:{width:390,height:844}, deviceScaleFactor:2 }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(n => { localStorage.setItem('metro-widget-trip', JSON.stringify({ line:'BL', am:{from:'J03',to:'G05'}, pm:{from:'G05',to:'J03'} }));
    localStorage.setItem('metro-widget-net-v2', JSON.stringify({ ...n, at: Date.now() })); }, NET);
  await p.clock.install({ time: T0 });
  await p.route('**/api/**', r => { const u = new URL(r.request().url());
    if (u.pathname === '/api/trains') return r.fulfill({ json: { Trains: trains } });
    if (u.pathname === '/api/schedule') return r.fulfill({ json: { departures: [{ epoch: T0 + 40*60000, trip: 'x', line: 'B', headsign: 'Largo' }] } });
    if (u.pathname === '/api/ride') return r.fulfill({ json: { minutes: 45 } });
    if (u.pathname === '/api/incidents') return r.fulfill({ json: { incidents: [] } });
    if (u.pathname === '/api/opm') return r.fulfill({ json: { normal: true, summary: 'Open' } });
    if (u.pathname === '/api/stations') return r.fulfill({ json: NET });
    r.fulfill({ json: { error: 'n/a' } }); });
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500);
  const v = await p.evaluate(() => ({ sub: sub.textContent, arrive: arrive.textContent, count: count.textContent, reach: reach.textContent,
    rows: [...rows.children].map(r => r.textContent.replace(/\s+/g, ' ').trim()), idle: app.classList.contains('idle') }));
  await ctx.close();
  return { v, errs };
}
let r = await open([tr('C04','Foggy Bottom',4), tr('C04','Foggy Bottom',16)]);
check('every train ends at Foggy Bottom: board still shows them', !r.v.idle && r.v.count === '8:04' && r.v.sub.startsWith('Blue Line to Foggy Bottom') && r.v.rows.length === 2 && r.v.rows.every(x => x.includes('Ends before Downtown Largo')) && !r.errs.length, r);
check('card says where it ends, no made-up arrival time', r.v.arrive === 'Ends at Foggy Bottom — doesn\'t reach Downtown Largo', r.v);
check('timetable trains to Largo are hidden and the reason given', !r.v.rows.some(x => x.includes('Scheduled')) && r.v.reach.startsWith('Trains are ending at Foggy Bottom, before Downtown Largo'), r.v);
r = await open([tr('C04','Foggy Bottom',3), tr('G05','Largo',9)]);
check('mixed: card picks the first train that reaches your stop; the short one stays listed', r.v.count === '8:09' && r.v.arrive === 'Arrives Downtown Largo about 8:54 AM' && r.v.rows[0].includes('Ends before') && r.v.rows[1].includes('8:09 → 8:54 AM'), r.v);
check('mixed: timetable still fills in', r.v.rows.some(x => x.includes('Scheduled')), r.v.rows);
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
