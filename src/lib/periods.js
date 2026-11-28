// Perioder för dashboarden: denna vecka, denna månad, detta år och rullande 7 dagar.
//
// Varje period jämförs med "samma tidpunkt" i föregående period.
// Exempel en lördag: denna vecka = mån–lör, föregående = mån–lör förra veckan.
//
// Vi räknar med datum som text, "2026-11-28", så att tidszoner inte ställer till det.

// Dagens datum i svensk tid. GitHub bygger sajten på en server i en annan tidszon.
export function todayInSweden(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(now);
}

// "2026-11-28" ↔ Date (kl. 00:00 UTC, bara för att räkna dagar)
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const toStr = (d) => d.toISOString().slice(0, 10);

function addDays(s, days) {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + days);
  return toStr(d);
}

// Sista dagen i en månad (month: 1–12)
const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// Samma dag i en annan månad/år, men aldrig efter månadens slut (31 → 30, 29 feb → 28 feb)
function clampedDate(year, month, day) {
  const d = Math.min(day, lastDayOfMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// Alla fyra perioderna, med start och slut (båda dagarna inräknade)
export function getPeriods(today) {
  const [y, m, d] = today.split("-").map(Number);
  const daysSinceMonday = (toDate(today).getUTCDay() + 6) % 7; // måndag = 0
  const monday = addDays(today, -daysSinceMonday);

  const prevMonthYear = m === 1 ? y - 1 : y;
  const prevMonth = m === 1 ? 12 : m - 1;

  return [
    {
      key: "week",
      label: "Denna vecka",
      prevLabel: "Förra veckan",
      current: { start: monday, end: today },
      previous: { start: addDays(monday, -7), end: addDays(today, -7) },
    },
    {
      key: "month",
      label: "Denna månad",
      prevLabel: "Förra månaden",
      current: { start: clampedDate(y, m, 1), end: today },
      previous: {
        start: clampedDate(prevMonthYear, prevMonth, 1),
        end: clampedDate(prevMonthYear, prevMonth, d),
      },
    },
    {
      key: "year",
      label: "Detta år",
      prevLabel: "Förra året",
      current: { start: `${y}-01-01`, end: today },
      previous: { start: `${y - 1}-01-01`, end: clampedDate(y - 1, m, d) },
    },
    {
      key: "rolling7",
      label: "Rullande 7 dagar",
      prevLabel: "7 dagarna innan",
      current: { start: addDays(today, -6), end: today },
      previous: { start: addDays(today, -13), end: addDays(today, -7) },
    },
  ];
}

// Summera pass inom ett datumintervall. Använder lokal starttid från Strava.
export function summarize(activities, { start, end }) {
  const totals = { count: 0, meters: 0, seconds: 0, elevation: 0 };
  for (const a of activities) {
    const day = a.start_date_local.slice(0, 10);
    if (day < start || day > end) continue;
    totals.count += 1;
    totals.meters += a.distance || 0;
    totals.seconds += a.moving_time || 0;
    totals.elevation += a.total_elevation_gain || 0;
  }
  return totals;
}

// Allt dashboarden behöver: perioder med summor för nu och föregående
export function periodStats(activities, today = todayInSweden()) {
  return getPeriods(today).map((p) => ({
    ...p,
    currentTotals: summarize(activities, p.current),
    previousTotals: summarize(activities, p.previous),
  }));
}
