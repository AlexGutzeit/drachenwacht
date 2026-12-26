// vegetation.js – Bäume, Büsche, Gras, Blumen und Felsen aus dem „Stylized Nature MegaKit“ von Quaternius
// (CC0, modelle/natur/LICENSE-quaternius.txt), zusammengefasst in modelle/natur/natur.glb.
//
// Leistung: Bäume haben ~3 000 Dreiecke. Jeder Baum gibt es in drei Stufen desselben Modells (natur.glb: Original,
// …_LOD1 ~900, …_LOD2 ~300 Dreiecke; Rinde vereinfacht, Laubkarten ausgedünnt und vergrößert) – der Wechsel nach
// Entfernung fällt deshalb kaum auf. Nur sichtbare Bäume (Sichtkegel der Kamera) werden gezeichnet. Gras/Blumen/Farne/
// Büsche wachsen in Lagen bis ~650 m um die Kamera (festes Raster, außen gröber); Übergänge sind weich überblendet.

import * as THREE from "three";
import { LUFT, LUFT_ANZAHL } from "./luftzug.js";
import { LICHT } from "./tageszeit.js";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
import { SPUR_GLSL, spurUniformsEinhaengen } from "./spur.js";

const NATUR = await new GLTFLoader().loadAsync(new URL("../modelle/natur/natur.glb", import.meta.url).href);
NATUR.scene.updateMatrixWorld(true);

// Modell → Liste von { geometrie, material } (Teile wie Rinde/Blätter), Ursprung am Fuß, Höhe normiert auf 1
function modellTeile(name, zielHoehe = 1, bezug = name) {
  const wurzel = NATUR.scene.getObjectByName(name);
  if (!wurzel) return null;
  const teile = [];
  // Fernstufen (…_LOD1/2) werden mit der Box des Originals ausgerichtet → gleiche Lage und Größe
  const box = new THREE.Box3().setFromObject(NATUR.scene.getObjectByName(bezug));
  const hoehe = Math.max(0.001, box.max.y - box.min.y);
  wurzel.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    g.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    g.scale(zielHoehe / hoehe, zielHoehe / hoehe, zielHoehe / hoehe);
    const m = o.material.clone();
    if (m.map) m.map.anisotropy = 4;
    if (m.transparent || m.alphaTest > 0) { m.transparent = false; m.alphaTest = Math.max(0.45, m.alphaTest); m.side = THREE.DoubleSide; }
    teile.push({ geometrie: g, material: m });
  });
  return teile;
}

// eine „Art“ = mehrere InstancedMeshes (je Teil) mit gemeinsamer Matrix je Instanz
function erzeugeArt(szene, teile, kapazitaet, schatten) {
  const meshes = teile.map(t => {
    const im = new THREE.InstancedMesh(t.geometrie, t.material, kapazitaet);
    im.count = 0; im.castShadow = schatten; im.receiveShadow = !schatten;
    im.frustumCulled = false;
    if (t.tiefe) im.customDepthMaterial = t.tiefe;     // Schatten mit derselben Einblendung (Bewuchs)
    szene.add(im);
    return im;
  });
  // Claude 24.12.: Rinde und Laub derselben Pflanze stehen am selben Ort – ein gemeinsamer Puffer statt je Teil einer (halb so viel hochzuladen)
  const lage = meshes[0].instanceMatrix; for (const im of meshes) im.instanceMatrix = lage;
  return {
    setze(i, matrix) { matrix.toArray(lage.array, i * 16); },
    anzahl(n) {
      for (const im of meshes) { im.count = n; im.visible = n > 0; }      // leere Arten kosteten je Bild eine volle Material-Einrichtung (23.12.)
      if (!n) return;
      lage.clearUpdateRanges(); lage.addUpdateRange(0, n * 16); lage.needsUpdate = true;      // nur den belegten Teil hochladen
    },
    meshes, lage,
  };
}

// Shader-Zusatz für alle Pflanzen-Instanzen (Entfernung = waagrecht vom Instanzfuß zur Kamera):
//  uRing (innen, außen, Blendbreite): Größe wächst/schrumpft stufenlos (Bewuchslagen; Bäume: immer volle Größe)
//  uLod (einVon, einBis, ausVon, ausBis): Überblendung zwischen Detailstufen per Pixelmuster (Dithering). Diese Fassung
//   erscheint zwischen einVon…einBis und verschwindet zwischen ausVon…ausBis; die Nachbarstufe nutzt dasselbe Muster
//   genau umgekehrt → zusammen lückenlos, kein hartes Umschalten – auch im Schatten (gleiche Uniforms im Tiefenmaterial).
// Die Kameraposition kommt als eigene Uniform, weil im Schattendurchgang cameraPosition die Lichtkamera wäre.
const KAMERA_UNIFORM = { value: new THREE.Vector3() };
const OHNE_RING = { value: new THREE.Vector3(0, 1e9, 1) };
const OHNE_LOD = () => ({ value: new THREE.Vector4(0, 0, 1e9, 2e9) });
// art: "bewuchs" (Gras, Blumen, Büsche – verschwinden in der Brandschneise, liegen in der nassen Spur flacher)
//      "laub" (Baumkrone – brennt fleckig weg) · "stamm" (wird schwarz, glüht frisch nach) – Karte aus spur.js
function pflanzenMaterial(material, uRing, uLod, art) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRing = uRing;
    shader.uniforms.uLod = uLod;
    shader.uniforms.uKamera = KAMERA_UNIFORM;
    shader.uniforms.uLuft = LUFT; shader.uniforms.uHelle = LICHT.uHelle;
    spurUniformsEinhaengen(shader);
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `uniform vec3 uRing;\nuniform vec4 uLod;\nuniform vec3 uKamera;\nvarying vec2 vLod;
varying vec3 vSpur;\nvarying vec3 vLokal;\nvarying float vTon;\nuniform vec4 uLuft[${LUFT_ANZAHL}];${SPUR_GLSL}\nvoid main() {`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
  vLokal = position;
