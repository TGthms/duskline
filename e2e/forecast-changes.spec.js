'use strict';
const {test,expect}=require('@playwright/test');
const {visualWeather}=require('./fixtures/visual-weather');

test('compare the same city day with yesterday and a meaningfully different prior forecast', async ({page},testInfo)=>{
  await visualWeather(page);
  await page.addInitScript(()=>{
    const city={name:'Paris',lat:48.85,lon:2.35,tz:'Europe/Paris',country_code:'FR'};
    const daily={time:['2026-10-06','2026-10-07'],temperature_2m_max:[14,25],temperature_2m_min:[0,15]};
    const old={city,weather:{timezone:city.tz,current:{temperature_2m:12},daily},source:'open-meteo',
      fetchedAt:Date.parse('2026-10-06T08:00Z'),visited:true};
    localStorage.setItem('duskline-weather-snapshots-v1',JSON.stringify({version:1,packs:[old]}));
  });
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&cc=FR&tz=Europe%2FParis');
  const summary=page.locator('#weatherDetailUpdated summary');
  await expect(summary).toContainText('Conditions at');
  await summary.press('Enter');
  await expect(page.locator('#weatherDetailUpdated details')).toHaveAttribute('open','');
  await expect(page.locator('#weatherDetailUpdated')).toContainText('Checked');
  await summary.press('Enter');
  await page.locator('#weatherModules [data-day-date]').first().click();
  const comparisons=page.locator('.wx-day-comparisons');
  await expect(comparisons).toContainText('Yesterday');
  await expect(comparisons).toContainText('Earlier forecast');
  await expect(comparisons).toContainText('L 32°');
  await expect(page.locator('#weatherSheet')).toHaveClass(/open/);
  await expect(comparisons).toBeVisible();
  await page.locator('#weatherSheetPanel').evaluate(panel=>Promise.all(
    panel.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({path:testInfo.outputPath('comparison.png')});
  await page.locator('[data-hourly-date="2026-10-07"]').click();
  await expect(comparisons).toHaveCount(0);
});
