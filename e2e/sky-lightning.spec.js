'use strict';

const { test, expect } = require('@playwright/test');
const { visualWeather } = require('./fixtures/visual-weather');

test.use({ timezoneId: 'Europe/Paris', reducedMotion: 'no-preference' });

test('storm sky varies exposures and stops when covered or motion is reduced', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('duskline-motion', 'full'));
  await visualWeather(page);
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country=France&country_code=FR&tz=Europe%2FParis');
  const hourly = page.locator('.weather-hourly-item').first();
  await expect(hourly).toBeVisible();
  // Keep browser automation latency out of the intervals between flashes.
  await page.clock.install({ time: new Date('2026-10-06T11:59:00Z') });
  await page.clock.pauseAt(new Date('2026-10-06T12:00:00Z'));

  const sky = page.locator('#weatherDetailSky');
  const lightning = page.locator('#weatherDetailFx .wx-lightning');
  const flash = lightning.locator('.wx-lightning-flash');
  const bolt = lightning.locator('svg');
  const events = () => page.evaluate(() => window.testSkyExposures);

  await sky.evaluate(el => {
    const animate = Element.prototype.animate;
    window.testSkyExposures = [];
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (this.matches('.wx-lightning-flash, .wx-lightning-bolt')) {
        animation.pause();
        animation.currentTime = options * frames[2].offset;
        if (this.matches('.wx-lightning-flash')) window.testSkyExposures.push(frames.length);
      }
      return animation;
    };
    const api = window.DusklineWeather.factories.sky();
    window.paintTestStorm = () => api.applySky(el, 99, null, { hour: 14, seed: 18, precipMm: 8 });
    window.paintTestStorm();
    const fx = document.getElementById('weatherDetailFx');
    api.pauseStormFx(fx);
    // Start after 4.6 seconds, then pick a diffuse exposure without a second pulse.
    const samples = [0, .8, .8];
    Math.random = () => samples.shift() ?? .5;
    api.resumeStormFx(fx);
  });
  await expect(lightning).toBeAttached();
  await page.clock.runFor(4000);
  expect(await events()).toHaveLength(0);

  // Updating the same storm should preserve its scheduled flash.
  await page.evaluate(() => window.paintTestStorm());
  await page.clock.runFor(850);
  expect(await events()).toEqual([5]);
  await expect(bolt).toHaveCount(0);
  expect(await flash.evaluate(el => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  await flash.evaluate(el => el.getAnimations()[0].finish());
  await expect(lightning).toHaveCSS('visibility', 'hidden');

  // The next heavy-storm interval is 13.75 seconds. Make the next flash a visible restrike.
  await page.evaluate(() => {
    const samples = [.1, .1];
    Math.random = () => samples.shift() ?? .38;
  });
  await page.clock.runFor(12000);
  expect(await events()).toHaveLength(1);
  await page.clock.runFor(2200);
  expect(await events()).toEqual([5, 7]);
  await expect(bolt.locator('.wx-bolt-fork').first()).toBeAttached();

  await hourly.click();
  await page.clock.runFor(500);
  const close = page.locator('#weatherSheetClose');
  await expect(close).toBeVisible();
  await expect(bolt).toHaveCount(0);
  await expect(lightning).toHaveCSS('visibility', 'hidden');
  await page.clock.runFor(24000);
  expect(await events()).toHaveLength(2);

  await close.click();
  await page.clock.runFor(500);
  await expect(close).toBeHidden();
  await page.clock.runFor(7100);
  expect(await events()).toEqual([5, 7, 5]);
  await page.evaluate(() => setMotionMode('reduced', { persist: false }));
  await page.clock.runFor(100);
  await expect(page.locator('html')).toHaveAttribute('data-motion-effective', 'reduced');
  await expect(lightning).toHaveCount(0);
  await page.clock.runFor(35000);
  expect(await events()).toHaveLength(3);
});
