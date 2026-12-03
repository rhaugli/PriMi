// Opposisjonen spiller selv: FrP setter prisen for støtte, stemmer over budsjett og reformer og fremmer
// mistillit mot en svak regjering. Faller regjeringen, fortsetter spillet med ny statsminister.
// Bruk: node verktoy/opposisjon-test.mjs [frø]
import { nyttSpill, utfor, spillAv, autopilot, maling, partier, regjeringsParti, valgresultat, erBudsjettKvartal } from '../web/motor.js';
import { lastModell } from './last.mjs';

const M = lastModell();
const seed = +process.argv[2] || 4;
const mennesker = { partier: { ap: true, frp: true }, kommuner: {} };
const S = nyttSpill(M, { seed, parti: 'Arbeiderpartiet', mennesker });
const frp = { rolle: 'opposisjon', parti: 'frp' };
let feil = 0;
const sjekk = (tr, skalFeile) => { const r = utfor(M, S, tr); if (!!r?.feil !== skalFeile) { feil++; console.log('Uventet:', tr, r); } return r; };

// Krav: billigere drivstoff er standard. FrP vil heller ha mer til politiet. Ugyldige krav avvises.
sjekk({ t: 'krav', parti: 'frp', spak: 'spak_politi', d: 1.5, av: frp }, false);
sjekk({ t: 'krav', parti: 'frp', spak: 'spak_politi', d: 50, av: frp }, true);
sjekk({ t: 'krav', parti: 'frp', spak: 'spak_co2', d: 1, av: frp }, true);
sjekk({ t: 'stem', parti: 'frp', sak: 'reform', stemme: 'ja', av: frp }, true); // ingen reform på bordet
sjekk({ t: 'mistillit', parti: 'h', av: frp }, true); // ikke ditt parti
console.log('FrP krever nå:', partier(M, S).find((p) => p.id === 'frp').onske.tekst);

while (!S.ferdig) {
  const regj = regjeringsParti(M, S).id;
  const pm = regj === 'frp' ? 'FrP' : 'Ap';
  // Statsministeren (Ap) er passiv bortsett fra en reform hvert år. FrP stemmer mot alt fra Ap og fremmer mistillit når regjeringen er svak.
  if (regj === 'ap') {
    if (S.kvartal % 4 === 2) { utfor(M, S, { t: 'reformTrinn', id: 'spak_co2', d: 1 }); const r = utfor(M, S, { t: 'leggFrem' }); if (!r?.utsatt && !r?.feil) { feil++; console.log('Reformen skulle vært utsatt', r); } }
    if (S.forslag) sjekk({ t: 'stem', parti: 'frp', sak: 'reform', stemme: 'nei', av: frp }, false);
    if (erBudsjettKvartal(M, S)) sjekk({ t: 'stem', parti: 'frp', sak: 'budsjett', stemme: 'nei', av: frp }, false);
    const opp = maling(M, S).find((p) => p.regjering).andel;
    if (opp < 24 && !S.mistillit) utfor(M, S, { t: 'mistillit', parti: 'frp', av: frp });
  } else {
    autopilot(M, S, { rolle: 'statsminister' });
    // Ap er nå i opposisjon og kan ikke lenger gjøre statsministerens trekk med partirolle.
    sjekk({ t: 'utspill', parti: 'frp', tema: 'marked', av: frp }, true);
  }
  const r = utfor(M, S, { t: 'simuler' });
  if (r.mistillit) console.log(`Kvartal ${r.kvartal + 1}: mistillit fra FrP: ${r.mistillit.ja} mot ${r.mistillit.nei} → ${r.mistillit.falt ? `regjeringen falt, ny: ${r.mistillit.ny}` : 'overlevde'}`);
  if (r.reform) console.log(`Kvartal ${r.kvartal + 1}: reform (${r.reform.tekst}) ${r.reform.vedtatt ? 'vedtatt' : 'falt'} ${r.reform.ja}–${r.reform.nei} (statsminister: ${pm})`);
}
const kopi = spillAv(M, { seed, parti: 'Arbeiderpartiet', mennesker }, S.trekk);
const lik = JSON.stringify(kopi) === JSON.stringify(S);
const v = valgresultat(M, S);
console.log(`Skifter: ${JSON.stringify(S.skifter)}`);
console.log(`Valg: ${v.partier.map((p) => `${p.kort} ${p.andel.toFixed(1)}`).join(', ')} → regjering ${v.nyRegjering}. Avspilling ${lik ? 'lik' : 'ULIK'}. Uventede svar: ${feil}.`);
if (!lik || feil || !S.skifter.length) { console.log('FEIL i opposisjonstesten.'); process.exitCode = 1; }
