// welt.js – Gelände, Himmel, Licht, Wasser, Bäume, Felsen, Nebel.
// Der Weltboden ist eine analytische Höhenfunktion (hill(x,z)), damit
// Kollision und Mesh immer übereinstimmen. Talkessel mit Seemulde,
// unregelmäßiger Bergkranz am Rand (Gipfel, Sättel, Täler).

import * as THREE from "three";
import { erzeugeZufall } from "./zufall.js";
import { erzeugeVegetation } from "./vegetation.js";
import { SPUR_GLSL, spurUniformsEinhaengen } from "./spur.js";
import { erzeugeUferTextur, erzeugeUferzier, erzeugeSpiegelung, erzeugeBergwald, bodenTexturen, UFER_WEITE, UFER_TIEFE_MAX } from "./landschaft.js";

export const WELT_RADIUS = 650;          // Halbmesser ~650 m -> ca. 1,3 km Durchmesser
export const WASSER_HOEHE = 0;
const RAND_START = 520;                  // ab hier steigt der Bergkranz

// Höhlen (Etappe 3a-Nachbesserung): Wasserhöhle und Feuerhöhle sitzen im
// Bergkranz – als steiler Felsausläufer, der aus dem Bergkranz ins Tal
// zieht, ~424 m vom Stadtzentrum (0,0) auf gegenüberliegenden Seiten.
// Die Maulsobhöhe wird hier schon in hill() eingeformt (Massiv + Standfläche).
function polarHöhle(winkelGrad, radius) {
  const th = winkelGrad * Math.PI / 180;
  return { x: Math.cos(th) * radius, z: Math.sin(th) * radius, winkel: winkelGrad, rad: th };
}
export const HÖHLEN_ORTE = {
  wasser: polarHöhle(105, 424),   // Blick der Höhle zum Talzentrum
  feuer: polarHöhle(285, 424),
};
const HÖHLEN_LISTE = Object.values(HÖHLEN_ORTE);

// ------------------------------------------------------------------
// Glatter periodischer Rauschterm über überlagerten Sinus/Cosinus-Termen
// (billig, deterministisch, keine Tabellen nötig).
function wdr(x, z, p) {
  return (
    Math.sin(x * 0.013 + p) * Math.cos(z * 0.017 - p * 1.3) +
    0.5 * Math.sin(x * 0.031 - p * 2.1) * Math.cos(z * 0.027 + p * 0.7) +
    0.25 * Math.sin(x * 0.067 + p * 3.3) * Math.cos(z * 0.059 - p)
  );
}

