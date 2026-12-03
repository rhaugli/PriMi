// Viser kommunene, KS-forhandlingene, kommunevalget og meningsmålingen gjennom en periode.
// Bruk: node verktoy/kommune-test.mjs [frø] [strategi: passiv|autopilot]
import { nyttSpill, utfor, autopilot, maling, valgresultat, ksVurder } from '../web/motor.js';
import { lastModell } from './last.mjs';

const M = lastModell();
const seed = +process.argv[2] || 3, strategi = process.argv[3] || 'autopilot';
const S = nyttSpill(M, { seed, parti: 'Arbeiderpartiet' });
const f = (v) => (v >= 0 ? '+' : '') + v.toFixed(2);
while (!S.ferdig) {
  if (strategi === 'autopilot') {
    if (S.kvartal % 4 === 1) {
      const r = ksVurder(M, S, 4, 'eldre');
      console.log(`  KS-krav: ${r.kommuner.map((k) => `${k.navn} ${k.krav}`).join(', ')} → 4 mrd. øremerket eldre gir ${Math.round(r.andelJa * 100)} % ja`);
    }
    autopilot(M, S, { rolle: 'statsminister' });
    autopilot(M, S, { rolle: 'opposisjon', parti: 'frp' });
  }
  const r = utfor(M, S, { t: 'simuler' });
  const kom = r.overskrifter.concat(r.hendelser).filter((o) => /KS|kommune|ROBEK|ordfører|eiendomsskatt|Kommune|Krise|\bvil ha\b/i.test(o));
  if (kom.length) console.log(`Kvartal ${S.kvartal}: ${kom.join(' | ')}`);
}
console.log('\nKommune        økonomi tjenester misnøye eiendomsskatt ordfører');
for (const k of M.kommuner) {
  const st = S.kommuner[k.id];
  console.log(`${k.navn.padEnd(14)} ${f(st.okonomi).padStart(7)} ${f(st.tjenester).padStart(9)} ${f(st.misnoye).padStart(7)} ${String(st.eiendomsskatt).padStart(13)} ${st.ordforer} (${st.parti})${st.robek ? ' ROBEK' : ''}`);
}
const v = valgresultat(M, S);
console.log(`\nValg: ${v.partier.map((p) => `${p.kort} ${p.andel.toFixed(1)} % (${p.mandater})`).join(', ')}`);
console.log(`Gjenvalgt: ${v.gjenvalgt}, ny regjering: ${v.nyRegjering}, trekk logget: ${S.trekk.length}`);
