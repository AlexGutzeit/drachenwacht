// stadt-zierde.js – Claude 12.12.2026: Zierwerk in der Stadt, damit sie nicht wie ein Park mit einzelnen Häusern wirkt:
// Marktstände um den Brunnen, Gärten mit Zaun und Beeten hinter den Häusern, Fässer/Kisten/Heuballen, Karren.
// NUR Optik: nichts davon brennt, kollidiert oder zählt – alles steckt in EINEM Netz (ein Zeichenaufruf).
// Eigener Zufall (fester Startwert), damit die übrige Welt exakt gleich bleibt wie vorher.
import * as THREE from "three";
import { erzeugeZufall } from "./zufall.js";

// Claude 23.12.: Im Browser zeichnet stadtleben.js echte Bäume und Gartenpflanzen an dieselben Stellen; hier werden dann nur die Orte
// gesammelt (Ablauf und Zufallsfolge bleiben gleich, die alten Kugeln und Würfel kommen nicht ins Netz).
const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);

const HOLZ = 0xb08a58, HOLZ_DUNKEL = 0x8f6e46, ERDE = 0x4f3b28, STROH = 0xcdb25a, EISEN = 0x3d3d40;
const TUCH = [[0xc2402e, 0xf1e9d8], [0x2f6fa8, 0xf1e9d8], [0x3f8a4a, 0xf1e9d8], [0xd9a52b, 0x8a3a22], [0x7a4a9a, 0xf1e9d8]];
const GRUEN = [0x4f8a3a, 0x6aa04a, 0x3f7a35, 0x8aa84a, 0xb04a3a, 0xd8c24a];

