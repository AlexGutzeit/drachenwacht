// braende.js – sichtbares Feuer der Stadt: Flammen auf Dach und Wänden, Rauchsäulen, Funken, Feuerschein (Claude 22.12.2026,
// Grafikpaket „Licht und Brände“; reine Zeichnung, nur im Browser).
//
// Die kleinen Flammenteilchen aus feuer.js gehören zum SPIEL (sie schlucken Löschwasser) und rechnen unverändert weiter; sie werden nur
// durchsichtig gezeichnet (partikel.brandBild). Dieses Modul liest je Haus nur zustand/feuer und zeichnet daraus. Alles läuft im Schattierer:
// ein Netz je Lage (Flammen, Rauch, Funken, Schein), die Karte weiß aus Zeit und Kennzahl, wo jedes Teilchen steht – keine Rechnung je Teilchen.

import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";

const MAX_BRAENDE = 24;                                   // so viele Häuser brennen sichtbar gleichzeitig
const FLAMMEN = 20, RAUCH = 30, FUNKEN = 30;              // je Haus (volle Qualität)
const WIND = new THREE.Vector2(2.6, 0.95);                // m/s (Richtung wie strahlen.js WIND)

// eigener Zufall – das Modul darf keine Zufallszahlen des Spiels verbrauchen
let zz = 7741231; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };

/** Kachelbares Rauschen (R grob, G fein) für Rauch und Flammen. */
let rauschTex = null;
export function rauschTextur() {
  if (rauschTex) return rauschTex;
  const N = 128, d = new Uint8Array(N * N * 4), g = (P) => { const w = Array.from({ length: P * P }, zufall); return (x, y) => { const X = x * P, Y = y * P, i = Math.floor(X), j = Math.floor(Y), f = X - i, h = Y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), q = (a, b) => w[((b % P) + P) % P * P + ((a % P) + P) % P]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; }; };
  const a = [4, 8, 16, 32].map(g), b = [8, 16, 32, 64].map(g);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4, u = x / N, v = y / N; const s = (l) => (l[0](u, v) * 8 + l[1](u, v) * 4 + l[2](u, v) * 2 + l[3](u, v)) / 15; d[k] = s(a) * 255; d[k + 1] = s(b) * 255; d[k + 2] = 255; d[k + 3] = 255; }
  rauschTex = new THREE.DataTexture(d, N, N); rauschTex.wrapS = rauschTex.wrapT = THREE.RepeatWrapping; rauschTex.minFilter = THREE.LinearMipmapLinearFilter; rauschTex.magFilter = THREE.LinearFilter; rauschTex.generateMipmaps = true; rauschTex.needsUpdate = true;
  return rauschTex;
}

/** Stellen auf der sichtbaren Oberfläche eines Hauses (Weltmaße): Dach (nach oben zeigende Flächen) und Wände. */
function stellen(haus) {
  const netz = (haus.teile && haus.teile[1]) || haus.mesh, dach = [], wand = [];
  if (!netz || !netz.geometry) return null;
  netz.updateWorldMatrix(true, false);
  const p = netz.geometry.getAttribute("position"), ix = netz.geometry.index, n = ix ? ix.count / 3 : p.count / 3;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), unten = haus.position.y;
  const flaechen = []; let summe = 0;
  for (let i = 0; i < n; i++) {
    const k = (j) => (ix ? ix.getX(i * 3 + j) : i * 3 + j);
    a.fromBufferAttribute(p, k(0)).applyMatrix4(netz.matrixWorld); b.fromBufferAttribute(p, k(1)).applyMatrix4(netz.matrixWorld); c.fromBufferAttribute(p, k(2)).applyMatrix4(netz.matrixWorld);
    u.subVectors(b, a); v.subVectors(c, a).cross(u); const fl = v.length() / 2; if (fl < 1e-4) continue;
    const ny = Math.abs(v.y) / (2 * fl), hoch = ((a.y + b.y + c.y) / 3 - unten) / haus.hoehe;
    const art = ny > 0.25 && hoch > 0.38 ? 1 : ny <= 0.25 && hoch > 0.2 && hoch < 0.75 ? 2 : 0; if (!art) continue;
    summe += fl; flaechen.push([summe, art, a.toArray(), b.toArray(), c.toArray()]);
  }
  if (!flaechen.length) return null;
  for (let t = 0; t < 600 && (dach.length < 24 || wand.length < 10); t++) {
    const z = zufall() * summe; let lo = 0, hi = flaechen.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (flaechen[m][0] < z) lo = m + 1; else hi = m; }
    const [, art, A, B, C] = flaechen[lo]; let s = zufall(), q = zufall(); if (s + q > 1) { s = 1 - s; q = 1 - q; }
    const o = [0, 1, 2].map(i => A[i] + (B[i] - A[i]) * s + (C[i] - A[i]) * q);
    if (art === 1) { if (dach.length < 24) dach.push(o); } else if (wand.length < 10) wand.push(o);
  }
  if (!dach.length) return null;
  dach.sort((x, y) => y[1] - x[1]);                                                    // oben zuerst: der First brennt am längsten
  return { dach, wand };
}

