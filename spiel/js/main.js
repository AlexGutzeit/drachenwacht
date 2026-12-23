// main.js – Einstiegspunkt: Renderer, Spielschleife, Zustände, Verdrahtung
// aller Module, automatische Qualitätsstufe, Prüfschnittstelle.
// Etappe 3a: Drachenverwaltung (mehrere Drachen), Kampfsystem, Höhlen,
// Zielhilfe, Wiedereinstieg. Die KI-Steuerung kommt in Etappe 3b.
import * as THREE from "three";
import { beendeLaden } from "./laden.js";   // zuerst: zählt das Laden aller Modelle mit
import { erzeugeKern } from "./kern.js";    // Etappe 6a: Spielkern (Simulation)
import { erzeugeZielhilfe } from "./zielhilfe.js";
import { erzeugeSteuerung } from "./steuerung.js";
import { erzeugeKamera } from "./kamera.js";
import { erzeugeOberflaeche } from "./oberflaeche.js";
import { erzeugePartikelSystem } from "./partikel.js";
import { baueEi } from "./ei-modell.js";          // Etappe 5f: Ei-Aussehen
import { erzeugeLichterPool } from "./lichter.js";
import { ladeEinstellungen, speichereEinstellungen } from "./einstellungen.js";
import { installiereSpielTest } from "./test.js";
import { erzeugeTon } from "./ton.js";   // Geräusche (Claude) – startet beim ersten Tipp
import { erzeugeNetz, erzeugeInterpolation, serverUrl, istLokal,
  speichereWieder, laeseWieder, vergissWieder } from "./netz.js";              // Etappe 6b2 + 6c
import { erzeugeMehrspielerMenue } from "./mehrspieler-menue.js";           // Etappe 6b2
import { spur } from "./spur.js";      // Tornado-Spuren am Boden (Claude)
import { installiereFehlerAnzeige, installiereVollbild, erzeugeWachhalter, erzeugeRadar, installiereZurueckTaste } from "./komfort.js";
import { setzeTornadoPartikel } from "./tornado-modell.js";
import { beiTageszeit, LICHT, setzeTageszeit, tageszeitWerte, TAGESZEITEN } from "./tageszeit.js";
import { erzeugeBraende } from "./braende.js";     // sichtbares Feuer der Stadt (Claude 22.12.)
import { erzeugeFlugspuren } from "./flugspuren.js"; // Spuren im Wasser, Tropfen, Staub, Luftfäden, Luftzug (Claude 23.12.)
import { aktualisiereHaut } from "./drachenhaut.js";
import { setzeRelief } from "./relief.js";
import { TORNADO_SCHRITTE } from "./tornadobild.js";
import { VULKAN_ANTEIL } from "./vulkanbild.js";
import { erzeugeVulkanregie } from "./vulkanregie.js";        // der Vulkan reagiert auf die Runde (Claude 23.12.)
import { erzeugeWetter } from "./wetter.js";                    // Regen und Blitze der Tageszeit „Gewitter“ (Claude 23.12.)
import { erzeugeWiese, WIESE_EBENE } from "./wiese.js";      // dichtes Gras um die Kamera (Claude 23.12.)
import { erzeugeStadtleben } from "./stadtleben.js";   // Bäume, Bewohner, Vögel, Laternen, Pfützen … (Claude 23.12.)
import { erzeugeStrahlbild } from "./strahlbild.js"; // sichtbarer Feuer- und Wasserstrahl (Claude 23.12.)
import { erzeugeNachbild } from "./nachbild.js";   // Kontaktschatten, Leuchten, Sonnenstrahlen, Farbabstimmung (Claude 22.12.)
if (new URLSearchParams(location.search).has("debug")) window.__spur = spur;

// Feste Simulationsschritte (60 Hz) über einen Akkumulator.
const SIM_HZ = 60;
const SIM_DT = 1 / SIM_HZ;

// ------------------------------------------------------------------
// Renderer
const spielfeld = document.getElementById("spielfeld");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;      // (PCFSoft gibt es in r187 nicht mehr – three stellte beim ersten Bild um und übersetzte alles neu)
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // dezenter Tonwert-Ausgleich
renderer.toneMappingExposure = 1.06;
spielfeld.appendChild(renderer.domElement);
installiereFehlerAnzeige(renderer.domElement);   // Absturz/angehaltene Grafik melden statt stehen zu bleiben

const nachbild = erzeugeNachbild({ renderer });
beiTageszeit((t) => nachbild.strahlFarbe.setRGB(...t.strahlen));
let basisPixelRatio = Math.min(window.devicePixelRatio, "ontouchstart" in window ? 1.5 : 2);
let qualitätsStufe = 0; // 0 = voll, höher = runtergefahren

function anwendenPixelRatio() {
  const stufen = [1, 0.8, 0.65, 0.5];
  let pr = Math.max(0.75, basisPixelRatio * stufen[Math.max(0, Math.min(qualitätsStufe, 3))]);
  if (qualitätsStufe < 0) {
    // „Sehr hoch“ (Alex 12.12.): 1,5-fach feiner rechnen als der Bildschirm zeigt (glättet Kanten, Gras und ferne
    // Bäume) – höchstens Faktor 3 und nie mehr als rund 8,3 Mio. Bildpunkte (4K), sonst kippt jede Grafikkarte
    const deckel = Math.sqrt(8.3e6 / Math.max(1, window.innerWidth * window.innerHeight));
    pr = Math.max(basisPixelRatio, Math.min(basisPixelRatio * 1.5, 3, deckel));
  }
  // nur anfassen, wenn sich etwas ändert – jedes setSize leert die Zeichenfläche (bis zum nächsten Zeichnen schwarz)
  const b = window.innerWidth, h = window.innerHeight;
  if (Math.abs(renderer.getPixelRatio() - pr) < 1e-4 && _letzteGroesse.b === b && _letzteGroesse.h === h) return;
  _letzteGroesse = { b, h };
  renderer.setPixelRatio(pr);
  renderer.setSize(b, h);
  zeichenflaecheGeleert = true;
}
let _letzteGroesse = { b: 0, h: 0 };
let zeichenflaecheGeleert = false;   // seit dem letzten Zeichnen geleert → in diesem Bild auf jeden Fall noch zeichnen

const szene = new THREE.Scene();
const kamera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);

// ------------------------------------------------------------------
// Spielkern (Etappe 6a): alle Systeme, die die Welt verändern, und der
// Simulationsschritt liegen in kern.js – diese Datei ist die
// Darstellungs-/Bedienungs-Seite (Renderer, Kamera, Eingabe, HUD, Ton).
let partikel = erzeugePartikelSystem({ szene });   // Etappe 6b2: wird beim Mehrspieler-Start neu erzeugt
setzeTornadoPartikel(partikel);

let kern = erzeugeKern({ szene, partikel });    // Etappe 6b2: let – Mehrspieler baut einen NETZ-Kern
let welt, stadt, hoehlenSys, feuerSys, strahlen, brennen, dampfSys,
    quellenSys, verwaltung, kampf, ki, tornadoSys, katapultSys, eiSys, modus;
({ welt, stadt, hoehlenSys, feuerSys, strahlen, brennen, dampfSys,
   quellenSys, verwaltung, kampf, ki, tornadoSys, katapultSys, eiSys, modus } = kern);
let spieler = kern.spieler;      // wird beim artWechsel-Ereignis aktualisiert
let spielerArt = kern.spielerArt;

spur.setzeRauch((x, z, frische) => partikel.dampf.spawn({   // Rauch über der frischen Brandschneise
  x, y: welt.hohen.hill(x, z) + 0.5, z, vx: (Math.random() - 0.5) * 0.8, vy: 1.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.8,
  groesse: 2 + Math.random() * 1.5, grow: 3.2, leben: 3 + Math.random() * 2,
  r: 0.22, g: 0.21, b: 0.2, r1: 0.55, g1: 0.55, b1: 0.57, deckkraft: 0.3 * (0.4 + 0.6 * frische), fadeStart: 0.3, ohneKollision: true,
}));

let lichter = erzeugeLichterPool({ szene });
let braende = erzeugeBraende({ szene, stadt, hohen: welt.hohen }); partikel.brandBild = true;
let flugspuren = erzeugeFlugspuren({ szene, hohen: welt.hohen, hoehe: welt.gelaendeNetz.hoehe });
const neuesStrahlbild = (sz) => { partikel.strahlBild = true; return erzeugeStrahlbild({ szene: sz, pruefe: (x, y, z) => strahlen.pruefeKollision(x, y, z), vorrat: (id) => strahlen.vorrat(id) }); };
let strahlbild = neuesStrahlbild(szene);
let stadtleben = erzeugeStadtleben({ szene, stadt, hohen: welt.hohen, frei: welt.pflanzen.istGesperrt });
let wiese = erzeugeWiese({ szene, welt, stadt }); kamera.layers.enable(WIESE_EBENE);
const neuesWetter = (sz) => erzeugeWetter({ szene: sz, hoehe: welt.gelaendeNetz.hoehe, donner: (sek, weit, ort) => ton.donner && ton.donner(sek, weit, ort) });
let wetter = neuesWetter(szene);
const ton = erzeugeTon({ strahlen });   // EINE Instanz – neue Welten melden sich per ton.setzeStrahlen an
const vulkanregie = erzeugeVulkanregie({ baeche: () => welt.baeche, ton: () => ton });
function tonOrteSetzen() { const v = welt.hohen.vulkanOrt, k = stadt.haeuser.find(h => h.art === "kirche"); ton.setzeOrte(v ? [v.x, 330, v.z] : null, k ? [k.position.x, k.position.y + k.hoehe * 0.8, k.position.z] : null); }
tonOrteSetzen();
// Etappe 5f: Goldenes Ei – Modell (Logik liegt im Kern)
let eiModell = baueEi();
szene.add(eiModell.gruppe);
eiModell.gruppe.visible = false;
eiSys.setzeModell(eiModell);
const zielhilfe = erzeugeZielhilfe({
  szene, kamera,
  pruefeKollision: (x, y, z) => strahlen.pruefeKollision(x, y, z),
  holeDrachen: () => verwaltung.kugeln(verwaltung.spielerId()),
});

  // Etappe 5a: Pause wie ❚❚/P/Esc (Tests + HUD-Knopf). Claude 11.12.: auch
  // am Katapult echte Pause – Weiterfliegen geht über den Knopf „Abheben“.
  function pausiereOderWeiter() {
    // Claude 11.12. (Alex: „in der Pause das Spiel verlassen“): im Mehrspieler gibt es keine echte Pause –
    // ❚❚/P/Esc öffnet dort ein Menü über dem weiterlaufenden Spiel (vorher: ❚❚ ohne Wirkung)
    if (zustand === "netz") { zeigeNetzMenue(!netzMenueOffen); return; }
    if (zustand === "laeuft") setzeZustand("pause");
    else if (zustand === "pause") setzeZustand("laeuft");
  }
  // ❚❚ ist schon in steuerung.js an onPause gebunden – ein zweiter Empfänger hier hob die Pause sofort wieder auf

  const steuerung = erzeugeSteuerung({
    onPause: pausiereOderWeiter,
    aufAbheben: () => katapultAbheben(),   // Gamepad-Knopf B
    aufTornadoRuf: () => rufeTornado(),     // Taste T / Gamepad-Knopf X
  });
let kameraCtrl = erzeugeKamera({ kamera, hohen: welt.hohen });
const oberflaeche = erzeugeOberflaeche();

// Einstellungen laden und an die Steuerung weitergeben
const einstellungen = ladeEinstellungen();
steuerung.setzeFlugzeug(einstellungen.flugzeug);
oberflaeche.zeigeSchalterFlugzeug(einstellungen.flugzeug);
oberflaeche.zeigeSchalterZielhilfe(einstellungen.zielhilfe);

function setzeFlugzeug(an) {
  einstellungen.flugzeug = !!an;
  steuerung.setzeFlugzeug(einstellungen.flugzeug);
  speichereEinstellungen(einstellungen);
  oberflaeche.zeigeSchalterFlugzeug(einstellungen.flugzeug);
}
function setzeZielhilfe(an) {
  einstellungen.zielhilfe = !!an;
  speichereEinstellungen(einstellungen);
  oberflaeche.zeigeSchalterZielhilfe(einstellungen.zielhilfe);
  if (!einstellungen.zielhilfe) zielhilfe.verstecke();
}

// Einstellungs-Menü (vom Start- und Pause-Bildschirm erreichbar)
let EinstellungenVorher = "start";
function oeffneEinstellungen() {
  EinstellungenVorher = zustand;
  oberflaeche.zeigeBildschirm("einstellungen");
}
function schliesseEinstellungen() {
  oberflaeche.zeigeBildschirm(EinstellungenVorher);
}
oberflaeche.einstellungenKnopf.addEventListener("click", oeffneEinstellungen);
oberflaeche.einstellungenPauseKnopf.addEventListener("click", oeffneEinstellungen);
oberflaeche.einstellungenZurueck.addEventListener("click", schliesseEinstellungen);
// Claude 11.12.: Anleitung (vom Start- und Pause-Bildschirm), „Zurück“ dorthin, wo man herkam
let anleitungVorher = "start";
function oeffneAnleitung() {
  anleitungVorher = zustand;
  oberflaeche.zeigeBildschirm("anleitung");
  const a = document.getElementById("anleitung-bildschirm");
  if (a) {
    a.scrollTop = 0;
    // am Handy die Handy-Steuerung aufklappen, am PC die Tasten
    const touch = document.body.classList.contains("touch");
    for (const d of a.querySelectorAll("details")) {
      const t = d.querySelector("summary").textContent;
      if (/Steuerung am PC/.test(t)) d.open = !touch;
      else if (/Steuerung am Handy/.test(t)) d.open = touch;
    }
  }
}
document.getElementById("anleitung-knopf").addEventListener("click", oeffneAnleitung);
document.getElementById("anleitung-pause").addEventListener("click", oeffneAnleitung);
document.getElementById("anleitung-zurueck").addEventListener("click", () => oberflaeche.zeigeBildschirm(anleitungVorher));
oberflaeche.schalterFlugzeug.addEventListener("click", () => setzeFlugzeug(!einstellungen.flugzeug));
// Schubhebel-Steuerung (Testflug, Claude 08.12.)
const schalterSchub = document.getElementById("schalter-schubhebel");
function setzeSchubhebel(an) {
  einstellungen.schubhebel = !!an;
  steuerung.setzeSchubhebel(einstellungen.schubhebel);
  speichereEinstellungen(einstellungen);
  if (schalterSchub) { schalterSchub.setAttribute("aria-checked", String(!!an)); schalterSchub.textContent = an ? "An" : "Aus"; }
}
setzeSchubhebel(einstellungen.schubhebel);
schalterSchub?.addEventListener("click", () => setzeSchubhebel(!einstellungen.schubhebel));
oberflaeche.schalterZielhilfe.addEventListener("click", () => setzeZielhilfe(!einstellungen.zielhilfe));

