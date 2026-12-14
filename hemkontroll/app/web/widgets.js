/* Widgets på egna sidor: ackumulatortank, panna, väder, kamera, energi, grupper, mätare, graf och klocka.
   En widget sparas i prefs.widgets[wid] och ligger på en sida som posten { id: "w:<wid>", size }. */
'use strict';

// ---------------------------------------------------------------- moduler (vilka system man har)
const MODULES = [
  { id: 'tank', name: 'Ackumulatortank', icon: 'tank', desc: 'Temperaturen i toppen, mitten och botten av tanken.' },
  { id: 'boiler', name: 'Panna', icon: 'flame', desc: 'Ved-, pellets- eller oljepanna med valfria temperaturgivare.' },
  { id: 'weather', name: 'Väder', icon: 'partcloud', desc: 'Vädret just nu och prognos för timmar och dagar.' },
  { id: 'camera', name: 'Kameror', icon: 'camera', desc: 'Direktbild från kamerorna i Home Assistant.' },
  { id: 'energy', name: 'Energi', icon: 'bolt', desc: 'Sol, batteri, elnät och elpris, med länk till Energistyrning.' },
  { id: 'groups', name: 'Egna grupper', icon: 'layers', desc: 'Samla valfria enheter och styr alla med en knapp.' },
];
const modOn = (m) => !m || S.prefs.modules?.[m] !== false;

// ---------------------------------------------------------------- widgettyper och deras inställningar
const ENERGY_LINK = '/hassio/ingress/05a20c5d_energistyrning';
const WTYPES = {
  tank: {
    module: 'tank', name: 'Ackumulatortank', icon: 'tank', size: 'tall', title: 'Ackumulatortank',
    desc: 'Tank med färg efter temperaturen, laddningsgrad och energi.',
    fields: [
      { k: 'top', label: 'Givare i toppen', kind: 'temp', req: true, guess: /(topp|top|övre|ovre|upper)/i },
      { k: 'mid', label: 'Givare i mitten (valfri)', kind: 'temp', guess: /(mitt|mid|middle)/i },
      { k: 'bottom', label: 'Givare i botten', kind: 'temp', req: true, guess: /(botten|bottom|nedre|lower)/i },
      { k: 'heater', label: 'Elpatron eller laddpump (valfri)', kind: 'onoff', guess: /(elpatron|immersion|laddpump)/i },
      { k: 'min', label: 'Räknas som tom vid (°C)', kind: 'num', def: 25 },
      { k: 'max', label: 'Räknas som full vid (°C)', kind: 'num', def: 85 },
      { k: 'volume', label: 'Volym i liter (valfri, för att räkna kWh)', kind: 'num' },
    ],
    guessScope: /(ack|tank|buffert|accu)/i,
  },
  boiler: {
    module: 'boiler', name: 'Panna', icon: 'flame', size: 'big', title: 'Panna',
    desc: 'Panna med eld som syns när den är igång, och valfria givare.',
    fields: [
      { k: 'temp', label: 'Panntemperatur', kind: 'temp', req: true, guess: /^(?!.*(rök|rok|fram|retur|flue|smoke|return|supply)).*(pann|boiler)/i },
      { k: 'status', label: 'Drift / eldar (valfri)', kind: 'onoff', guess: /(pann|boiler|brännare|brannare|burner)/i },
      { k: 'flue', label: 'Rökgastemperatur (valfri)', kind: 'temp', guess: /(rökgas|rokgas|rök|flue|smoke)/i },
      { k: 'supply', label: 'Framledning (valfri)', kind: 'temp', guess: /(framledning|supply|flow)/i },
      { k: 'ret', label: 'Retur (valfri)', kind: 'temp', guess: /(retur|return)/i },
      { k: 'level', label: 'Bränslenivå, t.ex. pellets i % (valfri)', kind: 'sensor', guess: /(pellets|bränsle|bransle|fuel)/i },
      { k: 'extra', label: 'Fler givare', kind: 'sensors' },
      { k: 'max', label: 'Högsta panntemperatur (°C)', kind: 'num', def: 95 },
    ],
  },
  weather: {
    module: 'weather', name: 'Väder', icon: 'partcloud', size: 'wide', title: 'Väder',
    desc: 'Vädret just nu med prognos för dagar eller timmar.',
    fields: [
      { k: 'entity', label: 'Väderentitet', kind: 'weather', req: true, guess: /./ },
      { k: 'mode', label: 'Prognos', kind: 'choice', def: 'daily', options: [['daily', 'Dagar'], ['hourly', 'Timmar']] },
    ],
  },
  camera: {
    module: 'camera', name: 'Kamera', icon: 'camera', size: 'big', title: '',
    desc: 'Direktbild från en kamera.',
    fields: [
      { k: 'entity', label: 'Kamera', kind: 'camera', req: true, guess: /./ },
      { k: 'live', label: 'Direktbild (annars en ny bild var 10:e sekund)', kind: 'bool', def: true },
    ],
  },
  energy: {
    module: 'energy', name: 'Energiflöde', icon: 'bolt', size: 'big', title: 'Energi',
    desc: 'Sol, batteri, elnät och huset med flöden, elpris och Energistyrning.',
    fields: [
      { k: 'solar', label: 'Solcellernas effekt (valfri)', kind: 'power', guess: /(sol|solar|pv)/i },
      { k: 'battery', label: 'Batteriets laddning i % (valfri)', kind: 'percent', guess: /(batter)/i },
      { k: 'battery_power', label: 'Batteriets effekt (valfri)', kind: 'power', guess: /(batter)/i },
      { k: 'battery_sign', label: 'Positiv batterieffekt betyder', kind: 'choice', def: 'charge', options: [['charge', 'Laddar'], ['discharge', 'Laddar ur']] },
      { k: 'grid', label: 'Elnätets effekt (valfri)', kind: 'power', guess: /(elnät|elnat|grid|import|nät)/i },
      { k: 'grid_sign', label: 'Positiv näteffekt betyder', kind: 'choice', def: 'import', options: [['import', 'Köper el'], ['export', 'Säljer el']] },
      { k: 'house', label: 'Husets förbrukning (valfri, räknas annars ut)', kind: 'power', guess: /(hus|house|förbruk|forbruk|load|consum)/i },
      { k: 'price', label: 'Elpris (valfri)', kind: 'price', guess: /(pris|price|nordpool|spot)/i },
      { k: 'mode', label: 'Energistyrningens läge (valfri)', kind: 'any', def: 'sensor.energistyrning_lage' },
      { k: 'link', label: 'Länk till Energistyrning (tom = ingen länk)', kind: 'text', def: ENERGY_LINK },
    ],
  },
  group: {
    module: 'groups', name: 'Egen grupp', icon: 'layers', size: 'wide', title: 'Min grupp',
    desc: 'Valfria lampor, uttag och annat som styrs med en knapp.',
    fields: [
      { k: 'entities', label: 'Enheter i gruppen', kind: 'controls', req: true },
      { k: 'icon', label: 'Ikon', kind: 'icon', def: 'layers' },
    ],
  },
  gauge: {
    module: null, name: 'Mätare', icon: 'gauge', size: 'normal', title: '',
    desc: 'Ett värde som en rund mätare.',
    fields: [
      { k: 'entity', label: 'Värde', kind: 'sensor', req: true },
      { k: 'min', label: 'Lägsta värde', kind: 'num', def: 0 },
      { k: 'max', label: 'Högsta värde', kind: 'num', def: 100 },
    ],
  },
  graph: {
    module: null, name: 'Graf', icon: 'chart', size: 'wide', title: '',
    desc: 'Historiken för ett värde som en kurva.',
    fields: [
      { k: 'entity', label: 'Värde', kind: 'sensor', req: true },
      { k: 'hours', label: 'Tidsperiod', kind: 'choice', def: 24, options: [[6, '6 h'], [24, '24 h'], [72, '3 dygn'], [168, 'Vecka']] },
    ],
  },
  price: {
    module: 'energy', name: 'Elpris', icon: 'chart', size: 'wide', title: 'Elpris',
    desc: 'Timpriser för idag och imorgon med billiga och dyra timmar i färg.',
    fields: [
      { k: 'entity', label: 'Prissensor (t.ex. Nordpool)', kind: 'price', req: true, guess: /(nordpool|pris|price|spot|entsoe|tibber)/i },
      { k: 'range', label: 'Visa', kind: 'choice', def: 'both', options: [['both', 'Idag och imorgon'], ['future', 'Från nu'], ['today', 'Bara idag']] },
      { k: 'window', label: 'Leta billigaste period på (timmar)', kind: 'choice', def: 3, options: [[0, 'Av'], [1, '1 h'], [2, '2 h'], [3, '3 h'], [4, '4 h'], [6, '6 h']] },
    ],
  },
  heatroom: {
    module: 'tank', name: 'Pannrumsvy', icon: 'flame', size: 'big', title: 'Pannrum',
    desc: 'Panna, tank och huset med rör och pumpar som visar flödet.',
    fields: [
      { k: 'boiler_temp', label: 'Panntemperatur (valfri)', kind: 'temp', guess: /^(?!.*(rök|rok|fram|retur|flue|smoke|return|supply|radiator)).*(pann|boiler)/i },
      { k: 'boiler_status', label: 'Pannan eldar (valfri)', kind: 'onoff', guess: /(pann|boiler|brännare|brannare|burner)/i },
      { k: 'top', label: 'Tank topp', kind: 'temp', req: true, guess: /(ack|tank|buffert|accu).*(topp|top|övre|ovre)/i },
      { k: 'mid', label: 'Tank mitt (valfri)', kind: 'temp', guess: /(ack|tank|buffert|accu).*(mitt|mid)/i },
      { k: 'bottom', label: 'Tank botten', kind: 'temp', req: true, guess: /(ack|tank|buffert|accu).*(botten|bottom|nedre)/i },
      { k: 'charge_pump', label: 'Laddpump panna → tank (valfri)', kind: 'onoff', guess: /(laddpump|laddningspump|charge.?pump)/i },
      { k: 'supply', label: 'Framledning till huset (valfri)', kind: 'temp', guess: /(radiator|värmekrets|varmekrets|heating|hus|house).*(fram|supply|flow)/i },
      { k: 'ret', label: 'Retur från huset (valfri)', kind: 'temp', guess: /(radiator|värme|varme|heating).*(retur|return)/i },
      { k: 'rad_pump', label: 'Cirkulationspump till huset (valfri)', kind: 'onoff', guess: /(radiatorpump|cirkulationspump|cirk|circulation)/i },
      { k: 'indoor', label: 'Temperatur inne i huset (valfri)', kind: 'temp', guess: /^(?!.*(fram|retur|supply|return|flow|radiator|pann|boiler|tank|ack|ute|outdoor)).*(inne|inomhus|indoor|vardagsrum|living|hall)/i },
      { k: 'min', label: 'Tanken räknas som tom vid (°C)', kind: 'num', def: 25 },
      { k: 'max', label: 'Tanken räknas som full vid (°C)', kind: 'num', def: 85 },
    ],
  },
  buttons: {
    module: null, name: 'Knappar', icon: 'sparkle', size: 'wide', title: '',
    desc: 'Egna knappar för scener, skript och annat, med valfri ikon och färg.',
    fields: [{ k: 'buttons', label: 'Knappar', kind: 'buttonlist', req: true }],
  },
  clock: {
    module: null, name: 'Klocka', icon: 'clock', size: 'wide', title: '',
    desc: 'Klocka, datum och hälsning.',
    fields: [{ k: 'greeting', label: 'Visa hälsning', kind: 'bool', def: true }],
  },
};
const WIDGET_SIZES = ['normal', 'wide', 'tall', 'big', 'full'];
const isWidgetItem = (id) => id.startsWith('w:');
const widgets = () => S.prefs.widgets || {};

