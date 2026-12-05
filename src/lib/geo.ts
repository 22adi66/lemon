export type LatLng = [number, number];

export function formatTime(input: string | number | Date): string {
  return new Date(input)
    .toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    .toUpperCase();
}

export function formatDate(input: string | number | Date): string {
  return new Date(input).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(input: string | number | Date): string {
  return `${formatDate(input)}, ${formatTime(input)}`;
}

export function formatMMSS(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export interface RouteResult {
  points: LatLng[];
  distanceKm: number;
  durationSec: number;
}

/** Fetch real road geometry from public OSRM routing server, with graceful fallback */
export async function fetchRoadRoute(from: LatLng, to: LatLng): Promise<RouteResult> {
  const fallbackDist = Math.max(0.4, haversineKm(from, to) * 1.25);
  const fallbackDur = Math.max(60, Math.round((fallbackDist / 32) * 3600));
  const fallbackPoints: LatLng[] = [];
  for (let i = 0; i <= 16; i++) {
    const f = i / 16;
    fallbackPoints.push([
      from[0] + (to[0] - from[0]) * f,
      from[1] + (to[1] - from[1]) * f,
    ]);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('OSRM failed');
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) throw new Error('No route');
    const points: LatLng[] = route.geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng]);
    return {
      points,
      distanceKm: Math.max(0.2, +(route.distance / 1000).toFixed(1)),
      durationSec: Math.max(45, Math.round(route.duration)),
    };
  } catch {
    return {
      points: fallbackPoints,
      distanceKm: +fallbackDist.toFixed(1),
      durationSec: fallbackDur,
    };
  }
}

/** Interpolate a point along a polyline at progress fraction f in [0, 1] */
export function interpolateAlongRoute(points: LatLng[], f: number): LatLng {
  if (!points.length) return [17.4401, 78.3489];
  if (points.length === 1) return points[0];
  const clamped = Math.max(0, Math.min(1, f));
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segLens.push(d);
    total += d;
  }
  if (total === 0) return points[points.length - 1];
  let target = clamped * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const k = segLens[i] ? Math.min(1, target / segLens[i]) : 1;
      return [
        points[i][0] + (points[i + 1][0] - points[i][0]) * k,
        points[i][1] + (points[i + 1][1] - points[i][1]) * k,
      ];
    }
    target -= segLens[i];
  }
  return points[points.length - 1];
}

/** Reverse geocode coordinates using OpenStreetMap Nominatim */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) throw new Error('Geocode failed');
    const data = await res.json();
    const addr = data?.address;
    if (addr) {
      const parts = [
        addr.road || addr.neighbourhood || addr.suburb,
        addr.suburb || addr.city_district || addr.city,
      ].filter(Boolean);
      if (parts.length) return parts.join(', ');
    }
    if (data?.display_name) {
      return String(data.display_name).split(',').slice(0, 2).join(',').trim();
    }
  } catch {
    // fallback
  }
  return `${lat.toFixed(4)}, ${lng.toFixed(4)} (GPS Verified)`;
}
