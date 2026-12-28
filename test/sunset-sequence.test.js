'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const SunCalc = require('../assets/vendor/suncalc/suncalc.js');
const source = fs.readFileSync('src/js/features/weather/atmosphere.js', 'utf8');

function init(sun = SunCalc) {
  const window = {DusklineWeather:{active:true}, SunCalc:sun};
  vm.runInNewContext(source, {window});
  return window.DusklineWeather.atmosphere.sunsetSequence;
}

test('sunset sequence follows instants across the date line and places missing sunsets last', () => {
  const sequence = init();
  const paris = {name:'Paris', lat:48.85, lon:2.35};
  const fiji = {name:'Suva', lat:-18.14, lon:178.44};
  const kiritimati = {name:'Kiritimati', lat:1.87, lon:-157.39};
  const tromso = {name:'Tromsø', lat:69.65, lon:18.96};
  const invalid = {name:'Unknown', lat:null, lon:0};
  const cities = [tromso, paris, fiji, kiritimati, invalid];
  const result = sequence(cities, Date.parse('2026-06-21T04:45:00Z'));

  assert.deepEqual(structuredClone(result), [
    {city:kiritimati, at:Date.parse('2026-06-21T04:39:19.178Z')},
    {city:fiji, at:Date.parse('2026-06-21T05:40:19.801Z')},
    {city:paris, at:Date.parse('2026-06-21T19:58:58.602Z')},
    {city:tromso, at:null},
    {city:invalid, at:null}
  ]);
  assert.equal(result[0].city, kiritimati);
  assert.equal(cities[0], tromso);
});

test('sunset sequence includes the previous solar day until the 20-minute cutoff', () => {
  const sequence = init();
  const city = {lat:-66.15, lon:0};
  const sunset = Date.parse('2026-01-02T00:00:27.451Z');
  const cutoff = sunset + 20 * 60000;

  assert.equal(sequence([city], cutoff)[0].at, sunset);
  assert.ok(sequence([city], cutoff + 1)[0].at > cutoff);
});

test('sunset sequence reuses daily calculations without caching stale ordering', () => {
  let calls = 0;
  const sequence = init({getTimes(...args) {
    calls++;
    return SunCalc.getTimes(...args);
  }});
  const paris = {lat:48.85, lon:2.35};
  const london = {lat:51.51, lon:-.13};
  const cities = [london, paris];
  const sunset = sequence(cities, Date.parse('2026-06-21T19:50:00Z'))[0];
  assert.equal(sunset.city, paris);
  const initialCalls = calls;
  assert.ok(initialCalls > 0);
  assert.equal(sequence(cities, sunset.at + 21 * 60000)[0].city, london);
  assert.equal(calls, initialCalls);

  const tomorrow = sequence(cities, Date.parse('2026-06-22T19:50:00Z'))[0];
  assert.equal(tomorrow.city, paris);
  assert.ok(tomorrow.at > sunset.at);
  assert.ok(calls > initialCalls);
});
