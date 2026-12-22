// Weather at your stop, duplicate trains, and the timetable note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const st = (code, name) => ({ code, name, lat: 38.9, lon: -77.1 });
const NET = { lines: [ { code:'BL', name:'Blue', stations:[st('J03','Franconia-Springfield'), st('C13','King St-Old Town'), st('C09','Crystal City'), st('C04','Foggy Bottom-GWU'), st('G05','Downtown Largo')] } ] };
const tr = (DestinationCode, DestinationName, Min) => ({ Line:'BL', DestinationCode, DestinationName, Car:'8', Group:'1', Min:String(Min) });
const wx = place => ({ place, today:{hi: place === 'Crystal City' ? 50 : 40, lo:30, rain:0, summary:'Clear'},
  hours: Array.from({length:18},(_,i)=>({ at:T0+(i-1)*3600000, temp: (place === 'Crystal City' ? 60 : 20) + i, rain:0, summary: place === 'Crystal City' ? 'Sunny-ish' : 'Frosty' })) });
const out = []; const check = (n, ok, d) => out.push([n, ok, d]);
async function open({ trains, sched = [], ride = 19, leg }) {
  const ctx = await newContext(b, { viewport:{width:390,height:844} }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(n => { localStorage.setItem('metro-widget-trip', JSON.stringify({ line:'BL', am:{from:'J03',to:'C09'}, pm:{from:'C09',to:'J03'} }));
    localStorage.setItem('metro-widget-net-v2', JSON.stringify({ ...n, at: Date.now() })); }, NET);
  await p.clock.install({ time: T0 });
  const asked = [];
  await p.route('**/api/**', r => { const u = new URL(r.request().url()); asked.push(u.pathname + u.search);
    if (u.pathname === '/api/trains') return r.fulfill({ json: { Trains: trains } });
    if (u.pathname === '/api/schedule') return r.fulfill({ json: { departures: sched } });
    if (u.pathname === '/api/ride') return r.fulfill({ json: ride ? { minutes: ride } : { error: 'x' } });
    if (u.pathname === '/api/weather') return r.fulfill({ json: wx(u.searchParams.get('station') === 'C09' ? 'Crystal City' : 'Franconia') });
    if (u.pathname === '/api/stations') return r.fulfill({ json: NET });
    r.fulfill({ json: { incidents: [], normal: true, summary: 'Open' } }); });
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500);
  if (leg) { await p.click(leg); await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500); }
  const v = await p.evaluate(() => ({ rows: [...rows.children].map(r => r.textContent.replace(/\s+/g, ' ').trim()), reach: reach.textContent,
    wxTemp: wxTemp.textContent, wxNow: wxNow.textContent, wxDay: wxDay.textContent }));
  await ctx.close();
  return { v, errs, asked };
}
let r = await open({ trains: [tr('C04','Foggy Bottom',29), tr('C04','Foggy Bottom',29), tr('C04','Foggy Bottom',40)] });
check('a train WMATA lists twice shows once', r.v.rows.length === 2 && r.v.rows[0].includes('8:29') && r.v.rows[1].includes('8:40') && !r.errs.length, r.v.rows);
r = await open({ trains: [], sched: [{ epoch: T0 + 15*60000, trip:'a', line:'B', headsign:'Largo' }] });
check('no live trains: "No live trains yet — timetable shown"', r.v.reach === 'No live trains yet — timetable shown' && r.v.rows.length === 1, r.v);
r = await open({ trains: [tr('G05','Largo',4)], sched: [{ epoch: T0 + 30*60000, trip:'a', line:'B', headsign:'Largo' }] });
check('with live trains: "live to N min, then timetable" unchanged', r.v.reach === 'live to 4 min, then timetable', r.v.reach);
r = await open({ trains: [tr('G05','Largo',6)] });
check('morning weather is Crystal City at arrival (8:06 + 19 = 8:25)', r.v.wxNow === 'Sunny-ish when you arrive, 8:25 AM' && r.v.wxDay.startsWith('Crystal City today') && r.v.wxTemp === '61°', r.v);
check('morning asks for Crystal City weather only', r.asked.some(a => a === '/api/weather?station=C09') && !r.asked.some(a => a === '/api/weather?station=J03'), r.asked.filter(a => a.includes('weather')));
r = await open({ trains: [{ ...tr('J03','Franconia-Spfld',5) }], leg: '#legPm' });
check('evening weather is Franconia at arrival', r.v.wxNow.startsWith('Frosty when you arrive') && r.v.wxDay.startsWith('Franconia today'), r.v);
r = await open({ trains: [tr('G05','Largo',6)], ride: 0 });
check('no ride time yet: weather at departure, says "at"', r.v.wxNow === 'Sunny-ish at 8:06 AM', r.v);
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
