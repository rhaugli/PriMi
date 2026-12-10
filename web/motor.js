// PriMi simuleringsmotor.
// Ren logikk uten DOM: kjører likt i nettleseren og i Node (for testing og roboter).
// Spilltilstanden er et vanlig JSON-objekt, så den kan lagres og lastes direkte.

export const VERSJON = 2;

// ---------- Tilfeldighet (deterministisk med frø) ----------

function neste(S) {
  let t = (S.rng = (S.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function normal(S) {
  const u = neste(S) || 1e-9, v = neste(S);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
// Verdensmarkedene (oljepris, renter ute, fondsavkastning) har sin egen tilfeldighet. Da får du og
// en statsminister som ikke gjør noe, nøyaktig samme marked, uansett hva som skjer ellers i spillet.
function verden(S) {
  const tmp = S.rng;
  S.rng = S.vrng;
  const z = normal(S);
  S.vrng = S.rng;
  S.rng = tmp;
  return z;
}

// ---------- Modell ----------

const REGNSKAP = new Set(['skatteinntekter', 'avgiftsinntekter', 'utgifter']);

export function kompiler(kart, kal, innhold) {
  const ids = kart.variabler.map((v) => v.id);
  const idx = Object.fromEntries(ids.map((id, i) => [id, i]));
  const typ = kart.variabler.map((v) => v.type);
  const g = kal.graf;
  const alfa = typ.map((t) => g.tilpasning[t] ?? 0.5);

  // Innkommende koblinger per variabel. Spakenes direkte pengeeffekt regnes
  // mekanisk i pengelaget, så de koblingene hoppes over her.
  const inn = ids.map(() => []);
  for (const e of kart.koblinger) {
    if (typ[idx[e.fra]] === 'spak' && REGNSKAP.has(e.til)) continue;
    inn[idx[e.til]].push({ fra: idx[e.fra], w: e.s * g.vekt[e.k], lag: g.lag[e.f], f: e.f, n: e.n });
  }
  // Demp variabler med mange påvirkninger, ellers kan løkker i kartet løpe løpsk.
  for (const liste of inn) {
    const sum = liste.reduce((s, e) => s + Math.abs(e.w), 0);
    if (sum > g.maksSum) for (const e of liste) e.w *= g.maksSum / sum;
  }

  const fast = new Array(ids.length).fill(false);
  ids.forEach((id, i) => {
    if (typ[i] === 'spak' || kal.eksterne[id] || kal.trend[id] !== undefined || id === 'statsgjeld' || id === 'budsjettbalanse') fast[i] = true;
  });

  const spaker = kal.spaker.map((s) => ({ ...s, i: idx[s.id], navn: kart.variabler[idx[s.id]].navn }));
  const visning = kal.visning.map((v) => ({ ...v, i: idx[v.id] }));
  const visningMap = Object.fromEntries(visning.map((v) => [v.id, v]));
  // Gamle saker med «sjanse» trekkes nå sammen med de tilfeldige.
  const spakMap = Object.fromEntries(spaker.map((s) => [s.id, s]));
  const saker = Object.fromEntries(innhold.saker.map((s) => [s.id, s.sjanse && !s.tilfeldig ? { ...s, tilfeldig: true, vekt: s.vekt ?? s.sjanse * 10 } : s]));
  // Scenarioenes egne saker og de aktuelle sakene kommer bare inn som startsaker.
  for (const sak of innhold.scenarier?.saker || []) saker[sak.id] = sak;
  const aktuelle = (innhold.aktuelt?.saker || []).map((sak) => { saker[sak.id] = sak; return { id: sak.id, dato: sak.dato }; });
  const scenarier = innhold.scenarier?.scenarier || [];
  // Kommunene. Hver sakmal blir én sak per kommune, med kommunens navn, prosjekt og beløp fylt inn.
  const kdata = innhold.kommuner || { kommuner: [], saker: [] };
  const kommuner = ekteKommuner(kdata, innhold.kommunerAlle, innhold.alleKommuner);
  const sumVekt = kommuner.reduce((s, k) => s + kommuneVekt(k), 0);
  for (const mal of kdata.saker || []) {
    for (const k of kommuner.filter((q) => q.profil || mal.alle)) {
      if (mal.filter?.distrikt !== undefined && k.distrikt < mal.filter.distrikt) continue;
      const tall = { mrd: k.prosjekt?.mrd, halv: k.prosjekt?.mrd / 2, krise: Math.round((0.05 + k.innbyggere / 1000 * 1.5) * 100) / 100,
        lobby: Math.round((0.02 + k.innbyggere / 1000 * 0.6) * 100) / 100 };
      let t = JSON.stringify(mal).replaceAll('{kommune}', k.navn).replaceAll('{prosjekt}', k.prosjekt?.tekst ?? '');
      for (const [n, v] of Object.entries(tall)) t = t.replaceAll(`"{${n}}"`, String(v));
      const sak = JSON.parse(t);
      sak.id = `${mal.id}@${k.id}`;
      sak.kommuneId = k.id; // «kommune: true» betyr noe annet: at saken kan overlates til kommunene.
      if (sak.tilfeldig) sak.vekt = (mal.vekt ?? 1) * kommuneVekt(k) / sumVekt;
      delete sak.filter;
      delete sak.alle;
      saker[sak.id] = sak;
    }
  }
  const kommuneMap = Object.fromEntries(kommuner.map((k) => [k.id, k]));
  return { kart, kal, ids, idx, typ, alfa, inn, fast, spaker, spakMap, visning, visningMap, saker, ting: innhold.stortinget || null, kommuner, kommuneMap, kdata, sumVekt,
    scenarier, scenarioMap: Object.fromEntries(scenarier.map((x) => [x.id, x])), aktuelle,
    alleKommuner: !!innhold.alleKommuner, ssb: innhold.kommunerAlle ? { kilde: innhold.kommunerAlle.kilde, aar: innhold.kommunerAlle.aar, landet: innhold.kommunerAlle.landet } : null };
}

// Kommunene får ekte tall fra SSB (innhold/kommuner-alle.json, laget av verktoy/hent-kommuner.mjs):
// folketall, skattegrunnlag, eldreandel, sentralitet, eiendomsskatt og regnskapet.
// «basis» er hvor sunn økonomien er i regnskapet: driftsresultat, fond og gjeld. Den trekker hele spillet.
// Profilkommunene (de 13 i kommuner.json) har ordfører, prosjekt og egne saker. Med alleKommuner er
// resten av landet med også, med oppdiktede ordførere og uten egne saker.
const KOMMUNE_PARTI = ['ap', 'h', 'sp', 'frp', 'ap', 'h', 'krf', 'sp', 'ap', 'sv', 'v', 'r', 'mdg', 'ap', 'sp', 'h'];
function ekteKommuner(kdata, alle, medAlle) {
  const profil = kdata.kommuner.map((k) => ({ ...k, profil: true }));
  if (!alle) return profil;
  const fraSsb = (r) => {
    const perInnb = r.eiendomsskattMill / r.innbyggere * 1000; // kr per innbygger
    return {
      knr: r.knr, innbyggere: r.innbyggere, skatt: r.skatt, eldre: r.eldre, distrikt: r.distrikt, fylke: r.fylke,
      eiendomsskatt: klem(Math.round(Math.max(r.eiendomsskattBolig || 0, perInnb / 1500)), 0, 7),
      basis: Math.round(klem(0.12 * (r.nettoDriftsresultat - 2.3) + 0.015 * (r.disposisjonsfond - 11.7) - 0.002 * (r.lanegjeldPerInnb / 1000 - 108), -1, 1) * 100) / 100,
      ssb: r,
    };
  };
  const brukt = new Set();
  for (const k of profil) {
    const r = alle.kommuner.find((q) => q.navn === k.navn);
    if (r) { Object.assign(k, fraSsb(r)); brukt.add(r.knr); }
  }
  if (!medAlle) return profil;
  const NB = kdata.navnebank;
  const resten = alle.kommuner.filter((r) => !brukt.has(r.knr)).map((r) => {
    const h = [...r.knr].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
    const parti = r.distrikt >= 0.8 && h % 3 === 0 ? 'sp' : KOMMUNE_PARTI[h % KOMMUNE_PARTI.length];
    const naering = r.distrikt <= 0.2 ? 'tjenester' : r.distrikt >= 0.8 ? (h % 2 ? 'landbruk' : 'fiske') : 'industri';
    return { id: 'k' + r.knr, navn: r.navn, naering, profil: false, ...fraSsb(r),
      ordforer: { navn: `${NB.fornavn[h % NB.fornavn.length]} ${NB.etternavn[(h >> 4) % NB.etternavn.length]}`, parti } };
  });
  return [...profil, ...resten].sort((a, b) => b.innbyggere - a.innbyggere);
}

// ---------- Visning: indeks -> ekte enheter ----------

export function vis(M, S, id) {
  const v = M.visningMap[id];
  const base = S.base[id] ?? v.base;
  let verdi = base + v.skala * S.x[v.i];
  if (v.min !== undefined) verdi = Math.max(v.min, verdi);
  if (v.max !== undefined) verdi = Math.min(v.max, verdi);
  return verdi;
}

export function visAlle(M, S) {
  const ut = {};
  for (const v of M.visning) ut[v.id] = vis(M, S, v.id);
  return ut;
}

export function kvartalEtikett(M, k) {
  return `År ${Math.floor(k / 4) + 1} · ${M.kal.kvartalNavn[k % 4]}`;
}

export function erBudsjettKvartal(M, S) {
  return M.kal.budsjettKvartaler.includes(S.kvartal % 4);
}

// ---------- Nytt spill ----------

// mennesker: hvem som spilles av mennesker i multiplayer, f.eks. { kommuner: { oslo: true }, partier: { frp: true } }.
// scenario: id fra innhold/scenarier.json, «tilfeldig» (velges fra frøet) eller null (den gamle faste starten, brukes av testene).
// dagens: Dagens utfordring, { dato, kvartaler, saker } fra dagensOppsett.
export function nyttSpill(M, { seed = Date.now() >>> 0, parti = 'Ditt parti', utenSaker = false, mennesker = null, scenario = null, dagens = null } = {}) {
  const n = M.ids.length;
  const k = M.kal;
  const S = {
    versjon: VERSJON, seed, rng: seed >>> 0, vrng: (seed ^ 0x9e3779b9) >>> 0, parti, kvartal: 0,
    x: new Array(n).fill(0), hist: [], base: {},
    spaker: Object.fromEntries(M.spaker.map((s) => [s.id, s.standard])),
    spakerVedtatt: null,
    pulser: [], kostnader: [], formler: [],
    penger: { fond: k.penger.fond, gjeld: k.penger.gjeld, engangs: 0, kraftKo: [] },
    kapital: k.kapital.start,
    aktive: [], ferdige: {}, planlagt: [], ko: [],
    logg: [], sistePuls: {}, sisteVis: null, ferdig: false, valg: null, utenSaker,
    reformForslag: {}, reformAvtaler: [], budsjettAvtaler: [], reformer: 0, nyheter: [],
    trekk: [],
    kommuner: nyeKommuner(M), ks: { aar: -1 }, velgere: {}, utspill: {}, mennesker,
    allianser: { distrikt: [], storby: [] }, aaretsKommune: [], uke: nyUke(),
    alleKommuner: !!M.alleKommuner, stemmer: {}, krav: {}, forslag: null, mistillit: null, mistillitSist: {}, regjering: null, seter: null, skifter: [],
  };
  // Scenarioet setter verden utenfor. I tillegg varierer verden litt fra spill til spill.
  const sc = scenario && M.scenarier.length ? (M.scenarioMap[scenario] || M.scenarier[seed % M.scenarier.length]) : null;
  S.scenario = sc?.id ?? null;
  if (dagens) S.dagens = dagens;
  for (const [id, e] of Object.entries(k.eksterne)) {
    S.x[M.idx[id]] = sc ? (sc.eksterne[id] ?? e.start ?? 0) + 0.5 * e.sigma * verden(S) : e.start || 0;
  }
  const kraftKo = (pris) => new Array(k.penger.kraft.etterslep).fill(k.penger.kraft.perKrone * Math.max(0, pris - k.penger.kraft.bunn));
  S.penger.kraftKo = kraftKo(k.penger.kraft.startPris);
  for (let i = 0; i < 8; i++) S.hist.push(S.x.slice());

  // Innsving: la sjokkene som finnes ved start (strømkrisen, oljesmellen …) slå gjennom før spilleren kommer inn.
  const P = new Float64Array(n);
  for (let i = 0; i < 3; i++) grafSteg(M, S, P);
  // Kraftinntektene kommer med etterslep. Med scenario følger de strømprisen etter innsvingen.
  if (sc) S.penger.kraftKo = kraftKo(vis(M, S, 'strompris'));
  // Startsakene: scenarioets faste saker og noen trukket fra puljen. Færre enn før, så starten er lettere å komme inn i.
  // I Dagens utfordring kommer de aktuelle sakene først, og det trekkes færre fra puljen.
  if (sc) {
    const aktuelle = (dagens?.saker || []).filter((id) => M.saker[id]);
    const pulje = sc.pulje.filter((id) => M.saker[id] && !sc.faste.includes(id) && !aktuelle.includes(id));
    S.startSaker = [...aktuelle, ...sc.faste.filter((id) => M.saker[id] && !aktuelle.includes(id))];
    const trekk = dagens ? Math.max(1, sc.trekk - aktuelle.length) : sc.trekk;
    for (let i = 0; i < trekk && pulje.length; i++) S.startSaker.push(pulje.splice(Math.floor(neste(S) * pulje.length), 1)[0]);
  }
  // Juster basisverdier slik at startbildet viser ekte nøkkeltall.
  for (const v of M.visning) if (v.start !== undefined) S.base[v.id] = v.start - v.skala * S.x[v.i];
  S.spakerVedtatt = { ...S.spaker };
  S.sisteVis = visAlle(M, S);
  S.logg.push({ kvartal: -1, vis: S.sisteVis, overskrifter: [], hendelser: [], regnskap: null });
  if (!utenSaker) nyeSaker(M, S);
  return S;
}

// ---------- Handlinger i løpet av kvartalet ----------

export const DELEGERING = {
  utvalg: { navn: 'Nedsett utvalg', kapital: 0, kort: 'Parkeres i 1,5 år · 30 mill.' },
  ekspertgruppe: { navn: 'Ekspertgruppe', kapital: 0, kort: 'Parkeres i et halvt år · 5 mill.' },
  statssekretaer: { navn: 'Gi til statssekretær', kapital: 2, kort: 'Løses halvveis · risiko for skandale' },
  konsulenter: { navn: 'Leie inn konsulenter', kapital: 0, kort: 'Løses for 60 mill. · dårlig presse' },
  kommunene: { navn: 'Overlat til kommunene', kapital: 0, kort: 'Kommuneøkonomien tar regningen', krever: 'kommune' },
  horing: { navn: 'Send på høring', kapital: 0, kort: 'Utsettes ett kvartal' },
};

export function finnValg(M, sakId, valgId) {
  return M.saker[sakId]?.valg.find((v) => v.id === valgId);
}

export function handlingKost(M, h) {
  if (h.valg.startsWith('del:')) return { kapital: DELEGERING[h.valg.slice(4)].kapital };
  return { kapital: finnValg(M, h.sak, h.valg).kapital || 0 };
}

// Kapitalen som er bundet i køen. Budsjettavtaler binder også kapital.
export function koSummer(M, S) {
  let kapital = 0;
  for (const h of S.ko) kapital += handlingKost(M, h).kapital;
  kapital += S.budsjettAvtaler?.length || 0;
  return { kapital };
}

// Legg en handling i køen. Returnerer en feilmelding, eller null hvis det gikk.
export function velg(M, S, sakId, valgId) {
  const uten = S.ko.filter((h) => h.sak !== sakId);
  const ny = { sak: sakId, valg: valgId };
  const sum = koSummer(M, { ...S, ko: uten });
  const k = handlingKost(M, ny);
  if (sum.kapital + k.kapital > S.kapital) return 'Ikke nok politisk kapital.';
  if (valgId === 'del:kommunene' && !M.saker[sakId].kommune) return 'Denne saken kan ikke overlates til kommunene.';
  S.ko = uten.concat(ny);
  return null;
}

export function angre(S, sakId) {
  S.ko = S.ko.filter((h) => h.sak !== sakId);
}

// ---------- Uka: tid og steder ----------
// Hvert kvartal spiller statsministeren én uke tett på. Klokka er minutter fra mandag 08:00 (bare arbeidstid,
// 600 minutter per dag). Handlinger skjer på bestemte steder, og å reise dit tar tid. Gjør du noe et annet sted
// enn der du er, reiser du dit først. Tid som kan angres (saker i køen, budsjettposter, avtaler), regnes ut fra
// tilstanden. Reiser og ting som er gjort (spørretimen, intervjuet …), ligger fast i uke.annet.

export function nyUke() {
  return { sted: 'kontoret', reise: 0, annet: 0, gulv: 0, poster: [], gjort: {}, besokt: [] };
}

export const stedet = (M, id) => M.kal.uke.steder.find((s) => s.id === id);

export function reisetid(M, fra, til) {
  return fra === til ? 0 : stedet(M, fra).reise + stedet(M, til).reise;
}

export function sakTid(M, S, h) {
  const T = M.kal.uke.tid;
  if (h.valg.startsWith('del:')) return h.valg === 'del:statssekretaer' ? T.statssekretaer : T.deleger;
  const a = S.aktive.find((x) => x.id === h.sak);
  return T.sak + T.sakPerHete * Math.floor(a?.heat ?? 0);
}

// Hvor langt uka er kommet, i minutter. Klokka går aldri tilbake forbi et fast punkt du har vært på (gulv).
export function tidBrukt(M, S) {
  const T = M.kal.uke.tid, u = S.uke;
  let t = u.reise + u.annet;
  for (const h of S.ko) t += sakTid(M, S, h);
  t += u.poster.filter((id) => S.spaker[id] !== S.spakerVedtatt[id]).length * T.budsjettpost;
  t += ((S.budsjettAvtaler?.length || 0) + (S.reformAvtaler?.length || 0)) * T.avtale;
  t += Object.keys(S.reformForslag || {}).length * T.reformTrinn;
  return Math.max(t, u.gulv);
}

// «Onsdag 10:30». Etter fredag kl. 18 er det helg.
export function klokke(M, min) {
  const U = M.kal.uke;
  const d = Math.min(Math.floor(min / U.dagLengde), U.dager.length - 1);
  const m = 480 + min - d * U.dagLengde;
  return `${U.dager[d]} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function varighet(min) {
  const t = Math.floor(min / 60), m = min % 60;
  return t && m ? `${t} t ${m} min` : t ? `${t} t` : `${m} min`;
}

// Kjør en handling på et sted. Er det ikke tid nok til reisen og handlingen, skjer ingenting.
// Reisen telles bare hvis handlingen gikk, så et avvist trekk ikke endrer tilstanden.
function medTid(M, S, stedId, min, fn) {
  const reise = reisetid(M, S.uke.sted, stedId);
  const ledig = M.kal.uke.maks - tidBrukt(M, S);
  if (reise + min > ledig) return { feil: `Uka er full. Du trenger ${varighet(reise + min)}, men har ${varighet(Math.max(0, ledig))} igjen.` };
  const r = fn();
  if (!r?.feil) { S.uke.reise += reise; S.uke.sted = stedId; }
  return r;
}

// ---------- Trekk: alle spillerhandlinger som data ----------
// Hver handling er et lite JSON-objekt, for eksempel { t: 'velg', sak: 'strom', valg: 'a' }.
// Med frø, parti og trekklisten kan hele spillet spilles av på nytt, likt hver gang. Det er
// grunnmuren for multiplayer (se MULTIPLAYER.md): en server eller motspiller trenger bare trekkene.
// Trekkene sjekkes, fordi de i multiplayer kan komme fra en klient vi ikke stoler på.
// Robotene i verktoy/ bruker samme vei som spilleren.
export function utfor(M, S, tr) {
  const r = utforTrekk(M, S, tr);
  if (!r?.feil && Array.isArray(S.trekk)) S.trekk.push(tr);
  return r;
}

// Hvem som kan gjøre hva. Trekk uten «av» er statsministerens (enspiller).
const ROLLE = { eiendomsskatt: 'ordforer', kommuneKrav: 'ordforer', lobby: 'ordforer', allianse: 'ordforer', utspill: 'opposisjon', stem: 'opposisjon', krav: 'opposisjon', mistillit: 'opposisjon' };

function utforTrekk(M, S, tr, meldinger = S.nyheter) {
  if (S.ferdig) return { feil: 'Perioden er over.' };
  const parti = (id) => M.ting.partier.some((p) => p.id === id);
  const rolle = ROLLE[tr?.t] || 'statsminister';
  if ((tr?.av?.rolle || 'statsminister') !== rolle) return { feil: 'Det kan ikke du bestemme.' };
  if (rolle === 'ordforer' && (tr.av.kommune !== tr.kommune || !S.kommuner?.[tr.kommune])) return { feil: 'Det er ikke din kommune.' };
  if (rolle === 'opposisjon' && (tr.av.parti !== tr.parti || !parti(tr.parti) || regjeringsParti(M, S).id === tr.parti)) return { feil: 'Det er ikke ditt parti.' };
  switch (tr?.t) {
    case 'velg': {
      const a = S.aktive.find((x) => x.id === tr.sak);
      if (!a || a.parkertTil !== undefined) return { feil: 'Saken ligger ikke i innboksen.' };
      const finnes = typeof tr.valg === 'string' && (tr.valg.startsWith('del:') ? DELEGERING[tr.valg.slice(4)] : finnValg(M, tr.sak, tr.valg));
      if (!finnes) return { feil: 'Ukjent valg.' };
      const gammel = S.ko.find((h) => h.sak === tr.sak);
      const ekstra = sakTid(M, S, tr) - (gammel ? sakTid(M, S, gammel) : 0);
      return medTid(M, S, 'kontoret', Math.max(0, ekstra), () => {
        const feil = velg(M, S, tr.sak, tr.valg);
        return feil ? { feil } : null;
      });
    }
    case 'angre': angre(S, tr.sak); return null;
    case 'spak': {
      const s = M.spakMap[tr.id];
      if (!s || s.gruppe === 'Reform' || !Number.isFinite(+tr.verdi)) return { feil: 'Ukjent budsjettpost.' };
      if (!erBudsjettKvartal(M, S)) return { feil: 'Budsjettet er låst.' };
      const verdi = klem(+tr.verdi, s.min, s.max);
      const ny = !S.uke.poster.includes(tr.id) || S.spaker[tr.id] === S.spakerVedtatt[tr.id];
      return medTid(M, S, 'finans', ny && verdi !== S.spakerVedtatt[tr.id] ? M.kal.uke.tid.budsjettpost : 0, () => {
        S.spaker[tr.id] = verdi;
        if (!S.uke.poster.includes(tr.id)) S.uke.poster.push(tr.id);
        return null;
      });
    }
    case 'nullstill': S.spaker = { ...S.spakerVedtatt }; S.budsjettAvtaler = []; return null;
    case 'budsjettAvtale': {
      if (!parti(tr.parti)) return { feil: 'Ukjent parti.' };
      const gjor = () => { const feil = budsjettAvtale(M, S, tr.parti); return feil ? { feil } : null; };
      return S.budsjettAvtaler.includes(tr.parti) ? gjor() : medTid(M, S, 'stortinget', M.kal.uke.tid.avtale, gjor);
    }
    case 'reformTrinn': {
      const s = M.spakMap[tr.id];
      if (!s || s.gruppe !== 'Reform') return { feil: 'Ukjent reform.' };
      const mal = klem((S.reformForslag[s.id] ?? S.spaker[s.id]) + Math.sign(tr.d), s.min, s.max);
      const ny = !(s.id in S.reformForslag) && mal !== S.spaker[s.id];
      return medTid(M, S, 'stortinget', ny ? M.kal.uke.tid.reformTrinn : 0, () => {
        if (mal === S.spaker[s.id]) delete S.reformForslag[s.id]; else S.reformForslag[s.id] = mal;
        return null;
      });
    }
    case 'reformAvtale': {
      if (!parti(tr.parti)) return { feil: 'Ukjent parti.' };
      const i = S.reformAvtaler.indexOf(tr.parti);
      if (i >= 0) { S.reformAvtaler.splice(i, 1); return null; }
      return medTid(M, S, 'stortinget', M.kal.uke.tid.avtale, () => { S.reformAvtaler.push(tr.parti); return null; });
    }
    case 'forkast': S.reformForslag = {}; S.reformAvtaler = []; return null;
    case 'leggFrem': {
      // Arbeidet med forslaget og avtalene er gjort, så tiden ligger fast når forslaget er lagt frem.
      const T = M.kal.uke.tid;
      const arbeid = Object.keys(S.reformForslag).length * T.reformTrinn + S.reformAvtaler.length * T.avtale;
      return medTid(M, S, 'stortinget', T.leggFrem, () => {
        const r = leggFrem(M, S);
        if (!r?.feil) S.uke.annet += T.leggFrem + arbeid;
        return r;
      });
    }
    case 'simuler': return simuler(M, S);
    case 'ksTilbud': {
      if (!erKsKvartal(M, S)) return { feil: 'KS-forhandlingene er om våren.' };
      if (S.ks.aar === aaret(S)) return { feil: 'Årets forhandlinger er ferdige.' };
      const mrd = +tr.mrd;
      if (!Number.isFinite(mrd) || mrd < 0 || mrd > 12 || ![null, undefined, 'eldre', 'skole'].includes(tr.oremerket)) return { feil: 'Ugyldig tilbud.' };
      if (S.kapital - koSummer(M, S).kapital < 1) return { feil: 'Du trenger 1 politisk kapital.' };
      return medTid(M, S, 'ks', M.kal.uke.tid.ks, () => {
        S.kapital -= 1;
        S.uke.annet += M.kal.uke.tid.ks;
        return ksAvtale(M, S, mrd, tr.oremerket ?? null, meldinger);
      });
    }
    case 'reis': {
      if (!stedet(M, tr.til)) return { feil: 'Ukjent sted.' };
      return medTid(M, S, tr.til, 0, () => null);
    }
    case 'sporretime': {
      // Spørretimen er onsdag kl. 10. Kommer du tidlig, venter du. Klokka går ikke tilbake etterpå.
      const U = M.kal.uke;
      if (S.uke.gjort.sporretime) return { feil: 'Du har allerede vært i spørretimen.' };
      const fram = tidBrukt(M, S) + reisetid(M, S.uke.sted, 'stortinget');
      if (fram > U.sporretimeStart) return { feil: 'Spørretimen var onsdag kl. 10. Den rakk du ikke.' };
      const vent = U.sporretimeStart - fram;
      return medTid(M, S, 'stortinget', vent + U.tid.sporretime, () => {
        S.uke.annet += vent + U.tid.sporretime;
        S.uke.gjort.sporretime = true;
        S.uke.gulv = U.sporretimeStart + U.tid.sporretime;
        puls(M, S, 'mediestorm', -0.08, 1, 0, 'Spørretimen');
        puls(M, S, 'tillit', 0.03, 2, 0, 'Spørretimen');
        return null;
      });
    }
    case 'intervju': {
      if (S.uke.gjort.intervju) return { feil: 'Du har allerede vært i Dagsrevyen denne uka.' };
      return medTid(M, S, 'medier', M.kal.uke.tid.intervju, () => {
        S.uke.annet += M.kal.uke.tid.intervju;
        S.uke.gjort.intervju = true;
        puls(M, S, 'mediestorm', -0.25, 1, 0, 'Intervju i Dagsrevyen');
        meldinger.push('Statsministeren forklarer seg i Dagsrevyen');
        return null;
      });
    }
    case 'partiet': {
      if (S.uke.gjort.partiet) return { feil: 'Du har allerede møtt partiet denne uka.' };
      return medTid(M, S, 'partiet', M.kal.uke.tid.partiet, () => {
        S.uke.annet += M.kal.uke.tid.partiet;
        S.uke.gjort.partiet = true;
        S.kapital = Math.min(M.kal.kapital.maks, S.kapital + 1);
        puls(M, S, 'partiro', 0.1, 2, 0, 'Møte på partikontoret');
        return null;
      });
    }
    case 'besok': {
      const k = M.kommuneMap[tr.kommune], st = S.kommuner?.[tr.kommune];
      if (!k || !st) return { feil: 'Ukjent kommune.' };
      if (k.id === 'oslo') return { feil: 'Oslo er der du bor. Reis ut i landet.' };
      if (S.uke.besokt.includes(tr.kommune)) return { feil: `Du har allerede vært i ${k.navn} denne uka.` };
      return medTid(M, S, 'landet', M.kal.uke.tid.besok, () => {
        S.uke.annet += M.kal.uke.tid.besok;
        S.uke.besokt.push(tr.kommune);
        st.misnoye = klem(st.misnoye - 0.5, -2, 3);
        puls(M, S, 'tillit', 0.03, 2, 0, `Besøk i ${k.navn}`);
        meldinger.push(`Statsministeren på besøk i ${k.navn}`);
        return null;
      });
    }
    case 'eiendomsskatt': {
      const st = S.kommuner[tr.kommune], k = M.kommuneMap[tr.kommune];
      const p = Math.round(+tr.promille);
      if (!Number.isFinite(p) || p < 0 || p > 7) return { feil: 'Eiendomsskatten må være mellom 0 og 7 promille.' };
      if (p === st.eiendomsskatt) return null;
      const opp = p > st.eiendomsskatt;
      puls(M, S, 'eiendomsskatt', 0.4 * (p - st.eiendomsskatt) * kommuneVekt(k) / M.sumVekt, 4, 0, `Eiendomsskatten i ${k.navn}`);
      st.misnoye = klem(st.misnoye + (opp ? 0.15 : -0.1), -2, 3);
      st.eiendomsskatt = p;
      st.endret = S.kvartal;
      meldinger.push(`${k.navn} ${opp ? 'øker' : 'kutter'} eiendomsskatten til ${p} promille`);
      return null;
    }
    case 'kommuneKrav': {
      const mrd = Math.round(+tr.mrd);
      if (!Number.isFinite(mrd) || mrd < 0 || mrd > 12) return { feil: 'Kravet må være mellom 0 og 12 mrd.' };
      S.kommuner[tr.kommune].krav = mrd;
      return null;
    }
    case 'lobby': {
      // Ordføreren leier inn et PR-byrå og havner rett i statsministerens innboks. Én gang i året.
      const st = S.kommuner[tr.kommune], id = `klobby@${tr.kommune}`;
      if (!M.saker[id]) return { feil: 'Kommunen kan ikke drive lobbyvirksomhet.' };
      if (S.kvartal - (st.lobbySist ?? -9) < 4) return { feil: 'Du har vært i Oslo med lobbyisten for under et år siden.' };
      if (S.aktive.some((a) => a.id === id)) return { feil: 'Saken ligger allerede hos statsministeren.' };
      st.lobbySist = S.kvartal;
      st.okonomi = klem(st.okonomi - 0.1, -3, 3);
      S.aktive.push({ id, heat: 2, alder: 0, fra: S.kvartal });
      meldinger.push(`${M.kommuneMap[tr.kommune].navn} sender lobbyister til statsministeren`);
      return null;
    }
    case 'allianse': {
      const k = M.kommuneMap[tr.kommune];
      if (tr.allianse !== null && !ALLIANSER[tr.allianse]) return { feil: 'Ukjent allianse.' };
      if (tr.allianse && !ALLIANSER[tr.allianse].kan(k)) return { feil: `${k.navn} passer ikke i ${ALLIANSER[tr.allianse].navn}.` };
      for (const liste of Object.values(S.allianser)) { const i = liste.indexOf(tr.kommune); if (i >= 0) liste.splice(i, 1); }
      if (tr.allianse) S.allianser[tr.allianse].push(tr.kommune);
      return null;
    }
    case 'utspill': {
      const p = M.ting.partier.find((q) => q.id === tr.parti);
      if (!(tr.tema in p.akser)) return { feil: 'Ukjent tema.' };
      if (S.utspill[tr.parti]?.kvartal === S.kvartal) return { feil: 'Ett utspill per kvartal.' };
      // Et utspill på partiets egen hjertesak treffer best.
      S.utspill[tr.parti] = { kvartal: S.kvartal, bonus: 0.06 * (1 + Math.abs(p.akser[tr.tema])) };
      puls(M, S, 'mediestorm', 0.05, 1, 0, `Utspill fra ${p.kort}`);
      return null;
    }
    case 'stem': {
      if (!['ja', 'nei', 'avstar'].includes(tr.stemme)) return { feil: 'Ugyldig stemme.' };
      const apen = { budsjett: erBudsjettKvartal(M, S), reform: !!S.forslag, mistillit: !!S.mistillit }[tr.sak];
      if (!apen) return { feil: 'Det er ingen slik avstemning nå.' };
      (S.stemmer[tr.parti] ||= {})[tr.sak] = tr.stemme;
      return null;
    }
    case 'krav': {
      if ([...(S.budsjettAvtaler || []), ...(S.reformAvtaler || []), ...(S.forslag?.avtaler || [])].includes(tr.parti)) return { feil: 'Dere har allerede en avtale med regjeringen.' };
      if (tr.spak === null) { delete S.krav[tr.parti]; return null; }
      const s = M.spakMap[tr.spak], d = +tr.d;
      if (!s || s.gruppe === 'Reform' || !Number.isFinite(d) || d === 0 || Math.abs(d) > 1.5 * s.indeksPer) return { feil: 'Ugyldig krav.' };
      const steg = Math.round(d / s.steg) * s.steg;
      if (!steg) return { feil: 'Ugyldig krav.' };
      S.krav[tr.parti] = { tekst: kravTekst(s, steg), spak: { [s.id]: steg } };
      return null;
    }
    case 'mistillit': {
      if (S.mistillit) return { feil: 'Et mistillitsforslag er allerede fremmet.' };
      if (S.kvartal - (S.mistillitSist[tr.parti] ?? -9) < 4) return { feil: 'Partiet har fremmet mistillit for under et år siden.' };
      const p = M.ting.partier.find((q) => q.id === tr.parti);
      S.mistillit = { parti: tr.parti, kvartal: S.kvartal };
      puls(M, S, 'mediestorm', 0.3, 1, 0, `Mistillitsforslag fra ${p.kort}`);
      meldinger.push(`${p.kort} fremmer mistillitsforslag mot regjeringen`);
      return null;
    }
    default: return { feil: 'Ukjent trekk.' };
  }
}

// «Helsebudsjett: +4 mrd. kr/år»
export function kravTekst(s, d) {
  const tall = Math.abs(d).toLocaleString('nb-NO', { maximumFractionDigits: 2 });
  return `${s.navn}: ${d > 0 ? '+' : '−'}${tall} ${s.enhet.replace(/ endring$/, '')}`;
}

// Er det andre mennesker i Stortinget enn statsministeren? Da stemmes det når kvartalet er over,
// så opposisjonen rekker å bestemme seg.
export function utsattAvstemning(M, S) {
  const regj = regjeringsParti(M, S).id;
  return Object.keys(S.mennesker?.partier || {}).some((id) => id !== regj);
}

// Spill av et helt spill fra frø, parti og trekk. Gir samme tilstand som originalen.
// hopp: hopp over trekk som ikke går lenger (multiplayer etter en ny versjon av motoren), i stedet for å stoppe.
export function spillAv(M, { seed, parti, mennesker = null, scenario = null, dagens = null }, trekk, { hopp = false } = {}) {
  const S = nyttSpill(M, { seed, parti, mennesker, scenario, dagens });
  trekk.forEach((tr, i) => {
    const r = utfor(M, S, tr);
    if (r?.feil && !hopp) throw new Error(`Trekk ${i} (${tr.t}) ble avvist: ${r.feil}`);
  });
  return S;
}

// Et lite fingeravtrykk av tilstanden. Server og nettleser sammenligner det for å oppdage at de er uenige
// (for eksempel fordi nettleseren har en gammel versjon av spillet).
export function fingeravtrykk(S) {
  const t = JSON.stringify([S.kvartal, S.kapital, S.x, S.penger.fond, S.penger.gjeld, S.ko, S.regjering]);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// ---------- Kvartalet simuleres ----------

export function simuler(M, S) {
  if (S.ferdig) return null;
  const n = M.ids.length;
  const overskrifter = [];
  const hendelser = [];
  const fraVis = S.sisteVis;

  // 1. Utfør spillerens handlinger.
  const brukt = tidBrukt(M, S);
  for (const h of S.ko) utforHandling(M, S, h, overskrifter, hendelser);
  S.ko = [];
  S.reformer = 0;
  overskrifter.push(...(S.nyheter || []));
  S.nyheter = [];
  ukeSlutt(M, S, brukt, overskrifter, hendelser);

  // 1b. Avstemninger som har ventet på opposisjonen: mistillit først, så reformforslaget.
  const mistillit = S.mistillit ? mistillitAvstemning(M, S, overskrifter, hendelser) : null;
  let reform = null;
  if (S.forslag) {
    const f = S.forslag;
    S.forslag = null;
    const r = reformAvstemning(M, S, f.endringer, f.avtaler, f.tekst, overskrifter, 'reform');
    reform = { tekst: f.tekst, vedtatt: r.vedtas, ja: r.ja, nei: r.nei };
  }

  // 2. Budsjettvedtak i Stortinget.
  const budsjett = erBudsjettKvartal(M, S) ? budsjettVedtak(M, S, overskrifter, hendelser) : null;
  S.stemmer = {};

  // 3. Samfunnet reagerer.
  const P = pulsVektor(M, S);
  pengerTilGraf(M, S);
  grafSteg(M, S, P);

  // 4. Pengene.
  const regnskap = pengeSteg(M, S);

  // 4b. Kommunene. Ble KS-forhandlingen hoppet over, fikk kommunene ingenting.
  if (M.kommuner.length) {
    if (erKsKvartal(M, S) && S.ks.aar !== aaret(S)) ksAvtale(M, S, 0, null, overskrifter);
    kommuneSteg(M, S, overskrifter, hendelser);
  }

  // 5. Saker som er ignorert, vokser.
  if (!S.utenSaker) sakSteg(M, S, overskrifter, hendelser);

  // 6. Politisk kapital fylles på.
  const x = (id) => S.x[M.idx[id]];
  const opp = vis(M, S, 'oppslutning');
  const pafyll = Math.max(1, Math.round(M.kal.kapital.basis + 1.5 * (x('koalisjon') + x('partiro') + x('tillit')) / 3 + (opp - 27) / 6));
  S.kapital = Math.min(M.kal.kapital.maks, S.kapital + pafyll);

  // 7. Rapport.
  const tilVis = visAlle(M, S);
  const auto = autoOverskrifter(M, fraVis, tilVis);
  const rapport = {
    kvartal: S.kvartal,
    vis: tilVis,
    overskrifter: overskrifter.concat(auto).slice(0, 7),
    hendelser,
    regnskap,
    notat: rådgiverNotat(M, S, regnskap, fraVis, tilVis),
    pafyll,
    budsjett,
    mistillit,
    reform,
  };
  S.logg.push(rapport);
  S.sisteVis = tilVis;
  velgerSteg(M, S);
  S.kvartal++;

  if (S.kvartal >= kvartaler(M, S)) {
    S.ferdig = true;
  } else if (!S.utenSaker) {
    nyeSaker(M, S);
  }
  return rapport;
}

// Uka er over. Helgejobbing sliter, og en statsminister som ikke stiller i spørretimen, får høre det.
function ukeSlutt(M, S, brukt, overskrifter, hendelser) {
  const helg = Math.max(0, brukt - M.kal.uke.normal);
  if (helg > 0) {
    puls(M, S, 'slitasje', 0.1 * helg / 60, 4, 0, 'Helgejobbing');
    hendelser.push(`Du jobbet ${varighet(helg)} i helgen. Det tærer på regjeringen.`);
  }
  if (!S.uke.gjort.sporretime && !S.utenSaker) {
    puls(M, S, 'mediestorm', 0.1, 1, 0, 'Uteble fra spørretimen');
    overskrifter.push('Statsministeren uteble fra spørretimen');
  }
  S.uke = nyUke();
}

// Hvor mange kvartaler spillet varer: en hel periode, eller ett år i Dagens utfordring.
export function kvartaler(M, S) { return S.dagens?.kvartaler ?? M.kal.kvartalerPerPeriode; }

function utforHandling(M, S, h, overskrifter, hendelser) {
  const sak = M.saker[h.sak];
  const a = S.aktive.find((x) => x.id === h.sak);
  if (!sak || !a) return;
  const anbefalt = sak.valg.find((v) => v.standard) || sak.valg[0];

  if (!h.valg.startsWith('del:')) {
    bruk(M, S, finnValg(M, h.sak, h.valg), 1, overskrifter, true, `«${sak.tittel}», valg ${h.valg.toUpperCase()}`, sak.kommuneId);
    // En statsminister som tar saker selv, oppleves som handlekraftig, uansett hva som velges.
    puls(M, S, 'mediestorm', -0.15, 1, 0, 'Du tok saker selv');
    puls(M, S, 'tillit', 0.05, 2, 0, 'Du tok saker selv');
    lukk(S, a);
    return;
  }
  const type = h.valg.slice(4);
  const kilde = `«${sak.tittel}»: ${DELEGERING[type].navn.toLowerCase()}`;
  S.kapital -= DELEGERING[type].kapital;
  const parker = (kv, merknad) => { a.parkertTil = S.kvartal + kv; a.merknad = merknad; a.heat = 1; };
  if (type === 'utvalg') {
    S.penger.engangs += 0.03;
    puls(M, S, 'byrakrati', 0.1, 8, 0, kilde);
    puls(M, S, 'mediestorm', -0.2, 2, 0, kilde);
    const v = sak.valg[Math.floor(neste(S) * sak.valg.length)];
    parker(6, `Utvalget har levert. 1 400 sider. Det anbefaler: «${v.tekst}».`);
    hendelser.push(`«${sak.tittel}» er sendt til et utvalg.`);
  } else if (type === 'ekspertgruppe') {
    S.penger.engangs += 0.005;
    const v = sak.valg[Math.floor(neste(S) * sak.valg.length)];
    parker(2, `Ekspertgruppen anbefaler: «${v.tekst}». Opposisjonen kaller det et bestillingsverk.`);
  } else if (type === 'horing') {
    parker(1, 'Høringen er over. 412 svar. 409 er imot, uansett hva det gjelder.');
  } else if (type === 'statssekretaer') {
    if (neste(S) < 0.15) {
      puls(M, S, 'skandaler', 0.8, 1, 0, kilde);
      overskrifter.push(`Statssekretær i hardt vær etter «${sak.tittel.toLowerCase()}»`);
    }
    bruk(M, S, anbefalt, 0.6, null, false, kilde, sak.kommuneId);
    lukk(S, a);
  } else if (type === 'konsulenter') {
    S.penger.engangs += 0.06;
    puls(M, S, 'mediestorm', 0.2, 1, 0, kilde);
    puls(M, S, 'konsulenter', 0.3, 2, 0, kilde);
    bruk(M, S, anbefalt, 0.8, null, false, kilde, sak.kommuneId);
    overskrifter.push(`Konsulentene fakturerte 60 millioner for «${sak.tittel.toLowerCase()}»`);
    lukk(S, a);
  } else if (type === 'kommunene') {
    puls(M, S, 'kommuneokonomi', -0.4, 6, 0, kilde);
    hendelser.push(`Kommunene har fått ansvaret for «${sak.tittel.toLowerCase()}». Pengene kommer i neste budsjett. Kanskje.`);
    lukk(S, a);
  }
}

function bruk(M, S, o, faktor, overskrifter, betal = false, kilde, kommune) {
  if (!o) return;
  if (kommune && S.kommuner?.[kommune]) kommuneEffekt(M, S, kommune, o, faktor);
  if (betal) S.kapital -= o.kapital || 0;
  for (const e of o.effekter || []) puls(M, S, e.var, e.v * faktor, e.q, e.etter || 0, kilde);
  for (const [id, d] of Object.entries(o.spak || {})) {
    const s = M.spaker.find((x) => x.id === id);
    S.spaker[id] = klem(S.spaker[id] + d * faktor, s.min, s.max);
    if (S.spakerVedtatt) S.spakerVedtatt[id] = S.spaker[id];
  }
  if (o.kostAar) S.kostnader.push({ mrdAar: o.kostAar * faktor, igjen: o.kostQ ?? -1, etter: 0 });
  if (o.engangs) S.penger.engangs += o.engangs * faktor;
  if (o.formel) S.formler.push({ formel: o.formel, igjen: o.formelQ ?? -1, faktor });
  for (const f of o.folger || []) if (neste(S) < f.sjanse) S.planlagt.push({ sak: f.sak, kvartal: S.kvartal + f.etter });
  if (overskrifter && o.overskrift) overskrifter.push(o.overskrift);
}

function lukk(S, a) {
  S.aktive = S.aktive.filter((x) => x !== a);
  S.ferdige[a.id] = S.kvartal;
}

// kilde: hvilken beslutning eller hendelse som ga utslaget, så konsekvenssporingen kan vise den.
function puls(M, S, id, v, q = 1, etter = 0, kilde) {
  if (M.idx[id] === undefined) return;
  const p = { i: M.idx[id], v, igjen: q, etter };
  if (kilde) p.k = kilde;
  S.pulser.push(p);
}

function pulsVektor(M, S) {
  const P = new Float64Array(M.ids.length);
  const beholdes = [];
  const kilder = {};
  for (const p of S.pulser) {
    if (p.etter > 0) { p.etter--; beholdes.push(p); continue; }
    P[p.i] += p.v;
    const liste = (kilder[M.ids[p.i]] ||= []);
    const k = p.k || 'Tidligere beslutninger';
    const f = liste.find((x) => x.k === k);
    if (f) f.v += p.v; else liste.push({ k, v: p.v });
    if (p.igjen === -1) beholdes.push(p);
    else if (--p.igjen > 0) beholdes.push(p);
  }
  S.pulser = beholdes;
  S.sistePuls = kilder;
  return P;
}

const klem = (v, a, b) => Math.min(b, Math.max(a, v));

function grafSteg(M, S, P) {
  const g = M.kal.graf;
  const n = M.ids.length;
  const x = S.x;
  const ny = x.slice();

  for (let i = 0; i < n; i++) if (M.typ[i] === 'spak') ny[i] = P[i];
  for (const s of M.spaker) ny[s.i] = (S.spaker[s.id] - s.standard) / s.indeksPer + P[s.i];
  for (const [id, e] of Object.entries(M.kal.eksterne)) {
    const i = M.idx[id];
    ny[i] = e.rho * x[i] + e.sigma * verden(S) + P[i];
  }
  // Trender: aldring går bare én vei, mens slitasje kan hentes inn igjen med rolige kvartaler.
  for (const [id, t] of Object.entries(M.kal.trend)) {
    const i = M.idx[id];
    ny[i] = klem(x[i] * (1 - (M.kal.trendRetur?.[id] || 0)) + t + P[i], -g.klemme, g.klemme);
  }

  for (let pass = 0; pass < g.pass; pass++) {
    for (let j = 0; j < n; j++) {
      if (M.fast[j]) continue;
      let mal = P[j];
      for (const e of M.inn[j]) mal += e.w * (e.lag === 0 ? ny[e.fra] : S.hist[e.lag - 1][e.fra]);
      ny[j] = klem(x[j] + M.alfa[j] * (mal - x[j]), -g.klemme, g.klemme);
    }
  }

  S.hist.unshift(x);
  if (S.hist.length > 8) S.hist.pop();
  S.x = ny;
}

// Konsekvenssporing: hva trekker en variabel opp og ned akkurat nå?
// Bidragene regnes som i grafSteg, fra tilstanden etter siste kvartal (S.hist[0] er kvartalet før).
// Spaker, verdensmarkeder, trender og statskassen er endestasjoner: der stopper sporet.
export function arsaker(M, S, id) {
  const j = M.idx[id];
  const v = M.kart.variabler[j];
  const ut = {
    id, navn: v.navn, type: v.type, beskrivelse: v.beskrivelse,
    x: S.x[j], endring: S.x[j] - (S.hist[0]?.[j] ?? S.x[j]),
    historikk: [...S.hist.map((h) => h[j]).reverse(), S.x[j]],
    bidrag: [], beslutninger: (S.sistePuls?.[id] || []).filter((b) => Math.abs(b.v) > 0.005),
  };
  if (M.spakMap[id]) ut.ende = 'spak';
  else if (M.kal.eksterne[id]) ut.ende = 'ekstern';
  else if (M.kal.trend[id] !== undefined) ut.ende = 'trend';
  else if (id === 'statsgjeld' || id === 'budsjettbalanse') ut.ende = 'penger';
  if (!M.fast[j]) {
    const alle = M.inn[j].map((e) => ({
      id: M.ids[e.fra], navn: M.kart.variabler[e.fra].navn, f: e.f, n: e.n,
      b: e.w * (e.lag === 0 ? S.x[e.fra] : (S.hist[e.lag] ?? S.hist.at(-1))[e.fra]),
    }));
    // Hvor kreftene samlet vil ha tallet. Variabelen flytter seg gradvis dit.
    ut.mal = alle.reduce((s, b) => s + b.b, 0) + ut.beslutninger.reduce((s, b) => s + b.v, 0);
    ut.bidrag = alle.filter((b) => Math.abs(b.b) > 0.005).sort((a, b) => Math.abs(b.b) - Math.abs(a.b));
  }
  return ut;
}

// Følg pengene: gjelden og underskuddet i statskassen virker tilbake på samfunnet.
// Underskudd gir inflasjon og svekker troen på handlingsregelen, og det gir høyere rente.
function pengerTilGraf(M, S) {
  const k = M.kal.penger;
  const tak = M.kal.graf.klemme;
  S.x[M.idx.statsgjeld] = klem((S.penger.gjeld - k.gjeld) / 400, -tak, tak);
  S.x[M.idx.budsjettbalanse] = klem((S.penger.balanseSnitt || 0) / k.underskuddPerIndeks, -tak, tak);
}

function pengeSteg(M, S) {
  const k = M.kal.penger;
  const x = (id) => S.x[M.idx[id]];
  const vekst = (konto) => Math.pow(1 + (k.vekstPerKvartal?.[konto] || 0), S.kvartal);
  let skatt = k.skatt * vekst('skatt'), avgift = k.avgift * vekst('avgift'), utg = k.utgifter * vekst('utgifter');
  let spakNetto = 0;
  for (const s of M.spaker) {
    const d = (S.spaker[s.id] - s.standard) * (s.perEnhet || 0) / 4;
    if (s.konto === 'skatt') { skatt += d; spakNetto += d; }
    else if (s.konto === 'avgift') { avgift += d; spakNetto += d; }
    else if (s.konto === 'utgift') { utg += d; spakNetto -= d; }
  }
  skatt *= 1 + 0.04 * x('skatteinntekter');
  avgift *= 1 + 0.04 * x('avgiftsinntekter');
  utg *= 1 + 0.03 * x('utgifter');

  let tiltak = 0;
  S.kostnader = S.kostnader.filter((c) => {
    tiltak += c.mrdAar / 4;
    return c.igjen === -1 || --c.igjen > 0;
  });

  const pris = vis(M, S, 'strompris');
  const sesong = k.sesong[S.kvartal % 4];
  let stromtiltak = 0;
  S.formler = S.formler.filter((f) => {
    if (f.formel === 'norgespris') stromtiltak += (pris - 0.4) * 3.5 * sesong * 1.25 * f.faktor;
    if (f.formel === 'stromstotte') stromtiltak += Math.max(0, pris - 0.75) * 0.9 * 4.5 * sesong * 1.25 * f.faktor;
    return f.igjen === -1 || --f.igjen > 0;
  });

  // Kraftselskapenes ekstra skatt og utbytte betales med etterslep.
  S.penger.kraftKo.push(k.kraft.perKrone * Math.max(0, pris - k.kraft.bunn));
  const kraft = S.penger.kraftKo.shift();

  const engangs = S.penger.engangs;
  S.penger.engangs = 0;
  const petro = k.petro * (1 + 0.3 * (x('oljepris') + x('gasspris')) / 2);
  const oljepenger = (S.spaker.spak_oljepenger / 100) * S.penger.fond / 4;
  const ekstraOlje = ((S.spaker.spak_oljepenger - M.spakMap.spak_oljepenger.standard) / 100) * S.penger.fond / 4;
  // Renter på gjelden du har lagt til. Den gamle gjelden ligger allerede i driften.
  const renter = Math.max(0, S.penger.gjeld - k.gjeld) * (vis(M, S, 'styringsrente') + k.gjeldsrente.paslag) / 100 / 4;
  const inntekter = skatt + avgift + kraft + k.utbytte;
  const utgifter = utg + tiltak + stromtiltak + engangs + renter;
  const balanse = inntekter + oljepenger - utgifter;
  const avkastning = k.fondAvkastning.snitt + k.fondAvkastning.sigma * verden(S);
  S.penger.gjeld -= balanse;
  S.penger.fond = S.penger.fond * (1 + avkastning) + petro - oljepenger;
  // Underskuddet som skyldes politikken, ikke konjunkturene: dine spaker, tiltak, renter på
  // ny gjeld og oljepenger utover dagens uttak. Glattet over omtrent et år.
  const politikk = spakNetto - tiltak - stromtiltak - engangs - renter - ekstraOlje;
  S.penger.balanseSnitt = 0.75 * (S.penger.balanseSnitt || 0) + 0.25 * politikk;

  return {
    skatt, avgift, kraft, utbytte: k.utbytte, oljepenger, petro,
    drift: utg, tiltak, stromtiltak, engangs, renter, spakNetto, ekstraOlje,
    inntekter, utgifter, balanse, avkastning,
    fond: S.penger.fond, gjeld: S.penger.gjeld,
    uttakProsent: S.spaker.spak_oljepenger,
  };
}

// Budsjettet må gjennom Stortinget. Returnerer hva som ble vedtatt, slik at spilleren ser at det virket.
function budsjettVedtak(M, S, overskrifter, hendelser) {
  const e = budsjettEndringer(M, S);
  const avt = S.budsjettAvtaler || [];
  S.budsjettAvtaler = [];
  if (!Object.keys(e).length) return null;
  const r = stemmer(M, S, e, avt, false, 'budsjett');
  const endringer = Object.entries(e).map(([id, d]) => {
    const s = M.spakMap[id];
    const mrdAar = s.konto === 'oljepenger' ? d / 100 * S.penger.fond : d * (s.perEnhet || 0) * (s.konto === 'utgift' ? -1 : 1);
    return { id, navn: s.navn, fra: S.spakerVedtatt[id], til: S.spaker[id], enhet: s.enhet, mrdAar };
  });
  const host = M.kal.budsjettKvartaler[0] !== S.kvartal % 4;
  if (r.vedtas) {
    S.kapital -= avt.length;
    S.spakerVedtatt = { ...S.spaker };
    const med = avt.map((id) => M.ting.partier.find((p) => p.id === id).kort);
    overskrifter.push(`${host ? 'Statsbudsjettet' : 'Revidert budsjett'} vedtatt${med.length ? ` med støtte fra ${med.join(' og ')}` : ''}`);
  } else {
    for (const id of Object.keys(e)) S.spaker[id] = S.spakerVedtatt[id];
    S.kapital = Math.max(0, S.kapital - 2);
    puls(M, S, 'mediestorm', 0.8, 2, 0, 'Budsjettet falt');
    puls(M, S, 'tillit', -0.2, 4, 0, 'Budsjettet falt');
    puls(M, S, 'partiro', 0.4, 4, 0, 'Budsjettet falt');
    overskrifter.unshift('BUDSJETTET FALT: Stortinget nektet å gi regjeringen flertall');
    hendelser.push('Budsjettendringene dine ble stemt ned. Alt står som før, og du mistet 2 poeng politisk kapital.');
  }
  return { endringer, vedtatt: r.vedtas, ja: r.ja, nei: r.nei };
}

// ---------- Stortinget ----------

// Partiene med seter. Spillerens parti bytter seter med det største partiet og danner regjering.
// Etter et regjeringsskifte (mistillit) står setene som de var, og S.regjering sier hvem som styrer.
// Partienes krav kan endres av en spiller (trekket «krav»).
export function partier(M, S) {
  const liste = M.ting.partier.map((p) => ({ ...p, onske: S.krav?.[p.id] || p.onske }));
  if (S.regjering) {
    for (const p of liste) { p.seter = S.seter[p.id]; if (p.id === S.regjering) p.regjering = true; }
  } else {
    const meg = liste.find((p) => p.navn === S.parti) || liste[0];
    const storst = liste.reduce((a, b) => (b.seter > a.seter ? b : a));
    [meg.seter, storst.seter] = [storst.seter, meg.seter];
    meg.regjering = true;
  }
  return liste.sort((a, b) => b.seter - a.seter);
}

// Hvordan stemmer partiene over et sett endringer? endringer = { spakId: endring }.
// medAvtaler: legg avtalepartienes krav inn i forslaget (reformer). For budsjettet ligger de allerede i spakene.
// sak: «budsjett» eller «reform». Partier som styres av en spiller og har stemt selv, følger sin egen stemme.
export function stemmer(M, S, endringer, avtaler = [], medAvtaler = true, sak = null) {
  const T = M.ting;
  const alle = { ...endringer };
  const onske = (id) => partier(M, S).find((p) => p.id === id).onske;
  if (medAvtaler) for (const id of avtaler) {
    for (const [s, d] of Object.entries(onske(id).spak)) alle[s] = (alle[s] || 0) + d;
  }
  const bias = T.opposisjonsTrekk + (vis(M, S, 'oppslutning') - 27) / 25 + 0.3 * S.x[M.idx.koalisjon];
  const liste = partier(M, S).map((p) => {
    if (p.regjering) return { ...p, s: 9, stemme: 'ja', grunn: null, avtale: false };
    let s = bias, grunn = null;
    for (const [id, d] of Object.entries(alle)) {
      const sp = M.spakMap[id], syn = T.syn[id];
      if (!d || !sp || !syn) continue;
      let w = (syn.alle || 0) + (syn.partier?.[p.id] || 0);
      for (const [a, v] of Object.entries(syn.akser || {})) w += v * (p.akser[a] || 0);
      const b = (d / sp.indeksPer) * w;
      s += b;
      if (!grunn || Math.abs(b) > Math.abs(grunn.b)) grunn = { id, navn: sp.navn, b };
    }
    const avtale = avtaler.includes(p.id);
    if (avtale) s += T.avtaleBonus;
    const egen = sak && S.stemmer?.[p.id]?.[sak];
    if (egen) return { ...p, s, stemme: egen, grunn, avtale, egen: true };
    return { ...p, s, stemme: s >= T.terskel ? 'ja' : s <= -T.terskel ? 'nei' : 'avstar', grunn, avtale };
  });
  const sum = (k) => liste.filter((p) => p.stemme === k).reduce((a, p) => a + p.seter, 0);
  const ja = sum('ja'), nei = sum('nei');
  return { partier: liste, ja, nei, avstar: sum('avstar'), vedtas: ja > nei, endringer: alle };
}

export function budsjettEndringer(M, S) {
  const e = {};
  for (const s of M.spaker) {
    if (s.gruppe === 'Reform') continue;
    const d = S.spaker[s.id] - S.spakerVedtatt[s.id];
    if (Math.abs(d) > 1e-9) e[s.id] = d;
  }
  return e;
}

export function reformEndringer(M, S) {
  const e = {};
  for (const [id, mal] of Object.entries(S.reformForslag || {})) if (mal !== S.spaker[id]) e[id] = mal - S.spaker[id];
  return e;
}

// Slå en budsjettavtale av eller på. Partiets krav legges rett inn i budsjettforslaget.
export function budsjettAvtale(M, S, partiId) {
  S.budsjettAvtaler ||= [];
  const i = S.budsjettAvtaler.indexOf(partiId);
  if (i < 0 && S.kapital - koSummer(M, S).kapital < 1) return 'Ikke nok politisk kapital.';
  const f = i < 0 ? 1 : -1;
  for (const [id, d] of Object.entries(partier(M, S).find((p) => p.id === partiId).onske.spak)) {
    const s = M.spakMap[id];
    S.spaker[id] = klem(S.spaker[id] + f * d, s.min, s.max);
  }
  if (i < 0) S.budsjettAvtaler.push(partiId); else S.budsjettAvtaler.splice(i, 1);
  return null;
}

export function reformKost(S) { return 1 + (S.reformAvtaler?.length || 0); }

// Legg reformforslaget frem for Stortinget. I enspiller stemmes det med en gang. Sitter det andre
// spillere i Stortinget, stemmes det når kvartalet er over, så de rekker å bestemme seg.
export function leggFrem(M, S) {
  const e = reformEndringer(M, S);
  if (!Object.keys(e).length) return { feil: 'Forslaget endrer ingenting ennå.' };
  if (S.forslag) return { feil: 'Et forslag venter allerede på avstemning.' };
  const sum = koSummer(M, S);
  const kost = reformKost(S);
  if (S.kapital - sum.kapital < kost) return { feil: `Du trenger ${kost} politisk kapital.` };
  S.kapital -= kost;
  S.reformer = (S.reformer || 0) + 1;
  const tekst = Object.entries(e).map(([id, d]) => {
    const s = M.spakMap[id];
    return `${s.navn}: ${s.trinn[S.spaker[id] + d].toLowerCase()}`;
  }).join(', ');
  const avtaler = S.reformAvtaler;
  S.reformForslag = {};
  S.reformAvtaler = [];
  if (utsattAvstemning(M, S)) {
    S.forslag = { endringer: e, avtaler, tekst };
    S.nyheter.push(`Regjeringen legger frem: ${tekst}`);
    return { utsatt: true, tekst };
  }
  return reformAvstemning(M, S, e, avtaler, tekst, S.nyheter);
}

function reformAvstemning(M, S, e, avtaler, tekst, meldinger, sak = null) {
  const r = stemmer(M, S, e, avtaler, true, sak);
  if (r.vedtas) {
    for (const [id, d] of Object.entries(r.endringer)) {
      const s = M.spakMap[id];
      S.spaker[id] = klem(S.spaker[id] + d, s.min, s.max);
      S.spakerVedtatt[id] = klem(S.spakerVedtatt[id] + d, s.min, s.max);
    }
    puls(M, S, 'tillit', 0.05, 2, 0, 'Reform vedtatt i Stortinget');
    meldinger.push(`Stortinget sa ja (${r.ja} mot ${r.nei}): ${tekst}`);
  } else {
    puls(M, S, 'mediestorm', 0.4, 1, 0, 'Nederlag i Stortinget');
    puls(M, S, 'tillit', -0.1, 2, 0, 'Nederlag i Stortinget');
    puls(M, S, 'partiro', 0.15, 2, 0, 'Nederlag i Stortinget');
    meldinger.push(`Nederlag i Stortinget (${r.ja} mot ${r.nei}): ${tekst} falt`);
  }
  r.tekst = tekst;
  return r;
}

// ---------- Mistillit og regjeringsskifte ----------
// Et opposisjonsparti kan fremme mistillit. Det stemmes over når kvartalet er over. Partier uten spiller
// stemmer for når regjeringen er upopulær og mediestormen raser, men ikke hvis de nettopp har fått en avtale.
// Hvordan partiene ville stemt over mistillit fremmet av «parti» nå. Brukes også som prognose i grensesnittet.
export function mistillitStemmer(M, S, parti) {
  const m = { parti };
  const opp = vis(M, S, 'oppslutning');
  const storm = S.x[M.idx.mediestorm];
  const kjopt = [...(S.budsjettAvtaler || []), ...(S.reformAvtaler || [])];
  const liste = partier(M, S).map((p) => {
    if (p.regjering) return { ...p, stemme: 'nei' };
    const egen = S.stemmer?.[p.id]?.mistillit;
    if (egen) return { ...p, stemme: egen, egen: true };
    const s = -1.5 + (27 - opp) / 6 + 0.4 * storm + 0.3 * (p.protest || 0) + (p.id === m.parti ? 9 : 0) - (kjopt.includes(p.id) ? 2 : 0);
    return { ...p, stemme: s > 0 ? 'ja' : 'nei' };
  });
  const sum = (k) => liste.filter((p) => p.stemme === k).reduce((a, p) => a + p.seter, 0);
  const ja = sum('ja'), nei = sum('nei');
  return { parti, ja, nei, falt: ja > M.ting.seter / 2,
    partier: liste.map((p) => ({ id: p.id, kort: p.kort, navn: p.navn, farge: p.farge, seter: p.seter, stemme: p.stemme, egen: !!p.egen })) };
}

function mistillitAvstemning(M, S, overskrifter, hendelser) {
  const m = S.mistillit;
  const r = mistillitStemmer(M, S, m.parti);
  S.mistillit = null;
  S.mistillitSist[m.parti] = S.kvartal;
  const liste = r.partier, { ja, nei } = r;
  const fremmer = liste.find((p) => p.id === m.parti);
  if (r.falt) {
    // Det største partiet som stemte for, danner regjering.
    r.ny = liste.filter((p) => p.stemme === 'ja').sort((a, b) => b.seter - a.seter || (b.id === m.parti) - (a.id === m.parti))[0].id;
    regjeringsskifte(M, S, r.ny, overskrifter, hendelser, `mistillitsforslaget fra ${fremmer.kort}`);
  } else {
    S.velgere[m.parti] = (S.velgere[m.parti] || 0) - 0.1;
    puls(M, S, 'tillit', 0.05, 2, 0, 'Regjeringen overlevde mistillit');
    overskrifter.unshift(`Regjeringen overlevde mistilliten fra ${fremmer.kort} (${ja} mot ${nei})`);
  }
  return r;
}

// Regjeringen byttes uten valg. Det nye regjeringspartiet overtar staten som den er: gjeld, fond, saker og
// vedtatt budsjett. Det som lå på bordet (budsjettforslag, avtaler, reformforslag), faller.
export function regjeringsskifte(M, S, nyId, overskrifter, hendelser, grunn) {
  const liste = maling(M, S);
  const gammel = liste.find((p) => p.regjering), ny = liste.find((p) => p.id === nyId);
  S.seter = Object.fromEntries(liste.map((p) => [p.id, p.seter]));
  S.regjering = nyId;
  S.parti = ny.navn;
  // Regjeringens oppslutning blir det nye partiets. Det gamle partiet tar med seg velgerne sine i opposisjon.
  const v = M.visningMap.oppslutning;
  S.base.oppslutning = (S.base.oppslutning ?? v.base) + ny.andel - gammel.andel;
  delete S.velgere[nyId];
  const resten = liste.filter((p) => p.id !== nyId && p.id !== gammel.id).reduce((a, p) => a + p.seter * Math.exp(S.velgere[p.id] || 0), 0);
  const w = gammel.andel * resten / Math.max(1, 100 - ny.andel - gammel.andel);
  S.velgere[gammel.id] = Math.log(Math.max(1e-6, w) / gammel.seter);
  S.spaker = { ...S.spakerVedtatt };
  S.budsjettAvtaler = []; S.reformForslag = {}; S.reformAvtaler = []; S.forslag = null; S.ko = [];
  delete S.krav[nyId];
  S.kapital = M.kal.kapital.start;
  S.skifter.push({ kvartal: S.kvartal, fra: gammel.id, til: nyId, grunn });
  overskrifter.unshift(`REGJERINGEN ER FELT: ${ny.navn} danner ny regjering`);
  hendelser.push(`${gammel.navn} går i opposisjon etter ${grunn}. ${ny.navn} overtar staten som den er.`);
}

// Eldre lagrede spill mangler nye felt. Fyll dem inn.
export function migrer(M, S) {
  for (const s of M.spaker) {
    if (S.spaker[s.id] === undefined) S.spaker[s.id] = s.standard;
    if (S.spakerVedtatt[s.id] === undefined) S.spakerVedtatt[s.id] = s.standard;
  }
  S.reformForslag ||= {}; S.reformAvtaler ||= []; S.budsjettAvtaler ||= []; S.nyheter ||= []; S.reformer ||= 0;
  // Den gamle «hvorfor»-listen er erstattet av konsekvenssporingen (arsaker).
  S.sistePuls ||= {};
  delete S.forklaring;
  // Spill startet før trekkloggen fantes, kan ikke spilles av. null betyr «logges ikke».
  if (S.trekk === undefined) S.trekk = null;
  if (S.vrng === undefined) S.vrng = (S.seed ^ 0x9e3779b9 ^ S.kvartal) >>> 0;
  S.kommuner ||= nyeKommuner(M); S.ks ||= { aar: -1 }; S.velgere ||= {}; S.utspill ||= {};
  S.stemmer ||= {}; S.krav ||= {}; S.forslag ??= null; S.mistillit ??= null; S.mistillitSist ||= {};
  S.regjering ??= null; S.seter ??= null; S.skifter ||= [];
  S.allianser ||= { distrikt: [], storby: [] }; S.aaretsKommune ||= [];
  S.scenario ??= null;
  S.uke ||= nyUke();
  return S;
}

function sakSteg(M, S, overskrifter, hendelser) {
  for (const a of S.aktive.slice()) {
    const sak = M.saker[a.id];
    if (a.parkertTil !== undefined) {
      if (S.kvartal + 1 >= a.parkertTil) { delete a.parkertTil; a.tilbake = true; }
      continue;
    }
    a.alder++;
    const varm = a.heat >= 3;
    a.heat = Math.min(3, a.heat + (sak.vekst ?? 0.5));
    if (!varm && a.heat >= 3) hendelser.push(`Saken «${sak.tittel}» brenner nå.`);
    if (a.heat >= 3) for (const e of sak.ignorert || []) puls(M, S, e.var, e.v, 1, 0, `«${sak.tittel}» brenner (ignorert)`);
    if (sak.utlop && a.alder >= sak.utlop.kvartaler) {
      if (sak.utlop.valg) bruk(M, S, finnValg(M, sak.id, sak.utlop.valg), 1, overskrifter, false, `«${sak.tittel}», avgjort av andre`, sak.kommuneId);
      else {
        for (const e of sak.utlop.effekter || []) puls(M, S, e.var, e.v, e.q, e.etter || 0, `«${sak.tittel}», avgjort av andre`);
        if (sak.utlop.overskrift) overskrifter.push(sak.utlop.overskrift);
      }
      hendelser.push(`Du tok ingen beslutning om «${sak.tittel}». Andre gjorde det for deg.`);
      lukk(S, a);
    }
  }
}

function nyeSaker(M, S) {
  const k = S.kvartal;
  const aktiv = new Set(S.aktive.map((a) => a.id));
  const legg = (sak) => { S.aktive.push({ id: sak.id, heat: sak.heat ?? 1, alder: 0, fra: k }); aktiv.add(sak.id); };
  const sc = S.scenario && M.scenarioMap[S.scenario];
  if (sc && k === 0) for (const id of S.startSaker || []) legg(M.saker[id]);

  for (const p of S.planlagt.filter((p) => p.kvartal <= k)) if (!aktiv.has(p.sak)) legg(M.saker[p.sak]);
  S.planlagt = S.planlagt.filter((p) => p.kvartal > k);

  // Faste startsaker og saker som utløses av tilstanden i landet.
  const pott = [];
  for (const sak of Object.values(M.saker)) {
    if (aktiv.has(sak.id)) continue;
    const sist = S.ferdige[sak.id];
    if (sist !== undefined && k - sist < (sak.gjentas ?? 8)) continue;
    if (sak.start !== undefined) {
      // Med scenario: startsakene i puljen som ikke ble trukket, kan komme senere som vanlige saker.
      if (sc) { if (k >= 2 && sc.pulje.includes(sak.id)) pott.push(sak); }
      else if (sak.start === k && sist === undefined) legg(sak);
      continue;
    }
    if (k < (sak.fra ?? 0)) continue;
    if (sak.sesong && !sak.sesong.includes(k % 4)) continue;
    if (sak.trigger) {
      const v = sak.trigger.spak ? S.spaker[sak.trigger.spak] : sak.trigger.kommune ? S.kommuner?.[sak.kommuneId]?.[sak.trigger.kommune] : vis(M, S, sak.trigger.var);
      if ((sak.trigger.over !== undefined && v > sak.trigger.over) || (sak.trigger.under !== undefined && v < sak.trigger.under)) legg(sak);
    } else if (sak.tilfeldig) {
      pott.push(sak);
    }
  }

  // Verden venter ikke: hvert kvartal kommer det nye saker, trukket med vekt.
  const [min, max] = M.kal.nyeSakerPerKvartal || [3, 5];
  let antall = k === 0 ? 0 : min + Math.floor(neste(S) * (max - min + 1));
  while (antall-- > 0 && pott.length) {
    const total = pott.reduce((s, x) => s + (x.vekt ?? 1), 0);
    let r = neste(S) * total;
    const i = pott.findIndex((x) => (r -= x.vekt ?? 1) <= 0);
    legg(pott.splice(i < 0 ? 0 : i, 1)[0]);
  }
}

function formater(v, d) {
  return v.toLocaleString('nb-NO', { minimumFractionDigits: d.des, maximumFractionDigits: d.des }) + (d.enhet && d.enhet !== 'indeks' ? (d.enhet === '%' ? ' %' : ' ' + d.enhet) : '');
}
export { formater };

function autoOverskrifter(M, fra, til) {
  const kand = [];
  for (const v of M.visning) {
    if (!v.opp && v.id !== 'oppslutning') continue;
    const d = til[v.id] - fra[v.id];
    if (Math.abs(d) < v.terskel) continue;
    if (v.id === 'oppslutning') kand.push({ s: Math.abs(d) / v.terskel, t: `Måling: regjeringen ${d > 0 ? 'stiger' : 'faller'} til ${formater(til[v.id], v)}` });
    else kand.push({ s: Math.abs(d) / v.terskel, t: (d > 0 ? v.opp : v.ned).replace('{v}', formater(til[v.id], v)) });
  }
  return kand.sort((a, b) => b.s - a.s).slice(0, 4).map((k) => k.t);
}

function rådgiverNotat(M, S, r, fra, til) {
  const brenner = S.aktive.filter((a) => a.heat >= 3 && a.parkertTil === undefined).length;
  const dOpp = til.oppslutning - fra.oppslutning;
  const dVel = velferd(M, S) - (S._forrigeVelferd ?? velferd(M, S));
  S._forrigeVelferd = velferd(M, S);
  if (r.balanse < -15) return `Statsminister, kvartalet gikk ${Math.round(-r.balanse)} milliarder i minus. Finansdepartementet har begynt å sende e-poster med røde bokstaver.`;
  if (S.kapital <= 2) return 'Du har nesten ingen politisk kapital igjen. Neste gang du trenger Stortinget, står du med lua i hånda.';
  if (brenner >= 4) return `${brenner} saker brenner i innboksen. Pressen har begynt å spørre om statsministeren har ferie.`;
  if (dOpp > 1 && dVel < -0.05) return 'Målingene stiger, men landet har det ikke bedre. Populært og godt er ikke det samme.';
  if (dOpp < -1 && dVel > 0.05) return 'Landet går i riktig retning, men velgerne merker det ikke ennå. Holder du ut til de gjør det?';
  if (r.kraft > 15) return `Strømkrisen ga staten ${Math.round(r.kraft)} milliarder i ekstra kraftinntekter dette kvartalet. Det vet ikke velgerne.`;
  return 'Et kvartal uten store katastrofer. Det er sjelden. Nyt det.';
}

// ---------- Kommunene ----------
// Hver kommune følger den nasjonale kommuneøkonomien, pluss det som er særegent for den: skattegrunnlag,
// eldrebølge, sentralisering, næringen den lever av, egen eiendomsskatt og ekstra penger fra staten.
// Ordføreren styres av datamaskinen, eller av en spiller i multiplayer (S.mennesker.kommuner).

export function kommuneVekt(k) { return Math.sqrt(k.innbyggere); }
export const aaret = (S) => Math.floor(S.kvartal / 4);
export function erKsKvartal(M, S) { return M.kommuner.length > 0 && S.kvartal % 4 === (M.kdata.ksKvartal ?? 1); }

function nyeKommuner(M) {
  return Object.fromEntries(M.kommuner.map((k) => [k.id, {
    okonomi: k.basis || 0, tjenester: 0.5 * (k.basis || 0), misnoye: 0, eiendomsskatt: k.eiendomsskatt, tilskudd: 0, robek: false, endret: -9,
    ordforer: k.ordforer.navn, parti: k.ordforer.parti, aarStart: 1.5 * (k.basis || 0),
  }]));
}

const KOMMUNEFELT = { okonomi: [-3, 3], tjenester: [-3, 3], misnoye: [-2, 3], eiendomsskatt: [0, 7], tilskudd: [-3, 3] };
function kommuneEffekt(M, S, id, o, faktor) {
  const endre = (st, e) => { for (const [f, v] of Object.entries(e || {})) if (KOMMUNEFELT[f]) st[f] = klem(st[f] + v * faktor, ...KOMMUNEFELT[f]); };
  // Ekstra penger til kommunen virker gjennom «tilskudd», som ebber ut over noen kvartaler.
  const egen = { ...o.kommune };
  if (egen.okonomi) { egen.tilskudd = (egen.tilskudd || 0) + egen.okonomi; }
  endre(S.kommuner[id], egen);
  for (const [kid, st] of Object.entries(S.kommuner)) if (kid !== id) endre(st, o.andre);
}

export function regjeringsParti(M, S) {
  return partier(M, S).find((p) => p.regjering);
}

function kommuneSteg(M, S, overskrifter, hendelser) {
  const x = (id) => S.x[M.idx[id]];
  const nasj = x('kommuneokonomi');
  const reform = S.spaker.spak_kommunereform - M.spakMap.spak_kommunereform.standard;
  const landbruk = S.spaker.spak_landbruk - M.spakMap.spak_landbruk.standard;
  let mis = 0, nyeRobek = 0;
  // Bare profilkommunene og kommuner med spiller får egne overskrifter. Resten telles.
  const synlig = (k) => k.profil || S.mennesker?.kommuner?.[k.id];
  for (const k of M.kommuner) {
    const st = S.kommuner[k.id];
    const sjokk = { olje: 0.3 * x('oljepris'), industri: 0.3 * x('konjunktur'), turisme: 0.2 * x('konjunktur'), kunnskap: 0.1 * x('konjunktur'), landbruk: 0.15 * landbruk }[k.naering] || 0;
    const lokal = 0.4 * (k.skatt - 1) * x('konjunktur') - 0.6 * (k.eldre - 1) * x('aldring') - 0.4 * k.distrikt * x('sentralisering')
      + sjokk + 0.12 * (st.eiendomsskatt - k.eiendomsskatt) + st.tilskudd + 0.6 * (k.basis || 0);
    st.tilskudd *= 0.7;
    st.okonomi = klem(st.okonomi + 0.35 * (nasj + lokal - st.okonomi), -3, 3);
    st.tjenester = klem(st.tjenester + 0.25 * (st.okonomi - st.tjenester), -3, 3);
    // Tvangssammenslåing gjør distriktene sinte. Misnøyen ebber ut, men ikke fort.
    const sinne = reform > 0 ? 0.8 * reform * k.distrikt : 0;
    st.misnoye = klem(st.misnoye + 0.25 * (-0.5 * st.okonomi - 0.4 * st.tjenester + sinne - st.misnoye), -2, 3);
    if (!S.mennesker?.kommuner?.[k.id]) for (const tr of ordforerValg(M, S, k)) utforTrekk(M, S, tr, hendelser);
    if (!st.robek && st.okonomi < -1.2) {
      st.robek = true;
      if (synlig(k)) {
        overskrifter.push(`${k.navn} havner på ROBEK-lista`);
        puls(M, S, 'mediestorm', 0.1, 1, 0, `${k.navn} på ROBEK-lista`);
      } else nyeRobek++;
    } else if (st.robek && st.okonomi > -0.6) {
      st.robek = false;
      if (synlig(k)) hendelser.push(`${k.navn} er ute av ROBEK-lista.`);
    }
    mis += st.misnoye * kommuneVekt(k) / M.sumVekt;
  }
  if (nyeRobek) {
    hendelser.push(`${nyeRobek} kommune${nyeRobek > 1 ? 'r' : ''} til havnet på ROBEK-lista.`);
    puls(M, S, 'mediestorm', Math.min(0.3, 0.02 * nyeRobek), 1, 0, 'Flere kommuner på ROBEK-lista');
  }
  if (Math.abs(mis) > 0.05) puls(M, S, 'protestparti', 0.08 * mis, 1, 0, 'Misnøye i kommunene');
  if (S.kvartal === M.kdata.kommunevalgKvartal) kommunevalg(M, S, overskrifter, hendelser);
  if (S.kvartal % 4 === 3) aaretsKommune(M, S, overskrifter);
}

// Årets kommune: den som har kommet seg mest i løpet av året (økonomi og tjenester opp, misnøye ned).
function aaretsKommune(M, S, overskrifter) {
  const poeng = (st) => st.okonomi + st.tjenester - st.misnoye;
  let best = null, bestD = -Infinity;
  for (const k of M.kommuner) {
    const st = S.kommuner[k.id];
    const d = poeng(st) - (st.aarStart ?? poeng(st));
    if (d > bestD + 1e-9) { best = k; bestD = d; }
    st.aarStart = poeng(st);
  }
  if (!best || bestD <= 0) return;
  S.aaretsKommune ||= [];
  S.aaretsKommune.push({ aar: aaret(S), id: best.id });
  if (S.mennesker?.kommuner?.[best.id]) S.kommuner[best.id].misnoye = klem(S.kommuner[best.id].misnoye - 0.3, -2, 3);
  overskrifter.splice(Math.min(2, overskrifter.length), 0, `Årets kommune: ${best.navn}`);
}

// Hva en ordfører uten spiller gjør. Brukes også som autopilot for ordfører-spillere som ikke rekker fristen.
function ordforerValg(M, S, k) {
  const st = S.kommuner[k.id];
  if (S.kvartal - st.endret < 4) return [];
  const av = { rolle: 'ordforer', kommune: k.id };
  if (st.okonomi < -0.5 && st.eiendomsskatt < 7) return [{ t: 'eiendomsskatt', kommune: k.id, promille: st.eiendomsskatt + 1, av }];
  if (st.okonomi > 0.5 && st.eiendomsskatt > 0) return [{ t: 'eiendomsskatt', kommune: k.id, promille: st.eiendomsskatt - 1, av }];
  return [];
}

function kommunevalg(M, S, overskrifter, hendelser) {
  const regj = regjeringsParti(M, S);
  const stemning = (vis(M, S, 'oppslutning') - 27) / 8;
  const liste = maling(M, S).filter((p) => !p.regjering);
  const NB = M.kdata.navnebank;
  let tapt = 0, vunnet = 0;
  for (const k of M.kommuner) {
    const st = S.kommuner[k.id];
    const mot = st.misnoye - stemning; // over 0: velgerne vil ha skifte
    let nytt = null;
    if (st.parti === regj.id) {
      if (neste(S) < 1 / (1 + Math.exp(-(2 * mot - 1)))) {
        // Det opposisjonspartiet som passer kommunen best: store partier, og distriktspartier i distriktene.
        nytt = liste.reduce((a, p) => {
          const poeng = (q) => q.andel * Math.exp(1.5 * (q.akser.distrikt || 0) * (k.distrikt - 0.4));
          return !a || poeng(p) > poeng(a) ? p : a;
        }, null);
        tapt++;
      }
    } else if (neste(S) < 1 / (1 + Math.exp(-(-2 * mot - 2)))) {
      nytt = regj;
      vunnet++;
    }
    if (nytt && S.mennesker?.kommuner?.[k.id]) {
      // En ordfører med spiller kastes ikke ut av spillet, men taper æren. Ingen andre ville ha jobben.
      st.tapteValg = S.kvartal;
      st.misnoye *= 0.5;
      hendelser.push(`Ordføreren i ${k.navn} tapte kommunevalget, men ingen andre ville ha jobben. Ordføreren fortsetter som fungerende.`);
      continue;
    }
    if (nytt) {
      const h = [...k.id].reduce((s, c) => s + c.charCodeAt(0), S.kvartal);
      st.parti = nytt.id;
      st.ordforer = `${NB.fornavn[h % NB.fornavn.length]} ${NB.etternavn[(h * 7) % NB.etternavn.length]}`;
      st.misnoye *= 0.3;
      if (k.profil || S.mennesker?.kommuner?.[k.id]) hendelser.push(`Kommunevalget i ${k.navn}: ${st.ordforer} (${nytt.kort}) er ny ordfører.`);
    }
  }
  overskrifter.unshift(tapt > vunnet ? `Kommunevalget: ${regj.kort} mistet ${tapt} ordfører${tapt > 1 ? 'e' : ''}` :
    vunnet > tapt ? `Kommunevalget: ${regj.kort} vant ${vunnet} ordfører${vunnet > 1 ? 'e' : ''}` : 'Kommunevalget: rolig valgnatt i kommunene');
  S.kommunevalg = { kvartal: S.kvartal, tapt, vunnet };
}

// ---------- KS-forhandlingene ----------
// Hver vår forhandler staten med kommunene om neste års rammer. Hver kommune har et krav. Tilbudet
// godtas hvis kommunene som står bak mer enn halvparten av vekten (kvadratroten av folketallet), sier ja.
// Øremerking liker bare de kommunene som trenger akkurat det.

export function ksKrav(M, S) {
  const regj = regjeringsParti(M, S).id;
  return M.kommuner.map((k) => {
    const st = S.kommuner[k.id];
    const politikk = st.parti === regj ? -1 : 1; // egne ordførere er snillere
    // Behovet: eldrebølge og distrikt trekker opp, eget skattegrunnlag trekker ned.
    const behov = 2 * (k.eldre - 1) + k.distrikt - 1.5 * (k.skatt - 1);
    const krav = st.krav ?? klem(Math.round(3 - 2 * st.okonomi - st.tjenester + politikk + behov), 1, 12);
    return { id: k.id, navn: k.navn, parti: st.parti, ordforer: st.ordforer, krav, vekt: kommuneVekt(k) };
  });
}

export function ksVurder(M, S, mrd, oremerket = null) {
  const liste = ksKrav(M, S).map((r) => {
    const k = M.kommuneMap[r.id];
    const passer = oremerket === 'eldre' ? k.eldre >= 1.1 : oremerket === 'skole' ? k.eldre <= 0.9 : true;
    const effektiv = mrd + (oremerket ? (passer ? 0.5 : -1) : 0);
    return { ...r, ja: effektiv >= r.krav - 0.5 };
  });
  // Allianser stemmer samlet: flertallet (etter vekt) bestemmer for alle medlemmene.
  const allianser = [];
  for (const [id, medlemmer] of Object.entries(alliansMedlemmer(M, S))) {
    const rader = liste.filter((r) => medlemmer.includes(r.id));
    const v = rader.reduce((s, r) => s + r.vekt, 0);
    const ja = rader.filter((r) => r.ja).reduce((s, r) => s + r.vekt, 0) >= v / 2;
    for (const r of rader) { r.ja = ja; r.allianse = id; }
    allianser.push({ id, navn: ALLIANSER[id].navn, antall: rader.length, ja });
  }
  const tot = liste.reduce((s, r) => s + r.vekt, 0);
  const andelJa = liste.filter((r) => r.ja).reduce((s, r) => s + r.vekt, 0) / tot;
  return { kommuner: liste, andelJa, enighet: andelJa > 0.5, mrd, oremerket, allianser };
}

// Alliansene: ordførere med spiller kan starte eller bli med. Kommuner uten spiller av samme slag
// slutter seg til når de er misfornøyde med staten. Uten spillere finnes ingen allianser.
export const ALLIANSER = {
  distrikt: { navn: 'Distriktsopprøret', kan: (k) => k.distrikt >= 0.6, tekst: 'Utkantkommunene står sammen i KS-forhandlingene.' },
  storby: { navn: 'Storbyalliansen', kan: (k) => k.distrikt <= 0.2, tekst: 'De store byene står sammen i KS-forhandlingene.' },
};
export function alliansMedlemmer(M, S) {
  const ut = {};
  for (const [id, mennesker] of Object.entries(S.allianser || {})) {
    if (!mennesker.length) continue;
    ut[id] = M.kommuner.filter((k) => mennesker.includes(k.id)
      || (!S.mennesker?.kommuner?.[k.id] && ALLIANSER[id].kan(k) && S.kommuner[k.id].misnoye > 0.3)).map((k) => k.id);
  }
  return ut;
}

function ksAvtale(M, S, mrd, oremerket, nyheter) {
  const r = ksVurder(M, S, mrd, oremerket);
  const s = M.spakMap.spak_rammetilskudd;
  S.spaker[s.id] = klem(S.spaker[s.id] + mrd, s.min, s.max);
  S.spakerVedtatt[s.id] = klem(S.spakerVedtatt[s.id] + mrd, s.min, s.max);
  for (const x of r.kommuner) {
    const st = S.kommuner[x.id];
    st.misnoye = klem(st.misnoye + (x.ja ? -0.3 : 0.3) + (r.enighet ? 0 : 0.15), -2, 3);
    delete st.krav;
  }
  const kilde = 'KS-forhandlingene';
  if (oremerket === 'eldre') puls(M, S, 'eldreomsorg', 0.04 * mrd, 4, 1, kilde);
  if (oremerket === 'skole') puls(M, S, 'skoleresultater', 0.03 * mrd, 4, 2, kilde);
  const merke = oremerket ? `, øremerket ${oremerket === 'eldre' ? 'eldreomsorg' : 'skole'}` : '';
  if (r.enighet) {
    nyheter.push(`Enighet med KS: ${nbTall(mrd)} mrd. mer til kommunene${merke}`);
    puls(M, S, 'tillit', 0.05, 2, 0, kilde);
  } else {
    nyheter.push(mrd === 0 ? 'Regjeringen ga kommunene null. Ordførerne raser' : `Brudd med KS: ${nbTall(mrd)} mrd. er «en hån», sier ordførerne`);
    puls(M, S, 'mediestorm', 0.3, 1, 0, kilde);
    puls(M, S, 'protestparti', 0.08, 2, 0, kilde);
  }
  S.ks = { aar: aaret(S), mrd, oremerket, enighet: r.enighet, andelJa: r.andelJa };
  return r;
}
const nbTall = (v) => v.toLocaleString('nb-NO', { maximumFractionDigits: 1 });

// ---------- Velgerne: oppslutning per parti ----------
// Regjeringens oppslutning kommer fra årsakskartet. Resten fordeles på opposisjonspartiene etter
// hvor godt de treffer det som har skjedd (aksene deres), protestvelgerne, ordførerne og utspillene.

export function maling(M, S, ekstra = 0) {
  const opp = Math.max(1, vis(M, S, 'oppslutning') + ekstra);
  const liste = partier(M, S);
  const vekt = Object.fromEntries(liste.filter((p) => !p.regjering).map((p) => [p.id, p.seter * Math.exp(S.velgere?.[p.id] || 0)]));
  const sum = Object.values(vekt).reduce((a, b) => a + b, 0);
  return liste.map((p) => ({ ...p, andel: p.regjering ? opp : (100 - opp) * vekt[p.id] / sum })).sort((a, b) => b.andel - a.andel);
}

function ordforerAndel(M, kommuner) {
  const ut = {};
  for (const k of M.kommuner) ut[kommuner[k.id].parti] = (ut[kommuner[k.id].parti] || 0) + kommuneVekt(k) / M.sumVekt;
  return ut;
}

function velgerSteg(M, S) {
  const fra = S.logg[0].vis, na = S.sisteVis;
  const d = (id) => (na[id] - fra[id]) / M.visningMap[id].skala;
  const x = (id) => S.x[M.idx[id]];
  const sig = {
    marked: 0.5 * d('inflasjon') + 0.25 * (S.spaker.spak_inntektsskatt - M.spakMap.spak_inntektsskatt.standard) + 0.3 * d('byrakrati'),
    klima: 0.6 * d('utslipp'),
    distrikt: 0.5 * x('sentralisering') + 0.6 * (S.spaker.spak_kommunereform - M.spakMap.spak_kommunereform.standard),
    orden: 0.5 * d('kriminalitet') - 0.5 * d('trygghet'),
  };
  const ordf = M.kommuner.length ? ordforerAndel(M, S.kommuner) : {};
  const ordf0 = M.kommuner.length ? ordforerAndel(M, nyeKommuner(M)) : {};
  for (const p of partier(M, S)) {
    if (p.regjering) continue;
    let mal = 0;
    for (const [a, v] of Object.entries(sig)) mal += 0.15 * (p.akser[a] || 0) * v;
    mal += 0.15 * (p.protest || 0) * x('protestparti');
    mal += 0.8 * ((ordf[p.id] || 0) - (ordf0[p.id] || 0));
    mal = klem(mal, -0.6, 0.6); // ingen bølge varer evig
    S.velgere[p.id] = 0.7 * (S.velgere[p.id] || 0) + 0.3 * mal + (S.utspill?.[p.id]?.bonus || 0);
    if (S.utspill?.[p.id]) S.utspill[p.id].bonus = 0;
  }
}

// Mandater med modifisert Sainte-Laguë (første deler 1,4), som ved stortingsvalg. Ett landsdekkende distrikt.
export function mandater(M, liste) {
  const seter = Object.fromEntries(liste.map((p) => [p.id, 0]));
  for (let i = 0; i < M.ting.seter; i++) {
    let best = null, bestK = -1;
    for (const p of liste) {
      const k = p.andel / (seter[p.id] === 0 ? 1.4 : 2 * seter[p.id] + 1);
      if (k > bestK) { bestK = k; best = p.id; }
    }
    seter[best]++;
  }
  return seter;
}

// ---------- Roller og autopilot (multiplayer) ----------
// Når fristen går ut, gjør autopiloten trygge, kjedelige valg for den som ikke rakk det:
// statssekretæren for statsministeren, kommunedirektøren for ordføreren og partisekretæren for opposisjonen.
// Trekkene er rene data og avhenger bare av tilstanden, så avspilling gir samme resultat.

export function autoTrekk(M, S, av = { rolle: 'statsminister' }) {
  if (S.ferdig) return [];
  if (av.rolle === 'ordforer') return ordforerValg(M, S, M.kommuneMap[av.kommune]);
  if (av.rolle === 'opposisjon') {
    if (S.utspill?.[av.parti]?.kvartal === S.kvartal) return [];
    const p = M.ting.partier.find((q) => q.id === av.parti);
    const tema = Object.entries(p.akser).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0][0];
    return [{ t: 'utspill', parti: av.parti, tema, av }];
  }
  // Autopiloten tar de brennende sakene på kontoret, men aldri så mange at den må jobbe i helgen.
  // Den går i spørretimen når neste sak ville gjort at den kom for sent.
  const ut = [], U = M.kal.uke;
  let klokka = tidBrukt(M, S);
  let sporretime = !!S.uke.gjort.sporretime;
  const tilSporretime = () => {
    if (sporretime || klokka + reisetid(M, S.uke.sted, 'stortinget') > U.sporretimeStart) return;
    ut.push({ t: 'sporretime' });
    klokka = U.sporretimeStart + U.tid.sporretime + reisetid(M, 'stortinget', 'kontoret');
    sporretime = true;
  };
  const brenner = S.aktive.filter((a) => a.parkertTil === undefined && a.heat >= 2 && !S.ko.some((h) => h.sak === a.id)).sort((p, q) => q.heat - p.heat);
  for (const a of brenner) {
    const sak = M.saker[a.id];
    const std = sak.valg.find((v) => v.standard) || sak.valg[0];
    const tid = sakTid(M, S, { sak: a.id, valg: std.id });
    if (klokka + tid > U.sporretimeStart) tilSporretime();
    if (klokka + tid <= U.normal && !std.kapital) { ut.push({ t: 'velg', sak: a.id, valg: std.id }); klokka += tid; }
    else { ut.push({ t: 'velg', sak: a.id, valg: 'del:ekspertgruppe' }); klokka += U.tid.deleger; }
  }
  tilSporretime();
  if (erKsKvartal(M, S) && S.ks.aar !== aaret(S)) {
    const krav = ksKrav(M, S).map((r) => r.krav).sort((a, b) => a - b);
    ut.push({ t: 'ksTilbud', mrd: krav[Math.floor(krav.length / 2)], oremerket: null });
  }
  return ut;
}

// Kjør autopiloten for en rolle. Trekk som ikke går (for eksempel for lite kapital), hoppes over.
export function autopilot(M, S, av) {
  return autoTrekk(M, S, av).filter((tr) => !utfor(M, S, tr)?.feil);
}

// ---------- Måling av suksess ----------

export function velferd(M, S) {
  let sum = 0;
  for (const id of M.kal.velferd) sum += M.visningMap[id].god * S.x[M.idx[id]];
  return sum / M.kal.velferd.length;
}

function kopi(S) { return JSON.parse(JSON.stringify(S)); }

function fremskriv(M, S, kvartaler) {
  const T = kopi(S);
  T.utenSaker = true; T.ferdig = false; T.ko = [];
  // Samme markedsflaks for deg og den passive statsministeren, så bare politikken skiller.
  T.rng = (S.seed ^ 0x5eed) >>> 0;
  T.vrng = (S.seed ^ 0x5eed5eed) >>> 0;
  let sum = 0;
  for (let i = 0; i < kvartaler; i++) {
    T.kvartal++;
    const P = pulsVektor(M, T);
    pengerTilGraf(M, T);
    grafSteg(M, T, P);
    pengeSteg(M, T);
    sum += velferd(M, T);
  }
  return { snitt: sum / kvartaler, fond: T.penger.fond, gjeld: T.penger.gjeld };
}

// Kjør hele perioden uten å gjøre noe som helst, med samme frø: kontrafaktisk sammenligning.
export function passivStatsminister(M, seed, scenario = null, dagens = null) {
  const S = nyttSpill(M, { seed, parti: 'Ingen', scenario, dagens });
  while (!S.ferdig) simuler(M, S);
  return S;
}

// Stortingsvalget: andeler, mandater og hvem som danner regjering. Gjenvalg avgjøres av terskelen
// for regjeringspartiet (valgTerskel). Taper du, danner det største opposisjonspartiet regjering.
// ---------- Valgløfter ----------
// Regjeringspartiet gikk til valg på noen løfter. Holdte løfter gir velgere på valgdagen, brutte løfter koster.
// Et løfte er enten et tall som skal bli bedre (vis) eller en budsjettpost som skal flyttes (spak).
export function lofter(M, S) {
  const p = M.ting.partier.find((q) => q.id === regjeringsParti(M, S).id);
  const fra = S.logg[0].vis;
  return (p.lofter || []).map((l) => {
    if (l.vis) {
      const v = M.visningMap[l.vis];
      const d = (S.sisteVis[l.vis] - fra[l.vis]) * l.retning;
      return { ...l, holdt: d >= v.terskel, fremgang: d / v.terskel, fra: formater(fra[l.vis], v), na: formater(S.sisteVis[l.vis], v) };
    }
    const sp = M.spakMap[l.spak];
    const d = (S.spakerVedtatt[l.spak] - sp.standard) * l.retning;
    return { ...l, holdt: d >= sp.steg - 1e-9, fremgang: d / sp.steg, fra: String(sp.standard), na: String(S.spakerVedtatt[l.spak]) };
  });
}
export function loftebonus(M, S) {
  const liste = lofter(M, S);
  return M.kal.loftePoeng * (liste.filter((l) => l.holdt).length - liste.filter((l) => !l.holdt).length);
}

export function stortingsvalg(M, S, gjenvalgt, ekstra = 0) {
  const liste = maling(M, S, ekstra);
  const seter = mandater(M, liste);
  const partier = liste.map((p) => ({ id: p.id, navn: p.navn, kort: p.kort, farge: p.farge, andel: p.andel, mandater: seter[p.id], regjering: !!p.regjering }));
  const ny = gjenvalgt ? partier.find((p) => p.regjering) : partier.filter((p) => !p.regjering)[0];
  return { partier, nyRegjering: ny.id };
}

export function valgresultat(M, S) {
  const maalt = vis(M, S, 'oppslutning');
  const bonus = M.kal.loftePoeng ? loftebonus(M, S) : 0;
  const opp = maalt + bonus;
  const passiv = passivStatsminister(M, S.seed, S.scenario, S.dagens);
  const deg = fremskriv(M, S, 80);
  const ingen = fremskriv(M, passiv, 80);
  // Historiebøkene ser både på folket og på statskassen du etterlot: fond minus gjeld om 20 år.
  const velferdDel = Math.round((deg.snitt - ingen.snitt) * 100);
  const formue = (r) => r.fond - r.gjeld;
  const robusthetDel = Math.round((formue(deg) - formue(ingen)) / ingen.fond * 100 * M.kal.ettermale.robusthetPerProsent);
  return {
    oppslutning: opp,
    maaling: maalt,
    lofter: lofter(M, S),
    loftebonus: bonus,
    gjenvalgt: opp >= M.kal.valgTerskel,
    ettermale: velferdDel + robusthetDel,
    velferdDel,
    robusthetDel,
    velferdNa: velferd(M, S),
    fond: { deg: deg.fond, ingen: ingen.fond, na: S.penger.fond },
    gjeld: { deg: deg.gjeld, ingen: ingen.gjeld },
    passivOppslutning: vis(M, passiv, 'oppslutning'),
    ...stortingsvalg(M, S, opp >= M.kal.valgTerskel, bonus),
  };
}

// ---------- Dagens utfordring ----------
// Samme spill for alle samme dag: frø, parti og scenario følger datoen. Ett år (fire kvartaler, to budsjetter og KS),
// med de nyeste aktuelle sakene (innhold/aktuelt.json) i innboksen. En sak er med fra dagen etter datoen sin og i tre uker,
// så en ny sak ikke endrer utfordringen mens folk spiller den.
export const DAGENS_KVARTALER = 4;
const DAG_MS = 864e5;

// Datoen i Norge, «2026-12-10». Dagen skifter ved midnatt norsk tid, uansett hvor spilleren eller serveren er.
export function dagensDato(ms = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(ms);
}
const dagNr = (dato) => Math.round(Date.parse(dato + 'T12:00:00Z') / DAG_MS);

export function dagensOppsett(M, dato) {
  let h = 0x811c9dc5;
  for (const c of 'primi-dagens-' + dato) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  const dag = dagNr(dato);
  // Partiet og scenarioet går på rundgang, så to dager etter hverandre aldri er like.
  const parti = M.ting.partier[dag % M.ting.partier.length];
  const scenario = M.scenarier[dag % M.scenarier.length];
  const saker = M.aktuelle
    .filter((a) => dagNr(a.dato) < dag && dag - dagNr(a.dato) <= 21)
    .sort((a, b) => b.dato.localeCompare(a.dato))
    .slice(0, 2).map((a) => a.id);
  return { seed: h >>> 0, parti: parti.navn, scenario: scenario?.id ?? null, dagens: { dato, kvartaler: DAGENS_KVARTALER, saker } };
}

// Poengene: historiebøkenes dom (ettermælet) pluss velgerne (oppslutning mot en statsminister som ikke gjorde noe).
export function dagensResultat(M, S) {
  const v = valgresultat(M, S);
  const velgere = Math.round((v.oppslutning - v.passivOppslutning) * M.kal.dagens.poengPerProsent);
  return { poeng: v.ettermale + velgere, ettermale: v.ettermale, velgere, oppslutning: v.oppslutning, passivOppslutning: v.passivOppslutning, valg: v };
}

// Hva spilleren valgte i hver sak (første beslutning som ble gjennomført), lest fra trekkene.
// «ignorert» for startsaker som aldri ble tatt.
export function dagensValg(S) {
  const ko = {}, valgt = {};
  for (const tr of S.trekk || []) {
    if (tr.t === 'velg') ko[tr.sak] = tr.valg;
    else if (tr.t === 'angre') delete ko[tr.sak];
    else if (tr.t === 'simuler') {
      for (const [sak, v] of Object.entries(ko)) valgt[sak] ??= v.startsWith('del:') ? 'delegert' : v;
      for (const k of Object.keys(ko)) delete ko[k];
    }
  }
  for (const id of S.startSaker || []) valgt[id] ??= 'ignorert';
  return valgt;
}
