# PriMi – multiplayer

Status: **motoren er klar for flere spillere: roller, frister, autopilot og avspilling er på plass. Serveren er ikke bygget.** Kommunene, KS-forhandlingene, kommunevalget og oppslutningen per parti kan allerede spilles mot datamaskinen.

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
- **Stemmer selv** over budsjett og reformer i stedet for formelen. *(neste steg)*
- **Setter prisen** for støtte: partiets krav i budsjettforhandlingene kan endres hvert kvartal. *(neste steg)*
- **Mistillitsforslag**: koster mye, krever flertall. Faller regjeringen, blir det regjeringsskifte uten valg. *(neste steg)*
- Vinner ved å bli største parti og danne regjering, eller ved å få mest makt i Stortinget (vippeposisjon gir poeng).

### Ordførere (én per kommune, i dag 13, kan bli 356)
- **Eiendomsskatt** 0–7 promille. Penger til kommunen, sinne hos huseierne.
- **KS-krav**: hvor mye kommunen krever i vårens forhandlinger. Krever du for mye, faller avtalen, og alle taper.
- **Lobbyisme** *(neste steg)*: send en sak rett i statsministerens innboks. Det koster ordførerens egen kapital.
- **Partilojalitet** *(neste steg)*: ordførere fra et parti kan presse partiets stortingsgruppe i saker som treffer kommunen. Ordførerne blir dermed en maktfaktor for opposisjonslederne.
- **Allianser** *(neste steg)*: ordførere kan gå sammen i KS-forhandlingene («Distriktsopprøret», «Storbyalliansen»).
- **Sammenslåing** *(neste steg)*: to ordfører-spillere kan forhandle om å slå sammen kommunene. Den nye kommunen skal ha et navn, og navnet stemmes over.
- Vinner ved fornøyde innbyggere, sunn økonomi og gjenvalg ved kommunevalget. Hvert år kåres «Årets kommune».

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
- **Skalering til alle 356 kommuner:** datafila kan genereres fra SSB (folketall, skatteinngang, aldersfordeling, sentralitet). Kommuner uten spiller styres av kommunedirektøren. I et stort spill kan bare kommunene med spillere vises på kartet, mens resten slås sammen til «resten av landet».

## Teknisk skisse for serveren

- **Serveren holder fasiten.** Klientene sender trekk med rolle. Serveren sjekker fase (`lovligNa`) og rolle (`utfor`) og lagrer trekket. Tilstanden kan alltid bygges på nytt fra frø og trekk, og et øyeblikksbilde per kvartal gjør det raskt.
- **Liten Node-server** uten rammeverk, og **SQLite** med tabellene `spill`, `spillere` og `trekk`, i en egen container `primi-server`. nginx sender `/api/` videre dit. `motor.js` og `runde.js` brukes uendret.
- **Klokken:** serveren sjekker fristene hvert minutt (`skalVidere`). Ved frist kjører den autopiloten for dem som ikke er klare (`videre` gir listen) og simulerer når måned 3 er over.
- **Utsnitt:** hver spiller får bare se det rollen ser (`utsnitt(S, rolle)`). Opposisjonen ser ikke statsministerens innboks. Ordføreren ser sin egen kommune i detalj og de andre grovt.
- **Varsler:** web-push til mobilen når det er din tur, når fristen nærmer seg og når avisen er ute. E-post som reserve.
- **Innlogging:** Cloudflare Access har allerede identifisert brukeren. Serveren leser e-posten fra Access-headeren og sjekker signaturen. Spillet trenger ingen egne passord. Invitasjon skjer med en lenke.
- **Sikkerhet før serveren går på nett:**
  - Brannmurregelen i README («Sikring») må være kjørt.
  - Grense for hvor store og hvor hyppige forespørslene kan være.
  - Bare trekk som kan valideres, ingen fritekst. Chat og meldinger mellom spillere kommer først når det finnes moderering, og vises alltid escapet.
  - CSP-en (`connect-src 'self'`) tillater allerede `/api/`.

## Rekkefølge videre

1. ✅ Trekk, avspilling, roller, autopilot, rundeklokke, oppslutning per parti, kommuner, KS og kommunevalg.
2. **Opposisjonen stemmer selv**: avstemninger over tid i stedet for med en gang, mistillit, partienes krav som trekk.
3. **Regjeringsskifte uten å avslutte spillet**: perioden fortsetter med ny statsminister, og staten overtas som den er.
4. **Server, lobby og invitasjoner**: opprett spill, velg tempo, del lenke, velg rolle.
5. **Varmt sete**: flere roller på samme mobil, for å teste uten server.
6. **Flere ordfører-trekk**: lobbyisme, allianser, sammenslåing og Årets kommune.
7. **Alle 356 kommuner** fra SSB-data.
8. **Ekstra roller**: redaktør, sentralbanksjef, KS-leder.

## Åpne spørsmål

- **Hvor mange perioder?** Forslag: spillet går til noen har vunnet to valg, eller etter tre perioder.
- **Poeng på tvers av roller**: skal en ordfører kunne «vinne» over statsministeren? Forslag: hver rolle har sin egen rangering, og det er ingen felles vinner.
- **Bytte rolle underveis**: kan en ordfører stille til Stortinget ved neste valg og bli partileder? Det er morsomt, men komplisert. Det kan vente.
