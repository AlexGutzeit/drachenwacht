// stadtleben.js – Leben in der Stadt (Claude 23.12.2026, Grafikpaket 3; REINE ZEICHNUNG, nur im Browser):
// echte Obstbäume und Gartenpflanzen, Bewohner (spazieren, fliehen, löschen mit Eimern vom Marktbrunnen), Vogelschwärme, Rauch aus den
// Schornsteinen, Laternen und Licht in den Fenstern, Wäscheleinen, Pfützen nach dem Löschen, Asche und Glut in der Luft.
// Nichts davon wirkt im Spiel: Die Löschkette löscht nicht, kein Vogel und keine Laterne hat eine Kollision. Gelesen werden nur
// haus.zustand / feuer / naesse und die Orte der Drachen. Eigener Zufall – die Zufallsfolge des Spiels bleibt unberührt.

import * as THREE from "three";
import { mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
import { LICHT, beiTageszeit } from "./tageszeit.js";
import { pflanzeGruppe } from "./vegetation.js";
import { FENSTERLICHT } from "./bauwerke.js";
import { erzeugeBewohner } from "./bewohner.js";

let zz = 90417; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall();
function ohneSpielZufall(fn) { const alt = Math.random; Math.random = zufall; try { return fn(); } finally { Math.random = alt; } }

const VORMULT = { transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const RAUSCH = `float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float r2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`;

/** frei(x, z) → true, wo Bach, Lava usw. liegen (dort weiden keine Schafe) */
export function erzeugeStadtleben({ szene, stadt, hohen, frei }) { return ohneSpielZufall(() => baue({ szene, stadt, hohen, frei })); }

function baue({ szene, stadt, hohen, frei }) {
  let regen = 0;                                            // Gewitter: Pfützen stehen überall
  const gruppe = new THREE.Group(); gruppe.name = "Stadtleben"; szene.add(gruppe);
  const { haeuser, markt, zierde } = stadt, brunnen = stadt.brunnen.position;
  const wohn = haeuser.filter(h => h.brennbar);
  const boden = (x, z) => Math.max(hohen.hill(x, z), 0) + 0.2;
  const tritt = (x, z) => Math.max(hohen.hill(x, z), 0) + (stadt.aufWeg && stadt.aufWeg(x, z) ? 0.21 : 0.03);      // Füße: das Pflaster liegt 0,2 m über dem Gelände, der Rasen nicht (24.12.)
  const U = { uZeit: { value: 0 }, uNacht: { value: 0 }, uHell: { value: new THREE.Vector3(1, 1, 1) }, uDunkel: { value: new THREE.Vector3(0.6, 0.65, 0.75) }, uSonne: LICHT.uSonne, uSpHorizont: LICHT.uSpHorizont, uSpZenit: LICHT.uSpZenit, uGlanz: LICHT.uGlanz };
  const ab = beiTageszeit((t) => { const h = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(), d = new THREE.Color(t.himmelLicht).convertLinearToSRGB(), k = t.helle ?? 1; U.uHell.value.set(h.r, h.g, h.b).multiplyScalar(k); U.uDunkel.value.set(d.r, d.g, d.b).multiplyScalar(k); regen = t.regen || 0; const n = t.lampen ?? 0; U.uNacht.value = n; FENSTERLICHT.value = n; });
  let zeit = 0, anteil = 1;

  /** Netz aus vielen gleichen Flächen mit eigenen Angaben je Stück */
  function lage(anzahl, felder, vs, fs, ordnung, ecken = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], extra = {}) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(ecken, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    const at = {}, kopf = Object.entries(felder).map(([n, k]) => { at[n] = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * k), k).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at[n]); return `attribute vec${k} ${n};`; }).join(" ");
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, ...VORMULT, ...extra, vertexShader: `${kopf} varying vec2 vUv; varying vec4 vP; uniform float uZeit; uniform float uNacht; ${RAUSCH} ${vs}`, fragmentShader: `varying vec2 vUv; varying vec4 vP; uniform float uZeit; uniform float uNacht; uniform vec3 uHell; uniform vec3 uDunkel; ${RAUSCH} ${fs}` }));
    m.frustumCulled = false; m.renderOrder = ordnung; gruppe.add(m); return { m, g, at, anzahl };
  }

  // ================================================================ Bäume und Gartenpflanzen
  const gruen = [];
  if (zierde && zierde.baeume.length) {
    gruen.push(pflanzeGruppe(gruppe, zierde.baeume.filter(b => !b.bluete).map(b => ({ ...b, g: b.r / 2 })), { arten: ["CommonTree_3", "CommonTree_4", "CommonTree_5"], hoehe: 6.6, baum: true, lodAb: 110 }));
    gruen.push(pflanzeGruppe(gruppe, zierde.baeume.filter(b => b.bluete).map(b => ({ ...b, g: b.r / 2 })), { arten: ["CommonTree_4", "CommonTree_5"], hoehe: 6.2, baum: true, bluete: true, lodAb: 110 }));
    const K = zierde.kraut; const teil = (a, b) => K.filter(k => k.sorte >= a && k.sorte < b);
    gruen.push(pflanzeGruppe(gruppe, teil(0, 2), { arten: ["Bush_Common"], hoehe: 0.75, lodAb: 60, nurBis: 190 }));
    gruen.push(pflanzeGruppe(gruppe, teil(2, 4), { arten: ["Fern_1"], hoehe: 0.8, lodAb: 60, nurBis: 190 }));
    gruen.push(pflanzeGruppe(gruppe, teil(4, 6), { arten: ["Flower_3_Group", "Flower_4_Group"], hoehe: 0.75, lodAb: 60, nurBis: 190 }));
  }

  // ================================================================ Laternen (Pfosten, Glut, Lichtfleck am Boden)
  const lampen = [];
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); for (const r of [33, 47, 78, 94, 128]) { const seite = (Math.round(r / 10) + k) % 2 ? 5.4 : -5.4; lampen.push([markt.x + c * r - s * seite, markt.z + s * r + c * seite]); } }
  for (const rr of [62, 112]) for (let i = 0; i < (rr > 100 ? 16 : 8); i++) { const a = (i + 0.5) / (rr > 100 ? 16 : 8) * Math.PI * 2, r = rr + (i % 2 ? 4.9 : -4.9); lampen.push([markt.x + Math.cos(a) * r, markt.z + Math.sin(a) * r]); }
  const lampenOk = lampen.filter(([x, z]) => !haeuser.some(h => Math.hypot(h.position.x - x, h.position.z - z) < (h.halbmesser || 4) + 0.6));
  {
    const teile = [new THREE.CylinderGeometry(0.07, 0.11, 3.3, 6).translate(0, 1.65, 0), new THREE.BoxGeometry(0.62, 0.07, 0.07).translate(0.28, 3.25, 0), new THREE.ConeGeometry(0.25, 0.22, 6).translate(0.55, 3.18, 0), new THREE.CylinderGeometry(0.17, 0.12, 0.05, 6).translate(0.55, 2.72, 0)].map(g => { g.deleteAttribute("uv"); return g; });
    const im = new THREE.InstancedMesh(mergeGeometries(teile), new THREE.MeshStandardMaterial({ color: 0x3a2f27, roughness: 0.8 }), lampenOk.length), m = new THREE.Matrix4(); im.castShadow = true; im.frustumCulled = false;
    const glut = lage(lampenOk.length, { iOrt: 4 }, `void main() { vUv = position.xy * 2.0; float f = 0.92 + 0.08 * sin(uZeit * 7.0 + iOrt.w * 40.0) * sin(uZeit * 3.1 + iOrt.w * 17.0); vP = vec4(f, 0.0, 0.0, 0.0); vec4 mv = viewMatrix * vec4(iOrt.xyz, 1.0); mv.xyz *= 1.0 - 0.3 / max(-mv.z, 1.0); mv.xy += position.xy * (0.55 + 2.2 * uNacht); gl_Position = projectionMatrix * mv; }`,
      `void main() { float r = length(vUv), d = max(0.0, 1.0 - r); float g = (uNacht > 0.01 ? 1.0 : 0.0) * vP.x; float a = pow(d, 5.0) * 1.6 + pow(d, 2.2) * 0.26 * uNacht; a *= g; if (a < 0.004) discard; gl_FragColor = vec4(mix(vec3(1.0, 0.52, 0.16), vec3(1.0, 0.88, 0.60), smoothstep(0.55, 0.95, d)) * a, a * 0.25); }`, 12);
    const fleck = lage(lampenOk.length, { iOrt: 4 }, `void main() { vUv = position.xz * 2.0; vP = vec4(0.94 + 0.06 * sin(uZeit * 7.0 + iOrt.w * 40.0)); vec3 p = iOrt.xyz + vec3(position.x, 0.0, position.z) * 13.0; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      `void main() { float d = max(0.0, 1.0 - length(vUv)); float a = pow(d, 2.0) * 0.42 * uNacht * vP.x; if (a < 0.003) discard; gl_FragColor = vec4(vec3(1.0, 0.56, 0.22) * a, 0.0); }`, 4, [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    lampenOk.forEach(([x, z], i) => { const w = zufall() * 6.28, y = boden(x, z); m.makeRotationY(w).setPosition(x, y - 0.1, z); im.setMatrixAt(i, m); const s = zufall(), lx = x + Math.cos(w) * 0.55, lz = z - Math.sin(w) * 0.55; glut.at.iOrt.setXYZW(i, lx, y + 2.85, lz, s); fleck.at.iOrt.setXYZW(i, lx, y + 0.12, lz, s); });
    glut.g.instanceCount = fleck.g.instanceCount = lampenOk.length; gruppe.add(im);
  }

  // ================================================================ Wäscheleinen: Tücher wehen im Schattierer
  {
    const tuch = [], holz = [], farben = [0xece6d8, 0xd9d2c2, 0x9fb2c4, 0xb8705c, 0xe3d3a4, 0x8b9a78]; let leinen = 0; const c = new THREE.Color();
    for (const h of wohn) {
      if (leinen >= 16 || h.art === "kirche" || zufall() > 0.5) continue;
      const w = zufall() * 6.28, r = (h.halbmesser || 5) + 2.6, mx = h.position.x + Math.cos(w) * r, mz = h.position.z + Math.sin(w) * r, q = w + Math.PI / 2, L = zw(4.5, 7), cs = Math.cos(q), sn = Math.sin(q);
      const enden = [-1, 1].map(s => [mx + cs * s * L / 2, mz + sn * s * L / 2]); if (enden.some(([x, z]) => stadt.aufWeg(x, z) || haeuser.some(o => o !== h && Math.hypot(o.position.x - x, o.position.z - z) < (o.halbmesser || 4) + 1) || zierde.baeume.some(b => Math.hypot(b.x - x, b.z - z) < 3.4))) continue;
      leinen++; const y0 = Math.max(...enden.map(e => boden(...e))) + 2.05;
      for (const [x, z] of enden) { const y = boden(x, z); holz.push(new THREE.CylinderGeometry(0.05, 0.07, y0 - y + 0.3, 5).translate(x, (y0 + y) / 2, z)); }
      holz.push(new THREE.CylinderGeometry(0.012, 0.012, L, 3).rotateZ(Math.PI / 2).rotateY(-q).translate(mx, y0 + 0.02, mz));
      for (let u = -L / 2 + 0.5; u < L / 2 - 0.6;) { const b = zw(0.45, 1.15), hoch = zw(0.55, 1.35), g = new THREE.PlaneGeometry(b, hoch, 4, 5).translate(0, -hoch / 2, 0), n = g.attributes.position.count; g.deleteAttribute("uv");
        c.set(farben[Math.floor(zufall() * farben.length)]); g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); const z0 = zufall() * 9; g.setAttribute("aWeh", new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, (_, i) => i % 2 ? z0 : -g.attributes.position.getY(i >> 1)), 2));
        g.rotateY(-q).translate(mx + cs * (u + b / 2), y0, mz + sn * (u + b / 2)); tuch.push(g); u += b + zw(0.08, 0.4); }
    }
    if (tuch.length) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
      mat.onBeforeCompile = (s) => { s.uniforms.uZeit = U.uZeit; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aWeh; uniform float uZeit;").replace("#include <begin_vertex>", `#include <begin_vertex>
        { float t = uZeit * 2.3 + aWeh.y + transformed.x * 0.7, st = 0.55 + 0.45 * sin(uZeit * 0.45 + transformed.z * 0.05); transformed.xz += vec2(0.92, 0.36) * aWeh.x * (0.30 * st + 0.13 * sin(t) + 0.06 * sin(t * 2.3 + aWeh.x * 5.0)); transformed.y += aWeh.x * aWeh.x * 0.10 * st; }`); };
      const netz = new THREE.Mesh(mergeGeometries(tuch), mat), gest = new THREE.Mesh(mergeGeometries(holz), new THREE.MeshStandardMaterial({ color: 0x6d5138, roughness: 0.95 })); netz.castShadow = gest.castShadow = true; netz.frustumCulled = false; gruppe.add(netz, gest);
    }
  }

  // ================================================================ Rauch aus den Schornsteinen heiler Häuser
  const BALLEN = 9, kamine = [], schlote = new Map(), _v = new THREE.Vector3();
  for (const h of wohn) {
    const netz = h.teile && h.teile[0]; if (!netz || h.art === "kirche" || zufall() > 0.72) continue;
    if (!schlote.has(netz.geometry)) {                                      // höchster gemauerter Punkt des Modells (Backstein/Stein) = Schornstein
      const p = netz.geometry.getAttribute("position"), f = netz.geometry.getAttribute("aBwFarbe"); let oben = -1; const pk = [];
      if (f) for (let i = 0; i < p.count; i++) { const art = Math.floor(Math.round(f.getW(i) * 255) / 8); if (art === 4 || art === 5 || art === 9) { oben = Math.max(oben, p.getY(i)); pk.push(i); } }
      netz.geometry.computeBoundingBox(); let ort = null; if (oben > netz.geometry.boundingBox.max.y * 0.72) { let n = 0; ort = new THREE.Vector3(); for (const i of pk) if (p.getY(i) > oben - 0.25) { ort.x += p.getX(i); ort.z += p.getZ(i); n++; } ort.set(ort.x / n, oben, ort.z / n); }
      schlote.set(netz.geometry, ort);
    }
    const ort = schlote.get(netz.geometry); if (!ort) continue; netz.updateWorldMatrix(true, false); _v.copy(ort).applyMatrix4(netz.matrixWorld); kamine.push({ h, x: _v.x, y: _v.y, z: _v.z, s: 1 });
  }
  const kaminRauch = lage(Math.max(1, kamine.length * BALLEN), { iOrt: 3, iForm: 3 }, `
    void main() { float l = fract(uZeit / 9.0 + iForm.x), z = iForm.y; vec3 p = iOrt + vec3(2.4, 0.0, 0.9) * l * 9.0 * mix(0.12, 0.62, l) + vec3(sin(z * 40.0 + l * 6.0), 0.0, cos(z * 31.0 + l * 5.0)) * l * 0.9; p.y += (1.0 - pow(1.0 - l, 1.6)) * (7.5 + 3.0 * z);
      float w = z * 20.0 + l * 1.4, g = mix(0.55, 4.6, pow(l, 0.8)); vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += mat2(cos(w), -sin(w), sin(w), cos(w)) * position.xy * g; vUv = position.xy * 2.0; vP = vec4(l, z, iForm.z * smoothstep(3.0, 14.0, -mv.z), 0.0); gl_Position = iForm.z > 0.01 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `
    void main() { float n = r2(vUv * 1.6 + vP.y * 40.0) * 0.6 + r2(vUv * 3.9 - vP.y * 21.0 - uZeit * 0.1) * 0.4; float a = smoothstep(0.0, 0.95, (1.0 - length(vUv)) * 1.15 + (n - 0.5) * 1.5 - 0.08) * smoothstep(0.0, 0.06, vP.x) * pow(1.0 - vP.x, 1.5) * 0.34 * vP.z; if (a < 0.006) discard;
      gl_FragColor = vec4(mix(uDunkel * 0.62, uHell * 0.98, clamp(0.45 + vUv.y * 0.25 + (n - 0.5), 0.0, 1.0)) * a, a); }`, 10);
  kamine.forEach((k, i) => { for (let j = 0; j < BALLEN; j++) { const q = i * BALLEN + j; kaminRauch.at.iOrt.setXYZ(q, k.x, k.y, k.z); kaminRauch.at.iForm.setXYZ(q, (j + zufall() * 0.5) / BALLEN, zufall(), 1); } }); kaminRauch.g.instanceCount = kamine.length * BALLEN;

  // ================================================================ Pfützen: nach dem Löschen steht das Wasser rund ums Haus und spiegelt den Himmel
  const JE_HAUS = 7, pfuetzen = [];
  for (const h of wohn) { const st = []; for (let i = 0; i < JE_HAUS; i++) { const a = zufall() * 6.28, r = (h.halbmesser || 5) * zw(0.75, 1.0) + zw(0.8, 4.2), x = h.position.x + Math.cos(a) * r, z = h.position.z + Math.sin(a) * r, y = boden(x, z);
    st.push({ x, y, z, nx: hohen.hill(x - 1, z) - hohen.hill(x + 1, z), nz: hohen.hill(x, z - 1) - hohen.hill(x, z + 1), g: zw(2.4, 5.4), k: zufall() }); } pfuetzen.push({ h, st, voll: 0, nass: 0 }); }
  const pf = lage(wohn.length * JE_HAUS, { iOrt: 4, iForm: 4 }, `varying vec3 vWelt; void main() { vUv = position.xz * 2.0; vP = iForm; vec3 p = iOrt.xyz + vec3(position.x, 0.0, position.z) * iOrt.w; p.y += position.x * iOrt.w * -iForm.x * 0.5 + position.z * iOrt.w * -iForm.y * 0.5 + 0.06; vWelt = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`, `
    varying vec3 vWelt; uniform vec3 uSonne; uniform vec3 uSpHorizont; uniform vec3 uSpZenit; uniform vec3 uGlanz;
    void main() { float r = length(vUv), n = r2(vUv * 1.7 + vP.z * 60.0) * 0.65 + r2(vUv * 4.1 - vP.z * 30.0) * 0.35; float f = (1.0 - r) * 1.1 + (n - 0.5) * 1.3 - mix(0.95, 0.12, vP.w); float nass = smoothstep(-0.30, 0.05, f), wasser = smoothstep(0.04, 0.12, f); if (nass < 0.01) discard;
      vec3 V = normalize(cameraPosition - vWelt); vec2 rip = vec2(r2(vWelt.xz * 2.2 + uZeit * 0.7), r2(vWelt.zx * 2.2 - uZeit * 0.6)) - 0.5; vec3 N = normalize(vec3(rip.x * 0.05, 1.0, rip.y * 0.05)), R = reflect(-V, N);
      float fr = 0.10 + 0.90 * pow(1.0 - max(dot(N, V), 0.0), 3.0); vec3 himmel = mix(uSpHorizont, uSpZenit, pow(clamp(R.y, 0.0, 1.0), 0.55)); vec3 c = mix(vec3(0.10, 0.085, 0.07), himmel, fr) + uGlanz * pow(max(dot(R, normalize(uSonne)), 0.0), 220.0) * 1.6;
      float aW = wasser * 0.90, aN = nass * 0.42 * (1.0 - wasser); gl_FragColor = vec4(c * aW, aW + aN); }`, 3, [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

  // ================================================================ Vögel: Tauben um den Kirchturm, Krähen über den Wiesen, Möwen weiter draußen
  const kirche = haeuser.find(h => h.art === "kirche"), kx = kirche ? kirche.position.x : markt.x, kz = kirche ? kirche.position.z : markt.z, ky = boden(kx, kz);
  const SCHWAERME = [{ n: 26, x: kx, y: ky + (kirche ? kirche.hoehe * 0.72 : 20), z: kz, r: 17, v: 9, g: 0.75, f: [0.42, 0.44, 0.50], drift: 7 }, { n: 16, x: markt.x - 78, y: ky + 34, z: markt.z + 66, r: 26, v: 8, g: 1.0, f: [0.07, 0.07, 0.08], drift: 34 }, { n: 14, x: markt.x + 92, y: ky + 46, z: markt.z - 58, r: 30, v: 8, g: 1.05, f: [0.09, 0.085, 0.09], drift: 40 }];
  const VN = SCHWAERME.reduce((s, q) => s + q.n, 0);
  const VU = { uZeit: U.uZeit, uHell: U.uHell, uDunkel: U.uDunkel, uOrt: { value: SCHWAERME.map(q => new THREE.Vector4(q.x, q.y, q.z, 0)) }, uFarbe: { value: SCHWAERME.map(q => new THREE.Vector3(...q.f)) } };
  {
    const g = new THREE.InstancedBufferGeometry();       // Rumpf + zwei Flügel mit Knick; x = Spannweite, z = Flugrichtung
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.05, 0.5, 0.10, 0, 0, -0.10, 0, 0, 0, 0, -0.55, 0.07, 0, 0.22, 0.07, 0, -0.16, 0.55, 0, 0.16, 0.50, 0, -0.18, 1.05, 0, -0.14, -0.07, 0, 0.22, -0.07, 0, -0.16, -0.55, 0, 0.16, -0.50, 0, -0.18, -1.05, 0, -0.14, 0.16, 0, -0.75, -0.16, 0, -0.75], 3));
    g.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 6, 7, 8, 9, 11, 10, 10, 11, 12, 11, 13, 12, 3, 14, 15]); g.instanceCount = VN;
    const a = new Float32Array(VN * 4), b = new Float32Array(VN * 4); let i = 0; SCHWAERME.forEach((q, s) => { for (let k = 0; k < q.n; k++, i++) { a.set([s, q.r * zw(0.65, 1.3), zw(-3.5, 4.5), zw(0, 1.9) + (k % 3) * 0.5], i * 4); b.set([q.v * zw(0.92, 1.08), zufall() * 6.28, q.g * zw(0.85, 1.12), zufall()], i * 4); } });
    g.setAttribute("iA", new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute("iB", new THREE.InstancedBufferAttribute(b, 4));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: VU, side: THREE.DoubleSide, fog: false, toneMapped: false, vertexShader: `attribute vec4 iA; attribute vec4 iB; uniform float uZeit; uniform vec4 uOrt[3]; uniform vec3 uFarbe[3]; varying vec3 vF; varying float vO;
      vec3 bahn(float t, vec4 o) { float w = t * iB.x / iA.y + iA.w + 0.35 * sin(t * 0.31 + iB.y); float r = iA.y * (1.0 + 0.28 * sin(t * 0.43 + iB.y) + 1.5 * o.w); return o.xyz + vec3(cos(w) * r, iA.z + 2.0 * sin(t * 0.7 + iB.y) + o.w * 15.0, sin(w) * r); }
      void main() { vec4 o = uOrt[int(iA.x + 0.5)]; vec3 p = bahn(uZeit, o), q = bahn(uZeit + 0.12, o); vec3 v = normalize(q - p), s = normalize(cross(v, vec3(0.0, 1.0, 0.0))), h = cross(s, v); s = normalize(s - h * 0.38);  h = cross(s, v);
        float gleit = smoothstep(0.15, 0.6, sin(uZeit * 0.6 + iB.y * 3.0)) * (1.0 - min(1.0, o.w * 2.0)), sch = sin(uZeit * (15.0 + 5.0 * iB.w + 6.0 * o.w) + iB.y * 9.0) * (1.0 - 0.9 * gleit), a = abs(position.x); float hoch = a * (0.55 * sch + 0.12) - max(0.0, a - 0.5) * 0.35 * sch;
        vec3 w = p + (s * position.x * (1.0 - 0.16 * abs(sch)) + h * (position.y + hoch) + v * position.z) * iB.z; vF = uFarbe[int(iA.x + 0.5)] * (0.85 + 0.3 * iB.w); vO = 0.5 + 0.5 * sch * step(0.1, a); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `varying vec3 vF; varying float vO; uniform vec3 uHell; uniform vec3 uDunkel; void main() { gl_FragColor = vec4(vF * mix(uDunkel, uHell * 1.35, 0.35 + 0.5 * vO), 1.0); }` })); m.frustumCulled = false; gruppe.add(m);
  }
  const scheu = SCHWAERME.map(() => 0);

  // ================================================================ Bewohner
  const MENSCHEN = 64, bewohner = erzeugeBewohner({ gruppe, anzahl: MENSCHEN, zufall });       // Figuren, Kleidung, Bewegungen: bewohner.js
  // weicher Fleck unter jeder Person statt eines eigenen Schattendurchgangs
  const fuss = lage(MENSCHEN, { iOrt: 3 }, `void main() { vUv = position.xz * 2.0; vP = vec4(0.0); gl_Position = projectionMatrix * viewMatrix * vec4(iOrt + position * vec3(1.15, 1.0, 0.95), 1.0); }`, `void main() { float a = pow(max(0.0, 1.0 - length(vUv)), 1.2) * 0.42; if (a < 0.01) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`, 4, [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

  // Wege: vier Gassen (Winkel k·90°), Ringe bei 62 und 112 m, Markt. Ein Punkt = [Radius, Winkel]
  const RINGE = [20, 62, 112], VIERTEL = Math.PI / 2, polar = (r, a) => [markt.x + Math.cos(a) * r, markt.z + Math.sin(a) * r];
  const nahRing = (r) => RINGE.reduce((b, q) => Math.abs(q - r) < Math.abs(b - r) ? q : b, 20);
  /** Weg über Ringe und Gassen von (r0, a0) nach (r1, a1) als Punktliste */
  function weg(r0, a0, r1, a1) {
    const P = [], ra = nahRing(r0), rb = nahRing(r1); P.push([ra, a0]);
    const bogen = (r, von, bis) => { let d = ((bis - von + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; const n = Math.max(1, Math.ceil(Math.abs(d) * r / 7)); for (let i = 1; i <= n; i++) P.push([r, von + d * i / n]); };
    if (ra !== rb) { const mitte = a0 + (((a1 - a0 + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * 0.5, g = Math.round(mitte / VIERTEL) * VIERTEL; bogen(ra, a0, g); P.push([rb, g]); bogen(rb, g, a1); } else bogen(ra, a0, a1);
    P.push([r1, a1]); return P.map(([r, a]) => umgehe(polar(r, a)));
  }
  // Was im Weg steht: Häuser und Marktstände [x, z, Halbmesser]
  const HINDERNIS = [...wohn.map(h => [h.position.x, h.position.z, h.halbmesser * 0.92 + 0.7]), ...((stadt.zierde && stadt.zierde.staende) || []).map(([x, z]) => [x, z, 2.5])];
  /** Claude 24.12.: Wegpunkte aus Häusern und Ständen herausrücken. Der innere Ring führt mitten durch die Kirche – dort liefen nach 10 Minuten 19 Leute auf der Stelle */
  function umgehe([x, z]) { for (const [hx, hz, R] of HINDERNIS) { const dx = x - hx, dz = z - hz, d = Math.hypot(dx, dz); if (d < R + 1.2) { const s = (R + 1.4) / (d || 1); x = hx + (d ? dx * s : R + 1.4); z = hz + dz * s; } } return [x, z]; }
  const ort = (x, z) => [Math.hypot(x - markt.x, z - markt.z), Math.atan2(z - markt.z, x - markt.x)];
  const personen = Array.from({ length: MENSCHEN }, (_, i) => {
    const r = RINGE[Math.floor(zufall() * 3)], a = zufall() * 6.28, [x, z] = polar(r + zw(-2, 2), a), mann = /bauer|knecht|wache/.test(bewohner.wer[i].art);
    return { x, z, y: boden(x, z), yaw: zufall() * 6.28, v: 0, soll: 0, phase: zufall() * 6, gr: zw(0.93, 1.05), seite: zw(-1.7, 1.7), weg: [], tun: "gehen", warte: zufall() * 6, eimer: 0, arme: 0, helfer: mann || i % 4 === 1, redet: false, haus: null, wurf: 0, schreck: 0.6 + (i % 7) * 0.5, bau: null, hoch: 0, traegt: 0 };
  });
  // Wasser aus dem Eimer: kurzer Schwall (Ringpuffer, Wurfbahn im Schattierer)
  const schwall = lage(240, { iOrt: 4, iForm: 4 }, `void main() { float t = uZeit - iOrt.w; vec3 p = iOrt.xyz + iForm.xyz * t; p.y -= 4.9 * t * t; vUv = position.xy * 2.0; vP = vec4(t, iForm.w, 0.0, 0.0); vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * (0.16 + 0.25 * t) * (0.6 + iForm.w); gl_Position = t >= 0.0 && t < 0.9 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`,
    `void main() { float a = smoothstep(1.0, 0.3, length(vUv)) * 0.7 * (1.0 - vP.x); if (a < 0.02) discard; gl_FragColor = vec4(mix(uDunkel, uHell, 0.6) * a, a * 0.8); }`, 12); for (let i = 0; i < 240; i++) schwall.at.iOrt.array[i * 4 + 3] = -99; schwall.g.instanceCount = 240; let sw = 0;
  function schuette(p, h) { const w = Math.atan2(h.position.x - p.x, h.position.z - p.z); for (let i = 0; i < 16; i++) { const q = w + zw(-0.22, 0.22), v = zw(4, 6.5); schwall.at.iOrt.setXYZW(sw, p.x + Math.sin(w) * 0.5, p.y + 1.4, p.z + Math.cos(w) * 0.5, zeit + zufall() * 0.12); schwall.at.iForm.setXYZW(sw, Math.sin(q) * v, zw(2.6, 4.6), Math.cos(q) * v, zufall()); sw = (sw + 1) % 240; } schwall.at.iOrt.needsUpdate = schwall.at.iForm.needsUpdate = true; }

  /** Person zeichnen: Bewegung aus Tempo und Tätigkeit (oder vorgegeben), Gegenstand in der Hand */
  function zeichne(p, i, fest, dt) {
    _m.compose(_p.set(p.x, p.y + p.hoch, p.z), _q.setFromAxisAngle(OBEN, p.yaw), _s.setScalar(p.gr));
    const clip = p.traegt === 3 ? (p.v > 0.25 ? "tragen" : "halten") : fest || (p.wurf > 0 ? "werfen" : p.v > 4 ? "rennen" : p.v > 2 ? "laufen" : p.v > 0.25 ? "gehen" : p.tun === "loeschen" && p.gang === "wasser" ? "schoepfen" : p.redet && p.tun === "gehen" ? "reden" : "stehen"), tempo = clip === "gehen" || clip === "tragen" ? Math.max(0.6, p.v / 1.35) : clip === "laufen" ? p.v / 3.1 : clip === "rennen" ? p.v / 5.0 : clip === "werfen" ? 2.0 : clip === "haemmern" ? 1.25 : 1;
    if (!hinten(p, 6)) bewohner.zeige(i, _m, clip, tempo, p.eimer ? 1 : p.traegt, Math.hypot(p.x - kameraOrt.x, p.y - kameraOrt.y, p.z - kameraOrt.z), dt); else bewohner.wer[i].t += dt * tempo;
    if (clip === "haemmern") { const ph = (bewohner.wer[i].t / 0.9) % 1; if (p.hieb < 0.76 && ph >= 0.76) meldeFort("hammer", p, "mensch"); p.hieb = ph; }      // der Hammer trifft (Bewegung aus figuren/bau.html)
    fuss.at.iOrt.setXYZ(i, p.x, p.hoch > 0.3 ? -50 : p.y + 0.05, p.z);
  }
  function ziel(p, r1, a1) { const [r0, a0] = ort(p.x, p.z); if (r0 > 138) { heimWeg(p); const g = Math.round(a0 / VIERTEL) * VIERTEL; p.weg.push(...weg(112, g, r1, a1)); return; }      /* draußen: erst durchs Tor, nicht durch die Mauer */ p.weg = weg(r0, a0, r1, a1); }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), OBEN = new THREE.Vector3(0, 1, 0);
  // ================================================================ Greifen zum Spaß (Alex 23.12.2026: „Menschen, Schafe → zum Spaß mit hochnehmen und loslassen“)
  // p.fort = { was: krallen | fall | liegt | auf | schwimmt, d, vel, neig, dreh, t }. Niemand stirbt: Sie zappeln, purzeln, rappeln sich auf und laufen nach Hause.
  let fortZahl = 0; const _f = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _eul = new THREE.Euler(), QUER = new THREE.Vector3(1, 0, 0), fortHoerer = [];
  const meldeFort = (typ, p, wer) => { for (const fn of fortHoerer) fn({ typ, art: wer, pos: [p.x, p.y + (p.hoch || 0), p.z] }); };
  function nimm(p, d) { if (p.fort && p.fort.was === "krallen") return; if (p.bau) { p.bau = null; p.tun = "gehen"; } if (p.haus) { p.haus._helfer = Math.max(0, (p.haus._helfer || 1) - 1); p.haus = null; p.tun = "gehen"; } p.eimer = 0; p.traegt = 0; p.hoch = 0; p.weg = []; p.wurf = 0; p.fort = { was: "krallen", d, vel: new THREE.Vector3(), alt: null, neig: 0, dreh: new THREE.Quaternion(), t: 0, kipp: 0 }; }
  function lasse(p, vel) { const f = p.fort; if (!f || f.was !== "krallen") return; f.was = "fall"; f.t = 0; f.kipp = zw(2.5, 5) * (zufall() < 0.5 ? -1 : 1); if (vel) f.vel.set(vel[0], vel[1], vel[2]); }
  /** Ein Schritt außerhalb des Alltags. true = noch nicht wieder auf eigenen Beinen. Setzt _m (Lage) und liefert über p.fort die Haltung. */
  function fortSchritt(p, dt, wer) {
    const f = p.fort; f.t += dt; const schaf = wer === "schaf";
    if (f.was === "krallen") {
      const d = f.d; if (!d || !d.gruppe.visible || d.lebt === false) { lasse(p); return fortSchritt(p, 0, wer); }
      d.modell.krallen(_f);
      // Die Körpermitte (h über den Füßen) liegt zwischen den Händen; das Schaf aufrecht, der Bewohner bäuchlings, beide in der Fluglage des Drachen und zappelnd
      const h = schaf ? 0.76 * p.g : 1.02 * p.gr; _q2.setFromEuler(_eul.set((schaf ? 0.10 : 1.32) + Math.sin(f.t * 8.3) * 0.10, Math.sin(f.t * 5.1) * 0.12, Math.sin(f.t * 6.7) * 0.16)); f.dreh.copy(d.gruppe.quaternion).multiply(_q2); _f.sub(_p.set(0, h, 0).applyQuaternion(f.dreh)); f.neig = schaf ? 0.1 : 1.2;
      if (f.alt && dt > 0) { f.vel.set(_f.x - f.alt[0], _f.y - f.alt[1], _f.z - f.alt[2]).divideScalar(Math.max(dt, 0.008)); if (f.vel.length() > 60) f.vel.setLength(60); } f.alt = [_f.x, _f.y, _f.z];
      const ein = Math.min(1, f.t / 0.25); p.x += (_f.x - p.x) * ein; p.y += (_f.y - p.y) * ein; p.z += (_f.z - p.z) * ein; p.yaw = d.gruppe.rotation.y;
      _m.compose(_p.set(p.x, p.y, p.z), f.dreh, _s.setScalar(schaf ? p.g : p.gr)); return true;
    } else if (f.was === "fall") {
      f.vel.y -= 14 * dt; f.vel.multiplyScalar(Math.exp(-dt * 0.25)); p.x += f.vel.x * dt; p.y += f.vel.y * dt; p.z += f.vel.z * dt; f.neig += f.kipp * dt; const h = hohen.hill(p.x, p.z), g = Math.max(boden(p.x, p.z), 0);
      // auf einem Haus gelandet: die Dachschräge hinabrutschen (fiel bis 24.12. hindurch und lag unsichtbar im Haus)
      for (const o of wohn) { if (o.zustand === "zerstoert") continue; const dx = p.x - o.position.x, dz = p.z - o.position.z, d = Math.hypot(dx, dz), R = o.halbmesser * 0.92 + 0.5, dach = o.position.y + o.hoehe * (0.95 - 0.4 * d / R); if (d < R && p.y < dach) { p.y = dach; f.vel.set(dx / (d || 1) * 6 + (d ? 0 : 6), -1, dz / (d || 1) * 6); if (!f.dach) { f.dach = true; meldeFort("bums", p, wer); } } }
      if (p.y <= g) { p.y = g; { const [r, a] = ort(p.x, p.z); if (r > 137 && r < 155) { const [x, z] = polar(r < 146 ? 135.5 : 156.5, a); p.x = x; p.z = z; } }      // nicht in der Stadtmauer landen
        if (h <= 0) { f.was = "schwimmt"; f.t = 0; f.neig = 0; spritze(p); meldeFort("platsch", p, wer); } else if (f.vel.y < -9 && !f.gehuepft) { f.gehuepft = true; f.vel.set(f.vel.x * 0.35, Math.min(6, -f.vel.y * 0.24), f.vel.z * 0.35); meldeFort("bums", p, wer); } else { f.was = "liegt"; f.t = 0; f.neig = schaf ? 1.5 : -1.5; p.yaw = Math.atan2(f.vel.x, f.vel.z); } }
    } else if (f.was === "schwimmt") {
      const [zx, zz3] = heim(p, schaf), w = Math.atan2(zx - p.x, zz3 - p.z); p.yaw += (((w - p.yaw + Math.PI) % 6.28319 + 6.28319) % 6.28319 - Math.PI) * Math.min(1, dt * 2); p.x += Math.sin(p.yaw) * 1.7 * dt; p.z += Math.cos(p.yaw) * 1.7 * dt; p.y = (schaf ? -0.62 : -1.25) + 0.07 * Math.sin(f.t * 3.4); f.neig = schaf ? -0.12 : 0.25;
      if (hohen.hill(p.x, p.z) > 0.15) { f.was = "auf"; f.t = 1; }
    } else if (f.was === "liegt") { p.y = (schaf ? boden(p.x, p.z) + 0.05 : tritt(p.x, p.z) + 0.15); if (f.t > (schaf ? 0.8 : 1.3)) { f.was = "auf"; f.t = 0; f.von = f.neig; } }
    else { const a = Math.min(1, f.t / 0.55); f.neig = (f.von || 0) * (1 - a); p.y = schaf ? boden(p.x, p.z) - 0.2 : tritt(p.x, p.z); if (a >= 1) { p.fort = null; p.eile = 40; if (schaf) { p.zx = p.hx; p.zz = p.hz; p.warte = 3; } else heimWeg(p); return false; } }
    _q.setFromAxisAngle(OBEN, p.yaw).multiply(_q2.setFromAxisAngle(QUER, f.neig)); _m.compose(_p.set(p.x, p.y, p.z), _q, _s.setScalar(schaf ? p.g : p.gr)); return true;
  }
  const heim = (p, schaf) => schaf ? [p.hx, p.hz] : [markt.x, markt.z];
  /** Weg zurück in die Stadt: außerhalb der Mauer erst zum nächsten Tor (Gassen in den vier Himmelsrichtungen), dann hinein. */
  function heimWeg(p) { const [r, a] = ort(p.x, p.z); if (r < 138) { ziel(p, RINGE[1], a); return; } const g = Math.round(a / VIERTEL) * VIERTEL, W = []; let d = ((g - a + Math.PI) % 6.28319 + 6.28319) % 6.28319 - Math.PI; const n = Math.max(1, Math.ceil(Math.abs(d) * r / 25)); for (let i = 1; i < n; i++) W.push(polar(Math.max(172, r + (172 - r) * i / n), a + d * i / n)); W.push(polar(172, g), polar(150, g), polar(112, g)); p.weg = W; }
  function spritze(p) { for (let i = 0; i < 40; i++) { const q = zufall() * 6.28, v = zw(1.5, 6); schwall.at.iOrt.setXYZW(sw, p.x, 0.1, p.z, zeit + zufall() * 0.08); schwall.at.iForm.setXYZW(sw, Math.sin(q) * v, zw(4, 9), Math.cos(q) * v, zufall()); sw = (sw + 1) % 240; } schwall.at.iOrt.needsUpdate = schwall.at.iForm.needsUpdate = true; }
  /** Wen könnte ein Drache an pos gerade packen? voraus = true: wer kommt gleich (für den Knopf) */
  function greifbar(pos, yaw, voraus = false) {
    let best = null, bd = 1e9; const fx = Math.sin(yaw), fz = Math.cos(yaw), pruefe = (p, i, wer) => { if (p.fort || p.hoch > 0.3) return; const dx = p.x - pos.x, dz = p.z - pos.z, dy = pos.y - p.y, vor = dx * fx + dz * fz, quer = Math.abs(dx * fz - dz * fx); if (dy < -1 || dy > (voraus ? 22 : 12) || quer > (voraus ? 11 : 7.5) || vor < (voraus ? -4 : -6) || vor > (voraus ? 34 : 9)) return; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = { wer, i, p }; } };
    const n = Math.round(MENSCHEN * anteil); for (let i = 0; i < n; i++) pruefe(personen[i], i, "mensch"); schafe.forEach((p, i) => pruefe(p, i, "schaf")); return best;
  }

  function mensch(p, i, dt, brennend, drachen) {
    if (p.fort) { if (fortSchritt(p, dt, "mensch")) { const w = p.fort.was; bewohner.zeige(i, _m, w === "krallen" || w === "fall" || w === "schwimmt" ? "rennen" : "stehen", w === "krallen" ? 1.7 : w === "fall" ? 2.2 : 0.8, 0, Math.hypot(p.x - kameraOrt.x, p.y - kameraOrt.y, p.z - kameraOrt.z), dt); p.fort.im = bewohner.wer[i].platzIm; p.fort.nr = bewohner.wer[i].platzNr; fuss.at.iOrt.setXYZ(i, p.x, w === "liegt" || w === "auf" ? p.y + 0.05 : -50, p.z); return; } }
    if (p.eile > 0) { p.eile -= dt; if (hohen.hill(p.x, p.z) < -0.4) { p.fort = { was: "schwimmt", d: null, vel: new THREE.Vector3(), t: 0, neig: 0, kipp: 0 }; return; } }      // Heimweg durchs Wasser: schwimmen (lief darüber)
    // Drache tief über der Stadt oder Flammen ganz nah → rennen, Arme hoch
    let angst = 0; for (const d of drachen) { const q = d.gruppe.position, e = Math.hypot(q.x - p.x, q.z - p.z); if (e < 34 && q.y - p.y < 30) angst = Math.max(angst, 1 - e / 34); }
    if (p.tun === "bauen") { baue(p, i, dt, angst); if (p.tun === "bauen") return; }
    if (!brennend.length) p.schreck = 0.6 + (i % 7) * 0.5; else p.schreck -= dt;                 // Schrecksekunde, bevor jemand zum Eimer greift
    if (p.tun !== "loeschen" && p.helfer && brennend.length && p.schreck <= 0) { let b = null, bd = 1e9; for (const h of brennend) { const d = Math.hypot(h.position.x - p.x, h.position.z - p.z) + (h._helfer || 0) * 22; if (d < bd) { bd = d; b = h; } } if (b && bd < 190) { p.tun = "loeschen"; p.haus = b; b._helfer = (b._helfer || 0) + 1; p.gang = "wasser"; p.eimer = 1; p.warte = 0; const [, a] = ort(p.x, p.z); ziel(p, brunnenR + 3.6, a); } }
    if (p.tun === "loeschen") {
      if (p.haus.zustand !== "brennt" && p.wurf <= 0) { p.haus._helfer = Math.max(0, (p.haus._helfer || 1) - 1); p.tun = "gehen"; p.haus = null; p.weg = []; p.eimer = 0; p.warte = zw(1, 5); }
      else if (!p.weg.length) {
        if (p.wurf > 0) { p.wurf -= dt; p.soll = 0; p.arme = 1 + Math.sin(Math.min(1, (0.8 - p.wurf) / 0.8) * Math.PI); if (p.wurf <= 0) { p.arme = 0; p.gang = "wasser"; ziel(p, brunnenR + 3.6, ort(p.x, p.z)[1] + zw(-0.5, 0.5)); } }
        else if (p.gang === "wasser") { p.warte = (p.warte > 0 ? p.warte : zw(1.2, 2.6)) - dt; p.soll = 0; if (p.warte <= 0) { p.gang = "feuer"; const [r, a] = ort(p.haus.position.x, p.haus.position.z), ab = p.haus.halbmesser + 2.4, r1 = nahRing(r) < r ? r - ab : r + ab; ziel(p, r1, a + zw(-0.35, 0.35) * ab / r); } }
        else { p.yawZiel = Math.atan2(p.haus.position.x - p.x, p.haus.position.z - p.z); p.wurf = 0.8; schuette(p, p.haus); }
      }
    } else if (!p.weg.length) { p.warte -= dt; p.soll = 0; if (p.warte <= 0) { const r = RINGE[Math.floor(zufall() * 3)] + zw(-2, 2), a = ort(p.x, p.z)[1] + zw(-1.8, 1.8); ziel(p, r, a); p.warte = zufall() < 0.4 ? zw(3, 12) : 0.1; p.redet = zufall() < 0.5; } }
    if (angst > 0 && p.tun !== "loeschen" && !p.weg.length) ziel(p, RINGE[Math.floor(zufall() * 3)], ort(p.x, p.z)[1] + zw(-1.5, 1.5));
    if (p.weg.length) {
      const [zx, zz2] = p.weg[0], dx = zx - p.x, dz = zz2 - p.z, d = Math.hypot(dx, dz);
      // kommt seit 3 s nicht voran (festgelaufen): diesen Punkt auslassen
      if (p.wp !== p.weg[0] || d < p.dMin - 0.4) { p.wp = p.weg[0]; p.dMin = d; p.zaeh = 0; } else if ((p.zaeh += dt) > 3) { p.wp = null; p.weg.shift(); if (!p.weg.length) return zeichne(p, i, null, dt); }
      if (d < 2.2 + Math.abs(p.seite) * (p.weg.length > 1 ? 1 : 0) - (p.weg.length > 1 ? 0 : 1.4)) p.weg.shift();
      const sx = p.weg.length > 1 ? -dz / (d || 1) * p.seite : 0, sz = p.weg.length > 1 ? dx / (d || 1) * p.seite : 0; p.yawZiel = Math.atan2(dx + sx, dz + sz); p.soll = p.tun === "loeschen" ? (p.gang === "feuer" ? 2.9 : 3.6) : angst > 0 || p.eile > 0 ? 4.4 : brennend.length > 4 ? 2.6 : 1.25;
    }
    if (p.wurf <= 0) p.arme += ((p.tun !== "loeschen" ? Math.min(1, angst * 2.2) : 0) - p.arme) * Math.min(1, dt * 5);
    p.v += (p.soll - p.v) * Math.min(1, dt * 5); if (p.yawZiel !== undefined) { const d = ((p.yawZiel - p.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; p.yaw += d * Math.min(1, dt * 7); }
    p.x += Math.sin(p.yaw) * p.v * dt; p.z += Math.cos(p.yaw) * p.v * dt;
    for (let j = 0; j < i; j++) { const o = personen[j], dx = p.x - o.x, dz = p.z - o.z, q = dx * dx + dz * dz; if (q < 0.72 && q > 1e-6 && o.hoch < 0.3) { const d = Math.sqrt(q), s = (0.85 - d) * 0.5 * Math.min(1, dt * 9); p.x += dx / d * s; p.z += dz / d * s; o.x -= dx / d * s; o.z -= dz / d * s; } }      // Abstand halten
    for (const [hx, hz, R] of HINDERNIS) { const dx = p.x - hx, dz = p.z - hz; if (dx * dx + dz * dz < R * R) { const d = Math.hypot(dx, dz) || 0.01, s = Math.min(R - d, dt * 6); p.x += dx / d * s; p.z += dz / d * s; } }     // nicht durch Häuser und Stände laufen (zügig herausschieben statt springen)
    p.y += (tritt(p.x, p.z) - p.y) * Math.min(1, dt * 12); p.phase += p.v * dt * (p.v > 2 ? 3.1 : 4.6);
    zeichne(p, i, null, dt);
  }
  // ---- Bautrupp (Alex 23.12.: „ein Gerüst aufbauen“): je Baustelle bis zu sieben Leute. Zwei schleppen Balken vom Stapel heran, die anderen
  // räumen erst die Trümmer weg und hämmern dann – unten am Gerüst und auf den Laufbrettern, immer dort, wo die Mauer gerade wächst.
  const TRUPP = 7; function werkOrt(h, nr) { const hb = (h.kasten ? h.kasten.hb : h.halbmesser * 0.7) + 0.8, ht = (h.kasten ? h.kasten.ht : h.halbmesser * 0.7) + 0.8, s = nr % 4, f = ((nr * 0.37 + h.id * 0.21) % 1) * 1.3 - 0.65, lx = s === 0 ? hb : s === 1 ? -hb : f * hb, lz = s === 2 ? ht : s === 3 ? -ht : f * ht, c = Math.cos(h.rotationY), q = Math.sin(h.rotationY); return { x: h.position.x + lx * c + lz * q, z: h.position.z - lx * q + lz * c, ax: lx * c + lz * q, az: -lx * q + lz * c }; }
  function baustellen() { for (const h of wohn) { const an = h.zustand === "aufbau" || (h.zustand === "zerstoert" && (h.glimmst || 0) < 0.35); if (!an) continue; h._trupp = (h._trupp || []).filter(p => p.tun === "bauen" && p.bau.h === h); while (h._trupp.length < TRUPP) { let best = null, bd = 210; const dabei = Math.round(MENSCHEN * anteil); for (let q = 0; q < dabei; q++) { const p = personen[q]; if (p.tun !== "gehen" || p.sichtbar === false) continue; const d = Math.hypot(p.x - h.position.x, p.z - h.position.z); if (d < bd) { bd = d; best = p; } } if (!best) return; const nr = [0, 1, 2, 3, 4, 5, 6].find(n => !h._trupp.some(p => p.bau.nr === n)), o = werkOrt(h, nr); best.tun = "bauen"; best.bau = { h, nr, o, stapel: { x: h.position.x + o.ax * 1.9, z: h.position.z + o.az * 1.9 }, hin: true, takt: zufall() * 5 }; const [r, a] = ort(h.position.x, h.position.z); ziel(best, nahRing(r) < r ? r - h.halbmesser - 3 : r + h.halbmesser + 3, a); best.da = false; h._trupp.push(best); } } }
  function baue(p, i, dt, angst) {
    const b = p.bau, h = b.h; if ((h.zustand !== "aufbau" && h.zustand !== "zerstoert") || angst > 0.35) { if (p.hoch > 0.05) { p.hoch = Math.max(0, p.hoch - dt * 2.5); } else { p.tun = "gehen"; p.bau = null; p.weg = []; p.warte = zw(0.5, 3); p.traegt = 0; return; } }
    const traeger = b.nr < 2, zu = (x, z, v) => { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d < 0.35) return true; p.yawZiel = Math.atan2(dx, dz); p.soll = Math.min(v, d * 2.2); return false; }; let clip = null; p.soll = 0;
    if (!p.da) { if (p.weg.length) { const [x, z] = p.weg[0]; if (zu(x, z, 2.7) || Math.hypot(x - p.x, z - p.z) < 1.6) p.weg.shift(); } else p.da = true; }
    else if (traeger) { b.takt -= dt; if (b.takt > 0) { clip = p.traegt ? null : "schoepfen"; } else if (b.hin) { p.traegt = 0; if (zu(b.stapel.x, b.stapel.z, 1.5)) { b.hin = false; b.takt = 0.9; p.traegtGleich = true; } } else { if (p.traegtGleich) { p.traegt = 3; p.traegtGleich = false; } if (zu(b.o.x, b.o.z, 1.1)) { b.hin = true; b.takt = 0.9; p.traegt = 0; } } }
    else { if (p.hoch < 0.1 && !zu(b.o.x, b.o.z, 1.4)) { /* unterwegs */ } else { p.yawZiel = Math.atan2(h.position.x - p.x, h.position.z - p.z); const stufe = h.zustand === "aufbau" && b.nr > 2 ? Math.floor((h.aufbau * h.hoehe - 0.8) / 2.8) : -1, oben = Math.min(stufe, Math.floor((h.hoehe * 0.95 - 2.7) / 2.8)), soll = oben >= 0 ? (h.objekt ? h.objekt.position.y : p.y - 0.15) + 2.66 + 2.8 * oben - p.y : 0, d = soll - p.hoch; if (Math.abs(d) > 0.06) { p.hoch += Math.sign(d) * Math.min(Math.abs(d), dt * 1.1); clip = "gehen"; } else clip = h.zustand === "aufbau" ? "haemmern" : "arbeiten"; p.traegt = clip === "haemmern" ? 2 : 0; } }
    p.v += (p.soll - p.v) * Math.min(1, dt * 5); if (p.yawZiel !== undefined) { const d = ((p.yawZiel - p.yaw + Math.PI) % 6.28319 + 6.28319) % 6.28319 - Math.PI; p.yaw += d * Math.min(1, dt * 7); } p.x += Math.sin(p.yaw) * p.v * dt; p.z += Math.cos(p.yaw) * p.v * dt; p.y += (tritt(p.x, p.z) - p.y) * Math.min(1, dt * 12);
    if (!p.da) for (const o of haeuser) { if (o === h || !o.brennbar) continue; const dx = p.x - o.position.x, dz = p.z - o.position.z, R = o.halbmesser * 0.92 + 0.7; if (dx * dx + dz * dz < R * R) { const d = Math.hypot(dx, dz) || 1; p.x = o.position.x + dx / d * R; p.z = o.position.z + dz / d * R; } }
    zeichne(p, i, clip, dt);
  }
  const brunnenR = 2.9, kameraOrt = new THREE.Vector3();

  // ================================================================ Schafe auf den Wiesen vor der Mauer: grasen, trotten, rennen vor Drachen davon
  const SCHAFE = 36, schafe = [];
  // Körper mit Fell aus vielen Schichten (jede etwas weiter außen, mit immer weniger Wollbüscheln) – daher der weiche, flauschige Umriss
  let fellSchichten = 14; const schafNetz = (() => {
    const T = [], SCH = 18, teil = (g, hex, t, fell = 0) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute("uv"); const c = new THREE.Color(hex), n = g.attributes.position.count; g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); g.setAttribute("aTeil", new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, (_, i) => i % 2 ? fell : t), 2)); T.push(g); };
    const wolle = (fein, sx, sy, sz, y, z, t, klein) => { const g = new THREE.IcosahedronGeometry(1, fein), p = g.attributes.position, q = g.attributes.normal; for (let i = 0; i < p.count; i++) { const x = p.getX(i), yy = p.getY(i), zz2 = p.getZ(i), b = 1 + klein * (Math.sin(x * 5 + 1) * Math.sin(yy * 6) + 0.6 * Math.sin(zz2 * 9 + x * 4)); p.setXYZ(i, x * sx * b, yy * sy * b * (yy < 0 ? 0.86 : 1) + y, zz2 * sz * b + z); const l = Math.hypot(x / sx, yy / sy, zz2 / sz); q.setXYZ(i, x / sx / l, yy / sy / l, zz2 / sz / l); } return g; };
    // Bein aus sechs Ringen: oben kräftig (steckt in der Wolle), Knie bzw. Sprunggelenk, schmale Fessel, Huf; hinten nach hinten gewinkelt
    const bein = (s, v) => { const R = v > 0 ? [[0.60, 0.085, 0.02], [0.46, 0.055, 0.012], [0.285, 0.033, 0.018], [0.12, 0.022, 0.0], [0.055, 0.027, 0.012], [0.0, 0.034, 0.022]] : [[0.62, 0.11, 0.03], [0.46, 0.072, 0.03], [0.27, 0.031, -0.075], [0.12, 0.023, -0.03], [0.055, 0.027, -0.015], [0.0, 0.034, 0.0]], n = 7, p = [], ix = []; R.forEach(([y, r, z]) => { for (let k = 0; k < n; k++) { const w = k / n * 6.28319; p.push(s * 0.135 + Math.cos(w) * r, y, v * 0.31 + z + Math.sin(w) * r * 1.15); } }); for (let q = 0; q < R.length - 1; q++) for (let k = 0; k < n; k++) { const a = q * n + k, b = q * n + (k + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
    // Reihenfolge: innen → außen; die äußeren Schichten werden je Grafikstufe weggelassen
    teil(wolle(3, 0.30, 0.31, 0.52, 0.76, 0, 0, 0.05), 0xcfc5b2, 0, 0.001);
    for (const s of [1, -1]) { for (const v of [1, -1]) teil(bein(s, v), 0x4a3d34, v > 0 ? (s > 0 ? 1 : 2) : (s > 0 ? 3 : 4)); teil(new THREE.SphereGeometry(0.05, 6, 4).scale(1.75, 0.45, 0.8).rotateZ(-s * 0.35).translate(s * 0.155, 1.02, 0.64), 0x2c2521, 5); teil(new THREE.SphereGeometry(0.014, 5, 4).translate(s * 0.068, 1.03, 0.76), 0x050403, 5); }
    teil(new THREE.SphereGeometry(1, 12, 9).scale(0.088, 0.105, 0.17).rotateX(0.42).translate(0, 0.98, 0.735), 0x2f2823, 5); teil(new THREE.CylinderGeometry(0.085, 0.13, 0.30, 8).rotateX(0.75).translate(0, 0.93, 0.53), 0xc9bfad, 5); teil(new THREE.SphereGeometry(0.06, 6, 5).scale(0.8, 1.4, 0.7).translate(0, 0.80, -0.55), 0xcfc5b2, 0, 0.001);
    const vorn = T.reduce((s, g) => s + g.attributes.position.count, 0), kopfWolle = () => wolle(2, 0.115, 0.095, 0.115, 1.05, 0.60, 5, 0.06), rumpf = () => wolle(3, 0.30, 0.31, 0.52, 0.76, 0, 0, 0.05), jeSchicht = kopfWolle().attributes.position.count + rumpf().attributes.position.count;
    for (let k = 1; k <= SCH; k++) { teil(rumpf(), 0xe9e1d0, 0, k / SCH); teil(kopfWolle(), 0xe9e1d0, 5, k / SCH); }
    const g = mergeGeometries(T), gang = new THREE.InstancedBufferAttribute(new Float32Array(SCHAFE * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute("iGang", gang);
    const beuge = `{ float t = aTeil.x, w = 0.0; vec3 gl = vec3(0.0); vW = position; vFell = aTeil.y; vArt = iGang.w; if (aTeil.y > 0.002) { transformed += normal * 0.105 * aTeil.y; transformed.y -= 0.035 * aTeil.y * aTeil.y; } if (t > 0.5 && t < 4.5) { gl = vec3(0.0, 0.46, t < 2.5 ? 0.29 : -0.30); float ph = iGang.x + (t < 1.5 || t > 3.5 ? 0.0 : 3.14); w = sin(ph) * iGang.y; float beugt = max(0.0, cos(ph)) * iGang.y * 1.5 * smoothstep(0.31, 0.26, position.y); vec3 kn = vec3(0.0, 0.28, t < 2.5 ? 0.33 : -0.385), u = transformed - kn; float cb = cos(beugt), sb = sin(beugt); transformed = mix(transformed, vec3(u.x, u.y * cb + u.z * sb, -u.y * sb + u.z * cb) + kn, step(0.0001, beugt)); } if (t > 4.5) { gl = vec3(0.0, 0.84, 0.40); w = iGang.z; } float c = cos(w), s2 = sin(w); vec3 q = transformed - gl; transformed = vec3(q.x, q.y * c - q.z * s2, q.y * s2 + q.z * c) + gl; if (t > 4.5) transformed.yz += max(w, 0.0) * vec2(-0.30, -0.02); transformed.y += abs(sin(iGang.x)) * iGang.y * 0.12; }`;
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aTeil; attribute vec4 iGang; varying vec3 vW; varying float vFell; varying float vArt;").replace("#include <begin_vertex>", "#include <begin_vertex>\n" + beuge);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vW; varying float vFell; varying float vArt; float wH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float zotte(vec3 p) { vec3 i = floor(p), f = fract(p); float d = 9.0; for (int z = 0; z <= 1; z++) for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) { vec3 g = vec3(float(x), float(y), float(z)); vec3 o = g + 0.7 * vec3(wH(i + g), wH(i + g + 7.0), wH(i + g + 13.0)) - 0.35 - f; d = min(d, dot(o, o)); } return 1.0 - sqrt(d); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
  if (vFell > 0.0) { vec3 q = vW + 0.012 * sin(vW.yzx * 31.0) * vFell; float gross = zotte(q * 15.0), fein = zotte(q * 46.0), h = gross * 0.62 + fein * 0.48; if (vFell > 0.002 && h < 0.18 + vFell * 0.80) discard; float tief = smoothstep(0.0, 1.0, vFell);
    diffuseColor.rgb *= mix(0.46, 1.10, tief) * (0.86 + 0.24 * gross); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.90, 0.80, 0.64), 0.45 * smoothstep(0.80, 0.48, vW.y)); if (vArt > 0.93) diffuseColor.rgb *= vec3(0.24, 0.20, 0.18); }`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  if (vFell > 0.0) totalEmissiveRadiance += diffuseColor.rgb * 0.10 * uHelleS;").replace("varying vec3 vW;", "uniform float uHelleS; varying vec3 vW;"); s.uniforms.uHelleS = LICHT.uHelle; };
    const im = new THREE.InstancedMesh(g, m, SCHAFE); im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; gruppe.add(im);
    return { im, gang, schichten(n) { g.setDrawRange(0, vorn + Math.min(SCH, n) * jeSchicht); } };
  })();
  { let herden = 0; for (let v = 0; v < 400 && herden < 3; v++) { const a = zufall() * 6.28, r = zw(185, 270), cx = markt.x + Math.cos(a) * r, cz = markt.z + Math.sin(a) * r, h = hohen.hill(cx, cz);
      const gut = (x, z) => { const y = hohen.hill(x, z); return y > 2.2 && y < 26 && Math.abs(hohen.hill(x + 4, z) - y) < 1.4 && Math.abs(hohen.hill(x, z + 4) - y) < 1.4 && !(frei && frei(x, z)); };
      if (h < 2.5 || h > 22 || schafe.some(q => Math.hypot(q.hx - cx, q.hz - cz) < 140) || ![[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]].every(([x, z]) => gut(cx + x, cz + z)) || hohen.wald(cx, cz) > 0.45) continue; herden++;
      for (let i = 0; i < SCHAFE / 3; i++) { const b = zufall() * 6.28, d = Math.sqrt(zufall()) * 13, x = cx + Math.cos(b) * d, z = cz + Math.sin(b) * d; schafe.push({ x, z, y: boden(x, z), hx: cx, hz: cz, zx: x, zz: z, yaw: zufall() * 6.28, v: 0, ph: zufall() * 6, warte: zufall() * 9, kopf: 0.9, g: zw(0.85, 1.15), gut }); } } }
  schafNetz.im.count = schafe.length;
  let schafZahl = 0; function schafSchreibe(p, i, ph, w, k, f) { if (hinten(p, 5) || Math.hypot(p.x - kameraOrt.x, p.z - kameraOrt.z) > 300) return; schafNetz.im.setMatrixAt(schafZahl, _m); if (p.fort) { p.fort.im = schafNetz.im; p.fort.nr = schafZahl; } schafNetz.gang.setXYZW(schafZahl++, ph, w, k, f); }      // nur was im Bild sein kann
  /** Heimweg eines Schafs: aus der Stadt durchs nächste Tor, draußen um die Mauer herum (lief geradewegs durch Häuser und Mauer) */
  function schafWeg(p) {
    const [r, a] = ort(p.x, p.z), wend = (x) => ((x + Math.PI) % 6.28319 + 6.28319) % 6.28319 - Math.PI, g = Math.round(a / VIERTEL) * VIERTEL, ab = wend(g - a);
    if (r < 160) return Math.abs(ab) * r > 5 && r < 138 ? umgehe(polar(112, a + Math.sign(ab) * Math.min(Math.abs(ab), 0.12))) : polar(r + 14, g);
    const h = wend(ort(p.hx, p.hz)[1] - a); return r < 260 && Math.abs(h) > 0.5 ? polar(Math.max(r, 185), a + Math.sign(h) * 0.3) : [p.hx, p.hz];
  }
  function schaf(p, i, dt, drachen) {
    if (p.fort) { if (fortSchritt(p, dt, "schaf")) { const w = p.fort.was, z = w === "liegt" || w === "auf" ? 0.4 : 1; p.ph += dt * (w === "schwimmt" ? 7 : 19) * z; schafSchreibe(p, i, p.ph, 0.42 * z, w === "schwimmt" ? -0.35 : -0.15 + 0.25 * Math.sin(p.ph * 0.5), (i * 0.618) % 1); return; } p.v = 0; }
    // auf dem Heimweg: geradewegs zur Herde, auch über Wege und durchs Wasser (dort schwimmend)
    if (p.eile > 0) { if (Math.hypot(p.x - p.hx, p.z - p.hz) < 14) p.eile = 0; else { p.eile = 40; { const [zx, zz3] = schafWeg(p); p.zx = zx; p.zz = zz3; } if (hohen.hill(p.x, p.z) < -0.4) { p.fort = { was: "schwimmt", d: null, vel: new THREE.Vector3(), t: 0, neig: 0, kipp: 0 }; return; } } }
    let angst = 0; if (!(p.eile > 0)) for (const d of drachen) { const q = d.gruppe.position, e = Math.hypot(q.x - p.x, q.z - p.z); if (e < 42 && q.y - p.y < 34) { angst = 1; const w = Math.atan2(p.x - q.x, p.z - q.z) + Math.sin(i * 7.3) * 0.5; p.zx = p.x + Math.sin(w) * 12; p.zz = p.z + Math.cos(w) * 12; p.warte = zw(1, 3); } }
    let dx = p.zx - p.x, dz = p.zz - p.z, d = Math.hypot(dx, dz), soll = 0;
    if (!angst && d < 0.7 && (p.warte -= dt) < 0) { const b = zufall() * 6.28, r = Math.sqrt(zufall()) * 15; p.zx = p.hx + Math.cos(b) * r; p.zz = p.hz + Math.sin(b) * r; if (Math.hypot(p.zx - p.x, p.zz - p.z) > 9 && Math.hypot(p.x - p.hx, p.z - p.hz) < 17) { p.zx = p.x + (p.zx - p.x) * 0.3; p.zz = p.z + (p.zz - p.z) * 0.3; } p.warte = zw(4, 14); }
    if (d > 0.7) { soll = angst || p.eile > 0 ? 5.2 : Math.hypot(p.x - p.hx, p.z - p.hz) > 20 ? 1.6 : 0.55; const w = Math.atan2(dx, dz), a = ((w - p.yaw + Math.PI) % 6.28319 + 6.28319) % 6.28319 - Math.PI; p.yaw += a * Math.min(1, dt * (angst ? 7 : 2.5)); }
    p.v += (soll - p.v) * Math.min(1, dt * 4); const nx = p.x + Math.sin(p.yaw) * p.v * dt, nz = p.z + Math.cos(p.yaw) * p.v * dt; if (p.eile > 0 || p.gut(nx, nz)) { p.x = nx; p.z = nz; if (p.eile > 0) for (const [hx, hz, R] of HINDERNIS) { const dx = p.x - hx, dz = p.z - hz; if (dx * dx + dz * dz < R * R) { const d = Math.hypot(dx, dz) || 0.01, s = Math.min(R - d, dt * 7); p.x += dx / d * s; p.z += dz / d * s; } } } else { p.zx = p.hx; p.zz = p.hz; if (Math.hypot(p.hx - p.x, p.hz - p.z) > 1) p.yaw += dt * 3; }
    p.y += (boden(p.x, p.z) - 0.2 - p.y) * Math.min(1, dt * 10); p.ph += p.v * dt * (p.v > 2 ? 4.2 : 7); const frisst = p.v < 0.15 ? 0.95 + 0.06 * Math.sin(zeit * 5 + i) : p.v > 2 ? -0.1 : 0.3; p.kopf += (frisst - p.kopf) * Math.min(1, dt * 2.5);
    _m.compose(_p.set(p.x, p.y, p.z), _q.setFromAxisAngle(OBEN, p.yaw), _s.setScalar(p.g)); schafSchreibe(p, i, p.ph, Math.min(0.42, p.v * 0.20 + (p.v > 0.1 ? 0.06 : 0)), p.kopf, (i * 0.618) % 1);
  }

  // ================================================================ Asche und Glutflocken über der brennenden Stadt (Würfel um die Kamera, läuft endlos um)
  const ASCHE = 260;
  const AU = { value: 0 }; U.uAsche = AU; let ascheHier = 0;      // Aschenregen aus der Wolke eines Feuertornados (tornadowolke.js)
  const asche = lage(ASCHE, { iForm: 4 }, `uniform float uAsche; void main() { float W = 46.0; vec3 b = iForm.xyz * W + vec3(2.0, iForm.w > 0.78 ? 0.7 : -0.55, 0.8) * uZeit * (0.7 + 0.6 * iForm.w) + vec3(sin(uZeit * 0.9 + iForm.w * 50.0), 0.3 * sin(uZeit * 1.3 + iForm.x * 40.0), cos(uZeit * 0.8 + iForm.w * 70.0)); vec3 p = cameraPosition + mod(b - cameraPosition, W) - W * 0.5; vec4 mv = viewMatrix * vec4(p, 1.0);
      float w = uZeit * (1.0 + iForm.x * 2.0) + iForm.y * 9.0; vP = vec4(iForm.w, smoothstep(23.0, 14.0, length(p - cameraPosition)) * smoothstep(1.5, 4.0, -mv.z) * step(iForm.x, uAsche * 1.05), 0.6 + 0.4 * sin(uZeit * 9.0 + iForm.y * 60.0), 0.0); vUv = position.xy * 2.0; mv.xy += mat2(cos(w), -sin(w), sin(w), cos(w)) * position.xy * vec2(1.0, 0.35 + 0.65 * abs(sin(w * 0.7))) * (iForm.w > 0.78 ? 0.075 : 0.11); gl_Position = vP.y > 0.01 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`,
    `void main() { float a = smoothstep(1.0, 0.45, length(vUv)) * vP.y; if (a < 0.02) discard; if (vP.x > 0.78) gl_FragColor = vec4(vec3(1.0, 0.45, 0.10) * a * vP.z, 0.0); else gl_FragColor = vec4(mix(uDunkel, uHell, 0.4) * mix(0.18, 0.55, vP.x) * a * 0.75, a * 0.75); }`, 14);
  for (let i = 0; i < ASCHE; i++) asche.at.iForm.setXYZW(i, zufall(), zufall(), zufall(), zufall());

  gruppe.traverse(o => o.layers.set(1));      // Ebene 1: fehlt im verwellten Spiegelbild des Sees, sonst überall da
  const kBlick = new THREE.Vector3(), hinten = (p, zugabe) => (p.x - kameraOrt.x) * kBlick.x + (p.y - kameraOrt.y) * kBlick.y + (p.z - kameraOrt.z) * kBlick.z < -zugabe;
  let tkt = 0; const weideDrachen = [], naheDrachen = [], brennend = [];
  function aktualisiere(dt, kamera, drachen) {
    zeit += dt; U.uZeit.value = zeit; if (!kamera) return; const kp = kamera.position; fortZahl = 0; for (const p of personen) if (p.fort) fortZahl++; for (const p of schafe) if (p.fort) fortZahl++; const weitWeg = !fortZahl && Math.hypot(kp.x - markt.x, kp.z - markt.z) > 420;
    brennend.length = 0; for (const h of wohn) if (h.zustand === "brennt") brennend.push(h);
    naheDrachen.length = 0; for (const d of drachen) if (d.lebt !== false && d.gruppe.visible && Math.hypot(d.gruppe.position.x - markt.x, d.gruppe.position.z - markt.z) < 190) naheDrachen.push(d);
    fuss.m.visible = !weitWeg && bewohner.bereit(); schwall.m.visible = !weitWeg; kameraOrt.copy(kp); kamera.getWorldDirection(kBlick); bewohner.beginne();
    if (!weitWeg) { const n = Math.round(MENSCHEN * anteil); for (let i = 0; i < personen.length; i++) if (i < n || personen[i].fort) mensch(personen[i], i, dt, brennend, naheDrachen);      // wer gerade in den Händen eines Drachen ist, zählt immer mit
    fuss.g.instanceCount = n; fuss.at.iOrt.needsUpdate = true; } bewohner.fertig();
    // Schafe: auch außerhalb der Stadt, deshalb gegen alle Drachen in der Nähe der Herde
    schafNetz.im.visible = schafe.length > 0 && !weitWeg; if (schafNetz.im.visible) { let nah = 1e9; for (const q of schafe) nah = Math.min(nah, Math.hypot(q.x - kp.x, q.z - kp.z, q.y - kp.y)); schafNetz.schichten(Math.round(nah < 25 ? fellSchichten : nah < 60 ? fellSchichten * 0.5 : nah < 140 ? 3 : 1)); } if (schafNetz.im.visible) { weideDrachen.length = 0; for (const d of drachen) if (d.lebt !== false && d.gruppe.visible && d.gruppe.position.y < 80) weideDrachen.push(d); schafZahl = 0; for (let i = 0; i < schafe.length; i++) schaf(schafe[i], i, dt, weideDrachen); schafNetz.im.count = schafZahl; schafNetz.im.visible = schafZahl > 0; schafNetz.im.instanceMatrix.needsUpdate = schafNetz.gang.needsUpdate = true; }
    // Vögel: Schwarm wandert langsam; kommt ein Drache nah, stiebt er auseinander und nach oben
    SCHWAERME.forEach((q, i) => { const o = VU.uOrt.value[i], w = zeit * 0.05 + i * 2.1; let s = 0; for (const d of naheDrachen) { const e = d.gruppe.position; s = Math.max(s, 1 - Math.hypot(e.x - o.x, (e.y - o.y) * 0.8, e.z - o.z) / 48); } scheu[i] += (Math.max(0, s) * 1.3 - scheu[i]) * Math.min(1, dt * (s > scheu[i] ? 2.5 : 0.16)); o.set(q.x + Math.cos(w) * q.drift, q.y + Math.sin(w * 1.7) * 2, q.z + Math.sin(w) * q.drift, Math.max(0, scheu[i])); });
    // langsame Größen nur alle 0,15 s
    if ((tkt -= dt) > 0) return; const ds = 0.15 - tkt; tkt = 0.15;
    if (!weitWeg) baustellen();
    let neu = false; kamine.forEach((k, i) => { const soll = k.h.zustand === "heil" && k.h.gesundheit > 0.35 ? 1 : 0; const alt = k.s; k.s += Math.sign(soll - k.s) * Math.min(Math.abs(soll - k.s), ds * 0.4); if (k.s !== alt) { neu = true; for (let j = 0; j < BALLEN; j++) kaminRauch.at.iForm.setZ(i * BALLEN + j, k.s); } }); if (neu) kaminRauch.at.iForm.needsUpdate = true;
    kaminRauch.m.visible = !weitWeg;
    let n = 0; for (const p of pfuetzen) {
      const h = p.h, geloescht = p.brannte && h.zustand === "heil"; if (geloescht) p.voll = Math.max(p.voll, 0.85); p.brannte = h.zustand === "brennt";
      const soll = Math.max(regen * 0.75, Math.min(1, (h.naesse || 0) * 1.1)); p.voll = soll > p.voll ? Math.min(soll, p.voll + ds * 0.5) : Math.max(0, p.voll - ds / 75 * (h.zustand === "brennt" ? 4 : 1));     // trocknet in gut einer Minute
      if (p.voll < 0.02) continue; for (const s of p.st) { pf.at.iOrt.setXYZW(n, s.x, s.y, s.z, s.g); pf.at.iForm.setXYZW(n, s.nx, s.nz, s.k, p.voll); n++; } }
    pf.g.instanceCount = n; pf.m.visible = n > 0; if (n) pf.at.iOrt.needsUpdate = pf.at.iForm.needsUpdate = true;
    const nahe = Math.max(0, 1 - Math.max(0, Math.hypot(kp.x - markt.x, kp.z - markt.z) - 90) / 160) * Math.max(0, 1 - Math.max(0, kp.y - 60) / 90); AU.value += (Math.max(ascheHier, Math.min(1, brennend.length / 9) * nahe, LICHT.uAsche.value * Math.max(0, 1 - Math.max(0, kp.y - 160) / 160)) - AU.value) * Math.min(1, ds * 0.6); asche.m.visible = AU.value > 0.02;
    for (const g of gruen) g.aktualisiere(kp);
  }
  /** Claude 24.12.: Zwischen zwei Rechenschritten steht der Drache anteilig versetzt (main.js zwischenlage) – was in seinen Krallen hängt, muss mit, sonst zittert es. */
  function haengeNach() {
    if (!fortZahl) return;
    for (const L of [schafe, personen]) for (const p of L) { const f = p.fort; if (!f || f.was !== "krallen" || !f.im || !f.d || !f.d._zw) continue;
      const z = f.d._zw, q = f.d.gruppe.position, a = f.im.instanceMatrix.array, k = f.nr * 16 + 12; if (Math.abs(a[k] - p.x) + Math.abs(a[k + 2] - p.z) > 4) continue;      // der Platz gehört gerade jemand anderem (außer Sicht)
      a[k] = p.x + (z.an ? q.x - z.p1.x : 0); a[k + 1] = p.y + (z.an ? q.y - z.p1.y : 0); a[k + 2] = p.z + (z.an ? q.z - z.p1.z : 0); f.im.instanceMatrix.needsUpdate = true; }
  }
  /** Der Kirchturm kippt (einsturz.js): Wer in seiner Bahn steht, rennt zur Seite. Bahn = Fußpunkt, Richtung, Länge */
  function weicheAus(x, z, fx, fz, lang) {
    for (const p of personen) { if (p.fort || p.tun === "bauen") continue; const dx = p.x - x, dz = p.z - z, l = dx * fx + dz * fz, q = dx * fz - dz * fx; if (l < -5 || l > lang + 6 || Math.abs(q) > 9) continue; const s = q < 0 ? -1 : 1, weit = 11 + zufall() * 6 - Math.abs(q);
      if (p.haus) { p.haus._helfer = Math.max(0, (p.haus._helfer || 1) - 1); p.haus = null; p.eimer = 0; } p.tun = "gehen"; p.wurf = 0; p.schreck = 6; p.eile = 4 + zufall() * 2; p.warte = zw(2, 6); p.weg = [[p.x + fz * s * weit + fx * zw(-2, 2), p.z - fx * s * weit + fz * zw(-2, 2)]]; }
  }
  return {
    aktualisiere, haengeNach, weicheAus,
    /** Anteil der Teilchen/Bewohner je Grafikstufe (1 = voll) */
    setzeAscheHier: (x) => { ascheHier = x; },
    setzeAnteil(a) { anteil = a;
      // wer auf dieser Stufe nicht mehr gerechnet wird, gibt seinen Platz im Bautrupp und an der Löschkette frei
      for (let i = Math.round(MENSCHEN * a); i < personen.length; i++) { const p = personen[i]; if (p.fort) continue; if (p.haus) p.haus._helfer = Math.max(0, (p.haus._helfer || 1) - 1); p.haus = p.bau = null; p.tun = "gehen"; p.weg = []; p.hoch = p.traegt = p.eimer = p.wurf = 0; }
      bewohner.setzeAnteil(a); fellSchichten = a >= 1 ? 18 : a >= 0.7 ? 9 : 4; gruen.forEach((g, i) => g.setzeLodAb((i < 2 ? 110 : 60) * (a >= 1 ? 1 : a >= 0.7 ? 0.55 : 0.3))); asche.g.instanceCount = Math.round(ASCHE * a); },
    greifbar, nimm: (wer, i, d) => { const p = (wer === "schaf" ? schafe : personen)[i]; if (p) nimm(p, d); return !!p; }, lasse: (wer, i, vel) => { const p = (wer === "schaf" ? schafe : personen)[i]; if (p) lasse(p, vel); }, beiFort: (fn) => fortHoerer.push(fn),
    personen, bewohner, zierde, schafe, info: () => ({ kamine: kamine.length, laternen: lampenOk.length, menschen: fuss.g.instanceCount, helfer: personen.filter(p => p.tun === "loeschen").length, bauleute: personen.filter(p => p.tun === "bauen").length, pfuetzen: pf.g.instanceCount, asche: AU.value, scheu: scheu.map(x => +x.toFixed(2)) }),
    abmelden: ab,
  };
}
