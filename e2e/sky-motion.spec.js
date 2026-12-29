'use strict';
const { test, expect } = require('@playwright/test');
const { visualWeather } = require('./fixtures/visual-weather');

test.use({ timezoneId: 'Europe/Paris', reducedMotion: 'no-preference' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('duskline-motion', 'full'));
  await visualWeather(page);
});

test('ambient sky motion pauses beneath detail and sheets and resumes when uncovered @core', async ({ page }) => {
  await page.goto('/');
  const cloud = page.locator('#weatherPageSky .wx-page-cloud');
  const sun = page.locator('#weatherPageSky .wx-page-sun');
  const row = page.locator('#weatherList .weather-row').first();
  const closeSheet = page.locator('#weatherSheetClose');

  async function expectMotion(state) {
    await expect(cloud).toHaveCSS('animation-name', 'wxCloudDrift');
    await expect(cloud).toHaveCSS('animation-play-state', state);
    await expect.poll(() => sun.evaluate(el => {
      const corona = getComputedStyle(el, '::after');
      return [corona.animationName, corona.animationPlayState];
    })).toEqual(['wxSunCorona', state]);
  }

  await expectMotion('running');
  const cloudDrift = await cloud.evaluateHandle(el => el.getAnimations()[0]);
  await page.locator('#weatherUnitsBtn').click();
  await expect(closeSheet).toBeVisible();
  await expectMotion('paused');
  await closeSheet.click();
  await expectMotion('running');

  await row.click();
  const hourly = page.locator('.weather-hourly-item').first();
  await expect(hourly).toBeVisible();
  await expectMotion('paused');
  await hourly.click();
  await expect(closeSheet).toBeVisible();
  await closeSheet.click();
  await expect(closeSheet).toBeHidden();
  await expectMotion('paused');
  await page.locator('#weatherDetailBack').click();
  await expectMotion('running');
  expect(await cloud.evaluate((el, animation) => el.getAnimations()[0] === animation, cloudDrift)).toBe(true);
  await cloudDrift.dispose();
});

