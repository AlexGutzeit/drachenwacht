// ki-schub.js – Etappe 5c: Schubhebel-Logik für die KI.
//
// Die KI fliegt seit Etappe 5c wie der Spieler mit dem Schubhebel:
// sie setzt immer `eingabe.schub` (0..1, bleibt stehen) und nie mehr
// `eingabe.boost`. Diese Kapselung übernimmt drei Dinge:
//
//   1. Ausdauer-Gating (Schweben/Boost nur mit Reserven; Flucht-Ausnahme)
//   2. Automatik über dem Grundstellung-Hebel: Bremsen bei Verfolgung
//      langsamer Gegner, Hebel zurück in engen Kurven, etwas weniger
//      Schub im Tiefflug
//   3. Statistik (Schweben/Bremsen/Boost-Anteil je KI seit Rundenbeginn)
//
// Die Zustände der KI (ki.js) geben nur einen WUNSCH-Hebelwert vor
// (`ki.schubWunsch`, `ki.schubNotfall`); hier wird daraus der tatsächliche
// Hebel. Alle abstimmbaren Zahlen stehen als Konstanten in dieser Datei.

import { SCHUB_SCHWEBEN, SCHUB_REISE, SCHUB_BOOST } from "./flug.js";

// ---- Grundstellung und Grenzen
export const KI_SCHUB_GRUND = SCHUB_REISE;   // Normalflug = Reisetempo (kostenlos)
export const KI_SCHWENKE_AUSDAUER = 0.30;    // Schweben nur ab dieser Ausdauer
export const KI_BOOST_AUSDAUER = 0.40;       // Boost nur ab dieser Ausdauer
export const KI_SCHWENKE_ABBRUCH = 0.15;     // Schweben beenden unter dieser Ausdauer

// ---- Bremsen bei Verfolgung (Gegner nah und langsamer)
export const KI_BREMS_ABSTAND = 60;          // m: darunter wird gebremst
export const KI_BREMS_TEMPO = 16;            // m/s: Gegner langsamer als das -> nachregeln
export const KI_BREMS_MIN = 0.30;            // Hebel-Grenze (nicht unter Schwebebereich)

// ---- Enge Kurven (großer Kurswinkel zum Ziel): kurz zurückschnehmen
export const KI_KURVE_WINKEL = 1.57;         // rad (~90°)
export const KI_KURVE_SCHUB = 0.40;
export const KI_KURVE_DAUER = 0.9;           // s, danach wieder Reise
export const KI_KURVE_PAUSE = 5;             // s: frühester nächsten Brems-Impuls

// ---- Tiefflug: Hebel etwas zurück, aber nur bei Hindernis-Ausweichung
//      (im freien Flug bleibt der Hebel auf Reise – sonst bremst die KI
//      dauernd und kommt zu langsam an; Messung Etappe 5c)
export const KI_TIEFFLUG_HOEHE = 45;         // m über Grund (Darüber: Reise)
export const KI_TIEFFLUG_SCHUB = 0.55;

// ---- Schweben am Ziel (Löschen/Zünden)
export const KI_SCHWEBE_ABSTAND = 26;        // m vor dem Haus (Auftrag: 20–30)
export const KI_SCHWEBE_ABSTAND_MIN = 18;    // m: näher geht nicht (Flammen)
export const KI_SCHWEBE_HOEHE = 10;          // m über First
export const KI_SCHWEBE_GEGNER = 35;         // m: Feind so nah -> abbrechen
// Schweben ist eine Möglichkeit, keine Pflicht (Alex 09.12.): je Zielhaus wird einmal gewürfelt, sonst
// Vorbeiflug wie vor Etappe 5c (ohne Anflugbremse). Für beide Seiten gleich – Stellschraube fürs Gleichgewicht.
export const KI_SCHWEBE_CHANCE = 0.35;

// ---- Kampf
export const KI_KAMPF_EIGEN_SCHWACH = 10;    // m/s: Gegner fast standing
export const KI_KAMPF_EIGEN_ABSTAND = 30;    // m

// ---- Anflug auf das Zielhaus (Löschen/Zünden): kurz bremsen
export const KI_ANFLUG_SCHUB = 0.6;
export const KI_ANFLUG_ABSTAND = 45;         // m (kurzer Bremsflug vor dem Zielhaus)

// ---- Quellen / Tornado
export const KI_TANKEN_SCHUB = 0.35;
export const KI_TORNADO_SCHUB = 0.45;        // engerer Kreis über der Quelle

export const SCHUB = { SCHUB_SCHWEBEN, SCHUB_REISE, SCHUB_BOOST };

/** Ausdauer eines Drachen (flug.js führt sie als `boost`). */
export function ausdauerVon(d) {
  if (!d) return 1;
  if (d.flug && d.flug.ausdauer) return d.flug.ausdauer();      // (info() rechnet dafür Boden und Lage mit)
  const i = d.flug && typeof d.flug.info === "function" ? d.flug.info() : null;
  return i ? i.boost : 1;
}

/**
 * SchubRegler: Gating + Automatik + Statistik.
 *
 * `holeFz(d)` liefert den Flugzustand ({pos, yaw, pitch, tempo}),
 * `feindVon(d)` den nächsten Gegner-Drachen (oder null),
 * `hoehe(x, z)` die Gelände-/Wasserhöhe (ki.js: hohen.hill),
 * `holeAusweich(d)` die seitliche Vorzugsrichtung der Hindernis-Ausweichung
 * (−1/+1 oder null) – kommt aus ki.js.
 */
