// katapult.js – Etappe 5a: Katapult der Feuerseite (Logik).
// Das Modell kommt aus katapult-modell.js (baueKatapult/baueFeuerball).
//
// Ablauf: Steht neben dem Nest der Feuerhöhle, Wurfrichtung zur Stadt.
// Zu Rundenbeginn geladen; nach einem Schuss lädt es KATAPULT_LADEZEIT s
// nach. Ein Feuerdrache, der < KATAPULT_NAHE (< 25 m) heranfliegt und
// < KATAPULT_HOEHE (< 30 m) über Grund ist, öffnet den Zielmodus:
// der Drache parkt (angreifbar, bewegt sich nicht), der Zielkreis wird
// mit Knüppel/WASD bewegt (~Ziel_GESCHWINDIGKEIT), „Spucken" feuert,
// Esc/❚❚/Knopf „Abbrechen" verlässt den Modus. Danach hebt der Drache
// per Tipp ab (Phase "nest" in drachen.js).
//
// Der Feuerball fliegt ~FEUERBALL_DAUER s in hohem Bogen mit Rauch-/
// Funkenschweif; der Einschlag zündet alle brennbaren Häuser im Radius
// (Stärke 0,8 in der Mitte, 0,4 zum Rand). Kein Drachenschaden.

import * as THREE from "three";
import { baueKatapult, baueFeuerball, baueSplitter } from "./katapult-modell.js";

const KATAPULT_LADEZEIT = 60;     // s Nachladen (Claude 10.12.: 90 → 60 → 45; abends nach Strahl-Angleichung wieder 60 – länger als Hin- + Rückflug ~35 s)
// Alex 14.12. abends: „Kann man einen geladenen Katapult vielleicht mit Wasser löschen? → Dampf“ und „Wenn der Katapult
// gelöscht ist, muss sich dieser wieder regenerieren“: Wasserstrahl auf das Katapult nimmt ihm Ladung (voller Strahl
// ≈ 1 Wirkmenge/s → eine volle Ladung ist nach rund 5 s Dauerstrahl gelöscht); danach lädt es normal wieder auf.
const KATAPULT_LOESCH_PRO_MENGE = 0.2;   // Ladung je Wirkmengeneinheit Wasser
const KATAPULT_TREFFER_RADIUS = 5;       // m um die Mitte des Katapults (KATAPULT_TREFFER_HOEHE über dem Boden)
const KATAPULT_TREFFER_HOEHE = 3;
const KATAPULT_RADIUS = 55;       // (08.12.: 30 → 45; Claude 10.12.: 55 ≈ 8 Häuser bei voller Stadt) m Brandradius
const KATAPULT_NAHE = 25;         // m: Drache kommt so nah heran -> Zielmodus
const KATAPULT_HOEHE = 30;        // m über Grund: darunter darf er anfliegen
const KATAPULT_REICHWEITE = 550;  // m maximale Zielentfernung
const ZIEL_GESCHWINDIGKEIT = 70;  // m/s Zielkreis-Bewegung (Knüppel/WASD)
const FEUERBALL_DAUER = 3;        // s Flugzeit im hohen Bogen
const FEUERBALL_HOEHE = 130;      // m Scheitel über der Start-Ziel-Linie
// Etappe 5g: Feuerball abfangen – ein Wasserdrache, der den Ball berührt,
// löscht ihn (große Dampfwolke, kein Einschlag) und stirbt selbst
const ZIELMODUS_MAX = 25;          // s: so lange darf ein Spieler den Zielmodus besetzen (Claude 12.12.)
const ABFANG_EXTRA = 2.0;         // m über der Drachen-Trefferkugel (Ball ~1,2 m)

