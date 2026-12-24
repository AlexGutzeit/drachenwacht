// lavaspalte.js – Aussehen der Lavaspalte (große Feuerquelle): ein geschlängelter Riss, der dem Gelände folgt, mit
// spitzen Enden und aufgeworfenen Felslippen (das Gelände hat kein Loch – die Tiefe entsteht durch die Lippen), nach
// unten glühenden Innenwänden, fließender Lava (Kruste + helle Risse, Shader), dunklen Felsbrocken auf den Lippen und
// weichem Glühen auf dem Boden ringsum. Lage, Tankregeln, Funken und Licht bleiben in quellen.js.
// baueLavaspalte({ hohen, x, z, winkel, laenge, breite }) → { gruppe, aktualisiere(dt) }

import * as THREE from "three";

const LAVA_VERTEX = `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const LAVA_FRAGMENT = `
uniform float uZeit;
varying vec2 vUv;          // x = Meter entlang des Risses, y = -1 … 1 quer
#include <fog_pars_fragment>
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rausch(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * rausch(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  vec2 p = vec2(vUv.x * 0.22 - uZeit * 0.06, vUv.y * 1.3);
  float kruste = fbm(p + vec2(0.0, fbm(p * 1.7 + uZeit * 0.05)));
  float riss = 1.0 - smoothstep(0.02, 0.09, abs(kruste - 0.5));            // helle Adern zwischen den Schollen
  float rand = smoothstep(0.55, 1.0, abs(vUv.y));                          // am Rand kühler/dunkler
  float puls = 0.85 + 0.15 * sin(uZeit * 1.7 + vUv.x * 0.4);
  vec3 heiss = vec3(1.0, 0.52, 0.1), glut = vec3(0.75, 0.16, 0.02), schwarz = vec3(0.07, 0.025, 0.015);
  vec3 farbe = mix(glut, schwarz, smoothstep(0.36, 0.56, kruste) * 0.95);          // überwiegend dunkle Schollen
  farbe = mix(farbe, heiss * puls, riss * 0.9 + (1.0 - smoothstep(0.2, 0.32, kruste)) * 0.45);
  farbe = mix(farbe, schwarz, rand * 0.6);
  gl_FragColor = vec4(pow(farbe, vec3(2.2)), 1.0);     // Farben oben als sRGB gedacht → linear
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`;

function rauschen1(x, k) { const s = Math.sin(x * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }

export function baueLavaspalte({ hohen, x, z, winkel, laenge = 30, breite = 6 }) {
  const gruppe = new THREE.Group();
  gruppe.position.set(x, 0, z);
  gruppe.rotation.y = winkel;
  gruppe.updateMatrixWorld(true);
  const welt = new THREE.Vector3();
  // Geländehöhe für einen Punkt in Gruppen-Koordinaten (Gruppe dreht nur um Y → lokale y = Welt-y)
  const grund = (lx, lz) => { welt.set(lx, 0, lz).applyMatrix4(gruppe.matrixWorld); return hohen.hill(welt.x, welt.z); };

  // Mittellinie entlang lokal X, geschlängelt; halbe Breite mit spitzen Enden
  const N = 36, k = x * 0.013 + z * 0.007;
  const mitte = [], halb = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, s = (t - 0.5) * laenge;
    mitte.push(Math.sin(s * 0.21 + k) * 1.4 + Math.sin(s * 0.63 + k * 2) * 0.45);
    halb.push(breite / 2 * Math.pow(Math.sin(Math.PI * t), 0.55) * (0.8 + 0.35 * rauschen1(i, k)) + 0.05);
  }
  const sx = i => (i / N - 0.5) * laenge;
  const LIPPE = 1.0;                 // Höhe der aufgeworfenen Ränder über dem Gelände
  const LAVA = 0.25;                 // Lava knapp über dem Gelände

  // ---- Lava (Streifen in der Tiefe)
  {
    const P = [], UV = [], I = [];
    for (let i = 0; i <= N; i++) {
      for (const seite of [-1, 1]) {
        const lz = mitte[i] + seite * halb[i] * 0.8;
        P.push(sx(i), grund(sx(i), lz) + LAVA, lz);
        UV.push(sx(i), seite);
      }
      if (i < N) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
    geo.setIndex(I);
    var lavaMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uZeit: { value: 0 } }]),
      vertexShader: LAVA_VERTEX, fragmentShader: LAVA_FRAGMENT, fog: true, side: THREE.DoubleSide,
    });
    gruppe.add(new THREE.Mesh(geo, lavaMat));
  }

  // ---- Lippen: innen von der Kante hinab zur Lava (unten glühend, unbeleuchtet), außen dunkler Fels hinab zum Gelände
  {
    const innen = { P: [], C: [], I: [] }, aussen = { P: [], I: [] };
    const oben = new THREE.Color(0x2a1c16), unten = new THREE.Color(0xff5a12);
    for (const seite of [-1, 1]) {
      const bi = innen.P.length / 3, ba = aussen.P.length / 3;
      for (let i = 0; i <= N; i++) {
        const spitz = Math.pow(Math.sin(Math.PI * i / N), 0.4);           // an den Enden flach auslaufend
        const lzK = mitte[i] + seite * halb[i] * 1.05, lzL = mitte[i] + seite * halb[i] * 0.8;
        const lzA = mitte[i] + seite * (halb[i] + 1.2 + 0.8 * spitz);
        const kante = grund(sx(i), lzK) + LIPPE * spitz * (0.75 + 0.5 * rauschen1(i + seite * 50, k));
        innen.P.push(sx(i), kante, lzK, sx(i), grund(sx(i), lzL) + LAVA - 0.02, lzL);
        innen.C.push(oben.r, oben.g, oben.b, unten.r, unten.g, unten.b);
        aussen.P.push(sx(i), kante + 0.02, lzK, sx(i), grund(sx(i), lzA) - 0.15, lzA);
        if (i < N) {
          const a = bi + i * 2; innen.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          const c = ba + i * 2; aussen.I.push(c, c + 1, c + 2, c + 1, c + 3, c + 2);
        }
      }
    }
    const gi = new THREE.BufferGeometry();
    gi.setAttribute("position", new THREE.Float32BufferAttribute(innen.P, 3));
    gi.setAttribute("color", new THREE.Float32BufferAttribute(innen.C, 3));
    gi.setIndex(innen.I);
    gruppe.add(new THREE.Mesh(gi, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const ga = new THREE.BufferGeometry();
    ga.setAttribute("position", new THREE.Float32BufferAttribute(aussen.P, 3));
    ga.setIndex(aussen.I);
    ga.computeVertexNormals();
    const lippe = new THREE.Mesh(ga, new THREE.MeshStandardMaterial({ color: 0x3a302a, roughness: 1, side: THREE.DoubleSide,
      emissive: 0x2a0800, emissiveIntensity: 0.5 }));
    lippe.receiveShadow = true;
    gruppe.add(lippe);
  }

  // ---- dunkle, zackige Felsbrocken auf beiden Rändern
  {
    const teile = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let r = 0;
    for (let i = 1; i < N; i++) for (const seite of [-1, 1]) {
      const anzahl = rauschen1(i * 3 + seite, k) > 0.45 ? 1 : 0;
      for (let j = 0; j < anzahl; j++) {
        const g = 0.35 + rauschen1(r++, k + 1) * 0.75 * Math.pow(Math.sin(Math.PI * i / N), 0.5);
        const lx = sx(i) + (rauschen1(r++, k) - 0.5) * 0.8, lz = mitte[i] + seite * (halb[i] + 1.0 + rauschen1(r++, k) * 1.2);
        p.set(lx, grund(lx, lz) + LIPPE * 0.6 * Math.pow(Math.sin(Math.PI * i / N), 0.4) + g * 0.1, lz);
        e.set(rauschen1(r++, k) * 3, rauschen1(r++, k) * 3, rauschen1(r++, k) * 3); q.setFromEuler(e);
        s.set(g * (1 + rauschen1(r++, k) * 0.8), g * 0.7, g);
        teile.push(new THREE.IcosahedronGeometry(1, 0).applyMatrix4(m.compose(p, q, s)));
      }
    }
    const pos = teile.flatMap(g => [...g.attributes.position.array]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const fels = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.95, flatShading: true,
      emissive: 0x3a0c02, emissiveIntensity: 0.6 }));
    fels.castShadow = fels.receiveShadow = true;
    gruppe.add(fels);
  }

  // ---- Glühen auf dem Boden ringsum (folgt dem Gelände, additiv)
  {
    const nx = 30, nz = 14, rx = laenge / 2 + 14, rz = breite / 2 + 12;
    const P = [], C = [], I = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const lx = (i / nx - 0.5) * 2 * rx, lzRoh = (j / nz - 0.5) * 2 * rz;
      const t = Math.min(N, Math.max(0, Math.round((lx / laenge + 0.5) * N)));
      const lz = lzRoh + mitte[t];
      const ab = Math.max(0, Math.abs(lzRoh) - halb[t]);                       // Abstand zur Risskante
      const laengs = Math.max(0, Math.abs(lx) - laenge / 2 + 2);
      const f = ab > 0.5 ? Math.exp(-(ab - 0.5) * 0.7) * Math.exp(-laengs * 0.45) : 0;   // nur außerhalb des Risses
      P.push(lx, grund(lx, lz) + 0.12, lz);
      C.push(0.32 * f, 0.08 * f, 0.015 * f);
      if (i < nx && j < nz) { const a = j * (nx + 1) + i; I.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(I);
    var scheinMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    gruppe.add(new THREE.Mesh(geo, scheinMat));
  }

  let zeit = 0;
  function aktualisiere(dt) {
    zeit += dt;
    lavaMat.uniforms.uZeit.value = zeit;
    scheinMat.opacity = 0.85 + 0.15 * Math.sin(zeit * 1.3);
  }
  return { gruppe, aktualisiere };
}

// Lavafeld (große Feuerquelle, Alex 07.12.: eine Spalte allein ist zum Heilen viel zu kurz): Hauptriss + verzweigte
// Seitenrisse + kleine Lavatümpel auf versengtem Boden, etwa 120 × 80 m. Heil-/Tankbereich legt quellen.js als Ellipse
// darüber (HALBACHSEN). Alle Teile in Feldkoordinaten (lokal X = Längsachse des Feldes).
// Claude 23.12. (Alex: „der Wirkbereich soll gleich, also gleich groß sein“): je Welt flächengleich zum See (quellen.js setzt das Maß
// VOR dem Aufbau; Seitenverhältnis 1,5 bleibt). Wer die Werte später braucht, merkt sie sich beim Anlegen.
export const LAVAFELD_HALBACHSEN = { laengs: 60, quer: 40 };
export function setzeLavafeldFlaeche(flaeche) { const k = Math.sqrt(flaeche / (Math.PI * 60 * 40)); LAVAFELD_HALBACHSEN.laengs = 60 * k; LAVAFELD_HALBACHSEN.quer = 40 * k; return k; }
// Risse in Feldkoordinaten: [lx, lz, Drehung gegen die Längsachse, Länge, Breite]
const LAVAFELD_RISSE = [
  [0, 0, 0, 62, 7.5],                             // Hauptriss
  [-12, 11, 0.5, 30, 4.5],                        // Seitenrisse, unregelmäßig abzweigend
  [19, -10, 1.05, 24, 4],
  [33, 7, -0.3, 22, 3.5],
  [-37, -7, -0.95, 18, 3.5],
  [6, 24, 0.15, 10, 6],                           // kleine Tümpel (kurz und breit)
  [-22, -24, -0.3, 9, 5.5],
  [40, -22, 0.4, 8, 5],
];
/** Spitzen der längeren Risse in Weltkoordinaten, mit der Richtung, in die der Riss dort ausläuft (für baeche.js:
 *  an einer Rissspitze quillt die Lava aus dem Feld und läuft talwärts). Reine Rechnung, legt nichts an. */
export function lavafeldRissSpitzen({ x, z, winkel }) {
  const aus = [];
  const k = LAVAFELD_HALBACHSEN.laengs / 60;
  for (const [lx0, lz0, w, laenge0] of LAVAFELD_RISSE) {
    if (laenge0 < 16) continue; const lx = lx0 * k, lz = lz0 * k, laenge = laenge0 * k;
    const c = Math.cos(winkel), s = Math.sin(winkel), mx = x + lx * c + lz * s, mz = z - lx * s + lz * c;
    const rx = Math.cos(winkel + w), rz = -Math.sin(winkel + w);      // lokale X-Achse einer um (winkel + w) gedrehten Gruppe
    for (const seite of [-1, 1]) aus.push({ x: mx + rx * seite * laenge / 2, z: mz + rz * seite * laenge / 2, rx: rx * seite, rz: rz * seite });
  }
  return aus;
}

export function baueLavafeld({ hohen, x, z, winkel }) {
  const gruppe = new THREE.Group();
  const teile = [];
  const c = Math.cos(winkel), s = Math.sin(winkel);
  // Feldkoordinaten → Welt (gleiche Drehung wie eine Gruppe mit rotation.y = winkel)
  const welt = (lx, lz) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
  const riss = (lx, lz, w, laenge, breite) => {
    const p = welt(lx, lz);
    const r = baueLavaspalte({ hohen, x: p.x, z: p.z, winkel: winkel + w, laenge, breite });
    teile.push(r); gruppe.add(r.gruppe);
  };
  { const k = LAVAFELD_HALBACHSEN.laengs / 60; for (const [lx, lz, w, laenge, breite] of LAVAFELD_RISSE) riss(lx * k, lz * k, w, laenge * k, breite * Math.sqrt(k)); }

  // versengter Boden: dunkle, zur Mitte hin dichtere Fläche mit ausgefranstem Rand (folgt dem Gelände)
  {
    const { laengs, quer } = LAVAFELD_HALBACHSEN;
    const nx = 40, nz = 28, rx = laengs * 1.25, rz = quer * 1.25;
    const P = [], C = [], I = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const lx = (i / nx - 0.5) * 2 * rx, lz = (j / nz - 0.5) * 2 * rz;
      const e = Math.sqrt((lx / laengs) ** 2 + (lz / quer) ** 2);
      const zacke = 0.18 * Math.sin(lx * 0.21 + lz * 0.13) * Math.sin(lx * 0.07 - lz * 0.31);
      const a = Math.max(0, Math.min(1, (1.18 + zacke - e) / 0.4)) * 0.72;
      const p = welt(lx, lz);
      P.push(p.x, hohen.hill(p.x, p.z) + 0.07, p.z);
      C.push(0.09, 0.07, 0.06, a);
      if (i < nx && j < nz) { const k = j * (nx + 1) + i; I.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(C, 4));
    geo.setIndex(I);
    const boden = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    boden.receiveShadow = true;
    boden.renderOrder = -1;
    gruppe.add(boden);
  }
  return { gruppe, aktualisiere: (dt) => { for (const t of teile) t.aktualisiere(dt); } };
}
