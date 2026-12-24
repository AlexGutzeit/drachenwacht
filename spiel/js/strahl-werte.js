// strahl-werte.js – gemeinsame Werte BEIDER Strahlen (Alex 10.12.: „exakt gleich breit … auch mit gespiegelter
// Flugbahn“). Alles, was wirkt – Streuung, Tempo, Reichweite, Abkühlen –, ist für Wasser und Feuer gleich; nur die
// Flugbahn ist gespiegelt: Wasser sinkt leicht, Feuer steigt genauso leicht. strahlen.js (Partikel), zielhilfe.js
// (Zielring) und ki.js (Zielen der KI) lesen diese Werte, damit nichts auseinanderläuft.
// Vorher (bis 10.12.): Feuer gleichmäßiger Kegel bis 6,6° (Fläche ~4× Wasser), gerade, 52 m/s; Wasser schmaler
// Kern + Fächer, Bogen mit 20 m/s², 38 m/s – Feuer traf viel leichter (Luftkampf 2–3 : 1 trotz 55 % Schaden).

export const STRAHL_TEMPO_BASIS = 48;        // m/s ab Maul
export const STRAHL_TEMPO_PRO_TEMPO = 0.4;   // + Anteil des Drachentempos (dazu erbt der Strahl die Drachengeschwindigkeit)
export const STRAHL_LEBEN_MIN = 0.7;         // s – Reichweite ~40–50 m
export const STRAHL_LEBEN_MAX = 0.9;
export const STRAHL_LUFT = 0.3;              // Bremsen in der Luft (1/s)
// m/s² nach unten: Wasser sinkt, Feuer steigt gleich stark (auf 45 m ~1 m Abweichung)
// Claude 23.12.2026 (Alex: „Im Zweifel beides gerade?“): beide gerade. Gespiegelt war NICHT gleichwertig – mit steigendem Feuer gewann Wasser im Team-Kampf 42 %,
// mit vertauschten Flugbahnen 64 % (100 Runden, gleiche Startwerte).
export const STRAHL_SCHWERKRAFT = { wasser: 0, feuer: 0 };
// Streuung: 55 % im engen Kern, der Rest fächert auf (meist nah am Kern)
export const STRAHL_KERN_ANTEIL = 0.55;
export const STRAHL_KERN_WINKEL = 0.03;      // rad (~1,7°)
export const STRAHL_FAECHER_WINKEL = 0.11;   // rad zusätzlich (bis ~8°)
// Wirkung: Kern mehr, Rand weniger (Mittel 1); fern schwächer: am Ende der Lebenszeit noch 40 %
export const STRAHL_KERN_WIRKUNG = 1.25;
export const STRAHL_RAND_WIRKUNG = 0.7;
export const STRAHL_ABKUEHLEN = 0.6;
export const STRAHL_AUSGLEICH = 1.25;        // gleicht das Abkühlen aus (auf ~15 m wie früher)

export function strahlTempo(drachenTempo) { return STRAHL_TEMPO_BASIS + drachenTempo * STRAHL_TEMPO_PRO_TEMPO; }

/** Zufällige Streuung eines Partikels: { kern, winkel } (winkel = Abweichung von der Achse in rad). */
export function strahlStreuung() {
  const kern = Math.random() < STRAHL_KERN_ANTEIL;
  const winkel = kern ? Math.random() * STRAHL_KERN_WINKEL
    : STRAHL_KERN_WINKEL + Math.pow(Math.random(), 1.6) * STRAHL_FAECHER_WINKEL;
  return { kern, winkel };
}

/** Wirkungsabfall mit dem Alter (0 = frisch … 1 = Ende). */
export function strahlAbkuehlen(alterAnteil) { return 1 - STRAHL_ABKUEHLEN * alterAnteil; }

/** Schräglage des Tornados (Alex 24.12.2026: „Zieht nicht normalerweise oben der Trichter voraus und zieht den unteren Bereich hinterher?“): Die Wolke eilt voraus, der Boden bremst.
 *  Versatz der Achse in Zugrichtung in Höhe h (0 Boden … 1 Spitze), in Bodenradien – am Boden schräg, oben fast senkrecht. Gilt für Bild (tornadobild.js achse), Schaden, Sog und Strahltreffer. */
export const tornadoNeigung = (h) => 2.0 * (1 - Math.pow(1 - Math.min(1, Math.max(0, h)), 2.2));
