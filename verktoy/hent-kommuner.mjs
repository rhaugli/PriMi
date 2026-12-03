// Henter nøkkeltall om kommuneøkonomien for alle kommuner fra SSBs åpne API og skriver innhold/kommuner-alle.json.
// Bruk: node verktoy/hent-kommuner.mjs
// SSB publiserer ikke kommunebudsjetter, så tallene er KOSTRA-regnskap (kommunekonsern) for siste år SSB har.
// Årene finnes automatisk fra API-et, så skriptet kan kjøres på nytt når nye tall kommer.
import { writeFileSync } from 'node:fs';

const PX = 'https://data.ssb.no/api/pxwebapi/v2';
const KLASS = 'https://data.ssb.no/api/klass/v1';
const UT = new URL('../innhold/kommuner-alle.json', import.meta.url);

// Kommuner med samisk navn først i det offisielle navnet; her bruker vi det norske (andre ledd).
const SAMISK_FORST = new Set(['1826', '1875', '5041', '5043', '5512', '5518', '5540', '5610', '5612', '5628', '5636']);

// Sektorer: KOSTRA-funksjonsgrupper i tabell 12362. Helse er kommunehelse; pleie og omsorg er resten av helse og omsorg.
const SEKTORER = { grunnskole: 'FGK8b', barnehage: 'FGK7', helseOmsorg: 'FGK9', sosial: 'FGK12', barnevern: 'FGK13', kultur: 'FGK2', administrasjon: 'FGK1b' };
const HELSE = ['232', '233', '241', '256'];

// Høflig mot API-et: én forespørsel om gangen, minst 400 ms mellom, nye forsøk ved 429/5xx.
let sist = 0;
const vent = (ms) => new Promise((r) => setTimeout(r, ms));
async function hent(url, kropp) {
  for (let forsok = 1; ; forsok++) {
    await vent(Math.max(0, sist + 400 - Date.now()));
    sist = Date.now();
    const svar = await fetch(url, kropp && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kropp) });
    if (svar.ok) return svar.json();
    if (forsok >= 4 || !(svar.status === 429 || svar.status >= 500)) throw new Error(`${svar.status} ${url}\n${(await svar.text()).slice(0, 300)}`);
    await vent(2000 * forsok);
  }
}

// Henter en PxWeb-tabell som json-stat2 (POST, siden kodelista over kommuner blir for lang for en URL).
// valg: { dimensjon: [koder] | 'top(1)' | '*' }, kodelister: { dimensjon: id }.
async function px(tabell, valg, kodelister = {}) {
  const selection = Object.entries(valg).map(([d, v]) => ({ variableCode: d, valueCodes: [v].flat(), ...(kodelister[d] && { codelist: kodelister[d] }) }));
  return kube(await hent(`${PX}/tables/${tabell}/data?lang=no&outputFormat=json-stat2`, { selection }));
}

// Gjør json-stat2 om til et oppslag: verdi({ dimensjon: kode }) → tall eller null. Dimensjoner med én kode kan utelates.
function kube(js) {
  const pos = js.id.map((d) => {
    const idx = js.dimension[d].category.index;
    return Array.isArray(idx) ? Object.fromEntries(idx.map((k, i) => [k, i])) : idx;
  });
  const steg = js.size.map((_, i) => js.size.slice(i + 1).reduce((a, b) => a * b, 1));
  const verdi = (koder) => {
    let n = 0;
    for (let i = 0; i < js.id.length; i++) {
      const k = koder[js.id[i]] ?? (js.size[i] === 1 ? Object.keys(pos[i])[0] : undefined);
      if (pos[i][k] === undefined) return null;
      n += pos[i][k] * steg[i];
    }
    return js.value[n] ?? null;
  };
  verdi.koder = (d) => Object.keys(pos[js.id.indexOf(d)]);
  return verdi;
}

const runde = (v, des = 0) => (v == null ? null : Math.round(v * 10 ** des) / 10 ** des);
const mill = (tusen) => (tusen == null ? null : runde(tusen / 1000, Math.abs(tusen) < 100000 ? 1 : 0)); // 1000 kr → mill. kr
const kortnavn = (knr, navn) => { const d = navn.split(' - '); return SAMISK_FORST.has(knr) && d[1] ? d[1] : d[0]; };
const iDag = new Date().toISOString().slice(0, 10);

// Årene: siste regnskapsår fra KOSTRA-metadata, siste befolkningsår fra 07459.
const sisteAar = async (t) => Object.keys((await hent(`${PX}/tables/${t}/metadata?lang=no`)).dimension.Tid.category.index).sort().at(-1);
const aarRegnskap = await sisteAar('12137');
const aarBefolkning = await sisteAar('07459');

