// landschaft.js – reine Zierde der Landschaft (Claude 19.12.2026, Alex: „mehr Grafik-Details, Reflektionen“ – und:
// „nichts ändern, was die Balance ändern würde“). Nichts hier hat eine Kollision oder wirkt auf das Spiel:
//   * Ufer-Textur: gezeichnete Wassertiefe rund um den See (für Farbe, Schaum und Durchsicht des Wassers)
//   * ferne Gipfel im Dunst hinter dem Bergkranz
//   * Schilf und Ufersteine entlang der gezeichneten Uferlinie
//   * Spiegelung der Landschaft im See (nur bei hoher Grafikstufe und in Seenähe)
// Alles wird in welt.js innerhalb von nurOptik() angelegt (verbraucht keine Zufallszahlen des Spiels).

import * as THREE from "three";
import { RELIEF, RELIEF_GLSL } from "./relief.js";

/** Eigener kleiner Zufall (unabhängig vom Welt-Zufall). */
function eigenerZufall(start) {
  let z = start >>> 0;
  return () => { z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Bodentexturen (Poly Haven, CC0: „Leafy Grass“, „Rock Face 03“, „Sand 01“; je 1024 px, zusammen ~730 KB). Sie werden je
 *  Seite EINMAL geladen und von allen Welten geteilt (nie freigeben). Bis sie da sind – und ohne Browser (Server,
 *  Messungen) – steht an ihrer Stelle ein einfarbiger Punkt in der Mittelfarbe: der Shader teilt durch die Mittelfarbe,
 *  das ergibt genau 1, also keine Wirkung. So bleibt die Farbgebung des Geländes unsere eigene; die Textur bringt nur
 *  die Feinstruktur (Halme, Risse, Körner). */
const TEX_MITTEL = { gras: [150, 131, 88], fels: [131, 105, 80], sand: [164, 149, 110] };   // sRGB-Mittel der Bilder
// Stufe 3 (19.12.): Oberflächen der Bauten – „Clay Roof Tiles 02“, „White Rough Plaster“, „Medieval Blocks 03“ (Poly Haven, CC0)
const BAU_MITTEL = { ziegel: [145, 79, 42], putz: [183, 182, 174], stein: [118, 105, 87] };
/** Zeichen-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (wie welt.js nurOptik – hier eigene Fassung,
 *  weil welt.js dieses Modul einbindet und nicht umgekehrt). */
function ohneSpielZufall(fn) {
  const alt = Math.random; let z = 918273;
  Math.random = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296;
  try { return fn(); } finally { Math.random = alt; }
}
let bodenTex = null, bauTex = null;
export function bodenTexturen() { return bodenTex || (bodenTex = ohneSpielZufall(() => ladeTexturen(TEX_MITTEL))); }
export function bauTexturen() { return bauTex || (bauTex = ohneSpielZufall(() => ladeTexturen(BAU_MITTEL))); }
function ladeTexturen(mittel) {
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const bodenTex = {};
  for (const [name, m] of Object.entries(mittel)) {
    const punkt = new THREE.DataTexture(new Uint8Array([m[0], m[1], m[2], 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    punkt.colorSpace = THREE.SRGBColorSpace; punkt.needsUpdate = true;
    const u = { value: punkt };
    bodenTex["uTex" + name[0].toUpperCase() + name.slice(1)] = u;
    bodenTex["uMittel" + name[0].toUpperCase() + name.slice(1)] = { value: new THREE.Vector3(lin(m[0]), lin(m[1]), lin(m[2])) };
    if (typeof document !== "undefined") {
      new THREE.TextureLoader().load(`texturen/${name}.jpg`, (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
        u.value = t; punkt.dispose();
      }, undefined, () => { /* nicht geladen: der Punkt bleibt, das Gelände sieht aus wie ohne Texturen */ });
    }
  }
  return bodenTex;
}

/** Oberfläche eines Bau-Materials mit echter Struktur versehen (nur Zeichnung): Dachziegel, Putz, Mauerwerk.
 *  Die Textur wird je Fläche in Weltmaßen aufgelegt (waagerecht entlang der Wand bzw. des Firsts, senkrecht bzw. die
 *  Dachschräge hinunter) und – wie beim Gelände – durch ihre Mittelfarbe geteilt: Farben, Ruß und Nässe des Materials
 *  bleiben, es kommt nur die Feinstruktur dazu.
 *  art "haus": Material mit dem Kenney-Farbatlas (Dach- und Steinfelder werden an den Atlas-Koordinaten erkannt);
 *  art "mauer": alles Mauerwerk; art "farbe": nach der Farbe (graue Flächen = Mauerwerk, farbige Schrägen = Dach) für
 *  die KayKit-Modelle. Kopien des Materials brauchen dieselbe onBeforeCompile-Funktion (stadt.js). */
export function texturiereBau(material, art = "haus") {
  const u = bauTexturen();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uRelief: RELIEF.uRelief, uRZiegel: RELIEF.uRZiegel, uRPutz: RELIEF.uRPutz, uRStein: RELIEF.uRStein });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBauPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvBauPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vBauPos; vec2 reliefUv; vec3 reliefArt;${RELIEF_GLSL}
        uniform sampler2D uTexZiegel, uTexPutz, uTexStein, uRZiegel, uRPutz, uRStein;
        uniform vec3 uMittelZiegel, uMittelPutz, uMittelStein;`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        {
          vec3 nW = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
          vec3 tW = normalize(cross(nW, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));     // waagerecht in der Fläche
          float schraeg = smoothstep(0.18, 0.45, abs(nW.y));                                // Dachschräge statt Wand
          vec2 uvW = vec2(dot(vBauPos, tW), mix(vBauPos.y, dot(vBauPos, cross(nW, tW)), schraeg));
          ${art === "haus" ? `
          float dachF = step(0.75, vMapUv.y) * step(vMapUv.x, 0.25);
          float steinF = step(0.5, vMapUv.y) * step(vMapUv.y, 0.75) * step(0.125, vMapUv.x) * step(vMapUv.x, 0.25);
          float sonstF = 0.42;` : art === "farbe" ? `
          // fremde Modelle ohne bekannten Atlas (Türme, Tor): Grau = Mauerwerk, farbige Schrägen = Dach, übrige Farbflächen
          // (Holz, Fahnen) bleiben fast unberührt
          float bunt = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float steinF = 1.0 - smoothstep(0.035, 0.12, bunt);
          float dachF = (1.0 - steinF) * schraeg;
          float sonstF = 0.15;` : `
          float dachF = 0.0, steinF = 1.0, sonstF = 0.42;`}
          reliefUv = uvW; reliefArt = vec3(steinF, dachF, sonstF);
          vec3 det = mix(texture2D(uTexPutz, uvW / 3.1).rgb / uMittelPutz, texture2D(uTexStein, uvW / 3.6).rgb / uMittelStein, steinF);
          det = mix(det, texture2D(uTexZiegel, uvW / 2.4).rgb / uMittelZiegel, dachF);
          float nahB = 1.0 - smoothstep(160.0, 420.0, distance(cameraPosition, vBauPos));   // in der Ferne flimmerfrei
          diffuseColor.rgb *= mix(vec3(1.0), det, mix(sonstF, 0.9, max(steinF, dachF)) * (0.35 + 0.65 * nahB));
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        if (uRelief > 0.0) {   // Claude 23.12.: Fugen, Quader und Ziegel mit echtem Relief (relief.js)
          vec3 rP = texture2D(uRPutz, reliefUv / 3.1).rgb, rS = texture2D(uRStein, reliefUv / 3.6).rgb, rZ = texture2D(uRZiegel, reliefUv / 2.4).rgb;
          vec3 rW = mix(mix(rP, rS, reliefArt.x), rZ, reliefArt.y); float rN = (1.0 - smoothstep(90.0, 300.0, distance(cameraPosition, vBauPos))) * uRelief, rK = mix(reliefArt.z, 1.0, max(reliefArt.x, reliefArt.y));
          normal = reliefNormale(normal, -vViewPosition, reliefUv, (rW.xy * 2.0 - 1.0) * 1.5 * rN * rK); diffuseColor.rgb *= mix(1.0, 0.58 + 0.72 * rW.b, rN * rK * 0.75);
        }`);
  };
  material.customProgramCacheKey = () => "bau-" + art;
  material.needsUpdate = true;
  return material;
}

/** Felsbrocken (Höhlen) mit derselben Gesteinsstruktur wie das Gebirge versehen – nur Zeichnung. Für Materialien mit
 *  Eckpunktfarben; die Textur wird von drei Seiten in Weltmaßen aufgelegt und durch ihre Mittelfarbe geteilt. */
export function texturiereFels(material) {
  const u = bodenTexturen();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTexFels = u.uTexFels; shader.uniforms.uMittelFels = u.uMittelFels; shader.uniforms.uRelief = RELIEF.uRelief; shader.uniforms.uRFels = RELIEF.uRFels;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFelsPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvFelsPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFelsPos;\nuniform float uRelief; uniform sampler2D uRFels;\nuniform sampler2D uTexFels;\nuniform vec3 uMittelFels;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          vec3 nF = abs(normalize(cross(dFdx(vFelsPos), dFdy(vFelsPos))));   // Flächennormale (auch bei flacher Schattierung)
          nF /= (nF.x + nF.y + nF.z);
          vec3 nahT = texture2D(uTexFels, vFelsPos.zy / 7.5).rgb * nF.x + texture2D(uTexFels, vFelsPos.xz / 7.5).rgb * nF.y + texture2D(uTexFels, vFelsPos.xy / 7.5).rgb * nF.z;
          vec3 fernT = texture2D(uTexFels, vFelsPos.zy / 31.0 + 0.3).rgb * nF.x + texture2D(uTexFels, vFelsPos.xz / 31.0 + 0.3).rgb * nF.y + texture2D(uTexFels, vFelsPos.xy / 31.0 + 0.3).rgb * nF.z;
          float nahF = 1.0 - smoothstep(50.0, 280.0, distance(cameraPosition, vFelsPos));
          diffuseColor.rgb *= mix(vec3(1.0), mix(fernT, nahT, nahF) / uMittelFels, 0.9);
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        if (uRelief > 0.0) { vec3 nF = abs(normalize(cross(dFdx(vFelsPos), dFdy(vFelsPos)))); nF /= (nF.x + nF.y + nF.z); vec3 a = texture2D(uRFels, vFelsPos.zy / 7.5).rgb, b = texture2D(uRFels, vFelsPos.xz / 7.5).rgb, c = texture2D(uRFels, vFelsPos.xy / 7.5).rgb;
          vec2 na = a.xy * 2.0 - 1.0, nb = b.xy * 2.0 - 1.0, nc = c.xy * 2.0 - 1.0; float rN = (1.0 - smoothstep(60.0, 240.0, distance(cameraPosition, vFelsPos))) * uRelief; vec3 dR = vec3(0.0, na.y, na.x) * nF.x + vec3(nb.x, 0.0, nb.y) * nF.y + vec3(nc.x, nc.y, 0.0) * nF.z;
          normal = normalize(normal + (viewMatrix * vec4(dR * 1.5 * rN, 0.0)).xyz); diffuseColor.rgb *= mix(1.0, 0.58 + 0.76 * dot(vec3(a.b, b.b, c.b), nF), rN * 0.85); }`);
  };
  material.customProgramCacheKey = () => "fels-textur";
  material.needsUpdate = true;
  return material;
}

export const UFER_WEITE = 200;      // m: die Ufer-Textur deckt den See ± diese Strecke ab
export const UFER_TIEFE_MAX = 14;   // m: so viel Tiefe passt in die Textur

/** Gezeichnete Geländehöhe rund um den See als Textur: R = Wassertiefe (0 = Land/Ufer … 1 = UFER_TIEFE_MAX),
 *  G = Höhe des Lands über dem Wasser (0 … 1 = 3 m) – daraus entstehen nasser Sand und der Schaumsaum. */
export function erzeugeUferTextur(hohen, hv) {
  const N = 256, daten = new Uint8Array(N * N * 4), s = hohen.see;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = s.x + ((i + 0.5) / N * 2 - 1) * UFER_WEITE, z = s.z + ((j + 0.5) / N * 2 - 1) * UFER_WEITE;
    const h = hv(x, z), k = (j * N + i) * 4;
    daten[k] = Math.round(THREE.MathUtils.clamp(-h / UFER_TIEFE_MAX, 0, 1) * 255);
    daten[k + 1] = Math.round(THREE.MathUtils.clamp(h / 3, 0, 1) * 255);
    daten[k + 2] = 0; daten[k + 3] = 255;
  }
  const t = new THREE.DataTexture(daten, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** Ferne Gipfel: zwei gestaffelte Zackenkränze weit hinter dem Bergkranz, vom Nebel der Szene in Dunst getaucht. */
export function erzeugeFernberge(szene) {
  const gruppe = new THREE.Group();
  const reihen = [
    { r0: 1050, r1: 1450, hoch: 330, n: 220, start: 7, farbe: new THREE.Color(0x5a6f86), schnee: 262, dunst: 0.30 },
    { r0: 1500, r1: 2100, hoch: 560, n: 180, start: 23, farbe: new THREE.Color(0x6f859c), schnee: 430, dunst: 0.48 },
  ];
  for (const R of reihen) {
    const zuf = eigenerZufall(R.start);
    // Gipfelprofil: Summe weniger Wellen + Zacken
    const ph = [zuf() * 6.28, zuf() * 6.28, zuf() * 6.28, zuf() * 6.28];
    const zack = Array.from({ length: R.n }, () => zuf());
    const hoehe = (k) => {
      const a = k / R.n * Math.PI * 2;
      const welle = 0.5 + 0.22 * Math.sin(a * 3 + ph[0]) + 0.16 * Math.sin(a * 7 + ph[1]) + 0.1 * Math.sin(a * 13 + ph[2]) + 0.07 * Math.sin(a * 29 + ph[3]);
      return R.hoch * THREE.MathUtils.clamp(welle + (zack[k % R.n] - 0.5) * 0.34, 0.18, 1.1);
    };
    const pos = [], farbe = [], index = [];
    const cFuss = R.farbe.clone().multiplyScalar(0.8), cSchnee = new THREE.Color(0xe6ecf2), cDunst = new THREE.Color(0xb9c9dc), c = new THREE.Color();
    for (let k = 0; k <= R.n; k++) {
      const a = k / R.n * Math.PI * 2, cx = Math.cos(a), sz = Math.sin(a), h = hoehe(k % R.n);
      // drei Punkte je Strahl: Fuß vorn, Grat, Fuß hinten
      for (const [r, y] of [[R.r0, -40], [(R.r0 + R.r1) / 2, h], [R.r1, -40]]) {
        pos.push(cx * r, y, sz * r);
        c.copy(y < 0 ? cFuss : R.farbe);
        if (y > R.schnee) c.lerp(cSchnee, THREE.MathUtils.clamp((y - R.schnee) / 70, 0, 1) * 0.8);
        c.lerp(cDunst, R.dunst);                                   // Luftperspektive: je ferner, desto blasser und blauer
        farbe.push(c.r, c.g, c.b);
      }
      if (k < R.n) { const i = k * 3; index.push(i, i + 1, i + 3, i + 1, i + 4, i + 3, i + 1, i + 2, i + 4, i + 2, i + 5, i + 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(farbe, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));   // kantige Flächen wie die übrige Welt, durch die Farben im Dunst
    m.frustumCulled = false;
    gruppe.add(m);
  }
  gruppe.name = "fernberge";
  szene.add(gruppe);
  return gruppe;
}

/** Schilf und Ufersteine entlang der GEZEICHNETEN Uferlinie (hv = Geländehöhe mit optischem Versatz). */
export function erzeugeUferzier(szene, hohen, hv) {
  const zuf = eigenerZufall(4711), s = hohen.see, gruppe = new THREE.Group();
  gruppe.name = "uferzier";
  // Halm: schlanke, leicht geknickte Pyramide (Fuß im Ursprung, 1 m hoch)
  const halm = new THREE.ConeGeometry(0.035, 1, 4, 2); halm.translate(0, 0.5, 0);
  const kolben = new THREE.CylinderGeometry(0.05, 0.05, 0.22, 5); kolben.translate(0, 0.9, 0);
  const HALME = 2600, KOLBEN = 420, STEINE = 150;
  const mHalm = new THREE.InstancedMesh(halm, new THREE.MeshLambertMaterial({ color: 0xffffff }), HALME);
  const mKolben = new THREE.InstancedMesh(kolben, new THREE.MeshLambertMaterial({ color: 0x4a3420 }), KOLBEN);
  const mStein = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0x8b8579, roughness: 0.95, flatShading: true }), STEINE);
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sk = new THREE.Vector3(), e = new THREE.Euler(), farbe = new THREE.Color();
  let nH = 0, nK = 0, nS = 0;
  // Uferpunkte suchen: je Richtung von innen nach außen bis zur Wasserlinie (Höhe 0) gehen
  const ufer = [];
  for (let k = 0; k < 720; k++) {
    const a = k / 720 * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
    for (let d = 20; d < s.radius; d += 0.5) {
      if (hv(s.x + cx * d, s.z + cz * d) >= -0.05) { ufer.push({ a, d, cx, cz }); break; }
    }
  }
  // Schilfgürtel in einigen Abschnitten (nicht rundum – sonst wirkt es wie ein Zaun)
  const dichte = (a) => Math.max(0, Math.sin(a * 3 + 0.7) * 0.6 + Math.sin(a * 7 + 2.1) * 0.4 + 0.15);
  for (const u of ufer) {
    const dch = dichte(u.a);
    const buendel = Math.floor(dch * 9 * zuf() + (zuf() < dch * 0.5 ? 2 : 0));
    for (let b = 0; b < buendel && nH < HALME; b++) {
      const d = u.d + (zuf() - 0.62) * 5.5, seit = (zuf() - 0.5) * 2.2;       // meist knapp im Wasser
      const x = s.x + u.cx * d - u.cz * seit, z = s.z + u.cz * d + u.cx * seit, h = hv(x, z);
      if (h < -0.7 || h > 0.5) continue;
      const hoehe = 1.1 + zuf() * 1.5;
      e.set((zuf() - 0.5) * 0.24, zuf() * 6.28, (zuf() - 0.5) * 0.24); q.setFromEuler(e);
      p.set(x, Math.min(h, 0) - 0.05, z); sk.set(1 + zuf() * 0.8, hoehe + Math.max(0, -h), 1 + zuf() * 0.8);
      m4.compose(p, q, sk); mHalm.setMatrixAt(nH, m4);
      farbe.setHSL(0.2 + zuf() * 0.09, 0.42 + zuf() * 0.2, 0.2 + zuf() * 0.13); mHalm.setColorAt(nH, farbe); nH++;
      if (zuf() < 0.17 && nK < KOLBEN) { m4.compose(p, q, new THREE.Vector3(1, hoehe + Math.max(0, -h), 1)); mKolben.setMatrixAt(nK++, m4); }
    }
    if (zuf() < 0.14 && nS < STEINE) {                                     // Ufersteine, halb im Sand
      const d = u.d + (zuf() - 0.35) * 6, x = s.x + u.cx * d, z = s.z + u.cz * d, g = 0.35 + zuf() * zuf() * 1.5;
      e.set(zuf() * 6.28, zuf() * 6.28, zuf() * 6.28); q.setFromEuler(e);
      p.set(x, hv(x, z) + g * 0.12, z); sk.set(g * (0.8 + zuf() * 0.7), g * (0.5 + zuf() * 0.4), g * (0.8 + zuf() * 0.7));
      m4.compose(p, q, sk); mStein.setMatrixAt(nS++, m4);
    }
  }
  mHalm.count = nH; mKolben.count = nK; mStein.count = nS;
  for (const m of [mHalm, mKolben, mStein]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.frustumCulled = false; gruppe.add(m); }
  mStein.castShadow = true; mStein.receiveShadow = true;
  szene.add(gruppe);
  return { gruppe, anzahl: { halme: nH, kolben: nK, steine: nS, uferpunkte: ufer.length } };
}

/** Bergwald (Claude 20.12.2026, Alex: „unten hohen Baumbewuchs, den lässt du auf bestimmter Höhe weniger werden“):
 *  einfache Fichten an den Hängen des Bergkranzes und im nahen Umland, dicht im unteren Hang, nach oben lichter bis zur
 *  Baumgrenze. NUR ZEICHNUNG – keine Kollision, keine Zufallszahlen des Spiels; die Bäume des Tals (vegetation.js) mit
 *  ihrer Kollision bleiben, wie sie sind. In Kreisausschnitte geteilt, damit nur gezeichnet wird, was im Bild ist.
 *  dichte(x, z, h, steil) → 0..1 kommt aus welt.js (dieselbe Funktion färbt den Waldboden). */
export function erzeugeBergwald(szene, hv, dichte, { innen = 400, aussen = 1150, raster = 8, weltRadius = 650 } = {}) {
  const gruppe = new THREE.Group(); gruppe.name = "bergwald";
  // Fichte: kurzer Stamm + drei gestufte Kegel, Fuß im Ursprung, 1 m hoch; unten dunkler, Spitze heller (Eckpunktfarben)
  const teile = [[0.07, 0.07, 0.0, 0.22, 5, [0.20, 0.13, 0.08], [0.20, 0.13, 0.08]], [0.0, 0.30, 0.14, 0.52, 7, [0.060, 0.115, 0.050], [0.090, 0.165, 0.065]],
    [0.0, 0.23, 0.40, 0.78, 7, [0.066, 0.125, 0.052], [0.105, 0.185, 0.070]], [0.0, 0.15, 0.66, 1.0, 6, [0.075, 0.140, 0.055], [0.125, 0.210, 0.080]]];
  const pos = [], nor = [], far = [];
  for (const [rOben, rUnten, y0, y1, n, fUnten, fOben] of teile) {
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
      const ecken = [[Math.cos(a0) * rUnten, y0, Math.sin(a0) * rUnten, fUnten, a0], [Math.cos(a1) * rUnten, y0, Math.sin(a1) * rUnten, fUnten, a1],
        [Math.cos(am) * rOben, y1, Math.sin(am) * rOben, fOben, am]];
      const neig = (rUnten - rOben) / (y1 - y0);
      for (const k of [0, 2, 1]) { const e = ecken[k]; pos.push(e[0], e[1], e[2]); far.push(...e[3]); const l = Math.hypot(1, neig); nor.push(Math.cos(e[4]) / l, neig / l, Math.sin(e[4]) / l); }
      if (rOben > 0) {     // Stamm: zweites Dreieck je Seite
        const o0 = [Math.cos(a0) * rOben, y1, Math.sin(a0) * rOben], o1 = [Math.cos(a1) * rOben, y1, Math.sin(a1) * rOben];
        for (const [e, w] of [[ecken[0], a0], [o0, a0], [o1, a1], [ecken[0], a0], [o1, a1], [ecken[1], a1]]) { pos.push(e[0], e[1], e[2]); far.push(...fUnten); nor.push(Math.cos(w), 0, Math.sin(w)); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(far, 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Standorte: versetztes Raster, eigener Hash (jede Welt gleich bepflanzt, solange das Gelände gleich ist)
  const hash = (ix, iz, k) => { let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(k, 2246822519)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const SEKTOREN = 16, listen = Array.from({ length: SEKTOREN }, () => []);
  const n = Math.ceil(aussen / raster);
  for (let ix = -n; ix <= n; ix++) for (let iz = -n; iz <= n; iz++) {
    const x = (ix + hash(ix, iz, 1) * 0.9) * raster, z = (iz + hash(ix, iz, 2) * 0.9) * raster, r = Math.hypot(x, z);
    if (r < innen || r > aussen) continue;
    const h = hv(x, z);
    if (h < 36 || h > 185) continue;
    const steil = Math.hypot(hv(x + 5, z) - h, hv(x, z + 5) - h) / 5;
    let d = dichte(x, z, h, steil);
    const fern = Math.min(1, Math.max(0, (r - 820) / (aussen - 820)));       // weit draußen weniger, dafür größere Bäume
    d *= (1 - 0.55 * fern) * (1 - Math.min(1, Math.max(0, (r - (aussen - 120)) / 120)));
    if (hash(ix, iz, 3) > d) continue;
    const hoch = (10 + hash(ix, iz, 4) * 8) * (1 - 0.4 * Math.min(1, Math.max(0, (h - 105) / 80))) * (1 + 0.5 * fern);
    let s = Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 0.5) * SEKTOREN); if (s >= SEKTOREN) s = SEKTOREN - 1;
    listen[s].push({ x, y: h - 0.6, z, hoch, breit: hoch * (0.85 + hash(ix, iz, 5) * 0.4), dreh: hash(ix, iz, 6) * 6.28, ton: hash(ix, iz, 7), reihe: hash(ix, iz, 8) });
  }
  const netze = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), auf = new THREE.Vector3(0, 1, 0), farbe = new THREE.Color();
  let anzahl = 0;
  for (const liste of listen) {
    if (!liste.length) continue;
    liste.sort((a, b) => a.reihe - b.reihe);            // zufällige Reihenfolge: ein Anteil davon ist gleichmäßig ausgedünnt
    const im = new THREE.InstancedMesh(geo, mat, liste.length);
    liste.forEach((b, i) => {
      m4.compose(new THREE.Vector3(b.x, b.y, b.z), q.setFromAxisAngle(auf, b.dreh), new THREE.Vector3(b.breit, b.hoch, b.breit));
      im.setMatrixAt(i, m4);
      im.setColorAt(i, farbe.setRGB(0.82 + b.ton * 0.4, 0.86 + b.ton * 0.3, 0.8 + b.ton * 0.35));
    });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    im.userData.voll = liste.length; im.userData.orte = liste;
    gruppe.add(im); netze.push(im); anzahl += liste.length;
  }
  szene.add(gruppe);
  return {
    gruppe, anzahl, dreieckeJeBaum: pos.length / 9,
    /** Fichten einer Fläche wegnehmen (z. B. im Bett von Bach und Lavastrom) */
    entferne(fn) {
      const leer = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const im of netze) {
        let geaendert = false;
        im.userData.orte.forEach((b, i) => { if (fn(b.x, b.z)) { leer.setPosition(b.x, -500, b.z); im.setMatrixAt(i, leer); geaendert = true; } });
        if (geaendert) im.instanceMatrix.needsUpdate = true;
      }
    },
    /** Anteil der gezeichneten Bäume (Grafikstufe) */
    setzeAnteil(f) { for (const im of netze) im.count = Math.round(im.userData.voll * Math.max(0, Math.min(1, f))); },
    info: () => ({ anzahl, gezeichnet: netze.reduce((s, im) => s + im.count, 0), sektoren: netze.length, dreieckeJeBaum: pos.length / 9 }),
  };
}

/** Spiegelung der Landschaft im See: zweite, an der Wasserfläche gespiegelte Kamera zeichnet in eine Textur.
 *  Kostet einen zweiten Durchgang – deshalb nur ab hoher Grafikstufe, nur nahe am See und nur, wenn er im Bild ist.
 *  Der Himmel wird dabei NICHT mitgezeichnet (das Wasser rechnet ihn selbst), unbedeckte Stellen bleiben durchsichtig.
 *  WICHTIG: eigener Durchgang VOR dem Hauptbild (main.js ruft welt.vorZeichnen), NICHT verschachtelt im Hauptbild
 *  (onBeforeRender, wie three/examples Reflector). Verschachtelt legt der Renderer je Szene eine zweite Licht- und
 *  Zeichenliste an; die zeigte nach einem Weltwechsel weiter auf die Lichter der alten Welt und hielt über sie die ganze
 *  alte Welt im Speicher (19.12.: +45 MB, gefunden mit test/netz-runden.mjs DIAG=1). */
export function erzeugeSpiegelung({ wasser, uniforms, himmel, see, hoehe = 0, ausblenden = [] }) {
  let ziel = null, groesse = 0, durchgaenge = 0, frisch = false, ausgelassen = 0;   // frisch: im vorigen Bild neu gezeichnet
  const sichtfeld = new THREE.Frustum(), pv = new THREE.Matrix4(), seeKugel = new THREE.Sphere(new THREE.Vector3(see.x, hoehe, see.z), see.radius * 0.6);
  const kam = new THREE.PerspectiveCamera(), texMatrix = new THREE.Matrix4(), rot = new THREE.Matrix4();
  const normal = new THREE.Vector3(0, 1, 0), mitte = new THREE.Vector3(0, hoehe, 0);
  const kPos = new THREE.Vector3(), blick = new THREE.Vector3(), sicht = new THREE.Vector3(), zielP = new THREE.Vector3();
  const ebene = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), farbeAlt = new THREE.Color();
  uniforms.uSpiegel = { value: null };
  uniforms.uSpiegelMatrix = { value: texMatrix };
  uniforms.uSpiegelAn = { value: 0 };
  uniforms.uSpiegelProbe = { value: 0 };   // Prüfhilfe: Spiegelbild unverrechnet anzeigen
  function vorZeichnen(renderer, szene, kamera) {
    if (!groesse) { uniforms.uSpiegelAn.value = 0; frisch = false; return; }
    kamera.updateMatrixWorld();
    kPos.setFromMatrixPosition(kamera.matrixWorld);
    const nah = Math.hypot(kPos.x - see.x, kPos.z - see.z) < 420 && kPos.y > hoehe + 0.4 && kPos.y < 260;
    if (!nah) { uniforms.uSpiegelAn.value = 0; frisch = false; return; }
    sichtfeld.setFromProjectionMatrix(pv.multiplyMatrices(kamera.projectionMatrix, kamera.matrixWorldInverse));
    if (!sichtfeld.intersectsSphere(seeKugel)) { frisch = false; return; }        // See nicht im Bild: letztes Spiegelbild behalten, nichts zeichnen
    // Claude 19.12. (Alex: „dann ruckelt es kurz und dann sind die Reflektionen weg“ – die Automatik stufte am See
    // herunter): Das Spiegelbild wird nur in jedem zweiten Bild neu gezeichnet. Bild und Zuordnung (texMatrix) stammen
    // dann beide aus dem vorigen Bild und passen zueinander – die Landschaft steht still, man sieht es nicht; die
    // Mehrarbeit am See halbiert sich.
    if (ziel && ziel.width === groesse && uniforms.uSpiegelAn.value === 1 && frisch) { frisch = false; ausgelassen++; return; }
    if (!ziel || ziel.width !== groesse) {
      if (ziel) ziel.dispose();
      ziel = new THREE.WebGLRenderTarget(groesse, groesse, { type: THREE.HalfFloatType, depthBuffer: true });
      uniforms.uSpiegel.value = ziel.texture;
    }
    // gespiegelte Kamera (wie three/examples Reflector)
    sicht.subVectors(mitte, kPos).reflect(normal).negate().add(mitte);
    rot.extractRotation(kamera.matrixWorld);
    blick.set(0, 0, -1).applyMatrix4(rot).add(kPos);
    zielP.subVectors(mitte, blick).reflect(normal).negate().add(mitte);
    kam.position.copy(sicht); kam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal); kam.lookAt(zielP);
    kam.far = kamera.far; kam.near = kamera.near; kam.updateMatrixWorld(); kam.projectionMatrix.copy(kamera.projectionMatrix);
    texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    texMatrix.multiply(kam.projectionMatrix).multiply(kam.matrixWorldInverse);
    // schräge Schnittebene: nichts unterhalb der Wasserfläche spiegeln
    ebene.setFromNormalAndCoplanarPoint(normal, mitte).applyMatrix4(kam.matrixWorldInverse);
    clip.set(ebene.normal.x, ebene.normal.y, ebene.normal.z, ebene.constant);
    const pm = kam.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0]; q.y = (Math.sign(clip.y) + pm[9]) / pm[5]; q.z = -1; q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - 0.003; pm[14] = clip.w;
    // zeichnen
    const sichtbar = ausblenden.map(o => o.visible);
    wasser.visible = false; himmel.visible = false; ausblenden.forEach(o => { o.visible = false; });
    const zielAlt = renderer.getRenderTarget(), schattenAlt = renderer.shadowMap.autoUpdate, alphaAlt = renderer.getClearAlpha();
    renderer.getClearColor(farbeAlt);
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(ziel); renderer.setClearColor(0x000000, 0);
    renderer.state.buffers.depth.setMask(true);   // Tiefenpuffer beschreibbar, sonst wird er nicht geleert
    renderer.clear(); durchgaenge++;
    // Claude 22.12.: Der Fluss (baeche.js) liest dieselbe Spiegel-Textur und wird hier mitgezeichnet – er läse aus dem Bild, das gerade
    // entsteht (GL: „Feedback loop“, der Zeichenaufruf fiel aus). Im Spiegelbild selbst spiegelt deshalb nichts.
    uniforms.uSpiegel.value = null; uniforms.uSpiegelAn.value = 0;
    try { renderer.render(szene, kam); } finally {
      uniforms.uSpiegel.value = ziel.texture;
      renderer.setRenderTarget(zielAlt); renderer.setClearColor(farbeAlt, alphaAlt); renderer.shadowMap.autoUpdate = schattenAlt;
      wasser.visible = true; himmel.visible = true; ausblenden.forEach((o, i) => { o.visible = sichtbar[i]; });
    }
    uniforms.uSpiegelAn.value = 1; frisch = true;
  }
  return {
    /** 0 = aus, sonst Kantenlänge der Spiegel-Textur */
    setzeGroesse(n) { groesse = n | 0; if (!groesse) { uniforms.uSpiegelAn.value = 0; if (ziel) { ziel.dispose(); ziel = null; uniforms.uSpiegel.value = null; } } },
    groesse: () => groesse,
    vorZeichnen,
    /** Weltwechsel: Spiegel-Textur freigeben. */
    freigeben() { groesse = 0; uniforms.uSpiegelAn.value = 0; if (ziel) { ziel.dispose(); ziel = null; uniforms.uSpiegel.value = null; } },
    info: () => ({ groesse, an: uniforms.uSpiegelAn.value, ziel: !!ziel, durchgaenge, ausgelassen }),
    probe: (an) => { uniforms.uSpiegelProbe.value = an ? 1 : 0; },
  };
}
