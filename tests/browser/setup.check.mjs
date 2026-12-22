// Commute setup: first visit, picking a line and stations, shared track, existing users.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const st = (code, name) => ({ code, name, lat: 38.9, lon: -77.1 });
const NET = { lines: [
  { code:'RD', name:'Red', stations:[st('A15','Shady Grove'), st('A01','Metro Center'), st('B11','Glenmont')] },
  { code:'BL', name:'Blue', stations:[st('J03','Franconia-Springfield'), st('C13','King St-Old Town'), st('C10','Ronald Reagan Washington National Airport'),
      st('C09','Crystal City'), st('C05','Rosslyn'), st('C04','Foggy Bottom-GWU'), st('C01','Metro Center'), st('G05','Downtown Largo')] },
  { code:'YL', name:'Yellow', stations:[st('C15','Huntington'), st('C13','King St-Old Town'), st('C09','Crystal City'), st('E01','Mt Vernon Sq 7th St-Convention Center')] },
  { code:'OR', name:'Orange', stations:[st('K08','Vienna/Fairfax-GMU'), st('K06','West Falls Church'), st('C05','Rosslyn'), st('C01','Metro Center'), st('D13','New Carrollton')] },
  { code:'GR', name:'Green', stations:[st('F11','Branch Ave'), st('E10','Greenbelt')] },
  { code:'SV', name:'Silver', stations:[st('N12','Ashburn'), st('C05','Rosslyn'), st('C01','Metro Center'), st('G05','Downtown Largo')] } ] };
const tr = (Line, DestinationCode, DestinationName, Min) => ({ Line, DestinationCode, DestinationName, Car:'8', Group:'1', Min:String(Min) });
const PRED = {
  J03: [tr('BL','G05','Largo',4), tr('BL','C10','Arlington Cem',7), tr('BL','G05','Largo',15)],
  K08: [tr('OR','D13','New Carrollton',3), tr('OR','D13','New Carrollton',11)],
  C01: [tr('OR','K08','Vienna',2), tr('SV','N12','Ashburn',4), tr('BL','J03','Franconia-Spfld',6), tr('OR','D13','New Carrollton',7), tr('OR','K06','W Falls Church',9), tr('RD','B11','Glenmont',3)],
  C05: [tr('BL','G05','Largo',2), tr('OR','D13','New Carrollton',4), tr('SV','G05','Largo',6), tr('OR','K08','Vienna',5), tr('SV','N12','Ashburn',8)],
};
const out = []; const check = (n, ok, d) => out.push([n, ok, d]);
async function open({ storage = {}, time = '08:00:00', shot, act }) {
  const T = new Date('2026-12-21T' + time).getTime();
  const ctx = await newContext(b, { viewport:{width:390,height:844}, deviceScaleFactor:2 }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  await p.clock.install({ time: T });
  const asked = [];
  await p.route('**/api/**', r => { const u = new URL(r.request().url()); asked.push(u.pathname + u.search);
    const q = k => u.searchParams.get(k);
    if (u.pathname === '/api/stations') return r.fulfill({ json: NET });
    if (u.pathname === '/api/trains') return r.fulfill({ json: { Trains: PRED[q('station')] || [] } });
    if (u.pathname === '/api/schedule') return r.fulfill({ json: { departures: [] } });
    if (u.pathname === '/api/ride') return r.fulfill({ json: { minutes: 12 } });
    if (u.pathname === '/api/incidents') return r.fulfill({ json: { line: q('line'), incidents: [] } });
    if (u.pathname === '/api/opm') return r.fulfill({ json: { normal: true, summary: 'Open' } });
    if (u.pathname === '/api/weather') return r.fulfill({ json: { place: 'Somewhere', today: { hi: 40, lo: 30, rain: 0, summary: 'Clear' }, hours: [] } });
    r.fulfill({ status: 404, body: '' }); });
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500);
  const settle = async () => { await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500); };
  const view = () => p.evaluate(() => ({ setup: setup.classList.contains('open'), cancelHidden: setupCancel.hidden, save: setupSave.textContent,
    route: route.textContent, dir: dir.textContent, sub: sub.textContent, arrive: arrive.textContent,
    rows: [...rows.children].map(r => r.textContent.replace(/\s+/g, ' ').trim()), empty: empty.textContent,
    lines: [...setupLines.children].map(x => x.textContent), err: setupErr.textContent }));
  const res = { p, ctx, errs, asked, view, settle };
  if (act) await act(res);
  return res;
}

