// quellen.js – Etappe 4: Quellen und Gleichgewicht (Tabelle in PLAN.md).
//
// GROSSE Quelle (Vorrat schnell ~0,3/s UND Heilen +5/s – Heilen nur hier,
// für beide gleich weit weg):
//   Wasser = der See (Nachtankhöhe 12 m)
//   Feuer  = die LAVASPALTE (neu: glühender Riss im Boden ~30 × 6 m,
//            gleich weit vom Marktplatz wie die Seemitte, auf der
//            gegenüberliegenden Seite, außerhalb der Mauer) + Lava an der
//            Feuerhöhle. Tankhöhe wie am See (~12 m darüber).
// NAHE Quelle in der Stadt (nur Vorrat, langsam ~0,15/s, KEIN Heilen):
//   Wasser = Brunnen auf dem Marktplatz (eigener Vorrat 0..1, füllt mit
//            0,02/s nach, Wasserstand sichtbar)
//   Feuer  = brennende Häuser (< 15 m): der Drache saugt Glut, das
//            Hausfeuer sinkt dabei um 0,05/s.
// Von selbst füllen sich Tank und Glut nur noch langsam (0,03/s – das
// macht strahlen.js für alle Drachen gleich).
//
// Die Optik der Lavaspalte ist an hoehlen.js angelehnt (Textur kopiert,
// hoehlen.js bleibt unverändert).

import * as THREE from "three";
import { baueLavafeld, LAVAFELD_HALBACHSEN, setzeLavafeldFlaeche } from "./lavaspalte.js";

// ---- Konstanten (Gleichgewichtstabelle; Notiz in NOTIZEN.md)
const QUELLE_GROSS_RATE = 0.3;      // Vorrat/s an der großen Quelle
const HEILUNG_RATE = 5;             // Gesundheit/s NUR an der großen Quelle
const NACHTANK_HOEHE = 12;          // m über See/Lava (Tankhöhe)
// Lavafeld (Alex 07.12.: eine 30-m-Spalte ist zum Heilen viel zu kurz – über dem See kann man kreisen):
// Heil-/Tankbereich = Ellipse über dem ganzen Feld (Halbachsen aus lavaspalte.js, Kurvenkreis bei 25 m/s ≈ 44 m)
const ZONE_MIN = 7500;              // m²: so groß ist jede Heilzone mindestens (kleine Seen bekommen den Uferstreifen dazu) – 23.12.
const BRUNNEN_RATE = 0.15;          // Vorrat/s am Brunnen
const BRUNNEN_NACHFUELLEN = 0.02;   // Brunnen-Vorrat/s
const BRUNNEN_SEITLICH = 10;        // m seitliche Reichweite
const BRUNNEN_HOEHE = 15;           // m darüber
const GLUT_HAEUSER_RATE = 0.15;     // Vorrat/s an brennenden Häuser
const GLUT_HAEUSER_DISTANZ = 15;    // m
const HOEHLE_REICHweite = 20;       // m um den Ausgang der eigenen Höhle

