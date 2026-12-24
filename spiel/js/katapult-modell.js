// katapult-modell.js – Aussehen des Katapults der Feuerseite und des Feuerballs (Logik: katapult.js).
// baueKatapult() → { gruppe, setzeBereit(bereit, ladung0bis1), setzeArm(0..1), ballWeltPosition(out), aktualisiere(dt) }
//   Gruppe: Ursprung am Boden, Wurfrichtung = lokal +Z (die Logik dreht die Gruppe zum Ziel).
//   setzeArm(0) = gespannt (Schale unten hinten), setzeArm(1) = ausgeschlagen (Schale oben vorn).
// baueFeuerball(radius, {schweif}) → { gruppe, aktualisiere(dt) } – Lavabrocken mit glühenden Rissen; Position setzt die Logik
//   (VOR aktualisiere). schweif: true = fliegender Ball mit Flammenschweif (Meteor), der aus der Positionsgeschichte
//   entsteht und sich zur Kamera dreht.

import * as THREE from "three";

const HOLZ = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.9, flatShading: true });
const HOLZ_DUNKEL = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.95, flatShading: true });
const EISEN = new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.6, metalness: 0.5, flatShading: true });
const STEIN = new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 1, flatShading: true });

function balken(l, b = 0.45, h = 0.45, mat = HOLZ) { const m = new THREE.Mesh(new THREE.BoxGeometry(b, h, l), mat); m.castShadow = m.receiveShadow = true; return m; }

export function baueKatapult() {
  const gruppe = new THREE.Group();
  // ---- Fahrgestell: zwei Längsbalken, Querbalken, vier Räder
  for (const x of [-1.6, 1.6]) { const b = balken(7.5, 0.55, 0.55); b.position.set(x, 1.0, 0); gruppe.add(b); }
  for (const z of [-3.2, 0, 3.2]) { const b = balken(3.8, 0.5, 0.5); b.rotation.y = Math.PI / 2; b.position.set(0, 1.0, z); gruppe.add(b); }
  const radGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.35, 10);
  radGeo.rotateZ(Math.PI / 2);
  for (const x of [-2.0, 2.0]) for (const z of [-2.6, 2.6]) {
    const r = new THREE.Mesh(radGeo, HOLZ_DUNKEL); r.position.set(x, 1.0, z); r.castShadow = true; gruppe.add(r);
    const nabe = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.5, 8).rotateZ(Math.PI / 2), EISEN);
    nabe.position.set(x, 1.0, z); gruppe.add(nabe);
  }
  // ---- A-Böcke (Achslager) links/rechts, schräg verstrebt
  for (const x of [-1.6, 1.6]) {
    for (const s of [-1, 1]) {
      const st = balken(4.6, 0.4, 0.4); st.rotation.x = Math.PI / 2 - s * 0.38; st.position.set(x, 3.2, s * 0.85); gruppe.add(st);
    }
  }
  const achse = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 3.9, 8).rotateZ(Math.PI / 2), EISEN);
  achse.position.set(0, 5.2, 0); gruppe.add(achse);
  // vorderer Querbalken – vor dem Schwenkbereich des Gegengewichts (Radius 3,4 m; stand bis 24.12. mitten im Stein)
  const anschlag = balken(3.6, 0.5, 0.5); anschlag.rotation.y = Math.PI / 2; anschlag.position.set(0, 5.6, 3.65); gruppe.add(anschlag);
  for (const x of [-1.6, 1.6]) { const p = balken(4.4, 0.4, 0.4); p.rotation.x = Math.PI / 2; p.position.set(x, 3.4, 3.65); gruppe.add(p); }

  // ---- Wurfarm (dreht um die Achse), Schale am langen Ende, Gegengewicht am kurzen
  const arm = new THREE.Group(); arm.position.set(0, 5.2, 0); gruppe.add(arm);
  const armBalken = balken(8.5, 0.5, 0.5); armBalken.position.set(0, 0, -2.2); arm.add(armBalken);
  const schale = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.7, 0.6, 10, 1, true), HOLZ_DUNKEL);
  schale.material = HOLZ_DUNKEL.clone(); schale.material.side = THREE.DoubleSide;
  schale.position.set(0, 0.45, -6.2); arm.add(schale);
  const boden = new THREE.Mesh(new THREE.CircleGeometry(0.7, 10).rotateX(-Math.PI / 2), HOLZ_DUNKEL); boden.position.set(0, 0.16, -6.2); arm.add(boden);
  const gewicht = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.8, 1.6), STEIN); gewicht.position.set(0, -1.0, 2.0); gewicht.castShadow = true; arm.add(gewicht);
  for (const x of [-0.6, 0.6]) { const k = balken(1.4, 0.15, 0.15, EISEN); k.rotation.x = Math.PI / 2; k.position.set(x, -0.3, 2.0); arm.add(k); }

  // ---- geladener Feuerball in der Schale
  const ladung = baueFeuerball(1.6);
  ladung.gruppe.position.set(0, 1.2, -6.2);
  arm.add(ladung.gruppe);

  // Winkel: gespannt = Schale unten hinten (Arm nach hinten geneigt), ausgeschlagen = steil nach vorn/oben
  const GESPANNT = -0.42, AUS = 1.75;
  let armWert = 0;
  function setzeArm(t) { armWert = Math.max(0, Math.min(1, t)); arm.rotation.x = GESPANNT + (AUS - GESPANNT) * armWert; }
  setzeArm(0);

  let bereit = true, ladungWert = 1;
  function setzeBereit(b, ladung0bis1 = b ? 1 : 0) {
    bereit = b; ladungWert = ladung0bis1;
    // Ball wächst beim Nachladen in die Schale, glüht erst, wenn bereit
    ladung.gruppe.visible = ladungWert > 0.05;
    ladung.gruppe.scale.setScalar(0.4 + 0.6 * ladungWert);
    ladung.setzeGlut(b ? 1 : 0.25 * ladungWert);
  }
  setzeBereit(true);

  const _v = new THREE.Vector3();
  function ballWeltPosition(out = new THREE.Vector3()) { ladung.gruppe.updateWorldMatrix(true, false); return ladung.gruppe.getWorldPosition(out); }

  function aktualisiere(dt) { ladung.aktualisiere(dt); }
  return { gruppe, setzeBereit, setzeArm, ballWeltPosition, aktualisiere, istBereit: () => bereit };
}

