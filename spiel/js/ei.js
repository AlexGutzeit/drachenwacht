// ei.js – Etappe 5f: Logik des Goldenen Dracheneis (Modus „Goldenes Ei").
//
// Regeln (PLAN.md): Ei liegt zu Rundenbeginn auf dem Marktplatz. Aufnehmen:
// jeder Drache, der näher als 6 m darüberfliegt. Träger: Ei hängt ~3 m unter
// dem Drachen (Mitführen), Drache leuchtet, fliegt 15 % langsamer, kein Boost
// (flug.setzeTraeger). Träger abgeschossen -> Ei fällt herunter, kann von
// allen aufgenommen werden; 20 s unberührt -> zurück auf den Marktplatz.
// Abliefern im eigenen Nest (Träger < 15 m am Nest) -> Runde endet sofort.
//
// Prüfschnittstelle (test.js): ei(), setzeEi({zustand, traeger, pos}).

const AUFHEMEN_DIST = 6;        // m über dem Ei (3D-Distanz zum Eimittelpunkt)
const AUFHEMEN_MIN_Y = -1;      // Drache mindestens auf Ei-Höhe
const ABLIEFERN_DIST = 15;      // m (horizontal) am eigenen Nest
const ZURUECK_SEK = 20;         // s unbenutzt liegen gelassen -> zurück zum Markt
const TRAGE_HOEHE = 5.2;        // m unter dem Träger (Claude 10.12.: 3 → 5,2 – bei 3 m verschwand es zwischen den Beinen)
const TRAGE_SEITIG = 2.5;       // m hinter dem Träger (Hangage)
const EI_ABSTAND_KIRCHE = 14;    // m: so weit liegt das Ei von der Marktmitte weg (weg von der Kirche)
// Claude 17.12. (Alex: „Ja, messe 8 m zum Wassernest“): Zusätzlich liegt das Ei so viele Meter auf der Linie Nest–Nest zum
// WASSERnest hin. Gemessen 16./17.12. (KI gegen KI, je 200 Spiele): ohne Verschiebung kam Feuer in rund zwei Dritteln der
// Runden zuerst ans Ei, Wasser gewann nur 36 %; 7 m → 44 %, 10 m → 56 %, 20 m → 62 %. An den Abschüssen lag es nicht.
// Claude 22.12.2026: 8 → 0, das Ei liegt genau in der Mitte. Der Versatz glich früher Schieflagen aus, die von der KI (heilte im
// Rückzug nicht) und ungleichen Basiswerten kamen; seit beides behoben ist: 50 : 49 (100 Spiele KI gegen KI, 0 m).
// Claude 24.12.2026: 0 → 2 m. Nach geraden Strahlen und gleichen Wirkteilchen sind die Abschüsse gleich (13,4 : 13,3), beim Rennen zum Ei blieb Feuer vorn:
// 0 m → 43 % der Eier für Wasser (106 Spiele); 2 m → 48,5 % der Eier, 47 % der Spiele (196 Spiele, ±7).
const EI_ZUM_WASSERNEST = 2;
const FALL_BESCHLEUNIGUNG = 22; // m/s² (etwas schneller als 9,8 – fällt zügig)

