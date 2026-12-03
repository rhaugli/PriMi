// Tester flerspillerserveren uten nett: lobby, plasser, trekk, frister, autopilot, mistillit og omstart.
// Bruker en falsk klokke, så et helt spill med lynspill-tempo tar under et sekund.
import { DatabaseSync } from 'node:sqlite';
import { Spillverden } from '../server/spill.mjs';
import { lastModell } from './last.mjs';

const modeller = { standard: lastModell(), alle: lastModell({ alle: true }) };
const db = new DatabaseSync(':memory:');
let tid = 1_000_000;
const verden = new Spillverden(db, modeller, () => tid);
let feil = 0;
const forvent = (navn, ok) => { if (!ok) { feil++; console.log('FEIL:', navn); } };

// Lobby
const vert = verden.opprett({ navn: 'Kari <script>', tempo: 'lyn', regjering: 'ap', alleKommuner: true });
const kode = vert.kode;
const frp = verden.bliMed(kode, { navn: 'Fremskritt-Frode', plass: { parti: 'frp' } });
const bergen = verden.bliMed(kode, { navn: 'Ordfører Olga', plass: { kommune: 'bergen' } });
const tromsoe = verden.bliMed(kode, { navn: 'Nordlys', plass: { kommune: 'k5501' } });
forvent('opprett', !!kode && !vert.feil);
forvent('samme plass to ganger avvist', !!verden.bliMed(kode, { navn: 'X', plass: { parti: 'frp' } }).feil);
forvent('ukjent plass avvist', !!verden.bliMed(kode, { navn: 'X', plass: { kommune: 'atlantis' } }).feil);
forvent('bare verten kan starte', !!verden.start(kode, frp.token).feil);
const lobby = verden.status(kode, vert.token);
forvent('navnet er renset', lobby.spillere[0].navn === 'Kari script');
forvent('357 kommuner å velge mellom', lobby.plasser.kommuner.length === 357);
forvent('start', !verden.start(kode, vert.token).feil);
forvent('ingen nye etter start', !!verden.bliMed(kode, { navn: 'Sen', plass: { parti: 'h' } }).feil);

// Trekk og roller
const s0 = verden.status(kode, frp.token);
forvent('FrP er opposisjon', s0.meg.rolle.rolle === 'opposisjon');
forvent('vert er statsminister', verden.status(kode, vert.token).meg.rolle.rolle === 'statsminister');
forvent('opposisjonen kan ikke ta saker', !!verden.trekk(kode, frp.token, { t: 'velg', sak: 'x', valg: 'a' }).feil);
forvent('ingen kan simulere selv', !!verden.trekk(kode, vert.token, { t: 'simuler' }).feil);
forvent('kan ikke utgi seg for andre', !verden.trekk(kode, frp.token, { t: 'utspill', parti: 'ap', tema: 'marked', av: { rolle: 'opposisjon', parti: 'ap' } }).feil
  && verden.status(kode, frp.token).trekk.at(-1).parti === 'frp');
forvent('krav i måned 1', !verden.trekk(kode, frp.token, { t: 'krav', spak: 'spak_politi', d: 1 }).feil);
forvent('budsjett er låst i måned 1', !!verden.trekk(kode, vert.token, { t: 'spak', id: 'spak_helse', verdi: 3 }).feil);
forvent('ordfører i egen kommune', !verden.trekk(kode, bergen.token, { t: 'eiendomsskatt', kommune: 'oslo', promille: 5 }).feil
  && verden.status(kode, bergen.token).trekk.at(-1).kommune === 'bergen');

// Klokken: alle klare → videre med en gang. Ellers ved fristen, med autopilot.
for (const s of [vert, frp, bergen, tromsoe]) verden.klar(kode, s.token);
forvent('alle klare gir måned 2', verden.status(kode, vert.token).runde.maned === 1);
forvent('reformer åpne i måned 2', !verden.trekk(kode, vert.token, { t: 'reformTrinn', id: 'spak_co2', d: 1 }).feil);
verden.trekk(kode, frp.token, { t: 'mistillit' });
tid += 61_000; verden.tikkAlle();
const s2 = verden.status(kode, frp.token);
forvent('fristen gir måned 3', s2.runde.maned === 2);
forvent('autopilot for de som ikke var klare', s2.trekk.length > 0);
verden.trekk(kode, frp.token, { t: 'stem', sak: 'mistillit', stemme: 'ja' });

// Spill resten av perioden: bare fristene driver spillet. FrP fremmer mistillit hvert år.
let skifter = 0, runder = 0;
while (verden.status(kode, vert.token).spill.status === 'igang' && runder++ < 200) {
  const st = verden.status(kode, frp.token);
  if (st.meg.rolle.rolle === 'opposisjon' && st.runde.maned < 2) verden.trekk(kode, frp.token, { t: 'mistillit' });
  if (st.runde.maned === 2) verden.trekk(kode, frp.token, { t: 'stem', sak: 'mistillit', stemme: 'ja' });
  tid += 61_000; verden.tikkAlle();
}
const slutt = verden.status(kode, vert.token);
skifter = slutt.spillere.filter((s) => s.rolle === 'statsminister').length;
console.log(`Spillet: ${slutt.antall} trekk, status ${slutt.spill.status}, regjering ${slutt.spill.regjering}. Statsminister nå: ${slutt.spillere.find((s) => s.rolle === 'statsminister')?.navn ?? 'autopiloten'}.`);
forvent('spillet ble ferdig', slutt.spill.status === 'ferdig');

// Omstart: en ny server med samme database bygger samme tilstand fra trekkene.
const ny = new Spillverden(db, modeller, () => tid);
forvent('samme tilstand etter omstart', ny.status(kode, vert.token).avtrykk === slutt.avtrykk);
forvent('ukjent token ser lobbyen, men er ikke med', ny.status(kode, 'feil').meg === null);

console.log(`Servertest: ${feil ? feil + ' FEIL' : 'alt ok'}.`);
if (feil) process.exitCode = 1;
