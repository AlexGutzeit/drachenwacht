// kern.js – Etappe 6a: der Spielkern (Welt-Simulation ohne Browser).
// Baut alle Systeme auf, die die Welt verändern (Welt, Stadt, Drachen, KI,
// Kampfsystem, Häuser/Feuer, Quellen, Dampffelder, Tornado, Katapult, Ei,
// Modus/Runden) und enthält den Simulationsschritt – OHNE Kamera, Ton,
// HUD-Aktualisierung und Tastatur/Touch. Die Darstellung (main.js bzw.
// später der Mehrspieler-Server) hängt sich über Ereignisse an den Kern:
//   kern.beiEreignis(fn)  – fn({typ, ...}) wird synchron im Schritt aufgerufen
// Ereignisse:
//   hinweis{text}            – HUD-Hinweis (z. B. „Zu wenig Ausdauer für Rolle“)
//   rundenende{details}      – Runde/Match vorbei (Ende-Bildschirm)
//   rundenwechsel{d}         – Ei-Match: Zwischenbildschirm
//   hauptmenue{}             – zurück zum Startbildschirm (Logik erledigt)
//   katapultZiel{aktiv}      – Katapult-Zielmodus an/aus
//   artWechsel{art}          – Spieler-Art gewechselt
//   kameraZuruecksetzen{}    – Kamera neu aufsetzen (Rundenbeginn)
//   schubZurueck{wert}       – Schubhebel wegen leerer Ausdauer zurückgesprungen
//   puffer{rolle,looping}    – Rollen-/Looping-Puffer der Steuerung verbrauchen
// Spieler-Eingabe: kern.setzeEingabe(dracheId, eingabe) + kern.setzeNestTipp(an).
import * as THREE from "three";
import { liesSeed, erzeugeZufall } from "./zufall.js";
import { erzeugeWelt } from "./welt.js";
import { erzeugeStadt } from "./stadt.js";
import { erzeugeHoehlen } from "./hoehlen.js";
import { erzeugeBaeche } from "./baeche.js";
import { erzeugeDrachenVerwaltung } from "./drachen.js";
import { erzeugeKI } from "./ki.js";
import { erzeugeKampf } from "./kampf.js";
import { erzeugePartikelSystem } from "./partikel.js";
import { erzeugeStrahlen } from "./strahlen.js";
import { erzeugeGriffSystem } from "./griff.js";
import { erzeugeDuellSystem } from "./duell.js";
import { erzeugeFeuerSystem } from "./feuer.js";
import { erzeugeBrennSystem } from "./brennen.js";
import { erzeugeDampfSystem, STRAHL_DAMPF_STAERKE, STRAHL_DAMPF_MAX, STRAHL_DAMPF_RADIUS, TORNADO_DAMPF_STAERKE,
  LAVA_DAMPF_STAERKE, LAVA_DAMPF_MAX, LAVA_DAMPF_RADIUS, LAVA_DAMPF_HOEHE } from "./dampf.js";
import { erzeugeKatapult } from "./katapult.js";
import { erzeugeQuellen } from "./quellen.js";
import { erzeugeModus } from "./modus.js";
import { erzeugeTornadoSystem } from "./tornado.js";
import { erzeugeEi } from "./ei.js";
import { spur } from "./spur.js";

/**
 * erzeugeKern({ szene, partikel, seed, spielerArt, netz })
 *  szene   – THREE.Scene (Kern fügt ihre Systeme hinein)
 *  partikel– optionales Partikelsystem der Darstellung (sonst wird eines erzeugt)
 *  netz    – Etappe 6b2: Mehrspieler-Client. Der eigene Drache läuft lokal
 *            (Flugphysik/Steuerung wie im Einzelspieler), alles andere kommt
 *            per kern.uebernehme(zustand) vom Server: keine Schäden, kein
 *            Brennen, keine KI, keine Wertung lokal – nur Darstellung.
 */
