'use strict';
/* Duskline — weather/sky.js */
(function (global) {
  var W = global.DusklineWeather;
  if (!W || !W.active) return;

  W.factories.sky = function createSkyModule(deps) {
    deps = deps || {};
    function motionLevel() {
      if (typeof deps.motionLevel === 'function') return deps.motionLevel();
      return 'full';
    }
    function motionFull() { return motionLevel() === 'full'; }
    var WEATHER_STATIC_LIST_FX = deps.staticListFx !== false;

    const SKY_MODES = ['day', 'night', 'cloud', 'overcast', 'rain', 'storm', 'snow', 'fog'];

    function rainSkewDeg(windDeg, speed) {
      if (speed === 0) return 0;
      if (windDeg == null || !Number.isFinite(Number(windDeg))) return -7;
      const d = ((Number(windDeg) % 360) + 360) % 360;
      // Wind direction is where the wind comes from.
      const strength = Number.isFinite(speed) ? Math.min(16, Math.max(0,speed)*1.7) : 7;
      return -Math.sin(d * Math.PI / 180) * strength;
    }

    function clearSkyModeClasses(host) {
      if (!host) return;
      for (let i = 0; i < SKY_MODES.length; i++) {
        host.classList.remove('wx-sky--' + SKY_MODES[i]);
      }
    }

    function clearStormExposure(storm) {
      storm.wrap.classList.remove('is-exposed');
      if (storm.exposure) {
        storm.exposure.onfinish = null;
        storm.exposure.cancel();
      }
      storm.channel?.cancel();
      storm.bolt?.remove();
      storm.exposure = null;
      storm.channel = null;
      storm.bolt = null;
    }

    function stopStormFx(host) {
      const storm = host?._wxStorm;
      if (!storm) return;
      clearTimeout(storm.next);
      clearStormExposure(storm);
      delete host._wxStorm;
    }

    function randRange(a, b) {
      return a + Math.random() * (b - a);
    }

    function boltSegment(x0, y0, x1, y1, depth) {
      const points = [[x0, y0]];
      // Bigger deviations shape the main bends. Finer ones roughen the channel.
      function trace(ax, ay, bx, by, remaining) {
        const dx = bx - ax;
        const dy = by - ay;
        if (remaining === 0 || Math.hypot(dx, dy) < 1.6) {
          points.push([bx, by]);
          return;
        }
        const offset = randRange(-.23, .23);
        const fraction = randRange(.35, .65);
        const mx = ax + dx * fraction - dy * offset;
        const my = ay + dy * fraction + dx * offset;
        trace(ax, ay, mx, my, remaining - 1);
        trace(mx, my, bx, by, remaining - 1);
      }
      trace(x0, y0, x1, y1, depth);
      return points;
    }

    function makeBolt(direction) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'wx-lightning-bolt');
      svg.setAttribute('viewBox', '0 0 240 160');
      svg.setAttribute('aria-hidden', 'true');
      const sideways = Math.random() < .46;
      const main = boltSegment(120, 36, 120 + direction * randRange(24, 88),
        sideways ? randRange(47, 77) : randRange(99, 145), 5);

      function addChannel(points, fork = false) {
        const d = points.map(([x, y], index) => (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
        for (const stroke of ['wx-bolt-glow', 'wx-bolt-core']) {
          const path = document.createElementNS(NS, 'path');
          path.setAttribute('d', d);
          path.setAttribute('class', stroke + (fork ? ' wx-bolt-fork' : ''));
          svg.appendChild(path);
        }
      }

      addChannel(main);
      const forkCount = Math.random() < .55 ? 2 : 1;
      for (let i = 0; i < forkCount; i++) {
        // Take separate junctions along the trunk and let the branches taper
        // away from its direction. A return stroke uses the same channels.
        const at = Math.floor(main.length * randRange(.22 + i * .31, .49 + i * .31));
        const [x, y] = main[at];
        const side = sideways ? direction : i === 0 ? -direction : direction;
        const branch = boltSegment(x, y, x + side * randRange(17, 36), y + randRange(13, 37), 3);
        addChannel(branch, true);
        if (i === 0 && Math.random() < .34) {
          const [bx, by] = branch[Math.floor(branch.length * .58)];
          addChannel(boltSegment(bx, by, bx - side * randRange(5, 16), by + randRange(8, 17), 2), true);
        }
      }
      return svg;
    }

    function exposeStorm(wrap, storm) {
      if (storm.exposure) clearStormExposure(storm);
      const visible = Math.random() < .26;
      const restrike = Math.random() < (visible ? .57 : .28);
      const strength = visible ? randRange(.45, .63) : randRange(.27, .46);
      const lead = randRange(20, 44);
      const peak = lead + randRange(18, 36);
      const fade = peak + randRange(44, 73);
      const echo = fade + randRange(31, 65);
      const duration = (restrike ? echo : fade) + randRange(94, 164);
      const position = Math.random();
      const direction = position < .5 ? -1 : 1;
      // Visible filaments run outward from the sides of the centered hero.
      const x = visible ? (direction < 0 ? 18 : 58) + position * 24 : 14 + position * 72;
      const y = visible ? randRange(34, 65) : randRange(34, 113);
      wrap.style.setProperty('--wx-bolt-x', x + '%');
      wrap.style.setProperty('--wx-bolt-y', y + 'px');
      wrap.style.setProperty('--wx-flash-width', randRange(17, 33) + 'vw');
      wrap.style.setProperty('--wx-flash-height', randRange(63, 112) + 'px');

      function pulse(amplitude, leader, afterglow, returnStroke, end) {
        const frames = [
          { opacity: 0, offset: 0 },
          { opacity: leader, offset: lead / duration },
          { opacity: amplitude, offset: peak / duration, easing: 'ease-out' },
          { opacity: afterglow, offset: fade / duration }
        ];
        if (restrike) {
          frames.push({ opacity: afterglow, offset: (echo - 13) / duration },
            { opacity: returnStroke, offset: echo / duration, easing: 'ease-out' });
        }
        frames.push({ opacity: 0, offset: end / duration });
        return frames;
      }

      wrap.classList.add('is-exposed');
      if (visible) {
        const bolt = makeBolt(direction);
        storm.bolt = bolt;
        wrap.appendChild(bolt);
        // The narrow channel disappears sooner than light scattered by clouds.
        const cutoff = (restrike ? echo : fade) + 31;
        storm.channel = bolt.animate(pulse(.69, .09, 0, .38, cutoff), duration);
      }
      const flash = wrap.querySelector('.wx-lightning-flash');
      storm.exposure = flash.animate(pulse(strength, strength * .13, strength * .16,
        strength * randRange(.34, .54), duration), duration);
      storm.exposure.onfinish = () => clearStormExposure(storm);
    }

    function stormIsVisible(host) {
      return host?.isConnected && !document.hidden && motionFull() &&
        host.classList.contains('wx-sky--storm') &&
        !host.closest('.wx-below-hero, .wx-sheet-open, .weather-map-open');
    }

    function armStormFx(host) {
      if (!stormIsVisible(host)) {
        stopStormFx(host);
        return;
      }
      // Forecast refreshes can repaint the same visible storm.
      if (host._wxStorm) return;
      const wrap = host.querySelector('.wx-lightning');
      if (!wrap) return;
      const storm = host._wxStorm = { wrap };
      const fire = function () {
        if (!stormIsVisible(host) || !wrap.isConnected) {
          stopStormFx(host);
          return;
        }
        exposeStorm(wrap, storm);
        const heavy = host.dataset.wxIntensity === 'heavy';
        storm.next = window.setTimeout(fire, heavy ? randRange(8500, 19000) : randRange(14000, 34000));
      };
      storm.next = window.setTimeout(fire, randRange(4600, 9100));
    }

    function celestialPos(hour, isRow) {
      const night = hour < 5.5 || hour >= 20;
      if (night) {
        // Moon drifts across evening sky by hour
        const t = hour >= 20 ? (hour - 20) / 9.5 : (hour + 4) / 9.5;
        const left = 18 + t * 55;
        const top = 18 + Math.sin(t * Math.PI) * 8;
        return { left, top, size: isRow ? 36 : 72, night: true };
      }
      // Solar day ~5:30–20:00 → t 0..1
      const t = Math.max(0, Math.min(1, (hour - 5.5) / 14.5));
      const left = 6 + t * 72; // morning left → afternoon right
      // Arc: high near noon
      const top = 48 - Math.sin(t * Math.PI) * 38; // noon ~10%, ends ~48%
      const noonBoost = Math.sin(t * Math.PI);
      const size = isRow
        ? (32 + noonBoost * 14)
        : (70 + noonBoost * 50);
      return { left, top, size, night: false, t };
    }

    function skyFor(code, hour, seed, nightOverride) {
      const night = typeof nightOverride === "boolean" ? nightOverride : hour < 6 || hour >= 20;
      // Small per-city hue shift so identical conditions still differ
      const s = ((seed || 0) % 7) - 3; // -3..3
      const shift = (hex, n) => {
        // lightweight RGB nudge
        try {
          const h = hex.replace('#', '');
          let r = parseInt(h.slice(0, 2), 16);
          let g = parseInt(h.slice(2, 4), 16);
          let b = parseInt(h.slice(4, 6), 16);
          r = Math.max(0, Math.min(255, r + n * 4));
          g = Math.max(0, Math.min(255, g + n * 2));
          b = Math.max(0, Math.min(255, b - n * 3));
          return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
        } catch (e) { return hex; }
      };
      if (code >= 95) return { c1: shift('#1a1428', s), c2: shift('#0a0612', s), fx: 'storm' };
      // Snow 71–77 / snow showers 85–86 (do not catch rain showers 80–82)
      if ((code >= 71 && code < 80) || (code >= 85 && code < 90)) {
        return { c1: shift('#3d4f66', s), c2: shift('#1c2533', s), fx: 'snow' };
      }
      // Drizzle/rain 51–67, rain showers 80–82
      if ((code >= 51 && code < 70) || (code >= 80 && code < 85)) {
        return { c1: shift('#2c3e50', s), c2: shift('#1a252f', s), fx: 'rain' };
      }
      if (code === 45 || code === 48) return { c1: shift('#4a5560', s), c2: shift('#2a3038', s), fx: 'fog' };
      if (code >= 2) {
        return night
          ? { c1: shift('#1e2a44', s), c2: shift('#0c1220', s), fx: 'cloud' }
          : { c1: shift('#5b86b8', s), c2: shift('#2c4870', s), fx: 'cloud' };
      }
      // Clear: palette follows local time (not one flat blue for every city)
      if (night) return { c1: shift('#0b1a3a', s), c2: shift('#050b18', s), fx: 'clear-night' };
      if (hour < 8) return { c1: shift('#e8926a', s), c2: shift('#5a7eb8', s), fx: 'clear-dawn' };
      if (hour < 10) return { c1: shift('#5aaed8', s), c2: shift('#2d74b0', s), fx: 'clear' };
      if (hour < 15) return { c1: shift('#3b8ec4', s), c2: shift('#155890', s), fx: 'clear' };
      if (hour < 17.5) return { c1: shift('#4a8fbf', s), c2: shift('#245a88', s), fx: 'clear' };
      return { c1: shift('#e88858', s), c2: shift('#4a5a9a', s), fx: 'clear-dusk' };
    }

    /** 0–1 precip visual intensity from WMO code + optional mm amount. */
    function precipIntensity(code, precipMm) {
      const c = code || 0;
      let base = 0;
      if (c >= 95) base = c === 95 ? .58 : c === 96 ? .7 : .94;
      else if (c === 82 || c === 65 || c === 67) base = 0.92;
      else if (c === 81 || c === 63 || c === 55 || c === 57) base = 0.68;
      else if (c === 80 || c === 61 || c === 53) base = 0.48;
      else if (c >= 51 && c < 60) base = 0.32;
      else if (c === 75 || c === 86) base = .92;
      else if (c === 71 || c === 77) base = .32;
      else if (c >= 80 && c < 90) base = 0.58;
      else if (c >= 61 && c < 70) base = 0.55;
      else if (c >= 71 && c < 80) base = 0.5; // snow
      else return 0;
      if (precipMm != null && precipMm > 0) {
        base = Math.min(1, base + Math.min(0.28, precipMm / 8));
      }
      return base;
    }

    // Primary summary palettes keep clear, cloud, fog, rain and snow distinct.
    // The final card scrim is applied in CSS; these stops remain readable under it.
    function primaryPalette(code, night, hour) {
      let family = code == null || !Number.isFinite(Number(code)) || code < 0 ? 'unknown' : code >= 95 ? 'storm' : (code >= 71 && code <= 77) || (code >= 85 && code <= 86) ? 'snow'
        : (code >= 51 && code <= 67) || (code >= 80 && code <= 82) ? 'rain'
        : code === 45 || code === 48 ? 'fog' : code === 3 ? 'overcast' : code === 2 ? 'partly-cloudy' : 'clear';
      const day = {
        unknown:['#697780','#465661'], clear:['#3476a5','#20568c'], 'partly-cloudy':['#55718a','#344d68'],
        overcast:['#697780','#465661'], fog:['#657480','#485760'],
        rain:['#42596e','#273d53'], snow:['#607489','#3a536e'], storm:['#49465b','#292b42']
      };
      const dark = {
        unknown:['#353d4c','#222a37'], clear:['#292943','#141c34'], 'partly-cloudy':['#30394f','#1b253b'],
        overcast:['#353d4c','#222a37'], fog:['#3b434d','#28313b'],
        rain:['#253549','#152435'], snow:['#354456','#223348'], storm:['#30253e','#171a2c']
      };
      const stops = night ? dark[family] : family === 'clear' && (hour < 8 || hour >= 17.5) ? ['#896273','#394c78'] : day[family];
      return {name:family + (night ? '-night' : '-day'),top:stops[0],bottom:stops[1]};
    }

    // Rasterize once per city. The broad field avoids rows of duplicate
    // highlights on desktop. Only a few independent points change brightness.
    function starField(el, seed) {
      const field = el.querySelector('.wx-stars canvas');
      if (!field || field.dataset.seed === String(seed)) return;
      const ctx = field.getContext('2d');
      if (!ctx) return;
      let state = seed;
      function sample() {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        return state / 4294967296;
      }
      ctx.clearRect(0, 0, field.width, field.height);
      for (let i = 0; i < 650; i++) {
        const x = sample() * field.width, y = sample() * field.height;
        const strength = sample() ** 2;
        const color = sample() > .8 ? '255,224,196' : '218,232,255';
        const radius = 1 + strength * 1.5;
        const halo = strength > .88 ? radius * 3 : radius;
        const gradient = ctx.createRadialGradient(x,y,0,x,y,halo);
        gradient.addColorStop(0, 'rgba(' + color + ',' + (.4 + strength*.6) + ')');
        if (halo > radius) gradient.addColorStop(.3, 'rgba(' + color + ',.21)');
        gradient.addColorStop(1, 'rgba(' + color + ',0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(x-halo, y-halo, halo*2, halo*2);
      }
      el.querySelectorAll('.wx-stars i').forEach((point, i) => {
        point.style.animationDuration = (7 + sample() * 10).toFixed(2) + 's';
        point.style.left = ([6,61,84,17][i] + sample()*10) + '%';
        point.style.top = ([92,74,202,255][i] + sample()*40) + 'px';
      });
      field.dataset.seed = String(seed);
    }

    // Shade a small sphere once per hour. A stable relief field keeps the
    // same markings as the terminator moves across the face.
    function paintMoon(el, now, bodies) {
      const canvas = el.querySelector('.wx-moon canvas, .wx-lunar-disc');
      const hour = String(Math.floor(now / 3600000));
      if (!canvas || canvas.dataset.hour === hour) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const phase = bodies?.phase ?? (now - Date.UTC(2000, 0, 6, 18, 14)) / (29.53059 * 86400000);
      const angle = phase * 2 * Math.PI;
      const sx = Math.sin(angle), sz = -Math.cos(angle);
      const size = canvas.width;
      const pixels = ctx.createImageData(size, size);
      let seed = 42;
      const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const grid = Float32Array.from({length: 128 * 128}, random);
      function noise(x, y, scale) {
        const u = x * scale, v = y * scale;
        const i = Math.floor(v) * 128 + Math.floor(u);
        const a = u % 1, b = v % 1;
        return (grid[i] * (1-a) + grid[i+1] * a) * (1-b)
          + (grid[i+128] * (1-a) + grid[i+129] * a) * b;
      }
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const x = (2*i+1)/size-1, y = (2*j+1)/size-1;
          const r2 = x*x + y*y;
          if (r2 >= 1) continue;
          const z = Math.sqrt(1-r2);
          const relief = noise(i,j,.18)*.55 + noise(i,j,.47)*.25 + random()*.2;
          const light = sx*x + sz*z + (relief-.5)*.08*Math.abs(sx);
          if (light <= 0) continue;
          // Broad maria keep the same silhouette across changing phases.
          const basin = Math.max(0, 1 - ((x+.37)**2 + (y+.28)**2) * 4,
            1 - ((x-.27)**2 + (y+.1)**2) * 9, 1 - ((x-.58)**2 + (y+.34)**2) * 24);
          const seas = noise(i,j,.036)*.57 + relief*.25 + basin*.34;
          const tone = 1 - Math.max(0, seas-.48)*.82 + (relief-.5)*.23;
          const value = 251 * tone * Math.pow(light,.22);
          const k = (j*size+i)*4;
          pixels.data[k] = value*.96;
          pixels.data[k+1] = value;
          pixels.data[k+2] = value*1.06;
          pixels.data[k+3] = 255*Math.min(1,light*10,(1-r2)*36);
        }
      }
      ctx.putImageData(pixels,0,0);
      canvas.dataset.hour = hour;
    }

    // A single low-resolution exposure, cached for the lifetime of this sky.
    function paintAurora(el) {
      const layer = el.querySelector('.wx-optics');
      if (layer.firstChild) return;
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      for (let x = 0; x < canvas.width; x++) {
        const t = x / canvas.width;
        const fold = Math.sin(11 * t + Math.sin(16 * t)) + .25 * Math.cos(t * 30);
        const base = 155 + 44 * fold + t * 44;
        const height = 115 + 38 * Math.cos(23 * t) + 18 * Math.random();
        const light = ctx.createLinearGradient(0, base - height, 0, base + 28);
        light.addColorStop(0, '#834be000');
        light.addColorStop(.36, '#ae73ed42');
        light.addColorStop(.63, '#54c5d079');
        light.addColorStop(.78, '#62f5baac');
        light.addColorStop(1, '#67d7b000');
        ctx.globalAlpha = (.35 + .35 * Math.random()) * (.7 + .28 * Math.sin(41 * t + fold));
        ctx.fillStyle = light;
        ctx.fillRect(x, base - height, 1, height + 28);
      }
      layer.appendChild(canvas);
    }

    function detailLight(el, code, night, opts) {
      const light = W.atmosphere.lighting(code, night, opts);
      const {bodies, x, y, horizon, warmth, haze, cloud, stars, moonVisible} = light;
      const set = (key, value) => el.style.setProperty('--wx-' + key, value);
      set('sun-left', x + '%');
      set('sun-top', y + 'px');
      set('sun-size', night ? 'clamp(36px, 4.6vw, 62px)' : 'clamp(25px, 3.2vw, 46px)');
      set('sun-power', Math.min(1, Math.max(0, (y + 85) / 115)) * (1 - .86 * cloud));
      set('moon-angle', (bodies?.rotation ?? 24) + 'deg');
      el.toggleAttribute('data-moon', moonVisible);
      // Keep the composition stable while scrubbing adjacent hours in one city.
      const seed = opts.seed || 0;
      set('cloud-origin', (seed * 37 % 97) + '%');
      set('cirrus-origin', (seed * 71 % 97) + '%');
      set('cloud-height', Math.round((cloud - .5) * 135 + (seed % 33) - 16) + 'px');
      el.toggleAttribute('data-broken', code === 2 && (cloud >= .65 || (cloud > .42 && seed % 3 === 1)));
      el.toggleAttribute('data-sunlit', code === 2 && warmth > .01);
      set('horizon', horizon + '%');
      set('warmth', (warmth * (code <= 2 ? 1 - cloud * .16 : .29)).toFixed(3));
      set('low-sun', light.lowSun.toFixed(3));
      set('scattering', ((1 - cloud * .56) * (1 - haze * .42)).toFixed(3));
      set('blue-hour', night ? (light.twilight * (code <= 2 ? 1 : .26)).toFixed(3) : 0);
      set('moonlight', moonVisible ? (bodies?.fraction ?? .5).toFixed(2) : 0);
      set('haze', haze.toFixed(2));
      set('stars', stars.toFixed(2));
      set('cloud-opacity', (.53 + cloud * .46).toFixed(2));
      set('cirrus', Math.min(.5, .16 + (opts.high ?? 25) * .003).toFixed(2));
      set('ceiling', Math.round(((opts.low ?? 40) - (opts.mid ?? 40)) * .42) + 'px');
      el.dataset.light = night ? 'night' : 'day';
      el.dataset.cover = code === 0 ? 'clear' : code === 1 ? 'thin' : 'cloudy';
      const arc = !night && [61,80,81].includes(code) && bodies?.elevation > 2 && bodies.elevation < 27
        && opts.cloud > 10 && opts.cloud < 58 && opts.visibility > 7500 && opts.precipMm > 0;
      el.toggleAttribute('data-rainbow', arc);
      el.toggleAttribute('data-halo', moonVisible && bodies?.fraction > .72 && code === 1 &&
        opts.high >= 24 && Number.isFinite(opts.low) && opts.low < 12 && haze < .18);
      const eligible = opts.live && motionLevel() !== 'off' && night && code <= 1 &&
        Math.abs(opts.lat) >= 50 && bodies?.elevation < -12 && haze < .19 && cloud < .24;
      const owner = eligible ? {} : null;
      el._auroraOwner = owner;
      el.removeAttribute('data-aurora');
      if (eligible) {
        W.atmosphere.aurora(opts.lat, opts.lon).then(active => {
          if (el._auroraOwner !== owner || !active) return;
          paintAurora(el);
          el.setAttribute('data-aurora', '');
        });
      }
      const meteor = night && code === 0 && light.twilight === 0 && haze < .24 && motionFull();
      if (meteor && !el.hasAttribute('data-meteor')) {
        set('meteor-delay', randRange(22, 165).toFixed(1) + 's');
        set('meteor-x', randRange(26, 94).toFixed(1) + '%');
        set('meteor-time', randRange(.5, 1.1).toFixed(2) + 's');
        set('meteor-angle', randRange(-37, -14).toFixed(1) + 'deg');
        set('meteor-length', randRange(38, 93).toFixed(1) + 'px');
      }
      el.toggleAttribute('data-meteor', meteor);
      if (night && code <= 2) {
        starField(el, opts.seed || 0);
        if (moonVisible) paintMoon(el, opts.at ?? Date.now(), bodies);
      }
    }

    function applySky(el, code, isoTime, opts) {
      if (!el) return;
      opts = opts || {};
      let hour = opts.hour;
      if (hour == null) {
        if (window.DusklineWxMath && typeof window.DusklineWxMath.hourFromIso === 'function') {
          hour = window.DusklineWxMath.hourFromIso(isoTime, opts.timeZone);
        } else {
          hour = 12;
          try {
            if (isoTime && typeof isoTime === 'string') {
              const m = isoTime.match(/T(\d{2})/);
              if (m) hour = parseInt(m[1], 10);
            }
          } catch (e) {}
        }
      }
      const seed = opts.seed != null ? opts.seed : 0;
      const isRow = !!opts.isRow;
      const unknown = code == null || !Number.isFinite(code);
      if (unknown) code = 3;
      const s = skyFor(code, hour, seed, opts.night);
      // Keep labels legible against each city's actual gradient, independent
      // of the page's system appearance.
      function luminance(hex) {
        try {
          const h = hex.replace('#', '');
          const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
          return rgb.map((v) => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4))
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        } catch (e) { return 0.12; }
      }
      const night = typeof opts !== "undefined" && typeof opts.night === "boolean" ? opts.night : hour < 6 || hour >= 20;
      const isStorm = (code || 0) >= 95;
      // Detail tiles follow the city's sky — light frost by day, navy glass at
      // night/storm. Hero type on the gradient stays light either way.
      const modsLight = !opts.isRow && !night && !isStorm;
      const lightSky = modsLight || (luminance(s.c1) + luminance(s.c2)) / 2 > .22;
      el.classList.toggle('wx-mods-light', modsLight);
      el.style.setProperty('--wx-content', '#f4f8ff');
      el.style.setProperty('--wx-content-muted', 'rgba(244,248,255,.78)');
      el.style.setProperty('--wx-content-shadow', 'rgba(0,0,0,.42)');
      el.style.setProperty('--wx-sky-bright', lightSky ? '1' : '0');
      if (modsLight) {
        el.style.setProperty('--wx-mod-ink', '#16344f');
        el.style.setProperty('--wx-mod-muted', 'rgba(22, 52, 79, 0.62)');
        el.style.setProperty('--wx-mod-shadow', 'none');
      } else {
        el.style.setProperty('--wx-mod-ink', '#f4f8ff');
        el.style.setProperty('--wx-mod-muted', 'rgba(244,248,255,.72)');
        el.style.setProperty('--wx-mod-shadow', '0 1px 3px rgba(0,0,0,.42)');
      }
      const level = motionLevel();
      el.style.setProperty('--wx-sky-1', s.c1);
      el.style.setProperty('--wx-sky-2', s.c2);

      // Celestial position from local hour
      const pos = celestialPos(hour, isRow);
      el.style.setProperty('--wx-sun-left', pos.left.toFixed(1) + '%');
      el.style.setProperty('--wx-sun-top', pos.top.toFixed(1) + '%');
      el.style.setProperty('--wx-sun-size', pos.size.toFixed(0) + 'px');
      const listStatic = WEATHER_STATIC_LIST_FX && isRow;
      const intensity = precipIntensity(code, opts.precipMm);
      if (!isRow && !opts.noOrnaments) {
        ensureOrnaments(el);
        detailLight(el, code, night, opts);
        const wind = opts.windMs;
        const gust = Math.max(0, (opts.gust ?? 0) - (wind ?? 0));
        const drift = Number.isFinite(wind) ? Math.max(.6, Math.min(1.45, .75 + wind / 22)) : 1;
        el.style.setProperty('--wx-cloud-drift', drift.toFixed(2));
        el.style.setProperty('--wx-drift-x', rainSkewDeg(opts.windDeg, 6) < 0 ? '-8%' : '8%');
        const visibility = opts.visibility;
        const density = Number.isFinite(visibility) && visibility >= 0
          ? 1 - Math.min(visibility / 1400, 1) : .5;
        el.style.setProperty('--wx-fog-op', density.toFixed(2));
        el.dataset.wxIntensity = intensity < .4 ? 'light' : intensity < .72 ? 'med' : 'heavy';
        const fx = precipHostFor(el);
        if (fx && intensity > 0 && level !== 'off') {
          fx.dataset.precip = code >= 96 ? 'hail' : [56,57,66,67].includes(code) ? 'ice'
            : code < 60 ? 'drizzle' : code >= 80 && code <= 82 ? 'showers' : 'steady';
          fx.style.setProperty('--wx-flake', (opts.temperature >= -1 && opts.temperature != null ? 1.15 : opts.temperature < -7 ? .76 : 1));
          fx.style.setProperty('--wx-gust', String(Math.min(1, gust / 12)));
          configurePrecip(fx, opts, intensity, drift, level);
        }
      }

      if (level === 'off') {
        el.style.setProperty('--wx-fx-bg', 'none');
        el.style.setProperty('--wx-fx-bg-2', 'none');
        el.style.setProperty('--wx-fx-opacity', '0');
        if (isRow || opts.noOrnaments) {
          paintSkyModeClassOnly(el, code || 0, hour, { isRow: isRow, night, staticFx: true });
        } else {
          paintSkyMode(el, code || 0, isoTime, {
            hour, seed, isRow, intensity, night, staticFx: true
          });
        }
        return;
      }
      // Soft atmospheric base (mist/veil) — particles are separate ornaments
      const sunGlow = `radial-gradient(circle at ${pos.left.toFixed(1)}% ${pos.top.toFixed(1)}%, rgba(255,230,150,.48), transparent 44%)`;
      // Cool wet-atmosphere veil under rain (supports the drop layer)
      const rainVeil = 'radial-gradient(ellipse at 40% 0%, rgba(140,175,210,.38), transparent 55%), linear-gradient(180deg, rgba(90,120,150,.12) 0%, rgba(50,70,95,.28) 100%), radial-gradient(ellipse at 70% 60%, rgba(160,190,220,.16), transparent 50%)';
      const snow = 'radial-gradient(circle at 20% 30%, rgba(255,255,255,.28) 0 1.2px, transparent 2.2px), radial-gradient(circle at 70% 60%, rgba(255,255,255,.2) 0 1px, transparent 2px), radial-gradient(circle at 45% 75%, rgba(255,255,255,.16) 0 1px, transparent 2px), radial-gradient(ellipse at 50% 0%, rgba(220,230,245,.2), transparent 50%)';
      const cloud = 'radial-gradient(ellipse at 28% 18%, rgba(255,255,255,.28), transparent 50%), radial-gradient(ellipse at 72% 38%, rgba(255,255,255,.16), transparent 44%), radial-gradient(ellipse at 50% 90%, rgba(255,255,255,.08), transparent 40%)';
      const clear = sunGlow + ', radial-gradient(ellipse at 50% -10%, rgba(255,255,255,.32), transparent 55%)';
      const dawn = sunGlow + ', radial-gradient(ellipse at 30% 90%, rgba(255,160,100,.32), transparent 50%), radial-gradient(ellipse at 80% 20%, rgba(255,200,160,.15), transparent 40%)';
      const dusk = sunGlow + ', radial-gradient(ellipse at 70% 85%, rgba(255,120,80,.34), transparent 50%), radial-gradient(ellipse at 20% 30%, rgba(120,80,160,.18), transparent 45%)';
      const nightFx = 'radial-gradient(circle at 72% 18%, rgba(255,255,255,.5) 0 1.2px, transparent 2px), radial-gradient(circle at 30% 40%, rgba(255,255,255,.3) 0 1px, transparent 2px), radial-gradient(ellipse at 50% 100%, rgba(80,100,180,.24), transparent 50%)';
      const storm = 'radial-gradient(ellipse at 40% 0%, rgba(140,120,220,.35), transparent 52%), radial-gradient(ellipse at 60% 30%, rgba(50,35,80,.3), transparent 45%), ' + rainVeil;
      let fx = clear, fx2 = cloud, op = isRow ? 0.48 : 0.55;
      if (s.fx === 'rain') { fx = rainVeil; fx2 = cloud; op = isRow ? 0.55 : 0.68; }
      else if (s.fx === 'snow') { fx = snow; fx2 = cloud; op = 0.58; }
      else if (s.fx === 'storm') { fx = storm; fx2 = cloud; op = 0.72; }
      else if (s.fx === 'fog') { fx = 'linear-gradient(180deg, rgba(200,210,220,.2), rgba(120,130,140,.28))'; fx2 = cloud; op = 0.45; }
      else if (s.fx === 'cloud') { fx = cloud; fx2 = sunGlow; op = 0.52; }
      else if (s.fx === 'clear-night') { fx = nightFx; fx2 = cloud; op = 0.48; }
      else if (s.fx === 'clear-dawn') { fx = dawn; fx2 = cloud; op = 0.55; }
      else if (s.fx === 'clear-dusk') { fx = dusk; fx2 = cloud; op = 0.55; }
      if (listStatic && (s.fx === 'rain' || s.fx === 'snow' || s.fx === 'storm')) {
        el.style.setProperty('--wx-fx-bg', cloud);
        el.style.setProperty('--wx-fx-bg-2', 'none');
        el.style.setProperty('--wx-fx-opacity', String(op * 0.45));
      } else {
        el.style.setProperty('--wx-fx-bg', fx);
        el.style.setProperty('--wx-fx-bg-2', fx2);
        el.style.setProperty('--wx-fx-opacity', level === 'reduced' ? String(op * 0.55) : String(op));
      }
      // List rows: mode class + CSS vars only (no ornament DOM — major battery win)
      // Detail: full ornaments + rain when not noOrnaments
      if (isRow || opts.noOrnaments) {
        paintSkyModeClassOnly(el, code || 0, hour, { isRow: isRow, night, staticFx: listStatic || isRow });
      } else if (!opts.noOrnaments) {
        paintSkyMode(el, code || 0, isoTime, {
          hour, seed, isRow, intensity, night, staticFx: false
        });
      }
    }

    /** Stable page canvas selected by the active light/dark theme. */
    function applyAmbientPageSky() {
      const sky = document.getElementById('weatherPageSky');
      if (!sky) return;
      const now = new Date();
      let hour = now.getHours() + now.getMinutes() / 60;
      const primary=typeof deps.primary === 'function' ? deps.primary() : null;
      try { if(primary && primary.timeZone) {
        const parts=new Intl.DateTimeFormat('en-US',{timeZone:primary.timeZone,hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(now);
        hour=Number(parts.find(p=>p.type==='hour').value)+Number(parts.find(p=>p.type==='minute').value)/60;
      }} catch(error) { /* A malformed saved timezone falls back to device time. */ }
      const theme = (document.documentElement.getAttribute('data-theme') || 'default');
      const period = hour < 5 ? 'night' : hour < 8 ? 'dawn' : hour < 17 ? 'day' : hour < 20 ? 'dusk' : 'night';
      // Keep the page canvas stable while a city loads. Weather remains visible on
      // forecast cards and detail skies, while this canvas follows the app theme.
      const palettes = {
        default: ['#14243b', '#234b6d', '#10243a'],
        minimal: ['#e8f2fb', '#d9e9f7', '#c5ddf0'],
        glass: ['#080c15', '#111b2d', '#05070c']
      };
      const set = palettes[theme] || palettes.default;
      const level = motionLevel();
      sky.style.setProperty('--wx-page-1', set[0]);
      sky.style.setProperty('--wx-page-2', set[1]);
      sky.style.setProperty('--wx-page-3', set[2]);
      sky.style.setProperty('--wx-page-flat', set[2]);
      sky.setAttribute('data-period', period);
      sky.setAttribute('data-theme-sky', theme);

      // Keep the page canvas and its texture fixed by theme during every forecast load.
      const fx = theme === 'minimal'
        ? 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,.35), transparent 55%), radial-gradient(ellipse at 80% 40%, rgba(255,255,255,.12), transparent 40%)'
        : 'radial-gradient(ellipse at 30% 20%, rgba(255,255,255,.12), transparent 50%), radial-gradient(ellipse at 80% 70%, rgba(255,255,255,.06), transparent 45%)';
      const op = theme === 'minimal' ? 0.35 : 0.45;
      sky.style.setProperty('--wx-page-fx', fx);
      sky.style.setProperty('--wx-page-fx-o', level === 'off' ? '0' : (level === 'reduced' ? String(op * 0.55) : String(op)));
      // Theme class for CSS light/dark text tuning
      document.body.classList.toggle('weather-sky-light', theme === 'minimal');
      // The light theme keeps dark footer and attribution ink at every local hour.
      document.body.classList.toggle('wx-page-canvas-light',
        theme === 'minimal');
      // Quiet canvas: sun/moon + one cloud. No hue-filter, no blob stack.
      let live = sky.querySelector('.wx-page-live');
      const liveHtml =
        '<div class="wx-page-cloud wx-page-cloud-a"></div>' +
        '<div class="wx-page-sun"></div>' +
        '<div class="wx-page-moon"></div>' +
        '<div class="wx-page-glow"></div>';
      if (level === 'full' || level === 'reduced') {
        if (!live) {
          live = document.createElement('div');
          live.className = 'wx-page-live';
          live.setAttribute('aria-hidden', 'true');
          live.innerHTML = liveHtml;
          sky.appendChild(live);
        } else if (live.querySelector('.wx-page-blob') || !live.querySelector('.wx-page-cloud')) {
          live.innerHTML = liveHtml;
        }
        const pos = celestialPos(hour, false);
        sky.style.setProperty('--wx-page-sun-left', pos.left.toFixed(1) + '%');
        sky.style.setProperty('--wx-page-sun-top', Math.max(8, pos.top * 0.55).toFixed(1) + '%');
        sky.style.setProperty('--wx-page-sun-size', (pos.night ? 52 : Math.max(108, pos.size * 1.12)).toFixed(0) + 'px');
      } else if (live) {
        try { live.remove(); } catch (e) { live.innerHTML = ''; }
      }
      sky.classList.toggle('wx-page--night', period === 'night');
      sky.classList.toggle('wx-page--day', period === 'day' || period === 'dawn' || period === 'dusk');
      if (!sky.classList.contains('is-ready')) {
        const reveal = function () { sky.classList.add('is-ready'); };
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(reveal);
        else window.setTimeout(reveal, 0);
      }
    }
    function applyPageSkyFromPacks() {
      applyAmbientPageSky();
    }
    function ensureOrnaments(host) {
      if (!host) return null;
      let box = host.querySelector('.wx-ornaments');
      if (!box) {
        box = document.createElement('div');
        box.className = 'wx-ornaments';
        box.setAttribute('aria-hidden', 'true');
        box.innerHTML = `
          <div class="wx-ornament wx-optics"></div>
          <div class="wx-ornament wx-sun"></div>
          <div class="wx-ornament wx-moon"><canvas width="160" height="160"></canvas></div>
          <div class="wx-ornament wx-stars"><canvas width="1720" height="880"></canvas><i></i><i></i><i></i><i></i></div>
          <div class="wx-ornament wx-cloud wx-cloud-1"></div>
          <div class="wx-ornament wx-cloud wx-cloud-2"></div>
          <div class="wx-ornament wx-meteor"></div>
          <div class="wx-ornament wx-fog" aria-hidden="true"></div>
          <div class="wx-ornament wx-fog wx-fog-b" aria-hidden="true"></div>
          <div class="wx-ornament wx-fog wx-fog-c" aria-hidden="true"></div>
          <div class="wx-ornament wx-snow-haze" aria-hidden="true"></div>`;
        host.appendChild(box);
      } else if (box.querySelector('.wx-rain') || box.querySelector('.wx-lightning')) {
        box.querySelectorAll('.wx-rain, .wx-snow:not(.wx-snow-haze), .wx-lightning').forEach(function (n) {
          try { n.remove(); } catch (e) {}
        });
      }
      return box;
    }

    function configurePrecip(fx, opts, intensity, drift, level) {
      const wind = opts.windMs;
      const skew = rainSkewDeg(opts.windDeg, wind);
      // Skew is centred on the 380px precipitation window. The fall runs
      // inside the skew, so only half the window contributes to each margin.
      const margin = Math.ceil(190 * Math.tan(Math.abs(skew) * Math.PI / 180));
      const duration = !Number.isFinite(wind) || wind < 0
        ? 1.15 : 1.32 - Math.min(.4, wind / 28);
      const opacity = level === 'reduced'
        ? Math.min(.42, .28 + intensity * .2)
        : Math.min(.58, .32 + intensity * .32);
      fx.style.setProperty('--wx-rain-skew', skew.toFixed(1) + 'deg');
      fx.style.setProperty('--wx-wind-margin', (margin + 2) + 'px');
      fx.style.setProperty('--wx-particle-x', ((opts.seed || 0) * 37 % 997) + 'px');
      fx.style.setProperty('--wx-rain-dur', duration.toFixed(2) + 's');
      fx.style.setProperty('--wx-rain-opacity', String(opacity));
      fx.style.setProperty('--wx-cloud-drift', drift.toFixed(2));
    }

    function wrapPositions(position, before, after, span) {
      if (position < before) return [position, position + span];
      if (position + after > span) return [position, position - span];
      return [position];
    }

    // Each depth shares a single vector tile across visits. The browser can
    // rasterize it at display scale without a synchronous canvas readback.
    function particleTile({ depth, count, radius, length }) {
      const gradient = length
        ? '<linearGradient id="p" x2="0" y2="1"><stop stop-color="#b8dbf5" stop-opacity="0"/>' +
          '<stop offset=".54" stop-color="#cde5f7" stop-opacity=".38"/><stop offset=".83" stop-color="#eff8ff" stop-opacity=".94"/>' +
          '<stop offset="1" stop-color="#dfedff" stop-opacity=".12"/></linearGradient>'
        : '<radialGradient id="p" cx=".43" cy=".4" r=".57"><stop stop-color="#fcfdff"/>' +
          '<stop offset=".32" stop-color="#f3faff" stop-opacity=".9"/><stop offset=".72" stop-color="#edf7ff" stop-opacity=".38"/>' +
          '<stop offset="1" stop-color="#e7f1ff" stop-opacity="0"/></radialGradient>';
      const shape = length
        ? '<path id="particle" d="M0 0C.08 .42 1 .68 1 .88Q1 1 0 1T-1 .88C-1 .68 -.08 .42 0 0Z"/>'
        : depth === 'far' ? '<ellipse id="particle" rx="1" ry="1"/>'
          : '<path id="particle" d="M-.15 -1C.28 -1 1 -.55 .93 .13S.55 1 -.2 .92S-1 .37 -.87 -.18S-.55 -.82 -.15 -1Z"/>';
      const width = 1024;
      const tileHeight = 256;
      const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${tileHeight}" preserveAspectRatio="none">`,
        '<defs>', gradient, shape, '</defs><g fill="url(#p)">'];
      for (let i = 0; i < count; i++) {
        const x = Math.random() * width, y = Math.random() * tileHeight;
        const size = length ? randRange(.56, 1.32) : .52 + Math.random() ** 2 * 1.25;
        const r = radius * size;
        const opacity = randRange(.48, 1).toFixed(2);
        const height = length ? length * randRange(.55, 1.45) : r * randRange(.66, 1.18);
        // Wrap particles crossing either edge, including at the corners.
        const xs = wrapPositions(x, r, r, width);
        const ys = wrapPositions(y, length ? 0 : height, height, tileHeight);
        for (const px of xs) {
          for (const py of ys) {
            parts.push(`<use href="#particle" opacity="${opacity}" transform="translate(${px.toFixed(2)} ${py.toFixed(2)}) scale(${r.toFixed(2)} ${height.toFixed(2)})"/>`);
          }
        }
      }
      parts.push('</g></svg>');
      return 'url("data:image/svg+xml,' + encodeURIComponent(parts.join('')) + '")';
    }

    const planes = {
      rain: [
        { depth: 'far', count: 174, radius: .56, length: 13 },
        { count: 126, radius: .87, length: 23 },
        { depth: 'near', count: 31, radius: 1.34, length: 38 }
      ],
      snow: [
        { depth: 'far', count: 126, radius: 1.57 },
        { count: 86, radius: 3.10 }
      ]
    };

    function ensurePrecip(host, mode) {
      const rain = mode === 'rain' || mode === 'storm';
      const snow = mode === 'snow';
      let box = host.querySelector('.wx-precip');
      if (!rain && !snow) {
        box?.remove();
        return;
      }
      if (!box) {
        box = document.createElement('div');
        box.className = 'wx-precip';
        box.setAttribute('aria-hidden', 'true');
        host.appendChild(box);
      }
      // Keep the current fall phase through refreshes and rain/storm changes.
      const kind = snow ? 'snow' : 'rain';
      if (box.dataset.kind !== kind) {
        box.dataset.kind = kind;
        box.replaceChildren();
        const name = 'wx-' + kind;
        for (const layer of planes[kind]) {
          const plane = document.createElement('div');
          plane.classList.add('wx-ornament', name);
          if (layer.depth) plane.classList.add(name + '-' + layer.depth);
          layer.image ||= particleTile(layer);
          plane.style.backgroundImage = layer.image;
          box.appendChild(plane);
        }
      }
      const lightning = box.querySelector('.wx-lightning');
      if (mode !== 'storm' || !motionFull()) lightning?.remove();
      else if (!lightning) {
        box.insertAdjacentHTML('beforeend',
          '<div class="wx-ornament wx-lightning"><div class="wx-lightning-flash"></div></div>');
      }
    }

    // Blend the stationary sky back over the falling particles. This is the
    // inverse of masking the moving group, so the fade can be cached between
    // frames. Only precipitation scenes have a stationary cloud ceiling.
    function syncPrecipVeil(sky, fx) {
      const previous = fx.nextElementSibling;
      const veil = previous?.classList.contains('wx-precip-veil') ? previous : null;
      const active = !!fx.firstElementChild && motionFull();
      fx.toggleAttribute('data-static-fade', active);
      if (!active) {
        veil?.remove();
        return;
      }
      if (!veil) {
        const copy = sky.cloneNode(false);
        copy.removeAttribute('id');
        copy.classList.add('wx-precip-veil');
        for (const layer of sky.querySelectorAll('.wx-layer-base, .wx-layer-a, .wx-layer-b, .wx-optics, .wx-cloud, .wx-snow-haze')) {
          copy.appendChild(layer.cloneNode(false));
        }
        fx.after(copy);
        return;
      }

      // Keep the stationary layers mounted while their weather and lighting change.
      const classes = sky.className + ' wx-precip-veil';
      if (veil.className !== classes) veil.className = classes;
      const attributes = new Set([...sky.getAttributeNames(), ...veil.getAttributeNames()]);
      for (const name of attributes) {
        if (name !== 'style' && !name.startsWith('data-')) continue;
        const value = sky.getAttribute(name);
        if (value === veil.getAttribute(name)) continue;
        if (value === null) veil.removeAttribute(name);
        else veil.setAttribute(name, value);
      }
    }

    function precipHostFor(skyHost) {
      const fx = document.getElementById('weatherDetailFx');
      if (fx && skyHost && skyHost.id === 'weatherDetailSky') return fx;
      return null;
    }
    function skyModeFromCode(code, hour, staticFx, nightOverride) {
      const night = typeof nightOverride === "boolean" ? nightOverride : hour < 6 || hour >= 20;
      const c = code || 0;
      let mode = night ? 'night' : 'day';
      if (c >= 95) mode = 'storm';
      else if (c === 45 || c === 48) mode = 'fog';
      else if ((c >= 51 && c < 70) || (c >= 80 && c < 85)) mode = 'rain';
      else if ((c >= 71 && c < 80) || (c >= 85 && c < 90)) mode = 'snow';
      else if (c === 3) mode = 'overcast';
      else if (c === 2) mode = night ? 'night' : 'cloud';
      if (staticFx) {
        if (mode === 'rain' || mode === 'storm' || mode === 'snow') {
          mode = night ? 'night' : (c === 3 ? 'overcast' : 'cloud');
        }
      }
      return mode;
    }

    /** List rows: CSS vars + mode class only — no ornament DOM. */
    function paintSkyModeClassOnly(host, code, hour, opts) {
      if (!host) return;
      opts = opts || {};
      const h = hour != null ? hour : 12;
      const mode = skyModeFromCode(code, h, !!(opts.staticFx || opts.isRow), opts.night);
      stopStormFx(host);
      const fx = precipHostFor(host);
      if (fx) stopStormFx(fx);
      clearSkyModeClasses(host);
      host.classList.add('wx-sky--' + mode);
      if (opts.isRow) host.classList.add('wx-sky--row');
      else host.classList.remove('wx-sky--row');
      const box = host.querySelector('.wx-ornaments');
      if (box) {
        try { box.remove(); } catch (e) { box.innerHTML = ''; }
      }
      if (fx) {
        fx.innerHTML = '';
        syncPrecipVeil(host, fx);
        clearSkyModeClasses(fx);
      }
    }

    function paintSkyMode(host, code, isoTime, opts) {
      if (!host) return;
      ensureOrnaments(host);
      opts = opts || {};
      let hour = opts.hour;
      if (hour == null) {
        if (window.DusklineWxMath && typeof window.DusklineWxMath.hourFromIso === 'function') {
          hour = window.DusklineWxMath.hourFromIso(isoTime, opts.timeZone);
        } else {
          hour = 12;
          try {
            if (isoTime && typeof isoTime === 'string') {
              const m = isoTime.match(/T(\d{2})(?::(\d{2}))?/);
              if (m) hour = parseInt(m[1], 10) + (parseInt(m[2] || '0', 10) / 60);
            }
          } catch (e) {}
        }
      }
      // Keep the weather's palette and cloud ceiling when motion is off.
      const mode = skyModeFromCode(code, hour, !!(WEATHER_STATIC_LIST_FX && opts.isRow), opts.night);
      const fx = precipHostFor(host);
      if (fx) ensurePrecip(fx, opts.staticFx ? null : mode);
      clearSkyModeClasses(host);
      host.classList.add('wx-sky--' + mode);
      if (opts.isRow) host.classList.add('wx-sky--row');
      else host.classList.remove('wx-sky--row');
      const stormHost = fx || host;
      if (fx) {
        clearSkyModeClasses(fx);
        fx.classList.add('wx-sky--' + mode);
        fx.dataset.wxIntensity = host.dataset.wxIntensity || '';
        syncPrecipVeil(host, fx);
      }
      if (mode === 'storm' && motionFull() && !opts.staticFx) armStormFx(stormHost);
      else {
        stopStormFx(host);
        if (fx) stopStormFx(fx);
      }
    }

    return {
      paintMoon,
      starField,
      celestialPos: celestialPos,
      skyFor: skyFor,
      precipIntensity: precipIntensity,
      primaryPalette: primaryPalette,
      applySky: applySky,
      applyAmbientPageSky: applyAmbientPageSky,
      applyPageSkyFromPacks: applyPageSkyFromPacks,
      ensureOrnaments: ensureOrnaments,
      skyModeFromCode: skyModeFromCode,
      paintSkyModeClassOnly: paintSkyModeClassOnly,
      paintSkyMode: paintSkyMode,
      pauseStormFx: stopStormFx,
      resumeStormFx: armStormFx
    };
  };
})(window);
