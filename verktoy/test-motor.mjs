// Kjører simuleringen uten nettleser: sjekker at tallene holder seg fornuftige.
// Bruk: node verktoy/test-motor.mjs [antall spill]
import { readFileSync } from 'node:fs';
import { kompiler, nyttSpill, simuler, velg, vis, valgresultat, DELEGERING } from '../web/motor.js';

const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const M = kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), { saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker], stortinget: les('innhold/stortinget.json') });
const N = +process.argv[2] || 200;
const VIS = ['oppslutning', 'kjopekraft', 'ledighet', 'inflasjon', 'styringsrente', 'strompris', 'helsekoer', 'tillit', 'boligpriser'];

function spill(seed, strategi) {
  const S = nyttSpill(M, { seed });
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
      if (valg) velg(M, S, a.id, valg);
    }
    if ((strategi === 'gavmild' || strategi === 'flink') && S.kvartal === 3) {
      Object.assign(S.spaker, { spak_inntektsskatt: -2, spak_helse: 10, spak_oljepenger: 3.4, spak_matmoms: 10 });
    }
    if (strategi === 'tilfeldig' && S.kvartal % 4 === 3) {
      S.spaker.spak_oljepenger = 2.7 + ((seed % 5) - 2) * 0.3;
      S.spaker.spak_helse = ((seed % 7) - 3) * 4;
    }
    const r = simuler(M, S);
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

// Mange spill: spenn og stabilitet.
const t0 = performance.now();
const ekstrem = Object.fromEntries(VIS.map((id) => [id, [Infinity, -Infinity]]));
let klemt = 0, gjenvalg = 0;
const hvilke = {};
for (let s = 1; s <= N; s++) {
  const { S, rad } = spill(s, s % 2 ? 'tilfeldig' : 'passiv');
  rad.forEach((r) => r.forEach((v, j) => { const e = ekstrem[VIS[j]]; e[0] = Math.min(e[0], v); e[1] = Math.max(e[1], v); }));
  S.x.forEach((v, i) => { if (Math.abs(v) >= 3.99) { klemt++; hvilke[M.ids[i]] = (hvilke[M.ids[i]] || 0) + 1; } });
  if (vis(M, S, 'oppslutning') >= 30) gjenvalg++;
}
const ms = performance.now() - t0;
console.log(`\n${N} spill på ${ms.toFixed(0)} ms (${(ms / N / 16).toFixed(2)} ms per kvartal)`);
console.log('Spenn:', Object.fromEntries(Object.entries(ekstrem).map(([k, [a, b]]) => [k, `${a.toFixed(2)} – ${b.toFixed(2)}`])));
console.log('Variabler som traff taket (summert):', klemt, ' Gjenvalgt:', gjenvalg, 'av', N);
if (klemt) console.log("  Traff taket:", hvilke);
const vr = valgresultat(M, S);
console.log('Valgresultat (frø 42):', vr);

// Ingen ideologi skal alltid vinne: sammenlign strategier på samme frø.
console.log('\nStrategi    | snitt oppslutning | gjenvalgt | snitt ettermæle | fond om 20 år');
for (const strat of ['passiv', 'tilfeldig', 'populist', 'ansvarlig', 'gavmild', 'flink']) {
  let o = 0, g = 0, e = 0, f = 0; const n = 30;
  for (let s = 1; s <= n; s++) {
    const { S } = spill(s, strat);
    const r = valgresultat(M, S);
    o += r.oppslutning; g += r.gjenvalgt; e += r.ettermale; f += r.fond.deg;
  }
  console.log(strat.padEnd(11), '|', (o / n).toFixed(1).padStart(17), '|', String(g).padStart(9), '|', (e / n).toFixed(1).padStart(15), '|', Math.round(f / n).toString().padStart(13));
}
