// spur.js – Brandschneise und nasse Spur der Tornados (nur Optik, Alex 08.12.).
// Eine Bodenkarte über die ganze Welt (DataTexture): R = verkohlt, G = nass, B = frische Glut.
// Gelände (welt.js) und Pflanzen (vegetation.js) lesen sie im Shader: verkohlter Boden mit Glutnestern, Gras und
// Büsche weg, Bäume verlieren das Laub und werden schwarz; nasser Boden dunkel mit Pfützen. Verblasst über Minuten.
// male(art, x, z, radius, kraft) ruft tornado-modell.js pro Bild; aktualisiere(dt) läuft immer (main.js), reset() je Runde.

import * as THREE from "three";

export const SPUR_GROESSE = 1500;     // m, Kantenlänge der Karte (= Geländefläche aus welt.js)
const N = 512;                        // Texel je Kante (~2,9 m)
const M_JE_TEXEL = SPUR_GROESSE / N;
// Abbau (Werte 0..255) – Sekunden je Stufe: Kohle ~4 min (davon ~2 min ganz schwarz), Nässe ~2½ min,
// Glut ~40 s (im Shader quadratisch, wirkt also kürzer)
const ABBAU_SEK = [1, 0.6, 0.16];
const ABBAU_ALLE = 0.5;               // s zwischen zwei Abbau-Durchläufen
const HOCHLADEN_ALLE = 0.25;          // s

const daten = new Uint8Array(N * N * 4);
const textur = new THREE.DataTexture(daten, N, N, THREE.RGBAFormat);
textur.magFilter = THREE.LinearFilter; textur.minFilter = THREE.LinearFilter;
textur.generateMipmaps = false; textur.needsUpdate = true;

// gemeinsam für alle Shader (Objekte werden direkt in shader.uniforms eingehängt)
export const SPUR_UNIFORMS = {
  uSpur: { value: textur },
  uSpurGroesse: { value: SPUR_GROESSE },
  uSpurZeit: { value: 0 },
};

// GLSL: Karte an einer Weltposition lesen
export const SPUR_GLSL = `
uniform sampler2D uSpur;
uniform float uSpurGroesse;
uniform float uSpurZeit;
vec4 spurBei(vec2 xz) { return texture2D(uSpur, xz / uSpurGroesse + 0.5); }`;

export function spurUniformsEinhaengen(shader) {
  shader.uniforms.uSpur = SPUR_UNIFORMS.uSpur;
  shader.uniforms.uSpurGroesse = SPUR_UNIFORMS.uSpurGroesse;
  shader.uniforms.uSpurZeit = SPUR_UNIFORMS.uSpurZeit;
}

// belegter Bereich (Zeilen/Spalten), damit Abbau und Leerprüfung nicht die ganze Karte durchlaufen
let z0 = N, z1 = -1, s0 = N, s1 = -1;
let geaendert = false, seitHochladen = 0, abbauRest = 0;
// frische Brandstellen für Rauch (Ringpuffer: x, z, Radius, Zeit)
const RAUCH_DAUER = 35, RAUCH_RATE = 9;   // s Rauch nach dem Durchzug · Rauchwolken je s (bei voller Frische)
const brandstellen = []; let letzteBrandstelle = -1, rauchFn = null, rauchRest = 0;
const kanalRest = [0, 0, 0];

