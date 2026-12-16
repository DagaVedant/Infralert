/** Distances on the route: metres under 1 km, then kilometres with one decimal. */
export function formatRouteDistance(metres: number): string {
  if (metres < 1000) return `${Math.max(0, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`;
}

export function formatRouteTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatArrival(secondsFromNow: number, now = new Date()): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(now.getTime() + secondsFromNow * 1000),
  );
}

/** Rounds a spoken distance the way people say it. */
export function spokenMeters(metres: number): number {
  if (metres >= 500) return Math.round(metres / 100) * 100;
  if (metres >= 100) return Math.round(metres / 50) * 50;
  return Math.max(10, Math.round(metres / 10) * 10);
}

/** A material-symbols arrow for a Valhalla maneuver type. */
export function maneuverIcon(type: number): string {
  switch (type) {
    case 4:
    case 5:
    case 6:
      return 'flag';
    case 9:
      return 'turn_slight_right';
    case 10:
      return 'turn_right';
    case 11:
      return 'turn_sharp_right';
    case 12:
    case 13:
      return 'u_turn_left';
    case 14:
      return 'turn_sharp_left';
    case 15:
      return 'turn_left';
    case 16:
      return 'turn_slight_left';
    case 18:
    case 20:
    case 23:
      return 'ramp_right';
    case 19:
    case 21:
    case 24:
      return 'ramp_left';
    case 26:
    case 27:
      return 'roundabout_right';
    default:
      return 'straight';
  }
}
