// sturzbild.js – der Überschall-Sturzflug im Bild (Claude 25.12.2026, reine Zeichnung, nur im Browser; die Flugrechnung steht in flug.js: STURZ).
// Alex: „Aus großer Höhe senkrecht hinab, mit Dampfkegel und Knall. Wer knapp über den Dächern abfängt, lässt Ziegel fliegen.“
//   Dampfkegel: Nahe der Schallmauer fällt hinter den Schultern der Druck ab, die Feuchte der Luft kondensiert zu einem Kegel, der nach hinten scharf abreißt. Er flackert, ist lückenhaft
//               und am Umriss am dichtesten (dort schaut man am längsten durch den Nebel).
//   Knall:      Beim Durchbruch bleibt eine zerfaserte Dampfscheibe quer zur Flugbahn stehen, ein Schockring läuft nach außen.
//   Tiefflug:   Der Sog reißt Staub vom Boden bzw. Gischt vom See und Ziegel von den Dächern.
// Dieselben Teilchen (dunst) nutzen auch andere Bilder: Art 0 = Dampf, 1 = Staub, 2 = Rauch.

import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";

let zz = 771031; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall(), klemme = (x, a, b) => Math.min(b, Math.max(a, x)), weich = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function ohneSpielZufall(fn) { const alt = Math.random; Math.random = zufall; try { return fn(); } finally { Math.random = alt; } }      // three vergibt Kennungen per Math.random
const RAUSCH = `float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float r2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`;
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const QUAD = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };

