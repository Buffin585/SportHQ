// Personbästa från Stravas "best efforts" (data/best-efforts.json).
// Varje löppass har sina snabbaste tider på t.ex. 1 km och 5 km,
// även om de ligger mitt i ett längre pass. Här letar vi upp de bästa.

// Distanserna i blueprinten. "key" är Stravas namn i best-efforts.json.
export const DISTANCES = [
  { key: "1K", label: "1 km", meters: 1000 },
  { key: "1 mile", label: "1 mile", meters: 1609.34 },
  { key: "5K", label: "5 km", meters: 5000 },
  { key: "10K", label: "10 km", meters: 10000 },
  { key: "Half-Marathon", label: "Halvmaraton", meters: 21097.5 },
  { key: "Marathon", label: "Maraton", meters: 42195 },
];

// Bara löppass räknas. Ett pass kan ha bästa tider sparade och sedan ändras till cykling i Strava.
const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];
const isRun = (activity) => RUN_TYPES.includes(activity.sport_type);

// Snabbaste passet för varje distans, totalt och per år.
// Svarar med en rad per distans: { ...distans, allTime, byYear: { 2026: {...}, ... } }
// där varje rekord är { seconds, activity } eller null.
export function personalRecords(activities, efforts, years) {
  const byId = new Map(activities.filter(isRun).map((a) => [String(a.id), a]));

  return DISTANCES.map((distance) => {
    let allTime = null;
    const byYear = Object.fromEntries(years.map((y) => [y, null]));

    for (const [id, times] of Object.entries(efforts)) {
      const seconds = times[distance.key];
      const activity = byId.get(id);
      if (!seconds || !activity) continue;

      const record = { seconds, activity };
      if (!allTime || seconds < allTime.seconds) allTime = record;

      const year = Number(activity.start_date_local.slice(0, 4));
      if (year in byYear && (!byYear[year] || seconds < byYear[year].seconds)) byYear[year] = record;
    }
    return { ...distance, allTime, byYear };
  });
}

// Länk till passet på Strava
export const stravaUrl = (activity) => `https://www.strava.com/activities/${activity.id}`;

// Satte ett pass något High score? Jämför passets tider med alla pass FÖRE det.
// Svarar med t.ex. [{ label: "5 km", seconds: 1320, kind: "pb" }, { ..., kind: "year", year: 2026 }]
// "pb" = nytt personbästa genom alla år, "year" = årsbästa (men inte personbästa).
export function highScoresFor(activity, activities, efforts) {
  const mine = efforts[String(activity.id)];
  if (!mine || !isRun(activity)) return [];

  const startOf = new Map(activities.filter(isRun).map((a) => [String(a.id), a.start_date_local]));
  const year = activity.start_date_local.slice(0, 4);
  const earlier = Object.entries(efforts).filter(([id]) => {
    const start = startOf.get(id);
    return start && start < activity.start_date_local;
  });

  // Är alla tidigare löppass kontrollerade? Annars kan ett äldre rekord saknas,
  // och då säger vi inte "personbästa" (eller "årsbästa" om det gäller samma år).
  const unchecked = activities.filter(
    (a) => isRun(a) && !a.manual && a.start_date_local < activity.start_date_local && !(String(a.id) in efforts),
  );
  const allChecked = unchecked.length === 0;
  const yearChecked = !unchecked.some((a) => a.start_date_local.startsWith(year));

  const results = [];
  for (const d of DISTANCES) {
    const seconds = mine[d.key];
    if (!seconds) continue;
    let bestEver = Infinity;
    let bestThisYear = Infinity;
    for (const [id, times] of earlier) {
      const t = times[d.key];
      if (!t) continue;
      bestEver = Math.min(bestEver, t);
      if (startOf.get(id).startsWith(year)) bestThisYear = Math.min(bestThisYear, t);
    }
    if (allChecked && seconds < bestEver) results.push({ ...d, seconds, kind: "pb" });
    else if (yearChecked && seconds < bestThisYear) results.push({ ...d, seconds, kind: "year", year: Number(year) });
  }
  return results;
}
