// kampf.js – Kampfsystem (Etappe 3a).
// Gesundheit 100 pro Drache. Wasser schadet Feuerdrachen, Feuer schadet
// Wasserdrachen; kein Schaden im eigenen Team und nicht an der eigenen
// Art. Der Schaden folgt der getroffenen Strahlmenge (zentral > Rand):
// ein voller, mittiger Strahl ≈ 25 Gesundheit/s.
//
// Erholung: nach 5 s ohne Treffer +5/s. Feuerdrachen nehmen unter 1,5 m
// über der Wasserfläche 10/s Schaden (zischender Dampf); Wasserdrachen
// heilen beim Nachtanken mit +5/s.
//
// Tod bei 0: die Verwaltung (drachen.js) lässt den Drachen erschlafft
// trudeln und nach 5 s in der eigenen Höhle wieder aufsteigen (3 s
// Schutz). Hier entstehen die Abschuss-Daten und HUD-Rückmeldungen
// (Treffer-Markierung, roter Rand + Wackeln, Abschussmeldungen).
//
// Etappe 4 (Gleichgewichtstabelle): Die allgemeine Erholung „nach 5 s
// ohne Treffer +5/s“ FÄLLT WEG. Geheilt wird nur noch an der großen
// Quelle (See für Wasser, Lavaspalte/Feuerhöhle für Feuer – flaggt
// quellen.js). Gefahren: Feuerdrache über dem See (mäßig ~5/s) und
// Wasserdrache in großen Flammen brennender Häuser (~10/s).

import * as THREE from "three";

const GESUNDHEIT_MAX = 100;
// Schadensausgleich: Der Schaden rechnet NUR mit der getroffenen
// Wirkmenge (strahlen.js: feste Wirkmenge pro Sekunde je Strahl), nicht
// mit der Partikelzahl. Voller, mittiger Strahl ≈ 25 Gesundheit/s.
const SCHADEN_PRO_MENGE = 35;    // Gesundheit je Wirkungseinheit (Alex 09.12.: 25 → 35, Kämpfe schneller tödlich)
// Feuerstrahl gegen Drachen (Claude 10.12.): war abgestimmt, als Feuerstrahlen im Browser unbemerkt ~30 % ihrer
// Partikel verloren (voller Feuer-Vorrat, gedrosselte Grafik; behoben in partikel.js). Korrekt gerechnet gewann Feuer
// den Luftkampf 204 : 131 Abschüsse (30 TDM-Runden KI gegen KI); mit 0,55 → 118 : 106, Stadtmodus 24 : 16 (Ø 47 %).
// Wirkt NUR auf Drachen – Zünden/Brennen der Häuser bleibt unverändert.
const FEUER_SCHADEN_FAKTOR = 1;   // Claude 10.12.: wieder 1 – die Strahlen sind seit 10.12. gleich (strahl-werte.js), das Pflaster entfällt
const SEE_SCHADEN_RATE = 5;      // Feuerdrache dicht über dem See (mäßig)
const SEE_SCHADEN_HÖHE = 2.2;    // m über der Wasserfläche ( Flugboden über
                                 //  Wasser liegt bei 1,6 m – „dicht über/im See“)
