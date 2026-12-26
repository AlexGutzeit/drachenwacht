// tornado.js – Etappe 5b: Wasser- und Feuertornado (Logik).
//
// Aufladen: Kreisen mindestens die Hälfte der LEBENDEN Drachen eines Teams
// (aufgerundet) über der eigenen großen Quelle (Wasser: See, Feuer:
// Lavaspalte, Höhe bis ~40 m), alle im selben Drehsinn (Kursänderung
// ≥ 25°/s gemittelt) → Ladung 0→1 in ~10 s. Störung (kreisender Drache
// getroffen oder verlassen) → −15 % und 1 s Stockung; Bedingung nicht
// erfüllt → −5 %/s. Bei 100 % entsteht der Tornado (Kraft 1) und zieht in
// gerader Linie Quelle → Marktplatz → weiter (Quelle→Markt ~35 s).
//
// Kraft 0..1: sinkt von selbst (0,02/s), eigener Strahl erhöht, gegnerischer
// senkt (nach Wirkmenge) und lenkt ihn seitlich ab (Zugrichtung dreht langsam
// zurück zum Markt, bis er ihn passiert hat). Mindestlebensdauer 15 s,
// Höchstdauer 180 s, dazwischen Zerfall bei Kraft 0.
// Wirkung im Wirkradius: Wasser löscht Häuser, Feuer zündet sie an;
// feindliche Drachen darin nehmen 24 G/s × Kraft (DRACHE_SCHADEN_RATE), bis zur gezeichneten Spitze, in der Wolke die Hälfte.
//
// Aussehen: tornado-modell.js (nur benutzt).
//
// Schnittstelle:
//   erzeugeTornadoSystem({szene, hohen, stadt, feuer, partikel, strahlen,
//                          verwaltung, brennen}) → {aktualisiere, reset,
//                          tornados, ladung, erzeuge, setzeKraft, kreist,
//                          konstanten}

import * as THREE from "three";
import { baueTornado, bereiteTornadoVor, loescheTornadolicht } from "./tornado-modell.js";
import { tornadoNeigung } from "./strahl-werte.js";
import { KNALL_NAEHE, NACHSCHLAG, WELLE_DAUER, wellenRadius, wellenTempo, stossTempo, SURF_ENDE, SURF_FANG, SURF_NAH, REISS_AB } from "./druckwelle.js";

// ---- Konstanten (Regeln von Alex, bestätigt; Tabelle in NOTIZEN.md)
const LADE_DAUER = 10;             // s von 0 auf 100 % (mit der Mindestzahl Kreisender)
const LADE_BONUS_JE = 2;           // s schneller je zusätzlichem Kreisenden (Alex 12.12.: Teamspiel lohnt sich)
const LADE_DAUER_MIN = 6;          // s: schneller geht es nicht
const ABKLINGZEIT = 30;            // s nach dem Zerfall ohne Laden (Alex 12.12.: sonst kreisen alle nur noch am See)
const LADE_SINKEN = 0.05;          // Ladung/s ohne gültige Bedingung
const STOER_VERLUST = 0.15;        // Ladung bei Störung
const STOER_STOCKUNG = 1;          // s Stockung danach
// Etappe 5d: kurze Lücken der Kreis-Erkennung (< 2 s, z. B. Anflug/Manöver)
// zählen nicht als Störung – sonst „verlässt“ ein Kreisender dauernd und
// die Ladung kommt nie auf 100 % (Messung 5d)
const STOER_GNADZEIT = 1.5;
const KREIS_MIN_GRAD = 25;         // °/s Kursänderung = „kreist“ (gemittelt)
const KREIS_FENSTER = 2;           // s Mittelung der Kursänderung
const KREIS_HOEHE_MAX = 40;        // m über Gelände/Wasser (Bereich wie Heilbereich)
const QUELLE_REICHweite = 1.3;     // Faktor auf See-Radius (Heilbereich ist 1,05)
const TEMPO = 1;                   // Zug = Richtung Quelle→Markt, Zeit s. UNTER
const QUELLE_MARKT_ZEIT = 35;      // s für den Weg Quelle → Markt (30–40)
const KRAFT_SINKEN = 0.02;         // Kraft/s von selbst (in der Stadt)
// Claude 10.12. (Alex: „Der Tornado muss eine gute Option sein“): auf dem Weg zur Stadt kaum Kraftverlust, damit er
// stark ankommt; hat er die Stadt hinter sich, fällt er schnell in sich zusammen.
const KRAFT_SINKEN_ANFLUG = 0.004;  // Kraft/s vor der Stadt
const KRAFT_SINKEN_DANACH = 0.06;   // Kraft/s, nachdem er die Stadt wieder verlassen hat
const STADT_RADIUS_TORNADO = 160;   // m um den Markt (Mauer 145 m + Rand)
const SOG = 1.8;                    // × Radius: Häuser bis dahin werden (abnehmend) erfasst – sonst streift er auf der
                                    // Hauptgasse zum Markt kaum Häuser (Messung 10.12.: nur 5 im ganzen Weg)
const KRAFT_PRO_MENGE = 0.08;      // Kraft je Wirkmengeneinheit Strahl (±). Claude 12.12.: 0,35 → 0,08 – seit die echte Wirkmenge
                                   // zählt (voller Strahl ≈ 1/s), braucht EIN Gegner ~12 s Dauerstrahl für einen vollen Tornado
const KRAFT_MAX = 1;
// Claude 14.12. (Alex: „Was passiert, wenn Feuer- auf Wassertornado trifft? Extremer Wasserdampf und gegenseitig
// schwächen. Wasserdampf schädigt die Feuerdrachen als kleiner Nachteil für Feuer“): bis dahin zogen die beiden
// einfach durcheinander hindurch. Beide brauchen gleich lang bis zum Markt – starten sie etwa gleichzeitig, treffen
// sie sich dort.
const TREFF_REICHWEITE_FAKTOR = 1.6;   // × Summe der Boden-Radien: so nah müssen sich die Achsen kommen …
const TREFF_REICHWEITE_MIN = 30;       // … mindestens aber so viele Meter
const TREFF_SCHWAECHUNG = 0.14;        // Kraft/s in der Mitte der Begegnung (am Rand 40 % davon) × Kraft des jeweils ANDEREN
const LEBEN_MIN = 15;              // s: bleibt auch bei Kraft 0 klein
const LEBEN_MAX = 180;             // s: Zerfall danach immer
const LENKUNG_PRO_MENGE = 1.2;     // m Seitverschub je Wirkmengeneinheit
const LENKUNG_MAX = 6;             // m maximaler Seitversatz
const LENKUNG_WINKEL = 0.35;       // rad max. Abweichung der Zugrichtung
const LENKUNG_ZURUECK = 0.12;      // Versatz-Abklingen pro Sekunde
const NAESSE_TORNADO = 3;           // Nässe/s × Kraft (Alex 11.12.: Wassertornado macht heile Häuser sofort nass)
const TROCKNEN_TORNADO = 1.5;       // Nässe/s × Kraft, die ein Feuertornado wegtrocknet
const WASSER_LOESCH_RATE = 2.5;    // Feuerstärke/s × Kraft (Claude 10.12.: 0,5 → 2,5 – Löschen muss auf 0, Zünden nur über 0,12)
const FEUER_ZUEND_RATE = WASSER_LOESCH_RATE;   // Feuerstärke/s × Kraft (heile Häuser). Alex 22.12.: Basiswerte beider Seiten gleich (vorher 1,0)
// Alex 23.12.2026: „Gefühlt nimmt man im Tornado des Gegenteams viel zu wenig Schaden. Da kann ich dran rumfliegen und es passiert kaum was“ – 8 → 24, und die Wirkung
// folgt der sichtbaren Form: bis ganz nach oben (gezeichnet 2,1 × so hoch wie `hoehe()`), oben in der breiten Wolke halb so stark. Vorher war über 75 m gar nichts.
const DRACHE_SCHADEN_RATE = 24;    // Gesundheit/s × Kraft (feindliche Drachen)
const BILD_HOEHE = 2.1;            // wie tornadobild.js (uH)
const WOLKE_WIRKUNG = 0.5;         // Schaden in der Wolke gegenüber dem Rüssel
const SAUM_MIN = 14;               // m: so weit reicht der Schaden mindestens über den Rand hinaus (abnehmend)

