'use strict';
/* Personal home, saved-place management, and Horizon discovery UI. */
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  W.factories.product = function (deps) {
    const {t, escapeHtml: esc, cityKey, cache, fmtTemp, condLabel} = deps;
    const home = document.getElementById('weatherHome');
    const cityPicker = document.getElementById('weatherGreetingPlace');
    const greeting = cityPicker?.parentElement;
    const enrollment = document.getElementById('weatherPushEnroll');
    const statusRow = document.querySelector('.weather-status-row');
    const compactScreen = global.matchMedia('(max-width: 640px) and (min-height: 500px)');
    function placePrimaryControls(restoreFocus) {
      if (!home || !cityPicker || !greeting || !statusRow || !enrollment) return;
      const headingSlot = home.querySelector('.weather-home-city-heading');
      const slot = !home.hidden && compactScreen.matches && headingSlot;
      const cityHeading = home.querySelector('.weather-home-city-name');
      const headingHost = slot || home.querySelector('.weather-home-reading') || headingSlot;
      if (cityHeading && headingHost && cityHeading.parentElement !== headingHost) headingHost.prepend(cityHeading);
      const active = restoreFocus || document.activeElement;
      const pickerHost = slot || greeting;
      // Move the existing controls so their state and tab order follow the layout.
      if (cityPicker.parentElement !== pickerHost) pickerHost.append(cityPicker);
      const enrollmentSlot = slot && home.querySelector('.weather-home-enrollment');
      if (enrollmentSlot) {
        if (enrollment.parentElement !== enrollmentSlot) enrollmentSlot.append(enrollment);
      } else if (statusRow.nextElementSibling !== enrollment) statusRow.after(enrollment);
      if (slot) {
        if (home.nextElementSibling !== statusRow) statusRow.before(home);
      } else if (enrollment.nextElementSibling !== home) enrollment.after(home);
      greeting.classList.toggle('weather-greeting-in-forecast', !!slot);
      if (active && active !== document.activeElement
          && (active === cityPicker || home.contains(active) || enrollment.contains(active))) {
        active.focus({ preventScroll: true });
      }
    }
    compactScreen.addEventListener('change', () => placePrimaryControls());
    const controls = document.getElementById('weatherDiscovery');
    const region = document.getElementById('weatherRegion');
    const sort = document.getElementById('weatherSort');
    const filters = document.getElementById('weatherFilters');
    let expanded = false;
    function syncFilters() {
      const compact = compactScreen.matches;
      const moveFocus = !compact && document.activeElement === filters;
      filters.hidden = !compact;
      filters.setAttribute('aria-expanded', String(expanded));
      controls.hidden = deps.mode() === 'my-sky' || (compact && !expanded);
      if (moveFocus) region.focus({preventScroll:true});
      const [area, order] = filters.querySelectorAll('span');
      const regionLabel = region.value ? region.selectedOptions[0].textContent : t('weather.region','Region');
      const orderLabel = sort.value === 'featured' ? t('weather.sort','Sort') : sort.selectedOptions[0].textContent;
      if (area.textContent !== regionLabel) area.textContent = regionLabel;
      if (order.textContent !== orderLabel) order.textContent = orderLabel;
    }
    filters.addEventListener('click', () => {
      expanded = !expanded;
      syncFilters();
    });
    compactScreen.addEventListener('change', () => {
      if (controls.contains(document.activeElement)) expanded = true;
      syncFilters();
    });
    controls.addEventListener('change', syncFilters);
    document.addEventListener('duskline:prefs', () => {
      for (const option of region.options) {
        if (option.value) option.textContent = t('region.' + option.value, option.value);
      }
      syncFilters();
    });
    const enriching = new Set();
    const sunsets = new Map();
    let paintedMarkup = '';
    function selectedCity() { return deps.getPrimary(); }
    function filter(cities) {
      let out = cities.filter(city => !region || !region.value || city.region === region.value);
      sunsets.clear();
      if (sort.value === 'sunset' && deps.mode() === 'horizon') {
        return W.atmosphere.sunsetSequence(out, Date.now()).map(({city, at}) => {
          if (Number.isFinite(at)) sunsets.set(cityKey(city), at);
          return city;
        });
      }
      if (sort?.value === 'skies') {
        const now = Date.now();
        const scores = new Map(out.map(city => {
          const code = cache.get(cityKey(city))?.weather?.current?.weather_code;
          if (code == null) return [city, -1];
          const sun = W.atmosphere.astronomy(now, city.lat, city.lon)?.elevation;
          if (code <= 2 && sun >= -7 && sun <= 6) return [city, 5];
          if (code >= 95) return [city, 4];
          if ([75,86].includes(code)) return [city, 3];
          if (code === 0 && sun < -12) return [city, 2];
          return [city, code > 3 ? 1 : 0];
        }));
        out.sort((a,b) => scores.get(b) - scores.get(a));
      }
      if (sort && sort.value === 'temperature') out.sort((a,b) => (cache.get(cityKey(b))?.weather?.current?.temperature_2m ?? -Infinity) - (cache.get(cityKey(a))?.weather?.current?.temperature_2m ?? -Infinity));
      if (sort && sort.value === 'local-time') out.sort((a,b) => deps.localHour(cache.get(cityKey(a)) || {city:a}) - deps.localHour(cache.get(cityKey(b)) || {city:b}));
      return out;
    }
    if (region) {
      [...new Set(deps.cities.map(city => city.region).filter(Boolean))].forEach(value => {
        const option = document.createElement('option'); option.value = value; option.textContent = t('region.' + value, value); region.append(option);
      });
      region.addEventListener('change', deps.repaint);
    }
    if (sort) sort.addEventListener('change', deps.repaint);
    const collapse = document.getElementById('weatherCollapse');
    if (collapse) collapse.addEventListener('click', () => {
      // A selected region may have no cities in the six-place preview.
      region.value = '';
      sort.value = 'featured';
      deps.collapseHorizon();
      document.getElementById('weatherMore').focus();
    });
    let lastPlan;
    const airChecks = new WeakMap();
    function planningTimes(pack, now) {
      if (global.navigator.onLine === false || pack.stored || pack.error ||
          !pack.alertsFetchedAt || pack._alertsLoading || pack.alertsError || pack.alertsPartial ||
          !pack.weather.hourly?.time) return '';
      const pending = pack._airReady;
      if (pending && !airChecks.has(pending)) {
        airChecks.set(pending, false);
        pending.then(() => {
          airChecks.set(pending, true);
          if (!home.hidden && cache.get(cityKey(pack.city)) === pack) render();
        }, () => {});
      }
      if (pending && !airChecks.get(pending)) return '';
      // Saved-place and alert responses also repaint the dashboard. Reuse the
      // primary city's time conversions until the input or minute changes.
      const minute = Math.floor(now / 60000);
      const inputs = [pack, pack.weather.hourly, pack.fetchedAt, pack.air, pack.alerts, minute];
      if (!lastPlan || inputs.some((value,i) => value !== lastPlan.inputs[i])) {
        const spans = W.planning.windows(pack, time => deps.stamp(time, pack), now);
        lastPlan = {inputs, spans};
      }
      const {outside, stars} = lastPlan.spans;
      const line = (span, key, icon) => {
        if (!span || span.end <= now) return '';
        return `<div class="weather-window">${deps.icon(0,icon === 'moon')}<span>${esc(t('weather.' + key))}</span>
          <strong>${esc(deps.windowTime(pack, span))}</strong></div>`;
      };
      return line(outside, 'outsideWindow', 'sun') + line(stars, 'starsWindow', 'moon');
    }
    function render() {
      const personal = deps.mode() === 'my-sky';
      syncFilters();
      if (collapse) collapse.hidden = !deps.expanded();
      if (!home) return;
      const city = selectedCity();
      home.hidden = !personal || !city;
      if (home.hidden) { placePrimaryControls(); deps.alertsMarkup(null); return; }
      const active = document.activeElement;
      const restoreControlFocus = active === cityPicker || enrollment?.contains(active) ? active : null;
      const previousStrip = home.querySelector('.weather-hourly');
      const samePlace = home.dataset.cityKey === cityKey(city);
      const previousScroll = samePlace && previousStrip ? previousStrip.scrollLeft : 0;
      const restoreStripFocus = samePlace && previousStrip === document.activeElement;
      const restorePreviewFocus = samePlace && home.contains(active) && active.matches('[data-home-preview]');
      const restoreOpenFocus = samePlace && home.contains(active) && active.matches('[data-home-open]');
      const previousHourFocus = samePlace && home.contains(document.activeElement) && document.activeElement.dataset.hourAt;
      const previousDayFocus = samePlace && home.contains(document.activeElement) && document.activeElement.dataset.dayDate;
      home.dataset.cityKey = cityKey(city);
      const pack = cache.get(cityKey(city));
      const cityHeading = `<div class="weather-home-city-heading"><h3 class="weather-home-city-name">${esc(deps.cityName(city))}</h3></div>`;
      if (!pack || !pack.weather) {
        const stateKey = cityKey(city)+'|'+cityHeading+'|'+(pack && pack.error ? 'error' : 'pending')+'|'+t('weather.error','Could not load weather data.')+'|'+t('weather.retry','Retry')+'|'+t('weather.loadingForecast','Loading forecast…');
        if (paintedMarkup === stateKey) { placePrimaryControls(); return; }
        paintedMarkup = stateKey;
        home.style.removeProperty('--wx-sky-1');
        home.style.removeProperty('--wx-sky-2');
        home.dataset.weatherPalette = pack && pack.error ? 'unavailable' : 'pending';
        if (pack && pack.error) {
          home.innerHTML = cityHeading + `<div role="status" class="weather-hourly-loading"><span>${esc(t('weather.error','Could not load weather data.'))}</span><button type="button" data-home-retry>${esc(t('weather.retry','Retry'))}</button></div>`;
          home.querySelector('[data-home-retry]').addEventListener('click', function () {
            cache.set(cityKey(city), {city:city,pending:true}); render();
            deps.enrich(city).then(render).catch(function () { cache.set(cityKey(city), {city:city,error:true}); render(); });
          });
        } else home.innerHTML = cityHeading + `<div class="weather-home-skeleton" aria-hidden="true"><div class="weather-home-skeleton-header"><span></span><span></span></div></div><div role="status" class="weather-hourly-loading"><span class="loader" aria-hidden="true"></span><span>${esc(t('weather.loadingForecast','Loading forecast…'))}</span></div><div class="weather-home-skeleton-days" aria-hidden="true">${Array.from({length:5},()=>'<span></span>').join('')}</div>`;
        placePrimaryControls(restoreControlFocus);
        return;
      }
      const current = pack.weather.current;
      if (deps.palette) deps.palette(home,pack);
      const range = deps.range(pack);
      const hourly = pack.weather.hourly || {};
      let hours = '';
      const times = hourly.time || [];
      const foundHour = deps.hourlyStart(times, pack);
      const start = foundHour < 0 ? times.length : foundHour;
      const now = Date.now();
      for (let i = start; i < Math.min(start+8,times.length); i++) {
        const stamp = deps.stamp(times[i], pack);
        const {live, code, temperature, probability} = W.planning.reading(pack, i, stamp, now);
        const clock = live ? t('weather.now', 'Now') : deps.clock(times[i], pack);
        const short = live || !deps.shortClock ? clock : deps.shortClock(times[i], pack);
        const chance = probability == null ? '—' : Math.round(probability) + '%';
        const label = [clock, condLabel(code), fmtTemp(temperature), chance].join(', ');
        hours += `<button type="button" class="weather-hourly-item" data-home-hour="${i}" data-hour-at="${stamp}" aria-label="${esc(label)}">
          <div>${esc(short)}</div><div class="ic">${deps.icon(code, deps.night(pack, live ? undefined : times[i]))}</div>
          <div class="t">${esc(fmtTemp(temperature))}</div><div class="p">${probability === 0 ? '' : chance}</div></button>`;
      }
      const plan=deps.plan ? deps.plan(pack) : '';
      const insight = plan ? '' : deps.insight(pack);
      const windows = planningTimes(pack, now);
      const daily = deps.dailyPreview ? deps.dailyPreview(pack) : '';
      const previewCount=(daily.match(/data-day-date=/g) || []).length;
      const waitingHours=pack.needsEnrich && !pack.stored && !pack.enrichmentError;
      const hourlyLabel = esc(pack.stored ? t('weather.savedHourlyForecast', 'Saved hourly forecast') : t('weather.nextHours', 'Next hours'));
      const skyPreview = deps.hasSkyPreview(pack, start, now)
        ? `<button type="button" data-home-preview>${esc(t('weather.skyPreview'))}</button>` : '';
      const markup = `
        ${cityHeading}
        <div class="weather-home-current">
          <div class="weather-home-reading"><span class="weather-home-temperature">${esc(fmtTemp(current.temperature_2m))}</span><p class="weather-home-feels">${esc(t('weather.feelsLike','Feels like'))} ${esc(fmtTemp(current.apparent_temperature))}</p></div>
          <div class="weather-home-description">
            <div class="weather-home-icon" aria-hidden="true">${deps.icon(current.weather_code,deps.night(pack))}</div>
            <p class="weather-home-condition">${esc(condLabel(current.weather_code))}</p>
            <p class="weather-home-range"><span>${esc(t('weather.high','H'))}:${esc(fmtTemp(range.hi))}</span><span>${esc(t('weather.low','L'))}:${esc(fmtTemp(range.lo))}</span></p>
          </div>
        </div>
        ${deps.alertsMarkup(pack)}
        ${plan || insight || windows ? `<div class="weather-home-insight">${plan ? `<div class="weather-home-plan">${plan}</div>` : esc(insight)}${windows}</div>` : ''}
        <div class="weather-home-enrollment"></div>
        <div class="weather-home-outlook"><div class="weather-home-hours">
          <div class="weather-home-hours-heading"><span class="weather-home-caption">${hourlyLabel}</span>${skyPreview}</div>
          <div class="weather-hourly" tabindex="0" role="group" aria-label="${hourlyLabel}">${hours || `<div class="weather-hourly-loading">${waitingHours ? '<span class="loader" aria-hidden="true"></span>' : ''}<span>${esc(!waitingHours ? t('weather.hourlyUnavailable','Hourly forecast unavailable') : t('weather.loadingForecast','Loading forecast…'))}</span></div>`}</div>
        </div>
        ${daily ? `<div class="weather-home-daily"><span class="weather-home-caption">${esc(previewCount ? t('weather.dailyN','{n}-Day Forecast').replace('{n}',String(previewCount)) : t('weather.daily','10-Day Forecast'))}</span>${previewCount ? daily : '<p>'+esc(t('weather.unavailable','Unavailable'))+'</p>'}</div>` : ''}</div>
        <div class="weather-home-meta"><small>${esc(deps.updated(pack))}</small><div class="weather-home-actions"><button type="button" data-home-open>${esc(t('weather.viewForecast','View forecast'))}</button></div></div>`;
      const paintKey = cityKey(city)+'|'+markup;
      if (paintedMarkup === paintKey) { placePrimaryControls(); return; }
      paintedMarkup = paintKey;
      home.innerHTML = markup;
      placePrimaryControls(restoreControlFocus);
      home.querySelectorAll('[data-home-hour]').forEach(function (button) {
        button.addEventListener('click',function () { const i=Number(button.dataset.homeHour); deps.openDay(selectedCity(),deps.dateKey(times[i],pack),i); });
      });
      home.querySelectorAll('[data-day-date]').forEach(function (button) {
        button.addEventListener('click',function () { deps.openDay(selectedCity(),button.dataset.dayDate); });
      });
      const strip = home.querySelector('.weather-hourly');
      const previewButton = home.querySelector('[data-home-preview]');
      const forecastButton = home.querySelector('[data-home-open]');
      previewButton?.addEventListener('click', () => deps.openSkyPreview(selectedCity(), previewButton));
      strip.scrollLeft = previousScroll;
      if (restoreStripFocus) strip.focus({preventScroll:true});
      else if (restoreOpenFocus) forecastButton.focus({preventScroll:true});
      else if (restorePreviewFocus) (previewButton || forecastButton).focus({preventScroll:true});
      else if(previousHourFocus) home.querySelector('[data-hour-at="'+previousHourFocus+'"]')?.focus({preventScroll:true});
      else if (previousDayFocus) {
        const day = Array.from(home.querySelectorAll('[data-day-date]')).find(button=>button.dataset.dayDate === previousDayFocus);
        if (day) day.focus({preventScroll:true});
      }
      forecastButton.addEventListener('click', () => deps.open(selectedCity()));
      deps.bindAlerts(home,pack);
      if(deps.bindHourly) deps.bindHourly(strip);

      if (pack.needsEnrich && !pack.stored && !pack.enrichmentError && !enriching.has(cityKey(city))) {
        enriching.add(cityKey(city));
        deps.enrich(city).then(render).catch(function () { pack.enrichmentError = true; render(); }).finally(() => enriching.delete(cityKey(city)));
      }
    }
    return {render, filter, sunsetFor:city => sunsets.get(cityKey(city))};
  };
})(window);
