# PriMi – Prime Minister

Politisk og samfunnsøkonomisk strategispill i nettleseren. Konseptet står i KONSEPT.md, filoversikten i README.md.

- Svar alltid på norsk (bokmål).
- Brukeren er ofte på reise og tester på mobilen. Etter hver endring: kjør testene og publiser til docker-maskinen, så brukeren kan teste med en gang.

## Test

```
node verktoy/test-motor.mjs
```

Andre verktøy i `verktoy/`: `innboks-test.mjs`, `ting-test.mjs`, `budsjett-effekt.mjs`, `husholdning-test.mjs`, `kommune-test.mjs`. Plan for multiplayer: MULTIPLAYER.md. Lokal server: `node verktoy/server.mjs` (port 8080).

## Publisering

Spillet kjører som containeren `primi` (nginx, statiske filer) i `/opt/primi` på docker-maskinen 10.0.0.10, port 8080. Publiser fra denne mappen med Bash:

```
tar -cf - --exclude=.git --exclude=node_modules . | /c/Windows/System32/OpenSSH/ssh.exe -o BatchMode=yes rhaugli@10.0.0.10 'tar -xf - -C /opt/primi && cd /opt/primi && docker compose up -d --build'
```

Sjekk etterpå: `curl -s -o /dev/null -w "%{http_code}" http://10.0.0.10:8080/` skal gi 200.

Offentlig adresse: https://primi.volleberg.no (Cloudflare-tunnel → localhost:8080, låst med Cloudflare Access). Jeg kommer ikke forbi Access-innloggingen, så brukeren tester selv der.

- Ikke koble containeren til macvlan-nettet infra40: på Docker 25 forsvinner da port 8080.
- Spillet lagres i nettleseren (localStorage). Endringer i lagringsformatet kan ødelegge spill brukeren har i gang. Si fra før du gjør det.
