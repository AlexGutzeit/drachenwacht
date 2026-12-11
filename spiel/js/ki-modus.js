// ki-modus.js – Etappe 5e: Modus-Verhalten der KI (Team-Death-Match).
//
// Aus ki.js ausgelagert (ki.js war ~1300 Zeilen zu groß). Diese Kapselung
// entscheidet:
//  - Wer kümmert sich um die Stadt? Im Stadtmodus jeder (aufgabe), im TDM
//    mit „Stadt zählt mit“ genau EIN Drache je Team (der zuerst erzeugte),
//    alle anderen sind Krieger (suchen Gegner, verfolgen, weichen aus –
//    die vorhandene Kampflogik in ki.js).
//  - Ziel-Verständnis (Claude 10.12., Alex: „Tornados nur, wenn es sich lohnt … Verständnis des Ziels“):
//    tornadoLohnt() bewertet einen Tornado in den PUNKTEN des Modus. Gegner in der Schneise zählen NICHT
//    (sie fliegen weiter).
// ki.js bindet das hier minimal ein (siehe setzeModus/stadtArbeit/tdmKrieger/
// tornadoGegnerWert). Gleichgewichts-Werte bleiben unangetastet.
// Etappe 5f: Modus „Goldenes Ei“ – Rollen/Ziele/Utilität liegen in ki-ei.js.
import { erzeugeKiEi } from "./ki-ei.js";

// ---- Konstanten (hier zum Abstimmen) ----
export const GEGNER_HAEUSER_WERT = 0;   // (Etappe 5e: 2) – Gegner in der Schneise zählen nicht (Alex 10.12.)
// Stadtmodus: Tornado lohnt ab so vielen Häusern in der Schneise (empirisch, Gleichgewicht 10.12.)
export const STADT_TORNADO_MIN_HAEUSER = 5;
// TDM: Tornado lohnt, wenn er den Stadtbonus um so viele Punkte verschiebt (≈ was zwei Drachen in der Zeit an
// Abschüssen holen würden). Bonus: je volle 10 % über/unter 50 % ein Punkt, höchstens 5 (wie modus.js).
export const TDM_TORNADO_MIN_PUNKTE = 2;
export const TDM_KATAPULT_MIN_PUNKTE = 1;   // ein Drache, ~35 s Ausflug
const TDM_BONUS_MAX = 5;        // wie modus.js (Alex 10.12.: halbiert)
const TDM_BONUS_SCHRITT = 10;   // % je Punkt
const SCHNEISE_HALB = 24;               // m halbe Breite (Spiegel von ki.js TORNADO_SCHNEISE)
const SCHNEISE_VERLAENGERT = 160;       // m über den Markt hinaus (Spiegel von ki.js)

