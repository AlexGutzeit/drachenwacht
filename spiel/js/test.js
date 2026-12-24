// test.js – Prüfschnittstelle für automatische Abnahmetests (window.spielTest).
// Die eigentliche Arbeit macht main.js; hier wird die API-Kapselung bereitgestellt.
export function installiereSpielTest(spiel) {
  const api = {
    zustand: () => spiel.zustand(),
    drache: () => spiel.dracheInfo(),
    stadt: () => spiel.stadtInfo(),
    eingabe: (obj) => spiel.eingabeUeberschreiben(obj),
    vorspulen: (sekunden) => spiel.vorspulen(sekunden),
    schritt: (n) => spiel.schritt(n),
    szene: () => spiel.szeneInfo(),
    vorschauFeuerdrache: (opts) => spiel.vorschauFeuerdrache(opts),
    einstellungen: (obj) => spiel.einstellungenSetzen(obj),
    kameraTest: (name) => spiel.kameraTest(name),
    fluegelPose: (name) => spiel.fluegelPose(name),
    fluegelInfo: () => spiel.fluegelInfo(),
    // Nachbesserung 3 – Prüfschnittstellen:
    kamera: () => ({ rollGrad: spiel.kameraNeigung() }),
    fluegelspitzen: () => spiel.fluegelspitzen(),
    schwanz: () => spiel.schwanz(),
    zeit: () => spiel.zeit(),
    // Etappe 2 – Strahlen/Spucken:
    spielerArt: (art) => spiel.spielerArt(art),
    strahl: () => spiel.strahl(),
    setzeDrache: (o) => spiel.setzeDrache(o),
    see: () => spiel.see(),
    testfeuer: (pos, staerke) => spiel.testfeuer(pos, staerke),
    testfeuerInfo: (id) => spiel.testfeuerInfo(id),
    setzeTank: (v) => spiel.setzeTank(v),
    setzeGlut: (v) => spiel.setzeGlut(v),
    treffer: () => spiel.treffer(),
    maulOffen: () => spiel.maulOffen(),
    maul: () => spiel.maul(),
    // Debug-Hilfe (nicht Teil der Abnahme):
    kameraInfo: () => spiel.kameraInfo(),
    // Bildstabile Sichtprüfungen: Simulation anhalten, bis wieder freigegeben
    einfrieren: (an) => spiel.einfrieren(an),
    // Etappe 3a – Drachenverwaltung/Kampf/Höhlen/Zielhilfe:
    drachen: () => spiel.drachen(),
    fuegeDracheHinzu: (o) => spiel.fuegeDracheHinzu(o),
    setzeDrachenEingabe: (id, eingabe) => spiel.setzeDrachenEingabe(id, eingabe),
    setzeDrachePos: (id, o) => spiel.setzeDrachePos(id, o),
    setzeGesundheit: (id, wert) => spiel.setzeGesundheit(id, wert),
    hoehlen: () => spiel.hoehlen(),
    abschuesse: () => spiel.abschuesse(),
    zielpunkt: () => spiel.zielpunkt(),
    spielerId: () => spiel.spielerId(),
    kampfFeedback: () => spiel.kampfFeedback(),
    tonProtokoll: (an) => spiel.tonProtokoll(an),   // Bild und Ton im Gleichlauf (test/gleichlauf.mjs)
    ton: () => spiel.tonMessung(),   // Prüfung der Geräusche: ausgelöste Einzelgeräusche, Pegel, Schleifen
    tonAufnahme: (sek) => spiel.tonAufnahme(sek),
    melde: (text) => spiel.meldeTest(text),   // Abschuss-Meldung anzeigen (Prüfung der Lage im Hochformat)
    kampfHudJetzt: () => spiel.kampfHudJetzt(),
    // Etappe 3b – KI-Drachen:
    kiHinzu: (o) => spiel.kiHinzu(o),
    kiEntfernen: (id) => spiel.kiEntfernen(id),
    kiAlleEntfernen: () => spiel.kiAlleEntfernen(),
    kiZustand: (id) => spiel.kiZustand(id),
    kiPause: (an) => spiel.kiPause(an),
    kiStarteEinzelspieler: (o) => spiel.kiStarteEinzelspieler(o),
    kiVorrat: (id) => spiel.kiVorrat(id),
    kiDebug: (id) => spiel.kiDebug(id),
    kiSetzeVorrat: (id, o) => spiel.kiSetzeVorrat(id, o),
    // Etappe 5c – KI fliegt mit dem Schubhebel:
    kiSchub: () => spiel.kiSchub(),
    kiSchubStatistik: () => spiel.kiSchubStatistik(),
    kiSchubStatistikReset: () => spiel.kiSchubStatistikReset(),
    bodenAbstaende: () => spiel.bodenAbstaende(),
    // Etappe 3c – Flugmanöver:
    setzeAusdauer: (v) => spiel.setzeAusdauer(v),
    // Etappe 4 – Häuser brennen/löschen, Stadt, Quellen, Runden:
    stadtInfo: () => spiel.stadtInfo(),
    haeuser: () => spiel.haeuser(),
    entzuende: (id, staerke) => spiel.entzuende(id, staerke),
    loescheHaus: (id) => spiel.loescheHaus(id),
    setzeHaus: (id, o) => spiel.setzeHaus(id, o),
    vorrat: (id) => spiel.vorrat(id),
    setzeVorrat: (id, o) => spiel.setzeVorrat(id, o),
    quellen: () => spiel.quellen(),
    // Etappe 5a – Dampffelder:
    dampf: () => spiel.dampf(),
    erzeugeDampf: (x, y, z, staerke) => spiel.erzeugeDampf(x, y, z, staerke),
    // Etappe 5a – Katapult:
    katapult: () => spiel.katapult(),
    // Etappe 5b – Tornado:
    tornados: () => spiel.tornados(),
    tornadoLadung: () => spiel.tornadoLadung(),
    erzeugeTornado: (art, ort) => spiel.erzeugeTornado(art, ort),
    setzeTornadoKraft: (art, k) => spiel.setzeTornadoKraft(art, k),
    tornadoStorer: (art) => spiel.tornadoStorer(art),
    zeigeTornado: (daten, eigen) => spiel.zeigeTornadoTest(daten, eigen),
    tornadoStand: () => spiel.tornadoStand(),
    dracheKreist: (id) => spiel.dracheKreist(id),
    // Etappe 5d – Tornado-Statistik seit Rundenbeginn:
    tornadoStatistik: () => spiel.tornadoStatistik(),
    setzeKatapult: (o) => spiel.setzeKatapult(o),
    katapultFeuern: (x, z) => spiel.katapultFeuern(x, z),
    starteRunde: (o) => spiel.starteRunde(o),
    runde: () => spiel.runde(),
    rundeDetails: () => spiel.rundeDetails(),
    // Etappe 5e – Team-Death-Match:
    setzeAbschuesse: (team, n) => spiel.setzeAbschuesse(team, n),
    // Etappe 5f – Goldenes Ei:
    ei: () => spiel.ei(),
    setzeEi: (o) => spiel.setzeEi(o),
    weiterRunde: () => spiel.weiterRunde(),
    // Etappe 5a – Nest-Phase / Katapult:
    abheben: () => spiel.abheben(),
    nestInfo: () => spiel.nestInfo(),
    wertung: () => spiel.wertung(),
    pauseUmschalten: () => spiel.pauseUmschalten(),
  };
  // Claude 12.12.: nur beim lokalen Testen oder mit ?debug=1 nach außen geben
  if (["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname) || new URLSearchParams(location.search).has("debug")) window.spielTest = api;
  return api;
}