'use strict';
/**
 * Regressions this suite exists to prevent. Each one was a real defect found during review.
 *
 *  1. The list must load the LIGHT query (no hourly, three daily fields). Asking for the full
 *     shape for the visible catalog on boot costs much more data and time.
 *  2. Opening a city must upgrade that pack to the FULL shape, and the detail must actually
 *     render the result. The enrichment re-render used to be gated on `isDetailVisible()`,
 *     which reads a class the enter animation withholds for two frames — so a fast response
 *     was fetched and then discarded, leaving the detail with no hourly, sunrise or UV data.
 *  3. A manual refresh must mark the shell busy for assistive tech and clear it afterwards.
 *  4. The theme must follow the OS light/dark setting — resolved before first paint, and
 *     re-resolved when the OS flips while the app is open. A stale appearance/style pair left
 *     behind by the multi-tool site this app was extracted from must be ignored.
 *
 * The provider stub answers according to the request, so a light pack stays light and a full
 * request stays full. Without that, this file could not tell the two apart.
 */
const { test, expect } = require('@playwright/test');
const {closeMap,attemptUserScroll,prepareAppearance,changeAppearance,changeLanguage}=require('./browser-actions');


const LIGHT_DAILY = 'weather_code,temperature_2m_max,temperature_2m_min';

function iso(offsetHours, base) { return new Date(base + offsetHours * 3600000).toISOString(); }
function ymd(offsetDays, base) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(base + offsetDays * 86400000));
}

function body(light, base, seed) {
  const times = Array.from({ length: 264 }, (_, i) => iso(i - 12, base));
  const firstDay = light ? 0 : -1;                    // the full query uses past_days=1
  const days = Array.from({ length: light ? 10 : 11 }, (_, i) => ymd(firstDay + i, base));
  const current = {
    time: iso(0, base), temperature_2m: 20 + seed, apparent_temperature: 19 + seed,
    relative_humidity_2m: 55, weather_code: 2, wind_speed_10m: 3.5, wind_direction_10m: 220,
    surface_pressure: 1012, visibility: 10000, precipitation: 0
  };
  const daily = {
    time: days,
    weather_code: days.map(() => 2),
    temperature_2m_max: days.map(() => 26),
    temperature_2m_min: days.map(() => 14)
  };
  if (light) return { latitude: 0, longitude: 0, timezone: 'America/New_York', current, daily };
  return {
    latitude: 0, longitude: 0, timezone: 'America/New_York', current,
    hourly: {
      time: times,
      temperature_2m: times.map((_, i) => 18 + 6 * Math.sin(i / 5)),
      apparent_temperature: times.map((_, i) => 17 + 6 * Math.sin(i / 5)),
      weather_code: times.map(() => 2),
      precipitation_probability: times.map(() => 10),
      precipitation: times.map(() => 0),
      wind_speed_10m: times.map(() => 3),
      wind_direction_10m: times.map(() => 200),
      relative_humidity_2m: times.map(() => 50),
      surface_pressure: times.map(() => 1012),
      uv_index: times.map((_, i) => Math.max(0, 6 * Math.sin(((i % 24) - 6) / 12 * Math.PI)))
    },
    daily: Object.assign({}, daily, {
      sunrise: days.map((d) => d + 'T06:16'), sunset: days.map((d) => d + 'T19:24'),
      uv_index_max: days.map(() => 6), precipitation_sum: days.map(() => 1.2),
      precipitation_probability_max: days.map(() => 30)
    })
  };
}

/** Stub the providers, answering in the shape the request actually asked for. */
async function stubWeather(page, log, options = {}) {
  const base = Date.now();
  await page.route(/api\.bigdatacloud\.net|nominatim\.openstreetmap\.org/,route=>route.fulfill({json:{city:'Bayview',principalSubdivision:'Test region',countryName:'France',countryCode:'FR'}}));
  await page.route(/\/api\/international-alerts(?:\?|$)/, route => route.fulfill({
    json: { availability: 'available', provider: 'IFRC Alert Hub', country: 'Japan', alerts: [], truncated: false, fetchedAt: Date.now() }
  }));
  await page.route(/api\.weather\.gov|api\.open-meteo\.com|air-quality-api\.open-meteo\.com|geocoding-api\.open-meteo\.com/, async (route) => {
    const url = route.request().url();
    if (url.includes('geocoding')) return route.fulfill({ json: { results: [] } });
    if (url.includes('alerts')) return route.fulfill({ json: { features: [] } });
    if (url.includes('air-quality')) return route.fulfill({ json: { current: { us_aqi: 42, pm2_5: 8, pm10: 12, european_aqi: 30 } } });
    if (url.includes('points')) return route.fulfill({ json: { properties: { gridId: 'OKX', gridX: 33, gridY: 37, timeZone: 'America/New_York', forecast: 'https://api.weather.gov/gridpoints/OKX/33,37/forecast', forecastHourly: 'https://api.weather.gov/gridpoints/OKX/33,37/forecast/hourly' } } });

    const u = new URL(url);
    const light = !u.searchParams.has('hourly');
    const lats = String(u.searchParams.get('latitude') || '').split(',');
    if (log) {
      log.push({
        light, coords: lats.length,
        hasHourly: u.searchParams.has('hourly'),
        hasPastDays: u.searchParams.has('past_days'),
        hourly: u.searchParams.get('hourly') || '',
        daily: u.searchParams.get('daily') || ''
      });
    }
    const many = lats.map((_, i) => {
      const pack=body(light,base,i+1);
      if (options.isDay != null) pack.current.is_day=options.isDay ? 1 : 0;
      return pack;
    });
    return route.fulfill({ json: many.length > 1 ? many : many[0] });
  });
}

test('language switching updates visible tooltips together with accessible labels', async ({page}) => {
  await stubWeather(page);
  await page.goto('/');
  await changeLanguage(page,'fr');
  await expect(page.locator('html')).toHaveAttribute('lang','fr');
  for (const id of ['weatherRefresh','weatherLocate','weatherMapOpen']) {
    const control=page.locator('#'+id);
    const label=await control.getAttribute('aria-label');
    expect(label).toBeTruthy();
    await expect(control).toHaveAttribute('title',label);
  }
  await changeLanguage(page,'en');
  await expect(page.locator('#weatherRefresh')).toHaveAttribute('title','Refresh');
  await expect(page.locator('#weatherLocate')).toHaveAttribute('title','Use my location');
});

test('the list loads the light query and the detail upgrades itself to full @core', async ({ page }) => {
  const log = [];
  await stubWeather(page, log);
  await page.goto('/');
  // Settle on the high/low line: the US row legitimately shows "—" for the current
  // temperature here because the NWS stub below returns a grid-points body with no
  // temperature in it, and a real NWS response always has one.
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:', { timeout: 20000 });
  await page.waitForTimeout(2000);

  // ── the boot batch must ask for the light shape ──
  const batches = log.filter((r) => r.coords > 1);
  expect(batches.length, 'no batched list request was made').toBeGreaterThan(0);
  for (const b of batches) {
    expect(b.light, `list batch requested the full shape: ${JSON.stringify(b)}`).toBe(true);
    expect(b.hasHourly).toBe(false);
    expect(b.hourly).toBe('');
    expect(b.hasPastDays).toBe(false);
    expect(b.daily).toBe(LIGHT_DAILY);
  }

  // ── a light pack must still render a complete row ──
  const tokyo = page.locator('#weatherList .weather-row').filter({ hasText: 'Tokyo' }).first();
  await expect(tokyo).toBeVisible();
  await expect(tokyo.locator('.weather-row-temp')).not.toHaveText('—');
  await expect(tokyo.locator('.weather-row-hl')).toContainText('H:');
  await expect(tokyo.locator('.weather-row-hl')).toContainText('L:');

  // ── opening it must fetch the full shape AND render it ──
  const before = log.length;
  await tokyo.click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const fullRequest = log.slice(before).find((r) => r.hasHourly);
  expect(fullRequest, 'opening the detail never requested the full shape').toBeTruthy();
  expect(fullRequest.hourly).toContain('wind_gusts_10m');
  expect(fullRequest.daily).toContain('wind_gusts_10m_max');

  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 10000 });
  expect(await page.locator('#weatherModules .weather-hourly-item').count()).toBeGreaterThan(12);
  await expect(page.locator('.weather-daily-row')).toHaveCount(10);
  const uv = (await page.locator('.weather-mod[data-sheet="uv"] .weather-mod-value').textContent()).trim();
  expect(uv, 'UV value missing after enrichment').not.toBe('—');

  // sunrise/sunset only exist in the full body, so a time proves the merge landed
  const sunMod = page.locator('.weather-mod[data-sheet="sun"]');
  await expect(sunMod).toBeVisible();
  await sunMod.click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/, { timeout: 10000 });
  await expect(page.locator('#weatherSheetBody')).toContainText(/\d{1,2}:\d{2}/);
});

test('a deep link opens a complete detail immediately @core', async ({ page }) => {
  const log = [];
  await stubWeather(page, log);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/, { timeout: 20000 });
  expect(log.some((r) => r.hasHourly), 'deep link did not request the full shape').toBe(true);
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.weather-daily-row')).toHaveCount(10);
});

test('a failed warning link keeps the city, warning and retry through reload', async ({ page }) => {
  await stubWeather(page);
  let unavailable = true;
  await page.route('https://api.open-meteo.com/**', route => {
    const latitude = new URL(route.request().url()).searchParams.get('latitude');
    return unavailable && latitude === '48.85' ? route.fulfill({ status: 503 }) : route.fallback();
  });
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country_code=FR&alert=warning-id&alert_event=Flood%20Warning');
  const detail = page.locator('#weatherDetail');
  const retry = detail.getByRole('button', { name: 'Retry' });
  await expect(detail.getByRole('heading', { name: 'Paris' })).toBeVisible();
  await expect(detail.getByRole('alert')).toContainText('Flood Warning');
  await expect(retry).toBeVisible();
  await page.reload();
  await expect(detail.getByRole('alert')).toContainText('Flood Warning');
  unavailable = false;
  await retry.click();
  await expect(detail.locator('.weather-hourly-item').first()).toBeVisible();
  await detail.getByRole('button', { name: 'Back to city list' }).click();
  await expect(detail).toBeHidden();
  await expect(page).not.toHaveURL(/alert=/);
});

test('hourly forecast starts at the new hour and distinguishes missing conditions from clear sky', async ({ page }) => {
  const now = Date.parse('2026-11-18T19:00:00Z');
  await page.clock.setFixedTime(now);
  await stubWeather(page);
  await page.route('https://api.open-meteo.com/**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('latitude') !== '48.85') return route.fallback();
    const forecast = body(false, now, 0);
    forecast.hourly.weather_code[12] = 95;
    forecast.hourly.weather_code[14] = null;
    forecast.hourly.weather_code[13] = 0;
    return route.fulfill({ json: forecast });
  });
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country_code=FR');
  const hours = page.locator('#weatherModules .weather-hourly-item');
  await expect(hours.first()).toHaveAttribute('data-hour-at', String(now));
  await expect(hours.first().locator('div').first()).toHaveText('Now');
  await expect(hours.first()).toHaveAttribute('aria-label', /Now, Partly cloudy/i);
  await expect(hours.nth(2)).toHaveAttribute('aria-label', /Unavailable/);
  await expect(hours.nth(2).locator('use')).toHaveAttribute('href', '#lucide-minus');
  await expect(hours.nth(1)).toHaveAttribute('aria-label', /Clear/);
});

test('a failed favorite save or undo leaves the saved state unchanged', async ({ page }) => {
  await stubWeather(page);
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'duskline-weather-favorites' && window.rejectFavoriteWrite) {
        throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      }
      return set.call(this, key, value);
    };
  });
  await page.goto('/?city=tokyo');
  const favorite = page.locator('#weatherDetailFav');
  const toast = page.locator('#weatherToast');
  await page.evaluate(() => { window.rejectFavoriteWrite = true; });
  await favorite.click();
  await expect(toast).toHaveText('Could not update saved places.');
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => { window.rejectFavoriteWrite = false; });
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await favorite.click();
  await page.evaluate(() => { window.rejectFavoriteWrite = true; });
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toHaveText('Could not update saved places.');
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
});

test('a manual refresh marks the shell busy and clears it again', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:', { timeout: 20000 });
  await page.route(/api\.open-meteo\.com/, async route => {
    await new Promise(resolve => setTimeout(resolve, 500));
    await route.fallback();
  });

  const shell = page.locator('#weatherShell');
  await expect(shell).not.toHaveAttribute('aria-busy', 'true');
  await page.click('#weatherRefresh');
  await expect(shell).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#weatherRefresh')).toHaveClass(/is-busy/);
  const spin = await page.locator('#weatherRefresh svg').evaluate(node => getComputedStyle(node).animationName);
  expect(spin).toBe('wx-refresh-spin');
  await expect(shell).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
  await expect(page.locator('#weatherRefresh')).not.toHaveClass(/is-busy/);
});

test('the theme follows the OS, before first paint and when the OS flips', async ({ page, browserName }) => {
  await stubWeather(page, null);

  await prepareAppearance(page,'dark',browserName);
  await page.goto('/');
  // boot.js resolves this in <head>, ahead of the stylesheet, so there is no flash of the
  // wrong theme. Both the attribute and the browser-chrome colour must agree.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'glass');
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#000000');

  // Flipping the OS preference while the app is open must re-resolve live.
  await changeAppearance(page,'light',browserName);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'minimal');
  expect(await page.locator('html').evaluate((el) => el.style.colorScheme)).toBe('light');
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#f5f5f7');
});

test('a stale parent-site appearance preference is ignored', async ({ page, browserName }) => {
  // These keys belonged to a Settings overlay this app does not ship. `light` + `classic`
  // used to select the `elegant` theme; now nothing may read them at all.
  await page.addInitScript(() => {
    localStorage.setItem('duskline-appearance', 'light');
    localStorage.setItem('duskline-style', 'classic');
  });
  await prepareAppearance(page,'dark',browserName);
  await stubWeather(page, null);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'glass');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:', { timeout: 20000 });
});

test('first visit offers My Sky above a compact global preview', async ({ page }) => {
  const log = [];
  await stubWeather(page, log);
  await page.goto('/');
  await expect(page.locator('#weatherStart')).toBeVisible();
  await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
  await expect(page.locator('#weatherMore')).toBeVisible();
  await expect(page.locator('#weatherList .weather-region-heading')).toHaveCount(0);
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:');
  expect(log.filter((r) => r.coords > 1).every((r) => r.coords <= 6)).toBe(true);
  await page.locator('#weatherMore').click();
  await expect(page.locator('#weatherList .weather-row')).toHaveCount(36);
  await expect(page.locator('#weatherMore')).toBeHidden();
});

test('switching to an uncached My Sky place shows non-blocking progress until it loads', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode', 'horizon');
    localStorage.setItem('duskline-weather-favorites', JSON.stringify([{
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.06,
      tz: 'America/New_York', country: 'United States', country_code: 'US'
    }]));
  });
  await stubWeather(page, null);
  await page.route(/api\.open-meteo\.com\/v1\/forecast(?:\?|$)/, async route => {
    const latitude = new URL(route.request().url()).searchParams.get('latitude') || '';
    if (latitude.split(',').some(value => Math.abs(Number(value) - 42.36) < 0.01)) {
      await new Promise(resolve => setTimeout(resolve, 700));
    }
    await route.fallback();
  });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:', { timeout: 20000 });
  await page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherModeSwitch')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#weatherHome')).toContainText('Boston', { timeout: 15000 });
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
  await expect(page.locator('#weatherModeSwitch')).not.toHaveAttribute('aria-busy', 'true');
});

test('a failed search selection explains the failure and closes its loading detail @core', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:');
  await page.route(/geocoding-api\.open-meteo\.com/, route => route.fulfill({ json: {
    results: [{ name: 'Boston', latitude: 42.36, longitude: -71.06, admin1: 'Massachusetts', country: 'United States', country_code: 'US', timezone: 'America/New_York' }]
  } }));
  await page.route(/^https:\/\/(api\.weather\.gov|api\.open-meteo\.com)\//, route => route.abort());
  await page.locator('#weatherSearch').fill('Boston');
  await page.locator('#weatherSuggest button[data-place-choice]').first().click();
  await expect(page.locator('#weatherError')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/, { timeout: 15000 });
  await expect(page.locator('#weatherError')).toContainText('Could not load');
});

test('a saved forecast remains visible after provider failure and is marked as saved @core', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  const row = page.locator('#weatherList .weather-row').first();
  await expect(row.locator('.weather-row-hl')).toContainText('H:');
  await row.click();
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#weatherDetailBack')).toBeFocused();
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherList .weather-row').first()).toBeFocused();
  await page.route(/api\.weather\.gov|api\.open-meteo\.com|air-quality-api\.open-meteo\.com/, route => route.abort());
  await page.reload();
  const saved = page.locator('#weatherList .weather-row').first();
  await expect(saved).toContainText('Saved forecast');
  await expect(saved.locator('.weather-row-temp')).not.toHaveText('—');
});

test('hourly charts can be explored with a keyboard @core', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('#weatherList .weather-row').first().click();
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  const chart = page.locator('#weatherSheet .weather-chart-wrap[role="slider"]').first();
  await expect(chart).toBeVisible();
  await chart.focus();
  await chart.press('Home');
  await expect(chart).toHaveAttribute('aria-valuenow', '0');
  await chart.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuenow', '1');
  await chart.press('End');
  const last = Number(await chart.getAttribute('aria-valuemax'));
  await expect(chart).toHaveAttribute('aria-valuenow', String(last));
});

