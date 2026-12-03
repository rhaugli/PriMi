// PriMi – brukergrensesnitt. All spillogikk ligger i motor.js.
import * as motor from './motor.js';
import { regnHusholdning, sitat, stemmeTekst, ansiktFor } from './husholdninger.js';

const LAGRING = 'primi-lagring-v1';
const PARTIER = ['Arbeiderpartiet', 'Høyre', 'Fremskrittspartiet', 'Senterpartiet', 'SV', 'Rødt', 'Venstre', 'KrF', 'MDG'];
const HEAT = ['🕯️', '🕯️', '⚠️', '🔥'];

let M, S, R = { statsrader: [], avsendere: {} }, H = { husholdninger: [], sitater: {} };
let fane = 'innboks';
let visMer = false;
let spor = [];
let demo = false;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = (v, d = 0) => v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d });
const mrd = (v) => `${nb(v, Math.abs(v) < 10 ? 1 : 0)} mrd.`;
const navn = (id) => M.kart.variabler[M.idx[id]]?.navn ?? id;

// ---------- Oppstart og lagring ----------

async function start() {
  try {
    const [kart, kal, faste, tilfeldige, regjering, stortinget, husholdninger, kommuner] = await Promise.all(
      ['modell/arsakskart.json', 'modell/kalibrering.json', 'innhold/saker.json', 'innhold/saker-tilfeldige.json', 'innhold/regjering.json', 'innhold/stortinget.json', 'innhold/husholdninger.json', 'innhold/kommuner.json'].map((u) =>
        fetch(u).then((r) => { if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); })),
    );
    M = motor.kompiler(kart, kal, { saker: [...faste.saker, ...tilfeldige.saker], stortinget, kommuner });
    R = regjering;
    H = husholdninger;
  } catch (e) {
    $('#laster').textContent = 'Klarte ikke å laste spilldata: ' + e.message;
    return;
  }
  $('#laster').hidden = true;
  $('#app').hidden = false;
  bindHendelser();
  S = hent();
  // #demo starter et ferdig spill uten lagring, nyttig for å vise frem og for skjermbilder.
  if (location.hash.startsWith('#demo')) { demo = true; S = motor.nyttSpill(M, { parti: 'KrF', seed: 42 }); }
  if (!S) return visStart();
  tegn();
  if (location.hash === '#demo-avis') visAvis(motor.simuler(M, S)), tegn();
  if (location.hash === '#demo-landet') { fane = 'landet'; motor.simuler(M, S); tegn(); }
  if (location.hash === '#demo-storting') { fane = 'storting'; S.reformForslag = { spak_co2: 3 }; tegn(); }
  if (location.hash === '#demo-kommuner') { fane = 'kommuner'; motor.simuler(M, S); tegn(); }
  if (location.hash === '#demo-budsjett') { fane = 'budsjett'; motor.simuler(M, S); S.spaker.spak_inntektsskatt = -2; S.spaker.spak_helse = 5; tegn(); }
}

// Alle handlinger går gjennom motorens trekk, slik at spillet kan spilles av på nytt (og senere deles i multiplayer).
function trekk(tr) {
  const r = motor.utfor(M, S, tr);
  if (r?.feil) toast(r.feil); else lagre();
  return r;
}

function lagre() {
  if (demo) return;
  try { localStorage.setItem(LAGRING, JSON.stringify(S)); } catch { /* privat modus: spillet virker, men lagres ikke */ }
}
function hent() {
  try {
    const t = localStorage.getItem(LAGRING);
    const s = t && JSON.parse(t);
    return s && s.versjon === motor.VERSJON ? motor.migrer(M, s) : null;
  } catch { return null; }
}

// ---------- Tegning ----------

function tegn() {
  tegnTopp();
  ({ innboks: tegnInnboks, landet: tegnLandet, budsjett: tegnBudsjett, storting: tegnStorting, kommuner: tegnKommuner, logg: tegnArkiv })[fane]();
  document.querySelectorAll('.faner button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.fane === fane));
  document.querySelectorAll('.faner button[aria-current]').forEach((b) => b.setAttribute('aria-current', 'page'));
}

function tegnTopp() {
  const ko = motor.koSummer(M, S);
  const plasser = M.kal.kalender.plasser;
  $('#kvartal').textContent = motor.kvartalEtikett(M, S.kvartal);
  $('#parti').textContent = `${S.parti} · kvartal ${S.kvartal + 1} av ${M.kal.kvartalerPerPeriode}`;
  let prikker = '';
  for (let i = 0; i < Math.max(plasser, ko.kalender); i++) {
    prikker += i < ko.kalender ? (i >= plasser ? '<span class="over">●</span>' : '●') : '○';
  }
  const opp = S.sisteVis.oppslutning;
  $('#nokkel').innerHTML = `
    <div><b>${nb(opp, 1)} %</b><span>Oppslutning</span></div>
    <div><b>${S.kapital - ko.kapital}</b><span>Kapital</span></div>
    <div><b class="prikker">${prikker}</b><span>Kalender</span></div>
    <div><b>${nb(S.penger.fond / 1000, 1)}k</b><span>Fond, mrd.</span></div>`;
  const egne = S.ko.filter((h) => !h.valg.startsWith('del:')).length;
  const del = S.ko.length - egne;
  $('#ko-tekst').textContent = S.ko.length
    ? `${egne} egne beslutninger${del ? ` · ${del} delegert` : ''}${ko.kalender > plasser ? ' · overbooket!' : ''}`
    : 'Ingen beslutninger ennå. Alt du ikke rører, blir ignorert.';
  const synlige = S.aktive.filter((a) => a.parkertTil === undefined && !S.ko.some((h) => h.sak === a.id)).length;
  $('#merke').textContent = synlige || '';
  $('#merke-ks').textContent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S) ? 'KS' : '';
}

function avsender(sakId) {
  const kid = M.saker[sakId].kommuneId;
  if (kid) {
    const st = S.kommuner[kid];
    return { navn: st.ordforer, tittel: `Ordfører i ${M.kommuneMap[kid].navn} (${partiKort(st.parti)})`, farge: partiFarge(st.parti) };
  }
  const id = M.saker[sakId].avsender || R.avsendere[sakId] || 'statssekretar';
  return R.statsrader.find((s) => s.id === id) || R.statsrader.at(-1);
}
function ansikt(p, stor = false) {
  if (!p) return '';
  const init = p.navn.split(/[ -]/).map((d) => d[0]).slice(0, 2).join('');
  return `<span class="ansikt${stor ? ' stor' : ''}" style="background:${p.farge}" aria-hidden="true">${esc(init)}</span>`;
}

function koStatus(id) {
  const h = S.ko.find((k) => k.sak === id);
  if (!h) return null;
  if (h.valg.startsWith('del:')) return 'Delegert: ' + motor.DELEGERING[h.valg.slice(4)].navn.toLowerCase();
  const o = motor.finnValg(M, id, h.valg);
  return `Du tar den: ${h.valg.toUpperCase()}. ${o.tekst}`;
}