#ifdef USE_INSTANCING
  {
    vec3 ip = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
    float d = distance(ip.xz, uKamera.xz);
    float f = clamp((uRing.y - d) / uRing.z, 0.0, 1.0);
    if (uRing.x > 0.0) f = min(f, clamp((d - uRing.x) / uRing.z, 0.0, 1.0));
    transformed *= f * f * (3.0 - 2.0 * f);
    vLod = vec2(uLod.y > 0.0 ? smoothstep(uLod.x, uLod.y, d) : 1.0, 1.0 - smoothstep(uLod.z, uLod.w, d));
    vec4 sp = spurBei(ip.xz);
    float zufall = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
    vSpur = vec3(smoothstep(0.12, 0.4, sp.r + (zufall - 0.5) * 0.15), sp.g, sp.b);
    vTon = zufall;
    // Claude 19.12. (Stufe 4): Wind – Bäume und Bewuchs wiegen sich leicht, oben stärker, jede Pflanze versetzt. Stamm und
    // Krone bekommen DIESELBE Auslenkung (sonst löst sich das Laub vom Stamm), begrenzt auf wenige Zentimeter.
    {
      float wind = sin(uSpurZeit * 1.15 + ip.x * 0.11 + ip.z * 0.07 + zufall * 6.28) + 0.5 * sin(uSpurZeit * 2.6 + ip.z * 0.23);
      transformed.xz += vec2(0.6, 0.35) * wind * ${art === "bewuchs" ? "0.02 * clamp(position.y, 0.0, 2.0)" : "0.004 * clamp(position.y, 0.0, 12.0)"};
    }
    // Claude 23.12.: Luftzug tief fliegender Drachen – Gras legt sich in Wellen nach außen, Kronen biegen sich weg (luftzug.js)
    for (int i = 0; i < ${LUFT_ANZAHL}; i++) {
      vec4 lu = uLuft[i]; if (lu.z < 0.01) continue;
      vec2 weg = ip.xz - lu.xy; float ra = length(weg), kr = lu.z * exp(-ra * ra / (lu.w * lu.w)); if (kr < 0.01) continue;
      vec3 welt = vec3(weg.x, 0.0, weg.y) / max(ra, 0.5) * kr * (0.75 + 0.35 * sin(uSpurZeit * 13.0 - ra * 1.5 + zufall * 2.0));
      mat3 im = mat3(instanceMatrix); vec3 lokal = (transpose(im) * welt) / max(dot(im[0], im[0]), 1e-4);
      transformed += lokal * ${art === "bewuchs" ? "0.75 * clamp(position.y * length(im[1]), 0.0, 1.6)" : "0.16 * clamp(position.y * length(im[1]) - 1.0, 0.0, 9.0)"};
      ${art === "bewuchs" ? "transformed.y *= 1.0 - 0.42 * kr;" : ""}
    }
#if ${art === "bewuchs" ? 1 : 0}
    transformed *= 1.0 - vSpur.x;
    transformed.y *= 1.0 - 0.45 * smoothstep(0.1, 0.4, sp.g);
#endif
  }
#else
  vLod = vec2(1.0);
  vSpur = vec3(0.0);
  vTon = 0.5;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `varying vec2 vLod;\nvarying vec3 vSpur;\nvarying vec3 vLokal;\nvarying float vTon;\nuniform float uSpurZeit; uniform float uHelle;
float spurHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {`)
      .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>
  if (vLod.x < 0.999 || vLod.y < 0.999) {
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (n < 1.0 - vLod.x || n >= vLod.y) discard;
  }
#if ${art === "laub" || art === "bluete" ? 1 : 0}
  if (vSpur.x > 0.001 && spurHash(floor(vLokal * 2.5)) < vSpur.x * 1.05) discard;
#endif`)
      .replace("#include <color_fragment>", `#include <color_fragment>
#if ${art === "bluete" ? 1 : 0}
  { float he = dot(diffuseColor.rgb, vec3(0.35, 0.5, 0.15)); float b = step(0.30, spurHash(floor(vLokal * 5.0))); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.98, 0.72, 0.76), vec3(1.0, 0.93, 0.92), fract(vTon * 5.0)) * (0.30 + he * 2.6), b * 0.86); }
#endif
#if ${art === "laub" ? 1 : 0}
  // Claude 19.12. (Stufe 4): natürlichere Kronen – je Baum ein etwas anderer Ton, nach oben heller und gelblicher,
  // einzelne Bäume leicht herbstlich
  {
    float hoch = clamp(vLokal.y * 0.14, 0.0, 1.0);
    diffuseColor.rgb *= mix(vec3(0.80, 0.86, 0.84), vec3(1.22, 1.20, 0.90), hoch * 0.7 + vTon * 0.3);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 0.98, 0.70), smoothstep(0.78, 1.0, vTon) * 0.5);
  }
#endif
#if ${art !== "bewuchs" ? 1 : 0}
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.35, 0.18), smoothstep(0.0, 0.25, vSpur.x));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.01, 0.009), smoothstep(0.25, 0.8, vSpur.x));
#endif`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
#if ${art !== "stamm" ? 1 : 0}
  // Durchlicht: Laub ist nicht deckend – die Schattenseite war fast schwarz, sie bekommt einen Teil der Blattfarbe
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.85, 1.0, 0.5) * 0.2 * uHelle;
#endif
#if ${art === "stamm" ? 1 : 0}
  totalEmissiveRadiance += vec3(1.0, 0.28, 0.03) * vSpur.z * vSpur.x * step(0.7, spurHash(floor(vLokal * 6.0)))
    * (0.7 + 0.3 * sin(uSpurZeit * 4.0 + vLokal.y * 3.0)) * 1.5;