test('hourly chart values update on pointer hover and reset when the pointer leaves', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/?city=nyc');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  const chart = page.locator('#weatherSheet .weather-chart-wrap[role="slider"]').first();
  await expect(chart).toBeVisible();
  // The sheet animates in; measure the chart only after its target settles.
  await chart.evaluate(node => Promise.all(node.closest('.weather-sheet').getAnimations({subtree:true})
    .filter(animation => animation.effect && animation.effect.getComputedTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
  const initialIndex = await chart.getAttribute('aria-valuenow');
  const restingIndex = await chart.getAttribute('data-rest-idx');
  const maxIndex = Number(await chart.getAttribute('aria-valuemax'));
  const svg = chart.locator('svg');
  await svg.scrollIntoViewIfNeeded();
  const box = await svg.boundingBox();
  expect(box).toBeTruthy();
  // Pick the opposite side of the plot; the current hour varies with the clock.
  const hoverFraction = Number(initialIndex) <= maxIndex / 2 ? 0.85 : 0.15;
  await page.mouse.move(box.x + box.width * hoverFraction, box.y + box.height * 0.55);
  await expect.poll(() => chart.getAttribute('aria-valuenow')).not.toBe(initialIndex);
  const hoveredReadout = await chart.locator('[data-readout]').textContent();
  expect(hoveredReadout).toBeTruthy();
  await page.mouse.move(0, 0);
  await expect(chart).toHaveAttribute('aria-valuenow', restingIndex);
});

test.describe('installed offline shell', () => {
  test.use({serviceWorkers:'allow'});

test('the installed app opens a saved forecast offline', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The browser offline toggle bypasses workers during Firefox/WebKit navigation; real host-outage coverage runs in every engine.');
  await stubWeather(page, null);
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherDetailBack').click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15000 });
  await page.route(/api\.weather\.gov|api\.open-meteo\.com|air-quality-api\.open-meteo\.com/, route => route.abort());
  await page.context().setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#weatherList .weather-row').first()).toContainText('Saved forecast', { timeout: 15000 });
  await expect(page.locator('#weatherList .weather-row-temp').first()).not.toHaveText('—');
  await page.context().setOffline(false);
});

test('recently used legal languages remain available offline without downloading all packs', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.goto('/terms.html');
  const title = page.locator('[data-i18n="legal.terms.title"]');
  await changeLanguage(page,'fr');
  await expect(title).toHaveText('Conditions d’utilisation');
  await expect.poll(() => page.evaluate(async () => {
    const name=(await caches.keys()).find(key=>/^duskline-locales-v\d+$/.test(key));
    if (!name) return false;
    return (await (await caches.open(name)).keys()).some(request=>request.url.endsWith('/legal/packs/fr.json'));
  })).toBe(true);
  await changeLanguage(page,'en');
  await page.context().setOffline(true);
  await changeLanguage(page,'fr');
  await expect(title).toHaveText('Conditions d’utilisation');
  await page.context().setOffline(false);
});

});

test('detail and info sheet return focus to the control that opened them', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  const row = page.locator('#weatherList .weather-row').first();
  await expect(row.locator('.weather-row-hl')).toContainText('H:');
  await row.click();
  const tile = page.locator('#weatherModules [data-sheet="feels"]');
  await tile.click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await page.locator('#weatherSheetClose').click();
  await expect(tile).toBeFocused();
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherList .weather-row').first()).toBeFocused();
});

test('dragging a mobile sheet closed returns focus to its opener', async ({page}) => {
  await page.setViewportSize({width:430,height:932});
  await stubWeather(page);
  await page.goto('/');
  const opener=page.locator('#weatherUnitsBtn');
  await opener.click();
  const sheet=page.locator('#weatherSheet');
  await expect(sheet).toHaveClass(/is-raised/);
  await expect(page.locator('#weatherSheetPanel')).toBeFocused();
  const grab=page.locator('#weatherSheet [data-sheet-grab]');
  // Finish the entry transition before starting a real pointer gesture.
  await expect.poll(()=>grab.evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThan(0);
  await page.waitForTimeout(450);
  const bounds=await grab.boundingBox();
  await page.mouse.move(bounds.x+30,bounds.y+8);
  await page.mouse.down();
  await page.mouse.move(bounds.x+30,bounds.y+220,{steps:12});
  await page.mouse.up();
  await expect(sheet).toHaveAttribute('aria-hidden','true');
  await expect(opener).toBeFocused();
});

test('Units sheet locks background scrolling and restores the previous page position @core', async ({page})=>{
  await page.setViewportSize({width:390,height:844});await stubWeather(page);await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible();
  await page.evaluate(()=>window.scrollTo({top:80,behavior:'instant'}));
  const before=await page.evaluate(()=>({scroll:scrollY,top:document.body.getBoundingClientRect().top}));
  expect(before.scroll).toBeGreaterThan(0);
  await page.locator('#weatherUnitsBtn').click();
  const sheet=page.locator('#weatherSheet');await expect(sheet).toHaveClass(/open/);
  await page.locator('.weather-settings-units summary').click();
  await expect(page.locator('#wxTempUnits')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.body.getBoundingClientRect().top)).toBe(before.top);
  await page.mouse.move(24,800);await attemptUserScroll(page,600);
  await expect.poll(()=>page.evaluate(()=>document.body.getBoundingClientRect().top)).toBe(before.top);
  await page.locator('#weatherSheetClose').click();await expect(sheet).not.toHaveClass(/open/);
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(before.scroll);
  await page.mouse.move(24,800);await attemptUserScroll(page,600);
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(before.scroll);
});

test('closing a city does not dismiss a place picker opened during its exit transition', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.059,
      tz: 'America/New_York', country: 'United States', country_code: 'US'
    }));
  });
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('#weatherHome [data-home-open]').click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.evaluate(() => {
    document.querySelector('#weatherDetailBack').click();
    document.querySelector('#weatherGreetingPlace').click();
  });
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await page.waitForTimeout(300);
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(page.locator('#weatherSheetBody [role="radio"]')).toHaveCount(1);
});

test('image sharing uses the native sheet on the tap and cancellation never downloads', async ({page}, testInfo) => {
  const downloads = [];
  page.on('download', item => downloads.push(item));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', {configurable:true, value: data =>
      data.files?.length === 1 && data.files[0] instanceof File && data.files[0].type === 'image/png'});
    Object.defineProperty(navigator, 'share', {configurable:true, value: async ({files}) => {
      const file = files[0];
      window.sharedImage = {name:file.name, bytes:file.size, active:navigator.userActivation.isActive};
      throw new DOMException('Cancelled', 'AbortError');
    }});
  });
  await stubWeather(page);
  await page.goto('/?city=tokyo');
  const share = page.locator('#weatherDetailShare');
  await share.focus();
  await share.press('Enter');
  const image = page.locator('[data-share=image]');
  await expect(image).toBeEnabled();
  await expect(image.locator('canvas')).toBeVisible();
  await expect(image).toHaveAccessibleDescription(/Tokyo/);
  await expect(page.locator('[data-share=link]')).toBeVisible();
  await page.locator('#weatherSheetPanel').screenshot({path:testInfo.outputPath('share.png')});
  await image.click();
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await expect(share).toBeFocused();
  const file = await page.evaluate(() => window.sharedImage);
  expect(file.name).toBe('duskline-Tokyo.png');
  expect(file.bytes).toBeGreaterThan(10000);
  expect(file.active).toBe(true);
  expect(downloads).toHaveLength(0);
});

test('touch devices without file sharing can save the image in place', async ({page}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch);
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', {value:() => false}));
  await stubWeather(page);
  await page.goto('/?city=tokyo');
  await page.locator('#weatherDetailShare').click();
  await page.locator('[data-share=image]').click();
  const image = page.locator('.wx-share-preview');
  await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBe(1080);
  await page.keyboard.press('Escape');
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await expect(page.locator('#weatherDetail')).toBeVisible();
});

test('share creates a direct city link with its forecast coordinates', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { window.__sharedForecast = data; } });
  });
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailShare').click();
  await page.locator('[data-share=link]').click();
  const shared = await page.evaluate(() => window.__sharedForecast);
  expect(shared.title).toContain('Tokyo');
  const url = new URL(shared.url);
  expect(url.searchParams.get('lat')).toBe('35.6762');
  expect(url.searchParams.get('lon')).toBe('139.6503');
});

test('search offers recently opened cities without a geocoding request', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherDetailBack').click();
  await page.locator('#weatherSearch').focus();
  await expect(page.locator('#weatherSuggest')).toBeVisible();
  await expect(page.locator('#weatherSuggest .s-group')).toContainText('Recent places');
  await expect(page.locator('#weatherSuggest button[data-place-choice]').first()).toContainText('New York');
});

test('the empty My Sky message uses dark readable text on the light canvas', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('[data-weather-mode="my-sky"]').click();
  const message = page.locator('#weatherMySkyEmpty p');
  await expect(message).toBeVisible();
  expect(await message.evaluate(el => getComputedStyle(el).color)).toBe('rgb(36, 73, 102)');
});

test('mobile city details avoid backdrop blur while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const card = page.locator('#weatherModules .weather-mod').first();
  await expect(card).toBeVisible();

  const appearance = await card.evaluate(element => ({
    mobileLite: document.documentElement.getAttribute('data-mobile-lite'),
    backdrop: getComputedStyle(element).backdropFilter
  }));
  expect(appearance.mobileLite).toBe('true');
  expect(appearance.backdrop).toBe('none');

  const scroll = page.locator('#weatherDetailScroll');
  const dimensions = await scroll.evaluate(element => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight
  }));
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight);
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(card).toHaveCSS('backdrop-filter','none');
});

test('detail actions stay in the top right and the footer uses the current year', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubWeather(page, null);
  await page.goto('/');
  await expect(page.locator('#dusklineYear')).toHaveText(String(new Date().getFullYear()));
  await expect(page.locator('.gallery-app-footer-copy')).toContainText('Tim G (TGthms)');
  const footerGap = await page.evaluate(() => {
    const copy = document.querySelector('.gallery-app-footer-copy').getBoundingClientRect();
    const links = document.querySelector('.gallery-app-footer .footer-legal-links').getBoundingClientRect();
    return links.top - copy.bottom;
  });
  expect(footerGap).toBeLessThan(80);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const position = await page.locator('.weather-detail-bar-actions').evaluate(node => {
    const box = node.getBoundingClientRect();
    return { right: box.right, top: box.top };
  });
  expect(position.right).toBeGreaterThan(1400);
  expect(position.top).toBeLessThan(80);
  const humidity = page.locator('#weatherModules [data-sheet="humidity"]');
  await expect(humidity).toBeVisible();
  await humidity.click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/, { timeout: 10000 });
  // The grab handle is hidden on desktop viewports via media query; allow time for it to apply.
  await expect(page.locator('#weatherSheet .wx-sheet-grab')).toBeHidden({ timeout: 10000 });
  const sheetSpacing = await page.locator('#weatherSheet').evaluate(node => {
    const panel = node.querySelector('.weather-sheet-panel').getBoundingClientRect();
    const icon = node.querySelector('.wx-sheet-dragzone .wx-sheet-icon').getBoundingClientRect();
    return icon.top - panel.top;
  });
  expect(sheetSpacing).toBeGreaterThanOrEqual(20);
});

test('My Sky checking copy and completed forecast each expose a complete greeting', async ({ page }) => {
  // Compact My Sky puts the city heading and loading status inside the forecast.
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-motion', 'full');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.059,
      tz: 'America/New_York', country: 'United States', country_code: 'US'
    }));
  });
  await stubWeather(page, null);
  let releaseForecast;
  const forecastGate = new Promise(resolve => { releaseForecast = resolve; });
  await page.route(/api\.open-meteo\.com/, async route => {
    await forecastGate;
    await route.fallback();
  });
  await page.goto('/');
  const heading = page.locator('#weatherGreeting');
  const visibleCopy = page.locator('#weatherGreetingText');
  await expect(heading).toHaveAccessibleName(/checking the weather/i);
  await expect(visibleCopy).toHaveText(await heading.getAttribute('aria-label'));
  await expect(visibleCopy).toHaveCSS('opacity', '1');
  releaseForecast();
  await expect(heading).toHaveAccessibleName(/^Good (morning|afternoon|evening|night) · Boston$/, { timeout: 15000 });
  await expect(visibleCopy).toHaveText(await heading.getAttribute('aria-label'));
});

test('the first Horizon greeting reveals the full sentence once in Full motion', async ({ page }) => {
  await stubWeather(page, null);
  await page.addInitScript(() => {
    window.greetingReveals = [];
    if (!localStorage.getItem('duskline-motion')) localStorage.setItem('duskline-motion', 'full');
    document.addEventListener('animationstart', event => {
      if (event.animationName === 'wx-greeting-reveal') window.greetingReveals.push(event.target.textContent);
    });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const heading = page.locator('#weatherGreeting');
  const visibleCopy = page.locator('#weatherGreetingText');
  const readReveals = () => page.evaluate(() => window.greetingReveals);
  const greeting = /^Good (morning|afternoon|evening|night)(?: — |\. ).+/;
  await expect(heading).toHaveAccessibleName(greeting);
  await expect.poll(readReveals).toEqual([await visibleCopy.textContent()]);
  await expect(visibleCopy).toHaveCSS('opacity', '1');
  await page.locator('#weatherRefresh').click();
  await expect(page.locator('#weatherRefresh')).not.toHaveAttribute('aria-busy', 'true');
  expect(await readReveals()).toEqual([await visibleCopy.textContent()]);

  for (const motion of ['reduced', 'off']) {
    await page.evaluate(value => localStorage.setItem('duskline-motion', value), motion);
    await page.reload();
    await expect(heading).toHaveAccessibleName(greeting);
    await expect(visibleCopy).toHaveCSS('animation-name', 'none');
    await expect(visibleCopy).toHaveCSS('opacity', '1');
    expect(await readReveals()).toEqual([]);
  }
});

test('search shows progress and saves a result directly with confirmation', async ({ page }) => {
  await stubWeather(page, null);
  await page.route(/geocoding-api\.open-meteo\.com/, async route => {
    await new Promise(resolve => setTimeout(resolve, 500));
    await route.fulfill({ json: { results: [{
      name: 'Boston', latitude: 42.36, longitude: -71.06, admin1: 'Massachusetts',
      country: 'United States', country_code: 'US', timezone: 'America/New_York'
    }] } });
  });
  await page.goto('/');
  await page.locator('#weatherSearch').fill('Boston');
  await expect(page.locator('#weatherSuggest .s-loading')).toBeVisible();
  await expect(page.locator('#weatherSearch')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#weatherSuggest .s-add')).toBeVisible();
  await expect(page.locator('#weatherSuggest .s-add svg.weather-save-icon')).toBeVisible();
  await page.locator('#weatherSuggest [data-place-choice]').hover();
  expect(await page.locator('#weatherSuggest [data-place-choice]').evaluate(node => getComputedStyle(node).borderRadius)).toBe('10px');
  await page.locator('#weatherSuggest .s-add').click();
  await expect(page.locator('.weather-toast')).toContainText('Added to My Sky');
  await expect(page.locator('#weatherSuggest')).toBeHidden();
  await expect(page.locator('#weatherSearch')).toBeFocused();
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherHome')).toContainText('Boston');
});

test('a denied location request gives visible feedback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition(_success, error) { error({ code: 1 }); } }
    });
  });
  await stubWeather(page, null);
  await page.goto('/');
  await page.locator('#weatherLocate').click();
  await expect(page.locator('.weather-toast')).toHaveClass(/is-visible/);
  await expect(page.locator('.weather-toast')).toContainText('permission was denied');
});

test('share exposes a selectable link when clipboard APIs are unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = () => false;
  });
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailShare').click();
  await page.locator('[data-share=link]').click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(page.locator('#wxShareLink')).toHaveValue(/lat=35\.6762.*lon=139\.6503/);
  await expect(page.locator('#wxShareLink')).toBeFocused();
});

test('share confirms a legacy clipboard copy when native clipboard is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = () => true;
  });
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailShare').click();
  await page.locator('[data-share=link]').click();
  await expect(page.locator('.weather-toast')).toContainText('Link copied');
  await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
});

test('a light city pack explains hourly loading until full data arrives', async ({ page }) => {
  await stubWeather(page, null);
  let releaseFull;
  const fullReady = new Promise(resolve => { releaseFull = resolve; });
  await page.route(/api\.open-meteo\.com/, async route => {
    if (route.request().url().includes('hourly=')) await fullReady;
    await route.fallback();
  });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row .weather-row-hl').first()).toContainText('H:');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('.weather-hourly-loading')).toBeVisible();
  await expect(page.locator('.weather-hourly-loading')).toContainText('Loading forecast');
  const hourlyTile = page.locator('#weatherModules [data-sheet="conditions"]');
  const loadingTile = await hourlyTile.boundingBox();
  const loadingContent = await page.locator('.weather-hourly-loading').boundingBox();
  expect(loadingTile).toBeTruthy();
  expect(loadingContent).toBeTruthy();
  expect(Math.abs((loadingContent.x + loadingContent.width / 2) - (loadingTile.x + loadingTile.width / 2))).toBeLessThan(2);
  releaseFull();
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible({ timeout: 15000 });
  const loadedTile = await hourlyTile.boundingBox();
  expect(Math.abs(loadedTile.height - loadingTile.height)).toBeLessThanOrEqual(5);
});

test('Hourly Forecast switches between actual and feels-like in the same sheet', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/?city=nyc');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  const sheet = page.locator('#weatherSheet');
  const chart = page.locator('#weatherSheetBody .weather-chart-wrap').first();
  await expect(sheet).toHaveClass(/open/);
  await expect(page.locator('#weatherSheetTitle')).toContainText(String(new Date().getFullYear()));
  await expect(page.locator('#weatherSheetBody [data-temp-mode="actual"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toHaveAttribute('data-kind', 'temperature_2m');
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap')).toHaveCount(2);

  await page.locator('#weatherSheetBody [data-temp-mode="feels"]').click();
  await expect(page.locator('#weatherSheetTitle')).toContainText(String(new Date().getFullYear()));
  await expect(page.locator('#weatherSheetBody [data-temp-mode="feels"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toHaveAttribute('data-kind', 'apparent_temperature');

  await page.locator('#weatherSheetClose').click();
  await page.locator('#weatherModules [data-sheet="feels"]').click();
  await expect(page.locator('#weatherSheetTitle')).toContainText(String(new Date().getFullYear()));
  await expect(page.locator('#weatherSheetBody [data-temp-mode="feels"]')).toHaveAttribute('aria-pressed', 'true');
});

test('calm conditions do not promote a zero percent rain insight', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).toBeVisible();
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).not.toContainText('Precipitation');
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).not.toBeEmpty();
});

