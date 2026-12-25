// tornadobild.js – sichtbarer Wasser- bzw. Feuertornado (Claude 23.12.2026, Alex: „Wie sehen eigentlich die neuen Grafiken der Tornados aus?“;
// REINE ZEICHNUNG, nur im Browser). Statt dreier durchsichtiger Trichter eine Wolke mit Tiefe: Je Bildpunkt wandert der Sehstrahl durch den
// gebogenen Rüssel und sammelt Dichte (drehendes Rauschen, unten Gischt bzw. Glut und Staub). Wirkradius, Höhe und Kraft kommen unverändert
// aus tornado-modell.js; am Boden reicht der aufgewirbelte Kranz so weit, wie der Tornado wirkt.
import * as THREE from "three";
import { rauschTextur } from "./braende.js";
import { LICHT, beiTageszeit } from "./tageszeit.js";
import { baueTornadoWolke } from "./tornadowolke.js";
import { HALB, HALB_GLSL, meldeHalbbild } from "./halbbild.js";

export const TORNADO_SCHRITTE = { value: 22 };        // Genauigkeit je Grafikstufe (main.js)
export const HELL = { value: new THREE.Vector3(1, 0.9, 0.8) }, DUNKEL = { value: new THREE.Vector3(0.4, 0.45, 0.55) };
beiTageszeit((t) => { const h = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(), d = new THREE.Color(t.himmelLicht).convertLinearToSRGB(), k = t.helle ?? 1; HELL.value.set(h.r, h.g, h.b).multiplyScalar(k); DUNKEL.value.set(d.r, d.g, d.b).multiplyScalar(k); });
let zz = 31337; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
// Form: Halbmesser des Rüssels in Höhe h (0…1) in Bodenradien, Biegung der Achse
const FORM = `uniform float uZeit; uniform float uR; uniform float uH; uniform vec2 uZug;
// Alex 23.12.: „insgesamt höher und oben in die Breite auslaufen“ – oben geht der Rüssel in eine flache, drehende Wolke über
float halb(float h) { float o = smoothstep(0.25, 1.0, h); return uR * (0.36 + 0.30 * h + 0.35 * h * h + 4.2 * o * o) * (1.0 + 0.035 * sin(h * 9.0 - uZeit * 1.7) * (1.0 - o)); }
float weite(float h) { return uR * mix(2.5, 6.4, h); }      // Hülle als gerader Kegel: mit Taille wurde ein Streifen doppelt gezeichnet
// Alex 24.12.: „fehlt der typische Rüssel … das Auge in der Mitte. Aktuell ist der Tornado eher verdrillt.“ – die Achse wand sich wie ein Korkenzieher; jetzt schwingt der Rüssel als Ganzes
// Oben zieht die Wolke voraus, unten bremst der Boden (gleiche Linie wie tornadoNeigung in strahl-werte.js); Schwünge laufen von oben nach unten durch
vec2 achse(float h) { float u = 1.0 - h; vec2 quer = vec2(-uZug.y, uZug.x); return uR * (uZug * 2.0 * (1.0 - pow(max(u, 0.0), 2.2)) + 0.45 * h * (0.35 + 0.65 * h) * vec2(sin(uZeit * 0.47 - u * 2.4), cos(uZeit * 0.39 - u * 2.1)) + 0.42 * sin(3.1416 * min(h * 1.15, 1.0)) * quer * sin(uZeit * 0.36 - u * 2.2)); }
// Halbmesser des Auges als Anteil der Wand: im Rüssel gut die Hälfte, oben ein offener Schlund mitten in der Wolke
float auge(float h) { return min(0.58, uR * 1.45 / halb(h)); }`;