function tegnInnboks() {
  const aktive = S.aktive.filter((a) => a.parkertTil === undefined).sort((a, b) => b.heat - a.heat || a.fra - b.fra);
  const parkerte = S.aktive.filter((a) => a.parkertTil !== undefined);
  const kort = (a) => {
    const sak = M.saker[a.id];
    const st = koStatus(a.id);
    return `<button class="sak${st ? ' valgt' : ''}" type="button" data-sak="${a.id}">
      <span class="heat" aria-label="Hastegrad ${Math.floor(a.heat)}">${HEAT[Math.floor(a.heat)]}</span>
      <span class="tittel">${esc(sak.tittel)}${a.tilbake ? ' <span class="brikke">tilbake</span>' : ''}${a.alder === 0 && !a.tilbake && S.kvartal > 0 ? ' <span class="brikke ny">ny</span>' : ''}</span>
      <span class="fra">${ansikt(avsender(a.id))}${esc(avsender(a.id).tittel)}</span>
      <span class="ingress">${esc(sak.tekst)}</span>
      ${st ? `<span class="status">${esc(st)}</span>` : ''}</button>`;
  };
  $('#innhold').innerHTML = `
    <p class="seksjon-tittel">Innboks · ${aktive.length} saker</p>
    <div class="sakliste">${aktive.map(kort).join('') || '<p class="tom">Innboksen er tom. Det har aldri skjedd før.</p>'}</div>
    ${parkerte.length ? `<p class="seksjon-tittel">Parkert hos utvalg og høringer</p>
      <div class="sakliste">${parkerte.map((a) => `<div class="sak parkert"><span class="heat">🗄️</span><span class="tittel">${esc(M.saker[a.id].tittel)}</span>
      <span class="ingress">Kommer tilbake ${esc(motor.kvartalEtikett(M, a.parkertTil))}</span></div>`).join('')}</div>` : ''}`;
}

function sparkline(verdier) {
  if (verdier.length < 2) return '';
  const min = Math.min(...verdier), max = Math.max(...verdier);
  const sp = max - min || 1;
  const pts = verdier.map((v, i) => `${(i / (verdier.length - 1)) * 100},${22 - ((v - min) / sp) * 18}`).join(' ');
  const [lx, ly] = pts.split(' ').at(-1).split(',');
  return `<svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity=".55"/>
    <circle cx="${lx}" cy="${ly}" r="2.2" fill="currentColor"/></svg>`;
}

const smaa = (d, des) => Math.abs(d) < 0.5 * Math.pow(10, -des);
function endringKlasse(d, god, des = 2) {
  if (smaa(d, des) || !god) return 'noyt';
  return d * god > 0 ? 'opp' : 'ned';
}
function endringTekst(d, des) {
  return smaa(d, des) ? 'uendret' : `${d > 0 ? '+' : '−'}${nb(Math.abs(d), des)} siden sist`;
}

function tegnLandet() {
  const forrige = S.logg.length > 1 ? S.logg.at(-2).vis : S.sisteVis;
  const kort = (v) => {
    const na = S.sisteVis[v.id];
    const d = na - forrige[v.id];
    const hist = S.logg.map((l) => l.vis[v.id]);
    return `<button class="tall" type="button" data-spor="${v.id}">
      <span class="navn">${esc(v.navn)}</span>
      <span class="verdi">${esc(motor.formater(na, v))}</span>
      <span class="endring ${endringKlasse(d, v.god, v.des)}">${endringTekst(d, v.des)}</span>
      <span class="${endringKlasse(d, v.god, v.des)}">${sparkline(hist)}</span>
    </button>`;
  };
  const hoved = M.visning.filter((v) => v.nivaa === 'hoved' && v.id !== 'oppslutning');
  const mer = M.visning.filter((v) => v.nivaa === 'mer');
  const r = S.logg.at(-1).regnskap;
  $('#innhold').innerHTML = `
    ${husRad()}
    <div class="penger">
      <div><b>${nb(S.penger.fond)}</b><span>Oljefondet, mrd.</span></div>
      <div><b>${nb(S.spaker.spak_oljepenger, 1)} %</b><span>Uttak (regel: 3 %)</span></div>
      <div><b>${r ? (r.balanse >= 0 ? '+' : '') + nb(r.balanse) : '–'}</b><span>Siste kvartal, mrd.</span></div>
    </div>
    <p class="seksjon-tittel">Nøkkeltall · trykk og følg sporet bakover</p>
    <div class="kort-rutenett">${kort(M.visningMap.oppslutning)}${hoved.map(kort).join('')}</div>
    <button class="lenke" type="button" id="vismer">${visMer ? 'Skjul flere tall' : `Vis ${mer.length} flere tall`}</button>
    ${visMer ? `<div class="kort-rutenett">${mer.map(kort).join('')}</div>` : ''}`;
}

function spakTekst(s, v) {
  const fortegn = s.konto === 'utgift' || s.enhet.includes('endring') || s.enhet === 'prosentpoeng';
  return `${fortegn && v > 0 ? '+' : ''}${nb(v, s.steg < 1 ? 1 : 0)} ${s.enhet.replace(' endring', '')}`;
}

function tegnBudsjett() {
  const aapent = motor.erBudsjettKvartal(M, S);
  const r = S.logg.at(-1).regnskap;
  const neste = M.kal.budsjettKvartaler.map((k) => M.kal.kvartalNavn[k].toLowerCase()).join(' og ');
  let effekt = 0;
  const grupper = {};
  for (const s of M.spaker) if (s.gruppe !== 'Reform') (grupper[s.gruppe] ||= []).push(s);
  const spak = (s) => {
    const v = S.spaker[s.id];
    const endret = Math.abs(v - S.spakerVedtatt[s.id]) > 1e-9;
    const d = (v - S.spakerVedtatt[s.id]) * (s.perEnhet || 0);
    if (s.konto === 'utgift') effekt -= d; else effekt += d;
    return `<div class="spak">
      <label for="s-${s.id}">${esc(s.navn)}</label>
      <output id="o-${s.id}" class="${endret ? 'endret' : ''}">${esc(spakTekst(s, v))}</output>
      <input id="s-${s.id}" type="range" min="${s.min}" max="${s.max}" step="${s.steg}" value="${v}" data-spak="${s.id}" ${aapent ? '' : 'disabled'}>
      ${s.konto === 'oljepenger' ? `<span class="effekt">${nb(v / 100 * S.penger.fond)} mrd. kr i året fra fondet</span>` : ''}
    </div>`;
  };
  const html = Object.entries(grupper).map(([g, liste]) => `<details class="spakgruppe" ${aapent ? 'open' : ''}><summary>${esc(g)}</summary>${liste.map(spak).join('')}</details>`).join('');
  $('#innhold').innerHTML = `
    <div class="banner ${aapent ? 'aapent' : ''}">${aapent
      ? `<b>Budsjettet kan endres nå.</b> Endringene stemmes over i Stortinget når kvartalet avsluttes. Effekt på statskassen: <b>${effekt >= 0 ? '+' : ''}${nb(effekt, 1)} mrd. kr i året</b>, før folk og bedrifter reagerer.`
      : `Budsjettet er låst. Det kan endres om ${esc(neste)}.`}</div>
    ${aapent ? budsjettTing() : ''}
    ${aapent ? '<button class="sekundaer" type="button" id="nullstill">Tilbakestill endringer</button>' : ''}
    ${r ? `<p class="seksjon-tittel">Statens regnskap forrige kvartal (mrd. kr)</p>
    <table class="regnskap">
      <tr class="del"><td colspan="2">Inntekter</td></tr>
      <tr><td>Skatter</td><td>${nb(r.skatt, 1)}</td></tr>
      <tr><td>Avgifter (moms, drivstoff, el …)</td><td>${nb(r.avgift, 1)}</td></tr>
      <tr><td>Kraftinntekter (skatt og utbytte, kommer året etter)</td><td>${nb(r.kraft, 1)}</td></tr>
      <tr><td>Annet utbytte</td><td>${nb(r.utbytte, 1)}</td></tr>
      <tr><td>Overført fra oljefondet</td><td>${nb(r.oljepenger, 1)}</td></tr>
      <tr class="del"><td colspan="2">Utgifter</td></tr>
      <tr><td>Drift av staten</td><td>−${nb(r.drift, 1)}</td></tr>
      <tr><td>Dine tiltak</td><td>−${nb(r.tiltak, 1)}</td></tr>
      <tr><td>Strømtiltak</td><td>${r.stromtiltak > 0 ? '−' : '+'}${nb(Math.abs(r.stromtiltak), 1)}</td></tr>
      <tr><td>Engangsutgifter</td><td>−${nb(r.engangs, 1)}</td></tr>
      ${r.renter > 0.05 ? `<tr><td>Renter på gjelden du har tatt opp</td><td>−${nb(r.renter, 1)}</td></tr>` : ''}
      <tr class="sum"><td>Resultat</td><td class="${r.balanse >= 0 ? 'opp' : 'ned'}">${r.balanse >= 0 ? '+' : ''}${nb(r.balanse, 1)}</td></tr>
      <tr><td>Petroleumsinntekter (rett i fondet)</td><td>${nb(r.petro, 1)}</td></tr>
      <tr><td>Fondets avkastning</td><td>${nb(r.avkastning * 100, 1)} %</td></tr>
    </table>` : '<p class="tom">Regnskapet kommer etter første kvartal.</p>'}
    ${html}`;
}

