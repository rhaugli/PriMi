# PriMi – Prime Minister

*Det er lett å styre et land. Helt til noen må betale regningen.*

Politisk og samfunnsøkonomisk strategispill. Konseptet står i [KONSEPT.md](KONSEPT.md).

## Spill på denne PC-en

```
node verktoy/server.mjs
```
Åpne http://localhost:8080

**Mobil på samme wifi:** kjør `node verktoy/server.mjs --lan` og åpne `http://<PC-ens IP>:8080` på telefonen.

## Docker-boksen

Kopier mappen til boksen og kjør:
```
docker compose up -d --build
```
Spillet ligger da på port 8080. To containere:
- **primi**: nginx som sender filene og videresender `/api/`. Den er begrenset til 32 MB minne og en kvart CPU-kjerne.
- **primi-server**: flerspillerserveren (Node 24 uten avhengigheter, SQLite i volumet `primi-data`). Den har ingen porter ut og når bare nginx og varselkontoret.
- **primi-varsel**: varselkontoret. Tar imot varsler fra spillserveren og sender dem til ntfy.sh, som lager push-varsel på mobilen. Den eneste containeren med vei ut på internett.

**Sikring:** nginx kjører uten root (bruker 101), med skrivebeskyttet filsystem, uten Linux-rettigheter (`cap_drop: ALL`) og med `no-new-privileges`. Bare GET og HEAD er tillatt for filene, og en Content-Security-Policy hindrer fremmede skript. Nettverket `br-primi` har ikke NAT, så containeren når verken internett eller hjemmenettet. Hold nginx-versjonen i `Dockerfile` oppdatert.

Flerspillerserveren har samme herding (bruker `node`, skrivebeskyttet, `cap_drop: ALL`). Den sitter bare på det interne nettet `br-primi-int` (`internal: true`, og broen har ingen IP-adresse på verten). Den når derfor verken internett, hjemmenettet eller selve verten, bare nginx. Testet 2026-12-03. Spillerne kjennes igjen på et hemmelig token per spill. Forespørslene er begrenset i størrelse (4 kB) og antall (120 i minuttet, 10 nye spill i timen), og bare trekk som motoren kan validere, godtas. Det finnes ingen fritekst utenom spillernavn (maks 30 tegn, vises alltid escapet).

**Varselkontoret** (`primi-varsel`) må nå ntfy.sh og sitter derfor på et vanlig nett med NAT (`br-primi-ut`). Den når internett, hjemmenettet og verten. Til gjengjeld er den liten (ett skript på 50 linjer), tar bare imot fra spillserveren over det interne nettet og godtar bare korte meldinger til hemmelige `primi-`-emner med lenke tilbake til spillet. Vil du stramme inn, kan brannmurregelen under også gjelde `br-primi-ut` for trafikk til hjemmenettet. Det krever sudo.

Vertsmaskinen selv kan nginx-containeren likevel nå (SSH, Plex osv.). Det stenges med en brannmurregel som krever sudo. Kjør én gang på docker-boksen:
```
sudo tee /etc/systemd/system/primi-brannmur.service >/dev/null <<'EOF'
[Unit]
Description=Hindre PriMi-containeren i å åpne tilkoblinger til verten
After=network.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/iptables -I INPUT -i br-primi -m conntrack --ctstate NEW -j DROP
ExecStop=/usr/sbin/iptables -D INPUT -i br-primi -m conntrack --ctstate NEW -j DROP

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now primi-brannmur
```
Regelen stopper bare nye tilkoblinger *fra* containeren. Tunnelen og nettleseren når fortsatt spillet.

**For å spille utenfra:** Ikke åpne porten direkte i ruteren. To trygge alternativer:
- **Tailscale** (anbefalt for privat bruk): installer på boksen og telefonen. Da når du spillet fra hvor som helst, uten at det er synlig for andre.
- **Cloudflare Tunnel**: gir en vanlig https-lenke du kan dele med andre, uten åpne porter.

