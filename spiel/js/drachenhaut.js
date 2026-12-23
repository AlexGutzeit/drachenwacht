// drachenhaut.js – Haut der Drachen (Claude 22./23.12.2026, Grafikpaket 2; reine Zeichnung): Schuppenrelief, Flughaut, durch die die
// Sonne scheint, Glanzkante im Gegenlicht, nass bzw. rußig je nach Kampf, Glut/Schimmer im offenen Maul.
// Das Modell hat nur eine Farbtextur; was Schuppe und was Flughaut/Bauch ist, verrät die Farbsättigung (Schuppen türkis bzw. rot, Haut fast grau).

import * as THREE from "three";
import { LICHT, beiTageszeit } from "./tageszeit.js";

const SONNE = { value: new THREE.Vector3(1, 0.7, 0.45) };
beiTageszeit((t) => { const c = new THREE.Color(t.sonnenFarbe); SONNE.value.set(c.r, c.g, c.b).multiplyScalar(t.sonnenKraft); });

/** Schattierer-Zusatz in ein Drachen-Material hängen; gibt die Regler { uNass, uRuss } zurück. */
export function bekleideHaut(material, art) {
  const U = { uNass: { value: 0 }, uRuss: { value: 0 }, uSonneHaut: LICHT.uSonne, uSonnenLicht: SONNE };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vHaut;\nvoid main() {\n  vHaut = position;");
    s.fragmentShader = s.fragmentShader
      .replace("void main() {", `varying vec3 vHaut; uniform float uNass; uniform float uRuss; uniform vec3 uSonneHaut; uniform vec3 uSonnenLicht;
float hHaut(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rHaut(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hHaut(i), hHaut(i + vec2(1, 0)), f.x), mix(hHaut(i + vec2(0, 1)), hHaut(i + vec2(1, 1)), f.x), f.y); }
// Schuppen: versetzte Reihen, jede überlappt die nächste (Höhe 0…1; hinten hoch, am Rand steil abfallend)
float schuppe(vec2 p) { p.x += 0.5 * mod(floor(p.y), 2.0); vec2 f = fract(p) - vec2(0.5, 0.0); float d = length(f * vec2(1.0, 0.82)); float a = smoothstep(0.62, 0.42, d) * (1.0 - f.y * 0.75);
  vec2 g = f - vec2(f.x > 0.0 ? 0.5 : -0.5, 1.0); float b = smoothstep(0.62, 0.42, length(g * vec2(1.0, 0.82))) * 0.35; return max(a, b); }
float gHaut = 0.0; float gHoehe = 0.0;
void main() {`)
      .replace("#include <map_fragment>", `#include <map_fragment>
  { float hell = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), dunkel = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    gHaut = (1.0 - smoothstep(0.30, 0.62, (hell - dunkel) / max(hell, 0.02))) * smoothstep(0.10, 0.30, hell);        // 1 = Flughaut/Bauch, 0 = Schuppen
    float nah = 1.0 - smoothstep(0.35, 1.4, max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 150.0);                       // fern kein Muster (flimmert sonst)
    float s = schuppe(vMapUv * vec2(150.0, 150.0)), ader = rHaut(vMapUv * vec2(46.0, 160.0)) * 0.6 + rHaut(vMapUv * 260.0) * 0.4;
    gHoehe = mix(s, ader * 0.5, gHaut) * nah;
    diffuseColor.rgb *= mix(1.0, mix(0.62 + 0.62 * s, 0.86 + 0.26 * ader, gHaut), nah);
    diffuseColor.rgb *= 0.86 + 0.28 * rHaut(vMapUv * 17.0);                                                          // große Farbflecken – kein Plastik
    float fleck = rHaut(vMapUv * 21.0) * 0.65 + rHaut(vMapUv * 64.0) * 0.35;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.015, 0.013), uRuss * smoothstep(0.62 - 0.42 * uRuss, 0.80 - 0.30 * uRuss, fleck) * 0.88);
    diffuseColor.rgb *= 1.0 - 0.38 * uNass; }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(gHoehe), hy = dFdy(gHoehe); vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1) * faceDirection;
    vec3 grad = sign(det) * (hx * r1 + hy * r2) * mix(0.055, 0.025, gHaut); normal = normalize(abs(det) * normal - grad); }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
  roughnessFactor = mix(mix(0.42, 0.66, gHaut) + 0.18 * (1.0 - gHoehe), 0.12, uNass * 0.85); roughnessFactor = mix(roughnessFactor, 0.95, uRuss * 0.6 * (1.0 - uNass));`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  { vec3 L = normalize((viewMatrix * vec4(uSonneHaut, 0.0)).xyz), V = normalize(vViewPosition);
    float hinten = max(dot(-normal, L), 0.0), durch = pow(max(dot(-V, L), 0.0), 3.0);                                        // Sonne scheint durch die Flughaut
    totalEmissiveRadiance += diffuseColor.rgb * uSonnenLicht * gHaut * (hinten * 0.20 + durch * 0.55) * (1.0 - 0.7 * uRuss) * ${art === "feuer" ? "vec3(1.0, 0.52, 0.26)" : "vec3(0.62, 1.0, 0.86)"};
    float kante = pow(1.0 - max(dot(normal, V), 0.0), 3.5); totalEmissiveRadiance += uSonnenLicht * kante * (0.020 + 0.075 * durch + 0.05 * uNass); }`);
  };
  material.customProgramCacheKey = () => "haut-" + art;
  return U;
}

/** Glut (Feuer) bzw. blauer Schimmer (Wasser) im Maul: eine weiche Scheibe am Maul-Anker. */
let scheinTex = null;
export function baueMaulschein(art) {
  // Nicht auf dem Server/in Messungen: three legt beim allerersten Sprite eine gemeinsame Geometrie an und zieht dafür Zufallszahlen –
  // das verschöbe die Zufallsfolge des Spiels (Fingerabdruck!); bisher war der erste Sprite der Feuerball am Katapult.
  if (typeof process !== "undefined" && process.versions && process.versions.node) return null;
  if (typeof document === "undefined" || !document.createElement("canvas").getContext) return null;
  if (!scheinTex) { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); if (!g || !g.createRadialGradient) return null; const v = g.createRadialGradient(32, 32, 0, 32, 32, 32); v.addColorStop(0, "rgba(255,255,255,1)"); v.addColorStop(0.25, "rgba(255,255,255,0.55)"); v.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = v; g.fillRect(0, 0, 64, 64); scheinTex = new THREE.CanvasTexture(c); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: scheinTex, color: art === "feuer" ? 0xff7a26 : 0x4fc4ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false }));
  s.visible = false; return s;
}

/** Zustand der Haut aus dem Spiel ablesen (nur lesen): Wasserdrachen verrußen durch Feuertreffer, Feuerdrachen werden nass; wer durchs Wasser streift, glänzt. */
export function aktualisiereHaut(dt, drachen, ueberWasser) {
  for (const d of drachen) {
    const h = d.modell && d.modell.haut; if (!h) continue;
    const schaden = Math.min(1, Math.max(0, 1 - (d.gesundheit ?? 100) / 100)), p = d.gruppe.position;
    const taucht = p.y < 3.4 && ueberWasser(p.x, p.z) ? 1 : 0;
    const nass = Math.max(taucht, d.art === "feuer" ? schaden * 0.8 : 0), russ = d.art === "wasser" ? schaden * 0.9 : schaden * 0.15;
    h.nass += (nass - h.nass) * Math.min(1, dt * (nass > h.nass ? 2.5 : 0.10)); h.russ += (russ - h.russ) * Math.min(1, dt * (russ > h.russ ? 2.5 : 0.5));      // trocknet langsam
    for (const u of h.regler) { u.uNass.value = h.nass; u.uRuss.value = h.russ; }
  }
}
