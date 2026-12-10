// Rundeklokken for multiplayer. Ren logikk uten DOM og uten nett: serveren (og testene) bruker den.
// Et kvartal er tre måneder. Hver måned er en fase med frist. Når alle har trykket «Klar», eller
// fristen går ut, går spillet videre. De som ikke rakk det, får trekkene sine tatt av autopiloten.

export const TEMPO = {
  dag: { navn: 'Én måned per døgn', ms: 24 * 3600 * 1000 },
  time: { navn: 'Én måned per time', ms: 3600 * 1000 },
  ti: { navn: 'Én måned per ti minutter', ms: 10 * 60 * 1000 },
  lyn: { navn: 'Lynspill: ett minutt per måned', ms: 60 * 1000 },
};

// Hva som skjer i hver måned. «tillatt» er trekkene som kan gjøres da. Simuleringen kjøres når måned 3 er over.
export const MANEDER = [
  { navn: 'Innboks og utspill', tekst: 'Nye saker kommer inn. Statsministeren tar eller delegerer dem. Opposisjonen kommer med utspill, og ordførerne sender krav og lobbyister.',
    tillatt: ['velg', 'angre', 'reis', 'sporretime', 'intervju', 'partiet', 'besok', 'utspill', 'krav', 'mistillit', 'kommuneKrav', 'eiendomsskatt', 'lobby', 'allianse'] },
  { navn: 'Forhandlinger', tekst: 'Budsjett, reformer og KS-forhandlinger. Partiene setter prisen for støtten sin og kan fremme mistillit.',
    tillatt: ['velg', 'angre', 'reis', 'sporretime', 'intervju', 'partiet', 'besok', 'spak', 'nullstill', 'budsjettAvtale', 'reformTrinn', 'reformAvtale', 'forkast', 'ksTilbud', 'kommuneKrav', 'eiendomsskatt', 'krav', 'mistillit', 'stem', 'allianse'] },
  { navn: 'Vedtak', tekst: 'Reformene legges frem, og partiene stemmer. Når måneden er over, telles stemmene, kvartalet avsluttes og avisen kommer.',
    tillatt: ['velg', 'angre', 'reis', 'sporretime', 'intervju', 'partiet', 'besok', 'reformTrinn', 'reformAvtale', 'leggFrem', 'forkast', 'eiendomsskatt', 'stem'] },
];

export function lovligNa(trekk, maned) {
  return MANEDER[maned].tillatt.includes(trekk.t);
}

// Runden er { kvartal, maned, start, tempo, klar: { spillerId: true } }.
export function nyRunde(tempo, na) {
  return { kvartal: 0, maned: 0, start: na, tempo, klar: {} };
}

export function frist(runde) {
  return runde.start + TEMPO[runde.tempo].ms;
}

// Skal runden videre nå? Ja hvis alle spillerne er klare, eller fristen er passert.
export function skalVidere(runde, spillere, na) {
  return na >= frist(runde) || spillere.every((id) => runde.klar[id]);
}

// Gå til neste måned. Returnerer hvem som må få autopilot (ikke klare), og om kvartalet skal simuleres.
export function videre(runde, spillere, na) {
  const autopilot = spillere.filter((id) => !runde.klar[id]);
  const simuler = runde.maned === 2;
  const neste = simuler
    ? { ...runde, kvartal: runde.kvartal + 1, maned: 0, start: na, klar: {} }
    : { ...runde, maned: runde.maned + 1, start: na, klar: {} };
  return { runde: neste, autopilot, simuler };
}

// «2 t 14 min igjen», til nedtellingen i grensesnittet.
export function igjen(runde, na) {
  const ms = Math.max(0, frist(runde) - na);
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `${min} min igjen`;
  const t = Math.floor(min / 60);
  if (t < 24) return `${t} t ${min % 60} min igjen`;
  return `${Math.floor(t / 24)} d ${t % 24} t igjen`;
}
