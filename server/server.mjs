// PriMi-serveren for flerspiller. Node uten rammeverk og uten avhengigheter. nginx sender /api/ hit.
// Spillerne identifiseres med et hemmelig token som nettleseren får når den blir med (header X-Spiller).
// Cloudflare Access foran nettstedet avgjør hvem som slipper inn i det hele tatt.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { kompiler } from '../web/motor.js';
import { Spillverden } from './spill.mjs';
import { Dagens } from './dagens.mjs';

const PORT = +process.env.PORT || 8081;
const DB = process.env.PRIMI_DB || new URL('../data/primi.db', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const MAKS_BODY = 4096;
const MAKS_BODY_DAGENS = 32768; // hele årets trekk i Dagens utfordring

const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
function modell(alle) {
  return kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), {
    saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker],
    stortinget: les('innhold/stortinget.json'), kommuner: les('innhold/kommuner.json'),
    kommunerAlle: les('innhold/kommuner-alle.json'), scenarier: les('innhold/scenarier.json'), aktuelt: les('innhold/aktuelt.json'), alleKommuner: alle,
  });
}

// Varsler går via containeren primi-varsel, som er den eneste som når internett (ntfy.sh).
// Selve spillserveren har ingen vei ut. Uten PRIMI_VARSEL sendes ingenting.
const VARSEL = process.env.PRIMI_VARSEL;
const ADRESSE = process.env.PRIMI_URL || 'https://primi.volleberg.no';
function varsle(emne, tekst, kode) {
  if (!VARSEL) return;
  fetch(VARSEL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ emne, tittel: `PriMi · spill ${kode}`, tekst, lenke: `${ADRESSE}/#spill=${kode}` }) })
    .then((r) => { if (!r.ok) console.error('Varsel avvist:', r.status); })
    .catch((e) => console.error('Varsel feilet:', e.message));
}

const db = new DatabaseSync(DB);
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;');
const verden = new Spillverden(db, { standard: modell(false), alle: modell(true) }, () => Date.now(), varsle);
const dagens = new Dagens(db, verden.modeller.standard);

// Enkel fartsgrense per klient: 120 forespørsler i minuttet, 10 nye spill i timen.
const bøtter = new Map();
function forMange(nokkel, maks, ms) {
  const na = Date.now();
  const b = bøtter.get(nokkel) || { n: 0, start: na };
  if (na - b.start > ms) { b.n = 0; b.start = na; }
  b.n++;
  bøtter.set(nokkel, b);
  return b.n > maks;
}
setInterval(() => { const na = Date.now(); for (const [k, b] of bøtter) if (na - b.start > 3600e3) bøtter.delete(k); }, 600e3).unref();

function svar(res, kode, data) {
  const body = JSON.stringify(data);
  res.writeHead(kode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function lesBody(req, maks = MAKS_BODY) {
  return new Promise((ok, feil) => {
    let n = 0;
    const deler = [];
    // For store forespørsler leses ferdig og kastes, så klienten får et ordentlig svar.
    req.on('data', (d) => { n += d.length; if (n <= maks) deler.push(d); });
    req.on('end', () => { if (n > maks) feil(new Error('for stor')); });
    req.on('end', () => { if (n > maks) return; try { ok(n ? JSON.parse(Buffer.concat(deler).toString('utf8')) : {}); } catch { feil(new Error('ugyldig JSON')); } });
    req.on('error', feil);
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const klient = req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || req.socket.remoteAddress;
    if (forMange(klient, 120, 60e3)) return svar(res, 429, { feil: 'For mange forespørsler. Vent litt.' });
    const token = req.headers['x-spiller'] || '';
    const del = url.pathname.split('/').filter(Boolean); // ['api', 'spill', KODE, handling]
    if (del[0] !== 'api') return svar(res, 404, { feil: 'Finnes ikke.' });
    if (del[1] === 'helse') return svar(res, 200, { ok: true });
    // Dagens utfordring: POST /api/dagens sender inn et resultat, GET /api/dagens/DATO?id=… viser hvordan det gikk.
    if (del[1] === 'dagens') {
      if (req.method === 'POST' && del.length === 2) {
        if (forMange('dagens:' + klient, 30, 3600e3)) return svar(res, 429, { feil: 'For mange innsendinger. Vent litt.' });
        const r = dagens.send(await lesBody(req, MAKS_BODY_DAGENS));
        return svar(res, r.feil ? 400 : 200, r);
      }
      if (req.method === 'GET' && del.length === 3) {
        const r = dagens.status(del[2], url.searchParams.get('id'));
        return svar(res, r.feil ? 400 : 200, r);
      }
      return svar(res, 405, { feil: 'Ikke tillatt.' });
    }
    if (del[1] !== 'spill') return svar(res, 404, { feil: 'Finnes ikke.' });

    if (req.method === 'POST' && del.length === 2) {
      if (forMange('opprett:' + klient, 10, 3600e3)) return svar(res, 429, { feil: 'Du har opprettet mange spill. Vent en time.' });
      const b = await lesBody(req);
      const r = verden.opprett(b);
      return svar(res, r.feil ? 400 : 200, r);
    }
    const kode = String(del[2] || '').toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(kode)) return svar(res, 404, { feil: 'Ugyldig spillkode.' });
    const fra = +url.searchParams.get('fra') || 0;

    if (req.method === 'GET' && del.length === 3) {
      const r = verden.status(kode, token, fra);
      return svar(res, r.feil ? 404 : 200, r);
    }
    if (req.method !== 'POST' || del.length !== 4) return svar(res, 405, { feil: 'Ikke tillatt.' });
    const b = await lesBody(req);
    let r;
    switch (del[3]) {
      case 'bli-med': r = verden.bliMed(kode, b); break;
      case 'plass': r = verden.byttPlass(kode, token, b.plass); break;
      case 'start': r = verden.start(kode, token); break;
      case 'trekk': r = verden.trekk(kode, token, b.trekk); break;
      case 'klar': r = verden.klar(kode, token, b.klar !== false); break;
      case 'varsel': r = verden.varsel(kode, token, b.pa !== false); break;
      default: return svar(res, 404, { feil: 'Finnes ikke.' });
    }
    if (r.feil) return svar(res, 400, r);
    // Svar med oppdatert status, så nettleseren slipper en ekstra runde.
    const t = r.token || token;
    return svar(res, 200, { ...r, status: verden.status(kode, t, b.fra ?? fra) });
  } catch (e) {
    if (/for stor|ugyldig JSON/.test(e.message)) return svar(res, 400, { feil: 'Ugyldig forespørsel.' });
    console.error(e);
    return svar(res, 500, { feil: 'Noe gikk galt på serveren.' });
  }
});

// Klokken: sjekk fristene hvert femte sekund. Rydd gamle spill en gang i døgnet.
setInterval(() => { try { verden.tikkAlle(); } catch (e) { console.error('Klokken:', e); } }, 5000);
setInterval(() => { try { verden.rydd(); dagens.rydd(); } catch (e) { console.error('Rydding:', e); } }, 24 * 3600e3);

server.requestTimeout = 10e3;
server.headersTimeout = 10e3;
server.listen(PORT, () => console.log(`PriMi-server på port ${PORT}, database ${DB}`));
