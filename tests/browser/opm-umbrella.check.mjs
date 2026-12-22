// OPM operating status and the ride-home umbrella line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const day = '2026-12-21';
const train = m => ({ Line:'BL', Car:'8', DestinationName:'Largo', DestinationCode:'G05', Group:'1', Min:String(m) });
const trainPm = m => ({ Line:'BL', Car:'8', DestinationName:'Franconia-Springfield', DestinationCode:'J03', Group:'2', Min:String(m) });
const wx = (T0, place, eveRain, eveSummary) => ({ place, today:{hi:41,lo:29,rain:eveRain,summary:'Cloudy'},
  hours: Array.from({length:18},(_,i)=>{ const at = T0+(i-1)*3600000; const h = new Date(at).getHours();
    const eve = h >= 15 && h < 20; return { at, temp:30+i, rain: eve ? (h === 17 ? eveRain : eveRain - 10) : 5, summary: eve ? eveSummary : 'Cloudy' }; }) });
const DELAY = { normal:false, summary:'Open - 2 hours Delayed Arrival', message:'Federal agencies in the Washington, DC, area are OPEN under 2 hours DELAYED ARRIVAL.',
  appliesTo:'Monday, December 21, 2026', url:'https://www.opm.gov/policy-data-oversight/snow-dismissal-procedures/current-status/' };
const OPEN = { ...DELAY, normal:true, summary:'Open', message:'Federal agencies in the Washington, DC, area are OPEN.' };
const out = [];
async function open({ time, opm, eveRain = 70, eveSummary = 'Rain', pm = false, shot }) {
  const T0 = new Date(day + 'T' + time).getTime();
  const ctx = await newContext(b, { viewport:{width:390,height:844}, deviceScaleFactor:2 }); const p = await ctx.newPage();
  const errs=[]; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({ time: T0 });
  await p.route('**/api/stations*', r => r.fulfill({ json: { lines: [{ code:'BL', name:'Blue', stations: ['J03','C13','C10','C09','C05','C01','G05'].map((code, i) => ({ code, name: ['Franconia-Springfield','King St-Old Town','Ronald Reagan Washington National Airport','Crystal City','Rosslyn','Metro Center','Downtown Largo'][i], lat: 38.8, lon: -77.1 })) }] } }));
  await p.addInitScript(() => localStorage.setItem('metro-widget-cfg', '{}'));
  const asked = [];
  await p.route('**/api/trains*', r => r.fulfill({ json:{ Trains: pm ? [trainPm(6)] : [train(6), train(17)] } }));
  await p.route('**/api/schedule*', r => r.fulfill({ json:{ departures: [] } }));
  await p.route('**/api/ride*', r => r.fulfill({ json:{ minutes: 19 } }));
  await p.route('**/api/incidents*', r => r.fulfill({ json:{ line:'BL', incidents: [] } }));
  await p.route('**/api/opm*', r => r.fulfill({ json: opm }));
  await p.route('**/api/weather*', r => { const st = new URL(r.request().url()).searchParams.get('station'); asked.push(st);
    r.fulfill({ json: st === 'C09' ? wx(T0, 'Crystal City', eveRain, eveSummary) : wx(T0, 'Franconia', 10, 'Cloudy') }); });
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(3000); await new Promise(r=>setTimeout(r,250)); await p.clock.runFor(1000);
  const v = await p.evaluate(() => ({ alertsHidden: alerts.hidden, alerts: [...alerts.querySelectorAll('.alert')].map(x=>x.textContent),
    link: alerts.querySelector('a') && alerts.querySelector('a').href, home: wxHome.textContent, leg: S.legId }));
  await ctx.close();
  return { v, errs, asked };
}
let r = await open({ time:'07:00:00', opm: DELAY });
out.push(['OPM delayed arrival shows, with details link', !r.v.alertsHidden && r.v.alerts[0].startsWith('OPM: Open - 2 hours Delayed Arrival') && r.v.alerts[0].includes('Applies to Monday, December 21, 2026') && r.v.link.startsWith('https://www.opm.gov/') && !r.errs.length, r]);
out.push(['morning: umbrella line for the 5 PM ride home; only Crystal City asked (destination = evening start)', r.v.home === 'Rain likely around 5 PM going home (70%) — bring an umbrella.' && r.asked.includes('C09') && !r.asked.includes('J03'), r]);
r = await open({ time:'07:00:00', opm: OPEN });
out.push(['plain Open: no OPM banner', r.v.alertsHidden && !r.errs.length, r.v]);
r = await open({ time:'07:00:00', opm: OPEN, eveRain: 30 });
out.push(['30% evening rain: no umbrella line', r.v.home === '', r.v]);
r = await open({ time:'07:00:00', opm: OPEN, eveRain: 50, eveSummary: 'Light snow' });
out.push(['snow wording, "possible" at 50%', r.v.home === 'Snow possible around 5 PM going home (50%).', r.v]);
r = await open({ time:'13:00:00', opm: OPEN, pm: true });
out.push(['evening board: no umbrella line', r.v.leg === 'pm' && r.v.home === '' && !r.errs.length, r.v]);
r = await open({ time:'07:00:00', opm: { error: 'OPM returned 503' } });
out.push(['OPM error: no banner, no page error', r.v.alertsHidden && !r.errs.length, r]);
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
