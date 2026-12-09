# Ändringslogg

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
