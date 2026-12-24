// hoehlen.js – Wasserhöhle und Feuerhöhle IM Gebirge (Etappe 3a-Nachbesserung).
// Beide liegen an einem steilen Felsausläufer des Bergkranzes (~424 m vom
// Stadtzentrum, gegenüberliegende Seiten – s. HÖHLEN_ORTE/welt.js):
// eine steile Felswand mit großem, deutlichen Höhlenmaul (~25 m breit,
// ~20 m hoch, dunkles Inneres mit sichtbarer Tiefe), umrahmt von Felsen –
// aus der Stadt und aus der Luft als Wahrzeichen erkennbar.
//
// Wasserhöhle: Wasserfall stürzt neben dem Eingang die Wand hinab in ein
//   Becken (animiert, Gischt am Fuß), bläuliches Leuchten aus dem Inneren,
//   Moos/Grün an den Felsen.
// Feuerhöhle: rotes Lavaglühen von innen, Lavarinne über die Schwelle,
//   aufsteigende Glutfunken + Rauch, verkohlte dunkle Felsen.
// Das Nest liegt auf einem Felsvorsprung (~6 m) vor dem Eingang.
//
// Kollision: der Berg selbst kommt aus hill() (steiler Ausläufer = feste
// Wand); zusätzlich ein Zylinder ums Maul (das Innere ist nicht befliegbar).
// Start-/Wiedereinstiegspunkt liegt IM Höhlenmaul, Blick Richtung Stadt.