test('a strong wind replaces the rain insight with timely wind guidance', async ({ page }) => {
  await stubWeather(page, null);
  await page.route(/api\.open-meteo\.com/, async route => {
    if (!route.request().url().includes('hourly=')) return route.fallback();
    const forecast = body(false, Date.now(), 1);
    forecast.current.wind_speed_10m = 20;
    return route.fulfill({ json: forecast });
  });
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).toContainText('Wind');
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).not.toContainText('Precipitation');
});

test('a forecast wind gust surfaces its expected local time', async ({ page }) => {
  await stubWeather(page, null);
  await page.route(/api\.open-meteo\.com/, async route => {
    if (!route.request().url().includes('hourly=')) return route.fallback();
    const forecast = body(false, Date.now(), 1);
    forecast.hourly.wind_gusts_10m = forecast.hourly.time.map((_, i) => i === 17 ? 22 : 4);
    return route.fulfill({ json: forecast });
  });
  await page.goto('/?city=tokyo');
  const insight = page.locator('#weatherDetailHero .weather-detail-insight');
  await expect(insight).toContainText('Gusts may reach');
  await expect(insight).toContainText('around');
});

test('the detail insight looks ahead to tomorrow near bedtime', async ({ page }) => {
  const bedtimeNewYork = new Date();
  bedtimeNewYork.setUTCHours(3, 0, 0, 0);
  await page.clock.install({ time: bedtimeNewYork });
  await stubWeather(page, null);
  await page.goto('/?city=nyc');
  await expect(page.locator('#weatherDetailHero .weather-detail-insight')).toContainText('Tomorrow');
});

test('light air quality sheet uses readable dark band colors', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const middayNewYork = new Date();
  middayNewYork.setUTCHours(17, 0, 0, 0);
  await page.clock.install({ time: middayNewYork });
  await stubWeather(page, null);
  await page.route(/air-quality-api\.open-meteo\.com/, route => route.fulfill({
    json: { current: { us_aqi: 66, pm2_5: 17, pm10: 27, us_aqi_pm2_5: 66, us_aqi_pm10: 55 } }
  }));
  await page.goto('/?city=nyc');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherModules [data-sheet="aqi"]').click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/wx-sheet-light/);
  await expect(page.locator('#wxAqiExtended .wx-air-contribution strong').first()).toBeVisible();
  const color = await page.locator('#wxAqiExtended .wx-air-contribution strong').first()
    .evaluate(node => getComputedStyle(node).color);
  expect(color).toBe('rgb(118, 83, 0)');
});

test('weather map exposes the active surface with Lucide controls and selectable layers @core', async ({ page }) => {
  await instrumentMap(page);
  await page.goto('/');
  const locationControl = await page.locator('#weatherLocate').evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height, radius: getComputedStyle(element).borderRadius,
      glyph: element.querySelector('use')?.getAttribute('href') };
  });
  expect(locationControl.width).toBe(44);
  expect(locationControl.height).toBe(44);
  expect(locationControl.radius).toContain('50%');
  expect(locationControl.glyph).toBe('#lucide-map-pin');
  await expect(page.locator('use[href*="assets/icons/"]')).toHaveCount(0);

  const openMap = page.locator('#weatherMapOpen');
  await expect(openMap).toBeVisible();
  await openMap.click();

  const dialog = page.getByRole('dialog', { name: 'Weather map' });
  await expect(dialog).toBeVisible({ timeout: 5000 });
  expect(await page.locator('html').evaluate(el => el.style.overflow)).toBe('hidden');
  expect(await page.locator('body').evaluate(el => el.style.overflow)).toBe('hidden');
  expect(await page.locator('.weather-page-sky').evaluate(el => getComputedStyle(el).visibility)).toBe('hidden');
  const backgroundPosition = await page.evaluate(() => window.scrollY);
  await page.mouse.move(8, 100);
  await attemptUserScroll(page,500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(backgroundPosition);
  await expect(dialog).toHaveAttribute('data-map-state', /ready|fallback/, {timeout:15000});
  if (await dialog.getAttribute('data-map-state') === 'ready') {
    await expect(dialog.locator('[data-weather-layer="temperature"]')).toHaveAttribute('aria-pressed', 'true');
    await dialog.locator('[data-weather-layer="wind"]').click();
    await expect(dialog.locator('[data-weather-layer="wind"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('#weatherMapGradient')).toHaveAttribute('data-layer', 'wind');
  } else {
    await expect(dialog.locator('#weatherMapLayers')).toBeHidden();
    await expect(dialog.locator('#weatherMapFallback')).toBeVisible();
  }
  await expect(dialog.locator('#weatherMapZoomIn svg use')).toHaveAttribute('href', '#lucide-zoom-in');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.locator('html').evaluate(el => el.style.overflow)).toBe('');
  expect(await page.locator('body').evaluate(el => el.style.overflow)).toBe('');
  await expect(openMap).toBeFocused();
});

test('weather map falls back to the offline atlas when map tiles fail', async ({ page }) => {
  await stubWeather(page, null);
  await page.route('https://tiles.openfreemap.org/**', route => route.abort());
  await page.goto('/');
  await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapFallback')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#weatherMapStatus')).toContainText('Detailed tiles unavailable',{timeout:15000});
  await expect(page.locator('#weatherMapCredit')).toContainText('Offline world map');
  await expect(page.locator('#weatherMapLayers')).toBeHidden();
  await expect(page.locator('#weatherMapTimeOutput')).toContainText('Weather layers are unavailable');
  await expect(page.locator('#weatherMapTime')).not.toHaveAttribute('aria-valuetext', /.+/);
  await expect(page.locator('#weatherMapFallback .weather-map-fallback-marker').first()).toBeVisible();
  await page.locator('#weatherMapPlacesSummary').click();
  await expect(page.locator('#weatherMapPlaces .weather-map-place').first()).toBeVisible();
  expect(await page.locator('#weatherMapPlaces .weather-map-place').first().getAttribute('aria-label')).toContain('New York');
  await page.locator('#weatherMapPlaces .weather-map-place').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherMap')).toBeHidden();
});

test('map right-click can view and save a dropped pin', async ({ page }) => {
  await stubWeather(page, null);
  await page.route('https://tiles.openfreemap.org/**', route => route.abort());
  await page.goto('/');
  await page.locator('#weatherMapOpen').click();
  const map = page.locator('#weatherMap');
  await expect(page.locator('#weatherMapFallback')).toBeVisible({ timeout: 15000 });
  const surface = page.locator('#weatherMapFallback');
  const box = await surface.boundingBox();
  expect(box).toBeTruthy();
  const point = { x: box.width * 0.53, y: box.height * 0.45 };

  await surface.click({ button: 'right', position: point });
  const menu = page.locator('#weatherMapContextMenu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-map-action="view"]')).toHaveText('View Bayview');
  await expect(menu.locator('[data-map-action="add"]')).toHaveText('Add Bayview to My Sky');
  await menu.locator('[data-map-action="add"]').click();
  await expect(page.locator('#weatherMapStatus')).toContainText('Added to My Sky');
  await page.locator('#weatherMapPlacesSummary').click();
  await expect(page.locator('#weatherMapPlaces .weather-map-place').filter({ hasText: 'Bayview' })).toBeVisible();
  await page.locator('#weatherMapPlacesSummary').click();

  await surface.click({ button: 'right', position: point });
  await expect(menu.locator('[data-map-action="view"]')).toHaveText('View Bayview');
  await menu.locator('[data-map-action="view"]').click();
  await expect(page.locator('#weatherMap')).toBeHidden();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetailTitle')).toHaveText('Bayview');
});

test('viewing a map city keeps its point temporary until explicitly added', async ({ page }) => {
  await stubWeather(page, null);
  await page.route('https://tiles.openfreemap.org/**', route => route.abort());
  await page.goto('/');
  await page.locator('#weatherMapOpen').click();
  const surface = page.locator('#weatherMapFallback');
  await expect(surface).toBeVisible({ timeout: 15000 });
  const box = await surface.boundingBox();
  const point = { x: box.width * 0.53, y: box.height * 0.45 };
  const menu = page.locator('#weatherMapContextMenu');
  await surface.click({ button: 'right', position: point });
  await expect(menu.locator('[data-map-action="view"]')).toHaveText('View Bayview');
  await menu.locator('[data-map-action="view"]').click();
  await expect(page.locator('#weatherDetailTitle')).toHaveText('Bayview');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherMap')).toBeVisible();
  const previewPoint = page.locator('#weatherMapPlaces .weather-map-place').filter({ hasText: 'Bayview' });
  const marker = page.locator('#weatherMapFallback .weather-map-fallback-marker[aria-label^="Bayview"]');
  await expect(previewPoint).toHaveCount(0);
  await expect(marker).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('duskline-weather-favorites') || '[]').some(city => city.name === 'Bayview'))).toBe(false);
  await closeMap(page);
  await page.reload();
  await page.locator('#weatherMapOpen').click();
  await expect(surface).toBeVisible({ timeout: 15000 });
  await expect(previewPoint).toHaveCount(0);
  await expect(marker).toHaveCount(0);
  const nextBox = await surface.boundingBox();
  await surface.click({ button: 'right', position: { x: nextBox.width * 0.53, y: nextBox.height * 0.45 } });
  await expect(menu.locator('[data-map-action="add"]')).toHaveText('Add Bayview to My Sky');
  await menu.locator('[data-map-action="add"]').click();
  await expect(previewPoint).toHaveCount(1);
  await expect(marker).toHaveCount(1);
});

test('map supports long-press actions and responsive footer layouts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubWeather(page, null);
  await page.route('https://tiles.openfreemap.org/**', route => route.abort());
  await page.goto('/');
  await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapFallback')).toBeVisible({ timeout: 15000 });
  const surface = page.locator('#weatherMapFallback');
  const box = await surface.boundingBox();
  expect(box).toBeTruthy();
  await surface.dispatchEvent('pointerdown', {
    pointerId: 17, pointerType: 'touch',
    clientX: box.x + box.width * 0.53, clientY: box.y + box.height * 0.45,
    bubbles: true, cancelable: true
  });
  await page.waitForTimeout(560);
  await expect(page.locator('#weatherMapContextMenu')).toBeVisible();
  await surface.dispatchEvent('pointerup', { pointerId: 17, pointerType: 'touch', bubbles: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('#weatherMapContextMenu')).toBeHidden();

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 }
  ]) {
    await page.setViewportSize(size);
    const layout = await page.evaluate(() => {
      const panel = document.querySelector('.weather-map-panel');
      const footer = document.querySelector('.weather-map-footer');
      const legend = document.querySelector('.weather-map-legend');
      const ticks = document.querySelector('#weatherMapLegendValues');
      const stage = document.querySelector('.weather-map-stage');
      return {
        panelOverflow: panel.scrollWidth - panel.clientWidth,
        footerOverflow: footer.scrollWidth - footer.clientWidth,
        legendOverflow: legend.scrollWidth - legend.clientWidth,
        tickOverflow: ticks.scrollWidth - ticks.clientWidth,
        stageHeight: stage.getBoundingClientRect().height
      };
    });
    expect(layout.panelOverflow, 'panel overflow at ' + size.width + 'px').toBeLessThanOrEqual(1);
    expect(layout.footerOverflow, 'footer overflow at ' + size.width + 'px').toBeLessThanOrEqual(1);
    expect(layout.legendOverflow, 'legend overflow at ' + size.width + 'px').toBeLessThanOrEqual(1);
    expect(layout.tickOverflow, 'legend tick overflow at ' + size.width + 'px').toBeLessThanOrEqual(1);
    expect(layout.stageHeight).toBeGreaterThanOrEqual(120);
  }
  await closeMap(page);
  await expect(page.locator('#weatherMap')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('daily forecast rows open the selected date with a day range, matching icon, and real hourly conditions', async ({ page }) => {
  await stubWeather(page, null);
  const tomorrow = new Date();
  const forecastDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(tomorrow.getTime() + 86400000));
  await page.route(/api\.open-meteo\.com\/v1\/forecast(?:\?|$)/, async route => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('hourly')) return route.fallback();
    const forecast = body(false, Date.now(), 1);
    const target = forecast.hourly.time.findIndex(time => {
      const localDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date(time));
      return localDate === forecastDate;
    });
    if (target >= 0) forecast.hourly.weather_code[target] = 65;
    return route.fulfill({ json: forecast });
  });
  await page.goto('/?city=nyc');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);

  const monday = page.locator('#weatherModules .weather-daily-row').nth(1);
  await monday.press('Enter');
  const sheet = page.locator('#weatherSheet');
  await expect(sheet).toHaveClass(/open/);
  await expect(page.locator('#weatherSheetTitle')).toHaveText(new Intl.DateTimeFormat('en-US', {weekday:'long',year:'numeric',month:'long',day:'numeric',timeZone:'America/New_York'}).format(new Date(forecastDate+'T12:00:00Z')));
  await expect(page.locator('#weatherSheet .wx-sheet-title-host .wx-sheet-icon use')).toHaveAttribute('href', '#lucide-cloud-sun');
  await expect(page.locator('#weatherSheetBody .wx-day-facts')).toContainText('High');
  await expect(page.locator('#weatherSheetBody .wx-day-facts')).toContainText('Low');
  await expect(page.locator('#weatherSheetBody [data-temp-mode="actual"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#weatherSheetBody [data-hourly-date]')).toHaveCount(10);
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap')).toHaveCount(2);
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first()).toHaveAttribute('data-kind', 'temperature_2m');
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first().locator('[data-readout]'))
    .toHaveAttribute('data-initial-mode', 'range');
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first().locator('[data-sub]')).toHaveText('Daily range');
  await page.locator('#weatherSheetBody [data-temp-mode="feels"]').click();
  await expect(page.locator('#weatherSheetBody [data-temp-mode="feels"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first()).toHaveAttribute('data-kind', 'apparent_temperature');
  const feelsRange = await page.locator('#weatherSheetBody .weather-chart-wrap').first().locator('[data-readout]').textContent();
  expect(feelsRange).toMatch(/°\s*–\s*.*°/);
  await page.locator('#weatherSheetBody .weather-chart-wrap').first().focus();
  await page.locator('#weatherSheetBody .weather-chart-wrap').first().press('Home');
  await expect(page.locator('#wxDayCondition')).toContainText('Heavy rain');

  await page.locator('#weatherSheetClose').click();
  await expect(sheet).toBeHidden();
  await expect(monday).toBeFocused();
});

test('temperature mode repaint preserves a newer chart focus choice',async({page})=>{
  await stubWeather(page);await page.goto('/?city=tokyo');
  await page.locator('#weatherModules .weather-daily-row').nth(1).click();
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first()).toBeVisible();
  await page.locator('[data-temp-mode="feels"]').click();
  await expect(page.locator('[data-temp-mode="feels"]')).toBeFocused();
  await page.evaluate(()=>{
    document.querySelector('[data-temp-mode="actual"]').click();
    document.querySelector('#weatherSheetBody .weather-chart-wrap').focus();
  });
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.locator('#weatherSheetBody .weather-chart-wrap').first()).toHaveAttribute('aria-valuenow','0');
});

test('NWS alert details open and collapse on repeated activation', async ({ page }) => {
  const expires = new Date(Date.now() + 4 * 3600000).toISOString();
  await stubWeather(page, null);
  await page.route(/api\.weather\.gov/, async route => {
    if (!route.request().url().includes('/alerts/')) return route.fallback();
    return route.fulfill({ json: { features: [{
      id: 'https://api.weather.gov/alerts/urn:uuid:duskline-test-flood',
      properties: {
        id: 'urn:uuid:duskline-test-flood', event: 'Coastal Flood Warning', severity: 'Severe',
        urgency: 'Expected', certainty: 'Likely', headline: 'Coastal Flood Warning for New York',
        effective: new Date().toISOString(), expires,
        description: 'Minor coastal flooding is expected near vulnerable shorelines.',
        instruction: 'Avoid flooded roads and follow local emergency guidance.', areaDesc: 'New York County'
      }
    }] } });
  });
  await page.goto('/?city=nyc');
  const card = page.locator('#weatherModules .weather-alert').first();
  const summary = card.locator('.weather-alert-summary');
  await expect(summary).toBeVisible({ timeout: 15000 });
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  await summary.click();
  await expect(summary).toHaveAttribute('aria-expanded', 'true');
  await expect(card).toHaveClass(/is-open/);
  await expect(card.locator('.weather-alert-instruction')).toContainText('Avoid flooded roads');
  await expect(card).not.toHaveClass(/is-animating/, { timeout: 2000 });
  await summary.click();
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  await expect(card).not.toHaveClass(/is-open/);
});


test('lists stay quiet and city-detail save removal can be undone', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row-save, .weather-row-manage')).toHaveCount(0);
  await page.locator('#weatherList .weather-row').first().click();
  const save = page.locator('#weatherDetailFav');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed','true');
  await save.click();
  await expect(page.locator('#weatherToast button')).toHaveText('Undo');
  await page.locator('#weatherToast button').click();
  await expect(save).toHaveAttribute('aria-pressed','true');
});

test('browser Back closes a forecast sheet then city, and reload restores city @core', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  await page.locator('#weatherList .weather-row').filter({hasText:'Tokyo'}).first().click();
  await expect(page).toHaveURL(/lat=/);
  await page.reload();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await page.goBack();
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.goBack();
  await expect(page.locator('#weatherDetail')).toBeHidden();
});

test('hourly date switcher preserves temperature mode and changes the chart date', async ({page}, testInfo) => {
  await stubWeather(page,null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  await page.locator('#weatherSheetBody [data-temp-mode="feels"]').click();
  const dates = page.locator('[data-hourly-date]');
  await expect(dates).toHaveCount(10);
  const date = await dates.nth(1).getAttribute('data-hourly-date');
  await dates.nth(1).click();
  await expect(page.locator(`[data-hourly-date="${date}"]`)).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#weatherSheetBody [data-temp-mode="feels"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#weatherSheetBody .wx-sheet-intelligence')).toContainText('Daily range');
  await expect(page.locator('#weatherSheetBody .wx-sheet-intelligence')).not.toContainText('Today');
  const points = JSON.parse(await page.locator('#weatherSheetBody .weather-chart-wrap').first().getAttribute('data-pts'));
  expect(points.length).toBeGreaterThan(1);
  await page.locator('#weatherSheetPanel').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished.catch(() => {}))));
  await page.screenshot({path:testInfo.outputPath('date-picker.png')});
});