// ---------------------------------------------------------------- hjälpare
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const numOr = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
function num(id) {
  if (!id || !S.states[id]) return null;
  const v = parseFloat(S.states[id].s);
  return Number.isFinite(v) ? v : null;
}
function nameOf(id) {
  if (S.model.entities[id]) return displayName(id);
  return S.states[id]?.a?.friendly_name || id;
}
const unitOf = (id) => S.states[id]?.a?.unit_of_measurement || '';
const deg = (v) => (v == null ? '–' : `${fmtNum(v, 1)}°`);
function valText(id) {
  if (!S.states[id]) return '–';
  const v = num(id);
  return v == null ? stateText(id) : withUnit(fmtNum(v), unitOf(id));
}
function shortName(id, base) {
  const n = nameOf(id);
  if (!base) return n;
  const re = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s:–-]+', 'i');
  const s = n.replace(re, '');
  return s && s !== n ? s.charAt(0).toUpperCase() + s.slice(1) : n;
}

// kall blå → varm orange → het röd
const TEMP_STOPS = [[0, [64, 140, 255]], [0.5, [255, 176, 62]], [1, [255, 64, 52]]];
function tempRGB(t, lo, hi) {
  const x = clamp((t - lo) / ((hi - lo) || 1), 0, 1);
  for (let i = 1; i < TEMP_STOPS.length; i++) {
    const [p1, c1] = TEMP_STOPS[i], [p0, c0] = TEMP_STOPS[i - 1];
    if (x <= p1) { const f = (x - p0) / (p1 - p0); return c0.map((c, j) => Math.round(c + (c1[j] - c) * f)).join(','); }
  }
  return TEMP_STOPS[TEMP_STOPS.length - 1][1].join(',');
}

function widgetRefs(w) {
  const out = [];
  for (const [k, v] of Object.entries(w || {})) {
    if (k === 'type' || k === 'title' || k === 'link') continue;
    for (let x of Array.isArray(v) ? v : [v]) {
      if (typeof x !== 'string') continue;
      x = x.split('|')[0];
      if (x.includes('.') && !x.includes(' ')) out.push(x);
    }
  }
  return out;
}
function computeWidgetRefs() {
  S.wrefs = new Set();
  for (const w of Object.values(widgets())) widgetRefs(w).forEach((id) => S.wrefs.add(id));
}

function tankPoints(w, lo, hi) {
  return [['top', 'Topp', 9], ['mid', 'Mitten', 50], ['bottom', 'Botten', 91]].filter(([k]) => w[k])
    .map(([k, label, pos]) => ({ k, label, pos, id: w[k], v: num(w[k]) }));
}
function tankStops(pts, lo, hi) {
  const known = pts.filter((p) => p.v != null);
  return known.length
    ? known.map((p) => `<stop offset="${p.pos}%" stop-color="rgb(${tempRGB(p.v, lo, hi)})"/>`).join('')
    : '<stop offset="0" stop-color="#3a4252"/><stop offset="1" stop-color="#262c38"/>';
}

const BTN_COLORS = { amber: '245,179,66', orange: '255,140,60', red: '255,95,95', pink: '255,107,154', violet: '155,123,255',
  blue: '79,140,255', teal: '46,196,198', green: '62,207,142' };
const BTN_COLOR_NAMES = { amber: 'Bärnsten', orange: 'Orange', red: 'Röd', pink: 'Rosa', violet: 'Lila', blue: 'Blå', teal: 'Turkos', green: 'Grön' };
const BTN_ICONS = ['sparkle', 'moon', 'sun', 'home', 'bed', 'sofa', 'tv', 'bulb', 'power', 'lock', 'shield', 'car', 'play', 'fan',
  'thermo', 'flame', 'bolt', 'speaker', 'garage', 'door', 'tree', 'dining', 'kitchen', 'robot', 'script', 'star'];
function parseBtn(str) {
  const [id, ic, color] = String(str).split('|');
  return { id, ic: ic || '', color: BTN_COLORS[color] ? color : 'amber' };
}
const defaultBtnIcon = (id) => (domainOf(id) === 'scene' ? 'sparkle' : domainOf(id) === 'script' ? 'script' : S.states[id] ? iconFor(id) : 'button');

// ---------------------------------------------------------------- rendering
function widgetHTML(wid, opts = {}) {
  const w = widgets()[wid];
  const size = opts.size || 'normal';
  if (!w || !WTYPES[w.type]) {
    return S.edit ? `<div class="tile missing size-${size}" data-eid="w:${esc(wid)}" data-sec="${esc(opts.sec || '')}" data-size="${size}">
      <div class="tile-text"><div class="tile-name">Widget saknas</div></div>
      <div class="tile-edit"><button data-tile-remove title="Ta bort">${icon('close')}</button></div></div>` : '';
  }
  if (!modOn(WTYPES[w.type].module) && !S.edit) return '';
  const off = !modOn(WTYPES[w.type].module);
  let inner;
  try { inner = WRENDER[w.type](w, wid, size); } catch (e) { console.error(e); inner = `<p class="hint">Kunde inte visa widgeten.</p>`; }
  const edit = S.edit && opts.sec !== undefined ? `<div class="tile-edit">
      <button class="size-btn" data-size-cycle title="Ändra storlek">${SIZE_NAMES[size] || size}</button>
      <button data-wedit title="Inställningar">${icon('settings')}</button>
      <button data-tile-remove title="Ta bort från sidan">${icon('close')}</button></div>` : '';
  const sec = opts.sec !== undefined ? ` data-sec="${esc(opts.sec)}" data-size="${esc(size)}"` : '';
  return `<div class="tile widget w-${w.type} size-${size}${off ? ' is-hidden' : ''}" data-eid="w:${esc(wid)}" data-wid="${esc(wid)}"${sec}>${inner}${edit}</div>`;
}

const whead = (title, ic, right = '') => (title || right)
  ? `<div class="w-head">${ic ? `<span class="w-head-ic">${icon(ic)}</span>` : ''}<span class="w-title">${esc(title)}</span>${right}</div>` : '';
const compactSize = (size) => !['tall', 'big'].includes(size);

