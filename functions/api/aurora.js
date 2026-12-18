'use strict';

// The browser looks up the city locally. All visitors share one public grid.
const source = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';

export function compactForecast(data, now) {
  const observed = Date.parse(data?.['Observation Time']);
  const forecast = Date.parse(data?.['Forecast Time']);
  if (!Number.isFinite(observed) || !Number.isFinite(forecast) ||
      observed < now - 90 * 60000 || observed > now + 60000 ||
      forecast < now - 15 * 60000 || forecast > now + 2 * 3600000 ||
      !Array.isArray(data.coordinates)) return null;
  const active = [];
  for (const point of data.coordinates) {
    if (!Array.isArray(point)) continue;
    const [lon, lat, strength] = point;
    if (Number.isInteger(lon) && lon >= 0 && lon < 360 &&
        Number.isInteger(lat) && Math.abs(lat) >= 50 && Math.abs(lat) <= 90 &&
        Number.isFinite(strength) && strength >= 25 && strength <= 100) {
      active.push(lon * 181 + lat + 90);
    }
  }
  return {forecast, active};
}

export async function onRequestGet({request, waitUntil}) {
  const key = new URL('/api/aurora', request.url);
  const cache = globalThis.caches?.default;
  try {
    const cached = await cache?.match(key.href);
    if (cached) return cached;
  } catch { /* An unavailable edge cache can be bypassed. */ }
  try {
    const response = await fetch(source, {signal:AbortSignal.timeout(5000)});
    const data = response.ok && compactForecast(await response.json(), Date.now());
    if (data) {
      const result = Response.json(data, {headers:{'Cache-Control':'public, max-age=300'}});
      if (cache && waitUntil) {
        const copy = result.clone();
        waitUntil(Promise.resolve().then(() => cache.put(key.href, copy)).catch(() => {}));
      }
      return result;
    }
  } catch { /* The visual is optional when the forecast is unavailable. */ }
  return new Response(null, {status:204, headers:{'Cache-Control':'max-age=120'}});
}
