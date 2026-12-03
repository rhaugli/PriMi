// Varselkontoret: tar imot varsler fra spillserveren og sender dem videre til ntfy.sh, som lager
// push-varsel på mobilen. Dette er den eneste PriMi-containeren som når internett. Den er liten med vilje:
// den godtar bare korte meldinger til hemmelige PriMi-emner, med lenke tilbake til spillet, og ingenting annet.
import { createServer } from 'node:http';

const PORT = +process.env.PORT || 8082;
const NTFY = process.env.NTFY || 'https://ntfy.sh';
const ADRESSE = process.env.PRIMI_URL || 'https://primi.volleberg.no';
const MAKS_PER_MINUTT = 60;

let sendt = 0;
setInterval(() => { sendt = 0; }, 60e3).unref();

const ok = (m) => typeof m.emne === 'string' && /^primi-[A-Za-z0-9_-]{20,40}$/.test(m.emne)
  && typeof m.tekst === 'string' && m.tekst.length <= 400
  && typeof m.tittel === 'string' && m.tittel.length <= 80
  && typeof m.lenke === 'string' && m.lenke.startsWith(ADRESSE + '/') && m.lenke.length <= 200;

createServer((req, res) => {
  const svar = (kode) => { res.writeHead(kode); res.end(); };
  if (req.method !== 'POST' || req.url !== '/') return svar(404);
  let n = 0;
  const deler = [];
  req.on('data', (d) => { n += d.length; if (n <= 2048) deler.push(d); });
  req.on('end', async () => {
    let m;
    try { m = JSON.parse(Buffer.concat(deler).toString('utf8')); } catch { return svar(400); }
    if (n > 2048 || !ok(m)) return svar(400);
    if (++sendt > MAKS_PER_MINUTT) return svar(429);
    try {
      // ntfy tar imot JSON på rot-adressen, så norske tegn i tittelen kommer frem som de er.
      const r = await fetch(NTFY, {
        method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: m.emne, title: m.tittel, message: m.tekst, click: m.lenke, tags: ['classical_building'] }),
      });
      svar(r.ok ? 204 : 502);
      if (!r.ok) console.error('ntfy svarte', r.status);
    } catch (e) {
      console.error('ntfy feilet:', e.message);
      svar(502);
    }
  });
}).listen(PORT, () => console.log(`Varselkontoret på port ${PORT}, sender til ${NTFY}`));
