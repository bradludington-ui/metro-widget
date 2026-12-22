// Share links: ?line=..&from=..&to=.. opens setup with a commute filled in,
// and "Share my commute" builds that link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
// Read a QR code from a screenshot, as a phone camera would.
const readQr = buf => { const png = PNG.sync.read(buf); const q = jsQR(new Uint8ClampedArray(png.data), png.width, png.height); return q && q.data; };
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const st = (code, name) => ({ code, name, lat: 38.9, lon: -77.1 });
const NET = { lines: [
  { code:'BL', name:'Blue', stations:[st('J03','Franconia-Springfield'), st('C13','King St-Old Town'), st('C09','Crystal City'), st('C05','Rosslyn'), st('C01','Metro Center'), st('G05','Downtown Largo')] },
  { code:'OR', name:'Orange', stations:[st('K08','Vienna/Fairfax-GMU'), st('C05','Rosslyn'), st('C01','Metro Center'), st('D13','New Carrollton')] } ] };
const MINE = { line:'BL', am:{from:'J03',to:'C09'}, pm:{from:'C09',to:'J03'} };
const out = []; const check = (n, ok, d) => out.push([n, ok, d]);

async function open(query, { trip = null } = {}) {
  const ctx = await newContext(b); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(({ trip, n }) => {
    if (trip && !localStorage.getItem('metro-widget-trip')) {
      localStorage.setItem('metro-widget-trip', JSON.stringify(trip));
      localStorage.setItem('metro-widget-net-v2', JSON.stringify({ ...n, at: Date.now() }));
    }
    // No share sheet in a headless browser; record what would be copied.
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__copied = t; return Promise.resolve(); } }, configurable: true });
  }, { trip, n: NET });
  await p.clock.install({ time: T0 });
  await p.route('**/api/**', r => r.fulfill({ json: { Trains: [], departures: [], incidents: [] } }));
  await p.route('**/api/stations*', r => r.fulfill({ json: NET }));
  await p.goto(srv.base + '/index.html' + query);
  await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500);
  const view = () => p.evaluate(() => ({ setup: setup.classList.contains('open'), cancelHidden: setupCancel.hidden, save: setupSave.textContent,
    shared: setupShared.textContent, line: [...setupLines.querySelectorAll('[aria-pressed=true]')].map(x => x.dataset.line).join(),
    amFrom: amFrom.value, amTo: amTo.value, pmSame: pmSame.checked, pmFrom: pmFrom.value, pmTo: pmTo.value,
    search: location.search, route: route.textContent, trip: JSON.parse(localStorage.getItem('metro-widget-trip')) }));
  return { p, ctx, errs, view };
}

// 1. Someone new opens a shared Orange Line commute.
let r = await open('?line=OR&from=K08&to=C01');
let v = await r.view();
check('new visitor: setup opens filled in with the shared commute, Start only', v.setup && v.cancelHidden && v.save === 'Start' &&
  v.line === 'OR' && v.amFrom === 'K08' && v.amTo === 'C01' && v.pmSame && v.shared.startsWith('Someone shared their commute') && !r.errs.length, v);
check('the commute is taken out of the address', v.search === '', v.search);
check('nothing is saved before Start', v.trip === null, v.trip);
await r.p.click('#setupSave'); await r.p.clock.runFor(1500);
v = await r.view();
check('Start saves the shared commute and runs the board', !v.setup && v.route === 'Vienna → Metro Center' &&
  JSON.stringify(v.trip) === JSON.stringify({ line:'OR', am:{from:'K08',to:'C01'}, pm:{from:'C01',to:'K08'} }), v);
await r.ctx.close();

// 2. Someone who already has a commute opens a link: asked, never overwritten.
r = await open('?line=OR&from=K08&to=C01', { trip: MINE });
v = await r.view();
check('existing rider: setup opens over their running board, with Save and Cancel', v.setup && !v.cancelHidden && v.save === 'Save' &&
  v.line === 'OR' && v.route === 'Franconia → Crystal City', v);
await r.p.click('#setupCancel');
v = await r.view();
check('Cancel keeps their own commute', !v.setup && JSON.stringify(v.trip) === JSON.stringify(MINE) && v.route === 'Franconia → Crystal City', v);
await r.p.reload(); await r.p.clock.runFor(1500); await new Promise(x => setTimeout(x, 300)); await r.p.clock.runFor(1500);
v = await r.view();
check('reloading afterwards doesn\'t offer the link again', !v.setup && v.route === 'Franconia → Crystal City', v);
await r.ctx.close();

// 3. The share screen: QR code, link, Copy.
r = await open('', { trip: MINE });
await r.p.click('#gearBtn'); await r.p.click('#shareTrip');
await r.p.waitForSelector('#shareQr svg');
const link = srv.base + '/index.html?line=BL&from=J03&to=C09';
let sv = await r.p.evaluate(() => ({ open: sharePanel.classList.contains('open'), url: shareUrl.textContent, what: shareWhat.textContent,
  sendHidden: shareSend.hidden, settings: settings.classList.contains('open') }));
check('Share my commute opens the share screen with the link and what it is', sv.open && !sv.settings && sv.url === link &&
  sv.what === 'Blue Line · Franconia → Crystal City and back' && sv.sendHidden, sv);
const scanned = readQr(await r.p.locator('#shareQr').screenshot());
check('the QR code scans to exactly that link', scanned === link, scanned);
await r.p.click('#shareCopy'); await new Promise(x => setTimeout(x, 100));
let copied = await r.p.evaluate(() => [window.__copied, shareCopy.textContent]);
check('Copy link copies it', copied[0] === link && copied[1] === 'Link copied', copied);
await r.p.click('#shareDone');
check('Done closes the share screen', !(await r.p.evaluate(() => sharePanel.classList.contains('open'))), '');
await r.ctx.close();
const CUSTOM = { line:'BL', am:{from:'J03',to:'C09'}, pm:{from:'C05',to:'C13'} };
r = await open('', { trip: CUSTOM });
await r.p.click('#gearBtn'); await r.p.click('#shareTrip'); await r.p.waitForSelector('#shareQr svg');
sv = await r.p.evaluate(() => ({ url: shareUrl.textContent, what: shareWhat.textContent }));
const customLink = srv.base + '/index.html?line=BL&from=J03&to=C09&pmFrom=C05&pmTo=C13';
check('a different evening trip is included in the link and the QR code', sv.url === customLink &&
  sv.what === 'Blue Line · Franconia → Crystal City · evening Rosslyn → King St' && readQr(await r.p.locator('#shareQr').screenshot()) === customLink, sv);
await r.ctx.close();
r = await open('?line=BL&from=J03&to=C09&pmFrom=C05&pmTo=C13');
v = await r.view();
check('opening that link fills in the evening trip too', v.setup && !v.pmSame && v.pmFrom === 'C05' && v.pmTo === 'C13', v);
await r.ctx.close();

// 4. A broken link is ignored.
r = await open('?line=BL&from=J03&to=J03', { trip: MINE });
v = await r.view();
check('a link with the same start and finish is ignored', !v.setup && v.route === 'Franconia → Crystal City' && !r.errs.length, v);
await r.ctx.close();

await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
