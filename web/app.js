// PriMi – brukergrensesnitt. All spillogikk ligger i motor.js.
import * as motor from './motor.js?v=dev';
import { regnHusholdning, sitat, stemmeTekst, ansiktFor } from './husholdninger.js?v=dev';
import { lovligNa } from './runde.js?v=dev';
import * as fler from './flerspiller.js?v=dev';

const LAGRING = 'primi-lagring-v1';
const LAGRING_DAGENS = 'primi-dagens-v1';
const PARTIER = ['Arbeiderpartiet', 'Høyre', 'Fremskrittspartiet', 'Senterpartiet', 'SV', 'Rødt', 'Venstre', 'KrF', 'MDG'];
const HEAT = ['🕯️', '🕯️', '⚠️', '🔥'];

let M, S, R = { statsrader: [], avsendere: {} }, H = { husholdninger: [], sitater: {} };
let fane = 'uka';
let visMer = false;
let spor = [];
let demo = false;
let data = null;
const modeller = {};
// Flerspiller: { kode, token, st (siste svar fra serveren), oppsett, trekk (bekreftet av serveren), lokale (sendt, ikke bekreftet) }.
let mp = null;

// Modellen avhenger av om alle landets kommuner er med. Den kompileres første gang den trengs.
function modellFor(alle) {
  const k = alle ? 'alle' : 'standard';
  return (modeller[k] ||= motor.kompiler(data.kart, data.kal, { ...data.innhold, alleKommuner: !!alle }));
}
const rolle = () => mp?.st?.meg?.rolle || { rolle: 'statsminister' };
const erPM = () => rolle().rolle === 'statsminister';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = (v, d = 0) => v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d });
const mrd = (v) => `${nb(v, Math.abs(v) < 10 ? 1 : 0)} mrd.`;
const navn = (id) => M.kart.variabler[M.idx[id]]?.navn ?? id;

// ---------- Oppstart og lagring ----------

async function start() {
  try {
    const [kart, kal, faste, tilfeldige, regjering, stortinget, husholdninger, kommuner, kommunerAlle, scenarier, aktuelt] = await Promise.all(
      ['modell/arsakskart.json', 'modell/kalibrering.json', 'innhold/saker.json', 'innhold/saker-tilfeldige.json', 'innhold/regjering.json', 'innhold/stortinget.json', 'innhold/husholdninger.json', 'innhold/kommuner.json', 'innhold/kommuner-alle.json', 'innhold/scenarier.json', 'innhold/aktuelt.json'].map((u) =>
        fetch(u + '?v=dev').then((r) => { if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); })),
    );
    data = { kart, kal, innhold: { saker: [...faste.saker, ...tilfeldige.saker], stortinget, kommuner, kommunerAlle, scenarier, aktuelt } };
    M = modellFor(false);
    R = regjering;
    H = husholdninger;
  } catch (e) {
    $('#laster').textContent = 'Klarte ikke å laste spilldata: ' + e.message;
    return;
  }
  $('#laster').hidden = true;
  $('#app').hidden = false;
  bindHendelser();
  // En invitasjonslenke ser slik ut: …/#spill=KODE
  const invitasjon = location.hash.match(/^#spill=([A-Za-z0-9]{6})$/);
  if (invitasjon) return aapneFlerspill(invitasjon[1].toUpperCase());
  if (location.hash === '#dagens') return startDagens();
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
  const fra = S.uke?.sted;
  const r = mp ? flerTrekk(tr) : motor.utfor(M, S, tr);
  if (mp) return r;
  if (r?.feil) toast(r.feil); else lagre();
  // Handlingen skjedde et annet sted, så statsministeren reiste dit først.
  if (!r?.feil && S.uke && S.uke.sted !== fra && tr.t !== 'reis') toast(`Du dro til ${motor.stedet(M, S.uke.sted).kort} (${motor.varighet(motor.reisetid(M, fra, S.uke.sted))}).`);
  return r;
}

function lagre() {
  if (demo || mp) return;
  try {
    if (S.dagens) localStorage.setItem(LAGRING_DAGENS, JSON.stringify({ S, svar: dagensSvar }));
    else localStorage.setItem(LAGRING, JSON.stringify(S));
  } catch { /* privat modus: spillet virker, men lagres ikke */ }
}
function hent() {
  try {
    const t = localStorage.getItem(LAGRING);
    const s = t && JSON.parse(t);
    if (!s || s.versjon !== motor.VERSJON) return null;
    M = modellFor(s.alleKommuner);
    return motor.migrer(M, s);
  } catch { return null; }
}

// ---------- Tegning ----------

function tegn() {
  if (!S) return;
  tegnTopp();
  const r = rolle().rolle;
  const forste = { statsminister: ['📥', 'Innboks', tegnInnboks], opposisjon: ['🗳️', 'Partiet', tegnParti], ordforer: ['🏠', 'Kommunen', tegnKommunen] }[r];
  $('#fane1-ikon').textContent = forste[0];
  $('#fane1-navn').textContent = forste[1];
  // Uka (kartet og klokka) er statsministerens. De andre rollene har ikke klokke.
  $('#fane-uka').hidden = r !== 'statsminister';
  if (fane === 'uka' && r !== 'statsminister') fane = 'innboks';
  // Fra de andre fanene kommer du rett tilbake til brettet.
  $('#til-brettet').hidden = fane === 'uka' || r !== 'statsminister';
  $('#innhold').classList.toggle('bred', fane === 'uka');
  ({ uka: tegnUka, innboks: forste[2], landet: tegnLandet, budsjett: tegnBudsjett, storting: tegnStorting, kommuner: tegnKommuner, logg: tegnArkiv })[fane]();
  document.querySelectorAll('.faner button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.fane === fane));
  document.querySelectorAll('.faner button[aria-current]').forEach((b) => b.setAttribute('aria-current', 'page'));
}

function tegnTopp() {
  if (mp) return tegnToppFler();
  $('#avslutt').textContent = S.ferdig ? sluttTekst() : 'Avslutt uka →';
  const ko = motor.koSummer(M, S);
  $('#kvartal').textContent = motor.kvartalEtikett(M, S.kvartal);
  const sc = M.scenarioMap[S.scenario];
  $('#parti').textContent = `${S.dagens ? '🗓️ Dagens · ' : ''}${S.parti}${sc ? ` · ${sc.ikon} ${sc.navn}` : ''} · kvartal ${Math.min(S.kvartal + 1, motor.kvartaler(M, S))} av ${motor.kvartaler(M, S)}`;
  const opp = S.sisteVis.oppslutning;
  const brukt = motor.tidBrukt(M, S);
  $('#nokkel').innerHTML = `
    <div><b>${nb(opp, 1)} %</b><span>Oppslutning</span></div>
    <div><b>${S.kapital - ko.kapital}</b><span>Kapital</span></div>
    <div><b class="${brukt > M.kal.uke.normal ? 'helg' : ''}">${esc(klokkeKort(brukt).split(' ')[1])}</b><span>${esc(klokkeKort(brukt).split(' ')[0])} · ${esc(motor.stedet(M, S.uke.sted).kort)}</span></div>
    <div><b>${nb(S.penger.fond / 1000, 1)}k</b><span>Fond, mrd.</span></div>`;
  $('#ko-tekst').textContent = ukeTekst();
  const synlige = S.aktive.filter((a) => a.parkertTil === undefined && !S.ko.some((h) => h.sak === a.id)).length;
  $('#merke').textContent = synlige || '';
  $('#merke-ks').textContent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S) ? 'KS' : '';
}

