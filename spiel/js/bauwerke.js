// bauwerke.js – Wohnhäuser, Kirche und Rathaus von McUles (Claude 19.12.2026; Alex: „Ich darf die Häuser nutzen“).
// Die Formen stammen aus seiner Drachenwacht-Fassung und werden hier mit seiner Erlaubnis verwendet
// (modelle/bauwerke/LIZENZ-mcules.txt). Die Datei bauwerke.glb.gz enthält je Bauwerk eine Nah- und eine Fernfassung,
// aber keine Oberflächenbilder: Putz, Holz, Stein, Ziegel, Schiefer, Stroh und Backstein kommen von Poly Haven (CC0),
// die Fensterscheiben sind hier gezeichnet.
//
// REIN GEZEICHNET: Standort, Grundriss (haus.kasten), Höhe (haus.hoehe) und alle Regeln bleiben die der Stadt
// (stadt.js). Jedes Bauwerk wird auf den Kasten seines Hauses eingepasst; ohne Browser (Server, Messungen) und wenn
// die Datei nicht lädt, bleiben die bisherigen Häuser aus Bauteilen (haeuser.js) – die Stadt rechnet in jedem Fall
// mit denselben Zahlen.
//   setzeBauwerke({ haeuser, markt, hohen }) → null | { anzahl, rathaus, verteilung, setzeFernAbstand(meter) }

import * as THREE from "three";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
import { RELIEF, RELIEF_GLSL } from "./relief.js";

const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);
const ABGESCHALTET = IM_BROWSER && /[?&]haeuser=alt\b/.test(location.search);   // Vergleich/Notfall: bisherige Häuser

/** Zeichen-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (wie welt.js nurOptik). */
function ohneSpielZufall(fn) {
  const alt = Math.random; let z = 564738;
  Math.random = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296;
  try { return fn(); } finally { Math.random = alt; }
}

// ---------------------------------------------------------------- Oberflächen
// Oberflächenart je Eckpunkt (Reihenfolge wie in der Modelldatei): Grundfarbe (linear), Bildlage, Kacheln je
// Modell-Kachel, Stärke der Feinstruktur, Rauheit
const LAGEN = ["putz", "holz", "stein", "backstein", "ziegel", "schiefer", "stroh"];      // + Lage 7 = Fensterscheibe
const FENSTER_LAGE = 7, LAGEN_ZAHL = 8, LAGEN_GROESSE = 512;
const ARTEN = [
  // Name          Grundfarbe (sRGB)   Lage  Kachel Struktur Rauheit
  ["plaster",      [236, 224, 196],    0,    1.0,   0.75,    1.0],
  ["plaster2",     [226, 196, 150],    0,    1.0,   0.75,    1.0],
  ["timber",       [ 92,  66,  44],    1,    1.6,   0.85,    1.0],
  ["planks",       [118,  88,  58],    1,    1.2,   0.85,    1.0],
  ["stone",        [150, 144, 132],    2,    1.0,   0.9,     1.0],
  ["brick",        [158,  84,  60],    3,    1.3,   0.9,     1.0],
  ["roof",         [170,  78,  48],    4,    1.2,   0.9,     0.95],
  ["slate",        [ 86,  98, 112],    5,    1.3,   0.9,     0.8],
  ["thatch",       [172, 142,  84],    6,    2.4,   0.9,     1.0],
  ["cobble",       [134, 130, 120],    2,    1.4,   0.9,     1.0],
  ["window",       [255, 255, 255],    7,    1.0,   1.0,     0.22],
  ["metal",        [120, 104,  78],    2,    1.0,   0.0,     0.5],
];
const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const uniforms = {
  uBwTex: { value: null },
  uBwMittel: { value: Array.from({ length: LAGEN_ZAHL }, () => new THREE.Vector3(0.5, 0.5, 0.5)) },
  uBwGrund: { value: ARTEN.map(a => new THREE.Vector3(lin(a[1][0]), lin(a[1][1]), lin(a[1][2]))) },
  uBwLage: { value: ARTEN.map(a => new THREE.Vector4(a[2], a[3], a[4], a[5])) },
};