export function erzeugeKatapult({ szene, hohen, stadt, brennen, partikel, hoehlen, verwaltung }) {
  // ---- Aufstellen: neben dem Nest der Feuerhöhle, ebener Boden
  const h = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen.feuer : null;
  const pos = new THREE.Vector3();
  let yawStadt = 0;
  if (h) {
    // Claude 20.12.: Die Nester liegen jetzt oben am Berg; das Katapult bleibt an seinem Platz im Tal (früherer Nestplatz)
    const anker = h.katapultAnker || h.nest;
    yawStadt = Math.atan2(-anker.x, -anker.z);            // Richtung Stadt
    // rechts neben das Nest (seitlich versetzt, nicht im Weg des Ausgangs)
    const vorwaerts = new THREE.Vector3(Math.sin(yawStadt), 0, Math.cos(yawStadt));
    const rechts = new THREE.Vector3(vorwaerts.z, 0, -vorwaerts.x);
    for (const abstand of [26, 34, 44]) {
      const k = anker.clone().addScaledVector(rechts, abstand);
      k.y = Math.max(hohen.hill(k.x, k.z), 0);
      // Ebener Boden prüfen (Sample-Quadrat ±5 m)
      let min = Infinity, max = -Infinity;
      for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5], [0, 0]]) {
        const hh = hohen.hill(k.x + dx, k.z + dz);
        min = Math.min(min, hh); max = Math.max(max, hh);
      }
      if (max - min < 2.5) { pos.copy(k); break; }
      pos.copy(k);
    }
  }

  const kat = baueKatapult();
  kat.gruppe.position.copy(pos);
  kat.gruppe.rotation.y = yawStadt;   // lokal +Z = Wurfrichtung (zur Stadt)
  szene.add(kat.gruppe);
  // Claude 20.12.2026: Der Brocken zerplatzt beim Aufschlag, glühende Fetzen fliegen zu den Häusern (nur Zeichnung)
  const splitter = baueSplitter((x, z) => Math.max(hohen.hill(x, z), 0));
  szene.add(splitter.gruppe);
  const dachPunkt = (haus, nass) => ({ x: haus.position.x, y: haus.position.y + (haus.hoehe || 6) * 0.8, z: haus.position.z, nass });

  // Zielkreis (Ring am Boden)
  let brandRadius = KATAPULT_RADIUS;   // änderbar über setze({radius}) – Abstimmung
  const kreisGeo = new THREE.RingGeometry(KATAPULT_RADIUS - 1.2, KATAPULT_RADIUS, 48);
  kreisGeo.rotateX(-Math.PI / 2);
  const kreis = new THREE.Mesh(kreisGeo, new THREE.MeshBasicMaterial({
    color: 0xff8830, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
  kreis.renderOrder = 11;
  kreis.name = "Zielkreis";
  kreis.visible = false;
  szene.add(kreis);

  // ---- Zustand
  let bereit = true;
  let ladung = 1;                   // 0..1
  let ladezeit = KATAPULT_LADEZEIT; // Testhilfe kann sie ändern
  let schuesse = 0;
  let ziel = new THREE.Vector3(0, 0, 0);   // aktueller Zielpunkt
  let benutzer = null;              // Drache im Zielmodus (Spieler oder KI)
  let zielSeit = 0;                 // s seit dem Öffnen des Zielmodus
  let abbrechenCb = null;           // (d) => void, wenn der Modus verlassen wird
  const fluege = [];                // fliegende Feuerbälle
  let armZeit = -1;                 // Arm-Animation (>= 0 = läuft)

  function setzeZielPos(x, z) {
    const y = Math.max(hohen.hill(x, z), 0);
    ziel.set(x, y, z);
  }
  setzeZielPos(0, 0);   // Standard: Stadtmitte

  /** Ball aus der Welt nehmen und seinen Grafikspeicher freigeben (blieb bis 24.12.2026 je Schuss liegen). */
  function loescheBall(ball) {
    szene.remove(ball.gruppe);
    ball.gruppe.traverse(o => { if (o.isMesh) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }

  // ---- Feuerball
  function feueren(x, z, schuetzeId) {
    if (!bereit || fluege.length > 0) return false;
    bereit = false;
    ladung = 0;
    schuesse++;
    kat.setzeBereit(false, 0);
    armZeit = 0;
    const von = kat.ballWeltPosition(new THREE.Vector3());
    const nach = new THREE.Vector3(x, Math.max(hohen.hill(x, z), 0) + 1.5, z);
    const ball = baueFeuerball(1.2, { schweif: true });
    ball.gruppe.position.copy(von);
    szene.add(ball.gruppe);
    // Etappe 5g: Schütze merken (der Feuerdrache, der das Katapult bediente) –
    // ihm zählt ein Abfang-Tod zu
    fluege.push({ t: 0, von, nach, ball, schuetze: schuetzeId !== undefined ? schuetzeId : null });
    return true;
  }

  /** Flugposition des Feuerballs zur Zeit t (0..1) – deterministisch,
   *  damit Clients die Bahn aus von/nach/t exakt nachrechnen können. */
  function feuerballPos(von, nach, t) {
    return {
      x: von.x + (nach.x - von.x) * t,
      y: von.y + (nach.y - von.y) * t + FEUERBALL_HOEHE * 4 * t * (1 - t),
      z: von.z + (nach.z - von.z) * t,
    };
  }

  /** Rauch-/Funkenschweif entlang des Wegs seit dem letzten Bild (Optik
   *  Claude 10.12.). gemeinsam genutzt von lokalem Flug und Netz-Darstellung. */
  function schweifPartikel(x, y, z, lt) {
    const lx = lt ? lt.x : x, ly = lt ? lt.y : y, lz = lt ? lt.z : z;
    for (let s = 0; s < 4; s++) {
      const a = Math.random();
      partikel.feuer.spawn({
        x: lx + (x - lx) * a + (Math.random() - 0.5) * 1.2, y: ly + (y - ly) * a + (Math.random() - 0.5) * 1.2,
        z: lz + (z - lz) * a + (Math.random() - 0.5) * 1.2,
        vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 3,
        // (Claude 20.12., Alex: „sollte man dahinter einzelne Flämmchen sehen?“ – nein: statt großer Kerzenflammen kleine
        //  Glutbrocken, die vom Lavabrocken abplatzen. Nur Größe und Farbe geändert; Zahl, Lebensdauer und die Folge der
        //  Zufallszahlen bleiben, damit die Runden Zug um Zug gleich ablaufen.)
        groesse: 0.12 + Math.random() * 0.18, grow: -0.1, leben: 0.35 + Math.random() * 0.3,
        r: 1, g: 0.62, b: 0.2, r1: 0.7, g1: 0.1, b1: 0.02, deckkraft: 0.95, fadeStart: 0.3, ohneKollision: true,
      });
    }
    for (let s = 0; s < 2; s++) {
      partikel.feuer.spawn({
        x, y, z, vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.3) * 10, vz: (Math.random() - 0.5) * 14,
        groesse: 0.13 + Math.random() * 0.15, grow: 0, leben: 0.5 + Math.random() * 0.5,
        r: 1, g: 0.9, b: 0.5, r1: 1, g1: 0.35, b1: 0.05, deckkraft: 1, fadeStart: 0.5, ohneKollision: true,
      });
    }
    for (let s = 0; s < 2; s++) {
      const a = Math.random();
      partikel.dampf.spawn({
        // (Rauch entsteht erst am Ende der Flamme – einige Bildschritte hinter dem Brocken –, nicht als dunkler Fleck mittendrin)
        x: lx + (x - lx) * (a - 6) + (Math.random() - 0.5) * 1.5, y: ly + (y - ly) * (a - 6), z: lz + (z - lz) * (a - 6) + (Math.random() - 0.5) * 1.5,
        vx: (Math.random() - 0.5) * 1.2, vy: 0.6 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.2,
        groesse: 1.5 + Math.random() * 1.1, grow: 2.8, leben: 2.2 + Math.random() * 1.2,
        r: 0.13, g: 0.11, b: 0.10, r1: 0.36, g1: 0.34, b1: 0.34, deckkraft: 0.62, fadeStart: 0.25, ohneKollision: true,
      });
    }
  }

  /** Etappe 5g: Wasserdrache berührt den Ball? Strecke je Schritt prüfen
   *  (Abstand Segment letzter→neuer Punkt ↔ Drachenmittelpunkt), damit der
   *  schnelle Ball nichts durchtunnelt. */
  function trefferAufDrachen(f, x0, y0, z0, x1, y1, z1) {
    const kugeln = verwaltung.kugeln();
    for (const k of kugeln) {
      if (k.art !== "wasser") continue;   // nur Wasserdrachen fangen ab
      if (k.pos.y < 1) continue;
      // Segment-Punkt-Abstand
      const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
      const la = ax * ax + ay * ay + az * az;
      let s = la > 0 ? ((k.pos.x - x0) * ax + (k.pos.y - y0) * ay + (k.pos.z - z0) * az) / la : 0;
      s = Math.max(0, Math.min(1, s));
      const cx = x0 + ax * s - k.pos.x, cy = y0 + ay * s - k.pos.y, cz = z0 + az * s - k.pos.z;
      const dist = Math.sqrt(cx * cx + cy * cy + cz * cz);
      if (dist < k.radius + 1.2 + ABFANG_EXTRA) return k;
    }
    return null;
  }

  /** Etappe 5g: Abfangen zeigen (große Dampfwolke aus vorhandenen
   *  Dampf-/Gischt-Partikeln). */
  function dampfWolke(p) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 9;
      partikel.dampf.spawn({
        x: p.x + (Math.random() - 0.5) * 3, y: p.y + (Math.random() - 0.5) * 3, z: p.z + (Math.random() - 0.5) * 3,
        vx: Math.cos(a) * sp, vy: 2 + Math.random() * 6, vz: Math.sin(a) * sp,
        groesse: 2.2 + Math.random() * 1.6, grow: 4.5, leben: 1.8 + Math.random() * 1.4,
        r: 0.9, g: 0.93, b: 0.96, r1: 0.75, g1: 0.78, b1: 0.82,
        deckkraft: 0.75, fadeStart: 0.25, ohneKollision: true,
      });
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 6 + Math.random() * 12;
      partikel.wasser.spawn({
        x: p.x, y: p.y, z: p.z,
        vx: Math.cos(a) * sp, vy: 4 + Math.random() * 9, vz: Math.sin(a) * sp,
        groesse: 0.3 + Math.random() * 0.4, grow: 0.2, leben: 0.5 + Math.random() * 0.6,
        r: 0.7, g: 0.85, b: 0.97, r1: 0.9, g1: 0.95, b1: 1,
        deckkraft: 0.6, fadeStart: 0.4, ohneKollision: true,
      });
    }
  }

  let abfangCb = null;   // Etappe 5g: ({pos, dracheId, schuetze}) => void
  function setzeAbfangCb(cb) { abfangCb = cb; }

  function abfangen(f, drache) {
    const p = f.ball.gruppe.position;
    dampfWolke(p);
    const pos = [p.x, p.y, p.z];
    loescheBall(f.ball);
    if (abfangCb) {
      try { abfangCb({ pos, dracheId: drache.id, schuetze: f.schuetze }); } catch { /* Anzeige darf nicht brechen */ }
    }
  }

  function einschlag(f) {
    // Große Funken-/Rauchwolke
    const p = f.nach;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 6 + Math.random() * 14;
      partikel.feuer.spawn({
        x: p.x, y: p.y + 1, z: p.z,
        vx: Math.cos(a) * sp, vy: 6 + Math.random() * 14, vz: Math.sin(a) * sp,
        groesse: 0.6 + Math.random() * 0.5, grow: 1.6, leben: 0.5 + Math.random() * 0.5,
        r: 1, g: 0.7, b: 0.3, r1: 0.7, g1: 0.15, b1: 0.03,
        deckkraft: 0.8, fadeStart: 0.3, ohneKollision: true,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      partikel.dampf.spawn({
        x: p.x + (Math.random() - 0.5) * 6, y: p.y + 1, z: p.z + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * 3, vy: 3 + Math.random() * 4, vz: Math.sin(a) * 3,
        groesse: 2 + Math.random() * 1.5, grow: 4, leben: 1.6 + Math.random() * 1.2,
        r: 0.3, g: 0.27, b: 0.25, r1: 0.15, g1: 0.14, b1: 0.13,
        deckkraft: 0.6, fadeStart: 0.3, ohneKollision: true,
      });
    }
    // Alle brennbaren Häuser im Radius: Feuer (Mitte 0,8, Rand 0,4)
    const ziele = [];                 // für die Zeichnung: wohin die Glutfetzen fliegen (ändert nichts an der Wirkung)
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar) continue;
      if (haus.zustand === "zerstoert") continue;
      const d = Math.hypot(haus.position.x - p.x, haus.position.z - p.z);
      if (d > brandRadius) continue;
      if (haus.zustand === "brennt") {
        brennen.setzeHaus(haus.id, { feuer: Math.min(1, haus.feuer + 0.3) });
        ziele.push(dachPunkt(haus, false));
        continue;
      }
      // Alex 11.12.: nasse Häuser fangen schwächer Feuer; der Einschlag trocknet sie stark
      const schutz = brennen.schutzFaktor ? brennen.schutzFaktor(haus) : 1;
      if (brennen.trockne) brennen.trockne(haus, 0.6);
      const staerke = (0.8 - 0.4 * (d / brandRadius)) * schutz;
      if (staerke >= 0.12) brennen.entzuende(haus, staerke, f.schuetze);
      ziele.push(dachPunkt(haus, staerke < 0.12));
    }
    splitter.starte(p, ziele);
    // Etappe 6b3: Server meldet den Einschlag als Ereignis ins Netz
    if (einschlagCb) { try { einschlagCb([p.x, p.y, p.z]); } catch { /* Anzeige darf nicht brechen */ } }
  }

  // ---- Löschen mit Wasser (14.12.)
  let geloeschtCb = null;   // (x, y, z) → kern.js legt dort ein Dampffeld an
  let geloeschtZahl = 0;    // wie oft ein schussbereites Katapult gelöscht wurde (Messung/Tests)
  /** Liegt der Punkt am Katapult? (für den Wasserstrahl – auch auf dem Mehrspieler-Client, dort nur für die Wolke) */
  function trifftKatapult(x, y, z) {
    const dx = x - pos.x, dy = y - (pos.y + KATAPULT_TREFFER_HOEHE), dz = z - pos.z;
    return dx * dx + dy * dy + dz * dz < KATAPULT_TREFFER_RADIUS * KATAPULT_TREFFER_RADIUS;
  }
  /** Wasser trifft das Katapult: Ladung sinkt; ein schussbereites ist dann nicht mehr bereit und lädt neu.
   *  Rückgabe: true, wenn es etwas zu löschen gab (dann dampft es). */
  function loesche(menge, x, y, z) {
    if (!(ladung > 0)) return false;
    const warBereit = bereit;
    ladung = Math.max(0, ladung - KATAPULT_LOESCH_PRO_MENGE * (menge || 0));
    if (warBereit && ladung < 1) {
      bereit = false; geloeschtZahl++;
      if (benutzer) verlasseZielmodus();   // wer gerade zielt, kann nicht mehr schießen
    }
    kat.setzeBereit(bereit, ladung);
    if (geloeschtCb) geloeschtCb(x, y, z);
    return true;
  }

  // ---- Zielmodus
  function zielmodusAktiv() { return !!benutzer; }

  /** Feuerdrache parkt am Katapult; Zielmodus für ihn (oder die KI). */
  function oeffneZielmodus(d) {
    if (benutzer || !bereit) return false;
    benutzer = d;
    zielSeit = 0;
    // Parken: Position fest, keine Physik (Phase "geparkt" in drachen.js)
    verwaltung.parkiere(d, pos);
    kreis.visible = true;
    setzeZielPos(0, 0);
    return true;
  }

  function verlasseZielmodus() {
    if (!benutzer) return;
    const d = benutzer;
    benutzer = null;
    kreis.visible = false;
    // Der Drache BLEIBT geparkt – er hebt per Tipp (bzw. KI selbst) ab
    if (abbrechenCb) abbrechenCb(d);
  }

  /** Zielkreis mit Eingabe bewegen (nicken/vorne+, kurve/links+). */
  function bewegeZiel(eingabe, dt) {
    if (!benutzer) return;
    // Vorwärts = vom Katapult weg (Richtung Katapult -> Ziel; am Anfang
    // Katapult -> Stadt). Sonst pendelt der Kreis am Stadtzentrum.
    const vorwaerts = new THREE.Vector3(ziel.x - pos.x, 0, ziel.z - pos.z);
    if (vorwaerts.lengthSq() < 4) vorwaerts.set(-pos.x, 0, -pos.z);
    vorwaerts.normalize();   // IMMER normalisieren
    const rechts = new THREE.Vector3(vorwaerts.z, 0, -vorwaerts.x);
    let vx = 0, vz = 0;
    const v = (eingabe && (eingabe.nickenRoh ?? eingabe.nicken)) || 0;
    const k = (eingabe && eingabe.kurve) || 0;
    vx += vorwaerts.x * v + rechts.x * k;
    vz += vorwaerts.z * v + rechts.z * k;
    const len = Math.hypot(vx, vz);
    if (len < 0.05) return;
    vx = vx / len * ZIEL_GESCHWINDIGKEIT * dt;
    vz = vz / len * ZIEL_GESCHWINDIGKEIT * dt;
    let nx = ziel.x + vx, nz = ziel.z + vz;
    // Reichweite ab Katapult ~550 m
    const dist = Math.hypot(nx - pos.x, nz - pos.z);
    if (dist > KATAPULT_REICHWEITE) {
      nx = pos.x + (nx - pos.x) / dist * KATAPULT_REICHWEITE;
      nz = pos.z + (nz - pos.z) / dist * KATAPULT_REICHWEITE;
    }
    setzeZielPos(nx, nz);
  }

  // ---- Schritt
  function aktualisiere(dt) {
    splitter.aktualisiere(dt);
    // Benutzer verschwunden (abgeschossen/entfernt)? -> Modus schließen
    // Claude 11.12.: auch „flug“ schließt – sonst blieb am Server nach dem
    // Abheben ohne Schuss der Zielmodus offen (Spucken im Flug hätte gefeuert)
    pruefeBenutzer();
    zielmodusFrist(dt);
    // Nachladen
    if (!bereit) {
      ladung = Math.min(1, ladung + dt / ladezeit);
      if (ladung >= 1) { bereit = true; kat.setzeBereit(true, 1); }
      else kat.setzeBereit(false, ladung);
    }
    bewegeArm(dt);
    // Feuerbälle
    for (let i = fluege.length - 1; i >= 0; i--) {
      const f = fluege[i];
      f.t += dt / FEUERBALL_DAUER;
      const t = Math.min(1, f.t);
      const x = f.von.x + (f.nach.x - f.von.x) * t;
      const z = f.von.z + (f.nach.z - f.von.z) * t;
      const y = f.von.y + (f.nach.y - f.von.y) * t + FEUERBALL_HOEHE * 4 * t * (1 - t);
      f.ball.gruppe.position.set(x, y, z);
      f.ball.aktualisiere(dt);
      // Etappe 5g: Wasserdrache fängt den Ball ab (Strecke letzter→neuer Punkt)
      const x0 = f.letzt ? f.letzt.x : f.von.x, y0 = f.letzt ? f.letzt.y : f.von.y,
            z0 = f.letzt ? f.letzt.z : f.von.z;
      const treffer = trefferAufDrachen(f, x0, y0, z0, x, y, z);
      if (treffer) {
        abfangen(f, verwaltung.finde(treffer.id) || treffer);
        fluege.splice(i, 1);
        continue;
      }
      // Rauch-/Funkenschweif (Optik Claude 10.12.): Flammen und Funken entlang des Wegs seit dem letzten Bild,
      // dunkler Rauch, der kurz in der Luft stehen bleibt (der Flammenschweif selbst hängt am Ball)
      schweifPartikel(x, y, z, f.letzt);
      f.letzt = { x, y, z };
      if (f.t >= 1) {
        loescheBall(f.ball);
        einschlag(f);
        fluege.splice(i, 1);
      }
    }
    fuehreKreis();
  }
  /** Zielkreis mitführen (Höhe am Boden) */
  function fuehreKreis() { if (kreis.visible) kreis.position.set(ziel.x, Math.max(hohen.hill(ziel.x, ziel.z), 0) + 0.8, ziel.z); }
  /** Benutzer verschwunden (abgeschossen/entfernt/abgehoben)? -> Modus schließen */
  function pruefeBenutzer() { if (benutzer && (!benutzer.lebt || benutzer.phase !== "geparkt")) { benutzer = null; kreis.visible = false; } }
  /** Arm-Animation: 0 -> 1 in ~0,4 s, dann langsam zurück */
  function bewegeArm(dt) {
    if (armZeit < 0) return;
    armZeit += dt;
    if (armZeit < 0.4) kat.setzeArm(armZeit / 0.4);
    else if (armZeit < 2.4) kat.setzeArm(1 - (armZeit - 0.4) / 2);
    else { kat.setzeArm(0); armZeit = -1; }
  }

  // Claude 11.12.: mit y – die Zielkamera (main.js) rechnet zi.y + 95; ohne y
  // wurde die Kamera NaN und blieb es auch nach dem Abheben
  function holeZiel() { return { x: ziel.x, y: ziel.y, z: ziel.z }; }

  // ---- Etappe 6b3: Netz-Übernahme (Mehrspieler-Client)
  // Der Server meldet fliegende Feuerbälle (von/nach/t) im Zustand; der
  // Client zeichnet sie mit DERSELBEN Optik (BaueFeuerball + Schweif) und
  // rechnet die Bahn mit feuerballPos nach (t läuft lokal mit, damit der
  // Flug auch zwischen Zuständen glatt bleibt). Der Einschlag kommt als
  // Ereignis und zeichnet nur Funken/Rauch (Häuser entscheidet der Server).
  let einschlagCb = null;             // (pos:[x,y,z]) => void – Server: Ereignis
  const netzBaelle = new Map();       // Schuss-Id -> {ball, von, nach, t, zeitT, lt}

  function setzeEinschlagCb(cb) { einschlagCb = cb; }

  function fluegeInfo() {
    return fluege.map(f => ({
      i: schuesse,
      v: [+f.von.x.toFixed(1), +f.von.y.toFixed(1), +f.von.z.toFixed(1)],
      n: [+f.nach.x.toFixed(1), +f.nach.y.toFixed(1), +f.nach.z.toFixed(1)],
      t: +Math.min(1, f.t).toFixed(3),
    }));
  }

  /** Server-Zustand übernehmen: Bälle anlegen/entfernen, Bahndaten merken. */
  function uebernehmeNetz(fb, stand) {
    const da = Array.isArray(fb) ? fb : [];
    // Claude 24.12.: Ladung vom Server – das Modell zeigte im Mehrspieler immer den glühenden Brocken; ist sie weg (Schuss, Wasser), endet auch das Zielen
    if (stand) {
      bereit = !!stand.b; ladung = typeof stand.l === "number" ? stand.l : bereit ? 1 : 0; kat.setzeBereit(bereit, ladung);
      if (!bereit && benutzer) verlasseZielmodus();
    }
    for (const id of [...netzBaelle.keys()]) {
      if (!da.some(f => f.i === id)) {
        const e = netzBaelle.get(id);
        loescheBall(e.ball);
        netzBaelle.delete(id);
      }
    }
    for (const f of da) {
      let e = netzBaelle.get(f.i);
      if (!e) {
        const ball = baueFeuerball(1.2, { schweif: true });
        ball.gruppe.position.fromArray(f.v);
        szene.add(ball.gruppe);
        e = { ball, von: { x: f.v[0], y: f.v[1], z: f.v[2] },
          nach: { x: f.n[0], y: f.n[1], z: f.n[2] }, t: 0, zeitT: f.t, lt: null };
        netzBaelle.set(f.i, e); armZeit = 0;      // der Wurfarm schlägt auch hier aus
      }
      e.von = { x: f.v[0], y: f.v[1], z: f.v[2] };
      e.nach = { x: f.n[0], y: f.n[1], z: f.n[2] };
      if (typeof f.t === "number") e.zeitT = Math.min(1, f.t);
    }
  }

  /** Netz-Client-Schritt: Bälle weiterlaufen lassen + Schweif zeichnen. */
  /** Claude 12.12.: ein Spieler darf das geladene Katapult nicht beliebig lange besetzen (die anderen kamen
   *  nicht mehr dran) – nach ZIELMODUS_MAX hebt er von selbst wieder ab. Läuft am Server und am Client. */
  function zielmodusFrist(dt) {
    if (!benutzer || benutzer.steuerung === "ki") return;
    zielSeit += dt;
    if (zielSeit < ZIELMODUS_MAX) return;
    const d = benutzer;
    verlasseZielmodus();
    d.abhebenZeit = 0;                // drachen.js hebt ihn im nächsten Schritt vom Platz ab
  }

  function aktualisiereNetz(dt) {
    pruefeBenutzer(); zielmodusFrist(dt); bewegeArm(dt); fuehreKreis();
    splitter.aktualisiere(dt);
    for (const e of netzBaelle.values()) {
      // t folgt dem Server, läuft aber lokal mit (gleichmäßig, keine Sprünge)
      if (e.zeitT > e.t) e.t = Math.min(e.zeitT, e.t + dt / FEUERBALL_DAUER);
      const p = feuerballPos(e.von, e.nach, Math.min(1, e.t));
      e.ball.gruppe.position.set(p.x, p.y, p.z);
      e.ball.aktualisiere(dt);
      schweifPartikel(p.x, p.y, p.z, e.lt);
      e.lt = p;
    }
  }

  /** Einschlag des Servers zeigen (Funken/Rauch, kein Häuser-Schaden). */
  function einschlagNetz(pos) {
    if (!Array.isArray(pos) || pos.length !== 3) return;
    const p = { x: pos[0], y: pos[1], z: pos[2] };
    // Glutfetzen zu den Häusern im Brandradius (der Brand selbst kommt mit dem Zustand vom Server)
    splitter.starte(p, stadt.haeuser.filter(h => h.brennbar && h.zustand !== "zerstoert" &&
      Math.hypot(h.position.x - p.x, h.position.z - p.z) <= brandRadius).map(h => dachPunkt(h, false)));
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 6 + Math.random() * 14;
      partikel.feuer.spawn({
        x: p.x, y: p.y + 1, z: p.z,
        vx: Math.cos(a) * sp, vy: 6 + Math.random() * 14, vz: Math.sin(a) * sp,
        groesse: 0.6 + Math.random() * 0.5, grow: 1.6, leben: 0.5 + Math.random() * 0.5,
        r: 1, g: 0.7, b: 0.3, r1: 0.7, g1: 0.15, b1: 0.03,
        deckkraft: 0.8, fadeStart: 0.3, ohneKollision: true,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      partikel.dampf.spawn({
        x: p.x + (Math.random() - 0.5) * 6, y: p.y + 1, z: p.z + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * 3, vy: 3 + Math.random() * 4, vz: Math.sin(a) * 3,
        groesse: 2 + Math.random() * 1.5, grow: 4, leben: 1.6 + Math.random() * 1.2,
        r: 0.3, g: 0.27, b: 0.25, r1: 0.15, g1: 0.14, b1: 0.13,
        deckkraft: 0.6, fadeStart: 0.3, ohneKollision: true,
      });
    }
    // Ball ist am Ziel: lokale Darstellung entfernen
    for (const id of [...netzBaelle.keys()]) {
      const e = netzBaelle.get(id);
      loescheBall(e.ball);
      netzBaelle.delete(id);
    }
  }

  /** Etappe 5g: Server meldet ABGEFANGENEN Ball (Dampfwolke statt
   *  Einschlag, kein Häuser-Schaden). */
  function abfangNetz(pos) {
    if (Array.isArray(pos)) dampfWolke({ x: pos[0], y: pos[1], z: pos[2] });
    for (const id of [...netzBaelle.keys()]) {
      const e = netzBaelle.get(id);
      loescheBall(e.ball);
      netzBaelle.delete(id);
    }
  }

  /** Film zur Runde (film.js): Zeitsprung – keine Bälle mehr in der Luft */
  function schnitt() { for (const f of fluege) loescheBall(f.ball); fluege.length = 0; for (const e of netzBaelle.values()) loescheBall(e.ball); netzBaelle.clear(); }
  function reset() {
    bereit = true; ladung = 1; schuesse = 0; geloeschtZahl = 0;
    ladezeit = KATAPULT_LADEZEIT;
    kat.setzeBereit(true, 1);
    if (benutzer) { const d = benutzer; benutzer = null; kreis.visible = false;
      if (d.lebt && d.phase === "geparkt") verwaltung.abhebenHier(d); }
    for (const f of fluege) loescheBall(f.ball);
    fluege.length = 0;
    for (const e of netzBaelle.values()) loescheBall(e.ball);
    netzBaelle.clear();
  }

  return {
    aktualisiere, feueren, oeffneZielmodus, verlasseZielmodus, bewegeZiel,
    zielmodusAktiv, holeZiel, reset,
    // Etappe 6b3: Netz (Server: Ereignisse; Client: Übernahme)
    setzeEinschlagCb, setzeAbfangCb, fluegeInfo, uebernehmeNetz, schnitt, aktualisiereNetz, einschlagNetz,
    dampfWolke,
    trifftKatapult, loesche, setzeGeloeschtCb: (fn) => { geloeschtCb = fn; }, geloeschtZahl: () => geloeschtZahl,
    netzFeuerballAnzahl: () => netzBaelle.size,
    abfangNetz,
    info: () => ({
      bereit, ladung: +ladung.toFixed(3), schuesse,
      x: +pos.x.toFixed(1), z: +pos.z.toFixed(1), y: +pos.y.toFixed(1),
      radius: brandRadius, ladezeit, ladezeitAktuell: ladezeit,
      ziel: holeZiel(), benutzer: benutzer ? benutzer.id : null,
      // Etappe 6b3: fliegende Feuerbälle (Netz-Übertragung)
      fb: netzBaelle.size ? [...netzBaelle].map(([i, e]) => ({ i, v: [e.von.x, e.von.y, e.von.z], n: [e.nach.x, e.nach.y, e.nach.z], t: e.t })) : fluegeInfo(),
    }),
    setze: ({ radius, ladezeit: lz, bereit: b } = {}) => {
      if (typeof lz === "number" && lz > 0) ladezeit = lz;
      if (typeof radius === "number" && radius > 5) {
        // Brandradius (Abstimmung über viele Runden, Claude 07.12.) – Zielkreis wächst mit
        brandRadius = radius;
        kreis.scale.setScalar(radius / KATAPULT_RADIUS);
      }
      if (typeof b === "boolean") {
        bereit = b; ladung = b ? 1 : 0;
        kat.setzeBereit(b, b ? 1 : 0);
      }
    },
    konstanten: { KATAPULT_LADEZEIT, KATAPULT_RADIUS, KATAPULT_NAHE,
      KATAPULT_HOEHE, KATAPULT_REICHWEITE, ZIEL_GESCHWINDIGKEIT, FEUERBALL_DAUER,
      FEUERBALL_HOEHE },
  };
}