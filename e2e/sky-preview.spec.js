'use strict';
const {test, expect} = require('@playwright/test');
const {visualWeather} = require('./fixtures/visual-weather');

const paris = '/?city=paris';
const day = '2026-10-06';
const times = [14, 15, 16].map(hour => `${day}T${hour}:00`);
test.use({locale:'en-US', timezoneId:'America/Los_Angeles', reducedMotion:'no-preference'});

async function mockShortForecast(page, daily, codes = [0, 0, 0], isDay = 1) {
  const forecast = {
    timezone:'Europe/Paris',
    current:{time:times[0], temperature_2m:20, weather_code:0, is_day:isDay},
    hourly:{time:times, temperature_2m:[20, 21, 20], weather_code:codes},
    daily
  };
  await page.route('https://api.open-meteo.com/**', route => {
    const latitudes = new URL(route.request().url()).searchParams.get('latitude');
    const count = latitudes?.split(',').length || 1;
    return route.fulfill({json:count === 1 ? forecast : Array(count).fill(forecast)});
  });
}

test.beforeEach(async ({page}) => {
  await page.clock.install({time:new Date('2026-10-06T12:00:00Z')});
  await visualWeather(page);
});

test('scrubbing reuses the city sky while updating night, daylight and the selected reading', async ({page}) => {
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  const preview = page.locator('.wx-preview');
  const slider = preview.getByRole('slider');
  const sky = page.locator('#weatherDetailSky');
  const field = await sky.locator('.wx-stars canvas').elementHandle();
  const move = index => slider.evaluate((el, i) => {
    el.value = String(i);
    el.dispatchEvent(new Event('input', {bubbles:true}));
  }, index);
  await move(6);
  await expect(sky).toHaveAttribute('data-light', 'night');
  await expect(sky.locator('.wx-stars canvas')).toHaveAttribute('data-seed', /\d+/);
  await move(7);
  await expect(preview).toHaveAttribute('data-at', String(Date.parse('2026-10-06T19:00Z')));
  await expect(slider).toHaveAttribute('aria-valuetext', /9:00 PM/);
  await move(0);
  await expect(sky).toHaveAttribute('data-light', 'day');
  await expect(preview).toHaveAttribute('data-at', 'now');
  expect(await sky.evaluate((el, original) => el.querySelector('.wx-stars canvas') === original, field)).toBe(true);
  await field.dispose();
});

test('Now follows sunset across a preview reopen when the provider omits daylight', async ({page}) => {
  await mockShortForecast(page, {time:[day], sunrise:[day+'T07:00'], sunset:[day+'T14:01']}, [0,0,0], null);
  await page.goto(paris);
  const sky = page.locator('#weatherDetailSky');
  await page.locator('.wx-preview-open').click();
  await expect(sky).toHaveAttribute('data-light', 'day');
  await page.clock.setFixedTime(new Date('2026-10-06T12:02:00Z'));
  await page.locator('.wx-preview-close').click();
  await expect(sky).toHaveAttribute('data-light', 'night');
  await page.locator('.wx-preview-open').click();
  await expect(sky).toHaveAttribute('data-light', 'night');
  await expect(page.locator('.wx-preview output')).toContainText('2:02 PM');
});

test('the sky follows each input while card colors settle on release or rest', async ({page}) => {
  await mockShortForecast(page, null, [0, 95, 75]);
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  const detail = page.locator('#weatherDetail');
  const slider = page.locator('.wx-preview').getByRole('slider');
  await page.clock.pauseAt(new Date('2026-10-06T12:01:00Z'));
  const drag = index => slider.evaluate((el, value) => {
    el.value = String(value);
    el.dispatchEvent(new Event('input', {bubbles:true}));
    return document.getElementById('weatherDetailSky').className;
  }, index);
  expect(await drag(1)).toContain('wx-sky--storm');
  expect(await drag(2)).toContain('wx-sky--snow');
  await expect(detail).toHaveAttribute('data-card-sky', 'day');
  await expect(page.locator('#weatherDetailFx .wx-lightning')).toHaveCount(0);
  await slider.dispatchEvent('change');
  await expect(detail).toHaveAttribute('data-card-sky', 'snow');
  await drag(1);
  await page.clock.runFor(200);
  await expect(detail).toHaveAttribute('data-card-sky', 'storm');
  await drag(2);
  await page.locator('.wx-preview-close').click();
  await page.clock.runFor(300);
  await expect(detail).toHaveAttribute('data-card-sky', 'day');
  await expect(page.locator('#weatherDetailFx .wx-snow')).toHaveCount(0);
});

