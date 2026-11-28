// Skapar filen /heatmap-routes.json när sajten byggs.
// Kartan på Heatmap-sidan hämtar den först när sidan öppnas, så att
// själva sidan laddar snabbt även med tusentals rutter.
//
// Format: [[år, "packad rutt"], ...]
import fs from "node:fs";
import activities from "../../data/activities.json";

const ROUTES_FILE = "data/routes.json";

export function GET() {
  const routes = fs.existsSync(ROUTES_FILE) ? JSON.parse(fs.readFileSync(ROUTES_FILE, "utf8")) : {};
  const yearById = new Map(activities.map((a) => [String(a.id), Number(a.start_date_local.slice(0, 4))]));
  const list = Object.entries(routes)
    .filter(([id]) => yearById.has(id))
    .map(([id, polyline]) => [yearById.get(id), polyline]);
  return new Response(JSON.stringify(list), { headers: { "Content-Type": "application/json" } });
}
