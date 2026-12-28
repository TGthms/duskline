const { test, expect } = require('@playwright/test');
const {attemptUserScroll,prepareAppearance,changeAppearance,changeLanguage}=require('./browser-actions');


test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__duskline_test_storage_cleared')) {
      localStorage.clear();
      sessionStorage.setItem('__duskline_test_storage_cleared', '1');
    }
  });
  // Keep browser checks independent of Google Fonts availability; a focused regression
  // below supplies a controllably delayed font face for the cold-load greeting.
  await page.route(/fonts\.googleapis\.com/, route => route.fulfill({
    status: 200, contentType: 'text/css', body: ''
  }));
  await page.route(/api\.weather\.gov|api\.open-meteo\.com|air-quality-api\.open-meteo\.com|geocoding-api\.open-meteo\.com/, async route => {
    const url = route.request().url();
    if (url.includes('geocoding')) return route.fulfill({ json: { results: [{ name: 'Boston', latitude: 42.36, longitude: -71.06, admin1: 'Massachusetts', country: 'United States', country_code: 'US', timezone: 'America/New_York' }] } });
    if (url.includes('alerts')) return route.fulfill({ json: { features: [] } });
    if (url.includes('points')) return route.fulfill({ json: { properties: { gridId: 'OKX', gridX: 33, gridY: 37, timeZone: 'America/New_York', forecast: 'https://api.weather.gov/gridpoints/OKX/33,37/forecast', forecastHourly: 'https://api.weather.gov/gridpoints/OKX/33,37/forecast/hourly' } } });
    if (url.includes('air-quality')) return route.fulfill({ json: { current: { us_aqi: 42, pm2_5: 8, pm10: 12, european_aqi: 30 } } });
    const now = Date.now();
    // Provider responses include elapsed hours of the current local calendar day.
    const times = Array.from({ length: 72 }, (_, i) => new Date(now + (i - 24) * 3600000).toISOString());
    const days = Array.from({ length: 11 }, (_, i) => {
      const d = new Date(now + (i - 1) * 86400000);
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(d);
    });
    return route.fulfill({ json: { latitude: 42.36, longitude: -71.06, timezone: 'America/New_York', current: { time: new Date(now).toISOString(), temperature_2m: 22, apparent_temperature: 21, relative_humidity_2m: 55, weather_code: 2, wind_speed_10m: 3.5, wind_direction_10m: 220, surface_pressure: 1012, visibility: 10000, precipitation: 0 }, hourly: { time: times, temperature_2m: times.map(() => 22), apparent_temperature: times.map(() => 21), weather_code: times.map(() => 2), precipitation_probability: times.map(() => 10), precipitation: times.map(() => 0), wind_speed_10m: times.map(() => 3), wind_direction_10m: times.map(() => 200), relative_humidity_2m: times.map(() => 50), surface_pressure: times.map(() => 1012), uv_index: times.map(() => 3) }, daily: { time: days, weather_code: days.map(() => 2), temperature_2m_max: days.map(() => 26), temperature_2m_min: days.map(() => 14), sunrise: days.map((d) => d + 'T06:16:00'), sunset: days.map((d) => d + 'T19:24:00'), uv_index_max: days.map(() => 6), precipitation_sum: days.map(() => 0), precipitation_probability_max: days.map(() => 20) } } });
  });
  await page.route(/api\.bigdatacloud\.net/, route => route.fulfill({
    json: { locality: 'Portland', principalSubdivision: 'Oregon', countryName: 'United States', countryCode: 'US' }
  }));
  await page.route(/\/api\/international-alerts(?:\?|$)/, route => route.fulfill({
    json: { availability: 'available', provider: 'IFRC Alert Hub', country: 'Japan', alerts: [], truncated: false, fetchedAt: Date.now() }
  }));
});

test('installed app icons fill their canvas without a white inset frame', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const icons = await page.evaluate(async () => {
    const manifest = await fetch('/manifest.webmanifest').then((response) => response.json());
    const appleTouchIcon = document.querySelector('link[rel="apple-touch-icon"]').href;
    const sources = [...new Set([
      ...manifest.icons
        .filter((icon) => icon.type === 'image/png')
        .map((icon) => new URL(icon.src, location.href).href),
      appleTouchIcon
    ])];

    return Promise.all(sources.map(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const edgePoints = [
        [0, 0], [canvas.width >> 1, 0], [canvas.width - 1, 0],
        [0, canvas.height >> 1], [canvas.width - 1, canvas.height >> 1],
        [0, canvas.height - 1], [canvas.width >> 1, canvas.height - 1], [canvas.width - 1, canvas.height - 1]
      ];
      const pixels = edgePoints.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
      return {
        src,
        hasWhiteEdge: pixels.some(([red, green, blue, alpha]) => red > 244 && green > 244 && blue > 244 && alpha > 244),
        transparentEdge: pixels.some(([, , , alpha]) => alpha < 250)
      };
    }));
  });

  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    'assets/duskline-icon-maskable-192.png'
  );
  expect(icons.length).toBeGreaterThan(0);
  for (const icon of icons) {
    expect(icon.hasWhiteEdge, icon.src).toBe(false);
    expect(icon.transparentEdge, icon.src).toBe(false);
  }
});

test('search combobox has an accessible name', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherSearch')).toHaveAttribute('aria-labelledby', 'weatherSearchLabel');
  await expect(page.locator('#weatherError')).toHaveAttribute('role', 'alert');
});

test('detail storm effects release completed flashes and stop when detail closes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('duskline-motion', 'full'));
  await page.goto('/?city=paris');
  await expect(page.locator('.weather-hourly-item').first()).toBeVisible();
  await page.clock.install();
  const fx = page.locator('#weatherDetailFx');
  await page.evaluate(() => {
    const api = window.DusklineWeather.factories.sky({motionLevel: () => 'full'});
    api.paintSkyMode(document.getElementById('weatherDetailSky'), 95, new Date().toISOString(), {hour:12});
  });
  await page.clock.fastForward(9200);
  await expect.poll(() => fx.evaluate(el => {
    const storm = el._wxStorm;
    return {
      scheduled: !!storm?.next,
      finished: storm?.exposure === null && storm?.channel === null,
      bolt: !!el.querySelector('.wx-lightning-bolt')
    };
  })).toEqual({scheduled:true, finished:true, bolt:false});
  await page.locator('#weatherDetailBack').click();
  await expect.poll(() => fx.evaluate(el => !!el._wxStorm)).toBe(false);
  await page.clock.fastForward(35000);
  expect(await fx.locator('.wx-lightning.is-exposed').count()).toBe(0);
});

