/* Hemkontroll – kontrollpanel för Home Assistant. Ren JS, ingen byggprocess. */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASE = location.pathname.replace(/[^/]*$/, '');
const ACCENTS = { amber: '245,179,66', blue: '79,140,255', green: '62,207,142', pink: '255,107,154', violet: '155,123,255', teal: '46,196,198' };
const ACCENT_NAMES = { amber: 'Bärnsten', blue: 'Blå', green: 'Grön', pink: 'Rosa', violet: 'Lila', teal: 'Turkos' };
const OUTDOOR_RE = /ute|utom|trädgård|tradgard|garden|outdoor|altan|terrass|balkong|uteplats|tomt/i;

const S = {
  model: null, states: {}, prefs: { favorites: [], hidden: [], names: {}, area_order: [] },
  connected: false, wsOk: false, edit: false, query: '', sheet: null, dragging: false,
  areaMap: {}, hidden: new Set(), version: '',
};

// ---------------------------------------------------------------- nätverk
async function api(path, body) {
  const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(BASE + path, opts);
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { error: t }; }
  if (!r.ok) throw new Error(j.error || (j.errors && Object.values(j.errors).join(', ')) || t || `HTTP ${r.status}`);
  return j;
}

async function call(domain, service, data) {
  try { await api('api/call', { domain, service, data }); }
  catch (e) { toast(e.message, true); }
}

async function savePrefs(changes) {
  Object.assign(S.prefs, changes);
  S.hidden = new Set(S.prefs.hidden);
  computeWidgetRefs();
  applyTheme();
  render();
  try { const r = await api('api/prefs', changes); S.prefs = r.prefs; S.hidden = new Set(S.prefs.hidden); computeWidgetRefs(); }
  catch (e) { toast('Kunde inte spara: ' + e.message, true); }
}

let retry = 1000;
function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}${BASE}api/ws`);
  ws.onopen = () => { S.wsOk = true; retry = 1000; banner(); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'snapshot') applySnapshot(m);
    else if (m.type === 'state') applyState(m.id, m.state);
  };
  ws.onclose = () => {
    S.wsOk = false; banner();
    setTimeout(connect, retry); retry = Math.min(retry * 2, 15000);
  };
}

function applySnapshot(m) {
  S.model = { floors: m.floors, areas: m.areas, entities: m.entities, categories: m.categories, weather: m.weather };
  S.states = m.states; S.prefs = m.prefs; S.connected = m.connected; S.version = m.version;
  S.hidden = new Set(S.prefs.hidden || []);
  computeWidgetRefs();
  if (!S.started) {
    S.started = true;
    const sp = S.prefs.start_page;
    if (sp && (S.prefs.pages || []).some((p) => p.id === sp) && !location.hash.replace(/^#\/?/, '')) history.replaceState(null, '', `#/sida/${sp}`);
  }
  S.areaMap = Object.fromEntries(m.areas.map((a) => [a.id, a]));
  document.documentElement.style.setProperty('--accent', ACCENTS[S.prefs.accent] || ACCENTS.amber);
  S.extra = new Set(m.extra || []);
  applyTheme();
  banner();
  render();
  if (S.sheet) { if (S.model.entities[S.sheet]) updateSheet(); else closeSheet(); }
}

function applyState(id, state) {
  if (!S.model || !(id in S.model.entities || S.model.weather.includes(id) || S.wrefs?.has(id) || S.extra?.has(id))) return;
  if (state) S.states[id] = state; else delete S.states[id];
  $$(`[data-eid="${CSS.escape(id)}"]`).forEach((el) => {
    if (el.classList.contains('tile') && !el.classList.contains('dragging')) el.outerHTML = tileHTML(id, tileOpts(el));
  });
  scheduleLive();
  widgetsOnState(id);
  if (S.sheet === id && !S.dragging) updateSheet();
}

const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const mode = S.prefs.theme || 'dark';
  const theme = mode === 'auto' ? (lightQuery.matches ? 'light' : 'dark') : mode;
  if (document.documentElement.dataset.theme === theme) return;
  document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#eef1f6' : '#0b0f17');
}
lightQuery.addEventListener?.('change', applyTheme);

function banner() {
  const el = $('#banner');
  const msg = !S.wsOk ? 'Ingen kontakt med kontrollpanelen – försöker igen …'
    : !S.connected ? 'Ingen kontakt med Home Assistant – försöker igen …' : '';
  el.textContent = msg; el.hidden = !msg;
}

let toastTimer;
function toast(msg, bad = false) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast'; }, bad ? 5000 : 2500);
}

// ---------------------------------------------------------------- hjälpare
const ent = (id) => S.model.entities[id];
const st = (id) => S.states[id] || { s: 'unavailable', a: {} };
const attr = (id) => st(id).a || {};
const domainOf = (id) => id.split('.')[0];
const UNAV = new Set(['unavailable', 'unknown']);
const STATELESS = new Set(['scene', 'button', 'input_button']);
const isUnav = (id) => st(id).s === 'unavailable' || (st(id).s === 'unknown' && !STATELESS.has(domainOf(id)));
const visible = (id) => S.edit || !S.hidden.has(id);

function fmtNum(v, maxFrac) {
  const n = Number(v);
  if (v === '' || v === null || !Number.isFinite(n)) return String(v ?? '');
  const a = Math.abs(n);
  const d = maxFrac ?? (a >= 100 ? 0 : a >= 10 ? 1 : 2);
  return n.toLocaleString('sv-SE', { maximumFractionDigits: d });
}
const withUnit = (v, u) => (u ? `${v} ${u}` : `${v}`);

function fmtTime(d) { return d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
function fmtRel(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const diff = (Date.now() - d) / 1000;
  if (diff < 0) return `${d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })} ${fmtTime(d)}`;
  if (diff < 60) return 'nyss';
  if (diff < 3600) return `för ${Math.floor(diff / 60)} min sedan`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (d >= today) return `i dag ${fmtTime(d)}`;
  if (d >= today - 864e5) return `i går ${fmtTime(d)}`;
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
}

function displayName(id, strip) {
  const e = ent(id);
  let n = S.prefs.names?.[id] || e.name;
  if (strip && !S.prefs.names?.[id]) {
    const re = new RegExp('^' + strip.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s:–-]+', 'i');
    const short = n.replace(re, '');
    if (short && short !== n) n = short.charAt(0).toUpperCase() + short.slice(1);
  }
  return n;
}
const areaName = (aid) => S.areaMap[aid]?.name || '';

function isOn(id) {
  const s = st(id).s, d = domainOf(id);
  switch (d) {
    case 'light': case 'switch': case 'input_boolean': case 'fan': case 'humidifier': case 'script': return s === 'on';
    case 'cover': return ['open', 'opening', 'closing'].includes(s);
    case 'media_player': return s === 'playing';
    case 'climate': return s !== 'off' && !UNAV.has(s);
    case 'lock': return ['unlocked', 'open', 'opening', 'unlocking', 'jammed'].includes(s);
    case 'binary_sensor': return s === 'on';
    case 'vacuum': return ['cleaning', 'returning'].includes(s);
    case 'lawn_mower': return s === 'mowing';
    case 'alarm_control_panel': return s !== 'disarmed' && !UNAV.has(s);
    case 'water_heater': return s !== 'off' && !UNAV.has(s);
    default: return false;
  }
}

function tintFor(id) {
  const d = domainOf(id), a = attr(id), s = st(id).s;
  if (d === 'light') {
    if (a.rgb_color && a.color_mode !== 'color_temp') return a.rgb_color.join(',');
    if (a.color_temp_kelvin) return kelvinRGB(a.color_temp_kelvin).join(',');
    return '255,190,95';
  }
  if (d === 'climate') return s === 'cool' || a.hvac_action === 'cooling' ? '90,170,255' : s === 'off' ? 'var(--accent)' : '255,140,60';
  if (d === 'lock') return '255,95,95';
  if (d === 'binary_sensor') return ['smoke', 'gas', 'moisture', 'problem', 'safety', 'carbon_monoxide'].includes(a.device_class) ? '255,95,95' : '255,170,60';
  if (d === 'media_player') return '170,130,255';
  if (d === 'cover') return '110,190,255';
  if (d === 'fan') return '90,200,230';
  if (d === 'vacuum' || d === 'lawn_mower') return '62,207,142';
  if (d === 'alarm_control_panel') return s === 'triggered' ? '255,95,95' : '62,207,142';
  return 'var(--accent)';
}

function kelvinRGB(k) {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))));
}

function iconFor(id) {
  const d = domainOf(id), a = attr(id), s = st(id).s, dc = ent(id)?.device_class || a.device_class;
  switch (d) {
    case 'light': return 'bulb';
    case 'switch': return dc === 'outlet' ? 'plug' : 'power';
    case 'input_boolean': return 'toggle';
    case 'fan': return 'fan';
    case 'climate': case 'water_heater': return 'thermo';
    case 'humidifier': return 'droplet';
    case 'cover':
      if (dc === 'garage' || dc === 'gate') return 'garage';
      if (dc === 'door') return s === 'closed' ? 'door' : 'dooropen';
      return s === 'closed' ? 'blinds' : 'blindsopen';
    case 'media_player': return dc === 'tv' ? 'tv' : 'speaker';
    case 'lock': return s === 'locked' ? 'lock' : 'unlock';
    case 'alarm_control_panel': return 'shield';
    case 'camera': return 'camera';
    case 'vacuum': case 'lawn_mower': return 'robot';
    case 'scene': return 'sparkle';
    case 'script': return 'script';
    case 'button': case 'input_button': return 'button';
    case 'number': case 'input_number': case 'select': case 'input_select': return 'sliders';
    case 'sensor':
      if (dc === 'temperature') return 'thermo';
      if (dc === 'humidity' || dc === 'moisture') return 'droplet';
      if (['power', 'energy', 'current', 'voltage', 'apparent_power', 'reactive_power'].includes(dc) || a.unit_of_measurement === 'kr/kWh') return 'bolt';
      if (dc === 'battery') return 'battery';
      if (['carbon_dioxide', 'pm25', 'pm10', 'volatile_organic_compounds', 'aqi', 'carbon_monoxide'].includes(dc)) return 'air';
      if (dc === 'illuminance') return 'sun';
      return 'gauge';
    case 'binary_sensor':
      if (['door', 'garage_door', 'opening'].includes(dc)) return s === 'on' ? 'dooropen' : 'door';
      if (dc === 'window') return s === 'on' ? 'windowopen' : 'window';
      if (['motion', 'occupancy', 'presence'].includes(dc)) return 'motion';
      if (dc === 'moisture') return 'droplet';
      if (['smoke', 'gas', 'safety', 'problem', 'carbon_monoxide', 'tamper'].includes(dc)) return 'shield';
      if (dc === 'battery') return 'battery';
      if (dc === 'lock') return s === 'on' ? 'unlock' : 'lock';
      return 'button';
    default: return 'button';
  }
}

