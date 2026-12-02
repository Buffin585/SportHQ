// Hjälpfunktioner för träningsplanen (data/plan.json).
// Allt räknas när sajten byggs – synken bygger om sajten varje natt,
// så "den här veckan" byts automatiskt på måndagar.

const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];
const STRENGTH_TYPES = ["WeightTraining", "Workout", "Crossfit"];
const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"];
const MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

// Dagens datum i Sverige som "2026-11-29" (servern som bygger går på UTC)
export function todayInSweden(now = new Date()) {
  return now.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
}

// "2026-11-23" + 3 dagar → "2026-11-26"
export function addDays(isoDate, days) {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Antal hela dagar mellan två datum
export function daysBetween(from, to) {
  return Math.round((new Date(to + "T00:00:00Z") - new Date(from + "T00:00:00Z")) / 86400000);
}

// "23–29 nov" eller "30 nov–6 dec"
export function formatRange(start, end) {
  const [, m1, d1] = start.split("-").map(Number);
  const [, m2, d2] = end.split("-").map(Number);
  return m1 === m2 ? `${d1}–${d2} ${MONTHS[m2 - 1]}` : `${d1} ${MONTHS[m1 - 1]}–${d2} ${MONTHS[m2 - 1]}`;
}

// Vad har jag gjort per dag? { "2026-11-28": { meters: 11034, runs: 1, strength: 0 }, ... }
// strength = antal styrkepass den dagen
export function activityByDay(activities) {
  const days = {};
  for (const a of activities) {
    const date = a.start_date_local.slice(0, 10);
    const day = (days[date] ??= { meters: 0, runs: 0, strength: 0 });
    if (RUN_TYPES.includes(a.sport_type)) {
      day.meters += a.distance;
      day.runs++;
    } else if (STRENGTH_TYPES.includes(a.sport_type)) {
      day.strength++;
    }
  }
  return days;
}

// Bygger ihop planen med det du faktiskt har gjort.
// Varje vecka får datum, status (past/current/future) och löpta km per dag.
export function buildPlan(plan, activities, today = todayInSweden()) {
  const done = activityByDay(activities);
  const weeks = plan.weeks.map((w, i) => {
    const end = addDays(w.start, 6);
    const status = today > end ? "past" : today >= w.start ? "current" : "future";
    const days = w.days.map((d, j) => {
      const date = addDays(w.start, j);
      const did = done[date] ?? { meters: 0, runs: 0, strength: 0 };
      const when = date < today ? "past" : date === today ? "today" : "future";
      return { ...d, name: DAY_NAMES[j], date, when, meters: did.meters, strength: did.strength };
    });
    const plannedKm = days.reduce((sum, d) => sum + (typeof d.km === "number" ? d.km : 0), 0);
    const doneMeters = days.reduce((sum, d) => sum + d.meters, 0);
    // Styrka räknas per vecka, så ett flyttat pass räknas oavsett vilken dag du gör det
    const plannedStrength = days.filter((d) => /styrka/i.test(d.text)).length;
    const doneStrength = days.reduce((sum, d) => sum + d.strength, 0);
    return { ...w, index: i, end, range: formatRange(w.start, end), status, days, plannedKm, doneMeters, plannedStrength, doneStrength };
  });

  // Veckan att visa högst upp: den pågående, annars den första (före start) eller den sista (efter)
  let current = weeks.find((w) => w.status === "current");
  if (!current) current = today < weeks[0].start ? weeks[0] : weeks[weeks.length - 1];

  return { weeks, current, daysToGoal: daysBetween(today, plan.goalDate) };
}
