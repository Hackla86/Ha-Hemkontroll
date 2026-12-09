# Hemkontroll

Öppna **Hemkontroll** i sidomenyn.

- **Tryck** på en lampa/brytare för att slå av/på. **Dra i sidled** på en lampa för att dimma.
- **Håll inne** en ruta (eller tryck ⋮) för alla reglage.
- **Pennan** uppe till höger: välj favoriter (stjärna), dölj enheter (öga). Byt namn under *Anpassa* i en enhets fönster.
- **Egna sidor**: tryck **+ Ny sida** i menyn. I redigeringsläget (pennan) ger du sidan namn och ikon, skapar sektioner,
  trycker **Lägg till enheter**, drar rutor dit du vill ha dem och trycker på storleksknappen (Normal/Bred/Stor/Liten).
  Tryck på bocken när du är klar. Du kan också lägga till en enhet på en sida från enhetens fönster under *Anpassa*.
- **Widgets**: på en egen sida, tryck på pennan och **Lägg till widget**. Välj till exempel ackumulatortank, panna, väder,
  kamera, energiflöde eller en egen grupp, välj givare och tryck **Lägg till**. Tryck på en widget i redigeringsläget
  för att ändra den. Länken i energiwidgeten går till Energistyrning. Fungerar den inte, öppna Energistyrning i HA och
  kopiera adressen (delen som börjar med `/hassio/ingress/`) till widgetens länkfält.
- **Översikten**: tryck på pennan på översikten för att välja vilka delar som syns och lägga till egna sektioner med widgets.
- **Påminnelser** (under Inställningar): lägg till ett förslag eller en egen regel, till exempel "Pelletsförråd är under 20 %".
  Bandet visas högst upp tills villkoret inte längre gäller. Krysset döljer det tills något ändras.
- **Tema** (under Inställningar › Utseende): mörkt, ljust eller följ enheten.
- **Mina system** (under Inställningar): stäng av system du inte har, så visas inte deras widgets.
- **Inställningar** (nere i menyn): hemmets namn, färgtema, ordning på rummen, dolda enheter.
- Tryck `/` för att söka.

Enheterna sorteras efter de **områden** (rum) och **våningar** du har i Home Assistant.
Hamnar något under *Utan rum*, ge entiteten eller enheten ett område i Home Assistant.

Tillägget kan bara anropa vanliga styrtjänster (tända, släcka, dimma, öppna, låsa …) – aldrig
omstarter, skript du inte ser eller andra systemtjänster.
