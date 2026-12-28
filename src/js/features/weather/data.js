'use strict';
/* Duskline — weather/data.js
   Formatters and city identity live in app.js; this factory receives them via deps. */
(function (global) {
  var W = global.DusklineWeather;
  if (!W || !W.active) return;

  W.factories.data = function createDataModule(deps) {
    deps = deps || {};
    var cache = deps.cache;
    var MAJOR = deps.MAJOR || [];
    function cityKey(c) { return typeof deps.cityKey === 'function' ? deps.cityKey(c) : ''; }
    function sameCity(a, b) { return typeof deps.sameCity === 'function' ? deps.sameCity(a, b) : false; }
    // Optional hooks (alerts integration) — resolved at call time from deps
    function loadNwsAlerts() {
      if (typeof deps.loadNwsAlerts === 'function') return deps.loadNwsAlerts.apply(null, arguments);
    }
    function applyAlertsToPack() {
      if (typeof deps.applyAlertsToPack === 'function') return deps.applyAlertsToPack.apply(null, arguments);
    }
    function ensureNwsAlerts() {
      if (typeof deps.ensureNwsAlerts === 'function') return deps.ensureNwsAlerts.apply(null, arguments);
    }
    var FORECAST = deps.FORECAST;
    var GEOCODE = deps.GEOCODE;
    var AIR = deps.AIR;
    var FORECAST_Q = deps.FORECAST_Q;
    /* Light query for list rows. Falls back to the full query so a caller that forgets to
       pass it still gets correct (if larger) responses. */
    var FORECAST_Q_LIST = deps.FORECAST_Q_LIST || FORECAST_Q;
    var REFRESH_MS = deps.REFRESH_MS || (10 * 60 * 1000);

    const FETCH_MS = (deps && deps.FETCH_MS) || 14000;

    /** Merge caller signal with a timeout so hung Open-Meteo requests cannot freeze the list forever. */
    function withTimeoutSignal(outer, ms, options) {
      if (typeof AbortController !== 'function') return { signal: outer, cancel: function () {} };
      const finishLoading = window.DusklineLoading && !(options && options.quiet) ? window.DusklineLoading.begin() : function () {};
      const ctl = new AbortController();
      let timer = 0;
      const abortFromOuter = function () {
        try { ctl.abort(); } catch (e) {}
      };
      if (outer) {
        if (outer.aborted) abortFromOuter();
        else outer.addEventListener('abort', abortFromOuter, { once: true });
      }
      timer = window.setTimeout(abortFromOuter, ms || FETCH_MS);
      return {
        signal: ctl.signal,
        cancel: function () {
          finishLoading();
          if (timer) window.clearTimeout(timer);
          timer = 0;
          if (outer) {
            try { outer.removeEventListener('abort', abortFromOuter); } catch (e) {}
          }
        }
      };
    }

    async function fetchJson(url, signal) {
      const wrap = withTimeoutSignal(signal, FETCH_MS);
      try {
        const res = await fetch(url, { signal: wrap.signal });
        if (res.status === 429) {
          const err = new Error('HTTP 429');
          err.name = 'RateLimitError';
          err.retryAfter = res.headers.get('Retry-After');
          throw err;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        // Open-Meteo sometimes returns 200 + { error: true, reason: "..." }
        if (data && data.error) {
          const reason = String(data.reason || data.error || 'API error');
          const err = new Error(reason);
          err.name = /limit|429|rate/i.test(reason) ? 'RateLimitError' : 'ApiError';
          throw err;
        }
        return data;
      } finally {
        wrap.cancel();
      }
    }

    // ── Hybrid providers: NWS (US primary) + Open-Meteo (global / enrich / fallback) ──
    const NWS_BASE = 'https://api.weather.gov';
    const NWS_POINTS_LS = 'duskline-nws-points-v1';
    const NWS_POINTS_TTL = 7 * 24 * 60 * 60 * 1000;
    const nwsPointsMem = new Map();

    function roundCoordForNwsCache(n) {
      return Math.round(Number(n) * 10000) / 10000;
    }

    /**
     * NWS coverage: US states + DC + named territories. Country/country_code wins.
     * Never treat “in the featured catalog” as US — that list is global.
     * Without a country, do not guess via a CONUS bbox (Toronto/Vancouver sit inside it).
     */
    function countryLooksUs(raw) {
      const s = String(raw || '').trim();
      if (!s) return false;
      if (/^(us|usa|pr|gu|vi|as|mp)$/i.test(s)) return true;
      if (/^u\.s\.a?\.?$/i.test(s)) return true;
      if (/united states/i.test(s)) return true;
      return false;
    }

    function isLikelyUs(c) {
      if (!c || c.lat == null || c.lon == null) return false;
      const direct = c.country_code || c.country;
      if (direct) return countryLooksUs(direct);
      try {
        const hit = MAJOR.find(function (m) { return sameCity(m, c); });
        if (hit && (hit.country_code || hit.country)) {
          return countryLooksUs(hit.country_code || hit.country);
        }
      } catch (e) {}
      const admin = String(c.admin1 || '');
      if (/canada/i.test(admin) || /mexico/i.test(admin)) return false;
      // Deeplink ?lat=&lon= without a country: probe NWS (404 → Open-Meteo).
      if (c.tryNws) return true;
      // No country: Open-Meteo only. Locate/search persist country before loadCity.
      return false;
    }

    function getCachedNwsPoints(lat, lon) {
      const k = roundCoordForNwsCache(lat) + ',' + roundCoordForNwsCache(lon);
      if (nwsPointsMem.has(k)) return nwsPointsMem.get(k);
      try {
        const raw = localStorage.getItem(NWS_POINTS_LS);
        const all = raw ? JSON.parse(raw) : {};
        const hit = all[k];
        if (hit && hit.data && Date.now() - (hit.ts || 0) < NWS_POINTS_TTL) {
          nwsPointsMem.set(k, hit.data);
          return hit.data;
        }
      } catch (e) {}
      return null;
    }

    function setCachedNwsPoints(lat, lon, data) {
      const k = roundCoordForNwsCache(lat) + ',' + roundCoordForNwsCache(lon);
      nwsPointsMem.set(k, data);
      try {
        const raw = localStorage.getItem(NWS_POINTS_LS);
        const all = raw ? JSON.parse(raw) : {};
        all[k] = { ts: Date.now(), data: data };
        const keys = Object.keys(all);
        if (keys.length > 100) {
          keys.sort(function (a, b) { return (all[a].ts || 0) - (all[b].ts || 0); });
          keys.slice(0, keys.length - 70).forEach(function (x) { delete all[x]; });
        }
        localStorage.setItem(NWS_POINTS_LS, JSON.stringify(all));
      } catch (e) {}
    }

    function clearCachedNwsPoints(lat, lon) {
      const k = roundCoordForNwsCache(lat) + ',' + roundCoordForNwsCache(lon);
      nwsPointsMem.delete(k);
      try {
        const raw = localStorage.getItem(NWS_POINTS_LS);
        const all = raw ? JSON.parse(raw) : {};
        delete all[k];
        localStorage.setItem(NWS_POINTS_LS, JSON.stringify(all));
      } catch (e) {}
    }

    /** Full clear — used by Refresh so NWS grid points are re-fetched too */
    function clearAllNwsPointsCache() {
      nwsPointsMem.clear();
      try { localStorage.removeItem(NWS_POINTS_LS); } catch (e) {}
    }

    function shortForecastToCode(text, isNight) {
      const s = String(text || '').trim().toLowerCase();
      if (!s) return null;
      if (/thunder|t-?storm|lightning/.test(s)) return 95;
      if (/blizzard|heavy snow/.test(s)) return 75;
      if (/snow shower|flurries/.test(s)) return 85;
      if (/snow|wintry/.test(s)) return 73;
      if (/sleet|ice pellet/.test(s)) return 66;
      if (/freezing drizzle/.test(s)) return 56;
      if (/freezing rain/.test(s)) return 66;
      if (/heavy rain|torrential/.test(s)) return 65;
      if (/rain shower|showers/.test(s)) return 80;
      if (/drizzle/.test(s)) return 53;
      if (/rain/.test(s)) return 63;
      if (/fog|mist|haze/.test(s)) return 45;
      if (/overcast/.test(s)) return 3;
      if (/mostly cloudy|partly cloudy|partly sunny|mostly sunny|partly clear/.test(s)) return 2;
      if (/cloud/.test(s)) return 3;
      if (/clear|sunny|fair|hot|cold/.test(s)) return 0;
      return isNight ? 1 : 2;
    }

    function parseWindMphToMs(str) {
      if (str == null) return null;
      if (typeof str === 'number' && Number.isFinite(str)) return str * 0.44704;
      const m = String(str).match(/(\d+)(?:\s*to\s*(\d+))?/i);
      if (!m) return null;
      const a = Number(m[1]);
      const b = m[2] != null ? Number(m[2]) : a;
      return ((a + b) / 2) * 0.44704;
    }

    function parseWindDir(str) {
      if (str == null) return null;
      if (typeof str === 'number' && Number.isFinite(str)) return str;
      const dirs = {
        N: 0, NNE: 22, NE: 45, ENE: 67, E: 90, ESE: 112, SE: 135, SSE: 157,
        S: 180, SSW: 202, SW: 225, WSW: 247, W: 270, WNW: 292, NW: 315, NNW: 337
      };
      const s = String(str).trim().toUpperCase();
      if (dirs[s] != null) return dirs[s];
      const n = parseInt(s, 10);
      return Number.isFinite(n) ? n : null;
    }

    function nwsTempToC(temp, unit) {
      if (temp == null || !Number.isFinite(Number(temp))) return null;
      const u = String(unit || 'F').toUpperCase();
      const t = Number(temp);
      return u === 'C' ? t : (t - 32) * 5 / 9;
    }

    function normalizeNws(city, points, forecast, hourlyDoc) {
      const periods = (forecast && forecast.properties && forecast.properties.periods) || [];
      const hPeriods = (hourlyDoc && hourlyDoc.properties && hourlyDoc.properties.periods) || [];
      const now = Date.now();
      let curP = null;
      for (let i = 0; i < hPeriods.length; i++) {
        const t0 = new Date(hPeriods[i].startTime).getTime();
        const t1 = hPeriods[i].endTime ? new Date(hPeriods[i].endTime).getTime() : t0 + 3600000;
        if (now >= t0 && now < t1) { curP = hPeriods[i]; break; }
        if (t0 > now) { curP = hPeriods[Math.max(0, i - 1)] || hPeriods[i]; break; }
      }
      if (!curP) curP = hPeriods[0] || periods[0] || null;
      const isNight = !!(curP && curP.isDaytime === false);
      // Do not invent a partly-cloudy/clear condition when NWS has no current
      // period. Open-Meteo enrichment can supply the missing current values.
      const code = curP ? shortForecastToCode(curP.shortForecast, isNight) : null;
      const tempC = curP ? nwsTempToC(curP.temperature, curP.temperatureUnit) : null;

      const current = {
        time: curP && curP.startTime,
        temperature_2m: tempC,
        weather_code: code,
        wind_speed_10m: parseWindMphToMs(curP && curP.windSpeed),
        wind_direction_10m: parseWindDir(curP && curP.windDirection)
      };

      const hTime = [];
      const hTemp = [];
      const hCode = [];
      const hPop = [];
      const hWind = [];
      const hDir = [];
      hPeriods.slice(0, 72).forEach(function (p) {
        hTime.push(p.startTime);
        hTemp.push(nwsTempToC(p.temperature, p.temperatureUnit));
        hCode.push(shortForecastToCode(p.shortForecast, p.isDaytime === false));
        const pop = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
        hPop.push(pop != null ? pop : null);
        hWind.push(parseWindMphToMs(p.windSpeed));
        hDir.push(parseWindDir(p.windDirection));
      });

      const byDay = {};
      periods.forEach(function (p) {
        const day = String(p.startTime || '').slice(0, 10);
        if (!day) return;
        if (!byDay[day]) byDay[day] = { max: -Infinity, min: Infinity, code: null };
        const c = nwsTempToC(p.temperature, p.temperatureUnit);
        if (c != null) {
          if (p.isDaytime === true) byDay[day].max = Math.max(byDay[day].max, c);
          if (p.isDaytime === false) byDay[day].min = Math.min(byDay[day].min, c);
        }
        if (p.isDaytime && p.shortForecast) byDay[day].code = shortForecastToCode(p.shortForecast, false);
      });
      const days = Object.keys(byDay).sort().slice(0, 10);
      const daily = {
        time: days,
        temperature_2m_max: days.map(function (d) {
          return Number.isFinite(byDay[d].max) ? byDay[d].max : null;
        }),
        temperature_2m_min: days.map(function (d) {
          return Number.isFinite(byDay[d].min) && byDay[d].min !== Infinity ? byDay[d].min : null;
        }),
        weather_code: days.map(function (d) { return byDay[d].code; })
      };

      const tz = points && points.properties && points.properties.timeZone;
      const weather = {
        timezone: tz,
        current: current,
        hourly: {
          time: hTime,
          temperature_2m: hTemp,
          weather_code: hCode,
          precipitation_probability: hPop,
          wind_speed_10m: hWind,
          wind_direction_10m: hDir
        },
        daily: daily
      };

      return {
        city: city,
        weather: weather,
        air: null,
        fetchedAt: Date.now(),
        source: 'nws',
        needsEnrich: true,
        nwsGrid: points && points.properties ? {
          office: points.properties.gridId,
          gridX: points.properties.gridX,
          gridY: points.properties.gridY,
          forecast: points.properties.forecast,
          forecastHourly: points.properties.forecastHourly
        } : null
      };
    }

    async function nwsFetchJson(url, signal, retry, options) {
      const wrap = withTimeoutSignal(signal, FETCH_MS, options);
      try {
        const res = await fetch(url, {
          signal: wrap.signal,
          headers: { 'Accept': 'application/geo+json' }
        });
        if (res.status === 429) {
          const err = new Error('NWS 429');
          err.name = 'RateLimitError';
          err.retryAfter = res.headers.get('Retry-After');
          throw err;
        }
        if (res.status === 403) {
          const err = new Error('NWS 403');
          err.name = 'NwsForbidden';
          throw err;
        }
        if (res.status === 404) {
          const err = new Error('NWS 404');
          err.name = 'NwsNotFound';
          throw err;
        }
        if (!res.ok) throw new Error('NWS HTTP ' + res.status);
        return await res.json();
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        if (!retry && e && e.name === 'RateLimitError') {
          wrap.cancel();
          await W.networkPolicy.wait(W.networkPolicy.retryDelay(e.retryAfter, 0), signal);
          if (signal && signal.aborted) throw e;
          return nwsFetchJson(url, signal, true, options);
        }
        throw e;
      } finally {
        wrap.cancel();
      }
    }

    async function loadNwsCity(c, signal, light) {
      const lat = roundCoordForNwsCache(c.lat);
      const lon = roundCoordForNwsCache(c.lon);
      let points = getCachedNwsPoints(lat, lon);
      if (!points) {
        points = await nwsFetchJson(NWS_BASE + '/points/' + lat + ',' + lon, signal);
        setCachedNwsPoints(lat, lon, points);
      }
      const props = points.properties || {};
      if (!props.forecast) throw new Error('NWS missing forecast URL');

      async function loadForecasts(pt) {
        const p = pt.properties || {};
        const pair = await Promise.all([
          nwsFetchJson(p.forecast, signal),
          p.forecastHourly && !light
            ? nwsFetchJson(p.forecastHourly, signal).catch(function () { return null; })
            : Promise.resolve(null)
        ]);
        return { forecast: pair[0], hourly: pair[1], points: pt };
      }

      let result;
      try {
        result = await loadForecasts(points);
      } catch (e) {
        if (e && e.name === 'NwsNotFound') {
          clearCachedNwsPoints(lat, lon);
          points = await nwsFetchJson(NWS_BASE + '/points/' + lat + ',' + lon, signal);
          setCachedNwsPoints(lat, lon, points);
          result = await loadForecasts(points);
        } else {
          throw e;
        }
      }
      // Alerts loaded on detail open (not list) to avoid N× alert requests.
      const pack = normalizeNws(c, result.points, result.forecast, result.hourly);
      pack.alerts = null; // pending — filled by ensureNwsAlerts
      return pack;
    }

    // Optional air-quality enrichment never blocks the weather response.
    const airEpochs = new Map();
    const appliedAirEpochs = new Map();
    const forecastEpochs = new Map();
    function startAir(cities, signal) {
      const requestedAt=Date.now();
      const epochs = cities.map(function (city) {
        const key = cityKey(city), epoch = (airEpochs.get(key) || 0) + 1;
        airEpochs.set(key, epoch); return epoch;
      });
      // Include both ends of the next day's planning intervals on a primary
      // request. Horizon and batches of saved places keep their light query.
      const outlook = cities.length === 1 && deps.isPrimary?.(cities[0])
        ? '&hourly=us_aqi,european_aqi&forecast_hours=25' : '';
      const url = AIR + '?latitude=' + cities.map(c=>c.lat).join(',') + '&longitude=' + cities.map(c=>c.lon).join(',') + '&current=us_aqi,pm2_5,pm10,european_aqi&timezone=auto' + outlook;
      const promise = fetchJson(url, signal).catch(function () { return null; });
      return function (packs) {
        const ready = promise.then(function (raw) {
          if (!raw || signal && signal.aborted) return;
          const readings = Array.isArray(raw) ? raw : [raw];
          packs.forEach(function (pack, index) {
            const key = cityKey(cities[index]);
            if (!pack || !pack.weather || (appliedAirEpochs.get(key) || 0)>epochs[index] || !readings[index]) return;
            const latest = cache.get(key);
            if(latest && latest.air && latest.air._detailFetchedAt>requestedAt) return;
            appliedAirEpochs.set(key,epochs[index]);
            pack.air = Object.assign({},pack.air,readings[index],{current:Object.assign({},pack.air && pack.air.current,readings[index].current)});
            if (latest && latest.weather) {
              latest.air = Object.assign({},latest.air,readings[index],{current:Object.assign({},latest.air && latest.air.current,readings[index].current)}); cache.set(key, latest);
              if (typeof deps.onCityLoaded === 'function') deps.onCityLoaded(cities[index], latest);
            }
          });
        });
        packs.forEach(function (pack) { if (pack) pack._airReady = ready; });
        return ready;
      };
    }

    async function loadOpenMeteoCity(c, signal, light) {
      const wUrl = FORECAST + '?latitude=' + c.lat + '&longitude=' + c.lon + '&'
        + (light ? FORECAST_Q_LIST : FORECAST_Q);
      const attachAir = startAir([c], signal);
      async function once() {
        const weather = await fetchJson(wUrl, signal);
        const pack = {weather:weather, air:null, fetchedAt:Date.now(), city:c,
          source:'open-meteo', needsEnrich:!!light, light:!!light};
        attachAir([pack]);
        return pack;
      }

      try {
        let packed;
        try {
          packed = await once();
        } catch (e) {
          if (e && (e.name === 'RateLimitError' || (e.message && e.message.indexOf('429') >= 0))) {
            await W.networkPolicy.wait(W.networkPolicy.retryDelay(e.retryAfter, 0), signal);
            if (signal && signal.aborted) throw e;
            packed = await once();
          } else {
            throw e;
          }
        }
        if (!packed.weather || !packed.weather.current) {
          return { error: true, city: c, fetchedAt: 0 };
        }
        return packed;
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        return { error: true, city: c, fetchedAt: 0 };
      }
    }

    async function enrichWithOpenMeteo(pack, signal, prefetched) {
      if (!pack || !pack.weather || !pack.city || pack.error) return pack;
      try {
        const om = prefetched || await loadOpenMeteoCity(pack.city, signal);
        if (!om || !om.weather || !om.weather.current) {
          pack.needsEnrich = true;
          pack.enrichmentError = true;
          return pack;
        }
        const cur = pack.weather.current || {};
        const ocur = om.weather.current || {};
        ['temperature_2m', 'weather_code', 'relative_humidity_2m', 'apparent_temperature', 'surface_pressure', 'visibility', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'dew_point_2m', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'is_day'].forEach(function (k) {
          if (cur[k] == null && ocur[k] != null) cur[k] = ocur[k];
        });
        if (ocur.precipitation != null) cur.precipitation = ocur.precipitation;
        pack.weather.current = cur;

        const d = pack.weather.daily || {};
        const od = om.weather.daily || {};
        /* Union NWS + Open-Meteo calendars. NWS is often 7 days; OM is 10.
           Keep NWS temps when present, fill gaps, and append extra OM days. */
        (function unionDailyCalendar() {
          const fields = [
            'weather_code',
            'temperature_2m_max',
            'temperature_2m_min',
            'sunrise',
            'sunset',
            'uv_index_max',
            'precipitation_sum',
            'precipitation_probability_max',
            'wind_gusts_10m_max'
          ];
          const byDay = {};
          function ingest(src) {
            if (!src || !src.time) return;
            for (let i = 0; i < src.time.length; i++) {
              const key = String(src.time[i] || '').slice(0, 10);
              if (!key) continue;
              if (!byDay[key]) byDay[key] = {};
              const row = byDay[key];
              for (let f = 0; f < fields.length; f++) {
                const name = fields[f];
                const arr = src[name];
                if (!arr) continue;
                const v = arr[i];
                if (v == null || v === '') continue;
                if (row[name] == null) {
                  row[name] = v;
                  continue;
                }
                // The first provider owns valid values; enrichment only fills gaps.
              }
            }
          }
          ingest(d);
          ingest(od);
          const keys = Object.keys(byDay).sort();
          if (!keys.length) return;
          const out = { time: keys };
          fields.forEach(function (name) {
            out[name] = keys.map(function (k) {
              const v = byDay[k][name];
              return v == null ? null : v;
            });
          });
          pack.weather.daily = out;
        })();

        const h = pack.weather.hourly || {};
        const oh = om.weather.hourly || {};
        /*
         * NWS hourly is forward-looking from “now”, so late evening only has ~1–3
         * hours left in the local calendar day — charts looked broken (2 dots).
         * Open-Meteo (with past_days=1) spans a full local day 00–23. Prefer the
         * OM hourly grid for detail charts while keeping NWS-derived current fields.
         */
        if (oh.time && oh.time.length >= 12) {
          const merged = {
            time: oh.time.slice(),
            temperature_2m: oh.temperature_2m || h.temperature_2m || null,
            apparent_temperature: oh.apparent_temperature || h.apparent_temperature || null,
            weather_code: oh.weather_code || h.weather_code || null,
            relative_humidity_2m: oh.relative_humidity_2m || h.relative_humidity_2m || null,
            surface_pressure: oh.surface_pressure || h.surface_pressure || null,
            precipitation: oh.precipitation || h.precipitation || null,
            precipitation_probability: oh.precipitation_probability || h.precipitation_probability || null,
            wind_speed_10m: oh.wind_speed_10m || h.wind_speed_10m || null,
            wind_gusts_10m: oh.wind_gusts_10m || h.wind_gusts_10m || null,
            wind_direction_10m: oh.wind_direction_10m || h.wind_direction_10m || null,
            cloud_cover: oh.cloud_cover,
            cloud_cover_low: oh.cloud_cover_low,
            cloud_cover_mid: oh.cloud_cover_mid,
            cloud_cover_high: oh.cloud_cover_high,
            visibility: oh.visibility,
            dew_point_2m: oh.dew_point_2m,
            uv_index: oh.uv_index || h.uv_index || null
          };
          pack.weather.hourly = merged;
          if (om.weather.timezone && !pack.weather.timezone) {
            pack.weather.timezone = om.weather.timezone;
          }
        } else {
          ['relative_humidity_2m', 'apparent_temperature', 'surface_pressure', 'uv_index', 'precipitation', 'precipitation_probability', 'wind_gusts_10m'].forEach(function (k) {
            if ((h[k] == null || !h[k].length) && oh[k] && oh[k].length) h[k] = oh[k];
          });
          if ((!h.time || !h.time.length) && oh.time) {
            h.time = oh.time;
            if (oh.temperature_2m) h.temperature_2m = oh.temperature_2m;
            if (oh.weather_code) h.weather_code = oh.weather_code;
          }
          pack.weather.hourly = h;
        }

        if (!pack.air && om.air) pack.air = om.air;
        if (om._airReady) pack._airReady = om._airReady;
        pack.source = pack.source === 'nws' || pack.source === 'nws+om' ? 'nws+om' : pack.source;
        pack.needsEnrich = false;
        pack.enrichmentError = false;
        pack.enrichedAt = Date.now();
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        pack.needsEnrich = true;
      }
      return pack;
    }

    /**
     * Load one city.
     * US: NWS + Open-Meteo enrichment → Open-Meteo fallback
     * Non-US: Open-Meteo only
     * opts.enrich: Open-Meteo gap-fill after NWS (detail open only)
     * opts.forceFetch: bypass TTL cache (manual/auto refresh)
     */
    async function loadCity(c, signal, opts) {
      opts = opts || {};
      const key = cityKey(c);
      const hit = cache.get(key);
      if (hit && hit.city) hit.city = Object.assign({},hit.city,c);
      if (!opts.forceFetch && hit && hit.weather && Date.now() - hit.fetchedAt < REFRESH_MS - 5000) {
        const wantsNws = opts.nwsUpgrade && isLikelyUs(c)
          && hit.source !== 'nws' && hit.source !== 'nws+om';
        if (wantsNws) {
          /* fall through so a fast Open-Meteo list pack can be upgraded */
        } else if (opts.enrich && hit.needsEnrich) {
          const epoch = (forecastEpochs.get(key) || 0) + 1;
          forecastEpochs.set(key, epoch);
          const en = await enrichWithOpenMeteo(hit, signal);
          if (forecastEpochs.get(key) !== epoch) return cache.get(key) || en;
          cache.set(key, en);
          return en;
        } else {
          return hit;
        }
      }

      const epoch=(forecastEpochs.get(key) || 0)+1;forecastEpochs.set(key,epoch);
      let pack = null;
      const light = opts.enrich === false;
      if (isLikelyUs(c)) {
        // Forecast only here. Alerts load on detail / a later prefetch so list
        // boot does not fire N× /alerts/active alongside NWS grid fetches.
        /* Only a full pack can serve as the enrichment source: merging a light one would
           leave the detail without hourly or sunrise data. */
        const cachedOm = (!opts.forceFetch && hit && hit.weather && !hit.error && !hit.light
          && (hit.source === 'open-meteo' || hit.source === 'nws+om')) ? hit : null;
        const omPromise = (opts.prefetchedOm && opts.prefetchedOm.weather
          && !opts.prefetchedOm.error && (light || !opts.prefetchedOm.light))
          ? Promise.resolve(opts.prefetchedOm)
          : (cachedOm ? Promise.resolve(cachedOm) : loadOpenMeteoCity(c, signal, light));
        const results = await Promise.all([
          loadNwsCity(c, signal, light).catch(function (e) {
            if (e && e.name === 'AbortError') throw e;
            return null;
          }),
          omPromise
        ]);
        let nws = results[0];
        const om = results[1];
        // If the lightweight current provider is down, recover current readings
        // from NWS hourly data rather than presenting a daily high as "now".
        if (light && nws && nws.weather && (!om || !om.weather)) {
          const hourlyFallback = await loadNwsCity(c, signal, false).catch(function (error) {
            if (error && error.name === 'AbortError') throw error;
            return null;
          });
          if (hourlyFallback && hourlyFallback.weather) nws = hourlyFallback;
          if (!nws.weather.hourly || !nws.weather.hourly.time || !nws.weather.hourly.time.length) {
            nws.weather.current.temperature_2m = null;
            nws.weather.current.time = null;
          }
        }
        if (nws && nws.weather && !nws.error) {
          pack = await enrichWithOpenMeteo(nws, signal, om);
          // A daily NWS period is a high/low forecast, not a current reading.
          // Lightweight lists use Open-Meteo current conditions and NWS daily outlooks.
          if (light && om && om.weather && om.weather.current) {
            pack.weather.current = Object.assign({}, pack.weather.current, om.weather.current);
          }
        } else {
          pack = om;
        }
        if (light && pack && pack.weather) { pack.light = !(pack.weather.hourly && pack.weather.hourly.time && pack.weather.hourly.time.length); pack.needsEnrich = pack.light; }
        if (pack && pack.weather && !pack.error && pack.alerts === undefined) {
          pack.alerts = null;
          pack._alertsLoading = false;
        }
      } else {
        pack = await loadOpenMeteoCity(c, signal);
      }

      if (pack && pack.weather && opts.enrich && pack.needsEnrich) {
        pack = await enrichWithOpenMeteo(pack, signal);
      }

      if(forecastEpochs.get(key)!==epoch) return cache.get(key) || pack;
      if (pack && pack.weather) cache.set(key, pack);
      else if (hit && hit.weather) {
        pack = Object.assign({}, hit, { stored: true });
        cache.set(key, pack);
      }
      else if (pack) cache.set(key, pack);
      return pack || { error: true, city: c, fetchedAt: 0 };
    }

    var listAbortCtl = null;
    function abortListLoads() {
      if (listAbortCtl) {
        try { listAbortCtl.abort(); } catch (e) {}
        listAbortCtl = null;
      }
    }

    async function loadCityBatchOm(cities, signal, light) {
      if (!cities.length) return [];
      const epochs=cities.map(city=>{const key=cityKey(city),epoch=(forecastEpochs.get(key) || 0)+1;forecastEpochs.set(key,epoch);return epoch;});
      const lats = cities.map(function (c) { return c.lat; }).join(',');
      const lons = cities.map(function (c) { return c.lon; }).join(',');
      const wUrl = FORECAST + '?latitude=' + lats + '&longitude=' + lons + '&'
        + (light ? FORECAST_Q_LIST : FORECAST_Q);
      const attachAir = startAir(cities, signal);
      const weatherRaw = await fetchJson(wUrl, signal);
      const weatherList = Array.isArray(weatherRaw) ? weatherRaw : [weatherRaw];
      const now = Date.now();
      const packs = cities.map(function (c, i) {
        const weather = weatherList[i];
        if (!weather || !weather.current) {
          return { error: true, city: c, fetchedAt: 0 };
        }
        return {
          weather: weather,
          _forecastEpoch:epochs[i],
          air: null,
          fetchedAt: now,
          city: c,
          source: 'open-meteo',
          needsEnrich: !!light,
          light: !!light
        };
      });
      attachAir(packs);
      return packs;
    }

    async function loadMany(cities, opts) {
      opts = opts || {};
      const forceFetch = !!opts.forceFetch;
      const onCityLoaded = typeof deps.onCityLoaded === 'function' ? deps.onCityLoaded : function () {};
      abortListLoads();
      listAbortCtl = typeof AbortController === 'function' ? new AbortController() : null;
      const myCtl = listAbortCtl;
      const signal = listAbortCtl ? listAbortCtl.signal : undefined;
      const total = cities.length;
      const out = new Array(total);

      const usIdx = [];
      for (let i = 0; i < cities.length; i++) {
        if (isLikelyUs(cities[i])) usIdx.push(i);
      }

      async function nwsWorker(queue) {
        while (queue.length) {
          if (signal && signal.aborted) return;
          const idx = queue.shift();
          if(out[idx] && out[idx].weather && !out[idx].light) continue;
          try {
            out[idx] = await loadCity(cities[idx], signal, {
              enrich: false,
              forceFetch: forceFetch,
              nwsUpgrade: true,
              prefetchedOm: cache.get(cityKey(cities[idx]))
            });
          } catch (e) {
            if (e && e.name === 'AbortError') return;
            const previous = cache.get(cityKey(cities[idx]));
            out[idx] = previous && previous.weather
              ? Object.assign({}, previous, { stored: true })
              : { error: true, city: cities[idx], fetchedAt: 0 };
          }
          cache.set(cityKey(cities[idx]), out[idx]);
          onCityLoaded(cities[idx], out[idx]);
        }
      }

      async function fillOm(indices) {
        if (!indices.length || (signal && signal.aborted)) return;
        const omCities = indices.map(function (i) { return cities[i]; });
        const CHUNK = 20;
        try {
          for (let start = 0; start < omCities.length; start += CHUNK) {
            if (signal && signal.aborted) break;
            const slice = omCities.slice(start, start + CHUNK);
            const sliceIdx = indices.slice(start, start + CHUNK);
            let packs;
            try {
              packs = await loadCityBatchOm(slice, signal, true);
            } catch (e) {
              if (e && e.name === 'AbortError') throw e;
              if (e && e.name === 'RateLimitError') {
                await W.networkPolicy.wait(W.networkPolicy.retryDelay(e.retryAfter, 0), signal);
                packs = await loadCityBatchOm(slice, signal, true);
              } else {
                packs = [];
                let cursor = 0;
                packs = new Array(slice.length);
                await Promise.all(Array.from({length: Math.min(3, slice.length)}, async function () {
                  while (cursor < slice.length && !(signal && signal.aborted)) {
                    const j = cursor++;
                    const pack = await loadOpenMeteoCity(slice[j], signal, true);
                    const idx = sliceIdx[j], previous = cache.get(cityKey(cities[idx]));
                    packs[j] = pack && pack.weather ? pack : previous && previous.weather ? Object.assign({}, previous, {stored:true}) : pack;
                    out[idx] = packs[j];
                    cache.set(cityKey(cities[idx]), packs[j]);
                    onCityLoaded(cities[idx], packs[j]);
                  }
                }));
              }
            }
            for (let j = 0; j < packs.length; j++) {
              const idx = sliceIdx[j];
              if (out[idx] && out[idx].weather && !out[idx].error) continue;
              const previous = cache.get(cityKey(cities[idx]));
              if(packs[j] && packs[j]._forecastEpoch && forecastEpochs.get(cityKey(cities[idx]))!==packs[j]._forecastEpoch) {out[idx]=previous || packs[j];continue;}
              out[idx] = packs[j] && packs[j].weather ? packs[j]
                : previous && previous.weather ? Object.assign({}, previous, { stored: true }) : packs[j];
              cache.set(cityKey(cities[idx]), out[idx]);
              onCityLoaded(cities[idx], out[idx]);
            }
          }
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          for (let k = 0; k < indices.length; k++) {
            const idx = indices[k];
            if (out[idx] && out[idx].weather) continue;
            const previous = cache.get(cityKey(cities[idx]));
            out[idx] = previous && previous.weather
              ? Object.assign({}, previous, { stored: true })
              : { error: true, city: cities[idx], fetchedAt: 0 };
            cache.set(cityKey(cities[idx]), out[idx]);
            onCityLoaded(cities[idx], out[idx]);
          }
        }
      }

      const allIdx = [];
      for (let i = 0; i < cities.length; i++) allIdx.push(i);
      /* Open-Meteo batch first so the list fills in one pass (calendar-day H/L). */
      await fillOm(allIdx);
      const usQueue = usIdx.slice();
      await Promise.all([nwsWorker(usQueue), nwsWorker(usQueue), nwsWorker(usQueue)]);

      const needOm = [];
      for (let i = 0; i < cities.length; i++) {
        if (!out[i] || out[i].error || !out[i].weather) needOm.push(i);
      }
      await fillOm(needOm);

      for (let i = 0; i < total; i++) {
        if (!out[i]) {
          out[i] = { error: true, city: cities[i], fetchedAt: 0 };
          cache.set(cityKey(cities[i]), out[i]);
          onCityLoaded(cities[i], out[i]);
        }
      }

      if (signal && signal.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      if (myCtl && listAbortCtl !== myCtl) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      return out;
    }

    function loadingTask(task) {
      return function () {
        const args = arguments;
        const run = function () { return task.apply(null,args); };
        return window.DusklineLoading ? window.DusklineLoading.run(run) : run();
      };
    }

    return {
      withTimeoutSignal: withTimeoutSignal,
      fetchJson: fetchJson,
      getCachedNwsPoints: getCachedNwsPoints,
      setCachedNwsPoints: setCachedNwsPoints,
      clearCachedNwsPoints: clearCachedNwsPoints,
      clearAllNwsPointsCache: clearAllNwsPointsCache,
      normalizeNws: normalizeNws,
      nwsFetchJson: function (url,signal,retry,options) {
        if (options && options.quiet) return nwsFetchJson(url,signal,retry,options);
        return loadingTask(nwsFetchJson)(url,signal,retry,options);
      },
      loadNwsCity: loadNwsCity,
      loadOpenMeteoCity: loadOpenMeteoCity,
      enrichWithOpenMeteo: enrichWithOpenMeteo,
      loadCity: loadingTask(loadCity),
      loadCityBatchOm: loadCityBatchOm,
      loadMany: loadingTask(loadMany),
      abortListLoads: abortListLoads,
      isLikelyUs: isLikelyUs
    };
  };
})(window);
