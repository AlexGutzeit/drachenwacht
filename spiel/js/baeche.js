// baeche.js – Bach vom Wasserfall zum See und Lavastrom von der Feuerhöhle zum Lavafeld (Claude 20.12.2026, Alex:
// „gerne einen Bach vom Wasserfall zum See und einen Lavastrom zum Lavasee“).
//
// Der Lauf wird aus dem Gelände BERECHNET, nicht gezeichnet (Alex: „läuft seitlich am Hang entlang, sodass es
// physikalisch 0 Sinn ergibt“): Auf dem Felsabsatz führt eine kurze Rinne vom Becken bzw. vom Höhlenmaul zur Kante,
// ab dort sucht eine Wegsuche über das Geländeraster den Lauf, den Wasser nimmt – am Hang die Falllinie hinab (jeder
// Meter quer zum Gefälle kostet mehrfach), bergauf so gut wie nie, im flachen Tal am tiefsten Weg entlang zum Ziel.
// Wo das Tal doch eine flache Schwelle hat, schneidet sich das Bett ein: Die Sohle fällt entlang des Laufs
// durchgehend. Bäume, Felsen, Nester und das Katapult werden umflossen.
//
// NUR ZEICHNUNG: Das Bett wird in das GEZEICHNETE Geländenetz eingetieft (das gespielte Gelände, hill(), bleibt), Wasser
// und Lava tanken, heilen und verbrennen nicht – das tun weiterhin See, Wasserfall und Lavafeld. Es werden keine Bäume
// entfernt und keine Zufallszahlen des Spiels verbraucht; nur Gras und gezeichnete Fichten weichen dem Bett.

import * as THREE from "three";
import { LICHT, DUNST_ADDITIV } from "./tageszeit.js";
import { nurOptik } from "./welt.js";
import { lavafeldRissSpitzen, LAVAFELD_HALBACHSEN } from "./lavaspalte.js";

const RASTER = 4;                 // m: Raster der Wegsuche
// Claude 20.12. (Alex: „Warum fehlt am Schluss ein Stück Wasser bzw. Lava?“): Auf Höhe 0 liegt unter dem ganzen Tal die
// Wasserfläche des Sees. Ein Lavabett darf deshalb nie bis dorthin eingeschnitten werden – sonst steht Wasser darin.
const SOHLE_MIN = 0.35;           // m: tiefste Sohle eines Lavabetts
const MUENDUNG = 24;              // m: so weit läuft die Strömung des Flusses in den See hinaus
const QUER_KOSTEN = 8;            // Faktor je m quer zur Falllinie (mal Gefälle)
const BERGAUF_KOSTEN = 140;       // je Höhenmeter bergauf (so viel wie 140 m Umweg)
// Rinne auf dem Felsabsatz in Höhlenkoordinaten [seitlich u, vorwärts f] (f > 0 = talwärts): weg von den Nestern zur
// linken Kante des Absatzes; dort beginnt die Wegsuche
const RINNE_WASSER = [[-29, 9], [-38, 12], [-50, 17], [-60, 21], [-68, 24]];
const RINNE_LAVA = [[0, 3.5], [-12, 4], [-26, 5], [-40, 8], [-52, 13], [-62, 19], [-69, 24]];
// … und vom Fuß des Lavafalls (29 m links vom Maul) zur selben Kante
const RINNE_LAVA_FALL = [[-31, 4], [-40, 5], [-52, 8], [-62, 13], [-68, 19], [-72, 26]];   // dicht am Wandfuß entlang, weg von den Nestern

/** Wegsuche über das Geländeraster (Dijkstra): start → erste Zelle, für die fertig(x, z, h) gilt. */
function sucheLauf(hill, start, ziel, fertig, sperren) {
  const Z = RASTER;
  const x0 = Math.min(start.x, ziel.x) - 140, x1 = Math.max(start.x, ziel.x) + 140, z0 = Math.min(start.z, ziel.z) - 140, z1 = Math.max(start.z, ziel.z) + 140;
  const nx = Math.ceil((x1 - x0) / Z) + 1, nz = Math.ceil((z1 - z0) / Z) + 1, N = nx * nz;
  const H = new Float32Array(N), GX = new Float32Array(N), GZ = new Float32Array(N), SP = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * Z, z = z0 + j * Z, k = j * nx + i;
    H[k] = hill(x, z); GX[k] = (hill(x + 2, z) - hill(x - 2, z)) / 4; GZ[k] = (hill(x, z + 2) - hill(x, z - 2)) / 4;
  }
  for (const s of sperren) {
    const r = Math.ceil(s.r / Z);
    const ci = Math.round((s.x - x0) / Z), cj = Math.round((s.z - z0) / Z);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      if (Math.hypot(x0 + i * Z - s.x, z0 + j * Z - s.z) < s.r) SP[j * nx + i] = 1;
    }
  }
  const kost = new Float64Array(N).fill(Infinity), von = new Int32Array(N).fill(-1), erledigt = new Uint8Array(N);
  const s = Math.round((start.z - z0) / Z) * nx + Math.round((start.x - x0) / Z);
  kost[s] = 0;
  const haufen = [s];
  const hoch = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (kost[haufen[i]] < kost[haufen[p]]) { const t = haufen[i]; haufen[i] = haufen[p]; haufen[p] = t; i = p; } else break; } };
  const runter = (i) => { for (;;) { let m = i; const l = 2 * i + 1, r = l + 1; if (l < haufen.length && kost[haufen[l]] < kost[haufen[m]]) m = l; if (r < haufen.length && kost[haufen[r]] < kost[haufen[m]]) m = r; if (m === i) break; const t = haufen[i]; haufen[i] = haufen[m]; haufen[m] = t; i = m; } };
  let ende = -1;
  while (haufen.length) {
    const a = haufen[0], letzter = haufen.pop();
    if (haufen.length) { haufen[0] = letzter; runter(0); }
    if (erledigt[a]) continue;
    erledigt[a] = 1;
    const ai = a % nx, aj = (a - ai) / nx;
    if (a !== s && fertig(x0 + ai * Z, z0 + aj * Z, H[a])) { ende = a; break; }
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const bi = ai + di, bj = aj + dj;
      if (bi < 0 || bj < 0 || bi >= nx || bj >= nz) continue;
      const b = bj * nx + bi;
      if (erledigt[b]) continue;
      const len = Z * Math.hypot(di, dj), ex = di * Z / len, ez = dj * Z / len;
      const gx = (GX[a] + GX[b]) / 2, gz = (GZ[a] + GZ[b]) / 2, S = Math.hypot(gx, gz);
      const quer = S > 1e-4 ? Math.abs(ex * gz - ez * gx) / S : 0;                 // Anteil quer zur Falllinie
      const c = len * (1 + QUER_KOSTEN * Math.min(S, 2) * quer) + BERGAUF_KOSTEN * Math.max(0, H[b] - H[a]) + (SP[b] ? 4000 : 0);
      if (kost[a] + c < kost[b]) { kost[b] = kost[a] + c; von[b] = a; haufen.push(b); hoch(haufen.length - 1); }
    }
  }
  const weg = [];
  for (let k = ende; k >= 0; k = von[k]) { const i = k % nx; weg.push(new THREE.Vector2(x0 + i * Z, z0 + ((k - i) / nx) * Z)); }
  /** Ist die Stelle frei von Hindernissen (Bäume, Felsen, Nester …)? */
  const frei = (x, z) => { const i = Math.round((x - x0) / Z), j = Math.round((z - z0) / Z); return i >= 0 && j >= 0 && i < nx && j < nz && !SP[j * nx + i]; };
  return { weg: weg.reverse(), frei };
}

/** Die Wegsuche läuft über ein Raster – im flachen Tal ergibt das Treppen und rechte Winkel. Hier werden Punkte
 *  übersprungen, solange die gerade Verbindung nirgends über höheres Gelände führt und kein Hindernis schneidet; am
 *  Hang (Falllinie) bleibt der Lauf, wie er ist. */
function begradige(p, hill, frei) {
  const aus = [p[0]];
  let i = 0;
  while (i < p.length - 1) {
    let best = i + 1;
    for (let j = Math.min(p.length - 1, i + 30); j > i + 1; j--) {
      const a = p[i], b = p[j], l = a.distanceTo(b), ha = hill(a.x, a.y), hb = hill(b.x, b.y);
      let gut = true;
      for (let s = 2; s < l && gut; s += 2) {
        const t = s / l, x = a.x + (b.x - a.x) * t, z = a.y + (b.y - a.y) * t;
        if (!frei(x, z) || hill(x, z) > ha + (hb - ha) * t + 0.3) gut = false;
      }
      if (gut) { best = j; break; }
    }
    aus.push(p[best]); i = best;
  }
  return aus;
}

/** Weiche Kurve durch die Punkte, gleichmäßig auf ~2 m Abstand; im Flachen kommen sanfte, unregelmäßige Bögen dazu
 *  (ein Bach läuft nie schnurgerade), am Hang nicht. */
function glaette(punkte, hill, frei, vor = 0) {
  // lange gerade Stücke unterteilen, damit die Kurve ihnen folgt
  const p = [punkte[0]];
  for (let i = 1; i < punkte.length; i++) {
    const a = punkte[i - 1], b = punkte[i], n = Math.max(1, Math.round(a.distanceTo(b) / 14));
    for (let k = 1; k <= n; k++) p.push(a.clone().lerp(b, k / n));
  }
  const kurve = new THREE.SplineCurve(p), n = Math.max(2, Math.round(kurve.getLength() / 2));
  const q = Array.from({ length: n + 1 }, (_, i) => kurve.getPointAt(i / n));
  const aus = [];
  for (let i = 0; i <= n; i++) {
    const a = q[Math.max(0, i - 3)], b = q[Math.min(n, i + 3)], l = Math.max(1, a.distanceTo(b));
    const gefaelle = Math.abs(hill(a.x, a.y) - hill(b.x, b.y)) / l;
    const flach = 1 - THREE.MathUtils.smoothstep(gefaelle, 0.03, 0.12);
    const rand = Math.max(0, Math.min(1, (i - vor) / 12, (n - i) / 12)), s = i * 2;      // im vorgegebenen Oberlauf keine Bögen
    const ausschlag = 3.6 * flach * rand * (Math.sin(s / 37 + p[0].x * 0.05) + 0.6 * Math.sin(s / 15.5 + 1.9));
    const x = q[i].x - (b.y - a.y) / l * ausschlag, z = q[i].y + (b.x - a.x) / l * ausschlag;
    aus.push(frei(x, z) ? new THREE.Vector2(x, z) : q[i]);
  }
  // Ecken ausrunden: jeder Punkt rückt mehrfach zur Mitte seiner Nachbarn – im Flachen, und nur auf freie Stellen
  for (let runde = 0; runde < 24; runde++) {
    for (let i = Math.max(6, vor); i < aus.length - 6; i++) {
      const a = aus[i - 2], b = aus[i + 2];
      if (Math.abs(hill(a.x, a.y) - hill(b.x, b.y)) / Math.max(1, a.distanceTo(b)) > 0.15) continue;   // am Hang bleibt die Falllinie
      const x = aus[i].x * 0.5 + (aus[i - 1].x + aus[i + 1].x) * 0.25, z = aus[i].y * 0.5 + (aus[i - 1].y + aus[i + 1].y) * 0.25;
      if (frei(x, z)) aus[i].set(x, z);
    }
  }
  return aus;
}

const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);
/** Lavanetze nur zeichnen, wenn sie im Bild sind; die Hüllkugel bekommt Zugabe, weil der Schattierer das Netz anhebt (vorher liefen 166 000 Dreiecke immer durch). */
const sichtbarWenn = (m) => { m.geometry.computeBoundingSphere(); m.geometry.boundingSphere.radius += 9; };
const VULKANBILD = IM_BROWSER ? await import("./vulkanbild.js") : null;       // sichtbarer Ausbruch (Claude 23.12.)

