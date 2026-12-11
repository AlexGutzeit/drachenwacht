// umgebung.mjs – minimale Browser-Attrappe, damit die Spielmodule in Node laufen (Server rechnet die Welt).
// Es wird nichts gezeichnet: Canvas/Bilder sind Platzhalter, Dateien kommen von der Platte statt aus dem Netz.
import * as modul from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// "three" → die mitgelieferte three.js-Datei des Spiels (wie die importmap in index.html)
const THREE_URL = new URL("../spiel/vendor/three.module.min.js", import.meta.url).href;
if (modul.registerHooks && !process.env.DW_ALTER_LADER) {
  modul.registerHooks({ resolve: (spec, ctx, next) => spec === "three" ? { url: THREE_URL, shortCircuit: true } : next(spec, ctx) });
} else {
  // Node 20 (Mini-PC) kennt registerHooks nicht: Lade-Haken über module.register. Wirkt nur auf
  // Importe NACH diesem Modul – Spielmodule daher per await import() laden (wie sim.mjs).
  const haken = `export async function resolve(spec, ctx, next) {
    return spec === "three" ? { url: ${JSON.stringify(THREE_URL)}, shortCircuit: true } : next(spec, ctx); }`;
  modul.register("data:text/javascript," + encodeURIComponent(haken));
}

const g = globalThis;
g.window = g; g.self = g;
g.navigator ??= { userAgent: "node", maxTouchPoints: 0 };
g.location = { search: process.env.DW_SUCHE || "?leicht=1", href: "file:///" };
g.ProgressEvent ??= class ProgressEvent { constructor(typ, o = {}) { this.type = typ; Object.assign(this, o); } };
g.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);

// 2D-Canvas-Attrappe (Texturen werden nur erzeugt, nie benutzt)
const ctx2d = new Proxy({}, { get: (t, k) => k === "createRadialGradient" || k === "createLinearGradient"
  ? () => ({ addColorStop() {} }) : k === "getImageData" ? () => ({ data: new Uint8ClampedArray(4) })
  // Etappe 6a: partikel.js erzeugt Sprite-Texturen pixelweise mit createImageData
  : k === "createImageData" ? (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
  : k === "measureText" ? () => ({ width: 0 }) : () => {} , set: () => true });
function canvas() { return { width: 1, height: 1, style: {}, getContext: () => ctx2d, addEventListener() {}, toDataURL: () => "" }; }
function bild() {
  const b = { width: 1, height: 1, style: {}, addEventListener(typ, fn) { if (typ === "load") setTimeout(() => fn.call(b, { target: b }), 0); },
    removeEventListener() {} };
  Object.defineProperty(b, "src", { set(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); }, get() { return this._src; } });
  return b;
}
g.document = {
  createElement: (n) => n === "canvas" ? canvas() : n === "img" ? bild() : { style: {}, addEventListener() {}, appendChild() {} },
  createElementNS: (ns, n) => n === "img" ? bild() : canvas(),
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
  body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
};

// fetch für file:-Adressen (three.js FileLoader/GLTFLoader)
const netzFetch = g.fetch;
g.fetch = async (eingabe, opt) => {
  const url = typeof eingabe === "string" ? eingabe : eingabe.url;
  if (url.startsWith("file:")) {
    const daten = await readFile(fileURLToPath(url.split("?")[0]));
    return new Response(daten, { status: 200 });
  }
  return netzFetch(eingabe, opt);
};
