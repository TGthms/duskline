'use strict';
const {test, expect} = require('@playwright/test');
const {visualWeather} = require('./fixtures/visual-weather');

test.use({locale:'en-US', timezoneId:'Europe/Paris', reducedMotion:'no-preference'});

test.beforeEach(async ({page}) => {
  await page.clock.install({time:new Date('2026-10-06T12:00:00Z')});
  await visualWeather(page);
  await page.goto('/?city=paris');
  await page.locator('.wx-preview-open').click();
});

test('expanded sky keeps the reading and timeline in the city dialog', async ({page}) => {
  const detail = page.getByRole('dialog', {name:'Paris'});
  const preview = detail.locator('.wx-preview');
  const slider = preview.getByRole('slider');
  const expand = preview.getByRole('button', {name:'Expand sky'});
  const collapse = preview.getByRole('button', {name:'Collapse sky'});
  const scroll = detail.locator('#weatherDetailScroll');
  const strip = detail.locator('.weather-hourly');
  await slider.press('ArrowRight');
  await page.clock.runFor(32);
  const reading = await preview.locator('.wx-preview-reading').innerText();
  const time = await preview.locator('output').innerText();
  const scrollTop = await scroll.evaluate(el => { el.scrollTop = 28; return el.scrollTop; });
  const scrollLeft = await strip.evaluate(el => { el.scrollLeft = 96; return el.scrollLeft; });
  expect(scrollTop).toBeGreaterThan(0);
  expect(scrollLeft).toBeGreaterThan(0);

  await expand.press('Enter');
  await expect(collapse).toBeFocused();
  await expect(detail.getByRole('heading', {name:'Paris'})).toBeVisible();
  await expect(detail.locator('#weatherDetailSky')).toBeVisible();
  await expect(preview.locator('.wx-preview-reading')).toHaveText(`${time} ${reading}`, {useInnerText:true});
  await expect(scroll).toHaveJSProperty('scrollTop', 0);
  await expect(detail.locator('.weather-detail-bar')).toBeHidden();
  await expect(detail.locator('.weather-modules')).toBeHidden();
  await expect(preview.locator('[data-postcard]')).toBeHidden();
  await page.keyboard.press('Shift+Tab');
  await expect(preview.locator('[data-current]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(collapse).toBeFocused();

  await slider.press('ArrowRight');
  const selected = await slider.inputValue();
  await slider.press('Escape');
  await expect(expand).toBeFocused();
  await expect(detail.locator('.weather-modules')).toBeVisible();
  await expect(slider).toHaveValue(selected);
  await expect(scroll).toHaveJSProperty('scrollTop', scrollTop);
  await expect(strip).toHaveJSProperty('scrollLeft', scrollLeft);
  await expand.press('Escape');
  await expect(detail.locator('.wx-preview-open')).toBeFocused();
});

test('expanded sky allows playback, preserves reduced motion and stops playback on rerender', async ({page}) => {
  const preview = page.locator('.wx-preview');
  const expand = preview.getByRole('button', {name:'Expand sky'});
  const collapse = preview.getByRole('button', {name:'Collapse sky'});
  const play = preview.locator('[data-preview-control=play]');
  const slider = preview.getByRole('slider');

  await page.evaluate(() => setMotionMode('off', {persist:false}));
  await expand.click();
  await expect(play).toBeDisabled();
  await expect(slider).toBeEnabled();
  await collapse.click();
  await expect(expand).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-motion-effective', 'off');

  await page.evaluate(() => setMotionMode('full', {persist:false}));
  await expand.click();
  await play.click();
  await expect(play).toHaveAccessibleName(/pause/i);
  await page.clock.runFor(1100);
  await expect(slider).not.toHaveValue('0');
  const selected = await slider.inputValue();
  await page.evaluate(() => window.refreshWeatherUi({force:true}));
  await expect(collapse).toBeVisible();
  await expect(play).toHaveAccessibleName(/play/i);
  await page.clock.fastForward(21000);
  await expect(slider).toHaveValue(selected);
});

test('expanded sky fits a short landscape viewport', async ({page}) => {
  await page.setViewportSize({width:667, height:375});
  const preview = page.locator('.wx-preview');
  await preview.getByRole('button', {name:'Expand sky'}).click();
  await expect(preview.getByRole('button', {name:'Collapse sky'})).toBeInViewport({ratio:1});
  await expect(preview.getByRole('slider')).toBeInViewport({ratio:1});
  const scroll = page.locator('#weatherDetailScroll');
  expect(await scroll.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await scroll.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
});
