'use strict';
const {test,expect} = require('@playwright/test');
const {visualWeather} = require('./fixtures/visual-weather');

test.use({locale:'en-US',timezoneId:'America/Los_Angeles', viewport:{width:320,height:568}});

test('Horizon shows a complete first card and follows sunset in chronological order',async ({page},testInfo)=>{
  await visualWeather(page);
  await page.goto('/');
  const first = page.locator('#weatherList .weather-row').first();
  await expect(first).toContainText('New York');
  await expect(first).toBeInViewport({ratio:1});
  const filters = page.locator('#weatherFilters');
  await expect(page.locator('#weatherDiscovery')).toBeHidden();
  await filters.press('Enter');
  const sort = page.locator('#weatherSort');
  await sort.selectOption('sunset');
  const cards = page.locator('#weatherList [data-sunset]');
  await expect(cards).toHaveCount(36,{timeout:12000});
  await filters.click();
  await expect(filters).toContainText('Follow the sunset');
  await expect(sort).toBeHidden();
  const times = await cards.evaluateAll(rows=>rows.map(row=>Number(row.dataset.sunset)));
  expect(times).toEqual([...times].sort((a,b)=>a-b));
  await expect(first).toHaveAccessibleName(/Sunset/);
  await expect(page.locator('#weatherRefresh')).not.toHaveAttribute('aria-busy','true');
  await page.screenshot({path:testInfo.outputPath('sunset.png')});
  await first.click();
  await page.locator('#weatherDetailBack').click();
  await expect(first).toBeFocused();
  await page.setViewportSize({width:1280,height:800});
  await expect(filters).toBeHidden();
  await expect(sort).toHaveValue('sunset');
  await expect(sort).toBeVisible();
  await page.locator('#weatherRegion').selectOption('South America');
  await page.locator('#weatherCollapse').click();
  await expect(page.locator('#weatherList .weather-row')).toHaveCount(6);
  await expect(sort).toHaveValue('featured');
  await expect(page.locator('#weatherRegion')).toHaveValue('');
});

test('My Sky shows local forecast windows and preserves zero chance for screen readers',async ({page},testInfo)=>{
  await visualWeather(page);
  await page.addInitScript(()=>{
    localStorage.setItem('duskline-weather-mode','my-sky');
    localStorage.setItem('duskline-weather-greeting-city',JSON.stringify({name:'Paris',lat:48.85,lon:2.35,tz:'Europe/Paris',country_code:'FR'}));
  });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let forecastHours;
  await page.route('https://air-quality-api.open-meteo.com/**',async route=>{
    forecastHours = new URL(route.request().url()).searchParams.get('forecast_hours');
    await pending;
    const time=Array.from({length:25},(_,i)=>new Date(Date.UTC(2026,9,6,14+i)).toISOString().slice(0,16));
    await route.fulfill({json:{current:{us_aqi:35},hourly:{time,us_aqi:time.map((_,i)=>i===3 ? 178 : 35)}}});
  });
  await page.route('https://api.open-meteo.com/**',async route=>{
    const times=Array.from({length:36},(_,i)=>new Date(Date.UTC(2026,9,6,13+i)).toISOString().slice(0,16));
    const hourly={time:times};
    for (const [field,value] of Object.entries({temperature_2m:18,weather_code:0,precipitation_probability:0,precipitation:0,wind_speed_10m:2,wind_gusts_10m:6,cloud_cover:9,visibility:20000})) hourly[field]=times.map(()=>value);
    await route.fulfill({json:{timezone:'Europe/Paris',current:{time:times[1],temperature_2m:18,weather_code:0,is_day:1},hourly,daily:{time:['2026-10-06'],temperature_2m_max:[20],temperature_2m_min:[12],weather_code:[0],sunrise:['2026-10-06T07:55'],sunset:['2026-10-06T19:20']}}});
  });
  await page.goto('/');
  const home=page.locator('#weatherHome');
  const open = home.locator('[data-home-open]');
  await expect(open).toBeVisible();
  await open.focus();
  await expect(home.locator('.weather-window')).toHaveCount(0);
  release();
  await expect(home.locator('.weather-window')).toHaveCount(2);
  expect(forecastHours).toBe('25');
  await expect(open).toBeFocused();
  await expect(home.locator('.weather-window').first()).toContainText('4:00');
  await expect(home).toContainText('Time outdoors');
  await expect(home).toContainText('Stargazing');
  const now=home.locator('.weather-hourly-item').first();
  await expect(now).toHaveAccessibleName(/0%/);
  await expect(now.locator('.p')).toBeEmpty();
  await page.screenshot({path:testInfo.outputPath('times.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});
