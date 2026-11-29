// Hämtar dina aktiviteter från Strava och sparar dem i data/activities.json.
//
// Steg:
// 1. Byt refresh token mot en färsk åtkomstnyckel (gäller ca 6 timmar).
// 2. Hämta aktiviteter:
//    - Vanligt läge: bara den senaste veckan, som slås ihop med det vi redan har.
//    - Fullt läge (--full): allt från början.
// 3. Ta bort platsdata ur aktivitetslistan. Löprutterna sparas för sig i data/routes.json.
// 4. Spara som JSON, nyaste först.
//
// Kör med:  npm run fetch            (senaste veckan)
//           npm run fetch -- --full  (allt)

import fs from "node:fs";

const ENV_FILE = ".env";
const OUT_FILE = "data/activities.json";

// Lokalt läser vi .env. I GitHub Actions (senare) kommer värdena från GitHub Secrets.
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env;

if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
  console.error("Saknar Strava-nycklar i .env. Har du kört `npm run auth`?");
  process.exit(1);
}

// Strava kan byta refresh token när vi förnyar, så vi håller den aktuella här
let refreshToken = STRAVA_REFRESH_TOKEN;

// Ibland hänger ett enskilt anrop till Strava utan att svara. Därför får varje
// anrop högst 60 sekunder, och vid nätfel försöker vi igen (max 3 gånger till).
async function stravaFetch(url, options = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      if (attempt > 3) throw err;
      const why = err.name === "TimeoutError" ? "svarade inte på 60 s" : err.message;
      console.log(`Strava ${why} – försöker igen (${attempt}/3) om ${attempt * 10} s`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
    }
  }
}

// 1. Hämta en färsk åtkomstnyckel
async function getAccessToken() {
  const response = await stravaFetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error("Kunde inte förnya token: " + JSON.stringify(data));

  // Strava kan ibland ge en ny refresh token. Spara den i så fall lokalt.
  if (data.refresh_token !== refreshToken) {
    refreshToken = data.refresh_token;
    if (fs.existsSync(ENV_FILE)) {
      const env = fs.readFileSync(ENV_FILE, "utf8")
        .replace(/^STRAVA_REFRESH_TOKEN=.*$/m, `STRAVA_REFRESH_TOKEN=${data.refresh_token}`);
      fs.writeFileSync(ENV_FILE, env);
      console.log("Ny refresh token sparad i .env");
    } else {
      // I GitHub Actions kan vi inte spara den. Gamla nyckeln slutar snart gälla.
      console.log("::warning::Strava har gett en ny refresh token. Kör `npm run auth` lokalt och uppdatera GitHub Secret STRAVA_REFRESH_TOKEN.");
    }
  }
  return data.access_token;
}

// Strava tillåter ca 100 anrop per kvart. Om vi slår i taket väntar vi till nästa kvart.
function waitForNextQuarter() {
  const ms = 15 * 60 * 1000;
  const waitMs = ms - (Date.now() % ms) + 10_000;
  console.log(`Stravas gräns nådd – väntar ${Math.ceil(waitMs / 60000)} min...`);
  return new Promise((resolve) => setTimeout(resolve, waitMs));
}

// Ett anrop till Strava. Väntar automatiskt om vi har nått gränsen.
// Svarar med { ok, status, data }.
// Åtkomstnyckeln gäller bara ca 6 timmar. Efter långa väntetider kan den ha
// gått ut – då hämtar vi en ny och sparar den här.
let renewedToken = null;

async function getActivities(accessToken, params) {
  const url = "https://www.strava.com/api/v3/athlete/activities?" + new URLSearchParams(params);
  let renewed = false;
  while (true) {
    const token = renewedToken ?? accessToken;
    const response = await stravaFetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 429) {
      await waitForNextQuarter();
      continue;
    }
    if (response.status === 401 && !renewed) {
      console.log("Åtkomstnyckeln har gått ut – hämtar en ny");
      renewedToken = await getAccessToken();
      renewed = true;
      continue;
    }
    const data = response.ok ? await response.json() : await response.text();
    return { ok: response.ok, status: response.status, data };
  }
}

const toSeconds = (isoDate) => Math.floor(new Date(isoDate).getTime() / 1000);
const toDate = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