// Feuerball: Lavabrocken mit glühenden Rissen und schwachem Glutschein; lebt über aktualisiere(dt)
// Glutschein als Sprite (radialer Verlauf weiß-gelb → orange → durchsichtig)
let SCHEIN_TEXTUR = null;
function scheinTextur() {
  if (SCHEIN_TEXTUR) return SCHEIN_TEXTUR;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  v.addColorStop(0, "rgba(255,250,225,1)"); v.addColorStop(0.18, "rgba(255,220,120,0.95)");
  v.addColorStop(0.45, "rgba(255,120,30,0.55)"); v.addColorStop(1, "rgba(200,40,0,0)");
  g.fillStyle = v; g.fillRect(0, 0, 128, 128);
  SCHEIN_TEXTUR = new THREE.CanvasTexture(c); SCHEIN_TEXTUR.colorSpace = THREE.SRGBColorSpace;
  return SCHEIN_TEXTUR;
}

// Flammenschweif: Band entlang der letzten Positionen, im Vertex-Shader zur Kamera gedreht, nach hinten schmaler
const SCHWEIF_PUNKTE = 64, SCHWEIF_DAUER = 0.24;   // s Geschichte (bei ~130 m/s ≈ 30 m)
const SCHWEIF_VERTEX = `
attribute vec3 aRichtung;
attribute float aSeite;
attribute float aU;
uniform float uBreite;
varying float vU;
varying float vS;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 t = normalize(mat3(modelMatrix) * aRichtung);
  vec3 s = normalize(cross(t, normalize(cameraPosition - w.xyz)));
  w.xyz += s * aSeite * uBreite * mix(1.0, 0.12, aU);
  vU = aU; vS = aSeite;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SCHWEIF_FRAGMENT = `