// ------------------------------------------------------------------
// Höhenfunktion: analytisch. Bergkranz mit eckabhängiger Profilsumme
// -> einzelne Gipfel, Sättel und Täler statt gleichförmiger Mauer.
export function erzeugeHohenfunktion(zufall) {
  // Feste Phasen aus dem Seed -> reproduzierbar.
  const wellen = [];
  for (let i = 0; i < 6; i++) {
    wellen.push({
      ax: 0.004 + zufall.naechste() * 0.012,
      az: 0.004 + zufall.naechste() * 0.012,
      amp: 0.5 + zufall.naechste() * 1.4,
      px: zufall.zwischen(0, 6.28),
      pz: zufall.zwischen(0, 6.28),
    });
  }
  // Bergprofil: mehrere Frequenzen über den Winkel -> Gipfel/Sättel
  const profil = [
    { f: 2, amp: 0.30, p: zufall.zwischen(0, 6.28) },
    { f: 3, amp: 0.24, p: zufall.zwischen(0, 6.28) },
    { f: 5, amp: 0.16, p: zufall.zwischen(0, 6.28) },
    { f: 8, amp: 0.10, p: zufall.zwischen(0, 6.28) },
    { f: 13, amp: 0.06, p: zufall.zwischen(0, 6.28) },
  ];
  const randStartPhasen = profil.map((_, i) => zufall.zwischen(0, 6.28));
  // Seemulde: Kreisbecken (fester Ort, damit Stadt/See sicher passen)
  const see = { x: -230, z: 170, radius: 150, tiefe: 9 };

  function bergprofil(theta) {
    let v = 0;
    for (const w of profil) v += w.amp * Math.sin(theta * w.f + w.p);
    return v; // ca. -0.86 .. +0.86
  }

  function hill(x, z) {
    let h = 4.5; // Ebene in der Beckenmitte
    for (const w of wellen) {
      h += w.amp * Math.sin(x * w.ax + w.px) * Math.cos(z * w.az + w.pz);
    }
    // Bergkranz am Weltrand: Basis + eckabhängige Gipfel/Sättel + Rauschen
    const r = Math.hypot(x, z);
    if (r > RAND_START - 90) {
      const theta = Math.atan2(z, x);
      let rs = RAND_START;
      for (let i = 0; i < profil.length; i++) {
        rs += (26 - i * 4) * Math.sin(theta * profil[i].f + randStartPhasen[i]);
      }
      if (r > rs) {
        const t = Math.min(1, (r - rs) / (WELT_RADIUS - rs));
        const basis = t * t * (108 + 30 * bergprofil(theta));
        const gipfel = Math.max(0, bergprofil(theta * 1.7 + 2.4)) * t * 46;
        const ruckel = wdr(x, z, 3.7) * 9 * t;
        h += basis + gipfel + ruckel;
        // hinter dem Kranz wieder eben auslaufen
        if (r > WELT_RADIUS) h -= Math.min(60, (r - WELT_RADIUS) * 0.5);
      }
    }
    // Felsmassiv-Ausläufer der Höhlen (Etappe 3a-Nachbesserung): steiler
    // Ausläufer aus dem Bergkranz ins Tal; die Höhlen sitzen an seiner
    // Talseite. Vor dem Maul wird eine ebene Standfläche geformt
    // (Nest-Felsvorsprung, Wasserfall-Becken, Landefläche).
    for (const ho of HÖHLEN_LISTE) {
      const sRad = x * Math.cos(ho.rad) + z * Math.sin(ho.rad);  // radial
      if (sRad < 385 || sRad > 655) continue;
      const l = -x * Math.sin(ho.rad) + z * Math.cos(ho.rad);    // seitlich
      const wl = Math.exp(-(l * l) / 7200);            // sigma ~60 m (breiter Rücken statt Zipfel)
      const ein = THREE.MathUtils.smoothstep(sRad, 432, 470);   // steile Wand
      const aus = 1 - THREE.MathUtils.smoothstep(sRad, 548, 630);
      const masse = wl * ein * aus;
      // Ruckel brechen die glatte Kegelform (sonst wirkt es wie ein Hügel):
      // stark, in Wellenlänge ~100–200 m (terrainMesh hat 7,5 m/Quad)
      const ruck = THREE.MathUtils.clamp(0.78 + 0.55 * wdr(x * 2.1, z * 2.1, 6.1), 0.35, 1.38);
      h += 72 * masse * ruck;
      // feines Gekröse gegen die glatte Flucht
      h += 10 * Math.sin(x * 0.16 + ho.winkel * 3) * Math.sin(z * 0.13 - ho.winkel) * masse;
      // Standfläche vor UND hinter dem Maul planer formen (bis 448,
      // sonst ragt das Gelände durch den dunklen Innenraum)
      const ws = THREE.MathUtils.smoothstep(sRad, 392, 399) *
        (1 - THREE.MathUtils.smoothstep(sRad, 428, 448));
      h += (5.5 - h) * ws * wl;
      // Höhleninneres frei halten: in der Mulde hinter dem Maul liegt der Boden auf Sohlenhöhe
      const innen = (1 - THREE.MathUtils.smoothstep(Math.abs(l), 12, 16)) *
        THREE.MathUtils.smoothstep(sRad, 418, 422) * (1 - THREE.MathUtils.smoothstep(sRad, 444, 450));
      h += (5.3 - h) * innen;
    }
    // Seemulde weich ausschneiden
    const dSee = Math.hypot(x - see.x, z - see.z);
    if (dSee < see.radius * 1.6) {
      const f = Math.max(0, 1 - dSee / see.radius);
      h -= f * f * (see.tiefe + 3.5);
    }
    return h;
  }

  // Waldrauschen: hohe Werte = dichte Waldfläche (dunkler Boden)
  function wald(x, z) {
    const v = wdr(x, z, 11.3) + 0.4 * Math.sin(x * 0.006 + 1.2) * Math.cos(z * 0.005 - 0.8);
    return THREE.MathUtils.clamp((v + 0.5) / 1.5, 0, 1);
  }

  // Untergrund für Kollision: Geländehöhe, aber über dem See der Seegrund.
  function grund(x, z) { return Math.max(hill(x, z), -see.tiefe - 4); }

  // Einfluss des Höhlen-Felsmassivs (0..1) – für die Felsfärbung
  function masse(x, z) {
    for (const ho of HÖHLEN_LISTE) {
      const sRad = x * Math.cos(ho.rad) + z * Math.sin(ho.rad);
      if (sRad < 385 || sRad > 655) continue;
      const l = -x * Math.sin(ho.rad) + z * Math.cos(ho.rad);
      return Math.exp(-(l * l) / 7200) *
        THREE.MathUtils.smoothstep(sRad, 432, 470) *
        (1 - THREE.MathUtils.smoothstep(sRad, 548, 630));
    }
    return 0;
  }

  // ---- NUR OPTIK (Claude 19.12.2026, Alex: „der See ist unnatürlich rund“, „die Berge“ – „nichts ändern, was die
  // Balance ändern würde“). hill() bleibt die Wahrheit für Kollision, KI, Tanken und Pflanzen-Standorte; optik() gibt an,
  // um wie viel das GEZEICHNETE Gelände davon abweicht:
  //   * am Seeufer bis etwa ±1,4 m: bei gut 10 % Gefälle wandert die Uferlinie dadurch um bis zu ±14 m – aus dem Kreis
  //     wird ein See mit Buchten und Landzungen (die spielrelevante Fläche bleibt der Kreis; der Unterschied liegt im
  //     flachen Uferwasser)
  //   * im Gebirge (ab 38 m Höhe, nicht am Höhlenmassiv) schroffe Kämme und Rinnen (bis ±11 m) und höhere Gipfel
  //     (bis +16 m) – dort oben fliegt man nur am Weltrand entlang
  // Eigenes Hash-Rauschen – verbraucht keine Zufallszahlen des Welt-Zufalls (sonst stünden Bäume und Felsen anders).
  const oHash = (ix, iz) => { let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  function oRausch(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = oHash(ix, iz), b = oHash(ix + 1, iz), c = oHash(ix, iz + 1), d = oHash(ix + 1, iz + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const kamm = (v) => 1 - Math.abs(2 * v - 1);
  function optik(x, z, h = hill(x, z)) {
    let d = 0;
    const R = see.radius, dSee = Math.hypot(x - see.x, z - see.z);
    if (dSee > R * 0.2 && dSee < R * 0.82) {
      const fenster = THREE.MathUtils.smoothstep(dSee, R * 0.2, R * 0.32) * (1 - THREE.MathUtils.smoothstep(dSee, R * 0.58, R * 0.82));
      const th = Math.atan2(z - see.z, x - see.x);
      const form = 0.55 * Math.sin(th * 2 + 1.3) + 0.45 * Math.sin(th * 3 - 0.6) + 0.3 * Math.sin(th * 5 + 2.2);   // Buchten, Landzungen
      const n = (oRausch(x / 34 + 11, z / 34 + 7) - 0.5) * 1.4 + (oRausch(x / 13, z / 13 + 40) - 0.5) * 0.6;
      d += fenster * (0.75 * form + 0.75 * n);
    }
    if (h > 38) {
      const m = masse(x, z);
      if (m < 0.2) {
        // nur Wellenlängen, die das 5-m-Netz sauber zeichnet (eine dritte, 15-m-Lage ergab einen Sägezahn-Grat)
        const k = kamm(oRausch(x / 85 + 3, z / 85 + 9)) * 0.62 + kamm(oRausch(x / 38 + 21, z / 38 + 5)) * 0.38;
        const frei = 1 - THREE.MathUtils.smoothstep(m, 0.02, 0.2);
        d += ((k - 0.5) * 22 * THREE.MathUtils.smoothstep(h, 42, 115) + 16 * THREE.MathUtils.smoothstep(h, 78, 150)) * frei;   // Kämme/Rinnen ±11 m, Gipfel bis 16 m höher
      }
    }
    // Claude 19.12. (Alex: „als ob außenherum ein komplettes Gebirge wäre – eine Zivilisation mitten im Gebirge“):
    // jenseits des Weltrands (dorthin kommt kein Drache) geht das gezeichnete Gelände in das Umland-Gebirge über,
    // statt hinter dem Bergkranz wieder abzufallen
    // Claude 19.12. (Alex: „Integriere den Felsen besser in die Landschaft“): Hinter dem Höhlenmaul ist der Ausläufer
    // gespielt ein glatter, buckliger Hügel mit Senken bis zum Bergkranz. Gezeichnet wird daraus ein durchgehender,
    // schroffer Felsrücken, der vom Portal zum Bergkranz ansteigt: Senken werden um höchstens 16 m aufgefüllt, dazu
    // Zacken von ±4,5 m. Vor dem Maul (Nester, Landeplatz) bleibt alles, wie es gespielt wird.
    for (const ho of HÖHLEN_LISTE) {
      const sRad = x * Math.cos(ho.rad) + z * Math.sin(ho.rad);
      if (sRad < 455 || sRad > 660) continue;
      const l = -x * Math.sin(ho.rad) + z * Math.cos(ho.rad);
      if (Math.abs(l) > 200) continue;
      const ein = THREE.MathUtils.smoothstep(sRad, 455, 485), breit = Math.exp(-(l * l) / (2 * 78 * 78));
      const ruecken = (56 + (sRad - 470) * 0.4) * breit;
      const fuell = THREE.MathUtils.clamp(ruecken - (h + d), 0, 16);
      const zacken = (kamm(oRausch(x / 26 + 7, z / 26 + 3)) - 0.5) * 9 * breit;
      d += (fuell + zacken) * ein;
    }
    const r = Math.hypot(x, z);
    if (r > WELT_RADIUS) {
      // Hinter dem Grat fällt hill() mit einem Knick ab – das Raster zeichnete diese Messerkante als Sägezahn. Gezeichnet
      // läuft der Hang stattdessen mit seiner Steigung am Grat weich aus (Kuppe) und geht dann ins Umland über.
      const ux = x / r, uz = z / r, hK = hill(ux * WELT_RADIUS, uz * WELT_RADIUS);
      const steigung = Math.max(0, (hK - hill(ux * (WELT_RADIUS - 4), uz * (WELT_RADIUS - 4))) / 4), L = 24;
      const kuppe = hK + d + steigung * L * (1 - Math.exp(-(r - WELT_RADIUS) / L));
      const w = THREE.MathUtils.smoothstep(r, WELT_RADIUS, 790);
      d = kuppe + (Math.max(umland(x, z), kuppe) - kuppe) * w - h;
    }
    return d;
  }
  /** Höhe des Umland-Gebirges (nur Zeichnung): gratige Kämme und Täler, nach außen immer höher. */
  function umland(x, z) {
    const r = Math.hypot(x, z);
    const k = kamm(oRausch(x / 620 + 1.7, z / 620 + 4.1)) * 0.5 + kamm(oRausch(x / 270 + 9.3, z / 270 + 2.2)) * 0.28 + kamm(oRausch(x / 115 + 5.5, z / 115 + 7.7)) * 0.15 + kamm(oRausch(x / 52 + 3.3, z / 52 + 8.8)) * 0.07;
    const weit = THREE.MathUtils.smoothstep(r, 700, 1900);
    // hoch 2,6: breite Täler, steile, spitze Gipfel (statt runder Kuppen)
    const u = 55 + Math.pow(k, 2.6) * (430 + 420 * weit) + 40 * weit;
    const g = gletscher(x, z);
    return g ? u + (g.h(u) - u) * g.w : u;
  }
  /** Gletscher im Umland hinter dem See (Claude 20.12., Alex: „ein Gletscher mit Gletscherzunge im Hintergrund“) – nur
   *  Zeichnung, weit außerhalb des Spielfelds. Die Zunge fließt von einem Firnfeld (2000 m von der Mitte, ~670 m hoch)
   *  in einem Trogtal bis 820 m heran und endet auf einer Felsstufe über dem Bergkranz (vom Tal aus zu sehen). Ergebnis: eis (0..1), quer (−1..1 über die Zungenbreite),
   *  h(u) = gezeichnete Höhe aus der Umland-Höhe u, w = Gewicht. */
  const GL = { winkel: 2.6, r0: 820, r1: 2000 };
  function gletscher(x, z) {
    const r = Math.hypot(x, z);
    if (r < 640 || r > GL.r1 + 330) return null;
    const s = (r - GL.r0) / (GL.r1 - GL.r0), sc = Math.min(1, Math.max(0, s));      // 0 = Zungenende, 1 = Firnfeld
    let dw = Math.atan2(z, x) - (GL.winkel + 0.11 * Math.sin(sc * 5));                // geschwungene Mittellinie
    dw = Math.atan2(Math.sin(dw), Math.cos(dw));
    const quer = dw * r, halb = 95 + 330 * Math.pow(sc, 1.5), rand = 330 + 480 * sc;  // halbe Breite, Breite der Talflanken
    const aq = Math.abs(quer);
    if (aq > halb + rand) return null;
    const w = THREE.MathUtils.smoothstep(s, -0.12, -0.01) * (1 - THREE.MathUtils.smoothstep(s, 1.02, 1.28));
    if (w <= 0) return null;
    // Talboden entlang der Zunge: Die Zunge endet hoch über dem Bergkranz (vom Tal aus sichtbar), darunter eine steile Stufe
    const sohle = s < 0 ? 250 + s * 620 : 250 + 555 * Math.pow(sc, 0.9);
    const dicke = 46 * Math.sqrt(Math.min(1, Math.max(0, s) / 0.07));                 // Eis läuft am Zungenende aus
    const a = aq / halb;
    const eis = (1 - THREE.MathUtils.smoothstep(a, 0.84, 1.0)) * THREE.MathUtils.smoothstep(s, 0.0, 0.035) * (1 - THREE.MathUtils.smoothstep(s, 1.0, 1.2));
    const kante = sohle + dicke * 0.65;
    const h = a <= 1
      ? () => sohle + dicke * (1 - 0.35 * a * a)                                      // gewölbte Eisfläche
      : (u) => {
        // Talflanke: das natürliche Relief des Umlands, zum Firnfeld hin zu einem Massiv angehoben; zum Eisrand hin
        // fällt es auf die Eiskante ab (Trogtal), nach außen geht es ins unveränderte Umland über
        const aussenW = 1 - THREE.MathUtils.smoothstep(aq, halb + rand * 0.5, halb + rand);
        const U = u + (u * 0.55 * sc + 250 * sc) * aussenW;
        const tal = THREE.MathUtils.smoothstep(aq, halb, halb + rand * 0.42);
        const mindest = kante + (aq - halb) * 0.3 * aussenW;
        return kante + (Math.max(U, mindest * aussenW + U * (1 - aussenW)) - kante) * tal;
      };
    return { eis, quer: quer / halb, h, w };
  }
  /** „Farbhöhe“: Höhe, nach der Wiese, Fels und Schnee gefärbt werden. Claude 20.12. (Alex: „Die Schneekante auf halber
   *  Höhe sieht komisch aus … unten hohen Baumbewuchs, auf bestimmter Höhe weniger, Schnee erst auf den Gipfeln“): Der
   *  Bergkranz bekam ab ~120 m Schnee, das höhere Umland dahinter erst ab 420 m – ein weißes Band mitten im Hang. Jetzt
   *  gilt überall dieselbe Höhenstufung: Tal bis 34 m unverändert, Bergwald und Matten bis ~175 m (Farbhöhe ≤ 42),
   *  darüber Fels, Schnee erst ab etwa 430 m (Farbhöhe 116) – also nur auf den Gipfeln des Umlands. */
  function farbHoehe(x, z, y) {
    if (y <= 34) return y;
    if (y < 175) return 34 + (y - 34) * (8 / 141);
    return 42 + (y - 175) * 0.29;
  }

  return { hill, grund, see, wald, masse, optik, oRausch, umland, farbHoehe, gletscher };
}

// ------------------------------------------------------------------
/** Zusätzliche ZEICHEN-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (Claude 19.12.2026). three.js vergibt
 *  jedem Objekt (Geometrie, Material, Netz, Textur) eine Kennung per Math.random. Die Balance-Messungen laufen mit
 *  festem Zufall – jedes zusätzliche Objekt verschöbe dort die Zahlenfolge und damit jede Runde. Hier bekommt three für
 *  die Dauer des Anlegens einen eigenen Zähler; die Folge des Spiels bleibt unberührt (am 19.12. gegengeprüft: gleiche
 *  Startwerte → Runden Zug um Zug gleich wie vor den Grafik-Änderungen). */
let optikZaehler = 20261219;
export function nurOptik(fn) {
  const alt = Math.random;
  Math.random = () => (optikZaehler = (Math.imul(optikZaehler, 1664525) + 1013904223) >>> 0) / 4294967296;
  try { return fn(); } finally { Math.random = alt; }
}

export function erzeugeWelt({ szene, seed }) {
  const zufall = erzeugeZufall(seed ^ 0x9e3779b9);
  const hohen = erzeugeHohenfunktion(zufall);

  // ---- Himmel (Verlaufskuppel) + Nebel
  const HIMMEL_ZENNIT = new THREE.Color(0x3a6db4);
  const HIMMEL_HORIZONT = new THREE.Color(0xd3deea);
  const himmel = new THREE.Mesh(
    new THREE.SphereGeometry(3200, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZennit: { value: HIMMEL_ZENNIT.clone().convertSRGBToLinear() },
        uHorizont: { value: HIMMEL_HORIZONT.clone().convertSRGBToLinear() },
        uZeit: { value: 0 },
        uSonne: { value: new THREE.Vector3(320, 520, 180).normalize() },
      },
      vertexShader: `
        varying vec3 vRichtung;
        void main() {
          vRichtung = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uZennit;
        uniform vec3 uHorizont;
        uniform float uZeit;
        uniform vec3 uSonne;
        varying vec3 vRichtung;
        // ACES-Filmic (Näherung), passend zum Tonemapping der Szenenmaterialien
        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }
        // Claude 12.12.: Wolken (ziehende Schönwetterwolken aus vier Lagen Rauschen) und Sonnenscheibe –
        // der Himmel war ein leerer Verlauf
        float hHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float hRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hHash(i), hHash(i + vec2(1, 0)), f.x), mix(hHash(i + vec2(0, 1)), hHash(i + vec2(1, 1)), f.x), f.y); }
        float hFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * hRausch(p); p = p * 2.03 + 17.0; a *= 0.5; } return s / 0.875; }
        void main() {
          vec3 dir = normalize(vRichtung);
          float h = clamp(dir.y, -0.1, 1.0);
          vec3 unten = uHorizont * 0.72;
          vec3 c = mix(uHorizont, uZennit, pow(max(h, 0.0), 0.6));
          // Sonne: Scheibe + weiter Schein
          float sd = max(dot(dir, uSonne), 0.0);
          c += vec3(1.0, 0.86, 0.6) * (pow(sd, 900.0) * 6.0 + pow(sd, 40.0) * 0.35 + pow(sd, 6.0) * 0.10);
          // Wolken auf einer gedachten Ebene über der Welt; zum Horizont hin lösen sie sich im Dunst auf
          if (h > 0.03) {
            vec2 w = dir.xz / (dir.y + 0.18) * 1.5 + vec2(uZeit * 0.006, uZeit * 0.0025);
            float dichte = hFbm(w) * 0.78 + hRausch(w * 5.3 + 4.0) * 0.22;
            float wolke = smoothstep(0.50, 0.74, dichte) * smoothstep(0.03, 0.22, h);
            float licht = 0.72 + 0.28 * smoothstep(0.4, 0.8, hRausch(w * 1.3 + uSonne.xz * 0.3));   // sonnenzugewandte Seite heller
            vec3 wolkenFarbe = mix(vec3(0.62, 0.68, 0.78), vec3(1.0, 0.99, 0.96), licht) * (0.95 + 0.5 * pow(sd, 8.0));
            c = mix(c, wolkenFarbe, wolke * 0.85);
          }
          c = mix(unten, c, smoothstep(-0.1, 0.02, h));
          c = pow(aces(c), vec3(0.4545));
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
  szene.add(himmel);
  // Claude 19.12. (Alex: natürlichere Optik): Dunst, der mit der Entfernung stetig dichter wird (vorher linear ab 380 m) –
  // nahe Dinge bleiben klar, ferne Berge werden blass und bläulich (Luftperspektive)
  szene.fog = new THREE.FogExp2(0xc6d4e3, 0.00047);

  // ---- Sonne (warm) mit weichen Schatten + Hemisphärenlicht
  const sonne = new THREE.DirectionalLight(0xffe6c4, 2.65);
  sonne.position.set(320, 520, 180);
  sonne.castShadow = true;
  sonne.shadow.mapSize.set(2048, 2048);
  sonne.shadow.camera.near = 50;
  sonne.shadow.camera.far = 1400;
  const SCHATTEN_WEITE = 180;
  sonne.shadow.camera.left = -SCHATTEN_WEITE;
  sonne.shadow.camera.right = SCHATTEN_WEITE;
  sonne.shadow.camera.top = SCHATTEN_WEITE;
  sonne.shadow.camera.bottom = -SCHATTEN_WEITE;
  sonne.shadow.bias = -0.0006;
  szene.add(sonne);
  // Himmel bläulich, Boden grünlich -> räumlicheres Licht
  szene.add(new THREE.HemisphereLight(0xc6daf5, 0x7b8662, 1.0));

  // ---- Gelände (Mesh + Höhen-/Flächenfarben)
  const GROESSE = WELT_RADIUS * 2 + 200;
  const SEGMENTE = 200;
  const geo = new THREE.PlaneGeometry(GROESSE, GROESSE, SEGMENTE, SEGMENTE);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const farben = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color(0xd9c690);
  const cWieseHell = new THREE.Color(0x92a35f);   // Claude 19.12.: Wiesen olivgrün statt knallgrün
  const cWieseDunkel = new THREE.Color(0x6c8347);
  const cWald = new THREE.Color(0x4f683d);
  const cBergwald = new THREE.Color(0x34492b);
  /** Wie dicht der Bergwald steht (0..1) – gemeinsam für Bodenfarbe und Bäume: ab ~40 m, voll bis ~120 m, darüber
   *  immer lichter bis zur Baumgrenze bei ~180 m; nicht in Steilwänden, nicht am Höhlenmassiv, nicht am Gletscher. */
  function bergwaldDichte(x, z, hEcht, steil) {
    let d = THREE.MathUtils.smoothstep(hEcht, 36, 54) * (1 - THREE.MathUtils.smoothstep(hEcht, 118, 182));
    if (d <= 0) return 0;
    d *= 1 - THREE.MathUtils.smoothstep(steil, 1.25, 1.9);
    d *= 1 - THREE.MathUtils.smoothstep(hohen.masse(x, z), 0.05, 0.3);
    const g = hohen.gletscher(x, z);
    if (g) d *= 1 - Math.max(g.eis, 1 - THREE.MathUtils.smoothstep(Math.abs(g.quer), 1.0, 1.5)) * g.w;
    return d * (0.55 + 0.45 * THREE.MathUtils.smoothstep(hohen.oRausch(x / 95 + 2.5, z / 95 + 6.5), 0.25, 0.65));   // Lichtungen
  }
  const cFeld1 = new THREE.Color(0xbcab68);
  const cFeld2 = new THREE.Color(0x8e9858);
  const cFeld3 = new THREE.Color(0xa68b5a);
  const cFels = new THREE.Color(0x88827a);      // grau
  const cFelsHell = new THREE.Color(0xa39c92);
  const cSchnee = new THREE.Color(0xe9edf2);
  const tmp = new THREE.Color();
  const feldWinkel = 0.6; // Feldstreifen laufen unter diesem Winkel
  const fx = Math.cos(feldWinkel), fz = Math.sin(feldWinkel);
  // Claude 19.12.: Die Farbe je Punkt als Funktion. Sie läuft ZWEIMAL: einmal wie bisher über das alte Raster mit dem
  // Welt-Zufall (nur damit dessen Zahlenfolge unverändert bleibt – danach stehen Felsen und Bäume wie immer), einmal
  // über das feinere Zeichen-Netz mit eigenem Hash. h = gezeichnete Höhe (mit optik), hSpiel = Spielhöhe.
  const hv = (x, z) => { const h = hohen.hill(x, z); return h + hohen.optik(x, z, h); };
  function gelaendeFarbe(x, z, h, steil, streuung, hEcht) {
    const r = Math.hypot(x, z);
    const waldV = hohen.wald(x, z);
    if (h < 0.8) {
      tmp.copy(cSand);
    } else if (h < 42) {
      // Wiesen in hell/dunkel, durchsetzt von Feldern im Ring um die Stadt
      const wiese = 0.5 + 0.5 * wdr(x * 0.7, z * 0.7, 5.1);
      tmp.lerpColors(cWieseDunkel, cWieseHell, wiese);
      if (r > 165 && r < 340) {
        // Claude 20.12. (Alex: „Diese Längsstreifen sind seltsam“): Die Äcker waren durchlaufende Farbbänder quer durchs
        // Tal. Jetzt einzelne Flurstücke (64 × 38 m, versetzt wie Mauerwerk, knapp die Hälfte bestellt) mit Rain
        // dazwischen – nur Bodenfarbe.
        const fu = x * fx + z * fz, fv = -x * fz + z * fx;
        const iu = Math.floor(fu / 64), vv = fv / 38 + (((iu % 2) + 2) % 2 ? 0.5 : 0), iv = Math.floor(vv);
        const los = hohen.oRausch(iu + 300, iv + 700);                // fester Wert je Flurstück
        if (los < 0.44) {
          const lu = fu / 64 - iu, lv = vv - iv;
          const rain = Math.min(Math.min(lu, 1 - lu) * 64, Math.min(lv, 1 - lv) * 38);
          const feldFarbe = los < 0.15 ? cFeld1 : los < 0.3 ? cFeld2 : cFeld3;
          const m = THREE.MathUtils.smoothstep(rain, 2.5, 8) * THREE.MathUtils.smoothstep(1 - Math.abs(r - 252) / 88, 0, 0.4);
          tmp.lerp(feldFarbe, m * 0.8);
        }
      }
      // Waldflächen dunkler
      tmp.lerp(cWald, THREE.MathUtils.smoothstep(waldV, 0.55, 0.8) * 0.75);
      tmp.offsetHSL(0, 0, (streuung() - 0.5) * 0.03);
      // Bergwald-Gürtel (nur Zeichnung, hEcht = gezeichnete Höhe): dunkler Waldboden, nach oben in Matten auslaufend
      if (hEcht !== undefined && hEcht > 34) tmp.lerp(cBergwald, Math.min(1, bergwaldDichte(x, z, hEcht, steil) * 1.15));
    } else if (h < 128) {
      // felsiger Übergang: Gras -> Fels, je steiler/höher desto mehr Fels
      const t = Math.min(1, (h - 42) / 63);
      tmp.lerpColors(cWieseDunkel, cFels, THREE.MathUtils.smoothstep(t + wdr(x, z, 8.2) * 0.12, 0.15, 0.95));
      tmp.lerp(cFelsHell, Math.max(0, wdr(x * 1.3, z * 1.3, 2.9)) * 0.4);
    } else {
      // Schnee nur auf den höchsten Gipfeln (weich, über Rauschen variieren)
      const t = (h - 128) / 45 + wdr(x, z, 4.4) * 0.15;   // 19.12.: Schnee erst weiter oben (der Kranz trug ein weißes Band)
      tmp.lerpColors(cFels, cSchnee, THREE.MathUtils.smoothstep(t, 0.35, 0.9));
    }
    // steile Flächen und das Höhlen-Felsmassiv: zu Fels mischen
    if (h > 1) {
      let felsig = Math.max(THREE.MathUtils.smoothstep(steil, 0.45, 1.1), hohen.masse(x, z));
      // im Bergwald-Gürtel (nur Zeichnung) bleibt auch der steilere Hang bewachsen; Fels zeigen dort nur die Wände
      if (hEcht !== undefined && hEcht > 34) felsig = Math.max(felsig * (1 - 0.9 * THREE.MathUtils.smoothstep(hEcht, 36, 54) * (1 - THREE.MathUtils.smoothstep(hEcht, 118, 182))),
        THREE.MathUtils.smoothstep(steil, 1.3, 1.9), hohen.masse(x, z));
      tmp.lerp(cFels, felsig * 0.92);
    }
  }
  // (die Streu-Funktionen einmal anlegen, nicht je Eckpunkt – sonst entstehen 130 000 Wegwerf-Funktionen je Welt)
  const streuWelt = () => zufall.naechste();
  let streuX = 0, streuZ = 0;
  const streuHash = () => hohen.oRausch(streuX * 7.3 + 5, streuZ * 7.3 + 9);
  // 1. Durchgang – altes Raster, Welt-Zufall (Ergebnis wird nicht gezeichnet)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = hohen.hill(x, z);
    const steil = Math.hypot(hohen.hill(x + 4, z) - h, hohen.hill(x, z + 4) - h) / 4;
    gelaendeFarbe(x, z, h, steil, streuWelt);
  }
  geo.dispose();
  // 2. Durchgang – Zeichen-Netz: feiner (5 m statt 7,5 m) und mit dem optischen Höhenversatz
  const SEGMENTE_OPTIK = 300;
  const geoOptik = nurOptik(() => new THREE.PlaneGeometry(GROESSE, GROESSE, SEGMENTE_OPTIK, SEGMENTE_OPTIK));
  geoOptik.rotateX(-Math.PI / 2);
  const posO = geoOptik.attributes.position, farbenO = new Float32Array(posO.count * 3), farbHO = new Float32Array(posO.count);
  for (let i = 0; i < posO.count; i++) {
    const x = posO.getX(i), z = posO.getZ(i);
    const h = hv(x, z);
    posO.setY(i, h);
    const steil = Math.hypot(hv(x + 4, z) - h, hv(x, z + 4) - h) / 4;
    streuX = x; streuZ = z;
    const fh = hohen.farbHoehe(x, z, h);
    farbHO[i] = fh;
    gelaendeFarbe(x, z, Math.max(fh, 0.85), steil, streuHash, h);   // Strand macht der Shader je Bildpunkt
    farbenO[i * 3] = tmp.r; farbenO[i * 3 + 1] = tmp.g; farbenO[i * 3 + 2] = tmp.b;
  }
  geoOptik.setAttribute("color", new THREE.BufferAttribute(farbenO, 3));
  geoOptik.setAttribute("aFarbH", new THREE.BufferAttribute(farbHO, 1));
  geoOptik.computeVertexNormals();
  const geländeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  // Struktur im Shader: Flecken auf drei Größenskalen (Wiesenflecken, Büschel, Körnung) – ortsfest, keine Textur nötig
  const bodenU = nurOptik(() => bodenTexturen());   // Gras-/Fels-/Sandtextur (landschaft.js), von allen Welten geteilt
  geländeMat.onBeforeCompile = (shader) => {
    spurUniformsEinhaengen(shader);
    Object.assign(shader.uniforms, bodenU);
    shader.uniforms.uHoehlenOrte = { value: new THREE.Vector4(HÖHLEN_ORTE.wasser.x, HÖHLEN_ORTE.wasser.z, HÖHLEN_ORTE.feuer.x, HÖHLEN_ORTE.feuer.z) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aFarbH;\nattribute vec2 aEis;\nvarying float vFarbH;\nvarying vec2 vEis;\nvarying vec3 vWeltPos;\nvarying float vWeltNormalY;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWeltPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWeltNormalY = normalize(mat3(modelMatrix) * objectNormal).y;\nvFarbH = aFarbH;\nvEis = aEis;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWeltPos;
        varying float vFarbH;
        varying vec2 vEis;
        varying float vWeltNormalY;${SPUR_GLSL}
        uniform sampler2D uTexGras, uTexFels, uTexSand;
        uniform vec4 uHoehlenOrte;
        uniform vec3 uMittelGras, uMittelFels, uMittelSand;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float bergFuell = 0.0;
        {
          vec2 q = vWeltPos.xz;
          float gross = gRausch(q / 60.0) * 0.6 + gRausch(q / 27.0) * 0.4;
          float mittel = gRausch(q / 11.0 + 7.3);
          float fein = gRausch(q / 1.6 + 3.1) * 0.6 + gRausch(q / 0.7) * 0.4;
          // Claude 19.12.: die feine Körnung flimmerte auf fernen Hängen als Punktmuster – mit der Entfernung ausblenden
          float nahAnteil = 1.0 - smoothstep(70.0, 280.0, distance(cameraPosition, vWeltPos));
          fein = mix(0.5, fein, nahAnteil);
          // Claude 19.12. (Stufe 2): echte Texturen als FEINSTRUKTUR – nah fein gekachelt, fern grob (verdeckt die Kachelung);
          // geteilt durch ihre Mittelfarbe, damit die Farbgebung des Geländes unverändert bleibt
          float texNah = 1.0 - smoothstep(45.0, 240.0, distance(cameraPosition, vWeltPos));
          vec3 tGras = mix(texture2D(uTexGras, q / 41.0).rgb, mix(texture2D(uTexGras, q / 4.3).rgb, texture2D(uTexGras, vec2(q.x * 0.799 - q.y * 0.602, q.x * 0.602 + q.y * 0.799) / 6.9 + 0.41).rgb, smoothstep(0.35, 0.65, mittel)), texNah) / uMittelGras;
          float sandAnteil = 0.0;
          // Claude 19.12.: Geröllfeld rund um die Höhlen – die Wiese reichte bis an die Felsbrocken, die Höhle stand wie
          // hingestellt auf dem Rasen. Jetzt läuft der Fels fleckig in die Wiese aus (nur Farbe, das Gelände bleibt).
          {
            float dh = min(distance(q, uHoehlenOrte.xy), distance(q, uHoehlenOrte.zw));
            float geroell = (1.0 - smoothstep(28.0, 88.0, dh + (gross - 0.5) * 56.0 + (mittel - 0.5) * 24.0)) * 0.88;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.246, 0.223, 0.195) * (0.88 + 0.26 * mittel), geroell);
          }
          float gruen = smoothstep(0.05, 0.25, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));   // nur Wiese
          // Claude 19.12.: graue Flächen sind Fels – auch tief unten (Höhlen-Ausläufer, Steilhänge). Sie bekamen dort bisher
          // die Gras-Textur und wirkten wie Lehmhügel.
          float felsV = 1.0 - smoothstep(0.04, 0.11, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
          vec3 farbe = diffuseColor.rgb;
          farbe *= 0.88 + 0.24 * gross;                                        // große Hell-Dunkel-Flecken
          farbe = mix(farbe, farbe * vec3(1.12, 1.06, 0.78), gruen * smoothstep(0.62, 0.85, gross) * 0.6);   // trockene, gelbliche Stellen
          farbe *= 0.93 + 0.14 * mittel;
          farbe *= 0.94 + 0.12 * fein;                                         // Körnung (Gras, Geröll)
          diffuseColor.rgb = farbe;
          // Claude 19.12.: Strand je Bildpunkt aus der Höhe (vorher je Eckpunkt → gezackte Kante), am Wasser nass und dunkel
          {
            float sandH = vWeltPos.y + (gross - 0.5) * 0.7 + (mittel - 0.5) * 0.35;
            float sand = 1.0 - smoothstep(0.45, 1.15, sandH);
            vec3 sandFarbe = vec3(0.69, 0.57, 0.28) * (0.9 + 0.2 * mittel) * (0.95 + 0.1 * fein);
            sandFarbe = mix(sandFarbe * vec3(0.55, 0.54, 0.5), sandFarbe, smoothstep(0.0, 0.5, vWeltPos.y));
            if (sand > 0.01) sandFarbe *= mix(vec3(1.0), mix(texture2D(uTexSand, q / 23.0).rgb, texture2D(uTexSand, q / 3.1).rgb, texNah) / uMittelSand, 0.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, sandFarbe, sand);
            gruen *= 1.0 - sand;
            sandAnteil = sand;
          }
          // Claude 12.12.: Berge – statt einer einheitlich braunen Fläche Felsbänder (Schichtung entlang der Höhe),
          // Grasflecken auf flachen Stellen im unteren Teil (bricht die Farbkante zur Wiese auf) und Schnee auf
          // flachen Stellen ganz oben
          float hoehe = vFarbH;                                 // Farbhöhe (im Umland gestaucht, siehe farbHoehe)
          if (hoehe > 28.0 || felsV > 0.05) {                   // im Tal entfällt die ganze Rechnung (außer auf Fels)
          float berg = max(smoothstep(34.0, 62.0, hoehe), felsV) * (1.0 - gruen);
          float n1 = gross, n2 = mittel;                        // vorhandenes Rauschen wiederverwenden
          // unregelmäßige Schichtung: breite, verbogene Bänder + feine Lagen, nur dezent (sonst wirkt es wie Höhenlinien)
          float n0 = gRausch(q / 90.0 + 5.0);
          float band = 0.5 + 0.5 * sin(hoehe * (0.16 + 0.10 * n0) + n1 * 7.0 + n2 * 3.0 + n0 * 11.0);
          band = mix(band, fein, 0.35);
          vec3 fels = farbe * (0.90 + 0.20 * band) * mix(vec3(1.10, 0.99, 0.86), vec3(0.86, 0.94, 1.08), n1);
          fels *= 0.93 + 0.14 * mittel;
          fels *= 0.90 + 0.14 * smoothstep(0.55, 0.95, vWeltNormalY);                    // steile Wände etwas dunkler
          // Claude 19.12.: grauer Fels statt Lehmbraun, dunkle Rinnen und Klüfte, helle Absätze – die Berge wirkten wie Hügel
          fels = mix(fels, vec3(dot(fels, vec3(0.333))) * vec3(0.96, 0.98, 1.06), 0.5);
          // Rinnen laufen hangabwärts: Rauschen in Polarkoordinaten, in Fallrichtung (zur Talmitte) langgezogen
          float rinne = gRausch(vec2(atan(q.y, q.x) * 70.0, length(q) / 60.0)) * 0.65 + gRausch(vec2(atan(q.y, q.x) * 190.0 + 5.0, length(q) / 28.0)) * 0.35;
          fels *= 0.80 + 0.36 * rinne;
          {
            float seite = 1.0 - smoothstep(0.55, 0.86, vWeltNormalY);                  // steile Wand: Textur von der Seite
            vec2 uvS = vec2(dot(q, vec2(0.7071)), vWeltPos.y);
            vec3 nahT = mix(texture2D(uTexFels, q / 9.0).rgb, texture2D(uTexFels, uvS / 9.0).rgb, seite);
            vec3 fernT = mix(texture2D(uTexFels, q / 57.0).rgb, texture2D(uTexFels, uvS / 57.0).rgb, seite);
            // zweite Lage, gedreht und in anderem Maßstab, fleckig eingemischt – verdeckt das regelmäßige Kachelmuster
            vec2 qd = vec2(q.x * 0.799 - q.y * 0.602, q.x * 0.602 + q.y * 0.799), ud = vec2(uvS.x * 0.799 - uvS.y * 0.602, uvS.x * 0.602 + uvS.y * 0.799);
            vec3 zweitT = mix(texture2D(uTexFels, qd / 15.7 + 0.37).rgb, texture2D(uTexFels, ud / 15.7 + 0.37).rgb, seite);
            vec3 felsT = mix(mix(fernT, nahT, texNah), zweitT, smoothstep(0.3, 0.7, n2) * 0.75);
            fels *= mix(vec3(1.0), felsT / uMittelFels, 0.9);
          }
          fels *= 0.80 + 0.32 * smoothstep(0.35, 0.9, vWeltNormalY);
          diffuseColor.rgb = mix(diffuseColor.rgb, fels, berg);
          bergFuell = berg;
          float flachStelle = smoothstep(0.86, 0.975, vWeltNormalY + (n2 - 0.5) * 0.06);
          float grasfleck = flachStelle * smoothstep(0.42, 0.66, n2 * 0.55 + n1 * 0.45) * smoothstep(30.0, 46.0, hoehe) * (1.0 - smoothstep(62.0, 98.0, hoehe));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.215, 0.062) * (0.8 + 0.5 * fein), grasfleck * 0.8);
          float schnee = smoothstep(116.0, 158.0, hoehe + (n1 - 0.5) * 34.0) * smoothstep(0.52, 0.84, vWeltNormalY + (n2 - 0.5) * 0.16);
          // Schnee nicht reinweiß: leicht bläulich, in Mulden dunkler – sonst verschwimmen die Schneeberge zu einer Fläche
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.76, 0.86) * (0.84 + 0.22 * n1) * (0.92 + 0.12 * fein), schnee * 0.92);
          }
          // Claude 20.12.: Gletscher im Umland – bläuliches Eis mit Querspalten, Schuttstreifen (Moränen) in der Mitte und am Rand
          if (vEis.x > 0.004) {
            float spalt = gRausch(vec2(length(q) / 8.0 + gross * 1.5, vEis.y * 2.5 + mittel));
            float spalten = smoothstep(0.58, 0.8, spalt) * (0.35 + 0.65 * abs(vEis.y));
            vec3 eis = vec3(0.60, 0.70, 0.78) * (0.88 + 0.2 * gross);
            eis = mix(eis, vec3(0.20, 0.42, 0.58), spalten * 0.75);
            float schutt = (1.0 - smoothstep(0.03, 0.10, abs(vEis.y + 0.22 + (mittel - 0.5) * 0.08))) * 0.6 + smoothstep(0.72, 0.97, abs(vEis.y)) * 0.75;
            eis = mix(eis, vec3(0.20, 0.19, 0.18) * (0.8 + 0.4 * mittel), schutt * 0.7);
            float eisAnteil = smoothstep(0.0, 0.3, vEis.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, eis, eisAnteil);
            bergFuell = max(bergFuell, eisAnteil);
          }
          diffuseColor.rgb *= mix(vec3(1.0), tGras, (0.35 + 0.5 * gruen) * (1.0 - bergFuell) * (1.0 - sandAnteil));
        }
        // Tornado-Spuren (spur.js): verkohlt mit Glutnestern bzw. nass mit Pfützen; ausgefranster Rand
        float spurGlut = 0.0, spurNass = 0.0, spurPfuetze = 0.0;
        {
          vec2 q = vWeltPos.xz;
          vec4 sp = spurBei(q);
          float rn = gRausch(q / 2.5 + 11.0) * 0.35 + gRausch(q / 8.0 + 4.0) * 0.4 + gRausch(q / 22.0 + 1.0) * 0.25 - 0.5;
          float rk = sp.r * (1.0 + rn * 1.5), rg = sp.g * (1.0 + rn * 1.5);   // ausgefranster Rand (0 bleibt 0)
          float kohle = smoothstep(0.3, 0.6, rk);
          float versengt = smoothstep(0.03, 0.3, rk);
          vec3 asche = mix(vec3(0.011, 0.010, 0.009), vec3(0.06, 0.057, 0.053), (gRausch(q / 1.1 + 2.0) * 0.6 + gRausch(q / 0.35) * 0.4) * smoothstep(0.3, 0.8, gRausch(q / 7.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.45, 0.34, 0.2), versengt * (1.0 - kohle));
          diffuseColor.rgb = mix(diffuseColor.rgb, asche, kohle);
          float risse = smoothstep(0.78, 0.9, gRausch(q / 1.1 + 5.0) * 0.7 + gRausch(q / 0.4) * 0.3)
                      * smoothstep(0.45, 0.7, gRausch(q / 6.0 + 9.0));                    // Glutnester gehäuft
          spurGlut = sp.b * sp.b * kohle * risse * 1.4 * (0.7 + 0.3 * sin(uSpurZeit * 3.0 + q.x * 0.7 + q.y * 0.4));
          spurNass = smoothstep(0.05, 0.4, rg);
          spurPfuetze = smoothstep(0.35, 0.9, sp.g) * smoothstep(0.66, 0.74, gRausch(q / 3.5 + 2.0) * 0.75 + gRausch(q / 1.1) * 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * diffuseColor.rgb * 1.3, spurNass * 0.6);  // satter, dunkler
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.028, 0.035), spurPfuetze * 0.9);
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        // Claude 19.12.: Felsrelief je Bildpunkt – grob (immer) und fein (nur nah), damit Licht und Schatten Struktur zeigen
        if (bergFuell > 0.01) {
          vec2 bq = vWeltPos.xz;
          float bNah = 1.0 - smoothstep(120.0, 520.0, distance(cameraPosition, vWeltPos));
          float c0 = gRausch(bq / 24.0 + 4.0), cx = gRausch((bq + vec2(2.5, 0.0)) / 24.0 + 4.0), cz = gRausch((bq + vec2(0.0, 2.5)) / 24.0 + 4.0);
          vec3 dW = vec3(c0 - cx, 0.0, c0 - cz) * 4.5;
          if (bNah > 0.0) {
            float f0 = gRausch(bq / 7.0) + 0.5 * gRausch(bq / 2.6 + 9.0);
            float fx = gRausch((bq + vec2(0.7, 0.0)) / 7.0) + 0.5 * gRausch((bq + vec2(0.7, 0.0)) / 2.6 + 9.0);
            float fz = gRausch((bq + vec2(0.0, 0.7)) / 7.0) + 0.5 * gRausch((bq + vec2(0.0, 0.7)) / 2.6 + 9.0);
            dW += vec3(f0 - fx, 0.0, f0 - fz) * 2.4 * bNah;
          }
          normal = normalize(normal + (viewMatrix * vec4(dW * bergFuell, 0.0)).xyz);
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, spurNass);
        roughnessFactor = mix(roughnessFactor, 0.06, spurPfuetze);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * spurGlut * 1.3;
        // Berghänge im eigenen Schatten waren fast schwarz: etwas Streulicht vom Himmel dazu
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.92, 0.98, 1.1) * bergFuell * 0.22;
        if (spurPfuetze > 0.0) {   // Pfützen spiegeln den Himmel, flach gesehen stärker
          float fres = 0.2 + 0.8 * pow(1.0 - abs(normalize(cameraPosition - vWeltPos).y), 3.0);
          totalEmissiveRadiance += vec3(0.42, 0.55, 0.7) * fres * spurPfuetze * 0.55;
        }`);
  };
  const gelände = new THREE.Mesh(geoOptik, geländeMat);
  gelände.receiveShadow = true;
  szene.add(gelände);
  // Umland-Gebirge (nur Zeichnung): grobes Netz (50 m) rund um das Spielgelände bis in den Dunst, gleiche Farben und
  // derselbe Shader. Es beginnt etwas unter dem Rand des feinen Netzes (Schürze), damit an der Naht keine Lücken klaffen.
  nurOptik(() => {
    const AUSSEN = 6500, TEILE = 260, innen = GROESSE / 2;      // 25-m-Raster, trifft die Kante des feinen Netzes (±750 m)
    const g = new THREE.PlaneGeometry(AUSSEN, AUSSEN, TEILE, TEILE);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, f = new Float32Array(p.count * 3), fhA = new Float32Array(p.count), eisA = new Float32Array(p.count * 2);
    const hoehe = (x, z) => hv(x, z) - 7 * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), innen, innen + 60));
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = hoehe(x, z);
      p.setY(i, h);
      const steil = Math.hypot(hoehe(x + 12, z) - h, hoehe(x, z + 12) - h) / 12;
      streuX = x; streuZ = z;
      fhA[i] = hohen.farbHoehe(x, z, h);
      gelaendeFarbe(x, z, Math.max(fhA[i], 0.85), steil, streuHash, h);
      f[i * 3] = tmp.r; f[i * 3 + 1] = tmp.g; f[i * 3 + 2] = tmp.b;
      const gl = hohen.gletscher(x, z);
      if (gl) { eisA[i * 2] = gl.eis * gl.w; eisA[i * 2 + 1] = gl.quer; }
    }
    // Felder ganz unter dem feinen Netz weglassen (eine Reihe Überlappung bleibt als Schürze)
    const alt = g.index.array, neu = [];
    for (let i = 0; i < alt.length; i += 3) {
      let drin = true;
      for (let k = 0; k < 3; k++) { const v = alt[i + k]; if (Math.max(Math.abs(p.getX(v)), Math.abs(p.getZ(v))) > innen - 24) { drin = false; break; } }
      if (!drin) neu.push(alt[i], alt[i + 1], alt[i + 2]);
    }
    g.setIndex(neu);
    g.setAttribute("color", new THREE.BufferAttribute(f, 3));
    g.setAttribute("aFarbH", new THREE.BufferAttribute(fhA, 1));
    g.setAttribute("aEis", new THREE.BufferAttribute(eisA, 2));          // Gletscher (nur im Umland-Netz; innen fehlt die Angabe = 0)
    g.computeVertexNormals();
    const umlandNetz = new THREE.Mesh(g, geländeMat);
    umlandNetz.name = "umland";
    szene.add(umlandNetz);
  });

  // ---- Felsen, Bäume, Büsche, Gras, Blumen: vegetation.js (Quaternius-Naturpaket, Detail nur nah an der Kamera)
  const pflanzen = erzeugeVegetation({ szene, hohen, zufall, sperrOrte: HÖHLEN_LISTE, weltRadius: WELT_RADIUS });
  hohen.hindernis = pflanzen.kollidiert;   // Bäume und Felsen für die Flugkollision (flug.js)
  hohen.sperrePflanzen = pflanzen.sperre;  // Flächen ohne Pflanzen (z. B. Lavafeld, quellen.js)

  // ---- Wasserfläche mit Wellen-/Glanz-Shader
  // mittlere Mulden-Tiefe an der Uferlinie (dort ist das Gelände 0 m hoch) – daraus die echte Wassertiefe im Shader
  const uferBasis = (() => {
    const s = hohen.see, w = s.tiefe + 3.5;
    let summe = 0, n = 0;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      for (let d = 30; d < s.radius * 1.2; d += 2) {
        if (hohen.hill(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d) >= 0) { const f = Math.max(0, 1 - d / s.radius); summe += f * f * w; n++; break; }
      }
    }
    return n ? summe / n : 0;
  })();
  const wasserUniforms = { uZeit: { value: 0 }, uUfer: { value: uferBasis }, uSonne: { value: new THREE.Vector3(320, 520, 180).normalize() },
    // Claude 12.12.: See-Mitte/-Radius/-Tiefe für Tiefenfarbe und Uferschaum
    uSee: { value: new THREE.Vector4(hohen.see.x, hohen.see.z, hohen.see.radius, hohen.see.tiefe + 3.5) },
    // Claude 19.12.: gezeichnete Wassertiefe rund um den See (das Ufer ist kein Kreis mehr) + Spiegelung (landschaft.js)
    uUferTex: { value: nurOptik(() => erzeugeUferTextur(hohen, hv)) },
    uUferOrt: { value: new THREE.Vector3(hohen.see.x, hohen.see.z, UFER_WEITE) } };
  const wasser = new THREE.Mesh(
    new THREE.PlaneGeometry(1500, 1500, 1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      uniforms: wasserUniforms,
      vertexShader: `
        uniform float uZeit;
        varying vec3 vWelt;
        varying vec3 vNormal;
        void main() {
          vec3 p = position;
          vec4 welt = modelMatrix * vec4(p, 1.0);
          // kleine Verschiebung für lebendige Oberfläche
          welt.y += 0.12 * sin(welt.x * 0.15 + uZeit * 1.4) + 0.10 * sin(welt.z * 0.11 - uZeit * 1.1);
          vWelt = welt.xyz;
          float nx = 0.15 * cos(welt.x * 0.15 + uZeit * 1.4) * 0.12
                   + 0.09 * cos((welt.x + welt.z) * 0.31 - uZeit * 0.7);
          float nz = -0.11 * cos(welt.z * 0.11 - uZeit * 1.1)
                   + 0.07 * cos((welt.x + welt.z) * 0.27 + uZeit * 0.9);
          vNormal = normalize(vec3(-nx, 1.0, -nz));
          gl_Position = projectionMatrix * viewMatrix * welt;
        }`,
      fragmentShader: `
        uniform vec3 uSonne;
        uniform float uZeit;
        uniform vec4 uSee;
        uniform float uUfer;
        uniform sampler2D uUferTex;
        uniform vec3 uUferOrt;
        uniform sampler2D uSpiegel;
        uniform mat4 uSpiegelMatrix;
        uniform float uSpiegelAn;
        uniform float uSpiegelProbe;
        varying vec3 vWelt;
        varying vec3 vNormal;
        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y); }
        // Wellenhöhe aus wandernden Rausch-Lagen (zwei Richtungen) – daraus die Neigung je Bildpunkt
        float wellen(vec2 p) {
          return wRausch(p * 0.22 + vec2(uZeit * 0.35, uZeit * 0.12)) * 0.55
               + wRausch(p * 0.55 + vec2(-uZeit * 0.5, uZeit * 0.31)) * 0.30
               + wRausch(p * 1.7 + vec2(uZeit * 0.9, -uZeit * 0.7)) * 0.15;
        }
        void main() {
          // Claude 12.12.: der See war von oben eine einfarbige blaue Scheibe. Jetzt: Wellen je Bildpunkt,
          // Tiefenfarbe (Ufer türkis und durchscheinend, Mitte dunkel), Himmelsspiegelung, Glitzern, Uferschaum.
          vec3 viewDir = normalize(cameraPosition - vWelt);
          float fern = clamp(distance(cameraPosition, vWelt) / 500.0, 0.0, 1.0);
          vec2 p = vWelt.xz;
          float e = 0.6;
          float h0 = wellen(p);
          // Neigung nur aus den beiden groben Lagen (die feine dritte Lage flimmert ohnehin nur)
          vec2 pa = p * 0.22 + vec2(uZeit * 0.35, uZeit * 0.12), pb = p * 0.55 + vec2(-uZeit * 0.5, uZeit * 0.31);
          float g0 = wRausch(pa) * 0.55 + wRausch(pb) * 0.30;
          float hx = wRausch(pa + vec2(e * 0.22, 0.0)) * 0.55 + wRausch(pb + vec2(e * 0.55, 0.0)) * 0.30 + (h0 - g0);
          float hz = wRausch(pa + vec2(0.0, e * 0.22)) * 0.55 + wRausch(pb + vec2(0.0, e * 0.55)) * 0.30 + (h0 - g0);
          float staerke = mix(0.9, 0.3, fern);                       // fern ruhiger (flimmert sonst)
          vec3 normal = normalize(vec3((h0 - hx) * staerke, 1.0, (h0 - hz) * staerke) + (vNormal - vec3(0.0, 1.0, 0.0)) * 0.4);
          // Tiefe aus der Seeform (wie welt.js hill): am Ufer 0, in der Mitte uSee.w
          float d = distance(p, uSee.xy) / uSee.z;
          float f = max(0.0, 1.0 - d);
          float tiefe = max(0.0, f * f * uSee.w - uUfer);
          // rund um den See die GEZEICHNETE Tiefe (Buchten, Landzungen) statt der Kreisformel
          vec2 uu = (p - uUferOrt.xy) / uUferOrt.z * 0.5 + 0.5;
          if (uu.x > 0.0 && uu.x < 1.0 && uu.y > 0.0 && uu.y < 1.0) tiefe = texture2D(uUferTex, uu).r * ${UFER_TIEFE_MAX.toFixed(1)};
          float t = 1.0 - exp(-tiefe * 0.38);
          vec3 wasser = mix(vec3(0.13, 0.46, 0.47), vec3(0.008, 0.07, 0.16), t);
          // Himmel spiegelt sich: flach gesehen stark, von oben kaum
          // Claude 19.12.: flach gesehen spiegelt ein See fast vollständig (vorher höchstens 70 % und hoch 4 – die Spiegelung
          // der Landschaft war kaum zu sehen)
          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
          vec3 r = reflect(-viewDir, normal);
          vec3 himmel = mix(vec3(0.75, 0.80, 0.86), vec3(0.19, 0.38, 0.70), pow(clamp(r.y, 0.0, 1.0), 0.6));
          // Claude 19.12.: Berge, Bäume, Drachen spiegeln sich (zweiter Zeichendurchgang, nur bei hoher Grafikstufe am See);
          // die Wellen verzerren das Spiegelbild
          if (uSpiegelAn > 0.5) {
            vec4 sk = uSpiegelMatrix * vec4(vWelt.x, 0.0, vWelt.z, 1.0);
            vec2 suv = clamp(sk.xy / sk.w + normal.xz * 0.045, 0.002, 0.998);
            vec4 sp = texture2D(uSpiegel, suv);
            himmel = mix(himmel, sp.rgb, clamp(sp.a, 0.0, 1.0) * 0.92);
            if (uSpiegelProbe > 0.5) { gl_FragColor = vec4(mix(vec3(1.0, 0.0, 1.0), pow(sp.rgb, vec3(0.4545)), clamp(sp.a, 0.0, 1.0)), 1.0); return; }
          }
          vec3 c = mix(wasser, himmel, clamp(fresnel * 0.92, 0.0, 1.0));
          c *= 0.9 + 0.2 * h0;                                       // Wellenberge etwas heller
          // Sonne: scharfer Glanz + breites Glitzern auf den Wellenkämmen
          vec3 halbe = normalize(uSonne + viewDir);
          float nh = max(dot(normal, halbe), 0.0);
          c += vec3(1.0, 0.92, 0.75) * (pow(nh, 260.0) * 2.2 + pow(nh, 36.0) * 0.16);
          // Uferschaum: schmaler, atmender Saum
          float saum = 1.0 - smoothstep(0.0, 0.9, tiefe);
          float schaum = saum * smoothstep(0.35, 0.7, wRausch(p * 0.9 + vec2(uZeit * 0.25, 0.0)) * 0.55 + 0.25 * sin(uZeit * 1.3 + tiefe * 9.0) + 0.3);
          c = mix(c, vec3(0.92, 0.96, 0.98), clamp(schaum, 0.0, 1.0) * 0.75);
          c = pow(aces(c), vec3(0.4545));
          // am Ufer durchscheinend (Sandgrund), in der Mitte deckend
          gl_FragColor = vec4(c, max(mix(0.55, 0.97, smoothstep(0.0, 1.6, tiefe)), min(0.97, fresnel * 0.95)));   // wo es spiegelt, scheint der Grund nicht durch
        }`,
    })
  );
  wasser.rotation.x = -Math.PI / 2;
  wasser.position.y = WASSER_HOEHE;
  wasser.receiveShadow = true;
  szene.add(wasser);

  // ---- Zierde ohne Wirkung aufs Spiel (landschaft.js): ferne Gipfel, Schilf/Ufersteine, Spiegelung im See
  const zier = nurOptik(() => {
    const ufer = erzeugeUferzier(szene, hohen, hv);
    // Bergwald (nur Zeichnung): im Browser; ohne Browser (Server, Messungen) und im Leicht-Modus der Tests entfällt er
    const ohneBild = (typeof process !== "undefined" && process.versions && process.versions.node) || (typeof location !== "undefined" && /[?&]leicht\b/.test(location.search || ""));
    const bergwald = ohneBild ? null : erzeugeBergwald(szene, hv, bergwaldDichte, { weltRadius: WELT_RADIUS });
    const spiegel = erzeugeSpiegelung({ wasser, uniforms: wasserUniforms, himmel, see: hohen.see, hoehe: WASSER_HOEHE });
    return { ufer, spiegel, bergwald };
  });
  // Weltwechsel (Mehrspieler-Runde): main.js gibt alle Geometrien frei – dabei auch Spiegel- und Ufer-Textur freigeben
  wasser.geometry.addEventListener("dispose", () => { zier.spiegel.freigeben(); wasserUniforms.uUferTex.value.dispose(); });

  // Schattenkamera an den Spieler koppeln
  function aktualisiere(dt, zielPos) {
    wasserUniforms.uZeit.value += dt;
    himmel.material.uniforms.uZeit.value += dt;
    pflanzen.aktualisiere(dt, zielPos);
    const sx = Math.round(zielPos.x / 4) * 4;
    const sz = Math.round(zielPos.z / 4) * 4;
    sonne.position.set(sx + 320, zielPos.y + 520, sz + 180);
    sonne.target.position.set(sx, zielPos.y, sz);
    sonne.target.updateMatrixWorld();
  }

  function setzeSchattenQualitaet(groesse) {
    sonne.shadow.mapSize.set(groesse, groesse);
    if (sonne.shadow.map) { sonne.shadow.map.dispose(); sonne.shadow.map = null; }
  }

  return {
    hohen,        // {hill, grund, see, wald}
    aktualisiere,
    setzeSchattenQualitaet,
    // 0 niedrig … 2 hoch, 3 sehr hoch; die Spiegelung im See gibt es ab „hoch“ (512 px) bzw. „sehr hoch“ (1024 px)
    setzePflanzenQualitaet: (stufe) => { pflanzen.setzeQualitaet(stufe); zier.spiegel.setzeGroesse(stufe >= 3 ? 1024 : stufe >= 2 ? 512 : 0);
      if (zier.bergwald) zier.bergwald.setzeAnteil(stufe >= 2 ? 1 : stufe === 1 ? 0.6 : 0.35); },
    zier,         // für Tests (Anzahl Halme, Spiegelgröße)
    /** vor jedem Hauptbild aufrufen (main.js): zeichnet bei Bedarf das Spiegelbild für den See */
    vorZeichnen: (renderer, szeneJetzt, kamera) => zier.spiegel.vorZeichnen(renderer, szeneJetzt, kamera),
    pflanzen,     // für Tests (erzwingeStufe, info)
    wasserHoehe: WASSER_HOEHE,
  };
}