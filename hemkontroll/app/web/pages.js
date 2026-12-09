/* Egna sidor: användaren bygger sin egen panel med sektioner, valda enheter och rumskort. */
'use strict';

const SIZE_ORDER = ['normal', 'wide', 'big', 'small'];
const SIZE_NAMES = { small: 'Liten', normal: 'Normal', wide: 'Bred', big: 'Stor', tall: 'Hög', full: 'Hel rad' };
const PAGE_ICONS = ['grid', 'home', 'star', 'sofa', 'bed', 'kitchen', 'bath', 'desk', 'teddy', 'tree', 'garage', 'bulb',
  'thermo', 'speaker', 'tv', 'bolt', 'shield', 'camera', 'sparkle', 'sun', 'moon', 'robot', 'car', 'dining'];

const newId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pages = () => S.prefs.pages || [];
const HOME_ID = 'home';
function homePage() { return { id: HOME_ID, title: 'Översikt', icon: 'home', sections: S.prefs.home?.sections || [] }; }
const findPage = (pid) => (pid === HOME_ID ? homePage() : pages().find((p) => p.id === pid));
const clonePages = () => JSON.parse(JSON.stringify(pages()));

function savePages(list, extra = {}) {
  const pruned = pruneWidgets(list);
  return savePrefs({ pages: list, ...(pruned ? { widgets: pruned } : {}), ...extra });
}

function editPage(pid, fn) {
  if (pid === HOME_ID) {
    const home = JSON.parse(JSON.stringify(S.prefs.home || {}));
    const p = { id: HOME_ID, sections: home.sections || [] };
    fn(p, null);
    home.sections = p.sections;
    home.show = home.show || {};
    const pruned = pruneWidgets(pages(), home.sections);
    savePrefs({ home, ...(pruned ? { widgets: pruned } : {}) });
    return;
  }
  const list = clonePages();
  const p = list.find((x) => x.id === pid);
  if (!p) return;
  fn(p, list);
  savePages(list);
}

function newPage(withEntity) {
  const pid = newId('p');
  const sec = { id: newId('s'), title: withEntity ? 'Mina enheter' : '', kind: 'entities', items: withEntity ? [{ id: withEntity, size: 'normal' }] : [] };
  const n = pages().length + 1;
  savePages([...clonePages(), { id: pid, title: n === 1 ? 'Min panel' : `Min sida ${n}`, icon: 'grid', sections: [sec] }]);
  S.edit = true;
  closeSheet();
  location.hash = `#/sida/${pid}`;
  toast('Ny sida skapad – ge den ett namn och lägg till enheter');
}

// ---------------------------------------------------------------- visning
function viewPage(pid) {
  const p = findPage(pid);
  if (!p) return { title: 'Sidan finns inte', html: '<p class="empty big">Sidan finns inte längre.</p>' };
  const startPage = S.prefs.start_page === p.id;
  let html = '';
  if (S.edit) {
    html += `<section class="card page-editor">
      <label class="field"><span>Sidans namn</span><input data-page-title="${esc(p.id)}" maxlength="40" value="${esc(p.title)}"></label>
      <div class="field"><span>Ikon i menyn</span><div class="icon-pick">${PAGE_ICONS.map((ic) =>
        `<button class="${p.icon === ic ? 'act' : ''}" data-page-icon="${ic}" title="${ic}">${icon(ic)}</button>`).join('')}</div></div>
      <div class="row wrap">
        <button class="btn ${startPage ? 'act' : ''}" data-page-start="${esc(p.id)}">${icon('home')}<span>${startPage ? 'Är startsida' : 'Gör till startsida'}</span></button>
        <button class="btn danger" data-page-delete="${esc(p.id)}">${icon('close')}<span>Ta bort sidan</span></button>
      </div>
    </section>`;
  }
  p.sections.forEach((sec, i) => { html += sectionHTML(p, sec, i); });
  if (S.edit) {
    html += `<div class="add-sec">
      <button class="add-big" data-sec-add="entities">${icon('plus')}<span>Ny sektion med enheter</span></button>
      <button class="add-big" data-sec-add="rooms">${icon('home')}<span>Ny sektion med rum</span></button>
    </div>`;
  } else if (!p.sections.some((s) => s.items.length)) {
    html += `<p class="empty big">Sidan är tom.<br>Tryck på ${icon('pencil')} uppe till höger för att lägga till enheter och widgets.</p>`;
  }
  return { title: p.title, html };
}