const WRENDER = {
  // ------------------------------------------------ ackumulatortank
  tank(w, wid, size) {
    const lo = numOr(w.min, 25), hi = Math.max(lo + 1, numOr(w.max, 85));
    const POS = { top: 9, mid: 50, bottom: 91 };
    const pts = [['top', 'Topp'], ['mid', 'Mitten'], ['bottom', 'Botten']].filter(([k]) => w[k])
      .map(([k, label]) => ({ k, label, id: w[k], v: num(w[k]) }));
    const vals = pts.map((p) => p.v).filter((v) => v != null);
    const avg = vals.length ? vals.reduce((a, b) => a + b) / vals.length : null;
    const charge = avg == null ? null : Math.round(clamp((avg - lo) / (hi - lo), 0, 1) * 100);
    const kwh = avg != null && +w.volume > 0 ? Math.max(0, (+w.volume * 4.186 * (avg - lo)) / 3600) : null;
    const heater = w.heater && S.states[w.heater] ? isOn(w.heater) : null;
    const known = pts.filter((p) => p.v != null);
    const stops = known.length
      ? known.map((p) => `<stop offset="${POS[p.k]}%" stop-color="rgb(${tempRGB(p.v, lo, hi)})"/>`).join('')
      : '<stop offset="0" stop-color="#3a4252"/><stop offset="1" stop-color="#262c38"/>';
    const g = `t${wid}`;
    const yOf = (p) => 12 + 1.96 * p;
    const svg = `<svg class="tank-svg" viewBox="0 0 100 220" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${g}f" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient>
        <linearGradient id="${g}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".28"/><stop offset=".22" stop-color="#fff" stop-opacity=".26"/>
    <stop offset=".38" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
        <clipPath id="${g}c"><rect x="14" y="10" width="72" height="200" rx="34"/></clipPath></defs>
      <rect x="14" y="10" width="72" height="200" rx="34" fill="url(#${g}f)"/>
      <g clip-path="url(#${g}c)"><rect x="14" y="10" width="72" height="200" fill="url(#${g}g)"/>
        ${[60, 110, 160].map((y) => `<path d="M14 ${y}h72" stroke="rgba(255,255,255,.10)" stroke-width="1" stroke-dasharray="3 4"/>`).join('')}</g>
      <rect x="14" y="10" width="72" height="200" rx="34" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
      ${heater != null ? `<path class="coil ${heater ? 'on' : ''}" d="M28 192c4-7 8 7 12 0s8 7 12 0 8 7 12 0 8 7 12 0" fill="none" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : ''}
    </svg>`;
    const compact = compactSize(size);
    const labels = pts.map((p) => `<button class="tank-lbl" data-open-sheet="${esc(p.id)}" style="${compact ? '' : `top:${(yOf(POS[p.k]) / 220) * 100}%;`}--c:${p.v == null ? '141,152,173' : tempRGB(p.v, lo, hi)}">
      <small>${p.label}</small><b>${deg(p.v)}</b></button>`).join('');
    const chips = [kwh != null ? `<span class="w-chip">${icon('bolt')}≈ ${fmtNum(kwh, kwh < 10 ? 1 : 0)} kWh</span>` : '',
      heater != null ? `<button class="w-chip ${heater ? 'hot' : ''}" data-open-sheet="${esc(w.heater)}">${icon('flame')}${esc(shortName(w.heater))} ${heater ? 'på' : 'av'}</button>` : ''].join('');
    return `${whead(w.title, 'tank', charge != null ? `<span class="w-big" title="Laddningsgrad">${charge}<small>%</small></span>` : '')}
      <div class="tank-body ${compact ? 'compact' : ''}"><div class="tank-fig">${svg}</div><div class="tank-lbls">${labels}</div></div>
      ${chips ? `<div class="w-chips">${chips}</div>` : ''}`;
  },

  // ------------------------------------------------ panna
  boiler(w, wid, size) {
    const max = numOr(w.max, 95);
    const t = num(w.temp), flue = num(w.flue);
    let burning = null;
    if (w.status && S.states[w.status]) burning = isOn(w.status) || ['on', 'heating', 'burning', 'eldar', 'drift'].includes(String(S.states[w.status].s).toLowerCase());
    else if (flue != null) burning = flue > 100;
    const tint = t == null ? '141,152,173' : tempRGB(t, 20, max);
    const g = `b${wid}`;
    const fig = `<svg class="boiler-svg ${burning ? 'burning' : ''}" viewBox="0 0 120 170" aria-hidden="true">
      <defs><linearGradient id="${g}b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2b3342"/><stop offset=".55" stop-color="#3a4456"/><stop offset="1" stop-color="#232a36"/></linearGradient>
        <radialGradient id="${g}w" cx=".5" cy=".75" r=".8"><stop offset="0" stop-color="${burning ? '#ffcf6b' : '#2a1d16'}"/><stop offset=".5" stop-color="${burning ? '#ff7a2a' : '#1a1411'}"/><stop offset="1" stop-color="${burning ? '#7a1d0c' : '#0e0c0b'}"/></radialGradient>
        <linearGradient id="${g}f" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff3b0"/><stop offset=".35" stop-color="#ffb43c"/><stop offset=".8" stop-color="#ff5a1f"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></linearGradient>
        <clipPath id="${g}c"><rect x="38" y="88" width="44" height="40" rx="7"/></clipPath></defs>
      <rect x="72" y="2" width="16" height="30" rx="3" fill="#3a4252"/><rect x="69" y="2" width="22" height="6" rx="2" fill="#485166"/>
      ${burning ? '<g class="smoke"><circle cx="80" cy="0" r="5"/><circle cx="86" cy="-8" r="7"/></g>' : ''}
      <rect x="12" y="26" width="96" height="136" rx="13" fill="url(#${g}b)" stroke="rgba(255,255,255,.14)"/>
      <rect x="26" y="38" width="68" height="24" rx="6" fill="#0b0f17" stroke="rgba(255,255,255,.08)"/>
      <text x="60" y="55" text-anchor="middle" class="boiler-disp" fill="rgb(${tint})">${t == null ? '––' : fmtNum(t, 0) + '°'}</text>
      <rect x="28" y="76" width="64" height="64" rx="10" fill="#141922" stroke="rgba(255,255,255,.16)"/>
      <rect x="38" y="88" width="44" height="40" rx="7" fill="url(#${g}w)"/>
      <g clip-path="url(#${g}c)">${burning ? `<g class="flames">
        <path class="fl f1" d="M48 130c-6-10 2-16 4-24 3 7 8 9 6 18-1 4-6 7-10 6z" fill="url(#${g}f)"/>
        <path class="fl f2" d="M58 132c-8-12 0-22 4-30 4 9 11 13 8 24-2 5-8 8-12 6z" fill="url(#${g}f)"/>
        <path class="fl f3" d="M68 131c-5-8 1-13 3-19 3 6 7 8 5 14-1 4-5 6-8 5z" fill="url(#${g}f)"/></g>`
        : '<g fill="#5a2a14" opacity=".9"><ellipse cx="52" cy="126" rx="7" ry="2.5"/><ellipse cx="66" cy="127" rx="8" ry="2.5"/></g>'}</g>
      <rect x="38" y="88" width="44" height="40" rx="7" fill="none" stroke="rgba(255,255,255,.2)"/>
      <circle cx="86" cy="108" r="3" fill="#5d6779"/><rect x="22" y="162" width="14" height="6" rx="2" fill="#2b3342"/><rect x="84" y="162" width="14" height="6" rx="2" fill="#2b3342"/>
    </svg>`;
    const row = (id, label, kind) => {
      if (!id) return '';
      const v = num(id);
      const isPct = kind === 'level' || unitOf(id) === '%';
      const bar = isPct && v != null ? `<i class="w-bar"><i style="width:${clamp(v, 0, 100)}%"></i></i>` : '';
      return `<button class="w-row" data-open-sheet="${esc(id)}"><span>${esc(label)}</span>${bar}<b>${isPct || unitOf(id) !== '°C' ? esc(valText(id)) : deg(v)}</b></button>`;
    };
    const dt = num(w.supply) != null && num(w.ret) != null ? num(w.supply) - num(w.ret) : null;
    const rows = [row(w.flue, 'Rökgas'), row(w.supply, 'Framledning'), row(w.ret, 'Retur'),
      dt != null ? `<div class="w-row"><span>Skillnad fram/retur</span><b>${fmtNum(dt, 1)}°</b></div>` : '',
      row(w.level, w.level ? shortName(w.level) : '', 'level'),
      ...(w.extra || []).map((id) => row(id, shortName(id)))].join('');
    const status = burning == null ? '' : `<span class="w-pill ${burning ? 'hot' : ''}">${icon('flame')}${burning ? 'Eldar' : 'Släckt'}</span>`;
    const pct = t == null ? 0 : clamp((t / max) * 100, 0, 100);
    const showFig = !['normal', 'small'].includes(size);
    return `${whead(w.title, showFig ? null : 'flame', status)}
      <div class="boiler-body ${showFig ? '' : 'nofig'}">${showFig ? `<div class="boiler-fig">${fig}</div>` : ''}
        <div class="boiler-info">
          <button class="w-temp" data-open-sheet="${esc(w.temp)}" style="--c:${tint}"><b>${t == null ? '–' : fmtNum(t, 1)}</b><small>°</small><span>Panntemperatur</span></button>
          <i class="w-bar temp" style="--c:${tint}"><i style="width:${pct}%"></i></i>
          ${rows ? `<div class="w-rows">${rows}</div>` : ''}
        </div></div>`;
  },

  // ------------------------------------------------ väder
  weather(w, wid, size) {
    const id = w.entity, s = S.states[id];
    if (!s) return `${whead(w.title, 'partcloud')}<p class="hint">Väderentiteten finns inte.</p>`;
    const a = s.a || {};
    const mode = WSTATE[wid]?.mode || w.mode || 'daily';
    const fc = getForecast(id, mode, wid);
    const count = { small: 3, normal: 4, wide: 7, tall: 7, big: 7, full: 12 }[size] || 6;
    const rowsLayout = ['tall', 'big'].includes(size);
    let list = '';
    if (fc.list) {
      const items = fc.list.slice(0, count);
      const today = new Date().toDateString();
      const label = (it) => {
        const d = new Date(it.datetime);
        if (mode === 'hourly') return `${String(d.getHours()).padStart(2, '0')}:00`;
        if (d.toDateString() === today) return 'Idag';
        const n = d.toLocaleDateString('sv-SE', { weekday: 'short' }).replace('.', '');
        return n.charAt(0).toUpperCase() + n.slice(1);
      };
      const temps = items.flatMap((it) => [it.temperature, it.templow]).filter((v) => Number.isFinite(v));
      const lo = Math.min(...temps), hi = Math.max(...temps);
      const precip = (it) => (it.precipitation >= 0.1 ? `<em>${fmtNum(it.precipitation, 1)} mm</em>` : '<em></em>');
      if (rowsLayout) {
        list = `<div class="fc-rows">${items.map((it) => {
          const tl = Number.isFinite(it.templow) ? it.templow : it.temperature;
          const x0 = ((tl - lo) / ((hi - lo) || 1)) * 100, x1 = ((it.temperature - lo) / ((hi - lo) || 1)) * 100;
          return `<div class="fc-row"><span class="fc-day">${label(it)}</span>${icon(WEATHER_ICON[it.condition] || 'cloud')}${precip(it)}
            <span class="fc-lo">${Number.isFinite(it.templow) ? fmtNum(it.templow, 0) + '°' : ''}</span>
            <i class="fc-range"><i style="left:${x0}%;width:${Math.max(4, x1 - x0)}%;--a:${tempRGB(tl, -15, 28)};--b:${tempRGB(it.temperature, -15, 28)}"></i></i>
            <span class="fc-hi">${fmtNum(it.temperature, 0)}°</span></div>`;
        }).join('')}</div>`;
      } else {
        list = `<div class="fc-cols">${items.map((it) => `<div class="fc-col"><span class="fc-day">${label(it)}</span>
          ${icon(WEATHER_ICON[it.condition] || 'cloud')}<b>${fmtNum(it.temperature, 0)}°</b>
          ${Number.isFinite(it.templow) ? `<small>${fmtNum(it.templow, 0)}°</small>` : ''}${precip(it)}</div>`).join('')}</div>`;
      }
    } else {
      list = `<p class="hint fc-wait">${fc.err ? esc(fc.err) : 'Hämtar prognos …'}</p>`;
    }
    const seg = `<div class="w-seg"><button class="${mode === 'daily' ? 'act' : ''}" data-wfc="daily">Dagar</button><button class="${mode === 'hourly' ? 'act' : ''}" data-wfc="hourly">Timmar</button></div>`;
    return `<div class="wx-now">
        <div class="wx-ic">${icon(WEATHER_ICON[s.s] || 'cloud')}</div>
        <div class="wx-main"><div class="wx-temp">${fmtNum(a.temperature, 1)}°</div>
          <div class="wx-cond">${esc(w.title ? `${w.title} · ` : '')}${esc(T.weather[s.s] || s.s)}</div>
          <div class="wx-more">${a.humidity != null ? `${fmtNum(a.humidity, 0)} % fukt` : ''}${a.wind_speed != null ? ` · ${fmtNum(a.wind_speed, 1)} ${esc(a.wind_speed_unit || 'm/s')}` : ''}</div></div>
        ${size === 'normal' || size === 'small' ? '' : seg}</div>
      ${list}`;
  },

  // ------------------------------------------------ kamera
  camera(w, wid) {
    const id = w.entity;
    if (!S.states[id]) return `${whead(w.title || 'Kamera', 'camera')}<p class="hint">Kameran finns inte.</p>`;
    const live = w.live !== false;
    const snap = `${BASE}api/camera/${encodeURIComponent(id)}?t=${Math.floor(Date.now() / 10000)}`;
    const src = live ? `${BASE}api/camera_stream/${encodeURIComponent(id)}` : snap;
    return `<img class="cam wcam" alt="" data-cam="${esc(id)}" data-stream="${live ? 1 : 0}" ${live ? '' : 'data-poll="10"'} src="${esc(src)}">
      <div class="cam-label">${icon('camera')}<span>${esc(w.title || nameOf(id))}</span></div>
      ${live ? '<span class="live-badge"><i></i>LIVE</span>' : ''}
      <button class="cam-open" data-open-sheet="${esc(id)}" aria-label="Öppna kameran"></button>`;
  },

  // ------------------------------------------------ energi
  energy(w) {
    const solar = num(w.solar), soc = num(w.battery);
    let bat = num(w.battery_power), grid = num(w.grid), house = num(w.house);
    if (bat != null && w.battery_sign === 'discharge') bat = -bat;      // + = laddar
    if (grid != null && w.grid_sign === 'export') grid = -grid;         // + = köper
    let houseCalc = false;
    if (house == null && (solar != null || grid != null || bat != null)) {
      house = (solar || 0) + (grid || 0) - (bat || 0); houseCalc = true;
    }
    const unit = (id) => unitOf(id) || 'kW';
    const pw = (v, id) => (v == null ? '' : withUnit(fmtNum(Math.abs(v)), unit(id)));
    const ACT = 0.005;
    const nodes = [];
    const lines = [];
    const node = (x, y, ic, cls, val, sub, id, anchor = 'middle', vx = x, vy = y + 31) => {
      nodes.push(`<g class="en-node ${cls}" ${id ? `data-open-sheet="${esc(id)}"` : ''}>
        <circle cx="${x}" cy="${y}" r="17"/><svg x="${x - 9}" y="${y - 9}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[ic]}</svg>
        <text x="${vx}" y="${vy}" text-anchor="${anchor}" class="en-val">${esc(val)}</text>${sub ? `<text x="${vx}" y="${vy + 11}" text-anchor="${anchor}" class="en-sub">${esc(sub)}</text>` : ''}</g>`);
    };
    const line = (x, y, toHub, on, cls) => {
      const [x1, y1, x2, y2] = toHub ? [x, y, 120, 75] : [120, 75, x, y];
      lines.push(`<path class="en-line ${cls} ${on ? 'on' : ''}" d="M${x1} ${y1}L${x2} ${y2}"/>`);
    };
    if (w.solar) { line(120, 22, true, solar > ACT, 'sol'); node(120, 22, 'sun', 'sol', pw(solar, w.solar), 'Sol', w.solar, 'start', 143, 20); }
    if (w.grid) {
      line(32, 75, grid >= 0, Math.abs(grid || 0) > ACT, 'grid');
      node(32, 75, 'plug', 'grid', pw(grid, w.grid), grid == null ? 'Elnät' : grid > ACT ? 'Köper' : grid < -ACT ? 'Säljer' : 'Elnät', w.grid);
    }
    if (w.battery || w.battery_power) {
      line(120, 128, (bat || 0) < 0, Math.abs(bat || 0) > ACT, 'bat');
      const sub = [soc != null ? `${fmtNum(soc, 0)} %` : '', bat == null ? '' : bat > ACT ? 'laddar' : bat < -ACT ? 'laddar ur' : 'vilar'].filter(Boolean).join(' · ');
      node(120, 128, 'battery', 'bat', bat != null ? pw(bat, w.battery_power) : soc != null ? `${fmtNum(soc, 0)} %` : '', bat != null ? sub : 'Batteri', w.battery_power || w.battery, 'start', 143, 126);
    }
    if (house != null) { line(208, 75, false, house > ACT, 'house'); node(208, 75, 'home', 'house', `${houseCalc ? '≈ ' : ''}${pw(house, w.house || w.solar || w.grid || w.battery_power)}`, 'Huset', w.house); }
    const svg = `<svg class="en-svg" viewBox="0 0 240 158" aria-hidden="false">${lines.join('')}<circle cx="120" cy="75" r="4.5" class="en-hub"/>${nodes.join('')}</svg>`;
    const modeSt = w.mode && S.states[w.mode];
    const mode = modeSt ? `<div class="en-mode">${icon('bolt')}<div><b>${esc(modeSt.a?.label || modeSt.s)}</b>${modeSt.a?.reason ? `<small>${esc(modeSt.a.reason)}</small>` : ''}</div></div>` : '';
    const price = w.price && S.states[w.price] ? `<button class="w-chip" data-open-sheet="${esc(w.price)}">${icon('chart')}${esc(valText(w.price))}</button>` : '';
    const link = w.link ? `<a class="w-chip link" href="${esc(w.link)}" target="_top">${icon('link')}Energistyrning</a>` : '';
    return `${whead(w.title, 'bolt', price)}${svg}${mode || link ? `<div class="en-foot">${mode}${link}</div>` : ''}`;
  },

  // ------------------------------------------------ egen grupp
  group(w, wid) {
    const ids = (w.entities || []).filter((id) => S.states[id]);
    const on = ids.filter(isOn);
    const items = ids.map((id) => `<button class="wg-item ${isOn(id) ? 'on' : ''} ${isUnav(id) ? 'unav' : ''}" data-group-item="${esc(id)}" style="--tint:${tintFor(id)}">
      ${icon(iconFor(id))}<span>${esc(shortName(id, w.title))}</span></button>`).join('');
    return `<div class="wg-head ${on.length ? 'on' : ''}"><span class="wg-ic">${icon(w.icon || 'layers')}</span>
        <div class="wg-text"><b>${esc(w.title || 'Grupp')}</b><small>${ids.length ? (on.length ? `${on.length} av ${ids.length} på` : 'Allt av') : 'Inga enheter'}</small></div>
        ${ids.length ? `<button class="wg-master ${on.length ? 'on' : ''}" data-group-toggle title="${on.length ? 'Stäng av alla' : 'Slå på alla'}">${icon('power')}</button>` : ''}</div>
      <div class="wg-items">${items}</div>`;
  },

  // ------------------------------------------------ mätare
  gauge(w) {
    const id = w.entity, v = num(id);
    const lo = numOr(w.min, 0), hi = Math.max(lo + 1e-9, numOr(w.max, 100));
    const f = v == null ? 0 : clamp((v - lo) / (hi - lo), 0, 1);
    const R = 44, C = 2 * Math.PI * R, arc = C * 0.75;
    const c = /°/.test(unitOf(id)) ? tempRGB(v ?? lo, lo, hi) : 'var(--accent)';
    return `<button class="gauge" data-open-sheet="${esc(id)}" style="--c:${c}">
      <svg viewBox="0 0 120 108" aria-hidden="true"><g transform="rotate(135 60 60)">
        <circle cx="60" cy="60" r="${R}" class="g-track" stroke-dasharray="${arc} ${C}"/>
        <circle cx="60" cy="60" r="${R}" class="g-val" stroke-dasharray="${arc * f} ${C}"/></g>
        <text x="60" y="64" text-anchor="middle" class="g-num">${v == null ? '–' : fmtNum(v)}</text>
        <text x="60" y="80" text-anchor="middle" class="g-unit">${esc(unitOf(id))}</text>
        <text x="20" y="104" text-anchor="middle" class="g-lim">${fmtNum(lo)}</text><text x="100" y="104" text-anchor="middle" class="g-lim">${fmtNum(hi)}</text></svg>
      <span class="g-name">${esc(w.title || nameOf(id))}</span></button>`;
  },

  // ------------------------------------------------ graf
  graph(w, wid) {
    const id = w.entity, hours = +w.hours || 24;
    const h = getHistory(id, hours, wid);
    let chart = `<p class="hint center">${h.err ? esc(h.err) : 'Hämtar historik …'}</p>`;
    if (h.points) chart = historySVG(id, h.points, hours).replaceAll('id="hg"', `id="hg${wid}"`).replaceAll('url(#hg)', `url(#hg${wid})`);
    return `${whead(w.title || nameOf(id), iconFor(id), `<button class="w-big sm" data-open-sheet="${esc(id)}">${esc(valText(id))}</button>`)}<div class="w-graph">${chart}</div>`;
  },

  // ------------------------------------------------ elpris
  price(w, wid, size) {
    const id = w.entity;
    const c = getPrices(id);
    const cur = S.states[id] ? `<button class="w-big sm" data-open-sheet="${esc(id)}">${esc(valText(id))}</button>` : '';
    const head = whead(w.title, 'chart', cur);
    if (!c.list) return `${head}<p class="hint fc-wait">${c.err ? esc(c.err) : 'Hämtar priser …'}</p>`;
    const now = Date.now() / 1000;
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const t0 = d0 / 1000, t1 = t0 + 86400;
    let list = c.list;
    if (w.range === 'today') list = list.filter((x) => x.s < t1);
    else if (w.range === 'future') list = list.filter((x) => x.e > now);
    else list = list.filter((x) => x.e > t0);
    if (!list.length) return `${head}<p class="hint">Inga priser att visa.</p>`;
    const vals = list.map((x) => x.p).sort((a, b) => a - b);
    const q = (f) => vals[Math.min(vals.length - 1, Math.floor(f * vals.length))];
    const lo = Math.min(0, vals[0]), hi = vals[vals.length - 1] || 1;
    const c1 = q(0.33), c2 = q(0.67);
    const colorOf = (p) => (p <= c1 ? '62,207,142' : p <= c2 ? '245,179,66' : '255,95,95');
    const unit = c.unit || unitOf(id);
    const pf = (p) => fmtNum(p, Math.abs(p) < 10 ? 2 : 0);
    const hh = (t) => fmtTime(new Date(t * 1000));
    const bars = list.map((x) => {
      const h = Math.max(3, ((x.p - lo) / ((hi - lo) || 1)) * 100);
      const isNow = x.s <= now && now < x.e, past = x.e <= now;
      const dayStart = x.s === t1 ? ' day' : '';
      return `<i class="${isNow ? 'now' : ''}${past ? ' past' : ''}${dayStart}" style="height:${h}%;--c:${colorOf(x.p)}" title="${hh(x.s)}: ${pf(x.p)} ${esc(unit)}"></i>`;
    }).join('');
    // axel: klockslag var sjätte timme
    const span = list[list.length - 1].e - list[0].s;
    const ticks = [];
    // klockslag var sjätte lokal timme (räknat från midnatt, så att sommartid blir rätt)
    for (let t = t0 - 86400; t < list[list.length - 1].e; t += 21600) {
      if (t < list[0].s) continue;
      const d = new Date(t * 1000);
      if (d.getHours() % 6) continue;
      const label = d.getHours() === 0 ? (t >= t1 ? 'Imorgon' : 'Idag') : String(d.getHours()).padStart(2, '0');
      ticks.push(`<span style="left:${((t - list[0].s) / span) * 100}%">${label}</span>`);
    }
    const nowPos = now >= list[0].s && now < list[list.length - 1].e ? `<b class="pr-now" style="left:${((now - list[0].s) / span) * 100}%"></b>` : '';
    // billigaste sammanhängande period framåt
    let cheap = '';
    const hours = +w.window || 0;
    if (hours) {
      const fut = c.list.filter((x) => x.e > now);
      const per = fut.length > 1 ? (fut[1].s - fut[0].s) : 3600;
      const n = Math.max(1, Math.round((hours * 3600) / per));
      let best = null;
      for (let i = 0; i + n <= fut.length; i++) {
        const avg = fut.slice(i, i + n).reduce((a, x) => a + x.p, 0) / n;
        if (!best || avg < best.avg) best = { i, avg };
      }
      if (best) {
        const a = fut[best.i], b = fut[best.i + n - 1];
        const day = a.s >= t1 ? 'imorgon ' : '';
        cheap = `<span class="w-chip good">${icon('clock')}Billigast ${hours} h: ${day}${hh(Math.max(a.s, now))}–${hh(b.e)} · ${pf(best.avg)}</span>`;
      }
    }
    const today = c.list.filter((x) => x.s >= t0 && x.s < t1);
    const avg = today.length ? today.reduce((a, x) => a + x.p, 0) / today.length : null;
    const min = list.reduce((a, x) => (x.p < a.p ? x : a)), max = list.reduce((a, x) => (x.p > a.p ? x : a));
    const stats = [`<span class="w-chip">${icon('down')}${pf(min.p)} kl ${hh(min.s)}</span>`, `<span class="w-chip">${icon('up')}${pf(max.p)} kl ${hh(max.s)}</span>`,
      avg != null && size !== 'normal' ? `<span class="w-chip">Snitt idag ${pf(avg)}</span>` : '', cheap].join('');
    return `${head}<div class="pr-chart"><div class="pr-bars">${bars}</div>${nowPos}</div><div class="pr-axis">${ticks.join('')}</div>
      <div class="w-chips">${stats}</div>`;
  },

  // ------------------------------------------------ pannrumsvy
  heatroom(w, wid) {
    const lo = numOr(w.min, 25), hi = Math.max(lo + 1, numOr(w.max, 85));
    const g = `h${wid}`;
    const bt = num(w.boiler_temp), sup = num(w.supply), ret = num(w.ret), inT = num(w.indoor);
    const pts = tankPoints(w, lo, hi);
    const top = pts.find((p) => p.k === 'top')?.v, bottom = pts.find((p) => p.k === 'bottom')?.v;
    let burning = null;
    if (w.boiler_status && S.states[w.boiler_status]) burning = isOn(w.boiler_status);
    const pumpOn = (id) => (id && S.states[id] ? isOn(id) : null);
    const cp = pumpOn(w.charge_pump), rp = pumpOn(w.rad_pump);
    const chargeFlow = cp ?? burning ?? false;
    const houseFlow = rp ?? (sup != null);
    const col = (t, fb) => (t == null ? fb : `rgb(${tempRGB(t, lo - 10, hi)})`);
    const hot = col(bt ?? top, '#ff7a3d'), cold = col(bottom, '#4f8cff');
    const supC = col(sup ?? top, '#ff9a3d'), retC = col(ret ?? bottom, '#4f8cff');
    const pipe = (d, c, on, cls = '') => `<path d="${d}" class="hr-pipe-bg"/><path d="${d}" class="hr-pipe ${on ? 'on' : ''} ${cls}" style="stroke:${c}"/>`;
    const pump = (x, y, on, id, label) => `<g class="hr-pump ${on ? 'on' : ''}" ${id ? `data-open-sheet="${esc(id)}"` : ''}>
      <circle cx="${x}" cy="${y}" r="10"/><g class="hr-rotor" style="transform-origin:${x}px ${y}px"><path d="M${x} ${y - 6}l5 9h-10z"/></g>
      <text x="${x}" y="${y + 22}" text-anchor="middle" class="hr-lbl">${esc(label)}</text></g>`;
    const tl = (x, y, t, anchor = 'middle', id = '') => (t == null ? '' : `<text x="${x}" y="${y}" text-anchor="${anchor}" class="hr-t" ${id ? `data-open-sheet="${esc(id)}"` : ''}>${fmtNum(t, 1)}°</text>`);
    const yOf = (pos) => 24 + 1.62 * pos; // tankens y för en position i %
    const svg = `<svg class="hr-svg" viewBox="0 0 380 230" aria-hidden="false">
      <defs><linearGradient id="${g}t" x1="0" y1="0" x2="0" y2="1">${tankStops(pts, lo, hi)}</linearGradient>
        <radialGradient id="${g}w" cx=".5" cy=".75" r=".8"><stop offset="0" stop-color="${burning ? '#ffcf6b' : '#2a1d16'}"/><stop offset=".55" stop-color="${burning ? '#ff7a2a' : '#1a1411'}"/><stop offset="1" stop-color="${burning ? '#7a1d0c' : '#0e0c0b'}"/></radialGradient>
        <linearGradient id="${g}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".25"/><stop offset=".25" stop-color="#fff" stop-opacity=".25"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient></defs>
      <!-- rör: panna ⇄ tank -->
      ${pipe('M92 66H128V40H166', hot, chargeFlow)}
      ${pipe('M166 190H128V178H92', cold, chargeFlow)}
      <!-- rör: tank ⇄ hus -->
      ${pipe('M234 40H300V88H318', supC, houseFlow)}
      ${pipe('M318 150H272V190H234', retC, houseFlow)}
      <!-- panna -->
      <g class="hr-boiler" ${w.boiler_temp ? `data-open-sheet="${esc(w.boiler_temp)}"` : ''}>
        <rect x="52" y="4" width="12" height="22" rx="2" fill="#3a4252"/>
        ${burning ? '<g class="smoke"><circle cx="58" cy="0" r="4"/><circle cx="63" cy="-7" r="6"/></g>' : ''}
        <rect x="14" y="22" width="80" height="186" rx="12" fill="url(#${g}s)" stroke="rgba(var(--ov),.16)"/>
        <rect x="14" y="22" width="80" height="186" rx="12" fill="#2f3747" opacity=".85"/>
        <rect x="24" y="34" width="60" height="22" rx="5" fill="#0b0f17"/>
        <text x="54" y="50" text-anchor="middle" class="hr-disp" fill="${bt == null ? '#8d98ad' : `rgb(${tempRGB(bt, 20, 95)})`}">${bt == null ? '––' : fmtNum(bt, 0) + '°'}</text>
        <rect x="26" y="104" width="56" height="58" rx="9" fill="#141922" stroke="rgba(255,255,255,.14)"/>
        <rect x="34" y="114" width="40" height="38" rx="6" fill="url(#${g}w)"/>
        ${burning ? `<g class="flames"><path class="fl f1" d="M44 152c-5-8 1-13 3-19 3 6 7 8 5 14-1 3-5 6-8 5z" fill="#ffb43c"/><path class="fl f2" d="M53 153c-6-10 0-17 3-24 3 7 9 10 6 19-1 4-6 6-9 5z" fill="#ff8a2a"/><path class="fl f3" d="M62 152c-4-7 1-11 3-16 2 5 6 7 4 12-1 3-4 5-7 4z" fill="#ffd06b"/></g>` : ''}
        <text x="54" y="226" text-anchor="middle" class="hr-lbl">${burning == null ? 'Panna' : burning ? 'Panna · eldar' : 'Panna · släckt'}</text>
      </g>
      <!-- tank -->
      <g class="hr-tank">
        <rect x="166" y="16" width="68" height="194" rx="30" fill="url(#${g}t)"/>
        <rect x="166" y="16" width="68" height="194" rx="30" fill="url(#${g}s)"/>
        <rect x="166" y="16" width="68" height="194" rx="30" fill="none" stroke="rgba(var(--ov),.3)" stroke-width="1.5"/>
        ${pts.map((p) => `<g data-open-sheet="${esc(p.id)}" class="hr-tank-t"><rect x="176" y="${yOf(p.pos) - 10}" width="48" height="20" rx="10" fill="rgba(0,0,0,.35)"/>
          <text x="200" y="${yOf(p.pos) + 4.5}" text-anchor="middle" class="hr-tt">${p.v == null ? '–' : fmtNum(p.v, 0) + '°'}</text></g>`).join('')}
        <text x="200" y="226" text-anchor="middle" class="hr-lbl">Ackumulatortank</text>
      </g>
      <!-- hus -->
      <g class="hr-house"><path d="M318 82l26-22 26 22v74h-52z" fill="rgba(var(--ov),.07)" stroke="rgba(var(--ov),.25)" stroke-width="1.5"/>
        ${inT == null ? `<path d="M330 104h28M330 116h28M330 128h28" stroke="${supC}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`
          : `<g class="hr-in" data-open-sheet="${esc(w.indoor)}"><title>Temperatur inne i huset</title><rect x="322" y="86" width="44" height="26" rx="8"/>
          <text x="344" y="104" text-anchor="middle">${fmtNum(inT, 1)}°</text></g>
          <path d="M332 124h24M332 134h24M332 144h24" stroke="${supC}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`}
        <text x="344" y="176" text-anchor="middle" class="hr-lbl">Huset</text>
        ${sup != null && ret != null ? `<g class="hr-dt" data-open-sheet="${esc(w.ret)}"><rect x="314" y="184" width="60" height="22" rx="11"/>
          <text x="344" y="199" text-anchor="middle">ΔT ${fmtNum(sup - ret, 1)}°</text><title>Skillnad mellan framledning och retur</title></g>` : ''}</g>
      ${tl(128, 32, bt ?? top, 'middle', w.boiler_temp)}${tl(110, 170, bottom)}
      ${tl(300, 32, sup, 'middle', w.supply)}${tl(272, 206, ret, 'middle', w.ret)}
      ${w.charge_pump ? pump(147, 190, cp, w.charge_pump, 'Laddpump') : ''}
      ${w.rad_pump ? pump(272, 150, rp, w.rad_pump, '') : ''}
    </svg>`;
    const pct = pts.length ? Math.round(clamp((pts.filter((p) => p.v != null).reduce((a, p) => a + p.v, 0) / (pts.filter((p) => p.v != null).length || 1) - lo) / (hi - lo), 0, 1) * 100) : null;
    const pill = burning == null ? '' : `<button class="w-pill ${burning ? 'hot' : ''}" data-open-sheet="${esc(w.boiler_status)}" title="Pannans läge">${icon('flame')}${burning ? 'Eldar' : 'Släckt'}</button>`;
    const charge = pct != null && pts.some((p) => p.v != null) ? `<span class="w-big" title="Tankens laddning">${pct}<small>%</small></span>` : '';
    return `${whead(w.title, 'flame', `${pill}${charge}`)}${svg}`;
  },

  // ------------------------------------------------ knappar
  buttons(w) {
    const list = (w.buttons || []).map(parseBtn).filter((b) => b.id);
    if (!list.length) return `${whead(w.title, 'sparkle')}<p class="hint">Inga knappar valda.</p>`;
    return `${whead(w.title, null)}<div class="sbtns">${list.map((b) => {
      const exists = !!S.states[b.id];
      const d = domainOf(b.id);
      const toggle = exists && !['scene', 'script', 'button', 'input_button'].includes(d);
      const on = toggle && isOn(b.id);
      return `<button class="sbtn ${on ? 'on' : ''} ${exists ? '' : 'unav'}" data-sbtn="${esc(b.id)}" style="--c:${BTN_COLORS[b.color]}">
        <span class="sbtn-ic">${icon(b.ic || defaultBtnIcon(b.id))}</span><b>${esc(exists ? shortName(b.id) : 'Saknas')}</b>
        ${toggle ? `<small>${esc(stateText(b.id))}</small>` : ''}</button>`;
    }).join('')}</div>`;
  },

  // ------------------------------------------------ klocka
  clock(w, wid, size) {
    const now = new Date();
    const date = now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
    const wid0 = modOn('weather') && S.model.weather[0];
    const wx = wid0 && S.states[wid0] && size !== 'normal'
      ? `<div class="clk-wx">${icon(WEATHER_ICON[S.states[wid0].s] || 'cloud')}<b>${fmtNum(S.states[wid0].a.temperature, 1)}°</b></div>` : '';
    return `<div class="clk"><div><div class="clk-time">${fmtTime(now)}</div>
      <div class="clk-date">${esc(date.charAt(0).toUpperCase() + date.slice(1))}</div>
      ${w.greeting !== false ? `<div class="clk-greet">${greeting()}</div>` : ''}</div>${wx}</div>`;
  },
};

// ---------------------------------------------------------------- prognos och historik (cache)
const WSTATE = {};
const FC = {};
function getForecast(eid, mode, wid) {
  const key = `${eid}|${mode}`;
  const c = FC[key] || (FC[key] = {});
  const stale = !c.t || Date.now() - c.t > (c.err ? 300e3 : 1800e3);
  if (stale && !c.loading) {
    c.loading = true;
    api(`api/forecast/${encodeURIComponent(eid)}?type=${mode}`)
      .then((r) => { c.list = r.forecast; c.err = r.forecast?.length ? null : 'Ingen prognos från väderentiteten.'; })
      .catch((e) => { c.err = e.message; })
      .finally(() => { c.t = Date.now(); c.loading = false; refreshWidgetsWhere((w) => w.type === 'weather' && w.entity === eid); if (W.type) renderWPreview(); });
  }
  return c;
}
const PRICES = {};
function getPrices(eid) {
  const c = PRICES[eid] || (PRICES[eid] = {});
  const hourChanged = c.t && new Date(c.t).getHours() !== new Date().getHours();
  if ((!c.t || hourChanged || Date.now() - c.t > (c.err ? 300e3 : 600e3)) && !c.loading) {
    c.loading = true;
    api(`api/prices/${encodeURIComponent(eid)}`)
      .then((r) => { c.list = r.prices; c.unit = r.unit; c.err = null; })
      .catch((e) => { c.err = e.message; })
      .finally(() => { c.t = Date.now(); c.loading = false; refreshWidgetsWhere((w) => w.type === 'price' && w.entity === eid); if (W.type) renderWPreview(); });
  }
  return c;
}
const HIST = {};
function getHistory(eid, hours, wid) {
  const key = `${eid}|${hours}`;
  const c = HIST[key] || (HIST[key] = {});
  if ((!c.t || Date.now() - c.t > 300e3) && !c.loading) {
    c.loading = true;
    api(`api/history/${encodeURIComponent(eid)}?hours=${hours}`)
      .then((r) => { c.points = r.points; c.err = null; })
      .catch((e) => { c.err = `Kunde inte hämta historik: ${e.message}`; })
      .finally(() => { c.t = Date.now(); c.loading = false; refreshWidgetsWhere((w) => w.type === 'graph' && w.entity === eid); if (W.type) renderWPreview(); });
  }
  return c;
}

// ---------------------------------------------------------------- uppdateringar
function refreshWidget(el) {
  if (!el?.isConnected || el.classList.contains('lifting')) return;
  el.outerHTML = widgetHTML(el.dataset.wid, { size: el.dataset.size || 'normal', sec: el.dataset.sec });
}
function refreshWidgetsWhere(fn) {
  $$('.widget[data-wid]').forEach((el) => { const w = widgets()[el.dataset.wid]; if (w && fn(w)) refreshWidget(el); });
}
const dirtyWidgets = new Set();
let widgetsQueued = false;
function widgetsOnState(id) {
  if (!S.wrefs?.has(id)) return;
  for (const [wid, w] of Object.entries(widgets())) if (w.type !== 'camera' && widgetRefs(w).includes(id)) dirtyWidgets.add(wid);
  if (widgetsQueued || !dirtyWidgets.size) return;
  widgetsQueued = true;
  requestAnimationFrame(() => {
    widgetsQueued = false;
    for (const wid of dirtyWidgets) $$(`.widget[data-wid="${CSS.escape(wid)}"]`).forEach(refreshWidget);
    dirtyWidgets.clear();
    if (W.type && $('#wPreview')) renderWPreview();
  });
}
function widgetsTick() {
  refreshWidgetsWhere((w) => w.type === 'clock' || w.type === 'price' || (w.type === 'weather' && Date.now() - (FC[`${w.entity}|${w.mode || 'daily'}`]?.t || 0) > 1800e3)
    || (w.type === 'graph' && Date.now() - (HIST[`${w.entity}|${+w.hours || 24}`]?.t || 0) > 300e3));
}

// kamerabilder: direktbild faller tillbaka på stillbilder om strömmen inte fungerar
function camSnap(img) { return `${BASE}api/camera/${encodeURIComponent(img.dataset.cam)}?t=${Date.now()}`; }
function setupCams() {
  document.addEventListener('error', (ev) => {
    const img = ev.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('wcam')) return;
    if (img.dataset.stream === '1') {
      img.dataset.stream = '0'; img.dataset.poll = '2';
      img.closest('.widget')?.querySelector('.live-badge')?.classList.add('slow');
      img.src = camSnap(img);
    }
  }, true);
  let n = 0;
  setInterval(() => {
    n += 1;
    $$('img.wcam[data-poll]').forEach((img) => {
      if (img.dataset.loading === '1' || n % Math.max(1, Math.round(+img.dataset.poll / 2)) !== 0) return;
      // ladda nästa bild i bakgrunden så att det inte blinkar
      const next = new Image();
      img.dataset.loading = '1';
      next.onload = () => { img.src = next.src; img.dataset.loading = '0'; };
      next.onerror = () => { img.dataset.loading = '0'; };
      next.src = camSnap(img);
    });
  }, 2000);
}

// ---------------------------------------------------------------- grupper
function groupToggle(w) {
  const ids = (w.entities || []).filter((id) => S.states[id] && !isUnav(id));
  const anyOn = ids.some(isOn);
  const byDomain = {};
  ids.forEach((id) => (byDomain[domainOf(id)] ||= []).push(id));
  for (const [d, list] of Object.entries(byDomain)) {
    if (d === 'cover') call('cover', anyOn ? 'close_cover' : 'open_cover', { entity_id: list });
    else if (d === 'lock') call('lock', 'lock', { entity_id: list });
    else call(d, anyOn ? 'turn_off' : 'turn_on', { entity_id: list });
  }
  toast(anyOn ? `${w.title || 'Gruppen'}: stänger av` : `${w.title || 'Gruppen'}: slår på`);
}

// ---------------------------------------------------------------- galleri och inställningsformulär
const W = { type: null, wid: null, cfg: {}, pid: null, sid: null, isNew: false };

function openPickerShell(html) {
  $('#picker').innerHTML = html;
  $('#pickerWrap').hidden = false;
  requestAnimationFrame(() => $('#pickerWrap').classList.add('open'));
}

function openWidgetGallery(pid, sid) {
  const p = findPage(pid), sec = p?.sections.find((s) => s.id === sid);
  if (!sec) return;
  Object.assign(W, { type: null, wid: null, cfg: {}, pid, sid, isNew: true });
  P.pid = pid; // så att Esc stänger
  const types = Object.entries(WTYPES).filter(([, t]) => modOn(t.module));
  const off = MODULES.filter((m) => !modOn(m.id));
  openPickerShell(`<div class="sheet-head"><div class="sheet-icon">${icon('widget')}</div>
      <div class="sheet-title"><h2>Lägg till widget</h2><p>${esc(p.title)}${sec.title ? ' › ' + esc(sec.title) : ''}</p></div>
      <button class="icon-btn" data-pclose title="Stäng">${icon('close')}</button></div>
    <div class="wgallery">${types.map(([k, t]) => `<button class="wg-card" data-wtype="${k}"><span class="wg-card-ic">${icon(t.icon)}</span>
      <b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join('')}</div>
    ${off.length ? `<p class="hint">Avstängda system: ${off.map((m) => esc(m.name)).join(', ')}. Slå på dem under <a href="#/installningar" data-pclose>Inställningar › Mina system</a>.</p>` : ''}
    <div class="pick-foot"><button class="btn" data-pclose>Avbryt</button></div>`);
}

function guessEntity(type, f) {
  if (f.def !== undefined && f.kind === 'any') return S.states[f.def] ? f.def : '';
  if (!f.guess) return '';
  const scope = WTYPES[type].guessScope;
  const cands = entityChoices(f.kind).filter((id) => {
    const hay = `${nameOf(id)} ${id}`;
    return f.guess.test(hay) && (!scope || f.kind !== 'temp' || scope.test(hay));
  });
  const used = new Set(Object.values(W.cfg).flat());
  return cands.find((id) => !used.has(id)) || '';
}

function openWidgetForm(type, wid) {
  const t = WTYPES[type];
  if (wid) {
    const w = widgets()[wid];
    Object.assign(W, { type, wid, cfg: JSON.parse(JSON.stringify(w)), isNew: false });
  } else {
    Object.assign(W, { type, wid: newId('w'), cfg: { title: t.title }, isNew: true });
    for (const f of t.fields) {
      const g = ['num', 'choice', 'bool', 'text', 'icon'].includes(f.kind) ? f.def : f.kind === 'sensors' || f.kind === 'controls' ? [] : guessEntity(type, f);
      if (g !== undefined) W.cfg[f.k] = g;
    }
    if (type === 'camera' && W.cfg.entity) W.cfg.title = '';
  }
  W.cfg.type = type;
  P.pid = W.pid || 'widget';
  renderWForm();
}

const KIND_TEST = {
  temp: (id) => ['sensor', 'number', 'input_number'].includes(domainOf(id)) && (S.states[id]?.a?.device_class === 'temperature' || /°/.test(unitOf(id))),
  sensor: (id) => ['sensor', 'number', 'input_number'].includes(domainOf(id)) && (num(id) != null || !!unitOf(id)),
  power: (id) => domainOf(id) === 'sensor' && (['power'].includes(S.states[id]?.a?.device_class) || /^(k|M)?W$/.test(unitOf(id))),
  percent: (id) => domainOf(id) === 'sensor' && unitOf(id) === '%',
  price: (id) => domainOf(id) === 'sensor' && /(kr|öre|sek|eur|€|\/kWh)/i.test(unitOf(id)),
  onoff: (id) => ['switch', 'input_boolean', 'binary_sensor', 'fan', 'light', 'climate', 'water_heater', 'sensor'].includes(domainOf(id)) && (domainOf(id) !== 'sensor' || num(id) == null),
  any: (id) => domainOf(id) === 'sensor',
  weather: (id) => domainOf(id) === 'weather',
  camera: (id) => domainOf(id) === 'camera',
  controls: (id) => ['light', 'switch', 'input_boolean', 'fan', 'humidifier', 'cover', 'media_player', 'lock'].includes(domainOf(id)),
};
KIND_TEST.sensors = KIND_TEST.sensor;
KIND_TEST.buttonable = (id) => ['scene', 'script', 'button', 'input_button', 'light', 'switch', 'input_boolean', 'fan', 'cover', 'media_player'].includes(domainOf(id));
KIND_TEST.all = () => true;

function entityChoices(kind) {
  const all = [...Object.keys(S.model.entities), ...S.model.weather];
  const test = KIND_TEST[kind] || (() => true);
  return all.filter((id) => S.states[id] && test(id));
}

function entitySelect(f, value, attrs) {
  const ids = entityChoices(f.kind);
  if (value && !ids.includes(value)) ids.unshift(value);
  const order = Object.fromEntries(S.model.areas.map((a, i) => [a.id, i]));
  const groups = {};
  for (const id of ids) {
    const area = S.model.entities[id]?.area || '';
    (groups[area] ||= []).push(id);
  }
  const keys = Object.keys(groups).sort((a, b) => (order[a] ?? 999) - (order[b] ?? 999));
  const opt = (id) => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(nameOf(id))}${S.states[id] ? ` – ${esc(valText(id))}` : ''}</option>`;
  return `<select ${attrs}><option value="">${f.req ? '— Välj —' : '— Ingen —'}</option>
    ${keys.map((k) => `<optgroup label="${esc(areaName(k) || 'Utan rum')}">${groups[k].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'sv')).map(opt).join('')}</optgroup>`).join('')}</select>`;
}

function fieldHTML(f) {
  const v = W.cfg[f.k];
  switch (f.kind) {
    case 'num':
      return `<label class="field"><span>${esc(f.label)}</span><input type="number" step="any" data-wf="${f.k}" data-num value="${v ?? ''}"></label>`;
    case 'text':
      return `<label class="field"><span>${esc(f.label)}</span><input data-wf="${f.k}" maxlength="255" value="${esc(v ?? '')}"></label>`;
    case 'bool':
      return `<label class="check"><input type="checkbox" data-wf="${f.k}" data-bool ${v !== false ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
    case 'choice':
      return `<div class="field"><span>${esc(f.label)}</span><div class="seg">${f.options.map(([o, l]) =>
        `<button class="seg-btn ${String(v) === String(o) ? 'act' : ''}" data-wf-choice="${f.k}" data-v="${esc(o)}">${esc(l)}</button>`).join('')}</div></div>`;
    case 'icon':
      return `<div class="field"><span>${esc(f.label)}</span><div class="icon-pick">${['layers', ...PAGE_ICONS].map((ic) =>
        `<button class="${v === ic ? 'act' : ''}" data-wf-icon="${ic}" title="${ic}">${icon(ic)}</button>`).join('')}</div></div>`;
    case 'buttonlist': {
      const list = (Array.isArray(v) ? v : []).map(parseBtn);
      return `<div class="field"><span>${esc(f.label)}</span>
        ${list.map((b, i) => `<div class="bl-row" style="--c:${BTN_COLORS[b.color]}"><span class="sbtn-ic">${icon(b.ic || defaultBtnIcon(b.id))}</span>
          <span class="bl-name">${esc(S.states[b.id] ? nameOf(b.id) : b.id)}</span>
          <select data-bl-icon="${i}" title="Ikon"><option value="">Standardikon</option>${BTN_ICONS.map((ic) => `<option value="${ic}" ${b.ic === ic ? 'selected' : ''}>${ic}</option>`).join('')}</select>
          <select data-bl-color="${i}" title="Färg">${Object.keys(BTN_COLORS).map((c) => `<option value="${c}" ${b.color === c ? 'selected' : ''}>${BTN_COLOR_NAMES[c]}</option>`).join('')}</select>
          <button class="icon-btn sm" data-bl-move="${i}" title="Flytta upp" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
          <button class="icon-btn sm" data-bl-del="${i}" title="Ta bort">${icon('close')}</button></div>`).join('')}
        ${entitySelect({ kind: 'buttonable', req: false }, '', 'data-bl-add').replace('— Ingen —', list.length ? '+ Lägg till fler knappar …' : '+ Lägg till knapp …')}</div>`;
    }
    case 'sensors': case 'controls': {
      const list = Array.isArray(v) ? v : [];
      return `<div class="field"><span>${esc(f.label)}</span>
        ${list.length ? `<div class="wf-list">${list.map((id) => `<span class="wf-item">${icon(S.states[id] ? iconFor(id) : 'button')}<span>${esc(nameOf(id))}</span>
          <button data-wf-del="${f.k}" data-v="${esc(id)}" title="Ta bort">${icon('close')}</button></span>`).join('')}</div>` : ''}
        ${entitySelect({ ...f, req: false }, '', `data-wf-add="${f.k}"`).replace('— Ingen —', list.length ? '+ Lägg till fler …' : '+ Lägg till …')}</div>`;
    }
    default:
      return `<label class="field"><span>${esc(f.label)}</span>${entitySelect(f, v || '', `data-wf="${f.k}"`)}</label>`;
  }
}