test('sky timeline exposes local solar events and selects hours by scrubber or forecast row', async ({page}) => {
  await page.goto(paris);
  const open = page.locator('.wx-preview-open');
  await open.click();
  const preview = page.locator('.wx-preview');
  const slider = preview.getByRole('slider');
  await expect(slider).toBeFocused();
  await expect(preview.locator('.wx-preview-track')).toHaveCSS('background-image', /linear-gradient.*0%.*,.*100%/);
  await expect(preview.locator('[data-solar=sunset]')).toBeVisible();
  await expect(preview.locator('[data-solar=sunrise]')).toBeVisible();
  const solar = preview.locator('.wx-preview-solar');
  await expect(solar.getByText(/Sunset\s*6:30 PM/)).toBeVisible();
  await expect(solar.getByText(/Sunrise\s*7:30 AM/)).toBeVisible();
  await expect(slider).toHaveAccessibleDescription(/Sunset · 6:30 PM, Sunrise · 7:30 AM/);

  await slider.press('ArrowRight');
  await expect(preview).toHaveAttribute('data-at', String(Date.parse('2026-10-06T13:00Z')));
  const later = page.locator('.weather-hourly-item').nth(3);
  await later.click();
  await expect(later).toHaveAttribute('data-preview-hour', '');
  await expect(preview).toHaveAttribute('data-at', String(Date.parse('2026-10-06T15:00Z')));
  await expect(page.locator('#weatherSheet')).toBeHidden();

  const box = await slider.boundingBox();
  await slider.click({position:{x:box.width * .75, y:22}});
  await expect.poll(() => slider.inputValue().then(Number)).toBeGreaterThan(10);
  await slider.press('Escape');
  await expect(open).toBeFocused();
  await later.click();
  await expect(page.locator('#weatherSheet')).toBeVisible();
});

test('sky timeline places solar events at the exact endpoints', async ({page}) => {
  await mockShortForecast(page, {time:[day], sunrise:[times[0]], sunset:[times[2]]});
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  const preview = page.locator('.wx-preview');
  await expect(preview.locator('[data-solar=sunrise]')).toHaveCSS('--wx-preview-mark', '0%');
  await expect(preview.locator('[data-solar=sunset]')).toHaveCSS('--wx-preview-mark', '100%');
  await expect(preview.getByRole('slider')).toHaveAccessibleDescription(/Sunrise · 2:00 PM, Sunset · 4:00 PM/);
});

test('sky timeline scrubs hourly forecasts when daily data is null', async ({page}) => {
  await mockShortForecast(page, null);
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  const preview = page.locator('.wx-preview');
  const slider = preview.getByRole('slider');
  await expect(slider).toBeFocused();
  await expect(preview.locator('.wx-preview-track')).toHaveCSS('background-image', /linear-gradient/);
  await expect(preview.locator('.wx-preview-solar')).toBeHidden();
  await expect(slider).not.toHaveAttribute('aria-describedby');
  await slider.press('ArrowRight');
  await expect(preview).toHaveAttribute('data-at', String(Date.parse('2026-10-06T13:00Z')));
});

test('sky playback advances once and stops on direct selection, sheets, rerender and motion changes', async ({page}) => {
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  const preview = page.locator('.wx-preview');
  const play = preview.locator('[data-preview-control=play]');
  const slider = preview.getByRole('slider');
  await expect(play).toBeEnabled();
  await play.click();
  await expect(play).toHaveAccessibleName(/pause/i);
  await page.clock.runFor(1100);
  await expect(preview).not.toHaveAttribute('data-at', 'now');
  await slider.press('ArrowRight');
  await expect(play).toHaveAccessibleName(/play/i);
  const selected = await slider.inputValue();
  await page.clock.fastForward(21000);
  await expect(slider).toHaveValue(selected);

  await play.click();
  await page.locator('#weatherDetailShare').click();
  await expect(page.locator('#weatherSheet')).toBeVisible();
  await expect(play).toHaveAttribute('aria-label', /play/i);
  await page.locator('#weatherSheetClose').click();
  await expect(page.locator('#weatherSheet')).toBeHidden();
  await expect(slider).toHaveValue(selected);

  await play.click();
  await page.evaluate(() => window.refreshWeatherUi({force:true}));
  await expect(play).toHaveAccessibleName(/play/i);
  await expect(slider).toHaveValue(selected);
  await play.click();
  await page.evaluate(() => setMotionMode('off', {persist:false}));
  await expect(play).toBeDisabled();
  await expect(play).toHaveAccessibleName(/play/i);
  await page.evaluate(() => setMotionMode('reduced', {persist:false}));
  await expect(play).toBeDisabled();
  await page.evaluate(() => setMotionMode('full', {persist:false}));
  await expect(play).toBeEnabled();
  await expect(slider).toHaveValue(selected);

  await play.click();
  await page.clock.runFor(21000);
  await expect(slider).toHaveValue(await slider.getAttribute('max'));
  await expect(play).toHaveAccessibleName(/play/i);
  await play.click();
  await expect(slider).toHaveValue('0');
});

test('closing a static preview returns keyboard focus to the hourly opener', async ({page}) => {
  await page.goto(paris);
  const open = page.locator('.wx-preview-open');
  await expect(open).toBeVisible();
  await page.evaluate(() => setMotionMode('off', {persist:false}));
  await open.click();
  const slider = page.locator('.wx-preview').getByRole('slider');
  await expect(slider).toBeFocused();
  await slider.press('Escape');
  await expect(open).toBeFocused();
});

test('repainting an expanded storm hour preserves the lightning schedule', async ({page})=>{
  await mockShortForecast(page, null, [0,95,0]);
  await page.goto(paris);
  await page.locator('.wx-preview-open').click();
  await page.locator('.wx-preview').getByRole('slider').press('ArrowRight');
  await page.getByRole('button',{name:'Expand sky'}).click();
  const fx = page.locator('#weatherDetailFx');
  const before = await fx.evaluate(el=>el._wxStorm?.next);
  expect(before).toBeTruthy();
  await page.evaluate(()=>window.refreshWeatherUi({force:true}));
  await expect(page.getByRole('button',{name:'Collapse sky'})).toBeVisible();
  expect(await fx.evaluate(el=>el._wxStorm?.next)).toBe(before);
});
