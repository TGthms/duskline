'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {DusklineWeather:{active:true}, SunCalc:require('../assets/vendor/suncalc/suncalc.js')};
vm.runInNewContext(fs.readFileSync('src/js/features/weather/atmosphere.js','utf8'), {window});
const {lighting, astronomy} = window.DusklineWeather.atmosphere;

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