// 1. A first-time visitor: setup, prefilled, Start only.
let r = await open({});
let v = await r.view();
check('first visit opens setup with Start and no Cancel', v.setup && v.cancelHidden && v.save === 'Start' && v.lines.join() === 'Red,Blue,Yellow,Orange,Green,Silver' && !r.errs.length, v);
check('nothing is fetched for trains before setup is done', !r.asked.some(a => a.startsWith('/api/trains')), r.asked);
// pick Orange, Vienna -> Metro Center, evening reverse
await r.p.click('button[data-line="OR"]');
const sel = await r.p.evaluate(() => ({ amFrom: amFrom.value, amTo: amTo.value, opts: [...amFrom.options].map(o => o.textContent), same: pmSame.checked }));
check('switching line lists that line\'s stations in order, ends preselected', sel.amFrom === 'K08' && sel.amTo === 'D13' && sel.opts[0] === 'Vienna/Fairfax-GMU' && sel.same, sel);
await r.p.selectOption('#amTo', 'C01');
await r.p.click('#setupSave'); await r.settle();
v = await r.view();
const saved = await r.p.evaluate(() => JSON.parse(localStorage.getItem('metro-widget-trip')));
check('Orange Vienna -> Metro Center: morning board', !v.setup && v.route === 'Vienna → Metro Center' && v.dir === 'Morning · Orange Line' && v.rows.length === 2 && v.sub.startsWith('Orange Line to New Carrollton') && v.arrive === 'Arrives Metro Center about 8:15 AM', v);
check('trip saved on the device, evening is the reverse', JSON.stringify(saved) === JSON.stringify({ line:'OR', am:{from:'K08',to:'C01'}, pm:{from:'C01',to:'K08'} }), saved);
check('asks for the right stations and line', r.asked.some(a => a === '/api/trains?station=K08') && r.asked.some(a => a.startsWith('/api/schedule?station=K08&to=C01')) &&
  r.asked.some(a => a === '/api/incidents?line=OR') && r.asked.some(a => a === '/api/weather?station=C01') && r.asked.some(a => a === '/api/ride?from=K08&to=C01'), r.asked);
await r.p.click('#legPm'); await r.settle();
v = await r.view();
check('evening Metro Center -> Vienna: westbound Orange only; the West Falls Church train marked short', v.dir === 'Evening · Orange Line' && v.rows.length === 2 && v.rows[0].includes('to Vienna') && v.rows[1].includes('Ends before Vienna') && v.sub.startsWith('Orange Line to Vienna'), v.rows);
await r.ctx.close();

// 2. Shared track: Rosslyn -> Metro Center on Blue also takes Orange and Silver.
r = await open({ storage: { 'metro-widget-trip': JSON.stringify({ line:'BL', am:{from:'C05',to:'C01'}, pm:{from:'C01',to:'C05'} }),
                            'metro-widget-net-v2': JSON.stringify({ ...NET, at: Date.now() }) } });
v = await r.view();
check('Rosslyn -> Metro Center: Blue, Orange and Silver eastbound, nothing westbound', !v.setup && v.rows.length === 3 &&
  v.rows[0].startsWith('BLto Largo') && v.rows[1].startsWith('ORto New Carrollton') && v.rows[2].startsWith('SVto Largo'), v.rows);
const pills = await r.p.evaluate(() => [...document.querySelectorAll('#rows .ln')].map(x => getComputedStyle(x).backgroundColor));
check('each row\'s pill takes its own line colour', new Set(pills).size === 3, pills);
await r.ctx.close();

// 3. Someone who used the board before: straight to the Blue Line board, short turn left off.
r = await open({ storage: { 'metro-widget-cfg': JSON.stringify({ poll: 20 }) } });
v = await r.view();
check('existing user: no setup, original Franconia -> Crystal City trip', !v.setup && v.route === 'Franconia → Crystal City' && v.dir === 'Morning · Blue Line' && !r.errs.length, v);
check('a train turning back at National Airport is shown, marked as ending before your stop', v.rows.length === 3 && v.rows[1].includes('to Arlington Cem') && v.rows[1].includes('Ends before Crystal City') && v.sub.startsWith('Blue Line to Largo · 3 min'), v);
// 4. Change my stations: cancel available; same-station error.
await r.p.click('#gearBtn'); await r.p.click('#changeTrip');
v = await r.view();
check('change stations from settings: Save and Cancel', v.setup && !v.cancelHidden && v.save === 'Save', v);
await r.p.uncheck('#pmSame');
const pmShown = await r.p.evaluate(() => !pmPick.hidden && pmFrom.value === 'C09' && pmTo.value === 'J03');
check('unticking reverse shows the evening picks, filled with the reverse', pmShown, pmShown);
await r.p.selectOption('#amTo', 'J03'); await r.p.click('#setupSave');
v = await r.view();
check('same start and finish is refused with a message', v.setup && v.err.includes('different station'), v);
await r.p.click('#setupCancel');
v = await r.view();
check('cancel keeps the old trip', !v.setup && v.route === 'Franconia → Crystal City', v);
await r.ctx.close();
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
