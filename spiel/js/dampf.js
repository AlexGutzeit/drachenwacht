// dampf.js – Etappe 5a: Dampffelder (Gegenstück zum Flammenschaden).
// Wo Wasser auf ein brennendes Haus/Feuer trifft, entsteht hier ein
// Dampffeld (Ort, Stärke). Feuerdrachen darin: ~5 Gesundheit/s und
// Glutverlust ~0,1/s (Skalierung über die Stärke). Das Feld klingt in
// ~DAMPF_LEBEN s ab; neuer Wassertreff verstärkt/verlängert es.
// Die sichtbaren Dampfwolken macht feuer.js (Löschsäule) – die Felder
// hier sind die unsichtbare Wirkzone dazu.

const DAMPF_RADIUS = 7;        // m Reichweite (Auftrag: ~6–8)
const DAMPF_LEBEN = 3;         // s bis der Dampf verfällt
// Claude 14.12. (Alex: „Was ist, wenn Wasserstrahl und Feuerstrahl aufeinander treffen? Bisschen Wasserdampf? Nachteil
// von Feuerdrachen“ und „Feuer- trifft Wassertornado: extremer Wasserdampf“): zwei weitere Dampfquellen.
export const STRAHL_DAMPF_STAERKE = 0.15;   // je getroffenem Flammenteilchen (Strahl gegen Strahl) …
export const STRAHL_DAMPF_MAX = 0.12;       // … höchstens so stark: ~0,6 Gesundheit/s in der Mitte – „bisschen“ Dampf.
// Gemessen 14.12. (Team-Death-Match, KI gegen KI, 24 Runden je Stufe, Dampf „leise“): ohne 38–40 % Wasser-Siege,
// 0,20 → 62 %, 0,40 → 79 %. 0,12 soll den Luftkampf etwa in die Mitte bringen (kleiner Nachteil für Feuer).
export const STRAHL_DAMPF_RADIUS = 12;       // m: Strahlen reichen 40–50 m; bei 7 m stünde der Feuerdrache fast nie im Dampf
export const TORNADO_DAMPF_STAERKE = 0.8;   // Tornado gegen Tornado: fast voller Dampf (~4 Gesundheit/s), großes Feld
// Alex 14.12. abends („Was ist an dem Wasser- oder Lavasee? Da kann auch Wasser auf Lava treffen → Dampf“):
// Wasserstrahl auf das Lavafeld. Der Dampf steigt auf – das Feld sitzt LAVA_DAMPF_HOEHE über der Lava und reicht
// LAVA_DAMPF_RADIUS weit, also bis zu den Feuerdrachen, die dort in ~12–14 m Höhe tanken, heilen und kreisen.
export const LAVA_DAMPF_STAERKE = 0.25;     // je Wassertreffer auf die Lava …
export const LAVA_DAMPF_MAX = 0.5;          // … höchstens so stark (~2,5 Gesundheit/s in der Mitte)
export const LAVA_DAMPF_RADIUS = 10;        // m
export const LAVA_DAMPF_HOEHE = 5;          // m über der Lava

export function erzeugeDampfSystem() {
  const felder = [];           // {x, y, z, r, staerke, zeit}

  /** Dampffeld erzeugen/verstärken (Wasser trifft Feuer).
   *  opt.max: höchstens bis zu dieser Stärke verstärken (ein schon stärkeres Feld bleibt, wie es ist)
   *  opt.radius: eigener Radius (Tornado gegen Tornado) · opt.bewegt: das Feld wandert mit (Mittelpunkt nachführen)
   *  opt.leise: schadet, gilt für die KI aber NICHT als „getroffen“ (Strahl gegen Strahl). Gemessen 14.12.: Ohne das
   *  wich die Feuer-KI im Luftkampf pausenlos aus (Rollen/Loopings bei jedem „Treffer“) und verlor im Team-Death-Match
   *  79–92 % der Runden – selbst bei einem Zehntel der Dampfstärke. Der Schaden war nie das Problem. */
  function erzeuge(x, y, z, staerke = 0.6, opt = null) {
    const max = opt && opt.max !== undefined ? opt.max : 1;
    const radius = opt && opt.radius ? opt.radius : DAMPF_RADIUS;
    // Die drei Arten bleiben GETRENNT (Haus-Dampf · leiser Strahl-Dampf · wandernder Tornado-Dampf). Gemessen 14.12.:
    // Als Haus-Dampf in ein schon vorhandenes Strahl-Feld (12 m, schwach, woanders zentriert) einfloss statt ein eigenes
    // starkes Feld am Haus zu bilden, fiel Wasser im Stadtmodus von 48 % auf rund 33 % Siege (180 Runden) – der Dampf
    // am brennenden Haus hält die Feuerdrachen dort auf Abstand.
    const art = opt && opt.bewegt ? "bewegt" : opt && opt.leise ? "leise" : "fest";
    for (const f of felder) {
      if (f.art !== art) continue;
      const d = Math.hypot(f.x - x, f.y - y, f.z - z);
      if (d < f.r) {
        f.staerke = Math.min(Math.max(f.staerke, max), f.staerke + staerke * 0.5);
        f.zeit = DAMPF_LEBEN;
        if (f.bewegt) { f.x = x; f.y = y; f.z = z; f.r = Math.max(f.r, radius); }
        return f;
      }
    }
    const f = { x, y, z, r: radius, staerke: Math.min(1, max, staerke), zeit: DAMPF_LEBEN, art, bewegt: art === "bewegt",
      leise: art === "leise" };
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
  /** Wie wirkungAn, dazu ob NUR „leiser“ Dampf wirkt (dann kein „getroffen“ für die KI). */
  function wirkung(pos) {
    let best = 0, laut = false;
    for (const f of felder) {
      const d = Math.hypot(f.x - pos.x, f.y - pos.y, f.z - pos.z);
      if (d >= f.r) continue;
      const w = f.staerke * (1 - 0.5 * (d / f.r));
      if (w > best) best = w;
      if (!f.leise) laut = true;
    }
    return { staerke: best, leise: best > 0 && !laut };
  }

  function info() {
    return felder.map(f => ({
      pos: [+f.x.toFixed(1), +f.y.toFixed(1), +f.z.toFixed(1)],
      staerke: +f.staerke.toFixed(2),
      zeit: +f.zeit.toFixed(2),
      radius: +f.r.toFixed(1),
    }));
  }

  function reset() { felder.length = 0; }

  return { erzeuge, aktualisiere, wirkungAn, wirkung, info, reset,
    konstanten: { DAMPF_RADIUS, DAMPF_LEBEN } };
}