/** Fensterscheibe: dunkles Glas in Bleifassung (Rauten), einzelne Scheiben spiegeln den Himmel etwas heller. */
function zeichneFenster(g, G) {
  g.fillStyle = "#1d2a33"; g.fillRect(0, 0, G, G);
  const n = 4, w = G / n;
  for (let i = -1; i <= n * 2; i++) for (let j = -1; j <= n * 2; j++) {
    if ((i + j) % 2) continue;
    const cx = i * w / 2, cy = j * w / 2, h = ((i * 73 + j * 151) % 7 + 7) % 7;
    g.fillStyle = ["#22323d", "#1b2730", "#2b4150", "#24353f", "#35505f", "#1f2d36", "#2a3d49"][h];
    g.beginPath(); g.moveTo(cx, cy - w / 2); g.lineTo(cx + w / 2, cy); g.lineTo(cx, cy + w / 2); g.lineTo(cx - w / 2, cy); g.closePath(); g.fill();
  }
  const v = g.createLinearGradient(0, 0, G, G);                          // schräger Lichtschein
  v.addColorStop(0, "rgba(150,190,215,0.30)"); v.addColorStop(0.45, "rgba(150,190,215,0.04)"); v.addColorStop(1, "rgba(10,14,18,0.25)");
  g.fillStyle = v; g.fillRect(0, 0, G, G);
  g.strokeStyle = "#101315"; g.lineWidth = G / 64;
  for (let i = -n; i <= n * 2; i++) {
    g.beginPath(); g.moveTo(i * w, 0); g.lineTo(i * w + G, G); g.stroke();
    g.beginPath(); g.moveTo(i * w, 0); g.lineTo(i * w - G, G); g.stroke();
  }
  g.lineWidth = G / 20; g.strokeStyle = "#2a2019"; g.strokeRect(0, 0, G, G);          // Rahmen
}

/** Alle Oberflächenbilder in EINE Bildstapel-Textur (ein Abruf je Bildpunkt statt acht Texturen). Bis die Bilder da
 *  sind, steht ein einfarbiger Stapel an ihrer Stelle: geteilt durch seine Mittelfarbe ergibt das 1 = keine Wirkung. */
function ladeOberflaechen() {
  const platz = new THREE.DataArrayTexture(new Uint8Array(4 * LAGEN_ZAHL).fill(128), 1, 1, LAGEN_ZAHL);
  platz.needsUpdate = true;
  uniforms.uBwTex.value = platz;
  const m0 = Math.pow(128 / 255, 2.2);
  for (const v of uniforms.uBwMittel.value) v.set(m0, m0, m0);
  const G = LAGEN_GROESSE;
  const bild = (name) => new Promise((ok, fehler) => { const b = new Image(); b.onload = () => ok(b); b.onerror = fehler; b.src = new URL(`../texturen/${name}.jpg`, import.meta.url).href; });
  Promise.all(LAGEN.map(bild)).then((bilder) => ohneSpielZufall(() => {
    const daten = new Uint8Array(G * G * 4 * LAGEN_ZAHL);
    const c = document.createElement("canvas"); c.width = c.height = G;
    const g = c.getContext("2d", { willReadFrequently: true });
    const mittel = [];
    for (let i = 0; i < LAGEN_ZAHL; i++) {
      if (i < bilder.length) g.drawImage(bilder[i], 0, 0, G, G); else zeichneFenster(g, G);
      const p = g.getImageData(0, 0, G, G).data;
      daten.set(p, i * G * G * 4);
      const s = [0, 0, 0];
      for (let k = 0; k < p.length; k += 16) for (let ch = 0; ch < 3; ch++) s[ch] += Math.pow(p[k + ch] / 255, 2.2);
      mittel.push(s.map(x => x / (p.length / 16)));
    }
    const t = new THREE.DataArrayTexture(daten, G, G, LAGEN_ZAHL);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    t.needsUpdate = true;
    uniforms.uBwTex.value = t; platz.dispose();
    mittel.forEach((m, i) => uniforms.uBwMittel.value[i].set(m[0], m[1], m[2]));
  })).catch(() => { /* Bilder fehlen: die Bauwerke bleiben einfarbig (Grundfarbe × Farbton des Bauteils) */ });
}