test('Horizon filters places without adding comparison controls or replacing the selected view', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  const filters = page.locator('#weatherFilters');
  if (await filters.isVisible()) await filters.click();
  await page.locator('#weatherRegion').selectOption('Europe');
  await expect(page.locator('#weatherList')).toContainText('London');
  await expect(page.locator('#weatherList')).not.toContainText('Tokyo');
  await expect(page.locator('.weather-row-manage, #weatherCompare')).toHaveCount(0);
  await page.locator('#weatherSort').selectOption('temperature');
  await expect(page.locator('#weatherRefresh')).not.toHaveAttribute('aria-busy','true');
  const temperatures = await page.locator('#weatherList .weather-row-temp').allTextContents();
  const values = temperatures.map(value => parseFloat(value));
  expect(values.every(Number.isFinite)).toBe(true);
  expect(values).toEqual(values.slice().sort((a,b) => b-a));
  await expect(page.locator('#weatherModeSwitch [data-weather-mode="horizon"]')).toHaveAttribute('aria-pressed','true');
});

test('Horizon greeting is settled after returning from a direct forecast link', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const visibleCopy = page.locator('#weatherGreetingText');
  await expect(visibleCopy).toHaveCSS('animation-name', 'none');
  await page.locator('#weatherDetailBack').click();
  const heading = page.locator('#weatherGreeting');
  await expect(heading).toBeVisible();
  await expect(heading).toHaveAccessibleName(await visibleCopy.textContent());
  await expect(visibleCopy).toHaveCSS('animation-name', 'none');
});

test('international shared links check alerts with a visible loader and can retry a failed check', async ({page}) => {
  await stubWeather(page,null);
  let calls = 0;
  let country = '';
  let releaseFirst, releaseRetry;
  const firstReady = new Promise(resolve => { releaseFirst = resolve; });
  const retryReady = new Promise(resolve => { releaseRetry = resolve; });
  await page.route(/\/api\/international-alerts/, async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('cc') !== 'FR') return route.fulfill({json:{availability:'available',alerts:[],truncated:false}});
    country = url.searchParams.get('country');
    const attempt = ++calls;
    await (attempt === 1 ? firstReady : retryReady);
    if (attempt === 1) return route.fulfill({status:502,json:{error:'upstream_unavailable'}});
    return route.fulfill({json:{availability:'available',provider:'IFRC Alert Hub',country:'France',alerts:[{
      id:'fr-test',event:'Flood warning',severity:'Moderate',ends:new Date(Date.now()+3600000).toISOString(),
      providerName:'IFRC Alert Hub',sourceUrl:'https://vigilance.meteofrance.fr/',
      areas:[{areaDesc:'Paris',polygons:[{valuePolygon:{type:'Polygon',coordinates:[[[2,48],[3,48],[3,49],[2,49],[2,48]]]}}]}]
    }],truncated:false}});
  });
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&cc=FR');
  await expect(page.locator('.weather-alert-status .loader')).toBeVisible();
  releaseFirst();
  await expect(page.locator('[data-alert-retry]')).toBeVisible();
  expect(country).toBe('France');
  await page.locator('[data-alert-retry]').click();
  await expect(page.locator('.weather-alert-status .loader')).toBeVisible();
  releaseRetry();
  await expect(page.locator('.weather-alert-title')).toContainText('Flood warning');
  const panel = page.locator('.weather-alert-collapse');
  await expect(panel).toHaveAttribute('aria-hidden','true');
  await page.locator('.weather-alert-summary').click();
  await expect(panel).toHaveAttribute('aria-hidden','false');
});

test('mode switch selects the new view first and visibly presents progress', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('[data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('body > #weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toHaveAttribute('role','progressbar');
  await expect(page.locator('#weatherModeLoading')).toHaveCSS('height','2px');
  await expect(page.locator('.weather-status-row #weatherModeLoading')).toHaveCount(0);
  await expect(page.locator('#weatherMajorsBlock')).toBeHidden();
  await expect(page.locator('#weatherMySkyEmpty')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
});

test('expanded Horizon collapses to preview with only its show-all action', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  await page.locator('#weatherMore').click();
  await expect(page.locator('#weatherCollapse')).toBeVisible();
  await page.locator('#weatherCollapse').click();
  await expect(page.locator('#weatherCollapse')).toBeHidden();
  await expect(page.locator('#weatherMore')).toBeVisible();
  await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
});

test('desktop cards match row heights and light hover keeps a readable surface', async ({page,browserName}) => {
  await prepareAppearance(page,'light',browserName);
  await stubWeather(page,null,{isDay:true});
  await page.setViewportSize({width:1440,height:1000});
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetail')).toHaveClass(/wx-mods-light/);
  const aqi = page.locator('#weatherModules [data-sheet="aqi"]');
  const feels = page.locator('#weatherModules [data-sheet="feels"]');
  await expect(aqi).toBeVisible();
  await expect(feels).toBeVisible();
  await aqi.hover();
  const [a,b] = await Promise.all([aqi.boundingBox(),feels.boundingBox()]);
  expect(Math.abs(a.height-b.height)).toBeLessThanOrEqual(1);
  await aqi.hover();
  await expect(aqi).toHaveCSS('background-color','rgb(198, 212, 227)');
});

test('My Sky keeps a compact primary dashboard and one quiet list with rearrangement in preferences', async ({page}, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Boston',lat:42.36,lon:-71.06,tz:'America/New_York',country:'United States',country_code:'US'}));
    localStorage.setItem('duskline-weather-favorites',JSON.stringify([
      {name:'London',lat:51.5074,lon:-.1278,tz:'Europe/London',country:'United Kingdom',country_code:'GB'},
      {name:'Tokyo',lat:35.6762,lon:139.6503,tz:'Asia/Tokyo',country:'Japan',country_code:'JP'}
    ]));
  });
  await stubWeather(page,null);
  await page.goto('/');
  await expect(page.locator('#weatherHome .weather-home-temperature')).toBeVisible();
  await expect(page.locator('#weatherHome .weather-hourly-item').first()).toBeVisible();
  await expect(page.locator('#weatherHome .weather-daily-row')).toHaveCount(5);
  await expect(page.locator('#weatherMyLocationList .weather-row')).toHaveCount(2);
  await expect(page.locator('#weatherMyLocationBlock .weather-section-label, .weather-row-manage, .weather-row-save')).toHaveCount(0);
  await page.locator('#weatherUnitsBtn').click();
  await expect(page.locator('.weather-place-order-row')).toHaveCount(2);
  await page.locator('.weather-settings-places summary').click();
  await page.locator('.weather-place-order-row').first().locator('button').last().click();
  await page.locator('#weatherSheetClose').click();
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await expect(page.locator('#weatherMyLocationList .weather-row').first()).toContainText('Tokyo');
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:testInfo.outputPath('my-sky-desktop.png'),fullPage:true});
  for (const width of [320,390,768]) {
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator('#weatherHome [data-home-open]')).toBeVisible();
    await expect(page.locator('#weatherHome .weather-hourly-item')).toHaveCount(8);
    if (width < 420) {
      const hours = page.locator('#weatherHome .weather-hourly');
      await hours.focus(); await hours.press('ArrowRight');
      await expect.poll(() => hours.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath('my-sky-phone.png'),fullPage:true});
});


test('rapid sheet and city dismissal returns to the list without reopening detail', async ({page}) => {
  await stubWeather(page,null);
  await page.goto('/');
  await page.locator('#weatherList .weather-row').first().click();
  await page.locator('#weatherModules [data-sheet="conditions"]').click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await page.locator('[data-hourly-date]').nth(1).click();
  await page.locator('[data-temp-mode="feels"]').click();
  await page.evaluate(() => {
    document.querySelector('#weatherSheetClose').click();
    document.querySelector('#weatherDetailBack').click();
  });
  await expect(page).not.toHaveURL(/lat=/);
  await expect(page.locator('#weatherDetail')).toBeHidden();
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible();
  await expect(page.locator('#weatherList .weather-row').first()).toBeFocused();
});

test('a forecast response between pointer-down and pointer-up does not drop the city click',async ({page})=>{
  await stubWeather(page,null);
  let release;
  const held = new Promise(resolve=>{release=resolve;});
  await page.route(/api\.open-meteo\.com\/v1\/forecast/,async route=>{await held;await route.fallback();});
  await page.goto('/');
  const row=page.locator('#weatherList .weather-row').filter({hasText:'London'}).first();
  await expect(row).toBeVisible();
  await row.hover();
  await row.evaluate(el=>{window.__pressedCityForTest=el;});
  const box=await row.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();release();
  await expect(page.locator('#weatherList .weather-row').filter({hasText:'Tokyo'}).first().locator('.weather-row-temp')).toHaveText(/^-?\d+°$/);
  expect(await row.evaluate(el=>el === window.__pressedCityForTest)).toBe(true);
  await page.mouse.up();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetailTitle')).toHaveText('London');
});


test('primary forecast failure stops loading and can be retried', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Boston',lat:42.36,lon:-71.06,country:'United States',country_code:'US'}));
  });
  await stubWeather(page,null);
  let failed = true;
  await page.route(/api\.weather\.gov|api\.open-meteo\.com/, route => failed ? route.fulfill({status:503,json:{error:true}}) : route.fallback());
  await page.goto('/');
  await expect(page.locator('#weatherHome [data-home-retry]')).toBeVisible();
  await expect(page.locator('#weatherHome .loader')).toHaveCount(0);
  const home = page.locator('#weatherHome');
  const top = (await home.boundingBox()).y;
  await expect(home.locator('#weatherGreetingPlace')).toBeVisible();
  // Finish the initial failing provider cycle before restoring its responses;
  // otherwise an in-flight fallback can recover before Retry is clicked.
  await expect(page.locator('#weatherRefresh')).not.toHaveClass(/is-busy/);
  failed = false;
  await page.locator('[data-home-retry]').click();
  await expect(page.locator('#weatherHome .weather-home-temperature')).toBeVisible();
  await expect(page.locator('#weatherHome .weather-home-temperature')).not.toHaveText('—');
  expect((await home.boundingBox()).y).toBeCloseTo(top, 0);
});


test('a current-provider outage uses NWS hourly temperature instead of its daily high', async ({page}) => {
  await stubWeather(page,null);
  await page.route(/api\.open-meteo\.com/, route => route.fulfill({status:503,json:{error:true}}));
  await page.route(/api\.weather\.gov/, route => {
    const url = route.request().url();
    if (url.includes('alerts')) return route.fulfill({json:{features:[]}});
    if (url.includes('/points/')) return route.fulfill({json:{properties:{timeZone:'America/New_York',forecast:'https://api.weather.gov/gridpoints/TEST/1,1/forecast',forecastHourly:'https://api.weather.gov/gridpoints/TEST/1,1/forecast/hourly'}}});
    const period = {number:1,startTime:new Date().toISOString(),endTime:new Date(Date.now()+3600000).toISOString(),isDaytime:true,temperatureUnit:'F',temperature:url.endsWith('/hourly') ? 68 : 86,shortForecast:'Partly Sunny',windSpeed:'5 mph',windDirection:'SW'};
    return route.fulfill({json:{properties:{periods:[period]}}});
  });
  await page.goto('/');
  const temperature = page.locator('#weatherList .weather-row').filter({hasText:'New York'}).first().locator('.weather-row-temp');
  await expect(temperature).toHaveText(/^(20|68)°$/);
});

test('search deduplicates equivalent places and cancels superseded requests', async ({page}) => {
  await stubWeather(page,null);
  let aborted = false;
  await page.route(/geocoding-api\.open-meteo\.com/, async route => {
    const name = new URL(route.request().url()).searchParams.get('name');
    if (name === 'slow') {
      page.on('requestfailed', request => {if (request.url().includes('name=slow')) aborted = true;});
      await new Promise(resolve => setTimeout(resolve,800));
      return route.fulfill({json:{results:[]}}).catch(() => {});
    }
    const place = {name:'Paris',latitude:48.8566,longitude:2.3522,country:'France',country_code:'FR',timezone:'Europe/Paris'};
    await route.fulfill({json:{results:[place,{...place,admin1:'Île-de-France'}]}});
  });
  await page.goto('/');
  const search = page.locator('#weatherSearch');
  const slowRequest = page.waitForRequest(/name=slow/);
  await search.fill('slow');
  await expect(page.locator('#weatherSuggest .s-loading')).toBeVisible();
  await slowRequest;
  await search.fill('Paris');
  await expect(page.locator('#weatherSuggest [data-place-choice]')).toHaveCount(1);
  await expect(page.locator('#weatherSuggest')).toContainText('Île-de-France');
  await expect.poll(() => aborted).toBe(true);
});

test('failed primary city selection keeps the previous city and offers a retry', async ({page}) => {
  const previous = {name:'Boston',lat:42.36,lon:-71.06,tz:'America/New_York',country:'United States',country_code:'US'};
  await page.addInitScript(city => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify(city));
    localStorage.setItem('duskline-weather-greeting-source','city:42.360,-71.060');
  },previous);
  await stubWeather(page,null);
  await page.route(/geocoding-api\.open-meteo\.com/, route => route.fulfill({json:{results:[{name:'Paris',latitude:48.8566,longitude:2.3522,country:'France',country_code:'FR',timezone:'Europe/Paris'}]}}));
  await page.goto('/');
  await expect(page.locator('#weatherHome .weather-home-temperature')).toBeVisible();
  await page.locator('#weatherGreetingPlace').click();
  await page.locator('.weather-greeting-source-search').click();
  await page.route(/^https:\/\/(api\.weather\.gov|api\.open-meteo\.com)\//, route => route.abort());
  await expect(page.locator('#weatherSearch')).toBeFocused();
  await page.locator('#weatherSearch').fill('Paris');
  await page.locator('#weatherSuggest [data-place-choice]').click();
  await expect(page.locator('#weatherError')).toBeVisible();
  await expect(page.locator('#weatherError button')).toHaveText('Retry');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('duskline-weather-greeting-city')));
  expect(saved.name).toBe('Boston');
  expect(await page.evaluate(() => localStorage.getItem('duskline-weather-greeting-source'))).toBe('city:42.360,-71.060');
});

test('primary preview stays within the viewport across sizes and opens its selected forecast date', async ({page},testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'A very long coastal city name',lat:21.3,lon:-157.8,tz:'Pacific/Honolulu',country:'United States',country_code:'US'}));
  });
  await stubWeather(page,null);
  await page.goto('/');
  await expect(page.locator('#weatherHome .weather-daily-row')).toHaveCount(5);
  for (const width of [320,390,480,640,719,720,768,860,861,960,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const geometry = await page.locator('#weatherHome').evaluate(card => {
      const parts = [...card.querySelectorAll('.weather-home-reading,.weather-home-description,.weather-home-hours,.weather-home-daily')];
      const bounds = card.getBoundingClientRect();
      return {width:bounds.width,inside:parts.every(part=>{const r=part.getBoundingClientRect();return r.left>=bounds.left&&r.right<=bounds.right;})};
    });
    expect(geometry.width).toBeLessThanOrEqual(Math.min(1680,width));
    expect(await page.locator('#weatherHome .weather-hourly').evaluate(strip=>getComputedStyle(strip).display)).toBe(width >= 1024 ? 'grid' : 'flex');
    expect(geometry.inside).toBe(true);
    expect(await page.locator('#weatherHome .weather-hourly').evaluate(strip => {
      const bounds = strip.getBoundingClientRect();
      return [...strip.querySelectorAll('.p')].every(label=>label.getBoundingClientRect().bottom <= bounds.bottom);
    })).toBe(true);
    if ([390,768,1440].includes(width)) await page.screenshot({path:testInfo.outputPath('primary-'+width+'.png'),fullPage:true});
  }
  const day = page.locator('#weatherHome [data-day-date]').nth(2);
  const date = await day.getAttribute('data-day-date');
  await day.click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(page.locator('#weatherSheet [data-hourly-date][aria-pressed="true"]')).toHaveAttribute('data-hourly-date',date);
});

test('top route indicator handles rapid switches and reduced motion without shifting content', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await stubWeather(page,null);
  await page.goto('/');
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toHaveCSS('position','fixed');
  await expect(page.locator('#weatherMySkyEmpty')).toBeVisible();
  const top = await page.locator('.weather-toolbar').evaluate(el=>el.getBoundingClientRect().top);
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
  expect(await page.locator('.weather-toolbar').evaluate(el=>el.getBoundingClientRect().top)).toBe(top);
  expect(await page.locator('#weatherModeLoading').evaluate(el=>getComputedStyle(el,'::after').animationName)).toBe('none');
  await page.locator('[data-weather-mode="horizon"]').click();
  await expect(page.locator('[data-weather-mode="horizon"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
  await expect(page.locator('#weatherModeSwitch')).not.toHaveAttribute('aria-busy','true');
});

test('selecting a saved primary immediately updates the card and landscape uses three cities per row', async ({page},testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Boston',lat:42.36,lon:-71.06,tz:'America/New_York',country:'United States',country_code:'US'}));
    localStorage.setItem('duskline-weather-favorites',JSON.stringify([
      {name:'London',lat:51.5074,lon:-.1278,tz:'Europe/London',country:'United Kingdom',country_code:'GB'},
      {name:'Tokyo',lat:35.6762,lon:139.6503,tz:'Asia/Tokyo',country:'Japan',country_code:'JP'},
      {name:'Paris',lat:48.8566,lon:2.3522,tz:'Europe/Paris',country:'France',country_code:'FR'},
      {name:'Sydney',lat:-33.8688,lon:151.2093,tz:'Australia/Sydney',country:'Australia',country_code:'AU'}
    ]));
  });
  await stubWeather(page,null);
  await page.route(/api\.open-meteo\.com\/v1\/forecast/,async route=>{
    const u=new URL(route.request().url());
    const many=String(u.searchParams.get('latitude')).split(',').map(lat=>{
      const result=body(!u.searchParams.has('hourly'),Date.now(),1);
      result.current.weather_code=Math.abs(Number(lat)-51.5074)<.01?3:0;
      result.current.is_day=1;
      return result;
    });
    await route.fulfill({json:many.length>1?many:many[0]});
  });
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/');
  await expect(page.locator('#weatherHome h3')).toHaveText('Boston');
  await expect(page.locator('#weatherMyLocationList .weather-row')).toHaveCount(4);
  const before=await page.locator('#weatherHome').getAttribute('data-weather-palette');
  await page.locator('#weatherGreetingPlace').click();
  await page.getByRole('radio',{name:/London/}).click();
  await expect(page.locator('#weatherHome h3')).toHaveText('London');
  await expect(page.locator('#weatherHome')).toHaveAttribute('data-weather-palette','overcast-day');
  expect(before).not.toBe('overcast-day');
  const rows=await page.locator('#weatherMyLocationList .weather-row').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
  expect(rows[0].top).toBe(rows[1].top);expect(rows[1].top).toBe(rows[2].top);
  expect(rows[3].top).toBeGreaterThan(rows[0].top);
  expect(await page.locator('#weatherHome').evaluate(node=>node.getBoundingClientRect().width)).toBeGreaterThan(1400);
  await page.screenshot({path:testInfo.outputPath('my-sky-landscape.png'),fullPage:true});
});