// ------------------------------------------------------------------
// Spieler-Drache liegt im Kern (Etappe 6a); hier nur die Vorschau
let vorschauDrache = null;       // Feuerdrache-Vorschau (Verwaltungs-Drache)
let vorschauSpucken = false;

// ------------------------------------------------------------------
// Modus-/Rundenlogik liegt im Kern (Etappe 6a). Die Darstellung hängt
// sich über Ereignisse an den Kern (der Kern ruft nie DOM-Code).
let modusGestartet = false;   // unterdrückt die Einzelstart-Welle

// Etappe 6b2: benannt – hängt auch am NETZ-Kern (Mehrspieler)
function kernEreignisse(e) {
  switch (e.typ) {
    case "hinweis":
      oberflaeche.zeigeHinweis(e.text);
      break;
    case "rundenende": {
      // Claude 11.12.: „Eigene …“ = Werte des Spielers (wie im Mehrspieler), nicht die Teamsumme
      const det = { ...e.details };
      const meine = det.wertung && det.wertung.zeilen
        ? det.wertung.zeilen.find(z => spieler && z.id === spieler.id) : null;
      if (meine) det.stats = { abschuesse: meine.abschuesse, entzuendet: meine.entzuendet, geloescht: meine.geloescht };
      oberflaeche.zeigeEnde(det);
      ton.ereignis("ende", { sieg: det.ergebnis === "unentschieden" ? null : !!det.sieg }); vulkanregie.ende(det.ergebnis); endszeneStart = null;
      setzeZustand("ende");
    }
      break;
    case "rundenwechsel":   // Etappe 5f: Zwischenbildschirm mit Rundenstand
      oberflaeche.zeigeRundenende(e.d);
      setzeZustand("zwischen");
      break;
    case "hauptmenue":
      oberflaeche.zeigeStartSeite("menue");   // Claude 12.12.: „Hauptmenü“ = erste Seite
      setzeZustand("start");
      break;
    case "katapultZiel":
      katapultPlatzHud();   // Claude 11.12.: Knopf/Beschriftung aus dem Zustand
      break;
    case "artWechsel":
      spieler = kern.spieler;
      spielerArt = kern.spielerArt;
      oberflaeche.zeigeArtModus(e.art);
      break;
    case "kameraZuruecksetzen":
      kameraCtrl.zuruecksetzen(false);
      break;
    case "schubZurueck":
      steuerung.setzeSchub(e.wert);
      oberflaeche.zeigeHinweis("Ausdauer leer – Reisetempo");
      break;
    case "puffer":
      if (e.rolle) steuerung.verbraucheRollePuffer();
      if (e.looping) steuerung.verbraucheLoopingPuffer();
      break;
  }
}
kern.beiEreignis(kernEreignisse);
oberflaeche.zeigeArtModus(spielerArt);

function starteStadtRunde(opts = {}) {
  modusGestartet = true;
  kern.starteRunde(opts); vulkanregie.neueRunde();
  setzeZustand("laeuft");
}

function spielerGruppe() { return spieler.gruppe; }

// Licht-Quellen werden pro Schritt neu gefüllt (Strahl-Quellen liefert der Kern)
const lichtQuellen = [];
const _maulPos = new THREE.Vector3();
const _maulDir = new THREE.Vector3();
const _ziel = new THREE.Vector3();
const _geschw = new THREE.Vector3();

function maulDaten(d) {
  d.modell.maulAnker.updateWorldMatrix(true, false);
  d.modell.maulAnker.getWorldPosition(_maulPos);
  d.modell.maulAnker.getWorldDirection(_maulDir);
  return { pos: _maulPos, richtung: _maulDir };
}

// „Aufsteigen!“ startet immer den Kampf um die Stadt, 3 gegen 3 (Alex 07.12.: auch allein nie 1 gegen 3).
// ?frei=1: freier Flug ohne Runde (nur für automatische Tests/Fotos).
const freierFlug = new URLSearchParams(location.search).has("frei");
oberflaeche.startKnopf.addEventListener("click", () => {
  if (freierFlug) { setzeZustand("laeuft"); return; }
  const w = oberflaeche.wahl();
  starteStadtRunde({ modus: w.modus, art: w.team, schwierigkeit: w.schwierigkeit,
    dauer: w.dauerMin * 60, ziel: w.modus === "ei" ? w.eiZiel : w.tdmZiel, stadtZaehlt: w.tdmStadtZaehlt });
});
oberflaeche.weiterKnopf.addEventListener("click", () => {
  if (zustand === "netz") { zeigeNetzMenue(false); return; }
  setzeZustand("laeuft");
});

// Claude 11.12.: Menü im Mehrspieler (Pause-Bildschirm über dem weiterlaufenden Spiel)
let netzMenueOffen = false;
function zeigeNetzMenue(an) {
  netzMenueOffen = !!an;
  document.getElementById("pause-bildschirm").hidden = !an;
  document.getElementById("pause-titel").textContent = an ? "Menü" : "Pause";
  document.getElementById("pause-netz-hinweis").hidden = !an;
  document.getElementById("pause-wertung").hidden = !!an;
  setzeHauptmenueKnopf(false);
}
// „Hauptmenü“ (Einzelspieler) bzw. „Runde verlassen“ (Mehrspieler) – mit Rückfrage: erster Tipp fragt nach
const hauptmenueKnopf = document.getElementById("pause-hauptmenue");
let hauptmenueFrageBis = 0;
function setzeHauptmenueKnopf(frage) {
  const netzRunde = zustand === "netz";
  hauptmenueKnopf.textContent = frage ? (netzRunde ? "Wirklich verlassen?" : "Runde wirklich beenden?")
    : (netzRunde ? "Runde verlassen" : "Hauptmenü");
  hauptmenueKnopf.classList.toggle("warnung", !!frage);
  hauptmenueFrageBis = frage ? performance.now() + 4000 : 0;
}
hauptmenueKnopf.addEventListener("click", () => {
  if (performance.now() > hauptmenueFrageBis) {
    setzeHauptmenueKnopf(true);
    setTimeout(() => { if (hauptmenueFrageBis && performance.now() > hauptmenueFrageBis) setzeHauptmenueKnopf(false); }, 4100);
    return;
  }
  if (zustand === "netz") {
    try { netz.sende({ t: "verlassen" }); } catch { /* egal */ }
    vergissWieder();            // sonst holte das Neuladen den Drachen wieder zurück
    setTimeout(() => location.reload(), 150);
    return;
  }
  setzeHauptmenueKnopf(false);
  modus.zumHauptmenue();
});

// Modus „Kampf um die Stadt“ (Etappe 4): Start-/Ende-Bildschirm
oberflaeche.startStadtKnopf.addEventListener("click", () => {
  const w = oberflaeche.wahl();
  starteStadtRunde({ modus: w.modus, art: w.team, schwierigkeit: w.schwierigkeit,
    dauer: w.dauerMin * 60, ziel: w.modus === "ei" ? w.eiZiel : w.tdmZiel, stadtZaehlt: w.tdmStadtZaehlt });
});
// Etappe 5f: Zwischenbildschirm – nächste Runde desselben Matches
oberflaeche.eiWeiterKnopf.addEventListener("click", () => {
  const r = modus.weiterRunde();
  if (r) setzeZustand("laeuft");
});
oberflaeche.eiZwischenHauptmenue.addEventListener("click", () => modus.zumHauptmenue());
oberflaeche.endeNochMalKnopf.addEventListener("click", () => {
  if (netzAktiv) return;
  const r = modus.nochMal();
  if (r) setzeZustand("laeuft");
});
// Claude 11.12. (Alex): „Abheben“ am Katapult – mit oder ohne Schuss sofort
// weiterfliegen (vorher „Abbrechen“ + zweiter Tipp). Rechner: Umschalt.
function katapultAbheben() {
  if (!spieler || !spieler.lebt || spieler.phase !== "geparkt") return;
  if (zustand !== "laeuft" && zustand !== "netz") return;
  if (katapultSys.zielmodusAktiv() && katapultSys.info().benutzer === spieler.id) {
    katapultSys.verlasseZielmodus();
  }
  kern.setzeNestTipp(true);              // nächster Kern-Schritt hebt ab
  if (zustand === "netz") netzAbhebenFallsNest();
  katapultPlatzHud();
}
/** Am Katapult geparkt → Knopf „Abheben“, Flug-Knöpfe weg; Zielmodus → „Feuer!“. */
function katapultPlatzHud() {
  const geparkt = (zustand === "laeuft" || zustand === "netz") && !!spieler && spieler.lebt
    && spieler.phase === "geparkt";
  const zielen = geparkt && katapultSys.zielmodusAktiv() && katapultSys.info().benutzer === spieler.id;
  oberflaeche.zeigeKatapultPlatz(geparkt, zielen);
}
document.getElementById("katapult-abbrechen").addEventListener("click", katapultAbheben);
window.addEventListener("keydown", (e) => {
  if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat) katapultAbheben();
});
oberflaeche.endeHauptmenueKnopf.addEventListener("click", () => {
  // Etappe 6b2: im Mehrspieler gibt es kein „nochmal“/Hauptmenü im Kern –
  // Seite neu laden (Wiederverbinden kommt in 6c).
  if (netzAktiv) { location.reload(); return; }
  modus.zumHauptmenue();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && zustand === "laeuft") setzeZustand("pause");
});

// ------------------------------------------------------------------
// Etappe 6b2: Mehrspieler – „Mit Freunden“: Raum-Bildschirm, Netz-Kern,
// eigene Lage ~20×/s an den Server, fremde Drachen interpoliert (~100 ms
// in der Vergangenheit). Der Einzelspieler-Weg oben bleibt unverändert.
const netz = erzeugeNetz();
const interp = erzeugeInterpolation(0.1);
let netzAktiv = false;
let netzZwischenrunde = 0;   // Nummer der Ei-Runde, die gerade zu Ende ging (Mehrspieler)
let netzLos = null;
let letzteDaten = null;
let zeitLageSenden = 0;
let letztesAbhebenSenden = 0;
let lageUeberschreibung = null;   // Testhilfe (pi-tests/51): gemeldete Lage ersetzen
let netzSendeZaehler = 0;         // Testhilfe: gesendete "lage"-Nachrichten

/** Beim „los“: alte Welt ausblenden, NETZ-Kern mit dem Seed des Servers.
 *  Der eigene Drache läuft lokal wie im Einzelspieler (gleiche Flugphysik,
 *  Steuerung, Kamera, HUD); alles andere übernimmt kern.uebernehme(). */
/** Claude 12.12.: alte Welt wirklich freigeben (Grafikspeicher). Vorher blieb je Mehrspieler-Runde eine ganze
 *  Welt liegen (~160 Geometrien, 14 Texturen, ~38 MB) – am Handy nach einigen Runden das Ende der Seite.
 *  Geteilte Vorlagen (Modelle) lädt three.js bei der nächsten Benutzung von selbst wieder hoch. */
function entsorgeWelt(wurzel) {
  const erledigt = new Set();
  const weg = (x) => { if (x && typeof x.dispose === "function" && !erledigt.has(x)) { erledigt.add(x); try { x.dispose(); } catch { /* egal */ } } };
  wurzel.traverse((o) => {
    weg(o.geometry);
    for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])) {
      for (const k in m) { const v = m[k]; if (v && v.isTexture) weg(v); }
      if (m.uniforms) for (const u of Object.values(m.uniforms)) { if (u && u.value && u.value.isTexture) weg(u.value); }
      weg(m);
    }
    if (o.isSkinnedMesh && o.skeleton) weg(o.skeleton);
    if (o.isLight && o.shadow && o.shadow.map) { weg(o.shadow.map); o.shadow.map = null; }
    if (o.customDepthMaterial) weg(o.customDepthMaterial);
  });
}