/** Licht hinter den Fenstern (0 = Tag, um 0,5 = Abend, 1 und mehr = Nacht); setzt stadtleben.js nach der Tageszeit. */
export const FENSTERLICHT = { value: 0 };
let material = null;
function bauwerkMaterial() {
  if (material) return material;
  material = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms); shader.uniforms.uFensterLicht = FENSTERLICHT; shader.uniforms.uRelief = RELIEF.uRelief; shader.uniforms.uRBau = RELIEF.uRBau;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec4 aBwFarbe;
        varying vec3 vBwFarbe; varying float vBwArt; varying vec2 vBwUv; varying vec3 vBwOrt; varying float vBwHaus;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {
          float bwCode = floor(aBwFarbe.a * 255.0 + 0.5);
          vBwArt = floor(bwCode / 8.0);
          vBwUv = uv; vBwOrt = position; vBwHaus = fract(sin(dot(vec2(modelMatrix[3].x, modelMatrix[3].z), vec2(12.9898, 78.233))) * 43758.5453);
          vBwFarbe = aBwFarbe.rgb;
          // je Haus ein etwas anderer Putzton (aus dem Standort, bleibt also bei jedem Bild gleich)
          if (vBwArt < 1.5) {
            vec2 ort = vec2(modelMatrix[3].x, modelMatrix[3].z);
            vBwFarbe *= vec3(1.0) + 0.13 * cos(dot(ort, vec2(0.371, 0.213)) + vec3(0.0, 1.3, 2.9)) - vec3(0.02, 0.04, 0.09);
          }
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform highp sampler2DArray uBwTex; uniform highp sampler2DArray uRBau;${RELIEF_GLSL}
        uniform vec3 uBwMittel[${LAGEN_ZAHL}]; uniform vec3 uBwGrund[${ARTEN.length}]; uniform vec4 uBwLage[${ARTEN.length}];
        varying vec3 vBwFarbe; varying float vBwArt; varying vec2 vBwUv; varying vec3 vBwOrt; varying float vBwHaus; uniform float uFensterLicht;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        int bwArt = int(clamp(floor(vBwArt + 0.5), 0.0, 11.0));
        vec4 bwL = uBwLage[bwArt]; vec3 bwT;
        {
          int bwLage = int(bwL.x + 0.5);
          bwT = pow(texture(uBwTex, vec3(vBwUv * bwL.y, bwL.x)).rgb, vec3(2.2));
          vec3 bwF = uBwGrund[bwArt] * vBwFarbe * 1.5 * mix(vec3(1.0), bwT / uBwMittel[bwLage], bwL.z);
          if (bwLage == ${FENSTER_LAGE}) bwF = bwT * (0.55 + 1.6 * vBwFarbe);
          diffuseColor.rgb *= bwF;
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor *= bwL.w;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        if (uRelief > 0.0) {   // Claude 23.12.: Ziegelkanten, Balken, Fugen (relief.js)
          vec3 rB = texture(uRBau, vec3(vBwUv * bwL.y, bwL.x)).rgb; float rN = (1.0 - smoothstep(70.0, 260.0, length(vViewPosition))) * uRelief * (bwL.x > 6.5 ? 0.0 : 1.0);
          normal = reliefNormale(normal, -vViewPosition, vBwUv, (rB.xy * 2.0 - 1.0) * faceDirection * 1.35 * rN); diffuseColor.rgb *= mix(1.0, 0.62 + 0.66 * rB.b, rN * 0.7 * step(0.5, bwL.x));
        }`)
      // Licht in den Fenstern: je Fenster (Zelle von 1,4 m am Haus) an oder aus, flackert leicht wie Kerzen; verrußte Häuser bleiben dunkel
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (int(bwL.x + 0.5) == ${FENSTER_LAGE} && uFensterLicht > 0.0) {
          vec3 bwZ = floor(vBwOrt / vec3(1.4, 2.4, 1.4)); float bwH = fract(sin(dot(bwZ, vec3(12.9898, 78.233, 37.719)) + vBwHaus * 91.7) * 43758.5453);
          float bwAn = step(1.0 - clamp(0.34 + 0.38 * uFensterLicht, 0.0, 0.85), bwH), bwHeil = smoothstep(0.45, 0.85, diffuse.r);
          totalEmissiveRadiance += mix(vec3(1.0, 0.40, 0.10), vec3(1.0, 0.60, 0.24), fract(bwH * 7.0)) * bwAn * bwHeil * uFensterLicht * (0.35 + 2.4 * bwT.g);
        }`);
  };
  material.customProgramCacheKey = () => "bauwerke-3";
  return material;
}