test('loads the branded weather shell and all locales', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/duskline/);
  await expect(page.locator('#weatherSearch')).toBeVisible();
  await expect(page.locator('#dusklineLanguage option')).toHaveCount(30);
  await changeLanguage(page,'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('a chosen My Sky city becomes the personal place and survives reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });

  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherMySkyEmpty')).toBeVisible();
  await page.locator('#weatherMySkySearch').click();
  await expect(page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#weatherSearch').fill('Boston');
  const cityOption = page.getByRole('gridcell', { name: 'Boston Massachusetts, United States' });
  await expect(cityOption).toBeVisible({ timeout: 10000 });
  await cityOption.click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailBack').click();

  await expect(page.locator('#weatherHome')).toBeVisible();
  await expect(page.locator('#weatherHome')).toContainText('Boston');
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Boston/);

  await page.reload();
  await expect(page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#weatherHome')).toContainText('Boston', { timeout: 15000 });
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Boston/);
});

test('a successful location fix opens My Sky and shows the user’s place', async ({ page }) => {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 45.5152, longitude: -122.6784 });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });

  await page.locator('#weatherLocate').click();
  await expect(page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#weatherHome')).toContainText('Portland', { timeout: 20000 });
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Portland/, { timeout: 15000 });
});

test('Traditional Chinese keeps a known city name out of Simplified script', async ({ page }) => {
  await page.goto('/');
  await changeLanguage(page,'zh-TW');
  await page.evaluate(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name: '旧金山', admin1: 'California', lat: 37.7749, lon: -122.4194,
      tz: 'America/Los_Angeles', country: 'United States', country_code: 'US',
      names: { en: '旧金山', 'zh-TW': '旧金山' }
    }));
  });
  await page.reload();
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /San Francisco/, { timeout: 15000 });
  await expect(page.locator('#weatherHome')).toContainText('局部多雲', { timeout: 15000 });
});

test('My Sky does not surface a daytime UV warning at night', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    const now = new NativeDate();
    const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23'
    }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
    const asUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
    const zoneOffset = asUtc - now.getTime();
    const frozenTime = Date.UTC(values.year, values.month - 1, values.day, 2, 0, 0) - zoneOffset;
    class FrozenDate extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [frozenTime])); }
      static now() { return frozenTime; }
    }
    window.Date = FrozenDate;
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-myloc', JSON.stringify({
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.06,
      tz: 'America/New_York', country: 'United States', country_code: 'US',
      isMyLocation: true, locatedAt: frozenTime
    }));
  });
  await page.goto('/');
  await expect(page.locator('#weatherHome')).toContainText('Boston', { timeout: 15000 });
  const locationRow = page.locator('#weatherHome');
  await expect(locationRow.locator('.weather-home-temperature')).toBeVisible({timeout:20000});
  await expect(locationRow.locator('.weather-home-temperature')).not.toHaveText('—');
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Good night.*Boston/, { timeout: 20000 });
  await expect(page.locator('#weatherHome .weather-home-insight')).toContainText('Tomorrow:');
  await expect(page.locator('#weatherHome')).not.toContainText(/\bUV\b|sun protection/i);
});

test('Change My Sky city follows My Location by default, can use a saved city, and persists', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-myloc', JSON.stringify({
      name: 'Portland', admin1: 'Oregon', lat: 45.52, lon: -122.68,
      country: 'United States', country_code: 'US', isMyLocation: true, locatedAt: Date.now()
    }));
    // A chosen fallback may be the same point as the device fix; it must keep
    // the distinct My Location label in the picker rather than being promoted.
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name: 'Portland', admin1: 'Oregon', lat: 45.52, lon: -122.68,
      country: 'United States', country_code: 'US'
    }));
    localStorage.setItem('duskline-weather-favorites', JSON.stringify([{
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.06,
      country: 'United States', country_code: 'US'
    }]));
  });
  await page.reload();
  await expect(page.locator('#weatherGreetingPlace')).toBeVisible();
  await expect(page.locator('#weatherGreetingPlace')).toHaveText('Change My Sky city');
  await expect(page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Portland/, { timeout: 15000 });

  await page.locator('#weatherGreetingPlace').click();
  const locationRadio = page.getByRole('radio', { name: /Portland, My location/i });
  const bostonRadio = page.getByRole('radio', { name: /Boston, Massachusetts, United States/i });
  await expect(locationRadio).toHaveAttribute('aria-checked', 'true');
  await expect(bostonRadio).toHaveAttribute('aria-checked', 'false');
  await bostonRadio.click();
  await expect(page.locator('#weatherGreeting')).toHaveAttribute('aria-label', /Boston/, { timeout: 10000 });

  await page.locator('[data-weather-mode="horizon"]').click();
  await expect(page.locator('#weatherGreetingPlace')).toBeHidden();
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherGreetingPlace')).toBeVisible();
  await page.reload();
  await page.locator('#weatherGreetingPlace').click();
  await expect(page.getByRole('radio', { name: /Boston, Massachusetts, United States/i })).toHaveAttribute('aria-checked', 'true');
});

