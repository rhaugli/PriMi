# PriMi – multiplayer

Status (v0.5): **flerspiller virker, med varsler på mobilen.** Opprett et spill under «Spill med andre», del lenken, velg plass i lobbyen og start. Serveren holder fasiten, og hver nettleser bygger samme tilstand fra frø og trekk.

## Beslutninger (2026-12-03)

- **Asynkront med frist.** Et kvartal er tre måneder. Hver måned er en fase med frist. Standard: én måned per døgn, altså tre dager per kvartal og 48 dager per periode. Kan settes til én time, ti minutter eller lynspill (ett minutt).
- **Alle må trekke innen fristen.** Den som ikke rekker det, får trekkene tatt av autopiloten. Trykker alle «Klar» før fristen, går spillet videre med en gang.
- **Opposisjonen kan vinne.** Taper statsministeren valget, danner det største opposisjonspartiet regjering, og spilleren som leder det, blir statsminister i neste periode.
- **Kommunene blir en egen dimensjon.** Hver kommune kan styres av en spiller (ordfører), så antallet spillere kan bli mye større enn ni partier.

## Det som virker nå

| Del | Hvor | Testet |
|---|---|---|
| Alle handlinger er **trekk** som sjekkes og logges | `utfor()` i `web/motor.js` | Avspilling av hele spill gir identisk tilstand |
| **Roller:** statsminister, opposisjonsparti, ordfører | `trekk.av = { rolle, parti/kommune }` | Trekk for andres rolle avvises |
| **Autopilot** for alle roller | `autoTrekk()`, `autopilot()` | Spiller hele perioder uten feil |
| **Rundeklokke**: måneder, frister, «Klar», autopilot ved frist | `web/runde.js` | Multiplayer-prøve i `test-motor.mjs`: tre roller, 16 kvartaler, avspilles likt |
| **Oppslutning per parti** og mandater (Sainte-Laguë) | `maling()`, `mandater()`, `stortingsvalg()` | Synlig under Stortinget og på valgnatten |
| **13 kommuner** med økonomi, eiendomsskatt, tjenester, ROBEK og ordførere | `innhold/kommuner.json`, `kommuneSteg()` | `verktoy/kommune-test.mjs` |
| **KS-forhandlinger** hver vår | `ksKrav()`, `ksVurder()`, trekk `ksTilbud` | Fanen «Kommuner» |
| **Kommunevalg** midt i perioden | `kommunevalg()` | Ordførere skifter parti etter misnøye og regjeringens popularitet |
| **Kommunesaker** i innboksen (krisebrev, prosjekter, eiendomsskatt-opprør, tvangssammenslåing) | sakmaler i `kommuner.json` | Én sak per mal og kommune, 45 i alt |
| **Samme marked for alle** | egen tilfeldighet for verdensmarkedene | Fondet ender likt for alle strategier med samme frø |
| **Server, lobby og invitasjoner** | `server/`, `web/flerspiller.js` | `verktoy/server-test.mjs`: et helt spill med falsk klokke, juks som avvises, og omstart |
| **Opposisjonen stemmer selv** over budsjett, reformer og mistillit | trekk `stem` | Partier uten egen stemme følger formelen (partisekretæren) |
| **Partienes pris for støtte** | trekk `krav` | Låses mens partiet har en avtale med regjeringen |
| **Mistillit og regjeringsskifte** uten valg | trekk `mistillit`, `regjeringsskifte()` | `verktoy/opposisjon-test.mjs`: FrP feller Ap og vinner valget |
| **Avstemning når kvartalet er over** når andre spillere sitter i Stortinget | `leggFrem` legger forslaget i `S.forslag` | Enspiller stemmer fortsatt med en gang |
| **Alle 357 kommuner** med ekte tall fra SSB | `innhold/kommuner-alle.json` | Kan velges i lobbyen og ved nytt enspillerspill |
| **Varsler på mobilen** via ntfy | `varsel/`, `Spillverden.varsel()` | Slås på i menyen. Testet mot ntfy.sh |
| **Lobbyisme** og **allianser** for ordførerne, **Årets kommune** | trekk `lobby`, `allianse` | `verktoy/ordforer-test.mjs` |

