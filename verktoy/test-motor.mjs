// Kjører simuleringen uten nettleser: sjekker at tallene holder seg fornuftige.
// Robotene spiller gjennom de samme trekkene som spilleren (utfor), slik AI-partier skal i multiplayer.
// Bruk: node verktoy/test-motor.mjs [antall spill]
import { readFileSync } from 'node:fs';
import { nyttSpill, utfor, spillAv, autopilot, vis, valgresultat, DELEGERING } from '../web/motor.js';
import { nyRunde, videre, lovligNa } from '../web/runde.js';
import { lastModell } from './last.mjs';

const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = lastModell();
const N = +process.argv[2] || 200;
const VIS = ['oppslutning', 'kjopekraft', 'ledighet', 'inflasjon', 'styringsrente', 'strompris', 'helsekoer', 'tillit', 'boligpriser'];

function spill(seed, strategi, scenario = null) {
  const S = nyttSpill(M, { seed, scenario });
  const rad = [];
  while (!S.ferdig) {
    for (const a of S.aktive.slice().sort((p, q) => q.heat - p.heat)) {
      if (a.parkertTil !== undefined) continue;
      const sak = M.saker[a.id];
      let valg;
      if (strategi === 'passiv') break;
      if (strategi === 'populist' || strategi === 'ansvarlig' || strategi === 'gavmild' || strategi === 'flink') {
        // Populisten jakter på det som merkes nå; den ansvarlige på det som virker over tid.
        const POP = { opplevd_okonomi: 1, opplevd_rettferd: 1, opplevd_helse: 1, trygghet: 1, mediestorm: -1, protestparti: -1, skandaler: -1, bondeoppror: -1, lokalsykehus: -1, boutgifter: -1 };
        const ANS = { produktivitet: 1, humankapital: 1, laerermangel: -1, fastlege: -1, gjeng: -1, kraftindustri: 1, handlingsregel: 1, skandaler: -1, digitalisering: 1, byrakrati: -1 };
        const vekt = strategi === 'ansvarlig' ? ANS : POP;
        const poeng = (o) => (o.effekter || []).reduce((s, e) => s + (vekt[e.var] || 0) * e.v * (e.q === -1 ? 3 : Math.min(e.q, 4) / 4), 0) - (strategi === 'ansvarlig' ? (o.engangs || 0) / 5 + (o.kostAar || 0) / 2 : 0);
        valg = sak.valg.slice().sort((p, q) => poeng(q) - poeng(p))[0].id;
      }
      if (strategi === 'tilfeldig') {
        const r = (seed * 31 + S.kvartal * 7 + a.id.length) % 10;
        valg = r < 5 ? sak.valg[r % sak.valg.length].id : r < 8 ? 'del:' + Object.keys(DELEGERING)[r % 5] : null;
      }
      if (strategi === 'flink' && S.ko.length >= 5) valg = a.heat >= 3 ? 'del:' + (M.saker[a.id].kommune ? 'kommunene' : 'ekspertgruppe') : null;
      if (valg) utfor(M, S, { t: 'velg', sak: a.id, valg });
    }
    const spak = (id, verdi) => { const f = utfor(M, S, { t: 'spak', id, verdi }); if (f?.feil) throw new Error(f.feil); };
    if ((strategi === 'gavmild' || strategi === 'flink') && S.kvartal === 3) {
      for (const [id, v] of Object.entries({ spak_inntektsskatt: -2, spak_helse: 10, spak_oljepenger: 3.4, spak_matmoms: 10 })) spak(id, v);
    }
    if (strategi === 'tilfeldig' && S.kvartal % 4 === 3) {
      spak('spak_oljepenger', 2.7 + ((seed % 5) - 2) * 0.3);
      spak('spak_helse', ((seed % 7) - 3) * 4);
    }
    utfor(M, S, { t: 'simuler' });
    rad.push(VIS.map((id) => vis(M, S, id)));
    if (S.x.some((v) => !Number.isFinite(v))) throw new Error('NaN i tilstand, frø ' + seed);
  }
  return { S, rad };
}

// Detaljer for ett spill.
const { S, rad } = spill(42, 'tilfeldig');
console.log('Kvartal | ' + VIS.map((v) => v.slice(0, 9).padStart(9)).join(' '));
rad.forEach((r, i) => console.log(String(i + 1).padStart(7) + ' | ' + r.map((v) => v.toFixed(2).padStart(9)).join(' ')));
console.log('Fond', Math.round(S.penger.fond), 'Gjeld', Math.round(S.penger.gjeld), 'Kapital', S.kapital);
console.log('Siste regnskap', Object.fromEntries(Object.entries(S.logg.at(-1).regnskap).map(([k, v]) => [k, +v.toFixed(1)])));
console.log('Overskrifter:', S.logg.slice(1, 4).map((l) => l.overskrifter));