function renderWForm() {
  const t = WTYPES[W.type];
  const box = $('#picker .wform');
  const scroll = box ? box.scrollTop : 0;
  const sizeCls = WTYPES[W.type].size;
  openPickerShell(`<div class="sheet-head"><div class="sheet-icon">${icon(t.icon)}</div>
      <div class="sheet-title"><h2>${W.isNew ? `Ny widget: ${esc(t.name)}` : esc(W.cfg.title || t.name)}</h2><p>${W.isNew ? esc(t.desc) : 'Inställningar för widgeten'}</p></div>
      <button class="icon-btn" data-pclose title="Stäng">${icon('close')}</button></div>
    <div class="wform">
      <div class="wpreview grid page-grid" id="wPreview" data-size="${sizeCls}"></div>
      ${t.title !== undefined && W.type !== 'clock' ? `<label class="field"><span>Rubrik</span><input data-wf="title" maxlength="40" value="${esc(W.cfg.title || '')}" placeholder="${esc(t.name)}"></label>` : ''}
      ${t.fields.map(fieldHTML).join('')}
    </div>
    <div class="pick-foot">${W.isNew ? '' : `<button class="btn danger" data-wdelete>${icon('close')}<span>Ta bort</span></button><span class="grow"></span>`}
      <button class="btn" data-pclose>Avbryt</button><button class="btn primary" data-wsave>${W.isNew ? 'Lägg till' : 'Spara'}</button></div>`);
  renderWPreview();
  const nb = $('#picker .wform');
  if (nb) nb.scrollTop = scroll;
}

