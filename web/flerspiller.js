// Nettverksdelen av flerspiller: snakker med serveren under /api/. All spillogikk ligger i motor.js,
// og nettleseren bygger tilstanden selv fra frø og trekk, akkurat som serveren.

const LAGER = 'primi-flerspiller-v1';

// Spillene du er med i, med hemmelig token per spill: { KODE: { token, navn, sist } }.
export function mineSpill() {
  try { return JSON.parse(localStorage.getItem(LAGER)) || {}; } catch { return {}; }
}
export function huskSpill(kode, data) {
  const alle = mineSpill();
  alle[kode] = { ...alle[kode], ...data, sist: Date.now() };
  try { localStorage.setItem(LAGER, JSON.stringify(alle)); } catch { /* privat modus */ }
}
export function glemSpill(kode) {
  const alle = mineSpill();
  delete alle[kode];
  try { localStorage.setItem(LAGER, JSON.stringify(alle)); } catch { /* privat modus */ }
}

async function api(metode, sti, body, token) {
  try {
    const r = await fetch('api/' + sti, {
      method: metode,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Spiller': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    let data;
    try { data = await r.json(); } catch { data = {}; }
    if (!r.ok && !data.feil) data.feil = `Serveren svarte ${r.status}.`;
    return data;
  } catch {
    // Utløpt innlogging hos Cloudflare gir en omdirigering som fetch ikke kan følge.
    return { feil: 'Får ikke kontakt med serveren. Sjekk nettet, eller last siden på nytt for å logge inn igjen.', nett: true };
  }
}

export const opprett = (b) => api('POST', 'spill', b);
export const hentStatus = (kode, token, fra = 0) => api('GET', `spill/${kode}?fra=${fra}`, null, token);
export const bliMed = (kode, b) => api('POST', `spill/${kode}/bli-med`, b);
export const handling = (kode, token, h, body = {}) => api('POST', `spill/${kode}/${h}`, body, token);
// Dagens utfordring
export const sendDagens = (b) => api('POST', 'dagens', b);
export const hentDagens = (dato, id) => api('GET', `dagens/${dato}?id=${encodeURIComponent(id)}`);

// «2 t 14 min igjen». forskjell: serverens klokke minus vår.
export function igjenTekst(frist, forskjell = 0) {
  const ms = Math.max(0, frist - (Date.now() + forskjell));
  const min = Math.ceil(ms / 60000);
  if (ms < 60000) return `${Math.ceil(ms / 1000)} sek igjen`;
  if (min < 60) return `${min} min igjen`;
  const t = Math.floor(min / 60);
  if (t < 24) return `${t} t ${min % 60} min igjen`;
  return `${Math.floor(t / 24)} d ${t % 24} t igjen`;
}