test('wet hours reuse the veil and keep its visible layers synchronized @core', async ({ page }) => {
  await page.goto('/?lat=48.85&lon=2.35&name=Paris&country=France&country_code=FR&tz=Europe%2FParis');
  await expect(page.locator('.weather-hourly-item').first()).toBeVisible();
  const result = await page.locator('#weatherDetailSky').evaluate(sky => {
    const fx = document.getElementById('weatherDetailFx');
    let motion = 'full';
    const api = window.DusklineWeather.factories.sky({ motionLevel: () => motion });
    const paint = (code, opts) => api.applySky(sky, code, null, {
      at: Date.parse('2026-10-06T07:30:00Z'), lat: 48.85, lon: 2.35,
      hour: 9, night: false, cloud: 35, visibility: 10000, precipMm: .2,
      low: 20, mid: 35, ...opts
    });
    const background = el => getComputedStyle(el.querySelector('.wx-layer-base')).backgroundImage;

    paint(61);
    const band = fx.nextElementSibling;
    const veil = band.firstElementChild;
    const bounds = el => el.getBoundingClientRect().toJSON();
    const geometry = { band: bounds(band), sky: bounds(sky), veil: bounds(veil) };
    const ceiling = veil.querySelector('.wx-cloud-1');
    const dayRain = background(veil);
    const rainbowAppeared = veil.hasAttribute('data-rainbow');
    paint(61, {hour: 10});
    const reused = fx.nextElementSibling === band && band.firstElementChild === veil && veil.querySelector('.wx-cloud-1') === ceiling;

    paint(65, {night: true, precipMm: 9, low: 65});
    const updatedRain = {
      light: veil.dataset.light,
      intensity: veil.dataset.wxIntensity,
      changed: background(veil) !== dayRain,
      background: background(veil),
      skyBackground: background(sky),
      rainbow: veil.hasAttribute('data-rainbow'),
      ceiling: getComputedStyle(ceiling).top,
      skyCeiling: getComputedStyle(sky.querySelector('.wx-cloud-1')).top
    };
    paint(75);
    const updatedSnow = {
      reused: fx.nextElementSibling === band && band.firstElementChild === veil,
      snow: veil.classList.contains('wx-sky--snow'),
      rain: veil.classList.contains('wx-sky--rain'),
      background: background(veil),
      skyBackground: background(sky)
    };

    motion = 'reduced';
    paint(75);
    const reduced = !veil.isConnected && !fx.hasAttribute('data-static-fade') && !!fx.querySelector('.wx-snow');
    motion = 'full';
    paint(61);
    const restored = fx.hasAttribute('data-static-fade') && fx.nextElementSibling.firstElementChild.classList.contains('wx-precip-veil');
    paint(0);
    const cleared = !fx.hasAttribute('data-static-fade') && !document.querySelector('.wx-precip-band, .wx-precip-veil');

    const dry = { transform: getComputedStyle(sky).transform, particleBoxes: fx.getClientRects().length };
    paint(65);
    const resumed = fx.querySelector('.wx-rain').getBoundingClientRect().width > 0;
    return { geometry, rainbowAppeared, reused, updatedRain, updatedSnow, reduced, restored, cleared, dry, resumed };
  });
  expect(result).toMatchObject({ rainbowAppeared: true, reused: true, reduced: true, restored: true, cleared: true });
  expect(result.dry).toEqual({ transform: 'none', particleBoxes: 0 });
  expect(result.resumed).toBe(true);
  expect(result.geometry.veil).toEqual(result.geometry.sky);
  expect(result.geometry.band).toMatchObject({ top: 75, bottom: 380 });
  expect(result.updatedRain).toMatchObject({ light: 'night', intensity: 'heavy', changed: true, rainbow: false });
  expect(result.updatedRain.ceiling).toBe(result.updatedRain.skyCeiling);
  expect(result.updatedRain.background).toBe(result.updatedRain.skyBackground);
  expect(result.updatedSnow).toMatchObject({ reused: true, snow: true, rain: false });
  expect(result.updatedSnow.background).not.toBe(result.updatedRain.background);
  expect(result.updatedSnow.background).toBe(result.updatedSnow.skyBackground);
});

test('motion off preserves weather lighting and stops particle work', async ({page}) => {
  await page.goto('/?city=paris');
  const sky = page.locator('#weatherDetailSky');
  await expect(page.locator('.wx-preview-open')).toBeVisible();
  await page.evaluate(() => setMotionMode('off', {persist:false}));
  await expect(page.locator('html')).toHaveAttribute('data-motion-effective','off');
  const result = await sky.evaluate(el => {
    const api = window.DusklineWeather.factories.sky({motionLevel:()=>'off'});
    function frame(code, cloud, night) {
      api.applySky(el, code, null, {night, cloud, hour:night ? 23 : 14, seed:4908});
      const cloudPlane = getComputedStyle(el.querySelector('.wx-cloud-1'));
      return {
        gradient: getComputedStyle(el.querySelector('.wx-layer-base')).backgroundImage,
        texture: cloudPlane.backgroundImage,
        mask: getComputedStyle(el.querySelector('.wx-fog')).display,
        particles: document.querySelectorAll('#weatherDetailFx .wx-precip').length,
        moving: el.getAnimations({subtree:true}).filter(a=>a.playState === 'running').length
      };
    }
    return [frame(2,35,false),frame(2,74,false),frame(45,100,true),frame(95,100,false)];
  });
  expect(result[0].texture).toContain('sky-clouds.webp');
  expect(result[1].texture).toContain('sky-broken.webp');
  expect(result[2].mask).not.toBe('none');
  expect(result[2].gradient).not.toBe(result[3].gradient);
  for (const frame of result) {
    expect(frame.gradient).toContain('gradient');
    expect(frame.particles).toBe(0);
    expect(frame.moving).toBe(0);
  }
});

