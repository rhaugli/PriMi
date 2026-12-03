// PriMi simuleringsmotor.
// Ren logikk uten DOM: kjører likt i nettleseren og i Node (for testing og roboter).
// Spilltilstanden er et vanlig JSON-objekt, så den kan lagres og lastes direkte.

export const VERSJON = 1;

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
  return { kart, kal, ids, idx, typ, alfa, inn, fast, spaker, spakMap, visning, visningMap, saker, ting: innhold.stortinget || null };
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

export function nyttSpill(M, { seed = Date.now() >>> 0, parti = 'Ditt parti', utenSaker = false } = {}) {
  const n = M.ids.length;
  const k = M.kal;
  const S = {
    versjon: VERSJON, seed, rng: seed >>> 0, parti, kvartal: 0,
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
  };
  for (const [id, e] of Object.entries(k.eksterne)) S.x[M.idx[id]] = e.start || 0;
  const pris0 = k.penger.kraft.startPris;
  S.penger.kraftKo = new Array(k.penger.kraft.etterslep).fill(k.penger.kraft.perKrone * (pris0 - k.penger.kraft.bunn));
  for (let i = 0; i < 8; i++) S.hist.push(S.x.slice());

  // Innsving: la sjokkene som finnes ved start (strømkrisen) slå gjennom før spilleren kommer inn.
  const P = new Float64Array(n);
  for (let i = 0; i < 3; i++) grafSteg(M, S, P);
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
  utvalg: { navn: 'Nedsett utvalg', kapital: 0, kalender: 0, kort: 'Parkeres i 1,5 år · 30 mill.' },
  ekspertgruppe: { navn: 'Ekspertgruppe', kapital: 0, kalender: 0, kort: 'Parkeres i et halvt år · 5 mill.' },
  statssekretaer: { navn: 'Gi til statssekretær', kapital: 2, kalender: 0, kort: 'Løses halvveis · risiko for skandale' },
  konsulenter: { navn: 'Leie inn konsulenter', kapital: 0, kalender: 0, kort: 'Løses for 60 mill. · dårlig presse' },
  kommunene: { navn: 'Overlat til kommunene', kapital: 0, kalender: 0, kort: 'Kommuneøkonomien tar regningen', krever: 'kommune' },
  horing: { navn: 'Send på høring', kapital: 0, kalender: 0, kort: 'Utsettes ett kvartal' },
};

export function finnValg(M, sakId, valgId) {
  return M.saker[sakId]?.valg.find((v) => v.id === valgId);
}

export function handlingKost(M, h) {
  if (h.valg.startsWith('del:')) {
    const d = DELEGERING[h.valg.slice(4)];
    return { kapital: d.kapital, kalender: d.kalender };
  }
  const o = finnValg(M, h.sak, h.valg);
  return { kapital: o.kapital || 0, kalender: 1 };
}

export function koSummer(M, S) {
  let kapital = 0, kalender = 0;
  for (const h of S.ko) { const k = handlingKost(M, h); kapital += k.kapital; kalender += k.kalender; }
  // Reformer lagt frem dette kvartalet tar kalenderplass; budsjettavtaler binder kapital.
  kalender += S.reformer || 0;
  kapital += S.budsjettAvtaler?.length || 0;
  return { kapital, kalender };
}

// Legg en handling i køen. Returnerer en feilmelding, eller null hvis det gikk.
export function velg(M, S, sakId, valgId) {
  const uten = S.ko.filter((h) => h.sak !== sakId);
  const ny = { sak: sakId, valg: valgId };
  const sum = koSummer(M, { ...S, ko: uten });
  const k = handlingKost(M, ny);
  if (sum.kapital + k.kapital > S.kapital) return 'Ikke nok politisk kapital.';
  if (sum.kalender + k.kalender > M.kal.kalender.plasser + M.kal.kalender.maksOverbooking) return 'Kalenderen er sprengt.';
  if (valgId === 'del:kommunene' && !M.saker[sakId].kommune) return 'Denne saken kan ikke overlates til kommunene.';
  S.ko = uten.concat(ny);
  return null;
}

