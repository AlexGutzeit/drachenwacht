// tornado-modell.js – Aussehen des Wasser- bzw. Feuertornados (Logik: tornado.js).
// baueTornado(art: "wasser"|"feuer") → { gruppe, setzeKraft(0..1), aktualisiere(dt), radiusBoden(), hoehe() }
//   Gruppe: Ursprung am Boden in der Tornadomitte; die Logik setzt position (y = Gelände) und ruft aktualisiere(dt).
//   Kraft 0..1 steuert Höhe (bis ~70 m), Breite (Bodenradius bis ~14 m) und Deckkraft; Wirkradius = radiusBoden().
// Aufbau: zwei ineinander drehende, nach oben weiter werdende Trichter (Shader mit wandernden Wirbelbändern),
// ein flacher Wirbelring am Boden und ein Lichtschein beim Feuertornado.

import * as THREE from "three";
import { spur } from "./spur.js";
// Claude 23.12.: Im Browser zeichnet tornadobild.js; die Trichter unten bleiben für Server/Messungen (gleiche Zufallsfolge) und als Rückfall.
const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);
const BILD = IM_BROWSER ? await import("./tornadobild.js") : null;
// Claude 23.12.2026 (Alex: „ruckelt … wenn der Feuertornado entsteht“): Das Licht des Feuertornados steht im Browser IMMER in der Szene (dunkel). Kam es erst mit dem
// Tornado, änderte sich die Zahl der Lichter, und der Browser übersetzte alle 37 Schattierer neu – 2,7 s Stillstand.
const FESTLICHT = IM_BROWSER ? new THREE.PointLight(0xff6a20, 0, 120, 1.6) : null;
/** Je Welt einmal: Licht einhängen und beide Tornadobilder unsichtbar bereitlegen, damit laden.js ihre Schattierer mit übersetzt. */
export function bereiteTornadoVor(szene) {
  if (!IM_BROWSER) return;
  FESTLICHT.intensity = 0; szene.add(FESTLICHT);
  for (const art of ["wasser", "feuer"]) { const g = BILD.baueTornadoBild(art).gruppe; g.visible = false; g.name = "Tornado-Vorrat"; szene.add(g); }
}
export const loescheTornadolicht = () => { if (FESTLICHT) FESTLICHT.intensity = 0; };
let zusatzlicht = 0;      // Aufprall und Blitze beim Zusammentreffen (tornadoprall.js) hellen die Umgebung auf
export const setzeTornadoZusatzlicht = (x) => { zusatzlicht = x; };

// Partikel (main.js setzt sie einmal): Funken/Rauch bzw. Gischt/Nebel um den Trichter – nur Optik, ohne Kollision
let PARTIKEL = null;
export function setzeTornadoPartikel(p) { PARTIKEL = p; }
const FUNKEN_RATE = 60, RAUCH_RATE = 6, GISCHT_RATE = 90, NEBEL_RATE = 9;   // je s bei voller Kraft

const H_MAX = 70, R_BODEN_MAX = 19;      // Alex 24.12.: „darf gerne dicker sein … gerne auch den Wirkbereich größer“ (vorher 14 m)

