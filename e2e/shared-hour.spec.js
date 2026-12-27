'use strict';
const {test, expect} = require('@playwright/test');
const {visualWeather} = require('./fixtures/visual-weather');

const paris = '/?lat=48.85&lon=2.35&name=Paris&cc=FR&tz=Europe%2FParis';
test.use({locale:'en-US', timezoneId:'America/Los_Angeles'});
test.beforeEach(async ({page}) => {
  await visualWeather(page, 'rain');
  await page.addInitScript(() => {
    localStorage.setItem('duskline-motion', 'reduced');
    Object.defineProperty(navigator,'share',{configurable:true,value:async data => {window.sent = data;}});
  });
});

test('overnight outlook and forecast links preserve the city day and selected hour @core', async ({page}) => {
  await page.goto(paris);
  await expect(page.locator('.weather-detail-insight')).toContainText(/Now.*Wed.*10:00 PM/);
  await page.locator('.wx-preview-open').click();
  const slider = page.locator('[data-preview-control=slider]');
  await slider.press('ArrowRight');
  await slider.press('ArrowRight');
  const preview = page.locator('.wx-preview');
  const at = await preview.getAttribute('data-at');
  expect(at).toBe(String(Date.parse('2026-10-06T22:00:00Z')));
  await preview.locator('[data-postcard]').click();
  await page.locator('[data-share=link]').click();
  const url = new URL(await page.evaluate(() => window.sent.url));
  expect(url.searchParams.get('preview')).toBe(at);
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await page.goto(url.href);
  await expect(preview).toHaveAttribute('data-at',at);
  await expect(preview.locator('output')).toContainText('Wed');
  await expect(slider).toBeFocused();
  await page.reload();
  await expect(preview).toHaveAttribute('data-at',at);
  await page.goBack();
  await expect(page.locator('#weatherList')).toBeVisible();
  await page.goForward();
  await expect(preview).toHaveAttribute('data-at',at);
  await page.locator('.wx-preview-close').click();
  expect(new URL(page.url()).searchParams.has('preview')).toBe(false);
  await page.locator('#weatherDetailBack').click();
  await expect(page.locator('#weatherList')).toBeVisible();
  expect(new URL(page.url()).searchParams.has('preview')).toBe(false);
});

test('expired preview opens current weather with an explanation', async ({page}) => {
  await page.goto(paris + '&preview=' + Date.parse('2026-10-06T19:00Z'));
  await expect(page.locator('#weatherToast')).toContainText('Sky preview · Unavailable');
  await expect(page.locator('.wx-preview')).toHaveCount(0);
  await expect(page.locator('.wx-preview-open')).toBeVisible();
});

test('approximate pin links omit precise labels and coordinates', async ({page}) => {
  await page.goto('/?lat=48.8567&lon=2.3511&name=48.86°&admin1=2.35°&cc=FR&tz=Europe%2FParis');
  await page.locator('#weatherDetailShare').click();
  await expect(page.getByLabel('Use approximate location in link')).toBeChecked();
  await page.locator('[data-share=link]').click();
  const sent = await page.evaluate(() => window.sent);
  expect(JSON.stringify(sent)).not.toMatch(/48\.85|48\.86|2\.35/);
  const url = new URL(sent.url);
  expect(url.searchParams.get('lat')).toBe('48.9');
  expect(url.searchParams.get('lon')).toBe('2.4');
  expect(url.searchParams.has('admin1')).toBe(false);
});

test('older named saved pins allow an explicit precise link', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('duskline-weather-favorites', JSON.stringify([
    {lat:48.8567,lon:2.3511,name:'Bayview',tz:'Europe/Paris',country_code:'FR'}
  ])));
  await page.goto('/?lat=48.8567&lon=2.3511&name=Bayview&cc=FR&tz=Europe%2FParis');
  await page.locator('#weatherDetailShare').click();
  const precision = page.getByLabel('Use approximate location in link');
  await expect(precision).toBeChecked();
  await precision.uncheck();
  await page.locator('[data-share=link]').click();
  const url = new URL(await page.evaluate(() => window.sent.url));
  expect(url.searchParams.get('lat')).toBe('48.8567');
  expect(url.searchParams.get('lon')).toBe('2.3511');
  expect(url.searchParams.get('pin')).toBe('1');
});