export function erzeugeEi({ stadt, hohen, hoehlen, verwaltung, callbacks }) {
  let zustand = "markt";        // markt | getragen | liegt | abgeliefert
  let traeger = null;           // Drachen-ID oder null
  const pos = { x: 0, y: 0, z: 0 };
  let liegtSeit = 0;            // s seit Auflage (zustand „liegt")
  let fallTempo = 0;
  let modell = null;            // ei-modell.js (gruppe/aktualisiere/setzeLiegend)
  let sichtbar = false;

  function drachen() { return (callbacks && callbacks.holeDrachen) ? callbacks.holeDrachen() : []; }
  function grundY(x, z) { return Math.max(hohen.hill(x, z), 0); }

  // Claude 12.12.: Das Ei liegt nicht mehr genau in der Marktmitte, sondern EI_ABSTAND_KIRCHE m quer zur Linie
  // Nest–Nest von der Kirche weg (beide Nester bleiben gleich weit). Grund: der 28 m hohe Kirchturm steht 24 m neben
  // der Mitte auf der Anflugseite der Feuerdrachen – sie kamen zu Rundenbeginn nur halb so oft zuerst ans Ei
  // (Messung je 45 Runden mit festem Zufall: Mitte 32 : 13 für Wasser, versetzt 22 : 23).
  let eiVersatz = null;
  function versatz() {
    if (eiVersatz) return eiVersatz;
    eiVersatz = [0, 0];
    const kirche = stadt.haeuser.find(h => h.art === "kirche");
    const w = hoehlen.hoehlen.wasser, f = hoehlen.hoehlen.feuer;
    if (kirche && w && f && w.nest && f.nest) {
      const ax = f.nest.x - w.nest.x, az = f.nest.z - w.nest.z, l = Math.hypot(ax, az) || 1;
      let px = -az / l, pz = ax / l;                                     // quer zur Linie Nest–Nest
      const m = stadt.markt;
      if ((kirche.position.x - m.x) * px + (kirche.position.z - m.z) * pz > 0) { px = -px; pz = -pz; }   // von der Kirche weg
      eiVersatz = [px * EI_ABSTAND_KIRCHE - ax / l * EI_ZUM_WASSERNEST, pz * EI_ABSTAND_KIRCHE - az / l * EI_ZUM_WASSERNEST];
    }
    return eiVersatz;
  }
  function marktPos() {
    const m = stadt.markt, v = versatz();
    const x = m.x + v[0], z = m.z + v[1];
    return { x, y: grundY(x, z), z };
  }
  function nestPos(team, nahe) {
    const h = hoehlen.hoehlen[team];
    if (!h || !h.nest) return null;
    // Abliefern an jedem Nest des eigenen Horsts (Claude 10.12.: mehrere Nestplätze)
    if (nahe && h.nester) return h.nester.reduce((b, n) => (Math.hypot(n.x - nahe.x, n.z - nahe.z) < Math.hypot(b.x - nahe.x, b.z - nahe.z) ? n : b));
    return h.nest;
  }

  /** Ei zurück auf den Marktplatz (Rundenbeginn / 20 s unberührt). */
  function aufstellen() {
    setzeTraegerFlug(null, false);
    zustand = "markt";
    traeger = null;
    const p = marktPos();
    pos.x = p.x; pos.y = p.y; pos.z = p.z;
    liegtSeit = 0; fallTempo = 0;
    if (modell) {
      modell.setzeLiegend(true);
      modell.gruppe.position.set(p.x, p.y, p.z);
      modell.gruppe.visible = sichtbar;
    }
    callbacks.eiGeaendert && callbacks.eiGeaendert();
  }

  function setzeSichtbar(an) {
    sichtbar = !!an;
    if (modell) modell.gruppe.visible = sichtbar;
  }

  function setzeTraegerFlug(id, an) {
    const d = id === null ? null : verwaltung.finde(id);
    if (d && d.flug && d.flug.setzeTraeger) d.flug.setzeTraeger(!!an);
  }

  /** Träger abgeschossen: Ei fällt an seine Stelle herunter. */
  function fallenlassen(hoehe) {
    // Claude 12.12.: das Ei fällt dort, wo es ZULETZT getragen wurde (pos wird beim Tragen jeden Schritt
    // nachgeführt). Vorher zählte die aktuelle Position des Trägers – verließ er die Runde oder riss seine
    // Verbindung ab, saß er schon im Nest und das Ei lag im eigenen Horst.
    const d = traeger === null ? null : verwaltung.finde(traeger);
    const imFlug = d && (d.phase === "flug" || d.phase === "sturz");
    const x = imFlug ? d.gruppe.position.x : pos.x;
    const z = imFlug ? d.gruppe.position.z : pos.z;
    const yTrage = imFlug ? d.gruppe.position.y - TRAGE_HOEHE : pos.y;
    pos.x = x; pos.z = z;
    pos.y = hoehe !== undefined ? hoehe : Math.max(yTrage, grundY(x, z));
    setzeTraegerFlug(traeger, false);
    traeger = null;
    zustand = "liegt";
    liegtSeit = 0;
    fallTempo = 0;
    if (modell) modell.setzeLiegend(true);
    callbacks.eiGeaendert && callbacks.eiGeaendert();
  }

  /** Drache nimmt das Ei auf (Träger wird gesetzt, fliegt langsamer). */
  function aufnehmen(d) {
    if (!d || !d.lebt || d.phase !== "flug") return false;
    setzeTraegerFlug(traeger, false);
    traeger = d.id;
    zustand = "getragen";
    liegtSeit = 0;
    setzeTraegerFlug(traeger, true);
    if (modell) modell.setzeLiegend(false);
    callbacks.aufgenommen && callbacks.aufgenommen(d.id);
    callbacks.eiGeaendert && callbacks.eiGeaendert();
    return true;
  }

  let gesperrt = () => false;      // im Griff nimmt niemand das Ei auf (griff.js)
  function aktualisiere(dt) {
    if (zustand === "abgeliefert") return;

    if (zustand === "getragen") {
      const d = verwaltung.finde(traeger);
      if (!d || !d.lebt || d.phase !== "flug") {
        fallenlassen();
      } else {
        // Träger-Position mitführen (leicht hinter dem Drachen)
        pos.x = d.gruppe.position.x; pos.z = d.gruppe.position.z;
        pos.y = d.gruppe.position.y - TRAGE_HOEHE;
        // Abliefern im eigenen Nest: horizontal < 15 m am Nest
        const nest = nestPos(d.team, d.gruppe.position);
        if (nest && Math.hypot(nest.x - d.gruppe.position.x, nest.z - d.gruppe.position.z) < ABLIEFERN_DIST) {
          zustand = "abgeliefert";
          setzeTraegerFlug(traeger, false);
          if (modell) modell.setzeLiegend(true);
          callbacks.abgeliefert && callbacks.abgeliefert({ team: d.team, id: d.id });
          callbacks.eiGeaendert && callbacks.eiGeaendert();
          return;
        }
      }
    }

    if (zustand === "liegt") {
      const boden = grundY(pos.x, pos.z);
      if (pos.y > boden + 0.01) {
        // Einfacher Fall auf den Boden
        fallTempo += FALL_BESCHLEUNIGUNG * dt;
        pos.y = Math.max(boden, pos.y - fallTempo * dt);
        if (pos.y <= boden + 0.01) { pos.y = boden; fallTempo = 0; }
      } else {
        liegtSeit += dt;
        if (liegtSeit >= ZURUECK_SEK) {
          aufstellen();
          callbacks.zurueck && callbacks.zurueck();
          return;
        }
      }
    }

    // Aufnehmen: wer < 6 m über dem Ei fliegt (zustand markt oder liegt). Sind es mehrere, bekommt es der
    // NÄCHSTE (Claude 10.12.: vorher der erste in der Drachenliste – das waren immer die zuerst angelegten
    // Wasserdrachen; bei Gleichstand am Ei gewann so stets Wasser, Messung 40 Runden 32 : 8)
    // Claude 11.12.: NUR wenn es liegt (Markt/abgeworfen) – vorher lief das auch beim Tragen: der Träger
    // „nahm“ sein hängendes Ei (5,2 m < 6 m) jedes Bild neu auf (Wertung zählte Hunderte Aufnahmen) und
    // jeder Drache, der dicht unter dem Träger durchflog, konnte es ihm abnehmen – auch ein Teamkollege
    if (zustand !== "markt" && zustand !== "liegt") return;
    let bester = null, besteDist = AUFHEMEN_DIST;
    for (const d of drachen()) {
      if (!d.lebt || d.phase !== "flug" || d.unverwundbar || gesperrt(d)) continue;
      const dx = d.gruppe.position.x - pos.x;
      const dz = d.gruppe.position.z - pos.z;
      const dy = d.gruppe.position.y - (pos.y + 0.9);   // Eimittelpunkt
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < besteDist && d.gruppe.position.y > pos.y + AUFHEMEN_MIN_Y) { bester = d; besteDist = dist; }
    }
    if (bester) aufnehmen(bester);
  }

  /** Modell je Zustand positionieren (jedes Bild aus main.js). */
  function zeichne(dt = 1 / 60) {
    if (!modell) return;
    const g = modell.gruppe;
    // Claude 24.12.: getragen hängt es am GEZEICHNETEN Träger – im Mehrspieler kam die Lage nur 20×/s vom Server, das Ei sprang in seinen Krallen
    const t = zustand === "getragen" && traeger !== null ? verwaltung.finde(traeger) : null;
    if (t) g.position.set(t.gruppe.position.x, t.gruppe.position.y - TRAGE_HOEHE, t.gruppe.position.z); else g.position.set(pos.x, pos.y, pos.z);
    modell.aktualisiere(dt);
  }

  /** Prüfschnittstelle: aktueller Zustand. */
  function info() {
    return {
      zustand, traeger,
      pos: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)],
      liegtSeit: +liegtSeit.toFixed(1),
    };
  }

  /** Testhilfe: Zustand direkt setzen (Regeln bleiben aktiv). */
  function setze({ zustand: z, traeger: t, pos: p } = {}) {
    if (z !== undefined) {
      if (!["markt", "getragen", "liegt", "abgeliefert"].includes(z)) return false;
      zustand = z;
    }
    if (t !== undefined) {
      if (traeger !== null) setzeTraegerFlug(traeger, false);
      traeger = t;
      if (t !== null) setzeTraegerFlug(t, true);
    }
    if (p) { pos.x = p[0]; pos.y = p[1]; pos.z = p[2]; }
    if (zustand === "getragen" && traeger !== null) {
      const d = verwaltung.finde(traeger);
      if (d) { pos.x = d.gruppe.position.x; pos.y = d.gruppe.position.y - TRAGE_HOEHE; pos.z = d.gruppe.position.z; }
      if (modell) modell.setzeLiegend(false);
    } else {
      if (modell) modell.setzeLiegend(true);
      if (zustand === "liegt") { liegtSeit = 0; fallTempo = 0; }
    }
    return info();
  }

  return {
    setzeGesperrt: (fn) => { gesperrt = fn; }, aktualisiere, aufstellen, setzeSichtbar, info, setze, zeichne,
    setzeModell: (m) => { modell = m; if (m) m.gruppe.visible = sichtbar; },
    konstanten: { AUFHEMEN_DIST, ABLIEFERN_DIST, ZURUECK_SEK, TRAGE_HOEHE, EI_ABSTAND_KIRCHE, EI_ZUM_WASSERNEST },
    nestPos: (team) => { const n = nestPos(team); return n ? [n.x, n.y, n.z] : null; },
    marktPos: () => { const p = marktPos(); return [p.x, p.y, p.z]; },
  };
}