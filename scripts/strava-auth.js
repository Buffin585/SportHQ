// Engångsskript: ger SportHQ lov att läsa dina Strava-aktiviteter.
//
// Så funkar det:
// 1. Skriptet startar en liten tillfällig webbserver på din dator (localhost).
// 2. Du öppnar en länk och klickar "Godkänn" hos Strava.
// 3. Strava skickar dig tillbaka till den lilla servern med en engångskod.
// 4. Skriptet byter koden mot en "refresh token" och sparar den i .env.
//
// Kör med:  npm run auth

import http from "node:http";
import fs from "node:fs";

const ENV_FILE = ".env";
const PORT = 8080;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

// Läs in nycklarna från .env
process.loadEnvFile(ENV_FILE);
const clientId = process.env.STRAVA_CLIENT_ID;
const clientSecret = process.env.STRAVA_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error("Saknar STRAVA_CLIENT_ID eller STRAVA_CLIENT_SECRET i .env");
  process.exit(1);
}

// Länken där du godkänner appen.
// "activity:read_all" betyder: får läsa alla aktiviteter, även privata.
// "profile:read_all" behövs för att se all utrustning, även skor utan pass.
const authUrl =
  "https://www.strava.com/oauth/authorize?" +
  new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    approval_prompt: "force",
    scope: "read,activity:read_all,profile:read_all",
  });

// Den tillfälliga servern som tar emot svaret från Strava
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  if (url.pathname !== "/callback") {
    res.writeHead(404).end();
    return;
  }

  const code = url.searchParams.get("code");
  const scope = url.searchParams.get("scope") || "";

  if (!code) {
    res.end("Inget godkännande mottogs. Kör skriptet igen.");
    console.error("Strava skickade ingen kod:", url.searchParams.get("error"));
    server.close();
    return;
  }

  if (!scope.includes("activity:read_all") || !scope.includes("profile:read_all")) {
    res.end("Du måste kryssa i alla rutor (aktiviteter och profil). Kör skriptet igen.");
    console.error("Behörighet saknas. Kör igen och lämna alla rutor ikryssade.");
    server.close();
    return;
  }

  // Byt engångskoden mot tokens
  const response = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
    }),
  });
  const data = await response.json();

  if (!response.ok) {
    res.end("Något gick fel, se terminalen.");
    console.error("Strava svarade med fel:", data);
    server.close();
    return;
  }

  // Spara refresh token i .env (ersätt raden om den redan finns)
  let env = fs.readFileSync(ENV_FILE, "utf8");
  const line = `STRAVA_REFRESH_TOKEN=${data.refresh_token}`;
  env = /^STRAVA_REFRESH_TOKEN=.*$/m.test(env)
    ? env.replace(/^STRAVA_REFRESH_TOKEN=.*$/m, line)
    : env.trimEnd() + "\n" + line + "\n";
  fs.writeFileSync(ENV_FILE, env);

  const name = `${data.athlete?.firstname ?? ""} ${data.athlete?.lastname ?? ""}`.trim();
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(`Klart! SportHQ är kopplat till ${name}. Du kan stänga fliken.`);
  console.log(`\n✅ Klart! Inloggad som ${name}. Refresh token sparad i .env.`);
  server.close();
});

server.listen(PORT, () => {
  console.log("Öppna den här länken i webbläsaren och klicka Godkänn:\n");
  console.log(authUrl + "\n");
  console.log("Väntar på svar från Strava...");
});