// ---------------------------------------------------------------- Modelle laden (einmal je Seite)
let modelle = null;       // name → { nah, fern, ex, ez, h, mx, mz, turmVorn }
if (IM_BROWSER && !ABGESCHALTET) {
  try {
    // Die Datei liegt gepackt vor (gzip: 2,3 statt 5,6 MB) und wird hier entpackt – unabhängig davon, ob der Server
    // Modelldateien komprimiert. Liefert ein Server sie schon entpackt aus (Kennung „glTF“ am Anfang), bleibt sie so.
    const antwort = await fetch(new URL("../modelle/bauwerke/bauwerke.glb.gz", import.meta.url).href);
    if (!antwort.ok) throw new Error("bauwerke.glb.gz: " + antwort.status);
    let daten = await antwort.arrayBuffer();
    const kopf = new Uint8Array(daten, 0, 2);
    if (kopf[0] === 0x1f && kopf[1] === 0x8b) daten = await new Response(new Blob([daten]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const g = await new GLTFLoader().parseAsync(daten, "");
    const roh = {};
    g.scene.traverse((o) => { if (o.isMesh) roh[o.name] = o.geometry; });
    /** Modelldaten (ganze Millimeter, gepackt) in gewöhnliche Angaben in Metern umsetzen */
    const bereite = (q) => {
      const p = q.getAttribute("position"), n = q.getAttribute("normal"), u = q.getAttribute("uv"), f = q.getAttribute("_farbe");
      const anzahl = p.count, pos = new Float32Array(anzahl * 3), nor = new Int8Array(anzahl * 3), uv = new Float32Array(anzahl * 2), farbe = new Uint8Array(anzahl * 4);
      for (let i = 0; i < anzahl; i++) {
        pos[i * 3] = p.getX(i) / 1000; pos[i * 3 + 1] = p.getY(i) / 1000; pos[i * 3 + 2] = p.getZ(i) / 1000;
        nor[i * 3] = Math.round(n.getX(i) * 127); nor[i * 3 + 1] = Math.round(n.getY(i) * 127); nor[i * 3 + 2] = Math.round(n.getZ(i) * 127);
        uv[i * 2] = u.getX(i) / 2048; uv[i * 2 + 1] = u.getY(i) / 2048;
        farbe[i * 4] = Math.round(f.getX(i) * 255); farbe[i * 4 + 1] = Math.round(f.getY(i) * 255); farbe[i * 4 + 2] = Math.round(f.getZ(i) * 255); farbe[i * 4 + 3] = Math.round(f.getW(i) * 255);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3, true));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setAttribute("aBwFarbe", new THREE.BufferAttribute(farbe, 4, true));
      geo.setIndex(q.index);
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      return geo;
    };
    const fertig = {};
    const namen = []; for (let i = 0; i < 8; i++) namen.push("house_" + i); namen.push("church", "townhall");
    for (const name of namen) {
      if (!roh[name] || !roh[name + "_lod"]) throw new Error("Bauwerk fehlt in der Datei: " + name);
      const nah = bereite(roh[name]), fern = bereite(roh[name + "_lod"]), k = fern.boundingBox;
      // „Körper“ = Kasten der Fernfassung (Wände und Dach ohne Anbauten wie Vordach oder Treppe)
      const m = { nah, fern, ex: k.max.x - k.min.x, ez: k.max.z - k.min.z, h: k.max.y, mx: (k.max.x + k.min.x) / 2, mz: (k.max.z + k.min.z) / 2, turmVorn: true };
      // Wo steht der höchste Teil (Kirchturm)? Mittlere Z-Lage der Eckpunkte im obersten Fünftel
      const p = fern.getAttribute("position"); let sz = 0, sn = 0;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > m.h * 0.8) { sz += p.getZ(i); sn++; }
      m.turmVorn = sn ? sz / sn >= m.mz : true;
      fertig[name] = m;
    }
    modelle = fertig;
    ladeOberflaechen();
  } catch (e) {
    console.warn("Bauwerke nicht geladen – es bleiben die bisherigen Häuser:", e);
    modelle = null;
  }
}
export function bauwerkeBereit() { return !!modelle; }

