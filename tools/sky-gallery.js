'use strict';
// Run against npm run serve. The forecast fixture keeps every frame local.
const {webkit, chromium} = require('playwright');
const {visualWeather} = require('../e2e/fixtures/visual-weather');
const {join} = require('node:path');
const {tmpdir} = require('node:os');

const scenes = [
  [0, 0], [0, 0, 300], [0, 12], [0, 12, 300],
  [1, 9], [2, 14], [2, 23], [3, 12],
  [45, 9, 30, 120], [48, 22, 30, 680], [51, 11], [80, 12],
  [63, 14], [65, 23], [95, 13], [99, 22],
  [71, 16], [75, 12], [0, 7.75], [1, 19.25],
  [3, 22], [0, 19.75], [0, 21, 30, 13000, 24], [0, 6, 30, 13000, 9],
  ...[.35,.74].flatMap(cover => [8, 11, 14, 18.5, 19.25, 20].map(hour =>
    [2, hour, 30, 13000, 6, cover * 100]))
];

async function gallery(browser, width) {
  const page = await browser.newPage({viewport:{width, height:844}, serviceWorkers:'block'});
  page.on('pageerror', error => { throw error; });
  await visualWeather(page);
  await page.addInitScript(() => localStorage.setItem('duskline-motion', 'full'));
  await page.goto((process.argv[2] || 'http://127.0.0.1:8000') + '/?city=paris');
  await page.waitForSelector('#weatherModules .weather-hourly-item');
  const images = [];
  for (const scene of scenes) {
    await page.evaluate(([code, hour, usAqi = 30, visibility = 13000, day = 6, cloud]) => {
      const at = Date.UTC(2026, 9, day, -2) + hour * 3600000;
      const api = window.DusklineWeather.factories.sky({motionLevel: () => 'full'});
      const sky = document.getElementById('weatherDetailSky');
      const shell = document.getElementById('weatherDetail');
      const {sunrise, sunset} = window.SunCalc.getTimes(new Date(at + (hour < 2 ? 43200000 : 0)), 48.85, 2.35);
      const night = at < sunrise || at >= sunset;
      api.applySky(shell, code, null, {hour, night, noOrnaments:true});
      api.applySky(sky, code, null, {at, hour, lat:48.85, lon:2.35, sunrise:+sunrise, sunset:+sunset,
        night, cloud, usAqi, visibility, windMs:6, windDeg:230, seed:4908});
      document.querySelector('.weather-detail-insight')?.remove();
      document.querySelector('.weather-detail-hl')?.remove();
      document.querySelector('.weather-detail-updated')?.remove();
      document.querySelector('.weather-detail-cond').textContent = 'WMO ' + code + ' · ' + hour + ' h'
        + (cloud ? ' · ' + cloud + '%' : '');
      document.querySelector('.weather-detail-temp').textContent = code >= 71 && code <= 77 ? '−2°' : '18°';
    }, scene);
    await page.waitForTimeout(850);
    const frame = await page.screenshot({clip:{x:0, y:0, width, height:365}});
    images.push('<img src="data:image/png;base64,' + frame.toString('base64') + '">');
  }
  await page.close();
  const grid = await browser.newPage({viewport:{width:1200,height:200}});
  await grid.setContent('<style>body{margin:0;display:grid;gap:3px;background:#222;grid-template-columns:repeat(' +
    (width > 900 ? 3 : 4) + ',1fr)}img{width:100%}</style>' + images.join(''));
  await grid.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
  const path = join(tmpdir(), 'duskline-sky-' + width + '.png');
  await grid.screenshot({path, fullPage:true});
  console.log(path);
  await grid.close();
}

(async () => {
  const browser = await (process.argv[3] === 'chromium' ? chromium : webkit).launch();
  try {
    await Promise.all([390, 1280].map(width => gallery(browser, width)));
  } finally {
    await browser.close();
  }
})();
