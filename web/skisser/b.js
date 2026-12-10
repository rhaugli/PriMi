// Skisse B: Brettet. Byggene står langs en vei rundt brettet, og statsministeren går dit du trykker.
import { STEDER, sted, kobleOpp, klokke, varighet, MAKS, NORMAL, SPORRETIME } from './felles.js';

const NS = 'http://www.w3.org/2000/svg';
const $ = (s) => document.querySelector(s);
const svg = $('#brett');

// Veien er et avrundet rektangel. Hvert bygg står et stykke langs veien (avstand fra start, med klokka).
const VEI = 'M112 82 H248 A36 36 0 0 1 284 118 V302 A36 36 0 0 1 248 338 H112 A36 36 0 0 1 76 302 V118 A36 36 0 0 1 112 82 Z';
const PLASS = { medier: 22, kontoret: 112, partiet: 215, landet: 330, stortinget: 501, ks: 652, finans: 760 };
const KLOKKE = { x: 180, y: 196, r: 60 };

const el = (navn, attr = {}, tekst) => {
  const e = document.createElementNS(NS, navn);
  for (const [k, v] of Object.entries(attr)) e.setAttribute(k, v);
  if (tekst !== undefined) e.textContent = tekst;
  return e;
};

// Grader fra toppen (med klokka) for et minutt i uka.
const vinkel = (min) => (min / MAKS) * 360;
const punkt = (r, g) => [KLOKKE.x + r * Math.sin((g * Math.PI) / 180), KLOKKE.y - r * Math.cos((g * Math.PI) / 180)];
function bue(r0, r1, g0, g1) {
  const stor = g1 - g0 > 180 ? 1 : 0;
  const [a, b] = punkt(r1, g0), [c, d] = punkt(r1, g1), [e, f] = punkt(r0, g1), [g, h] = punkt(r0, g0);
  return `M${a} ${b} A${r1} ${r1} 0 ${stor} 1 ${c} ${d} L${e} ${f} A${r0} ${r0} 0 ${stor} 0 ${g} ${h} Z`;
}

