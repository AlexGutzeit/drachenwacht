// zufall.js – Reproduzierbarer Zufallsgenerator (mulberry32) mit Startwert.
// Standard-Startwert fest; ?seed=123 in der URL macht die Welt reproduzierbar.

export function liesSeed(standard = 20240601) {
  const werte = new URLSearchParams(location.search);
  const s = werte.get("seed");
  const n = s === null ? standard : parseInt(s, 10);
  return Number.isFinite(n) ? n : standard;
}

export function erzeugeZufall(startwert) {
  let zustand = startwert >>> 0;
  function naechste() {
    // mulberry32
    zustand |= 0; zustand = (zustand + 0x6D2B79F5) | 0;
    let t = Math.imul(zustand ^ (zustand >>> 15), 1 | zustand);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return {
    naechste,                                  // [0,1)
    zwischen: (a, b) => a + (b - a) * naechste(),
    ganz: (a, b) => Math.floor(a + (b - a + 1) * naechste()),
    wahr: (wahrscheinlichkeit) => naechste() < wahrscheinlichkeit,
  };
}