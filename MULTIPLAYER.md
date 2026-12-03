# PriMi – multiplayer (forberedelse)

Status: **grunnmuren er på plass, selve flerspillerdelen er ikke bygget.** Dette notatet beskriver hva som finnes, hvordan resten kan bygges, og hvilke valg som må tas først.

## Målet (fra KONSEPT.md)

- Hver spiller leder et parti. Én er statsminister, de andre er opposisjon eller koalisjonspartnere.
- Kvartalsrunder passer for **asynkront** spill: alle legger inn trekkene sine, så simuleres runden.
- AI-partier bruker samme grensesnitt som mennesker. Multiplayer betyr da i praksis å bytte AI med mennesker.

## Det som er på plass

**Trekk.** Alt spilleren gjør, er et lite JSON-objekt som går gjennom `utfor(M, S, trekk)` i `web/motor.js`:

| Trekk | Eksempel |
|---|---|
| Ta en sak eller delegere den | `{ t: 'velg', sak: 'strom', valg: 'a' }` · `{ t: 'velg', sak: 'strom', valg: 'del:utvalg' }` |
| Angre | `{ t: 'angre', sak: 'strom' }` |
| Budsjett | `{ t: 'spak', id: 'spak_helse', verdi: 10 }` · `{ t: 'nullstill' }` · `{ t: 'budsjettAvtale', parti: 'krf' }` |
| Reformer | `{ t: 'reformTrinn', id: 'spak_co2', d: 1 }` · `{ t: 'reformAvtale', parti: 'v' }` · `{ t: 'forkast' }` · `{ t: 'leggFrem' }` |
| Avslutt kvartalet | `{ t: 'simuler' }` |

- **Avspilling.** Spillet er deterministisk. Frø, parti og trekkliste gir nøyaktig samme tilstand (`spillAv`). Testen spiller av tre hele spill og sjekker at alt er likt.
- **Kontroll.** Trekkene sjekkes: ukjente saker, valg, partier og budsjettposter avvises, og det samme gjelder budsjett utenfor budsjettkvartal og trekk etter valget. En server kan derfor ta imot trekk fra en klient den ikke stoler på.
- **Samme vei for alle.** Grensesnittet og robotene i `verktoy/test-motor.mjs` bruker bare trekk. Robotresultatene ble tall for tall de samme etter omleggingen.
- **Trekkloggen** lagres i `S.trekk`. Spill som er startet før loggen fantes, har `S.trekk = null` og kan ikke spilles av.

## Det som mangler i modellen

1. **Oppslutning per parti.** Modellen regner bare regjeringens oppslutning. For at opposisjonen skal kunne vinne, må velgerne fordeles på partiene. Forslag: det regjeringen taper, fordeles på opposisjonspartiene etter hvor nær de står velgernes misnøye (aksene i `stortinget.json`) og etter hva de selv har gjort.
2. **Avstemninger over tid.** I dag stemmer Stortinget med en gang reformen legges frem, med en formel for hvert parti. Med mennesker må et forslag ligge ute i runden, menneskepartiene stemmer selv, og AI-partiene stemmer etter formelen. Avstemningen avgjøres når kvartalet avsluttes.
3. **Hva hver spiller får se.** Tilstanden `S` inneholder alt, også statsministerens innboks. En server må sende hver spiller et utsnitt (`utsnitt(S, rolle)`), ikke hele tilstanden.

## Roller og nye trekk

| Rolle | Kan gjøre | Nye trekk (forslag) |
|---|---|---|
| **Statsminister** | Alt som finnes i dag | – |
| **Opposisjonsparti** | Stemme over budsjett og reformer, sette prisen for støtte, lage bråk | `stem`, `krav` (hva partiet vil ha for å stemme ja), `utspill` (blåse opp en sak i media), `mistillit` (koster mye, krever flertall) |
| **Koalisjonspartner** | Sitter i regjeringen, men kan true med å gå ut | `veto` (én sak per kvartal), `krav`, `gaUt` |

En runde:

1. Kvartalet åpner. Hver spiller får sitt utsnitt og et varsel.
2. Spillerne legger inn trekk innen fristen (for eksempel 24 timer). AI-partier trekker med en gang.
3. Når alle er ferdige eller fristen går ut, løser serveren avstemningene og kjører `simuler`.
4. Alle får avisen. Valg hvert fjerde år, der oppslutningen per parti avgjør hvem som blir statsminister.

## Teknisk skisse

- **Serveren holder fasiten.** Klientene sender trekk, serveren kjører dem gjennom `utfor` og lagrer dem. Tilstanden kan alltid bygges på nytt fra frø og trekk. Et øyeblikksbilde per kvartal gjør oppstarten rask.
- **Liten Node-server** uten rammeverk, og **SQLite** (to tabeller: `spill` og `trekk`) i en egen container `primi-server` på docker-maskinen. nginx sender `/api/` videre dit. `motor.js` brukes uendret på serveren, fordi den allerede kjører i Node.
- **Innlogging:** Cloudflare Access har allerede identifisert brukeren. Serveren kan lese e-posten fra Access-headeren (og sjekke signaturen), så spillet trenger ikke egne passord.
- **Sikkerhet:** Spillet er i dag bare statiske filer. En server som tar imot data, gjør containerne til et større mål. Før serveren går på nett, må dette være på plass:
  - brannmurregelen i README («Sikring») kjørt
  - en grense for størrelsen på forespørsler og hvor ofte de kan komme
  - bare trekk som kan valideres, ingen fritekst som vises for andre uten escaping

  CSP-en (`connect-src 'self'`) tillater allerede `/api/` på samme adresse.

## Rekkefølge

1. ✅ **Trekk og avspilling.** Ferdig.
2. **Opposisjonen i motoren, spilt av AI.** Oppslutning per parti, avstemninger over tid, de nye trekkene. Kan testes med roboter på begge sider før det finnes noen server.
3. **Varmt sete (hot seat).** To spillere på samme mobil bytter på. Billig måte å teste om opposisjonsrollen er morsom.
4. **Server og asynkrone runder** med invitasjonslenke og varsel når det er din tur.
5. **Lobby, flere spill samtidig, Steam.**

## Valg som må tas før steg 2

- **Asynkront med frist, eller alle på nett samtidig?** Anbefaling: asynkront. Det passer kvartalsrytmen og at folk spiller på mobil.
- **Hvor mange spillere?** Anbefaling: 2–4. Resten av de ni partiene spilles av AI.
- **Kan opposisjonen vinne valget og overta?** Anbefaling: ja. Ellers har opposisjonen ikke noe mål. Det krever oppslutning per parti (punkt 1 over).
