// tornadoprall.js – Wasser- und Feuertornado prallen aufeinander (Claude 24.12.2026, Alex: „In der jetzigen online Version ist das sehr langweilig. Geht das bitte
// spektakulärer?“). REINE ZEICHNUNG, nur im Browser: Wer wie viel Kraft verliert und wo das Dampffeld liegt, rechnet weiter tornado.js / kern.js; im Mehrspieler zeichnet jeder selbst.
// Was physikalisch geschieht: Glut und Wasser treffen zusammen, das Wasser verdampft schlagartig (Dampfexplosion). Deshalb
//   Aufprall  → Lichtblitz, Dampfhülle und Druckwelle, die Staub über den Boden treibt, Knall, Beben je nach Entfernung
//   Ringen    → Dampfsäule, die als Pilz in die Wolken schießt, auf der Feuerseite von innen glühend; Blitze zwischen den Rüsseln (geladener Dampf wie über Vulkanen); Glut und Wasserfetzen fliegen im Bogen heraus
//   Ende      → bricht einer der beiden zusammen, ein letzter Schlag; danach steigt der Dampf auf und verweht
import * as THREE from "three";
import { rauschTextur } from "./braende.js";
import { LICHT } from "./tageszeit.js";
import { TORNADO_SCHRITTE, HELL, DUNKEL } from "./tornadobild.js";
import { setzeTornadoZusatzlicht } from "./tornado-modell.js";
import { HALB, HALB_GLSL, meldeHalbbild } from "./halbbild.js";
import { WELLE_DAUER, wellenRadius } from "./druckwelle.js";

