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
  `icons.js` (egna SVG-ikoner), `style.css`. Delar som ändras live har `data-live` och renderas om vid tillståndsändring;
  rutor uppdateras via `data-eid`.

## Arbetssätt
- Tester: `cd hemkontroll && .venv/bin/python -m pytest tests`
- Demo: `DEMO=1 DATA_DIR=./demo_data PORT=8098 .venv/bin/python -m app.main` → http://localhost:8098
- Vid ändring: höj `version` i `hemkontroll/config.yaml` **och** `VERSION` i `app/main.py`, skriv i `CHANGELOG.md`.
- Push kräver användarens GitHub-token (be användaren skriva in den själv, spara aldrig i filer/git-config).

## Status
- 2026-12-08: version 0.1.0 byggd och testad i demoläge (pytest + Chrome-skärmdumpar). Inte testad mot användarens riktiga HA.
- Idéer: väderprognos (weather.get_forecasts), egna kategorier/grupper, ljust tema, larmpanel med kod, energivy som
  länkar till Energistyrning, kamera-livestream.
