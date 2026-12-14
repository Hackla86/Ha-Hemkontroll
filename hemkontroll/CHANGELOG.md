# Ändringslogg

## 0.4.3
- Pannrumsvyn har ett nytt valfritt fält, "Temperatur inne i huset", som visas inne i huset. Klicka på värdet för
  att öppna givaren.

## 0.4.2
- Pannrumsvyn visar en bricka "Eldar"/"Släckt" uppe till höger när en givare för pannans drift är vald
  (t.ex. en Shellys ingång som känner av brännaren). "Vilar" heter nu "Släckt".

## 0.4.1
- Pannrumsvyn visar skillnaden mellan framledning och retur till huset (ΔT) när båda givarna är valda.

## 0.4.0
- **Elpris-widget**: staplar för idag och imorgon där billiga timmar är gröna och dyra röda, nuvarande timme markerad,
  lägsta/högsta pris, snitt och den billigaste perioden framåt (1–6 h). Läser Nordpool (HACS och den officiella
  integrationen), Entso-e och Energi Data Service.
- **Pannrumsvy**: panna, ackumulatortank och huset med rör som färgas efter temperaturen, flöden som rör sig och
  pumpar som snurrar när de går.
- **Knappar**: egna knappar för scener, skript, uttag och annat, med valfri ikon och färg.
- **Påminnelser** (Inställningar): band högst upp när ett villkor är uppfyllt, t.ex. låg pelletsnivå, kall tank,
  garageporten öppen efter 22 eller låga batterier. Med fördröjning, tidsfönster och nivå (varning/information).
  Färdiga förslag finns att lägga till med ett klick.
- **Översikten går att bygga om**: egna sektioner med widgets, enheter och rum, och val av vilka standarddelar som syns.
- **Ljust tema**: välj mörkt, ljust eller följ enheten under Inställningar › Utseende.
- Rättat: snittemperaturen "Inne" räknar inte längre med pannans och tankens givare.

## 0.3.0
- **Widgets** på egna sidor: tryck på pennan och **Lägg till widget** i en sektion. Välj typ i galleriet och ställ in den
  i ett formulär med förhandsvisning. Givare föreslås automatiskt utifrån namnen.
  - **Ackumulatortank**: tank som färgas efter temperaturen i topp, (mitt) och botten, laddningsgrad i %, energi i kWh
    om du anger volymen, och elpatron/laddpump.
  - **Panna**: panna med eld som brinner när den är igång, panntemperatur, rökgas, framledning, retur, skillnad fram/retur,
    bränslenivå och valfritt antal extra givare.
  - **Väder** med prognos för dagar eller timmar (via `weather.get_forecasts`).
  - **Kamera** med direktbild (MJPEG). Fungerar inte strömmen visas en ny stillbild varannan sekund.
  - **Energiflöde**: sol, batteri, elnät och huset med animerade flöden, elpris, Energistyrningens läge och en länk dit.
  - **Egen grupp**: valfria lampor, uttag, persienner m.m. som styrs med en knapp eller var för sig.
  - **Mätare**, **graf** och **klocka**.
- Nya storlekar: **Hög** (två rader) och **Hel rad**.
- **Mina system** under Inställningar: slå av det du inte har (tank, panna, väder, kameror, energi, grupper).

## 0.2.0
- **Egna sidor**: bygg egna paneler under "Mina sidor" med egna sektioner (kategorier) och exakt de enheter du vill ha.
- Välj enheter i en väljare med sök och filter på rum och typ. Sektioner kan också visa rumskort.
- Dra och släpp rutor för att ändra ordning (även mellan sektioner) och välj storlek: liten, normal, bred eller stor.
- "Lägg till på egen sida" direkt från en enhets detaljfönster.
- Välj startsida och dölj rum/kategorier i menyn under Inställningar.

## 0.1.1
- Rättat: ett osynligt lager låg över hela sidan så att ingenting gick att trycka på.

## 0.1.0
- Första versionen: översikt med väder, status och rum, rumsvyer, kategorier, sök,
  favoriter, dolda enheter, egna namn, färgtema och detaljreglage för lampor, klimat,
  persienner, media, lås, fläktar, dammsugare och sensorer med historik.
