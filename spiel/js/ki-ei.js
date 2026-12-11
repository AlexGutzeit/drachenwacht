// ki-ei.js – Etappe 5f: KI-Verhalten im Modus „Goldenes Ei".
//
// Ziel-Verständnis in RundenPUNKTEN (Alex 10.12.): Ei abgeliefert = 50 Punkte;
// Stadt = Veränderung seit Rundenbeginn × 0,6 (Alex 10.12.; Wasser rettet/baut auf, Feuer zerstört; je bis 60).
// Tornado/Katapult werden nur nach Nutzen gestartet (kein Erzwingen);
// Tornado hilft beim Ei nicht – nur über den Stadt-Anteil. Gegner in der
// Schneise zählen NICHT.
//
// Rollen je Team (3 Drachen), NEU je Lage (nicht beim Erzeugen):
//  - Ei frei (Markt/Liegt): der Nächste fliegt hin ("holen"), der nächste
//    begleitet ("schirm"), der dritte kümmert sich um die Stadt ("stadt").
//  - Eigenes Team trägt: Träger ("tragen" – direkter Weg ins eigene Nest),
//    einer begleitet/schützt, einer Stadt.
//  - Gegner trägt: zwei jagen den Träger ("schirm"), einer Stadt.
// Beide Teams werden gleich behandelt.

const EI_PUNKTE = 50;                 // abgeliefertes Ei
const STADT_FAKTOR = 0.6;             // Punkte je Stadt-% (max. 60)
const EI_TORNADO_MIN_PUNKTE = 3;      // (ungenutzt seit 10.12. – siehe kipptStadt)
const EI_KATAPULT_MIN_PUNKTE = 1;

