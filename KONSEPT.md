# PriMi – Prime Minister

*Det er lett å styre et land. Helt til noen må betale regningen.*

Levende konseptdokument. Oppdateres etter hvert som beslutninger tas.
Status: **spillbar prototype (v0.9, «Brettet»)** i nettleseren, med flerspiller. Kode på GitHub: rhaugli/PriMi. Videre utvikling flyttes til utviklerens AI-fabrikk (Steam-produksjon).

---

## 1. Overordnet konsept

Politisk og samfunnsøkonomisk strategispill. Spilleren er statsminister og skal styre et ekte land, med Norge som første land.

**Kjerneidéer**
- Beslutninger forplanter seg gjennom samfunnet, både direkte og indirekte, på kort og lang sikt.
- **Følg pengene:** økonomien er en lukket pengestrøm. Hver krone som forlater noen, havner hos noen andre.
- **Populær ≠ god:** det folk opplever, og det som faktisk skjer, er to adskilte ting i modellen.
- **Ingen ideologi vinner alltid.** Spillet skal kunne motbevise spillerens egne overbevisninger.
- **Sentralt spørsmål:** rik stat eller rik befolkning, og er det en motsetning?
- **Humor** ligger i situasjonene, byråkratiet, argumentasjonen og de absurde konsekvensene. Satiren rammer alle likt.

**Referanser:** Democracy 4 (systemkjerne), Suzerain (personer, dialog, dilemmaer), Power & Revolution (advarsel mot for mye detaljer).
**Særpreg:** ekte penger som kan spores, i stedet for abstrakte poeng.

**Målgruppe:** voksne med politisk interesse *og* skoleelever, gjennom ulike spillmoduser (se §4).

## 2. Land og data

- **Ekte land.** Norge først. Motoren skal være generell, slik at nye land kan legges til som **landpakker**.
- En landpakke består av:
  - **Data:** startverdier fra offentlige kilder (SSB, Norges Bank, Finansdepartementet, OECD, IMF, Verdensbanken).
  - **Institusjoner:** valgsystem, sentralbankens uavhengighet, budsjettregler (f.eks. handlingsregelen), skattesystem.
  - **Innhold:** hendelser, avisoverskrifter, satire, arketypiske husholdninger.
- Data hentes som **versjonerte øyeblikksbilder** (ikke live under spilling), slik at spillet er reproduserbart og balansert. Spilleren kan eventuelt velge å starte fra siste tilgjengelige tall.

## 3. Makt og politikk

Makt er dynamisk og følger av oppslutning:

```
Opplevde resultater → Oppslutning → Valgresultat / mandater → Politisk handlingsrom
        ↑                                                            │
        └──────────────── beslutninger og deres konsekvenser ←───────┘
```

- **Sterk oppslutning** gir flertall og mer politisk kapital per kvartal. Du kan gjennomføre mer.
- **Svak oppslutning** gir mindretall eller koalisjon. Du må forhandle med samarbeidspartnere, gi innrømmelser og risikerer mistillit.
- **Oppslutning bygger på *opplevde* resultater, ikke faktiske.** Pengesløseri kan være populært helt til regningen kommer, og nødvendige kutt kan straffes før gevinsten synes.
- **Bremsekrefter mot en selvforsterkende spiral:**
  - *Slitasje:* velgerne går lei etter noen år, uansett hvor godt du styrer.
  - *Maktarroganse:* stor makt gir flere skandaler og mer kritisk presse.
  - *Opposisjonen:* sterke regjeringer samler opposisjonen, svake regjeringer får opposisjonen til å krangle innbyrdes.
- Institusjoner spilleren ikke styrer direkte: Storting, sentralbank (renten), markeder (strømpris, kronekurs).

**Parti**
- Spilleren velger parti. Partiet bestemmer startpunkt, kjernevelgere, naturlige samarbeidspartnere og forventninger.
- **Partiprogram mot virkelighet:** å bryte løfter koster tillit hos egne velgere og gir trøbbel på landsmøtet.

