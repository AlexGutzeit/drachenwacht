// tageszeit.js – Licht und Himmelsfarben je Tageszeit (Claude 22.12.2026, Grafikpaket „Licht und Brände“; reine Zeichnung).
// Eine Stelle für alles, was vom Sonnenstand abhängt: Sonne, Himmelslicht, Dunst, Himmelskuppel, Spiegelfarben im Wasser. Die
// Uniform-Objekte in LICHT werden von allen Schattierern gemeinsam benutzt (Himmel, See, Bach) – setzeTageszeit() ändert nur ihre Werte.

import * as THREE from "three";

// Farben sRGB (hex) für Lichter und Dunst; für die eigenen Schattierer lineare Werte [r, g, b]
export const TAGESZEITEN = {
  tag: { name: "Tag", sonne: [320, 520, 180], sonnenFarbe: 0xffe6c4, sonnenKraft: 2.65, himmelLicht: 0xc6daf5, bodenLicht: 0x7b8662, lichtKraft: 1.0, dunst: 0xc6d4e3, dunstDichte: 0.00047,
    zenit: [0.0033, 0.0203, 0.1759], horizont: [0.3819, 0.4926, 0.6432], schein: [1.0, 0.86, 0.6], scheinWeit: 0.10, wolkeHell: [1.0, 0.99, 0.96], wolkeDunkel: [0.62, 0.68, 0.78],
    spiegelHorizont: [0.75, 0.80, 0.86], spiegelZenit: [0.19, 0.38, 0.70], glanz: [1.0, 0.92, 0.75], wasserLicht: [1, 1, 1], strahlen: [1, 0.85, 0.62], strahlKraft: 0.55,
    wolken: 0.50, talnebel: 0.0006 },
  abend: { name: "Abend", sonne: [420, 190, 236], sonnenFarbe: 0xffb676, sonnenKraft: 4.1, himmelLicht: 0xbccbf0, bodenLicht: 0x86785c, lichtKraft: 1.25, dunst: 0xd9cbc4, dunstDichte: 0.00046,
    zenit: [0.010, 0.045, 0.20], horizont: [0.60, 0.44, 0.34], schein: [1.0, 0.56, 0.22], scheinWeit: 0.30, wolkeHell: [1.05, 0.76, 0.56], wolkeDunkel: [0.40, 0.40, 0.50],
    spiegelHorizont: [0.80, 0.58, 0.42], spiegelZenit: [0.17, 0.27, 0.50], glanz: [1.0, 0.70, 0.40], wasserLicht: [0.92, 0.86, 0.84], strahlen: [1, 0.62, 0.30], strahlKraft: 0.8,
    wolken: 0.50, talnebel: 0.0010, lampen: 0.55 },
  // Claude 23.12. (Grafikpaket 5). helle = Faktor für Rauch, Gischt, Staub (eigene Schattierer ohne Lampenlicht); lampen = Laternen/Fenster;
  // wolken = Bedeckung 0…1; talnebel = Dichte am Talgrund; sterne, regen 0…1
  morgen: { name: "Morgennebel", sonne: [-440, 150, 210], sonnenFarbe: 0xffc9a0, sonnenKraft: 2.9, himmelLicht: 0xc4d0ea, bodenLicht: 0x7d7a6c, lichtKraft: 1.15, dunst: 0xd8cfd2, dunstDichte: 0.00062,
    zenit: [0.030, 0.085, 0.25], horizont: [0.62, 0.50, 0.46], schein: [1.0, 0.66, 0.42], scheinWeit: 0.26, wolkeHell: [1.05, 0.84, 0.74], wolkeDunkel: [0.50, 0.50, 0.60],
    spiegelHorizont: [0.80, 0.68, 0.64], spiegelZenit: [0.26, 0.36, 0.56], glanz: [1.0, 0.80, 0.60], wasserLicht: [0.88, 0.88, 0.92], strahlen: [1, 0.76, 0.54], strahlKraft: 0.75,
    wolken: 0.40, talnebel: 0.0080, lampen: 0.25, helle: 0.95 },
  nacht: { name: "Nacht", sonne: [-300, 400, -250], sonnenFarbe: 0x9fb9ff, sonnenKraft: 1.55, himmelLicht: 0x6480bd, bodenLicht: 0x323a48, lichtKraft: 1.05, dunst: 0x1b2640, dunstDichte: 0.00050,
    zenit: [0.0014, 0.0036, 0.014], horizont: [0.016, 0.028, 0.066], schein: [0.40, 0.50, 0.80], scheinWeit: 0.03, wolkeHell: [0.075, 0.095, 0.155], wolkeDunkel: [0.012, 0.017, 0.032],
    spiegelHorizont: [0.035, 0.055, 0.115], spiegelZenit: [0.005, 0.011, 0.034], glanz: [0.45, 0.55, 0.85], wasserLicht: [0.12, 0.16, 0.25], strahlen: [0.45, 0.58, 1.0], strahlKraft: 0.12,
    wolken: 0.36, talnebel: 0.0022, lampen: 1.25, helle: 0.20, sterne: 1 },
  gewitter: { name: "Gewitter", sonne: [260, 470, 220], sonnenFarbe: 0xbfcbe0, sonnenKraft: 1.15, himmelLicht: 0x9aa8bd, bodenLicht: 0x5a5f58, lichtKraft: 0.95, dunst: 0x6d7988, dunstDichte: 0.00105,
    zenit: [0.040, 0.055, 0.080], horizont: [0.15, 0.175, 0.21], schein: [0.30, 0.34, 0.40], scheinWeit: 0.05, wolkeHell: [0.24, 0.27, 0.32], wolkeDunkel: [0.045, 0.055, 0.075],
    spiegelHorizont: [0.24, 0.28, 0.33], spiegelZenit: [0.07, 0.09, 0.12], glanz: [0.25, 0.28, 0.34], wasserLicht: [0.42, 0.47, 0.52], strahlen: [0.6, 0.7, 0.85], strahlKraft: 0.05,
    wolken: 0.96, talnebel: 0.0028, lampen: 0.80, helle: 0.62, regen: 1 },
};
export const STANDARD_TAGESZEIT = "abend";

