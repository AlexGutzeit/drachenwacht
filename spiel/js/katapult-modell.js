// katapult-modell.js – Aussehen des Katapults der Feuerseite und des Feuerballs (Logik: katapult.js).
// baueKatapult() → { gruppe, setzeBereit(bereit, ladung0bis1), setzeArm(0..1), ballWeltPosition(out), aktualisiere(dt) }
//   Gruppe: Ursprung am Boden, Wurfrichtung = lokal +Z (die Logik dreht die Gruppe zum Ziel).
//   setzeArm(0) = gespannt (Schale unten hinten), setzeArm(1) = ausgeschlagen (Schale oben vorn).
// baueFeuerball(radius, {schweif}) → { gruppe, aktualisiere(dt) } – brennende Kugel mit Glutschein; Position setzt die Logik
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
  // vorderer Anschlagbalken (hier schlägt der Arm an)
  const anschlag = balken(3.6, 0.5, 0.5); anschlag.rotation.y = Math.PI / 2; anschlag.position.set(0, 5.6, 2.1); gruppe.add(anschlag);
  for (const x of [-1.6, 1.6]) { const p = balken(4.4, 0.4, 0.4); p.rotation.x = Math.PI / 2; p.position.set(x, 3.4, 2.1); gruppe.add(p); }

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

// Feuerball: unruhige, glühende Kugel mit additivem Schein; flackert über aktualisiere(dt)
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
const SCHWEIF_PUNKTE = 64, SCHWEIF_DAUER = 0.34;   // s Geschichte (bei ~130 m/s ≈ 40 m)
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
void main() {
  float mitte = 1.0 - abs(vS);
  float flacker = 0.7 + 0.3 * sin(vU * 38.0 - uZeit * 26.0 + vS * 4.0) * sin(vU * 17.0 + uZeit * 11.0);
  vec3 farbe = mix(vec3(1.0, 0.96, 0.72), vec3(1.0, 0.5, 0.1), smoothstep(0.0, 0.3, vU + (1.0 - mitte) * 0.25));
  farbe = mix(farbe, vec3(0.45, 0.08, 0.02), smoothstep(0.35, 0.95, vU));
  float a = smoothstep(0.0, 0.55, mitte) * (1.0 - smoothstep(0.5, 1.0, vU)) * flacker * 1.25;
  gl_FragColor = vec4(farbe, clamp(a, 0.0, 1.0));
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
    uniforms: { uBreite: { value: radius * 2.3 }, uZeit: { value: 0 } },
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

export function baueFeuerball(radius = 1.2, { schweif = false } = {}) {
  const gruppe = new THREE.Group();
  const kernMat = new THREE.MeshStandardMaterial({ color: 0x2a0d05, emissive: 0xd8400a, emissiveIntensity: 1.0, roughness: 1, flatShading: true });
  const kernGeo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = kernGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {   // verbeult (geschmolzener Fels)
    const f = 1 + (Math.sin(pos.getX(i) * 4.1) * Math.cos(pos.getY(i) * 3.7) * Math.sin(pos.getZ(i) * 4.9)) * 0.12;
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
  }
  kernGeo.computeVertexNormals();
  const kern = new THREE.Mesh(kernGeo, kernMat);
  gruppe.add(kern);
  const schein = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.3, 14, 10), new THREE.MeshBasicMaterial({
    color: 0xff5a10, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
  gruppe.add(schein);
  // Fliegender Ball: heller Glutkern + Feuerhülle (Sprite) und Flammenschweif
  let hulle = null, band = null;
  if (schweif) {
    kernMat.emissive.set(0xffa040);
    hulle = new THREE.Sprite(new THREE.SpriteMaterial({ map: scheinTextur(), transparent: true, depthWrite: false }));
    hulle.scale.setScalar(radius * 4.2);
    gruppe.add(hulle);
    band = baueSchweif(radius);
    gruppe.add(band.mesh);
  }
  let zeit = Math.random() * 10, glut = 1;
  function setzeGlut(g) { glut = g; }
  function aktualisiere(dt) {
    zeit += dt;
    const f = 0.85 + 0.15 * Math.sin(zeit * 11) * Math.sin(zeit * 4.3);
    kernMat.emissiveIntensity = (schweif ? 1.6 : 0.25 + 0.9 * glut) * f;
    schein.material.opacity = 0.16 * glut * f;
    schein.scale.setScalar(1 + 0.08 * Math.sin(zeit * 7.7));
    kern.rotation.y += dt * 1.3; kern.rotation.x += dt * 0.7;
    if (hulle) hulle.scale.setScalar(radius * (4.0 + 0.6 * Math.sin(zeit * 17) * Math.sin(zeit * 6.1)));
    if (band) band.aktualisiere(dt, gruppe.position);
  }
  return { gruppe, aktualisiere, setzeGlut };
}
