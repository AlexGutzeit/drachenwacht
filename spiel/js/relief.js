// relief.js – Oberflächenrelief für Gelände, Mauern und Häuser (Claude 23.12.2026, Grafikpaket 4; reine Zeichnung, nur im Browser).
// Zu jeder Farbtextur gehört eine Reliefkarte aus derselben Vorlage (Poly Haven, CC0): Rot/Grün = Neigung der Oberfläche, Blau = Höhe.
// Das Licht zeichnet damit Fugen, Risse und Ziegelkanten; Vertiefungen werden etwas dunkler. Die ~3 MB lädt erst der Aufruf
// setzeRelief(true) (ab Grafikstufe „Hoch“); bis dahin ist uRelief = 0 und die Schattierer überspringen den ganzen Teil.

import * as THREE from "three";

const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);
function ohneSpielZufall(fn) { const alt = Math.random; let z = 337711; Math.random = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296; try { return fn(); } finally { Math.random = alt; } }
const eben = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 160, 255]), 1, 1); t.needsUpdate = true; return t; };
const EBEN = IM_BROWSER ? ohneSpielZufall(eben) : null;
/** gemeinsame Regler: 0 = aus, 1 = Relief geladen und an */
export const RELIEF = { uRelief: { value: 0 }, uRGras: { value: EBEN }, uRFels: { value: EBEN }, uRSand: { value: EBEN }, uRZiegel: { value: EBEN }, uRPutz: { value: EBEN }, uRStein: { value: EBEN }, uRBau: { value: null } };
if (IM_BROWSER) ohneSpielZufall(() => { const t = new THREE.DataArrayTexture(new Uint8Array(4 * 8).fill(128), 1, 1, 8); t.needsUpdate = true; RELIEF.uRBau.value = t; });
const EINZELN = ["gras", "fels", "sand", "ziegel", "putz", "stein"], LAGEN = ["putz", "holz", "stein", "backstein", "ziegel", "schiefer", "stroh"];     // Reihenfolge wie bauwerke.js

let geladen = null;
export function setzeRelief(an) {
  if (!IM_BROWSER) return;
  if (!an) { RELIEF.uRelief.value = 0; RELIEF.gewollt = false; return; }
  RELIEF.gewollt = true;
  if (geladen === "da") { RELIEF.uRelief.value = 1; return; }
  if (geladen) return;
  const bild = (n) => new Promise((ok, f) => { const b = new Image(); b.onload = () => ok(b); b.onerror = f; b.src = new URL(`../texturen/relief/${n}.jpg`, import.meta.url).href; });
  const alle = [...new Set([...EINZELN, ...LAGEN])];
  geladen = Promise.all(alle.map(bild)).then((b) => ohneSpielZufall(() => {
    const von = Object.fromEntries(alle.map((n, i) => [n, b[i]]));
    for (const n of EINZELN) { const t = new THREE.Texture(von[n]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; RELIEF["uR" + n[0].toUpperCase() + n.slice(1)].value = t; }
    const G = 512, daten = new Uint8Array(G * G * 4 * 8).fill(128), c = document.createElement("canvas"); c.width = c.height = G; const g = c.getContext("2d", { willReadFrequently: true });
    // Bildzeile 0 liegt im Stapel bei v = 0 (keine Spiegelung wie bei TextureLoader): Neigung in v-Richtung umkehren
    LAGEN.forEach((n, i) => { g.drawImage(von[n], 0, 0, G, G); const p = g.getImageData(0, 0, G, G).data; for (let k = 1; k < p.length; k += 4) p[k] = 255 - p[k]; daten.set(p, i * G * G * 4); });
    const t = new THREE.DataArrayTexture(daten, G, G, 8); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; RELIEF.uRBau.value = t;
    geladen = "da"; if (RELIEF.gewollt) RELIEF.uRelief.value = 1;
  })).catch(() => { geladen = null; });       // Bilder fehlen: alles bleibt wie ohne Relief
}

/** Neigung n (−1…1 je Richtung) einer Karte mit Koordinaten uv auf die Normale N übertragen (Achsen aus den Bildableitungen) */
export const RELIEF_GLSL = `
uniform float uRelief;
vec3 reliefNormale(vec3 N, vec3 pos, vec2 uv, vec2 n) { vec3 q0 = dFdx(pos), q1 = dFdy(pos); vec2 s0 = dFdx(uv), s1 = dFdy(uv); vec3 a = cross(q1, N), b = cross(N, q0); vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float d = max(dot(T, T), dot(B, B)); float s = d == 0.0 ? 0.0 : inversesqrt(d); return normalize(T * (n.x * s) + B * (n.y * s) + N); }
`;