function avsender(sakId) {
  const kid = M.saker[sakId].kommuneId;
  if (kid) {
    const st = S.kommuner[kid];
    return { navn: ordforerNavn(kid), tittel: `Ordfører i ${M.kommuneMap[kid].navn} (${partiKort(st.parti)})`, farge: partiFarge(st.parti) };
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
      <span class="tittel">${sak.dato ? '<span class="brikke aktuelt">📰 aktuelt</span> ' : ''}${esc(sak.tittel)}${a.tilbake ? ' <span class="brikke">tilbake</span>' : ''}${a.alder === 0 && !a.tilbake && S.kvartal > 0 ? ' <span class="brikke ny">ny</span>' : ''}</span>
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

// ---------- Uka ----------
// Brettet med stedene og klokka. Å trykke på et bygg går dit. Handlinger andre steder tar deg dit automatisk.

const klokkeKort = (min) => motor.klokke(M, min).replace(/^(\S{3})\S*/, '$1');
function ukeTekst() {
  const brukt = motor.tidBrukt(M, S), U = M.kal.uke;
  const igjen = U.normal - brukt;
  const egne = S.ko.filter((h) => !h.valg.startsWith('del:')).length;
  const del = S.ko.length - egne;
  const tid = igjen >= 0 ? `${motor.varighet(igjen)} igjen av uka` : `Helgejobbing: ${motor.varighet(-igjen)}`;
  return `${tid}${egne || del ? ` · ${egne} ${egne === 1 ? 'sak' : 'saker'} tatt${del ? `, ${del} delegert` : ''}` : ''}`;
}

// Hva verten på hvert sted sier, og hva du kan gjøre der.
function stedHandlinger(s) {
  const U = M.kal.uke, g = S.uke.gjort, brukt = motor.tidBrukt(M, S);
  const knapp = (t, tekst, tid, ekstra = '') => `<button class="handling" type="button" data-uke="${t}"><span>${tekst}</span><span class="tid">⏱ ${motor.varighet(tid)}${ekstra}</span></button>`;
  const apne = (f, tekst) => `<button class="handling apne" type="button" data-til-fane="${f}"><span>${tekst}</span><span class="tid">→</span></button>`;
  if (s.id === 'kontoret') {
    const venter = S.aktive.filter((a) => a.parkertTil === undefined && !S.ko.some((h) => h.sak === a.id));
    const brenner = venter.filter((a) => a.heat >= 3).length;
    return { replikk: venter.length ? `${venter.length} ${venter.length === 1 ? 'sak venter' : 'saker venter'}${brenner ? `, og ${brenner} brenner` : ''}. Hva tar du selv?` : 'Innboksen er tom. Det har aldri skjedd før!',
      knapper: apne('innboks', '📥 Åpne innboksen') };
  }
  if (s.id === 'stortinget') {
    const fram = brukt + motor.reisetid(M, S.uke.sted, 'stortinget');
    if (g.sporretime) return { replikk: 'Godt svart i spørretimen! Reformer og avtaler finner du i salen.', knapper: apne('storting', '🏛️ Reformer og avtaler') };
    if (fram > U.sporretimeStart) return { replikk: 'Spørretimen var onsdag klokka ti. Opposisjonen la godt merke til at du ikke kom.', knapper: apne('storting', '🏛️ Reformer og avtaler') };
    return { replikk: 'Spørretimen er onsdag klokka ti. Kommer du tidlig, må du vente.',
      knapper: knapp('sporretime', 'Møt i spørretimen', U.tid.sporretime, fram < U.sporretimeStart ? ' · venter til ons 10' : '') + apne('storting', '🏛️ Reformer og avtaler') };
  }
  if (s.id === 'finans') {
    return motor.erBudsjettKvartal(M, S)
      ? { replikk: `Budsjettet er åpent. Hver post du endrer, tar ${motor.varighet(U.tid.budsjettpost)} å regne på.`, knapper: apne('budsjett', '💰 Åpne budsjettet') }
      : { replikk: 'Budsjettet er låst. Kom tilbake til vår- eller høstbudsjettet.', knapper: '' };
  }
  if (s.id === 'ks') {
    return motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S)
      ? { replikk: `Kommunene venter på tilbudet ditt. Forhandlingene tar ${motor.varighet(U.tid.ks)}.`, knapper: apne('kommuner', '🏘️ Til forhandlingene') }
      : { replikk: 'Ingen forhandlinger nå. Vi ses til våren!', knapper: '' };
  }
  if (s.id === 'partiet') {
    return g.partiet ? { replikk: 'Takk for møtet! Grasrota er fornøyd en stund.', knapper: '' }
      : { replikk: 'Grasrota vil se deg. Et møte gir ro i partiet og 1 politisk kapital.', knapper: knapp('partiet', 'Hold partimøte', U.tid.partiet) };
  }
  if (s.id === 'medier') {
    return g.intervju ? { replikk: 'Takk for sist! Du er velkommen tilbake neste uke.', knapper: '' }
      : { replikk: 'Vi har plass i Dagsrevyen i kveld. Tør du?', knapper: knapp('intervju', 'Stille i Dagsrevyen', U.tid.intervju) };
  }
  if (s.id === 'landet') {
    const liste = M.kommuner.filter(synligKommune).map((k) => ({ k, st: S.kommuner[k.id] }))
      .filter((x) => x.k.id !== 'oslo' && !S.uke.besokt.includes(x.k.id)).sort((a, b) => b.st.misnoye - a.st.misnoye);
    const besokt = S.uke.besokt.map((id) => M.kommuneMap[id].navn);
    return { replikk: `${besokt.length ? `Fint i ${esc(besokt.join(' og '))}! ` : ''}Hvor skal vi fly? De mest misfornøyde kommunene står øverst.`,
      knapper: `<select id="besok-kommune" class="besok-valg" aria-label="Kommune">${liste.map((x) => `<option value="${x.k.id}">${esc(x.k.navn)} · ${esc(misnoyeTekst(x.st.misnoye))}</option>`).join('')}</select>
        ${knapp('besok', 'Besøk kommunen', U.tid.besok)}` };
  }
  return { replikk: '', knapper: '' };
}

// Brettet: byggene står langs en vei rundt brettet, og klokka midt på viser uka.
// Veien er et avrundet rektangel (x 76–284, y 82–338, hjørner med radius 36). «plass» i kalibreringen er avstanden
// langs veien fra øverst til venstre, med klokka. Brikka og klokka går fra det brettet viste sist, til spillets tilstand.
const VEI = { x0: 76, x1: 284, y0: 82, y1: 338, r: 36 };
const URET = { x: 180, y: 196, r: 60 };
let brettVist = null, brettAnim = 0;

function veiLengde() { const { x0, x1, y0, y1, r } = VEI; return 2 * (x1 - x0 - 2 * r) + 2 * (y1 - y0 - 2 * r) + 2 * Math.PI * r; }
// Punktet på veien en avstand inn, og retningen ut fra brettet der.
function veiPunkt(d) {
  const { x0, x1, y0, y1, r } = VEI, L = veiLengde(), bue = (Math.PI * r) / 2;
  const b = x1 - x0 - 2 * r, h = y1 - y0 - 2 * r;
  d = ((d % L) + L) % L;
  const deler = [
    [b, (t) => ({ x: x0 + r + t, y: y0, nx: 0, ny: -1 })],
    [bue, (t) => hjorne(x1 - r, y0 + r, -Math.PI / 2 + t / r)],
    [h, (t) => ({ x: x1, y: y0 + r + t, nx: 1, ny: 0 })],
    [bue, (t) => hjorne(x1 - r, y1 - r, t / r)],
    [b, (t) => ({ x: x1 - r - t, y: y1, nx: 0, ny: 1 })],
    [bue, (t) => hjorne(x0 + r, y1 - r, Math.PI / 2 + t / r)],
    [h, (t) => ({ x: x0, y: y1 - r - t, nx: -1, ny: 0 })],
    [bue, (t) => hjorne(x0 + r, y0 + r, Math.PI + t / r)],
  ];
  for (const [len, f] of deler) { if (d <= len) return f(d); d -= len; }
  return deler[0][1](0);
}
function hjorne(cx, cy, v) { return { x: cx + VEI.r * Math.cos(v), y: cy + VEI.r * Math.sin(v), nx: Math.cos(v), ny: Math.sin(v) }; }

// Uret: uka rundt skiva, fra toppen og med klokka.
const urVinkel = (min) => (Math.min(min, M.kal.uke.maks) / M.kal.uke.maks) * 2 * Math.PI;
const urPunkt = (r, v) => [+(URET.x + r * Math.sin(v)).toFixed(2), +(URET.y - r * Math.cos(v)).toFixed(2)];
function urBue(r0, r1, v0, v1) {
  const stor = v1 - v0 > Math.PI ? 1 : 0;
  const [a, b] = urPunkt(r1, v0), [c, d] = urPunkt(r1, v1), [e, f] = urPunkt(r0, v1), [g, h] = urPunkt(r0, v0);
  return `M${a} ${b} A${r1} ${r1} 0 ${stor} 1 ${c} ${d} L${e} ${f} A${r0} ${r0} 0 ${stor} 0 ${g} ${h} Z`;
}

function tegnUka() {
  const U = M.kal.uke, brukt = motor.tidBrukt(M, S), her = motor.stedet(M, S.uke.sted);
  const mal = { plass: her.plass, min: brukt };
  // Ny uke eller nytt spill: ingen gåtur fra forrige uke.
  if (!brettVist || brukt < brettVist.min - 600) brettVist = { ...mal };
  const L = veiLengde(), vei = `M${VEI.x0 + VEI.r} ${VEI.y0} H${VEI.x1 - VEI.r} A${VEI.r} ${VEI.r} 0 0 1 ${VEI.x1} ${VEI.y0 + VEI.r} V${VEI.y1 - VEI.r} A${VEI.r} ${VEI.r} 0 0 1 ${VEI.x1 - VEI.r} ${VEI.y1} H${VEI.x0 + VEI.r} A${VEI.r} ${VEI.r} 0 0 1 ${VEI.x0} ${VEI.y1 - VEI.r} V${VEI.y0 + VEI.r} A${VEI.r} ${VEI.r} 0 0 1 ${VEI.x0 + VEI.r} ${VEI.y0} Z`;
  const dager = U.dager.map((d, i) => {
    const v0 = urVinkel(i * U.dagLengde), v1 = urVinkel((i + 1) * U.dagLengde), [x, y] = urPunkt(URET.r - 9, (v0 + v1) / 2);
    return `<path d="${urBue(URET.r - 18, URET.r, v0, v1)}" class="${i >= U.normal / U.dagLengde ? 'ur-helg' : i % 2 ? 'ur-dag2' : 'ur-dag'}"/>
      <text x="${x}" y="${y + 3.5}" class="ur-tekst">${esc(d.slice(0, 2))}</text>`;
  }).join('');
  const [sx, sy] = urPunkt(URET.r + 12, urVinkel(U.sporretimeStart));
  const bygg = U.steder.map((s) => {
    const p = veiPunkt(s.plass);
    return `<g class="bygg${s.id === her.id ? ' her' : ''}" data-reis="${s.id}" transform="translate(${(p.x + p.nx * 40).toFixed(1)} ${(p.y + p.ny * 40).toFixed(1)})" role="button" aria-label="${esc(s.navn)}">
      <rect x="-27" y="-14" width="54" height="36" rx="4" class="vegg"/>
      <path d="M-31 -12 L0 -32 L31 -12 Z" fill="${s.farge}" class="tak"/>
      <text y="5" font-size="15" text-anchor="middle">${s.ikon}</text>
      <text y="18" class="bygg-navn">${esc(s.kort)}</text></g>`;
  }).join('');
  const sp = stedHandlinger(her);
  $('#innhold').innerHTML = `
    <div class="uka-oppsett">
    <div class="uka-side">
    <section class="inne${brettVist.plass !== mal.plass ? ' underveis' : ''}" id="inne">
      <div class="skilt" style="background:${her.farge}">${her.ikon} ${esc(her.navn)}<span>Du er her</span></div>
      <div class="vert"><div class="vert-ansikt" style="background:color-mix(in srgb, ${her.farge} 22%, var(--flate))">${her.vert.ansikt}</div>
        <p class="boble"><b>${esc(her.vert.navn)}, ${esc(her.vert.rolle)}</b>${sp.replikk}</p></div>
      ${sp.knapper ? `<div class="handlinger">${sp.knapper}</div>` : ''}
    </section>
    <p class="hjelp">Trykk på et bygg for å gå dit. Arbeidsuka er mandag til fredag, 08–18. Gjør du noe et annet sted, går du dit først. Jobber du i helgen, sliter det på regjeringen.</p>
    </div>
    <svg class="brett" viewBox="0 0 360 420" aria-label="Brettet">
      <rect x="2" y="2" width="356" height="416" rx="28" class="gress"/>
      <path d="${vei}" class="vei-kant"/><path d="${vei}" class="vei"/><path d="${vei}" class="vei-strek"/>
      ${[[104, 112], [256, 112], [98, 250], [262, 250]].map(([x, y]) => `<text x="${x}" y="${y}" font-size="16" text-anchor="middle">🌳</text>`).join('')}
      <circle cx="${URET.x}" cy="${URET.y}" r="${URET.r + 6}" class="ur-skive"/>
      ${dager}
      <path id="ur-brukt" class="ur-brukt"/>
      <text x="${sx}" y="${sy + 4}" font-size="11" text-anchor="middle">🏛️</text>
      <line id="ur-viser" x1="${URET.x}" y1="${URET.y}" class="ur-viser"/>
      <circle cx="${URET.x}" cy="${URET.y}" r="26" class="ur-midt"/>
      <text id="ur-dag" x="${URET.x}" y="${URET.y - 8}" class="ur-dagnavn"></text>
      <text id="ur-tid" x="${URET.x}" y="${URET.y + 12}" class="ur-tid"></text>
      <circle cx="${URET.x}" cy="${URET.y}" r="3.5" class="ur-nav"/>
      <text id="ur-igjen" x="${URET.x}" y="290" class="ur-igjen"></text>
      <text x="${URET.x}" y="307" class="ur-under">${esc(sporretimeTekst())}</text>
      ${bygg}
      <g id="brikke"><ellipse cx="0" cy="9" rx="10" ry="3.5" class="brikke-skygge"/><circle r="11" class="brikke-pm"/><text y="3.5" class="brikke-tekst">PM</text></g>
    </svg>
    </div>`;
  vis(brettVist);
  // Gå langs veien (korteste vei) mens klokka går. Brikka hopper litt for hvert skritt.
  cancelAnimationFrame(brettAnim);
  if (brettVist.plass === mal.plass && brettVist.min === mal.min) return;
  const fra = { ...brettVist };
  let d = (((mal.plass - fra.plass) % L) + L) % L;
  if (d > L / 2) d -= L;
  const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1800, 400 + Math.abs(d) * 2.4);
  const t0 = performance.now();
  const steg = (na) => {
    const t = Math.min(1, (na - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    brettVist = { plass: fra.plass + d * e, min: fra.min + (mal.min - fra.min) * e };
    vis(brettVist, Math.abs(Math.sin(t * Math.PI * Math.max(2, Math.abs(d) / 30))) * 4);
    if (t < 1) brettAnim = requestAnimationFrame(steg);
    else { brettVist = { ...mal }; $('#inne')?.classList.remove('underveis'); }
  };
  brettAnim = requestAnimationFrame(steg);
}

function sporretimeTekst() {
  const U = M.kal.uke;
  if (S.uke.gjort.sporretime) return '✓ Spørretimen er unnagjort';
  return motor.tidBrukt(M, S) > U.sporretimeStart ? '✗ Du rakk ikke spørretimen' : '🏛️ Spørretime onsdag kl. 10';
}

// Flytter brikka og stiller klokka på brettet uten å tegne alt på nytt.
function vis(v, hopp = 0) {
  const b = $('#brikke');
  if (!b) return;
  const p = veiPunkt(v.plass), U = M.kal.uke, min = Math.round(v.min);
  b.setAttribute('transform', `translate(${p.x.toFixed(1)} ${(p.y - hopp).toFixed(1)})`);
  const vk = urVinkel(min), [x, y] = urPunkt(URET.r - 2, vk);
  $('#ur-brukt').setAttribute('d', min > 0 ? urBue(URET.r - 18, URET.r, 0, Math.max(vk, 0.001)) : '');
  $('#ur-viser').setAttribute('x2', x); $('#ur-viser').setAttribute('y2', y);
  const [dag, tid] = motor.klokke(M, min).split(' ');
  $('#ur-dag').textContent = dag; $('#ur-tid').textContent = tid;
  const igjen = U.normal - min, ig = $('#ur-igjen');
  ig.textContent = igjen >= 0 ? `${motor.varighet(igjen)} igjen av uka` : `Helgejobbing! ${motor.varighet(-igjen)}`;
  ig.classList.toggle('helg', igjen < 0);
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
  const aapent = motor.erBudsjettKvartal(M, S) && erPM();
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
      : erPM() ? `Budsjettet er låst. Det kan endres om ${esc(neste)}.` : 'Budsjettet er statsministerens. Du kan følge med her og stemme over det under «Storting».'}</div>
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
    if (p.regjering) grunn = erPM() ? 'Ditt parti' : 'Regjeringspartiet';
    else if (p.egen) grunn = `Partilederen har bestemt seg${p.id === rolle().parti ? ' (deg)' : ''}`;
    else if (p.avtale) grunn = erPM() ? 'Har fått avtale med deg' : 'Har avtale med regjeringen';
    else if (p.grunn && Math.abs(p.grunn.b) > 0.1) grunn = `${p.grunn.b > 0 ? 'Liker' : 'Misliker'}: ${endringNavn(p.grunn.id, r.endringer[p.grunn.id])}`;
    else grunn = 'Ser ingen grunn til å hjelpe regjeringen';
    const knapp = erPM() && type !== 'ferdig' && !p.regjering && (p.stemme !== 'ja' || p.avtale)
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
  if (!erPM()) {
    $('#innhold').innerHTML = `${malingHtml()}${avstemningerHtml()}
      <div class="banner">Statsministeren lager forslagene. Partiene stemmer når kvartalet er over. Under «Partiet» setter du prisen for støtten din og kan fremme mistillit.</div>`;
    return;
  }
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
      ${S.reformAvtaler.map((id) => `<li class="noyt">Avtale: ${esc(motor.partier(M, S).find((p) => p.id === id).onske.tekst)}</li>`).join('')}</ul>
      <p>Statskassen: <b class="${mrdV >= 0 ? 'opp' : 'ned'}">${mrdV >= 0 ? '+' : '−'}${nb(Math.abs(mrdV), 1)} mrd. kr i året</b>, før folk og bedrifter reagerer.</p>
      ${tingPanel(r, 'reform')}
      <div class="knapper"><button class="hoved" type="button" id="leggfrem">Legg frem for Stortinget · ${motor.reformKost(S)} kapital, ${motor.varighet(M.kal.uke.tid.leggFrem)}</button>
      <button class="sekundaer" type="button" id="forkast">Forkast forslaget</button></div>
    </div>`;
  }
  const utsatt = motor.utsattAvstemning(M, S);
  $('#innhold').innerHTML = `
    ${malingHtml()}
    ${lofteHtml()}
    ${avstemningerHtml()}
    <div class="banner">Du leder en mindretallsregjering. Lag et forslag med én eller flere reformer, se hvordan partiene vil stemme, og kjøp støtte med avtaler. ${utsatt ? 'Partiene med spillere stemmer selv, og avstemningen skjer når kvartalet er over.' : 'Avstemningen skjer med en gang.'}</div>
    ${S.forslag ? '' : panel}
    <p class="seksjon-tittel">Reformer</p>
    <div class="reformer">${reformer.map(kort).join('')}</div>`;
}

function malingHtml() {
  const maling = motor.maling(M, S);
  const egen = rolle().parti;
  return `<p class="seksjon-tittel">Meningsmåling nå · hvis det var valg i dag</p>
    <div class="maling-bar" aria-hidden="true">${maling.map((p) => `<span style="width:${p.andel}%;background:${p.farge}"></span>`).join('')}</div>
    <div class="maling-liste">${maling.map((p) => `<span><i style="background:${p.farge}"></i>${esc(p.kort)} <b>${nb(p.andel, 1)}</b>${(erPM() && p.regjering) || p.id === egen ? ' <small class="noyt">deg</small>' : p.regjering ? ' <small class="noyt">regjering</small>' : ''}</span>`).join('')}</div>`;
}

function visAvstemning(r) {
  if (r.utsatt) return toast('Forslaget er lagt frem. Stortinget stemmer når kvartalet er over.');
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
    ${sak.dato ? `<p class="aktuelt-linje">📰 Aktuell sak · ${esc(datoTekst(sak.dato))}</p>` : ''}
    <p>${esc(sak.tekst)}</p>
    ${sak.utlop ? `<p class="frist">⏳ Hvis du ikke bestemmer deg, avgjøres saken av andre om ${Math.max(1, sak.utlop.kvartaler - a.alder)} kvartal.</p>` : ''}
    ${a.merknad ? `<p class="merknad">${esc(a.merknad)}</p>` : ''}
    <p class="seksjon-tittel">Ta saken selv · ${motor.varighet(motor.sakTid(M, S, { sak: id, valg: sak.valg[0].id }))} på kontoret</p>
    <div class="valgliste">${sak.valg.map((o) => `
      <button class="valg${valgt === o.id ? ' valgt' : ''}" type="button" data-velg="${o.id}" data-sak="${id}">
        <span class="bokstav">${o.id.toUpperCase()}</span><span class="tekst">${esc(o.tekst)}</span>
        <span class="besk">${esc(o.beskrivelse)}</span><span class="brikker">${brikker(o)}</span></button>`).join('')}</div>
    <p class="seksjon-tittel">Eller bli kvitt den · ${motor.varighet(M.kal.uke.tid.deleger)}</p>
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
      ${ksRader(r.kommuner).map((k) => `<div class="krad"><span class="prikk" style="background:${partiFarge(k.parti)}"></span>
        <span>${esc(k.navn)} <small class="noyt">${esc(partiKort(k.parti))}${k.parti === regj ? ', ditt parti' : ''}</small></span>
        <span class="noyt">krever ${nb(k.krav)}</span><span class="stemme ${k.ja ? 'ja' : 'nei'}">${k.ja ? 'Ja' : 'Nei'}</span></div>`).join('')}
      ${ksResten(r.kommuner)}
      ${r.allianser.map((a) => `<p class="noyt" style="font-size:13px">🤝 ${esc(a.navn)}: ${a.antall} kommuner stemmer samlet ${a.ja ? 'ja' : 'nei'}.</p>`).join('')}
    </div>
    <button class="hoved" type="button" id="ks-legg">Legg frem tilbudet · 1 kapital</button>
  </div>`;
}

// Med alle landets kommuner vises bare profilkommunene og de som har spiller. Resten finnes med søk.
const synligKommune = (k) => k.profil || mp?.st?.spillere.some((s) => s.plass.kommune === k.id);
const ksRader = (liste) => (liste.length > 20 ? liste.filter((k) => synligKommune(M.kommuneMap[k.id])) : liste);
function ksResten(liste) {
  const vist = ksRader(liste);
  if (vist.length === liste.length) return '';
  const andre = liste.filter((k) => !vist.includes(k));
  return `<p class="noyt" style="font-size:13px">Og ${andre.length} andre kommuner: ${andre.filter((k) => k.ja).length} sier ja, ${andre.filter((k) => !k.ja).length} sier nei.</p>`;
}
let kommuneSok = '';

function tegnKommuner() {
  const aapent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S) && erPM();
  const vaar = M.kal.kvartalNavn[M.kdata.ksKvartal ?? 1].toLowerCase();
  const status = S.ks.aar >= 0
    ? `Siste KS-forhandling: ${S.ks.enighet ? 'enighet' : 'brudd'} om ${nb(S.ks.mrd)} mrd. kr${S.ks.oremerket ? `, øremerket ${S.ks.oremerket === 'eldre' ? 'eldreomsorg' : 'skole'}` : ''}. `
    : '';
  $('#innhold').innerHTML = `
    ${aapent ? ksPanel() : `<div class="banner">${status}Neste KS-forhandling er om ${esc(vaar)}en. Kommunevalg ${esc(motor.kvartalEtikett(M, M.kdata.kommunevalgKvartal).toLowerCase())}.</div>`}
    <p class="seksjon-tittel">${M.kommuner.length} kommuner · trykk for detaljer</p>
    ${M.kommuner.length > 20 ? `<div class="skjema"><label for="k-sok">Finn kommune</label><input id="k-sok" type="search" placeholder="Skriv navn eller fylke" value="${esc(kommuneSok)}" autocomplete="off"></div>` : ''}
    <div class="kommuneliste" id="kommuneliste"></div>`;
  tegnKommuneliste();
}

