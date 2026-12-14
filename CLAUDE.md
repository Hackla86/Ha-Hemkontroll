# Hemkontroll – projektkontext

Home Assistant-tillägg (Python 3.12 + aiohttp, gränssnitt i ren JS via Ingress) som ersätter vanliga dashboards:
rum, kategorier, favoriter, sök och detaljreglage. All text i GUI och loggar är på svenska.
Samma upplägg som systerprojektet `~/projekt/ha-energistyrning`.

## Arkitektur
- `ha_link.py` håller EN WebSocket mot HA (Supervisor-proxyn i tillägget), prenumererar på `state_changed` och
  registerhändelser, och läser area/floor/device/entity-register. `demo.py` implementerar samma `BaseLink`.
- `main.py` skickar `snapshot` + `state`-meddelanden till webbläsaren via `/api/ws`; anrop går via `POST /api/call`
  och kontrolleras mot `ALLOWED_SERVICES` i `model.py` (tjänst + entity_id måste höra till domänen).
- Frontend: `app/web/app.js` (vyer via hash-routing `#/rum/<id>`, `#/kategori/<id>`, `#/favoriter`, `#/installningar`),
  `pages.js` (egna sidor: sektioner, väljare, dra och släpp), `widgets.js` (widgets: `WTYPES` beskriver fälten,
  `WRENDER` ritar; sparas i `prefs.widgets[wid]`, ligger på sidor som `{id: "w:<wid>"}`; `prefs.modules` = Mina system), `icons.js` (egna SVG-ikoner), `style.css`. Delar som ändras live har `data-live` och renderas om vid tillståndsändring;
  rutor uppdateras via `data-eid`.

## Arbetssätt
- Tester: `cd hemkontroll && .venv/bin/python -m pytest tests`
- Demo: `DEMO=1 DATA_DIR=./demo_data PORT=8098 .venv/bin/python -m app.main` → http://localhost:8098
- Vid ändring: höj `version` i `hemkontroll/config.yaml` **och** `VERSION` i `app/main.py`, skriv i `CHANGELOG.md`.
- Push kräver användarens GitHub-token (be användaren skriva in den själv, spara aldrig i filer/git-config).

## Status
- 2026-12-08: 0.1.0 byggd; 0.1.1 rättade ett osynligt lager (`.sheet-wrap` hade display:grid som slog ut `hidden`) som
  blockerade alla klick i riktig HA – testa därför alltid med riktiga musklick via CDP (Input.dispatchMouseEvent), inte el.click().
- 0.2.0: egna sidor (`prefs.pages`, `app/web/pages.js`) efter att användaren ville kunna bygga sin egen panel med egna kategorier.
- 0.3.0 (2026-12-09): widgets (tank, panna, väder, kamera, energi, grupp, mätare, graf, klocka) och "Mina system".
  Användaren har ackumulatortank och en panna från Värmebaronen och vill ha appen så modulär som möjligt.
  Energilänkens standard `/hassio/ingress/05a20c5d_energistyrning` = sha1(repo-URL)[:8] – overifierad i användarens HA.
  Kameraström (`/api/camera_stream`) och prognos (`/api/forecast`) är bara testade i demoläget.
- 0.4.0 (2026-12-09): elpris-, pannrums- och knappwidgets, påminnelser (`alerts.js`, `prefs.alerts`), redigerbar
  översikt (`prefs.home`, pseudosidan `home` i pages.js), ljust tema (`prefs.theme`, `:root[data-theme=light]`;
  använd `rgba(var(--ov), …)` och färgvariablerna i CSS, inga hårdkodade vita/mörka färger).
  Snapshot har `extra` = entiteter som widgets/påminnelser behöver (även dolda batterinivåer).
  Testa alltid mot en nystartad demoserver – kolla att `version` i /api/snapshot stämmer (en gammal server låg kvar på 8098).
- 0.4.1: ΔT mellan framledning och retur till huset i pannrumsvyn. 0.4.2: brickan Eldar/Släckt i pannrumsvyn.
  Allt till och med 0.4.2 är pushat (2026-12-09). Push fungerar nu utan att fråga efter token (sparade inloggningsuppgifter).
- 0.4.3 (2026-12-14): valfritt fält `indoor` (temperatur inne i huset) i pannrumsvyn, visas som bricka i huset.
  Pushad, uppdaterad och bekräftad fungerande i användarens HA. Commits görs med
  `git -c user.name=Hackla86 -c user.email=Hackla86@users.noreply.github.com` (ingen global git-identitet).
- Användarens plan: läsa av brännaren med en Shellys SW-ingång (läge Switch, relä Detached) och välja den som
  "Pannan eldar" i pannrumsvyn och "Drift / eldar" i panna-widgeten. Inte installerad än. Om ingången inte syns i
  listan kan den vara en diagnostikentitet eller en event-entitet (Button-läge) som filtreras bort av modellen.
- Idéer: elbil-widget (Polestar + go-e), effekttariff-mätare, larmpanel med kod, väggläge för surfplatta.