for (const motion of ['reduced','off']) test(`daytime forecast keeps a muted surface on daily row hover with motion ${motion}`,async ({page})=>{
  await page.emulateMedia({colorScheme:'light'});
  await page.addInitScript(value=>localStorage.setItem('duskline-motion',value),motion);
  await stubWeather(page,null);
  await page.route(/api\.open-meteo\.com\/v1\/forecast/,route=>{
    const u=new URL(route.request().url());const result=body(!u.searchParams.has('hourly'),Date.now(),1);result.current.is_day=1;
    return route.fulfill({json:result});
  });
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherDetail')).toHaveClass(/wx-mods-light/);
  await expect(page.locator('html')).toHaveAttribute('data-motion-effective',motion);
  const surface='rgba(193, 218, 240, 0.88)';
  const aqi=page.locator('[data-sheet="aqi"]');
  const daily=page.locator('.weather-mod-daily');
  await expect(aqi).toHaveCSS('background-color',surface);
  await expect(daily).toHaveCSS('background-color',surface);
  await daily.locator('.weather-daily-row').nth(2).hover();
  await expect(daily).toHaveCSS('background-color',surface);
  await expect(daily).toHaveCSS('background-image','none');
  await aqi.hover();
  await expect(aqi).toHaveCSS('background-color','rgb(198, 212, 227)');
});

test('no-alerts refresh checks the provider again and shares loading feedback with search',async ({page})=>{
  await stubWeather(page,null);
  let requests=0;
  await page.route('**/api/international-alerts?**',async route=>{
    requests++;
    await new Promise(resolve=>setTimeout(resolve,500));
    await route.fulfill({json:{availability:'available',alerts:[],truncated:false}});
  });
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country=France&cc=FR&tz=Europe%2FParis');
  await expect(page.locator('.weather-alert-status')).toHaveCount(0);
  const before=requests;
  await page.locator('#weatherDetailRefresh').click();
  await expect(page.locator('.weather-alert-status')).toContainText('Checking public alerts');
  await expect(page.locator('#weatherDetailRefresh')).toHaveAttribute('aria-busy','true');
  await expect(page.locator('#weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toHaveCSS('top','0px');
  await expect(page.locator('.weather-alert-status')).toHaveCount(0);
  expect(requests).toBeGreaterThan(before);
  await page.locator('#weatherDetailBack').click();
  await page.route(/geocoding-api\.open-meteo\.com/,async route=>{
    await new Promise(resolve=>setTimeout(resolve,700));await route.fulfill({json:{results:[]}});
  });
  await page.locator('#weatherSearch').fill('Nowhere');
  await expect(page.locator('#weatherSearch')).toHaveAttribute('aria-busy','true');
  await expect(page.locator('#weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
});

test('fresh Horizon finishes foreground progress while alerts prefetch, and opening the city promotes its check',async ({page})=>{
  await stubWeather(page,null);
  let release;
  const held = new Promise(resolve=>{release=resolve;});
  let waiting = false;
  await page.route('**/api/international-alerts?**',async route=>{
    const url = new URL(route.request().url());
    if (url.searchParams.get('cc') === 'GB') { waiting=true;await held; }
    await route.fulfill({json:{availability:'available',provider:'IFRC Alert Hub',alerts:[],truncated:false,fetchedAt:Date.now()}}).catch(()=>{});
  });
  await page.goto('/');
  const london=page.locator('#weatherList .weather-row').filter({hasText:'London'}).first();
  await expect(london.locator('.weather-row-hl')).toContainText('H:');
  await expect.poll(()=>waiting).toBe(true);
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
  await london.click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherModeLoading')).toBeVisible();
  await expect(page.locator('#weatherDetail .weather-alert-status')).toContainText('Checking public alerts');
  release();
  await expect(page.locator('#weatherDetail .weather-alert-status')).toHaveCount(0);
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
});

test('detail loading has one inline message and round actions, with an accessible settings gear',async ({page})=>{
  await stubWeather(page,null);
  let releaseForecast;
  const heldForecast = new Promise(resolve=>{releaseForecast=resolve;});
  await page.route(/api\.open-meteo\.com\/v1\/forecast/,async route=>{
    await heldForecast;await route.fallback();
  });
  await page.goto('/');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetail .weather-detail-loading-panel .loader')).toHaveCount(1);
  await expect(page.locator('#weatherDetail .weather-detail-loading .loader')).toHaveCount(0);
  await expect(page.locator('#weatherDetailFav svg')).toHaveCount(1);
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed','false');
  releaseForecast();
  await expect(page.locator('#weatherModules [data-sheet="conditions"]')).toBeVisible();
  for(const id of ['weatherDetailBack','weatherDetailFav','weatherDetailShare','weatherDetailRefresh']) {
    const size=await page.locator('#'+id).evaluate(el=>{const b=el.getBoundingClientRect();return {w:b.width,h:b.height,r:getComputedStyle(el).borderRadius};});
    expect(Math.abs(size.w-size.h)).toBeLessThan(.1);expect(size.w).toBeGreaterThan(40);expect(size.r).toBe('50%');
  }
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherUnitsBtn')).toHaveAttribute('aria-label','Settings');
  await expect(page.locator('#weatherUnitsBtn svg path')).toHaveCount(2);
  await page.locator('#weatherUnitsBtn').click();
  await expect(page.locator('#weatherSheetTitle')).toHaveText('Settings');
  const close=await page.locator('#weatherSheetClose').boundingBox();expect(Math.abs(close.width-close.height)).toBeLessThan(.1);
});

test('temperature-mode changes preserve the sheet scroll position',async ({page},testInfo)=>{
  await stubWeather(page,null);
  await page.setViewportSize({width:390,height:660});
  await page.goto('/?city=tokyo');
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('#weatherModules .weather-daily-row').nth(1).click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await page.locator('[data-temp-mode="feels"]').hover();
  await page.locator('#weatherSheetBody').evaluate(body=>{body.scrollTop=70;});
  const before=await page.locator('#weatherSheetBody').evaluate(body=>body.scrollTop);
  expect(before).toBeGreaterThan(0);
  const button = await page.locator('[data-temp-mode="feels"]').boundingBox();
  expect(button.y+button.height/2).toBeLessThan(660);
  await page.mouse.click(button.x+button.width/2,button.y+button.height/2);
  await expect(page.locator('[data-temp-mode="feels"]')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.locator('#weatherSheetBody').evaluate(body=>body.scrollTop)).toBe(before);
  await page.screenshot({path:testInfo.outputPath('temperature-mode-scroll.png')});
});

[false,true].forEach(withoutWebgl=>test('the loaded map hides empty status and pans with a single touch'+(withoutWebgl?' with offline fallback':''),async ({page})=>{
  if (withoutWebgl) await page.addInitScript(()=>{
    const native=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return /^webgl/.test(type) ? null : native.call(this,type,...args);
    };
  });
  // Keep the actual SDK and handlers; expose the private instance for center assertions.
  await page.route('**/src/js/features/weather/map.js',route=>{
    const source=require('node:fs').readFileSync('src/js/features/weather/map.js','utf8');
    return route.fulfill({contentType:'text/javascript',body:source.replace('map = new library.Map(', 'map = window.__mapForTest = new library.Map(')});
  });
  await stubWeather(page,null);
  await page.route('https://tiles.openfreemap.org/styles/liberty',route=>route.fulfill({json:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#ccddee'}}]}}));
  await page.goto('/');await page.locator('#weatherMapOpen').click();
  const canvas = page.locator('#weatherMapCanvas canvas');
  await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state',/ready|fallback/,{timeout:15000});
  const fallback = page.locator('#weatherMapFallback');
  await expect(canvas.or(fallback).filter({visible:true})).toBeVisible({timeout:15000});
  if (await fallback.isVisible()) {
    // Headless Firefox on Linux may reject WebGL2. Verify its usable map path
    // rather than requiring a GPU context that the runner cannot create.
    await expect(fallback.locator('img')).toHaveAttribute('src','assets/world-land.svg');
    await expect(page.locator('#weatherMapStatus')).toContainText(/offline world map/i);
    await page.locator('#weatherMapZoomIn').click();
    const atlas = fallback.locator('.weather-map-atlas');
    const before = await atlas.evaluate(el=>getComputedStyle(el).transform);
    await fallback.focus();await fallback.press('ArrowLeft');
    await expect.poll(()=>atlas.evaluate(el=>getComputedStyle(el).transform)).not.toBe(before);
    await expect(fallback).toHaveCSS('touch-action','none');
    return;
  }
  await expect(page.locator('#weatherMapStatus')).toBeHidden({timeout:15000});
  const before=await page.evaluate(()=>window.__mapForTest.getCenter().lng);
  await page.locator('#weatherMapCanvas canvas').evaluate(async canvas=>{
    const rect=canvas.getBoundingClientRect();const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    function send(type,offset,end){
      const touch={identifier:1,target:canvas,clientX:x+offset,clientY:y,pageX:x+offset,pageY:y,screenX:x+offset,screenY:y};
      const event=new Event(type,{bubbles:true,cancelable:true});
      Object.defineProperties(event,{touches:{value:end?[]:[touch]},targetTouches:{value:end?[]:[touch]},changedTouches:{value:[touch]}});
      canvas.dispatchEvent(event);
    }
    send('touchstart',0,false);
    for(const offset of [20,40,60,80,100]){send('touchmove',offset,false);await new Promise(resolve=>requestAnimationFrame(resolve));}
    send('touchend',100,true);
  });
  await expect.poll(()=>page.evaluate(()=>window.__mapForTest.getCenter().lng)).not.toBe(before);
  const close=await page.locator('#weatherMapClose').isVisible()?page.locator('#weatherMapClose'):page.locator('#weatherLocate');
  const bounds=await close.boundingBox();expect(Math.abs(bounds.width-bounds.height)).toBeLessThan(.1);
}));

test('search and actions align, all controls keep one row, and the gear matches icon weight',async ({page})=>{
  await stubWeather(page,null);await page.goto('/');
  for(const width of [320,360,390,480,640,768,959,960,1024,1440]) {
    await page.setViewportSize({width,height:900});
    const layout=await page.locator('.weather-toolbar').evaluate(toolbar=>{
      const search=toolbar.querySelector('.weather-search-wrap').getBoundingClientRect();
      const controls=[...toolbar.querySelector('.weather-toolbar-actions').children].filter(el=>!el.hidden).map(el=>el.getBoundingClientRect());
      return {search:search.x,searchRight:search.right,searchCenter:search.y+search.height/2,
        start:controls[0].x,centers:controls.map(b=>b.y+b.height/2),
        right:Math.max(...controls.map(b=>b.right)),page:document.documentElement.scrollWidth};
    });
    if (width >= 960) {
      expect(Math.abs(layout.searchRight + 12 - layout.start)).toBeLessThan(1);
      expect(Math.abs(layout.searchCenter - layout.centers[0])).toBeLessThan(1);
    } else {
      expect(Math.abs(layout.search-layout.start)).toBeLessThan(1);
    }
    expect(Math.max(...layout.centers)-Math.min(...layout.centers)).toBeLessThan(1);
    expect(layout.right).toBeLessThanOrEqual(width);expect(layout.page).toBeLessThanOrEqual(width);
  }
  await expect(page.locator('#weatherUnitsBtn svg path').first()).toHaveAttribute('stroke-width','2');
  await expect(page.locator('#weatherUnitsBtn svg')).toHaveCSS('width','20px');
  await changeLanguage(page,'de');
  await expect(page.locator('#weatherUnitsBtn')).toHaveAttribute('aria-label','Einstellungen');
  await page.setViewportSize({width:320,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

async function instrumentMap(page) {
  await stubWeather(page,null);
  await page.route('**/src/js/features/weather/map.js',route=>{
    const source=require('node:fs').readFileSync('src/js/features/weather/map.js','utf8')
      .replace('map = new library.Map(', 'window.__mapCtorCount=(window.__mapCtorCount||0)+1; map = window.__mapForTest = new library.Map(')
      .replace('return {\n      open: open,','return window.__mapApiForTest = {\n      open: open,')
      .replace('map.getSource(RASTER_ID).updateImage({ image: rasterCanvas,',
        '(window.__rasterUploads||(window.__rasterUploads=[])).push([rasterCanvas,rasterImage]); map.getSource(RASTER_ID).updateImage({ image: rasterCanvas,');
    return route.fulfill({contentType:'text/javascript',body:source});
  });
  await page.route('https://tiles.openfreemap.org/styles/liberty',route=>route.fulfill({json:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#ccddee'}}]}}));
}

test('cached model map selects the matching forecast frame and distinguishes amount from chance', async ({page}) => {
  await instrumentMap(page);
  await page.clock.install({time:new Date('2026-11-19T07:58:00Z')});
  await page.addInitScript(() => localStorage.setItem('duskline-weather-precip', 'mm'));
  const palettes = require('../tools/weather-tiles/palettes.json');
  const frames = Array.from({length:24}, (_, index) => iso(index + 1, Date.parse('2026-11-19T00:00:00Z'))
    .slice(0,13).replace(/[-T]/g,''));
  const modelRequests = [];
  const gridRequests = [];
  let breakTiles = false;
  let releaseReplacement;
  const replacement = new Promise(resolve => { releaseReplacement = resolve; });
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.searchParams.get('cell_selection') === 'nearest') gridRequests.push(url.href);
  });
  await page.route('**/api/map-tiles/v1/manifest.json', route => route.fulfill({
    json:{version:1, run:'2026111900', frames, model:'DWD ICON', maxZoom:3, tileSize:512, palettes, windArrowZoom:4}
  }));
  await page.route('**/api/map-tiles/v1/**/*.pbf', route => {
    modelRequests.push(new URL(route.request().url()).pathname);
    return route.fulfill({contentType:'application/vnd.mapbox-vector-tile',
      body:Buffer.from('GicKBHdpbmQSDRICAAAYASIFCYAggCAaB2JlYXJpbmciAiBaKIAgeAI=','base64')});
  });
  await page.route('**/api/map-tiles/v1/**/*.webp', async route => {
    const path = new URL(route.request().url()).pathname;
    modelRequests.push(path);
    if (path.includes('/2026111910/precipitation/')) await replacement;
    if (breakTiles) return route.fulfill({status:503});
    return route.fulfill({contentType:'image/webp',
      body:Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQso40uf+BiOh/AAA=','base64')});
  });
  await page.goto('/'); await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state',/ready|fallback/,{timeout:15000});
  test.skip(await page.locator('#weatherMapFallback').isVisible(), 'The browser did not initialize WebGL.');
  const time = page.locator('#weatherMapTime');
  const status = page.locator('#weatherMapStatus');
  const precip = page.locator('[data-weather-layer="precipitation"]');
  await expect(precip).toHaveText('Precipitation');
  await expect.poll(() => modelRequests.some(url => url.includes('/2026111907/temperature/'))).toBe(true);
  await expect(status).toBeHidden();
  expect(gridRequests).toHaveLength(0);
  await precip.click();
  await expect(page.locator('#weatherMapLegendTitle')).toHaveText('Precipitation · mm/h');
  await expect(time).toBeEnabled();
  await expect(status).toBeHidden();
  const timeOutput = page.locator('#weatherMapTimeOutput');
  await expect(timeOutput).toContainText(/^Now · .*0?7:00.*UTC/);

  await time.evaluate(input => {
    for (const value of ['1','2','3']) {
      input.value = value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
  });
  await expect.poll(() => modelRequests.some(url => url.includes('/2026111910/precipitation/'))).toBe(true);
  await expect(timeOutput).toContainText(/^Showing .*0?7:00.*UTC/);
  await expect(time).toHaveAttribute('aria-valuetext', /10:00.*UTC/);
  await expect(status).toContainText(/Loading nearby forecast… · Selected .*10:00.*UTC/);
  expect(modelRequests.some(url => url.includes('/2026111909/precipitation/'))).toBe(false);
  expect(modelRequests.some(url => url.includes('/2026111911/precipitation/'))).toBe(false);
  const visiblePrecipitationFrame = () => page.evaluate(() => {
    const style = window.__mapForTest.getStyle();
    return style.layers.filter(layer => layer.paint?.['raster-opacity'] === 0.9)
      .map(layer => style.sources[layer.source].tiles[0].split('/').at(-5));
  });
  expect(await visiblePrecipitationFrame()).toEqual(['2026111907']);
  releaseReplacement();
  await expect(status).toBeHidden();
  await expect(timeOutput).toContainText(/10:00.*UTC/);
  await expect(timeOutput).not.toContainText('Showing');
  expect(await visiblePrecipitationFrame()).toEqual(['2026111910']);
  await expect.poll(() => modelRequests.filter(url => url.includes('/2026111911/precipitation/')).length).toBeGreaterThan(0);
  expect(modelRequests.filter(url => url.includes('/2026111911/precipitation/')).length).toBeLessThanOrEqual(4);
  expect(gridRequests).toHaveLength(0);

  await page.locator('[data-weather-layer="wind"]').click();
  await expect.poll(() => modelRequests.some(url => url.includes('/2026111910/wind/'))).toBe(true);
  await expect.poll(() => modelRequests.some(url => url.includes('/2026111910/wind-direction/'))).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const map = window.__mapForTest;
    const layer = map.getStyle().layers.find(item => item['source-layer'] === 'wind');
    return layer ? map.querySourceFeatures(layer.source, {sourceLayer:'wind'}).some(feature => feature.properties.bearing === 90) : false;
  })).toBe(true);
  await expect(status).toBeHidden();
  expect(gridRequests).toHaveLength(0);
  await precip.click();
  await expect(status).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__mapForTest.getStyle().layers.some(item => item['source-layer'] === 'wind'))).toBe(false);

  await page.clock.fastForward(2 * 60 * 1000);
  await expect(time).toHaveValue('2');
  await expect(timeOutput).toContainText(/10:00.*UTC/);
  expect(await visiblePrecipitationFrame()).toEqual(['2026111910']);

  breakTiles = true;
  await time.fill('5');
  await expect(page.locator('#weatherMapLegendTitle')).toHaveText('Chance of precipitation');
  await expect(precip).toHaveText('Chance of precipitation');
  await expect(status).toBeHidden();
  expect(gridRequests).toHaveLength(1);
  await closeMap(page);
  await expect(page.locator('#weatherMapOpen')).toBeFocused();
});

test('map batches place changes, keeps focused buttons, and reuses raster buffers without duplicate redraws',async ({page})=>{
  await instrumentMap(page);
  await page.goto('/');
  await expect(page.locator('#weatherRefresh')).not.toHaveClass(/is-busy/);
  await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapCanvas canvas').or(page.locator('#weatherMapFallback')).filter({visible:true}).first()).toBeVisible({timeout:15000});
  const fallback=await page.locator('#weatherMapFallback').isVisible();
  if (!fallback) await expect.poll(()=>page.evaluate(()=>window.__rasterUploads?.length || 0)).toBeGreaterThan(0);
  await page.evaluate(()=>{
    window.__probePlaces=[
      {city:{name:'Probe',lat:40.75,lon:-74.05,country:'United States',country_code:'US'},name:'Probe',temperature:10,saved:true,featured:true},
      {city:{name:'Second',lat:44,lon:-80,country:'Canada',country_code:'CA'},name:'Second',temperature:20,saved:false,featured:true}
    ];
    window.__mapApiForTest.updatePlaces(window.__probePlaces);
  });
  await page.locator('#weatherMapPlacesSummary').click();
  const probe=page.locator('#weatherMapPlaces button').filter({hasText:'Probe'});
  await expect(probe).toBeVisible();await probe.focus();
  await probe.evaluate(el=>{window.__retainedPlaceButton=el;window.__previousPlaceLabel=el.textContent;});
  await page.evaluate(()=>{
    window.__placeSourceChanges=0;
    const source=window.__mapForTest?.getSource('duskline-weather-places');
    if(source){const original=source.setData.bind(source);source.setData=function(data){window.__placeSourceChanges++;return original(data);};}
    for(let i=0;i<20;i++) window.__mapApiForTest.updatePlaces(window.__probePlaces.map((p,index)=>({...p,temperature:index?20:10+i})));
  });
  await expect.poll(()=>probe.evaluate(el=>el.textContent === window.__previousPlaceLabel)).toBe(false);
  expect(await probe.evaluate(el=>el === window.__retainedPlaceButton)).toBe(true);
  await expect(probe).toBeFocused();
  if(!fallback) expect(await page.evaluate(()=>window.__placeSourceChanges)).toBe(1);
  await page.evaluate(async()=>{
    const before=window.__placeSourceChanges;
    window.__mapApiForTest.updatePlaces(window.__probePlaces.map((p,index)=>({...p,temperature:index?20:29})).reverse());
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(window.__placeSourceChanges!==before) throw new Error('Reordering identical map data should not rebuild its source');
  });
  if(!fallback) {
    const slider=page.locator('#weatherMapTime');
    await slider.focus();await slider.press('ArrowRight');
    await expect.poll(()=>page.evaluate(()=>window.__rasterUploads.length)).toBeGreaterThan(1);
    expect(await page.evaluate(()=>window.__rasterUploads.every(([canvas,image])=>canvas===window.__rasterUploads[0][0] && image===window.__rasterUploads[0][1]))).toBe(true);
    expect(await page.evaluate(async()=>{
      const before=window.__rasterUploads.length,input=document.querySelector('#weatherMapTime');
      input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return window.__rasterUploads.length===before;
    })).toBe(true);
  }
  await probe.click();
  await expect(page.locator('#weatherDetailTitle')).toHaveText('Probe');
});

test('a queued map request waits while hidden and resumes at current bounds',async ({page})=>{
  await instrumentMap(page);
  let grids=0;
  page.on('request',request=>{const url=new URL(request.url());if(url.hostname==='api.open-meteo.com' && url.searchParams.get('cell_selection')==='nearest')grids++;});
  await page.goto('/');await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapCanvas canvas').or(page.locator('#weatherMapFallback')).filter({visible:true}).first()).toBeVisible({timeout:15000});
  const beforePseudo=await page.locator('.weather-page-sky').evaluate(el=>getComputedStyle(el,'::before').animationPlayState);
  expect(beforePseudo).toBe('paused');
  expect(await page.locator('.weather-page-sky').evaluate(el=>getComputedStyle(el,'::after').animationPlayState)).toBe('paused');
  await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state',/ready|fallback/,{timeout:15000});
  if(await page.locator('#weatherMapFallback').isVisible()) {expect(grids).toBe(0);return;}
  await expect(page.locator('#weatherMapStatus')).toBeHidden();
  const before=grids;
  await page.evaluate(()=>{
    window.__visibilityForTest='visible';
    Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__visibilityForTest;}});
    window.__mapForTest.setCenter([20,40]);
    window.__visibilityForTest='hidden';document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(800);
  expect(grids).toBe(before);
  await page.evaluate(()=>{window.__visibilityForTest='visible';document.dispatchEvent(new Event('visibilitychange'));});
  await expect.poll(()=>grids,{timeout:10000}).toBe(before+1);
  await closeMap(page);
  await expect(page.locator('#weatherMap')).toBeHidden();
});

test('closing and reopening during cold map loading creates only one renderer',async ({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Tokyo',lat:35.6762,lon:139.6503,country:'Japan',country_code:'JP'}));
  });
  await instrumentMap(page);
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route('**/assets/vendor/maplibre-gl/maplibre-gl.css',async route=>{await held;await route.fulfill({contentType:'text/css',body:require('node:fs').readFileSync('assets/vendor/maplibre-gl/maplibre-gl.css','utf8')});});
  await page.goto('/');await page.locator('#weatherMapOpen').click();
  await closeMap(page);
  await page.locator('#weatherMapOpen').click();
  await page.evaluate(()=>{
    window.__visibilityForTest='hidden';
    Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__visibilityForTest;}});
    document.dispatchEvent(new Event('visibilitychange'));
    window.__visibilityForTest='visible';document.dispatchEvent(new Event('visibilitychange'));
  });
  release();
  await expect.poll(()=>page.evaluate(()=>window.__mapCtorCount || 0)).toBe(1);
  await expect(page.locator('#weatherMapCanvas canvas').or(page.locator('#weatherMapFallback')).filter({visible:true}).first()).toBeVisible({timeout:15000});
  if(await page.locator('#weatherMapCanvas canvas').isVisible()) {
    const center=await page.evaluate(()=>window.__mapForTest.getCenter().toArray());
    expect(center[0]).toBeCloseTo(139.6503,3);expect(center[1]).toBeCloseTo(35.6762,3);
  }
  await closeMap(page);
});

test('stalled map styles end loading and a later open retries cleanly',async ({page})=>{
  await instrumentMap(page);
  let release,stall=true,styles=0;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route('**/assets/vendor/maplibre-gl/maplibre-gl.css',async route=>{
    styles++;if(stall)await held;
    await route.fulfill({contentType:'text/css',body:require('node:fs').readFileSync('assets/vendor/maplibre-gl/maplibre-gl.css','utf8')}).catch(()=>{});
  });
  await page.clock.install();
  await page.goto('/');await expect(page.locator('#weatherRefresh')).not.toHaveClass(/is-busy/);
  await page.locator('#weatherMapOpen').click();
  await expect.poll(()=>styles).toBe(1);
  await page.locator('#weatherMapLibreCss').evaluate(el=>{window.__failedMapStyleForTest=el;});
  await page.clock.fastForward(15000);
  await expect(page.locator('#weatherMapFallback')).toBeVisible();
  await expect(page.locator('#weatherModeLoading')).toBeHidden();
  await expect(page.locator('#weatherMapLibreCss')).toHaveCount(0);
  expect(await page.evaluate(()=>window.__mapCtorCount || 0)).toBe(0);
  await closeMap(page);
  stall=false;release();await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapLibreCss')).toHaveAttribute('data-loaded','true');
  expect(await page.locator('#weatherMapLibreCss').evaluate(el=>el!==window.__failedMapStyleForTest && el.sheet.cssRules.length>0)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.__mapCtorCount || 0)).toBe(1);
  await expect(page.locator('#weatherMapCanvas canvas').or(page.locator('#weatherMapFallback')).filter({visible:true}).first()).toBeVisible({timeout:15000});
});

test('repeated bounds events reuse an in-flight weather grid request',async ({page})=>{
  await instrumentMap(page);
  let grids=0,release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route(/api\.open-meteo\.com\/v1\/forecast/,async route=>{
    const url=new URL(route.request().url());
    if((url.searchParams.get('latitude') || '').split(',').length===36) {grids++;await held;}
    await route.fallback();
  });
  await page.clock.install();
  await page.goto('/');await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMapCanvas canvas').or(page.locator('#weatherMapFallback')).filter({visible:true}).first()).toBeVisible({timeout:15000});
  if(await page.locator('#weatherMapFallback').isVisible()) {expect(grids).toBe(0);release();return;}
  await expect.poll(()=>grids).toBe(1);
  for(let i=0;i<3;i++) {
    await page.evaluate(()=>window.__mapForTest.fire('moveend'));
    await page.clock.fastForward(3000);
    expect(grids).toBe(1);
  }
  release();await expect(page.locator('#weatherMapStatus')).toBeHidden();
});

for (const motion of ['full','off']) test('search launched from the primary picker keeps intent and hands focus to Search after closing with '+motion, async ({page}) => {
  await page.addInitScript(motion => {
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-motion',motion);
    if (!localStorage.getItem('duskline-weather-greeting-city')) localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Tokyo',lat:35.6762,lon:139.6503,tz:'Asia/Tokyo',country:'Japan',country_code:'JP'}));
  }, motion);
  await stubWeather(page,null);
  await page.route(/geocoding-api\.open-meteo\.com/,route=>route.fulfill({json:{results:[{id:2643743,name:'London',latitude:51.50853,longitude:-0.12574,admin1:'England',timezone:'Europe/London',country:'United Kingdom',country_code:'GB'}]}}));
  await page.goto('/');
  await expect(page.locator('#weatherHome h3')).toHaveText('Tokyo');
  await page.locator('#weatherGreetingPlace').click();
  await page.getByRole('button',{name:'Choose a city for My Sky',exact:true}).click();
  await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
  await expect(page.locator('#weatherSearch')).toBeFocused();
  await page.locator('#weatherSearch').fill('London');
  await page.locator('#wx-suggest-0').click();
  await expect(page.locator('#weatherDetailTitle')).toHaveText('London');
  await expect(page.locator('#weatherHome h3')).toHaveText('London');
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/);
  await expect(page.locator('#weatherHome h3')).toHaveText('London');
  await page.reload();
  await expect(page.locator('#weatherHome h3')).toHaveText('London');
});

test('real city buttons keep keyboard boundaries and haptics survive icon replacements', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-motion','full');
    window.__vibrations=[];
    Object.defineProperty(navigator,'vibrate',{configurable:true,value:duration=>{window.__vibrations.push(duration);return true;}});
  });
  await stubWeather(page,null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  expect(await page.locator('button input').count()).toBe(0);
  const last=page.locator('#weatherModules .weather-detail-attrib a');
  await page.locator('#weatherDetailBack').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#weatherDetailBack')).toBeFocused();
  const prior=await page.evaluate(()=>window.__vibrations.length);
  await page.locator('#weatherDetailFav').click();
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed','true');
  await page.locator('#weatherDetailFav').click();
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>window.__vibrations.length)).toBe(prior+2);
  expect(await page.locator('button input').count()).toBe(0);
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/);
  await page.locator('#weatherUnitsBtn').click();
  await page.getByRole('combobox',{name:'Motion',exact:true}).selectOption('off');
  await expect(page.locator('html')).toHaveAttribute('data-motion-effective','off');
  const offCount=await page.evaluate(()=>window.__vibrations.length);
  await page.locator('#weatherSheetClose').click();
  expect(await page.evaluate(()=>window.__vibrations.length)).toBe(offCount);
});