function starteNetzWelt(los) {
  stoppeWiederverbindung();
  entsorgeWelt(szene);
  szene.clear();                       // alte Welt raus
  zielhilfe.haengeEin(szene);
  const gruppe = new THREE.Group();
  szene.add(gruppe);
  // Die Spielmodule fassen die Szene nur an, um Dinge hinzuzufügen/zu
  // entfernen (welt.js setzt zusätzlich den Nebel) – der Proxy lenkt das um.
  const szeneProxy = { add: (o) => gruppe.add(o), remove: (o) => gruppe.remove(o) };
  Object.defineProperty(szeneProxy, "fog", { set(v) { szene.fog = v; }, get() { return szene.fog; } });
  partikel = erzeugePartikelSystem({ szene: szeneProxy });
  setzeTornadoPartikel(partikel);
  kern = erzeugeKern({ szene: szeneProxy, partikel, seed: los.seed, netz: true, spielerArt: los.team });
  ({ welt, stadt, hoehlenSys, feuerSys, strahlen, brennen, dampfSys,
     quellenSys, verwaltung, kampf, ki, tornadoSys, katapultSys, eiSys, modus } = kern);
  spieler = kern.spieler;
  spielerArt = kern.spielerArt;
  kern.setzeEigeneDracheId(los.dracheId);
  // Etappe 6c: nach dem Wiederverbinden den eigenen Drache an Ort und Stelle
  // übernehmen (Bot hatte ggf. übernommen – der Drache bleibt derselbe)
  if (los.wieder) kern.setzeEinmalNetzLage(true);
  kern.beiEreignis(kernEreignisse);
  lichter = erzeugeLichterPool({ szene: szeneProxy });
  braende.abmelden(); braende = erzeugeBraende({ szene: szeneProxy, stadt, hohen: welt.hohen }); partikel.brandBild = true;
  flugspuren.abmelden(); flugspuren = erzeugeFlugspuren({ szene: szeneProxy, hohen: welt.hohen, hoehe: welt.gelaendeNetz.hoehe });
  strahlbild.abmelden(); strahlbild = neuesStrahlbild(szeneProxy);
  stadtleben.abmelden(); stadtleben = erzeugeStadtleben({ szene: szeneProxy, stadt, hohen: welt.hohen, frei: welt.pflanzen.istGesperrt });
  wiese = erzeugeWiese({ szene: szeneProxy, welt, stadt }); stelleWiese();
  wetter.abmelden(); wetter = neuesWetter(szeneProxy);
  ton.setzeStrahlen(strahlen); tonOrteSetzen(); vulkanregie.neueRunde();
  eiModell = baueEi();
  gruppe.add(eiModell.gruppe);
  eiSys.setzeModell(eiModell);
  kameraCtrl = erzeugeKamera({ kamera, hohen: welt.hohen });
  // Debug-Zugriff (window.__d) auf den NETZ-Kern umhängen (Tests mit ?debug=1)
  if (window.__d) Object.assign(window.__d, { szene, welt, stadt, hoehlenSys, verwaltung,
    kampf, ki, partikel, strahlen, feuerSys, lichter, brennen, quellenSys, modus,
    tornadoSys, eiSys, katapultSys });
  zielhilfe.verstecke();               // (blendet sich im Flug nach der Einstellung wieder ein)
  setzeStufe(qualitätsStufe);          // Claude 12.12.: die neue Welt bekommt die laufende Qualitätsstufe (kam sonst mit voller)
  netzLos = los;
  netzAktiv = true;
  modusGestartet = true;
  letzteDaten = null;
  zeitLageSenden = 0;
  // Etappe 6c: Wiederverbindungs-Schlüssel merken (Browser, mit Ablauf)
  if (los.schluessel) {
    speichereWieder({ schluessel: los.schluessel, ablauf: Date.now() + (los.dauer + 240) * 1000 });
  }
  starteNetzSim();
  setzeZustand("netz");
}

// Im Netz-Modus läuft die Simulation im 16-ms-Timer (nicht am rAF-Takt):
// auf langsam rendernden Seiten (Software-GPU, Hintergrund-Tab) sonst Zeitdehnung
// und Nachziehen aller Drachen. Kamera/HUD bleiben am rAF-Takt.
let netzSimTimer = null;
function starteNetzSim() {
  if (netzSimTimer) return;
  let letzte = performance.now();
  let akk = 0;
  netzSimTimer = setInterval(() => {
    const jetzt = performance.now();
    let dt = Math.min((jetzt - letzte) / 1000, 0.25);
    letzte = jetzt;
    if (zustand !== "netz" || eingefroren) return;
    netzUhr = { akk: 0, letzte: jetzt }; akk += dt; if (akk >= SIM_DT && netzAktiv && kern.istNetz()) setzeFernLagen(jetzt);
    while (akk >= SIM_DT) {
      simulationsschritt(SIM_DT);
      akk -= SIM_DT;
    }
    netzUhr.akk = akk;
  }, 16);
}

/** Server-Ereignisse anzeigen (Treffer/Tod/Wertung entscheidet der Server). */
function netzEreignis(e) {
  if (!e) return;
  switch (e.typ) {
    case "hinweis": oberflaeche.zeigeHinweis(e.text); break;
    case "rundenende": {
      // Claude 10.12.: Der Server rechnet die Ende-Details aus Sicht von Wasser – Sieg/Niederlage und eigene Werte
      // hier aus der Sicht des eigenen Teams/Drachens setzen (sonst las Feuer „Euer Team hat gewonnen“).
      const det = { ...e.details };
      if (netzLos && det.ergebnis) det.sieg = det.ergebnis === netzLos.team;
      const meine = det.wertung && det.wertung.zeilen && netzLos
        ? det.wertung.zeilen.find(z => z.id === netzLos.dracheId) : null;
      if (meine) det.stats = { abschuesse: meine.abschuesse, entzuendet: meine.entzuendet, geloescht: meine.geloescht };
      oberflaeche.zeigeEnde(det);
      ton.ereignis("ende", { sieg: det.ergebnis === "unentschieden" ? null : !!det.sieg }); vulkanregie.ende(det.ergebnis); endszeneStart = null;
      setzeZustand("ende");
      // Etappe 6c: Endbildschirm im Mehrspieler – „Zurück in den Raum“ + Chat,
      // kein „Nochmal“/Hauptmenü, kein Zeitablauf. Schlüssel ist tot.
      vergissWieder();
      document.getElementById("ende-nochmal").hidden = true;
      document.getElementById("ende-hauptmenue").hidden = true;
      document.getElementById("ende-zurueck").hidden = false;
      document.getElementById("ende-chat").hidden = false;
      break;
    }
    case "rundenwechsel":
      // Claude 22.12.: Der Server schaltet von selbst weiter – die Knöpfe des Einzelspielers wirken hier nicht. Zurück ins Spiel
      // geht es, sobald ein Zustand der neuen Runde kommt (netzZwischenrunde, siehe beiZustand); vorher blieb „Runde vorbei“ stehen
      oberflaeche.zeigeRundenende(e.d || { sekundenBisWeiter: e.sekundenBisWeiter }, e.sekundenBisWeiter);
      netzZwischenrunde = letzteDaten && letzteDaten.runde ? letzteDaten.runde.rundeNr : 0;
      setzeZustand("zwischen");
      break;
    case "katapultZiel": katapultPlatzHud(); break;
    case "katapultEinschlag":
      // Etappe 6b3: Feuerball des Servers eingeschlagen – Optik zeigen
      if (katapultSys) katapultSys.einschlagNetz(e.pos);
      break;
    case "katapultAbgefangen":
      // Etappe 5g: Wasserdrache hat den Ball gelöscht – Dampfwolke statt Einschlag
      if (katapultSys) katapultSys.abfangNetz(e.pos);
      break;
  }
}

/** Pro Bild: nichts Besonderes – Interpolation und Lage-Meldung laufen
 *  im 50-ms-Timer (unabhängig von der Bildrate). */
function netzFrame() {
}

/** Fremde Drachen: zwischen zwei Zuständen interpolieren (~100 ms zurück). Claude 23.12.: auch vor jedem Rechenschritt des Netzspiels –
 *  vorher nur alle 50 ms, fremde Drachen ruckelten deshalb mit 20 Bildern/s über den Schirm. */
function setzeFernLagen(jetzt) {
  for (const [serverId, eintrag] of kern.fernEintraege()) {
    const lage = interp.lage(serverId, jetzt);
    if (lage && eintrag.zustand) {
      verwaltung.setzeFernLage(eintrag.d, { pos: lage.pos, yaw: lage.yaw,
        pitch: lage.pitch, roll: lage.roll,
        tempo: eintrag.zustand.te || 0, spucken: !!eintrag.zustand.sp });
    }
  }
}

// Eigene Lage melden UND fremde Drachen interpolieren: im 50-ms-Timer (nicht
// am Render-Takt) – so läuft die Verfolgung auch auf langsam gerenderten
// Seiten flüssig mit.
setInterval(() => {
  if (!netzAktiv || !kern.istNetz()) return;
  const jetzt = performance.now();
  setzeFernLagen(jetzt);
  if (!netzLos || !netz.istVerbunden() || !spieler) return;
  if (jetzt - zeitLageSenden < 50) return;
  zeitLageSenden = jetzt;
  if (lageUeberschreibung) {
    netzSendeZaehler++;
    netz.sende({ t: "lage", ...lageUeberschreibung });
    return;
  }
  const fz = spieler.letztesErgebnis;
  const p = spieler.gruppe.position;
  const egLocal = steuerung.aktuelleEingabe();
  netzSendeZaehler++;
  netz.sende({ t: "lage",
    pos: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
    yaw: fz ? fz.yaw : 0, pitch: fz ? fz.pitch : 0,
    roll: fz ? (fz.rollwinkel || 0) : 0,
    tempo: fz ? fz.tempo : 0,
    spucken: !!(egLocal && egLocal.spucken),
    // Etappe 6b3: Katapult-Zielmodus – Zielkreis-Bewegung am Server
    vn: egLocal ? egLocal.nicken : 0, vk: egLocal ? egLocal.kurve : 0 });
}, 50);

/** HUD aus dem Server-Zustand (Stadt/Waffe lokal, Runde/Katapult vom Server). */
let letzteFbWarnung = -1e9;   // Etappe 5g: Taktung der „Feuerball!“-Warnung
function netzHud(dtRahmen, fps) {
  const zeitReal = performance.now() / 1000;
  const r = kern.holeRundeNetz();
  oberflaeche.aktualisiereHud({
    stadt: stadt.zustandsUebersicht(),
    boost: spieler.flug.info().boost,
    tank: strahlen.vorrat(spieler.id).tank,
    glut: strahlen.vorrat(spieler.id).glut,
    art: spielerArt,
    dt: dtRahmen * 1000,
    fps,
    stadtSichtbar: r.modus === "stadt",
  });
  oberflaeche.zeigeRundenZeit(r.laeuft ? r.zeitRest : null, !!(r.laeuft && r.verlaengerung));
  // Claude 10.12.: TDM-Stand und Ei-Anzeige (Ort + Randpfeil) auch im Mehrspieler
  oberflaeche.zeigeTdmStand(r.laeuft && r.teamAbschuesse ? r : null);
  aktualisiereEiHud();
  // Claude 12.12.: Tornado-Ladung/Abklingzeit auch im Mehrspieler (vorher gar keine Anzeige)
  {
    const tl = kern.holeTornadoLadungNetz();
    const aktiv = {};
    for (const tr of tornadoSys.tornados()) aktiv[tr.art] = tr.kraft;
    const daten = tl ? {
      wasser: { ladung: tl.w || 0, kraft: aktiv.wasser !== undefined ? aktiv.wasser : null, abklingen: aktiv.wasser !== undefined ? null : (tl.aw || 0),
        kreiser: tl.kw || 0, noetig: tl.nw || 0, ruf: tl.rw || 0, rufIn: tl.sw || 0 },
      feuer: { ladung: tl.f || 0, kraft: aktiv.feuer !== undefined ? aktiv.feuer : null, abklingen: aktiv.feuer !== undefined ? null : (tl.af || 0),
        kreiser: tl.kf || 0, noetig: tl.nf || 0, ruf: tl.rf || 0, rufIn: tl.sf || 0 },
    } : null;
    oberflaeche.zeigeTornado(r.laeuft && zustand === "netz" ? daten : null, spielerArt);
    tornadoHinweise(r.laeuft && zustand === "netz" && daten ? daten[spielerArt] : null);
  }
  oberflaeche.zeigeSchluss(r.laeuft && r.modus === "stadt" && !r.verlaengerung
    ? { rest: r.zeitRest, prozent: stadt.zustandsUebersicht().zustandProzent } : null);
  const kz = kern.holeKatapultNetz();
  // Claude 10.12.: nur während der Runde und mit Ladezeit (vorher „Katapult lädt: NaN s“ auch auf dem Endbildschirm)
  // Claude 12.12.: im Mehrspieler heißt der Zustand "netz" (vorher "laeuft" → Anzeige kam nie)
  oberflaeche.zeigeKatapult(spielerArt === "feuer" && kz && r.laeuft && zustand === "netz"
    ? { bereit: !!kz.b, ladung: kz.l || 0, ladezeit: katapultSys.konstanten.KATAPULT_LADEZEIT } : null);
  // Etappe 5g: „Feuerball!“-Warnung für Wasser (aus dem Server-Abbild),
  // solange ein Ball fliegt (alle ~2 s)
  if (kz && Array.isArray(kz.f) && kz.f.length && spielerArt === "wasser" && zustand === "netz" && r.laeuft &&
      zeitReal - letzteFbWarnung > 2) {   // nur in der laufenden Runde (Claude 11.12.: kam sonst noch im Raum)
    letzteFbWarnung = zeitReal;
    const f = kz.f[0];
    const dx = f.n[0] - spieler.gruppe.position.x;
    const dz = f.n[2] - spieler.gruppe.position.z;
    const grad = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
    const richtungen = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
    oberflaeche.zeigeHinweis(`Feuerball! Einschlag ${Math.round(Math.hypot(dx, dz))} m ${richtungen[Math.round(grad / 45) % 8]}`);
  }
  aktualisiereKampfHud();
}

/** Nest/Katapult-Parkplatz: lokales Abheben braucht auch eine Nachricht
 *  an den Server (im Zielmodus wartet der Drache auf „Spucken“). */
function netzAbhebenFallsNest() {
  if (!netzAktiv || !spieler) return;
  if (spieler.phase !== "nest" && spieler.phase !== "geparkt") return;
  if (spieler.phase === "geparkt" && katapultSys.zielmodusAktiv()) return;
  const jetzt = performance.now();
  if (jetzt - letztesAbhebenSenden > 800) {
    letztesAbhebenSenden = jetzt;
    kern.setzeAbhebenGemeldet(true);
    netz.sende({ t: "abheben" });
  }
}

