/* طقس الموقع — الإشعارات والتنبيهات: زلازل + طقس شديد */
(function () {
  'use strict';

  var A_K = 'wx.alerts.v1';
  var CFG_CACHE = 'wx-alertcfg', CFG_URL = '/__wx_alerts_cfg';
  var DEF = { on: false, mag: 4, radius: 500, quakes: true, rain: true, wind: true, dust: true, heat: true };
  var st = Object.assign({}, DEF);
  var data = { quakes: [], wa: [], at: 0, err: null, site: null };
  var seen = { ids: {}, days: {} };
  var busy = false;

  /* ---------- helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function n(v, d) { return (v === null || v === undefined || isNaN(v)) ? d : Number(v); }
  function pad(x) { return String(x).padStart(2, '0'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function readJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  function siteOf() {
    try {
      var sites = readJSON(localStorage.getItem('wx.sites.v1') || '[]');
      var id = localStorage.getItem('wx.active.v1');
      var s = (Array.isArray(sites) && (sites.filter(function (x) { return x.id === id; })[0] || sites[0])) || null;
      if (s && isFinite(s.lat) && isFinite(s.lon)) return s;
    } catch (e) { }
    return { id: 'qantara', name: 'القنطرة غرب', lat: 30.8639, lon: 32.30251 };
  }

  function haversine(la1, lo1, la2, lo2) {
    var R = 6371, d2r = Math.PI / 180;
    var dLa = (la2 - la1) * d2r, dLo = (lo2 - lo1) * d2r;
    var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1 * d2r) * Math.cos(la2 * d2r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function ago(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'قبل ' + m + ' دقيقة';
    var h = Math.round(m / 60);
    if (h < 24) return 'قبل ' + h + ' ساعة';
    var d = Math.round(h / 24);
    if (d < 30) return 'قبل ' + d + ' يوم';
    return 'قبل ' + Math.round(d / 30) + ' شهر';
  }

  function api(url, ms) {
    var ctl = new AbortController();
    var t = setTimeout(function () { ctl.abort(); }, ms || 16000);
    return fetch(url, { signal: ctl.signal, cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
  }

  /* ---------- places ---------- */
  var DIRA = { N: 'شمال', NNE: 'شمال شمال شرق', NE: 'شمال شرق', ENE: 'شرق شمال شرق', E: 'شرق', ESE: 'شرق جنوب شرق', SE: 'جنوب شرق', SSE: 'جنوب جنوب شرق', S: 'جنوب', SSW: 'جنوب جنوب غرب', SW: 'جنوب غرب', WSW: 'غرب جنوب غرب', W: 'غرب', WNW: 'غرب شمال غرب', NW: 'شمال غرب', NNW: 'شمال شمال غرب' };
  var CO = {
    'Turkey': 'تركيا', 'Jordan': 'الأردن', 'Egypt': 'مصر', 'Greece': 'اليونان', 'Cyprus': 'قبرص', 'Israel': 'إسرائيل',
    'Palestine': 'فلسطين', 'Palestinian Territory': 'فلسطين', 'Saudi Arabia': 'السعودية', 'Lebanon': 'لبنان', 'Syria': 'سوريا',
    'Iraq': 'العراق', 'Libya': 'ليبيا', 'Sudan': 'السودان', 'Italy': 'إيطاليا', 'Crete': 'كريت', 'Greece.': 'اليونان',
    'Mediterranean Sea': 'البحر المتوسط', 'Red Sea': 'البحر الأحمر', 'Dead Sea': 'البحر الميت', 'Ethiopia': 'إثيوبيا',
    'Eritrea': 'إريتريا', 'Yemen': 'اليمن', 'Kuwait': 'الكويت', 'Bulgaria': 'بلغاريا', 'Romania': 'رومانيا', 'Georgia': 'جورجيا',
    'Armenia': 'أرمينيا', 'Azerbaijan': 'أذربيجان', 'Tunisia': 'تونس', 'Algeria': 'الجزائر', 'Morocco': 'المغرب', 'Chad': 'تشاد',
    'Niger': 'النيجر', 'Malta': 'مالطا', 'Iran': 'إيران', 'Kuwait.': 'الكويت', 'Djibouti': 'جيبوتي', 'Somalia': 'الصومال'
  };
  function placeRest(t) {
    var p = String(t).split(',');
    var city = (p[0] || '').trim();
    var country = p.slice(1).join(',').trim();
    return country ? city + '، ' + (CO[country] || country) : city;
  }
  function placeAr(p) {
    if (!p) return 'مكان غير معروف';
    var m = String(p).match(/^(\d+)\s*km\s*([NSEW]{1,3})\s+of\s+(.+)$/);
    if (m) return 'على بعد ' + m[1] + ' كم ' + (DIRA[m[2]] || m[2]) + ' من ' + placeRest(m[3]);
    return placeRest(p);
  }

  /* ---------- storage shared with the service worker ---------- */
  function readCfg() {
    if (!('caches' in window)) return Promise.resolve(null);
    return caches.open(CFG_CACHE).then(function (c) { return c.match(CFG_URL); })
      .then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
  }
  function writeCfg() {
    if (!('caches' in window)) return Promise.resolve();
    var body = JSON.stringify({ site: siteOf(), set: st, seen: seen, updated: Date.now() });
    return caches.open(CFG_CACHE).then(function (c) {
      return c.put(CFG_URL, new Response(body, { headers: { 'content-type': 'application/json' } }));
    }).catch(function () { });
  }
  function loadSet() {
    var s = readJSON(localStorage.getItem(A_K) || 'null');
    if (s && typeof s === 'object') Object.assign(st, s);
  }
  function saveSet() {
    try { localStorage.setItem(A_K, JSON.stringify(st)); } catch (e) { }
    writeCfg();
  }

  /* ---------- data ---------- */
  function quakeURL(s) {
    return 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson' +
      '&latitude=' + s.lat + '&longitude=' + s.lon +
      '&maxradiuskm=' + st.radius + '&minmagnitude=' + Math.max(0, Number(st.mag) - 1) +
      '&orderby=time&limit=60';
  }
  function wxURL(s) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + s.lat + '&longitude=' + s.lon +
      '&current=temperature_2m,weather_code,precipitation,wind_gusts_10m&timezone=auto&forecast_days=3&wind_speed_unit=kmh' +
      '&hourly=precipitation_probability,precipitation,weather_code,wind_gusts_10m,temperature_2m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_gusts_10m_max,uv_index_max';
  }
  function aqURL(s) {
    return 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + s.lat + '&longitude=' + s.lon +
      '&current=pm10,pm2_5,dust&timezone=auto';
  }

  function getQuakes(s) {
    return api(quakeURL(s)).then(function (j) {
      var out = ((j && j.features) || []).map(function (f) {
        var c = (f.geometry && f.geometry.coordinates) || [0, 0, 0];
        return {
          id: f.id, mag: n(f.properties.mag, null), place: f.properties.place, t: n(f.properties.time, 0),
          url: f.properties.url, depth: n(c[2], 0), dist: haversine(s.lat, s.lon, c[1], c[0])
        };
      }).filter(function (q) { return q.mag !== null && q.dist <= st.radius * 1.05; });
      out.sort(function (a, b) { return b.t - a.t; });
      return out;
    });
  }

  /* ---------- weather alerts ---------- */
  function weatherAlerts(f, aq) {
    var out = [];
    if (!f || !f.daily) return out;
    var D = f.daily, H = f.hourly || {}, cur = f.current || {};
    var nowIso = cur.time || (H.time && H.time[0]) || '';
    var days = D.time || [];
    var hh = function (iso) { var p = String(iso).slice(11, 13); var h = Number(p) % 12 || 12; return h + (Number(p) < 12 ? ' الصبح' : ' بعد الظهر'); };

    for (var i = 0; i < Math.min(2, days.length); i++) {
      var key = days[i], when = i === 0 ? 'النهارده' : 'بكره';
      var rp = n((D.precipitation_probability_max || [])[i], 0);
      var rs = n((D.precipitation_sum || [])[i], 0);
      if (rp >= 70 || rs >= 15) out.push({ key: 'rain:' + key, sev: 'bad', icon: '🌧', title: 'مطر غزير ' + when, detail: 'احتمال ' + Math.round(rp) + '% · متوقع ' + rs.toFixed(1) + ' مم — غطِّ المعدات والأسمنت، وبلاش صب أو حفر في المكشوف.' });
      else if (rp >= 45 || rs >= 3) out.push({ key: 'rain:' + key, sev: 'warn', icon: '🌦', title: 'مطر ' + when, detail: 'احتمال ' + Math.round(rp) + '% · متوقع ' + rs.toFixed(1) + ' مم — خلي الغطا جاهز.' });

      var g = n((D.wind_gusts_10m_max || [])[i], 0);
      if (g >= 60) out.push({ key: 'wind:' + key, sev: 'bad', icon: '💨', title: 'هبات رياح شديدة ' + when, detail: 'لحد ' + Math.round(g) + ' كم/س — وقف الرفع بالونش والسقالات.' });
      else if (g >= 40) out.push({ key: 'wind:' + key, sev: 'warn', icon: '💨', title: 'رياح نشطة ' + when, detail: 'هبات لحد ' + Math.round(g) + ' كم/س — خد بالك من الألواح والمواد الخفيفة.' });

      var tx = n((D.temperature_2m_max || [])[i], 25), tn = n((D.temperature_2m_min || [])[i], 15);
      if (tx >= 42) out.push({ key: 'heat:' + key, sev: 'bad', icon: '🔥', title: 'حرارة شديدة ' + when, detail: 'لحد ' + Math.round(tx) + '° — جدول الشغل قبل الضهر واشرب مياه كل نص ساعة.' });
      else if (tx >= 38) out.push({ key: 'heat:' + key, sev: 'warn', icon: '🔥', title: 'حرارة عالية ' + when, detail: 'لحد ' + Math.round(tx) + '° — ظلل وأشرب مياه كتير.' });
      if (tn <= 4) out.push({ key: 'cold:' + key, sev: 'warn', icon: '🥶', title: 'برد قوي ' + when, detail: 'الصغرى ' + Math.round(tn) + '° — خد بالك من الصب اللي بيشقق.' });

      var uv = n((D.uv_index_max || [])[i], 0);
      if (uv >= 10) out.push({ key: 'uv:' + key, sev: 'warn', icon: '☀️', title: 'أشعة شمس قوية ' + when, detail: 'UV ' + Math.round(uv) + ' — كاب وقفطان وواقي شمس.' });
    }

    /* عواصف رعدية في الـ36 ساعة الجاية */
    if (H.time && H.weather_code) {
      var lim = Date.now() + 36 * 3600 * 1000, best = null;
      for (var k = 0; k < H.time.length; k++) {
        if (H.weather_code[k] >= 95) {
          var tt = new Date(H.time[k]).getTime();
          if (tt >= Date.now() - 3600e3 && tt <= lim) { best = H.time[k]; break; }
        }
      }
      if (best) out.push({ key: 'storm:' + String(best).slice(0, 10), sev: 'bad', icon: '⛈', title: 'عاصفة رعدية متوقعة', detail: 'حولي الساعة ' + hh(best) + ' — ابتعد عن المعادن والأعمدة، وبلاش شغل على ارتفاع.' });
    }

    /* غبار */
    var a = aq && aq.current ? aq.current : null;
    if (a) {
      var pm = n(a.pm10, 0), key2 = 'dust:' + String(nowIso).slice(0, 10);
      if (pm >= 150) out.push({ key: key2, sev: 'bad', icon: '🌪', title: 'غبار كثيف', detail: 'PM10 ' + Math.round(pm) + ' ميكروجرام — كمامة ونظارات، وقلل الشغل المكشوف.' });
      else if (pm >= 80) out.push({ key: key2, sev: 'warn', icon: '🌪', title: 'غبار متوسط', detail: 'PM10 ' + Math.round(pm) + ' ميكروجرام — كمامة لو هتقعد بره كتير.' });
    }
    return out;
  }

  function filterTypes(list) {
    return list.filter(function (a) {
      if (a.key.indexOf('rain:') === 0 || a.key.indexOf('storm:') === 0) return st.rain;
      if (a.key.indexOf('wind:') === 0) return st.wind;
      if (a.key.indexOf('dust:') === 0) return st.dust;
      return st.heat;
    });
  }

  /* ---------- notifications ---------- */
  function perm() { return (typeof Notification !== 'undefined') ? Notification.permission : 'unsupported'; }
  function notify(title, body, tag) {
    var opts = { body: body, tag: tag, icon: 'icon.svg', badge: 'icon.svg', dir: 'rtl', lang: 'ar', data: { url: './' } };
    var reg = navigator.serviceWorker && navigator.serviceWorker.ready;
    if (!reg) { try { new Notification(title, opts); return Promise.resolve(true); } catch (e) { return Promise.resolve(false); } }
    return reg.then(function (r) { return r.showNotification(title, opts); }).then(function () { return true; }).catch(function () {
      try { new Notification(title, opts); return true; } catch (e) { return false; }
    });
  }

  function quakeText(q) {
    return placeAr(q.place) + ' · عمق ' + Math.round(q.depth) + ' كم · ' + ago(q.t);
  }

  function maybeNotify(quakes, wa) {
    if (!st.on || perm() !== 'granted') return Promise.resolve(0);
    var jobs = [], fresh = [];
    if (st.quakes) {
      var known = Object.keys(seen.ids).length;
      quakes.forEach(function (q) {
        if (q.mag < st.mag) return;
        if (seen.ids[q.id]) return;
        seen.ids[q.id] = Date.now();
        if (!known) return;            /* أول مرة: بنسجّل من غير ما نزعّج */
        fresh.push(q);
      });
    }
    wa.forEach(function (a) {
      if (a.sev === 'info') return;
      if (seen.days[a.key]) return;
      seen.days[a.key] = Date.now();
      fresh.push(a);
    });
    fresh.slice(0, 4).forEach(function (x) {
      if (x.id && x.mag !== undefined) jobs.push(notify('زلزال M ' + x.mag.toFixed(1) + ' على بعد ' + Math.round(x.dist) + ' كم من ' + (data.site ? data.site.name : 'موقعك'), quakeText(x), 'wx-quake-' + x.id));
      else jobs.push(notify(x.icon + ' ' + x.title, x.detail, 'wx-' + x.key));
    });
    var keys = Object.keys(seen.days);
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach(function (k) { delete seen.days[k]; });
    return Promise.all(jobs).then(function () { writeCfg(); return fresh.length; });
  }

  /* ---------- check ---------- */
  function runCheck(opts) {
    if (busy) return Promise.resolve();
    busy = true;
    var s = siteOf();
    data.site = s;
    var pQ = st.quakes !== false ? getQuakes(s).catch(function () { return null; }) : Promise.resolve([]);
    var pW = api(wxURL(s)).catch(function () { return null; });
    var pA = api(aqURL(s)).catch(function () { return null; });
    return Promise.all([pQ, pW, pA]).then(function (r) {
      var q = r[0], f = r[1], a = r[2];
      if (q) data.quakes = q;
      var wa = filterTypes(weatherAlerts(f, a));
      data.wa = wa;
      data.at = Date.now();
      data.err = (!q && !f) ? 'مش قادر أجيب البيانات' : null;
      renderPanel();
      renderBadge();
      return maybeNotify(data.quakes, wa);
    }).catch(function (e) {
      data.err = 'حصل خطأ في التحديث';
      renderPanel();
    }).then(function (cnt) {
      busy = false;
      if (cnt && (opts && opts.toast)) toast('اتبعت ' + cnt + ' إشعار');
      return cnt;
    });
  }

  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }

  /* ---------- ui ---------- */
  var CSS = [
    '#wxaBtn{position:relative}',
    '#wxaBtn .dot{position:absolute;top:4px;inset-inline-end:4px;width:8px;height:8px;border-radius:50%;background:#ef5b5b;box-shadow:0 0 0 2px var(--bg);display:none}',
    '#wxaBtn.has .dot{display:block}',
    '.wxaWrap{position:fixed;inset:0;z-index:90;background:var(--bg);display:none;flex-direction:column}',
    '.wxaWrap.on{display:flex}',
    '.wxaHead{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 12px;display:flex;align-items:center;gap:8px;padding-top:calc(10px + env(safe-area-inset-top))}',
    '.wxaHead .t{flex:1;font-size:16px;font-weight:700;color:var(--am)}',
    '.wxaBody{flex:1;overflow-y:auto;padding:10px 12px calc(26px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:10px}',
    '.wxaBody .card{padding:12px 13px}',
    '.wxaState{display:flex;align-items:center;gap:9px;font-size:12.5px;line-height:1.7;color:var(--mut)}',
    '.wxaState b{color:var(--tx);font-size:13.5px;display:block}',
    '.wxaState .ok{color:var(--ok)}',
    '.wxaState .no{color:#ff9a9a}',
    '.wxaQ{display:flex;gap:10px;align-items:flex-start;background:#0d151d;border:1px solid var(--line);border-radius:11px;padding:9px 10px;margin-bottom:7px;text-decoration:none;color:var(--tx)}',
    '.wxaQ .mg{flex:none;min-width:52px;text-align:center;border-radius:9px;padding:5px 6px;font-weight:800;font-size:14px;font-variant-numeric:tabular-nums}',
    '.wxaQ .mg small{display:block;font-size:9.5px;font-weight:600;opacity:.85;margin-top:1px}',
    '.wxaQ .mg.b3{background:rgba(74,168,255,.14);color:#8ecbff;border:1px solid rgba(74,168,255,.3)}',
    '.wxaQ .mg.b4{background:rgba(245,165,36,.14);color:var(--am);border:1px solid rgba(245,165,36,.35)}',
    '.wxaQ .mg.b5{background:rgba(239,120,60,.16);color:#ffb27a;border:1px solid rgba(239,120,60,.38)}',
    '.wxaQ .mg.b6{background:rgba(239,91,91,.16);color:#ff9a9a;border:1px solid rgba(239,91,91,.4)}',
    '.wxaQ .tx{flex:1;min-width:0;font-size:12.5px;line-height:1.6}',
    '.wxaQ .tx b{display:block;font-size:13px;margin-bottom:2px}',
    '.wxaQ .tx small{color:var(--mut);font-size:11px;display:block}',
    '.wxaNote{font-size:11.5px;color:var(--mut);line-height:1.9;background:#0b1118;border:1px dashed var(--line);border-radius:11px;padding:9px 11px}',
    '.wxaNote b{color:var(--am)}',
    '.wxaSrc{font-size:11px;color:var(--mut);text-align:center;line-height:1.8}'
  ].join('');

  function buildUI() {
    var style = document.createElement('style');
    style.id = 'wxaCss'; style.textContent = CSS;
    document.head.appendChild(style);

    var head = document.querySelector('header');
    if (head && !document.getElementById('wxaBtn')) {
      var b = document.createElement('button');
      b.className = 'ib'; b.id = 'wxaBtn'; b.setAttribute('aria-label', 'التنبيهات');
      b.innerHTML = '🔔<span class="dot"></span>';
      var ref = document.getElementById('btnRefresh');
      head.insertBefore(b, ref || null);
      b.addEventListener('click', open);
    }

    var wrap = document.createElement('div');
    wrap.className = 'wxaWrap'; wrap.id = 'wxaWrap';
    wrap.innerHTML =
      '<div class="wxaHead"><button class="ib" id="wxaClose" aria-label="رجوع">›</button><div class="t">الإشعارات والتنبيهات</div>' +
      '<button class="ib" id="wxaRefresh" aria-label="تحديث">⟳</button></div>' +
      '<div class="wxaBody" id="wxaBody"></div>';
    document.body.appendChild(wrap);

    document.getElementById('wxaClose').addEventListener('click', close);
    document.getElementById('wxaRefresh').addEventListener('click', function () { runCheck({ toast: true }); });
    wrap.addEventListener('click', onPanelClick);
    renderPanel();
  }

  function open() {
    var w = document.getElementById('wxaWrap');
    if (!w) return;
    w.classList.add('on');
    document.body.style.overflow = 'hidden';
    runCheck();
  }
  function close() {
    var w = document.getElementById('wxaWrap');
    if (w) w.classList.remove('on');
    document.body.style.overflow = '';
    seen.ui = Date.now();
  }

  function onPanelClick(e) {
    var t = e.target.closest('[data-amag],[data-arad],[data-atype],[data-aenable],[data-atest]');
    if (!t) return;
    if (t.dataset.amag) { st.mag = Number(t.dataset.amag); saveSet(); renderPanel(); return; }
    if (t.dataset.arad) { st.radius = Number(t.dataset.arad); saveSet(); renderPanel(); runCheck(); return; }
    if (t.dataset.atype) { var k = t.dataset.atype; st[k] = !st[k]; saveSet(); renderPanel(); return; }
    if (t.id === 'wxaEnable' || t.dataset.aenable !== undefined) { enable(); return; }
    if (t.dataset.atest !== undefined) { test(); return; }
  }

  function enable() {
    if (typeof Notification === 'undefined') { toast('المتصفح ده مش بيدعم الإشعارات'); return; }
    if (Notification.permission === 'granted') {
      st.on = !st.on; saveSet(); renderPanel();
      toast(st.on ? 'الإشعارات اتفعّلت' : 'الإشعارات اتقفلت');
      if (st.on) { regSync(); runCheck(); }
      return;
    }
    if (Notification.permission === 'denied') { renderPanel(); return; }
    Notification.requestPermission().then(function (p) {
      st.on = (p === 'granted');
      saveSet(); renderPanel();
      if (st.on) { regSync(); notify('تم تفعيل إشعارات طقس الموقع', 'هنبهك أول ما يحصل زلزال قريب أو طقس شديد في موقعك.', 'wx-welcome'); runCheck(); }
      else toast('من غير إذن الإشعارات مفيش تنبيهات');
    });
  }

  function test() {
    if (perm() !== 'granted') { toast('فعّل الإشعارات الأول'); return; }
    notify('🔔 تجربة إشعار — طقس الموقع', 'كده شكل التنبيه اللي هييجي لما يحصل زلزال أو مطر غزير.', 'wx-test')
      .then(function (ok) { toast(ok ? 'اتبعت إشعار تجريبي' : 'مقدرتش أبعت إشعار'); });
  }

  function regSync() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(function (r) {
      if (r.periodicSync && r.periodicSync.register) {
        r.periodicSync.register('wx-alerts', { minInterval: 6 * 3600 * 1000 }).catch(function () { });
      }
    }).catch(function () { });
  }

  function renderBadge() {
    var b = document.getElementById('wxaBtn');
    if (!b) return;
    var q = data.quakes.filter(function (x) { return x.mag >= st.mag && (Date.now() - x.t) < 7 * 86400e3; }).length;
    var w = data.wa.filter(function (a) { return a.sev === 'bad'; }).length;
    var any = st.on ? (q > 0 || data.wa.length > 0) : (data.wa.length > 0);
    b.classList.toggle('has', !!any);
  }

  function sevCls(s) { return s === 'bad' ? 'bad' : (s === 'warn' ? 'warn' : ''); }

  function renderPanel() {
    var box = document.getElementById('wxaBody');
    if (!box) return;
    var s = data.site || siteOf();
    var p = perm();
    var state, cls;
    if (p === 'granted' && st.on) { state = '<span class="ok">شغالة ✓</span>'; cls = 'ok'; }
    else if (p === 'granted') { state = 'متاحة بس مقفولة'; cls = ''; }
    else if (p === 'denied') { state = '<span class="no">مقفولة من إعدادات الموبايل</span>'; cls = 'no'; }
    else { state = 'مش مفعّلة'; cls = ''; }

    var html = [];

    /* status */
    html.push('<section class="card"><div class="h3">🔔 الإشعارات <span class="sp">' + (data.at ? 'اتحدثت ' + ago(data.at) : 'لسه') + '</span></div>' +
      '<div class="wxaState"><div><b>حالة الإشعارات: ' + state + '</b>' +
      (p === 'granted' && st.on
        ? 'هنبهك للزلازل فوق M ' + st.mag + ' جوّه ' + st.radius + ' كم من «' + esc(s.name) + '»، وللطقس الشديد في نفس الموقع.'
        : (p === 'denied'
          ? 'من إعدادات الموبايل: التطبيقات › طقس الموقع › الإشعارات › اسمح. أو من Chrome: الإعدادات › إعدادات المواقع › الإشعارات.'
          : 'فعّل الإشعارات عشان يوصلك تنبيه على الموبايل أول ما يحصل زلزال قريب أو مطر غزير.')) +
      '</div></div>' +
      '<div class="row" style="margin-top:11px">' +
      '<button class="btn" id="wxaEnable" data-aenable="1" style="flex:1">' + (p === 'granted' && st.on ? 'اقفل الإشعارات' : 'فعّل الإشعارات') + '</button>' +
      (p === 'granted' ? '<button class="btn sec" data-atest="1" style="flex:none">اختبار</button>' : '') +
      '</div></section>');

    /* weather */
    var wa = data.wa || [];
    html.push('<section class="card"><div class="h3">🌩 تنبيهات الطقس في «' + esc(s.name) + '» <span class="sp">٤٨ ساعة</span></div>' +
      (wa.length
        ? '<div class="alerts">' + wa.map(function (a) {
          return '<div class="alert ' + sevCls(a.sev) + '"><div class="ic">' + a.icon + '</div><div><b>' + esc(a.title) + '</b><br>' + esc(a.detail) + '</div></div>';
        }).join('') + '</div>'
        : '<div class="empty" style="padding:18px 6px">مفيش تحذيرات طقس شديدة في الـ٤٨ ساعة الجاية.<br>الدنيا هادية في «' + esc(s.name) + '».</div>') +
      '</section>');

    /* quakes */
    var qs = data.quakes || [];
    html.push('<section class="card"><div class="h3">🌍 زلازل قريبة <span class="sp">جوّه ' + st.radius + ' كم · من M ' + Math.max(0, st.mag - 1) + '</span></div>' +
      (qs.length
        ? qs.slice(0, 12).map(function (q) {
          var b = q.mag >= 6 ? 'b6' : q.mag >= 5 ? 'b5' : q.mag >= 4 ? 'b4' : 'b3';
          return '<a class="wxaQ" href="' + esc(q.url) + '" target="_blank" rel="noopener"><div class="mg ' + b + '">' + q.mag.toFixed(1) + '<small>ريختر</small></div>' +
            '<div class="tx"><b>' + esc(placeAr(q.place)) + '</b><small>على بعد ' + Math.round(q.dist) + ' كم · عمق ' + Math.round(q.depth) + ' كم · ' + ago(q.t) + '</small></div></a>';
        }).join('')
        : '<div class="empty" style="padding:18px 6px">' + (data.err ? 'مش قادر أجيب بيانات الزلازل دلوقتي.' : 'مفيش زلازل مسجّلة في المدى ده.') + '</div>') +
      '<div class="wxaSrc" style="margin-top:8px">المصدر: هيئة المساحة الجيولوجية الأمريكية (USGS)</div></section>');

    /* settings */
    html.push('<section class="card"><div class="h3">⚙︎ إعدادات التنبيه</div>' +
      '<label>أقل قوة زلزال يتنبّه عليها</label><div class="chips">' +
      [3, 3.5, 4, 4.5, 5].map(function (m) { return '<button class="chip' + (Number(st.mag) === m ? ' on' : '') + '" data-amag="' + m + '">M ' + m + '</button>'; }).join('') +
      '</div>' +
      '<label>نطاق المتابعة</label><div class="chips">' +
      [200, 300, 500, 800].map(function (r) { return '<button class="chip' + (Number(st.radius) === r ? ' on' : '') + '" data-arad="' + r + '">' + r + ' كم</button>'; }).join('') +
      '</div>' +
      '<label>أنواع التنبيهات</label><div class="chips">' +
      [['quakes', '🌍 زلازل'], ['rain', '🌧 مطر وعواصف'], ['wind', '💨 رياح'], ['dust', '🌪 غبار'], ['heat', '🔥 حرارة وبرد']].map(function (t) {
        return '<button class="chip' + (st[t[0]] ? ' on' : '') + '" data-atype="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div></section>');

    /* limits note */
    html.push('<div class="wxaNote"><b>إيه اللي بيشتغل امتى؟</b><br>' +
      '• الإشعارات بتوصل والتطبيق مفتوح أو في تاب خلفي، وكمان أندرويد بيسمح بفحص في الخلفية كل فترة لما التطبيق متثبت (مش مضمون ١٠٠٪ — بيعتمد على النظام).<br>' +
      '• مفيش سيرفر ورا التطبيق، فمفيش «push» فوري والتطبيق مقفول خالص. لو عايز تنبيه فوري ٢٤ ساعة لازم سيرفر بإشعارات Web Push.<br>' +
      '• الزلازل بتتأخر دقايق لحد ما USGS يسجّلها، والتنبيه بيتبعت مرة واحدة لكل زلزال.</div>');

    html.push('<div class="wxaSrc">الزلازل: USGS · الطقس: Open-Meteo<br>النسخة 1.1</div>');

    box.innerHTML = html.join('');
  }

  /* ---------- boot ---------- */
  function boot() {
    loadSet();
    buildUI();
    readCfg().then(function (c) {
      if (c && c.seen) {
        seen.ids = c.seen.ids || {};
        seen.days = c.seen.days || {};
        if (c.seen.ui) seen.ui = c.seen.ui;
      }
      writeCfg();
      runCheck();
    });
    setInterval(function () { if (!document.hidden) runCheck(); }, 15 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && (!data.at || Date.now() - data.at > 10 * 60 * 1000)) runCheck();
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-site]')) setTimeout(runCheck, 700);
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update().catch(function () { }); }).catch(function () { });
      if (st.on && perm() === 'granted') regSync();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* test surface */
  window.__wxAlerts = {
    settings: function () { return st; }, data: function () { return data; }, seen: function () { return seen; },
    check: runCheck, weatherAlerts: weatherAlerts, placeAr: placeAr, haversine: haversine, quakeURL: quakeURL,
    maybeNotify: maybeNotify, filterTypes: filterTypes,
    open: open, setSettings: function (o) { Object.assign(st, o); saveSet(); renderPanel(); }
  };
})();
