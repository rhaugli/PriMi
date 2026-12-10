// Tester flerspillerserveren uten nett: lobby, plasser, trekk, frister, autopilot, mistillit og omstart.
// Bruker en falsk klokke, så et helt spill med lynspill-tempo tar under et sekund.
import { DatabaseSync } from 'node:sqlite';
import { Spillverden } from '../server/spill.mjs';
import { Dagens } from '../server/dagens.mjs';
import { dagensDato, dagensOppsett, dagensResultat } from '../web/motor.js';
import { lastModell } from './last.mjs';
import { spillDagens } from './dagens-test.mjs';

const modeller = { standard: lastModell(), alle: lastModell({ alle: true }) };
const db = new DatabaseSync(':memory:');
let tid = 1_000_000;
const varsler = [];
const verden = new Spillverden(db, modeller, () => tid, (emne, tekst) => varsler.push({ emne, tekst }));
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

// Varsler: FrP og statsministeren slår dem på. Emnet er hemmelig og vises ikke for andre.
const frpEmne = verden.varsel(kode, frp.token, true).emne;
const pmEmne = verden.varsel(kode, vert.token, true).emne;
forvent('varsel-emne laget', /^primi-/.test(frpEmne) && varsler.some((v) => v.emne === frpEmne));
forvent('andres emne er skjult', !JSON.stringify(verden.status(kode, frp.token).spillere).includes(pmEmne));

// Klokken: alle klare → videre med en gang. Ellers ved fristen, med autopilot.
for (const s of [vert, frp, bergen, tromsoe]) verden.klar(kode, s.token);
forvent('alle klare gir måned 2', verden.status(kode, vert.token).runde.maned === 1);
forvent('reformer åpne i måned 2', !verden.trekk(kode, vert.token, { t: 'reformTrinn', id: 'spak_co2', d: 1 }).feil);
verden.trekk(kode, frp.token, { t: 'mistillit' });
forvent('statsministeren varsles om mistillit', varsler.some((v) => v.emne === pmEmne && v.tekst.includes('mistillit')));
forvent('FrP varsles ikke om egen mistillit', !varsler.some((v) => v.emne === frpEmne && v.tekst.includes('mistillit')));
tid += 61_000; verden.tikkAlle();
forvent('varsel om ny måned', varsler.some((v) => v.emne === frpEmne && v.tekst.startsWith('Måned 3')));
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
forvent('avisen og valgnatten varsles', varsler.some((v) => v.tekst.startsWith('Avisen er ute')) && varsler.some((v) => v.tekst.startsWith('Valgnatt')));
verden.varsel(kode, frp.token, false);
forvent('varsler kan slås av', verden.status(kode, frp.token).meg.varsel === null);

// Påminnelse i døgntempo: når en sjettedel av tiden er igjen, får de som ikke er klare beskjed.
{
  const v2 = verden.opprett({ navn: 'Dag', tempo: 'dag', regjering: 'h' });
  const e2 = verden.varsel(v2.kode, v2.token, true).emne;
  verden.start(v2.kode, v2.token);
  tid += 21 * 3600e3; verden.tikkAlle();
  forvent('påminnelse før fristen', varsler.some((v) => v.emne === e2 && v.tekst.includes('om 3 timer')));
  const n = varsler.length; tid += 60e3; verden.tikkAlle();
  forvent('bare én påminnelse', varsler.length === n);
}

// Omstart: en ny server med samme database bygger samme tilstand fra trekkene.
const ny = new Spillverden(db, modeller, () => tid);
forvent('samme tilstand etter omstart', ny.status(kode, vert.token).avtrykk === slutt.avtrykk);
forvent('ukjent token ser lobbyen, men er ikke med', ny.status(kode, 'feil').meg === null);

// Dagens utfordring: serveren spiller av trekkene selv, teller første innsending og avviser juks og gamle dager.
{
  const na = Date.parse('2026-12-10T12:00:00Z');
  const dagens = new Dagens(db, modeller.standard, () => na);
  const dato = dagensDato(na);
  const spill = (strategi) => spillDagens(dagensOppsett(modeller.standard, dato), strategi);
  const a = dagens.send({ dato, id: 'spiller-aaaa', navn: 'Kari <b>', trekk: spill('standard').trekk });
  const b = dagens.send({ dato, id: 'spiller-bbbb', navn: '', trekk: spill('passiv').trekk });
  forvent('dagens: innsending godtas', !a.feil && !b.feil && b.antall === 2);
  forvent('dagens: poengene regnes på serveren', a.meg.poeng === dagensResultat(modeller.standard, spill('standard')).poeng);
  forvent('dagens: navn renses', b.topp.some((t) => t.navn === 'Anonym') && a.topp.every((t) => !t.navn.includes('<')));
  forvent('dagens: plass og andel', b.meg.plass === 2 && b.meg.bedreEnn === 0 && dagens.status(dato, 'spiller-aaaa').meg.bedreEnn === 1);
  const valgte = Object.values(b.valg).reduce((s, v) => s + Object.values(v).reduce((x, y) => x + y, 0), 0);
  forvent('dagens: valgene telles', valgte > 0 && Object.values(b.valg).every((v) => Object.values(v).every((n) => n <= 2)));
  const igjen = dagens.send({ dato, id: 'spiller-aaaa', navn: 'Kari', trekk: spill('populist').trekk });
  forvent('dagens: bare første innsending teller', igjen.antall === 2 && igjen.meg.poeng === a.meg.poeng);
  const halv = spill('standard').trekk.slice(0, 3);
  forvent('dagens: uferdig spill avvises', !!dagens.send({ dato, id: 'spiller-cccc', trekk: halv }).feil);
  forvent('dagens: falske trekk avvises', !!dagens.send({ dato, id: 'spiller-dddd', trekk: [{ t: 'velg', sak: 'finnes_ikke', valg: 'a' }] }).feil);
  forvent('dagens: gammel dag avvises', !!dagens.send({ dato: '2026-12-01', id: 'spiller-eeee', trekk: [] }).feil);
  forvent('dagens: i går godtas', !dagens.send({ dato: dagensDato(na - 864e5), id: 'spiller-ffff', trekk: spillDagens(dagensOppsett(modeller.standard, dagensDato(na - 864e5)), 'passiv').trekk }).feil);
  forvent('dagens: ugyldig id avvises', !!dagens.send({ dato, id: 'x', trekk: [] }).feil);
}

console.log(`Servertest: ${feil ? feil + ' FEIL' : 'alt ok'}.`);
if (feil) process.exitCode = 1;
