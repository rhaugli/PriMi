// Ordførerne spiller selv: lobbyisme rett i statsministerens innboks, allianser som stemmer samlet
// i KS-forhandlingene, og Årets kommune. Med alle landets kommuner.
// Bruk: node verktoy/ordforer-test.mjs [frø]
import { nyttSpill, utfor, spillAv, autopilot, ksVurder, alliansMedlemmer } from '../web/motor.js';
import { lastModell } from './last.mjs';

const M = lastModell({ alle: true });
const seed = +process.argv[2] || 6;
const mennesker = { partier: {}, kommuner: { nordaurdal: true, inderoy: true, oslo: true } };
const S = nyttSpill(M, { seed, parti: 'Høyre', mennesker });
const av = (kommune) => ({ rolle: 'ordforer', kommune });
let feil = 0;
const sjekk = (navn, ok) => { if (!ok) { feil++; console.log('FEIL:', navn); } };
const tr = (t, kommune, x = {}) => utfor(M, S, { t, kommune, av: av(kommune), ...x });

// Lobbyisme
sjekk('lobby gir sak i innboksen', !tr('lobby', 'nordaurdal')?.feil && S.aktive.some((a) => a.id === 'klobby@nordaurdal'));
sjekk('bare én lobby i året', !!tr('lobby', 'nordaurdal')?.feil);
sjekk('ikke lobby for andres kommune', !!utfor(M, S, { t: 'lobby', kommune: 'bergen', av: av('nordaurdal') })?.feil);

// Allianser
sjekk('Inderøy kan starte Distriktsopprøret', !tr('allianse', 'inderoy', { allianse: 'distrikt' })?.feil);
sjekk('Nord-Aurdal blir med', !tr('allianse', 'nordaurdal', { allianse: 'distrikt' })?.feil);
sjekk('Oslo passer ikke i Distriktsopprøret', !!tr('allianse', 'oslo', { allianse: 'distrikt' })?.feil);
sjekk('Oslo starter Storbyalliansen', !tr('allianse', 'oslo', { allianse: 'storby' })?.feil);
sjekk('ukjent allianse avvises', !!tr('allianse', 'oslo', { allianse: 'hemmelig' })?.feil);

let ksSjekket = false;
while (!S.ferdig) {
  autopilot(M, S, { rolle: 'statsminister' });
  // Distriktskommunene blir sinte når de får lite: da vokser alliansen.
  if (S.kvartal % 4 === 1 && !ksSjekket) {
    const r = ksVurder(M, S, 2);
    const med = alliansMedlemmer(M, S);
    const samlet = Object.entries(med).every(([id, liste]) => new Set(r.kommuner.filter((k) => liste.includes(k.id)).map((k) => k.ja)).size <= 1);
    sjekk('allianser stemmer samlet', samlet);
    console.log(`KS med 2 mrd.: ${Math.round(r.andelJa * 100)} % ja. ${r.allianser.map((a) => `${a.navn}: ${a.antall} kommuner, ${a.ja ? 'ja' : 'nei'}`).join('. ')}.`);
    ksSjekket = true;
  }
  utfor(M, S, { t: 'simuler' });
}
const vinnere = S.aaretsKommune.map((a) => M.kommuneMap[a.id].navn);
console.log(`Årets kommune: ${vinnere.join(', ') || 'ingen'}. Lobbysaken: ${S.ferdige['klobby@nordaurdal'] !== undefined ? 'avgjort' : 'ikke avgjort'}.`);
sjekk('Årets kommune kåret hvert år', S.aaretsKommune.length >= 3);
const kopi = spillAv(M, { seed, parti: 'Høyre', mennesker }, S.trekk);
sjekk('avspilling lik', JSON.stringify(kopi) === JSON.stringify(S));
console.log(`Ordførertest: ${feil ? feil + ' FEIL' : 'alt ok'}.`);
if (feil) process.exitCode = 1;
