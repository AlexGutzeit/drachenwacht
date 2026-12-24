// modus.js – Etappe 4: Spielmodus „Kampf um die Stadt“ (allein gegen KI).
//
// Runde 5 min (Standard 300 s). Es entscheidet das Rundenende: ab 50 % Wasser, darunter Feuer (Alex 07.12.:
// „Hälfte zählt“ – bei gleich starken Teams pendelt die Stadt um 45–70 %). Die frühere Sofort-Regel „unter 20 %
// gewinnt Feuer sofort“ gibt es seit 13.12. nicht mehr (siehe unten). Teams 3 gegen 3: Spieler + 2 KI
// im eigenen Team, 3 KI-Gegner. Ohne Spieler (Test/Zeitraffer) nur KI.
//
// Werte: stadtProzent aus stadt.zustandsUebersicht(); Abschüsse aus
// kampf.abschuesse(); Häuser-Ereignisse aus brennen (setzeEreignisCb).
// Die Zuschreibung (wer was entzündet/gelöscht hat) erfolgt über die
// nächste Strahl-Quelle in der Nähe des Hauses zum Ereigniszeitpunkt.

// Alex 13.12.2026: Die Sofort-Regel („Stadt unter 20 % → Feuer gewinnt sofort“) ist ABGESCHAFFT. Seine Gründe:
// Ein Feuertornado plus drei Drachen bringen die Stadt schnell ins Wanken, eine Minute später wäre sie wieder
// ausgeglichen – und Wasser hatte gar keine Möglichkeit auf einen Sofort-Sieg. Messung dazu: Die Stadt lag in den
// betroffenen Runden im Mittel nur 70–100 s unter 20 %, und über die Hälfte dieser Runden stand am Ende (30 min)
// wieder bei 50 % oder mehr; bei 20-min-Runden endeten 22–29 von 100 vorzeitig – jede für Feuer.
// Es zählt nur noch der Stand am Rundenende.
const SIEG_GRENZE_ENDE = 50;         // am Rundenende: ab hier Wasser, darunter Feuer
// Claude 13.12. (Alex: „Rundenverlauf finde ich auch interessant“): Stadtzustand alle VERLAUF_SCHRITT s merken – der
// Endbildschirm zeichnet daraus eine Kurve (30 min = 360 Werte, geht mit den Ende-Daten auch an die Mitspieler).
const VERLAUF_SCHRITT = 5;
const TDM_ZIEL_STANDARD = 20;        // Abschüsse fürs Team (Etappe 5e)
const TDM_DAUER = 600;               // 10 min (eigene Auswahl nicht nötig)
const TDM_BONUS_PRO_PROZENT = 10;    // je volle 10 % Stadt über/unter 50 % ein Bonuspunkt (Alex 10.12.: halbiert)
const TDM_BONUS_MAX = 5;
const TDM_VERLAENGERUNG = 120;       // s: Verlängerung bei Gleichstand, der nächste Abschuss gewinnt (Alex 10.12.)
// Etappe 5f: Goldenes Ei
const EI_ZIEL_STANDARD = 3;          // gewonnene Runden (1–9 einstellbar)
const EI_PUNKTE = 50;                // abgeliefertes Ei
const EI_STADT_FAKTOR = 0.6;         // Stadt-Punkte: bis zu 60 (Prozent × 0,6)
// Claude 12.12.: ein Ei-Match endete nie, wenn niemand ablieferte – jetzt höchstens 2 × Ziel + 1 Runden
// (danach gewinnt, wer mehr Runden hat; Gleichstand = unentschieden) und höchstens 60 s Verlängerung je Runde
const EI_VERLAENGERUNG = 60;         // s: so lange läuft die Runde weiter, wenn das Ei bei Zeitablauf getragen wird
const eiMaxRunden = (ziel) => ziel * 2 + 1;