test('greetings stay stable on refresh and update on re-entry and mode changes', async ({ page }) => {
  await page.addInitScript(() => {
    let next = Number(sessionStorage.getItem('__duskline_greeting_seed') || '100');
    Object.defineProperty(window.crypto, 'getRandomValues', {
      configurable: true,
      value: array => {
        array[0] = next;
        sessionStorage.setItem('__duskline_greeting_seed', String(++next));
        return array;
      }
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const heading = page.locator('#weatherGreeting');
  const visibleCopy = page.locator('#weatherGreetingText');
  await expect(heading).toHaveAttribute('aria-label', /Good (morning|afternoon|evening|night)/);
  let fullCopy = await heading.getAttribute('aria-label');
  await expect(visibleCopy).toHaveText(fullCopy, { timeout: 5000 });
  const firstCopy = fullCopy;

  await page.locator('#weatherRefresh').click();
  await expect(heading).toHaveAttribute('aria-label', firstCopy);
  fullCopy = await heading.getAttribute('aria-label');
  await expect(visibleCopy).toHaveText(fullCopy, { timeout: 5000 });
  const refreshedCopy = fullCopy;

  await page.reload();
  await expect(heading).toHaveAttribute('aria-label', /Good (morning|afternoon|evening|night)/);
  fullCopy = await heading.getAttribute('aria-label');
  expect(fullCopy).not.toBe(refreshedCopy);
  await expect(visibleCopy).toHaveText(fullCopy, { timeout: 5000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const reenteredCopy = fullCopy;
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(heading).not.toHaveAttribute('aria-label', reenteredCopy);
  const mySkyCopy = await heading.getAttribute('aria-label');
  await expect(visibleCopy).toHaveText(mySkyCopy, { timeout: 5000 });

  await page.locator('[data-weather-mode="horizon"]').click();
  await expect(heading).not.toHaveAttribute('aria-label', mySkyCopy);
  fullCopy = await heading.getAttribute('aria-label');
  await expect(visibleCopy).toHaveText(fullCopy, { timeout: 5000 });
});

test('greeting stays complete when changing modes, languages, and viewport size', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-motion', 'full');
  });
  await page.goto('/');
  const heading = page.locator('#weatherGreeting');
  const visibleCopy = page.locator('#weatherGreetingText');
  const checkLayout = async () => {
    await expect(heading).toHaveAccessibleName(await visibleCopy.textContent());
    await expect.poll(() => heading.evaluate(element => {
      const copy = element.querySelector('#weatherGreetingText');
      return {
        singleTextNode: copy.childNodes.length === 1 && copy.firstChild.nodeType === Node.TEXT_NODE,
        fitsWidth: copy.scrollWidth <= element.clientWidth + 1,
        fitsHeight: copy.scrollHeight <= element.clientHeight + 1
      };
    })).toEqual({ singleTextNode: true, fitsWidth: true, fitsHeight: true });
  };
  await expect(heading).toHaveAccessibleName(/choose a city/i);
  await checkLayout();
  await page.locator('[data-weather-mode="horizon"]').click();
  await expect(heading).toHaveAccessibleName(/^Good (morning|afternoon|evening|night)/);
  await checkLayout();
  await changeLanguage(page, 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(heading).toHaveAccessibleName(/[\u0600-\u06ff]/);
  await checkLayout();
  await changeLanguage(page, 'ja');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(heading).toHaveAccessibleName(/[\u3040-\u30ff\u4e00-\u9fff]/);
  await checkLayout();
  await page.setViewportSize({ width: 1280, height: 844 });
  await checkLayout();
});

test('the first greeting is visible before and after a delayed web font loads', async ({ page }) => {
  let releaseFont;
  const fontGate = new Promise(resolve => { releaseFont = resolve; });
  let fontRequested = false;
  await page.route('**/assets/fonts/public-sans-latin.woff2', async route => {
    fontRequested = true;
    await fontGate;
    await route.fulfill({ path: 'assets/fonts/public-sans-latin.woff2', contentType: 'font/woff2' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('duskline-motion', 'full');
  });
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  const heading = page.locator('#weatherGreeting');
  const visibleCopy = page.locator('#weatherGreetingText');
  await expect.poll(() => fontRequested).toBe(true);
  await expect(heading).toHaveAccessibleName(/^Good (morning|afternoon|evening|night)/);
  const sentence = await visibleCopy.textContent();
  await expect(heading).toHaveAccessibleName(sentence);
  await expect(visibleCopy).toHaveCSS('opacity', '1');
  await expect(visibleCopy).toBeVisible();
  const layout = () => heading.evaluate(node => {
    const { x, y, width } = node.getBoundingClientRect();
    const copy = node.querySelector('#weatherGreetingText');
    const fits = copy.scrollWidth <= node.clientWidth + 1 && copy.scrollHeight <= node.clientHeight + 1;
    const searchTop = document.querySelector('#weatherSearch').getBoundingClientRect().top;
    return { x, y, width, fits, overlapsSearch: node.getBoundingClientRect().bottom > searchTop };
  });
  const before = await layout();
  expect(before).toMatchObject({ fits: true, overlapsSearch: false });

  releaseFont();
  const loadedFonts = await page.evaluate(async () => {
    const faces = await document.fonts.load('400 24px "Public Sans"', 'A');
    return faces.map(face => face.status);
  });
  expect(loadedFonts).toEqual(['loaded']);
  await page.evaluate(() => document.fonts.ready);
  await expect(heading).toHaveAccessibleName(sentence);
  await expect(visibleCopy).toHaveText(sentence);
  await expect(visibleCopy).toBeVisible();
  // The real face may wrap at a different word while keeping the heading in flow.
  await expect.poll(layout).toEqual(before);
});

test('long list location names stay on one line and keep high/low visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const row = page.locator('#weatherList .weather-row').first();
  await expect(row).toBeVisible({ timeout: 15000 });
  // Wait for the real row (loading placeholders are replaced when weather arrives)
  // before mutating it, then read all geometry in one page task to avoid a refresh
  // detaching one of the queried elements between boundingBox calls.
  await expect(row.locator('.weather-row-hl')).toBeVisible({ timeout: 15000 });
  const layout = await page.evaluate(async () => {
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let previous = null;
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline) {
      await nextFrame();
      const el = document.querySelector('#weatherList .weather-row');
      if (!el || el !== previous || !el.querySelector('.weather-row-hl')) {
        previous = el;
        continue;
      }
      const name = el.querySelector('.weather-row-city-name');
      const meta = el.querySelector('.weather-row-meta');
      if (!name || !meta) return null;
      // The same rendered row survived two frames, so the measurement is based
      // on the settled row rather than a loading node that is about to be replaced.
      name.textContent = 'Livermore-Pleasanton';
      meta.textContent = '3:29 PM · California, United States of America';
      const box = (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
      };
      return {
        row: box(el),
        city: box(el.querySelector('.weather-row-city')),
        name: box(name),
        temp: box(el.querySelector('.weather-row-temp')),
        highLow: box(el.querySelector('.weather-row-hl')),
        nameText: name.textContent
      };
    }
    return null;
  });
  expect(layout).not.toBeNull();
  expect(layout.nameText).toBe('Livermore-Pleasanton');
  expect(layout.name.height).toBeLessThan(36);
  expect(layout.city.right).toBeLessThanOrEqual(layout.temp.x + 2);
  expect(layout.highLow.bottom).toBeLessThanOrEqual(layout.row.bottom + 1);
});

test('weather loading uses a sliding bar, not dashes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });

  const appJs = await page.request.get('/src/js/features/weather/app.js');
  expect(appJs.ok()).toBeTruthy();
  const src = await appJs.text();
  expect(src).toMatch(/weather-row-temp--loading[\s\S]*?class="loader"/);
  expect(src).not.toMatch(/weather-row-temp--loading[^>]*>--</);
  expect(src).toMatch(/openDetailLoading[\s\S]*?class="loader"/);

  // Measure CSS on a probe outside the list — live rows are replaced on refresh.
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'wx-loader-probe';
    host.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;';
    host.innerHTML = '<div class="weather-row-temp weather-row-temp--loading"><span class="loader" aria-hidden="true"></span></div>';
    document.body.appendChild(host);
  });
  const loader = page.locator('#wx-loader-probe .loader');
  await expect(loader).toBeVisible();
  const box = await loader.boundingBox();
  expect(box.width).toBeGreaterThan(80);
  expect(box.height).toBeGreaterThan(3);
  expect(box.height).toBeLessThan(16);
});

test('renders mocked weather and opens detail', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/);
});