// Trekkloggen: et spill skal kunne spilles av på nytt fra frø og trekk, og gi nøyaktig samme tilstand.
// Det er det multiplayer bygger på. Prøv også et trekk som ikke er lov.
for (const [frø, strat] of [[42, 'tilfeldig'], [7, 'flink'], [11, 'populist']]) {
  const { S: original } = spill(frø, strat);
  const kopi = spillAv(M, { seed: original.seed, parti: original.parti }, original.trekk);
  if (JSON.stringify(kopi) !== JSON.stringify(original)) {
    console.log(`FEIL: avspilling av frø ${frø} (${strat}) ga en annen tilstand.`);
    process.exitCode = 1;
  }
}
const juks = nyttSpill(M, { seed: 1 });
const avvist = [{ t: 'velg', sak: 'finnes_ikke', valg: 'a' }, { t: 'spak', id: 'spak_co2', verdi: 0 }, { t: 'budsjettAvtale', parti: 'x' }, { t: 'slett_alt' }]
  .filter((tr) => utfor(M, juks, tr)?.feil).length;
console.log(`Avspilling: 3 av 3 spill like. Ugyldige trekk avvist: ${avvist} av 4.`);
if (avvist !== 4 || juks.trekk.length) process.exitCode = 1;

// Multiplayer uten server: statsminister, opposisjon (FrP) og ordføreren i Oslo spiller med rundeklokke.
// Noen trekk gjøres i tide, resten tar autopiloten når fristen går ut. Spillet skal kunne spilles av likt.
{
  const mennesker = { partier: { frp: true }, kommuner: { oslo: true } };
  const S = nyttSpill(M, { seed: 5, parti: 'Arbeiderpartiet', mennesker });
  const roller = { pm: { rolle: 'statsminister' }, frp: { rolle: 'opposisjon', parti: 'frp' }, oslo: { rolle: 'ordforer', kommune: 'oslo' } };
  let runde = nyRunde('lyn', 0), tid = 0, feilRolle = 0;
  while (!S.ferdig) {
    // Ordføreren i Oslo er rask og krever mye. FrP rekker aldri fristen. Statsministeren rekker den annenhver måned.
    if (lovligNa({ t: 'kommuneKrav' }, runde.maned)) { utfor(M, S, { t: 'kommuneKrav', kommune: 'oslo', mrd: 6, av: roller.oslo }); runde.klar.oslo = true; }
    if ((runde.kvartal + runde.maned) % 2 === 0) { autopilot(M, S, roller.pm); runde.klar.pm = true; }
    if (utfor(M, S, { t: 'eiendomsskatt', kommune: 'bergen', promille: 7, av: roller.oslo })?.feil) feilRolle++;
    if (utfor(M, S, { t: 'utspill', parti: 'ap', tema: 'marked', av: roller.frp })?.feil) feilRolle++;
    tid += 60 * 1000;
    const v = videre(runde, Object.keys(roller), tid);
    for (const id of v.autopilot) autopilot(M, S, roller[id]);
    if (v.simuler) utfor(M, S, { t: 'simuler' });
    runde = v.runde;
  }
  const kopi = spillAv(M, { seed: 5, parti: 'Arbeiderpartiet', mennesker }, S.trekk);
  const lik = JSON.stringify(kopi) === JSON.stringify(S);
  const v = valgresultat(M, S);
  console.log(`Multiplayer-prøve: ${S.trekk.length} trekk på ${runde.kvartal} kvartaler, avspilling ${lik ? 'lik' : 'ULIK'}, trekk for andres rolle avvist: ${feilRolle}. Regjering etter valget: ${v.nyRegjering}.`);
  if (!lik || feilRolle !== 2 * 48) { console.log('FEIL i multiplayer-prøven.'); process.exitCode = 1; }
}

