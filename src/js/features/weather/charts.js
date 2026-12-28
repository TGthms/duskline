'use strict';
/* Duskline — weather/charts.js */
(function (global) {
  var W = global.DusklineWeather;
  if (!W || !W.active) return;

  W.factories.charts = function createChartsModule(deps) {
    deps = deps || {};
    /* Formatters: app.js is canonical; deps.xxx is a pass-through, fallbacks are last resort. */
    function t(k, f) { return typeof deps.t === 'function' ? deps.t(k, f) : (f || k); }
    function escapeHtml(s) { return typeof deps.escapeHtml === 'function' ? deps.escapeHtml(s) : String(s == null ? '' : s); }
    function fmtTemp(c) { return typeof deps.fmtTemp === 'function' ? deps.fmtTemp(c) : String(c); }
    function fmtWind(v) { return typeof deps.fmtWind === 'function' ? deps.fmtWind(v) : String(v == null ? '—' : v); }
    function fmtPress(v) { return typeof deps.fmtPress === 'function' ? deps.fmtPress(v) : String(v == null ? '—' : v); }
    function fmtPrecip(v) { return typeof deps.fmtPrecip === 'function' ? deps.fmtPrecip(v) : String(v == null ? '—' : v); }
    function degToCompass(d) { return typeof deps.degToCompass === 'function' ? deps.degToCompass(d) : ''; }
    function lang() { return typeof deps.lang === 'function' ? deps.lang() : 'en'; }
    function localeTag() { return typeof deps.localeTag === 'function' ? deps.localeTag() : 'en-US'; }
    function motionLevel() { return typeof deps.motionLevel === 'function' ? deps.motionLevel() : 'full'; }
    function formatClock(iso, zone) { return typeof deps.formatClock === 'function' ? deps.formatClock(iso, zone) : ''; }
    function formatChartAxisHour(iso, zone) { return typeof deps.formatChartAxisHour === 'function' ? deps.formatChartAxisHour(iso, zone) : ''; }
    function useF() { return typeof deps.useF === 'function' ? deps.useF() : false; }
    function condIcon(code, night, cls) { return typeof deps.condIcon === 'function' ? deps.condIcon(code, night, cls) : ''; }
    function condLabel(code) { return typeof deps.condLabel === 'function' ? deps.condLabel(code) : ''; }

    /**
     * Apple Weather–style temp → RGB (°C absolute). Cold blues → warm yellows → hot reds.
     * Independent of display unit; internal data is always Celsius.
     */
    function tempToBarColor(c) {
      if (c == null || !Number.isFinite(c)) return 'rgb(142,142,147)';
      const stops = [
        { t: -20, c: [110, 90, 210] },
        { t: -10, c: [80, 100, 230] },
        { t: 0, c: [70, 140, 255] },
        { t: 8, c: [70, 190, 235] },
        { t: 14, c: [100, 210, 160] },
        { t: 20, c: [180, 220, 90] },
        { t: 26, c: [255, 210, 60] },
        { t: 32, c: [255, 150, 45] },
        { t: 38, c: [255, 90, 45] },
        { t: 44, c: [220, 45, 40] }
      ];
      if (c <= stops[0].t) {
        return 'rgb(' + stops[0].c[0] + ',' + stops[0].c[1] + ',' + stops[0].c[2] + ')';
      }
      if (c >= stops[stops.length - 1].t) {
        const last = stops[stops.length - 1].c;
        return 'rgb(' + last[0] + ',' + last[1] + ',' + last[2] + ')';
      }
      for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        if (c >= a.t && c <= b.t) {
          const u = (c - a.t) / (b.t - a.t || 1);
          const r = Math.round(a.c[0] + (b.c[0] - a.c[0]) * u);
          const g = Math.round(a.c[1] + (b.c[1] - a.c[1]) * u);
          const bl = Math.round(a.c[2] + (b.c[2] - a.c[2]) * u);
          return 'rgb(' + r + ',' + g + ',' + bl + ')';
        }
      }
      return 'rgb(255,210,60)';
    }

    function dailyTodayKey(timeZone) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: timeZone || undefined,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(new Date());
      } catch (e) {
        return new Date().toISOString().slice(0, 10);
      }
    }

    function dailySliceStart(times, timeZone) {
      const todayKey = dailyTodayKey(timeZone);
      let start = times.length;
      for (let i = 0; i < times.length; i++) {
        if (String(times[i] || '').slice(0, 10) >= todayKey) { start = i; break; }
      }
      return start;
    }

    function dailySliceCount(daily, opts) {
      opts = opts || {};
      daily = daily || {};
      const times = daily.time || [];
      const highs = daily.temperature_2m_max || [];
      const lows = daily.temperature_2m_min || [];
      const base = dailySliceStart(times, opts.timeZone);
      const start = base + Math.max(0, Math.floor(opts.startOffset || 0)) + (opts.skipToday && String(times[base] || '').slice(0,10) === dailyTodayKey(opts.timeZone) ? 1 : 0);
      return Math.min(Math.max(0, Math.min(10, opts.limit == null ? 10 : Math.floor(opts.limit))), Math.max(0, times.length - start), Math.max(0, highs.length - start), Math.max(0, lows.length - start));
    }

    function dailyBarsHtml(daily, opts) {
      opts = opts || {};
      const highs = daily.temperature_2m_max || [];
      const lows = daily.temperature_2m_min || [];
      const codes = daily.weather_code || [];
      const times = daily.time || [];
      let pops = daily.precipitation_probability_max || daily.precipitation_probability || null;
      // NWS path often has no daily pop — derive max POP per calendar day from hourly
      if (!pops && opts.hourly && Array.isArray(opts.hourly.time) && opts.hourly.precipitation_probability) {
        const byDay = {};
        for (let hi = 0; hi < opts.hourly.time.length; hi++) {
          const dk = String(opts.hourly.time[hi] || '').slice(0, 10);
          if (!dk) continue;
          const p = opts.hourly.precipitation_probability[hi];
          if (p == null || !Number.isFinite(Number(p))) continue;
          if (byDay[dk] == null || Number(p) > byDay[dk]) byDay[dk] = Number(p);
        }
        pops = times.map(function (t) { return byDay[String(t || '').slice(0, 10)]; });
      }
      const todayKey = dailyTodayKey(opts.timeZone);
      const base = dailySliceStart(times, opts.timeZone);
      const start = base + Math.max(0, Math.floor(opts.startOffset || 0)) + (opts.skipToday && String(times[base] || '').slice(0,10) === dailyTodayKey(opts.timeZone) ? 1 : 0);
      const sliceN = dailySliceCount(daily, opts);
      let weekMin = Infinity;
      let weekMax = -Infinity;
      for (let j = 0; j < sliceN; j++) {
        const i = start + j;
        if (lows[i] != null) weekMin = Math.min(weekMin, lows[i]);
        if (highs[i] != null) weekMax = Math.max(weekMax, highs[i]);
      }
      if (!Number.isFinite(weekMin) || !Number.isFinite(weekMax) || weekMax <= weekMin) {
        weekMin = 0; weekMax = 1;
      }
      const pad = Math.max(1, (weekMax - weekMin) * 0.04);
      weekMin -= pad;
      weekMax += pad;
      const span = weekMax - weekMin || 1;

      let nowC = null;
      if (opts.currentTemp != null && Number.isFinite(opts.currentTemp)) {
        nowC = opts.currentTemp;
      }

      let html = '<div class="weather-daily">';
      for (let j = 0; j < sliceN; j++) {
        const i = start + j;
        const dayKey = String(times[i] || '').slice(0, 10);
        const isToday = dayKey === todayKey;
        let day = '';
        try {
          day = isToday
            ? t('weather.today', 'Today')
            : new Date(times[i] + 'T12:00:00').toLocaleDateString(localeTag(), { weekday: 'short' });
        } catch (e) { day = ''; }
        const lo = lows[i];
        const hi = highs[i];
        const left = Math.max(0, Math.min(92, ((lo - weekMin) / span) * 100));
        let width = Math.max(6, ((hi - lo) / span) * 100);
        if (left + width > 100) width = 100 - left;
        const c0 = tempToBarColor(lo);
        const c1 = tempToBarColor(hi);
        const barBg = 'linear-gradient(90deg,' + c0 + ',' + c1 + ')';
        const icon = condIcon(codes[i], false);
        let fullDate = day;
        try {
          fullDate = new Intl.DateTimeFormat(localeTag(), {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
          }).format(new Date(dayKey + 'T12:00:00Z'));
        } catch (eDate) { /* keep the compact weekday fallback */ }

        // Precip % under icon when meaningful (Apple-style)
        let popHtml = '';
        if (pops && pops[i] != null && Number(pops[i]) >= 20) {
          popHtml = '<span class="weather-daily-pop">' + Math.round(Number(pops[i])) + '%</span>';
        }

        // Today: current-temp dot on the track
        let nowDot = '';
        if (isToday && nowC != null && hi != null && lo != null) {
          const nowLeft = Math.max(0, Math.min(100, ((nowC - weekMin) / span) * 100));
          nowDot = '<span class="weather-daily-now" style="left:' + nowLeft.toFixed(1) + '%" aria-hidden="true"></span>';
        }

        const highLabel = t('weather.high', 'H') + ' ' + fmtTemp(hi);
        const lowLabel = t('weather.low', 'L') + ' ' + fmtTemp(lo);
        const accessible = [fullDate, condLabel(codes[i]), highLabel, lowLabel,
          pops && pops[i] != null && Number(pops[i]) >= 20 ? Math.round(Number(pops[i])) + '%' : '']
          .filter(Boolean).join(', ');
        html += '<button type="button" class="weather-daily-row' + (isToday ? ' weather-daily-row--today' : '') + '"' +
          ' data-day-date="' + escapeHtml(dayKey) + '" aria-haspopup="dialog" aria-controls="weatherSheet"' +
          ' aria-label="' + escapeHtml(accessible) + '">' +
          '<span class="weather-daily-day">' + escapeHtml(day) + '</span>' +
          '<span class="weather-daily-icon">' + icon + popHtml + '</span>' +
          '<span class="weather-daily-lo">' + escapeHtml(fmtTemp(lo)) + '</span>' +
          '<span class="weather-daily-track">' +
            '<span class="weather-daily-bar" style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%;background:' + barBg + '"></span>' +
            nowDot +
          '</span>' +
          '<span class="weather-daily-hi">' + escapeHtml(fmtTemp(hi)) + '</span>' +
        '</button>';
      }
      html += '</div>';
      return html;
    }

    /**
     * Rolling window of up to `hours` samples centered to include recent past + next hours.
     * When past_days is present, prefer ~now−6h through now+18h so the line isn’t “from now only”.
     */
    function hourlyWindow(hourly, hours, timeZone) {
      const times = hourly.time || [];
      if (!times.length) return { start: 0, end: 0, times: times };
      const n = hours || 24;
      const now = Date.now();
      const wantStartMs = now - 6 * 60 * 60 * 1000;
      let start = 0;
      for (let i = 0; i < times.length; i++) {
        let tMs = NaN;
        try {
          tMs = wallClockInZoneToUtcMs(times[i], timeZone);
        } catch (e) { continue; }
        if (Number.isFinite(tMs) && tMs >= wantStartMs - 30 * 60 * 1000) { start = i; break; }
      }
      if (times.length - start < n) {
        start = Math.max(0, times.length - n);
      }
      const end = Math.min(start + n, times.length);
      return { start: start, end: end, times: times };
    }

    /** YYYY-MM-DD in a timezone (en-CA is ISO-like). */
    function localDateKey(ms, timeZone) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: timeZone || undefined,
          year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date(ms));
      } catch (e) {
        try { return new Date(ms).toISOString().slice(0, 10); } catch (e2) { return ''; }
      }
    }

    /**
     * Calendar date for an hourly stamp.
     * Open-Meteo with timezone=auto returns wall-clock ISO without offset
     * ("2026-08-07T14:00") already in the *location* zone — use the YYYY-MM-DD
     * prefix. NWS ISO with offset is converted via timeZone.
     */
    function stampDateKey(iso, timeZone) {
      const s = String(iso || '');
      // Bare local wall time from OM (no Z / no ±offset)
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !/[zZ]$/.test(s) && !/[+-]\d{2}:\d{2}$/.test(s)) {
        return s.slice(0, 10);
      }
      try {
        const ms = new Date(s).getTime();
        if (Number.isFinite(ms)) return localDateKey(ms, timeZone);
      } catch (e) { /* ignore */ }
      return s.slice(0, 10);
    }

    /**
     * Full local calendar day (00–23) for charts — Apple Weather style.
     * Prefer a dense local day (≥12 hours). If the series only has the remaining
     * hours of “today” (NWS-style forward hourly), fall back to a 24h rolling window.
     */
    function hourlyLocalDay(hourly, timeZone) {
      const times = hourly.time || [];
      if (!times.length) return { start: 0, end: 0, times: times };
      const todayKey = localDateKey(Date.now(), timeZone);
      let start = -1;
      let end = -1;
      for (let i = 0; i < times.length; i++) {
        const key = stampDateKey(times[i], timeZone);
        if (!key) continue;
        if (key === todayKey) {
          if (start < 0) start = i;
          end = i + 1;
        } else if (start >= 0 && end > start) {
          // Contiguous block for today finished
          break;
        }
      }
      const dayLen = (start >= 0 && end > start) ? (end - start) : 0;
      // Sparse “today” (e.g. only 22:00–23:00 left) → prefer last 24 samples with data
      if (dayLen >= 12) return { start: start, end: end, times: times };
      return hourlyWindow(hourly, 24, timeZone);
    }

    /** Exact location-local calendar day selected from the daily forecast. */
    function hourlyDateWindow(hourly, timeZone, dateKey) {
      const times = hourly && hourly.time || [];
      if (!times.length || !dateKey) return { start: 0, end: 0, times: times };
      let start = -1;
      let end = -1;
      for (let i = 0; i < times.length; i++) {
        const key = stampDateKey(times[i], timeZone);
        if (key === dateKey) {
          if (start < 0) start = i;
          end = i + 1;
        } else if (start >= 0) {
          break;
        }
      }
      return start >= 0
        ? { start: start, end: end, times: times }
        : { start: 0, end: 0, times: times };
    }

    /**
     * Smooth open cubic path through points (Catmull–Rom → Bezier).
     * Avoids the jagged “connect the dots” look on hourly charts.
     */
    function smoothLinePath(pts) {
      if (!pts || pts.length < 2) return '';
      if (pts.length === 2) {
        return 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1)
          + ' L' + pts[1].x.toFixed(1) + ',' + pts[1].y.toFixed(1);
      }
      let d = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i === 0 ? 0 : i - 1];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[i + 2] || p2;
        // Gentle tension (÷6) — smooth without overshooting too hard on weather series
        let c1x = p1.x + (p2.x - p0.x) / 6;
        let c1y = p1.y + (p2.y - p0.y) / 6;
        let c2x = p2.x - (p3.x - p1.x) / 6;
        let c2y = p2.y - (p3.y - p1.y) / 6;
        // Soft-clamp Y so curves don’t spike wildly past local min/max
        const yLo = Math.min(p1.y, p2.y) - 12;
        const yHi = Math.max(p1.y, p2.y) + 12;
        c1y = Math.max(yLo, Math.min(yHi, c1y));
        c2y = Math.max(yLo, Math.min(yHi, c2y));
        d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1)
          + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1)
          + ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
      }
      return d;
    }

    /** True for series that must never plot below zero (axis or data pad). */
    function isNonNegativeSeries(key) {
      return /precipitation|uv_index|relative_humidity|wind_speed|visibility/.test(String(key || ''));
    }

    /** Wall-clock hour + minute as decimal hours from OM local ISO (…T14:30). */
    function stampLocalHour(iso, timeZone) {
      const m = String(iso || '').match(/T(\d{2}):(\d{2})/);
      if (m && !/[zZ]$|[+-]\d{2}:\d{2}$/.test(iso)) return Number(m[1]) + Number(m[2]) / 60;
      if (timeZone) {
        try {
          const parts = new Intl.DateTimeFormat('en-GB', {timeZone, hour:'numeric', minute:'numeric', hourCycle:'h23'}).formatToParts(new Date(iso));
          return Number(parts.find(part => part.type === 'hour').value) % 24 + Number(parts.find(part => part.type === 'minute').value) / 60;
        } catch (error) {}
      }
      try {
        const d = new Date(iso);
        if (!Number.isNaN(d.getTime())) return d.getHours() + d.getMinutes() / 60;
      } catch (e) { /* ignore */ }
      return 0;
    }

    /** Current hour (decimal) in a location IANA timezone. */
    function nowLocalHour(timeZone) {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: timeZone || undefined,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23'
        }).formatToParts(new Date());
        var h = 0, mi = 0;
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === 'hour') h = Number(parts[i].value) % 24;
          if (parts[i].type === 'minute') mi = Number(parts[i].value);
        }
        return h + mi / 60;
      } catch (e) {
        const d = new Date();
        return d.getHours() + d.getMinutes() / 60;
      }
    }

    /** Compact Y-axis label (no long units that clip). */
    function axisTickLabel(v, key, unitFmt) {
      if (v == null || !Number.isFinite(v)) return '';
      if (key === 'relative_humidity_2m' || key === 'precipitation_probability') return Math.round(v) + '%';
      if (key === 'precipitation_probability') return Math.round(v) + '%';
      if (key === 'uv_index') return String(Math.round(v * 10) / 10);
      if (key === 'precipitation') {
        try {
          return String(unitFmt(v)).replace(/\s*(in|mm|cm)\s*$/i, '').trim();
        } catch (e) {
          return String(Math.round(v * 10) / 10);
        }
      }
      if (key === 'surface_pressure') return String(Math.round(v));
      if (key === 'wind_speed_10m') {
        try {
          const s = unitFmt(v);
          return String(s).replace(/\s*(mph|km\/h|m\/s|kn|bft)\s*$/i, '').trim() || s;
        } catch (e2) {
          return String(Math.round(v));
        }
      }
      if (key === 'temperature_2m' || key === 'apparent_temperature') {
        try {
          return String(unitFmt(v)).replace(/°/g, '') + '°';
        } catch (e3) {
          return Math.round(v) + '°';
        }
      }
      try {
        const lab = unitFmt(v);
        if (lab && lab.length > 7) return String(Math.round(v * 10) / 10);
        return lab;
      } catch (e4) {
        return String(Math.round(v * 10) / 10);
      }
    }

    function pathThrough(pts) {
      return smoothLinePath(pts);
    }

    /** Apple-style scrub chart used by Wind, Hourly, Humidity, etc. */
    function buildTempChart(hourly, key, unitFmt, timeZone, dateKey, chartOptions) {
      chartOptions = chartOptions || {};
      const tz = timeZone || hourly.timezone || undefined;
      const { start, end, times } = dateKey
        ? hourlyDateWindow(hourly, tz, dateKey)
        : hourlyDateWindow(hourly, tz, localDateKey(Date.now(),tz));
      const vals = [];
      const weatherCodes = hourly.weather_code || [];
      for (let i = start; i < end; i++) {
        const v = hourly[key] && hourly[key][i];
        if (v == null || v === '' || !Number.isFinite(Number(v))) continue;
        vals.push({ i, t: times[i], v: Number(v), code: weatherCodes[i] == null ? null : Number(weatherCodes[i]) });
      }
      if (vals.length < 2) return '<p class="weather-chart-sub">—</p>';

      const nonNeg = isNonNegativeSeries(key);
      let dataMin = Math.min.apply(null, vals.map(function (d) { return d.v; }));
      let dataMax = Math.max.apply(null, vals.map(function (d) { return d.v; }));
      if (nonNeg) {
        dataMin = Math.max(0, dataMin);
        dataMax = Math.max(0, dataMax);
      }
      // Never invent negative headroom for non-negative series (precip/UV/humidity/wind)
      let min = dataMin;
      let max = dataMax;
      // Provider daily extremes can extend the scale while hourly points stay sampled.
      if (key === 'temperature_2m') {
        if (Number.isFinite(chartOptions.domainLow)) min = Math.min(min, chartOptions.domainLow);
        if (Number.isFinite(chartOptions.domainHigh)) max = Math.max(max, chartOptions.domainHigh);
      }
      const padAmt = (max - min) * 0.14 || (nonNeg ? Math.max(max * 0.15, key === 'uv_index' ? 1 : 0.5) : 1);
      if (nonNeg) {
        // Humidity: 0–100 scale (readable). Precip/UV/wind: floor 0, headroom above max only.
        if (key === 'relative_humidity_2m' || key === 'precipitation_probability') {
          min = 0;
          max = 100;
        } else if (key === 'uv_index') {
          min = 0;
          max = Math.max(11, dataMax + padAmt, 1);
        } else {
          min = 0;
          max = Math.max(dataMax + padAmt, dataMax > 0 ? dataMax + padAmt : padAmt);
          if (max <= 0) max = key === 'precipitation' ? 1 : 1;
        }
      } else {
        min -= padAmt;
        max += padAmt;
      }
      const span = (max - min) || 1;

      // Wide viewBox so the chart uses sheet width; padL fits compact Y labels
      const W = 400, H = 200, padL = 44, padR = 10, padT = 12, padB = 26;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const pts = vals.map(function (d, idx) {
        const x = padL + (idx / (vals.length - 1)) * plotW;
        const y = padT + (1 - (d.v - min) / span) * plotH;
        return { x: x, y: y, i: d.i, t: d.t, v: d.v, code: d.code };
      });

      // “Now” in the *location* timezone (wall-clock hours), not browser parse of bare ISO.
      // Prefer the latest sample at-or-before now — never wrap 23:00 → 00:00 on the right.
      const todayKey = localDateKey(Date.now(), tz);
      const chartTracksNow = !dateKey || dateKey === todayKey;
      let midIdx = 0;
      let midBest = Infinity;
      if (!chartTracksNow) {
        // A selected future day has no meaningful “now” marker. Start around its local noon.
        for (let mi = 0; mi < pts.length; mi++) {
          const distance = Math.abs(stampLocalHour(pts[mi].t, tz) - 12);
          if (distance < midBest) { midBest = distance; midIdx = mi; }
        }
      } else {
        let latest = -Infinity;
        for (let mi = 0; mi < pts.length; mi++) {
          const at = wallClockInZoneToUtcMs(pts[mi].t, tz);
          if (Number.isFinite(at) && at <= Date.now() && at > latest) {
            latest = at;
            midIdx = mi;
          }
        }
      }
      const restIdx = midIdx;
      if (chartOptions.initialIndex != null) {
        const requested = pts.findIndex(point => point.i === Number(chartOptions.initialIndex));
        if (requested >= 0) midIdx = requested;
      }
      const mid = pts[midIdx];

      // Split past / future at “now” (Apple: muted dashed past, solid future).
      // CRITICAL: never fall back to a full solid path when future is short (e.g. 11 PM) —
      // that painted over the dashed past and made the cursor look stuck at the right edge.
      const pastPts = chartTracksNow ? pts.slice(0, restIdx + 1) : [];
      const futurePts = chartTracksNow ? pts.slice(restIdx) : pts;
      const pastLine = pastPts.length >= 2 ? pathThrough(pastPts) : '';
      const futureLine = futurePts.length >= 2 ? pathThrough(futurePts) : '';
      const fullLine = pathThrough(pts);
      const last = pts[pts.length - 1];
      const first = pts[0];
      // Soft fill under the whole day (muted); future gets a stronger fill when present
      const area = fullLine
        + ' L' + last.x.toFixed(1) + ',' + (H - padB).toFixed(1)
        + ' L' + first.x.toFixed(1) + ',' + (H - padB).toFixed(1)
        + ' Z';
      let futureArea = '';
      if (futurePts.length >= 2) {
        futureArea = pathThrough(futurePts)
          + ' L' + last.x.toFixed(1) + ',' + (H - padB).toFixed(1)
          + ' L' + futurePts[0].x.toFixed(1) + ',' + (H - padB).toFixed(1)
          + ' Z';
      } else if (pastPts.length >= 2) {
        // Evening: almost all day is past — fill under the dashed region lightly
        futureArea = '';
      }

      const id = 'wxChart' + Math.random().toString(36).slice(2, 8);
      const payload = pts.map(function (p) { return { x: p.x, y: p.y, v: p.v, t: p.t, code: p.code }; });
      const initialRange = chartOptions.initialMode === 'range';
      const initialReadout = initialRange ? String(chartOptions.initialReadout || unitFmt(mid.v)) : unitFmt(mid.v);
      const initialSub = initialRange ? String(chartOptions.initialSub || '') : formatClock(mid.t, tz);
      const restReadout = String(chartOptions.initialReadout || unitFmt(dataMin) + ' – ' + unitFmt(dataMax));
      const restSub = chartOptions.initialSub || t('weather.dailyRange', 'Daily range');

      let grids = '';
      for (let g = 0; g < 4; g++) {
        const gy = padT + (g / 3) * plotH;
        grids += '<line class="wx-chart-grid" x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke-width="1"/>';
      }

      let labels = '';
      const yTicks = [
        { v: max, y: padT + 4 },
        { v: (max + min) / 2, y: padT + plotH / 2 + 4 },
        { v: min, y: padT + plotH }
      ];
      yTicks.forEach(function (tick) {
        // Never draw negative tick labels for non-negative series
        var tv = tick.v;
        if (nonNeg && tv < 0) tv = 0;
        const lab = axisTickLabel(tv, key, unitFmt);
        if (!lab) return;
        labels += '<text class="wx-chart-axis wx-chart-axis-y" x="' + (padL - 8).toFixed(1) + '" y="' + tick.y.toFixed(1) + '" font-size="10" font-weight="500" text-anchor="end" font-family="system-ui,-apple-system,BlinkMacSystemFont,sans-serif" font-variant-numeric="tabular-nums">' + escapeHtml(lab) + '</text>';
      });

      const axisPts = (function pickAxisPts() {
        const preferH = [0, 6, 12, 18];
        const byH = {};
        pts.forEach(function (p) {
          try {
            const m = String(p.t || '').match(/T(\d{2}):/);
            const h = m ? Number(m[1]) : Math.floor(stampLocalHour(p.t));
            if (preferH.indexOf(h) >= 0 && byH[h] == null) byH[h] = p;
          } catch (e) { /* ignore */ }
        });
        const picked = preferH.map(function (h) { return byH[h]; }).filter(Boolean);
        if (picked.length >= 3) return picked;
        const axisCount = Math.min(4, pts.length);
        const out = [];
        for (let k = 0; k < axisCount; k++) {
          const i = axisCount === 1 ? 0 : Math.round((k / (axisCount - 1)) * (pts.length - 1));
          if (pts[i]) out.push(pts[i]);
        }
        return out;
      })();
      axisPts.forEach(function (p, k) {
        if (!p) return;
        const lab = formatChartAxisHour(p.t, tz);
        if (!lab) return;
        const anchor = k === 0 ? 'start' : (k === axisPts.length - 1 ? 'end' : 'middle');
        labels += '<text class="wx-chart-axis" x="' + p.x.toFixed(1) + '" y="' + (H - 8) + '" font-size="11" font-weight="500" letter-spacing="0.02em" text-anchor="' + anchor + '" font-family="system-ui,-apple-system,BlinkMacSystemFont,sans-serif" font-variant-numeric="tabular-nums">' + escapeHtml(lab) + '</text>';
      });

      // Past = dashed (always when we have history). Future = solid only for remaining hours.
      // If now is the last sample (e.g. 11 PM), draw the whole day as dashed past — no solid overlay.
      const pastPath = pastLine
        ? '<path class="wx-chart-past" d="' + pastLine + '" fill="none" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="5 5"/>'
        : '';
      let futurePath = '';
      if (futureLine) {
        futurePath = '<path class="wx-chart-future" d="' + futureLine + '" fill="none" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      } else if (!pastLine && fullLine) {
        // Only when we have no split at all (e.g. 2 points) draw a single solid line
        futurePath = '<path class="wx-chart-future" d="' + fullLine + '" fill="none" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      }
      // Fill: prefer whole-day soft fill when past dominates (evening); stronger future fill midday
      const fillPath = futureArea
        ? '<path d="' + futureArea + '" fill="url(#' + id + 'g)"/>' +
          (pastLine ? '<path d="' + pathThrough(pastPts) + ' L' + pts[restIdx].x.toFixed(1) + ',' + (H - padB).toFixed(1) + ' L' + first.x.toFixed(1) + ',' + (H - padB).toFixed(1) + ' Z" fill="url(#' + id + 'gpast)"/>' : '')
        : '<path d="' + area + '" fill="url(#' + id + (pastLine && !futureLine ? 'gpast' : 'g') + ')"/>';

      return '<div class="weather-chart-wrap weather-chart-card" role="slider" tabindex="0" data-chart="' + id + '" data-pts=\'' + JSON.stringify(payload).replace(/'/g, '&#39;') + '\' data-kind="' + key + '" data-tz="' + escapeHtml(tz || '') + '" data-now-idx="' + midIdx + '" data-rest-idx="' + restIdx + '" data-rest-mode="' + (chartTracksNow ? 'point' : 'range') + '" data-rest-readout="' + escapeHtml(restReadout) + '" data-rest-sub="' + escapeHtml(restSub) + '" data-vw="' + W + '" data-vh="' + H + '" data-padt="' + padT + '" data-padb="' + padB + '" data-padl="' + padL + '">' +
        '<div class="weather-chart-readout" data-readout data-initial-mode="' + (initialRange ? 'range' : 'point') + '" data-initial-readout="' + escapeHtml(initialReadout) + '" data-initial-sub="' + escapeHtml(initialSub) + '">' + escapeHtml(initialReadout) + '</div>' +
        '<div class="weather-chart-sub" data-sub>' + escapeHtml(initialSub) + '</div>' +
        // preserveAspectRatio=none: CSS size maps 1:1 to viewBox → scrub X/Y stay aligned
        '<svg class="weather-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
          '<defs>' +
            '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1">' +
              '<stop class="wx-chart-fill-a" offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>' +
              '<stop class="wx-chart-fill-b" offset="40%" stop-color="#7ec8ff" stop-opacity="0.2"/>' +
              '<stop offset="100%" stop-color="#3a7ab8" stop-opacity="0.02"/>' +
            '</linearGradient>' +
            '<linearGradient id="' + id + 'gpast" x1="0" y1="0" x2="0" y2="1">' +
              '<stop class="wx-chart-fill-a" offset="0%" stop-color="#ffffff" stop-opacity="0.14"/>' +
              '<stop offset="100%" stop-color="#3a7ab8" stop-opacity="0.02"/>' +
            '</linearGradient>' +
          '</defs>' +
          grids +
          fillPath +
          pastPath +
          futurePath +
          '<line class="wx-chart-guide" data-guide' + (initialRange ? ' style="display:none"' : '') + ' x1="' + mid.x + '" y1="' + padT + '" x2="' + mid.x + '" y2="' + (H - padB) + '" stroke-width="1.25" stroke-dasharray="4 4"/>' +
          '<circle class="wx-chart-dot" data-dot' + (initialRange ? ' style="display:none"' : '') + ' cx="' + mid.x + '" cy="' + mid.y + '" r="6.5" stroke-width="2"/>' +
          labels +
          '<rect data-hit x="0" y="0" width="' + W + '" height="' + H + '" fill="transparent"/>' +
        '</svg>' +
      '</div>';
    }

    function bindCharts(root) {
      if (!root) return;
      root.querySelectorAll('.weather-chart-wrap').forEach((wrap) => {
        let pts;
        try { pts = JSON.parse((wrap.getAttribute('data-pts') || '[]').replace(/&#39;/g, "'")); } catch (e) { return; }
        const kind = wrap.getAttribute('data-kind') || '';
        if (!pts.length) return;
        const svg = wrap.querySelector('svg');
        const guide = wrap.querySelector('[data-guide]');
        const dot = wrap.querySelector('[data-dot]');
        const readout = wrap.querySelector('[data-readout]');
        const sub = wrap.querySelector('[data-sub]');
        const hit = wrap.querySelector('[data-hit]');
        const initialMode = readout && readout.getAttribute('data-initial-mode') || 'point';
        const initialReadout = readout && readout.getAttribute('data-initial-readout') || '';
        const initialSub = readout && readout.getAttribute('data-initial-sub') || '';
        if (!svg || !hit) return;
        const vw = Number(wrap.getAttribute('data-vw')) || 400;
        const padT = Number(wrap.getAttribute('data-padt')) || 12;
        const padB = Number(wrap.getAttribute('data-padb')) || 26;
        const vh = Number(wrap.getAttribute('data-vh')) || 200;
        const tz = wrap.getAttribute('data-tz') || undefined;
        // Default = “now” in location TZ (same rules as buildTempChart — no wrap to 00:00)
        let idxNow = Number(wrap.getAttribute('data-now-idx'));
        if (!Number.isFinite(idxNow) || idxNow < 0 || idxNow >= pts.length) {
          const nowH = nowLocalHour(tz);
          idxNow = 0;
          let bestNow = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const ph = stampLocalHour(pts[i].t, tz);
            let d = ph <= nowH + 1 / 120 ? (nowH - ph) : (ph - nowH) + 0.25;
            if (nowH >= 18 && ph < 6) d += 50;
            if (nowH < 6 && ph > 18) d += 50;
            if (d < bestNow) { bestNow = d; idxNow = i; }
          }
        }
        const restIndex = Number(wrap.getAttribute('data-rest-idx'));
        const restMode = wrap.getAttribute('data-rest-mode') || initialMode;
        const restReadout = wrap.getAttribute('data-rest-readout') || initialReadout;
        const restSub = wrap.getAttribute('data-rest-sub') || initialSub;
        const defaultPt = pts[Number.isInteger(restIndex) && restIndex >= 0 && restIndex < pts.length ? restIndex : idxNow];
        let curPt = defaultPt;
        let keyboardIndex = idxNow;
        let selectionCommitted = false;
        let lastDispatchedIndex = -1;
        const chartLabels = {
          temperature_2m: t('settings.temperature', 'Temperature'),
          apparent_temperature: t('weather.feelsLike', 'Feels like'),
          surface_pressure: t('weather.pressure', 'Pressure'),
          wind_speed_10m: t('weather.wind', 'Wind'),
          relative_humidity_2m: t('weather.humidity', 'Humidity'),
          precipitation: t('weather.precip', 'Precipitation'),
          precipitation_probability: t('weather.chanceOfPrecipitation', 'Chance of precipitation'),
          uv_index: t('weather.uv', 'UV Index')
        };
        wrap.setAttribute('aria-label', t('weather.hourly', 'Hourly Forecast') + ': ' + (chartLabels[kind] || kind));
        wrap.setAttribute('aria-valuemin', '0');
        wrap.setAttribute('aria-valuemax', String(pts.length - 1));
        const formatVal = (v) => {
          if (kind === 'temperature_2m' || kind === 'apparent_temperature') return fmtTemp(v);
          if (kind === 'surface_pressure') return fmtPress(v);
          if (kind === 'wind_speed_10m') return fmtWind(v);
          if (kind === 'relative_humidity_2m') return Math.round(v) + '%';
          if (kind === 'precipitation') return fmtPrecip(v);
          if (kind === 'precipitation_probability') return Math.round(v) + '%';
          if (kind === 'uv_index') return String(Math.round(v * 10) / 10);
          return String(Math.round(v * 10) / 10);
        };
        const paintImmediate = (x, y, pt) => {
          if (guide) guide.style.display = '';
          if (dot) dot.style.display = '';
          if (guide) {
            guide.setAttribute('x1', x);
            guide.setAttribute('x2', x);
            guide.setAttribute('y1', padT);
            guide.setAttribute('y2', vh - padB);
          }
          if (dot) {
            dot.setAttribute('cx', x);
            dot.setAttribute('cy', y);
          }
          if (readout) readout.textContent = formatVal(pt.v);
          if (sub) sub.textContent = formatClock(pt.t, tz);
          const valueIndex = pts.indexOf(pt);
          if (valueIndex >= 0) {
            keyboardIndex = valueIndex;
            wrap.setAttribute('aria-valuenow', String(valueIndex));
            wrap.setAttribute('aria-valuetext', formatClock(pt.t, tz) + ', ' + formatVal(pt.v));
            if (pt.code != null && lastDispatchedIndex !== valueIndex) {
              lastDispatchedIndex = valueIndex;
              wrap.dispatchEvent(new global.CustomEvent('weatherchartchange', {
                detail: { kind: kind, index: valueIndex, time: pt.t, value: pt.v, weatherCode: pt.code }
              }));
            }
          }
          curPt = pt;
        };
        const restoreSelection = (mode, point, value, label) => {
          selectionCommitted = false;
          if (mode === 'range') {
            if (guide) guide.style.display = 'none';
            if (dot) dot.style.display = 'none';
            if (readout) readout.textContent = value;
            if (sub) sub.textContent = label;
            keyboardIndex = pts.indexOf(point);
            wrap.setAttribute('aria-valuenow', String(keyboardIndex));
            wrap.setAttribute('aria-valuetext', [label, value].filter(Boolean).join(', '));
            curPt = point;
            lastDispatchedIndex = -1;
            if (global.CustomEvent) wrap.dispatchEvent(new global.CustomEvent('weatherchartreset'));
            return;
          }
          paintImmediate(point.x, point.y, point);
        };
        const resetToInitial = () => {
          let point = defaultPt;
          if (restMode === 'point') {
            const now = Date.now();
            for (const sample of pts) {
              const at = wallClockInZoneToUtcMs(sample.t, tz);
              if (Number.isFinite(at) && at <= now) point = sample;
            }
          }
          restoreSelection(restMode, point, restReadout, restSub);
        };
        const resetOnLeave = () => {
          if (initialMode === 'range' && selectionCommitted) return;
          resetToInitial();
        };
        restoreSelection(initialMode, pts[idxNow], initialReadout, initialSub);
        wrap.addEventListener('keydown', function (event) {
          let next = keyboardIndex;
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += 1;
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= 1;
          else if (event.key === 'PageUp') next += 6;
          else if (event.key === 'PageDown') next -= 6;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = pts.length - 1;
          else if (event.key === 'Escape') {
            event.preventDefault();
            resetToInitial();
            return;
          }
          else return;
          event.preventDefault();
          selectionCommitted = true;
          keyboardIndex = Math.max(0, Math.min(pts.length - 1, next));
          paintImmediate(pts[keyboardIndex].x, pts[keyboardIndex].y, pts[keyboardIndex]);
        });

        /** Map pointer → SVG viewBox coords (handles CSS scale; requires none or CTM). */
        function clientToViewBox(clientX, clientY) {
          try {
            if (svg.createSVGPoint && svg.getScreenCTM) {
              const pt = svg.createSVGPoint();
              pt.x = clientX;
              pt.y = clientY;
              const ctm = svg.getScreenCTM();
              if (ctm) {
                const p = pt.matrixTransform(ctm.inverse());
                return { x: p.x, y: p.y };
              }
            }
          } catch (e) { /* fall through */ }
          const rect = svg.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          return {
            x: ((clientX - rect.left) / rect.width) * vw,
            y: ((clientY - rect.top) / rect.height) * vh
          };
        }

        const padLHit = Number(wrap.getAttribute('data-padl')) || 44;
        const padRHit = 10;
        const scrub = (clientX, clientY) => {
          const vb = clientToViewBox(clientX, clientY == null ? 0 : clientY);
          if (!vb) return;
          // Clamp to plot band so hovering Y labels still targets first/last hour
          const x = Math.max(padLHit, Math.min(vw - padRHit, vb.x));
          let best = pts[0], bestD = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const d = Math.abs(pts[i].x - x);
            if (d < bestD) { bestD = d; best = pts[i]; }
          }
          let i0 = 0;
          for (let i = 0; i < pts.length - 1; i++) {
            if (x >= pts[i].x && x <= pts[i + 1].x) { i0 = i; break; }
            if (x > pts[i].x) i0 = i;
          }
          const a = pts[i0], b = pts[Math.min(i0 + 1, pts.length - 1)];
          const sp = (b.x - a.x) || 1;
          const u = Math.max(0, Math.min(1, (x - a.x) / sp));
          // Snap cursor to the curve (X along pointer, Y on the line between samples)
          const px = a.x + (b.x - a.x) * u;
          const py = a.y + (b.y - a.y) * u;
          paintImmediate(px, py, best);
        };
        // Immediate scrub (no rAF lag) so the guide stays under the pointer
        const onMove = (e) => {
          const cx = e.clientX != null ? e.clientX : (e.touches && e.touches[0] && e.touches[0].clientX);
          const cy = e.clientY != null ? e.clientY : (e.touches && e.touches[0] && e.touches[0].clientY);
          if (cx == null) return;
          if (e.cancelable && e.pointerType === 'touch') e.preventDefault();
          scrub(cx, cy);
        };
        hit.style.touchAction = 'pan-y pinch-zoom';
        hit.style.cursor = 'ew-resize';
        // Bind to SVG (not only hit rect) so axis padding still scrubs
        const target = svg;
        target.style.touchAction = 'pan-y pinch-zoom';
        target.style.cursor = 'ew-resize';
        let scrubArmed = false;
        let activePointer = null;
        let holdTimer = 0;
        let startX = 0, startY = 0, lastX = 0, lastY = 0;
        let ignoreMouseUntil = 0;
        const HOLD_MS = 160;
        const MOVE_SLOP = 8;
        const isMousePtr = e => e.pointerType === 'mouse' || e.type === 'mousemove' || e.type === 'mouseleave';
        function endTouch() {
          clearTimeout(holdTimer);
          holdTimer = 0;
          const pointer = activePointer;
          activePointer = null;
          const wasArmed = scrubArmed;
          scrubArmed = false;
          if (wasArmed) resetToInitial();
          if (pointer != null) {
            try { if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer); } catch (error) {}
          }
        }
        target.addEventListener('pointerdown', e => {
          if (isMousePtr(e) || e.pointerType === 'pen') {
            if (performance.now() < ignoreMouseUntil) return;
            scrubArmed = true;
            selectionCommitted = true;
            try { target.setPointerCapture(e.pointerId); } catch (error) {}
            onMove(e);
            return;
          }
          endTouch();
          ignoreMouseUntil = performance.now() + 800;
          if (e.isPrimary === false) return;
          activePointer = e.pointerId;
          startX = lastX = e.clientX;
          startY = lastY = e.clientY;
          holdTimer = setTimeout(() => {
            holdTimer = 0;
            if (activePointer == null || !wrap.isConnected || wrap.closest('[inert]')) return;
            scrubArmed = true;
            try { target.setPointerCapture(activePointer); } catch (error) {}
            scrub(lastX, lastY);
          }, HOLD_MS);
        });
        target.addEventListener('pointermove', e => {
          if (isMousePtr(e) || e.pointerType === 'pen') {
            if (performance.now() >= ignoreMouseUntil) onMove(e);
            return;
          }
          if (activePointer == null || e.pointerId !== activePointer) return;
          lastX = e.clientX; lastY = e.clientY;
          if (!scrubArmed) {
            if (Math.hypot(lastX - startX, lastY - startY) > MOVE_SLOP) endTouch();
            return;
          }
          onMove(e);
        });
        // A hold owns subsequent touch moves; a swipe before the hold belongs to scrolling.
        target.addEventListener('touchmove', e => {
          if (e.touches.length !== 1) { endTouch(); return; }
          if (scrubArmed && activePointer != null && e.cancelable) e.preventDefault();
        }, {passive:false});
        target.addEventListener('contextmenu', e => { if (activePointer != null) e.preventDefault(); });
        target.addEventListener('pointerup', e => {
          if (isMousePtr(e) || e.pointerType === 'pen') {
            if (performance.now() < ignoreMouseUntil) return;
            if (initialMode !== 'range') resetToInitial();
            scrubArmed = false;
            return;
          }
          if (e.pointerId === activePointer) {
            ignoreMouseUntil = performance.now() + 800;
            endTouch();
          }
        });
        target.addEventListener('pointercancel', e => {
          if (isMousePtr(e) || e.pointerType === 'pen') { resetOnLeave(); scrubArmed = false; }
          else if (e.pointerId === activePointer) endTouch();
        });
        target.addEventListener('pointerleave', e => { if (isMousePtr(e)) resetOnLeave(); });
        target.addEventListener('lostpointercapture', e => {
          if (isMousePtr(e) || e.pointerType === 'pen') resetOnLeave();
          else if (e.pointerId === activePointer) endTouch();
        });
        target.addEventListener('mousemove', e => { if (performance.now() >= ignoreMouseUntil) onMove(e); });
        target.addEventListener('mouseleave', e => { if (performance.now() >= ignoreMouseUntil) resetOnLeave(); });

      });
    }

    function uvGauge(v) {
      if (v == null) return '';
      const pct = Math.max(0, Math.min(100, (v / 12) * 100));
      let lab = t('weather.uvLow', 'Low');
      if (v >= 11) lab = t('weather.uvExtreme', 'Extreme');
      else if (v >= 8) lab = t('weather.uvVeryHigh', 'Very High');
      else if (v >= 6) lab = t('weather.uvHigh', 'High');
      else if (v >= 3) lab = t('weather.uvModerate', 'Moderate');
      return `<div class="weather-gauge"><span class="weather-gauge-dot" style="left:${pct.toFixed(1)}%"></span></div>
        <div class="weather-mod-sub">${escapeHtml(lab)}</div>`;
    }

    /**
     * Convert a wall-clock ISO (Open-Meteo local, no Z) to UTC ms in `timeZone`.
     * Offset-bearing strings use Date.parse.
     */
    function wallClockInZoneToUtcMs(iso, timeZone) {
      if (global.DusklineWxMath && typeof global.DusklineWxMath.wallClockInZoneToUtcMs === 'function') {
        return global.DusklineWxMath.wallClockInZoneToUtcMs(iso, timeZone);
      }
      const t = new Date(iso).getTime();
      return Number.isFinite(t) ? t : NaN;
    }

    /** UTC ms of 00:00 on the calendar day of `ms` in `timeZone`. */
    function startOfLocalDayUtcMs(ms, timeZone) {
      if (global.DusklineWxMath && typeof global.DusklineWxMath.startOfLocalDayUtcMs === 'function') {
        return global.DusklineWxMath.startOfLocalDayUtcMs(ms, timeZone);
      }
      const d = new Date(ms);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }

    /**
     * Apple Weather–style sun path: full day sine over horizon.
     * Dot tracks current elevation; curve peaks at solar noon.
     * `timeZone` = city IANA zone so rise/set wall-clock ISO map correctly.
     */
    function sunPathGeometry(sunriseIso, sunsetIso, W, H, padL, padR, padT, padB, timeZone) {
      const now = Date.now();
      const tz = timeZone || undefined;
      let rise = sunriseIso ? wallClockInZoneToUtcMs(sunriseIso, tz) : NaN;
      let set = sunsetIso ? wallClockInZoneToUtcMs(sunsetIso, tz) : NaN;
      if (!Number.isFinite(rise)) rise = now - 6 * 3600000;
      if (!Number.isFinite(set)) set = rise + 12 * 3600000;
      if (set <= rise) set = rise + 12 * 3600000;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      // Midnight (city-local) of the sunrise calendar day
      let day0 = startOfLocalDayUtcMs(rise, tz);
      if (!Number.isFinite(day0)) day0 = rise - 6 * 3600000;
      const dayMs = 24 * 3600000;
      // If "now" is after local midnight following this rise/set day, still plot that day
      // but clamp the sun marker to the day range for position.
      const elevAt = function (tms) {
        const twilight = 5 * 3600000;
        if (tms < rise) {
          const u = Math.max(0, Math.min(1, (rise - tms) / twilight));
          return -0.18 * u * u * (3 - 2 * u);
        }
        if (tms > set) {
          const u = Math.max(0, Math.min(1, (tms - set) / twilight));
          return -0.18 * u * u * (3 - 2 * u);
        }
        const u = (tms - rise) / (set - rise);
        // Cosine easing gives the sunrise and sunset joins a horizontal tangent.
        return 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      };
      const elevToY = function (elev) {
        // elev -0.2 .. 1.0 maps to plot bottom..top
        return padT + (1 - (elev + 0.2) / 1.2) * plotH;
      };
      function samplePath(fromDay0, elevFn) {
        const out = [];
        const steps = 144;
        for (let i = 0; i <= steps; i++) {
          const tms = fromDay0 + (i / steps) * dayMs;
          const elev = elevFn(tms);
          out.push({
            x: padL + (i / steps) * plotW,
            y: elevToY(elev),
            tms: tms,
            elev: elev
          });
        }
        return out;
      }
      let pts = samplePath(day0, elevAt);
      const horizonY = elevToY(0);
      // Position “now” on this civil day; if after midnight next day, use next day0
      let plotNow = now;
      let plotDay0 = day0;
      if (now >= day0 + dayMs) {
        // Past the sunrise’s civil day — advance day0 so evening/night still maps
        plotDay0 = startOfLocalDayUtcMs(now, tz);
        if (!Number.isFinite(plotDay0)) plotDay0 = day0 + dayMs;
      }
      // Rebuild path relative to plotDay0 when it differs (same shape shifted by solar times)
      // Keep rise/set absolute; x-axis is always 00–24 of plotDay0.
      const frac = Math.max(0, Math.min(1, (plotNow - plotDay0) / dayMs));
      const curX = padL + frac * plotW;
      // When day0 for path geometry is the rise day, map rise/set onto plotDay0 axis
      // If plotDay0 is a different day, recompute path for “today” using shifted solar times
      let pathDay0 = day0;
      let pathRise = rise;
      let pathSet = set;
      let elevForPath = elevAt;
      if (plotDay0 !== day0) {
        const shift = plotDay0 - day0;
        pathDay0 = plotDay0;
        pathRise = rise + shift;
        pathSet = set + shift;
        elevForPath = function (tms) {
          const twilight = 5 * 3600000;
          if (tms < pathRise) {
            const u = Math.max(0, Math.min(1, (pathRise - tms) / twilight));
            return -0.18 * u * u * (3 - 2 * u);
          }
          if (tms > pathSet) {
            const u = Math.max(0, Math.min(1, (tms - pathSet) / twilight));
            return -0.18 * u * u * (3 - 2 * u);
          }
          const u = (tms - pathRise) / (pathSet - pathRise);
          return 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
        };
        pts = samplePath(pathDay0, elevForPath);
      }
      const curElev = elevForPath(plotNow);
      const curY = elevToY(curElev);
      const line = smoothLinePath(pts);
      // Day fill between rise–set above horizon
      const riseX = padL + Math.max(0, Math.min(1, (pathRise - pathDay0) / dayMs)) * plotW;
      const setX = padL + Math.max(0, Math.min(1, (pathSet - pathDay0) / dayMs)) * plotW;
      const dayPts = [{ x: riseX, y: horizonY }]
        .concat(pts.filter(function (p) { return p.x > riseX && p.x < setX; }))
        .concat([{ x: setX, y: horizonY }]);
      const area = smoothLinePath(dayPts)
        + ' L' + setX.toFixed(1) + ',' + horizonY.toFixed(1)
        + ' L' + riseX.toFixed(1) + ',' + horizonY.toFixed(1) + ' Z';
      const beforeRise = now < rise;
      const afterSet = now > set;
      const isDay = !beforeRise && !afterSet;
      // Next sunrise for “until sunrise” after set (handle overnight)
      return {
        now: now, rise: rise, set: set,
        day0: pathDay0, dayMs: dayMs,
        pts: pts, line: line, area: area, horizonY: horizonY,
        curX: curX, curY: curY, curElev: curElev,
        isDay: isDay, beforeRise: beforeRise, afterSet: afterSet,
        riseX: riseX, setX: setX, padL: padL, padR: padR, padT: padT, padB: padB, W: W, H: H
      };
    }

    // Hour angle between apparent sunrise (-0.833°) and civil twilight (-6°).
    // Anchor the offset to the provider's events so local terrain and zone stay consistent.
    function twilightOffset(rise, latitude) {
      if (!Number.isFinite(latitude)) return NaN;
      const radians = Math.PI / 180;
      const day = (rise - Date.UTC(new Date(rise).getUTCFullYear(), 0, 1)) / 86400000;
      const declination = 23.44 * radians * Math.sin(2 * Math.PI * (day - 79) / 365.2422);
      const lat = latitude * radians;
      const angle = elevation => Math.acos((Math.sin(elevation * radians) -
        Math.sin(lat) * Math.sin(declination)) / (Math.cos(lat) * Math.cos(declination)));
      return (angle(-6) - angle(-.833)) * 43200000 / Math.PI;
    }

    /**
     * Sun module: compact clock (normal tiles) + path/stats (wide tiles).
     * CSS container queries pick which block is shown from card width.
     */
    function sunArcSvg(sunriseIso, sunsetIso, compact, timeZone, tomorrow, latitude) {
      if (!sunriseIso || !sunsetIso) return '<span class="weather-sun-unavailable">' + escapeHtml(t('weather.sunUnavailable', 'Sun times unavailable')) + '</span>';
      const W = compact ? 320 : 340;
      const H = compact ? 88 : 110;
      const g = sunPathGeometry(sunriseIso, sunsetIso, W, H, 8, 8, 12, 14, timeZone);
      const heroIsSunset = g.isDay;
      const heroIso = heroIsSunset ? sunsetIso : g.afterSet ? tomorrow : sunriseIso;
      const heroLabel = heroIsSunset
        ? t('weather.sunset', 'Sunset')
        : t('weather.sunrise', 'Sunrise');
      const otherLabel = heroIsSunset
        ? t('weather.sunrise', 'Sunrise')
        : t('weather.sunset', 'Sunset');
      const otherIso = heroIsSunset ? sunriseIso : sunsetIso;
      const TW = twilightOffset(g.rise, latitude);
      const firstLight = g.rise - TW;
      const lastLight = g.set + TW;
      const daylight = g.set - g.rise;
      let remainLab = t('weather.untilSunset', 'Until sunset');
      let remainVal = formatDurationMs(Math.max(0, g.set - g.now));
      if (g.beforeRise) {
        remainLab = t('weather.untilSunrise', 'Until sunrise');
        remainVal = formatDurationMs(Math.max(0, g.rise - g.now));
      } else if (g.afterSet) {
        remainLab = t('weather.untilSunrise', 'Until sunrise');
        const nextRise = tomorrow && wallClockInZoneToUtcMs(tomorrow, timeZone);
        remainVal = nextRise > g.now ? formatDurationMs(nextRise - g.now) : '—';
      }
      const fmtMs = function (ms) {
        if (!Number.isFinite(ms)) return '—';
        try {
          const opts = { hour: 'numeric', minute: '2-digit' };
          if (timeZone) opts.timeZone = timeZone;
          return new Date(ms).toLocaleTimeString(localeTag(), opts);
        } catch (e) { return '—'; }
      };
      const hourLabs = [0, 0.25, 0.5, 0.75, 1].map(function (f, i) {
        const labs = ['00', '06', '12', '18', '24'];
        const x = 8 + f * (W - 16);
        return `<text class="wx-sun-axis" x="${x.toFixed(1)}" y="${H - 2}" font-size="8" text-anchor="middle" font-family="system-ui,sans-serif">${labs[i]}</text>`;
      }).join('');
      const solarNoonMs = g.rise + (g.set - g.rise) / 2;
      const stats = [
        [t('weather.sunrise', 'Sunrise'), formatClock(sunriseIso, timeZone)],
        [t('weather.sunset', 'Sunset'), formatClock(sunsetIso, timeZone)],
        [t('weather.firstLight', 'First Light'), fmtMs(firstLight)],
        [t('weather.lastLight', 'Last Light'), fmtMs(lastLight)],
        [remainLab, remainVal],
        [t('weather.totalDaylight', 'Total Daylight'), formatDurationMs(daylight)],
        [t('weather.solarNoon', 'Solar Noon'), fmtMs(solarNoonMs), 'extra']
      ];
      let statsHtml = '<div class="wx-sun-tile-stats">';
      stats.forEach(function (row) {
        const extra = row[2] === 'extra' ? ' wx-sun-tile-stat--extra' : '';
        statsHtml += `<div class="wx-sun-tile-stat${extra}"><span>${escapeHtml(row[0])}</span><strong>${escapeHtml(row[1])}</strong></div>`;
      });
      statsHtml += '</div>';
      const compactHtml =
        `<div class="wx-sun-tile-compact">` +
          `<div class="weather-mod-value">${escapeHtml(formatClock(heroIso, timeZone))}</div>` +
          `<svg class="weather-sun-arc weather-sun-arc--compact" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
            `<line class="wx-sun-horizon" x1="8" y1="${g.horizonY.toFixed(1)}" x2="${W - 8}" y2="${g.horizonY.toFixed(1)}" stroke-width="1"/>` +
            (g.area ? `<path class="wx-sun-area" d="${g.area}"/>` : '') +
            `<path class="wx-sun-line" d="${g.line}" fill="none" stroke-width="2" stroke-linejoin="round"/>` +
            `<circle class="wx-sun-now" cx="${g.curX.toFixed(1)}" cy="${g.curY.toFixed(1)}" r="5" stroke-width="2"/>` +
          `</svg>` +
          `<div class="weather-mod-sub">${escapeHtml(otherLabel)} · ${escapeHtml(formatClock(otherIso, timeZone))}</div>` +
        `</div>`;
      const wideHtml =
        `<div class="wx-sun-tile-wide">` +
          `<div class="wx-sun-tile-hero">` +
            `<div class="wx-sun-mod-hero-label">${escapeHtml(heroLabel)}</div>` +
            `<div class="wx-sun-mod-hero-time">${escapeHtml(formatClock(heroIso, timeZone))}</div>` +
            `<div class="wx-sun-tile-remain">${escapeHtml(remainLab)} · ${escapeHtml(remainVal)}</div>` +
          `</div>` +
          `<svg class="weather-sun-arc weather-sun-arc--tile" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
            `<line class="wx-sun-horizon" x1="8" y1="${g.horizonY.toFixed(1)}" x2="${W - 8}" y2="${g.horizonY.toFixed(1)}" stroke-width="1"/>` +
            (g.area ? `<path class="wx-sun-area" d="${g.area}"/>` : '') +
            `<path class="wx-sun-line" d="${g.line}" fill="none" stroke-width="2" stroke-linejoin="round"/>` +
            `<circle class="wx-sun-now" cx="${g.curX.toFixed(1)}" cy="${g.curY.toFixed(1)}" r="5.5" stroke-width="2"/>` +
            hourLabs +
          `</svg>` +
          statsHtml +
        `</div>`;
      return `<div class="wx-sun-tile">${compactHtml}${wideHtml}</div>`;
    }

    function formatDurationMs(ms) {
      if (!Number.isFinite(ms) || ms < 0) ms = 0;
      const totalMin = Math.round(ms / 60000);
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      return t('weather.durationHm', '{h} hr {m} min').replace('{h}', String(h)).replace('{m}', String(m));
    }

    /** Full-day sun path chart + metrics (Apple-inspired). No Y-axis — path is symbolic. */
    function buildSunDaySheet(sunriseIso, sunsetIso, timeZone, tomorrow, latitude) {
      if (!sunriseIso || !sunsetIso) return '<p role="status">' + escapeHtml(t('weather.sunUnavailable', 'Sun times unavailable')) + '</p>';
      const W = 340, H = 190, padL = 8, padR = 8, padT = 10, padB = 26;
      const g = sunPathGeometry(sunriseIso, sunsetIso, W, H, padL, padR, padT, padB, timeZone);
      const TW = twilightOffset(g.rise, latitude);
      const firstLight = g.rise - TW;
      const lastLight = g.set + TW;
      const daylight = g.set - g.rise;
      // Day → hero Sunset; Night → hero Sunrise
      const heroIsSunset = g.isDay;
      const heroIso = heroIsSunset ? sunsetIso : g.afterSet ? tomorrow : sunriseIso;
      const eventDate = g.afterSet && tomorrow ? wallClockInZoneToUtcMs(tomorrow, timeZone) : NaN;
      const dayLabel = Number.isFinite(eventDate)
        ? new Intl.DateTimeFormat(localeTag(), {weekday:'long', timeZone}).format(eventDate) : '';
      const heroTitle = heroIsSunset
        ? t('weather.sunset', 'Sunset')
        : t('weather.sunrise', 'Sunrise');
      let remainLab = t('weather.daylightRemaining', 'Daylight remaining');
      let remainVal = formatDurationMs(Math.max(0, g.set - g.now));
      if (g.beforeRise) {
        remainLab = t('weather.untilSunrise', 'Until sunrise');
        remainVal = formatDurationMs(Math.max(0, g.rise - g.now));
      } else if (g.afterSet) {
        remainLab = t('weather.untilSunrise', 'Until sunrise');
        const nextRise = tomorrow && wallClockInZoneToUtcMs(tomorrow, timeZone);
        remainVal = nextRise > g.now ? formatDurationMs(nextRise - g.now) : '—';
      } else {
        remainLab = t('weather.untilSunset', 'Until sunset');
        remainVal = formatDurationMs(Math.max(0, g.set - g.now));
      }
      const hourLabs = [
        { f: 0, lab: '00' }, { f: 0.25, lab: '06' }, { f: 0.5, lab: '12' }, { f: 0.75, lab: '18' }, { f: 1, lab: '24' }
      ].map(function (item) {
        const x = padL + item.f * (W - padL - padR);
        return `<text class="wx-chart-axis" x="${x.toFixed(1)}" y="${H - 8}" font-size="10" text-anchor="middle" font-family="system-ui,sans-serif">${item.lab}</text>`;
      }).join('');

      let html = `<div class="wx-sheet-hero">
        <div class="weather-mod-label">${escapeHtml([heroTitle, dayLabel].filter(Boolean).join(' · '))}</div>
        <div class="weather-chart-readout">${escapeHtml(formatClock(heroIso, timeZone))}</div>
        <div class="weather-chart-sub">${escapeHtml(remainLab)}: ${escapeHtml(remainVal)}</div>
      </div>`;
      html += `<div class="weather-chart-card wx-sun-day-card">
        <svg class="weather-chart weather-sun-day" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(t('weather.sunrise', 'Sunrise'))} · ${escapeHtml(t('weather.sunset', 'Sunset'))}">
          <defs>
            <linearGradient id="wxSunDayFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f5c96b" stop-opacity="0.24"/>
              <stop offset="100%" stop-color="#f5c96b" stop-opacity="0.015"/>
            </linearGradient>
            <radialGradient id="wxSunNowGlow">
              <stop offset="0%" stop-color="#ffd978" stop-opacity="0.42"/>
              <stop offset="100%" stop-color="#ffd978" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <path class="wx-sun-area" d="${g.area}"/>
          <line class="wx-sun-horizon" x1="${padL}" y1="${g.horizonY.toFixed(1)}" x2="${W - padR}" y2="${g.horizonY.toFixed(1)}" stroke-width="1"/>
          <path class="wx-sun-line" d="${g.line}" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <circle class="wx-sun-halo" cx="${g.curX.toFixed(1)}" cy="${g.curY.toFixed(1)}" r="12"/>
          <circle class="wx-sun-now" cx="${g.curX.toFixed(1)}" cy="${g.curY.toFixed(1)}" r="4.5" stroke-width="2"/>
          ${hourLabs}
        </svg>
      </div>`;
      const fmtMs = (ms) => {
        if (!Number.isFinite(ms)) return '—';
        try {
          const opts = { hour: 'numeric', minute: '2-digit' };
          if (timeZone) opts.timeZone = timeZone;
          return new Date(ms).toLocaleTimeString(localeTag(), opts);
        } catch (e) { return '—'; }
      };
      const solarNoonMs = g.rise + (g.set - g.rise) / 2;
      const rows = [
        [t('weather.firstLight', 'First Light'), fmtMs(firstLight)],
        [t('weather.sunrise', 'Sunrise'), formatClock(sunriseIso, timeZone)],
        [t('weather.solarNoon', 'Solar Noon'), fmtMs(solarNoonMs)],
        [t('weather.sunset', 'Sunset'), formatClock(sunsetIso, timeZone)],
        [t('weather.lastLight', 'Last Light'), fmtMs(lastLight)],
        [t('weather.totalDaylight', 'Total Daylight'), formatDurationMs(daylight)]
      ];
      html += '<div class="wx-sun-metrics">';
      rows.forEach(([lab, val]) => {
        html += `<div class="wx-sun-metric"><span>${escapeHtml(lab)}</span><strong>${escapeHtml(val)}</strong></div>`;
      });
      html += '</div>';
      return html;
    }

    /**
     * Apple Weather-inspired wind compass (not a clock hand).
     * Arrow points where the wind is going TO (meteorological FROM + 180°).
     * size: 'mini' | 'full'
     */
    function windCompassMarkup(deg, size) {
      const from = deg == null ? 0 : Number(deg);
      const to = (from + 180) % 360;
      const cls = size === 'mini' ? 'weather-compass weather-compass--mini' : 'weather-compass weather-compass--full';
      return `<div class="${cls}" style="--wx-wind-from:${from}deg;--wx-wind-to:${to}deg" aria-hidden="true">
        <span class="wx-compass-tick wx-compass-tick--n">N</span>
        <span class="wx-compass-tick wx-compass-tick--e">E</span>
        <span class="wx-compass-tick wx-compass-tick--s">S</span>
        <span class="wx-compass-tick wx-compass-tick--w">W</span>
        <div class="wx-compass-ring"></div>
        <div class="wx-compass-arrow">
          <span class="wx-compass-arrow-head"></span>
          <span class="wx-compass-arrow-shaft"></span>
        </div>
        <div class="wx-compass-hub"></div>
      </div>`;
    }

    function windCompass(deg) {
      return `${windCompassMarkup(deg, 'full')}
        <div class="weather-chart-sub weather-compass-caption">${escapeHtml(degToCompass(deg))} · ${deg != null ? Math.round(deg) + '°' : '—'}</div>`;
    }

    function bindHourlyList(strip) {
      if(!strip) return;
      strip.addEventListener('keydown',function (event) {
        if(event.altKey || event.ctrlKey || event.metaKey) return;
        const direction=getComputedStyle(strip).direction === 'rtl' ? -1 : 1;
        const buttons=Array.from(strip.querySelectorAll('button.weather-hourly-item'));
        const index=buttons.indexOf(document.activeElement);
        const step=event.key==='ArrowRight'?direction:event.key==='ArrowLeft'?-direction:0;
        if(!step && event.key!=='Home' && event.key!=='End') return;
        event.preventDefault();
        if(index>=0) {
          const target=event.key==='Home'?0:event.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,index+step));
          buttons[target].focus({preventScroll:true});buttons[target].scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});
        } else if(step) strip.scrollBy({left:event.key==='ArrowRight'?70:-70,behavior:'auto'});
        else strip.scrollTo({left:event.key==='Home'?0:direction*(strip.scrollWidth-strip.clientWidth),behavior:'auto'});
      });
    }

    return {
      tempToBarColor: tempToBarColor,
      dailyBarsHtml: dailyBarsHtml,
      dailySliceCount: dailySliceCount,
      hourlyWindow: hourlyWindow,
      localDateKey: localDateKey,
      wallClockInZoneToUtcMs: wallClockInZoneToUtcMs,
      hourlyLocalDay: hourlyLocalDay,
      hourlyDateWindow: hourlyDateWindow,
      smoothLinePath: smoothLinePath,
      buildTempChart: buildTempChart,
      bindCharts: bindCharts,
      bindHourlyList:bindHourlyList,
      uvGauge: uvGauge,
      sunPathGeometry: sunPathGeometry,
      sunArcSvg: sunArcSvg,
      formatDurationMs: formatDurationMs,
      buildSunDaySheet: buildSunDaySheet,
      windCompassMarkup: windCompassMarkup,
      windCompass: windCompass
    };
  };
})(window);