const ROOM_RULES = [
  [/kök|kok\b|kitchen|stove|food|chef/, 'kitchen'], [/vardag|living|sofa|soffa|tv-rum|allrum|lounge/, 'sofa'],
  [/sov|bed|master|gäst/, 'bed'], [/bad|bath|shower|dusch|toalett|wc|toilet/, 'bath'],
  [/kontor|office|desk|arbets|studio/, 'desk'], [/garage|carport|car\b/, 'garage'],
  [/trädgård|tradgard|garden|ute|outdoor|flower|tree|altan|terrass|uteplats|balkong|tomt/, 'tree'],
  [/barn|kid|teddy|lekrum|child|baby/, 'teddy'], [/tvätt|tvatt|laundry|washing/, 'laundry'],
  [/hall|entré|entre|door|farstu|vindfång/, 'door'], [/trapp|stair/, 'stairs'], [/matsal|dining|silverware/, 'dining'],
];
function roomIcon(a) {
  const key = `${a.icon || ''} ${a.name}`.toLowerCase();
  for (const [re, ic] of ROOM_RULES) if (re.test(key)) return ic;
  return 'home';
}

// ---------------------------------------------------------------- tillståndstexter
const T = {
  onoff: { on: 'På', off: 'Av' },
  cover: { open: 'Öppen', closed: 'Stängd', opening: 'Öppnas', closing: 'Stängs', stopped: 'Stoppad' },
  hvac: { off: 'Av', heat: 'Värme', cool: 'Kyla', heat_cool: 'Värme/kyla', auto: 'Auto', dry: 'Avfuktning', fan_only: 'Fläkt' },
  action: { heating: 'Värmer', cooling: 'Kyler', idle: 'Vilar', off: 'Av', drying: 'Avfuktar', fan: 'Fläktar', preheating: 'Förvärmer', defrosting: 'Avfrostar' },
  preset: { none: 'Ingen', eco: 'Eko', away: 'Borta', boost: 'Boost', comfort: 'Komfort', home: 'Hemma', sleep: 'Natt', activity: 'Aktivitet' },
  lock: { locked: 'Låst', unlocked: 'Olåst', locking: 'Låser …', unlocking: 'Låser upp …', jammed: 'Fastnat!', open: 'Öppen', opening: 'Öppnas' },
  media: { playing: 'Spelar', paused: 'Pausad', idle: 'Inaktiv', off: 'Av', on: 'På', standby: 'Viloläge', buffering: 'Buffrar' },
  vacuum: { cleaning: 'Städar', docked: 'Dockad', returning: 'På väg hem', idle: 'Inaktiv', paused: 'Pausad', error: 'Fel' },
  mower: { mowing: 'Klipper', docked: 'Dockad', paused: 'Pausad', returning: 'På väg hem', error: 'Fel' },
  alarm: { disarmed: 'Avlarmat', armed_home: 'Larmat hemma', armed_away: 'Larmat borta', armed_night: 'Nattlarm', armed_vacation: 'Semesterlarm', armed_custom_bypass: 'Larmat', pending: 'Väntar …', arming: 'Larmar …', disarming: 'Avlarmar …', triggered: 'LARM!' },
  weather: { sunny: 'Soligt', 'clear-night': 'Klart', cloudy: 'Mulet', partlycloudy: 'Halvklart', rainy: 'Regn', pouring: 'Skyfall', snowy: 'Snö', 'snowy-rainy': 'Snöblandat regn', fog: 'Dimma', hail: 'Hagel', lightning: 'Åska', 'lightning-rainy': 'Åskregn', windy: 'Blåsigt', 'windy-variant': 'Blåsigt', exceptional: 'Extremt väder' },
};
const BIN = {
  door: ['Öppen', 'Stängd'], garage_door: ['Öppen', 'Stängd'], opening: ['Öppen', 'Stängd'], window: ['Öppet', 'Stängt'],
  motion: ['Rörelse', 'Ingen rörelse'], occupancy: ['Upptaget', 'Ledigt'], presence: ['Hemma', 'Borta'],
  moisture: ['Vått!', 'Torrt'], smoke: ['Rök!', 'OK'], gas: ['Gas!', 'OK'], carbon_monoxide: ['Kolmonoxid!', 'OK'],
  problem: ['Problem', 'OK'], safety: ['Osäkert', 'Säkert'], battery: ['Låg', 'Normal'], lock: ['Olåst', 'Låst'],
  connectivity: ['Ansluten', 'Frånkopplad'], plug: ['Inkopplad', 'Urkopplad'], power: ['Ström', 'Ingen ström'],
  running: ['Igång', 'Stoppad'], vibration: ['Vibration', 'Stilla'], sound: ['Ljud', 'Tyst'], light: ['Ljus', 'Mörkt'],
  heat: ['Varmt', 'Normal'], cold: ['Kallt', 'Normal'], tamper: ['Manipulerad!', 'OK'], update: ['Uppdatering finns', 'Aktuell'],
};

function stateText(id) {
  const d = domainOf(id), s = st(id).s, a = attr(id);
  if (s === 'unavailable') return 'Ej tillgänglig';
  if (s === 'unknown' && !STATELESS.has(d)) return 'Okänt';
  switch (d) {
    case 'light':
      if (s !== 'on') return 'Av';
      return a.brightness != null ? `${Math.round(a.brightness / 2.55)} %` : 'På';
    case 'switch': case 'input_boolean': case 'humidifier': return T.onoff[s] || s;
    case 'fan': return s === 'on' ? (a.percentage ? `${a.percentage} %` : 'På') : 'Av';
    case 'cover': {
      const base = T.cover[s] || s;
      return a.current_position != null && s === 'open' && a.current_position < 100 ? `${a.current_position} % öppen` : base;
    }
    case 'climate': {
      if (s === 'off') return a.current_temperature != null ? `Av · ${fmtNum(a.current_temperature, 1)}°` : 'Av';
      const target = a.temperature != null ? `${fmtNum(a.temperature, 1)}°` : a.target_temp_low != null ? `${fmtNum(a.target_temp_low, 1)}–${fmtNum(a.target_temp_high, 1)}°` : '';
      const act = T.action[a.hvac_action] || T.hvac[s] || s;
      return [act, target && `→ ${target}`].filter(Boolean).join(' ');
    }
    case 'water_heater': return a.temperature != null ? `${s === 'off' ? 'Av' : 'På'} · ${fmtNum(a.temperature, 1)}°` : s;
    case 'media_player':
      if (s === 'playing' || s === 'paused') return [a.media_title, a.media_artist].filter(Boolean).join(' – ') || T.media[s];
      return T.media[s] || s;
    case 'lock': return T.lock[s] || s;
    case 'alarm_control_panel': return T.alarm[s] || s;
    case 'vacuum': return T.vacuum[s] || s;
    case 'lawn_mower': return T.mower[s] || s;
    case 'scene': return s && s !== 'unknown' ? `Aktiverad ${fmtRel(s)}` : 'Tryck för att aktivera';
    case 'script': return s === 'on' ? 'Körs …' : 'Tryck för att köra';
    case 'button': case 'input_button': return 'Tryck';
    case 'camera': return s === 'recording' ? 'Spelar in' : s === 'streaming' ? 'Direkt' : 'Kamera';
    case 'number': case 'input_number': return withUnit(fmtNum(s), a.unit_of_measurement);
    case 'select': case 'input_select': return s;
    case 'binary_sensor': {
      const pair = BIN[ent(id)?.device_class || a.device_class];
      return pair ? pair[s === 'on' ? 0 : 1] : T.onoff[s] || s;
    }
    case 'sensor': {
      const dc = ent(id)?.device_class || a.device_class;
      if (dc === 'timestamp') return fmtRel(s);
      return withUnit(fmtNum(s), a.unit_of_measurement);
    }
    default: return s;
  }
}

// ---------------------------------------------------------------- rutor (tiles)
const PRIMARY = new Set(['light', 'switch', 'input_boolean', 'fan', 'humidifier', 'scene', 'script', 'button', 'input_button']);

function lightDimmable(id) { return (attr(id).supported_color_modes || []).some((m) => m !== 'onoff'); }
function barValue(id) {
  const d = domainOf(id), a = attr(id);
  if (d === 'light' && lightDimmable(id)) return st(id).s === 'on' ? Math.round((a.brightness || 0) / 2.55) : 0;
  if (d === 'cover' && a.current_position != null) return a.current_position;
  if (d === 'fan' && (a.supported_features & 1)) return st(id).s === 'on' ? a.percentage || 0 : 0;
  return null;
}

function tileOpts(el) { return { strip: el.dataset.strip || '', fav: el.dataset.fav === '1', wide: el.classList.contains('wide'), size: el.dataset.size || '', sec: el.dataset.sec || '' }; }

