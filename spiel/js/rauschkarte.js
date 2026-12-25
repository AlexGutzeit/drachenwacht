// rauschkarte.js – das gewürfelte Muster der Schattierer als Textur (Claude 24.12.2026, Leistung für schwache Geräte; reine Zeichnung).
// Boden, Himmel, See und Lava würfelten je Bildpunkt dutzendfach „fract(sin(…) · 43758)“ an vier Rasterecken und mischten dazwischen. Hier stehen dieselben Zahlen für 256 × 256
// Rasterpunkte (−128 … 127, danach wiederholt es sich) in einer Textur; das Mischen erledigt die Grafikkarte beim Lesen. Ein Zugriff statt vier Sinusrechnungen, gleiches Aussehen.
import * as THREE from "three";
const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);
/** Für die uniforms eines Schattierers: { …, uWurf: WURF } */
export const WURF = { value: null };
if (IM_BROWSER) {
  const N = 256, d = new Uint16Array(N * N), halb = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = x < 128 ? x : x - N, j = y < 128 ? y : y - N, s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; d[y * N + x] = halb(s - Math.floor(s)); }
  const t = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.HalfFloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; WURF.value = t;
}
/** GLSL: weiches Rauschen „name(vec2)“ aus der Karte (ohne die Deklaration von uWurf) */
export const wurfRauschen = (name) => `float ${name}(vec2 p) { vec2 i = floor(p), f = p - i; return textureLod(uWurf, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).r; }`;