export function erzeugeKiFormat({ verwaltung, hohen, stadt, quellen, hoehlen, holeEi }) {
  let info = { modus: "stadt", stadtZaehlt: true };
  // Ei-System kommt später (main.js) – lazy über holeEi()
  const eiProxy = { info: () => (holeEi && holeEi() ? holeEi().info() : null) };
  const kiEi = erzeugeKiEi({ verwaltung, stadt, hoehlen, ei: eiProxy });
  const rollen = new Map();   // drachenId -> "stadt" | "kampf"
  const jeTeam = { wasser: 0, feuer: 0 };

  function setzeModus({ modus = "stadt", stadtZaehlt = true } = {}) {
    // Alex 10.12.: jeder Modus ein Ziel – im TDM zählt die Stadt nie (Stadtbonus abgeschafft), Parameter wird ignoriert
    info = { modus: ["tdm", "ei"].includes(modus) ? modus : "stadt", stadtZaehlt: false };
    rollen.clear();
    jeTeam.wasser = 0;
    jeTeam.feuer = 0;
  }

  /** Rolle beim Erzeugen verteilen: TDM + „Stadt zählt mit“ -> der erste
   *  KI-Drache je Team ist der Stadtkümmerer, alle anderen Krieger. */
  function neuDrache(d) {
    let rolle = "stadt";
    if (info.modus === "tdm") {
      if (!info.stadtZaehlt) rolle = "kampf";
      else {
        const team = d.team === "feuer" ? "feuer" : "wasser";
        rolle = jeTeam[team] > 0 ? "kampf" : "stadt";
        jeTeam[team]++;
      }
    }
    rollen.set(d.id, rolle);
    return rolle;
  }

  function entferne(id) { rollen.delete(id); }

  function rolleVon(d) { return rollen.get(d.id) || "stadt"; }

  /** Darf/D soll diese Stadt-Arbeit tun (löschen/zünden)? */
  function stadtArbeit(d) {
    if (info.modus === "ei") return false;   // Alex 10.12.: beim Ei zählen nur die Eier – keine Stadtarbeit
    if (info.modus !== "tdm") return true;
    if (!info.stadtZaehlt) return false;
    return rolleVon(d) === "stadt";
  }

  /** Ist das ein reiner TDM-Krieger (Stadtarbeit hat einen anderen)? */
  function tdmKrieger(d) {
    if (info.modus !== "tdm") return false;
    return rolleVon(d) === "kampf";
  }

  /** Tornado-Wert-Zuschlag im TDM: lebende Gegner in der erwarteten
   *  Schneise (Quelle → Markt → 160 m weiter), je Gegner ≈ GEGNER_HAEUSER_WERT.
   *  Im Ei-Modus zählen Gegner ebenfalls NICHT (Alex 10.12.). */
  function tornadoGegnerWert(art) {
    if (info.modus !== "tdm") return 0;
    const inf = quellen ? quellen.info() : null;
    const q = art === "wasser" ? hohen.see : (inf && inf.lavaspalte);
    if (!q || !stadt.markt) return 0;
    const m = stadt.markt;
    const dx = m.x - q.x, dz = m.z - q.z, L = Math.hypot(dx, dz) || 1;
    const ux = dx / L, uz = dz / L;
    const gegnerArt = art === "wasser" ? "feuer" : "wasser";
    let anzahl = 0;
    for (const g of (verwaltung ? verwaltung.drachen : [])) {
      if (!g.lebt || g.team !== gegnerArt) continue;
      const px = g.gruppe.position.x - q.x, pz = g.gruppe.position.z - q.z;
      const t = px * ux + pz * uz;
      if (t < 0 || t > L + SCHNEISE_VERLAENGERT) continue;
      if (Math.abs(px * uz - pz * ux) > SCHNEISE_HALB) continue;
      anzahl++;
    }
    return anzahl * GEGNER_HAEUSER_WERT;
  }

  // Stadtbonus im TDM für eine Seite bei gegebenem Stadtzustand (wie modus.js)
  function bonus(team, prozent) {
    if (team === "wasser") return prozent > 50 ? Math.min(TDM_BONUS_MAX, Math.floor((prozent - 50) / TDM_BONUS_SCHRITT)) : 0;
    return prozent < 50 ? Math.min(TDM_BONUS_MAX, Math.floor((50 - prozent) / TDM_BONUS_SCHRITT)) : 0;
  }
  /** TDM: Punkte, die das Verschieben von `haeuser` Häusern (Feuer zündet, Wasser löscht) dieser Seite bringt. */
  function tdmPunkte(art, haeuser) {
    if (!info.stadtZaehlt) return 0;
    const n = stadt.haeuser.filter(h => h.brennbar).length || 1;
    const jetzt = stadt.zustandsUebersicht().zustandProzent;
    const nachher = Math.max(0, Math.min(100, jetzt + (art === "wasser" ? 1 : -1) * haeuser * 100 / n));
    const gegner = art === "wasser" ? "feuer" : "wasser";
    const gewinn = (bonus(art, nachher) - bonus(art, jetzt)) + (bonus(gegner, jetzt) - bonus(gegner, nachher));
    return gewinn;
  }
  /** Lohnt ein Tornado dieser Seite? haeuser = passende Häuser in seiner Schneise (Feuer heile, Wasser brennende). */
  function tornadoLohnt(art, haeuser) {
    if (info.modus === "ei") return kiEi.tornadoLohnt(art, haeuser);
    if (info.modus !== "tdm") return haeuser >= STADT_TORNADO_MIN_HAEUSER;
    return tdmPunkte(art, haeuser) >= TDM_TORNADO_MIN_PUNKTE;
  }
  /** Katapult: im Stadtmodus entscheidet ki.js (Häuser gegen Ausflugszeit); im TDM zählt der Stadtbonus;
   *  im Ei-Modus der Stadt-Anteil (× 0,6). */
  function katapultLohnt(haeuser, stadtmodusUrteil) {
    if (info.modus === "ei") return kiEi.katapultLohnt(haeuser);
    if (info.modus !== "tdm") return stadtmodusUrteil;
    return tdmPunkte("feuer", haeuser) >= TDM_KATAPULT_MIN_PUNKTE;
  }
  function hausGewicht() { return 1; }   // (alt, ungenutzt seit tornadoLohnt)

  return { setzeModus, neuDrache, entferne, stadtArbeit, tdmKrieger, tornadoGegnerWert, hausGewicht, tornadoLohnt, katapultLohnt,
    // Etappe 5f: Ei-Modus (ki-ei.js)
    eiAktiv: () => info.modus === "ei",
    eiRolle: (d) => (info.modus === "ei" ? kiEi.rolle(d) : null),
    eiZiel: (d) => (info.modus === "ei" ? kiEi.ziel(d) : null),
    debug: () => ({ ...info, rollen: [...rollen.entries()] }) };
}
