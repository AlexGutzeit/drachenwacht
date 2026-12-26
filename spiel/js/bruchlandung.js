// bruchlandung.js – sichtbare Wunden in der Luft und Bruchlandungen (Claude 26.12.2026, reine Zeichnung, nur im Browser). Alex: „Sichtbare Wunden auch klasse … zerfledderte Flügel … oder Löcher“,
// dazu mein Vorschlag vom 25.12.: „Angeschlagene Drachen ziehen Rauch oder Dampf hinter sich her. Abgeschossene pflügen durch Felder und Mauern, statt einfach zu verschwinden.“
//   Fahne:  Unter halber Lebensenergie qualmt ein Wasserdrache (Feuer hat ihn versengt), ein Feuerdrache dampft (Wasser hat ihn getroffen) – je schwächer, desto dichter.
//   Furche: Wer aufschlägt, rutscht mit seinem Schwung weiter (drachen.js: rutsche) und pflügt den Boden auf; Erdklumpen und Staub fliegen, die Furche bleibt eine Weile.
//   Bresche: Rutscht er gegen die Stadtmauer, bricht er hindurch. Das Loch ist nur gezeichnet (für lebende Drachen steht die Mauer), nach BRESCHE_ZEIT ist sie geflickt.
// Alles wird aus Lage und Phase der Drachen abgelesen und gilt deshalb auch im Mehrspieler. Löcher und Risse in den Flügeln: drachenhaut.js.

import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";
import { BRESCHEN } from "./stadt.js";

let zz = 330287; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall(), klemme = (x, a, b) => Math.min(b, Math.max(a, x));
const FURCHEN = 6, GLIEDER = 70, QUER = [-1, -0.62, -0.28, 0, 0.28, 0.62, 1], HOCH = [0.02, 0.62, 0.10, 0.05, 0.10, 0.62, 0.02], FURCHE_ZEIT = 45, BRESCHE_ZEIT = 40, BRESCHE_WEIT = 5.4;

