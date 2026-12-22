# Next Train — a Metrorail commute board

A small board that watches WMATA's real-time predictions for your own commute and shows the
next train, when it gets you to your stop, any disruptions on your line, the federal
operating status, and the weather for the ride.

### Your commute

The first time someone opens the board it asks for their commute: a **line**, then the
station they start from and the one they get off at in the **morning**, and the same for
the **evening** (by default, the morning trip in reverse). That's kept on their own phone
or computer — there are no accounts, and nothing about anyone is stored on the server — so
sharing the board is just sharing the link. Each person only ever sees their own two
trips. ⚙ → **Change my stations** brings the setup back.

Anyone who used the board before stations could be picked keeps the original commute,
Franconia-Springfield → Crystal City on the Blue Line, without seeing the setup.

A train counts if its line runs from your start to your stop and it's heading that way;
trains going the other way are left off. A train that ends before your stop — a short turn,
or every train during track work, such as Blue Line trains ending at Foggy Bottom — is still
shown, marked **Ends before** your stop, with no arrival time. The card prefers the first
train that does reach your stop; if none does, it shows the next one heading your way and
says where it ends. When every live train is ending short, the published timetable is
hidden, since it doesn't describe that day's service, and a line above the list says so.
Any line
that makes the trip counts: from Rosslyn to Metro Center, Orange and Silver trains are
shown alongside Blue, each with its own coloured pill. Transfers aren't covered — both
stations of a trip must be on the line you pick.

The board shows the morning trip until 11:59 AM and the evening trip from noon.
Tap **AM** or **PM** in the footer to check the other direction — useful for a late start
or an early departure. Your pick holds until the next noon or midnight, then the board goes
back to following the clock, so a board left open all day still flips to PM at noon.

### The look

A card at the top shows **the next train** in large type, with where it's going and how
many minutes away it is. It's blue, or grey when there are no trains on the board. Below
it, each upcoming train is a row: destination, time, minutes away, and a note — **Live**
(with the number of cars) or **Scheduled**; the train on the card is outlined. A chip in the header says whether the feed is Live,
Stale or down.

Light or dark follows your phone's or computer's own setting. ⚙ has a **Text size**
control — Small / Normal / Large / Extra large — that scales the card and the rows.

### Arrival times

Each train also shows when it gets you to your stop: the card says, for example, "Arrives
Crystal City about 8:39 AM", and each row reads "8:20 → 8:39 AM". It's the departure plus
WMATA's scheduled ride time between your two stations (`/api/ride`, cached for a week), so
a delay en route can make it a few minutes late.

### Disruptions

When WMATA reports an incident on your line — a delay, single tracking, a station closure — an
amber banner appears above the card with WMATA's own description and when it was last
updated, one per incident. Each shows two lines, with **More** to read the rest, and **×**
to hide it. A hidden alert stays hidden on that device until WMATA changes it, so a new or
updated notice always shows; the OPM line works the same way. It's checked every two minutes while the board is in view
(`/api/incidents`, which reads WMATA's rail incidents and keeps the full list for a
minute). With no incidents, or if the check fails for over ten minutes, the banner isn't
shown.

### Federal operating status

When OPM's status for the Washington, DC, area is anything other than a plain **Open** —
delayed arrival, unscheduled leave or telework, closed — it appears at the top of the
banner, with the date it applies to and a link to OPM's page. On a normal day nothing
shows. It comes from OPM's public status feed (`/api/opm`, free, no key), checked every 15
minutes while the board is in view; an answer over two hours old isn't shown.

### Weather

A strip under the card shows the forecast at the stop you're heading to, for when you'll
get there — temperature, conditions and chance of rain, e.g. "Cloudy when you arrive,
8:39 AM" — plus today's high and low there. Until the arrival time is known it uses the
departure time instead.

In the morning it also checks the station your evening trip starts from between 3 and 8 PM,
the window for the ride home. If rain or snow is 40% likely or more it adds a line such as "Rain likely around 5 PM
going home (70%) — bring an umbrella" ("possible" from 40%, "likely" from 60%). It comes from
[Open-Meteo](https://open-meteo.com/), which is free and needs no key or account, through
`/api/weather` (cached for 30 minutes). If it can't be reached, the strip just doesn't
show.

### How far ahead it shows

⚙ has a look-ahead window, default 60 minutes. WMATA's real-time API only predicts trains
it is actively tracking — usually 15–20 minutes out — so on its own it can't fill an
hour. Past that point the board fills in from WMATA's published timetable (`schedule.js`,
served at `/api/schedule`):