// Each boundary opens a fresh forecast. Keep each band's page loads within its own test budget.
for (const [label, range, values] of [
  ['Good', '0–50', [0, 50]],
  ['Moderate', '51–100', [51, 100]],
  ['Unhealthy for Sensitive Groups', '101–150', [101, 150]],
  ['Unhealthy', '151–200', [151, 200]],
  ['Very unhealthy', '201–300', [201, 300]],
  ['Hazardous', '301+', [301]]
]) {
  test(`U.S. AQI detail follows the ${label} boundaries (${range})`, async ({ page }) => {
    for (const value of values) {
      await page.route(/air-quality-api\.open-meteo\.com/, route => route.fulfill({
        json: { current: { us_aqi: value, pm2_5: 8.2, pm10: 12.1, european_aqi: 34 } }
      }));
      await page.goto('/?city=nyc');
      await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
      const tile = page.locator('#weatherModules [data-sheet="aqi"]');
      const glyph = '#duskline-aqi-' + (value <= 50 ? 'low' : value <= 100 ? 'medium' : 'high');
      await expect(tile.locator('use')).toHaveAttribute('href', glyph);
      await tile.click();
      await expect(page.locator('#weatherSheetPanel .wx-sheet-icon use')).toHaveAttribute('href', glyph);
      const sheet = page.locator('#weatherSheetBody');
      await expect(sheet).toContainText(label);
      await expect(sheet).toContainText(range);
      if (value === 151) {
        await expect(sheet).toContainText('Some members of the general public may experience health effects; members of sensitive groups may experience more serious health effects.');
      }
    }
  });
}

test('U.S. cities use U.S. AQI and load the 24-hour outlook on demand', async ({ page }) => {
  let detailUrl = '';
  let releaseAir;
  await page.route(/air-quality-api\.open-meteo\.com/, async route => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('hourly')) {
      return route.fulfill({ json: { current: { us_aqi: 45, european_aqi: 67, pm2_5: 12, pm10: 20 } } });
    }
    detailUrl = route.request().url();
    await new Promise(resolve => {releaseAir=resolve;});
    const times = Array.from({ length: 24 }, (_, i) => new Date(Date.now() + i * 3600000).toISOString());
    return route.fulfill({ json: {
      current: {
        us_aqi: 45, european_aqi: 67, pm2_5: 12, pm10: 20,
        us_aqi_pm2_5: 45, european_aqi_pm2_5: 67
      },
      hourly: { time: times, us_aqi: times.map(() => 45), european_aqi: times.map((_, i) => 60 + i) }
    } });
  });

  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherModules [data-sheet="aqi"]')).toContainText('US AQI');
  expect(detailUrl).toBe('', 'hourly air data should stay out of the initial city-list request');

  await page.locator('#weatherModules [data-sheet="aqi"]').click();
  const sheet = page.locator('#weatherSheetBody');
  await expect(sheet.locator('#wxAqiScale')).toHaveCount(0);
  await expect(sheet.locator('#wxAqiOutlook[aria-busy="true"]')).toBeVisible();
  releaseAir();
  await expect(sheet.locator('#wxAqiOutlook .wx-aqi-outlook-item')).toHaveCount(8);
  expect(detailUrl).toContain('forecast_hours=24');
  expect(new URL(detailUrl).searchParams.get('hourly')).toBe('us_aqi,european_aqi');

  await expect(sheet.locator('.wx-aqi-readout')).toHaveText('45');
  await expect(sheet.locator('.weather-chart-sub')).toContainText('Good · 0–50');
  await expect(sheet.locator('.wx-air-main')).toContainText('PM₂.₅');
  await expect(page.locator('#weatherModules [data-sheet="aqi"]')).toContainText('US AQI');
});

test('EU cities use European AQI automatically without showing a scale switcher', async ({ page }) => {
  await page.goto('/?city=paris');
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const aqiTile = page.locator('#weatherModules [data-sheet="aqi"]');
  await expect(aqiTile).toContainText('European AQI');
  await expect(aqiTile).toContainText('Fair');

  await aqiTile.click();
  const sheet = page.locator('#weatherSheetBody');
  await expect(sheet.locator('#wxAqiScale')).toHaveCount(0);
  await expect(sheet.locator('.wx-aqi-readout')).toHaveText('30');
  await expect(sheet.locator('.weather-chart-sub')).toContainText('Fair · 21–40');
  await expect(sheet.locator('.wx-sheet-about')).toContainText('European AQI');
});

