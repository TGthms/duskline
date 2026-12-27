'use strict';
const { test, expect } = require('@playwright/test');
const { visualWeather } = require('./fixtures/visual-weather');

const partialCoverage = 'Alert coverage is incomplete';

async function openMySky(page, getCoverage) {
  await page.addInitScript(() => {
    localStorage.setItem('duskline-motion', 'reduced');
    localStorage.setItem('duskline-weather-mode', 'my-sky');
    localStorage.setItem('duskline-weather-greeting-city', JSON.stringify({
      name: 'Paris', lat: 48.85, lon: 2.35, country: 'France', country_code: 'FR', tz: 'Europe/Paris'
    }));
  });
  await visualWeather(page);
  await page.route('**/api/international-alerts?**', route => {
    if (new URL(route.request().url()).searchParams.get('cc') !== 'FR') return route.fallback();
    return route.fulfill({ json: getCoverage() });
  });
  await page.goto('/');
}

for (const availability of ['available', 'unsupported']) {
  test(`empty partial coverage stays visible until an ${availability} refresh finishes`, async ({ page }) => {
    let truncated = true;
    await openMySky(page, () => ({ availability: truncated ? 'available' : availability, alerts: [], truncated }));
    const home = page.locator('#weatherHome');
    await expect(home.getByRole('status').filter({ hasText: partialCoverage })).toBeVisible();
    await home.locator('[data-home-open]').click();
    const detail = page.locator('#weatherDetail');
    const status = detail.getByRole('status').filter({ hasText: partialCoverage });
    await expect(status).toBeVisible();
    await expect(detail.locator('.weather-alert')).toHaveCount(0);

    truncated = false;
    const refresh = status.getByRole('button', { name: 'Refresh Public Alerts' });
    await refresh.focus();
    await refresh.press('Enter');
    await expect(detail.locator('.weather-alerts')).toHaveCount(0);
    await expect(detail.locator('.weather-hourly-open')).toBeFocused();
    await detail.locator('#weatherDetailBack').click();
    await expect(home).toBeVisible();
    await expect(home.locator('.weather-home-alert, .weather-home-alert-note')).toHaveCount(0);
  });
}

test('My Sky discloses partial coverage alongside a matched warning', async ({ page }) => {
  await openMySky(page, () => ({
    availability: 'available', truncated: true,
    alerts: [{
      id: 'wind-paris', event: 'Strong Wind Warning', severity: 'Severe',
      providerName: 'IFRC Alert Hub', sent: '2026-10-06T11:00:00Z', ends: '2026-10-06T13:00:00Z',
      description: 'Secure loose outdoor objects.',
      areas: [{ circles: [{ value: '48.85,2.35 20' }] }]
    }]
  }));
  const warning = page.locator('[data-primary-alert]');
  await expect(warning).toContainText('Strong Wind Warning');
  await expect(warning).toContainText(partialCoverage);
  await warning.focus();
  await expect(warning).toBeFocused();
  await warning.press('Enter');

  const detail = page.locator('#weatherDetail');
  await expect(detail.locator('.weather-alert.is-open')).toContainText('Secure loose outdoor objects.');
  await expect(detail.getByText(partialCoverage)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth)
  );
});
