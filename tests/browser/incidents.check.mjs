// Disruption banner: order, escaping and refresh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const train = m => ({ Line:'BL', Car:'8', DestinationName:'Largo', DestinationCode:'G05', Group:'1', Min:String(m) });
const wx = { place:'Franconia', today:{hi:41,lo:29,rain:10,summary:'Partly cloudy'}, hours:Array.from({length:18},(_,i)=>({at:T0+(i-1)*3600000,temp:30+i,rain:5,summary:'Partly cloudy'})) };
const INC = [
  { id:'C', type:'Alert', text:'Blue Line: Trains single tracking between Van Dorn St and Franconia-Springfield due to track maintenance.', updated:'2026-12-21T07:55:00' },
  { id:'A', type:'Delay', text:'Blue/Orange/Silver Line: Expect delays due to a disabled train at <b>Rosslyn</b>.', updated:'2026-12-21T07:40:00' } ];
const out = [];
async function open(incidents, scheme, shot) {
  const ctx = await newContext(b, { viewport:{width:390,height:844}, deviceScaleFactor:2, colorScheme: scheme }); const p = await ctx.newPage();
  const errs=[]; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({ time: T0 });
  await p.route('**/api/stations*', r => r.fulfill({ json: { lines: [{ code:'BL', name:'Blue', stations: ['J03','C13','C10','C09','C05','C01','G05'].map((code, i) => ({ code, name: ['Franconia-Springfield','King St-Old Town','Ronald Reagan Washington National Airport','Crystal City','Rosslyn','Metro Center','Downtown Largo'][i], lat: 38.8, lon: -77.1 })) }] } }));
  await p.addInitScript(() => localStorage.setItem('metro-widget-cfg', '{}'));
  let asked = 0;
  await p.route('**/api/trains*', r => r.fulfill({ json:{ Trains:[train(6), train(17)] } }));
  await p.route('**/api/schedule*', r => r.fulfill({ json:{ departures: [] } }));
  await p.route('**/api/ride*', r => r.fulfill({ json:{ minutes: 19 } }));
  await p.route('**/api/weather*', r => r.fulfill({ json: wx }));
  await p.route('**/api/incidents*', r => { asked++; r.fulfill({ json: incidents }); });
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(3000); await new Promise(r=>setTimeout(r,200)); await p.clock.runFor(1000);
  const v = await p.evaluate(() => ({ hidden: alerts.hidden, ps: [...alerts.querySelectorAll('.alert')].map(x => x.textContent), html: alerts.innerHTML }));
  return { p, ctx, v, errs, asked: () => asked };
}
let r = await open({ line:'BL', incidents: INC }, 'light');
out.push(['banner shows both incidents, newest first, with type and time', !r.v.hidden && r.v.ps.length === 2 && r.v.ps[0].startsWith('Alert: Blue Line: Trains single tracking') && r.v.ps[0].includes('Updated 7:55 AM') && r.v.ps[1].startsWith('Delay:') && !r.errs.length, r.v]);
out.push(['feed text is escaped', !r.v.html.includes('<b>Rosslyn') && r.v.ps[1].includes('<b>Rosslyn</b>'), r.v.html]);
await r.p.clock.runFor(125000); await new Promise(x=>setTimeout(x,200));
out.push(['re-asks about every two minutes', r.asked() === 2, r.asked()]);
await r.ctx.close();
r = await open({ line:'BL', incidents: INC }, 'dark'); await r.ctx.close();
r = await open({ line:'BL', incidents: [] }, 'light');
out.push(['no incidents: no banner', r.v.hidden && !r.errs.length, r.v]); await r.ctx.close();
r = await open({ error: 'No WMATA key set.', noKey: true }, 'light');
out.push(['error reply: no banner, no page error', r.v.hidden && !r.errs.length, r]); await r.ctx.close();
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