export function erzeugeSturzbild({ szene, hoehe, wasserBei, haeuser, beiKnall = null }) {
  const U = { uZeit: { value: 0 }, uSonne: LICHT.uSonne, uLicht: { value: new THREE.Vector3(1, 1, 1) } };
  const ab = beiTageszeit((t) => { const c = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(); U.uLicht.value.set(0.55 + 0.45 * c.r, 0.55 + 0.45 * c.g, 0.55 + 0.45 * c.b).multiplyScalar(0.16 + 0.84 * (t.helle ?? 1)); });
  const gruppe = new THREE.Group(); gruppe.name = "Sturzbild"; szene.add(gruppe); let zeit = 0, anteil = 1;
  /** Ringpuffer wie in strahlbild.js: jedes Teilchen einmal schreiben, die Bahn rechnet die Grafikkarte. iA = Ort + Geburt, iB = Geschwindigkeit + Zufall (ganzer Teil = Art), iC frei */
  function lage(geo, anzahl, mat, ordnung) {
    geo.instanceCount = anzahl; const A = ["iA", "iB", "iC"].map(n => { const at = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, at); return at; }); for (let i = 0; i < anzahl; i++) A[0].array[i * 4 + 3] = -1e3;
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, ...mat })); m.frustumCulled = false; m.renderOrder = ordnung; m.visible = false; gruppe.add(m); let i = 0, von = anzahl, bis = -1, ende = -1e3;
    return { neu(x, y, z, vx, vy, vz, seed, a, b, c, d, geburt = zeit) { A[0].array.set([x, y, z, geburt], i * 4); A[1].array.set([vx, vy, vz, seed], i * 4); A[2].array.set([a, b, c, d], i * 4); von = Math.min(von, i); bis = Math.max(bis, i); i = (i + 1) % anzahl; ende = Math.max(ende, geburt + a); },
      schreibe() { m.visible = zeit < ende; if (bis >= von) { for (const a of A) { if (a.updateRanges.length > 40) { a.clearUpdateRanges(); a.addUpdateRange(0, anzahl * 4); } a.addUpdateRange(von * 4, (bis - von + 1) * 4); a.needsUpdate = true; } von = anzahl; bis = -1; } } };
  }
  const KOPF = `attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; varying vec2 vUv; varying vec4 vP; uniform float uZeit; `, FKOPF = `varying vec2 vUv; varying vec4 vP; uniform float uZeit; uniform vec3 uLicht; uniform vec3 uSonne; ${RAUSCH} `;
  // iC = Lebensdauer, Auftrieb m/s, Größe, Stärke
  const dunst = lage(QUAD(), 1500, { ...MISCH, vertexShader: `${KOPF} void main() { float t = uZeit - iA.w, l = t / iC.x, art = floor(iB.w); vec3 p = iA.xyz + iB.xyz * (1.0 - exp(-t * 2.4)) / 2.4; p.y += iC.y * t; float g = iC.z * mix(0.35, 1.9, sqrt(clamp(l, 0.0, 1.0))); vUv = position.xy * 2.0; vP = vec4(l, fract(iB.w), iC.w, art); float w = vP.y * 6.28 + t * (vP.y - 0.5); vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += mat2(cos(w), sin(w), -sin(w), cos(w)) * position.xy * g; gl_Position = l >= 0.0 && l < 1.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${FKOPF} void main() { float r = length(vUv), z = vP.y * 43.0; float n = r2(vUv * 1.9 + z) * 0.55 + r2(vUv * 4.3 - z) * 0.30 + r2(vUv * 9.0 + z * 2.0) * 0.15; float a = smoothstep(0.0, 0.8, (1.0 - r) * 1.15 + (n - 0.5) * 1.7 - 0.12) * smoothstep(0.0, 0.07, vP.x) * pow(1.0 - vP.x, 1.3) * vP.z; if (a < 0.008) discard;
      vec3 c = vP.w > 1.5 ? mix(vec3(0.10, 0.09, 0.085), vec3(0.30, 0.28, 0.27), n) : vP.w > 0.5 ? mix(vec3(0.44, 0.37, 0.27), vec3(0.72, 0.63, 0.48), n) : mix(vec3(0.74, 0.80, 0.86), vec3(0.98, 0.99, 1.0), n); gl_FragColor = vec4(c * uLicht * a, a); }` }, 13);
  // Schockring quer zur Bahn: iB.xyz = Achse; iC = Lebensdauer, –, Radius, Stärke
  const ring = lage(QUAD(), 10, { ...MISCH, vertexShader: `${KOPF} void main() { float l = (uZeit - iA.w) / iC.x; vec3 n = normalize(iB.xyz), s = normalize(cross(n, abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), h = cross(n, s); float g = iC.z * (1.0 - pow(1.0 - clamp(l, 0.0, 1.0), 2.2)); vUv = position.xy * 2.0; vP = vec4(l, iB.w, iC.w, 0.0); gl_Position = l >= 0.0 && l < 1.0 ? projectionMatrix * viewMatrix * vec4(iA.xyz + (s * position.x + h * position.y) * 2.0 * g, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${FKOPF} void main() { float r = length(vUv); vec2 d = vUv / max(r, 0.001); float z = vP.y * 40.0, grob = r2(d * 1.7 + z), fein = r2(d * 7.0 + z * 1.7) * 0.6 + r2(vUv * 14.0 - z) * 0.4; float R = 0.93 - 0.17 * grob - 0.07 * fein, dick = 0.05 + 0.20 * fein; float a = smoothstep(R - dick, R, r) * (1.0 - smoothstep(R, R + 0.05, r)) * smoothstep(0.28, 0.72, 0.55 * grob + 0.6 * fein) * pow(1.0 - vP.x, 1.4) * vP.z; if (a < 0.006) discard; gl_FragColor = vec4(vec3(0.92, 0.96, 1.0) * uLicht * a, a * 0.8); }` }, 14);
  // Dachziegel und Mauerbrocken: kleine Platten auf Wurfbahnen, am Boden bleiben sie kurz liegen. iC = Lebensdauer, Bodenhöhe, Größe, Art (0 Ziegel, 1 Stein, 2 Holz, 3 Schiefer, 4 Stroh, 5 Erde)
  const platte = () => { const b = new THREE.BoxGeometry(1, 0.22, 1.5), g = new THREE.InstancedBufferGeometry(); g.index = b.index; g.setAttribute("position", b.attributes.position); g.setAttribute("normal", b.attributes.normal); return g; };
  const brocken = lage(platte(), 640, { vertexShader: `${KOPF} varying vec3 vL; varying vec3 vO; varying vec3 vF; mat3 dreh(vec3 a, float w) { float c = cos(w), s = sin(w), o = 1.0 - c; return mat3(o * a.x * a.x + c, o * a.x * a.y + a.z * s, o * a.z * a.x - a.y * s, o * a.x * a.y - a.z * s, o * a.y * a.y + c, o * a.y * a.z + a.x * s, o * a.z * a.x + a.y * s, o * a.y * a.z - a.x * s, o * a.z * a.z + c); }
      void main() { float t = uZeit - iA.w, l = t / iC.x, z = fract(iB.w); float fall = iB.y + sqrt(max(0.0, iB.y * iB.y + 19.6 * max(0.0, iA.y - iC.y))), tb = fall / 9.8, tt = min(t, tb); vec3 p = iA.xyz + iB.xyz * tt; p.y = iA.y + iB.y * tt - 4.9 * tt * tt + 0.08; p.xz += iB.xz * 0.12 * (1.0 - exp(-max(0.0, t - tb) * 5.0));
      vec3 ax = normalize(vec3(fract(z * 17.3) - 0.5, fract(z * 31.7) - 0.5, fract(z * 53.1) - 0.5) + 1e-3); mat3 D = dreh(ax, tt * (5.0 + 9.0 * z) + z * 6.0); if (t > tb) D = dreh(vec3(0.0, 1.0, 0.0), z * 40.0) * dreh(vec3(1.0, 0.0, 0.0), (z - 0.5) * 0.5); vec3 F = iC.w > 4.5 ? vec3(1.2, 3.6, 0.8) : iC.w > 3.5 ? vec3(0.4, 0.5, 2.2) : iC.w > 2.5 ? vec3(1.0, 0.7, 1.0) : iC.w > 1.5 ? vec3(0.5, 1.0, 1.9) : iC.w > 0.5 ? vec3(1.0, 3.2, 0.7) : vec3(1.0); float g = iC.z * (0.65 + 0.7 * fract(z * 7.7)) * (1.0 - smoothstep(0.85, 1.0, l));
      float roh = iC.w > 4.5 ? 0.62 : iC.w > 0.5 && iC.w < 1.5 ? 0.46 : iC.w > 1.5 && iC.w < 2.5 ? 0.10 : 0.07; vec3 e = sign(position) * vec3(1.7, 2.3, 3.1) + z * 13.0;   // Bruchstücke: jede Ecke anders abgeschlagen
      vec3 q = position * (1.0 - roh * fract(sin(vec3(dot(e, vec3(12.99, 78.23, 37.72)), dot(e, vec3(39.35, 11.14, 83.16)), dot(e, vec3(73.16, 52.24, 9.15)))) * 43758.5453)); float f = 0.7 + 0.5 * fract(z * 91.0); vF = (iC.w > 4.5 ? mix(vec3(0.16, 0.10, 0.06), vec3(0.30, 0.20, 0.12), fract(z * 23.0)) : iC.w > 3.5 ? vec3(0.62, 0.50, 0.28) : iC.w > 2.5 ? vec3(0.22, 0.24, 0.28) : iC.w > 1.5 ? vec3(0.30, 0.20, 0.12) : iC.w > 0.5 ? vec3(0.55, 0.52, 0.47) : mix(vec3(0.50, 0.20, 0.12), vec3(0.62, 0.32, 0.20), fract(z * 23.0))) * f; gl_Position = l >= 0.0 && l < 1.0 ? projectionMatrix * viewMatrix * vec4(vO = p + D * (q * F) * g, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); vL = q * F * g + z * 19.0; }`,
    fragmentShader: `varying vec3 vL; varying vec3 vO; varying vec3 vF; uniform vec3 uLicht, uSonne; float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); } float r3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
      void main() { vec3 n = normalize(cross(dFdx(vO), dFdy(vO))); if (dot(n, cameraPosition - vO) < 0.0) n = -n; float k = r3(vL * 3.1) * 0.55 + r3(vL * 9.0) * 0.45; n = normalize(n + (vec3(r3(vL * 6.0), r3(vL * 6.0 + 7.0), r3(vL * 6.0 + 13.0)) - 0.5) * 0.8); gl_FragColor = vec4(vF * (0.62 + 0.76 * k) * (0.40 + 0.60 * max(0.0, dot(n, normalize(uSonne))) + 0.10 * n.y) * uLicht, 1.0); }` }, 0);

  // ---- Dampfkegel: zwei Mäntel, die am Drachen hängen (+Z = Flugrichtung)
  const kegelGeo = (r0, R, z0, z1) => { const W = 40, L = 12, p = [], u = [], n = [], ix = []; for (let i = 0; i <= L; i++) for (let k = 0; k <= W; k++) { const t = i / L, w = k / W * Math.PI * 2, r = r0 + (R - r0) * Math.pow(t, 0.62); p.push(Math.cos(w) * r, Math.sin(w) * r * 0.9, z0 + (z1 - z0) * t + 0.12 * Math.sin(w * 3 + R)); u.push(k / W, t); n.push(Math.cos(w), Math.sin(w), 0.35); if (i < L && k < W) { const a = i * (W + 1) + k; ix.push(a, a + 1, a + W + 1, a + 1, a + W + 2, a + W + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); return g; };
  const MANTEL = [kegelGeo(0.9, 7.6, 2.6, -4.6), kegelGeo(0.7, 5.6, 1.6, -5.6)];
  function neuerKegel(d) {
    return ohneSpielZufall(() => { const u = { uZeit: U.uZeit, uLicht: U.uLicht, uK: { value: 0 }, uS: { value: d.id * 3.7 } }, g = new THREE.Group(); g.name = "Dampfkegel";
    MANTEL.forEach((geo, i) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...u, uI: { value: i } }, ...MISCH, vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uZeit, uK, uS, uI; uniform vec3 uLicht; ${RAUSCH} void main() { float w = vUv.x * 6.2832, t = vUv.y, z = uS + uI * 9.0; vec2 k = vec2(cos(w), sin(w)); float zug = uZeit * 5.0;
        vec2 q = k * (0.35 + 0.65 * t); float grob = r2(q * 2.2 + vec2(z, zug * 0.30)), mitte = r2(q * 5.5 + vec2(t * 3.0 - zug * 0.6, z)), fein = r2(q * 13.0 + vec2(z - zug, t * 9.0));      /* im Raum gewürfelt wie eine Wolke, nicht als Strahlen um die Achse */ float n = grob * 0.40 + mitte * 0.32 + fein * 0.28;
        float rand = 0.98 - 0.09 * grob - 0.07 * mitte - 0.06 * fein;      // hinten reißt er scharf, aber ausgefranst ab
        float dicht = smoothstep(0.02, 0.45, t) * (1.0 - smoothstep(rand - 0.16, rand, t)) * mix(0.55, 1.25, t); float nv = abs(dot(normalize(vN), normalize(vV))), kante = (1.0 - nv) * smoothstep(0.0, 0.42, nv + 0.16 * (mitte - 0.5));      // am Umriss dichter, aber ohne harte Linie
        float a = uK * dicht * (0.30 + 0.95 * kante) * smoothstep(0.0, 0.30, nv) * (0.35 + 0.65 * smoothstep(0.25, 0.70, n + 0.12 * uK)); if (a < 0.006) discard; a = min(a, 0.85); gl_FragColor = vec4(mix(vec3(0.80, 0.86, 0.92), vec3(1.0), n) * uLicht * a, a); }` })); m.renderOrder = 13; m.frustumCulled = false; g.add(m); });
    d.gruppe.add(g); return { g, u }; });
  }

  const loese = (a) => { if (!a.kegel) return; a.kegel.g.removeFromParent(); for (const m of a.kegel.g.children) m.material.dispose(); a.kegel = null; };
  /** Ein Kegel für den Vorrat (main.js legeSeltenesBereit): Der Schattierer ist dann übersetzt, bevor der erste Drache stürzt */
  function muster() { const d = { id: 0, gruppe: new THREE.Group() }; return neuerKegel(d).g; }
  const st = new Map(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), OBEN = new THREE.Vector3(0, 1, 0), dach = new Map();
  function knall(d, p, v) {
    _v.copy(v).normalize(); _a.crossVectors(_v, Math.abs(_v.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : OBEN).normalize(); _b.crossVectors(_v, _a); const M = Math.max(0.5, anteil);
    for (let i = 0; i < 150 * M; i++) { const w = zufall() * 6.283, s = zw(12, 62), c = Math.cos(w), q = Math.sin(w), z = zw(-3, 14); dunst.neu(p.x + (_a.x * c + _b.x * q) * 3, p.y + (_a.y * c + _b.y * q) * 3, p.z + (_a.z * c + _b.z * q) * 3, (_a.x * c + _b.x * q) * s + _v.x * z, (_a.y * c + _b.y * q) * s + _v.y * z, (_a.z * c + _b.z * q) * s + _v.z * z, zufall(), zw(0.7, 1.9), 0.4, zw(2.5, 6.5), 0.42); }
    ring.neu(p.x, p.y, p.z, _v.x, _v.y, _v.z, zufall(), 0.75, 0, 46, 0.9); ring.neu(p.x, p.y, p.z, _v.x, _v.y, _v.z, zufall(), 1.0, 0, 30, 0.55, zeit + 0.08);
    if (beiKnall) beiKnall(d, p);
  }
  /** Der Sog über einem Dach reißt Ziegel los: sie fliegen hoch, ein Stück mit und fallen in die Gassen */
  function ziegel(h, v, kraft) {
    const c = Math.cos(h.rotationY), s = Math.sin(h.rotationY), hb = h.kasten ? h.kasten.hb : h.halbmesser * 0.7, ht = h.kasten ? h.kasten.ht : h.halbmesser * 0.7, hoch = h.art === "kirche" ? h.hoehe * 0.45 : h.hoehe;
    const farbe = h.dach === "schiefer" ? 3 : h.dach === "stroh" ? 4 : 0; for (let i = 0; i < (18 + 44 * kraft) * Math.max(0.5, anteil); i++) { const lx = zw(-hb, hb), lz = zw(-ht, ht), x = h.position.x + lx * c + lz * s, z = h.position.z - lx * s + lz * c, y = h.position.y + hoch * (0.96 - 0.30 * Math.min(Math.abs(lx) / hb, Math.abs(lz) / ht)); const mit = zw(0.10, 0.42) * kraft; brocken.neu(x, y, z, v.x * mit + zw(-4, 4), zw(5, 15) * (0.6 + 0.7 * kraft), v.z * mit + zw(-4, 4), zufall(), zw(4.5, 8), Math.max(0, hoehe(x + v.x * mit, z + v.z * mit)), zw(0.44, 0.72), zufall() < 0.9 ? farbe : 2, zeit + zw(0, 0.18)); }
    for (let i = 0; i < 16 * anteil; i++) dunst.neu(h.position.x + zw(-hb, hb), h.position.y + hoch * 0.8, h.position.z + zw(-ht, ht), v.x * 0.35 + zw(-5, 5), zw(1, 6), v.z * 0.35 + zw(-5, 5), 1 + zufall() * 0.99, zw(1.4, 2.8), 0.5, zw(3, 6.5), 0.5);
  }

  /** je Rechenschritt */
  function aktualisiere(dt, drachen, kamera) {
    zeit += dt; U.uZeit.value = zeit;
    for (const d of drachen) {
      const e = d.letztesErgebnis, fliegt = d.lebt && d.phase === "flug" && e && d.gruppe.visible !== false; let a = st.get(d.id);
      const tempo = fliegt ? e.tempo || 0 : 0, sturz = fliegt && (e.sturz ?? (e.pitch < -0.8 && tempo > 46));
      if (!a) { if (tempo < 47) continue; a = { k: 0, blitz: 0, vor: tempo, akk: 0, kegel: null }; st.set(d.id, a); }
      const p = d.gruppe.position; if (fliegt) { const cp = Math.cos(e.pitch); _v.set(Math.sin(e.yaw) * cp, Math.sin(e.pitch), Math.cos(e.yaw) * cp).multiplyScalar(tempo); }
      if (fliegt && (e.knall || (e.knall === undefined && sturz && a.vor < 77 && tempo >= 77))) { a.blitz = 1; knall(d, p, _v.clone()); if (fliegt) _v.normalize().multiplyScalar(tempo); }
      a.vor = tempo; a.blitz = Math.max(0, a.blitz - dt / 0.45);
      const soll = sturz ? (weich(58, 77, tempo) * 0.72 - weich(80, 90, tempo) * 0.42) * (0.8 + 0.2 * Math.sin(zeit * 23) * Math.sin(zeit * 9.1)) + a.blitz * 0.75 : 0; a.k += (soll - a.k) * Math.min(1, dt * (soll > a.k ? 12 : 5));
      if (a.k > 0.02 && !a.kegel) a.kegel = neuerKegel(d); if (a.kegel) { a.kegel.g.visible = a.k > 0.02; a.kegel.u.uK.value = a.k; const q = 0.75 + 0.35 * Math.min(1, a.k); a.kegel.g.scale.set(q, q, 1); }
      if (tempo < 46) { if (a.k <= 0.02) { if (a.kegel) a.kegel.g.visible = false; if (!a.kegel) st.delete(d.id); } continue; }
      if (kamera && p.distanceToSquared(kamera.position) > 160000) continue;
      // Tiefflug mit Schwung: Staub bzw. Gischt, Ziegel von den Dächern
      const boden = Math.max(hoehe(p.x, p.z), 0), ueber = p.y - boden, stark = klemme((tempo - 46) / 40, 0, 1);
      if (ueber < 32) { const kraft = stark * Math.pow(1 - ueber / 32, 0.6);  a.akk += dt * 150 * kraft * anteil; const qx = Math.cos(e.yaw), qz = -Math.sin(e.yaw);
        while (a.akk >= 1) { a.akk--; const seite = zufall() < 0.5 ? -1 : 1, f = zufall() * dt, voraus = zw(0, 0.42) - f, x = p.x + _v.x * voraus + qx * seite * zw(1, 7), z = p.z + _v.z * voraus + qz * seite * zw(1, 7), s = zw(7, 20) * (0.5 + kraft) * seite, wasser = wasserBei(x, z); dunst.neu(x, Math.max(0, hoehe(x, z)) + zw(1, 2.5), z, qx * s + _v.x * zw(0.1, 0.35), zw(5, 17) * (0.4 + kraft), qz * s + _v.z * zw(0.1, 0.35), (wasser ? 0 : 1) + zufall() * 0.99, zw(1.1, 2.6), wasser ? -1.2 : 0.4, zw(4, 9.5), (wasser ? 0.85 : 0.6) * (0.45 + 0.55 * kraft)); } }
      if (stark > 0.12 && ueber < 60) for (const h of haeuser()) { if (h.art === "mauer" || h.brennbar === false || h.zustand === "zerstoert") continue; const dx = h.position.x - p.x, dz = h.position.z - p.z, r = h.halbmesser + 9; if (dx * dx + dz * dz > r * r) continue; const oben = h.position.y + (h.art === "kirche" ? h.hoehe * 0.45 : h.hoehe), y = p.y - oben; if (y < -4 || y > 20 || zeit - (dach.get(h.id) ?? -9) < 2.5) continue; dach.set(h.id, zeit); ziegel(h, _v, stark * (1 - Math.max(0, y) / 24)); }
    }
    dunst.schreibe(); ring.schreibe(); brocken.schreibe();
  }
  return { aktualisiere, muster, vergiss() { for (const a of st.values()) loese(a); st.clear(); }, dunst, brocken, ziegel, ring, knall, zeit: () => zeit, setzeAnteil: (x) => { anteil = x; },
    abmelden() { ab(); for (const a of st.values()) loese(a); st.clear(); } };
}