test('the responsive header keeps brand and actions separate in long labels and RTL',async ({page})=>{
  await stubWeather(page,null);await page.goto('/');
  for(const code of ['en','pt-BR','de','zh-TW','ar','he']) {
    await changeLanguage(page,code);
    await expect(page.locator('html')).toHaveAttribute('lang',code);
    for(const width of [320,360,390,640,768]) {
      await page.setViewportSize({width,height:844});
      const layout=await page.locator('#navbar').evaluate(header=>{
        const a=header.querySelector('.duskline-brand').getBoundingClientRect();
        const word=header.querySelector('.duskline-brand span').getBoundingClientRect();
        const b=header.querySelector('.nav-actions').getBoundingClientRect();
        const bounds=header.getBoundingClientRect();
        return {separate:a.right<=b.left||b.right<=a.left,wordInside:word.left>=a.left&&word.right<=a.right,inside:Math.min(a.left,b.left)>=bounds.left&&Math.max(a.right,b.right)<=bounds.right};
      });
      expect(layout.separate).toBe(true);expect(layout.wordInside).toBe(true);expect(layout.inside).toBe(true);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

for(const isDay of [true,false]) test('city action surfaces match Back in '+(isDay?'daylight':'night')+' including saved state',async ({page})=>{
  await stubWeather(page,null,{isDay});await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  await page.mouse.move(0,0);
  const read=()=>page.locator('.weather-detail-bar').evaluate(bar=>[...bar.querySelectorAll('button')].map(button=>{
    const s=getComputedStyle(button),icon=getComputedStyle(button.querySelector('svg'));
    return {background:s.backgroundColor,color:s.color,border:s.border,radius:s.borderRadius,width:s.width,height:s.height,iconWidth:icon.width,iconHeight:icon.height};
  }));
  let styles=await read();expect(styles).toHaveLength(4);for(const style of styles.slice(1)) expect(style).toEqual(styles[0]);
  await page.locator('#weatherDetailFav').click();
  // Clear hover reliably: move off the button and wait for the non-hover style.
  await page.mouse.move(0,0);
  await expect.poll(async () => (await read())[1].background).toBe(styles[0].background);
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed','true');
  await expect.poll(read).toEqual(Array(4).fill(styles[0]));
});

// Exercise Safari's native-label path using its public API availability. On
// non-Apple engines, the Switch IDL shim only selects this branch; actual label
// forwarding and event trust are still provided by the browser, not simulated.
async function prepareIosNativeTaps(page,version) {
  await page.addInitScript(version=>{
    localStorage.setItem('duskline-motion','full');
    Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Mozilla/5.0 (iPhone; CPU iPhone OS '+version+'_0 like Mac OS X) AppleWebKit/605.1.15 Version/'+version+'.0 Mobile/15E148 Safari/604.1'});
    let prototype=navigator;
    while(prototype) { if(Object.prototype.hasOwnProperty.call(prototype,'vibrate')) delete prototype.vibrate;prototype=Object.getPrototypeOf(prototype); }
    if(!('switch' in HTMLInputElement.prototype)) Object.defineProperty(HTMLInputElement.prototype,'switch',{configurable:true,get(){return this.hasAttribute('switch');}});
    window.__nativeTicks=[];window.__nativeActions=0;window.__nativeActionTrust=[];
  },version);
}
async function recordNativeTick(control) {
  await expect(control.locator('.wx-ios-haptic-hit').first()).toBeAttached();
  await control.evaluate(button=>{
    if(button.id==='weatherDetailFav' && !button.__nativeActionObserved) {
      button.__nativeActionObserved=true;
      button.addEventListener('click',event=>{window.__nativeActions++;window.__nativeActionTrust.push(event.isTrusted);});
    }
  });
  const accessibility=await control.locator('.wx-ios-haptic-hit').first().evaluate(host=>{
    const tick=host.shadowRoot.querySelector('input');
    if (!tick.__observed) {
      tick.__observed=true;
      tick.addEventListener('click',event=>window.__nativeTicks.push({trusted:event.isTrusted,hidden:tick.hidden,checked:tick.checked,saved:document.getElementById('weatherDetailFav').getAttribute('aria-pressed')}),{capture:true});
    }
    const previous=document.activeElement;tick.focus({preventScroll:true});
    return {tab:tick.tabIndex,rendered:tick.getClientRects().length,focused:host.shadowRoot.activeElement===tick,stable:document.activeElement===previous};
  });
  expect(accessibility).toEqual({tab:-1,rendered:0,focused:false,stable:true});
}
test.describe('native iOS tap feedback',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  for(const version of [18,27]) test('iOS '+version+' native labels activate once before icon replacement and preserve visible focus',async ({page})=>{
    await prepareIosNativeTaps(page,version);await stubWeather(page,null);await page.goto('/?city=tokyo');
    await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
    const fav=page.locator('#weatherDetailFav');
    await recordNativeTick(fav);await fav.tap();
    await expect(fav).toHaveAttribute('aria-pressed','true');await expect(fav).toBeFocused();
    await recordNativeTick(fav);await fav.tap();
    await expect(fav).toHaveAttribute('aria-pressed','false');await expect(fav).toBeFocused();
    const state=await page.evaluate(()=>({ticks:window.__nativeTicks,actions:window.__nativeActions,trust:window.__nativeActionTrust,lightInputs:document.querySelectorAll('button input').length}));
    expect(state.actions).toBe(2);expect(state.trust).toEqual([true,true]);expect(state.lightInputs).toBe(0);
    // Feedback is optional; the original trusted actions must succeed even when WebKit suppresses label activation.
    expect(state.ticks).toEqual([{trusted:true,hidden:true,checked:true,saved:'true'},{trusted:true,hidden:true,checked:false,saved:'false'}]);
    await page.locator('#weatherDetailBack').focus();await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#weatherToast button')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const credit=page.locator('#weatherModules .weather-detail-attrib a');
    await expect(credit).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#weatherModules [data-sheet="sun"]')).toBeFocused();
    await page.keyboard.press('Tab');await expect(credit).toBeFocused();
    await page.keyboard.press('Tab');await expect(page.locator('#weatherToast button')).toBeFocused();
    await page.keyboard.press('Tab');await expect(page.locator('#weatherDetailBack')).toBeFocused();
  });
  test('iOS gestures, disabled controls, and Motion Off produce no native tick or accidental action',async ({page})=>{
    await prepareIosNativeTaps(page,27);await stubWeather(page,null);await page.goto('/?city=tokyo');
    await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
    const fav=page.locator('#weatherDetailFav');await recordNativeTick(fav);
    const bounds=await fav.boundingBox();
    await page.mouse.move(bounds.x+24,bounds.y+24);await page.mouse.down();await page.mouse.move(bounds.x+40,bounds.y+24);await page.mouse.up();
    await expect(fav).toHaveAttribute('aria-pressed','false');
    expect(await page.evaluate(()=>window.__nativeTicks.length)).toBe(0);expect(await page.evaluate(()=>window.__nativeActions)).toBe(0);
    await fav.evaluate(button=>{button.disabled=true;});await page.touchscreen.tap(bounds.x+24,bounds.y+24);
    expect(await page.evaluate(()=>window.__nativeTicks.length)).toBe(0);expect(await page.evaluate(()=>window.__nativeActions)).toBe(0);
    await fav.evaluate(button=>{button.disabled=false;});
    await page.locator('#weatherDetailBack').tap();await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/);
    await page.locator('#weatherUnitsBtn').tap();await page.getByRole('combobox',{name:'Motion',exact:true}).selectOption('off');
    await expect(page.locator('html')).toHaveAttribute('data-motion-effective','off');
    const close=page.locator('#weatherSheetClose');await recordNativeTick(close);
    const before=await page.evaluate(()=>window.__nativeTicks.length);await close.tap();
    await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
    expect(await page.evaluate(()=>window.__nativeTicks.length)).toBe(before);
  });
  test('city-card foreground text receives one native tick and opens its forecast',async ({page})=>{
    await prepareIosNativeTaps(page,27);await stubWeather(page,null);await page.goto('/');
    // Observe the settled row's switch; initial AQI/forecast enrichment can replace it.
    await page.waitForLoadState('networkidle');
    const row=page.locator('#weatherList .weather-row').first();
    await expect(row.locator('.weather-row-hl')).toContainText('H:');await recordNativeTick(row);
    const name=await row.locator('.weather-row-city-name').textContent();
    const bounds=await row.locator('.weather-row-city-name').boundingBox();
    await page.touchscreen.tap(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await expect(page.locator('#weatherDetailTitle')).toHaveText(name);
    expect(await page.evaluate(()=>window.__nativeTicks.length)).toBe(1);
    expect(await page.evaluate(()=>window.__nativeTicks[0].trusted)).toBe(true);
  });
  test('hourly tap targets stay inside the horizontal scroller and activate their chart',async ({page})=>{
    await prepareIosNativeTaps(page,27);await stubWeather(page,null);await page.goto('/?city=tokyo');
    const hourly=page.locator('#weatherModules .weather-hourly');await expect(hourly.locator('.weather-hourly-item').first()).toBeVisible();
    const item=hourly.locator('.weather-hourly-item').nth(1);
    await expect(item.locator('.wx-ios-haptic-hit')).toHaveCount(1);
    expect(await hourly.evaluate(strip=>!strip.closest('.weather-mod').querySelector(':scope > .wx-ios-haptic-hit'))).toBe(true);
    await item.tap();
    await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
    await expect(page.locator('#weatherSheetBody [data-temp-mode="actual"]')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#weatherSheet .weather-chart-wrap').first()).toHaveAttribute('data-kind','temperature_2m');
    await expect(page.locator('#weatherSheet .weather-chart-wrap').first()).toBeVisible();
  });
});

test('haptic setting offers Full/Reduced/Off and persists selection', async ({ page }) => {
  await stubWeather(page, null);
  await page.goto('/');
  // Start with a clean slate (evaluate runs once, unlike addInitScript which
  // would also wipe localStorage on the reload below)
  await page.evaluate(() => localStorage.removeItem('duskline-haptic'));
  await page.reload();
  // Open settings (units sheet contains the haptic dropdown)
  await page.locator('#weatherUnitsBtn').click();
  const hapticSelect = page.locator('.weather-haptic-select');
  await expect(hapticSelect).toBeVisible();
  // Default is full
  expect(await hapticSelect.inputValue()).toBe('full');
  // Options are Full, Reduced, Off
  const options = await hapticSelect.locator('option').allTextContents();
  expect(options).toEqual(['Full', 'Reduced', 'Off']);
  // Change to reduced and verify persistence
  await hapticSelect.selectOption('reduced');
  expect(await page.evaluate(() => localStorage.getItem('duskline-haptic'))).toBe('reduced');
  // Reload and verify persisted
  await page.reload();
  await page.locator('#weatherUnitsBtn').click();
  expect(await page.locator('.weather-haptic-select').inputValue()).toBe('reduced');
});

test('reduced haptic mode only buzzes for important actions', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-haptic', 'reduced');
    localStorage.setItem('duskline-motion', 'full');
    window.__vibrations = [];
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: duration => { window.__vibrations.push(duration); return true; }
    });
  });
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  // Non-important button (back) should not buzz in reduced mode
  const beforeBack = await page.evaluate(() => window.__vibrations.length);
  await page.locator('#weatherDetailBack').click();
  expect(await page.evaluate(() => window.__vibrations.length)).toBe(beforeBack);
  // Important button (save/favorite) should buzz in reduced mode
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  const beforeSave = await page.evaluate(() => window.__vibrations.length);
  await page.locator('#weatherDetailFav').click();
  expect(await page.evaluate(() => window.__vibrations.length)).toBeGreaterThan(beforeSave);
});

