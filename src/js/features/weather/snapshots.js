'use strict';
/* Small, bounded local forecast history. Alerts are deliberately never persisted. */
(function (global) {
  var W = global.DusklineWeather;
  if (!W || !W.active) return;

  W.factories.snapshots = function createSnapshotStore(deps) {
    const KEY = 'duskline-weather-snapshots-v1';
    const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
    const MAX_COUNT = 34;
    const cityKey = deps.cityKey;
    const sameCity = deps.sameCity;
    const storage = deps.storage;
    const now = deps.now || Date.now;

    function read() {
      try {
        const parsed = JSON.parse(storage.getItem(KEY) || '{}');
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.packs)) return [];
        return parsed.packs.filter(function (pack) {
          return pack && pack.city && pack.weather && Number.isFinite(pack.fetchedAt)
            && now() - pack.fetchedAt < MAX_AGE;
        }).slice(0, MAX_COUNT);
      } catch (e) { return []; }
    }

    const all = read();
    const signatures = new Map();
    // Compare against one earlier set of daily highs/lows in memory. Seed it
    // from the existing offline forecast without storing another history.
    const references = new Map();
    function rememberDaily(previous, pack, key) {
      const source = pack.source;
      if (!source || pack.stored || pack.light || pack.needsEnrich) return;
      const prior = references.get(key);
      const zone = pack.weather.timezone || pack.city.tz;
      if (prior && prior.source === source && prior.zone === zone && pack.fetchedAt - prior.at < 86400000) return;
      references.delete(key);
      const daily = previous?.weather?.daily;
      if (!Array.isArray(daily?.time) || previous.light || previous.needsEnrich ||
          previous.source !== source || (previous.weather.timezone || previous.city.tz) !== zone ||
          previous.fetchedAt >= pack.fetchedAt || pack.fetchedAt - previous.fetchedAt >= 86400000) return;
      const days = new Map();
      daily.time.forEach((date,i) => {
        const high = daily.temperature_2m_max?.[i], low = daily.temperature_2m_min?.[i];
        if (Number.isFinite(high) && Number.isFinite(low) && low <= high) days.set(date, {high, low});
      });
      if (days.size) references.set(key, {at:previous.fetchedAt, source, zone, days});
      if (references.size > MAX_COUNT) references.delete(references.keys().next().value);
    }
    function earlier(pack, date) {
      if (!pack?.city || pack.stored || pack.error || pack.light || pack.needsEnrich) return null;
      const prior = references.get(cityKey(pack.city));
      if (!prior || prior.source !== pack.source || prior.zone !== (pack.weather?.timezone || pack.city.tz) ||
          pack.fetchedAt - prior.at < 3600000 ||
          now() - prior.at >= 86400000) return null;
      const day = prior.days.get(date);
      return day ? {...day, at:prior.at} : null;
    }
    let writePending=false,lastKey='';
    function flush() {
      if(!writePending) return;
      writePending=false;
      const next=all.filter(pack=>now()-pack.fetchedAt<MAX_AGE);
      while(next.length) {
        try {storage.setItem(KEY,JSON.stringify({version:1,packs:next}));all.splice(0,all.length,...next);return;}
        catch(error) {
          const drop=next.findIndex(pack=>cityKey(pack.city)!==lastKey);
          if(drop<0) return;
          signatures.delete(cityKey(next[drop].city));next.splice(drop,1);
        }
      }
      try {storage.setItem(KEY,JSON.stringify({version:1,packs:[]}));}catch(error){}
    }
    function requestWrite() {
      if(writePending) return;
      writePending=true;
      if(typeof deps.schedule === 'function') deps.schedule(flush);
      else flush();
    }
    function save(pack,opts) {
      if(!pack || !pack.city || !pack.weather || !pack.fetchedAt || pack.error) return;
      opts=opts || {};
      const key=cityKey(pack.city),index=all.findIndex(p=>cityKey(p.city)===key),previous=all[index];
      rememberDaily(previous,pack,key);
      const snapshot={city:pack.city,weather:pack.weather,air:pack.air || null,fetchedAt:pack.fetchedAt,
        source:pack.source || 'open-meteo',needsEnrich:!!pack.needsEnrich,light:!!pack.light,
        visited:!!opts.visited || !!(previous && previous.visited)};
      const signature=JSON.stringify(snapshot);
      if(signatures.get(key)===signature) return;
      signatures.set(key,signature);lastKey=key;
      const next=all.filter(p=>cityKey(p.city)!==key);
      if(opts.visited) next.unshift(snapshot);
      else if(index>=0) next.splice(index,0,snapshot);
      else next.push(snapshot);
      next.length=Math.min(next.length,MAX_COUNT);all.splice(0,all.length,...next);
      requestWrite();
    }
    function find(city) {
      const hit = all.find(function (pack) { return sameCity(pack.city, city) && now() - pack.fetchedAt < MAX_AGE; });
      return hit ? Object.assign({}, hit, { stored: true }) : null;
    }
    function forget(city) {
      if (!city) return;
      signatures.delete(cityKey(city));
      references.delete(cityKey(city));
      const next = all.filter(function (pack) { return !sameCity(pack.city, city); });
      all.splice(0, all.length, ...next);
      requestWrite();
    }
    return { all: all, save: save, find: find, forget: forget, flush:flush, earlier };
  };
})(window);
