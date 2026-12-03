// Husholdningene: vanlige folk som viser hva politikken betyr for lommeboka og hverdagen.
// Ren logikk uten DOM. Påvirker ikke simuleringen: det er en linse på tallene, regnet ut fra
// nøkkeltallene nå mot da spilleren tok over (S.logg[0]), og fra spakene mot standard.

const klem = (v, a, b) => Math.min(b, Math.max(a, v));

// Hva husholdningen betaler per kWh, med nettleie utenom, avgift og moms.
function stromPris(S, pris, elavgiftOre, medStotte) {
  let p = pris;
  if (medStotte && S.formler.some((f) => f.formel === 'norgespris')) p = 0.4;
  else if (medStotte && S.formler.some((f) => f.formel === 'stromstotte')) p -= 0.9 * Math.max(0, p - 0.75);
  return (p + elavgiftOre / 100) * 1.25;
}

const BOM = [-1, -0.5, 0, 0.3]; // bompenger-reformen: fjernet, halvert, dagens, økt

export function regnHusholdning(M, S, h) {
  const na = S.sisteVis, fra = S.logg[0].vis;
  const sp = (id) => S.spaker[id] - M.spakMap[id].standard;
  const poster = [];
  const legg = (tema, navn, kr) => { if (Math.abs(kr) >= 1) poster.push({ tema, navn, kr }); };

  legg('lonn', 'Lønn mot prisene', h.netto * (na.kjopekraft - fra.kjopekraft) / 100);
  if (h.skattbar) legg('skatt', 'Inntektsskatt', -h.skattbar * sp('spak_inntektsskatt') / 100 / 12);
  const dRente = na.styringsrente - fra.styringsrente;
  if (h.lan) legg('rente', 'Renter på lånet', -h.lan * dRente / 100 / 12);
  if (h.husleie) legg('rente', 'Husleie (følger renten)', -h.husleie * 0.03 * dRente);
  if (h.kwh) {
    const elNa = M.spakMap.spak_elavgift.standard + sp('spak_elavgift');
    const nyPris = stromPris(S, na.strompris, elNa, true);
    const gammel = stromPris(S, fra.strompris, M.spakMap.spak_elavgift.standard, false);
    legg('strom', 'Strømregningen', -h.kwh / 12 * (nyPris - gammel));
  }
  if (h.mat) {
    const m0 = M.spakMap.spak_matmoms.standard;
    legg('mat', 'Mat (matmomsen)', -h.mat * ((1 + S.spaker.spak_matmoms / 100) / (1 + m0 / 100) - 1));
  }
  if (h.drivstoff) legg('drivstoff', 'Drivstoff', -h.drivstoff * sp('spak_drivstoff') * 1.25);
  if (h.bom) legg('bom', 'Bompenger', -h.bom * (BOM[S.spaker.spak_bompenger] - BOM[M.spakMap.spak_bompenger.standard]));
  if (h.trygd) legg('trygd', 'Pensjon og trygd', h.trygd * sp('spak_trygd') / 600);
  if (h.landbruk) legg('landbruk', 'Landbruksstøtte', h.landbruk * sp('spak_landbruk'));
  const sum = poster.reduce((s, p) => s + p.kr, 0);

  // Hverdagen utenom penger: endring siden start, målt i «typiske utslag» (skala) for tallet.
  const hverdag = Object.entries(h.hensyn || {}).map(([id, w]) => {
    const v = M.visningMap[id];
    const d = na[id] - fra[id];
    return { tema: id, navn: v.navn, na: na[id], fra: fra[id], vis: v, verdi: w * d / v.skala };
  });
  const score = hverdag.reduce((s, x) => s + x.verdi, 0);
  const stemning = klem(3 * sum / h.netto + 0.4 * score, -1, 1);

  // Det som betyr mest for dem akkurat nå, bestemmer hva de sier.
  const kand = poster.map((p) => ({ tema: p.tema, vekt: 3 * p.kr / h.netto, kr: p.kr }))
    .concat(hverdag.map((x) => ({ tema: x.tema, vekt: 0.4 * x.verdi })));
  const viktigst = kand.reduce((a, b) => (Math.abs(b.vekt) > Math.abs(a?.vekt ?? 0) ? b : a), null);
  const tema = viktigst && Math.abs(viktigst.vekt) >= 0.03 ? viktigst : null;

  return { h, poster, sum, hverdag, stemning, tema };
}

export function sitat(tekster, S, r) {
  const nokkel = r.tema ? r.tema.tema + (r.tema.vekt > 0 ? '+' : '-') : 'rolig';
  const liste = tekster.sitater[nokkel] || tekster.sitater.rolig;
  const t = liste[(S.kvartal + r.h.id.length) % liste.length];
  const kr = Math.round(Math.abs(r.tema?.kr ?? 0) / 10) * 10;
  return t.replace('{kr}', kr.toLocaleString('nb-NO'));
}

export function stemmeTekst(stemning) {
  if (stemning > 0.3) return 'Stemmer nok på deg';
  if (stemning > 0.05) return 'Vurderer å stemme på deg';
  if (stemning > -0.2) return 'Har ikke bestemt seg';
  if (stemning > -0.5) return 'Heller mot opposisjonen';
  return 'Stemmer ikke på deg igjen';
}

export function ansiktFor(stemning) {
  return stemning > 0.2 ? '😊' : stemning > -0.2 ? '😐' : stemning > -0.5 ? '😟' : '😠';
}