## Tidsmodellen

Et kvartal har tre måneder (`MANEDER` i `runde.js`):

| Måned | Navn | Hva skjer | Trekk som er lov |
|---|---|---|---|
| 1 | Innboks og utspill | Nye saker. Statsministeren tar eller delegerer. Opposisjonen kommer med utspill. Ordførerne sender krav. | `velg`, `angre`, `utspill`, `kommuneKrav`, `eiendomsskatt` |
| 2 | Forhandlinger | Budsjett om vår og høst, reformforslag, avtaler med partiene, KS-forhandlinger om våren | budsjett, reformer, avtaler, `ksTilbud`, `kommuneKrav` |
| 3 | Vedtak | Reformene stemmes over. Når fristen går ut, simuleres kvartalet og alle får avisen. | `leggFrem`, `velg`, `angre`, `eiendomsskatt` |

Tempo: `dag` (standard), `time`, `ti`, `lyn`. Vertsspilleren velger når spillet opprettes. Nedtelling vises i toppen («2 t 14 min igjen»).

**Autopiloten har navn og personlighet.** Den gjør trygge, kjedelige valg:

| Rolle | Autopilot | Gjør |
|---|---|---|
| Statsminister | Statssekretæren | Tar brennende saker med standardvalget og sender resten til ekspertgruppe. Tilbyr KS medianen av kravene. |
| Opposisjonsparti | Partisekretæren | Kommer med ett utspill på partiets hjertesak |
| Ordfører | Kommunedirektøren | Øker eiendomsskatten ved krise, kutter den i gode tider |

Bruker en spiller autopiloten tre ganger på rad, skriver avisen om det: «Hvor er statsministeren?» Det kommer med en mediestorm for statsministeren, partiuro for en opposisjonsleder og misnøye i kommunen for en ordfører.

## Rollene

### Statsminister (1)
Alt som finnes i enspiller. Vinner ved gjenvalg og godt ettermæle.

### Opposisjonsledere (opptil 8, ett per parti)
- **Utspill** (ett per kvartal): et tema (marked, klima, distrikt, orden). Treffer best på partiets hjertesak. Gir partiet velgere og regjeringen litt dårlig presse.
- **Stemmer selv** over budsjett, reformforslag og mistillit, i måned 2 og 3. Stemmer partiet ikke, stemmer partisekretæren etter partiets syn.
- **Setter prisen** for støtte: hvilken budsjettpost partiet krever, og hvor mye (opptil halvannen indeksenhet). Regjeringen kjøper stemmen med en avtale.
- **Mistillitsforslag** (måned 1 og 2, ett per år): stemmes over når kvartalet er over. Over 84 stemmer feller regjeringen. Det største partiet som stemte for, danner ny regjering og overtar staten som den er. Spilleren som leder det partiet, blir statsminister. Slår forslaget feil, taper partiet velgere. Partier uten spiller stemmer for når regjeringen er upopulær og mediestormen raser, men ikke hvis de nettopp har fått en avtale.
- Vinner ved å bli største parti og danne regjering, eller ved å få mest makt i Stortinget (vippeposisjon gir poeng).