function tileHTML(id, opts = {}) {
  const e = ent(id);
  if (!e) return '';
  const d = e.domain, on = isOn(id), unav = isUnav(id);
  const name = displayName(id, opts.strip);
  const bar = barValue(id);
  const cls = ['tile', `d-${d}`, on && 'on', unav && 'unav', !opts.sec && S.hidden.has(id) && 'is-hidden', opts.wide && 'wide', opts.size && `size-${opts.size}`,
    (d === 'sensor') && 'sensor', d === 'camera' && 'camera wide'].filter(Boolean).join(' ');
  const data = `data-eid="${esc(id)}" data-strip="${esc(opts.strip || '')}" data-fav="${opts.fav ? 1 : 0}"${opts.sec ? ` data-sec="${esc(opts.sec)}" data-size="${esc(opts.size || 'normal')}"` : ''}`;
  let inner;
  if (d === 'camera') {
    inner = `<img class="cam" loading="lazy" alt="" src="${BASE}api/camera/${encodeURIComponent(id)}?t=${Math.floor(Date.now() / 10000)}">
      <div class="cam-label">${icon('camera')}<span>${esc(name)}</span></div>`;
  } else if (d === 'sensor') {
    inner = `<div class="tile-top"><div class="tile-icon">${icon(iconFor(id))}</div><div class="tile-name">${esc(name)}</div></div>
      <div class="tile-value">${esc(stateText(id))}</div>`;
  } else {
    inner = `<div class="tile-icon">${icon(iconFor(id))}</div>
      <div class="tile-text"><div class="tile-name">${esc(name)}</div><div class="tile-state">${esc(stateText(id))}</div></div>
      ${bar != null ? `<div class="tile-bar"><i style="width:${bar}%"></i></div>` : ''}
      ${PRIMARY.has(d) && !S.edit ? `<button class="tile-more" data-more title="Fler inställningar" aria-label="Fler inställningar">${icon('dots')}</button>` : ''}`;
  }
  const fav = S.prefs.favorites.includes(id);
  const edit = S.edit && opts.sec ? pageTileEdit(id, opts) : S.edit ? `<div class="tile-edit">
      ${opts.fav ? `<button data-move="-1" title="Flytta bakåt">${icon('left')}</button><button data-move="1" title="Flytta framåt">${icon('right')}</button>` : ''}
      <button data-fav-toggle class="${fav ? 'act' : ''}" title="${fav ? 'Ta bort från favoriter' : 'Lägg till i favoriter'}">${icon('star')}</button>
      <button data-hide-toggle class="${S.hidden.has(id) ? 'act' : ''}" title="${S.hidden.has(id) ? 'Visa igen' : 'Dölj'}">${icon(S.hidden.has(id) ? 'eyeoff' : 'eye')}</button>
    </div>` : '';
  return `<div class="${cls}" ${data} style="--tint:${tintFor(id)}" tabindex="0" role="button" aria-label="${esc(name)}: ${esc(stateText(id))}">${inner}${edit}</div>`;
}

function tilesGrid(ids, opts = {}) {
  const list = ids.filter(visible);
  if (!list.length) return '';
  return `<div class="grid">${list.map((id) => tileHTML(id, opts)).join('')}</div>`;
}

function primaryAction(id, el) {
  const d = domainOf(id);
  if (isUnav(id)) { openSheet(id); return; }
  el?.classList.add('busy');
  if (['light', 'switch', 'input_boolean', 'fan', 'humidifier'].includes(d)) call(d, 'toggle', { entity_id: id });
  else if (d === 'scene' || d === 'script') { call(d, 'turn_on', { entity_id: id }); toast(`${displayName(id)} aktiverad`); }
  else if (d === 'button' || d === 'input_button') { call(d, 'press', { entity_id: id }); toast(`${displayName(id)} tryckt`); }
  setTimeout(() => el?.classList.remove('busy'), 1500);
}

// ---------------------------------------------------------------- vyer
function route() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [view, id] = h.split('/');
  if (view === 'rum' && id) return { view: 'area', id };
  if (view === 'kategori' && id) return { view: 'cat', id };
  if (view === 'favoriter') return { view: 'fav' };
  if (view === 'sida' && id) return { view: 'page', id };
  if (view === 'installningar') return { view: 'settings' };
  return { view: 'home' };
}

const LIVE = {};
let liveQueued = false;
function scheduleLive() {
  if (liveQueued) return;
  liveQueued = true;
  requestAnimationFrame(() => {
    liveQueued = false;
    $$('[data-live]').forEach((el) => { const fn = LIVE[el.dataset.live]; if (fn) el.innerHTML = fn(el.dataset.arg); });
    markNav();
  });
}
const live = (name, arg = '', tag = 'div', cls = '') => `<${tag} class="${cls}" data-live="${name}" data-arg="${esc(arg)}">${LIVE[name](arg)}</${tag}>`;

function render() {
  if (!S.model) return;
  $('#nav').innerHTML = LIVE.nav();
  const r = S.query ? { view: 'search' } : route();
  const views = { page: viewPage, home: viewHome, fav: viewFav, area: viewArea, cat: viewCat, settings: viewSettings, search: viewSearch };
  const { title, html } = (views[r.view] || viewHome)(r.id);
  $('#title').textContent = title;
  document.title = `${title} · ${S.prefs.title || 'Hemkontroll'}`;
  $('#view').innerHTML = html;
  $('#alerts').innerHTML = LIVE.alerts();
  document.body.classList.toggle('editing', S.edit);
  $('#editBtn').classList.toggle('act', S.edit);
  $('#editBtn').title = S.edit ? 'Klar' : 'Redigera';
  $('#editBtn').innerHTML = icon(S.edit ? 'check' : 'pencil');
  markNav();
}

function markNav() {
  const cur = S.query ? '' : route().view === 'home' ? '#/' : location.hash;
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === cur));
}

function entitiesWhere(fn) {
  return Object.keys(S.model.entities).filter((id) => fn(ent(id), id)).sort((a, b) => displayName(a).localeCompare(displayName(b), 'sv'));
}
const lightsOn = (ids) => ids.filter((id) => domainOf(id) === 'light' && st(id).s === 'on' && !S.hidden.has(id));
function areaEntities(aid) { return entitiesWhere((e) => e.area === aid); }
function floorOf(aid) { return S.model.floors.find((f) => f.id === S.areaMap[aid]?.floor); }
function isOutdoor(aid) {
  const a = S.areaMap[aid];
  return !!a && (OUTDOOR_RE.test(a.name) || OUTDOOR_RE.test(floorOf(aid)?.name || ''));
}

LIVE.nav = () => {
  const m = S.model;
  const link = (href, ic, label, extra = '') => `<a href="${href}">${icon(ic)}<span>${esc(label)}</span>${extra}</a>`;
  const count = (n, cls = '') => (n ? `<b class="badge ${cls}">${n}</b>` : '');
  let html = `${link('#/', 'home', 'Översikt')}${link('#/favoriter', 'star', 'Favoriter', count(S.prefs.favorites.filter((f) => m.entities[f]).length, 'dim'))}`;
  html += '<h4>Mina sidor</h4>';
  for (const p of S.prefs.pages || []) html += link(`#/sida/${p.id}`, p.icon, p.title);
  html += `<button class="nav-add" data-new-page>${icon('plus')}<span>Ny sida</span></button>`;
  if (m.areas.length && S.prefs.show_rooms !== false) {
    html += '<h4>Rum</h4>';
    const groups = floorGroups();
    for (const g of groups) {
      if (g.floor && groups.length > 1) html += `<h5>${esc(g.floor.name)}</h5>`;
      for (const a of g.areas) html += link(`#/rum/${encodeURIComponent(a.id)}`, roomIcon(a), a.name, count(lightsOn(areaEntities(a.id)).length));
    }
  }
  if (S.prefs.show_categories !== false) html += '<h4>Kategorier</h4>';
  for (const c of S.prefs.show_categories !== false ? m.categories : []) {
    const ids = entitiesWhere((e, id) => e.category === c.id && !S.hidden.has(id));
    const active = ['sensor', 'scene', 'control'].includes(c.id) ? 0 : ids.filter(isOn).length;
    html += link(`#/kategori/${c.id}`, c.icon, c.name, count(active));
  }
  return html;
};

function floorGroups() {
  const m = S.model;
  const groups = m.floors.map((f) => ({ floor: f, areas: m.areas.filter((a) => a.floor === f.id) })).filter((g) => g.areas.length);
  const rest = m.areas.filter((a) => !m.floors.some((f) => f.id === a.floor));
  if (rest.length) groups.push({ floor: groups.length ? { id: '', name: 'Övrigt' } : null, areas: rest });
  return groups;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'God natt' : h < 10 ? 'God morgon' : h < 13 ? 'God förmiddag' : h < 18 ? 'God eftermiddag' : 'God kväll';
}

const WEATHER_ICON = { sunny: 'sun', 'clear-night': 'moon', cloudy: 'cloud', partlycloudy: 'partcloud', rainy: 'rain', pouring: 'rain', snowy: 'snow', 'snowy-rainy': 'snow', fog: 'fog', hail: 'snow', lightning: 'storm', 'lightning-rainy': 'storm', windy: 'wind', 'windy-variant': 'wind', exceptional: 'shield' };

