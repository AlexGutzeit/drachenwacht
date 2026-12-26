// einsturz.js – Einstürze mit Wucht (Claude 26.12.2026, reine Zeichnung, nur im Browser). Alex: „Einstürze mit Wucht, auch eine sehr geile Idee … Die Häuser stehen nur nicht nah genug“
//   Häuser:  Abgebrannte Häuser sprangen von einem Bild zum nächsten in die Ruine. Jetzt zerbricht das wirkliche Modell in Stücke: erst sackt das Dach ein, dann brechen die Wände
//            von oben nach unten, Staub rollt nach außen, die Trümmer liegen eine Weile und versinken im Schutt der Ruine (ruine.js), die darunter schon steht.
//   Kirche:  Der Turm bricht über dem Schiff ab, neigt sich erst langsam (Fallgesetz eines stehenden Balkens), schlägt auf den Platz und zerschellt; die Glocke läutet ein letztes Mal und
//            springt aus dem Glockenstuhl. Er fällt von dem Drachen weg, der ihn zuletzt angegriffen hat – aber nie aufs Kirchenschiff und nie genau auf den Brunnen.
// Am Spiel ändert sich nichts: Zustand, Trefferfläche und Fristen des Hauses kommen aus brennen.js/stadt.js; hier wird nur der Wechsel auf „zerstoert“ abgelesen (gilt auch im Mehrspieler).

import * as THREE from "three";

let zz = 771203; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall(), klemme = (x, a, b) => Math.min(b, Math.max(a, x));
/** Zeichenobjekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen */
function ohneSpielZufall(fn) { const alt = Math.random; Math.random = zufall; try { return fn(); } finally { Math.random = alt; } }
const KANTE = 1.7, STUECK = 1.6, DAUER = 11, HOECHSTENS = 5, VORRAT = 4;      // VORRAT: so viele zerlegte Modelle (je rund 5 MB) bleiben höchstens liegen