### Ordførere (én per kommune, 13 eller alle 357)
- **Eiendomsskatt** 0–7 promille. Penger til kommunen, sinne hos huseierne.
- **KS-krav**: hvor mye kommunen krever i vårens forhandlinger. Krever du for mye, faller avtalen, og alle taper.
- **Lobbyisme** (måned 1, én gang i året): et PR-byrå legger saken «Lobbyister fra …» rett i statsministerens innboks med krav om ekstra penger. Byrået koster kommunen litt. Saken lages for alle kommuner, ikke bare profilkommunene.
- **Partilojalitet** *(neste steg)*: ordførere fra et parti kan presse partiets stortingsgruppe i saker som treffer kommunen. Ordførerne blir dermed en maktfaktor for opposisjonslederne.
- **Allianser** (måned 1 og 2): Distriktsopprøret (utkantkommuner) og Storbyalliansen (sentrale kommuner). Alle medlemmene stemmer likt i KS-forhandlingene, etter flertallet målt i vekt. Kommuner uten spiller av samme slag blir med av seg selv når de er misfornøyde med staten, så en allianse kan vokse til over hundre kommuner. Uten spillere finnes ingen allianser.
- **Sammenslåing** *(ikke bygget)*: to ordfører-spillere kan forhandle om å slå sammen kommunene. Den nye kommunen skal ha et navn, og navnet stemmes over. Krever at kommunelista kan endres underveis, og det er en større ombygging.
- Vinner ved fornøyde innbyggere, sunn økonomi og gjenvalg ved kommunevalget. Hvert år kåres **Årets kommune**: den som har kommet seg mest i løpet av året. En ordfører med spiller som vinner, får mer fornøyde innbyggere.

### Ekstra roller (ideer)
- **Redaktør i Riksavisen**: velger forsiden blant ukens saker og kan publisere lekkasjer. Avgjør hva folk tror har skjedd.
- **Sentralbanksjef**: setter renten innenfor et bånd rundt det modellen foreslår. Kan være uenig med regjeringen offentlig.
- **KS-leder**: velges blant ordførerne og forhandler på vegne av alle.

## Kommunene

- **Modell:** Hver kommune følger den nasjonale kommuneøkonomien i årsakskartet, pluss sitt eget:
  - skattegrunnlag (rike kommuner svinger med konjunkturen)
  - eldrebølge
  - sentralisering
  - næringen kommunen lever av (olje, industri, turisme, landbruk)
  - egen eiendomsskatt
  - ekstra penger fra staten, som ebber ut
- **Tilbake til landet:** Misnøye i kommunene gir protestvelgere, og eiendomsskatt gir høyere boutgifter. Bytter ordførerne parti, flytter det velgere.
- **KS-forhandlingene:** Hver kommune har et krav som avhenger av økonomien, behovet og om ordføreren er fra regjeringspartiet. Tilbudet vedtas hvis kommuner med over halvparten av vekten (kvadratroten av folketallet) sier ja. Øremerking liker bare de som trenger akkurat det. Ignoreres KS, får kommunene null, og ordførerne raser.
- **Kommunevalget** kommer to år før stortingsvalget. Ordførere fra regjeringspartiet kan tape når kommunen er misfornøyd og regjeringen upopulær. Det motsatte skjer når regjeringen står sterkt.
- **Alle 357 kommuner** (`innhold/kommuner-alle.json`, laget av `verktoy/hent-kommuner.mjs`): folketall 1.1.2026, andel over 67, sentralitet, KOSTRA-regnskap 2025 (driftsinntekter, frie inntekter, skatt, driftsresultat, disposisjonsfond, lånegjeld, sektorer) og eiendomsskatt. SSB publiserer ikke kommunebudsjettene, så regnskapet brukes. Driftsresultat, fond og gjeld gir hver kommune en «basis» som trekker økonomien hele spillet. De 13 profilkommunene har alltid ekte tall og egne saker. Resten får oppdiktede ordførere og vises bare ved søk. ROBEK og kommunevalg telles for dem i stedet for å få egne overskrifter.
- En ordfører med spiller som taper kommunevalget, blir sittende som «fungerende». Ingen andre ville ha jobben.

## Serveren

