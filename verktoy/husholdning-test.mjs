// Viser hva husholdningene merker etter en periode med ulike strategier.
// Bruk: node verktoy/husholdning-test.mjs [frø]
import { readFileSync } from 'node:fs';
import { kompiler, nyttSpill, simuler, velg } from '../web/motor.js';
import { regnHusholdning, sitat, stemmeTekst } from '../web/husholdninger.js';

const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), { saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker], stortinget: les('innhold/stortinget.json') });
const H = les('innhold/husholdninger.json');
const seed = +process.argv[2] || 3;

const STRAT = {
  passiv: () => {},
  gavmild: (S) => { if (S.kvartal === 1) Object.assign(S.spaker, { spak_inntektsskatt: -2, spak_trygd: 15, spak_matmoms: 10, spak_drivstoff: -1, spak_oljepenger: 3.6 }); },
  stram: (S) => { if (S.kvartal === 1) Object.assign(S.spaker, { spak_inntektsskatt: 2, spak_trygd: -15, spak_elavgift: 25, spak_landbruk: -3 }); },
  norgespris: (S) => { if (S.kvartal === 0) velg(M, S, 'strom', M.saker.strom.valg.find((v) => v.formel === 'norgespris').id); },
};
for (const [navn, f] of Object.entries(STRAT)) {
  const S = nyttSpill(M, { seed });
  while (!S.ferdig) { f(S); simuler(M, S); }
  console.log(`\n== ${navn} (frø ${seed}) ==`);
  for (const h of H.husholdninger) {
    const r = regnHusholdning(M, S, h);
    const poster = r.poster.filter((p) => Math.abs(p.kr) >= 50).map((p) => `${p.navn} ${Math.round(p.kr)}`).join(', ');
    console.log(`${h.navn.padEnd(15)} ${String(Math.round(r.sum)).padStart(6)} kr/mnd  stemning ${r.stemning.toFixed(2).padStart(5)}  ${stemmeTekst(r.stemning)}`);
    console.log(`   ${poster}`);
    console.log(`   «${sitat(H, S, r)}»`);
  }
}
