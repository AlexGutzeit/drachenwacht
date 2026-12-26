// brennen.js – Etappe 4: Häuser brennen, löschen, zerstören, wiederaufbauen.
//
// Zustände je Haus (Datenfelder in stadt.js): zustand ∈ heil|brennt|
// zerstoert|aufbau, feuer 0..1 (Brandstärke), gesundheit 0..1, russ 0..1,
// aufbau 0..1. Brennbar: alle Häuser + Kirche; NICHT mauer/tor/turm.
//
// Wirkung folgt der getroffenen Strahl-MENGE (wie bei Testfeuern in
// feuer.js): Treffer auf das Haus (strahlen.js -> reaktionHaus) ODER auf
// einen Brandherd (feuer.js -> hausBrandCb) zählen hier zusammen.
//
// Ereignisse (für den Modus „Kampf um die Stadt“): setzeEreignisCb
// (cb({typ: "entzuendet"|"geloescht"|"zerstoert"|"wiederhergestellt",
//      hausId, pos:[x,y,z]})).
//
// AlleBalance-Werte als Konstanten unten – Tabelle in NOTIZEN.md.

import * as THREE from "three";

// ---- Brand
const WACHSTUM = 0.04;             // Feuerstärke je Sekunde (von selbst, bis 1)
const SCHADEN_RATE = 0.035;        // Gesundheit/s bei feuer=1 (~30 s bis Ruine)
const RUSS_RATE = 0.07;            // Ruß je Sekunde (steigt mit dem Feuer)
// ---- Übergreifen
const UEBERGRIEF_SCHWELLE = 0.6;   // Feuerstärke ab der Übergreifen möglich ist
const UEBERGRIEF_WARTEZEIT = 8;    // s über der Schwelle
const UEBERGRIEF_DISTANZ = 30;     // m bis zum Nachbarn (Auftrag sagt 14 m;
                                   // im aktuellen Stadtgrundriss liegen Häuser
                                   // aber ~25 m auseinander – mit 14 m würde
                                   // Übergreifen nie greifen. Siehe NOTIZEN.)
const UEBERGRIEF_CHANCE = 0.06;    // Wahrscheinlichkeit pro Sekunde (Claude 07.12.: 0,04 → Wasser gewann immer)
// ---- Löschen / Erholung
// Alex 22.12.: „Die Basiswerte sollten doch gleich sein und alles andere wird über Katapult, Wiederaufbau usw. gelöst“ –
// Löschen und Zünden/Anfachen wirken je Strahlmenge gleich stark (vorher Wasser 0,65, Feuer 1,2 beim Zünden und 2,4 am Brand).
const HAUS_WASSER_WIRKUNG = 1.2;   // Feuerstärke runter je Wassermenge
                                   // (voller Strahl ≈ 0,3/s -> 3–4 s bis heil)
const HAUS_FEUER_WIRKUNG = HAUS_WASSER_WIRKUNG;    // Feuerstärke hoch je Flammenmenge
                                   // (guter 1–2-s-Anflug entzündet sicher)