// ---------- Stortinget ----------

const STEMME = { ja: 'For', nei: 'Mot', avstar: 'Avstår' };

function mrdEffekt(endringer) {
  let sum = 0;
  for (const [id, d] of Object.entries(endringer)) {
    const s = M.spakMap[id];
    if (s.konto === 'oljepenger') sum += d / 100 * S.penger.fond;
    else sum += d * (s.perEnhet || 0) * (s.konto === 'utgift' ? -1 : 1);
  }
  return sum;
}

// «lavere inntektsskatt», «CO₂-avgift: høy»
function endringNavn(id, d) {
  const s = M.spakMap[id];
  if (s.trinn) return `${s.navn.toLowerCase()} ${s.trinn[S.spaker[id] + d]?.toLowerCase() ?? ''}`.trim();
  return `${d > 0 ? (s.konto === 'utgift' ? 'mer til' : 'høyere') : (s.konto === 'utgift' ? 'mindre til' : 'lavere')} ${s.navn.toLowerCase().replace(/budsjett$/, '')}`;
}

function tingPanel(r, type) {
  const tot = r.ja + r.nei + r.avstar;
  const pst = (v) => (v / tot) * 100;
  const rad = (p) => {
    let grunn = '';
    if (p.regjering) grunn = 'Ditt parti';
    else if (p.avtale) grunn = 'Har fått avtale med deg';
    else if (p.grunn && Math.abs(p.grunn.b) > 0.1) grunn = `${p.grunn.b > 0 ? 'Liker' : 'Misliker'}: ${endringNavn(p.grunn.id, r.endringer[p.grunn.id])}`;
    else grunn = 'Ser ingen grunn til å hjelpe regjeringen';
    const knapp = !p.regjering && (p.stemme !== 'ja' || p.avtale)
      ? `<button class="avtale${p.avtale ? ' inngatt' : ''}" type="button" data-avtale="${p.id}" data-type="${type}">${p.avtale ? '✓ Avtale' : 'Tilby'}: ${esc(p.onske.tekst)}${p.avtale ? '' : ' · 1 kapital'}</button>` : '';
    return `<div class="tparti"><span class="prikk" style="background:${p.farge}"></span>
      <span class="pnavn">${esc(p.kort)} <small>${p.seter}</small></span>
      <span class="stemme ${p.stemme}">${STEMME[p.stemme]}</span>
      <span class="grunn">${esc(grunn)}</span>${knapp}</div>`;
  };
  return `<div class="ting">
    <div class="salbar" aria-hidden="true"><span class="ja" style="width:${pst(r.ja)}%"></span><span class="avstar" style="width:${pst(r.avstar)}%"></span><span class="nei" style="width:${pst(r.nei)}%"></span><i></i></div>
    <p class="resultat">For ${r.ja} · Mot ${r.nei} · Avstår ${r.avstar} → ${r.vedtas ? '<b class="opp">Flertall</b>' : '<b class="ned">Mangler flertall</b>'}</p>
    ${r.partier.map(rad).join('')}
  </div>`;
}

function budsjettTing() {
  const e = motor.budsjettEndringer(M, S);
  if (!Object.keys(e).length) return '';
  const r = motor.stemmer(M, S, e, S.budsjettAvtaler, false);
  return `<p class="seksjon-tittel">Stortinget · slik ser det ut nå</p>
    <p class="hjelp">Budsjettet stemmes over når kvartalet avsluttes. Faller det, blir ingen av endringene vedtatt. Partiene som får en avtale, får kravet sitt lagt inn i budsjettet, og det kan få andre partier til å snu.</p>
    ${tingPanel(r, 'budsjett')}`;
}

function tegnStorting() {
  const reformer = M.spaker.filter((s) => s.gruppe === 'Reform');
  const F = S.reformForslag;
  const besk = (id) => M.kart.variabler[M.idx[id]]?.beskrivelse || '';
  const e = motor.reformEndringer(M, S);
  const har = Object.keys(e).length > 0;
  const kort = (s) => {
    const na = S.spaker[s.id];
    const mal = F[s.id] ?? na;
    const endret = mal !== na;
    return `<div class="reform${endret ? ' endret' : ''}">
      <b>${esc(s.navn)}</b><span class="besk">${esc(besk(s.id))}</span>
      <div class="trinn">
        <button type="button" data-trinn="${s.id}" data-d="-1" ${mal <= s.min ? 'disabled' : ''} aria-label="Mindre">‹</button>
        <span>${endret ? `<s>${esc(s.trinn[na])}</s> → <b>${esc(s.trinn[mal])}</b>` : esc(s.trinn[na])}</span>
        <button type="button" data-trinn="${s.id}" data-d="1" ${mal >= s.max ? 'disabled' : ''} aria-label="Mer">›</button>
      </div></div>`;
  };
  let panel = '';
  if (har) {
    const r = motor.stemmer(M, S, e, S.reformAvtaler);
    const mrdV = mrdEffekt(r.endringer);
    panel = `<div class="forslag">
      <p class="seksjon-tittel">Ditt forslag</p>
      <ul>${Object.entries(e).map(([id, d]) => `<li>${esc(M.spakMap[id].navn)}: <b>${esc(M.spakMap[id].trinn[S.spaker[id] + d])}</b></li>`).join('')}
      ${S.reformAvtaler.map((id) => `<li class="noyt">Avtale: ${esc(M.ting.partier.find((p) => p.id === id).onske.tekst)}</li>`).join('')}</ul>
      <p>Statskassen: <b class="${mrdV >= 0 ? 'opp' : 'ned'}">${mrdV >= 0 ? '+' : '−'}${nb(Math.abs(mrdV), 1)} mrd. kr i året</b>, før folk og bedrifter reagerer.</p>
      ${tingPanel(r, 'reform')}
      <div class="knapper"><button class="hoved" type="button" id="leggfrem">Legg frem for Stortinget · ${motor.reformKost(S)} kapital, 1 kalenderplass</button>
      <button class="sekundaer" type="button" id="forkast">Forkast forslaget</button></div>
    </div>`;
  }
  const maling = motor.maling(M, S);
  const malingHtml = `<p class="seksjon-tittel">Meningsmåling nå · hvis det var valg i dag</p>
    <div class="maling-bar" aria-hidden="true">${maling.map((p) => `<span style="width:${p.andel}%;background:${p.farge}"></span>`).join('')}</div>
    <div class="maling-liste">${maling.map((p) => `<span><i style="background:${p.farge}"></i>${esc(p.kort)} <b>${nb(p.andel, 1)}</b>${p.regjering ? ' <small class="noyt">deg</small>' : ''}</span>`).join('')}</div>`;
  $('#innhold').innerHTML = `
    ${malingHtml}
    <div class="banner">Du leder en mindretallsregjering. Lag et forslag med én eller flere reformer, se hvordan partiene vil stemme, og kjøp støtte med avtaler. Avstemningen skjer med en gang.</div>
    ${panel}
    <p class="seksjon-tittel">Reformer</p>
    <div class="reformer">${reformer.map(kort).join('')}</div>`;
}

