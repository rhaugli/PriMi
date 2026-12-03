// Enkel utviklingsserver uten avhengigheter. Serverer spillet slik Docker-containeren gjør.
// Bruk: node verktoy/server.mjs            (bare denne maskinen)
//       node verktoy/server.mjs --lan      (også mobil på samme nettverk)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const rot = fileURLToPath(new URL('..', import.meta.url));
const port = +process.env.PORT || 8080;
const vert = process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const typer = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  let sti = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  if (sti.includes('..')) { res.writeHead(400).end(); return; }
  if (!sti) sti = 'index.html';
  const fil = /^(modell|innhold)[/\\]/.test(sti) ? join(rot, sti) : join(rot, 'web', sti);
  try {
    const data = await readFile(fil);
    res.writeHead(200, { 'Content-Type': (typer[extname(fil)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404).end('Ikke funnet');
  }
}).listen(port, vert, () => console.log(`PriMi kjører på http://${vert === '0.0.0.0' ? '<din-ip>' : 'localhost'}:${port}`));
