'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const SunCalc = require('../assets/vendor/suncalc/suncalc.js');
const {wallClockInZoneToUtcMs} = require('../src/js/core/wx-math.js');
const window={DusklineWeather:{active:true}, SunCalc};
vm.runInNewContext(fs.readFileSync('src/js/features/weather/atmosphere.js','utf8'),{window});
vm.runInNewContext(fs.readFileSync('src/js/features/weather/planning.js','utf8'),{window});
test('rain planning reports the first upcoming window and preserves missing accumulation',()=>{
 const now=Date.parse('2026-10-06T08:00:00Z'),time=Array.from({length:6},(_,i)=>new Date(now+i*3600000).toISOString());
 const hourly={time,precipitation_probability:[0,45,70,10,90,90],precipitation:[null,null,null,null,null,null]};
 const result=window.DusklineWeather.planning.rainWindow(hourly,Date.parse,now);
 assert.equal(result.start,now+3600000);assert.equal(result.end,now+3*3600000);
 assert.equal(result.peak,70);assert.equal(result.amount,null);
 hourly.precipitation=[0,.3,.8,0,1,1];
 assert.equal(window.DusklineWeather.planning.rainWindow(hourly,Date.parse,now).amount,1.1);
 assert.equal(window.DusklineWeather.planning.rainWindow({time,precipitation_probability:Array(6).fill(null)},Date.parse,now),null);
});

test('rain planning never includes elapsed hours or extends past the next 24 hours',()=>{
 const now=Date.parse('2026-10-06T08:00:00Z'),time=Array.from({length:30},(_,i)=>new Date(now+(i-2)*3600000).toISOString());
 const result=window.DusklineWeather.planning.rainWindow({time,precipitation_probability:time.map(()=>70)},Date.parse,now);
 assert.equal(result.start,now);assert.equal(result.end,now+24*3600000);
});

test('Open-Meteo accumulation ends at the reported hour and gaps split windows', () => {
  const now = Date.parse('2026-10-06T14:00Z');
  const hourly = {
    time: [14, 15, 17].map(hour => '2026-10-06T' + hour + ':00Z'),
    precipitation_probability: [95, 90, 85], precipitation: [2, 3, 4]
  };
  const result = window.DusklineWeather.planning.rainWindow(hourly, Date.parse, now, true);
  assert.equal(result.start, now);
  assert.equal(result.end, now + 3600000);
  assert.equal(result.amount, 3);
});

test('partial hours retain probabilities without implying a remaining amount', () => {
  const now = Date.parse('2026-12-17T14:58Z');
  const hourly = {time: ['2026-12-17T15:00Z'], precipitation: [4], precipitation_probability: [80]};
  const plan = window.DusklineWeather.planning.rainWindow(hourly, Date.parse, now, true);
  assert.equal(plan.amount, null);
  assert.equal(plan.peak, 80);
  assert.equal(plan.end - plan.start, 120000);
});

test('Now uses observed zero values while saved and future hours keep their forecast', () => {
  const pack = {weather: {current: {temperature_2m: 0, weather_code: 0},
    hourly: {temperature_2m: [1], weather_code: [61], precipitation_probability: [0]}}};
  const {reading} = window.DusklineWeather.planning;
  const live = reading(pack, 0, 0, 1000);
  assert.equal(live.code, 0);
  assert.equal(live.temperature, 0);
  assert.equal(live.probability, 0);
  assert.equal(reading(pack, 0, 2000, 1000).code, 61);
  assert.equal(reading({...pack, stored: true}, 0, 0, 1000).temperature, 1);
});

const HOUR = 3600000;
const paris = {lat:48.85, lon:2.35};
const {windows} = window.DusklineWeather.planning;

function fairForecast(start, hours, source = 'open-meteo', city = paris) {
  const time = Array.from({length:hours + 1}, (_, i) => new Date(start + i * HOUR).toISOString());
  const values = value => time.map(() => value);
  return {
    fetchedAt:start, source, city,
    weather:{hourly:{
      time, temperature_2m:values(20), apparent_temperature:values(20), weather_code:values(0),
      precipitation_probability:values(0), precipitation:values(0), wind_speed_10m:values(0),
      wind_gusts_10m:values(0), cloud_cover:values(0), visibility:values(20000)
    }}
  };
}

test('fair conditions yield different full-hour daylight and stargazing windows', () => {
  const now = Date.parse('2026-10-10T05:00Z');
  const forecast = fairForecast(now, 34);
  assert.deepEqual(structuredClone(windows(forecast, Date.parse, now)), {
    outside:{start:Date.parse('2026-10-10T07:00Z'), end:Date.parse('2026-10-10T17:00Z')},
    stars:{start:Date.parse('2026-10-10T19:00Z'), end:Date.parse('2026-10-11T04:00Z')}
  });

  const polarDay = Date.parse('2026-06-21T00:00Z');
  const arctic = fairForecast(polarDay, 30, 'open-meteo', {lat:69.65, lon:18.96});
  assert.deepEqual(structuredClone(windows(arctic, Date.parse, polarDay + 1)), {
    outside:{start:polarDay + HOUR, end:polarDay + 24 * HOUR}, stars:null
  });
});

