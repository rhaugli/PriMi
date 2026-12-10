// Uka: klokke, steder og reisetid. Sjekker at handlinger tar tid, at du reiser dit ting skjer,
// at spørretimen venter på onsdag kl. 10, at en full uke avviser trekk uten å endre noe, og at alt kan spilles av.
// Bruk: node verktoy/uke-test.mjs
import { nyttSpill, utfor, spillAv, tidBrukt, klokke, reisetid, autopilot, erBudsjettKvartal } from '../web/motor.js';
import { lastModell } from './last.mjs';

const M = lastModell();
const U = M.kal.uke;
let feil = 0;
const sjekk = (ok, tekst) => { if (!ok) { console.log('FEIL:', tekst); feil++; } };
const opp = { seed: 7, parti: 'Høyre', scenario: 'stromkrise' };

const S = nyttSpill(M, opp);
sjekk(S.uke.sted === 'kontoret' && tidBrukt(M, S) === 0, 'uka starter ikke på kontoret mandag morgen');
sjekk(klokke(M, 0) === 'Mandag 08:00' && klokke(M, U.sporretimeStart) === 'Onsdag 10:00', `klokka viser feil: ${klokke(M, U.sporretimeStart)}`);

// En sak tar tid, og å angre gir tiden tilbake.
const a = S.aktive[0], sak = M.saker[a.id];
utfor(M, S, { t: 'velg', sak: a.id, valg: sak.valg[0].id });
const etterSak = tidBrukt(M, S);
sjekk(etterSak === U.tid.sak + U.tid.sakPerHete * Math.floor(a.heat), 'saken tok feil tid');
utfor(M, S, { t: 'angre', sak: a.id });
sjekk(tidBrukt(M, S) === 0, 'angre ga ikke tiden tilbake');

// Mediene: du reiser dit først, og intervjuet går bare én gang i uka.
utfor(M, S, { t: 'intervju' });
sjekk(S.uke.sted === 'medier' && tidBrukt(M, S) === reisetid(M, 'kontoret', 'medier') + U.tid.intervju, 'intervjuet tok feil tid eller reisen manglet');
sjekk(utfor(M, S, { t: 'intervju' })?.feil, 'to intervjuer samme uke ble godtatt');

// Spørretimen: kommer du tidlig, venter du til onsdag kl. 10. Klokka går ikke tilbake etterpå.
utfor(M, S, { t: 'velg', sak: a.id, valg: sak.valg[0].id });
sjekk(S.uke.sted === 'kontoret', 'saken ble ikke tatt på kontoret');
sjekk(!utfor(M, S, { t: 'sporretime' })?.feil, 'spørretimen ble avvist');
sjekk(tidBrukt(M, S) === U.sporretimeStart + U.tid.sporretime, `etter spørretimen er klokka ${klokke(M, tidBrukt(M, S))}`);
utfor(M, S, { t: 'angre', sak: a.id });
sjekk(tidBrukt(M, S) === U.sporretimeStart + U.tid.sporretime, 'klokka gikk tilbake forbi spørretimen');

// Full uke: trekket avvises, og ingenting endres (ellers blir avspillingen feil).
utfor(M, S, { t: 'reis', til: 'landet' });
sjekk(utfor(M, S, { t: 'besok', kommune: 'oslo' })?.feil, 'du fløy til Oslo');
const kommuner = M.kommuner.map((k) => k.id).filter((id) => id !== 'oslo');
for (const id of kommuner) if (utfor(M, S, { t: 'besok', kommune: id })?.feil) break;
sjekk(tidBrukt(M, S) <= U.maks, 'uka gikk over maks');
const for_ = JSON.stringify(S);
const r = utfor(M, S, { t: 'partiet' });
sjekk(r?.feil && JSON.stringify(S) === for_, 'et avvist trekk endret tilstanden');

// Kvartalet: helgejobb sliter, uka nullstilles, og hoppet over spørretimen gir overskrift.
const rapport = utfor(M, S, { t: 'simuler' });
sjekk(rapport.hendelser.some((h) => h.includes('helgen')), 'helgejobbing ga ingen hendelse');
sjekk(tidBrukt(M, S) === 0 && S.uke.sted === 'kontoret', 'uka ble ikke nullstilt');
const r2 = utfor(M, S, { t: 'simuler' });
sjekk(r2.overskrifter.some((o) => o.includes('spørretimen')), 'å utebli fra spørretimen ga ingen overskrift');

// Budsjett: hver post du endrer, tar en time på Finansdepartementet.
while (!erBudsjettKvartal(M, S)) utfor(M, S, { t: 'simuler' });
const t0 = tidBrukt(M, S);
utfor(M, S, { t: 'spak', id: 'spak_helse', verdi: 4 });
utfor(M, S, { t: 'spak', id: 'spak_helse', verdi: 6 });
sjekk(S.uke.sted === 'finans' && tidBrukt(M, S) - t0 === reisetid(M, 'kontoret', 'finans') + U.tid.budsjettpost, 'budsjettposten tok feil tid');

// Autopiloten går i spørretimen og jobber ikke i helgen.
const A = nyttSpill(M, opp);
autopilot(M, A, { rolle: 'statsminister' });
sjekk(A.uke.gjort.sporretime, 'autopiloten gikk ikke i spørretimen');
sjekk(tidBrukt(M, A) <= U.normal, 'autopiloten jobbet i helgen');

// Avspilling gir samme tilstand.
sjekk(JSON.stringify(spillAv(M, opp, S.trekk)) === JSON.stringify(S), 'avspilling ga en annen tilstand');

console.log(feil ? `Uketest: ${feil} feil.` : 'Uketest: alt ok.');
if (feil) process.exitCode = 1;
