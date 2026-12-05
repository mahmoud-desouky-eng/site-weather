'use strict';
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));

  const K_SITES = 'wx.sites.v1', K_SET = 'wx.set.v1', K_CACHE = 'wx.cache.v1.', K_ACTIVE = 'wx.active.v1';
  const DEFAULT_SITES = [{ id: 'qantara', name: 'القنطرة غرب', lat: 30.8639, lon: 32.30251 }];

  const state = {
    sites: [], set: { workStart: 7, unit: 'c', windWarn: 30 },
    activeId: null, data: null, aq: null, at: 0, offline: false, loading: false
  };

  /* ---------------- WMO codes ---------------- */
  const WMO = {
    0: ['صافي', '☀️', '🌙'], 1: ['صافي إلى حد كبير', '🌤', '🌙'], 2: ['غائم جزئيًا', '⛅', '☁️'], 3: ['غائم', '☁️', '☁️'],
    45: ['ضباب', '🌫', '🌫'], 48: ['ضباب متجمد', '🌫', '🌫'],
    51: ['رذاذ خفيف', '🌦', '🌧'], 53: ['رذاذ', '🌦', '🌧'], 55: ['رذاذ كثيف', '🌧', '🌧'],
    56: ['رذاذ متجمد', '🌧', '🌧'], 57: ['رذاذ متجمد كثيف', '🌧', '🌧'],
    61: ['مطر خفيف', '🌦', '🌧'], 63: ['مطر', '🌧', '🌧'], 65: ['مطر غزير', '🌧', '🌧'],
    66: ['مطر متجمد', '🌧', '🌧'], 67: ['مطر متجمد غزير', '🌧', '🌧'],
    71: ['ثلج خفيف', '🌨', '🌨'], 73: ['ثلج', '🌨', '🌨'], 75: ['ثلج كثيف', '❄️', '❄️'], 77: ['حبيبات ثلج', '🌨', '🌨'],
    80: ['زخات مطر خفيفة', '🌦', '🌧'], 81: ['زخات مطر', '🌧', '🌧'], 82: ['زخات غزيرة', '⛈', '⛈'],
    85: ['زخات ثلج', '🌨', '🌨'], 86: ['زخات ثلج غزيرة', '🌨', '🌨'],
    95: ['عاصفة رعدية', '⛈', '⛈'], 96: ['عاصفة رعدية مع برَد', '⛈', '⛈'], 99: ['عاصفة رعدية شديدة', '⛈', '⛈']
  };
  const WD = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const DIRS = ['شمال', 'شمال شرق', 'شرق', 'جنوب شرق', 'جنوب', 'جنوب غرب', 'غرب', 'شمال غرب'];
  const S = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const IC = {
    pin: S('<path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
    clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3.2 2"/>'),
    timer: S('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5M18 6.5l1.4 1.4"/>'),
    cal: S('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10.5h18"/>'),
    chart: S('<path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/>'),
    bell: S('<path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.5 7.5-2.5 7.5h17S18 15 18 8.5"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/>'),
    warn: S('<path d="M12 3.5 2.5 20h19L12 3.5z"/><path d="M12 9.5v4.5M12 17.2v.1"/>'),
    check: S('<path d="M20 6.5 9.2 17.3 4 12.1"/>')
  };
  const ico = (k, cls) => '<span class="hi' + (cls ? ' ' + cls : '') + '">' + IC[k] + '</span>';

  /* ---------------- helpers ---------------- */
  const pad = n => String(n).padStart(2, '0');
  function parseLocal(s) {
    const parts = String(s).split('T');
    const dpart = parts[0].split('-').map(Number);
    const tpart = (parts[1] || '00:00').split(':').map(Number);
    return { y: dpart[0], m: dpart[1], d: dpart[2], hh: tpart[0] || 0, mm: tpart[1] || 0, key: parts[0], wd: new Date(Date.UTC(dpart[0], dpart[1] - 1, dpart[2])).getUTCDay() };
  }
  function dayKeyAdd(key, n) {
    const p = key.split('-').map(Number);
    const t = new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000);
    return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
  }
  function hLabel(hh) { const h = hh % 12 || 12; return h + (hh < 12 ? ' ص' : ' م'); }
  function timeLabel(iso) { const p = parseLocal(iso); const h = p.hh % 12 || 12; return h + ':' + pad(p.mm) + (p.hh < 12 ? ' ص' : ' م'); }
  function temp(c) {
    if (c === null || c === undefined || isNaN(c)) return '—';
    return state.set.unit === 'f' ? Math.round(c * 9 / 5 + 32) : Math.round(c);
  }
  const unitMark = () => state.set.unit === 'f' ? '°F' : '°';
  function dirName(deg) { if (deg === null || deg === undefined || isNaN(deg)) return ''; return DIRS[Math.round(((deg % 360) / 45)) % 8]; }
  function wmo(code, isDay) {
    const w = WMO[code] || ['حالة غير معروفة', '🌡', '🌡'];
    return { t: w[0], e: isDay === 0 ? w[2] : w[1] };
  }
  function num(v, d) { return (v === null || v === undefined || isNaN(v)) ? d : v; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function toast(msg) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2600);
  }

  /* ---------------- storage ---------------- */
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(K_SITES));
      if (Array.isArray(s) && s.length) state.sites = s;
    } catch (e) { }
    if (!state.sites.length) state.sites = DEFAULT_SITES.slice();
    try {
      const cfg = JSON.parse(localStorage.getItem(K_SET));
      if (cfg && typeof cfg === 'object') Object.assign(state.set, cfg);
    } catch (e) { }
    let last = null;
    try { last = localStorage.getItem(K_ACTIVE); } catch (e) { }
    state.activeId = state.sites.some(s => s.id === last) ? last : state.sites[0].id;
  }
  function saveSites() { try { localStorage.setItem(K_SITES, JSON.stringify(state.sites)); } catch (e) { } }
  function saveSet() { try { localStorage.setItem(K_SET, JSON.stringify(state.set)); } catch (e) { } }
  function readCache(id) { try { const c = JSON.parse(localStorage.getItem(K_CACHE + id)); if (c && c.data && c.data.current) return c; } catch (e) { } return null; }
  function writeCache(id, obj) { try { localStorage.setItem(K_CACHE + id, JSON.stringify(obj)); } catch (e) { } }

  const activeSite = () => state.sites.find(s => s.id === state.activeId) || state.sites[0];

  /* ---------------- api ---------------- */
  async function api(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 16000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  function forecastURL(site) {
    const p = [
      'latitude=' + site.lat, 'longitude=' + site.lon,
      'current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure',
      'hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,is_day',
      'daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset,uv_index_max',
      'timezone=auto', 'forecast_days=7', 'wind_speed_unit=kmh', 'temperature_unit=celsius'
    ];
    return 'https://api.open-meteo.com/v1/forecast?' + p.join('&');
  }
  function aqURL(site) {
    return 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + site.lat + '&longitude=' + site.lon +
      '&current=pm10,pm2_5,dust,uv_index&timezone=auto';
  }

  async function fetchSite(quiet) {
    const site = activeSite(); if (!site) return;
    state.loading = true;
    const btn = $('#btnRefresh'); if (btn) btn.classList.add('spin');
    try {
      const res = await Promise.all([api(forecastURL(site)), api(aqURL(site)).catch(() => null)]);
      const f = res[0], aq = res[1];
      if (!f || !f.current || !f.hourly || !f.daily) throw new Error('بيانات غير مكتملة');
      if (state.activeId !== site.id) return;
      state.data = f; state.aq = aq; state.at = Date.now(); state.offline = false;
      writeCache(site.id, { at: state.at, data: f, aq: aq });
      renderAll();
      if (!quiet) toast('تم التحديث');
    } catch (e) {
      state.offline = true;
      if (!state.data) renderError(); else renderAll();
      if (!quiet) toast(state.data ? 'مفيش نت — دي آخر بيانات محفوظة' : 'مش قادر أجيب البيانات، جرب تاني');
    } finally {
      state.loading = false;
      if (btn) btn.classList.remove('spin');
    }
  }

  async function loadSite(id, quiet) {
    state.activeId = id;
    try { localStorage.setItem(K_ACTIVE, id); } catch (e) { }
    renderSites();
    const c = readCache(id);
    if (c) { state.data = c.data; state.aq = c.aq; state.at = c.at; state.offline = false; renderAll(); }
    else { state.data = null; state.aq = null; state.at = 0; renderLoading(); }
    await fetchSite(quiet);
  }

  /* ---------------- render ---------------- */
  function renderSites() {
    const nav = $('#sites'); if (!nav) return;
    nav.innerHTML = state.sites.map(s =>
      '<button class="site' + (s.id === state.activeId ? ' on' : '') + '" data-site="' + esc(s.id) + '">' +
      esc(s.name) + '</button>'
    ).join('') + '<button class="site" id="chipAdd">＋ إضافة موقع</button>';
  }

  function renderLoading() {
    $('#content').innerHTML =
      '<div class="card"><div class="skel" style="width:55%;height:16px"></div>' +
      '<div class="skel" style="width:35%;height:44px;margin-top:14px"></div>' +
      '<div class="skel" style="width:70%;margin-top:14px"></div></div>' +
      '<div class="card"><div class="skel" style="width:40%"></div><div class="skel" style="width:80%;margin-top:12px"></div></div>';
  }

  function renderError() {
    $('#content').innerHTML =
      '<div class="card empty"><b>مش قادر أجيب بيانات الطقس</b>اتأكد من الاتصال بالنت وجرب تاني.' +
      '<div style="margin-top:14px"><button class="btn" id="btnRetry">جرب تاني</button></div></div>';
  }

  function renderAll() {
    const d = state.data; if (!d) return;
    const site = activeSite();
    const html = [offlineBar(), heroCard(site, d), workCard(d), alertsCard(d), hourlyCard(d), dailyCard(d), detailsCard(d), footerHtml()];
    $('#content').innerHTML = html.filter(Boolean).join('');
  }

  function offlineBar() {
    const parts = [];
    if (state.offline) parts.push('<div class="off">⚠️ <div>مفيش اتصال بالنت دلوقتي — دي آخر بيانات محفوظة' + (state.at ? ' ' + ago(state.at) : '') + '.</div></div>');
    else if (state.at && (Date.now() - state.at) > 3 * 3600 * 1000) parts.push('<div class="off">⏳ البيانات قديمة (' + ago(state.at) + ') — دوس تحديث.</div>');
    return parts.join('');
  }
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'قبل ' + m + (m === 1 ? ' دقيقة' : ' دقايق');
    const h = Math.round(m / 60);
    if (h < 24) return 'قبل ' + h + (h === 1 ? ' ساعة' : ' ساعات');
    return 'قبل ' + Math.round(h / 24) + ' يوم';
  }

  function heroCard(site, d) {
    const c = d.current, day = d.daily, w = wmo(c.weather_code, c.is_day);
    const rainToday = num(day.precipitation_probability_max && day.precipitation_probability_max[0], 0);
    return '<section class="card hero">' +
      '<div class="top"><div style="flex:1;min-width:0">' +
      '<div class="place">' + ico('pin') + '<span class="nm">' + esc(site.name) + '</span></div>' +
      '<div class="upd">آخر تحديث ' + (state.at ? ago(state.at) : '—') + ' · ' + timeLabel(c.time) + ' بالتوقيت المحلي</div>' +
      '</div></div>' +
      '<div class="big"><div class="t">' + temp(c.temperature_2m) + '<sup>' + unitMark() + '</sup></div>' +
      '<div><div class="em">' + w.e + '</div></div>' +
      '<div style="flex:1"><div class="d">' + w.t + '</div>' +
      '<div class="f">بيحس كأنه ' + temp(c.apparent_temperature) + unitMark() + '</div></div></div>' +
      '<div class="mini3">' +
      '<div class="m"><b>' + temp(day.temperature_2m_max[0]) + '°</b><i>العظمى</i></div>' +
      '<div class="m"><b>' + temp(day.temperature_2m_min[0]) + '°</b><i>الصغرى</i></div>' +
      '<div class="m"><b>' + Math.round(rainToday) + '%</b><i>احتمال مطر</i></div>' +
      '</div></section>';
  }

  function hourlyIndexAt(d, key, hh) {
    const want = key + 'T' + pad(hh) + ':00';
    return d.hourly.time.indexOf(want);
  }

  function workInfo(d) {
    const H = Number(state.set.workStart) || 7;
    const cur = d.current.time;
    const curKey = cur.slice(0, 10);
    const curHour = Number(cur.slice(11, 13));
    let key = curKey;
    if (curHour >= H) key = dayKeyAdd(curKey, 1);
    let idx = hourlyIndexAt(d, key, H);
    if (idx < 0) { key = curKey; idx = hourlyIndexAt(d, key, H); }
    if (idx < 0) return null;
    const h = d.hourly;
    return {
      key: key, idx: idx, hour: H, isTomorrow: key !== curKey,
      temp: h.temperature_2m[idx], feels: h.apparent_temperature[idx],
      wind: h.wind_speed_10m[idx], gust: h.wind_gusts_10m[idx],
      rain: h.precipitation_probability[idx], code: h.weather_code[idx], isDay: h.is_day ? h.is_day[idx] : 1
    };
  }

  function bestWindow(d) {
    const h = d.hourly, cur = d.current.time, curKey = cur.slice(0, 10), curHour = Number(cur.slice(11, 13));
    const key = curHour >= 15 ? dayKeyAdd(curKey, 1) : curKey;
    const first = key === curKey ? Math.max(6, curHour + 1) : 6;
    let best = null;
    for (let s = first; s <= 15; s++) {
      const i = hourlyIndexAt(d, key, s);
      if (i < 0) continue;
      let mr = 0, mw = 0, mg = 0, mt = -99;
      for (let k = 0; k < 3; k++) {
        if (i + k >= h.time.length) break;
        mr = Math.max(mr, num(h.precipitation_probability[i + k], 0));
        mw = Math.max(mw, num(h.wind_speed_10m[i + k], 0));
        mg = Math.max(mg, num(h.wind_gusts_10m[i + k], 0));
        mt = Math.max(mt, num(h.temperature_2m[i + k], 0));
      }
      const score = mr * 3 + mw * 2 + mg * 1.2 + Math.max(0, mt - 34) * 3;
      if (!best || score < best.score) best = { score: score, from: s, to: s + 3, rain: mr, wind: mw, gust: mg, key: key };
    }
    return best;
  }

  function verdictFor(wi) {
    if (!wi) return { lvl: 'warn', txt: 'مش قادر أحسب بداية يوم العمل' };
    const wl = Number(state.set.windWarn) || 30;
    const bad = [];
    if (num(wi.rain, 0) >= 50) bad.push('احتمال مطر عالي (' + Math.round(wi.rain) + '%)');
    if (num(wi.gust, 0) >= 45 || num(wi.wind, 0) >= 35) bad.push('رياح قوية (' + Math.round(wi.wind) + ' كم/س)');
    if (num(wi.temp, 20) >= 40) bad.push('حرارة عالية (' + temp(wi.temp) + '°)');
    if (num(wi.temp, 20) <= 6) bad.push('برد شديد (' + temp(wi.temp) + '°)');
    if (bad.length) return { lvl: 'bad', txt: bad.join(' · ') };
    const warn = [];
    if (num(wi.rain, 0) >= 30) warn.push('احتمال مطر ' + Math.round(wi.rain) + '%');
    if (num(wi.gust, 0) >= 35 || num(wi.wind, 0) >= wl) warn.push('رياح نشطة (' + Math.round(wi.wind) + ' كم/س)');
    if (num(wi.temp, 20) >= 36) warn.push('حرارة مرتفعة (' + temp(wi.temp) + '°)');
    if (num(wi.temp, 20) <= 10) warn.push('جو بارد (' + temp(wi.temp) + '°)');
    if (warn.length) return { lvl: 'warn', txt: 'خد بالك: ' + warn.join(' · ') };
    return { lvl: 'ok', txt: 'الجو مناسب لبداية العمل' };
  }

  function workCard(d) {
    const wi = workInfo(d);
    if (!wi) return '';
    const v = verdictFor(wi);
    const w = wmo(wi.code, wi.isDay);
    const bw = bestWindow(d);
    const bwDay = bw ? (bw.key === d.current.time.slice(0, 10) ? 'النهارده' : 'بكره') : '';
    const bwLine = bw ? '<div class="window">أحسن نافذة للعمل ' + bwDay + ': <b>' + hLabel(bw.from) + ' – ' + hLabel(bw.to) + '</b>' +
      ' · مطر ' + Math.round(bw.rain) + '% · رياح ' + Math.round(bw.wind) + ' كم/س</div>' : '';
    return '<section class="card work">' +
      '<div class="h3">' + ico('clock') + ' بداية يوم العمل <span class="sp">' + (wi.isTomorrow ? 'بكره' : 'النهارده') + '</span></div>' +
      '<div class="line"><div class="wtime">' + hLabel(wi.hour) + '</div>' +
      '<div class="wt">' + temp(wi.temp) + '°</div><div style="font-size:26px">' + w.e + '</div>' +
      '<div class="wmeta">بيحس كأنه ' + temp(wi.feels) + unitMark() + '<br>رياح ' + Math.round(num(wi.wind, 0)) + ' كم/س · مطر ' + Math.round(num(wi.rain, 0)) + '%</div>' +
      '</div>' +
      '<div class="verdict ' + v.lvl + '">' + ico(v.lvl === 'ok' ? 'check' : 'warn') + '<span>' + v.txt + '</span></div>' + bwLine +
      '</section>';
  }

  function alertsCard(d) {
    const day = d.daily, aq = state.aq && state.aq.current ? state.aq.current : null;
    const list = [];
    const rp = num(day.precipitation_probability_max[0], 0);
    const rainSum = num(day.precipitation_sum[0], 0);
    if (rp >= 60) list.push(['bad', '🌧', 'احتمال مطر عالي النهارده (' + Math.round(rp) + '%' + (rainSum > 0 ? ' · متوقع ' + rainSum.toFixed(1) + ' مم' : '') + ') — غطِّ المعدات والأسمنت.']);
    else if (rp >= 35) list.push(['warn', '🌦', 'احتمال مطر (' + Math.round(rp) + '%) — خلي الغطا جاهز.']);
    const g = num(day.wind_gusts_10m_max[0], 0), ws = num(day.wind_speed_10m_max[0], 0);
    if (g >= 50) list.push(['bad', '💨', 'هبات رياح قوية النهارده (لحد ' + Math.round(g) + ' كم/س) — خطر على الرفع بالونش والسقالات.']);
    else if (g >= 35) list.push(['warn', '💨', 'رياح نشطة (هبات لحد ' + Math.round(g) + ' كم/س · سرعة ' + Math.round(ws) + ') — خد بالك من الألواح والمواد الخفيفة.']);
    const tmax = num(day.temperature_2m_max[0], 20), tmin = num(day.temperature_2m_min[0], 20);
    if (tmax >= 40) list.push(['bad', '🔥', 'حرارة عالية (' + temp(tmax) + '°) — جدول الصباح الباكر واشرب مياه كتير.']);
    else if (tmax >= 36) list.push(['warn', '🔥', 'حرارة مرتفعة (' + temp(tmax) + '°) — ظلل وأشرب مياه.']);
    if (tmin <= 6) list.push(['warn', '🥶', 'برد قوي الصبح (' + temp(tmin) + '°).']);
    const uv = num(day.uv_index_max[0], 0);
    if (uv >= 8) list.push(['warn', '☀️', 'أشعة شمس قوية (UV ' + Math.round(uv) + ') — كاب وقفطان.']);
    if (aq && num(aq.pm10, 0) >= 150) list.push(['bad', '🌪', 'غبار عالي (PM10 ' + Math.round(aq.pm10) + ') — كمامة ونظارات، وقلل الشغل المكشوف.']);
    else if (aq && num(aq.pm10, 0) >= 80) list.push(['warn', '🌪', 'غبار متوسط (PM10 ' + Math.round(aq.pm10) + ') — كمامة لو هتقعد بره كتير.']);
    if (!list.length) return '';
    return '<section class="card"><div class="h3">' + ico('bell') + ' تنبيهات النهارده</div><div class="alerts">' +
      list.map(a => '<div class="alert ' + a[0] + '">' + ico('warn', 'ic') + '<div>' + a[2] + '</div></div>').join('') +
      '</div></section>';
  }

  function hourlyCard(d) {
    const h = d.hourly, cur = d.current.time;
    let start = h.time.findIndex(t => t.slice(0, 13) >= cur.slice(0, 13));
    if (start < 0) start = 0;
    const items = [];
    for (let i = start; i < Math.min(start + 24, h.time.length); i++) {
      const p = parseLocal(h.time[i]);
      const w = wmo(h.weather_code[i], h.is_day ? h.is_day[i] : 1);
      const rp = num(h.precipitation_probability[i], 0);
      items.push('<div class="hr' + (i === start ? ' now' : '') + '">' +
        '<div class="h">' + (i === start ? 'دلوقتي' : hLabel(p.hh)) + '</div>' +
        '<div class="e">' + w.e + '</div>' +
        '<div class="t">' + temp(h.temperature_2m[i]) + '°</div>' +
        '<div class="r">' + (rp >= 10 ? '💧' + Math.round(rp) + '%' : '') + '</div></div>');
    }
    return '<section class="card"><div class="h3">' + ico('timer') + ' الساعات الجاية <span class="sp">24 ساعة</span></div>' +
      '<div class="hours">' + items.join('') + '</div></section>';
  }

  function dailyCard(d) {
    const day = d.daily;
    const mins = day.temperature_2m_min.map(v => num(v, 0)), maxs = day.temperature_2m_max.map(v => num(v, 0));
    const lo = Math.min.apply(null, mins), hi = Math.max.apply(null, maxs);
    const span = Math.max(1, hi - lo);
    const todayKey = d.current.time.slice(0, 10);
    const rows = day.time.map((t, i) => {
      const p = parseLocal(t);
      const w = wmo(day.weather_code[i], 1);
      const a = Math.round((mins[i] - lo) / span * 100), b = Math.round((maxs[i] - lo) / span * 100);
      const label = t === todayKey ? 'النهارده' : (t === dayKeyAdd(todayKey, 1) ? 'بكره' : WD[p.wd]);
      const rp = num(day.precipitation_probability_max[i], 0);
      return '<div class="day">' +
        '<div class="dn">' + label + '<small>' + p.d + '/' + p.m + '</small></div>' +
        '<div class="de">' + w.e + '</div>' +
        '<div class="dr' + (rp >= 30 ? ' wet' : '') + '">' + Math.round(rp) + '%</div>' +
        '<div class="bar"><i style="right:' + Math.max(0, Math.min(a, 96)) + '%;left:' + Math.max(0, 100 - b) + '%"></i></div>' +
        '<div class="dt"><b>' + temp(maxs[i]) + '°</b> / ' + temp(mins[i]) + '°</div>' +
        '</div>';
    }).join('');
    return '<section class="card"><div class="h3">' + ico('cal') + ' توقعات 7 أيام</div>' + rows + '</section>';
  }

  function detailsCard(d) {
    const c = d.current, day = d.daily, aq = state.aq && state.aq.current ? state.aq.current : null;
    const items = [
      ['الرياح', Math.round(num(c.wind_speed_10m, 0)) + ' كم/س', dirName(c.wind_direction_10m) + ' · هبات ' + Math.round(num(c.wind_gusts_10m, 0))],
      ['الرطوبة', Math.round(num(c.relative_humidity_2m, 0)) + '%', 'السحاب ' + Math.round(num(c.cloud_cover, 0)) + '%'],
      ['الضغط الجوي', Math.round(num(c.surface_pressure, 0)) + ' hPa', 'مستوى البحر'],
      ['الأشعة UV', aq && aq.uv_index !== undefined ? Math.round(num(aq.uv_index, 0)) + '' : '—', 'أقصى النهارده ' + Math.round(num(day.uv_index_max[0], 0))],
      ['الشروق', timeLabel(day.sunrise[0]), 'الغروب ' + timeLabel(day.sunset[0])],
      ['الغبار PM10', aq ? Math.round(num(aq.pm10, 0)) + ' µg/m³' : '—', aq ? 'PM2.5 ' + Math.round(num(aq.pm2_5, 0)) : 'غير متاح'],
      ['أعلى هبات النهارده', Math.round(num(day.wind_gusts_10m_max[0], 0)) + ' كم/س', 'أعلى سرعة ' + Math.round(num(day.wind_speed_10m_max[0], 0))],
      ['مطر متوقع النهارده', (num(day.precipitation_sum[0], 0)).toFixed(1) + ' مم', 'احتمال ' + Math.round(num(day.precipitation_probability_max[0], 0)) + '%']
    ];
    return '<section class="card"><div class="h3">' + ico('chart') + ' تفاصيل</div><div class="grid">' +
      items.map(i => '<div class="dt2"><i>' + i[0] + '</i><b>' + i[1] + '</b><small>' + i[2] + '</small></div>').join('') +
      '</div></section>';
  }

  function footerHtml() {
    return '<footer>البيانات من Open-Meteo · بتتحدث تلقائي كل 10 دقايق<br>النسخة 1.0 · كل حاجة محفوظة على الموبايل</footer>';
  }

  /* ---------------- sheets ---------------- */
  function openSheet(id) { const el = document.getElementById(id); if (el) el.classList.add('on'); }
  function closeSheet(id) { const el = document.getElementById(id); if (el) el.classList.remove('on'); }
  function closeAll() { $$('.sheetWrap').forEach(e => e.classList.remove('on')); }

  function renderSettings() {
    const hrs = [5, 6, 7, 8, 9, 10];
    $('#setHour').className = 'chips tight';
    $('#setHour').innerHTML = hrs.map(h => '<button class="chip' + (Number(state.set.workStart) === h ? ' on' : '') + '" data-hour="' + h + '">' + hLabel(h) + '</button>').join('');
    $('#setUnit').innerHTML = [['c', 'مئوية °C'], ['f', 'فهرنهايت °F']].map(u => '<button class="chip' + (state.set.unit === u[0] ? ' on' : '') + '" data-unit="' + u[0] + '">' + u[1] + '</button>').join('');
    $('#setWind').innerHTML = [20, 30, 40].map(w => '<button class="chip' + (Number(state.set.windWarn) === w ? ' on' : '') + '" data-wind="' + w + '">' + w + ' كم/س</button>').join('');
    $('#delSites').innerHTML = state.sites.map(s =>
      '<div class="it"><div class="nm">' + esc(s.name) + '<small><span class="crd">' + s.lat.toFixed(3) + ', ' + s.lon.toFixed(3) + '</span></small></div>' +
      '<button class="btn bad" data-del="' + esc(s.id) + '" style="padding:6px 10px;font-size:12.5px">حذف</button></div>'
    ).join('');
  }

  function renderResults(list) {
    const box = $('#results');
    if (!list.length) { box.innerHTML = '<div class="empty" style="padding:16px 6px">مفيش نتائج. جرب الاسم بالإنجليزي أو اكتب الإحداثيات تحت.</div>'; return; }
    box.innerHTML = list.map((r, i) =>
      '<button class="it" data-pick="' + i + '"><div class="nm">' + esc(r.name) +
      '<small>' + esc([r.admin1, r.country].filter(Boolean).join(' · ')) + ' · <span class="crd">' + Number(r.latitude).toFixed(3) + ', ' + Number(r.longitude).toFixed(3) + '</span></small></div>' +
      '<span class="plus">＋</span></button>'
    ).join('');
    box._list = list;
  }

  function addSite(site) {
    if (state.sites.some(s => Math.abs(s.lat - site.lat) < 0.002 && Math.abs(s.lon - site.lon) < 0.002)) { toast('الموقع ده متضاف بالفعل'); return; }
    site.id = site.id || ('s' + Math.random().toString(36).slice(2, 8));
    state.sites.push(site); saveSites(); closeAll(); renderSites();
    loadSite(site.id);
    toast('اتضاف ' + site.name);
  }

  async function doSearch() {
    const q = ($('#q').value || '').trim();
    if (!q) { toast('اكتب اسم المكان'); return; }
    const box = $('#results'); box.innerHTML = '<div class="empty" style="padding:16px 6px">بيدور…</div>';
    const mk = lang => 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=8&language=' + lang + '&format=json';
    try {
      let r = await api(mk('ar'));
      let list = (r && r.results) || [];
      if (!list.length) { r = await api(mk('en')); list = (r && r.results) || []; }
      renderResults(list);
    } catch (e) { box.innerHTML = '<div class="empty" style="padding:16px 6px">مش قادر أدور دلوقتي. اتأكد من النت.</div>'; }
  }

  function geoMe() {
    if (!navigator.geolocation) { toast('الموبايل مش بيدعم تحديد الموقع'); return; }
    toast('بحدد موقعك…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      addSite({ name: 'موقعي الحالي', lat: +pos.coords.latitude.toFixed(4), lon: +pos.coords.longitude.toFixed(4) });
    }, function () { toast('مقدرتش أحدد موقعك — اسمح بالموقع أو اكتبه يدوي'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  function manualAdd() {
    const name = ($('#mName').value || '').trim() || 'موقع';
    const lat = parseFloat($('#mLat').value), lon = parseFloat($('#mLon').value);
    if (isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { toast('الإحداثيات مش صح'); return; }
    addSite({ name: name, lat: lat, lon: lon });
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (e) {
    const t = e.target.closest('[data-site],[data-close],[data-hour],[data-unit],[data-wind],[data-del],[data-pick],#chipAdd,#btnRefresh,#btnAdd,#btnSettings,#btnRetry');
    if (!t) return;
    if (t.dataset.site) { loadSite(t.dataset.site); return; }
    if (t.dataset.close) { closeSheet(t.dataset.close); return; }
    if (t.id === 'chipAdd' || t.id === 'btnAdd') { openSheet('sheetAdd'); setTimeout(() => { const q = $('#q'); if (q) q.focus(); }, 120); return; }
    if (t.id === 'btnRefresh') { if (state.loading) return; fetchSite(); return; }
    if (t.id === 'btnSettings') { renderSettings(); openSheet('sheetSet'); return; }
    if (t.id === 'btnRetry') { fetchSite(); return; }
    if (t.dataset.hour) { state.set.workStart = Number(t.dataset.hour); saveSet(); renderSettings(); renderAll(); return; }
    if (t.dataset.unit) { state.set.unit = t.dataset.unit; saveSet(); renderSettings(); renderAll(); return; }
    if (t.dataset.wind) { state.set.windWarn = Number(t.dataset.wind); saveSet(); renderSettings(); renderAll(); return; }
    if (t.dataset.del) {
      if (state.sites.length <= 1) { toast('لازم يفضل موقع واحد على الأقل'); return; }
      const id = t.dataset.del;
      state.sites = state.sites.filter(s => s.id !== id);
      saveSites();
      try { localStorage.removeItem(K_CACHE + id); } catch (err) { }
      renderSettings();
      if (state.activeId === id) { state.activeId = state.sites[0].id; loadSite(state.activeId, true); }
      else renderSites();
      toast('اتحذف');
      return;
    }
    if (t.dataset.pick !== undefined && t.dataset.pick !== '') {
      const list = $('#results')._list || [];
      const r = list[Number(t.dataset.pick)];
      if (r) addSite({ name: r.name + (r.country_code && r.country_code !== 'EG' ? ' · ' + r.country : ''), lat: r.latitude, lon: r.longitude });
      return;
    }
  });

  document.addEventListener('click', function (e) {
    if (e.target.classList && e.target.classList.contains('sheetWrap')) closeAll();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(); });

  function bindSheetInputs() {
    const s = $('#btnSearch'); if (s) s.addEventListener('click', doSearch);
    const q = $('#q'); if (q) q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
    const g = $('#btnGeo'); if (g) g.addEventListener('click', geoMe);
    const m = $('#btnManual'); if (m) m.addEventListener('click', manualAdd);
  }

  /* ---------------- boot ---------------- */
  load();
  renderSites();
  bindSheetInputs();
  loadSite(state.activeId, true);

  setInterval(function () { if (!document.hidden && !state.loading) fetchSite(true); }, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.at && Date.now() - state.at > 10 * 60 * 1000) fetchSite(true);
  });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
  }
})();