export function erzeugeModus({ stadt, brennen, ki, kampf, callbacks }) {
  let runde = null;    // {modus, art, schwierigkeit, dauer, ohneSpieler,
                       //  zeitRest, ergebnis, laeuft}
  let stats = null;    // {drachen: id -> {abschuesse, tode, entzuendet, geloescht},
                       //  spielerTeam: {...}}
  let bekannteAbschuesse = 0;
  const ereignisWarteschlange = [];
  // Etappe 5d: Debug-Zähler für die Wertung-Zuschreibung
  const debugZ = { verarbeitet: 0, schuetze: 0, ohneSchuetze: 0 };

  // ------------------------------------------------------------ Zuschreibung
  // Claude 24.12.: Wer hat zuletzt wo gespuckt? Das Wasser fliegt noch bis zu 0,9 s, wenn der Strahl schon aus ist – gezählt wurde nur, wer im Augenblick
  // des Löschens spuckte (26 gelöschte Häuser je Runde, 2–3 angeschrieben)
  const NACHWIRKUNG = 1.3;
  const spucker = new Map();      // Drachen-Id -> {id, art, x, z, zeit}
  let uhr = 0;
  function merkeSpucker(holeQuellen) {
    for (const q of (holeQuellen ? holeQuellen() : null) || []) {
      if (!q.aktiv || q.id === undefined || !q.pos) continue;
      const a = Array.isArray(q.pos), e = spucker.get(q.id) || {};
      e.id = q.id; e.art = q.art; e.x = a ? q.pos[0] : q.pos.x; e.z = a ? q.pos[2] : q.pos.z; e.zeit = uhr; spucker.set(q.id, e);
    }
  }
  /** Nächster Drache dieser Art, der gerade spuckt oder eben noch gespuckt hat (höchstens 70 m weg) */
  function schuetzeNah(pos, art) {
    let bester = null, beste = 70;
    for (const e of spucker.values()) {
      if (uhr - e.zeit > NACHWIRKUNG || (art && e.art !== art)) continue;
      const d = Math.hypot(e.x - pos[0], e.z - pos[2]);
      if (d < beste) { beste = d; bester = e; }
    }
    return bester;
  }

  function statistikId(id) {
    if (id === null || id === undefined) return null;
    if (!stats.drachen.has(id)) {
      stats.drachen.set(id, { abschuesse: 0, tode: 0, entzuendet: 0, geloescht: 0,
        eiAufgenommen: 0, eiAbgeliefert: 0 });
    }
    return stats.drachen.get(id);
  }

  function verarbeiteEreignis(e) {
    debugZ.verarbeitet++;
    // Claude 24.12.: Katapult und Tornado nennen den Verursacher (vorher bekam die Häuser, wer zufällig in der Nähe spuckte)
    if (e.wer !== undefined && e.wer !== null && (e.typ === "entzuendet" || e.typ === "geloescht")) {
      const s = statistikId(Array.isArray(e.wer) ? e.wer[(e.hausId || 0) % Math.max(1, e.wer.length)] : e.wer); if (s) s[e.typ]++;      // Tornado: die Auflader teilen sich die Häuser
      return;
    }
    const art = e.typ === "entzuendet" ? "feuer" : e.typ === "geloescht" ? "wasser" : null;
    const q = schuetzeNah(Array.isArray(e.pos) ? e.pos : [e.pos.x, e.pos.y, e.pos.z], art);
    const schuetzeId = q ? q.id : null;
    if (q) debugZ.schuetze++; else debugZ.ohneSchuetze++;
    if (e.typ === "entzuendet") {
      const s = statistikId(schuetzeId);
      if (s) s.entzuendet++;
    } else if (e.typ === "geloescht") {
      const s = statistikId(schuetzeId);
      if (s) s.geloescht++;
    }
  }

  function verarbeiteAbschuesse() {
    if (kampf.anzahlAbschuesse && kampf.anzahlAbschuesse() === bekannteAbschuesse) return;      // nicht jeden Schritt die ganze Liste kopieren
    const liste = kampf.abschuesse();
    if (liste.length === bekannteAbschuesse) return;
    for (let i = bekannteAbschuesse; i < liste.length; i++) {
      const a = liste[i];
      if (a.schuetze) {
        const s = statistikId(a.schuetze.id);
        if (s) s.abschuesse++;
        // Claude 11.12. (Alex): Tod im Tornado ohne Strahltreffer → jeder, der den Tornado aufgeladen hat,
        // bekommt den Abschuss gutgeschrieben (der Teampunkt im TDM zählt weiter nur einmal, unten)
        if (a.schuetze.id === null && Array.isArray(a.schuetze.auflader)) {
          for (const id of a.schuetze.auflader) {
            const sa = statistikId(id);
            if (sa) { sa.abschuesse++; sa.tornadoAbschuesse = (sa.tornadoAbschuesse || 0) + 1; }
          }
        }
        // Etappe 5e: TDM – Abschuss zählt fürs Team des Schützen
        if (runde && runde.tdm && a.schuetze) {
          // Schütze ohne id = Tod im gegnerischen Tornado → Punkt für dessen Team (Alex 10.12.)
          const dd = a.schuetze.id === null ? null : ki.dracheVon(a.schuetze.id);
          const team = dd ? dd.team : a.schuetze.team;
          if (team && runde.tdm.teamAbschuesse[team] !== undefined) {
            runde.tdm.teamAbschuesse[team]++;
          }
        }
      }
      // Tode exakt zählt das Kampfsystem (a.opfer)
      if (a.opfer) {
        const s = statistikId(a.opfer.id);
        if (s) s.tode++;
      }
    }
    bekannteAbschuesse = liste.length;
  }

  /** Testhilfe (Etappe 5e): Teamstand im TDM direkt setzen. */
  function setzeAbschuesse(team, n) {
    if (runde && runde.tdm && runde.tdm.teamAbschuesse[team] !== undefined) {
      runde.tdm.teamAbschuesse[team] = Math.max(0, Math.round(n));
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ Runde
  function starteRunde({ modus = "stadt", art = "wasser", schwierigkeit = "normal",
                         dauer, ohneSpieler = false, ziel, stadtZaehlt, eiVorher } = {}) {
    const tdm = modus === "tdm";
    const ei = modus === "ei";
    runde = {
      modus: ei ? "ei" : tdm ? "tdm" : "stadt", art, schwierigkeit,
      dauer: dauer !== undefined ? dauer : (tdm ? TDM_DAUER : 300),
      ohneSpieler: !!ohneSpieler,
      zeitRest: 0, ergebnis: null, laeuft: true,
      verlaengerung: null,   // null = keine; TDM: Restsekunden, Ei: 0 (läuft, solange das Ei getragen wird)
      tdm: tdm ? {
        ziel: ziel || TDM_ZIEL_STANDARD,
        stadtZaehlt: false,   // Alex 10.12.: Stadtbonus abgeschafft – im TDM zählen NUR Abschüsse
        teamAbschuesse: { wasser: 0, feuer: 0 },
        stadtBonus: { wasser: 0, feuer: 0 },
      } : null,
      // Etappe 5f: Goldenes Ei – Match über Runden (Stadt bleibt zwischen den Runden)
      ei: ei ? {
        rundeNr: eiVorher ? eiVorher.rundeNr + 1 : 1,
        rundenSiege: eiVorher ? { ...eiVorher.rundenSiege } : { wasser: 0, feuer: 0 },
        ziel: Math.max(1, Math.min(9, ziel || EI_ZIEL_STANDARD)),
        rundenPunkte: { wasser: 0, feuer: 0 },   // Punkte dieser Runde
        letzteRunde: null,
        stadtBleibt: !!(eiVorher && eiVorher.rundeNr > 0),
      } : null,
    };
    runde.zeitRest = runde.dauer;
    runde.verlauf = [100]; runde.verlaufRest = VERLAUF_SCHRITT;   // nur Stadtmodus (Kurve am Ende)
    stats = { drachen: new Map() };
    bekannteAbschuesse = kampf.abschuesse().length;
    // Welt/Vorräte/Stadt zurücksetzen und Teams aufstellen (macht main.js:
    // dort liegen Verwaltung, KI-Start und Spieler-Art)
    callbacks.starteAufstellung(runde);
    return holeRunde();
  }

  function holeRunde() {
    if (!runde) return { modus: null, laeuft: false, zeitRest: 0, ergebnis: null, stadtProzent: 100 };
    const r = {
      modus: runde.modus, laeuft: runde.laeuft, zeitRest: runde.zeitRest,
      ergebnis: runde.ergebnis,
      stadtProzent: stadtJetzt(),
      verlaengerung: runde.verlaengerung !== null,   // Alex 10.12.: Uhr zeigt „Verlängerung“
    };
    // Etappe 5e: TDM-Zusatzfelder (Prüfschnittstelle)
    if (runde.tdm) {
      r.teamAbschuesse = { ...runde.tdm.teamAbschuesse };
      r.ziel = runde.tdm.ziel;
      r.stadtZaehlt = runde.tdm.stadtZaehlt;
      r.stadtBonus = { ...runde.tdm.stadtBonus };
    }
    // Etappe 5f: Ei-Zusatzfelder (Prüfschnittstelle)
    if (runde.ei) {
      r.rundeNr = runde.ei.rundeNr;
      r.rundenSiege = { ...runde.ei.rundenSiege };
      r.ziel = runde.ei.ziel;
      r.rundenPunkte = { ...runde.ei.rundenPunkte };
    }
    return r;
  }
  // Nach dem Rundenende gilt der Stand, der entschieden hat (die Stadt baut sich sonst in Anzeigen weiter auf)
  function stadtJetzt() {
    return runde && !runde.laeuft && runde.stadtProzentEnde !== undefined ? runde.stadtProzentEnde : stadt.zustandsUebersicht().zustandProzent;
  }

  /** Stadtbonus (Etappe 5e, Alex 10.12. halbiert): je volle 10 % Stadt über 50 % ein Punkt für
   *  Wasser, je volle 10 % darunter einer für Feuer (je höchstens 5).
   *  Beispiele: 73 % -> Wasser +4; 38 % -> Feuer +2. */
  function stadtBonus(prozent, an) {
    if (!an) return { wasser: 0, feuer: 0 };
    return {
      wasser: Math.min(TDM_BONUS_MAX, Math.max(0, Math.floor((prozent - 50) / TDM_BONUS_PRO_PROZENT))),
      feuer: Math.min(TDM_BONUS_MAX, Math.max(0, Math.floor((50 - prozent) / TDM_BONUS_PRO_PROZENT))),
    };
  }

  /** TDM-Ende nach Zeitablauf: nur die Abschüsse entscheiden (Stadtbonus seit 10.12. immer 0). */
  function beendeTdm() {
    const t = runde.tdm;
    const prozent = stadt.zustandsUebersicht().zustandProzent;
    t.stadtBonus = stadtBonus(prozent, t.stadtZaehlt);
    const w = t.teamAbschuesse.wasser + t.stadtBonus.wasser;
    const f = t.teamAbschuesse.feuer + t.stadtBonus.feuer;
    beenden(w > f ? "wasser" : f > w ? "feuer" : "unentschieden");
  }

  // ------------------------------------------------------------ Etappe 5f: Goldenes Ei
  /** Rundenwertung (Alex 10.12.): Wer das Ei im eigenen Nest abliefert, gewinnt die Runde. Liefert bis Rundenende
   *  niemand ab, ist die Runde unentschieden (seit 10.12.: „beim Ei zählen nur die Eier“ – die Stadt entscheidet nicht).
   *  (Punktmodelle mit Stadtanteil bevorzugten je nach Bezugspunkt eine Seite – verworfen.)
   *  Rückgabe: Rundenpunkte (Ablieferung = EI_PUNKTE, sonst 0) + Ergebnis. */
  function rundenPunkte(prozent, ablieferteTeam) {
    const ergebnis = ablieferteTeam || "unentschieden";
    return {
      wasser: ablieferteTeam === "wasser" ? EI_PUNKTE : 0,
      feuer: ablieferteTeam === "feuer" ? EI_PUNKTE : 0,
      ergebnis, perStadt: !ablieferteTeam,
    };
  }

  /** Ablieferung gemeldet (ei.js): Runde endet sofort. */
  function abgeliefern({ team } = {}) {
    if (!runde || !runde.ei || !runde.laeuft) return false;
    beendeEiRunde(team);
    return true;
  }

  function beendeEiRunde(ablieferteTeam) {
    const e = runde.ei;
    const prozent = stadt.zustandsUebersicht().zustandProzent;
    const punkte = rundenPunkte(prozent, ablieferteTeam);
    e.letzteRunde = { punkte, ablieferte: ablieferteTeam || null, stadtProzent: prozent };
    e.rundenPunkte.wasser += punkte.wasser;
    e.rundenPunkte.feuer += punkte.feuer;
    const ergebnis = punkte.ergebnis;
    if (ergebnis !== "unentschieden") e.rundenSiege[ergebnis]++;
    runde.zeitRest = Math.max(0, runde.zeitRest);
    runde.laeuft = false;
    runde.ergebnis = ergebnis;
    runde.stadtProzentEnde = prozent;
    const letzteRunde = e.rundeNr >= eiMaxRunden(e.ziel);
    const matchVorbei = e.rundenSiege.wasser >= e.ziel || e.rundenSiege.feuer >= e.ziel || letzteRunde;
    if (matchVorbei) {
      beenden(e.rundenSiege.wasser > e.rundenSiege.feuer ? "wasser"
        : e.rundenSiege.feuer > e.rundenSiege.wasser ? "feuer" : "unentschieden");
    } else {
      // Kurzer Zwischenbildschirm mit Rundenstand
      callbacks.zeigeRundenende(details());
    }
  }

  /** Nächste Runde desselben Matches (Stadt bleibt im Zustand). */
  function weiterRunde() {
    if (!runde || !runde.ei) return null;
    const e = runde.ei;
    return starteRunde({
      modus: "ei", art: runde.art, schwierigkeit: runde.schwierigkeit,
      dauer: runde.dauer, ohneSpieler: runde.ohneSpieler, ziel: e.ziel,
      eiVorher: e,
    });
  }

  /** Ei-Ereignis (aufgenommen/abgeliefert) je Drache für die Wertung. */
  function ereignisEi(typ, id) {
    if (!runde || !runde.ei || id === null || id === undefined) return;
    const s = statistikId(id);
    if (typ === "aufgenommen") s.eiAufgenommen++;
    else if (typ === "abgeliefert") s.eiAbgeliefert++;
  }

  function beenden(ergebnis) {
    runde.stadtProzentEnde = stadt.zustandsUebersicht().zustandProzent;
    runde.laeuft = false;
    runde.ergebnis = ergebnis;
    callbacks.zeigeEnde(details());
  }

  /** Ergebnis-Zusammenfassung für den Ende-Bildschirm. */
  function details() {
    const prozent = stadtJetzt();
    const spielerTeamArt = runde ? runde.art : "wasser";
    // Eigene (Spielerteam-)Summen
    let eigen = { abschuesse: 0, entzuendet: 0, geloescht: 0 };
    for (const [id, s] of stats ? stats.drachen : []) {
      const d = ki.dracheVon(id);
      if (d && d.team === spielerTeamArt) {
        eigen.abschuesse += s.abschuesse;
        eigen.entzuendet += s.entzuendet;
        eigen.geloescht += s.geloescht;
      }
    }
    const sieg = runde && ((runde.art === "wasser") === (runde.ergebnis === "wasser"))
      && runde.ergebnis !== "unentschieden";
    // Etappe 5e: TDM – eigener Text + Teamstand
    const tdm = runde && runde.tdm ? {
      teamAbschuesse: { ...runde.tdm.teamAbschuesse },
      ziel: runde.tdm.ziel, stadtZaehlt: runde.tdm.stadtZaehlt,
      stadtBonus: { ...runde.tdm.stadtBonus },
    } : null;
    // Etappe 5f: Goldenes Ei – Rundenstand + Matchstand
    const ei = runde && runde.ei ? {
      rundeNr: runde.ei.rundeNr,
      rundenSiege: { ...runde.ei.rundenSiege },
      ziel: runde.ei.ziel,
      rundenPunkte: { ...runde.ei.rundenPunkte },
      letzteRunde: runde.ei.letzteRunde ? {
        ...runde.ei.letzteRunde,
        punkte: { ...runde.ei.letzteRunde.punkte },
      } : null,
      maxRunden: eiMaxRunden(runde.ei.ziel),
      matchVorbei: runde.ei.rundenSiege.wasser >= runde.ei.ziel ||
        runde.ei.rundenSiege.feuer >= runde.ei.ziel ||
        (!runde.laeuft && runde.ei.rundeNr >= eiMaxRunden(runde.ei.ziel)),
    } : null;
    // Claude 12.12.: der Satz hängt am Ergebnis, nicht am Team des Spielers (als Feuer stand bei einem
    // Feuer-Sieg „Die Stadt ist gerettet!“ über dem Endbildschirm)
    let text = runde && runde.ergebnis
      ? (runde.ergebnis === "wasser" ? "Die Stadt ist gerettet!" : "Die Stadt ist gefallen!")
      : "";
    if (tdm && runde.ergebnis) {
      const stand = `${tdm.teamAbschuesse.wasser} : ${tdm.teamAbschuesse.feuer}`;
      text = runde.ergebnis === "unentschieden"
        ? `Unentschieden! ${stand}`
        : `${runde.ergebnis === "wasser" ? "Wasser" : "Feuer"} gewinnt das Team-Death-Match! ${stand}`;
    }
    if (ei) {
      const lr = ei.letzteRunde;
      const punkteText = `Runde ${ei.rundeNr}`;
      const eiText = lr && lr.ablieferte
        ? `${lr.ablieferte === "wasser" ? "Wasser" : "Feuer"} hat das Ei abgeliefert.`
        : "Niemand hat das Ei abgeliefert – unentschieden.";
      if (ei.matchVorbei) {
        text = `${ei.rundenSiege.wasser} : ${ei.rundenSiege.feuer} Runden (Ziel ${ei.ziel}) – ` +
          (runde.ergebnis === "unentschieden" ? "unentschieden!"
            : `${runde.ergebnis === "wasser" ? "Wasser" : "Feuer"} gewinnt das Spiel!`);
      } else {
        text = `${punkteText} · ${eiText} · Match: 💧 ${ei.rundenSiege.wasser} : ${ei.rundenSiege.feuer} 🔥 (Ziel ${ei.ziel})`;
      }
    }
    return {
      ergebnis: runde ? runde.ergebnis : null,
      stadtProzent: prozent,
      zeitRest: runde ? Math.max(0, Math.round(runde.zeitRest)) : 0,
      art: spielerTeamArt,
      sieg: !!(runde && !runde.laeuft && runde.ergebnis) && sieg,
      stats: eigen,
      tdm,
      ei,
      wertung: typeof wertung === "function" ? wertung() : null,
      text,
      // Rundenverlauf (nur Stadtmodus): Stadt in % alle `schritt` Sekunden, erster Wert = Rundenbeginn
      verlauf: runde && !runde.tdm && !runde.ei && runde.verlauf ? { schritt: VERLAUF_SCHRITT, werte: runde.verlauf.slice() } : null,
    };
  }

  // ------------------------------------------------------------ Schritt
  function aktualisiere(dt) {
    if (!runde || !runde.laeuft) return;
    runde.zeitRest -= dt;
    uhr += dt; merkeSpucker(callbacks.holeQuellen);
    for (const e of ereignisWarteschlange.splice(0)) verarbeiteEreignis(e);
    verarbeiteAbschuesse();
    // Etappe 5e: Team-Death-Match – Ziel erreicht => sofortiger Sieg
    if (runde.tdm) {
      const t = runde.tdm;
      const w = t.teamAbschuesse.wasser, f = t.teamAbschuesse.feuer;
      if (Math.max(w, f) >= t.ziel && w !== f) { beenden(w > f ? "wasser" : "feuer"); return; }      // beide im selben Augenblick am Ziel: der nächste Abschuss entscheidet (24.12., vorher gewann Wasser)
      if (runde.zeitRest <= 0) {
        runde.zeitRest = 0;
        // Alex 10.12.: bei Gleichstand Verlängerung – der nächste Abschuss gewinnt (höchstens 2 min)
        if (t.teamAbschuesse.wasser !== t.teamAbschuesse.feuer) { beendeTdm(); return; }
        if (runde.verlaengerung === null) {
          runde.verlaengerung = TDM_VERLAENGERUNG;
          if (callbacks.hinweis) callbacks.hinweis("Verlängerung – der nächste Abschuss gewinnt!");
        }
        runde.verlaengerung -= dt;
        if (runde.verlaengerung <= 0) beendeTdm();
      }
      return;
    }
    const prozent = stadt.zustandsUebersicht().zustandProzent;   // laufende Runde: aktueller Stand
    // Etappe 5f: Goldenes Ei – Ende nur durch Ablieferung (sofort) oder Zeitablauf
    if (runde.ei) {
      if (runde.zeitRest <= 0) {
        runde.zeitRest = 0;
        // Alex 10.12.: wird das Ei bei Zeitablauf getragen, läuft die Runde weiter, bis es abgeliefert wird oder fällt
        if (callbacks.eiGetragen && callbacks.eiGetragen()) {
          if (runde.verlaengerung === null) {
            runde.verlaengerung = 0;
            if (callbacks.hinweis) callbacks.hinweis("Verlängerung – das Ei ist unterwegs!");
          }
          runde.verlaengerung += dt;
          if (runde.verlaengerung < EI_VERLAENGERUNG) return;   // danach endet die Runde unentschieden
        }
        beendeEiRunde(null);
      }
      return;
    }
    runde.verlaufRest -= dt;
    if (runde.verlaufRest <= 0) { runde.verlaufRest += VERLAUF_SCHRITT; runde.verlauf.push(Math.round(prozent)); }
    if (runde.zeitRest <= 0) {
      runde.zeitRest = 0;
      runde.verlauf.push(Math.round(prozent));   // Schlussstand
      beenden(prozent >= SIEG_GRENZE_ENDE ? "wasser" : "feuer");
    }
  }

  function nochMal() {
    if (!runde) return null;
    return starteRunde({
      modus: runde.modus, art: runde.art, schwierigkeit: runde.schwierigkeit,
      dauer: runde.dauer, ohneSpieler: runde.ohneSpieler,
      ziel: runde.tdm ? runde.tdm.ziel : runde.ei ? runde.ei.ziel : undefined,
      stadtZaehlt: runde.tdm ? runde.tdm.stadtZaehlt : undefined,
    });
  }

  function zumHauptmenue() { callbacks.hauptmenue(); }

  // ------------------------------------------------------------ Wertung (Etappe 5a)
  /** Wertungstabelle für Pausen- und Ende-Bildschirm: je Drache Name,
   *  Team, Abschüsse, Tode, entzündete/gelöschte Häuser + Teamsummen. */
  function wertung() {
    const leeres = { abschuesse: 0, tode: 0, entzuendet: 0, geloescht: 0 };
    const drachen = (callbacks.holeDrachen && callbacks.holeDrachen()) || [];
    const zaehler = { wasser: 0, feuer: 0 };
    const zeilen = drachen.map(d => {
      const s = (stats && stats.drachen.get(d.id)) || leeres;
      let name;
      if (d.spieler) name = d.spielerName || "Du";   // Mehrspieler: Name aus dem Raum (Claude 10.12.)
      else {
        zaehler[d.art]++;
        name = `${d.art === "wasser" ? "Wasser" : "Feuer"}-KI ${zaehler[d.art]}`;
      }
      return {
        name, team: d.team, art: d.art, id: d.id,
        abschuesse: s.abschuesse || 0, tode: s.tode || 0,
        entzuendet: s.entzuendet || 0, geloescht: s.geloescht || 0,
        eiAufgenommen: s.eiAufgenommen || 0, eiAbgeliefert: s.eiAbgeliefert || 0,
      };
    });
    const teamsummen = { wasser: { ...leeres }, feuer: { ...leeres } };
    for (const z of zeilen) {
      const s = teamsummen[z.team] || teamsummen.wasser;
      s.abschuesse += z.abschuesse; s.tode += z.tode;
      s.entzuendet += z.entzuendet; s.geloescht += z.geloescht;
      s.eiAufgenommen = (s.eiAufgenommen || 0) + z.eiAufgenommen;
      s.eiAbgeliefert = (s.eiAbgeliefert || 0) + z.eiAbgeliefert;
    }
    return {
      zeilen, teamsummen,
      tdm: runde && runde.tdm ? {
        teamAbschuesse: { ...runde.tdm.teamAbschuesse }, ziel: runde.tdm.ziel,
        stadtZaehlt: runde.tdm.stadtZaehlt, stadtBonus: { ...runde.tdm.stadtBonus },
      } : null,
      runde: {
        modus: runde ? runde.modus : "stadt",
        laeuft: !!(runde && runde.laeuft),
        zeitRest: runde ? Math.max(0, Math.round(runde.zeitRest)) : 0,
        dauer: runde ? runde.dauer : 300,
        stadtProzent: stadt.zustandsUebersicht().zustandProzent,
        ergebnis: runde ? runde.ergebnis : null,
        regel: runde && runde.ei
          ? `Goldenes Ei: wer das Ei im eigenen Nest abliefert, gewinnt die Runde; Runde ${runde.ei.rundeNr} von höchstens ${eiMaxRunden(runde.ei.ziel)}, Ziel ${runde.ei.ziel}`
          : runde && runde.tdm
          ? `Team-Death-Match: ${runde.tdm.ziel} Abschüsse (oder nach 10 min mehr Abschüsse; bei Gleichstand Verlängerung)`
          : `Es zählt der Stand am Rundenende: ab ${SIEG_GRENZE_ENDE} % der Stadt gewinnt Wasser, darunter Feuer`,
      },
    };
  }

  return {
    starteRunde, aktualisiere, holeRunde, nochMal, details, zumHauptmenue, wertung,
    setzeAbschuesse,
    // Etappe 5f: Goldenes Ei
    abgeliefern, weiterRunde, ereignisEi,
    ereignis: (e, holeQuellen) => {
      if (runde && runde.laeuft) ereignisWarteschlange.push({ ...e, pos: e.pos });
    },
    wertungsDebug: () => ({ ...debugZ }),
    laeuft: () => !!(runde && runde.laeuft),
  };
}