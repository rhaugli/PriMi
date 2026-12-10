# PriMi – Prime Minister

Politisk og samfunnsøkonomisk strategispill i nettleseren. Konseptet står i KONSEPT.md, filoversikten i README.md.

- Svar alltid på norsk (bokmål).
- Brukeren er ofte på reise og tester på mobilen. Etter hver endring: kjør testene og publiser til docker-maskinen, så brukeren kan teste med en gang.

## Test

```
node verktoy/test-motor.mjs
```

```
node verktoy/server-test.mjs
```

Andre verktøy i `verktoy/`: `opposisjon-test.mjs`, `ordforer-test.mjs`, `innboks-test.mjs`, `ting-test.mjs`, `budsjett-effekt.mjs`, `husholdning-test.mjs`, `kommune-test.mjs`, `dagens-test.mjs`, `uke-test.mjs`, `hent-kommuner.mjs` (henter SSB-tallene på nytt). Flerspiller: MULTIPLAYER.md. Aktuelle saker til Dagens utfordring legges i `innhold/aktuelt.json` (se README). Lokal server: `node verktoy/server.mjs` (port 8080, bare filer). Flerspillerserveren er `node server/server.mjs` (port 8081, bak nginx på /api/).

## Publisering

Spillet kjører som containerne `primi` (nginx, statiske filer, videresender /api/), `primi-server` (flerspiller, SQLite i volumet `primi-data`) og `primi-varsel` (sender varsler til ntfy.sh, den eneste med vei ut) i `/opt/primi` på docker-maskinen 10.0.0.10, port 8080. Publiser fra denne mappen med Bash:

```
tar -cf - --exclude=.git --exclude=node_modules --exclude=data . | /c/Windows/System32/OpenSSH/ssh.exe -o BatchMode=yes rhaugli@10.0.0.10 'tar -xf - -C /opt/primi && cd /opt/primi && docker compose up -d --build'
```

Sjekk etterpå: `curl -s -o /dev/null -w "%{http_code}" http://10.0.0.10:8080/` skal gi 200, og `curl -s http://10.0.0.10:8080/api/helse` skal gi `{"ok":true}`.

Offentlig adresse: https://primi.volleberg.no (Cloudflare-tunnel → localhost:8080, låst med Cloudflare Access). Jeg kommer ikke forbi Access-innloggingen, så brukeren tester selv der.

- Ikke koble containeren til macvlan-nettet infra40: på Docker 25 forsvinner da port 8080.
- Spillet lagres i nettleseren (localStorage). Endringer i lagringsformatet kan ødelegge spill brukeren har i gang. Si fra før du gjør det.
- Flerspillerspill ligger i volumet `primi-data`. Aldri `docker compose down -v`. De spilles av fra trekkene, så endringer i motoren kan endre spill som er i gang (trekk som ikke lenger går, hoppes over). Si fra før store motorendringer mens noen spiller.
- Det interne nettet `intern` har `inhibit_ipv4`, så `primi-server` ikke når verten. Ikke fjern det.
