import { readFileSync } from 'node:fs';
import { kompiler, nyttSpill, simuler, vis } from '../web/motor.js';
const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), { saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker], stortinget: les('innhold/stortinget.json') });
const ID = ['oppslutning','kjopekraft','ledighet','inflasjon','styringsrente','helsekoer','fattigdom'];
function kjør(endring) {
  const S = nyttSpill(M, { seed: 5, utenSaker: true });
  while (S.kvartal < 3) simuler(M, S);
  Object.assign(S.spaker, endring);
  while (S.kvartal < 12) simuler(M, S);
  return { v: ID.map(id => vis(M, S, id)), fond: S.penger.fond };
}
const base = kjør({});
for (const [navn, e] of Object.entries({ 'Skatt -2pp': { spak_inntektsskatt: -2 }, 'Helse +20 mrd': { spak_helse: 20 }, 'Oljepenger 4 %': { spak_oljepenger: 4 }, 'Trygd +20': { spak_trygd: 20 } })) {
  const r = kjør(e);
  console.log(navn.padEnd(16), ID.map((id, i) => id.slice(0,6) + ' ' + (r.v[i] - base.v[i] >= 0 ? '+' : '') + (r.v[i] - base.v[i]).toFixed(2)).join('  '), ' fond', Math.round(r.fond - base.fond));
}