function tegnKommuneliste() {
  const sok = kommuneSok.trim().toLowerCase();
  const liste = sok ? M.kommuner.filter((k) => k.navn.toLowerCase().includes(sok) || k.fylke?.toLowerCase().includes(sok)).slice(0, 40) : M.kommuner.filter(synligKommune);
  const kort = (k) => {
    const st = S.kommuner[k.id];
    return `<button class="kommune" type="button" data-kommune="${k.id}">
      <span class="k-topp"><b>${esc(k.navn)}</b><span class="noyt">${nb(k.innbyggere * 1000)} innb.</span></span>
      <span class="k-ordf">${ansikt({ navn: ordforerNavn(k.id), farge: partiFarge(st.parti) })}${esc(ordforerNavn(k.id))} <small class="noyt">${esc(partiKort(st.parti))}</small></span>
      <span class="k-tall">Økonomi <b class="${okonomiKlasse(st.okonomi)}">${okonomiTekst(st.okonomi)}</b> · eiendomsskatt <b>${st.eiendomsskatt} ‰</b>${st.robek ? ' <span class="brikke kost">ROBEK</span>' : ''}</span>
      <span class="k-humor">${misnoyeTekst(st.misnoye)}</span>
    </button>`;
  };
  $('#kommuneliste').innerHTML = liste.map(kort).join('') || '<p class="tom">Ingen kommune passer.</p>';
}

// Spilleren som er ordfører, ellers den oppdiktede ordføreren.
function ordforerNavn(id) {
  const sp = mp?.st?.spillere.find((s) => s.plass.kommune === id);
  return sp ? sp.navn : S.kommuner[id].ordforer;
}

function visKommune(id) {
  const k = M.kommuneMap[id], st = S.kommuner[id];
  aapneArk(`
    <div class="ark-topp"><div class="replikk">${ansikt({ navn: ordforerNavn(id), farge: partiFarge(st.parti) }, true)}<div><h2>${esc(k.navn)}</h2>
      <span>Ordfører ${esc(ordforerNavn(id))} (${esc(partiKort(st.parti))}) · ${esc(k.fylke)}</span></div></div>
      <button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    ${kommuneDetaljer(id)}`);
}

function kommuneDetaljer(id) {
  const k = M.kommuneMap[id], st = S.kommuner[id];
  const krav = motor.ksKrav(M, S).find((x) => x.id === id);
  const saker = S.aktive.filter((a) => M.saker[a.id].kommuneId === id && a.parkertTil === undefined);
  const rad = (t, v) => `<tr><td>${t}</td><td>${v}</td></tr>`;
  const spiller = mp?.st?.spillere.find((s) => s.plass.kommune === id);
  const pokaler = (S.aaretsKommune || []).filter((a) => a.id === id).map((a) => a.aar + 1);
  return `
    ${pokaler.length ? `<p class="banner aapent">🏆 Årets kommune ${pokaler.map((a) => `år ${a}`).join(' og ')}</p>` : ''}
    ${k.tekst ? `<p>${esc(k.tekst)}</p>` : ''}
    <table class="regnskap">
      ${rad('Innbyggere', nb(k.innbyggere * 1000))}
      ${rad('Kommuneøkonomi', `<b class="${okonomiKlasse(st.okonomi)}">${okonomiTekst(st.okonomi)}</b>${st.robek ? ' · på ROBEK-lista' : ''}`)}
      ${rad('Skole og omsorg', okonomiTekst(st.tjenester))}
      ${rad('Eiendomsskatt', `${st.eiendomsskatt} promille`)}
      ${rad('Holdning til regjeringen', misnoyeTekst(st.misnoye))}
      ${rad('Krav i KS-forhandlingene', `${nb(krav.krav)} mrd. kr`)}
    </table>
    ${k.prosjekt ? `<p class="notat">Ordføreren drømmer om ${esc(k.prosjekt.tekst)} til ${k.prosjekt.mrd < 1 ? `${nb(k.prosjekt.mrd * 1000)} mill.` : `${nb(k.prosjekt.mrd, 1)} mrd.`} kr. Og om at staten skal betale.</p>` : ''}
    ${ssbTabell(k)}
    ${saker.length ? `<p class="seksjon-tittel">Saker fra ${esc(k.navn)} i ${erPM() ? 'innboksen din' : 'statsministerens innboks'}</p>
      <div class="valgliste">${saker.map((a) => `<button class="valg" type="button" ${erPM() ? `data-apne-sak="${a.id}"` : 'disabled'}><span class="bokstav">${HEAT[Math.floor(a.heat)]}</span><span class="tekst">${esc(M.saker[a.id].tittel)}</span></button>`).join('')}</div>` : ''}
    <p class="noyt" style="font-size:13px">${spiller ? `Kommunen styres av ${esc(spiller.navn)}.` : 'Ordføreren styres av datamaskinen. I flerspiller kan en spiller ta over kommunen.'}${st.tapteValg !== undefined ? ' Ordføreren tapte kommunevalget og sitter som fungerende.' : ''}</p>`;
}