const NACHTANK_HEILUNG = 5;      // Heilen NUR an der großen Quelle
const NACHTANK_HÖHE = 4;         // m über der Wasserfläche
const FLAMMEN_SCHADEN_RATE = 10; // Wasserdrache durch große Flammen (Etappe 4)
const FLAMMEN_SCHWELLE = 0.5;    // Hausfeuer ab hier „große Flamme"
// Etappe 5a: Dampf schadet Feuerdrachen (Gegenstück zu den Flammen):
// im Dampffeld, wo Wasser auf Feuer trifft
const DAMPF_SCHADEN_RATE = 5;    // Gesundheit/s bei voller Stärke
// (Bis 15.12. verlor der Feuerdrache im Dampf zusätzlich Glut, 0,1/s – Alex 15.12.: „Streiche das auf beiden Seiten.
// Eigentlich Schmarrn.“ Der Dampf kostet seitdem keinen Vorrat mehr, weder Glut noch Wasser.)
// Alex 14.12. abends: „Eventuell sollte der heiße Wasserdampf für beide Seiten Schaden verursachen. Wäre realistisch
// und könnte dann zum Ausgleich genutzt werden … Wasserdampf schadet Feuer mehr als Wasser.“ → Wasserdrachen nehmen im
// Dampf diesen Anteil des Schadens (Stellschraube für den Ausgleich).
// Gemessen 14./15.12. (Team-Death-Match, KI gegen KI, je 40 Runden): ohne Dampf-Regeln 40 % Wasser-Siege, mit Faktor
// 0,5 68 %, mit 0,8 55 % (Abschüsse 10,5 : 9,3) → 0,8: Feuer bleibt leicht im Nachteil, der Luftkampf ist ausgeglichen.
// Claude 21./22.12.: 1,0 – der Dampf verbrüht beide Seiten gleich (Alex: Basiswerte gleich).
export const DAMPF_WASSER_FAKTOR = 1.0;
// Alex 14.12. abends: „Wenn ein Wasserdrache über dem Lavafeld fliegt, muss auch dieser Schaden nehmen“ – Gegenstück
// zum Feuerdrachen dicht über dem See.
// Alex 14.12. spätabends: „Mach die Lava-Hitze spiegelbildlich zum See“ → dieselben Werte wie SEE_SCHADEN_*.
const LAVA_SCHADEN_RATE = 5;     // Gesundheit/s (wie Feuerdrache über dem See)
const LAVA_HITZE_HOEHE = 2.2;    // m über dem Boden des Lavafelds (wie über der Wasserfläche)
const MELDUNG_DAUER = 5;         // s Anzeige der Abschussmeldungen
const TREFFER_MARKE_DAUER = 0.35;
const ZUORDNUNG_SEK = 5;         // Alex 10.12.: Umwelt-Tod zählt für den Gegner, der zuletzt (≤ 5 s) getroffen hat


