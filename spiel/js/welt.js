// welt.js – Gelände, Himmel, Licht, Wasser, Bäume, Felsen, Nebel.
// Der Weltboden ist eine analytische Höhenfunktion (hill(x,z)), damit
// Kollision und Mesh immer übereinstimmen. Talkessel mit Seemulde,
// unregelmäßiger Bergkranz am Rand (Gipfel, Sättel, Täler).

import * as THREE from "three";
import { erzeugeZufall } from "./zufall.js";
import { erzeugeVegetation } from "./vegetation.js";
import { SPUR_GLSL, spurUniformsEinhaengen } from "./spur.js";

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

  return { hill, grund, see, wald, masse };
}

// ------------------------------------------------------------------
export function erzeugeWelt({ szene, seed }) {
  const zufall = erzeugeZufall(seed ^ 0x9e3779b9);
  const hohen = erzeugeHohenfunktion(zufall);

  // ---- Himmel (Verlaufskuppel) + Nebel
  const HIMMEL_ZENNIT = new THREE.Color(0x3a6db4);
  const HIMMEL_HORIZONT = new THREE.Color(0xdfe7ee);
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
  szene.fog = new THREE.Fog(0xdfe7ee, 380, 2300);

  // ---- Sonne (warm) mit weichen Schatten + Hemisphärenlicht
  const sonne = new THREE.DirectionalLight(0xffdfb0, 2.8);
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
  szene.add(new THREE.HemisphereLight(0xbdd8ff, 0x6d8a52, 0.95));

  // ---- Gelände (Mesh + Höhen-/Flächenfarben)
  const GROESSE = WELT_RADIUS * 2 + 200;
  const SEGMENTE = 200;
  const geo = new THREE.PlaneGeometry(GROESSE, GROESSE, SEGMENTE, SEGMENTE);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const farben = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color(0xd9c690);
  const cWieseHell = new THREE.Color(0x7fae56);
  const cWieseDunkel = new THREE.Color(0x5c8c44);
  const cWald = new THREE.Color(0x44683a);
  const cFeld1 = new THREE.Color(0xc9b45e);
  const cFeld2 = new THREE.Color(0x8aa04e);
  const cFeld3 = new THREE.Color(0xb08e50);
  const cFels = new THREE.Color(0x8a7d6b);      // grau-braun
  const cFelsHell = new THREE.Color(0xa2917a);
  const cSchnee = new THREE.Color(0xe9edf2);
  const tmp = new THREE.Color();
  const feldWinkel = 0.6; // Feldstreifen laufen unter diesem Winkel
  const fx = Math.cos(feldWinkel), fz = Math.sin(feldWinkel);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = hohen.hill(x, z);
    pos.setY(i, h);
    const r = Math.hypot(x, z);
    // Steilheit -> Felsfarbe (die steilen Höhlenwände im Bergkranz-
    // Ausläufer sollen Fels sein, keine Wiese)
    const steil = Math.hypot(hohen.hill(x + 4, z) - h, hohen.hill(x, z + 4) - h) / 4;
    const waldV = hohen.wald(x, z);
    if (h < 0.8) {
      tmp.copy(cSand);
    } else if (h < 42) {
      // Wiesen in hell/dunkel, durchsetzt von Feldern im Ring um die Stadt
      const wiese = 0.5 + 0.5 * wdr(x * 0.7, z * 0.7, 5.1);
      tmp.lerpColors(cWieseDunkel, cWieseHell, wiese);
      if (r > 165 && r < 340) {
        const feld = Math.sin((x * fx + z * fz) * 0.055) * 0.5 + 0.5;
        const wahl = Math.sin((x * fx + z * fz) * 0.011 + 2.0);
        const feldFarbe = wahl > 0.33 ? cFeld1 : wahl > -0.33 ? cFeld2 : cFeld3;
        const m = THREE.MathUtils.smoothstep(feld, 0.25, 0.45) *
          THREE.MathUtils.smoothstep(1 - Math.abs(r - 252) / 88, 0, 0.4);
        tmp.lerp(feldFarbe, m * 0.85);
      }
      // Waldflächen dunkler
      tmp.lerp(cWald, THREE.MathUtils.smoothstep(waldV, 0.55, 0.8) * 0.75);
      tmp.offsetHSL(0, 0, (zufall.naechste() - 0.5) * 0.03);
    } else if (h < 105) {
      // felsiger Übergang: Gras -> Fels, je steiler/höher desto mehr Fels
      const t = (h - 42) / 63;
      tmp.lerpColors(cWieseDunkel, cFels, THREE.MathUtils.smoothstep(t + wdr(x, z, 8.2) * 0.12, 0.15, 0.95));
      tmp.lerp(cFelsHell, Math.max(0, wdr(x * 1.3, z * 1.3, 2.9)) * 0.4);
    } else {
      // Schnee nur auf den höchsten Gipfeln (weich, über Rauschen variieren)
      const t = (h - 105) / 45 + wdr(x, z, 4.4) * 0.15;
      tmp.lerpColors(cFels, cSchnee, THREE.MathUtils.smoothstep(t, 0.35, 0.9));
    }
    // steile Flächen und das Höhlen-Felsmassiv: zu Fels mischen
    if (h > 1) {
      const felsig = Math.max(THREE.MathUtils.smoothstep(steil, 0.45, 1.1), hohen.masse(x, z));
      tmp.lerp(cFels, felsig * 0.92);
    }
    farben[i * 3] = tmp.r; farben[i * 3 + 1] = tmp.g; farben[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(farben, 3));
  geo.computeVertexNormals();
  const geländeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  // Struktur im Shader: Flecken auf drei Größenskalen (Wiesenflecken, Büschel, Körnung) – ortsfest, keine Textur nötig
  geländeMat.onBeforeCompile = (shader) => {
    spurUniformsEinhaengen(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWeltPos;\nvarying float vWeltNormalY;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWeltPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWeltNormalY = normalize(mat3(modelMatrix) * objectNormal).y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWeltPos;
        varying float vWeltNormalY;${SPUR_GLSL}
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
          float gruen = smoothstep(0.05, 0.25, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));   // nur Wiese
          vec3 farbe = diffuseColor.rgb;
          farbe *= 0.88 + 0.24 * gross;                                        // große Hell-Dunkel-Flecken
          farbe = mix(farbe, farbe * vec3(1.12, 1.06, 0.78), gruen * smoothstep(0.62, 0.85, gross) * 0.6);   // trockene, gelbliche Stellen
          farbe *= 0.93 + 0.14 * mittel;
          farbe *= 0.94 + 0.12 * fein;                                         // Körnung (Gras, Geröll)
          diffuseColor.rgb = farbe;
          // Claude 12.12.: Berge – statt einer einheitlich braunen Fläche Felsbänder (Schichtung entlang der Höhe),
          // Grasflecken auf flachen Stellen im unteren Teil (bricht die Farbkante zur Wiese auf) und Schnee auf
          // flachen Stellen ganz oben
          float hoehe = vWeltPos.y;
          if (hoehe > 28.0) {                                   // im Tal entfällt die ganze Rechnung
          float berg = smoothstep(34.0, 62.0, hoehe) * (1.0 - gruen);
          float n1 = gross, n2 = mittel;                        // vorhandenes Rauschen wiederverwenden
          // unregelmäßige Schichtung: breite, verbogene Bänder + feine Lagen, nur dezent (sonst wirkt es wie Höhenlinien)
          float n0 = gRausch(q / 90.0 + 5.0);
          float band = 0.5 + 0.5 * sin(hoehe * (0.16 + 0.10 * n0) + n1 * 7.0 + n2 * 3.0 + n0 * 11.0);
          band = mix(band, fein, 0.35);
          vec3 fels = farbe * (0.90 + 0.20 * band) * mix(vec3(1.10, 0.99, 0.86), vec3(0.86, 0.94, 1.08), n1);
          fels *= 0.93 + 0.14 * mittel;
          fels *= 0.90 + 0.14 * smoothstep(0.55, 0.95, vWeltNormalY);                    // steile Wände etwas dunkler
          diffuseColor.rgb = mix(diffuseColor.rgb, fels, berg);
          bergFuell = berg;
          float flachStelle = smoothstep(0.86, 0.975, vWeltNormalY + (n2 - 0.5) * 0.06);
          float grasfleck = flachStelle * smoothstep(0.42, 0.66, n2 * 0.55 + n1 * 0.45) * smoothstep(30.0, 46.0, hoehe) * (1.0 - smoothstep(62.0, 98.0, hoehe));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.215, 0.062) * (0.8 + 0.5 * fein), grasfleck * 0.8);
          float schnee = smoothstep(88.0, 112.0, hoehe + (n1 - 0.5) * 22.0) * smoothstep(0.60, 0.84, vWeltNormalY + (n2 - 0.5) * 0.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.90) * (0.92 + 0.12 * fein), schnee * 0.92);
          }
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
  const gelände = new THREE.Mesh(geo, geländeMat);
  gelände.receiveShadow = true;
  szene.add(gelände);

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
    uSee: { value: new THREE.Vector4(hohen.see.x, hohen.see.z, hohen.see.radius, hohen.see.tiefe + 3.5) } };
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
          float t = 1.0 - exp(-tiefe * 0.38);
          vec3 wasser = mix(vec3(0.13, 0.46, 0.47), vec3(0.008, 0.07, 0.16), t);
          // Himmel spiegelt sich: flach gesehen stark, von oben kaum
          float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(viewDir, normal), 0.0), 4.0);
          vec3 r = reflect(-viewDir, normal);
          vec3 himmel = mix(vec3(0.75, 0.80, 0.86), vec3(0.19, 0.38, 0.70), pow(clamp(r.y, 0.0, 1.0), 0.6));
          vec3 c = mix(wasser, himmel, fresnel * 0.7);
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
          gl_FragColor = vec4(c, mix(0.55, 0.97, smoothstep(0.0, 1.6, tiefe)) );
        }`,
    })
  );
  wasser.rotation.x = -Math.PI / 2;
  wasser.position.y = WASSER_HOEHE;
  wasser.receiveShadow = true;
  szene.add(wasser);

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
    setzePflanzenQualitaet: (stufe) => pflanzen.setzeQualitaet(stufe),   // 0 niedrig … 2 hoch, 3 sehr hoch
    pflanzen,     // für Tests (erzwingeStufe, info)
    wasserHoehe: WASSER_HOEHE,
  };
}