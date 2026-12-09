// Flerspillerspillene: lobby, plasser, trekk, klokke og autopilot. Ingen HTTP her, så testene kan bruke den direkte.
// Serveren holder fasiten. Tilstanden bygges alltid fra frø og trekk med den samme motoren som nettleseren bruker.
// Lagring: SQLite (node:sqlite) med tabellene spill, spillere og trekk.
import { randomBytes } from 'node:crypto';
import * as motor from '../web/motor.js';
import { TEMPO, MANEDER, lovligNa, nyRunde, frist, skalVidere, videre } from '../web/runde.js';

const KODETEGN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // uten 0/O og 1/I
const MAKS_SPILLERE = 40;
const MAKS_TREKK_BYTES = 1500;

// Hvor lang tid som er igjen, til varslene: «om 24 timer», «om 10 minutter».
function omTekst(ms) {
  const min = Math.round(ms / 60000);
  if (min >= 120) return `om ${Math.round(min / 60)} timer`;
  return `om ${min} minutt${min === 1 ? '' : 'er'}`;
}

const kode = (n) => [...randomBytes(n)].map((b) => KODETEGN[b % KODETEGN.length]).join('');
const nyttToken = () => randomBytes(24).toString('base64url');
// Navn: vanlig tekst, maks 30 tegn. Vises alltid escapet i nettleseren.
const rensNavn = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 30);

export class Spillverden {
  // modeller: { standard: M, alle: M } fra kompiler. db: DatabaseSync.
  // varsle(emne, tekst, kode): sender et varsel til mobilen (ntfy). Uten den sendes ingenting.
  constructor(db, modeller, klokke = () => Date.now(), varsle = () => {}) {
    this.db = db;
    this.modeller = modeller;
    this.na = klokke;
    this.varsle = varsle;
    this.cache = new Map();
    db.exec(`
      CREATE TABLE IF NOT EXISTS spill (kode TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, endret INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS spillere (token TEXT PRIMARY KEY, id TEXT NOT NULL, kode TEXT NOT NULL, navn TEXT NOT NULL, plass TEXT NOT NULL, sist INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS spillere_kode ON spillere(kode);
      CREATE TABLE IF NOT EXISTS trekk (kode TEXT NOT NULL, nr INTEGER NOT NULL, spiller TEXT NOT NULL, tid INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kode, nr));
    `);
    // Varsler kom i v0.5: emnet i ntfy per spiller (hemmelig, tilfeldig), eller null.
    if (!db.prepare('PRAGMA table_info(spillere)').all().some((c) => c.name === 'varsel')) db.exec('ALTER TABLE spillere ADD COLUMN varsel TEXT');
  }

  // ---------- Lagring ----------