LIVE.hero = () => {
  const now = new Date();
  const date = now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  let weather = '';
  const wid = modOn('weather') && S.model.weather[0];
  if (wid && S.states[wid]) {
    const w = S.states[wid], a = w.a;
    weather = `<div class="weather">
      <div class="w-icon">${icon(WEATHER_ICON[w.s] || 'cloud')}</div>
      <div><div class="w-temp">${fmtNum(a.temperature, 1)}${esc(a.temperature_unit || '°')}</div>
      <div class="w-cond">${esc(T.weather[w.s] || w.s)}</div>
      <div class="w-more">${a.humidity != null ? `${fmtNum(a.humidity, 0)} % fukt` : ''}${a.wind_speed != null ? ` · ${fmtNum(a.wind_speed, 1)} ${esc(a.wind_speed_unit || 'm/s')}` : ''}</div></div>
    </div>`;
  }
  return `<div class="hero-text"><p class="hero-date">${esc(date.charAt(0).toUpperCase() + date.slice(1))}</p>
    <h1>${greeting()}</h1><p class="hero-clock">${fmtTime(now)}</p></div>${weather}`;
};

LIVE.chips = () => {
  const all = Object.keys(S.model.entities).filter((id) => !S.hidden.has(id));
  const chips = [];
  const lights = lightsOn(all);
  chips.push(`<a class="chip ${lights.length ? 'warm' : ''}" href="#/kategori/light">${icon('bulb')}<span>${lights.length ? `${lights.length} ${lights.length === 1 ? 'lampa tänd' : 'lampor tända'}` : 'Alla lampor släckta'}</span></a>`);
  const temps = all.filter((id) => domainOf(id) === 'sensor' && ent(id).device_class === 'temperature' && ent(id).area && Number.isFinite(parseFloat(st(id).s)));
  // bara rimliga rumstemperaturer: panna, tank och frys ska inte påverka snittet inne
  const inside = temps.filter((id) => !isOutdoor(ent(id).area)).map((id) => parseFloat(st(id).s)).filter((v) => v >= 5 && v <= 35);
  const outside = temps.filter((id) => isOutdoor(ent(id).area)).map((id) => parseFloat(st(id).s));
  if (inside.length) chips.push(`<span class="chip">${icon('thermo')}<span>Inne ${fmtNum(inside.reduce((x, y) => x + y) / inside.length, 1)}°</span></span>`);
  if (outside.length && !S.model.weather.length) chips.push(`<span class="chip">${icon('tree')}<span>Ute ${fmtNum(outside[0], 1)}°</span></span>`);
  const open = all.filter((id) => domainOf(id) === 'binary_sensor' && ['door', 'window', 'garage_door', 'opening'].includes(ent(id).device_class) && st(id).s === 'on');
  if (open.length) chips.push(`<button class="chip alert" data-open-sheet="${esc(open[0])}">${icon('windowopen')}<span>${open.length === 1 ? `${esc(displayName(open[0]))} öppen` : `${open.length} öppna dörrar/fönster`}</span></button>`);
  const unlocked = all.filter((id) => domainOf(id) === 'lock' && st(id).s !== 'locked' && !isUnav(id));
  if (unlocked.length) chips.push(`<button class="chip alert" data-open-sheet="${esc(unlocked[0])}">${icon('unlock')}<span>${esc(displayName(unlocked[0]))} olåst</span></button>`);
  const covers = all.filter((id) => domainOf(id) === 'cover' && ['garage', 'gate'].includes(ent(id).device_class) && st(id).s !== 'closed' && !isUnav(id));
  if (covers.length) chips.push(`<button class="chip alert" data-open-sheet="${esc(covers[0])}">${icon('garage')}<span>${esc(displayName(covers[0]))} öppen</span></button>`);
  const playing = all.filter((id) => domainOf(id) === 'media_player' && st(id).s === 'playing');
  if (playing.length) chips.push(`<button class="chip playing" data-open-sheet="${esc(playing[0])}">${icon('play')}<span>${esc(attr(playing[0]).media_title || displayName(playing[0]))}</span></button>`);
  const power = all.find((id) => domainOf(id) === 'sensor' && ent(id).device_class === 'power' && !ent(id).area);
  if (power) chips.push(`<button class="chip" data-open-sheet="${esc(power)}">${icon('bolt')}<span>${esc(stateText(power))}</span></button>`);
  if (lights.length) chips.push(`<button class="chip action" data-all-off>${icon('power')}<span>Släck allt</span></button>`);
  return chips.join('');
};

LIVE.rooms = () => floorGroups().map((g) => `
  ${g.floor && floorGroups().length > 1 ? `<h3 class="floor">${esc(g.floor.name)}</h3>` : ''}
  <div class="rooms">${g.areas.map(roomCard).join('')}</div>`).join('');

function roomCard(a) {
  const ids = areaEntities(a.id).filter((id) => !S.hidden.has(id));
  const lights = ids.filter((id) => domainOf(id) === 'light');
  const on = lightsOn(lights);
  const sensor = (dc) => ids.find((id) => domainOf(id) === 'sensor' && ent(id).device_class === dc && !isUnav(id));
  const temp = sensor('temperature'), hum = sensor('humidity');
  const climate = ids.find((id) => domainOf(id) === 'climate');
  const tempVal = temp ? `${fmtNum(st(temp).s, 1)}°` : climate && attr(climate).current_temperature != null ? `${fmtNum(attr(climate).current_temperature, 1)}°` : '';
  const alerts = ids.filter((id) => (domainOf(id) === 'binary_sensor' && st(id).s === 'on' && ['door', 'window', 'garage_door', 'opening', 'moisture', 'smoke'].includes(ent(id).device_class))
    || (domainOf(id) === 'lock' && isOn(id))).length;
  const media = ids.some((id) => domainOf(id) === 'media_player' && st(id).s === 'playing');
  const tint = on.length ? tintFor(on[0]) : 'var(--accent)';
  const status = [on.length ? `${on.length} av ${lights.length} tända` : lights.length ? 'Släckt' : `${ids.length} enheter`];
  if (media) status.push('Spelar');
  return `<div class="room ${on.length ? 'lit' : ''}" style="--tint:${tint}" data-room="${esc(a.id)}" role="link" tabindex="0">
    <div class="room-head"><div class="room-icon">${icon(roomIcon(a))}</div>
      ${lights.length ? `<button class="room-light ${on.length ? 'on' : ''}" data-room-lights="${esc(a.id)}" title="${on.length ? 'Släck rummet' : 'Tänd rummet'}">${icon('bulb')}</button>` : ''}</div>
    <div class="room-name">${esc(a.name)}</div>
    <div class="room-status">${status.join(' · ')}</div>
    <div class="room-meta">${tempVal ? `<span>${icon('thermo')}${tempVal}</span>` : ''}${hum ? `<span>${icon('droplet')}${fmtNum(st(hum).s, 0)} %</span>` : ''}${alerts ? `<span class="warn">${icon('shield')}${alerts}</span>` : ''}</div>
  </div>`;
}

function viewHome() {
  const show = (k) => S.prefs.home?.show?.[k] !== false;
  const favs = S.prefs.favorites.filter((id) => S.model.entities[id] && visible(id));
  const scenes = entitiesWhere((e, id) => (e.domain === 'scene' || e.domain === 'script') && visible(id));
  let html = S.edit ? homeEditorHTML() : '';
  if (show('hero')) html += `<section class="hero">${live('hero', '', 'div', 'hero-inner')}</section>`;
  if (show('chips')) html += live('chips', '', 'div', 'chips');
  html += homeSectionsHTML();
  if (show('scenes') && scenes.length) {
    html += `<div class="scene-row">${scenes.map((id) => `<button class="scene-btn" data-scene="${esc(id)}">${icon(domainOf(id) === 'scene' ? 'sparkle' : 'script')}<span>${esc(displayName(id))}</span></button>`).join('')}</div>`;
  }
  if (show('favorites')) {
    html += `<section><div class="sec-head"><h2>${icon('star')}Favoriter</h2>${favs.length ? '<a href="#/favoriter">Visa alla</a>' : ''}</div>`;
    html += favs.length ? tilesGrid(favs, { fav: true })
      : `<p class="empty">Inga favoriter än. Tryck på ${icon('pencil')} uppe till höger och sedan på stjärnan på de enheter du använder mest.</p>`;
    html += '</section>';
  }
  if (show('rooms')) html += `<section><div class="sec-head"><h2>${icon('home')}Rum</h2></div>${live('rooms')}</section>`;
  const loose = entitiesWhere((e, id) => !e.area && e.category !== 'sensor' && e.domain !== 'scene' && e.domain !== 'script' && visible(id));
  if (show('loose') && loose.length) html += `<section><div class="sec-head"><h2>${icon('grid')}Utan rum</h2></div>${tilesGrid(loose)}</section>`;
  return { title: 'Översikt', html };
}

function viewFav() {
  const favs = S.prefs.favorites.filter((id) => S.model.entities[id] && visible(id));
  return {
    title: 'Favoriter',
    html: favs.length ? `<section>${tilesGrid(favs, { fav: true })}</section>`
      : `<p class="empty big">Inga favoriter än.<br>Tryck på ${icon('pencil')} och sedan på ${icon('star')} på en enhet.</p>`,
  };
}

LIVE.roomhead = (aid) => {
  const ids = areaEntities(aid).filter((id) => !S.hidden.has(id));
  const sensors = ids.filter((id) => domainOf(id) === 'sensor' && ['temperature', 'humidity', 'carbon_dioxide', 'illuminance', 'pm25'].includes(ent(id).device_class));
  const lights = ids.filter((id) => domainOf(id) === 'light');
  const on = lightsOn(lights);
  let html = sensors.map((id) => `<button class="chip" data-open-sheet="${esc(id)}">${icon(iconFor(id))}<span>${esc(stateText(id))}</span></button>`).join('');
  if (lights.length) html += `<button class="chip action ${on.length ? '' : 'warm'}" data-room-lights="${esc(aid)}">${icon(on.length ? 'power' : 'bulb')}<span>${on.length ? 'Släck alla' : 'Tänd alla'}</span></button>`;
  return html;
};

