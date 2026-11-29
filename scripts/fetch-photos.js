// Hämtar bilderna från dina senaste pass på Strava till data/photos.json (för Galleri).
//
// Vi tar passen med foton, nyast först, tills vi har minst 36 bilder.
// Pass som redan hämtats frågas inte igen, så en vanlig körning kostar
// bara ett par anrop (för nya pass med foton).
//
// Kör med:  npm run fetch-photos   (kör `npm run fetch` först)
//
// Format: { "passets id": ["bildlänk", ...], ... }

import fs from "node:fs";

const ENV_FILE = ".env";
const ACTIVITIES_FILE = "data/activities.json";
const OUT_FILE = "data/photos.json";
const WANTED = 36; // så många bilder visar Galleri (6 × 6)
const SIZE = 600; // bildernas storlek i pixlar (Strava har bl.a. 100, 600, 2048)

if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env;
if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
  console.error("Saknar Strava-nycklar i .env. Har du kört `npm run auth`?");
  process.exit(1);
}

// Varje anrop får högst 60 s, och vid nätfel försöker vi igen (max 3 gånger till)
async function stravaFetch(url, options = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      if (attempt > 3) throw err;
      console.log(`Strava svarade inte – försöker igen (${attempt}/3)`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
    }
  }
}

async function getAccessToken() {
  const response = await stravaFetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      refresh_token: STRAVA_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error("Kunde inte förnya token: " + JSON.stringify(data));
  return data.access_token;
}

const activities = JSON.parse(fs.readFileSync(ACTIVITIES_FILE, "utf8")); // nyast först
const old = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, "utf8")) : {};

const withPhotos = activities.filter((a) => a.total_photo_count > 0);
const result = {};
let total = 0;
let calls = 0;
let token = null;

for (const a of withPhotos) {
  if (total >= WANTED) break;
  const id = String(a.id);

  // Redan hämtat (och antalet foton har inte ändrats)? Använd det vi har.
  if (old[id] && old[id].length === a.total_photo_count) {
    result[id] = old[id];
    total += old[id].length;
    continue;
  }

  token ??= await getAccessToken();
  const res = await stravaFetch(`https://www.strava.com/api/v3/activities/${id}/photos?size=${SIZE}&photo_sources=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  calls++;
  if (res.status === 429) {
    console.log("Stravas gräns nådd – sparar det vi har och fortsätter nästa gång");
    break;
  }
  if (!res.ok) {
    console.log(`  ${a.start_date_local.slice(0, 10)} ${a.name}: Strava svarade ${res.status}, hoppar över`);
    continue;
  }
  const photos = (await res.json())
    .map((p) => p.urls?.[SIZE])
    .filter((url) => url && !url.includes("placeholder")); // bilder som inte är klara hos Strava
  if (photos.length) {
    result[id] = photos;
    total += photos.length;
    console.log(`  ${a.start_date_local.slice(0, 10)} ${a.name}: ${photos.length} foto(n)`);
  }
}

// Spara bara de pass som behövs, nyast först (samma ordning som activities.json)
fs.writeFileSync(OUT_FILE, JSON.stringify(result, null, 1) + "\n");
console.log(`Klart: ${total} bilder från ${Object.keys(result).length} pass (${calls} anrop till Strava) → ${OUT_FILE}`);
