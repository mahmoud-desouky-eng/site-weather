const CACHE = 'wx-v3';
const CFG_CACHE = 'wx-alertcfg', CFG_URL = '/__wx_alerts_cfg';
const ASSETS = ['./', './index.html', './app.js', './alerts.js', './manifest.json', './icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CFG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});

/* ---------- إشعارات في الخلفية (بدون سيرفر) ---------- */
function readCfg() {
  return caches.open(CFG_CACHE)
    .then((c) => c.match(CFG_URL))
    .then((r) => (r ? r.json() : null))
    .catch(() => null);
}
function writeCfg(cfg) {
  return caches.open(CFG_CACHE)
    .then((c) => c.put(CFG_URL, new Response(JSON.stringify(cfg), { headers: { 'content-type': 'application/json' } })))
    .catch(() => {});
}
function haversine(la1, lo1, la2, lo2) {
  const R = 6371, d2r = Math.PI / 180;
  const dLa = (la2 - la1) * d2r, dLo = (lo2 - lo1) * d2r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * d2r) * Math.cos(la2 * d2r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
const DIRA = { N: 'شمال', NNE: 'شمال شمال شرق', NE: 'شمال شرق', ENE: 'شرق شمال شرق', E: 'شرق', ESE: 'شرق جنوب شرق', SE: 'جنوب شرق', SSE: 'جنوب جنوب شرق', S: 'جنوب', SSW: 'جنوب جنوب غرب', SW: 'جنوب غرب', WSW: 'غرب جنوب غرب', W: 'غرب', WNW: 'غرب شمال غرب', NW: 'شمال غرب', NNW: 'شمال شمال غرب' };
const CO = { 'Turkey': 'تركيا', 'Jordan': 'الأردن', 'Egypt': 'مصر', 'Greece': 'اليونان', 'Cyprus': 'قبرص', 'Israel': 'إسرائيل', 'Palestine': 'فلسطين', 'Saudi Arabia': 'السعودية', 'Lebanon': 'لبنان', 'Syria': 'سوريا', 'Iraq': 'العراق', 'Libya': 'ليبيا', 'Sudan': 'السودان', 'Italy': 'إيطاليا', 'Crete': 'كريت', 'Mediterranean Sea': 'البحر المتوسط', 'Red Sea': 'البحر الأحمر', 'Ethiopia': 'إثيوبيا', 'Eritrea': 'إريتريا', 'Yemen': 'اليمن', 'Kuwait': 'الكويت', 'Bulgaria': 'بلغاريا', 'Romania': 'رومانيا', 'Georgia': 'جورجيا', 'Armenia': 'أرمينيا', 'Azerbaijan': 'أذربيجان', 'Tunisia': 'تونس', 'Algeria': 'الجزائر', 'Morocco': 'المغرب', 'Chad': 'تشاد', 'Niger': 'النيجر', 'Malta': 'مالطا', 'Iran': 'إيران', 'Djibouti': 'جيبوتي', 'Somalia': 'الصومال' };
function placeAr(p) {
  if (!p) return 'مكان غير معروف';
  const rest = (t) => {
    const parts = String(t).split(',');
    const city = (parts[0] || '').trim();
    const country = parts.slice(1).join(',').trim();
    return country ? city + '، ' + (CO[country] || country) : city;
  };
  const m = String(p).match(/^(\d+)\s*km\s*([NSEW]{1,3})\s+of\s+(.+)$/);
  if (m) return 'على بعد ' + m[1] + ' كم ' + (DIRA[m[2]] || m[2]) + ' من ' + rest(m[3]);
  return rest(p);
}
function getJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  return fetch(url, { signal: ctl.signal, cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { clearTimeout(t); return j; })
    .catch(() => { clearTimeout(t); return null; });
}

async function bgCheck() {
  const cfg = await readCfg();
  if (!cfg || !cfg.set || !cfg.set.on) return;
  const s = cfg.site || { name: 'موقعك', lat: 30.8639, lon: 32.30251 };
  const st = cfg.set;
  const seen = cfg.seen || (cfg.seen = { ids: {}, days: {} });
  seen.ids = seen.ids || {}; seen.days = seen.days || {};
  const fresh = [];

  if (st.quakes) {
    const mag = Number(st.mag) || 4, rad = Number(st.radius) || 500;
    const j = await getJSON('https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=' + s.lat + '&longitude=' + s.lon +
      '&maxradiuskm=' + rad + '&minmagnitude=' + Math.max(0, mag - 1) + '&orderby=time&limit=40');
    const feats = (j && j.features) || [];
    const known = Object.keys(seen.ids).length;
    for (const f of feats) {
      const c = (f.geometry && f.geometry.coordinates) || [0, 0, 0];
      const qmag = f.properties.mag;
      if (qmag == null || qmag < mag) continue;
      if (seen.ids[f.id]) continue;
      seen.ids[f.id] = Date.now();
      if (!known) continue;
      fresh.push({
        title: 'زلزال M ' + qmag.toFixed(1) + ' قريب من ' + s.name,
        body: placeAr(f.properties.place) + ' · على بعد ' + Math.round(haversine(s.lat, s.lon, c[1], c[0])) + ' كم · عمق ' + Math.round(c[2] || 0) + ' كم',
        tag: 'wx-quake-' + f.id
      });
    }
  }

  const f = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=' + s.lat + '&longitude=' + s.lon +
    '&timezone=auto&forecast_days=2&wind_speed_unit=kmh' +
    '&hourly=weather_code&daily=precipitation_probability_max,precipitation_sum,wind_gusts_10m_max,temperature_2m_max,temperature_2m_min');
  if (f && f.daily && f.daily.time) {
    const D = f.daily, key = D.time[0];
    const rp = Number((D.precipitation_probability_max || [0])[0]) || 0;
    const rs = Number((D.precipitation_sum || [0])[0]) || 0;
    const g = Number((D.wind_gusts_10m_max || [0])[0]) || 0;
    const tx = Number((D.temperature_2m_max || [0])[0]) || 0;
    const tn = Number((D.temperature_2m_min || [0])[0]) || 0;
    const add = (k, title, body) => {
      if (seen.days[k]) return;
      seen.days[k] = Date.now();
      fresh.push({ title, body, tag: 'wx-' + k });
    };
    if (st.rain) {
      if (rp >= 70 || rs >= 15) add('rain:' + key, '🌧 مطر غزير النهارده في ' + s.name, 'احتمال ' + Math.round(rp) + '% · متوقع ' + rs.toFixed(1) + ' مم — غطِّ المعدات والأسمنت.');
      else if (rp >= 45 || rs >= 3) add('rain:' + key, '🌦 مطر النهارده في ' + s.name, 'احتمال ' + Math.round(rp) + '% · متوقع ' + rs.toFixed(1) + ' مم — خلي الغطا جاهز.');
    }
    if (st.wind && g >= 40) add('wind:' + key, '💨 رياح نشطة النهارده في ' + s.name, 'هبات لحد ' + Math.round(g) + ' كم/س.');
    if (st.heat) {
      if (tx >= 38) add('heat:' + key, '🔥 حرارة عالية النهارده في ' + s.name, 'لحد ' + Math.round(tx) + '° — جدول الشغل بدري.');
      if (tn <= 4) add('cold:' + key, '🥶 برد قوي النهارده في ' + s.name, 'الصغرى ' + Math.round(tn) + '°.');
    }
  }

  const keys = Object.keys(seen.days);
  if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((k) => { delete seen.days[k]; });
  await writeCfg(cfg);
  for (const item of fresh.slice(0, 3)) {
    await self.registration.showNotification(item.title, {
      body: item.body, tag: item.tag, icon: 'icon.svg', badge: 'icon.svg', dir: 'rtl', lang: 'ar', data: { url: './' }
    });
  }
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'wx-alerts') e.waitUntil(bgCheck());
});
self.addEventListener('sync', (e) => {
  if (e.tag === 'wx-alerts') e.waitUntil(bgCheck());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow(url);
    })
  );
});
/* لما يبقى فيه سيرفر Web Push بمفاتيح VAPID، الإشعار هيوصل من هنا */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'طقس الموقع', {
    body: d.body || '', dir: 'rtl', lang: 'ar', icon: 'icon.svg', badge: 'icon.svg', data: { url: d.url || './' }
  }));
});