test('selects Portuguese Brazil and Traditional Chinese', async ({ page }) => {
  await page.goto('/');
  await changeLanguage(page,'pt-BR');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await changeLanguage(page,'zh-TW');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

const weatherFlowLocales = ['en','es','fr','de','it','pt-BR','pt-PT','nl','da','sv','nb','fi','pl','cs','hu','ro','el','tr','ru','uk','ar','he','hi','th','vi','id','ja','ko','zh','zh-TW'];
for (let start=0;start<weatherFlowLocales.length;start+=5) {
const locales=weatherFlowLocales.slice(start,start+5);
test('all languages render the full weather flow, detail sheets, charts, units, and RTL layout: '+locales.join(', ')+' @localeAll', async ({ page },testInfo) => {
  test.skip(testInfo.project.name!=='chromium','Complete locale journeys run once; representative locale layouts run across engines.');
  test.setTimeout(300000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => {
    const city = {
      name: 'Boston', admin1: 'Massachusetts', lat: 42.36, lon: -71.059,
      tz: 'America/New_York', country: 'United States', country_code: 'US'
    };
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify(city));
  });
  await page.reload();
  await expect(page.locator('#weatherHome')).toBeVisible({ timeout: 15000 });

  const sheets = ['aqi','feels','humidity','wind','uv','vis','pressure','precip','sun','conditions'];
  let detailedAqiRequests = 0;
  page.on('request', request => {
    const url = request.url();
    if (url.includes('air-quality-api.open-meteo.com') && url.includes('us_aqi_pm2_5')) detailedAqiRequests++;
  });

  for (const locale of locales) {
    await changeLanguage(page,locale);
    await expect(page.locator('html')).toHaveAttribute('data-lang', locale);
    await page.locator('[data-weather-mode="horizon"]').click();
    await expect(page.locator('#weatherModeSwitch [data-weather-mode="horizon"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-weather-mode="my-sky"]').click();
    await expect(page.locator('#weatherModeSwitch [data-weather-mode="my-sky"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#weatherGreetingPlace')).toBeVisible();

    const view = await page.evaluate(() => ({
      direction: document.documentElement.dir,
      overflow: document.documentElement.scrollWidth > innerWidth,
      toolbarOverflow: document.querySelector('.weather-toolbar').scrollWidth > document.querySelector('.weather-toolbar').clientWidth,
      greeting: document.querySelector('#weatherGreeting').getAttribute('aria-label') || '',
      weatherCondition: document.querySelector('#weatherHome .weather-home-condition')?.innerText.trim() || '',
      text: [
        document.querySelector('#weatherSearch').getAttribute('placeholder'),
        document.querySelector('#weatherModeSwitch').getAttribute('aria-label'),
        document.querySelector('#weatherLocate').getAttribute('aria-label'),
        document.querySelector('#weatherRefresh').getAttribute('aria-label'),
        document.querySelector('#weatherGreetingPlace').textContent.trim()
      ].join(' '),
      rawKeys: Array.from(document.querySelectorAll('body *')).filter(el => el.children.length === 0)
        .map(el => el.textContent.trim()).filter(text => /^(weather|settings|region|legal)\./.test(text))
    }));
    expect(view.overflow, locale + ' page overflow').toBe(false);
    expect(view.toolbarOverflow, locale + ' toolbar overflow').toBe(false);
    expect(view.direction, locale + ' direction').toBe(locale === 'ar' || locale === 'he' ? 'rtl' : 'ltr');
    expect(view.greeting, locale + ' greeting').not.toMatch(/^weather\./);
    expect(view.weatherCondition, locale + ' weather condition label').not.toBe('');
    expect(view.rawKeys, locale + ' raw translation keys').toEqual([]);
    if (locale !== 'en') expect(view.weatherCondition, locale + ' weather condition should be localized').not.toBe('Partly cloudy');
    if (locale === 'zh-TW') expect(view.greeting, 'Traditional Chinese should keep reviewed city names in the right script').toContain('Boston');

    await page.locator('#weatherGreetingPlace').click();
    await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
    await expect(page.locator('#weatherSheetBody [role="radio"]')).toHaveCount(1);
    await expect(page.locator('#weatherSheet .wx-sheet-title')).not.toBeEmpty();
    await page.keyboard.press('Escape');
    await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);

    await page.locator('#weatherUnitsBtn').click();
    await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
    for (const id of ['wxTempUnits','wxDistUnits','wxWindUnits2','wxPrecipUnits2','wxPressUnits2']) {
      await expect(page.locator('#' + id + ' [role="radio"]')).not.toHaveCount(0);
    }
    if (locale === 'en') {
      await page.locator('.weather-settings-units summary').click();
      await page.locator('#wxTempUnits [data-unit="f"]').click();
      await expect(page.locator('#wxTempUnits [data-unit="f"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('#wxUnitsResolvedHint')).toContainText('°F');
      await page.locator('#wxTempUnits [data-unit="auto"]').click();
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);

    await page.locator('#weatherHome [data-home-open]').click();
    await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
    await expect(page.locator('#weatherModules [data-sheet]')).toHaveCount(10);
    for (const key of sheets) {
      await page.locator('#weatherModules [data-sheet="' + key + '"]').click();
      await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
      await expect(page.locator('#weatherSheet .wx-sheet-title')).not.toBeEmpty();
      const sheetBody = page.locator('#weatherSheetBody');
      await expect(sheetBody).toBeVisible();
      await expect(sheetBody).toContainText(/\S/);
      const content = await sheetBody.innerText();
      expect(content.trim().length, locale + ' empty ' + key + ' sheet').toBeGreaterThan(3);
      expect(content, locale + ' untranslated ' + key + ' sheet').not.toMatch(/weather\.[a-z.]+/i);
      const chartCount = await page.locator('#weatherSheetBody .weather-chart').count();
      if (['feels','humidity','wind','uv','pressure','precip','conditions'].includes(key)) {
        expect(chartCount, locale + ' missing ' + key + ' chart').toBeGreaterThan(0);
      }
      if (key === 'sun') await expect(page.locator('#weatherSheetBody .weather-sun-day .wx-sun-line')).toHaveCount(1);
      const invalidSvgPaths = await page.locator('#weatherSheetBody svg path').evaluateAll(paths =>
        paths.map(path => path.getAttribute('d') || '').filter(d => /NaN|undefined/.test(d))
      );
      expect(invalidSvgPaths, locale + ' invalid ' + key + ' chart geometry').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
    }
    await page.locator('#weatherDetailBack').click();
    await expect(page.locator('#weatherDetail')).not.toHaveClass(/open/);
  }
  expect(detailedAqiRequests, 'AQI detail fetch should be cached even where optional fields are unavailable').toBe(1);
});
}

test('privacy page uses the home language picker and full translations', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.locator('#dusklineLanguage option')).toHaveCount(30);
  await expect(page.locator('[data-i18n="legal.privacy.title"]')).toHaveText('Privacy Policy');
  await changeLanguage(page,'fr');
  await expect(page.locator('[data-i18n="legal.privacy.title"]')).toHaveText('Politique de confidentialité');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-FR');
  await expect(page.locator('[data-i18n="legal.privacy.p1"]')).toContainText('sans compte');
  await expect(page.locator('[data-i18n="legal.privacy.push"]')).toContainText('90 jours');
  await expect(page.locator('[data-legal="english-note"]')).toHaveCount(0);
  await changeLanguage(page,'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('[data-i18n="legal.privacy.title"]')).toHaveText('سياسة الخصوصية');
});

test('terms page translates body copy for every picker language @localeAll', async ({ page },testInfo) => {
  test.skip(testInfo.project.name!=='chromium','All-language legal coverage runs in Chromium.');
  await page.goto('/terms.html');
  await expect(page.locator('#dusklineLanguage option')).toHaveCount(30);
  const codes = await page.locator('#dusklineLanguage option').evaluateAll((opts) => opts.map((el) => el.value));
  let prevTitle = '';
  for (const code of codes) {
    const packWait = page.waitForResponse((res) => res.url().includes('/legal/packs/' + encodeURIComponent(code) + '.json') && res.ok(), { timeout: 8000 }).catch(() => null);
    await changeLanguage(page,code);
    if (code !== 'en') await packWait;
    await expect(page.locator('html')).toHaveAttribute('data-lang',code);
    if (prevTitle && code !== 'en') await expect(page.locator('[data-i18n="legal.terms.title"]')).not.toHaveText(prevTitle);
    const title = (await page.locator('[data-i18n="legal.terms.title"]').textContent() || '').trim();
    const body = (await page.locator('[data-i18n="legal.terms.p1"]').textContent() || '').trim();
    expect(title, `terms title empty for ${code}`).not.toBe('');
    expect(body, `terms body empty for ${code}`).not.toBe('');
    if (prevTitle && code !== 'en') expect(title, `terms title unchanged for ${code}`).not.toBe(prevTitle);
    prevTitle = title;
  }
  await changeLanguage(page,'ja');
  await expect(page.locator('[data-i18n="legal.terms.title"]')).toHaveText('利用規約');
});

test('weather unit choices persist and carry into their detail sheets @core', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherUnitsBtn').click();

  const preferences = [
    ['wxTempUnits', 'f'], ['wxDistUnits', 'mi'], ['wxWindUnits2', 'kn'],
    ['wxPrecipUnits2', 'cm'], ['wxPressUnits2', 'kPa']
  ];
  await page.locator('.weather-settings-units summary').click();
  for (const [id, unit] of preferences) {
    const choice = page.locator('#' + id + ' [data-unit="' + unit + '"]');
    await choice.click();
    await expect(choice).toHaveAttribute('aria-checked', 'true');
  }
  const selectedKnots = page.locator('#wxWindUnits2 [data-unit="kn"]');
  await selectedKnots.focus();
  await selectedKnots.press('ArrowRight');
  await expect(page.locator('#wxWindUnits2 [data-unit="mph"]')).toHaveAttribute('aria-checked', 'true');
  await selectedKnots.click();
  await expect(selectedKnots).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);

  await page.reload();
  await page.locator('#weatherUnitsBtn').click();
  for (const [id, unit] of preferences) {
    await expect(page.locator('#' + id + ' [data-unit="' + unit + '"]')).toHaveAttribute('aria-checked', 'true');
  }
  await page.keyboard.press('Escape');
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);

  for (const [kind, id, unit] of [
    ['feels', 'wxTempUnitsSheet', 'f'], ['wind', 'wxWindUnits', 'kn'],
    ['precip', 'wxPrecipUnits', 'cm'], ['pressure', 'wxPressUnits', 'kPa'],
    ['vis', 'wxVisUnits', 'mi']
  ]) {
    await page.locator('#weatherModules [data-sheet="' + kind + '"]').click();
    await expect(page.locator('#' + id + ' [data-u="' + unit + '"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
  }
});

test('search suggestions are keyboardable @core', async ({ page }) => {
  await page.goto('/');
  const search = page.locator('#weatherSearch');
  await search.fill('Bo');
  await expect(page.locator('#weatherSuggest button[data-place-choice]').first()).toBeVisible({ timeout: 10000 });
  await search.press('ArrowDown');
  await expect(page.locator('#weatherSuggest button[data-place-choice]').first()).toHaveAttribute('aria-selected', 'true');
});

test('non-US featured cities do not call NWS', async ({ page }) => {
  const nws = [];
  page.on('request', (req) => {
    if (req.url().includes('api.weather.gov')) nws.push(req.url());
  });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const tokyoHits = nws.filter((u) => /35\.67|139\.65/.test(u));
  expect(tokyoHits, nws.join('\n')).toEqual([]);
});

test('international detail shows a location-matched official CAP alert and source @core', async ({ page }) => {
  const now = Date.now();
  let capUrl = '';
  let capRegionUrl = '';
  await page.route(/api\.open-meteo\.com\/v1\/forecast(?:\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    const latitudes = (url.searchParams.get('latitude') || '').split(',').map(Number);
    const longitudes = (url.searchParams.get('longitude') || '').split(',').map(Number);
    const time = new Date(now).toISOString();
    const times = Array.from({ length: 24 }, (_, index) => new Date(now + index * 3600000).toISOString());
    const days = Array.from({ length: 10 }, (_, index) => new Date(now + index * 86400000).toISOString().slice(0, 10));
    const makeWeather = (latitude, longitude) => ({
      latitude, longitude, timezone: 'Asia/Tokyo', current: {
        time, temperature_2m: 22, apparent_temperature: 22, relative_humidity_2m: 55,
        weather_code: 2, wind_speed_10m: 3, wind_gusts_10m: 5, wind_direction_10m: 180,
        surface_pressure: 1012, visibility: 10000, precipitation: 0
      },
      hourly: {
        time: times, temperature_2m: times.map(() => 22), apparent_temperature: times.map(() => 22),
        weather_code: times.map(() => 2), precipitation_probability: times.map(() => 10),
        precipitation: times.map(() => 0), wind_speed_10m: times.map(() => 3),
        wind_gusts_10m: times.map(() => 5), wind_direction_10m: times.map(() => 180),
        relative_humidity_2m: times.map(() => 55), surface_pressure: times.map(() => 1012), uv_index: times.map(() => 2)
      },
      daily: {
        time: days, weather_code: days.map(() => 2), temperature_2m_max: days.map(() => 25),
        temperature_2m_min: days.map(() => 16), sunrise: days.map((day) => day + 'T06:00:00'),
        sunset: days.map((day) => day + 'T18:00:00'), uv_index_max: days.map(() => 4),
        precipitation_sum: days.map(() => 0), precipitation_probability_max: days.map(() => 10),
        wind_gusts_10m_max: days.map(() => 5)
      }
    });
    const locations = latitudes.map((latitude, index) => makeWeather(latitude, longitudes[index]));
    return route.fulfill({ json: locations.length === 1 ? locations[0] : locations });
  });
  const capAlert = (id, sent, event, category, headline, description, severity) => ({
    id: id, capIdentifier: id, sent: sent, providerName: 'IFRC Alert Hub', official: true, rebroadcastable: true,
    event: event, severity: severity, urgency: 'Expected', certainty: 'Likely',
    headline: headline, senderName: 'Japan Meteorological Agency', category: category, categoryDisplay: category,
    description: description, instruction: 'Follow local authority guidance.',
    ends: new Date(now + 4 * 3600000).toISOString(), sourceUrl: 'https://alerts.example.jp/warnings/tokyo',
    areaDesc: 'Tokyo', admin1s: ['Tokyo'],
    areas: [{ areaDesc: 'Tokyo', polygons: [{ valuePolygon: {
      type: 'Polygon', coordinates: [[[139.60, 35.60], [139.90, 35.60], [139.90, 35.80], [139.60, 35.80], [139.60, 35.60]]]
    } }], circles: [] }]
  });
  await page.route(/\/api\/international-alerts(?:\?|$)/, async (route) => {
    const requestUrl = new URL(route.request().url());
    const scoped = requestUrl.searchParams.has('admin1');
    if (requestUrl.searchParams.get('cc') === 'JP') {
      if (scoped) capRegionUrl = requestUrl.href;
      else capUrl = requestUrl.href;
    }
    return route.fulfill({ json: {
      availability: 'available', provider: 'IFRC Alert Hub', country: 'Japan',
      truncated: !scoped, scoped: scoped,
      alerts: scoped
        ? [
          capAlert('wind-latest', new Date(now - 1 * 60000).toISOString(), 'Wind', 'MET', 'Strong Wind Warning for Tokyo', 'Strong winds are expected.', 'Severe'),
          capAlert('heat-latest', new Date(now - 1 * 60000).toISOString(), 'Heat', 'HEALTH', 'Heat Health Warning for Tokyo', 'Take care in the heat.', 'Moderate')
        ]
        : [
          capAlert('wind-older', new Date(now - 5 * 60000).toISOString(), 'Wind', 'MET', 'Strong Wind Warning for Tokyo', 'Strong winds are expected.', 'Severe'),
          capAlert('wind-latest-country', new Date(now - 1 * 60000).toISOString(), 'Wind', 'MET', 'Strong Wind Warning for Tokyo', 'Strong winds are expected.', 'Severe')
        ]
    } });
  });

  await page.goto('/');
  const tokyo = page.locator('#weatherList .weather-row').filter({ hasText: 'Tokyo' }).first();
  await expect(tokyo).toBeVisible({ timeout: 15000 });
  await expect(tokyo.locator('.weather-row-cond')).toBeVisible();
  await expect(tokyo.locator('.weather-row-alert')).toContainText('2 alerts', { timeout: 10000 });
  await tokyo.click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('.weather-alert')).toHaveCount(2);
  expect(new URL(capRegionUrl).searchParams.get('admin1')).toBe('Tokyo');
  expect(new URL(capRegionUrl).searchParams.has('lat')).toBe(false);
  expect(new URL(capRegionUrl).searchParams.has('lon')).toBe(false);
  const warning = page.locator('.weather-alert-title').filter({ hasText: 'Wind' });
  await expect(warning).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.weather-alert-source a').first()).toContainText('IFRC Alert Hub');
  await expect(page.locator('.weather-alert-source').first()).toContainText('Japan Meteorological Agency');
  expect(new URL(capUrl).searchParams.get('cc')).toBe('JP');
  expect(new URL(capUrl).searchParams.has('lat')).toBe(false);
  expect(new URL(capUrl).searchParams.has('lon')).toBe(false);
});