**Personer**
- Kjente politikere med morsomme parodinavn, samlet i et utskiftbart persongalleri (datafil).
- Spilleren er sin egen figur. Parodiene fyller resten: opposisjon, partnere og egne statsråder.
- Alle partier parodieres like hardt. Ingen påståtte lovbrudd eller usannheter om ekte personer.

**Multiplayer (fremtidig)**
- Hver spiller leder et parti: én er statsminister, de andre er opposisjon eller koalisjonspartnere.
- Kvartalsrunder passer for asynkront spill, der alle gjør trekket sitt og så simuleres runden.
- Singleplayer designes slik at AI-partier bruker samme grensesnitt som spillere. Da betyr multiplayer i praksis å bytte AI med mennesker.

## 4. Spillmoduser

| Modus | Målgruppe | Modell | Kjennetegn |
|---|---|---|---|
| **Lærebok** | Skole og nybegynnere | Faste, åpne parametere | Guidede scenarioer, forklaringer, kort økt (~45 min) |
| **Virkelighet** | Voksne, erfarne | Usikre parametere varierer per spill | Full sandkasse, skjulte sammenhenger må oppdages |

**Satirenivå** (egen innstilling, uavhengig av modus):
- **Full:** parodier på kjente politikere, skarp tone.
- **Skole:** humoren i situasjoner, byråkrati og argumentasjon beholdes. Personparodiene dempes og erstattes av generiske figurer. «Faktabokser» forklarer det virkelige fenomenet bak vitsen.
- Balansert satire på tvers av partier er ekstra viktig i skolen. Det er en forutsetning for at lærere kan bruke spillet.

## 5. Simuleringsmodell (skisse)

- **Lagermodell** (system dynamics), *stock-flow consistent*.
- **Lagre:** oljefond, statsgjeld, infrastruktur, helsekø, humankapital, tillit, byråkrati.
- **Strømmer:** skatter, avgifter, overføringer, forbruk, investeringer, lønn, import/eksport.
- **Sektorer:** olje/energi, eksportindustri, hjemmemarked/tjenester, offentlig sektor, landbruk/mat, transport.
- **Husholdninger:** 6 arketyper i `innhold/husholdninger.json`, f.eks. «Kari, 34, sykepleier i Bodø» og «Ivar, 67, pensjonist i Valdres». Foreløpig en linse på tallene, ikke en del av simuleringen.
- **Prisnivå:** handlekurv (mat, energi, bolig, transport, tjenester).
- **Hver kobling har:** *styrke* (fast eller usikkert spenn), *forsinkelse* og *synlighet*.
- **Faktisk vs. opplevd:** opplevelsen henger etter og forsterkes av synlighet og mediedekning.
- **Mikromoduler** for konkrete områder, f.eks. bompenger → rutevalg → ulykker.

## 6. Tidslinje og beslutninger (skisse)

- Én runde = ett kvartal. Valg hvert 4. år.
- Statsbudsjett om høsten, revidert budsjett om våren.
- Runde: briefing → hendelser/dilemmaer → regjeringsmøte → beslutninger → simulering → avisforsider.
- Begrenset oppmerksomhet: hvert kvartal har statsministeren én arbeidsuke. Saker, budsjett, Storting og medier skjer på hvert sitt sted, og reisen mellom dem tar tid (se «Uka» i README).
- **Spillet skal være overveldende med vilje.** Det er flere saker enn noen kan rekke. Kjernen i spillet er hva du delegerer, og hva det koster: utvalg, ekspertgruppe, nytt direktorat, statssekretær, konsulenter, pilotprosjekt, overføring til kommunene, høring eller å ignorere saken. Delegering frigjør kalenderen, men gir mer byråkrati, mindre kontroll og forsinkelser. Se `modell/arsakskart.json` → `delegering`.
- Gradvis åpning: «de første 100 dagene» med få spaker, og flere departementer åpnes etter hvert.