// ---------------------------------------------------------------- Modell in Stücke zerlegen (je Modell einmal, über mehrere Bilder verteilt)
function* zerlege(geo) {
  const P = geo.getAttribute("position"), N = geo.getAttribute("normal"), U = geo.getAttribute("uv"), F = geo.getAttribute("aBwFarbe"), ix = geo.index, zahl = ix ? ix.count : P.count;
  let platz = zahl * 2, n = 0, pos = new Float32Array(platz * 3), nor = new Float32Array(platz * 3), uv = new Float32Array(platz * 2), far = new Uint8Array(platz * 4); const max2 = KANTE * KANTE;
  const groesser = () => { platz = Math.ceil(platz * 1.6); const g = (a, K, w) => { const b = new K(platz * w); b.set(a); return b; }; pos = g(pos, Float32Array, 3); nor = g(nor, Float32Array, 3); uv = g(uv, Float32Array, 2); far = g(far, Uint8Array, 4); };
  const ecke = (k) => [P.getX(k), P.getY(k), P.getZ(k), N.getX(k), N.getY(k), N.getZ(k), U.getX(k), U.getY(k), F.getX(k) * 255, F.getY(k) * 255, F.getZ(k) * 255, Math.round(F.getW(k) * 255)];
  const mitte = (a, b) => { const m = new Array(12); for (let i = 0; i < 11; i++) m[i] = (a[i] + b[i]) / 2; m[11] = a[11]; return m; }, l2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const lege = (e) => { pos.set([e[0], e[1], e[2]], n * 3); nor.set([e[3], e[4], e[5]], n * 3); uv.set([e[6], e[7]], n * 2); far.set([e[8], e[9], e[10], e[11]], n * 4); n++; };
  const teile = (A, B, C, tief) => { const ab = l2(A, B), bc = l2(B, C), ca = l2(C, A), l = Math.max(ab, bc, ca); if (l <= max2 || tief > 9) { if (n + 3 > platz) groesser(); lege(A); lege(B); lege(C); return; }
    if (l === ab) { const M = mitte(A, B); teile(A, M, C, tief + 1); teile(M, B, C, tief + 1); } else if (l === bc) { const M = mitte(B, C); teile(A, B, M, tief + 1); teile(A, M, C, tief + 1); } else { const M = mitte(C, A); teile(A, B, M, tief + 1); teile(M, B, C, tief + 1); } };
  for (let t = 0; t + 2 < zahl; t += 3) { teile(ecke(ix ? ix.getX(t) : t), ecke(ix ? ix.getX(t + 1) : t + 1), ecke(ix ? ix.getX(t + 2) : t + 2), 0); if (t % 96 === 0) yield; }
  // Dreiecke zu Brocken sammeln: Zelle im Raum (mit verbogenen Grenzen) und gleiche Oberfläche; Mitte = Mittel der Dreiecke
  const zellen = new Map(), zu = new Int32Array(n / 3), S = [];
  for (let t = 0; t < n; t += 3) { const x = (pos[t * 3] + pos[t * 3 + 3] + pos[t * 3 + 6]) / 3, y = (pos[t * 3 + 1] + pos[t * 3 + 4] + pos[t * 3 + 7]) / 3, z = (pos[t * 3 + 2] + pos[t * 3 + 5] + pos[t * 3 + 8]) / 3;
    const q = (w) => Math.floor(w / STUECK) + 64, art = far[t * 4 + 3] >> 3, key = q(x + 0.7 * Math.sin(y * 1.9 + z)) + 128 * (q(y + 0.6 * Math.sin(x * 2.3 + z * 1.7)) + 128 * (q(z + 0.7 * Math.sin(y * 2.1 + x)) + 128 * (art > 5 && art < 9 ? 1 : art === 2 || art === 3 ? 2 : 0)));
    let i = zellen.get(key); if (i === undefined) { i = S.length; zellen.set(key, i); S.push([0, 0, 0, 0, zufall()]); } const s = S[i]; s[0] += x; s[1] += y; s[2] += z; s[3]++; zu[t / 3] = i; if (t % 1536 === 0) yield; }
  const st = new Float32Array(n * 4); for (let t = 0; t < n / 3; t++) { const s = S[zu[t]]; for (let k = 0; k < 3; k++) st.set([s[0] / s[3], s[1] / s[3], s[2] / s[3], s[4]], (t * 3 + k) * 4); if (t % 1024 === 0) yield; }
  return ohneSpielZufall(() => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos.slice(0, n * 3), 3)); const n8 = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) n8[i * 4 + k] = Math.round(nor[i * 3 + k] * 127); { const b = new THREE.InterleavedBuffer(n8, 4); g.setAttribute("normal", new THREE.InterleavedBufferAttribute(b, 3, 0, true)); } g.setAttribute("uv", new THREE.BufferAttribute(uv.slice(0, n * 2), 2)); g.setAttribute("aBwFarbe", new THREE.BufferAttribute(far.slice(0, n * 4), 4, true)); g.setAttribute("aStueck", new THREE.BufferAttribute(st, 4)); g.userData.stuecke = S.length; return g; });
}

