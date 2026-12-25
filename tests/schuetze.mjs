// Claude 25.12.2026 – Abschüsse und Häuser zählen für den wirklichen Schützen, nicht für den nächsten Spuckenden.  DW_SPIEL=<Kopie> node test/schuetze.mjs (Gegenprobe gegen einen anderen Stand)
import path from "node:path"; import { fileURLToPath } from "node:url"; const WURZEL = process.env.DW_SPIEL || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import(path.join(WURZEL, "server/umgebung.mjs")); const THREE = await import("three"), { erzeugeKern } = await import(path.join(WURZEL, "spiel/js/kern.js")); console.warn = () => {};
let ok = 0, schlecht = 0; const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
/** Drei Drachen: Schütze trifft das Ziel, ein zweiter desselben Teams steht näher dran und spuckt daneben. Rückgabe: Kern und beide */
function aufbau(art, seed) {
  const k = erzeugeKern({ szene: new THREE.Scene(), seed }); k.starteRunde({ modus: "stadt", art, dauer: 900 }); k.ki.alleEntfernen(); const gegen = art === "wasser" ? "feuer" : "wasser";
  const mach = (a, name) => { const d = k.verwaltung.hinzu ? k.verwaltung.hinzu({ art: a, team: a, name }) : k.verwaltung.fuegeHinzu({ art: a, team: a, name }); return d; }; return { k, mach, gegen };
}
const halte = (d, p, ziel, spucken) => { const dx = ziel[0] - p[0], dy = ziel[1] - p[1], dz = ziel[2] - p[2], yaw = Math.atan2(dx, dz); d.phase = "flug"; d.lebt = true; d.schutzBis = -1; d.unverwundbar = false; d.gesundheit = Math.max(d.gesundheit, 1); d.gruppe.visible = true; d.flug.setze({ pos: p, kurs: ((-yaw * 180 / Math.PI) % 360 + 360) % 360, tempo: 0, pitch: Math.atan2(dy, Math.hypot(dx, dz)) }); d.gruppe.position.set(...p); d.eingabeFn = () => ({ nicken: 0, kurve: 0, rolle: 0, looping: false, spucken, schub: 0 }); };
export { aufbau, halte, pruefe };
for (const art of ["wasser", "feuer"]) {
  // ---- Abschuss
  { const { k, mach, gegen } = aufbau(art, 5), A = mach(art), B = mach(art), Z = mach(gegen), y = 120; Z.gesundheit = 40; let n = 0; while (Z.lebt && n++ < 60 * 25) { const g = Z.gesundheit; halte(Z, [0, y, 0], [0, y, 50], false); Z.gesundheit = g; halte(A, [0, y, -24], [0, y + 1.2, 0], true); halte(B, [13, y, 0], [60, y, 0], true); k.strahlen.setzeVorrat && k.strahlen.setzeVorrat(A.id, { tank: 1, glut: 1 }); k.schritt(1 / 60); }
    const l = k.kampf.abschuesse(), s = l.length && l[l.length - 1].schuetze; pruefe(`${art}: Abschuss zählt für den Treffenden (24 m weg), nicht für den Näheren (13 m), der danebenspuckt`, !!s && s.id === A.id, JSON.stringify([s && s.id, "A", A.id, "B", B.id, "nach s", (n / 60).toFixed(1)])); }
  // ---- Haus anzünden bzw. löschen
  { const { k, mach } = aufbau(art, 5), A = mach(art), B = mach(art), h = k.stadt.haeuser.find(x => x.brennbar && Math.hypot(x.position.x, x.position.z) > 40), m = [h.position.x, h.position.y + h.hoehe * 0.5, h.position.z]; if (art === "wasser") k.brennen.setzeHaus(h.id, { zustand: "brennt", feuer: 0.4 });
    for (const x of k.stadt.haeuser) if (x !== h && x.brennbar && Math.hypot(x.position.x - m[0], x.position.z - m[2]) < 60) k.brennen.setzeHaus(x.id, { naesse: 1 });
    let n = 0; const fertig = () => art === "wasser" ? h.zustand === "heil" : h.zustand === "brennt"; while (!fertig() && n++ < 60 * 25) { halte(A, [m[0], m[1] + 16, m[2] - 24], m, true); halte(B, [m[0] + 9, m[1] + 18, m[2]], [m[0] + 9, m[1] + 18, m[2] + 90], true); k.schritt(1 / 60); } for (let i = 0; i < 5; i++) k.schritt(1 / 60);
    const w = k.modus.wertung(), feld = art === "wasser" ? "geloescht" : "entzuendet", von = (d) => { const z = (w.zeilen || w.drachen || w).find ? (w.zeilen || w.drachen || w).find(q => q.id === d.id) : null; return z ? z[feld] : undefined; }; pruefe(`${art}: Haus zählt für den Treffenden, nicht für den Näheren`, von(A) === 1 && !von(B), JSON.stringify([von(A), von(B), h.zustand, (n / 60).toFixed(1)])); }
}
// ---- übergesprungenes Feuer
{ const { k, mach } = aufbau("feuer", 5), A = mach("feuer"), h = k.stadt.haeuser.find(x => x.brennbar); k.brennen.entzuende(h, 1, A.id); pruefe("Haus merkt sich, wer es angezündet hat (für überspringendes Feuer)", h.zuender === A.id, String(h.zuender)); }
console.log(`\n${ok} OK, ${schlecht} FAIL`); process.exit(schlecht ? 1 : 0);
