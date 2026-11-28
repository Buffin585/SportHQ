// Hämtar din utrustning (skor och cyklar) från Strava och sparar i data/gear.json.
//
// Vilken utrustning du har tar vi från två ställen:
// - din Strava-profil (all utrustning, även nya skor utan pass – kräver profile:read_all)
// - data/activities.json (fältet gear_id), så kör `npm run fetch` först.
//
// Pensionerad utrustning ändras inte, så den hämtas bara första gången.
// Aktiv utrustning hämtas om varje gång, eftersom distansen ökar.
//
// Kör med:  npm run fetch-gear

import fs from "node:fs";

const ENV_FILE = ".env";
const ACTIVITIES_FILE = "data/activities.json";
const OUT_FILE = "data/gear.json";

if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env;
if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
  console.error("Saknar Strava-nycklar i .env. Har du kört `npm run auth`?");
  process.exit(1);
}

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
  return data.access_token;
}

async function getGear(accessToken, id) {
  while (true) {
    const response = await fetch(`https://www.strava.com/api/v3/gear/${id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 429) {
      console.log("Stravas gräns nådd – väntar 15 min...");
      await new Promise((resolve) => setTimeout(resolve, 15 * 60 * 1000));
      continue;
    }
    if (!response.ok) {
      console.log(`Kunde inte hämta ${id} (${response.status}), hoppar över`);
      return null;
    }
    return response.json();
  }
}

// Utrustning som finns i din Strava-profil. Kräver behörigheten profile:read_all,
// annars saknas listorna och vi klarar oss med det som finns i passen.
async function getProfileGearIds(accessToken) {
  const response = await fetch("https://www.strava.com/api/v3/athlete", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return [];
  const athlete = await response.json();
  if (!athlete.shoes && !athlete.bikes) {
    console.log("::warning::Profilens utrustning syns inte (saknar profile:read_all). Nya skor utan pass kommer inte med.");
    return [];
  }
  return [...(athlete.shoes ?? []), ...(athlete.bikes ?? [])].map((g) => g.id);
}

const accessToken = await getAccessToken();

// Alla gear_id: från profilen och från dina pass
const activities = JSON.parse(fs.readFileSync(ACTIVITIES_FILE, "utf8"));
const gearIds = [
  ...new Set([
    ...(await getProfileGearIds(accessToken)),
    ...activities.map((a) => a.gear_id).filter(Boolean),
  ]),
];

// Det vi redan har sparat sedan tidigare
const existing = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, "utf8")) : [];
const byId = new Map(existing.map((g) => [g.id, g]));

const toFetch = gearIds.filter((id) => !byId.get(id)?.retired);
console.log(`${gearIds.length} utrustningar totalt, hämtar ${toFetch.length} (resten är pensionerade)`);
for (const id of toFetch) {
  const g = await getGear(accessToken, id);
  if (!g) continue;
  // Spara bara det vi behöver
  byId.set(id, {
    id: g.id,
    type: id.startsWith("b") ? "bike" : "shoe",
    name: g.name,
    brand: g.brand_name,
    model: g.model_name,
    nickname: g.nickname || "",
    retired: g.retired,
    km: g.converted_distance, // total distans enligt Strava
    limitKm: g.notification_distance || null, // påminnelsegränsen du satt i Strava
  });
}

const gear = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
fs.mkdirSync("data", { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(gear, null, 2) + "\n");
console.log(`✅ Sparade ${gear.length} utrustningar i ${OUT_FILE}`);