function sectionHTML(p, sec, i) {
  const n = p.sections.length;
  const head = S.edit
    ? `<div class="sec-head editing">
        <input class="sec-title" data-sec-title="${esc(sec.id)}" maxlength="40" placeholder="Namn på sektionen (valfritt)" value="${esc(sec.title)}">
        <div class="sec-tools">
          <button class="icon-btn sm" data-sec-move="-1" data-sec="${esc(sec.id)}" ${i === 0 ? 'disabled' : ''} title="Flytta upp">${icon('up')}</button>
          <button class="icon-btn sm" data-sec-move="1" data-sec="${esc(sec.id)}" ${i === n - 1 ? 'disabled' : ''} title="Flytta ner">${icon('down')}</button>
          <button class="icon-btn sm" data-sec-delete="${esc(sec.id)}" title="Ta bort sektionen">${icon('close')}</button>
        </div></div>`
    : sec.title ? `<div class="sec-head"><h2>${esc(sec.title)}</h2></div>` : '';
  let body;
  if (sec.kind === 'rooms') {
    const rooms = sec.items.map((it) => S.areaMap[it.id]).filter(Boolean);
    body = `<div class="rooms">${rooms.map((a) => S.edit
      ? `<div class="room-edit">${roomCard(a)}<button class="room-remove" data-room-remove="${esc(a.id)}" data-sec="${esc(sec.id)}" title="Ta bort">${icon('close')}</button></div>`
      : roomCard(a)).join('')}
      ${S.edit ? `<button class="add-tile room-add" data-pick-open="${esc(sec.id)}">${icon('plus')}<span>Lägg till rum</span></button>` : ''}</div>`;
  } else {
    const tiles = sec.items.map((it) => {
      if (isWidgetItem(it.id)) return widgetHTML(it.id.slice(2), { size: it.size, sec: sec.id });
      if (S.model.entities[it.id]) return tileHTML(it.id, { size: it.size, sec: sec.id });
      return S.edit ? `<div class="tile missing size-${it.size}" data-eid="${esc(it.id)}" data-sec="${esc(sec.id)}" data-size="${it.size}">
        <div class="tile-text"><div class="tile-name">Saknas</div><div class="tile-state">${esc(it.id)}</div></div>
        <div class="tile-edit"><button data-tile-remove title="Ta bort">${icon('close')}</button></div></div>` : '';
    }).join('');
    const add = S.edit ? `<div class="add-tiles"><button class="add-tile" data-pick-open="${esc(sec.id)}">${icon('plus')}<span>Lägg till enheter</span></button>
      <button class="add-tile" data-wgallery="${esc(sec.id)}">${icon('widget')}<span>Lägg till widget</span></button></div>` : '';
    body = `<div class="grid page-grid" data-sec="${esc(sec.id)}">${tiles}${add}</div>`;
  }
  if (!S.edit && !sec.items.length) return '';
  return `<section class="psec" data-psec="${esc(sec.id)}">${head}${body}</section>`;
}

function pageTileEdit(id, opts) {
  return `<div class="tile-edit">
    <button class="size-btn" data-size-cycle title="Ändra storlek">${SIZE_NAMES[opts.size || 'normal']}</button>
    <button data-tile-remove title="Ta bort från sidan">${icon('close')}</button></div>`;
}

// ---------------------------------------------------------------- väljare (lägg till enheter/rum)
const P = { pid: null, sid: null, kind: 'entities', sel: new Set(), q: '', filter: 'all' };