test('haptic off disables all vibration feedback', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-haptic', 'off');
    localStorage.setItem('duskline-motion', 'full');
    window.__vibrations = [];
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: duration => { window.__vibrations.push(duration); return true; }
    });
  });
  await stubWeather(page, null);
  await page.goto('/?city=tokyo');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  const before = await page.evaluate(() => window.__vibrations.length);
  // Even important actions should not buzz when haptic is off
  await page.locator('#weatherDetailFav').click();
  expect(await page.evaluate(() => window.__vibrations.length)).toBe(before);
});

test('city refresh updates a searched city outside the current list and forces its alerts',async ({page})=>{
  await stubWeather(page,null);
  let generation=1, checks=0;
  await page.route('https://api.open-meteo.com/v1/forecast?**',route=>route.fulfill({json:body(false,Date.now(),generation)}));
  await page.route('**/api/international-alerts?**',route=>{checks++;return route.fulfill({json:{availability:'available',alerts:[],truncated:false}});});
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country=France&cc=FR');
  await expect(page.locator('.weather-detail-temp')).toHaveText('70°');
  await expect.poll(()=>checks).toBeGreaterThan(0);
  const before=checks;generation=10;
  await page.locator('#weatherDetailRefresh').click();
  await expect(page.locator('.weather-detail-temp')).toHaveText('86°');
  await expect.poll(()=>checks).toBeGreaterThan(before);
});

test('a slow air-quality response does not hold up current weather',async ({page})=>{
  await stubWeather(page,null);
  let release;
  const pending=new Promise(r=>{release=r;});
  await page.route('https://air-quality-api.open-meteo.com/**',async route=>{await pending;const count=(new URL(route.request().url()).searchParams.get('latitude') || '').split(',').length;const values=Array.from({length:count},()=>({current:{us_aqi:90}}));await route.fulfill({json:count>1?values:values[0]});});
  await page.goto('/?city=tokyo');
  await expect(page.locator('.weather-detail-temp')).not.toHaveText('—');
  await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
  release();
  await expect(page.locator('[data-sheet="aqi"] .weather-mod-value')).toHaveText('90');
});

test('future-day probability starts at a dry-day range on a fixed 0–100 axis',async ({page})=>{
  await stubWeather(page,null);
  await page.route('https://api.open-meteo.com/v1/forecast?**',route=>{
    const pack=body(false,Date.now(),1);pack.hourly.precipitation_probability.fill(0);
    return route.fulfill({json:pack});
  });
  await page.goto('/?city=tokyo');
  await page.locator('[data-day-date]').nth(1).click();
  const probability=page.locator('.weather-chart-wrap[data-kind="precipitation_probability"]');
  await expect(probability.locator('[data-readout]')).toHaveText('0%');
  await expect(probability.locator('[data-readout]')).toHaveAttribute('data-initial-mode','range');
  await expect(probability.locator('.wx-chart-axis-y').first()).toHaveText('100%');
});

test.describe('cold iOS mode activation',()=>{
 test.use({hasTouch:true,viewport:{width:430,height:932}});
 test('the first mode tap activates once even when native feedback cannot activate',async ({page})=>{
  await prepareIosNativeTaps(page,18);await stubWeather(page,null);await page.goto('/');
  const mode=page.locator('[data-weather-mode="my-sky"]');
  await expect(mode.locator('.wx-ios-haptic-hit')).toBeAttached();
  await mode.evaluate(button=>button.querySelector('.wx-ios-haptic-hit').shadowRoot.querySelector('input').addEventListener('click',e=>e.preventDefault()));
  await mode.tap();await expect(mode).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#weatherMySkyEmpty')).toBeVisible();
  expect(await mode.evaluate(b=>b.getBoundingClientRect().width)).toBeGreaterThan(70);
 });
});

test('map history, attribution keyboard access, landscape space and AQI source are coherent',async ({page})=>{
 await instrumentMap(page);
 let airQueries=[];
 await page.route('https://air-quality-api.open-meteo.com/**',route=>{
  const url=new URL(route.request().url());
  if(url.searchParams.get('hourly')==='us_aqi') {
   airQueries.push(url);
   const times=Array.from({length:48},(_,i)=>new Date(new Date().setUTCHours(0,0,0,0)+i*3600000).toISOString().slice(0,16));
   const readings=(url.searchParams.get('latitude') || '').split(',').map(()=>({hourly:{time:times,us_aqi:times.map(()=>75)}}));
   return route.fulfill({json:readings.length>1?readings:readings[0]});
  }
  return route.fulfill({json:{current:{us_aqi:42}}});
 });
 await page.setViewportSize({width:844,height:390});await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state',/ready|fallback/,{timeout:15000});
 expect(await page.locator('.weather-map-stage').evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(140);
 if(await page.locator('#weatherMap').getAttribute('data-map-state')==='ready') {
  await page.locator('[data-weather-layer="aqi"]').click();
  await expect(page.locator('#weatherMapLegendTitle')).toContainText('US AQI');
  await expect.poll(()=>airQueries.length).toBeGreaterThan(0);
  expect(airQueries[0].searchParams.get('domains')).toBe('cams_global');
  expect(airQueries[0].searchParams.get('forecast_hours')).toBe('14');
  await expect(page.locator('#weatherMapTime')).toBeEnabled();
  await expect(page.locator('#weatherMapSubhead')).toContainText('~45 km');
  await page.evaluate(()=>window.__mapForTest.jumpTo({center:[2.35,48.85],zoom:11}));
  await expect(page.locator('#weatherMapSubhead')).toContainText('~11 km');
  const regional=airQueries.find(query=>query.searchParams.get('domains')==='cams_europe');
  expect(regional.searchParams.get('latitude').split(',').length).toBeLessThanOrEqual(64);
  await expect(page.locator('#weatherMapTime')).toBeEnabled();
 }
 if(await page.locator('#weatherMap').getAttribute('data-map-state')==='ready'){
  await page.locator('#weatherMapCredit a').first().focus();await expect(page.locator('#weatherMapCredit a').first()).toBeFocused();
 } else {
  // Offline fallback replaces the credit links with plain-text attribution; verify that instead of a focusable link.
  await expect(page.locator('#weatherMapLayers')).toBeHidden();
  await expect(page.locator('#weatherMapCredit')).toContainText('Offline world map');
 }
 await page.goBack();await expect(page.locator('#weatherMap')).toBeHidden();
 await page.goForward();await expect(page.locator('#weatherMap')).toBeVisible();
});

test('map omits persistent search and inspect controls but retains keyboard place actions',async ({page})=>{
 await instrumentMap(page);await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMapSearch')).toHaveCount(0);
 await expect(page.locator('#weatherMapInspect')).toHaveCount(0);
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state',/ready|fallback/,{timeout:15000});
 const target=await page.locator('#weatherMapFallback').isVisible() ? page.locator('#weatherMapFallback') : page.locator('#weatherMapCanvas canvas');
 await target.focus();await target.press('Enter');
 await expect(page.locator('#weatherMapContextMenu')).toBeVisible();
 await expect(page.locator('#weatherMapContextView')).toBeVisible();
});

for(const width of [320,430,844,1440]) test('hourly timelines scroll horizontally without a vertical scroll area at '+width,async ({page})=>{
 await page.setViewportSize({width,height:932});
 await page.addInitScript(()=>{localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Tokyo',lat:35.6762,lon:139.6503,country:'Japan',country_code:'JP'}));});
 await stubWeather(page,null);await page.goto('/?city=tokyo');
 const strip=page.locator('#weatherModules .weather-hourly');await expect(strip.locator('button').first()).toBeVisible();
 await expect(strip).toHaveCSS('overflow-y','hidden');
 const dimensions=await strip.evaluate(el=>({height:el.clientHeight,content:el.scrollHeight}));
 expect(dimensions.content).toBeLessThanOrEqual(dimensions.height+1);
 await strip.locator('button').first().focus();await strip.locator('button').first().press('End');
 await expect(strip.locator('button').last()).toBeFocused();
 expect(await strip.evaluate(el=>el.scrollTop)).toBe(0);
 await page.locator('#weatherDetailBack').click();
 await page.locator('[data-weather-mode="my-sky"]').click();
 const home=page.locator('#weatherHome .weather-hourly');await expect(home.locator('button').first()).toBeVisible();
 if(width<1024) await expect(home).toHaveCSS('overflow-y','hidden');
 const homeDimensions=await home.evaluate(el=>({height:el.clientHeight,content:el.scrollHeight}));
 expect(homeDimensions.content).toBeLessThanOrEqual(homeDimensions.height+1);
});

test('My Sky exposes a focused place manager with removal and primary selection',async ({page})=>{
 await page.addInitScript(()=>{
  localStorage.setItem('duskline-weather-mode','my-sky');
  localStorage.setItem('duskline-weather-favorites',JSON.stringify([{name:'Tokyo',lat:35.6762,lon:139.6503,country:'Japan',country_code:'JP'},{name:'London',lat:51.5074,lon:-.1278,country:'United Kingdom',country_code:'GB'}]));
 });
 await stubWeather(page,null);await page.goto('/');
 await page.locator('#weatherManagePlaces').click();
 await expect(page.locator('#weatherSheetTitle')).toHaveText('Rearrange saved places');
 await expect(page.locator('.weather-motion-select')).toHaveCount(0);
 await page.getByRole('button',{name:'Remove from My Sky: London',exact:true}).click();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('duskline-weather-favorites')).map(c=>c.name))).toEqual(['Tokyo']);
 await page.getByRole('button',{name:/Primary city/}).click();
 await expect(page.locator('.weather-greeting-source')).toHaveCount(1);
});

test('returning to Horizon preserves its preview scope instead of expanding the catalog',async ({page})=>{
 await stubWeather(page,null);await page.goto('/');
 await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
 await page.locator('[data-weather-mode="my-sky"]').click();await page.locator('[data-weather-mode="horizon"]').click();
 await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
 await page.reload();await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
});

test('mobile install guidance is available without a native prompt and hidden when installed',async ({page})=>{
 await stubWeather(page,null);
 await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1'}));
 await page.goto('/');await page.locator('#weatherInstall').click();
 await expect(page.locator('#weatherSheetTitle')).toHaveText('Install duskline');
 await expect(page.locator('#weatherSheetBody')).toContainText('Add to Home Screen');
 await page.goBack();await expect(page.locator('#weatherSheet')).toBeHidden();
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,value:true}));
 await page.reload();await expect(page.locator('#weatherInstall')).toBeHidden();
});

test('a late list response cannot downgrade a newer complete city forecast',async ({page})=>{
 await stubWeather(page,null);
 let release;const gate=new Promise(r=>{release=r;});
 await page.route('https://api.open-meteo.com/v1/forecast?**',async route=>{
  const url=new URL(route.request().url()),light=!url.searchParams.has('hourly');
  const count=(url.searchParams.get('latitude') || '').split(',').length;
  if(light) await gate;
  const packs=Array.from({length:count},()=>body(light,Date.now(),light?1:10));
  await route.fulfill({json:count>1?packs:packs[0]});
 });
 await page.goto('/');await page.getByRole('button',{name:'Tokyo. Loading forecast…',exact:true}).click();
 await expect(page.locator('.weather-detail-temp')).toHaveText('86°');
 release();
 await expect(page.locator('#weatherModeLoading')).toBeHidden();
 await expect(page.locator('.weather-detail-temp')).toHaveText('86°');
 await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
});

test('place-manager Undo stays visible and keyboard-operable inside its dialog',async ({page})=>{
 await page.addInitScript(()=>{
  localStorage.setItem('duskline-weather-mode','my-sky');
  localStorage.setItem('duskline-weather-favorites',JSON.stringify([{name:'Tokyo',lat:35.6762,lon:139.6503,country:'Japan',country_code:'JP'},{name:'London',lat:51.5074,lon:-.1278,country:'United Kingdom',country_code:'GB'}]));
 });
 await stubWeather(page,null);await page.goto('/');await page.locator('#weatherManagePlaces').click();
 await page.getByRole('button',{name:'Remove from My Sky: London',exact:true}).click();
 const undo=page.locator('#weatherSheetBody .weather-inline-notice button');
 await expect(undo).toHaveText('Undo');await expect(undo).toBeFocused();
 await undo.press('Enter');
 await expect(page.getByRole('button',{name:'Remove from My Sky: London',exact:true})).toBeVisible();
});