test('a crescent blocks the bright star behind it after rotating to landscape', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/?city=paris');
  await expect(page.locator('.wx-preview-open')).toBeVisible();
  const sky = page.locator('#weatherDetailSky');
  await sky.evaluate(el => {
    const api = window.DusklineWeather.factories.sky({motionLevel:()=> 'full'});
    api.applySky(el, 0, null, {night:true,lat:-33.92,lon:18.42,at:Date.parse('2026-02-16T03:00Z')});
  });
  const star = sky.locator('.wx-stars i[data-lunar-edge]').first();
  await expect(sky).toHaveAttribute('data-moon','');
  await expect(star).toBeVisible();
  await page.setViewportSize({width:844,height:390});
  await expect(star).toBeHidden();
  await expect(sky.locator('.wx-moon')).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(star).toBeVisible();
});

test('exposed rain keeps moving on wide screens and pauses under the forecast on phones', async ({page})=>{
  await page.setViewportSize({width:1440,height:620});
  await page.goto('/?city=paris');
  await expect(page.locator('.wx-preview-open')).toBeVisible();
  await page.locator('#weatherDetailSky').evaluate(el=>{
    window.DusklineWeather.factories.sky({motionLevel:()=> 'full'}).applySky(el,63,null,{hour:12,night:false,windMs:5});
  });
  const detail = page.locator('#weatherDetail');
  const scroll = page.locator('#weatherDetailScroll');
  const rain = page.locator('#weatherDetailFx .wx-rain').first();
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(detail).toHaveClass(/wx-below-hero/);
  await expect(rain).toHaveCSS('animation-play-state','running');
  await page.setViewportSize({width:390,height:620});
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(rain).toHaveCSS('animation-play-state','paused');
  await scroll.evaluate(el=>el.scrollTop=0);
  await expect(rain).toHaveCSS('animation-play-state','running');
});

test('expanded precipitation covers both crosswinds through rotation without restarting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?city=paris');
  await page.locator('.wx-preview-open').click();
  await page.locator('.wx-preview-expand').click();
  const fx = page.locator('#weatherDetailFx');
  for (const [code, windDeg] of [[65, 90], [75, 270]]) {
    const falls = await fx.evaluateHandle((host, { code, windDeg }) => {
      const api = window.DusklineWeather.factories.sky({ motionLevel: () => 'full' });
      api.applySky(document.getElementById('weatherDetailSky'), code, null, {
        hour: 11, windDeg, windMs: 14, gust: 23, precipMm: 8
      });
      return host.getAnimations({ subtree: true }).filter(a => a.animationName === 'wxFall');
    }, { code, windDeg });
    await expect(page.locator('.wx-precip-band')).toBeHidden();
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      const coverage = await fx.evaluate((host, animations) => {
        const skew = parseFloat(getComputedStyle(host).getPropertyValue('--wx-rain-skew'));
        const overhang = host.clientHeight / 2 * Math.tan(Math.abs(skew) * Math.PI / 180);
        return animations.map(animation => {
          const plane = animation.effect.target;
          const sway = plane.getAnimations().find(a => a.animationName === 'wxSway');
          // Sample the rendered midpoint. Keyframe text can still contain var() or calc().
          let drift = 0;
          if (sway) {
            const { delay, duration } = sway.effect.getTiming();
            sway.pause();
            sway.currentTime = delay + duration * 1.5;
            drift = Math.abs(parseFloat(getComputedStyle(plane).translate));
          }
          return { running: plane.getAnimations().includes(animation), overhang, drift,
            margin: (plane.offsetWidth - host.clientWidth) / 2 };
        });
      }, falls);
      expect(coverage).toHaveLength(code === 65 ? 3 : 2);
      for (const { running, overhang, drift, margin } of coverage) {
        expect(running).toBe(true);
        expect(overhang).toBeGreaterThan(40);
        if (code === 75) expect(drift).toBeGreaterThanOrEqual(4);
        expect(margin).toBeGreaterThanOrEqual(overhang + drift);
      }
    }
    await falls.dispose();
  }
});