export function angre(S, sakId) {
  S.ko = S.ko.filter((h) => h.sak !== sakId);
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

function utforTrekk(M, S, tr) {
  if (S.ferdig) return { feil: 'Perioden er over.' };
  const parti = (id) => M.ting.partier.some((p) => p.id === id);
  switch (tr?.t) {
    case 'velg': {
      const a = S.aktive.find((x) => x.id === tr.sak);
      if (!a || a.parkertTil !== undefined) return { feil: 'Saken ligger ikke i innboksen.' };
      const finnes = typeof tr.valg === 'string' && (tr.valg.startsWith('del:') ? DELEGERING[tr.valg.slice(4)] : finnValg(M, tr.sak, tr.valg));
      if (!finnes) return { feil: 'Ukjent valg.' };
      const feil = velg(M, S, tr.sak, tr.valg);
      return feil ? { feil } : null;
    }
    case 'angre': angre(S, tr.sak); return null;
    case 'spak': {
      const s = M.spakMap[tr.id];
      if (!s || s.gruppe === 'Reform' || !Number.isFinite(+tr.verdi)) return { feil: 'Ukjent budsjettpost.' };
      if (!erBudsjettKvartal(M, S)) return { feil: 'Budsjettet er låst.' };
      S.spaker[tr.id] = klem(+tr.verdi, s.min, s.max);
      return null;
    }
    case 'nullstill': S.spaker = { ...S.spakerVedtatt }; S.budsjettAvtaler = []; return null;
    case 'budsjettAvtale': {
      if (!parti(tr.parti)) return { feil: 'Ukjent parti.' };
      const feil = budsjettAvtale(M, S, tr.parti);
      return feil ? { feil } : null;
    }
    case 'reformTrinn': {
      const s = M.spakMap[tr.id];
      if (!s || s.gruppe !== 'Reform') return { feil: 'Ukjent reform.' };
      const mal = klem((S.reformForslag[s.id] ?? S.spaker[s.id]) + Math.sign(tr.d), s.min, s.max);
      if (mal === S.spaker[s.id]) delete S.reformForslag[s.id]; else S.reformForslag[s.id] = mal;
      return null;
    }
    case 'reformAvtale': {
      if (!parti(tr.parti)) return { feil: 'Ukjent parti.' };
      const i = S.reformAvtaler.indexOf(tr.parti);
      if (i < 0) S.reformAvtaler.push(tr.parti); else S.reformAvtaler.splice(i, 1);
      return null;
    }
    case 'forkast': S.reformForslag = {}; S.reformAvtaler = []; return null;
    case 'leggFrem': return leggFrem(M, S);
    case 'simuler': return simuler(M, S);
    default: return { feil: 'Ukjent trekk.' };
  }
}

// Spill av et helt spill fra frø, parti og trekk. Gir samme tilstand som originalen.
export function spillAv(M, { seed, parti }, trekk) {
  const S = nyttSpill(M, { seed, parti });
  trekk.forEach((tr, i) => {
    const r = utfor(M, S, tr);
    if (r?.feil) throw new Error(`Trekk ${i} (${tr.t}) ble avvist: ${r.feil}`);
  });
  return S;
}

// ---------- Kvartalet simuleres ----------

export function simuler(M, S) {
  if (S.ferdig) return null;
  const n = M.ids.length;
  const overskrifter = [];
  const hendelser = [];
  const fraVis = S.sisteVis;

  // 1. Utfør spillerens handlinger.
  const { kalender } = koSummer(M, S);
  const over = Math.max(0, kalender - M.kal.kalender.plasser);
  for (const h of S.ko) utforHandling(M, S, h, overskrifter, hendelser);
  S.ko = [];
  S.reformer = 0;
  overskrifter.push(...(S.nyheter || []));
  S.nyheter = [];
  if (over > 0) {
    puls(M, S, 'slitasje', 0.3 * over, 4, 0, 'Overbooket kalender');
    puls(M, S, 'koalisjon', -0.4 * over, 2, 0, 'Overbooket kalender');
    hendelser.push(`Du tok ${over} sak${over > 1 ? 'er' : ''} for mye. Netter på kontoret, og partnerne fikk høre om vedtakene i nyhetene.`);
  }

  // 2. Budsjettvedtak i Stortinget.
  const budsjett = erBudsjettKvartal(M, S) ? budsjettVedtak(M, S, overskrifter, hendelser) : null;

  // 3. Samfunnet reagerer.
  const P = pulsVektor(M, S);
  pengerTilGraf(M, S);
  grafSteg(M, S, P);

  // 4. Pengene.
  const regnskap = pengeSteg(M, S);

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
  };
  S.logg.push(rapport);
  S.sisteVis = tilVis;
  S.kvartal++;

  if (S.kvartal >= M.kal.kvartalerPerPeriode) {
    S.ferdig = true;
  } else if (!S.utenSaker) {
    nyeSaker(M, S);
  }
  return rapport;
}

