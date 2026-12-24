// laden.js – Ladebildschirm: zeigt den Fortschritt beim Laden der Modelle und blendet erst aus, wenn alle Shader
// übersetzt, alle Texturen hochgeladen und die ersten Bilder gezeichnet sind (kein Nachladen/Ruckeln im Flug).
// Muss in main.js VOR allen Modulen importiert werden, die Modelle laden (sonst fehlen die ersten Dateien in der Zählung).

import * as THREE from "three";

const el = {
  wurzel: document.getElementById("lade-bildschirm"),
  fill: document.getElementById("lade-fill"),
  text: document.getElementById("lade-text"),
};

const NAMEN = [
  [/drache/i, "Drachen werden geweckt"],
  [/natur/i, "Wälder wachsen"],
  [/kenney|haus|palette|variation/i, "Häuser werden gebaut"],
  [/kaykit|gate|tower/i, "Stadtmauer wird hochgezogen"],
];
let anteilDateien = 0;        // 0..1 aus dem LoadingManager
function zeige(anteil, text) {
  if (!el.wurzel) return;
  el.fill.style.width = Math.round(Math.min(1, anteil) * 100) + "%";
  if (text) el.text.textContent = text + " …";
}

THREE.DefaultLoadingManager.onProgress = (url, geladen, gesamt) => {
  anteilDateien = gesamt ? geladen / gesamt : 0;
  const name = NAMEN.find(([re]) => re.test(url));
  // Dateien zählen bis 80 %, der Rest ist Vorbereiten (Shader, Texturen, erste Bilder)
  zeige(anteilDateien * 0.8, name ? name[1] : "Welt wird geladen");
};

const naechstesBild = () => new Promise(r => requestAnimationFrame(r));

/** Nach dem Aufbau der Szene aufrufen (Spielschleife läuft schon). */
export async function beendeLaden({ renderer, szene, kamera, vorab = null }) {
  zeige(0.82, "Landschaft wird vorbereitet");
  await naechstesBild();
  // alle Texturen jetzt hochladen statt beim ersten Anblick
  const texturen = new Set();
  szene.traverse(o => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k in m) { const v = m[k]; if (v && v.isTexture) texturen.add(v); }
  });
  for (const t of texturen) renderer.initTexture(t);
  zeige(0.88, "Farben werden gemischt");
  await naechstesBild();
  // alle Shader übersetzen (auch für gerade unsichtbare Dinge wie Feuer, Dampf, ferne Bäume)
  try {
    if (renderer.compileAsync) await renderer.compileAsync(szene, kamera);
    else renderer.compile(szene, kamera);
  } catch (e) { console.warn("Shader-Vorbereitung:", e); }
  if (vorab) await vorab();
  zeige(0.96, "Gleich geht's los");
  // ein paar echte Bilder zeichnen lassen (Schatten-Shader, Puffer), dann weich ausblenden
  for (let i = 0; i < 6; i++) await naechstesBild();
  zeige(1);
  if (!el.wurzel) return;
  el.wurzel.classList.add("weg");
  setTimeout(() => { el.wurzel.hidden = true; }, 700);
}
