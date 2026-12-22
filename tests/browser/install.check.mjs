// Installing as an app: Android/desktop prompt, iPhone instructions, "Not now".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const T0 = new Date('2026-12-21T08:00:00').getTime();
const NET = { lines: [{ code:'BL', name:'Blue', stations:[{code:'J03',name:'Franconia-Springfield'},{code:'C09',name:'Crystal City'}] }] };
const MINE = { line:'BL', am:{from:'J03',to:'C09'}, pm:{from:'C09',to:'J03'} };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const out = []; const check = (n, ok, d) => out.push([n, ok, d]);

async function open({ trip = MINE, userAgent, standalone = false } = {}) {
  const ctx = await newContext(b, userAgent ? { userAgent } : {}); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(({ trip, n, standalone }) => {
    if (trip && !localStorage.getItem('metro-widget-trip')) {
      localStorage.setItem('metro-widget-trip', JSON.stringify(trip));
      localStorage.setItem('metro-widget-net-v2', JSON.stringify({ ...n, at: Date.now() }));
    }
    if (standalone) Object.defineProperty(navigator, 'standalone', { value: true });
  }, { trip, n: NET, standalone });
  await p.clock.install({ time: T0 });
  await p.route('**/api/**', r => r.fulfill({ json: { Trains: [], departures: [], incidents: [] } }));
  await p.route('**/api/stations*', r => r.fulfill({ json: NET }));
  await p.goto(srv.base + '/index.html');
  await p.clock.runFor(1500); await new Promise(r => setTimeout(r, 300)); await p.clock.runFor(1500);
  const view = () => p.evaluate(() => ({ card: !install.hidden, btn: !installBtn.hidden, how: installHow.textContent, again: !installAgain.hidden }));
  // What Chrome on Android does when the site can be installed.
  const offerInstall = () => p.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); });
  return { p, ctx, errs, view, offerInstall };
}

let r = await open();
let v = await r.view();
check('desktop browser without an install offer: no card', !v.card && !v.again, v);
await r.offerInstall();
v = await r.view();
check('when the browser offers install: card with an Install button', v.card && v.btn && v.how === 'Opens like an app from your home screen.' && v.again, v);
await r.p.click('#installBtn'); await new Promise(x => setTimeout(x, 100));
v = await r.view();
check('Install opens the browser\'s own prompt, then the card goes', await r.p.evaluate(() => window.__prompted === true) && !v.card && !r.errs.length, v);
await r.ctx.close();

r = await open({ userAgent: IPHONE });
v = await r.view();
check('iPhone: Add to Home Screen steps, no button', v.card && !v.btn && v.how.startsWith('In Safari, tap Share, then “Add to Home Screen”'), v);
await r.p.click('#installX');
v = await r.view();
check('× puts it away', !v.card, v);
await r.p.reload(); await r.p.clock.runFor(1500); await new Promise(x => setTimeout(x, 300)); await r.p.clock.runFor(1500);
v = await r.view();
check('and it stays away after reopening', !v.card && v.again, v);
await r.p.click('#gearBtn'); await r.p.click('#installAgain');
v = await r.view();
check('⚙ → Install as an app brings it back', v.card && !(await r.p.evaluate(() => settings.classList.contains('open'))), v);
await r.ctx.close();

r = await open({ userAgent: IPHONE, standalone: true });
v = await r.view();
check('inside the installed app: never shown', !v.card && !v.again, v);
await r.ctx.close();

r = await open({ userAgent: IPHONE, trip: null });
v = await r.view();
check('first visit: not shown over the setup screen', !v.card && await r.p.evaluate(() => setup.classList.contains('open')), v);
await r.ctx.close();

await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