// ------------------------------------------------------------------
// Etappe 6c: Verbindungsabbruch + Wiederverbinden. Verbindung weg während
// der Runde → Hinweis, alle 2 s neu verbinden (höchstens 2 min), dann mit
// dem gespeicherten Schlüssel `wieder`. Beim Neuladen der Seite: liegt ein
// gültiger Schlüssel vor, sofort `wieder`.
let wiederTimer = null;
function stoppeWiederverbindung() {
  if (wiederTimer) { clearTimeout(wiederTimer); wiederTimer = null; }
}
function starteWiederverbindung() {
  stoppeWiederverbindung();
  const start = Date.now();
  // Claude 22.12.: ein Versuch nach dem anderen, Pause 1 → 5 s. Vorher brach der feste 2-s-Takt jeden Verbindungsaufbau ab, der
  // länger dauerte (schwaches Mobilfunknetz) – dort gelang es nie
  let pauseMs = 1000;
  const weiter = () => { pauseMs = Math.min(5000, pauseMs * 1.5); wiederTimer = setTimeout(versuch, pauseMs); };
  const versuch = async () => {
    if (netzAktiv || Date.now() - start > 120000) {
      // erfolgreich wieder drin – oder aufgegeben
      stoppeWiederverbindung();
      if (!netzAktiv) {
        oberflaeche.zeigeHinweis("Keine Verbindung zum Spielserver – Seite neu laden.");
        setTimeout(() => location.reload(), 1800);
      }
      return;
    }
    const w = laeseWieder();   // Schlüssel kann inzwischen verfallen sein (Rundenende)
    try {
      await netz.verbinde(serverUrl());
      if (w) { netz.sende({ t: "wieder", schluessel: w.schluessel }); pauseMs = 5000; }   // der Antwort Zeit lassen
      else {
        // kein gültiger Schlüssel mehr: zurück ins Menü („Mit Freunden“)
        stoppeWiederverbindung();
        netz.sende({ t: "liste" });
        mehrspielerMenue.zeige("mehrspieler");
      }
    } catch { /* gleiche Runde weiter versuchen */ }
    if (wiederTimer) weiter();   // null = inzwischen beendet
  };
  wiederTimer = setTimeout(versuch, pauseMs);
}

function verbindungVerloren(ereignis) {
  if (!netzAktiv) return;
  netzAktiv = false;
  stoppeWiederverbindung();
  if (ereignis && ereignis.code === 4001) {   // derselbe Schlüssel wurde in einem anderen Fenster benutzt – nicht zurückholen (Pingpong)
    oberflaeche.zeigeHinweis("Das Spiel läuft jetzt in einem anderen Fenster weiter.");
    return;
  }
  // Etappe 6c: Drache fliegt selbst ins Nest (Server); der Client verbindet
  // neu und übernimmt seinen Drachen an Ort und Stelle.
  oberflaeche.zeigeHinweis("Verbindung unterbrochen – verbinde neu …");
  starteWiederverbindung();
}

// Etappe 6c: „Zurück in den Raum“ vom Endbildschirm (kein Zeitablauf)
document.getElementById("ende-zurueck").addEventListener("click", () => {
  mehrspielerMenue.zurueckInDenRaum();
});

// Etappe 6c: Seite neu geladen und ein gültiger Schlüssel gemerkt?
// Dann sofort verbinden und den eigenen Drachen zurückholen.
(function pruefeWiederverbindung() {
  const w = laeseWieder();
  if (!w) return;
  netz.verbinde(serverUrl()).then(() => {
    netz.sende({ t: "wieder", schluessel: w.schluessel });
  }).catch(() => { vergissWieder(); });
})();

const mehrspielerMenue = erzeugeMehrspielerMenue({
  netz,
  beiLos: starteNetzWelt,
  beiEreignis: netzEreignis,
  beiZustand: (daten) => {
    letzteDaten = daten;
    if (zustand === "zwischen" && netzAktiv && daten.runde && daten.runde.laeuft && daten.runde.rundeNr !== netzZwischenrunde) setzeZustand("netz");
    if (kern.istNetz()) {
      interp.neuerZustand(daten.drachen || []);
      kern.uebernehme(daten);
    }
  },
  beiVerbindungVerloren: verbindungVerloren,
});
document.getElementById("mit-freunden").addEventListener("click", () => {
  mehrspielerMenue.zeige("mehrspieler");
});

// ------------------------------------------------------------------
// Zustand: "start" | "laeuft" | "pause" | "netz" (Mehrspieler)
let zustand = "start";

function setzeZustand(neu) {
  const vorher = zustand;
  zustand = neu;
  if (netzMenueOffen) zeigeNetzMenue(false);   // Claude 11.12.: Mehrspieler-Menü schließt mit jedem Zustandswechsel
  if (neu === "pause" && typeof setzeHauptmenueKnopf === "function") setzeHauptmenueKnopf(false);
  if (spieler) katapultPlatzHud();   // Claude 11.12.: Abheben-Knopf nur im laufenden Spiel
  // Einzelspieler-Start (nur der klassische Einzelstart, NICHT der
  // Modus „Kampf um die Stadt“): 3 Feuer-KIs an der Feuerhöhle.
  if (neu === "laeuft" && vorher === "start" && !einzelstartGestartet && !modusGestartet) {
    einzelstartGestartet = true;
    ki.starteEinzelspieler();
  }
  // Etappe 5a: Pausen-Bildschirm zeigt die Wertung (Etappe-4-Regel + je Drache)
  if (neu === "pause") {
    try { oberflaeche.zeigeWertungPanel(modus.wertung()); } catch { /* vor Modusstart */ }
  }
  document.body.classList.toggle("schlussbild", neu === "ende");      // Anzeigen ausblenden, die Welt läuft dahinter weiter
  oberflaeche.zeigeBildschirm(neu);
}

// Kamera-Zustand aus dem letzten Simulationsschritt merken
let letzterFlugZustand = null;
let einzelstartGestartet = false;   // 3 Feuer-KIs nur beim ersten Spielstart

// ------------------------------------------------------------------
// Simulation: ein fester Schritt. Die Weltsimulation selbst liegt im
// Kern (Etappe 6a); hier läuft drumherum nur die Darstellung.

// Etappe 5a: Abheben aus dem Nest – beliebige Eingabe (Tipp/Taste/Knüppel)
window.addEventListener("keydown", () => { if (zustand === "laeuft") kern.setzeNestTipp(true);
  else if (zustand === "netz") { kern.setzeNestTipp(true); netzAbhebenFallsNest(); } });
window.addEventListener("pointerdown", (e) => {
  if (zustand === "laeuft" && e.target && e.target.id !== "knopf-pause") kern.setzeNestTipp(true);
  if (zustand === "netz" && e.target && !e.target.closest(".bildschirm")) { kern.setzeNestTipp(true); netzAbhebenFallsNest(); }
});

// Drachen außerhalb des Bildes nicht zeichnen (13 000 Dreiecke je Stück; Skelett-Netze sortiert three hier nicht selbst aus). Nur das Netz, nicht die Gruppe – die fragt das Spiel ab.
const _dSicht = new THREE.Frustum(), _dPV = new THREE.Matrix4(), _dKugel = new THREE.Sphere(new THREE.Vector3(), 16);
function blendeDrachenAus() {
  _dSicht.setFromProjectionMatrix(_dPV.multiplyMatrices(kamera.projectionMatrix, kamera.matrixWorldInverse));
  for (const d of verwaltung.drachen) { if (d === spieler) continue; d._netze ??= (() => { const l = []; d.gruppe.traverse(o => { if (o.isSkinnedMesh) l.push(o); }); return l; })(); _dKugel.center.copy(d.gruppe.position); const an = _dSicht.intersectsSphere(_dKugel); for (const o of d._netze) o.visible = an; }
}
// Claude 23.12.2026: Zwischenbilder. Gerechnet wird 60×/s, gezeichnet so oft der Bildschirm kann (S23 Ultra: 120×). Ohne das hier stand ein Drache zwischen zwei Schritten still,
// während die Kamera weiterlief – kleine Sprünge. Zum Zeichnen steht er jetzt anteilig zwischen den letzten beiden Schritten; danach gilt wieder die gerechnete Lage.
let netzUhr = null;      // {akk, letzte} des Netz-Rechentakts
function merkeLage(nach) {
  for (const d of verwaltung.drachen) {
    const z = d._zw ??= { p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), e: new THREE.Euler(), an: false, da: false };
    if (nach) { z.p1.copy(d.gruppe.position); z.q1.copy(d.gruppe.quaternion); z.da = z.vor === true; z.vor = false; } else { z.p0.copy(d.gruppe.position); z.q0.copy(d.gruppe.quaternion); z.vor = true; }
  }
}
function zwischenlage() {
  const a = zustand === "laeuft" ? akkumulator / SIM_DT : netzUhr ? (netzUhr.akk + (performance.now() - netzUhr.letzte) / 1000) / SIM_DT : 1; if (!(a < 1)) return;
  for (const d of verwaltung.drachen) { const z = d._zw; if (!z || !z.da || z.p0.distanceToSquared(z.p1) > 25 || z.p1.distanceToSquared(d.gruppe.position) > 1e-6) continue;      // Sprung (Wiedereinstieg) oder inzwischen versetzt: nicht verwischen
    z.e.copy(d.gruppe.rotation); z.an = true; d.gruppe.position.lerpVectors(z.p0, z.p1, Math.max(0, a)); d.gruppe.quaternion.slerpQuaternions(z.q0, z.q1, Math.max(0, a)); }
}
function rechenlage() { for (const d of verwaltung.drachen) { const z = d._zw; if (z && z.an) { z.an = false; d.gruppe.position.copy(z.p1); d.gruppe.rotation.copy(z.e); } } }

function simulationsschritt(dt) {
  merkeLage(false);
  // Spieler-Eingabe (Steuerung) an den Kern geben
  kern.setzeEingabe(spieler.id, steuerung.aktuelleEingabe());
  kern.schritt(dt);
  // je Schritt nur, was an der Bahn hängt (Strahl und Flugspuren setzen je Schritt ein Stück an)
  strahlbild.aktualisiere(dt, kern.strahlQuellen, kamera); flugspuren.aktualisiere(dt, verwaltung.drachen, spieler, kamera);
  offeneZeit += dt; merkeLage(true);
}

/** Claude 23.12.2026: Darstellungsteil – EINMAL je Bild. Bis dahin lief alles hier je Rechenschritt (60×/s): Schafft ein Gerät nur 15 Bilder/s, rechnete es Pflanzen,
 *  Bewohner, Brände und Wetter viermal je Bild – und wurde dadurch immer noch langsamer (Alex: „mein S23 Ultra … ruckelt immer noch extrem“). */
let offeneZeit = 0;
function darstellungsschritt() {
  if (!(offeneZeit > 0)) return;
  const dt = Math.min(offeneZeit, 0.1); offeneZeit = 0;
  oberflaeche.zeigeNestHinweis((zustand === "laeuft" || zustand === "netz") && spieler.phase === "nest" && spieler.lebt && spieler.gruppe.visible); katapultPlatzHud();

  // ---- Darstellungsteil, der früher im Schritt lief (Verhalten unverändert)

  // Feuerdrache-Vorschau: schwebt 25 m vor dem Spieler, blickt zu ihm
  if (vorschauDrache) {
    const fz = spieler.letztesErgebnis || spieler.flug.info();
    const yawSpieler = fz.yaw !== undefined ? fz.yaw : -fz.kurs * Math.PI / 180;
    _ziel.set(Math.sin(yawSpieler), 0, Math.cos(yawSpieler));
    vorschauDrache.gruppe.position.copy(spieler.gruppe.position).addScaledVector(_ziel, 25);
    _ziel.copy(spieler.gruppe.position).sub(vorschauDrache.gruppe.position);
    const dist = _ziel.length();
    const yawZiel = Math.atan2(_ziel.x, _ziel.z);
    const pitchZiel = Math.asin(THREE.MathUtils.clamp(_ziel.y / Math.max(dist, 0.01), -1, 1));
    vorschauDrache.gruppe.rotation.set(-pitchZiel, yawZiel, 0);
    vorschauDrache.eingabe.spucken = vorschauSpucken;
  }

  // ---- Zielhilfe des Spielers
  if (einstellungen.zielhilfe && spieler.lebt && spieler.phase === "flug") {
    const md = maulDaten(spieler);
    const fz = spieler.letztesErgebnis;
    if (fz) {
      _geschw.set(Math.sin(fz.yaw) * Math.cos(fz.pitch), Math.sin(fz.pitch),
        Math.cos(fz.yaw) * Math.cos(fz.pitch)).multiplyScalar(fz.tempo);
      zielhilfe.aktualisiere(kern.zeit(), {
        sichtbar: true,
        spucken: !!(spieler.eingabe && spieler.eingabe.spucken),
        art: spielerArt,
        maulPos: md.pos, maulRichtung: md.richtung,
        tempo: fz.tempo, drachengeschw: _geschw,
      });
    }
  } else {
    zielhilfe.verstecke();
  }

  // ---- Lichter: feuernde Maullichter + stärkste Testfeuer (max. 2)
  lichtQuellen.length = 0;
  for (const q of kern.strahlQuellen) {
    if (q.art !== "feuer") continue;
    if (q.spieler && strahlen.vorrat(q.id).glut <= 0) continue;
    lichtQuellen.push(q.spieler
      ? { pos: q.pos.clone(), farbe: 0xff9040, staerke: 1.7, reiche: 34, versatz: 1.7 }
      : { pos: q.pos.clone(), farbe: 0xff7a30, staerke: 0.8, reiche: 26, versatz: 4.2 });
  }
  feuerSys.lichtQuellen(lichtQuellen);
  lichter.aktualisiere(dt, lichtQuellen);
  braende.aktualisiere(dt, kamera); stadtleben.aktualisiere(dt, kamera, verwaltung.drachen); wetter.aktualisiere(dt, kamera);
  { const rr = kern.istNetz() ? kern.holeRundeNetz() : modus.holeRunde(); vulkanregie.aktualisiere(dt, { laeuft: !!(rr && rr.laeuft), modus: rr && rr.modus, prozent: stadt.zustandsUebersicht().zustandProzent }); }
  blendeDrachenAus(); aktualisiereHaut(dt, verwaltung.drachen, flugspuren.wasserBei);

  if (eiModell.gruppe.visible) eiSys.zeichne();   // Etappe 5f: Ei-Optik
  welt.aktualisiere(dt, spieler.gruppe.position);
  partikel.schreibeAlle();

  // Im Nest liefert die (eingefrorenen) Flugphysik kein Ergebnis – die
  // Kamera bekommt dort eine ruhige Pseudo-Lage hinter dem Drachen
  letzterFlugZustand = spieler.phase === "nest" && spieler.letztesErgebnis
    ? { pos: spieler.gruppe.position, yaw: spieler.nestYaw, pitch: 0.05,
        schräglage: 0, tempo: 25, erschuetterung: 0, looping: 0 }
    : spieler.letztesErgebnis;
}