const VERTEX = `
varying vec2 vUv;
varying float vRand;
#include <fog_pars_vertex>
uniform float uZeit;
uniform float uWackel;
uniform vec2 uRadien;   // (unten, oben) des Einheits-Trichters
void main() {
  vUv = uv;
  vec3 p = position;
  float h = uv.y;
  // Claude 12.12.: Rüssel-Form statt geradem Kegel – unten schlank, erst weit oben trompetenförmig aufgehend
  // (der gerade Kegel wirkte wie ein Lichtkegel); dazu schlängelt er sich über die ganze Höhe
  float gerade = mix(uRadien.x, uRadien.y, h);
  float ruessel = mix(uRadien.x, uRadien.y, pow(h, 2.6)) * (1.0 + 0.10 * sin(h * 17.0 - uZeit * 3.0));
  p.xz *= ruessel / max(gerade, 0.001);
  float aus = uWackel * (0.25 * h + 0.75 * h * h);
  p.x += (sin(uZeit * 0.9 + h * 3.2) + 0.5 * sin(uZeit * 1.7 + h * 7.5)) * aus;
  p.z += (cos(uZeit * 0.7 + h * 2.6) + 0.5 * cos(uZeit * 1.4 + h * 6.1)) * aus;
  vec3 n = normalize(normalMatrix * normal);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vRand = 1.0 - abs(dot(n, normalize(-mvPosition.xyz)));   // Silhouette heller/dichter
  gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;

const FRAGMENT = `
uniform float uZeit;
uniform float uDreh;
uniform float uDeck;
uniform vec3 uHell;
uniform vec3 uDunkel;
varying vec2 vUv;
varying float vRand;
#include <fog_pars_fragment>
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rausch(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  // steil gewickelte, schnell drehende Wirbelbänder (u wickelt um den Trichter) über einem dichten Grundkörper
  vec2 q = vec2(vUv.x * 5.0 + vUv.y * 9.0 - uZeit * uDreh * 1.6, vUv.y * 7.0 - uZeit * 1.1);
  float n = rausch(q) * 0.55 + rausch(q * 2.3 + 7.0) * 0.3 + rausch(q * 5.1 + 3.0) * 0.15;
  float band = smoothstep(0.38, 0.72, n);
  float unten = smoothstep(0.0, 0.05, vUv.y), oben = 1.0 - smoothstep(0.62, 1.0, vUv.y);
  float koerper = 0.30 + 0.70 * band;                       // nie ganz durchsichtig: der Tornado ist ein Körper
  float a = koerper * unten * oben * (0.45 + 0.55 * vRand) * uDeck * mix(1.15, 0.8, vUv.y);
  vec3 farbe = mix(uDunkel, uHell, band * (0.35 + 0.65 * vRand));
  farbe *= mix(0.72, 1.0, smoothstep(0.0, 0.5, vUv.y));     // unten dunkler (aufgewirbelter Staub/Dampf)
  gl_FragColor = vec4(farbe, a);
#include <fog_fragment>
}`;

export function baueTornado(art = "wasser") {
  const feuer = art === "feuer";
  const gruppe = new THREE.Group();
  const schichten = [];
  const hell = new THREE.Color(feuer ? 0xffb43c : 0xe8f6ff), dunkel = new THREE.Color(feuer ? 0xa82a08 : 0x2f6f9c);
  // drei Schalen: dichter, schnell drehender Kern + zwei weitere, gegenläufige
  for (const [rOben, rUnten, dreh, deck] of [[0.62, 0.11, 2.4, 1.0], [1.0, 0.18, 1.6, feuer ? 0.95 : 0.85], [1.3, 0.27, -1.1, feuer ? 0.6 : 0.45]]) {
    // Einheits-Trichter (Höhe 1), skaliert über setzeKraft
    const geo = new THREE.CylinderGeometry(rOben, rUnten, 1, 40, 24, true);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uZeit: { value: Math.random() * 10 }, uDreh: { value: dreh }, uDeck: { value: deck }, uWackel: { value: 0.2 },
        uRadien: { value: new THREE.Vector2(rUnten, rOben) },
        uHell: { value: hell }, uDunkel: { value: dunkel } }]),
      vertexShader: VERTEX, fragmentShader: FRAGMENT, fog: true,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,   // normal gemischt: additiv verschwand Feuer im Tageslicht
    });
    const m = new THREE.Mesh(geo, mat);
    m.userData.deck = deck;
    gruppe.add(m); schichten.push(m);
  }
  // Wirbelring am Boden (aufgewirbelte Gischt bzw. Glut)
  const ringMat = new THREE.MeshBasicMaterial({ color: feuer ? 0xff7a20 : 0xcfeeff, transparent: true, opacity: 0.35,
    depthWrite: false, side: THREE.DoubleSide, blending: feuer ? THREE.AdditiveBlending : THREE.NormalBlending });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.0, 40, 1), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.4;
  gruppe.add(ring);
  let licht = null;
  if (feuer) { if (FESTLICHT) licht = FESTLICHT; else { licht = new THREE.PointLight(0xff6a20, 0, 120, 1.6); licht.position.y = 15; gruppe.add(licht); } }

  let kraft = 1, zeit = 0, letzteSpur = null;
  const bild = BILD ? BILD.baueTornadoBild(art) : null; if (bild) { for (const m of schichten) m.visible = false; ring.visible = false; bild.gruppe.matrixAutoUpdate = false; gruppe.add(bild.gruppe); }
  const rest = [0, 0];
  // Anzahl für diese Bildzeit (Bruchteile werden mitgenommen)
  function anzahl(k, rate, dt) { rest[k] += rate * kraft * dt; const n = Math.floor(rest[k]); rest[k] -= n; return n; }
  function partikelErzeugen(dt) {
    if (!PARTIKEL || !gruppe.parent) return;
    const p = gruppe.position, rb = radiusBoden(), h = hoehe(), dreh = feuer ? 1 : -1;
    // Punkt auf dem Trichtermantel in Höhe t (0..1) mit Wirbelgeschwindigkeit (tangential + aufwärts)
    const mantel = (t, w, aussen) => {
      const r = rb * (0.35 + 2.0 * t) * aussen, c = Math.cos(w), sn = Math.sin(w), v = 9 + 10 * t;
      return { x: p.x + c * r, y: p.y + t * h, z: p.z + sn * r, vx: -sn * v * dreh + c * 2, vz: c * v * dreh + sn * 2 };
    };
    if (feuer) {
      for (let i = anzahl(0, FUNKEN_RATE, dt); i > 0; i--) {
        const m = mantel(Math.pow(Math.random(), 1.6) * 0.8, Math.random() * 6.283, 0.8 + Math.random() * 0.4);
        PARTIKEL.feuer.spawn({ ...m, vy: 6 + Math.random() * 8, groesse: 0.5 + Math.random() * 0.9, grow: 0,
          leben: 0.8 + Math.random() * 1.0, r: 1, g: 0.75, b: 0.3, r1: 1, g1: 0.3, b1: 0.05, deckkraft: 0.9,
          fadeStart: 0.4, ohneKollision: true });
      }
      for (let i = anzahl(1, RAUCH_RATE, dt); i > 0; i--) {
        const m = mantel(0.75 + Math.random() * 0.25, Math.random() * 6.283, 0.9);
        PARTIKEL.dampf.spawn({ ...m, vy: 2 + Math.random() * 2, groesse: 5 + Math.random() * 4, grow: 3,
          leben: 4 + Math.random() * 2, r: 0.26, g: 0.24, b: 0.23, r1: 0.5, g1: 0.5, b1: 0.52, deckkraft: 0.28,
          fadeStart: 0.3, ohneKollision: true });
      }
    } else {
      for (let i = anzahl(0, GISCHT_RATE, dt); i > 0; i--) {
        const m = mantel(Math.random() * 0.12, Math.random() * 6.283, 0.9 + Math.random() * 0.5);
        PARTIKEL.gischt.spawn({ ...m, vy: 5 + Math.random() * 9, groesse: 0.6 + Math.random() * 0.7, grow: 0.8,
          leben: 1.0 + Math.random() * 0.8, r: 0.9, g: 0.96, b: 1, deckkraft: 0.8, fadeStart: 0.5, ohneKollision: true });
      }
      for (let i = anzahl(1, NEBEL_RATE, dt); i > 0; i--) {
        const m = mantel(Math.random() * 0.15, Math.random() * 6.283, 1.1);
        PARTIKEL.dampf.spawn({ ...m, vy: 1 + Math.random() * 2, groesse: 5 + Math.random() * 4, grow: 2.5,
          leben: 2.5 + Math.random() * 1.5, r: 0.9, g: 0.94, b: 0.98, deckkraft: 0.42, fadeStart: 0.3, ohneKollision: true });
      }
    }
  }
  let zug = [0, 0];      // Zugrichtung (Einheitsvektor): dorthin neigt sich der Rüssel
  const radiusBoden = () => 5 + (R_BODEN_MAX - 5) * kraft;
  const hoehe = () => 25 + (H_MAX - 25) * kraft;
  function setzeKraft(k) {
    kraft = Math.max(0, Math.min(1, k));
    const h = hoehe(), r = radiusBoden() * 2.6;     // Trichter oben breiter als der Wirkradius am Boden
    for (const m of schichten) { m.scale.set(r, h, r); m.material.uniforms.uDeck.value = m.userData.deck * (0.35 + 0.65 * kraft); }
    ring.scale.setScalar(radiusBoden() * 1.4);
    ringMat.opacity = 0.15 + 0.25 * kraft;
  }
  setzeKraft(1);
  function aktualisiere(dt) {
    zeit += dt;
    for (const m of schichten) m.material.uniforms.uZeit.value += dt;
    ring.rotation.z += dt * (feuer ? 2.2 : 1.8);
    if (licht) { licht.intensity = (2.5 + 0.8 * Math.sin(zeit * 9)) * kraft + zusatzlicht; if (licht === FESTLICHT) licht.position.set(gruppe.position.x, gruppe.position.y + 15, gruppe.position.z); }
    if (bild) { bild.aktualisiere(dt); bild.setze(gruppe.position, radiusBoden(), hoehe(), kraft, zug); } else partikelErzeugen(dt);
    // Brandschneise bzw. nasse Spur am Boden (spur.js)
    // (große Sprünge, z. B. Ruckler: Zwischenstücke mitmalen, damit die Spur keine Lücken hat)
    if (gruppe.parent) {
      const x = gruppe.position.x, z = gruppe.position.z, r = radiusBoden();
      const d = letzteSpur ? Math.hypot(x - letzteSpur.x, z - letzteSpur.z) : 0;
      const n = d > 150 ? 1 : Math.max(1, Math.ceil(d / (r * 0.5)));   // > 150 m = neu gesetzt, nicht verbinden
      for (let i = 1; i <= n; i++) {
        const t = n === 1 ? 1 : i / n;
        spur.male(art, letzteSpur && n > 1 ? letzteSpur.x + (x - letzteSpur.x) * t : x,
          letzteSpur && n > 1 ? letzteSpur.z + (z - letzteSpur.z) * t : z, r, kraft);
      }
      letzteSpur = { x, z };
    }
  }
  return { gruppe, setzeKraft, aktualisiere, radiusBoden, hoehe, setzeZug: (x, z) => { zug = [x, z]; } };
}
