// ki.js – KI-Steuerung für Drachen (Etappe 3b).
//
// Grundsatz: Die KI spielt fair. Sie steuert ausschließlich über dieselbe
// Eingabe {nicken, kurve, rolle, boost, spucken} wie der Spieler und fliegt
// mit derselben Flugphysik (flug.js). Kein Teleportieren, kein Sonderschaden.
//
// Zustandsautomat je Drache:
//   anflug      Feuer: Richtung Stadt/Haus;  Wasser: (nicht genutzt)
//   angriff     Feuer: Angriffsflug über dem Haus, speit beim Überflug
//   kampf       Gegner < 120 m nah oder hat mich getroffen: verfolgen,
//               mit Vorhalt zielen, ausweichen (Rolle), absetzen (Boost)
//   rueckzug    Gesundheit < 30 %: zur eigenen Höhle (Feuer) / zum See (Wasser)
//   patrouille  Wasser: patrouilliert über der Stadt
//   löschen     Wasser (Etappe 4): brennende Häuser löschen (Vorrang vor
//               Patrouille, aber nach Kampf)
//   tanken      Quellen anfliegen (Etappe 4): Wasser -> Brunnen (wenn er
//               Wasser hat) oder See; Feuer -> brennende Häuser (Glut
//               saugen) oder Lavaspalte. Das Füllen/Heilen selbst macht
//               quellen.js für alle Drachen gleich – die KI muss nur
//               hinfliegen.
//
// Vorräte (Etappe 4): strahlen.js führt den Tank-/Glut-Vorrat JE Drache
// (je ID); KI und Spieler nutzen denselben Vorrat und dieselben Regeln.
// Der virtuelle KI-Vorrat ist entfallen.
//
// Zielberechnung Wasser (ballistischer Bogen): dieselben Konstanten wie
// strahl-werte.js (seit 10.12. für Wasser UND Feuer gleich, Schwerkraft gespiegelt) –
// hier in geschlossener Form (Abschlusswinkel) gelöst.

import * as THREE from "three";
import {
  erzeugeSchubRegler, ausdauerVon, SCHUB as KI_SCHUB_WERTE,
  KI_SCHUB_GRUND, KI_SCHWENKE_ABBRUCH, KI_SCHWEBE_ABSTAND, KI_SCHWEBE_GEGNER,
  KI_KURVE_WINKEL, KI_KURVE_DAUER, KI_KURVE_PAUSE, KI_KAMPF_EIGEN_SCHWACH, KI_KAMPF_EIGEN_ABSTAND,
  KI_TANKEN_SCHUB, KI_TORNADO_SCHUB, KI_SCHWEBE_HOEHE,
  KI_ANFLUG_SCHUB, KI_ANFLUG_ABSTAND, KI_SCHWEBE_ABSTAND_MIN, KI_SCHWEBE_CHANCE, KI_BREMS_MIN,
} from "./ki-schub.js";
import { erzeugeKiFormat } from "./ki-modus.js";   // Etappe 5e: Modus-Verhalten (TDM)

// ---- Etappe 5b: Tornado-Konstanten (geteilt mit tornado.js, hier nur
// für die Kreis-Steuerung) – Werte wie dort
const TORNADO_KREIS_GRAD = 30;      // °/s Kreisrate (Ziel ≥ 25°/s)
const TORNADO_KREIS_RADIUS = 40;    // m um die Quellenmitte
const TORNADO_KI_ABSTAND = 90;      // s: frühester neuer Selbst-Kreis
// Katapult nach Nutzen (Claude 10.12.): hin, wenn der beste Schuss mehr Häuser trifft, als der Drache in der Zeit
// für Hin- und Rückflug selbst anzünden würde (× Faktor)
const KI_ZUENDRATE_JE_DRACHE = 0.13; // Häuser/s, die ein Feuerdrache im Angriff anzündet (Messung 09.12.: ~57 je 150 s, 3 KI)
const KATAPULT_LOHNT_FAKTOR = 1.0;   // (10.12.: 1,5 → 1,0 nach besserem Luftkampf; Messung 3:3, Ø 54 %)
const KATAPULT_ZIELZEIT = 4;        // s für Landen, Zielen, Abheben
// Etappe 5d: Episode länger (Anflug zur Lavaspalte dauert ~30 s + 2 s
// Erkennungsfenster + 10 s Laden; 25 s reichten nie – Befund 5d)
const TORNADO_EPISODE_SEK = 55;
// Claude 10.12.: Tornado nach Nutzen statt nach Stadtlage/90-s-Takt
const TORNADO_SCHNEISE = 31;        // m halbe Breite der erwarteten Schneise (Sog bei ~80 % Kraft)
const TORNADO_WERT_MIN = 5;         // (ungenutzt seit 10.12. – siehe ki-modus.js STADT_TORNADO_MIN_HAEUSER)
const TORNADO_PAUSE = 30;           // s nach einem Selbst-Kreis-Versuch bis zum nächsten
// Claude 12.12. (Alex: „Wenn keiner in absehbarer Zeit dazu kommt, soll abgebrochen werden und zurück in den Kampf“)
const TORNADO_ALLEIN_MAX = 20;      // s: so lange wartet ein Kreis-Williger auf genug Mitstreiter, dann bricht er ab
const TORNADO_MENSCH_NAH = 120;     // m: ein Mensch so nah an der Quelle gilt als „kommt vielleicht dazu“
// Alex 12.12.: „Wenn nach 20 Sekunden aber gerade jemand zum Helfen entgegenkommt, gemeinsam wieder zum See fliegen“
const GLEITPFAD = 0.28;             // Anflug aus der Höhe: je Meter Entfernung so viel über der Zielhöhe (20.12.2026, hohe Nester)
const TORNADO_ANFLUG_WEIT = 450;    // m: ein Mensch im Anflug auf die Quelle zählt bis zu dieser Entfernung …
const TORNADO_ANFLUG_COS = 0.906;   // … wenn er höchstens ~25° an der Quelle vorbei zielt
const TORNADO_RUECKKEHR = 15;       // s nach dem Abbruch: kommt doch noch jemand, kehrt die KI um und kreist mit
// Zufälliger Auftakt (15.12.): frühestens/spätestens so viele Sekunden nach Rundenbeginn beginnt die KI von selbst
// ihren ersten Tornado bzw. fliegt zum ersten Mal zum Katapult – je Runde und je Seite neu ausgelost (siehe loseAuftakt)
export const AUFTAKT_MIN = 20;
export const AUFTAKT_MAX = 90;
const STOER_WEITE = 260;             // m: so weit fliegt ein Störer zum kreisenden Gegner (23.12.)
const TORNADO_TORNADO_SCHUSS = 130; // m: KI beschießt Tornados nur so nah

// ---- Flugphysik-Konstanten (Spiegel von flug.js)
const MAX_NICK = 38 * Math.PI / 180;

// ---- Strahl-Konstanten (Spiegel von strahlen.js)
// Claude 10.12.: beide Strahlen gleich (strahl-werte.js), nur die Schwerkraft gespiegelt – beide zielen gleich
import { strahlTempo, STRAHL_SCHWERKRAFT } from "./strahl-werte.js";
const NACHTANK_HOEHE = 8;   // KI tankt in 8 m (Strahlen erlaubt bis 12 m)

// ---- Quellen (Etappe 4)
const TANKEN_UNTEN = 0.3;        // Vorrat darunter -> zur Quelle
const TANKEN_MAX = 40;           // s: dann zurück an die Arbeit, auch wenn die Quelle nicht reicht
const TANKEN_OBEN = 0.95;        // genug getankt -> zurück zur Arbeit
const LOESCH_REICHweite = 240;   // m: so weit fliegt die Wasser-KI zum Löschen
const LOESCH_UEBERFLUG = 12;     // m vor dem Hausrand: ab hier Überflug (nicht mehr aufs Dach zielen)
const LOESCH_SPRUEH_ABSTAND = 46; // m: Strahlreichweite – erst ab hier sprühen (Claude 11.12.)
const LOESCH_ZIEL_HOEHE = 0.6;    // Anteil der Haushöhe: Zielpunkt der Wasser-KI (Claude 11.12.)
// Nässe (Alex 11.12.): brennt nichts, weicht die Wasser-KI bedrohte heile Häuser vorsorglich ein
const EINWEICH_START = 0.5;       // Häuser unter dieser Nässe kommen in Frage
const EINWEICH_ZIEL = 0.9;        // so nass, dann nächstes Haus
const EINWEICH_TANK_MIN = 0.4;    // Reserve fürs Löschen bleibt im Tank
const EINWEICH_FEIND_NAH = 60;    // m: Feuerdrache so nah → erst kämpfen
const EINWEICH_TORNADO_WERT = 0.3; // Wert eines trockenen heilen Hauses in der Schneise des Wassertornados
const LOESCH_ZIEL_SPIEL = 3 * Math.PI / 180;   // Spielraum über die scheinbare Hausgröße hinaus (zieltAuf)
const GLUT_HAUS_REICHweite = 80; // m: Feuer-KI weicht zum Glutsaugen aus

// ---- Verhaltens-Konstanten
const KAMPF_REICHE = 120;        // m: Gegner näher -> Kampf
const RUECKZUG_UNTEN = 30;       // Gesundheit: darunter Rückzug
const RUECKZUBIS_OBEN = 75;      // Gesundheit: bis dahin bleibt Rückzug
const MIN_DIST_UNTEREINANDER = 30;  // m Mindestabstand zwischen KIs
const KURV_REGLER = 1.7;         // Gain für den Kursregler
const NICK_REGLER = 2.5;
const NICK_GRENZE = 38 * Math.PI / 180;        // flug.js MAX_NICK
const NICK_GRENZE_STAND = 70 * Math.PI / 180;  // flug.js NICK_UNTEN_STAND (Schweben)
const TERRAIN_ABSTAND = 13;      // Mindesthöhe über Gelände im Cruise
const ANGRIFF_HOEHE = 11;        // m über First beim Angriffsflug

// ---- Kampf: unter dieser Distanz statt zielen auszuweichen (Dogfight).
// Wasser bleibt weiter weg (Reichweite 52 m), Feuer kämpft nah (33 m).
const ABBIEGEN_FEUER = 22;       // m (seit 10.12. ungenutzt – siehe KOPFAN_ABSTAND)
const KOPFAN_ABSTAND = 16;       // m: bei Frontalkurs darunter abdrehen
// Wunschabstand hinter dem Gegner: unter ~25 m wandert ein querender Gegner schneller durchs Blickfeld (25 m/s / Abstand)
// als ein Drache drehen kann (1,15 rad/s) – dort ist Zielen unmöglich
const VERFOLG_ABSTAND_FEUER = 32; // m – für beide gleich (Messung 10.12.: Wasser 36/52 m schoss Feuer klar ab)
const VERFOLG_ABSTAND_WASSER = 32;
const ZU_NAH = 14;               // m: darunter immer erst absetzen
const ABBIEGEN_WASSER = 34;      // m