function renderWPreview() {
  const box = $('#wPreview');
  if (!box) return;
  const t = WTYPES[W.type];
  const size = W.isNew ? t.size : (findWidgetItem(W.wid)?.size || t.size);
  let inner;
  try { inner = WRENDER[W.type]({ ...W.cfg, type: W.type }, 'pv', size); } catch (e) { inner = '<p class="hint">Välj värden för att se en förhandsvisning.</p>'; }
  box.innerHTML = `<div class="tile widget w-${W.type} size-${size} preview">${inner}</div>`;
}

function findWidgetItem(wid) {
  for (const p of [...pages(), homePage()]) for (const s of p.sections) { const it = s.items.find((i) => i.id === `w:${wid}`); if (it) return it; }
  return null;
}

function saveWidget() {
  const t = WTYPES[W.type];
  const missing = t.fields.find((f) => f.req && (Array.isArray(W.cfg[f.k]) ? !W.cfg[f.k].length : !W.cfg[f.k]));
  if (missing) { toast(`Välj ${missing.label.toLowerCase()} först`, true); return; }
  const cfg = { ...W.cfg, type: W.type };
  const all = { ...widgets(), [W.wid]: cfg };
  if (W.isNew) {
    if (!findPage(W.pid)?.sections.some((s) => s.id === W.sid)) { toast('Sektionen finns inte längre', true); return; }
    savePrefs({ widgets: all });
    const wid = W.wid, sid = W.sid, size = t.size;
    editPage(W.pid, (p) => { p.sections.find((s) => s.id === sid).items.push({ id: `w:${wid}`, size }); });
    toast(`${t.name} tillagd`);
  } else {
    savePrefs({ widgets: all });
    toast('Widgeten är sparad');
  }
  W.type = null;
  closePicker();
}