function openPicker(pid, sid) {
  const p = findPage(pid), sec = p?.sections.find((s) => s.id === sid);
  if (!sec) return;
  Object.assign(P, { pid, sid, kind: sec.kind, sel: new Set(sec.items.map((i) => i.id)), q: '', filter: 'all' });
  const rooms = sec.kind === 'rooms';
  $('#picker').innerHTML = `
    <div class="sheet-head"><div class="sheet-icon">${icon(rooms ? 'home' : 'plus')}</div>
      <div class="sheet-title"><h2>${rooms ? 'Välj rum' : 'Välj enheter'}</h2><p>${esc(p.title)}${sec.title ? ' › ' + esc(sec.title) : ''}</p></div>
      <button class="icon-btn" data-pclose title="Stäng">${icon('close')}</button></div>
    ${rooms ? '' : `<label class="search pick-search">${icon('search')}<input id="pickSearch" type="search" placeholder="Sök …" autocomplete="off"></label>
    <div class="pick-filters">${pickFilters()}</div>`}
    <div id="pickList" class="pick-list"></div>
    <div class="pick-foot"><button class="btn" data-pclose>Avbryt</button><button class="btn primary" data-pdone>Klar</button></div>`;
  renderPickList();
  $('#pickerWrap').hidden = false;
  requestAnimationFrame(() => { $('#pickerWrap').classList.add('open'); $('#pickSearch')?.focus(); });
}

function closePicker() {
  const w = $('#pickerWrap');
  w.classList.remove('open');
  setTimeout(() => { w.hidden = true; $('#picker').innerHTML = ''; }, 200);
  P.pid = null;
}

function pickFilters() {
  const chip = (f, label) => `<button class="chip ${P.filter === f ? 'act' : ''}" data-pfilter="${esc(f)}">${esc(label)}</button>`;
  return chip('all', 'Alla') + chip('sel', 'Valda') + S.model.categories.map((c) => chip('c:' + c.id, c.name)).join('')
    + S.model.areas.map((a) => chip('a:' + a.id, a.name)).join('') + chip('a:', 'Utan rum');
}