const NAehe_FEUER_WIRKUNG = 0.55;   // Brandspray am Haus-Rand (aufs Land)
const NAehe_FEUER_REICHweite = 4;  // m um das Haus
const ERHOLUNG_RATE = 0.004;       // Gesundheit/s bei heil ohne Feuer (07.12.: 0,01 → 0,006; 08.12.: 0,004)
const ERHOLUNG_VERZÖGERUNG = 10;   // s ohne Feuer
const RUSS_ABBLAUEN = 0.012;       // Ruß abbauen je Sekunde
// ---- Nässe (Alex 11.12.: Wasser kann „vorarbeiten“) – Wasserstrahl und Wassertornado machen heile Häuser nass;
// nasse Häuser fangen schwerer Feuer, Feuer muss sie erst trocknen, Übergreifen springt nicht auf sie über.
const NAESSE_DAUER = 45;           // s: voll nass → trocken (Alex 11.12.)
const NAESSE_STRAHL = 0.5;         // Nässe je Wassermenge (voller Strahl ~0,7/s → ~3 s bis klatschnass)
const NAESSE_SCHUTZ = 0.8;         // Zündwirkung × (1 − 0,8 × Nässe)
const TROCKNEN_STRAHL = 0.6;       // Nässe runter je Feuermenge (Feuer trocknet zuerst, Dampf)
const NAESSE_UEBERGRIEF = 0.2;     // ab dieser Nässe springt Feuer nicht über
// ---- Zerstörung / Wiederaufbau
const GLIMM_DAUER = 15;            // s: Ruine glimmt/raucht noch
// Claude 16.12. (Alex: „So wirklich ausgewogen liest sich das noch nicht“ → „Dann mach das so“): Die Wartezeit war fest
// (71 s) – mit 70 s Bauzeit schwang die Stadt dadurch in ALLEN Runden im selben Takt (Hoch bei 3:30–4:00, Tal genau bei
// 5:00), und der Abpfiff-Moment entschied. Jetzt lost jedes Haus beim Zerstören seine eigene Wartezeit aus:
// AUFBAU_WARTEZEIT × (1 ± AUFBAU_STREUUNG), also 29–87 s, im Mittel 58 s. Gemessen 15./16.12. (Stadt 5 min, KI gegen KI,
// je 200 Runden): fest 71 s → 38 % Wasser; gestreut um 71 s → 41 %; um 64 s → 44 %; um 58 s → 50 % (Stadt am Ende Ø 51,0);
// Stadt 20 min mit 58 s: 46 % (vorher 45 %). Ein schwächeres Katapult (Nachladen 80 s, Radius 47 m) änderte nichts.
// Claude 26.12.: Streuung 0,5 → 0,8. Der Abpfiff bei 5:00 fiel in ein Tal der Schwingung (42,6 % Wasser ±4,4 in 500 Runden, eine Minute vorher 61 %). Die Wartezeit zu senken
// höbe auch lange Runden zu Wasser; mehr Streuung glättet nur die Wellen: 5 min 48,0 % ±4,4 (500), 20 min 54 % ±7 (200, Wasser 53 % der Zeit vorn).
const AUFBAU_STREUUNG = 0.8;       // Anteil: Wartezeit je Haus = AUFBAU_WARTEZEIT × (0,2 … 1,8), also 12–108 s
// Claude 22.12.: 58 → 50 s, mit gleichen Basiswerten und der KI, die im Rückzug wirklich heilt. Mit 58 s lag genau bei 5 min ein
// Tal (27 % Wasser), mit 50 s ist die Stadt über alle Rundenlängen ausgeglichen (Zahlen: NOTIZEN.md).
// Claude 24.12.: 50 → 40 s. Gerade Strahlen, reparierte KI, stärkerer Tornado und das Greifen verschoben die Stadt zu Feuer (50 s: 28 % Wasser, Stadt am Ende
// Ø 43,6). Mit 40 s: Ø 50,5 am Ende, Wasser läge ab 2:00 in 52 % der Augenblicke vorn (200 Runden, 5 min; Zahlen: NOTIZEN.md).
// Danach 40 → 37 s: 5 min 47 % ±7 (200 Runden), 20 min 55 % ±13 (60) statt 44 % und 48 %.
// Danach 37 → 60 s (24.12. abends): Nach der Komplettdurchsicht löscht die KI fast doppelt so viele Häuser. Stadt Ø über 20 min: 37 s 58,7 %, 46 s 56,7 %, 60 s 52,4 %
// (Wasser vorn: 66/61/54 % der Zeit). 46 s sah bei 5 min nur ausgeglichen aus, weil der Abpfiff in ein Tal fiel – deshalb den ganzen Verlauf ansehen (verlauf.py).
const AUFBAU_WARTEZEIT = 60;       // s (Mittel) ohne Feuer bis der Aufbau beginnt – bis 15.12. fest 71 s (… 10.12.: 70; 12.12. mit Nässe, je 60 Runden: 70 → 68 % Wasser/Ø 55; 73 → 50 %/Ø 50,0; 76 → 33 %/Ø 44; 80 → 22 %)
                                   // Claude 12.12. nach den Korrekturen an Tornado (gegnerischer Strahl schwächt jetzt wirklich) und Wiederaufbau
                                   // (jedes Mal volle Bauzeit), je 36 Runden mit festem Zufall (test/bilanz.mjs): 73 → 39 % Wasser/Ø 47;
                                   // 70 → 56 %/Ø 52; gewählt 71
