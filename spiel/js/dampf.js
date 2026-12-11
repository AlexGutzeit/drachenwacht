// dampf.js – Etappe 5a: Dampffelder (Gegenstück zum Flammenschaden).
// Wo Wasser auf ein brennendes Haus/Feuer trifft, entsteht hier ein
// Dampffeld (Ort, Stärke). Feuerdrachen darin: ~5 Gesundheit/s und
// Glutverlust ~0,1/s (Skalierung über die Stärke). Das Feld klingt in
// ~DAMPF_LEBEN s ab; neuer Wassertreff verstärkt/verlängert es.
// Die sichtbaren Dampfwolken macht feuer.js (Löschsäule) – die Felder
// hier sind die unsichtbare Wirkzone dazu.

const DAMPF_RADIUS = 7;        // m Reichweite (Auftrag: ~6–8)
const DAMPF_LEBEN = 3;         // s bis der Dampf verfällt

export function erzeugeDampfSystem() {
  const felder = [];           // {x, y, z, r, staerke, zeit}

  /** Dampffeld erzeugen/verstärken (Wasser trifft Feuer). */
  function erzeuge(x, y, z, staerke = 0.6) {
    for (const f of felder) {
      const d = Math.hypot(f.x - x, f.y - y, f.z - z);
      if (d < f.r) {
        f.staerke = Math.min(1, f.staerke + staerke * 0.5);
        f.zeit = DAMPF_LEBEN;
        return f;
      }
    }
    const f = { x, y, z, r: DAMPF_RADIUS, staerke: Math.min(1, staerke), zeit: DAMPF_LEBEN };
    felder.push(f);
    return f;
  }

  function aktualisiere(dt) {
    for (let i = felder.length - 1; i >= 0; i--) {
      felder[i].zeit -= dt;
      if (felder[i].zeit <= 0) felder.splice(i, 1);
    }
  }

  /** Stärkste Dampfwirkung (0..1) an einer Position – für den Schaden. */
  function wirkungAn(pos) {
    let best = 0;
    for (const f of felder) {
      const d = Math.hypot(f.x - pos.x, f.y - pos.y, f.z - pos.z);
      if (d >= f.r) continue;
      const w = f.staerke * (1 - 0.5 * (d / f.r));   // Mitte stärker als Rand
      if (w > best) best = w;
    }
    return best;
  }

  function info() {
    return felder.map(f => ({
      pos: [+f.x.toFixed(1), +f.y.toFixed(1), +f.z.toFixed(1)],
      staerke: +f.staerke.toFixed(2),
      zeit: +f.zeit.toFixed(2),
    }));
  }

  function reset() { felder.length = 0; }

  return { erzeuge, aktualisiere, wirkungAn, info, reset,
    konstanten: { DAMPF_RADIUS, DAMPF_LEBEN } };
}