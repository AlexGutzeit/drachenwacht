// stadt.js – Die Stadt: prozedurale Häuser mit Fenstern, Türen,
// Dachüberstand, Schornsteinen; Kirche mit Turm als Wahrzeichen in der
// Mitte; gepflasterter Marktplatz, Gassen/Straßen im Boden, Stadtmauer
// mit Toren am Rand. Jedes Haus ist ein Objekt (Group) mit Datenfeldern
// für Etappe 3/4: {id, position, groesse, zustand, feuer, gesundheit...}
// Häuser werden mit zusammengefügter Geometrie (ein Mesh pro Haus,
// VertexColors) gebaut -> wenige Draw Calls.

import * as THREE from "three";
import { baueHaus, baueKirche, hausMaterial } from "./haeuser.js";
import { baueRuine } from "./ruine.js";
import { setzeBauwerke } from "./bauwerke.js";
import { texturiereBau } from "./landschaft.js";
import { SPUR_GLSL, spurUniformsEinhaengen } from "./spur.js";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
// Tor und Wachturm aus „KayKit Medieval Builder Pack“ (CC0, modelle/kaykit/LICENSE-kaykit.txt)
import { baueStadtZierde } from "./stadt-zierde.js";
const kaykitLader = new GLTFLoader();
const [TOR_VORLAGE, TURM_VORLAGE] = await Promise.all(["wall_gate", "watchtower"].map(n =>
  kaykitLader.loadAsync(new URL(`../modelle/kaykit/${n}.gltf.glb`, import.meta.url).href)));
import { mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
// Claude 19.12.: Türme und Tor bekommen dieselbe Feinstruktur wie Häuser und Mauer (die Kopien je Standort teilen sich
// die Materialien der Vorlage, deshalb genügt es einmal hier)
for (const vorlage of [TOR_VORLAGE, TURM_VORLAGE]) {
  const erledigt = new Set();
  vorlage.scene.traverse(o => {
    for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])) {
      if (m.isMeshStandardMaterial && !erledigt.has(m)) { erledigt.add(m); texturiereBau(m, "farbe"); }
    }
  });
}

const PUTZ_FARBEN = [0xf2e8d8, 0xe8d9bc, 0xdcc9a8, 0xf5efe0, 0xe4d4b4];
const STEIN_FARBEN = [0xb9b4a6, 0xa8a49a, 0x9a9a94];
const DACH_FARBEN = [0xb04a32, 0x93402a, 0x7a4632, 0x5c6a78, 0xc05a3a, 0x6e3a28];
const HOLZ = 0x54402c;
const HOLZ_HELL = 0x6e5638;
const FENSTER = 0xf7e8b8;  // helle Scheiben (nachts später leuchtfähig)
const TÜR_FARBE = 0x4a3520;
const DUNKEL = 0x35302a;

// Stadtmauer / Straßen-Grundrisse (feste Achsen, damit Start-Gasse nach +Z läuft)
const MAUER_RADIUS = 145;
const MAUER_TEILE = 16;
const TOR_INDIZES = [4, 12];               // -> Winkel π/2 (+Z) und 3π/2 (-Z)
const GASSEN_WINKEL = [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2];
const RINGSTRASSEN = [62, 112];
const MARKT_RADIUS = 26;

// ------------------------------------------------------------------
function fargeberube(geo, farbe) {
  const c = new THREE.Color(farbe);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i*3] = c.r; arr[i*3+1] = c.g; arr[i*3+2] = c.b; }
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  if (!geo.attributes.uv) {
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  return geo;
}
function verschiebe(geo, x, y, z) { geo.translate(x, y, z); return geo; }