export function erzeugeKampf({ verwaltung, hohen, partikel, stadt, dampf, strahlen, lavaAbstand = null }) {
  const see = hohen.see;
  const abschussListe = [];
  const meldungen = [];        // {zeit, bis, text}
  let trefferMarkeBis = -1;    // Fadenkreuz-Blitz bei Treffer am Gegner
  let rotRandBis = -1;         // roter Bildschirmrand bei eigenem Treffer
  let wackeln = 0;             // 0..1, klingt ab
  let zeit = 0;
  const _p = new THREE.Vector3();

  let meldeCb = null;          // Mehrspieler-Server: Abschussmeldung als Ereignis an alle
  function melde(text) {
    if (meldeCb) meldeCb(text);
    meldungen.push({ text, bis: zeit + MELDUNG_DAUER });
    while (meldungen.length > 4) meldungen.shift();
  }

  /** Wer hat in diesem Schritt am meisten getroffen? w = { Drachen-Id: Wirkmenge } aus strahlen.js (Claude 25.12.) – danach richtet sich die Wertung */
  function schuetzeAus(w) { let bester = null, m = 0; for (const id in w || {}) if (w[id] > m) { const d = verwaltung.finde(+id); if (d) { bester = d; m = w[id]; } } return bester; }
  /** Welcher Drache hat diese Art Strahl gerade gefeuert? (nächster) – danach wehrt sich die KI (d.letzteSchuetze; Verhalten so ausgemessen) */
  function schuetzeVon(art, opferPos, quellen) {
    let bester = null, besteDist = Infinity;
    for (const q of quellen || []) {
      if (!q.aktiv || q.art !== art || q.id === undefined) continue;
      const d = verwaltung.finde(q.id);
      if (!d || !d.lebt) continue;
      const dist = d.gruppe.position.distanceToSquared(opferPos);
      if (dist < besteDist) { bester = d; besteDist = dist; }
    }
    return bester;
  }

  /** Drachentreffer dieses Schritts (aus strahlen.js) als Schaden umsetzen.
   *  hits: id -> {wasser:{n,z,m}, feuer:{n,z,m}} (m = Summe der Wirkmenge;
   *  der Schaden rechnet aus m, n/z nur für die Rückmeldung). */
  function setzeTreffer(hits, quellen) {
    for (const [idS, e] of Object.entries(hits)) {
      const d = verwaltung.finde(+idS);
      if (!d || !d.lebt || d.unverwundbar) continue;
      // Etappe 5a: auch geparkte Drachen (Katapult) sind angreifbar;
      // im Nest sind sie sicher (unverwundbar by phase)
      if (d.phase !== "flug" && d.phase !== "geparkt") continue;
      if (zeit < d.schutzBis) continue;            // im Schutz: kein Schaden
      let schaden = 0, treffer = 0, schuetze = null, echter = null;
      for (const art of ["wasser", "feuer"]) {
        const a = e[art];
        if (!a) continue;
        // Art-Regel: Wasser schadet Feuerdrachen, Feuer schadet Wasserdrachen;
        // nie der eigenen Art / dem eigenen Team.
        if ((art === "wasser") !== (d.art === "feuer")) continue;
        const s = schuetzeVon(art, d.gruppe.position, quellen);
        // Test-/Vorschauobjekte (unverwundbar) richten keinen Schaden an
        if (s && s.unverwundbar) continue;
        schaden += (a.m || 0) * SCHADEN_PRO_MENGE * (art === "feuer" ? FEUER_SCHADEN_FAKTOR : 1);
        treffer += a.n;
        schuetze = s || schuetze; echter = schuetzeAus(a.w) || s || echter;
      }
      if (treffer === 0 || schaden <= 0) continue;
      d.gesundheit = Math.max(0, d.gesundheit - schaden);
      d.letzterTrefferZeit = zeit;
      d.blitzBis = zeit + 0.14;
      if (schuetze) d.letzteSchuetze = schuetze.id;
      if (echter) d.gegnerTreffer = { id: echter.id, zeit };   // für die Zuordnung von Umwelt-Toden
      // Rückmeldung
      if (d.spieler) {
        rotRandBis = zeit + 0.5;
        wackeln = Math.min(1, wackeln + 0.25 + schaden * 0.01);
      } else if (echter && echter.spieler) {
        trefferMarkeBis = zeit + TREFFER_MARKE_DAUER;
      }
      if (d.gesundheit <= 0) sterbe(d, echter || zuordnen(d));      // die letzten Tropfen fliegen noch, wenn der Schütze schon losgelassen hat (24.12.: zählte für niemanden)
    }
  }

  /** Wem zählt ein Tod ohne direkten Strahltreffer (Alex 10.12.)? Dem Gegner, der in den letzten
   *  ZUORDNUNG_SEK zuletzt getroffen hat; sonst – bei Tod im gegnerischen Tornado – dessen Team
   *  (Schütze ohne id); sonst niemandem (nur Statistik). */
  function zuordnen(d) {
    const g = d.gegnerTreffer;
    if (g && zeit - g.zeit <= ZUORDNUNG_SEK) {
      const s = verwaltung.finde(g.id);
      if (s && s.team !== d.team) return s;
    }
    const t = d.tornadoTreffer;
    if (t && t.alter <= 1 && t.team !== d.team) return { id: null, art: t.art, team: t.team, auflader: t.auflader || [] };
    return null;
  }

  /** Anzeigename wie in der Wertung (modus.js): Spielername bzw. „Feuer-KI 2“ (Claude 11.12. –
   *  vorher „Feuerdrache 5“ mit der internen id, passte nicht zur Wertungstabelle). */
  function nameVon(d) {
    if (!d) return "?";
    if (d.spielerName) return d.spielerName;
    if (d.spieler) return "Du";
    let n = 0;
    for (const x of verwaltung.drachen) {
      if (x.art !== d.art || x.spieler) continue;
      n++;
      if (x === d) break;
    }
    return `${d.art === "wasser" ? "Wasser" : "Feuer"}-KI ${n}`;
  }

  function sterbe(d, schuetze) {
    if (!d.lebt) return;            // zwei Gefahren im selben Schritt (See und Dampf) zählten sonst als zwei Tode
    verwaltung.sterbe(d, zeit);
    abschussListe.push({
      zeit: +zeit.toFixed(2),
      opfer: { id: d.id, art: d.art, team: d.team },
      schuetze: schuetze ? { id: schuetze.id, art: schuetze.art, team: schuetze.team,
        ...(schuetze.auflader ? { auflader: [...schuetze.auflader] } : {}) } : null,
    });
    d.gegnerTreffer = null;
    d.tornadoTreffer = null;
    // Verb nach dem Opfer: Feuerdrache wird gelöscht, Wasserdrache verbrannt (vorher immer „gelöscht“)
    const verb = d.art === "feuer" ? "gelöscht" : "verbrannt";
    const sd = schuetze && schuetze.id !== null ? verwaltung.finde(schuetze.id) : null;
    if (schuetze && schuetze.id === null) {
      // Claude 11.12.: die Auflader des Tornados nennen (sie bekommen den Abschuss, modus.js)
      const wer = (schuetze.auflader || []).map(id => verwaltung.finde(id)).filter(Boolean).map(nameVon);
      melde(`${d.spieler && !d.spielerName ? "Du wurdest" : nameVon(d) + " wurde"} vom ${schuetze.art === "feuer" ? "Feuer" : "Wasser"}tornado erwischt` +
        (wer.length ? ` (${wer.join(", ")}).` : "."));
    } else if (sd && sd.spieler && !sd.spielerName) {
      melde(`Du hast ${nameVon(d)} ${verb}.`);
    } else if (d.spieler && !d.spielerName && sd) {
      melde(`${nameVon(sd)} hat dich ${verb}.`);
    } else if (sd) {
      melde(`${nameVon(sd)} hat ${nameVon(d)} ${verb}.`);
    }
  }

  /** Umwelteffekte: Gefahren + Heilen nur an der großen Quelle. */
  function umwelteffekte(dt, quellenErgebnisse) {
    for (const d of verwaltung.drachen) {
      if (!d.lebt || d.phase !== "flug") continue;
      const p = d.gruppe.position;
      const gh = hohen.hill(p.x, p.z);
      // Claude 24.12.: dieselbe Fläche wie zum Heilen (mit Uferstreifen) – das Lavafeld ist genauso groß; vorher bei kleinem See nur halb so viel Gefahr für Feuer
      const ueberSee = gh <= (hohen.seeGrenze || 0) &&
        Math.hypot(p.x - see.x, p.z - see.z) < see.radius * 1.05;
      if (d.art === "feuer" && ueberSee && p.y - Math.max(gh, 0) < SEE_SCHADEN_HÖHE && zeit >= d.schutzBis) {
        d.gesundheit = Math.max(0, d.gesundheit - SEE_SCHADEN_RATE * dt);
        d.letzterTrefferZeit = zeit;
        // zischender Dampf
        if (Math.random() < dt * 20) {
          partikel.dampf.spawn({
            x: p.x + (Math.random() - 0.5) * 4, y: 0.4, z: p.z + (Math.random() - 0.5) * 4,
            vx: 0, vy: 2.4 + Math.random() * 1.6, vz: 0,
            groesse: 1.0 + Math.random() * 0.8, grow: 2.2, leben: 1.2 + Math.random() * 0.8,
            r: 0.95, g: 0.96, b: 0.97, r1: 0.8, g1: 0.81, b1: 0.84,
            deckkraft: 0.5, fadeStart: 0.3, ohneKollision: true,
          });
        }
        if (d.gesundheit <= 0) sterbe(d, zuordnen(d));
      }
      // Gefahr für Wasserdrachen: Hitze über dem Lavafeld (lavaAbstand < 1 = über dem Feld)
      if (d.art === "wasser" && lavaAbstand && zeit >= d.schutzBis && lavaAbstand(p.x, p.z) < 1) {
        const ueberLava = p.y - gh;
        if (ueberLava < LAVA_HITZE_HOEHE) {
          d.gesundheit = Math.max(0, d.gesundheit - LAVA_SCHADEN_RATE * dt);
          d.letzterTrefferZeit = zeit;
          if (Math.random() < dt * 14) {   // der Drache dampft in der Hitze
            partikel.dampf.spawn({
              x: p.x + (Math.random() - 0.5) * 3, y: p.y + 0.5, z: p.z + (Math.random() - 0.5) * 3,
              vx: 0, vy: 2.2 + Math.random() * 1.6, vz: 0,
              groesse: 0.9 + Math.random() * 0.7, grow: 2.2, leben: 1.0 + Math.random() * 0.7,
              r: 0.95, g: 0.96, b: 0.97, r1: 0.8, g1: 0.81, b1: 0.84,
              deckkraft: 0.5, fadeStart: 0.3, ohneKollision: true,
            });
          }
          if (d.gesundheit <= 0) sterbe(d, zuordnen(d));
        }
      }
      // Gefahr für Wasserdrachen: durch große Flammen brennender Häuser
      // (Haus mit feuer > 0,5, innerhalb der Flammen) ~10/s
      if (d.art === "wasser" && zeit >= d.schutzBis && stadt) {
        for (const haus of stadt.haeuser) {
          if (!haus.brennbar || haus.zustand !== "brennt" || haus.feuer <= FLAMMEN_SCHWELLE) continue;
          const dx = p.x - haus.position.x, dz = p.z - haus.position.z;
          const r = haus.halbmesser * 0.9;
          if (dx * dx + dz * dz > r * r) continue;
          if (p.y < haus.position.y - 1 || p.y > haus.position.y + haus.hoehe + 3) continue;
          d.gesundheit = Math.max(0, d.gesundheit - FLAMMEN_SCHADEN_RATE * dt);
          d.letzterTrefferZeit = zeit;
          if (Math.random() < dt * 12) {
            partikel.dampf.spawn({
              x: p.x + (Math.random() - 0.5) * 3, y: p.y + 1, z: p.z + (Math.random() - 0.5) * 3,
              vx: 0, vy: 2 + Math.random() * 1.5, vz: 0,
              groesse: 0.8 + Math.random() * 0.6, grow: 2, leben: 0.8 + Math.random() * 0.6,
              r: 0.35, g: 0.33, b: 0.32, r1: 0.55, g1: 0.55, b1: 0.58,
              deckkraft: 0.4, fadeStart: 0.3, ohneKollision: true,
            });
          }
          if (d.gesundheit <= 0) sterbe(d, zuordnen(d));
          break;
        }
      }
      // Etappe 5a: Gefahr für Feuerdrachen: Dampffeld (Wasser auf Feuer)
      // Im Strahlenduell (duell.js) schadet der Dampf keinem von beiden: Das Feld entsteht mal näher beim einen, mal beim anderen – das wäre Zufall
      if (dampf && !d.imDuell && zeit >= d.schutzBis && (d.art === "feuer" || DAMPF_WASSER_FAKTOR > 0)) {
        const dw = dampf.wirkung ? dampf.wirkung(p) : { staerke: dampf.wirkungAn(p), leise: false };
        const s = dw.staerke;
        if (s > 0) {
          const anteil = d.art === "feuer" ? 1 : DAMPF_WASSER_FAKTOR;
          d.gesundheit = Math.max(0, d.gesundheit - DAMPF_SCHADEN_RATE * s * anteil * dt);
          // „leiser“ Dampf (Strahl gegen Strahl) schadet nur – er gilt nicht als Treffer (kein Ausweichen der KI)
          if (!dw.leise) d.letzterTrefferZeit = zeit;
          // Alex 15.12.: Der Dampf kostet KEINEN Vorrat mehr (weder Glut noch Wasser) – er schadet nur.
          if (d.gesundheit <= 0) sterbe(d, zuordnen(d));
        }
      }
      // Heilung NUR an der großen Quelle (quellen.js flaggt): Wasser am
      // See (< 4 m) oder Feuer an Lavaspalte/Feuerhöhle. Die allgemeine
      // Erholung gibt es seit Etappe 4 nicht mehr.
      const qe = quellenErgebnisse ? quellenErgebnisse.get(d.id) : null;
      let heilt = false;
      if (d.art === "wasser" && ueberSee && p.y < NACHTANK_HÖHE) heilt = true;
      else if (qe && qe.heilt) heilt = true;
      if (heilt && d.gesundheit > 0 && zeit >= d.schutzBis) {      // wer in diesem Schritt tödlich aufschlägt, wird nicht vorher noch geheilt (24.12.)
        d.gesundheit = Math.min(GESUNDHEIT_MAX, d.gesundheit + NACHTANK_HEILUNG * dt);
      }
    }
  }

  /**
   * @param {number} dt fester Schritt
   * @param {number} t  Simulationszeit
   * @param {object} z  { quellen: Strahl-Quellen (mit id),
   *                      drachentreffer: id -> {wasser:{n,z}, feuer:{n,z}},
   *                      quellenErgebnisse: quellen.ergebnisse() (heilt-Flags) }
   */
  function aktualisiere(dt, t, z) {
    zeit = t;
    setzeTreffer(z.drachentreffer || {}, z.quellen);
    umwelteffekte(dt, z.quellenErgebnisse);
    // Tornado-Schaden (tornado.js) senkt die Gesundheit ohne eigenen Tod – hier nachholen (Fehler bis 10.12.:
    // ein Drache konnte im gegnerischen Tornado bei 0 Gesundheit weiterfliegen)
    for (const d of verwaltung.drachen) {
      if (d.tornadoTreffer) d.tornadoTreffer.alter += dt;
      if (d.lebt && !d.unverwundbar && d.gesundheit <= 0 && (d.phase === "flug" || d.phase === "geparkt")) {
        sterbe(d, zuordnen(d));
      }
    }
    wackeln = Math.max(0, wackeln - dt * 1.2);
    // abgelaufene Meldungen raus
    for (let i = meldungen.length - 1; i >= 0; i--) {
      if (zeit > meldungen[i].bis) meldungen.splice(i, 1);
    }
  }

  function feedback() {
    return {
      trefferMarke: zeit < trefferMarkeBis,
      rotRand: zeit < rotRandBis,
      wackeln: +wackeln.toFixed(2),
    };
  }

  /** Mehrspieler-Client: Schaden rechnet der Server – hier nur die Rückmeldung (Tick und Zeichen beim Treffen, roter Rand und Wackeln beim Einstecken) */
  function netzRueckmeldung(dt, t, hits, quellen, eigener, verlust) {
    zeit = t; wackeln = Math.max(0, wackeln - dt * 1.2);
    for (let i = meldungen.length - 1; i >= 0; i--) if (meldungen[i].bis <= zeit) meldungen.splice(i, 1);
    for (const [idS, e] of Object.entries(hits || {})) { const d = verwaltung.finde(+idS), a = eigener && e[eigener.art]; if (!d || !d.lebt || (d.netzPhase && d.netzPhase !== "f" && d.netzPhase !== "p") || !a || d.team === eigener.team) continue; if (a.w && a.w[eigener.id] > 0) trefferMarkeBis = zeit + TREFFER_MARKE_DAUER; }
    if (verlust > 0.5) { rotRandBis = zeit + 0.5; wackeln = Math.min(1, wackeln + 0.25 + verlust * 0.01); }
  }

  function meldungsTexte() {
    return meldungen.map(m => m.text);
  }

  function raeume() {
    abschussListe.length = 0; meldungen.length = 0;
    trefferMarkeBis = -1; rotRandBis = -1; wackeln = 0;
  }

  return { aktualisiere, netzRueckmeldung, feedback, meldungsTexte, raeume, melde,   // melde: Prüfhaken (Anzeige der Abschuss-Meldungen)
    // Claude 15.12.: Beim Rundenbeginn nur die Meldungen leeren (die Abschussliste zählt modus.js selbst weiter) –
    // sonst stand die letzte Meldung der alten Runde noch bis zu 5 s in der neuen (Fund im Spieler-Durchlauf).
    setzeMeldeCb: (fn) => { meldeCb = fn; },
    raeumeMeldungen: () => { meldungen.length = 0; },
    abschuesse: () => abschussListe.map(a => ({ ...a })), anzahlAbschuesse: () => abschussListe.length,
    konstanten: { GESUNDHEIT_MAX },
  };
}