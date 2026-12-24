// vulkanregie.js – der Vulkan als Erzähler der Runde (Alex 23.12.2026: „Könnte man den spektakulär einsetzen? … wenn die Stadt unter einen
// bestimmten %-Wert rutscht?“). NUR Bild und Ton: kein Schaden, keine Wirkung auf KI oder Regeln, im Mehrspieler rechnet jeder für sich.
//   Stadt fällt unter 50 %  → Sturmglocke, Ausbruch            Stadt fällt unter 25 % → noch gewaltiger
//   Wasser holt sie zurück  → der Vulkan verstummt, Regenbogen Feuer gewinnt → Riesenausbruch · Wasser gewinnt → Regenbogen, Glocken
//   sonst: nur eine dünne Rauchfahne; in den anderen Modi grollt er alle paar Minuten.
import { LICHT } from "./tageszeit.js";

export function erzeugeVulkanregie({ baeche, ton, komfort = () => false }) {
  let scharf50 = true, scharf25 = true, tief = false, pause = 0, zeit = 0, naechster = 150, bogenBis = -1, wackeln = 0, wackelnBis = -1, endeGezeigt = false, letztAnzahl = 0;
  const ausbruch = (staerke, glocke) => { baeche().loeseAusbruchAus(staerke); pause = 45; wackelnBis = zeit + 7 + 4 * staerke; wackeln = 0.30 * staerke; ton()?.vulkan?.(staerke, glocke); };
  const bogen = (sek) => { bogenBis = zeit + sek; };
  function aktualisiere(dt, { laeuft, modus, prozent }) {
    zeit += dt; pause -= dt; baeche().setzeZufall(false);
    if (laeuft) {
      endeGezeigt = false;
      if (!modus || modus === "stadt") {
        if (prozent < 50 && scharf50 && pause <= 0) { scharf50 = false; tief = true; ausbruch(1.0, true); }
        else if (prozent < 25 && scharf25 && pause <= 0) { scharf25 = false; ausbruch(1.35, true); }
        else if (tief && prozent >= 55) { tief = false; baeche().beruhige(); bogen(40); ton()?.glocken?.(); }
        if (prozent >= 55) scharf50 = true; if (prozent >= 35) scharf25 = true;
      } else if (zeit > naechster && pause <= 0) { naechster = zeit + 200 + 90 * Math.abs(Math.sin(zeit * 1.7)); ausbruch(0.8, false); }
    }
    const v = baeche().info().ausbruch.staerke, ziel = Math.min(1.3, v * (baeche().info().ausbruch.wucht || 1)); LICHT.uVulkan.value += (ziel - LICHT.uVulkan.value) * Math.min(1, dt * 1.2);
    LICHT.uAsche.value += ((v > 0.1 ? 1 : 0) - LICHT.uAsche.value) * Math.min(1, dt * (v > 0.1 ? 0.25 : 0.035));                    // Asche rieselt noch lange nach
    LICHT.uBogen.value += ((zeit < bogenBis ? 1 : 0) - LICHT.uBogen.value) * Math.min(1, dt * 0.35);
  }
  return { aktualisiere,
    /** Rundenende: art = "feuer" | "wasser" (Sieger) */
    ende(sieger) { if (endeGezeigt) return; endeGezeigt = true; if (sieger === "feuer") { pause = 0; ausbruch(1.6, false); } else if (sieger === "wasser") { baeche().beruhige(); bogen(60); ton()?.glocken?.(); } },
    neueRunde() { wackelnBis = -1; try { baeche().beruhige(); } catch { /* Welt im Umbau */ } scharf50 = scharf25 = true; tief = false; pause = 0; bogenBis = -1; naechster = zeit + 150; endeGezeigt = false; },
    /** Beben der Kamera 0…0,5 */
    beben: () => { if (zeit > wackelnBis || komfort()) return 0; const r = Math.min(1, (wackelnBis - zeit) / 5); return wackeln * r * (0.75 + 0.25 * Math.sin(zeit * 2.1)); },
    probe: { ausbruch, bogen } };
}
