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
Spillet ligger da på port 8080. Containeren er en nginx som bare sender filer. Den er begrenset til 32 MB minne og en kvart CPU-kjerne, og den bruker langt mindre.

**For å spille utenfra:** Ikke åpne porten direkte i ruteren. To trygge alternativer:
- **Tailscale** (anbefalt for privat bruk): installer på boksen og telefonen. Da når du spillet fra hvor som helst, uten at det er synlig for andre.
- **Cloudflare Tunnel**: gir en vanlig https-lenke du kan dele med andre, uten åpne porter.

Spillet lagres i nettleseren. Et spill på mobilen og et spill på PC-en er derfor to separate spill.

## Filer

| Mappe | Innhold |
|---|---|
| `modell/arsakskart.json` | Årsakskartet: 169 variabler og 426 koblinger |
| `modell/kalibrering.json` | Startverdier, enheter, budsjettspaker og vanskelighetsgrad |
| `innhold/saker.json`, `saker-tilfeldige.json` | Sakene i innboksen, med valg og konsekvenser |
| `innhold/stortinget.json` | Partiene, setene, standpunktene og kravene deres |
| `innhold/regjering.json` | Statsrådene som sender deg saker |
| `web/motor.js` | Simuleringen. Ren logikk, kan kjøres uten nettleser |
| `web/app.js`, `index.html`, `stil.css` | Grensesnittet |
| `verktoy/test-motor.mjs` | Kjører hundrevis av spill med roboter som følger ulike strategier |

Datafilene er uavhengige av motor og grensesnitt, slik at de kan brukes videre i en Steam-versjon.

## Test

```
node verktoy/test-motor.mjs
```
Sjekker at tallene holder seg innenfor rimelige grenser, og sammenligner strategiene passiv, tilfeldig, populist, ansvarlig, gavmild og flink. Testen feiler hvis én strategi har best ettermæle i nesten alle spill.