function deleteWidget(wid) {
  if (!confirm('Ta bort widgeten?')) return;
  const list = clonePages();
  const home = JSON.parse(JSON.stringify(S.prefs.home || { sections: [], show: {} }));
  home.sections = home.sections || [];
  [...list, home].forEach((p) => p.sections.forEach((s) => { s.items = s.items.filter((i) => i.id !== `w:${wid}`); }));
  savePrefs({ pages: list, home, widgets: pruneWidgets(list, home.sections) || widgets() });
  W.type = null;
  closePicker();
}

/** Tar bort widgetinställningar som inte längre ligger på någon sida. */
function pruneWidgets(list, homeSections = S.prefs.home?.sections || []) {
  const used = new Set();
  [...list, { sections: homeSections }].forEach((p) => p.sections.forEach((s) => s.items.forEach((i) => { if (isWidgetItem(i.id)) used.add(i.id.slice(2)); })));
  const all = widgets();
  if (Object.keys(all).every((k) => used.has(k))) return null;
  return Object.fromEntries(Object.entries(all).filter(([k]) => used.has(k)));
}

// ---------------------------------------------------------------- inställningar: mina system
function settingsModulesHTML() {
  return `<section class="card settings">
    <h2>Mina system</h2>
    <p class="hint">Välj vilka system du har hemma. Widgets för avstängda system visas inte och går inte att lägga till.
      Widgets lägger du på dina egna sidor: öppna en sida, tryck på ${icon('pencil')} och välj <b>Lägg till widget</b>.</p>
    <div class="mod-list">${MODULES.map((m) => `<label class="mod ${modOn(m.id) ? 'on' : ''}">
      <span class="mod-ic">${icon(m.icon)}</span><span class="mod-text"><b>${esc(m.name)}</b><small>${esc(m.desc)}</small></span>
      <input type="checkbox" class="switch" data-module="${m.id}" ${modOn(m.id) ? 'checked' : ''}></label>`).join('')}</div>
  </section>`;
}