export function erzeugeKern({ szene, partikel: partikelVonAussen, seed: seedArg, mehrspieler,
                              netz: netzArg, spielerArt: artVonAussen } = {}) {
  const seed = seedArg !== undefined ? seedArg : liesSeed();
  // Etappe 6b2: Netz-Modus (Mehrspieler-Client – der Server rechnet die Welt)
  const netzModus = !!netzArg;
  // Etappe 6b1: Mehrspieler-Konfiguration (Server). Vorhanden → der Kern
  // nimmt ferngesteuerte Drachen + Bots statt „ein Spieler + KI“ auf.
  // { spieler: [{id, name, art, team}], bots: {art: "keine"|"gleich"|"gleichPlus", plus}, schwierigkeit }
  const msKonfig = mehrspieler || null;
  const zufall = erzeugeZufall(seed);
  const parameter = new URLSearchParams(typeof location !== "undefined" ? location.search : "");

  // ---------------------------------------------------------------
  // Ereignisse (Darstellung hängt sich hier an; der Kern ruft nie DOM-Code)
  const ereignisFns = [];
  function beiEreignis(fn) { ereignisFns.push(fn); }
  function emit(e) { for (const fn of ereignisFns) fn(e); }

  // ---------------------------------------------------------------
  // Systeme (Reihenfolge wie in main.js)
  const welt = erzeugeWelt({ szene, seed });
  const stadt = erzeugeStadt({ szene, zufall, hohen: welt.hohen });
  const partikel = partikelVonAussen || erzeugePartikelSystem({ szene });
  const feuerSys = erzeugeFeuerSystem({ szene, partikel, hohen: welt.hohen });
  const hoehlenSys = erzeugeHoehlen({ szene, partikel, hohen: welt.hohen, zufallFn: zufall.naechste });
  const strahlen = erzeugeStrahlen({ szene, partikel, hohen: welt.hohen, stadt, feuer: feuerSys, hoehlen: hoehlenSys });

  // Etappe 4: Häuser brennen/löschen + Quellen + Dampffelder
  const brennen = erzeugeBrennSystem({ stadt, feuer: feuerSys, partikel });
  // Netz-Modus: Treffer auf Häuser ändern hier NICHTS (nur der Server
  // entscheidet Zünden/Löschen – der Zustand kommt per uebernehme).
  let nurBild = false;      // Film zur Runde (film.js): Strahlen und Feuer werden nur gezeigt, sie verändern nichts
  if (!netzModus) feuerSys.setzeHausBrandCb((hausId, art, menge, pos) => nurBild ? undefined : brennen.reaktionHaus(hausId, art, menge, pos, strahlen.werTrifft()));
  const dampfSys = erzeugeDampfSystem();
  if (!netzModus) strahlen.setzeHausTreffer((art, zielTyp, id, menge, pos) => {
    if (nurBild) return;
    const wer = strahlen.werTrifft();
    if (zielTyp === "haus") brennen.reaktionHaus(id, art, menge, pos, wer);
    else if (zielTyp === "boden") { if (art === "feuer") brennen.feuerNaehe(pos, menge, wer); else brennen.wasserNaehe(pos, menge, wer); }
    // Etappe 5a: Wasser trifft ein brennendes Haus -> Dampffeld
    if (art === "wasser" && zielTyp === "haus") {
      const haus = stadt.haeuser.find(h => h.id === id);
      if (haus && haus.brennbar && haus.feuer > 0.05) {
        dampfSys.erzeuge(pos[0], pos[1], pos[2], 0.6);
      }
    }
  });
  const quellenSys = erzeugeQuellen({
    szene, partikel, hohen: welt.hohen, stadt, strahlen,
    feuer: feuerSys, hoehlen: hoehlenSys, brennen,
  });
  // Claude 20.12.: Bach zum See und Lavastrom zum Lavafeld – nur Zeichnung, ohne jede Wirkung aufs Spiel
  const baeche = erzeugeBaeche({ szene, hohen: welt.hohen, hoehlen: hoehlenSys, lavaspalte: quellenSys.lavaspaltePos, lavafeldAbstand: quellenSys.feldAbstand, lavafeldWinkel: quellenSys.lavaWinkel, lavafeldGruppe: quellenSys.lavafeldGruppe,
    gelaende: welt.gelaendeNetz, pflanzen: welt.pflanzen, bergwald: welt.zier ? welt.zier.bergwald : null, spiegel: welt.spiegelUniforms, ufer: welt.uferTiefe });
  welt.baeche = baeche;   // für Prüfungen und Bilder (info, loeseAusbruchAus)

  // Drachenverwaltung + Kampfsystem
  const verwaltung = erzeugeDrachenVerwaltung({ szene, hohen: welt.hohen, stadt, hoehlen: hoehlenSys, partikel });
  const kampf = erzeugeKampf({ verwaltung, hohen: welt.hohen, partikel, stadt, dampf: dampfSys, strahlen,
    lavaAbstand: (x, z) => quellenSys.feldAbstand(x, z) });

  // Etappe 5b: Tornado
  const tornadoSys = erzeugeTornadoSystem({ szene, hohen: welt.hohen, stadt,
    feuer: feuerSys, partikel, strahlen, verwaltung, brennen });
  tornadoSys.setzeLavaspalte(quellenSys.lavaspaltePos, quellenSys.feldAbstand);
  let tornadosKugeln = [];
  strahlen.setzeTornados(() => tornadosKugeln);
  strahlen.setzeTornadoTrefferCb((tornadoArt, strahlArt, menge, x, y, z) => {
    // Netz-Client: nur der Server verändert Tornados
    if (!netzModus && !nurBild) tornadoSys.trefferAuf(tornadoArt, strahlArt, menge, [x, y, z]);
  });
  // Claude 14.12. (Alex): Dampf schadet Feuerdrachen (kampf.js) – jetzt auch, wo Wasser- auf Feuerstrahl trifft
  // (kleines, schwaches Feld) und wo sich die beiden Tornados begegnen (großes Feld, wandert mit).
  if (!netzModus) {
    strahlen.setzeStrahlDampfCb((x, y, z) => nurBild ? undefined : dampfSys.erzeuge(x, y, z, STRAHL_DAMPF_STAERKE, { max: STRAHL_DAMPF_MAX, radius: STRAHL_DAMPF_RADIUS, leise: true }));
    tornadoSys.setzeTreffenCb((x, y, z, radius) => dampfSys.erzeuge(x, y, z, TORNADO_DAMPF_STAERKE, { radius, bewegt: true, max: TORNADO_DAMPF_STAERKE }));
  }
  // Wasser auf das Lavafeld (Alex 14.12.): Dampf steigt über der Lava auf – dort tanken, heilen und kreisen die
  // Feuerdrachen. Der Rückruf meldet „hier ist Lava“ (dann zeichnet strahlen.js die Wolke, auch beim Mehrspieler-Client);
  // das Dampffeld selbst legt nur der rechnende Kern an.
  {
    const lavaY = quellenSys.info().lavaspalte.y;
    strahlen.setzeBodenWasserCb((x, y, z) => {
      if (quellenSys.feldAbstand(x, z) >= 1) return false;
      // (das Lavafeld liegt nicht eben: der Dampf steigt von der AUFSCHLAGSTELLE auf, nicht von der Höhe der Feldmitte)
      if (!netzModus && !nurBild) dampfSys.erzeuge(x, Math.max(y, lavaY - 3) + LAVA_DAMPF_HOEHE, z, LAVA_DAMPF_STAERKE, { max: LAVA_DAMPF_MAX, radius: LAVA_DAMPF_RADIUS });
      return true;
    });
  }

  // Etappe 5a: Katapult der Feuerseite
  const katapultSys = erzeugeKatapult({ szene, hohen: welt.hohen, stadt, brennen,
    partikel, hoehlen: hoehlenSys, verwaltung });
  // Etappe 6b3: Einschlag als Ereignis melden (der Server worker reicht es
  // an die Clients weiter; der Client selbst feuert nicht lokal)
  katapultSys.setzeEinschlagCb((pos) => emit({ typ: "katapultEinschlag", pos }));
  // Alex 14.12.: Wasserstrahl auf das Katapult löscht seine Ladung (es lädt danach neu) – mit Dampf. Am Mehrspieler-
  // Client entscheidet der Server über die Ladung; dort gibt es nur die Wolke.
  strahlen.setzeKatapultWasserCb((x, y, z, menge) => {
    if (!katapultSys.trifftKatapult(x, y, z)) return false;
    if (netzModus) return !!(katapultDaten && (katapultDaten.b || katapultDaten.l > 0));
    return katapultSys.loesche(menge, x, y, z);
  });
  katapultSys.setzeGeloeschtCb((x, y, z) => dampfSys.erzeuge(x, y, z, 0.6));
  // Etappe 5g: Feuerball abgefangen – der Wasserdrache stirbt ÜBER das
  // Kampfsystem (Schaden 0 + Tod im nächsten kampf.aktualisiere; die
  // Schützen-Zuordnung läuft über d.gegnerTreffer = der Feuerdrache, der
  // das Katapult abgefeuert hat). Der Server reicht das Ereignis weiter.
  katapultSys.setzeAbfangCb((e) => {
    const d = verwaltung.finde(e.dracheId);
    if (!d || !d.lebt || d.unverwundbar) return;
    const s = e.schuetze !== null && e.schuetze !== undefined
      ? verwaltung.finde(e.schuetze) : null;
    d.gesundheit = 0;
    d.letzterTrefferZeit = zeit;
    if (s) d.gegnerTreffer = { id: s.id, zeit };
    emit({ typ: "katapultAbgefangen", pos: e.pos, dracheId: e.dracheId, schuetze: e.schuetze });
  });

  // Strahlen kollidieren mit allen lebenden Drachen (Kugeln um den Körper)
  strahlen.setzeDrachenKugeln(() => verwaltung.kugeln());

  // Etappe 5f: Goldenes Ei (nur Logik; das Modell hängt die Darstellung dran)
  const eiSys = erzeugeEi({ stadt, hohen: welt.hohen, hoehlen: hoehlenSys, verwaltung,
    callbacks: {
      holeDrachen: () => verwaltung.drachen,
      aufgenommen: (id) => modus.ereignisEi("aufgenommen", id),
      abgeliefert: (i) => { modus.ereignisEi("abgeliefert", i.id); modus.abgeliefern(i); },
    } });

  // Greifen (Alex 23.12.2026, griff.js): Drachen packen Drachen
  const griffSys = erzeugeGriffSystem({ verwaltung, hohen: welt.hohen, stadt, lavaAbstand: (x, z) => quellenSys.feldAbstand(x, z), holeEi: () => eiSys, netz: () => netzModus });
  // Strahlenduell (Alex 25.12.2026, duell.js): Wasser- und Feuerstrahl verkeilen sich
  const duellSys = erzeugeDuellSystem({ verwaltung, hohen: welt.hohen, stadt, griff: griffSys, holeEi: () => eiSys, vorrat: (id) => strahlen.vorrat(id), netz: () => netzModus });
  strahlen.setzeDampfRuhig((x, y, z) => nurBild ? bildRuhe.some((p) => Math.hypot(p.x - x, p.y - y, p.z - z) < 34) : duellSys.nah(x, y, z)); griffSys.setzeGesperrt((d) => duellSys.imDuell(d)); duellSys.beiEreignis((e) => emit(e));
  verwaltung.setzeGriff((d, e) => duellSys.filtere(d, griffSys.filtere(d, e)), (d) => griffSys.packt(d) ? { greift: true } : griffSys.gebunden(d) ? { gepackt: true } : null);
  tornadoSys.setzeGriffCb((d, x, y, z) => { if (duellSys.loese(d) && d.steuerung !== "fern") d.flug.stosse(x, y, z); duellSys.merkeStoss(d, x, y, z); return griffSys.reisse(d, x, y, z); }, (d) => griffSys.gebunden(d) || duellSys.imDuell(d));      // Druckwelle reißt ein Paar auseinander
  griffSys.beiEreignis((e) => emit(e)); eiSys.setzeGesperrt((d) => griffSys.gebunden(d));

  // KI-Steuerung (Etappe 3b)
  const ki = erzeugeKI({ verwaltung, hohen: welt.hohen, stadt, hoehlen: hoehlenSys, strahlen,
    quellen: quellenSys, katapult: katapultSys, tornado: tornadoSys, dampf: dampfSys, griff: griffSys, duell: duellSys,
    holeEi: () => eiSys });

  // ---------------------------------------------------------------
  // Etappe 6b2: Netz-Modus – Übernahme des Server-Zustands
  let eigeneDracheId = null;             // Drache-Id des eigenen Drachen (aus "los")
  let netzVerlust = 0;                   // Client: seit dem letzten Schritt verlorene eigene Gesundheit (Rückmeldung)
  let abhebenSeit = 0, abhebenGemeldet = false;           // Client hat "abheben" gemeldet – Server-Phasen "n" nicht mehr nachziehen
  let einmalNetzLage = false;            // Etappe 6c: Wiederverbinden – eigene Lage einmal vom Server übernehmen
  const ferneDrachen = new Map();        // Server-Drache-Id -> {d, zustand}
  let rundeDaten = { modus: "stadt", laeuft: false, zeitRest: 0, rundeNr: 1, rundenSiege: {} };
  let katapultDaten = null;
  const netzNamen = new Map();      // Mehrspieler-Client: Server-Drachen-Id -> Spielername (aus „los“)
  let tornadoLadungNetz = null;   // Claude 12.12.: {w, f, aw, af} Ladung + Abklingzeit vom Server (HUD im Mehrspieler)

  /** Server-Zustand (zustand.daten, 20×/s) übernehmen: fremde Drachen
   *  (Lage wird separat interpoliert und pro Bild gesetzt), eigene
   *  Gesundheit/Phase, Häuser-Delta, Katapult, Ei, Tornado, Rundenstand. */
  function uebernehme(daten) {
    if (!daten) return;
    // ---- Drachen
    const da = Array.isArray(daten.drachen) ? daten.drachen : [];
    for (const s of da) {
      if (s.i === eigeneDracheId) {
        const d = spieler;
        if (!d) continue;
        if (d.lebt && s.ph === "f" && d.gesundheit - s.g > 0) netzVerlust += d.gesundheit - s.g;
        d.gesundheit = s.g;
        // Tank/Glut: der Server rechnet (Dampf, Brunnen, Glut saugen) – die eigene Anzeige folgt ihm
        if (Array.isArray(s.v)) strahlen.setzeVorrat(d.id, { tank: +s.v[0] || 0, glut: +s.v[1] || 0 });
        // Etappe 6c: nach dem Wiederverbinden den eigenen Drache einmal an
        // Ort und Stelle setzen (gleiche Welt durch den Seed, keine Sprünge)
        if (einmalNetzLage && (s.ph === "f" || s.ph === "s")) {
          einmalNetzLage = false;
          d.flug.setze({ pos: s.p, kurs: ((-s.y * 180 / Math.PI) % 360 + 360) % 360,
            pitch: s.pi, tempo: s.te });
          d.gruppe.position.set(s.p[0], s.p[1], s.p[2]);
        }
        if (s.ph === "n") {
          // Nach einem gemeldeten Abheben darf der Server (der noch nicht
          // bestätigt hat) den lokalen Drache nicht zurück in das Nest ziehen.
          // Claude 23.12.: Meldet der Server „im Nest“, gilt das auch für einen Drachen, der hier noch tot ist (Tod im Hintergrund oder im Zwischenbild) oder unsichtbar
          // (ein verspätetes „wartet“) – vorher blieb der eigene Drache dann bis zum Rundenende tot bzw. unsichtbar
          if (!d.lebt || d.phase === "wartet" || !d.gruppe.visible) { abhebenGemeldet = false; verwaltung.wiedereinstieg(d, zeit); }
          else if (!abhebenGemeldet && d.phase !== "nest") verwaltung.setzeNest(d, zeit);
          else if (abhebenGemeldet && zeit - abhebenSeit > 1.2) { abhebenSeit = zeit; emit({ typ: "abhebenNochmal" }); }      // die Meldung ging unterwegs verloren – sonst flöge er nur auf dem eigenen Bildschirm
        }
        else if (s.ph === "f") {
          abhebenGemeldet = false;
          if (!d.lebt) verwaltung.wiedereinstieg(d, zeit);
        }
        else if ((s.ph === "s" || s.ph === "t") && d.lebt) verwaltung.sterbe(d, zeit);
        else if (s.ph === "w" && d.phase !== "wartet" && !(d.lebt && d.phase === "nest")) { d.phase = "wartet"; d.gruppe.visible = false; abhebenGemeldet = false; }
        continue;
      }
      let eintrag = ferneDrachen.get(s.i);
      if (!eintrag && s.ph !== "w" && s.ph !== "t") {
        const d = verwaltung.hinzu({ art: s.a ? "feuer" : "wasser", team: s.t ? "feuer" : "wasser",
          steuerung: "fern", spielerId: "netz" + s.i });
        d.netzId = s.i; d.spielerName = netzNamen.get(s.i) || "";
        eintrag = { d };
        ferneDrachen.set(s.i, eintrag);
      }
      if (!eintrag) continue;
      eintrag.d.netzTot = s.ph === "s" || s.ph === "t" || s.ph === "w";      // für den Todesschrei (ton.js)
      // Claude 24.12.: Leben und Tod der anderen übernehmen. Vorher standen ihre Balken immer auf 100 %, und über Abgeschossenen schwebte der Balken weiter
      eintrag.d.gesundheit = s.g; eintrag.d.lebt = !eintrag.d.netzTot; eintrag.d.netzPhase = s.ph;
      if (s.ph === "w") { eintrag.d.gruppe.visible = false; if (eintrag.zustand) eintrag.zustand.sp = 0; continue; }
      eintrag.d.gruppe.visible = true;
      eintrag.zustand = s;
    }
    for (const [id, e] of ferneDrachen) {
      if (!da.some(s => s.i === id)) {
        verwaltung.entferne(e.d.id);
        ferneDrachen.delete(id);
      }
    }
    // ---- Häuser (Delta; hv=1 → vollständige Liste, gleiche Behandlung)
    if (Array.isArray(daten.haeuser)) {
      for (const h of daten.haeuser) {
        brennen.setzeHaus(h.i, { zustand: h.z, feuer: h.f, gesundheit: h.g, aufbau: h.a, naesse: h.n || 0 });
      }
    }
    // ---- Katapult (Etappe 6b3: incl. fliegender Feuerbälle – der Client
    // zeichnet sie mit der vorhandenen Optik, der Einschlag kommt als Ereignis)
    katapultDaten = daten.katapult || null;
    tornadoLadungNetz = daten.tl || null;
    if (netzModus) katapultSys.uebernehmeNetz(katapultDaten ? katapultDaten.f : [], katapultDaten);
    // ---- Ei (nur Anzeige; die Regeln rechnet der Server)
    if (daten.ei && daten.ei.z) {
      if (rundeDaten.modus === "ei") {
        eiSys.setzeSichtbar(true);
        let traeger = null;
        if (daten.ei.t !== null && daten.ei.t !== undefined) {
          const fern = ferneDrachen.get(daten.ei.t);
          if (fern) traeger = fern.d.id;
          else if (daten.ei.t === eigeneDracheId && spieler) traeger = spieler.id;
        }
        eiSys.setze({ zustand: daten.ei.z, traeger, pos: daten.ei.p });
      }
    }
    // ---- Tornado (Etappe 6b3: Lage/Kraft/Radius übernehmen; der Client
    // folgt der Server-Lage weich – tornadoSys.aktualisiereNetz im Schritt)
    const tl = Array.isArray(daten.tornados) ? daten.tornados : [];
    if (netzModus) tornadoSys.uebernehme(tl);
    // ---- Rundenstand
    if (netzModus) griffSys.uebernehme(daten.griff, (i) => i === eigeneDracheId ? spieler : (ferneDrachen.get(i) || {}).d || null);
    if (netzModus) duellSys.uebernehme(daten.duell, (i) => i === eigeneDracheId ? spieler : (ferneDrachen.get(i) || {}).d || null);
    if (daten.runde) rundeDaten = daten.runde;
  }

  // Strahl-Quellen (werden pro Schritt neu gefüllt)
  const strahlQuellen = [];
  let eiSichtbar = false;   // Ei-Logik läuft nur, wenn das Ei sichtbar ist

  // ---------------------------------------------------------------
  // Modus/Rundenlogik + Spieler-Drache
  let spieler = null;
  let spielerArt = artVonAussen || (parameter.get("art") === "feuer" ? "feuer" : "wasser");

  function erzeugeSpieler(art, pos, kurs) {
    spieler = verwaltung.hinzu({
      art, steuerung: "spieler", spieler: true, begrenztVorrat: true,
      pos, kurs,
    });
  }

  function positioniereSpielerAmStart() {
    if (!spieler) return;   // Mehrspieler: kein Einzel-Spielerdrache
    const h = hoehlenSys.hoehlen[spielerArt];
    const yaw = h.orientierung;
    spieler.flug.setze({
      pos: [h.ausgang.x, h.ausgang.y, h.ausgang.z],
      kurs: (-yaw * 180 / Math.PI + 360) % 360,
    });
    spieler.gruppe.position.set(h.ausgang.x, h.ausgang.y, h.ausgang.z);
    spieler.gruppe.rotation.set(0, yaw, 0);
    spieler.gesundheit = 100;
    spieler.lebt = true; spieler.aufprallZeit = -100;      // sonst galt die Wartezeit nach dem nächsten Tod schon als abgelaufen (24.12.)
    spieler.phase = "flug";
  }

  function setzeSpielerArt(art) {
    if (art !== "wasser" && art !== "feuer") return spielerArt;
    if (art === spielerArt && spieler) return spielerArt;
    const alt = spieler;
    const pos = alt ? alt.gruppe.position.toArray() : null;
    const kurs = alt ? alt.flug.info().kurs : null;
    if (alt) verwaltung.entferne(alt.id);
    spielerArt = art;
    erzeugeSpieler(art, pos, kurs);
    emit({ typ: "artWechsel", art });
    return spielerArt;
  }

  /** Stadt, Drachen, Vorräte und Zeit zurücksetzen + Teams aufstellen. */
  function aufstellungStarte(runde) {
    // Etappe 5e: KI über den Modus informieren, BEVOR die Teams aufgestellt
    // werden (die Rollen Stadtkümmerer/Krieger werden bei ki.neu verteilt)
    ki.setzeModus({ modus: runde.modus, stadtZaehlt: runde.tdm ? runde.tdm.stadtZaehlt : true });
    // Etappe 5f: Goldenes Ei – Ei aufstellen/ausblenden; die Stadt bleibt zwischen
    // den Runden im Zustand (nur bei der ersten Runde zurücksetzen)
    if (runde.ei) {
      eiSichtbar = true;
      eiSys.setzeSichtbar(true);
      eiSys.aufstellen();
    } else {
      eiSichtbar = false;
      eiSys.setzeSichtbar(false);
    }
    if (!(runde.ei && runde.ei.stadtBleibt)) brennen.reset();
    dampfSys.reset();
    kampf.raeumeMeldungen();   // keine Abschuss-Meldung der alten Runde in die neue mitnehmen
    katapultSys.reset();
    quellenSys.reset();
    tornadoSys.reset(); griffSys.raeume(); duellSys.raeume();
    spur.reset();
    ki.alleEntfernen();
    // Etappe 6b1: Mehrspieler – ferngesteuerte Drache in ihre Nester, Bots
    // füllen je Raum-Einstellung auf. Der Einzelspieler-Weg unten bleibt
    // unverändert (nur bei msKonfig wird hier verzweigt).
    if (msKonfig) {
      aufstellungMehrspieler(runde);
      return;
    }
    setzeSpielerArt(runde.art);
    // Etappe 5f: der Spieler war vielleicht Träger – Tragedelegat zurücknehmen
    spieler.flug.setzeTraeger(false);
    strahlen.setzeVorrat(spieler.id, { tank: 1, glut: 1 });
    const gegner = runde.art === "wasser" ? "feuer" : "wasser";
    if (!runde.ohneSpieler) {
      spieler.unverwundbar = false;
      spieler.gruppe.visible = true;
      positioniereSpielerAmStart();
      // Etappe 5a: Rundenbeginn im Nest – Spieler hebt per Tipp/Taste ab
      verwaltung.setzeNest(spieler, zeit);
      emit({ typ: "kameraZuruecksetzen" });
    } else {
      // Nur KI: Spielerdrache ausgeblendet/unverwundbar, weit weg
      spieler.unverwundbar = true;
      spieler.gruppe.visible = false;
      spieler.flug.setze({ pos: [480, 130, 480], kurs: 135 });
      spieler.gruppe.position.set(480, 130, 480);
      // Claude 24.12.: wirklich aus dem Spiel. Der unsichtbare Drache flog sonst über die Karte, schluckte Strahlen, fing Feuerbälle ab und zählte beim Tornado als Wasserdrache mit
      spieler.lebt = false; spieler.phase = "wartet"; spieler.aufprallZeit = -100;
    }
    // Teams 3 gegen 3: ohne Spieler 3 KI im eigenen Team, sonst 2 + Spieler
    for (let i = 0; i < (runde.ohneSpieler ? 3 : 2); i++) {
      ki.neu({ art: runde.art, schwierigkeit: runde.schwierigkeit, team: runde.art });
    }
    for (let i = 0; i < 3; i++) {
      ki.neu({ art: gegner, schwierigkeit: runde.schwierigkeit, team: gegner });
    }
  }

  /** Mehrspieler-Aufstellung (Etappe 6b1): je Spieler ein ferngesteuerter
   *  Drache (steuerung "fern") im Nest, Bots als KI nach Raum-Einstellung.
   *  Bei erneutem Rundenstart (z. B. Ei-Zwischenrunde) bleiben die Drachen
   * mit ihrer Id erhalten – der Client kennt seine Drache-Id. */
  function aufstellungMehrspieler(runde) {
    for (const m of msKonfig.spieler) {
      let d = verwaltung.drachen.find(x => x.spielerId === m.id && x.steuerung !== "spieler") || null;
      if (d && d.steuerung !== "fern") { d.steuerung = "fern"; d.eingabeFn = null; }      // war gerade auf dem Heimflug (Verbindung weg) – sonst entstand ein zweiter Drache
      if (d && (d.art !== m.art || d.team !== m.team)) {
        verwaltung.entferne(d.id);   // Team/Art darf sich vor dem Start nicht ändern – Absicherung
        d = null;
      }
      if (!d) {
        d = verwaltung.hinzu({ art: m.art, team: m.team, steuerung: "fern", spieler: true,
          begrenztVorrat: true, spielerId: m.id });
      }
      d.spielerName = m.name || "";   // für die Wertung (statt „Du“ bei allen)
      // Frisch in die Runde: voll, lebend, im Nest (Wiedereinstieg hebt der Client per abheben)
      d.gesundheit = 100; d.lebt = true; d.aufprallZeit = -100;
      d.gruppe.visible = true; d.unverwundbar = false;
      d.flug.setzeTraeger(false);
      strahlen.setzeVorrat(d.id, { tank: 1, glut: 1 });
      verwaltung.setzeNest(d, zeit);
    }
    // Bots (Alex 07.12.): „keine“ / „gleich“ (beide Teams auf das größere,
    // mind. 3) / „gleichPlus“ (+N). Nie mehr als 6 je Team (Nester).
    const bots = msKonfig.bots || { art: "keine" };
    const anzahl = { wasser: 0, feuer: 0 };
    for (const d of verwaltung.drachen) anzahl[d.team]++;
    const groesser = Math.max(anzahl.wasser, anzahl.feuer);
    let soll = null;
    if (bots.art === "gleich") soll = Math.max(3, groesser);
    else if (bots.art === "gleichPlus") soll = Math.max(3, groesser + (Number(bots.plus) || 0));
    if (soll !== null) soll = Math.min(6, soll);
    for (const team of ["wasser", "feuer"]) {
      const bis = soll !== null ? soll : anzahl[team];
      for (let i = anzahl[team]; i < bis; i++) {
        ki.neu({ art: team, schwierigkeit: msKonfig.schwierigkeit, team });
      }
    }
  }

  const modus = erzeugeModus({ stadt, brennen, ki, kampf, callbacks: {
    holeQuellen: () => strahlQuellen,
    holeDrachen: () => verwaltung.drachen,
    starteAufstellung: aufstellungStarte,
    zeigeEnde: (details) => emit({ typ: "rundenende", details }),
    // Etappe 5f: Zwischenbildschirm mit Rundenstand
    zeigeRundenende: (d) => emit({ typ: "rundenwechsel", d }),
    // Alex 10.12.: Verlängerung – Hinweis an alle; Ei läuft weiter, solange es getragen wird
    hinweis: (text) => emit({ typ: "hinweis", text }),
    eiGetragen: () => { const i = eiSys.info(); return !!(i && i.zustand === "getragen"); },
    hauptmenue: () => {
      ki.alleEntfernen();
      if (!spieler) return;
      spieler.unverwundbar = false;
      spieler.gruppe.visible = true;
      positioniereSpielerAmStart();
      emit({ typ: "hauptmenue" });
    },
  }});
  // Etappe 6b2: im Netz-Modus zählt der Server – keine lokale Modus-Wertung.
  if (!netzModus) brennen.setzeEreignisCb((e) => modus.ereignis(e, () => strahlQuellen));

  function starteRunde({ modus: spielmodus = "stadt", art, schwierigkeit = "normal",
                         dauer, ohneSpieler = false, ziel, stadtZaehlt } = {}) {
    // TDM: Zeitgrenze fest 10 min (Etappe 5e)
    const dauerSek = spielmodus === "tdm" ? 600 : (dauer !== undefined ? dauer : 300);
    modus.starteRunde({ modus: spielmodus, art: art || "wasser", schwierigkeit, dauer: dauerSek, ohneSpieler, ziel, stadtZaehlt });
  }

  // Spieler-Drache gleich anlegen (Art wie in main.js: ?art=)
  // – im Mehrspieler entfällt das (dort gibt es ferngesteuerte Drachen).
  if (!msKonfig) erzeugeSpieler(spielerArt);

  // ---------------------------------------------------------------
  // Eingabe (Browser: main.js füttert den Spielerdrachen; später der Server
  // die Drachen entfernter Spieler)
  const eingabequellen = new Map();          // dracheId -> Eingabe-Objekt
  const gesperrtSpucken = new Map();         // dracheId -> nach Schuss „Spucken“ gesperrt
  const spuckenVorher = new Map();           // Katapult-Zielmodus: Flanken-Erkennung
  let nestTipp = false;                      // Tipp/Taste hebt aus dem Nest ab
  let fbWarnZeit = -1e9;                     // Etappe 5g: letzte „Feuerball!“-Warnung
  function setzeEingabe(dracheId, eingabe) {
    if (eingabe) eingabequellen.set(dracheId, eingabe);
  }
  function setzeNestTipp(an) { nestTipp = !!an; }

  // Maulposition/-Richtung in Weltkoordinaten (Strahl-/Zielhilfe-Quellen)
  const _maulPos = new THREE.Vector3();
  const _maulDir = new THREE.Vector3();
  const _geschw = new THREE.Vector3();
  function maulDaten(d) {
    d.modell.maulAnker.updateWorldMatrix(true, false);
    d.modell.maulAnker.getWorldPosition(_maulPos);
    d.modell.maulAnker.getWorldDirection(_maulDir);
    return { pos: _maulPos, richtung: _maulDir };
  }

  // ---------------------------------------------------------------
  // Simulation: ein fester Schritt (ohne Kamera, Ton, HUD, Tastatur/Touch)
  let zeit = 0;
  function schritt(dt) {
    // ---- Spieler-Eingabe an die Verwaltung geben + Nest-Abheben
    for (const d of verwaltung.drachen) {
      if (d.steuerung !== "spieler") continue;
      const eg = eingabequellen.get(d.id) || null;
      // Frischer Schuss: „Spucken“ (das noch gehalten wird) löst kein Abheben aus
      if (gesperrtSpucken.get(d.id) && !(eg || {}).spucken) gesperrtSpucken.delete(d.id);
      // Etappe 5a: Nest-/Katapult-Phase – Eingabe (oder Tipp) hebt ab
      const imZielmodus = katapultSys.zielmodusAktiv() && katapultSys.info().benutzer === d.id;      // nur der eigene Zielmodus sperrt das Abheben (24.12.)
      const wartend = (d.phase === "nest" ||
        (d.phase === "geparkt" && !imZielmodus)) && d.lebt;
      if (!wartend) nestTipp = false;
      if (wartend) {
        const tipp = nestTipp;
        nestTipp = false;
        const abhebenErlaubt = !((gesperrtSpucken.get(d.id) || false) && !!(eg && eg.spucken));
        if (abhebenErlaubt && (tipp || (eg && (eg.nicken || eg.kurve || eg.rolle || eg.boost || eg.spucken)))) {
          const zielAn = katapultSys.zielmodusAktiv();
          if (d.phase === "geparkt") verwaltung.abhebenHier(d, zeit);
          else verwaltung.abheben(d, zeit);
          if (netzModus) emit({ typ: "abgehoben" });      // der Server muss es erfahren – auch bei gehaltenem Knüppel oder Gamepad (23.12.)
          if (zielAn) { katapultSys.verlasseZielmodus(); emit({ typ: "katapultZiel", aktiv: false }); }
        }
        d.eingabe = { nicken: 0, kurve: 0, rolle: 0, boost: false, spucken: false };
        d.letzteEingabe = d.eingabe;
      }
      if (eg) d.eingabe = eg;
    }

    // KI: geplante Startwellen abarbeiten (vor der Drachenschleife)
    // (Netz-Modus: keine KI – der Server rechnet die Bots)
    if (!netzModus) ki.aktualisiere(zeit);

    verwaltung.aktualisiere(dt, zeit);
    griffSys.aktualisiere(dt, zeit); duellSys.aktualisiere(dt, zeit);

    // Quellen (Etappe 4): Tank/Glut/Heilen für ALLE Drachen nach den
    // aktuellen Positionen prüfen (gleiche Regeln für Spieler und KI)
    const quellenErgebnisse = quellenSys.aktualisiere(dt, verwaltung.drachen);

    // Rollen-/Looping-Puffer der Steuerung erst hier verbrauchen: die
    // Flugphysik hat ihn in diesem Schritt übernehmen können oder nicht.
    const fzSpieler = spieler ? spieler.letztesErgebnis : null;
    if (fzSpieler) {
      if (spieler.rolleGeloest) emit({ typ: "puffer", rolle: true, looping: false });
      if (fzSpieler.loopGeloest) emit({ typ: "puffer", rolle: false, looping: true });
      // kurze Rückmeldung, wenn ein Manöver an Ausdauer/Höhe scheiterte
      if (fzSpieler.loopVerweigert === "hoehe") emit({ typ: "hinweis", text: "Zu tief für Looping" });
      else if (fzSpieler.loopVerweigert === "ausdauer") emit({ typ: "hinweis", text: "Zu wenig Ausdauer für Looping (50 %)" });
      else if (fzSpieler.rolleVerweigert) emit({ typ: "hinweis", text: "Zu wenig Ausdauer für Rolle (15 %)" });
    }

    // ---- Strahlen: Quellen aller spuckenden Drachen sammeln
    strahlQuellen.length = 0;
    for (const d of verwaltung.drachen) {
      if (!d.lebt || d.phase !== "flug") continue;
      // Die WIRKSAME Eingabe zählt (KI liefert sie per eingabeFn)
      const wirksam = d.letzteEingabe || d.eingabe;
      const spucken = !!(wirksam && wirksam.spucken) || duellSys.imDuell(d);
      if (!spucken || griffSys.gebunden(d)) continue;
      const md = maulDaten(d);
      const fz = d.letztesErgebnis;
      const tempo = fz ? fz.tempo : 20;
      if (fz) {
        _geschw.set(Math.sin(fz.yaw) * Math.cos(fz.pitch), Math.sin(fz.pitch), Math.cos(fz.yaw) * Math.cos(fz.pitch)).multiplyScalar(fz.tempo);
      } else {
        _geschw.set(0, 0, 0);
      }
      strahlQuellen.push({
        spieler: d.spieler, id: d.id, art: d.art, aktiv: true,
        pos: md.pos.clone(), richtung: md.richtung.clone(), tempo,
        vel: _geschw.clone(),
        unbegrenzt: !d.begrenztVorrat,
      });
    }
    duellSys.strahlen(dt, strahlQuellen);
    strahlen.aktualisiere(dt, { art: spielerArt, quellen: strahlQuellen,
      pos: spieler ? spieler.gruppe.position : null });

    // ---- Kampfsystem: Schaden/Erholung/Tod aus den Strahl-Treffern
    // (Netz-Modus: Treffer/Tod entscheidet nur der Server)
    if (!netzModus) kampf.aktualisiere(dt, zeit, {
      quellen: strahlQuellen, drachentreffer: duellSys.bereinige(strahlen.holeDrachentreffer()),
      quellenErgebnisse,
    });
    else { kampf.netzRueckmeldung(dt, zeit, duellSys.bereinige(strahlen.holeDrachentreffer()), strahlQuellen, spieler, netzVerlust); netzVerlust = 0; }

    // Netz-Modus: Häuser-State kommt vom Server (kein lokales Brennen),
    // Tornado/Ei/Modus/Katapult rechnet ebenfalls nur der Server.
    if (!netzModus) brennen.aktualisiere(dt, zeit); else brennen.netzSchritt(dt);
    // Etappe 5b: Tornado (Ladung/Kreis-Erkennung, Zug, Wirkung, Optik)
    // (Netz-Modus: der Client folgt der Server-Lage weich – 6b3)
    if (!netzModus) tornadoSys.aktualisiere(dt, verwaltung.drachen);
    else {
      tornadoSys.aktualisiereNetz(dt);
      // Etappe 5g: der CLIENT rechnet den eigenen Drachen – der Tornado
      // (Aufzug/Wirbel) wirkt auch hier (aus dem Server-Abbild)
      tornadoSys.wirkeBewegungNetz(dt);
    }
    // Etappe 5f: Goldenes Ei (aufnehmen/fallen/zurück/abliefern)
    if (eiSichtbar) eiSys.aktualisiere(dt);
    spur.aktualisiere(dt);                 // Brandschneise/nasse Spur verblasst
    dampfSys.aktualisiere(dt);
    if (!netzModus) modus.aktualisiere(dt);
    feuerSys.aktualisiere(dt);
    hoehlenSys.aktualisiere(dt);
    baeche.aktualisiere(dt, typeof window !== "undefined" ? window.innerHeight : 0);   // Vulkanausbrüche takten (nur Zeichnung)

    // ---- Katapult (Etappe 5a): Nachladen + Feuerball + Zielmodus
    // (Netz-Modus: Katapult-Zustand + Feuerbälle kommen per uebernehme;
    // der eigene Schuss geht als „spucken“ an den Server, lokal wird nur
    // der Zielmodus verlassen – 6b3)
    if (!netzModus) katapultSys.aktualisiere(dt);
    else katapultSys.aktualisiereNetz(dt);
    // Etappe 5g: Warnung „Feuerball!“ für den Wasser-Spieler, solange ein Ball fliegt
    if (!netzModus && spieler && spieler.lebt && spieler.team === "wasser" &&
        spieler.phase === "flug" && zeit - (fbWarnZeit || -1e9) > 2) {
      const fbl = katapultSys.info().fb;
      if (fbl.length) {
        fbWarnZeit = zeit;
        const f = fbl[0];
        const dx = f.n[0] - spieler.gruppe.position.x;
        const dz = f.n[2] - spieler.gruppe.position.z;
        const dist = Math.round(Math.hypot(dx, dz));
        // Kompassrichtung des Aufschlagpunkts (0° = −Z = Norden wie die Karte)
        const grad = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
        const richtungen = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
        const r = richtungen[Math.round(grad / 45) % 8];
        emit({ typ: "hinweis", text: `Feuerball! Aufschlag ${dist} m ${r} – Wasserdrache kann ihn abfangen!` });
      }
    }
    // ---- Tornado (Etappe 5b): Kollisionskugeln für strahlen.js pflegen
    tornadosKugeln = tornadoSys.roh();
    {
      const kz = katapultSys.info();
      const katapultBenutzer = kz.benutzer !== null ? verwaltung.finde(kz.benutzer) : null;
      // Etappe 6b1: auch ferngesteuerte Drachen dürfen das Katapult bedienen
      const spielerAmKatapult = !!katapultBenutzer &&
        (katapultBenutzer.steuerung === "spieler" || katapultBenutzer.steuerung === "fern");
      if (spielerAmKatapult) {
        // Zielmodus: Eingabe des Nutzers bewegt den Zielkreis, „Spucken“ feuert
        const eg = eingabequellen.get(katapultBenutzer.id);
        if (eg) {
          katapultSys.bewegeZiel(eg, dt);
          const vorher = spuckenVorher.get(katapultBenutzer.id) || false;
          if (eg.spucken && !vorher) {
            const z = katapultSys.holeZiel();
            if (netzModus) {
              // Netz: der Server feuert (spucken/nicken/kurve kommen per „lage“
              // am eigenen Drache an); lokal nur den Modus verlassen
              katapultSys.verlasseZielmodus();
              gesperrtSpucken.set(katapultBenutzer.id, true);
              emit({ typ: "katapultZiel", aktiv: false });
            } else if (katapultSys.feueren(z.x, z.z, katapultBenutzer.id)) {
              katapultSys.verlasseZielmodus();   // danach: Tipp = abheben
              gesperrtSpucken.set(katapultBenutzer.id, true);
              emit({ typ: "katapultZiel", aktiv: false });
            }
          }
          spuckenVorher.set(katapultBenutzer.id, eg.spucken);
        }
      }
      // Claude 11.12.: Sperre nach dem Abheben lösen, sobald der Drache die
      // Zone verlassen hat (weiter weg oder höher als die Anflug-Grenzen)
      for (const pd of verwaltung.drachen) {
        if (!pd.katapultSperre) continue;
        const dist = Math.hypot(pd.gruppe.position.x - kz.x, pd.gruppe.position.z - kz.z);
        const bodenAbstand = pd.gruppe.position.y - Math.max(welt.hohen.hill(
          pd.gruppe.position.x, pd.gruppe.position.z), 0);
        if (!pd.lebt || pd.phase !== "flug" || dist > katapultSys.konstanten.KATAPULT_NAHE + 10 ||
            bodenAbstand > katapultSys.konstanten.KATAPULT_HOEHE) pd.katapultSperre = false;
      }
      if (!spielerAmKatapult && (netzModus ? !!(katapultDaten && katapultDaten.b) : kz.bereit) && !katapultSys.zielmodusAktiv()) {      // am Client gilt der Ladestand des Servers
        // Heranfliegen < 25 m und < 30 m über Grund -> Zielmodus
        // (Etappe 6b1: jeder Spieler-/Fern-Drache, nicht nur der Einzel-Spieler)
        for (const pd of verwaltung.drachen) {
          // Etappe 6b3: im Netz-Client öffnet nur der EIGENE Drache den
          // Zielmodus (ferne Drachen parkt der Server, nicht der Client)
          if (netzModus && pd.steuerung !== "spieler") continue;
          if ((pd.steuerung !== "spieler" && pd.steuerung !== "fern") ||
              !pd.lebt || pd.phase !== "flug" || pd.art !== "feuer" || pd.katapultSperre || griffSys.gebunden(pd) || griffSys.faengtSich(pd) || duellSys.imDuell(pd)) continue;      // mitten im Griff parkt niemand; im Strahlenduell auch nicht (er entkam sonst der Niederlage, 26.12.)
          const dist = Math.hypot(pd.gruppe.position.x - kz.x,
            pd.gruppe.position.z - kz.z);
          const bodenAbstand = pd.gruppe.position.y - Math.max(welt.hohen.hill(
            pd.gruppe.position.x, pd.gruppe.position.z), 0);
          if (dist < katapultSys.konstanten.KATAPULT_NAHE &&
              bodenAbstand < katapultSys.konstanten.KATAPULT_HOEHE) {
            katapultSys.oeffneZielmodus(pd); spuckenVorher.set(pd.id, true);      // beim Anflug gehaltenes Spucken feuert nicht sofort
            emit({ typ: "katapultZiel", aktiv: true });
            break;
          }
        }
      }
    }

    // Schubhebel: Ausdauer leer im Boost-/Schwebebereich → Hebel springt aufs Reisetempo
    if (spieler && spieler.letztesErgebnis && spieler.letztesErgebnis.schubZurueck !== undefined) {
      const wert = spieler.letztesErgebnis.schubZurueck;
      spieler.letztesErgebnis.schubZurueck = undefined;
      emit({ typ: "schubZurueck", wert });
    }

    zeit += dt;
  }

  /** Film zur Runde (film.js, nur Browser): die sichtbare Welt weiterlaufen lassen, ohne dass etwas gerechnet wird – Lage, Häuser, Tornados und Bälle stellt der Film. */
  const bildRuhe = []; let bildRuheBis = 0;      // Treffpunkte verkeilter Strahlen: dort zeichnet strahlbild.js, nicht der allgemeine Dampf
  function bildSchritt(dt, quellen) {
    nurBild = true; bildRuheBis -= dt; const verkeilt = quellen.filter((q) => q.duell !== undefined); if (verkeilt.length || bildRuheBis <= 0) { bildRuhe.length = 0; for (const q of verkeilt) bildRuhe.push(q.pos.clone().addScaledVector(q.richtung, q.duell)); if (verkeilt.length) bildRuheBis = 4; }
    try {
      strahlQuellen.length = 0; for (const q of quellen) strahlQuellen.push(q);
      tornadosKugeln = tornadoSys.roh(); strahlen.aktualisiere(dt, { art: spielerArt, quellen: strahlQuellen, pos: null }); strahlen.holeDrachentreffer();
      brennen.netzSchritt(dt); tornadoSys.aktualisiereNetz(dt, true); dampfSys.aktualisiere(dt); feuerSys.aktualisiere(dt); hoehlenSys.aktualisiere(dt);
      baeche.aktualisiere(dt, typeof window !== "undefined" ? window.innerHeight : 0); katapultSys.aktualisiereNetz(dt);
    } finally { nurBild = false; }
  }

  // ---------------------------------------------------------------
  // Kompaktes, JSON-fähiges Abbild der Welt für die Netzübertragung (6b)
  function zustandFuerNetz() {
    const r = modus.holeRunde();
    return {
      zeit: +zeit.toFixed(2),
      drachen: verwaltung.drachen.map(d => {
        const fz = d.letztesErgebnis;
        const p = d.gruppe.position;
        return {
          id: d.id, art: d.art, team: d.team,
          pos: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)],
          // Abgeschossene: wie sie wirklich trudeln und liegen (Claude 26.12. – vorher blieb die letzte Fluglage stehen)
          yaw: !d.lebt ? +d.gruppe.rotation.y.toFixed(3) : fz ? +fz.yaw.toFixed(3) : 0,
          pitch: !d.lebt ? +(-d.gruppe.rotation.x).toFixed(3) : fz ? +fz.pitch.toFixed(3) : 0,
          roll: !d.lebt ? +d.gruppe.rotation.z.toFixed(3) : fz ? +fz.rollwinkel.toFixed(3) : 0,
          tempo: fz ? +fz.tempo.toFixed(1) : 0,
          phase: d.phase,
          gesundheit: Math.round(d.gesundheit),
          spuckt: !!(d.lebt && d.phase === "flug" && d.letzteEingabe && d.letzteEingabe.spucken),      // Tote spuckten beim Mitspieler weiter (24.12.)
          // Claude 12.12.: Vorrat der Spielerdrachen mitschicken (Anzeige am Client = Stand am Server)
          ...(d.steuerung === "fern" ? { vorrat: (() => { const v = strahlen.vorrat(d.id); return [+v.tank.toFixed(2), +v.glut.toFixed(2)]; })() } : {}),
        };
      }),
      haeuser: brennen.haeuserDaten().map(h => ({
        id: h.id, zustand: h.zustand, feuer: h.feuer,
        gesundheit: h.gesundheit, aufbau: h.aufbau, naesse: Math.round((h.naesse || 0) * 20) / 20,   // 5-%-Schritte (weniger Netz)
      })),
      tornados: tornadoSys.tornados(), griff: griffSys.bild(), duell: duellSys.bild(),
      katapult: katapultSys.info(),
      tornadoLadung: { l: tornadoSys.ladung(), a: tornadoSys.abklingen(), k: tornadoSys.kreisStand() },
      ei: eiSys.info(),
      runde: { modus: r.modus, laeuft: r.laeuft, zeitRest: r.zeitRest,
               rundeNr: r.rundeNr, rundenSiege: r.rundenSiege,
               // Claude 10.12.: TDM-Stand + Verlängerung für das HUD der Mitspieler
               teamAbschuesse: r.teamAbschuesse, ziel: r.ziel, verlaengerung: !!r.verlaengerung },
    };
  }

  return {
    schritt, bildSchritt, zeit: () => zeit,
    welt, stadt, partikel, feuerSys, hoehlenSys, strahlen, brennen, dampfSys,
    quellenSys, verwaltung, kampf, ki, tornadoSys, katapultSys, eiSys, modus,
    strahlQuellen,
    get spieler() { return spieler; },
    get spielerArt() { return spielerArt; },
    positioniereSpielerAmStart, setzeSpielerArt,
    starteRunde,
    setzeEingabe, setzeNestTipp, beiEreignis,
    zustandFuerNetz,
    // Etappe 6b1: Mehrspieler-Hilfen
    istMehrspieler: () => !!msKonfig,
    setzeBots: (bots) => { if (msKonfig) msKonfig.bots = bots; },
    fernDrachen: () => verwaltung.drachen.filter(d => d.steuerung === "fern"),
    // Etappe 6b2: Netz-Modus (Mehrspieler-Client)
    istNetz: () => netzModus,
    setzeEigeneDracheId: (id) => { eigeneDracheId = id; },
    setzeNetzNamen: (liste) => { netzNamen.clear(); for (const [id, name] of liste || []) netzNamen.set(id, String(name)); },
    setzeAbhebenGemeldet: (an) => { abhebenGemeldet = !!an; abhebenSeit = zeit; },
    // Etappe 6c: beim Wiederverbinden die eigene Lage einmal aus dem Server-Zustand übernehmen
    setzeEinmalNetzLage: (an) => { einmalNetzLage = !!an; },
    uebernehme,
    fernEintraege: () => ferneDrachen,
    holeRundeNetz: () => rundeDaten,
    holeKatapultNetz: () => katapultDaten,
    holeTornadoLadungNetz: () => tornadoLadungNetz,
    /** Tornado-Ruf (Claude 13.12.): Ein lebender menschlicher Drache ruft sein Team zum Tornado. true = angenommen. */
    griffSys, duellSys, greifTaste: (dracheId) => griffSys.taste(dracheId),
    rufeTornado: (dracheId) => {
      const d = verwaltung.finde(dracheId);
      if (!d || !d.lebt || !d.spieler) return false;
      const r = modus.holeRunde();
      if (!r || !r.laeuft) return false;
      return tornadoSys.rufe(d.team);
    },
  };
}