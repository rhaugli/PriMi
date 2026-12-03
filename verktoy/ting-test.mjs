// Hvordan stemmer partiene over typiske forslag? Sjekker at ingen side alltid vinner.
import { readFileSync } from 'node:fs';
import { kompiler, nyttSpill, stemmer } from '../web/motor.js';
const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), { saker: [], stortinget: les('innhold/stortinget.json') });
const forslag = {
  'Skattekutt 2 pp': { spak_inntektsskatt: -2 },
  'Skatteøkning 2 pp': { spak_inntektsskatt: 2 },
  'Helse +10 mrd': { spak_helse: 10 },
  'CO2-avgift opp': { spak_co2: 1 },
  'Pensjonsalder +2': { spak_pensjonsalder: 1 },
  'Kommunereform': { spak_kommunereform: 1 },
  'Fjern bompenger': { spak_bompenger: -2 },
  'Ulv: halver': { spak_ulv: 1 },
  'Drivstoff -1 kr': { spak_drivstoff: -1 },
  'Minstelønn lav': { spak_minstelonn: 1 },
};
for (const parti of ['KrF', 'Høyre', 'Arbeiderpartiet']) {
  const S = nyttSpill(M, { seed: 1, parti, utenSaker: true });
  console.log(`\n== Regjering: ${parti} ==`);
  for (const [navn, e] of Object.entries(forslag)) {
    const r = stemmer(M, S, e);
    const v = (k) => r.partier.filter((p) => p.stemme === k).map((p) => p.kort).join(',');
    console.log(navn.padEnd(18), (r.vedtas ? 'VEDTAS ' : 'faller ') + `${r.ja}-${r.nei}`.padEnd(7), 'ja:', v('ja').padEnd(22), 'nei:', v('nei'));
  }
}