// ------------------------------------------------------------------
// Darstellung (von der Simulation getrennt).
// Wichtig: vor JEDEM Render die Punktgrößen-Skalierung aktualisieren
// (Zeichenhöhe in Gerätepixeln + aktuelles fov), sonst wirken die
// Partikel bei kleinen Viewports/dPR falsche Größen.
let schattenBild = -1;
function zeichneAktuell() {
  partikel.setzeViewport(renderer.domElement.height, kamera.fov); wiese.aktualisiere(kamera);
  if (welt.vorZeichnen) welt.vorZeichnen(renderer, szene, kamera);   // Spiegelbild für den See (eigener Durchgang, landschaft.js)
  { const takt = qualitätsStufe >= 2 ? 3 : qualitätsStufe === 1 ? 2 : 1; renderer.shadowMap.autoUpdate = takt === 1; if (takt > 1 && ++schattenBild % takt === 0) renderer.shadowMap.needsUpdate = true; }      // Schattenkarte auf den unteren Stufen seltener
  nachbild.zeichne(szene, kamera, welt.sonnenRichtung, tageszeitWerte().strahlKraft, flugspuren.kameraNass());
}

let letzteFps = 0;
function zeichne(dt) {
  zeichneAktuell();
  if (dt > 0) letzteFps = letzteFps * 0.9 + (1 / dt) * 0.1;
}

// HUD der Kampfsysteme: Gesundheitsbalken, Feind-Balken (Projektion),
// Abschussmeldungen, Wiedereinstieg-Countdown
const _hudVektor = new THREE.Vector3();
function aktualisiereKampfHud() {
  const fb = kampf.feedback();
  const spielerPos = spieler.gruppe.position;
  const feinde = [];
  for (const d of verwaltung.drachen) {
    if (d === spieler || !d.lebt) continue;
    const dist = d.gruppe.position.distanceTo(spielerPos);
    if (dist > 150) continue;
    _hudVektor.copy(d.gruppe.position);
    _hudVektor.y += 6;
    _hudVektor.project(kamera);
    if (_hudVektor.z > 1) continue;   // hinter der Kamera
    feinde.push({
      id: d.id, art: d.art, anteil: d.gesundheit / 100,
      x: (_hudVektor.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_hudVektor.y * 0.5 + 0.5) * window.innerHeight,
    });
  }
  let einstiegSek = null;
  // Claude 11.12.: die Katapult-Phase heißt „geparkt“ (vorher „katapult“ → „Wiedereinstieg in 5“ am Katapult)
  if (spieler.phase !== "flug" && spieler.phase !== "nest" && spieler.phase !== "geparkt") {
    // Countdown ab dem Aufprall (nicht im Nest – dort steht der Abheben-Hinweis) (5 s Wiedereinstieg nach Aufprall)
    einstiegSek = spieler.aufprallZeit > 0
      ? Math.max(1, Math.ceil(5 - (kern.zeit() - spieler.aufprallZeit)))
      : 5;
  }
  oberflaeche.aktualisiereKampfHud({
    leben: spieler.gesundheit / 100,
    trefferMarke: fb.trefferMarke, rotRand: fb.rotRand,
    meldungen: kampf.meldungsTexte(),
    einstiegSek, feinde,
  });
}

// HUD-Zeile + Randpfeil für den Ei-Modus (Etappe 5f)
function eiDracheName(d) {
  if (d.spieler) return "Du";
  // wie die Wertung: „Wasser-KI 1“ … (zählt je Art in ID-Reihenfolge)
  const art = d.art;
  const kIs = verwaltung.drachen
    .filter(x => !x.spieler && x.art === art)
    .sort((a, b) => a.id - b.id);
  const n = kIs.findIndex(x => x.id === d.id) + 1;
  return `${art === "wasser" ? "Wasser" : "Feuer"}-KI ${n}`;
}

/** Zusätzlicher Zustand für den Ton (ton.js): alles nur gelesen. */
let tonOrte = null, tonOrteWelt = null;
/** Tornado-Rufe beider Teams für den Ton: Ort des Rufenden (der eigene Drache, sonst der nächstliegende Mensch bzw. Drache dieser Seite).
 *  Die KI ruft nicht mit der Taste – beginnt ihr Team zu laden, schreit der kreisende Drache einmal (hört man über die ganze Karte). */
const rufAlt = {};
function tonRufe(ks) {
  const aus = {}, ladung = kern.istNetz() ? null : tornadoSys.ladung(), tl = kern.istNetz() ? kern.holeTornadoLadungNetz() : null;
  for (const art of ["wasser", "feuer"]) {
    const l = ladung ? ladung[art] : tl ? (art === "wasser" ? tl.w : tl.f) || 0 : 0, rest = tl ? (art === "wasser" ? tl.rw : tl.rf) || 0 : ks && ks[art] ? ks[art].ruf : 0;
    const a = rufAlt[art] ||= { laedt: false, bis: 0, still: 0 }, jetzt = performance.now();
    if (l > 0.12 && !a.laedt && jetzt > a.still) { a.bis = jetzt + 1500; a.still = jetzt + 45000; }
    if (l > 0.12) a.laedt = true; else if (l < 0.02) a.laedt = false;
    if (rest > 0) { a.still = Math.max(a.still, jetzt + 25000); }
    if (!(rest > 0 || jetzt < a.bis)) { aus[art] = null; continue; }
    const q = art === "wasser" ? welt.hohen.see : quellenSys.lavaspaltePos; let ort = null, best = Infinity;
    for (const d of verwaltung.drachen) if (d.lebt && d.team === art && d.gruppe.visible !== false && !(d.unverwundbar && d !== spieler)) { const p = d.gruppe.position, w = d === spieler && rest > 0 ? -1 : Math.hypot(p.x - q.x, p.z - q.z); if (w < best) { best = w; ort = [p.x, p.y, p.z]; } }
    aus[art] = ort ? { ort, eigen: !!spieler && spieler.team === art } : null;
  }
  return aus;
}

function tonLage() {
  if (zustand !== "laeuft" && zustand !== "netz") return {};
  const r = kern.istNetz() ? kern.holeRundeNetz() : modus.holeRunde();
  if (tonOrteWelt !== welt) {   // Orte der Umgebungsgeräusche je Welt einmal bestimmen
    tonOrteWelt = welt;
    const wf = hoehlenSys.hoehlen.wasser && hoehlenSys.hoehlen.wasser.fallPos, lv = quellenSys.lavaspaltePos;
    tonOrte = { see: welt.hohen.see, wasserfall: wf ? { x: wf.x, y: wf.y + 12, z: wf.z } : null,
      lava: lv ? { x: lv.x, y: welt.hohen.hill(lv.x, lv.z) + 3, z: lv.z } : null };
  }
  const ks = tornadoSys.kreisStand ? tornadoSys.kreisStand() : null;
  return {
    tornados: tornadoSys.tornados(), katapult: katapultSys.info(), dampf: dampfSys.info(),
    ei: r && r.modus === "ei" && r.laeuft ? eiSys.info() : null,
    runde: { rest: r && r.laeuft ? r.zeitRest : null },
    feedback: kampf.feedback(), rufe: tonRufe(ks), orte: tonOrte,
  };
}

function aktualisiereEiHud() {
  const r = kern.istNetz() ? kern.holeRundeNetz() : modus.holeRunde();
  if (r.modus !== "ei" || !r.laeuft) { oberflaeche.zeigeEi(null); return; }
  const inf = eiSys.info();
  let wo = "Ei liegt am Markt";
  if (inf.zustand === "getragen" && inf.traeger !== null) {
    const d = verwaltung.finde(inf.traeger);
    if (d) wo = `Ei: ${eiDracheName(d)} trägt es`;
  } else if (inf.zustand === "liegt") {
    wo = "Ei ist gefallen – jeder kann es aufnehmen";
  } else if (inf.zustand === "abgeliefert") {
    wo = "Ei abgeliefert";
  }
  // Pfeil am Bildschirmrand, wenn das Ei nicht im Blick ist
  let pfeil = null;
  _hudVektor.set(inf.pos[0], inf.pos[1] + 1, inf.pos[2]).project(kamera);
  const sx = _hudVektor.x * 0.5 + 0.5, sy = -_hudVektor.y * 0.5 + 0.5;
  const imBlick = _hudVektor.z < 1 && sx > 0.04 && sx < 0.96 && sy > 0.06 && sy < 0.94;
  if (!imBlick) {
    let dx = _hudVektor.x, dy = -_hudVektor.y;
    if (_hudVektor.z > 1) { dx = -dx; dy = -dy; }   // hinter der Kamera: umdrehen
    pfeil = { winkel: Math.atan2(dx, -(dy || 0.0001)) };
  }
  oberflaeche.zeigeEi({ rundeNr: r.rundeNr, siege: r.rundenSiege, ziel: r.ziel, wo, pfeil });
}

// ------------------------------------------------------------------
let letzteZeit = performance.now();
let akkumulator = 0;
let letzterRahmen = performance.now();
let letzteFpsZeit = performance.now(), letzteFpsZeit0 = letzteFpsZeit;
let fpsZähler = 0;
let renderSperreBis = 0;
let letzteNetzZeichnung = 0;   // Etappe 6b2: Drossel im Netz-Modus

let letzteZeichnung = -1e9;
// ---- Schlussbild (Claude 23.12.): Hinter der Siegertafel läuft die Welt weiter – die Kamera zieht langsam einen Bogen über der Stadt, bei
// einem Feuersieg vor dem ausbrechenden Vulkan, bei einem Wassersieg gegen den Regenbogen. Nur Bild: gerechnet wird keine Runde mehr.
let endszeneStart = null;
function endszene(dt) {
  if (!endszeneStart) { endszeneStart = { t: 0, feuer: welt.baeche.info().ausbruch.wucht > 1.5 }; }
  const e = endszeneStart; e.t += dt; const v = welt.hohen.vulkanOrt, s = LICHT.uSonne.value, zx = e.feuer ? v.x : -s.x * 900, zz = e.feuer ? v.z : -s.z * 900, l = Math.hypot(zx, zz) || 1, w = Math.atan2(-zx / l, -zz / l) + Math.sin(e.t * 0.05) * 0.30, r = 185 - Math.min(35, e.t * 1.2);
  kamera.position.set(Math.sin(w) * r, Math.max(welt.hohen.hill(Math.sin(w) * r, Math.cos(w) * r), 0) + 46 + 8 * Math.sin(e.t * 0.07), Math.cos(w) * r); kamera.lookAt(zx * 0.25, e.feuer ? 95 : 62, zz * 0.25); kamera.updateMatrixWorld(true);
  hoehlenSys.aktualisiere(dt); welt.baeche.aktualisiere(dt, window.innerHeight); braende.aktualisiere(dt, kamera); stadtleben.aktualisiere(dt, kamera, []); wetter.aktualisiere(dt, kamera); vulkanregie.aktualisiere(dt, { laeuft: false }); welt.aktualisiere(dt, _endMitte);
}
const _endMitte = new THREE.Vector3(0, 0, 0);
// Claude 23.12.2026: gleichmäßige Bilder. Kommt die Grafikkarte nicht nach, stapelt der Browser Aufträge und hält dann alles 150–200 ms an (gemessen etwa zweimal je Sekunde). Darum
// höchstens zwei Bilder in Arbeit: Ist das vorletzte noch nicht fertig, wird dieses ausgelassen – gerechnet wird weiter.
const _gl = renderer.getContext(), _marken = []; let bildZähler = 0, gezeichnetFps = 0;
function grafikFrei() {
  while (_marken.length && _gl.getSyncParameter(_marken[0], _gl.SYNC_STATUS) === _gl.SIGNALED) _gl.deleteSync(_marken.shift());
  if (_marken.length >= 2 && performance.now() - _marken.seit > 400) { for (const m of _marken) _gl.deleteSync(m); _marken.length = 0; }      // Marke verloren (z. B. Grafik neu gestartet): nicht hängen bleiben
  return _marken.length < 2;
}
function merkeBild() { if (!_gl.fenceSync || _gl.isContextLost()) return; const m = _gl.fenceSync(_gl.SYNC_GPU_COMMANDS_COMPLETE, 0); if (m) { _marken.push(m); _marken.seit = performance.now(); _gl.flush(); } }

