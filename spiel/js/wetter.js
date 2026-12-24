// wetter.js – Regen und Blitze der Tageszeit „Gewitter“ (Claude 23.12.2026, Grafikpaket 5; REINE ZEICHNUNG, nur im Browser):
// Der Regen löscht nichts und der Blitz trifft nichts – beides ist Stimmung. Regenfäden stehen in einem Würfel um die Kamera, der endlos
// umläuft; Aufschläge zeichnen kleine Kränze auf den Boden. Blitze: gezackte Bahn am Horizont, sanftes Aufhellen (höchstens zwei Schläge
// hintereinander, damit nichts flackert), Donner nach der Laufzeit des Schalls.
import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";

let zz = 60601; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall();
function ohneSpielZufall(fn) { const alt = Math.random; Math.random = zufall; try { return fn(); } finally { Math.random = alt; } }
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

export function erzeugeWetter({ szene, hoehe, donner }) { return ohneSpielZufall(() => baue({ szene, hoehe, donner })); }
function baue({ szene, hoehe, donner }) {
  const gruppe = new THREE.Group(); gruppe.name = "Wetter"; szene.add(gruppe);
  const U = { uZeit: { value: 0 }, uStark: { value: 0 }, uFarbe: { value: new THREE.Vector3(0.6, 0.68, 0.78) }, uBlitz: LICHT.uBlitz }; let soll = 0, hier = 0, anteil = 1, zeit = 0;      // hier: Regen aus der Wolke eines Wassertornados (tornadowolke.js), nur um die Kamera
  const N = 2600, viereck = (y0) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, y0, 0, 0.5, y0, 0, 0.5, y0 + 1, 0, -0.5, y0 + 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
  const zahlen = (n) => new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, zufall), 4);
  const g1 = viereck(0); g1.setAttribute("iZ", zahlen(N)); g1.instanceCount = 0;
  const regen = new THREE.Mesh(g1, new THREE.ShaderMaterial({ uniforms: U, ...MISCH, vertexShader: `attribute vec4 iZ; uniform float uZeit; varying vec2 vU; varying float vA;
    void main() { float W = 44.0; vec3 v = vec3(3.6, -21.0 - 5.0 * iZ.w, 1.4), b = iZ.xyz * W + v * uZeit, p = cameraPosition + mod(b - cameraPosition, W) - W * 0.5; vec3 zu = p - cameraPosition; float d = length(zu); vec3 r = normalize(v), q = normalize(cross(r, zu)); float br = max(0.007, d * 0.00075);
      p += q * position.x * br * 2.0 - r * position.y * (0.55 + 0.5 * iZ.w); vU = vec2(position.x * 2.0, position.y); vA = smoothstep(22.0, 13.0, d) * smoothstep(1.2, 3.5, d) * 0.34; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying vec2 vU; varying float vA; uniform float uStark; uniform vec3 uFarbe; uniform float uBlitz; void main() { float a = vA * uStark * (1.0 - vU.x * vU.x) * sin(vU.y * 3.1416); if (a < 0.004) discard; gl_FragColor = vec4(uFarbe * (1.0 + uBlitz) * a, a * 0.8); }` })); regen.frustumCulled = false; regen.renderOrder = 15; gruppe.add(regen);
  // Aufschläge am Boden: kleine Kränze, die neu verteilt werden, sobald sie vergangen sind
  const M = 320, g2 = new THREE.InstancedBufferGeometry(); g2.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], 3)); g2.setIndex([0, 1, 2, 0, 2, 3]); const ort = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4).setUsage(THREE.DynamicDrawUsage); g2.setAttribute("iO", ort); g2.instanceCount = M;
  const kranz = new THREE.Mesh(g2, new THREE.ShaderMaterial({ uniforms: U, ...MISCH, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: `attribute vec4 iO; uniform float uZeit; varying vec2 vU; varying float vL; void main() { vL = (uZeit - iO.w) / 0.42; vU = position.xz * 2.0; vec3 p = iO.xyz + position * (0.10 + 0.42 * clamp(vL, 0.0, 1.0)); gl_Position = vL >= 0.0 && vL < 1.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `varying vec2 vU; varying float vL; uniform float uStark; uniform vec3 uFarbe; void main() { float r = length(vU), a = smoothstep(0.30, 0.0, abs(r - 0.72)) * (1.0 - vL) * 0.42 * uStark; if (a < 0.01) discard; gl_FragColor = vec4(uFarbe * a, a * 0.7); }` })); kranz.frustumCulled = false; kranz.renderOrder = 5; gruppe.add(kranz);
  // Blitzbahn: ein Band aus Punkten, das bei jedem Schlag neu gewürfelt wird
  const S = 26, AESTE = 4, V = (S + 1) * 2 * (1 + AESTE), bp = new THREE.BufferAttribute(new Float32Array(V * 3), 3), bi = []; for (let a = 0; a <= AESTE; a++) for (let i = 0; i < S; i++) { const o = a * (S + 1) * 2 + i * 2; bi.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  const bg = new THREE.BufferGeometry(); bg.setAttribute("position", bp); bg.setIndex(bi); const bm = new THREE.MeshBasicMaterial({ color: 0xe6ecff, transparent: true, opacity: 0, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), bahn = new THREE.Mesh(bg, bm); bahn.frustumCulled = false; bahn.visible = false; gruppe.add(bahn);
  function schlage(kp) {
    const w = zufall() * 6.283, d = zw(900, 1900), cx = kp.x + Math.sin(w) * d, cz = kp.z + Math.cos(w) * d, qx = Math.cos(w), qz = -Math.sin(w), oben = zw(620, 820); const haupt = []; let q = 0;
    const setze = (a, i, u, y, br) => { const o = (a * (S + 1) + i) * 2; bp.setXYZ(o, cx + qx * (u - br), y, cz + qz * (u - br)); bp.setXYZ(o + 1, cx + qx * (u + br), y, cz + qz * (u + br)); };
    for (let i = 0; i <= S; i++) { q += zw(-26, 26); const y = oben - (oben + 20) * i / S; haupt.push([q, y]); setze(0, i, q, y, zw(1.6, 3.4) * d / 1300); }
    for (let a = 1; a <= AESTE; a++) { const s = Math.floor(zw(4, S - 8)); let [u, y] = haupt[s]; const r = zufall() < 0.5 ? -1 : 1, len = zw(5, 13); for (let i = 0; i <= S; i++) { setze(a, i, u, y, Math.max(0, 1.5 * (1 - i / len)) * d / 1300); if (i < len) { u += r * zw(4, 24); y -= zw(8, 24); } } }
    bp.needsUpdate = true; if (donner) donner(d / 343, d, { x: cx, y: 300, z: cz }); return d;
  }
  const ab = beiTageszeit((t) => { soll = t.regen || 0; if (!soll) { LICHT.uBlitz.value = 0; bahn.visible = false; } });
  LICHT.uBlitz.value = 0;      // ein Blitz der vorigen Welt blieb sonst hell stehen
  let naechster = 6, blitz = -1, doppelt = 0, kx = 0;
  function aktualisiere(dt, kamera) {
    if (!soll && !hier && U.uStark.value < 0.01) { if (gruppe.visible) gruppe.visible = false; return; } gruppe.visible = true; zeit += dt; U.uZeit.value = zeit; U.uStark.value += (Math.max(soll, hier) - U.uStark.value) * Math.min(1, dt * 1.5); g1.instanceCount = Math.round(N * anteil); const kp = kamera.position;
    for (let n = Math.min(24, Math.ceil(dt * 700 * anteil)); n > 0; n--) { const r = Math.sqrt(zufall()) * 20, a = zufall() * 6.283, x = kp.x + Math.cos(a) * r, z = kp.z + Math.sin(a) * r, y = Math.max(0, hoehe(x, z)); if (kp.y - y > 40) break; ort.setXYZW(kx, x, y + 0.28, z, zeit + zufall() * 0.1); kx = (kx + 1) % M; } ort.needsUpdate = true;
    if (soll && (naechster -= dt) < 0) { schlage(kp); blitz = 0; doppelt = zufall() < 0.45 ? zw(0.16, 0.3) : 9; naechster = zw(7, 19); }
    if (blitz >= 0) { blitz += dt; const a = Math.exp(-blitz * 7) + (blitz > doppelt ? 0.7 * Math.exp(-(blitz - doppelt) * 6) : 0); LICHT.uBlitz.value = Math.min(1, a) * 0.9; bahn.visible = a > 0.12; bm.opacity = Math.min(1, a * 1.3); if (blitz > 1.6) { blitz = -1; LICHT.uBlitz.value = 0; bahn.visible = false; } }
  }
  return { aktualisiere, setzeHier: (x) => { hier = x; }, setzeAnteil: (a) => { anteil = a; }, abmelden: ab, probeBlitz: (kp) => { naechster = 60; const d = schlage(kp); blitz = 0; doppelt = 9; return d; }, info: () => ({ regen: U.uStark.value, blitz: LICHT.uBlitz.value }) };
}