// ---------------------------------------------------------------- Bewegung der Stücke (im Schattierer, alles in Weltmaßen)
const BEWEGUNG = `
attribute vec4 aStueck; uniform float uT, uB, uH, uK, uAuf, uL; uniform vec3 uRutsch, uM, uG, uFall, uWurf; uniform vec2 uHang; uniform vec4 uTurm; uniform float uBruch;
vec3 eP; mat3 eR;
mat3 eDreh(vec3 a, float w) { float c = cos(w), s = sin(w), o = 1.0 - c; return mat3(o * a.x * a.x + c, o * a.x * a.y + a.z * s, o * a.z * a.x - a.y * s, o * a.x * a.y - a.z * s, o * a.y * a.y + c, o * a.y * a.z + a.x * s, o * a.z * a.x + a.y * s, o * a.y * a.z - a.x * s, o * a.z * a.z + c); }
float eH(float s, float k) { return fract(sin(s * 917.3 + k * 37.7) * 43758.5453); }
void eZerfall(vec3 ort) {
  vec3 W = (modelMatrix * vec4(ort, 1.0)).xyz, C = (modelMatrix * vec4(aStueck.xyz, 1.0)).xyz; float s = aStueck.w, h1 = eH(s, 1.0), h2 = eH(s, 2.0), h3 = eH(s, 3.0), h4 = eH(s, 4.0); vec3 achse = normalize(vec3(h1, h2, h3) - 0.5 + 1e-3);
  bool imTurm = uTurm.y > uTurm.x && aStueck.x > uTurm.x && aStueck.x < uTurm.y && aStueck.z > uTurm.z && aStueck.z < uTurm.w; float hr = clamp((C.y - uB) / uH, 0.0, 1.0); vec3 start = C, v; float t, dreh, haufen; eR = mat3(1.0);
  if (imTurm && C.y > uBruch) {                                          // der stürzende Turm: dreht sich um die Bruchkante, die Spitze hängt ein wenig nach
    float l = clamp((C.y - uBruch) / uL, 0.0, 1.0); vec3 quer = normalize(cross(vec3(0.0, 1.0, 0.0), uFall)); float w = uK * (1.0 - 0.07 * l * smoothstep(0.0, 0.8, uK)); eR = eDreh(quer, w); start = uG + uRutsch + eR * (C - uG); t = uT - uAuf - 0.10 * (1.0 - l) - 0.06 * h1;
    v = uFall * ((1.0 - l) * 1.5 + (0.5 + 7.0 * h2) * l) + quer * (h3 - 0.5) * (4.0 + 7.0 * l) + vec3(0.0, (0.5 + 5.5 * h4) * (0.35 + l), 0.0); dreh = 2.0 + 5.0 * h1; haufen = 0.15 + 1.5 * h3 * h3;
  } else {                                                                // Dach zuerst (nach innen), dann die Wände von oben nach unten (nach außen)
    vec2 aus = (C.xz - uM.xz); float r = length(aus) / max(uM.y, 1.0); aus /= max(length(aus), 0.5); float dach = smoothstep(0.52, 0.68, hr); t = uT - (imTurm ? uAuf + 0.10 + 0.45 * h1 : 0.10 + (1.0 - hr) * 0.62 + 0.34 * h1);
    v = vec3(aus.x, 0.0, aus.y) * mix((0.6 + 3.4 * h2 * hr) * (0.4 + r), -1.6 * h2 * r, dach) + vec3(h3 - 0.5, 0.0, h4 - 0.5) * 1.6 + uWurf * (0.35 + 0.65 * h2) * hr; dreh = mix(0.8, 2.6, h1) * (0.4 + hr); haufen = 0.05 + (1.0 - 0.7 * min(r, 1.0)) * 1.7 * h3 * h3;
  }
  t = max(t, 0.0); float g = uB + dot(uHang, start.xz - uM.xz) + haufen, hoch = max(0.0, start.y - g), tl = (v.y + sqrt(v.y * v.y + 19.6 * hoch)) / 9.8, tt = min(t, tl); vec3 p = start + v * tt; p.y = start.y + v.y * tt - 4.9 * tt * tt; float aus2 = max(0.0, t - tl); p.xz += v.xz * 0.14 * (1.0 - exp(-aus2 * 5.0));
  eR = eDreh(achse, dreh * tt) * eR; float ende = 6.0 + 2.6 * h2, w2 = clamp((uT - uAuf - ende) / 2.2, 0.0, 1.0); p.y -= w2 * 1.2; eP = p + eR * ((W - C) * (1.0 - w2));
}
`;
function stoff(vorlage, U) {
  const m = vorlage.clone(); m.clippingPlanes = null; m.side = THREE.DoubleSide; const vor = vorlage.onBeforeCompile, key = vorlage.customProgramCacheKey;
  m.onBeforeCompile = (s) => { vor.call(m, s); Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + BEWEGUNG)
    .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\neZerfall(position); transformedNormal = (viewMatrix * vec4(eR * inverseTransformDirection(transformedNormal, viewMatrix), 0.0)).xyz;")
    .replace("#include <project_vertex>", "vec4 mvPosition = viewMatrix * vec4(eP, 1.0); gl_Position = projectionMatrix * mvPosition;"); };
  m.customProgramCacheKey = () => key.call(vorlage) + "-zerfall"; return m;
}