// ---------------------------------------------------------------- Einpassen
/** Bestes Maß eines Modells für einen Kasten B × T × H. „luft“ = wie weit das Gezeichnete vom gerechneten Kasten
 *  abweichen darf (Faktoren von–bis je Richtung). Ergebnis: Verzerrung v (1 = maßstäblich) und Maßstäbe je Hausachse. */
function passe(m, B, T, H, luft, drehenErlaubt = true) {
  let best = null;
  for (const dreh of drehenErlaubt ? [0, 1] : [0]) {
    const ex = dreh ? m.ez : m.ex, ez = dreh ? m.ex : m.ez;
    const b = [[luft.b[0] * B / ex, luft.b[1] * B / ex], [luft.t[0] * T / ez, luft.t[1] * T / ez], [luft.h[0] * H / m.h, luft.h[1] * H / m.h]];
    const lo = Math.max(b[0][0], b[1][0], b[2][0]), hi = Math.min(b[0][1], b[1][1], b[2][1]);
    const s = lo <= hi ? (lo + hi) / 2 : Math.sqrt(lo * hi);
    const [sx, sz, sy] = b.map(([u, o]) => Math.min(o, Math.max(u, s)));
    const v = Math.max(sx, sy, sz) / Math.min(sx, sy, sz) * (dreh ? 1.03 : 1);   // ungedreht (Tür zum Markt) leicht bevorzugt
    if (!best || v < best.v) best = { v, dreh, sx, sy, sz };
  }
  return best;
}
const LUFT_HAUS = { b: [0.94, 1.10], t: [0.94, 1.12], h: [0.92, 1.20] };
const LUFT_RATHAUS = { b: [0.96, 1.14], t: [0.96, 1.18], h: [1.0, 1.45] };       // Dachreiter darf über die gerechnete Höhe ragen
const LUFT_KIRCHE = { b: [0.96, 1.24], t: [0.94, 1.06], h: [0.94, 1.10] };

let schattenMat = null, schattenEinfach = false; const schattenPaare = [];
function schattenMaterial() { return schattenMat ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }); }
let fernAbstand = 230;   // ab dieser Entfernung (Meter) wird die einfache Fernfassung gezeichnet; gilt auch für neue Welten

