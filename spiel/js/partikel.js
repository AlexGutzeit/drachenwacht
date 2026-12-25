// partikel.js – Partikel-Pools für Wasserstrahl, Feuer, Dampf und Gischt.
// Je Art EIN Draw Call (THREE.Points mit eigenem Shader). Positionen/
// Größen/Alter/Farben fließen als Buffer zur GPU, die Bewegung rechnet
// hier auf der CPU (feste Simulationsschritte). Weiche Sprites kommen
// aus einer kleinen prozeduralen Canvas-Textur – keine Netzzugriffe.
//
// Datenlayout: flache Float32Array-Pools + Active-List; beim Tod wird
// mit dem letzten lebenden Partikel getauscht -> kompakte Buffer.
//
// Farbe: pro Partikel Startfarbe (r,g,b) und Zielfarbe (r,g,b); der
// Shader-Wert wird pro Frame aus dem Alter eingemischt (genug für den
// weiß-gelb -> orange -> rot -> Rauch-Verlauf der Flammen).

import * as THREE from "three";
import { LICHT } from "./tageszeit.js";

// Weiche Punkt-Sprites: pikselwechtes GAUSS-Abklingen (Mitte am hellsten,
// exponentiell weich) – Canvas-Radialgradienten mit Farbstopps erzeugen
// über Kantenübersprünge sichtbare Mach-Bänder („Seifenblasen-Ringe“).
function erzeugeSpriteTexture(art = "wasser") {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const g = c.getContext("2d");
  const img = g.createImageData(64, 64);
  // Gauss-Schärfe je Art (wasser eng, feuer mittig, dampf breit)
  const k = art === "feuer" ? 3.4 : art === "dampf" ? 2.3 : 4.2;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const dx = (x - 31.5) / 32, dy = (y - 31.5) / 32;
      const r2 = dx * dx + dy * dy;
      let a = r2 < 1 ? Math.exp(-k * r2) : 0;
      // sanft auf null ziehen, damit der Sprite-Rand exakt ausläuft
      if (r2 >= 0.64) a *= Math.max(0, (1 - Math.sqrt(r2)) / 0.2);
      const p = (y * 64 + x) * 4;
      img.data[p] = 255; img.data[p + 1] = 255; img.data[p + 2] = 255;
      img.data[p + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

// Flammenzunge (Feuer-Pool): unten rund, oben spitz auslaufend, von Rauschen ausgefranst – statt weicher Kugeln.
// Spitze liegt in Zeile 0 (flipY aus → gl_PointCoord.y = 0 ist oben); mit Drehung ≈ 0 zeigt sie nach oben.
function erzeugeFlammenTextur() {
  const N = 64, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d"), img = g.createImageData(N, N);
  const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const rausch = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
  };
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px + 0.5) / N * 2 - 1, y = 1 - (py + 0.5) / N * 2;      // y = +1 oben
    // Breite: unten Halbkreis (Mitte y = -0,45), nach oben spitz zulaufend bis y = 0,95
    let breite;
    if (y < -0.45) breite = Math.sqrt(Math.max(0, 0.45 * 0.45 - (y + 0.45) ** 2)) / 0.45 * 0.5;
    else breite = 0.5 * Math.pow(Math.max(0, 1 - (y + 0.45) / 1.4), 1.25);
    const wellig = (rausch(x * 3 + 7, y * 2.2) - 0.5) * 0.22 * (y + 1);   // Zunge biegt sich leicht
    const d = Math.abs(x - wellig) / Math.max(0.001, breite);
    let a = d < 1 ? Math.pow(1 - d, 0.7) : 0;
    a *= 0.55 + 0.45 * rausch(x * 4.5, y * 3.5 + 3) + 0.15 * rausch(x * 9, y * 8);   // ausgefranst
    a *= Math.min(1, (0.97 - y) / 0.25);                                     // Spitze weich
    const k = (py * N + px) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
    img.data[k + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  return t;
}

// uScale = Zeichenhöhe in Gerätepixeln / (2·tan(fov/2)) – damit die
// Punktgröße korrekt mit Entfernung, Projektion und devicePixelRatio
// skaliert (früher fest 620 -> bei 1280×800/844×390 winzig kleine Punkte).
const VERTEX = `
  uniform float uScale;
  attribute float aGroesse;
  attribute float aAlter;    // 0..1 = Lebensalter
  attribute vec4 aColor;     // rgb + Deckkraft
  attribute float aWinkel;
  varying vec4 vColor;
  varying float vWinkel;
  void main() {
    vColor = aColor; vWinkel = aWinkel;      // (fehlte bis 24.12.: alle Flammen standen gleich)
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = max(0.1, -mv.z);
    gl_PointSize = clamp(aGroesse * uScale / dist, 2.0, 320.0);
    gl_Position = projectionMatrix * mv;
  }`;

const FRAGMENT = `
  uniform sampler2D uSprite; uniform float uHelle;
  varying vec4 vColor;
  varying float vWinkel;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float s = sin(vWinkel), c = cos(vWinkel);
    uv = mat2(c, -s, s, c) * uv + 0.5;
    float a = texture2D(uSprite, uv).a * vColor.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb * mix(uHelle, 1.0, smoothstep(0.15, 0.40, vColor.r - vColor.b)), a);   // nachts leuchtet nur, was glüht
  }`;

const QUALITAETS_STUFEN = [1.0, 0.75, 0.55, 0.4];

// Vorrang der Spielwirkung (Claude 10.12.): Partikel MIT Wirkmenge (Strahlen) tragen Schaden/Löschen/Zünden und
// dürfen nie wegen Grafikqualität oder voller Zier-Partikel ausfallen – sonst hinge das Spiel am Gerät (gedrosselte
// Qualität kostete Feuerstrahlen ~30 % Wirkung, Hausflammen füllten den gemeinsamen Feuer-Vorrat). Die Qualitäts-
// stufe begrenzt nur noch Zier-Partikel (deko = deren Obergrenze bei voller Qualität); kapazitaet = Platz für alle.
function erzeugePool({ szene, kapazitaet, deko = kapazitaet, additiv, tiefeSchreiben, sprite }) {
  const max = kapazitaet;
  const A = {
    x: new Float32Array(max), y: new Float32Array(max), z: new Float32Array(max),
    vx: new Float32Array(max), vy: new Float32Array(max), vz: new Float32Array(max),
    groesse: new Float32Array(max), grow: new Float32Array(max),
    alter: new Float32Array(max), maxLeben: new Float32Array(max),
    rot: new Float32Array(max), rotV: new Float32Array(max),
    r0: new Float32Array(max), g0: new Float32Array(max), b0: new Float32Array(max),
    r1: new Float32Array(max), g1: new Float32Array(max), b1: new Float32Array(max),
    farbe: new Float32Array(max), fade: new Float32Array(max),
    phase: new Float32Array(max),
    ohne: new Uint8Array(max),   // 1 = kollidiert nicht (Sekundär-Effekte)
    // Wirkmenge dieses Partikels (Anteil der Strahl-Wirkung pro Sekunde):
    // Schaden/Effekte rechnen mit der Summe der Mengen, NICHT mit der
    // Partikelzahl – so übersteht der Umbau des Wasserstrahls die Sache.
    menge: new Float32Array(max),
    wer: new Int32Array(max),    // Drachen-Id des Schützen (−1 = niemand), nur für die Wertung (25.12.)
  };
  let aktiv = 0;
  let wirk = 0;                // davon Partikel mit Wirkmenge
  let dekoAktiv = deko;        // Obergrenze Zier-Partikel bei der aktuellen Qualität

  const posArr = new Float32Array(max * 3);
  const gArr = new Float32Array(max);
  const altArr = new Float32Array(max);
  const cArr = new Float32Array(max * 4);
  const wArr = new Float32Array(max);
  const geo = new THREE.BufferGeometry();
  const attPos = new THREE.BufferAttribute(posArr, 3).setUsage(THREE.DynamicDrawUsage);
  const attGr = new THREE.BufferAttribute(gArr, 1).setUsage(THREE.DynamicDrawUsage);
  const attAl = new THREE.BufferAttribute(altArr, 1).setUsage(THREE.DynamicDrawUsage);
  const attC = new THREE.BufferAttribute(cArr, 4).setUsage(THREE.DynamicDrawUsage);
  const attW = new THREE.BufferAttribute(wArr, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", attPos);
  geo.setAttribute("aGroesse", attGr);
  geo.setAttribute("aAlter", attAl);
  geo.setAttribute("aColor", attC);
  geo.setAttribute("aWinkel", attW);
  geo.setDrawRange(0, 0);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  const mat = new THREE.ShaderMaterial({
    uniforms: { uSprite: { value: sprite }, uScale: { value: 620 }, uHelle: LICHT.uHelle },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: tiefeSchreiben, depthTest: true,
    blending: additiv ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const punkte = new THREE.Points(geo, mat);
  punkte.frustumCulled = false;
  punkte.renderOrder = additiv ? 13 : 12;
  szene.add(punkte);

  // -------------------------------------------------- Partikel erzeugen
  // o: {x,y,z, vx,vy,vz, groesse, grow, leben,
  //     r,g,b (Startfarbe), r1,g1,b1 (Zielfarbe, optional),
  //     deckkraft, fadeStart (ab wann ausblenden, 0..1),
  //     rotV}
  function spawn(o) {
    const wirkt = o.menge > 0;
    if (aktiv >= max || (!wirkt && aktiv - wirk >= dekoAktiv)) return -1;
    if (wirkt) wirk++;
    const i = aktiv++;
    A.x[i] = o.x; A.y[i] = o.y; A.z[i] = o.z;
    A.vx[i] = o.vx || 0; A.vy[i] = o.vy || 0; A.vz[i] = o.vz || 0;
    A.groesse[i] = o.groesse;
    A.grow[i] = o.grow || 0;
    A.alter[i] = 0;
    A.maxLeben[i] = o.leben;
    A.r0[i] = o.r; A.g0[i] = o.g; A.b0[i] = o.b;
    const hatZiel = o.r1 !== undefined;
    A.r1[i] = hatZiel ? o.r1 : o.r;
    A.g1[i] = hatZiel ? o.g1 : o.g;
    A.b1[i] = hatZiel ? o.b1 : o.b;
    A.farbe[i] = o.deckkraft !== undefined ? o.deckkraft : 1;
    A.fade[i] = o.fadeStart !== undefined ? o.fadeStart : 0.5;
    A.phase[i] = Math.random() * 6.283;
    A.rot[i] = o.rot !== undefined ? o.rot : Math.random() * 6.283;   // Flammen: ~0 = Spitze nach oben
    A.rotV[i] = o.rotV !== undefined ? o.rotV : (Math.random() - 0.5) * 1.2;
    A.ohne[i] = o.ohneKollision ? 1 : 0;
    A.menge[i] = o.menge || 0;
    A.wer[i] = o.wer !== undefined ? o.wer : -1;
    return i;
  }

  function uebertrage(von, nach) {
    // letztes Partikel (nach) auf Position (von) kopieren (Swap-Remove)
    for (const k in A) A[k][von] = A[k][nach];
  }
  // Partikel i entfernen (Swap-Remove) und den Wirk-Zähler mitführen
  function entferne(i) {
    if (A.menge[i] > 0) wirk--;
    const l = aktiv - 1;
    if (i !== l) uebertrage(i, l);
    aktiv--;
  }

  // -------------------------------------------------- Bewegung + Kollision
  // o: {dt, zeit, gravitaet, luft (Strömung Richtung Wind), aufwind,
  //     wackel, wind:[x,z], kollidiere(i,dt)->true = Tot,
  //     tot(i, x,y,z, vx,vy,vz)}
  function aktualisiere(o) {
    const dt = o.dt;
    // Die Position vor der Integration reicht der Kollisions-Rückmeldung
    // mit (px,py,pz): schnelle Partikel dürfen die Trefferkugel der Drachen
    // nicht zwischen zwei Schritten durchtunneln.
    const windX = o.wind ? o.wind[0] : 0, windZ = o.wind ? o.wind[1] : 0;
    const ström = o.luft ? Math.min(1, o.luft * dt) : 0;
    const grav = o.gravitaet || 0;
    const aufwind = o.aufwind || 0;
    const wackel = o.wackel || 0;
    for (let i = 0; i < aktiv;) {
      A.alter[i] += dt;
      if (A.alter[i] >= A.maxLeben[i]) {
        entferne(i);
        continue;
      }
      A.vy[i] -= grav * dt;
      A.vy[i] += aufwind * dt;
      if (ström > 0) {
        A.vx[i] += (windX - A.vx[i]) * ström;
        A.vz[i] += (windZ - A.vz[i]) * ström;
      }
      if (wackel > 0) {
        const ph = A.phase[i];
        A.vx[i] += Math.sin(A.alter[i] * 13 + ph) * wackel * dt;
        A.vy[i] += Math.cos(A.alter[i] * 17 + ph * 1.7) * wackel * 0.6 * dt;
        A.vz[i] += Math.cos(A.alter[i] * 11 + ph * 0.6) * wackel * dt;
      }
      const px = A.x[i], py = A.y[i], pz = A.z[i];
      A.x[i] += A.vx[i] * dt;
      A.y[i] += A.vy[i] * dt;
      A.z[i] += A.vz[i] * dt;
      A.rot[i] += A.rotV[i] * dt;
      if (!A.ohne[i] && o.kollidiere && o.kollidiere(i, dt, px, py, pz)) {
        if (o.tot) o.tot(i, A.x[i], A.y[i], A.z[i], A.vx[i], A.vy[i], A.vz[i]);
        entferne(i);
        continue;
      }
      i++;
    }
  }

  // -------------------------------------------------- Puffer für die GPU
  function schreibePuffer() {
    // Claude 23.12.: Teilchen ohne Deckkraft (Flammen, Tropfen und Rauch, die strahlbild.js/braende.js zeichnen) gar nicht erst hochladen – sie waren unsichtbar,
    // wurden aber samt Texturzugriff gerastert (71 % der Feuer-, 86 % der Dampfteilchen). Die Rechnung bleibt unberührt.
    let n = 0;
    for (let i = 0; i < aktiv; i++) {
      if (A.farbe[i] === 0) continue;
      const t = A.alter[i] / A.maxLeben[i];
      const j = n * 3, k = n * 4;
      posArr[j] = A.x[i]; posArr[j + 1] = A.y[i]; posArr[j + 2] = A.z[i];
      gArr[n] = A.groesse[i] * (1 + A.grow[i] * t);
      altArr[n] = t;
      // Farbe zwischen Start- und Zielfarbe + Ausblenden ab fadeStart
      const f = Math.min(1, Math.max(0, (t - A.fade[i]) / Math.max(0.001, 1 - A.fade[i])));
      const w = Math.min(1, t * 1.6);   // Farbverlauf etwas schneller als Alter
      cArr[k] = A.r0[i] + (A.r1[i] - A.r0[i]) * w;
      cArr[k + 1] = A.g0[i] + (A.g1[i] - A.g0[i]) * w;
      cArr[k + 2] = A.b0[i] + (A.b1[i] - A.b0[i]) * w;
      cArr[k + 3] = (1 - f * f) * A.farbe[i];
      wArr[n] = A.rot[i];
      n++;
    }
    geo.setDrawRange(0, n); punkte.visible = n > 0;
    if (n > 0) {
      for (const [a, g] of [[attPos, 3], [attGr, 1], [attAl, 1], [attC, 4], [attW, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * g); a.needsUpdate = true; }
    }
  }

  function setzeQualitaet(stufe) {
    dekoAktiv = Math.floor(deko * QUALITAETS_STUFEN[Math.min(stufe, 3)]);
  }
  function raeume() { aktiv = 0; wirk = 0; }

  // Lesezugriffe auf das aktive Partikel i (für Kollisions-Callbacks)
  const posX = (i) => A.x[i], posY = (i) => A.y[i], posZ = (i) => A.z[i];
  const velX = (i) => A.vx[i], velY = (i) => A.vy[i], velZ = (i) => A.vz[i];
  // 1 = Partikel kollidiert nicht (Sekundär-Effekte wie Nebel/Spritzer)
  const ohneKollidiert = (i) => !!A.ohne[i];
  // Wirkmenge des Partikels (für schaden/ Löschen/Entfachen)
  const menge = (i) => A.menge[i];
  const wer = (i) => A.wer[i];
  /** Teil der Wirkung verbraucht (Strahl gegen Strahl, strahlen.js); bleibt über 0 – sonst zählte das Teilchen als Zier. */
  const setzeMenge = (i, v) => { if (A.menge[i] > 0) A.menge[i] = Math.max(1e-9, v); };

  // Partikel i sofort entfernen (Swap-Remove); aufwärts laufende Schleifen
  // müssen rückwärts laufen oder die Indizes neu prüfen.
  function loesche(i) {
    if (i < 0 || i >= aktiv) return;
    entferne(i);
  }

  return {
    punkte, mat, spawn, aktualisiere, schreibePuffer, setzeQualitaet, raeume,
    posX, posY, posZ, velX, velY, velZ, loesche, ohneKollidiert, menge, setzeMenge, wer,
    alterAnteil: (i) => A.alter[i] / A.maxLeben[i],   // 0 = frisch … 1 = am Lebensende
    anzahl: () => aktiv,
    max: () => max,
  };
}

// Alle Pools + gemeinsame Sprite-Texturen
export function erzeugePartikelSystem({ szene }) {
  const spriteWasser = erzeugeSpriteTexture("wasser");
  const spriteFeuer = erzeugeFlammenTextur();
  const spriteDampf = erzeugeSpriteTexture("dampf");
  // Strahlen 3 gegen 3: bis ~550 Wasser- bzw. ~1600 Feuer-Wirkpartikel gleichzeitig (gemessen 10.12.) – Platz für 6 je Team
  const wasser = erzeugePool({ szene, kapazitaet: 3700, deko: 2500, sprite: spriteWasser });
  const feuer = erzeugePool({ szene, kapazitaet: 5500, deko: 2000, additiv: true, sprite: spriteFeuer });
  const dampf = erzeugePool({ szene, kapazitaet: 900, sprite: spriteDampf, tiefeSchreiben: false });
  const gischt = erzeugePool({ szene, kapazitaet: 1400, sprite: spriteWasser });
  const alle = [wasser, feuer, dampf, gischt];

  const schreibeAlle = () => { for (const p of alle) p.schreibePuffer(); };
  const setzeQualitaet = (stufe) => { for (const p of alle) p.setzeQualitaet(stufe); };
  // Punktgröße korrekt skalieren: Höhe des Zeichenpuffers (Gerätepixel,
  // enthält devicePixelRatio) und aktuelles fov der Kamera.
  const setzeViewport = (hoehePixel, fovGrad) => {
    const s = hoehePixel / (2 * Math.tan(fovGrad * Math.PI / 360));
    for (const p of alle) p.mat.uniforms.uScale.value = s;
  };

  /** Tiefe der Tropfen nicht festhalten – die Kontaktschatten (nachbild.js) hielten sie sonst für feste Kugeln und umrandeten sie dunkel. */
  const setzeTiefe = (an) => { for (const p of alle) if (p.tiefeWar) p.mat.depthWrite = an; };
  for (const p of alle) p.tiefeWar = p.mat.depthWrite;
  return { wasser, feuer, dampf, gischt, schreibeAlle, setzeQualitaet, setzeViewport, setzeTiefe };
}