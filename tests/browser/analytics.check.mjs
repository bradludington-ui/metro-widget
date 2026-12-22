// Cloudflare Web Analytics loads, and the board works when it is blocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, newContext } from './helpers.mjs';
const srv = await startServer();
const b = await launch();
const out = [];
for (const blocked of [false, true]) {
  const ctx = await newContext(b); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let beacon = null;
  await p.route('https://static.cloudflareinsights.com/**', r => { beacon = r.request().url(); return blocked ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: '' }); });
  await p.route('**/api/**', r => r.fulfill({ json: { Trains: [], departures: [], incidents: [] } }));
  await p.route('**/api/stations*', r => r.fulfill({ json: { lines: [{ code:'BL', name:'Blue', stations:[{code:'J03',name:'Franconia-Springfield'},{code:'C09',name:'Crystal City'}] }] } }));
  await p.goto(srv.base + '/index.html'); await p.waitForTimeout(1500);
  const token = await p.evaluate(() => JSON.parse(document.querySelector('script[data-cf-beacon]').dataset.cfBeacon).token);
  const setupWorks = await p.evaluate(() => setup.classList.contains('open') && setupLines.children.length === 1);
  out.push([(blocked ? 'blocked analytics: ' : '') + 'beacon requested with the token, setup works, no page errors',
    beacon === 'https://static.cloudflareinsights.com/beacon.min.js' && token === '8df38d524af64eda801732d2729b9008' && setupWorks && !errs.length, { beacon, token, setupWorks, errs }]);
  await ctx.close();
}
await b.close();
await srv.close();
for (const [n, ok, d] of out) test(n, () => assert.ok(ok, JSON.stringify(d)));