test('NWS outage still renders via Open-Meteo @core', async ({ page }) => {
  await page.route(/api\.weather\.gov/, (route) => route.fulfill({ status: 500, body: 'unavailable' }));
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
});

test('favorite persists across reload @core', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('#weatherDetailFav').click();
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed', 'true');
  const favRaw = await page.evaluate(() => localStorage.getItem('duskline-weather-favorites'));
  expect(favRaw).toBeTruthy();
  await page.addInitScript((raw) => {
    try { localStorage.setItem('duskline-weather-favorites', raw); } catch (e) { /* ignore */ }
  }, favRaw);
  await page.reload();
  await expect(page.locator('#weatherDetailFav')).toHaveAttribute('aria-pressed','true');
  await page.locator('#weatherDetailBack').click();
  await page.locator('[data-weather-mode="my-sky"]').click();
  await expect(page.locator('#weatherHome')).toBeVisible();
});

test('detail sky mounts layered weather ornaments', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('#weatherDetailSky .wx-ornaments')).toBeVisible();
  await expect(page.locator('#weatherDetailSky .wx-fog')).toHaveCount(3);
});

test('city sky follows local daylight and reserves meteors for clear nights with full motion', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.DusklineWeather?.factories.sky);
  const states = await page.evaluate(() => {
    const sky = document.getElementById('weatherDetailSky');
    let motion = 'full';
    const api = window.DusklineWeather.factories.sky({ motionLevel: () => motion });
    function check(code, night) {
      api.applySky(sky, code, null, { hour: 19, night });
      return [sky.classList.contains('wx-sky--night'), sky.hasAttribute('data-meteor')];
    }
    const full = [check(0, true), check(0, false), check(2, true), check(null, true)];
    motion = 'reduced';
    return [...full, check(0, true)];
  });
  expect(states).toEqual([[true,true], [false,false], [true,false], [false,false], [true,false]]);
});