test('an early mode tap is preserved while the deferred weather controller is loading',async ({page})=>{
 await stubWeather(page,null);let release;
 const gate=new Promise(r=>{release=r;});
 await page.route('**/src/js/features/weather/app.js',async route=>{await gate;await route.continue();});
 await page.goto('/',{waitUntil:'commit'});
 const mode=page.locator('[data-weather-mode="my-sky"]');
 await mode.click();await expect(mode).toHaveAttribute('aria-pressed','true');
 release();await expect(page.locator('#weatherMySkyEmpty')).toBeVisible();
 await expect(mode).not.toHaveAttribute('aria-busy','true');
});

test('hourly keyboard selection and return focus survive a forecast repaint',async ({page})=>{
 await stubWeather(page,null);await page.goto('/?city=tokyo');
 await page.waitForLoadState('networkidle');
 const hours=page.locator('#weatherModules .weather-hourly-item');
 // WebKit occasionally no-ops element.focus() without firing focus events; retry until focus sticks before driving keyboard nav.
 await expect(async ()=>{await hours.nth(1).evaluate(el=>el.focus());await expect(hours.nth(1)).toBeFocused({timeout:500});}).toPass({timeout:10000});
 await hours.nth(1).press('ArrowRight');
 await expect(hours.nth(2)).toBeFocused();const instant=await hours.nth(2).getAttribute('data-hour-at');
 await hours.nth(2).press('Enter');await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
 await page.evaluate(()=>window.refreshWeatherUi({force:true}));
 await page.locator('#weatherSheetClose').click();
 await expect(page.locator('#weatherModules [data-hour-at="'+instant+'"]')).toBeFocused();
});

test('landscape My Sky keeps the current reading in view and all toolbar actions available',async ({page})=>{
 await page.setViewportSize({width:844,height:390});await page.addInitScript(()=>{
  localStorage.setItem('duskline-weather-mode','my-sky');
  localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Paris',lat:48.85,lon:2.35,country:'France',country_code:'FR'}));
 });
 await stubWeather(page,null);await page.goto('/');const temperature=page.locator('.weather-home-temperature');await expect(temperature).toBeVisible();
 expect(await temperature.evaluate(el=>el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(390);
 for(const id of ['weatherMapOpen','weatherUnitsBtn','weatherLocate','weatherRefresh']) await expect(page.locator('#'+id)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(844);
});

// Map recovery tests require a working WebGL map to reach the ready state.
// Firefox CI has no WebGL (getContext returns null), so the map correctly
// falls back to its offline atlas there. Skip these in firefox; they run in
// chromium and webkit where WebGL is available.
const noWebGLReason = 'requires WebGL; firefox CI has no WebGL and the map uses its offline fallback';

for(const motion of ['full','off']) test('returning from a map city keeps an opaque map behind the exit and reuses its renderer with '+motion,async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await page.addInitScript(motion=>localStorage.setItem('duskline-motion',motion),motion);
 await instrumentMap(page);await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready');
 await expect(page.locator('#weatherMapStatus')).toBeHidden();
 await page.locator('[data-weather-layer="wind"]').click();await page.locator('#weatherMapTime').fill('2');
 const canvas=page.locator('#weatherMapCanvas canvas');
 await canvas.click({button:'right',position:{x:150,y:150}});
 await expect(page.locator('#weatherMapContextView')).toBeVisible();await page.locator('#weatherMapContextView').click();
 await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
 await page.evaluate(()=>{
  window.__returnFrames=[];window.__watchReturn=true;
  const sample=()=>{if(!window.__watchReturn)return;const map=document.getElementById('weatherMap');window.__returnFrames.push({shown:!map.hidden,opacity:Number(getComputedStyle(map).opacity)});requestAnimationFrame(sample);};
  document.getElementById('weatherDetailBack').addEventListener('click',()=>requestAnimationFrame(sample),{once:true});
 });
 await page.locator('#weatherDetailBack').click();
 await expect(page.locator('#weatherDetail')).toBeHidden();await expect(page.locator('#weatherMap')).toBeVisible();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const frames=await page.evaluate(()=>{window.__watchReturn=false;return window.__returnFrames;});
 expect(frames.length).toBeGreaterThan(0);expect(frames.every(frame=>frame.shown && frame.opacity===1)).toBe(true);
 expect(await page.evaluate(()=>window.__mapCtorCount)).toBe(1);
 await expect(page.locator('[data-weather-layer="wind"]')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#weatherMapTime')).toHaveValue('2');
 await expect(page.locator('html')).toHaveClass(/weather-map-open/);
 expect(await page.evaluate(()=>history.state.duskline)).toMatchObject({map:true,city:null});
 await page.goBack();await expect(page.locator('#weatherMap')).toBeHidden();
 expect(await page.evaluate(()=>document.documentElement.style.overflow)).not.toBe('hidden');
});

test('isolated tile and glyph failures keep the ready map and weather layers alive',async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await instrumentMap(page);await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready');await expect(page.locator('#weatherMapTime')).toBeEnabled();
 await page.evaluate(()=>{for(let i=0;i<6;i++)window.__mapForTest.fire('error',{error:new Error('One unavailable tile'),sourceId:'basemap'});window.__mapForTest.fire('error',{error:new Error('One unavailable glyph')});});
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready');await expect(page.locator('#weatherMapFallback')).toBeHidden();
 expect(await page.evaluate(()=>window.__mapCtorCount)).toBe(1);
 await expect(page.locator('#weatherMapTime')).toBeEnabled();
});

test('geography and forecasts become usable before an unrelated map source finishes',async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await instrumentMap(page);let release;const held=new Promise(resolve=>{release=resolve;});
 await page.route('https://tiles.openfreemap.org/slow-source.json',async route=>{await held;await route.fulfill({json:{type:'FeatureCollection',features:[]}}).catch(()=>{});});
 await page.route('https://tiles.openfreemap.org/styles/liberty',route=>route.fulfill({json:{version:8,sources:{land:{type:'geojson',data:{type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[-120,10],[30,10],[30,70],[-120,70],[-120,10]]]}}]}},slow:{type:'geojson',data:'https://tiles.openfreemap.org/slow-source.json'}},layers:[{id:'background',type:'background',paint:{'background-color':'#102137'}},{id:'land',type:'fill',source:'land',paint:{'fill-color':'#657e61'}},{id:'unrelated',type:'line',source:'slow'}]}}));
 try {
  await page.goto('/');await page.locator('#weatherMapOpen').click();
  await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready',{timeout:10000});
  await expect(page.locator('#weatherMapTime')).toBeEnabled();await expect(page.locator('#weatherMapStatus')).toBeHidden();
  expect(await page.evaluate(()=>window.__mapForTest.loaded())).toBe(false);
 } finally {release();}
});

test('a transient map style outage recovers in place without an online event or extra tap',async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await instrumentMap(page);let styles=0;
 await page.route('https://tiles.openfreemap.org/styles/liberty',route=>++styles===1 ? route.fulfill({status:503,body:'Temporarily unavailable'}) : route.fulfill({json:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#ccddee'}}]}}));
 await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','fallback');
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready',{timeout:10000});
 await expect(page.locator('#weatherMapStatus')).toBeHidden();expect(styles).toBe(2);
});

test('map recovery is bounded and closing cancels queued recovery',async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 test.setTimeout(45000);await instrumentMap(page);let styles=0;
 await page.route('https://tiles.openfreemap.org/styles/liberty',route=>{styles++;return route.fulfill({status:503,body:'Unavailable'});});
 await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect.poll(()=>styles,{timeout:20000}).toBe(3);
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','fallback');
 await page.waitForTimeout(3500);expect(styles).toBe(3);
 await closeMap(page);await page.locator('#weatherMapOpen').click();
 await expect.poll(()=>styles).toBe(4);await closeMap(page);
 await page.waitForTimeout(3500);expect(styles).toBe(4);
});

for(const release of ['background','idle']) test('closed map renderers release resources on '+release,async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await page.clock.install();await instrumentMap(page);await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready');
 await closeMap(page);await expect(page.locator('#weatherMap')).toBeHidden();
 await expect(page.locator('#weatherMapCanvas canvas')).toHaveCount(1);
 if(release==='idle') await page.clock.fastForward(120001);
 else await page.evaluate(()=>{
  window.__visibilityForTest='hidden';Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__visibilityForTest;}});document.dispatchEvent(new Event('visibilitychange'));
 });
 await expect(page.locator('#weatherMapCanvas canvas')).toHaveCount(0);
 if(release==='background') await page.evaluate(()=>{window.__visibilityForTest='visible';document.dispatchEvent(new Event('visibilitychange'));});
 await page.locator('#weatherMapOpen').click();await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','ready');
 expect(await page.evaluate(()=>window.__mapCtorCount)).toBe(2);
});

test('backgrounding defers map recovery without spending an attempt',async ({page,browserName})=>{
 test.skip(browserName==='firefox', noWebGLReason);
 await page.clock.install();await instrumentMap(page);let styles=0;
 await page.route('https://tiles.openfreemap.org/styles/liberty',route=>{styles++;return route.fulfill({status:503,body:'Unavailable'});});
 await page.goto('/');await page.locator('#weatherMapOpen').click();
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','fallback');
 async function visibility(value) {await page.evaluate(value=>{window.__visibilityForTest=value;Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__visibilityForTest;}});document.dispatchEvent(new Event('visibilitychange'));},value);}
 await visibility('hidden');await page.clock.fastForward(20000);expect(styles).toBe(1);
 await visibility('visible');await page.clock.fastForward(3100);await expect.poll(()=>styles).toBe(2);
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','fallback');
 await visibility('hidden');await page.clock.fastForward(20000);expect(styles).toBe(2);
 await visibility('visible');await page.clock.fastForward(12100);await expect.poll(()=>styles).toBe(3);
 await expect(page.locator('#weatherMap')).toHaveAttribute('data-map-state','fallback');
 await page.clock.fastForward(40000);expect(styles).toBe(3);
});

test('My Sky opens the primary city sky preview directly and restores focus @core', async ({page}, testInfo) => {
  const now = Date.parse('2026-10-06T12:30Z');
  await page.clock.setFixedTime(now);
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name:'Boston', lat:42.36, lon:-71.06, tz:'America/New_York', country:'United States', country_code:'US'
    }));
  });
  await stubWeather(page);
  await page.route('https://api.open-meteo.com/**', route => {
    if (!route.request().url().includes('hourly=')) return route.fallback();
    const forecast = body(false, now, 0);
    forecast.hourly.weather_code[13] = 75;
    forecast.hourly.temperature_2m[13] = 0;
    return route.fulfill({json:forecast});
  });
  await page.goto('/');
  const preview = page.locator('#weatherHome').getByRole('button', {name:'Sky preview', exact:true});
  await expect(preview).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({path:testInfo.outputPath('my-sky-preview-shortcut.png')});
  await preview.press('Enter');
  const hero = page.locator('#weatherDetailHero');
  const slider = hero.getByRole('slider', {name:'Sky preview'});
  await expect(hero.getByRole('heading')).toHaveText('Boston');
  await expect(slider).toBeFocused();
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /Heavy snow/i);
  await page.screenshot({path:testInfo.outputPath('my-sky-forecast-preview.png'), animations:'disabled'});
  await page.evaluate(() => window.setDusklineLanguage('ro'));
  const localizedLabel = 'Previzualizarea cerului';
  await expect(hero.getByRole('slider', {name:localizedLabel})).toHaveValue('1');
  await page.locator('#weatherDetailBack').click();
  const localizedPreview = page.locator('#weatherHome').getByRole('button', {name:localizedLabel, exact:true});
  await expect(localizedPreview).toBeFocused();
  await page.setViewportSize({width:320,height:780});
  await expect(localizedPreview).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const size = await localizedPreview.boundingBox();
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(size.x + size.width).toBeLessThanOrEqual(320);
  await page.locator('#weatherHome .weather-home-hours').screenshot({path:testInfo.outputPath('my-sky-preview-shortcut-320-ro.png')});
});

for (const stored of [false, true]) {
  test(`My Sky hides sky preview with ${stored ? 'saved forecasts' : 'missing forecast readings'}`, async ({page}) => {
    const now = Date.parse('2026-10-06T12:30Z');
    const city = {name:'Paris', lat:48.85, lon:2.35, tz:'Europe/Paris', country:'France', country_code:'FR'};
    const weather = body(false, now, 0);
    if (!stored) weather.hourly.weather_code.fill(null);
    await page.clock.setFixedTime(now);
    await page.addInitScript(({city, snapshot}) => {
      localStorage.setItem('duskline-weather-mode', 'my-sky');
      localStorage.setItem('duskline-weather-greeting-city', JSON.stringify(city));
      if (snapshot) localStorage.setItem('duskline-weather-snapshots-v1', JSON.stringify({version:1, packs:[snapshot]}));
    }, {city, snapshot:stored ? {city, weather, fetchedAt:now - 3600000} : null});
    await stubWeather(page);
    await page.route('https://api.open-meteo.com/**', route => {
      if (stored) return route.abort();
      return route.request().url().includes('hourly=') ? route.fulfill({json:weather}) : route.fallback();
    });
    await page.goto('/');
    const home = page.locator('#weatherHome');
    await expect(home.locator('.weather-hourly-item').first()).toBeVisible();
    if (stored) await expect(home).toContainText('Saved hourly forecast');
    await expect(home.getByRole('button', {name:'Sky preview', exact:true})).toHaveCount(0);
    await home.locator('[data-home-open]').click();
    await expect(page.locator('#weatherModules .weather-hourly-item').first()).toBeVisible();
    await expect(page.locator('#weatherModules .wx-preview-open')).toHaveCount(0);
  });
}

test('sky preview follows forecast hours, exports the selected city and restores Now', async ({page}, testInfo) => {
  const now = Date.parse('2026-10-06T12:00Z');
  await page.clock.setFixedTime(now);
  await stubWeather(page);
  await page.route('https://api.open-meteo.com/**', route => {
    if (!route.request().url().includes('hourly=')) return route.fallback();
    const forecast = body(false, now, 0);
    forecast.hourly.weather_code[13] = 75;
    forecast.hourly.temperature_2m[13] = 0;
    return route.fulfill({json:forecast});
  });
  await page.goto('/?city=paris');
  const button = page.locator('.wx-preview-open');
  const hero = page.locator('#weatherDetailHero');
  await expect(button).toBeVisible();
  const observed = await hero.locator('.weather-detail-temp').textContent();
  await button.click();
  const slider = hero.getByRole('slider');
  await expect(slider).toBeFocused();
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /Heavy snow/i);
  await expect(page.locator('#weatherDetailSky')).toHaveClass(/wx-sky--snow/);
  await expect(hero.locator('.weather-detail-temp')).not.toHaveText(observed);
  const save = hero.locator('[data-postcard]');
  await expect(async () => {
    await save.focus();
    await expect(save).toBeFocused({timeout:500});
  }).toPass({timeout:5000});
  await page.evaluate(() => window.refreshWeatherUi({force:true}));
  await expect(save).toBeFocused();
  await expect(slider).toHaveAttribute('aria-valuetext', /Heavy snow/i);
  await save.press('Enter');
  await expect(page.locator('[data-share=image]')).toBeEnabled();
  await page.evaluate(() => window.refreshWeatherUi({force:true}));
  await page.keyboard.press('Escape');
  await expect(save).toBeFocused();
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', {value:() => false}));
  await save.click();
  if (testInfo.project.use.hasTouch) {
    await page.locator('[data-share=image]').click();
    await expect(page.locator('.wx-share-preview')).toHaveAttribute('alt', /Paris, (?:0°C|32°F), Heavy snow/i);
    await page.locator('#weatherSheetClose').click();
  } else {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-share=image]').click()]);
    expect(download.suggestedFilename()).toBe('duskline-Paris.png');
  }
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await hero.locator('[data-current]').click();
  await expect(hero.locator('.weather-detail-temp')).toHaveText(observed);
  const jump = hero.locator('.wx-preview-events button').first();
  await jump.click();
  await expect(jump).toHaveAttribute('aria-pressed', 'true');
  await expect(jump).toHaveCSS('background-color', 'rgb(171, 223, 255)');
  await slider.press('End');
  await expect.poll(() => page.locator('[data-preview-hour]').evaluate(item => {
    const cell = item.getBoundingClientRect();
    const strip = item.closest('.weather-hourly').getBoundingClientRect();
    return cell.left >= strip.left - 1 && cell.right <= strip.right + 1;
  })).toBe(true);
  await expect(slider).toBeFocused();
  await slider.press('Escape');
  await expect(button).toBeFocused();
  await expect(slider).toHaveCount(0);
  await page.locator('[data-sheet="sun"]').click();
  await expect(page.locator('.wx-astronomy')).toContainText('Next full moon');
  await expect(page.locator('.wx-lunar-disc')).toBeVisible();
});

test('map rebases a cached grid at the hour even if the next request fails', async ({page,browserName}) => {
  test.skip(browserName === 'firefox', noWebGLReason);
  await instrumentMap(page);
  await page.clock.install({time:new Date('2026-11-19T07:50Z')});
  await page.route('**/api/map-tiles/v1/manifest.json', route => route.fulfill({status:503}));
  let requests = 0;
  await page.route('https://api.open-meteo.com/**',route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('cell_selection') !== 'nearest') return route.fallback();
    if (++requests > 1) return route.fulfill({status:503});
    const time = [7,8,9].map(h => '2026-11-19T0'+h+':00');
    const json = params.get('latitude').split(',').map(() => ({hourly:{time,temperature_2m:[1,10,13]}}));
    return route.fulfill({json});
  });
  await page.goto('/');
  await page.locator('#weatherMapOpen').click();
  const output = page.locator('#weatherMapTimeOutput');
  await expect(output).toHaveText(/Now.*7:00.*UTC/);
  await expect.poll(()=>page.evaluate(()=>window.__rasterUploads?.length || 0)).toBeGreaterThan(0);
  const uploads = await page.evaluate(()=>window.__rasterUploads.length);
  await page.clock.fastForward(601000);
  await expect.poll(()=>requests).toBeGreaterThan(1);
  await expect(output).toHaveText(/Now.*8:00.*UTC/);
  await expect.poll(()=>page.evaluate(()=>window.__rasterUploads.length)).toBeGreaterThan(uploads);
});