// Kommuneinndelingen 1. januar i befolkningsåret (KLASS 131) og fylkene (KLASS 104).
const dato = `${aarBefolkning}-01-01`;
const kommuner = (await hent(`${KLASS}/classifications/131/codesAt.json?date=${dato}`)).codes.filter((k) => !k.code.startsWith('99'));
const fylker = Object.fromEntries((await hent(`${KLASS}/classifications/104/codesAt.json?date=${dato}`)).codes.map((f) => [f.code, f.name.split(' - ')[0]]));
const knr = kommuner.map((k) => k.code);
console.log(`${knr.length} kommuner (inndeling ${dato}), regnskap ${aarRegnskap}, befolkning ${aarBefolkning}`);

// Sentralitet (KLASS 128): nyeste versjon, via korrespondansetabellen mot den nyeste kommuneinndelingen.
// Kommuner som har fått nytt nummer siden, slås opp via endringene i KLASS 131.
const klasse128 = await hent(`${KLASS}/classifications/128`);
const versjon = klasse128.versions.filter((v) => v.validFrom <= iDag).sort((a, b) => a.validFrom.localeCompare(b.validFrom)).at(-1);
const korrTabeller = (await hent(versjon._links.self.href.replace(/\{.*\}/, ''))).correspondenceTables
  .filter((t) => /Kommuneinndeling \d{4}/.test(t.target)).sort((a, b) => a.target.localeCompare(b.target));
const korr = korrTabeller.at(-1);
const sentralitet = {};
for (const m of (await hent(korr._links.self.href)).correspondenceMaps) sentralitet[m.targetCode] = +m.sourceCode;
const korrAar = korr.target.match(/\d{4}/)[0];
if (knr.some((k) => !sentralitet[k])) {
  const endr = (await hent(`${KLASS}/classifications/131/changes.json?from=${korrAar}-01-02&to=${dato}`)).codeChanges;
  for (const e of endr) if (!sentralitet[e.newCode] && sentralitet[e.oldCode]) sentralitet[e.newCode] = sentralitet[e.oldCode];
}

// Befolkning 1.1., summert over kjønn, med aldersgrupperingen 0-5, 6-15, 16-66, 67+.
const regioner = ['0', ...knr];
const bef = await px('07459', { Region: regioner, Alder: '*', ContentsCode: 'Personer1', Tid: aarBefolkning }, { Alder: 'agg_Funksjonell1a' });
const befAlder = bef.koder('Alder');

// KOSTRA-regnskapet, kommunekonsern. EAK = landet.
const kregioner = ['EAK', ...knr];
const R = 'KOKkommuneregion0000';
const perInnb = await px('12137', { [R]: kregioner, KOKartkap0000: ['AGD13', 'AG12', 'AG11', 'KG31', 'AG10'], ContentsCode: ['KOSbelopprinnb0000', 'KOSbelop0000'], Tid: aarRegnskap });
const andelBdi = await px('12143', { [R]: kregioner, KOKartkap0000: ['AGD23', '56'], ContentsCode: 'KOSbelopbrinv0000', Tid: aarRegnskap });
const tjenester = await px('12362', { [R]: kregioner, KOKfunksjon0000: [...Object.values(SEKTORER), ...HELSE], KOKart0000: 'AGD2', ContentsCode: 'KOSbelop0000', Tid: aarRegnskap });

// Eiendomsskattesatser for siste år i tabell 14674 (vedtatte satser kommer før regnskapet).
const E = ['KOShareskatt0000', 'KOSbareallnaerin0000', 'KOSbareverkogbru0000', 'KOSgenskatt0000', 'KOSdiffskatt0000'];
const eskatt = await px('14674', { [R]: knr, ContentsCode: E, Tid: 'top(1)' });
const aarSats = eskatt.koder('Tid')[0];

// Promille for bolig: 0 uten eiendomsskatt eller bare på næring/kraft, ellers differensiert sats om den finnes, ellers generell.
function boligsats(k) {
  const v = (c) => eskatt({ [R]: k, ContentsCode: c });
  if (v('KOShareskatt0000') == null) return null;
  if (v('KOShareskatt0000') === 0 || v('KOSbareallnaerin0000') === 1 || v('KOSbareverkogbru0000') === 1) return 0;
  return v('KOSdiffskatt0000') ?? v('KOSgenskatt0000') ?? null;
}

