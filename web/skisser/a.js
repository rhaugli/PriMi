// Skisse A: Avisen. Uka som en avisside: tidslinjal, trykt kart, stedet som en artikkel og de andre stedene som en indeks.
import { STEDER, sted, kobleOpp, klokke, varighet, reisetid, MAKS, NORMAL, SPORRETIME } from './felles.js';

const $ = (s) => document.querySelector(s);
const pst = (min) => `${(min / MAKS) * 100}%`;
const xy = (s) => [s.x, s.y * 0.72];
let forrige = null;

function tegnKart(u) {
  const her = sted(u.sted);
  const gater = [[8, 20, 60, 14], [20, 48, 74, 24], [24, 38, 70, 40], [44, 6, 56, 56], [10, 32, 34, 50], [60, 14, 92, 34]]
    .map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#1A191730" stroke-width=".5"/>`).join('');
  const reise = forrige && forrige !== u.sted
    ? (() => { const [a, b] = xy(sted(forrige)), [c, d] = xy(her); return `<line class="reise-linje" x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="var(--rod)" stroke-width=".8"/>`; })() : '';
  const steder = STEDER.map((s) => {
    const [x, y] = xy(s), dette = s.id === u.sted, hoyre = x > 70;
    return `<g data-sted="${s.id}" style="cursor:pointer">
      <rect x="${x - 6}" y="${y - 5}" width="${hoyre ? 6 : 30}" height="10" fill="transparent"/>
      ${dette ? `<circle cx="${x}" cy="${y}" r="3.6" fill="none" stroke="var(--rod)" stroke-width=".8"/>` : ''}
      <rect x="${x - 1.3}" y="${y - 1.3}" width="2.6" height="2.6" fill="${dette ? 'var(--rod)' : 'var(--blekk)'}"/>
      <text x="${hoyre ? x - 4.5 : x + 4.5}" y="${y + 1.3}" font-size="3.6" font-weight="${dette ? 900 : 600}" text-anchor="${hoyre ? 'end' : 'start'}">${s.kort}${s.id === 'landet' ? ' ✈' : ''}</text>
    </g>`;
  }).join('');
  $('#kart').innerHTML = `
    <defs><pattern id="skr" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.6" stroke="#1A191722" stroke-width=".5"/></pattern></defs>
    <path d="M0 72 L0 58 Q10 56 18 61 T34 57 Q42 62 46 72 Z M56 72 Q58 64 66 62 T84 66 L84 72 Z" fill="var(--vann)"/>
    <path d="M0 72 L0 58 Q10 56 18 61 T34 57 Q42 62 46 72 Z M56 72 Q58 64 66 62 T84 66 L84 72 Z" fill="url(#skr)"/>
    <text x="30" y="68" font-size="3" font-style="italic" fill="var(--dempet)">Oslofjorden</text>
    ${gater}${reise}${steder}`;
  $('#kart-tekst').textContent = forrige && forrige !== u.sted
    ? `Kart: Reisen fra ${sted(forrige).kort.toLowerCase()} tok ${varighet(reisetid(forrige, u.sted))}.`
    : 'Kart: Trykk på et sted for å reise dit.';
}

function tegnLinjal(u) {
  const igjen = NORMAL - u.min;
  $('#linjal').innerHTML = `
    <div class="linjal-bar"><div class="helg"></div><div class="fylt" style="width:${pst(u.min)}"></div><div class="fast" style="left:${pst(SPORRETIME)}"></div></div>
    <div class="linjal-dager mono"><span>Man</span><span>Tir</span><span>Ons</span><span>Tor</span><span>Fre</span><span>Helg</span></div>
    <div class="linjal-tekst mono"><span class="${igjen < 0 ? 'rod' : ''}">${igjen >= 0 ? `${varighet(igjen)} igjen` : `${varighet(-igjen)} i helgen`}</span><span class="rod">▍Spørretime ons 10</span></div>`;
}

function tegnArtikkel(u) {
  const s = sted(u.sted);
  $('#artikkel').innerHTML = `
    <span class="kicker mono">${s.ikon} Du er på ${s.kort}</span>
    <h2>${s.navn}</h2>
    <p class="sitat">«${s.replikk}»<small>— ${s.vert.navn}, ${s.vert.rolle}</small></p>
    <div class="handlinger">${s.handlinger.map((h) => {
      const gjort = u.gjort[h.id] && h.id !== 'deleger';
      const vent = h.id === 'sporretime' && u.min < SPORRETIME ? ' (venter til ons 10)' : '';
      return `<button class="handling${gjort ? ' gjort' : ''}" data-handling="${h.id}"><span>${h.tekst}</span><span class="prikk"></span><span class="tid">${varighet(h.tid)}${vent}</span></button>`;
    }).join('')}</div>`;
}

function tegnIndeks(u) {
  $('#indeks').innerHTML = '<h3>Andre steder · reisetid</h3>' + STEDER.filter((s) => s.id !== u.sted)
    .map((s) => `<button class="indeks" data-sted="${s.id}">${s.kort}<span>${varighet(reisetid(u.sted, s.id))}</span></button>`).join('');
  $('#siste').innerHTML = `<h3 class="mono" style="font-weight:500;margin:0 0 6px">Siste nytt</h3>` +
    (u.logg.length ? u.logg.map((l) => `<p><b>${l.tid}</b>${l.tekst}</p>`).join('') : '<p style="color:var(--dempet)">Ingenting på trykk ennå denne uka.</p>');
}

const melding = (tekst, feil = false) => { const m = $('#melding'); m.textContent = tekst; m.className = 'melding' + (feil ? ' feil' : ''); };

kobleOpp((u, h) => {
  if (h.feil) melding(h.feil, true);
  else if (h.til) { forrige = h.fra; melding(''); }
  else if (h.handling) melding(h.ventet ? `Du ventet ${varighet(h.ventet)}. ${h.handling.effekt}` : h.handling.effekt);
  else if (h.ny) { forrige = null; melding('Ny uke. Mandag morgen.'); }
  else melding('');
  $('#dato').textContent = klokke(u.min);
  $('#kapital').textContent = `Kapital ${'●'.repeat(u.kapital)}${'○'.repeat(5 - u.kapital)}`;
  tegnLinjal(u); tegnKart(u); tegnArtikkel(u); tegnIndeks(u);
});
