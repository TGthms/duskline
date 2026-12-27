'use strict';
/* Browser navigation owns view history; weather data and rendering stay in their factories. */
(function (global) {
  const W = global.DusklineWeather;
  if (!W || !W.active) return;
  W.factories.navigation = function (deps) {
    let applying = false;
    let pendingClose = false;
    let deferredSheet = null;
    let deferredMap = false;
    const rootUrl = new URL(location.href);
    rootUrl.searchParams.delete('preview');
    rootUrl.searchParams.delete('pin');
    ['city', 'dest', 'lat', 'lon', 'name', 'admin1', 'tz', 'country', 'country_code', 'cc','alert','alert_until','alert_event'].forEach(key => rootUrl.searchParams.delete(key));
    function state() { return history.state && history.state.duskline || {city: null, sheet: null}; }
    function urlFor(city, warning, preview) {
      const url = new URL(rootUrl);
      if (city) {
        ['lat', 'lon', 'name', 'admin1', 'tz', 'country', 'country_code'].forEach(key => {
          if (city[key] != null && city[key] !== '') url.searchParams.set(key, city[key]);
        });
        if (city.isMapPin || city.isMyLocation) url.searchParams.set('pin','1');
        if (preview) url.searchParams.set('preview',preview);
        if (warning?.id) {
          url.searchParams.set('alert', warning.id);
          if (warning.event) url.searchParams.set('alert_event', warning.event);
          if (warning.until) url.searchParams.set('alert_until', warning.until);
        }
      }
      return url;
    }
    function push(next, replace) {
      if (applying) return;
      history[replace ? 'replaceState' : 'pushState']({duskline: next}, '', urlFor(next.city, next.warning, next.preview));
    }
    function detail(city, warning, preview) {
      if (applying) return;
      const current = state();
      if (current.city && deps.sameCity(current.city, city)) return;
      const params = new URLSearchParams(location.search);
      const initialLink = !history.state && ['city', 'dest', 'lat'].some(key => params.has(key));
      if (initialLink) history.replaceState({duskline: {city: null, sheet: null}}, '', rootUrl);
      push({city, sheet: null, ...(warning ? { warning } : {}), ...(preview ? { preview } : {})});
    }
    // Replace the active hour without adding a history entry per slider step.
    function preview(at) {
      const current = state();
      if (!current.city || current.warning || current.sheet || pendingClose || current.preview === at) return;
      push({...current, preview:at}, true);
    }
    function sheet(kind, options) {
      if (pendingClose) { deferredSheet = {kind: kind, options: options || {}}; return; }
      const current = state();
      if (applying) return;
      push(Object.assign({},current,{sheet: {kind: kind, options: options || {}}}), !!(current.sheet && current.sheet.kind === kind));
    }
    function map() {
      if (pendingClose) {deferredMap=true;return;}
      if (state().map || applying) return;
      if (!history.state) history.replaceState({duskline:state()},'',location.href);
      push(Object.assign({},state(),{map:true}));
    }
    function close(view) {
      if (view==='map') deferredMap=false;
      const current = state();
      if (applying || view === 'map' && !current.map || (view === 'sheet' || view === 'sheet-parent') && !current.sheet || view === 'detail' && !current.city) return false;
      if (pendingClose) {
        if (view === 'detail') pendingClose.view = 'detail';
        return true;
      }
      pendingClose = {view:view};
      const nestedSettings = view === 'sheet' && current.sheet && current.sheet.options && current.sheet.options.parent === 'units';
      history.go(view === 'detail' && current.sheet || nestedSettings ? -2 : -1);
      return true;
    }
    global.addEventListener('popstate', function () {
      applying = true;
      const next = state();
      const closing = pendingClose;
      pendingClose = false;
      // A sheet dismissal may still be navigating when the city Back control is pressed.
      // Finish the requested trip to the list before restoring any intermediate city.
      if (closing && closing.view === 'detail' && next.city) {
        pendingClose = closing;
        applying = false;
        history.back();
        return;
      }
      if (deferredMap) {
        deferredMap=false;applying=false;
        const mapState=Object.assign({},next,{map:true});
        push(mapState);
        if (deferredSheet) {
          const queued=deferredSheet;deferredSheet=null;
          push(Object.assign({},mapState,{sheet:queued}));
        }
        return;
      }
      if (deferredSheet) {
        const queued = deferredSheet; deferredSheet = null;
        applying = false;
        push(Object.assign({},next,{sheet:queued}));
        return;
      }
      if (deps.mapOpen && deps.mapOpen() && !next.map) deps.dismissMap();
      if (next.map && deps.openMap && !deps.mapOpen()) deps.openMap();
      const currentCity = deps.currentCity();
      const sameContext = !next.city && !currentCity || next.city && currentCity && deps.sameCity(currentCity,next.city);
      if (deps.sheetOpen() && (!next.sheet || !sameContext)) deps.dismissSheet();
      if (!next.city) { if (currentCity) deps.dismissDetail({returnToMap:!!next.map}); }
      else if (!currentCity || !deps.sameCity(currentCity,next.city)) deps.openCity(next.city, next.warning, next.preview);
      if (next.sheet) deps.openSheet(next.sheet.kind, next.sheet.options);
      applying = false;
    });
    return {preview, detail: detail, sheet: sheet, map:map, close: close, backSheet:function () {return close('sheet-parent');}};
  };
})(window);