function viewArea(aid) {
  const a = S.areaMap[aid];
  if (!a) return { title: 'Okänt rum', html: '<p class="empty big">Rummet finns inte längre.</p>' };
  const ids = areaEntities(aid);
  let html = live('roomhead', aid, 'div', 'chips');
  for (const c of S.model.categories) {
    const list = ids.filter((id) => ent(id).category === c.id && visible(id));
    if (!list.length) continue;
    html += `<section><div class="sec-head"><h2>${icon(c.icon)}${esc(c.name)}</h2></div>${tilesGrid(list, { strip: a.name })}</section>`;
  }
  if (!ids.some(visible)) html += '<p class="empty big">Alla enheter i rummet är dolda.</p>';
  return { title: a.name, html };
}

function viewCat(cid) {
  const c = S.model.categories.find((x) => x.id === cid);
  if (!c) return { title: 'Okänd kategori', html: '<p class="empty big">Kategorin har inga enheter.</p>' };
  const ids = entitiesWhere((e, id) => e.category === cid && visible(id));
  let html = '';
  if (cid === 'light') {
    const on = lightsOn(ids);
    html += `<div class="chips"><span class="chip ${on.length ? 'warm' : ''}">${icon('bulb')}<span>${on.length} av ${ids.length} tända</span></span>
      ${on.length ? `<button class="chip action" data-all-off>${icon('power')}<span>Släck alla</span></button>` : ''}</div>`;
  }
  for (const g of floorGroups()) {
    for (const a of g.areas) {
      const list = ids.filter((id) => ent(id).area === a.id);
      if (list.length) html += `<section><div class="sec-head"><h2><a href="#/rum/${encodeURIComponent(a.id)}">${icon(roomIcon(a))}${esc(a.name)}</a></h2></div>${tilesGrid(list, { strip: a.name })}</section>`;
    }
  }
  const loose = ids.filter((id) => !ent(id).area);
  if (loose.length) html += `<section><div class="sec-head"><h2>${icon('grid')}Utan rum</h2></div>${tilesGrid(loose)}</section>`;
  return { title: c.name, html: html || '<p class="empty big">Inga synliga enheter.</p>' };
}