function utforHandling(M, S, h, overskrifter, hendelser) {
  const sak = M.saker[h.sak];
  const a = S.aktive.find((x) => x.id === h.sak);
  if (!sak || !a) return;
  const anbefalt = sak.valg.find((v) => v.standard) || sak.valg[0];

  if (!h.valg.startsWith('del:')) {
    bruk(M, S, finnValg(M, h.sak, h.valg), 1, overskrifter, true, `«${sak.tittel}», valg ${h.valg.toUpperCase()}`);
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
    bruk(M, S, anbefalt, 0.6, null, false, kilde);
    lukk(S, a);
  } else if (type === 'konsulenter') {
    S.penger.engangs += 0.06;
    puls(M, S, 'mediestorm', 0.2, 1, 0, kilde);
    puls(M, S, 'konsulenter', 0.3, 2, 0, kilde);
    bruk(M, S, anbefalt, 0.8, null, false, kilde);
    overskrifter.push(`Konsulentene fakturerte 60 millioner for «${sak.tittel.toLowerCase()}»`);
    lukk(S, a);
  } else if (type === 'kommunene') {
    puls(M, S, 'kommuneokonomi', -0.4, 6, 0, kilde);
    hendelser.push(`Kommunene har fått ansvaret for «${sak.tittel.toLowerCase()}». Pengene kommer i neste budsjett. Kanskje.`);
    lukk(S, a);
  }
}