import * as THREE from "three";
import { LICHT, dunstAdditiv } from "./tageszeit.js";
import { mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
import { HÖHLEN_ORTE, HÖHLEN_RADIUS, HÖHLEN_RADIUS_ALT, nurOptik } from "./welt.js";
import { texturiereFels } from "./landschaft.js";
// weitere Nestplätze vor dem Eingang: [seitlich u, vorwärts f, Höhe des Felsvorsprungs] (Platz 0 = (11, 14), 6 m)
const NEST_PLAETZE = [[-10, 18, 1.2], [-30, 24, 1.6], [2, 34, 1.0], [-20, 42, 1.3], [22, 34, 1.4]];   // 20.12.: flache Felsplatten statt hoher Brocken

const MAUL_BREIT = 25;        // lichte Weite des Mauls
const MAUL_HÖHE = 20;         // lichte Höhe des Mauls
const WAND_HÖHE = 42;         // Höhe des Felsportals (Kollision, Rauch)

function teileFarbe(geo, farbeHex) {
  const g = geo.index ? geo.toNonIndexed() : geo;   // mergeGeometries braucht einheitliche Indizes
  const c = new THREE.Color(farbeHex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

// Felsblock: leicht verzerrter Dodekaeder-Klotz (optional gestaucht)
function felsblock(x, y, z, groesse, zufall, dunkel = 0, stauch = null, gruen = 0) {
  const g = new THREE.DodecahedronGeometry(groesse, 0);
  const pos = g.attributes.position;
  // je ECKE ein Versatz, nicht je Dreieckspunkt – die Steine waren sonst in lose Splitter zerrissen (gezogen wird weiter je Punkt: die Zufallsfolge der Welt bleibt gleich)
  const ecken = new Map();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    const neu = [0.8 + zufall() * 0.5, 0.7 + zufall() * 0.5, 0.8 + zufall() * 0.5];
    if (!ecken.has(k)) ecken.set(k, neu);
    const f = ecken.get(k); pos.setXYZ(i, x * f[0], y * f[1], z * f[2]);
  }
  g.computeVertexNormals();
  if (stauch) g.scale(stauch[0], stauch[1], stauch[2]);
  g.rotateY(zufall() * 6.28);
  g.translate(x, y, z);
  if (gruen > 0) {
    // moosiger Fels: grüner Farbstich
    return teileFarbe(g, new THREE.Color().setHSL(0.26, 0.3, 0.16 + zufall() * 0.08).getHex());
  }
  const hell = 0.42 + zufall() * 0.14 - dunkel;
  return teileFarbe(g, new THREE.Color().setHSL(0.07, 0.10 - dunkel * 0.06, Math.max(0.08, hell)).getHex());
}

export function erzeugeHoehlen({ szene, partikel, hohen, zufallFn }) {
  const zufall = zufallFn || (() => Math.random());
  const gruppe = new THREE.Group();
  szene.add(gruppe);
  const hoehlen = {};

  // Lava: dunkle Kruste mit glühenden Rissen (wandert über uv.offset)
  function erzeugeLavaTextur() {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#ff7a1a"; g.fillRect(0, 0, 128, 256);
    // Krustenplatten (dunkel), dazwischen bleibt Glut sichtbar
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 128, y = Math.random() * 256, r = 6 + Math.random() * 16;
      g.fillStyle = `rgba(${40 + Math.random() * 30},${14 + Math.random() * 10},8,${0.75 + Math.random() * 0.25})`;
      g.beginPath();
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, rr = r * (0.7 + Math.random() * 0.5); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath(); g.fill();
    }
    // helle Glutadern
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(255,${200 + Math.random() * 55},90,${0.5 + Math.random() * 0.5})`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath(); let x = Math.random() * 128, y = Math.random() * 256; g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 20; y += Math.random() * 18; g.lineTo(x, y); }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    t.repeat.set(1, 2.5);
    return t;
  }

  // weiche radiale Glut- bzw. Blautönung für das Maul-Schein-Plane
  function feuerscheinFarbe(feuer) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const img = g.createImageData(64, 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const ddx = (x - 31.5) / 32, ddy = (y - 31.5) / 32;
      const r2 = ddx * ddx + ddy * ddy;
      const a = r2 < 1 ? Math.exp(-3.0 * r2) : 0;
      const k = (y * 64 + x) * 4;
      if (feuer) { img.data[k] = 255; img.data[k + 1] = 130; img.data[k + 2] = 40; }
      else { img.data[k] = 90; img.data[k + 1] = 180; img.data[k + 2] = 255; }
      img.data[k + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    return new THREE.CanvasTexture(c);
  }

  // ---- Nest: Ring aus Ästen + Steinen (~6-7 m). Die Teile werden direkt
  // in das Fassaden-Mesh gepusht (gleiche Materialart -> ein Draw Call).
  function baueNestTeile(x, y, z, rotationY, out) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + zufall() * 0.2;
      const ast = new THREE.CylinderGeometry(0.11, 0.15, 2.6 + zufall() * 0.8, 5);
      ast.rotateZ(0.55 + zufall() * 0.25);
      ast.rotateY(a + 1.2);
      ast.translate(Math.cos(a) * 3.3, 0.4, Math.sin(a) * 3.3);
      ast.rotateY(rotationY);
      ast.translate(x, y, z);
      out.push(teileFarbe(ast, 0x6a4a2c));
    }
    for (let i = 0; i < 9; i++) {
      const a = zufall() * 6.28;
      const st = new THREE.DodecahedronGeometry(0.4 + zufall() * 0.35, 0);
      st.translate(Math.cos(a) * (2.9 + zufall() * 0.7), 0.2, Math.sin(a) * (2.9 + zufall() * 0.7));
      st.rotateY(rotationY);
      st.translate(x, y, z);
      out.push(teileFarbe(st, 0x7d7266));
    }
    const streu = new THREE.CylinderGeometry(2.8, 3.0, 0.22, 12);
    streu.translate(0, 0.08, 0);
    streu.rotateY(rotationY);
    streu.translate(x, y, z);
    out.push(teileFarbe(streu, 0x8a6b3f));
  }

  // ---- Je Höhle bauen
  for (const art of ["wasser", "feuer"]) {
    const ort = HÖHLEN_ORTE[art];
    const feuer = art === "feuer";
    // Richtung vom Berg ins Tal (= Blickrichtung des Mauls)
    const yaw = Math.atan2(-ort.x, -ort.z);
    const dx = Math.sin(yaw), dz = Math.cos(yaw);          // vorwärts zum Zentrum
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);         // nach rechts
    // Punkt in Maul-Lokalkoordinaten: u = seitlich, v = Höhe über Sohle,
    // f = vorwärts ( positiv = ins Tal )
    const P = (u, v, f) => ({
      x: ort.x + rx * u + dx * f,
      z: ort.z + rz * u + dz * f,
      y: 0,
    });
    const y0 = hohen.hill(ort.x, ort.z);   // Sohle am Maul

    // ---- Felsportal aus großen, verbeulten Felsmassen (Low-Poly, flach schattiert) – EIN Mesh.
    // Pfeiler, Sturz und hintere Füllmassen verbinden das Portal mit dem Massiv dahinter.
    const teile = [];
    const kollisionsKugeln = [];
    const felsFarbe = (hoehe, ny, rnd) => {
      // Grundton je Höhle, oben heller; Oberseiten bei Wasser moosig, bei Feuer verkohlt mit Glutstich
      if (feuer) {
        // Claude 19.12. (Alex: „sieht wie ein komischer Haufen einfach reingesetzt aus“): Grauton wie der Fels des
        // Gebirges statt Rotbraun; die Oberseiten bleiben dunkler (verkohlt)
        const l = 0.27 + rnd * 0.10 + Math.min(0.1, hoehe * 0.003);
        return new THREE.Color().setHSL(0.065, 0.085, ny > 0.55 ? l * 0.7 : l);
      }
      if (ny > 0.6 && rnd > 0.25) return new THREE.Color().setHSL(0.24 + rnd * 0.04, 0.32, 0.22 + rnd * 0.08);
      return new THREE.Color().setHSL(0.085, 0.055 + rnd * 0.04, 0.33 + rnd * 0.12 + Math.min(0.1, hoehe * 0.003));
    };
    const felsmasse = (u, v, f, rx, ry, rz, beulen = 0.22, kollision = true) => {
      const g = new THREE.IcosahedronGeometry(1, 2);
      const pos = g.attributes.position;
      const s1 = zufall() * 10, s2 = zufall() * 10;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const n = Math.sin(x * 3.1 + s1) * Math.cos(y * 2.7 + s2) * 0.6 + Math.sin(z * 4.3 + y * 1.7 + s1) * 0.4;
        const k = 1 + n * beulen;
        pos.setXYZ(i, x * rx * k, Math.max(y, -0.35) * ry * k, z * rz * k);   // unten abgeflacht (steht auf)
      }
      const b = P(u, 0, f);
      g.rotateY(yaw + (zufall() - 0.5) * 0.4);
      g.translate(b.x, y0 + v, b.z);
      const ng = g.index ? g.toNonIndexed() : g;
      ng.computeVertexNormals();
      const p2 = ng.attributes.position, n2 = ng.attributes.normal;
      const farben = new Float32Array(p2.count * 3);
      for (let i = 0; i < p2.count; i += 3) {
        const ny = (n2.getY(i) + n2.getY(i + 1) + n2.getY(i + 2)) / 3;
        const c = felsFarbe((p2.getY(i) - y0), ny, zufall());
        for (let j = 0; j < 3; j++) { farben[(i + j) * 3] = c.r; farben[(i + j) * 3 + 1] = c.g; farben[(i + j) * 3 + 2] = c.b; }
      }
      ng.setAttribute("color", new THREE.BufferAttribute(farben, 3));
      ng.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(p2.count * 2), 2));
      teile.push(ng);
      if (kollision) kollisionsKugeln.push({ mitte: new THREE.Vector3(b.x, y0 + v, b.z), r: Math.min(rx, ry, rz) * 0.92 });
    };
    // Claude 20.12. (Alex: „Der Steinhaufen hat mir noch nie gefallen. Integrier die Höhle in den Felsen ohne diese Steine
    // außenherum“): kein Portal aus Felsbrocken mehr – das Maul ist eine Öffnung in der Felswand des Geländes (welt.js:
    // Wand in hill(), Öffnung im Geländeshader); hier bleiben nur Nester, Innenraum, Wasserfall bzw. Lava.
    // Drachenhorst (Claude 10.12., Alex: alle Drachen sollen nebeneinander Platz haben): mehrere Nester auf Felsvorsprüngen
    // im Bogen vor dem Eingang, ~20 m auseinander (Spannweite ~18 m). Platz 0 = bisheriges Nest (Spieler, Startansicht);
    // rechts davon bleibt Platz fürs Katapult (katapult.js stellt es 26–44 m rechts neben Platz 0).
    const vp = P(11, 0, 14);
    felsmasse(11, 0.3, 14, 5.0, 1.2, 5.0, 0.12);
    const nestY = y0 + 1.6;
    baueNestTeile(vp.x, nestY, vp.z, zufall() * 6.28, teile);
    const nester = [new THREE.Vector3(vp.x, nestY, vp.z)];
    for (const [u, f, h] of NEST_PLAETZE) {
      const q = P(u, 0, f), boden = hohen.hill(q.x, q.z), ry = h * 0.7;
      felsmasse(u, boden - y0 + h - ry, f, 5.0, ry, 5.0, 0.15);
      const y = boden + h + 0.1;
      baueNestTeile(q.x, y, q.z, zufall() * 6.28, teile);
      nester.push(new THREE.Vector3(q.x, y, q.z));
    }
    // verstreute Brocken vor der Höhle
    for (let i = 0; i < 8; i++) {
      const a = zufall() * 6.28, r = 16 + zufall() * 16;
      const u = Math.cos(a) * r, f = 6 + Math.abs(Math.sin(a)) * r * 0.7;
      if (Math.abs(u) < 9) continue;
      if (NEST_PLAETZE.some(([nu, nf]) => Math.hypot(nu - u, nf - f) < 9)) continue;   // nicht auf die Nester
      const b = P(u, 0, f);
      const gr = 1.4 + zufall() * 2.4;
      const g = new THREE.IcosahedronGeometry(gr, 0);
      g.scale(1, 0.7, 1); g.rotateY(zufall() * 6.28);
      g.translate(b.x, hohen.hill(b.x, b.z) + gr * 0.3, b.z);
      teile.push(teileFarbe(g, felsFarbe(0, 0, zufall()).getHex()));
    }
    if (!feuer) {
      // moosige, nasse Steine am Becken
      for (let i = 0; i < 7; i++) {
        const b = P(-30 + (zufall() - 0.5) * 12, 0, 8 + zufall() * 9);
        teile.push(felsblock(b.x, hohen.hill(b.x, b.z), b.z, 0.9 + zufall() * 1.3, zufall, -0.05, null, 0.6));
      }
    }
    const felsMesh = new THREE.Mesh(
      mergeGeometries(teile),
      texturiereFels(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, flatShading: true }))   // Gesteinsstruktur wie am Berg
    );
    felsMesh.castShadow = true; felsMesh.receiveShadow = true;
    gruppe.add(felsMesh);
    // Claude 19.12. (Alex: „Integriere den Felsen besser in die Landschaft“) – NUR ZEICHNUNG, keine Kollision, eigener
    // Zufall: kantige Felsplatten am Steilhang hinter und neben dem Portal (es sitzt dadurch in einer Felswand statt als
    // Haufen davor) und Geröll am Fuß der Flanken. Alles liegt dicht am Hang, wo ohnehin das Gelände im Weg ist.
    nurOptik(() => {
      let hz = feuer ? 77123 : 40961;
      const hzf = () => { hz = (hz + 0x6D2B79F5) | 0; let t = Math.imul(hz ^ (hz >>> 15), 1 | hz); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const boden = (x, z) => { const h = hohen.hill(x, z); return h + (hohen.optik ? hohen.optik(x, z, h) : 0); };
      const zier = [];
      const brocken = (g, x, y, z) => {
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {       // kantig verbeulen (gleiche Ecken bekommen denselben Versatz)
          const k = Math.sin(pos.getX(i) * 12.9 + pos.getY(i) * 78.2 + pos.getZ(i) * 37.7) * 43758.5;
          const f = 0.82 + 0.36 * (k - Math.floor(k));
          pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
        }
        g.translate(x, y, z);
        const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals();
        const p2 = ng.attributes.position, n2 = ng.attributes.normal, farben = new Float32Array(p2.count * 3);
        for (let i = 0; i < p2.count; i += 3) {
          const c = felsFarbe(p2.getY(i) - y0, (n2.getY(i) + n2.getY(i + 1) + n2.getY(i + 2)) / 3, hzf());
          for (let j = 0; j < 3; j++) { farben[(i + j) * 3] = c.r; farben[(i + j) * 3 + 1] = c.g; farben[(i + j) * 3 + 2] = c.b; }
        }
        ng.setAttribute("color", new THREE.BufferAttribute(farben, 3));
        ng.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(p2.count * 2), 2));
        zier.push(ng);
      };
      // Geröll am Fuß der Flanken (kleine Brocken, halb im Boden)
      for (let i = 0; i < 70; i++) {
        const seite = hzf() < 0.5 ? -1 : 1, u = seite * (26 + hzf() * 62), f = 16 - hzf() * 52;
        if (NEST_PLAETZE.some(([nu, nf]) => Math.hypot(nu - u, nf - f) < 8)) continue;
        if (feuer && u > 20 && u < 70 && f > 0) continue;                 // Platz des Katapults frei lassen
        const b = P(u, 0, f), gr = 0.4 + hzf() * hzf() * 1.6;
        if (Math.abs(boden(b.x, b.z) - y0) > 2.5) continue;                 // nur auf dem Sims, nicht in Wand und Abhang
        const g = new THREE.IcosahedronGeometry(gr, 0);
        g.scale(1, 0.65, 1); g.rotateY(hzf() * 6.28);
        brocken(g, b.x, boden(b.x, b.z) + gr * 0.18, b.z);
      }
      if (zier.length) {
        const zierMesh = new THREE.Mesh(mergeGeometries(zier), felsMesh.material);
        zierMesh.castShadow = true; zierMesh.receiveShadow = true; zierMesh.name = "hoehlen-zier";
        gruppe.add(zierMesh);
      }
    });

    // ---- Höhleninneres (Claude 20.12., Alex: „Als wäre einfach schwarz auf den Felsen gemalt“): ein richtiger Felsgang.
    // Er setzt am Umriss der Öffnung an (derselbe Umriss wie im Geländeshader, welt.js), führt 26 m in den Berg, wird
    // dabei enger und dunkler; vorn liegen seine Wände noch im Tageslicht, hinten glimmt Glut bzw. schimmert es bläulich.
    // Von der Decke hängen Felszähne. Dahinter eine schwarze Schale, damit man nirgends ins Freie sieht.
    {
      const versatz = feuer ? 2.4 : 0;                                  // je Höhle anderer Umriss (Shader: float(hi) * 2.4)
      const maulUmriss = (a) => { const w = a + versatz; return 1 + 0.13 * Math.sin(w * 3 + 1.3) + 0.09 * Math.sin(w * 5 + 4.1) + 0.06 * Math.sin(w * 11 + 0.5) + 0.05 * Math.sin(w * 17 + 2.2); };
      const gh = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + (feuer ? 5.3 : 1.9)) * 43758.5453; return s - Math.floor(s); };
      // Ringe: Tiefe im Berg, Größe, wie stark der Ring der geneigten Wand folgt, Helligkeit der Wand, Glut
      // Felsrand (Alex 20.12.: „den Felsrand noch schöner“): Um die Öffnung liegt ein unregelmäßiger Felswulst – er setzt
      // breit auf der Wand an (1. Ring, leicht im Fels), wölbt sich 1,5–3,5 m vor (2. Ring) und fällt zur Kante der
      // Öffnung zurück (3. Ring). So entsteht ein gewachsener Rand statt einer aufgesetzten Röhre; zugleich verdeckt er,
      // dass das gezeichnete Gelände grob ist und am Wandfuß bis zu 2 m vor der gerechneten Wand liegt.
      const RINGE = [[0.7, 1.27, 1, 0.70, 0], [-2.5, 1.11, 1, 0.86, 0], [-0.3, 1.0, 1, 0.72, 0], [1.5, 0.99, 0.9, 0.64, 0], [4, 0.95, 0.7, 0.52, 0.02], [8, 0.88, 0.45, 0.30, 0.08],
        [13, 0.78, 0.2, 0.16, 0.2], [19, 0.63, 0, 0.08, 0.5], [26, 0.42, 0, 0.03, 1]];
      const SEG = 40, pos = [], farbe = [], glut = [];
      const fels = new THREE.Color().setHSL(0.07, 0.09, feuer ? 0.27 : 0.30);   // Ton der Felswand ringsum (dort eher dunkel)
      const punkt = (r, s) => {                                           // s = 0 … SEG über den Bogen (rechts unten → links unten)
        let [tiefe, gr, neig, hell, gl] = RINGE[r];
        const a = Math.PI * s / SEG;
        // Buckel des Wulstes: mehrere Segmente breit, dazu kleine Zacken
        const buckel = (n) => 0.6 * Math.sin(a * 5 + n + versatz) + 0.4 * Math.sin(a * 9.3 + n * 2.1) + (gh(r, s, 9) - 0.5) * 0.55;
        if (r === 0) gr *= 1 + 0.07 * buckel(1);
        if (r === 1) { gr *= 1 + 0.05 * buckel(2); tiefe += 0.95 * buckel(3); }
        const rau = r < 3 ? 1 : 1 + (gh(r, s, 1) - 0.5) * 0.22;
        const k = maulUmriss(a) * gr * rau;
        const u = 12.5 * k * Math.cos(a), v = Math.max(0, 20 * k * Math.sin(a));
        const p = P(u, 0, -(13 * v / 36 * neig + tiefe + (r > 2 ? (gh(r, s, 2) - 0.5) * 1.6 : 0)));
        const dunkel = hell * (0.80 + 0.40 * gh(r, s, 3)) * (1 - 0.25 * Math.sin(a));   // Decke dunkler als die Wände
        return { x: p.x, y: y0 + v + (r > 5 ? -(r - 5) * 0.5 : 0), z: p.z, f: [fels.r * dunkel, fels.g * dunkel, fels.b * dunkel], g: gl };
      };
      const dreieck = (A, B, C) => { for (const q of [A, B, C]) { pos.push(q.x, q.y, q.z); farbe.push(...q.f); glut.push(q.g); } };
      for (let r = 0; r < RINGE.length - 1; r++) {
        for (let s = 0; s < SEG; s++) {
          const a = punkt(r, s), b = punkt(r, s + 1), c = punkt(r + 1, s + 1), d = punkt(r + 1, s);
          dreieck(a, d, b); dreieck(b, d, c);                             // Blick von innen (Rückseiten werden gezeichnet)
        }
        // Boden zwischen den Fußpunkten: fällt nach hinten leicht ab, dunkler Fels
        const a = punkt(r, 0), b = punkt(r, SEG), c = punkt(r + 1, SEG), d = punkt(r + 1, 0);
        for (const q of [a, b, c, d]) q.f = q.f.map(x => x * 0.7);
        dreieck(a, b, d); dreieck(b, c, d);
      }
      { // Rückwand: Fächer zur Mitte, schwarz mit Glut
        const r = RINGE.length - 1, m = P(0, 0, -(RINGE[r][0] + 2));
        const mitte = { x: m.x, y: y0 + 4, z: m.z, f: [0.01, 0.01, 0.01], g: 1 };
        for (let s = 0; s < SEG; s++) dreieck(punkt(r, s), mitte, punkt(r, s + 1));
        dreieck(punkt(r, SEG), mitte, punkt(r, 0));                         // unten schließen (sonst klafft dort ein schwarzes Dreieck)
      }
      // Felszähne an der Decke und Brocken am Fuß der Wände (im vorderen, noch hellen Teil)
      const zahn = (u, v, tiefe, laenge, dick, hell) => {
        const spitze = P(u, 0, -tiefe), n = 5, basis = [];
        for (let i = 0; i < n; i++) { const w = i / n * Math.PI * 2; const q = P(u + Math.cos(w) * dick, 0, -(tiefe + Math.sin(w) * dick)); basis.push({ x: q.x, y: y0 + v, z: q.z, f: [fels.r * hell, fels.g * hell, fels.b * hell], g: 0 }); }
        const sp = { x: spitze.x, y: y0 + v - laenge, z: spitze.z, f: [fels.r * hell * 0.7, fels.g * hell * 0.7, fels.b * hell * 0.7], g: 0 };
        for (let i = 0; i < n; i++) dreieck(basis[i], sp, basis[(i + 1) % n]);
      };
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.22 + 0.56 * gh(i, 7, 4)), tiefe = 3 + gh(i, 7, 5) * 11, gr = 0.97 - tiefe * 0.012;
        const k = maulUmriss(a) * gr, u = 12.5 * k * Math.cos(a), v = 20 * k * Math.sin(a);
        zahn(u, v + 0.4, tiefe + 13 * v / 36 * Math.max(0, 0.9 - tiefe * 0.06), 2.2 + gh(i, 7, 6) * 4.5, 0.8 + gh(i, 7, 8) * 0.9, Math.max(0.12, 0.7 - tiefe * 0.05));
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(farbe, 3));
      geo.setAttribute("aGlut", new THREE.Float32BufferAttribute(glut, 1));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
      geo.computeVertexNormals();
      const gangMat = texturiereFels(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }));
      const glutStaerke = { value: 1 }, glutFarbe = { value: feuer ? new THREE.Color(1.0, 0.30, 0.05) : new THREE.Color(0.10, 0.34, 0.62) };
      const felsShader = gangMat.onBeforeCompile;
      gangMat.onBeforeCompile = (shader) => {
        if (felsShader) felsShader(shader);
        shader.uniforms.uGlutStaerke = glutStaerke; shader.uniforms.uGlutFarbe = glutFarbe;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGlut;\nvarying float vGlut;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlut = aGlut;");
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlut;\nuniform float uGlutStaerke;\nuniform vec3 uGlutFarbe;")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlutFarbe * vGlut * vGlut * uGlutStaerke;");
      };
      gangMat.customProgramCacheKey = () => "hoehlengang";
      const gang = new THREE.Mesh(geo, gangMat);
      gang.receiveShadow = true; gang.name = "hoehlengang";
      gruppe.add(gang);
      // schwarze Schale dahinter (größer als die Öffnung, 1 m hinter der Wandfläche)
      const g = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      g.rotateX(-Math.PI / 2);                       // Öffnung zeigt nach +Z (ins Tal)
      g.scale(17, 27, 30);
      const inneres = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.BackSide }));
      const ip = P(0, 0, -2.6);
      inneres.position.set(ip.x, y0 + 0.2, ip.z);
      inneres.rotation.order = "YXZ";
      inneres.rotation.y = yaw;
      inneres.rotation.x = -0.34;                    // Öffnung lehnt sich zurück wie die Felswand (36 m auf 13 m)
      gruppe.add(inneres);
      var tunnelGlut = glutStaerke;
    }
    // Leuchten: weicher Schein vor dem Maul (leuchGeo wird nicht gezeichnet, bleibt aber stehen: three zieht für seine Kennung Zufallszahlen, sonst wäre es eine andere Welt)
    const leuchGeo = new THREE.CircleGeometry(4.5, 18);
    const lp = P(0, 0, -22);
    leuchGeo.rotateY(yaw);
    leuchGeo.translate(lp.x, y0 + 7, lp.z);
    const scheinGeo = new THREE.PlaneGeometry(MAUL_BREIT - 4, MAUL_HÖHE - 4);
    const sp = P(0, 0, -15);
    scheinGeo.rotateY(yaw);
    scheinGeo.translate(sp.x, y0 + MAUL_HÖHE / 2 - 2, sp.z);
    const leuchten = new THREE.Mesh(
      scheinGeo.toNonIndexed(),
      dunstAdditiv(new THREE.MeshBasicMaterial({
        map: feuerscheinFarbe(feuer), color: feuer ? 0xff7838 : 0x86c8ff,
        transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
      }))
    );
    leuchten.renderOrder = 9;
    gruppe.add(leuchten);

    // ---- Einstiegspunkt IM Maul + Kollisionsmitte
    const ausgangP = P(0, 0, 1.5);
    const einstieg = { pos: new THREE.Vector3(ausgangP.x, y0 + 9, ausgangP.z), yaw };
    const kollP = P(0, 0, -10);          // 20.12.: Maul sitzt in der Wand – der Zylinder reicht nur noch bis an ihren Fuß

    hoehlen[art] = {
      art,
      pos: new THREE.Vector3(ort.x, y0, ort.z),
      ausgang: einstieg.pos.clone(),
      nest: new THREE.Vector3(vp.x, nestY, vp.z),
      nester,                       // alle Nestplätze des Horsts (Platz 0 = nest)
      tunnelGlut,                   // Glutschein tief im Felsgang (flackert, aktualisiere)
      // Claude 20.12.: früherer Nestplatz im Tal – dort bleibt das Katapult stehen (Alex: „Katapult kann bleiben, wo es ist“)
      katapultAnker: (() => { const k = P(11, 0, 14 + HÖHLEN_RADIUS - HÖHLEN_RADIUS_ALT); return new THREE.Vector3(k.x, 0, k.z); })(),
      orientierung: yaw,
      kollisionsMitte: new THREE.Vector3(kollP.x, y0, kollP.z),
      kollisionsRadius: 11,
      kollisionsKugeln,
      leuchten,
      rauchQuelle: P(0, 0, 1),
    };

    // ---- Art-Eigenheiten
    if (!feuer) {
      // ---- Wasserfall: drei gewölbte Schleier (eigener Shader), fällt im Bogen von der Kante ins Becken
      const fallUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]);
      const fallMaterial = (tempo, helligkeit, versatz) => new THREE.ShaderMaterial({
        uniforms: Object.assign(THREE.UniformsUtils.merge([fallUniforms, { tempo: { value: tempo }, hell: { value: helligkeit }, versatz: { value: versatz } }]), { uHelle: LICHT.uHelle }),       // nachts nicht leuchtend
        vertexShader: `
          uniform float zeit; uniform float versatz;
          varying vec2 vUv;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(uv.y * 9.0 + zeit * 3.0 + versatz) * 0.25 * (1.0 - uv.y);   // leichtes Flattern
            vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          uniform float zeit; uniform float tempo; uniform float hell; uniform float versatz; uniform float uHelle;
          varying vec2 vUv;
          #include <fog_pars_fragment>
          float h(float n) { return fract(sin(n) * 43758.5453); }
          float rausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            float a = h(i.x + i.y * 57.0), b = h(i.x + 1.0 + i.y * 57.0), c = h(i.x + (i.y + 1.0) * 57.0), d = h(i.x + 1.0 + (i.y + 1.0) * 57.0);
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
          void main() {
            float y = vUv.y;                                   // 1 = oben (Kante), 0 = unten
            vec2 q = vec2(vUv.x * 14.0 + versatz, y * 6.0 + zeit * tempo);
            float schliere = rausch(q) * 0.6 + rausch(q * vec2(2.3, 1.7) + 4.0) * 0.4;
            float schaum = smoothstep(0.82, 1.0, y) + smoothstep(0.22, 0.0, y);    // oben Abbruchkante, unten Aufprall
            float weiss = clamp(schliere * 0.9 + schaum * 0.9, 0.0, 1.0);
            vec3 farbe = mix(vec3(0.42, 0.66, 0.86), vec3(0.95, 0.98, 1.0), weiss) * hell * mix(vec3(0.20, 0.26, 0.38), vec3(1.0), uHelle);
            float rand = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);   // weiche Seiten
            float alpha = (0.45 + 0.5 * weiss) * rand * (0.7 + 0.3 * schliere);
            gl_FragColor = vec4(farbe, alpha);
            #include <fog_fragment>
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      });
      // gewölbte Fallfläche: verlässt die Kante waagrecht und fällt dann (Bogen)
      const fallGeo = (breite, hoehe, vorlauf) => {
        const g = new THREE.PlaneGeometry(breite, hoehe, 6, 28);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const t = (hoehe / 2 - pos.getY(i)) / hoehe;          // 0 oben … 1 unten
          pos.setZ(i, vorlauf * Math.sqrt(t) * 1.0);           // ballistischer Bogen
          pos.setX(i, pos.getX(i) * (0.85 + 0.45 * t));        // unten breiter
        }
        g.computeVertexNormals();
        return g;
      };
      const kante = P(-29, 0, -12.5);          // (Bezug) Abbruchkante oben an der Felswand links vom Maul
      // Fallhöhe aus dem Gelände: die Rinne des Gletscherbachs (baeche.js) erreicht hier die Oberkante der Wand
      const fallHoehe = Math.max(18, hohen.hill(kante.x, kante.z) - y0 - 1.0);
      const schleier = [];
      for (const [breite, vorlauf, tempo, hell, vers, tiefe] of [[14, 14.0, 1.5, 0.82, 0.0, -0.6], [11.5, 15.0, 2.1, 1.0, 3.1, 0], [8.5, 15.8, 2.8, 1.08, 6.7, 0.5]]) {
        const m = new THREE.Mesh(fallGeo(breite, fallHoehe, vorlauf), fallMaterial(tempo, hell, vers));
        const k = P(-29, 0, -13.5 + tiefe);
        m.position.set(k.x, y0 + fallHoehe / 2 + 1.2, k.z);
        m.rotation.y = yaw;
        m.renderOrder = 8;
        gruppe.add(m);
        schleier.push(m);
      }
      // (der Zulauf oben – Schmelzwasser aus dem Gletschersee – kommt aus baeche.js)
      // Becken mit Wellenringen
      const bp = P(-29, 0, 7);
      const beckenGeo = new THREE.CircleGeometry(12.5, 36);
      beckenGeo.rotateX(-Math.PI / 2);
      const beckenMat = new THREE.ShaderMaterial({
        uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]), { uHelle: LICHT.uHelle }),
        vertexShader: `varying vec2 vUv;
          #include <fog_pars_vertex>
          void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `uniform float zeit; uniform float uHelle; varying vec2 vUv;
          #include <fog_pars_fragment>
          void main() { vec2 c = vUv - 0.5; c.y -= 0.18;                     // Aufprallpunkt unter dem Fall (v = 1 liegt am Fels; der Schaum saß 15 m davor, 24.12.)
            float r = length(c); float ring = 0.5 + 0.5 * sin(r * 42.0 - zeit * 4.0);
            float schaum = smoothstep(0.22, 0.0, r);
            vec3 farbe = mix(vec3(0.12, 0.42, 0.58), vec3(0.75, 0.9, 0.98), ring * 0.25 * smoothstep(0.7, 0.0, r) + schaum * 0.8);
            float rand = smoothstep(0.5, 0.44, length(vUv - 0.5));
            gl_FragColor = vec4(farbe * mix(vec3(0.20, 0.26, 0.38), vec3(1.0), uHelle), 0.9 * rand);
            #include <fog_fragment>
          }`,
        transparent: true, depthWrite: false, fog: true,
      });
      const becken = new THREE.Mesh(beckenGeo, beckenMat);
      becken.position.set(bp.x, Math.max(hohen.hill(bp.x, bp.z), y0) + 0.25, bp.z);
      becken.rotation.y = yaw;
      becken.renderOrder = 7;
      gruppe.add(becken);
      const aufprall = P(-29, 0, 2.5);
      hoehlen[art].fallMaterialien = [...schleier.map(m => m.material), beckenMat];   // (baeche.js hängt das Bachwasser an)
      hoehlen[art].becken = becken.position.clone();
      hoehlen[art].fallPos = new THREE.Vector3(aufprall.x, becken.position.y + 0.2, aufprall.z);
    } else {
      // Lavastrom: aus der Mulde über die Schwelle ins Freie, glühende Risse in dunkler Kruste (wandert langsam)
      const lavaTextur = erzeugeLavaTextur();
      const lg = new THREE.PlaneGeometry(5.5, 30, 1, 10);
      lg.rotateX(-Math.PI / 2);
      const lpos = lg.attributes.position;
      for (let i = 0; i < lpos.count; i++) {
        const f = lpos.getZ(i);                       // -15 … 15 (+Z = hinaus; nach vorn breiter – lief bis 24.12. verkehrt herum in den Berg)
        lpos.setX(i, lpos.getX(i) * (0.7 + 0.5 * (f + 15) / 30) + Math.sin(f * 0.25) * 1.2);
      }
      const lmp = P(0, 0, -11);                       // 20.12.: endet an der Schwelle – ab dort übernimmt der Lavastrom (baeche.js)
      const lava = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: lavaTextur, color: 0xffffff, transparent: true, opacity: 1 }));
      lava.position.set(lmp.x, y0 + 0.65, lmp.z);
      lava.rotation.y = yaw;
      gruppe.add(lava);
      hoehlen[art].lava = lava;
      hoehlen[art].lavaTextur = lavaTextur;
    }
  }

  // ---- Animation: Leuchten-Puls, Wasserfall, Glutfunken, Rauch, Lava
  let zeit = 0;
  let funkenAkk = 0, rauchAkk = 0;
  const feuerBasis = 0.3;
  function aktualisiere(dt) {
    zeit += dt;
    const fw = hoehlen.feuer, wa = hoehlen.wasser;
    // Puls der Maul-Leuchten (Feuer unruhiger)
    fw.leuchten.material.opacity = (feuerBasis + 0.16) *
      (0.8 + 0.25 * Math.abs(Math.sin(zeit * 3.1) * 0.6 + Math.sin(zeit * 7.3) * 0.4));
    wa.leuchten.material.opacity = 0.3 + 0.1 * Math.sin(zeit * 1.3);
    if (fw.lavaTextur) { fw.lavaTextur.offset.y = (fw.lavaTextur.offset.y + dt * 0.05) % 1;
      fw.lava.material.color.setScalar(0.85 + 0.15 * Math.sin(zeit * 2.2)); }
    // Wasserfall läuft
    for (const h of Object.values(hoehlen)) if (h.tunnelGlut) h.tunnelGlut.value = h.art === "feuer" ? 0.85 + 0.15 * Math.sin(zeit * 2.2) + 0.07 * Math.sin(zeit * 7.1) : 0.8 + 0.2 * Math.sin(zeit * 1.3);
    // Wasser und Lava der Bäche (baeche.js) laufen mit derselben Zeit
    for (const h of Object.values(hoehlen)) if (h.zeitMaterialien) for (const m of h.zeitMaterialien) m.uniforms.zeit.value = zeit;
    if (wa.fallMaterialien) {
      for (const m of wa.fallMaterialien) m.uniforms.zeit.value = zeit;
      // Gischt am Becken (sparsam, kollidiert nicht)
      for (let n = 0; n < 4; n++) if (Math.random() < dt * 18) {
        const p = wa.fallPos;
        partikel.gischt.spawn({
          x: p.x + (Math.random() - 0.5) * 7, y: p.y + 0.3 + Math.random() * 1.5,
          z: p.z + (Math.random() - 0.5) * 5,
          vx: (Math.random() - 0.5) * 2.4, vy: 1.5 + Math.random() * 3, vz: (Math.random() - 0.5) * 2.4 + 0.8,
          groesse: 0.9 + Math.random() * 1.2, grow: 2.6, leben: 1.0 + Math.random() * 1.2,
          r: 0.85, g: 0.93, b: 0.98, r1: 0.9, g1: 0.95, b1: 1,
          deckkraft: 0.55, fadeStart: 0.4, ohneKollision: true,
        });
      }
    }
    // Glutfunken aus dem Feuermaul (additiv, steigen auf)
    funkenAkk += dt * 7;
    while (funkenAkk >= 1) {
      funkenAkk -= 1;
      const p = fw.pos;
      partikel.feuer.spawn({
        x: p.x + (Math.random() - 0.5) * 16, y: p.y + 2 + Math.random() * 12,
        z: p.z + (Math.random() - 0.5) * 4,
        vx: (Math.random() - 0.5) * 1.4, vy: 2.6 + Math.random() * 3.0, vz: (Math.random() - 0.5) * 1.4,
        groesse: 0.14 + Math.random() * 0.18, grow: -0.15, leben: 1.2 + Math.random() * 1.2,
        r: 1, g: 0.6, b: 0.2, r1: 0.7, g1: 0.15, b1: 0.02,
        deckkraft: 0.9, fadeStart: 0.3, ohneKollision: true,
      });
    }
    // dunkler Rauch über dem Maul (nicht IM Maul – verdeckt sonst den
    // Blick ins Innere bzw. den Wiedereinstieg)
    rauchAkk += dt * 2.5;
    while (rauchAkk >= 1) {
      rauchAkk -= 1;
      const p = fw.pos;
      const q = fw.rauchQuelle;
      partikel.dampf.spawn({
        x: q.x + (Math.random() - 0.5) * 8, y: p.y + 19 + Math.random() * 2,     // am oberen Rand des Mauls
        z: q.z + (Math.random() - 0.5) * 3,
        vx: (Math.random() - 0.5) * 0.8, vy: 1.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.8,
        groesse: 1.6 + Math.random() * 1.2, grow: 2.6, leben: 2.6 + Math.random() * 1.6,
        r: 0.3, g: 0.28, b: 0.27, r1: 0.5, g1: 0.48, b1: 0.47,
        deckkraft: 0.3, fadeStart: 0.25, ohneKollision: true,
      });
    }
  }

  // ---- Kollision: Zylinder ums Maul (der Berg selbst kommt aus hill())
  let kListe = null, kInnen2 = 0;      // Claude 23.12.: Liste und innerster Abstand einmal; mitten im Tal gibt es keinen Höhlenfels (gleiches Ergebnis)
  function kollidiert(p) {
    if (!kListe) { kListe = Object.values(hoehlen); let i = Infinity; for (const h of kListe) { i = Math.min(i, Math.hypot(h.kollisionsMitte.x, h.kollisionsMitte.z) - h.kollisionsRadius); for (const k of h.kollisionsKugeln || []) i = Math.min(i, Math.hypot(k.mitte.x, k.mitte.z) - k.r); } kInnen2 = Math.max(0, i - 1) ** 2; }
    if (p.x * p.x + p.z * p.z < kInnen2) return null;
    for (const h of kListe) {
      const dx = p.x - h.kollisionsMitte.x, dz = p.z - h.kollisionsMitte.z;
      const r = h.kollisionsRadius;
      if (dx * dx + dz * dz < r * r &&
          p.y < h.pos.y + MAUL_HÖHE + 6) {      // nur das Maul – darüber gilt die Felswand aus hill() (24.12.: ragte 14 m unsichtbar in die Luft)
        return h;
      }
      // die einzelnen Felsmassen des Portals
      for (const k of h.kollisionsKugeln || []) {
        const ax = p.x - k.mitte.x, ay = p.y - k.mitte.y, az = p.z - k.mitte.z;
        if (ax * ax + ay * ay + az * az < k.r * k.r) return h;
      }
    }
    return null;
  }

  // Drachen aus Felsmassen hinausdrücken (radial aus der Kugel); true, wenn verschoben wurde
  function ausdruecken(p, abstand = 3.5) {
    let bewegt = false;
    for (const h of Object.values(hoehlen)) {
      for (const k of h.kollisionsKugeln || []) {
        const ax = p.x - k.mitte.x, ay = p.y - k.mitte.y, az = p.z - k.mitte.z;
        const d2 = ax * ax + ay * ay + az * az, rr = k.r + abstand;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 0.001;
          p.x = k.mitte.x + ax / d * rr; p.y = k.mitte.y + ay / d * rr; p.z = k.mitte.z + az / d * rr;
          bewegt = true;
        }
      }
    }
    return bewegt;
  }

  function info() {
    const out = {};
    for (const [art, h] of Object.entries(hoehlen)) {
      out[art] = {
        pos: h.pos.toArray(),
        ausgang: h.ausgang.toArray(),
        nest: h.nest.toArray(),
      };
    }
    return out;
  }

  return { hoehlen, aktualisiere, kollidiert, ausdruecken, info };
}