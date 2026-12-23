// wiese.js – dichtes Gras aus einzelnen Halmen rund um die Kamera (Claude 23.12.2026, Grafikpaket 4; reine Zeichnung, nur im Browser).
// Ein Quadrat voller Büschel wandert mit der Kamera; wo jedes steht, wie hoch der Boden ist und welche Farbe die Wiese dort hat, liest der
// Schattierer aus zwei Karten der ganzen Welt. Wege, Häuser, Bäche, Lava, Strand und Fels bleiben frei. Wind, Luftzug der Drachen und
// Brandspuren wirken wie auf die übrigen Pflanzen. Aus größerer Höhe unsichtbar – dann wird gar nichts gezeichnet.

import * as THREE from "three";
import { LUFT, LUFT_ANZAHL } from "./luftzug.js";
import { SPUR_GLSL, spurUniformsEinhaengen } from "./spur.js";

const N = 1024, WEITE = 1280;                              // Karte: 1,25 m je Punkt
export const WIESE_EBENE = 1;                               // eigene Zeichenebene: das Spiegelbild im See lässt die Halme weg

export function erzeugeWiese({ szene, welt, stadt }) {
  const { hoehe, netz } = welt.gelaendeNetz, { haeuser, markt } = stadt, seg = welt.gelaendeNetz.segmente, gr = welt.gelaendeNetz.groesse;
  const fa = netz.geometry.getAttribute("color"), h16 = new Uint16Array(N * N), farbe = new Uint8Array(N * N * 4), halb = THREE.DataUtils.toHalfFloat, gesperrt = welt.pflanzen.istGesperrt;
  const s = gr / seg, zeile = seg + 1, f = [0, 0, 0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N - 0.5) * WEITE, z = ((j + 0.5) / N - 0.5) * WEITE, k = j * N + i, gx = (x + gr / 2) / s, gz = (z + gr / 2) / s, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    const a = iz * zeile + ix, w = [(1 - fx) * (1 - fz), fx * (1 - fz), (1 - fx) * fz, fx * fz], e = [a, a + 1, a + zeile, a + zeile + 1];
    for (let c = 0; c < 3; c++) f[c] = w[0] * fa.array[e[0] * 3 + c] + w[1] * fa.array[e[1] * 3 + c] + w[2] * fa.array[e[2] * 3 + c] + w[3] * fa.array[e[3] * 3 + c];
    const h = hoehe(x, z); h16[k] = halb(h);
    let d = Math.min(1, Math.max(0, (f[1] - Math.max(f[0], f[2]) - 0.02) / 0.07)); if (h < 1.5) d *= Math.max(0, (h - 1.0) / 0.5);
    if (d > 0) {
      const dx = x - markt.x, dz = z - markt.z, r = Math.hypot(dx, dz);
      if (r < 190) { const weg = Math.min(Math.abs(dx) < Math.abs(dz) ? Math.abs(dx) : Math.abs(dz), Math.abs(r - 62) + 0.4, Math.abs(r - 112) + 0.4); d *= Math.min(1, Math.max(0, (weg - 3.4) / 1.6)) * Math.min(1, Math.max(0, (r - 26) / 1.5)); }
      if (d > 0 && gesperrt(x, z)) d = 0;
    }
    farbe[k * 4] = Math.sqrt(Math.max(0, f[0])) * 255; farbe[k * 4 + 1] = Math.sqrt(Math.max(0, f[1])) * 255; farbe[k * 4 + 2] = Math.sqrt(Math.max(0, f[2])) * 255; farbe[k * 4 + 3] = d * 255;
  }
  for (const h of haeuser) {                                 // Grundrisse der Bauten freihalten
    const kb = h.kasten ? h.kasten.hb + 0.5 : (h.halbmesser || 3), kt = h.kasten ? h.kasten.ht + 0.5 : (h.halbmesser || 3), R = Math.hypot(kb, kt) + 1.3, cs = Math.cos(h.rotationY || 0), sn = Math.sin(h.rotationY || 0);
    const zu = (v) => Math.floor((v / WEITE + 0.5) * N); for (let j = zu(h.position.z - R); j <= zu(h.position.z + R); j++) for (let i = zu(h.position.x - R); i <= zu(h.position.x + R); i++) { const x = ((i + 0.5) / N - 0.5) * WEITE - h.position.x, z = ((j + 0.5) / N - 0.5) * WEITE - h.position.z; if (Math.abs(x * cs - z * sn) < kb && Math.abs(x * sn + z * cs) < kt) farbe[(j * N + i) * 4 + 3] = 0; }
  }
  const tH = new THREE.DataTexture(h16, N, N, THREE.RedFormat, THREE.HalfFloatType), tF = new THREE.DataTexture(farbe, N, N); for (const t of [tH, tF]) { t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; }

  // Büschel: 6 Halme, je zwei Abschnitte, nach oben spitz; aHalm = Höhe am Halm 0…1, Kennzahl
  const g = new THREE.InstancedBufferGeometry(), P = [], A = [], I = []; let zz = 4242; const zu = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
  for (let b = 0; b < 6; b++) { const w = b / 6 * 6.283 + zu(), r = 0.05 + 0.24 * zu(), x = Math.cos(w) * r, z = Math.sin(w) * r, q = zu() * 6.283, br = 0.008 + 0.007 * zu(), hh = 0.65 + 0.5 * zu(), nx = (zu() - 0.5) * 0.5, nz = (zu() - 0.5) * 0.5, o = P.length / 3, k = zu();
    for (const [t, m] of [[0, 1], [0.55, 0.78]]) for (const sd of [-1, 1]) { P.push(x + Math.cos(q) * br * sd * m + nx * t * t, hh * t, z + Math.sin(q) * br * sd * m + nz * t * t); A.push(t, k); } P.push(x + nx, hh, z + nz); A.push(1, k); I.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4); }
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("aHalm", new THREE.Float32BufferAttribute(A, 2)); g.setAttribute("normal", new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(I);
  const MAX = 64000, ort = new Float32Array(MAX * 4); for (let i = 0; i < ort.length; i++) ort[i] = zu(); g.setAttribute("iOrt", new THREE.InstancedBufferAttribute(ort, 4)); g.instanceCount = 0;
  const U = { uWH: { value: tH }, uWF: { value: tF }, uWK: { value: new THREE.Vector3() }, uWR: { value: 40 }, uLuft: LUFT };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U); spurUniformsEinhaengen(sh);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>
      attribute vec2 aHalm; attribute vec4 iOrt; uniform sampler2D uWH; uniform sampler2D uWF; uniform vec3 uWK; uniform float uWR; uniform vec4 uLuft[${LUFT_ANZAHL}]; varying vec3 vGras; varying float vHoch;${SPUR_GLSL}
      float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float wR(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <beginnormal_vertex>", `float wRR = uWR * (iOrt.z * 7.0 - floor(iOrt.z * 7.0) < 0.62 ? 0.36 : 1.0), wW = wRR * 2.0; vec2 wO = uWK.xz + mod(iOrt.xy * wW - uWK.xz, wW) - wRR;       /* zwei Drittel der Büschel stehen dicht um die Kamera */ vec2 wU = wO / ${WEITE.toFixed(1)} + 0.5; float wH = texture2D(uWH, wU).r, wE = ${(1.5 / WEITE).toFixed(6)};
        vec3 objectNormal = normalize(vec3(texture2D(uWH, wU - vec2(wE, 0.0)).r - texture2D(uWH, wU + vec2(wE, 0.0)).r, 3.0, texture2D(uWH, wU - vec2(0.0, wE)).r - texture2D(uWH, wU + vec2(0.0, wE)).r)); vec4 wF = texture2D(uWF, wU);`)
      .replace("#include <begin_vertex>", `float wD = distance(vec3(wO.x, wH, wO.y), uWK); vec4 wS = spurBei(wO); float wDi = wF.a * (1.0 - smoothstep(0.08, 0.3, wS.r)), wM = wR(wO / 11.0 + 7.3), wG = wR(wO / 60.0) * 0.6 + wR(wO / 27.0) * 0.4;
        float wS0 = step(iOrt.z, wDi * 1.02 - 0.02) * (1.0 - smoothstep(wRR * 0.62, wRR * 0.98, distance(wO, uWK.xz)) * step(wRR, uWR * 2.0)) * step(${"0.004"}, wDi);
        float wHo = mix(0.13, 0.36, wR(wO / 6.0 + 3.0)) * (0.7 + 0.6 * iOrt.w) * wS0 * mix(1.0, 0.72, smoothstep(0.62, 0.85, wG)), wDr = iOrt.w * 40.0; float cw = cos(wDr), sw = sin(wDr);
        vec3 transformed = vec3(position.x * cw - position.z * sw, position.y, position.x * sw + position.z * cw); transformed.xz *= (1.1 + 1.5 * smoothstep(8.0, uWR, wD)) * step(0.001, wS0); transformed.y *= wHo; float t2 = aHalm.x * aHalm.x;
        float wW1 = sin(uSpurZeit * 1.7 + wO.x * 0.16 + wO.y * 0.11) * 0.5 + 0.5, wW2 = sin(uSpurZeit * 5.3 + iOrt.w * 30.0 + wO.x * 0.9); transformed.xz += vec2(0.92, 0.36) * t2 * wHo * (0.16 + 0.42 * wW1 * wR(wO / 14.0 - uSpurZeit * 0.35) + 0.07 * wW2);
        for (int i = 0; i < ${LUFT_ANZAHL}; i++) { vec4 lu = uLuft[i]; if (lu.z < 0.01) continue; vec2 we = wO - lu.xy; float ra = length(we), kr = lu.z * exp(-ra * ra / (lu.w * lu.w)); transformed.xz += we / max(ra, 0.5) * kr * t2 * wHo * (1.3 + 0.5 * sin(uSpurZeit * 13.0 - ra * 1.5)); transformed.y *= 1.0 - 0.6 * kr * aHalm.x; }
        transformed.y *= 1.0 - 0.45 * smoothstep(0.1, 0.4, wS.g); transformed += vec3(wO.x, wH - 0.02, wO.y);
        vec3 wC = wF.rgb * wF.rgb * (0.88 + 0.24 * wG); wC = mix(wC, wC * vec3(1.12, 1.06, 0.78), smoothstep(0.62, 0.85, wG) * 0.6) * (0.93 + 0.14 * wM); wC *= mix(vec3(0.94, 1.0, 0.86), vec3(1.16, 1.06, 0.92), fract(iOrt.w * 7.0 + aHalm.y));
        vGras = mix(wC * vec3(0.62, 0.70, 0.55), wC * vec3(1.55, 1.68, 1.05), aHalm.x * (0.5 + 0.5 * fract(aHalm.y * 5.0))) * (0.82 + 0.36 * fract(aHalm.y * 11.0 + iOrt.w * 3.0)); vGras = mix(vGras, vGras * vec3(0.5, 0.38, 0.22), smoothstep(0.01, 0.1, wS.r)); vHoch = aHalm.x;`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vGras; varying float vHoch;").replace("#include <color_fragment>", "diffuseColor.rgb = vGras;")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;")
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.a = 0.15;");      // Kennung fürs Nachbild: auf pixelbreiten Halmen ist die Verdeckung nicht berechenbar (schwarze Halme)
  };
  mat.wieseHoehe = tH; mat.wieseFarbe = tF;                  // main.js entsorgeWelt gibt Texturen frei, die am Material hängen
  const mesh = new THREE.Mesh(g, mat); mesh.name = "Wiese"; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; mesh.layers.set(WIESE_EBENE); szene.add(mesh);
  let zahl = 0;
  return {
    aktualisiere(kamera) { const p = kamera.position; if (!zahl || Math.abs(p.x) > WEITE / 2 - 60 || Math.abs(p.z) > WEITE / 2 - 60) { mesh.visible = false; return; } mesh.visible = p.y - hoehe(p.x, p.z) < U.uWR.value * 0.7; U.uWK.value.copy(p); },
    /** Büschel und Reichweite je Grafikstufe (0 = keine) */
    setze(n, reichweite) { zahl = Math.min(MAX, n); g.instanceCount = zahl; U.uWR.value = reichweite; if (!zahl) mesh.visible = false; },
    info: () => ({ zahl, sichtbar: mesh.visible }), mesh,
  };
}