// Satteldach als Prisma (First entlang x), mit Überstand
function dachPrisma(breite, tiefe, höhe, überstand = 0.45) {
  // Profil in xy (First in y), Extrusion in z -> First entlang z,
  // Querprofil deckt die house-Tiefe in x ab.
  const w = tiefe / 2 + überstand, h = höhe, d = breite + überstand * 2;
  const form = new THREE.Shape();
  form.moveTo(-w, 0); form.lineTo(w, 0); form.lineTo(0, h); form.closePath();
  const geo = new THREE.ExtrudeGeometry(form, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  return geo;
}

// Fenster mit dunklem Rahmen + heller Scheibe. seite = welche Fassade.
function fenster(b, x, y, z, seite, breite = 0.9, höhe = 1.1) {
  const horizontal = seite === "px" || seite === "nx"; // Rahmen flach an der Wand
  const t = 0.12;
  const wb = horizontal ? t : breite, tb = horizontal ? breite : t;
  b.add(verschiebe(new THREE.BoxGeometry(wb + 0.18, höhe + 0.18, tb + 0.1), x, y, z), DUNKEL);
  const dx = seite === "px" ? 0.06 : seite === "nx" ? -0.06 : 0;
  const dz = seite === "pz" ? 0.06 : seite === "nz" ? -0.06 : 0;
  b.add(verschiebe(new THREE.BoxGeometry(wb, höhe, tb), x + dx, y, z + dz), FENSTER);
}

function tür(b, x, z, seite, breite = 1.3, höhe = 2.3) {
  const horizontal = seite === "px" || seite === "nx";
  const t = 0.14;
  const wb = horizontal ? t : breite, tb = horizontal ? breite : t;
  b.add(verschiebe(new THREE.BoxGeometry(wb + 0.22, höhe + 0.14, tb + 0.08), x, höhe / 2, z), HOLZ_HELL);
  const dx = seite === "px" ? 0.07 : seite === "nx" ? -0.07 : 0;
  const dz = seite === "pz" ? 0.07 : seite === "nz" ? -0.07 : 0;
  b.add(verschiebe(new THREE.BoxGeometry(wb, höhe, tb), x + dx, höhe / 2, z + dz), TÜR_FARBE);
}

function schornstein(b, x, z, vonY, bisY, farbe = 0x8a6a52) {
  const höhe = bisY - vonY;
  b.add(verschiebe(new THREE.BoxGeometry(0.7, höhe, 0.7), x, vonY + höhe / 2, z), farbe);
  b.add(verschiebe(new THREE.BoxGeometry(0.95, 0.22, 0.95), x, bisY + 0.11, z), 0x6e5648);
}

// Bauteile-Sammler -> ein Mesh
class Bauteile {
  constructor() { this.teile = []; }
  add(geo, farbe) { this.teile.push(fargeberube(geo, farbe)); return this; }
  baue() {
    // ExtrudeGeometry ist nicht indiziert, Primitive schon -> angleichen
    const teile = this.teile.map((g) => (g.index ? g.toNonIndexed() : g));
    return mergeGeometries(teile, false);
  }
}

// ------------------------------------------------------------------
// Bauformen (g = {w, t, h}); Frontseite shows +z
function fachwerkhaus(b, g, zufall) {
  const { w, t, h } = g;
  const putz = PUTZ_FARBEN[zufall.ganz(0, PUTZ_FARBEN.length - 1)];
  const dachFarbe = DACH_FARBEN[zufall.ganz(0, DACH_FARBEN.length - 1)];
  b.add(verschiebe(new THREE.BoxGeometry(w, h, t), 0, h / 2, 0), putz);
  // Eckenpfosten
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(verschiebe(new THREE.BoxGeometry(0.3, h + 0.05, 0.3), sx * w / 2, h / 2, sz * t / 2), HOLZ);
  // Geschossbänder
  for (const y of [0.08, h * 0.5, h - 0.1])
    b.add(verschiebe(new THREE.BoxGeometry(w + 0.16, 0.26, t + 0.16), 0, y, 0), HOLZ);
  // diagonale Streben (X) im Obergeschoss, innerhalb der Wand
  const winkel = Math.atan2(w * 0.26, h * 0.2);
  for (const seite of [-1, 1]) {
    for (const r of [-1, 1]) {
      const s = new THREE.BoxGeometry(0.15, Math.hypot(w * 0.26, h * 0.2), 0.12);
      s.rotateZ(r * winkel);
      b.add(verschiebe(s, seite * w * 0.25, h * 0.74, seite * t / 2), HOLZ);
    }
    const winkelS = Math.atan2(t * 0.3, h * 0.2);
    for (const r of [-1, 1]) {
      const s = new THREE.BoxGeometry(0.12, Math.hypot(t * 0.3, h * 0.2), 0.15);
      s.rotateX(r * winkelS);
      b.add(verschiebe(s, seite * w / 2, h * 0.74, 0), HOLZ);
    }
  }
  // Dach mit Überstand + Firstbalken + Schornstein
  const dachH = t * 0.6;
  b.add(verschiebe(dachPrisma(t, w, dachH, 0.5), 0, h - 0.05, 0), dachFarbe);
  schornstein(b, w * 0.28, -t * 0.18, h, h + dachH + 0.8);
  // Tür + Fenster
  tür(b, 0, t / 2, "pz");
  fenster(b, -w * 0.26, h * 0.28, t / 2, "pz");
  fenster(b, w * 0.26, h * 0.28, t / 2, "pz");
  fenster(b, -w * 0.26, h * 0.74, t / 2, "pz");
  fenster(b, w * 0.26, h * 0.74, t / 2, "pz");
  fenster(b, w / 2, h * 0.5, 0, "px");
  fenster(b, -w / 2, h * 0.5, 0, "nx");
  // Heckfenster (Rückseite)
  fenster(b, 0, h * 0.7, -t / 2, "nz", 0.8, 1.0);
}

function steinhaus(b, g, zufall) {
  const { w, t, h } = g;
  const stein = STEIN_FARBEN[zufall.ganz(0, STEIN_FARBEN.length - 1)];
  const dachFarbe = DACH_FARBEN[zufall.ganz(0, DACH_FARBEN.length - 1)];
  b.add(verschiebe(new THREE.BoxGeometry(w, h, t), 0, h / 2, 0), stein);
  b.add(verschiebe(new THREE.BoxGeometry(w + 0.3, 0.35, t + 0.3), 0, h, 0), 0x8f8a80);
  const dachH = t * 0.5;
  b.add(verschiebe(dachPrisma(t, w, dachH, 0.5), 0, h + 0.12, 0), dachFarbe);
  schornstein(b, -w * 0.3, t * 0.15, h, h + dachH + 0.7);
  tür(b, 0, t / 2, "pz");
  fenster(b, -w * 0.28, h * 0.35, t / 2, "pz", 0.8, 1.0);
  fenster(b, w * 0.28, h * 0.35, t / 2, "pz", 0.8, 1.0);
  fenster(b, -w * 0.28, h * 0.75, t / 2, "pz", 0.8, 1.0);
  fenster(b, w * 0.28, h * 0.75, t / 2, "pz", 0.8, 1.0);
  fenster(b, w / 2, h * 0.6, -t * 0.2, "px", 0.8, 1.0);
  fenster(b, -w / 2, h * 0.6, t * 0.2, "nx", 0.8, 1.0);
}

function kirchturm(b, g, zufall) {
  const stein = 0xc4bfae;
  const w = g.w, t = g.t, h = g.h;
  // Schiff (lang, niedrig) entlang +x
  const schiffH = h * 0.32;
  b.add(verschiebe(new THREE.BoxGeometry(t * 2.2, schiffH, w * 1.6), -t * 1.1, schiffH / 2, 0), stein);
  const schiffDach = dachPrisma(w * 1.6, t * 2.2, w * 0.6, 0.4);
  schiffDach.rotateY(Math.PI / 2);
  b.add(verschiebe(schiffDach, -t * 1.1, schiffH, 0), 0x5c6a78);
  // Strebepfeiler
  for (const sz of [-1, 1]) for (let i = 0; i < 3; i++)
    b.add(verschiebe(new THREE.BoxGeometry(0.7, schiffH * 0.85, 0.7),
      -t * 1.1 - w * 0.8 + i * w * 0.8, schiffH * 0.42, sz * w * 0.85), 0xa8a49a);
  // Turmsockel, -schaft, Gesims, Glockengeschoss, Laterne
  b.add(verschiebe(new THREE.BoxGeometry(w * 1.2, h * 0.12, w * 1.2), 0, h * 0.06, 0), 0x9a958a);
  b.add(verschiebe(new THREE.BoxGeometry(w, h * 0.6, w), 0, h * 0.12 + h * 0.3, 0), stein);
  b.add(verschiebe(new THREE.BoxGeometry(w * 1.14, 0.45, w * 1.14), 0, h * 0.72, 0), 0x9a958a);
  b.add(verschiebe(new THREE.BoxGeometry(w * 0.9, h * 0.16, w * 0.9), 0, h * 0.72 + h * 0.08, 0), stein);
  b.add(verschiebe(new THREE.BoxGeometry(w * 0.72, h * 0.09, w * 0.72), 0, h * 0.955, 0), stein);
  // Schallöffnungen
  for (const [dx, dz] of [[0, w * 0.46], [0, -w * 0.46], [w * 0.46, 0], [-w * 0.46, 0]])
    b.add(verschiebe(new THREE.BoxGeometry(dx ? 0.55 : w * 0.34, h * 0.09, dz ? 0.55 : w * 0.34),
      dx, h * 0.88, dz), DUNKEL);
  // Spitzhelm + Kreuz
  const helm = new THREE.ConeGeometry(w * 0.66, h * 0.2, 8);
  b.add(verschiebe(helm, 0, h * 1.0 + h * 0.1, 0), 0x4e6a7c);
  b.add(verschiebe(new THREE.BoxGeometry(0.12, 0.85, 0.12), 0, h * 1.2 + 0.4, 0), 0xd8cfa0);
  b.add(verschiebe(new THREE.BoxGeometry(0.46, 0.12, 0.12), 0, h * 1.2 + 0.55, 0), 0xd8cfa0);
  // Tür + Fenster
  tür(b, w * 0.5 + 0.05, 0, "px", 1.5, 2.6);
  fenster(b, 0, h * 0.4, w / 2, "pz", 0.7, 1.2);
  fenster(b, 0, h * 0.58, w / 2, "pz", 0.7, 1.0);
  fenster(b, -t * 2.2 - 0.05, schiffH * 0.55, 0, "nx", 0.8, 1.5);
  fenster(b, -t * 0.2, schiffH * 0.55, w * 0.8 + 0.05, "pz", 0.8, 1.5);
}

function markthaus(b, g, zufall) {
  const { w, t, h } = g;
  const putz = PUTZ_FARBEN[zufall.ganz(0, 2)];
  const dachFarbe = DACH_FARBEN[zufall.ganz(0, 3)];
  b.add(verschiebe(new THREE.BoxGeometry(w, h, t), 0, h / 2, 0), putz);
  for (const sx of [-1, 1])
    b.add(verschiebe(new THREE.BoxGeometry(0.28, h, 0.28), sx * w / 2, h / 2, t / 2), HOLZ);
  b.add(verschiebe(new THREE.BoxGeometry(w + 0.14, 0.24, t + 0.14), 0, h * 0.52, 0), HOLZ);
  const dachH = t * 0.38;
  b.add(verschiebe(dachPrisma(t, w, dachH, 0.6), 0, h - 0.05, 0), dachFarbe);
  // Markise + Ladentür
  const markisen = [0xc8503c, 0x3c78a8, 0xd8a03c];
  b.add(verschiebe(new THREE.BoxGeometry(w * 0.8, 0.1, 1.7), 0, h * 0.6, t / 2 + 0.85),
    markisen[zufall.ganz(0, 2)]);
  tür(b, -w * 0.22, t / 2, "pz");
  fenster(b, w * 0.22, h * 0.3, t / 2, "pz", 1.6, 1.2); // Ladenscheibe
  fenster(b, w * 0.22, h * 0.75, t / 2, "pz");
  schornstein(b, -w * 0.3, -t * 0.15, h, h + dachH + 0.7);
}

// Stadtmauer-Abschnitt: Mauer mit Zinnen, Länge entlang x
function mauer(b, g, zufall) {
  const { w, t, h } = g;
  b.add(verschiebe(new THREE.BoxGeometry(w, h, t), 0, h / 2, 0), 0x9a9484);
  // Sockel
  b.add(verschiebe(new THREE.BoxGeometry(w + 0.3, 1.2, t + 0.5), 0, 0.6, 0), 0x8a8474);
  // Zinnen
  const anzahl = Math.max(2, Math.floor(w / 2.6));
  for (let i = 0; i < anzahl; i++) {
    const x = -w / 2 + 1.3 + i * (w - 2.6) / (anzahl - 1);
    b.add(verschiebe(new THREE.BoxGeometry(1.3, 1.0, t + 0.2), x, h + 0.5, 0), 0x8f897a);
  }
  // Wandbogen blenden (halbhohe Strebe alle 12 m)
  for (let x = -w / 2 + 6; x < w / 2 - 3; x += 12) {
    b.add(verschiebe(new THREE.BoxGeometry(1.0, h * 0.7, t + 1.0), x, h * 0.35, 0), 0x8f897a);
  }
}

// Stadtor: zwei Türme + Durchlass mit Zinnenabschluss
function tor(b, g, zufall) {
  const { w, t, h } = g;
  const turmBreite = w * 0.3;
  for (const seite of [-1, 1]) {
    const x = seite * (w / 2 - turmBreite / 2);
    b.add(verschiebe(new THREE.BoxGeometry(turmBreite, h * 1.25, t * 1.4), x, h * 0.625, 0), 0x9a9484);
    // Zinnenkrone
    for (const cz of [-1, 1]) for (let i = 0; i < 3; i++) {
      const cx = x - turmBreite / 2 + 0.7 + i * (turmBreite - 1.4) / 2;
      b.add(verschiebe(new THREE.BoxGeometry(0.9, 0.9, 0.9), cx, h * 1.25 + 0.45, cz * (t * 0.7 - 0.45)), 0x8f897a);
    }
    // Schießscharten
    b.add(verschiebe(new THREE.BoxGeometry(0.5, 1.4, t * 1.5), x, h * 0.85, 0), DUNKEL);
  }
  // Sturz/Brüstung über dem Durchlass
  b.add(verschiebe(new THREE.BoxGeometry(w - turmBreite * 2 + 0.4, h * 0.45, t), 0, h - h * 0.225, 0), 0x9a9484);
  // Zinnen auf dem Tor
  const innere = w - turmBreite * 2;
  for (let i = 0; i < 3; i++) {
    const x = -innere / 2 + 1 + i * (innere - 2) / 2;
    b.add(verschiebe(new THREE.BoxGeometry(1.1, 0.9, t + 0.2), x, h + 0.45, 0), 0x8f897a);
  }
  // Holztore (geöffnet, seitlich)
  for (const seite of [-1, 1]) {
    b.add(verschiebe(new THREE.BoxGeometry(0.25, h * 0.72, turmBreite * 0.7),
      seite * (w / 2 - turmBreite - 0.1), h * 0.36, t * 0.4), HOLZ);
  }
}

// ------------------------------------------------------------------
// Boden-Überlagerung: Marktplatz, Gassen, Ringstraßen.
// Feines Gitter über dem Gelände (y = hill + Versatz), VertexColors MIT Alpha: nur Wege/Pflaster sind deckend, dazwischen
// scheint das Gelände durch (früher eigene „Stadtwiese“ → sichtbares Quadrat mit Ecke um die Stadt, Alex 07.12.).
const PFLASTER_GLSL = `
float pHoehe = 0.0;
vec2 pHash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float pRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pHash(i).x, pHash(i + vec2(1, 0)).x, f.x), mix(pHash(i + vec2(0, 1)).x, pHash(i + vec2(1, 1)).x, f.x), f.y); }
// Steine in versetzten Reihen (Zellen): x = Höhe (0 Fuge … 1 Kuppe), y/z = Kennzahlen des Steins
vec4 pflaster(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; vec2 wer = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = pHash(i + g) * 0.56 + 0.22; float d = length(g + o - f); if (d < a) { b = a; a = d; wer = i + g; } else if (d < b) b = d; }
  vec2 k = pHash(wer + 31.0); return vec4(smoothstep(0.02, 0.30, b - a) * (1.0 - 0.35 * a), k.x, k.y, 0.0); }
`;
function baueStadtboden({ szene, hohen, markt, zufall }) {
  const GROESSE = (MAUER_RADIUS + 40) * 2;
  const SEG = 200;                 // ~1,9 m Raster: Ringstraßen ohne Treppenstufen
  const geo = new THREE.PlaneGeometry(GROESSE, GROESSE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const farben = new Float32Array(pos.count * 4);
  const cGasse = new THREE.Color(0x9d8d70);
  const cPflaster = new THREE.Color(0x948e82);
  const cPflaster2 = new THREE.Color(0x7e786c);
  const tmp = new THREE.Color();

  function gassenAbstand(x, z) {
    const dx = x - markt.x, dz = z - markt.z;
    let best = 1e9;
    for (const a of GASSEN_WINKEL) {
      const proj = dx * Math.cos(a) + dz * Math.sin(a);
      if (proj > -4 && proj < MAUER_RADIUS + 30) {
        const senk = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a));
        best = Math.min(best, senk);
      }
    }
    return best;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + markt.x, z = pos.getZ(i) + markt.z;
    pos.setY(i, hohen.hill(x, z) + 0.22);
    const r = Math.hypot(x - markt.x, z - markt.z);
    // Wegfarbe (Gassen/Ringstraßen); deckend nur auf dem Weg
    tmp.copy(cGasse);
    // Gassen (radial) + Ringstraßen
    const gasse = gassenAbstand(x, z);
    let straße = 1 - THREE.MathUtils.smoothstep(gasse, 3.0, 4.6);
    for (const rr of RINGSTRASSEN) {
      straße = Math.max(straße, 1 - THREE.MathUtils.smoothstep(Math.abs(r - rr), 2.4, 4.0));
    }
    // Marktplatz: Pflaster mit Grauemuster
    if (r < MARKT_RADIUS) {
      const mutter = 0.5 + 0.5 * Math.sin(x * 1.7 + z * 2.3) * Math.sin(x * 0.9 - z * 1.3);
      const platz = 1 - THREE.MathUtils.smoothstep(r, MARKT_RADIUS - 2, MARKT_RADIUS);
      tmp.lerpColors(cPflaster, cPflaster2, mutter * 0.7).lerp(cGasse, Math.max(0, straße - platz) * 0.92);
      straße = Math.max(straße, platz);
    }
    farben[i * 4] = tmp.r; farben[i * 4 + 1] = tmp.g; farben[i * 4 + 2] = tmp.b; farben[i * 4 + 3] = straße * 0.95;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(farben, 4));
  geo.computeVertexNormals();
  // Claude 23.12.: Felder ganz ohne Weg weglassen (vorher 80 000 Dreiecke, das meiste unsichtbar)
  { const alt = geo.index.array, neu = []; for (let i = 0; i < alt.length; i += 3) if (farben[alt[i] * 4 + 3] > 0.004 || farben[alt[i + 1] * 4 + 3] > 0.004 || farben[alt[i + 2] * 4 + 3] > 0.004) neu.push(alt[i], alt[i + 1], alt[i + 2]); geo.setIndex(neu); }
  const boden = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,      // Halm-Kennung im Alphakanal stehen lassen (nachbild.js)
  }));
  boden.position.set(markt.x, 0, markt.z);
  boden.receiveShadow = true;
  // Tornado-Spuren (spur.js) auch auf Gassen und Pflaster: verrußt bzw. nass glänzend
  boden.material.onBeforeCompile = (shader) => {
    spurUniformsEinhaengen(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWeltPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWeltPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWeltPos;" + PFLASTER_GLSL + SPUR_GLSL)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Claude 23.12.: Pflaster – runde Steine auf dem Markt, grobes Katzenkopfpflaster mit Erde in den Fugen auf den Wegen; ausgefranster Rand
        vec2 pO = vWeltPos.xz - vec2(${markt.x.toFixed(2)}, ${markt.z.toFixed(2)}); float pR = length(pO), pPlatz = 1.0 - smoothstep(${(MARKT_RADIUS - 2.5).toFixed(1)}, ${(MARKT_RADIUS - 0.5).toFixed(1)}, pR);
        float pN = pRausch(vWeltPos.xz * 0.45) * 0.6 + pRausch(vWeltPos.xz * 1.7) * 0.4; vec4 pS = pflaster(vWeltPos.xz * mix(2.5, 3.3, pPlatz) + (pN - 0.5) * 0.5);
        float pFuss = max(length(dFdx(vWeltPos.xz)), length(dFdy(vWeltPos.xz))), pNah = 1.0 - smoothstep(0.07, 0.32, pFuss);
        float pBelag = mix(smoothstep(0.30, 0.62, pRausch(vWeltPos.xz * 0.16 + 7.0) * 0.6 + pN * 0.45 + 0.10), 1.0, pPlatz);              // stellenweise nur festgetretene Erde
        pHoehe = mix(pN * 0.25, pS.x, pBelag) * pNah;
        vec3 pStein = mix(vec3(0.235, 0.220, 0.195), vec3(0.36, 0.335, 0.29), pS.y) * mix(vec3(1.0), vec3(1.10, 0.96, 0.80), pS.z * 0.7) * mix(0.42, 1.12, mix(0.62, pS.x, pNah)), pErde = mix(vec3(0.20, 0.145, 0.09), vec3(0.34, 0.26, 0.17), pN);
        diffuseColor.rgb = mix(mix(pErde, pErde * 0.72, pBelag), pStein, pBelag * mix(0.74, 1.0, pPlatz) * mix(0.75, smoothstep(0.10, 0.34, pS.x), pNah));
        diffuseColor.a = smoothstep(0.30, 0.62, diffuseColor.a + (pN - 0.5) * 0.85 * (1.0 - pPlatz) + (pS.x - 0.5) * 0.25 * pNah) * 0.97;
        vec4 spB = spurBei(vWeltPos.xz);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.016, 0.015), smoothstep(0.25, 0.7, spB.r) * 0.85);
        diffuseColor.rgb *= 1.0 - 0.4 * smoothstep(0.1, 0.5, spB.g);`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.3, smoothstep(0.1, 0.5, spB.g));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1); vec3 gr = sign(det) * (dFdx(pHoehe) * r1 + dFdy(pHoehe) * r2) * 0.020; normal = normalize(abs(det) * normal - gr); }`);
  };
  szene.add(boden);
  return boden;
}