function male(art, x, z, radius, kraft = 1) {
  const feuer = art === "feuer";
  const r = (radius * 1.3) / M_JE_TEXEL;
  const cx = (x / SPUR_GROESSE + 0.5) * N, cz = (z / SPUR_GROESSE + 0.5) * N;
  const a0 = Math.max(0, Math.floor(cx - r)), a1 = Math.min(N - 1, Math.ceil(cx + r));
  const b0 = Math.max(0, Math.floor(cz - r)), b1 = Math.min(N - 1, Math.ceil(cz + r));
  if (a0 > a1 || b0 > b1) return;
  const staerke = 0.55 + 0.45 * Math.max(0, Math.min(1, kraft));
  for (let zz = b0; zz <= b1; zz++) {
    for (let xx = a0; xx <= a1; xx++) {
      const d = Math.hypot(xx + 0.5 - cx, zz + 0.5 - cz) / r;
      if (d >= 1) continue;
      const f = Math.min(1, (1 - d) * 1.4) * staerke;      // weicher Rand
      const i = (zz * N + xx) * 4;
      if (feuer) {
        daten[i] = Math.max(daten[i], 255 * f);
        daten[i + 2] = Math.max(daten[i + 2], 255 * f);
        daten[i + 1] *= 1 - 0.85 * f;                       // trocknet nasse Stellen
      } else {
        daten[i + 1] = Math.max(daten[i + 1], 255 * f);
        daten[i + 2] *= 1 - f;                              // löscht Glut
      }
    }
  }
  z0 = Math.min(z0, b0); z1 = Math.max(z1, b1); s0 = Math.min(s0, a0); s1 = Math.max(s1, a1);
  geaendert = true;
  const jetzt = SPUR_UNIFORMS.uSpurZeit.value;
  if (feuer && jetzt - letzteBrandstelle > 0.3) {
    letzteBrandstelle = jetzt;
    brandstellen.push({ x, z, r: radius, t: jetzt });
    if (brandstellen.length > 200) brandstellen.shift();
  }
}

// Rauch über frischen Brandstellen: fn(x, z, frische 0..1) erzeugt eine Rauchwolke (main.js, Partikel)
function setzeRauch(fn) { rauchFn = fn; }
function raucheAus(dt) {
  const jetzt = SPUR_UNIFORMS.uSpurZeit.value;
  while (brandstellen.length && jetzt - brandstellen[0].t > RAUCH_DAUER) brandstellen.shift();
  if (!rauchFn || !brandstellen.length) return;
  rauchRest += RAUCH_RATE * dt;
  while (rauchRest >= 1) {
    rauchRest -= 1;
    const b = brandstellen[Math.floor(Math.random() * brandstellen.length)];
    const frische = 1 - (jetzt - b.t) / RAUCH_DAUER;
    if (Math.random() > frische) continue;
    const w = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * b.r;
    rauchFn(b.x + Math.cos(w) * d, b.z + Math.sin(w) * d, frische);
  }
}

function aktualisiere(dt) {
  SPUR_UNIFORMS.uSpurZeit.value += dt;
  raucheAus(dt);
  if (z1 < 0) return;
  abbauRest += dt;
  if (abbauRest >= ABBAU_ALLE) {
    const schritte = [0, 1, 2].map(k => {
      kanalRest[k] += abbauRest; const n = Math.floor(kanalRest[k] / ABBAU_SEK[k]);
      kanalRest[k] -= n * ABBAU_SEK[k]; return n; });
    abbauRest = 0;
    let belegt = false;
    for (let zz = z0; zz <= z1; zz++) {
      for (let xx = s0; xx <= s1; xx++) {
        const i = (zz * N + xx) * 4;
        for (let k = 0; k < 3; k++) {
          const v = daten[i + k];
          if (v) { daten[i + k] = Math.max(0, v - schritte[k]); belegt = true; }
        }
      }
    }
    geaendert = true;
    if (!belegt) { z0 = N; z1 = -1; s0 = N; s1 = -1; }
  }
  seitHochladen += dt;
  if (geaendert && seitHochladen >= HOCHLADEN_ALLE) { textur.needsUpdate = true; geaendert = false; seitHochladen = 0; }
}

function reset() {
  brandstellen.length = 0;
  daten.fill(0); z0 = N; z1 = -1; s0 = N; s1 = -1; textur.needsUpdate = true; geaendert = false;
}

// für Tests: Werte an einer Weltposition (0..1)
function wert(x, z) {
  const xx = Math.floor((x / SPUR_GROESSE + 0.5) * N), zz = Math.floor((z / SPUR_GROESSE + 0.5) * N);
  if (xx < 0 || zz < 0 || xx >= N || zz >= N) return null;
  const i = (zz * N + xx) * 4;
  return { kohle: daten[i] / 255, nass: daten[i + 1] / 255, glut: daten[i + 2] / 255 };
}

export const spur = { male, aktualisiere, reset, wert, setzeRauch };
