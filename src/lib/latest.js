// Senaste passet och hur det står sig mot dina vanliga pass av samma sort.

// Svenska namn på Stravas sporter
const SPORT_NAMES = {
  Run: "Löpning",
  TrailRun: "Terränglöpning",
  VirtualRun: "Löpband",
  Walk: "Promenad",
  Hike: "Vandring",
  Ride: "Cykel",
  VirtualRide: "Cykel inomhus",
  GravelRide: "Grusväg",
  MountainBikeRide: "Mountainbike",
  Swim: "Simning",
  WeightTraining: "Styrketräning",
  Workout: "Träning",
  Yoga: "Yoga",
  NordicSki: "Längdskidor",
  AlpineSki: "Utförsåkning",
};
export const sportName = (type) => SPORT_NAMES[type] ?? type;

// Vilket mått visar fart bäst? Löpning/gång: min/km. Cykel: km/h.
const PACE_SPORTS = ["Run", "TrailRun", "VirtualRun", "Walk", "Hike"];
const SPEED_SPORTS = ["Ride", "VirtualRide", "GravelRide", "MountainBikeRide", "EBikeRide"];
export function speedKind(type) {
  if (PACE_SPORTS.includes(type)) return "pace";
  if (SPEED_SPORTS.includes(type)) return "speed";
  return null;
}

// Senaste passet + snittet av de `count` föregående passen av samma sport
export function latestWithAverage(activities, count = 10) {
  const latest = activities[0]; // listan är sorterad nyast först
  const earlier = activities.filter((a) => a.sport_type === latest.sport_type && a.id !== latest.id).slice(0, count);

  let average = null;
  if (earlier.length > 0) {
    const sum = (key) => earlier.reduce((s, a) => s + (a[key] || 0), 0);
    average = {
      count: earlier.length,
      distance: sum("distance") / earlier.length,
      moving_time: sum("moving_time") / earlier.length,
      total_elevation_gain: sum("total_elevation_gain") / earlier.length,
      // Snittfart räknas på total tid och distans, så långa pass väger tyngre
      speed: sum("moving_time") > 0 ? sum("distance") / sum("moving_time") : 0,
    };
  }
  return { latest, average };
}
