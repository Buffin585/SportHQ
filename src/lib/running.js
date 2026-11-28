// Hjälpfunktioner för löpning: filtrera pass, formatera tider och räkna veckor.

// Vilka Strava-typer räknas som löpning
const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];

export function onlyRuns(activities) {
  return activities.filter((a) => RUN_TYPES.includes(a.sport_type));
}

// Strava ger "start_date_local" som lokal tid men med ett Z på slutet.
// Därför läser vi den som UTC, så att klockslag och datum inte förskjuts.
export function localDate(activity) {
  return new Date(activity.start_date_local);
}

// 27 nov. 2026
export function formatDate(date) {
  return date.toLocaleDateString("sv-SE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

// meter → "10,2 km"
export function formatKm(meters, decimals = 1) {
  return (meters / 1000).toLocaleString("sv-SE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

// sekunder → "48:12" eller "1:42:05"
export function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Tempo i min/km, t.ex. "5:12"
export function formatPace(meters, seconds) {
  if (!meters) return "–";
  const secPerKm = Math.round(seconds / (meters / 1000));
  return `${Math.floor(secPerKm / 60)}:${String(secPerKm % 60).padStart(2, "0")}`;
}

// Måndagen (00:00) i veckan som datumet tillhör
function mondayOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const daysSinceMonday = (d.getUTCDay() + 6) % 7; // söndag=0 → 6
  d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  return d;
}

// Veckonummer enligt ISO 8601 (som i svenska kalendrar)
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // torsdagen i samma vecka
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

// Total distans per vecka för de senaste `count` veckorna, äldst först.
// Veckor utan löpning tas med som 0 km.
export function weeklyDistance(runs, count, today = new Date()) {
  const thisMonday = mondayOf(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
  const weeks = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(thisMonday);
    start.setUTCDate(start.getUTCDate() - 7 * i);
    weeks.push({ start, week: isoWeek(start), meters: 0, runs: 0 });
  }
  const byStart = new Map(weeks.map((w) => [w.start.getTime(), w]));
  for (const run of runs) {
    const week = byStart.get(mondayOf(localDate(run)).getTime());
    if (week) {
      week.meters += run.distance;
      week.runs += 1;
    }
  }
  return weeks;
}