const RAUSCH = `uniform sampler2D uRausch; uniform float uZeit; uniform vec2 uWind;`;
function ebene() { const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g; }

export function erzeugeBraende({ szene, stadt, hohen }) {
  const U = { uRausch: { value: rauschTextur() }, uZeit: { value: 0 }, uWind: { value: WIND }, uSonne: LICHT.uSonne, uRauchHell: { value: new THREE.Vector3(1, 0.9, 0.8) }, uRauchDunkel: { value: new THREE.Vector3(0.4, 0.42, 0.48) } };
  const ab = beiTageszeit((t) => { const h = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(), d = new THREE.Color(t.himmelLicht).convertLinearToSRGB(); const k = t.helle ?? 1; U.uRauchHell.value.set(h.r, h.g, h.b).multiplyScalar(k); U.uRauchDunkel.value.set(d.r, d.g, d.b).multiplyScalar(k); });
  const gruppe = new THREE.Group(); gruppe.name = "Braende"; szene.add(gruppe);
  const lage = (geo, namen, proHaus, material, ordnung) => {
    const puffer = {}; for (const [n, g] of Object.entries(namen)) { const at = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BRAENDE * proHaus * g), g).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, at); puffer[n] = at; }
    geo.instanceCount = 0; const m = new THREE.Mesh(geo, material); m.frustumCulled = false; m.renderOrder = ordnung; m.visible = false; gruppe.add(m); return { m, geo, puffer, n: 0 };
  };
  const vormult = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, side: THREE.DoubleSide };

  // ---- Flammen: aufrechte Flächen, die sich zur Kamera drehen; Form und Farbe aus aufsteigendem Rauschen
  const flammen = lage(ebene(), { iOrt: 3, iForm: 4 }, FLAMMEN, new THREE.ShaderMaterial({ uniforms: U, ...vormult, vertexShader: `
    attribute vec3 iOrt; attribute vec4 iForm; varying vec2 vUv; varying vec4 vF; ${RAUSCH}
    void main() { vUv = vec2(position.x + 0.5, position.y); vF = iForm;
      vec3 zu = cameraPosition - iOrt; vec3 quer = normalize(vec3(zu.z, 0.0, -zu.x) + vec3(1e-4, 0.0, 0.0)); float h = position.y;
      float b = texture2D(uRausch, vec2(iForm.z * 0.37 + uZeit * 0.21, h * 0.25 - uZeit * 0.45)).r - 0.5;
      vec3 p = iOrt + quer * (position.x * iForm.x * 1.7 + b * iForm.x * 0.9 * h) + vec3(uWind.x, 0.0, uWind.y) * h * h * 0.16 * iForm.y + vec3(0.0, h * iForm.y * (0.86 + 0.28 * sin(uZeit * 7.0 + iForm.z * 19.0) * 0.5 + 0.2 * b), 0.0);
      p += normalize(zu) * 0.9;                                                         // etwas vor das Dach, sonst schneidet die Fläche hinein
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`, fragmentShader: `
    varying vec2 vUv; varying vec4 vF; ${RAUSCH}
    void main() { float y = vUv.y, x = vUv.x * 2.0 - 1.0; vec2 q = vec2(vUv.x * 0.62 * (vF.x / 3.0) + vF.z, y * 0.42 * (vF.y / 4.5));
      float n1 = texture2D(uRausch, q - vec2(0.0, uZeit * 0.62)).r, n2 = texture2D(uRausch, q * 2.3 - vec2(uZeit * 0.05, uZeit * 1.05)).g;
      float n3 = texture2D(uRausch, q * 5.1 - vec2(uZeit * -0.09, uZeit * 1.7)).g; float n = n1 * 0.46 + n2 * 0.34 + n3 * 0.20; x += (n1 - 0.5) * 1.5 * y + (n2 - 0.5) * 0.5 * y;
      float breite = mix(0.78, 0.20, pow(y, 0.8)), rand = 1.0 - abs(x) / breite;
      float f = rand * 0.80 + (n - 0.5) * 3.1 * (0.30 + y) - y * 0.62 + 0.06; f *= smoothstep(0.0, 0.10, y) * (1.0 - smoothstep(0.80, 1.0, y));
      float a = smoothstep(0.0, 0.62, f) * vF.w * 0.86; if (a < 0.01) discard;
      float heiss = clamp(f * 0.98 - y * 0.42 + 0.05, 0.0, 1.0);
      vec3 c = mix(vec3(0.62, 0.10, 0.015), vec3(1.0, 0.40, 0.06), smoothstep(0.05, 0.38, heiss)); c = mix(c, vec3(1.0, 0.74, 0.24), smoothstep(0.34, 0.68, heiss)); c = mix(c, vec3(1.0, 0.95, 0.70), smoothstep(0.66, 1.0, heiss));
      gl_FragColor = vec4(c * a, a * mix(0.25, 0.70, smoothstep(0.1, 0.6, heiss))); }` }), 13);

  // ---- Rauch: Ballen steigen auf, werden größer, blasser und vom Wind verdreht; unten vom Feuer, oben von der Sonne beleuchtet
  const rauch = lage(ebene(), { iOrt: 3, iForm: 4 }, RAUCH, new THREE.ShaderMaterial({ uniforms: U, ...vormult, vertexShader: `
    attribute vec3 iOrt; attribute vec4 iForm; varying vec2 vUv; varying vec4 vR; varying vec3 vL; uniform vec3 uSonne; ${RAUSCH}
    void main() { float l = fract(uZeit / 17.0 + iForm.x), s = iForm.y, z = iForm.z; vec2 e = position.xy - vec2(0.0, 0.5);
      float hoch = (1.0 - pow(1.0 - l, 1.7)) * mix(34.0, 74.0, s), gross = mix(4.2, 21.0, pow(l, 0.85)) * mix(0.75, 1.1, s) * (0.8 + 0.45 * fract(z * 7.3));
      vec3 p = iOrt + vec3(uWind.x, 0.0, uWind.y) * (l * 17.0) * mix(0.35, 1.0, l) + vec3(sin(z * 40.0 + l * 5.0), 0.0, cos(z * 31.0 + l * 4.0)) * (0.35 + l * 4.2); p.y += hoch;
      float w = z * 20.0 + l * 1.6 * (z > 0.5 ? 1.0 : -1.0); vec2 d = mat2(cos(w), -sin(w), sin(w), cos(w)) * e;
      vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += d * gross; vUv = e + 0.5; float nah = smoothstep(4.0, 22.0, -mv.z);
      vR = vec4(l, s * nah, z, iForm.w); vec3 so = normalize((viewMatrix * vec4(uSonne, 0.0)).xyz); vL = vec3(mat2(cos(w), sin(w), -sin(w), cos(w)) * so.xy, so.z);
      gl_Position = projectionMatrix * mv; }`, fragmentShader: `
    varying vec2 vUv; varying vec4 vR; varying vec3 vL; uniform vec3 uRauchHell; uniform vec3 uRauchDunkel; ${RAUSCH}
    void main() { vec2 e = vUv * 2.0 - 1.0; float r = dot(e, e); if (r > 1.0) discard; vec2 q = vUv * 0.52 + vec2(vR.z * 3.7, vR.z * 1.9 - uZeit * 0.012);
      float n = texture2D(uRausch, q).r, m = texture2D(uRausch, q + vL.xy * 0.045).r, fein = texture2D(uRausch, q * 2.7).g;
      float d = (1.0 - r) * 1.05 + (n - 0.5) * 2.5 + (fein - 0.5) * 1.1 - 0.26; float a = smoothstep(0.0, 0.85, d) * smoothstep(0.0, 0.05, vR.x) * pow(1.0 - vR.x, 1.3) * mix(0.50, 0.78, vR.y) * vR.w * smoothstep(0.0, 0.15, vR.y);
      if (a < 0.006) discard;
      vec3 nn = normalize(vec3(e * 0.9 + (n - 0.5), 0.75)); float licht = clamp(dot(nn, vL) * 0.5 + 0.5 + (n - m) * 2.4, 0.0, 1.0);
      float ruass = mix(0.24, 0.62, smoothstep(0.0, 0.7, vR.x)); vec3 c = ruass * mix(uRauchDunkel * 0.75, uRauchHell * 1.45, licht * licht);
      c += vec3(1.0, 0.36, 0.07) * (1.0 - smoothstep(0.0, 0.20, vR.x)) * vR.y * (0.35 + 0.5 * n) * smoothstep(0.7, -0.6, e.y);              // Glut von unten
      gl_FragColor = vec4(c * a, a); }` }), 11);

  // ---- Funken: steigen taumelnd auf und verlöschen
  const fg = new THREE.InstancedBufferGeometry(); fg.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); fg.setIndex([0, 1, 2, 0, 2, 3]);
  const funken = lage(fg, { iOrt: 3, iForm: 4 }, FUNKEN, new THREE.ShaderMaterial({ uniforms: U, ...vormult, vertexShader: `
    attribute vec3 iOrt; attribute vec4 iForm; varying vec2 vUv; varying float vA; ${RAUSCH}
    void main() { float z = iForm.z, l = fract(uZeit / (2.6 + z * 2.8) + iForm.x); vec3 p = iOrt + vec3(uWind.x, 0.0, uWind.y) * l * 3.4 * (0.6 + z); p.y += l * (7.0 + 17.0 * z);
      p.xz += vec2(sin(uZeit * (2.0 + z * 3.0) + z * 50.0), cos(uZeit * (1.7 + z * 2.6) + z * 37.0)) * (0.3 + l * 2.4); vUv = position.xy; vA = iForm.y * (1.0 - l) * smoothstep(0.0, 0.05, l) * (0.55 + 0.45 * sin(uZeit * 23.0 + z * 90.0));
      vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * max(0.13 + 0.13 * z, -mv.z * 0.0016); gl_Position = projectionMatrix * mv; }`, fragmentShader: `
    varying vec2 vUv; varying float vA; void main() { float a = smoothstep(0.5, 0.05, length(vUv)) * vA; if (a < 0.02) discard; gl_FragColor = vec4(mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.86, 0.45), a) * a, 0.0); }` }), 14);

  // ---- Feuerschein: weiches, flackerndes Licht auf Boden und Wänden rundum (liegt als Scheibe über dem Gelände)
  const sg = new THREE.InstancedBufferGeometry(), RINGE = 5, SEK = 20, sp = [], si = []; for (let r = 0; r <= RINGE; r++) for (let s = 0; s < SEK; s++) sp.push(Math.cos(s / SEK * 6.28319) * r / RINGE, 0, Math.sin(s / SEK * 6.28319) * r / RINGE);
  for (let r = 0; r < RINGE; r++) for (let s = 0; s < SEK; s++) { const a = r * SEK + s, b = r * SEK + (s + 1) % SEK; si.push(a, b, a + SEK, b, b + SEK, a + SEK); }
  sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(si);
  const schein = lage(sg, { iOrt: 3, iForm: 4 }, 1, new THREE.ShaderMaterial({ uniforms: U, ...vormult, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: `
    attribute vec3 iOrt; attribute vec4 iForm; varying float vR; varying float vA; ${RAUSCH}
    void main() { vR = length(position.xz); vA = iForm.y * (0.80 + 0.12 * sin(uZeit * 9.0 + iForm.x * 30.0) + 0.08 * sin(uZeit * 17.0 + iForm.x * 11.0)); vec3 p = iOrt + position * iForm.z; p.y += 0.12 + iForm.w * position.x * 0.0; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`, fragmentShader: `
    varying float vR; varying float vA; void main() { float a = pow(max(0.0, 1.0 - vR), 1.8) * vA; gl_FragColor = vec4(vec3(1.0, 0.40, 0.10) * a * 0.55, 0.0); }` }), 4);
  const lagen = [flammen, rauch, funken, schein];

  const kern = new Map();       // Haus → { s: sichtbare Stärke, stellen, z: Kennzahlen }
  let anteil = 1, zeit = 0; const reihe = [];
  function aktualisiere(dt, kamera) {
    zeit += dt; U.uZeit.value = zeit; reihe.length = 0;
    for (const h of stadt.haeuser) {
      if (!h.brennbar) continue;
      const soll = h.zustand === "brennt" ? 0.25 + 0.75 * h.feuer : 0; let k = kern.get(h.id);
      if (!soll && !k) continue;
      if (!k) { k = { s: 0, rauch: 0, h, st: stellen(h), z: Array.from({ length: FUNKEN }, zufall) }; kern.set(h.id, k); }
      k.s += (soll - k.s) * Math.min(1, dt * (soll > k.s ? 1.1 : 2.2));                  // Feuer greift um sich / fällt beim Löschen zusammen
      k.rauch += ((soll ? Math.max(0.35, soll) : h.zustand === "zerstoert" ? 0.22 * (h.glimmst || 0) : 0) - k.rauch) * Math.min(1, dt * 0.35);     // Rauch hinkt nach
      if (!soll && k.s < 0.01 && k.rauch < 0.01) { kern.delete(h.id); continue; }
      k.d = kamera ? (h.position.x - kamera.position.x) ** 2 + (h.position.z - kamera.position.z) ** 2 : 0; if (k.st) reihe.push(k);
    }
    reihe.sort((a, b) => b.d - a.d); const start = Math.max(0, reihe.length - MAX_BRAENDE);     // fern zuerst (Durchsichtiges von hinten nach vorn)
    for (const l of lagen) l.n = 0;
    const setze = (l, ort, a, b, c, d) => { const i = l.n++; l.puffer.iOrt.array.set(ort, i * 3); const f = l.puffer.iForm.array; f[i * 4] = a; f[i * 4 + 1] = b; f[i * 4 + 2] = c; f[i * 4 + 3] = d; };
    for (let q = start; q < reihe.length; q++) {
      const { s, rauch: ra, h, st, z } = reihe[q], gr = Math.min(1.7, h.hoehe / 9), nf = Math.max(3, Math.round(FLAMMEN * anteil)), nr = Math.max(5, Math.round(RAUCH * anteil)), nk = Math.round(FUNKEN * anteil);
      if (s > 0.02) for (let i = 0; i < nf; i++) {
        const an = Math.min(1, Math.max(0, s * 1.3 * nf - i * 0.95)); if (an <= 0.02) continue;     // schwaches Feuer: wenige Flammen, starkes: das ganze Dach
        const w = i % 4 === 3 && st.wand.length, o = w ? st.wand[i % st.wand.length] : st.dach[(i * 7) % st.dach.length], m = 0.7 + 0.6 * z[i];
        setze(flammen, o, (1.5 + 1.3 * s) * gr * m * (w ? 0.75 : 1), (2.2 + 4.3 * s) * gr * m * (i % 5 === 0 ? 1.45 : 1) * (w ? 0.6 : 1), z[i] * 7 + i, an);
      }
      if (ra > 0.02) for (let i = 0; i < nr; i++) setze(rauch, st.dach[(i * 5) % Math.min(st.dach.length, 10)], (i + z[i]) / nr, Math.min(1, ra), z[(i * 3 + 1) % FUNKEN], Math.min(1, ra * 2.2));
      if (s > 0.1) { for (let i = 0; i < nk; i++) setze(funken, st.dach[(i * 11) % st.dach.length], z[i], Math.min(1, s * 1.4), z[(i + 9) % FUNKEN], 0);
        setze(schein, [h.position.x, hohen.hill(h.position.x, h.position.z), h.position.z], z[0], s, h.halbmesser * (2.0 + 1.6 * s), 0); }
    }
    for (const l of lagen) { l.geo.instanceCount = l.n; l.m.visible = l.n > 0; for (const p of Object.values(l.puffer)) { p.clearUpdateRanges(); p.addUpdateRange(0, l.n * p.itemSize); p.needsUpdate = l.n > 0; } }
  }
  return {
    /** Neue Runde in derselben Welt: Flammen und Rauch der alten verschwinden sofort (standen sonst bis 10 s über heilen Häusern) */
    neueRunde() { kern.clear(); },
    aktualisiere,
    /** Anteil der Teilchen je Grafikstufe (1 = voll) */
    setzeAnteil: (a) => { anteil = a; },
    freigeben() { ab(); szene.remove(gruppe); for (const l of lagen) { l.geo.dispose(); l.m.material.dispose(); } },
    abmelden: ab,
    info: () => ({ braende: reihe.length, flammen: flammen.n, rauch: rauch.n, funken: funken.n }),
  };
}