export function erzeugeQuellen({ szene, partikel, hohen, stadt, strahlen, feuer, hoehlen, brennen }) {
  const see = hohen.see;
  const markt = stadt.markt;
  // Claude 23.12.: beide Heilzonen gleich groß. Seefläche auszählen (3-m-Raster, wie pruefeSee); ist der See zu klein, gilt der flachste
  // Uferstreifen mit, bis ZONE_MIN erreicht ist (seeGrenze = Geländehöhe, bis zu der geheilt wird). Danach das Lavafeld auf dieselbe Fläche.
  let seeGrenze = 0, zone = 0;
  {
    const R = see.radius * 1.05, werte = []; let nass = 0;
    for (let x = -R; x <= R; x += 3) for (let z = -R; z <= R; z += 3) { if (x * x + z * z >= R * R) continue; const h = hohen.hill(see.x + x, see.z + z); if (h <= 0) nass++; else werte.push(h); }
    const noetig = Math.ceil(ZONE_MIN / 9);
    if (nass < noetig) { werte.sort((a, b) => a - b); seeGrenze = werte[Math.min(werte.length - 1, noetig - nass - 1)] || 0; nass = noetig; }
    zone = nass * 9;
  }
  hohen.seeGrenze = seeGrenze;                                       // auch für den Tornado-Kreis (tornado.js)
  setzeLavafeldFlaeche(zone);
  const FELD = { ...LAVAFELD_HALBACHSEN };

  // ------------------------------------------------------------ Lavaspalte: Ort
  // Gleich weit vom Marktplatz wie die Seemitte, gegenüberliegend, auf Land
  // außerhalb der Mauer; liegt genau gegenüber Wald/Steilhang, wird der
  // Ort leicht seitlich verschoben (Abstand zum Markt bleibt gleich).
  const vx = markt.x - see.x, vz = markt.z - see.z;
  const dist = Math.hypot(vx, vz);
  function kandidat(drehung) {
    const c = Math.cos(drehung), s = Math.sin(drehung);
    return { x: markt.x + vx * c - vz * s, z: markt.z + vx * s + vz * c };
  }
  const lavaWinkel = Math.atan2(vx, vz) + Math.PI / 2 + 0.4;
  // Punkt in Feldkoordinaten (lokal X = Längsachse) → Welt
  const feldPunkt = (p, lx, lz) => ({ x: p.x + lx * Math.cos(lavaWinkel) + lz * Math.sin(lavaWinkel),
    z: p.z - lx * Math.sin(lavaWinkel) + lz * Math.cos(lavaWinkel) });
  function tauglich(p) {
    const h = hohen.hill(p.x, p.z);
    // das ganze Feld muss auf Land liegen und darf nicht in den Hang laufen
    const { laengs, quer } = FELD;
    for (const [lx, lz] of [[laengs, 0], [-laengs, 0], [0, quer], [0, -quer]]) {
      const q = feldPunkt(p, lx, lz), hq = hohen.hill(q.x, q.z);
      if (hq < 1.5 || Math.abs(hq - h) > 14) return false;
    }
    if (h < 2.0) return false;                                   // nicht im Wasser/Sumpf
    if (Math.hypot(p.x - markt.x, p.z - markt.z) < 160) return false;  // außerhalb der Mauer
    const steil = Math.max(
      Math.abs(hohen.hill(p.x + 6, p.z) - h), Math.abs(hohen.hill(p.x, p.z + 6) - h)) / 6;
    if (steil > 0.28) return false;                               // kein Steilhang
    if (hohen.wald(p.x, p.z) > 0.5) return false;                 // kein dichter Wald
    return true;
  }
  // Unter den tauglichen Lagen die nehmen, deren Weg zum Feuer-Nest dem Weg Wasser-Nest → See am nächsten kommt
  // (Claude 10.12.: Seite gedreht konnte das Lavafeld 25 m näher am Feuer-Nest liegen)
  const nestW = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen.wasser.nest : null;
  const nestF = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen.feuer.nest : null;
  const sollNest = nestW ? Math.hypot(nestW.x - see.x, nestW.z - see.z) : 0;
  let lavaspalte = null, besteAbw = Infinity;
  for (const drehung of [0, 0.09, -0.09, 0.18, -0.18, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
    const p = kandidat(drehung);
    if (!tauglich(p)) continue;
    const abw = nestF ? Math.abs(Math.hypot(nestF.x - p.x, nestF.z - p.z) - sollNest) : 0;
    if (abw < besteAbw - 0.5) { besteAbw = abw; lavaspalte = p; }
    if (abw < 3) break;
  }
  if (!lavaspalte) lavaspalte = kandidat(0.3);   // Notfalls nehmen wir es an
  const lavaY = hohen.hill(lavaspalte.x, lavaspalte.z);
  /** Elliptischer Abstand (1 = Rand des Heilbereichs) */
  function feldAbstand(x, z) {
    // (auch von tornado.js benutzt: Kreisbereich über der Lavaspalte)
    const dx = x - lavaspalte.x, dz = z - lavaspalte.z;
    const lx = dx * Math.cos(lavaWinkel) - dz * Math.sin(lavaWinkel), lz = dx * Math.sin(lavaWinkel) + dz * Math.cos(lavaWinkel);
    return Math.hypot(lx / FELD.laengs, lz / FELD.quer);
  }

  // ------------------------------------------------------------ Lavafeld: Optik (lavaspalte.js)
  const lavafeld = baueLavafeld({ hohen, x: lavaspalte.x, z: lavaspalte.z, winkel: lavaWinkel });
  szene.add(lavafeld.gruppe);
  if (hohen.sperrePflanzen) hohen.sperrePflanzen((x, z) => feldAbstand(x, z) < 1.25);   // keine Bäume/Gras auf der Lava
  const lavaschein = new THREE.PointLight(0xff6a20, 0, 150, 1.6);
  lavaschein.position.set(lavaspalte.x, lavaY + 3, lavaspalte.z);
  szene.add(lavaschein);

  // ------------------------------------------------------------ Brunnen-Vorrat
  let brunnenVorrat = 1;
  const brunnenInfo = stadt.brunnen;   // {position, wasser, wasserBasisY}

  // ------------------------------------------------------------ Simulation
  let zeit = 0;
  let funkenAkk = 0;
  // Ergebnis je Drache dieses Schritts (kampf.js fragt heilt ab)
  const ergebnisse = new Map();   // id -> {heilt, tanktGross, quelle}

  function gischtSaeule(pos, hoeheUeber) {
    // aufsteigende, sich zum Drachen hin verjüngende Wassersäule + Gischt
    for (let i = 0; i < 7; i++) {
      const t = Math.random();
      const breite = 2.2 * (1 - t) + 0.4;
      const a = Math.random() * Math.PI * 2;
      partikel.gischt.spawn({
        x: pos.x + Math.cos(a) * breite, y: 0.3 + t * hoeheUeber * 0.9, z: pos.z + Math.sin(a) * breite,
        vx: -Math.cos(a) * breite * 0.8, vy: 6 + hoeheUeber * 1.4, vz: -Math.sin(a) * breite * 0.8,
        groesse: 0.35 + Math.random() * 0.4, grow: 0.4, leben: Math.max(0.15, (1 - t) * 0.7),
        r: 0.7, g: 0.85, b: 0.97, r1: 0.92, g1: 0.96, b1: 1,
        deckkraft: 0.5, fadeStart: 0.6, ohneKollision: true,
      });
    }
  }

  function pruefeSee(d, out) {
    const p = d.gruppe.position;
    const h = hohen.hill(p.x, p.z);
    if (!(h <= seeGrenze && Math.hypot(p.x - see.x, p.z - see.z) < see.radius * 1.05)) return;
    if (p.y > NACHTANK_HOEHE) return;
    const hoeheUeber = Math.max(0, p.y);
    const rate = QUELLE_GROSS_RATE * (1 - 0.5 * Math.min(1, hoeheUeber / NACHTANK_HOEHE));
    strahlen.fuelleVorrat(d.id, rate * dtAkt, 0);
    out.heilt = true; out.tanktGross = true; out.quelle = "see";
    if (Math.random() < dtAkt * 8) gischtSaeule(p, hoeheUeber);
  }

  function pruefeBrunnen(d, out) {
    const p = d.gruppe.position;
    const bp = brunnenInfo.position;
    const seitlich = Math.hypot(p.x - bp.x, p.z - bp.z);
    if (seitlich > BRUNNEN_SEITLICH) return;
    if (p.y - bp.y > BRUNNEN_HOEHE) return;
    if (brunnenVorrat <= 0.001) return;
    const v = strahlen.vorrat(d.id);
    if (v.tank >= 1) return;
    strahlen.fuelleVorrat(d.id, BRUNNEN_RATE * dtAkt, 0);
    brunnenVorrat = Math.max(0, brunnenVorrat - BRUNNEN_RATE * dtAkt);
    out.quelle = "brunnen";
  }

  function pruefeLavaspalte(d, out) {
    const p = d.gruppe.position;
    if (feldAbstand(p.x, p.z) > 1) return;
    if (p.y - lavaY > NACHTANK_HOEHE) return;
    const hoeheUeber = Math.max(0, p.y - lavaY);
    const rate = QUELLE_GROSS_RATE * (1 - 0.5 * Math.min(1, hoeheUeber / NACHTANK_HOEHE));
    strahlen.fuelleVorrat(d.id, 0, rate * dtAkt);
    out.heilt = true; out.tanktGross = true; out.quelle = "lavaspalte";
    // Glutfunken zieht zum Drachen auf
    if (Math.random() < dtAkt * 6) {
      // aus der Lava unter dem Drachen (Hauptriss in seiner Nähe)
      const q = feldPunkt(lavaspalte, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 4);
      partikel.feuer.spawn({
        x: q.x, y: hohen.hill(q.x, q.z) + 0.4, z: q.z,
        vx: (p.x - q.x) * 0.4, vy: 5 + hoeheUeber, vz: (p.z - q.z) * 0.4,
        groesse: 0.14, grow: 0, leben: 0.5 + Math.random() * 0.4,
        r: 1, g: 0.6, b: 0.15, r1: 0.7, g1: 0.15, b1: 0.02,
        deckkraft: 0.9, fadeStart: 0.3, ohneKollision: true,
      });
    }
  }

  // Claude 23.12.: gilt für BEIDE Seiten – die Lava an der Feuerhöhle bzw. der Wasserfall an der Wasserhöhle. Vorher heilte und tankte nur
  // Feuer am eigenen Nest (182 gegen 65 Heilbeginne in 16 Runden Team-Kampf).
  function pruefeHoehle(d, out) {
    if (!hoehlen || !hoehlen.hoehlen) return;
    const h = hoehlen.hoehlen[d.art];
    if (!h) return;
    const p = d.gruppe.position;
    const a = h.ausgang;
    const dist = Math.hypot(p.x - a.x, p.z - a.z);
    if (dist > HOEHLE_REICHweite || p.y - a.y > NACHTANK_HOEHE + 4) return;
    if (d.art === "feuer") strahlen.fuelleVorrat(d.id, 0, QUELLE_GROSS_RATE * dtAkt); else strahlen.fuelleVorrat(d.id, QUELLE_GROSS_RATE * dtAkt, 0);
    out.heilt = true; out.tanktGross = true; out.quelle = d.art + "hoehle";
  }

  function pruefeBrennendeHaeuser(d, out) {
    const p = d.gruppe.position;
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar || haus.zustand !== "brennt" || haus.feuer <= 0) continue;
      const dist = Math.hypot(p.x - haus.position.x, p.z - haus.position.z);
      if (dist > GLUT_HAEUSER_DISTANZ + haus.halbmesser * 0.5) continue;
      if (p.y > haus.position.y + haus.hoehe + 6) continue;
      strahlen.fuelleVorrat(d.id, 0, GLUT_HAEUSER_RATE * dtAkt);
      brennen.saugeGlut(haus.id, dtAkt);   // um den Preis: das Hausfeuer wird schwächer
      out.quelle = "haeuser";
      return;
    }
  }

  let dtAkt = 0;

  /** Pro Simulationsschritt: Quellen für ALLE Drachen prüfen (gleiche
   *  Regeln für Spieler und KI). Gibt die Ergebnisse zurück
   *  (id -> {heilt, tanktGross, quelle}). */
  function aktualisiere(dt, drachen) {
    dtAkt = dt;
    zeit += dt;
    ergebnisse.clear();
    // Brunnen füllt langsam nach; Wasserstand sichtbar
    brunnenVorrat = Math.min(1, brunnenVorrat + BRUNNEN_NACHFUELLEN * dt);
    if (brunnenInfo.wasser) {
      brunnenInfo.wasser.position.y = 0.18 + brunnenVorrat * (brunnenInfo.wasserBasisY - 0.18);
      brunnenInfo.wasser.visible = brunnenVorrat > 0.02;
    }
    // Lavaspalte: Glutfunken + Lichtscheinen
    funkenAkk += dt;
    if (funkenAkk > 0.06) {
      funkenAkk = 0;
      const t = Math.random();
      const la = (Math.random() - 0.5) * 62;   // entlang des Hauptrisses
      // Punkt entlang der Risss-Längsachse (rift ist um lavaWinkel gedreht)
      partikel.feuer.spawn({
        x: lavaspalte.x + Math.cos(lavaWinkel) * la,
        y: lavaY + 0.3,
        z: lavaspalte.z - Math.sin(lavaWinkel) * la,
        vx: (Math.random() - 0.5) * 1.2, vy: 2.5 + Math.random() * 3, vz: (Math.random() - 0.5) * 1.2,
        groesse: 0.13, grow: 0, leben: 0.6 + Math.random() * 0.8,
        r: 1, g: 0.65, b: 0.2, r1: 0.8, g1: 0.18, b1: 0.03,
        deckkraft: 0.85, fadeStart: 0.25, ohneKollision: true,
      });
    }
    lavaschein.intensity = 2.2 + 0.7 * Math.sin(zeit * 7.3) + 0.5 * Math.sin(zeit * 13.1);
    lavafeld.aktualisiere(dt);

    for (const d of drachen) {
      if (!d.lebt || d.phase !== "flug") continue;
      const out = { heilt: false, tanktGross: false, quelle: null };
      if (d.art === "wasser") {
        pruefeSee(d, out);
        if (!out.tanktGross) pruefeHoehle(d, out);
        if (!out.tanktGross) pruefeBrunnen(d, out);
      } else {
        pruefeLavaspalte(d, out);
        if (!out.tanktGross) pruefeHoehle(d, out);
        if (!out.tanktGross) pruefeBrennendeHaeuser(d, out);
      }
      ergebnisse.set(d.id, out);
    }
    return ergebnisse;
  }

  function info() {
    return {
      see: { x: see.x, z: see.z, radius: see.radius },
      lavaspalte: {
        x: +lavaspalte.x.toFixed(1), z: +lavaspalte.z.toFixed(1),
        laenge: +(FELD.laengs * 2).toFixed(1), breite: +(FELD.quer * 2).toFixed(1), flaeche: Math.round(zone), y: +lavaY.toFixed(1),
      },
      brunnen: {
        x: +markt.x.toFixed(1), z: +markt.z.toFixed(1),
        vorrat: +brunnenVorrat.toFixed(3),
      },
      markt: { x: +markt.x.toFixed(1), z: +markt.z.toFixed(1) },
    };
  }

  function reset() { brunnenVorrat = 1; }

  return { aktualisiere, info, reset, feldAbstand, lavaspaltePos: lavaspalte, lavaWinkel, lavafeldGruppe: lavafeld.gruppe,
    konstanten: { QUELLE_GROSS_RATE, HEILUNG_RATE, BRUNNEN_RATE, GLUT_HAEUSER_RATE, NACHTANK_HOEHE },
    ergebnisse: () => ergebnisse,
  };
}