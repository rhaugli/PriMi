// Dagens utfordring på serveren: ta imot resultater, sjekk dem, og svar med hvordan andre spilte.
// Serveren stoler ikke på poengene fra nettleseren. Den spiller av trekkene med den samme motoren og regner selv.
// Første innsending per spiller og dag teller. Ingen HTTP her, så testene kan bruke den direkte.
import * as motor from '../web/motor.js';

const MAKS_TREKK = 600;
const rensNavn = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 30);

export class Dagens {
  constructor(db, M, klokke = () => Date.now()) {
    this.db = db;
    this.M = M;
    this.na = klokke;
    db.exec(`
      CREATE TABLE IF NOT EXISTS dagens (dato TEXT NOT NULL, id TEXT NOT NULL, navn TEXT NOT NULL, poeng INTEGER NOT NULL,
        ettermale INTEGER NOT NULL, velgere INTEGER NOT NULL, oppslutning REAL NOT NULL, valg TEXT NOT NULL, tid INTEGER NOT NULL,
        PRIMARY KEY (dato, id));
    `);
  }

  // I dag eller i går (norsk tid), så et spill som startet før midnatt kan sendes inn etterpå.
  gyldigDato(dato) {
    return typeof dato === 'string' && [motor.dagensDato(this.na()), motor.dagensDato(this.na() - 864e5)].includes(dato);
  }

  send({ dato, id, navn, trekk } = {}) {
    if (!this.gyldigDato(dato)) return { feil: 'Utfordringen for den dagen er stengt.' };
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) return { feil: 'Ugyldig spiller.' };
    if (!Array.isArray(trekk) || trekk.length > MAKS_TREKK) return { feil: 'Ugyldige trekk.' };
    const finnes = this.db.prepare('SELECT 1 FROM dagens WHERE dato = ? AND id = ?').get(dato, id);
    if (finnes) return this.status(dato, id);
    let S;
    try {
      S = motor.spillAv(this.M, motor.dagensOppsett(this.M, dato), trekk);
    } catch {
      return { feil: 'Trekkene stemmer ikke med dagens utfordring. Har du en gammel versjon av spillet? Last siden på nytt.' };
    }
    if (!S.ferdig) return { feil: 'Spillet er ikke ferdig.' };
    const r = motor.dagensResultat(this.M, S);
    this.db.prepare('INSERT OR IGNORE INTO dagens (dato, id, navn, poeng, ettermale, velgere, oppslutning, valg, tid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(dato, id, rensNavn(navn) || 'Anonym', r.poeng, r.ettermale, r.velgere, r.oppslutning, JSON.stringify(motor.dagensValg(S)), this.na());
    return this.status(dato, id);
  }

  // Hvordan det gikk for alle: antall, snitt, topp 10, din plass, og hva folk valgte i hver sak.
  status(dato, id = null) {
    if (typeof dato !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dato)) return { feil: 'Ugyldig dato.' };
    const rader = this.db.prepare('SELECT id, navn, poeng, ettermale, velgere, valg FROM dagens WHERE dato = ? ORDER BY poeng DESC, tid').all(dato);
    const valg = {};
    for (const r of rader) for (const [sak, v] of Object.entries(JSON.parse(r.valg))) {
      valg[sak] ||= {};
      valg[sak][v] = (valg[sak][v] || 0) + 1;
    }
    const i = id ? rader.findIndex((r) => r.id === id) : -1;
    const meg = i >= 0 ? rader[i] : null;
    return {
      dato,
      antall: rader.length,
      snitt: rader.length ? Math.round(rader.reduce((s, r) => s + r.poeng, 0) / rader.length) : null,
      topp: rader.slice(0, 10).map((r, n) => ({ plass: n + 1, navn: r.navn, poeng: r.poeng, meg: r.id === id })),
      meg: meg && {
        plass: rader.findIndex((r) => r.poeng === meg.poeng) + 1,
        bedreEnn: rader.length > 1 ? rader.filter((r) => r.poeng < meg.poeng).length / (rader.length - 1) : null,
        poeng: meg.poeng, ettermale: meg.ettermale, velgere: meg.velgere, valg: JSON.parse(meg.valg),
      },
      valg,
    };
  }

  // Hold bare de siste 60 dagene.
  rydd() {
    this.db.prepare('DELETE FROM dagens WHERE dato < ?').run(motor.dagensDato(this.na() - 60 * 864e5));
  }
}
