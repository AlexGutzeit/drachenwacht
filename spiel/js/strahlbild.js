// strahlbild.js – sichtbarer Feuer- und Wasserstrahl der Drachen (Claude 23.12.2026, Grafikpaket 2; reine Zeichnung, nur im Browser).
// Die Teilchen aus strahlen.js gehören zum SPIEL (sie treffen, löschen, zünden) und rechnen unverändert weiter; gezeichnet werden sie hier neu
// (partikel.strahlBild macht die alten durchsichtig). Je Quelle laufen Ballen/Strähnen in einen Ringpuffer (Ort, Geburt, Geschwindigkeit) –
// dreht sich der Drache, biegt sich der Strahl von selbst. Bahn, Tempo und Reichweite wie im Spiel (strahl-werte.js).

import * as THREE from "three";
import { strahlTempo, STRAHL_SCHWERKRAFT } from "./strahl-werte.js";
import { beiTageszeit } from "./tageszeit.js";

let zz = 55117; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const RAUSCH = `float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float r2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`;

export function erzeugeStrahlbild({ szene, pruefe, vorrat }) {
  const U = { uZeit: { value: 0 }, uEgo: { value: 0 }, uLicht: { value: new THREE.Vector3(1, 1, 1) } };
  const ab = beiTageszeit((t) => { const c = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(); U.uLicht.value.set(0.6 + 0.4 * c.r, 0.6 + 0.4 * c.g, 0.6 + 0.4 * c.b).multiplyScalar(0.25 + 0.75 * (t.helle ?? 1)); });
  const gruppe = new THREE.Group(); gruppe.name = "Strahlbild"; szene.add(gruppe);
  function lage(anzahl, vs, fs, ordnung) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = anzahl;
    const A = ["iA", "iB", "iC"].map(n => { const at = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at); return at; }); for (let i = 0; i < anzahl; i++) A[0].array[i * 4 + 3] = -1e3;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      // iA = Ort + Geburt · iB = Geschwindigkeit + Zufall · iC = Lebensdauer, Schwerkraft, Größe, Stärke
      vertexShader: `attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; varying vec2 vUv; varying vec4 vP; uniform float uZeit; uniform float uEgo; ${vs}`, fragmentShader: `varying vec2 vUv; varying vec4 vP; uniform float uZeit; uniform float uEgo; uniform vec3 uLicht; ${RAUSCH} ${fs}` }));
    m.frustumCulled = false; m.renderOrder = ordnung; m.visible = false; gruppe.add(m); let i = 0, von = anzahl, bis = -1, juengste = -1e3;
    return { neu(p, geburt, v, leben, schwere, groesse, staerke) { A[0].array.set([p.x, p.y, p.z, geburt], i * 4); A[1].array.set([v.x, v.y, v.z, zufall()], i * 4); A[2].array.set([leben, schwere, groesse, staerke], i * 4); von = Math.min(von, i); bis = Math.max(bis, i); i = (i + 1) % anzahl; juengste = zeit; },
      schreibe(dauer) { m.visible = zeit - juengste < dauer; if (bis >= von) { for (const a of A) { /* nie selbst leeren: mehrere Rechenschritte je Bild, three leert nach dem Hochladen */ if (a.updateRanges.length > 40) { a.clearUpdateRanges(); a.addUpdateRange(0, anzahl * 4); } a.addUpdateRange(von * 4, (bis - von + 1) * 4); a.needsUpdate = true; } von = anzahl; bis = -1; } } };
  }
  const BAHN = `float t = uZeit - iA.w, l = t / iC.x; vec3 p = iA.xyz + iB.xyz * t; p.y -= 0.5 * iC.y * t * t; vec4 mv = viewMatrix * vec4(p, 1.0); vec3 vv = (viewMatrix * vec4(iB.xyz - vec3(0.0, iC.y * t, 0.0), 0.0)).xyz; vec2 L = normalize(vv.xy + vec2(1e-4, 0.0)); vP = vec4(l, iB.w, iC.w, length(vv.xy) / max(length(vv), 1.0)); bool da = l >= 0.0 && l < 1.0;`;
  // ---- Feuer: Ballen, die am Maul klein und weiß-gelb sind, aufquellen, sich röten und in Ruß ausfransen
  const feuer = lage(1500, `void main() { ${BAHN} float g = mix(mix(0.30, 0.75, uEgo), 3.3, pow(max(l, 0.0), 0.85)) * iC.z;      /* Ego-Ansicht: Flamme setzt sichtbar am Maul an */ vUv = position.xy * 2.0; mv.xy += L * position.y * g * mix(1.0, mix(4.6, 1.6, smoothstep(0.0, 0.30, l)), vP.w) + vec2(-L.y, L.x) * position.x * g; gl_Position = da ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `
    void main() { float l = vP.x, z = vP.y * 37.0, r = length(vUv); float w = z + l * 2.0 * (vP.y > 0.5 ? 1.0 : -1.0); vec2 q = mat2(cos(w), sin(w), -sin(w), cos(w)) * vUv;
      float n = r2(q * 1.9 + z) * 0.50 + r2(q * 4.3 - vec2(z, uZeit * 3.0)) * 0.32 + r2(q * 9.0 + z * 2.0) * 0.18; float f = (1.0 - r) * 1.15 + (n - 0.5) * mix(0.7, 2.5, l) - 0.12 - 0.25 * l;
      float a = smoothstep(0.0, 0.55, f) * (1.0 - smoothstep(0.70, 1.0, l)) * smoothstep(0.0, mix(0.03, 0.004, uEgo), l) * vP.z * mix(0.75, 0.52, l); if (a < 0.012) discard;
      float heiss = clamp(1.00 - l * 1.13 + (f - 0.45) * 0.75, 0.0, 1.0);
      vec3 c = mix(vec3(0.16, 0.06, 0.035), vec3(0.80, 0.15, 0.02), smoothstep(0.0, 0.25, heiss)); c = mix(c, vec3(1.0, 0.45, 0.07), smoothstep(0.20, 0.50, heiss)); c = mix(c, vec3(1.0, 0.76, 0.26), smoothstep(0.48, 0.78, heiss)); c = mix(c, vec3(1.0, 0.88, 0.52), smoothstep(0.86, 1.05, heiss)); c *= mix(0.80, 1.0, smoothstep(0.0, 0.25, l));
      gl_FragColor = vec4(c * a, a * mix(0.95, 0.55, smoothstep(0.2, 0.8, heiss))); }`, 13);
  // ---- Wasser: gestreckte Strähnen (geschlossener Strahl), dazwischen Sprühnebel, der sich ablöst
  const straehnen = lage(1650, `void main() { ${BAHN} float br = mix(0.20, 1.55, pow(max(l, 0.0), 1.1)) * iC.z, la = mix(mix(1.3, 0.35 + br, uEgo), 3.6, vP.w) * (0.8 + 0.5 * vP.y);      /* Ego-Ansicht: genau von hinten sähe man gekreuzte Streifen statt Tropfen */ vUv = position.xy * 2.0; mv.xy += L * position.y * la + vec2(-L.y, L.x) * position.x * br * mix(1.6, 1.0, vP.w); gl_Position = da ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `
    void main() { float l = vP.x, z = vP.y * 53.0; float n = r2(vec2(vUv.x * 2.6 + z, vUv.y * 1.4 - uZeit * 5.0 + z)) * 0.6 + r2(vec2(vUv.x * 7.0 - z, vUv.y * 3.4 - uZeit * 9.0)) * 0.4; float quer = 1.0 - vUv.x * vUv.x, laengs = 1.0 - pow(abs(vUv.y), 3.0);
      float a = smoothstep(0.10 + 0.42 * l, 0.75, quer * laengs * (0.55 + 0.75 * n)) * (1.0 - smoothstep(0.62, 1.0, l)) * smoothstep(0.0, mix(0.03, 0.004, uEgo), l) * vP.z * mix(0.80, 0.50, l); if (a < 0.012) discard;
      vec3 c = mix(vec3(0.20, 0.50, 0.72), vec3(0.80, 0.93, 0.98), smoothstep(0.35, 0.80, n + 0.25 * l)); c += pow(n, 7.0) * 1.3; gl_FragColor = vec4(c * uLicht * a, a * 0.85); }`, 13);
  const nebel = lage(420, `void main() { ${BAHN} p = iA.xyz + iB.xyz * (1.0 - exp(-t * 2.2)) / 2.2; p.y -= 0.25 * iC.y * t * t; mv = viewMatrix * vec4(p, 1.0); float g = mix(0.4, 4.2, sqrt(max(l, 0.0))) * iC.z; vUv = position.xy * 2.0; mv.xy += position.xy * g; gl_Position = da ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`, `
    void main() { float r = length(vUv); float n = r2(vUv * 2.0 + vP.y * 40.0) * 0.6 + r2(vUv * 4.6 - vP.y * 21.0) * 0.4; float a = smoothstep(0.0, 0.9, (1.0 - r) * 1.2 + (n - 0.5) * 1.4 - 0.1) * (1.0 - vP.x) * smoothstep(0.0, 0.12, vP.x) * 0.34 * vP.z; if (a < 0.008) discard; gl_FragColor = vec4(vec3(0.84, 0.92, 0.97) * uLicht * a, a); }`, 12);

  let zeit = 0, anteil = 1; const akk = new Map(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _h = new THREE.Vector3(), OBEN = new THREE.Vector3(0, 1, 0);
  /** Flugzeit bis zum ersten Hindernis (höchstens die Lebensdauer im Spiel) */
  function flugzeit(q, v, schwere) { for (let i = 1; i <= 14; i++) { const t = i * 0.064; if (pruefe(q.pos.x + v.x * t, q.pos.y + v.y * t - 0.5 * schwere * t * t, q.pos.z + v.z * t)) return Math.max(0.10, t - 0.02); } return 0.9; }
  function aktualisiere(dt, quellen, kamera) {
    zeit += dt; U.uZeit.value = zeit;
    for (const q of quellen) {
      if (!q.aktiv) continue; const wasser = q.art === "wasser", vr = q.unbegrenzt ? null : vorrat(q.id), leer = !!vr && (wasser ? vr.tank : vr.glut) <= 0.005; if (leer && !wasser) continue;
      if (kamera && q.pos.distanceToSquared(kamera.position) > 250000) continue;
      const tempo = strahlTempo(q.tempo) * (leer ? 0.45 : 1), schwere = STRAHL_SCHWERKRAFT[q.art]; _s.crossVectors(q.richtung, OBEN); if (_s.lengthSq() < 1e-6) _s.set(1, 0, 0); _s.normalize(); _h.crossVectors(_s, q.richtung).normalize();
      _v.copy(q.richtung).multiplyScalar(tempo); if (q.vel) _v.add(q.vel); const bis = flugzeit(q, _v, schwere);
      let a = akk.get(q.id); if (!a) akk.set(q.id, a = { m: 0, n: 0 });
      const gib = (l, rate, streu, tMin, leben, gross, st) => { const k = l === nebel ? "n" : "m"; a[k] += rate * anteil * dt * (leer ? 0.12 : 1); while (a[k] >= 1) { a[k] -= 1; const f = zufall() * dt, w = zufall() * 6.283, r = Math.pow(zufall(), 0.8) * streu * tempo, sp = tMin + (1 - tMin) * zufall();
        _p.copy(q.pos).addScaledVector(_h, -0.36).addScaledVector(q.richtung, 0.45);      /* aus dem offenen Rachen, nicht durch die Schnauze (nur Bild; der Treffpunkt bleibt) */ if (q.vel) _p.addScaledVector(q.vel, -f); _v.copy(q.richtung).multiplyScalar(tempo * sp).addScaledVector(_s, Math.cos(w) * r).addScaledVector(_h, Math.sin(w) * r); if (q.vel) _v.add(q.vel); l.neu(_p, zeit - f, _v, leben * (0.85 + 0.3 * zufall()), schwere, gross * (0.75 + 0.5 * zufall()), st); } };
      if (wasser) { gib(straehnen, 270, 0.045, 0.90, Math.min(0.86, bis), 1, 1); if (!leer) gib(nebel, 70, 0.075, 0.35, 1.0, 0.9, 1); } else gib(feuer, 210, 0.050, 0.82, Math.min(0.88, bis * 1.08), 1, 1);
    }
    feuer.schreibe(1.2); straehnen.schreibe(1.2); nebel.schreibe(1.5);
  }
  return { aktualisiere, setzeEgo: (w) => { U.uEgo.value = w; }, setzeAnteil: (x) => { anteil = x; }, abmelden: ab };
}