// ---------- Brettet tegnes én gang ----------
svg.append(
  el('rect', { x: 2, y: 2, width: 356, height: 416, rx: 28, fill: 'var(--gress)', stroke: 'var(--blekk)', 'stroke-width': 3 }),
  el('path', { d: VEI, fill: 'none', stroke: 'var(--vei-kant)', 'stroke-width': 32 }),
  el('path', { d: VEI, fill: 'none', stroke: 'var(--vei)', 'stroke-width': 26 }),
  el('path', { d: VEI, fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-dasharray': '6 8', opacity: .8 }),
);
const vei = svg.lastChild, L = vei.getTotalLength();
for (const [x, y] of [[104, 112], [256, 112], [104, 306], [256, 306], [118, 290]]) svg.append(el('text', { x, y, 'font-size': 16, 'text-anchor': 'middle' }, '🌳'));

// Klokka midt på brettet: uka rundt skiva, mandag til fredag og en rød lørdag.
const skive = el('g');
skive.append(el('circle', { cx: KLOKKE.x, cy: KLOKKE.y, r: KLOKKE.r + 6, fill: '#fff', stroke: 'var(--blekk)', 'stroke-width': 3 }));
['Ma', 'Ti', 'On', 'To', 'Fr', 'Lø'].forEach((d, i) => {
  const g0 = vinkel(i * 600), g1 = vinkel((i + 1) * 600);
  skive.append(el('path', { d: bue(KLOKKE.r - 18, KLOKKE.r, g0, g1), fill: i === 5 ? '#F7C6BC' : i % 2 ? '#FBE7B5' : '#FDF2D3', stroke: '#fff', 'stroke-width': 1.5 }));
  const [x, y] = punkt(KLOKKE.r - 9, (g0 + g1) / 2);
  skive.append(el('text', { x, y: y + 3.5, 'font-size': 9.5, 'font-weight': 600, 'text-anchor': 'middle', fill: 'var(--blekk)' }, d));
});
const brukt = el('path', { fill: 'var(--blekk)', opacity: .22 });
const [sx, sy] = punkt(KLOKKE.r + 12, vinkel(SPORRETIME));
skive.append(brukt, el('text', { x: sx, y: sy + 4, 'font-size': 11, 'text-anchor': 'middle' }, '🏛️'));
const viser = el('line', { x1: KLOKKE.x, y1: KLOKKE.y, stroke: 'var(--rod)', 'stroke-width': 3, 'stroke-linecap': 'round' });
const dagTekst = el('text', { x: KLOKKE.x, y: KLOKKE.y - 8, 'font-size': 11, 'font-weight': 500, 'text-anchor': 'middle', fill: 'var(--dempet)' });
const tidTekst = el('text', { x: KLOKKE.x, y: KLOKKE.y + 12, 'font-size': 20, 'font-weight': 700, 'text-anchor': 'middle', fill: 'var(--blekk)' });
skive.append(viser, el('circle', { cx: KLOKKE.x, cy: KLOKKE.y, r: 26, fill: '#fff', opacity: .92 }), dagTekst, tidTekst, el('circle', { cx: KLOKKE.x, cy: KLOKKE.y, r: 3.5, fill: 'var(--rod)' }));
const igjenTekst = el('text', { x: KLOKKE.x, y: 290, 'font-size': 12, 'font-weight': 600, 'text-anchor': 'middle', fill: 'var(--blekk)' });
const stormTekst = el('text', { x: KLOKKE.x, y: 307, 'font-size': 11, 'text-anchor': 'middle', fill: 'var(--blekk)' });
svg.append(skive, igjenTekst, stormTekst);

// Byggene står på utsiden av veien, med taket bort fra veien.
const posisjon = (avstand) => {
  const p = vei.getPointAtLength(((avstand % L) + L) % L), q = vei.getPointAtLength((((avstand + 1) % L) + L) % L);
  const tx = q.x - p.x, ty = q.y - p.y, n = Math.hypot(tx, ty) || 1;
  return { x: p.x, y: p.y, nx: ty / n, ny: -tx / n };
};
for (const s of STEDER) {
  const p = posisjon(PLASS[s.id]);
  const g = el('g', { class: 'bygg', 'data-sted': s.id, transform: `translate(${p.x + p.nx * 40} ${p.y + p.ny * 40})` });
  g.append(
    el('rect', { class: 'vegg', x: -27, y: -14, width: 54, height: 36, rx: 4, fill: '#FFF8EC', stroke: 'var(--blekk)', 'stroke-width': 2 }),
    el('path', { d: 'M-31 -12 L0 -32 L31 -12 Z', fill: s.farge, stroke: 'var(--blekk)', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    el('text', { y: 5, 'font-size': 15, 'text-anchor': 'middle' }, s.ikon),
    el('text', { y: 18, 'font-size': 9.5, 'font-weight': 700, 'text-anchor': 'middle', fill: 'var(--blekk)' }, s.kort),
  );
  svg.append(g);
}

// Brikken: statsministeren.
const brikke = el('g');
brikke.append(
  el('ellipse', { cx: 0, cy: 9, rx: 10, ry: 3.5, fill: '#000', opacity: .2 }),
  el('circle', { r: 11, fill: 'var(--rod)', stroke: 'var(--blekk)', 'stroke-width': 2.5 }),
  el('text', { y: 3.5, 'font-size': 9, 'font-weight': 700, 'text-anchor': 'middle', fill: '#fff' }, 'PM'),
);
svg.append(brikke);

// ---------- Tegning ----------
let her = PLASS.kontoret, visMin = 0;
function settBrikke(avstand, hopp = 0) {
  const p = posisjon(avstand);
  brikke.setAttribute('transform', `translate(${p.x} ${p.y - hopp})`);
}
function settKlokke(min, u) {
  const g = vinkel(min), [x, y] = punkt(KLOKKE.r - 2, g), k = klokke(Math.round(min), true);
  brukt.setAttribute('d', min > 0 ? bue(KLOKKE.r - 18, KLOKKE.r, 0, Math.max(g, 0.01)) : '');
  viser.setAttribute('x2', x); viser.setAttribute('y2', y);
  dagTekst.textContent = k.dag; tidTekst.textContent = k.tid;
  const igjen = NORMAL - Math.round(min);
  igjenTekst.textContent = igjen > 0 ? `${varighet(igjen)} igjen av uka` : `Helgejobbing! ${varighet(-igjen)} over`;
  igjenTekst.setAttribute('fill', igjen > 0 ? 'var(--blekk)' : 'var(--rod)');
  stormTekst.textContent = `Mediestorm ${'🔥'.repeat(Math.ceil(u.storm))}${u.storm === 0 ? '☀️ rolig' : ''}`;
}

// Gå langs veien (korteste vei), mens klokka går. Brikka hopper litt for hvert skritt.
function ga(fra, til, min0, min1, u, ferdig) {
  let d = ((til - fra) % L + L) % L;
  if (d > L / 2) d -= L;
  const varighetMs = Math.min(1800, 300 + Math.abs(d) * 2.4);
  const t0 = performance.now();
  const steg = (na) => {
    const t = Math.min(1, (na - t0) / varighetMs), e = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    settBrikke(fra + d * e, Math.abs(Math.sin(t * Math.PI * Math.max(2, Math.abs(d) / 30))) * 4);
    settKlokke(min0 + (min1 - min0) * e, u);
    if (t < 1) requestAnimationFrame(steg); else ferdig();
  };
  requestAnimationFrame(steg);
}

function tegnInne(u) {
  const s = sted(u.sted);
  $('#inne').innerHTML = `<div class="inne-kort">
    <div class="skilt" style="background:${s.farge}">${s.ikon} ${s.navn}<span>Du er her</span></div>
    <div class="vert"><div class="ansikt" style="background:${s.farge}33">${s.vert.ansikt}</div>
      <p class="boble"><b>${s.vert.navn}, ${s.vert.rolle}</b>${s.replikk}</p></div>
    <div class="handlinger">${s.handlinger.map((h) => {
      const gjort = u.gjort[h.id] && h.id !== 'deleger';
      const vent = h.id === 'sporretime' && u.min < SPORRETIME ? ` · venter til ons 10` : '';
      return `<button class="handling${gjort ? ' gjort' : ''}" data-handling="${h.id}"><span>${h.tekst}</span><span class="tid">⏱ ${varighet(h.tid)}${vent}</span></button>`;
    }).join('')}</div></div>`;
}
function tegnLogg(u) {
  $('#logg').innerHTML = u.logg.length ? `<p><b>Uka så langt</b></p>${u.logg.map((l) => `<p><b>${l.tid}</b> – ${l.tekst}</p>`).join('')}` : '';
  $('#kapital').textContent = `Kapital ${'●'.repeat(u.kapital)}${'○'.repeat(5 - u.kapital)}`;
}
const melding = (tekst, feil = false) => { const m = $('#melding'); m.textContent = tekst; m.className = 'melding' + (feil ? ' feil' : ''); };

kobleOpp((u, h) => {
  tegnLogg(u);
  if (h.feil) { melding(h.feil, true); return; }
  if (h.til) {
    const fra = her; her = PLASS[h.til];
    melding(`Du går til ${sted(h.til).navn} · ${varighet(h.reise)}`);
    $('#inne').innerHTML = '';
    ga(fra, her, visMin, u.min, u, () => { visMin = u.min; tegnInne(u); });
    return;
  }
  if (h.handling) {
    melding(h.ventet ? `Du ventet ${varighet(h.ventet)}. ${h.handling.effekt}` : h.handling.effekt);
    ga(her, her, visMin, u.min, u, () => { visMin = u.min; });
    tegnInne(u);
    return;
  }
  if (h.ny) { her = PLASS.kontoret; visMin = 0; melding('Ny uke. Mandag morgen på kontoret.'); }
  if (h.start) melding('Trykk på et bygg for å gå dit.');
  settBrikke(her); settKlokke(u.min, u); tegnInne(u);
});
