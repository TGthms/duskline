'use strict';
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  const degrees = 180 / Math.PI;
  const unit = n => Math.min(1, Math.max(0, n));

  function astronomy(at, lat, lon) {
    if (!global.SunCalc || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const date = new Date(at);
    const sun = global.SunCalc.getPosition(date, lat, lon);
    const moon = global.SunCalc.getMoonPosition(date, lat, lon);
    const light = global.SunCalc.getMoonIllumination(date);
    return {
      elevation: sun.altitude * degrees,
      moonElevation: moon.altitude * degrees,
      moonX: 50 + 35 * Math.sin(moon.azimuth),
      // The canvas shades the right limb when waxing and the left when waning.
      rotation: (light.phase < .5 ? -90 : 90) - (light.angle - moon.parallacticAngle) * degrees,
      phase: light.phase, fraction: light.fraction
    };
  }

  function lighting(code, night, opts) {
    const at = opts.at ?? Date.now();
    const bodies = astronomy(at, opts.lat, opts.lon);
    const daylight = opts.sunset - opts.sunrise;
    const solar = daylight > 0 && daylight < 86400000;
    const progress = unit(solar ? (at - opts.sunrise) / daylight : ((opts.hour ?? 12) - 6) / 14);
    const edge = Math.min(at - opts.sunrise, opts.sunset - at) / 60000;
    const elevation = bodies?.elevation ?? (solar ? edge / 5 : night ? -24 : 45);
    const twilight = unit((elevation + 12) / 11);
    const warmth = twilight * unit((13 - elevation) / 12);
    // At noon the sun arcs above the viewport, clear of the city name.
    const arc = Math.sin(progress * Math.PI);
    const x = 50 - 41 * Math.cos(progress * Math.PI);
    const y = 215 - arc * 100 - 215 * arc ** 5;
    const moonVisible = night && (!bodies || (bodies.moonElevation > .133 && bodies.fraction > .003));
    const moonX = bodies?.moonX ?? 82;
    const cloud = Number.isFinite(opts.cloud) ? unit(opts.cloud / 100) : [0, .16, .52, 1][code] ?? 1;
    const pollution = Number.isFinite(opts.usAqi) ? unit((opts.usAqi - 60) / 240) : 0;
    const mist = Number.isFinite(opts.visibility) && opts.visibility >= 0 ? unit(1 - opts.visibility / 10000) : 0;
    const damp = Number.isFinite(opts.temperature) && Number.isFinite(opts.dewPoint)
      ? unit(1 - (opts.temperature - opts.dewPoint) / 5) : 0;
    const haze = code <= 3 ? Math.max(pollution * (.42 + mist * .3), mist * .85, damp * .15) : 0;
    const glare = moonVisible ? bodies?.fraction ?? 0 : 0;
    return {
      bodies, moonVisible, cloud, haze, warmth, twilight,
      x: night ? (moonX < 50 ? Math.min(19, moonX) : Math.max(81, moonX)) : x,
      y: night ? 182 - unit((bodies?.moonElevation ?? 40) / 68) * 80 : y,
      stars: (1 - twilight) * (1 - glare * .46) * (1 - cloud * .74) * (1 - haze * .88),
      horizon: night ? (progress < .5 ? 8 : 92) : x
    };
  }
  W.atmosphere = {astronomy, lighting};
})(window);