/** Ein Haus der Stadt mit einem Bauwerk bekleiden: bisheriges Netz heraus, Nah-/Fernfassung hinein. */
function bekleide(haus, name, p, viertel, hohen) {
  const m = modelle[name], mat = bauwerkMaterial();
  const winkel = viertel * Math.PI / 2;
  const lod = new THREE.LOD();
  const netze = [m.nah, m.fern].map((geo) => {
    const netz = new THREE.Mesh(geo, mat);
    netz.castShadow = true; netz.receiveShadow = true;
    netz.rotation.y = winkel;
    // Körpermitte auf die Hausmitte; ein wenig eingegraben (Hang)
    const c = Math.cos(winkel), s = Math.sin(winkel);
    netz.position.set(-(m.mx * c + m.mz * s), -0.3, -(-m.mx * s + m.mz * c));
    return netz;
  });
  lod.addLevel(netze[0], 0); lod.addLevel(netze[1], fernAbstand);
  lod.scale.set(p.sx, p.sy, p.sz);
  if (!m.nah.boundingBox) m.nah.computeBoundingBox(); haus.bildHoehe = p.sy * (m.nah.boundingBox.max.y - 0.3);      // für die Schnittebene beim Wiederaufbau (stadt.js)
  // Claude 23.12.: Auf „Mittel“ und „Niedrig“ wirft immer die Fernfassung den Schatten (200–700 statt bis zu 15 000 Dreiecke) – als unsichtbares drittes Netz neben der Nahfassung
  const werfer = new THREE.Mesh(m.fern, schattenMaterial()); werfer.castShadow = true; werfer.visible = false; werfer.rotation.copy(netze[0].rotation); werfer.position.copy(netze[0].position); netze[0].userData.werfer = werfer; netze[0].add(werfer); werfer.matrixAutoUpdate = false; werfer.matrix.identity(); schattenPaare.push([netze[0], werfer, haus]); if (schattenEinfach) { netze[0].castShadow = false; werfer.visible = true; }
  haus.schattenStellen = () => { const e = schattenEinfach && haus.zustand !== "aufbau"; netze[0].castShadow = !e; werfer.visible = e; };      // das Ersatznetz kennt die Schnittebene des Wiederaufbaus nicht
  // Am Hang stünde die talseitige Kante in der Luft: so weit absenken, dass die tiefste Ecke des Grundrisses aufsitzt
  // (höchstens 1,5 m; bergseitig verschwindet der Sockel dann etwas im Boden). Nur die Zeichnung – haus.position bleibt.
  if (hohen && haus.kasten) {
    const c = Math.cos(haus.rotationY), s = Math.sin(haus.rotationY);
    let tief = Infinity;
    for (const [ex, ez] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const lx = ex * haus.kasten.hb * 1.05, lz = ez * haus.kasten.ht * 1.05;
      tief = Math.min(tief, hohen.hill(haus.position.x + lx * c + lz * s, haus.position.z - lx * s + lz * c));
    }
    lod.position.y = Math.max(-1.5, Math.min(0, tief - haus.position.y));
  }
  haus.objekt.remove(haus.mesh);
  haus.mesh.geometry.dispose();
  haus.objekt.add(lod);
  haus.mesh = netze[0];
  haus.teile = netze;                 // alle Netze, die Ruß, Nässe und die Schnittebene des Wiederaufbaus bekommen
  haus.sicht = lod;                   // wird als Ganzes aus-/eingeblendet (Ruine)
  haus.bauwerk = name; haus.dach = dachArt(m);
  let rGeo = null; haus.ruinenGeo = () => rGeo ??= ruinenGeometrie(m.fern, netze[1], lod);
  return lod;
}

/** Womit das Dach gedeckt ist (die meisten Dachpunkte zählen): "ziegel" | "schiefer" | "stroh" – für fliegende Ziegel (sturzbild.js) und Einstürze */
function dachArt(m) {
  if (m.dach) return m.dach; const f = m.fern.getAttribute("aBwFarbe"), z = [0, 0, 0]; for (let i = 0; i < f.count; i++) { const a = Math.floor(Math.round(f.getW(i) * 255) / 8) - 6; if (a >= 0 && a < 3) z[a]++; }
  return m.dach = ["ziegel", "schiefer", "stroh"][z.indexOf(Math.max(...z))];
}

/** Geometrie für die Ruine (ruine.js): Fernfassung in Hausmaßen, nicht indiziert, mit Farben der Oberflächen. */
function ruinenGeometrie(geo, netz, lod) {
  netz.updateMatrix(); lod.updateMatrix();
  const M = new THREE.Matrix4().multiplyMatrices(lod.matrix, netz.matrix);
  const N = new THREE.Matrix3().getNormalMatrix(M);
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), f = geo.getAttribute("aBwFarbe"), idx = geo.index;
  const anzahl = idx.count, pos = new Float32Array(anzahl * 3), nor = new Float32Array(anzahl * 3), farbe = new Float32Array(anzahl * 3), uv = new Float32Array(anzahl * 2);
  const v = new THREE.Vector3(), grund = uniforms.uBwGrund.value;
  for (let i = 0; i < anzahl; i++) {
    const k = idx.getX(i);
    v.fromBufferAttribute(p, k).applyMatrix4(M); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    v.fromBufferAttribute(n, k).applyMatrix3(N).normalize(); nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z;
    const art = Math.min(ARTEN.length - 1, Math.floor(Math.round(f.getW(k) * 255) / 8)), gr = grund[art];
    farbe[i * 3] = gr.x * f.getX(k) * 1.5; farbe[i * 3 + 1] = gr.y * f.getY(k) * 1.5; farbe[i * 3 + 2] = gr.z * f.getZ(k) * 1.5;
  }
  const aus = new THREE.BufferGeometry();
  aus.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  aus.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  aus.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  aus.setAttribute("color", new THREE.BufferAttribute(farbe, 3));
  return aus;
}

