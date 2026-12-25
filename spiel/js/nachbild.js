// nachbild.js – Nachbearbeitung des fertigen Bildes (Claude 22.12.2026, Grafikpaket „Licht und Brände“; reine Zeichnung).
//
// Das Hauptbild wird in eine Textur gezeichnet und in wenigen Durchgängen veredelt:
//   Kontaktschatten  Ecken, Traufen, Boden unter Bäumen und Häusern werden dunkler (aus der Tiefe gerechnet)
//   Leuchten         Lava, Flammen und Glut überstrahlen ihre Umgebung (nur warme, sehr helle Bildpunkte)
//   Sonnenstrahlen   Lichtbahnen um die Sonne, wo Berge/Bäume sie teilweise verdecken
//   Farbabstimmung   leichte Kontrastkurve, warme Lichter, kühle Schatten, dunklere Ränder
//
// Warum auf dem FERTIGEN Bild (nach Tonwert-Ausgleich) und nicht auf linearen Farben wie üblich: Himmel, Wasser, Lava und Bäche
// schreiben in ihren Schattierern schon bildschirmfertige Farben. Damit alles bleibt, wie es ist, behandelt der Renderer die Textur wie den
// Bildschirm (isXRRenderTarget – derselbe Weg wie bei VR-Brillen). Ohne Effekte ist das Bild pixelgleich zum direkten Zeichnen.

import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";
import { erzeugeHalbbild } from "./halbbild.js";      // Tornados auf Mittel/Niedrig in kleinerer Auflösung

const GANZ = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LESETIEFE = `
  uniform sampler2D tTiefe; uniform vec2 uNahFern;
  float tiefeM(vec2 uv) { float z = texture2D(tTiefe, uv).r; return uNahFern.x * uNahFern.y / (uNahFern.y - z * (uNahFern.y - uNahFern.x)); }`;