function bruk(M, S, o, faktor, overskrifter, betal = false, kilde) {
  if (!o) return;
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
    ny[i] = e.rho * x[i] + e.sigma * normal(S) + P[i];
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
  const avkastning = k.fondAvkastning.snitt + k.fondAvkastning.sigma * normal(S);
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
  const r = stemmer(M, S, e, avt, false);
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
export function partier(M, S) {
  const liste = M.ting.partier.map((p) => ({ ...p }));
  const meg = liste.find((p) => p.navn === S.parti) || liste[0];
  const storst = liste.reduce((a, b) => (b.seter > a.seter ? b : a));
  [meg.seter, storst.seter] = [storst.seter, meg.seter];
  meg.regjering = true;
  return liste.sort((a, b) => b.seter - a.seter);
}

// Hvordan stemmer partiene over et sett endringer? endringer = { spakId: endring }.
// medAvtaler: legg avtalepartienes krav inn i forslaget (reformer). For budsjettet ligger de allerede i spakene.
export function stemmer(M, S, endringer, avtaler = [], medAvtaler = true) {
  const T = M.ting;
  const alle = { ...endringer };
  if (medAvtaler) for (const id of avtaler) {
    for (const [s, d] of Object.entries(T.partier.find((p) => p.id === id).onske.spak)) alle[s] = (alle[s] || 0) + d;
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
  for (const [id, d] of Object.entries(M.ting.partier.find((p) => p.id === partiId).onske.spak)) {
    const s = M.spakMap[id];
    S.spaker[id] = klem(S.spaker[id] + f * d, s.min, s.max);
  }
  if (i < 0) S.budsjettAvtaler.push(partiId); else S.budsjettAvtaler.splice(i, 1);
  return null;
}

export function reformKost(S) { return 1 + (S.reformAvtaler?.length || 0); }

// Legg reformforslaget frem for Stortinget. Avstemningen skjer med en gang.
export function leggFrem(M, S) {
  const e = reformEndringer(M, S);
  if (!Object.keys(e).length) return { feil: 'Forslaget endrer ingenting ennå.' };
  const sum = koSummer(M, S);
  const kost = reformKost(S);
  if (S.kapital - sum.kapital < kost) return { feil: `Du trenger ${kost} politisk kapital.` };
  if (sum.kalender + 1 > M.kal.kalender.plasser + M.kal.kalender.maksOverbooking) return { feil: 'Kalenderen er sprengt.' };
  const r = stemmer(M, S, e, S.reformAvtaler);
  S.kapital -= kost;
  S.reformer = (S.reformer || 0) + 1;
  const tekst = Object.entries(e).map(([id, d]) => {
    const s = M.spakMap[id];
    return `${s.navn}: ${s.trinn[S.spaker[id] + d].toLowerCase()}`;
  }).join(', ');
  if (r.vedtas) {
    for (const [id, d] of Object.entries(r.endringer)) {
      const s = M.spakMap[id];
      S.spaker[id] = klem(S.spaker[id] + d, s.min, s.max);
      S.spakerVedtatt[id] = klem(S.spakerVedtatt[id] + d, s.min, s.max);
    }
    puls(M, S, 'tillit', 0.05, 2, 0, 'Reform vedtatt i Stortinget');
    S.nyheter.push(`Stortinget sa ja (${r.ja} mot ${r.nei}): ${tekst}`);
  } else {
    puls(M, S, 'mediestorm', 0.4, 1, 0, 'Nederlag i Stortinget');
    puls(M, S, 'tillit', -0.1, 2, 0, 'Nederlag i Stortinget');
    puls(M, S, 'partiro', 0.15, 2, 0, 'Nederlag i Stortinget');
    S.nyheter.push(`Nederlag i Stortinget (${r.ja} mot ${r.nei}): ${tekst} falt`);
  }
  r.tekst = tekst;
  S.reformForslag = {};
  S.reformAvtaler = [];
  return r;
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
      if (sak.utlop.valg) bruk(M, S, finnValg(M, sak.id, sak.utlop.valg), 1, overskrifter, false, `«${sak.tittel}», avgjort av andre`);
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

  for (const p of S.planlagt.filter((p) => p.kvartal <= k)) if (!aktiv.has(p.sak)) legg(M.saker[p.sak]);
  S.planlagt = S.planlagt.filter((p) => p.kvartal > k);

  // Faste startsaker og saker som utløses av tilstanden i landet.
  const pott = [];
  for (const sak of Object.values(M.saker)) {
    if (aktiv.has(sak.id)) continue;
    const sist = S.ferdige[sak.id];
    if (sist !== undefined && k - sist < (sak.gjentas ?? 8)) continue;
    if (sak.start !== undefined) { if (sak.start === k && sist === undefined) legg(sak); continue; }
    if (k < (sak.fra ?? 0)) continue;
    if (sak.sesong && !sak.sesong.includes(k % 4)) continue;
    if (sak.trigger) {
      const v = sak.trigger.spak ? S.spaker[sak.trigger.spak] : vis(M, S, sak.trigger.var);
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
export function passivStatsminister(M, seed) {
  const S = nyttSpill(M, { seed, parti: 'Ingen' });
  while (!S.ferdig) simuler(M, S);
  return S;
}

export function valgresultat(M, S) {
  const opp = vis(M, S, 'oppslutning');
  const passiv = passivStatsminister(M, S.seed);
  const deg = fremskriv(M, S, 80);
  const ingen = fremskriv(M, passiv, 80);
  // Historiebøkene ser både på folket og på statskassen du etterlot: fond minus gjeld om 20 år.
  const velferdDel = Math.round((deg.snitt - ingen.snitt) * 100);
  const formue = (r) => r.fond - r.gjeld;
  const robusthetDel = Math.round((formue(deg) - formue(ingen)) / ingen.fond * 100 * M.kal.ettermale.robusthetPerProsent);
  return {
    oppslutning: opp,
    gjenvalgt: opp >= M.kal.valgTerskel,
    ettermale: velferdDel + robusthetDel,
    velferdDel,
    robusthetDel,
    velferdNa: velferd(M, S),
    fond: { deg: deg.fond, ingen: ingen.fond, na: S.penger.fond },
    gjeld: { deg: deg.gjeld, ingen: ingen.gjeld },
    passivOppslutning: vis(M, passiv, 'oppslutning'),
  };
}