test('city sky retains its scene on scroll and suspends motion while a chart covers it', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => localStorage.setItem('duskline-motion','full'));
  await page.goto('/?city=paris');
  await expect(page.locator('.weather-hourly-item').first()).toBeVisible();
  const sky = page.locator('#weatherDetailSky');
  const fx = page.locator('#weatherDetailFx');
  const detail = page.locator('#weatherDetail');
  const scroll = page.locator('#weatherDetailScroll');
  await sky.evaluate(el => {
    const api = window.DusklineWeather.factories.sky({motionLevel:()=> 'full'});
    api.applySky(el, 0, null, {night:true,usAqi:300,lat:48.85,lon:2.35,at:Date.parse('2026-10-06T22:00Z')});
  });
  await expect(sky).not.toHaveAttribute('data-meteor','');
  await expect(sky.locator('.wx-stars i').first()).toHaveCSS('animation-play-state','running');
  await scroll.evaluate(el => el.scrollTop = 750);
  await expect(detail).toHaveClass(/wx-below-hero/);
  await expect(sky.locator('.wx-stars canvas')).toBeVisible();
  await expect(sky.locator('.wx-stars i').first()).toHaveCSS('animation-play-state','paused');
  await scroll.evaluate(el => el.scrollTop = 0);
  await expect(detail).not.toHaveClass(/wx-below-hero/);
  await sky.evaluate(el => {
    const api = window.DusklineWeather.factories.sky({motionLevel:()=> 'full'});
    api.applySky(el, 95, null, {night:true,windMs:9,windDeg:270});
  });
  const rain = fx.locator('.wx-rain').first();
  await expect(rain).toHaveCSS('animation-play-state','running');
  await page.locator('.weather-hourly-item').first().click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(rain).toHaveCSS('animation-play-state','paused');
  expect(await fx.evaluate(el => !!el._wxStorm?.next)).toBe(false);
  await page.locator('#weatherSheetClose').click();
  await expect(rain).toHaveCSS('animation-play-state','running');
  await expect.poll(() => fx.evaluate(el => !!el._wxStorm?.next)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => new Promise((resolve, reject) => {
        window.shareCalls = (window.shareCalls || 0) + 1;
        window.cancelShare = () => reject(new DOMException('Cancelled', 'AbortError'));
      })
    });
  });
  await page.locator('#weatherDetailShare').click();
  await page.locator('[data-share=link]').click();
  await expect(rain).toHaveCSS('animation-play-state', 'paused');
  expect(await fx.evaluate(el => !!el._wxStorm?.next)).toBe(false);
  await page.locator('[data-share=link]').evaluate(button => button.click());
  expect(await page.evaluate(() => window.shareCalls)).toBe(1);
  await page.evaluate(() => window.cancelShare());
  await expect(rain).toHaveCSS('animation-play-state', 'running');
  await expect.poll(() => fx.evaluate(el => !!el._wxStorm?.next)).toBe(true);
});

