// welt.js – Gelände, Himmel, Licht, Wasser, Bäume, Felsen, Nebel.
// Der Weltboden ist eine analytische Höhenfunktion (hill(x,z)), damit
// Kollision und Mesh immer übereinstimmen. Talkessel mit Seemulde,
// unregelmäßiger Bergkranz am Rand (Gipfel, Sättel, Täler).

import * as THREE from "three";
import "./sparlicht.js";
import { LICHT, beiTageszeit, sonnenVersatz, tageszeitWerte } from "./tageszeit.js";
import { erzeugeZufall } from "./zufall.js";
import { erzeugeVegetation } from "./vegetation.js";
import { RELIEF } from "./relief.js";
import { WURF, wurfRauschen } from "./rauschkarte.js";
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
// Claude 20.12.2026 (Alex: „Drachennester oben im Gebirge, nicht in einem vorgesetzten Steinhügel … gleichmäßig
// hochziehen, so dass der Abstand zu Stadt und Ei gleichmäßig bleibt“, und: „Gebirge näher herziehen, nur ~20 % weiter“):
// Die Höhlen liegen jetzt 508 m von der Stadtmitte (vorher 424 m) auf einem Felsabsatz 48 m über dem Tal, an der Nase
// eines breiten Bergsporns, der vom Kamm ins Tal vorgezogen ist. Beide Seiten sind gleich gebaut.
export const HÖHLEN_RADIUS = 508;        // Entfernung Höhlenmaul – Stadtmitte
export const HÖHLEN_RADIUS_ALT = 424;    // früherer Ort im Tal (dort bleibt das Katapult)
export const HÖHLEN_SIMS = 48;           // Höhe des Felsabsatzes über Null (Tal ~5 m)
export const PASS_STEIGUNG = 0.21;         // Rücken hinter der Wand: 84 m an der Wandoberkante → 111 m am Pass (Weltrand)
export const RINNE_SEITE = -29;            // die Rinne erreicht die Wandoberkante 29 m links vom Maul (dort stürzt es herab)
export const HÖHLEN_ORTE = {
  wasser: polarHöhle(105, HÖHLEN_RADIUS),   // Blick der Höhle zum Talzentrum
  feuer: polarHöhle(285, HÖHLEN_RADIUS),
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

  const HOEHLEN_RI = HÖHLEN_LISTE.map(ho => ({ ho, c: Math.cos(ho.rad), s: Math.sin(ho.rad) }));      // Claude 23.12.: Richtungen einmal rechnen (gleiches Ergebnis)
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
    // Bergsporn der Höhlen (Claude 20.12.): Vom Kamm zieht ein breiter Rücken ins Tal vor. An seiner Nase liegt der
    // Felsabsatz (Sims) mit Höhlenmaul und Nestern, davor fällt eine Wand zum Tal ab, dahinter steigt die Wand mit dem
    // Maul an und läuft als Rücken zum Bergkranz hinauf. d = Abstand vom Maul entlang der Achse (positiv = bergwärts).
    if (r > HÖHLEN_RADIUS - 96) for (const { ho, c, s } of HOEHLEN_RI) {      // weiter innen gilt immer d < -95
      const sRad = x * c + z * s;  // radial
      const d = sRad - HÖHLEN_RADIUS;
      if (d < -95 || sRad > 720) continue;
      const l = -x * s + z * c;    // seitlich
      const al = Math.abs(l);
      if (al > 360) continue;
      // Kammlinie des Sporns
      // (hinter dem Sims eine steile Felswand – 36 m auf 13 m –, in ihr sitzt das Höhlenmaul; Alex 20.12.: „Integrier die
      // Höhle in den Felsen ohne diese Steine außenherum“)
      const kammH = d < -54 ? HÖHLEN_SIMS * THREE.MathUtils.smoothstep(d, -84, -54)
        : d < 0 ? HÖHLEN_SIMS
        : d < 13 ? HÖHLEN_SIMS + 36 * d / 13
        : HÖHLEN_SIMS + 36 + (d - 13) * PASS_STEIGUNG;
      const sigma = 82 + Math.max(0, d) * 0.45;                  // zum Berg hin breiter
      const wl = Math.exp(-(l * l) / (2 * sigma * sigma));
      // Ruckel und feines Gekröse brechen Wand und Rücken (nicht den Absatz)
      const rau = THREE.MathUtils.smoothstep(d, 14, 44);
      const ruck = 1 + (THREE.MathUtils.clamp(0.78 + 0.55 * wdr(x * 2.1, z * 2.1, 6.1), 0.35, 1.38) - 1) * 0.45 * rau;
      const sporn = 5 + (kammH * ruck - 5) * wl + 8 * Math.sin(x * 0.16 + ho.winkel * 3) * Math.sin(z * 0.13 - ho.winkel) * rau * wl;
      if (sporn > h) h = sporn;
      // Claude 20.12. (Alex: Gletscher hinter der Wasserhöhle, Vulkan hinter der Feuerhöhle – das Wasser bzw. die Lava
      // soll von dort herabkommen): Hinter der Wand steigt der Rücken gleichmäßig zu einem PASS im Bergkamm an (111 m am
      // Weltrand); beiderseits bleibt der Kamm, wie er ist. Über den Pass und durch eine RINNE im Rücken laufen
      // Schmelzwasser bzw. Lava zur Oberkante der Wand (dort 29 m links vom Maul) und stürzen herab. Beide Seiten gleich.
      const pass = Math.exp(-(l * l) / (2 * 58 * 58)) * THREE.MathUtils.smoothstep(d, 13, 70);
      if (pass > 0.001) h += (HÖHLEN_SIMS + 36 + (d - 13) * PASS_STEIGUNG - h) * pass;
      const lr = l - RINNE_SEITE * (1 - THREE.MathUtils.smoothstep(d, 13, 110));
      h -= (1.5 + 3 * THREE.MathUtils.smoothstep(d, 14, 40)) * Math.exp(-(lr * lr) / 98) * THREE.MathUtils.smoothstep(d, 12, 34);
      // Sims vor dem Maul plan formen (Nester, Landefläche) – bis an den Fuß der Wand
      const ws = THREE.MathUtils.smoothstep(d, -57, -50) * (1 - THREE.MathUtils.smoothstep(d, -2.5, 0));
      const wf = 1 - THREE.MathUtils.smoothstep(al, 40, 64);
      h += (HÖHLEN_SIMS + 0.5 - h) * ws * wf;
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

  // Einfluss des Höhlenfelsens (0..1) – für die Felsfärbung: Wand unter dem Sims, Sims, Portalwand
  function masse(x, z) {
    for (const ho of HÖHLEN_LISTE) {
      const d = x * Math.cos(ho.rad) + z * Math.sin(ho.rad) - HÖHLEN_RADIUS;
      if (d < -95 || d > 150) continue;
      const l = -x * Math.sin(ho.rad) + z * Math.cos(ho.rad);
      return Math.exp(-(l * l) / 6700) *
        THREE.MathUtils.smoothstep(d, -90, -62) *
        (1 - THREE.MathUtils.smoothstep(d, 60, 140));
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
    const r = Math.hypot(x, z);
    if (r > WELT_RADIUS) {
      // Hinter dem Grat fällt hill() mit einem Knick ab – das Raster zeichnete diese Messerkante als Sägezahn. Gezeichnet
      // läuft der Hang stattdessen mit seiner Steigung am Grat weich aus (Kuppe) und geht dann ins Umland über.
      const ux = x / r, uz = z / r, hK = hill(ux * WELT_RADIUS, uz * WELT_RADIUS);
      const steigung = Math.max(0, (hK - hill(ux * (WELT_RADIUS - 4), uz * (WELT_RADIUS - 4))) / 4), L = 24;
      const kuppe = hK + d + steigung * L * (1 - Math.exp(-(r - WELT_RADIUS) / L));
      const w = THREE.MathUtils.smoothstep(r, WELT_RADIUS, 790);
      let ziel = kuppe + (Math.max(umland(x, z), kuppe) - kuppe) * w;
      const becken = gletschersee(x, z, ziel);
      if (becken !== null) ziel = becken;
      d = ziel - h;
    }
    return d;
  }
  /** Höhe des Umland-Gebirges (nur Zeichnung): gratige Kämme und Täler, nach außen immer höher. */
  function umland(x, z) {
    const r = Math.hypot(x, z);
    // Claude 23.12.: Gratlinien statt einzelner Nadeln. Die Lage wird erst verbogen (Kämme schwingen und verzweigen sich), feinere Rippen sitzen nur
    // auf den hohen Kämmen, und die höchsten Stellen werden zu Schultern gedrückt (vorher Potenz 2,6: überall, wo sich zwei Kämme kreuzten, stand ein Zuckerhut).
    const vx = x + 150 * (oRausch(x / 330 + 31.2, z / 330 + 2.4) - 0.5) + 46 * (oRausch(x / 95 + 12.7, z / 95 + 8.1) - 0.5), vz = z + 150 * (oRausch(x / 330 + 5.8, z / 330 + 44.6) - 0.5) + 46 * (oRausch(x / 95 + 3.9, z / 95 + 27.5) - 0.5);
    const k1 = kamm(oRausch(vx / 620 + 1.7, vz / 620 + 4.1)), k2 = kamm(oRausch(vx / 270 + 9.3, vz / 270 + 2.2)), k3 = kamm(oRausch(vx / 115 + 5.5, vz / 115 + 7.7)), k4 = kamm(oRausch(x / 52 + 3.3, z / 52 + 8.8));
    const k = k1 * 0.50 + k2 * (0.16 + 0.16 * k1) + k3 * (0.05 + 0.13 * k2) + k4 * (0.02 + 0.06 * k3);
    const weit = THREE.MathUtils.smoothstep(r, 700, 1900), p = Math.pow(k, 1.9), schulter = p < 0.42 ? p : 0.42 + (1 - Math.exp(-(p - 0.42) / 0.34)) * 0.34;
    const u = 55 + schulter * (500 + 500 * weit) + 40 * weit;
    const g = gletscher(x, z);
    if (g) return u + (g.h(u) - u) * g.w;
    const v = vulkan(x, z);
    return v ? u + (v.h - u) * v.w : u;
  }
  // Gletschersee (nur Zeichnung): gleich hinter dem Pass der Wasserhöhle, Spiegel 1,5 m über der Passschwelle
  const PASS_HOEHE = HÖHLEN_SIMS + 36 + (WELT_RADIUS - HÖHLEN_RADIUS - 13) * PASS_STEIGUNG;
  const polar = (ort, sRad, l) => ({ x: Math.cos(ort.rad) * sRad - Math.sin(ort.rad) * l, z: Math.sin(ort.rad) * sRad + Math.cos(ort.rad) * l });
  const SEE = { ...polar(HÖHLEN_ORTE.wasser, 700, 0), y: PASS_HOEHE + 1.5, r: 40 };
  /** Gezeichnete Höhe im Bereich des Gletschersees (Becken, Ufer) oder null. */
  function gletschersee(x, z, sonst) {
    // unregelmäßiges Ufer: der Abstand zur Seemitte wird je Richtung gestaucht oder gestreckt
    const sw = Math.atan2(z - SEE.z, x - SEE.x);
    const rho = Math.hypot(x - SEE.x, z - SEE.z) / (1 + 0.15 * Math.sin(sw * 3 + 1.1) + 0.09 * Math.sin(sw * 5 + 2.3) + 0.05 * Math.sin(sw * 9 + 0.4));
    if (rho > 95) return null;
    const becken = SEE.y - 4.5 + 5.5 * THREE.MathUtils.smoothstep(rho, SEE.r - 12, SEE.r + 4);      // Grund 4,5 m unter dem Spiegel, Ufer 1 m darüber
    // Alex 20.12.: „Gletscherzunge muss in den See“ – auf der Gletscherseite steigt das Eis gleich am Ufer als
    // Abbruchkante auf (dort kalbt der Gletscher), ringsum läuft das Becken sanft ins Gelände aus
    const eisSeite = (() => { const g = gletscher(x, z); return g ? Math.min(1, g.eis * g.w * 1.4) : 0; })();
    let ziel = becken + (Math.max(sonst, becken) - becken) * THREE.MathUtils.smoothstep(rho, SEE.r + 6 - 12 * eisSeite, 95 - 58 * eisSeite);
    // Abfluss: eine Kerbe im Ufer zum Pass hin, knapp unter dem Seespiegel und zum Pass leicht fallend – dort läuft
    // der See über (sonst stünde das Ufer als Damm davor)
    const o = HÖHLEN_ORTE.wasser, sRad = x * Math.cos(o.rad) + z * Math.sin(o.rad), l = -x * Math.sin(o.rad) + z * Math.cos(o.rad);
    if (sRad < 700 && Math.abs(l) < 24) {
      const kerbe = SEE.y - 0.7 - (700 - sRad) * 0.03;
      ziel = Math.min(ziel, kerbe + (ziel - kerbe) * THREE.MathUtils.smoothstep(Math.abs(l), 5, 24));
    }
    return ziel;
  }
  // Vulkan (nur Zeichnung) hinter der Feuerhöhle: Kegel 1180 m von der Mitte, 640 m hoch, sein Fuß reicht bis zum Pass.
  // Krater mit Lavasee; eine Kerbe im Rand zeigt zur Höhle – dort läuft die Lava aus und den Kegel hinab zum Pass.
  const VULKAN = { ...polar(HÖHLEN_ORTE.feuer, 1180, 0), y: 640, fuss: 530, krater: 86, tiefe: 58, kerbe: 22 };   // (grob genug für das 25-m-Umland-Netz)
  function vulkan(x, z) {
    const dx = x - VULKAN.x, dz = z - VULKAN.z, rho = Math.hypot(dx, dz);
    if (rho > 640) return null;
    const w = 1 - THREE.MathUtils.smoothstep(rho, 450, 640);
    // Winkel zur Höhle hin (0 = Richtung Talmitte)
    let wk = Math.atan2(dz, dx) - Math.atan2(-VULKAN.z, -VULKAN.x); wk = Math.atan2(Math.sin(wk), Math.cos(wk));
    const kerbe = Math.exp(-(wk * wk) / (2 * 0.30 * 0.30));
    // Kegel: vom Kraterrand (640 m) hinab zum Fuß am Pass, oben steiler
    let h = PASS_HOEHE + (VULKAN.y - PASS_HOEHE) * Math.pow(1 - THREE.MathUtils.clamp((rho - VULKAN.krater) / (VULKAN.fuss - VULKAN.krater), 0, 1), 1.45);
    // Rippen und Rinnen den Kegel hinab (nicht in der Lavabahn)
    h += (44 * (kamm(oRausch(wk * 5.5 + 3.1, rho / 300)) - 0.5) + 16 * (kamm(oRausch(wk * 13.0 + 8.0, rho / 120)) - 0.5)) * Math.min(1, rho / 170) * (1 - Math.min(1, rho / VULKAN.fuss) * 0.3) * (1 - kerbe * 0.85);
    // Kerbe im Rand (zur Höhle hin): dort liegt der Rand tiefer und die Flanke darunter ist eingemuldet
    h -= VULKAN.kerbe * kerbe * (1 - THREE.MathUtils.smoothstep(rho, VULKAN.krater, VULKAN.krater * 2.6));
    if (rho < VULKAN.krater) {
      const rand = VULKAN.y - VULKAN.kerbe * kerbe;
      h = rand - VULKAN.tiefe * Math.pow(Math.max(0, 1 - (rho / VULKAN.krater) * (rho / VULKAN.krater)), 0.7);
    }
    return { h, w, asche: w * (0.55 + 0.45 * (1 - Math.min(1, rho / VULKAN.fuss))), kerbe };
  }
  /** Gletscher im Umland HINTER DER WASSERHÖHLE (Claude 20.12., Alex: „ein Gletscher mit Gletscherzunge“ und später:
   *  „hinter der Wasserhöhle, wo aus dem Gletschersee das Wasser in den Bachlauf geht“) – nur Zeichnung, außerhalb des
   *  Spielfelds. Die Zunge fließt von einem Firnfeld (1900 m von der Mitte) herab und kalbt gut 700 m von der Mitte in den
   *  Gletschersee, der gleich hinter dem Pass liegt. Ergebnis: eis (0..1), quer (−1..1 über die Zungenbreite),
   *  h(u) = gezeichnete Höhe aus der Umland-Höhe u, w = Gewicht. */
  const GL = { winkel: HÖHLEN_ORTE.wasser.rad, r0: 708, r1: 1900 };
  function gletscher(x, z) {
    const r = Math.hypot(x, z);
    if (r < 640 || r > GL.r1 + 330) return null;
    const s = (r - GL.r0) / (GL.r1 - GL.r0), sc = Math.min(1, Math.max(0, s));      // 0 = Zungenende, 1 = Firnfeld
    let dw = Math.atan2(z, x) - (GL.winkel + 0.11 * Math.sin(sc * 5));                // geschwungene Mittellinie
    dw = Math.atan2(Math.sin(dw), Math.cos(dw));
    const quer = dw * r, halb = 95 + 330 * Math.pow(sc, 1.5), rand = 330 + 480 * sc;  // halbe Breite, Breite der Talflanken
    const aq = Math.abs(quer);
    if (aq > halb + rand) return null;
    const w = THREE.MathUtils.smoothstep(s, -0.06, -0.005) * (1 - THREE.MathUtils.smoothstep(s, 1.02, 1.28));
    if (w <= 0) return null;
    // Talboden entlang der Zunge: Die Zunge endet hoch über dem Bergkranz (vom Tal aus sichtbar), darunter eine steile Stufe
    const sohle = s < 0 ? SEE.y - 4 + s * 60 : SEE.y - 2 + 600 * Math.pow(sc, 0.9);
    const dicke = 46 * Math.sqrt(Math.min(1, Math.max(0, s) / 0.045));                // Eisdicke; am See bricht die Zunge als Kante ab
    const a = aq / halb;
    const eis = (1 - THREE.MathUtils.smoothstep(a, 0.84, 1.0)) * THREE.MathUtils.smoothstep(s, 0.0, 0.018) * (1 - THREE.MathUtils.smoothstep(s, 1.0, 1.2));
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
    const fh = 42 + (y - 175) * 0.29;
    const v = fh > 100 ? vulkan(x, z) : null;                 // der Vulkan ist warm: kein Schnee auf seinem Kegel
    return v ? fh + (Math.min(fh, 100) - fh) * Math.min(1, v.w * 1.6) : fh;
  }

  return { hill, grund, see, wald, masse, optik, oRausch, umland, farbHoehe, gletscher, vulkan, gletscherseeOrt: SEE, vulkanOrt: VULKAN, passHoehe: PASS_HOEHE, polar };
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

/** Großes Bodennetz in n × n Kacheln zeichnen (Claude 23.12.2026): gleiche Punkte, je Kachel eine eigene Dreiecksliste – so fällt weg, was nicht im Bild ist
 *  (vorher immer alle 180 000 + 128 000 Dreiecke). Das Netz selbst bleibt für alle, die seine Höhen lesen, wird aber nicht mehr gezeichnet. */
function kachle(netz, n, groesse) {
  if (typeof window === "undefined" || (typeof process !== "undefined" && process.versions && process.versions.node)) return;
  nurOptik(() => {
    const g = netz.geometry, ix = g.index.array, p = g.attributes.position, L = Array.from({ length: n * n }, () => []), k = v => Math.min(n - 1, Math.max(0, Math.floor((v / groesse + 0.5) * n)));
    for (let i = 0; i < ix.length; i += 3) { const a = ix[i], b = ix[i + 1], c = ix[i + 2]; L[k((p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3) * n + k((p.getX(a) + p.getX(b) + p.getX(c)) / 3)].push(a, b, c); }
    for (const l of L) {
      if (!l.length) continue;
      const q = new THREE.BufferGeometry(), kasten = new THREE.Box3(), v = new THREE.Vector3(); for (const name in g.attributes) q.setAttribute(name, g.attributes[name]); q.setIndex(new THREE.BufferAttribute(new Uint32Array(l), 1));
      for (const i of l) kasten.expandByPoint(v.fromBufferAttribute(p, i)); kasten.min.y -= 12; q.boundingSphere = kasten.getBoundingSphere(new THREE.Sphere()); q.boundingBox = kasten;      // (−12: baeche.js tieft die Betten später noch ein)
      const m = new THREE.Mesh(q, netz.material); m.receiveShadow = netz.receiveShadow; m.renderOrder = netz.renderOrder; m.name = "kachel"; m.matrixAutoUpdate = false; netz.add(m);
    }
    netz.layers.disableAll();
  });
}

export function erzeugeWelt({ szene, seed }) {
  const zufall = erzeugeZufall(seed ^ 0x9e3779b9);
  const hohen = erzeugeHohenfunktion(zufall);

  // ---- Himmel (Verlaufskuppel) + Nebel
  const himmel = new THREE.Mesh(
    new THREE.SphereGeometry(3200, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { FEIN: 1 },
      uniforms: {
        uZennit: LICHT.uZennit, uHorizont: LICHT.uHorizont, uSonne: LICHT.uSonne, uSchein: LICHT.uSchein, uScheinWeit: LICHT.uScheinWeit,   // tageszeit.js
        uWolkeHell: LICHT.uWolkeHell, uWolkeDunkel: LICHT.uWolkeDunkel,
        uWurf: WURF, uZeit: { value: 0 }, uWolken: LICHT.uWolken, uSterne: LICHT.uSterne, uBlitz: LICHT.uBlitz, uVulkan: LICHT.uVulkan, uVRicht: { value: new THREE.Vector3(hohen.vulkanOrt ? hohen.vulkanOrt.x : 0, 260, hohen.vulkanOrt ? hohen.vulkanOrt.z : -1000).normalize() },
      },
      vertexShader: `
        varying vec3 vRichtung;
        void main() {
          // Claude 24.12.: Die Kuppel sitzt um die Kamera, ganz hinten in der Tiefe. Sie stand fest in der Stadtmitte – am Nest standen Sonne und Mond 9° neben ihrem Licht
          vRichtung = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0); gl_Position.z = gl_Position.w * 0.999999;
        }`,
      fragmentShader: `
        uniform vec3 uZennit;
        uniform vec3 uHorizont;
        uniform float uZeit;
        uniform vec3 uSonne; uniform vec3 uSchein; uniform float uScheinWeit; uniform vec3 uWolkeHell; uniform vec3 uWolkeDunkel; uniform float uWolken; uniform float uSterne; uniform float uBlitz; uniform float uVulkan; uniform vec3 uVRicht;
        varying vec3 vRichtung;
        // ACES-Filmic (Näherung), passend zum Tonemapping der Szenenmaterialien
        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }
        // Claude 12.12.: Wolken (ziehende Schönwetterwolken aus vier Lagen Rauschen) und Sonnenscheibe –
        // der Himmel war ein leerer Verlauf
        float hHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        uniform highp sampler2D uWurf; ${wurfRauschen("hRausch")}
        float hFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * hRausch(p); p = p * 2.03 + 17.0; a *= 0.5; } return s / 0.875; }
        void main() {
          vec3 dir = normalize(vRichtung);
          float h = clamp(dir.y, -0.1, 1.0);
          vec3 unten = uHorizont * 0.72;
          vec3 c = mix(uHorizont, uZennit, pow(max(h, 0.0), 0.6));
          // Sonne: Scheibe + weiter Schein
          float sd = max(dot(dir, uSonne), 0.0);
          c += uSchein * (pow(sd, 900.0) * 6.0 + pow(sd, 40.0) * (0.25 + uScheinWeit) + pow(sd, 6.0) * uScheinWeit);
          // Claude 23.12.: Sterne (funkeln leicht, Milchstraße als zarter Schleier) und der Mond an der Stelle der Lichtquelle
          if (uSterne > 0.0 && h > -0.02) {
            vec3 a = abs(dir); vec2 st = a.y > max(a.x, a.z) ? dir.xz / a.y : a.x > a.z ? dir.yz / a.x + 3.0 : dir.xy / a.z + 7.0; float band = exp(-pow(dot(dir, normalize(vec3(0.6, 0.35, -0.7))) * 3.2, 2.0));
            for (int k = 0; k < 2; k++) { vec2 q = st * (k == 0 ? 70.0 : 150.0), i = floor(q), f = fract(q) - 0.5; float z = hHash(i + float(k) * 91.0); if (z > (k == 0 ? 0.955 : 0.93 - 0.05 * band)) { vec2 o = vec2(hHash(i + 5.0), hHash(i + 9.0)) * 0.6 - 0.3; float g = smoothstep(k == 0 ? 0.13 : 0.17, 0.0, length(f - o)) * (0.35 + 0.65 * hHash(i + 13.0)) * (0.75 + 0.25 * sin(uZeit * (1.5 + 3.0 * z) + z * 900.0)); c += mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.86, 0.68), hHash(i + 21.0)) * g * (k == 0 ? 0.9 : 0.4) * uSterne * smoothstep(0.0, 0.25, h); } }
            c += vec3(0.020, 0.024, 0.040) * band * (0.4 + 0.9 * hFbm(dir.xz * 5.0 + dir.y * vec2(4.0, -3.0))) * uSterne * smoothstep(0.0, 0.3, h);
            vec3 mx = normalize(cross(uSonne, vec3(0.0, 1.0, 0.0))), my = cross(mx, uSonne); vec2 m = vec2(dot(dir, mx), dot(dir, my)) / 0.034; float mr = length(m); if (sd > 0.9 && mr < 1.0) { float kugel = sqrt(1.0 - mr * mr), meer = hFbm(m * 1.7 + 4.0) * 0.65 + hRausch(m * 6.0) * 0.35; c = mix(c, vec3(0.95, 0.93, 0.84) * (0.62 + 0.55 * smoothstep(0.62, 0.35, meer)) * (0.7 + 0.3 * kugel), smoothstep(1.0, 0.94, mr)); }
          }
          // Wolken auf einer gedachten Ebene über der Welt; zum Horizont hin lösen sie sich im Dunst auf
          // Claude 23.12.: verwirbelte Haufenwolken mit Eigenschatten – Dichte in Richtung Sonne noch einmal gemessen: dort dicht = Schattenseite
          if (h > 0.03) {
            vec2 w = dir.xz / (dir.y + 0.18) * 1.5 + vec2(uZeit * 0.006, uZeit * 0.0025);
            vec2 wirbel = vec2(hRausch(w * 1.7 + 3.0), hRausch(w * 1.7 + 11.0)) - 0.5; w += wirbel * 0.20;
#if FEIN
            float fein = hRausch(w * 5.3 + 4.0) * 0.55 + hRausch(w * 11.7 + uZeit * 0.02) * 0.30 + hRausch(w * 25.0 - uZeit * 0.03) * 0.15, dichte = hFbm(w) * 0.70 + fein * 0.30, ab0 = mix(0.72, 0.16, uWolken);
            vec2 zurSonne = uSonne.xz / (abs(uSonne.y) + 0.35) * 0.16; float davor = hFbm(w + zurSonne) * 0.70 + hRausch((w + zurSonne) * 5.3 + 4.0) * 0.30;
#else       // sparsam (Mittel, Niedrig): halb so viel Rauschen, Schattenseite aus einer groben Probe
            float fein = hRausch(w * 5.3 + 4.0), dichte = hFbm(w) * 0.74 + fein * 0.26, ab0 = mix(0.72, 0.16, uWolken), davor = hRausch(w + uSonne.xz / (abs(uSonne.y) + 0.35) * 0.16) * 0.5 + 0.25;
#endif
            float dick = smoothstep(ab0 - 0.02, ab0 + 0.34, dichte), wolke = smoothstep(ab0, ab0 + 0.17, dichte) * smoothstep(0.03, 0.20, h);
            float licht = clamp(0.58 + (dichte - davor) * 3.4 - dick * 0.34, 0.0, 1.0); float saum = (1.0 - dick) * pow(sd, 5.0);        // dünner Rand vor der Sonne leuchtet
            vec3 wolkenFarbe = mix(uWolkeDunkel, uWolkeHell, licht) * (0.92 + 0.22 * fein) + uSchein * saum * 0.9;
            c = mix(c, wolkenFarbe, wolke * mix(0.88, 0.97, uWolken));
            c += vec3(0.42, 0.48, 0.62) * uBlitz * (0.25 + 0.9 * wolke * hRausch(w * 0.8 + 20.0));
          }
          // Ausbruch: der Himmel über dem Vulkan glüht, die übrigen Wolken fangen den Widerschein
          if (uVulkan > 0.003) { float v = max(dot(dir, uVRicht), 0.0); c = mix(c, c * vec3(1.05, 0.62, 0.50), min(uVulkan, 1.0) * 0.55); c += vec3(0.62, 0.13, 0.025) * uVulkan * (pow(v, 9.0) * 0.75 + pow(v, 2.5) * 0.16) * (0.92 + 0.08 * sin(uZeit * 9.0)); }
          c = mix(unten, c, smoothstep(-0.1, 0.02, h));
          c = pow(aces(c), vec3(0.4545));
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
  himmel.renderOrder = 3; himmel.frustumCulled = false; szene.add(himmel);                 // zuletzt: Wolken nur dort rechnen, wo wirklich Himmel zu sehen ist
  // Claude 23.12.: Regenbogen (vulkanregie.js) – 42° um den Gegenpunkt der Sonne, in der Regenwand vor den Bergen, innen etwas heller
  if (typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node)) nurOptik(() => {
    const bogen = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({ uniforms: { uBogen: LICHT.uBogen, uSonne: LICHT.uSonne }, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending,
      vertexShader: "varying vec3 vD; uniform float uBogen; void main() { vD = position; gl_Position = uBogen > 0.004 ? projectionMatrix * viewMatrix * vec4(cameraPosition + position * 430.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }",
      fragmentShader: `varying vec3 vD; uniform float uBogen; uniform vec3 uSonne; vec3 spek(float t) { vec3 c = mix(vec3(0.42, 0.10, 0.85), vec3(0.10, 0.35, 1.0), smoothstep(0.04, 0.24, t)); c = mix(c, vec3(0.08, 0.72, 0.30), smoothstep(0.26, 0.44, t)); c = mix(c, vec3(1.0, 0.82, 0.12), smoothstep(0.46, 0.62, t)); c = mix(c, vec3(1.0, 0.36, 0.05), smoothstep(0.64, 0.78, t)); return mix(c, vec3(0.95, 0.06, 0.05), smoothstep(0.80, 0.94, t)); }
        void main() { vec3 d = normalize(vD), g = -normalize(vec3(uSonne.x, min(uSonne.y, 0.34), uSonne.z)); float a = acos(clamp(dot(d, normalize(g)), -1.0, 1.0)), t = (a - 0.700) / 0.052, u = (0.955 - a) / 0.075; vec3 c = vec3(0.0); if (t > 0.0 && t < 1.0) c += spek(t) * pow(sin(t * 3.1416), 0.6) * 0.33; if (u > 0.0 && u < 1.0) c += spek(u) * sin(u * 3.1416) * 0.09; c += vec3(0.05) * smoothstep(0.70, 0.45, a); float s = uBogen * smoothstep(-0.03, 0.10, d.y); gl_FragColor = vec4(c * s, 1.0); }` }));
    bogen.layers.set(1);      // nicht ins Spiegelbild: dort löschte er den Himmel, der See wurde bei Regenbogen schwarz (24.12.)
    bogen.frustumCulled = false; bogen.renderOrder = 7; szene.add(bogen);
  });
  // Claude 19.12. (Alex: natürlichere Optik): Dunst, der mit der Entfernung stetig dichter wird (vorher linear ab 380 m) –
  // nahe Dinge bleiben klar, ferne Berge werden blass und bläulich (Luftperspektive)
  szene.fog = new THREE.FogExp2(tageszeitWerte().dunst, tageszeitWerte().dunstDichte);

  // ---- Sonne (warm) mit weichen Schatten + Hemisphärenlicht
  const sonne = new THREE.DirectionalLight(0xffe6c4, 2.65);
  sonne.position.copy(sonnenVersatz);
  sonne.castShadow = true;
  sonne.shadow.mapSize.set(2048, 2048);
  sonne.shadow.camera.near = 50;
  sonne.shadow.camera.far = 1400;
  const SCHATTEN_WEITE = 180;
  sonne.shadow.camera.left = -SCHATTEN_WEITE;
  sonne.shadow.camera.right = SCHATTEN_WEITE;
  sonne.shadow.camera.top = SCHATTEN_WEITE;
  sonne.shadow.camera.bottom = -SCHATTEN_WEITE;
  sonne.shadow.bias = -0.0006; sonne.shadow.normalBias = 0.35;       // tiefe Sonne: sonst Punktmuster auf schräg beschienenen Rundungen
  szene.add(sonne);
  // Himmel bläulich, Boden grünlich -> räumlicheres Licht
  const himmelslicht = new THREE.HemisphereLight(0xc6daf5, 0x7b8662, 1.0); let lichtBasis = 1; const lichtFarbe = new THREE.Color(0xc6daf5), bodenFarbe = new THREE.Color(0x7b8662), GLUTLICHT = new THREE.Color(1.0, 0.26, 0.08);
  szene.add(himmelslicht);
  // Farben je Tageszeit (tageszeit.js); die Abmeldung hängt an der Himmelskuppel – ein Weltwechsel gibt sie frei
  const nebel = szene.fog || new THREE.FogExp2(0, 0.0005);
  himmel.geometry.addEventListener("dispose", beiTageszeit((t) => {
    sonne.color.setHex(t.sonnenFarbe); sonne.intensity = t.sonnenKraft; lichtFarbe.setHex(t.himmelLicht); bodenFarbe.setHex(t.bodenLicht); himmelslicht.color.copy(lichtFarbe); himmelslicht.groundColor.copy(bodenFarbe); himmelslicht.intensity = lichtBasis = t.lichtKraft;
    nebel.color.setHex(t.dunst); nebel.density = t.dunstDichte;
  }));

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
  const cAsche = new THREE.Color(0x2e2927);
  /** Wie dicht der Bergwald steht (0..1) – gemeinsam für Bodenfarbe und Bäume: ab ~40 m, voll bis ~120 m, darüber
   *  immer lichter bis zur Baumgrenze bei ~180 m; nicht in Steilwänden, nicht am Höhlenmassiv, nicht am Gletscher. */
  function bergwaldDichte(x, z, hEcht, steil) {
    let d = THREE.MathUtils.smoothstep(hEcht, 36, 54) * (1 - THREE.MathUtils.smoothstep(hEcht, 118, 182));
    if (d <= 0) return 0;
    d *= 1 - THREE.MathUtils.smoothstep(steil, 1.25, 1.9);
    d *= 1 - THREE.MathUtils.smoothstep(hohen.masse(x, z), 0.05, 0.3);
    const g = hohen.gletscher(x, z);
    if (g) d *= 1 - Math.max(g.eis, 1 - THREE.MathUtils.smoothstep(Math.abs(g.quer), 1.0, 1.5)) * g.w;
    const v = hohen.vulkan(x, z);
    if (v) d *= 1 - Math.min(1, v.asche * 1.6);                 // am Vulkan wächst nichts
    if (Math.hypot(x - hohen.gletscherseeOrt.x, z - hohen.gletscherseeOrt.z) < hohen.gletscherseeOrt.r + 8) d = 0;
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
    // Vulkan: dunkle Asche und Schlacke, zum Krater hin fast schwarz (nur Zeichnung)
    if (hEcht !== undefined) { const v = hohen.vulkan(x, z); if (v) tmp.lerp(cAsche, Math.min(1, v.asche * 1.15)); }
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
  const posO = geoOptik.attributes.position, farbenO = new Float32Array(posO.count * 3), farbHO = new Float32Array(posO.count), eisO = new Float32Array(posO.count * 2);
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
    if (Math.abs(x) > 600 || Math.abs(z) > 600) { const gl = hohen.gletscher(x, z); if (gl) { eisO[i * 2] = gl.eis * gl.w; eisO[i * 2 + 1] = gl.quer; } }
  }
  geoOptik.setAttribute("aEis", new THREE.BufferAttribute(eisO, 2));
  geoOptik.setAttribute("color", new THREE.BufferAttribute(farbenO, 3));
  geoOptik.setAttribute("aFarbH", new THREE.BufferAttribute(farbHO, 1));
  geoOptik.computeVertexNormals();
  const geländeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const KARTE = { uKarteNah: { value: null }, uKarteFern: { value: null }, uKarteMass: { value: new THREE.Vector4(GROESSE, 6500, 0, 0) }, uKarteAn: { value: 0 } };
  // Struktur im Shader: Flecken auf drei Größenskalen (Wiesenflecken, Büschel, Körnung) – ortsfest, keine Textur nötig
  const bodenU = nurOptik(() => bodenTexturen());   // Gras-/Fels-/Sandtextur (landschaft.js), von allen Welten geteilt
  geländeMat.onBeforeCompile = (shader) => {
    spurUniformsEinhaengen(shader);
    Object.assign(shader.uniforms, bodenU, KARTE, { uWurf: WURF, uHelle: LICHT.uHelle, uRelief: RELIEF.uRelief, uRGras: RELIEF.uRGras, uRFels: RELIEF.uRFels, uRSand: RELIEF.uRSand });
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
        uniform sampler2D uTexGras, uTexFels, uTexSand, uRGras, uRFels, uRSand; uniform float uRelief; uniform float uHelle; float sandRelief = 0.0; uniform sampler2D uKarteNah, uKarteFern; uniform vec4 uKarteMass; uniform float uKarteAn;
        uniform vec4 uHoehlenOrte;
        uniform vec3 uMittelGras, uMittelFels, uMittelSand;
        uniform highp sampler2D uWurf; ${wurfRauschen("gRausch")}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Claude 20.12.: Höhlenmaul – eine unregelmäßige Öffnung (rund 25 m breit, 20 m hoch) in der Felswand hinter dem Sims;
        // dahinter liegt der dunkle Innenraum (hoehlen.js). Nur Zeichnung: die Wand selbst bleibt fest.
        float maulSchatten = 0.0;           // der Fels rund um die Öffnung liegt im Schatten des Überhangs
        for (int hi = 0; hi < 2; hi++) {
          vec2 ho = hi == 0 ? uHoehlenOrte.xy : uHoehlenOrte.zw;
          vec2 hq = vWeltPos.xz - ho;
          if (dot(hq, hq) < 900.0) {
            vec2 hr = normalize(ho);
            float hd = dot(hq, hr), hu = dot(hq, vec2(-hr.y, hr.x)), hv = vWeltPos.y - ${(HÖHLEN_SIMS + 0.5).toFixed(1)};
            if (hd > -1.5 && hd < 18.0 && hv > 0.45) {
              // unregelmäßiger Rand (Alex 20.12.: „nicht so perfekt halbrund“): Ausbrüche und Vorsprünge rund um die
              // Öffnung, je Höhle anders, dazu eine ausgefranste Kante
              float hw = atan(hv / 20.0, hu / 12.5) + float(hi) * 2.4;
              // (derselbe Umriss steht in hoehlen.js maulUmriss – dort schließt der Felsgang an)
              float hk = 1.0 + 0.13 * sin(hw * 3.0 + 1.3) + 0.09 * sin(hw * 5.0 + 4.1) + 0.06 * sin(hw * 11.0 + 0.5) + 0.05 * sin(hw * 17.0 + 2.2);
              float he = sqrt(hu * hu / 156.25 + hv * hv / 400.0) / hk;
              #ifndef BODEN_BACKEN
              if (he < 1.0) discard;
              #endif
              maulSchatten = max(maulSchatten, (1.0 - smoothstep(1.0, 1.45, he)) * (1.0 - smoothstep(9.0, 18.0, hd)));
            }
          }
        }
        float bergFuell = 0.0;
        // Claude 24.12. (Leistung): Auf Mittel und Niedrig steht die ganze folgende Rechnung fertig in einer Karte (backeBoden); hier kommt nur noch die Feinstruktur der Nähe dazu
        #ifndef BODEN_BACKEN
        if (uKarteAn > 0.5) {
          vec2 q = vWeltPos.xz; float innen = step(max(abs(q.x), abs(q.y)), uKarteMass.x * 0.5 - 1.0); vec4 k = innen > 0.5 ? texture2D(uKarteNah, vec2(q.x, -q.y) / uKarteMass.x + 0.5) : texture2D(uKarteFern, vec2(q.x, -q.y) / uKarteMass.y + 0.5);
          diffuseColor.rgb = k.rgb * k.rgb; float s = k.a * 2.0 - 1.0; bergFuell = clamp(s, 0.0, 1.0); float gras = clamp(-s, 0.0, 1.0), nah = 1.0 - smoothstep(45.0, 240.0, distance(cameraPosition, vWeltPos));
          if (nah > 0.01) { if (gras > 0.03) diffuseColor.rgb *= mix(vec3(1.0), texture2D(uTexGras, q / 4.3).rgb / uMittelGras, gras * nah); if (bergFuell > 0.03) diffuseColor.rgb *= mix(vec3(1.0), texture2D(uTexFels, (vWeltNormalY < 0.7 ? vec2(dot(q, vec2(0.7071)), vWeltPos.y) : q) / 9.0).rgb / uMittelFels, bergFuell * nah * 0.8); }
        } else
        #endif
        {
          vec2 q = vWeltPos.xz;
          #ifdef BODEN_BACKEN
          #define ABSTAND 1e5
          #else
          #define ABSTAND distance(cameraPosition, vWeltPos)
          #endif
          float gross = gRausch(q / 60.0) * 0.6 + gRausch(q / 27.0) * 0.4;
          float mittel = gRausch(q / 11.0 + 7.3);
          float fein = gRausch(q / 1.6 + 3.1) * 0.6 + gRausch(q / 0.7) * 0.4;
          // Claude 19.12.: die feine Körnung flimmerte auf fernen Hängen als Punktmuster – mit der Entfernung ausblenden
          float nahAnteil = 1.0 - smoothstep(70.0, 280.0, ABSTAND);
          fein = mix(0.5, fein, nahAnteil);
          // Claude 19.12. (Stufe 2): echte Texturen als FEINSTRUKTUR – nah fein gekachelt, fern grob (verdeckt die Kachelung);
          // geteilt durch ihre Mittelfarbe, damit die Farbgebung des Geländes unverändert bleibt
          float texNah = 1.0 - smoothstep(45.0, 240.0, ABSTAND);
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
            sandAnteil = sand; sandRelief = sand;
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
          float grasStark = (0.35 + 0.5 * gruen) * (1.0 - bergFuell) * (1.0 - sandAnteil);
          diffuseColor.rgb *= mix(vec3(1.0), tGras, grasStark);
          #ifdef BODEN_BACKEN
          gl_FragColor = vec4(sqrt(clamp(diffuseColor.rgb, 0.0, 1.0)), 0.5 + 0.5 * (bergFuell - grasStark * (1.0 - bergFuell))); return;
          #endif
        }
        diffuseColor.rgb *= 1.0 - 0.3 * maulSchatten;
        // Tornado-Spuren (spur.js): verkohlt mit Glutnestern bzw. nass mit Pfützen; ausgefranster Rand
        float spurGlut = 0.0, spurNass = 0.0, spurPfuetze = 0.0;
        {
          vec2 q = vWeltPos.xz;
          vec4 sp = spurBei(q);
          if (sp.r + sp.g + sp.b > 0.0) {      // ohne Spur (fast überall) entfällt die ganze Rechnung – bei 0 käme überall 0 heraus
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
          }
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        // Claude 19.12.: Felsrelief je Bildpunkt – grob (immer) und fein (nur nah), damit Licht und Schatten Struktur zeigen
        if (bergFuell > 0.01) {
          vec2 bq = vWeltPos.xz;
          float bNah = uKarteAn > 0.5 ? 0.0 : 1.0 - smoothstep(120.0, 520.0, distance(cameraPosition, vWeltPos));
          float c0 = gRausch(bq / 24.0 + 4.0), cx = gRausch((bq + vec2(2.5, 0.0)) / 24.0 + 4.0), cz = gRausch((bq + vec2(0.0, 2.5)) / 24.0 + 4.0);
          vec3 dW = vec3(c0 - cx, 0.0, c0 - cz) * 4.5;
          if (bNah > 0.0) {
            float f0 = gRausch(bq / 7.0) + 0.5 * gRausch(bq / 2.6 + 9.0);
            float fx = gRausch((bq + vec2(0.7, 0.0)) / 7.0) + 0.5 * gRausch((bq + vec2(0.7, 0.0)) / 2.6 + 9.0);
            float fz = gRausch((bq + vec2(0.0, 0.7)) / 7.0) + 0.5 * gRausch((bq + vec2(0.0, 0.7)) / 2.6 + 9.0);
            dW += vec3(f0 - fx, 0.0, f0 - fz) * 2.4 * bNah;
          }
          normal = normalize(normal + (viewMatrix * vec4(dW * bergFuell, 0.0)).xyz);
        }
        // Claude 23.12.: Relief aus den Karten der Texturen (relief.js) – Risse und Absätze im Fels, Halme, Sandrippeln
        if (uRelief > 0.0) {
          vec2 q = vWeltPos.xz; float rD = distance(cameraPosition, vWeltPos), rN = 1.0 - smoothstep(50.0, 230.0, rD), rM = gRausch(q / 11.0 + 7.3), seite = 1.0 - smoothstep(0.55, 0.86, vWeltNormalY);
          vec2 qd = vec2(q.x * 0.799 - q.y * 0.602, q.x * 0.602 + q.y * 0.799), uvS = vec2(dot(q, vec2(0.7071)), vWeltPos.y);
          vec3 rG = texture2D(uRGras, q / 4.3).rgb, rO = texture2D(uRFels, q / 9.0).rgb, rS = texture2D(uRFels, uvS / 9.0).rgb, rF = texture2D(uRFels, uvS / 57.0).rgb, rZ = texture2D(uRFels, qd / 57.0 + 0.2).rgb, rD2 = texture2D(uRSand, q / 3.1).rgb;
          vec2 nG = rG.xy * 2.0 - 1.0, nO = rO.xy * 2.0 - 1.0, nS = rS.xy * 2.0 - 1.0, nF = rF.xy * 2.0 - 1.0, nZ = rZ.xy * 2.0 - 1.0, nD = rD2.xy * 2.0 - 1.0;
          float boden = (1.0 - bergFuell) * rN; vec3 dR = vec3(nG.x, 0.0, nG.y) * boden * (1.0 - sandRelief) * 0.75 + vec3(nD.x, 0.0, nD.y) * boden * sandRelief * 0.9;
          vec3 oben = vec3(nO.x, 0.0, nO.y) * rN * 1.1 + vec3(nZ.x, 0.0, nZ.y) * 0.8, wand = vec3(nS.x * 0.7071, nS.y, nS.x * 0.7071) * rN * 1.3 + vec3(nF.x * 0.7071, nF.y, nF.x * 0.7071) * 1.2;
          dR += mix(oben, wand, seite) * bergFuell; normal = normalize(normal + (viewMatrix * vec4(dR, 0.0)).xyz * uRelief);
          float tief = mix(mix(rG.b, rD2.b, sandRelief), mix(rO.b, rS.b, seite), bergFuell), fernT = mix(rZ.b, rF.b, seite);
          diffuseColor.rgb *= mix(1.0, 0.62 + 0.76 * tief, rN * mix(0.55, 0.9, bergFuell)) * mix(1.0, 0.70 + 0.60 * fernT, bergFuell * 0.8);
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, spurNass);
        roughnessFactor = mix(roughnessFactor, 0.06, spurPfuetze);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * spurGlut * 1.3;
        // Berghänge im eigenen Schatten waren fast schwarz: etwas Streulicht vom Himmel dazu
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.92, 0.98, 1.1) * bergFuell * 0.22 * uHelle;
        if (spurPfuetze > 0.0) {   // Pfützen spiegeln den Himmel, flach gesehen stärker
          float fres = 0.2 + 0.8 * pow(1.0 - abs(normalize(cameraPosition - vWeltPos).y), 3.0);
          totalEmissiveRadiance += vec3(0.42, 0.55, 0.7) * fres * spurPfuetze * 0.55;
        }`);
  };
  const gelände = new THREE.Mesh(geoOptik, geländeMat); gelände.renderOrder = 1;      // nach Häusern, Bäumen, Drachen: verdeckter Boden wird gar nicht erst berechnet
  // Höhe des GEZEICHNETEN feinen Netzes, genau so, wie seine Dreiecke liegen (baeche.js legt Wasser und Lava darauf
  // und tieft ihr Bett in dieses Netz ein; das gespielte Gelände hill() bleibt davon unberührt)
  const netzHoehe = (x, z) => {
    const s = GROESSE / SEGMENTE_OPTIK, n = SEGMENTE_OPTIK + 1;
    const gx = THREE.MathUtils.clamp((x + GROESSE / 2) / s, 0, SEGMENTE_OPTIK - 1e-6), gz = THREE.MathUtils.clamp((z + GROESSE / 2) / s, 0, SEGMENTE_OPTIK - 1e-6);
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    const a = posO.getY(iz * n + ix), b = posO.getY((iz + 1) * n + ix), c = posO.getY((iz + 1) * n + ix + 1), d = posO.getY(iz * n + ix + 1);
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };
  gelände.receiveShadow = true;
  szene.add(gelände); kachle(gelände, 4, GROESSE);
  /** Bodenkarte (Claude 24.12.2026, Leistung): Farbe des Geländes von oben in zwei Texturen zeichnen – innen 0,73 m je Bildpunkt, das Umland 3,2 m. Alpha: > 0,5 Fels, < 0,5 Gras (Stärke der
   *  Feinstruktur). Erst wenn die Texturen geladen sind; einmal je Welt, nur wenn Mittel/Niedrig sie braucht. */
  let karteSoll = false, karteFertig = false;
  function backeBoden(renderer) {
    if (karteFertig || ![bodenU.uTexGras, bodenU.uTexFels, bodenU.uTexSand].every(u => u.value.image && u.value.image.width > 1)) return karteFertig;
    nurOptik(() => {
      const stoff = geländeMat.clone(); stoff.onBeforeCompile = geländeMat.onBeforeCompile; stoff.defines = { ...stoff.defines, BODEN_BACKEN: 1 }; stoff.side = THREE.DoubleSide;
      const buehne = new THREE.Scene(), kam = new THREE.OrthographicCamera(), alt = renderer.getRenderTarget(), schatten = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
      const innen = new THREE.Mesh(geoOptik, stoff), aussen = umlandMerk ? new THREE.Mesh(umlandMerk.geometry, stoff) : null; innen.frustumCulled = false; buehne.add(innen); if (aussen) { aussen.frustumCulled = false; aussen.position.y = -2; buehne.add(aussen); }
      kam.up.set(0, 0, -1); kam.position.set(0, 3000, 0); kam.lookAt(0, 0, 0); kam.near = 1; kam.far = 6000;
      for (const [u, g] of [[KARTE.uKarteNah, GROESSE], [KARTE.uKarteFern, 6500]]) { kam.left = kam.bottom = -g / 2; kam.right = kam.top = g / 2; kam.updateProjectionMatrix(); const z = new THREE.WebGLRenderTarget(2048, 2048, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 }); renderer.setRenderTarget(z); renderer.clear(); renderer.render(buehne, kam); u.value = z.texture; geoOptik.addEventListener("dispose", () => z.dispose()); }
      renderer.setRenderTarget(alt); renderer.shadowMap.autoUpdate = schatten; stoff.dispose(); karteFertig = true;
    });
    return true;
  }
  /** Ausschnitt des Bodens viermal feiner zeichnen (Claude 23.12.2026, Flussmündung: auf dem 5-m-Netz lief die Wasserlinie im Zickzack). Grenzen auf dem 5-m-Raster;
   *  form(x, z) = genaue Höhe; zum Rand hin geht sie ins grobe Netz über, damit keine Lücke klafft. Nur Zeichnung, nur im Browser. */
  let fein = null;
  function verfeinere(x0, z0, x1, z1, form) {
    if (!gelände.children.length) return;
    const s = GROESSE / SEGMENTE_OPTIK, T = 4, nx = Math.round((x1 - x0) / s) * T, nz = Math.round((z1 - z0) / s) * T, h = s / T, nr = SEGMENTE_OPTIK + 1;
    const hoehe = (x, z) => { const r = Math.min(x - x0, x1 - x, z - z0, z1 - z), w = THREE.MathUtils.smoothstep(r, 0, 9); return w <= 0 ? netzHoehe(x, z) : netzHoehe(x, z) * (1 - w) + form(x, z) * w; };
    fein = { x0, z0, x1, z1, hoehe };
    nurOptik(() => {
      const g = new THREE.BufferGeometry(), N = (nx + 1) * (nz + 1), P = new Float32Array(N * 3), Q = new Float32Array(N * 3), I = [], quelle = ["color", "aFarbH", "aEis", "normal"].map(n => [n, geoOptik.getAttribute(n)]), ziel = quelle.map(([, a]) => new Float32Array(N * a.itemSize));
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i, x = x0 + i * h, z = z0 + j * h, y = hoehe(x, z); P.set([x, y, z], k * 3);
        const gx = Math.min(SEGMENTE_OPTIK - 1e-6, (x + GROESSE / 2) / s), gz = Math.min(SEGMENTE_OPTIK - 1e-6, (z + GROESSE / 2) / s), ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, a = iz * nr + ix;
        quelle.forEach(([, q], m) => { const d = q.itemSize; for (let c = 0; c < d; c++) ziel[m][k * d + c] = (q.array[a * d + c] * (1 - fx) + q.array[(a + 1) * d + c] * fx) * (1 - fz) + (q.array[(a + nr) * d + c] * (1 - fx) + q.array[(a + nr + 1) * d + c] * fx) * fz; });
        const e = 0.6, w = THREE.MathUtils.smoothstep(Math.min(x - x0, x1 - x, z - z0, z1 - z), 0, 6), ax = hoehe(x - e, z) - hoehe(x + e, z), az = hoehe(x, z - e) - hoehe(x, z + e), l = Math.hypot(ax, 2 * e, az), B = ziel[3];
        Q.set([B[k * 3] * (1 - w) + ax / l * w, B[k * 3 + 1] * (1 - w) + 2 * e / l * w, B[k * 3 + 2] * (1 - w) + az / l * w], k * 3);
        if (i < nx && j < nz) I.push(k, k + nx + 1, k + 1, k + nx + 1, k + nx + 2, k + 1);
      }
      g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(Q, 3)); quelle.slice(0, 3).forEach(([n, a], m) => g.setAttribute(n, new THREE.BufferAttribute(ziel[m], a.itemSize))); g.setIndex(I);
      const m = new THREE.Mesh(g, geländeMat); m.receiveShadow = true; m.renderOrder = 1; m.name = "kachel-fein"; m.matrixAutoUpdate = false;
      for (const c of gelände.children) { const alt = c.geometry.index.array, neu = []; for (let i = 0; i < alt.length; i += 3) { const mx = (posO.getX(alt[i]) + posO.getX(alt[i + 1]) + posO.getX(alt[i + 2])) / 3, mz = (posO.getZ(alt[i]) + posO.getZ(alt[i + 1]) + posO.getZ(alt[i + 2])) / 3; if (!(mx > x0 && mx < x1 && mz > z0 && mz < z1)) neu.push(alt[i], alt[i + 1], alt[i + 2]); } if (neu.length !== alt.length) c.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(neu), 1)); }
      gelände.add(m);
    });
  }
  let umlandHoehe = null, umlandMerk = null;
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
    // Höhe des gezeichneten Umland-Netzes (wie netzHoehe, 25-m-Raster) – der Lavastrom am Vulkan liegt darauf
    umlandHoehe = (x, z) => {
      const s = AUSSEN / TEILE, n = TEILE + 1;
      const gx = THREE.MathUtils.clamp((x + AUSSEN / 2) / s, 0, TEILE - 1e-6), gz = THREE.MathUtils.clamp((z + AUSSEN / 2) / s, 0, TEILE - 1e-6);
      const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
      const a = p.getY(iz * n + ix), b = p.getY((iz + 1) * n + ix), c = p.getY((iz + 1) * n + ix + 1), d = p.getY(iz * n + ix + 1);
      return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
    };
    const umlandNetz = new THREE.Mesh(g, geländeMat); umlandNetz.renderOrder = 2;
    umlandNetz.name = "umland"; umlandMerk = umlandNetz;
    szene.add(umlandNetz); kachle(umlandNetz, 5, AUSSEN);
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
  const wasserUniforms = { uWurf: WURF, uZeit: { value: 0 }, uUfer: { value: uferBasis }, uSonne: LICHT.uSonne, uSpHorizont: LICHT.uSpHorizont, uSpZenit: LICHT.uSpZenit, uGlanz: LICHT.uGlanz, uWasserLicht: LICHT.uWasserLicht,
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
          // Claude 23.12.: Höhe bleibt fest. Die Fläche hat nur vier Ecken – das Heben bewegte den ganzen See um ±0,2 m, und die Flussmündung verschwand im Takt darunter
          // (Alex: „wo der Fluss in den See mündet, eine komische grafische Eigenheit“). Die Wellen rechnet der Farbteil.
          vWelt = welt.xyz;
          float nx = 0.15 * cos(welt.x * 0.15 + uZeit * 1.4) * 0.12
                   + 0.09 * cos((welt.x + welt.z) * 0.31 - uZeit * 0.7);
          float nz = -0.11 * cos(welt.z * 0.11 - uZeit * 1.1)
                   + 0.07 * cos((welt.x + welt.z) * 0.27 + uZeit * 0.9);
          vNormal = normalize(vec3(-nx, 1.0, -nz));
          gl_Position = projectionMatrix * viewMatrix * welt;
        }`,
      fragmentShader: `
        uniform vec3 uSonne; uniform vec3 uSpHorizont; uniform vec3 uSpZenit; uniform vec3 uGlanz; uniform vec3 uWasserLicht;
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
        uniform highp sampler2D uWurf; ${wurfRauschen("wRausch")}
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
          vec3 wasser = mix(vec3(0.13, 0.46, 0.47), vec3(0.008, 0.07, 0.16), t) * uWasserLicht;
          // Himmel spiegelt sich: flach gesehen stark, von oben kaum
          // Claude 19.12.: flach gesehen spiegelt ein See fast vollständig (vorher höchstens 70 % und hoch 4 – die Spiegelung
          // der Landschaft war kaum zu sehen)
          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
          vec3 r = reflect(-viewDir, normal);
          vec3 himmel = mix(uSpHorizont, uSpZenit, pow(clamp(r.y, 0.0, 1.0), 0.6));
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
          c += uGlanz * (pow(nh, 260.0) * 2.2 + pow(nh, 36.0) * 0.16);
          // Uferschaum: schmaler, atmender Saum
          float saum = 1.0 - smoothstep(0.0, 0.9, tiefe);
          float schaum = saum * smoothstep(0.35, 0.7, wRausch(p * 0.9 + vec2(uZeit * 0.25, 0.0)) * 0.55 + 0.25 * sin(uZeit * 1.3 + tiefe * 9.0) + 0.3);
          c = mix(c, vec3(0.92, 0.96, 0.98) * min(vec3(1.0), uWasserLicht * 1.7), clamp(schaum, 0.0, 1.0) * 0.75);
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

  // ---- Zierde ohne Wirkung aufs Spiel (landschaft.js): Schilf/Ufersteine, Spiegelung im See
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
    himmel.material.uniforms.uZeit.value += dt; himmelslicht.intensity = lichtBasis + LICHT.uBlitz.value * 2.4 + LICHT.uVulkan.value * 0.55;      // Blitz (wetter.js), Glutschein (vulkanregie.js)
    { const v = Math.min(1, LICHT.uVulkan.value) * (0.42 + 0.08 * Math.sin(himmel.material.uniforms.uZeit.value * 7.0)); himmelslicht.color.copy(lichtFarbe).lerp(GLUTLICHT, v); himmelslicht.groundColor.copy(bodenFarbe).lerp(GLUTLICHT, v * 0.5); }
    pflanzen.aktualisiere(dt, zielPos);
    const sx = Math.round(zielPos.x / 4) * 4;
    const sz = Math.round(zielPos.z / 4) * 4;
    sonne.position.set(sx + sonnenVersatz.x, zielPos.y + sonnenVersatz.y, sz + sonnenVersatz.z);
    sonne.target.position.set(sx, zielPos.y, sz);
    sonne.target.updateMatrixWorld();
  }

  function setzeSchattenQualitaet(groesse) {
    if (sonne.shadow.mapSize.x === groesse && sonne.shadow.map) return;      // gleiche Größe: Karte behalten (sonst fielen die Schatten kurz aus)
    sonne.shadow.mapSize.set(groesse, groesse);
    if (sonne.shadow.map) { sonne.shadow.map.dispose(); sonne.shadow.map = null; }
  }

  return {
    hohen,        // {hill, grund, see, wald}
    aktualisiere,
    setzeSchattenQualitaet,
    // 0 niedrig … 2 hoch, 3 sehr hoch; die Spiegelung im See gibt es ab „hoch“ (512 px) bzw. „sehr hoch“ (1024 px)
    setzePflanzenQualitaet: (stufe) => { pflanzen.setzeQualitaet(stufe); const fein = stufe >= 2 ? 1 : 0; if (himmel.material.defines.FEIN !== fein) { himmel.material.defines.FEIN = fein; himmel.material.needsUpdate = true; } zier.spiegel.setzeGroesse(stufe >= 3 ? 1024 : stufe >= 2 ? 512 : 0);
      if (zier.bergwald) zier.bergwald.setzeAnteil(stufe >= 2 ? 1 : stufe === 1 ? 0.6 : 0.35); },
    zier,         // für Tests (Anzahl Halme, Spiegelgröße)
    /** vor jedem Hauptbild aufrufen (main.js): zeichnet bei Bedarf das Spiegelbild für den See */
    vorZeichnen: (renderer, szeneJetzt, kamera) => { if (karteSoll && !karteFertig) backeBoden(renderer); KARTE.uKarteAn.value = karteSoll && karteFertig ? 1 : 0; return zier.spiegel.vorZeichnen(renderer, szeneJetzt, kamera); },
    setzeBodenKarte: (an) => { karteSoll = !!an; },      // Mittel und Niedrig: vorgerechnete Bodenfarbe
    bodenKarte: () => ({ soll: karteSoll, fertig: karteFertig, an: KARTE.uKarteAn.value }),
    pflanzen,     // für Tests (erzwingeStufe, info)
    // gezeichnetes Gelände (baeche.js): feines Netz innen; hoeheWeit nimmt außerhalb davon das grobe Umland-Netz
    gelaendeNetz: { netz: gelände, groesse: GROESSE, segmente: SEGMENTE_OPTIK, hoehe: (x, z) => (fein && x > fein.x0 && x < fein.x1 && z > fein.z0 && z < fein.z1 ? fein.hoehe(x, z) : netzHoehe(x, z)), roh: hv, verfeinere,
      hoeheWeit: (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < GROESSE / 2 - 12 || !umlandHoehe ? netzHoehe(x, z) : umlandHoehe(x, z)) },
    // Spiegelbild des Sees (dieselben Uniform-Objekte wie im Seewasser) – der Bach spiegelt damit wie der See
    spiegelUniforms: { uSpiegel: wasserUniforms.uSpiegel, uSpiegelMatrix: wasserUniforms.uSpiegelMatrix, uSpiegelAn: wasserUniforms.uSpiegelAn },
    // Tiefenkarte des Sees (Seewasser-Schattierer): baeche.js trägt die Rinne der Flussmündung nach (nur Zeichnung)
    uferTiefe: { textur: wasserUniforms.uUferTex.value, x: hohen.see.x, z: hohen.see.z, weite: UFER_WEITE, tiefeMax: UFER_TIEFE_MAX },
    wasserHoehe: WASSER_HOEHE,
    sonnenRichtung: himmel.material.uniforms.uSonne.value,   // Einheitsvektor zur Sonne (nachbild.js: Sonnenstrahlen)
  };
}