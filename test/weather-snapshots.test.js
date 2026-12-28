'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/js/features/weather/snapshots.js'), 'utf8');

function factory() {
  const window = { DusklineWeather: { active: true, factories: {} } };
  vm.runInNewContext(source, { window });
  return window.DusklineWeather.factories.snapshots;
}

test('saved forecasts survive reload without persisting alerts and expire after a week', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value)
  };
  const cityKey = c => `${c.lat},${c.lon}`;
  const sameCity = (a, b) => !!(a && b && cityKey(a) === cityKey(b));
  const create = factory();
  const now = 1_800_000_000_000;
  const deps = { storage, cityKey, sameCity, now: () => now };
  const city = { name: 'Boston', lat: 42.36, lon: -71.06 };
  const store = create(deps);
  store.save({ city, weather: { current: { temperature_2m: 18 } }, alerts: [{ event: 'Old alert' }], fetchedAt: now }, { visited: true });
  const restored = create(deps).find(city);
  assert.equal(restored.stored, true);
  assert.equal(restored.weather.current.temperature_2m, 18);
  assert.equal(restored.alerts, undefined);
  assert.equal(restored.visited, true);
  assert.equal(create({ ...deps, now: () => now + 8 * 86400000 }).find(city), null);
  store.forget(city);
  assert.equal(create(deps).find(city), null);
});

test('full storage drops older forecasts and keeps the newest one', () => {
  const values = new Map();
  let maxLength = Infinity;
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => {
      if (value.length > maxLength) throw new Error('QuotaExceededError');
      values.set(key, value);
    }
  };
  const cityKey = c => String(c.lat);
  const sameCity = (a, b) => !!(a && b && a.lat === b.lat);
  const store = factory()({ storage, cityKey, sameCity, now: () => 1000 });
  const one = { city: { name: 'A', lat: 1 }, weather: { current: { temperature_2m: 10 } }, fetchedAt: 1000 };
  const two = { city: { name: 'B', lat: 2 }, weather: { current: { temperature_2m: 11 } }, fetchedAt: 1000 };
  store.save(one);
  maxLength = values.values().next().value.length + 10;
  store.save(two);
  assert.equal(store.all.length, 1);
  assert.equal(store.find(two.city).weather.current.temperature_2m, 11);
  assert.equal(store.find(one.city), null);
});

test('snapshot writes coalesce away from UI work and flush explicitly before leaving',()=>{
 let writes=0,scheduled;const values=new Map(),city={name:'Paris',lat:48.85,lon:2.35},now=Date.now();
 const store=factory()({cityKey:c=>c.name,sameCity:(a,b)=>a.name===b.name,storage:{getItem:k=>values.get(k),setItem:(k,v)=>{writes++;values.set(k,v);}},schedule:write=>{scheduled=write;}});
 const pack={city,weather:{current:{temperature_2m:20}},fetchedAt:now};
 store.save(pack);store.save({...pack,weather:{current:{temperature_2m:21}}});
 assert.equal(writes,0);assert.equal(store.find(city).weather.current.temperature_2m,21);
 store.flush();assert.equal(writes,1);scheduled();assert.equal(writes,1);
});

test('earlier daily readings use the same provider and date and expire without persisting a second copy',()=>{
  const city={name:'Tokyo'}, start=Date.parse('2026-10-06T13:00Z'),hour=3600000;
  let time=start, stored;
  const deps={storage:{getItem:()=>stored,setItem:(_,value)=>{stored=value;}},
    cityKey:c=>c.name,sameCity:(a,b)=>a.name===b.name,now:()=>time};
  const create=factory();
  let store=create(deps);
  const day='2026-10-07';
  function save(high,source='open-meteo') {
    const pack={city,source,fetchedAt:time,weather:{timezone:'Asia/Tokyo',
      daily:{time:[day,'2026-10-08'],temperature_2m_max:[high,null],temperature_2m_min:[0,0]}}};
    store.save(pack);
    return pack;
  }
  save(12);
  store=create(deps);
  time+=hour/2;
  assert.equal(store.earlier(save(14),day),null);
  time+=hour;
  const pack=save(16);
  assert.deepEqual({...store.earlier(pack,day)},{high:12,low:0,at:start});
  assert.equal(store.earlier(pack,'2026-10-08'),null);
  assert.equal(store.earlier({...pack,stored:true},day),null);
  assert.equal(create(deps).earlier(pack,day),null);
  assert.equal(store.earlier({...pack,source:'nws'},day),null);
  time+=24*hour;
  assert.equal(store.earlier(pack,day),null);
  save(18);
  time+=hour;
  const fresh=save(21);
  assert.equal(store.earlier(fresh,day).high,18);
  const reassigned={...fresh,weather:{...fresh.weather,timezone:'Pacific/Honolulu'}};
  assert.equal(store.earlier(reassigned,day),null);
  store.save(reassigned);
  assert.equal(store.earlier(reassigned,day),null);
  assert.equal(store.earlier(fresh,day),null);
  store.forget(city);
  assert.equal(store.earlier(fresh,day),null);
});