/** Alle brennbaren Häuser der Stadt mit den Bauwerken bekleiden. Wählt je Haus das Modell, das mit der geringsten
 *  Verzerrung auf Grundriss und Höhe passt (bei fast gleich guten entscheidet die Hausnummer – Abwechslung, aber in
 *  jeder Runde derselben Welt gleich); das Rathaus bekommt das größte Haus, auf das es passt (bei Gleichstand das
 *  marktnächste). Verbraucht keine Zufallszahlen des Spiels. */
export function setzeBauwerke({ haeuser, markt, hohen }) {
  schattenPaare.length = 0;      // neue Stadt: Häuser der vorigen Welt loslassen (hielt sonst je Mehrspieler-Runde ~65 MB fest, 24.12.)
  if (!modelle) return null;
  return ohneSpielZufall(() => {
    const lods = [];
    const info = { anzahl: 0, rathaus: null, verteilung: {}, groessteVerzerrung: 0,
      /** Entfernung, ab der die Fernfassung gezeichnet wird (Grafikstufe) */
      setzeSchattenEinfach(an) { schattenEinfach = !!an; for (const [, , h] of schattenPaare) h.schattenStellen(); },
      setzeFernAbstand(meter) { fernAbstand = meter; for (const l of lods) l.levels[1].distance = meter; } };
    const zaehle = (haus, name, p) => { lods.push(haus.sicht); info.anzahl++; info.verteilung[name] = (info.verteilung[name] || 0) + 1; info.groessteVerzerrung = Math.max(info.groessteVerzerrung, p.v); haus.bauwerkPassung = p; };
    const masse = (h) => [h.kasten.hb * 2, h.kasten.ht * 2, h.hoehe];
    const wohn = haeuser.filter(h => h.brennbar && h.art !== "kirche" && h.kasten && h.mesh && h.mesh.isMesh);

    // ---- Rathaus
    // das größte Haus, auf das es ohne starke Verzerrung passt; bei gleicher Größe das marktnächste
    let rat = null;
    for (const h of wohn) {
      const p = passe(modelle.townhall, ...masse(h), LUFT_RATHAUS, false);
      const d = Math.hypot(h.position.x - markt.x, h.position.z - markt.z);
      const rang = (p.v <= 1.25 ? 1000 : 0) + h.kasten.hb * h.kasten.ht * 4 + h.hoehe * 2 - d * 0.02;
      if (!rat || rang > rat.rang) rat = { h, p, d, rang };
    }
    if (rat) { bekleide(rat.h, "townhall", rat.p, 0, hohen); zaehle(rat.h, "townhall", rat.p); info.rathaus = rat.h.id; }

    // ---- Wohnhäuser
    for (const h of wohn) {
      if (rat && h === rat.h) continue;
      const alle = [];
      for (let i = 0; i < 8; i++) alle.push({ name: "house_" + i, p: passe(modelle["house_" + i], ...masse(h), LUFT_HAUS) });
      alle.sort((a, b) => a.p.v - b.p.v);
      const gut = alle.filter(a => a.p.v <= alle[0].p.v + 0.07);
      const streu = (Math.imul(h.id + 11, 2654435761) >>> 0);
      const w = gut[streu % gut.length];
      bekleide(h, w.name, w.p, w.p.dreh ? ((streu >>> 8) % 2 ? 1 : -1) : 0, hohen);
      zaehle(h, w.name, w.p);
    }

    // ---- Kirche: Turm zum Markt (unsere Kirche hat den Turm an +Z)
    for (const h of haeuser) {
      if (h.art !== "kirche" || !h.kasten || !h.mesh || !h.mesh.isMesh) continue;
      const p = passe(modelle.church, ...masse(h), LUFT_KIRCHE, false);
      bekleide(h, "church", p, modelle.church.turmVorn ? 0 : 2, hohen);
      zaehle(h, "church", p);
    }
    return info;
  });
}
