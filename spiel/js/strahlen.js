// strahlen.js – Wasser- und Feuerstrahl: Emission, Partikel-Simulation,
// Kollisionen (Gelände, Wasserfläche, Häuser, Testfeuer, Drachen),
// Dampf bei Wasser-×-Feuer-Treffen (räumliches Gitter), Treffer-Ereignisse
// und nasse Stellen. Zusätzlich: das **Strahlrohr** – ein dynamisches,
// sich verjüngendes Röhren-Mesh entlang der Flugbahn der vordersten Tropfen
// (Feuerwehrschlauch-Look mit laufender Rauschtextur und Schaumlichtern).
//
// Ereignis-Schnittstelle (für Etappe 3–5):
//   beiTreffer(cb) -> cb({art:"wasser"|"feuer", pos:[x,y,z], menge,
//                         ziel:{typ:"boden"|"wasser"|"haus"|"drache"|"feuer", id}})
// Ereignisse werden pro Ziel und ~0,15 s gebündelt (menge = Trefferzahl).

import * as THREE from "three";
import { strahlTempo, strahlStreuung, strahlAbkuehlen, STRAHL_LEBEN_MIN, STRAHL_LEBEN_MAX, STRAHL_LUFT,
  STRAHL_SCHWERKRAFT, STRAHL_KERN_WIRKUNG, STRAHL_RAND_WIRKUNG, STRAHL_AUSGLEICH, tornadoNeigung } from "./strahl-werte.js";

const WASSER_VERBRAUCH = 0.12;   // Tank je Sekunde voller Strahl
const GLUT_VERBRAUCH = WASSER_VERBRAUCH;   // Alex 22.12.: „Die Basiswerte sollten doch gleich sein“ (vorher 0,15)
// Etappe 4: Tank und Glut füllen sich von selbst nur noch LANGSAM
// (0,03/s, beide gleich – s. Gleichgewichtstabelle in PLAN.md/NOTIZEN).
// Das schnelle Füllen liegt jetzt in quellen.js (See/Lavaspalte/Brunnen/
// brennende Häuser) und gilt für ALLE Drachen mit demselben Vorrat.
const VORRAT_PASSIV = 0.03;      // je Sekunde, pro Drache
// Schadensausgleich: Jeder Strahl hat eine feste Wirkmenge pro Sekunde
// (1,0 bei vollem Tank/voller Glut). Jedes Partikel trägt den Anteil
// menge = WIRKUNG_PRO_SEK / Partikelrate (Kern mehr, Rand weniger).
// Der Schaden rechnet NUR mit der getroffenen Menge – nicht mit der
// Partikelzahl (der Wasserstrahl wird in einer späteren Etappe umgebaut
// und bekommt dann andere Partikelzahlen).
const WIRKUNG_PRO_SEK = 1.0;
const STRAHL_TEILCHEN_RATE = 220;  // wirksame Teilchen/s, Wasser wie Feuer (in Büscheln)
const WASSER_LEER_RATE = 9;        // Tropfen/s bei leerem Tank
// Claude 24.12.2026: Feuer nimmt dieselben Wirkteilchen wie Wasser (setzeWirkTeilchen). Bis dahin warf es 450 einzelne statt 220 in Büscheln – gleiche
// Wirkung je Sekunde, aber es BERÜHRTE öfter, und jede Berührung lässt den Gegner ausweichen: Feuer zielte 8 % öfter richtig und gewann 52 : 48 Luftkämpfe.
const OHNE_BILD = !(typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node));   // Server/Messung: keine Zierteilchen
const FEUER_ZIER_RATE = 400;       // Zierflammen/s im breiten Kegel (ohne Wirkung) – zusammen wie früher 850
const WASSER_GRAVITATION = STRAHL_SCHWERKRAFT.wasser;   // Claude 10.12.: 20 → gemeinsamer Wert (strahl-werte.js)
const WIND = { x: 1.4, z: 0.5 }; // leichter Wind für Dampf/Gischt
const HAUS_RASTER = 16;          // Zellgröße der Haus-Broadphase (m)
const WASSER_HOEHE = 0;