export function erzeugeBruchlandung({ szene, hoehe, wasserBei, stadt, bild, beiKrach = null }) {
  const U = { uZeit: { value: 0 }, uSonne: LICHT.uSonne, uLicht: { value: new THREE.Vector3(1, 1, 1) } };
  const ab = beiTageszeit((t) => { const c = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(); U.uLicht.value.set(0.55 + 0.45 * c.r, 0.55 + 0.45 * c.g, 0.55 + 0.45 * c.b).multiplyScalar(0.14 + 0.86 * (t.helle ?? 1)); });
  // ---- Furchen: je ein Band aus GLIEDER Querreihen, das beim Rutschen länger wird; seitlich aufgeworfene Wälle
  const N = FURCHEN * GLIEDER * QUER.length, ort = new Float32Array(N * 3), art = new Float32Array(N * 3), ix = [];
  for (let f = 0; f < FURCHEN; f++) for (let g = 0; g < GLIEDER - 1; g++) for (let q = 0; q < QUER.length - 1; q++) { const a = (f * GLIEDER + g) * QUER.length + q, b = a + QUER.length; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const geo = new THREE.BufferGeometry(), aOrt = new THREE.BufferAttribute(ort, 3).setUsage(THREE.DynamicDrawUsage), aArt = new THREE.BufferAttribute(art, 3).setUsage(THREE.DynamicDrawUsage); geo.setAttribute("position", aOrt); geo.setAttribute("aArt", aArt); geo.setIndex(ix);
  const netz = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
    // aArt = quer (-1…1), längs (m), Geburt
    vertexShader: `attribute vec3 aArt; varying vec3 vA; varying vec3 vW; void main() { vA = aArt; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vA; varying vec3 vW; uniform float uZeit; uniform vec3 uSonne, uLicht; float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float r2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      void main() { float t = uZeit - vA.z; if (t < 0.0 || t > ${FURCHE_ZEIT}.0) discard; float q = abs(vA.x), n = r2(vW.xz * 0.9) * 0.45 + r2(vW.xz * 2.7) * 0.32 + r2(vW.xz * 7.0) * 0.23;
        float a = (1.0 - smoothstep(0.52 + 0.38 * n, 0.72 + 0.38 * n, q)) * (1.0 - smoothstep(${FURCHE_ZEIT - 12}.0, ${FURCHE_ZEIT}.0, t)); if (a < 0.02) discard;
        vec3 nrm = normalize(cross(dFdx(vW), dFdy(vW))); if (nrm.y < 0.0) nrm = -nrm; float licht = 0.40 + 0.60 * max(0.0, dot(normalize(nrm + vec3(n - 0.5, 0.0, r2(vW.zx * 2.7) - 0.5) * 1.1), normalize(uSonne)));
        vec3 c = mix(vec3(0.150, 0.095, 0.055), vec3(0.42, 0.29, 0.18), n) * mix(0.62, 1.12, smoothstep(0.15, 0.62, q)); c *= 0.85 + 0.3 * r2(vec2(vA.x * 9.0, vA.y * 0.6)); gl_FragColor = vec4(c * licht * uLicht, a); }` }));
  netz.frustumCulled = false; netz.renderOrder = 2; netz.visible = false; szene.add(netz); for (let i = 2; i < N * 3; i += 3) art[i] = -1e3;
  let naechste = 0, zeit = 0, anteil = 1, juengste = -1e3; const st = new Map(), breschen = [], _p = new THREE.Vector3();

  function reihe(f, p, dx, dz, breit) {
    if (f.zahl >= GLIEDER) return; const g = f.zahl++, sx = dz, sz = -dx;
    for (let r = g; r < GLIEDER; r++) for (let q = 0; q < QUER.length; q++) {      // die noch leeren Reihen liegen auf der letzten (keine langen Dreiecke)
      const i = ((f.nr * GLIEDER + r) * QUER.length + q) * 3, x = p.x + sx * QUER[q] * breit, z = p.z + sz * QUER[q] * breit; if (r === g) { ort[i] = x; ort[i + 2] = z; ort[i + 1] = hoehe(x, z) + 0.06 + HOCH[q] * f.wall * zw(0.6, 1.3); } else { const j = ((f.nr * GLIEDER + g) * QUER.length + q) * 3; ort[i] = ort[j]; ort[i + 1] = ort[j + 1]; ort[i + 2] = ort[j + 2]; }
      art[i] = QUER[q]; art[i + 1] = f.lang; art[i + 2] = zeit; }
    aOrt.needsUpdate = aArt.needsUpdate = true; juengste = zeit; netz.visible = true;
  }
  /** Art 5 = Erdklumpen, 1 = Mauerstein (sturzbild.js: brocken) */
  function wirf(p, dx, dz, tempo, anzahl, artNr, gross) { for (let i = 0; i < anzahl * Math.max(0.5, anteil); i++) { const w = zufall() * 6.283, s = zw(1, 7) * (0.4 + tempo / 25), x = p.x + zw(-2, 2), z = p.z + zw(-2, 2), vx = dx * tempo * zw(0.1, 0.8) + Math.cos(w) * s, vz = dz * tempo * zw(0.1, 0.8) + Math.sin(w) * s; bild().brocken.neu(x, p.y + zw(0, 1.2), z, vx, zw(3, 10) * (0.4 + tempo / 28), vz, zufall(), zw(5, 11), Math.max(0, hoehe(x + vx, z + vz)), gross * zw(0.6, 1.3), artNr); } }
  function wolke(p, anzahl, artNr, tempo, gross, stark, dx = 0, dz = 0) { for (let i = 0; i < anzahl * Math.max(0.5, anteil); i++) { const w = zufall() * 6.283, s = zw(2, 9) * (0.4 + tempo / 25); bild().dunst.neu(p.x + zw(-2, 2), p.y + zw(0, 2), p.z + zw(-2, 2), Math.cos(w) * s + dx * tempo * 0.4, zw(1, 8), Math.sin(w) * s + dz * tempo * 0.4, artNr + zufall() * 0.99, zw(1.4, 3.2), 0.6, zw(0.6, 1.3) * gross, stark); } }

  function bresche(h, p, dx, dz, tempo) {
    const i = breschen.length < BRESCHEN.length ? breschen.length : breschen.reduce((m, b, k) => (b.seit < breschen[m].seit ? k : m), 0); breschen[i] = { seit: zeit, p: p.clone(), h, dx, dz };
    const ux = Math.cos(h.rotationY), uz = -Math.sin(h.rotationY), q = (p.x - h.position.x) * ux + (p.z - h.position.z) * uz, mx = h.position.x + ux * q, mz = h.position.z + uz * q;      // Mitte des Mauerkörpers: das Loch geht durch die ganze Dicke
    BRESCHEN[i].set(mx, hoehe(mx, mz), mz, BRESCHE_WEIT); wirf(p, dx, dz, tempo, 60, 1, 0.85); wirf(p, -dx, -dz, tempo * 0.4, 18, 1, 0.8); wolke(p, 34, 1, tempo, 7, 0.6, dx, dz); if (beiKrach) beiKrach("mauer", p, tempo);
  }

  /** je Rechenschritt */
  function aktualisiere(dt, drachen, kamera) {
    zeit += dt; U.uZeit.value = zeit; if (netz.visible && zeit - juengste > FURCHE_ZEIT) netz.visible = false;
    for (const d of drachen) {
      if (d.gruppe.visible === false) { if (st.has(d.id)) st.delete(d.id); continue; }
      const p = d.gruppe.position, liegt = d.phase === "todt" || d.netzPhase === "t", faellt = !liegt && (d.phase === "sturz" || d.netzPhase === "s"); let a = st.get(d.id);
      if (a && a.liegt && !liegt) a = null;      // wieder auf den Beinen, ohne zwischendurch unsichtbar gewesen zu sein (Neustart, während er liegt): alles von vorn
      if (!a) { a = { p: p.clone(), akk: 0, f: null, liegt, getroffen: new Set(), qualm: 0, dach: null }; st.set(d.id, a); }      // wer beim ersten Blick schon liegt, schlägt nicht noch einmal auf
      const vx = (p.x - a.p.x) / Math.max(dt, 1e-3), vz = (p.z - a.p.z) / Math.max(dt, 1e-3), tempo = Math.min(45, Math.hypot(vx, vz)), weit = kamera ? p.distanceTo(kamera.position) : 0; a.p.copy(p); if (tempo > 1) { a.dx = vx / Math.hypot(vx, vz); a.dz = vz / Math.hypot(vx, vz); }
      if (weit > 420) continue;
      const nass = wasserBei(p.x, p.z);
      // ---- Fahne: Wunden rauchen bzw. dampfen
      const schwach = d.lebt ? klemme(1 - (d.gesundheit ?? 100) / 50, 0, 1) : liegt ? 0.6 : 1;
      if (schwach > 0 && (d.phase === "flug" || !d.lebt)) { a.akk += dt * (5 + 34 * schwach) * anteil * (faellt ? 1.6 : 1); const e = d.lebt ? d.letztesErgebnis : null, v = e ? e.tempo : 0, y = d.gruppe.rotation.y, s = Math.sin(y), c = Math.cos(y);
        while (a.akk >= 1) { a.akk--; const seite = zufall() < 0.5 ? -1 : 1, f = zufall() * dt; bild().dunst.neu(p.x - s * 2 + c * seite * zw(0.3, 1.8) - s * v * f, p.y + zw(-0.2, 1.0), p.z - c * 2 - s * seite * zw(0.3, 1.8) - c * v * f, s * v * 0.25 + zw(-1, 1), zw(0.5, 2.5), c * v * 0.25 + zw(-1, 1), (d.art === "wasser" ? 2 : 0) + zufall() * 0.99, zw(1.3, 2.8) * (0.7 + 0.5 * schwach), 1.3, zw(1.6, 3.2) * (0.7 + 0.7 * schwach), (0.22 + 0.34 * schwach) * (liegt ? 0.8 : 1)); } }
      // ---- im Fallen durch ein Dach
      if (faellt) { const h = stadt.kollidiert(p); if (h && h.brennbar !== false && h.zustand !== "zerstoert" && a.dach !== h) { a.dach = h; bild().ziegel(h, _p.set(vx, 0, vz), 1); wirf(p, 0, 0, 14, 16, 2, 0.9); if (beiKrach) beiKrach("dach", p, 20); } }
      // ---- Aufschlag und Furche
      if (liegt && !a.liegt) { a.liegt = true; if (!nass) { wirf(p, a.dx || 0, a.dz || 0, 22, 34, 5, 0.75); wolke(p, 26, 1, 20, 6, 0.55, a.dx || 0, a.dz || 0); if (beiKrach) beiKrach("boden", p, 25); a.f = { nr: naechste, zahl: 0, lang: 0, weg: 9, wall: zw(0.8, 1.2) }; naechste = (naechste + 1) % FURCHEN; }
        else { _p.set(p.x, 0.3, p.z); wolke(_p, 30, 0, 16, 4.5, 0.6, a.dx || 0, a.dz || 0); for (let i = 0; i < 16 * Math.max(0.5, anteil); i++) bild().dunst.neu(p.x + zw(-1.5, 1.5), 0.2, p.z + zw(-1.5, 1.5), zw(-2.5, 2.5) + (a.dx || 0) * 4, zw(9, 21), zw(-2.5, 2.5) + (a.dz || 0) * 4, zufall() * 0.99, zw(0.9, 1.8), 0.5, zw(1.4, 3.0), 0.75); /* Wassersäule */ if (beiKrach) beiKrach("wasser", p, 20); } }
      if (liegt && a.f && !nass && !a.dach) { a.f.weg += tempo * dt; a.f.lang += tempo * dt;
        if (a.f.weg > 0.75 && tempo > 0.8) { a.f.weg = 0; reihe(a.f, p, a.dx, a.dz, a.f.zahl === 0 ? 0.6 : (2.1 + 1.0 * Math.min(1, tempo / 14)) * (a.f.zahl < 3 ? 0.8 : 1) * zw(0.9, 1.1)); }
        if (tempo > 3) { a.qualm += dt * tempo * 2.4; while (a.qualm >= 1) { a.qualm--; wirf(p, a.dx, a.dz, tempo * 0.7, 1.4, 5, 0.55); if (zufall() < 0.7) wolke(p, 1, 1, tempo * 0.7, 4.6, 0.42, a.dx, a.dz); } } }
      // ---- durchs Dach gefallen: Er bricht durch die Wand wieder hinaus; ab da pflügt er
      if (liegt && a.dach && !stadt.kollidiert(_p.set(p.x, p.y + 1, p.z))) { a.dach = null; a.getroffen.add("raus"); _p.set(p.x - (a.dx || 0) * 2.5, p.y + 1, p.z - (a.dz || 0) * 2.5); wirf(_p, a.dx || 0, a.dz || 0, Math.max(14, tempo), 22, 2, 0.8); wirf(_p, a.dx || 0, a.dz || 0, Math.max(14, tempo), 26, 1, 0.65); wolke(_p, 26, 1, 16, 5.5, 0.6, a.dx || 0, a.dz || 0); if (beiKrach) beiKrach("haus", p, 22); }
      // ---- Hindernisse beim Rutschen
      if (liegt && tempo > 2) { let h = stadt.kollidiert(_p.set(p.x, p.y + 1, p.z)); if (h && h.art === "mauer" && !a.getroffen.has("m")) { a.getroffen.add("m"); bresche(h, p, a.dx, a.dz, tempo); }
        if (!a.dach && !a.getroffen.has("raus")) { h = stadt.kollidiert(_p.set(p.x + a.dx * 4.8, p.y + 1, p.z + a.dz * 4.8)); if (h && h.art !== "mauer" && !a.getroffen.has(h.id)) { a.getroffen.add(h.id); _p.set(p.x + a.dx * 6, p.y + 1, p.z + a.dz * 6); wolke(_p, 14, 1, 12, 5, 0.5); wirf(_p, -a.dx, -a.dz, 8, 14, 1, 0.55); if (beiKrach) beiKrach("haus", p, tempo); } } }
    }
    for (let i = 0; i < breschen.length; i++) { const b = breschen[i]; if (!b) continue; const t = zeit - b.seit; if (t > BRESCHE_ZEIT + 4) { BRESCHEN[i].w = 0; } else if (t > BRESCHE_ZEIT) BRESCHEN[i].w = BRESCHE_WEIT * (1 - (t - BRESCHE_ZEIT) / 4); }
  }
  return { aktualisiere, /** Neue Runde, Zeitsprung im Film: keine alten Furchen, die Mauer ist heil */ vergiss() { st.clear(); juengste = -1e3; netz.visible = false; for (let i = 2; i < N * 3; i += 3) art[i] = -1e3; aArt.needsUpdate = true; for (const b of BRESCHEN) b.w = 0; breschen.length = 0; }, setzeAnteil: (x) => { anteil = x; }, breschen, furchen: () => naechste, abmelden() { ab(); szene.remove(netz); for (const b of BRESCHEN) b.w = 0; st.clear(); } };
}
