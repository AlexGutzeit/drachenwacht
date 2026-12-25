// halbbild.js – große weiche Dinge (Tornados, ihre Wolken und Schauer, der Aufprall) in kleinerer Auflösung zeichnen (Claude 25.12.2026, Leistung für Mittel und Niedrig; reine Zeichnung).
// Ab „Hoch“ derselbe Weg in voller Auflösung (25.12., Alex: „der Drache verschwindet gefühlt schon hinter dem Tornado, wenn ich optisch noch gar nicht ganz ran geflogen bin“): Vorher
// entschied die unsichtbare Hülle des Tornados (bis 6× so breit wie der Rüssel) – wer sie berührte, wurde vom ganzen Tornado übermalt, auch von dem, was noch hinter ihm lag.
// Ablauf (nachbild.js, nur wenn ein Tornado zu sehen ist): 1. Szene ohne sie und ohne Strahlen/Funken · 2. Entfernung je Bildpunkt klein festhalten · 3. die weichen Dinge klein zeichnen; ihre
// Schattierer hören an dieser Entfernung auf (halbeTiefe) · 4. vergrößert darüberlegen · 5. Strahlen, Funken und Dampf in voller Auflösung obenauf.
import * as THREE from "three";

export const HALB = { uTL: { value: null }, uTPx: { value: new THREE.Vector2(1, 1) }, uTAn: { value: 0 } };
/** GLSL: szeneWeit(d) = Entfernung bis zur Szene entlang des Sehstrahls d; verdeckt() = steht etwas davor? Außerhalb des Halbbilds wirkungslos. */
export const HALB_GLSL = `uniform highp sampler2D uTL; uniform vec2 uTPx; uniform float uTAn;
  float szeneWeit(vec3 d) { return uTAn > 0.5 ? texture2D(uTL, gl_FragCoord.xy * uTPx).r / max(-dot(d, vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])), 0.02) : 1e9; }
  bool verdeckt() { return uTAn > 0.5 && 1.0 / gl_FragCoord.w > texture2D(uTL, gl_FragCoord.xy * uTPx).r * 1.002 + 0.05; }`;

const gruppen = new Set();
/** Gruppe anmelden, deren sichtbare Kinder klein gezeichnet werden dürfen */
export const meldeHalbbild = (g) => { gruppen.add(g); };

const inSzene = (o, szene) => { for (let q = o; q; q = q.parent) { if (!q.visible) return false; if (q === szene) return true; } return false; };
const EBENE = 9;      // auf dieser Ebene sieht die Spielkamera nichts