function schleife(zeit) {
  requestAnimationFrame(schleife);
  const dtSek = Math.min((zeit - letzteZeit) / 1000, 0.25);
  letzteZeit = zeit;
  const dtRahmen = (zeit - letzterRahmen) / 1000;
  letzterRahmen = zeit;

  // FPS-Zählung (1-Sekunden-Fenster)
  fpsZähler++;
  let fps = letzteFps;
  if (zeit - letzteFpsZeit >= 1000) {
    fps = fpsZähler * 1000 / (zeit - letzteFpsZeit);
    letzteFpsZeit = zeit;
    gezeichnetFps = bildZähler * 1000 / (zeit - letzteFpsZeit0); letzteFpsZeit0 = zeit; bildZähler = 0;
    fpsZähler = 0;
    letzteFps = fps;
  }

  if ((zustand === "laeuft" || zustand === "netz") && !eingefroren) {
    if (zustand === "laeuft") {
      // (Im Netz-Modus simuliert der 16-ms-Timer – hier nur Kamera/HUD)
      akkumulator += Math.min(dtSek, 0.1);      // unter 10 Bildern/s lieber etwas langsamer spielen als immer mehr Schritte nachholen
      while (akkumulator >= SIM_DT) {
        simulationsschritt(SIM_DT);
        akkumulator -= SIM_DT;
      }
    }
    darstellungsschritt(); zwischenlage();
    // Im Nest gibt es keinen Flugzustand des Spielers (er fliegt ja nicht) → eigener Zustand für die Nestansicht
    const imNest = spieler.phase === "nest";
    const nestZustand = imNest ? { pos: spieler.gruppe.position, yaw: spieler.nestYaw, pitch: 0, tempo: 0, looping: 0,
      schräglage: 0, erschuetterung: 0 } : null;
    if (letzterFlugZustand || imNest) {
      // Erschütterung aus Flugkollision UND Kampftreffern zusammenführen
      const fz = imNest ? nestZustand : letzterFlugZustand;
      const fb = kampf.feedback();
      kameraCtrl.aktualisiere(Math.max(dtRahmen, 0.001),
        { ...fz, ...(spieler.phase === "flug" && spieler.lebt ? { pos: spieler.gruppe.position } : null), spuckt: !imNest && spieler.phase === "flug" && !!(spieler.letzteEingabe && spieler.letzteEingabe.spucken),
          erschuetterung: Math.max(fz.erschuetterung || 0, fb.wackeln * 0.5, vulkanregie.beben()),
          nestYaw: spieler.phase === "nest" ? spieler.nestYaw : null },   // Nest: Blick von außen in die Höhle
        spielerGruppe());
      // Etappe 5a: Katapult-Zielmodus – Kamera schräg von oben auf den Zielkreis
      const kz = katapultSys.info();
      if (katapultSys.zielmodusAktiv() && kz.benutzer === spieler.id) {
        const zi = katapultSys.holeZiel();
        const dirX = zi.x - kz.x, dirZ = zi.z - kz.z;
        const len = Math.hypot(dirX, dirZ) || 1;
        kamera.position.set(zi.x - dirX / len * 70, zi.y + 95, zi.z - dirZ / len * 70);
        kamera.lookAt(zi.x, zi.y, zi.z);
      }
    }
    if (zustand === "netz") {
      // Etappe 6b2: HUD aus dem Server-Zustand (kein lokales modus.holeRunde)
      netzHud(dtRahmen, gezeichnetFps);
      oberflaeche.zeigeNestHinweis((zustand === "laeuft" || zustand === "netz") && spieler.phase === "nest" && spieler.lebt && spieler.gruppe.visible); katapultPlatzHud();
    } else {
    oberflaeche.aktualisiereHud({
      stadt: stadt.zustandsUebersicht(),
      boost: spieler.flug.info().boost,
      tank: strahlen.vorrat(spieler.id).tank,
      glut: strahlen.vorrat(spieler.id).glut,
      art: spielerArt,
      dt: dtRahmen * 1000,
      fps: gezeichnetFps,
      // Alex 10.12.: jeder Modus ein Ziel – Stadtbalken nur im Stadtmodus (und im freien Flug)
      stadtSichtbar: (() => { const r = modus.holeRunde(); return !r.modus || r.modus === "stadt"; })(),
    });
    oberflaeche.zeigeRundenZeit(modus.laeuft() ? modus.holeRunde().zeitRest : null,
      modus.laeuft() && modus.holeRunde().verlaengerung);
    oberflaeche.zeigeTdmStand(modus.laeuft() ? modus.holeRunde() : null);
    // HUD fürs Feuerteam: Katapult bereit bzw. Ladebalken (Etappe 5a)
    {
      const kz = katapultSys.info();
      oberflaeche.zeigeKatapult(spielerArt === "feuer" && modus.laeuft()
        ? { bereit: kz.bereit, ladung: kz.ladung, ladezeit: kz.ladezeit } : null);
      // Etappe 5b: Tornado-Ladebalken für beide Teams
      const l = tornadoSys.ladung(), ab = tornadoSys.abklingen(), ks = tornadoSys.kreisStand();
      const aktiv = {};
      for (const tr of tornadoSys.tornados()) aktiv[tr.art] = tr.kraft;
      const daten = {};
      for (const art of ["wasser", "feuer"]) {
        daten[art] = { ladung: l[art], kraft: aktiv[art] !== undefined ? aktiv[art] : null, abklingen: ab[art],
          kreiser: ks[art].k, noetig: ks[art].n, ruf: ks[art].ruf, rufIn: ks[art].rufIn };
      }
      oberflaeche.zeigeTornado(modus.laeuft() ? daten : null, spielerArt);
      tornadoHinweise(modus.laeuft() ? daten[spielerArt] : null);
      const rr = modus.laeuft() ? modus.holeRunde() : null;
      oberflaeche.zeigeSchluss(rr && (!rr.modus || rr.modus === "stadt")
        ? { rest: rr.zeitRest, prozent: stadt.zustandsUebersicht().zustandProzent } : null);
    }
    aktualisiereEiHud();   // Etappe 5f: Runde · Stand · Ei-Ort + Randpfeil
    // Etappe 5a: großer Hinweis „Tippen zum Abheben“ in der Nest-Phase
    oberflaeche.zeigeNestHinweis((zustand === "laeuft" || zustand === "netz") && spieler.phase === "nest" && spieler.lebt && spieler.gruppe.visible); katapultPlatzHud();
    aktualisiereKampfHud();
    }
  }
  if (zustand === "ende" && !eingefroren) endszene(Math.min(dtRahmen, 0.1)); else endszeneStart = null;
  // Ton (Claude): läuft nur im Spiel, sonst blendet er aus
  // Claude 19.12.: der Ton liest nur den sichtbaren Zustand (Tornados, Katapult, Ei, Dampf, Uhr …) – er ändert nichts
  ton.aktualisiere(dtRahmen, { laeuft: (zustand === "laeuft" || zustand === "netz") && !eingefroren, spieler, drachen: verwaltung.drachen, kamera,
    haeuser: stadt.haeuser, flug: letzterFlugZustand, erschuetterung: letzterFlugZustand ? letzterFlugZustand.erschuetterung || 0 : 0,
    wasserBei: flugspuren.wasserBei, ...tonLage() });
  // Etappe 6b2: im Netz-Modus auf langsamen Renderern (Software-GPU) das
  // Zeichnen drosseln, damit Simulation/Netz-Timer nicht verhungern.
  const netzSparZeichne = zustand === "netz" && letzteFps > 0 && letzteFps < 20
    && zeit - letzteNetzZeichnung < 150;
  // Alex 14.12.: „nach ca. 30 Sekunden für einen kurzen Moment ein schwarzes Bild“ – die Automatik schaltete NACH dem
  // Zeichnen um; das Ändern der Auflösung leert aber die Zeichenfläche, und genau dieses leere Bild wurde gezeigt
  // (gemessen: Bildfolge „zeichnen, leeren“). Jetzt wird VOR dem Zeichnen umgeschaltet.
  automatischeQualitaet(zeit, gezeichnetFps);      // im Spiel zählen die wirklich gezeichneten Bilder
  // Claude 23.12.: hinter Menü und Pause genügen 30 Bilder/s (schont Akku und Lüfter)
  const menueSpar = zustand !== "laeuft" && zustand !== "netz" && zustand !== "ende" && zeit - letzteZeichnung < 30;
  if (performance.now() > renderSperreBis && !netzSparZeichne && !menueSpar && (zeichenflaecheGeleert || grafikFrei())) {
    letzteZeichnung = zeit; bildZähler++;
    zeichne(0); merkeBild();
    letzteNetzZeichnung = zeit;
  } else if (zeichenflaecheGeleert) {
    zeichneAktuell();   // wird in diesem Bild sonst nicht gezeichnet (Netz-Sparmodus/Sperre): nie ein leeres Bild zeigen
  }
  zeichenflaecheGeleert = false; rechenlage();
}

// ------------------------------------------------------------------
// Automatische Qualitätsstufe: fällt die Bildrate 3 s unter 40,
// erst Auflösung, dann Schattenqualität senken.
// Claude 12.12.: (1) Handwahl in den Einstellungen (niedrig/mittel/hoch) schaltet die Automatik ab.
// (2) Die Automatik prüft nach jedem Absenken, ob es überhaupt geholfen hat: bleibt die Bildrate gleich
//     (Gerät deckelt z. B. im Stromsparmodus auf 30 Bilder/s), nimmt sie die Stufe zurück und hört auf –
//     vorher rutschte so ein Gerät grundlos bis auf die niedrigste Stufe.
// (3) Läuft es lange flüssig, versucht sie es eine Stufe höher – am Rechner bis „Sehr hoch“, am Handy bis „Hoch“.
//     Fällt die Bildrate danach wieder unter 40, geht sie zurück und probiert es in dieser Sitzung nicht noch einmal.
let fpsMessStart = performance.now();
let unter40Seit = 0, ueber55Seit = 0;
let autoAus = false;            // Automatik hat aufgegeben (Bildrate vom Gerät begrenzt)
let autoPruefung = null;        // {bis, fpsVorher, stufeVorher} nach einem Absenken
let autoObergrenze = -9;        // besser als diese Stufe wird es nicht mehr (zuletzt von hier abgesenkt)
let startStufe = 0;
let autoBeste = -1;             // beste Stufe, die die Automatik ausprobieren darf (Handy: 0)
const NACHBILD_STUFE = { "-2": 3, "-1": 2, 0: 1 };   // je Grafikstufe: 3 = Kontaktschatten voll, 2 = halb aufgelöst, 1 = nur Leuchten + Farbe
const STUFEN_NAME = { "-2": "Extrem", "-1": "Sehr hoch", 0: "Hoch", 1: "Mittel", 2: "Niedrig+", 3: "Niedrig" };
const stelleWiese = () => wiese.setze(...(qualitätsStufe <= -2 ? [64000, 62] : qualitätsStufe === -1 ? [34000, 50] : qualitätsStufe === 0 ? [15000, 38] : [0, 30]));   // Büschel, Reichweite
function setzeStufe(n) {
  qualitätsStufe = Math.max(-2, Math.min(3, n));
  // Stufe −1 = „Sehr hoch“: Schatten 4096, Bäume/Büsche weiter hinaus im Detail, feinere Auflösung
  welt.setzeSchattenQualitaet(qualitätsStufe >= 2 ? 1024 : qualitätsStufe < 0 ? 4096 : 2048);
  partikel.setzeQualitaet(Math.max(0, qualitätsStufe)); partikel.setzeTiefe(qualitätsStufe >= 0);
  braende.setzeAnteil(qualitätsStufe <= 0 ? 1 : qualitätsStufe === 1 ? 0.7 : 0.45); flugspuren.setzeAnteil(qualitätsStufe <= 0 ? 1 : 0.5); strahlbild.setzeAnteil(qualitätsStufe <= 0 ? 1 : qualitätsStufe === 1 ? 0.75 : 0.5); stadtleben.setzeAnteil(qualitätsStufe <= 0 ? 1 : qualitätsStufe === 1 ? 0.7 : 0.4); wetter.setzeAnteil(qualitätsStufe <= 0 ? 1 : 0.5);
  welt.setzePflanzenQualitaet(qualitätsStufe < 0 ? 3 : 2 - Math.min(2, qualitätsStufe));
  // Bauwerke (bauwerke.js): ab dieser Entfernung die einfache Fernfassung der Häuser
  if (stadt.bauwerke) stadt.bauwerke.setzeFernAbstand(qualitätsStufe < 0 ? 420 : qualitätsStufe === 0 ? 260 : qualitätsStufe === 1 ? 180 : 120);
  nachbild.setzeStufe(NACHBILD_STUFE[qualitätsStufe] || 0); setzeRelief(qualitätsStufe <= 0); stelleWiese(); VULKAN_ANTEIL.value = qualitätsStufe <= 0 ? 1 : qualitätsStufe === 1 ? 0.6 : 0.35; TORNADO_SCHRITTE.value = [40, 34, 26, 18, 13, 10][qualitätsStufe + 2];
  anwendenPixelRatio();
  oberflaeche.setzeFpsZusatz(STUFEN_NAME[qualitätsStufe] + (einstellungen.qualitaet === "auto" ? " (auto)" : ""));
}
function automatischeQualitaet(zeit, fps) {
  const dt = (zeit - fpsMessStart) / 1000;
  fpsMessStart = zeit;
  if (einstellungen.qualitaet !== "auto" || autoAus || !(zustand === "laeuft" || zustand === "netz") || eingefroren) {
    unter40Seit = 0; ueber55Seit = 0; return;
  }
  if (autoPruefung && zeit > autoPruefung.bis) {
    // hat das Absenken mindestens 12 % gebracht? sonst zurück und Ruhe geben
    // Claude 23.12.: erst noch eine Stufe tiefer versuchen – bei Pixelverhältnis 1 bringt EINE Stufe oft unter 12 %, die Automatik gab dann sofort auf
    if (fps < autoPruefung.fpsVorher * 1.12) {
      if (qualitätsStufe < 3 && fps < 40) { autoPruefung.bis = zeit + 5000; autoObergrenze = qualitätsStufe + 1; setzeStufe(qualitätsStufe + 1); return; }
      setzeStufe(autoPruefung.stufeVorher); autoAus = true;
    }
    autoPruefung = null; unter40Seit = 0; ueber55Seit = 0;
    return;
  }
  if (autoPruefung) return;
  if (fps > 0 && fps < 40) {
    unter40Seit += dt; ueber55Seit = 0;
    if (unter40Seit > 3 && qualitätsStufe < 3) {
      unter40Seit = 0;
      autoPruefung = { bis: zeit + 5000, fpsVorher: fps, stufeVorher: qualitätsStufe };
      autoObergrenze = qualitätsStufe + 1;
      setzeStufe(qualitätsStufe + 1);
    }
  } else if (fps > 55) {
    ueber55Seit += dt; unter40Seit = 0;
    if (ueber55Seit > 25 && qualitätsStufe > Math.max(autoBeste, autoObergrenze)) { ueber55Seit = 0; setzeStufe(qualitätsStufe - 1); }
  } else { unter40Seit = 0; ueber55Seit = 0; }
}
/** Einstellung „Grafik“ anwenden (auto = Startstufe + Automatik). */
function setzeQualitaetsWahl(wahl) {
  einstellungen.qualitaet = ["auto", "niedrig", "mittel", "hoch", "ultra", "extrem"].includes(wahl) ? wahl : "auto";
  speichereEinstellungen(einstellungen);
  autoAus = false; autoPruefung = null; autoObergrenze = -9; unter40Seit = 0; ueber55Seit = 0;
  setzeStufe(einstellungen.qualitaet === "extrem" ? -2 : einstellungen.qualitaet === "ultra" ? -1 : einstellungen.qualitaet === "hoch" ? 0 : einstellungen.qualitaet === "mittel" ? 1
    : einstellungen.qualitaet === "niedrig" ? 3 : startStufe);
  const k = document.getElementById("schalter-qualitaet");
  if (k) k.textContent = { auto: "Automatisch", niedrig: "Niedrig", mittel: "Mittel", hoch: "Hoch", ultra: "Sehr hoch", extrem: "Extrem" }[einstellungen.qualitaet];
}
document.getElementById("schalter-qualitaet")?.addEventListener("click", () => {
  const reihe = ["auto", "niedrig", "mittel", "hoch", "ultra", "extrem"];
  setzeQualitaetsWahl(reihe[(reihe.indexOf(einstellungen.qualitaet) + 1) % reihe.length]);
});

