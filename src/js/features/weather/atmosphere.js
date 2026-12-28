'use strict';
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  const degrees = 180 / Math.PI;
  const unit = n => Math.min(1, Math.max(0, n));
  const dayMs = 86400000;
  const sunsetGraceMs = 20 * 60000;
  const sunsetDays = new Map();
  let cachedUtcDay;

  function astronomy(at, lat, lon) {
    if (!global.SunCalc || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const date = new Date(at);
    const sun = global.SunCalc.getPosition(date, lat, lon);
    const moon = global.SunCalc.getMoonPosition(date, lat, lon);
    const light = global.SunCalc.getMoonIllumination(date);
    return {
      elevation: sun.altitude * degrees,
      moonElevation: moon.altitude * degrees,
      moonX: 50 + 35 * Math.sin(moon.azimuth),
      // The canvas shades the right limb when waxing and the left when waning.
      rotation: (light.phase < .5 ? -90 : 90) - (light.angle - moon.parallacticAngle) * degrees,
      phase: light.phase, fraction: light.fraction
    };
  }

  function goldenHours(startMs, endMs, lat, lon) {
    const sun = global.SunCalc;
    if (!sun || ![startMs, endMs, lat, lon].every(Number.isFinite) || endMs <= startMs ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];

    const midpoint = startMs + (endMs - startMs) / 2;
    const boundaries = new Set([startMs, endMs]);
    // A civil day can include events from more than one solar day.
    for (const offset of [-dayMs, 0, dayMs]) {
      const times = sun.getTimes(new Date(midpoint + offset), lat, lon);
      for (const key of ['sunrise', 'goldenHourEnd', 'goldenHour', 'sunset']) {
        const at = +times[key];
        if (at > startMs && at < endMs) boundaries.add(at);
      }
    }

    const sorted = [...boundaries].sort((a, b) => a - b);
    const ranges = [];
    for (let i = 1; i < sorted.length; i++) {
      const start = sorted[i - 1];
      const end = sorted[i];
      // Altitude also identifies polar intervals when there is no sunrise or sunset.
      const elevation = sun.getPosition(new Date(start + (end - start) / 2), lat, lon).altitude * degrees;
      if (elevation >= -0.833 && elevation <= 6) {
        const previous = ranges.at(-1);
        if (previous?.[1] === start) previous[1] = end;
        else ranges.push([start, end]);
      }
    }
    return ranges;
  }

  function sunsetSequence(cities, now = Date.now()) {
    const sun = global.SunCalc;
    const nowMs = +now;
    const utcDay = Math.floor(nowMs / dayMs);
    const cutoff = nowMs - sunsetGraceMs;
    if (utcDay !== cachedUtcDay) {
      sunsetDays.clear();
      cachedUtcDay = utcDay;
    }

    return cities.map(city => {
      const {lat, lon} = city;
      if (!sun || ![cutoff, lat, lon].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return {city, at:null};
      }

      // Use mean solar noon to pin SunCalc to the intended cycle at any longitude.
      const longitudeOffset = lon / 360 * dayMs;
      const day = Math.floor((nowMs + longitudeOffset) / dayMs);
      const noon = (day + .5) * dayMs - longitudeOffset;
      const key = `${lat},${lon}`;
      let entry = sunsetDays.get(key);
      if (entry?.noon !== noon) {
        // A late summer sunset can fall after midnight of the next solar day.
        const events = [-dayMs, 0, dayMs].map(offset => +sun.getTimes(new Date(noon + offset), lat, lon).sunset);
        entry = {noon, events};
        sunsetDays.set(key, entry);
      }
      return {city, at:entry.events.find(at => at >= cutoff) ?? null};
    }).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  }

  function lighting(code, night, opts) {
    const at = opts.at ?? Date.now();
    const bodies = astronomy(at, opts.lat, opts.lon);
    const daylight = opts.sunset - opts.sunrise;
    const solar = daylight > 0 && daylight < dayMs;
    const progress = unit(solar ? (at - opts.sunrise) / daylight : ((opts.hour ?? 12) - 6) / 14);
    const edge = Math.min(at - opts.sunrise, opts.sunset - at) / 60000;
    const elevation = bodies?.elevation ?? (solar ? edge / 5 : night ? -24 : 45);
    const twilight = unit((elevation + 12) / 11);
    const lowSun = unit((27 - elevation) / 26);
    const warmth = twilight * unit((14 - elevation) / 14);
    // At noon the sun arcs above the viewport, clear of the city name.
    const arc = Math.sin(progress * Math.PI);
    const x = 50 - 41 * Math.cos(progress * Math.PI);
    const y = 215 - arc * 100 - 215 * arc ** 5;
    const moonVisible = night && (!bodies || (bodies.moonElevation > .133 && bodies.fraction > .003));
    const moonX = bodies?.moonX ?? 82;
    const cloud = Number.isFinite(opts.cloud) ? unit(opts.cloud / 100) : [0, .16, .52, 1][code] ?? 1;
    const pollution = Number.isFinite(opts.usAqi) ? unit((opts.usAqi - 60) / 240) : 0;
    const mist = Number.isFinite(opts.visibility) && opts.visibility >= 0 ? unit(1 - opts.visibility / 10000) : 0;
    const damp = Number.isFinite(opts.temperature) && Number.isFinite(opts.dewPoint)
      ? unit(1 - (opts.temperature - opts.dewPoint) / 5) : 0;
    const haze = code <= 3 ? Math.max(pollution * (.42 + mist * .3), mist * .85, damp * .15) : 0;
    const glare = moonVisible ? bodies?.fraction ?? 0 : 0;
    return {
      bodies, moonVisible, cloud, haze, warmth, twilight, lowSun,
      x: night ? (moonX < 50 ? Math.min(19, moonX) : Math.max(81, moonX)) : x,
      y: night ? 182 - unit((bodies?.moonElevation ?? 40) / 68) * 80 : y,
      stars: (1 - twilight) * (1 - glare * .46) * (1 - cloud * .74) * (1 - haze * .88),
      horizon: night ? (progress < .5 ? 8 : 92) : x
    };
  }
  async function loadAurora() {
    try {
      const response = await global.fetch('/api/aurora', {signal:AbortSignal.timeout(6500)});
      return response.status === 200 ? await response.json() : null;
    } catch {
      return null;
    }
  }

  let forecast;
  let expires = 0;
  async function aurora(lat, lon) {
    const now = Date.now();
    if (!forecast || now >= expires) {
      expires = now + 300000;
      forecast = loadAurora();
    }
    const data = await forecast;
    if (!Array.isArray(data?.active) || !Number.isFinite(data.forecast) ||
        data.forecast < now - 900000 || data.forecast > now + 7200000) return false;
    const longitude = (Math.round(lon) + 360) % 360;
    return data.active.includes(longitude * 181 + Math.round(lat) + 90);
  }

  W.atmosphere = {astronomy, goldenHours, sunsetSequence, lighting, aurora};
})(window);
