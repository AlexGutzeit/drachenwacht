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
import { mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
import { HÖHLEN_ORTE, nurOptik } from "./welt.js";
import { texturiereFels } from "./landschaft.js";
// weitere Nestplätze vor dem Eingang: [seitlich u, vorwärts f, Höhe des Felsvorsprungs] (Platz 0 = (11, 14), 6 m)
const NEST_PLAETZE = [[-10, 18, 5], [-30, 24, 7], [2, 34, 4.5], [-20, 42, 4], [22, 34, 5.5]];

const MAUL_BREIT = 25;        // lichte Weite des Mauls
const MAUL_HÖHE = 20;         // lichte Höhe des Mauls
const WAND_HÖHE = 42;         // Höhe des Felsportals (Kollision, Rauch)
const PORTAL_RADIUS = 15;     // Kollisionszylinder ums Maul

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
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i,
      pos.getX(i) * (0.8 + zufall() * 0.5),
      pos.getY(i) * (0.7 + zufall() * 0.5),
      pos.getZ(i) * (0.8 + zufall() * 0.5));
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

  // Wasserfall-Textur (läuft über uv.offset)
  function erzeugeFallTextur() {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "rgba(120,175,225,0.8)";
    g.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 64, w = 1 + Math.random() * 4;
      const y = Math.random() * 128, h = 10 + Math.random() * 40;
      g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.45})`;
      g.fillRect(x, y, w, h);
      g.fillStyle = `rgba(60,120,180,${0.15 + Math.random() * 0.3})`;
      g.fillRect((x + 7) % 64, (y + 30) % 128, w * 0.7, h * 0.8);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
    return t;
  }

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
      const ng = g.toNonIndexed();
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
    // Pfeiler links/rechts (lichte Weite ~24 m)
    for (const s of [-1, 1]) {
      felsmasse(s * 19, 9, -3, 8.5, 15, 9);
      felsmasse(s * 23, 25, -7, 11, 12, 10);
      felsmasse(s * 33, 7, -7, 12, 11, 12);
      felsmasse(s * 42, 4, -12, 11, 9, 13, 0.25);
      felsmasse(s * 14, 2, 3, 4, 3.5, 4, 0.3);          // Fußfelsen am Maul
    }
    // Sturz über dem Maul
    felsmasse(0, 29, -5, 19, 9, 10);
    felsmasse(-9, 24, -2, 8, 6, 7, 0.28);
    felsmasse(9, 24.5, -2, 8, 6, 7, 0.28);
    // hintere Füllmassen: schließen die Lücke zum ansteigenden Massiv (kein flacher Boden sichtbar)
    felsmasse(0, 26, -20, 30, 22, 14, 0.18);
    felsmasse(-26, 18, -18, 15, 20, 14, 0.2);
    felsmasse(26, 18, -18, 15, 20, 14, 0.2);
    felsmasse(0, 48, -28, 26, 18, 16, 0.2);
    felsmasse(-20, 40, -26, 16, 16, 14, 0.22);
    felsmasse(20, 40, -26, 16, 16, 14, 0.22);
    if (!feuer) {
      // Kluft für den Wasserfall: Felsrippe dahinter bis oben, Abbruchkante, seitliche Wangen, Bachbett oben
      felsmasse(-29, 17, -5, 7, 19, 6.5, 0.16);         // Rippe hinter dem Fall (Wasser läuft an ihr hinab)
      felsmasse(-29, 34.5, -1.5, 6.5, 2.4, 6, 0.12);    // Abbruchkante (flacher Vorsprung)
      felsmasse(-35, 24, -2, 5, 15, 6, 0.2);            // linke Wange
      felsmasse(-23.5, 30, -2.5, 4.5, 9, 5.5, 0.2);     // rechte Wange
      felsmasse(-29, 33, -12, 9, 5, 9, 0.15);           // Bachbett-Fels oben (Wasser kommt von hinten)
    }
    // Drachenhorst (Claude 10.12., Alex: alle Drachen sollen nebeneinander Platz haben): mehrere Nester auf Felsvorsprüngen
    // im Bogen vor dem Eingang, ~20 m auseinander (Spannweite ~18 m). Platz 0 = bisheriges Nest (Spieler, Startansicht);
    // rechts davon bleibt Platz fürs Katapult (katapult.js stellt es 26–44 m rechts neben Platz 0).
    const vp = P(11, 0, 14);
    felsmasse(11, 2.2, 14, 5.2, 4.2, 5.2, 0.15);
    const nestY = y0 + 6.1;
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
    // dunkler Felsboden im Maul
    {
      const b = P(0, 0, -4);
      const g = new THREE.CylinderGeometry(13, 14, 0.6, 14);
      g.scale(1, 1, 0.9); g.translate(b.x, y0 + 0.3, b.z);
      teile.push(teileFarbe(g, feuer ? 0x1a0f0a : 0x1f2427));
    }
    if (!feuer) {
      // moosige, nasse Steine am Becken
      for (let i = 0; i < 7; i++) {
        const b = P(-30 + (zufall() - 0.5) * 10, 0, 6 + zufall() * 10);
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
        const ng = g.toNonIndexed(); ng.computeVertexNormals();
        const p2 = ng.attributes.position, n2 = ng.attributes.normal, farben = new Float32Array(p2.count * 3);
        for (let i = 0; i < p2.count; i += 3) {
          const c = felsFarbe(p2.getY(i) - y0, (n2.getY(i) + n2.getY(i + 1) + n2.getY(i + 2)) / 3, hzf());
          for (let j = 0; j < 3; j++) { farben[(i + j) * 3] = c.r; farben[(i + j) * 3 + 1] = c.g; farben[(i + j) * 3 + 2] = c.b; }
        }
        ng.setAttribute("color", new THREE.BufferAttribute(farben, 3));
        ng.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(p2.count * 2), 2));
        zier.push(ng);
      };
      // Felsplatten: hochkant, leicht nach hinten gelehnt, quer zur Blickrichtung aus dem Tal
      for (let i = 0; i < 34; i++) {
        const u = (hzf() - 0.5) * 150, f = -16 - hzf() * 46;
        if (Math.abs(u) < 34 && f > -34) continue;                       // das Portal selbst bleibt frei
        const b = P(u, 0, f), bh = boden(b.x, b.z);
        if (bh < y0 + 6) continue;                                        // nur am Hang, nicht auf der Talsohle
        const br = 6 + hzf() * 9, ho2 = 7 + hzf() * 12, ti = 3.5 + hzf() * 4.5;
        const g = new THREE.IcosahedronGeometry(1, 1);
        g.scale(br, ho2, ti);
        g.rotateX(-0.12 - hzf() * 0.22); g.rotateZ((hzf() - 0.5) * 0.3); g.rotateY(yaw + (hzf() - 0.5) * 0.8);
        brocken(g, b.x, bh + ho2 * 0.2, b.z);
      }
      // Geröll am Fuß der Flanken (kleine Brocken, halb im Boden)
      for (let i = 0; i < 70; i++) {
        const seite = hzf() < 0.5 ? -1 : 1, u = seite * (26 + hzf() * 62), f = 16 - hzf() * 52;
        if (NEST_PLAETZE.some(([nu, nf]) => Math.hypot(nu - u, nf - f) < 8)) continue;
        if (feuer && u > 20 && u < 70 && f > 0) continue;                 // Platz des Katapults frei lassen
        const b = P(u, 0, f), gr = 0.5 + hzf() * hzf() * 2.6;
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

    // ---- Höhleninneres: tiefe Mulde (Halbellipsoid), innen von dämmrig am Rand zu schwarz in der Tiefe
    {
      const g = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2);
      g.rotateX(-Math.PI / 2);                       // Öffnung zeigt nach +Z (ins Tal)
      g.scale(12.5, 19, 16);
      const pos = g.attributes.position;
      const farben = new Float32Array(pos.count * 3);
      const rand = new THREE.Color(feuer ? 0x3a1608 : 0x1e2a33), tief = new THREE.Color(feuer ? 0x0c0302 : 0x010205);
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.clamp(-pos.getZ(i) / 16, 0, 1);    // 0 = Rand, 1 = ganz hinten
        const c = rand.clone().lerp(tief, Math.pow(t, 0.6));
        farben[i * 3] = c.r; farben[i * 3 + 1] = c.g; farben[i * 3 + 2] = c.b;
        if (pos.getY(i) < 0) pos.setY(i, 0);         // flacher Boden
      }
      g.setAttribute("color", new THREE.BufferAttribute(farben, 3));
      const inneres = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
      const ip = P(0, 0, -1);
      inneres.position.set(ip.x, y0 + 0.2, ip.z);
      inneres.rotation.y = yaw;
      gruppe.add(inneres);
    }
    // Leuchten: Kern tief im Inneren + weicher Schein vor dem Maul (ein additives Mesh)
    const leuchGeo = new THREE.CircleGeometry(4.5, 18);
    const lp = P(0, 0, -13);
    leuchGeo.rotateY(yaw);
    leuchGeo.translate(lp.x, y0 + 7, lp.z);
    const scheinGeo = new THREE.PlaneGeometry(MAUL_BREIT - 4, MAUL_HÖHE - 4);
    const sp = P(0, 0, -2);
    scheinGeo.rotateY(yaw);
    scheinGeo.translate(sp.x, y0 + MAUL_HÖHE / 2 - 2, sp.z);
    const leuchten = new THREE.Mesh(
      mergeGeometries([leuchGeo.toNonIndexed(), scheinGeo.toNonIndexed()]),
      new THREE.MeshBasicMaterial({
        map: feuerscheinFarbe(feuer), color: feuer ? 0xff7838 : 0x86c8ff,
        transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    leuchten.renderOrder = 9;
    gruppe.add(leuchten);

    // ---- Einstiegspunkt IM Maul + Kollisionsmitte
    const ausgangP = P(0, 0, 1.5);
    const einstieg = { pos: new THREE.Vector3(ausgangP.x, y0 + 9, ausgangP.z), yaw };
    const kollP = P(0, 0, -6);

    hoehlen[art] = {
      art,
      pos: new THREE.Vector3(ort.x, y0, ort.z),
      ausgang: einstieg.pos.clone(),
      nest: new THREE.Vector3(vp.x, nestY, vp.z),
      nester,                       // alle Nestplätze des Horsts (Platz 0 = nest)
      orientierung: yaw,
      kollisionsMitte: new THREE.Vector3(kollP.x, y0, kollP.z),
      kollisionsRadius: PORTAL_RADIUS,
      kollisionsKugeln,
      leuchten,
      rauchQuelle: P(0, 0, -6),
    };

    // ---- Art-Eigenheiten
    if (!feuer) {
      // ---- Wasserfall: drei gewölbte Schleier (eigener Shader), fällt im Bogen von der Kante ins Becken
      const fallUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]);
      const fallMaterial = (tempo, helligkeit, versatz) => new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([fallUniforms, { tempo: { value: tempo }, hell: { value: helligkeit }, versatz: { value: versatz } }]),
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
          uniform float zeit; uniform float tempo; uniform float hell; uniform float versatz;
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
            vec3 farbe = mix(vec3(0.42, 0.66, 0.86), vec3(0.95, 0.98, 1.0), weiss) * hell;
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
      const kante = P(-29, 0, 3);              // (Bezug) Abbruchkante auf der Rippe links vom Maul
      const fallHoehe = 34;
      const schleier = [];
      for (const [breite, vorlauf, tempo, hell, vers, tiefe] of [[9, 5.5, 1.5, 0.82, 0.0, -0.6], [7.5, 6.5, 2.1, 1.0, 3.1, 0], [5.5, 7.2, 2.8, 1.08, 6.7, 0.5]]) {
        const m = new THREE.Mesh(fallGeo(breite, fallHoehe, vorlauf), fallMaterial(tempo, hell, vers));
        const k = P(-29, 0, 2 + tiefe);
        m.position.set(k.x, y0 + fallHoehe / 2 + 1.2, k.z);
        m.rotation.y = yaw;
        m.renderOrder = 8;
        gruppe.add(m);
        schleier.push(m);
      }
      // Bach oben: fließt über den Fels zur Abbruchkante
      {
        const bg = new THREE.PlaneGeometry(4.2, 14, 4, 8);
        const bpos = bg.attributes.position;
        for (let i = 0; i < bpos.count; i++) bpos.setZ(i, 0.35 * Math.sin(bpos.getX(i) * 1.2));   // leicht gewölbt
        const bach = new THREE.Mesh(bg, fallMaterial(1.2, 0.95, 9.3));
        const bm = P(-29, 0, -6);
        bach.position.set(bm.x, y0 + 36.6, bm.z);
        bach.rotation.order = "YXZ";
        bach.rotation.y = yaw;
        bach.rotation.x = -Math.PI / 2 + 0.12;         // flach, leicht zur Kante geneigt; uv.y=1 hinten → fließt nach vorn
        bach.renderOrder = 8;
        gruppe.add(bach);
        schleier.push(bach);
      }
      // Becken mit Wellenringen
      const bp = P(-29, 0, 12);
      const beckenGeo = new THREE.CircleGeometry(9, 32);
      beckenGeo.rotateX(-Math.PI / 2);
      const beckenMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]),
        vertexShader: `varying vec2 vUv;
          #include <fog_pars_vertex>
          void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `uniform float zeit; varying vec2 vUv;
          #include <fog_pars_fragment>
          void main() { vec2 c = vUv - 0.5; c.y += 0.32;                     // Aufprallpunkt Richtung Fels
            float r = length(c); float ring = 0.5 + 0.5 * sin(r * 42.0 - zeit * 4.0);
            float schaum = smoothstep(0.22, 0.0, r);
            vec3 farbe = mix(vec3(0.12, 0.42, 0.58), vec3(0.75, 0.9, 0.98), ring * 0.25 * smoothstep(0.7, 0.0, r) + schaum * 0.8);
            float rand = smoothstep(0.5, 0.44, length(vUv - 0.5));
            gl_FragColor = vec4(farbe, 0.9 * rand);
            #include <fog_fragment>
          }`,
        transparent: true, depthWrite: false, fog: true,
      });
      const becken = new THREE.Mesh(beckenGeo, beckenMat);
      becken.position.set(bp.x, Math.max(hohen.hill(bp.x, bp.z), y0) + 0.25, bp.z);
      becken.rotation.y = yaw;
      becken.renderOrder = 7;
      gruppe.add(becken);
      const aufprall = P(-29, 0, 3 + 7);
      hoehlen[art].fallMaterialien = [...schleier.map(m => m.material), beckenMat];
      hoehlen[art].becken = becken.position.clone();
      hoehlen[art].fallPos = new THREE.Vector3(aufprall.x, becken.position.y + 0.2, aufprall.z);
    } else {
      // Lavastrom: aus der Mulde über die Schwelle ins Freie, glühende Risse in dunkler Kruste (wandert langsam)
      const lavaTextur = erzeugeLavaTextur();
      const lg = new THREE.PlaneGeometry(5.5, 30, 1, 10);
      lg.rotateX(-Math.PI / 2);
      const lpos = lg.attributes.position;
      for (let i = 0; i < lpos.count; i++) {
        const f = -lpos.getZ(i);                       // -15 … 15 (vorwärts)
        lpos.setX(i, lpos.getX(i) * (0.7 + 0.5 * (f + 15) / 30) + Math.sin(f * 0.25) * 1.2);
      }
      const lmp = P(0, 0, 4);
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
    if (fw.lavaTextur) { fw.lavaTextur.offset.y = (fw.lavaTextur.offset.y - dt * 0.05) % 1;
      fw.lava.material.color.setScalar(0.85 + 0.15 * Math.sin(zeit * 2.2)); }
    // Wasserfall läuft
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
        x: q.x + (Math.random() - 0.5) * 8, y: p.y + WAND_HÖHE + Math.random() * 2,
        z: q.z + (Math.random() - 0.5) * 3,
        vx: (Math.random() - 0.5) * 0.8, vy: 1.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.8,
        groesse: 1.6 + Math.random() * 1.2, grow: 2.6, leben: 2.6 + Math.random() * 1.6,
        r: 0.3, g: 0.28, b: 0.27, r1: 0.5, g1: 0.48, b1: 0.47,
        deckkraft: 0.3, fadeStart: 0.25, ohneKollision: true,
      });
    }
  }

  // ---- Kollision: Zylinder ums Maul (der Berg selbst kommt aus hill())
  function kollidiert(p) {
    for (const h of Object.values(hoehlen)) {
      const dx = p.x - h.kollisionsMitte.x, dz = p.z - h.kollisionsMitte.z;
      const r = h.kollisionsRadius;
      if (dx * dx + dz * dz < r * r &&
          p.y < hohen.hill(h.kollisionsMitte.x, h.kollisionsMitte.z) + WAND_HÖHE + 8) {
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