#endif`);
  };
  // three.js erkennt Programme sonst am (für alle Arten gleichen) Quelltext von onBeforeCompile → je Art eigenes Programm
  m.customProgramCacheKey = () => "pflanze-" + art;
  return m;
}
// Teile (geometrie, material) → mit Pflanzen-Shader; optional Tiefenmaterial für den Schatten (gleiche Überblendung)
// baum: Teile mit Laub-Material (Name „Leaves…“) brennen weg, die übrigen sind Stamm; sonst alles Bewuchs
function pflanzenTeile(teile, uRing, uLod, schatten, baum = false, bluete = false) {
  return teile.map(t => {
    const art = !baum ? "bewuchs" : /^Leaves/.test(t.material.name) ? (bluete ? "bluete" : "laub") : "stamm";
    return {
      geometrie: t.geometrie,
      material: pflanzenMaterial(t.material, uRing, uLod, art),
      tiefe: schatten ? pflanzenMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking,
        map: t.material.map, alphaTest: t.material.alphaTest, side: THREE.DoubleSide }), uRing, uLod, art) : null,
    };
  });
}

/** Feste Gruppe von Pflanzen (Obstwiesen, Gärten der Stadt – stadtleben.js): liste = [{ x, y, z, g, dreh }], Höhe in m bei g = 1.
 *  Nah die mittlere, fern die einfache Fassung; Wind, Luftzug der Drachen und Brandspuren wie bei allen Pflanzen. Nur Zeichnung. */
export function pflanzeGruppe(szene, liste, { arten, hoehe, baum = false, bluete = false, lodAb = 110, nurBis = 0 }) {
  const stufen = baum ? ["_LOD1", "_LOD2"] : ["", "_LOD"], u = 12, m = new THREE.Matrix4(), q = new THREE.Quaternion(), oben = new THREE.Vector3(0, 1, 0);
  const nahLod = { value: new THREE.Vector4(0, 0, lodAb - u, lodAb + u) }, fernLod = { value: new THREE.Vector4(lodAb - u, lodAb + u, 1e9, 2e9) }, ring = nurBis ? { value: new THREE.Vector3(0, nurBis, 40) } : OHNE_RING;
  const sorten = arten.map((name, a) => {
    const stuecke = liste.filter((_, i) => i % arten.length === a).map(o => ({ x: o.x, z: o.z, m: Float32Array.from(m.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromAxisAngle(oben, o.dreh || 0), new THREE.Vector3(o.g, o.g, o.g)).elements) }));
    const netze = stufen.map((st, k) => { const teile = modellTeile(name + st, hoehe, name) || modellTeile(name, hoehe, name); const art = erzeugeArt(szene, pflanzenTeile(teile, ring, k ? fernLod : nahLod, !k, baum, bluete), Math.max(1, stuecke.length), !k); if (baum) for (const im of art.meshes) im.receiveShadow = true; return art; });
    return { stuecke, netze };
  });
  return { setzeLodAb(w) { if (w === lodAb) return; lodAb = w; nahLod.value.set(0, 0, w - u, w + u); fernLod.value.set(w - u, w + u, 1e9, 2e9); },       // Grafikstufe
    aktualisiere(kp) {
    for (const s of sorten) { const n = [0, 0]; for (const p of s.stuecke) { const d = Math.hypot(p.x - kp.x, p.z - kp.z); if (nurBis && d > nurBis) continue; for (const k of d < lodAb - u - 3 ? [0] : d > lodAb + u + 3 ? [1] : [0, 1]) { for (const im of s.netze[k].meshes) im.instanceMatrix.array.set(p.m, n[k] * 16); n[k]++; } } s.netze.forEach((a, k) => a.anzahl(n[k])); }
  } };
}
const UEBERBLENDUNG = 15;            // halbe Breite der Überblendzone zwischen Detailstufen (m)

const BAUM_HOEHE_KOLLISION = 11;    // m bei groesse 1 (wie BAUM_HOEHE)

