// flugspuren.js – was ein Drache um sich herum bewegt (Claude 23.12.2026, Grafikpaket 2; reine Zeichnung, nur im Browser).
//   Wasser: Alex: „Sehr schön wäre es, wenn man mit dem Flügel durch das Wasser streift, wenn dann Spuren im Wasser gezogen werden“ – die Flügelspitze
//           setzt alle 0,8 m einen Schaumfleck und eine Kreiswelle; viele sich weitende Kreise hintereinander ergeben von selbst die V-Welle.
//           Dazu Tropfen, Ringe unter dem Tiefflug und dort, wo ein Strahl den See trifft.
//   Luft:   Staub/Schnee im Tiefflug, weiße Luftfäden an den Flügelspitzen in engen Kurven und im Boost, Luftzug für Gras und Bäume (luftzug.js).
// Jedes Teilchen wird einmal in einen Ringpuffer geschrieben (Ort, Geburt); alles Weitere rechnet die Grafikkarte.

import * as THREE from "three";
import { LUFT, LUFT_ANZAHL } from "./luftzug.js";
import { LICHT, beiTageszeit } from "./tageszeit.js";

let zz = 990017; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall();
const RAUSCH = `float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float r2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`;

export function erzeugeFlugspuren({ szene, hohen, hoehe, vorrat }) {
  const U = { uZeit: { value: 0 }, uSonne: LICHT.uSonne, uGlanz: LICHT.uGlanz, uLicht: { value: new THREE.Vector3(1, 1, 1) } };
  const ab = beiTageszeit((t) => { const c = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(); U.uLicht.value.set(0.55 + 0.45 * c.r, 0.55 + 0.45 * c.g, 0.55 + 0.45 * c.b).multiplyScalar(0.12 + 0.88 * (t.helle ?? 1)); });
  const gruppe = new THREE.Group(); gruppe.name = "Flugspuren"; szene.add(gruppe);
  const vormult = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, side: THREE.DoubleSide };
  const ECKEN = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
  /** Ringpuffer: a = Ort + Geburt, b/c = freie Werte */
  function lage(anzahl, vs, fs, ordnung) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(ECKEN, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = anzahl;
    const A = ["iA", "iB"].map(n => { const at = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at); return at; }); for (let i = 0; i < anzahl; i++) A[0].array[i * 4 + 3] = -1e3;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, ...vormult, vertexShader: `attribute vec4 iA; attribute vec4 iB; varying vec2 vUv; varying vec4 vB; varying float vL; varying vec3 vW; uniform float uZeit; ${vs}`, fragmentShader: `varying vec2 vUv; varying vec4 vB; varying float vL; varying vec3 vW; uniform float uZeit; uniform vec3 uSonne; uniform vec3 uGlanz; uniform vec3 uLicht; ${RAUSCH} ${fs}` }));
    m.frustumCulled = false; m.renderOrder = ordnung; m.visible = false; gruppe.add(m); let i = 0, von = anzahl, bis = -1, juengste = -1e3;
    return { m, neu(x, y, z, b0, b1, b2, b3) { A[0].array.set([x, y, z, zeit], i * 4); A[1].array.set([b0, b1, b2, b3], i * 4); von = Math.min(von, i); bis = Math.max(bis, i); i = (i + 1) % anzahl; juengste = zeit; },
      schreibe(dauer) { m.visible = zeit - juengste < dauer; if (bis >= von) { for (const a of A) { /* nie selbst leeren: mehrere Rechenschritte je Bild, three leert nach dem Hochladen */ if (a.updateRanges.length > 40) { a.clearUpdateRanges(); a.addUpdateRange(0, anzahl * 4); } a.addUpdateRange(von * 4, (bis - von + 1) * 4); a.needsUpdate = true; } von = anzahl; bis = -1; } } };
  }
  let zeit = 0;
  // ---- Kreiswellen: iB = Stärke, Ausbreitung m/s, Lebensdauer, Zufall
  const wellen = lage(320, `void main() { float t = uZeit - iA.w; vL = t / iB.z; vB = iB; float r = 0.5 + iB.y * t; vUv = position.xy * 2.0; vec3 p = vec3(iA.x + position.x * 2.0 * (r + 0.7), 0.10, iA.z + position.y * 2.0 * (r + 0.7)); vW = vec3(r, r + 0.7, 0.0);
      gl_Position = vL < 1.0 && vL >= 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`, `void main() { float d = length(vUv) * vW.y, w = d - vW.x; float a = exp(-w * w * 7.0) - 0.55 * exp(-(w + 0.62) * (w + 0.62) * 6.0); vec2 n = vUv / max(length(vUv), 1e-3);
      float s = (1.0 - vL) * (1.0 - vL) * vB.x * smoothstep(0.0, 0.06, vL); float licht = 0.5 + 0.5 * dot(n, normalize(uSonne.xz)); vec3 c = uGlanz * max(a, 0.0) * mix(0.08, 0.20, licht) * s; gl_FragColor = vec4(c, clamp(max(-a, 0.0) * 0.5 + max(a, 0.0) * 0.12, 0.0, 1.0) * s); }`, 8);
  // ---- Schaum: iB = Größe, Drehung, Lebensdauer, Zufall
  const schaum = lage(520, `void main() { float t = uZeit - iA.w; vL = t / iB.z; vB = iB; float g = iB.x * (0.55 + 1.1 * sqrt(max(vL, 0.0))); float c = cos(iB.y), s = sin(iB.y); vec2 e = mat2(c, s, -s, c) * (position.xy * vec2(1.0, 1.9)) * g; vUv = position.xy * 2.0; vW = vec3(iA.x + e.x, 0.13, iA.z + e.y);
      gl_Position = vL < 1.0 && vL >= 0.0 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`, `void main() { float r = length(vUv); float n = r2(vW.xz * 2.6 + vB.w * 30.0) * 0.6 + r2(vW.xz * 7.0) * 0.4; float a = smoothstep(0.24 + 0.58 * vL, 0.52 + 0.55 * vL, n * (1.30 - r * 0.75)) * (1.0 - smoothstep(0.7, 1.0, r)) * (1.0 - vL); a *= 0.85;
      if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * uLicht * a, a); }`, 9);
  // ---- Tropfen: iB = Geschwindigkeit xyz, Größe
  const tropfen = lage(700, `void main() { float t = uZeit - iA.w; vB = iB; vec3 p = iA.xyz + iB.xyz * t; p.y -= 4.9 * t * t; vL = t / 1.6; vUv = position.xy * 2.0; vW = p; vec4 mv = viewMatrix * vec4(p, 1.0); vec3 v = (viewMatrix * vec4(iB.xyz - vec3(0.0, 9.8 * t, 0.0), 0.0)).xyz; vec2 l = normalize(v.xy + vec2(1e-4)); float g = max(iB.w, -mv.z * 0.0011);
      mv.xy += l * position.y * g * (1.6 + length(v.xy) * 0.10) + vec2(-l.y, l.x) * position.x * g; gl_Position = vL < 1.0 && vL >= 0.0 && p.y > -0.1 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `void main() { float a = smoothstep(1.0, 0.25, length(vUv)) * (1.0 - vL) * 0.85; if (a < 0.02) discard; gl_FragColor = vec4(vec3(0.86, 0.95, 1.0) * uLicht * a, a * 0.75); }`, 14);
  // ---- Staub und Schnee: iB = Größe, Art (0 Staub, 1 Schnee, 2 Asche), Drehung, Aufstieg; Ort driftet nach außen
  const staub = lage(160, `void main() { float t = uZeit - iA.w; vL = t / 2.6; vB = iB; float g = iB.x * (0.6 + 2.4 * vL); vec3 p = iA.xyz + vec3(cos(iB.z), 0.0, sin(iB.z)) * (1.0 - exp(-t * 1.6)) * 5.0; p.y += iB.w * t + g * 0.25; float w = iB.z + t * 0.4; vec2 e = mat2(cos(w), sin(w), -sin(w), cos(w)) * position.xy; vUv = position.xy * 2.0; vW = p; vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += e * g;
      gl_Position = vL < 1.0 && vL >= 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `void main() { float r = length(vUv); float n = r2(vUv * 2.2 + vB.z * 9.0) * 0.6 + r2(vUv * 5.0 + vB.z * 4.0) * 0.4; float a = smoothstep(0.0, 0.7, (1.0 - r) * 1.1 + (n - 0.5) * 1.3 - 0.1) * smoothstep(0.0, 0.1, vL) * (1.0 - vL) * (vB.y > 0.5 && vB.y < 1.5 ? 0.55 : 0.30); if (a < 0.01) discard;
      vec3 c = vB.y > 1.5 ? vec3(0.22, 0.20, 0.19) : vB.y > 0.5 ? vec3(0.92, 0.95, 1.0) : vec3(0.66, 0.57, 0.42); gl_FragColor = vec4(c * uLicht * (0.75 + 0.3 * n) * a, a); }`, 12);
  // ---- Luftfäden: Streifen von iA.xyz nach iB.xyz, iB.w = Stärke
  const faeden = lage(900, `void main() { float t = uZeit - iA.w; vL = t / 0.75; vB = iB; vec4 a = viewMatrix * vec4(iA.xyz, 1.0), b = viewMatrix * vec4(iB.xyz, 1.0); vec2 l = normalize(b.xy - a.xy + vec2(1e-4, 0.0)); vec4 mv = mix(a, b, position.y + 0.5); mv.xy += vec2(-l.y, l.x) * position.x * max(0.05 + 0.30 * vL, -mv.z * 0.0016); vUv = vec2(position.x * 2.0, position.y); vW = iA.xyz;
      gl_Position = vL < 1.0 && vL >= 0.0 && iB.w > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `void main() { float a = (1.0 - vUv.x * vUv.x) * (1.0 - vL) * (1.0 - vL) * vB.w * 0.42; if (a < 0.01) discard; gl_FragColor = vec4(uLicht * a, a * 0.8); }`, 14);
  const lagen = [[wellen, 6], [schaum, 8], [tropfen, 1.7], [staub, 2.7], [faeden, 0.8]];

  const wasserBei = (x, z) => hohen.hill(x, z) < 0.05 && hoehe(x, z) < -0.12;
  const alt = new Map(); let nassKamera = 0, anteil = 1; const _v = new THREE.Vector3(), _q = new THREE.Vector3();
  function spritze(x, z, vx, vz, n, kraft) { for (let k = 0; k < n * anteil; k++) { const w = zufall() * 6.283, s = zw(0.6, 3.2) * kraft; tropfen.neu(x + zw(-0.3, 0.3), 0.1, z + zw(-0.3, 0.3), Math.cos(w) * s + vx * zw(0.10, 0.42), zw(2.0, 6.5) * kraft, Math.sin(w) * s + vz * zw(0.10, 0.42), zw(0.05, 0.14)); } }
  /** drachen: verwaltung.drachen; spieler für Tropfen auf der Kamera */
  function aktualisiere(dt, drachen, spieler, kamera) {
    zeit += dt; U.uZeit.value = zeit; const luft = [];
    for (const d of drachen) {
      let a = alt.get(d.id); if (!d.lebt || d.phase !== "flug" || !d.modell || !d.modell.fluegelPunkte || d.gruppe.visible === false) { alt.delete(d.id); continue; }
      const p = d.gruppe.position; if (kamera && p.distanceToSquared(kamera.position) > 90000) { alt.delete(d.id); continue; }
      if (!a) { a = { p: p.clone(), s: [null, null], y: 0, takt: 0, yaw: 0 }; alt.set(d.id, a); continue; }
      _v.subVectors(p, a.p).divideScalar(Math.max(dt, 1e-3)); const tempo = Math.min(70, _v.length()), yaw = d.gruppe.rotation.y, dreh = Math.abs(Math.atan2(Math.sin(yaw - a.yaw), Math.cos(yaw - a.yaw))) / Math.max(dt, 1e-3); a.kurve = (a.kurve || 0) + (Math.min(2, dreh) - (a.kurve || 0)) * Math.min(1, dt * 4); a.yaw = yaw; a.p.copy(p);
      const boden = Math.max(hoehe(p.x, p.z), 0), ueber = p.y - boden, wasser = wasserBei(p.x, p.z), fp = d.modell.fluegelPunkte(), schlag = Math.max(0, a.y - fp[2].y) / Math.max(dt, 1e-3); a.y = fp[2].y;
      // Luftzug: stark dicht über dem Boden, im Takt des Abschlags
      if (ueber < 20) luft.push([p.x, p.z, Math.pow(1 - ueber / 20, 1.3) * (0.5 + Math.min(0.5, schlag * 0.05)), 6 + ueber * 0.9, kamera ? p.distanceToSquared(kamera.position) : 0]);
      // Flügelspitzen
      [2, 5].forEach((k, seite) => {
        if (!fp[k]) return; const x = p.x + fp[k].x, y = p.y + fp[k].y, z = p.z + fp[k].z, v = a.s[seite];
        if (v) {
          const w = Math.hypot(x - v.x, z - v.z);
          if (y < 0.75 && wasserBei(x, z)) {                                                         // streift durchs Wasser
            const n = Math.min(6, Math.floor(w / 0.8 + v.rest)); v.rest = w / 0.8 + v.rest - n; const tief = Math.min(1, 0.45 + (0.75 - y) * 0.5), kraft = 0.45 + tempo / 45;
            for (let i = 1; i <= n; i++) { const f = i / n, sx = v.x + (x - v.x) * f, sz = v.z + (z - v.z) * f; schaum.neu(sx, 0, sz, zw(0.8, 1.5) * tief, Math.atan2(x - v.x, z - v.z) * -1 + zw(-0.4, 0.4), zw(4.0, 7.5), zufall()); if (zufall() < 0.75) wellen.neu(sx, 0, sz, 0.9 * tief, zw(1.2, 1.7), zw(3.2, 5.0), zufall()); }
            if (!v.drin) spritze(x, z, _v.x, _v.z, 26, 1.0 * kraft); else spritze(x, z, _v.x, _v.z, Math.ceil(n * 3.0), 0.7 * kraft);
            v.drin = true; if (d === spieler) nassKamera = Math.min(1, nassKamera + dt * 1.5 + (tempo > 20 ? dt : 0));
          } else v.drin = false;
          if ((a.kurve > 0.75 && tempo > 24 || tempo > 40) && ueber > 3 && w > 0.05 && w < 9) faeden.neu(v.x, v.y, v.z, x, y, z, Math.min(1, Math.max((a.kurve - 0.6) * 1.1, (tempo - 38) / 14)));
          v.x = x; v.y = y; v.z = z;
        } else a.s[seite] = { x, y, z, rest: 0, drin: false };
      });
      // Krallen (hängen rund 2 m unter der Körpermitte): im ganz tiefen Flug ziehen sie zwei durchgehende Bahnen
      if (wasser && ueber < 2.9) {
        const q = [Math.cos(yaw), -Math.sin(yaw)]; a.k = (a.k || 0) + tempo * dt / 0.7; const n = Math.min(5, Math.floor(a.k)); a.k -= n; const tief = Math.min(1, (2.9 - ueber) / 1.0);
        for (let i = 0; i < n; i++) for (const s of [-0.9, 0.9]) { const f = i / Math.max(1, n), sx = p.x + q[0] * s - _v.x * dt * f, sz = p.z + q[1] * s - _v.z * dt * f; schaum.neu(sx, 0, sz, zw(0.7, 1.3) * (0.5 + 0.5 * tief), -yaw + zw(-0.4, 0.4), zw(3.5, 6.5), zufall()); if (zufall() < 0.55) wellen.neu(sx, 0, sz, 0.8 * tief, zw(1.1, 1.6), zw(3.0, 4.6), zufall()); }
        if (n) spritze(p.x - _v.x * 0.03, p.z - _v.z * 0.03, _v.x, _v.z, 3 * n * tief, 0.35 + tempo / 60);
      }
      // Tiefflug: Ringe auf dem Wasser, Staub/Schnee an Land – bei jedem Abschlag
      a.takt -= dt;
      if (ueber < 9 && a.takt <= 0 && schlag > 1.2) {
        const s = Math.pow(1 - ueber / 9, 1.1); a.takt = 0.16;
        if (wasser) { for (let k = 0; k < 2; k++) wellen.neu(p.x + zw(-3, 3), 0, p.z + zw(-3, 3), 0.75 * s, zw(2.2, 3.2), zw(1.6, 2.4), zufall()); if (ueber < 3.5) spritze(p.x + zw(-2, 2), p.z + zw(-2, 2), _v.x * 0.3, _v.z * 0.3, 5, 0.6); }
        else { const art = boden > 150 ? 1 : 0; for (let k = 0; k < 3 * anteil * (art ? 1.5 : 1) * s + zufall(); k++) staub.neu(p.x + zw(-4, 4), boden + 0.2, p.z + zw(-4, 4), zw(1.2, 2.6), art, zufall() * 6.283, zw(0.2, 0.9)); }
      }
      // Strahl trifft den See
      if (d.letzteEingabe && d.letzteEingabe.spucken && (!vorrat || ((v) => (d.art === "wasser" ? v.tank : v.glut) > 0.01)(vorrat(d.id))) && d.modell.maulAnker && zufall() < dt * 26) {
        d.modell.maulAnker.getWorldPosition(_q); d.modell.maulAnker.getWorldDirection(_v); if (_v.y < -0.05) { const t = -_q.y / _v.y, x = _q.x + _v.x * t + zw(-1.2, 1.2), z = _q.z + _v.z * t + zw(-1.2, 1.2); if (t < 48 && wasserBei(x, z)) { wellen.neu(x, 0, z, zw(0.6, 1), zw(1.6, 2.6), zw(1.2, 2.2), zufall()); if (d.art === "wasser") spritze(x, z, 0, 0, 5, 0.8); } }
      }
    }
    luft.sort((x, y) => x[4] - y[4]); for (let i = 0; i < LUFT_ANZAHL; i++) { const l = luft[i], v = LUFT.value[i]; if (l) v.set(l[0], l[1], v.z + (l[2] - v.z) * Math.min(1, dt * 6), l[3]); else v.z *= Math.max(0, 1 - dt * 4); }
    nassKamera = Math.max(0, nassKamera - dt * 0.40); for (const [l, dauer] of lagen) l.schreibe(dauer);
  }
  return { aktualisiere, vergiss() { alt.clear(); }, wasserBei, kameraNass: () => nassKamera, benetzeKamera: (v) => { nassKamera = Math.max(nassKamera, v); }, setzeAnteil: (a) => { anteil = a; }, abmelden: ab };
}