export function erzeugeKiEi({ verwaltung, stadt, hoehlen, ei }) {
  /** Punkte, die `art` aktuell durch die Stadt hat. */
  function stadtPunkte(art) {
    const p = stadt.zustandsUebersicht().zustandProzent;
    return (art === "wasser" ? p : 100 - p) * STADT_FAKTOR;
  }

  /** Punkte-Mehrwert von `haeuser` Häusern (Feuer zündet, Wasser löscht) für
   *  `art` – wie tdmPunkte, nur mit dem Stadt-Faktor 0,6. */
  function haeuserPunkte(art, haeuser) {
    const n = stadt.haeuser.filter(h => h.brennbar).length || 1;
    return haeuser * (100 / n) * STADT_FAKTOR;
  }

  // Regel (Alex 10.12.): Ablieferung gewinnt; ohne Ablieferung entscheidet die Stadt (ab 50 % Wasser). Ein Tornado bzw.
  // Katapult bringt also nur etwas, wenn er die Stadt über die 50-%-Grenze in die eigene Richtung schieben kann.
  function kipptStadt(art, haeuser) {
    const n = stadt.haeuser.filter(h => h.brennbar).length || 1;
    const p = stadt.zustandsUebersicht().zustandProzent, wirkung = haeuser * 100 / n;
    return art === "wasser" ? (p < 50 && p + wirkung >= 50) : (p >= 50 && p - wirkung < 50);
  }
  // Alex 10.12.: beim Ei zählen nur die Eier – Tornado und Katapult wirken nur auf Häuser, lohnen also nie
  function tornadoLohnt() { return false; }
  function katapultLohnt() { return false; }

  // ------------------------------------------------------------ Rollen
  // Etappe 5g: Hysterese für den Sammler – sonst pendelt die Rolle zwischen
  // den zwei nächsten Drachen und keiner sinkt zu Ende ab (Befund Messung 5g).
  const holer = { wasser: null, feuer: null };   // Team -> Drache-ID
  function lebendeTeamDrachen(team) {
    return verwaltung.drachen.filter(d => d && d.lebt && d.team === team &&
      d.phase === "flug" && !d.unverwundbar);
  }

  function eiInfo() { return ei ? ei.info() : null; }

  /** Rolle (dynamisch je Lage): "tragen" | "holen" | "schirm" | "stadt" | null. */
  function rolle(d) {
    const inf = eiInfo();
    if (!inf || inf.zustand === "abgeliefert") return null;
    const teamDrachen = lebendeTeamDrachen(d.team);
    if (!teamDrachen.some(x => x.id === d.id)) return null;   // Spieler etc.
    const traegerD = inf.traeger !== null ? verwaltung.finde(inf.traeger) : null;
    const traegerImTeam = !!(traegerD && traegerD.team === d.team);
    if (traegerD && traegerD.id === d.id) return "tragen";
    // Entfernung zum Ei (für „der Nächste fliegt hin")
    const dist = (x) => Math.hypot(x.gruppe.position.x - inf.pos[0], x.gruppe.position.z - inf.pos[2]);
    // Kandidaten ohne Träger, sortiert nach Entfernung
    const kandidaten = teamDrachen
      .filter(x => x.id !== inf.traeger)
      .sort((a, b) => dist(a) - dist(b));
    if (!kandidaten.length) return "stadt";
    if (traegerImTeam) return "schirm";   // alle schützen den eigenen Träger (Alex 10.12.: beim Ei zählen nur die Eier)
    // Claude 10.12.: Solange das Ei frei liegt oder der Gegner es trägt, kümmern sich ALLE ums Ei. Vorher ging der
    // Dritte in die Stadt – für Feuer hieß das Anzünden weit weg vom Ei, Wasser hatte zu Beginn nichts zu löschen und
    // blieb doch am Ei → 3 gegen 2 am Markt, Wasser nahm das Ei meist zuerst (Messung 40 Runden: Wasser 32 : 8).
    // Die Stadt entscheidet nur ohne Ablieferung, und abgeliefert wird fast immer.
    if (traegerD) return "schirm";   // Gegner trägt: alle jagen ihn
    // Ei liegt frei: der Nächste holt es, die anderen begleiten IHN (nicht das Ei – sonst konkurrieren alle um
    // denselben Punkt und niemand kommt nah genug ran, Befund Messung 5f).
    // Etappe 5g: solange der bisherige Sammler fliegt, bleibt er der Sammler
    // (keine Rollen-Pendelei auf halber Strecke).
    if (holer[d.team] !== null) {
      const h = verwaltung.finde(holer[d.team]);
      if (h && h.lebt && h.phase === "flug" && h.id !== inf.traeger) {
        return h.id === d.id ? "holen" : "schirm";
      }
      holer[d.team] = null;
    }
    if (kandidaten[0].id === d.id) { holer[d.team] = d.id; return "holen"; }
    return "schirm";
  }

  /** Ziel-Position [x, y, z] + Name für die Flugzustände in ki.js. */
  function ziel(d) {
    const inf = eiInfo();
    if (!inf) return null;
    const dist = (x) => Math.hypot(x.gruppe.position.x - inf.pos[0], x.gruppe.position.z - inf.pos[2]);
    const r = rolle(d);
    if (!r) return null;
    const nest = hoehlen.hoehlen[d.team] ? hoehlen.hoehlen[d.team].nest : null;
    if (r === "tragen" && nest) {
      return { name: "nest", pos: [nest.x, nest.y + 30, nest.z], hover: false, radius: 0 };
    }
    if (r === "holen") {
      // Nah ran (Aufnehmen < 6 m über dem Ei): Ziel knapp über dem Ei, enger Kreis
      return { name: "ei", pos: [inf.pos[0], inf.pos[1] + 2.5, inf.pos[2]], hover: true, radius: 16, kreis: 4 };
    }
    // schirm: gegnerischen Träger jagen, eigenen Träger begleiten – oder den
    // Sammler zum Ei geleiten (der trägt dann schon das Ei → Träger-Fall)
    const traegerD = inf.traeger !== null ? verwaltung.finde(inf.traeger) : null;
    if (traegerD) {
      const t = traegerD.gruppe.position;
      return { name: traegerD.team === d.team ? "begleiten" : "jagen",
        pos: [t.x, t.y + 6, t.z], hover: true, radius: 18, kreis: 12 };
    }
    // Ei liegt frei: Begleiter folgt dem Sammler (holt es ein, sobald er es
    // aufgehoben hat – dann greift der Träger-Zweig)
    const teamKameraden = lebendeTeamDrachen(d.team)
      .filter(x => x.id !== d.id)
      .sort((a, b) => dist(a) - dist(b));
    const sammler = teamKameraden[0];
    if (sammler) {
      const s = sammler.gruppe.position;
      return { name: "geleite", pos: [s.x, s.y + 6, s.z], hover: true, radius: 25, kreis: 14 };
    }
    return { name: "ei", pos: [inf.pos[0], inf.pos[1] + 10, inf.pos[2]], hover: true, radius: 20, kreis: 10 };
  }

  return { rolle, ziel, stadtPunkte, haeuserPunkte, tornadoLohnt, katapultLohnt,
    eiPunkte: EI_PUNKTE, stadtFaktor: STADT_FAKTOR };
}