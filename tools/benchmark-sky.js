'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { expect } = require('@playwright/test');
const { parseArgs } = require('node:util');
const { visualWeather } = require('../e2e/fixtures/visual-weather');

const viewport = { width: 390, height: 844 };
const deviceScaleFactor = 3;
const intervalMs = 100;
// Allow the 1.6-second sky transitions to finish outside the sample windows.
const settleMs = 1800;
const forecastSteps = [
  { hoursAhead: 1, code: 61, precipitation: .3, mode: 'rain' },
  { hoursAhead: 2, code: 65, precipitation: 8, mode: 'rain' },
  { hoursAhead: 3, code: 71, precipitation: .3, mode: 'snow' },
  { hoursAhead: 4, code: 75, precipitation: 3, mode: 'snow' },
  { hoursAhead: 5, code: 0, precipitation: 0, mode: 'night' },
  { hoursAhead: 6, code: 0, precipitation: 0, mode: 'night' },
  { hoursAhead: 12, code: 0, precipitation: 0, mode: 'day' }
];
const scrub = forecastSteps.map(step => step.hoursAhead);

const metrics = {
  TaskDuration: ['mainThreadTaskMs', 1000],
  ScriptDuration: ['scriptMs', 1000],
  RecalcStyleDuration: ['styleMs', 1000],
  LayoutDuration: ['layoutMs', 1000],
  RecalcStyleCount: ['styleRecalculations', 1],
  LayoutCount: ['layouts', 1]
};

async function benchmarkWeather(page, baseURL) {
  // Unhandled requests may only reach the local server. Fixtures take precedence.
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL.origin ? route.continue() : route.abort());
  // Keep the shared rainy Paris fixture. Edit only the selected forecast hours
  // so the live detail and the real slider exercise the normal rendering path.
  await visualWeather({
    clock: page.clock,
    route: (match, handler) => page.route(match, route => {
      if (match !== 'https://api.open-meteo.com/**') return handler(route);
      return handler({
        request: () => route.request(),
        fulfill: ({ json }) => {
          const forecasts = Array.isArray(json) ? json : [json];
          for (const { current, hourly } of forecasts) {
            const currentIndex = hourly.time.indexOf(current.time);
            for (const step of forecastSteps) {
              const index = currentIndex + step.hoursAhead;
              hourly.weather_code[index] = step.code;
              hourly.precipitation[index] = step.precipitation;
              if (step.mode === 'snow') hourly.temperature_2m[index] = -2;
            }
          }
          return route.fulfill({ json });
        }
      });
    })
  }, 'rain');
}

async function browserSample(page, durationMs, steps, recordFrames) {
  return page.evaluate(({ durationMs, intervalMs, steps, recordFrames }) => new Promise(resolve => {
    const slider = document.querySelector('[data-preview-control="slider"]');
    const intervals = [];
    let animationFrame;
    let previousFrame;
    let inputs = 0;
    const start = performance.now();
    // Include release, URL synchronization and the final card transition.
    const end = start + durationMs + (steps.length ? 400 : 0);

    function frame(time) {
      if (previousFrame !== undefined) intervals.push(time - previousFrame);
      previousFrame = time;
      animationFrame = requestAnimationFrame(frame);
    }

    const totalInputs = steps.length ? Math.floor(durationMs / intervalMs) : 0;
    function nextInput() {
      slider.value = String(steps[inputs % steps.length]);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      inputs += 1;
      if (inputs === totalInputs) slider.dispatchEvent(new Event('change', { bubbles: true }));
      schedule();
    }

    function schedule() {
      if (inputs < totalInputs) {
        const due = start + inputs * intervalMs;
        setTimeout(nextInput, Math.max(0, due - performance.now()));
        return;
      }
      setTimeout(() => {
        if (recordFrames) cancelAnimationFrame(animationFrame);
        resolve({ intervals, inputs, elapsedMs: performance.now() - start });
      }, Math.max(0, end - performance.now()));
    }

    if (recordFrames) animationFrame = requestAnimationFrame(frame);
    schedule();
  }), { durationMs, intervalMs, steps, recordFrames });
}

async function readMetrics(session) {
  const { metrics: values } = await session.send('Performance.getMetrics');
  const result = Object.fromEntries(values.map(({ name, value }) => [name, value]));
  for (const name of Object.keys(metrics)) {
    if (!Number.isFinite(result[name])) throw new Error(`Chromium did not report ${name}`);
  }
  return result;
}

function round(value) {
  return Number(value.toFixed(2));
}

function percentile(values, fraction) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