export function baueTornadoBild(art) {
  const feuer = art === "feuer", gruppe = new THREE.Group(); gruppe.name = "Tornadobild"; meldeHalbbild(gruppe);
  const U = { ...HALB, uZeit: { value: zufall() * 50 }, uR: { value: 14 }, uH: { value: 70 }, uZug: { value: new THREE.Vector2() }, uKraft: { value: 1 }, uRausch: { value: rauschTextur() }, uMitte: { value: new THREE.Vector3() }, uSonne: LICHT.uSonne, uHell: HELL, uDunkel: DUNKEL, uBlitz: LICHT.uBlitz, uSchritte: TORNADO_SCHRITTE };
  const huelle = new THREE.CylinderGeometry(1, 1, 1, 30, 14, false); huelle.translate(0, 0.5, 0);
  const stoff = (innen) => new THREE.ShaderMaterial({ uniforms: U, ...MISCH, side: innen ? THREE.BackSide : THREE.FrontSide, depthTest: !innen,
    vertexShader: `${FORM} uniform vec3 uMitte; varying vec3 vOrt; void main() { float h = position.y; float weit = weite(h + 0.06);
      vec3 p = uMitte + vec3(position.x * weit * 1.02 + uZug.x * uR * 2.0 * h, -3.0 + h * (uH + 3.0), position.z * weit * 1.02 + uZug.y * uR * 2.0 * h); vOrt = p; vec3 k = cameraPosition - uMitte; float kh = clamp((k.y + 3.0) / (uH + 3.0), 0.0, 1.0); bool drin = k.y > -4.0 && k.y < uH + 1.0 && length(k.xz - uZug * uR * 2.0 * kh) < weite(kh + 0.06) * 1.05 + 1.0;
      gl_Position = drin == ${innen ? "true" : "false"} ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${FORM} uniform vec3 uMitte; uniform float uKraft; uniform sampler2D uRausch; uniform vec3 uSonne; uniform vec3 uHell; uniform vec3 uDunkel; uniform float uBlitz; uniform float uSchritte; varying vec3 vOrt; ${HALB_GLSL}
      float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }      // gleichmäßig gestreut (weißes Rauschen griselte)
      // x = Dichte, y = Rauschen, z = Abstand von der Achse (1 = Rand), w = Anteil Bodenkranz
      vec4 dichte(vec3 p) { float h = clamp(p.y / uH, 0.0, 1.0); vec2 q = p.xz - achse(h); float R = halb(h), l = length(q), rho = l / R; if (h >= 0.15 ? rho >= 1.09 : rho >= 1.09 && length(p.xz) >= uR * 2.26) return vec4(0.0); if (h > 0.18 && rho < auge(h) - 0.22) return vec4(0.035 * (1.0 - smoothstep(0.46, 0.80, h)), 0.5, rho, 0.0);      // hier käme immer 0 heraus
        float w = atan(q.y, q.x) / 6.28318;
        // Schlieren laufen rings um die Wand (kaum Steigung); nur oben in der Wolke Spiralarme
        float dr = ${feuer ? "1.0" : "-1.0"} * uZeit, o = smoothstep(0.46, 0.80, h), spirale = ${feuer ? "-" : ""}0.42 * o * log(rho + 0.35);
        vec2 t1 = vec2(w * 2.0 + spirale + h * 0.35 + dr * 0.50, h * 8.0 - uZeit * ${feuer ? "0.16" : "0.07"} + rho * 0.22), t2 = vec2(w * 3.0 + spirale * 2.0 + h * 0.7 + dr * 1.05, h * 26.0 - uZeit * ${feuer ? "0.40" : "0.18"} - rho * 0.45), t4 = vec2(w * 6.0 + spirale * 3.0 + h * 1.2 + dr * 2.3, h * 48.0 - uZeit * 0.45 + rho * 0.9);
        float n = textureLod(uRausch, t1, 0.5).r * 0.46 + textureLod(uRausch, t2, 1.6).r * 0.36 + textureLod(uRausch, t4, 2.8).r * 0.18; n = clamp((n - 0.5) * 1.55 + 0.5, 0.0, 1.0);     // ohne Verkleinerungsstufen: die Schrittfolge mittelte sonst alles glatt
        // Wand mit hohlem Auge: innen klar, zur Wand hin schnell dicht, außen fester Rand (in der Wolke ausgefranst)
        float ri = auge(h), rn = rho + (n - 0.5) * mix(0.42, 1.35, o), wand = smoothstep(ri - 0.06, ri + mix(0.20, 0.10, o), rho + (n - 0.5) * mix(0.30, 0.10, o)) * (1.0 - smoothstep(mix(0.92, 0.55, o), mix(1.10, 1.18, o), rn));
        float rohr = (wand * mix(1.45 + 1.1 * (1.0 - smoothstep(0.10, 0.17, h)), 0.75, o) * (0.30 + 1.35 * n) + 0.035 * (1.0 - o) * step(rho, ri)) * (1.0 - smoothstep(0.84, 1.0, h + (n - 0.5) * 0.22)) * (1.0 - smoothstep(0.92, 1.09, rho));
        float lg = length(p.xz) / (uR * 1.25), kr = 0.0; if (h < 0.15) { vec2 t3 = vec2(atan(p.z, p.x) / 6.28318 * 3.0 + dr * 0.25 + lg * 0.35, lg * 0.8 - p.y / (uR * 2.0) - uZeit * 0.16); float n3 = textureLod(uRausch, t3, 0.0).r; kr = smoothstep(1.12, 0.35, lg + (n3 - 0.5) * 1.35) * smoothstep(1.0, 0.0, p.y / (uR * (0.55 + 0.55 * n3)) ) * 0.75; n = mix(n, n3, step(rohr, kr) * 0.7); }
        return vec4(max(rohr, kr) * smoothstep(-0.5, 0.6, p.y), n, rho, kr / max(rohr + kr, 0.001)); }
      void main() { vec3 o = cameraPosition - uMitte, d = normalize(vOrt - cameraPosition); float weitS = szeneWeit(d);
        // drei Abschnitte: Staubkranz am Boden, schlanker Rüssel, breite Wolke – je ein Zylinder, damit die Schritte dort liegen, wo etwas ist
        vec3 summe = vec3(0.0); float rest = 1.0; vec2 so = normalize(uSonne.xz + vec2(1e-4, 0.0)); float a = dot(d.xz, d.xz) + 1e-6, dy = abs(d.y) < 1e-4 ? 1e-4 : d.y, g1 = uH * 0.15, g2 = uH * 0.60; bool vonOben = d.y < 0.0;
        for (int teil = 0; teil < 3; teil++) { int k = vonOben ? 2 - teil : teil; float B = uR * (k == 2 ? 6.4 : k == 1 ? 2.7 : 3.0); vec2 om = o.xz - uZug * uR * (k == 2 ? 1.87 : k == 1 ? 1.17 : 0.3); float b = dot(om, d.xz), y0 = k == 2 ? g2 : k == 1 ? g1 : -0.4, y1 = k == 2 ? uH : k == 1 ? g2 : g1, c0 = dot(om, om) - B * B, disc = b * b - a * c0; if (disc < 0.0) continue;
          float ya = (y0 - o.y) / dy, yb = (y1 - o.y) / dy, t0 = max(max(0.0, (-b - sqrt(disc)) / a), min(ya, yb)), t1 = min((-b + sqrt(disc)) / a, min(weitS, max(ya, yb))); if (t1 <= t0) continue;
          float N = uSchritte * (k == 2 ? 0.62 : k == 1 ? 0.75 : 0.50), dt = (t1 - t0) / N, t = t0 + dt * mix(0.5, streu(floor(gl_FragCoord.xy) + 5.588 * floor(mod(uZeit * 60.0, 32.0))), 0.9);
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
    fragmentShader: `varying vec2 vUv; varying float vA; varying float vZ; uniform vec3 uHell; uniform vec3 uDunkel; ${HALB_GLSL} void main() { float a = smoothstep(1.0, 0.25, length(vUv)) * vA; if (a < 0.02 || verdeckt()) discard; ${feuer ? "gl_FragColor = vec4(mix(vec3(1.0, 0.34, 0.05), vec3(1.0, 0.82, 0.40), a * (0.4 + 0.6 * vZ)) * a, a * 0.15);" : "a *= 0.75; gl_FragColor = vec4(mix(max(uDunkel, vec3(0.2, 0.26, 0.36)), vec3(max(uHell.r, max(uHell.g, uHell.b))) * vec3(0.92, 0.98, 1.0), 0.35 + 0.6 * vZ) * a, a * 0.8);"} }` }));
  teil.frustumCulled = false; teil.renderOrder = 13; gruppe.add(teil);
  const himmel = baueTornadoWolke(feuer, { hell: HELL, dunkel: DUNKEL, schritte: TORNADO_SCHRITTE }); gruppe.add(himmel.gruppe);      // Gewitter- bzw. Rußwolke mit Regen/Asche (nur Bild)
  return { gruppe,
    /** Lage und Maße aus tornado-modell.js (Welt), jedes Mal wenn sich etwas ändert */
    setze(ort, radius, hoehe, kraft, zug) { if (zug) U.uZug.value.set(zug[0], zug[1]); U.uMitte.value.copy(ort); U.uR.value = radius; U.uH.value = hoehe * 2.1;       /* gewirkt wird ebenso hoch (tornado.js BILD_HOEHE) */ U.uKraft.value = kraft; gruppe.visible = kraft > 0.02; himmel.setze(ort, radius, hoehe, kraft, zug || [0, 0]); },
    aktualisiere(dt) { U.uZeit.value += dt; himmel.aktualisiere(dt); } };
}