function renderPickList() {
  const box = $('#pickList');
  if (!box) return;
  if (P.kind === 'rooms') {
    box.innerHTML = S.model.areas.map((a) => `<button class="pick-row ${P.sel.has(a.id) ? 'act' : ''}" data-pick="${esc(a.id)}">
      <span class="pick-icon">${icon(roomIcon(a))}</span><span class="pick-text"><b>${esc(a.name)}</b><small>${esc(floorOf(a.id)?.name || '')}</small></span>
      <span class="pick-check">${icon('check')}</span></button>`).join('') || '<p class="hint center">Inga rum i Home Assistant.</p>';
  } else {
    const words = P.q.toLowerCase().split(/\s+/).filter(Boolean);
    const ids = entitiesWhere((e, id) => {
      if (P.filter === 'sel' && !P.sel.has(id)) return false;
      if (P.filter.startsWith('c:') && e.category !== P.filter.slice(2)) return false;
      if (P.filter.startsWith('a:') && (e.area || '') !== P.filter.slice(2)) return false;
      const hay = `${displayName(id)} ${id} ${areaName(e.area)} ${e.device || ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    // sortera per rum så att listan blir lätt att skanna
    const order = Object.fromEntries(S.model.areas.map((a, i) => [a.id, i]));
    ids.sort((a, b) => (order[ent(a).area] ?? 999) - (order[ent(b).area] ?? 999));
    box.innerHTML = ids.slice(0, 400).map((id) => `<button class="pick-row ${P.sel.has(id) ? 'act' : ''}" data-pick="${esc(id)}" style="--tint:${tintFor(id)}">
      <span class="pick-icon ${isOn(id) ? 'on' : ''}">${icon(iconFor(id))}</span>
      <span class="pick-text"><b>${esc(displayName(id))}</b><small>${esc([areaName(ent(id).area) || 'Utan rum', stateText(id)].join(' · '))}</small></span>
      <span class="pick-check">${icon('check')}</span></button>`).join('')
      || '<p class="hint center">Inga enheter matchar.</p>';
  }
  const done = $('[data-pdone]');
  if (done) done.textContent = `Klar (${P.sel.size} valda)`;
}

function applyPicker() {
  editPage(P.pid, (p) => {
    const sec = p.sections.find((s) => s.id === P.sid);
    if (!sec) return;
    const kept = sec.items.filter((it) => P.sel.has(it.id));
    const have = new Set(kept.map((it) => it.id));
    for (const id of P.sel) if (!have.has(id)) kept.push({ id, size: 'normal' });
    sec.items = kept;
  });
  closePicker();
}

// ---------------------------------------------------------------- "Lägg till på sida" i detaljfönstret
function addToPageHTML(id) {
  const opts = [];
  for (const p of pages()) {
    for (const s of p.sections.filter((x) => x.kind === 'entities')) opts.push([`${p.id}/${s.id}`, `${p.title}${s.title ? ' › ' + s.title : ''}`]);
    opts.push([`${p.id}/+`, `${p.title} › ny sektion`]);
  }
  if (!opts.length) {
    return `<div class="field"><span>Egen sida</span><button class="btn" data-new-page-with="${esc(id)}">${icon('plus')}<span>Skapa en egen sida med den här enheten</span></button></div>`;
  }
  return `<label class="field"><span>Lägg till på egen sida</span><div class="row">
    <select id="addToSec">${opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>
    <button class="btn" data-add-to-page>Lägg till</button></div></label>`;
}

function addToPage(id, target) {
  const [pid, sid] = target.split('/');
  editPage(pid, (p) => {
    let sec = p.sections.find((s) => s.id === sid);
    if (!sec) { sec = { id: newId('s'), title: '', kind: 'entities', items: [] }; p.sections.push(sec); }
    if (!sec.items.some((it) => it.id === id)) sec.items.push({ id, size: 'normal' });
  });
  toast(`Tillagd på ${findPage(pid)?.title || 'sidan'}`);
}

// ---------------------------------------------------------------- inställningar
function settingsPagesHTML() {
  const list = pages();
  return `<section class="card settings">
    <h2>Startsida och meny</h2>
    <label class="field"><span>Startsida</span><select id="setStart">
      <option value="">Översikt</option>${list.map((p) => `<option value="${esc(p.id)}" ${S.prefs.start_page === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" id="setShowRooms" ${S.prefs.show_rooms !== false ? 'checked' : ''}><span>Visa alla rum i menyn</span></label>
    <label class="check"><input type="checkbox" id="setShowCats" ${S.prefs.show_categories !== false ? 'checked' : ''}><span>Visa kategorierna i menyn</span></label>
  </section>
  <section class="card settings">
    <h2>Mina sidor</h2>
    ${list.length ? `<ol class="order">${list.map((p, i) => `<li>${icon(p.icon)}<span><a href="#/sida/${esc(p.id)}">${esc(p.title)}</a></span>
      <button data-page-move="${esc(p.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Upp">${icon('up')}</button>
      <button data-page-move="${esc(p.id)}" data-dir="1" ${i === list.length - 1 ? 'disabled' : ''} title="Ner">${icon('down')}</button></li>`).join('')}</ol>`
      : '<p class="hint">Du har inga egna sidor än.</p>'}
    <div class="row wrap"><button class="btn" data-new-page>${icon('plus')}<span>Ny sida</span></button></div>
  </section>`;
}

// ---------------------------------------------------------------- klick och ändringar
function currentPageId() {
  if (S.query) return null;
  const r = route();
  return r.view === 'page' ? r.id : r.view === 'home' ? HOME_ID : null;
}

/** Översiktens egna sektioner (enheter, rum och widgets) och redigeringsknappar. */
function homeSectionsHTML() {
  const p = homePage();
  let html = p.sections.map((sec, i) => sectionHTML(p, sec, i)).join('');
  if (S.edit) {
    html += `<div class="add-sec">
      <button class="add-big" data-sec-add="entities">${icon('widget')}<span>Ny sektion för widgets och enheter</span></button>
      <button class="add-big" data-sec-add="rooms">${icon('home')}<span>Ny sektion med rum</span></button></div>`;
  }
  return html;
}

const HOME_BLOCK_NAMES = { hero: 'Hälsning, klocka och väder', chips: 'Statusraden', scenes: 'Scener och skript', favorites: 'Favoriter', rooms: 'Rum', loose: 'Enheter utan rum' };
function homeEditorHTML() {
  const show = S.prefs.home?.show || {};
  return `<section class="card page-editor home-editor"><h2>Anpassa översikten</h2>
    <p class="hint">Välj vad som ska synas. Lägg till egna sektioner med widgets och enheter längre ner. Dra rutor för att flytta dem.</p>
    <div class="home-blocks">${Object.entries(HOME_BLOCK_NAMES).map(([k, n]) => `<label class="check"><input type="checkbox" data-home-block="${k}" ${show[k] !== false ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
  </section>`;
}

function pageClick(t) {
  let b;
  if (t.id === 'pickerWrap' || t.closest('[data-pclose]')) { closePicker(); return true; }
  if (t.closest('[data-pdone]')) { applyPicker(); return true; }
  if ((b = t.closest('[data-pfilter]'))) {
    P.filter = b.dataset.pfilter;
    $$('[data-pfilter]').forEach((x) => x.classList.toggle('act', x === b));
    renderPickList(); return true;
  }
  if ((b = t.closest('[data-pick]'))) {
    const id = b.dataset.pick;
    if (P.sel.has(id)) P.sel.delete(id); else P.sel.add(id);
    b.classList.toggle('act', P.sel.has(id));
    const done = $('[data-pdone]'); if (done) done.textContent = `Klar (${P.sel.size} valda)`;
    return true;
  }
  if (t.closest('[data-new-page]')) { newPage(); return true; }
  if ((b = t.closest('[data-new-page-with]'))) { newPage(b.dataset.newPageWith); return true; }
  if (t.closest('[data-add-to-page]')) { addToPage(S.sheet, $('#addToSec').value); return true; }
  if ((b = t.closest('[data-page-move]'))) {
    const list = clonePages(), i = list.findIndex((p) => p.id === b.dataset.pageMove), j = i + +b.dataset.dir;
    if (i >= 0 && j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; savePages(list); }
    return true;
  }

  const pid = currentPageId();
  if (!pid) return false;
  if ((b = t.closest('[data-pick-open]'))) { openPicker(pid, b.dataset.pickOpen); return true; }
  if ((b = t.closest('[data-page-icon]'))) { editPage(pid, (p) => { p.icon = b.dataset.pageIcon; }); return true; }
  if ((b = t.closest('[data-page-start]'))) {
    savePrefs({ start_page: S.prefs.start_page === pid ? '' : pid });
    return true;
  }
  if ((b = t.closest('[data-page-delete]'))) {
    const p = findPage(pid);
    if (!confirm(`Ta bort sidan ”${p.title}”? Enheterna finns kvar i Home Assistant.`)) return true;
    savePages(clonePages().filter((x) => x.id !== pid), S.prefs.start_page === pid ? { start_page: '' } : {});
    S.edit = false;
    location.hash = '#/';
    return true;
  }
  if ((b = t.closest('[data-sec-add]'))) {
    const kind = b.dataset.secAdd, sid = newId('s');
    editPage(pid, (p) => { p.sections.push({ id: sid, title: kind === 'rooms' ? 'Rum' : '', kind, items: [] }); });
    setTimeout(() => openPicker(pid, sid), 50);
    return true;
  }
  if ((b = t.closest('[data-sec-move]'))) {
    editPage(pid, (p) => {
      const i = p.sections.findIndex((s) => s.id === b.dataset.sec), j = i + +b.dataset.secMove;
      if (i >= 0 && j >= 0 && j < p.sections.length) [p.sections[i], p.sections[j]] = [p.sections[j], p.sections[i]];
    });
    return true;
  }
  if ((b = t.closest('[data-sec-delete]'))) {
    const sec = findPage(pid).sections.find((s) => s.id === b.dataset.secDelete);
    if (sec.items.length && !confirm(`Ta bort sektionen${sec.title ? ` ”${sec.title}”` : ''} med ${sec.items.length} ${sec.items.length === 1 ? 'sak' : 'saker'}?`)) return true;
    editPage(pid, (p) => { p.sections = p.sections.filter((s) => s.id !== b.dataset.secDelete); });
    return true;
  }
  if ((b = t.closest('[data-room-remove]'))) {
    editPage(pid, (p) => { const s = p.sections.find((x) => x.id === b.dataset.sec); s.items = s.items.filter((it) => it.id !== b.dataset.roomRemove); });
    return true;
  }
  const tile = t.closest('.tile[data-sec]');
  if (tile && t.closest('[data-tile-remove]')) {
    editPage(pid, (p) => { const s = p.sections.find((x) => x.id === tile.dataset.sec); s.items = s.items.filter((it) => it.id !== tile.dataset.eid); });
    return true;
  }
  if (tile && t.closest('[data-size-cycle]')) {
    editPage(pid, (p) => {
      const it = p.sections.find((x) => x.id === tile.dataset.sec).items.find((x) => x.id === tile.dataset.eid);
      const order = isWidgetItem(it.id) ? WIDGET_SIZES : SIZE_ORDER;
      it.size = order[(order.indexOf(it.size) + 1) % order.length];
    });
    return true;
  }
  if (S.edit && t.closest('.room-edit')) return true; // rumskort ska inte navigera i redigeringsläget
  return false;
}

function setupPages() {
  document.addEventListener('change', (ev) => {
    const t = ev.target, pid = currentPageId();
    if (t.dataset.pageTitle && pid) {
      editPage(pid, (p) => { p.title = t.value.trim() || 'Namnlös sida'; });
      $('#title').textContent = t.value.trim();
    } else if (t.dataset.secTitle && pid) {
      editPage(pid, (p) => { p.sections.find((s) => s.id === t.dataset.secTitle).title = t.value.trim(); });
    } else if (t.id === 'setStart') savePrefs({ start_page: t.value });
    else if (t.id === 'setShowRooms') savePrefs({ show_rooms: t.checked });
    else if (t.id === 'setShowCats') savePrefs({ show_categories: t.checked });
    else if (t.dataset.homeBlock) {
      const home = JSON.parse(JSON.stringify(S.prefs.home || {}));
      home.sections = home.sections || [];
      home.show = { ...(home.show || {}), [t.dataset.homeBlock]: t.checked };
      savePrefs({ home });
    }
  });
  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'pickSearch') { P.q = ev.target.value.trim(); renderPickList(); }
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && P.pid) closePicker(); });
  setupPageDrag();
}

// ---------------------------------------------------------------- dra och släpp i redigeringsläget
function setupPageDrag() {
  const view = $('#view');
  let d = null;
  view.addEventListener('pointerdown', (ev) => {
    if (!S.edit || ev.button > 0) return;
    const tile = ev.target.closest('.page-grid .tile[data-sec]');
    if (!tile || ev.target.closest('.tile-edit, a, input, select')) return;
    const r = tile.getBoundingClientRect();
    d = { tile, x0: ev.clientX, y0: ev.clientY, gx: ev.clientX - r.left, gy: ev.clientY - r.top, on: false, pid: ev.pointerId };
  });
  view.addEventListener('pointermove', (ev) => {
    if (!d || ev.pointerId !== d.pid) return;
    if (!d.on) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 6) return;
      d.on = true;
      d.tile.setPointerCapture(ev.pointerId);
      d.tile.classList.add('lifting');
      document.body.classList.add('drag-active');
    }
    ev.preventDefault();
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const target = under?.closest('.page-grid .tile[data-sec]');
    const grid = under?.closest('.page-grid');
    if (target && target !== d.tile) {
      const r = target.getBoundingClientRect();
      const after = ev.clientX > r.left + r.width / 2;
      target.parentNode.insertBefore(d.tile, after ? target.nextSibling : target);
    } else if (grid && !target && grid !== d.tile.parentNode) {
      grid.insertBefore(d.tile, grid.querySelector('.add-tiles'));
    }
    d.tile.style.transform = '';
    const r = d.tile.getBoundingClientRect();
    d.tile.style.transform = `translate(${ev.clientX - d.gx - r.left}px, ${ev.clientY - d.gy - r.top}px)`;
    if (ev.clientY < 70) window.scrollBy(0, -12); else if (ev.clientY > innerHeight - 70) window.scrollBy(0, 12);
  });
  const end = (ev) => {
    if (!d || ev.pointerId !== d.pid) return;
    const cur = d; d = null;
    if (!cur.on) return;
    cur.tile.classList.remove('lifting'); cur.tile.style.transform = '';
    document.body.classList.remove('drag-active');
    view.dataset.suppress = Date.now();
    const pid = currentPageId();
    editPage(pid, (p) => {
      const sizes = {};
      p.sections.forEach((s) => s.items.forEach((it) => { sizes[s.id + '|' + it.id] = it.size; sizes[it.id] = sizes[it.id] || it.size; }));
      const moved = cur.tile.dataset.eid, from = cur.tile.dataset.sec;
      for (const s of p.sections) {
        const grid = $(`.page-grid[data-sec="${CSS.escape(s.id)}"]`);
        if (!grid) continue;
        const ids = $$('.tile[data-eid]', grid).map((el) => el.dataset.eid);
        s.items = [...new Set(ids)].map((id) => ({ id, size: sizes[s.id + '|' + id] || (id === moved ? sizes[from + '|' + id] : sizes[id]) || 'normal' }));
      }
    });
  };
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
}