- **Serveren holder fasiten.** Klientene sender trekk med rolle. Serveren sjekker fase (`lovligNa`) og rolle (`utfor`) og lagrer trekket. Tilstanden kan alltid bygges på nytt fra frø og trekk, og et øyeblikksbilde per kvartal gjør det raskt.
- **Liten Node-server** uten rammeverk, og **SQLite** (`node:sqlite`) med tabellene `spill`, `spillere` og `trekk`, i en egen container `primi-server`. nginx sender `/api/` videre dit. `motor.js` og `runde.js` brukes uendret.
- **API:** `POST /api/spill` (opprett), `GET /api/spill/KODE?fra=N` (status og nye trekk), `POST …/bli-med`, `…/plass`, `…/start`, `…/trekk`, `…/klar`.
- **Nettleseren** sender egne trekk og viser dem med en gang. Kommer andres trekk imellom, bygges tilstanden på nytt fra trekkene. Et fingeravtrykk av tilstanden avslører om nettleser og server er i utakt (for eksempel etter en ny versjon), og da lastes siden på nytt.
- **Klokken:** serveren sjekker fristene hvert minutt (`skalVidere`). Ved frist kjører den autopiloten for dem som ikke er klare (`videre` gir listen) og simulerer når måned 3 er over.
- **Utsnitt** *(ikke bygget)*: i dag får alle hele tilstanden, fordi nettleseren regner selv. Opposisjonen ser ikke innboksen i grensesnittet, men en teknisk spiller kan lese den. Godt nok mellom venner.
- **Varsler:** gjennom ntfy. Hver spiller som slår på varsler, får et hemmelig emne og abonnerer i ntfy-appen eller på ntfy.sh i nettleseren. Spillserveren sender til varselkontoret (`primi-varsel`), som sender videre til ntfy.sh. Varsler kommer når spillet starter, når en ny måned starter (med forsiden når avisen er ute), når en sjettedel av fristen gjenstår (bare i døgn- og timetempo, til dem som ikke er klare), ved mistillit mot regjeringen og på valgnatten.
- **Innlogging:** Cloudflare Access slipper bare inn dem du har gitt tilgang. Inne i spillet kjennes spillerne igjen på et hemmelig token per spill, som nettleseren får når den blir med. Ingen passord. Invitasjon skjer med en lenke.
- **Sikkerhet:**
  - Servercontaineren sitter på et internt nett uten IP-adresse på verten. Den når verken internett, hjemmenettet eller verten, bare nginx (testet).
  - Grense på størrelse (4 kB) og antall forespørsler (120 i minuttet, 10 nye spill i timen).
  - Bare trekk som kan valideres. Rollen settes av serveren, aldri av nettleseren. Ingen fritekst utenom spillernavn.
  - Brannmurregelen i README («Sikring») gjelder fortsatt nginx-containeren og bør kjøres før Cloudflare Access eventuelt fjernes.

## Rekkefølge videre

1. ✅ Trekk, avspilling, roller, autopilot, rundeklokke, oppslutning per parti, kommuner, KS og kommunevalg.
2. ✅ **Opposisjonen stemmer selv**: avstemninger når kvartalet er over, mistillit og partienes krav som trekk.
3. ✅ **Regjeringsskifte uten å avslutte spillet**: perioden fortsetter med ny statsminister, og staten overtas som den er.
4. ✅ **Server, lobby og invitasjoner**: opprett spill, velg tempo, del lenke, velg plass.
5. ✅ **Alle 357 kommuner** med ekte tall fra SSB.
6. ✅ **Varsler** på mobilen via ntfy.
7. ✅ **Ordfører-trekk**: lobbyisme, allianser og Årets kommune. Sammenslåing gjenstår.
8. **Ekstra roller**: redaktør, sentralbanksjef, KS-leder.
9. **Bli med etter start**: i dag stenges lobbyen når spillet starter.

## Åpne spørsmål

- **Hvor mange perioder?** Forslag: spillet går til noen har vunnet to valg, eller etter tre perioder.
- **Poeng på tvers av roller**: skal en ordfører kunne «vinne» over statsministeren? Forslag: hver rolle har sin egen rangering, og det er ingen felles vinner.
- **Bytte rolle underveis**: kan en ordfører stille til Stortinget ved neste valg og bli partileder? Det er morsomt, men komplisert. Det kan vente.
