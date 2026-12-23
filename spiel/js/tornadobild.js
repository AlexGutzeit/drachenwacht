// tornadobild.js – sichtbarer Wasser- bzw. Feuertornado (Claude 23.12.2026, Alex: „Wie sehen eigentlich die neuen Grafiken der Tornados aus?“;
// REINE ZEICHNUNG, nur im Browser). Statt dreier durchsichtiger Trichter eine Wolke mit Tiefe: Je Bildpunkt wandert der Sehstrahl durch den
// gebogenen Rüssel und sammelt Dichte (drehendes Rauschen, unten Gischt bzw. Glut und Staub). Wirkradius, Höhe und Kraft kommen unverändert
// aus tornado-modell.js; am Boden reicht der aufgewirbelte Kranz so weit, wie der Tornado wirkt.
import * as THREE from "three";
import { rauschTextur } from "./braende.js";
import { LICHT, beiTageszeit } from "./tageszeit.js";

export const TORNADO_SCHRITTE = { value: 22 };        // Genauigkeit je Grafikstufe (main.js)
const HELL = { value: new THREE.Vector3(1, 0.9, 0.8) }, DUNKEL = { value: new THREE.Vector3(0.4, 0.45, 0.55) };
beiTageszeit((t) => { const h = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(), d = new THREE.Color(t.himmelLicht).convertLinearToSRGB(), k = t.helle ?? 1; HELL.value.set(h.r, h.g, h.b).multiplyScalar(k); DUNKEL.value.set(d.r, d.g, d.b).multiplyScalar(k); });
let zz = 31337; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
// Form: Halbmesser des Rüssels in Höhe h (0…1) in Bodenradien, Biegung der Achse
const FORM = `uniform float uZeit; uniform float uR; uniform float uH;
// Alex 23.12.: „insgesamt höher und oben in die Breite auslaufen“ – oben geht der Rüssel in eine flache, drehende Wolke über
float halb(float h) { float o = smoothstep(0.40, 1.0, h); return uR * (0.36 + 0.26 * h + 0.70 * h * h + 5.4 * o * o * o) * (1.0 + 0.08 * sin(h * 21.0 - uZeit * 2.6) * (1.0 - o)); }
float weite(float h) { return uR * mix(2.5, 7.6, smoothstep(0.50, 0.84, h)); }
vec2 achse(float h) { return uR * 0.85 * (0.2 * h + 0.8 * h * h) * vec2(sin(uZeit * 0.8 + h * 3.1) + 0.45 * sin(uZeit * 1.6 + h * 7.0), cos(uZeit * 0.65 + h * 2.7) + 0.45 * cos(uZeit * 1.35 + h * 6.2)); }`;

