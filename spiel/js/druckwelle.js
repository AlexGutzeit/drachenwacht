// druckwelle.js – Druckwelle beim Zusammenprall von Wasser- und Feuertornado (Claude 25.12.2026, Alex: „… die Drachen, je nach Abstand zur Druckwelle unterschiedlich stark weg gedrückt werden …
// Richtig schön die Druckwelle sehend und den Drache auf der Druckwelle weg gedrückt“). Gemeinsame Rechnung für Spielkern (tornado.js) und Bild (tornadoprall.js): Der Stoß kommt genau dann an,
// wenn die sichtbare Front den Drachen erreicht. Eine Front läuft schnell los und wird langsamer und schwächer, je weiter sie sich verteilt.
export const KNALL_NAEHE = 0.20;          // ab dieser Nähe der Tornados (0 = Ränder berühren sich, 1 = ineinander) knallt es
export const NACHSCHLAG = 0.75;           // Wucht des letzten Schlags, wenn einer der beiden zusammenbricht (Aufprall = 1)
export const WELLE_DAUER = 5.5;           // s: so lange ist sie zu sehen
const ANFANG = 14, WEITE = 185;           // Reichweite des Stoßes (m) = ANFANG + WEITE × Wucht
const WUCHT_WEG = 95, WUCHT_RATE = 1.2, LAUF = 55;      // Front: schießt los (Explosion) und läuft dann mit LAUF m/s aus – bis 25.12. blieb sie nach ~1,5 s stehen, zum Surfen zu kurz
export const REISS_AB = 18;               // m/s: ab diesem Stoß reißt sie einen Griff auseinander (bis rund 130 m, beim letzten Schlag gut 90 m); weiter weg schiebt sie das Paar nur an (Alex: „nur wenn nah genug“)
export const SURF_FANG = 1.6, SURF_NAH = 75;      // so lange (s) und so dicht (m) hinter der Front kann man sich nach dem Treffer noch hineindrehen und mitreiten
export const SURF_ENDE = 4.2;             // s nach dem Knall trägt sie niemanden mehr (dann ist sie auch kaum noch zu sehen)
const STOSS_TEMPO = 95;                   // m/s dicht am Zentrum
const STOSS_ABFALL = 1.5;                 // Abnahme mit der Entfernung (Potenz)
export const STOSS_ZEIT = 1.0;            // s: so lange trägt der Stoß (klingt exponentiell ab, Weg = Tempo × Zeit)
/** Halbmesser der Front nach alt Sekunden */
export const wellenRadius = (alt, wucht) => ANFANG + WUCHT_WEG * wucht * (1 - Math.exp(-alt * WUCHT_RATE)) + LAUF * Math.sqrt(wucht) * alt;
/** Tempo der Front (m/s) */
export const wellenTempo = (alt, wucht) => WUCHT_WEG * WUCHT_RATE * wucht * Math.exp(-alt * WUCHT_RATE) + LAUF * Math.sqrt(wucht);
/** Stoßtempo (m/s) im Abstand d vom Zentrum; 0 außerhalb der Reichweite */
export function stossTempo(d, wucht) { const s = 1 - d / (ANFANG + WEITE * wucht); return s <= 0 ? 0 : STOSS_TEMPO * wucht * Math.pow(Math.min(1, s), STOSS_ABFALL); }
