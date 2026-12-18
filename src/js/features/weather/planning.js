'use strict';
/* Forecast planning uses model hours, never promises minute-level rain timing. */
(function (global) {
  const W=global.DusklineWeather;
  if (!W) return;
  function rainWindow(hourly,stamp,now,endsAtStamp = false) {
    const times=hourly.time || [],probabilities=hourly.precipitation_probability || [],amounts=hourly.precipitation || [];
    let start=null,end=null,peak=0,total=0,complete=true;
    for(let i=0;i<times.length;i++) {
      // Open-Meteo timestamps close the preceding interval. NWS periods start at the stamp.
      const at = stamp(times[i]) - (endsAtStamp ? 3600000 : 0);
      if (!Number.isFinite(at) || at + 3600000 <= now || at >= now + 24 * 3600000) continue;
      if (end != null && at !== end) break;
      const raw=probabilities[i],probability=raw == null || raw === '' ? NaN : Number(raw);
      if(!Number.isFinite(probability) || probability<40) {if(start != null) break;continue;}
      if(start == null) start=Math.max(now,at);
      end=Math.min(at+3600000,now+24*3600000);peak=Math.max(peak,probability);
      // Hourly totals cannot be attributed to the unelapsed part of a clipped hour.
      if (at < now || at + 3600000 > now + 24 * 3600000) complete = false;
      if(amounts[i] != null && amounts[i] !== '' && Number.isFinite(Number(amounts[i]))) total+=Number(amounts[i]);
      else complete=false;
    }
    return start == null ? null : {start,end,peak,amount:complete?total:null};
  }
  function reading(pack, index, stamp, now) {
    const {current, hourly} = pack.weather;
    const live = !pack.stored && stamp <= now && stamp > now - 3600000;
    return {
      live,
      code: (live ? current.weather_code : null) ?? hourly.weather_code?.[index],
      temperature: (live ? current.temperature_2m : null) ?? hourly.temperature_2m?.[index],
      probability: hourly.precipitation_probability?.[index]
    };
  }
  W.planning = {rainWindow, reading};
})(window);
