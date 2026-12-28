'use strict';
/* Forecast planning uses model hours, never promises minute-level rain timing. */
(function (global) {
  const W=global.DusklineWeather;
  if (!W) return;
  function rainWindow(hourly,stamp,now,endsAtStamp = false) {
    const times=hourly.time || [],probabilities=hourly.precipitation_probability || [],amounts=hourly.precipitation || [];
    let start=null,end=null,peak=0,total=0,complete=true;
    for(let i=0;i<times.length;i++) {
      // Open-Meteo timestamps close the preceding interval. NWS periods start at the stamp.
      const at = stamp(times[i]) - (endsAtStamp ? 3600000 : 0);
      if (!Number.isFinite(at) || at + 3600000 <= now || at >= now + 24 * 3600000) continue;
      if (end != null && at !== end) break;
      const raw=probabilities[i],probability=raw == null || raw === '' ? NaN : Number(raw);
      if(!Number.isFinite(probability) || probability<40) {if(start != null) break;continue;}
      if(start == null) start=Math.max(now,at);
      end=Math.min(at+3600000,now+24*3600000);peak=Math.max(peak,probability);
      // Hourly totals cannot be attributed to the unelapsed part of a clipped hour.
      if (at < now || at + 3600000 > now + 24 * 3600000) complete = false;
      if(amounts[i] != null && amounts[i] !== '' && Number.isFinite(Number(amounts[i]))) total+=Number(amounts[i]);
      else complete=false;
    }
    return start == null ? null : {start,end,peak,amount:complete?total:null};
  }
  function reading(pack, index, stamp, now) {
    const {current, hourly} = pack.weather;
    const live = !pack.stored && stamp <= now && stamp > now - 3600000;
    return {
      live,
      code: (live ? current.weather_code : null) ?? hourly.weather_code?.[index],
      temperature: (live ? current.temperature_2m : null) ?? hourly.temperature_2m?.[index],
      probability: hourly.precipitation_probability?.[index]
    };
  }
  const HOUR = 3600000;
  const FRESH_MS = 10 * 60000;
  function between(value, min, max) {
    return Number.isFinite(value) && value >= min && value <= max;
  }
  function poorAir(us, eu) {
    return Number.isFinite(us) && us > 100 || Number.isFinite(eu) && eu > 60;
  }
  function activeAlert(alert, now) {
    if (!alert) return false;
    const end = Date.parse(alert.ends || '');
    if (Number.isFinite(end)) return end > now;
    if (alert.providerName === 'IFRC Alert Hub') return Date.parse(alert.sent || '') > now - 24 * HOUR;
    return true;
  }

  function daylight(sky) {
    return between(sky?.elevation, 0, 90);
  }
  function starlight(sky) {
    return between(sky?.elevation, -90, -12) && (between(sky?.moonElevation, -90, 0) ||
      between(sky?.fraction, 0, .5));
  }

  function windows(pack, stamp, now) {
    const result = {outside: null, stars: null};
    const hourly = pack?.weather?.hourly;
    const air = pack?.air;
    if (!Array.isArray(hourly?.time) || !hourly.time.length || pack.error || pack.stored || pack.offline ||
        !between(now - pack.fetchedAt, 0, FRESH_MS) ||
        poorAir(air?.current?.us_aqi, air?.current?.european_aqi) ||
        (Array.isArray(pack.alerts) && pack.alerts.some(alert => activeAlert(alert, now)))) return result;

    const {time} = hourly;
    const {lat, lon} = pack.city || {};
    if (!between(lat, -90, 90) || !between(lon, -180, 180) || !W.atmosphere?.astronomy) return result;
    const nws = pack.source === 'nws';
    const hybrid = pack.source === 'nws+om';
    if (!nws && !hybrid && pack.source !== 'open-meteo') return result;
    // Only use hybrids on the Open-Meteo grid. Short fallback arrays belong to a different grid.
    if (hybrid && /[+-]\d{2}:\d{2}$/.test(time[0])) return result;
    const at = (field, i) => Array.isArray(hourly[field]) && hourly[field].length === time.length
      ? hourly[field][i] : undefined;
    // NWS hourly periods have sustained wind and precipitation probability, but
    // do not carry gusts, precipitation totals, cloud cover or visibility.
    const acceptable = (field, i, min, max) => (nws && hourly[field] == null) || between(at(field, i), min, max);
    const calm = i => between(at('wind_speed_10m', i), 0, 8) && acceptable('wind_gusts_10m', i, 0, 12);
    const mild = i => between(at('apparent_temperature', i) ?? at('temperature_2m', i), 5, 30) &&
      acceptable('visibility', i, 5000, Infinity);
    const clear = i => between(at('cloud_cover', i), 0, 25) && between(at('visibility', i), 10000, Infinity);
    const dryCode = i => [0, 1, 2, 3].includes(at('weather_code', i));
    const poorHours = new Set();
    air?.hourly?.time?.forEach((time, i) => {
      if (poorAir(air.hourly.us_aqi?.[i], air.hourly.european_aqi?.[i])) poorHours.add(stamp(time));
    });
    const skyByTime = new Map();
    const skyAt = at => {
      if (!skyByTime.has(at)) skyByTime.set(at, W.atmosphere.astronomy(at, lat, lon));
      return skyByTime.get(at);
    };
    const allSky = (check, start, end) => check(skyAt(start)) && check(skyAt(end)) &&
      check(skyAt(start + HOUR / 2));

    for (let i = 0, beforePrevious = NaN, previous = NaN, sample = stamp(time[0]); i < time.length; i++) {
      const start = nws ? sample : sample - HOUR;
      const end = start + HOUR;
      const left = nws ? i : i - 1;
      if (start >= now + 24 * HOUR) break;
      const next = i + 1 < time.length ? stamp(time[i + 1]) : NaN;
      // Precipitation uses the interval's ending stamp for Open-Meteo, and its starting
      // stamp for NWS. Use both grid points for instantaneous Open-Meteo conditions.
      // A repeated wall-clock instant must not supply conditions for either adjacent hour.
      if (start >= now && end <= now + 24 * HOUR &&
          (nws ? previous !== sample : previous === start && beforePrevious !== start) && sample !== next &&
          dryCode(i) && dryCode(left) && calm(left) && calm(i) &&
          between(at('precipitation_probability', i), 0, 20) &&
          acceptable('precipitation', i, 0, .1) &&
          !poorHours.has(start) && !poorHours.has(end)) {
        if ((!result.outside || result.outside.end === start) && mild(left) && mild(i) &&
            allSky(daylight, start, end)) {
          result.outside = {start: result.outside?.start ?? start, end};
        }
        if ((!result.stars || result.stars.end === start) && clear(left) && clear(i) &&
            allSky(starlight, start, end)) {
          result.stars = {start: result.stars?.start ?? start, end};
        }
      }
      beforePrevious = previous;
      previous = sample;
      sample = next;
    }
    return result;
  }
  W.planning = {rainWindow, reading, windows};
})(window);
