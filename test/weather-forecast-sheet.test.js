'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const date = '2099-05-03';
const times = [8, 9, 10, 11, 12].map(hour => date + 'T' + String(hour).padStart(2, '0') + ':00');
const hourly = {
  time: times,
  temperature_2m: [1, '', 13, null, 20],
  apparent_temperature: [2, '', 0, null, 4],
  precipitation_probability: [0, '', 25, null, 0]
};

function render(daily, dayMode = 'actual') {
  const window = { DusklineWeather: { active: true, factories: {} } };
  window.DusklineWxMath = require('../src/js/core/wx-math');
  const context = vm.createContext({ window });
  for (const file of ['charts.js', 'forecast-sheet.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../src/js/features/weather', file), 'utf8');
    vm.runInContext(source, context);
  }
  const deps = {
    t: (_key, fallback) => fallback,
    escapeHtml: String,
    lang: () => 'en',
    localeTag: () => 'en-US',
    fmtTemp: value => value == null ? '—' : Math.round(value) + '°',
    fmtPrecip: String,
    formatClock: value => value.slice(11, 16),
    formatChartAxisHour: value => value.slice(11, 16),
    useF: () => false,
    condIcon: () => '',
    condLabel: () => 'Clear',
    dailyFieldAt: (forecast, field, index) => forecast[field]?.[index] ?? null
  };
  const { charts, forecastSheet } = window.DusklineWeather.factories;
  return forecastSheet({ ...deps, charts: charts(deps) }).render({
    daily, hourly, chartTz: 'UTC', selectedDayKey: date, selectedDayIndex: 0, selectedDayCode: 0,
    dayMode, sheetOptions: {}, currentDateKey: '2099-05-02', unitsPickerHtml: () => ''
  });
}

test('provider extrema widen the actual chart without creating hourly samples or guessing an extreme time', () => {
  const html = render({ temperature_2m_min: [0], temperature_2m_max: [35] });
  const points = JSON.parse(html.match(/data-pts='([^']+)'/)[1]);
  assert.deepEqual(points.map(point => point.v), [1, 13, 20]);
  const tickLabels = [...html.matchAll(/class="wx-chart-axis wx-chart-axis-y"[^>]*>([^<]+)/g)]
    .slice(0, 3).map(match => parseInt(match[1], 10));
  assert.ok(tickLabels[0] >= 35);
  assert.ok(tickLabels[2] <= 0);
  assert.match(html, /data-initial-readout="0° – 35°" data-initial-sub="Daily range"/);
  assert.doesNotMatch(html, /<small>08:00<\/small>/);
  assert.match(render({ temperature_2m_max: [20] }), /<small>12:00<\/small>/);
});

test('partial daily data and apparent values use actual hourly samples for their range', () => {
  assert.match(render({ temperature_2m_max: [35] }), /data-initial-readout="1° – 20°" data-initial-sub="Hourly Forecast"/);
  const html = render({ temperature_2m_min: [0], temperature_2m_max: [35] }, 'feels');
  assert.match(html, /data-initial-readout="0° – 4°" data-initial-sub="Hourly Forecast"/);
  const points = JSON.parse(html.match(/data-pts='([^']+)'/)[1]);
  assert.deepEqual(points.map(point => point.v), [2, 0, 4]);
  assert.match(html, /data-initial-readout="0% – 25%" data-initial-sub="Hourly Forecast"/);
  assert.match(html, />100%<\/text>/);
});
