'use strict';
/* Shared date-aware forecast renderer; all hourly/daily entry points use it. */
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  W.factories.forecastSheet = function (deps) {
    const {t,escapeHtml,condIcon,condLabel,fmtTemp,fmtPrecip,formatClock,dailyFieldAt,useF} = deps;
    const chartsApi = deps.charts;
    function render(options) {
      const {daily,hourly,chartTz,selectedDayKey,selectedDayIndex,selectedDayCode,dayMode,sheetOptions,currentDateKey,unitsPickerHtml} = options;
      let body = '';
      const dayCode = selectedDayCode;
      const high = dailyFieldAt(daily, 'temperature_2m_max', selectedDayIndex);
      const low = dailyFieldAt(daily, 'temperature_2m_min', selectedDayIndex);
      const totalPrecip = dailyFieldAt(daily, 'precipitation_sum', selectedDayIndex);
      let pop = dailyFieldAt(daily, 'precipitation_probability_max', selectedDayIndex);
      const dayKey = String(selectedDayKey).slice(0, 10);
      const {start, end, times} = chartsApi.hourlyDateWindow(hourly, chartTz, dayKey);
      const numberOrMissing = value => value == null || value === '' ? NaN : Number(value);
      const dayValues = key => (hourly[key] || []).slice(start, end).map(numberOrMissing);
      const temperatures = dayValues('temperature_2m');
      const probabilities = dayValues('precipitation_probability').filter(Number.isFinite);
      if (pop == null && probabilities.length) pop = Math.max(...probabilities);
      const dailyHigh = numberOrMissing(high);
      const dailyLow = numberOrMissing(low);
      const sampleTime = target => {
        const index = temperatures.indexOf(target);
        return index < 0 ? '' : formatClock(times[start + index], chartTz);
      };
      const highTime = sampleTime(dailyHigh);
      const lowTime = sampleTime(dailyLow);
      const selectedChartKey = dayMode === 'feels' ? 'apparent_temperature' : 'temperature_2m';
      const selectedValues = (dayMode === 'actual' ? temperatures : dayValues(selectedChartKey)).filter(Number.isFinite);
      const hasDailyRange = dayMode === 'actual' && Number.isFinite(dailyLow) && Number.isFinite(dailyHigh);
      const initialMode = dayKey === currentDateKey || sheetOptions.hourIndex != null ? 'point' : 'range';
      const hourlyLabel = t('weather.hourly', 'Hourly Forecast');
      body += `<div class="wx-day-condition" id="wxDayCondition">${condIcon(dayCode, false)}<span id="wxConditionsContext">${escapeHtml(condLabel(dayCode))}</span></div>`;
      body += `<div class="wx-day-facts">
        <div class="wx-day-fact"><span>${escapeHtml(t('weather.highFull', 'High'))}</span><strong>${escapeHtml(fmtTemp(high))}</strong>${highTime ? `<small>${escapeHtml(highTime)}</small>` : ''}</div>
        <div class="wx-day-fact"><span>${escapeHtml(t('weather.lowFull', 'Low'))}</span><strong>${escapeHtml(fmtTemp(low))}</strong>${lowTime ? `<small>${escapeHtml(lowTime)}</small>` : ''}</div>
        <div class="wx-day-fact"><span>${escapeHtml(t('weather.precip', 'Precipitation'))}</span><strong>${escapeHtml(fmtPrecip(totalPrecip))}</strong></div>
        <div class="wx-day-fact"><span>${escapeHtml(t('weather.chanceOfPrecipitation', 'Chance of precipitation'))}</span><strong>${pop != null && Number.isFinite(Number(pop)) ? Math.round(Number(pop)) + '%' : '—'}</strong></div>
      </div>`;
      const earlier = options.earlier;
      const previous = selectedDayIndex - 1;
      const comparisons = [];
      function compare(label, hi, lo) {
        if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < lo) return;
        comparisons.push(`<div><span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(t('weather.high', 'H'))} ${escapeHtml(fmtTemp(hi))}
          · ${escapeHtml(t('weather.low', 'L'))} ${escapeHtml(fmtTemp(lo))}</strong></div>`);
      }
      if (earlier && (Math.abs(earlier.high - dailyHigh) >= 2 || Math.abs(earlier.low - dailyLow) >= 2)) {
        compare(t('weather.earlierForecast') + ' · ' + earlier.label, earlier.high, earlier.low);
      }
      if (dayKey === currentDateKey && previous >= 0 &&
          Date.parse(dayKey) - Date.parse(daily.time?.[previous]) === 86400000) {
        compare(t('weather.yesterday'), daily.temperature_2m_max?.[previous], daily.temperature_2m_min?.[previous]);
      }
      if (comparisons.length) body += '<div class="wx-day-comparisons">' + comparisons.join('') + '</div>';
      if (selectedValues.length >= 2 || probabilities.length >= 2) {
        body += `<p class="weather-mod-label wx-day-chart-label">${escapeHtml(hourlyLabel)}</p>`;
      }
      body += `<div class="wx-day-mode" role="group" aria-label="${escapeHtml(t('settings.temperature', 'Temperature'))}">
        <button type="button" data-temp-mode="actual" aria-pressed="${dayMode === 'actual' ? 'true' : 'false'}" class="${dayMode === 'actual' ? 'active' : ''}">${escapeHtml(t('weather.actual', 'Actual'))}</button>
        <button type="button" data-temp-mode="feels" aria-pressed="${dayMode === 'feels' ? 'true' : 'false'}" class="${dayMode === 'feels' ? 'active' : ''}">${escapeHtml(t('weather.feelsLike', 'Feels Like'))}</button>
      </div>`;
      if (selectedValues.length >= 2) {
        const rangeLow = hasDailyRange ? dailyLow : Math.min(...selectedValues);
        const rangeHigh = hasDailyRange ? dailyHigh : Math.max(...selectedValues);
        body += chartsApi.buildTempChart(hourly, selectedChartKey, fmtTemp, chartTz, dayKey, {
          initialMode,
          initialIndex: sheetOptions.hourIndex,
          initialReadout: fmtTemp(rangeLow) + ' – ' + fmtTemp(rangeHigh),
          initialSub: hasDailyRange ? t('weather.dailyRange', 'Daily range') : hourlyLabel,
          domainLow: dailyLow,
          domainHigh: dailyHigh
        });
      }
      if (probabilities.length >= 2) {
        body += `<p class="weather-mod-label wx-day-chart-label">${escapeHtml(t('weather.chanceOfPrecipitation', 'Chance of precipitation'))}</p>`;
        const minimum = Math.round(Math.min(...probabilities)), maximum = Math.round(Math.max(...probabilities));
        body += chartsApi.buildTempChart(hourly, 'precipitation_probability', (v) => Math.round(v) + '%', chartTz, dayKey, {
          initialMode, initialIndex:sheetOptions.hourIndex,
          initialReadout:minimum === maximum ? minimum+'%' : minimum+'% – '+maximum+'%',
          initialSub:hourlyLabel
        });
      }
      body += unitsPickerHtml('wxTempUnitsSheet', [['c', '°C'], ['f', '°F']], useF() ? 'f' : 'c');

      return body;
    }
    return {render:render};
  };
})(window);