// ---------------------------------------------------------------- klick och ändringar
function widgetClick(t) {
  let b;
  if (t.closest('[data-pclose]') && W.type) W.type = null;
  if ((b = t.closest('[data-wgallery]'))) { openWidgetGallery(currentPageId(), b.dataset.wgallery); return true; }
  if ((b = t.closest('[data-wtype]'))) { openWidgetForm(b.dataset.wtype); return true; }
  if (t.closest('[data-wsave]')) { saveWidget(); return true; }
  if (t.closest('[data-wdelete]')) { deleteWidget(W.wid); return true; }
  if ((b = t.closest('[data-wf-choice]'))) {
    const v = b.dataset.v;
    W.cfg[b.dataset.wfChoice] = /^\d+$/.test(v) ? +v : v;
    renderWForm(); return true;
  }
  if ((b = t.closest('[data-wf-icon]'))) { W.cfg.icon = b.dataset.wfIcon; renderWForm(); return true; }
  if ((b = t.closest('[data-wf-del]'))) {
    W.cfg[b.dataset.wfDel] = (W.cfg[b.dataset.wfDel] || []).filter((x) => x !== b.dataset.v);
    renderWForm(); return true;
  }
  if ((b = t.closest('[data-bl-del]'))) { W.cfg.buttons.splice(+b.dataset.blDel, 1); renderWForm(); return true; }
  if ((b = t.closest('[data-bl-move]'))) {
    const i = +b.dataset.blMove, l = W.cfg.buttons;
    if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]];
    renderWForm(); return true;
  }
  if (t.closest('#wPreview')) return true;

  const el = t.closest('.widget[data-wid]');
  if (!el) return false;
  const wid = el.dataset.wid, w = widgets()[wid];
  if (!w) return false;
  if (S.edit) {
    if (t.closest('[data-tile-remove], [data-size-cycle]')) return false; // sköts av pages.js
    openWidgetForm(w.type, wid); return true;
  }
  if (t.closest('[data-open-sheet]')) return false;
  if ((b = t.closest('[data-wfc]'))) { (WSTATE[wid] ||= {}).mode = b.dataset.wfc; refreshWidget(el); return true; }
  if (t.closest('[data-group-toggle]')) { groupToggle(w); return true; }
  if ((b = t.closest('[data-sbtn]'))) {
    const id = b.dataset.sbtn, d = domainOf(id);
    if (!S.states[id]) return true;
    b.classList.add('busy'); setTimeout(() => b.classList.remove('busy'), 1200);
    if (PRIMARY.has(d)) primaryAction(id, null);
    else if (d === 'cover' || d === 'media_player') call(d, d === 'cover' ? 'toggle' : 'media_play_pause', { entity_id: id });
    else openSheet(id);
    return true;
  }
  if ((b = t.closest('[data-group-item]'))) {
    const id = b.dataset.groupItem, d = domainOf(id);
    if (PRIMARY.has(d)) primaryAction(id, b);
    else if (d === 'cover') call('cover', 'toggle', { entity_id: id });
    else openSheet(id);
    return true;
  }
  if (t.closest('a')) return false;
  return true; // klick på tom yta i widgeten gör inget
}