let zz = 90210; const zufall = () => { zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0; return zz / 4294967296; };
const zw = (a, b) => a + (b - a) * zufall();
function ohneSpielZufall(fn) { const alt = Math.random; Math.random = zufall; try { return fn(); } finally { Math.random = alt; } }
const MISCH = { transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const HOCH = 262;           // m: so hoch schießt der Dampf

export function erzeugeTornadoprall(o) { return ohneSpielZufall(() => baue(o)); }
function baue({ szene, hoehe, ton }) {
  const gruppe = new THREE.Group(); gruppe.name = "Tornadoprall"; meldeHalbbild(gruppe); gruppe.visible = false; szene.add(gruppe);
  const U = { ...HALB, uZeit: { value: 0 }, uMitte: { value: new THREE.Vector3() }, uR0: { value: 27 }, uAuf: { value: 0 }, uDeck: { value: 0 }, uFort: { value: 0 }, uWucht: { value: 0 }, uFeuer: { value: new THREE.Vector2(20, 0) }, uWasser: { value: new THREE.Vector2(-20, 0) },
    uBlitzOrt: { value: new THREE.Vector3() }, uBl: { value: 0 }, uRausch: { value: rauschTextur() }, uSonne: LICHT.uSonne, uHell: HELL, uDunkel: DUNKEL, uSchritte: TORNADO_SCHRITTE };
  const KOPF = `uniform float uZeit; uniform vec3 uMitte; uniform float uR0; uniform float uAuf; uniform float uDeck; uniform float uFort; uniform float uWucht; uniform vec2 uFeuer; uniform vec2 uWasser; uniform vec3 uBlitzOrt; uniform float uBl; uniform sampler2D uRausch; uniform vec3 uSonne; uniform vec3 uHell; uniform vec3 uDunkel; uniform float uSchritte;
    #define HOCH ${HOCH.toFixed(1)}
    #define UNTEN (uR0 * 2.45)
    #define OBEN (uR0 * 3.60)
    `;
  // ================================================================ Dampfsäule mit Pilzhut: Der Sehstrahl sammelt Dichte in zwei Abschnitten (Stamm, Hut)
  const dose = new THREE.CylinderGeometry(1, 1, 1, 28, 1, false); dose.translate(0, 0.5, 0);
  const stoff = (innen, hut) => new THREE.ShaderMaterial({ uniforms: U, ...MISCH, side: innen ? THREE.BackSide : THREE.FrontSide, depthTest: !innen,
    vertexShader: `${KOPF} varying vec3 vOrt; void main() { float hoch = HOCH * uAuf, y0 = ${hut ? "hoch * 0.46" : "-5.0"}, y1 = ${hut ? "hoch * 1.10 + 1.0" : "hoch * 0.46 + 0.5"}, B = ${hut ? "OBEN" : "UNTEN"}; vec3 p = uMitte + vec3(position.x * B * 1.02, mix(y0, y1, position.y), position.z * B * 1.02); vOrt = p; vec3 k = cameraPosition - uMitte; bool drin = length(k.xz) < B * 1.04 + 1.0 && k.y > y0 - 1.0 && k.y < y1 + 1.0;
      gl_Position = uDeck > 0.01 && drin == ${innen ? "true" : "false"} ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${KOPF} varying vec3 vOrt; ${HALB_GLSL}
      float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float tief(vec2 q, float y, float stufe) { float k = floor(y), f = y - k; f = f * f * (3.0 - 2.0 * f); return mix(textureLod(uRausch, q + vec2(k * 0.371, k * 0.713), stufe).r, textureLod(uRausch, q + vec2((k + 1.0) * 0.371, (k + 1.0) * 0.713), stufe).r, f); }
      // Halbmesser: unten auseinandergedrückt, schlanker Stamm, oben rollt der Hut nach außen
      float p2(float x) { return x * x; }
      float halb(float h) { float jung = smoothstep(0.35, 0.95, uAuf), hut = smoothstep(0.52, 0.78, h) * (1.0 - 0.62 * smoothstep(0.84, 1.03, h)); return uR0 * (0.80 + 0.85 * exp(-p2(h * 6.0)) + 0.20 * h + 1.45 * hut * jung) * (1.0 + 0.05 * uFort); }
      float dampf(vec3 p, out float n, out float rho) { float h = p.y / (HOCH * uAuf + 1.0), l = length(p.xz), r = halb(h); rho = l / r; n = 0.5; if (h > 1.12 || rho > 1.62) return 0.0;
        float y = p.y - uZeit * 21.0, w = 0.0045 * p.y, c = cos(w), s = sin(w); vec2 q = mat2(c, s, -s, c) * p.xz;      // quillt nach oben
        n = tief(q / (uR0 * 3.4), y / (uR0 * 0.92), 0.4) * 0.48 + tief(q / (uR0 * 1.45) + 0.31, y / (uR0 * 0.40), 0.9) * 0.34 + textureLod(uRausch, q / (uR0 * 0.60) + vec2(y, -y) / (uR0 * 1.1), 1.6).r * 0.18; n = clamp((n - 0.5) * 2.1 + 0.5, 0.0, 1.0);
        ${hut ? "n = clamp(n, 0.0, 1.0);" : ""} float kuppe = max(h - 0.60, 0.0) / 0.46, form = 1.0 - sqrt(rho * rho + kuppe * kuppe) + (n - 0.5) * 1.35 - 0.055 * uFort; return smoothstep(0.0, 0.34, form) * smoothstep(-4.0, 2.0, p.y)${hut ? " * smoothstep(0.46, 0.66, h + (n - 0.5) * 0.16)" : ""}; }
      void main() { vec3 o = cameraPosition - uMitte, d = normalize(vOrt - cameraPosition); float a = dot(d.xz, d.xz) + 1e-6, b = dot(o.xz, d.xz), dy = abs(d.y) < 1e-4 ? 1e-4 : d.y, hoch = HOCH * uAuf, rest = 1.0; vec3 summe = vec3(0.0), so = normalize(uSonne + vec3(0.0, 0.25, 0.0));
        vec3 sonne = max(mix(vec3(max(uHell.r, max(uHell.g, uHell.b))), uHell, 0.5), vec3(0.28, 0.33, 0.42)), schatten = max(uDunkel, vec3(0.15, 0.18, 0.25));
        { float B = ${hut ? "OBEN" : "UNTEN"}, y0 = ${hut ? "hoch * 0.46" : "-4.0"}, y1 = ${hut ? "hoch * 1.10" : "hoch * 0.46"}, disc = b * b - a * (dot(o.xz, o.xz) - B * B); if (disc <= 0.0) discard;
          float q = sqrt(disc), ya = (y0 - o.y) / dy, yb = (y1 - o.y) / dy, t0 = max(max(0.0, (-b - q) / a), min(ya, yb)), t1 = min((-b + q) / a, min(szeneWeit(d), max(ya, yb))); if (t1 <= t0) discard;
          float N = clamp(uSchritte * 0.60, 7.0, 24.0), dt = (t1 - t0) / N, t = t0 + dt * mix(0.5, streu(floor(gl_FragCoord.xy) + 5.588 * floor(mod(uZeit * 60.0, 32.0))), 0.9);
          for (int i = 0; i < 24; i++) { if (float(i) >= N || rest < 0.03) break; vec3 p = o + d * t; float n, rho, dichte = dampf(p, n, rho);
            if (dichte > 0.01) { float h = clamp(p.y / (hoch + 1.0), 0.0, 1.0), n2, r2, al = 1.0 - exp(-dichte * dt * ${hut ? "0.105" : "0.17"}), sch = uSchritte > 24.0 ? exp(-1.5 * dampf(p + so * uR0 * 0.55, n2, r2)) : clamp(0.55 + 0.45 * dot(normalize(p.xz + 1e-3), so.xz) * rho, 0.0, 1.0);
              float licht = clamp(-0.06 + 0.66 * sch + (n - 0.5) * 1.45 + 0.20 * h, 0.0, 1.0); vec3 c = mix(schatten * vec3(0.34, 0.39, 0.48), sonne * 1.05, licht);
              float df = length(p.xz - uFeuer) / uR0, dw = length(p.xz - uWasser) / uR0, naheF = exp(-df * df * 0.75), naheW = exp(-dw * dw * 0.9), tiefer = exp(-p.y / 62.0);
              c = mix(c, c * vec3(0.62, 0.50, 0.43), naheF * 0.55 * smoothstep(0.02, 0.30, h));      // Ruß im Dampf auf der Feuerseite
              c = mix(c, c * vec3(0.66, 0.88, 1.04), naheW * 0.6 * tiefer);
              float kern = exp(-dot(p.xz, p.xz) / (uR0 * uR0 * 0.55)) * exp(-abs(p.y - 16.0) / 26.0), glut = clamp((naheF * tiefer * 1.05 + kern * 0.55) * (1.75 - 1.75 * n) * (0.88 + 0.12 * sin(uZeit * 11.0 + p.y * 0.2)) + uWucht * exp(-dot(p, p) / (uR0 * uR0 * 5.5)) * (1.45 - 0.7 * n), 0.0, 1.35) * (1.0 - min(1.0, uFort * 0.45));      // die Glut leuchtet durch die Lücken
              vec3 gf = mix(vec3(0.80, 0.17, 0.02), vec3(1.0, 0.46, 0.08), smoothstep(0.10, 0.55, glut)); gf = mix(gf, vec3(1.0, 0.80, 0.42), smoothstep(0.55, 1.15, glut)); c = mix(c, gf, smoothstep(0.06, 0.62, glut) * 0.94);
              vec3 bz = p - uBlitzOrt; c += vec3(0.62, 0.76, 1.0) * uBl * (1.5 * exp(-dot(bz, bz) / (uR0 * uR0 * 1.3)) + 0.25);
              summe += c * al * rest; rest *= 1.0 - al; } t += dt; } }
        float A = (1.0 - rest) * uDeck; if (A < 0.008) discard; gl_FragColor = vec4(summe * uDeck, A); }` });
  const saeule = []; for (const hut of [false, true]) for (const innen of [false, true]) { const m = new THREE.Mesh(dose, stoff(innen, hut)); m.frustumCulled = false; m.renderOrder = hut ? 13.2 : 12.3; gruppe.add(m); if (!hut) saeule.push(m); }      // der Hut stößt durch die Wolken
  // ================================================================ Glut und Wasserfetzen im Bogen (im Schattierer gerechnet)
  const N = 620, ng = new THREE.InstancedBufferGeometry(); ng.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); ng.setIndex([0, 1, 2, 0, 2, 3]); ng.setAttribute("iZ", new THREE.InstancedBufferAttribute(Float32Array.from({ length: N * 4 }, zufall), 4)); ng.setAttribute("iY", new THREE.InstancedBufferAttribute(Float32Array.from({ length: N }, zufall), 1)); ng.instanceCount = N;
  const UF = { ...U, uFlug: { value: 0 } };
  const fetzen = new THREE.Mesh(ng, new THREE.ShaderMaterial({ uniforms: UF, ...MISCH, side: THREE.DoubleSide,
    vertexShader: `${KOPF} attribute vec4 iZ; attribute float iY; uniform float uFlug; varying vec2 vU; varying float vA; varying float vGlut; varying float vAlt;
      vec3 bahn(float t, float glut) { vec2 seite = normalize((glut > 0.5 ? uFeuer : uWasser) + 1e-3); float w = atan(seite.y, seite.x) + (iZ.x - 0.5) * 4.4, v = 12.0 + 34.0 * iZ.y * iZ.y, hoch = 22.0 + 36.0 * iZ.z; return vec3(cos(w) * (uR0 * 0.55 + v * t), 6.0 + 34.0 * iY + hoch * t - 9.0 * t * t, sin(w) * (uR0 * 0.55 + v * t)); }
      void main() { vGlut = step(0.5, iZ.w); float dauer = 2.6 + 2.2 * iY, l = fract(uZeit / dauer + iZ.w * 13.0), t = l * dauer; vec3 p = uMitte + bahn(t, vGlut), q = uMitte + bahn(t + 0.05, vGlut); vec4 mv = viewMatrix * vec4(p, 1.0); vec2 v = (viewMatrix * vec4(q - p, 0.0)).xy, L = normalize(v + 1e-4); float gr = max((vGlut > 0.5 ? 0.40 + 1.10 * iZ.x * iZ.x : 0.40 + 1.2 * iZ.x * iZ.x), -mv.z * 0.0017), lang = vGlut > 0.5 ? 2.0 + length(v) * 1.1 / gr : 1.5 + length(v) * 0.7 / gr;
        mv.xy += L * position.y * gr * lang + vec2(-L.y, L.x) * position.x * gr; vU = position.xy * 2.0; vAlt = l; vA = smoothstep(0.0, 0.06, l) * (1.0 - smoothstep(0.70, 1.0, l)) * step(fract(iZ.y * 7.13 + iY), uFlug); gl_Position = vA > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `${KOPF} varying vec2 vU; varying float vA; varying float vGlut; varying float vAlt; ${HALB_GLSL} void main() { float a = smoothstep(1.0, 0.15, length(vU)) * vA; if (a < 0.02 || verdeckt()) discard; if (vGlut > 0.5) { vec3 c = mix(vec3(1.0, 0.86, 0.50), vec3(1.0, 0.26, 0.03), smoothstep(0.0, 0.65, vAlt)); gl_FragColor = vec4(c * a * (1.35 - 0.6 * vAlt), a * 0.30); }
        else { vec3 c = mix(max(uDunkel, vec3(0.2, 0.26, 0.36)), vec3(max(uHell.r, max(uHell.g, uHell.b))) * vec3(0.90, 0.97, 1.0), 0.65); a *= 0.62; gl_FragColor = vec4(c * a, a * 0.85); } }` }));
  fetzen.frustumCulled = false; fetzen.renderOrder = 14; gruppe.add(fetzen);
  // ================================================================ Druckwelle: Staub- und Dampfwall, der dem Gelände folgt, davor die flüchtige Dampfhülle in der Luft
  const BALLEN = 150, wellen = [0, 1].map(() => {
    const g = new THREE.InstancedBufferGeometry(), ort = new THREE.InstancedBufferAttribute(new Float32Array(BALLEN * 4), 4).setUsage(THREE.DynamicDrawUsage), wurf = Float32Array.from({ length: BALLEN * 4 }, zufall);
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute("iO", ort); g.setAttribute("iZ", new THREE.InstancedBufferAttribute(wurf, 4)); g.instanceCount = BALLEN;
    const u = { ...HALB, uAlt: { value: 0 }, uStark: { value: 0 }, uRausch: U.uRausch, uHell: HELL, uDunkel: DUNKEL }, m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, ...MISCH,
      vertexShader: "attribute vec4 iO; attribute vec4 iZ; uniform float uAlt; varying vec2 vU; varying vec4 vZ; varying float vNah; void main() { vZ = iZ; float w = iZ.x * 6.283 + uAlt * (iZ.y - 0.5) * 1.6, c = cos(w), s = sin(w); vU = position.xy; vec2 e = mat2(c, s, -s, c) * position.xy; vec4 mv = viewMatrix * vec4(iO.xyz, 1.0); vNah = smoothstep(4.0, 26.0, -mv.z); mv.xy += e * iO.w; gl_Position = projectionMatrix * mv; }",
      fragmentShader: `uniform float uAlt; uniform float uStark; uniform sampler2D uRausch; uniform vec3 uHell; uniform vec3 uDunkel; varying vec2 vU; varying vec4 vZ; varying float vNah; ${HALB_GLSL}
        void main() { if (verdeckt()) discard; float n = texture2D(uRausch, vU * 0.17 + vZ.xy * 7.0 + vec2(0.0, uAlt * 0.03)).r * 0.6 + texture2D(uRausch, vU * 0.42 + vZ.zw * 5.0).r * 0.4; n = clamp((n - 0.5) * 2.2 + 0.5, 0.0, 1.0); float a = smoothstep(0.0, 0.55, 1.0 - length(vU) + (n - 0.5) * 0.9) * smoothstep(1.0, 0.80, length(vU)) * uStark * vNah * (0.35 + 0.35 * vZ.w); if (a < 0.01) discard;
          float h = max(uHell.r, max(uHell.g, uHell.b)); vec3 c = mix(uDunkel * vec3(0.62, 0.58, 0.54), mix(vec3(h), uHell, 0.35) * vec3(0.88, 0.83, 0.76), clamp(0.10 + 1.05 * n, 0.0, 1.0)); gl_FragColor = vec4(c * a, a); }` }));
    m.frustumCulled = false; m.visible = false; m.renderOrder = 11.5; gruppe.add(m);
    const hu = { ...HALB, uStark: { value: 0 }, uHell: HELL }, h = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 18), new THREE.ShaderMaterial({ uniforms: hu, ...MISCH, side: THREE.DoubleSide,
      vertexShader: "varying vec3 vN; varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = position; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: HALB_GLSL + "\nuniform float uStark; uniform vec3 uHell; varying vec3 vN; varying vec3 vP; void main() { if (verdeckt()) discard; float r = 1.0 - abs(dot(normalize(vN), normalize(vP - cameraPosition))), a = smoothstep(0.05, 0.62, r) * smoothstep(1.0, 0.62, r) * 0.34 * uStark; if (a < 0.006) discard; gl_FragColor = vec4(max(uHell, vec3(0.35)) * a, a * 0.7); }" }));
    h.frustumCulled = false; h.visible = false; h.renderOrder = 14; gruppe.add(h);
    return { m, u, ort, wurf, h, hu, alt: -1, wucht: 0, x: 0, y: 0, z: 0 };
  });
  // ================================================================ Wellenkamm (Claude 25.12., Alex: „Richtig schön die Druckwelle sehend und den Drache auf der Druckwelle“ / „auf der Druckwelle surfen“): ringsum laufender Wall aus
  // verdichtetem Dampf – flacher Rücken, Kamm, eingerollte Vorderseite. Folgt dem Gelände; unter einem Surfer schwillt er bis unter dessen Bauch an.
  // Aus weichen Dampfballen, die über den Kamm nach vorn abrollen. Querschnitt: [Abstand zur Front in m (bei voller Höhe), Höhe 0…1]
  const QUER = [[-46, 0.10], [-34, 0.24], [-23, 0.45], [-13, 0.70], [-5, 0.92], [1.5, 1], [6, 0.93], [7.5, 0.72], [5.5, 0.44], [4.5, 0.12]], NAHB = 430, FERNB = 210, KB = NAHB + FERNB, FENSTER = 1.7, ZWEIPI = 6.28318530718;
  const kaemme = [0, 1].map(() => {
    const g = new THREE.InstancedBufferGeometry(), ort = new THREE.InstancedBufferAttribute(new Float32Array(KB * 4), 4).setUsage(THREE.DynamicDrawUsage), art = new THREE.InstancedBufferAttribute(new Float32Array(KB * 4), 4).setUsage(THREE.DynamicDrawUsage), wurf = Float32Array.from({ length: KB * 4 }, zufall);
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute("iO", ort); g.setAttribute("iA", art); g.instanceCount = KB;
    const u = { ...HALB, uAlt: { value: 0 }, uStark: { value: 0 }, uRausch: U.uRausch, uHell: HELL, uDunkel: DUNKEL, uSonne: LICHT.uSonne }, m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, ...MISCH,
      vertexShader: "attribute vec4 iO; attribute vec4 iA; varying vec2 vU; varying vec4 vA; varying float vNah; varying mat2 vD; void main() { vA = iA; vec4 mv = viewMatrix * vec4(iO.xyz, 1.0); float c = cos(iA.z), s = sin(iA.z); vD = mat2(c, s, -s, c); vU = position.xy; vNah = smoothstep(3.0, 19.0, -mv.z - iO.w * 0.5); mv.xy += position.xy * iO.w; gl_Position = iA.x * vNah > 0.01 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }",
      fragmentShader: `uniform float uAlt; uniform float uStark; uniform sampler2D uRausch; uniform vec3 uHell; uniform vec3 uDunkel; uniform vec3 uSonne; varying vec2 vU; varying vec4 vA; varying float vNah; varying mat2 vD; ${HALB_GLSL}
        // vA: Deckung, Höhe am Kamm 0…1, Drehung, Zufall
        void main() { if (verdeckt()) discard; vec2 q = vD * vU, z = vec2(vA.w * 7.3, vA.w * 3.1); vec2 zug = vec2(0.0, uAlt * 0.10); float n = texture2D(uRausch, q * 0.17 + z + zug).r * 0.42 + texture2D(uRausch, q * 0.45 - z - zug).r * 0.33 + texture2D(uRausch, q * 1.15 + z.yx).r * 0.25; n = clamp((n - 0.5) * 3.0 + 0.5, 0.0, 1.0);
          float l = length(vU), a = smoothstep(0.0, 0.62, 0.92 - l + (n - 0.5) * 1.35) * smoothstep(1.0, 0.74, l) * uStark * vNah * vA.x; if (a < 0.008) discard;
          // Kugel mit Beulen: Die Sonnenseite leuchtet, unten und hinten liegt sie im eigenen Schatten
          vec3 so = normalize((viewMatrix * vec4(uSonne, 0.0)).xyz), N = normalize(vec3(vU + (n - 0.5) * 0.9, sqrt(max(0.05, 1.0 - l * l)))); float licht = clamp(-0.04 + 0.40 * max(dot(N, so), 0.0) + 0.95 * (n - 0.40) + 0.40 * vA.y * (0.55 + 0.45 * vU.y), 0.0, 1.0);
          float h = max(uHell.r, max(uHell.g, uHell.b)); vec3 c = mix(uDunkel * vec3(0.62, 0.64, 0.70), mix(vec3(h), uHell, 0.45) * vec3(0.95, 0.96, 0.98), licht); c *= mix(vec3(0.84, 0.71, 0.56), vec3(1.0), smoothstep(0.10, 0.85, vA.y + (n - 0.5) * 0.4)); gl_FragColor = vec4(c * a, a); }` }));
    m.frustumCulled = false; m.visible = false; m.renderOrder = 11.8; gruppe.add(m); return { m, u, ort, art, wurf, liste: Array.from({ length: KB }, () => new Float32Array(9)) };
  });
  /** Wall nachführen: weit = Halbmesser der Front, surfer = Orte der Drachen auf dem Kamm. Zwei Drittel der Ballen stehen im Bogen vor der Kamera (fester Platz auf der Welle, am Bogenrand ausgeblendet), der Rest ringsum. */
  let nahZahl = NAHB, fernZahl = FERNB, dicker = 1;      // schwächere Geräte: weniger, dafür größere Ballen
  function setzeAnteil(x) { nahZahl = Math.round(NAHB * x); fernZahl = Math.round(FERNB * x); dicker = Math.pow(x, -0.4); }
  function fuehreKamm(k, w, a, weit, surfer, kp) {
    const zahl = nahZahl + fernZahl; k.m.geometry.instanceCount = zahl;
    const grund = (27 * Math.exp(-a * 0.13) + 4) * Math.sqrt(w.wucht) * Math.min(1, a * 3.2), mitte = Math.atan2((surfer[0]?.z ?? kp.z) - w.z, (surfer[0]?.x ?? kp.x) - w.x); k.u.uAlt.value = a; const Z = k.wurf;
    for (let i = 0; i < zahl; i++) { const z0 = Z[i * 4], z1 = Z[i * 4 + 1], z2 = Z[i * 4 + 2], z3 = Z[i * 4 + 3], L = k.liste[i], nah = i < nahZahl; let q, rand = 1;
      if (nah) { q = (i + z0) / nahZahl * FENSTER; q += Math.round((mitte - q) / FENSTER) * FENSTER; rand = Math.min(1, (0.5 - Math.abs(q - mitte) / FENSTER) * 5); } else q = (i - nahZahl + z0) / fernZahl * ZWEIPI;
      const c = Math.cos(q), s = Math.sin(q); let H = grund * (1 + 0.20 * Math.sin(q * 9 + a * 1.3) + 0.14 * Math.sin(q * 23 - a * 2.1)), boden = Math.max(hoehe(w.x + c * weit, w.z + s * weit), 0), reitet = 0;
      for (const o of surfer) { let dq = q - Math.atan2(o.z - w.z, o.x - w.x); dq -= Math.round(dq / ZWEIPI) * ZWEIPI; const bogen = dq * weit, soll = Math.min(120, o.y - boden - 4 + 8 * (1 - Math.exp(-bogen * bogen / 1100))); reitet = Math.max(reitet, o.an * Math.exp(-bogen * bogen / 7000)); if (soll > H) H += (soll - H) * o.an * (0.55 * Math.exp(-bogen * bogen / 1800) + 0.45 * Math.exp(-bogen * bogen / 16000)); }
      // Lauf eines Ballens: hinten hoch, über den Kamm, vorn hinab
      const lauf = (z1 + a * (0.16 + 0.10 * z2)) % 1, f = lauf * (QUER.length - 1), e = Math.floor(f), g = f - e, A = QUER[e], B = QUER[e + 1], br = Math.min(1.5, Math.max(0.4, H / 28)), vorn = Math.max(0, lauf - 0.5) * 2 * reitet,      // unter dem Surfer läuft sie schäumend weit nach vorn aus (so sieht man sie auch aus den Augen des Drachen)
        hoch = (A[1] + (B[1] - A[1]) * g) * (1 - reitet * (lauf > 0.5 ? 1 : 0)) + (lauf > 0.5 ? reitet * (1 - 0.34 * vorn) : 0), r = Math.max(2, weit + (A[0] + (B[0] - A[0]) * g) * br + vorn * 40), x = w.x + c * r, z = w.z + s * r;
      const gr = (nah ? 4.4 + 6.0 * z3 * z3 : 7 + 7 * z3 + weit * 0.022) * (0.55 + 0.45 * Math.min(1, a * 2)) * Math.min(1.25, 0.7 + H / 90) * dicker, bo = Math.max(hoehe(x, z), 0);
      L[0] = x; L[1] = bo + (boden - bo) * hoch + H * hoch - gr * 0.55 * hoch + gr * 0.25 * (1 - hoch) + (z2 - 0.5) * 3; L[2] = z; L[3] = gr; L[4] = Math.min(1, lauf * 5, (1 - lauf) * 6) * rand * (0.60 + 0.35 * z2); L[5] = hoch; L[6] = z0 * 6.28 - a * (0.5 + z3 * 0.9); L[7] = z3; L[8] = (x - kp.x) ** 2 + (L[1] - kp.y) ** 2 + (z - kp.z) ** 2; }
    for (let i = zahl; i < KB; i++) k.liste[i][8] = -1; k.liste.sort((p, q) => q[8] - p[8]); for (let i = 0; i < zahl; i++) { const L = k.liste[i]; k.ort.setXYZW(i, L[0], L[1], L[2], L[3]); k.art.setXYZW(i, L[4], L[5], L[6], L[7]); } k.ort.needsUpdate = k.art.needsUpdate = true;
  }
  // Lichtschein des Aufpralls (weiche Scheibe zur Kamera)
  const UG = { uKraft: { value: 0 }, uMitte: { value: new THREE.Vector3() }, uWeit: { value: 100 } }, schein = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: UG, ...MISCH,
    vertexShader: "uniform vec3 uMitte; uniform float uWeit; uniform float uKraft; varying vec2 vU; void main() { vU = position.xy; vec4 mv = viewMatrix * vec4(uMitte + vec3(0.0, 24.0, 0.0), 1.0); mv.xy += position.xy * uWeit; mv.z += min(uWeit * 0.4, max(0.0, -mv.z - 2.0)); gl_Position = uKraft > 0.004 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }",
    fragmentShader: "uniform float uKraft; varying vec2 vU; void main() { float l = length(vU), a = (exp(-l * l * 6.0) - 0.0025) * uKraft; if (a < 0.004 || l > 1.0) discard; gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.88, 0.66), min(1.0, a)) * a, a * 0.25); }" })); schein.frustumCulled = false; schein.renderOrder = 15; gruppe.add(schein);
  // ================================================================ Blitze zwischen den Rüsseln: Band zur Kamera, heller Kern mit Hof
  const S = 22, AESTE = 3, V = (S + 1) * 2 * (1 + AESTE), blitze = [0, 1].map(() => {
    const g = new THREE.BufferGeometry(), ort = new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage), qu = [], ix = []; for (let a = 0; a <= AESTE; a++) for (let i = 0; i <= S; i++) { qu.push(-1, a ? 0.45 : 1, 1, a ? 0.45 : 1); if (i < S) { const k = (a * (S + 1) + i) * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    g.setAttribute("position", ort); g.setAttribute("uv", new THREE.Float32BufferAttribute(qu, 2)); g.setIndex(ix); const u = { ...HALB, uKraft: { value: 0 } }, m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, ...MISCH, side: THREE.DoubleSide, vertexShader: "varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: HALB_GLSL + "\nuniform float uKraft; varying vec2 vU; void main() { if (verdeckt()) discard; float q = abs(vU.x), a = (smoothstep(0.17, 0.05, q) + 0.34 * pow(1.0 - q, 2.6)) * uKraft * vU.y; if (a < 0.006) discard; gl_FragColor = vec4(mix(vec3(0.46, 0.60, 1.0), vec3(0.95, 0.97, 1.0), smoothstep(0.24, 0.06, q)) * a, a * 0.2); }" })); m.frustumCulled = false; m.visible = false; m.renderOrder = 14; gruppe.add(m);
    return { m, u, ort, alt: -1, doppelt: 9 };
  });
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), haupt = Array.from({ length: S + 1 }, () => new THREE.Vector3());
  function schlage(b, von, nach, kp) {
    const weit = von.distanceTo(nach), breite = Math.max(1.5, kp.distanceTo(von) * 0.019), setze = (a, i, p, br) => { const k = (a * (S + 1) + i) * 2; _q.copy(_r).cross(_s.copy(p).sub(kp)).normalize().multiplyScalar(br); b.ort.setXYZ(k, p.x - _q.x, p.y - _q.y, p.z - _q.z); b.ort.setXYZ(k + 1, p.x + _q.x, p.y + _q.y, p.z + _q.z); };
    let ax = 0, ay = 0, az = 0; _r.copy(nach).sub(von).normalize();
    for (let i = 0; i <= S; i++) { const t = i / S, r = weit * 0.055; ax = ax * 0.8 + zw(-r, r); ay = ay * 0.8 + zw(-r, r); az = az * 0.8 + zw(-r, r); const f = Math.sin(Math.PI * t) ** 0.6; haupt[i].copy(von).lerp(nach, t); haupt[i].x += ax * f; haupt[i].y += ay * f; haupt[i].z += az * f; setze(0, i, haupt[i], breite); }
    for (let a = 1; a <= AESTE; a++) { _p.copy(haupt[Math.floor(zw(3, S - 4))]); const len = zw(6, 14), sx = zw(-1, 1), sy = zw(-1, 0.6), sz = zw(-1, 1), g = weit * 0.045; for (let i = 0; i <= S; i++) { setze(a, i, _p, breite * 0.7 * Math.max(0, 1 - i / len)); if (i < len) { _p.x += (sx + zw(-0.8, 0.8)) * g; _p.y += (sy + zw(-0.8, 0.8)) * g; _p.z += (sz + zw(-0.8, 0.8)) * g; } } }
    b.ort.needsUpdate = true; b.alt = 0; b.doppelt = zufall() < 0.4 ? zw(0.12, 0.2) : 9; U.uBlitzOrt.value.copy(von).lerp(nach, 0.5).sub(U.uMitte.value);
  }

  // ================================================================ Ablauf
  let da = 0, seitEnde = 99, geknallt = false, lief = false, letzteWelle = 0, naechsterBlitz = 0, nr = 0, blitzNr = 0, letzterDonner = 99, eigenBlitz = false, knalle = 0, bebt = 0;
  function stoss(wucht, m, kern) { const w = wellen[nr++ % 2]; UG.uMitte.value.copy(m); w.alt = kern.alt; w.kern = kern; w.surfer = new Map(); w.wucht = wucht; w.x = m.x; w.y = m.y; w.z = m.z; if (wucht >= 1) U.uWucht.value = Math.max(U.uWucht.value, wucht); UG.uKraft.value = Math.max(UG.uKraft.value, 0.95 * wucht); bebt = Math.max(bebt, wucht); knalle++; ton()?.tornadoPrall?.("knall", [m.x, m.y + 25, m.z], wucht); }
  function ruhe() { gruppe.visible = false; da = 0; seitEnde = 99; geknallt = lief = false; bebt = 0; U.uAuf.value = U.uDeck.value = U.uWucht.value = UG.uKraft.value = UF.uFlug.value = U.uBl.value = 0; for (const w of wellen) { w.alt = -1; w.m.visible = w.h.visible = false; } for (const k of kaemme) k.m.visible = false; for (const b of blitze) { b.alt = -1; b.m.visible = false; } if (eigenBlitz) { LICHT.uBlitz.value = 0; eigenBlitz = false; } setzeTornadoZusatzlicht(0); }
  /** b = tornadoSys.begegnung(), tornados = tornadoSys.tornados(), bilder = tornadoSys.bilder() – jedes Bild */
  function aktualisiere(dt, kamera, b, tornados, bilder, druck = []) {
    const neu = druck.filter(w => w.id > letzteWelle);      // Aufprall und letzter Schlag kommen aus dem Spielkern (tornado.js druckwellen)
    if (!b && !gruppe.visible && !neu.length) return;
    const kp = kamera.position, m = U.uMitte.value;
    if (b) {
      if (!lief && seitEnde > 4) { geknallt = false; U.uAuf.value = 0; U.uFort.value = 0; if (!gruppe.visible) m.set(b.x, 0, b.z); }
      lief = true; seitEnde = 0; gruppe.visible = true; const k = Math.min(1, dt * 3); m.x += (b.x - m.x) * k; m.z += (b.z - m.z) * k; m.y = Math.max(hoehe(m.x, m.z), 0); U.uR0.value = Math.max(18, b.reich * 0.50);
      for (const t of tornados) (t.art === "feuer" ? U.uFeuer : U.uWasser).value.set(t.x - m.x, t.z - m.z);
    } else {
      lief = false; seitEnde += dt;
    }
    for (const w of neu) { letzteWelle = w.id; gruppe.visible = true; if (w.wucht >= 1) geknallt = true; stoss(w.wucht, _p.set(w.x, w.y, w.z), w); }
    const st = b ? Math.min(1, 0.25 + b.naehe * 1.6) : 0; da += (st - da) * Math.min(1, dt * (b ? 2.2 : seitEnde < 1.5 ? 0.05 : 0.40)); U.uZeit.value += dt;
    U.uAuf.value += ((geknallt ? 1 : 0.22) - U.uAuf.value) * Math.min(1, dt * (geknallt ? 0.85 : 0.6)); U.uFort.value = b ? Math.max(0, U.uFort.value - dt * 2) : seitEnde; U.uDeck.value = Math.min(1, da * 1.7); U.uWucht.value *= Math.exp(-dt * 1.5); UG.uKraft.value *= Math.exp(-dt * 5.5); UF.uFlug.value += ((b ? (geknallt ? 0.35 + 0.65 * b.naehe : 0.08) : 0) - UF.uFlug.value) * Math.min(1, dt * (b ? 5 : 1.4)); bebt *= Math.exp(-dt * 0.9);
    // Reihenfolge: was näher steht, wird später gezeichnet
    if (bilder) { const reihe = [...bilder.map(t => ({ d: Math.hypot(t.x - kp.x, t.z - kp.z), g: t.gruppe })), { d: Math.hypot(m.x - kp.x, m.z - kp.z), g: null }].sort((p, q) => q.d - p.d); reihe.forEach((r, i) => { const wert = 12 + i * 0.3; if (!r.g) for (const s of saeule) s.renderOrder = wert; else r.g.traverse(o => { if (o.name === "Tornadobild") for (const c of o.children) if (c.isMesh && c.geometry.type === "CylinderGeometry") c.renderOrder = wert; }); }); }
    // Druckwellen
    for (const w of wellen) { if (w.alt < 0) continue; w.alt += dt; if (Math.abs(w.alt - w.kern.alt) > 0.04) w.alt = w.kern.alt; const a = w.alt, weit = wellenRadius(a, w.wucht); w.u.uAlt.value = a; w.u.uStark.value = Math.min(1, a * 7) * Math.min(1, 0.4 + w.wucht * 0.6) * Math.exp(-a * 0.42) * 1.25; w.m.visible = a < WELLE_DAUER - 0.05; const k = kaemme[wellen.indexOf(w)]; if (a >= WELLE_DAUER - 0.05) { w.alt = -1; w.h.visible = k.m.visible = false; continue; }
      k.m.visible = true; k.u.uStark.value = Math.min(1, a * 5) * Math.min(1, 0.45 + w.wucht * 0.55) * Math.min(1, Math.max(0, (WELLE_DAUER - 0.1 - a) / 1.9)) * (1 - 0.07 * a);
      const reiter = new Set(w.kern.surfer); for (const [d, s] of w.kern.mit) if (s > 0.45) reiter.add(d);
      for (const d of reiter) if (!w.surfer.has(d)) w.surfer.set(d, { x: 0, y: 0, z: 0, an: 0 }); for (const [d, o] of w.surfer) { const da = reiter.has(d); o.an = Math.max(0, Math.min(1, o.an + (da ? dt * 5 : -dt * 1.6))); if (da) { const p = d.gruppe.position; o.x = p.x; o.y = p.y; o.z = p.z; } if (o.an <= 0 && !da) w.surfer.delete(d); }
      fuehreKamm(k, w, a, weit, [...w.surfer.values()], kp);
      for (let i = 0; i < BALLEN; i++) { const q = (i + w.wurf[i * 4] * 0.9) / BALLEN * 6.28318, r = weit * (1 - 0.30 * w.wurf[i * 4 + 1] ** 2), x = w.x + Math.cos(q) * r, z = w.z + Math.sin(q) * r, gr = (3.5 + 6 * w.wurf[i * 4 + 2]) * (0.6 + 0.4 * w.wucht) + weit * 0.055 + a * 1.4; w.ort.setXYZW(i, x, Math.max(hoehe(x, z), 0) + gr * 0.42 + a * w.wurf[i * 4 + 3] * 1.8, z, gr); } w.ort.needsUpdate = true;
      w.h.visible = a < 0.7; if (w.h.visible) { w.h.position.set(w.x, w.y + 18, w.z); w.h.scale.setScalar(12 + 300 * a); w.hu.uStark.value = w.wucht * 0.55 * Math.min(1, a * 12) * Math.max(0, 1 - a / 0.7) ** 1.5; } }
    // Blitze (höchstens etwa zwei je Sekunde, weich abklingend – nichts flackert)
    letzterDonner += dt; if (b && geknallt && (naechsterBlitz -= dt) < 0) { naechsterBlitz = zw(0.45, 1.05) / (0.6 + 0.4 * b.naehe); const z = blitze[blitzNr++ % 2], f = U.uFeuer.value, w = U.uWasser.value;
      if (zufall() < 0.72) { _a.set(m.x + w.x * 1.25, m.y + zw(18, 90), m.z + w.y * 1.25); _b.set(m.x + f.x * 1.25, m.y + zw(14, 95), m.z + f.y * 1.25); } else { const q = zw(0, 6.283), r = U.uR0.value * zw(1.2, 2.3), x = m.x + Math.cos(q) * r, z2 = m.z + Math.sin(q) * r; _a.set(m.x + Math.cos(q) * r * 0.6, m.y + HOCH * U.uAuf.value * 0.44, m.z + Math.sin(q) * r * 0.6); _b.set(x, Math.max(hoehe(x, z2), 0), z2); }
      schlage(z, _a, _b, kp); if (letzterDonner > 1.1) { letzterDonner = 0; ton()?.tornadoPrall?.("blitz", [(_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2], 0.5 + 0.5 * b.naehe); } }
    let hell = 0; for (const z of blitze) { if (z.alt < 0) continue; z.alt += dt; const a = Math.exp(-z.alt * 9) + (z.alt > z.doppelt ? 0.75 * Math.exp(-(z.alt - z.doppelt) * 9) : 0); z.u.uKraft.value = Math.min(1.2, a * 1.5); z.m.visible = a > 0.03; if (z.alt > 0.9) { z.alt = -1; z.m.visible = false; } hell = Math.max(hell, Math.min(1, a)); } U.uBl.value = hell;
    const nah = 1 / (1 + (Math.hypot(m.x - kp.x, m.z - kp.z) / 260) ** 2), him = Math.max(hell * 0.22, UG.uKraft.value * 0.35) * nah; if (him > 0.004 || eigenBlitz) { LICHT.uBlitz.value = him; eigenBlitz = him > 0.004; if (!eigenBlitz) LICHT.uBlitz.value = 0; }
    setzeTornadoZusatzlicht((UG.uKraft.value * 9 + U.uWucht.value * 3 + hell * 0.8) * 1.0);
    if (!b && seitEnde > 9 && da < 0.02) ruhe();
  }
  return { gruppe, aktualisiere, ruhe, setzeAnteil,
    /** Beben der Kamera 0…0,5 nach Entfernung */
    beben: (kp) => { if (!gruppe.visible) return 0; const d = Math.hypot(U.uMitte.value.x - kp.x, U.uMitte.value.z - kp.z); return Math.min(0.5, (0.62 * bebt + (lief && geknallt ? 0.06 : 0)) / (1 + (d / 190) ** 2)); },
    info: () => ({ sichtbar: gruppe.visible, da: +da.toFixed(2), auf: +U.uAuf.value.toFixed(2), knalle, blitze: blitzNr, geknallt, lief }) };
}