// ------------------------------------------------------------------
function pruefeGroesse() {
  kamera.aspect = window.innerWidth / window.innerHeight;
  kamera.updateProjectionMatrix();
  anwendenPixelRatio();
}
window.addEventListener("resize", pruefeGroesse);
pruefeGroesse();

// Startansicht aufbauen: Drache IM Höhlenmaul. Die Kamera steht schräg
// vorn (hinter dem Drachen wäre Fels), Blick auf den Drachen im Maul.
kern.positioniereSpielerAmStart();
{
  const dir = new THREE.Vector3();
  spieler.gruppe.getWorldDirection(dir);
  const rechts = new THREE.Vector3(dir.z, 0, -dir.x);
  kamera.position.copy(spieler.gruppe.position)
    .addScaledVector(dir, 20).addScaledVector(rechts, 16);
  kamera.position.y += 9;
  const boden = Math.max(welt.hohen.hill(kamera.position.x, kamera.position.z), 0) + 2.5;
  if (kamera.position.y < boden) kamera.position.y = boden;
  kamera.lookAt(spieler.gruppe.position.x, spieler.gruppe.position.y + 2,
    spieler.gruppe.position.z);
}
oberflaeche.zeigeBildschirm("start");
// Handy/Tablet: eine Stufe niedriger starten (weniger Detailbäume, Partikel, Pixel)
if (matchMedia("(pointer: coarse)").matches) { startStufe = 1; autoBeste = 0; }
setzeQualitaetsWahl(einstellungen.qualitaet);
/** Einstellung „Tageszeit“ (nur Licht und Farben, tageszeit.js). */
function setzeTageszeitWahl(wahl) {
  einstellungen.tageszeit = TAGESZEITEN[wahl] ? wahl : "abend"; setzeTageszeit(einstellungen.tageszeit); speichereEinstellungen(einstellungen);
  const k = document.getElementById("schalter-tageszeit"); if (k) k.textContent = TAGESZEITEN[einstellungen.tageszeit].name;
}
document.getElementById("schalter-tageszeit")?.addEventListener("click", () => { const r = Object.keys(TAGESZEITEN); setzeTageszeitWahl(r[(r.indexOf(einstellungen.tageszeit) + 1) % r.length]); });
setzeTageszeitWahl(einstellungen.tageszeit);
// Bildraten-Anzeige (Alex 12.12.)
const schalterFps = document.getElementById("schalter-fps");
function setzeFps(an) {
  einstellungen.fps = !!an;
  speichereEinstellungen(einstellungen);
  oberflaeche.setzeFpsAnzeige(einstellungen.fps || new URLSearchParams(location.search).get("fps") === "1");
  if (schalterFps) { schalterFps.setAttribute("aria-checked", String(!!an)); schalterFps.textContent = an ? "An" : "Aus"; }
}
setzeFps(einstellungen.fps);
schalterFps?.addEventListener("click", () => setzeFps(!einstellungen.fps));

// ------------------------------------------------------------------
// Tornado-Ruf (Claude 13.12., Alex: „Den Tornado-Ruf finde ich eine gute Idee“): Knopf in der Tornado-Anzeige, Taste T,
// Gamepad X. Die KI-Gefährten fliegen dann zur Quelle und kreisen; der Tornado entsteht auch ohne den Rufer, mit ihm
// schneller. Im Mehrspieler entscheidet der Server (Abstand zwischen zwei Rufen: 40 s je Team).
function rufeTornado() {
  if (zustand === "netz") { try { netz.sende({ t: "tornadoRuf" }); } catch { /* Verbindung weg */ } return; }
  if (zustand !== "laeuft" || !spieler) return;
  kern.rufeTornado(spieler.id);
}
oberflaeche.setzeTornadoRufCb(rufeTornado);
// Hinweise fürs eigene Team: Ruf angenommen / die Gefährten sammeln sich von selbst (je höchstens alle 30 s)
let _tornadoVor = { ruf: 0, kreiser: 0 }, _tornadoHinweisBis = 0;
function tornadoHinweise(d) {
  if (!d) { _tornadoVor = { ruf: 0, kreiser: 0 }; return; }
  const name = spielerArt === "wasser" ? "Wassertornado" : "Feuertornado";
  const jetzt = performance.now();
  if (d.ruf > 0 && !(_tornadoVor.ruf > 0)) {
    oberflaeche.zeigeHinweis(`${name} gerufen!`);
    _tornadoHinweisBis = jetzt + 30000;
  } else if (d.kraft === null && d.kreiser > 0 && !(_tornadoVor.kreiser > 0) && !(d.ruf > 0) && d.kreiser < d.noetig && jetzt > _tornadoHinweisBis) {
    oberflaeche.zeigeHinweis(`Dein Team sammelt sich zum ${name}!`);
    _tornadoHinweisBis = jetzt + 30000;
  }
  _tornadoVor = { ruf: d.ruf || 0, kreiser: d.kreiser || 0 };
}

// ------------------------------------------------------------------
// Zurück-Taste des Handys (Alex 12.12.): wirkt wie die Pause-Taste – einmal = Pause, noch einmal = weiter.
// Die Runde verlässt man NUR über die Knöpfe („Hauptmenü“ / „Runde verlassen“), nie über die Zurück-Taste.
const _sichtbar = (id) => { const e = document.getElementById(id); return !!e && !e.hidden; };
installiereZurueckTaste({
  istHauptmenue: () => zustand === "start" && oberflaeche.startSeite() === "menue" &&
    !["einstellungen-bildschirm", "anleitung-bildschirm", "mehrspieler-bildschirm", "raum-bildschirm"].some(_sichtbar),
  zurueck: () => {
    // Unterseiten (auch aus der Pause heraus geöffnet): eine Ebene zurück
    if (_sichtbar("einstellungen-bildschirm")) return schliesseEinstellungen();
    if (_sichtbar("anleitung-bildschirm")) return document.getElementById("anleitung-zurueck").click();
    if (_sichtbar("raum-bildschirm")) return;                       // den Raum verlässt man nur über „Raum verlassen“
    if (_sichtbar("mehrspieler-bildschirm")) return document.getElementById("ms-zurueck").click();
    // im Spiel: Pause an/aus (Mehrspieler: das Menü über dem weiterlaufenden Spiel auf/zu)
    if (zustand === "netz") return zeigeNetzMenue(!netzMenueOffen);
    if (zustand === "laeuft") return setzeZustand("pause");
    if (zustand === "pause") { setzeHauptmenueKnopf(false); return setzeZustand("laeuft"); }
    if (zustand === "ende") return;                                 // Rundenende: nur über die Knöpfe weiter
    if (zustand === "start" && oberflaeche.startSeite() === "einzel") return oberflaeche.zeigeStartSeite("menue");
  },
});

// ------------------------------------------------------------------
// Claude 12.12.: Vollbild, Bildschirm wach halten, Radar
installiereVollbild([document.getElementById("schalter-vollbild"), document.getElementById("pause-vollbild")]);
const wachhalter = erzeugeWachhalter();
const radar = erzeugeRadar(document.getElementById("radar"));
const schalterRadar = document.getElementById("schalter-radar");
function setzeRadar(an) {
  einstellungen.radar = !!an;
  speichereEinstellungen(einstellungen);
  if (schalterRadar) { schalterRadar.setAttribute("aria-checked", String(!!an)); schalterRadar.textContent = an ? "An" : "Aus"; }
}
setzeRadar(einstellungen.radar);
schalterRadar?.addEventListener("click", () => setzeRadar(!einstellungen.radar));
/** Alle ~100 ms: wach halten, solange gespielt oder im Raum gewartet wird; Radar zeichnen. */
const _radarPunkte = [];
setInterval(() => {
  const imSpiel = zustand === "laeuft" || zustand === "netz";
  wachhalter.setze(imSpiel || mehrspielerMenue.hatRaum());
  const zeigen = imSpiel && einstellungen.radar && !!spieler && !document.body.classList.contains("ms-menue") && !netzMenueOffen;
  radar.zeige(zeigen);
  if (!zeigen) return;
  const p = spieler.gruppe.position, fz = spieler.letztesErgebnis;
  const yaw = spieler.phase === "nest" || spieler.phase === "geparkt" ? spieler.nestYaw : (fz ? fz.yaw : spieler.gruppe.rotation.y);
  const r = kern.istNetz() ? kern.holeRundeNetz() : modus.holeRunde();
  _radarPunkte.length = 0;
  _radarPunkte.push({ art: "stadt", x: stadt.markt.x, z: stadt.markt.z });
  const hohl = hoehlenSys.hoehlen[spielerArt];
  if (hohl) _radarPunkte.push({ art: "nest", team: spielerArt, x: hohl.ausgang.x, z: hohl.ausgang.z });
  const q = spielerArt === "wasser" ? welt.hohen.see : quellenSys.lavaspaltePos;
  if (q) _radarPunkte.push({ art: "quelle", team: spielerArt, x: q.x, z: q.z });
  const kz = katapultSys.info();
  if (spielerArt === "feuer" && r.modus !== "ei") {
    const bereit = kern.istNetz() ? !!(kern.holeKatapultNetz() || {}).b : kz.bereit;
    _radarPunkte.push({ art: "katapult", x: kz.x, z: kz.z, bereit });
  }
  for (const f of (kern.istNetz() ? ((kern.holeKatapultNetz() || {}).f || []) : (kz.fb || []))) {
    if (f && f.n) _radarPunkte.push({ art: "einschlag", x: f.n[0], z: f.n[2] });
  }
  if (r.modus === "ei" && r.laeuft) { const e = eiSys.info(); _radarPunkte.push({ art: "ei", x: e.pos[0], z: e.pos[2] }); }
  for (const t of tornadoSys.tornados()) _radarPunkte.push({ art: "tornado", team: t.art, x: t.x, z: t.z });
  for (const d of verwaltung.drachen) {
    if (d === spieler || !d.lebt || !d.gruppe.visible || d.team !== spieler.team) continue;
    _radarPunkte.push({ art: "freund", team: d.team, x: d.gruppe.position.x, z: d.gruppe.position.z });
  }
  radar.zeichne({ pos: p, yaw, punkte: _radarPunkte, zeit: performance.now() / 1000 });
}, 100);
requestAnimationFrame(schleife);
// Ladebildschirm erst ausblenden, wenn Shader übersetzt und Texturen hochgeladen sind (kein Nachladen im Flug)
beendeLaden({ renderer, szene, kamera });

// Debug-Zugriff für Tests: ?debug=1 macht Szene/Kamera/Renderer verfügbar
if (new URLSearchParams(location.search).has("debug")) {
  window.__d = { vulkanregie, get tornadoSys() { return tornadoSys; }, wiese: () => wiese, wetter: () => wetter, nachbild, flugspuren, stadtleben: () => stadtleben, braende: () => braende, setzeTageszeit, katapultSys, szene, kamera, renderer, welt, stadt, hoehlenSys, verwaltung, kampf, ki,
    partikel, strahlen, feuerSys, lichter, brennen, quellenSys, modus, tornadoSys, eiSys,
    dracheInfo: () => spieler.flug.info() };
}

// Prüfhaken für die Mehrspieler-Tests (pi-tests/51): aktueller Zustand der
// NETZ-Welt (verwaltung/stadt/brennen zeigen nach "los" auf den Netz-Kern).
// Claude 12.12.: Prüf-Schnittstellen nur beim lokalen Testen oder mit ?debug=1 (online waren sie für jeden offen)
const TEST_ZUGANG = istLokal() || new URLSearchParams(location.search).has("debug");
const msTest = {
  istAktiv: () => netzAktiv,
  zustand: () => zustand,
  letzteDaten: () => letzteDaten,
  eigeneId: () => netzLos ? netzLos.dracheId : null,
  team: () => netzLos ? netzLos.team : null,
  haeuser: () => (typeof brennen !== "undefined" && brennen ? brennen.haeuserDaten().map(h => h.id) : []),
  haeuserBrennend: () => (typeof brennen !== "undefined" && brennen
    ? brennen.haeuserDaten().filter(h => h.zustand === "brennt").map(h => h.id) : []),
  drachePos: (serverId) => {
    const d = verwaltung.drachen.find(x => x.steuerung === "fern" && x.spielerId === "netz" + serverId);
    return d ? d.gruppe.position.toArray() : null;
  },
  eigenePos: () => spieler ? spieler.gruppe.position.toArray() : null,
  eigeneG: () => {
    if (!letzteDaten) return null;
    const e = letzteDaten.drachen.find(d => d.i === netzLos.dracheId);
    return e ? e.g : null;
  },
  abheben: () => { kern.setzeNestTipp(true); kern.setzeAbhebenGemeldet(true); netz.sende({ t: "abheben" }); },
  gesendet: () => netzSendeZaehler,
  setzeSchub: (v) => steuerung.setzeSchub(v),
  setzeLage: (o) => { lageUeberschreibung = o; },
  // ---- Etappe 6b3: Tornado/Feuerball/Katapult im Netz-Modus prüfen
  netzTornados: () => (letzteDaten && letzteDaten.tornados) || [],
  clientTornados: () => tornadoSys.tornados().map(t => ({ art: t.art, x: t.x, z: t.z, kraft: t.kraft })),
  feuerbaelle: () => katapultSys ? katapultSys.netzFeuerballAnzahl() : 0,
  netzKatapult: () => (letzteDaten && letzteDaten.katapult) || null,
  sendeTest: (o) => netz.sende(o),
};
if (TEST_ZUGANG) window.__msTest = msTest;