// Mange spill: spenn og stabilitet.
const t0 = performance.now();
const ekstrem = Object.fromEntries(VIS.map((id) => [id, [Infinity, -Infinity]]));
let klemt = 0, gjenvalg = 0;
const hvilke = {};
for (let s = 1; s <= N; s++) {
  const { S, rad } = spill(s, s % 2 ? 'tilfeldig' : 'passiv');
  rad.forEach((r) => r.forEach((v, j) => { const e = ekstrem[VIS[j]]; e[0] = Math.min(e[0], v); e[1] = Math.max(e[1], v); }));
  // Faste variabler (spaker, statsgjeld, budsjettbalanse) settes utenfra og skal kunne mettes.
  S.x.forEach((v, i) => { if (!M.fast[i] && Math.abs(v) >= 3.99) { klemt++; hvilke[M.ids[i]] = (hvilke[M.ids[i]] || 0) + 1; } });
  if (vis(M, S, 'oppslutning') >= 30) gjenvalg++;
}
const ms = performance.now() - t0;
console.log(`\n${N} spill på ${ms.toFixed(0)} ms (${(ms / N / 16).toFixed(2)} ms per kvartal)`);
console.log('Spenn:', Object.fromEntries(Object.entries(ekstrem).map(([k, [a, b]]) => [k, `${a.toFixed(2)} – ${b.toFixed(2)}`])));
console.log('Variabler som traff taket (summert):', klemt, ' Gjenvalgt:', gjenvalg, 'av', N);
if (klemt) console.log("  Traff taket:", hvilke);
const vr = valgresultat(M, S);
console.log('Valgresultat (frø 42):', vr);

// Ingen ideologi skal alltid vinne: sammenlign strategier på samme frø, med tilfeldig startscenario.
// Ettermælet er folkets velferd pluss statens robusthet (fond minus gjeld om 20 år).
console.log('\nStrategi    | snitt oppslutning | gjenvalgt | ettermæle (folket + statskassen) | fond om 20 år | gjeld om 20 år');
const STRAT = ['passiv', 'tilfeldig', 'populist', 'ansvarlig', 'gavmild', 'flink'];
const n = 30, resultat = {};
for (const strat of STRAT) {
  let o = 0, g = 0, e = 0, ev = 0, er = 0, f = 0, gj = 0;
  resultat[strat] = [];
  for (let s = 1; s <= n; s++) {
    const { S } = spill(s, strat, 'tilfeldig');
    const r = valgresultat(M, S);
    resultat[strat].push(r);
    o += r.oppslutning; g += r.gjenvalgt; e += r.ettermale; ev += r.velferdDel; er += r.robusthetDel; f += r.fond.deg; gj += r.gjeld.deg;
  }
  const etter = `${(e / n).toFixed(1).padStart(6)} (${Math.round(ev / n)} ${er < 0 ? '−' : '+'} ${Math.abs(Math.round(er / n))})`;
  console.log(strat.padEnd(11), '|', (o / n).toFixed(1).padStart(17), '|', String(g).padStart(9), '|', etter.padStart(32), '|', Math.round(f / n).toString().padStart(13), '|', Math.round(gj / n).toString().padStart(14));
}

// Hvem har best ettermæle i hvert enkelt spill? Ingen strategi skal vinne nesten hver gang.
const aktive = ['populist', 'ansvarlig', 'gavmild', 'flink'];
const vinner = {};
for (let s = 0; s < n; s++) {
  const best = aktive.reduce((a, b) => (resultat[b][s].ettermale > resultat[a][s].ettermale ? b : a));
  vinner[best] = (vinner[best] || 0) + 1;
}
console.log('Best ettermæle per spill:', vinner);
const dominerer = Object.entries(vinner).find(([, k]) => k >= 0.9 * n);
if (dominerer) {
  console.log(`FEIL: «${dominerer[0]}» har best ettermæle i ${dominerer[1]} av ${n} spill. Én strategi vinner nesten alltid.`);
  process.exitCode = 1;
}

// Avspilling med startscenario skal også gi samme tilstand.
{
  const { S: orig } = spill(9, 'flink', 'tilfeldig');
  const kopi = spillAv(M, { seed: orig.seed, parti: orig.parti, scenario: orig.scenario }, orig.trekk);
  if (JSON.stringify(kopi) !== JSON.stringify(orig)) { console.log('FEIL: avspilling med scenario ga en annen tilstand.'); process.exitCode = 1; }
}

// Opposisjonen spiller selv: krav, stemmer, mistillit og regjeringsskifte.
console.log('\nOpposisjonen:');
await import('./opposisjon-test.mjs');

// Ordførerne spiller selv: lobbyisme, allianser og Årets kommune.
console.log('\nOrdførerne:');
await import('./ordforer-test.mjs');