## 7. Suksess (skisse)

Flere akser i stedet for én poengsum:
- **Makt:** gjenvalg og tid ved makten.
- **Folkets velstand:** medianens realinntekt, helse, forskjeller, tillit.
- **Statens robusthet:** fond, gjeld, evne til å møte kriser.
- **Ettermæle:** ved avgang simuleres 20 år frem, og «historiebøkene» feller dommen. Dommen er folkets velferd pluss statens formue (fond minus gjeld), begge målt mot en statsminister som ikke gjorde noe, med samme markedsflaks.

## 8. Visuelt uttrykk og grensesnitt (skisse)

- Avisforsider som hovedtilbakemelding, med flere aviser som vinkler ulikt.
- **Konsekvenssporing:** klikk på et tall og se årsakskjeden bakover.
- **Kronens reise:** vis hvor mange ganger staten tar del i den samme kronen.
- Regjeringsmøter som dialogscener med statsråder som har egne agendaer.
- Få nøkkeltall som standard, mer dybde når spilleren ber om det.
- **Brettspill-stil (valgt 2026-12-12):** Uka er et brett der byggene står langs en vei, statsministeren er en brikke som går mellom dem, og en klokke midt på brettet viser uka. Inne i hvert bygg møter du en person som sier hvordan det står, med store knapper for det du kan gjøre der. Runde skrifter (Fredoka, Nunito), tykke streker, harde skygger, gul knappefarge. To andre retninger ble vurdert og forkastet: «Avisen» og «Situasjonsrommet» (skissene ligger i `web/skisser/`).

## 9. Teknologi (skisse)

- **Mål: utgivelse på Steam.** Motor besluttes etter prototypen (Unity eller web-teknologi pakket for Steam).
- **Datadrevet modell:** årsakskartet, landpakker og innhold ligger i motoruavhengige datafiler (JSON). Ved bytte av motor er det bare den lille simuleringsmotoren og grensesnittet som må skrives på nytt.
- Prototype i TypeScript i nettleseren.
- Simuleringskjernen er adskilt fra brukergrensesnittet, deterministisk og testbar.
- Robotspillere med ulike ideologier testes i tusenvis av spill for å sjekke at ingen strategi alltid vinner.
- Innhold og landpakker ligger i datafiler, adskilt fra koden.
- Første spillbare del: ett år, 3–4 spaker, 3 husholdninger, avisforside og konsekvenssporing.

---

## Lærdommer fra papirprototypen

Kvartal 1 ble spilt i chat 2026-12-02:
- **Saker må komme med ferdige valg (A/B/C/D)**, og i tillegg et fritekstinitiativ. Spilleren vet hvilke saker som er viktige, men ikke alltid hva som bør gjøres.
- **Egne initiativ:** spilleren tok opp en sak som ikke lå i innboksen (foreldrepermisjon, en hjertesak for KrF). Spillet må tillate at du setter din egen dagsorden, ikke bare reagerer.
- **«Vet ikke ennå»** er en ekte spilltilstand. Det bør finnes et «Spør rådgiver»-valg, og det bør koste kalendertid.
- **Tallene må kalibreres mot ekte data, ikke anslås.** Strømregnskapet i papirprototypen undervurderte statens kraftinntekter med omtrent det halve. Det ble oppdaget av spilleren. Kilder: Finansdepartementet, SSB, årsrapporter (statens kraftinntekter: 39,6 mrd. i 2022, 91,8 mrd. i 2023, 51,7 mrd. i 2024).
- **Spillet er klikkbasert.** Valg tas med knapper, og konsekvensene beregnes av simuleringen. Chat med AI var bare papirprototypen.
- **Stress er riktig følelse.** Kalenderpresset fungerte.
- **Pengesporing er etterspurt:** spilleren ville vite om statens inntekter fra høye strømpriser regnes med. Tidsforskyvningen mellom utgift nå og skatteinntekt neste år er et viktig poeng å vise.

