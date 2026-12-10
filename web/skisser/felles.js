// Felles for GUI-skissene: steder, folk, handlinger og en enkel ukeklokke.
// Skissene er ikke koblet til motoren; de viser bare hvordan Uka kan se ut og føles.
export const DAG = 600, NORMAL = 3000, MAKS = 3600, SPORRETIME = 1320;
export const DAGER = ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag'];

export const STEDER = [
  { id: 'kontoret', navn: 'Statsministerens kontor', kort: 'Kontoret', ikon: '📥', farge: '#C8553D', reise: 5, x: 52, y: 26,
    vert: { navn: 'Ida Berg', rolle: 'statssekretær', ansikt: '👩‍💼' },
    replikk: 'Seks saker venter, og strømsaken brenner. Hva tar du selv?',
    handlinger: [
      { id: 'strom', tekst: 'Ta strømsaken selv', tid: 240, effekt: 'Strømstøtten er lagt fram. LO jubler, NHO raser.' },
      { id: 'deleger', tekst: 'Send skolesaken til en ekspertgruppe', tid: 30, effekt: 'Skolesaken er ute av huset. I et år.' },
    ] },
  { id: 'stortinget', navn: 'Stortinget', kort: 'Stortinget', ikon: '🏛️', farge: '#8E5B9E', reise: 5, x: 52, y: 58,
    vert: { navn: 'Torild Haug', rolle: 'stortingspresident', ansikt: '👩‍⚖️' },
    replikk: 'Spørretimen starter onsdag klokka ti. Opposisjonen har skjerpet knivene.',
    handlinger: [
      { id: 'sporretime', tekst: 'Møt i spørretimen', tid: 60, storm: -0.3, effekt: 'Du parerte Frp på strømprisen. Salen lo.' },
      { id: 'sp', tekst: 'Forhandle budsjett med Sp', tid: 240, effekt: 'Sp vil ha 2 mrd. til landbruket. Dere er nær.' },
    ] },
  { id: 'finans', navn: 'Finansdepartementet', kort: 'Finans', ikon: '💰', farge: '#3C7A5A', reise: 5, x: 30, y: 46,
    vert: { navn: 'Erik Solheim Dahl', rolle: 'finansminister', ansikt: '👨‍💼' },
    replikk: 'Vi er 12 milliarder over handlingsregelen. Noe må gi seg.',
    handlinger: [
      { id: 'post', tekst: 'Kutt i veibudsjettet', tid: 60, effekt: 'Veibudsjettet kuttes med 3 mrd. Vestlandet merker det.' },
    ] },
  { id: 'ks', navn: 'KS-huset', kort: 'KS', ikon: '🏘️', farge: '#D08C2E', reise: 10, x: 22, y: 70,
    vert: { navn: 'Gunn Marit Lie', rolle: 'leder i KS', ansikt: '👩‍🦳' },
    replikk: 'Kommunene trenger 3 milliarder til eldreomsorg. Ellers blir det kutt.',
    handlinger: [
      { id: 'ks', tekst: 'Gi kommunene et tilbud', tid: 180, effekt: 'KS tok imot 2 mrd. Ordførerne er lunkne, men rolige.' },
    ] },
  { id: 'partiet', navn: 'Partikontoret', kort: 'Partiet', ikon: '📣', farge: '#B3261E', reise: 10, x: 72, y: 38,
    vert: { navn: 'Jonas Fjeld', rolle: 'partisekretær', ansikt: '🧔' },
    replikk: 'Grasrota er urolig etter skolesaken. De vil se deg.',
    handlinger: [
      { id: 'parti', tekst: 'Hold partimøte', tid: 240, kapital: 1, effekt: 'Stående applaus i Folkets hus. +1 kapital.' },
    ] },
  { id: 'medier', navn: 'NRK Marienlyst', kort: 'NRK', ikon: '📺', farge: '#2F5E8E', reise: 15, x: 14, y: 16,
    vert: { navn: 'Fredrik Solvang', rolle: 'programleder', ansikt: '🎙️' },
    replikk: 'Vi har plass i Dagsrevyen i kveld. Tør du?',
    handlinger: [
      { id: 'intervju', tekst: 'Stille i Dagsrevyen', tid: 120, storm: -0.8, effekt: 'Rolig intervju. Mediestormen legger seg litt.' },
    ] },
  { id: 'landet', navn: 'Ut i landet', kort: 'Landet', ikon: '✈️', farge: '#4A8FA8', reise: 180, x: 88, y: 82,
    vert: { navn: 'Ordfører i Bodø', rolle: 'Bodø kommune', ansikt: '🧑‍🌾' },
    replikk: 'Endelig! Vi har ventet på deg siden flommen.',
    handlinger: [
      { id: 'besok', tekst: 'Besøk Bodø', tid: 180, storm: -0.2, effekt: 'Bilder fra Bodø med gummistøvler. Nordland liker det.' },
    ] },
];
export const sted = (id) => STEDER.find((s) => s.id === id);
export const reisetid = (fra, til) => (fra === til ? 0 : sted(fra).reise + sted(til).reise);

