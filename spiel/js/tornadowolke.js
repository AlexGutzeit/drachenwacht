// tornadowolke.js – Gewitter- bzw. Rußwolke über dem Tornado, dazu Regen- und Aschestreifen bis zum Boden (Claude 24.12.2026, Alex: „Gefühlt brauchen beide
// Tornados noch mächtigere Wolken. Aus der einen Wolke regnet es und aus der anderen Aschenregen. Beides soll sichtbar bis zum Boden fallen, aber vorerst keine
// Auswirkung haben“). REINE ZEICHNUNG, nur im Browser: Weder Wolke noch Regen löschen, zünden oder schaden. Was dicht um die Kamera fällt, zeichnen wetter.js
// (Tropfen) und stadtleben.js (Flocken); main.js sagt ihnen, ob die Kamera unter der Wolke ist (tornadoSchauer).
import * as THREE from "three";
import { rauschTextur } from "./braende.js";
import { LICHT } from "./tageszeit.js";
import { HALB, HALB_GLSL } from "./halbbild.js";

let zz = 77003; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
// Maße in Bodenradien bzw. Tornadohöhen (uH = gezeichnete Höhe)
export const WOLKE_WEITE = 9.6, SCHAUER_WEITE = 8.0; const UNTEN = 0.90, OBEN = 1.66;