function visAvstemning(r) {
  aapneArk(`
    <div class="ark-topp"><h2>${r.vedtas ? 'Vedtatt!' : 'Nederlag i Stortinget'}</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>${esc(r.tekst)}</p>
    <div class="stor-tall ${r.vedtas ? 'opp' : 'ned'}">${r.ja} – ${r.nei}</div>
    <p>${r.vedtas ? 'Reformen trer i kraft. Virkningene kommer gradvis, og ikke alle er de du håpet på.' : 'Forslaget falt. Opposisjonen jubler, og pressen spør om regjeringen har kontroll.'}</p>
    ${tingPanel(r, 'ferdig')}
    <button class="hoved" type="button" data-lukk>OK</button>`);
}

function tegnArkiv() {
  const poster = S.logg.slice(1).reverse();
  $('#innhold').innerHTML = poster.length
    ? poster.map((l) => `<article class="arkivpost"><h3>${esc(motor.kvartalEtikett(M, l.kvartal))}</h3>
        <ul>${l.overskrifter.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
        ${l.notat ? `<p class="notat" style="margin-top:8px;font-size:14px">${esc(l.notat)}</p>` : ''}</article>`).join('')
    : '<p class="tom">Avisarkivet er tomt. Historien din har ikke begynt ennå.</p>';
}

// ---------- Ark ----------

function aapneArk(html) {
  $('#ark-innhold').innerHTML = html;
  const d = $('#ark');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
function lukkArk() { $('#ark').close(); }

function visSak(id) {
  const sak = M.saker[id];
  const a = S.aktive.find((x) => x.id === id);
  const valgt = S.ko.find((h) => h.sak === id)?.valg;
  const brikker = (o) => {
    const b = [];
    if (o.kapital) b.push(`<span class="brikke kost">${o.kapital} kapital</span>`);
    if (o.kostAar) b.push(`<span class="brikke kost">${nb(o.kostAar, 1)} mrd./år</span>`);
    if (o.engangs) b.push(`<span class="brikke kost">${nb(o.engangs, o.engangs < 1 ? 2 : 0)} mrd. engang</span>`);
    if (o.formel) b.push('<span class="brikke kost">kost følger strømprisen</span>');
    for (const [s, d] of Object.entries(o.spak || {})) b.push(`<span class="brikke">${esc(navn(s))} ${d > 0 ? '+' : ''}${nb(d, 1)}</span>`);
    return b.join('');
  };
  aapneArk(`
    <div class="ark-topp"><h2>${HEAT[Math.floor(a.heat)]} ${esc(sak.tittel)}</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <div class="replikk">${ansikt(avsender(id), true)}<div><b>${esc(avsender(id).navn)}</b><span>${esc(avsender(id).tittel)}</span></div></div>
    <p>${esc(sak.tekst)}</p>
    ${sak.utlop ? `<p class="frist">⏳ Hvis du ikke bestemmer deg, avgjøres saken av andre om ${Math.max(1, sak.utlop.kvartaler - a.alder)} kvartal.</p>` : ''}
    ${a.merknad ? `<p class="merknad">${esc(a.merknad)}</p>` : ''}
    <p class="seksjon-tittel">Ta saken selv · bruker 1 plass i kalenderen</p>
    <div class="valgliste">${sak.valg.map((o) => `
      <button class="valg${valgt === o.id ? ' valgt' : ''}" type="button" data-velg="${o.id}" data-sak="${id}">
        <span class="bokstav">${o.id.toUpperCase()}</span><span class="tekst">${esc(o.tekst)}</span>
        <span class="besk">${esc(o.beskrivelse)}</span><span class="brikker">${brikker(o)}</span></button>`).join('')}</div>
    <p class="seksjon-tittel">Eller bli kvitt den · ingen kalenderplass</p>
    <div class="deleger">${Object.entries(motor.DELEGERING).map(([k, d]) => {
      const kan = !d.krever || sak[d.krever];
      return `<button class="valg${valgt === 'del:' + k ? ' valgt' : ''}" type="button" data-velg="del:${k}" data-sak="${id}" ${kan ? '' : 'disabled'}>
        <span class="tekst">${esc(d.navn)}</span><span class="besk">${esc(d.kort)}${d.kapital ? ` · ${d.kapital} kapital` : ''}</span></button>`;
    }).join('')}</div>
    <button class="sekundaer" type="button" data-angre="${id}">${valgt ? 'Angre valget' : 'Ignorer saken'}</button>`);
}

// ---------- Kommunene ----------

const partiet = (id) => M.ting.partier.find((p) => p.id === id);
const partiKort = (id) => partiet(id)?.kort ?? id;
const partiFarge = (id) => partiet(id)?.farge ?? '#5A6479';
const okonomiTekst = (v) => (v > 0.5 ? 'Solid' : v > 0 ? 'Grei' : v > -0.6 ? 'Stram' : 'Krise');
const okonomiKlasse = (v) => (v > 0 ? 'opp' : v > -0.6 ? 'noyt' : 'ned');
const misnoyeTekst = (v) => (v < -0.3 ? '😊 Fornøyd med staten' : v < 0.2 ? '😐 Nøytral' : v < 0.8 ? '😠 Misfornøyd' : '🔥 I opprør');
let ksUtkast = { mrd: 3, oremerket: '' };

function ksPanel() {
  const r = motor.ksVurder(M, S, ksUtkast.mrd, ksUtkast.oremerket || null);
  const regj = motor.regjeringsParti(M, S).id;
  const pst = Math.round(r.andelJa * 100);
  const valg = (v, t) => `<option value="${v}"${ksUtkast.oremerket === v ? ' selected' : ''}>${t}</option>`;
  return `<div class="forslag">
    <p class="seksjon-tittel">KS-forhandlingene · rammene for neste år</p>
    <p class="hjelp">Ordførerne har stilt kravene sine. Får tilbudet ja fra kommuner med mer enn halvparten av vekten, blir det enighet. Ellers blir det brudd, men pengene du tilbyr, går ut uansett. Øremerking liker bare de som trenger akkurat det.</p>
    <div class="trinn"><button type="button" data-ks="-1" ${ksUtkast.mrd <= 0 ? 'disabled' : ''} aria-label="Mindre">‹</button>
      <span><b>${nb(ksUtkast.mrd)} mrd. kr</b> mer i året</span>
      <button type="button" data-ks="1" ${ksUtkast.mrd >= 12 ? 'disabled' : ''} aria-label="Mer">›</button></div>
    <div class="skjema"><label for="oremerk">Øremerking</label><select id="oremerk">${valg('', 'Frie midler (det kommunene vil ha)')}${valg('eldre', 'Øremerket eldreomsorg')}${valg('skole', 'Øremerket skole')}</select></div>
    <div class="ting">
      <div class="salbar" aria-hidden="true"><span class="ja" style="width:${pst}%"></span><span class="nei" style="width:${100 - pst}%"></span><i></i></div>
      <p class="resultat">${pst} % av vekten sier ja → ${r.enighet ? '<b class="opp">Enighet</b>' : '<b class="ned">Brudd</b>'}</p>
      ${r.kommuner.map((k) => `<div class="krad"><span class="prikk" style="background:${partiFarge(k.parti)}"></span>
        <span>${esc(k.navn)} <small class="noyt">${esc(partiKort(k.parti))}${k.parti === regj ? ', ditt parti' : ''}</small></span>
        <span class="noyt">krever ${nb(k.krav)}</span><span class="stemme ${k.ja ? 'ja' : 'nei'}">${k.ja ? 'Ja' : 'Nei'}</span></div>`).join('')}
    </div>
    <button class="hoved" type="button" id="ks-legg">Legg frem tilbudet · 1 kapital</button>
  </div>`;
}

function tegnKommuner() {
  const aapent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S);
  const vaar = M.kal.kvartalNavn[M.kdata.ksKvartal ?? 1].toLowerCase();
  const status = S.ks.aar >= 0
    ? `Siste KS-forhandling: ${S.ks.enighet ? 'enighet' : 'brudd'} om ${nb(S.ks.mrd)} mrd. kr${S.ks.oremerket ? `, øremerket ${S.ks.oremerket === 'eldre' ? 'eldreomsorg' : 'skole'}` : ''}. `
    : '';
  const kort = (k) => {
    const st = S.kommuner[k.id];
    return `<button class="kommune" type="button" data-kommune="${k.id}">
      <span class="k-topp"><b>${esc(k.navn)}</b><span class="noyt">${nb(k.innbyggere * 1000)} innb.</span></span>
      <span class="k-ordf">${ansikt({ navn: st.ordforer, farge: partiFarge(st.parti) })}${esc(st.ordforer)} <small class="noyt">${esc(partiKort(st.parti))}</small></span>
      <span class="k-tall">Økonomi <b class="${okonomiKlasse(st.okonomi)}">${okonomiTekst(st.okonomi)}</b> · eiendomsskatt <b>${st.eiendomsskatt} ‰</b>${st.robek ? ' <span class="brikke kost">ROBEK</span>' : ''}</span>
      <span class="k-humor">${misnoyeTekst(st.misnoye)}</span>
    </button>`;
  };
  $('#innhold').innerHTML = `
    ${aapent ? ksPanel() : `<div class="banner">${status}Neste KS-forhandling er om ${esc(vaar)}en. Kommunevalg ${esc(motor.kvartalEtikett(M, M.kdata.kommunevalgKvartal).toLowerCase())}.</div>`}
    <p class="seksjon-tittel">${M.kommuner.length} kommuner · trykk for detaljer</p>
    <div class="kommuneliste">${M.kommuner.map(kort).join('')}</div>`;
}

