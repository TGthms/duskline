'use strict';
const {test, expect} = require('@playwright/test');
const {visualWeather} = require('./fixtures/visual-weather');

test.use({locale:'en-US', timezoneId:'Europe/Paris', reducedMotion:'reduce'});

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-units-v5', '1');
    localStorage.setItem('duskline-temp-unit', 'c');
    localStorage.setItem('duskline-weather-wind', 'kmh');
    localStorage.setItem('duskline-motion', 'off');
  });
  await visualWeather(page);
  await page.route('https://api.open-meteo.com/v1/forecast?**', route => {
    const params = new URL(route.request().url()).searchParams;
    if (!params.has('hourly') || !/^48\.85\d*$/.test(params.get('latitude'))) return route.fallback();
    const time = Array.from({length: 72}, (_, i) =>
      new Date(Date.UTC(2026, 9, 5, i)).toISOString().slice(0, 16));
    const hours = (value, missing) => time.map((_, i) => missing && i === 39 ? null : value);
    return route.fulfill({json:{
      timezone:'Europe/Paris',
      current:{time:'2026-10-06T14:00', temperature_2m:22, apparent_temperature:21, weather_code:1, wind_speed_10m:3},
      hourly:{time, temperature_2m:hours(17), apparent_temperature:hours(0, true),
        weather_code:hours(1), precipitation_probability:hours(0, true),
        wind_speed_10m:hours(0, true).map((v, i) => i > 40 ? 50 : v)},
      daily:{time:['2026-10-06', '2026-10-07'], temperature_2m_max:[23, 21], temperature_2m_min:[13, 12],
        weather_code:[1, 1], sunrise:['2026-10-06T07:30'], sunset:['2026-10-06T18:30']}
    }});
  });
});

test('hourly readings update in place and keep the selected metric on refresh', async ({page}, testInfo) => {
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&cc=FR&tz=Europe%2FParis');
  const heading = page.locator('.wx-hour-heading');
  const select = heading.getByRole('combobox', {name:'Hourly Forecast'});
  const hours = page.locator('#weatherModules .weather-hourly-item');
  await expect(hours.first().locator('.t')).toHaveText('22°');
  await expect(select).toHaveValue('temperature_2m');
  await select.focus();
  const currentButton = await hours.first().elementHandle();
  await select.selectOption({label:'Feels like'});
  await expect(heading.locator('.wx-hour-metric-label')).toBeVisible();
  await expect(heading.locator('.wx-hour-metric-label')).toHaveText('Feels like');
  await expect(hours.first().locator('.t')).toHaveText('21°');
  await expect(hours.nth(1).locator('.t')).toHaveText('—');
  await expect(hours.nth(2).locator('.t')).toHaveText('0°');
  await expect(select).toBeFocused();
  await expect(page.locator('#weatherSheet')).not.toHaveClass(/open/);
  expect(await currentButton.evaluate(el => el.isConnected)).toBe(true);

  await select.selectOption({label:'Wind'});
  await expect(hours.first().locator('.t')).toHaveText('11');
  await expect(hours.first().locator('.p')).toHaveText('km/h');
  await expect(hours.nth(2)).toHaveAccessibleName(/Wind 0 km\/h/);
  await page.evaluate(() => {
    localStorage.setItem('duskline-weather-wind', 'mph');
    window.refreshWeatherUi({force:true});
  });
  await expect(select).toHaveValue('wind_speed_10m');
  await expect(select).toBeFocused();
  await expect(hours.first().locator('.t')).toHaveText('7');
  await expect(hours.first().locator('.p')).toHaveText('mph');

  await select.selectOption({label:'Chance of precipitation'});
  await expect(hours.first().locator('.t')).toHaveText('0%');
  await expect(hours.nth(1)).toHaveAccessibleName(/Chance of precipitation Unavailable/);
  await expect(hours.nth(1).locator('.t')).toHaveText('—');
  await heading.scrollIntoViewIfNeeded();
  await page.locator('.weather-mod-hourly').screenshot({path:testInfo.outputPath('hourly-metrics.png')});
  await hours.first().click();
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
});

for (const language of ['en', 'he']) {
  test('wide wind readings keep the final hour visible in ' + language, async ({page}) => {
    await page.setViewportSize({width:390, height:844});
    await page.addInitScript(lang => localStorage.setItem('duskline-lang', lang), language);
    await page.goto('/?lat=48.85&lon=2.35&name=Paris&cc=FR&tz=Europe%2FParis');
    const last = page.locator('#weatherModules .weather-hourly-item').last();
    // The deferred language pack can replace the initial strip during startup.
    await expect(page.locator('.weather-hourly-open')).toHaveText(language === 'he' ? 'תחזית שעתית' : 'Hourly Forecast');
    await expect(async () => {
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ratio:0.99, timeout:500});
    }).toPass({timeout:5000});
    await page.locator('.wx-hour-metric select').selectOption('wind_speed_10m');
    await expect(last.locator('.t')).toHaveText('180');
    await expect(last.locator('.p')).toHaveText('km/h');
    await expect(last).toBeInViewport({ratio:0.99});
  });
}

test('the hourly actions fit the 320px Hebrew city detail without overflow', async ({page}, testInfo) => {
  await page.setViewportSize({width:320, height:568});
  await page.addInitScript(() => localStorage.setItem('duskline-lang', 'he'));
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&cc=FR&tz=Europe%2FParis');
  const card = page.locator('.weather-mod-hourly');
  const heading = card.locator('.wx-hour-heading');
  const select = heading.getByRole('combobox');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(select).toBeVisible();
  await expect(heading.locator('.wx-preview-open')).toBeVisible();
  await select.selectOption('apparent_temperature');
  await expect(heading.locator('.wx-hour-metric-label')).toBeVisible();
  expect(await heading.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await select.selectOption('wind_speed_10m');
  expect(await heading.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await card.screenshot({path:testInfo.outputPath('hourly-metrics-rtl.png')});
  await heading.locator('.wx-preview-open').click();
  const preview = page.locator('.wx-preview');
  await expect(preview).toBeVisible();
  await select.selectOption('precipitation_probability');
  const later = card.locator('.weather-hourly-item').nth(2);
  await later.click();
  await expect(later).toHaveAttribute('data-preview-hour', '');
  await expect(preview).toHaveAttribute('data-at', await later.getAttribute('data-hour-at'));
});