test('the visible full moon, cloud, and low or absent visibility suppress stargazing', () => {
  const moonlit = Date.parse('2026-10-26T01:00Z');
  assert.equal(windows(fairForecast(moonlit, 3), Date.parse, moonlit).stars, null);

  const now = Date.parse('2026-10-10T21:00Z');
  for (const [field, value] of [['cloud_cover', 26], ['cloud_cover', null], ['visibility', 8000],
    ['visibility', 0], ['visibility', null], ['wind_gusts_10m', 18]]) {
    const forecast = fairForecast(now, 3);
    forecast.weather.hourly[field].fill(value);
    assert.equal(windows(forecast, Date.parse, now).stars, null, field + ' ' + value);
  }
});

test('unsafe or incomplete forecast samples and active alerts suppress planning windows', () => {
  const now = Date.parse('2026-10-10T09:00Z');
  for (const [field, value] of [['weather_code', 45], ['wind_speed_10m', 9], ['wind_gusts_10m', 13],
    ['visibility', 4999], ['apparent_temperature', 31], ['precipitation_probability', null],
    ['precipitation', .11], ['precipitation', null]]) {
    const forecast = fairForecast(now, 2);
    forecast.weather.hourly[field].fill(value);
    assert.equal(windows(forecast, Date.parse, now).outside, null, field + ' ' + value);
  }
  const forecast = fairForecast(now, 2);
  for (const flags of [
    {offline:true}, {stored:true}, {error:true}, {fetchedAt:now - 600001},
    {alerts:[{ends:new Date(now + HOUR).toISOString()}]},
    {air:{current:{us_aqi:101}}},
    {air:{hourly:{time:[new Date(now + HOUR).toISOString()], european_aqi:[61]}}}
  ]) {
    assert.deepEqual(structuredClone(windows({...forecast, ...flags}, Date.parse, now)), {outside:null, stars:null});
  }
  forecast.alerts = [{ends:new Date(now).toISOString()}];
  assert.equal(windows(forecast, Date.parse, now).outside.start, now);
});

test('provider grids use the correct precipitation hour and reject mismatched enrichment', () => {
  const now = Date.parse('2026-10-10T09:00Z');
  const nws = fairForecast(now, 2, 'nws');
  const hourly = nws.weather.hourly;
  for (const field of ['apparent_temperature', 'precipitation', 'wind_gusts_10m', 'cloud_cover', 'visibility']) {
    delete hourly[field];
  }
  hourly.time = hourly.time.map((_, i) => '2026-10-10T' + (11 + i) + ':00:00+02:00');
  hourly.precipitation_probability[0] = 40;
  assert.equal(windows(nws, Date.parse, now).outside.start, now + HOUR);
  assert.equal(windows({...nws, source:'nws+om'}, Date.parse, now).outside, null);

  const hybrid = fairForecast(now, 2, 'nws+om');
  const merged = hybrid.weather.hourly;
  merged.precipitation_probability[0] = 40;
  merged.precipitation_probability[2] = 40;
  assert.equal(windows(hybrid, Date.parse, now).outside.start, now);
  assert.equal(windows(hybrid, Date.parse, now).outside.end, now + HOUR);
  merged.wind_gusts_10m = [0, 0];
  assert.equal(windows(hybrid, Date.parse, now).outside, null);
});

test('Open-Meteo forecast gaps and duplicate DST instants split windows', () => {
  const now = Date.parse('2026-10-10T09:00Z');
  const gapped = fairForecast(now, 4);
  gapped.weather.hourly.time = [0, 1, 3, 4, 5].map(i => new Date(now + i * HOUR).toISOString());
  assert.equal(windows(gapped, Date.parse, now).outside.end, now + HOUR);

  const spring = Date.parse('2026-03-08T05:00Z');
  // Keep the synthetic DST samples in daylight so the grid determines the first eligible hour.
  const transition = fairForecast(spring, 8, 'open-meteo', {lat:0, lon:120});
  transition.weather.hourly.time = transition.weather.hourly.time.map((_, i) => '2026-03-08T0' + i + ':00');
  const stamp = time => wallClockInZoneToUtcMs(time, 'America/New_York');
  assert.equal(stamp(transition.weather.hourly.time[1]), stamp(transition.weather.hourly.time[2]));
  assert.equal(windows(transition, stamp, spring).outside.start, Date.parse('2026-03-08T07:00Z'));
});