function setupWidgets() {
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset.module) {
      savePrefs({ modules: { ...(S.prefs.modules || {}), [el.dataset.module]: el.checked } });
      return;
    }
    if (!W.type) return;
    if (el.dataset.blAdd !== undefined) {
      if (el.value) W.cfg.buttons = [...(W.cfg.buttons || []), `${el.value}||amber`];
      renderWForm(); return;
    }
    if (el.dataset.blIcon !== undefined || el.dataset.blColor !== undefined) {
      const i = +(el.dataset.blIcon ?? el.dataset.blColor), b = parseBtn(W.cfg.buttons[i]);
      if (el.dataset.blIcon !== undefined) b.ic = el.value; else b.color = el.value;
      W.cfg.buttons[i] = `${b.id}|${b.ic}|${b.color}`;
      renderWForm(); return;
    }
    if (el.dataset.wfAdd) {
      if (el.value) W.cfg[el.dataset.wfAdd] = [...(W.cfg[el.dataset.wfAdd] || []), el.value].filter((x, i, a) => a.indexOf(x) === i);
      renderWForm(); return;
    }
    const k = el.dataset.wf;
    if (!k) return;
    if (el.dataset.bool !== undefined) W.cfg[k] = el.checked;
    else if (el.dataset.num !== undefined) W.cfg[k] = el.value === '' ? null : +el.value;
    else W.cfg[k] = el.value;
    renderWPreview();
  });
  document.addEventListener('input', (ev) => {
    if (W.type && ev.target.dataset?.wf === 'title') { W.cfg.title = ev.target.value; renderWPreview(); }
  });
  setupCams();
}