  #hentRec(k) {
    const rad = this.db.prepare('SELECT data FROM spill WHERE kode = ?').get(k);
    return rad ? JSON.parse(rad.data) : null;
  }
  #lagreRec(rec) {
    rec.endret = this.na();
    rec.versjon = (rec.versjon || 0) + 1;
    this.db.prepare('INSERT INTO spill (kode, data, status, endret) VALUES (?, ?, ?, ?) ON CONFLICT(kode) DO UPDATE SET data = excluded.data, status = excluded.status, endret = excluded.endret')
      .run(rec.kode, JSON.stringify(rec), rec.status, rec.endret);
  }
  #spillere(k) {
    return this.db.prepare('SELECT id, navn, plass, varsel FROM spillere WHERE kode = ? ORDER BY rowid').all(k).map((r) => ({ id: r.id, navn: r.navn, plass: JSON.parse(r.plass), varsel: r.varsel }));
  }
  // Send samme varsel til spillerne som vil ha varsler. hvem: filter på spillerne.
  #varsleAlle(k, tekst, hvem = () => true) {
    for (const s of this.#spillere(k)) if (s.varsel && hvem(s)) {
      try { this.varsle(s.varsel, tekst, k); } catch (e) { console.error('Varsel:', e.message); }
    }
  }
  spiller(k, token) {
    if (typeof token !== 'string' || !token) return null;
    const r = this.db.prepare('SELECT id, navn, plass, varsel FROM spillere WHERE kode = ? AND token = ?').get(k, token);
    if (!r) return null;
    this.db.prepare('UPDATE spillere SET sist = ? WHERE token = ?').run(this.na(), token);
    return { id: r.id, navn: r.navn, plass: JSON.parse(r.plass), varsel: r.varsel };
  }

  // Spillet i minnet: posten, modellen, tilstanden og alle trekkene. Bygges fra trekkene ved behov.
  #last(k) {
    if (this.cache.has(k)) return this.cache.get(k);
    const rec = this.#hentRec(k);
    if (!rec) return null;
    const M = rec.alleKommuner ? this.modeller.alle : this.modeller.standard;
    const g = { rec, M, S: null, trekk: [] };
    if (rec.status !== 'lobby') {
      g.trekk = this.db.prepare('SELECT data FROM trekk WHERE kode = ? ORDER BY nr').all(k).map((r) => JSON.parse(r.data));
      g.S = motor.spillAv(M, rec.oppsett, g.trekk, { hopp: true });
    }
    this.cache.set(k, g);
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    return g;
  }
  #leggTil(g, spillerId, tr) {
    const nr = g.trekk.length;
    this.db.prepare('INSERT INTO trekk (kode, nr, spiller, tid, data) VALUES (?, ?, ?, ?, ?)').run(g.rec.kode, nr, spillerId, this.na(), JSON.stringify(tr));
    g.trekk.push(tr);
  }

  // ---------- Roller ----------

  plasser(M) {
    return {
      partier: M.ting.partier.map((p) => ({ id: p.id, navn: p.navn, kort: p.kort, farge: p.farge })),
      kommuner: M.kommuner.map((k) => ({ id: k.id, navn: k.navn, fylke: k.fylke, innbyggere: k.innbyggere, profil: !!k.profil })),
    };
  }
  #gyldigPlass(M, p) {
    if (p?.parti && M.ting.partier.some((q) => q.id === p.parti)) return { parti: p.parti };
    if (p?.kommune && M.kommuneMap[p.kommune]) return { kommune: p.kommune };
    return null;
  }
  // Rollen følger plassen: partiet som har regjeringsmakt, har statsministeren. Den kan skifte ved mistillit.
  rolle(g, plass) {
    if (plass.kommune) return { rolle: 'ordforer', kommune: plass.kommune };
    const regj = g.S ? motor.regjeringsParti(g.M, g.S).id : g.rec.regjering;
    return plass.parti === regj ? { rolle: 'statsminister' } : { rolle: 'opposisjon', parti: plass.parti };
  }

  // ---------- Lobby ----------

  opprett({ navn, tempo = 'dag', regjering = 'ap', plass, alleKommuner = false, scenario = 'tilfeldig' }) {
    if (!TEMPO[tempo]) return { feil: 'Ukjent tempo.' };
    const M = alleKommuner ? this.modeller.alle : this.modeller.standard;
    if (!M.ting.partier.some((p) => p.id === regjering)) return { feil: 'Ukjent parti.' };
    if (scenario !== 'tilfeldig' && !M.scenarioMap[scenario]) return { feil: 'Ukjent scenario.' };
    const aktive = this.db.prepare("SELECT COUNT(*) AS n FROM spill WHERE status != 'ferdig'").get().n;
    if (aktive >= 200) return { feil: 'Serveren er full. Prøv igjen senere.' };
    let k;
    do k = kode(6); while (this.#hentRec(k));
    const rec = { kode: k, opprettet: this.na(), tempo, regjering, alleKommuner: !!alleKommuner, scenario, status: 'lobby', vert: null, runde: null };
    this.#lagreRec(rec);
    const r = this.bliMed(k, { navn, plass: plass || { parti: regjering } });
    if (r.feil) { this.db.prepare('DELETE FROM spill WHERE kode = ?').run(k); return r; }
    rec.vert = r.id;
    this.#lagreRec(rec);
    this.cache.delete(k);
    return { kode: k, ...r };
  }

  bliMed(k, { navn, plass }) {
    const g = this.#last(k);
    if (!g) return { feil: 'Fant ikke spillet.' };
    if (g.rec.status !== 'lobby') return { feil: 'Spillet har startet. Det er ikke plass til flere.' };
    const n = rensNavn(navn);
    if (!n) return { feil: 'Skriv inn et navn.' };
    const p = this.#gyldigPlass(g.M, plass);
    if (!p) return { feil: 'Velg en plass.' };
    const spillere = this.#spillere(k);
    if (spillere.length >= MAKS_SPILLERE) return { feil: 'Spillet er fullt.' };
    if (spillere.some((s) => (s.plass.parti && s.plass.parti === p.parti) || (s.plass.kommune && s.plass.kommune === p.kommune))) return { feil: 'Plassen er tatt.' };
    const token = nyttToken(), id = kode(8);
    this.db.prepare('INSERT INTO spillere (token, id, kode, navn, plass, sist) VALUES (?, ?, ?, ?, ?, ?)').run(token, id, k, n, JSON.stringify(p), this.na());
    this.#lagreRec(g.rec);
    return { token, id };
  }

  byttPlass(k, token, plass) {
    const g = this.#last(k), meg = g && this.spiller(k, token);
    if (!meg) return { feil: 'Du er ikke med i spillet.' };
    if (g.rec.status !== 'lobby') return { feil: 'Spillet har startet.' };
    const p = this.#gyldigPlass(g.M, plass);
    if (!p) return { feil: 'Velg en plass.' };
    if (this.#spillere(k).some((s) => s.id !== meg.id && ((s.plass.parti && s.plass.parti === p.parti) || (s.plass.kommune && s.plass.kommune === p.kommune)))) return { feil: 'Plassen er tatt.' };
    this.db.prepare('UPDATE spillere SET plass = ? WHERE token = ?').run(JSON.stringify(p), token);
    this.#lagreRec(g.rec);
    return {};
  }

  start(k, token) {
    const g = this.#last(k), meg = g && this.spiller(k, token);
    if (!meg) return { feil: 'Du er ikke med i spillet.' };
    if (g.rec.vert !== meg.id) return { feil: 'Bare den som opprettet spillet, kan starte det.' };
    if (g.rec.status !== 'lobby') return { feil: 'Spillet har allerede startet.' };
    const mennesker = { partier: {}, kommuner: {} };
    for (const s of this.#spillere(k)) {
      if (s.plass.parti) mennesker.partier[s.plass.parti] = true;
      else mennesker.kommuner[s.plass.kommune] = true;
    }
    const parti = g.M.ting.partier.find((p) => p.id === g.rec.regjering).navn;
    g.rec.oppsett = { seed: randomBytes(4).readUInt32LE(0), parti, mennesker, scenario: g.rec.scenario || 'tilfeldig' };
    g.rec.status = 'igang';
    g.rec.runde = nyRunde(g.rec.tempo, this.na());
    g.S = motor.nyttSpill(g.M, g.rec.oppsett);
    g.trekk = [];
    this.#lagreRec(g.rec);
    this.#varsleAlle(k, `Spillet har startet. Måned 1: ${MANEDER[0].navn.toLowerCase()}. Fristen går ut ${omTekst(TEMPO[g.rec.tempo].ms)}.`);
    return {};
  }

  // Slå varsler av eller på. Emnet i ntfy er tilfeldig og hemmelig, så bare du får varslene dine.
  varsel(k, token, pa) {
    const meg = this.spiller(k, token);
    if (!meg) return { feil: 'Du er ikke med i spillet.' };
    const emne = pa ? (meg.varsel || 'primi-' + randomBytes(18).toString('base64url')) : null;
    this.db.prepare('UPDATE spillere SET varsel = ? WHERE token = ?').run(emne, token);
    if (emne && !meg.varsel) {
      try { this.varsle(emne, 'Varsler fra PriMi er slått på. Her kommer beskjed når en ny måned starter og når fristen nærmer seg.', k); } catch { /* sendes ikke */ }
    }
    return { emne };
  }

  // ---------- Under spillet ----------

  trekk(k, token, tr) {
    const g = this.#last(k), meg = g && this.spiller(k, token);
    if (!meg) return { feil: 'Du er ikke med i spillet.' };
    if (g.rec.status !== 'igang') return { feil: 'Spillet er ikke i gang.' };
    if (!tr || typeof tr !== 'object' || typeof tr.t !== 'string' || JSON.stringify(tr).length > MAKS_TREKK_BYTES) return { feil: 'Ugyldig trekk.' };
    if (!lovligNa(tr, g.rec.runde.maned)) return { feil: `Ikke nå. Det er ${MANEDER[g.rec.runde.maned].navn.toLowerCase()}.` };
    // Rollen bestemmes av serveren, aldri av nettleseren.
    const av = this.rolle(g, meg.plass);
    const rent = { ...JSON.parse(JSON.stringify(tr)), av };
    if (av.rolle === 'opposisjon') rent.parti = av.parti;
    if (av.rolle === 'ordforer') rent.kommune = av.kommune;
    const r = motor.utfor(g.M, g.S, rent);
    if (r?.feil) return { feil: r.feil };
    this.#leggTil(g, meg.id, rent);
    if (rent.t === 'mistillit') {
      const regj = motor.regjeringsParti(g.M, g.S).id;
      this.#varsleAlle(k, `${g.M.ting.partier.find((p) => p.id === rent.parti).kort} har fremmet mistillitsforslag mot regjeringen. Avstemningen er når kvartalet er over.`, (s) => s.plass.parti === regj);
    }
    this.#lagreRec(g.rec);
    return { ok: true };
  }

  klar(k, token, klar = true) {
    const g = this.#last(k), meg = g && this.spiller(k, token);
    if (!meg) return { feil: 'Du er ikke med i spillet.' };
    if (g.rec.status !== 'igang') return { feil: 'Spillet er ikke i gang.' };
    if (klar) g.rec.runde.klar[meg.id] = true; else delete g.rec.runde.klar[meg.id];
    this.#lagreRec(g.rec);
    this.tikk(k);
    return {};
  }

  // Klokken: går videre når alle er klare eller fristen er ute. Autopiloten tar trekkene for dem som ikke rakk det,
  // og for statsministeren hvis ingen spiller styrer regjeringspartiet. Etter måned 3 simuleres kvartalet.
  tikk(k) {
    const g = this.#last(k);
    if (!g || g.rec.status !== 'igang') return false;
    const spillere = this.#spillere(k);
    const ider = spillere.map((s) => s.id);
    if (!skalVidere(g.rec.runde, ider, this.na())) {
      // Påminnelse når en sjettedel av tiden er igjen, for dem som ikke er klare. Bare i de rolige tempoene.
      const igjen = frist(g.rec.runde) - this.na();
      if (!g.rec.runde.paaminnet && ['dag', 'time'].includes(g.rec.tempo) && igjen <= TEMPO[g.rec.tempo].ms / 6) {
        g.rec.runde.paaminnet = true;
        this.#lagreRec(g.rec);
        this.#varsleAlle(k, `Fristen går ut ${omTekst(igjen)}. Trekker du ikke, gjør autopiloten det for deg.`, (s) => !g.rec.runde.klar[s.id]);
        return true;
      }
      return false;
    }
    const v = videre(g.rec.runde, ider, this.na());
    for (const s of spillere.filter((x) => v.autopilot.includes(x.id))) {
      for (const tr of motor.autopilot(g.M, g.S, this.rolle(g, s.plass))) this.#leggTil(g, 'auto:' + s.id, tr);
    }
    const regj = motor.regjeringsParti(g.M, g.S).id;
    if (!spillere.some((s) => s.plass.parti === regj)) {
      for (const tr of motor.autopilot(g.M, g.S, { rolle: 'statsminister' })) this.#leggTil(g, 'auto', tr);
    }
    if (v.simuler) {
      const tr = { t: 'simuler' };
      motor.utfor(g.M, g.S, tr);
      this.#leggTil(g, 'klokke', tr);
    }
    g.rec.runde = v.runde;
    delete g.rec.runde.paaminnet;
    if (g.S.ferdig) g.rec.status = 'ferdig';
    this.#lagreRec(g.rec);
    const m = MANEDER[v.runde.maned];
    const forside = v.simuler ? g.S.logg.at(-1).overskrifter[0] : null;
    this.#varsleAlle(k, g.S.ferdig ? 'Valgnatt! Perioden er over. Se hvordan det gikk.'
      : `${forside ? `Avisen er ute: «${forside}». ` : ''}Måned ${v.runde.maned + 1}: ${m.navn.toLowerCase()}. Fristen går ut ${omTekst(TEMPO[g.rec.tempo].ms)}.`);
    return true;
  }

  tikkAlle() {
    let n = 0;
    for (const { kode: k } of this.db.prepare("SELECT kode FROM spill WHERE status = 'igang'").all()) if (this.tikk(k)) n++;
    return n;
  }

  // Det nettleseren trenger: lobbyen, klokken, hvem du er, og trekkene fra nr. «fra». Med frø og trekk
  // bygger nettleseren nøyaktig samme tilstand selv. Fingeravtrykket avslører om den har kommet i utakt.
  status(k, token, fra = 0) {
    const g = this.#last(k);
    if (!g) return { feil: 'Fant ikke spillet.' };
    const meg = this.spiller(k, token);
    const r = g.rec;
    const ut = {
      spill: { kode: r.kode, status: r.status, tempo: r.tempo, tempoNavn: TEMPO[r.tempo].navn, regjering: g.S ? motor.regjeringsParti(g.M, g.S).id : r.regjering, alleKommuner: r.alleKommuner, scenario: g.S?.scenario ?? r.scenario ?? 'tilfeldig', vert: r.vert, versjon: r.versjon },
      spillere: this.#spillere(k).map(({ varsel, ...s }) => ({ ...s, klar: !!r.runde?.klar[s.id], rolle: this.rolle(g, s.plass).rolle })),
      meg: meg ? { ...meg, rolle: this.rolle(g, meg.plass) } : null,
      na: this.na(),
    };
    if (r.status === 'lobby') ut.plasser = this.plasser(g.M);
    if (r.runde) ut.runde = { ...r.runde, frist: frist(r.runde), manedNavn: MANEDER[r.runde.maned].navn, manedTekst: MANEDER[r.runde.maned].tekst, tillatt: MANEDER[r.runde.maned].tillatt };
    if (g.S) {
      const f = Math.max(0, Math.min(+fra || 0, g.trekk.length));
      Object.assign(ut, { oppsett: r.oppsett, trekk: g.trekk.slice(f), fra: f, antall: g.trekk.length, avtrykk: motor.fingeravtrykk(g.S) });
    }
    return ut;
  }

  // Ryddig: spill som ingen har rørt på 60 dager, slettes.
  rydd(dager = 60) {
    const grense = this.na() - dager * 24 * 3600 * 1000;
    const gamle = this.db.prepare('SELECT kode FROM spill WHERE endret < ?').all(grense).map((r) => r.kode);
    for (const k of gamle) {
      for (const t of ['spill', 'spillere', 'trekk']) this.db.prepare(`DELETE FROM ${t} WHERE kode = ?`).run(k);
      this.cache.delete(k);
    }
    return gamle.length;
  }
}