// deterministisches Rauschen für Rasterpositionen
function hash(x, z, k = 0) {
  const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export function erzeugeVegetation({ szene, hohen, zufall, sperrOrte = [], weltRadius = 650 }) {
  // ?leicht=1: keine Detailbäume/kein Bodenbewuchs (für automatische Tests im Software-Browser)
  const leicht = typeof location !== "undefined" && new URLSearchParams(location.search).has("leicht");
  // Hindernisse für die Flugkollision (Felsen, Bäume; Gras nicht) – Raster für schnelle Suche, siehe kollidiert()
  const hindernisse = [];
  // Claude 19.12.: optischer Höhenversatz des gezeichneten Geländes (welt.js) – nur für die Lage der Modelle
  const optik = hohen.optik || (() => 0);
  // jenseits des Weltrands steht gezeichnet das Umland-Gebirge: was dort auf Schneehängen landen würde, wird nicht
  // gezeichnet (weit nach unten versetzt) – Standort und Kollision bleiben, dorthin kommt ohnehin kein Drache
  const optikLage = (x, z, h) => { const d = optik(x, z, h); return Math.hypot(x, z) > 651 ? -900 : d; };
  // ---------------------------------------------------------------- Felsen (alle detailliert, günstig)
  const felsArten = ["Rock_Medium_1", "Rock_Medium_2", "Rock_Medium_3"].map(n => modellTeile(n, 1)).filter(Boolean);
  const FELSEN = 170;
  const felsen = felsArten.map(t => erzeugeArt(szene, t, FELSEN, true));
  {
    const zaehler = felsen.map(() => 0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0, versuche = 0;
    while (n < FELSEN && versuche < FELSEN * 15) {
      versuche++;
      const x = zufall.zwischen(-weltRadius, weltRadius), z = zufall.zwischen(-weltRadius, weltRadius);
      const h = hohen.hill(x, z), r = Math.hypot(x, z);
      if (sperrOrte.some(o => Math.hypot(x - o.x, z - o.z) < 75)) continue;
      const berg = h > 25 && h < 150 && r > 380;
      const findling = r > 140 && r < 420 && h > 1 && zufall.naechste() < 0.18;
      if (!berg && !findling) continue;
      const g = berg ? zufall.zwischen(2.5, 9) : zufall.zwischen(1, 2.6);
      e.set(zufall.zwischen(-0.3, 0.3), zufall.zwischen(0, 6.28), zufall.zwischen(-0.3, 0.3));
      q.setFromEuler(e);
      p.set(x, h - g * 0.25, z);
      s.set(g * zufall.zwischen(0.9, 1.5), g * zufall.zwischen(0.7, 1.1), g * zufall.zwischen(0.9, 1.5));
      // Kollision: flach gedrückte Kugel (Modell ist 1 m hoch, Fuß im Ursprung, etwa so breit wie hoch)
      hindernisse.push({ art: "fels", x, z, y: p.y + s.y * 0.5, rx: s.x * 0.55, ry: s.y * 0.5, rz: s.z * 0.55 });
      p.y += optikLage(x, z, h);      // gezeichnet wird auf dem sichtbaren Gelände (welt.js optik), die Kollision bleibt
      m.compose(p, q, s);
      const a = n % felsen.length;
      felsen[a].setze(zaehler[a]++, m);
      n++;
    }
    felsen.forEach((f, i) => f.anzahl(zaehler[i]));
  }

  // ---------------------------------------------------------------- Bäume: Standorte + ferne Kegelbäume
  const BAUM_MAX = 1100;
  const baeume = [];
  {
    let versuche = 0;
    while (baeume.length < BAUM_MAX && versuche < BAUM_MAX * 12) {
      versuche++;
      const x = zufall.zwischen(-weltRadius, weltRadius), z = zufall.zwischen(-weltRadius, weltRadius);
      const h = hohen.hill(x, z), r = Math.hypot(x, z);
      if (h < 1.2 || h > 85 || r < 120) continue;
      if (sperrOrte.some(o => Math.hypot(x - o.x, z - o.z) < 75)) continue;
      const waldV = hohen.wald(x, z);
      if (zufall.naechste() > 0.25 + waldV * 0.95) continue;
      const groesse = zufall.zwischen(0.75, 1.5) * (waldV > 0.6 ? zufall.zwischen(1.0, 1.3) : 1);
      const nadel = h > 40 || zufall.naechste() < 0.25 + (waldV > 0.7 ? 0.2 : 0);
      baeume.push({ x, y: h - 0.2, yOptik: h - 0.2 + optikLage(x, z, h), z, groesse, drehung: zufall.zwischen(0, 6.28), nadel, variante: zufall.ganz(0, 2),
        farbe: new THREE.Color().setHSL(0.255 + zufall.zwischen(-0.04, 0.04), 0.33 + waldV * 0.14, zufall.zwischen(0.26, 0.37) - waldV * 0.05) });   // 19.12.: heller, weniger satt
    }
  }
  // Bäume: Stamm (schmaler Zylinder) + Krone (Ellipsoid im oberen Teil)
  for (const b of baeume) {
    const h = BAUM_HOEHE_KOLLISION * b.groesse;
    hindernisse.push({ art: "baum", x: b.x, z: b.z, fuss: b.y, stamm: 0.5 * b.groesse, stammBis: h * 0.45,
      y: b.y + h * (b.nadel ? 0.5 : 0.62), rx: h * (b.nadel ? 0.27 : 0.3), ry: h * (b.nadel ? 0.45 : 0.36) });
  }
  const KOLLISION_RAND = 1.2;          // halbe Dicke von Körper/Flügel
  const HINDERNIS_RASTER = 24, hindernisRaster = new Map();
  for (const o of hindernisse) {
    const r = Math.max(o.rx, o.rz || o.rx) + KOLLISION_RAND;      // samt Rand – sonst fehlten Treffer knapp jenseits einer Rastergrenze (24.12.)
    for (let i = Math.floor((o.x - r) / HINDERNIS_RASTER); i <= Math.floor((o.x + r) / HINDERNIS_RASTER); i++)
      for (let j = Math.floor((o.z - r) / HINDERNIS_RASTER); j <= Math.floor((o.z + r) / HINDERNIS_RASTER); j++) {
        const k = i * 100000 + j;
        if (!hindernisRaster.has(k)) hindernisRaster.set(k, []);
        hindernisRaster.get(k).push(o);
      }
  }
  const hindernisPos = new THREE.Vector3();
  /** Trifft Punkt p (Welt) einen Baum oder Felsen? → { art, position } oder null */
  function kollidiert(p) {
    const liste = hindernisRaster.get(Math.floor(p.x / HINDERNIS_RASTER) * 100000 + Math.floor(p.z / HINDERNIS_RASTER));
    if (!liste) return null;
    for (const o of liste) {
      const dx = p.x - o.x, dz = p.z - o.z;
      if (o.art === "baum") {
        if (p.y > o.fuss && p.y < o.stammBis && dx * dx + dz * dz < (o.stamm + KOLLISION_RAND) ** 2) return treffer(o);
      }
      const rz = o.rz || o.rx;
      const ex = dx / (o.rx + KOLLISION_RAND), ey = (p.y - o.y) / (o.ry + KOLLISION_RAND), ez = dz / (rz + KOLLISION_RAND);
      if (ex * ex + ey * ey + ez * ez < 1) return treffer(o);
    }
    return null;
  }
  function treffer(o) { hindernisPos.set(o.x, o.y, o.z); return { art: o.art, position: hindernisPos }; }

  // Stufen je Baumart (Original, LOD1, LOD2); Schatten werfen nur die beiden nahen Stufen
  const LAUB = ["CommonTree_3", "CommonTree_4", "CommonTree_5"], NADEL = ["Pine_1", "Pine_2"];
  const BAUM_HOEHE = 11;            // m bei groesse 1 (BAUM_HOEHE_KOLLISION oben gleich)
  const artName = b => b.nadel ? NADEL[b.variante % 2] : LAUB[b.variante % 3];
  const proArt = {};
  for (const b of baeume) proArt[artName(b)] = (proArt[artName(b)] || 0) + 1;
  const arten = {};
  const BAUM_LOD = [OHNE_LOD(), OHNE_LOD(), OHNE_LOD()];   // je Stufe: Ein-/Ausblendzone (setzeBaumWeite)
  for (const name of [...LAUB, ...NADEL]) {
    const h = BAUM_HOEHE * (name.startsWith("Pine") ? 1.05 : 1), n = proArt[name] || 0;
    arten[name] = ["", "_LOD1", "_LOD2"].map((st, k) =>
      erzeugeArt(szene, pflanzenTeile(modellTeile(name + st, h, name), OHNE_RING, BAUM_LOD[k], k < 2, true), Math.max(1, n), k < 2));
  }
  // je Baum: Matrix (als Float32Array zum schnellen Kopieren), Mittelpunkt und Radius der Krone, aktuelle Stufe
  const baumDaten = baeume.map(b => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.yOptik, b.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.drehung), new THREE.Vector3(b.groesse, b.groesse, b.groesse));
    return { matrix: Float32Array.from(m.elements), mitte: new THREE.Vector3(b.x, b.yOptik + b.groesse * 6, b.z),
      radius: b.groesse * 7, art: arten[artName(b)], stufe: 2 };
  });

  // Kamera abfangen (wird beim Zeichnen gemeldet) → Sichtkegel und Entfernungen
  let letzteKamera = null;
  const faenger = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([], 3)),
    new THREE.MeshBasicMaterial());
  faenger.frustumCulled = false;
  faenger.onBeforeRender = (_r, _s, kam) => { if (kam.isPerspectiveCamera && !kam.userData.spiegel) letzteKamera = kam; };
  szene.add(faenger);

  let STUFE_WEITE = [150, 280];      // m: bis hier Original, bis hier LOD1, dahinter LOD2 (jeweils ±UEBERBLENDUNG)
  function setzeBaumWeite(w) {
    STUFE_WEITE = w;
    const [a, b] = w, u = UEBERBLENDUNG;
    BAUM_LOD[0].value.set(0, 0, a - u, a + u);
    BAUM_LOD[1].value.set(a - u, a + u, b - u, b + u);
    BAUM_LOD[2].value.set(b - u, b + u, 1e9, 2e9);
  }
  setzeBaumWeite(leicht ? [-100, -50] : STUFE_WEITE);
  const sicht = new THREE.Frustum(), pv = new THREE.Matrix4(), kugel = new THREE.Sphere();
  // Gezeichnet wird mit einem deutlich breiteren Blickfeld als die Kamera (+40° senkrecht, seitlich entsprechend),
  // damit beim schnellen Umschauen schon alles da ist
  const weit = new THREE.PerspectiveCamera();
  function setzeSicht(kam) {
    const fov = Math.min(150, kam.fov + 40), aspect = kam.aspect * 1.25;
    if (weit.fov !== fov || weit.aspect !== aspect || weit.far !== kam.far) {
      weit.fov = fov; weit.aspect = aspect; weit.near = kam.near; weit.far = kam.far; weit.updateProjectionMatrix();
    }
    pv.multiplyMatrices(weit.projectionMatrix, kam.matrixWorldInverse);
    sicht.setFromProjectionMatrix(pv);
  }
  const alleArten = Object.values(arten).flat();
  let erzwungen = null;              // nur für Tests: alle Bäume in einer Stufe

  function aktualisiereBaeume(fallback) {
    const kam = letzteKamera;
    const kp = kam ? kam.position : fallback;
    if (kam) setzeSicht(kam);
    for (const a of alleArten) a.n = 0;
    const [w0, w1] = STUFE_WEITE, u = UEBERBLENDUNG + 1;
    for (const d of baumDaten) {
      if (d.gesperrt) continue;
      const ab = Math.hypot(d.mitte.x - kp.x, d.mitte.z - kp.z);   // wie im Shader: waagrecht
      d.stufe = ab < w0 ? 0 : ab < w1 ? 1 : 2;
      // außerhalb des Sichtkegels weglassen – nahe Bäume bleiben wegen ihrer Schatten immer drin
      if (kam && ab > 70) { kugel.set(d.mitte, d.radius + 6); if (!sicht.intersectsSphere(kugel)) continue; }
      // in den Überblendzonen beide Stufen zeichnen (der Shader teilt die Pixel auf)
      const stufen = erzwungen !== null ? [erzwungen] : [];
      if (erzwungen === null) {
        if (ab < w0 + u) stufen.push(0);
        if (ab > w0 - u && ab < w1 + u) stufen.push(1);
        if (ab > w1 - u) stufen.push(2);
      }
      for (const st of stufen) {
        const a = d.art[st];
        a.lage.array.set(d.matrix, a.n * 16);
        a.n++;
      }
    }
    for (const a of alleArten) a.anzahl(a.n);
  }

  // ---------------------------------------------------------------- Bodenbewuchs (nah, Raster)
  const BEWUCHS = [
    { name: "Grass_Common_Short", hoehe: 0.9, anteil: 0.5 },
    { name: "Grass_Common_Tall", hoehe: 1.5, anteil: 0.24 },
    { name: "Grass_Wispy_Short", hoehe: 1.1, anteil: 0.08 },
    { name: "Flower_3_Group", hoehe: 0.8, anteil: 0.08 },
    { name: "Fern_1", hoehe: 1.2, anteil: 0.07 },
    { name: "Bush_Common_Flowers", hoehe: 2.2, anteil: 0.03 },
  ];
  // Drei Lagen um die Kamera. Die feine Lage (alle Arten) blendet über eine breite Zone aus; die groben Lagen
  // (vereinfachte Büschel …_LOD, ~35 Dreiecke) blenden innen dort ein, wo die feine ausblendet, und reichen bis ~480 m.
  // Breite Blendzonen → beim Fliegen wächst/schrumpft nichts merklich.
  const RINGE = [
    // feine Lage: alle Arten bis ~210 m; ab LOD_AB m zeigt jede Pflanze ihre vereinfachte Fassung (…_LOD)
    { raster: 3.5, innen: 0, aussen: 210, blende: 60, groesse: 1, lodAb: 70,
      arten: BEWUCHS.filter(b => !b.name.startsWith("Bush")).map(b => [b.name, b.anteil]) },
    // Blütenbüsche (groß und bunt → fielen beim Einwachsen auf): eigene grobe Lage bis ~420 m, gleiche Dichte wie früher
    { raster: 20, innen: 0, aussen: 620, blende: 150, groesse: 1, lodAb: 160, arten: [["Bush_Common_Flowers", 1]] },
    { raster: 7, innen: 150, aussen: 360, blende: 70, groesse: 1.7,
      arten: [["Grass_Common_Short_LOD", 0.6], ["Grass_Common_Tall_LOD", 0.3], ["Flower_3_Group_LOD", 0.1]] },
    { raster: 13, innen: 290, aussen: 650, blende: 150, groesse: 2.7, arten: [["Grass_Common_Short_LOD", 0.7], ["Grass_Common_Tall_LOD", 0.3]] },
  ];
  const bewuchsHoehe = Object.fromEntries(BEWUCHS.map(b => [b.name, b.hoehe]));
  const teileCache = {};
  for (const ring of RINGE) {
    ring.uRing = { value: new THREE.Vector3(ring.innen, ring.aussen, ring.blende) };
    const u = UEBERBLENDUNG;
    ring.lodNah = ring.lodAb ? { value: new THREE.Vector4(0, 0, ring.lodAb - u, ring.lodAb + u) } : OHNE_LOD();
    ring.lodFern = ring.lodAb ? { value: new THREE.Vector4(ring.lodAb - u, ring.lodAb + u, 1e9, 2e9) } : null;
    const zellen = Math.ceil((ring.aussen + ring.raster) / ring.raster);
    const zellZahl = Math.PI * zellen * zellen * 0.85;
    ring.liste = ring.arten.map(([name, anteil]) => {
      const basis = name.replace(/_LOD$/, "");
      teileCache[name] ??= modellTeile(name, bewuchsHoehe[basis], basis);
      const schatten = bewuchsHoehe[basis] > 2 && !!ring.lodAb;     // nur nahe Vollfassung großer Pflanzen
      const kapazitaet = Math.ceil(zellZahl * anteil * 1.3) + 60;
      const eintrag = { anteil, kapazitaet,
        art: erzeugeArt(szene, pflanzenTeile(teileCache[name], ring.uRing, ring.lodNah, schatten), kapazitaet, schatten) };
      if (ring.lodAb) {
        teileCache[name + "_LOD"] ??= modellTeile(name + "_LOD", bewuchsHoehe[basis], basis);
        eintrag.fern = erzeugeArt(szene, pflanzenTeile(teileCache[name + "_LOD"], ring.uRing, ring.lodFern, false), kapazitaet, false);
      }
      return eintrag;
    });
    ring.mitte = null;
  }
  let dichteFaktor = 1;              // Leistungsstufe: dünnt nur aus (verbleibende Büschel bleiben stehen)
  // Claude 24.12. (Leistung): Der Bewuchs liegt in KACHELN zu FELD × FELD Rasterpunkten. Eine Kachel wird einmal berechnet (Inhalt hängt nur vom Raster ab) und hält ihre
  // Matrizen je Art fertig hintereinander; Sichtkegel, Reichweite und Detailstufe werden je Kachel entschieden, nur in der Überblendzone je Pflanze. Vorher liefen bei jedem
  // Rasterschritt 11 700 Zellen durch eine Nachschlagetabelle, das meiste davon in einem einzigen Bild (gebremster Prozessor: 15 ms am Stück).
  RINGE.forEach((ring, n) => { ring.k0 = n * 10; ring.feld = Math.max(2, Math.round((n === 1 ? 60 : 30) / ring.raster)); ring.kacheln = new Map(); ring.nah = []; });
  function zelle(ring, gx, gz) {
    const k0 = ring.k0, R = ring.raster, x = (gx + hash(gx, gz, k0 + 1) - 0.5) * R, z = (gz + hash(gx, gz, k0 + 2) - 0.5) * R;
    if (hash(gx, gz, k0 + 9) > dichteFaktor) return null;      // dünner auf schwachen Geräten: gar nicht erst berechnen
    const h = hohen.hill(x, z), r = Math.hypot(x, z);
    if (!(h >= 0.8 && h <= 70                                   // kein Wasser, nicht hoch am Berg
      && !(r < 140 && hash(gx, gz, k0 + 7) < 0.85)            // Stadt: nur vereinzelt
      && !sperrOrte.some(o => Math.hypot(x - o.x, z - o.z) < 40)
      && !gesperrt(x, z)
      && hash(gx, gz, k0 + 3) <= 0.55 + hohen.wald(x, z) * 0.25)) return null;
    let wahl = hash(gx, gz, k0 + 4), k = 0;
    for (; k < ring.liste.length - 1; k++) { wahl -= ring.liste[k].anteil; if (wahl < 0) break; }
    const g = (0.75 + hash(gx, gz, k0 + 5) * 0.6) * ring.groesse;
    return { k, m: _zm.compose(_zp.set(x, h - 0.05 + optik(x, z, h), z), _zq.setFromAxisAngle(_zo, hash(gx, gz, k0 + 6) * 6.28), _zs.set(g, g, g)) };
  }
  const _zm = new THREE.Matrix4(), _zp = new THREE.Vector3(), _zq = new THREE.Quaternion(), _zo = new THREE.Vector3(0, 1, 0), _zs = new THREE.Vector3();
  function baueKachel(ring, kx, kz) {
    const F = ring.feld, je = ring.liste.map(() => []); let y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < F; i++) for (let j = 0; j < F; j++) { const c = zelle(ring, kx * F + i, kz * F + j); if (!c) continue; const l = je[c.k], el = c.m.elements; for (let q = 0; q < 16; q++) l.push(el[q]); y0 = Math.min(y0, el[13]); y1 = Math.max(y1, el[13]); }
    const s = F * ring.raster, x = (kx * F + (F - 1) / 2) * ring.raster, z = (kz * F + (F - 1) / 2) * ring.raster, halb = s * 0.7072, leer = y1 < y0;
    return { leer, je: je.map(l => l.length ? Float32Array.from(l) : null), x, z, halb, mitte: new THREE.Vector3(x, leer ? 0 : (y0 + y1) / 2, z), radius: leer ? 0 : Math.hypot(halb, (y1 - y0) / 2) + ring.groesse * 2.5 + 2 };
  }
  const schluessel = (kx, kz) => (kx + 5000) * 10000 + (kz + 5000);
  /** Kacheln in Reichweite bereitstellen, höchstens „hoechstens“ neue auf einmal (Rückgabe: fertig?) */
  function sammle(ring, kp, hoechstens) {
    const s = ring.feld * ring.raster, w = Math.ceil(ring.aussen / s) + 1, mx = Math.round(kp.x / s), mz = Math.round(kp.z / s); let neu = 0, fertig = true;
    if (ring.mitte && ring.mitte.x === mx && ring.mitte.z === mz && ring.voll) return true;
    ring.nah.length = 0;
    for (let i = -w; i <= w; i++) for (let j = -w; j <= w; j++) {
      const kx = mx + i, kz = mz + j, x = (kx * ring.feld + (ring.feld - 1) / 2) * ring.raster, z = (kz * ring.feld + (ring.feld - 1) / 2) * ring.raster, d = Math.hypot(x - kp.x, z - kp.z), rand = s * 1.42;
      if (d - rand > ring.aussen || d + rand < ring.innen) continue;
      const key = schluessel(kx, kz); let c = ring.kacheln.get(key);
      if (!c) { if (neu >= hoechstens) { fertig = false; continue; } neu++; c = baueKachel(ring, kx, kz); ring.kacheln.set(key, c); }
      if (!c.leer) ring.nah.push(c);
    }
    ring.mitte = { x: mx, z: mz }; ring.voll = fertig;
    if (ring.kacheln.size > 1400) for (const [key, c] of ring.kacheln) if (Math.hypot(c.x - kp.x, c.z - kp.z) > ring.aussen + 4 * s) ring.kacheln.delete(key);      // nur Fernes vergessen (vorher wurde alles auf einmal geleert)
    return fertig;
  }

  // Büschel im Sichtkegel zeichnen (Kugel um die Kachel, großzügiger Rand gegen Lücken am Bildrand)
  const bewuchsKugel = new THREE.Sphere(), zaehler = [], zaehlerFern = [];
  function zeichneRing(ring) {
    const kam = letzteKamera, kp = KAMERA_UNIFORM.value, L = ring.liste; if (kam) setzeSicht(kam);
    for (let k = 0; k < L.length; k++) zaehler[k] = zaehlerFern[k] = 0;
    const u = UEBERBLENDUNG + 8, nahBis = ring.lodAb ? ring.lodAb + u : Infinity, fernAb = ring.lodAb ? Math.max(0, ring.lodAb - u) : Infinity;      // Rand: gezeichnet wird bis zu fünf Bilder später
    for (const c of ring.nah) {
      const d = Math.hypot(c.x - kp.x, c.z - kp.z); if (d - c.halb > ring.aussen || d + c.halb < ring.innen) continue;      // dort hat der Schattierer alles auf null geschrumpft
      if (kam) { bewuchsKugel.center.copy(c.mitte); bewuchsKugel.radius = c.radius; if (!sicht.intersectsSphere(bewuchsKugel)) continue; }
      const nah = d - c.halb < nahBis, fern = d + c.halb > fernAb, einzeln = nah && fern;
      for (let k = 0; k < L.length; k++) {
        const m = c.je[k]; if (!m) continue; const e = L[k], n = m.length / 16;
        if (!einzeln) { const art = nah ? e.art : e.fern, z = nah ? zaehler : zaehlerFern; if (z[k] + n <= e.kapazitaet) { art.lage.array.set(m, z[k] * 16); z[k] += n; } continue; }
        for (let i = 0; i < m.length; i += 16) { const dp = Math.hypot(m[i + 12] - kp.x, m[i + 14] - kp.z);      // in der Überblendzone beide Fassungen (der Schattierer teilt die Pixel auf)
          if (dp < nahBis && zaehler[k] < e.kapazitaet) kopiere(m, i, e.art.lage.array, zaehler[k]++ * 16);
          if (dp > fernAb && zaehlerFern[k] < e.kapazitaet) kopiere(m, i, e.fern.lage.array, zaehlerFern[k]++ * 16); }
      }
    }
    for (let k = 0; k < L.length; k++) { L[k].art.anzahl(zaehler[k]); if (L[k].fern) L[k].fern.anzahl(zaehlerFern[k]); }
  }
  function kopiere(von, i, nach, j) { for (let q = 0; q < 16; q++) nach[j + q] = von[i + q]; }

  // ---------------------------------------------------------------- pro Bild
  // Claude 24.12.: reihum – je Bild EINE Lage (Bäume oder einer der vier Ringe) statt alles in jedem dritten Bild. Bei schnellem Umschauen alle sofort; der Sichtkegel ist 40° weiter als das Bild.
  let dran = 0, erstes = true; const letzteRicht = [0, 1, 2, 3, 4].map(() => new THREE.Vector3()), letzterOrt = [0, 1, 2, 3, 4].map(() => new THREE.Vector3(1e9, 0, 0)), _richt = new THREE.Vector3();
  function aktualisiere(dt, kamera) {
    const kam = letzteKamera, kp = KAMERA_UNIFORM.value.copy(kam ? kam.position : kamera); if (kam) kam.getWorldDirection(_richt);
    dran = (dran + 1) % 5;
    for (let q = 0; q < 5; q++) {
      const gedreht = kam && letzteRicht[q].dot(_richt) < 0.966, weg = letzterOrt[q].distanceToSquared(kp);      // 15°
      if (!(erstes || gedreht || weg > 900 || (q === dran && (weg > 0.04 || letzteRicht[q].dot(_richt) < 0.99998 || (q && !RINGE[q - 1].voll))))) continue;
      letzteRicht[q].copy(_richt); letzterOrt[q].copy(kp);
      if (q === 0) aktualisiereBaeume(kamera); else if (!leicht) { const ring = RINGE[q - 1]; sammle(ring, kp, erstes || weg > 900 ? 1e9 : 4); zeichneRing(ring); }
    }
    if (kam) erstes = false;
  }

  function setzeQualitaet(stufe) {
    // stufe 0 (niedrig) … 2 (hoch) … 3 (sehr hoch, Alex 12.12.: für starke Rechner): Original-/LOD1-Bäume nur
    // näher an der Kamera bzw. bei 3 deutlich weiter hinaus
    const st = Math.max(0, Math.min(3, stufe));
    if (!leicht) setzeBaumWeite([[45, 130], [90, 200], [150, 280], [240, 430]][st]); erstes = true;
    // Bewuchs: Raster bleibt fest (sonst springen alle Büschel); niedrige Stufen dünnen nur aus
    const df = [0.35, 0.65, 1, 1][st];
    if (df !== dichteFaktor) { dichteFaktor = df; vergiss(); }
  }

  // Sperrflächen, die erst nach dem Aufbau feststehen (z. B. Lavafeld aus quellen.js): Bäume, Bewuchs und
  // Baum-Kollision dort entfernen. fn(x, z) → true = gesperrt.
  const sperren = [], vergiss = () => { erstes = true; for (const r of RINGE) { r.mitte = null; r.voll = false; r.kacheln.clear(); r.nah.length = 0; } };
  function gesperrt(x, z) { for (const f of sperren) if (f(x, z)) return true; return false; }
  function sperre(fn) {
    sperren.push(fn);
    for (const d of baumDaten) if (fn(d.mitte.x, d.mitte.z)) d.gesperrt = true;
    for (const [k, liste] of hindernisRaster) hindernisRaster.set(k, liste.filter(o => !(o.art === "baum" && fn(o.x, o.z))));
    vergiss();
  }

  function info() {
    const stufen = [0, 0, 0]; for (const d of baumDaten) stufen[d.stufe]++;
    return { baeume: baeume.length, stufen, gezeichnet: alleArten.reduce((s, a) => s + a.n, 0), weite: STUFE_WEITE };
  }
  /** Nur das Gras einer Fläche weglassen (reine Zeichnung – Bäume und ihre Kollision bleiben). */
  function sperreBewuchs(fn) { sperren.push(fn); vergiss(); }
  /** Standorte von Bäumen und Felsen mit Platzbedarf (baeche.js lässt Bach und Lava darum herumfließen). */
  const hindernisOrte = () => hindernisse.map(o => ({ x: o.x, z: o.z, r: o.art === "baum" ? 5 : Math.max(o.rx, o.rz || o.rx) + 3 }));
  return { aktualisiere, setzeQualitaet, anzahlBaeume: baeume.length, kronen: () => baeume.map((b) => ({ x: b.x, z: b.z, y: b.yOptik, r: b.groesse * (b.nadel ? 2.4 : 3.4), h: b.groesse * (b.nadel ? 13 : 11) })), info, erzwingeStufe: (s) => { erzwungen = s; }, kollidiert, sperre, sperreBewuchs, hindernisOrte, istGesperrt: gesperrt };
}