// ---- Etappe 5g: Tornado bewegt Drachen (Alex 10.12.: „Hört sich super an“)
const AUFZUG_MAX = 15;        // m/s Steigen im EIGENEN Tornado (Aufzug)
const AUFZUG_SPEITZE = 3;     // m: lifting endet knapp ÜBER der Spitze
const WIRBEL_ZIEHUNG = 9;     // m/s Sog seitlich zur Achse (gegnerischer Tornado)
const WIRBEL_UMLAUF = 3.5;    // s pro Umdrehung um die Achse (3–4 s)
const WIRBEL_SCHLEUDERN = 3;  // s im Wirbel, dann tangential hinaus
const WIRBEL_SCHLEUDER_TEMP = 32;  // m/s Schleuder-Tempo
const WIRBEL_MIN_AB = 5;      // m: Sog stoppt nahe der Achse
const MAX_HOEHE_SPIEGEL = 200;     // Spiegel von flug.js MAX_HOEHE (nicht exportiert)

export function erzeugeTornadoSystem({ szene, hohen, stadt, feuer, partikel,
  strahlen, verwaltung, brennen }) {
  const see = hohen.see;
  const markt = stadt.markt;
  let lavaspaltePos = null;   // kommt per setzeLavaspalte (quellen.js)
  let feldAbstandFn = null;   // elliptischer Abstand zur Lavaspalte (1 = Rand)
  const _p = new THREE.Vector3();

  // ---- Zustand
  const team = {   // je Team: {ladung, stockungBis, storer, letzteLadung}
    // auflader: wer beim Aufladen mitgekreist ist (Claude 11.12., Alex: „sollen extra belohnt werden“)
    // rufBis/rufSperreBis: Tornado-Ruf eines Menschen (Claude 13.12., Alex: „Den Tornado-Ruf finde ich eine gute Idee“)
    wasser: { ladung: 0, stockungBis: -1, storer: null, letzte: 0, gesehen: new Map(), auflader: new Set(), bereitAb: 0, rufBis: -1, rufSperreBis: -1 },
    feuer: { ladung: 0, stockungBis: -1, storer: null, letzte: 0, gesehen: new Map(), auflader: new Set(), bereitAb: 0, rufBis: -1, rufSperreBis: -1 },
  };
  const RUF_DAUER = 25;     // s: so lange gilt ein Ruf („ich will einen Tornado“) – die KI-Gefährten fliegen zur Quelle
  const RUF_ABSTAND = 40;   // s: frühestens so lange nach einem Ruf der nächste (je Team)
  const aktive = new Map();   // art -> Tornado (je Team höchstens einer)
  bereiteTornadoVor(szene);
  let zeit = 0;
  // Etappe 5d: Statistik seit Rundenbeginn (tornadoStatistik in test.js)
  const statistik = {
    entstanden: { wasser: 0, feuer: 0 },
    ladungMax: { wasser: 0, feuer: 0 },
    abbrueche: {},   // grund -> anzahl (verlassen / getroffen)
    treffen: 0,      // Sekunden, in denen sich Wasser- und Feuertornado berührt haben
    treffenZahl: 0,  // Zahl der Begegnungen
    wellen: 0,       // Druckwellen
    surfer: 0,       // Ritte auf der Druckwelle
  };
  let treffenCb = null;        // (x, y, z, radius) → kern.js legt dort das Dampffeld an
  let treffenLief = false, treffenDampfAkk = 0;
  /** Begegnen sich die beiden Tornados gerade? → { x, z, reich, naehe 0..1, boden } oder null */
  function begegnung() {
    const tw = aktive.get("wasser"), tf = aktive.get("feuer");
    if (!tw || !tf) return null;
    const d = Math.hypot(tw.x - tf.x, tw.z - tf.z);
    const reich = Math.max(TREFF_REICHWEITE_MIN, (tw.modell.radiusBoden() + tf.modell.radiusBoden()) * TREFF_REICHWEITE_FAKTOR);
    if (d >= reich) return null;
    const x = (tw.x + tf.x) / 2, z = (tw.z + tf.z) / 2;
    return { tw, tf, x, z, reich, naehe: 1 - d / reich, boden: Math.max(hohen.hill(x, z), 0) };
  }
  /** Sichtbarer Dampf der Begegnung (auch auf Mehrspieler-Clients): dichte Wolken zwischen den beiden */
  function treffenDampf(b, dt) {
    if (!partikel || !partikel.dampf || partikel.prallBild) return;      // im Browser zeichnet tornadoprall.js den ganzen Zusammenprall
    treffenDampfAkk += dt * (10 + 22 * b.naehe);
    while (treffenDampfAkk >= 1) {
      treffenDampfAkk -= 1;
      const a = Math.random() * Math.PI * 2, r = Math.random() * b.reich * 0.55;
      partikel.dampf.spawn({
        x: b.x + Math.cos(a) * r, y: b.boden + 1 + Math.random() * 26, z: b.z + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 5, vy: 3 + Math.random() * 5, vz: (Math.random() - 0.5) * 5,
        groesse: 5 + Math.random() * 5, grow: 5, leben: 2.6 + Math.random() * 2,
        r: 0.96, g: 0.97, b: 0.99, r1: 0.8, g1: 0.82, b1: 0.86,
        deckkraft: 0.55, fadeStart: 0.3, ohneKollision: true,
      });
    }
  }
  /** Tornado gegen Tornado (nur im rechnenden Kern): beide verlieren Kraft, dazwischen entsteht ein großes Dampffeld. */
  function treffenDerTornados(dt) {
    const b = begegnung();
    if (!b) { treffenLief = false; return; }
    if (!treffenLief) { treffenLief = true; statistik.treffenZahl++; }
    statistik.treffen += dt;
    // Jeder schwächt den anderen nach SEINER eigenen Kraft: zwei frische Tornados verlieren gleich viel, ein fast
    // erloschener Rest kann einem frischen aber kaum noch etwas anhaben. (Der Feuertornado zieht nach der Stadt Richtung
    // See weiter und läuft dort oft dem frischen Wassertornado entgegen – „beide gleich viel“ träfe dann fast nur Wasser.)
    const verlust = TREFF_SCHWAECHUNG * (0.4 + 0.6 * b.naehe) * dt;
    const kw = b.tw.kraft, kf = b.tf.kraft;
    b.tw.kraft = Math.max(0, kw - verlust * kf);
    b.tf.kraft = Math.max(0, kf - verlust * kw);
    if (treffenCb) treffenCb(b.x, b.boden + 14, b.z, b.reich);
    treffenDampf(b, dt);
  }

  // ---- Druckwelle (Claude 25.12., druckwelle.js): beim Aufprall und beim letzten Schlag. Läuft im rechnenden Kern UND beim Mehrspieler-Client (der rechnet den eigenen Drachen selbst).
  const wellen = []; let wellenNr = 0, geknallt = false, seitTreffen = 99, zahlVorher = 0, letzteOrte = [], abstandVorher = 1e9, stossCb = null, reissCb = null, gebunden = null;
  function loeseWelleAus(x, z, wucht) { wellen.push({ id: ++wellenNr, x, y: Math.max(hohen.hill(x, z), 0), z, wucht, alt: 0, getroffen: new Set(), surfer: new Set(), fang: new Map(), mit: new Map() }); statistik.wellen++; }
  /** hält den Drachen auf dem Kamm der Front (gut 4 m davor); false = er reitet nicht (mehr) */
  function surfe(d, w, front) {
    if (gebunden && gebunden(d)) return false;      // gepackt, packend oder trudelnd reitet niemand
    const p = d.flug.gruppePos, dx = p.x - w.x, dz = p.z - w.z, flach = Math.hypot(dx, dz), ab = Math.hypot(flach, p.y - w.y - 12); if (flach < ab * 0.5 || flach < 8) return false;
    return d.flug.surfe(dx / flach, dz / flach, Math.min(150, wellenTempo(w.alt, w.wucht) * ab / flach + (front + 4 - ab) * 3));
  }
  function druckwellen(dt, nurBild = false) {
    const b = begegnung();
    if (b) { if (seitTreffen > 4) geknallt = false; seitTreffen = 0; if (!geknallt && b.naehe > KNALL_NAEHE) { geknallt = true; loeseWelleAus(b.x, b.z, 1); } } else seitTreffen += dt;
    // Bricht einer während des Ringens oder kurz danach zusammen: letzter Schlag dort, wo er stand (er schrumpft vorher und gilt dann schon als getrennt)
    if (geknallt && zahlVorher === 2 && aktive.size === 1 && seitTreffen < 8 && abstandVorher < 75) { const bleibt = [...aktive.keys()][0], weg = letzteOrte.find(o => o.art !== bleibt); if (weg) loeseWelleAus(weg.x, weg.z, NACHSCHLAG); }
    zahlVorher = aktive.size; if (zahlVorher === 2) { letzteOrte = [...aktive.values()].map(t => ({ art: t.art, x: t.x, z: t.z })); abstandVorher = Math.hypot(letzteOrte[0].x - letzteOrte[1].x, letzteOrte[0].z - letzteOrte[1].z); }
    for (let i = wellen.length - 1; i >= 0; i--) {
      const w = wellen[i]; w.alt += dt; if (w.alt > WELLE_DAUER) { wellen.splice(i, 1); continue; }
      const front = wellenRadius(w.alt, w.wucht); if (nurBild) continue;      // im Film stößt sie niemanden mehr weg
      // Surfen (Alex 25.12.): Wer beim Eintreffen ungefähr vom Aufprall wegfliegt, reitet auf der Front mit – bis er wegdreht, anstößt oder sie ausläuft (flug.js surfe)
      for (const d of w.surfer) if (!d.lebt || d.unverwundbar || d.phase !== "flug" || w.alt > SURF_ENDE || !surfe(d, w, front)) w.surfer.delete(d);
      // … oder wer sich gleich nach dem Treffer in ihre Laufrichtung dreht (Alex: „Nur wenn ich mich rein drehe und mit fliege, reite ich“). Wer das nicht tut, wird nur weggedrückt und fliegt danach weiter.
      for (const [d, bis] of w.fang) { if (!d.lebt || d.unverwundbar || d.phase !== "flug" || w.alt > bis || w.alt > SURF_ENDE - 0.5 || front - Math.hypot(d.flug.gruppePos.x - w.x, d.flug.gruppePos.y - w.y - 12, d.flug.gruppePos.z - w.z) > SURF_NAH) w.fang.delete(d); else if (surfe(d, w, front)) { w.fang.delete(d); w.surfer.add(d); statistik.surfer++; } }
      for (const d of verwaltung.drachen) {
        // Mitspieler rechnet ihr eigenes Gerät: Wer hier länger als einen Augenblick auf Höhe der Front bleibt, reitet (nur fürs Bild, tornadoprall.js)
        if (d.steuerung === "fern") { const q = d.gruppe.position, v = Math.hypot(q.x - w.x, q.y - w.y - 12, q.z - w.z) - front; if (d.lebt && d.phase === "flug" && v > -24 && v < 14 && w.alt < SURF_ENDE) w.mit.set(d, (w.mit.get(d) || 0) + dt); else w.mit.delete(d); }
        if (w.getroffen.has(d.id)) continue;
        const p = d.steuerung !== "fern" && d.flug?.gruppePos ? d.flug.gruppePos : d.gruppe.position, dx = p.x - w.x, dy = p.y - w.y - 12, dz = p.z - w.z, ab = Math.hypot(dx, dy, dz);
        if (ab > front) continue;
        w.getroffen.add(d.id);      // jede Front trifft jeden nur einmal – und nur, wenn sie gerade über ihn läuft (nicht, wer später dahinter abhebt)
        if (!d.lebt || d.unverwundbar || d.phase !== "flug" || front - ab > 25) continue;
        const v = stossTempo(ab, w.wucht); if (v < 0.5) continue;
        // vom Zentrum weg; über dem Boden läuft der Druck auch nach oben, nie nach unten
        const flach = Math.hypot(dx, dz), ux = flach > 0.5 ? dx / flach : 1, uz = flach > 0.5 ? dz / flach : 0, hoch = clamp(dy / Math.max(ab, 1), 0.14, 0.75), quer = Math.sqrt(1 - hoch * hoch);
        if (d.steuerung !== "fern") { if (w.alt < SURF_ENDE && surfe(d, w, front)) { w.surfer.add(d); statistik.surfer++; } else { d.flug.stosse(ux * quer * v, hoch * v, uz * quer * v); if (v > 6) w.fang.set(d, w.alt + SURF_FANG); } }
        if (stossCb) stossCb(d, v);
        if (reissCb && v >= REISS_AB) reissCb(d, ux * quer * v, hoch * v, uz * quer * v);      // Alex 25.12.: Wer einen anderen gepackt hat, wird von ihm weggerissen (griff.js)
      }
    }
  }

  /** Kreist-Region je Art – Bereich wie der Heilbereich der großen Quelle. */
  function region(art) {
    if (art === "wasser") {
      return { x: see.x, z: see.z, radius: see.radius * QUELLE_REICHweite, boden: 0 };
    }
    if (!lavaspaltePos) return null;
    return { x: lavaspaltePos.x, z: lavaspaltePos.z, radius: 0, boden: hohen.hill(lavaspaltePos.x, lavaspaltePos.z) };
  }

  /** Liegt der Drache über der eigenen großen Quelle (Höhe bis ~40 m)? */
  function inRegion(art, d) {
    const p = d.gruppe.position;
    if (art === "wasser") {
      // über dem See (wie quellen.js: Radius × 1,05), Höhe über Wasser bis 40 m
      if (!(hohen.hill(p.x, p.z) <= (hohen.seeGrenze || 0))) return false;
      if (Math.hypot(p.x - see.x, p.z - see.z) > see.radius * QUELLE_REICHweite) return false;
      const ueber = p.y;
      return ueber > 1 && ueber < KREIS_HOEHE_MAX;
    }
    // Feuer: über der Lavaspalte (elliptischer feldAbstand wie der Heilbereich)
    if (!lavaspaltePos || !feldAbstandFn) return false;
    if (feldAbstandFn(p.x, p.z) > 1) return false;                // 23.12.: genau das Feld – über dem See zählt auch nur die Seefläche
    const ueber = p.y - region(art).boden;
    return ueber > 1 && ueber < KREIS_HOEHE_MAX;
  }

  // ---- Kreis-Erkennung (Kursänderung je Drache, gemittelt)
  // yaw (flug.js) = Rotationswinkel um Y; gruppe.rotation.y = −kurs.
  const kursHistorie = new Map();   // id -> [{zeit, yaw}]
  function kursVon(d) {
    const fz = d.letztesErgebnis;
    if (fz && fz.yaw !== undefined) return fz.yaw;
    return -d.flug.info().kurs * Math.PI / 180;
  }
  function kursAenderung(d) {
    return kursAenderungRoh(d);
  }
  function wrap(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function kursAenderungRoh(d) {
    const k = kursVon(d);
    let h = kursHistorie.get(d.id);
    if (!h) { h = []; kursHistorie.set(d.id, h); }
    if (!h.length || h[h.length - 1].k !== k) h.push({ z: zeit, k });
    while (h.length > 1 && zeit - h[0].z > KREIS_FENSTER) h.shift();
    if (h.length < 2 || zeit - h[0].z < KREIS_FENSTER * 0.6) return null;
    // Vorzeichen der Änderung zählt (Richtung), Betrag ist die Rate
    const delta = wrap(h[h.length - 1].k - h[0].k);
    return delta / (h[h.length - 1].z - h[0].z);   // rad/s
  }

  // ---- Ladung: je Team prüfen
  function aktualisiereLadung(art, dt) {
    const t = team[art];
    // Claude 12.12. (Alex): solange der eigene Tornado lebt und 30 s nach seinem Zerfall lädt nichts
    // (vorher lud es weiter und eine volle Ladung verpuffte – oder man lud knapp unter 100 % vor)
    if (aktive.has(art) || zeit < t.bereitAb) {
      t.ladung = 0; t.auflader.clear(); t.storer = null; t.gesehen.clear(); t.stockungBis = -1; t.noetig = 0;
      return;
    }
    const lebend = verwaltung.drachen.filter(d => d.lebt && d.team === art);
    const noetig = Math.ceil(lebend.length / 2);
    t.noetig = noetig;
    // Claude 24.12.: nach Drehsinn getrennt – es zählt die größere Gruppe (bei Gleichstand die, die schon lädt). Vorher gab der erste in der Liste den
    // Drehsinn vor: Kreiste der Spieler andersherum als seine zwei Gefährten, fielen beide heraus und die Ladung sank
    const links = [], rechts = [];
    // Claude 10.12. (Alex: „Wenn es Sinn macht, dann bitte schon“): KI, die nur zum Heilen/Tanken über der Quelle
    // kreist, lädt allein keinen Tornado – kreist aber ein Teamkamerad mit Absicht (Mensch oder KI im Tornado-Kreis),
    // zählen die Heilenden mit.
    const kreist = (d) => { const a = kursAenderung(d); return a !== null && Math.abs(a) * 180 / Math.PI >= KREIS_MIN_GRAD; };
    const absicht = lebend.some(d => !d.kreistNurZumHeilen && inRegion(art, d) && kreist(d));
    for (const d of lebend) {
      if (!inRegion(art, d)) continue;
      if (d.kreistNurZumHeilen && !absicht) continue;
      const a = kursAenderung(d);
      if (a === null || Math.abs(a) * 180 / Math.PI < KREIS_MIN_GRAD) continue;
      (a > 0 ? links : rechts).push(d);
    }
    const kreisend = links.length > rechts.length || (links.length === rechts.length && t.drehsinn !== -1) ? links : rechts;
    if (kreisend.length) t.drehsinn = kreisend === links ? 1 : -1;
    // Störung? Vorher kreisend, jetzt nicht mehr (oder getroffen).
    // Etappe 5d: Wer den Bereich VERLÄSST, stört sofort (Regel); wer noch
    // im Bereich ist, aber kurz keine Kreiserkennung hat (Manöver/Anflug),
    // wird bis zu STOER_GNADZEIT s durchgewinkt – sonst „verlässt“ ein
    // Kreisender dauernd und die Ladung kommt nie auf 100 % (Messung 5d)
    const vorher = new Set((t.storer || []).map(d => d.id));
    const jetzt = new Set(kreisend.map(d => d.id));
    const imBereich = new Set(lebend.filter(x => inRegion(art, x)).map(x => x.id));
    for (const dd of kreisend) t.gesehen.set(dd.id, zeit);
    let gestört = false;
    let trafWer = false;
    // Alex 12.12.: Wer den Kreis verlässt, stört nur, wenn danach die Mindestzahl fehlt –
    // ein Getroffener stört immer (vorher störte jeder Abgang, auch ein überzähliger)
    let verliess = false;
    for (const id of vorher) {
      if (jetzt.has(id)) continue;
      if (imBereich.has(id)) {
        const zuletzt = t.gesehen.get(id);
        if (zuletzt !== undefined && zeit - zuletzt < STOER_GNADZEIT) continue;
      }
      verliess = true;
      const vv = verwaltung.finde(id);
      if (vv && vv.letzterTrefferZeit !== undefined &&
          zeit - vv.letzterTrefferZeit < 2) trafWer = true;
    }
    // Claude 24.12.: Ein Treffer stört auch den, der trotzdem weiterkreist (so steht es in der Anleitung; geprüft wurde nur, wer gerade aufgehört hatte)
    if (!trafWer) trafWer = kreisend.some(d => d.letzterTrefferZeit > (t.stoerungZeit ?? -1e9) && zeit - d.letzterTrefferZeit < 0.3);
    if (trafWer || (verliess && kreisend.length < noetig)) gestört = true;
    t.storer = kreisend;
    if (zeit < t.stockungBis) return;   // stockt nach Störung
    if (gestört) {
      const grund = trafWer ? "getroffen" : "verlassen";
      statistik.abbrueche[grund] = (statistik.abbrueche[grund] || 0) + 1;
      t.ladung = Math.max(0, t.ladung - STOER_VERLUST);
      t.stockungBis = zeit + STOER_STOCKUNG; t.stoerungZeit = t.stockungBis;
      return;
    }
    if (kreisend.length >= noetig && noetig > 0) {
      // Bonus nur für ABSICHTLICH Kreisende – wer nur zum Tanken/Heilen über der Quelle kreist, zählt zwar zur
      // Mindestzahl, beschleunigt aber nicht (Messung 12.12.: sonst 57 % statt ~50 % Wassersiege)
      const absichtlich = kreisend.filter(d => !d.kreistNurZumHeilen).length;
      const dauer = Math.max(LADE_DAUER_MIN, LADE_DAUER - LADE_BONUS_JE * Math.max(0, absichtlich - noetig));
      t.ladung = Math.min(1, t.ladung + dt / dauer);
      for (const dd of kreisend) t.auflader.add(dd.id);
      statistik.ladungMax[art] = Math.max(statistik.ladungMax[art], t.ladung);
      if (t.ladung >= 1) {
        t.ladung = 0;
        t.rufBis = -1;   // der gerufene Tornado ist da
        statistik.entstanden[art]++;   
        erzeuge(art, 1, null, [...t.auflader]);
        t.auflader.clear();
      }
    } else {
      t.ladung = Math.max(0, t.ladung - LADE_SINKEN * dt);
      if (t.ladung <= 0) t.auflader.clear();   // Ladung verfallen: neuer Anlauf, neue Auflader
    }
  }

  // ---- Tornado erzeugen / Wirkung

  function erzeuge(art, kraft = 1, ort = null, auflader = []) {
    if (aktive.has(art)) return false;
    const r = region(art);
    const start = ort || (r ? { x: r.x, z: r.z } : { x: see.x, z: see.z });
    const modell = baueTornado(art);
    szene.add(modell.gruppe);
    const dx = markt.x - start.x, dz = markt.z - start.z;
    const dist = Math.hypot(dx, dz) || 1;
    const t = {
      art, modell, kraft, alter: 0, zerfaellt: false,
      x: start.x, z: start.z,
      richtung: { x: dx / dist, z: dz / dist },      // Zugrichtung (XY-Ebene)
      ziel: { x: markt.x, z: markt.z },
      versatz: { x: 0, z: 0 },                        // Ablenk-Versatz (seitlich)
      tempo: dist / QUELLE_MARKT_ZEIT,
      auflader,                                       // Drachen-Ids: bekommen Tornado-Abschüsse gutgeschrieben
    };
    modell.setzeKraft(kraft);
    aktive.set(art, t);
    return true;
  }

  function entfern(t, grund) {
    for (const d of verwaltung.drachen) if (d.tornadoBewegung && d.tornadoBewegung.tornado === t) d.tornadoBewegung = null;      // sonst griff der nächste Tornado diesen Drachen nicht mehr (23.12.)
    // Auflöse-Effekt: Gischt bzw. Funken/Rauch
    const feuer = t.art === "feuer";
    const y = hohen.hill(t.x, t.z);
    if (grund !== "schnitt") for (let i = 0; i < 60; i++) {      // Zeitsprung im Film: er löst sich nicht auf, er ist dort nur nicht
      const a = Math.random() * Math.PI * 2, r = Math.random() * 8;
      const px = t.x + Math.cos(a) * r, pz = t.z + Math.sin(a) * r;
      if (feuer) {
        partikel.feuer.spawn({
          x: px, y: y + Math.random() * t.modell.hoehe() * 0.6, z: pz,
          vx: Math.cos(a) * 4, vy: 3 + Math.random() * 5, vz: Math.sin(a) * 4,
          groesse: 0.2, grow: 0, leben: 0.5 + Math.random() * 0.5,
          r: 1, g: 0.55, b: 0.15, r1: 0.35, g1: 0.32, b1: 0.3,
          deckkraft: 0.8, fadeStart: 0.3, ohneKollision: true,
        });
      } else {
        partikel.wasser.spawn({
          x: px, y: y + Math.random() * t.modell.hoehe() * 0.6, z: pz,
          vx: Math.cos(a) * 3, vy: 2 + Math.random() * 4, vz: Math.sin(a) * 3,
          groesse: 0.35 + Math.random() * 0.4, grow: 0.3, leben: 0.4 + Math.random() * 0.5,
          r: 0.7, g: 0.85, b: 0.97, r1: 0.9, g1: 0.95, b1: 1,
          deckkraft: 0.5, fadeStart: 0.5, ohneKollision: true,
        });
      }
    }
    szene.remove(t.modell.gruppe); t.modell.gruppe.traverse(o => { if (o.geometry) o.geometry.dispose(); });      // nur die Geometrien – die Schattierer bleiben warm, sonst ruckelt der nächste Tornado
    if (t.art === "feuer") loescheTornadolicht();
    if (aktive.get(t.art) === t) aktive.delete(t.art);
    // Nach dem Zerfall: Abklingzeit, erst dann lädt das Team wieder (Claude 12.12.)
    if (grund !== "reset") team[t.art].bereitAb = zeit + ABKLINGZEIT;
    return grund;
  }

  /** Strahl-Treffer auf den Tornado der Art tornadoArt (strahlen.js: Art des Strahls, getroffene Wirkmenge, pos).
   *  Eigenes Element stärkt, gegnerisches schwächt + lenkt ab. Claude 12.12.: bis dahin kannte die Funktion nur
   *  EINE Art – der Schwäch-Zweig war nie erreichbar, gegnerische Strahlen stärkten den Tornado. */
  function trefferAuf(tornadoArt, strahlArt, menge, pos) {
    const t = aktive.get(tornadoArt);
    if (!t) return;
    if (strahlArt === t.art) {
      t.kraft = Math.min(KRAFT_MAX, t.kraft + KRAFT_PRO_MENGE * (menge || 0));
    } else {
      t.kraft = Math.max(0, t.kraft - KRAFT_PRO_MENGE * (menge || 0));
      const rx = -t.richtung.z, rz = t.richtung.x;   // rechts der Zugrichtung
      const dx = pos ? pos[0] - t.x : 0, dz = pos ? pos[2] - t.z : 0;
      const seite = Math.sign(dx * rx + dz * rz || 1);
      const schub = -seite * LENKUNG_PRO_MENGE * (menge || 0);
      t.versatz.x = clamp(t.versatz.x + rx * schub, -LENKUNG_MAX, LENKUNG_MAX);
      t.versatz.z = clamp(t.versatz.z + rz * schub, -LENKUNG_MAX, LENKUNG_MAX);
    }
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- Etappe 5g: Bewegung im Tornado (eigener = Aufzug, gegnerischer = Wirbel).
  // Läuft NACH der Flugphysik (Position wird direkt gesetzt – die Physik der
  // nächsten Schritte bremst/kollidiert normal; die Steuerung bleibt erhalten).
  // Zustands-Markierung je Drache: d.tornadoBewegung = {art, seit, phase}.
  /** Achse des Tornados in Höhe y (Welt): oben eilt die Wolke voraus */
  function mitte(t, y) { const f = t.modell.radiusBoden() * tornadoNeigung((y - Math.max(hohen.hill(t.x, t.z), 0)) / (t.modell.hoehe() * BILD_HOEHE)); return [t.x + t.richtung.x * f, t.z + t.richtung.z * f]; }
  function bewegeImTornado(t, dt) {
    const r = t.modell.radiusBoden();
    const hoehe = t.modell.hoehe();
    const k = t.kraft;
    if (k <= 0.01) return;
    for (const d of verwaltung.drachen) {
      if (!d.lebt || d.unverwundbar) continue;
      if (d.phase !== "flug") continue;
      // WICHTIG: flug.gruppePos ist der PHYSIK-Vektor von flug.js (gruppe.position
      // wird jeden Schritt aus ihm neu gesetzt) – hier muss hin gerechnet werden.
      const p = (d.flug && d.flug.gruppePos) ? d.flug.gruppePos : d.gruppe.position;
      const [mx, mz] = mitte(t, p.y), dx = p.x - mx, dz = p.z - mz;      // die Achse neigt sich in Zugrichtung (24.12.)
      const ab = Math.hypot(dx, dz);
      const eigen = d.team === t.art;
      // Markierung aufräumen, wenn dieser Tornado ihn nicht mehr erfasst
      const mb = d.tornadoBewegung;
      if (mb && mb.art !== t.art) {
        if (mb.tornado === t) d.tornadoBewegung = null;
        continue;
      }
      if (eigen) {
        // Eigener Tornado = Aufzug: bis knapp über die Spitze, nie über MAX_HOEHE
        if (ab > r * 1.15) { if (mb && mb.tornado === t) d.tornadoBewegung = null; continue; }
        if (mb && mb.tornado === t) mb.seit += dt;
        else d.tornadoBewegung = { art: t.art, tornado: t, seit: 0 };
        const deckel = Math.min(hoehe + AUFZUG_SPEITZE, MAX_HOEHE_SPIEGEL - 2);
        if (p.y >= deckel) continue;
        const nah = clamp((r * 1.15 - ab) / (r * 0.4), 0, 1);   // am Rand ausblenden
        const ein = Math.min(1, d.tornadoBewegung.seit / 1.2);   // sanft einblenden
        const vy = AUFZUG_MAX * k * nah * ein;
        p.y = Math.min(deckel, p.y + vy * dt);
        const [nx, nz] = mitte(t, p.y); p.x += nx - mx; p.z += nz - mz;      // der Aufzug folgt dem schrägen Rüssel
        continue;
      }
      // Gegnerischer Tornado = Wirbel: Sog + Umlauf, nach ~3 s Schleudern
      if (mb && mb.tornado !== t) d.tornadoBewegung = null;
      if (ab > r * 1.5 || p.y > hoehe * BILD_HOEHE + Math.max(hohen.hill(t.x, t.z), 0)) { if (mb && mb.tornado === t) d.tornadoBewegung = null; continue; }     // über der Wolke zieht nichts mehr
      let mb2 = d.tornadoBewegung;
      if (!mb2 || mb2.tornado !== t) {
        mb2 = d.tornadoBewegung = { art: t.art, tornado: t, seit: 0 };
      }
      mb2.seit += dt;
      const nah = ab <= r ? 1 : clamp(1 - (ab - r) / (r * 0.5), 0, 1);
      // Umlauf um die Achse (Position rotiert; Kurs bleibt Spieler-/KI-Sache)
      const omega = (Math.PI * 2) / WIRBEL_UMLAUF * (0.7 + 0.6 * k);
      const a = omega * dt;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rx2 = mx + (dx * ca - dz * sa);
      const rz2 = mz + (dx * sa + dz * ca);
      if (mb2.seit <= WIRBEL_SCHLEUDERN) {
        // Sog zur Achse (abnehmend, stoppt nahe der Achse)
        const zieh = WIRBEL_ZIEHUNG * k * nah * dt;
        let newAb = Math.hypot(rx2 - mx, rz2 - mz) - zieh;
        if (newAb < WIRBEL_MIN_AB) newAb = WIRBEL_MIN_AB;
        const ux = ab > 0.01 ? (rx2 - mx) / Math.hypot(rx2 - mx, rz2 - mz) : 1;
        const uz = ab > 0.01 ? (rz2 - mz) / Math.hypot(rx2 - mx, rz2 - mz) : 0;
        p.x = mx + ux * newAb;
        p.z = mz + uz * newAb;
      } else {
        // Nach ~3 s: hinaus schleudern – tangential (Umlaufsinne) UND nach außen
        const ux = ab > 0.01 ? dx / ab : 1;
        const uz = ab > 0.01 ? dz / ab : 0;
        const tx2 = -uz, tz2 = ux;   // Tangente im Umlaufssinn
        let ox = ux + tx2 * 0.6, oz = uz + tz2 * 0.6;
        const ol = Math.hypot(ox, oz) || 1;
        const schleuber = WIRBEL_SCHLEUDER_TEMP * k * dt;
        p.x = rx2 + (ox / ol) * schleuber;
        p.z = rz2 + (oz / ol) * schleuber;
      }
      // Höhe: nur Boden-/Höhengrenzen respektieren
      const boden = Math.max(hohen.hill(p.x, p.z), 0);
      if (p.y < boden + 2) p.y = boden + 2;
      if (p.y > MAX_HOEHE_SPIEGEL - 2) p.y = MAX_HOEHE_SPIEGEL - 2;
    }
  }

  /** Netz-Client (Etappe 5g): Bewegung auf den EIGENEN (lokal gerechneten)
   *  Drachen anwenden – der Client kennt die Tornados aus dem Server-Abbild. */
  function wirkeBewegungNetz(dt) {
    for (const t of [...aktive.values()]) bewegeImTornado(t, dt);
  }

  function wirkung(t, dt) {
    const r = t.modell.radiusBoden();
    const k = t.kraft;
    if (k <= 0.01) return;
    // Häuser im Wirkradius
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar || haus.zustand === "zerstoert") continue;
      const d = Math.hypot(haus.position.x - t.x, haus.position.z - t.z);
      if (d > r * SOG + haus.halbmesser) continue;
      const fall = d <= r ? 1 : Math.max(0, 1 - (d - r) / (r * (SOG - 1) + haus.halbmesser));
      const menge = WASSER_LOESCH_RATE * k * fall * dt;
      if (t.art === "wasser") {
        if (haus.zustand === "brennt" && haus.feuer > 0) {
          haus.feuer = Math.max(0, haus.feuer - WASSER_LOESCH_RATE * k * fall * dt);
          if (haus.feuer <= 0) brennen.loesche(haus, t.auflader);
        } else if (brennen.benetze) {
          brennen.benetze(haus, NAESSE_TORNADO * k * fall * dt);   // Alex 11.12.: macht klatschnass
        }
      } else {
        // Alex 11.12.: Nässe – erst trocknen, schwächer zünden
        const schutz = brennen.schutzFaktor ? brennen.schutzFaktor(haus) : 1;
        if (brennen.trockne) brennen.trockne(haus, TROCKNEN_TORNADO * k * fall * dt);
        if (haus.zustand === "heil") {
          haus.feuer = Math.min(1, haus.feuer + FEUER_ZUEND_RATE * k * fall * dt * schutz);
          if (haus.feuer >= 0.12) brennen.entzuende(haus, haus.feuer, t.auflader);
        } else if (haus.zustand === "brennt") {
          haus.feuer = Math.min(1, haus.feuer + FEUER_ZUEND_RATE * k * fall * dt);
        }
      }
    }
    // Feindliche Drachen unter der Tornadohöhe schädigen
    const hoehe = t.modell.hoehe();
    for (const d of verwaltung.drachen) {
      if (!d.lebt || d.unverwundbar) continue;
      if (d.team === t.art) continue;
      if (d.art === t.art) continue;
      if (d.phase !== "flug" && d.phase !== "geparkt") continue;
      const p = d.gruppe.position;
      // voll im Wirkradius, in der Nähe abnehmend (Alex 08.12.: „zu nahe kommen“ schadet auch)
      const [mx, mz] = mitte(t, p.y), ab = Math.hypot(p.x - mx, p.z - mz), h = (p.y - Math.max(hohen.hill(t.x, t.z), 0)) / (hoehe * BILD_HOEHE);
      if (h > 1) continue;
      const o = clamp((h - 0.25) / 0.75, 0, 1), auf = o * o * (3 - 2 * o), wolke = r * (0.36 + 0.30 * h + 0.35 * h * h + 4.2 * auf * auf);     // gleiche Form wie halb(h) in tornadobild.js
      const rand = Math.max(r, wolke), saum = Math.max(SAUM_MIN, r * 0.5);
      if (ab > rand + saum) continue;
      const nah = (ab <= rand ? 1 : 1 - (ab - rand) / saum) * (h > 0.6 ? WOLKE_WIRKUNG : 1);
      d.gesundheit = Math.max(0, d.gesundheit - DRACHE_SCHADEN_RATE * k * nah * dt);
      d.letzterTrefferZeit = zeit;
      d.tornadoTreffer = { art: t.art, team: t.art, alter: 0, auflader: t.auflader || [] };   // Tod im Tornado: Team + Auflader (kampf.js)
    }
  }

  // ---- Schritt
  function aktualisiere(dt, drachen) {
    zeit += dt;
    for (const art of ["wasser", "feuer"]) aktualisiereLadung(art, dt);
    for (const t of [...aktive.values()]) {
      t.alter += dt;
      // Kraft sinkt von selbst: vor der Stadt kaum, in der Stadt normal, danach schnell
      const inStadt = Math.hypot(t.x - stadt.markt.x, t.z - stadt.markt.z) < STADT_RADIUS_TORNADO;
      if (inStadt) t.warInStadt = true;
      const sinken = inStadt ? KRAFT_SINKEN : t.warInStadt ? KRAFT_SINKEN_DANACH : KRAFT_SINKEN_ANFLUG;
      t.kraft = Math.max(0, t.kraft - sinken * dt);
      // Bewegung: Richtung zum Ziel, Versatz klingt zurück
      const dx = t.ziel.x - t.x, dz = t.ziel.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 8) {
        // Markt passiert: geradeaus weiter (Ziel entfernt sich mit)
        t.ziel.x = t.x + t.richtung.x * 1000;
        t.ziel.z = t.z + t.richtung.z * 1000;
      }
      const zx = dx / (dist || 1), zz = dz / (dist || 1);
      // Versatz klingt zurück; der Seitlenk-Anteil folgt dem Versatz
      // (max. LENKUNG_WINKEL rad ab), danach dreht er sich zum Ziel zurück
      t.versatz.x *= 1 - LENKUNG_ZURUECK * dt * 8;
      t.versatz.z *= 1 - LENKUNG_ZURUECK * dt * 8;
      const rx = -t.richtung.z, rz = t.richtung.x;   // Rechts von der Zugrichtung
      let wx = zx - t.richtung.x, wz = zz - t.richtung.z;
      wx += t.versatz.x * 0.05; wz += t.versatz.z * 0.05;      // Claude 24.12.: der Versatz zeigt schon seitwärts – nochmals mal rx/rz lenkte Feuer- und Wassertornado zu verschiedenen Seiten ab. Der Strahl drückt ihn weg
      const wlen = Math.hypot(wx, wz);
      if (wlen > LENKUNG_WINKEL) { wx *= LENKUNG_WINKEL / wlen; wz *= LENKUNG_WINKEL / wlen; }
      t.richtung.x += wx * 0.5 * dt;
      t.richtung.z += wz * 0.5 * dt;
      const len = Math.hypot(t.richtung.x, t.richtung.z) || 1;
      t.richtung.x /= len; t.richtung.z /= len;
      t.x += t.richtung.x * t.tempo * dt;
      t.z += t.richtung.z * t.tempo * dt;
      // Weltgrenze? (Spielfläche ~1300 m; Lavaspalte liegt bei ~625 m)
      const gelaendeHoehe = hohen.hill(t.x, t.z);
      const amRand = Math.hypot(t.x, t.z) > 680;
      // Wirkung
      wirkung(t, dt);
      // Etappe 5g: Drachen bewegen (Aufzug / Wirbel)
      bewegeImTornado(t, dt);
      // Optik
      t.modell.setzeKraft(t.kraft); t.modell.setzeZug(t.richtung.x, t.richtung.z);
      t.modell.gruppe.position.set(t.x, gelaendeHoehe, t.z);
      t.modell.aktualisiere(dt);
      // Zerfall: erst NACH der Bewegung (alter ist sonst schon hochgezählt)
      if (amRand) { entfern(t, "rand"); continue; }
      if (t.alter > LEBEN_MAX) { entfern(t, "max"); continue; }
      if (t.alter > LEBEN_MIN && t.kraft <= 0) { entfern(t, "kraft"); }
    }
    treffenDerTornados(dt); druckwellen(dt);
  }

  // ---- Prüfschnitt
  function tornados() {
    return [...aktive.values()].map(t => ({
      art: t.art,
      x: +t.x.toFixed(1), z: +t.z.toFixed(1),
      kraft: +t.kraft.toFixed(3), alter: +t.alter.toFixed(1),
      radius: +t.modell.radiusBoden().toFixed(1),
      richtung: [+t.richtung.x.toFixed(2), +t.richtung.z.toFixed(2)],
    }));
  }
  function ladung() {
    return { wasser: +team.wasser.ladung.toFixed(3), feuer: +team.feuer.ladung.toFixed(3) };
  }
  /** Claude 12.12.: kann das Team gerade laden? (kein eigener Tornado, Abklingzeit vorbei) */
  function bereit(art) { return !aktive.has(art) && zeit >= team[art].bereitAb; }
  /** Sekunden bis wieder geladen werden kann (0 = jetzt; solange der Tornado lebt: ABKLINGZEIT erst danach). */
  function abklingen() {
    const r = {};
    for (const a of ["wasser", "feuer"]) r[a] = aktive.has(a) ? null : Math.max(0, +(team[a].bereitAb - zeit).toFixed(1));
    return r;
  }
  function reset() {
    for (const t of [...aktive.values()]) entfern(t, "reset");
    for (const a of ["wasser", "feuer"]) {
      team[a].ladung = 0; team[a].stockungBis = -1; team[a].storer = null; team[a].bereitAb = 0;
      team[a].rufBis = -1; team[a].rufSperreBis = -1;
      team[a].gesehen.clear();
      team[a].auflader.clear();
      statistik.entstanden[a] = 0; statistik.ladungMax[a] = 0;
    }
    statistik.abbrueche = {}; statistik.treffen = 0; statistik.treffenZahl = 0; statistik.wellen = statistik.surfer = 0; treffenLief = false;
    wellen.length = 0; geknallt = false; seitTreffen = 99; zahlVorher = 0; abstandVorher = 1e9;
    kursHistorie.clear();
  }

  function kreist(id) {
    const d = verwaltung.finde(id);
    if (!d) return null;
    const a = kursAenderung(d);
    return a === null ? null : +(a * 180 / Math.PI).toFixed(1);
  }

  // ---- Etappe 6b3: Netz-Übernahme (Mehrspieler-Client)
  // Der Client zeigt die Tornados des Servers an ihrer Server-Lage und
  // folgt ihr weich (Position/Kraft eilen dem Server-Ziel hinterher – wie
  // die Drachen-Interpolation in netz.js, hier exponentiell geglättet).
  // Minimal gehalten: keine Ladung/Störung lokal, keine Wirkung.
  function uebernehme(liste) {
    const da = Array.isArray(liste) ? liste : [];
    for (const art of ["wasser", "feuer"]) {
      const s = da.find(t => t.art === art);
      const t = aktive.get(art);
      if (!s) { if (t) entfern(t, "netz"); continue; }
      if (!t) {
        if (!erzeuge(art, s.kraft !== undefined ? s.kraft : 1, { x: s.x, z: s.z })) continue;
        const nn = aktive.get(art);
        nn.zielServer = { x: s.x, z: s.z };
        nn.kraftZiel = s.kraft !== undefined ? s.kraft : nn.kraft;
        continue;
      }
      t.zielServer = { x: s.x, z: s.z };
      if (Array.isArray(s.richtung)) t.richtung = { x: +s.richtung[0] || 0, z: +s.richtung[1] || 0 };
      t.kraftZiel = s.kraft !== undefined ? s.kraft : t.kraftZiel;
    }
  }

  /** Netz-Client-Schritt: Position/Kraft folgen dem Server-Ziel, Optik läuft. */
  /** Film zur Runde (film.js): Zeitsprung – die Tornados stehen sofort dort, laufende Wellen sind vergessen */
  function schnitt(liste) {
    wellen.length = 0; for (const t of [...aktive.values()]) entfern(t, "schnitt"); uebernehme(liste);
    for (const t of aktive.values()) { t.x = t.zielServer.x; t.z = t.zielServer.z; if (t.kraftZiel !== undefined) t.kraft = t.kraftZiel; t.modell.setzeKraft(t.kraft); t.modell.gruppe.position.set(t.x, hohen.hill(t.x, t.z), t.z); }
    const b = begegnung(); geknallt = !!b && b.naehe > KNALL_NAEHE; seitTreffen = b ? 0 : 99; zahlVorher = aktive.size; abstandVorher = 1e9;
  }
  function aktualisiereNetz(dt, nurBild = false) {
    for (const t of [...aktive.values()]) {
      if (t.zielServer) {
        const k = 1 - Math.exp(-dt * 6);   // folgt in ~1/6 s nach (weich)
        t.x += (t.zielServer.x - t.x) * k;
        t.z += (t.zielServer.z - t.z) * k;
      }
      if (t.kraftZiel !== undefined) {
        t.kraft += (t.kraftZiel - t.kraft) * Math.min(1, dt * 6);
      }
      const gelaendeHoehe = hohen.hill(t.x, t.z);
      t.modell.setzeKraft(t.kraft); t.modell.setzeZug(t.richtung.x, t.richtung.z);
      t.modell.gruppe.position.set(t.x, gelaendeHoehe, t.z);
      t.modell.aktualisiere(dt);
    }
    // Dampf der Begegnung auch hier zeigen (gerechnet wird sie am Server)
    { const b = begegnung(); if (b) treffenDampf(b, dt); }
    druckwellen(dt, nurBild);
  }

  return {
    aktualisiere, reset, tornados, ladung, bereit, abklingen, erzeuge, kreist,
    uebernehme, aktualisiereNetz, schnitt, wirkeBewegungNetz,
    statistik: () => JSON.parse(JSON.stringify(statistik)),
    // Rohzugriff (main.js: Kollisionskugeln für strahlen.js)
    roh: () => [...aktive.values()].map(t => ({ art: t.art, x: t.x, z: t.z,
      radius: t.modell.radiusBoden(), nx: t.richtung.x * t.modell.radiusBoden(), nz: t.richtung.z * t.modell.radiusBoden(), boden: Math.max(hohen.hill(t.x, t.z), 0), hoehe: Math.max(hohen.hill(t.x, t.z), 0) + t.modell.hoehe() * BILD_HOEHE })),      // Strahlen treffen ihn so hoch, wie er wirkt (24.12.)
    setzeKraft: (art, k) => {
      const t = aktive.get(art);
      if (!t) return false;
      t.kraft = clamp(k, 0, KRAFT_MAX);
      return true;
    },
    // Testhilfe (wie setzeKraft): Zugtempo festsetzen (0 = steht)
    setzeTempo: (art, tempo) => {
      const t = aktive.get(art);
      if (!t) return false;
      t.tempo = tempo;
      return true;
    },
    trefferAuf,
    setzeTreffenCb: (fn) => { treffenCb = fn; }, setzeStossCb: (fn) => { stossCb = fn; }, setzeGriffCb: (reisse, gebundenFn) => { reissCb = reisse; gebunden = gebundenFn; },
    druckwellen: () => wellen,      // Bild und Ton (tornadoprall.js)
    bilder: () => [...aktive.values()].map(t => ({ art: t.art, x: t.x, z: t.z, gruppe: t.modell.gruppe })),      // Zeichenreihenfolge (tornadoprall.js)
    begegnung: () => { const b = begegnung(); return b ? { x: b.x, z: b.z, reich: b.reich, naehe: b.naehe } : null; },
    storer: (art) => (team[art].storer || []).map(d => d.id),
    /** Claude 12.12.: wie viele machen gerade mit (k: kreisen schon ODER fliegen als KI zum Kreisen) und wie viele
     *  braucht es (n) – für den Hinweis „1 von 2 dabei“ */
    kreisStand: () => {
      const stand = (art) => {
        const t = team[art], ids = new Set((t.storer || []).map(d => d.id));
        let k = ids.size;
        if (!aktive.has(art) && !(zeit < t.bereitAb)) {
          for (const d of verwaltung.drachen) if (d.lebt && d.team === art && d.tornadoAbsicht && !ids.has(d.id)) k++;
        }
        // ruf: Restzeit eines laufenden Rufs · rufIn: so lange ist kein neuer Ruf möglich (0 = jetzt möglich;
        // auch solange der eigene Tornado lebt oder abklingt)
        const blockiert = aktive.has(art) || zeit < t.bereitAb;
        return { k, n: t.noetig || 0, ruf: Math.max(0, +(t.rufBis - zeit).toFixed(1)),
          rufIn: blockiert ? Math.max(1, +(t.bereitAb - zeit).toFixed(1)) : Math.max(0, +(t.rufSperreBis - zeit).toFixed(1)) };
      };
      return { wasser: stand("wasser"), feuer: stand("feuer") };
    },
    /** Tornado-Ruf eines Menschen: Die KI-Gefährten seines Teams fliegen RUF_DAUER s lang zur Quelle und kreisen
     *  (ki.js), als würde er selbst schon kreisen. Geht nicht, solange der eigene Tornado lebt/abklingt, und höchstens
     *  alle RUF_ABSTAND s. Rückgabe: true = Ruf angenommen. */
    rufe: (art) => {
      const t = team[art];
      if (!t || aktive.has(art) || zeit < t.bereitAb || zeit < t.rufSperreBis) return false;
      t.rufBis = zeit + RUF_DAUER; t.rufSperreBis = zeit + RUF_ABSTAND;
      return true;
    },
    rufAktiv: (art) => !!team[art] && zeit < team[art].rufBis && !aktive.has(art),
    setzeLavaspalte: (pos, feldAbstand) => {
      lavaspaltePos = pos;
      feldAbstandFn = feldAbstand || null;
    },
    konstanten: { LADE_DAUER, LADE_SINKEN, STOER_VERLUST, STOER_STOCKUNG,
      KREIS_MIN_GRAD, KREIS_HOEHE_MAX, QUELLE_MARKT_ZEIT, KRAFT_SINKEN,
      KRAFT_PRO_MENGE, LEBEN_MIN, LEBEN_MAX, LENKUNG_MAX, ABKLINGZEIT,
      WASSER_LOESCH_RATE, FEUER_ZUEND_RATE, DRACHE_SCHADEN_RATE,
      // Etappe 5g
      AUFZUG_MAX, WIRBEL_ZIEHUNG, WIRBEL_UMLAUF, WIRBEL_SCHLEUDERN },
  };
}