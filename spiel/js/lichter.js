// lichter.js – Vorrat an dynamischen Punktlichtern (max. 2 gleichzeitig).
// Beide Lichter hängen STETS in der Szene (konstante Lichtanzahl -> keine
// Shader-Rekompilierungen); ungenutzt stehen sie mit Intensität 0.
// Vergabe: erst der Feuerspießer (Maul), dann das stärkste Testfeuer.

import * as THREE from "three";

const ANZAHL = 2;

export function erzeugeLichterPool({ szene }) {
  const lichter = [];
  for (let i = 0; i < ANZAHL; i++) {
    const l = new THREE.PointLight(0xff8a3c, 0, 38, 1.8);
    l.castShadow = false;
    l.visible = true;
    szene.add(l);
    lichter.push(l);
  }
  let zeit = 0;

  // Flackern: Überlagerung langsamer und schneller Wellen + Rauschen
  function flacker(zeit, versatz) {
    return 0.72
      + 0.18 * Math.sin(zeit * 23 + versatz)
      + 0.10 * Math.sin(zeit * 47 + versatz * 2.3)
      + 0.06 * Math.sin(zeit * 91 + versatz * 4.1);
  }

  /**
   * @param {number} dt
   * @param {Array<{pos:THREE.Vector3, farbe?:number, staerke:number, reiche?:number, versatz?:number}>} quellen
   *  Es werden höchstens 2 Quellen verwendet, sortiert nach Stärke (absteigend).
   */
  function aktualisiere(dt, quellen) {
    zeit += dt;
    quellen.sort((a, b) => b.staerke - a.staerke);
    for (let i = 0; i < ANZAHL; i++) {
      const l = lichter[i];
      const q = quellen[i];
      if (!q || q.staerke <= 0.01) {
        l.intensity = 0;
        continue;
      }
      l.position.copy(q.pos);
      l.color.setHex(q.farbe !== undefined ? q.farbe : 0xff8a3c);
      l.intensity = q.staerke * (q.reiche || 38) * flacker(zeit, q.versatz || i * 7.3) * 0.045;
      l.distance = q.reiche || 38;
    }
  }

  function raeume() {
    for (const l of lichter) l.intensity = 0;
  }

  return { aktualisiere, raeume, anzahl: () => ANZAHL };
}