// ------------------------------------------------------------------
export function erzeugeStadt({ szene, zufall, hohen }) {
  const haeuser = [];
  const gruppe = new THREE.Group();
  szene.add(gruppe);

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  let id = 0;

  // Marktplatz genau in der Weltmitte (Claude 10.12., Alex: „Sollte zentriert werden“): die Höhlen liegen symmetrisch
  // um die Mitte – ein zufällig versetzter Markt gab einer Seite bis zu 80 m kürzere Wege. Nur falls die Mitte nicht
  // trocken ist, wird nahebei gesucht (Zufallszahlen werden wie bisher gezogen, damit der Rest der Stadt gleich bleibt).
  let markt = { x: 0, z: 0 }, ersatz = null;
  for (let i = 0; i < 60; i++) {
    const x = zufall.zwischen(-40, 40), z = zufall.zwischen(-40, 40);
    if (!ersatz && hohen.hill(x, z) > 1.5) ersatz = { x, z };
  }
  if (hohen.hill(0, 0) <= 1.5 && ersatz) markt = ersatz;

  function groesselte(art, g) {
    switch (art) {
      case "kirche": return { w: g * 0.55, t: g * 1.0, h: g * 2.8, helmhoehe: g * 0.6 };
      case "turm": return { w: g * 0.6, t: g * 0.6, h: g * 2.4, helmhoehe: g * 1.2 };
      case "tor": return { w: g, t: g * 0.62, h: g * 0.95, helmhoehe: 0 };
      case "mauer": return { w: g, t: 4.5, h: 8.5, helmhoehe: 0 };
      case "markthaus": return { w: g * 1.5, t: g * 0.95, h: g * 0.9, helmhoehe: 0 };
      default: return { w: g, t: g * 0.8, h: g * 1.05, helmhoehe: g * 0.6 };
    }
  }

  function fuegeHaus(bauform, x, z, rotationY, groesse, baueFn, ohneSchatten = false) {
    const h = hohen.hill(x, z);
    if (h < 1.2) return null; // nicht ins Wasser
    const b = new Bauteile();
    const g = groesselte(bauform, groesse);
    baueFn(b, g, zufall);
    const geo = b.baue();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = !ohneSchatten;   // z.B. Mauer: Shadowsparnis
    mesh.receiveShadow = true;
    const haus = new THREE.Group();
    haus.add(mesh);
    haus.position.set(x, h - 0.25, z);
    haus.rotation.y = rotationY;
    gruppe.add(haus);
    const datensatz = {
      id: id++, art: bauform, objekt: haus, mesh,
      position: new THREE.Vector3(x, h, z),
      groesse, rotationY,
      zustand: "heil", feuer: 0, gesundheit: 1, russ: 0, aufbau: 0,
      brennbar: bauform !== "mauer" && bauform !== "tor" && bauform !== "turm",
      halbmesser: Math.max(groesse, 8) * 0.75,
      kasten: { hb: g.w / 2, ht: g.t / 2 },   // Kollision: echter Grundriss (lokal X = Breite, Z = Tiefe)
      hoehe: groesselte(bauform, groesse).h + (groesselte(bauform, groesse).helmhoehe || 0),
    };
    haeuser.push(datensatz);
    return datensatz;
  }

  // Wohnhaus aus Kenney-Bauteilen (haeuser.js); gleicher Datensatz wie fuegeHaus
  function fuegeBausatzHaus(art, x, z, rotationY) {
    const h = hohen.hill(x, z);
    if (h < 1.2) return null;
    const breite = 2 + zufall.ganz(0, 2), tiefe = 2 + zufall.ganz(0, 1);
    const stockwerke = art === "markthaus" ? 1 : 1 + (zufall.naechste() < 0.7 ? 1 : 0);
    const bau = baueHaus({ breite: art === "markthaus" ? 4 : breite, tiefe, stockwerke,
      art: art === "stein" ? "stein" : "fachwerk", zufall: () => zufall.naechste(), hohesDach: zufall.naechste() < 0.15 && breite <= 2 });
    const dach = ["rot", "rot", "braun", "schiefer"][zufall.ganz(0, 3)];
    const mesh = new THREE.Mesh(bau.geometrie, hausMaterial(dach));
    mesh.castShadow = true; mesh.receiveShadow = true;
    const haus = new THREE.Group();
    haus.add(mesh);
    haus.position.set(x, h - 0.15, z);
    haus.rotation.y = rotationY;
    gruppe.add(haus);
    const groesse = Math.max(bau.grundriss.breite, bau.grundriss.tiefe);
    const datensatz = {
      id: id++, art, objekt: haus, mesh,
      position: new THREE.Vector3(x, h, z),
      groesse, rotationY,
      zustand: "heil", feuer: 0, gesundheit: 1, russ: 0, aufbau: 0, brennbar: true,
      halbmesser: Math.max(groesse, 8) * 0.75,
      kasten: { hb: bau.grundriss.breite / 2, ht: bau.grundriss.tiefe / 2 },
      hoehe: bau.hoehe,
    };
    haeuser.push(datensatz);
    return datensatz;
  }

  // Liegt der Punkt auf einer Gasse/Ringstraße/Platz (Häuser freihalten)?
  function aufWeg(x, z) {
    const dx = x - markt.x, dz = z - markt.z;
    const r = Math.hypot(dx, dz);
    if (r < MARKT_RADIUS + 6) return true;
    for (const a of GASSEN_WINKEL) {
      const proj = dx * Math.cos(a) + dz * Math.sin(a);
      if (proj > -4 && proj < MAUER_RADIUS + 20) {
        const senk = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a));
        if (senk < 6) return true;
      }
    }
    for (const rr of RINGSTRASSEN) if (Math.abs(r - rr) < 6) return true;
    return false;
  }

  // ---- Stadtboden (Gassen, Plätze, Wiese)
  baueStadtboden({ szene, hohen, markt, zufall });

  // ---- Kirche als Wahrzeichen in der Mitte
  // Kenney-Bauteile (haeuser.js baueKirche): Schiff + Turm, Turmportal zeigt zum Marktplatz
  let kircheMitte = null;
  {
    const rx = 12, rz = -6, l = Math.hypot(rx, rz), ab = 24;            // Richtung wie früher, Mitte 24 m vom Markt
    const x = markt.x + rx / l * ab, z = markt.z + rz / l * ab;
    const h = hohen.hill(x, z);
    const bau = baueKirche({ zufall: () => zufall.naechste() });
    const mesh = new THREE.Mesh(bau.geometrie, hausMaterial("schiefer"));
    mesh.castShadow = true; mesh.receiveShadow = true;
    const objekt = new THREE.Group();
    objekt.add(mesh);
    const rotationY = Math.atan2(markt.x - x, markt.z - z);            // +Z (Turm) zum Markt
    kircheMitte = { x, z };
    objekt.position.set(x, h - 0.15, z);
    objekt.rotation.y = rotationY;
    gruppe.add(objekt);
    haeuser.push({
      id: id++, art: "kirche", objekt, mesh,
      position: new THREE.Vector3(x, h, z),
      groesse: bau.grundriss.tiefe, rotationY,
      zustand: "heil", feuer: 0, gesundheit: 1, russ: 0, aufbau: 0, brennbar: true,
      halbmesser: bau.grundriss.tiefe * 0.45,
      kasten: { hb: bau.grundriss.breite / 2, ht: bau.grundriss.tiefe / 2 },
      hoehe: bau.hoehe,
    });
  }

  // ---- Häuser in konzentrischen Ringen, Blick zum Marktplatz, Gassen frei
  const ringe = [
    { radius: 44, anzahl: 11 },
    { radius: 84, anzahl: 13 },
    { radius: 126, anzahl: 11 },
  ];
  const artListe = ["fachwerk", "stein", "fachwerk", "markthaus", "stein", "fachwerk"];
  for (const ring of ringe) {
    for (let i = 0; i < ring.anzahl; i++) {
      const winkel = (i / ring.anzahl) * Math.PI * 2 + zufall.zwischen(-0.1, 0.1);
      const radius = ring.radius + zufall.zwischen(-8, 8);
      const x = markt.x + Math.cos(winkel) * radius;
      const z = markt.z + Math.sin(winkel) * radius;
      if (aufWeg(x, z)) continue;
      if (kircheMitte && Math.hypot(x - kircheMitte.x, z - kircheMitte.z) < 24) continue;   // Platz um die Kirche
      const art = artListe[zufall.ganz(0, artListe.length - 1)];
      const g = zufall.zwischen(9, 14);
      const rot = Math.atan2(markt.x - x, markt.z - z); // Front zum Marktplatz
      fuegeBausatzHaus(art, x, z, rot);
    }
  }

  // ---- Stadtmauer: durchgehender Ring aus kurzen, aneinander anschließenden Stücken (folgt dem Gelände, Zinnen
  // oben, unten in den Boden gezogen), Tore (KayKit) an allen Gassen, Wachtürme (KayKit) dazwischen; am See endet
  // die Mauer an Türmen statt im Wasser.
  {
    const STUECKE = 104;                        // ~8,8 m je Stück bei r = 145 m
    const TOR_SKAL = 11.5;                      // KayKit-Tor 2 × 1,15 m → 23 m breit, 13 m hoch (überragt die Mauer)
    const TOR_HALBWINKEL = (TOR_SKAL - 0.9) / MAUER_RADIUS;   // Lücke etwas schmaler als das Tor → verdeckt die Mauerenden
    const HOEHE = 8.5, DICKE = 3.2;
    const mauerMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    texturiereBau(mauerMat, "mauer");   // Claude 19.12.: Quadermauerwerk als Feinstruktur
    const torWinkel = GASSEN_WINKEL;
    const winkelAbstand = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const punkt = w => ({ x: markt.x + Math.cos(w) * MAUER_RADIUS, z: markt.z + Math.sin(w) * MAUER_RADIUS });
    const anLand = w => { const p = punkt(w); return hohen.hill(p.x, p.z) > 1.3; };
    const stueckLaenge = 2 * Math.PI * MAUER_RADIUS / STUECKE;
    const mauerTeile = [];
    const turmWinkel = [];
    let warLand = anLand(-Math.PI * 2 / STUECKE * 0.5);
    for (let i = 0; i < STUECKE; i++) {
      const w0 = (i / STUECKE) * Math.PI * 2, w1 = ((i + 1) / STUECKE) * Math.PI * 2, wm = (w0 + w1) / 2;
      const land = anLand(wm);
      if (land !== warLand) turmWinkel.push(land ? w0 : w0);   // Uferkante → Turm
      warLand = land;
      if (!land) continue;
      if (torWinkel.some(t => winkelAbstand(wm, t) < TOR_HALBWINKEL)) continue;
      const p0 = punkt(w0), p1 = punkt(w1), pm = punkt(wm);
      const h0 = hohen.hill(p0.x, p0.z), h1 = hohen.hill(p1.x, p1.z), hm = hohen.hill(pm.x, pm.z);
      const unten = Math.min(h0, h1, hm) - 2.5, oben = Math.max(h0, h1, hm) + HOEHE;
      const b = new Bauteile();
      const hell = 0.42 + zufall.zwischen(-0.03, 0.03);   // Farbton wie die KayKit-Tore/-Türme (kühles Grau)
      const stein = new THREE.Color().setHSL(0.58, 0.06, hell).getHex(), dunkel = new THREE.Color().setHSL(0.58, 0.07, hell - 0.08).getHex();
      // Mauerkörper (etwas länger als das Stück → keine Fugen an den Knicken)
      b.add(verschiebe(new THREE.BoxGeometry(stueckLaenge * 1.06, oben - unten, DICKE), 0, (oben + unten) / 2, 0), stein);
      // Wehrgang-Kante + Zinnen außen und innen
      b.add(verschiebe(new THREE.BoxGeometry(stueckLaenge * 1.06, 0.5, DICKE + 0.6), 0, oben - 0.25, 0), dunkel);
      const zinnen = Math.max(2, Math.round(stueckLaenge / 2.2));
      for (let k = 0; k < zinnen; k++) {
        const xx = -stueckLaenge / 2 + (k + 0.5) * stueckLaenge / zinnen;
        for (const zz of [-(DICKE / 2 + 0.05), DICKE / 2 + 0.05]) b.add(verschiebe(new THREE.BoxGeometry(1.1, 1.3, 0.7), xx, oben + 0.6, zz), stein);
      }
      const geo = b.baue();
      const drehung = -wm + Math.PI / 2;        // Längsachse tangential
      geo.rotateY(drehung); geo.translate(pm.x, 0, pm.z);
      mauerTeile.push(geo);                     // alle Stücke → ein Mesh (ein Draw Call)
      const g = new THREE.Group(); g.position.set(pm.x, hm, pm.z); g.rotation.y = drehung;   // Platzhalter je Datensatz
      haeuser.push({ id: id++, art: "mauer", objekt: g, mesh: null, position: new THREE.Vector3(pm.x, hm, pm.z), groesse: stueckLaenge,
        rotationY: g.rotation.y, zustand: "heil", feuer: 0, gesundheit: 1, russ: 0, aufbau: 0, brennbar: false,
        halbmesser: stueckLaenge * 0.55, kasten: { hb: stueckLaenge * 0.53, ht: DICKE / 2 }, hoehe: oben - hm });
    }
    const mauerMesh = new THREE.Mesh(mergeGeometries(mauerTeile), mauerMat);
    mauerMesh.receiveShadow = true;
    gruppe.add(mauerMesh);
    for (const h of haeuser) if (h.art === "mauer" && !h.mesh) h.mesh = mauerMesh;
    // Tore an den Gassen, Türme gleichmäßig dazwischen (+ an Uferkanten)
    const setzeModell = (vorlage, art, w, skal, drehung, halbmesser, hoehe) => {
      const p = punkt(w); const h = hohen.hill(p.x, p.z);
      if (h < 1.3) return;
      const obj = vorlage.scene.clone(true);
      obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      obj.scale.setScalar(skal);
      const g = new THREE.Group(); g.add(obj);
      g.position.set(p.x, h - (art === "tor" ? 1.2 : 0.4), p.z); g.rotation.y = drehung;
      gruppe.add(g);
      haeuser.push({ id: id++, art, objekt: g, mesh: obj, position: new THREE.Vector3(p.x, h, p.z), groesse: halbmesser * 2,
        rotationY: drehung, zustand: "heil", feuer: 0, gesundheit: 1, russ: 0, aufbau: 0, brennbar: false, halbmesser, hoehe,
        kasten: art === "tor" ? { hb: skal, ht: skal * 0.27 } : null });
    };
    for (const t of torWinkel) setzeModell(TOR_VORLAGE, "tor", t, TOR_SKAL, -t + Math.PI / 2, TOR_SKAL, TOR_SKAL * 1.15);
    for (let k = 0; k < 8; k++) {
      const w = (k + 0.5) / 8 * Math.PI * 2;
      if (torWinkel.some(t => winkelAbstand(w, t) < 0.25)) continue;
      turmWinkel.push(w);
    }
    for (const w of turmWinkel) setzeModell(TURM_VORLAGE, "turm", w, 9, -w, 5, 18);
  }

  function turmFn(b, g, zufall) {
    // Wachtturm: runder Schaft + Kegeldach + Zinnenkranz
    const r = g.w * 0.5;
    b.add(verschiebe(new THREE.CylinderGeometry(r, r * 1.1, g.h, 10), 0, g.h / 2, 0), 0x9a9484);
    b.add(verschiebe(new THREE.CylinderGeometry(r * 1.15, r * 1.15, 0.5, 10), 0, g.h, 0), 0x8f897a);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.add(verschiebe(new THREE.BoxGeometry(0.9, 0.9, 0.9),
        Math.cos(a) * r, g.h + 0.7, Math.sin(a) * r), 0x8f897a);
    }
    const helm = new THREE.ConeGeometry(r * 1.25, g.h * 0.5, 10);
    b.add(verschiebe(helm, 0, g.h + g.h * 0.25, 0), 0x4e6a7c);
    fenster(b, 0, g.h * 0.6, r, "pz", 0.6, 0.9);
    tür(b, 0, r * 1.05, "pz", 1.1, 2.2);
  }

  // ---- Brunnen auf dem Marktplatz (Deko + echte Quelle, Etappe 4):
  // Die Wasserrunde ist ein EIGENES Mesh (quellen.js senkt/erhebt sie
  // sichtbar mit dem Brunnen-Vorrat), der Rest ist Deko.
  const brunnen = { position: new THREE.Vector3(), wasser: null, wasserBasisY: 0 };
  {
    const b = new Bauteile();
    b.add(verschiebe(new THREE.CylinderGeometry(2.6, 2.9, 0.9, 12), 0, 0.45, 0), 0x8f8a7e);
    for (const [px, pz] of [[-1.9, 0], [1.9, 0]])
      b.add(verschiebe(new THREE.BoxGeometry(0.25, 3.0, 0.25), px, 1.5, pz), HOLZ);
    b.add(verschiebe(new THREE.ConeGeometry(2.8, 1.2, 4), 0, 3.4, 0), 0x93402a);
    const mesh = new THREE.Mesh(b.baue(), material);
    mesh.castShadow = true;
    const brunnenObj = new THREE.Group();
    brunnenObj.add(mesh);
    const wasserGeo = new THREE.CylinderGeometry(2.2, 2.2, 0.16, 12);
    const wasserMat = new THREE.MeshStandardMaterial({
      color: 0x3f7c94, roughness: 0.15, metalness: 0.1,
      transparent: true, opacity: 0.9,
    });
    const wasserMesh = new THREE.Mesh(wasserGeo, wasserMat);
    brunnenObj.add(wasserMesh);
    const h = hohen.hill(markt.x, markt.z);
    brunnenObj.position.set(markt.x, h - 0.1, markt.z);
    brunnen.position.copy(brunnenObj.position);
    brunnen.wasser = wasserMesh;
    brunnen.wasserBasisY = 0.85;   // volle Runde bündig mit der Brunnenkante
    brunnen.wasser.position.y = brunnen.wasserBasisY;
    gruppe.add(brunnenObj);
  }

  // ---- Kollision: gedrehter Kasten je Haus (echter Grundriss) bzw. Zylinder (Türme); RAND = halbe Körperdicke des
  // Drachen. Früher Zylinder mit ≥ 6 m Radius + 6 m Zuschlag → es „schepperte“ schon ~12 m vor der Hauswand.
  const RAND = 2.5, RAND_OBEN = 1.2;
  function kollidiert(p) {
    for (const h of haeuser) {
      const dx = p.x - h.position.x;
      const dz = p.z - h.position.z;
      if (dx * dx + dz * dz > (h.halbmesser + 30) ** 2) continue;          // schneller Vorab-Test
      if (p.y > h.position.y + h.hoehe + RAND_OBEN) continue;
      if (h.zustand === "zerstoert" && p.y > h.position.y + h.hoehe * 0.32 + RAND_OBEN) continue;   // Ruine ist niedriger (setzeHausBild)
      if (h.kasten) {
        const c = Math.cos(h.rotationY), s = Math.sin(h.rotationY);
        const lx = dx * c - dz * s, lz = dx * s + dz * c;                // Welt → Hauskoordinaten
        if (Math.abs(lx) < h.kasten.hb + RAND && Math.abs(lz) < h.kasten.ht + RAND) return h;
      } else {
        const r = h.halbmesser + RAND;
        if (dx * dx + dz * dz < r * r) return h;
      }
    }
    return null;
  }

  // ---- Etappe 4: Stadtbild je Haus (Ruß, Ruine, Gerüst). Das Aussehen
  // eines Hauses wird NUR hier gekapselt – der Auftraggeber verschönert
  // diese Funktion später. Häuser teilen sich Materialien: für Ruß wird
  // das Material pro beschädigtem Haus einmal geklont (nie am geteilten
  // Material ändern!).
  // Gerüst passend zum Grundriss (haus.kasten): Stangen an Ecken und alle ~3 m, Laufbretter je Stockwerk, Streben
  function baueGerüst(haus) {
    if (typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node)) return baueHolzgerüst(haus);          // ohne Browser das alte, schlichte (gleich viele Zufallszahlen)
    const b = new Bauteile();
    const h = haus.hoehe * 0.95;
    const hb = (haus.kasten ? haus.kasten.hb : haus.halbmesser * 0.7) + 0.8;
    const ht = (haus.kasten ? haus.kasten.ht : haus.halbmesser * 0.7) + 0.8;
    const stangen = [];
    for (const [ax, lang] of [["x", hb], ["z", ht]]) {
      const n = Math.max(1, Math.round(lang * 2 / 3));
      for (let i = 0; i <= n; i++) {
        const t = -lang + (2 * lang * i) / n;
        for (const seite of [-1, 1]) stangen.push(ax === "x" ? [t, seite * ht] : [seite * hb, t]);
      }
    }
    for (const [px, pz] of stangen) b.add(verschiebe(new THREE.BoxGeometry(0.22, h, 0.22), px, h / 2, pz), HOLZ_HELL);
    for (let y = 2.6; y < h; y += 2.8) {
      // Laufbretter rundum (etwas breiter) + Geländerstange
      b.add(verschiebe(new THREE.BoxGeometry(hb * 2 + 0.6, 0.12, 0.7), 0, y, -ht), HOLZ);
      b.add(verschiebe(new THREE.BoxGeometry(hb * 2 + 0.6, 0.12, 0.7), 0, y, ht), HOLZ);
      b.add(verschiebe(new THREE.BoxGeometry(0.7, 0.12, ht * 2 + 0.6), -hb, y, 0), HOLZ);
      b.add(verschiebe(new THREE.BoxGeometry(0.7, 0.12, ht * 2 + 0.6), hb, y, 0), HOLZ);
      b.add(verschiebe(new THREE.BoxGeometry(hb * 2 + 0.3, 0.1, 0.1), 0, y + 1, -ht - 0.3), HOLZ_HELL);
      b.add(verschiebe(new THREE.BoxGeometry(hb * 2 + 0.3, 0.1, 0.1), 0, y + 1, ht + 0.3), HOLZ_HELL);
    }
    // Diagonalstreben an den Längsseiten
    for (const seite of [-1, 1]) {
      const streb = new THREE.BoxGeometry(0.14, Math.hypot(hb * 2, h) * 0.98, 0.14);
      streb.rotateZ(Math.atan2(hb * 2, h) * seite);
      b.add(verschiebe(streb, 0, h / 2, seite * (ht + 0.12)), HOLZ_HELL);
    }
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(b.baue(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    mesh.castShadow = true;
    g.add(mesh);
    return g;
  }

  // Gezeichnetes Baugerüst: frisch geschälte Rundhölzer mit Überstand, lose Bohlen, Querhölzer in die Wand, Seilbünde an den Kreuzungen, Leiter
  function baueHolzgerüst(haus) {
    const b = new Bauteile(), h = haus.hoehe * 0.95, hb = (haus.kasten ? haus.kasten.hb : haus.halbmesser * 0.7) + 0.8, ht = (haus.kasten ? haus.kasten.ht : haus.halbmesser * 0.7) + 0.8;
    let saat = haus.id * 7919 + 13; const z = () => { saat = (saat * 16807 + 11) % 2147483647; return saat / 2147483647; }, um = (s) => (z() - 0.5) * 2 * s;
    const holz = () => [0xc79c62, 0xb98d55, 0xd2aa72, 0xa98050][Math.floor(z() * 4)], auf = new THREE.Vector3(0, 1, 0), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), eins = new THREE.Vector3(1, 1, 1);
    const stange = (x1, y1, z1, x2, y2, z2, r, farbe = holz()) => { v1.set(x1, y1, z1); v2.set(x2, y2, z2).sub(v1); const l = v2.length(); q.setFromUnitVectors(auf, v2.normalize()); m.compose(v1.addScaledVector(v2, l / 2), q, eins); b.add(new THREE.CylinderGeometry(r * 0.82, r, l, 7).applyMatrix4(m), farbe); };
    const bund = (x, y, zz) => b.add(verschiebe(new THREE.CylinderGeometry(0.105, 0.105, 0.16, 7), x, y, zz), 0x7d6a48);
    const ebenen = []; for (let y = 2.6; y < h; y += 2.8) ebenen.push(y);
    for (const [quer, L, T] of [[false, hb, ht], [true, ht, hb]]) for (const s of [-1, 1]) {
      const o = (l, t) => quer ? [s * t, l] : [l, s * t], A = T + 0.42, n = Math.max(2, Math.round(L * 2 / 2.9)), xs = Array.from({ length: n + 1 }, (_, i) => -L - 0.3 + (2 * L + 0.6) * i / n);
      for (const l of xs) { const [x, zz] = o(l + um(0.05), A), [x2, z2] = o(l + um(0.09), A + um(0.05)); stange(x, -0.3, zz, x2, h + 0.5 + z() * 1.1, z2, 0.085); for (const y of ebenen) { bund(x, y - 0.12, zz); const [xi, zi] = o(l, T - 0.85); stange(xi, y - 0.12, zi, ...[o(l, A + 0.35)].flatMap(p => [p[0], y - 0.12 + um(0.02), p[1]]), 0.055); } }
      for (const y of ebenen) { const strecke = (yy, t, r) => { const [x1, z1] = o(-L - 0.7 - z() * 0.4, t), [x2, z2] = o(L + 0.7 + z() * 0.4, t); stange(x1, yy + um(0.05), z1, x2, yy + um(0.05), z2, r); }; strecke(y + 1.0, A - 0.1, 0.05); strecke(y - 0.2, A + 0.1, 0.06);
        for (let k = 0; k < 3; k++) { let l = -L - 0.35 - z() * 0.3; while (l < L + 0.2) { const lang = Math.min(3 + z() * 1.6, L + 0.6 - l), [x, zz] = o(l + lang / 2, T - 0.27 + k * 0.265 + um(0.015)), g = new THREE.BoxGeometry(lang, 0.05, 0.245); g.rotateY((quer ? Math.PI / 2 : 0) + um(0.006)); b.add(verschiebe(g, x, y - 0.02 + um(0.012), zz), holz()); l += lang + 0.02; } } }
      for (let i = 0; i < n; i += 2) { const [x1, z1] = o(xs[i], A + 0.12), [x2, z2] = o(xs[i + 1], A + 0.12); stange(x1, 0.2, z1, x2, Math.min(h, 5.2), z2, 0.055); }
    }
    ebenen.forEach((y, e) => { const s = e % 2 ? -1 : 1, x = s * hb * 0.35, u = e ? ebenen[e - 1] : 0, zz = ht + 0.72; for (const d of [-0.22, 0.22]) stange(x + d, u, zz + (e ? 0 : 0.75), x + d, y + 0.9, zz - 0.12, 0.04); for (let k = 1; k < 9; k++) { const w = k / 9.6, hy = u + (y + 0.9 - u) * w, hz = zz + (e ? 0 : 0.75) * (1 - w) - 0.12 * w; stange(x - 0.25, hy, hz, x + 0.25, hy, hz, 0.024); } });
    // Zwei Balkenstapel, von denen die Träger holen (gleiche Stellen wie `werkOrt` in stadtleben.js, Träger 0 und 1)
    for (const nr of [0, 1]) { const sx = (nr ? -1 : 1) * hb * 1.9 + (nr ? -0.6 : 0.6), sz = (((nr * 0.37 + haus.id * 0.21) % 1) * 1.3 - 0.65) * ht * 1.9; for (let k = 0; k < 9; k++) { const r = k < 4 ? 0 : k < 7 ? 1 : 2, i = k < 4 ? k : k < 7 ? k - 4 : k - 7, g = new THREE.BoxGeometry(0.17, 0.17, 3.1 + z() * 0.5); g.rotateY(um(0.03)); b.add(verschiebe(g, sx + (i - (3 - r) / 2) * 0.21, 0.1 + r * 0.18, sz + um(0.12)), holz()); } }
    const g = new THREE.Group(), mesh = new THREE.Mesh(b.baue(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); return g;
  }

  // Aussehen eines Hauses je Zustand (Ruß, Ruine, Gerüst). Häuser teilen sich Materialien: für Ruß und das Nachwachsen
  // beim Aufbau wird das Material pro Haus einmal geklont.
  //  brennt/heil: Haus mit Ruß nach Schaden
  //  zerstoert:   Haus weg, Ruine (ruine.js) mit glimmender Glut (haus.glimmst)
  //  aufbau:      Gerüst + Haus wächst von unten nach oben (Schnittebene folgt haus.aufbau in jedem Bild)
  const ZEIT0 = performance.now();
  function setzeHausBild(haus) {
    if (!haus.brennbar || !haus.mesh || !haus.mesh.isMesh) return;
    if (!haus.klonMat) {
      haus.originalMat = haus.mesh.material;
      haus.klonMat = haus.mesh.material.clone();
      // clone() übernimmt die Shader-Erweiterung nicht: Feinstruktur der Oberflächen (landschaft.js texturiereBau) mitgeben
      haus.klonMat.onBeforeCompile = haus.originalMat.onBeforeCompile;
      haus.klonMat.customProgramCacheKey = haus.originalMat.customProgramCacheKey;
      haus.schnitt = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
      haus.klonMat.clipShadows = true;
      // Schnittebene jedes Bild nachführen (weiches Wachsen statt Stufen); lokale Schnitte im Renderer einschalten
      // (haus.teile: Bauwerke aus bauwerke.js haben eine Nah- und eine Fernfassung – beide bekommen dasselbe Material)
      for (const netz of haus.teile || [haus.mesh]) {
        netz.material = haus.klonMat;
        netz.onBeforeRender = (renderer) => {
          renderer.localClippingEnabled = true;
          if (haus.zustand === "aufbau") haus.schnitt.constant = haus.objekt.position.y + Math.max(0.3, haus.aufbau) * (haus.hoehe + 0.6);
        };
      }
    }
    const mat = haus.klonMat;
    const rußig = haus.zustand === "zerstoert" ? 1 : Math.min(1, haus.russ + (1 - haus.gesundheit) * 0.35);
    const d = 1 - 0.7 * rußig;
    // Alex 11.12.: nass = dunkler, leicht bläulich, glänzend (trocknet in 45 s ab)
    const n = haus.zustand === "zerstoert" ? 0 : Math.min(1, haus.naesse || 0);
    mat.color.setRGB(d * (1 - 0.38 * n), d * (1 - 0.05 * rußig) * (1 - 0.32 * n), d * (1 - 0.09 * rußig) * (1 - 0.18 * n));
    if (haus.rauheitOriginal === undefined) haus.rauheitOriginal = typeof mat.roughness === "number" ? mat.roughness : null;
    if (haus.rauheitOriginal !== null) mat.roughness = haus.rauheitOriginal * (1 - 0.6 * n);
    haus.objekt.scale.y = 1;

    // Ruine
    const zerstoert = haus.zustand === "zerstoert";
    if (zerstoert && !haus.ruine) {
      haus.ruine = baueRuine(haus.ruinenGeo ? haus.ruinenGeo() : haus.mesh.geometry, haus.originalMat, {
        breite: haus.kasten ? haus.kasten.hb * 2 : haus.groesse, tiefe: haus.kasten ? haus.kasten.ht * 2 : haus.groesse * 0.8,
        hoehe: haus.hoehe, zufall: () => zufall.naechste() });
      haus.objekt.add(haus.ruine.gruppe);
      // Glut flackert jedes Bild (glimmst zählt brennen.js herunter)
      haus.ruine.gruppe.children[0].onBeforeRender = () => haus.ruine.setzeGlut(haus.glimmst ?? 0, (performance.now() - ZEIT0) / 1000);
    }
    if (haus.ruine) haus.ruine.gruppe.visible = zerstoert;
    (haus.sicht || haus.mesh).visible = !zerstoert;

    // Wiederaufbau: Gerüst + nachwachsendes Haus
    const aufbau = haus.zustand === "aufbau";
    if (aufbau && !haus.geruest) { haus.geruest = baueGerüst(haus); haus.objekt.add(haus.geruest); }
    if (haus.geruest) haus.geruest.visible = aufbau;
    if (aufbau !== !!haus._schnittAn) {          // Shader nur beim Umschalten neu (Schnittebene an/aus)
      haus._schnittAn = aufbau;
      mat.clippingPlanes = aufbau ? [haus.schnitt] : null;
      mat.needsUpdate = true;
    }
    if (aufbau) { mat.color.setRGB(1, 0.97, 0.92); haus.schnitt.constant = haus.objekt.position.y + Math.max(0.3, haus.aufbau) * (haus.hoehe + 0.6); }
  }

  // Stadtzustand: Prozentsatz = Mittel der Gesundheit der brennbaren Häuser
  // (Mauer/Tor/Turm zählen NICHT); dazu die Anzahlen je Zustand.
  function zustandsUebersicht() {
    let heil = 0, brennend = 0, zerstoert = 0, aufbau = 0, n = 0, ges = 0;
    for (const h of haeuser) {
      if (!h.brennbar) continue;
      n++;
      ges += h.gesundheit;
      if (h.zustand === "heil") heil++;
      else if (h.zustand === "brennt") brennend++;
      else if (h.zustand === "zerstoert") zerstoert++;
      else if (h.zustand === "aufbau") aufbau++;
    }
    return {
      haeuser: haeuser.length, heil, brennend, zerstoert, aufbau,
      zustandProzent: n ? Math.round((ges / n) * 100) : 100,
    };
  }

  // Runde zurücksetzen (Modus „Nochmal“) – Brand-/Wiederaufbau-Zustände
  function zuruecksetzen() {
    for (const h of haeuser) {
      if (!h.brennbar) continue;
      h.zustand = "heil"; h.feuer = 0; h.gesundheit = 1;
      h.russ = 0; h.aufbau = 0; h.glimmst = 0;
      setzeHausBild(h);
    }
  }

  // Claude 19.12.: Wohnhäuser, Kirche und Rathaus von McUles (bauwerke.js) – nur die Zeichnung; Standort, Grundriss,
  // Höhe und alle Regeln bleiben die oben gebauten. Ohne Browser (Server, Messungen) geschieht hier nichts.
  const bauwerke = setzeBauwerke({ haeuser, markt, hohen });

  // Claude 12.12.: Zierwerk (Marktstände, Gärten, Fässer, Karren) – nur Optik, eigener Zufall
  const zierde = baueStadtZierde({ gruppe, hohen, haeuser, markt, aufWeg, mauerRadius: MAUER_RADIUS });

  return { haeuser, gruppe, kollidiert, zustandsUebersicht, markt, brunnen,
    setzeHausBild, zuruecksetzen, bauwerke, zierde, aufWeg };
}