// Nøkkeltallene for én region (kommune eller landet).
function tall(kostra, befkode) {
  const pi = (art, c = 'KOSbelopprinnb0000') => perInnb({ [R]: kostra, KOKartkap0000: art, ContentsCode: c });
  const pers = befAlder.map((a) => bef({ Region: befkode, Alder: a }));
  const sum = pers.some((p) => p == null) ? null : pers.reduce((a, b) => a + b, 0);
  const t = {};
  if (sum) {
    t.innbyggere = runde(sum / 1000, sum < 1000 ? 2 : 1);
    t.andel67 = runde((100 * bef({ Region: befkode, Alder: befAlder.at(-1) })) / sum, 1);
  }
  t.driftsinntekter = mill(pi('AGD13', 'KOSbelop0000'));
  t.frieInntekterPerInnb = pi('AG11');
  t.skattPerInnb = pi('AG12');
  t.nettoDriftsresultat = andelBdi({ [R]: kostra, KOKartkap0000: 'AGD23' });
  t.lanegjeldPerInnb = pi('KG31');
  t.disposisjonsfond = andelBdi({ [R]: kostra, KOKartkap0000: '56' });
  const es = pi('AG10', 'KOSbelop0000');
  t.eiendomsskattMill = es == null && t.driftsinntekter != null ? 0 : mill(es);
  const f = (c) => tjenester({ [R]: kostra, KOKfunksjon0000: c });
  const helse = HELSE.reduce((a, c) => a + (f(c) ?? 0), 0);
  const s = {};
  for (const [navn, kode] of Object.entries(SEKTORER)) {
    if (f(kode) == null) continue;
    if (navn === 'helseOmsorg') { s.pleieOmsorg = mill(f(kode) - helse); s.helse = mill(helse); }
    else s[navn] = mill(f(kode));
  }
  if (Object.keys(s).length) t.sektorer = s;
  for (const k in t) if (t[k] == null) delete t[k];
  return t;
}

const landet = tall('EAK', '0');
const ut = kommuner.map((k) => {
  const t = tall(k.code, k.code);
  const sats = boligsats(k.code), sent = sentralitet[k.code];
  const rad = { knr: k.code, navn: kortnavn(k.code, k.name), fylke: fylker[k.code.slice(0, 2)] };
  for (const [n, v] of Object.entries(t)) {
    if (n !== 'sektorer') rad[n] = v;
    if (n === 'andel67' && sent) rad.sentralitet = sent;
  }
  rad.sentralitet ??= sent ?? null;
  rad.eiendomsskattBolig = sats;
  if (t.sektorer) rad.sektorer = t.sektorer;
  if (t.skattPerInnb != null) rad.skatt = runde(t.skattPerInnb / landet.skattPerInnb, 2);
  if (t.andel67 != null) rad.eldre = runde(t.andel67 / landet.andel67, 2);
  if (sent) rad.distrikt = runde((sent - 1) * 0.2, 1);
  return rad;
}).sort((a, b) => a.knr.localeCompare(b.knr));

const hode = {
  kilde: `SSB, tabell 12137, 12143, 12362 (KOSTRA-regnskap, kommunekonsern), 14674 (eiendomsskatt), 07459 (befolkning), KLASS 131/104/128 (hentet ${iDag})`,
  merk: 'Regnskapstall, ikke budsjett: SSB publiserer ikke kommunebudsjetter. Beløp i mill. kr, per innbygger i kr, prosent av brutto driftsinntekter. Sektorer er netto driftsutgifter.',
  aar: { regnskap: +aarRegnskap, befolkning: +aarBefolkning, eiendomsskattSats: +aarSats, sentralitet: `${versjon.name}, inndeling ${korrAar}` },
  landet,
};
const json = '{\n' + Object.entries(hode).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('') +
  '  "kommuner": [\n' + ut.map((r) => '    ' + JSON.stringify(r)).join(',\n') + '\n  ]\n}\n';
writeFileSync(UT, json);

const mangler = {};
for (const r of ut) for (const f of ['innbyggere', 'andel67', 'sentralitet', 'driftsinntekter', 'skattPerInnb', 'nettoDriftsresultat', 'disposisjonsfond', 'lanegjeldPerInnb', 'eiendomsskattBolig', 'sektorer'])
  if (r[f] == null) (mangler[f] ??= []).push(r.navn);
console.log(`Skrev ${ut.length} kommuner, ${(json.length / 1024).toFixed(0)} kB, til innhold/kommuner-alle.json`);
for (const [f, l] of Object.entries(mangler)) console.log(`  mangler ${f} (${l.length}): ${l.slice(0, 12).join(', ')}${l.length > 12 ? ' …' : ''}`);
