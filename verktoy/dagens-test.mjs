// Dagens utfordring: samme spill for alle samme dag, fire kvartaler, poeng.
// Sjekker at oppsettet følger datoen, at aktuelle saker kommer med fra dagen etter, at spillet kan spilles av
// (det gjør serveren for å sjekke poengene), og at ingen strategi vinner nesten hver dag.
// Bruk: node verktoy/dagens-test.mjs [antall dager]
import { nyttSpill, utfor, spillAv, dagensOppsett, dagensResultat, dagensValg, dagensDato, DELEGERING } from '../web/motor.js';
import { pathToFileURL } from 'node:url';
import { lastModell } from './last.mjs';

const M = lastModell();
const N = +process.argv[2] || 30;
let feil = 0;
const sjekk = (ok, tekst) => { if (!ok) { console.log('FEIL:', tekst); feil++; } };

const POP = { opplevd_okonomi: 1, opplevd_rettferd: 1, opplevd_helse: 1, trygghet: 1, mediestorm: -1, protestparti: -1, skandaler: -1, boutgifter: -1 };
const ANS = { produktivitet: 1, humankapital: 1, laerermangel: -1, fastlege: -1, gjeng: -1, handlingsregel: 1, skandaler: -1, digitalisering: 1, byrakrati: -1, beredskap: 1, matpris: -1 };

export function spillDagens(oppsett, strategi) {
  const S = nyttSpill(M, oppsett);
  while (!S.ferdig) {
    if (strategi !== 'passiv') {
      for (const a of S.aktive.slice().sort((p, q) => q.heat - p.heat)) {
        if (a.parkertTil !== undefined) continue;
        const sak = M.saker[a.id];
        let valg;
        if (strategi === 'standard') valg = (sak.valg.find((v) => v.standard) || sak.valg[0]).id;
        else if (strategi === 'tilfeldig') valg = sak.valg[(S.seed + a.id.length + S.kvartal) % sak.valg.length].id;
        else {
          const vekt = strategi === 'ansvarlig' ? ANS : POP;
          const poeng = (o) => (o.effekter || []).reduce((s, e) => s + (vekt[e.var] || 0) * e.v * (e.q === -1 ? 3 : Math.min(e.q, 4) / 4), 0)
            - (strategi === 'ansvarlig' ? (o.engangs || 0) / 5 + (o.kostAar || 0) / 2 : 0);
          valg = sak.valg.slice().sort((p, q) => poeng(q) - poeng(p))[0].id;
        }
        if (S.ko.length >= 5) valg = 'del:' + (sak.kommune ? 'kommunene' : 'ekspertgruppe');
        utfor(M, S, { t: 'velg', sak: a.id, valg });
      }
      if (strategi === 'populist' && S.kvartal === 1) {
        utfor(M, S, { t: 'spak', id: 'spak_inntektsskatt', verdi: -2 });
        utfor(M, S, { t: 'spak', id: 'spak_oljepenger', verdi: 3.4 });
      }
    }
    utfor(M, S, { t: 'simuler' });
  }
  return S;
}

// Testene kjører bare når filen startes direkte (servertesten låner spillDagens).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Oppsettet følger datoen, og to dager etter hverandre er forskjellige.
  const a = dagensOppsett(M, '2026-12-10'), b = dagensOppsett(M, '2026-12-10'), c = dagensOppsett(M, '2026-12-11');
  sjekk(JSON.stringify(a) === JSON.stringify(b), 'samme dato ga forskjellig oppsett');
  sjekk(a.seed !== c.seed && (a.parti !== c.parti || a.scenario !== c.scenario), 'to dager på rad ga samme spill');
  // Aktuelle saker: med fra dagen etter, ikke samme dag, ikke etter tre uker.
  for (const akt of M.aktuelle) {
    const dag = (d) => new Date(Date.parse(akt.dato + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10);
    sjekk(!dagensOppsett(M, akt.dato).dagens.saker.includes(akt.id), `${akt.id} er med samme dag`);
    const neste = dagensOppsett(M, dag(1)).dagens.saker;
    sjekk(neste.includes(akt.id) || neste.length === 2, `${akt.id} er ikke med dagen etter`);
    sjekk(!dagensOppsett(M, dag(22)).dagens.saker.includes(akt.id), `${akt.id} er med etter tre uker`);
  }
  sjekk(/^\d{4}-\d{2}-\d{2}$/.test(dagensDato()), 'dagensDato har feil format');
  sjekk(dagensDato(Date.parse('2026-12-10T23:30:00Z')) === '2026-12-11', 'dagen skifter ikke ved midnatt norsk tid');

  // Spill mange dager med noen strategier. Ingen skal vinne nesten hver dag, og poengene skal spre seg.
  const STRAT = ['passiv', 'standard', 'tilfeldig', 'populist', 'ansvarlig'];
  const vinner = {}, sum = Object.fromEntries(STRAT.map((s) => [s, { p: 0, e: 0, v: 0 }]));
  const start = Date.parse('2026-12-05T12:00:00Z');
  let min = Infinity, maks = -Infinity;
  for (let d = 0; d < N; d++) {
    const dato = new Date(start + d * 864e5).toISOString().slice(0, 10);
    const opp = dagensOppsett(M, dato);
    const res = {};
    for (const st of STRAT) {
      const S = spillDagens(opp, st);
      sjekk(S.kvartal === 4 && S.ferdig, `${dato} ${st}: spillet varte ikke fire kvartaler`);
      const r = dagensResultat(M, S);
      res[st] = r.poeng;
      sum[st].p += r.poeng; sum[st].e += r.ettermale; sum[st].v += r.velgere;
      min = Math.min(min, r.poeng); maks = Math.max(maks, r.poeng);
      if (d === 0 && st === 'standard') {
        // Avspilling (slik serveren sjekker poengene) gir samme tilstand og samme poeng.
        const kopi = spillAv(M, opp, S.trekk);
        sjekk(JSON.stringify(kopi) === JSON.stringify(S), 'avspilling ga en annen tilstand');
        const valg = dagensValg(S);
        sjekk(S.startSaker.every((id) => valg[id]), 'dagensValg mangler startsaker');
        console.log(`${dato}: ${opp.parti}, ${opp.scenario}, aktuelle: ${opp.dagens.saker.join(', ') || 'ingen'}, startsaker: ${S.startSaker.length}`);
      }
    }
    const best = STRAT.reduce((x, y) => (res[y] > res[x] ? y : x));
    vinner[best] = (vinner[best] || 0) + 1;
  }
  console.log('Snitt per strategi (poeng = ettermæle + velgere):');
  for (const st of STRAT) console.log(' ', st.padEnd(10), String(Math.round(sum[st].p / N)).padStart(5), '=', String(Math.round(sum[st].e / N)).padStart(4), '+', String(Math.round(sum[st].v / N)).padStart(4));
  console.log('Best per dag:', vinner, `· poeng fra ${min} til ${maks}`);
  const dom = Object.entries(vinner).find(([, n]) => n >= 0.9 * N);
  sjekk(!dom, `«${dom?.[0]}» vinner nesten hver dag`);
  sjekk((vinner.passiv || 0) < 0.3 * N, 'å ikke gjøre noe vinner for ofte');

  // Et trekk etter slutt avvises.
  const S = spillDagens(a, 'standard');
  sjekk(utfor(M, S, { t: 'simuler' })?.feil, 'trekk etter slutt ble godtatt');
  sjekk(DELEGERING.ekspertgruppe, 'delegering mangler');

  console.log(feil ? `${feil} feil.` : 'Dagens utfordring: alt ok.');
  if (feil) process.exitCode = 1;
}