export function baueTornadoBild(art) {
  const feuer = art === "feuer", gruppe = new THREE.Group(); gruppe.name = "Tornadobild";
  const U = { uZeit: { value: zufall() * 50 }, uR: { value: 14 }, uH: { value: 70 }, uKraft: { value: 1 }, uRausch: { value: rauschTextur() }, uMitte: { value: new THREE.Vector3() }, uSonne: LICHT.uSonne, uHell: HELL, uDunkel: DUNKEL, uBlitz: LICHT.uBlitz, uSchritte: TORNADO_SCHRITTE };
  const huelle = new THREE.CylinderGeometry(1, 1, 1, 30, 14, false); huelle.translate(0, 0.5, 0);
  const stoff = (innen) => new THREE.ShaderMaterial({ uniforms: U, ...MISCH, side: innen ? THREE.BackSide : THREE.FrontSide, depthTest: !innen,
    vertexShader: `${FORM} uniform vec3 uMitte; varying vec3 vOrt; void main() { float h = position.y; float weit = weite(h + 0.06);
      vec3 p = uMitte + vec3(position.x * weit * 1.02, -3.0 + h * (uH + 3.0), position.z * weit * 1.02); vOrt = p; vec3 k = cameraPosition - uMitte; float kh = clamp((k.y + 3.0) / (uH + 3.0), 0.0, 1.0); bool drin = k.y > -4.0 && k.y < uH + 1.0 && length(k.xz) < weite(kh + 0.06) * 1.05 + 1.0;
      gl_Position = drin == ${innen ? "true" : "false"} ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${FORM} uniform vec3 uMitte; uniform float uKraft; uniform sampler2D uRausch; uniform vec3 uSonne; uniform vec3 uHell; uniform vec3 uDunkel; uniform float uBlitz; uniform float uSchritte; varying vec3 vOrt;
      float streu(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      // x = Dichte, y = Rauschen, z = Abstand von der Achse (1 = Rand), w = Anteil Bodenkranz
      vec4 dichte(vec3 p) { float h = clamp(p.y / uH, 0.0, 1.0); vec2 q = p.xz - achse(h); float R = halb(h), l = length(q), rho = l / R; float w = atan(q.y, q.x) / 6.28318;
        float dr = ${feuer ? "1.0" : "-1.0"} * uZeit, spirale = ${feuer ? "-" : ""}0.42 * log(rho + 0.35);      // gleichmäßige Drehung + feste Spirale: verschieden schnelle Ringe wickelten das Rauschen mit der Zeit auf
        vec2 t1 = vec2(w * 2.0 + spirale + h * 1.6 + dr * 0.42, h * 2.4 - uZeit * ${feuer ? "0.20" : "0.10"} + rho * 0.22), t2 = vec2(w * 4.0 + spirale * 2.0 + h * 5.0 + dr * 1.05, h * 7.5 - uZeit * ${feuer ? "0.55" : "0.26"} - rho * 0.45), t4 = vec2(w * 9.0 + spirale * 3.0 + h * 9.0 + dr * 2.2, h * 17.0 - uZeit * 0.7 + rho * 0.9);
        float n = textureLod(uRausch, t1, 0.0).r * 0.50 + textureLod(uRausch, t2, 0.6).r * 0.32 + textureLod(uRausch, t4, 1.2).r * 0.18; n = clamp((n - 0.5) * 1.55 + 0.5, 0.0, 1.0);     // ohne Verkleinerungsstufen: die Schrittfolge mittelte sonst alles glatt
        float rohr = smoothstep(1.18, 0.50, rho + (n - 0.5) * 1.5) * (0.42 + 0.58 * smoothstep(0.05, 0.75, rho)) * mix(1.0, 0.42, smoothstep(0.62, 0.90, h)) * (1.0 - smoothstep(0.84, 1.0, h + (n - 0.5) * 0.22));
        float lg = length(p.xz) / (uR * 1.25), kr = 0.0; if (h < 0.15) { vec2 t3 = vec2(atan(p.z, p.x) / 6.28318 * 3.0 + dr * 0.25 + lg * 0.35, lg * 0.8 - p.y / (uR * 2.0) - uZeit * 0.16); float n3 = textureLod(uRausch, t3, 0.0).r; kr = smoothstep(1.12, 0.35, lg + (n3 - 0.5) * 1.35) * smoothstep(1.0, 0.0, p.y / (uR * (0.55 + 0.55 * n3)) ) * 0.75; n = mix(n, n3, step(rohr, kr) * 0.7); }
        return vec4(max(rohr, kr) * smoothstep(-0.5, 0.6, p.y), n, rho, kr / max(rohr + kr, 0.001)); }
      void main() { vec3 o = cameraPosition - uMitte, d = normalize(vOrt - cameraPosition);
        // zwei Abschnitte: schlanker Rüssel unten, breite Wolke oben – je ein Zylinder, damit die Schritte dort liegen, wo etwas ist
        vec3 summe = vec3(0.0); float rest = 1.0; vec2 so = normalize(uSonne.xz + vec2(1e-4, 0.0)); float a = dot(d.xz, d.xz) + 1e-6, b = dot(o.xz, d.xz), dy = abs(d.y) < 1e-4 ? 1e-4 : d.y, grenze = uH * 0.60; bool obenZuerst = o.y > grenze;
        for (int teil = 0; teil < 2; teil++) { bool oben = (teil == 0) == obenZuerst; float B = oben ? uR * 7.4 : uR * 2.7, y0 = oben ? grenze : -0.4, y1 = oben ? uH : grenze, c0 = dot(o.xz, o.xz) - B * B, disc = b * b - a * c0; if (disc < 0.0) continue;
          float ya = (y0 - o.y) / dy, yb = (y1 - o.y) / dy, t0 = max(max(0.0, (-b - sqrt(disc)) / a), min(ya, yb)), t1 = min((-b + sqrt(disc)) / a, max(ya, yb)); if (t1 <= t0) continue;
          float N = uSchritte * (oben ? 0.8 : 0.9), dt = (t1 - t0) / N, t = t0 + dt * mix(0.5, streu(floor(gl_FragCoord.xy) + fract(uZeit) * 7.0), 0.85);
          for (int i = 0; i < 40; i++) { if (float(i) >= N || rest < 0.03) break; vec3 p = o + d * t; vec4 s = dichte(p);
          if (s.x > 0.004) { float h = p.y / uH; float al = 1.0 - exp(-s.x * dt * ${feuer ? "0.30" : "0.26"} * (0.45 + 0.55 * uKraft) * 14.0 / uR * 1.1); vec2 q = p.xz - achse(clamp(h, 0.0, 1.0)); float seite = dot(normalize(q + 1e-4), so) * 0.5 + 0.5;
            float licht = clamp(seite * 0.75 + (s.y - 0.5) * 1.7 + 0.16 + h * 0.12, 0.0, 1.0); vec3 c;
            ${feuer ? `float heiss = clamp(1.12 - s.z * 0.42 + (s.y - 0.5) * 2.3 - h * 0.78 - s.w * 0.35, 0.0, 1.0); vec3 glut = mix(vec3(0.42, 0.06, 0.01), vec3(0.95, 0.30, 0.04), smoothstep(0.05, 0.38, heiss)); glut = mix(glut, vec3(1.0, 0.62, 0.15), smoothstep(0.36, 0.66, heiss)); glut = mix(glut, vec3(1.0, 0.90, 0.55), smoothstep(0.70, 1.0, heiss));
            vec3 rauch = mix(uDunkel * 0.20, uHell * 0.42, licht) + vec3(0.42, 0.11, 0.02) * (1.0 - h) * s.y; c = mix(rauch, glut, smoothstep(0.02, 0.30, heiss));`
            : `vec3 sonne = max(mix(vec3(max(uHell.r, max(uHell.g, uHell.b))), uHell, 0.45), vec3(0.30, 0.36, 0.46)), schatten = max(uDunkel, vec3(0.16, 0.20, 0.28)); vec3 grund = mix(vec3(0.16, 0.36, 0.50), vec3(0.72, 0.90, 0.98), smoothstep(0.28, 0.74, s.y)); c = grund * mix(schatten * 0.62, sonne * 1.12, licht); c = mix(c, vec3(0.88, 0.95, 0.99) * mix(schatten * 0.85, sonne * 1.05, licht), s.w * 0.65); c += vec3(0.35, 0.42, 0.55) * uBlitz * 0.6;`}
            summe += c * al * rest; rest *= 1.0 - al; } t += dt; } }
        float A = 1.0 - rest; if (A < 0.008) discard; gl_FragColor = vec4(summe, A${feuer ? " * 0.92" : ""}); }` });
  for (const innen of [false, true]) { const m = new THREE.Mesh(huelle, stoff(innen)); m.frustumCulled = false; m.renderOrder = 12; gruppe.add(m); }

  // Funken bzw. Tropfen, die auf der Schraubenbahn hochgerissen und oben hinausgeschleudert werden
  const N = 340, g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute("iZ", new THREE.InstancedBufferAttribute(Float32Array.from({ length: N * 4 }, zufall), 4)); g.instanceCount = N;
  const teil = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, ...MISCH, side: THREE.DoubleSide, vertexShader: `${FORM} attribute vec4 iZ; uniform vec3 uMitte; uniform float uKraft; varying vec2 vUv; varying float vA; varying float vZ;
      vec3 bahn(float l) { float h = ${feuer ? "pow(l, 1.15) * (0.25 + 0.50 * iZ.y)" : "sin(l * 3.1416) * (0.02 + 0.17 * iZ.y * iZ.y)"}; float r = halb(min(h, 1.0)) * (0.75 + 0.5 * iZ.z) + uR * ${feuer ? "0.35 * l * l" : "(0.25 + 1.0 * l) * (0.3 + 0.7 * iZ.z)"}; float w = iZ.w * 6.283 ${feuer ? "+" : "-"} l * (9.0 + 9.0 * iZ.x); return vec3(achse(min(h, 1.0)).x + cos(w) * r, h * uH + 0.3, achse(min(h, 1.0)).y + sin(w) * r); }
      void main() { float l = fract(uZeit / (${feuer ? "2.6 + 2.4" : "1.7 + 1.5"} * iZ.x) + iZ.w * 7.0); vec3 p = uMitte + bahn(l), q = uMitte + bahn(l + 0.012); vec4 mv = viewMatrix * vec4(p, 1.0); vec2 v = (viewMatrix * vec4(q - p, 0.0)).xy; vec2 L = normalize(v + 1e-4); float gr = max(${feuer ? "0.16 + 0.22" : "0.12 + 0.24"} * iZ.z, -mv.z * 0.0016);
        mv.xy += L * position.y * gr * ${feuer ? "3.2" : "2.6"} + vec2(-L.y, L.x) * position.x * gr; vUv = position.xy * 2.0; vZ = iZ.y; vA = smoothstep(0.0, 0.08, l) * (1.0 - smoothstep(0.65, 1.0, l)) * uKraft; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying float vA; varying float vZ; uniform vec3 uHell; uniform vec3 uDunkel; void main() { float a = smoothstep(1.0, 0.25, length(vUv)) * vA; if (a < 0.02) discard; ${feuer ? "gl_FragColor = vec4(mix(vec3(1.0, 0.34, 0.05), vec3(1.0, 0.82, 0.40), a * (0.4 + 0.6 * vZ)) * a, a * 0.15);" : "a *= 0.75; gl_FragColor = vec4(mix(max(uDunkel, vec3(0.2, 0.26, 0.36)), vec3(max(uHell.r, max(uHell.g, uHell.b))) * vec3(0.92, 0.98, 1.0), 0.35 + 0.6 * vZ) * a, a * 0.8);"} }` }));
  teil.frustumCulled = false; teil.renderOrder = 13; gruppe.add(teil);
  return { gruppe,
    /** Lage und Maße aus tornado-modell.js (Welt), jedes Mal wenn sich etwas ändert */
    setze(ort, radius, hoehe, kraft) { U.uMitte.value.copy(ort); U.uR.value = radius; U.uH.value = hoehe * 2.1;       /* nur gezeichnet höher – gewirkt wird bis hoehe */ U.uKraft.value = kraft; gruppe.visible = kraft > 0.02; },
    aktualisiere(dt) { U.uZeit.value += dt; } };
}
