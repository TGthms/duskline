'use strict';
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  const hour = 3600000;

  // UTC days can straddle different local dates, including on DST weekends.
  function astronomyCard(city, zone, locale, t, esc) {
    const now = Date.now();
    const moon = W.atmosphere.astronomy(now, city.lat, city.lon);
    if (!moon) return '';
    const start = global.DusklineWxMath.startOfLocalDayUtcMs(now, zone);
    const end = global.DusklineWxMath.startOfLocalDayUtcMs(start + 36 * hour, zone);
    const clock = new Intl.DateTimeFormat(locale, {timeZone:zone, hour:'numeric', minute:'2-digit'});
    const lunar = {};
    for (let day = Math.floor(start / (24 * hour)) * 24 * hour; day < end; day += 24 * hour) {
      const events = global.SunCalc.getMoonTimes(new Date(day), city.lat, city.lon, true);
      for (const key of ['rise', 'set']) {
        if (events[key] >= start && events[key] < end) lunar[key] = clock.format(events[key]);
      }
    }
    // Search the next phase crossing, then narrow its time to the local date.
    let low = now;
    let high = now + 24 * hour;
    while (high < now + 33 * 24 * hour) {
      const next = global.SunCalc.getMoonIllumination(new Date(high)).phase;
      if (global.SunCalc.getMoonIllumination(new Date(low)).phase < .5 && next >= .5) break;
      low = high;
      high += 24 * hour;
    }
    while (high - low > 60000) {
      const mid = (low + high) / 2;
      const phase = global.SunCalc.getMoonIllumination(new Date(mid)).phase;
      if (phase < .5) low = mid;
      else high = mid;
    }
    const full = new Intl.DateTimeFormat(locale, {timeZone:zone, month:'short', day:'numeric'}).format(high);
    const row = (key, value) => `<div><dt>${esc(t('weather.' + key))}</dt><dd>${esc(value || '—')}</dd></div>`;
    const ranges = W.atmosphere.goldenHours(start, end, city.lat, city.lon)
      .map(([a,b]) => clock.format(a) + ' – ' + clock.format(b));
    const percent = new Intl.NumberFormat(locale,{style:'percent'}).format(moon.fraction);
    return `<section class="wx-astronomy"><h4>${esc(t('weather.moon'))}</h4>
      <canvas class="wx-lunar-disc" width="160" height="160" aria-hidden="true"></canvas>
      <dl>${row('illumination', percent)}${row('moonrise', lunar.rise)}${row('moonset', lunar.set)}
      ${row('nextFullMoon', full)}${ranges.length ? row('goldenHour', ranges.join('\n')) : ''}</dl></section>`;
  }

  function hasPreviewHour(hourly, index, at, now) {
    return at > now && at <= now + 24 * hour
      && hourly.weather_code?.[index] != null && hourly.temperature_2m?.[index] != null;
  }

  function paintTimeline(track, frames, pack, currentSky, night, locale, t, esc) {
    const {timeZone, lat, lon} = currentSky;
    const daily = pack.weather.daily || {};
    const {wallClockInZoneToUtcMs} = global.DusklineWxMath;
    const sunDays = (daily.time || []).map((_, i) => ({
      sunrise: wallClockInZoneToUtcMs(daily.sunrise?.[i], timeZone),
      sunset: wallClockInZoneToUtcMs(daily.sunset?.[i], timeZone)
    }));
    const cityDate = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
    const clock = new Intl.DateTimeFormat(locale, {timeZone, hour:'numeric', minute:'2-digit'});
    const last = frames.length - 1;
    const {primaryPalette} = W.factories.sky();
    const stops = frames.map(({at, reading}, i) => {
      const parts = cityDate.formatToParts(at);
      const date = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
      const day = sunDays[(daily.time || []).indexOf(date)];
      const isNight = i === 0 ? currentSky.night
        : Number.isFinite(day?.sunrise) && Number.isFinite(day?.sunset) ? at < day.sunrise || at >= day.sunset
        : night(pack, reading.time);
      // Reuse city-local crossings on the first drag as well as repeat visits.
      if (i) frames[i].solar = {...day, night:isNight};
      const code = reading.weather_code;
      const {warmth, twilight, cloud} = W.atmosphere.lighting(code, isNight, {
        ...day, at, lat, lon, cloud:reading.cloud_cover
      });
      const dark = primaryPalette(code, true, 12).top;
      const light = primaryPalette(code, false, 12).top;
      const shaded = `color-mix(in srgb, ${light} ${Math.round(twilight * 100)}%, ${dark})`;
      const warm = Math.round(warmth * (1 - .55 * cloud) * (code <= 2 ? 76 : 20));
      return `color-mix(in srgb, #ffb478 ${warm}%, ${shaded}) ${i / last * 100}%`;
    });
    const rtl = getComputedStyle(track).direction === 'rtl';
    track.style.setProperty('--wx-preview-gradient', `linear-gradient(to ${rtl ? 'left' : 'right'}, ${stops.join(', ')})`);

    const solar = [];
    for (const day of sunDays) {
      for (const name of ['sunrise', 'sunset']) {
        const at = day[name];
        if (!(at >= frames[0].at && at <= frames[last].at)) continue;
        const next = frames.findIndex(frame => frame.at >= at);
        let position = 0;
        if (next > 0) {
          const before = frames[next - 1].at;
          const within = (at - before) / (frames[next].at - before);
          position = (next - 1 + within) / last * 100;
        }
        solar.push({at, name, position});
      }
    }
    solar.sort((a, b) => a.at - b.at);
    const solarLabel = name => t('weather.' + name);
    track.querySelector('.wx-preview-markers').innerHTML = solar.map(event =>
      `<span data-solar="${event.name}" style="--wx-preview-mark:${event.position}%"></span>`
    ).join('');
    if (solar.length) {
      track.querySelector('.wx-preview-solar').innerHTML = solar.map(({name, at}) => `<span>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
          <path d="M1 11h14M4 11a4 4 0 0 1 8 0M3 14h10${name === 'sunrise' ? 'M6 4l2-2 2 2M8 2v4' : 'M6 4l2 2 2-2M8 2v4'}"/>
        </svg><bdi>${esc(solarLabel(name))}</bdi> <bdi>${esc(clock.format(at))}</bdi></span>`).join('');
      track.querySelector('#wxPreviewSolar').textContent = solar.map(({name, at}) =>
        `${solarLabel(name)} · ${clock.format(at)}`
      ).join(', ');
      track.querySelector('input').setAttribute('aria-describedby', 'wxPreviewSolar');
    }
  }

  function bind(deps) {
    const {button, hero, scroll, pack, currentSky, t, fmtTemp, condLabel, condIcon,
      escapeHtml:esc, renderCitySky, locale} = deps;
    const {hourly, current} = pack.weather;
    const zone = currentSky.timeZone;
    const original = Array.from(hero.children);
    const title = hero.querySelector('h2');
    // Reuse the strip's city-time conversions. Only an open preview needs formatted dates.
    const strip = button.closest('.weather-mod').querySelector('.weather-hourly');
    const hours = Array.from(strip.querySelectorAll('[data-hour-at]'));
    const currentItem = hours.find(item => Number(item.dataset.hourAt) <= currentSky.at);
    const frames = [{reading:current, item:currentItem, at:currentSky.at, label:t('weather.now','Now')}];
    for (const item of hours) {
      const i = Number(item.dataset.hourIndex);
      const time = hourly.time[i];
      const at = Number(item.dataset.hourAt);
      if (at <= frames.at(-1).at || !hasPreviewHour(hourly, i, at, currentSky.at)) continue;
      const reading = {time};
      for (const key of ['temperature_2m','weather_code','wind_speed_10m','wind_direction_10m','wind_gusts_10m',
        'cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','dew_point_2m',
        'relative_humidity_2m','precipitation']) {
        reading[key] = hourly[key]?.[i];
      }
      frames.push({reading, at, item});
    }
    if (frames.length < 2) {
      if (deps.restorePreviewFocus) button.closest('.weather-mod').querySelector('.weather-hourly-open').focus({preventScroll:true});
      button.remove();
      return;
    }

    let scrollFrame;
    let previousScroll;
    let disposePreview;
    function close() {
      disposePreview?.();
      cancelAnimationFrame(scrollFrame);
      deps.rememberHour?.(undefined);
      strip.scrollLeft = previousScroll;
      hero.replaceChildren(...original);
      renderCitySky(current, deps.citySkyOptions(pack, current));
      button.closest('.weather-mod').querySelector('[data-preview-hour]')?.removeAttribute('data-preview-hour');
      button.setAttribute('aria-expanded','false');
      button.focus({preventScroll:true});
    }
    function open(restoreAt) {
      previousScroll = strip.scrollLeft;
      const shortTime = new Intl.DateTimeFormat(locale, {timeZone:zone, hour:'numeric'});
      const formatter = new Intl.DateTimeFormat(locale, {timeZone:zone, weekday:'short', hour:'numeric', minute:'2-digit', timeZoneName:'short'});
      for (const frame of frames.slice(1)) frame.label = formatter.format(frame.at);
      button.setAttribute('aria-expanded','true');
      const panel = document.createElement('section');
      panel.className = 'wx-preview';
      const expandLabel = esc(t('weather.expandSky', 'Expand sky'));
      const collapseLabel = esc(t('weather.collapseSky', 'Collapse sky'));
      panel.innerHTML = `<button type="button" class="wx-preview-collapse" data-preview-control="collapse">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/></svg>
          <span>${collapseLabel}</span></button>
        <div class="wx-preview-reading"><div class="weather-detail-temp"></div><div class="weather-detail-cond"></div></div>
        <div class="wx-preview-panel">
          <div class="wx-preview-tools"><strong>${esc(t('weather.skyPreview'))}</strong>
          <div class="wx-preview-actions">
          <button type="button" class="wx-preview-expand" data-preview-control="expand" aria-label="${expandLabel}" title="${expandLabel}">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>
          </button>
          <button type="button" class="wx-preview-close" data-preview-control="close">${esc(t('weather.close','Close'))}</button></div></div>
          <output aria-live="off"></output>
          <div class="wx-preview-timeline">
            <div class="wx-preview-track" aria-hidden="true"></div>
            <div class="wx-preview-markers" aria-hidden="true"></div>
            <input type="range" data-preview-control="slider" min="0" max="${frames.length - 1}" step="1" value="0" aria-label="${esc(t('weather.skyPreview'))}">
            <div class="wx-preview-solar" aria-hidden="true"></div>
            <span id="wxPreviewSolar" hidden></span>
          </div>
          <div class="wx-preview-events"></div>
          <div class="wx-preview-tools"><div class="wx-preview-actions">
          <button type="button" class="wx-preview-play" data-preview-control="play"></button>
          <button type="button" data-preview-control="now" data-current>${esc(t('weather.now','Now'))}</button></div>
          <button type="button" data-preview-control="save" data-postcard>${esc(t('weather.shareForecast'))}</button></div>
        </div>`;
      hero.replaceChildren(title, panel);
      paintTimeline(panel.querySelector('.wx-preview-timeline'), frames, pack, currentSky, deps.night, locale, t, esc);
      const slider = panel.querySelector('input');
      const events = panel.querySelector('.wx-preview-events');
      const save = panel.querySelector('[data-postcard]');
      const play = panel.querySelector('.wx-preview-play');
      const expand = panel.querySelector('.wx-preview-expand');
      const collapse = panel.querySelector('.wx-preview-collapse');
      const output = panel.querySelector('output');
      const controls = panel.querySelector('.wx-preview-panel');
      const readingGroup = panel.querySelector('.wx-preview-reading');
      const degrees = readingGroup.querySelector('.weather-detail-temp');
      const summary = readingGroup.querySelector('.weather-detail-cond');
      const nowButton = panel.querySelector('[data-current]');
      const root = document.documentElement;
      const abort = new AbortController();
      const {signal} = abort;
      let playbackTimer;
      let selectedIndex;
      function enterSkyFocus(state) {
        cancelAnimationFrame(scrollFrame);
        panel.skyFocus = state;
        panel.setAttribute('data-sky-focus', '');
        readingGroup.prepend(output);
        scroll.scrollTop = 0;
      }
      function leaveSkyFocus() {
        const {top, left} = panel.skyFocus;
        panel.skyFocus = undefined;
        panel.removeAttribute('data-sky-focus');
        controls.querySelector('.wx-preview-timeline').before(output);
        scroll.scrollTop = top;
        strip.scrollLeft = left;
        expand.focus({preventScroll:true});
      }
      let paletteTimer;
      function settlePalette() {
        if (paletteTimer === undefined) return;
        clearTimeout(paletteTimer);
        paletteTimer = undefined;
        if (panel.isConnected) deps.renderForecastPalette(panel.forecast.reading, panel.forecast.options);
      }
      function select(index, scrubbing = false) {
        if (index && index === selectedIndex) {
          if (!scrubbing) settlePalette();
          return;
        }
        const previous = frames[selectedIndex];
        selectedIndex = index;
        const frame = frames[index];
        const {reading, at, label, item:chosen} = frame;
        // Forecast hours are fixed until refresh. Now can cross sunset while open.
        if (!index || !frame.options) {
          frame.options = deps.citySkyOptions(pack, reading, index ? at : undefined, frame.solar);
        }
        const options = frame.options;
        panel.forecast = {reading, options};
        clearTimeout(paletteTimer);
        paletteTimer = undefined;
        // Keep every sky and reading synchronous. Avoid restarting all card
        // transitions until the thumb rests or the user commits a value.
        renderCitySky(reading, options, scrubbing);
        if (scrubbing) paletteTimer = setTimeout(settlePalette, 140);
        slider.value = String(index);
        panel.dataset.at = index ? String(at) : 'now';
        previous?.item?.removeAttribute('data-preview-hour');
        chosen?.setAttribute('data-preview-hour', '');
        for (const event of events.children) {
          event.setAttribute('aria-pressed', String(event.dataset.previewControl === String(at)));
        }
        // Move only the horizontal strip. Scrolling the page would hide the sky and slider.
        cancelAnimationFrame(scrollFrame);
        scrollFrame = requestAnimationFrame(() => {
          if (!panel.isConnected || panel.skyFocus || !chosen) return;
          const bounds = strip.getBoundingClientRect();
          const cell = chosen.getBoundingClientRect();
          if (cell.left < bounds.left || cell.right > bounds.right) {
            strip.scrollLeft += (cell.left + cell.right - bounds.left - bounds.right) / 2;
          }
        });
        const temperature = fmtTemp(reading.temperature_2m);
        const condition = condLabel(reading.weather_code);
        slider.setAttribute('aria-valuetext', [label, condition, temperature].join(', '));
        output.textContent = index ? label : formatter.format(options.at);
        if (degrees.textContent !== temperature) degrees.textContent = temperature;
        if (!index || !previous || previous.reading.weather_code !== reading.weather_code || previous.options.night !== options.night) {
          summary.innerHTML = condIcon(reading.weather_code, options.night) + ' ' + esc(condition);
        }
        nowButton.disabled = index === 0;
      }
      for (let i = 1; i < frames.length && events.childElementCount < 3; i++) {
        const {reading, label} = frames[i];
        if (reading.weather_code === frames[i-1].reading.weather_code) continue;
        const change = document.createElement('button');
        change.type = 'button';
        change.dataset.previewControl = String(frames[i].at);
        const description = label + ' · ' + condLabel(reading.weather_code);
        change.setAttribute('aria-label', description);
        change.title = description;
        change.innerHTML = condIcon(reading.weather_code, frames[i].solar.night)
          + '<span>' + esc(shortTime.format(frames[i].at)) + '</span>';
        change.addEventListener('click', () => choose(i));
        events.append(change);
      }
      function remember() {
        deps.rememberHour?.(panel.dataset.at === 'now' ? undefined : panel.dataset.at);
      }
      function updatePlaybackButton() {
        const playing = playbackTimer !== undefined;
        const label = playing ? t('weather.pausePreview', 'Pause Sky Preview') : t('weather.playPreview', 'Play Sky Preview');
        play.setAttribute('aria-label', label);
        play.title = label;
        play.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${playing
          ? 'M7 5h3v14H7zM14 5h3v14h-3z' : 'M8 5v14l11-7z'}"/></svg>`;
      }
      function pause() {
        if (playbackTimer === undefined) return;
        clearTimeout(playbackTimer);
        playbackTimer = undefined;
        updatePlaybackButton();
      }
      function choose(index) {
        pause();
        select(index);
        remember();
      }
      function canPlay() {
        return panel.isConnected && !document.hidden && !play.disabled && root.dataset.weatherModal === 'detail';
      }
      function advance() {
        if (!canPlay()) { pause(); return; }
        select(selectedIndex + 1);
        remember();
        if (selectedIndex === frames.length - 1) pause();
        else scheduleNext();
      }
      function scheduleNext() {
        playbackTimer = setTimeout(advance, 20000 / (frames.length - 1));
      }
      function syncPlayback() {
        const disable = ['reduced', 'off'].includes(root.dataset.motionEffective);
        if (disable && document.activeElement === play) slider.focus({preventScroll:true});
        play.disabled = disable;
        if (!canPlay()) pause();
      }
      const observer = new MutationObserver(() => {
        if (!panel.isConnected) disposePreview();
        else syncPlayback();
      });
      disposePreview = () => {
        clearTimeout(paletteTimer);
        clearTimeout(playbackTimer);
        playbackTimer = undefined;
        cancelAnimationFrame(scrollFrame);
        observer.disconnect();
        abort.abort();
      };
      observer.observe(hero, {childList:true});
      observer.observe(root, {attributes:true, attributeFilter:['data-motion-effective', 'data-weather-modal']});
      document.addEventListener('visibilitychange', syncPlayback, {signal});
      global.addEventListener('pagehide', pause, {signal});

      play.addEventListener('click', () => {
        if (playbackTimer !== undefined) { pause(); return; }
        if (!canPlay()) return;
        if (selectedIndex === frames.length - 1) choose(0);
        scheduleNext();
        updatePlaybackButton();
      });
      slider.addEventListener('pointerdown', pause);
      slider.addEventListener('change', () => { settlePalette(); remember(); });
      slider.addEventListener('input', () => {
        const index = Number(slider.value);
        pause();
        select(index, true);
      });
      let startPoint;
      strip.addEventListener('pointerdown', event => { startPoint = [event.clientX, event.clientY]; }, {signal});
      strip.addEventListener('click', event => {
        const item = event.target.closest('[data-hour-at]');
        const i = frames.findIndex(frame => frame.item === item);
        if (i < 0) return;
        event.stopPropagation();
        if (event.detail && startPoint && (Math.abs(event.clientX - startPoint[0]) > 12 ||
          Math.abs(event.clientY - startPoint[1]) > 12)) return;
        choose(i);
        item.focus({preventScroll:true});
      }, {signal});
      nowButton.addEventListener('click', () => { choose(0); slider.focus(); });
      panel.querySelector('.wx-preview-close').addEventListener('click', close);
      expand.addEventListener('click', () => {
        enterSkyFocus({top:scroll.scrollTop, left:strip.scrollLeft});
        collapse.focus({preventScroll:true});
      });
      collapse.addEventListener('click', leaveSkyFocus);
      save.addEventListener('click', () => { pause(); deps.openShare(); });
      if (deps.restoreSkyFocus) enterSkyFocus(deps.restoreSkyFocus);
      const selected = frames.findIndex(item => String(item.at) === restoreAt);
      select(Math.max(0, selected));
      updatePlaybackButton();
      syncPlayback();
      if (deps.restoring && selected < 0) remember();
      if (!restoreAt) scroll.scrollTop = 0;
      if (!restoreAt || deps.restorePreviewFocus) {
        const prior = Array.from(panel.querySelectorAll('[data-preview-control]')).find(control =>
          control.dataset.previewControl === deps.restorePreviewFocus && !control.disabled);
        (prior || slider).focus({preventScroll:true});
      }
    }
    if (deps.restoring || frames.slice(1).some(frame => String(frame.at) === deps.previewAt)) {
      open(deps.previewAt);
    }
    button.addEventListener('click', () => button.getAttribute('aria-expanded') === 'true' ? close() : open());
  }

  async function postcard(sky, skyApi, options, code, city, temperature, condition, time, source, thumbnail) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, canvas.width * .32, canvas.height);
    // Motion preferences simplify the on-screen scene. Exports always use the reported weather.
    const mode = skyApi.skyModeFromCode(code ?? 3, options.hour, false, options.night);
    const clear = ['day','night','cloud'].includes(mode);
    const snow = mode === 'snow';
    const rain = mode === 'rain' || mode === 'storm';
    const light = W.atmosphere.lighting(code ?? 3, options.night, options);
    const warm = clear ? light.warmth : 0;
    const colors = warm > .2 ? ['#253d73', '#ab6075']
      : options.night ? ['#0b1029', '#304566']
      : clear ? ['#114b89', '#307bb0'] : ['#405573', '#62768d'];
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(1, colors[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,1080,1350);
    if (clear && options.night) {
      skyApi.starField(sky, options.seed);
      const stars = sky.querySelector('.wx-stars canvas');
      ctx.globalAlpha = light.stars;
      const crop = stars.height * canvas.width / canvas.height;
      ctx.drawImage(stars, (stars.width - crop) / 2, 0, crop, stars.height, 0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1;
      if (light.moonVisible) {
        skyApi.paintMoon(sky, options.at, light.bodies);
        ctx.save();
        ctx.translate(light.x * 10.8, 241);
        ctx.rotate((light.bodies?.rotation ?? 24) * Math.PI / 180);
        ctx.shadowColor = '#bddcff';
        ctx.shadowBlur = 32;
        ctx.drawImage(sky.querySelector('.wx-moon canvas'), -66,-66,132,132);
        ctx.restore();
      }
    } else if (clear) {
      const x = light.x * 10.8;
      const glow = ctx.createRadialGradient(x, 190, 0, x, 190, 510);
      glow.addColorStop(0, '#fffef7');
      glow.addColorStop(.08, '#fff7db');
      glow.addColorStop(.22, '#ffe8c575');
      glow.addColorStop(1, '#ffefcb00');
      ctx.fillStyle = glow;
      ctx.fillRect(0,0,1080,780);
    }
    const fog = mode === 'fog';
    const texture = fog ? 'mist' : !clear ? 'storm' : code === 2 ? 'clouds' : 'cirrus';
    const image = new Image();
    image.src = 'assets/sky-' + texture + '.webp';
    const icon = new Image();
    icon.src = 'assets/duskline-icon-192.png';
    const [, logo] = await Promise.all([image.decode(), icon.decode().then(() => icon, () => null)]);
    // Cover the entire card with one uninterrupted sky, including behind the credit.
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
    const width = image.width * scale;
    if (fog) {
      const visibility = Number.isFinite(options.visibility) ? Math.max(0, options.visibility) : 700;
      ctx.globalAlpha = .09 + Math.min(1, visibility / 1400) * .14;
    } else if (clear) {
      ctx.globalAlpha = options.night ? .12 : .32;
    } else {
      ctx.globalAlpha = .36;
    }
    ctx.drawImage(image, (canvas.width - width) / 2, 0, width, image.height * scale);
    ctx.globalAlpha = 1;
    if (snow || rain) {
      const wind = options.windDeg * Math.PI / 180;
      const slant = Number.isFinite(wind) ? -Math.sin(wind) * .2 : 0;
      ctx.fillStyle = '#f0f8ff';
      ctx.strokeStyle = '#f0f8ff';
      for (let i = 0; i < 460; i++) {
        const x = Math.random() * canvas.width;
        const y = Math.random() * canvas.height;
        const size = 1 + Math.random() * 3;
        const behindText = Math.abs(x - 540) < 360 && y > 430 && y < 980;
        ctx.globalAlpha = (behindText ? .035 : .12) * size;
        ctx.beginPath();
        if (snow) {
          const flake = ctx.createRadialGradient(x, y, 0, x, y, size * 1.6);
          flake.addColorStop(0, '#fff');
          flake.addColorStop(.5, '#e1efffd9');
          flake.addColorStop(1, '#e1efff00');
          ctx.fillStyle = flake;
          ctx.arc(x, y, size * 1.6, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.lineWidth = size * .5;
          ctx.moveTo(x, y);
          ctx.lineTo(x + size * 8 * slant, y + size * 8);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.shadowColor = 'rgba(5, 21, 46, .48)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
    function text(value, y, font) {
      ctx.font = font + ' "Public Sans", sans-serif';
      ctx.fillText(value, 540, y, 960);
    }
    text(city, 526, '600 72px');
    text(temperature, 765, '300 228px');
    text(condition, 866, '500 51px');
    text(time, 944, '400 37px');
    ctx.save();
    ctx.direction = 'ltr';
    ctx.font = '600 44px "Public Sans", sans-serif';
    const logoSpace = logo ? 70 : 0;
    if (logo) {
      const left = (canvas.width - ctx.measureText('duskline').width - logoSpace) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, 1164, 54, 54, 15);
      ctx.clip();
      ctx.drawImage(logo, left, 1164, 54, 54);
      ctx.strokeStyle = '#ffffff77';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillText('duskline', (canvas.width + logoSpace) / 2, 1207);
    ctx.restore();
    text(source === 'nws' ? 'NWS' : source === 'nws+om' ? 'NWS · Open-Meteo' : 'Open-Meteo', 1264, '500 30px');
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Canvas export failed');
    // Reuse the final pixels. No second PNG decode or object URL is needed.
    const preview = thumbnail?.getContext('2d');
    if (preview) {
      preview.imageSmoothingQuality = 'high';
      preview.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
    }
    return new File([blob], 'duskline-' + city + '.png', {type:'image/png'});
  }
  W.explore = {bind, astronomyCard, postcard, hasPreviewHour};
})(window);