uniform float uZeit;
varying float vU;
varying float vS;
float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  // Flammenschweif hinter dem brennenden Brocken (kein glattes Band, keine einzelnen Flämmchen): verwirbelte Zungen, die
  // der Fahrtwind nach hinten trägt. Vorn dicht und hell, nach hinten reißt die Flamme in einzelne Fetzen und glüht
  // dunkel aus – dort übernimmt der Rauch (Partikel).
  float mitte = 1.0 - abs(vS);
  vec2 p = vec2(vU * 26.0 - uZeit * 9.0, vS * (1.7 - vU));            // längs (läuft nach hinten) und quer, etwa in Metern
  p.y += (sRausch(vec2(p.x * 0.33, uZeit * 1.3)) - 0.5) * 1.2;       // die Zungen schlängeln sich
  float n = sRausch(p * vec2(0.55, 1.5)) * 0.55 + sRausch(p * vec2(1.3, 3.1) + 5.0) * 0.3 + sRausch(p * vec2(2.9, 6.0) + 9.0) * 0.15;
  float dichte = mitte * (1.25 - 1.1 * vU) + (n - 0.5) * (0.55 + 0.9 * vU);
  float a = smoothstep(0.18, 0.78, dichte);
  a *= 0.7 + 0.5 * sRausch(p * vec2(4.5, 9.0) + 2.0);                 // feine Schlieren
  a *= smoothstep(0.0, 0.05, vU) * (1.0 - smoothstep(0.55, 1.0, vU));
  float hitze = dichte * (1.0 - 0.75 * vU);
  vec3 farbe = mix(vec3(0.85, 0.14, 0.02), vec3(1.0, 0.46, 0.07), smoothstep(0.2, 0.6, hitze));
  farbe = mix(farbe, vec3(1.0, 0.86, 0.52), smoothstep(0.8, 1.2, hitze));
  gl_FragColor = vec4(farbe, clamp(a * 0.78, 0.0, 1.0));
}`;

// Flammen direkt am Brocken: eine zur Kamera gedrehte Fläche um den Ball. Von der Seite gesehen sitzen sie vorn eng an
// und werden nach hinten ausgezogen, von vorn gesehen züngeln sie rundum. Der Brocken selbst verdeckt die Mitte.
const KORONA_VERTEX = `
uniform float uGroesse;
uniform vec3 uFlug;
varying vec2 vP;
varying vec2 vD;
void main() {
  vec4 mitte = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vD = (viewMatrix * vec4(uFlug, 0.0)).xy;                  // Flugrichtung im Blickraum (Länge 1 = quer zum Blick)
  vP = position.xy;
  mitte.xy += (position.xy - vD * 0.4) * uGroesse;           // Fläche nach hinten versetzt: dort brauchen die Flammen Platz
  gl_Position = projectionMatrix * mitte;
}`;
const KORONA_FRAGMENT = `
uniform float uZeit;
varying vec2 vP;
varying vec2 vD;
float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 c = vP - vD * 0.4;                                   // Ort relativ zum Brocken (Einheit: uGroesse; Brocken ≈ 0,3)
  float seit = length(vD);
  vec2 dn = seit > 0.001 ? vD / seit : vec2(0.0, 1.0);
  float laengs = dot(c, dn), quer = dot(c, vec2(-dn.y, dn.x));
  // Form: vorn vom Fahrtwind an den Brocken gedrückt, hinten lang ausgezogen und schmaler
  float l = laengs > 0.0 ? laengs * (1.0 + 0.9 * seit) : laengs / (1.0 + 1.25 * seit);
  float r = length(vec2(l, quer * (1.0 + 0.7 * seit * smoothstep(0.0, 0.9, -laengs))));
  // Rauschen: von der Seite strömt es nach hinten, von vorn züngelt es nach außen
  float nSeite = sRausch(c * 4.2 + dn * uZeit * 5.5) * 0.6 + sRausch(c * 9.5 + dn * uZeit * 10.0 + 7.0) * 0.4;
  vec2 rund = c / max(length(c), 1.0e-3);
  float nVorn = sRausch(rund * 2.3 + (length(c) * 5.0 - uZeit * 3.5)) * 0.6 + sRausch(rund * 5.1 + (length(c) * 9.0 - uZeit * 6.0) + 3.0) * 0.4;
  float n = mix(nVorn, nSeite, smoothstep(0.15, 0.6, seit));
  float staerke = 1.0 - smoothstep(0.2, 0.5, r + 0.3 * (0.5 - n));
  staerke *= 0.5 + 1.0 * n;
  // weicher Rand ohne dunklen Saum: nach außen wird die Flamme dünner, nicht dunkler; dazu feine Schlieren
  float a = smoothstep(0.04, 0.72, staerke) * (0.72 + 0.45 * sRausch(c * 17.0 + dn * uZeit * 14.0 + 11.0));
  vec3 farbe = mix(vec3(0.95, 0.24, 0.03), vec3(1.0, 0.50, 0.08), smoothstep(0.2, 0.6, staerke));
  farbe = mix(farbe, vec3(1.0, 0.86, 0.52), smoothstep(0.75, 1.2, staerke));
  gl_FragColor = vec4(farbe, clamp(a * 0.8, 0.0, 1.0));
}`;

function baueSchweif(radius) {
  const n = SCHWEIF_PUNKTE, geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 2 * 3), richt = new Float32Array(n * 2 * 3), seite = new Float32Array(n * 2), u = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { seite[i * 2] = -1; seite[i * 2 + 1] = 1; }
  const index = [];
  for (let i = 0; i < n - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(index);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aRichtung", new THREE.BufferAttribute(richt, 3));
  geo.setAttribute("aSeite", new THREE.BufferAttribute(seite, 1));
  geo.setAttribute("aU", new THREE.BufferAttribute(u, 1));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({ vertexShader: SCHWEIF_VERTEX, fragmentShader: SCHWEIF_FRAGMENT,
    uniforms: { uBreite: { value: radius * 1.5 }, uZeit: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const geschichte = [];   // {x, y, z, t} in Weltkoordinaten (Gruppe hängt direkt an der Szene)
  let zeit = 0;
  // Punkte relativ zur aktuellen Gruppenposition eintragen (das Band ist ein Kind der Gruppe)
  function aktualisiere(dt, gp) {
    zeit += dt; mat.uniforms.uZeit.value = zeit;
    geschichte.unshift({ x: gp.x, y: gp.y, z: gp.z, t: zeit });
    while (geschichte.length > n || (geschichte.length > 2 && zeit - geschichte[geschichte.length - 1].t > SCHWEIF_DAUER)) geschichte.pop();
    const m = geschichte.length;
    if (m < 2) { geo.setDrawRange(0, 0); return; }
    for (let i = 0; i < m; i++) {
      const p = geschichte[i], q = geschichte[Math.min(m - 1, i + 1)], r = geschichte[Math.max(0, i - 1)];
      const dx = r.x - q.x, dy = r.y - q.y, dz = r.z - q.z;
      const uu = Math.min(1, (zeit - p.t) / SCHWEIF_DAUER);
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k;
        pos[j * 3] = p.x - gp.x; pos[j * 3 + 1] = p.y - gp.y; pos[j * 3 + 2] = p.z - gp.z;
        richt[j * 3] = dx || 0.001; richt[j * 3 + 1] = dy; richt[j * 3 + 2] = dz;
        u[j] = uu;
      }
    }
    for (const name of ["position", "aRichtung", "aU"]) geo.attributes[name].needsUpdate = true;
    geo.setDrawRange(0, (m - 1) * 6);
  }
  return { mesh, aktualisiere };
}

/** Zeichen-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (wie welt.js nurOptik): three vergibt jedem
 *  Objekt eine Kennung per Math.random – der Ball entsteht mitten im Spiel, zusätzliche Objekte verschöben sonst die
 *  Zahlenfolge der Runde. */
function ohneSpielZufall(fn) {
  const alt = Math.random; let z = 918273;
  Math.random = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296;
  try { return fn(); } finally { Math.random = alt; }
}

// Lavabrocken (Claude 20.12.2026, Alex: „zu clean orange leuchtend“ – passend zum Lavastrom): klumpiger Fels mit dunkler
// Kruste aus Schollen, in den Rissen glüht es (dieselben Glühfarben wie Strom und Lavasee). uGlut 0…1 = Ladezustand
// (beim Nachladen fast erkaltet, schussbereit hell aufgerissen), im Flug heißer (uHeiss).
const BALL_RAUSCH = `
  vec3 kHash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
  float kRausch(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = kHash3(i).x, b = kHash3(i + vec3(1, 0, 0)).x, c = kHash3(i + vec3(0, 1, 0)).x, d = kHash3(i + vec3(1, 1, 0)).x;
    float e = kHash3(i + vec3(0, 0, 1)).x, g = kHash3(i + vec3(1, 0, 1)).x, h = kHash3(i + vec3(0, 1, 1)).x, k = kHash3(i + vec3(1, 1, 1)).x;
    return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z); }
  float kBeule(vec3 r) { return (kRausch(r * 1.6 + 3.1) - 0.5) * 0.34 + (kRausch(r * 3.9 + 1.7) - 0.5) * 0.13; }`;
// Glutschein um den Brocken: am Umriss des Brockens am stärksten, nach außen weich auslaufend (aufaddiert)
const SCHEIN_VERTEX = `
  varying float vMu;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vMu = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }`;
const SCHEIN_FRAGMENT = `
  uniform float uStaerke;
  varying float vMu;
  void main() {
    float a = smoothstep(0.0, 0.8, vMu); a = a * a * (1.0 - 0.45 * smoothstep(0.8, 1.0, vMu));
    gl_FragColor = vec4(vec3(1.0, 0.30, 0.05) * a * uStaerke, 1.0);
  }`;
const BALL_VERTEX = `
  varying vec3 vRicht; varying vec3 vWelt;
  #include <common>
  #include <fog_pars_vertex>
  ${BALL_RAUSCH}
  void main() {
    vec3 r = normalize(position);
    vRicht = r;
    vec4 w = modelMatrix * vec4(position * (1.0 + kBeule(r)), 1.0);
    vWelt = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const BALL_FRAGMENT = `
  uniform float uZeit; uniform float uGlut; uniform float uHeiss; uniform mat3 uDreh;
  varying vec3 vRicht; varying vec3 vWelt;
  #include <common>
  #include <fog_pars_fragment>
  ${BALL_RAUSCH}
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  // Zellmuster im Raum: x = Abstand zum Rand der Scholle (0 im Riss), y = Kennzahl der Scholle
  vec2 schollen(vec3 p) {
    vec3 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 g = vec3(float(x), float(y), float(z)), o = kHash3(i + g);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; id = o.z; } else if (d < d2) { d2 = d; }
    }
    return vec2(d2 - d1, id);
  }
  vec3 gluehen(float T) {
    vec3 c = vec3(0.0);
    c = mix(c, vec3(0.30, 0.012, 0.0), smoothstep(0.08, 0.32, T));
    c = mix(c, vec3(1.25, 0.20, 0.01), smoothstep(0.30, 0.58, T));
    c = mix(c, vec3(2.3, 0.95, 0.10), smoothstep(0.55, 0.82, T));
    c = mix(c, vec3(3.2, 2.3, 0.95), smoothstep(0.82, 1.05, T));
    return c;
  }
  void main() {
    vec3 r = normalize(vRicht);
    vec3 q = r * 2.7 + 0.35 * vec3(kRausch(r * 2.1), kRausch(r * 2.1 + 5.0), kRausch(r * 2.1 + 9.0));
    vec2 pl = schollen(q); float riss = pl.x, kenn = pl.y;
    float rauh = kRausch(r * 9.0) * 0.6 + kRausch(r * 21.0) * 0.4;
    // wo der Brocken gerade weiter aufreißt (wandert langsam)
    float fleck = smoothstep(0.45, 0.8, kRausch(r * 1.4 + vec3(0.0, uZeit * 0.07, 4.0)));
    float breite = 0.03 + (0.06 + 0.09 * fleck) * uGlut + 0.035 * uHeiss;
    float offen = 1.0 - smoothstep(0.0, breite, riss);
    // Fläche: die echte (facettierte) Oberfläche des Brockens, dazu das Relief der Schollen
    vec3 n = normalize(cross(dFdx(vWelt), dFdy(vWelt)));
    vec3 aussen = normalize(uDreh * r);
    if (dot(n, aussen) < 0.0) n = -n;
    n = normalize(mix(n, aussen, 0.45));
    vec3 sonne = normalize(vec3(320.0, 520.0, 180.0));
    float licht = 0.34 + 0.9 * max(dot(n, sonne), 0.0);
    vec3 kruste = mix(vec3(0.085, 0.070, 0.064), vec3(0.11, 0.076, 0.058), kenn) * (0.5 + 1.0 * rauh) * (0.7 + 0.6 * kenn) * licht;
    kruste *= 0.55 + 0.45 * smoothstep(0.0, 0.16, riss);                      // zum Riss hin verrußt
    float puls = 0.86 + 0.14 * sin(uZeit * 2.3 + kenn * 6.283) * sin(uZeit * 0.9 + r.y * 3.0);
    float T = offen * (0.16 + (0.62 + 0.22 * fleck) * uGlut) * puls + 0.04 * uGlut + 0.13 * uHeiss * (0.4 + 0.6 * fleck);
    vec3 c = kruste * (1.0 - smoothstep(0.25, 0.6, T)) + gluehen(T);
    c += vec3(0.55, 0.12, 0.01) * 0.20 * uGlut * (1.0 - offen) * (1.0 - smoothstep(0.0, 0.3, riss)) * puls;   // Widerschein der Glut am Rissrand
    c = pow(aces(c), vec3(0.4545));
    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
  }`;

export function baueFeuerball(radius = 1.2, { schweif = false } = {}) {
  const gruppe = new THREE.Group();
  // (Die folgenden Objekte entstehen in derselben Zahl und Reihenfolge wie bisher – three zieht je Objekt Zufallszahlen
  //  für die Kennung, die Folge des Spiels soll gleich bleiben. Das neue Aussehen kommt darunter in ohneSpielZufall.)
  const kernMat = new THREE.MeshStandardMaterial({ color: 0x2a0d05, emissive: 0xd8400a, emissiveIntensity: 1.0, roughness: 1, flatShading: true });
  const kernGeo = new THREE.IcosahedronGeometry(radius, 1);
  const kern = new THREE.Mesh(kernGeo, kernMat);
  gruppe.add(kern);
  const schein = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.3, 14, 10), new THREE.MeshBasicMaterial({
    color: 0xff5a10, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
  gruppe.add(schein);
  // Fliegender Ball: Feuerhülle (Sprite) und Flammenschweif
  let hulle = null, band = null;
  if (schweif) {
    hulle = new THREE.Sprite(new THREE.SpriteMaterial({ map: scheinTextur(), transparent: true, depthWrite: false }));
    hulle.scale.setScalar(radius * 4.2);
    gruppe.add(hulle);
    band = baueSchweif(radius);
    gruppe.add(band.mesh);
  }
  let zeit = Math.random() * 10, glut = 1, korona = null;
  // ---- Aussehen: Lavabrocken statt gleichmäßig leuchtender Kugel
  const ballMat = ohneSpielZufall(() => {
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uZeit: { value: 0 }, uGlut: { value: 1 }, uHeiss: { value: schweif ? 1 : 0 }, uDreh: { value: new THREE.Matrix3() } }]),
      vertexShader: BALL_VERTEX, fragmentShader: BALL_FRAGMENT, fog: true });
    kern.geometry = new THREE.IcosahedronGeometry(radius * 0.94, 6);
    kern.material = mat;
    schein.material.dispose();
    schein.material = new THREE.ShaderMaterial({ uniforms: { uStaerke: { value: 0 } }, vertexShader: SCHEIN_VERTEX, fragmentShader: SCHEIN_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    schein.geometry.dispose();
    schein.geometry = new THREE.SphereGeometry(radius * 1.7, 24, 16);
    if (schweif) {
      korona = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { uZeit: { value: 0 }, uGroesse: { value: radius * 3.3 }, uFlug: { value: new THREE.Vector3(0, 0, 1) } },
        vertexShader: KORONA_VERTEX, fragmentShader: KORONA_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      korona.frustumCulled = false;
      gruppe.add(korona);
    }
    return mat;
  });
  kernGeo.dispose(); kernMat.dispose();
  // die frühere Feuerhülle (glatter Leuchtkreis, deckte den Brocken zu) weicht den Flammen der Korona
  if (hulle) hulle.visible = false;
  const _letzt = new THREE.Vector3(), _d = new THREE.Vector3(); let hatLetzt = false;
  const _m4 = new THREE.Matrix4();
  function setzeGlut(g) { glut = g; }
  function aktualisiere(dt) {
    zeit += dt;
    const f = 0.85 + 0.15 * Math.sin(zeit * 11) * Math.sin(zeit * 4.3);
    ballMat.uniforms.uZeit.value = zeit;
    ballMat.uniforms.uGlut.value = (schweif ? 1.15 : glut) * (0.92 + 0.08 * f);
    schein.material.uniforms.uStaerke.value = (schweif ? 0.1 : 0.2 * glut) * f;     // bei Tageslicht nur ein Hauch
    schein.scale.setScalar(1 + 0.08 * Math.sin(zeit * 7.7));
    // der geladene Brocken liegt ruhig in der Schale, der fliegende taumelt
    if (schweif) { kern.rotation.y += dt * 1.3; kern.rotation.x += dt * 0.7; }
    kern.updateWorldMatrix(true, false);
    ballMat.uniforms.uDreh.value.setFromMatrix4(_m4.extractRotation(kern.matrixWorld));
    if (korona) {
      // Flugrichtung aus der Bewegung seit dem letzten Bild (die Logik setzt die Position VOR aktualisiere)
      if (hatLetzt && _d.subVectors(gruppe.position, _letzt).lengthSq() > 1e-6) korona.material.uniforms.uFlug.value.copy(_d.normalize());
      _letzt.copy(gruppe.position); hatLetzt = true;
      korona.material.uniforms.uZeit.value = zeit;
    }
    if (band) band.aktualisiere(dt, gruppe.position);
  }
  return { gruppe, aktualisiere, setzeGlut };
}