function viewSearch() {
  const words = S.query.toLowerCase().split(/\s+/).filter(Boolean);
  const ids = entitiesWhere((e, id) => {
    if (!visible(id)) return false;
    const hay = `${displayName(id)} ${e.name} ${id} ${areaName(e.area)} ${e.device || ''} ${S.model.categories.find((c) => c.id === e.category)?.name || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const rooms = S.model.areas.filter((a) => words.every((w) => a.name.toLowerCase().includes(w)));
  let html = '';
  if (rooms.length) html += `<section><div class="sec-head"><h2>${icon('home')}Rum</h2></div><div class="rooms">${rooms.map(roomCard).join('')}</div></section>`;
  html += ids.length ? `<section><div class="sec-head"><h2>${icon('search')}${ids.length} ${ids.length === 1 ? 'träff' : 'träffar'}</h2></div>${tilesGrid(ids.slice(0, 200))}</section>`
    : rooms.length ? '' : `<p class="empty big">Hittade inget som matchar ”${esc(S.query)}”.</p>`;
  return { title: 'Sök', html };
}

function viewSettings() {
  const p = S.prefs;
  const hidden = p.hidden.filter((id) => S.model.entities[id]);
  const html = `${settingsModulesHTML()}${settingsAlertsHTML()}${settingsPagesHTML()}
  <section class="card settings">
    <h2>Utseende</h2>
    <div class="field"><span>Tema</span><div class="seg theme-seg">${[['dark', 'moon', 'Mörkt'], ['light', 'sun', 'Ljust'], ['auto', 'partcloud', 'Följ enheten']].map(([k, ic, n]) =>
      `<button class="seg-btn ${(p.theme || 'dark') === k ? 'act' : ''}" data-theme-set="${k}">${icon(ic)}<span>${n}</span></button>`).join('')}</div></div>
    <label class="field"><span>Namn på hemmet</span><input id="setTitle" maxlength="40" value="${esc(p.title)}"></label>
    <div class="field"><span>Färgtema</span><div class="swatches">${Object.entries(ACCENTS).map(([k, v]) =>
      `<button class="swatch ${p.accent === k ? 'act' : ''}" data-accent="${k}" style="--c:${v}" title="${ACCENT_NAMES[k]}"></button>`).join('')}</div></div>
  </section>
  <section class="card settings">
    <h2>Ordning på rummen</h2>
    <p class="hint">Rummen visas i den här ordningen på översikten och i menyn (inom varje våning).</p>
    <ol class="order">${S.model.areas.map((a, i) => `<li>${icon(roomIcon(a))}<span>${esc(a.name)}</span>
      <button data-area-move="${esc(a.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Upp">${icon('up')}</button>
      <button data-area-move="${esc(a.id)}" data-dir="1" ${i === S.model.areas.length - 1 ? 'disabled' : ''} title="Ner">${icon('down')}</button></li>`).join('')}</ol>
  </section>
  <section class="card settings">
    <h2>Dolda enheter (${hidden.length})</h2>
    ${hidden.length ? `<ul class="hidden-list">${hidden.map((id) => `<li><span>${esc(displayName(id))}<small>${esc(areaName(ent(id).area) || id)}</small></span><button class="btn" data-unhide="${esc(id)}">Visa</button></li>`).join('')}</ul>`
      : '<p class="hint">Inga dolda enheter. Dölj enheter med ögat i redigeringsläget.</p>'}
  </section>
  <section class="card settings">
    <h2>Om</h2>
    <p class="hint">Hemkontroll ${esc(S.version)} · ${Object.keys(S.model.entities).length} enheter i ${S.model.areas.length} rum.
    Rum, våningar och namn hämtas från Home Assistant. Diagnostik- och konfigurationsentiteter samt entiteter som är dolda i Home Assistant visas inte.</p>
  </section>`;
  return { title: 'Inställningar', html };
}

// ---------------------------------------------------------------- detaljfönster (sheet)
function openSheet(id) {
  if (!S.model.entities[id]) return;
  S.sheet = id; climatePending = null; clearTimeout(climateTimer); S.dragging = false;
  const e = ent(id);
  $('#sheet').innerHTML = `
    <div class="sheet-head"></div>
    <div class="sheet-body"></div>
    <details class="sheet-settings"><summary>${icon('settings')}Anpassa</summary>
      <label class="field"><span>Eget namn</span><div class="row"><input id="renameInput" maxlength="80" placeholder="${esc(e.name)}" value="${esc(S.prefs.names?.[id] || '')}"><button class="btn" data-rename>Spara</button></div></label>
      <div class="row wrap">
        <button class="btn" data-fav-toggle>${icon('star')}<span></span></button>
        <button class="btn" data-hide-toggle>${icon('eyeoff')}<span></span></button>
      </div>
      ${addToPageHTML(id)}
      <p class="hint mono">${esc(id)}${e.device ? ` · ${esc(e.device)}` : ''}</p>
    </details>`;
  updateSheet();
  $('#sheetWrap').hidden = false;
  requestAnimationFrame(() => $('#sheetWrap').classList.add('open'));
  if (['sensor', 'binary_sensor'].includes(e.domain)) loadHistory(id, 24);
}

function closeSheet() {
  S.sheet = null; S.dragging = false;
  const w = $('#sheetWrap');
  w.classList.remove('open');
  setTimeout(() => { if (!S.sheet) { w.hidden = true; $('#sheet').innerHTML = ''; } }, 220);
}

function updateSheet() {
  const id = S.sheet;
  if (!id) return;
  const e = ent(id), fav = S.prefs.favorites.includes(id), hid = S.hidden.has(id);
  const sheet = $('#sheet');
  sheet.style.setProperty('--tint', tintFor(id));
  sheet.classList.toggle('on', isOn(id));
  $('.sheet-head', sheet).innerHTML = `
    <div class="sheet-icon">${icon(iconFor(id))}</div>
    <div class="sheet-title"><h2>${esc(displayName(id))}</h2><p>${esc([areaName(e.area), stateText(id)].filter(Boolean).join(' · '))}</p></div>
    <button class="icon-btn ${fav ? 'fav' : ''}" data-fav-toggle title="${fav ? 'Ta bort från favoriter' : 'Lägg till i favoriter'}">${icon('star')}</button>
    <button class="icon-btn" data-close title="Stäng">${icon('close')}</button>`;
  const body = $('.sheet-body', sheet);
  const keepHistory = $('.history', body);
  body.innerHTML = sheetBody(id);
  if (keepHistory && $('.history', body)) $('.history', body).replaceWith(keepHistory);
  $('[data-fav-toggle] span', $('.sheet-settings', sheet)).textContent = fav ? 'Ta bort favorit' : 'Gör till favorit';
  $('[data-hide-toggle] span', $('.sheet-settings', sheet)).textContent = hid ? 'Visa igen' : 'Dölj i panelen';
}

const svcBtn = (svc, label, ic, args = {}, cls = '', extra = '') =>
  `<button class="ctl-btn ${cls}" data-svc="${svc}" data-args="${esc(JSON.stringify(args))}" ${extra}>${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`;
const vslider = (kind, value, label, cls = '') =>
  `<div class="vslider ${cls}" data-slider="${kind}" style="--v:${value}" role="slider" aria-valuenow="${value}" aria-valuemin="0" aria-valuemax="100" tabindex="0"><i></i><span class="vs-label">${esc(label)}</span></div>`;
const range = (kind, min, max, step, value, cls = '') =>
  `<input type="range" class="range ${cls}" data-range="${kind}" min="${min}" max="${max}" step="${step}" value="${value}">`;

function sheetBody(id) {
  const d = domainOf(id), a = attr(id), s = st(id).s;
  if (s === 'unavailable') return `<p class="empty">Enheten är inte tillgänglig just nu.</p>`;
  switch (d) {
    case 'light': {
      const modes = a.supported_color_modes || [];
      const color = modes.some((m) => ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'].includes(m));
      const bri = s === 'on' ? Math.round((a.brightness ?? 255) / 2.55) : 0;
      let side = `<button class="power ${s === 'on' ? 'on' : ''}" data-svc="light.toggle" data-args="{}">${icon('power')}<span>${s === 'on' ? 'På' : 'Av'}</span></button>`;
      if (modes.includes('color_temp')) {
        const lo = a.min_color_temp_kelvin || 2000, hi = a.max_color_temp_kelvin || 6500;
        side += `<div class="field"><span>Färgtemperatur</span>${range('kelvin', lo, hi, 50, a.color_temp_kelvin || Math.round((lo + hi) / 2), 'kelvin')}</div>`;
      }
      if (color) {
        const hue = a.hs_color ? Math.round(a.hs_color[0]) : 30;
        side += `<div class="field"><span>Färg</span>${range('hue', 0, 360, 1, hue, 'hue')}</div>`;
        const presets = [[2200, null], [2700, null], [4000, null], [6000, null], [null, [0, 85]], [null, [30, 90]], [null, [50, 80]], [null, [120, 70]], [null, [190, 80]], [null, [230, 85]], [null, [275, 75]], [null, [320, 70]]];
        side += `<div class="presets">${presets.map(([k, hs]) => {
          const rgb = k ? kelvinRGB(k).join(',') : hsRGB(hs[0], hs[1]).join(',');
          const args = k ? { color_temp_kelvin: Math.max(a.min_color_temp_kelvin || 0, Math.min(a.max_color_temp_kelvin || 99999, k)) } : { hs_color: hs };
          return `<button class="preset" style="--c:${rgb}" data-svc="light.turn_on" data-args="${esc(JSON.stringify(args))}" title="${k ? k + ' K' : 'Färg'}"></button>`;
        }).join('')}</div>`;
      }
      return `<div class="ctl-split">${lightDimmable(id) ? vslider('brightness', bri, s === 'on' ? `${bri} %` : 'Av', 'big') : ''}<div class="ctl-side">${side}</div></div>`;
    }
    case 'switch': case 'input_boolean':
      return `<div class="ctl-center"><button class="power huge ${s === 'on' ? 'on' : ''}" data-svc="${d}.toggle" data-args="{}">${icon(iconFor(id))}<span>${s === 'on' ? 'På' : 'Av'}</span></button></div>`;
    case 'fan': {
      const pct = s === 'on' ? a.percentage || 0 : 0;
      const slider = a.supported_features & 1 ? vslider('fan', pct, s === 'on' ? `${pct} %` : 'Av', 'big') : '';
      const presets = (a.preset_modes || []).map((p) => `<button class="chip ${a.preset_mode === p ? 'act' : ''}" data-svc="fan.set_preset_mode" data-args="${esc(JSON.stringify({ preset_mode: p }))}">${esc(T.preset[p] || p)}</button>`).join('');
      return `<div class="ctl-split">${slider}<div class="ctl-side"><button class="power ${s === 'on' ? 'on' : ''}" data-svc="fan.toggle" data-args="{}">${icon('fan')}<span>${s === 'on' ? 'På' : 'Av'}</span></button>${presets ? `<div class="chips">${presets}</div>` : ''}</div></div>`;
    }
    case 'cover': {
      const sf = a.supported_features || 0, posOk = a.current_position != null && sf & 4;
      const btns = `<div class="btn-col">${sf & 1 || !sf ? svcBtn('cover.open_cover', 'Öppna', 'up') : ''}${sf & 8 ? svcBtn('cover.stop_cover', 'Stoppa', 'stop') : ''}${sf & 2 || !sf ? svcBtn('cover.close_cover', 'Stäng', 'down') : ''}</div>`;
      return `<div class="ctl-split">${posOk ? vslider('position', a.current_position, `${a.current_position} %`, 'big cover') : ''}<div class="ctl-side">${btns}</div></div>`;
    }
    case 'climate': return climateBody(id);
    case 'water_heater': {
      const t = a.temperature;
      return `<div class="climate"><div class="cl-target">
        <button class="round" data-step="-1">${icon('minus')}</button>
        <div class="cl-temp"><span id="clTarget">${fmtNum(t, 1)}</span><small>°</small><p>${a.current_temperature != null ? `Nu ${fmtNum(a.current_temperature, 1)}°` : ''}</p></div>
        <button class="round" data-step="1">${icon('plus')}</button></div></div>`;
    }
    case 'humidifier': {
      return `<div class="ctl-center"><button class="power huge ${s === 'on' ? 'on' : ''}" data-svc="humidifier.toggle" data-args="{}">${icon('droplet')}<span>${s === 'on' ? 'På' : 'Av'}</span></button>
        ${a.humidity != null ? `<div class="field wide"><span>Mål: <b id="rangeLabel">${a.humidity} %</b></span>${range('humidity', a.min_humidity ?? 0, a.max_humidity ?? 100, 1, a.humidity)}</div>` : ''}</div>`;
    }
    case 'media_player': return mediaBody(id);
    case 'lock':
      return `<div class="ctl-center"><div class="big-state ${s === 'locked' ? '' : 'warn'}">${icon(iconFor(id))}<span>${esc(T.lock[s] || s)}</span></div>
        ${s === 'locked' ? svcBtn('lock.unlock', 'Lås upp', 'unlock', {}, 'primary', 'data-confirm="Lås upp ' + esc(displayName(id)) + '?"') : svcBtn('lock.lock', 'Lås', 'lock', {}, 'primary')}</div>`;
    case 'alarm_control_panel':
      return `<div class="ctl-center"><div class="big-state ${s === 'triggered' ? 'warn' : ''}">${icon('shield')}<span>${esc(T.alarm[s] || s)}</span></div><p class="hint">Larmet styrs från larmets egen app eller Home Assistant.</p></div>`;
    case 'vacuum':
      return `<div class="ctl-center"><div class="big-state">${icon('robot')}<span>${esc(T.vacuum[s] || s)}</span></div>
        ${a.battery_level != null ? `<p class="hint">Batteri ${a.battery_level} %</p>` : ''}
        <div class="btn-row">${svcBtn('vacuum.start', 'Starta', 'play')}${svcBtn('vacuum.pause', 'Pausa', 'pause')}${svcBtn('vacuum.return_to_base', 'Åk hem', 'dock')}</div></div>`;
    case 'lawn_mower':
      return `<div class="ctl-center"><div class="big-state">${icon('robot')}<span>${esc(T.mower[s] || s)}</span></div>
        <div class="btn-row">${svcBtn('lawn_mower.start_mowing', 'Klipp', 'play')}${svcBtn('lawn_mower.pause', 'Pausa', 'pause')}${svcBtn('lawn_mower.dock', 'Åk hem', 'dock')}</div></div>`;
    case 'scene': return `<div class="ctl-center">${svcBtn('scene.turn_on', 'Aktivera scenen', 'sparkle', {}, 'primary big')}<p class="hint">${esc(stateText(id))}</p></div>`;
    case 'script': return `<div class="ctl-center">${svcBtn('script.turn_on', s === 'on' ? 'Körs …' : 'Kör skriptet', 'play', {}, 'primary big')}</div>`;
    case 'button': case 'input_button': return `<div class="ctl-center">${svcBtn(`${d}.press`, 'Tryck', 'button', {}, 'primary big')}</div>`;
    case 'number': case 'input_number':
      return `<div class="ctl-center"><div class="big-value" id="rangeLabel">${esc(stateText(id))}</div>${range('number', a.min ?? 0, a.max ?? 100, a.step ?? 1, s, 'wide')}</div>`;
    case 'select': case 'input_select':
      return `<div class="chips center">${(a.options || []).map((o) => `<button class="chip ${o === s ? 'act' : ''}" data-svc="${d}.select_option" data-args="${esc(JSON.stringify({ option: o }))}">${esc(o)}</button>`).join('')}</div>`;
    case 'camera':
      return modOn('camera')
        ? `<img class="cam-big wcam" alt="" data-cam="${esc(id)}" data-stream="1" src="${BASE}api/camera_stream/${encodeURIComponent(id)}">`
        : `<img class="cam-big" alt="" src="${BASE}api/camera/${encodeURIComponent(id)}?t=${Date.now()}">`;
    case 'sensor': case 'binary_sensor':
      return `<div class="big-value">${icon(iconFor(id))}<span>${esc(stateText(id))}</span></div>
        <p class="hint center">Senast ändrad ${esc(fmtRel(st(id).lc))}</p>
        <div class="history"><div class="hist-tabs">${[[24, '24 h'], [72, '3 dygn'], [168, 'Vecka']].map(([h, l]) => `<button class="chip ${h === 24 ? 'act' : ''}" data-hist="${h}">${l}</button>`).join('')}</div><div class="hist-chart"><p class="hint center">Hämtar historik …</p></div></div>`;
    default:
      return `<div class="big-value"><span>${esc(stateText(id))}</span></div>`;
  }
}

let climatePending = null, climateTimer = null;
function climateBody(id) {
  const a = attr(id), s = st(id).s;
  const target = climatePending ?? a.temperature;
  const modes = (a.hvac_modes || []).map((m) => `<button class="seg-btn ${m === s ? 'act' : ''}" data-svc="climate.set_hvac_mode" data-args="${esc(JSON.stringify({ hvac_mode: m }))}">${esc(T.hvac[m] || m)}</button>`).join('');
  const presets = (a.preset_modes || []).map((p) => `<button class="chip ${a.preset_mode === p ? 'act' : ''}" data-svc="climate.set_preset_mode" data-args="${esc(JSON.stringify({ preset_mode: p }))}">${esc(T.preset[p] || p)}</button>`).join('');
  const ctl = target != null ? `<div class="cl-target">
      <button class="round" data-step="-1" aria-label="Sänk">${icon('minus')}</button>
      <div class="cl-temp"><span id="clTarget">${fmtNum(target, 1)}</span><small>°</small>
        <p>${a.current_temperature != null ? `Inne ${fmtNum(a.current_temperature, 1)}°` : ''}${a.hvac_action ? ` · ${esc(T.action[a.hvac_action] || a.hvac_action)}` : ''}</p></div>
      <button class="round" data-step="1" aria-label="Höj">${icon('plus')}</button></div>`
    : a.target_temp_low != null ? `<div class="cl-temp"><span>${fmtNum(a.target_temp_low, 1)}–${fmtNum(a.target_temp_high, 1)}</span><small>°</small></div>` : '';
  return `<div class="climate">${ctl}${modes ? `<div class="seg">${modes}</div>` : ''}${presets ? `<div class="chips center">${presets}</div>` : ''}</div>`;
}

function stepTemp(dir) {
  const id = S.sheet, d = domainOf(id), a = attr(id);
  const step = a.target_temp_step || (d === 'water_heater' ? 1 : 0.5);
  const cur = climatePending ?? a.temperature ?? 20;
  climatePending = Math.min(a.max_temp ?? 35, Math.max(a.min_temp ?? 5, Math.round((cur + dir * step) / step) * step));
  $('#clTarget').textContent = fmtNum(climatePending, 1);
  S.dragging = true;
  clearTimeout(climateTimer);
  climateTimer = setTimeout(async () => {
    const t = climatePending;
    await call(d, 'set_temperature', { entity_id: id, temperature: t });
    climatePending = null; S.dragging = false;
    if (S.sheet === id) updateSheet();
  }, 900);
}

function mediaBody(id) {
  const a = attr(id), s = st(id).s;
  const pic = a.entity_picture ? `${BASE}api/image?path=${encodeURIComponent(a.entity_picture)}` : '';
  const off = s === 'off' || s === 'standby';
  const vol = Math.round((a.volume_level ?? 0) * 100);
  return `<div class="media">
    <div class="art">${pic ? `<img src="${esc(pic)}" alt="">` : icon(iconFor(id))}</div>
    <div class="media-info"><div class="m-title">${esc(a.media_title || T.media[s] || s)}</div><div class="m-artist">${esc([a.media_artist, a.media_album_name].filter(Boolean).join(' · ') || a.app_name || a.source || '')}</div></div>
    ${off ? '' : `<div class="media-ctl">
      <button class="round" data-svc="media_player.media_previous_track" data-args="{}" aria-label="Föregående">${icon('prev')}</button>
      <button class="round big" data-svc="media_player.media_play_pause" data-args="{}" aria-label="Spela/pausa">${icon(s === 'playing' ? 'pause' : 'play')}</button>
      <button class="round" data-svc="media_player.media_next_track" data-args="{}" aria-label="Nästa">${icon('next')}</button></div>
    ${a.volume_level != null ? `<div class="vol"><button class="icon-btn" data-svc="media_player.volume_mute" data-args="${esc(JSON.stringify({ is_volume_muted: !a.is_volume_muted }))}">${icon(a.is_volume_muted ? 'mute' : 'vol')}</button>${range('volume', 0, 100, 1, vol, 'volume')}<b id="rangeLabel">${vol} %</b></div>` : ''}
    ${(a.source_list || []).length ? `<div class="chips center">${a.source_list.map((src) => `<button class="chip ${src === a.source ? 'act' : ''}" data-svc="media_player.select_source" data-args="${esc(JSON.stringify({ source: src }))}">${esc(src)}</button>`).join('')}</div>` : ''}`}
    <div class="btn-row">${svcBtn(off ? 'media_player.turn_on' : 'media_player.turn_off', off ? 'Slå på' : 'Stäng av', 'power')}</div>
  </div>`;
}

function hsRGB(h, s) {
  s /= 100;
  const f = (n) => { const k = (n + h / 60) % 6; return 1 - s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
}

async function loadHistory(id, hours) {
  const box = () => S.sheet === id && $('#sheet .hist-chart');
  try {
    const r = await api(`api/history/${encodeURIComponent(id)}?hours=${hours}`);
    if (box()) box().innerHTML = historySVG(id, r.points, hours);
  } catch (e) {
    if (box()) box().innerHTML = `<p class="hint center">Kunde inte hämta historik: ${esc(e.message)}</p>`;
  }
}

function historySVG(id, points, hours) {
  const W = 600, H = 180, P = 6;
  const now = Date.now() / 1000, t0 = now - hours * 3600;
  const x = (t) => P + ((t - t0) / (now - t0)) * (W - 2 * P);
  const fmtT = (t) => { const d = new Date(t * 1000); return hours > 24 ? d.toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric' }) : fmtTime(d); };
  const axis = `<div class="hist-axis"><span>${fmtT(t0)}</span><span>${fmtT(t0 + (now - t0) / 2)}</span><span>nu</span></div>`;
  if (domainOf(id) === 'binary_sensor') {
    let segs = '';
    points.forEach((p, i) => {
      const end = points[i + 1]?.t ?? now;
      if (p.s === 'on') segs += `<rect x="${x(Math.max(p.t, t0))}" y="20" width="${Math.max(2, x(end) - x(Math.max(p.t, t0)))}" height="40" rx="4"/>`;
    });
    return `<svg class="hist-bin" viewBox="0 0 ${W} 80" preserveAspectRatio="none"><rect class="bg" x="${P}" y="20" width="${W - 2 * P}" height="40" rx="6"/>${segs}</svg>${axis}`;
  }
  const pts = points.map((p) => ({ t: Math.max(p.t, t0), v: parseFloat(p.s) })).filter((p) => Number.isFinite(p.v));
  if (pts.length < 2) return '<p class="hint center">För lite historik att visa.</p>';
  let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12;
  const y = (v) => H - P - ((v - lo + pad) / (hi - lo + 2 * pad)) * (H - 2 * P);
  // stegvis linje (HA-sensorer behåller värdet tills nästa ändring)
  let d = `M${x(pts[0].t).toFixed(1)},${y(pts[0].v).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `L${x(pts[i].t).toFixed(1)},${y(pts[i - 1].v).toFixed(1)}L${x(pts[i].t).toFixed(1)},${y(pts[i].v).toFixed(1)}`;
  d += `L${x(now).toFixed(1)},${y(pts[pts.length - 1].v).toFixed(1)}`;
  const area = `${d}L${x(now).toFixed(1)},${H}L${x(pts[0].t).toFixed(1)},${H}Z`;
  const unit = attr(id).unit_of_measurement || '';
  return `<div class="hist-range"><span>max ${withUnit(fmtNum(hi), unit)}</span><span>min ${withUnit(fmtNum(lo), unit)}</span></div>
    <svg class="hist-line" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(var(--tint))" stop-opacity=".35"/><stop offset="1" stop-color="rgb(var(--tint))" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#hg)"/><path d="${d}" fill="none" stroke="rgb(var(--tint))" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>${axis}`;
}

// ---------------------------------------------------------------- reglage: dra och släpp
function sliderValue(el, ev) {
  const r = el.getBoundingClientRect();
  return Math.round(Math.max(0, Math.min(1, (r.bottom - ev.clientY) / r.height)) * 100);
}
function sliderLabel(kind, v) {
  if (kind === 'brightness' || kind === 'fan') return v ? `${v} %` : 'Av';
  return `${v} %`;
}
function commitSlider(kind, id, v) {
  if (kind === 'brightness') return v ? call('light', 'turn_on', { entity_id: id, brightness_pct: v }) : call('light', 'turn_off', { entity_id: id });
  if (kind === 'position') return call('cover', 'set_cover_position', { entity_id: id, position: v });
  if (kind === 'fan') return v ? call('fan', 'set_percentage', { entity_id: id, percentage: v }) : call('fan', 'turn_off', { entity_id: id });
  return null;
}

function setupSliders() {
  const sheet = $('#sheet');
  sheet.addEventListener('pointerdown', (ev) => {
    const el = ev.target.closest('.vslider');
    if (!el) return;
    ev.preventDefault();
    el.setPointerCapture(ev.pointerId);
    S.dragging = true;
    const move = (e) => {
      const v = sliderValue(el, e);
      el.style.setProperty('--v', v); el.dataset.val = v;
      $('.vs-label', el).textContent = sliderLabel(el.dataset.slider, v);
    };
    move(ev);
    const up = async () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      await commitSlider(el.dataset.slider, S.sheet, +el.dataset.val);
      S.dragging = false;
      if (S.sheet) updateSheet();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  sheet.addEventListener('keydown', (ev) => {
    const el = ev.target.closest('.vslider');
    if (!el || !['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(ev.key)) return;
    ev.preventDefault();
    const cur = parseFloat(getComputedStyle(el).getPropertyValue('--v')) || 0;
    const v = Math.max(0, Math.min(100, cur + (['ArrowUp', 'ArrowRight'].includes(ev.key) ? 10 : -10)));
    el.style.setProperty('--v', v);
    commitSlider(el.dataset.slider, S.sheet, v);
  });
  sheet.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-range]');
    if (!el) return;
    S.dragging = true;
    const lab = $('#rangeLabel');
    if (lab && el.dataset.range === 'volume') lab.textContent = `${el.value} %`;
    if (lab && el.dataset.range === 'humidity') lab.textContent = `${el.value} %`;
    if (lab && el.dataset.range === 'number') lab.textContent = withUnit(fmtNum(el.value), attr(S.sheet).unit_of_measurement);
  });
  sheet.addEventListener('change', async (ev) => {
    const el = ev.target.closest('[data-range]');
    if (!el) return;
    const id = S.sheet, v = +el.value, d = domainOf(id);
    const map = {
      kelvin: () => call('light', 'turn_on', { entity_id: id, color_temp_kelvin: v }),
      hue: () => call('light', 'turn_on', { entity_id: id, hs_color: [v, 85] }),
      volume: () => call('media_player', 'volume_set', { entity_id: id, volume_level: v / 100 }),
      humidity: () => call('humidifier', 'set_humidity', { entity_id: id, humidity: v }),
      number: () => call(d, 'set_value', { entity_id: id, value: v }),
    };
    await map[el.dataset.range]?.();
    S.dragging = false;
    if (S.sheet) updateSheet();
  });
}

// Dra vågrätt på en lamp-/gardin-/fläktruta för att ändra nivån direkt.
function setupTileDrag() {
  const view = $('#view');
  let g = null;
  view.addEventListener('pointerdown', (ev) => {
    const tile = ev.target.closest('.tile');
    if (!tile || tile.classList.contains('widget') || ev.target.closest('button') || S.edit || ev.button > 0) return;
    const id = tile.dataset.eid;
    g = { tile, id, x: ev.clientX, y: ev.clientY, drag: false, long: false, start: barValue(id), pid: ev.pointerId };
    g.timer = setTimeout(() => { if (g && !g.drag) { g.long = true; openSheet(id); } }, 550);
  });
  view.addEventListener('pointermove', (ev) => {
    if (!g || ev.pointerId !== g.pid) return;
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
    if (!g.drag) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(g.timer); g = null; return; }
      if (g.start == null || Math.abs(dx) < 10) return;
      g.drag = true; clearTimeout(g.timer);
      g.tile.setPointerCapture(ev.pointerId);
      g.tile.classList.add('dragging');
      S.dragging = true;
    }
    const w = g.tile.getBoundingClientRect().width;
    const v = Math.round(Math.max(0, Math.min(100, g.start + (dx / w) * 100)));
    g.val = v;
    const bar = $('.tile-bar i', g.tile);
    if (bar) bar.style.width = v + '%';
    const label = $('.tile-state', g.tile);
    if (label) label.textContent = domainOf(g.id) === 'cover' ? `${v} % öppen` : v ? `${v} %` : 'Av';
    g.tile.classList.toggle('on', v > 0);
  });
  const end = async (ev) => {
    if (!g || ev.pointerId !== g.pid) return;
    clearTimeout(g.timer);
    const cur = g; g = null;
    if (cur.drag) {
      view.dataset.suppress = Date.now();
      const kind = { light: 'brightness', cover: 'position', fan: 'fan' }[domainOf(cur.id)];
      await commitSlider(kind, cur.id, cur.val ?? cur.start);
      cur.tile.classList.remove('dragging');
      S.dragging = false;
      setTimeout(() => applyState(cur.id, S.states[cur.id]), 400);
    } else if (cur.long) {
      view.dataset.suppress = Date.now();
    }
  };
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
  view.addEventListener('contextmenu', (ev) => {
    const tile = ev.target.closest('.tile');
    if (tile) { ev.preventDefault(); }
  });
}

// ---------------------------------------------------------------- klick
function toggleFav(id) {
  const favs = S.prefs.favorites.filter((f) => f !== id);
  if (!S.prefs.favorites.includes(id)) favs.push(id);
  savePrefs({ favorites: favs });
  if (S.sheet === id) updateSheet();
}
function toggleHidden(id) {
  const hidden = S.prefs.hidden.filter((h) => h !== id);
  if (!S.prefs.hidden.includes(id)) hidden.push(id);
  savePrefs({ hidden });
  if (S.sheet === id) updateSheet();
}

function roomLights(aid) {
  const lights = areaEntities(aid).filter((id) => domainOf(id) === 'light' && !S.hidden.has(id) && !isUnav(id));
  const on = lightsOn(lights);
  if (on.length) call('light', 'turn_off', { entity_id: on });
  else if (lights.length) call('light', 'turn_on', { entity_id: lights });
}

function setupClicks() {
  document.addEventListener('click', (ev) => {
    const t = ev.target;
    const view = $('#view');
    if (view.dataset.suppress) {
      const recent = Date.now() - +view.dataset.suppress < 500;
      delete view.dataset.suppress;
      if (recent && t.closest('#view')) { ev.preventDefault(); return; }
    }
    const inSheet = t.closest('#sheet');
    const tile = t.closest('.tile');
    let b;
    if (alertClick(t) || widgetClick(t) || pageClick(t)) return;
    if ((b = t.closest('[data-close]')) || t.id === 'sheetWrap') { closeSheet(); return; }
    if ((b = t.closest('[data-fav-toggle]'))) { toggleFav(inSheet ? S.sheet : tile.dataset.eid); return; }
    if ((b = t.closest('[data-hide-toggle]'))) { toggleHidden(inSheet ? S.sheet : tile.dataset.eid); return; }
    if ((b = t.closest('[data-move]'))) {
      const id = tile.dataset.eid, favs = [...S.prefs.favorites], i = favs.indexOf(id), j = i + +b.dataset.move;
      if (i >= 0 && j >= 0 && j < favs.length) { [favs[i], favs[j]] = [favs[j], favs[i]]; savePrefs({ favorites: favs }); }
      return;
    }
    if ((b = t.closest('[data-more]'))) { openSheet(tile.dataset.eid); return; }
    if ((b = t.closest('[data-svc]'))) {
      if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
      const [domain, service] = b.dataset.svc.split('.');
      call(domain, service, { entity_id: S.sheet, ...JSON.parse(b.dataset.args || '{}') });
      b.classList.add('busy'); setTimeout(() => b.classList.remove('busy'), 1200);
      return;
    }
    if ((b = t.closest('[data-step]'))) { stepTemp(+b.dataset.step); return; }
    if ((b = t.closest('[data-hist]'))) {
      $$('[data-hist]').forEach((x) => x.classList.toggle('act', x === b));
      loadHistory(S.sheet, +b.dataset.hist); return;
    }
    if ((b = t.closest('[data-rename]'))) {
      const v = $('#renameInput').value.trim(), names = { ...S.prefs.names };
      if (v) names[S.sheet] = v; else delete names[S.sheet];
      savePrefs({ names }).then(() => { updateSheet(); toast('Namnet sparat'); });
      return;
    }
    if ((b = t.closest('[data-open-sheet]'))) { openSheet(b.dataset.openSheet); return; }
    if ((b = t.closest('[data-room-lights]'))) { roomLights(b.dataset.roomLights); return; }
    if ((b = t.closest('[data-all-off]'))) {
      const on = lightsOn(Object.keys(S.model.entities));
      if (on.length && confirm(`Släcka ${on.length} ${on.length === 1 ? 'lampa' : 'lampor'}?`)) call('light', 'turn_off', { entity_id: on });
      return;
    }
    if ((b = t.closest('[data-scene]'))) { primaryAction(b.dataset.scene, b); return; }
    if ((b = t.closest('[data-room]'))) { location.hash = `#/rum/${encodeURIComponent(b.dataset.room)}`; return; }
    if ((b = t.closest('[data-theme-set]'))) { savePrefs({ theme: b.dataset.themeSet }); return; }
    if ((b = t.closest('[data-accent]'))) { savePrefs({ accent: b.dataset.accent }); document.documentElement.style.setProperty('--accent', ACCENTS[b.dataset.accent]); return; }
    if ((b = t.closest('[data-area-move]'))) {
      const order = S.model.areas.map((a) => a.id), i = order.indexOf(b.dataset.areaMove), j = i + +b.dataset.dir;
      [order[i], order[j]] = [order[j], order[i]];
      S.model.areas.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
      savePrefs({ area_order: order }); return;
    }
    if ((b = t.closest('[data-unhide]'))) { toggleHidden(b.dataset.unhide); return; }
    if (tile && !inSheet) {
      if (S.edit) openSheet(tile.dataset.eid);
      else if (PRIMARY.has(domainOf(tile.dataset.eid))) primaryAction(tile.dataset.eid, tile);
      else openSheet(tile.dataset.eid);
      return;
    }
    if (t.closest('#nav a')) document.body.classList.remove('nav-open');
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (S.sheet) closeSheet();
      else if (S.query) { $('#search').value = ''; S.query = ''; render(); }
      else document.body.classList.remove('nav-open');
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('.tile, .room')) { ev.preventDefault(); ev.target.click(); }
    if (ev.key === '/' && !ev.target.matches('input, textarea')) { ev.preventDefault(); $('#search').focus(); }
  });

  $('#search').addEventListener('input', (ev) => { S.query = ev.target.value.trim(); render(); });
  $('#editBtn').addEventListener('click', () => { S.edit = !S.edit; render(); toast(S.edit ? (route().view === 'page' ? 'Redigera sidan: dra rutor för att flytta, ändra storlek, lägg till enheter och widgets' : 'Redigeringsläge: välj favoriter med stjärnan och dölj med ögat') : 'Ändringarna är sparade'); });
  $('#menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
  document.addEventListener('change', (ev) => {
    if (ev.target.id === 'setTitle' && ev.target.value.trim()) { savePrefs({ title: ev.target.value.trim() }); $('#brandTitle').textContent = ev.target.value.trim(); }
  });
  window.addEventListener('hashchange', () => { S.query = ''; $('#search').value = ''; render(); window.scrollTo(0, 0); document.body.classList.remove('nav-open'); });
}

// ---------------------------------------------------------------- start
function tick() {
  if (!S.model) return;
  $('#brandTitle').textContent = S.prefs.title || 'Hemmet';
  scheduleLive();
  widgetsTick();
  // uppdatera kamerabilder
  $$('img.cam').forEach((img) => { img.src = img.src.replace(/t=\d+/, 't=' + Math.floor(Date.now() / 10000)); });
}

document.addEventListener('DOMContentLoaded', () => {
  setupClicks(); setupSliders(); setupTileDrag(); setupPages(); setupWidgets(); setupAlerts();
  connect();
  setInterval(tick, 15000);
  const firstTick = setInterval(() => { if (S.model) { tick(); clearInterval(firstTick); } }, 200);
});