const v = (a) => new THREE.Vector3(...a);
const T0 = TAGESZEITEN[STANDARD_TAGESZEIT];
/** gemeinsame Uniform-Objekte aller Schattierer */
export const LICHT = {
  uSonne: { value: v(T0.sonne).normalize() }, uZennit: { value: v(T0.zenit) }, uHorizont: { value: v(T0.horizont) }, uSchein: { value: v(T0.schein) }, uScheinWeit: { value: T0.scheinWeit },
  uWolkeHell: { value: v(T0.wolkeHell) }, uWolkeDunkel: { value: v(T0.wolkeDunkel) }, uSpHorizont: { value: v(T0.spiegelHorizont) }, uSpZenit: { value: v(T0.spiegelZenit) },
  uGlanz: { value: v(T0.glanz) }, uWasserLicht: { value: v(T0.wasserLicht) },
  uWolken: { value: T0.wolken }, uSterne: { value: 0 }, uBlitz: { value: 0 }, uTalnebel: { value: T0.talnebel }, uHelle: { value: 1 },
  uVulkan: { value: 0 }, uAsche: { value: 0 }, uBogen: { value: 0 },       // vulkanregie.js: Glutschein am Himmel, Ascheregen, Regenbogen
};
export const sonnenVersatz = v(T0.sonne);     // Lichtquelle relativ zum Spieler (Schattenkamera)
let jetzt = STANDARD_TAGESZEIT;
const hoerer = new Set();
export const tageszeit = () => jetzt;
export const tageszeitWerte = () => TAGESZEITEN[jetzt];
/** Wird bei jedem Wechsel (und sofort) mit den Werten gerufen; gibt eine Abmelde-Funktion zurück. */
export function beiTageszeit(fn) { hoerer.add(fn); fn(TAGESZEITEN[jetzt], jetzt); return () => hoerer.delete(fn); }
export function setzeTageszeit(name) {
  const t = TAGESZEITEN[name]; if (!t) return false;
  jetzt = name; sonnenVersatz.set(...t.sonne);
  LICHT.uSonne.value.set(...t.sonne).normalize(); LICHT.uZennit.value.set(...t.zenit); LICHT.uHorizont.value.set(...t.horizont); LICHT.uSchein.value.set(...t.schein); LICHT.uScheinWeit.value = t.scheinWeit;
  LICHT.uWolkeHell.value.set(...t.wolkeHell); LICHT.uWolkeDunkel.value.set(...t.wolkeDunkel); LICHT.uSpHorizont.value.set(...t.spiegelHorizont); LICHT.uSpZenit.value.set(...t.spiegelZenit);
  LICHT.uGlanz.value.set(...t.glanz); LICHT.uWasserLicht.value.set(...t.wasserLicht);
  LICHT.uWolken.value = t.wolken; LICHT.uSterne.value = t.sterne || 0; LICHT.uTalnebel.value = t.talnebel; LICHT.uHelle.value = t.helle ?? 1;
  for (const fn of hoerer) fn(t, name);
  return true;
}

/** Dunst für aufaddierte Leuchtflächen: Licht wird im Dunst schwächer. Der übliche Baustein mischt die Dunstfarbe hinein – aufaddiert wurde so aus dem
 *  Schein des Lavastroms bei Gewitter ein weißes Band (Claude 23.12.2026). */
export const DUNST_ADDITIV = `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
`;
export const dunstAdditiv = (mat) => { mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <fog_fragment>", DUNST_ADDITIV); }; return mat; };
