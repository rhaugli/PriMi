// Skisse C: Situasjonsrommet. Mørk kontrollsentral med digitalt ur, timestreker, taktisk kart og briefing.
import { STEDER, sted, kobleOpp, klokke, varighet, reisetid, NORMAL, SPORRETIME } from './felles.js';

const $ = (s) => document.querySelector(s);
const xy = (s) => [s.x, s.y * 0.66];
const SENTRUM = [44, 28];
let forrige = null, siste = null;

function tegnTopp(u) {
  const k = klokke(u.min, true), [t, m] = k.tid.split(':');
  $('#ur').innerHTML = `<span class="dag">${k.dag.slice(0, 3).toUpperCase()}</span>${t}<span class="kolon">:</span>${m}`;
  $('#tall').innerHTML = `<div><b>24,1</b><span>Måling</span></div><div><b>${u.kapital}/5</b><span>Kapital</span></div><div><b style="color:${u.storm > 2 ? 'var(--rod)' : 'var(--gul)'}">${u.storm.toFixed(1).replace('.', ',')}</b><span>Storm</span></div>`;
  const v = $('#varsel');
  if (u.min > NORMAL) { v.className = 'panel varsel rod'; v.innerHTML = '<i>■</i> HELGEJOBBING · REGJERINGEN SLITES'; }
  else if (u.gjort.sporretime) { v.className = 'panel varsel'; v.innerHTML = '<span style="color:var(--gronn)">✓ SPØRRETIMEN GJENNOMFØRT</span>'; }
  else if (u.min > SPORRETIME) { v.className = 'panel varsel rod'; v.innerHTML = '<i>■</i> DU UTEBLE FRA SPØRRETIMEN'; }
  else v.className = 'panel varsel', v.innerHTML = `<i>▲</i> SPØRRETIME ONS 10:00 · OM ${varighet(SPORRETIME - u.min).toUpperCase()}`;
  $('#segmenter').innerHTML = Array.from({ length: 60 }, (_, i) =>
    `<span class="${i < Math.ceil(u.min / 60) ? 'brukt' : ''}${i >= 50 ? ' helg' : ''}${i === SPORRETIME / 60 ? ' fast' : ''}"></span>`).join('');
  const igjen = NORMAL - u.min;
  $('#igjen').textContent = igjen >= 0 ? `${varighet(igjen)} igjen` : `+${varighet(-igjen)}`;
}

function tegnKart(u) {
  const rutenett = Array.from({ length: 11 }, (_, i) => `<line x1="${i * 10}" y1="0" x2="${i * 10}" y2="66"/><line x1="0" y1="${i * 10}" x2="100" y2="${i * 10}"/>`).join('');
  const eiker = STEDER.map((s) => { const [x, y] = xy(s); return `<line x1="${SENTRUM[0]}" y1="${SENTRUM[1]}" x2="${x}" y2="${y}"/>`; }).join('');
  const spor = forrige && forrige !== u.sted
    ? `<polyline class="spor" points="${xy(sted(forrige)).join(',')} ${SENTRUM.join(',')} ${xy(sted(u.sted)).join(',')}" fill="none" stroke="var(--cyan)" stroke-width=".7"/>` : '';
  const noder = STEDER.map((s) => {
    const [x, y] = xy(s), her = s.id === u.sted, hoyre = x > 70;
    return `<g class="node" data-sted="${s.id}">
      <circle cx="${x}" cy="${y}" r="6" fill="transparent"/>
      ${her ? `<circle class="puls" cx="${x}" cy="${y}" r="1.8" fill="none" stroke="var(--cyan)" stroke-width=".5"/>` : ''}
      <circle cx="${x}" cy="${y}" r="${her ? 1.8 : 1.3}" fill="${her ? 'var(--cyan)' : s.id === 'stortinget' && !u.gjort.sporretime && u.min <= SPORRETIME ? 'var(--gul)' : '#3A5578'}"/>
      <text x="${hoyre ? x - 3 : x + 3}" y="${y + 1}" font-size="2.7" text-anchor="${hoyre ? 'end' : 'start'}" fill="${her ? 'var(--cyan)' : 'var(--dempet)'}">${s.kort.toUpperCase()}${her ? '' : ` ${reisetid(u.sted, s.id)}′`}</text>
    </g>`;
  }).join('');
  $('#kart').innerHTML = `
    <g stroke="#13233A" stroke-width=".25">${rutenett}</g>
    <path d="M0 52 Q12 48 20 54 T38 50 Q46 56 48 66 L0 66 Z M60 66 Q62 58 72 57 T92 60 L100 58 L100 66 Z" fill="#0B1D33" stroke="#1D3150" stroke-width=".4"/>
    <g stroke="#1D3150" stroke-width=".3" stroke-dasharray="1 1">${eiker}</g>
    <circle cx="${SENTRUM[0]}" cy="${SENTRUM[1]}" r=".8" fill="#3A5578"/>
    ${spor}${noder}`;
  $('#pos').textContent = sted(u.sted).kort.toUpperCase();
}

function tegnBrief(u) {
  const s = sted(u.sted);
  $('#brief-sted').textContent = s.ikon;
  $('#brief').innerHTML = `<h2>${s.navn}</h2>
    <div class="fra">${s.vert.navn} · ${s.vert.rolle}</div>
    <p class="replikk">${s.replikk}</p>
    <div class="handlinger">${s.handlinger.map((h) => {
      const gjort = u.gjort[h.id] && h.id !== 'deleger';
      const vent = h.id === 'sporretime' && u.min < SPORRETIME ? ' · VENT' : '';
      return `<button class="handling${gjort ? ' gjort' : ''}" data-handling="${h.id}"><span class="tid">${varighet(h.tid)}${vent}</span><span>${h.tekst}</span><span class="pil">▸</span></button>`;
    }).join('')}</div>`;
}

function tegnKonsoll(u) {
  const linjer = u.logg.map((l) => `<p><b>&gt; ${l.tid.toLowerCase()}</b> ${l.tekst}</p>`).join('');
  $('#konsoll').innerHTML = (siste ? `<p class="${siste.feil ? 'feil' : ''}">${siste.tekst}</p>` : '') + (linjer || '<p>&gt; venter på ordre_</p>');
}

kobleOpp((u, h) => {
  siste = null;
  if (h.feil) siste = { feil: true, tekst: `! ${h.feil}` };
  else if (h.til) { forrige = h.fra; siste = { tekst: `→ forflytning ${sted(h.fra).kort.toLowerCase()} – ${sted(h.til).kort.toLowerCase()} · ${varighet(h.reise)}` }; }
  else if (h.handling && h.ventet) siste = { tekst: `… ventet ${varighet(h.ventet)}` };
  else if (h.ny) forrige = null;
  tegnTopp(u); tegnKart(u); tegnBrief(u); tegnKonsoll(u);
});
