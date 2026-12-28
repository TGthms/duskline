'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {DusklineWeather:{active:true}, SunCalc:require('../assets/vendor/suncalc/suncalc.js')};
vm.runInNewContext(fs.readFileSync('src/js/features/weather/atmosphere.js','utf8'), {window});
const {lighting, astronomy, goldenHours} = window.DusklineWeather.atmosphere;

test('sun crosses above the city without jumping at noon', () => {
  const opts = {sunrise:0, sunset:43200000};
  const before = lighting(0, false, {...opts,at:21599000});
  const after = lighting(0, false, {...opts,at:21601000});
  assert.ok(before.x < 50 && after.x > 50 && after.x - before.x < .01);
  assert.ok(before.y < 0);
  assert.ok(lighting(0, false, {...opts,at:0}).warmth > .9);
});

test('lunar visibility follows the observer and twilight dims stars', () => {
  const at = Date.parse('2026-10-24T22:00:00Z');
  const near = astronomy(at, 48.85, 2.35);
  assert.ok(near.fraction > .9 && near.moonElevation > 0);
  assert.equal(lighting(0, true, {at, lat:48.85, lon:2.35}).moonVisible, true);
  assert.equal(lighting(0, true, {at, lat:-48.85, lon:-177.65}).moonVisible, false);
  assert.ok(lighting(0, true, {at,usAqi:300}).stars < lighting(0, true, {at,usAqi:30}).stars);
  assert.equal(lighting(0, true, {at, sunrise:at, sunset:at+36000000}).stars, 0);
  assert.equal(lighting(0, false, {at,visibility:0}).haze, .85);
});

test('golden hours follow the civil day across DST and the date line', () => {
  for (const [start, end, lat, lon] of [
    ['2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z', 48.85, 2.35],
    ['2026-09-26T11:15:00Z', '2026-09-27T10:15:00Z', -43.95, -176.55],
    ['2026-10-24T10:00:00Z', '2026-10-25T10:00:00Z', 1.87, -157.39]
  ]) {
    const first = Date.parse(start);
    const last = Date.parse(end);
    const times = window.SunCalc.getTimes(new Date((first + last) / 2), lat, lon);
    const ranges = goldenHours(first, last, lat, lon);
    assert.deepEqual(structuredClone(ranges), [
      [+times.sunrise, +times.goldenHourEnd], [+times.goldenHour, +times.sunset]
    ]);
  }
});

test('golden hours clip midnight sun to the city day and handle missing crossings', () => {
  const start = Date.parse('2026-06-20T22:00:00Z');
  const end = Date.parse('2026-06-21T22:00:00Z');
  const lat = 69.65;
  const lon = 18.96;
  const times = window.SunCalc.getTimes(new Date((start + end) / 2), lat, lon);
  assert.equal(Number.isNaN(+times.sunrise), true);
  assert.deepEqual(structuredClone(goldenHours(start, end, lat, lon)), [
    [start, +times.goldenHourEnd], [+times.goldenHour, end]
  ]);

  const equinox = Date.parse('2026-03-22T00:00:00Z');
  const winter = Date.parse('2026-12-21T00:00:00Z');
  const day = 86400000;
  assert.deepEqual(structuredClone(goldenHours(equinox, equinox + day, 90, 0)), [[equinox, equinox + day]]);
  assert.equal(goldenHours(winter, winter + day, 90, 0).length, 0);
});

test('golden hours include a late sunset from the previous solar day', () => {
  const start = Date.parse('2026-05-17T22:00:00Z');
  const end = Date.parse('2026-05-18T22:00:00Z');
  const day = end - start;
  const lat = 69.65;
  const lon = 18.96;
  const midpoint = (start + end) / 2;
  const previous = window.SunCalc.getTimes(new Date(midpoint - day), lat, lon);
  const today = window.SunCalc.getTimes(new Date(midpoint), lat, lon);
  assert.deepEqual(structuredClone(goldenHours(start, end, lat, lon)), [
    [start, +previous.sunset], [+today.sunrise, +today.goldenHourEnd], [+today.goldenHour, end]
  ]);
});

test('bright accents cross the meridian at the appropriate sidereal hour', () => {
  const {visibleStars} = window.DusklineWeather.atmosphere;
  const at = Date.UTC(2000,0,1,12);
  // At J2000, choose the meridian where Sirius is due south at the equator.
  const longitude = 101.29 - 18.697375 * 15;
  const sirius = visibleStars(at,0,longitude).find(star=>star.magnitude === -1.46);
  assert.ok(Math.abs(sirius.altitude - 73.28) < .01);
  assert.ok(Math.abs(sirius.azimuth - 180) < .01);
  assert.equal(visibleStars(at,0,longitude + 180).some(star=>star.magnitude === -1.46),false);
  assert.equal(visibleStars(at + 12 * 3600000,0,longitude).some(star=>star.magnitude === -1.46),false);
  assert.equal(visibleStars(at,NaN,10).length,0);
  for (const star of visibleStars(at,90,0)) {
    assert.ok(star.altitude > 0 && star.altitude <= 90);
    assert.ok(star.azimuth >= 0 && star.azimuth < 360);
  }
});