export function erzeugeNachbild({ renderer }) {
  let stufe = 0, b = 0, h = 0, ziel = null;
  let ao = null, aoTmp = null, glut = [], glutAb = [], glutAuf = [], strahl = null;
  const flaeche = new THREE.Mesh(new THREE.BufferGeometry(), null);
  flaeche.geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  flaeche.geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  flaeche.frustumCulled = false;
  const buehne = new THREE.Scene(); buehne.add(flaeche);
  const auge = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: GANZ, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false, fog: false });

  // ---- Kontaktschatten: je Bildpunkt Proben auf einer Spirale; wer aus der Fläche herausragt, nimmt Himmelslicht weg
  const mAo = mat(`
    varying vec2 vUv; uniform vec2 uTan; uniform vec2 uPx; uniform vec2 uTx; uniform float uRadius; ${LESETIEFE}
    vec3 ort(vec2 uv) { float z = tiefeM(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
    float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() {
      vec2 m = (floor(vUv / uTx) + 0.5) * uTx; vec3 p = ort(m); float weit = -p.z;
      if (weit > 420.0) { gl_FragColor = vec4(1.0); return; }
      vec3 l = ort(m - vec2(uTx.x, 0.0)), r = ort(m + vec2(uTx.x, 0.0)), u = ort(m - vec2(0.0, uTx.y)), o = ort(m + vec2(0.0, uTx.y));
      vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(u.z - p.z) < abs(o.z - p.z) ? p - u : o - p;
      vec3 n = normalize(cross(dx, dy)); float grund = uRadius * (1.0 + weit / 110.0);   // fern größer, sonst sieht man von oben nichts
      float summe = 0.0, dreh = streu(gl_FragCoord.xy) * 6.2832;
      // zwei Reichweiten: nah (Fugen, Kanten) und weit (Hauswand–Boden, unter Baumkronen)
      for (int i = 0; i < PROBEN; i++) {
        float t = (float(i) + 0.5) / float(PROBEN), rad = grund * (0.12 + 0.88 * t * t), w = dreh + float(i) * 2.39996;
        vec2 suv = m + vec2(cos(w), sin(w)) * clamp(rad / weit, 1.5 * uPx.y, 0.12) / uTan * 0.5;
        suv = (floor(clamp(suv, 0.001, 0.999) / uTx) + 0.5) * uTx; vec3 v = ort(suv) - p; float vv = dot(v, v), vn = dot(v, n);
        summe += max(0.0, vn - 0.02 - 0.0025 * weit) / (vv + 0.08 + 0.05 * rad) * rad * smoothstep(rad * rad * 7.0, rad * rad * 1.2, vv);
      }
      float a = max(0.0, 1.0 - summe * 3.0 / float(PROBEN));
      gl_FragColor = vec4(mix(a, 1.0, smoothstep(160.0, 420.0, weit)));
    }`, { tTiefe: { value: null }, uNahFern: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, uTx: { value: new THREE.Vector2() }, uRadius: { value: 3.2 } }, { PROBEN: 10 });
  const mAoGlatt = mat(`
    varying vec2 vUv; uniform sampler2D tBild; uniform vec2 uSchritt; ${LESETIEFE}
    void main() { float z = tiefeM(vUv), s = 0.0, g = 0.0;
      for (int i = -3; i <= 3; i++) { vec2 u = vUv + uSchritt * float(i); float w = exp(-float(i * i) * 0.13) * exp(-abs(tiefeM(u) - z) * 9.0 / (0.35 + z * 0.02)); s += texture2D(tBild, u).r * w; g += w; }
      gl_FragColor = vec4(s / max(g, 1e-4)); }`, { tBild: { value: null }, tTiefe: { value: null }, uNahFern: { value: new THREE.Vector2() }, uSchritt: { value: new THREE.Vector2() } });

  // ---- Leuchten: nur Glut (sehr hell UND deutlich mehr Rot als Blau) – Schnee, Wolken, helle Wände leuchten nicht mit
  const mHell = mat(`
    varying vec2 vUv; uniform sampler2D tBild; uniform vec2 uPx;
    vec3 glut(vec3 c) { float w = smoothstep(0.86, 1.0, c.r) * smoothstep(0.45, 0.70, c.r - c.b) * smoothstep(0.20, 0.42, c.g + 0.35 * smoothstep(0.97, 1.0, c.r)); return pow(c, vec3(2.2)) * vec3(1.0, 0.50, 0.22) * w * (1.0 + 1.8 * smoothstep(0.55, 0.95, c.g)); }   // Schein der Glut ist röter als ihr Kern
    void main() { gl_FragColor = vec4(0.25 * (glut(texture2D(tBild, vUv + uPx * vec2(-1, -1)).rgb) + glut(texture2D(tBild, vUv + uPx * vec2(1, -1)).rgb) + glut(texture2D(tBild, vUv + uPx * vec2(-1, 1)).rgb) + glut(texture2D(tBild, vUv + uPx * vec2(1, 1)).rgb)), 1.0); }`,
    { tBild: { value: null }, uPx: { value: new THREE.Vector2() } });
  const mAb = mat(`varying vec2 vUv; uniform sampler2D tBild; uniform vec2 uPx;
    void main() { vec3 s = texture2D(tBild, vUv).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 e = vec2(i < 2 ? -1.0 : 1.0, (i == 0 || i == 2) ? -1.0 : 1.0); s += texture2D(tBild, vUv + e * uPx).rgb; } gl_FragColor = vec4(s / 8.0, 1.0); }`, { tBild: { value: null }, uPx: { value: new THREE.Vector2() } });
  const mAuf = mat(`varying vec2 vUv; uniform sampler2D tBild; uniform sampler2D tFein; uniform vec2 uPx; uniform float uAnteil;
    void main() { vec3 s = vec3(0.0); s += (texture2D(tBild, vUv + uPx * vec2(-1, 0)).rgb + texture2D(tBild, vUv + uPx * vec2(1, 0)).rgb + texture2D(tBild, vUv + uPx * vec2(0, -1)).rgb + texture2D(tBild, vUv + uPx * vec2(0, 1)).rgb) * 2.0;
      s += texture2D(tBild, vUv + uPx * vec2(-1, -1)).rgb + texture2D(tBild, vUv + uPx * vec2(1, -1)).rgb + texture2D(tBild, vUv + uPx * vec2(-1, 1)).rgb + texture2D(tBild, vUv + uPx).rgb + texture2D(tBild, vUv).rgb * 4.0;
      gl_FragColor = vec4(texture2D(tFein, vUv).rgb + s / 16.0 * uAnteil, 1.0); }`, { tBild: { value: null }, tFein: { value: null }, uPx: { value: new THREE.Vector2() }, uAnteil: { value: 1.15 } });

  // ---- Sonnenstrahlen: vom Bildpunkt zur Sonne wandern und zählen, wie viel freier Himmel dazwischen liegt
  const mStrahl = mat(`
    varying vec2 vUv; uniform sampler2D tTiefe; uniform sampler2D tBild; uniform vec2 uSonne; uniform float uAn; uniform float uSeite;
    float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() { vec2 d = (uSonne - vUv) / 26.0; vec2 u = vUv + d * streu(gl_FragCoord.xy); float s = 0.0, g = 1.0;
      for (int i = 0; i < 26; i++) { vec2 q = clamp(u, 0.0, 1.0); float frei = step(0.99999, texture2D(tTiefe, q).r); vec2 e = (q - uSonne) * vec2(uSeite, 1.0); s += frei * g * exp(-dot(e, e) * 9.0); u += d; g *= 0.965; }
      gl_FragColor = vec4(vec3(s / 26.0 * uAn), 1.0); }`, { tTiefe: { value: null }, tBild: { value: null }, uSonne: { value: new THREE.Vector2() }, uAn: { value: 0 }, uSeite: { value: 1 } });

  const mEnde = mat(`
    varying vec2 vUv; uniform sampler2D tBild; uniform sampler2D tAo; uniform sampler2D tGlut; uniform sampler2D tStrahl;
    uniform sampler2D tTiefe; uniform mat4 uWelt; uniform vec3 uKam; uniform float uNebel; uniform vec3 uNebelFarbe; uniform vec3 uNebelSonne; uniform vec3 uSonneR;
    uniform float uVorn; uniform vec4 uMarke; uniform vec2 uNahFern; uniform float uZeig; uniform float uZeit; uniform float uTropfen; uniform float uAo; uniform float uGlut; uniform float uStrahl; uniform vec3 uStrahlFarbe; uniform float uFarbe; uniform float uSeite;
    float streu(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    float nR(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(streu(i), streu(i + vec2(1, 0)), f.x), mix(streu(i + vec2(0, 1)), streu(i + vec2(1, 1)), f.x), f.y); }
    float weitM(vec2 u) { float z = texture2D(tTiefe, u).r; return uNahFern.x * uNahFern.y / (uNahFern.y - z * (uNahFern.y - uNahFern.x)); }
    void main() {
      vec2 uv = vUv;
      // Claude 25.12.: Fliegt der eigene Drache VOR einem Feuertornado, legten sich dessen Schein und Hitzeflimmern über ihn – er wirkte durchsichtig. Nahes (unter ~30 m) bekommt dann nur wenig davon ab
      float hinten = uVorn > 0.0 ? mix(1.0, smoothstep(24.0, 48.0, weitM(vUv)), uVorn) : 1.0;
      // flimmernde Luft über Lava und Bränden: wo unterhalb viel Glut leuchtet, verschiebt sich das Bild ein wenig
      if (uGlut > 0.0) { float g = texture2D(tGlut, uv - vec2(0.0, 0.035)).r + texture2D(tGlut, uv - vec2(0.0, 0.08)).r * 0.7; float w = smoothstep(0.10, 0.9, g) * 0.0022;
        vec2 uvAlt = uv; w *= hinten; if (uMarke.w > 0.0) w *= smoothstep(uMarke.z * 1.15, uMarke.z * 1.9, length((uv - uMarke.xy) * vec2(uSeite, 1.0)));      // das Fadenkreuz ist Anzeige, keine Luft: es darf nicht mitflimmern (25.12.)
        uv += w * vec2(sin(uv.y * 190.0 - uZeit * 9.0) + 0.6 * sin(uv.y * 87.0 + uv.x * 60.0 - uZeit * 6.0), 0.5 * sin(uv.x * 140.0 + uZeit * 7.0)); if (uVorn > 0.0 && weitM(uv) < 30.0) uv = uvAlt; }
      // Wassertropfen auf der Linse: jede Zelle ein Tropfen, der das Bild wie eine kleine Linse umkehrt und langsam herunterläuft
      float tropf = 0.0;
      if (uTropfen > 0.01) for (int k = 0; k < 2; k++) { vec2 z = vec2(uSeite, 1.0) * (k == 0 ? 6.0 : 11.0), q = uv * z + vec2(float(k) * 3.7, 0.0); q.y += uZeit * 0.05 * float(k + 1); vec2 i = floor(q), f = fract(q) - 0.5; float a = streu(i * 7.0 + 3.0 + float(k) * 40.0), b = streu(i * 13.0 + 11.0);
        if (a > uTropfen * 0.09) continue; vec2 e = f - (vec2(streu(i * 5.0 + 1.0), b) - 0.5) * 0.5; e.y *= 0.82; float r = 0.09 + 0.17 * b * b, d = length(e) / r; if (d < 1.0) { uv -= e / z * (1.0 - d * d) * 0.9; tropf = max(tropf, smoothstep(1.0, 0.6, d) * smoothstep(-0.2, 1.0, e.y / r)); } }
      vec3 c = texture2D(tBild, clamp(uv, 0.001, 0.999)).rgb * (1.0 + 0.10 * tropf);
      if (uZeig > 0.5) { gl_FragColor = vec4(uZeig < 1.5 ? vec3(texture2D(tAo, vUv).r) : uZeig < 2.5 ? texture2D(tGlut, vUv).rgb : vec3(texture2D(tStrahl, vUv).r), 1.0); return; }   // Prüfansicht
      if (uAo > 0.0) { float a = mix(1.0, texture2D(tAo, vUv).r, uAo), hell = smoothstep(0.75, 1.0, c.r) * smoothstep(0.3, 0.6, c.r - c.b);
        a = mix(a, 1.0, max(hell, 0.85 * smoothstep(0.95, 0.3, texture2D(tBild, vUv).a))); c *= mix(vec3(a), pow(vec3(a), vec3(0.92, 0.98, 1.08)).zyx, 0.6); }                              // Schatten leicht kühl
      // Claude 23.12.: Bodennebel – Dichte nimmt mit der Höhe ab, über den ganzen Sehstrahl aufsummiert; zieht in Schwaden, leuchtet zur Sonne hin
      if (uNebel > 0.0) { vec4 w = uWelt * vec4(vUv * 2.0 - 1.0, texture2D(tTiefe, vUv).r * 2.0 - 1.0, 1.0); vec3 v = w.xyz / w.w - uKam; float d = length(v); vec3 r = v / d; d = min(d, 2600.0); const float H = 13.0; float k = r.y * d / H, ks = abs(k) < 0.001 ? 1.0 : (1.0 - exp(-k)) / k;
        vec3 ziel = uKam + r * min(d, 420.0); float schwade = 0.45 + 1.1 * (nR(ziel.xz / 85.0 + uZeit * vec2(0.020, 0.008)) * 0.65 + nR(ziel.xz / 31.0 - uZeit * vec2(0.030, -0.012)) * 0.35);
        float od = uNebel * exp(-(uKam.y - 3.0) / H) * ks * d * schwade, n = min(1.0 - exp(-od), 0.88); c = mix(c, mix(uNebelFarbe, uNebelSonne, pow(max(dot(r, uSonneR), 0.0), 5.0) * 0.75), n); }
      if (uGlut > 0.0 || uStrahl > 0.0) { vec3 lin = pow(c, vec3(2.2)); lin += texture2D(tGlut, vUv).rgb * uGlut * mix(0.22, 1.0, hinten) * (1.0 - 0.85 * smoothstep(0.25, 0.9, max(c.r, c.g)));   // helle Stellen behalten ihre Zeichnung
        lin += uStrahlFarbe * texture2D(tStrahl, vUv).r * uStrahl; c = pow(lin / (1.0 + max(vec3(0.0), lin - 0.8) * 0.75), vec3(1.0 / 2.2)); }
      if (uFarbe > 0.0) { vec3 f = clamp(c, 0.0, 1.0); f = mix(f, f * f * (3.0 - 2.0 * f), 0.14); float y = dot(f, vec3(0.299, 0.587, 0.114));
        f += mix(vec3(-0.012, 0.0, 0.022), vec3(0.022, 0.008, -0.018), smoothstep(0.15, 0.75, y)); vec2 e = (vUv - 0.5) * vec2(mix(1.0, uSeite, 0.5), 1.0);
        f *= 1.0 - 0.20 * smoothstep(0.30, 0.95, length(e)); c = mix(c, f, uFarbe); c += (streu(gl_FragCoord.xy) - 0.5) / 255.0; }
      gl_FragColor = vec4(c, 1.0);
    }`, { uMarke: { value: new THREE.Vector4() }, tTiefe: { value: null }, uWelt: { value: new THREE.Matrix4() }, uKam: { value: new THREE.Vector3() }, uNebel: LICHT.uTalnebel, uNebelFarbe: { value: new THREE.Vector3() }, uNebelSonne: { value: new THREE.Vector3() }, uSonneR: LICHT.uSonne, tBild: { value: null }, tAo: { value: null }, tGlut: { value: null }, tStrahl: { value: null }, uVorn: { value: 0 }, uNahFern: { value: new THREE.Vector2(1, 1000) }, uZeig: { value: 0 }, uZeit: { value: 0 }, uTropfen: { value: 0 }, uAo: { value: 0 }, uGlut: { value: 0 }, uStrahl: { value: 0 }, uStrahlFarbe: { value: new THREE.Color(1, 0.72, 0.42) }, uFarbe: { value: 0 }, uSeite: { value: 1 } });

  // ---- Claude 24.12.: „leicht“ für Mittel und Niedrig: Kanten nachträglich glätten (FXAA: Helligkeitssprünge suchen und entlang der Kante mitteln) und Farbabstimmung in EINEM Durchgang.
  // Vorher glättete die Zeichenfläche selbst mit vier Proben je Bildpunkt – auf „Mittel“ ein Drittel der ganzen Bildzeit (Laptop-Chip: 37 statt 25 ms).
  const mLeicht = mat(`
    varying vec2 vUv; uniform sampler2D tBild; uniform vec2 uPx; uniform float uSeite; uniform float uFarbe;
    float hell(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main() {
      vec3 m = texture2D(tBild, vUv).rgb; float lm = hell(m), a = hell(texture2D(tBild, vUv + uPx * vec2(-0.5, -0.5)).rgb), b = hell(texture2D(tBild, vUv + uPx * vec2(0.5, -0.5)).rgb), c = hell(texture2D(tBild, vUv + uPx * vec2(-0.5, 0.5)).rgb), d = hell(texture2D(tBild, vUv + uPx * vec2(0.5, 0.5)).rgb);
      float lo = min(lm, min(min(a, b), min(c, d))), hi = max(lm, max(max(a, b), max(c, d))); vec3 f = m;
      if (hi - lo > max(0.028, hi * 0.085)) {
        vec2 r = vec2(-((a + b) - (c + d)), (a + c) - (b + d));      // quer zum Helligkeitsgefälle = entlang der Kante
        float kl = 1.0 / (min(abs(r.x), abs(r.y)) + max((a + b + c + d) * 0.03125, 0.0078)); r = clamp(r * kl, -6.0, 6.0) * uPx;
        vec3 n = 0.5 * (texture2D(tBild, vUv + r * (1.0 / 3.0 - 0.5)).rgb + texture2D(tBild, vUv + r * (2.0 / 3.0 - 0.5)).rgb), w = n * 0.5 + 0.25 * (texture2D(tBild, vUv - r * 0.5).rgb + texture2D(tBild, vUv + r * 0.5).rgb); float lw = hell(w); f = lw < lo || lw > hi ? n : w; }
      if (uFarbe > 0.0) { vec3 g = clamp(f, 0.0, 1.0); g = mix(g, g * g * (3.0 - 2.0 * g), 0.14); float y = hell(g); g += mix(vec3(-0.012, 0.0, 0.022), vec3(0.022, 0.008, -0.018), smoothstep(0.15, 0.75, y)); vec2 e = (vUv - 0.5) * vec2(mix(1.0, uSeite, 0.5), 1.0); g *= 1.0 - 0.20 * smoothstep(0.30, 0.95, length(e)); f = mix(f, g, uFarbe); }
      gl_FragColor = vec4(f, 1.0); }`, { tBild: { value: null }, uPx: { value: new THREE.Vector2() }, uSeite: { value: 1 }, uFarbe: { value: 1 } });

  const rt = (br, ho, typ = THREE.UnsignedByteType, format = THREE.RGBAFormat) => new THREE.WebGLRenderTarget(Math.max(1, br | 0), Math.max(1, ho | 0), { type: typ, format, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  function freigeben() {
    halb.freigeben();
    for (const z of [ziel, ao, aoTmp, strahl, ...glut]) if (z) { if (z.depthTexture) z.depthTexture.dispose(); z.dispose(); }
    ziel = ao = aoTmp = strahl = null; glut = []; glutAb = []; glutAuf = []; b = h = 0;
  }
  function anlegen(nb, nh) {
    freigeben(); b = nb; h = nh;
    ziel = new THREE.WebGLRenderTarget(b, h, { samples: stufe < 1 ? 0 : 4, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    ziel.texture.colorSpace = THREE.SRGBColorSpace; ziel.texture.internalFormat = "RGBA8"; ziel.isXRRenderTarget = true;   // wie der Bildschirm behandeln (siehe oben)
    ziel.depthTexture = new THREE.DepthTexture(b, h, THREE.UnsignedIntType);   // wird punktweise gelesen (kein Verschleifen über Kanten)
    halb.vorwaermen(ziel, teiler); if (stufe < 1) return;
    if (stufe >= 2) { const t = stufe >= 3 ? 1 : 2; ao = rt(b / t, h / t); aoTmp = rt(b / t, h / t); mAo.defines.PROBEN = stufe >= 3 ? 18 : 10; mAo.needsUpdate = true; }
    for (let i = 0, br = b / 2, ho = h / 2; i < 6 && br > 8 && ho > 8; i++, br /= 2, ho /= 2) glutAb.push(rt(br, ho, THREE.HalfFloatType));
    glutAuf = glutAb.slice(0, -1).map(z => rt(z.width, z.height, THREE.HalfFloatType)); glut = [...glutAb, ...glutAuf];      // bei kleinen Bildern gibt es weniger Stufen – die alte Zählung verrutschte dann (24.12.)
    strahl = rt(b / 4, h / 4);
  }
  const halb = erzeugeHalbbild({ renderer, lauf: (m, nach) => lauf(m, nach), mat }); let teiler = 2;
  function lauf(m, nach) { flaeche.material = m; renderer.setRenderTarget(nach); renderer.render(buehne, auge); }

  beiTageszeit((t) => { const f = new THREE.Color(t.dunst).convertLinearToSRGB(), s = new THREE.Color(t.sonnenFarbe).convertLinearToSRGB(), k = Math.min(1, (t.helle ?? 1) * 1.05); mEnde.uniforms.uNebelFarbe.value.set(f.r, f.g, f.b); mEnde.uniforms.uNebelSonne.value.set(s.r, s.g, s.b).multiplyScalar(k); });
  const groesse = new THREE.Vector2(), sPos = new THREE.Vector3(), blick = new THREE.Vector3();
  let vorn = 0, vornZeit = 0;      // 0…1: ein Tornado ist zu sehen (weich ein und aus)
  let marke = null; const mPos = new THREE.Vector3();      // Zielmarke (Ring, Halbmesser 1,2 × Größe), deren Umgebung nicht flimmert
  let probe = null;   // Prüfhilfe: einzelne Effekte abschalten { ao, glut, strahl, farbe }
  /** Zeichnet das Hauptbild samt Nachbearbeitung auf den Bildschirm. sonne = Richtung zur Sonne (Einheitsvektor). */
  function zeichne(szene, kamera, sonne, strahlKraft = 0.85, tropfen = 0) {
    if (!stufe) { renderer.render(szene, kamera); return; }
    renderer.getDrawingBufferSize(groesse);
    if (groesse.x !== b || groesse.y !== h) anlegen(groesse.x, groesse.y);
    const an = { ao: 1, glut: 1, strahl: 1, farbe: 1, ...(probe || {}) };
    renderer.info.autoReset = false; renderer.info.reset();                              // Zähler (Dreiecke, Aufrufe) über alle Durchgänge
    const tornado = an.halb !== 0 && halb.zeichne(szene, kamera, ziel, teiler), jetzt = performance.now(); vorn += ((tornado ? 1 : 0) - vorn) * Math.min(1, (jetzt - vornZeit) / 600); if (vorn < 0.004) vorn = 0; vornZeit = jetzt;
    if (!tornado) { renderer.setRenderTarget(ziel); renderer.render(szene, kamera); }
    const autoAlt = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    if (stufe < 1) { const u = mLeicht.uniforms; u.tBild.value = ziel.texture; u.uPx.value.set(1 / b, 1 / h); u.uSeite.value = b / h; u.uFarbe.value = an.farbe; lauf(mLeicht, null); renderer.shadowMap.autoUpdate = autoAlt; renderer.info.autoReset = true; return; }
    const nf = [kamera.near, kamera.far], e = mEnde.uniforms;
    e.tBild.value = ziel.texture; e.uSeite.value = b / h; e.tTiefe.value = ziel.depthTexture; e.uKam.value.copy(kamera.position); e.uWelt.value.multiplyMatrices(kamera.matrixWorld, kamera.projectionMatrixInverse);
    if (ao && an.ao) {
      const u = mAo.uniforms; u.tTiefe.value = ziel.depthTexture; u.uNahFern.value.set(...nf); u.uPx.value.set(1 / ao.width, 1 / ao.height); u.uTx.value.set(1 / b, 1 / h);
      const t = Math.tan(kamera.fov * Math.PI / 360) / kamera.zoom; u.uTan.value.set(t * kamera.aspect, t); lauf(mAo, ao);
      const g = mAoGlatt.uniforms; g.tTiefe.value = ziel.depthTexture; g.uNahFern.value.set(...nf);
      g.tBild.value = ao.texture; g.uSchritt.value.set(1 / ao.width, 0); lauf(mAoGlatt, aoTmp);
      g.tBild.value = aoTmp.texture; g.uSchritt.value.set(0, 1 / ao.height); lauf(mAoGlatt, ao);
      e.tAo.value = ao.texture; e.uAo.value = 0.85 * an.ao;
    } else e.uAo.value = 0;
    if (an.glut && glutAb.length) {
      const n = glutAb.length, ab = i => glutAb[i], auf = i => glutAuf[i];
      mHell.uniforms.tBild.value = ziel.texture; mHell.uniforms.uPx.value.set(0.5 / b, 0.5 / h); lauf(mHell, ab(0));
      for (let i = 1; i < n; i++) { mAb.uniforms.tBild.value = ab(i - 1).texture; mAb.uniforms.uPx.value.set(1 / ab(i - 1).width, 1 / ab(i - 1).height); lauf(mAb, ab(i)); }
      let letzt = ab(n - 1);
      for (let i = n - 2; i >= 0; i--) { const u = mAuf.uniforms; u.tBild.value = letzt.texture; u.tFein.value = ab(i).texture; u.uPx.value.set(1 / letzt.width, 1 / letzt.height); lauf(mAuf, auf(i)); letzt = auf(i); }
      e.tGlut.value = letzt.texture; e.uGlut.value = 0.5 * an.glut;
    } else e.uGlut.value = 0;
    e.uStrahl.value = 0;
    if (sonne && an.strahl) {
      kamera.getWorldDirection(blick); const vorn = blick.dot(sonne);
      if (vorn > 0.12) {
        sPos.copy(sonne).multiplyScalar(1000).add(kamera.position).project(kamera); const u = mStrahl.uniforms, sx = sPos.x * 0.5 + 0.5, sy = sPos.y * 0.5 + 0.5;
        const rand = Math.max(Math.abs(sPos.x), Math.abs(sPos.y)), kraft = THREE.MathUtils.smoothstep(vorn, 0.12, 0.5) * (1 - THREE.MathUtils.smoothstep(rand, 1.1, 2.0));
        if (kraft > 0.01) { u.tTiefe.value = ziel.depthTexture; u.uSonne.value.set(sx, sy); u.uAn.value = kraft; u.uSeite.value = b / h; lauf(mStrahl, strahl); e.tStrahl.value = strahl.texture; e.uStrahl.value = strahlKraft * an.strahl; }
      }
    }
    e.uMarke.value.w = 0; if (marke && marke.visible) { mPos.copy(marke.position).applyMatrix4(kamera.matrixWorldInverse); const tief = -mPos.z; if (tief > kamera.near) { mPos.applyMatrix4(kamera.projectionMatrix); e.uMarke.value.set(mPos.x * 0.5 + 0.5, mPos.y * 0.5 + 0.5, 0.6 * marke.scale.x * kamera.projectionMatrix.elements[5] / tief, 1); } }
    e.uVorn.value = vorn; e.uNahFern.value.set(...nf); e.uFarbe.value = an.farbe; e.uZeig.value = an.zeig || 0; e.uZeit.value = (performance.now() / 1000) % 1000; e.uTropfen.value = an.tropfen ?? tropfen;
    lauf(mEnde, null);
    renderer.shadowMap.autoUpdate = autoAlt; renderer.info.autoReset = true;
  }
  return {
    /** 0 = aus (direkt auf den Schirm), 0,5 = nur Kantenglättung + Farbe (Mittel, Niedrig), 1 = Leuchten + Farbe, 2 = dazu Kontaktschatten, 3 = Kontaktschatten in voller Auflösung */
    setzeTeiler: (x) => { teiler = x; }, halb,
    setzeStufe(n) { if (n === stufe) return; stufe = n; freigeben(); },
    stufe: () => stufe, zeichne, freigeben, setzeProbe: (p) => { probe = p; }, setzeMarke: (m) => { marke = m; },
    strahlFarbe: mEnde.uniforms.uStrahlFarbe.value,
  };
}