export function erzeugeSchubRegler({ holeFz, feindVon, hoehe, holeAusweich = () => null }) {
  const stat = new Map();   // id -> {sekunden, schweb, langsam, boost}

  function eintrag(id) {
    let s = stat.get(id);
    if (!s) {
      s = { sekunden: 0, schweb: 0, langsam: 0, boost: 0, schub: KI_SCHUB_GRUND };
      stat.set(id, s);
    }
    return s;
  }

  /** Hebel anwenden (schreibt eingabe.schub, löscht eingabe.boost). */
  function anwenden(eingabe, ki, d, dt) {
    const fz = holeFz(d);
    let wunsch = typeof ki.schubWunsch === "number" ? ki.schubWunsch : KI_SCHUB_GRUND;
    const notfall = !!ki.schubNotfall;
    const ausdauer = ausdauerVon(d);

    // ---- Automatik (überschreibt den Wunsch nur, wenn er "schneller" ist)
    // a) Verfolgung langsamer Gegner: Hebel stufenlos zurücknehmen
    if (ki.zustand === "kampf" && !notfall && wunsch > KI_BREMS_MIN) {
      const feind = feindVon(d);
      if (feind && fz) {
        const dist = fz.pos.distanceTo(feind.gruppe.position);
        const feindTempo = feind.letztesErgebnis ? feind.letztesErgebnis.tempo : fz.tempo;
        if (dist < KI_BREMS_ABSTAND && feindTempo < KI_BREMS_TEMPO) {
          const gewicht = Math.min(1, (KI_BREMS_ABSTAND - dist) / KI_BREMS_ABSTAND);
          const gebremst = SCHUB_REISE - (SCHUB_REISE - KI_BREMS_MIN) * gewicht;
          wunsch = Math.min(wunsch, Math.max(KI_BREMS_MIN, gebremst));
        }
      }
    }
    // b) Enge Kurven: kurz zurück, dann wieder Reise
    if (ki.kurvenBis && (ki.zeit || 0) < ki.kurvenBis) {
      wunsch = Math.min(wunsch, KI_KURVE_SCHUB);
    }
    // c) Hindernis-Ausweichung: Seite wählen und im Tiefflug bremsen
    // c) Hindernis-Ausweichung: im Tiefflug (und nur dort) etwas zurück
    const seite = holeAusweich(d) || 0;
    if (seite !== 0 && fz && typeof hoehe === "function") {
      const überGrund = fz.pos.y - hoehe(fz.pos.x, fz.pos.z);
      if (überGrund < KI_TIEFFLUG_HOEHE + 20) {
        wunsch = Math.min(wunsch, KI_TIEFFLUG_SCHUB);
      }
    }

    // ---- Ausdauer-Gating
    if (!notfall) {
      if (wunsch < SCHUB_SCHWEBEN && ausdauer < KI_SCHWENKE_AUSDAUER) wunsch = KI_SCHUB_GRUND;
      if (wunsch >= SCHUB_BOOST && ausdauer < KI_BOOST_AUSDAUER) wunsch = KI_SCHUB_GRUND;
    }
    // Claude 24.12.: auch im Notfall nur boosten, solange Ausdauer da ist. Der Hebel blieb auf „Boost“ stehen, dabei erholt sich nichts – die KI flog den
    // Rest der Jagd ohne Boost und ohne Rolle
    if (ausdauer <= 0.03) ki.boostLeer = true; else if (ausdauer > 0.35) ki.boostLeer = false;
    if (ki.boostLeer && wunsch >= SCHUB_BOOST) wunsch = KI_SCHUB_GRUND;
    wunsch = Math.max(0, Math.min(1, wunsch));

    ki.schub = wunsch;
    eingabe.schub = wunsch;
    delete eingabe.boost;      // nie mehr der alte Boost-Knopf

    // ---- Statistik (nur während des Fluges zählt)
    if (d.phase === "flug" && dt > 0) {
      const s = eintrag(d.id);
      s.sekunden += dt;
      s.schub = wunsch;
      if (fz && fz.tempo < 6) s.schweb += dt;
      if (wunsch < SCHUB_REISE - 0.05) s.langsam += dt;
      if (wunsch >= SCHUB_BOOST) s.boost += dt;
    }
    return wunsch;
  }

  function statistik() {
    const out = {};
    for (const [id, s] of stat) {
      const n = Math.max(s.sekunden, 1e-6);
      out[id] = {
        sekunden: +s.sekunden.toFixed(1),
        schwebAnteil: +(s.schweb / n).toFixed(3),
        langsamAnteil: +(s.langsam / n).toFixed(3),
        boostAnteil: +(s.boost / n).toFixed(3),
        schub: +s.schub.toFixed(2),
      };
    }
    return out;
  }

  function reset() { stat.clear(); }

  function entferne(id) { stat.delete(id); }

  return { anwenden, statistik, reset, entferne,
    konstanten: { KI_SCHUB_GRUND, KI_SCHWENKE_AUSDAUER, KI_BOOST_AUSDAUER,
      KI_SCHWENKE_ABBRUCH, KI_BREMS_ABSTAND, KI_BREMS_TEMPO, KI_BREMS_MIN,
      KI_KURVE_WINKEL, KI_KURVE_SCHUB, KI_TIEFFLUG_SCHUB, KI_SCHWEBE_ABSTAND,
      KI_TANKEN_SCHUB, KI_TORNADO_SCHUB, KI_KURVE_PAUSE } };
}