// 2. Hämta alla aktiviteter.
// Vi går bakåt i tiden: "ge mig aktiviteter före den äldsta jag redan har".
//
// Vissa gamla aktiviteter är trasiga hos Strava, och då misslyckas hela anropet.
// - Först provar vi mindre grupper (200 → 50 → 10 → 1).
// - Går inte ens en enda att hämta hoppar vi bakåt i allt större kliv
//   (1 min, 2 min, 4 min ...) tills det fungerar igen.
// - Efteråt fyller vi i luckan vi hoppade över, men från andra hållet
//   (äldst först), så att vi bara missar själva den trasiga aktiviteten.
async function fetchAllActivities(accessToken) {
  const sizes = [200, 50, 10, 1];
  let sizeIndex = 0;
  let fetchedAtSmallSize = 0;
  const byId = new Map();
  const skippedGaps = [];
  let before = Math.floor(Date.now() / 1000) + 86400; // från och med i morgon

  while (true) {
    const result = await getActivities(accessToken, { per_page: sizes[sizeIndex], before });

    if (result.status === 404 || result.status >= 500) {
      if (sizeIndex < sizes.length - 1) {
        sizeIndex++; // prova en mindre grupp
        continue;
      }
      // Hoppa bakåt i allt större kliv tills vi kommer förbi den trasiga aktiviteten
      const gapEnd = before;
      let step = 60;
      let found = null;
      while (!found) {
        before = gapEnd - step;
        const retry = await getActivities(accessToken, { per_page: 1, before });
        if (retry.ok) found = retry;
        else if (retry.status === 404 || retry.status >= 500) step *= 2;
        else throw new Error(`Strava svarade ${retry.status}: ${retry.data}`);
      }
      skippedGaps.push({ after: before, before: gapEnd });
      console.log(`Hoppade över trasigt ställe mellan ${toDate(before)} och ${toDate(gapEnd)}`);
      if (found.data.length === 0) break; // inget äldre finns
      continue; // fortsätt bakåt från nya `before`
    }

    if (!result.ok) throw new Error(`Strava svarade ${result.status}: ${result.data}`);

    const batch = result.data;
    if (batch.length === 0) break;
    for (const activity of batch) byId.set(activity.id, activity);

    // Svaret är sorterat nyast först, så sista aktiviteten är den äldsta
    before = toSeconds(batch.at(-1).start_date);

    // När vi har tagit oss förbi det krångliga stället går vi tillbaka till stora grupper
    if (sizeIndex > 0) {
      fetchedAtSmallSize += batch.length;
      if (fetchedAtSmallSize >= 200) {
        sizeIndex = 0;
        fetchedAtSmallSize = 0;
      }
    }
    console.log(`Hämtat ${byId.size} aktiviteter (tillbaka till ${toDate(before)})`);
  }

  // Fyll i luckorna från det äldre hållet. Med `after` ger Strava äldst först.
  for (const gap of skippedGaps) {
    let after = gap.after;
    let recovered = 0;
    while (true) {
      const result = await getActivities(accessToken, { per_page: 1, after, before: gap.before });
      if (!result.ok || result.data.length === 0) break; // trasig aktivitet nådd, eller luckan slut
      const activity = result.data[0];
      if (byId.has(activity.id)) break;
      byId.set(activity.id, activity);
      recovered++;
      after = toSeconds(activity.start_date);
    }
    console.log(`Lucka ${toDate(gap.after)}–${toDate(gap.before)}: räddade ${recovered} aktiviteter`);
  }

  return { activities: [...byId.values()], skippedGaps };
}

// 3. Ta bort platsdata ur aktivitetslistan (rutterna sparas separat, se steg 5)
function removeLocation(activity) {
  const { map, start_latlng, end_latlng, ...rest } = activity;
  return rest;
}

// 2b. Hämta bara de senaste dagarna (vanligt läge).
// Vi tar en vecka bakåt från senaste passet vi har, så att ändringar du gjort
// i Strava (namn, distans, raderade pass) också kommer med.
const RECENT_DAYS = 7;

async function fetchRecentActivities(accessToken, existing) {
  const newest = existing[0]?.start_date;
  const after = toSeconds(newest) - RECENT_DAYS * 86400;
  const recent = [];
  for (let page = 1; ; page++) {
    const result = await getActivities(accessToken, { per_page: 200, page, after });
    if (!result.ok) throw new Error(`Strava svarade ${result.status}: ${result.data}`);
    if (result.data.length === 0) break;
    recent.push(...result.data);
  }
  console.log(`Hämtade ${recent.length} aktiviteter sedan ${toDate(after)}`);

  // Behåll allt äldre än `after`, ersätt resten med det Strava har nu
  const older = existing.filter((a) => toSeconds(a.start_date) <= after);
  return [...older, ...recent];
}

const fullMode = process.argv.includes("--full") || !fs.existsSync(OUT_FILE);
const accessToken = await getAccessToken();

let raw;
let skippedGaps = [];
if (fullMode) {
  console.log("Fullt läge: hämtar alla aktiviteter");
  ({ activities: raw, skippedGaps } = await fetchAllActivities(accessToken));
} else {
  const existing = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
  raw = await fetchRecentActivities(accessToken, existing);
}

const activities = raw
  .map(removeLocation)
  .sort((a, b) => b.start_date.localeCompare(a.start_date));

fs.mkdirSync("data", { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(activities, null, 2) + "\n");
console.log(`\n✅ Sparade ${activities.length} aktiviteter i ${OUT_FILE}`);

// 5. Löprutter till heatmapen, sparade för sig i data/routes.json.
// Stravas "summary_polyline" är en förenklad rutt, packad som en kort textsträng.
// Pass vi inte har rutt för den här gången (äldre pass i vanligt läge) behåller
// sin gamla rutt, och pass som inte finns längre tas bort.
const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];
const ROUTES_FILE = "data/routes.json";
const routes = fs.existsSync(ROUTES_FILE) ? JSON.parse(fs.readFileSync(ROUTES_FILE, "utf8")) : {};
for (const a of raw) {
  const polyline = a.map?.summary_polyline;
  if (RUN_TYPES.includes(a.sport_type) && polyline) routes[a.id] = polyline;
}
const runIds = new Set(activities.filter((a) => RUN_TYPES.includes(a.sport_type)).map((a) => String(a.id)));
const routeLines = Object.entries(routes)
  .filter(([id]) => runIds.has(id))
  .sort(([a], [b]) => Number(b) - Number(a))
  .map(([id, p]) => `  ${JSON.stringify(id)}: ${JSON.stringify(p)}`);
fs.writeFileSync(ROUTES_FILE, `{\n${routeLines.join(",\n")}\n}\n`);
console.log(`✅ Sparade ${routeLines.length} löprutter i ${ROUTES_FILE}`);
if (skippedGaps.length > 0) {
  console.log(`⚠️  ${skippedGaps.length} trasiga ställen hos Strava hoppades över (se ovan).`);
}