export function klokke(min, kort = false) {
  const d = Math.min(Math.floor(min / DAG), 5), m = min - d * DAG;
  const t = `${String(8 + Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return kort ? { dag: DAGER[d], tid: t } : `${DAGER[d]} ${t}`;
}
export function varighet(min) {
  const t = Math.floor(min / 60), m = min % 60;
  return t && m ? `${t} t ${m} min` : t ? `${t} t` : `${m} min`;
}

export function nyUke() {
  return { min: 0, sted: 'kontoret', gjort: {}, kapital: 3, storm: 2.4, logg: [] };
}

// Reis til et sted. Gir { reise, fra } eller { feil }.
export function reis(u, til) {
  const r = reisetid(u.sted, til);
  if (u.min + r > MAKS) return { feil: 'Uka er full.' };
  const fra = u.sted;
  u.min += r; u.sted = til;
  return { reise: r, fra };
}

// Gjør en handling der du er. Spørretimen venter til onsdag kl. 10.
export function gjor(u, h) {
  if (u.gjort[h.id] && h.id !== 'deleger') return { feil: 'Det har du alt gjort denne uka.' };
  let start = u.min;
  if (h.id === 'sporretime') {
    if (u.min > SPORRETIME) return { feil: 'Spørretimen er over for denne uka.' };
    start = SPORRETIME;
  }
  if (start + h.tid > MAKS) return { feil: `Uka er full. Du trenger ${varighet(h.tid)}.` };
  const ventet = start - u.min;
  u.min = start + h.tid; u.gjort[h.id] = true;
  if (h.kapital) u.kapital = Math.min(5, u.kapital + h.kapital);
  if (h.storm) u.storm = Math.max(0, +(u.storm + h.storm).toFixed(1));
  u.logg.unshift({ tid: klokke(start), tekst: h.effekt });
  return { ok: true, ventet };
}

// Kobler klikk på [data-sted], [data-handling] og [data-ny] til uka. tegn(u, hendelse) tegner siden på nytt.
export function kobleOpp(tegn) {
  const u = nyUke();
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-sted], [data-handling], [data-ny]');
    if (!el) return;
    if (el.dataset.ny !== undefined) { Object.assign(u, nyUke()); tegn(u, { ny: true }); return; }
    if (el.dataset.sted) {
      if (el.dataset.sted === u.sted) { tegn(u, {}); return; }
      tegn(u, { ...reis(u, el.dataset.sted), til: el.dataset.sted });
      return;
    }
    const h = sted(u.sted).handlinger.find((x) => x.id === el.dataset.handling);
    tegn(u, { ...gjor(u, h), handling: h });
  });
  tegn(u, { start: true });
  return u;
}