// ------------------------------------------------------------------ Einschlag: der Brocken zerplatzt
// Claude 20.12.2026 (Alex: „Wie erklärt sich, dass ein Feuerball sehr viele Häuser anzündet? … zersplittert der beim
// Aufprall?“): Ein Lavabrocken hat eine erstarrte Kruste und einen zähen, glühenden Kern. Beim Aufschlag platzt er, und
// die Glut spritzt in Bögen nach allen Seiten – je ein Fetzen fliegt zu jedem Haus, das Feuer fängt (nasse Häuser:
// der Fetzen verzischt als Dampf), ein paar landen daneben und glimmen am Boden nach. NUR ZEICHNUNG: Wirkung, Radius
// und Zeitpunkt des Brandes bleiben, wie sie sind (katapult.js). Alle Bahnen rechnet der Schattierer aus Startpunkt,
// Tempo und Fallbeschleunigung selbst – kein Partikel aus dem gemeinsamen Vorrat, keine Zufallszahl des Spiels.
const SPLITTER_MAX = 48, SPLITTER_SCHWEIF = 0.9;      // Plätze (Ringspeicher) · s, die der Rauch einer Bahn stehen bleibt
const SPLITTER_BAHN = `
attribute vec3 aStart;
attribute vec3 aTempo;
attribute vec4 aFlug;      // Startzeit, Flugdauer, Fallbeschleunigung, Art (0 Haus brennt · 1 Boden · 2 verzischt · 3 Aufschlagblitz)
attribute vec2 aForm;      // Größe (m), Zufall 0…1
uniform float uZeit;
vec3 bahn(float tau) { tau = clamp(tau, 0.0, aFlug.y); return aStart + aTempo * tau - vec3(0.0, 0.5 * aFlug.z * tau * tau, 0.0); }
vec3 richtung(float tau) { tau = clamp(tau, 0.0, aFlug.y); return normalize(aTempo - vec3(0.0, aFlug.z * tau, 0.0) + vec3(0.0, 1e-4, 0.0)); }
`;
const SPLITTER_RAUSCH = `
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y); }
`;
// Rauchfahne: ein Band entlang der GANZEN zurückgelegten Bahn, zur Kamera gedreht. Jede Stelle altert für sich: frisch
// glüht sie, dann bleibt dunkler Rauch stehen, wird breiter, steigt etwas und verweht (so sieht man noch einen
// Augenblick lang, von wo nach wo die Glut geflogen ist).
const FAHNE_VERTEX = SPLITTER_BAHN + `
varying vec2 vUv;
varying float vAn;
varying float vAlter;
varying float vZufall;
void main() {
  float tau = uZeit - aFlug.x;
  float ts = min(uv.y * aFlug.y, tau);
  float alter = max(0.0, tau - ts);
  vec3 c = bahn(ts);
  vec3 seite = normalize(cross(richtung(ts), normalize(cameraPosition - c)));
  c += seite * (uv.x - 0.5) * aForm.x * (1.3 + 3.4 * alter);
  c.y += 1.1 * alter * alter;
  c.xz += vec2(0.6, 0.35) * alter * alter;                                // der Rauch treibt leicht ab
  vAn = (aFlug.y > 0.0 && aFlug.w < 2.5 && tau > 0.0 && tau < aFlug.y + ${SPLITTER_SCHWEIF.toFixed(2)}) ? 1.0 : 0.0;
  vUv = uv; vZufall = aForm.y; vAlter = alter;
  gl_Position = vAn > 0.5 ? projectionMatrix * viewMatrix * vec4(c, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FAHNE_FRAGMENT = SPLITTER_RAUSCH + `