function visKommune(id) {
  const k = M.kommuneMap[id], st = S.kommuner[id];
  const krav = motor.ksKrav(M, S).find((x) => x.id === id);
  const saker = S.aktive.filter((a) => M.saker[a.id].kommuneId === id && a.parkertTil === undefined);
  const rad = (t, v) => `<tr><td>${t}</td><td>${v}</td></tr>`;
  aapneArk(`
    <div class="ark-topp"><div class="replikk">${ansikt({ navn: st.ordforer, farge: partiFarge(st.parti) }, true)}<div><h2>${esc(k.navn)}</h2>
      <span>Ordfører ${esc(st.ordforer)} (${esc(partiKort(st.parti))}) · ${esc(k.fylke)}</span></div></div>
      <button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>${esc(k.tekst)}</p>
    <table class="regnskap">
      ${rad('Innbyggere', nb(k.innbyggere * 1000))}
      ${rad('Kommuneøkonomi', `<b class="${okonomiKlasse(st.okonomi)}">${okonomiTekst(st.okonomi)}</b>${st.robek ? ' · på ROBEK-lista' : ''}`)}
      ${rad('Skole og omsorg', okonomiTekst(st.tjenester))}
      ${rad('Eiendomsskatt', `${st.eiendomsskatt} promille`)}
      ${rad('Holdning til regjeringen', misnoyeTekst(st.misnoye))}
      ${rad('Krav i KS-forhandlingene', `${nb(krav.krav)} mrd. kr`)}
    </table>
    <p class="notat">Ordføreren drømmer om ${esc(k.prosjekt.tekst)} til ${k.prosjekt.mrd < 1 ? `${nb(k.prosjekt.mrd * 1000)} mill.` : `${nb(k.prosjekt.mrd, 1)} mrd.`} kr. Og om at du skal betale.</p>
    ${saker.length ? `<p class="seksjon-tittel">Saker fra ${esc(k.navn)} i innboksen din</p>
      <div class="valgliste">${saker.map((a) => `<button class="valg" type="button" data-apne-sak="${a.id}"><span class="bokstav">${HEAT[Math.floor(a.heat)]}</span><span class="tekst">${esc(M.saker[a.id].tittel)}</span></button>`).join('')}</div>` : ''}
    <p class="noyt" style="font-size:13px">Ordføreren styres av datamaskinen. I multiplayer kan en spiller ta over kommunen.</p>`);
}

// ---------- Husholdningene ----------

const husAnsikt = (h, stor) => ansikt({ navn: h.navn.replace(' og ', ' '), farge: h.farge }, stor);
const kr = (v) => `${v >= 0 ? '+' : '−'}${nb(Math.abs(Math.round(v / 10) * 10))} kr`;

function husRad() {
  if (!H.husholdninger.length) return '';
  const kort = (h) => {
    const r = regnHusholdning(M, S, h);
    const sum = Math.abs(r.sum) < 10 ? '<span class="noyt">Ingen endring ennå</span>' : `<span class="${r.sum > 0 ? 'opp' : 'ned'}">${kr(r.sum)}/mnd</span>`;
    return `<button class="hus" type="button" data-hus="${h.id}">
      <span class="hus-topp">${husAnsikt(h)}<b>${esc(h.navn)}, ${h.alder}</b></span>
      <span class="hsted">${esc(stor(h.yrke))}, ${esc(h.sted)}</span>
      <span class="hsum">${sum}</span>
      <span class="hhumor">${ansiktFor(r.stemning)} ${esc(stemmeTekst(r.stemning))}</span>
    </button>`;
  };
  return `<p class="seksjon-tittel">Folket · lommeboka sammenlignet med da du tok over</p>
    <div class="husrad">${H.husholdninger.map(kort).join('')}</div>`;
}

function visHusholdning(id) {
  const h = H.husholdninger.find((x) => x.id === id);
  const r = regnHusholdning(M, S, h);
  const poster = r.poster.filter((p) => Math.abs(p.kr) >= 10);
  const hverdag = r.hverdag.map((x) => {
    const endret = Math.abs(x.na - x.fra) >= 0.5 * Math.pow(10, -x.vis.des);
    return `<tr><td>${esc(x.navn)}</td><td class="${!endret ? 'noyt' : x.verdi > 0 ? 'opp' : 'ned'}">${esc(motor.formater(x.na, x.vis))}</td><td class="noyt">var ${esc(motor.formater(x.fra, x.vis))}</td></tr>`;
  }).join('');
  aapneArk(`
    <div class="ark-topp"><div class="replikk">${husAnsikt(h, true)}<div><h2>${esc(h.navn)}, ${h.alder}</h2><span>${esc(stor(h.yrke))}, ${esc(h.sted)}</span></div></div>
      <button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>${esc(h.tekst)}</p>
    <p class="notat">«${esc(sitat(H, S, r))}»</p>
    <p class="seksjon-tittel">Lommeboka per måned, sammenlignet med da du tok over</p>
    ${poster.length ? `<table class="regnskap">${poster.map((p) => `<tr><td>${esc(p.navn)}</td><td class="${p.kr > 0 ? 'opp' : 'ned'}">${kr(p.kr)}</td></tr>`).join('')}
      <tr class="sum"><td>Til sammen</td><td class="${r.sum >= 0 ? 'opp' : 'ned'}">${kr(r.sum)}</td></tr></table>`
      : '<p class="noyt">Ingenting har endret seg ennå.</p>'}
    ${hverdag ? `<p class="seksjon-tittel">Det de bryr seg om utenom penger</p><table class="regnskap">${hverdag}</table>` : ''}
    <p class="seksjon-tittel">Ved neste valg</p>
    <p><span class="stor-ansikt">${ansiktFor(r.stemning)}</span> ${esc(stemmeTekst(r.stemning))}</p>
    <p class="noyt" style="font-size:13px">Grove anslag. Husholdningene påvirker ikke simuleringen. De viser hva tallene betyr for vanlige folk. Lønn mot prisene følger kjøpekraften, som også tar med seg mye av det andre.</p>`);
}