Enspillerspill lagres i nettleseren. Et spill på mobilen og et spill på PC-en er derfor to separate spill. Flerspillerspill lagres på serveren.

## Filer

| Mappe | Innhold |
|---|---|
| `modell/arsakskart.json` | Årsakskartet: 169 variabler og 426 koblinger |
| `modell/kalibrering.json` | Startverdier, enheter, budsjettspaker og vanskelighetsgrad |
| `innhold/saker.json`, `saker-tilfeldige.json` | Sakene i innboksen, med valg og konsekvenser |
| `innhold/stortinget.json` | Partiene, setene, standpunktene og kravene deres |
| `innhold/regjering.json` | Statsrådene som sender deg saker |
| `innhold/husholdninger.json` | Husholdningene og hva de sier |
| `innhold/scenarier.json` | Startscenariene: verden ved start, startsaker og scenarioenes egne saker |
| `innhold/kommuner.json` | Kommunene, ordførerne og sakmalene for kommunesaker |
| `web/motor.js` | Simuleringen. Ren logikk, kan kjøres uten nettleser. Alle handlinger går gjennom trekk (`utfor`) |
| `web/husholdninger.js` | Regner ut lommeboka og hverdagen til husholdningene |
| `web/runde.js` | Rundeklokken for flerspiller: måneder, frister og autopilot |
| `web/flerspiller.js` | Nettverksdelen av flerspiller i nettleseren |
| `server/spill.mjs`, `server/server.mjs` | Flerspillerserveren: lobby, plasser, trekk, frister, autopilot, varsler og lagring i SQLite |
| `varsel/varsel.mjs` | Varselkontoret: sender varsler videre til ntfy.sh |
| `innhold/kommuner-alle.json` | Alle 357 kommuner med ekte tall fra SSB: folketall, eldre, sentralitet, regnskap 2025 og eiendomsskatt |
| `verktoy/hent-kommuner.mjs` | Henter kommunetallene fra SSB på nytt (kjør hvert år når nytt regnskap er ute) |
| `web/app.js`, `index.html`, `stil.css` | Grensesnittet |
| `verktoy/test-motor.mjs` | Kjører hundrevis av spill med roboter som følger ulike strategier |
| `verktoy/husholdning-test.mjs` | Viser hva husholdningene merker med ulike strategier |
| `verktoy/kommune-test.mjs` | Følger kommunene, KS-forhandlingene, kommunevalget og målingene gjennom en periode |
| `verktoy/opposisjon-test.mjs` | Opposisjonen spiller selv: krav, stemmer, mistillit og regjeringsskifte |
| `verktoy/server-test.mjs` | Tester flerspillerserveren uten nett, med falsk klokke |
| `verktoy/ordforer-test.mjs` | Ordførerne spiller selv: lobbyisme, allianser og Årets kommune, med alle kommuner |
| `verktoy/last.mjs` | Laster modell og innhold for verktøyene |
| `MULTIPLAYER.md` | Flerspiller: hva som virker, og planen videre |

Datafilene er uavhengige av motor og grensesnitt, slik at de kan brukes videre i en Steam-versjon.

## Test

```
node verktoy/test-motor.mjs
```
Sjekker at tallene holder seg innenfor rimelige grenser, og sammenligner strategiene passiv, tilfeldig, populist, ansvarlig, gavmild og flink med tilfeldige startscenarier. Testen feiler hvis én strategi har best ettermæle i nesten alle spill, hvis et spill ikke kan spilles av likt på nytt fra trekkloggen, eller hvis ugyldige trekk slipper gjennom. Den spiller også en multiplayer-prøve med tre roller, rundeklokke og autopilot, og en prøve der opposisjonen feller regjeringen med mistillit.

```
node verktoy/server-test.mjs
```
Spiller et helt flerspillerspill mot serverlogikken med falsk klokke: lobby, roller, juks som skal avvises, frister, autopilot og omstart.
