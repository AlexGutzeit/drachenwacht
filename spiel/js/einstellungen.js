// einstellungen.js – Spieleinstellungen mit localStorage-Persistenz.
// Alle Speicherzugriffe sind in try/catch: ohne Speicher (privater Modus,
// blockierte localStorage-Zugriffe) läuft das Spiel mit Standardwerten weiter.
// Später können hier weitere Einstellungen dazu (Ton, Grafikqualität,
// Empfindlichkeit) – einfach Standard und Lesart erweitern.

const SCHLUESSEL = "drachenwacht.einstellungen";

const STANDARD = {
  flugzeug: false,   // Höhensteuerung wie Flugzeug (Knüppel ziehen = steigen)
  zielhilfe: true,   // dezente Markierung, wo der eigene Strahl auftrifft
  schubhebel: true,  // Schubhebel rechts statt Boost-Knopf, Schweben möglich (Alex 08.12.: „genau so lassen“ → Standard)
  qualitaet: "auto", // Grafik: auto | niedrig | mittel | hoch | ultra (Claude 12.12.) | extrem (22.12., nur von Hand)
  tageszeit: "abend", // Licht und Wetter: tag | abend | morgen | nacht | gewitter (tageszeit.js, Claude 22./23.12.)
  fps: false,        // Bildrate oben links anzeigen (Alex 12.12.)
  ansicht: "hinten", // Kamera: hinten (Verfolger) | augen (Ego-Perspektive, Alex 25.12.)
  hoerner: false,    // Ego-Ansicht: die eigenen Hörner links und rechts im Bild (Alex 25.12.)
  radar: true,       // Rundbild mit Stadt/Nest/Quelle/Gefährten oben rechts
};

function leseRoh() {
  try {
    const roh = localStorage.getItem(SCHLUESSEL);
    return roh ? JSON.parse(roh) : null;
  } catch { return null; }
}

function schreibeRoh(werte) {
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(werte)); } catch { /* egal */ }
}

export function ladeEinstellungen() {
  const e = { ...STANDARD };
  const roh = leseRoh();
  if (roh && typeof roh === "object") {
    for (const k of Object.keys(STANDARD)) {
      if (typeof roh[k] === typeof STANDARD[k]) e[k] = roh[k];
    }
  }
  return e;
}

export function speichereEinstellungen(einstellungen) {
  const werte = {};
  for (const k of Object.keys(STANDARD)) werte[k] = einstellungen[k];
  schreibeRoh(werte);
}

export function einstellungenStandard() { return { ...STANDARD }; }