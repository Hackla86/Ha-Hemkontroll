# Hemkontroll – Home Assistant-tillägg

En snygg kontrollpanel för huset som ersätter de vanliga dashboarderna. Allt hittas via
**rum**, **kategorier** (belysning, klimat, persienner, media, lås …), **favoriter** och **sök**.

![Översikt](skarmdumpar/1-oversikt.png)

![Widgets](skarmdumpar/7-widgets.png)

![Ljust tema](skarmdumpar/10-ljust-tema.png)

## Funktioner
- **Egna sidor** – bygg din egen panel: egna sektioner (kategorier), välj exakt vilka enheter och rum som ska synas,
  dra och släpp för att ändra ordning och välj storlek på rutorna (liten, normal, bred, stor). Valfri sida kan vara startsida.
- **Widgets** på egna sidor: ackumulatortank (topp/mitt/botten, laddningsgrad, kWh), panna (eld, rökgas, fram/retur,
  pellets, egna givare), väder med prognos, kamera med direktbild, energiflöde (sol, batteri, nät, hus, elpris och
  [Energistyrning](https://github.com/Hackla86/ha-energistyrning)), egna grupper, mätare, graf och klocka.
  Även elpriskurva (idag/imorgon, billigaste perioden), pannrumsvy med rör och pumpar och egna knappar.
  Under **Mina system** stänger du av det du inte har.
- **Översikten går att bygga om** med egna sektioner och widgets, och du väljer vilka standarddelar som syns.
- **Påminnelser** som band högst upp: låg pelletsnivå, kall tank, öppen garageport, låga batterier …
- **Mörkt eller ljust tema**, eller följ enheten.
- **Översikt** med hälsning, klocka, väder, status (tända lampor, öppna fönster, olåsta lås, media) och "Släck allt".
- **Rum** grupperade per våning, med temperatur, luftfuktighet och en knapp som tänder/släcker hela rummet.
- **Kategorier**: alla lampor, all klimatstyrning, alla persienner osv. – grupperade per rum.
- **Rutor** – tryck för att tända/släcka, **dra i sidled** för att dimma (lampor), ställa in persienner eller fläktar,
  håll inne (eller ⋮) för fler reglage.
- **Detaljreglage**: ljusstyrka, färg och färgtemperatur; termostat; persiennläge; mediaspelare med volym och källa;
  lås (med bekräftelse); dammsugare; scener och skript; sensorer med historikgraf.
- **Redigeringsläge** (pennan): välj favoriter, dölj enheter, byt namn. Ordning på rum och färgtema under Inställningar.
- Uppdateras direkt när något ändras i huset. Fungerar på dator, surfplatta och mobil (även i HA-appen).

Rum, våningar och namn hämtas från Home Assistant. Diagnostik-/konfigurationsentiteter och entiteter som är dolda i HA visas inte.

## Installera
### Alternativ A – lokalt
1. Installera **Samba share** eller **Advanced SSH & Web Terminal** i Home Assistant.
2. Kopiera mappen `hemkontroll/` till `/addons/` på Home Assistant-datorn.
3. **Inställningar → Tillägg → Tilläggsbutik → ⋮ → Sök efter uppdateringar**.
4. **Hemkontroll** finns under *Lokala tillägg*. Installera, starta och slå på *Visa i sidomenyn*.

### Alternativ B – via GitHub
I tilläggsbutiken: **⋮ → Repositories**, klistra in `https://github.com/Hackla86/ha-hemkontroll` och klicka **Lägg till**.

## Utveckling
```bash
cd hemkontroll
python -m venv .venv && .venv/bin/pip install aiohttp pytest pytest-asyncio
.venv/bin/python -m pytest tests
DEMO=1 DATA_DIR=./demo_data .venv/bin/python -m app.main          # demohus på http://localhost:8099
HA_URL=http://homeassistant.local:8123 HA_TOKEN=<long-lived token> DATA_DIR=./dev_data .venv/bin/python -m app.main
```

| Fil | Innehåll |
|---|---|
| `app/ha_link.py` | Beständig WebSocket mot HA: tillstånd, register, tjänsteanrop, historik, bilder. |
| `app/model.py` | Rum/kategorier ur HA:s register + lista över tillåtna tjänster (ren logik, testad). |
| `app/prefs.py` | Favoriter, dolda enheter, egna namn, rumsordning, färgtema (`/data/prefs.json`). |
| `app/main.py` | Webbserver (Ingress), REST + WebSocket till webbläsaren. |
| `app/demo.py` | Simulerat hus (`DEMO=1`). |
| `app/web/pages.js` | Egna sidor: sektioner, väljare, dra och släpp. |
| `app/web/widgets.js` | Widgets, widgetgalleri, inställningsformulär och "Mina system". |
| `app/web/alerts.js` | Påminnelser: regler, band högst upp och formulär. |
| `app/prices.py` | Läser elpriser för idag och imorgon från olika prisintegrationer. |
| `app/web/` | Gränssnittet – ren JS/CSS, inga beroenden, ingen byggprocess. |