## Beslutningslogg

| Dato | Beslutning |
|---|---|
| 2026-12-02 | Ekte land, Norge først. Arkitekturen skal støtte flere land. |
| 2026-12-02 | Makt er dynamisk og følger av oppslutning (flertall ↔ koalisjon). |
| 2026-12-02 | Målgruppe: både voksne og skoleelever. |
| 2026-12-02 | Mål om utgivelse på Steam. Modell og innhold lages motoruavhengig. |
| 2026-12-02 | Kjente politikere med parodinavn. Spilleren er egen figur. |
| 2026-12-02 | Spilleren velger parti. Multiplayer er et fremtidig mål. |
| 2026-12-02 | To moduser: Lærebok (faste parametere) bygges først, Virkelighet (varierende) senere. |
| 2026-12-02 | Ekte partinavn. |
| 2026-12-02 | Satire: innstilling «Full»/«Skole». Skole beholder situasjonshumoren, demper personparodier og legger til faktabokser. |
| 2026-12-02 | Spillet skal være overveldende. Delegering med kostnader er en kjernemekanikk. Årsakskart v0.1: 169 variabler, 424 koblinger (`modell/arsakskart.json`). |
| 2026-12-02 | Prototype v0.1 bygget: vanilla JavaScript uten byggesteg og uten rammeverk. Spillet kjører i nettleseren og hostes som statiske filer (nginx i Docker). Mobil først. |
| 2026-12-02 | Effektivitet er et krav: simuleringen bruker ca. 0,1 ms per kvartal, og serveren gjør bare filoverføring. |
| 2026-12-02 | Første mål: spillbart for utvikleren selv. Prototype i nettleser (TypeScript). Steam-versjonen håndteres senere av egen produksjon. |
| 2026-12-03 | Multiplayer: asynkront med frist (én måned per døgn som standard, kan settes til time, ti minutter eller lyn). Den som ikke trekker i tide, får autopilot. Opposisjonen kan vinne. Kommunene blir en egen dimensjon med ordførere som kan være spillere, KS-forhandlinger hver vår og kommunevalg midt i perioden. Detaljer i MULTIPLAYER.md. |
| 2026-12-03 | Verdensmarkedene har egen tilfeldighet, så du og «sofa-statsministeren» får nøyaktig samme marked. Ettermælet måler bare politikken. |
| 2026-12-03 | Konsekvenssporing: trykk på et tall under «Landet» og følg årsakene bakover til en beslutning, en spak, verden utenfor eller statskassen. Hvert utslag husker hvilken beslutning det kom fra. |
| 2026-12-03 | Seks husholdninger (Kari, Ivar, Amira, Tor, Live og Sondre, Bente) viser hva politikken betyr i kroner per måned og i hverdagen. De er en linse på tallene og påvirker ikke simuleringen. |
| 2026-12-03 | Multiplayer forberedt: alle handlinger er trekk som kan sjekkes og spilles av på nytt fra frø. Plan og åpne valg i MULTIPLAYER.md. |
| 2026-12-03 | v0.4: Ekte flerspiller. En liten Node-server (SQLite, ingen avhengigheter) holder fasiten, og nettleserne bygger samme tilstand fra frø og trekk. Lobby med invitasjonslenke. Opposisjonen stemmer selv, setter prisen for støtte og kan felle regjeringen med mistillit. Da overtar det største partiet som stemte for, og spillet fortsetter. |
| 2026-12-03 | Alle 357 kommuner med ekte tall fra SSB (KOSTRA-regnskap 2025, folketall 2026, sentralitet, eiendomsskatt). SSB publiserer ikke kommunebudsjettene, så regnskapet brukes. De 13 profilkommunene har alltid ekte tall. Hele landet kan slås på ved nytt spill. |
| 2026-12-09 | v0.6: Startscenarier (Strømkrisen, Oljesmellen, Rentesjokket, Krig i Europa, Stille før stormen, eller tilfeldig). Hvert scenario har egen verden og egne startsaker. Verden varierer også litt fra spill til spill, og første kvartal har 5–6 saker i stedet for 16. Partiene har to valgløfter hver. Holdte løfter gir 1,5 prosentpoeng på valgdagen, brutte løfter koster like mye. |
| 2026-12-10 | v0.7: Dagens utfordring. Samme spill for alle samme dag (parti og scenario på rundgang), ett år langt, med dagens aktuelle saker fra innhold/aktuelt.json. Poeng = ettermæle + velgerne. Serveren spiller av trekkene og regner poengene selv, og viser plass, toppliste og hva de andre valgte i hver sak. Aktuelle saker kommer fra dagen etter at de legges inn, og trekkes aldri i vanlige spill. Det er svaret på at alle spill begynner likt, og veien til dagsaktuelle saker også i en Steam-versjon. |
| 2026-12-10 | v0.8: Uka. Kalenderplassene er byttet ut med tid og steder, inspirert av hvordan klassiske livssimulatorer lar deg bruke ukas timer på å reise mellom steder. Verden går fortsatt per kvartal, men hvert kvartal spiller du én arbeidsuke med klokke. Saker, budsjett, Storting, KS, NRK, partiet og kommunebesøk skjer på hvert sitt sted, og reisen tar tid. Spørretimen onsdag kl. 10 er et fast punkt, og helgejobbing sliter. Det knytter systemene sammen: alt konkurrerer om de samme timene. |
| 2026-12-09 | Balansen stilles nå inn med tilfeldige scenarier, slik spillerne møter spillet. Statskassen veier 6 i ettermælet: den ansvarlige har best ettermæle i 17 av 30 spill, populisten i 13. |
| 2026-12-12 | Filene får versjonsmerke ved hver publisering, så mobilen ikke blander gamle og nye filer. |
| 2026-12-12 | GUI-retning: «Brettet» (B) valgt blant tre klikkbare skisser. Uka er bygd om til et brett med gående brikke, klokke og en person i hvert bygg, og hele spillet har fått samme stil. På PC står personen og brettet side om side, på mobil står personen over brettet. Fra alle faner er det en knapp tilbake til brettet. |
| 2026-12-12 | Ingen spiller nå. Bakoverkompatibilitet trengs ikke. Prosjektet pakkes ned og flyttes til utviklerens AI-fabrikk for videre utvikling mot Steam. |
| 2026-12-03 | v0.5: Varsler på mobilen via ntfy (ny måned, påminnelse før fristen, mistillit, avis, valgnatt). Ordførerne kan sende lobbyister rett i statsministerens innboks og danne allianser (Distriktsopprøret, Storbyalliansen) som stemmer samlet i KS-forhandlingene. Hvert år kåres Årets kommune. |
| 2026-12-03 | Balanse: statskassen teller mer i ettermælet (robusthetPerProsent 8 → 10). Populisten og den ansvarlige har nå best ettermæle i like mange spill (15 av 30 hver). Populisten vinner fortsatt valgene. Populært er ikke det samme som godt. |
| 2026-12-03 | Regningen kommer: ny statsgjeld koster renter, og underskudd som skyldes politikken (inkludert oljepenger over dagens uttak) gir inflasjon og svekker handlingsregelen, som gir høyere rente. Ettermælet teller statens formue. Robottestene feiler hvis én strategi har best ettermæle i 90 % av spillene. |

## Åpne spørsmål

- [ ] Motor for Steam-utgivelse avgjøres senere (egen produksjon).
- [ ] Juridisk sjekk av parodier på ekte personer før kommersiell utgivelse.