export function erzeugeEinsturz({ szene, hoehe, stadt, bild, beiKrach = null, fein = () => true, beiSturz = null }) {
  const teile = new Map(), arbeit = [], laufend = [], vorher = new Map(); let anteil = 1; const _v = new THREE.Vector3(), _n = new THREE.Vector3();
  const haeuser = stadt.haeuser.filter(h => h.brennbar && h.teile), geoVon = (h) => h.teile[fein() ? 0 : 1].geometry;
  function vorbereiten(h) { const g = geoVon(h); if (teile.has(g) || arbeit.some(a => a.g === g)) return; arbeit.push({ g, z: zerlege(g) }); }
  function rechne(ms) { const bis = performance.now() + ms; while (arbeit.length && performance.now() < bis) { const a = arbeit[0], r = a.z.next(); if (r.done) { teile.set(a.g, r.value); arbeit.shift(); raeume(); } } }
  function raeume() { for (const [g, z] of teile) { if (teile.size <= VORRAT) return; if (laufend.some(e => e.netz && e.netz.geometry === z) || haeuser.some(h => h.zustand === "brennt" && (h.feuer || 0) > 0.2 && h.teile.some(t => t.geometry === g))) continue; z.dispose(); teile.delete(g); } }

  /** Turm im Modell suchen: Grundriss des obersten Drittels unter der Spitze */
  function turmVon(h) {
    if (h.art !== "kirche") return null; const p = h.teile[0].geometry.getAttribute("position"); let H = 0; for (let i = 0; i < p.count; i++) H = Math.max(H, p.getY(i));
    const b = [1e9, -1e9, 1e9, -1e9]; let mz = 0; for (let i = 0; i < p.count; i++) { const y = p.getY(i); mz += p.getZ(i) / p.count; if (y > H * 0.62) { b[0] = Math.min(b[0], p.getX(i)); b[1] = Math.max(b[1], p.getX(i)); b[2] = Math.min(b[2], p.getZ(i)); b[3] = Math.max(b[3], p.getZ(i)); } }
    if (b[1] <= b[0]) return null; const tx = (b[0] + b[1]) / 2, tz = (b[2] + b[3]) / 2, vorn = tz > mz ? 1 : -1; let halb = 0; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > H * 0.32 && y < H * 0.5) halb = Math.max(halb, (p.getZ(i) - tz) * vorn); }      // Mauerwerk breiter als der Helm: von der Mitte zur freien Vorderseite gemessen
    return { b: [tx - halb - 0.35, tx + halb + 0.35, tz - halb - (vorn < 0 ? 0.6 : 0.15), tz + halb + (vorn > 0 ? 0.6 : 0.15)], H };
  }
  /** Fallrichtung: vom nächsten Feuerdrachen weg; höchstens 100° neben der Turmseite (nie aufs Schiff), nie genau auf den Brunnen */
  function fallRichtung(h, turmMitte, drachen) {
    const vorn = Math.atan2(turmMitte.x - h.position.x, turmMitte.z - h.position.z), winkel = (x, z) => Math.atan2(x, z), diff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)); let best = null, ab = 220;
    for (const d of drachen) { if (d.art !== "feuer" || d.lebt === false || d.gruppe.visible === false) continue; const e = d.gruppe.position.distanceTo(turmMitte); if (e < ab) { ab = e; best = d; } }
    let w = best ? winkel(turmMitte.x - best.gruppe.position.x, turmMitte.z - best.gruppe.position.z) : vorn + zw(-0.9, 0.9); w = vorn + klemme(diff(w, vorn), -1.75, 1.75);
    const bx = stadt.markt.x - turmMitte.x, bz = stadt.markt.z - turmMitte.z, bw = winkel(bx, bz), eng = Math.asin(Math.min(0.9, 7.2 / Math.max(6, Math.hypot(bx, bz)))), d = diff(w, bw); if (Math.abs(d) < eng) w = bw + (d < 0 ? -eng : eng); return w;
  }

  function starte(h, drachen, kamera) {
    const g = teile.get(geoVon(h)) || teile.get(h.teile[1].geometry) || teile.get(h.teile[0].geometry), p = h.position, weit = kamera ? p.distanceTo(kamera.position) : 0; const turm = turmVon(h); if (weit > 520) return;
    const hoch = Math.max(h.hoehe, h.bildHoehe || 0), hb = h.kasten ? h.kasten.hb : h.halbmesser * 0.7, ht = h.kasten ? h.kasten.ht : h.halbmesser * 0.7; let basis = p.y; const R = Math.hypot(hb, ht), hx = (hoehe(p.x + 6, p.z) - hoehe(p.x - 6, p.z)) / 12, hz = (hoehe(p.x, p.z + 6) - hoehe(p.x, p.z - 6)) / 12; basis = hoehe(p.x, p.z);
    const e = { h, t: 0, dauer: DAUER, hb, ht, hoch, basis, R, netz: null, turm: null, qualm: 0, ruineAb: 0.55 };
    if (g && laufend.length < HOECHSTENS && !h._ohneModell) {
      const quelle = h.teile[0]; quelle.updateWorldMatrix(true, false);
      const U = { uT: { value: 0 }, uB: { value: basis }, uH: { value: turm ? Math.max(8, h.hoehe * 0.45) : hoch }, uK: { value: 0 }, uAuf: { value: 0 }, uL: { value: 1 }, uM: { value: new THREE.Vector3(p.x, Math.max(hb, ht), p.z) }, uG: { value: new THREE.Vector3() }, uRutsch: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(0, 0, 1) }, uWurf: { value: new THREE.Vector3(zw(-1, 1), 0, zw(-1, 1)) }, uHang: { value: new THREE.Vector2(hx, hz) }, uTurm: { value: new THREE.Vector4(0, 0, 0, 0) }, uBruch: { value: 1e6 } };
      if (turm) {
        const b = turm.b, M = quelle.matrixWorld; _v.set((b[0] + b[1]) / 2, 0, (b[2] + b[3]) / 2).applyMatrix4(M); const mitte = _v.clone(), spitze = new THREE.Vector3((b[0] + b[1]) / 2, turm.H, (b[2] + b[3]) / 2).applyMatrix4(M).y, bruch = basis + (spitze - basis) * 0.27, L = spitze - bruch; mitte.y = bruch;
        const w = fallRichtung(h, mitte, drachen), f = new THREE.Vector3(Math.sin(w), 0, Math.cos(w)), halb = Math.min(b[1] - b[0], b[3] - b[2]) / 2 * 0.92, dreh = mitte.clone().addScaledVector(f, halb), zielY = hoehe(dreh.x + f.x * L, dreh.z + f.z * L);
        U.uTurm.value.set(...b); U.uBruch.value = bruch; U.uL.value = L; U.uG.value.copy(dreh); U.uFall.value.copy(f); U.uAuf.value = 99;
        e.turm = { w: 0.03, v: 0.05, ziel: Math.PI / 2 + Math.atan2(basis + 1.2 - zielY, L), L, f, gewarnt: false, dreh, mitte, spitze, auf: null, glocke: 0, knarz: 0 };
      }
      e.U = U; e.netz = ohneSpielZufall(() => { const m = new THREE.Mesh(g, stoff(h.klonMat || quelle.material, U)); m.matrixAutoUpdate = false; m.matrix.copy(quelle.matrixWorld); m.matrixWorld.copy(quelle.matrixWorld); m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.name = "Einsturz"; szene.add(m); return m; });
      if (h.klonMat) e.netz.material.color.copy(h.klonMat.color).multiplyScalar(1.25); if (h.ruine) h.ruine.gruppe.visible = false;
    }
    laufend.push(e); rolle(e, 1);
  }
  /** Staub, der aus allen Seiten quillt und flach nach außen rollt */
  function rolle(e, stark) {
    const c = Math.cos(e.h.rotationY), s = Math.sin(e.h.rotationY), n = 26 * stark * Math.max(0.4, anteil), p = e.h.position;
    for (let i = 0; i < n; i++) { const w = zufall() * 6.283, lx = Math.cos(w) * e.hb * zw(0.7, 1.15), lz = Math.sin(w) * e.ht * zw(0.7, 1.15), x = p.x + lx * c + lz * s, z = p.z - lx * s + lz * c, dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz) || 1, v = zw(4, 15) * stark; bild().dunst.neu(x, e.basis + zw(0.2, e.hoch * 0.35), z, dx / l * v, zw(0.5, 5), dz / l * v, 1 + zufall() * 0.99, zw(2.2, 4.8), 0.7, zw(5, 10), zw(0.4, 0.65)); }
  }
  function brocken(x, y, z, vx, vy, vz, art, gross, dauer = zw(6, 12)) { bild().brocken.neu(x, y, z, vx, vy, vz, zufall(), dauer, Math.max(0, hoehe(x + vx, z + vz)), gross, art); }

  /** ab gut 40° Neigung rutscht der Fuß des Turms von der Bruchkante und kommt mit ihm am Boden an */
  function rutscht(e) { const T = e.turm, a = klemme((T.w - 0.75) / (T.ziel - 0.75), 0, 1), k = a * a * (1.6 - 0.6 * a); e.U.uRutsch.value.set(T.f.x * 1.6 * k, -(T.mitte.y - e.basis - 1.2) * k, T.f.z * 1.6 * k); }
  function turmSchritt(e, dt) {
    const T = e.turm, U = e.U; if (T.auf != null) return;
    T.v += dt * 1.5 * 9.81 / T.L * Math.sin(T.w); T.w += T.v * dt; U.uK.value = T.w; rutscht(e);
    if (!T.gewarnt && e.t > 0.4) { T.gewarnt = true; if (beiSturz) beiSturz(T.dreh, T.f, T.L); }
    if (e.t > 0.25 && T.glocke === 0) { T.glocke = 1; if (beiKrach) beiKrach("glocke", _v.copy(T.mitte).setY(T.spitze - 6), 0); }
    if (T.w > 0.2 && T.knarz === 0) { T.knarz = 1; if (beiKrach) beiKrach("turmbruch", T.mitte, 10); }
    // an der Bruchkante rieseln Steine und Staub
    if (T.w < 1.2) { T.rest = (T.rest || 0) + dt * 40 * Math.max(0.5, anteil); while (T.rest >= 1) { T.rest--; const a = zw(-2.6, 2.6), b = zw(-2.6, 2.6); if (zufall() < 0.55) brocken(T.mitte.x + a, T.mitte.y + zw(-0.5, 1), T.mitte.z + b, T.f.x * zw(0, 4) + zw(-2, 2), zw(0, 3), T.f.z * zw(0, 4) + zw(-2, 2), 1, zw(0.25, 0.7)); else bild().dunst.neu(T.mitte.x + a, T.mitte.y + zw(-1, 1), T.mitte.z + b, zw(-3, 3), zw(-3, 1), zw(-3, 3), 1 + zufall() * 0.99, zw(1.5, 3), -0.5, zw(2.5, 5), 0.5); } }
    if (T.w >= T.ziel) aufschlag(e);
  }
  function aufschlag(e) {
    const T = e.turm; T.w = T.ziel; e.U.uK.value = T.ziel; rutscht(e); T.auf = e.t; e.U.uAuf.value = e.t; e.dauer = e.t + DAUER; const f = T.f, qx = f.z, qz = -f.x, schluss = _n.copy(T.dreh).addScaledVector(f, T.L * 0.7); schluss.y = hoehe(schluss.x, schluss.z);
    for (let l = 0.12; l <= 1.02; l += 0.045) { const x = T.dreh.x + f.x * T.L * l, z = T.dreh.z + f.z * T.L * l, y = hoehe(x, z), k = Math.max(0.5, anteil);
      for (let i = 0; i < 7 * k; i++) { const seit = zufall() < 0.5 ? -1 : 1, v = zw(5, 17) * (0.5 + 0.6 * l); bild().dunst.neu(x + qx * seit * zw(0, 2.5), y + zw(0.2, 2), z + qz * seit * zw(0, 2.5), qx * seit * v + f.x * zw(-1, 6) * l, zw(1, 9), qz * seit * v + f.z * zw(-1, 6) * l, 1 + zufall() * 0.99, zw(2.6, 5.6), 0.8, zw(5, 10.5), zw(0.45, 0.7)); }
      for (let i = 0; i < 5 * k; i++) { const seit = zufall() < 0.5 ? -1 : 1, v = zw(2, 13); brocken(x + qx * seit * zw(0, 2.4), y + zw(0.5, 3), z + qz * seit * zw(0, 2.4), qx * seit * v + f.x * zw(-2, 8) * l, zw(4, 14), qz * seit * v + f.z * zw(-2, 8) * l, l > 0.62 && zufall() < 0.55 ? 3 : zufall() < 0.15 ? 2 : 1, zw(0.4, 1.1), zw(9, 16)); } }
    if (beiKrach) beiKrach("turm", schluss, 60); wirfGlocke(e);
  }
  // ---- die Glocke: springt aus dem Glockenstuhl, hüpft und rollt aus
  let glockenGeo = null; const BRONZE = ohneSpielZufall(() => new THREE.MeshStandardMaterial({ color: 0x8a6a2e, roughness: 0.42, metalness: 0.75, side: THREE.DoubleSide }));
  function wirfGlocke(e) { const T = e.turm, l = T.L * 0.52, x = T.dreh.x + T.f.x * l, z = T.dreh.z + T.f.z * l; glockenGeo ??= ohneSpielZufall(() => new THREE.LatheGeometry([[0.02, 1.15], [0.30, 1.12], [0.42, 0.95], [0.48, 0.6], [0.60, 0.25], [0.86, 0.0], [0.80, 0.02], [0.52, 0.28], [0.40, 0.6], [0.34, 0.92], [0.02, 1.0]].map(([a, b]) => new THREE.Vector2(a, b - 0.55)), 28));
    const m = ohneSpielZufall(() => new THREE.Mesh(glockenGeo, BRONZE)); m.castShadow = true; m.scale.setScalar(1.15); m.name = "Glocke"; m.position.set(x, hoehe(x, z) + 2.6, z); szene.add(m); const seit = zufall() < 0.5 ? -1 : 1; e.glocke = { m, v: new THREE.Vector3(T.f.x * 7 + T.f.z * 3 * seit, 6.5, T.f.z * 7 - T.f.x * 3 * seit), w: 0, schlaege: 0, achse: new THREE.Vector3() }; }
  function glockeSchritt(e, dt) { const G = e.glocke, m = G.m, v = G.v; if (e.t > e.dauer - 1.5) { m.position.y -= dt * 1.6; return; } const flach = Math.hypot(v.x, v.z); if (flach < 0.12 && Math.abs(v.y) < 0.5) return; v.y -= 9.8 * dt; m.position.addScaledVector(v, dt); const g = hoehe(m.position.x, m.position.z) + 0.82;
    if (m.position.y < g) { m.position.y = g; if (v.y < -1.5 && G.schlaege < 4) { G.schlaege++; if (beiKrach) beiKrach("glockeAuf", m.position, -v.y); } v.y = v.y < -1.5 ? -v.y * 0.36 : 0; const b = Math.exp(-dt * 0.9); v.x *= b; v.z *= b; }
    const s = stadt.kollidiert(_v.copy(m.position)); if (s && s !== e.h) { v.x = v.z = 0; } if (flach > 0.05) { G.achse.set(v.z / flach, 0, -v.x / flach); m.rotateOnWorldAxis(G.achse, flach / 0.85 * dt); if (G.schlaege > 1) { _v.set(0, 1, 0).applyQuaternion(m.quaternion); m.rotateOnWorldAxis(_n.set(-_v.z, 0, _v.x).normalize(), klemme(_v.y, -1, 1) * -dt * 1.5); } } }

  function beende(e) { if (e.netz) { szene.remove(e.netz); e.netz.material.dispose(); } if (e.glocke) szene.remove(e.glocke.m); if (e.h.ruine && e.h.zustand === "zerstoert") e.h.ruine.gruppe.visible = true; }

  /** je Bild; merken = nur den Stand übernehmen (Rundenbeginn, erstes Netzbild) */
  function aktualisiere(dt, drachen, kamera, merken = false) {
    for (const h of haeuser) { const v = vorher.get(h.id); if (h.zustand === "brennt" && (h.feuer || 0) > 0.2) vorbereiten(h); if (v !== h.zustand) { if (v === "brennt" && h.zustand === "zerstoert" && !merken) { h._ohneModell = !!h._warRohbau; starte(h, drachen, kamera); } vorher.set(h.id, h.zustand); } h._warRohbau = !!h._schnittAn; }
    for (let i = laufend.length - 1; i >= 0; i--) { const e = laufend[i]; e.t += dt;
      if (e.turm) turmSchritt(e, dt); if (e.glocke) glockeSchritt(e, dt); if (e.U) e.U.uT.value = e.t;
      if (e.t < 2.2) { e.qualm += dt * 30 * Math.max(0.4, anteil); while (e.qualm >= 1) { e.qualm--; const p = e.h.position, x = p.x + zw(-e.hb, e.hb), z = p.z + zw(-e.hb, e.hb); if (zufall() < 0.45) brocken(x, e.basis + zw(0.3, 0.8) * e.hoch * (1 - e.t / 2.6), z, zw(-6, 6), zw(0, 7), zw(-6, 6), zufall() < 0.4 ? 2 : e.h.dach === "schiefer" ? 3 : e.h.dach === "stroh" ? 4 : zufall() < 0.4 ? 1 : 0, zw(0.4, 1.0)); else bild().dunst.neu(x, e.basis + zw(0.5, 5), z, zw(-7, 7), zw(1, 6), zw(-7, 7), (zufall() < 0.3 ? 2 : 1) + zufall() * 0.99, zw(2.5, 5), 1.4, zw(5, 10), zw(0.35, 0.6)); } }
      if (!e.zweite && e.t > 0.55) { e.zweite = true; rolle(e, 1.25); if (beiKrach) beiKrach("einsturz", e.h.position, 26); }
      if (e.h.ruine && e.netz) e.h.ruine.gruppe.visible = e.h.zustand === "zerstoert" && e.t > e.ruineAb;
      if (e.t > e.dauer || e.h.zustand === "heil") { beende(e); laufend.splice(i, 1); } }
  }
  /** Ein Dreieck mit dem Zerfall-Schattierer und eine Glocke, damit beides schon beim Laden übersetzt wird (main.js legeSeltenesBereit) */
  function muster() { const h = haeuser[0]; if (!h) return null; return ohneSpielZufall(() => { const g = new THREE.BufferGeometry(), a = (name, w, K = Float32Array, norm = false) => g.setAttribute(name, new THREE.BufferAttribute(new K(3 * w).fill(1), w, norm)); a("position", 3); a("normal", 3); a("uv", 2); a("aBwFarbe", 4, Uint8Array, true); a("aStueck", 4);
    const v3 = () => ({ value: new THREE.Vector3(0, 1, 0.5) }), n = (x) => ({ value: x }), m = new THREE.Group(); m.add(new THREE.Mesh(g, stoff(h.originalMat || h.teile[0].material, { uT: n(0), uB: n(0), uH: n(1), uK: n(0), uAuf: n(0), uL: n(1), uM: v3(), uG: v3(), uRutsch: v3(), uFall: v3(), uWurf: v3(), uHang: n(new THREE.Vector2()), uTurm: n(new THREE.Vector4()), uBruch: n(1) }))); const gl = new THREE.Mesh(new THREE.OctahedronGeometry(0.1), BRONZE); gl.castShadow = true; m.add(gl); return m; }); }
  return { aktualisiere, /** einmal je Bild (nicht je Rechenschritt: bei 15 Bildern/s wären das vier Happen je Bild) */ jeBild() { if (arbeit.length) rechne(2.5); }, raeume() { for (const e of laufend) beende(e); laufend.length = 0; }, muster, setzeAnteil: (x) => { anteil = x; }, starte, vorbereiten, rechne, laufend, bereit: (h) => teile.get(geoVon(h)) || null, abmelden() { for (const e of laufend) beende(e); laufend.length = 0; arbeit.length = 0; vorher.clear(); for (const z of teile.values()) z.dispose(); teile.clear(); if (glockenGeo) glockenGeo.dispose(); BRONZE.dispose(); } };
}
