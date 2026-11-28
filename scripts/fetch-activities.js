// Hämtar alla dina aktiviteter från Strava och sparar dem i data/activities.json.
//
// Steg:
// 1. Byt refresh token mot en färsk åtkomstnyckel (gäller ca 6 timmar).
// 2. Hämta aktiviteter sida för sida (200 per sida) tills det är tomt.
// 3. Ta bort platsdata (karta, start-/målkoordinater) eftersom repot är publikt.
// 4. Spara som JSON, nyaste först.
//
// Kör med:  npm run fetch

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

// 1. Hämta en färsk åtkomstnyckel
async function getAccessToken() {
  const response = await fetch("https://www.strava.com/oauth/token", {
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

  // Strava kan ibland ge en ny refresh token. Spara den i så fall lokalt.
  if (data.refresh_token !== STRAVA_REFRESH_TOKEN && fs.existsSync(ENV_FILE)) {
    const env = fs.readFileSync(ENV_FILE, "utf8")
      .replace(/^STRAVA_REFRESH_TOKEN=.*$/m, `STRAVA_REFRESH_TOKEN=${data.refresh_token}`);
    fs.writeFileSync(ENV_FILE, env);
    console.log("Ny refresh token sparad i .env");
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

// 2. Hämta alla aktiviteter.
// Vi frågar efter "aktiviteter före den äldsta vi redan har fått" och går bakåt i tiden.
// Vissa gamla aktiviteter är trasiga hos Strava och får en hel grupp att misslyckas.
// Då provar vi mindre grupper (200 → 50 → 10 → 1), och hoppar till sist över den trasiga.
async function fetchAllActivities(accessToken) {
  const sizes = [200, 50, 10, 1];
  let sizeIndex = 0;
  let fetchedAtSmallSize = 0;
  const byId = new Map();
  let before = Math.floor(Date.now() / 1000) + 86400; // från och med i morgon

  while (true) {
    const perPage = sizes[sizeIndex];
    const url = `https://www.strava.com/api/v3/athlete/activities?per_page=${perPage}&before=${before}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (response.status === 429) {
      await waitForNextQuarter();
      continue;
    }

    if (response.status === 404 || response.status >= 500) {
      if (sizeIndex < sizes.length - 1) {
        sizeIndex++; // prova en mindre grupp
      } else {
        // Inte ens en enda aktivitet går att hämta här: hoppa en minut bakåt
        console.log(`Hoppar över en trasig aktivitet strax före ${new Date(before * 1000).toISOString()}`);
        before -= 60;
      }
      continue;
    }

    if (!response.ok) {
      throw new Error(`Strava svarade ${response.status}: ${await response.text()}`);
    }

    const batch = await response.json();
    if (batch.length === 0) break;
    for (const activity of batch) byId.set(activity.id, activity);

    // Svaret är sorterat nyast först, så sista aktiviteten är den äldsta
    before = Math.floor(new Date(batch.at(-1).start_date).getTime() / 1000);

    // Efter att ha tagit oss förbi det krångliga stället går vi tillbaka till stora grupper
    if (sizeIndex > 0) {
      fetchedAtSmallSize += batch.length;
      if (fetchedAtSmallSize >= 200) {
        sizeIndex = 0;
        fetchedAtSmallSize = 0;
      }
    }
    console.log(`Hämtat ${byId.size} aktiviteter (tillbaka till ${batch.at(-1).start_date.slice(0, 10)})`);
  }
  return [...byId.values()];
}

// 3. Ta bort platsdata som kan avslöja var du bor
function removeLocation(activity) {
  const { map, start_latlng, end_latlng, ...rest } = activity;
  return rest;
}

const accessToken = await getAccessToken();
const activities = (await fetchAllActivities(accessToken))
  .map(removeLocation)
  .sort((a, b) => b.start_date.localeCompare(a.start_date));

fs.mkdirSync("data", { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(activities, null, 2) + "\n");
console.log(`\n✅ Sparade ${activities.length} aktiviteter i ${OUT_FILE}`);