uniform float uZeit;
varying vec2 vUv;
varying float vAn;
varying float vAlter;
varying float vZufall;
void main() {
  float quer = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float n = pRausch(vec2(vUv.y * 13.0 + vZufall * 31.0, vUv.x * 2.2 + vZufall * 7.0 - vAlter * 1.5)) * 0.65
    + pRausch(vec2(vUv.y * 31.0 + vZufall * 11.0, vUv.x * 4.0 + vAlter * 2.0)) * 0.35;
  float glut = 1.0 - smoothstep(0.0, 0.11, vAlter);
  vec3 farbe = mix(vec3(0.27, 0.25, 0.24), vec3(0.95, 0.36, 0.06), glut);
  farbe = mix(farbe, vec3(1.0, 0.78, 0.38), smoothstep(0.7, 1.0, glut) * smoothstep(0.45, 0.95, quer));
  float lebt = 1.0 - smoothstep(0.15, ${SPLITTER_SCHWEIF.toFixed(2)}, vAlter);
  float a = smoothstep(0.05, 0.65, quer + (n - 0.5) * (0.6 + 1.4 * vAlter)) * lebt * mix(0.34, 0.95, glut);
  gl_FragColor = vec4(farbe, a * vAn);
}`;
// Der Fetzen selbst (im Flug ein glühender Klumpen) und was aus ihm wird: Funkenstoß am Haus, Glimmen am Boden,
// Dampfwölkchen am nassen Haus. Dazu (Art 3) der kurze Lichtblitz am Aufschlagpunkt.
const FETZEN_VERTEX = SPLITTER_BAHN + `
varying vec2 vUv;
varying float vPhase;     // 0 Flug · 1 Funkenstoß · 2 Glimmen · 3 Dampf · 4 Blitz
varying float vAn;
varying float vZufall;
void main() {
  float tau = uZeit - aFlug.x, nach = tau - aFlug.y, art = aFlug.w;
  vec3 c = bahn(tau);
  float gr = aForm.x * 1.9, an = 1.0, phase = 0.0;
  if (art > 2.5) { phase = 4.0; gr = aForm.x * (0.35 + 0.65 * smoothstep(0.0, 0.07, tau)); an = 1.0 - smoothstep(0.05, 0.3, tau); }
  else if (nach > 0.0) {
    if (art < 0.5) { phase = 1.0; gr = aForm.x * (3.0 + 16.0 * nach); an = 1.0 - nach / 0.32; }
    else if (art < 1.5) { phase = 2.0; gr = aForm.x * 2.2; an = 1.0 - nach / (1.6 + 2.2 * aForm.y); c.y += 0.12; }
    else { phase = 3.0; gr = aForm.x * (4.0 + 20.0 * nach); an = 1.0 - nach / 1.5; c.y += 1.0 + 2.2 * nach; }
  }
  if (aFlug.y <= 0.0 || tau <= 0.0) an = 0.0;
  vUv = uv; vPhase = phase; vAn = an; vZufall = aForm.y;
  vec4 mv = viewMatrix * vec4(c, 1.0);
  mv.xy += (uv - 0.5) * gr;
  gl_Position = an > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FETZEN_FRAGMENT = SPLITTER_RAUSCH + `
uniform float uZeit;
varying vec2 vUv;
varying float vPhase;
varying float vAn;
varying float vZufall;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float n = pRausch(q * 2.4 + vZufall * 23.0 + vec2(0.0, -uZeit * 1.7));
  vec3 farbe; float a;
  if (vPhase < 0.5) {                      // glühender Klumpen: heller Kern, roter Rand
    float kern = 1.0 - smoothstep(0.0, 0.55, r + (n - 0.5) * 0.25);
    farbe = mix(vec3(0.9, 0.2, 0.03), vec3(1.0, 0.82, 0.45), kern);
    a = (1.0 - smoothstep(0.35, 1.0, r + (n - 0.5) * 0.3)) * 0.95;
  } else if (vPhase < 1.5) {               // Funkenstoß beim Auftreffen
    farbe = mix(vec3(0.95, 0.3, 0.05), vec3(1.0, 0.8, 0.4), (1.0 - r) * vAn);
    a = (1.0 - smoothstep(0.1, 1.0, r + (n - 0.5) * 0.5)) * vAn * 0.8;
  } else if (vPhase < 2.5) {               // Glut am Boden, flackert und kühlt aus
    float f = 0.7 + 0.3 * sin(uZeit * (9.0 + 7.0 * vZufall) + vZufall * 40.0);
    farbe = mix(vec3(0.5, 0.06, 0.01), vec3(1.0, 0.45, 0.08), vAn * f);
    a = (1.0 - smoothstep(0.15, 1.0, r + (n - 0.5) * 0.4)) * smoothstep(0.0, 0.35, vAn) * 0.9;
  } else if (vPhase < 3.5) {               // Dampf: der Fetzen verzischt auf dem nassen Dach
    farbe = vec3(0.86, 0.87, 0.88) * (0.8 + 0.25 * n);
    a = (1.0 - smoothstep(0.2, 1.0, r + (n - 0.5) * 0.7)) * vAn * 0.5;
  } else {                                 // Lichtblitz des Aufschlags
    farbe = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.9, 0.62), 1.0 - smoothstep(0.0, 0.5, r));
    a = pow(1.0 - r, 1.6) * vAn * 0.85;
  }
  gl_FragColor = vec4(farbe, clamp(a, 0.0, 1.0));
}`;
// Staub- und Rauchring, der vom Aufschlag flach über den Boden wegrollt
const STAUB_VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const STAUB_FRAGMENT = SPLITTER_RAUSCH + `
uniform float uAlter;
uniform float uZufall;
varying vec2 vUv;
void main() {
  vec2 q = (vUv - 0.5) * 2.0;
  float r = length(q) * 26.0, w = atan(q.y, q.x);
  float n = pRausch(vec2(w * 3.0 + uZufall * 9.0, r * 0.22 - uAlter * 1.3)) * 0.6 + pRausch(vec2(w * 9.0, r * 0.6 + uZufall * 3.0)) * 0.4;
  float R = 2.0 + 19.0 * (1.0 - exp(-2.4 * uAlter)) * (0.8 + 0.4 * n);
  float dicke = 1.6 + 4.5 * uAlter;
  float ringW = (r - R) / dicke, ring = exp(-ringW * ringW);      // pow() mit negativer Basis ist in GLSL nicht festgelegt
  float mitte = (1.0 - smoothstep(0.0, R, r)) * 0.45;                      // dünner Schleier über der Einschlagstelle
  float a = (ring + mitte) * (0.35 + 0.75 * n) * (1.0 - smoothstep(0.35, 1.5, uAlter)) * smoothstep(0.0, 0.06, uAlter) * 0.6;
  vec3 farbe = mix(vec3(0.2, 0.18, 0.17), vec3(0.4, 0.35, 0.29), n);
  gl_FragColor = vec4(farbe, clamp(a, 0.0, 1.0) * (1.0 - smoothstep(22.0, 26.0, r)));
}`;

/** Zersplitternder Einschlag. boden(x, z) = Geländehöhe für die Fetzen, die daneben gehen.
 *  starte({x, y, z}, ziele) – ziele: [{x, y, z, nass}] = die Häuser im Brandradius (nass: fängt kein Feuer). */
export function baueSplitter(boden) {
  let zz = 5512741;                                              // eigener Zufall (nicht der des Spiels)
  const zufall = () => (zz = (Math.imul(zz, 1664525) + 1013904223) >>> 0) / 4294967296;
  const aStart = new Float32Array(SPLITTER_MAX * 3), aTempo = new Float32Array(SPLITTER_MAX * 3),
    aFlug = new Float32Array(SPLITTER_MAX * 4), aForm = new Float32Array(SPLITTER_MAX * 2);
  return ohneSpielZufall(() => {
    const gruppe = new THREE.Group();
    const merk = [["aStart", aStart, 3], ["aTempo", aTempo, 3], ["aFlug", aFlug, 4], ["aForm", aForm, 2]]
      .map(([name, feld, n]) => [name, new THREE.InstancedBufferAttribute(feld, n)]);
    const geo = (vorlage) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = vorlage.index; g.setAttribute("position", vorlage.attributes.position); g.setAttribute("uv", vorlage.attributes.uv);
      for (const [name, a] of merk) g.setAttribute(name, a);
      g.instanceCount = SPLITTER_MAX;
      return g;
    };
    const fahneMat = new THREE.ShaderMaterial({ uniforms: { uZeit: { value: 0 } }, vertexShader: FAHNE_VERTEX, fragmentShader: FAHNE_FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const fetzenMat = new THREE.ShaderMaterial({ uniforms: { uZeit: { value: 0 } }, vertexShader: FETZEN_VERTEX, fragmentShader: FETZEN_FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const fahne = new THREE.Mesh(geo(new THREE.PlaneGeometry(1, 1, 1, 18)), fahneMat);
    const fetzen = new THREE.Mesh(geo(new THREE.PlaneGeometry(1, 1)), fetzenMat);
    const staubGeo = new THREE.PlaneGeometry(52, 52);
    staubGeo.rotateX(-Math.PI / 2);
    const staub = new THREE.Mesh(staubGeo, new THREE.ShaderMaterial({ uniforms: { uAlter: { value: 9 }, uZufall: { value: 0 } },
      vertexShader: STAUB_VERTEX, fragmentShader: STAUB_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    for (const m of [fahne, fetzen, staub]) { m.frustumCulled = false; m.visible = false; gruppe.add(m); }
    fetzen.renderOrder = 2; fahne.renderOrder = 1;
    let zeit = 0, platz = 0, aktivBis = -1, staubStart = -99;
    function setze(p, ziel, art, groesse, dauerPlus = 0) {
      const i = platz; platz = (platz + 1) % SPLITTER_MAX;
      const w = zufall() * Math.PI * 2, x0 = p.x + Math.cos(w) * 0.6, y0 = p.y + 0.8, z0 = p.z + Math.sin(w) * 0.6;
      const dx = ziel.x - x0, dy = ziel.y - y0, dz = ziel.z - z0, d = Math.hypot(dx, dz);
      // schnelle Bögen, etwa so schnell wie der Brocken einschlug (das Haus brennt in der Spiellogik sofort – die Glut
      // soll ankommen, ehe die Flammen groß sind): 20 m in ~0,3 s, 55 m in ~0,5 s; Scheitel 4 m + 15 % der Weite
      const T = art === 3 ? 0.3 : 0.17 + 0.0055 * d + 0.07 * zufall();
      const g = art === 3 ? 0 : 8 * (4 + 0.15 * d + 2 * zufall()) / (T * T);
      aStart.set([x0, y0, z0], i * 3);
      aTempo.set(art === 3 ? [0, 0, 0] : [dx / T, dy / T + g * T / 2, dz / T], i * 3);
      aFlug.set([zeit, T, g, art], i * 4);
      aForm.set([groesse, zufall()], i * 2);
      aktivBis = Math.max(aktivBis, zeit + T + 4 + dauerPlus);
    }
    function starte(p, ziele) {
      setze(p, p, 3, 10);                                                        // Lichtblitz
      for (const z of (ziele || []).slice(0, SPLITTER_MAX - 12)) setze(p, z, z.nass ? 2 : 0, 0.34 + 0.16 * zufall());
      for (let i = 0; i < 9; i++) {                                              // Fehlgänger
        const w = zufall() * Math.PI * 2, r = 7 + 40 * Math.sqrt(zufall());
        const x = p.x + Math.cos(w) * r, z = p.z + Math.sin(w) * r;
        setze(p, { x, y: boden ? boden(x, z) : p.y, z }, 1, 0.22 + 0.2 * zufall());
      }
      for (const [, a] of merk) a.needsUpdate = true;
      staub.position.set(p.x, p.y + 0.7, p.z);
      staub.material.uniforms.uZufall.value = zufall();
      staubStart = zeit;
    }
    function aktualisiere(dt) {
      zeit += dt;
      const an = zeit < aktivBis;
      fahne.visible = fetzen.visible = an;
      staub.visible = zeit - staubStart < 1.6;
      if (an) { fahneMat.uniforms.uZeit.value = zeit; fetzenMat.uniforms.uZeit.value = zeit; }
      if (staub.visible) staub.material.uniforms.uAlter.value = zeit - staubStart;
    }
    return { gruppe, starte, aktualisiere };
  });
}