function folkeRost(kvartal) {
  if (!H.husholdninger.length) return '';
  const h = H.husholdninger[kvartal % H.husholdninger.length];
  const r = regnHusholdning(M, S, h);
  return `<div class="folkerost">${husAnsikt(h)}<p><b>${esc(h.navn)} (${h.alder}), ${esc(h.yrke)}, ${esc(h.sted)}:</b> «${esc(sitat(H, S, r))}»</p></div>`;
}

// ---------- Konsekvenssporing ----------

const FORSINKELSE = ['med en gang', 'etter et kvartal', 'etter ett til to år', 'etter flere år'];

function nivaa(x) {
  const a = Math.abs(x);
  if (a < 0.1) return 'normalt nivå';
  return `${a < 0.5 ? 'litt ' : a < 1.5 ? '' : 'langt '}${x > 0 ? 'over' : 'under'} normalt`;
}
const stor = (t) => t[0].toUpperCase() + t.slice(1);

function sporEnde(a) {
  const k = M.kal.penger;
  const gaa = (f, t) => `<button class="sekundaer" type="button" data-gaa="${f}">${t}</button>`;
  if (a.ende === 'spak') {
    const s = M.spakMap[a.id];
    const v = S.spaker[a.id];
    if (s.gruppe === 'Reform') return `<div class="ende"><b>Dette bestemmer du selv</b> gjennom reformer i Stortinget. Nå: ${esc(s.trinn[v])}.${gaa('storting', 'Til Stortinget')}</div>`;
    const endret = Math.abs(v - s.standard) > 1e-9;
    return `<div class="ende"><b>Dette bestemmer du selv</b> i statsbudsjettet. Nå: ${esc(spakTekst(s, v))}${endret ? ` (da du tok over: ${esc(spakTekst(s, s.standard))})` : ', som da du tok over'}.${gaa('budsjett', 'Til budsjettet')}</div>`;
  }
  if (a.ende === 'ekstern') return '<div class="ende"><b>Verden utenfor.</b> Dette styrer du ikke. Du kan bare dempe virkningene for folk.</div>';
  if (a.ende === 'trend') return `<div class="ende"><b>En langsom trend.</b> ${esc(a.beskrivelse)}</div>`;
  if (a.id === 'statsgjeld') {
    return `<div class="ende"><b>Statskassen.</b> Statsgjelden er ${nb(S.penger.gjeld)} mrd. kr. Da du tok over, var den ${nb(k.gjeld)} mrd. Den vokser når statskassen går i minus, og ny gjeld koster renter.${gaa('budsjett', 'Til budsjettet')}</div>`;
  }
  if (a.id === 'budsjettbalanse') {
    const r = S.logg.at(-1).regnskap;
    if (!r || r.spakNetto === undefined) return '<div class="ende"><b>Statskassen.</b> Regnskapet kommer etter neste kvartal.</div>';
    const rad = (t, v) => Math.abs(v) < 0.05 ? '' : `<tr><td>${t}</td><td class="${v >= 0 ? 'opp' : 'ned'}">${v >= 0 ? '+' : '−'}${nb(Math.abs(v), 1)}</td></tr>`;
    const deler = rad('Skatter, avgifter og budsjettposter du har endret', r.spakNetto) + rad('Tiltak fra sakene', -r.tiltak)
      + rad('Strømtiltak', -r.stromtiltak) + rad('Engangsutgifter', -r.engangs) + rad('Renter på ny gjeld', -r.renter)
      + rad('Oljepenger brukt utover dagens uttak', -r.ekstraOlje);
    return `<div class="ende"><b>Statskassen.</b> Dette er bare det du har bestemt. Konjunkturer og strømpris er holdt utenfor.</div>
      <p class="seksjon-tittel">Politikken din i statskassen forrige kvartal (mrd. kr)</p>
      ${deler ? `<table class="regnskap">${deler}</table>` : '<p class="noyt">Du har ikke endret noe som koster eller gir penger.</p>'}`;
  }
  if (a.type === 'spak') return '<div class="ende"><b>Et politisk virkemiddel.</b> Det endres av valgene du tar i sakene.</div>';
  return '';
}

function visSpor() {
  const id = spor.at(-1);
  const a = motor.arsaker(M, S, id);
  const v = M.visningMap[id];
  let verdi, endring;
  if (v) {
    const fra = S.logg.length > 1 ? S.logg.at(-2).vis[id] : S.sisteVis[id];
    verdi = motor.formater(S.sisteVis[id], v);
    endring = `<span class="${endringKlasse(S.sisteVis[id] - fra, v.god, v.des)}">${endringTekst(S.sisteVis[id] - fra, v.des)}</span>`;
  } else if (M.spakMap[id]) {
    const s = M.spakMap[id];
    verdi = s.trinn ? s.trinn[S.spaker[id]] : spakTekst(s, S.spaker[id]);
    endring = '';
  } else {
    verdi = stor(nivaa(a.x));
    endring = `<span class="noyt">${Math.abs(a.endring) < 0.02 ? 'uendret' : a.endring > 0 ? 'steg' : 'falt'} siden sist</span>`;
  }
  const maks = Math.max(0.01, ...a.bidrag.map((b) => Math.abs(b.b)), ...a.beslutninger.map((b) => Math.abs(b.v)));
  const stolpe = (b) => `<span class="stolpe"><i style="width:${Math.max(4, Math.round(Math.abs(b) / maks * 100))}%"></i></span>`;
  const pil = (b) => `<span class="pil">${b > 0 ? '▲' : '▼'}</span>`;
  const rader = a.beslutninger.map((b) => `<div class="aarsak beslutning">${pil(b.v)}
      <span class="atekst"><b>${esc(b.k)}</b><small>Beslutning eller hendelse · trekker ${b.v > 0 ? 'opp' : 'ned'} nå</small></span>${stolpe(b.v)}<span></span></div>`)
    .concat(a.bidrag.slice(0, 7).map((b) => `<button class="aarsak" type="button" data-spor="${b.id}">${pil(b.b)}
      <span class="atekst"><b>${esc(b.navn)}</b><small>${esc(stor(nivaa(S.x[M.idx[b.id]])))} · virker ${FORSINKELSE[b.f]}${b.n ? ` · ${esc(b.n)}` : ''}</small></span>${stolpe(b.b)}<span class="videre">›</span></button>`));
  let retning = '';
  if (a.mal !== undefined) {
    const d = a.mal - a.x;
    retning = Math.abs(d) < 0.03 ? 'Kreftene er i balanse. Tallet holder seg omtrent her.' : `Kreftene trekker videre ${d > 0 ? 'opp ▲' : 'ned ▼'}. Tallet flytter seg gradvis dit.`;
  }
  const typ = M.kart.typer.find((t) => t.id === a.type);
  aapneArk(`
    <div class="ark-topp"><h2>${esc(a.navn)}</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    ${spor.length > 1 ? `<nav class="sti" aria-label="Sporet så langt">${spor.map((s, i) => i < spor.length - 1
      ? `<button type="button" data-spor-til="${i}">${esc(navn(s))}</button>` : `<b>${esc(navn(s))}</b>`).join('<span aria-hidden="true">‹</span>')}</nav>` : ''}
    <div class="spor-topp"><div><span class="verdi">${esc(verdi)}</span>${endring}</div><span class="noyt">${sparkline(a.historikk)}</span></div>
    <p>${esc(a.beskrivelse)} <span class="noyt">${esc(typ?.navn ?? '')}: ${esc(typ?.beskrivelse.toLowerCase() ?? '')}</span></p>
    ${sporEnde(a)}
    ${rader.length ? `<p class="seksjon-tittel">Dette trekker opp ▲ og ned ▼ nå${spor.length === 1 ? ' · trykk for å gå videre bakover' : ''}</p>
      <div class="aarsaker">${rader.join('')}</div>` : a.ende ? '' : '<p class="noyt">Ingen store krefter i sving akkurat nå.</p>'}
    ${retning ? `<p class="noyt">${retning}</p>` : ''}`);
}

