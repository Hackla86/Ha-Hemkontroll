/* Påminnelser: regler som visas som ett band högst upp när de är uppfyllda (låg pelletsnivå, kall tank, öppen port …). */
'use strict';

const ALERT_OPS = {
  lt: 'är under', gt: 'är över', eq: 'är lika med', ne: 'är inte', on: 'är på / öppen', off: 'är av / stängd',
};
const alerts = () => S.prefs.alerts || [];
const alertSeen = {};   // regel-id -> när ett numeriskt villkor först blev uppfyllt (ms)
const DISMISSED = new Set(JSON.parse(sessionStorage.getItem('hk-dismissed') || '[]'));

function minutesOf(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
function inWindow(from, to) {
  if (!from || !to) return true;
  const d = new Date(), now = d.getHours() * 60 + d.getMinutes();
  const a = minutesOf(from), b = minutesOf(to);
  return a <= b ? now >= a && now < b : now >= a || now < b; // över midnatt, t.ex. 22:00–06:00
}

function batteryLow(threshold) {
  const ids = [...(S.extra || [])].filter((id) => S.states[id]?.a?.device_class === 'battery');
  return ids.filter((id) => {
    if (domainOf(id) === 'binary_sensor') return S.states[id].s === 'on';
    const v = num(id);
    return v != null && v < threshold;
  }).sort((a, b) => (num(a) ?? 0) - (num(b) ?? 0));
}

function unitText(id) { const u = unitOf(id); return u ? (u === '%' || u.startsWith('°') ? u : ` ${u}`) : ''; }

function alertText(a) {
  if (a.type === 'batteries') return `Batteri under ${fmtNum(numOr(a.value, 15))} %`;
  if (!a.entity) return 'Ny påminnelse';
  const name = nameOf(a.entity);
  if (a.op === 'on' || a.op === 'off') return `${name} ${a.op === 'on' ? 'är på/öppen' : 'är av/stängd'}`;
  const v = typeof a.value === 'number' ? `${fmtNum(a.value)}${unitText(a.entity)}` : `”${a.value ?? ''}”`;
  return `${name} ${ALERT_OPS[a.op]} ${v}`;
}

/** Returnerar {ids, title, detail} om regeln är uppfylld just nu, annars null. */
function evalAlert(a, ignoreDisabled = false) {
  if ((!a.enabled && !ignoreDisabled) || !inWindow(a.from, a.to)) return null;
  if (a.type === 'batteries') {
    const low = batteryLow(numOr(a.value, 15));
    if (!low.length) return null;
    const names = low.slice(0, 4).map((id) => `${nameOf(id)}${num(id) != null ? ` ${fmtNum(num(id), 0)} %` : ''}`);
    return { ids: low, title: a.text || (low.length === 1 ? 'Ett batteri är lågt' : `${low.length} batterier är låga`),
      detail: names.join(' · ') + (low.length > 4 ? ` · +${low.length - 4}` : '') };
  }
  const st0 = S.states[a.entity];
  if (!st0 || isUnav(a.entity)) return null;
  const v = num(a.entity), target = typeof a.value === 'number' ? a.value : parseFloat(a.value);
  let ok;
  switch (a.op) {
    case 'lt': ok = v != null && v < target; break;
    case 'gt': ok = v != null && v > target; break;
    case 'eq': ok = String(st0.s) === String(a.value) || (v != null && v === target); break;
    case 'ne': ok = String(st0.s) !== String(a.value) && !(v != null && v === target); break;
    case 'on': ok = isOn(a.entity) || ['on', 'open', 'unlocked', 'home'].includes(st0.s); break;
    case 'off': ok = !isOn(a.entity) && !['on', 'open', 'unlocked'].includes(st0.s); break;
    default: ok = false;
  }
  if (!ok) { delete alertSeen[a.id]; return null; }
  if (a.minutes) {
    // på/av/lika med: räkna från senaste ändringen; tal: från när villkoret först blev sant
    const since = ['on', 'off', 'eq', 'ne'].includes(a.op) && st0.lc ? new Date(st0.lc).getTime() : (alertSeen[a.id] ||= Date.now());
    if (Date.now() - since < a.minutes * 60000) return null;
  }
  return { ids: [a.entity], title: a.text || alertText(a), detail: `${nameOf(a.entity)}: ${valText(a.entity)}${st0.lc ? ` · ändrad ${fmtRel(st0.lc)}` : ''}` };
}

LIVE.alerts = () => {
  if (!S.model) return '';
  const out = [];
  for (const a of alerts()) {
    const r = evalAlert(a);
    if (!r) continue;
    const key = `${a.id}|${r.ids.map((id) => S.states[id]?.lc || '').join(',')}`;
    if (DISMISSED.has(key)) continue;
    out.push(`<div class="alert ${a.level}">
      <span class="alert-ic">${icon(a.type === 'batteries' ? 'battery' : a.level === 'info' ? 'bell' : 'warn')}</span>
      <button class="alert-text" data-open-sheet="${esc(r.ids[0])}"><b>${esc(r.title)}</b><small>${esc(r.detail)}</small></button>
      <button class="alert-x" data-alert-dismiss="${esc(key)}" title="Dölj tills vidare">${icon('close')}</button></div>`);
  }
  return out.join('');
};

// ---------------------------------------------------------------- inställningar
const ALERT_TEMPLATES = [
  { name: 'Låg pelletsnivå', make: () => ({ text: 'Fyll på pellets', op: 'lt', value: 20, guess: ['sensor', /(pellets|bränsle|bransle|fuel)/i] }) },
  { name: 'Kall ackumulatortank', make: () => ({ text: 'Tanken börjar bli kall – dags att elda', op: 'lt', value: 45, guess: ['temp', /(ack|tank|buffert|accu).*(topp|top|övre)/i] }) },
  { name: 'Garageporten öppen på kvällen', make: () => ({ text: 'Garageporten står öppen', op: 'on', minutes: 5, from: '22:00', to: '06:00', guess: ['all', /(garage)/i, ['cover', 'binary_sensor']] }) },
  { name: 'Dörr öppen länge', make: () => ({ text: '', op: 'on', minutes: 10, guess: ['all', /(dörr|dorr|door)/i, ['binary_sensor']] }) },
  { name: 'Låga batterier', make: () => ({ type: 'batteries', text: '', value: 15, level: 'info' }) },
];

function settingsAlertsHTML() {
  const list = alerts();
  return `<section class="card settings">
    <h2>Påminnelser</h2>
    <p class="hint">Visas som ett band högst upp när villkoret är uppfyllt, till exempel låg pelletsnivå eller en port som står öppen.</p>
    ${list.length ? `<ul class="alert-list">${list.map((a) => {
      const r = evalAlert(a, true);
      return `<li><span class="al-dot ${r ? 'act' : ''} ${a.level}" title="${r ? 'Uppfylld just nu' : 'Inte uppfylld'}"></span>
        <button class="al-text" data-alert-edit="${esc(a.id)}"><b>${esc(a.text || alertText(a))}</b>
        <small>${esc([a.type === 'batteries' ? 'Alla batterier' : alertText(a), a.minutes ? `i ${a.minutes} min` : '', a.from && a.to ? `${a.from}–${a.to}` : ''].filter(Boolean).join(' · '))}</small></button>
        <input type="checkbox" class="switch" data-alert-toggle="${esc(a.id)}" ${a.enabled ? 'checked' : ''} title="På/av"></li>`;
    }).join('')}</ul>` : '<p class="hint">Inga påminnelser än.</p>'}
    <div class="row wrap"><button class="btn" data-alert-new>${icon('plus')}<span>Ny påminnelse</span></button></div>
    <p class="hint">Förslag:</p>
    <div class="chips">${ALERT_TEMPLATES.map((t, i) => `<button class="chip" data-alert-tpl="${i}">${icon('plus')}<span>${esc(t.name)}</span></button>`).join('')}</div>
  </section>`;
}

// ---------------------------------------------------------------- formulär
const AF = { a: null, isNew: false };

function openAlertForm(a, isNew) {
  AF.a = JSON.parse(JSON.stringify(a));
  AF.isNew = isNew;
  P.pid = 'alert';
  renderAlertForm();
}

function newAlert(tpl) {
  const base = { id: newId('a'), type: 'compare', entity: '', op: 'lt', value: 0, minutes: 0, from: '', to: '', text: '', level: 'warn', enabled: true };
  if (tpl) {
    const t = tpl.make();
    if (t.guess) {
      const [kind, re, domains] = t.guess;
      base.entity = entityChoices(kind).find((id) => re.test(`${nameOf(id)} ${id}`) && (!domains || domains.includes(domainOf(id)))) || '';
      delete t.guess;
    }
    Object.assign(base, t);
  }
  openAlertForm(base, true);
}

function renderAlertForm() {
  const a = AF.a;
  const r = evalAlert({ ...a, enabled: true });
  const numeric = a.entity && num(a.entity) != null;
  const box = $('#picker .wform');
  const scroll = box ? box.scrollTop : 0;
  const ops = ['lt', 'gt', 'eq', 'ne', 'on', 'off'];
  openPickerShell(`<div class="sheet-head"><div class="sheet-icon">${icon('bell')}</div>
      <div class="sheet-title"><h2>${AF.isNew ? 'Ny påminnelse' : 'Påminnelse'}</h2><p>Visas högst upp när villkoret är uppfyllt</p></div>
      <button class="icon-btn" data-pclose title="Stäng">${icon('close')}</button></div>
    <div class="wform">
      <div class="al-preview ${r ? 'act' : ''}">${r ? `${icon('warn')}<span><b>Uppfylld just nu:</b> ${esc(r.title)}</span>` : `${icon('check')}<span>Inte uppfylld just nu</span>`}</div>
      <div class="field"><span>Typ</span><div class="seg">
        <button class="seg-btn ${a.type === 'compare' ? 'act' : ''}" data-af-set="type" data-v="compare">En enhet</button>
        <button class="seg-btn ${a.type === 'batteries' ? 'act' : ''}" data-af-set="type" data-v="batteries">Låga batterier</button></div></div>
      ${a.type === 'compare' ? `
        <label class="field"><span>Enhet eller sensor</span>${entitySelect({ kind: 'all', req: true }, a.entity, 'data-af="entity"')}</label>
        <div class="field"><span>Villkor</span><div class="seg">${ops.map((o) => `<button class="seg-btn ${a.op === o ? 'act' : ''}" data-af-set="op" data-v="${o}">${ALERT_OPS[o]}</button>`).join('')}</div></div>
        ${['on', 'off'].includes(a.op) ? '' : `<label class="field"><span>Värde${a.entity ? ` (nu: ${esc(valText(a.entity))})` : ''}</span>
          <input data-af="value" ${numeric ? 'type="number" step="any" data-num' : ''} value="${esc(a.value ?? '')}"></label>`}`
      : `<label class="field"><span>Gräns i procent</span><input type="number" data-af="value" data-num min="1" max="100" value="${esc(a.value ?? 15)}"></label>
         <p class="hint">Hittar alla batterinivåer i Home Assistant, även de som annars är dolda som diagnostik.</p>`}
      <label class="field"><span>Text i bandet (tom = skapas automatiskt)</span><input data-af="text" maxlength="80" value="${esc(a.text || '')}" placeholder="${esc(alertText(a))}"></label>
      ${a.type === 'compare' ? `<label class="field"><span>Bara om det varat i minst (minuter, 0 = direkt)</span><input type="number" min="0" data-af="minutes" data-num value="${a.minutes || 0}"></label>` : ''}
      <div class="field"><span>Bara mellan klockslagen (valfritt)</span><div class="row">
        <input type="time" data-af="from" value="${esc(a.from || '')}"><span class="muted">–</span><input type="time" data-af="to" value="${esc(a.to || '')}"></div></div>
      <div class="field"><span>Nivå</span><div class="seg">
        <button class="seg-btn ${a.level === 'warn' ? 'act' : ''}" data-af-set="level" data-v="warn">Varning</button>
        <button class="seg-btn ${a.level === 'info' ? 'act' : ''}" data-af-set="level" data-v="info">Information</button></div></div>
    </div>
    <div class="pick-foot">${AF.isNew ? '' : `<button class="btn danger" data-alert-delete>${icon('close')}<span>Ta bort</span></button><span class="grow"></span>`}
      <button class="btn" data-pclose>Avbryt</button><button class="btn primary" data-alert-save>${AF.isNew ? 'Lägg till' : 'Spara'}</button></div>`);
  const nb = $('#picker .wform');
  if (nb) nb.scrollTop = scroll;
}

function saveAlert() {
  const a = AF.a;
  if (a.type === 'compare' && !a.entity) { toast('Välj en enhet eller sensor', true); return; }
  if (a.type === 'compare' && !['on', 'off'].includes(a.op) && (a.value === '' || a.value == null)) { toast('Ange ett värde', true); return; }
  if (!!a.from !== !!a.to) { toast('Ange både start- och sluttid, eller ingen', true); return; }
  const list = alerts().filter((x) => x.id !== a.id);
  const i = alerts().findIndex((x) => x.id === a.id);
  list.splice(i < 0 ? list.length : i, 0, a);
  savePrefs({ alerts: list });
  AF.a = null;
  closePicker();
  toast(AF.isNew ? 'Påminnelsen är tillagd' : 'Påminnelsen är sparad');
}

function alertClick(t) {
  let b;
  if (t.closest('[data-pclose]') && AF.a) AF.a = null;
  if ((b = t.closest('[data-alert-dismiss]'))) {
    DISMISSED.add(b.dataset.alertDismiss);
    sessionStorage.setItem('hk-dismissed', JSON.stringify([...DISMISSED].slice(-100)));
    $('#alerts').innerHTML = LIVE.alerts();
    return true;
  }
  if (t.closest('[data-alert-new]')) { newAlert(); return true; }
  if ((b = t.closest('[data-alert-tpl]'))) { newAlert(ALERT_TEMPLATES[+b.dataset.alertTpl]); return true; }
  if ((b = t.closest('[data-alert-edit]'))) { const a = alerts().find((x) => x.id === b.dataset.alertEdit); if (a) openAlertForm(a, false); return true; }
  if (!AF.a) return false;
  if ((b = t.closest('[data-af-set]'))) { AF.a[b.dataset.afSet] = b.dataset.v; if (b.dataset.afSet === 'type' && b.dataset.v === 'batteries') AF.a.value = 15; renderAlertForm(); return true; }
  if (t.closest('[data-alert-save]')) { saveAlert(); return true; }
  if (t.closest('[data-alert-delete]')) {
    if (confirm('Ta bort påminnelsen?')) { savePrefs({ alerts: alerts().filter((x) => x.id !== AF.a.id) }); AF.a = null; closePicker(); }
    return true;
  }
  return false;
}

function setupAlerts() {
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset.alertToggle) {
      savePrefs({ alerts: alerts().map((a) => (a.id === el.dataset.alertToggle ? { ...a, enabled: el.checked } : a)) });
      return;
    }
    const k = el.dataset.af;
    if (!k || !AF.a) return;
    if (el.dataset.num !== undefined) AF.a[k] = el.value === '' ? null : +el.value;
    else AF.a[k] = el.value;
    if (k === 'entity' && AF.a.entity) {
      // föreslå ett rimligt villkor för enhetstypen
      const d = domainOf(AF.a.entity), n = num(AF.a.entity);
      if (n == null && ['lt', 'gt'].includes(AF.a.op)) AF.a.op = ['binary_sensor', 'cover', 'lock', 'light', 'switch', 'input_boolean'].includes(d) ? 'on' : 'eq';
      if (n != null && ['on', 'off'].includes(AF.a.op)) { AF.a.op = 'lt'; AF.a.value = Math.round(n); }
      if (AF.a.op === 'eq' && (AF.a.value === 0 || AF.a.value == null)) AF.a.value = S.states[AF.a.entity]?.s ?? '';
    }
    renderAlertForm();
  });
}
