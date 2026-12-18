'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const window={DusklineWeather:{}};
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