function visAvis(rapport) {
  const [forside, ...resten] = rapport.overskrifter.length ? rapport.overskrifter : ['Rolig kvartal i Norge'];
  const fra = S.logg.at(-2)?.vis.oppslutning ?? rapport.vis.oppslutning;
  const d = rapport.vis.oppslutning - fra;
  const r = rapport.regnskap;
  aapneArk(`
    <article class="avis">
      <div class="masthode"><b>Riksavisen</b><span>${esc(motor.kvartalEtikett(M, rapport.kvartal))}</span></div>
      <h1 class="forside">${esc(forside)}</h1>
      <div class="saker-liten">${resten.map((o) => `<p>${esc(o)}</p>`).join('')}</div>
      <div class="maling"><b>${nb(rapport.vis.oppslutning, 1)} %</b>
        <span>Ny måling for regjeringen. <span class="${d >= 0 ? 'opp' : 'ned'}">${d >= 0 ? '+' : ''}${nb(d, 1)}</span> fra forrige.</span></div>
      ${folkeRost(rapport.kvartal)}
    </article>
    ${rapport.budsjett ? `<p class="seksjon-tittel">${rapport.budsjett.vedtatt ? 'Stortinget vedtok budsjettet' : 'Budsjettet falt, ingenting av dette ble vedtatt'} (${rapport.budsjett.ja} mot ${rapport.budsjett.nei})</p>
      <table class="regnskap">${rapport.budsjett.endringer.map((e) => `<tr><td>${esc(e.navn)}</td><td>${esc(spakTekst(M.spaker.find((s) => s.id === e.id), e.til))}</td><td class="${e.mrdAar >= 0 ? 'opp' : 'ned'}">${e.mrdAar >= 0 ? '+' : '−'}${nb(Math.abs(e.mrdAar), 1)} mrd./år</td></tr>`).join('')}</table>
      <p class="noyt" style="font-size:13px">Pluss betyr mer penger til statskassen. Virkningen på folk og bedrifter kommer gradvis over de neste kvartalene. Følg med under «Landet».</p>` : ''}
    ${rapport.hendelser.length ? `<ul class="hendelser">${rapport.hendelser.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    <p class="seksjon-tittel">Statens regnskap</p>
    <p>Kvartalet gikk <b class="${r.balanse >= 0 ? 'opp' : 'ned'}">${r.balanse >= 0 ? '+' : ''}${mrd(r.balanse)} kr</b>. Kraftinntekter: ${mrd(r.kraft)} kr.
      ${Math.abs(r.stromtiltak) > 0.05 ? `Strømtiltakene ${r.stromtiltak > 0 ? 'kostet' : 'tjente'} ${mrd(Math.abs(r.stromtiltak))} kr.` : ''} Du fikk ${rapport.pafyll} nye poeng politisk kapital.</p>
    <p class="seksjon-tittel">Rådgiverens notat</p>
    <p class="notat">${esc(rapport.notat)}</p>
    <button class="hoved" type="button" data-videre>${S.ferdig ? 'Til valgnatten →' : `Videre til ${esc(motor.kvartalEtikett(M, S.kvartal))} →`}</button>`);
}

function visValg() {
  const v = motor.valgresultat(M, S);
  const god = v.ettermale > 5;
  const dom = v.gjenvalgt
    ? (god ? 'Populær og god. Historiebøkene kommer til å skrive pent om deg. Det skjer nesten aldri.'
      : 'Populær, men landet hadde hatt det like godt om du hadde ligget på sofaen. Kapitlet om deg i historiebøkene blir kort.')
    : (god ? 'Du tapte valget, men landet har det bedre. Om 20 år skriver noen en biografi om deg med tittelen «Den undervurderte».'
      : 'Upopulær og uten varige spor. Du får et veinavn i en kommune som snart slås sammen med nabokommunen.');
  const kv = S.sisteVis.kjopekraft;
  aapneArk(`
    <div class="ark-topp"><h2>Valgnatt</h2></div>
    <p class="seksjon-tittel">Regjeringens oppslutning</p>
    <div class="stor-tall ${v.gjenvalgt ? 'opp' : 'ned'}">${nb(v.oppslutning, 1)} %</div>
    <p>${v.gjenvalgt ? `Du er gjenvalgt! Du trengte ${M.kal.valgTerskel} %.` : `Du trengte ${M.kal.valgTerskel} %. Du er ute.`}
      En statsminister som ikke rørte en eneste sak, ville fått ${nb(v.passivOppslutning, 1)} %.</p>
    <p class="seksjon-tittel">Stortingsvalget · 169 mandater, 85 gir flertall</p>
    <div class="valgliste-partier">${v.partier.map((p) => `<div class="vparti"><span class="prikk" style="background:${p.farge}"></span>
      <span>${esc(p.navn)}${p.regjering ? ' <small class="noyt">ditt parti</small>' : ''}</span><b>${nb(p.andel, 1)} %</b><b>${p.mandater}</b>
      <span class="vbar"><i style="width:${Math.min(100, p.andel * 2)}%;background:${p.farge}"></i></span></div>`).join('')}</div>
    <p>${v.gjenvalgt ? 'Du fortsetter som statsminister.' : `${esc(v.partier.find((p) => p.id === v.nyRegjering).navn)} danner ny regjering. Du går over i opposisjon.`}</p>
    <p class="seksjon-tittel">Historiebøkenes dom (landet 20 år frem)</p>
    <div class="stor-tall ${god ? 'opp' : v.ettermale < -5 ? 'ned' : 'noyt'}">${v.ettermale > 0 ? '+' : ''}${v.ettermale}</div>
    <div class="sammenlign">
      <span>Folket<br><small class="noyt">kjøpekraft, helse, skole, arbeid, forskjeller, tillit og klima</small></span><b>${v.velferdDel > 0 ? '+' : ''}${v.velferdDel}</b><span></span>
      <span>Statskassen<br><small class="noyt">oljefond minus statsgjeld</small></span><b>${v.robusthetDel > 0 ? '+' : ''}${v.robusthetDel}</b><span></span>
    </div>
    <p>Hvor mye bedre landet står enn om du ikke hadde gjort noe. Regningen for underskudd og gjeld kommer med renter, og den betales av de som kommer etter deg.</p>
    <p class="dom">${esc(dom)}</p>
    <p class="seksjon-tittel">Rik stat eller rik befolkning?</p>
    <div class="sammenlign">
      <span></span><span class="noyt">Du</span><span class="noyt">Ingen handling</span>
      <span>Oljefondet om 20 år</span><b>${nb(v.fond.deg)}</b><b>${nb(v.fond.ingen)}</b>
      <span>Statsgjeld om 20 år</span><b>${nb(v.gjeld.deg)}</b><b>${nb(v.gjeld.ingen)}</b>
    </div>
    <p>Kjøpekraften endte på ${nb(kv, 1)} (start: 100).</p>
    <button class="hoved" type="button" data-nytt>Ny periode</button>`);
}

function visStart(kanAvbryte = false) {
  aapneArk(`
    <div class="ark-topp"><h2>PriMi</h2>${kanAvbryte ? '<button class="lukk" type="button" data-lukk aria-label="Lukk">×</button>' : ''}</div>
    <p class="undertittel">Det er lett å styre et land. Helt til noen må betale regningen.</p>
    <ul class="regler">
      <li>Du er statsminister i <b>16 kvartaler</b>. Deretter er det valg, og du trenger <b>${M.kal.valgTerskel} %</b>.</li>
      <li>Hvert kvartal har du <b>${M.kal.kalender.plasser} plasser</b> i kalenderen. Sakene du ikke tar, må delegeres eller ignoreres.</li>
      <li>Ignorerte saker vokser. 🕯️ ulmer, ⚠️ haster, 🔥 brenner.</li>
      <li>Du leder en <b>mindretallsregjering</b>. Budsjett og reformer må gjennom Stortinget, og du må forhandle med de andre partiene.</li>
      <li>Statsbudsjettet kan endres om våren og høsten. Reformer kan legges frem når som helst.</li>
      <li><b>${M.kommuner.length} kommuner</b> med egne ordførere vil ha penger. Hver vår forhandler du med KS, og midt i perioden er det kommunevalg.</li>
      <li>Til slutt dømmer historiebøkene deg: ble landet faktisk bedre?</li>
    </ul>
    <div class="skjema"><label for="parti-valg">Ditt parti</label>
      <select id="parti-valg">${PARTIER.map((p) => `<option>${esc(p)}</option>`).join('')}</select></div>
    <p class="noyt" style="font-size:13px">Versjon 0.3. Partiet er foreløpig bare et navn. Tallene er grovt kalibrert og vil bli justert.</p>
    <button class="hoved" type="button" data-start>Bli statsminister</button>`);
}

function visMeny() {
  aapneArk(`
    <div class="ark-topp"><h2>Meny</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>Spillet lagres automatisk i denne nettleseren.</p>
    <button class="sekundaer" type="button" data-bekreft-nytt>Start ny periode</button>
    <div id="bekreft" hidden class="banner">Sikker? Nåværende spill blir slettet.
      <div style="display:flex;gap:8px;margin-top:8px"><button class="hoved" type="button" data-nytt>Ja, start på nytt</button><button class="sekundaer" type="button" data-lukk>Avbryt</button></div></div>`);
}

let toastTid;
function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toastTid);
  toastTid = setTimeout(() => (el.hidden = true), 2600);
}

// ---------- Hendelser ----------

function bindHendelser() {
  document.querySelector('.faner').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fane]');
    if (!b) return;
    fane = b.dataset.fane;
    tegn();
    window.scrollTo(0, 0);
  });

  $('#innhold').addEventListener('click', (e) => {
    const sak = e.target.closest('button[data-sak]');
    if (sak) return visSak(sak.dataset.sak);
    const kom = e.target.closest('[data-kommune]');
    if (kom) return visKommune(kom.dataset.kommune);
    const ks = e.target.closest('[data-ks]');
    if (ks) { ksUtkast.mrd = Math.min(12, Math.max(0, ksUtkast.mrd + +ks.dataset.ks)); return tegnKommuner(); }
    if (e.target.closest('#ks-legg')) {
      const r = trekk({ t: 'ksTilbud', mrd: ksUtkast.mrd, oremerket: ksUtkast.oremerket || null });
      if (r?.feil) return;
      toast(r.enighet ? `Enighet med KS: ${Math.round(r.andelJa * 100)} % sa ja.` : `Brudd med KS. Bare ${Math.round(r.andelJa * 100)} % sa ja.`);
      return tegn();
    }
    const hus = e.target.closest('[data-hus]');
    if (hus) return visHusholdning(hus.dataset.hus);
    const tall = e.target.closest('[data-spor]');
    if (tall) { spor = [tall.dataset.spor]; return visSpor(); }
    if (e.target.id === 'vismer') { visMer = !visMer; return tegnLandet(); }
    if (e.target.id === 'nullstill') { trekk({ t: 'nullstill' }); return tegn(); }
    const trinn = e.target.closest('[data-trinn]');
    if (trinn) { trekk({ t: 'reformTrinn', id: trinn.dataset.trinn, d: +trinn.dataset.d }); return tegnStorting(); }
    const avt = e.target.closest('[data-avtale]');
    if (avt) {
      const t = avt.dataset.type === 'budsjett' ? 'budsjettAvtale' : 'reformAvtale';
      if (trekk({ t, parti: avt.dataset.avtale })?.feil) return;
      return tegn();
    }
    if (e.target.closest('#forkast')) { trekk({ t: 'forkast' }); return tegnStorting(); }
    if (e.target.closest('#leggfrem')) {
      const r = trekk({ t: 'leggFrem' });
      if (r.feil) return;
      tegn(); return visAvstemning(r);
    }
  });

  // Under dragning oppdateres bare teksten; hele budsjettet tegnes på nytt når glidebryteren slippes.
  $('#innhold').addEventListener('input', (e) => {
    const id = e.target.dataset.spak;
    if (!id) return;
    const o = document.getElementById('o-' + id);
    o.textContent = spakTekst(M.spakMap[id], +e.target.value);
    o.classList.add('endret');
  });
  $('#innhold').addEventListener('change', (e) => {
    if (e.target.id === 'oremerk') { ksUtkast.oremerket = e.target.value; return tegnKommuner(); }
    const id = e.target.dataset.spak;
    if (!id) return;
    trekk({ t: 'spak', id, verdi: +e.target.value });
    tegnBudsjett();
    document.getElementById('s-' + id)?.focus();
  });

  $('#avslutt').addEventListener('click', () => {
    if (S.ferdig) return visValg();
    const rapport = trekk({ t: 'simuler' });
    tegn();
    visAvis(rapport);
  });

  $('#meny').addEventListener('click', visMeny);

  $('#ark').addEventListener('click', (e) => {
    const t = e.target;
    if (t === $('#ark')) return S ? lukkArk() : undefined;
    if (t.closest('[data-lukk]')) return lukkArk();
    const sp = t.closest('[data-spor]');
    if (sp) {
      const i = spor.indexOf(sp.dataset.spor);
      spor = i >= 0 ? spor.slice(0, i + 1) : spor.concat(sp.dataset.spor);
      return visSpor();
    }
    const til = t.closest('[data-spor-til]');
    if (til) { spor = spor.slice(0, +til.dataset.sporTil + 1); return visSpor(); }
    const apne = t.closest('[data-apne-sak]');
    if (apne) return visSak(apne.dataset.apneSak);
    const gaa = t.closest('[data-gaa]');
    if (gaa) { fane = gaa.dataset.gaa; lukkArk(); tegn(); window.scrollTo(0, 0); return; }
    const velg = t.closest('[data-velg]');
    if (velg) {
      if (trekk({ t: 'velg', sak: velg.dataset.sak, valg: velg.dataset.velg })?.feil) return;
      lukkArk(); tegn();
      return;
    }
    const angre = t.closest('[data-angre]');
    if (angre) { trekk({ t: 'angre', sak: angre.dataset.angre }); lukkArk(); tegn(); return; }
    if (t.closest('[data-videre]')) { if (S.ferdig) visValg(); else lukkArk(); return; }
    if (t.closest('[data-bekreft-nytt]')) { $('#bekreft').hidden = false; return; }
    if (t.closest('[data-nytt]')) { visStart(); return; }
    if (t.closest('[data-start]')) {
      S = motor.nyttSpill(M, { parti: $('#parti-valg').value });
      fane = 'innboks';
      lagre(); lukkArk(); tegn();
    }
  });
  $('#ark').addEventListener('cancel', (e) => { if (!S) e.preventDefault(); });
}

start();
