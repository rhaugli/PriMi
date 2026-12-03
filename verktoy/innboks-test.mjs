// Hvor full er innboksen gjennom en periode for en spiller som tar 5 saker per kvartal?
import { readFileSync } from 'node:fs';
import { kompiler, nyttSpill, simuler, velg } from '../web/motor.js';
const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), { saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker], stortinget: les('innhold/stortinget.json') });
const rader = Array.from({ length: 16 }, () => []);
for (let seed = 1; seed <= 50; seed++) {
  const S = nyttSpill(M, { seed });
  while (!S.ferdig) {
    rader[S.kvartal].push(S.aktive.filter((a) => a.parkertTil === undefined).length);
    for (const a of S.aktive.filter((a) => a.parkertTil === undefined).sort((x, y) => y.heat - x.heat).slice(0, 5)) velg(M, S, a.id, M.saker[a.id].valg[0].id);
    simuler(M, S);
  }
}
console.log('Kvartal: snitt / min / maks saker i innboksen (50 spill)');
rader.forEach((r, k) => console.log(String(k + 1).padStart(2), (r.reduce((a, b) => a + b, 0) / r.length).toFixed(1).padStart(5), Math.min(...r), Math.max(...r)));