export function baueTornadoWolke(feuer, { hell, dunkel, schritte }) {
  const gruppe = new THREE.Group(); gruppe.name = "Tornadowolke"; let da = 0;
  const U = { ...HALB, uZeit: { value: zufall() * 90 }, uR: { value: 14 }, uH: { value: 147 }, uDeck: { value: 0 }, uMitte: { value: new THREE.Vector3() }, uRausch: { value: rauschTextur() }, uSonne: LICHT.uSonne, uHell: hell, uDunkel: dunkel, uSchritte: schritte, uBlitz: LICHT.uBlitz };
  const KOPF = `uniform float uZeit; uniform float uR; uniform float uH; uniform float uDeck; uniform vec3 uMitte; uniform sampler2D uRausch; uniform vec3 uSonne; uniform vec3 uHell; uniform vec3 uDunkel; uniform float uSchritte; uniform float uBlitz;
    #define WEITE (uR * ${WOLKE_WEITE.toFixed(1)})
    #define DICK (uH * ${(OBEN - UNTEN).toFixed(2)})
    `;
  // ================================================================ Wolke: Der Sehstrahl wandert durch eine flache Dose und sammelt Dichte
  const kugel = new THREE.CylinderGeometry(1, 1, 1, 32, 1, false);
  const stoff = (innen) => new THREE.ShaderMaterial({ uniforms: U, ...MISCH, side: innen ? THREE.BackSide : THREE.FrontSide, depthTest: !innen,
    vertexShader: `${KOPF} varying vec3 vOrt; void main() { vec3 m = uMitte + vec3(0.0, uH * ${((OBEN + UNTEN) / 2).toFixed(3)}, 0.0), halb = vec3(WEITE * 1.24, DICK * 1.36, WEITE * 1.24); vOrt = m + position * halb; vec3 k = cameraPosition - m; bool drin = length(k.xz) < halb.x * 1.01 + 1.0 && abs(k.y) < halb.y * 0.5 + 1.0;
      gl_Position = uDeck > 0.01 && drin == ${innen ? "true" : "false"} ? projectionMatrix * viewMatrix * vec4(vOrt, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${KOPF} varying vec3 vOrt; ${HALB_GLSL}
      // p: waagerecht ab Wolkenmitte, y ab Unterseite. Rückgabe Dichte, n = Rauschen
      // Rauschen mit Tiefe aus der flachen Textur: zwei gegeneinander verschobene Schichten, dazwischen überblendet
      float tief(vec2 q, float y, float stufe) { float k = floor(y), f = y - k; f = f * f * (3.0 - 2.0 * f); return mix(textureLod(uRausch, q + vec2(k * 0.371, k * 0.713), stufe).r, textureLod(uRausch, q + vec2((k + 1.0) * 0.371, (k + 1.0) * 0.713), stufe).r, f); }
      float wolke(vec3 p, out float n) { float v = p.y / DICK, l = length(p.xz) / WEITE; n = 0.5; float hoch = 1.0 - l * l * 1.15 - pow(max(v - 0.12, 0.0) / 0.88, 1.6) * 0.95, haengt = v + 0.20 * exp(-l * l * 16.0), innen = length(p.xz);
        if (hoch < -0.55 || haengt < -0.23 || innen < uR * 1.15) return 0.0;      // hier käme immer 0 heraus: gar nicht erst in die Textur schauen
        float w = ${feuer ? "" : "-"}(uZeit * 0.085 + 1.3 * exp(-l * 2.4) * (1.0 - 0.6 * clamp(v, 0.0, 1.0))), c = cos(w), s = sin(w); vec2 r = mat2(c, s, -s, c) * p.xz;
        n = tief(r / (uR * 13.0), p.y / (uR * 3.4) + uZeit * 0.010, 0.4) * 0.50 + tief(r / (uR * 5.2), p.y / (uR * 1.35) - uZeit * 0.018, 0.7) * 0.32 + textureLod(uRausch, r / (uR * 2.1) + vec2(p.y, -p.y) / (uR * 3.1), 1.0).r * 0.18; n = clamp((n - 0.5) * 2.0 + 0.5, 0.0, 1.0);
        float form = hoch + (n - 0.5) * 1.15;      // oben quellend
        float bauch = haengt + (n - 0.5) * 0.42;      // Unterseite zerfranst, um den Rüssel herum tiefer hängend
        return smoothstep(0.02, 0.40, form) * smoothstep(-0.02, 0.26, bauch) * smoothstep(uR * 1.15, uR * 2.4, innen); }      // das Auge bleibt offen
      float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() { vec3 m = uMitte + vec3(0.0, uH * ${UNTEN.toFixed(2)}, 0.0), o = cameraPosition - m, d = normalize(vOrt - cameraPosition), vom = o; float B = WEITE * 1.22, a = dot(d.xz, d.xz) + 1e-6, b = dot(vom.xz, d.xz), c = dot(vom.xz, vom.xz) - B * B, disc = b * b - a * c; if (disc <= 0.0) discard; float q = sqrt(disc), t0 = max(0.0, (-b - q) / a), t1 = (-b + q) / a;
        float dy = abs(d.y) < 1e-4 ? 1e-4 : d.y, ya = (-0.17 * DICK - o.y) / dy, yb = (1.17 * DICK - o.y) / dy; t0 = max(t0, min(ya, yb)); t1 = min(min(t1, szeneWeit(d)), max(ya, yb)); if (t1 <= t0) discard;
        float N = clamp(uSchritte * 0.56, 7.0, 26.0), dt = (t1 - t0) / N, t = t0 + dt * mix(0.5, streu(floor(gl_FragCoord.xy) + 5.588 * floor(mod(uZeit * 60.0, 32.0))), 0.9), rest = 1.0; vec3 summe = vec3(0.0), so = normalize(uSonne + vec3(0.0, 0.25, 0.0));
        float takt = uZeit / 5.3, nr = floor(takt), bl = exp(-fract(takt) * 26.0) * step(0.35, fract(sin(nr * 91.7) * 437.5)); vec3 bo = vec3(cos(nr * 2.4) * WEITE * 0.5, DICK * 0.35, sin(nr * 2.4) * WEITE * 0.5);      // ab und zu wetterleuchtet es in der Wolke
        for (int i = 0; i < 28; i++) { if (float(i) >= N || rest < 0.03) break; vec3 p = o + d * t; float n, dichte = wolke(p, n);
          if (dichte > 0.01) { float v = clamp(p.y / DICK, 0.0, 1.0), l = length(p.xz) / WEITE, al = 1.0 - exp(-dichte * dt * 0.070), n2, sch = uSchritte > 32.0 ? exp(-1.7 * wolke(p + so * uR * 1.5, n2)) : clamp(0.20 + 0.60 * v + 0.45 * (n - 0.5) + 0.25 * dot(p.xz, so.xz) / WEITE, 0.0, 1.0); vec3 f;
            vec3 sonne = max(mix(vec3(max(uHell.r, max(uHell.g, uHell.b))), uHell, 0.55), vec3(0.26, 0.31, 0.40)), schatten = max(uDunkel, vec3(0.14, 0.17, 0.24)); float licht = clamp(0.10 + 0.55 * v + (n - 0.5) * 0.75 + 0.55 * sch * (0.35 + 0.65 * v), 0.0, 1.0); float bz = bl * exp(-dot(p - bo, p - bo) / (uR * uR * 12.0));
            ${feuer ? `f = mix(vec3(0.085, 0.070, 0.066) * (0.6 + schatten), vec3(0.50, 0.43, 0.39) * sonne, licht * licht); f += vec3(1.0, 0.34, 0.05) * exp(-l * 4.2) * pow(1.0 - v, 2.0) * (0.35 + 1.1 * n) + vec3(0.95, 0.27, 0.03) * smoothstep(0.60, 0.84, n) * pow(1.0 - v, 3.0) * exp(-l * 1.6) * 0.8; f += vec3(1.0, 0.50, 0.18) * bz * 1.1;`
            : `f = mix(schatten * vec3(0.26, 0.31, 0.38), sonne * 1.04, mix(licht * licht, licht, 0.35 + 0.5 * v)); f += vec3(0.72, 0.84, 1.0) * (bz * 1.2 + uBlitz * 0.35);`}
            summe += f * al * rest; rest *= 1.0 - al; } t += dt; }
        float A = (1.0 - rest) * uDeck; if (A < 0.008) discard; gl_FragColor = vec4(summe * uDeck, A); }` });
  for (const innen of [false, true]) { const k = new THREE.Mesh(kugel, stoff(innen)); k.frustumCulled = false; k.renderOrder = 13; gruppe.add(k); }
  // ================================================================ Fallstreifen bis zum Boden: drei ineinanderstehende Vorhänge mit laufendem Muster
  const mantel = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); mantel.translate(0, 0.5, 0); const vorhaenge = [];
  [[3.9, 0.0], [6.0, 0.37], [SCHAUER_WEITE, 0.71]].forEach(([weit, versatz], nr) => {
    const v = new THREE.Mesh(mantel, new THREE.ShaderMaterial({ uniforms: { ...U, uWeit: { value: weit }, uVersatz: { value: versatz } }, ...MISCH, side: THREE.DoubleSide,
      vertexShader: `${KOPF} uniform float uWeit; varying vec3 vP; varying vec3 vWelt; void main() { float unten = -30.0, oben = uH * ${(UNTEN + 0.12).toFixed(2)}; vP = vec3(position.x, unten + position.y * (oben - unten), position.z); vWelt = uMitte + vec3(position.x * uR * uWeit, vP.y, position.z * uR * uWeit); gl_Position = projectionMatrix * viewMatrix * vec4(vWelt, 1.0); }`,
      fragmentShader: `${KOPF} uniform float uWeit; uniform float uVersatz; varying vec3 vP; varying vec3 vWelt; ${HALB_GLSL}
        void main() { if (verdeckt()) discard; float w = atan(vP.z, vP.x) / 6.28318 + uVersatz, y = vP.y; vec3 zu = vWelt - cameraPosition; float weg = length(zu), flach = abs(dot(normalize(zu.xz + 1e-4), normalize(vP.xz)));
          float feld = texture2D(uRausch, vec2(w * 3.0 + uZeit * 0.004, y / 900.0 + uVersatz)).r, a;      // Schauer fallen in Fahnen, nicht als gleichmäßige Wand
          ${feuer ? `float roh, f1 = texture2D(uRausch, vec2(w * floor(uWeit * 4.0) + y * 0.0012 + sin(y * 0.05 + uZeit * 0.4) * 0.012, y / 60.0 + uZeit * 0.09)).r, f2 = texture2D(uRausch, vec2(w * floor(uWeit * 27.0) - y * 0.004 + sin(y * 0.11 + uZeit * 0.7) * 0.03, y / 5.2 + uZeit * 1.05 + uVersatz)).r, f3 = texture2D(uRausch, vec2(w * floor(uWeit * 7.0) + y * 0.013 + uZeit * 0.05, y / 23.0 + uZeit * 0.31 - uVersatz)).r; roh = f2; f2 = f2 * 0.62 + f3 * 0.40;      // zwei Muster mit ungleicher Wiederholung – eines allein ergab ein Gitter
         
          a = (0.10 + smoothstep(0.34, 0.76, f1) * 0.40 + smoothstep(0.60, 0.70, f2) * 0.50 * smoothstep(420.0, 120.0, weg)) * smoothstep(0.24, 0.60, feld); vec3 c = mix(vec3(0.17, 0.15, 0.145), vec3(0.46, 0.43, 0.41), f1) * (0.35 + 0.75 * uHell); float glut = smoothstep(0.745, 0.79, roh) * smoothstep(0.52, 0.66, f3) * smoothstep(0.42, 0.62, feld) * smoothstep(420.0, 160.0, weg); c = mix(c, vec3(1.0, 0.42, 0.09), glut); a = max(a, glut * 0.7);`
          : `float f1 = texture2D(uRausch, vec2(w * floor(uWeit * 9.0) + y * 0.0010, y / 210.0 + uZeit * 0.15)).r, f2 = texture2D(uRausch, vec2(w * floor(uWeit * 24.0) + y * 0.0016, y / 120.0 + uZeit * 0.27 + uVersatz)).r;
          a = (0.08 + smoothstep(0.34, 0.74, f1) * 0.36 + smoothstep(0.50, 0.74, f2) * 0.30) * smoothstep(0.22, 0.58, feld); vec3 c = mix(max(uDunkel, vec3(0.20, 0.25, 0.32)) * 0.75, mix(vec3(max(uHell.r, max(uHell.g, uHell.b))), max(uHell, vec3(0.30, 0.36, 0.44)), 0.35) * vec3(0.66, 0.76, 0.87), 0.30 + 0.5 * f2);`}
          a *= uDeck * mix(0.25, 1.0, smoothstep(-2.0, 26.0, y)) * smoothstep(0.02, 0.45, flach) * smoothstep(8.0, 45.0, weg) * (1.0 - smoothstep(uH * ${(UNTEN - 0.04).toFixed(2)}, uH * ${(UNTEN + 0.09).toFixed(2)}, y)); if (a < 0.006) discard; gl_FragColor = vec4(c * a, a); }` }));
    v.frustumCulled = false; v.renderOrder = 11; v.userData.nr = nr; gruppe.add(v); vorhaenge.push(v);
  });
  return { gruppe,
    setze(ort, radius, hoehe, kraft, zug) { U.uMitte.value.set(ort.x + zug[0] * radius * 2.0, ort.y, ort.z + zug[1] * radius * 2.0); U.uR.value = radius; U.uH.value = hoehe * 2.1; const k = Math.min(1, kraft / 0.45); U.uDeck.value = da * k * k * (3 - 2 * k); gruppe.visible = U.uDeck.value > 0.01; vorhaenge[0].visible = schritte.value >= 25; vorhaenge[1].visible = schritte.value >= 13; },
    aktualisiere(dt) { U.uZeit.value += dt; da = Math.min(1, da + dt / 3.5); } };      // zieht in gut 3 s auf
}

/** Wie stark fällt Regen bzw. Asche am Ort p aus den Wolken der Tornados? { regen, asche } je 0…1 (nur für Bild und Ton) */
export function tornadoSchauer(tornados, p, hoehe) {
  const aus = { regen: 0, asche: 0 };
  for (const t of tornados) {
    const R = t.radius || 14, zug = t.richtung || [0, 0], dx = p.x - (t.x + zug[0] * R * 2), dz = p.z - (t.z + zug[1] * R * 2), l = Math.hypot(dx, dz) / (R * SCHAUER_WEITE), h = p.y - Math.max(0, hoehe(t.x, t.z)), k = Math.min(1, (t.kraft ?? 1) / 0.45);
    const s = Math.min(1, Math.max(0, (1.12 - l) / 0.3)) * Math.min(1, Math.max(0, (118 - h) / 15)) * k * Math.min(1, (t.alter ?? 9) / 3.5), art = t.art === "feuer" ? "asche" : "regen"; aus[art] = Math.max(aus[art], s);
  }
  return aus;
}