// ---- Schwierigkeitsgrade (Zielfehler, Reaktionszeit, Ausweichen, Vorhalt)
// Claude 11.12. (Alex): auch am Haus – hausFehler = Zielfehler (rad) beim Anzünden/Löschen (alle reaktion s neu
// gezogen, wie im Luftkampf), schweben = Anteil der Zielhäuser, an denen die KI zum genauen Zielen schwebt.
// Gilt für ALLE KI-Drachen (Gegner und Gefährten) – jede Stufe bleibt in sich fair.
const SCHWIERIGKEIT = {
  leicht:  { greifen: 0.15, wehr: 1.8, halten: 1.5, loslassen: 13, fehler: 0.22, reaktion: 0.70, ausweichen: 0.15, vorhalt: 0.35, hausFehler: 0.10, schweben: 0.20 },
  normal:  { greifen: 0.40, wehr: 3.0, halten: 2.6, loslassen: 8, fehler: 0.10, reaktion: 0.35, ausweichen: 0.45, vorhalt: 0.70, hausFehler: 0.03, schweben: 0.35 },
  schwer:  { greifen: 0.65, wehr: 4.6, halten: 4.0, loslassen: 3, fehler: 0.03, reaktion: 0.15, ausweichen: 0.75, vorhalt: 1.00, hausFehler: 0.00, schweben: 0.35 },   // mehr Schweben half Feuer stärker (Stadt Ø 40 % statt 48 %)
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function wrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function erzeugeKI({ verwaltung, hohen, stadt, hoehlen, strahlen, quellen, katapult, tornado, dampf, griff, duell = null, holeEi }) {
  const kis = new Map();              // drachenId -> KI-Zustand
  // Etappe 5e: Modus-Verhalten (wer kümmert sich um die Stadt, Tornado-Wert im TDM)
  // Etappe 5f: holeEi() liefert das Ei-System (Modus Goldenes Ei)
  const kiFormat = erzeugeKiFormat({ verwaltung, hohen, stadt, quellen, hoehlen, holeEi });
  // Etappe 5c: Schubhebel-Kapselung (Gating, Automatik, Statistik)
  const schubRegler = erzeugeSchubRegler({
    holeFz: (dd) => flugZustand(dd),
    feindVon: (dd) => { const k = kis.get(dd.id); return k ? findeFeind(k, dd) : null; },
    hoehe: (x, z) => hohen.hill(x, z),
    holeAusweich: (dd) => { const k = kis.get(dd.id); return k ? k.hindernisSeite : 0; },
  });
  const hausReservierungen = new Map(); // hausId -> drachenId
  const warteschlange = [];           // geplante Einzelstart-Wellen
  let pausiert = false;
  let laufendeZeit = 0;
  // Zufälliger Auftakt (Claude 15.12., Alex: „Dass die Drachen erst später einen Tornado bilden? Ja, dann mach das.“):
  // Bisher begann jede Runde gleich – Feuer kreiste sofort für den ersten Tornado und flog sofort zum (geladenen)
  // Katapult. Dadurch schwang der Stadtzustand in jeder Runde im selben Takt, und bei 5 Minuten entschied der Zufall
  // des Abpfiff-Moments über den Sieg. Jetzt lost jede Runde je Seite aus, ab wann die KI VON SELBST ihren ersten
  // Tornado beginnt und ab wann sie zum ersten Mal zum Katapult fliegt (AUFTAKT_MIN … AUFTAKT_MAX Sekunden nach
  // Rundenbeginn). Nicht betroffen: der Ruf eines Menschen, ein selbst kreisender Mensch, ein Mensch am Katapult.
  let auftaktBereich = [AUFTAKT_MIN, AUFTAKT_MAX];
  let auftakt = null;         // { start, wasser, feuer, katapult } – Zeitpunkte (Spielzeit), ab denen die KI darf
  let auftaktOffen = true;    // wird beim Rundenbeginn (setzeModus) gesetzt, beim ersten Schritt ausgelost
  function loseAuftakt(zeit) {
    const [a, b] = auftaktBereich;
    // ohne Spanne (0 s, Tests/Vergleichsmessung) wird kein Zufall verbraucht – die Runde läuft dann Zug um Zug wie früher
    const los = () => zeit + a + (b > a ? Math.random() * (b - a) : 0);
    auftakt = { start: zeit, wasser: los(), feuer: los(), katapult: los() };
    auftaktOffen = false;
  }
  /** true, solange die KI mit `was` (wasser/feuer = Tornado der Seite, katapult) in dieser Runde noch nicht beginnen darf. */
  function auftaktLaeuft(was) {
    if (auftaktOffen || !auftakt) loseAuftakt(laufendeZeit);
    return laufendeZeit < auftakt[was];
  }

  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  // Eigene Scratch-Vektoren für die Kampfrechnung (anvisieren + Manöver
  // dürfen sich nicht in die Quere kommen)
  const _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3(), _k3 = new THREE.Vector3();
  const _maul = new THREE.Vector3();
  const _w1 = new THREE.Vector3(), _w2 = new THREE.Vector3();   // Scratch

  // ------------------------------------------------------------ Helfer

  /** Flugzustand des Drachen (letztes Ergebnis oder frische info()). */
  function flugZustand(d) {
    const fz = d.letztesErgebnis;
    if (fz && fz.pos) {
      return { pos: fz.pos, yaw: fz.yaw, pitch: fz.pitch, tempo: fz.tempo };
    }
    const i = d.flug.info();
    const yaw = -i.kurs * Math.PI / 180;
    return {
      pos: d.gruppe.position, yaw, pitch: i.nicken * Math.PI / 180, tempo: i.tempo,
    };
  }

  function vorwaerts(fz, out) {
    const cp = Math.cos(fz.pitch);
    return out.set(Math.sin(fz.yaw) * cp, Math.sin(fz.pitch), Math.cos(fz.yaw) * cp);
  }

  /** Höchste Gelände-/Wasserhöhe entlang des Kurses (Vorausschau). */
  function geländeVoraus(fz) {
    const fx = Math.sin(fz.yaw), fzv = Math.cos(fz.yaw);
    let max = 0;
    for (const d of [16, 32, 48, 64]) {
      const h = hohen.hill(fz.pos.x + fx * d, fz.pos.z + fzv * d);
      if (h > max) max = h;
    }
    const hJetzt = hohen.hill(fz.pos.x, fz.pos.z);
    if (hJetzt > max) max = hJetzt;
    return max;
  }

  /** Geschwindigkeit eines Drachen aus der Positions-Historie. Sprünge
   *  (Tests setzen Positionen zurück) verwerfen wir – sonst aimt die KI
   *  auf Fantasie-Ziele. */
  function aktualisiereTempoHistorie(ki, dt) {
    if (dt <= 0) return;
    for (const d of verwaltung.drachen) {
      if (!d.lebt) { ki.tempoHistorie.delete(d.id); continue; }
      const p = d.gruppe.position;
      let h = ki.tempoHistorie.get(d.id);
      if (!h) { h = { p: p.clone(), v: new THREE.Vector3() }; ki.tempoHistorie.set(d.id, h); continue; }
      _v.copy(p).sub(h.p);
      if (_v.length() > 4) {          // Sprung: nur Richtung/Tempo behalten ist
        h.v.set(0, 0, 0);             // unsicher -> Geschwindigkeit nullen
      } else {
        _v.multiplyScalar(1 / dt);
        h.v.lerp(_v, 0.25);
      }
      h.p.copy(p);
    }
  }

  function tempoVec(ki, id, out) {
    const h = ki.tempoHistorie.get(id);
    return out.copy(h ? h.v : _v3.set(0, 0, 0));
  }

  // ------------------------------------------------------------ Quellen

  /** Vorrat dieses Drachens (strahlen.js – derselbe wie beim Spieler). */
  function meinVorrat(d) {
    return strahlen ? strahlen.vorrat(d.id) : { tank: 1, glut: 1 };
  }

  /** Nächstes brennendes Haus (für Löschen / Glutsaugen). */
  /** Claude 11.12.: Steht zwischen Drache und Dach des Zielhauses ein anderes Haus (oder Mauerstück) im
   *  Strahlweg? Dann nicht sprühen – vorher traf die Hälfte des Lösch-Wassers die Häuser davor. */
  function schussbahnFrei(von, h) {
    const zx = h.position.x, zz = h.position.z, zy = h.position.y + h.hoehe * LOESCH_ZIEL_HOEHE;
    const dx = zx - von.x, dz = zz - von.z, dy = zy - von.y;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return true;
    for (const o of stadt.haeuser) {
      if (o === h || !o.halbmesser) continue;
      const t = ((o.position.x - von.x) * dx + (o.position.z - von.z) * dz) / len2;
      if (t <= 0 || t >= 1) continue;
      const ab = Math.hypot(o.position.x - (von.x + dx * t), o.position.z - (von.z + dz * t));
      if (ab > o.halbmesser) continue;
      if (von.y + dy * t < o.position.y + (o.hoehe || 0) + 0.5) return false;   // Strahl dort unter dem Dach
    }
    return true;
  }

  /** Alex 11.12.: Welches heile Haus sollte die Wasser-KI einweichen? Das am stärksten bedrohte (nah an einem
   *  lebenden Feuerdrachen; ohne Feuerdrachen: nah an der Feuerhöhle), das noch trocken ist und das kein anderer
   *  Wasserdrache gerade einweicht. */
  function findeEinweichHaus(ki, d) {
    const andere = new Set();
    for (const [, k2] of kis) if (k2 !== ki && k2.einweichHaus !== undefined && k2.zustand === "einweichen") andere.add(k2.einweichHaus);
    // beim gewählten Haus bleiben, bis es nass ist (sonst springt das Ziel mit jedem Feuerdrachen-Flug um)
    if (ki.einweichHaus !== undefined && !andere.has(ki.einweichHaus)) {
      const alt = stadt.haeuser.find(h => h.id === ki.einweichHaus);
      if (alt && (alt.zustand === "heil" || alt.zustand === "aufbau") && (alt.naesse || 0) < EINWEICH_ZIEL) return alt;
    }
    const feuerDrachen = verwaltung ? verwaltung.drachen.filter(x => x.lebt && x.art === "feuer" && x.team !== d.team) : [];
    const hoehle = hoehlen && hoehlen.hoehlen && hoehlen.hoehlen.feuer ? hoehlen.hoehlen.feuer.nest : null;
    let bestes = null, besteWertung = Infinity;
    for (const h of stadt.haeuser) {
      if (!h.brennbar || (h.zustand !== "heil" && h.zustand !== "aufbau")) continue;
      if ((h.naesse || 0) >= (ki.einweichHaus === h.id ? EINWEICH_ZIEL : EINWEICH_START)) continue;
      if (andere.has(h.id)) continue;
      const selbst = Math.hypot(h.position.x - d.gruppe.position.x, h.position.z - d.gruppe.position.z);
      if (selbst > LOESCH_REICHweite) continue;
      let bedroht = Infinity;
      for (const f of feuerDrachen) bedroht = Math.min(bedroht, Math.hypot(h.position.x - f.gruppe.position.x, h.position.z - f.gruppe.position.z));
      if (bedroht === Infinity) bedroht = hoehle ? Math.hypot(h.position.x - hoehle.x, h.position.z - hoehle.z) : 300;
      const wertung = bedroht + 0.6 * selbst - (ki.einweichHaus === h.id ? 40 : 0);   // beim Haus bleiben
      if (wertung < besteWertung) { besteWertung = wertung; bestes = h; }
    }
    ki.einweichHaus = bestes ? bestes.id : undefined;
    return bestes;
  }

  function findeBrennendesHaus(d, maxDist = Infinity) {
    let bestes = null, besteDist = Infinity;
    for (const h of stadt.haeuser) {
      if (!h.brennbar || h.zustand !== "brennt" || h.feuer <= 0.05) continue;
      const dist = Math.hypot(h.position.x - d.gruppe.position.x,
        h.position.z - d.gruppe.position.z);
      if (dist < besteDist && dist < maxDist) { besteDist = dist; bestes = h; }
    }
    return bestes;
  }

  // ------------------------------------------------------------ Hauswahl (Feuer)

  function hausFrei(hausId, d) {
    const wer = hausReservierungen.get(hausId);
    return wer === undefined || wer === d.id;
  }

  function reserviereHaus(ki, d, h) {
    if (ki.haus !== null && ki.haus !== h.id) hausReservierungen.delete(ki.haus);
    hausReservierungen.set(h.id, d.id);
    ki.haus = h.id;
    ki.hausZeit = laufendeZeit;
  }

  function gebenHausFrei(ki) {
    if (ki.haus !== null) hausReservierungen.delete(ki.haus);
    ki.haus = null;
  }

  function waehleHaus(ki, d) {
    let bestes = null, bestePunkte = Infinity;
    for (const h of stadt.haeuser) {
      if (h.zustand === "zerstoert" || h.zustand === "aufbau" || h.zustand === "brennt") continue;
      if (!h.brennbar) continue;   // keine Mauern/Tore/Türme, nur Häußer
      if (!hausFrei(h.id, d)) continue;
      const dist = Math.hypot(h.position.x - d.gruppe.position.x,
        h.position.z - d.gruppe.position.z);
      const punkte = dist * (0.8 + Math.random() * 0.5);   // Streuung verteilt
      if (punkte < bestePunkte) { bestePunkte = punkte; bestes = h; }
    }
    if (bestes) { reserviereHaus(ki, d, bestes); return bestes; }
    return null;
  }

  function hausFinden(ki, d) {
    if (ki.haus !== null) {
      const h = stadt.haeuser.find(x => x.id === ki.haus);
      if (h && h.zustand !== "zerstoert") return h;
      gebenHausFrei(ki);
    }
    return waehleHaus(ki, d);
  }

  // ------------------------------------------------------------ Gegner

  function findeFeind(ki, d) {
    // Priorität: wer mich grade trifft / getroffen hat
    if (d.letzteSchuetze !== null && laufendeZeit - d.letzterTrefferZeit < 8) {
      const s = verwaltung.finde(d.letzteSchuetze);
      if (s && s.lebt && s.phase !== "nest" && s.team !== d.team &&
          d.gruppe.position.distanceTo(s.gruppe.position) < KAMPF_REICHE + 20) {
        return s;
      }
    }
    let bester = null, besteDist = Infinity;
    for (const o of verwaltung.drachen) {
      if (o === d || !o.lebt || o.team === d.team || o.unverwundbar || o.phase === "nest") continue;      // im Nest ist niemand verletzbar
      const dist = d.gruppe.position.distanceTo(o.gruppe.position);
      if (dist < besteDist) { besteDist = dist; bester = o; }
    }
    return besteDist < KAMPF_REICHE ? bester : null;
  }

  // ------------------------------------------------------------ Ziellösung

  /**
   * Wasser: Abzugsrichtung für den Bogen gegen ein (bewegtes) Ziel –
   * Vorhersage-Ansatz (drei Iterationen):
   *   Zielpunkt = Ziel + zielVel·t (Vorhalt)
   *              + g·t²/2 (Steighöhe gegen die Schwerkraft)
   *              − dragVel·t·0.85 (Driftkompensation)
   * mit t = Distanz/Strahltempo aus der letzten Iteration.
   * Bewusst NICHTE Ballistik-Lösung: Der Wasserstrahl ist ein SCHAUER
   * (Emission in partikel.js streut Tempo ×0.8–1.3 und Richtung
   * ±0.3 rad) – die Streuung überdeckt jede feine Rechnung, entscheidend
   * ist nur, dass der Schauer auf den Gegner fällt.
   * Liefert die Abzugsrichtung (Einheitsvektor).
   */
  function strahlAnvisiere(art, von, nach, tempo, drachengeschw, zielVel) {
    const s = strahlTempo(tempo);
    const g = STRAHL_SCHWERKRAFT[art] || 0;
    const zx = zielVel ? zielVel.x : 0, zy = zielVel ? zielVel.y : 0,
          zz = zielVel ? zielVel.z : 0;
    let t = 0.5;
    let ax = nach.x - von.x, ay = nach.y - von.y, az = nach.z - von.z;
    for (let i = 0; i < 3; i++) {
      const dist = Math.hypot(ax, ay, az);
      t = Math.max(0.12, dist / s);
      const qx = nach.x + zx * t - drachengeschw.x * t * 0.85;
      const qy = nach.y + zy * t + 0.5 * g * t * t - drachengeschw.y * t * 0.85;
      const qz = nach.z + zz * t - drachengeschw.z * t * 0.85;
      ax = qx - von.x; ay = qy - von.y; az = qz - von.z;
    }
    const len = Math.hypot(ax, ay, az);
    if (len < 1e-6) return null;
    return _v3.set(ax / len, ay / len, az / len);
  }


  // ------------------------------------------------------------ Steuerung

  /**
   * Kurs-/Nickregler: steuert die Schnauze Richtung (zielYaw, zielPitch),
   * hält Geländeabstand und weicht anderen KIs aus.
   */
  function steuere(ki, d, fz, zielYaw, zielPitch, ausweichen, ohneTerrain, genau) {
    const kursFehler = wrap(zielYaw - fz.yaw);
    let kurve = clamp(kursFehler * KURV_REGLER, -1, 1);
    let nicken = clamp((zielPitch - fz.pitch) * NICK_REGLER, -1, 1);
    if (genau) {
      // Claude 11.12.: Die reine P-Regelung oben bleibt dauerhaft zu flach (flug.js macht aus nicken eine
      // ZIEL-Neigung nicken × Grenze → Gleichgewicht bei ~2/3 des Sollwinkels: −31° gewollt, −21° erreicht;
      // der Strahl ging übers Dach). Genau: Soll-Neigung direkt vorgeben (wie flug.js rechnet) + Restfehler.
      const langsam = typeof fz.tempo === "number" ? clamp(1 - fz.tempo / 15, 0, 1) : 0;
      const grenze = zielPitch < 0 ? NICK_GRENZE + (NICK_GRENZE_STAND - NICK_GRENZE) * langsam : NICK_GRENZE;
      nicken = clamp(zielPitch / grenze + (zielPitch - fz.pitch) * 1.2, -1, 1);
    }
    // Etappe 5c: enge Kurve (großer Kurswinkel zum Ziel) -> kurz Hebel zurück
    ki.zeit = laufendeZeit;
    if (Math.abs(kursFehler) > KI_KURVE_WINKEL &&
        laufendeZeit > (ki.kurvenBis || 0) + KI_KURVE_PAUSE) {
      ki.kurvenBis = laufendeZeit + KI_KURVE_DAUER;
    }

    // Mindesthöhe über Gelände (Vorausschau) – notfalls hochziehen
    // (ohneTerrain: z.B. Dichtflug über dem See zum Nachtanken)
    if (!ohneTerrain) {
      const gh = geländeVoraus(fz);
      const sicherheit = gh + TERRAIN_ABSTAND;
      if (fz.pos.y < sicherheit + 5) {
        nicken = Math.max(nicken, clamp(0.35 + (sicherheit + 5 - fz.pos.y) * 0.05, 0, 1));
      }
      // Bäume und Felsen (Etappe 4): 2 Punkte voraus in Bodyhöhe
      // vorausschauend prüfen; bei Treffer hochziehen (Kollision hat
      // flug.js jetzt auch für die Flügelknochen). Messung: 167 ->
      // 131 Treffer-Punkte in 90 s (pi-tests/28); kräftigeres Manöver
      // (mehr Punkte/höher) war in Messungen SCHLECHTER.
      if (typeof hohen.hindernis === "function" && fz.pos.y < 60) {
        const fx = Math.sin(fz.yaw), fzv = Math.cos(fz.yaw);
        ki.hindernisSeite = 0;
        for (const vv of [18, 34]) {
          _w1.set(fz.pos.x + fx * vv, fz.pos.y, fz.pos.z + fzv * vv);
          const hi = hohen.hindernis(_w1);
          if (!hi) continue;
          // Etappe 5c: zusätzlich SEITLICH ausweichen – die Seite mit dem
          // freien Punkt wählen (±14 m und ±26 m quer prüfen)
          let seite = 0, besteFreiheit = -1;
          for (const [s, vv2] of [[-1, 0], [1, 0], [-1, 1], [1, 1], [-1, 2], [1, 2]]) {
            const ab = 14 + vv2 * 12;
            _w2.set(fz.pos.x + fx * vv + fzv * ab * s, fz.pos.y,
                    fz.pos.z + fzv * vv - fx * ab * s);
            if (!hohen.hindernis(_w2)) {
              const freiheit = (s !== 0 ? 1 : 0) + vv2 * 0.2;
              if (freiheit > besteFreiheit) { besteFreiheit = freiheit; seite = s; }
            }
          }
          if (seite !== 0) {
            ki.hindernisSeite = seite;
            kurve = clamp(kurve + seite * 0.75, -1, 1);
          }
          nicken = Math.max(nicken, clamp(0.55 + (34 - vv) * 0.012, 0, 1));
          break;
        }
      }
    }

    // Häuser (Nachbesserung Etappe 4): die Flügel spannen ~18 m – mit
    // halber Spannweite und Dachhöhe planen. Mehrere Punkte voraus
    // (inkl. seitlich ±12 m) gegen stadt.kollidiert prüfen; bei Gefahr
    // kräftig steigen. NICHT bei ohneTerrain: die Tauchangriffe auf
    // Häuser brauchen bewusst diese Gegend (Messung: pi-tests/30).
    if (!ohneTerrain) {
      const fx = Math.sin(fz.yaw), fzv = Math.cos(fz.yaw);
      let gefahr = 0;
      for (const [vv, seit, dy] of [[26, 0, -5], [26, 12, 0], [26, -12, 0], [52, 0, -5]]) {
        _w1.set(fz.pos.x + fx * vv + Math.cos(fz.yaw) * seit, fz.pos.y + dy,
                fz.pos.z + fzv * vv - Math.sin(fz.yaw) * seit);
        if (stadt.kollidiert(_w1)) gefahr++;
      }
      if (gefahr > 0) nicken = Math.max(nicken, 1);
    }

    // Mindestabstand zu anderen KIs: seitlich ausweichen
    for (const [id, other] of kis) {
      if (id === d.id) continue;
      const o = verwaltung.finde(id);
      if (!o || !o.lebt) continue;
      _v.copy(o.gruppe.position).sub(d.gruppe.position);
      const dist = _v.length();
      if (dist > MIN_DIST_UNTEREINANDER || dist < 0.01) continue;
      const seit = _v.x * Math.cos(fz.yaw) - _v.z * Math.sin(fz.yaw);  // >0 = links
      const gewicht = 1 - dist / MIN_DIST_UNTEREINANDER;
      kurve = clamp(kurve + (seit > 0 ? -1 : 1) * 0.8 * gewicht + ki.noiseYaw * 0.2, -1, 1);
    }

    // Claude 23.12.: gegnerischen Tornados ausweichen (sie schaden jetzt spürbar; vorher flog die KI einfach hindurch)
    if (tornado) for (const t of tornado.tornados()) {
      if (t.art === d.art) continue;
      const tx = t.x - fz.pos.x, tz = t.z - fz.pos.z, dist = Math.hypot(tx, tz), weit = (t.radius || 14) * 1.5 + (ki.zustand === "tornadoSchuss" ? 8 : 40);      // wer ihn beschießt, weicht nur dem Rand aus
      if (dist > weit || dist < 0.01 || (tx * Math.sin(fz.yaw) + tz * Math.cos(fz.yaw)) / dist < -0.2) continue;      // liegt schon hinter mir
      const seit = tx * Math.cos(fz.yaw) - tz * Math.sin(fz.yaw);      // > 0 = links
      kurve = clamp(kurve + (seit > 0 ? -1 : 1) * 1.6 * (1 - dist / weit), -1, 1);
    }
    if (ausweichen) {
      kurve = clamp(kurve + ausweichen.seitlich * 0.6, -1, 1);
      nicken = clamp(nicken + ausweichen.hoch * 0.6, -1, 1);
    }
    return { kurve, nicken };
  }

  /** Ziel-Yaw/-Pitch für einen Weltpunkt. */
  /** Claude 11.12.: Zeigt die Nase (= Strahlrichtung) wirklich auf den Punkt? Die Wasser-KI sprühte beim
   *  Abdrehen nach dem Überflug (Nase bis 140° daneben) und beim Schweben, bevor die Nase unten war (Strahl
   *  übers Dach) – die Hälfte des Lösch-Wassers traf andere Häuser. Ein Mensch drückt erst ab, wenn er zielt. */
  function zieltAuf(fz, punkt, h) {
    const dx = punkt.x - fz.pos.x, dy = punkt.y - fz.pos.y, dz = punkt.z - fz.pos.z;
    const horiz = Math.max(Math.hypot(dx, dz), 0.001);
    const yawSoll = Math.atan2(dx, dz);
    const pitchSoll = Math.atan2(dy, horiz);
    // Grenze = scheinbare Breite/Höhe des Hauses aus dieser Entfernung + Spielraum (trifft der Strahl das Haus?)
    const tolY = Math.atan2(h.halbmesser * 0.9, horiz) + LOESCH_ZIEL_SPIEL;
    const tolP = Math.atan2(h.hoehe * 0.45, horiz) + LOESCH_ZIEL_SPIEL;
    let dYaw = fz.yaw - yawSoll;
    while (dYaw > Math.PI) dYaw -= 2 * Math.PI;
    while (dYaw < -Math.PI) dYaw += 2 * Math.PI;
    return Math.abs(dYaw) < tolY && Math.abs(fz.pitch - pitchSoll) < tolP;
  }

  function zielpunktWinkel(fz, punkt) {
    const dx = punkt.x - fz.pos.x, dy = punkt.y - fz.pos.y, dz = punkt.z - fz.pos.z;
    const horizontal = Math.max(Math.hypot(dx, dz), 0.001);
    return {
      yaw: Math.atan2(dx, dz),
      pitch: clamp(Math.atan2(dy, horizontal), -0.55, 0.6),
    };
  }

  // ------------------------------------------------------------ Zustände

  function zustandFeuerAnflug(ki, d, fz, eingabe) {
    const h = hausFinden(ki, d);
    if (!h) {
      // Kein freies Haus: über der Stadt kreisen
      ki.ziel = { typ: "stadt" };
      const r = 60;
      const a = laufendeZeit * 0.25;
      _v.set(Math.cos(a) * r, 55 + 8 * Math.sin(a * 0.7), Math.sin(a) * r);
      const w = zielpunktWinkel(fz, _v);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
      return;
    }
    // Zu lange im Anflug -> anderes Haus wählen (hält die KI-Drachen verteilt)
    if (ki.hausZeit > 0 && laufendeZeit - ki.hausZeit > 75) {
      gebenHausFrei(ki);
      const neues = waehleHaus(ki, d);
      if (!neues) { /* beim nächsten Schritt erneut versuchen */ }
    }
    const hAkt = ki.haus !== null
      ? stadt.haeuser.find(x => x.id === ki.haus) : null;
    if (!hAkt) { ki.zustand = "anflug"; return zustandFeuerAnflug(ki, d, fz, eingabe); }
    const firstY = hAkt.position.y + hAkt.hoehe;
    const dist = Math.hypot(hAkt.position.x - fz.pos.x, hAkt.position.z - fz.pos.z);
    ki.ziel = { typ: "haus", id: hAkt.id };
    if (dist > hAkt.halbmesser + 40 && laufendeZeit - ki.hausZeit < 60) {
      // Anflug: direkt neben dem Haus auf Angriffshöhe (früher: 70 m
      // entfernt – da ist der Drache im Kreis um das Haus gefallen)
      _v.copy(hAkt.position); _v.y = 0;
      if (_v.lengthSq() < 1) _v.set(1, 0, 0);
      _v.normalize().multiplyScalar(hAkt.halbmesser + 30);
      _v.x += hAkt.position.x; _v.z += hAkt.position.z;
      _v.y = firstY + ANGRIFF_HOEHE;
      ki.zustand = "anflug";
      const w = zielpunktWinkel(fz, _v);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.3, 0.4)));
    } else {
      // Nah genug – oder der Anflug dauert zu lange: angreifen
      ki.zustand = "angriff";
      ki.hausZeit = laufendeZeit;
    }
  }

  function zustandFeuerAngriff(ki, d, fz, eingabe, zeit) {
    const h = stadt.haeuser.find(x => x.id === ki.haus);
    if (!h) { ki.zustand = "anflug"; ki.haus = null; return zustandFeuerAnflug(ki, d, fz, eingabe); }
    // Haus brennt schon -> nächstes Haus (mehr Brände pro Ausflüge)
    if (h.zustand !== "heil") {
      gebenHausFrei(ki);
      ki.zustand = "anflug";
      return;
    }
    const firstY = h.position.y + h.hoehe;
    const dist = Math.hypot(fz.pos.x - h.position.x, fz.pos.z - h.position.z);
    // Etappe 5c: Anflug bremsen und vor dem Haus schweben (spucken)
    if (schwebAmZiel(ki, d, h, fz, eingabe, zeit)) return;
    if (dist < KI_ANFLUG_ABSTAND && schwebtBei(ki, h)) ki.schubWunsch = KI_ANFLUG_SCHUB;
    // Tauchziel JENSEITS des Hauses (aus Sicht des Drachen), unter
    // Firsthöhe – der Strahl schneidet das Dach; flippt nach dem
    // Überflug automatisch auf die andere Seite. (Die Variante mit
    // Standoff neben dem Haus funktionierte im Full-Round-Test nicht.)
    const rx = fz.pos.x - h.position.x, rz = fz.pos.z - h.position.z;
    const len = Math.hypot(rx, rz) || 1;
    _v2.set(h.position.x - (rx / len) * (h.halbmesser + 20), firstY - 2.5,
            h.position.z - (rz / len) * (h.halbmesser + 20));
    hausRauschen(ki, fz, _v2);   // Claude 11.12.: Zielfehler je Schwierigkeit
    const w = zielpunktWinkel(fz, _v2);
    Object.assign(eingabe, steuere(ki, d, fz, w.yaw,
      clamp(w.pitch, -0.45, 0.4), null, true));
    // Sprühen, solange über/nah am Haus und Glut reicht
    if (dist < h.halbmesser + 34 && fz.pos.y > firstY - 8 && meinVorrat(d).glut > 0.05) {
      eingabe.spucken = true;
    }
    // Erst aufgeben, wenn dem Zielhaus nichts passiert (oder es
    // wirklich viel zu dauert) – ein paar Tauchgänge brauchen ihre Zeit
    if ((zeit - ki.hausZeit > 60 && h.feuer < 0.03) || zeit - ki.hausZeit > 120) {
      gebenHausFrei(ki); ki.zustand = "anflug";
    }
  }

  /** Wasser-KI (Etappe 4): fliegt über brennende Häuser und löscht sie
   *  mit dem Wasserstrahl (Anflugmuster wie der Feuer-Angriff). */
  // ------------------------------------------------------------ Etappe 5c: Schweben am Ziel
  /**
   * Soll die KI (Löschen oder Zünden) vor dem Haus schweben?
   * Dann: Hebel auf 0 (Stillstand), Nase aufs Feuer, sprühen/spucken.
   * Abbruch (-> Hebel auf Reise): Haus nicht mehr das Ziel, Vorrat leer,
   * Ausdauer < KI_SCHWENKE_ABBRUCH, getroffen, Feind < KI_SCHWEBE_GEGNER m
   * (Feuer zusätzlich: eigener Drache in einer Dampfwolke).
   * @returns {boolean} true = wir schweben gerade (Eingabe ist gesetzt)
   */
  // Je Zielhaus einmal würfeln, ob diese KI dort schwebt (KI_SCHWEBE_CHANCE)
  function schwebtBei(ki, h) {
    const chance = ki.schwierigkeit && typeof ki.schwierigkeit.schweben === "number" ? ki.schwierigkeit.schweben : KI_SCHWEBE_CHANCE;
    if (!ki.schwebWahl || ki.schwebWahl.id !== h.id) ki.schwebWahl = { id: h.id, ja: Math.random() < chance };
    return ki.schwebWahl.ja;
  }
  /** Claude 11.12.: Zielfehler am Haus je Schwierigkeit – verschiebt den Zielpunkt seitlich/in der Höhe um den
   *  (alle reaktion s neu gezogenen) Fehlwinkel. Die KI glaubt, genau dorthin zu zielen. */
  function hausRauschen(ki, fz, p) {
    const f = ki.schwierigkeit ? ki.schwierigkeit.hausFehler || 0 : 0;
    if (f <= 0) return p;
    if (laufendeZeit >= (ki.hausRauschenBis || 0)) {
      ki.hausRauschenBis = laufendeZeit + ki.schwierigkeit.reaktion;
      ki.hausRauschenY = (Math.random() * 2 - 1) * f;
      ki.hausRauschenP = (Math.random() * 2 - 1) * f * 0.7;
    }
    const dx = p.x - fz.pos.x, dz = p.z - fz.pos.z, dh = Math.hypot(dx, dz) || 1;
    const quer = Math.tan(ki.hausRauschenY) * dh, hoch = Math.tan(ki.hausRauschenP) * dh;
    p.x += (dz / dh) * quer; p.z += (-dx / dh) * quer; p.y += hoch;
    return p;
  }
  function schwebAmZiel(ki, d, h, fz, eingabe, zeit) {
    if (!schwebtBei(ki, h)) return false;
    const feindArt = d.art === "wasser" ? "feuer" : "wasser";
    const dist = Math.hypot(h.position.x - fz.pos.x, h.position.z - fz.pos.z);
    if (dist > KI_SCHWEBE_ABSTAND + 14) return false;
    if (dist < KI_SCHWEBE_ABSTAND_MIN) return false;   // zu nah: in den Flammen
    const firstY0 = h.position.y + h.hoehe;
    // Zu hoch über dem Haus: erst absinken (Hebel Reise), dann schweben
    if (fz.pos.y > firstY0 + KI_SCHWEBE_HOEHE + 25) {
      ki.schubWunsch = KI_ANFLUG_SCHUB;
      return false;
    }
    // ---- Abbruchbedingungen
    if (d.art === "wasser" && h.zustand !== "brennt" &&
        !(ki.zustand === "einweichen" && (h.naesse || 0) < EINWEICH_ZIEL)) return false;
    if (d.art === "feuer" && h.zustand !== "heil" && h.zustand !== "aufbau") return false;
    const v = meinVorrat(d);
    if ((d.art === "wasser" ? v.tank : v.glut) <= 0.05) return false;
    if (ausdauerVon(d) < KI_SCHWENKE_ABBRUCH) return false;
    if (zeit - (d.letzterTrefferZeit || -1e9) < 0.6) return false;
    const feind = findeFeind(ki, d);
    if (feind && feind.gruppe.position.distanceTo(fz.pos) < KI_SCHWEBE_GEGNER) return false;
    // im Dampf nicht stehen bleiben – seit 14.12. schadet er beiden Seiten (Wasserdrachen weniger)
    if (dampf && typeof dampf.wirkungAn === "function" && dampf.wirkungAn(fz.pos) > 0.15) return false;
    // ---- Schwebe-Position: seitlich/oberhalb, NICHT in den Flammen
    ki.schubWunsch = 0;
    const firstY = h.position.y + h.hoehe;
    // Claude 11.12.: Wasser zielt auf die Hausmitte (statt knapp unter den First – das Wasser flog übers Dach
    // auf die Häuser dahinter); Feuer unverändert
    const zielW = zielpunktWinkel(fz, hausRauschen(ki, fz,
      _v2.set(h.position.x, d.art === "wasser" ? h.position.y + h.hoehe * LOESCH_ZIEL_HOEHE : firstY - 2, h.position.z)));
    Object.assign(eingabe, steuere(ki, d, fz, zielW.yaw,
      clamp(zielW.pitch, -1.1, 0.25), null, true, d.art === "wasser"));
    if (dist < 46 && fz.pos.y > firstY - 6 && (d.art !== "wasser" ||
        (schussbahnFrei(fz.pos, h) && zieltAuf(fz, _v2, h)))) {
      eingabe.spucken = true;
    }
    return true;
  }

  function zustandWasserLoeschen(ki, d, fz, eingabe, zeit, einweichen = false) {
    const h = einweichen ? findeEinweichHaus(ki, d) : findeBrennendesHaus(d, LOESCH_REICHweite);
    if (!h) { ki.zustand = "patrouille"; return; }
    const firstY = h.position.y + h.hoehe;
    ki.ziel = { typ: "brand", id: h.id };
    const dist = Math.hypot(fz.pos.x - h.position.x, fz.pos.z - h.position.z);
    // Etappe 5c: Anflug bremsen und vor dem Haus schweben
    if (schwebAmZiel(ki, d, h, fz, eingabe, zeit)) return;
    if (dist < KI_ANFLUG_ABSTAND && schwebtBei(ki, h)) ki.schubWunsch = KI_ANFLUG_SCHUB;   // Anflug bremsen
    if (dist < 60) {
      // Standoff-Flug seitlich neben dem Haus (Dach + 4 m, Flügel
      // bleiben außerhalb des Kastens) und von dort aufs Dach sprühen.
      ki.zustand = einweichen ? "einweichen" : "löschen";
      const rx = h.position.x - fz.pos.x, rz = h.position.z - fz.pos.z;
      const len = Math.hypot(rx, rz) || 1;
      // Claude 11.12. (Alex: „die KI soll direkt auf das Haus zielen“ – ein Mensch macht es so): im Anflug
      // DIREKT auf die Dachmitte zielen und nur dann sprühen. Vorher zielte sie 20 m HINTER das Haus –
      // 58 % ihres Wassers trafen nicht brennende Nachbarn. Erst kurz vor dem Haus (Überflug) auf den
      // Punkt dahinter wechseln, ohne Wasser, damit sie nicht ins Dach taucht.
      const direkt = dist > h.halbmesser + LOESCH_UEBERFLUG;
      if (direkt) hausRauschen(ki, fz, _v2.set(h.position.x, h.position.y + h.hoehe * LOESCH_ZIEL_HOEHE, h.position.z));   // Hausmitte: was danebengeht, trifft das Dach statt der Häuser dahinter
      else _v2.set(h.position.x + (rx / len) * (h.halbmesser + 20), firstY - 2.5,
                   h.position.z + (rz / len) * (h.halbmesser + 20));
      const w = zielpunktWinkel(fz, _v2);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw,
        clamp(w.pitch, -0.45, 0.4), null, true, direkt));
      // Claude 11.12.: Haus in Reichweite, aber nicht vor der Nase → Hebel zurück (enger drehen statt ums
      // Haus zu kreisen – mit 25 m/s ist der Wendekreis ~22 m). Bremsen, kein erzwungenes Schweben.
      if (direkt && dist < 60 && Math.abs(wrap(w.yaw - fz.yaw)) > Math.atan2(h.halbmesser, dist) + LOESCH_ZIEL_SPIEL) {
        ki.schubWunsch = Math.min(ki.schubWunsch, KI_BREMS_MIN);
      }
      if (direkt && dist < LOESCH_SPRUEH_ABSTAND && fz.pos.y > firstY - 8 && meinVorrat(d).tank > 0.05
          && schussbahnFrei(fz.pos, h) && zieltAuf(fz, _v2, h)) {
        eingabe.spucken = true;
      }
    } else {
      // Anflug: geradeaus auf das Haus, auf Löschhöhe über dem Dach
      // Claude 20.12.: Seit die Nester 48 m hoch am Berg liegen, kam die Wasser-KI in 57 m Höhe an, sank erst 130 m vor
      // dem Haus ab und war dann zu steil über dem Dach, um es anzuvisieren (gemessen: Flughöhe beim Einweichen 43–52 m
      // statt 20–26 m, in jedem zweiten Lauf nach 100 s noch kein nasses Haus). Jetzt sinkt sie auf einem Gleitpfad:
      // je Meter Entfernung höchstens 0,28 m über der Löschhöhe (GLEITPFAD).
      const anflugHoehe = dist < 130 ? firstY + 4 : Math.min(Math.max(45, Math.min(fz.pos.y, 70)), firstY + 4 + (dist - 130) * GLEITPFAD);
      const w = zielpunktWinkel(fz,
        _v2.set(h.position.x, anflugHoehe, h.position.z));
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw,
        dist > 60 ? clamp(w.pitch, -0.4, 0.3) : w.pitch, null, true));
    }
    // Tank fast leer -> erst nachtanken
    if (meinVorrat(d).tank < 0.08) { ki.zustand = "tanken"; ki.tankSeit = laufendeZeit; }      // ohne den Zeitstempel zählte der vorige Besuch und das Tanken brach sofort ab (24.12.)
  }

  // ---- Greifen (griff.js, Alex 23.12.2026)
  /** Gebunden: als Angreifer stürzen und kurz vor dem Boden loslassen, als Beute strampeln. */
  function griffSchritt(ki, d, fz, eingabe, dt, zeit) {
    if (griff.packt(d)) {
      ki.zustand = "greifen"; const h = fz.pos.y - Math.max(hohen.hill(fz.pos.x, fz.pos.z), 0);
      if (ki.griffFehler === null || ki.griffFehler === undefined) ki.griffFehler = (Math.random() * 1.6 - 0.6) * ki.schwierigkeit.loslassen;      // eher zu früh als zu spät
      eingabe.nicken = -1; ringeKi(ki, d, dt, ki.schwierigkeit.halten);
      if (h < griff.losHoehe(d) + ki.griffFehler && griff.taste(d.id) === "los") { ki.griffFehler = null; ki.hochBis = zeit + 1.3; }
    } else {
      ki.zustand = "gepackt"; ringeKi(ki, d, dt, ki.schwierigkeit.wehr);
    }
    return eingabe;
  }
  /** Ringen: takt Drücke je Sekunde, je Griff ±25 % (mal flinker, mal träger), beide im Wechsel links/rechts. */
  function ringeKi(ki, d, dt, takt, sys = griff) {
    if (!(ki.ringBis > laufendeZeit - 0.5)) { ki.ringLaune = 0.75 + Math.random() * 0.5; ki.ringAkk = 0; ki.ringSeite = 1; } ki.ringBis = laufendeZeit;
    ki.ringAkk += dt * takt * ki.ringLaune; while (ki.ringAkk >= 1) { ki.ringAkk -= 1; ki.ringSeite = -ki.ringSeite; sys.ringe(d.id, ki.ringSeite); }
  }
  /** Im Luftkampf: hinter dem Gegner? Dann ab und zu statt zu spucken von oben heran und zupacken. true = Eingabe ist gesetzt. */
  function lauere(ki, d, fz, eingabe, feind, zeit) {
    if (!griff || d.gesundheit < 40) return false;
    if (!(ki.lauerBis > zeit)) {
      if (zeit < (ki.lauerNaechst || 0) || !griff.darf(d) || !griff.lauerbar(d, feind)) return false;
      ki.lauerNaechst = zeit + 9; if (Math.random() > ki.schwierigkeit.greifen) return false;
      ki.lauerBis = zeit + 6; ki.lauerZiel = feind.id;
    }
    if (feind.id !== ki.lauerZiel || !griff.darf(d) || !griff.lauerbar(d, feind) && fz.pos.distanceTo(feind.gruppe.position) > 14) { ki.lauerBis = 0; return false; }
    if (griff.moeglich(d) === feind) { griff.taste(d.id); ki.lauerBis = 0; ki.griffFehler = null; return false; }
    const f = feind.letztesErgebnis || { yaw: 0, tempo: 20, pitch: 0 }, t = Math.min(1.2, fz.pos.distanceTo(feind.gruppe.position) / 40);
    _k1.copy(feind.gruppe.position); _k1.x += Math.sin(f.yaw) * f.tempo * t; _k1.z += Math.cos(f.yaw) * f.tempo * t; _k1.y += Math.sin(f.pitch) * f.tempo * t + 4.8;
    const w = zielpunktWinkel(fz, _k1); Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch, undefined, undefined, true)); ki.schubWunsch = 1; ki.schubNotfall = true; ki.ziel = { typ: "drache", id: feind.id };
    return true;
  }

  function zustandKampf(ki, d, fz, eingabe, feind, zeit) {
    if (feind && lauere(ki, d, fz, eingabe, feind, zeit)) return;
    if (!feind) { if (d.art === "wasser" || kiFormat.tdmKrieger(d)) zustandPatrouille(ki, d, fz, eingabe); else zustandFeuerAnflug(ki, d, fz, eingabe); return; }   // Ziel gerade verloren
    const fp = feind.gruppe.position;
    tempoVec(ki, feind.id, _k3);          // feindVel in _k3
    const dist = fz.pos.distanceTo(fp);
    ki.ziel = { typ: "drache", id: feind.id };

    // Vorhalt-Zielpunkt (Güte je Schwierigkeit)
    // Claude 23.12.: Den Vorhalt rechnet strahlAnvisiere aus der Geschwindigkeit des Ziels. Vorher kam er doppelt (hier und dort) –
    // die KI zielte auf querfliegende Gegner weit voraus. Die Güte je Schwierigkeit steckt jetzt in der angenommenen Geschwindigkeit.
    _k1.copy(fp);
    const vh = ki.schwierigkeit.vorhalt, zielTempo = { x: _k3.x * vh, y: _k3.y * vh, z: _k3.z * vh };

    // Anvisieren (das Maul liegt ~1 m vor der Körpermitte – für den
    // Anwinkel vernachlässigbar, hier mit der Körperposition gerechnet)
    let zielYaw, zielPitch;
    let aimOk = false;
    // Zielfehler je Schwierigkeit (alle reaktion s neu gezogen) – wirkt nur
    // auf die AIMLINIE (Zielfehler), nicht auf das Fliegen selbst
    if (laufendeZeit >= ki.noiseBis) {
      ki.noiseBis = laufendeZeit + ki.schwierigkeit.reaktion;
      ki.noiseYaw = (Math.random() * 2 - 1) * ki.schwierigkeit.fehler;
      ki.noiseNick = (Math.random() * 2 - 1) * ki.schwierigkeit.fehler * 0.7;
    }
    {
      // Drachengeschwindigkeit des Schützen (der Strahl erbt sie) – Wasser und Feuer gleich
      _k2.set(Math.sin(fz.yaw) * Math.cos(fz.pitch), Math.sin(fz.pitch),
        Math.cos(fz.yaw) * Math.cos(fz.pitch)).multiplyScalar(fz.tempo);
      // Claude 23.12.: aus dem MAUL zielen. Es sitzt gut 2 m über dem Körper, und der Strahl zeigt rund 9° tiefer als die Fluglage (Hals und
      // Kopf); die KI rechnete mit Körper und Flugrichtung und schoss zu tief. Steigendes Feuer glich das teils aus, fallendes Wasser nicht
      // (Team-Kampf 38 % Wasser; mit vertauschtem Strahl kippte es). Werte geglättet, weil Kopf und Hals im Flügeltakt nicken.
      const an = d.modell && d.modell.maulAnker;
      if (an && dist < 90) {
        an.updateWorldMatrix(true, false); an.getWorldPosition(_maul); const hoch = _maul.y - fz.pos.y; an.getWorldDirection(_maul); const nick = Math.asin(clamp(_maul.y, -1, 1)) - fz.pitch, g = ki.maulNick === undefined ? 1 : 0.08;
        ki.maulNick = (ki.maulNick || 0) + (nick - (ki.maulNick || 0)) * g; ki.maulHoch = (ki.maulHoch || 0) + (hoch - (ki.maulHoch || 0)) * g;
      }
      const dir = strahlAnvisiere(d.art, _maul.copy(fz.pos).setY(fz.pos.y + (ki.maulHoch || 0)), _k1, fz.tempo, _k2, zielTempo);
      if (dir) {
        zielYaw = Math.atan2(dir.x, dir.z);
        zielPitch = Math.asin(clamp(dir.y, -1, 1)) - (ki.maulNick || 0);
      }
    }
    // Zielfehler auf die Aimlinie addieren, dann sitzt die Augenlinie?
    if (zielYaw !== undefined) {
      zielYaw += ki.noiseYaw;
      zielPitch = clamp(zielPitch + ki.noiseNick, -0.6, 0.65);
      // Toleranz nach Zielgröße (Drache ~6 m) + Strahlbreite (Claude 10.12.: feste 0,22/0,30 rad waren zu eng)
      const tol = 0.13 + Math.atan(6 / Math.max(dist, 6));   // gleich für beide (Strahlen gleich breit)
      aimOk = Math.abs(wrap(zielYaw - fz.yaw)) < tol && Math.abs(zielPitch - fz.pitch) < tol * 1.2;
    }
    ki.entscheidDebug = { art: d.art, dist: +dist.toFixed(1), aimOk };

    // Manöver: Im Kampfbereich wird IMMER auf den Zielpunkt (AIM) gelenkt,
    // sonst kommt nie eine Schusslinie zustande. Unterhalb einer
    // typabhängigen Distanz (~70 % der Spuckweite) ist Zielen
    // aerodynamisch nicht mehr möglich (Drehrate > max. Kurve) – dort
    // biegt die KI ab. Der AIM ist leicht seitlich versetzt -> weiche
    // Bögen statt Stirn-an-Stirn.
    const winkelFeind = Math.atan2(fp.x - fz.pos.x, fp.z - fz.pos.z);
    // Abdrehen nur noch bei Frontalkurs (Gegner fliegt auf mich zu) und sehr nah – hinter einem Gegner bleibt die KI
    // dran und hält mit dem Hebel Abstand (Claude 10.12.: vorher drehte sie unter 22/34 m immer ab und traf kaum)
    const fv = Math.hypot(_k3.x, _k3.z) || 1;
    const kopfan = (_k3.x * (fz.pos.x - fp.x) + _k3.z * (fz.pos.z - fp.z)) / (fv * Math.max(dist, 0.01)) > 0.5;
    const sollAbbiegen = (kopfan && dist < KOPFAN_ABSTAND) || dist < ZU_NAH;
    if (sollAbbiegen && !ki.abbiegen) ki.orbit *= -1;
    ki.abbiegen = sollAbbiegen;
    if (sollAbbiegen) {
      const weg = _k2.set(fp.x + Math.sin(winkelFeind + ki.orbit * 1.9) * 40,
        fp.y + 8, fp.z + Math.cos(winkelFeind + ki.orbit * 1.9) * 40);
      const w = zielpunktWinkel(fz, weg);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
    } else if (zielYaw !== undefined) {
      Object.assign(eingabe, steuere(ki, d, fz, zielYaw, zielPitch));
    } else {
      // AIM unerreichbar (nur Wasser, sehr weit/steil): Gegner verfolgen
      const w = zielpunktWinkel(fz, fp);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
    }
    // Spucken, wenn die Augenlinie sitzt und der Vorrat reicht
    const weite = 46;   // wirksame Reichweite, für beide gleich (PLAN: beide ~45 m)
    const darfSpucken = (d.art === "feuer" ? meinVorrat(d).glut : meinVorrat(d).tank) > 0.05;
    if (aimOk && dist < weite && darfSpucken) {
      eingabe.spucken = true;
    }
    ki.entscheidDebug.aimYawFehler = zielYaw !== undefined ? +wrap(zielYaw - fz.yaw).toFixed(2) : null;
    ki.entscheidDebug.aimNickFehler = zielPitch !== undefined ? +(zielPitch - fz.pitch).toFixed(2) : null;
    ki.entscheidDebug.weite = weite;
    ki.entscheidDebug.darfSpucken = darfSpucken;
    ki.entscheidDebug.spucken = eingabe.spucken;
    // Ausweichen: getroffen oder Gegner sehr nah (mit Abklingzeit)
    const getroffen = zeit - d.letzterTrefferZeit < 0.3;
    if (zeit > ki.rollenBereit && (getroffen || (dist < 45 && Math.random() < 0.02))) {
      if (getroffen || Math.random() < ki.schwierigkeit.ausweichen) {
        eingabe.rolle = Math.random() < 0.5 ? -1 : 1;
        ki.rollenBereit = zeit + 3.0;
      } else {
        ki.rollenBereit = zeit + 0.8;
      }
    }
    // Rückwärts-Looping zum Ausweichen: von hinten verfolgt + beschossen,
    // genug Ausdauer/Höhe -> gelegentlich über Kopf aus dem Anflug tauchen
    // (ein Schritt langer Flanken-Impuls; die Flugphysik löst dann aus)
    if (getroffen && zeit > ki.loopBereit && d.flug.ausdauer() >= 0.6 && dist < 70 &&
        d.flug.info().bodenAbstand > 45 && Math.random() < 0.5) {
      const cp = Math.cos(fz.pitch);
      const fx = Math.sin(fz.yaw) * cp, fy = Math.sin(fz.pitch), fzDir = Math.cos(fz.yaw) * cp;
      const tx = (fp.x - fz.pos.x) / Math.max(dist, 0.01),
            ty = (fp.y - fz.pos.y) / Math.max(dist, 0.01),
            tz = (fp.z - fz.pos.z) / Math.max(dist, 0.01);
      if (fx * tx + fy * ty + fzDir * tz < -0.2) {   // Gegner im hinteren Halbraum
        eingabe.looping = true;
        ki.loopBereit = zeit + 14;
      }
    }
    // Absetzen mit Boost (Hebel vorn), wenn stark beschädigt und Gegner
    // nähert; heranboosten, wenn die Visierung sitzt aber die Wetta zu weit
    // ist (sonst pendelt die KI außerhalb der Spuckweite). Etappe 5c: Hebel.
    const weite2 = 46;
    // Etappe 5g: Träger-Jagd – mit Vollboost auf Schussabstand herankommen
    // (der Träger ist 15 % langsamer; aus 60 m hinterher pendeln reicht nicht)
    const jaeger = ki.jagdId !== null && ki.jagdId !== undefined;
    // Etappe 5c: Wer schwebt/langsam fliegt, ist ein leichte Ziel -> bei
    // Treffer sofort Boost und wegdrehen (Flucht darf die Ausdauer-Regel brechen)
    const selbstLangsam = ki.schubWunsch < KI_SCHUB_WERTE.SCHUB_REISE - 0.05 || fz.tempo < 12;
    if (getroffen && selbstLangsam) {
      ki.schubWunsch = 1; ki.schubNotfall = true;
      eingabe.kurve = -Math.sign(eingabe.kurve || ki.orbit || 1);
    } else if (d.gesundheit < 45 && dist < 50) {
      ki.schubWunsch = 1; ki.schubNotfall = true;
    } else if (jaeger && dist > 38 && dist < 120) {
      // Träger-Jagd: auf Schussabstand heranboosten
      ki.schubWunsch = 1; ki.schubNotfall = true;
    } else if (aimOk && dist > weite2 - 6 && dist > 20) {
      ki.schubWunsch = 1;
    } else if (!kopfan && dist < 70 && Math.abs(wrap(winkelFeind - fz.yaw)) < 1.2) {
      // Verfolgen: hinter dem Gegner auf Schussabstand bleiben (Hebel stufenlos, nicht unter den Schwebebereich)
      const soll = d.art === "feuer" ? VERFOLG_ABSTAND_FEUER : VERFOLG_ABSTAND_WASSER;
      ki.schubWunsch = clamp(KI_SCHUB_GRUND + (dist - soll) * 0.035, 0.3, 0.95);
    } else if (!getroffen && dist < KI_KAMPF_EIGEN_ABSTAND &&
        (feind.letztesErgebnis ? feind.letztesErgebnis.tempo : 25) < KI_KAMPF_EIGEN_SCHWACH &&
        ausdauerVon(d) >= KI_SCHUB_WERTE.SCHUB_SCHWEBEN) {
      // Gegner steht fast: mitgehen und aus dem Stand treffen
      ki.schubWunsch = 0;
    }
  }

  function zustandRueckzug(ki, d, fz, eingabe) {
    let zielPos;
    // Claude 10.12.: Feuer heilt über dem Lavafeld (gleich weit vom Markt wie der See) – vorher flog die Feuer-KI
    // zur 410 m entfernten Höhle; beide kreisen in Heilhöhe (8 m) mit gleichem Radius.
    const lava = d.art === "feuer" && quellen ? quellen.info().lavaspalte : null;
    if (d.art === "feuer" && lava) {
      zielPos = new THREE.Vector3(lava.x, lava.y + NACHTANK_HOEHE, lava.z);
      ki.ziel = { typ: "lavafeld" };
    } else if (d.art === "feuer") {
      const h = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen.feuer : null;
      zielPos = h ? h.ausgang : new THREE.Vector3(0, 80, -420);
      ki.ziel = { typ: "hoehle" };
    } else {
      const see = hohen.see;
      zielPos = new THREE.Vector3(see.x, NACHTANK_HOEHE, see.z);
      ki.ziel = { typ: "see" };
    }
    const dist = Math.hypot(zielPos.x - fz.pos.x, zielPos.z - fz.pos.z);
    if (dist > 45) {
      const w = zielpunktWinkel(fz, _v.set(zielPos.x, zielPos.y + 52, zielPos.z));
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
      ki.schubWunsch = (d.art === "feuer" ? meinVorrat(d).glut : meinVorrat(d).tank) > 0.3 && d.gesundheit < 40 ? 1 : KI_SCHUB_GRUND;      // Claude 23.12.: eigener Vorrat – vorher für beide der Wassertank, der ist bei Feuer immer voll: Feuer floh stets mit Vollgas
      if (ki.schubWunsch === 1) ki.schubNotfall = true;
    } else {
      // Über Ziel wartend kreisen (Erholung läuft über das Kampfsystem)
      const a = laufendeZeit * 0.4;
      const r = 30;
      const halt = _v.set(zielPos.x + Math.cos(a) * r, zielPos.y, zielPos.z + Math.sin(a) * r);
      // Heil-Kreisen lädt KEINEN Tornado (tornado.js) – sonst luden zwei heilende Wasser-KIs ungewollt einen auf
      const w = zielpunktWinkel(fz, halt);
      // Claude 22.12.: ohne Bodenabstand-Schutz (wie beim Tanken) – der zog die KI unter 18 m wieder hoch, geheilt wird aber
      // nur bis 12 m über der Quelle: Drachen kreisten bis zum Rundenende im Rückzug, ohne je zu heilen
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch, null, true));
    }
  }

  // Claude 10.12.: Heil-/Tank-Kreisen über der Quelle zählt nicht für den Tornado (nur gewolltes Kreisen)
  function setzeHeilkreis(d, zustand) { d.kreistNurZumHeilen = zustand === "rueckzug" || zustand === "tanken"; }

  // Etappe 5f: Ei-Modus – fliegt zum Ziel aus kiFormat.eiZiel(d) (ki-ei.js):
  // Träger ins eigene Nest, Jäger zum (gegnerischen) Träger, Sammler zum Ei.
  // Etappe 5g: der Sammler bremst und sinkt GEZIELT bis auf Ei-Höhe ab
  // (Schweben wie in 5c), bis er es hat – Befund 10.12.: sonst fliegen die
  // Drachen 20–120× am Ei vorbei, ohne zu sinken.
  function zustandEi(ki, d, fz, eingabe) {
    const ziel = kiFormat.eiZiel(d);
    if (!ziel) { zustandPatrouille(ki, d, fz, eingabe); return; }
    ki.ziel = { typ: "ei", name: ziel.name };
    const dist = Math.hypot(ziel.pos[0] - fz.pos.x, ziel.pos[2] - fz.pos.z);
    if (ziel.name === "ei" && ziel.hover && kiFormat.eiRolle(d) === "holen") {
      // Gezieltes Absinken: erst anfliegen, dann bremsen und auf Ei-Höhe
      // senken (Pickup < 6 m über dem Ei); ohneTerrain, damit die Terrain-
      // sicherheit (13 m) das Sinken nicht blockiert
      if (dist > 65) {
        // Anflug: geradeaus auf das Ei über dem Ei – OHNE Geländebremse:
        // das bergige Feuer-Gelände bremste den Anflug sonst systematisch
        // (Befund Messung 5g: Wasser gewann die Ei-Race fast immer). Kollisionen
        // fängt die Flugphysik ab; die letzte Senke (< 65 m) fliegt ohnehin
        // ohne Terrain.
        const w = zielpunktWinkel(fz,
          _v.set(ziel.pos[0], ziel.pos[1] + 8, ziel.pos[2]));
        Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch, null, true));
        ki.schubWunsch = dist < 100 ? 0.35 : KI_SCHUB_GRUND;   // Anflug bremsen
      } else if (dist > 4 || fz.pos.y - ziel.pos[1] > 5) {
        // Gezielter Sinkflug: langsamer Vorwärtsflug (Hebel 0,15 = 7 m/s,
        // kostet KEINE Ausdauer) mit der Nase aufs Ei – Schweben allein
        // kann NICHT sinken (Nicken im Stand ist nur Blickrichtung). Auch
        // über dem Ei bleibt etwas Vorwärts, damit der Drache nicht daneben
        // steht (Schweben ist ortsfest).
        ki.schubWunsch = 0.15;
        const w = zielpunktWinkel(fz,
          _v.set(ziel.pos[0], ziel.pos[1], ziel.pos[2]));
        Object.assign(eingabe, steuere(ki, d, fz, w.yaw,
          clamp(w.pitch, -0.7, 0.3), null, true));
      } else {
        // Über dem Ei: schweben, knapp darüber halten (Pickup < 6 m).
        // Ausdauer leer -> der Hebel springt zurück; der nächste Anlauf
        // kommt über die Rollenvergabe wieder.
        ki.schubWunsch = 0;
        const kreis = ziel.kreis || 3;
        const a = laufendeZeit * 0.5 * (ki.orbit || 1);
        const halt = _v.set(ziel.pos[0] + Math.cos(a) * kreis, ziel.pos[1],
          ziel.pos[2] + Math.sin(a) * kreis);
        const w = zielpunktWinkel(fz, halt);
        Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.7, 0.3), null, true));
      }
      return;
    }
    if (ziel.hover && dist < ziel.radius) {
      // Über Ziel kreisen (Begleitung/Warten). Der Nick-Winkel darf kräftig
      // nach unten zeigen, sonst hängt der Drache hoch über dem Ziel.
      const kreis = ziel.kreis || 8;
      const a = laufendeZeit * 0.5 * (ki.orbit || 1);
      const halt = _v.set(ziel.pos[0] + Math.cos(a) * kreis, ziel.pos[1], ziel.pos[2] + Math.sin(a) * kreis);
      const w = zielpunktWinkel(fz, halt);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.7, 0.3), null, true));
      ki.schubWunsch = KI_SCHUB_GRUND;   // Anflug bleibt im Reiseflug
    } else {
      const w = zielpunktWinkel(fz, _v.set(ziel.pos[0], ziel.pos[1], ziel.pos[2]));
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
    }
  }

  function zustandPatrouille(ki, d, fz, eingabe) {
    ki.ziel = { typ: "patrouille", pos: ki.patrouillePunkt.slice() };
    const dist = Math.hypot(ki.patrouillePunkt[0] - fz.pos.x, ki.patrouillePunkt[2] - fz.pos.z);
    if (dist < 30 || laufendeZeit - ki.patrouilleZeit > 25) {
      const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * 70;
      ki.patrouillePunkt = [Math.cos(a) * r, 42 + Math.random() * 25, Math.sin(a) * r];
      ki.patrouilleZeit = laufendeZeit;
    }
    const w = zielpunktWinkel(fz, _v.set(ki.patrouillePunkt[0], ki.patrouillePunkt[1],
      ki.patrouillePunkt[2]));
    Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
  }

  function zustandTanken(ki, d, fz, eingabe) {
    const v = meinVorrat(d);
    let zielPos, zielHoehe, ohneTerrain = true, name;
    if (d.art === "wasser") {
      const inf = quellen ? quellen.info() : null;
      const bp = stadt.brunnen ? stadt.brunnen.position : null;
      const distBrunnen = bp ? Math.hypot(bp.x - fz.pos.x, bp.z - fz.pos.z) : Infinity;
      if (bp && inf && inf.brunnen.vorrat > 0.1) {
        // Brunnen in der Stadt: nah genug und er hat noch Wasser
        zielPos = { x: bp.x, z: bp.z };
        zielHoehe = bp.y + 9;
        name = "brunnen";
      } else {
        const see = hohen.see;
        zielPos = { x: see.x, z: see.z };
        zielHoehe = NACHTANK_HOEHE;
        name = "see";
      }
    } else {
      // Feuer: erst brennende Häuser in Reichweite (Glut saugen),
      // sonst die Lavaspalte (Vorrat + Heilen)
      const haus = findeBrennendesHaus(d, GLUT_HAUS_REICHweite);
      const inf = quellen ? quellen.info() : null;
      if (haus && v.glut < 0.85) {
        zielPos = { x: haus.position.x, z: haus.position.z };
        zielHoehe = haus.position.y + haus.hoehe + 3;
        name = "haeuser";
      } else if (inf && inf.lavaspalte) {
        zielPos = { x: inf.lavaspalte.x, z: inf.lavaspalte.z };
        zielHoehe = inf.lavaspalte.y + 8;
        name = "lavaspalte";
      } else {
        const h = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen.feuer : null;
        const a = h ? h.ausgang : new THREE.Vector3(0, 60, -420);
        zielPos = { x: a.x, z: a.z };
        zielHoehe = a.y + 8;
        name = "feuerhoehle";
      }
    }
    ki.ziel = { typ: "quelle", name };
    const dist = Math.hypot(zielPos.x - fz.pos.x, zielPos.z - fz.pos.z);
    if (dist < 14) {
      // Über der Quelle: langsam kreisen, während quellen.js füllt
      const a = laufendeZeit * 0.5;
      const halt = _v.set(zielPos.x + Math.cos(a) * 5, zielHoehe, zielPos.z + Math.sin(a) * 5);
      const w = zielpunktWinkel(fz, halt);
      // Claude 24.12.: Schweben kann nicht sinken. Die KI blieb 13–14 m über der Quelle stehen, gefüllt wird nur bis 12 m (Feuer: 87 s geschwebt,
      // 1 s getankt). Jetzt sinkt sie mit wenig Schub auf Tankhöhe, schwebt erst dort und kreist langsam, wenn die Ausdauer knapp wird.
      const zuHoch = fz.pos.y > zielHoehe + 1, puste = d.flug.ausdauer ? d.flug.ausdauer() : 1;
      ki.tankPause = puste < 0.32 || (ki.tankPause && puste < 0.7);
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, zuHoch ? -0.7 : -0.35, 0.3), null, ohneTerrain));
      ki.schubWunsch = zuHoch ? 0.15 : ki.tankPause ? KI_TANKEN_SCHUB : 0;
      const wert = d.art === "wasser" ? v.tank : v.glut;
      const erschoepft = d.art === "wasser" && name === "brunnen"
        && quellen && quellen.info().brunnen.vorrat <= 0.02;
      if (wert >= TANKEN_OBEN || erschoepft) ki.tankBis = laufendeZeit;
    } else {
      // Anflug: aus der Ferne in Höhe, nah schon auf Tankhöhe senken
      const anflugHoehe = dist < 130 ? zielHoehe + Math.min(8, Math.max(0, (dist - 14) * 0.16)) : Math.min(Math.max(45, Math.min(fz.pos.y, 70)), zielHoehe + 8 + (dist - 130) * GLEITPFAD);   // Gleitpfad wie beim Löschen
      const w = zielpunktWinkel(fz, _v.set(zielPos.x, anflugHoehe, zielPos.z));
      Object.assign(eingabe, steuere(ki, d, fz, w.yaw,
        dist > 60 ? clamp(w.pitch, -0.4, 0.3) : w.pitch, null, ohneTerrain));
      if (dist < 45) ki.schubWunsch = KI_TANKEN_SCHUB;
    }
  }

  // ------------------------------------------------------------ Katapult (Etappe 5a)
  function katapultLohnt(ki, d) {
    const inf = katapult.info();
    if (!inf.bereit) return false;
    if (katapult.zielmodusAktiv() && inf.benutzer !== d.id) return false;
    if (ki.zustand === "katapult") return true;              // schon unterwegs: dabei bleiben
    if (auftaktLaeuft("katapult")) return false;             // zufälliger Auftakt: der erste Schuss erst nach der ausgelosten Zeit
    const p = d.gruppe.position, meine = Math.hypot(inf.x - p.x, inf.z - p.z);
    for (const [id, k] of kis) {
      if (id === d.id) continue;
      const o = verwaltung.finde(id);
      if (k.zustand === "katapult" && o && o.lebt && o.phase !== "nest") return false;            // ein anderer fliegt schon hin (Tote sperrten es, 24.12.)
      if (o && o.art === "feuer" && o.lebt && o.phase === "flug" &&
          Math.hypot(inf.x - o.gruppe.position.x, inf.z - o.gruppe.position.z) < meine) return false;   // der Nächste geht
    }
    const ziel = katapultZielWaehlen();
    if (!ziel) return false;
    const reise = (meine + Math.hypot(inf.x - stadt.markt.x, inf.z - stadt.markt.z)) / 25 + KATAPULT_ZIELZEIT;
    return kiFormat.katapultLohnt(ziel.punkte, ziel.punkte >= KATAPULT_LOHNT_FAKTOR * reise * KI_ZUENDRATE_JE_DRACHE);
  }

  /** Zielstelle mit den meisten heilen Häusern im Brandradius. */
  function katapultZielWaehlen() {
    const K = katapult.info().radius;   // aktueller Brandradius (abstimmbar)
    let bestes = null, bestePunkte = -1;
    for (const h of stadt.haeuser) {
      if (!h.brennbar || h.zustand !== "heil") continue;
      let punkte = 0;
      for (const o of stadt.haeuser) {
        if (!o.brennbar || o.zustand !== "heil") continue;
        if (Math.hypot(o.position.x - h.position.x, o.position.z - h.position.z) <= K) punkte++;
      }
      if (punkte > bestePunkte) { bestePunkte = punkte; bestes = h; }
    }
    if (!bestes) return null;
    return { x: bestes.position.x, z: bestes.position.z, punkte: bestePunkte };
  }

  function zustandKatapult(ki, d, fz, eingabe, zeit) {
    const inf = katapult.info();
    if (!inf.bereit) { ki.zustand = "anflug"; return; }
    if (d.phase === "geparkt") {
      // Parkposition: Ziel wählen und (kurz danach) feuern
      if (!ki.katapultZiel) ki.katapultZiel = katapultZielWaehlen();
      if (!ki.katapultZiel) { ki.zustand = "anflug"; return; }
      if (!ki.katapultSchussZeit) ki.katapultSchussZeit = zeit + 1;
      if (zeit >= ki.katapultSchussZeit) {
        const ok = katapult.feueren(ki.katapultZiel.x, ki.katapultZiel.z, d.id);
        ki.katapultZiel = null;
        ki.katapultSchussZeit = 0;
        if (ok) {
          katapult.verlasseZielmodus();   // Modus freigeben (Drache bleibt parken)
          ki.zustand = "anflug";
          // Nach dem Schuss hebt die KI nach ~1 s selbst ab
          d.abhebenZeit = zeit + 1;
        }
      }
      return;
    }
    // Anflug zum Katapult
    const K = katapult.konstanten;
    const dist = Math.hypot(inf.x - fz.pos.x, inf.z - fz.pos.z);
    ki.ziel = { typ: "katapult" };
    const w = zielpunktWinkel(fz, _v.set(inf.x, inf.y + 12, inf.z));
    Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.4, 0.3), null, true));
    // Etappe 5c: Anflug ohne Bremsen (der Katapult-Anflug braucht Tempo)
    ki.schubWunsch = 1;
    const bodenAbstand = fz.pos.y - Math.max(hohen.hill(fz.pos.x, fz.pos.z), 0);
    if (dist < K.KATAPULT_NAHE && bodenAbstand < K.KATAPULT_HOEHE) {
      // Etappe 5d: Fehlversuch abfangen (z. B. jemand anderes im Zielmodus):
      // nicht ewig vor dem Katapult hängenbleiben, sondern auf Lade-Zustand
      if (!katapult.oeffneZielmodus(d)) ki.zustand = "anflug";
    }
  }

  // ------------------------------------------------------------ Entscheidungen

  // ------------------------------------------------------------ Etappe 5b: Tornado
  /** Kreist die KI gleichsinnig über der eigenen großen Quelle (Ladung). */
  function kreisMit(ki, d, fz, eingabe) {
    const inf = quellen ? quellen.info() : null;
    const c = d.art === "wasser"
      ? { x: hohen.see.x, z: hohen.see.z, y: 16, r: 25 }
      : { x: inf.lavaspalte.x, z: inf.lavaspalte.z, y: inf.lavaspalte.y + 14, r: 25 };          // Kreis wie über dem See (23.12.)
    const kreisR = c.r || TORNADO_KREIS_RADIUS;
    // Kreisbahn: Winkel läuft stetig in EINER Richtung (kein Hin und Her).
    // Drehsinn an einen bereits kreisenden Verbündeten angleichen (sonst
    // Default: wie volle Kurve nach links = yaw steigt)
    if (ki.kreisPhase === undefined) {
      ki.kreisPhase = Math.atan2(fz.pos.z - c.z, fz.pos.x - c.x);
      let r = -1;
      if (tornado) {
        for (const id of tornado.storer(d.art)) {
          const k = tornado.kreist(id);
          if (k) { r = k > 0 ? -1 : 1; break; }
        }
      }
      ki.kreisRichtung = r;
    }
    // Claude 24.12.: Kreisen die anderen überwiegend andersherum, umdrehen (ein Mensch gibt den Drehsinn vor, unter KIs die kleinere Kennung)
    if (tornado) {
      let mit = 0, gegen = 0, vorgabe = false;
      for (const s of tornado.storer(d.art) || []) {
        const id = typeof s === "object" ? s.id : s, k = id === d.id ? 0 : tornado.kreist(id); if (!k) continue;
        if ((k > 0 ? -1 : 1) === ki.kreisRichtung) mit++; else { gegen++; const o = verwaltung.finde(id); if (id < d.id || (o && o.spieler)) vorgabe = true; }
      }
      if (gegen > mit && vorgabe) { ki.kreisRichtung *= -1; ki.kreisPhase = Math.atan2(fz.pos.z - c.z, fz.pos.x - c.x); }
    }
    ki.kreisPhase += ki.kreisRichtung * TORNADO_KREIS_GRAD * Math.PI / 180 * ki.dt;
    const halt = _v.set(c.x + Math.cos(ki.kreisPhase) * kreisR,
      c.y, c.z + Math.sin(ki.kreisPhase) * kreisR);
    // Deutlich vorgelagerten Kreispunkt anvisieren (ruhiger, stetiger Kurs)
    const vor = ki.kreisPhase + ki.kreisRichtung * 1.0;
    const visier = _v2.set(c.x + Math.cos(vor) * kreisR,
      c.y, c.z + Math.sin(vor) * kreisR);
    const w = zielpunktWinkel(fz, visier);
    Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.3, 0.3), null, true));
    // Etappe 5c: engerer Kreis über der Quelle (Hebel ~0,45)
    ki.schubWunsch = KI_TORNADO_SCHUB;
  }

  /** Gegner-KI greift kreisende Drachen an (Stören der Ladung). */
  // Claude 23.12.: Vorher ging JEDE KI auf „kampf“, ohne Gegner in Reichweite flog sie dann den Feuer-Anflug (auch Wasser!). Jetzt stört
  // genau einer: der nächste einsatzfähige Drache des Teams, bis STOER_WEITE – und er jagt wirklich den Kreisenden (ki.jagdId).
  function findeKreisenderFeind(ki, d) {
    if (!tornado) return null;
    let best = null, bd = STOER_WEITE;
    for (const id of tornado.storer ? tornado.storer(otherTeam(d.art)) : []) {
      const f = verwaltung.finde(id);
      if (!f || !f.lebt || f.unverwundbar) continue;
      const e = f.gruppe.position.distanceTo(d.gruppe.position);
      if (e < bd) { bd = e; best = f; }
    }
    if (!best) return null;
    for (const x of verwaltung.drachen) {
      if (x === d || x.team !== d.team || !x.lebt || x.phase !== "flug" || !kis.has(x.id) || x.gesundheit < 50) continue;      // Menschen zählen nicht (am Server heißen sie „fern“)
      if (x.gruppe.position.distanceTo(best.gruppe.position) < bd - 0.01) return null;      // ein Kamerad ist näher dran
    }
    return best;
  }
  function otherTeam(art) { return art === "wasser" ? "feuer" : "wasser"; }

  // Claude 24.12.: mit Spielraum – anfangen ab 30 % Vorrat, aufhören bei 5 %. Vorher sprang die KI mit leerem Vorrat jeden Schritt zwischen Beschuss und Tanken hin und her
  function tornadoInReichweite(ki, d) {
    const v = meinVorrat(d), vorrat = d.art === "wasser" ? v.tank : v.glut;
    if (vorrat < (ki.zustand === "tornadoSchuss" ? 0.05 : 0.3) || (ki.zustand === "tanken" && vorrat < TANKEN_OBEN)) return false;
    const p = d.gruppe.position;
    return tornado.tornados().some(t => Math.hypot(t.x - p.x, t.z - p.z) <= (t.art === d.art ? 90 : TORNADO_TORNADO_SCHUSS));
  }

  /** Tornado beschießen (gegner) oder stärken (eigen, in der Nähe). */
  function tornadoReaktion(ki, d, fz, eingabe) {
    if (!tornado) return false;
    const liste = tornado.tornados();
    if (!liste.length) return false;
    for (const t of liste) {
      const dist = Math.hypot(t.x - fz.pos.x, t.z - fz.pos.z);
      const eigener = t.art === d.art;
      const reichweite = eigener ? 90 : TORNADO_TORNADO_SCHUSS;
      if (dist > reichweite) continue;
      ki.ziel = { typ: "tornado", name: t.art };
      // Auf Towardhöhe neben dem Tornado halten und spucken
      const hoehe = 30;
      const seit = dist > 1 ? { x: (fz.pos.x - t.x) / dist, z: (fz.pos.z - t.z) / dist }
        : { x: 1, z: 0 };
      const halt = _v.set(t.x + seit.x * 24, hoehe, t.z + seit.z * 24);
      const w = zielpunktWinkel(fz, halt);
      // Claude 24.12.: weit weg erst heranfliegen (vor den Rand), nah dran zielen – und nur spucken, wenn der Strahl auch trifft. Vorher spuckte sie ab 130 m
      // ins Leere (Reichweite gut 45 m; nur 24 % der Schüsse gingen in Richtung Tornado) und kam mit leerem Vorrat an
      const radius = t.radius || 14, nah = dist - radius < 45;
      // vom gegnerischen Abstand halten: unter 20 m vor dem Rand abdrehen, ab 42 m wieder heran (sonst flog sie beim Zielen in ihn hinein)
      if (!eigener) ki.tornadoWeg = dist - radius < 20 || (ki.tornadoWeg && dist - radius < 42);
      if (!eigener && ki.tornadoWeg) {
        const weg = zielpunktWinkel(fz, _v2.set(fz.pos.x + seit.x * 60 - seit.z * 45, Math.max(hohen.hill(fz.pos.x, fz.pos.z), 0) + hoehe, fz.pos.z + seit.z * 60 + seit.x * 45));
        Object.assign(eingabe, steuere(ki, d, fz, weg.yaw, clamp(weg.pitch, -0.35, 0.35), null, true));
      } else if (!nah) Object.assign(eingabe, steuere(ki, d, fz, w.yaw, clamp(w.pitch, -0.35, 0.35), null, true));
      else {
        const zielW = zielpunktWinkel(fz, _v2.set(t.x, Math.max(hohen.hill(t.x, t.z), 0) + hoehe * 0.5, t.z));
        Object.assign(eingabe, steuere(ki, d, fz, zielW.yaw, zielW.pitch, null, true));
        const ab = Math.abs(Math.atan2(Math.sin(zielW.yaw - fz.yaw), Math.cos(zielW.yaw - fz.yaw)));
        ki.schubWunsch = KI_TANKEN_SCHUB;      // langsam: mehr Zeit zum Zielen
        eingabe.spucken = dist - radius < 38 && ab < Math.atan2(radius, Math.max(dist, 1)) + 0.08 && Math.abs(zielW.pitch - fz.pitch) < 0.5;
      }
      const v = meinVorrat(d);
      if ((d.art === "wasser" ? v.tank : v.glut) < 0.05) return false;
      return true;
    }
    return false;
  }

  /** Selbst-Kreis-Initiierung (ohne Spieler) nach NUTZEN (Claude 10.12., Alex: „nicht zwingen – der Tornado muss
   *  eine gute Option sein“): Wie viele Häuser lägen in seiner Schneise (Quelle → Markt → 160 m weiter)?
   *  Feuer zählt heile Häuser, Wasser brennende. Lohnt es (≥ TORNADO_WERT_MIN), fliegt die KI kreisen. */
  function tornadoWert(art) {
    const inf = quellen ? quellen.info() : null;
    const q = art === "wasser" ? hohen.see : (inf && inf.lavaspalte);
    if (!q) return 0;
    const m = stadt.markt, dx = m.x - q.x, dz = m.z - q.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    let wert = 0;
    for (const h of stadt.haeuser) {
      if (!h.brennbar) continue;
      const px = h.position.x - q.x, pz = h.position.z - q.z, t = px * ux + pz * uz;
      if (t < 0 || t > L + 160 || Math.abs(px * uz - pz * ux) > TORNADO_SCHNEISE + h.halbmesser) continue;
      if (art === "feuer" && (h.zustand === "heil" || h.zustand === "aufbau")) wert += kiFormat.hausGewicht();
      if (art === "wasser" && h.zustand === "brennt") wert += kiFormat.hausGewicht();
      // Alex 11.12.: der Wassertornado macht heile Häuser nass – das ist auch etwas wert (weniger als Löschen)
      if (art === "wasser" && (h.zustand === "heil" || h.zustand === "aufbau") && (h.naesse || 0) < EINWEICH_START) wert += EINWEICH_TORNADO_WERT;
    }
    return wert;
  }
  let alleinAbbrueche = 0, rueckkehren = 0;   // Zähler für Messung und Tests
  function tornadoQuelle(art) {
    const inf = quellen ? quellen.info() : null;
    return art === "wasser" ? hohen.see : (inf && inf.lavaspalte);
  }
  /** Ist dieser Mensch an der Quelle (nah = true) oder fliegt er gerade auf sie zu? Seine Absicht kennt man nicht –
   *  wer nah ist oder aus bis zu 450 m ziemlich genau auf die Quelle zuhält, gilt als „kommt (vielleicht) dazu“. */
  function menschKommt(x, c, nurAnflug) {
    if (!x.spieler || x.unverwundbar || !c || x.phase !== "flug") return false;
    const fz = flugZustand(x);
    const dx = c.x - fz.pos.x, dz = c.z - fz.pos.z, weit = Math.hypot(dx, dz);
    if (weit < TORNADO_MENSCH_NAH) return !nurAnflug;
    if (weit > TORNADO_ANFLUG_WEIT || !(fz.tempo > 5)) return false;
    return (Math.sin(fz.yaw) * dx + Math.cos(fz.yaw) * dz) / weit >= TORNADO_ANFLUG_COS;
  }
  /** Wie viele Teamkameraden (ohne d selbst) machen beim Tornado mit? Wer schon kreist, wer als KI gerade zum
   *  Kreisen fliegt (d.tornadoAbsicht) und ein Mensch, der an der Quelle ist oder auf sie zufliegt (menschKommt). */
  function tornadoMitstreiter(d) {
    const kreisend = new Set(tornado.storer(d.art) || []);
    const c = tornadoQuelle(d.art);
    let n = 0;
    // Tornado-Ruf (13.12.): Solange der Ruf gilt, zählt jeder fliegende Mensch des Teams als „kommt“ – er hat gerufen
    // bzw. den Ruf gesehen; die KI wartet an der Quelle auf ihn
    const ruf = !!(tornado.rufAktiv && tornado.rufAktiv(d.art));
    for (const x of verwaltung.drachen) {
      if (x === d || !x.lebt || x.team !== d.art) continue;
      if (kreisend.has(x.id) || x.tornadoAbsicht || menschKommt(x, c, false) ||
          (ruf && x.spieler && !x.unverwundbar && x.phase === "flug")) n++;
    }
    return n;
  }
  /** Fliegt gerade ein menschlicher Teamkamerad auf die Quelle zu (noch nicht dort)? */
  function menschImAnflug(d) {
    const c = tornadoQuelle(d.art);
    return verwaltung.drachen.some(x => x !== d && x.lebt && x.team === d.art && menschKommt(x, c, true));
  }
  /** Läuft bei einem KI-Kameraden gerade ein Kreis-Versuch mit Restzeit? Dann dessen Ende (sonst 0). */
  function kameradVersuchBis(d, zeit) {
    let bis = 0;
    for (const x of verwaltung.drachen) {
      if (x === d || !x.lebt || x.team !== d.art || !x.tornadoAbsicht) continue;
      const k = kis.get(x.id);
      if (k && (k.tornadoBis || 0) > zeit + 1) bis = Math.max(bis, k.tornadoBis);
    }
    return bis;
  }
  function kreisWuenschen(art) {
    if (!tornado || !verwaltung) return false;
    if (auftaktLaeuft(art)) return false;   // zufälliger Auftakt: der erste eigene Tornado erst nach der ausgelosten Zeit
    // Claude 12.12. (Alex: „Es soll im KI-Verhalten keinen Unterschied geben, ob ein Mensch dabei ist oder nicht“):
    // Früher begann die KI nie selbst, solange ein Mensch im Team lebte – das Team des Spielers bekam dann nur
    // Tornados, wenn ER kreiste, während das reine KI-Team sie von selbst startete. Jetzt zählt nur der Nutzen.
    return kiFormat.tornadoLohnt(art, tornadoWert(art));   // Bewertung in Punkten des Modus (ki-modus.js)
  }

  // ------------------------------------------------------------ Etappe 5g: Feuerball abfangen
  /** Flugposition des Feuerballs zur Zeit t (Spiegel von katapult.js feuerballPos). */
  function feuerballPunkt(v, n, t) {
    return {
      x: v[0] + (n[0] - v[0]) * t,
      y: v[1] + (n[1] - v[1]) * t + 130 * 4 * t * (1 - t),
      z: v[2] + (n[2] - v[2]) * t,
    };
  }

  /** Will ein Wasser-Bot abfangen? Nur wenn es OHNEHIN nahe der Flugbahn ist
   *  (< 60 m von einem prognostizierten Bahnpunkt) und den Punkt noch
   *  rechtzeitig erreicht – kein gezieltes Hinfliegen von weit weg. */
  function abfangZiel(ki, d, fz) {
    if (!katapult) return null;
    const inf = katapult.info();
    const fbl = inf.fb;
    if (!fbl || !fbl.length) return null;
    const f = fbl[0];
    for (let tt = f.t; tt <= 1.0001; tt += 0.03) {
      const t = Math.min(1, tt);
      const p = feuerballPunkt(f.v, f.n, t);
      const dx = p.x - fz.pos.x, dy = p.y - fz.pos.y, dz = p.z - fz.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 60) continue;                 // nicht ohnehin nahe der Flugbahn
      const zeitBis = (tt - f.t) * 3;          // FEUERBALL_DAUER = 3 s
      if (zeitBis < 0.2) continue;
      if (dist > zeitBis * 22 + 6) continue;   // schafft es nicht hin
      return { pos: [p.x, p.y + 2, p.z] };
    }
    return null;
  }

  function zustandAbfangen(ki, d, fz, eingabe) {
    const az = ki.abfangPunkt;
    if (!az) return;
    ki.ziel = { typ: "abfangen" };
    const w = zielpunktWinkel(fz, _v.set(az.pos[0], az.pos[1], az.pos[2]));
    Object.assign(eingabe, steuere(ki, d, fz, w.yaw, w.pitch));
    ki.schubWunsch = 1;   // Vollausdauer: jeder Meter zählt
  }

  /** Etappe 5g: ID des gegnerischen Trägers (Ei-Modus) oder null. */
  function feindTraegerId(team) {
    const sys = holeEi ? holeEi() : null;
    const inf = sys ? sys.info() : null;
    if (!inf || inf.zustand !== "getragen" || inf.traeger === null) return null;
    const t = verwaltung.finde(inf.traeger);
    if (!t || !t.lebt || t.team === team) return null;
    return inf.traeger;
  }

  /** Claude 23.12.: Tanken beginnt unter TANKEN_UNTEN und dauert bis TANKEN_OBEN. Vorher endete es, sobald der Vorrat wieder über
   *  TANKEN_UNTEN lag (keine Haltebedingung) – beide Seiten pendelten mit fast leerem Vorrat. Höchstens TANKEN_MAX s je Besuch. */
  function tanktWeiter(ki, wert, zeit) {
    if (zeit - (ki.tankBis || 0) <= 3) return false;
    if (ki.zustand !== "tanken") { if (wert >= TANKEN_UNTEN) return false; ki.tankSeit = zeit; return true; }
    if (wert >= TANKEN_OBEN) return false;
    if (zeit - (ki.tankSeit || zeit) > TANKEN_MAX) { ki.tankBis = zeit; return false; }
    return true;
  }
  function waehleZustand(ki, d, zeit) {
    ki.jagdId = null;   // Etappe 5g: Jagd-Ziel jedes Schritt neu
    // Etappe 5d (ganz nach vorn): Parkt der Drache am Katapult, bleibt der
    // Katapult-Zustand verpflichtend – sonst hängt er im Zielmodus fest
    // (Befund 5d: tornadoKreis/tornadoSchuss verdrängten ihn, er hob nie ab)
    if (ki.zustand === "katapult" && d.phase === "geparkt") return "katapult";
    // Etappe 5b: eigener Tornado aktiv? Dann nicht mehr kreisen (Aufladen
    // ist zwecklos) – die KI kehrt zu ihrer Aufgabe zurück
    // Claude 12.12. (Alex): in der Abklingzeit nach dem Zerfall lädt nichts – dann ebenfalls nicht kreisen
    const eigenTornadoAktiv = tornado &&
      (tornado.tornados().some(t => t.art === d.art) || (tornado.bereit && !tornado.bereit(d.art)));
    // Etappe 5b: Tornado-Kreis beibehalten (höchstens TORNADO_EPISODE_SEK je Versuch)
    if (ki.zustand === "tornadoKreis" && !ki.tornadoAn && !eigenTornadoAktiv &&
        zeit < (ki.tornadoBis || 0)) {
      // Claude 12.12. (Alex): Fehlen Mitstreiter und kommt TORNADO_ALLEIN_MAX s lang keiner dazu → abbrechen,
      // zurück an die Arbeit, TORNADO_PAUSE s kein neuer Versuch (vorher kreiste einer bis zu 55 s allein).
      const noetigJetzt = Math.ceil(verwaltung.drachen.filter(x => x.lebt && x.team === d.art).length / 2);
      if (1 + tornadoMitstreiter(d) >= noetigJetzt) ki.tornadoAlleinSeit = null;
      else if (ki.tornadoAlleinSeit === null || ki.tornadoAlleinSeit === undefined) ki.tornadoAlleinSeit = zeit;
      else if (zeit - ki.tornadoAlleinSeit > TORNADO_ALLEIN_MAX) {
        ki.tornadoBis = zeit; ki.tornadoZeit = zeit; ki.tornadoAbbruchZeit = zeit;
        ki.tornadoAlleinSeit = null; alleinAbbrueche++;
      }
    }
    if (ki.zustand === "tornadoKreis" && !ki.tornadoAn && !eigenTornadoAktiv &&
        zeit < (ki.tornadoBis || 0)) {
      const inf = quellen ? quellen.info() : null;
      const c = d.art === "wasser"
        ? { x: hohen.see.x, z: hohen.see.z }
        : (inf && inf.lavaspalte ? { x: inf.lavaspalte.x, z: inf.lavaspalte.z } : null);
      const fz = flugZustand(d);
      // Etappe 5d: Distanzgrenze raus – der Anflug zur (weit entfernten)
      // Lavaspalte darf die Episode nicht abreifen lassen (Befund 5d)
      if (c && d.lebt && d.phase === "flug") return "tornadoKreis";
    }
    // Etappe 5b: Tornado-Kreis über der eigenen Quelle (hoher Vorrang)
    if (ki.tornadoAn) {
      ki.tornadoAn = false;
      return "tornadoKreis";
    }
    // Etappe 5b: Tornado beschießen/stärken
    // Katapult-Modus beibehalten, solange der Drache dort parkt (siehe Anfang)
    // Rückzug hat Vorrang, solange stark beschädigt
    if (ki.zustand === "rueckzug") {
      return d.gesundheit >= RUECKZUBIS_OBEN ? (d.art === "feuer" && !kiFormat.tdmKrieger(d) ? "anflug" : "patrouille") : "rueckzug";
    }
    if (d.gesundheit < RUECKZUG_UNTEN) return "rueckzug";
    // Claude 23.12.: Tornado beschießen/stärken NUR in Reichweite und mit Vorrat, nach dem Rückzug (vorher ohne Reichweite: jeder lebende
    // Tornado riss alle ~0,5 s jede KI für einen Schritt aus ihrer Aufgabe und beendete dabei auch den Rückzug)
    // Claude 24.12.: nicht, wer das Goldene Ei trägt oder gerade holt
    const eiRolle = kiFormat.eiAktiv() ? kiFormat.eiRolle(d) : null;
    if (tornado && eiRolle !== "tragen" && eiRolle !== "holen" && tornadoInReichweite(ki, d)) return "tornadoSchuss";
    // Etappe 5g: Wasser fängt den Feuerball ab, wenn es ohnehin nahe der
    // Flugbahn ist (nur solange er fliegt; Vorrang vor Kampf/Stadt – der
    // Ball ist eine One-Shot-Chance)
    if (d.art === "wasser") {
      const az = abfangZiel(ki, d, flugZustand(d));
      if (az) { ki.abfangPunkt = az; return "abfangen"; }
    }
    // Etappe 5f: Goldenes Ei – Rollen je Lage (ki-ei.js); Vorrang vor Kampf-
    // Störung/Stadtlogik, sonst zerfällt die Ei-Mannschaft („kampf/drache“).
    // „stadt“ fällt in die normale Stadtlogik zurück.
    if (kiFormat.eiAktiv()) {
      const eiR = kiFormat.eiRolle(d);
      const vEi = meinVorrat(d);
      if (eiR === "tragen") return "ei";
      if (eiR === "holen") {
        return "ei";
      }
      if (eiR === "schirm") {
        // Etappe 5g: Gegner trägt → ALLE ihn jagen und beschießen
        // (Verfolgung mit Vorhalt wie im Luftkampf – der Träger ist 15 %
        // langsamer, Abfangen muss möglich sein)
        const trId = feindTraegerId(d.team);
        if (trId !== null) { ki.jagdId = trId; return "kampf"; }
        const feindEi = findeFeind(ki, d);
        // Begleiter greifen Gegner in der Nähe des Eis/des eigenen
        // Sammlers an (Luftkampf-Logik), statt nur mitzufliegen
        if (feindEi) return "kampf";
        // Claude 22.12.: im TDM und beim Ei tankt keine Seite – Wasser hatte den Brunnen mitten in der Stadt, Feuer müsste ohne
        // brennende Häuser bis zur Lava fliegen und fehlte so lange im Kampf
        return "ei";
      }
    }
    // Etappe 5b: Stören des gegnerischen Kreises hat Vorrang (Rückzug nicht)
    if (tornado) {
      const geg = findeKreisenderFeind(ki, d);
      if (geg) { ki.jagdId = geg.id; return "kampf"; }
    }
    const v = meinVorrat(d);
    // Der Stadtkampf ist die Aufgabe: löschen/zünden/tanken haben Vorrang
    // vor dem Drachenkampf (sonst bekämpfen sich beide Teams ewig und
    // die Stadt brennt nie – siehe Balancing in NOTIZEN.md).
    // Etappe 5b: Ausnahmen – Tornado-Kreis und Stören des gegnerischen Kreises
    // (Der Katapult-Benutzer hat Vorrang: sein Schusszyklus ist wertvoll)
    if (tornado && !eigenTornadoAktiv &&
        // Etappe 5d: Katapult-Benutzer ist immer ausgenommen (nicht nur wenn
        // bereit – sonst verlässt er mitten im Laden den Kreis und stört
        // die Ladung: Befund 5d, „Feuer lädt bis 25–38 % und bricht ab“)
        !(d.art === "feuer" && ki.zustand === "katapult")) {
      // Eigener Kreis-Start: nach Nutzen von selbst (mit oder ohne Mensch im Team); kreist ein Mensch, kommt
      // die KI in jedem Fall dazu
      const eigenStorer = tornado.storer(d.art) || [];
      const spielerKreis = (tornado.storer(d.art) || []).some(id => {
        const s = verwaltung.finde(id); return s && s.spieler;
      });
      const kiKreis = eigenStorer.length;
      const noetig = Math.ceil(verwaltung.drachen.filter(x => x.lebt && x.team === d.art).length / 2);
      // Kreis-Start:
      //  a) ein Spieler kreist -> die KI kommt dazu (sein Wunsch gilt, auch ohne Nutzen-Rechnung)
      //  b) sonst von selbst, wenn es sich lohnt (kreisWuenschen), frühestens TORNADO_PAUSE nach dem letzten Versuch
      //  c) ein KI-Kamerad hat gerade einen Versuch begonnen -> mitmachen bis zu DESSEN Ende, auch in der eigenen
      //     Pause (sonst verpassen sich zwei mit versetzten Pausen immer wieder) und auch kurz nach dem eigenen
      //     Abbruch: Kommt einem der Helfer entgegen, fliegt man gemeinsam zurück (Alex 12.12.)
      //  d) kurz nach dem eigenen Abbruch fliegt ein MENSCH auf die Quelle zu -> umkehren und mitkreisen
      //  e) ein Mensch des Teams hat den Tornado GERUFEN (Knopf/Taste T) -> wie a): die KI kommt in jedem Fall
      const abklingt = zeit < (ki.tornadoBis || 0);
      const gerufen = !!(tornado.rufAktiv && tornado.rufAktiv(d.art));
      const selbst = !abklingt && kreisWuenschen(d.art) && zeit - (ki.tornadoZeit || -1e9) > TORNADO_PAUSE;
      const kameradBis = !spielerKreis && !gerufen && !selbst ? kameradVersuchBis(d, zeit) : 0;
      const umkehr = !spielerKreis && !gerufen && !selbst && !(kameradBis > 0) &&
        zeit - (ki.tornadoAbbruchZeit ?? -1e9) < TORNADO_RUECKKEHR && menschImAnflug(d);
      if (kiKreis < noetig && (spielerKreis || gerufen || selbst || kameradBis > 0 || umkehr)) {
        ki.tornadoAn = true; ki.kreisPhase = undefined;      // Drehsinn je Versuch neu (galt sonst die ganze Runde, 24.12.)
        ki.tornadoBis = kameradBis > 0 ? kameradBis : zeit + TORNADO_EPISODE_SEK;
        ki.tornadoAlleinSeit = null;
        if (selbst && !spielerKreis && !gerufen) ki.tornadoZeit = zeit;
        if (umkehr) { rueckkehren++; ki.tornadoAbbruchZeit = -1e9; }
        return "tornadoKreis";
      }
    }
    // Etappe 5e: TDM-Krieger (ohne „Stadt zählt mit“: jeder) – sucht Gegner,
    // patrouilliert sonst (getankt wird im TDM nicht). Tornado/Katapult bleiben möglich.
    if (kiFormat.tdmKrieger(d)) {
      if (d.art === "feuer" && katapult && katapultLohnt(ki, d)) return "katapult";
      const feindKrieger = findeFeind(ki, d);
      if (feindKrieger) return "kampf";
      return "patrouille";
    }
    if (d.art === "wasser") {
      if (ki.zustand === "tanken" && tanktWeiter(ki, v.tank, zeit)) return "tanken";                    // angefangenes Tanken zu Ende bringen
      if (kiFormat.stadtArbeit(d) && findeBrennendesHaus(d, LOESCH_REICHweite) && v.tank > 0.05) return "löschen";
      if (tanktWeiter(ki, v.tank, zeit)) return "tanken";
      // Alex 11.12.: brennt nichts → bedrohte Häuser vorsorglich einweichen (außer ein Feuerdrache ist ganz nah)
      if (kiFormat.stadtArbeit(d) && v.tank > EINWEICH_TANK_MIN) {
        const feindNah = findeFeind(ki, d);
        const nah = feindNah && feindNah.gruppe.position.distanceTo(d.gruppe.position) < EINWEICH_FEIND_NAH;
        if (!nah && findeEinweichHaus(ki, d)) return "einweichen";
      }
    } else {
      // Katapult nach Nutzen (Claude 10.12., Alex: „nicht zwingen – es soll sich lohnen“): kein fester
      // Katapult-Drache, kein Warten; siehe katapultLohnt()
      if (katapult && katapultLohnt(ki, d)) return "katapult";
      if (tanktWeiter(ki, v.glut, zeit)) return "tanken";
      // Etappe 5e: im TDM mit „Stadt zählt mit“ zündet nur der Stadtkümmerer
      if (kiFormat.stadtArbeit(d) &&
          stadt.haeuser.some(h => h.brennbar && (h.zustand === "heil" || h.zustand === "aufbau"))) {
        return ki.zustand === "angriff" ? "angriff" : "anflug";
      }
    }
    const feind = findeFeind(ki, d);
    if (feind) return "kampf";
    return d.art === "wasser" ? "patrouille" : "anflug";
  }

  function entscheide(dt, zeit, d) {
    laufendeZeit = zeit;
    if (auftaktOffen) loseAuftakt(zeit);
    const ki = kis.get(d.id);
    const eingabe = { nicken: 0, kurve: 0, rolle: 0, spucken: false, looping: false,
      schub: KI_SCHUB_GRUND };
    d.tornadoAbsicht = false;   // wird unten gesetzt, solange diese KI zum Kreisen fliegt/kreist (HUD + Kameraden)
    if (!ki) return eingabe;

    // Pausiert: geradeaus fliegen, Terrain im Auge, keine Entscheidungen
    if (pausiert) {
      const fz = flugZustand(d);
      let nicken = clamp(fz.pitch / MAX_NICK, -1, 1);
      if (fz.pos.y - Math.max(hohen.hill(fz.pos.x, fz.pos.z), 0) < 12) nicken = 1;
      return { nicken, kurve: 0, rolle: 0, spucken: false, schub: KI_SCHUB_GRUND };
    }
    if (!d.lebt) return eingabe;
    // Katapult-Parkposition: der Katapult-Zustand wird weitergerechnet
    // (Ziel wählen + feuern); alle anderen Nicht-Flug-Phasen: keine Eingabe
    if (d.phase === "geparkt") {
      if (ki.zustand !== "katapult") {
        // Claude 22.12.: Katapult-Besuch ohne Schuss zu Ende (z. B. Ladung vom Wasser gelöscht) → wieder abheben. Vorher blieb der
        // Drache bis zum Rundenende dort sitzen und hielt den Zielmodus besetzt – niemand konnte mehr schießen
        if (!isFinite(d.abhebenZeit)) d.abhebenZeit = zeit + 1;
        return eingabe;
      }
    } else if (d.phase !== "flug") {
      if (ki.zustand === "katapult") { ki.zustand = "anflug"; ki.katapultZiel = null; ki.katapultSchussZeit = 0; }      // nach dem Tod neu entscheiden
      ki.zustand = ki.zustand || "anflug";
      return eingabe;
    }

    ki.dt = dt;
    aktualisiereTempoHistorie(ki, dt);
    // Etappe 5c: Hebel-Wunsch jedes Schritt neu (die Zustände setzen ihn)
    ki.zeit = zeit;
    ki.schubWunsch = KI_SCHUB_GRUND;
    ki.schubNotfall = false;
    ki.hindernisSeite = 0;

    const fz = flugZustand(d);
    if (duell && duell.imDuell(d)) { ki.zustand = "duell"; if (zeit > (ki.duellSchub || 0)) { ki.duellSchub = zeit + 0.5 + Math.random() * 0.7; ki.ringLaune = 0.45 + Math.random() * 1.1; ki.ringBis = zeit; if (!(ki.ringAkk >= 0)) { ki.ringAkk = 0; ki.ringSeite = 1; } }      // drückt in Schüben
      ringeKi(ki, d, dt, (ki.schwierigkeit.halten + ki.schwierigkeit.wehr) / 2, duell); eingabe.spucken = true;
      // liegt sie weit zurück, reißt sie sich manchmal los (je Duell einmal überlegt)
      const x = duell.von(d); if (ki.duellNr !== x) { ki.duellNr = x; ki.duellWeicht = Math.random() < 0.35; } if (ki.duellWeicht && (x.w === d ? x.p : 1 - x.p) < 0.24) duell.weiche(d.id, Math.random() < 0.5 ? 1 : -1); return eingabe; }
    if (griff && griff.gebunden(d)) return griffSchritt(ki, d, fz, eingabe, dt, zeit);
    if (ki.hochBis > zeit) { eingabe.nicken = 1; eingabe.schub = 1; ki.zustand = "kampf"; return eingabe; }      // nach dem Loslassen: abfangen
    const zustand = waehleZustand(ki, d, zeit);
    ki.zustand = zustand;
    setzeHeilkreis(d, zustand);
    d.tornadoAbsicht = zustand === "tornadoKreis";

    switch (zustand) {
      case "kampf": {
        // Etappe 5g: bei fester Jagd-ID (gegnerischer Träger) ist DER das Ziel
        const jagd = ki.jagdId !== null && ki.jagdId !== undefined
          ? verwaltung.finde(ki.jagdId) : null;
        zustandKampf(ki, d, fz, eingabe,
          (jagd && jagd.lebt) ? jagd : findeFeind(ki, d), zeit);
        break;
      }
      case "rueckzug":
        zustandRueckzug(ki, d, fz, eingabe);
        break;
      case "patrouille":
        zustandPatrouille(ki, d, fz, eingabe);
        break;
      case "ei":   // Etappe 5f: Goldenes Ei
        zustandEi(ki, d, fz, eingabe);
        break;
      case "abfangen":   // Etappe 5g: Feuerball abfangen
        zustandAbfangen(ki, d, fz, eingabe);
        break;
      case "tanken":
        zustandTanken(ki, d, fz, eingabe);
        break;
      case "löschen":
        zustandWasserLoeschen(ki, d, fz, eingabe, zeit);
        break;
      case "einweichen":   // Alex 11.12.: Nässe – vorsorglich einweichen
        zustandWasserLoeschen(ki, d, fz, eingabe, zeit, true);
        break;
      case "angriff":
        zustandFeuerAngriff(ki, d, fz, eingabe, zeit);
        break;
      case "katapult":
        zustandKatapult(ki, d, fz, eingabe, zeit);
        break;
      case "tornadoKreis":
        kreisMit(ki, d, fz, eingabe);
        break;
      case "tornadoSchuss":
        if (!tornadoReaktion(ki, d, fz, eingabe)) zustandFeuerAnflug(ki, d, fz, eingabe);
        break;
      default:
        zustandFeuerAnflug(ki, d, fz, eingabe);
    }

    // Vorrat leer -> nicht mehr spucken (derselbe Vorrat wie der Spieler)
    if (eingabe.spucken) {
      const v = meinVorrat(d);
      if ((d.art === "wasser" ? v.tank : v.glut) <= 0.02) eingabe.spucken = false;
    }
    // Etappe 5c: Schubhebel aus dem Wunsch (Gating + Automatik + Statistik)
    schubRegler.anwenden(eingabe, ki, d, dt);
    stuerze(ki, d, fz, eingabe, zustand, zeit);
    return eingabe;
  }

  /** Überschall-Sturzflug (flug.js: STURZ, Claude 25.12.2026): Fliegt ein Gegner weit unter ihr und ungefähr voraus, lässt sich die KI oft auf ihn hinabfallen und fängt über ihm ab; kommt
   *  sie hoch aus dem Gebirge, nimmt sie manchmal so den kurzen Weg ins Tal. Ohne diesen Entschluss stürzt eine KI nie (sturzflug: false), auch nicht mit Boost steil abwärts. */
  const STURZ_AUS = new Set(["kampf", "anflug", "patrouille", "löschen", "einweichen", "tornadoSchuss"]);
  function stuerze(ki, d, fz, eingabe, zustand, zeit) {
    const ueber = fz.pos.y - Math.max(hohen.hill(fz.pos.x, fz.pos.z), 0);
    if (ki.sturzBis > zeit) {
      if (STURZ_AUS.has(zustand) && ueber > 36 && fz.pos.y > ki.sturzTief) { eingabe.nicken = -1; eingabe.schub = 1; eingabe.rolle = 0; eingabe.looping = false; eingabe.sturzflug = true; return; }
      ki.sturzBis = 0; ki.fangBis = zeit + 0.9;
    }
    eingabe.sturzflug = false;
    if (ki.fangBis > zeit && fz.pitch < 0) { eingabe.nicken = 0.7; return; }
    if (ueber < 70 || !(zeit > (ki.sturzAb || 0)) || !STURZ_AUS.has(zustand) || d.flug.ausdauer() < 0.45) return;
    ki.sturzAb = zeit + 1; let tief = 0; const f = zustand === "kampf" ? findeFeind(ki, d) : null;
    if (f) { const p = f.gruppe.position, dx = p.x - fz.pos.x, dz = p.z - fz.pos.z, w = Math.hypot(dx, dz), winkel = Math.atan2(dx, dz) - fz.yaw;
      if (fz.pos.y - p.y < 28 || w > 120 || Math.abs(Math.atan2(Math.sin(winkel), Math.cos(winkel))) > 0.8 || Math.random() > 0.7) return; tief = p.y + 10;
    } else if (zustand === "kampf" || ueber < 85 || Math.random() > 0.35) return;
    ki.sturzBis = zeit + 3; ki.sturzTief = tief; ki.sturzAb = zeit + 14 + Math.random() * 16;
  }

  // ------------------------------------------------------------ Öffentliche API

  function neu({ art, schwierigkeit = "normal", pos, kurs, team }) {
    const schw = SCHWIERIGKEIT[schwierigkeit] || SCHWIERIGKEIT.normal;
    const d = verwaltung.hinzu({
      art, team: team || art, steuerung: "ki", pos, kurs,
      begrenztVorrat: true,   // Etappe 4: KI hat denselben Vorrat wie der Spieler
      eingabeFn: (dt, zeit, dd) => entscheide(dt, zeit, dd),
    });
    // Etappe 5a: KI startet im Nest und hebt nach 0–2 s selbst ab
    verwaltung.setzeNest(d, laufendeZeit);
    kiAnmelden(d, schw);
    return d.id;
  }

  /** KI-Zustand für einen Drachen anlegen (neu erzeugt oder übernommen). */
  function kiAnmelden(d, schw) {
    const art = d.art;
    const ki = {
      zustand: art === "feuer" ? "anflug" : "patrouille",
      ziel: null, schwierigkeit: schw,
      haus: null, hausZeit: -100,
      noiseBis: 0, noiseYaw: 0, noiseNick: 0,
      rollenBereit: 0, orbit: Math.random() < 0.5 ? -1 : 1, loopBereit: 0,
      tankBis: 0, dt: 1 / 60, brandZeit: -100, brandHaus: null,
      patrouillePunkt: [0, 50, 0], patrouilleZeit: -100,
      tempoHistorie: new Map(),
      // Etappe 5c: Schubhebel
      schubWunsch: KI_SCHUB_GRUND, schubNotfall: false, schub: KI_SCHUB_GRUND,
      kurvenBis: 0, zeit: 0, hindernisSeite: 0,
    };
    kis.set(d.id, ki);
    kiFormat.neuDrache(d);   // Etappe 5e: Rolle (Stadtkümmerer/Krieger) verteilen
  }

  /** Mehrspieler (Claude 10.12., Etappe 6c): die volle KI übernimmt einen bestehenden Spielerdrachen, dessen
   *  Verbindung weg ist – kämpft/löscht/zündet wie die anderen Bots. gibAb() gibt ihn zurück. */
  function uebernimm(d, schwierigkeit = "normal") {
    if (!d || kis.has(d.id)) return;
    d.steuerung = "ki";
    d.eingabeFn = (dt, zeit, dd) => entscheide(dt, zeit, dd);
    kiAnmelden(d, SCHWIERIGKEIT[schwierigkeit] || SCHWIERIGKEIT.normal);
    kis.get(d.id).uebernommen = true;
  }
  function gibAb(d) {
    if (!d) return;
    const ki = kis.get(d.id); if (ki) gebenHausFrei(ki);
    d.kreistNurZumHeilen = false; d.tornadoAbsicht = false;      // blieben sonst für den Rest der Runde am Spieler hängen (24.12.)
    schubRegler.entferne(d.id);
    kis.delete(d.id);
    kiFormat.entferne(d.id);
    d.eingabeFn = null;
  }

  function aktualisiere(zeit) {
    laufendeZeit = zeit;
    if (auftaktOffen) loseAuftakt(zeit);
    // Geplante Einzelstart-Wellen abarbeiten
    for (let i = warteschlange.length - 1; i >= 0; i--) {
      if (zeit >= warteschlange[i].zeit) {
        const e = warteschlange.splice(i, 1)[0];
        neu({ art: e.art, schwierigkeit: e.schwierigkeit });
      }
    }
  }

  function entferne(id) {
    const ki = kis.get(id);
    if (ki) {
      if (ki.haus !== null) hausReservierungen.delete(ki.haus);
      kis.delete(id);
    }
    kiFormat.entferne(id);
    schubRegler.entferne(id);
    return verwaltung.entferne(id);
  }

  function alleEntfernen() {
    for (const id of [...kis.keys()]) {
      // übernommene Spielerdrachen (Mehrspieler) nicht löschen, nur zurückgeben – der Server übernimmt sie neu
      if (kis.get(id).uebernommen) { const d = verwaltung.finde(id); gibAb(d); if (d) d.steuerung = "fern"; continue; }
      entferne(id);
    }
    warteschlange.length = 0;
  }

  function zustand(id) {
    const ki = kis.get(id);
    if (!ki) return null;
    return { zustand: ki.zustand, ziel: ki.ziel ? { ...ki.ziel } : null };
  }

  // Test-/Debug-Hilfen: Vorrat (Etappe 4: derselbe wie beim Spieler –
  // strahlen.js führt ihn je Drache; der virtuelle KI-Vorrat entfällt)
  function debug(id) {
    const ki = kis.get(id);
    return ki ? (ki.entscheidDebug || null) : null;
  }
  function vorrat(id) {
    const d = verwaltung.finde(id);
    return d && strahlen ? strahlen.vorrat(d.id) : null;
  }
  function setzeVorrat(id, o) {
    const d = verwaltung.finde(id);
    if (!d || !o || !strahlen) return false;
    strahlen.setzeVorrat(d.id, o);
    return true;
  }

  /** Etappe 5c: aktueller Schubhebel-Stand aller KI-Drachen. */
  function kiSchub() {
    const out = [];
    for (const [id, ki] of kis) {
      const d = verwaltung.finde(id);
      if (!d) continue;
      const fz = flugZustand(d);
      out.push({
        id, team: d.team, schub: +(ki.schub === undefined ? KI_SCHUB_GRUND : ki.schub).toFixed(2),
        tempo: +fz.tempo.toFixed(1),
        schwebt: !!(d.letztesErgebnis && d.letztesErgebnis.schwebt),
        zustand: ki.zustand, ausdauer: +ausdauerVon(d).toFixed(2),
      });
    }
    return out;
  }
  function kiSchubStatistik() { return schubRegler.statistik(); }

  return {
    aktualisiere, neu, entferne, alleEntfernen, zustand, vorrat, setzeVorrat, debug,
    // Etappe 5e: Modus-Verhalten (ki-modus.js)
    setzeModus: (o) => { auftaktOffen = true; return kiFormat.setzeModus(o); },   // Rundenbeginn: Auftakt neu auslosen
    /** Auftakt-Spanne in Sekunden (Tests/Messung; 0, 0 = wie früher sofort). Gilt ab sofort, auch für die laufende Runde. */
    setzeAuftakt: (min = AUFTAKT_MIN, max = AUFTAKT_MAX) => {
      auftaktBereich = [Math.max(0, min), Math.max(min, max)];
      if (!auftaktOffen) loseAuftakt(auftakt ? auftakt.start : laufendeZeit);   // sonst lost der erste Schritt der Runde
    },
    auftaktInfo: () => (auftakt ? { ...auftakt, jetzt: laufendeZeit, bereich: [...auftaktBereich] } : null),
    kiFormatDebug: kiFormat.debug,
    // Etappe 5f: Debug der Ei-Rollen
    eiDebug: (id) => { const dd = verwaltung.finde(id);
      return { aktiv: kiFormat.eiAktiv(), rolle: dd ? kiFormat.eiRolle(dd) : null,
        ziel: dd ? kiFormat.eiZiel(dd) : null }; },
    uebernimm, gibAb,   // Claude 10.12.: Mehrspieler-Ersatz-Bot
    kiSchub, kiSchubStatistik, schubStatistikReset: () => schubRegler.reset(),
    dracheVon: (id) => verwaltung.finde(id),
    pausiere: (an) => { pausiert = !!an; },
    // Einzelstart-Startwelle: anzahl Feuer-KIs, gestaffelt um abstand s
    starteEinzelspieler({ anzahl = 3, schwierigkeit = "normal", abstand = 2 } = {}) {
      for (let i = 0; i < anzahl; i++) {
        warteschlange.push({
          zeit: laufendeZeit + i * abstand, art: "feuer", schwierigkeit,
        });
      }
    },
    konstanten: { KAMPF_REICHE, RUECKZUG_UNTEN, RUECKZUBIS_OBEN, SCHWIERIGKEIT },
    // Debug (Etappe 5b)
    tornadoAlleinAbbrueche: () => alleinAbbrueche,
    tornadoRueckkehren: () => rueckkehren,
    tornadoDebug: () => ({ wasser: kreisWuenschen("wasser"), feuer: kreisWuenschen("feuer"),
      prozent: stadt.zustandsUebersicht().zustandProzent }),
    kiRoh: (id) => { const k = kis.get(id);
      return k ? { zustand: k.zustand, an: k.tornadoAn, bis: k.tornadoBis,
        zeit: k.tornadoZeit, jetzt: laufendeZeit,
        katZiel: k.katapultZiel || null, katSchuss: k.katapultSchussZeit || 0,
        phase: (verwaltung.finde(id) || {}).phase } : null; },
  };
}