export function erzeugeBaeche({ szene, hohen, hoehlen, lavaspalte, lavafeldAbstand, lavafeldWinkel, lavafeldGruppe, gelaende, pflanzen, bergwald, spiegel, ufer }) {
  const info = {};
  const ausbruch = { start: { value: -1e6 }, staerke: { value: 0 }, naechster: 30, laeuft: false, anzahl: 0, wucht: { value: 1 }, zufall: true };   // Vulkan (nur Zeichnung)
  const gruppe = new THREE.Group(); gruppe.name = "baeche";
  szene.add(gruppe);
  const wa = hoehlen.hoehlen.wasser, fe = hoehlen.hoehlen.feuer, see = hohen.see;
  const hindernisse = (pflanzen && pflanzen.hindernisOrte ? pflanzen.hindernisOrte() : []).map(o => ({ x: o.x, z: o.z, r: Math.max(3.6, o.r - 1.2) }));
  const katapult = fe && fe.katapultAnker ? (() => { const yaw = Math.atan2(-fe.katapultAnker.x, -fe.katapultAnker.z); return { x: fe.katapultAnker.x + Math.cos(yaw) * 35, z: fe.katapultAnker.z - Math.sin(yaw) * 35, r: 30 }; })() : null;

  /** Punkt in Höhlenkoordinaten [seitlich u, vorwärts f] (f > 0 = talwärts) → Welt */
  const inWelt = (h, [u, f]) => { const yaw = h.orientierung; return new THREE.Vector2(h.pos.x + Math.cos(yaw) * u + Math.sin(yaw) * f, h.pos.z - Math.sin(yaw) * u + Math.cos(yaw) * f); };
  /** Rinne im Bergrücken hinter der Wand (welt.js hill): vom Pass (142 m hinter dem Maul) zur Wandoberkante 29 m links. */
  const rueckenRinne = (h) => { const aus = []; for (let d = 141; d >= 13.5; d -= 5.5) aus.push(inWelt(h, [-29 * (1 - THREE.MathUtils.smoothstep(d, 13, 110)), -d])); return aus; };
  /** Ganzer Lauf: Rinne auf dem Absatz + gesuchter Lauf, geglättet; davor (ungeglättet angefügt) ein Oberlauf. */
  function lauf(h, rinne, ziel, fertig, meiden, oberlauf = [], platz = 3) {
    const oben = [...oberlauf, ...rinne.map(q => inWelt(h, q))], start = oben[oben.length - 1];
    const sperren = [...hindernisse.map(o => ({ x: o.x, z: o.z, r: o.r + platz })), ...(h.nester || []).map(n => ({ x: n.x, z: n.z, r: 10 + platz })), ...meiden];
    const { weg, frei } = sucheLauf(hohen.hill, { x: start.x, z: start.y }, ziel, fertig, sperren);
    const unten = begradige(weg, hohen.hill, frei);
    const hoehe = gelaende ? gelaende.hoeheWeit : hohen.hill;
    let vorLaenge = 0; for (let i = 1; i < oben.length; i++) vorLaenge += oben[i].distanceTo(oben[i - 1]);
    return glaette([...oben, ...unten.slice(1)], hoehe, (x, z) => frei(x, z) || Math.hypot(x - start.x, z - start.y) < 12, Math.round(vorLaenge / 2) + 6);
  }

  /** Bett ins gezeichnete Gelände eintiefen und einfärben; liefert je Laufpunkt die Sohlenhöhe. */
  function tiefeEin(punkte, { tiefe, kern, breit, farbe, endeFrei = 0, mindest = -Infinity, staerke = null }) {
    const n = punkte.length, boden = new Float32Array(n), sohle = new Float32Array(n);
    for (let i = 0; i < n; i++) boden[i] = gelaende ? gelaende.hoeheWeit(punkte[i].x, punkte[i].y) : hohen.hill(punkte[i].x, punkte[i].y);
    // Sohle fällt entlang des Laufs durchgehend (Wasser fließt nie bergauf); am Ende läuft das Bett flach aus
    for (let i = 0; i < n; i++) {
      const aus = (endeFrei ? Math.min(1, (n - 1 - i) * 2 / endeFrei) : 1) * (staerke ? staerke(i) : 1);
      const soll = boden[i] - tiefe * aus;
      sohle[i] = i ? Math.min(sohle[i - 1] - 0.012, soll) : soll;
      if (boden[i] - sohle[i] > 4.5) sohle[i] = boden[i] - 4.5;                 // nie tiefer als 4,5 m einschneiden
      // Lava: Das Bett liegt nirgends tiefer als sein Ziel (Teichgrund oder Boden des Lavafelds) – sonst müsste die Lava
      // am Ende bergauf; wo das Gelände selbst kaum höher liegt, bleibt eine flache Rinne. Und nie bis zum Seespiegel hinab.
      if (mindest > -Infinity) sohle[i] = Math.max(sohle[i], Math.min(boden[i] - 0.2 * aus, mindest), Math.min(boden[i], SOHLE_MIN));
    }
    if (!gelaende) return { boden, sohle };
    const pos = gelaende.netz.geometry.attributes.position, col = gelaende.netz.geometry.attributes.color;
    const G = gelaende.groesse, S = gelaende.segmente, s = G / S, r = Math.ceil(breit / s) + 1, c = new THREE.Color(farbe);
    // je Netzpunkt: nächster Laufpunkt entscheidet (größte Absenkung gewinnt)
    const ab = new Map();
    for (let i = 0; i < n; i++) {
      const ci = Math.round((punkte[i].x + G / 2) / s), cj = Math.round((punkte[i].y + G / 2) / s);
      for (let j = cj - r; j <= cj + r; j++) for (let k = ci - r; k <= ci + r; k++) {
        if (k < 0 || j < 0 || k > S || j > S) continue;
        const idx = j * (S + 1) + k, d = Math.hypot(pos.getX(idx) - punkte[i].x, pos.getZ(idx) - punkte[i].y);
        if (d >= breit) continue;
        const w = 1 - THREE.MathUtils.smoothstep(d, kern, breit);
        const alt = ab.get(idx);
        if (!alt || w > alt.w) ab.set(idx, { w, ziel: sohle[i] });
      }
    }
    for (const [idx, a] of ab) {
      const y = pos.getY(idx);
      if (a.ziel < y) pos.setY(idx, y + (a.ziel - y) * a.w);
      const f = a.w * a.w * a.w * 0.8;                                    // gefärbt wird nur die Sohle, die Böschung bleibt Wiese
      col.setXYZ(idx, col.getX(idx) + (c.r - col.getX(idx)) * f, col.getY(idx) + (c.g - col.getY(idx)) * f, col.getZ(idx) + (c.b - col.getZ(idx)) * f);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    gelaende.netz.geometry.computeVertexNormals();
    return { boden, sohle };
  }

  /** Flache Mulde ins gezeichnete Gelände (Lavateich): innerhalb des Umrisses radius(winkel) liegt der Boden auf bodenY,
   *  der Rand steigt über „rand“ Meter zum Gelände an. Nur Zeichnung. */
  function mulde(mx, mz, radius, radiusMax, bodenY, rand, farbe, farbRadius = radius) {
    if (!gelaende) return;
    const pos = gelaende.netz.geometry.attributes.position, col = gelaende.netz.geometry.attributes.color;
    const G = gelaende.groesse, S = gelaende.segmente, s = G / S, r = Math.ceil((radiusMax + rand) / s) + 1, c = new THREE.Color(farbe);
    const ci = Math.round((mx + G / 2) / s), cj = Math.round((mz + G / 2) / s);
    for (let j = cj - r; j <= cj + r; j++) for (let k = ci - r; k <= ci + r; k++) {
      if (k < 0 || j < 0 || k > S || j > S) continue;
      const idx = j * (S + 1) + k, dx = pos.getX(idx) - mx, dz = pos.getZ(idx) - mz, d = Math.hypot(dx, dz), R = radius(Math.atan2(dz, dx));
      if (d >= R + rand) continue;
      const w = 1 - THREE.MathUtils.smoothstep(d, R, R + rand), y = pos.getY(idx);
      const by = typeof bodenY === "function" ? bodenY(pos.getX(idx), pos.getZ(idx)) : bodenY;
      if (by < y) pos.setY(idx, y + (by - y) * w);
      // dunkel nur der Boden unter dem Fladen: Die Farbe sitzt an den Netzpunkten (5 m) – reichte sie über den Rand der Lava
      // hinaus, stünde dort ein gezackter schwarzer Saum
      const wf = 1 - THREE.MathUtils.smoothstep(d, farbRadius(Math.atan2(dz, dx)), farbRadius(Math.atan2(dz, dx)) + rand), f = wf * wf * wf * 0.85;
      col.setXYZ(idx, col.getX(idx) + (c.r - col.getX(idx)) * f, col.getY(idx) + (c.g - col.getY(idx)) * f, col.getZ(idx) + (c.b - col.getZ(idx)) * f);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    gelaende.netz.geometry.computeVertexNormals();
  }

  const laengeDes = (punkte) => { let s = 0; for (let i = 1; i < punkte.length; i++) s += punkte[i].distanceTo(punkte[i - 1]); return s; };
  /** Band der Oberfläche (Wasser bzw. Lava): liegt im Bett, quer waagrecht, entlang des Laufs nie ansteigend;
   *  mindest = tiefste Lage (der Bach taucht nicht unter den Seespiegel). */
  function band(punkte, breiteFn, ueber, mindest = -Infinity) {
    const n = punkte.length, pos = [], uv = [], steil = [], index = [];
    const hoehe = (x, z) => (gelaende ? gelaende.hoeheWeit(x, z) : hohen.hill(x, z));
    let s = 0, yVor = Infinity;
    const ys = [];
    for (let i = 0; i < n; i++) {
      const p = punkte[i], v = punkte[Math.min(n - 1, i + 1)].clone().sub(punkte[Math.max(0, i - 1)]).normalize();
      const b = breiteFn(i / (n - 1)) / 2, qx = -v.y, qz = v.x;
      const y = Math.min(yVor, Math.max(hoehe(p.x, p.y), hoehe(p.x + qx * b * 0.6, p.y + qz * b * 0.6), hoehe(p.x - qx * b * 0.6, p.y - qz * b * 0.6)) + ueber);
      ys.push(Math.max(y, typeof mindest === "function" ? mindest(i) : mindest)); yVor = y;
    }
    for (let i = 0; i < n; i++) {
      const p = punkte[i], v = punkte[Math.min(n - 1, i + 1)].clone().sub(punkte[Math.max(0, i - 1)]).normalize();
      if (i) s += p.distanceTo(punkte[i - 1]);
      const b = breiteFn(i / (n - 1)) / 2, qx = -v.y, qz = v.x;
      const gef = Math.abs(ys[Math.min(n - 1, i + 2)] - ys[Math.max(0, i - 2)]) / Math.max(1, punkte[Math.min(n - 1, i + 2)].distanceTo(punkte[Math.max(0, i - 2)]));
      for (const seite of [-1, 1]) {
        pos.push(p.x + qx * b * seite, ys[i], p.y + qz * b * seite);
        uv.push(seite < 0 ? 0 : 1, s);
        steil.push(Math.min(1, gef / 0.7));
      }
      if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aSteil", new THREE.Float32BufferAttribute(steil, 1));
    g.setIndex(index);
    return g;
  }

  /** Netz über die ganze Breite des Laufs (quer „teile“ Streifen): liegt im Bett, quer waagrecht, entlang nie ansteigend.
   *  uv = (quer 0..1, Meter entlang). Die Form (Wölbung) gibt der Schattierer. */
  function koerper(punkte, breiteFn, ueber, teile, heissFn = () => 1, dickFn = () => 1, mindest = -Infinity) {
    const flach = band(punkte, breiteFn, ueber, mindest), pf = flach.attributes.position, uf = flach.attributes.uv, sf = flach.attributes.aSteil;
    const UNTER = 3;                                    // längs dreimal feiner als der Lauf (~0,7 m): die Falten brauchen das
    const n = (punkte.length - 1) * UNTER + 1, pos = [], uv = [], steil = [], richt = [], heiss = [], dick = [], index = [];
    const m = (attr, holen, i0, i1, f) => attr[holen](i0) + (attr[holen](i1) - attr[holen](i0)) * f;
    for (let i = 0; i < n; i++) {
      const i0 = Math.min(punkte.length - 2, Math.floor(i / UNTER)), f = i / UNTER - i0, l0 = i0 * 2, l1 = l0 + 2, r0 = l0 + 1, r1 = l0 + 3;
      const lx = m(pf, "getX", l0, l1, f), ly = m(pf, "getY", l0, l1, f), lz = m(pf, "getZ", l0, l1, f);
      const rx = m(pf, "getX", r0, r1, f), rz = m(pf, "getZ", r0, r1, f), s = m(uf, "getY", l0, l1, f), st = m(sf, "getX", l0, l1, f);
      const br = Math.hypot(rx - lx, rz - lz) || 1, qx = (rx - lx) / br, qz = (rz - lz) / br;   // quer (links → rechts)
      for (let k = 0; k <= teile; k++) {
        const t = k / teile;
        pos.push(lx + (rx - lx) * t, ly, lz + (rz - lz) * t);
        uv.push(t, s); steil.push(st);
        richt.push(qx, qz, br); heiss.push(heissFn(i / (n - 1))); dick.push(dickFn(i / (n - 1)));
      }
      if (i) for (let k = 0; k < teile; k++) {
        const a = (i - 1) * (teile + 1) + k, b = a + 1, c = i * (teile + 1) + k, d = c + 1;
        index.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aSteil", new THREE.Float32BufferAttribute(steil, 1));
    g.setAttribute("aRicht", new THREE.Float32BufferAttribute(richt, 3));     // Querrichtung (x, z) und Breite in Metern
    g.setAttribute("aHeiss", new THREE.Float32BufferAttribute(heiss, 1));     // 1 = frische Schmelze, 0 = erstarrt (Zungenende)
    g.setAttribute("aDick", new THREE.Float32BufferAttribute(dick, 1));       // 1 = volle Dicke, kleiner = der Strom taucht ab (Teich)
    g.setIndex(index);
    return g;
  }

  const SCHATTIERER_KOPF = `
    varying vec2 vUv; varying float vSteil; varying vec3 vWelt;
    #include <common>
    #include <fog_pars_vertex>
    attribute float aSteil;
    void main() {
      vUv = uv; vSteil = aSteil;
      vWelt = (modelMatrix * vec4(position, 1.0)).xyz;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const RAUSCHEN = `
    float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float bRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(bHash(i), bHash(i + vec2(1, 0)), f.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), f.x), f.y); }`;

  /** Gras und gezeichnete Fichten aus dem Bett nehmen (nur Zeichnung). */
  function haltFrei(punkte, halb) {
    const zellen = new Set(), Z = 3, r = Math.ceil(halb / Z);
    for (const p of punkte) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) zellen.add((Math.floor(p.x / Z) + i) * 100003 + Math.floor(p.y / Z) + j);
    const fn = (x, z) => zellen.has(Math.floor(x / Z) * 100003 + Math.floor(z / Z));
    if (pflanzen && pflanzen.sperreBewuchs) pflanzen.sperreBewuchs(fn);
    if (bergwald && bergwald.entferne) bergwald.entferne(fn);
  }

  nurOptik(() => {
    // ---------------------------------------------------------------- Bach: Wasserfall-Becken → See
    if (wa && see) {
      const meiden = lavaspalte ? [{ x: lavaspalte.x, z: lavaspalte.z, r: 45 }] : [];
      const bisUfer = lauf(wa, RINNE_WASSER, { x: see.x, z: see.z }, (x, z, h) => h < -0.6, meiden);
      // Claude 20.12. (Alex: „Warum fehlt am Schluss ein Stück Wasser?“): Der Lauf endete im knöcheltiefen Uferwasser, das
      // Band blendete dort aus – übrig blieb ein blasser Streifen mit dem Schaumsaum des Ufers quer davor. Ein Fluss gräbt
      // sich an der Mündung aber eine Rinne in den Seegrund, und seine Strömung läuft ein Stück in den See hinaus: Lauf und
      // Bett gehen jetzt MUENDUNG Meter weiter, die Rinne wird in die Tiefenkarte des Sees eingetragen (das Seewasser ist
      // dort tief und ohne Saum), und das Band löst sich erst draußen im tiefen Wasser auf.
      const punkte = [...bisUfer];
      {
        const e = bisUfer[bisUfer.length - 1], richt = e.clone().sub(bisUfer[Math.max(0, bisUfer.length - 8)]).normalize()
          .lerp(new THREE.Vector2(see.x - e.x, see.z - e.y).normalize(), 0.4).normalize();
        for (let s = 2; s <= MUENDUNG; s += 2) punkte.push(e.clone().addScaledVector(richt, s));
      }
      const laengeUfer = laengeDes(bisUfer), laengeFluss = laengeDes(punkte);
      // Tiefenkarte: Geländehöhe an den Kartenpunkten rund um die Mündung vor und nach dem Eintiefen → Rinne nachtragen
      const karte = ufer && ufer.textur && gelaende ? (() => {
        const N = ufer.textur.image.width, zellen = new Map(), r = 20;
        const ort = (i) => ((i + 0.5) / N * 2 - 1) * ufer.weite;
        for (const q of punkte.slice(-Math.round((MUENDUNG + 50) / 2))) {
          const i0 = Math.floor(((q.x - r - ufer.x) / ufer.weite + 1) / 2 * N), i1 = Math.ceil(((q.x + r - ufer.x) / ufer.weite + 1) / 2 * N);
          const j0 = Math.floor(((q.y - r - ufer.z) / ufer.weite + 1) / 2 * N), j1 = Math.ceil(((q.y + r - ufer.z) / ufer.weite + 1) / 2 * N);
          for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++)
            if (!zellen.has(j * N + i)) zellen.set(j * N + i, gelaende.hoehe(ufer.x + ort(i), ufer.z + ort(j)));
        }
        return { N, zellen, ort };
      })() : null;
      const { boden, sohle } = tiefeEin(punkte, { tiefe: 1.6, kern: 6.5, breit: 16, farbe: 0xc2a568, endeFrei: 14 });
      // Mündung feiner zeichnen: dasselbe Bett, aber stetig aus dem Abstand zum Lauf statt an den 5-m-Netzpunkten
      if (gelaende && gelaende.verfeinere) {
        const ab = Math.max(1, punkte.length - Math.round((MUENDUNG + 46) / 2)), L = punkte.slice(ab), auf = (v) => Math.ceil(v / 5) * 5, unter = (v) => Math.floor(v / 5) * 5, xs = L.map(q => q.x), zs = L.map(q => q.y);
        gelaende.verfeinere(unter(Math.min(...xs) - 24), unter(Math.min(...zs) - 24), auf(Math.max(...xs) + 24), auf(Math.max(...zs) + 24), (x, z) => {
          let best = Infinity, ziel = 0;
          for (let i = Math.max(1, ab - 14); i < punkte.length; i++) { const a = punkte[i - 1], b = punkte[i], dx = b.x - a.x, dz = b.y - a.y, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(a.x + dx * t - x, a.y + dz * t - z); if (d < best) { best = d; ziel = sohle[i - 1] + (sohle[i] - sohle[i - 1]) * t; } }
          const y = gelaende.roh(x, z); return ziel < y ? y + (ziel - y) * (1 - THREE.MathUtils.smoothstep(best, 6.5, 16)) : y;
        });
      }
      if (karte) {
        const d = ufer.textur.image.data; let geaendert = 0;
        for (const [k, vorher] of karte.zellen) {
          const i = k % karte.N, j = (k - i) / karte.N, tiefer = vorher - gelaende.hoehe(ufer.x + karte.ort(i), ufer.z + karte.ort(j));
          if (tiefer < 0.03) continue;
          const h = (d[k * 4] > 0 ? -d[k * 4] / 255 * ufer.tiefeMax : d[k * 4 + 1] / 255 * 3) - tiefer;      // Höhe laut Karte, um die Rinne tiefer
          d[k * 4] = Math.round(THREE.MathUtils.clamp(-h / ufer.tiefeMax, 0, 1) * 255);
          d[k * 4 + 1] = Math.round(THREE.MathUtils.clamp(h / 3, 0, 1) * 255);
          geaendert++;
        }
        ufer.textur.needsUpdate = true;
        { const u = bisUfer[bisUfer.length - 1], v = bisUfer[Math.max(0, bisUfer.length - 20)]; info.muendung = { kartenpunkte: geaendert, ort: [+u.x.toFixed(1), +u.y.toFixed(1)], davor: [+v.x.toFixed(1), +v.y.toFixed(1)] }; }
      }
      haltFrei(punkte, 9);
      info.bach = { punkte: punkte.length, laenge: punkte.length * 2, tiefsterEinschnitt: +Math.max(...boden.map((b, i) => b - sohle[i])).toFixed(1) };
      const wasserMaterial = (stehend) => { const mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 }, uEnde: { value: stehend ? 1e9 : laengeFluss }, uUferBei: { value: stehend ? 1e9 : laengeUfer } }]),
        vertexShader: SCHATTIERER_KOPF,
        fragmentShader: `
          uniform float zeit; uniform float uEnde; uniform float uUferBei;
          uniform sampler2D uSpiegel; uniform mat4 uSpiegelMatrix; uniform float uSpiegelAn;
          uniform vec3 uSonne; uniform vec3 uSpHorizont; uniform vec3 uSpZenit; uniform vec3 uGlanz; uniform vec3 uWasserLicht;
          varying vec2 vUv; varying float vSteil; varying vec3 vWelt;
          #include <common>
          #include <fog_pars_fragment>
          ${RAUSCHEN}
          vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
          // Wellenhöhe wie im See (welt.js), nur dass die Lagen mit der Strömung talwärts ziehen (vUv.y = Meter entlang)
          float wellen(vec2 p, float zug) {
            return bRausch(p * 0.6 + vec2(0.0, -zug)) * 0.55 + bRausch(p * 1.5 + vec2(0.3, -zug * 1.6)) * 0.30 + bRausch(p * 3.7 + vec2(-0.2, -zug * 2.3)) * 0.15;
          }
          void main() {
            // Alex 20.12.: „Der See ist klasse. Passe den Bachlauf an den See an“ – dieselben Wasserfarben (Ufer türkis und
            // durchscheinend über Sandgrund, zur Mitte dunkler), Himmelsspiegelung, Sonnenglitzern, schmaler Schaumsaum
            float mitte = 1.0 - abs(vUv.x - 0.5) * 2.0;                          // 0 am Ufer, 1 in der Mitte
            float zug = zeit * (0.55 + 1.9 * vSteil);
            vec2 p = ${stehend ? "vWelt.xz * 0.42" : "vec2(vUv.x * 5.0, vUv.y)"};      // stehendes Wasser: Wellen über die Fläche statt entlang eines Laufs
            float h0 = wellen(p, ${stehend ? "zeit * 0.22" : "zug"}), e = 0.5;
            float hx = wellen(p + vec2(e, 0.0), ${stehend ? "zeit * 0.22" : "zug"}), hz = wellen(p + vec2(0.0, e), ${stehend ? "zeit * 0.22" : "zug"});
            vec3 normal = normalize(vec3((h0 - hx) * 0.45, 1.0, (h0 - hz) * 0.45));
            vec3 viewDir = normalize(cameraPosition - vWelt);
            float tiefe = 1.5 * smoothstep(0.0, 0.85, mitte);                       // Bach: höchstens 1,5 m tief
            float t = 1.0 - exp(-tiefe * 0.55);
            vec3 wasser = mix(vec3(0.13, 0.46, 0.47), vec3(0.02, 0.16, 0.26), t) * uWasserLicht;
            float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
            vec3 r = reflect(-viewDir, normal);
            vec3 himmel = mix(uSpHorizont, uSpZenit, pow(clamp(r.y, 0.0, 1.0), 0.6));
            // Alex 20.12.: „noch die Spiegelungen wie im See“ – dasselbe Spiegelbild (Berge, Bäume, Drachen), das der See
            // zeichnet. Es gilt für die Höhe des Seespiegels: im Tal nahe dem See passt es, weiter oben blendet es aus.
            if (uSpiegelAn > 0.5) {
              vec4 sk = uSpiegelMatrix * vec4(vWelt.x, 0.0, vWelt.z, 1.0);
              vec2 suv = sk.xy / sk.w + normal.xz * 0.045;
              if (sk.w > 0.0 && suv.x > 0.002 && suv.x < 0.998 && suv.y > 0.002 && suv.y < 0.998) {
                vec4 sp = texture2D(uSpiegel, suv);
                himmel = mix(himmel, sp.rgb, clamp(sp.a, 0.0, 1.0) * 0.92 * (1.0 - smoothstep(5.0, 11.0, vWelt.y)));
              }
            }
            vec3 c = mix(wasser, himmel, clamp(fresnel * 0.92, 0.0, 1.0));
            c *= 0.9 + 0.2 * h0;
            vec3 halbe = normalize(uSonne + viewDir);
            float nh = max(dot(normal, halbe), 0.0);
            c += uGlanz * (pow(nh, 260.0) * 1.2 + pow(nh, 36.0) * 0.06);
            // Schaumsaum am Ufer (wie am See) und Gischt an Gefällstrecken
            float imSee = smoothstep(uUferBei - 16.0, uUferBei + 2.0, vUv.y);       // draußen im See: kein Ufer mehr, die Strömung verläuft sich
            float saum = (1.0 - smoothstep(0.0, 0.32, mitte)) * (1.0 - imSee);
            float schaum = saum * smoothstep(0.35, 0.7, bRausch(vec2(vUv.x * 3.0, vUv.y * 0.9 - zug * 0.6)) * 0.55 + 0.3);
            schaum += smoothstep(0.22, 0.85, vSteil) * smoothstep(0.32, 0.72, bRausch(vec2(vUv.x * 6.0, vUv.y * 0.8 - zug * 1.5)));
            c = mix(c, vec3(0.92, 0.96, 0.98) * min(vec3(1.0), uWasserLicht * 1.7), clamp(schaum, 0.0, 1.0) * 0.8);     // Gischt nachts nicht leuchtend weiß
            c = pow(aces(c), vec3(0.4545));
            float alpha = smoothstep(0.0, mix(0.16, 0.75, imSee), mitte) * max(mix(0.5, 0.95, smoothstep(0.0, 1.1, tiefe)), min(0.95, fresnel * 0.9));
            alpha *= 1.0 - smoothstep(uEnde - 26.0, uEnde - 2.0, vUv.y);             // draußen im tiefen Wasser geht der Fluss im See auf
            gl_FragColor = vec4(c, alpha);
            #include <fog_fragment>
          }`,
        transparent: true, depthWrite: false, fog: true,
      });
      // dieselben Uniform-Objekte wie das Seewasser (kein Spiegel vorhanden → leere Textur, Spiegel aus)
      mat.uniforms.uSpiegel = spiegel ? spiegel.uSpiegel : { value: null };
      mat.uniforms.uSpiegelMatrix = spiegel ? spiegel.uSpiegelMatrix : { value: new THREE.Matrix4() };
      mat.uniforms.uSpiegelAn = spiegel ? spiegel.uSpiegelAn : { value: 0 };
      for (const u of ["uSonne", "uSpHorizont", "uSpZenit", "uGlanz", "uWasserLicht"]) mat.uniforms[u] = LICHT[u];   // Tageszeit (gemeinsame Objekte)
      (wa.zeitMaterialien ??= []).push(mat);                        // hoehlen.js führt die Zeit dieser Materialien nach
      return mat; };
      const mat = wasserMaterial(false);
      // Alex 20.12.: „Macht den Bachlauf und auch den Lavalauf mächtiger und imposanter“ – ein kleiner Fluss: 9 m breit,
      // zur Mündung hin 12 m und dort trichterförmig in den See auslaufend
      const wasser = new THREE.Mesh(band(punkte, (t) => { const s = t * laengeFluss;
        return 9 + 2.6 * Math.min(1, s / laengeUfer) + 10 * THREE.MathUtils.smoothstep(s, laengeUfer - 28, laengeUfer) + 7 * THREE.MathUtils.smoothstep(s, laengeUfer, laengeFluss); }, 0.3, 0.06), mat);
      wasser.renderOrder = 7;
      gruppe.add(wasser);

      // ---- Oberlauf (Alex 20.12.: „Gletscher hinter der Wasserhöhle, wo aus dem Gletschersee das Wasser in den Bachlauf
      // geht“): Der Gletschersee liegt gleich hinter dem Pass; sein Abfluss läuft über die Schwelle und durch die Rinne
      // im Bergrücken zur Oberkante der Felswand – dort beginnt der Wasserfall.
      const gs = hohen.gletscherseeOrt;
      if (gs) {
        const auslauf = new THREE.Vector2(gs.x, gs.z).lerp(inWelt(wa, [0, -142]), (gs.r - 3) / Math.max(1, Math.hypot(gs.x - inWelt(wa, [0, -142]).x, gs.z - inWelt(wa, [0, -142]).y)));
        const oben = new THREE.SplineCurve([auslauf, inWelt(wa, [0, -146]), ...rueckenRinne(wa), inWelt(wa, [-29, -12.2])]);
        const op = oben.getSpacedPoints(Math.round(oben.getLength() / 2));
        tiefeEin(op, { tiefe: 1.3, kern: 4.6, breit: 12, farbe: 0x8c8676 });
        haltFrei(op, 7);
        const zulauf = new THREE.Mesh(band(op, () => 6.8, 0.28), mat);
        zulauf.renderOrder = 7;
        gruppe.add(zulauf);
        // Gletschersee: milchig-türkises Schmelzwasser (dasselbe Wassermaterial; „quer“ = Abstand vom Ufer)
        const R = gs.r * 1.3 + 6, pos = [], uv = [], steil = [], index = [], RINGE = 7, SEG = 44;   // größer als das (unregelmäßige) Becken: das Ufer schneidet die Fläche
        for (let r = 0; r <= RINGE; r++) for (let s = 0; s <= SEG; s++) {
          const f = r / RINGE, w = s / SEG * Math.PI * 2;
          pos.push(gs.x + Math.cos(w) * R * f, gs.y, gs.z + Math.sin(w) * R * f);
          uv.push(0.5 + 0.42 * f * f * f, 0); steil.push(0);
          if (r && s) { const a = (r - 1) * (SEG + 1) + s - 1, b = a + 1, c = r * (SEG + 1) + s - 1, d = c + 1; index.push(a, b, c, b, d, c); }   // Oberseite nach oben
        }
        const sg = new THREE.BufferGeometry();
        sg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        sg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        sg.setAttribute("aSteil", new THREE.Float32BufferAttribute(steil, 1));
        sg.setIndex(index);
        const seeNetz = new THREE.Mesh(sg, wasserMaterial(true));
        seeNetz.renderOrder = 7; seeNetz.name = "gletschersee";
        gruppe.add(seeNetz);
        info.gletschersee = { x: Math.round(gs.x), z: Math.round(gs.z), y: +gs.y.toFixed(1), zulauf: op.length };
      }
    }

    // ---------------------------------------------------------------- Lavastrom: Höhlenmaul → Lavafeld
    if (fe && lavaspalte) {
      const meiden = [...(katapult ? [katapult] : []), ...(see ? [{ x: see.x, z: see.z, r: see.radius + 25 }] : [])];
      // Oberlauf (Alex 20.12.: „hinter der Lavahöhle der Vulkan, wo sich die Lava runterschlängelt“): aus der Kerbe im
      // Kraterrand den Kegel hinab (Falllinie, leicht geschlängelt) zum Pass, durch die Rinne im Bergrücken zur
      // Oberkante der Felswand und als Lavafall hinunter auf den Absatz.
      const vk = hohen.vulkanOrt, oberlauf = [];
      if (vk) {
        const zurMitte = new THREE.Vector2(-vk.x, -vk.z).normalize(), quer = new THREE.Vector2(-zurMitte.y, zurMitte.x);
        for (let rho = vk.krater + 1; rho <= vk.fuss - 6; rho += 12) {      // beginnt an der Schwelle der Kerbe (höchster Punkt des Laufs)
          const t = (rho - vk.krater) / (vk.fuss - vk.krater), schlange = t > 0 ? Math.sin(Math.PI * t) ** 0.7 * (24 * Math.sin(rho / 67 + 0.4) + 12 * Math.sin(rho / 24 + 1.3) + 6 * Math.sin(rho / 9.5 + 2.2)) : 0;
          oberlauf.push(new THREE.Vector2(vk.x, vk.z).addScaledVector(zurMitte, rho).addScaledVector(quer, schlange));
        }
        oberlauf.push(...rueckenRinne(fe), inWelt(fe, [-29, -12.4]), inWelt(fe, [-29, -6]), inWelt(fe, [-29.5, 1.5]));
      }
      const voll = lauf(fe, vk ? RINNE_LAVA_FALL : RINNE_LAVA, { x: lavaspalte.x, z: lavaspalte.z },
        (x, z) => (lavafeldAbstand ? lavafeldAbstand(x, z) < 0.85 : Math.hypot(x - lavaspalte.x, z - lavaspalte.z) < 9), meiden, oberlauf, 6);
      const hh = gelaende ? gelaende.hoeheWeit : hohen.hill;
      // Claude 20.12. (Alex: „Warum fehlt am Schluss ein Stück Lava?“): Das Lavafeld liegt auf einer Anhöhe, das Tal davor
      // hat seinen Tiefpunkt weit vor dem Feld – der Strom müsste das letzte Stück BERGAUF. Bisher grub sich das Bett dort
      // stur immer tiefer ein, bis unter den Seespiegel (Wasser im Lavabett). Lava ist eine zähe Masse und sammelt sich im
      // Tiefsten: Der Strom endet jetzt im Tiefpunkt in einem LAVATEICH; vom höher gelegenen Lavafeld quillt Lava aus einer
      // Rissspitze und läuft dem Teich von der anderen Seite entgegen. Nirgends fließt etwas bergauf.
      // Allgemein (jede Runde hat ein anderes Tal): Liegt der tiefste Punkt des Laufs deutlich vor dem Feld, sammelt sich die
      // Lava dort im Teich. Liegt das Feld selbst am tiefsten, läuft der Strom wie gehabt hinein – er endet am tiefsten Punkt
      // am Feld, und sein Bett läuft bis dorthin auf Bodenhöhe aus (im Feld liegt die Lava auf dem versengten Boden).
      const feldNah = (q) => (lavafeldAbstand ? lavafeldAbstand(q.x, q.y) : Math.hypot(q.x - lavaspalte.x, q.y - lavaspalte.z) / 45);
      const MULDE_RAND = 2.5;
      // ---- LAVASEE (Alex 20.12. abends: „Jetzt das Lavafeld optisch angleichen. Gerne auch einen Lavasee daraus machen“):
      // Das Feld (Heil-/Tankbereich, Ellipse 120 × 80 m – bleibt, wie es ist) wird als See aus derselben zähen Lava
      // gezeichnet wie Strom und Teich. Das gespielte Gelände ist dort in jeder Welt leicht geneigt (bis 3 m über die
      // Länge); ein waagerechter Spiegel stünde auf der Talseite meterhoch über dem Boden. Zähe Lava steht auch nicht
      // waagerecht: Der See ist ein flacher, gut meterdicker Fladen, der der Ausgleichsebene des Geländes folgt, in der
      // Mitte aus Spalten gespeist (dort ist die Kruste offen und hell), mit erstarrtem Randwulst.
      const SEE_TIEF = 0.75, SEE_HOCH = 0.2;                                  // Boden unter / Oberfläche über der Ausgleichsebene
      let feldsee = null;
      if (lavafeldWinkel !== undefined && gelaende) {
        const { laengs, quer } = LAVAFELD_HALBACHSEN, cw = Math.cos(lavafeldWinkel), sw = Math.sin(lavafeldWinkel), mx = lavaspalte.x, mz = lavaspalte.z;
        let n = 0, sh = 0, sxx = 0, szz = 0, sxh = 0, szh = 0;                // Ausgleichsebene (in Feldkoordinaten ohne Mischglieder)
        for (let lx = -laengs + 2; lx < laengs; lx += 4) for (let lz = -quer + 2; lz < quer; lz += 4) {
          if ((lx / laengs) ** 2 + (lz / quer) ** 2 > 1) continue;
          const h = hohen.hill(mx + lx * cw + lz * sw, mz - lx * sw + lz * cw);
          n++; sh += h; sxx += lx * lx; szz += lz * lz; sxh += lx * h; szh += lz * h;
        }
        const e0 = sh / n, ex = sxh / sxx, ez = szh / szz, m = new THREE.Vector2(mx, mz);
        const ebene = (x, z) => { const dx = x - mx, dz = z - mz; return e0 + ex * (dx * cw - dz * sw) + ez * (dx * sw + dz * cw); };
        // Ufer wie beim Wassersee (Alex: „zu perfekt rund – ähnlich natürlich wie der Wassersee“): Buchten und Landzungen
        // (Wellen 2, 3, 5) und kleinere Zacken (8, 13), in jeder Welt anders gedreht. Die WIRKZONE bleibt die Ellipse
        // (heilen, aufladen: feldAbstand < 1; quellen.js unverändert) – wie beim Wassersee, dessen Zone auch der Kreis
        // geblieben ist. Das Ufer liegt nirgends außerhalb davon (Feldmaß ≤ 1): wo Lava zu sehen ist, wirkt sie auch.
        const ph = lavafeldWinkel * 7.3;
        const umriss = (w) => { const c = Math.cos(w), s = Math.sin(w), u = w + ph;
          const g = 0.885 + 0.07 * Math.sin(2 * u + 0.6) + 0.055 * Math.sin(3 * u - 1.1) + 0.035 * Math.sin(5 * u + 2.3) + 0.026 * Math.sin(8 * u + 4.1) + 0.016 * Math.sin(13 * u + 0.9) + 0.009 * Math.sin(21 * u + 2.9);
          // (weich auf 1 begrenzt: Landzungen reichen bis an den Zonenrand, ohne dort als Ellipsenbogen abgeschnitten zu wirken)
          return (g > 0.94 ? 0.94 + 0.06 * Math.tanh((g - 0.94) / 0.06) : g) / Math.hypot((c * cw - s * sw) / laengs, (c * sw + s * cw) / quer); };
        /** Lage eines Punkts im See: 0 = Mitte, 1 = Rand */
        const innen = (q) => q.distanceTo(m) / umriss(Math.atan2(q.y - mz, q.x - mx));
        /** Lauf, der am Rand endet, weich bis unter die Oberfläche führen (anteil = so weit zur Mitte) */
        const hinein = (lp, anteil = 0.62) => { lp = lp.slice(); while (lp.length > 12 && innen(lp[lp.length - 1]) < 0.98) lp.pop();
          const e = lp[lp.length - 1], w = Math.atan2(e.y - mz, e.x - mx), ziel = new THREE.Vector2(mx + Math.cos(w) * umriss(w) * anteil, mz + Math.sin(w) * umriss(w) * anteil);
          const v = Math.min(8, lp.length - 1), k = new THREE.SplineCurve([lp[lp.length - 1 - v], lp[lp.length - 1 - (v >> 1)], e, e.clone().lerp(ziel, 0.5), ziel]);
          return [...lp.slice(0, lp.length - 1 - v), ...k.getSpacedPoints(Math.max(2, Math.round(k.getLength() / 2)))]; };
        feldsee = { m, umriss, ebene, innen, hinein, neigung: Math.hypot(ex, ez), mitteY: e0 };
      }
      const TEICH_FERN = 1.75;                                                // so weit vor dem Feld (in Feldhalbmessern) hat ein Teich Platz
      let teich = null, iDirekt = voll.length - 1, zielDirekt = SOHLE_MIN;
      {
        let iTief = -1, tief = Infinity, iNah = voll.length - 1, nah = Infinity;
        for (let i = Math.floor(voll.length * 0.5); i < voll.length; i++) {
          const h = hh(voll[i].x, voll[i].y);
          if (feldNah(voll[i]) >= 1.3) { if (h < tief) { tief = h; iTief = i; } }   // vor dem Feld … / im Feld (versengter Boden)
          else if (h < nah) { nah = h; iNah = i; }
        }
        const anstieg = iTief < 0 ? 0 : nah - tief;
        info.lavaTal = { tiefpunktVorEnde: iTief < 0 ? 0 : (voll.length - 1 - iTief) * 2, tiefpunkt: +tief.toFixed(2), feld: +nah.toFixed(2), feldVorEnde: (voll.length - 1 - iNah) * 2, feldNahAmEnde: +feldNah(voll[iNah]).toFixed(2), anstiegZumFeld: +anstieg.toFixed(2) };
        if (anstieg <= 0.15) { iDirekt = iNah; zielDirekt = Math.max(SOHLE_MIN, nah); }
        else {
          const luft = (q) => { let a = Infinity; for (const o of hindernisse) a = Math.min(a, Math.hypot(o.x - q.x, o.z - q.y) - o.r);
            if (katapult) a = Math.min(a, Math.hypot(katapult.x - q.x, katapult.z - q.y) - katapult.r);
            return Math.min(a, (feldNah(q) - 1.3) * 40 + 4); };                 // auch der versengte Boden des Feldes bleibt unberührt
          // Mitte des Teichs: am Tiefpunkt des Laufs oder knapp daneben – dort, wo am meisten Platz ist (Bäume und Felsen
          // bleiben stehen, die Bahn vor dem Katapult bleibt frei) und das Gelände nicht ansteigt
          let m = voll[iTief].clone(), best = -Infinity;
          for (let dx = -24; dx <= 24; dx += 2) for (let dz = -24; dz <= 24; dz += 2) {
            const q = new THREE.Vector2(voll[iTief].x + dx, voll[iTief].y + dz);
            const wert = Math.min(luft(q), 28) - 0.35 * Math.hypot(dx, dz) - 4 * Math.max(0, hh(q.x, q.y) - tief) - (feldNah(q) < TEICH_FERN ? 100 : 0);
            if (wert > best) { best = wert; m = q; }
          }
          const R0 = THREE.MathUtils.clamp((luft(m) - 1.5 - MULDE_RAND) / 1.3, 11, 20);
          const umriss = (w) => R0 * (1 + 0.15 * Math.sin(2 * w + 1.1) + 0.09 * Math.sin(3 * w - 0.7) + 0.05 * Math.sin(5 * w + 2.0));   // gelappter Rand
          const grund = Math.max(SOHLE_MIN, tief - 0.5);
          // Strom und Abfluss verlassen den alten Lauf am Rand des Teichs und laufen von dort auf seine Mitte zu
          let iNah = iTief; for (let i = Math.floor(voll.length * 0.5); i < voll.length; i++) if (voll[i].distanceTo(m) < voll[iNah].distanceTo(m)) iNah = i;
          let iStrom = iNah, iAb = iNah;
          while (iStrom > 12 && voll[iStrom].distanceTo(m) < R0 * 1.15 + 6) iStrom--;
          while (iAb < voll.length - 8 && voll[iAb].distanceTo(m) < R0 * 1.15 + 6) iAb++;
          /** Lauf weich bis kurz vor die Teichmitte führen */
          const hinein = (lp) => { const e = lp[lp.length - 1], ziel = m.clone().add(e.clone().sub(m).setLength(R0 * 0.4));
            const v = Math.min(8, lp.length - 1), k = new THREE.SplineCurve([lp[lp.length - 1 - v], lp[lp.length - 1 - (v >> 1)], e, e.clone().lerp(ziel, 0.5), ziel]);
            return [...lp.slice(0, lp.length - 1 - v), ...k.getSpacedPoints(Math.max(2, Math.round(k.getLength() / 2)))]; };
          // (liegt das Tal dort fast auf Seehöhe, lässt sich keine Mulde graben – der Fladen steht dann auf dem Boden)
          teich = { m, R0, umriss, grund, basis: Math.min(grund, tief - 0.15), spiegelY: Math.max(tief + 0.5, grund + 0.9), iStrom, iAb, hinein, luft: +luft(m).toFixed(1) };
          // der Boden der Mulde reicht etwas über den Fladen hinaus: sonst schneidet das grobe Geländenetz (5 m) seinen Rand eckig ab
          mulde(m.x, m.y, (w) => umriss(w) + MULDE_RAND, R0 * 1.3 + MULDE_RAND, grund, 7.5, 0x231b17, (w) => umriss(w) - 3);
        }
      }
      // Hauptstrom: Krater → Teich. Ohne Teich (das Feld liegt am tiefsten) läuft er über den Rand in den Lavasee und
      // taucht dort unter dessen Oberfläche.
      const punkte = teich ? teich.hinein(voll.slice(0, teich.iStrom + 1)) : feldsee ? feldsee.hinein(voll) : voll.slice(0, iDirekt + 1);
      const imFeld = (lp) => (i) => THREE.MathUtils.smoothstep(feldNah(lp[i]), 1.3, 1.8);   // im Feld gräbt sich nichts ein
      const { boden, sohle } = tiefeEin(punkte, { tiefe: 1.6, kern: 8.5, breit: 20, farbe: 0x231b17, mindest: teich ? teich.grund : zielDirekt, staerke: imFeld(punkte) });
      haltFrei(punkte, 11);
      // Abfluss des Lavasees: Er läuft dort über, wo der alte Lauf das Feld erreicht, und rinnt den Hang hinab in den Teich
      // (liegt das Feld hinter einer flachen Kuppe, gräbt sich der Abfluss dahinter eine Rinne durch sie hindurch)
      let ablauf = null;
      if (teich) {
        const rest = voll.slice(teich.iAb).reverse(), stuetzen = [];
        if (feldsee) {
          while (rest.length > 14 && feldsee.innen(rest[0]) < 1.04) rest.shift();
          const e = rest[0], w = Math.atan2(e.y - feldsee.m.y, e.x - feldsee.m.x), R = feldsee.umriss(w);
          stuetzen.push(new THREE.Vector2(feldsee.m.x + Math.cos(w) * R * 0.68, feldsee.m.y + Math.sin(w) * R * 0.68), new THREE.Vector2(feldsee.m.x + Math.cos(w) * R * 0.9, feldsee.m.y + Math.sin(w) * R * 0.9));
        }
        for (let i = 0; i < rest.length; i++) if (i % 5 === 0 || i === rest.length - 1) stuetzen.push(rest[i]);
        const k = new THREE.SplineCurve(stuetzen);
        ablauf = teich.hinein(k.getSpacedPoints(Math.max(2, Math.round(k.getLength() / 2))));
        // im Feld selbst liegt die Lava auf dem versengten Boden (dessen Zeichnung folgt dem gespielten Gelände); erst
        // außerhalb gräbt sie sich ein Bett
        tiefeEin(ablauf, { tiefe: 1.1, kern: 6, breit: 14, farbe: 0x231b17, mindest: teich.grund, staerke: imFeld(ablauf) });
        haltFrei(ablauf, 8);
      }
      if (feldsee) {
        // Becken: der Boden liegt SEE_TIEF unter der Ausgleichsebene (nur das gezeichnete Netz; gespielt wird wie bisher)
        mulde(feldsee.m.x, feldsee.m.y, (w) => feldsee.umriss(w) + MULDE_RAND, LAVAFELD_HALBACHSEN.laengs + MULDE_RAND, (x, z) => feldsee.ebene(x, z) - SEE_TIEF, 7.5, 0x231b17, (w) => feldsee.umriss(w) - 3);
        if (lavafeldGruppe) {
          // Die alten Risse mit ihren Felslippen (lavaspalte.js) weichen dem See – sie werden nur ausgeblendet: quellen.js baut
          // das Feld außerhalb von nurOptik, an Zahl und Reihenfolge seiner Objekte darf sich nichts ändern. Der versengte
          // Boden (letztes Kind) bleibt als dunkler Saum ums Ufer und folgt jetzt dem gezeichneten Gelände.
          const kinder = lavafeldGruppe.children, bo = kinder[kinder.length - 1], bp = bo && bo.geometry && bo.geometry.attributes.position;
          for (let i = 0; i < kinder.length - 1; i++) kinder[i].visible = false;
          // (höchster Punkt der Umgebung: sein Raster ist ein anderes als das des Geländes – sonst stößt das Gelände an Böschungen durch)
          if (bp) { for (let i = 0; i < bp.count; i++) { let y = -Infinity; for (let dx = -2.5; dx <= 2.5; dx += 1.25) for (let dz = -2.5; dz <= 2.5; dz += 1.25) y = Math.max(y, hh(bp.getX(i) + dx, bp.getZ(i) + dz)); bp.setY(i, y + 0.1); } bp.needsUpdate = true; }
          // … und ist ums Ufer kräftiger: ein verbrannter, ausgefranster Saum (bis ~9 m), in dem der See liegt – nicht eine
          // Scheibe im grünen Gras. (Nur die Farbwerte des vorhandenen Netzes; auf die Wirkzone hat das keinen Einfluss.)
          const bc = bo && bo.geometry && bo.geometry.attributes.color;
          if (bp && bc && bc.itemSize === 4) { const q = new THREE.Vector2();
            for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i); q.set(x, z);
              const w = Math.atan2(z - feldsee.m.y, x - feldsee.m.x), d = q.distanceTo(feldsee.m) - feldsee.umriss(w);      // m außerhalb des Ufers
              const zacke = Math.sin(x * 0.21 + z * 0.13) * Math.sin(x * 0.07 - z * 0.31) + 0.5 * Math.sin(x * 0.53 - z * 0.41);
              bc.setW(i, 0.86 * Math.pow(THREE.MathUtils.clamp((7 + 1.7 * zacke - d) / 6.5, 0, 1), 1.2)); }
            bc.needsUpdate = true; }
        }
        info.feldsee = { mitte: +feldsee.mitteY.toFixed(2), neigung: +(feldsee.neigung * 100).toFixed(1), zulauf: teich ? "abfluss" : "strom" };
      }
      info.lava = { punkte: punkte.length, laenge: punkte.length * 2, tiefsterEinschnitt: +Math.max(...boden.map((b, i) => b - sohle[i])).toFixed(1), tiefsteSohle: +Math.min(...sohle).toFixed(2) };
      if (teich) info.lavateich = { x: Math.round(teich.m.x), z: Math.round(teich.m.y), r: +teich.R0.toFixed(1), platz: teich.luft, grund: +teich.grund.toFixed(2), spiegel: +teich.spiegelY.toFixed(2), ablauf: ablauf.length * 2 };
      // Alex 20.12.: „Lava ist immer noch zu flach und 2D. Normal schiebt sich Lava doch in zäher Masse den Berg hinunter.“
      // Der Strom ist jetzt ein KÖRPER: ein feines Netz über die ganze Breite, das der Schattierer zu einem gewölbten,
      // bis 1,7 m dicken Wulst anhebt. Schübe wandern langsam talwärts (der Wulst schwillt an und ab), die Oberfläche
      // wirft quer liegende, in der Mitte vorauseilende Falten (Stricklava). Die Kruste wird von der Sonne beleuchtet –
      // Falten und Flanken haben Licht und Schatten –, in den Tälern der Falten und an aufgerissenen Stellen glüht es.
      const LAVA_FORM = `
        ${RAUSCHEN}
        // Claude 20.12.: Die Strömung ist in der Mitte und am Hang schneller als am Rand und im Flachen. Lief die Zeit
        // dabei einfach weiter, wurde das Muster immer stärker verzerrt – nach einer Minute bestand die Kruste nur noch aus
        // feinen Längsstreifen, nach zwanzig aus Flimmern. Deshalb laufen jetzt ZWEI gegeneinander versetzte Durchläufe von je
        // LAVA_TAKT Sekunden, die ineinander überblenden: Jeder fließt wie bisher, beginnt aber immer wieder unverzerrt,
        // während gerade der andere zu sehen ist. Die Verzerrung bleibt so für beliebig lange Runden gleich klein.
        const float LAVA_TAKT = 16.0;
        /** Weg der Strömung im Durchlauf k (0 oder 1) – pendelt um 0, statt unbegrenzt zu wachsen */
        float lavaZug(float st, float zeit, float k) { return (fract(zeit / LAVA_TAKT + 0.5 * k) - 0.5) * LAVA_TAKT * (0.20 + 0.55 * st); }
        /** Anteil von Durchlauf 0 (1 = allein zu sehen); 60 % der Zeit ist nur ein Durchlauf sichtbar */
        float lavaGewicht(float zeit) { return smoothstep(0.3, 0.7, 1.0 - abs(2.0 * fract(zeit / LAVA_TAKT) - 1.0)); }
        // Höhe der Oberfläche über dem Bett in einem Durchlauf: x = quer (0..1), s = Meter entlang, st = Gefälle (0..1)
        float lavaHoeheEin(float x, float s, float st, float zug) {
          float q = 1.0 - abs(x - 0.5) * 2.0;                                  // 0 am Rand, 1 in der Mitte
          float wulst = pow(max(q, 0.0), 0.42);                                 // steile Flanken, breiter, flacher Rücken
          // Schübe: unregelmäßig – mal ein dicker Wulst, mal fast nur ein Rinnsal (Rauschen wandert mit dem Strom)
          float schub = 0.62 + 0.34 * sin((s - zug * 4.0) * 0.21 + 1.7 * sin(s * 0.043)) + 0.20 * sin((s - zug * 2.6) * 0.47)
            + 0.55 * (bRausch(vec2((s - zug * 3.2) * 0.055, 3.7)) - 0.5);
          // Falten: quer, in der Mitte voraus (die Mitte fließt schneller als der Rand)
          float bogen = s - zug * (1.2 + 2.6 * q) + 2.6 * q * q;
          float falten = sin(bogen * 1.45 + 2.0 * bRausch(vec2(x * 3.0, s * 0.25))) * 0.5 + 0.5;
          falten = falten * falten;
          float knollen = bRausch(vec2(x * 4.0, bogen * 0.55));
          return wulst * (0.78 + 0.5 * st) * schub * (1.0 + 0.16 * falten * q + 0.26 * (knollen - 0.5)) + 0.09 * falten * q;
        }
        float lavaHoehe(float x, float s, float st, float zeit) {
          float w = lavaGewicht(zeit);
          if (w > 0.999) return lavaHoeheEin(x, s, st, lavaZug(st, zeit, 0.0));
          if (w < 0.001) return lavaHoeheEin(x, s + 61.0, st, lavaZug(st, zeit, 1.0));
          return mix(lavaHoeheEin(x, s + 61.0, st, lavaZug(st, zeit, 1.0)), lavaHoeheEin(x, s, st, lavaZug(st, zeit, 0.0)), w);
        }`;
      const mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]),
        vertexShader: `
          uniform float zeit;
          attribute float aSteil; attribute vec3 aRicht; attribute float aHeiss; attribute float aDick;
          varying vec2 vUv; varying float vSteil; varying vec3 vWelt; varying float vHoehe; varying vec3 vRicht; varying float vHeiss;
          #include <common>
          #include <fog_pars_vertex>
          ${LAVA_FORM}
          void main() {
            vUv = uv; vSteil = aSteil; vRicht = aRicht; vHeiss = aHeiss;
            vHoehe = lavaHoehe(uv.x, uv.y, aSteil, zeit) * (0.55 + 0.45 * aHeiss) * aDick;
            vec3 p = position + vec3(0.0, vHoehe * 2.2, 0.0);
            vWelt = (modelMatrix * vec4(p, 1.0)).xyz;
            vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          uniform float zeit; uniform float uAusbruch;
          varying vec2 vUv; varying float vSteil; varying vec3 vWelt; varying float vHoehe; varying vec3 vRicht; varying float vHeiss;
          #include <common>
          #include <fog_pars_fragment>
          ${LAVA_FORM}
          vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
          // Abstand zum Rand der nächsten Krustenscholle (Zellmuster): 0 im Riss, groß mitten auf der Scholle
          float schollen(vec2 p) {
            vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              vec2 g = vec2(float(x), float(y)), o = vec2(bHash(i + g), bHash(i + g + 17.3));
              float d = length(g + o - f);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
            }
            return d2 - d1;
          }
          // Glühfarbe nach Temperatur: schwarz → dunkelrot → orange → gelb → fast weiß (Werte über 1 überstrahlen)
          vec3 gluehen(float T) {
            vec3 c = vec3(0.0);
            c = mix(c, vec3(0.30, 0.012, 0.0), smoothstep(0.08, 0.32, T));
            c = mix(c, vec3(1.25, 0.20, 0.01), smoothstep(0.30, 0.58, T));
            c = mix(c, vec3(2.3, 0.95, 0.10), smoothstep(0.55, 0.82, T));
            c = mix(c, vec3(3.2, 2.3, 0.95), smoothstep(0.82, 1.05, T));
            return c;
          }
          /** Farbe (vor der Tonwertkurve) in einem Durchlauf: s = Meter entlang, zug = Weg der Strömung in diesem Durchlauf */
          vec3 lavaFarbe(float s, float zug) {
            float q = 1.0 - abs(vUv.x - 0.5) * 2.0;
            // Flächenrichtung je Bildpunkt aus der Form selbst (glatt, mit allen Falten): Gefälle quer und längs
            float e = 0.012, es = 0.12, h0 = lavaHoeheEin(vUv.x, s, vSteil, zug);
            float gq = (lavaHoeheEin(vUv.x + e, s, vSteil, zug) - h0) / (e * vRicht.z) * 2.2;
            float gl = (lavaHoeheEin(vUv.x, s + es, vSteil, zug) - h0) / es * 2.2;
            vec3 quer = vec3(vRicht.x, 0.0, vRicht.y), laengs = vec3(vRicht.y, 0.0, -vRicht.x);
            vec3 n = normalize(vec3(0.0, 1.0, 0.0) - quer * gq - laengs * gl);
            float bogen = s - zug * (1.2 + 2.6 * q) + 2.6 * q * q;
            float falten = sin(bogen * 1.45 + 2.0 * bRausch(vec2(vUv.x * 3.0, s * 0.25))) * 0.5 + 0.5;
            float tal = 1.0 - falten;                                              // Tal zwischen zwei Falten
            // Kruste: grauschwarz, rau, von Sonne und Himmel beleuchtet
            vec3 sonne = normalize(vec3(320.0, 520.0, 180.0));
            float licht = 0.30 + 0.85 * max(dot(n, sonne), 0.0) * (0.55 + 0.45 * falten);
            float rauh = bRausch(vec2(vUv.x * 30.0, bogen * 5.0)) * 0.6 + bRausch(vec2(vUv.x * 9.0, bogen * 1.7)) * 0.4;
            vec3 kruste = vec3(0.075, 0.062, 0.058) * (0.55 + 0.9 * rauh) * licht;
            // Glut: in den Faltentälern, in Rissen der Kruste und dort, wo ein Schub die Kruste aufreißt; am Rand erstarrt
            vec2 p = vec2(vUv.x * 5.0, bogen * 0.42);
            float riss = schollen(p + 0.4 * vec2(bRausch(p * 1.3), bRausch(p * 1.3 + 5.0)));
            float offen = (1.0 - smoothstep(0.0, 0.16 + 0.10 * q, riss)) * (0.45 + 0.55 * q);
            offen = max(offen, smoothstep(0.62, 0.98, tal) * (0.25 + 0.75 * q) * 0.85);
            float schub = smoothstep(1.0, 1.75, vHoehe) ;                           // dicke, frische Schübe sind heißer
            float atem = 0.86 + 0.14 * sin(zeit * 0.6 + s * 0.11 + rauh * 4.0);
            // Unruhe: Strecken mit offener, hell glühender Rinne wechseln mit fast geschlossener Kruste; helle Schubfronten
            // laufen talwärts
            float strecke = 0.55 + 0.9 * bRausch(vec2((s - zug * 1.6) * 0.05, 9.1)) * bRausch(vec2(s * 0.017 + 4.0, zeit * 0.03));
            float front = smoothstep(0.75, 1.0, sin((s - zug * 4.0) * 0.21 + 1.7 * sin(s * 0.043))) * q;
            offen = clamp(offen * strecke + 0.55 * front * (0.4 + 0.6 * bRausch(vec2(vUv.x * 6.0, bogen))), 0.0, 1.0);
            float T = (offen * (0.72 + 0.30 * q) + 0.16 * q * q + 0.25 * schub * q + 0.22 * vSteil * q) * atem * smoothstep(0.0, 0.3, q) * (1.0 + 0.22 * uAusbruch);
            T *= mix(0.10, 1.0, smoothstep(0.0, 0.75, vHeiss));                 // zum Zungenende hin erstarrt der Strom
            vec3 c = kruste * (1.0 - smoothstep(0.25, 0.6, T)) + gluehen(T);
            // Widerschein der Glut auf der Kruste daneben
            c += vec3(0.55, 0.12, 0.01) * 0.22 * q * (1.0 - offen) * atem;
            return c;
          }
          void main() {
            float w = lavaGewicht(zeit);
            vec3 c;                                                                // meist ist nur ein Durchlauf zu rechnen
            if (w > 0.999) c = lavaFarbe(vUv.y, lavaZug(vSteil, zeit, 0.0));
            else if (w < 0.001) c = lavaFarbe(vUv.y + 61.0, lavaZug(vSteil, zeit, 1.0));
            else c = mix(lavaFarbe(vUv.y + 61.0, lavaZug(vSteil, zeit, 1.0)), lavaFarbe(vUv.y, lavaZug(vSteil, zeit, 0.0)), w);
            c = pow(aces(c), vec3(0.4545));
            gl_FragColor = vec4(c, 1.0);
            #include <fog_fragment>
          }`,
        fog: true,
      });
      // Breite: seitliche Lappen (mal ein, mal zwei Meter weit ausgeflossen), am Hang schmaler und schneller, im Tal
      // breit und träge, und am Lavafeld läuft der Strom zu einem breiten Fuß aus
      const lappen = (t) => { const s = t * punkte.length * 2; return Math.max(0, Math.sin(s / 23 + 1.1)) ** 3 * 3.2 + Math.max(0, Math.sin(s / 9.7 + 4.0)) ** 4 * 1.8 + 0.9 * Math.sin(s / 41) + 0.5 * Math.sin(s / 5.3); };
      const gefaelleBei = (t) => { const i = Math.min(punkte.length - 4, Math.max(3, Math.round(t * (punkte.length - 1)))), a = punkte[i - 3], b = punkte[i + 3], hh = gelaende ? gelaende.hoeheWeit : hohen.hill; return Math.abs(hh(a.x, a.y) - hh(b.x, b.y)) / Math.max(1, a.distanceTo(b)); };
      const laengeStrom = laengeDes(punkte);
      // Ende des Stroms: am Teich kaum breiter, in den See hinein etwas breiter (er läuft über den Rand aus)
      const ende = (t) => (teich ? 1 + 0.2 * THREE.MathUtils.smoothstep(t, 0.965, 1.0) : 1 + 0.3 * THREE.MathUtils.smoothstep(t * laengeStrom, laengeStrom - 46, laengeStrom - 18));
      const breite = (t) => (11 + 5.0 * (1 - THREE.MathUtils.smoothstep(gefaelleBei(t), 0.05, 0.5)) + 1.6 * lappen(t)) * ende(t);
      /** Dicke am Ende im See: der Wulst taucht unter dessen Oberfläche ab */
      const flachAus = (t) => 1 - 0.9 * THREE.MathUtils.smoothstep(t * laengeStrom, laengeStrom - 17, laengeStrom - 3);
      /** im Feld liegt die Lava AUF dem (gezeichneten) Boden – das Band darf dort auch ein Stück ansteigen */
      const aufFeld = (lp) => (i) => hh(lp[i].x, lp[i].y) + 0.1 - 3 * THREE.MathUtils.smoothstep(feldNah(lp[i]), 1.2, 1.42);
      /** Dicke eines Laufs, der im Teich endet: im Teich (die letzten Meter) taucht er unter dessen Oberfläche ab */
      const taucht = (lp) => { const L = laengeDes(lp), ab = teich.R0 * 0.75; return (t) => 1 - 0.85 * THREE.MathUtils.smoothstep(t * L, L - ab, L - 1); };
      const lava = new THREE.Mesh(koerper(punkte, breite, 0.1, 18, () => 1, teich ? taucht(punkte) : flachAus, teich ? undefined : aufFeld(punkte)), mat);
      mat.uniforms.uAusbruch = ausbruch.staerke;
      sichtbarWenn(lava);
      gruppe.add(lava);
      (fe.zeitMaterialien ??= []).push(mat);
      // Lichthof: Die Glut strahlt auf Ufer und Umgebung ab – ein breites, weiches, aufaddiertes Band über dem Strom
      const hofMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]),
        vertexShader: SCHATTIERER_KOPF,
        fragmentShader: `
          uniform float zeit;
          varying vec2 vUv; varying float vSteil; varying vec3 vWelt;
          #include <common>
          #include <fog_pars_fragment>
          void main() {
            float mitte = 1.0 - abs(vUv.x - 0.5) * 2.0;
            float atem = 0.8 + 0.2 * sin(zeit * 0.6 + vUv.y * 0.11) + 0.06 * sin(zeit * 5.3 + vUv.y * 0.9);
            float a = pow(mitte, 2.2) * 0.42 * atem * (1.0 + 0.5 * vSteil);
            gl_FragColor = vec4(vec3(1.0, 0.34, 0.06) * a, a);
            ${DUNST_ADDITIV}
          }`,
        transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending,
      });
      const hof = new THREE.Mesh(band(punkte, () => 34, 1.4), hofMat);
      hof.renderOrder = 8;
      gruppe.add(hof);
      (fe.zeitMaterialien ??= []).push(hofMat);

      // ---- Lavafladen (Teich und See): zähe, gut meterdicke Lava mit steilem Randwulst. Die Kruste ist in Schollen
      // zerbrochen, die langsam treiben; in den Rissen dazwischen glüht es – hell an Zuflüssen und über den Spalten, zum
      // Rand hin alt und fast geschlossen. Am Fuß des Randes quillt stellenweise frische Lava hervor.
      //   basis(x, z) = Höhe des Bodens, hub(x, z, basis) = Dicke; zu = heiße Stellen (zwei Punkte), trieb = Richtung der
      //   Schollen, spalten = bis zu fünf Strecken [x1, z1, x2, z2], randMass = [erstarrt ab, erstarrt bis, Zehen ab] (0…1)
      const baueFladen = ({ name, m, umriss, basis, hub, zu, trieb, spalten = [], randMass = [0.72, 0.97, 0.93], gross = 0, wulst = 0.45, ringe = 18, seg = 84, hofY, hofStark = 1, hofWeit = 1.5 }) => {
        const pos = [], rand = [], richt = [], hubA = [], index = [];
        for (let r = 0; r <= ringe; r++) for (let s = 0; s <= seg; s++) {
          const f = Math.pow(r / ringe, 0.62), w = s / seg * Math.PI * 2, R = umriss(w), x = m.x + Math.cos(w) * R * f, z = m.y + Math.sin(w) * R * f, b = basis(x, z);
          pos.push(x, b, z); rand.push(f); richt.push(Math.cos(w), Math.sin(w), R); hubA.push(hub(x, z, b));
          if (r && s) { const a = (r - 1) * (seg + 1) + s - 1, b2 = a + 1, c = r * (seg + 1) + s - 1, d = c + 1; index.push(a, b2, c, b2, d, c); }   // Oberseite nach oben
        }
        const tg = new THREE.BufferGeometry();
        tg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        tg.setAttribute("aRand", new THREE.Float32BufferAttribute(rand, 1));       // 0 = Mitte, 1 = Rand
        tg.setAttribute("aRicht", new THREE.Float32BufferAttribute(richt, 3));     // Richtung nach außen (x, z) und Halbmesser dort
        tg.setAttribute("aHub", new THREE.Float32BufferAttribute(hubA, 1));        // Dicke des Fladens an dieser Stelle
        tg.setIndex(index);
        const sp = []; for (let i = 0; i < 5; i++) sp.push(spalten[i] ? new THREE.Vector4(...spalten[i]) : new THREE.Vector4(1e4, 1e4, 1e4, 1e4));
        const fladenMat = new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 }, uZu: { value: zu }, uTrieb: { value: trieb },
            uSpalten: { value: sp }, uRandMass: { value: new THREE.Vector3(...randMass) }, uGross: { value: gross }, uWulst: { value: wulst } }]),
          vertexShader: `
            uniform float zeit;
            attribute float aRand; attribute vec3 aRicht; attribute float aHub; uniform float uWulst;
            varying vec3 vWelt; varying float vRand; varying vec3 vRicht; varying float vHub;
            #include <common>
            #include <fog_pars_vertex>
            void main() {
              vRand = aRand; vRicht = aRicht; vHub = aHub;
              float wulst = pow(max(1.0 - aRand * aRand * aRand, 0.0), uWulst);        // flacher Rücken, steiler Rand (0,45) bzw. runde Böschung
              float atem = 1.0 + 0.05 * sin(zeit * 0.31 + position.x * 0.13) + 0.04 * sin(zeit * 0.23 + position.z * 0.17);
              vec3 p = position + vec3(0.0, aHub * wulst * atem, 0.0);
              vWelt = (modelMatrix * vec4(p, 1.0)).xyz;
              vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
              gl_Position = projectionMatrix * mvPosition;
              #include <fog_vertex>
            }`,
          fragmentShader: `
            uniform float zeit; uniform vec4 uZu; uniform vec2 uTrieb; uniform float uAusbruch; uniform vec4 uSpalten[5]; uniform vec3 uRandMass; uniform float uGross; uniform float uWulst;
            varying vec3 vWelt; varying float vRand; varying vec3 vRicht; varying float vHub;
            #include <common>
            #include <fog_pars_fragment>
            ${RAUSCHEN}
            vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
            // Zellmuster: x = Abstand zum Rand der Scholle (0 im Riss), y = Kennzahl der Scholle (0…1)
            vec2 schollen(vec2 p) {
              vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
              for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                vec2 g = vec2(float(x), float(y)), o = vec2(bHash(i + g), bHash(i + g + 17.3));
                float d = length(g + o - f);
                if (d < d1) { d2 = d1; d1 = d; id = bHash(i + g + 41.7); } else if (d < d2) { d2 = d; }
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
            // Risse zwischen den Krustenschollen (x = Abstand zum nächsten Riss, y = Kennzahl der Scholle); die Schollen
            // treiben langsam. Im großen See (uGross): außen wenige große, alte Platten, wo es heiß ist, sind sie in kleine
            // Stücke zerbrochen.
            vec2 platten(vec2 p, float heiss) {
              vec2 q = (p - uTrieb * zeit * 0.09) * 0.24;
              q += 0.5 * vec2(bRausch(q * 0.7 + vec2(0.0, zeit * 0.015)), bRausch(q * 0.7 + vec2(7.3, -zeit * 0.015)));
              if (uGross < 0.5) return schollen(q);
              vec2 grob = schollen(q * 0.46 + 3.7);
              // (fern der Spalten sind die feinen Risse ohnehin zu – dort das zweite Zellmuster sparen; 0,3 liegt über allem,
              //  was weiter unten noch unterschieden wird, das Bild bleibt also gleich)
              if (heiss < 0.55) return vec2(min(0.3, grob.x * 1.6), grob.y);
              vec2 fein = schollen(q);
              float f2 = fein.x + 0.7 * (1.0 - heiss);
              // (Kennzahl: die der großen Platte; erst wo die feinen Risse wirklich offen sind, zählt das kleine Stück – ohne Sprung)
              return vec2(min(f2, grob.x * 1.6), mix(grob.y, fein.y, smoothstep(0.7, 0.9, heiss)));
            }
            // Abstand zur nächsten Spalte, aus der die Lava quillt (Strecken; ungenutzte liegen weit draußen)
            float spaltAbstand(vec2 p) {
              float d = 1.0e4;
              for (int i = 0; i < 5; i++) { vec2 a = uSpalten[i].xy, ab = uSpalten[i].zw - a; float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1.0e-4), 0.0, 1.0); d = min(d, length(p - a - ab * t)); }
              return d;
            }
            void main() {
              float f = vRand; vec2 p = vWelt.xz;
              // Hitze: an den Zuflüssen frisch und hell, zum Rand hin alt und fast geschlossen
              vec2 a = p - uZu.xy, b = p - uZu.zw;
              float zu = max(exp(-dot(a, a) / 90.0), 0.8 * exp(-dot(b, b) / 60.0));
              // Spalten: geschlängelte Linien, an denen die Lava aufquillt – dort ist die Kruste jung und offen, in der Spalte
              // selbst steht die blanke Schmelze
              vec2 ps = p + 5.0 * vec2(bRausch(p * 0.05) - 0.5, bRausch(p * 0.05 + 9.0) - 0.5) + 1.4 * vec2(bRausch(p * 0.27) - 0.5, bRausch(p * 0.27 + 4.0) - 0.5);
              float ds = spaltAbstand(ps);
              zu = max(zu, 0.9 * exp(-ds * ds / 75.0));
              float schmelze = exp(-ds * ds / 2.6) * (0.5 + 0.5 * bRausch(vec2(ps.x * 0.16 + zeit * 0.06, ps.y * 0.16 - zeit * 0.04))) * (0.85 + 0.15 * sin(zeit * 1.1 + p.x * 0.31 + p.y * 0.23));
              float heiss = smoothstep(0.10, 0.5, zu);
              vec2 pl = platten(p, heiss); float riss = pl.x, kenn = pl.y;
              // Relief: jede Scholle ist eine eigene, leicht gewölbte Platte (verschieden dick), ihre Oberfläche ist rau
              float rauh = bRausch(p * 2.3) * 0.6 + bRausch(p * 0.7) * 0.4;
              float hoehe = smoothstep(0.0, 0.22, riss) * (0.55 + 0.9 * kenn) + 0.30 * rauh + 0.10 * bRausch(p * 6.1);
              // Flächenrichtung: Wölbung des Fladens (zum Rand steil) + Relief der Schollen (aus den Bildschirm-Ableitungen)
              float neig = vHub * uWulst * pow(max(1.0 - f * f * f, 0.03), uWulst - 1.0) * (-3.0 * f * f) / vRicht.z;
              vec3 n0 = normalize(vec3(-neig * vRicht.x, 1.0, -neig * vRicht.y));
              vec3 dpx = dFdx(vWelt), dpy = dFdy(vWelt), r1 = cross(dpy, n0), r2 = cross(n0, dpx);
              float det = dot(dpx, r1);
              vec3 n = normalize(abs(det) * n0 - 0.30 * sign(det) * (dFdx(hoehe) * r1 + dFdy(hoehe) * r2));
              vec3 sonne = normalize(vec3(320.0, 520.0, 180.0));
              float licht = 0.30 + 0.85 * max(dot(n, sonne), 0.0);
              vec3 kruste = mix(vec3(0.075, 0.062, 0.058), vec3(0.095, 0.066, 0.052), kenn) * (0.55 + 0.9 * rauh) * (0.72 + 0.56 * kenn) * licht;
              float offen = 1.0 - smoothstep(0.0, 0.10 + 0.16 * zu, riss);
              float atem = 0.86 + 0.14 * sin(zeit * 0.5 + rauh * 5.0 + p.x * 0.07);
              float fleck = smoothstep(0.55, 0.9, bRausch(p * 0.11 + vec2(zeit * 0.012, 3.1)));          // hier reißt die Kruste gerade weiter auf
              float grund = mix(0.62, 0.30, uGross * (1.0 - heiss));                                    // im großen See sind die Risse fern der Spalten fast erkaltet
              float T = offen * (grund + 0.4 * zu + 0.25 * fleck) + 0.07 + 0.55 * zu * smoothstep(0.35, 0.8, bRausch((p - uTrieb * zeit * 0.2) * 0.3));
              T += 0.95 * schmelze;
              T *= 1.0 - 0.8 * smoothstep(uRandMass.x, uRandMass.y, f);                                // am Rand erstarrt
              T += 0.75 * smoothstep(uRandMass.z, 1.0, f) * smoothstep(0.55, 0.8, bRausch(p * 0.3 + 11.0));    // glühende Zehen am Fuß des Randes
              T *= atem * (1.0 + 0.22 * uAusbruch);
              vec3 c = kruste * (1.0 - smoothstep(0.25, 0.6, T)) + gluehen(T);
              c += vec3(0.55, 0.12, 0.01) * 0.16 * (1.0 - offen) * atem * (1.0 - f) * mix(1.0, 0.25 + 0.75 * heiss, uGross);   // Widerschein der Glut auf der Kruste
              c = pow(aces(c), vec3(0.4545));
              gl_FragColor = vec4(c, 1.0);
              #include <fog_fragment>
            }`,
          fog: true,
        });
        fladenMat.uniforms.uAusbruch = ausbruch.staerke;
        const netz = new THREE.Mesh(tg, fladenMat);
        sichtbarWenn(netz); netz.name = name;
        gruppe.add(netz);
        (fe.zeitMaterialien ??= []).push(fladenMat);
        // Lichthof darüber (dasselbe aufaddierte Glühen wie über dem Strom, hier flächig)
        const hp = [], hu = [], hs = [], hi = [], HR = 6;
        for (let r = 0; r <= HR; r++) for (let s = 0; s <= seg; s++) {
          const f = r / HR, w = s / seg * Math.PI * 2, R = umriss(w) * hofWeit, x = m.x + Math.cos(w) * R * f, z = m.y + Math.sin(w) * R * f;
          hp.push(x, hofY(x, z), z);
          hu.push(1 - 0.5 * hofStark * (1 - f), 0); hs.push(0);
          if (r && s) { const a = (r - 1) * (seg + 1) + s - 1, b = a + 1, c = r * (seg + 1) + s - 1, d = c + 1; hi.push(a, b, c, b, d, c); }
        }
        const hg = new THREE.BufferGeometry();
        hg.setAttribute("position", new THREE.Float32BufferAttribute(hp, 3));
        hg.setAttribute("uv", new THREE.Float32BufferAttribute(hu, 2));
        hg.setAttribute("aSteil", new THREE.Float32BufferAttribute(hs, 1));
        hg.setIndex(hi);
        const fladenHof = new THREE.Mesh(hg, hofMat);
        fladenHof.renderOrder = 8;
        gruppe.add(fladenHof);
      };
      if (teich) {
        // ---- Abfluss des Lavasees: taucht am Rand aus dessen Oberfläche auf, talwärts breiter, mit seitlichen Lappen wie der Hauptstrom
        const laengeAb = laengeDes(ablauf), abTaucht = taucht(ablauf), // (im Lavasee liegt er flach unter der Kruste und bricht erst am Ufer hervor – kein stumpfer Anfang obenauf)
          abInnen = (t) => feldsee ? feldsee.innen(ablauf[Math.round(t * (ablauf.length - 1))]) : 2,
          abDick = (t) => abTaucht(t) * (feldsee ? 0.04 + 0.96 * THREE.MathUtils.smoothstep(abInnen(t), 0.9, 1.1) : 0.12 + 0.88 * THREE.MathUtils.smoothstep(t * laengeAb, 4, 18));
        const abBreite = (t) => (6.5 + 3.3 * THREE.MathUtils.smoothstep(t, 0.0, 0.28) + 1.1 * Math.sin(t * 23 + 1.7) + 0.7 * Math.sin(t * 61)) * (1 + 0.25 * THREE.MathUtils.smoothstep(t, 0.9, 1.0))
          * (0.6 + 0.4 * THREE.MathUtils.smoothstep(abInnen(t), 0.88, 1.12));
        const abNetz = new THREE.Mesh(koerper(ablauf, abBreite, 0.1, 14, () => 1, abDick, aufFeld(ablauf)), mat);
        sichtbarWenn(abNetz); abNetz.name = "lava-abfluss";
        gruppe.add(abNetz);
        const abHof = new THREE.Mesh(band(ablauf, () => 26, 1.4), hofMat);
        abHof.renderOrder = 8;
        gruppe.add(abHof);

        // ---- Lavateich: die Schollen treiben vom Zufluss des Stroms weg, hell ist es an den beiden Zuflüssen
        const zuStrom = punkte[punkte.length - 1], zuAb = ablauf[ablauf.length - 1];
        baueFladen({ name: "lavateich", m: teich.m, umriss: teich.umriss, basis: () => teich.basis, hub: () => teich.spiegelY - teich.basis,
          zu: new THREE.Vector4(zuStrom.x, zuStrom.y, zuAb.x, zuAb.y), trieb: zuStrom.clone().sub(punkte[punkte.length - 6]).normalize(), hofY: () => teich.spiegelY + 0.5 });
      }
      if (feldsee) {
        // ---- Lavasee auf dem Feld: gespeist aus den Spalten (die Lage der längeren Risse des alten Feldes), die Schollen
        // treiben zum Abfluss hin bzw. vom einmündenden Strom weg
        const an = teich ? ablauf[0] : punkte[punkte.length - 1];
        const trieb = teich ? ablauf[Math.min(10, ablauf.length - 1)].clone().sub(ablauf[0]).normalize() : an.clone().sub(punkte[punkte.length - 6]).normalize();
        const spitzen = lavafeldRissSpitzen({ x: lavaspalte.x, z: lavaspalte.z, winkel: lavafeldWinkel }), spalten = [], mm = feldsee.m, K = 0.78;
        for (let i = 0; i + 1 < spitzen.length && spalten.length < 5; i += 2) spalten.push([mm.x + (spitzen[i].x - mm.x) * K, mm.y + (spitzen[i].z - mm.y) * K, mm.x + (spitzen[i + 1].x - mm.x) * K, mm.y + (spitzen[i + 1].z - mm.y) * K]);
        baueFladen({ name: "lavafeldsee", m: mm, umriss: feldsee.umriss, basis: (x, z) => hh(x, z) - 0.05,
          hub: (x, z, b) => THREE.MathUtils.clamp(feldsee.ebene(x, z) + SEE_HOCH - b, 0.45, 1.5), zu: new THREE.Vector4(an.x, an.y, an.x, an.y), trieb, spalten,
          randMass: [0.88, 0.98, 0.97], gross: 1, wulst: 0.72, ringe: 30, seg: 150, hofY: (x, z) => feldsee.ebene(x, z) + SEE_HOCH + 0.7, hofStark: 0.55, hofWeit: 1.15 });
      }

      // Alex 20.12.: „zu langweilig … zu gleichmäßig und kontrolliert“. Der Vulkan blutet jetzt aus mehreren Wunden:
      //  * Der Hauptstrom teilt sich am Kegel in Arme, die sich weiter unten wieder vereinen.
      //  * Aus Spalten in der Flanke rinnen Seitenzungen die Falllinie hinab und erstarren unterwegs zu schwarzer Kruste.
      //  * Im Tal bricht der Strom an einigen Stellen über sein Ufer aus und bleibt als kurze, breite Zunge liegen.
      const zh = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7 + 1.3) * 43758.5453; return s - Math.floor(s); };
      /** Falllinie ab einem Punkt: immer dem stärksten Gefälle nach, mit etwas Unruhe; endet, wenn es flach wird. */
      const fallLinie = (start, laenge, unruhe = 0.35, nr = 0) => {
        const aus = [start.clone()], p = start.clone();
        let richtung = null;
        for (let s = 0; s < laenge; s += 4) {
          const gx = (hh(p.x + 5, p.y) - hh(p.x - 5, p.y)) / 10, gz = (hh(p.x, p.y + 5) - hh(p.x, p.y - 5)) / 10, g = Math.hypot(gx, gz);
          if (g < 0.012 && !richtung) break;
          const neu = g >= 0.012 ? new THREE.Vector2(-gx / g, -gz / g) : richtung.clone();
          const w = (zh(nr, s) - 0.5) * 2 * unruhe;                                   // seitliche Unruhe
          neu.rotateAround(new THREE.Vector2(0, 0), w);
          richtung = richtung ? richtung.lerp(neu, 0.6).normalize() : neu;
          p.addScaledVector(richtung, 4);
          aus.push(p.clone());
        }
        if (aus.length < 3) return null;
        const kurve = new THREE.SplineCurve(aus);
        return kurve.getSpacedPoints(Math.max(2, Math.round(kurve.getLength() / 2)));
      };
      /** Zunge: Körper entlang eines Laufs, zum Ende breiter (Stirnwulst) und erstarrend. */
      const zunge = (lp, breite, heissAnfang = 1, bisKalt = true) => {
        if (!lp) return;
        const netz = new THREE.Mesh(koerper(lp, (t) => breite * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.5)) + (bisKalt ? 0.75 * THREE.MathUtils.smoothstep(t, 0.72, 1.0) : 0) + 0.18 * Math.sin(t * 19 + breite)),
          0.08, 12, (t) => heissAnfang * (bisKalt ? 1 - Math.pow(t, 1.25) : 1)), mat);
        sichtbarWenn(netz);
        gruppe.add(netz);
      };
      if (vk) {
        const mitte = new THREE.Vector2(vk.x, vk.z), basis = Math.atan2(-vk.z, -vk.x);
        const amKegel = (winkel, rho) => new THREE.Vector2(vk.x + Math.cos(basis + winkel) * rho, vk.z + Math.sin(basis + winkel) * rho);
        // Arme neben dem Hauptstrom
        const kegelPunkte = punkte.filter(q => { const r = q.distanceTo(mitte); return r > vk.krater + 40 && r < vk.fuss - 70; });
        for (const [a0, a1, weit, br] of [[0.05, 0.62, 46, 8], [0.30, 0.95, -38, 9.5], [0.55, 0.9, 24, 6.5]]) {
          // Claude 24.12.: ab dem Abzweig der Falllinie nach. Seitlich neben dem Hauptstrom hergeschoben liefen sie bis 44 m unter den Rippen des Kegels durch
          const i0 = Math.floor(a0 * (kegelPunkte.length - 1)), i1 = Math.floor(a1 * (kegelPunkte.length - 1)); if (i1 - i0 < 8) continue;
          const a = kegelPunkte[Math.max(0, i0 - 3)], b = kegelPunkte[Math.min(kegelPunkte.length - 1, i0 + 3)], l = Math.max(1, a.distanceTo(b)), ab = weit * 0.45;
          let laenge = 0; for (let i = i0 + 1; i <= i1; i++) laenge += kegelPunkte[i].distanceTo(kegelPunkte[i - 1]);
          zunge(fallLinie(new THREE.Vector2(kegelPunkte[i0].x - (b.y - a.y) / l * ab, kegelPunkte[i0].y + (b.x - a.x) / l * ab), laenge, 0.4, 40 + br), br, 1, true);
        }
        // Seitenzungen aus Spalten in der Flanke (rund um die Talseite des Kegels), jede anders lang und breit
        [[-2.25, 30, 150, 9], [-1.5, 75, 300, 12], [-0.95, 18, 210, 8], [-0.5, 130, 240, 10], [0.42, 95, 330, 12], [0.9, 24, 170, 8], [1.45, 60, 280, 11], [2.2, 110, 190, 9]]
          .forEach(([winkel, tiefer, laenge, br], nr) => zunge(fallLinie(amKegel(winkel, vk.krater + tiefer), laenge, 0.4, nr + 1), br, 0.95));
      }
      // Im Tal: Ausbrüche über das Ufer (nur wo es flach ist), abwechselnd links und rechts
      {
        let nr = 20;
        for (const anteil of [0.6, 0.67, 0.74, 0.8, 0.86, 0.92]) {
          const i = Math.floor(anteil * (voll.length - 1)), a = voll[Math.max(0, i - 3)], b = voll[Math.min(voll.length - 1, i + 3)], l = Math.max(1, a.distanceTo(b));
          if (teich ? i > teich.iStrom - 45 : feldNah(voll[i]) < 2.1) { nr++; continue; }                    // dort liegen jetzt der Teich und der Abfluss des Feldes; kurz davor ist das Bett zu flach für einen Ausbruch
          if (Math.abs(hh(a.x, a.y) - hh(b.x, b.y)) / l > 0.12) continue;
          const seite = nr % 2 ? 1 : -1, quer = new THREE.Vector2(-(b.y - a.y) / l * seite, (b.x - a.x) / l * seite), entlang = new THREE.Vector2((b.x - a.x) / l, (b.y - a.y) / l);
          const lp = []; const lang = 18 + zh(nr, 3) * 26;
          let tief = Infinity;      // endet, wo das Gelände wieder ansteigt (grub sich sonst in die Böschung)
          for (let s = 0; s <= lang; s += 3) { const p = voll[i].clone().addScaledVector(quer, 4 + s * (0.75 + 0.2 * Math.sin(s * 0.3))).addScaledVector(entlang, s * (0.5 + 0.5 * zh(nr, 5))), y = hh(p.x, p.y); if (y > tief + 1.0) break; tief = Math.min(tief, y); lp.push(p); }
          if (lp.length < 3) { nr++; continue; }
          const k = new THREE.SplineCurve(lp);
          zunge(k.getSpacedPoints(Math.round(k.getLength() / 2)), 7 + zh(nr, 7) * 5, 0.8);
          nr++;
        }
      }

      // Aus dem Höhlenmaul kommt weiter ein kleiner Zufluss und mündet am Fuß des Lavafalls in den Strom
      {
        const zu = new THREE.SplineCurve([[0, 2.5], [-9, 3.4], [-19, 4.2], [-28, 5.4], [-33, 6.6]].map(q => inWelt(fe, q)));
        const zp = zu.getSpacedPoints(Math.round(zu.getLength() / 2));
        tiefeEin(zp, { tiefe: 0.7, kern: 3.5, breit: 8, farbe: 0x231b17 });
        gruppe.add(new THREE.Mesh(koerper(zp, () => 5.5, 0.08, 10), mat));
        sichtbarWenn(gruppe.children[gruppe.children.length - 1]);
      }

      // ---- Vulkan: Lavasee im Krater, Rauchfahne und ab und zu ein Ausbruch (Alex 20.12.) – nur Zeichnung
      if (vk) {
        const zurMitte = new THREE.Vector2(-vk.x, -vk.z).normalize();
        const rand = hh(vk.x + zurMitte.x * vk.krater, vk.z + zurMitte.y * vk.krater);      // Kerbe im gezeichneten Netz
        const spiegelY = rand + 0.5;                                                       // der Lavasee steht bis zur Schwelle und läuft dort über
        const GLUT = `
          float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float kRausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(kHash(i), kHash(i + vec2(1, 0)), f.x), mix(kHash(i + vec2(0, 1)), kHash(i + vec2(1, 1)), f.x), f.y); }
          float kSchollen(vec2 p) {
            vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              vec2 g = vec2(float(x), float(y)), o = vec2(kHash(i + g), kHash(i + g + 17.3));
              float d = length(g + o - f);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
            }
            return d2 - d1;
          }
          vec3 kGluehen(float T) {
            vec3 c = vec3(0.0);
            c = mix(c, vec3(0.30, 0.012, 0.0), smoothstep(0.08, 0.32, T));
            c = mix(c, vec3(1.25, 0.20, 0.01), smoothstep(0.30, 0.58, T));
            c = mix(c, vec3(2.3, 0.95, 0.10), smoothstep(0.55, 0.82, T));
            c = mix(c, vec3(3.2, 2.3, 0.95), smoothstep(0.82, 1.05, T));
            return c;
          }
          vec3 kAces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }`;
        // Lavasee: Schollen treiben langsam im Kreis, in der Mitte brodelt es (beim Ausbruch reißt die Kruste auf)
        const seeMat = new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 } }]),
          vertexShader: `
            varying vec2 vOrt;
            #include <common>
            #include <fog_pars_vertex>
            void main() { vOrt = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
              #include <fog_vertex>
            }`,
          fragmentShader: `
            uniform float zeit; uniform float uAusbruch;
            varying vec2 vOrt;
            #include <common>
            #include <fog_pars_fragment>
            ${GLUT}
            void main() {
              float r = length(vOrt), w = atan(vOrt.y, vOrt.x) + zeit * 0.02 * (1.4 - r);
              vec2 p = vec2(cos(w), sin(w)) * r * 9.0;
              float riss = kSchollen(p + 0.4 * vec2(kRausch(p), kRausch(p + 4.0)));
              float brodeln = smoothstep(0.55, 0.0, r) * (0.5 + 0.5 * sin(zeit * 2.3 + kRausch(p * 2.0) * 6.0));
              float offen = max(1.0 - smoothstep(0.0, 0.2, riss), brodeln * (0.6 + 0.4 * uAusbruch));
              float T = (offen * 0.95 + 0.14 + 0.35 * uAusbruch * (1.0 - r)) * (0.9 + 0.1 * sin(zeit * 0.7 + r * 5.0));
              vec3 c = kGluehen(T) + vec3(0.05, 0.035, 0.03) * (1.0 - offen) * kRausch(p * 5.0);
              gl_FragColor = vec4(pow(kAces(c), vec3(0.4545)), 1.0);
              #include <fog_fragment>
            }`,
          fog: true,
        });
        seeMat.uniforms.uAusbruch = ausbruch.staerke;
        const seeGeo = new THREE.CircleGeometry(vk.krater * 0.97, 40);
        const sp = seeGeo.attributes.position, suv = seeGeo.attributes.uv;
        for (let i = 0; i < sp.count; i++) suv.setXY(i, sp.getX(i) / (vk.krater * 0.97), sp.getY(i) / (vk.krater * 0.97));
        seeGeo.rotateX(-Math.PI / 2);
        const lavasee = new THREE.Mesh(seeGeo, seeMat);
        lavasee.position.set(vk.x, spiegelY, vk.z); lavasee.name = "lavasee";
        gruppe.add(lavasee);
        (fe.zeitMaterialien ??= []).push(seeMat);

        // Teilchen: Lavafontäne mit Bomben (Wurfbahnen) und Aschewolke. Die Bahnen rechnet der Schattierer aus Startwerten
        // je Teilchen – es kostet zwischen den Ausbrüchen nichts. Dünner Rauch steigt immer auf.
        const teilchen = (anzahl, machen) => {
          const g = new THREE.BufferGeometry(), start = new Float32Array(anzahl * 3), flug = new Float32Array(anzahl * 4);
          let z = 12345;
          const zuf = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296;
          for (let i = 0; i < anzahl; i++) machen(i, zuf, start, flug);
          g.setAttribute("position", new THREE.BufferAttribute(start, 3));       // hier: Startgeschwindigkeit
          g.setAttribute("aFlug", new THREE.BufferAttribute(flug, 4));            // Versatz der Geburt, Lebensdauer, Größe, Zufall
          g.boundingSphere = new THREE.Sphere(new THREE.Vector3(vk.x, spiegelY + 200, vk.z), 900);
          return g;
        };
        const KOPF = `
          uniform float zeit; uniform float uStart; uniform float uDauer; uniform vec3 uOrt; uniform float uMass;
          attribute vec4 aFlug;
          varying float vAlter; varying float vAn; varying float vZufall;
          #include <common>
          #include <fog_pars_vertex>`;
        // Fontäne
        const fontMat = new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 }, uDauer: { value: 13 }, uOrt: { value: new THREE.Vector3(vk.x, spiegelY + 2, vk.z) }, uMass: { value: 900 } }]),
          vertexShader: `${KOPF}
            void main() {
              float leben = aFlug.y, tau = mod(zeit - aFlug.x, leben), geburt = zeit - tau;
              // nur Teilchen, die während eines Ausbruchs geboren sind (an den Rändern des Ausbruchs schwächer)
              float im = (geburt - uStart) / uDauer;
              vAn = step(0.0, im) * step(im, 1.0) * step(aFlug.w, smoothstep(0.0, 0.12, im) * (1.0 - smoothstep(0.7, 1.0, im)) + 0.04);
              vec3 p = uOrt + position * tau + vec3(0.0, -15.0 * tau * tau, 0.0);        // Wurfbahn (Schwerkraft)
              vAlter = tau / leben; vZufall = aFlug.w;
              vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
              gl_Position = projectionMatrix * mvPosition;
              gl_PointSize = vAn * aFlug.z * uMass / max(1.0, -mvPosition.z) * (1.0 - 0.5 * vAlter);
              #include <fog_vertex>
            }`,
          fragmentShader: `
            varying float vAlter; varying float vAn; varying float vZufall;
            #include <common>
            #include <fog_pars_fragment>
            void main() {
              if (vAn < 0.5) discard;
              float d = length(gl_PointCoord - 0.5);
              float a = smoothstep(0.5, 0.12, d);
              // weißgelb beim Auswurf, dann orange, rot, dunkel
              vec3 c = mix(vec3(1.0, 0.93, 0.6), vec3(1.0, 0.42, 0.06), smoothstep(0.0, 0.35, vAlter));
              c = mix(c, vec3(0.55, 0.06, 0.0), smoothstep(0.4, 0.95, vAlter));
              gl_FragColor = vec4(c * a * (1.6 - 1.1 * vAlter), a);
              ${DUNST_ADDITIV}
            }`,
          transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending,
        });
        fontMat.uniforms.uStart = ausbruch.start;
        const fontaene = new THREE.Points(teilchen(760, (i, zuf, v, f) => {
          const w = zuf() * Math.PI * 2, streu = Math.pow(zuf(), 1.6) * 0.46, tempo = 62 + zuf() * 78;        // meist steil nach oben
          v[i * 3] = Math.cos(w) * Math.sin(streu) * tempo; v[i * 3 + 1] = Math.cos(streu) * tempo; v[i * 3 + 2] = Math.sin(w) * Math.sin(streu) * tempo;
          const leben = 6 + zuf() * 5;
          f[i * 4] = zuf() * leben; f[i * 4 + 1] = leben; f[i * 4 + 2] = 11 + zuf() * zuf() * 34; f[i * 4 + 3] = zuf();
        }), fontMat);
        fontaene.name = "fontaene"; fontaene.renderOrder = 9;
        gruppe.add(fontaene);
        // Asche und Rauch
        const rauchMat = new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { zeit: { value: 0 }, uDauer: { value: 16 }, uOrt: { value: new THREE.Vector3(vk.x, spiegelY + 12, vk.z) }, uMass: { value: 900 } }]),
          vertexShader: `${KOPF}
            void main() {
              float leben = aFlug.y, tau = mod(zeit - aFlug.x, leben), geburt = zeit - tau;
              float im = (geburt - uStart) / uDauer;
              float beimAusbruch = step(0.0, im) * step(im, 1.0);
              float immer = step(aFlug.w, 0.16);                                          // dünner Rauch steigt immer auf
              vAn = max(immer, beimAusbruch);
              float schwung = mix(1.0, 2.3, beimAusbruch * (1.0 - immer));
              // steigt auf, wird langsamer, treibt mit dem Wind ab und quillt auseinander
              vec3 p = uOrt + position * schwung * (tau - 0.022 * tau * tau) + vec3(7.0, 0.0, 3.5) * tau * (0.4 + 0.06 * tau);
              vAlter = tau / leben; vZufall = aFlug.w + 0.35 * beimAusbruch * (1.0 - immer);
              vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
              gl_Position = projectionMatrix * mvPosition;
              gl_PointSize = vAn * aFlug.z * (0.55 + 2.4 * vAlter) * mix(0.55, 1.25, beimAusbruch * (1.0 - immer)) * uMass / max(1.0, -mvPosition.z);
              #include <fog_vertex>
            }`,
          fragmentShader: `
            varying float vAlter; varying float vAn; varying float vZufall;
            #include <common>
            #include <fog_pars_fragment>
            void main() {
              if (vAn < 0.5) discard;
              float d = length(gl_PointCoord - 0.5);
              float a = smoothstep(0.5, 0.05, d) * smoothstep(0.0, 0.08, vAlter) * (1.0 - smoothstep(0.55, 1.0, vAlter));
              // unten von der Glut angeleuchtet, oben graue Asche
              vec3 c = mix(vec3(0.42, 0.17, 0.07), vec3(0.20, 0.19, 0.185), smoothstep(0.0, 0.22, vAlter)) * (0.75 + 0.5 * fract(vZufall * 7.3));
              gl_FragColor = vec4(c, a * mix(0.30, 0.62, step(0.5, vZufall)));
              #include <fog_fragment>
            }`,
          transparent: true, depthWrite: false, fog: true,
        });
        rauchMat.uniforms.uStart = ausbruch.start;
        const rauch = new THREE.Points(teilchen(220, (i, zuf, v, f) => {
          const w = zuf() * Math.PI * 2, s = zuf() * 5;
          v[i * 3] = Math.cos(w) * s; v[i * 3 + 1] = 15 + zuf() * 11; v[i * 3 + 2] = Math.sin(w) * s;
          const leben = 14 + zuf() * 9;
          f[i * 4] = zuf() * leben; f[i * 4 + 1] = leben; f[i * 4 + 2] = 75 + zuf() * 85; f[i * 4 + 3] = zuf();
        }), rauchMat);
        rauch.name = "vulkanrauch"; rauch.renderOrder = 8;
        gruppe.add(rauch);
        (fe.zeitMaterialien ??= []).push(fontMat, rauchMat);
        ausbruch.massstab = [fontMat.uniforms.uMass, rauchMat.uniforms.uMass];
        ausbruch.zeit = fontMat.uniforms.zeit;
        if (VULKANBILD) { fontaene.visible = rauch.visible = false; ausbruch.bild = VULKANBILD.baueVulkanbild({ ort: new THREE.Vector3(vk.x, spiegelY, vk.z), krater: vk.krater, start: ausbruch.start, wucht: ausbruch.wucht }); gruppe.add(ausbruch.bild.gruppe); }
        info.vulkan = { x: Math.round(vk.x), z: Math.round(vk.z), lavasee: +spiegelY.toFixed(0) };
      }
      (fe.zeitMaterialien ??= []).push(mat);
    }
  });
  /** Je Bild (nur im Browser): Ausbrüche des Vulkans takten – der erste nach einer halben Minute, dann alle 80–150 s.
   *  Verbraucht keine Zufallszahlen des Spiels (eigene Folge aus der Ausbruchsnummer). */
  function aktualisiere(dt, renderHoehe) {
    if (!IM_BROWSER || !ausbruch.zeit) return;
    const zeit = ausbruch.zeit.value, seit = zeit - ausbruch.start.value;
    if (zeit > ausbruch.naechster && (ausbruch.zufall || ausbruch.gewollt)) {
      ausbruch.wucht.value = ausbruch.gewollt || 0.8; ausbruch.gewollt = 0;
      ausbruch.start.value = zeit; ausbruch.anzahl++;
      const h = Math.sin(ausbruch.anzahl * 12.9898) * 43758.5453;
      ausbruch.naechster = zeit + 80 + (h - Math.floor(h)) * 70;
    }
    // Stärke: schnell an, hält, klingt langsam ab (Glut im Krater und im Strom)
    ausbruch.staerke.value = seit < 0 ? 0 : seit < 1.5 ? seit / 1.5 : seit < 12 ? 1 : Math.max(0, 1 - (seit - 12) / 14);
    if (ausbruch.bild) ausbruch.bild.aktualisiere(zeit);
    if (renderHoehe && ausbruch.massstab) for (const m of ausbruch.massstab) m.value = renderHoehe * 1.2;
  }
  return { gruppe, info: () => ({ ...info, ausbruch: { anzahl: ausbruch.anzahl, staerke: ausbruch.staerke.value, wucht: ausbruch.wucht.value, naechster: ausbruch.naechster } }), aktualisiere,
    zeit: () => (ausbruch.zeit ? ausbruch.zeit.value : 0),
    /** Prüfhilfe: sofort einen Ausbruch auslösen */
    loeseAusbruchAus(wucht = 1) { if (ausbruch.zeit) { ausbruch.naechster = ausbruch.zeit.value; ausbruch.gewollt = wucht; } },
    /** vulkanregie.js: Zufallsausbrüche an/aus; Ausbruch zu Ende gehen lassen */
    setzeZufall(an) { ausbruch.zufall = an; }, beruhige() { if (ausbruch.zeit) ausbruch.start.value = Math.min(ausbruch.start.value, ausbruch.zeit.value - 14); } };
}