- Live predictions come first. Timetable trains are only added after the last live
  train, and never within a couple of minutes of one, so the same train doesn't show twice.
- Timetable rows are marked **Scheduled** where live ones say **Live**.
- If the only train left in the window is a timetable one, the card shows it and says
  "scheduled".

A line above the train list says what you're looking at: "live to 18 min, then timetable" when the
timetable is filling in, or "WMATA predicting 27 min out" when there's no timetable data
and live coverage stops short of your window.

The timetable needs your own WMATA key, and possibly a GTFS subscription as well (see
[The timetable](#the-timetable)). Until it's available that line says why
("no WMATA key set" or "timetable refused — GTFS subscription?") and the board shows live
predictions only.

The full timetable is a large download, so the Worker builds a small index for your two
stations and keeps it for 12 hours — in memory, and in a Workers KV namespace so it
survives restarts (see [Timetable storage](#timetable-storage)). The download happens
about twice a day. `/api/schedule/debug?station=C09` shows what it parsed and where it came
from (`"source": "memory"`, `"kv"` or `"wmata"`).

---

## 1. The API key

**You need your own WMATA key.** It's free and takes a few minutes. WMATA's old
shared demo key stopped working in October 2026, so without your own key the board shows
"No WMATA key set" and no trains.

1. Sign up at <https://developer.wmata.com/> and confirm your email.
2. Open the menu → **Products** → **Default Tier**, give the subscription any name
   (e.g. "Next Train") and **Subscribe**.
3. Menu → **Profile** → under **Subscriptions**, click **Show** next to **Primary key** and
   copy it. It's a 32-character string. Don't click **Regenerate** unless you mean to
   replace the key — that breaks the board until you update the secret below.
4. Cloudflare dashboard → **Workers & Pages** → **metro-widget** → **Settings** →
   **Variables and Secrets** → **Add**:
   - Type: **Secret**
   - Name: `WMATA_KEY`
   - Value: the key, with no spaces
5. Deploy if prompted, then reopen the app. The dot turns green and the status line reads
   "Live".

Keep the key out of the repo and the page source — it belongs only in that Cloudflare
secret, where the Worker reads it and the browser never sees it.

You don't have to do this on your work machine. Register from a phone or personal computer
and paste the key straight into the Cloudflare dashboard — it never touches the GFE.

If the board says **"WMATA rejected your WMATA_KEY"**, the secret doesn't match your key:
usually a stray space, the secondary key, or a key that was regenerated since. Open
`/api/trains?station=J03` on your site to see WMATA's exact reply.

Free tier limits: 10 calls/second, 50,000 calls/day. This widget polls at most every 20
seconds, and only while it's open — even left open around the clock that's under 5,000
calls a day. Plenty of headroom.

### The timetable

Filling the board past WMATA's 15–20 minute live horizon needs WMATA's timetable download
(GTFS), which may be a separate product from Default Tier. If the line above the train list says
"timetable refused — GTFS subscription?" after you've added your key, look under
**Products** for a GTFS product and subscribe to it with the same account. (With the key
from October 2026, Default Tier covered it.) `/api/schedule/debug?station=J03`
shows WMATA's exact answer. See [How far ahead it shows](#how-far-ahead-it-shows).

### No key set

Without a `WMATA_KEY` secret the Worker doesn't call WMATA at all: the board says
"No WMATA key set" with where to add it, and the line above the train list says the same.

---

## 2. Deploy on Cloudflare Workers

The site runs as a single **Cloudflare Worker**. `worker.js` answers the `/api/…` routes —
calling WMATA with the key it reads from a Cloudflare secret —
and hands every other request to the static files in the repo. Your key stays on the
server; on a static host like GitHub Pages it would have to sit in the page's JavaScript,
where anyone who views source could lift it.

`wrangler.jsonc` holds the whole configuration: the Worker's name (`metro-widget`), its
entry point (`worker.js`), the repo root as the static-asset directory, and the KV
namespace the timetable is stored in.
`.assetsignore` keeps the Worker source, config and README from being served as files.

### First deploy

1. Push this folder to a GitHub repo (private is fine).
2. Cloudflare dashboard → **Workers & Pages** → **Create** → **Workers** →
   **Import a repository**, and pick the repo.
3. Build settings:
   - Build command: *(leave empty — there's nothing to build)*
   - Deploy command: `npx wrangler deploy` (the default)
   - Root directory: `/`
4. Deploy. You'll get a URL like `https://metro-widget.<your-subdomain>.workers.dev`.
5. Add your WMATA key (see section 1): **Settings → Variables and Secrets → Add**, type
   **Secret**, name `WMATA_KEY`.

Verify the proxy by opening `https://<your-site>/api/trains?station=C09` — you should see
JSON with a `Trains` array. If you see an `error` field instead, it says what WMATA
objected to.

### After that

- **Every push to `main` deploys automatically.** The build shows up as the
  *Workers Builds: metro-widget* check on the commit.
- **Other branches get preview URLs.** Pull requests get a comment from Cloudflare with a
  commit preview and a branch preview link, so you can try a change before merging it.
- **Secrets aren't in the repo**, so they survive every deploy. Saving one in the
  dashboard applies it straight away; no push needed.

### Timetable storage

`wrangler.jsonc` binds a KV namespace as `TIMETABLE`
(`metro-widget-timetable`, created in this account in October 2026). It holds the built
timetable for each station, keyed on a short hash of your API key — never the key itself —
and each entry expires after 12 hours. The free plan's KV limits are far above what this
uses (a handful of writes a day).

Deploying to a different Cloudflare account? Create a namespace there (**Storage &
Databases → KV → Create**) and put its ID in `wrangler.jsonc`. Or delete the
`kv_namespaces` block: the Worker then keeps the timetable in memory only and downloads it
more often, but works the same.

---

## 3. Put it on your taskbar

**Microsoft Edge** (usually the path of least resistance on a government machine):

1. Open the site.
2. `⋯` menu → **Apps** → **Install this site as an app**.
3. Name it "Next Train". It opens in its own frameless window with no browser chrome.
4. Right-click the taskbar icon → **Pin to taskbar**.
5. Edge → `edge://apps` → your app → enable **Start app when I sign in** if you want it
   to launch itself every morning.

Chrome is the same idea: `⋮` → **Cast, save, and share** → **Install page as app**.

**If app installation is blocked by policy**, fall back to a desktop shortcut:

```
"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app="https://metro-widget.<your-subdomain>.workers.dev" --window-size=400,520 --window-position=1500,520
```

Adjust `--window-position` for your monitor — the numbers above put it near the bottom right
on a 1920×1080 display. Pin that shortcut to the taskbar.

To keep it on top of other windows, Edge/Chrome app windows don't do always-on-top natively.
The free [Microsoft PowerToys](https://github.com/microsoft/PowerToys) "Always on Top"
(`Win + Ctrl + T`) handles it if PowerToys is permitted on your build.

---

## 4. Using it

- **Share your commute:** ⚙ → **Share my commute** shows a QR code to scan with a phone's
  camera, the link itself (`…/?line=BL&from=J03&to=C09`), and Copy / Share buttons. The QR
  code is drawn on the device by the bundled `qrcode.js` (MIT, Kazuhiko Arase), so the
  link never goes to another service. Opening it fills in setup with that
  commute; nothing is saved until the person taps Start, and someone who already has a
  commute is asked before theirs is replaced.
- **Install as an app:** once the board is running, a card offers to install it. Android
  and desktop Chrome/Edge get an **Install** button; iPhone and iPad get the steps (Safari →
  Share → Add to Home Screen), since Safari has no install button for pages to use. ×
  puts the card away; ⚙ → **Install as an app** brings it back. It never shows inside the
  installed app. On iPhone, the Home Screen app keeps its own storage, so stations are
  picked once more there.
- After the one-time setup it starts on its own. Open the page (or launch the installed app)
  and it begins watching trains.
- It tracks trains whenever it's open — mornings show **AM**, afternoons and evenings show
  **PM**. Close it when you don't need it.
- "Keep screen awake" in ⚙ holds a phone's or tablet's screen on while the board is open.
- There are no alerts or sounds; the board is something to glance at.

### Call volume

The refresh setting in ⚙ is the *fastest* rate, used while a train is under five minutes
out. Otherwise it polls at half that.

When the board can't be seen — minimized, in a background tab, or the phone locked — it
stops calling WMATA altogether. Bringing it back into view refreshes immediately.

On errors it backs off — 2x, 4x, 8x the base interval, capped at five minutes — and the
status line tells you whether it's a rate limit or a dead connection.

---

## Usage numbers

The page loads [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/),
which counts page views and visitors by day, device and country — no cookies and no
per-person tracking, and nothing about anyone's stations or settings. See it in the
Cloudflare dashboard under **Analytics & Logs → Web Analytics**. The token in `index.html`
is public by design. Note it counts opens of the board, not how long it stays open.

---

## Things that may bite you on a government machine

- **The proxy may block `*.workers.dev` or `api.wmata.com`.** Test the `/api/trains` URL in a
  browser tab before building any habits around this.
- **Check your IT policy before deploying.** Standing up a personal web app and calling an
  external API from a GFE workstation is the kind of thing that's usually fine and
  occasionally very much not. Worth a quick read of your AUP or a note to your ISSO.

---

## Files

| File | Purpose |
|---|---|
| `index.html` | The entire widget — UI and logic, no dependencies |
| `worker.js` | Worker entry point: WMATA proxy (`/api/trains`, `/api/schedule`, `/api/stations`, ...) |
| `stations.js` | WMATA's station list — each line's stations in order, with locations (`/api/stations`), kept for a week |
| `tests/` | Automated tests (`node --test`); `tests/browser/` has the browser tests |
| `schedule.js` | WMATA's published timetable (`/api/schedule`), which fills the board past the live prediction horizon |
| `extras.js` | Ride time between your stations (`/api/ride`), the weather (`/api/weather`), incidents on a line (`/api/incidents`) and OPM's operating status (`/api/opm`) |
| `manifest.webmanifest` | Makes it installable as a taskbar app |
| `sw.js` | Service worker; required for installability, never caches train data |
| `qrcode.js` | QR code generator for the share screen (qrcode-generator 1.4.4, MIT), loaded only when that screen opens |
| `icon-192.png`, `icon-512.png` | App icons |

## Tests

```
node --test
```

Runs everything in `tests/` with Node's built-in test runner (Node 22 or newer, nothing
to install). They exercise the Worker and the timetable code against a fake WMATA and a
small WMATA-shaped GTFS file built on the fly: every route answers with and without a key,
WMATA failures are explained, made-up station codes are refused, the station list is built
in line order and cached, the timetable keeps only trips that reach your stop, and it is
fetched past Cloudflare's shared cache and stored per key.

### Browser tests

The board itself is tested in a real browser (Chromium, via Playwright) in
`tests/browser/`, with every `/api/` call faked: setup and shared commutes, which trains
count, trains ending short, alerts and dismissing them, OPM, weather and the umbrella
line, duplicate trains, and that a blocked analytics script changes nothing. They have
their own `package.json`, so the Worker build never installs a browser:

```
cd tests/browser
npm ci
npx playwright install chromium
npm test
```

GitHub runs both sets on every pull request and push to `main`
(`.github/workflows/test.yml`), alongside Cloudflare's build check.

## Stations and the server

Every route that takes a station checks it against the station list (`stations.js`), so a
made-up code is refused before anything is proxied or downloaded. The order of stations on
each line is written out in `stations.js`; names and locations come from WMATA's
`jStations` (one call), and the result is kept for a week in memory and in the `TIMETABLE`
KV namespace. WMATA's own line paths (`jLines`/`jPath`) aren't used: in December 2026 they
returned Blue as six stations and Orange as four. When a station opens, add its code to
each line it serves in `stations.js`. The timetable is indexed per pair of
stations and kept for 12 hours, so each distinct commute costs one GTFS download about
twice a day.

Everyone using the board shares your WMATA key. Each open board makes a call every 20–40
seconds and none while hidden, and people watching the same station share answers, so a
few minutes a day per person leaves plenty of room under WMATA's 50,000 calls a day.
