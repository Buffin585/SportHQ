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

// Snabbaste passet för varje distans, totalt och per år.
// Svarar med en rad per distans: { ...distans, allTime, byYear: { 2026: {...}, ... } }
// där varje rekord är { seconds, activity } eller null.
export function personalRecords(activities, efforts, years) {
  const byId = new Map(activities.map((a) => [String(a.id), a]));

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