export function erzeugeHalbbild({ renderer, lauf, mat }) {
  const weich = new THREE.Scene(), oben = new THREE.Scene();      // echte Szenen: nur dort beachtet three den Dunst – sonst gälten alle Schattierer als neu und würden beim ersten Tornado übersetzt
  weich.matrixWorldAutoUpdate = oben.matrixWorldAutoUpdate = false;
  const mTiefe = mat(`varying vec2 vUv; uniform highp sampler2D tTiefe; uniform vec2 uNahFern; void main() { float z = texture2D(tTiefe, vUv).r; gl_FragColor = vec4(uNahFern.x * uNahFern.y / (uNahFern.y - z * (uNahFern.y - uNahFern.x)), 0.0, 0.0, 1.0); }`, { tTiefe: { value: null }, uNahFern: { value: new THREE.Vector2() } });
  // Vergrößern mit Rücksicht auf die Entfernung: Von den vier kleinen Bildpunkten ringsum zählt, wer gleich weit weg ist – sonst bekamen Dächer und Mauern vor dem Dampf Treppenstufen
  const mDrauf = mat(`varying vec2 vUv; uniform sampler2D tBild; uniform highp sampler2D tKlein; uniform highp sampler2D tVoll; uniform vec2 uGr;
    void main() { float z = texture2D(tVoll, vUv).r; vec2 p = vUv * uGr - 0.5, i = floor(p), f = p - i; vec4 s = vec4(0.0); float g = 0.0;
      for (int k = 0; k < 4; k++) { vec2 o = vec2(k == 1 || k == 3 ? 1.0 : 0.0, k > 1 ? 1.0 : 0.0), u = (i + o + 0.5) / uGr; float zk = texture2D(tKlein, u).r, w = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) + 0.02; w /= 0.02 + abs(zk - z) / (0.02 * z + 0.5); s += texture2D(tBild, u) * w; g += w; }
      gl_FragColor = s / g; if (gl_FragColor.a < 0.004 && gl_FragColor.r < 0.004) discard; }`, { tBild: { value: null }, tKlein: { value: null }, tVoll: { value: null }, uGr: { value: new THREE.Vector2() } });
  Object.assign(mDrauf, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
  let klein = null, tiefe = null, voll = null, lichter = [], obenauf = [], fuer = null, zuletzt = -1e9;
  function freigeben() { for (const z of [klein, tiefe, voll]) if (z) z.dispose(); klein = tiefe = voll = null; }
  function sammle(szene) {
    lichter = []; obenauf = []; const eigen = new Set(); for (const g of gruppen) g.traverse(o => eigen.add(o));
    szene.traverse(o => { if (o.isLight) lichter.push(o); else if (o.renderOrder > 12 && o.material && !Array.isArray(o.material) && (o.material.isShaderMaterial || o.material.isMeshBasicMaterial || o.material.isPointsMaterial) && !o.material.lights && o.layers.mask === 1 && !eigen.has(o)) obenauf.push(o); });
    fuer = szene; zuletzt = performance.now();
  }
  function bereit(ziel, teiler) {
    const b = Math.max(1, Math.round(ziel.width / teiler)), h = Math.max(1, Math.round(ziel.height / teiler));
    if (!klein || klein.width !== b || klein.height !== h || voll.width !== ziel.width || voll.height !== ziel.height) { freigeben();
      klein = new THREE.WebGLRenderTarget(b, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); klein.texture.colorSpace = THREE.SRGBColorSpace; klein.texture.internalFormat = "RGBA8"; klein.isXRRenderTarget = true;      // dieselben Schattierer wie im Hauptbild (sonst übersetzte der erste Tornado neu)
      tiefe = new THREE.WebGLRenderTarget(b, h, { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      voll = teiler === 1 ? tiefe : new THREE.WebGLRenderTarget(ziel.width, ziel.height, { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      const u = mDrauf.uniforms; u.tBild.value = klein.texture; u.tKlein.value = tiefe.texture; u.tVoll.value = voll.texture; u.uGr.value.set(b, h); }
  }
  /** Beim Anlegen der Bildpuffer (Laden, Stufenwechsel): Puffer anlegen und die beiden Hilfsschattierer übersetzen, damit der erste Tornado nicht stockt */
  function vorwaermen(ziel, teiler) { bereit(ziel, teiler); mTiefe.uniforms.tTiefe.value = ziel.depthTexture; lauf(mTiefe, tiefe); lauf(mDrauf, ziel); }
  /** Zeichnet die Szene mit weichen Dingen im Kleinen nach ziel. false = nichts Weiches zu sehen, bitte normal zeichnen. */
  function zeichne(szene, kamera, ziel, teiler) {
    const da = []; for (const g of gruppen) { let q = g; while (q.parent) q = q.parent; if (q !== szene) { gruppen.delete(g); continue; } if (inSzene(g, szene)) da.push(g); } if (!da.length) return false;      // vergangene Tornados vergessen
    bereit(ziel, teiler); const b = klein.width, h = klein.height;
    if (fuer !== szene || performance.now() - zuletzt > 1500) sammle(szene);
    const alle = []; for (const g of da) g.traverse(o => { if (o.isMesh) alle.push(o); }); const zu = [...alle, ...obenauf], masken = zu.map(o => o.layers.mask); for (const o of zu) o.layers.set(EBENE);
    renderer.setRenderTarget(ziel); renderer.render(szene, kamera); zu.forEach((o, i) => { o.layers.mask = masken[i]; });
    const auto = renderer.autoClear, schatten = renderer.shadowMap.autoUpdate, ca = renderer.getClearAlpha(); renderer.shadowMap.autoUpdate = false;
    mTiefe.uniforms.tTiefe.value = ziel.depthTexture; mTiefe.uniforms.uNahFern.value.set(kamera.near, kamera.far); lauf(mTiefe, tiefe); if (voll !== tiefe) lauf(mTiefe, voll);
    HALB.uTL.value = tiefe.texture; HALB.uTPx.value.set(1 / b, 1 / h); HALB.uTAn.value = 1; weich.children = [...lichter, ...da]; weich.fog = oben.fog = szene.fog;
    renderer.setRenderTarget(klein); renderer.setClearAlpha(0); renderer.clear(); renderer.autoClear = false; renderer.render(weich, kamera); HALB.uTAn.value = 0;
    lauf(mDrauf, ziel);
    if (obenauf.length) { oben.children = [...lichter, ...obenauf.filter(o => inSzene(o, szene))]; renderer.setRenderTarget(ziel); renderer.render(oben, kamera); }
    weich.children = []; oben.children = []; renderer.autoClear = auto; renderer.setClearAlpha(ca); renderer.shadowMap.autoUpdate = schatten; return true;
  }
  return { zeichne, vorwaermen, freigeben, info: () => ({ breite: klein ? klein.width : 0, obenauf: obenauf.length }) };
}
