// Hämtar dina bästa tider (Stravas "best efforts") från varje löppass
// och sparar dem i data/best-efforts.json.
//
// Bästa tiderna finns bara i passets detaljer, så vi måste fråga Strava
// om ett pass i taget. Första gången tar det därför flera dagar (Strava
// tillåter ca 100 anrop per kvart och 1 000 per dygn). Varje körning
// fortsätter där förra slutade, nyaste passen först.
//
// Filen ser ut så här (tid i sekunder, total tid inkl. pauser):
//   { "1234567890": { "1k": 245, "5k": 1320, ... }, ... }
// Ett pass utan bästa tider sparas som {} så att vi inte frågar igen.
//
// Kör med:  npm run fetch-efforts                (tills dygnsgränsen nås)
//           npm run fetch-efforts -- --max 300   (högst 300 anrop)
// Kör `npm run fetch` först, så att alla pass finns i data/activities.json.

import fs from "node:fs";

const ENV_FILE = ".env";
const ACTIVITIES_FILE = "data/activities.json";
const OUT_FILE = "data/best-efforts.json";
const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];

// Hur många anrop får vi göra den här gången?
const maxArg = process.argv.indexOf("--max");
const MAX_CALLS = maxArg > -1 ? Number(process.argv[maxArg + 1]) : Infinity;

if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env;
if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
  console.error("Saknar Strava-nycklar i .env. Har du kört `npm run auth`?");
  process.exit(1);
}

let refreshToken = STRAVA_REFRESH_TOKEN; // kan bytas av Strava

async function getAccessToken() {
  const response = await fetch("https://www.strava.com/oauth/token", {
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
  const rotated = data.refresh_token !== refreshToken;
  refreshToken = data.refresh_token;
  if (rotated && fs.existsSync(ENV_FILE)) {
    const env = fs.readFileSync(ENV_FILE, "utf8")
      .replace(/^STRAVA_REFRESH_TOKEN=.*$/m, `STRAVA_REFRESH_TOKEN=${data.refresh_token}`);
    fs.writeFileSync(ENV_FILE, env);
    console.log("Ny refresh token sparad i .env");
  }
  return data.access_token;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Vänta till nästa kvart (då nollställs Stravas kvartsgräns)
function waitForNextQuarter() {
  const ms = 15 * 60 * 1000;
  const waitMs = ms - (Date.now() % ms) + 10_000;
  console.log(`Kvartsgränsen nådd – väntar ${Math.ceil(waitMs / 60000)} min...`);
  return sleep(waitMs);
}

// Strava berättar i varje svar hur många anrop vi har använt: "kvart,dygn"
function readUsage(response) {
  const usage = response.headers.get("x-readratelimit-usage") ?? response.headers.get("x-ratelimit-usage");
  const limit = response.headers.get("x-readratelimit-limit") ?? response.headers.get("x-ratelimit-limit");
  if (!usage || !limit) return null;
  const [quarter, day] = usage.split(",").map(Number);
  const [quarterLimit, dayLimit] = limit.split(",").map(Number);
  return { quarter, day, quarterLimit, dayLimit };
}

// Bara det vi behöver: { "5k": 1320, ... }
function pickEfforts(activity) {
  const out = {};
  for (const e of activity.best_efforts ?? []) out[e.name] = e.elapsed_time;
  return out;
}

function save(efforts) {
  // Ett pass per rad: lätt att läsa och små ändringar i git
  const lines = Object.entries(efforts)
    .sort(([a], [b]) => Number(b) - Number(a))
    .map(([id, e]) => `  ${JSON.stringify(id)}: ${JSON.stringify(e)}`);
  fs.writeFileSync(OUT_FILE, `{\n${lines.join(",\n")}\n}\n`);
}

const activities = JSON.parse(fs.readFileSync(ACTIVITIES_FILE, "utf8"));
const efforts = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, "utf8")) : {};

// Löppass vi inte har kollat än, nyaste först
const runs = activities.filter((a) => RUN_TYPES.includes(a.sport_type || a.type));
const todo = runs.filter((a) => !(String(a.id) in efforts));

// Manuellt inlagda pass har ingen GPS och alltså inga bästa tider – inget anrop behövs
for (const a of todo.filter((a) => a.manual)) efforts[a.id] = {};
const toFetch = todo.filter((a) => !a.manual);

console.log(`${runs.length} löppass, ${toFetch.length} kvar att hämta`);

let accessToken = await getAccessToken();
let calls = 0;
let renewals = 0;
let stopReason = "alla klara";

for (const activity of toFetch) {
  if (calls >= MAX_CALLS) {
    stopReason = `nådde --max ${MAX_CALLS}`;
    break;
  }
  const response = await fetch(`https://www.strava.com/api/v3/activities/${activity.id}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  calls++;
  const usage = readUsage(response);

  // Nyckeln gäller ca 6 timmar – efter långa väntetider hämtar vi en ny och försöker igen
  if (response.status === 401) {
    if (++renewals > 3) {
      stopReason = "Strava godkänner inte nyckeln (401)";
      break;
    }
    console.log("Åtkomstnyckeln har gått ut – hämtar en ny");
    accessToken = await getAccessToken();
    toFetch.push(activity);
    continue;
  }

  if (response.status === 429) {
    // Dygnsgräns eller kvartsgräns?
    if (usage && usage.day >= usage.dayLimit) {
      stopReason = "dygnsgränsen nådd";
      break;
    }
    await waitForNextQuarter();
    toFetch.push(activity); // försök igen senare
    continue;
  }
  if (response.status === 404) {
    console.log(`Passet ${activity.id} finns inte hos Strava, hoppar över`);
    efforts[activity.id] = {};
  } else if (!response.ok) {
    stopReason = `fel från Strava (${response.status})`;
    break;
  } else {
    efforts[activity.id] = pickEfforts(await response.json());
  }

  if (calls % 25 === 0) {
    save(efforts);
    console.log(`  ${calls} hämtade (${activity.start_date_local.slice(0, 10)})`);
  }

  // Stanna i god tid före gränserna (lämna några anrop till den vanliga synken)
  if (usage) {
    if (usage.day >= usage.dayLimit - 20) {
      stopReason = "dygnsgränsen nästan nådd";
      break;
    }
    if (usage.quarter >= usage.quarterLimit - 2) await waitForNextQuarter();
  }
}

save(efforts);
const left = runs.filter((a) => !(String(a.id) in efforts)).length;
console.log(`✅ ${calls} anrop, ${stopReason}. ${left} löppass kvar.`);