// Kommunens ekte regnskap fra SSB (KOSTRA). Sektorene er netto driftsutgifter.
const SEKTOR = { grunnskole: 'Grunnskole', barnehage: 'Barnehage', pleieOmsorg: 'Pleie og omsorg', helse: 'Helse', sosial: 'Sosialhjelp', barnevern: 'Barnevern', kultur: 'Kultur og idrett', administrasjon: 'Administrasjon' };
function ssbTabell(k) {
  const r = k.ssb;
  if (!r) return '';
  const L = M.ssb.landet;
  const mill = (v) => (v >= 1000 ? `${nb(v / 1000, 1)} mrd.` : `${nb(v, v < 10 ? 1 : 0)} mill.`);
  const krPer = (v, l) => `${nb(v)} kr <small class="noyt">(landet ${nb(l)})</small>`;
  const pst = (v, l) => `${nb(v, 1)} % <small class="noyt">(landet ${nb(l, 1)})</small>`;
  const sektorer = Object.entries(r.sektorer || {}).filter(([, v]) => v > 0);
  const maks = Math.max(...sektorer.map(([, v]) => v));
  return `<p class="seksjon-tittel">Kommuneregnskapet ${M.ssb.aar.regnskap} · ekte tall fra SSB</p>
    <table class="regnskap">
      <tr><td>Brutto driftsinntekter</td><td>${mill(r.driftsinntekter)} kr</td></tr>
      <tr><td>Frie inntekter per innbygger</td><td>${krPer(r.frieInntekterPerInnb, L.frieInntekterPerInnb)}</td></tr>
      <tr><td>Skatt per innbygger</td><td>${krPer(r.skattPerInnb, L.skattPerInnb)}</td></tr>
      <tr><td>Netto driftsresultat</td><td class="${r.nettoDriftsresultat >= 1.75 ? 'opp' : r.nettoDriftsresultat < 0 ? 'ned' : ''}">${pst(r.nettoDriftsresultat, L.nettoDriftsresultat)}</td></tr>
      <tr><td>Disposisjonsfond</td><td>${pst(r.disposisjonsfond, L.disposisjonsfond)}</td></tr>
      <tr><td>Netto lånegjeld per innbygger</td><td>${krPer(r.lanegjeldPerInnb, L.lanegjeldPerInnb)}</td></tr>
      <tr><td>Eiendomsskatt</td><td>${r.eiendomsskattMill > 0 ? `${mill(r.eiendomsskattMill)} kr${r.eiendomsskattBolig ? `, bolig ${nb(r.eiendomsskattBolig, 1)} ‰` : ', ikke på bolig'}` : 'Ingen'}</td></tr>
      <tr><td>Andel 67 år og eldre</td><td>${pst(r.andel67, L.andel67)}</td></tr>
      <tr><td>Sentralitet (1 = mest sentral)</td><td>${r.sentralitet}</td></tr>
    </table>
    ${sektorer.length ? `<p class="seksjon-tittel">Hva pengene går til (netto driftsutgifter)</p>
    <div class="sektorer">${sektorer.map(([id, v]) => `<div class="sektor"><span>${SEKTOR[id] || id}</span><span class="stolpe"><i style="width:${Math.round(v / maks * 100)}%"></i></span><b>${mill(v)}</b></div>`).join('')}</div>` : ''}
    <p class="noyt" style="font-size:12px">Kilde: SSB, KOSTRA-regnskap ${M.ssb.aar.regnskap} for kommunekonsernet og folketall 1.1.${M.ssb.aar.befolkning}. SSB publiserer ikke kommunebudsjettene, så dette er regnskapet. Tallene setter startpunktet. Resten avgjøres i spillet.</p>`;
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
    <button class="hoved" type="button" data-videre>${S.ferdig ? sluttTekst() : `Videre til ${esc(motor.kvartalEtikett(M, S.kvartal))} →`}</button>`);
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
  let egen = '';
  if (mp && rolle().rolle === 'opposisjon') {
    const p = v.partier.find((q) => q.id === rolle().parti);
    egen = `<div class="banner aapent"><b>${esc(p.navn)}: ${nb(p.andel, 1)} % og ${p.mandater} mandater.</b> ${v.nyRegjering === p.id ? 'Dere danner regjering. Gratulerer, statsminister!' : 'Dere blir i opposisjon.'}</div>`;
  } else if (mp && rolle().rolle === 'ordforer') {
    const st = S.kommuner[rolle().kommune];
    egen = `<div class="banner aapent"><b>${esc(M.kommuneMap[rolle().kommune].navn)}:</b> økonomien er ${okonomiTekst(st.okonomi).toLowerCase()}, og innbyggerne er ${misnoyeTekst(st.misnoye).slice(2).toLowerCase()}.${st.tapteValg !== undefined ? ' Du tapte kommunevalget, men satt som fungerende.' : ''}</div>`;
  }
  aapneArk(`
    <div class="ark-topp"><h2>Valgnatt</h2></div>
    ${egen}
    <p class="seksjon-tittel">Regjeringens oppslutning</p>
    <div class="stor-tall ${v.gjenvalgt ? 'opp' : 'ned'}">${nb(v.oppslutning, 1)} %</div>
    ${v.lofter.length ? `<p class="noyt" style="font-size:13px">Målingen: ${nb(v.maaling, 1)} %. Valgløftene: ${v.loftebonus >= 0 ? '+' : '−'}${nb(Math.abs(v.loftebonus), 1)} (${v.lofter.map((l) => `${l.holdt ? '✓' : '✗'} ${esc(l.tekst.toLowerCase())}`).join(', ')}).</p>` : ''}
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

let startScenario = 'tilfeldig';
function scenarioValg(valgt) {
  const kort = (id, ikon, navn, tekst) => `<button class="valg${valgt === id ? ' valgt' : ''}" type="button" data-scenario="${id}">
    <span class="bokstav">${ikon}</span><span class="tekst">${esc(navn)}</span><span class="besk">${esc(tekst)}</span></button>`;
  return `<p class="seksjon-tittel">Hvordan ser verden ut når du tar over?</p>
    <div class="valgliste">${kort('tilfeldig', '🎲', 'Tilfeldig', 'Du får vite det når du kommer inn på kontoret.')}
    ${M.scenarier.map((x) => kort(x.id, x.ikon, x.navn, x.tekst)).join('')}</div>`;
}

function visStart(kanAvbryte = false, parti = null) {
  aapneArk(`
    <div class="ark-topp"><h2>PriMi</h2>${kanAvbryte ? '<button class="lukk" type="button" data-lukk aria-label="Lukk">×</button>' : ''}</div>
    <p class="undertittel">Det er lett å styre et land. Helt til noen må betale regningen.</p>
    ${dagensKort()}
    <p class="seksjon-tittel">Eller en hel periode</p>
    <ul class="regler">
      <li>Du er statsminister i <b>16 kvartaler</b>. Deretter er det valg, og du trenger <b>${M.kal.valgTerskel} %</b>.</li>
      <li>Hvert kvartal spiller du <b>én arbeidsuke</b>. Saker, budsjett, Storting, medier og partiet skjer på hvert sitt sted, og det tar tid å reise mellom dem. Du rekker ikke alt.</li>
      <li>Spørretimen er <b>onsdag kl. 10</b>. Uteblir du, merker mediene det.</li>
      <li>Ignorerte saker vokser. 🕯️ ulmer, ⚠️ haster, 🔥 brenner.</li>
      <li>Du leder en <b>mindretallsregjering</b>. Budsjett og reformer må gjennom Stortinget, og du må forhandle med de andre partiene.</li>
      <li>Statsbudsjettet kan endres om våren og høsten. Reformer kan legges frem når som helst.</li>
      <li><b>Kommunene</b> har egne ordførere og vil ha penger. Hver vår forhandler du med KS, og midt i perioden er det kommunevalg.</li>
      <li>Partiet ditt gikk til valg på <b>to løfter</b>. Holder du dem, gir det velgere på valgdagen.</li>
      <li>Til slutt dømmer historiebøkene deg: ble landet faktisk bedre?</li>
    </ul>
    <div class="skjema"><label for="parti-valg">Ditt parti</label>
      <select id="parti-valg">${PARTIER.map((p) => `<option${p === parti ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
    ${scenarioValg(startScenario)}
    <label class="avkrysning"><input type="checkbox" id="alle-kommuner"> Alle landets ${data.innhold.kommunerAlle.kommuner.length} kommuner, med ekte regnskap fra SSB (ellers 13)</label>
    <p class="noyt" style="font-size:13px">Versjon 0.8. Tallene er grovt kalibrert og vil bli justert.</p>
    <button class="hoved" type="button" data-start>Bli statsminister</button>
    <button class="sekundaer" type="button" data-mp-ny>Spill med andre</button>`);
}

// Første kvartal: hva slags verden du arver, og hva du har lovet velgerne.
function visIntro() {
  const sc = M.scenarioMap[S.scenario];
  aapneArk(`
    <div class="ark-topp"><h2>${sc ? `${sc.ikon} ${esc(sc.navn)}` : 'Velkommen, statsminister'}</h2></div>
    ${sc ? `<p>${esc(sc.tekst)}</p>` : ''}
    ${erPM() ? `<p>Det er mandag morgen, og du er på kontoret. Innboksen har ${S.aktive.length} saker, og spørretimen er onsdag kl. 10. Uka har ${M.kal.uke.normal / 60} arbeidstimer.</p>` : ''}
    ${lofteHtml()}
    <button class="hoved" type="button" data-lukk>Til kontoret</button>`);
}

function lofteHtml() {
  const liste = motor.lofter(M, S);
  if (!liste.length) return '';
  const p = M.kal.loftePoeng;
  return `<p class="seksjon-tittel">Valgløftene ${esc(motor.regjeringsParti(M, S).kort)} gikk til valg på</p>
    <div class="lofter">${liste.map((l) => `<div class="lofte ${l.holdt ? 'holdt' : ''}"><span>${l.holdt ? '✓' : '○'}</span>
      <span><b>${esc(l.tekst)}</b><small class="noyt">${l.vis ? `${esc(M.visningMap[l.vis].navn)}: ${esc(l.fra)} da dere tok over, nå ${esc(l.na)}` : `${esc(M.spakMap[l.spak].navn)}: ${esc(spakTekst(M.spakMap[l.spak], +l.na))} vedtatt`}</small></span>
      <b class="${l.holdt ? 'opp' : 'noyt'}">${l.holdt ? 'Holdt' : 'Ikke ennå'}</b></div>`).join('')}</div>
    <p class="hjelp">Hvert holdt løfte gir ${nb(p, 1)} prosentpoeng på valgdagen. Hvert brutt løfte koster like mye.</p>`;
}

function visMeny() {
  if (mp) {
    const lenke = `${location.origin}${location.pathname}#spill=${mp.kode}`;
    return aapneArk(`
      <div class="ark-topp"><h2>Meny</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
      <p>Du spiller flerspill ${esc(mp.kode)} som ${esc(plassNavn(mp.st.meg.plass).replace(/^\S+/, (o) => o.toLowerCase()))}. Spillet lagres på serveren.</p>
      <p class="seksjon-tittel">Med i spillet</p>
      <ul class="spillerliste">${mp.st.spillere.map((s) => `<li><b>${esc(s.navn)}</b>${s.klar ? ' ✓' : ''}<span>${esc(plassNavn(s.plass))}</span></li>`).join('')}</ul>
      <div class="lenkeboks"><code>${esc(lenke)}</code><button class="sekundaer" type="button" data-del="${esc(lenke)}">Del lenken</button></div>
      ${varselHtml()}
      <button class="sekundaer" type="button" data-forlat>Tilbake til ditt eget spill</button>`);
  }
  if (S?.dagens) {
    return aapneArk(`
      <div class="ark-topp"><h2>Meny</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
      <p>Du spiller Dagens utfordring for ${esc(datoTekst(S.dagens.dato))}. Den lagres for seg, så det vanlige spillet ditt ligger urørt.</p>
      ${S.ferdig ? '<button class="hoved" type="button" data-dagens-resultat>Se resultatet</button>' : ''}
      <button class="sekundaer" type="button" data-dagens-forlat>Tilbake til ditt eget spill</button>`);
  }
  aapneArk(`
    <div class="ark-topp"><h2>Meny</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>Spillet lagres automatisk i denne nettleseren.</p>
    <button class="sekundaer" type="button" data-gaa="logg">📰 Arkivet: alle avisene</button>
    ${dagensKort()}
    <button class="sekundaer" type="button" data-mp-ny>Spill med andre</button>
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
    const reis = e.target.closest('[data-reis]');
    if (reis) { if (S.uke.sted !== reis.dataset.reis) trekk({ t: 'reis', til: reis.dataset.reis }); return tegn(); }
    const uke = e.target.closest('[data-uke]');
    if (uke) {
      const t = uke.dataset.uke;
      const r = trekk(t === 'besok' ? { t, kommune: $('#besok-kommune').value } : { t });
      if (!r?.feil) toast({ sporretime: 'Du svarte for deg i spørretimen.', intervju: 'Du stilte i Dagsrevyen.', partiet: 'Partiet er fornøyd. +1 kapital.', besok: 'Besøket ble godt mottatt.' }[t]);
      return tegn();
    }
    const tilFane = e.target.closest('[data-til-fane]');
    if (tilFane) { fane = tilFane.dataset.tilFane; tegn(); window.scrollTo(0, 0); return; }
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
    const stem = e.target.closest('[data-stem]');
    if (stem) { trekk({ t: 'stem', sak: stem.dataset.stem, stemme: stem.dataset.stemme }); return tegn(); }
    const utsp = e.target.closest('[data-utspill]');
    if (utsp) { if (!trekk({ t: 'utspill', tema: utsp.dataset.utspill })?.feil) toast('Utspillet er ute.'); return tegn(); }
    const kd = e.target.closest('[data-krav-d]');
    if (kd) { const sp = M.spakMap[kravUtkast.spak]; kravUtkast.d = Math.round((kravUtkast.d + +kd.dataset.kravD * sp.steg) / sp.steg) * sp.steg; return tegnParti(); }
    if (e.target.closest('#krav-sett')) { if (!trekk({ t: 'krav', spak: kravUtkast.spak, d: kravUtkast.d })?.feil) toast('Kravet er satt.'); return tegn(); }
    if (e.target.closest('#krav-standard')) { trekk({ t: 'krav', spak: null }); kravUtkast = null; return tegn(); }
    if (e.target.closest('#mistillit')) { if (!trekk({ t: 'mistillit' })?.feil) toast('Mistillitsforslaget er fremmet.'); return tegn(); }
    const es = e.target.closest('[data-eskatt]');
    if (es) { trekk({ t: 'eiendomsskatt', promille: S.kommuner[rolle().kommune].eiendomsskatt + +es.dataset.eskatt }); return tegn(); }
    if (e.target.closest('#lobby')) { if (!trekk({ t: 'lobby' })?.feil) toast('Lobbyistene er på vei.'); return tegn(); }
    const al = e.target.closest('[data-allianse]');
    if (al) { trekk({ t: 'allianse', allianse: al.dataset.allianse || null }); return tegn(); }
    const kk = e.target.closest('[data-kskrav]');
    if (kk) { const id = rolle().kommune; trekk({ t: 'kommuneKrav', mrd: motor.ksKrav(M, S).find((x) => x.id === id).krav + +kk.dataset.kskrav }); return tegn(); }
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
    if (e.target.id === 'k-sok') { kommuneSok = e.target.value; return tegnKommuneliste(); }
    const id = e.target.dataset.spak;
    if (!id) return;
    const o = document.getElementById('o-' + id);
    o.textContent = spakTekst(M.spakMap[id], +e.target.value);
    o.classList.add('endret');
  });
  $('#innhold').addEventListener('change', (e) => {
    if (e.target.id === 'oremerk') { ksUtkast.oremerket = e.target.value; return tegnKommuner(); }
    if (e.target.id === 'krav-spak') { kravUtkast = { spak: e.target.value, d: M.spakMap[e.target.value].steg }; return tegnParti(); }
    const id = e.target.dataset.spak;
    if (!id) return;
    trekk({ t: 'spak', id, verdi: +e.target.value });
    tegnBudsjett();
    document.getElementById('s-' + id)?.focus();
  });

  $('#til-brettet').addEventListener('click', () => { fane = 'uka'; tegn(); window.scrollTo(0, 0); });
  $('#avslutt').addEventListener('click', () => {
    if (S.ferdig) return slutt();
    if (mp) return klar();
    const rapport = trekk({ t: 'simuler' });
    tegn();
    visAvis(rapport);
  });

  $('#meny').addEventListener('click', visMeny);

  $('#ark').addEventListener('click', (e) => {
    const t = e.target;
    if (t === $('#ark')) return S ? lukkArk() : undefined;
    if (t.closest('[data-forlat],[data-del],[data-kopier],[data-varsel],[data-mp-ny],[data-mp-aapne],[data-mp-opprett],[data-mp-bli-med],[data-mp-start]')) return flerKlikk(t);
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
    if (t.closest('[data-videre]')) { if (S.ferdig) slutt(); else lukkArk(); return; }
    if (t.closest('[data-dagens]')) return startDagens();
    if (t.closest('[data-dagens-forlat]')) return forlatDagens();
    if (t.closest('[data-dagens-resultat]')) return visDagensResultat();
    if (t.closest('[data-dagens-send]')) return sendDagens();
    if (t.closest('[data-dagens-del]')) return delDagens();
    if (t.closest('[data-bekreft-nytt]')) { $('#bekreft').hidden = false; return; }
    if (t.closest('[data-nytt]')) { if (mp) return forlatFlerspill(); visStart(); return; }
    const scv = t.closest('[data-scenario]');
    if (scv) { startScenario = scv.dataset.scenario; const alle = $('#alle-kommuner').checked; visStart(false, $('#parti-valg').value); $('#alle-kommuner').checked = alle; return; }
    if (t.closest('[data-start]')) {
      M = modellFor($('#alle-kommuner').checked);
      S = motor.nyttSpill(M, { parti: $('#parti-valg').value, scenario: startScenario });
      fane = 'uka';
      lagre(); tegn();
      return visIntro();
    }
  });
  $('#ark').addEventListener('cancel', (e) => { if (!S) e.preventDefault(); });
  $('#ark').addEventListener('change', (e) => {
    if (e.target.id !== 'mp-plass' || !mp?.st?.meg || mp.st.spill.status !== 'lobby') return;
    iKo(async () => {
      const r = await fler.handling(mp.kode, mp.token, 'plass', { plass: lesPlass(e.target.value) });
      if (r.feil) toast(r.feil);
      e.target.blur();
      if (r.status) brukStatus(r.status);
    });
  });
  document.addEventListener('visibilitychange', () => { if (mp && document.visibilityState === 'visible') synk(); });
}

// ---------- Dagens utfordring ----------
// Samme spill for alle samme dag, ett år langt. Resultatet sendes til serveren, som spiller av trekkene og regner
// poengene selv, og svarer med hvordan de andre gjorde det. Spillet lagres for seg (LAGRING_DAGENS).

let dagensSvar = null;
const sluttTekst = () => (S.dagens ? 'Se dagens resultat →' : 'Til valgnatten →');
const slutt = () => (S.dagens ? visDagensResultat() : visValg());
const MANED = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
const datoTekst = (d) => `${+d.slice(8, 10)}. ${MANED[+d.slice(5, 7) - 1]}`;

// En tilfeldig id per nettleser, så serveren vet hvilket resultat som er ditt. Ikke noe mer.
function klientId() {
  try {
    let id = localStorage.getItem('primi-id');
    if (!id) { id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('primi-id', id); }
    return id;
  } catch { return 'anonym-' + Math.random().toString(36).slice(2, 12); }
}

function lesDagens() {
  try {
    const d = JSON.parse(localStorage.getItem(LAGRING_DAGENS));
    if (!d?.S?.dagens || d.S.dagens.dato !== motor.dagensDato() || d.S.versjon !== motor.VERSJON) return null;
    return { S: motor.migrer(M, d.S), svar: d.svar || null };
  } catch { return null; }
}

function dagensKort() {
  if (!M?.scenarier.length) return '';
  const o = motor.dagensOppsett(modellFor(false), motor.dagensDato());
  const sc = M.scenarioMap[o.scenario];
  const lagret = lesDagens();
  const status = lagret?.S.ferdig ? (lagret.svar?.meg ? ` · du fikk ${lagret.svar.meg.poeng} poeng` : ' · ferdig') : lagret ? ` · kvartal ${lagret.S.kvartal + 1} av 4` : '';
  return `<button class="dagens-kort" type="button" data-dagens>
    <span class="dagens-ikon">🗓️</span>
    <span><b>Dagens utfordring · ${esc(datoTekst(o.dagens.dato))}</b>
      <span>${sc ? `${sc.ikon} ${esc(sc.navn)} · ` : ''}${esc(o.parti)} · ett år${esc(status)}</span>
      <small>Samme spill for alle i dag. Etterpå ser du hva de andre valgte.</small></span></button>`;
}

function startDagens() {
  if (location.hash === '#dagens') history.replaceState(null, '', location.pathname);
  M = modellFor(false);
  const lagret = lesDagens();
  if (lagret) ({ S, svar: dagensSvar } = lagret);
  else { S = motor.nyttSpill(M, motor.dagensOppsett(M, motor.dagensDato())); dagensSvar = null; lagre(); }
  fane = 'uka';
  lukkArk(); tegn();
  if (S.ferdig) return visDagensResultat();
  if (!lagret) visDagensIntro();
}

function forlatDagens() {
  dagensSvar = null;
  S = hent();
  fane = 'uka';
  if (!S) { M = modellFor(false); S = null; return visStart(); }
  lukkArk(); tegn();
}

function visDagensIntro() {
  const sc = M.scenarioMap[S.scenario];
  const aktuelle = S.dagens.saker.filter((id) => M.saker[id]);
  aapneArk(`
    <div class="ark-topp"><h2>🗓️ Dagens utfordring</h2></div>
    <p class="undertittel">${esc(datoTekst(S.dagens.dato))} · ${esc(S.parti)}${sc ? ` · ${sc.ikon} ${esc(sc.navn)}` : ''}</p>
    <ul class="regler">
      <li>Alle som spiller i dag, får <b>samme land, samme parti og samme saker</b>.</li>
      <li>Du har <b>ett år</b>: fire kvartaler, to budsjetter og ett KS-oppgjør.</li>
      <li>Poengene er historiebøkenes dom (hvordan landet har det om 20 år) pluss velgerne (hvor mange flere som stemmer på dere enn om du ikke hadde gjort noe).</li>
      <li>Etterpå ser du hvordan du gjorde det mot de andre, og hva de valgte.</li>
    </ul>
    ${sc ? `<p>${esc(sc.tekst)}</p>` : ''}
    ${aktuelle.length ? `<p class="seksjon-tittel">📰 Aktuelt i innboksen</p><ul class="regler">${aktuelle.map((id) => `<li>${esc(M.saker[id].tittel)}</li>`).join('')}</ul>` : ''}
    ${lofteHtml()}
    <button class="hoved" type="button" data-lukk>Til kontoret</button>`);
}

function visDagensResultat() {
  const r = motor.dagensResultat(M, S);
  const sc = M.scenarioMap[S.scenario];
  const klasse = (v) => (v > 0 ? 'opp' : v < 0 ? 'ned' : 'noyt');
  const fortegn = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;
  aapneArk(`
    <div class="ark-topp"><h2>🗓️ Dagens resultat</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p class="undertittel">${esc(datoTekst(S.dagens.dato))} · ${esc(S.parti)}${sc ? ` · ${sc.ikon} ${esc(sc.navn)}` : ''}</p>
    <div class="stor-tall ${klasse(r.poeng)}">${fortegn(r.poeng)} poeng</div>
    <div class="sammenlign">
      <span>Historiebøkene<br><small class="noyt">landet om 20 år, mot å ikke gjøre noe</small></span><b class="${klasse(r.ettermale)}">${fortegn(r.ettermale)}</b><span></span>
      <span>Velgerne<br><small class="noyt">${nb(r.oppslutning, 1)} % mot ${nb(r.passivOppslutning, 1)} % uten å gjøre noe</small></span><b class="${klasse(r.velgere)}">${fortegn(r.velgere)}</b><span></span>
    </div>
    <div id="dagens-andre">${dagensAndreHtml()}</div>
    <button class="sekundaer" type="button" data-dagens-del>Del resultatet</button>
    <button class="sekundaer" type="button" data-dagens-forlat>Tilbake til ditt eget spill</button>`);
  // Hent ferske tall: flere kan ha spilt siden sist.
  if (dagensSvar) fler.hentDagens(S.dagens.dato, klientId()).then((st) => { if (!st.feil && S?.dagens) { dagensSvar = st; lagre(); oppdaterAndre(); } });
}

function oppdaterAndre() {
  const el = document.getElementById('dagens-andre');
  if (el) el.innerHTML = dagensAndreHtml();
}

let dagensFeil = null, dagensSender = false;
function dagensAndreHtml() {
  const st = dagensSvar;
  if (!st?.meg) {
    const navn = (() => { try { return localStorage.getItem('primi-navn') || ''; } catch { return ''; } })();
    return `<p class="seksjon-tittel">Hvordan gjorde de andre det?</p>
      <div class="skjema"><label for="dagens-navn">Navnet ditt på topplisten</label><input id="dagens-navn" maxlength="30" value="${esc(navn)}" placeholder="Anonym"></div>
      ${dagensFeil ? `<p class="ned">${esc(dagensFeil)}</p>` : ''}
      <button class="hoved" type="button" data-dagens-send ${dagensSender ? 'disabled' : ''}>${dagensSender ? 'Sender …' : 'Send inn og se de andre'}</button>`;
  }
  const m = st.meg;
  const andel = m.bedreEnn === null ? '' : ` Bedre enn ${Math.round(m.bedreEnn * 100)} % av de andre.`;
  const valgNavn = (sak, v) => (v === 'ignorert' ? 'Lot den ligge' : v === 'delegert' ? 'Delegerte' : M.saker[sak]?.valg.find((o) => o.id === v)?.tekst ?? v);
  const saker = (S.startSaker || []).filter((id) => st.valg[id]).map((id) => {
    const tall = st.valg[id];
    const sum = Object.values(tall).reduce((a, b) => a + b, 0);
    const rader = Object.entries(tall).sort((a, b) => b[1] - a[1]).map(([v, n]) => `<div class="fordeling${m.valg[id] === v ? ' min' : ''}">
      <span>${esc(valgNavn(id, v))}${m.valg[id] === v ? ' <small>(deg)</small>' : ''}</span><b>${Math.round(n / sum * 100)} %</b>
      <span class="vbar"><i style="width:${Math.round(n / sum * 100)}%"></i></span></div>`).join('');
    return `<div class="fordelinger"><b>${M.saker[id].dato ? '📰 ' : ''}${esc(M.saker[id].tittel)}</b>${rader}</div>`;
  }).join('');
  return `<p class="seksjon-tittel">Du mot de andre</p>
    <p><b>Nr. ${m.plass} av ${st.antall}.</b>${andel} Snittet i dag er ${st.snitt} poeng.</p>
    <ol class="toppliste">${st.topp.map((t) => `<li class="${t.meg ? 'min' : ''}"><span>${t.plass}.</span><span>${esc(t.navn)}</span><b>${t.poeng}</b></li>`).join('')}</ol>
    ${saker ? `<p class="seksjon-tittel">Hva valgte de andre?</p>${saker}` : ''}`;
}

async function sendDagens() {
  if (dagensSender || !S?.dagens) return;
  const navn = document.getElementById('dagens-navn')?.value.trim() || '';
  try { if (navn) localStorage.setItem('primi-navn', navn); } catch { /* privat modus */ }
  dagensSender = true; dagensFeil = null; oppdaterAndre();
  const st = await fler.sendDagens({ dato: S.dagens.dato, id: klientId(), navn, trekk: S.trekk });
  dagensSender = false;
  if (st.feil) dagensFeil = st.feil;
  else { dagensSvar = st; lagre(); }
  oppdaterAndre();
}

async function delDagens() {
  const r = motor.dagensResultat(M, S);
  const sc = M.scenarioMap[S.scenario];
  const m = dagensSvar?.meg;
  const tekst = `PriMi · Dagens utfordring ${datoTekst(S.dagens.dato)}\n${sc ? `${sc.ikon} ${sc.navn} · ` : ''}${S.parti}\n${r.poeng} poeng${m ? ` · nr. ${m.plass} av ${dagensSvar.antall}` : ''}`;
  const url = `${location.origin}${location.pathname}#dagens`;
  try {
    if (navigator.share) await navigator.share({ title: 'PriMi', text: tekst, url });
    else { await navigator.clipboard.writeText(`${tekst}\n${url}`); toast('Kopiert. Lim inn der du vil dele.'); }
  } catch { /* avbrutt */ }
}

// ---------- Flerspiller ----------
// Serveren holder fasiten. Nettleseren bygger samme tilstand fra frø og trekk med den samme motoren.
// Egne trekk vises med en gang og sendes til serveren. Kommer andres trekk imellom, bygges tilstanden på nytt.

const TEMA = { marked: 'Skatt og marked', klima: 'Klima', distrikt: 'Distriktene', orden: 'Lov og orden' };
const ROLLENAVN = { statsminister: 'Statsminister', opposisjon: 'Opposisjonsleder', ordforer: 'Ordfører' };
let nett = Promise.resolve();
let pollTid = null, klokkeTid = null;
let kravUtkast = null;

const iKo = (f) => (nett = nett.then(f, f));
const klokkeForskjell = () => (mp?.st ? mp.st.na - mp.mottatt : 0);

function plassNavn(plass, regj = mp?.st?.spill.regjering) {
  if (plass.kommune) return `Ordfører i ${M.kommuneMap[plass.kommune]?.navn ?? plass.kommune}`;
  const p = partiet(plass.parti);
  return `${p?.navn ?? plass.parti}${plass.parti === regj ? ' · statsminister' : ' · opposisjon'}`;
}

async function aapneFlerspill(kode) {
  const meg = fler.mineSpill()[kode];
  if (!meg) return visBliMed(kode);
  mp = { kode, token: meg.token, st: null, oppsett: null, trekk: [], lokale: [] };
  S = null;
  if (location.hash !== `#spill=${kode}`) history.replaceState(null, '', `#spill=${kode}`);
  aapneArk('<p>Henter spillet …</p>');
  await synk();
  clearInterval(pollTid);
  pollTid = setInterval(() => { if (document.visibilityState === 'visible') synk(); }, 6000);
  clearInterval(klokkeTid);
  klokkeTid = setInterval(() => { if (mp && S) tegnToppFler(); }, 15000);
}

function forlatFlerspill() {
  clearInterval(pollTid); clearInterval(klokkeTid);
  mp = null;
  history.replaceState(null, '', location.pathname);
  M = modellFor(false);
  S = hent();
  fane = 'uka';
  if (!S) return visStart();
  lukkArk();
  tegn();
}

function synk() {
  return iKo(async () => {
    if (!mp) return;
    const st = await fler.hentStatus(mp.kode, mp.token, mp.trekk.length);
    if (st.feil) return st.nett ? toast(st.feil) : visFlerFeil(st.feil);
    brukStatus(st);
  });
}

function visFlerFeil(feil) {
  aapneArk(`<div class="ark-topp"><h2>Flerspiller</h2></div><p>${esc(feil)}</p>
    <button class="hoved" type="button" data-forlat>Tilbake til ditt eget spill</button>`);
}

// Ta imot et svar fra serveren. bekreftet: et eget trekk serveren nettopp har godtatt.
function brukStatus(st, bekreftet = null) {
  const forrigeStatus = mp.st?.spill.status;
  mp.st = st;
  mp.mottatt = Date.now();
  if (st.meg) fler.huskSpill(mp.kode, { navn: st.meg.navn });
  if (!st.oppsett) return visLobby();
  if (!mp.oppsett) {
    mp.oppsett = st.oppsett;
    M = modellFor(st.spill.alleKommuner);
    S = motor.nyttSpill(M, mp.oppsett);
    mp.trekk = [];
  }
  if (st.fra > mp.trekk.length) { mp.trekk = []; mp.oppsett = null; return synk(); } // hull i rekken: hent alt
  const nye = st.trekk.slice(mp.trekk.length - st.fra);
  if (bekreftet) mp.lokale = mp.lokale.filter((t) => t !== bekreftet);
  // Bare mitt eget trekk kom tilbake: tilstanden er allerede riktig. Ellers må den bygges på nytt.
  const bareMitt = bekreftet && nye.length === 1 && JSON.stringify(nye[0]) === JSON.stringify(bekreftet);
  const kvartal = S.kvartal;
  mp.trekk.push(...nye);
  if (mp.lokale.length || (bekreftet && !bareMitt)) gjenoppbygg();
  else if (!bekreftet) for (const tr of nye) motor.utfor(M, S, tr);
  // Fingeravtrykket avslører om nettleseren og serveren er uenige (for eksempel etter en ny versjon av spillet).
  if (!mp.lokale.length && st.antall === mp.trekk.length && motor.fingeravtrykk(S) !== st.avtrykk) {
    gjenoppbygg();
    if (motor.fingeravtrykk(S) !== st.avtrykk) return nyVersjon();
  }
  if (forrigeStatus !== 'igang' && forrigeStatus !== 'ferdig') lukkArk();
  tegn();
  if (forrigeStatus === 'lobby') return visIntro();
  // Kvartalet er over: avisen kommer uansett hva som er åpent, for valgene er låst nå.
  if (S.kvartal > kvartal) visAvis(S.logg.at(-1));
}

function gjenoppbygg() {
  S = motor.spillAv(M, mp.oppsett, mp.trekk, { hopp: true });
  for (const t of mp.lokale) motor.utfor(M, S, t);
}

function nyVersjon() {
  try {
    if (!sessionStorage.getItem('primi-ny-versjon')) { sessionStorage.setItem('primi-ny-versjon', '1'); location.reload(); return; }
  } catch { /* ingen lagring */ }
  toast('Spillet ditt er i utakt med serveren. Last siden på nytt.');
}

function flerTrekk(tr) {
  const st = mp.st;
  if (st?.spill.status !== 'igang') { toast('Spillet er ikke i gang.'); return { feil: 'Spillet er ikke i gang.' }; }
  if (!lovligNa(tr, st.runde.maned)) {
    const f = `Ikke nå. Det er ${st.runde.manedNavn.toLowerCase()} (måned ${st.runde.maned + 1} av 3).`;
    toast(f);
    return { feil: f };
  }
  const av = rolle();
  const t = { ...tr, av };
  if (av.rolle === 'opposisjon') t.parti = av.parti;
  if (av.rolle === 'ordforer') t.kommune = av.kommune;
  const r = motor.utfor(M, S, t);
  if (r?.feil) { toast(r.feil); return r; }
  mp.lokale.push(t);
  iKo(async () => {
    const svar = await fler.handling(mp.kode, mp.token, 'trekk', { trekk: t, fra: mp.trekk.length });
    if (svar.feil) {
      toast(svar.feil);
      mp.lokale = mp.lokale.filter((x) => x !== t);
      gjenoppbygg();
      tegn();
      return;
    }
    brukStatus(svar.status, t);
  });
  return r;
}

function klar() {
  const jeg = mp.st.spillere.find((s) => s.id === mp.st.meg?.id);
  iKo(async () => {
    const svar = await fler.handling(mp.kode, mp.token, 'klar', { klar: !jeg?.klar, fra: mp.trekk.length });
    if (svar.feil) return toast(svar.feil);
    brukStatus(svar.status);
  });
}

function tegnToppFler() {
  const st = mp.st, r = rolle();
  const meg = st.spillere.find((s) => s.id === st.meg?.id);
  $('#kvartal').textContent = motor.kvartalEtikett(M, S.kvartal);
  $('#parti').textContent = `${ROLLENAVN[r.rolle]} · ${plassNavn(st.meg.plass).split(' · ')[0]} · spill ${mp.kode}`;
  const regj = motor.regjeringsParti(M, S);
  const opp = S.sisteVis.oppslutning;
  let nokler;
  if (r.rolle === 'statsminister') {
    const ko = motor.koSummer(M, S);
    nokler = [[`${nb(opp, 1)} %`, 'Oppslutning'], [S.kapital - ko.kapital, 'Kapital'], [klokkeKort(motor.tidBrukt(M, S)).split(' ')[1], `${klokkeKort(motor.tidBrukt(M, S)).split(' ')[0]} · ${motor.stedet(M, S.uke.sted).kort}`], [`${nb(S.penger.fond / 1000, 1)}k`, 'Fond, mrd.']];
  } else if (r.rolle === 'opposisjon') {
    const p = motor.maling(M, S).find((q) => q.id === r.parti);
    nokler = [[`${nb(p.andel, 1)} %`, `${p.kort} på måling`], [p.seter, 'Seter nå'], [`${nb(opp, 1)} %`, `Regjeringen (${regj.kort})`], [`${nb(S.penger.fond / 1000, 1)}k`, 'Fond, mrd.']];
  } else {
    const k = S.kommuner[r.kommune];
    nokler = [[okonomiTekst(k.okonomi), 'Økonomi'], [`${k.eiendomsskatt} ‰`, 'Eiendomsskatt'], [misnoyeTekst(k.misnoye).split(' ')[0], 'Stemningen'], [`${nb(opp, 1)} %`, `Regjeringen (${regj.kort})`]];
  }
  $('#nokkel').innerHTML = nokler.map(([v, t]) => `<div><b>${esc(String(v))}</b><span>${esc(t)}</span></div>`).join('');
  const klare = st.spillere.filter((s) => s.klar).length;
  if (st.spill.status === 'ferdig' || S.ferdig) {
    $('#ko-tekst').textContent = 'Perioden er over.';
    $('#avslutt').textContent = 'Til valgnatten →';
  } else {
    $('#ko-tekst').textContent = `Måned ${st.runde.maned + 1}/3: ${st.runde.manedNavn} · ${fler.igjenTekst(st.runde.frist, klokkeForskjell())} · ${klare} av ${st.spillere.length} klare`;
    $('#avslutt').textContent = meg?.klar ? '✓ Klar (angre)' : 'Klar →';
  }
  const apne = (S.forslag ? 1 : 0) + (S.mistillit ? 1 : 0) + (motor.erBudsjettKvartal(M, S) && st.runde.maned > 0 ? 1 : 0);
  $('#merke').textContent = r.rolle === 'statsminister'
    ? (S.aktive.filter((a) => a.parkertTil === undefined && !S.ko.some((h) => h.sak === a.id)).length || '')
    : r.rolle === 'opposisjon' && apne ? apne : '';
  $('#merke-ks').textContent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S) ? 'KS' : '';
}

// Avstemningene som står åpne nå, med egne stemmeknapper for opposisjonen.
function avstemningerHtml() {
  const r = rolle();
  const deler = [];
  const knapper = (sak) => {
    if (r.rolle !== 'opposisjon') return '';
    const valgt = S.stemmer?.[r.parti]?.[sak];
    return `<div class="stemmeknapper">${['ja', 'nei', 'avstar'].map((v) => `<button type="button" class="${valgt === v ? 'valgt ' : ''}${v}" data-stem="${sak}" data-stemme="${v}">${STEMME[v]}</button>`).join('')}</div>
      <p class="noyt" style="font-size:13px">${valgt ? `Du stemmer ${STEMME[valgt].toLowerCase()}. Du kan ombestemme deg til kvartalet er over.` : 'Stemmer du ikke, stemmer partisekretæren etter partiets syn.'}</p>`;
  };
  if (S.mistillit) {
    const m = motor.mistillitStemmer(M, S, S.mistillit.parti);
    deler.push(`<div class="forslag mistillit"><p class="seksjon-tittel">Mistillitsforslag fra ${esc(partiKort(S.mistillit.parti))}</p>
      <p>Stemmes over når kvartalet er over. Får forslaget ${Math.floor(M.ting.seter / 2) + 1} stemmer, går regjeringen av, og det største partiet som stemte for, danner ny regjering.</p>
      ${salHtml(m)}${knapper('mistillit')}
      ${erPM() ? '<p class="hjelp">Partier som får en avtale med deg dette kvartalet, stemmer ikke for mistillit.</p>' : ''}</div>`);
  }
  if (S.forslag) {
    const f = S.forslag;
    const st = motor.stemmer(M, S, f.endringer, f.avtaler, true, 'reform');
    deler.push(`<div class="forslag"><p class="seksjon-tittel">Reformforslag til avstemning</p><p><b>${esc(f.tekst)}</b></p>
      ${tingPanel(st, 'ferdig')}${knapper('reform')}</div>`);
  }
  if (motor.erBudsjettKvartal(M, S) && (!erPM() || mp)) {
    const e = motor.budsjettEndringer(M, S);
    if (Object.keys(e).length && !erPM()) {
      const st = motor.stemmer(M, S, e, S.budsjettAvtaler, false, 'budsjett');
      deler.push(`<div class="forslag"><p class="seksjon-tittel">Statsbudsjettet til avstemning</p>
        <ul>${Object.entries(e).map(([id, d]) => `<li>${esc(stor(endringNavn(id, d)))}: ${esc(spakTekst(M.spakMap[id], S.spaker[id]))}</li>`).join('')}</ul>
        ${tingPanel(st, 'ferdig')}${knapper('budsjett')}</div>`);
    } else if (!erPM()) deler.push('<p class="noyt">Statsministeren har ikke foreslått endringer i budsjettet ennå.</p>');
  }
  return deler.length ? `<p class="seksjon-tittel">Til avstemning</p>${deler.join('')}` : '';
}

function salHtml(m) {
  const tot = m.ja + m.nei || 1;
  return `<div class="ting"><div class="salbar" aria-hidden="true"><span class="ja" style="width:${m.ja / tot * 100}%"></span><span class="nei" style="width:${m.nei / tot * 100}%"></span><i></i></div>
    <p class="resultat">For ${m.ja} · Mot ${m.nei} → ${m.falt ? '<b class="ned">Regjeringen faller</b>' : '<b class="opp">Regjeringen overlever</b>'}</p>
    ${m.partier.map((p) => `<div class="tparti"><span class="prikk" style="background:${p.farge}"></span><span class="pnavn">${esc(p.kort)} <small>${p.seter}</small></span>
      <span class="stemme ${p.stemme}">${STEMME[p.stemme]}</span><span class="grunn">${p.egen ? 'Har bestemt seg' : ''}</span></div>`).join('')}</div>`;
}

// Opposisjonslederens første fane: utspill, prisen for støtte, avstemninger og mistillit.
function tegnParti() {
  const r = rolle();
  const p = motor.partier(M, S).find((q) => q.id === r.parti);
  const mal = motor.maling(M, S).find((q) => q.id === r.parti);
  const regj = motor.regjeringsParti(M, S);
  const brukt = S.utspill?.[r.parti]?.kvartal === S.kvartal;
  const hjerte = Object.entries(p.akser).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0][0];
  const sist = S.mistillitSist?.[r.parti] ?? -9;
  const kanMistillit = !S.mistillit && S.kvartal - sist >= 4;
  const prognose = motor.mistillitStemmer(M, S, r.parti);
  const spaker = M.spaker.filter((s) => s.gruppe !== 'Reform');
  kravUtkast ||= { spak: Object.keys(p.onske.spak)[0], d: Object.values(p.onske.spak)[0] };
  const ks = M.spakMap[kravUtkast.spak];
  const maks = 1.5 * ks.indeksPer;
  $('#innhold').innerHTML = `
    <div class="rolle-kort" style="border-color:${p.farge}"><b>${esc(p.navn)}</b>
      <span>${nb(mal.andel, 1)} % på målingen · ${p.seter} seter · ${regj.navn} sitter med regjeringsmakt</span>
      <p class="noyt">${esc(mp.st.runde.manedTekst)}</p></div>
    ${avstemningerHtml()}
    <p class="seksjon-tittel">Utspill · ett per kvartal</p>
    ${brukt ? '<p class="noyt">Du har kommet med utspillet ditt dette kvartalet.</p>' : `<div class="temaknapper">${Object.entries(TEMA).map(([id, t]) => `<button type="button" class="sekundaer" data-utspill="${id}">${esc(t)}${id === hjerte ? ' ♥' : ''}</button>`).join('')}</div>
      <p class="hjelp">Et utspill gir partiet ditt velgere og regjeringen litt dårlig presse. Partiets hjertesak (♥) treffer best.</p>`}
    <p class="seksjon-tittel">Prisen for støtte</p>
    <p>Regjeringen kan kjøpe stemmene dine med en avtale. Nå krever dere: <b>${esc(p.onske.tekst)}</b></p>
    <div class="skjema"><label for="krav-spak">Nytt krav</label><select id="krav-spak">${spaker.map((s) => `<option value="${s.id}"${s.id === kravUtkast.spak ? ' selected' : ''}>${esc(s.navn)}</option>`).join('')}</select></div>
    <div class="trinn"><button type="button" data-krav-d="-1" ${kravUtkast.d - ks.steg < -maks ? 'disabled' : ''} aria-label="Mindre">‹</button>
      <span><b>${esc(motor.kravTekst(ks, kravUtkast.d))}</b></span>
      <button type="button" data-krav-d="1" ${kravUtkast.d + ks.steg > maks ? 'disabled' : ''} aria-label="Mer">›</button></div>
    <div class="knapper"><button class="hoved" type="button" id="krav-sett" ${kravUtkast.d ? '' : 'disabled'}>Sett som partiets krav</button>
      <button class="sekundaer" type="button" id="krav-standard">Tilbake til «${esc(partiet(r.parti).onske.tekst)}»</button></div>
    <p class="seksjon-tittel">Mistillit</p>
    ${S.mistillit ? '<p class="noyt">Et mistillitsforslag er allerede fremmet. Se over.</p>' : kanMistillit
      ? `<p>Faller regjeringen, danner det største partiet som stemte for, ny regjering. Det kan bli deg. Slår forslaget feil, taper partiet ditt velgere, og du kan ikke prøve igjen på et år.</p>
        <p class="seksjon-tittel">Hvis dere fremmet forslaget nå</p>${salHtml(prognose)}
        <button class="hoved" type="button" id="mistillit">Fremme mistillitsforslag</button>`
      : `<p class="noyt">Partiet fremmet mistillit for under et år siden. Neste mulighet: ${esc(motor.kvartalEtikett(M, sist + 4).toLowerCase())}.</p>`}`;
}

// Ordførerens første fane: egen kommune, eiendomsskatt og kravet til KS.
function tegnKommunen() {
  const id = rolle().kommune;
  const k = M.kommuneMap[id], st = S.kommuner[id];
  const krav = motor.ksKrav(M, S).find((x) => x.id === id).krav;
  const ksApent = motor.erKsKvartal(M, S) && S.ks.aar !== motor.aaret(S);
  $('#innhold').innerHTML = `
    <div class="rolle-kort" style="border-color:${partiFarge(st.parti)}"><b>${esc(k.navn)}</b>
      <span>Du er ordfører (${esc(partiKort(st.parti))}) · ${nb(k.innbyggere * 1000)} innbyggere · ${esc(k.fylke)}</span>
      <p class="noyt">${esc(mp.st.runde.manedTekst)}</p></div>
    <p class="seksjon-tittel">Eiendomsskatt</p>
    <div class="trinn"><button type="button" data-eskatt="-1" ${st.eiendomsskatt <= 0 ? 'disabled' : ''} aria-label="Lavere">‹</button>
      <span><b>${st.eiendomsskatt} promille</b></span>
      <button type="button" data-eskatt="1" ${st.eiendomsskatt >= 7 ? 'disabled' : ''} aria-label="Høyere">›</button></div>
    <p class="hjelp">Mer eiendomsskatt gir kommunen penger, men huseierne blir sinte, og boutgiftene stiger.</p>
    <p class="seksjon-tittel">Kravet ditt til KS-forhandlingene</p>
    <div class="trinn"><button type="button" data-kskrav="-1" ${krav <= 0 ? 'disabled' : ''} aria-label="Mindre">‹</button>
      <span><b>${nb(krav)} mrd. kr</b> mer til kommunene</span>
      <button type="button" data-kskrav="1" ${krav >= 12 ? 'disabled' : ''} aria-label="Mer">›</button></div>
    <p class="hjelp">${ksApent ? 'Forhandlingene pågår nå. Statsministeren legger frem tilbudet sitt i måned 2.' : 'Forhandlingene er om våren.'} Får tilbudet ja fra kommuner med over halvparten av vekten, blir det enighet. Krever alle for mye, blir det brudd, og alle taper.</p>
    ${alliansHtml(id)}
    ${lobbyHtml(id)}
    ${kommuneDetaljer(id)}`;
}

function alliansHtml(id) {
  const k = M.kommuneMap[id];
  const mulige = Object.entries(motor.ALLIANSER).filter(([, a]) => a.kan(k));
  if (!mulige.length) return '';
  const med = Object.entries(S.allianser).find(([, l]) => l.includes(id))?.[0];
  const medlemmer = motor.alliansMedlemmer(M, S);
  return `<p class="seksjon-tittel">Allianse i KS-forhandlingene</p>
    ${mulige.map(([aid, a]) => {
      const spillere = S.allianser[aid].map((kid) => M.kommuneMap[kid].navn);
      const alle = medlemmer[aid]?.length || 0;
      return `<div class="forslag"><b>${esc(a.navn)}</b><p>${esc(a.tekst)} Alle medlemmene stemmer likt, etter flertallet. Misfornøyde kommuner av samme slag blir med av seg selv.</p>
        <p class="noyt" style="font-size:13px">${spillere.length ? `Med nå: ${esc(spillere.join(', '))}${alle > spillere.length ? ` og ${alle - spillere.length} sinte kommuner til` : ''}.` : 'Ingen har startet alliansen ennå.'}</p>
        ${med === aid ? `<button class="sekundaer" type="button" data-allianse="">Gå ut av ${esc(a.navn)}</button>`
          : `<button class="hoved" type="button" data-allianse="${aid}">${spillere.length ? 'Bli med' : 'Start alliansen'}</button>`}</div>`;
    }).join('')}`;
}

function lobbyHtml(id) {
  const st = S.kommuner[id];
  const sakId = `klobby@${id}`;
  const venter = S.aktive.some((a) => a.id === sakId);
  const neste = (st.lobbySist ?? -9) + 4;
  return `<p class="seksjon-tittel">Lobbyisme</p>
    <p>Lei inn et PR-byrå og havn rett i statsministerens innboks med krav om ekstra penger. Byrået koster kommunen litt, og du kan gjøre det én gang i året, i måned 1.</p>
    ${venter ? '<p class="noyt">Saken ligger hos statsministeren nå.</p>'
      : S.kvartal < neste ? `<p class="noyt">Neste mulighet: ${esc(motor.kvartalEtikett(M, neste).toLowerCase())}.</p>`
      : '<button class="hoved" type="button" id="lobby">Send lobbyister til statsministeren</button>'}`;
}

// ---------- Lobby ----------

function visNyttFlerspill() {
  const navn = (() => { try { return localStorage.getItem('primi-navn') || ''; } catch { return ''; } })();
  aapneArk(`
    <div class="ark-topp"><h2>Spill med andre</h2><button class="lukk" type="button" data-lukk aria-label="Lukk">×</button></div>
    <p>Én er statsminister, partilederne er opposisjon, og ordførerne styrer hver sin kommune. Alle trekker innen fristen. Den som ikke rekker det, får trekkene tatt av autopiloten.</p>
    <div class="skjema"><label for="mp-navn">Ditt navn</label><input id="mp-navn" maxlength="30" value="${esc(navn)}" autocomplete="nickname"></div>
    <div class="skjema"><label for="mp-tempo">Tempo</label><select id="mp-tempo">
      <option value="dag">Én måned per døgn (ett kvartal på tre dager)</option><option value="time">Én måned per time</option>
      <option value="ti">Én måned per ti minutter</option><option value="lyn">Lynspill: ett minutt per måned</option></select></div>
    <div class="skjema"><label for="mp-regj">Hvem sitter med regjeringsmakt?</label><select id="mp-regj">${M.ting.partier.map((p) => `<option value="${p.id}">${esc(p.navn)}</option>`).join('')}</select></div>
    <div class="skjema"><label for="mp-scenario">Startscenario</label><select id="mp-scenario"><option value="tilfeldig">🎲 Tilfeldig</option>${M.scenarier.map((x) => `<option value="${x.id}">${x.ikon} ${esc(x.navn)}</option>`).join('')}</select></div>
    <label class="avkrysning"><input type="checkbox" id="mp-alle"> Alle landets ${data.innhold.kommunerAlle.kommuner.length} kommuner (ellers 13)</label>
    <p class="noyt" style="font-size:13px">Du blir statsminister. Du kan bytte plass i lobbyen før spillet starter.</p>
    <button class="hoved" type="button" data-mp-opprett>Opprett spill</button>
    ${mineFlerspillHtml()}`);
}

// Varsler på mobilen via ntfy: et hemmelig emne per spiller. Abonner i ntfy-appen eller på ntfy.sh i nettleseren.
function varselHtml() {
  const emne = mp.st.meg?.varsel;
  if (!emne) return `<p class="seksjon-tittel">Varsler på mobilen</p>
    <p>Få beskjed når en ny måned starter, når fristen nærmer seg, og når avisen er ute. Varslene sendes gjennom den gratis appen ntfy.</p>
    <button class="hoved" type="button" data-varsel="pa">Slå på varsler</button>`;
  const url = `https://ntfy.sh/${emne}`;
  return `<p class="seksjon-tittel">Varsler på mobilen · på</p>
    <ol class="steg"><li>Installer appen <b>ntfy</b> fra App Store eller Google Play.</li>
      <li>Trykk «+» i appen og abonner på emnet under. Behold serveren ntfy.sh.</li></ol>
    <div class="lenkeboks"><code>${esc(emne)}</code><button class="sekundaer" type="button" data-kopier="${esc(emne)}">Kopier</button></div>
    <p class="noyt" style="font-size:13px">Uten app: åpne <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a> og tillat varsler i nettleseren. Emnet er hemmelig. Den som kjenner det, kan lese varslene dine, men de inneholder bare spillkoden og hva som skjer.</p>
    <button class="sekundaer" type="button" data-varsel="av">Slå av varsler</button>`;
}

function mineFlerspillHtml() {
  const mine = Object.entries(fler.mineSpill()).sort((a, b) => b[1].sist - a[1].sist);
  if (!mine.length) return '';
  return `<p class="seksjon-tittel">Spillene dine</p><div class="valgliste">${mine.map(([k, v]) => `<button class="valg" type="button" data-mp-aapne="${k}"><span class="bokstav">${esc(k.slice(0, 2))}</span><span class="tekst">Spill ${esc(k)}</span><span class="besk">${esc(v.navn || '')}</span></button>`).join('')}</div>`;
}

async function visBliMed(kode) {
  aapneArk('<p>Henter invitasjonen …</p>');
  const st = await fler.hentStatus(kode, '', 0);
  if (st.feil) return visFlerFeil(st.feil);
  if (st.spill.status !== 'lobby') return visFlerFeil('Spillet har allerede startet, og det er ikke plass til flere.');
  const navn = (() => { try { return localStorage.getItem('primi-navn') || ''; } catch { return ''; } })();
  M = modellFor(st.spill.alleKommuner);
  aapneArk(`
    <div class="ark-topp"><h2>Invitasjon til PriMi</h2></div>
    <p>${esc(st.spillere.find((s) => s.id === st.spill.vert)?.navn ?? 'Noen')} har invitert deg. ${esc(st.spill.tempoNavn)}.</p>
    <p class="seksjon-tittel">Med så langt</p>
    <ul>${st.spillere.map((s) => `<li>${esc(s.navn)}: ${esc(plassNavn(s.plass, st.spill.regjering))}</li>`).join('')}</ul>
    <div class="skjema"><label for="mp-navn">Ditt navn</label><input id="mp-navn" maxlength="30" value="${esc(navn)}" autocomplete="nickname"></div>
    <div class="skjema"><label for="mp-plass">Din plass</label><select id="mp-plass">${plassValg(st)}</select></div>
    <button class="hoved" type="button" data-mp-bli-med="${esc(kode)}">Bli med</button>
    <button class="sekundaer" type="button" data-forlat>Nei takk</button>`);
}

function plassValg(st, egen = null) {
  const tatt = new Set(st.spillere.filter((s) => s.id !== egen).map((s) => s.plass.parti || 'k:' + s.plass.kommune));
  const regj = st.spill.regjering;
  const partier = st.plasser.partier.filter((p) => !tatt.has(p.id));
  const kommuner = st.plasser.kommuner.filter((k) => !tatt.has('k:' + k.id)).sort((a, b) => b.profil - a.profil || a.navn.localeCompare(b.navn, 'nb'));
  const meg = st.spillere.find((s) => s.id === egen)?.plass;
  const sel = (p) => (meg && ((p.parti && p.parti === meg.parti) || (p.kommune && p.kommune === meg.kommune)) ? ' selected' : '');
  return `<optgroup label="Stortinget">${partier.map((p) => `<option value="p:${p.id}"${sel({ parti: p.id })}>${esc(p.navn)}${p.id === regj ? ' (statsminister)' : ' (opposisjon)'}</option>`).join('')}</optgroup>
    <optgroup label="Ordfører">${kommuner.map((k) => `<option value="k:${k.id}"${sel({ kommune: k.id })}>${esc(k.navn)}${k.fylke ? ` (${esc(k.fylke)})` : ''}</option>`).join('')}</optgroup>`;
}
const lesPlass = (v) => (v.startsWith('p:') ? { parti: v.slice(2) } : { kommune: v.slice(2) });

function visLobby() {
  const st = mp.st;
  const vert = st.meg?.id === st.spill.vert;
  const lenke = `${location.origin}${location.pathname}#spill=${mp.kode}`;
  // Ikke tegn på nytt mens noen skriver eller velger i skjemaet.
  if ($('#ark').open && document.activeElement?.id === 'mp-plass') return;
  aapneArk(`
    <div class="ark-topp"><h2>Lobby · ${esc(mp.kode)}</h2><button class="lukk" type="button" data-forlat aria-label="Forlat">×</button></div>
    <p>${esc(st.spill.tempoNavn)}. ${M.scenarioMap[st.spill.scenario] ? `Startscenario: ${M.scenarioMap[st.spill.scenario].ikon} ${esc(M.scenarioMap[st.spill.scenario].navn)}.` : 'Tilfeldig startscenario.'} ${st.spill.alleKommuner ? `Alle ${st.plasser.kommuner.length} kommuner er med.` : '13 kommuner er med.'}</p>
    <p class="seksjon-tittel">Inviter flere</p>
    <div class="lenkeboks"><code>${esc(lenke)}</code><button class="sekundaer" type="button" data-del="${esc(lenke)}">Del lenken</button></div>
    <p class="seksjon-tittel">Spillere (${st.spillere.length})</p>
    <ul class="spillerliste">${st.spillere.map((s) => `<li><b>${esc(s.navn)}</b>${s.id === st.spill.vert ? ' <small class="noyt">vert</small>' : ''}<span>${esc(plassNavn(s.plass, st.spill.regjering))}</span></li>`).join('')}</ul>
    ${st.meg ? `<div class="skjema"><label for="mp-plass">Din plass</label><select id="mp-plass">${plassValg(st, st.meg.id)}</select></div>` : ''}
    ${vert ? '<button class="hoved" type="button" data-mp-start>Start spillet</button><p class="noyt" style="font-size:13px">Ingen kan bli med etter at spillet har startet. Plasser uten spiller styres av datamaskinen.</p>'
      : '<p class="noyt">Venter på at verten starter spillet …</p>'}`);
}

// ---------- Flerspiller: hendelser ----------

async function flerKlikk(t) {
  if (t.closest('[data-forlat]')) return forlatFlerspill();
  const kopi = t.closest('[data-kopier]');
  if (kopi) {
    try { await navigator.clipboard.writeText(kopi.dataset.kopier); toast('Kopiert.'); } catch { toast('Kunne ikke kopiere. Merk teksten og kopier selv.'); }
    return true;
  }
  const vars = t.closest('[data-varsel]');
  if (vars) {
    iKo(async () => {
      const r = await fler.handling(mp.kode, mp.token, 'varsel', { pa: vars.dataset.varsel === 'pa', fra: mp.trekk.length });
      if (r.feil) return toast(r.feil);
      brukStatus(r.status);
      visMeny();
      if (r.emne) toast('Varsler er på. Abonner på emnet i ntfy.');
    });
    return true;
  }
  const del = t.closest('[data-del]');
  if (del) {
    const url = del.dataset.del;
    try { if (navigator.share) await navigator.share({ title: 'PriMi', text: 'Bli med i PriMi', url }); else { await navigator.clipboard.writeText(url); toast('Lenken er kopiert.'); } } catch { /* avbrutt */ }
    return true;
  }
  if (t.closest('[data-mp-ny]')) return visNyttFlerspill(), true;
  const aapne = t.closest('[data-mp-aapne]');
  if (aapne) return aapneFlerspill(aapne.dataset.mpAapne), true;
  if (t.closest('[data-mp-opprett]')) {
    const navn = $('#mp-navn').value.trim();
    if (!navn) return toast('Skriv inn et navn.'), true;
    try { localStorage.setItem('primi-navn', navn); } catch { /* privat modus */ }
    const regjering = $('#mp-regj').value;
    const r = await fler.opprett({ navn, tempo: $('#mp-tempo').value, regjering, plass: { parti: regjering }, alleKommuner: $('#mp-alle').checked, scenario: $('#mp-scenario').value });
    if (r.feil) return toast(r.feil), true;
    fler.huskSpill(r.kode, { token: r.token, navn });
    return aapneFlerspill(r.kode), true;
  }
  const bli = t.closest('[data-mp-bli-med]');
  if (bli) {
    const kode = bli.dataset.mpBliMed, navn = $('#mp-navn').value.trim();
    if (!navn) return toast('Skriv inn et navn.'), true;
    try { localStorage.setItem('primi-navn', navn); } catch { /* privat modus */ }
    const r = await fler.bliMed(kode, { navn, plass: lesPlass($('#mp-plass').value) });
    if (r.feil) return toast(r.feil), true;
    fler.huskSpill(kode, { token: r.token, navn });
    return aapneFlerspill(kode), true;
  }
  if (t.closest('[data-mp-start]')) {
    iKo(async () => {
      const r = await fler.handling(mp.kode, mp.token, 'start', { fra: 0 });
      if (r.feil) return toast(r.feil);
      brukStatus(r.status);
    });
    return true;
  }
  return false;
}

start();