// ------------------------------------------------------------------
// Prüfschnittstelle
let eingefroren = false;   // Testhilfe: Simulation anhalten (für stabile Bilder)
installiereSpielTest({
  einfrieren: (an) => { eingefroren = !!an; },
  // Reine Simulationsschritte ohne Kamera/Zeichnen (Messhilfe für Tests)
  schritt: (n = 1) => {
    for (let i = 0; i < n; i++) simulationsschritt(SIM_DT); darstellungsschritt();
  },
  zustand: () => zustand,
  dracheInfo: () => spieler.flug.info(),
  stadtInfo: () => stadt.zustandsUebersicht(),
  eingabeUeberschreiben: (obj) => steuerung.setzeUeberschreibung(obj),
  vorspulen: (sekunden) => {
    const schritte = Math.round(sekunden * SIM_HZ);
    for (let i = 0; i < schritte; i++) simulationsschritt(SIM_DT); darstellungsschritt();
    // Kamera hinter den Drachen setzen (wie im Spielbetrieb) und einmal zeichnen
    const fz = spieler.flug.info();
    const dir = new THREE.Vector3();
    spieler.gruppe.getWorldDirection(dir); // +Z = Blickrichtung des Modells
    kamera.position.copy(spieler.gruppe.position).addScaledVector(dir, -27);
    kamera.position.y += 7.5;
    const boden = Math.max(welt.hohen.hill(kamera.position.x, kamera.position.z), 0) + 2.2;
    if (kamera.position.y < boden) kamera.position.y = boden;
    kamera.lookAt(spieler.gruppe.position.x, spieler.gruppe.position.y + 5, spieler.gruppe.position.z);
    zeichneAktuell();
    // Kurze Render-Sperre, damit dieser Blick nicht sofort vom Loop überschrieben wird
    renderSperreBis = performance.now() + 1500;
  },
  szeneInfo: () => ({
    dreiecke: renderer.info.render.triangles,
    drawCalls: renderer.info.render.calls,
  }),
  einstellungenSetzen: (obj) => {
    if (obj) {
      if (typeof obj.flugzeug === "boolean") setzeFlugzeug(obj.flugzeug);
      if (typeof obj.zielhilfe === "boolean") setzeZielhilfe(obj.zielhilfe);
    }
    return { ...einstellungen };
  },
  fluegelPose: (name) => spieler.modell.setzePose(name),
  fluegelInfo: () => spieler.modell.gelenkInfo(),
  // Neigung der Kamera gegen den Horizont (Grad, Rollwinkel der Kamera)
  kameraNeigung: () => {
    kamera.updateMatrixWorld(true);
    const e = kamera.matrixWorld.elements;   // e[1]=rechts.y, e[5]=hoch.y
    return +(Math.atan2(e[1], e[5]) * 57.29578).toFixed(1);
  },
  fluegelspitzen: () => spieler.modell.fluegelspitzen(),
  schwanz: () => spieler.modell.schwanzInfo(),
  zeit: () => kern.zeit(),   // Simulationsuhr (s, feste Schritte)
  // ---- Etappe 2: Strahlen/Spucken
  spielerArt: (art) => {
    if (art === undefined) return spielerArt;
    return kern.setzeSpielerArt(art);
  },
  strahl: () => {
    const s = strahlen.vorrat(spieler.id);
    return {
      art: spielerArt,
      aktiv: kern.strahlQuellen.some(q => q.spieler && q.aktiv),
      tank: +s.tank.toFixed(3),
      glut: +s.glut.toFixed(3),
      partikel: {
        wasser: partikel.wasser.anzahl(),
        feuer: partikel.feuer.anzahl(),
        dampf: partikel.dampf.anzahl(),
      },
    };
  },
  setzeDrache: (o) => {
    spieler.flug.setze(o || {});
    // Drache sofort auf die neue Position ziehen (Kamera folgt im Loop)
    const fz = spieler.flug.info();
    spieler.gruppe.position.fromArray(fz.pos);
    spieler.gruppe.rotation.set(0, -fz.kurs * Math.PI / 180, 0);
  },
  see: () => ({
    mitte: [welt.hohen.see.x, welt.hohen.see.z],
    radius: welt.hohen.see.radius,
    hoehe: 0,
  }),
  testfeuer: (pos, staerke) => feuerSys.erzeugeFeuer(pos, staerke === undefined ? 1 : staerke),
  testfeuerInfo: (id) => feuerSys.info(id),
  // Testhilfe: Tank/Glut direkt setzen (Etappe 4: Vorrat des Spielerdrachen)
  setzeTank: (v) => strahlen.setzeVorrat(spieler.id, { tank: v }),
  setzeGlut: (v) => strahlen.setzeVorrat(spieler.id, { glut: v }),
  treffer: () => strahlen.treffer(),
  maulOffen: () => +spieler.modell.maulOffen().toFixed(3),
  // Maulposition/-Richtung in Weltkoordinaten (Testhilfe für Strahl-Ziele)
  maul: () => {
    const md = maulDaten(spieler);
    return {
      pos: md.pos.toArray().map(v => +v.toFixed(2)),
      richtung: md.richtung.toArray().map(v => +v.toFixed(3)),
    };
  },
  kameraTest: (name) => {
    // Feste Testansichten um den Drachen (Debug-Hilfe für Sichtprüfungen)
    const p = spieler.gruppe.position;
    const yaw = spieler.gruppe.rotation.y;
    const vor = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const rechts = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (name === "seite") {
      kamera.position.copy(p).addScaledVector(rechts, 26); kamera.position.y += 1;
    } else if (name === "hinten") {
      kamera.position.copy(p).addScaledVector(vor, -16); kamera.position.y += 6;
    } else if (name === "vorne") {
      kamera.position.copy(p).addScaledVector(vor, 22); kamera.position.y += 6;
    } else if (name === "oben") {
      kamera.position.copy(p).add(new THREE.Vector3(0, 30, 6));
    } else return false;
    kamera.lookAt(p.x, p.y, p.z);
    zeichneAktuell();
    renderSperreBis = performance.now() + 1500;
    return true;
  },
  vorschauFeuerdrache: (opts) => {
    if (!vorschauDrache) {
      vorschauDrache = verwaltung.hinzu({ art: "feuer", steuerung: "ki" });
      vorschauDrache.gruppe.scale.setScalar(1.1);
      vorschauDrache.unverwundbar = true;   // Testobjekt: kein Kampfschaden
      vorschauDrache.modell.gruppe.traverse(o => { if (o.isMesh) o.castShadow = false; });
    }
    vorschauDrache.modell.setzeSichtbar(true);
    vorschauSpucken = !!(opts && opts.spucken);
    vorschauDrache.eingabe.spucken = vorschauSpucken;
    if (zustand === "start") setzeZustand("laeuft");
  },
  // ---- Etappe 3a: Drachenverwaltung / Kampf / Höhlen / Zielhilfe
  drachen: () => verwaltung.uebersicht(kern.zeit()),
  fuegeDracheHinzu: (o) => {
    const d = verwaltung.hinzu({
      art: (o && o.art) || "feuer",
      steuerung: "ki",
      pos: o && o.pos, kurs: o && o.kurs,
      eingabe: (o && o.eingabe) || null,
    });
    return d.id;
  },
  setzeDrachenEingabe: (id, eingabe) => {
    const d = verwaltung.finde(id);
    if (d && eingabe) d.eingabe = { ...d.eingabe, ...eingabe };
  },
  setzeDrachePos: (id, o) => {
    const d = verwaltung.finde(id);
    if (!d) return false;
    d.flug.setze(o || {});
    const fz = d.flug.info();
    d.gruppe.position.fromArray(fz.pos);
    d.gruppe.rotation.set(0, -fz.kurs * Math.PI / 180, 0);
    return true;
  },
  setzeGesundheit: (id, wert) => {
    const d = verwaltung.finde(id);
    if (!d) return false;
    d.gesundheit = Math.max(0, Math.min(100, wert));
    // Externe Gesundheitssenkung zählt wie ein Treffer (5-s-Erholungsverzögerung)
    if (d.gesundheit < 100) d.letzterTrefferZeit = kern.zeit();
    return true;
  },
  hoehlen: () => hoehlenSys.info(),
  abschuesse: () => kampf.abschuesse(),
  zielpunkt: () => zielhilfe.holeZielpunkt(),
  spielerId: () => verwaltung.spielerId(),
  // ---- Etappe 5a: Nest-Phase
  abheben: () => {
    if (spieler.phase === "geparkt") return verwaltung.abhebenHier(spieler, kern.zeit());
    return verwaltung.abheben(spieler, kern.zeit());
  },
  nestInfo: () => verwaltung.nestInfo(),
  pauseUmschalten: pausiereOderWeiter,
  // ---- Etappe 5a: Katapult
  katapult: () => katapultSys.info(),
  setzeKatapult: (o) => katapultSys.setze(o || {}),
  katapultFeuern: (x, z) => katapultSys.feueren(x, z),
  // ---- Etappe 5b: Tornado
  tornados: () => tornadoSys.tornados(),
  tornadoLadung: () => tornadoSys.ladung(),
  erzeugeTornado: (art, ort) => tornadoSys.erzeuge(art, 1, ort),
  setzeTornadoKraft: (art, k) => tornadoSys.setzeKraft(art, k),
  tornadoStorer: (art) => tornadoSys.storer(art),
  zeigeTornadoTest: (daten, eigen) => oberflaeche.zeigeTornado(daten, eigen),   // Prüfung der Anzeige „1 von 2 dabei“
  tornadoStand: () => tornadoSys.kreisStand(),
  dracheKreist: (id) => tornadoSys.kreist(id),
  // Etappe 5d: Tornado-Statistik seit Rundenbeginn
  tornadoStatistik: () => tornadoSys.statistik(),
  wertung: () => modus.wertung(),
  // Kampfrückmeldung (HUD-Regler: Treffer-Markierung, roter Rand, Wackeln)
  kampfFeedback: () => kampf.feedback(),
  tonMessung: () => ton.messung(), tonAufnahme: (s) => ton.aufnahme(s),
  meldeTest: (text) => kampf.melde(text),   // Prüfung: Abschuss-Meldung anzeigen (Lage im Hochformat)
  // Kampf-HUD sofort rechnen (für Tests/Bilder, auch im eingefrorenen Zustand)
  kampfHudJetzt: () => aktualisiereKampfHud(),
  // ---- Etappe 3b: KI-Drachen
  kiHinzu: (o) => ki.neu({
    art: (o && o.art) || "feuer",
    schwierigkeit: (o && o.schwierigkeit) || "normal",
    pos: o && o.pos, kurs: o && o.kurs,
  }),
  kiEntfernen: (id) => ki.entferne(id),
  kiAlleEntfernen: () => ki.alleEntfernen(),
  kiZustand: (id) => ki.zustand(id),
  // Etappe 5c: Schubhebel der KI
  kiSchub: () => ki.kiSchub(),
  kiSchubStatistik: () => ki.kiSchubStatistik(),
  kiSchubStatistikReset: () => ki.schubStatistikReset(),
  kiPause: (an) => ki.pausiere(an),
  kiStarteEinzelspieler: (o) => ki.starteEinzelspieler(o || {}),
  kiVorrat: (id) => ki.vorrat(id),
  kiDebug: (id) => ki.debug(id),
  kiSetzeVorrat: (id, o) => ki.setzeVorrat(id, o),
  // Bodenabstand JEDES Drachen (für Absturz-Prüfungen der KI)
  bodenAbstaende: () => verwaltung.drachen.map(d => ({
    id: d.id,
    bodenAbstand: +(d.gruppe.position.y - Math.max(welt.hohen.hill(d.gruppe.position.x, d.gruppe.position.z), 0)).toFixed(2),
  })),
  // ---- Etappe 3c: Flugmanöver
  setzeAusdauer: (v) => spieler.flug.setzeAusdauer(v),
  // ---- Etappe 4: Häuser brennen/löschen, Quellen, Runden
  stadtInfo: () => stadt.zustandsUebersicht(),
  haeuser: () => brennen.haeuserDaten(),
  entzuende: (id, staerke) => {
    const haus = stadt.haeuser.find(h => h.id === id);
    return haus ? brennen.entzuende(haus, staerke === undefined ? 0.5 : staerke) : false;
  },
  loescheHaus: (id) => {
    const haus = stadt.haeuser.find(h => h.id === id);
    return haus ? brennen.loesche(haus) : false;
  },
  setzeHaus: (id, o) => brennen.setzeHaus(id, o),
  vorrat: (id) => strahlen.vorrat(id),
  setzeVorrat: (id, o) => strahlen.setzeVorrat(id, o),
  quellen: () => quellenSys.info(),
  // ---- Etappe 5a: Dampffelder
  dampf: () => dampfSys.info(),
  erzeugeDampf: (x, y, z, staerke) => !!dampfSys.erzeuge(x, y, z, staerke),
  starteRunde: (o) => { const r = starteStadtRunde(o || {}); return modus.holeRunde(); },
  runde: () => modus.holeRunde(),
  rundeDetails: () => modus.details(),
  // Etappe 5e: Teamstand im TDM setzen (Tests)
  setzeAbschuesse: (team, n) => modus.setzeAbschuesse(team, n),
  // Etappe 5f: Goldenes Ei (Prüfschnittstelle)
  ei: () => eiSys.info(),
  setzeEi: (o) => eiSys.setze(o || {}),
  weiterRunde: () => modus.weiterRunde(),
  // Debug-Hilfe (nicht Teil der Abnahme):
  kameraInfo: () => ({
    pos: kamera.position.toArray(),
    drache: spieler.gruppe.position.toArray(),
    rotation: spieler.gruppe.rotation.toArray().slice(0, 3),
  }),
});