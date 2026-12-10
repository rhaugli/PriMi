// Laster modell og innhold fra disk, slik nettleseren gjør. Brukes av verktøyene og serveren.
// alle: ta med alle landets kommuner, ikke bare de 13 profilkommunene.
import { readFileSync } from 'node:fs';
import { kompiler } from '../web/motor.js';

export const les = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));

export function lastModell({ alle = false } = {}) {
  return kompiler(les('modell/arsakskart.json'), les('modell/kalibrering.json'), {
    saker: [...les('innhold/saker.json').saker, ...les('innhold/saker-tilfeldige.json').saker],
    stortinget: les('innhold/stortinget.json'),
    kommuner: les('innhold/kommuner.json'),
    kommunerAlle: les('innhold/kommuner-alle.json'),
    scenarier: les('innhold/scenarier.json'),
    aktuelt: les('innhold/aktuelt.json'),
    alleKommuner: alle,
  });
}