export function baueStadtZierde({ gruppe, hohen, haeuser, markt, aufWeg, mauerRadius = 145 }) {
  const z = erzeugeZufall(90210), baeume = [], kraut = [];
  const pos = [], norm = [], farbe = [];
  const c = new THREE.Color(), m = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  const q = new THREE.Quaternion(), e = new THREE.Euler();

  /** Geometrie mit Lage und Farbe in die Sammel-Listen schreiben. */
  function hinzu(geo, x, y, zz, rotY, hex, kipp = 0, schatten = 1, nurOrt = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    e.set(kipp, rotY, 0, "YXZ"); q.setFromEuler(e);
    m.compose(v.set(x, y, zz), q, new THREE.Vector3(1, 1, 1));
    nm.getNormalMatrix(m);
    c.setHex(hex); c.setRGB(c.r ** 1.45, c.g ** 1.45, c.b ** 1.45);      // verwittert, gedeckt (three rechnet selbst nach linear um; bis 24.12. geschah das doppelt – zu dunkel und zu rot)
    const f = 0.92 + z.naechste() * 0.16;                       // leichte Helligkeitsstreuung je Teil
    if (nurOrt && IM_BROWSER) return;
    const p = g.attributes.position, nn = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      n.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize(); norm.push(n.x, n.y, n.z);
      farbe.push(c.r * f * schatten, c.g * f * schatten, c.b * f * schatten);
    }
  }
  const kasten = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const walze = (r, h, seg = 8) => new THREE.CylinderGeometry(r, r, h, seg);
  const boden = (x, zz) => Math.max(hohen.hill(x, zz), 0);
  /** frei = nicht auf Weg, nicht an einem Haus, innerhalb der Mauer */
  function frei(x, zz, rand = 3) {
    if (Math.hypot(x, zz) > mauerRadius - 9) return false;
    if (aufWeg && aufWeg(x, zz)) return false;
    for (const h of haeuser) if (Math.hypot(x - h.position.x, zz - h.position.z) < (h.halbmesser || 4) + rand) return false;
    return true;
  }

  // ---------------------------------------------------------- Marktstände
  const G_PFOSTEN = kasten(0.16, 2.5, 0.16), G_TISCH = kasten(3.6, 0.14, 1.5), G_BAHN = kasten(0.48, 0.06, 2.5);
  const G_KISTE = kasten(0.8, 0.6, 0.8), G_FASS = walze(0.5, 1.1, 10), G_BALLEN = walze(0.7, 1.2, 10);
  const staende = [];      // Orte der Marktstände (die Bewohner gehen darum herum)
  function stand(x, zz, rot, tuch) {
    const y = boden(x, zz), cs = Math.cos(rot), sn = Math.sin(rot);
    const ort = (lx, lz) => [x + lx * cs + lz * sn, zz - lx * sn + lz * cs];
    for (const [lx, lz] of [[-1.8, -0.9], [1.8, -0.9], [-1.8, 0.9], [1.8, 0.9]]) { const [px, pz] = ort(lx, lz); hinzu(G_PFOSTEN, px, y + 1.25, pz, rot, HOLZ_DUNKEL); }
    hinzu(G_TISCH, x, y + 1.0, zz, rot, HOLZ);
    // gestreiftes Tuchdach, nach vorn geneigt
    for (let i = 0; i < 8; i++) { const [px, pz] = ort(-1.68 + i * 0.48, 0); hinzu(G_BAHN, px, y + 2.62, pz, rot, tuch[i % 2], 0.16); }
    // Ware auf dem Tisch
    for (let i = 0; i < 5; i++) { const [px, pz] = ort(-1.4 + i * 0.7, (z.naechste() - 0.5) * 0.5); hinzu(kasten(0.45, 0.28, 0.45), px, y + 1.2, pz, rot + z.naechste(), GRUEN[Math.floor(z.naechste() * GRUEN.length)]); }
    const [kx, kz] = ort(2.6, 0.3); hinzu(G_KISTE, kx, y + 0.3, kz, rot + 0.4, HOLZ);
    const [fx, fz] = ort(-2.6, -0.2); hinzu(G_FASS, fx, y + 0.55, fz, 0, HOLZ_DUNKEL);
  }
  {
    const anzahl = 9;
    for (let i = 0; i < anzahl; i++) {
      const a = (i / anzahl) * Math.PI * 2 + 0.35;
      // die vier Gassen (0, 90, 180, 270 Grad) frei lassen
      const zurGasse = Math.min(...[0, 1, 2, 3, 4].map(k => Math.abs(a - k * Math.PI / 2)));
      if (zurGasse < 0.27) continue;
      const r = 15.5 + z.naechste() * 4;
      const x = markt.x + Math.cos(a) * r, zz = markt.z + Math.sin(a) * r;
      if (haeuser.some(h => Math.hypot(x - h.position.x, zz - h.position.z) < (h.halbmesser || 4) + 3.5)) continue;
      staende.push([x, zz]); stand(x, zz, -a + Math.PI / 2 + (z.naechste() - 0.5) * 0.3, TUCH[i % TUCH.length]);
    }
  }

  // ---------------------------------------------------------- Gärten, Vorräte, Karren an den Häusern
  const G_LATTE = kasten(0.1, 0.9, 0.1), G_HOLM = kasten(1, 0.08, 0.06), G_BEET = kasten(1, 0.16, 1), G_KRAUT = kasten(0.42, 0.34, 0.42);
  const G_RAD = walze(0.55, 0.12, 10);
  const gartenOrte = [], imGarten = (x, zz) => gartenOrte.some(g => { const dx = x - g.mx, dz = zz - g.mz; return Math.abs(dx * g.cs - dz * g.sn) < g.b / 2 + 2 && Math.abs(dx * g.sn + dz * g.cs) < g.t / 2 + 2; });
  function garten(h) {
    const cs = Math.cos(h.rotationY), sn = Math.sin(h.rotationY);
    const b = 10 + z.naechste() * 6, t = 8 + z.naechste() * 5;                  // Breite, Tiefe
    for (const seite of z.naechste() < 0.5 ? [-1, 1] : [1, -1]) {                // hinter oder vor dem Haus versuchen
      const ab = (h.halbmesser || 5) + t / 2 + 1.6;
      const mx = h.position.x + (ab * seite) * sn, mz = h.position.z + (ab * seite) * cs;
      const ecken = [[-b / 2, -t / 2], [b / 2, -t / 2], [b / 2, t / 2], [-b / 2, t / 2]].map(([lx, lz]) => [mx + lx * cs + lz * sn, mz - lx * sn + lz * cs]);
      const andere = haeuser.filter(o => o !== h);
      const passt = ecken.every(([x, zz]) => Math.hypot(x, zz) < mauerRadius - 9 && !(aufWeg && aufWeg(x, zz)) &&
        !andere.some(o => Math.hypot(x - o.position.x, zz - o.position.z) < (o.halbmesser || 4) + 2.5)) && !(aufWeg && aufWeg(mx, mz));
      if (!passt) continue;
      const y0 = boden(mx, mz), tor = seite > 0 ? 2 : 0;      // Gartentor auf der vom Haus abgewandten Seite
      // Obstbäume, die schon hier stehen, weichen dem Garten
      for (let i = baeume.length - 1; i >= 0; i--) { const dx = baeume[i].x - mx, dz = baeume[i].z - mz, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; if (Math.abs(lx) < b / 2 + 1.2 && Math.abs(lz) < t / 2 + 1.2) baeume.splice(i, 1); }
      gartenOrte.push({ mx, mz, cs, sn, b, t });
      // Zaun: Latten rundum + Holm
      for (let k = 0; k < 4; k++) {
        const [ax, az] = ecken[k], [bx, bz] = ecken[(k + 1) % 4];
        const lang = Math.hypot(bx - ax, bz - az), teile = Math.round(lang / 0.7), rot = Math.atan2(bx - ax, bz - az) - Math.PI / 2;
        for (let i = 0; i <= teile; i++) {
          if (k === tor && Math.abs(i - teile / 2) < 1.2) continue;                 // Gartentor offen
          const x = ax + (bx - ax) * i / teile, zz = az + (bz - az) * i / teile;
          hinzu(G_LATTE, x, boden(x, zz) + 0.45, zz, rot, HOLZ);
        }
        // Holm; an der Torseite zwei Stücke, damit das Tor wirklich offen ist
        for (const [u0, u1] of k === tor ? [[0, 0.5 - 0.95 / lang], [0.5 + 0.95 / lang, 1]] : [[0, 1]]) { const u = (u0 + u1) / 2, hx = ax + (bx - ax) * u, hz = az + (bz - az) * u; hinzu(kasten(lang * (u1 - u0), 0.08, 0.06), hx, boden(hx, hz) + 0.7, hz, rot, HOLZ_DUNKEL); }
      }
      // Beete in Reihen mit Kraut
      const reihen = Math.max(2, Math.floor((b - 1.5) / 1.5));
      for (let r = 0; r < reihen; r++) {
        const lx = -b / 2 + 1.1 + r * ((b - 2.2) / Math.max(1, reihen - 1));
        const sorte = GRUEN[Math.floor(z.naechste() * GRUEN.length)];
        const bx = mx + lx * cs, bz = mz - lx * sn;
        hinzu(kasten(0.9, 0.16, t - 1.6), bx, y0 + 0.08, bz, h.rotationY, ERDE);
        for (let i = 0; i < Math.floor((t - 1.8) / 0.75); i++) {
          const lz = -t / 2 + 1.1 + i * 0.75;
          if (z.naechste() < 0.15) continue;
          const px = mx + lx * cs + lz * sn, pz = mz - lx * sn + lz * cs;
          const dreh = z.naechste() * 3; hinzu(G_KRAUT, px, boden(px, pz) + 0.28, pz, dreh, sorte, 0, 1, true);
          kraut.push({ x: px, y: boden(px, pz) + 0.1, z: pz, g: 0.8 + (dreh % 0.5), dreh: dreh * 2, sorte: GRUEN.indexOf(sorte) });
        }
      }
      return true;
    }
    return false;
  }
  function vorrat(h) {
    const r = (h.halbmesser || 5) * 0.95 + 1.2;
    const stueck = 2 + Math.floor(z.naechste() * 3), a0 = z.naechste() * Math.PI * 2;
    for (let i = 0; i < stueck; i++) {
      const a = a0 + i * 0.32, rr = r + z.naechste() * 0.8;
      const x = h.position.x + Math.cos(a) * rr, zz = h.position.z + Math.sin(a) * rr;
      if (aufWeg && aufWeg(x, zz)) continue;
      if (haeuser.some(o => o !== h && Math.hypot(x - o.position.x, zz - o.position.z) < (o.halbmesser || 4) + 1)) continue;
      const y = boden(x, zz), art = z.naechste();
      if (art < 0.4) hinzu(G_FASS, x, y + 0.55, zz, 0, HOLZ_DUNKEL);
      else if (art < 0.75) { hinzu(G_KISTE, x, y + 0.3, zz, z.naechste() * 3, HOLZ); if (z.naechste() < 0.4) hinzu(G_KISTE, x + 0.1, y + 0.9, zz + 0.1, z.naechste() * 3, HOLZ); }
      else hinzu(G_BALLEN, x, y + 0.7, zz, z.naechste() * 3, STROH, Math.PI / 2);
    }
  }
  function karren(x, zz, rot) {
    const y = boden(x, zz), cs = Math.cos(rot), sn = Math.sin(rot);
    hinzu(kasten(1.5, 0.5, 2.6), x, y + 0.95, zz, rot, HOLZ);
    hinzu(kasten(0.1, 0.1, 1.9), x + 0.0 * cs + 2.1 * sn, y + 0.8, zz + 2.1 * cs, rot, HOLZ_DUNKEL, 0.2);
    for (const s of [-1, 1]) hinzu(G_RAD, x + s * 0.85 * cs, y + 0.55, zz - s * 0.85 * sn, rot + Math.PI / 2, EISEN, Math.PI / 2);   // Achse quer
    hinzu(kasten(1.2, 0.35, 2.2), x, y + 1.35, zz, rot, STROH);
  }
  // ---------------------------------------------------------- Obstwiesen und Schuppen auf den freien Rasenflächen
  // Krone: Kugel aus 80 Dreiecken mit runden Normalen (weich beleuchtet statt kantig-dunkel)
  const G_STAMM = walze(0.2, 1.7, 6), G_KRONE = new THREE.IcosahedronGeometry(1, 1);
  G_KRONE.setAttribute("normal", G_KRONE.attributes.position.clone());
  const LAUB = [0x6aa84a, 0x7ab656, 0x5c9a44, 0x88bd5c, 0x9cc468];
  function obstbaum(x, zz) {
    const y = boden(x, zz), r = 1.6 + z.naechste() * 0.8;
    hinzu(G_STAMM, x, y + 0.85, zz, 0, HOLZ, 0, 1, true);
    const krone = G_KRONE.clone().scale(r, r * (0.8 + z.naechste() * 0.25), r);
    const dreh = z.naechste() * 6, bluete = z.naechste() < 0.12;
    hinzu(krone, x, y + 1.5 + r * 0.75, zz, dreh, bluete ? 0xe9b9c4 : LAUB[Math.floor(z.naechste() * LAUB.length)], 0, 1, true);
    baeume.push({ x, y: y - 0.1, z: zz, r, dreh, bluete });
  }
  function schuppen(x, zz, rot) {
    const y = boden(x, zz), cs = Math.cos(rot), sn = Math.sin(rot);
    hinzu(kasten(4.2, 2.6, 3.4), x, y + 1.3, zz, rot, HOLZ);
    for (const s of [-1, 1]) hinzu(kasten(4.6, 0.14, 2.3), x + s * 0.95 * sn, y + 3.1, zz + s * 0.95 * cs, rot, 0x7a4632, s * 0.62);
    hinzu(kasten(1.0, 1.8, 0.1), x + 1.72 * sn, y + 0.9, zz + 1.72 * cs, rot, HOLZ_DUNKEL);
  }
  let wiesen = 0;
  for (let versuch = 0; versuch < 260 && wiesen < 20; versuch++) {
    const a = z.naechste() * Math.PI * 2, r = 34 + z.naechste() * (mauerRadius - 50);
    const mx = Math.cos(a) * r + markt.x, mz = Math.sin(a) * r + markt.z;
    if (!frei(mx, mz, 9)) continue;
    const rot = z.naechste() * Math.PI, cs = Math.cos(rot), sn = Math.sin(rot);
    const spalten = 2 + Math.floor(z.naechste() * 3), zeilen = 2 + Math.floor(z.naechste() * 3);
    let gesetzt = 0;
    for (let i = 0; i < spalten; i++) for (let j = 0; j < zeilen; j++) {
      const lx = (i - (spalten - 1) / 2) * 5.2 + (z.naechste() - 0.5), lz = (j - (zeilen - 1) / 2) * 5.2 + (z.naechste() - 0.5);
      const x = mx + lx * cs + lz * sn, zz = mz - lx * sn + lz * cs;
      if (!frei(x, zz, 3.5) || baeume.some(o => Math.hypot(o.x - x, o.z - zz) < 3.6)) continue;      // Wiesen überschnitten sich, Bäume standen ineinander
      obstbaum(x, zz); gesetzt++;
    }
    if (gesetzt >= 3) {
      wiesen++;
      if (z.naechste() < 0.45) { const x = mx + (spalten * 2.9 + 3) * cs, zz = mz - (spalten * 2.9 + 3) * sn; if (frei(x, zz, 4)) schuppen(x, zz, rot + Math.PI / 2); }
    }
  }

  let gaerten = 0;
  for (const h of haeuser) {
    if (!h.brennbar || h.art === "kirche") continue;
    if (z.naechste() < 0.9 && garten(h)) gaerten++;
    vorrat(h);
    if (z.naechste() < 0.3) {
      const a = z.naechste() * Math.PI * 2, r = (h.halbmesser || 5) + 4;
      const x = h.position.x + Math.cos(a) * r, zz = h.position.z + Math.sin(a) * r;
      if (frei(x, zz, 2.5) && !imGarten(x, zz)) karren(x, zz, z.naechste() * Math.PI);
    }
  }

  if (!pos.length) return { netz: null, gaerten, baeume, kraut, staende };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(farbe, 3));
  geo.computeBoundingSphere();
  const netz = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }));
  // Claude 23.12.: feine Maserung, Bretterfugen und Schmutz am Boden – vorher glatte Farbflächen
  netz.material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vZo; varying vec3 vZn;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvZo = position; vZn = normal;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vZo; varying vec3 vZn; float zH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float zR(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(zH(i), zH(i + vec2(1, 0)), f.x), mix(zH(i + vec2(0, 1)), zH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
  { vec3 n = abs(vZn); vec2 q = n.y > 0.6 ? vZo.xz : vec2(vZo.x * n.z + vZo.z * n.x, vZo.y); float weit = max(length(dFdx(q)), length(dFdy(q))), nah = 1.0 - smoothstep(0.02, 0.12, weit);
    float ma = zR(vec2(q.x * 34.0, q.y * 3.0)) * 0.6 + zR(vec2(q.x * 80.0, q.y * 7.0)) * 0.4, fleck = zR(q * 2.3) * 0.6 + zR(q * 6.0) * 0.4, br = abs(fract(q.x * 5.0) - 0.5) * 2.0;
    diffuseColor.rgb *= mix(1.0, (0.72 + 0.56 * ma) * mix(1.0, 0.55, smoothstep(0.90, 0.97, br)), nah) * (0.78 + 0.40 * fleck); float grau = dot(diffuseColor.rgb, vec3(0.33)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grau) * vec3(1.05, 0.98, 0.88), 0.28 + 0.25 * fleck); }`);
  };
  netz.castShadow = true; netz.receiveShadow = true;
  netz.name = "stadt-zierde";
  gruppe.add(netz);
  return { netz, gaerten, dreiecke: pos.length / 9, baeume, kraut, staende };
}