test('precipitation survives a refresh, changes depth and releases inactive layers', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('duskline-motion', 'full'));
  await page.goto('/?city=paris');
  await expect(page.locator('.weather-hourly-item').first()).toBeVisible();
  const result = await page.evaluate(async () => {
    const sky = document.getElementById('weatherDetailSky');
    const fx = document.getElementById('weatherDetailFx');
    const api = window.DusklineWeather.factories.sky({ motionLevel: () => 'full' });
    function paint(code, windDeg = 270) {
      api.applySky(sky, code, null, { night: false, windMs: 15, windDeg, seed: 12 });
    }
    async function visibleLayers(selector) {
      const layers = Array.from(fx.querySelectorAll(selector)).filter(el => el.offsetWidth > 0);
      for (const layer of layers) {
        const image = new Image();
        image.src = getComputedStyle(layer).backgroundImage.slice(5, -2);
        await image.decode();
      }
      return layers.length;
    }
    paint(51);
    const drizzle = await visibleLayers('.wx-rain');
    const plane = fx.querySelector('.wx-rain-far');
    const fall = plane.getAnimations()[0];
    paint(65);
    const rain = await visibleLayers('.wx-rain');
    paint(95);
    const continued = !!fall && fx.querySelector('.wx-rain-far').getAnimations()[0] === fall;
    const west = new DOMMatrix(getComputedStyle(plane).transform).c;
    paint(75, 90);
    const snow = await visibleLayers('.wx-snow');
    const fades = document.querySelectorAll('.wx-precip-veil').length;
    const east = new DOMMatrix(getComputedStyle(fx.querySelector('.wx-snow')).transform).c;
    const clearedRain = !fx.querySelector('.wx-rain, .wx-lightning') && !fx._wxStorm;
    paint(0);
    return { drizzle, rain, continued, snow, windReversed: west > 0 && east < 0,
      fades, clearedRain, clearedSnow: !document.querySelector('.wx-precip, .wx-precip-veil') };
  });
  expect(result).toEqual({ drizzle: 2, rain: 3, continued: true, snow: 2,
    windReversed: true, fades: 1, clearedRain: true, clearedSnow: true });
});

test('sun tile is compact on a normal card and rich when wide', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const sun = page.locator('.weather-mod[data-sheet="sun"]');
  await expect(sun).toBeVisible();
  await expect(sun.locator('.wx-sun-tile-compact')).toBeVisible();
  await expect(sun.locator('.wx-sun-tile-wide')).toBeHidden();
  await expect(sun.locator('.weather-mod-label')).toBeVisible();

  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(sun.locator('.wx-sun-tile-wide')).toBeVisible();
  await expect(sun.locator('.wx-sun-tile-compact')).toBeHidden();
  await expect(sun.locator('.weather-sun-arc--tile')).toBeVisible();
  await expect(sun.locator('.wx-sun-tile-stats')).toBeVisible();
});

test('daily forecast is 10 days when the API provides them', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await expect(page.locator('.weather-daily-row')).toHaveCount(10);
  await expect(page.locator('.weather-mod-wide .weather-mod-label').filter({ hasText: /10-Day Forecast/ })).toBeVisible();
});

test('mobile sheet close is top-right and short sheets stay short', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);

  await page.locator('.weather-mod[data-sheet="uv"]').click();
  const sheet = page.locator('#weatherSheet');
  const close = page.locator('#weatherSheetClose');
  const panel = page.locator('#weatherSheetPanel');
  await expect(sheet).toHaveClass(/open/);
  // The enter animation defers `.open` by two frames. Interacting before it settles is not
  // something a person can do, and doing it here is what made this test flaky.
  await expect(sheet).toHaveClass(/is-raised/);
  await expect(close).toBeVisible();
  await expect.poll(async () => {
    const box = await close.boundingBox();
    return box && box.y > 8 && box.y < 400;
  }).toBeTruthy();
  const [closeBox, panelBox] = await Promise.all([close.boundingBox(), panel.boundingBox()]);
  expect(closeBox.x).toBeGreaterThan(panelBox.x + panelBox.width / 2);
  const uvH = panelBox.height;
  expect(uvH).toBeLessThan(page.viewportSize().height * 0.95);

  await close.click();
  await expect(sheet).not.toHaveClass(/open/, { timeout: 4000 });
  // Closed must also mean inert: a sheet left painted-but-inert (or inert-but-open) is the
  // failure mode this guards against, and `.open` alone would not catch it.
  await expect(sheet).toHaveAttribute('aria-hidden', 'true');
  expect(await sheet.evaluate((el) => el.inert)).toBe(true);
  expect(await sheet.evaluate((el) => el.style.pointerEvents)).toBe('none');

  await page.locator('.weather-mod[data-sheet="vis"]').click();
  await expect(sheet).toHaveClass(/open/);
  const visH = (await panel.boundingBox()).height;
  expect(visH).toBeLessThan(uvH);
});

test('French sun-sheet strings are translated', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('duskline-lang', 'fr'));
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  await page.locator('.weather-mod[data-sheet="sun"]').click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(page.locator('#weatherSheetBody')).toContainText(/Premières lueurs|Durée du jour|Lever du soleil/);
  await expect(page.locator('#weatherSheetBody .wx-sheet-about p')).toContainText(/crépuscule civil|bord supérieur/);
  await expect(page.locator('#weatherSheetBody .wx-sheet-about p')).not.toContainText('weather.about');
});

test('hourly forecast tile opens the temperature chart', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#weatherList .weather-row').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#weatherList .weather-row').first().click();
  await expect(page.locator('#weatherDetail')).toHaveClass(/open/);
  const hourly = page.locator('.weather-mod[data-sheet="conditions"]');
  await expect(hourly).toBeVisible();
  await hourly.locator('.weather-hourly-item').first().click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(page.locator('#weatherSheetBody .weather-chart').first()).toBeVisible();
  await expect(page.locator('#weatherSheetBody .wx-sheet-about p')).toContainText(/calendar day|temperature through/i);
  await expect(page.locator('#weatherSheetBody .wx-sheet-about p')).not.toContainText('weather.about');
});