export function erzeugeStrahlen({ szene, partikel, hohen, stadt, feuer, hoehlen }) {
  const wasser = partikel.wasser;
  const feuerP = partikel.feuer;

  // Etappe 4: Vorrat (Tank/Glut 0..1) JE DRACHE (je ID). Die KI und der
  // Spieler benutzen denselben Vorrat und dieselben Regeln. ID 0 ist der
  // Rückfall für Quellen ohne ID (Vorschau-Objekte usw.).
  // Claude 24.12. (Alex: „Wieso hat ein feuerdrachen überhaupt ein Wassertank?“): EIN Vorrat je Drache. `tank` und `glut` sind nur noch
  // zwei Namen für denselben Wert – die Verwechslung (Feuer sah in der Flucht nach dem Wassertank) ist damit unmöglich.
  class Vorrat { menge = 1; get tank() { return this.menge; } set tank(v) { this.menge = v; } get glut() { return this.menge; } set glut(v) { this.menge = v; } }
  const vorraete = new Map();   // id -> Vorrat
  function vorratHole(id) {
    const key = id === undefined || id === null ? 0 : id;
    let v = vorraete.get(key);
    if (!v) { v = new Vorrat(); vorraete.set(key, v); }
    return v;
  }
  let zeit = 0;
  let dtAkt = 0;

  // ---------------------------------------------------------- Treffer-Zähler
  const trefferZaehler = { wasser: {}, feuer: {} };   // art -> zielTyp -> n
  const ereignisCb = [];
  let gebuendelt = [];      // gesammelte Ereignisse
  let gebuendeltBis = 0;
  function melde(art, pos, zielTyp, id) {
    const t = trefferZaehler[art];
    t[zielTyp] = (t[zielTyp] || 0) + 1;
    const schluessel = art + "|" + zielTyp + "|" + (id === null || id === undefined ? "-" : id);
    let e = gebuendelt.find(g => g.s === schluessel);
    if (!e) {
      e = { s: schluessel, art, pos: pos.slice(), ziel: { typ: zielTyp, id: id ?? null }, menge: 0 };
      gebuendelt.push(e);
    }
    e.menge += 1;
  }

  // ---------------------------------------------------------- Haus-Broadphase
  const hausRaster = new Map();
  for (const h of stadt.haeuser) {
    const c = Math.cos(h.rotationY), s = Math.sin(h.rotationY);
    const hx = h.halbmesser, hz = h.halbmesser * 0.8;
    const ex = Math.abs(hx * c) + Math.abs(hz * s);
    const ez = Math.abs(hx * s) + Math.abs(hz * c);
    const x0 = Math.floor((h.position.x - ex) / HAUS_RASTER), x1 = Math.floor((h.position.x + ex) / HAUS_RASTER);
    const z0 = Math.floor((h.position.z - ez) / HAUS_RASTER), z1 = Math.floor((h.position.z + ez) / HAUS_RASTER);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cx * 65536 + cz;
      if (!hausRaster.has(k)) hausRaster.set(k, []);
      hausRaster.get(k).push(h);
    }
  }

  // ---------------------------------------------------------- Drache-Kugeln
  let kugelnJetzt = null;       // Claude 23.12.: Trefferkugeln einmal je Schritt holen, nicht je Teilchen (die Drachen stehen in der Zeit still)
  let holeDrachen = () => [];   // main setzt: [{pos, radius, id, art}]
  // Etappe 5b: Tornado-Treffer (art, pos, menge=Wirkmenge, richtung)
  let tornadoTrefferCb = null;
  let strahlDampfCb = null;   // Claude 14.12.: Wasser- trifft Feuerstrahl → kleines Dampffeld (kern.js)
  let bodenWasserCb = null;   // Claude 14.12.: Wasser trifft den Boden – liefert true, wenn dort Lava ist (→ Dampf)
  let katapultWasserCb = null;   // Claude 14.12.: Wasser trifft das Katapult – liefert true, wenn es dort etwas löscht
  let holeTornados = () => [];
  // Drachentreffer dieses Schritts: id -> {wasser:{n,z,m}, feuer:{n,z,m}}
  // (n = Trefferzahl, z = Summe der Zentralität, m = Summe der Wirkmenge).
  // main.js reicht sie pro Schritt an kampf.js; der Schaden rechnet aus m.
  const dracheTreffer = new Map();
  // Claude 25.12.: Jedes Teilchen weiß, von welchem Drachen es stammt. Vorher galt der nächste spuckende Drache als Schütze.
  let werTrifft = -1;
  const mitSchuetze = (pool, fn) => (i, dt, px, py, pz) => { werTrifft = pool.wer(i); const r = fn(i, dt, px, py, pz); werTrifft = -1; return r; };
  function zaehleDrachentreffer(ziel, art, x, y, z, menge) {
    const dk = ziel.drache;
    let e = dracheTreffer.get(dk.id);
    if (!e) { e = {}; dracheTreffer.set(dk.id, e); }
    let a = e[art];
    if (!a) { a = e[art] = { n: 0, z: 0, m: 0 }; }
    const dx = x - dk.pos.x, dy = y - dk.pos.y, dz = z - dk.pos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    a.n += 1;
    a.z += 1 - Math.min(1, Math.sqrt(d2) / dk.radius);
    a.m += menge || 0;
    if (werTrifft >= 0) { if (!a.w) a.w = {}; a.w[werTrifft] = (a.w[werTrifft] || 0) + (menge || 0); }      // wer hat wie viel beigetragen? (nur Wertung)
  }

  // Segment-vs-Kugel-Prüfung (schnelle Partikel dürfen die Trefferkugel
  // nicht zwischen zwei Schritten durchtunneln): nächster Trefferpunkt auf
  // der Strecke [p0 -> p1] gegen die Kugel des Drachens, sonst null.
  function dracheSegmentTreffer(x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const a2 = dx * dx + dy * dy + dz * dz;
    if (a2 < 1e-9) return null;
    for (const d of kugelnJetzt || holeDrachen()) {
      const fx = x0 - d.pos.x, fy = y0 - d.pos.y, fz = z0 - d.pos.z;
      const c = fx * fx + fy * fy + fz * fz - d.radius * d.radius;
      if (c <= 0) return { d, t: 0 };              // Start schon in der Kugel
      const b = 2 * (fx * dx + fy * dy + fz * dz);
      const disc = b * b - 4 * a2 * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a2);
      if (t >= 0 && t <= 1) return { d, t };
    }
    return null;
  }

  // ---------------------------------------------------------- Haus-Treffer (Etappe 4)
  // main.js leitet das an brennen.js weiter: cb(art, zielTyp, id, menge, pos)
  let hausTrefferCb = null;

  // ---------------------------------------------------------- Spritzer/Nebel
  function spritzer(x, y, z, vx, vy, vz, imWasser) {
    if (OHNE_BILD) return;
    // Spritzer + Nebel als Gischt-Partikel (kollidieren nicht -> keine
    // Kettenreaktion mit weiteren Spritzern)
    const n = 2 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) {
      partikel.gischt.spawn({
        x, y: y + 0.1, z,
        vx: vx * 0.12 + (Math.random() - 0.5) * 5,
        vy: 2 + Math.random() * 6,
        vz: vz * 0.12 + (Math.random() - 0.5) * 5,
        groesse: 0.28 + Math.random() * 0.32, grow: 0.4,
        leben: 0.4 + Math.random() * 0.5,
        r: 0.75, g: 0.88, b: 0.95, r1: 0.85, g1: 0.93, b1: 0.98,
        deckkraft: 0.85, fadeStart: 0.5, ohneKollision: true,
      });
    }
    // kurze dunkle nasse Stelle am Boden
    if (!imWasser) {
      partikel.gischt.spawn({
        x, y: y + 0.08, z, vx: 0, vy: 0, vz: 0,
        groesse: 1.1 + Math.random() * 0.6, grow: 0.25, leben: 2.6,
        r: 0.16, g: 0.19, b: 0.21, r1: 0.16, g1: 0.19, b1: 0.21,
        deckkraft: 0.3, fadeStart: 0.05, rotV: 0, ohneKollision: true,
      });
    }
  }

  // Großer Aufprall-Spritzer (Kranz aus Tropfen + Nebelwolke), zeitlich
  // begrenzt, damit der laufende Strahl den Gischt-Pool nicht flutet.
  let letzterGrossSpritzer = -10;
  function grosserSpritzer(x, y, z, imWasser) {
    if (OHNE_BILD) return;
    if (zeit - letzterGrossSpritzer < 0.22) return;
    letzterGrossSpritzer = zeit;
    // Kranz aus Tropfen
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 4 + Math.random() * 6;
      partikel.gischt.spawn({
        x, y: y + 0.15, z,
        vx: Math.cos(a) * sp, vy: 4 + Math.random() * 5, vz: Math.sin(a) * sp,
        groesse: 0.5 + Math.random() * 0.45, grow: 0.5,
        leben: 0.7 + Math.random() * 0.6,
        r: 0.78, g: 0.9, b: 0.97, r1: 0.88, g1: 0.94, b1: 1,
        deckkraft: 0.9, fadeStart: 0.5, ohneKollision: true,
      });
    }
    // Nebelwolke (sichtbar auch auf dem Dach)
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 1.4;
      partikel.gischt.spawn({
        x: x + Math.cos(a) * r, y: y + 0.6 + Math.random() * 1.5, z: z + Math.sin(a) * r,
        vx: Math.cos(a) * 1.4, vy: 1.4 + Math.random() * 1.8, vz: Math.sin(a) * 1.4,
        groesse: 1.6 + Math.random() * 1.4, grow: 2.4,
        leben: 1.3 + Math.random() * 0.9,
        r: 0.82, g: 0.9, b: 0.96, r1: 0.9, g1: 0.94, b1: 0.98,
        deckkraft: imWasser ? 0.55 : 0.45, fadeStart: 0.25, ohneKollision: true,
      });
    }
  }

  let dampfRuhig = () => false;      // Strahlenduell: strahlbild.js zeichnet dort eigenen, wirbelnden Dampf – die vielen runden Wölkchen gäben ein glattes, milchiges Ei
  function dampfWolke(x, y, z, staerke) {
    if (OHNE_BILD) return; if (dampfRuhig(x, y, z)) return;
    const n = Math.round(3 + staerke * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.7;
      partikel.dampf.spawn({
        x: x + Math.cos(a) * r, y: y + (Math.random() - 0.3) * 0.5, z: z + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 1.6, vy: 1.4 + Math.random() * 2.0, vz: (Math.random() - 0.5) * 1.6,
        groesse: 1.5 + Math.random() * 1.2, grow: 2.4 + staerke,
        leben: 2.4 + Math.random() * 1.8,
        r: 0.96, g: 0.97, b: 0.99, r1: 0.78, g1: 0.8, b1: 0.84,
        deckkraft: 0.5, fadeStart: 0.3, ohneKollision: true,
      });
    }
  }

  // ---------------------------------------------------------- Kollisionen
  /** strahlArt/menge nur bei echten Strahl-Partikeln – Zielhilfe und Strahlrohr fragen ohne ab (Claude 12.12.) */
  function kollisionAllgemein(x, y, z, strahlArt, menge) {
    // Geländehöhe / Wasserfläche
    const h = hohen.hill(x, z);
    if (y <= Math.max(h, WASSER_HOEHE) + 0.12) {
      const imWasser = h <= WASSER_HOEHE;
      return { typ: imWasser ? "wasser" : "boden", id: null, imWasser };
    }
    // Häuser (Begrenzungsquader, Drehung beachtet)
    const liste = hausRaster.get(Math.floor(x / HAUS_RASTER) * 65536 + Math.floor(z / HAUS_RASTER));
    if (liste) {
      for (const hs of liste) {
        if (y > hs.position.y + hs.hoehe || y < hs.position.y - 0.5) continue;
        const dx = x - hs.position.x, dz = z - hs.position.z;
        const c = Math.cos(hs.rotationY), s = Math.sin(hs.rotationY);
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) < hs.halbmesser * 0.72 && Math.abs(lz) < hs.halbmesser * 0.72) {
          return { typ: "haus", id: hs.id, imWasser: false };
        }
      }
    }
    // Höhlen-Portale (Etappe 3a): feste Felszylinder
    if (hoehlen) {
      const h = hoehlen.kollidiert({ x, y, z });
      if (h) return { typ: "fels", id: "hoehle-" + h.art, imWasser: false };
    }
    // Testfeuer (Kugel)
    for (const f of feuer.liste) {
      if (!f.brennt) continue;
      const dx = x - f.pos.x, dy = y - f.pos.y - 1, dz = z - f.pos.z;
      const r = 1.3 + f.staerke * 0.8;
      if (dx * dx + dy * dy + dz * dz < r * r) return { typ: "feuer", id: f.id, imWasser: false };
    }
    // Drachen (Kugel um den Körper)
    for (const d of kugelnJetzt || holeDrachen()) {
      const dx = x - d.pos.x, dy = y - d.pos.y, dz = z - d.pos.z;
      if (dx * dx + dy * dy + dz * dz < d.radius * d.radius) {
        return { typ: "drache", id: d.id, imWasser: false, drache: d };
      }
    }
    // Etappe 5b: Tornados (Zylinder: Bodenradius × Höhe)
    if (tornadoTrefferCb) {
      for (const t of holeTornados()) {
        const f = t.nx !== undefined ? tornadoNeigung((y - t.boden) / Math.max(1, t.hoehe - t.boden)) : 0, dx = x - t.x - (t.nx || 0) * f, dz = z - t.z - (t.nz || 0) * f;      // geneigte Achse
        const r = t.radius + 2;
        if (dx * dx + dz * dz > r * r) continue;
        if (y > t.hoehe) continue;
        // Claude 12.12.: Art des STRAHLS und seine echte Wirkmenge melden. Vorher kam hier die Art des Tornados
        // mit festen 0,004 an – jeder Treffer (auch gegnerische, sogar die bloße Abfrage der Zielhilfe) stärkte ihn.
        if (strahlArt) tornadoTrefferCb(t.art, strahlArt, menge || 0, x, y, z);
        return { typ: "tornado", id: t.art, imWasser: false };
      }
    }
    return null;
  }

  function wasserKollidiere(i, dt, px, py, pz) {
    const x = wasser.posX(i), y = wasser.posY(i), z = wasser.posZ(i);
    // Claude 10.12.: fern schwächer wie beim Feuer (strahl-werte.js) – beide Strahlen wirken je Entfernung gleich
    const wm = wasser.menge(i) * strahlAbkuehlen(wasser.alterAnteil(i));
    // Katapult (14.12.): Wasser löscht die Ladung – das Teilchen ist dann verbraucht, es dampft
    if (katapultWasserCb && katapultWasserCb(x, y, z, wm)) { dampfWolke(x, y, z, 1.3); return true; }
    let ziel = kollisionAllgemein(x, y, z, "wasser", wm);
    const vx = wasser.velX(i), vy = wasser.velY(i), vz = wasser.velZ(i);
    // Tunnel-Prüfung: keine Punktkollision, aber die Strecke zum Drachen?
    if (!ziel && px !== undefined) {
      const seg = dracheSegmentTreffer(px, py, pz, x, y, z);
      if (seg) {
        const hx = px + (x - px) * seg.t, hy = py + (y - py) * seg.t,
              hz = pz + (z - pz) * seg.t;
        zaehleDrachentreffer({ drache: seg.d }, "wasser", hx, hy, hz, wm);
        spritzer(hx, Math.max(hy, hohen.hill(hx, hz)), hz, vx, vy, vz, false);
        melde("wasser", [hx, hy, hz], "drache", seg.d.id);
        return true;
      }
    }
    if (!ziel) return false;
    if (ziel.typ === "feuer") {
      const f = feuer.finde(ziel.id);
      if (f) {
        // Wirkung hängt von der getroffenen Wassermenge ab und ist am
        // Mittelpunkt der Feuer-Kugel stärker als am Rand.
        const dx = x - f.pos.x, dy = y - f.pos.y - 1, dz = z - f.pos.z;
        const r = 1.3 + f.staerke * 0.8;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const zentral = 1 - Math.min(1, d / r);
        const menge = wm * (0.35 + 0.65 * zentral);
        if (feuer.wasserTreffer(f, menge, [x, y, z])) {
          dampfWolke(x, y, z, 1.4);
          melde("wasser", [x, y, z], "feuer", f.id);
        }
      }
    } else {
      if (ziel.typ === "drache") {
        zaehleDrachentreffer(ziel, "wasser", x, y, z, wm);
      }
      spritzer(x, Math.max(y, hohen.hill(x, z)), z, vx, vy, vz, ziel.imWasser);
      if (ziel.typ === "boden" && bodenWasserCb && bodenWasserCb(x, y, z, wm)) {
        dampfWolke(x, Math.max(y, hohen.hill(x, z)) + 0.5, z, 1.3);   // Wasser auf Lava: es zischt und dampft
      } else if (ziel.typ === "haus" || ziel.typ === "boden") {
        grosserSpritzer(x, Math.max(y, hohen.hill(x, z)), z, false);
      } else if (ziel.typ === "wasser") {
        grosserSpritzer(x, y, z, true);
      }
      // Spray in der Nähe eines Feuers löscht teilweise (Überflug-Wirkung)
      if (ziel.typ !== "drache") feuer.wasserNaeheWirkung([x, y, z], wm);
      // Etappe 4: Treffer auf ein Haus zählt fürs Hausfeuer (brennen.js)
      if (ziel.typ === "haus" && hausTrefferCb) {
        hausTrefferCb("wasser", "haus", ziel.id, wm, [x, y, z]);
      } else if (ziel.typ === "boden" && hausTrefferCb) hausTrefferCb("wasser", "boden", null, wm, [x, y, z]);      // knapp daneben wirkt wie beim Feuer (24.12.)
      melde("wasser", [x, y, z], ziel.typ, ziel.id);
    }
    return true;
  }

  function feuerKollidiere(i, dt, px, py, pz) {
    const x = feuerP.posX(i), y = feuerP.posY(i), z = feuerP.posZ(i);
    // Flammen kühlen ab: Wirkung nah 100 %, am Ende des Kegels ~40 % (Alex 07.12.: Feuer verteilt sich wie Wasser)
    const fm = feuerP.menge(i) * strahlAbkuehlen(feuerP.alterAnteil(i));
    let ziel = kollisionAllgemein(x, y, z, "feuer", fm);
    // Tunnel-Prüfung gegen die Drachentrefferkugeln
    if (!ziel && px !== undefined) {
      const seg = dracheSegmentTreffer(px, py, pz, x, y, z);
      if (seg) {
        const hx = px + (x - px) * seg.t, hy = py + (y - py) * seg.t,
              hz = pz + (z - pz) * seg.t;
        zaehleDrachentreffer({ drache: seg.d }, "feuer", hx, hy, hz, fm);
        melde("feuer", [hx, hy, hz], "drache", seg.d.id);
        return true;
      }
    }
    if (!ziel) return false;
    if (ziel.typ === "feuer") {
      const f = feuer.finde(ziel.id);
      if (f) {
        const dx = x - f.pos.x, dy = y - f.pos.y - 1, dz = z - f.pos.z;
        const r = 1.3 + f.staerke * 0.8;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const zentral = 1 - Math.min(1, d / r);
        feuer.feuerTreffer(f, fm * (0.35 + 0.65 * zentral));
      }
      melde("feuer", [x, y, z], "feuer", f ? f.id : null);
    } else if (ziel.typ === "haus" || ziel.typ === "drache") {
      if (ziel.typ === "drache") {
        zaehleDrachentreffer(ziel, "feuer", x, y, z, fm);
      } else if (ziel.typ === "haus" && hausTrefferCb) {
        // Etappe 4: Feuerstrahl auf ein Haus -> entzündet/verstärkt (brennen.js)
        hausTrefferCb("feuer", "haus", ziel.id, fm, [x, y, z]);
      }
      melde("feuer", [x, y, z], ziel.typ, ziel.id);
    } else if (ziel.typ === "boden") {
      // Brandspray in der Nähe eines Feuers entfacht teilweise
      feuer.feuerNaeheWirkung([x, y, z], fm);
      // Etappe 4: Brandspray in der Nähe eines Hauses (brennen.js)
      if (hausTrefferCb) hausTrefferCb("feuer", "boden", null, fm, [x, y, z]);
    }
    // kleine Glut-Funkeln beim Aufprall (kollidieren nicht -> keine Kette)
    for (let k = 0; k < (OHNE_BILD ? 0 : 4); k++) {
      feuerP.spawn({
        x, y: y + 0.05, z,
        vx: (Math.random() - 0.5) * 4, vy: 1 + Math.random() * 3, vz: (Math.random() - 0.5) * 4,
        groesse: 0.12, grow: 0, leben: 0.3 + Math.random() * 0.3,
        r: 1, g: 0.55, b: 0.15, r1: 0.6, g1: 0.1, b1: 0.02,
        deckkraft: 0.9, fadeStart: 0.3, ohneKollision: true,
      });
    }
    return true;
  }

  // ---------------------------------------------------------- Wasser × Feuer (Gitter)
  const ZELLE = 2.2;
  const gitter = new Map();
  const zelle3 = (x, y, z) => ((x + 8192) * 16384 + (y + 8192)) * 16384 + (z + 8192);
  let treffSchritt = 0;
  function dampfBeiTreffen() {
    // Claude 24.12.: abwechselnd Flammen gegen Tropfen und Tropfen gegen Flammen. Ging es immer die Flammen durch, blieb im Strahlgefecht etwas mehr Wasser übrig,
    // und Wasser landete in 69 von 80 Runden den ersten Treffer.
    const A = treffSchritt++ & 1 ? wasser : feuerP, B = A === wasser ? feuerP : wasser;
    gitter.clear();
    const bn = B.anzahl(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < bn; i++) {
      if (!(B.menge(i) > 0)) continue;           // Zier- und Hausflammen, Funken, Tropfen aus leerem Tank: ohne Wirkung – sie dampfen nicht und schlucken nichts (23.12.)
      // Claude 23.12.: Zahlen statt Textschlüssel, dazu der Kasten aller belegten Zellen – Teilchen weit weg vom anderen Strahl brauchen keine 27 Abfragen
      const gx = Math.floor(B.posX(i) / ZELLE), gy = Math.floor(B.posY(i) / ZELLE), gz = Math.floor(B.posZ(i) / ZELLE), k = zelle3(gx, gy, gz);
      if (gx < x0) x0 = gx; if (gx > x1) x1 = gx; if (gy < y0) y0 = gy; if (gy > y1) y1 = gy; if (gz < z0) z0 = gz; if (gz > z1) z1 = gz;
      let z = gitter.get(k);
      if (!z) { z = []; gitter.set(k, z); }
      z.push(i);
    }
    if (gitter.size === 0) return;
    const verbraucht = new Set();   // Claude 12.12.: getroffene Teilchen merken und erst am Ende löschen
    // von hinten durchlaufen (Swap-Remove bleibt sicher)
    for (let i = A.anzahl() - 1; i >= 0; i--) {
      if (!(A.menge(i) > 0)) continue;
      const x = A.posX(i), y = A.posY(i), z = A.posZ(i);
      const cx = Math.floor(x / ZELLE), cy = Math.floor(y / ZELLE), cz = Math.floor(z / ZELLE);
      if (cx < x0 - 1 || cx > x1 + 1 || cy < y0 - 1 || cy > y1 + 1 || cz < z0 - 1 || cz > z1 + 1) continue;
      let getroffen = -1;
      suche:
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
        const zelle = gitter.get(zelle3(cx + ox, cy + oy, cz + oz));
        if (!zelle) continue;
        for (const bi of zelle) {
          if (verbraucht.has(bi)) continue;
          const dx = B.posX(bi) - x, dy = B.posY(bi) - y, dz = B.posZ(bi) - z;
          if (dx * dx + dy * dy + dz * dz < ZELLE * ZELLE) { getroffen = bi; break suche; }
        }
      }
      if (getroffen >= 0) {
        dampfWolke(x, y, z, 1.2);
        if (strahlDampfCb) strahlDampfCb(x, y, z);
        // Claude 23.12.: Es hebt sich gleich viel WIRKUNG auf, nicht Teilchen gegen Teilchen (Kern- und Randteilchen wirken verschieden stark)
        const am = A.menge(i), bm = B.menge(getroffen);
        if (bm - am > bm * 0.02) B.setzeMenge(getroffen, bm - am); else verbraucht.add(getroffen);
        if (am - bm > am * 0.02) A.setzeMenge(i, am - bm); else A.loesche(i);
      }
    }
    // von hinten nach vorn löschen: so bleiben die noch offenen Nummern gültig
    for (const bi of [...verbraucht].sort((a, b) => b - a)) B.loesche(bi);
  }

  // ---------------------------------------------------------- Emission
  const akk = { wasser: 0, feuer: 0, nebel: 0, rauch: 0 };
  const _up = new THREE.Vector3(0, 1, 0);
  const _seite = new THREE.Vector3(), _hoch = new THREE.Vector3();

  function basen(dir) {
    _seite.crossVectors(dir, _up);
    if (_seite.lengthSq() < 1e-6) _seite.set(1, 0, 0);
    _seite.normalize();
    _hoch.crossVectors(_seite, dir).normalize();
  }

  const WIRK_FARBE = { wasser: { groesse: 0.55, grow: 1.5, r: 0.22, g: 0.56, b: 1.0, r1: 0.55, g1: 0.82, b1: 1.0, deckkraft: 0.85, fadeStart: 0.75 },
    feuer: { groesse: 0.9, grow: 2.8, r: 1.0, g: 0.92, b: 0.62, r1: 0.62, g1: 0.1, b1: 0.02, deckkraft: 0.34, fadeStart: 0.3 } };
  /** Die wirksamen Teilchen eines Strahls – EINE Funktion für beide Seiten: gleiche Zahl, Büschel, Streuung, Tempo und Reichweite.
   *  Sie kommen in kleinen Büscheln; die meisten bleiben nah am Kern, ein Teil fächert auf. Wirkmenge je Teilchen = Anteil der festen Sekunden-Wirkung
   *  (Kern mehr, Rand weniger; mittlere Summe = WIRKUNG_PRO_SEK). Farbe und Größe zählen nur, wenn strahlbild.js nicht zeichnet. */
  function setzeWirkTeilchen(pool, art, q, dir, speed, vel, leer, unsichtbar) {
    const F = WIRK_FARBE[art], menge = WIRKUNG_PRO_SEK / STRAHL_TEILCHEN_RATE * STRAHL_AUSGLEICH;
    akk[art + "Wirk"] = (akk[art + "Wirk"] || 0) + (leer ? WASSER_LEER_RATE : STRAHL_TEILCHEN_RATE) * dtAkt;
    while (akk[art + "Wirk"] >= 1) {
      const zahl = Math.min(Math.floor(akk[art + "Wirk"]), 1 + Math.floor(Math.random() * 3));
      akk[art + "Wirk"] -= zahl;
      const a = Math.random() * Math.PI * 2, { kern, winkel: r } = strahlStreuung();
      const spB = speed * (kern ? 0.93 + Math.random() * 0.14 : 0.8 + Math.random() * 0.3);
      for (let b = 0; b < zahl; b++) {
        const sp = spB * (0.98 + Math.random() * 0.04), rr = r + (Math.random() - 0.5) * 0.008, aa = a + (Math.random() - 0.5) * 0.3;
        const cw = Math.cos(aa) * rr * sp, sw = Math.sin(aa) * rr * sp, gross = Math.random();
        pool.spawn({
          x: q.pos.x + (Math.random() - 0.5) * 0.2, y: q.pos.y + (Math.random() - 0.5) * 0.2, z: q.pos.z,
          vx: dir.x * sp + _seite.x * cw + _hoch.x * sw + (vel ? vel.x : 0),
          vy: dir.y * sp + _seite.y * cw + _hoch.y * sw + (vel ? vel.y : 0),
          vz: dir.z * sp + _seite.z * cw + _hoch.z * sw + (vel ? vel.z : 0),
          groesse: F.groesse + gross * gross * 0.9, grow: F.grow,
          leben: STRAHL_LEBEN_MIN + Math.random() * (STRAHL_LEBEN_MAX - STRAHL_LEBEN_MIN),
          r: F.r, g: F.g, b: F.b, r1: F.r1, g1: F.g1, b1: F.b1, deckkraft: unsichtbar ? 0 : F.deckkraft, fadeStart: F.fadeStart,
          wer: q.id, menge: leer ? 0 : menge * (kern ? STRAHL_KERN_WIRKUNG : STRAHL_RAND_WIRKUNG),      // leerer Tank tröpfelt nur zur Schau
        });
      }
    }
  }

  function emitWasser(q) {
    const unsichtbar = OHNE_BILD || !!partikel.strahlBild;   // gezeichnet wird in strahlbild.js; hier nur noch die Wirkung (Claude 23.12.)
    const v = vorratHole(q.id);
    const leer = v.tank <= 0.001;
    const speed = strahlTempo(q.tempo) * (leer ? 0.45 : 1);   // gleich wie Feuer (strahl-werte.js)
    const dir = q.richtung;
    const vel = q.vel || null;   // Strahl erbt die Drachengeschwindigkeit
    basen(dir);
    // Tropfen (größere, gut sichtbare Klumpen); leerer Tank: nur ein paar, zur Schau (ohne Wirkung)
    setzeWirkTeilchen(wasser, "wasser", q, dir, speed, vel, leer, unsichtbar);
    if (!leer && !unsichtbar) {
      // feiner Sprühnebel am Maul
      akk.nebel += 120 * dtAkt;
      while (akk.nebel >= 1) {
        akk.nebel -= 1;
        const sp = speed * (0.4 + Math.random() * 0.45);
        const r = 0.05 + Math.random() * 0.14;
        partikel.gischt.spawn({
          x: q.pos.x, y: q.pos.y, z: q.pos.z,
          vx: dir.x * sp + (Math.random() - 0.5) * r * sp + (vel ? vel.x * 0.6 : 0),
          vy: dir.y * sp + (Math.random() - 0.5) * r * sp + 0.4 + (vel ? vel.y * 0.6 : 0),
          vz: dir.z * sp + (Math.random() - 0.5) * r * sp + (vel ? vel.z * 0.6 : 0),
          groesse: 0.35 + Math.random() * 0.4, grow: 2.6,
          leben: 0.5 + Math.random() * 0.5,
          r: 0.66, g: 0.8, b: 0.94, r1: 0.88, g1: 0.93, b1: 0.98,
          deckkraft: unsichtbar ? 0 : 0.3, fadeStart: 0.15, ohneKollision: true,
        });
      }
      // Sprühschleier: löst sich entlang der Bahn ab (ab dem Aufreißen), fliegt langsamer, zieht nach und verweht
      akk.schleier = (akk.schleier || 0) + 110 * dtAkt;
      while (akk.schleier >= 1) {
        akk.schleier -= 1;
        const t = 0.22 + Math.random() * 0.75;                    // Flugzeit bis zur Ablösestelle
        const vx0 = dir.x * speed + (vel ? vel.x : 0), vy0 = dir.y * speed + (vel ? vel.y : 0), vz0 = dir.z * speed + (vel ? vel.z : 0);
        const streu = (0.4 + t * 2.6) * (Math.random() - 0.5);
        const streuH = (0.4 + t * 2.2) * (Math.random() - 0.5);
        const lang = 0.35 + Math.random() * 0.3;                  // nimmt nur einen Teil des Schwungs mit
        partikel.gischt.spawn({
          x: q.pos.x + vx0 * t + _seite.x * streu + _hoch.x * streuH,
          y: q.pos.y + vy0 * t - 0.5 * WASSER_GRAVITATION * t * t + _hoch.y * streuH,
          z: q.pos.z + vz0 * t + _seite.z * streu + _hoch.z * streuH,
          vx: vx0 * lang + (Math.random() - 0.5) * 3,
          vy: (vy0 - WASSER_GRAVITATION * t) * lang + Math.random() * 1.5,
          vz: vz0 * lang + (Math.random() - 0.5) * 3,
          groesse: 0.6 + t * 1.2 + Math.random() * 0.5, grow: 2.4,
          leben: 0.7 + Math.random() * 0.7,
          r: 0.72, g: 0.84, b: 0.95, r1: 0.9, g1: 0.94, b1: 0.98,
          deckkraft: (0.26 + Math.random() * 0.12) * (unsichtbar ? 0 : 1), fadeStart: 0.1, ohneKollision: true,
        });
      }
    }
  }

  function emitFeuer(q) {
    const unsichtbar = OHNE_BILD || !!partikel.strahlBild;
    const dir = q.richtung;
    const vel = q.vel || null;
    // Reichweite ~30–42 m; hoher Rate + kurze Lebenszeit = dichter Kegel
    const speed = strahlTempo(q.tempo);   // gleich wie Wasser (strahl-werte.js)
    basen(dir);
    // Claude 10.12. (Alex: „exakt gleich breit“): WIRKSAM sind nur Flammen mit Wasser-gleicher Streuung/Tempo/
    // Lebenszeit; der breite Flammenkegel drumherum ist reine Zier (keine Wirkung, keine Kollision).
    setzeWirkTeilchen(feuerP, "feuer", q, dir, speed, vel, false, unsichtbar);
    if (unsichtbar) return;
    akk.feuer += FEUER_ZIER_RATE * dtAkt;
    akk.rauch += 110 * dtAkt;
    // Wirkmenge pro Flammenpartikel (Kern mehr, Rand weniger)
    // ×1,25: gleicht das Abkühlen aus (auf ~15 m wirkt der Strahl wie früher, fern schwächer – Alex 07.12.)
    while (akk.feuer >= 1) {
      akk.feuer -= 1;
      // Kegel öffnet sich mit der Entfernung (halber Öffnungswinkel bis ~6,5°, vorher ~4,9°)
      const a = Math.random() * Math.PI * 2, w = Math.sqrt(Math.random()) * 0.115;
      const sp = speed * (0.8 + Math.random() * 0.28);
      const cw = Math.cos(w) * sp, sw = Math.sin(w) * sp;
      feuerP.spawn({
        x: q.pos.x, y: q.pos.y, z: q.pos.z,
        vx: dir.x * cw + _seite.x * Math.cos(a) * sw + _hoch.x * Math.sin(a) * sw + (vel ? vel.x : 0),
        vy: dir.y * cw + _seite.y * Math.cos(a) * sw + _hoch.y * Math.sin(a) * sw + (vel ? vel.y : 0),
        vz: dir.z * cw + _seite.z * Math.cos(a) * sw + _hoch.z * Math.sin(a) * sw + (vel ? vel.z : 0),
        // heißer Kern weiß-gelb, wächst mit dem Alter, weich auslaufend;
        // niedrige Deckkraft, damit sich viele überlappende ohne harte
        // Sättigungskanten zu einem weichen Kegel mischen
        groesse: 0.9 + Math.random() * 0.6, grow: 2.8,
        leben: 0.6 + Math.random() * 0.3,
        r: 1.0, g: 0.92, b: 0.62, r1: 0.62, g1: 0.1, b1: 0.02,
        deckkraft: unsichtbar ? 0 : 0.34, fadeStart: 0.3, ohneKollision: true,   // Zierflamme: keine Wirkung
      });
    }
    // dunkler Rauch am Ende des Kegels – NICHT additiv (Dampf-Pool);
    // hellgrau und dünn, damit er keine dunklen Löcher/Ringe wirft
    while (akk.rauch >= 1) {
      akk.rauch -= 1;
      const t = 0.55 + Math.random() * 0.45;   // Anteil der Reichweite
      const a = Math.random() * Math.PI * 2, w = Math.random() * 0.09;
      const sp = speed * t;
      const cw = Math.cos(w) * sp, sw = Math.sin(w) * sp;
      partikel.dampf.spawn({
        x: q.pos.x + dir.x * sp * 0.9, y: q.pos.y + dir.y * sp * 0.9, z: q.pos.z + dir.z * sp * 0.9,
        vx: dir.x * cw + _seite.x * Math.cos(a) * sw + _hoch.x * Math.sin(a) * sw,
        vy: dir.y * cw + _seite.y * Math.cos(a) * sw + _hoch.y * Math.sin(a) * sw + 0.6,
        vz: dir.z * cw + _seite.z * Math.cos(a) * sw + _hoch.z * Math.sin(a) * sw,
        groesse: 0.7 + Math.random() * 0.5, grow: 2.6,
        leben: 1.2 + Math.random() * 1.0,
        r: 0.45, g: 0.44, b: 0.44, r1: 0.55, g1: 0.55, b1: 0.58,
        deckkraft: unsichtbar ? 0 : 0.13, fadeStart: 0.2, ohneKollision: true,
      });
    }
  }

  // ---------------------------------------------------------- Strahlrohr
  // Dynamisches Röhren-Mesh entlang der ballistischen Flugbahn: am Maul
  // ~0,6 m Durchmesser, am Aufprall ~3 m; halbdurchsichtig, mit laufender
  // Rauschtextur (äußere Hülle) + hellem Kern (inneres Rohr).
  const ROHR_SEG = 26, ROHR_RADIAL = 9;

  function erzeugeRohrGeometrie() {
    const seg = ROHR_SEG + 1, rad = ROHR_RADIAL + 1;
    const pos = new Float32Array(seg * rad * 3);
    const uv = new Float32Array(seg * rad * 2);
    const idx = [];
    for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
      const k = i * rad + j;
      uv[k * 2] = j / ROHR_RADIAL;
      uv[k * 2 + 1] = (i / ROHR_SEG) * 2.2;
    }
    for (let i = 0; i < ROHR_SEG; i++) for (let j = 0; j < ROHR_RADIAL; j++) {
      const a = i * rad + j, b = a + rad;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    // RGBA je Ecke: Alpha blendet das Rohr zum Aufreißpunkt hin ausgefranst aus
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(seg * rad * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }

  // Laufende Rausch-/Schaumtextur (streift entlang der Strahllängsrichtung)
  function erzeugeRohrTextur() {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "rgba(120,180,235,0.75)";
    g.fillRect(0, 0, 128, 256);
    // Längsstreifen (stremen along the flow)
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * 128, w = 1 + Math.random() * 3;
      g.fillStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.3})`;
      g.fillRect(x, 0, w, 256);
    }
    for (let i = 0; i < 22; i++) {
      const x = Math.random() * 128, w = 2 + Math.random() * 4;
      g.fillStyle = `rgba(30,80,150,${0.1 + Math.random() * 0.2})`;
      g.fillRect(x, 0, w, 256);
    }
    // weiße Schaumlichter
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 128, y = Math.random() * 256;
      const r = 0.8 + Math.random() * 2.2;
      g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.5})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  const rohrTextur = erzeugeRohrTextur();
  const rohrGeoAussen = erzeugeRohrGeometrie();
  const rohrGeoInnen = erzeugeRohrGeometrie();
  const romAussen = new THREE.Mesh(rohrGeoAussen, new THREE.MeshBasicMaterial({
    map: rohrTextur, color: 0x74b6ff, transparent: true, opacity: 0.66, vertexColors: true,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  const roMInnen = new THREE.Mesh(rohrGeoInnen, new THREE.MeshBasicMaterial({
    color: 0xeaf6ff, transparent: true, opacity: 0.55, vertexColors: true,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  for (const m of [romAussen, roMInnen]) {
    m.frustumCulled = false; m.visible = false; m.renderOrder = 11;
    szene.add(m);
  }
  function rohrSichtbar(an) {
    romAussen.visible = an; roMInnen.visible = an;
  }

  const _rv = new THREE.Vector3(), _rt = new THREE.Vector3(),
        _rs = new THREE.Vector3(), _ru = new THREE.Vector3(), _rp = new THREE.Vector3();

  function rohrSchreibe(geo, q, radiusFaktor, zeitPhasenVersatz) {
    const posA = geo.attributes.position;
    const arr = posA.array;
    const speed = strahlTempo(q.tempo);
    _rv.copy(q.richtung).multiplyScalar(speed);
    if (q.vel) _rv.add(q.vel);
    const tStep = 0.055;
    let T = ROHR_SEG * tStep;
    let getroffen = false;
    for (let i = 1; i <= ROHR_SEG; i++) {
      const t = i * tStep;
      _rp.copy(q.pos).addScaledVector(_rv, t);
      _rp.y -= 0.5 * WASSER_GRAVITATION * t * t;
      if (kollisionAllgemein(_rp.x, _rp.y, _rp.z)) { T = (i - 1) * tStep; getroffen = true; break; }
    }
    if (T < 0.15) { rohrSichtbar(false); return; }   // Aufschlag fast direkt vorm Maul
    // Nur das geschlossene Anfangsstück (~ein Drittel der Flugzeit) ist ein zusammenhängender Strahl,
    // danach reißt er in Tropfenbüschel und Sprühschleier auf (Partikel).
    const Tr = Math.min(T, Math.max(0.18, T * 0.34));
    const farbe = geo.attributes.color, fa = farbe.array;
    for (let i = 0; i <= ROHR_SEG; i++) {
      const t = (i / ROHR_SEG) * Tr;
      _rp.copy(q.pos).addScaledVector(_rv, t);
      _rp.y -= 0.5 * WASSER_GRAVITATION * t * t;
      _rt.copy(_rv); _rt.y -= WASSER_GRAVITATION * t; _rt.normalize();
      _rs.crossVectors(_rt, _up);
      if (_rs.lengthSq() < 1e-6) _rs.set(1, 0, 0);
      _rs.normalize();
      _ru.crossVectors(_rs, _rt).normalize();
      const f = i / ROHR_SEG;
      // am Maul ~0,6 m, bis zum Aufreißen ~1,3 m, unruhiger werdend
      const r = (0.4 + 0.45 * f) * radiusFaktor *
        (1 + (0.06 + 0.18 * f) * Math.sin(i * 2.1 + zeit * 21 + zeitPhasenVersatz));
      // Ausblenden ab der Mitte des Anfangsstücks, Rand ausgefranst (je Umfangsecke verschieden)
      const blende = f < 0.45 ? 1 : 1 - THREE.MathUtils.smoothstep(f, 0.45, 1);
      for (let j = 0; j <= ROHR_RADIAL; j++) {
        const a = (j / ROHR_RADIAL) * Math.PI * 2;
        const zacke = 0.55 + 0.45 * Math.sin(j * 2.7 + i * 1.3 + zeit * 13 + zeitPhasenVersatz);
        const rj = r * (1 + (f > 0.45 ? (zacke - 0.5) * 0.5 * f : 0));
        const ca = Math.cos(a) * rj, sa = Math.sin(a) * rj;
        const k = (i * (ROHR_RADIAL + 1) + j) * 3;
        arr[k] = _rp.x + _rs.x * ca + _ru.x * sa;
        arr[k + 1] = _rp.y + _rs.y * ca + _ru.y * sa;
        arr[k + 2] = _rp.z + _rs.z * ca + _ru.z * sa;
        fa[(i * (ROHR_RADIAL + 1) + j) * 4 + 3] = blende * (f < 0.45 ? 1 : zacke);
      }
    }
    posA.needsUpdate = true;
    farbe.needsUpdate = true;
    return getroffen;
  }

  function rohrAktualisiere(q) {
    if (vorratHole(q.id).tank <= 0.02) { rohrSichtbar(false); return; }
    rohrSchreibe(rohrGeoAussen, q, 1.0, 0);
    rohrSchreibe(rohrGeoInnen, q, 0.5, 1.7);
    rohrTextur.offset.y = -zeit * 1.1;
    rohrSichtbar(true);
  }

  // ---------------------------------------------------------- Hauptupdate
  /**
   * @param {number} dt fester Schritt
   * @param {object} z { quellen: [...], ... }
   * Quelle: { id, art, aktiv, pos, richtung, tempo, vel, unbegrenzt,
   *           spieler } – der Verbrauch zählt zum Vorrat von q.id.
   */
  function aktualisiere(dt, z) {
    dtAkt = dt;
    zeit += dt;

    // Vorräte füllen sich von selbst LANGSAM (für alle Drachen gleich,
    // Etappe 4 – das schnelle Fülen liegt in quellen.js)
    for (const v of vorraete.values()) {
      v.menge = Math.min(1, v.menge + VORRAT_PASSIV * dt);
    }

    // Quellen (Spieler + Vorschau-Feuerdrache + KI)
    for (const q of z.quellen) {
      if (!q.aktiv) continue;
      const v = vorratHole(q.id);
      if (q.art === "wasser") {
        if (!q.unbegrenzt) v.tank = Math.max(0, v.tank - WASSER_VERBRAUCH * (q.verbrauch ?? 1) * dt);
        emitWasser(q);
      } else {
        // Claude 24.12.: erst abziehen, dann dieselbe Leer-Schwelle wie beim Wasser. Vorher reichte die Selbstfüllung jedes Schritts, und Feuer spuckte leer unbegrenzt mit voller Wirkung weiter
        if (!q.unbegrenzt) v.glut = Math.max(0, v.glut - GLUT_VERBRAUCH * (q.verbrauch ?? 1) * dt);
        if (q.unbegrenzt || v.glut > 0.001) emitFeuer(q);
      }
    }

    // Strahlrohr: nur für den Spieler-Wasserstrahl, solange Tank reicht
    const qRohr = (z.quellen || []).find(qu => qu.aktiv && qu.art === "wasser" && qu.spieler);
    if (qRohr && !partikel.strahlBild) rohrAktualisiere(qRohr); else rohrSichtbar(false);

    // Partikel-Simulation
    // gespiegelte Flugbahn (Alex 10.12.): Wasser sinkt, Feuer steigt gleich stark; gleiches Bremsen
    kugelnJetzt = holeDrachen();
    wasser.aktualisiere({ dt, gravitaet: STRAHL_SCHWERKRAFT.wasser, luft: STRAHL_LUFT, kollidiere: mitSchuetze(wasser, wasserKollidiere) });
    feuerP.aktualisiere({ dt, gravitaet: STRAHL_SCHWERKRAFT.feuer, luft: STRAHL_LUFT, kollidiere: mitSchuetze(feuerP, feuerKollidiere) });
    kugelnJetzt = null;
    partikel.dampf.aktualisiere({
      dt, gravitaet: 0, aufwind: 1.1, luft: 0.5, wackel: 0.5,
      wind: [WIND.x * (0.7 + 0.3 * Math.sin(zeit * 0.23)), WIND.z],
    });
    partikel.gischt.aktualisiere({ dt, gravitaet: 9, luft: 0.8 });

    // Dampf bei Wasser × Feuer
    dampfBeiTreffen();

    // Ereignisse bundeln und melden
    if (zeit >= gebuendeltBis) {
      for (const e of gebuendelt) for (const cb of ereignisCb) {
        cb({ art: e.art, pos: e.pos, menge: e.menge, ziel: e.ziel });
      }
      gebuendelt = [];
      gebuendeltBis = zeit + 0.15;
    }
  }

  function status(id) { const v = vorratHole(id); return { tank: v.tank, glut: v.glut }; }

  return {
    aktualisiere,
    // Kollisionsprüfung für die Zielhilfe (gleiche Rechnung wie die Partikel)
    pruefeKollision: (x, y, z) => !!kollisionAllgemein(x, y, z),
    beiTreffer: (cb) => { ereignisCb.push(cb); },
    treffer: () => JSON.parse(JSON.stringify(trefferZaehler)),
    // Etappe 4: Vorrat je Drache (Spieler UND KI nutzen denselben)
    vorrat: (id) => { const v = vorratHole(id); return { tank: v.tank, glut: v.glut }; },
    setzeTornados: (fn) => { holeTornados = fn; },
    setzeVorrat: (id, o) => {
      const v = vorratHole(id);
      if (!o) return;
      if (typeof o.tank === "number") v.tank = THREE.MathUtils.clamp(o.tank, 0, 1);
      if (typeof o.glut === "number") v.glut = THREE.MathUtils.clamp(o.glut, 0, 1);
    },
    setzeTank: (v, id) => { vorratHole(id).tank = THREE.MathUtils.clamp(v, 0, 1); },
    setzeGlut: (v, id) => { vorratHole(id).glut = THREE.MathUtils.clamp(v, 0, 1); },
    // Quellen (quellen.js) füllen ab: Füllrate anwenden
    fuelleVorrat: (id, dtank, dglut) => {
      const v = vorratHole(id);
      v.menge = THREE.MathUtils.clamp(v.menge + dtank + dglut, 0, 1);
    },
    setzeHausTreffer: (cb) => { hausTrefferCb = cb; },
    werTrifft: () => (werTrifft >= 0 ? werTrifft : undefined),      // während eines Treffers: Drachen-Id des Schützen
    // Etappe 5b: Tornado-Treffer-Weitergabe – Strahlen meldet every
    // Partikeltreffer gegen einen Tornado; tornado.js prüft.
    setzeTornadoTrefferCb: (fn) => { tornadoTrefferCb = fn; },
    setzeDampfRuhig: (fn) => { dampfRuhig = fn; },
    setzeStrahlDampfCb: (fn) => { strahlDampfCb = fn; },
    setzeBodenWasserCb: (fn) => { bodenWasserCb = fn; },
    setzeKatapultWasserCb: (fn) => { katapultWasserCb = fn; },
    setzeDrachenKugeln: (fn) => { holeDrachen = fn; },
    // Drachentreffer dieses Schritts abholen und zurücksetzen (für kampf.js)
    holeDrachentreffer: () => {
      const out = {};
      for (const [id, e] of dracheTreffer) out[id] = e;
      dracheTreffer.clear();
      return out;
    },
    raeume: () => { wasser.raeume(); feuerP.raeume(); partikel.dampf.raeume(); partikel.gischt.raeume(); rohrSichtbar(false); },
  };
}