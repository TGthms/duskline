'use strict';
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  const degrees = 180 / Math.PI;
  const unit = n => Math.min(1, Math.max(0, n));
  // Rounded J2000 right ascension and declination in degrees, visual magnitude,
  // and a warm tint flag. Only the bright accents use catalogue coordinates.
  // https://rwoconne.github.io/rwoclass/astr1230/table-of-brightest-stars-Cosmobrain.html
  const brightStars = [
    [101.29,-16.72,-1.46,0],
    [95.99,-52.7,-0.72,0],
    [213.92,19.18,-0.04,1],
    [219.9,-60.84,-0.01,0],
    [279.23,38.78,0.03,0],
    [79.17,46,0.08,1],
    [78.63,-8.2,0.12,0],
    [114.83,5.22,0.38,0],
    [24.43,-57.24,0.46,0],
    [88.79,7.41,0.5,1],
    [210.96,-60.37,0.61,0],
    [297.7,8.87,0.77,0],
    [68.98,16.51,0.85,1],
    [247.35,-26.43,0.96,1],
    [201.3,-11.16,0.98,0],
    [116.33,28.03,1.14,1],
    [344.41,-29.62,1.16,0],
    [191.93,-59.69,1.25,0],
    [310.36,45.28,1.25,0],
    [186.65,-63.1,1.33,0],
    [152.09,11.97,1.35,0],
    [104.66,-28.97,1.5,0]
  ];
  // Approximate local sky for the forecast instant. Atmospheric refraction
  // and precession are negligible at this scale. See aa.usno.navy.mil/faq/GAST.
  function visibleStars(at, lat, lon) {
    if (![at, lat, lon].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const days = (at - Date.UTC(2000,0,1,12)) / dayMs;
    const sidereal = 15 * ((18.697375 + 24.065709824279 * days) % 24) + lon;
    const north = Math.sin(lat / degrees), equator = Math.cos(lat / degrees);
    const visible = [];
    for (const [ra, dec, magnitude, warm] of brightStars) {
      const h = (sidereal - ra) / degrees;
      const d = dec / degrees;
      const up = equator * Math.cos(d) * Math.cos(h) + north * Math.sin(d);
      if (up < .1) continue;
      const azimuth = Math.atan2(-Math.sin(h), Math.tan(d)*equator - north*Math.cos(h));
      visible.push({azimuth:(azimuth * degrees + 360) % 360,
        altitude:Math.asin(Math.min(1, up)) * degrees, magnitude, warm});
    }
    return visible;
  }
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

  W.atmosphere = {astronomy, goldenHours, sunsetSequence, lighting, aurora, visibleStars};
})(window);
