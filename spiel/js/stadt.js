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

/** Breschen in der Stadtmauer (bruchlandung.js): Ort am Boden, w = halbe Breite (0 = keine). Nur gezeichnet, die Mauer selbst bleibt stehen. */
export const BRESCHEN = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0));
function brichMauer(material) {
  const vor = material.onBeforeCompile; material.side = THREE.DoubleSide;
  material.onBeforeCompile = (s) => { vor(s); s.uniforms.uBreschen = { value: BRESCHEN };
    // ausgebrochen wird in ganzen Quadern, unten bleibt ein Schuttrest stehen; innen ist es dunkel
    s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform vec4 uBreschen[4];\nvoid main() {").replace("#include <map_fragment>", `#include <map_fragment>
  for (int i = 0; i < 4; i++) { vec4 b = uBreschen[i]; if (b.w <= 0.0) continue; vec3 d = vBauPos - b.xyz; if (dot(d.xz, d.xz) > 90.0) continue; vec3 q = floor(vBauPos / vec3(0.95, 0.62, 0.95)); float h = fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453), g = fract(sin(dot(floor(vBauPos / 2.3), vec3(12.9, 78.2, 37.7))) * 43758.5453);
    float halb = b.w * (0.62 + 0.055 * max(d.y, 0.0)) * (0.86 + 0.10 * h + 0.26 * g); if (length(d.xz) < halb && d.y > (0.35 + 1.3 * h * g) + 0.05 * dot(d.xz, d.xz) * h) discard; }
  if (!gl_FrontFacing) diffuseColor.rgb *= 0.34;`); };
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => ""; material.customProgramCacheKey = () => key() + "-bresche";
}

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
    const datensatz = { dach,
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
    texturiereBau(mauerMat, "mauer"); brichMauer(mauerMat);   // Claude 19.12.: Quadermauerwerk als Feinstruktur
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
    // Claude 24.12. (Leistung): Türme und Tore stehen fest – gezeichnet wird je Material EIN Netz statt je Turm vier (rund 40 Zeichenaufrufe weniger, im Schattenbild noch einmal so viele).
    // Die einzelnen Modelle bleiben als Datensatz (haus.mesh), hängen aber nicht mehr in der Szene. Nur im Browser.
    if (typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node)) {
      const nach = new Map(); for (const h of haeuser) { if (h.art !== "turm" && h.art !== "tor") continue; h.objekt.updateMatrixWorld(true); h.mesh.traverse(o => { if (!o.isMesh) return; const g = new THREE.BufferGeometry(), q = o.geometry;
          for (const n of ["position", "normal", "uv"]) { const v = q.attributes[n]; if (!v) continue; const f = new Float32Array(v.count * v.itemSize); for (let i = 0; i < v.count; i++) for (let c = 0; c < v.itemSize; c++) f[i * v.itemSize + c] = v.getComponent(i, c); g.setAttribute(n, new THREE.BufferAttribute(f, v.itemSize)); }
          g.setIndex(q.index ? Array.from(q.index.array) : Array.from({ length: q.attributes.position.count }, (_, i) => i)); g.applyMatrix4(o.matrixWorld); if (!nach.has(o.material)) nach.set(o.material, []); nach.get(o.material).push(g); }); h.objekt.remove(h.mesh); }
      for (const [m, teile] of nach) { const netz = new THREE.Mesh(mergeGeometries(teile), m); netz.name = "tuerme-tore"; netz.castShadow = netz.receiveShadow = true; netz.matrixAutoUpdate = false; gruppe.add(netz); }
    }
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
  // Claude 23.12.: Raster statt aller 142 Bauten je Abfrage; je Zelle in der Reihenfolge von `haeuser` – gleiches Ergebnis
  const KR = 32; let kRaster = null, kZahl = -1;
  function kZellen() { kRaster = new Map(); kZahl = haeuser.length; for (const h of haeuser) { const R = h.halbmesser + 30.01; for (let i = Math.floor((h.position.x - R) / KR); i <= Math.floor((h.position.x + R) / KR); i++) for (let j = Math.floor((h.position.z - R) / KR); j <= Math.floor((h.position.z + R) / KR); j++) { const k = i * 65536 + j; let l = kRaster.get(k); if (!l) kRaster.set(k, l = []); l.push(h); } } }
  function kollidiert(p) {
    if (kZahl !== haeuser.length) kZellen();
    const liste = kRaster.get(Math.floor(p.x / KR) * 65536 + Math.floor(p.z / KR)); if (!liste) return null;
    for (const h of liste) {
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
  /** Höhe, bis zu der ein Rohbau gezeichnet wird – nach der gezeichneten Höhe (die Modelle sind bis 1,45-fach so hoch wie das gespielte Haus: die Dachspitze sprang am Ende ins Bild, 24.12.) */
  const schnittHoehe = (haus) => Math.max(0.3, haus.zustand === "brennt" ? haus.bauRest || 0 : haus.aufbau) * (Math.max(haus.hoehe, haus.bildHoehe || 0) + 0.6);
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
          if (haus._schnittAn) haus.schnitt.constant = haus.objekt.position.y + schnittHoehe(haus);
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
        hoehe: haus.hoehe, zufall: () => zufall.naechste(),
        boden: (x, z) => { const c = Math.cos(haus.rotationY), s = Math.sin(haus.rotationY); return hohen.hill(haus.position.x + x * c + z * s, haus.position.z - x * s + z * c) - haus.objekt.position.y; } });      // Geländehöhe im Maß des Hauses
      haus.objekt.add(haus.ruine.gruppe);
      // Glut flackert jedes Bild (glimmst zählt brennen.js herunter)
      haus.ruine.gruppe.children[0].onBeforeRender = () => haus.ruine.setzeGlut(haus.glimmst ?? 0, (performance.now() - ZEIT0) / 1000);
    }
    if (haus.ruine) haus.ruine.gruppe.visible = zerstoert;
    (haus.sicht || haus.mesh).visible = !zerstoert;

    // Wiederaufbau: Gerüst + nachwachsendes Haus
    const aufbau = haus.zustand === "aufbau" || (haus.zustand === "brennt" && haus.bauRest !== undefined);      // ein brennender Rohbau bleibt ein Rohbau
    if (aufbau && !haus.geruest) { haus.geruest = baueGerüst(haus); haus.objekt.add(haus.geruest); }
    if (haus.geruest) haus.geruest.visible = aufbau;
    if (aufbau !== !!haus._schnittAn) {          // Shader nur beim Umschalten neu (Schnittebene an/aus)
      haus._schnittAn = aufbau; if (haus.schattenStellen) haus.schattenStellen();
      mat.clippingPlanes = aufbau ? [haus.schnitt] : null;
      mat.needsUpdate = true;
    }
    if (aufbau) { if (haus.zustand === "aufbau") mat.color.setRGB(1, 0.97, 0.92); haus.schnitt.constant = haus.objekt.position.y + schnittHoehe(haus); }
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