const AUFBAU_DAUER = 70;           // s bis fertig (07.12.: 35 → 50; 08.12.: 70)
// ---- Quellen (quellen.js saugt Glut)
const SAUGE_RATE = 0.05;           // Hausfeuer runter je Sekunde beim Saugen

export function erzeugeBrennSystem({ stadt, feuer, partikel }) {
  let ereignisCb = null;
  const _p = new THREE.Vector3();

  function melde(typ, haus, wer) {
    if (!ereignisCb) return;
    ereignisCb({
      typ, hausId: haus.id, wer,      // wer: Drachen-Id(s), denen es gutgeschrieben wird (undefined = niemandem)
      pos: [haus.position.x, haus.position.y, haus.position.z],
    });
  }

  // ------------------------------------------------------------ Brandherde
  function herdeAnzahl(haus) {
    if (haus.art === "kirche") return 3;
    return haus.groesse >= 11 ? 3 : haus.groesse >= 8 ? 2 : 1;
  }

  /** Brandherde (Dach/Fenster) je Haus (nach Größe) setzen/entfernen. */
  function syncHerde(haus) {
    const brennt = haus.zustand === "brennt" && haus.feuer > 0.02;
    if (!brennt) {
      if (haus.herde) {
        for (const f of haus.herde) feuer.liste.splice(feuer.liste.indexOf(f), 1);
        haus.herde = null;
      }
      return;
    }
    if (!haus.herde) {
      const n = herdeAnzahl(haus);
      haus.herde = [];
      const c = Math.cos(haus.rotationY), s = Math.sin(haus.rotationY);
      for (let k = 0; k < n; k++) {
        // Verteilt über Dach/Fassade, etwas außerhalb der Mitte
        const a = (k / n) * Math.PI * 2 + haus.id * 1.7;
        const r = haus.halbmesser * (k === 0 ? 0.15 : 0.5);
        const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
        const wx = haus.position.x + lx * c + lz * s;
        const wz = haus.position.z - lx * s + lz * c;
        const wy = haus.position.y + haus.hoehe * (0.45 + 0.35 * ((k * 0.37 + 0.2) % 1));
        const f = feuer.erzeugeBrandHerde(haus.id, [wx, wy, wz]);
        haus.herde.push(f);
      }
    }
    // Stärke der Herde folgt dem Hausfeuer (leicht gestaffelt)
    haus.herde.forEach((f, k) => {
      f.staerke = Math.max(0.05, haus.feuer * (k === 0 ? 1 : 0.75));
      f.brennt = true;
    });
  }

  // ------------------------------------------------------------ Zustand
  // Claude 25.12.: Wer hat das Haus angezündet bzw. gelöscht? Wer am meisten dazu beigetragen hat. haus.beitrag = { Drachen-Id: Wirkmenge } seit dem letzten Wechsel
  const merkeBeitrag = (haus, wer, menge) => { if (wer === undefined || !menge) return; if (!haus.beitrag) haus.beitrag = {}; haus.beitrag[wer] = (haus.beitrag[wer] || 0) + menge; };
  const meisterBeitrag = (haus) => { let bester, m = 0; for (const id in haus.beitrag || {}) if (haus.beitrag[id] > m) { m = haus.beitrag[id]; bester = +id; } return bester; };
  function entzuende(haus, staerke = 0.35, wer) {
    if (!haus.brennbar) return false;
    if (haus.zustand === "zerstoert") return false;
    haus.naesse = 0;                  // ein brennendes Haus ist nicht nass
    const warHeil = haus.zustand !== "brennt";
    if (haus.zustand === "aufbau") haus.bauRest = haus.aufbau;      // Claude 24.12.: Bau merken – nach dem Löschen geht er weiter (vorher galt ein Rohbau sofort als „heil“ mit 5 % Gesundheit)
    haus.feuer = Math.max(haus.feuer, staerke);
    haus.zustand = "brennt";
    haus.vollZeit = 0;
    if (warHeil) { haus.zuender = wer; haus.beitrag = null; melde("entzuendet", haus, wer); }
    syncHerde(haus);
    stadt.setzeHausBild(haus);
    return true;
  }

  function loesche(haus, wer) {
    if (haus.zustand !== "brennt") return false;
    haus.feuer = 0;
    haus.zustand = "heil";   // Gesundheit bleibt, wie sie ist
    if (haus.bauRest !== undefined) { haus.zustand = "aufbau"; haus.aufbau = Math.min(haus.bauRest, haus.gesundheit); haus.bauRest = undefined; }
    haus.zeitOhneFeuer = letzterZeit;
    syncHerde(haus);
    feuer.dampfSaeule(new THREE.Vector3(haus.position.x, haus.position.y + haus.hoehe * 0.7, haus.position.z));
    haus.beitrag = null; haus.zuender = undefined; melde("geloescht", haus, wer);
    stadt.setzeHausBild(haus);
    return true;
  }

  function zerstoere(haus) {
    haus.naesse = 0; haus.bauRest = undefined; haus.beitrag = null;
    haus.feuer = 0;
    haus.zustand = "zerstoert";
    haus.gesundheit = 0;
    haus.glimmst = 1;                 // glimmt/raucht noch GLIMM_DAUER s
    haus.aufbau = 0;                  // Claude 12.12.: neu zerstört = Aufbau von vorn (vorher stand ein schon einmal
                                      // wiederaufgebautes Haus nach 73 s ohne Bauzeit wieder)
    haus.zeitZerstoert = letzterZeit;
    haus.aufbauFaktor = 1 - AUFBAU_STREUUNG + Math.random() * 2 * AUFBAU_STREUUNG;   // eigene Wartezeit dieses Hauses (16.12.)
    syncHerde(haus);
    melde("zerstoert", haus);
    stadt.setzeHausBild(haus);
  }

  function beginneAufbau(haus) {
    haus.zustand = "aufbau";
    haus.aufbau = haus.aufbau || 0;   // Zwischenstand bleibt erhalten
    stadt.setzeHausBild(haus);
  }

  // ------------------------------------------------------------ Wirkung
  /** Treffer auf ein Haus oder dessen Brandherd (wasser|feuer, menge). */
  function reaktionHaus(hausId, art, menge, pos, wer) {
    const haus = stadt.haeuser.find(h => h.id === hausId);
    if (!haus || !haus.brennbar) return;
    if (haus.zustand === "zerstoert") return;
    if (art === "wasser") {
      if (haus.feuer <= 0) {
        // Wasser auf einem nicht brennenden Haus: macht es nass (Alex 11.12.)
        benetze(haus, NAESSE_STRAHL * (menge || 0));
        if (pos && Math.random() < 0.3) feuer.dampfEinzel(new THREE.Vector3(pos[0], pos[1], pos[2]));
        return;
      }
      haus.feuer = Math.max(0, haus.feuer - HAUS_WASSER_WIRKUNG * (menge || 0)); merkeBeitrag(haus, wer, menge);
      if (pos && Math.random() < 0.25) feuer.dampfEinzel(new THREE.Vector3(pos[0], pos[1], pos[2]));
      if (haus.feuer <= 0) loesche(haus, meisterBeitrag(haus));
    } else {
      // Nässe: Feuer trocknet zuerst (Dampf) und zündet schwächer (Alex 11.12.)
      const schutz = schutzFaktor(haus);
      if ((haus.naesse || 0) > 0) {
        trockne(haus, TROCKNEN_STRAHL * (menge || 0));
        if (pos && Math.random() < 0.35) feuer.dampfEinzel(new THREE.Vector3(pos[0], pos[1], pos[2]));
      }
      if (haus.zustand === "aufbau") {
        // Feuer im Aufbau: fängt wieder Feuer, Aufbau stoppt (nass: erst trocknen)
        if ((haus.naesse || 0) < NAESSE_UEBERGRIEF) entzuende(haus, Math.max(0.2, haus.feuer), wer);
      } else if (haus.zustand === "heil") {
        // Anzünden nach getroffener Menge (ein guter Anflug entzündet)
        haus.feuer = Math.min(1, haus.feuer + HAUS_FEUER_WIRKUNG * (menge || 0) * schutz); merkeBeitrag(haus, wer, menge);
        if (haus.feuer >= 0.12) entzuende(haus, haus.feuer, meisterBeitrag(haus));
        else stadt.setzeHausBild(haus);
      } else if (haus.zustand === "brennt") {
        haus.feuer = Math.min(1, haus.feuer + HAUS_FEUER_WIRKUNG * (menge || 0));
      }
    }
  }

  // ------------------------------------------------------------ Nässe
  /** Haus nass machen (Wasserstrahl, Wassertornado) – nur heile/im Aufbau. */
  function benetze(haus, betrag) {
    if (!haus.brennbar || (haus.zustand !== "heil" && haus.zustand !== "aufbau")) return;
    haus.naesse = Math.min(1, (haus.naesse || 0) + Math.max(0, betrag));
  }
  /** Feuer trocknet ein nasses Haus (Strahl, Feuertornado, Katapult). */
  function trockne(haus, betrag) {
    if ((haus.naesse || 0) <= 0) return;
    haus.naesse = Math.max(0, haus.naesse - Math.max(0, betrag));
  }
  /** Zünd-Faktor eines Hauses: 1 trocken … 0,2 klatschnass. */
  function schutzFaktor(haus) { return 1 - NAESSE_SCHUTZ * (haus.naesse || 0); }

  /** Brandspray aufs Land in der Nähe eines Hauses (Feuerstrahl). */
  function feuerNaehe(pos, menge, wer) {
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar || haus.zustand === "zerstoert") continue;
      const r = haus.halbmesser;
      const dx = pos[0] - haus.position.x, dz = pos[2] - haus.position.z;
      const d = Math.hypot(dx, dz);
      if (d > r + NAehe_FEUER_REICHweite) continue;
      const fall = d <= r ? 1 : 1 - (d - r) / NAehe_FEUER_REICHweite;
      reaktionHaus(haus.id, "feuer", (menge || 0) * fall * (NAehe_FEUER_WIRKUNG / HAUS_FEUER_WIRKUNG), pos, wer);
    }
  }

  /** Gegenstück zu feuerNaehe (Claude 24.12., Alex: Basiswerte gleich): Wasser knapp neben einem brennenden Haus löscht so stark, wie Feuer dort anfacht. */
  function wasserNaehe(pos, menge, wer) {
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar || haus.zustand === "zerstoert") continue;      // brennend: löschen, heil: nass machen
      const r = haus.halbmesser, d = Math.hypot(pos[0] - haus.position.x, pos[2] - haus.position.z);
      if (d > r + NAehe_FEUER_REICHweite) continue;
      reaktionHaus(haus.id, "wasser", (menge || 0) * (d <= r ? 1 : 1 - (d - r) / NAehe_FEUER_REICHweite) * (NAehe_FEUER_WIRKUNG / HAUS_WASSER_WIRKUNG), pos, wer);
    }
  }

  /** Glut saugen (Feuerdrache nahe einem brennenden Haus, quellen.js).
   *  Solange gesaugt wird, wächst das Feuer nicht nach ( nets-enkung
   *  -0,05/s wie in der Gleichgewichtstabelle). */
  function saugeGlut(hausId, dt) {
    const haus = stadt.haeuser.find(h => h.id === hausId);
    if (!haus || haus.zustand !== "brennt") return false;
    haus.feuer = Math.max(0, haus.feuer - SAUGE_RATE * dt);
    haus.gesaugtBis = letzterZeit + 0.5;
    if (haus.feuer <= 0) loesche(haus);
    return true;
  }

  /** Ruine glimmt und raucht noch eine Weile */
  function glimme(haus, dt) {
    if (haus.glimmst > 0) {
      haus.glimmst = Math.max(0, haus.glimmst - dt / GLIMM_DAUER);
      if (Math.random() < dt * 6 * haus.glimmst) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * haus.halbmesser * 0.7;
        partikel.feuer.spawn({
          x: haus.position.x + Math.cos(a) * r,
          y: haus.position.y + haus.hoehe * 0.15 + Math.random(),
          z: haus.position.z + Math.sin(a) * r,
          vx: 0, vy: 1 + Math.random() * 1.5, vz: 0,
          groesse: 0.16, grow: 0, leben: 0.4 + Math.random() * 0.4,
          r: 1, g: 0.45, b: 0.1, r1: 0.5, g1: 0.08, b1: 0.02,
          deckkraft: 0.8, fadeStart: 0.3, ohneKollision: true,
        });
      }
      if (Math.random() < dt * 3 * haus.glimmst) feuer.dampfEinzel(_p.set(
        haus.position.x + (Math.random() - 0.5) * haus.halbmesser,
        haus.position.y + haus.hoehe * 0.3,
        haus.position.z + (Math.random() - 0.5) * haus.halbmesser));
    }
  }
  function zeigeWennNeu(haus) {
    // Bild nur aktualisieren, wenn sich der sichtbare Zustand ändert
    // (als eine Zahl statt als Text – je Haus und Schritt entstand sonst ein Feld und eine Zeichenkette)
    const visuell = (((Math.round(haus.russ * 20) * 128 + Math.round(haus.gesundheit * 20)) * 128 + Math.round(haus.aufbau * 10)) * 128 + Math.round(haus.glimmst * 10)) * 128 + Math.round((haus.naesse || 0) * 10);
    if (visuell !== haus._visuell || haus._visuellZ !== haus.zustand) {
      haus._visuell = visuell; haus._visuellZ = haus.zustand;
      stadt.setzeHausBild(haus);
    }
  }
  /** Mehrspieler-Client (Claude 24.12.): Zustand, Feuer und Gesundheit kommen vom Server; Glut, Ruß und Baufortschritt laufen dazwischen hier weiter. Vorher
   *  glommen Ruinen dort bis zum Aufbau, gelöschte Häuser blieben sauber, und jedes Haus stand 70 s lang als 30 % hoher Rohbau da. */
  function netzSchritt(dt) {
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar) continue;
      if (haus.zustand === "zerstoert") glimme(haus, dt);
      else if (haus.zustand === "aufbau") haus.aufbau = Math.min(1, haus.aufbau + dt / AUFBAU_DAUER);
      else if (haus.zustand === "brennt") haus.russ = Math.min(1, haus.russ + RUSS_RATE * haus.feuer * dt);
      else if (haus.russ > 0) haus.russ = Math.max(0, haus.russ - RUSS_ABBLAUEN * dt);
      zeigeWennNeu(haus);
    }
  }

  // ------------------------------------------------------------ Schritt
  let letzterZeit = 0;

  function aktualisiere(dt, zeit) {
    letzterZeit = zeit;
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar) continue;
      if (haus.naesse > 0) haus.naesse = Math.max(0, haus.naesse - dt / NAESSE_DAUER);   // trocknet in 45 s

      if (haus.zustand === "brennt") {
        // Feuer wächst von selbst langsam bis 1 – außer es wird gerade
        // Glut abgesaugt (dann sinkt es netto)
        if (zeit > (haus.gesaugtBis ?? -100)) {
          haus.feuer = Math.min(1, haus.feuer + WACHSTUM * dt);
        }
        // Brennen kostet Gesundheit; Ruß steigt mit
        haus.gesundheit = Math.max(0, haus.gesundheit - SCHADEN_RATE * haus.feuer * dt);
        haus.russ = Math.min(1, haus.russ + RUSS_RATE * haus.feuer * dt);
        // Übergreifen: voll über der Schwelle seit > 8 s -> Nachbar
        if (haus.feuer > UEBERGRIEF_SCHWELLE) {
          haus.vollZeit = (haus.vollZeit || 0) + dt;
          if (haus.vollZeit > UEBERGRIEF_WARTEZEIT) {
            for (const nachbar of stadt.haeuser) {
              if (nachbar === haus || !nachbar.brennbar) continue;
              if (nachbar.zustand === "zerstoert" || nachbar.zustand === "brennt") continue;
              if ((nachbar.naesse || 0) > NAESSE_UEBERGRIEF) continue;   // nass: springt nicht über (Alex 11.12.)
              const d = Math.hypot(nachbar.position.x - haus.position.x,
                nachbar.position.z - haus.position.z);
              if (d < UEBERGRIEF_DISTANZ && Math.random() < UEBERGRIEF_CHANCE * dt) {
                entzuende(nachbar, 0.3, haus.zuender);      // übergesprungen: zählt für den, der das erste Feuer gelegt hat
              }
            }
          }
        } else {
          haus.vollZeit = 0;
        }
        // Brandherde folgen der Feuerstärke
        syncHerde(haus);
        if (haus.gesundheit <= 0) zerstoere(haus);

      } else if (haus.zustand === "zerstoert") {
        glimme(haus, dt);
        // Nach der (je Haus ausgelosten) Wartezeit ohne Feuer: Wiederaufbau
        if (zeit - (haus.zeitZerstoert || 0) > AUFBAU_WARTEZEIT * (haus.aufbauFaktor || 1)) beginneAufbau(haus);

      } else if (haus.zustand === "aufbau") {
        // Gerüst sichtbar, Gesundheit steigt mit dem Fortschritt
        haus.aufbau = Math.min(1, haus.aufbau + dt / AUFBAU_DAUER);
        haus.gesundheit = Math.max(haus.gesundheit, haus.aufbau);
        if (haus.aufbau >= 1) {
          haus.zustand = "heil";
          haus.gesundheit = 1;
          haus.russ = Math.min(haus.russ, 0.3);
          haus.zeitOhneFeuer = zeit;
          melde("wiederhergestellt", haus);
          stadt.setzeHausBild(haus);
        }

      } else {
        // heil: Beschädigung erholt sich langsam, Ruß bläst ab
        if (zeit - (haus.zeitOhneFeuer ?? -100) > ERHOLUNG_VERZÖGERUNG && haus.gesundheit < 1) {
          haus.gesundheit = Math.min(1, haus.gesundheit + ERHOLUNG_RATE * dt);
        }
        if (haus.russ > 0) haus.russ = Math.max(0, haus.russ - RUSS_ABBLAUEN * dt);
      }

      zeigeWennNeu(haus);
    }
  }

  // ------------------------------------------------------------ Prüfschnitt
  function haeuserDaten() {
    return stadt.haeuser.filter(h => h.brennbar).map(h => ({
      id: h.id, art: h.art, zustand: h.zustand,
      feuer: +h.feuer.toFixed(3), gesundheit: +h.gesundheit.toFixed(3),
      russ: +h.russ.toFixed(3), aufbau: +h.aufbau.toFixed(3), naesse: +(h.naesse || 0).toFixed(2),
      x: +h.position.x.toFixed(1), y: +h.position.y.toFixed(1), z: +h.position.z.toFixed(1),
      brennbar: h.brennbar,
    }));
  }

  function setzeHaus(id, o) {
    const haus = stadt.haeuser.find(h => h.id === id);
    if (!haus || !haus.brennbar || !o) return false;
    if (typeof o.gesundheit === "number") haus.gesundheit = THREE.MathUtils.clamp(o.gesundheit, 0, 1);
    if (typeof o.feuer === "number") haus.feuer = THREE.MathUtils.clamp(o.feuer, 0, 1);
    if (typeof o.naesse === "number") haus.naesse = THREE.MathUtils.clamp(o.naesse, 0, 1);
    if (o.zustand === "heil" || o.zustand === "brennt" || o.zustand === "zerstoert" || o.zustand === "aufbau") {
      if (o.zustand === "brennt") return entzuende(haus, typeof o.feuer === "number" ? Math.max(0.03, haus.feuer) : Math.max(0.4, haus.feuer));      // Mindeststärke nur ohne Angabe (kleine Brände sahen im Mehrspieler zu groß aus)
      haus.bauRest = undefined;
      if (o.zustand === "zerstoert") { if (haus.zustand !== "zerstoert") zerstoere(haus); return true; }      // nicht bei jeder Meldung neu zerstören (die Glut sprang auf voll zurück)
      if (o.zustand === "aufbau") {
        if (typeof o.aufbau === "number") haus.aufbau = THREE.MathUtils.clamp(o.aufbau, 0, 1);
        haus.feuer = 0; haus.zustand = "aufbau"; syncHerde(haus); stadt.setzeHausBild(haus); return true;
      }
      loescheOderHeil(haus);
    }
    haus._visuell = null;
    stadt.setzeHausBild(haus);
    // Konsistenz: feuer > 0 => brennt; feuer 0 => nicht mehr brennend
    if (haus.feuer > 0.05 && (haus.zustand === "heil" || haus.zustand === "aufbau")) {
      entzuende(haus, haus.feuer);
    } else if (haus.feuer <= 0.001 && haus.zustand === "brennt") {
      loesche(haus);
    }
    return true;
  }
  function loescheOderHeil(haus) {
    if (haus.zustand === "brennt") { loesche(haus); return; }
    haus.feuer = 0; haus.zustand = "heil";
    syncHerde(haus);
    stadt.setzeHausBild(haus);
  }

  function reset() {
    for (const haus of stadt.haeuser) {
      if (!haus.brennbar) continue;
      haus.herde = null; haus.bauRest = undefined;
      haus.naesse = 0;
      haus.glimmst = 0;
      haus.vollZeit = 0;
      haus.zeitOhneFeuer = 0;
      haus.zeitZerstoert = -100;
      haus.aufbauFaktor = 1;
    }
    feuer.liste.length = 0;   // auch Testfeuer raus (Rundenstart)
    stadt.zuruecksetzen();
  }

  return {
    aktualisiere, reaktionHaus, feuerNaehe, wasserNaehe, netzSchritt, saugeGlut, entzuende, loesche,
    benetze, trockne, schutzFaktor,
    naesseKonstanten: { NAESSE_DAUER, NAESSE_STRAHL, NAESSE_SCHUTZ, TROCKNEN_STRAHL, NAESSE_UEBERGRIEF },
    aufbauKonstanten: { AUFBAU_WARTEZEIT, AUFBAU_STREUUNG, AUFBAU_DAUER },
    haeuserDaten, setzeHaus, reset,
    setzeEreignisCb: (cb) => { ereignisCb = cb; },
  };
}