async function sample(page, session, durationMs, steps) {
  const before = await readMetrics(session);
  const main = await browserSample(page, durationMs, steps, false);
  const after = await readMetrics(session);
  const mainThread = Object.fromEntries(Object.entries(metrics).map(([name, [label, scale]]) =>
    [label, round((after[name] - before[name]) * scale)]));

  // Reset to the same starting frame outside each window. The frame probe runs
  // in its own window so its polling overhead stays out of the CDP deltas.
  if (steps.length) {
    await selectStep(page, 0);
    await page.waitForTimeout(settleMs);
  }
  const cadence = await browserSample(page, durationMs, steps, true);
  const { intervals } = cadence;
  if (!intervals.length) throw new Error('No animation-frame intervals sampled');

  return {
    mainThread: { windowMs: round(main.elapsedMs), inputs: main.inputs, ...mainThread },
    cadence: {
      windowMs: round(cadence.elapsedMs),
      inputs: cadence.inputs,
      intervals: intervals.length,
      p50Ms: round(percentile(intervals, .5)),
      p95Ms: round(percentile(intervals, .95)),
      maxMs: round(Math.max(...intervals)),
      gapsOver25Ms: intervals.filter(gap => gap > 25).length
    }
  };
}

async function selectStep(page, step) {
  await page.locator('[data-preview-control="slider"]').evaluate((slider, value) => {
    slider.value = String(value);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, step);
}

async function run(browser, baseURL, durationMs, repeat) {
  const page = await browser.newPage({
    viewport, deviceScaleFactor, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    timezoneId: 'Europe/Paris', locale: 'en-US', reducedMotion: 'no-preference', colorScheme: 'dark'
  });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  try {
    await benchmarkWeather(page, baseURL);
    await page.addInitScript(() => {
      localStorage.setItem('duskline-motion', 'full');
      localStorage.setItem('duskline-lang', 'en');
    });
    const url = new URL('/', baseURL);
    url.search = new URLSearchParams({
      lat: '48.85', lon: '2.35', name: 'Paris', country: 'France', country_code: 'FR', tz: 'Europe/Paris'
    });
    await page.goto(url.href);
    const hero = page.locator('#weatherDetailHero');
    const sky = page.locator('#weatherDetailSky');
    const hourly = page.locator('#weatherModules .weather-hourly-item').first();
    const sheet = page.locator('#weatherSheet');
    await expect(hourly).toBeVisible();
    await expect(hourly).toBeInViewport();
    await expect(hero).toBeInViewport();
    await expect(sky).toHaveClass(/wx-sky--rain/);
    await expect(page.locator('#weatherDetailFx .wx-rain').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable', { timeDomain: 'threadTicks' });

    async function measure(scenario, steps = []) {
      await page.waitForTimeout(settleMs);
      console.log(JSON.stringify({ scenario, repeat, ...await sample(page, session, durationMs, steps) }));
    }

    await measure('visible-rain-detail');
    const scroll = page.locator('#weatherDetailScroll');
    const beforeCover = await scroll.evaluate(el => el.scrollTop);
    await hourly.click();
    await expect(sheet).toBeVisible();
    assert.equal(await scroll.evaluate(el => el.scrollTop), beforeCover, 'Opening the sheet scrolled the underlying detail');
    await measure('rain-detail-behind-hourly-sheet');
    await page.locator('#weatherSheetClose').click();
    await expect(sheet).toBeHidden();

    await page.locator('.wx-preview-open').click();
    const slider = page.locator('[data-preview-control="slider"]');
    await expect(slider).toBeFocused();
    for (const { hoursAhead, mode } of forecastSteps) {
      await selectStep(page, hoursAhead);
      await expect(sky).toHaveClass(new RegExp(`wx-sky--${mode}\\b`));
    }
    for (const [step, kind] of [[2,'rain'],[4,'snow']]) {
      await selectStep(page, step);
      const plane = page.locator('#weatherDetailFx .wx-' + kind).first();
      await expect(plane).toBeVisible();
      await expect(plane).toHaveCSS('animation-play-state', /^running(,\s*running)*$/);
      await expect(plane).not.toHaveCSS('animation-name','none');
      await measure('heavy-' + kind + '-preview-idle');
    }
    await selectStep(page, 5);
    await expect(sky).toHaveClass(/wx-sky--night/);
    await measure('clear-night-preview-idle');
    await selectStep(page, 0);
    await measure('mixed-forecast-preview-scrub', scrub);
    assert.deepEqual(pageErrors, [], 'The page reported uncaught errors');
  } finally {
    await page.close();
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    'base-url': { type: 'string', default: 'http://127.0.0.1:8000' },
    'duration-ms': { type: 'string', default: '2000' },
    repeats: { type: 'string', default: '3' },
    headed: { type: 'boolean', default: false }
  } });
  const baseURL = new URL(values['base-url']);
  const durationMs = Number(values['duration-ms']);
  const repeats = Number(values.repeats);
  if (!Number.isInteger(durationMs) || durationMs < 1000 || !Number.isInteger(repeats) || repeats < 1) {
    throw new Error('Use --duration-ms of at least 1000 and --repeats of at least 1 (integers)');
  }
  const browser = await chromium.launch({ headless: !values.headed });
  try {
    console.log(JSON.stringify({
      baseURL: baseURL.origin, platform: process.platform, architecture: process.arch,
      node: process.version, chromium: browser.version(), headed: values.headed,
      viewport, deviceScaleFactor, durationMs, repeats, settleMs, inputIntervalMs: intervalMs, forecastSteps
    }));
    for (let repeat = 1; repeat <= repeats; repeat++) await run(browser, baseURL, durationMs, repeat);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
