// haeuser.js – Wohnhäuser aus dem „Fantasy Town Kit“ von Kenney (CC0, modelle/haeuser/LICENSE-kenney.txt).
// Ein Generator setzt die Bauteile (Wände, Fenster, Türen, Giebeldächer, Schornsteine, Banner) im 1×1-Raster zu
// Häusern zusammen: unten Stein, oben Fachwerk (oder ganz Stein), Giebel über die längere Seite.
// Die Farbtextur wird beim Laden auf warme mittelalterliche Töne umgefärbt (Stein grau-beige, Dächer rot/braun/schiefer).
//
// baueHaus({ breite, tiefe, stockwerke, art: "fachwerk"|"stein", zufall }) → { geometrie, hoehe, grundriss }
//   Geometrie in Metern, Ursprung = Mitte unten, Vorderseite (Tür) zeigt nach +Z.
// hausMaterial(dach: "rot"|"braun"|"schiefer") → gemeinsames Material (Textur-Atlas) je Dachfarbe.

import * as THREE from "three";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
import { texturiereBau } from "./landschaft.js";

export const RASTER = 3.0;              // Meter je Bauteil-Zelle
const DACH_STEIL = 0.75;                // Dachhöhe gegenüber dem Original (breite Häuser sonst zu hoch)

const TEILE = ["wall", "wall-wood", "wall-window-stone", "wall-window-shutters", "wall-window-small", "wall-window-glass",
  "wall-door", "wall-doorway-round", "wall-wood-window-glass", "wall-wood-window-shutters", "wall-wood-window-small",
  "wall-wood-detail-cross", "wall-wood-detail-diagonal", "wall-wood-door", "roof-gable", "roof-gable-end",
  "roof-high-gable", "roof-high-gable-end", "chimney", "chimney-top", "pillar-stone", "pillar-wood",
  "banner-red", "banner-green", "overhang", "balcony-wall",
  "wall-window-round", "roof-high-point"];   // Kirche

// ---------------------------------------------------------------- Bauteile laden (einmal)
const lader = new GLTFLoader();
const basis = new URL("../modelle/haeuser/", import.meta.url).href;
const vorlagen = {};
await Promise.all(TEILE.map(async name => {
  const g = await lader.loadAsync(basis + name + ".glb");
  g.scene.updateMatrixWorld(true);
  const teile = [];
  g.scene.traverse(o => {
    if (o.isMesh) {
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(k)) geo.deleteAttribute(k);
      teile.push(geo.index ? geo.toNonIndexed() : geo);
    }
  });
  vorlagen[name] = teile.length === 1 ? teile[0] : mergeGeometries(teile);
}));

// ---------------------------------------------------------------- Farbtextur umfärben
const atlasBild = await new THREE.ImageLoader().loadAsync(basis + "variation-a.png");
const DACH_FARBE = { rot: [0.02, 0.46, 0.8], braun: [0.06, 0.42, 0.66], schiefer: [0.6, 0.1, 0.6] };  // Farbton, Sättigung, Helligkeitsfaktor
const materialien = {};
function umgefaerbt(dach) {
  const c = document.createElement("canvas");
  c.width = atlasBild.width; c.height = atlasBild.height;
  const g = c.getContext("2d");
  g.drawImage(atlasBild, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  const f = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
  const [dh, ds, dl] = DACH_FARBE[dach];
  // Farbfelder der Palette (512², Felder 64×128): Dächer nutzen unten links Blau (steil) und Lila (normal),
  // die Steinwände das blaugraue Feld in der Mitte links → gezielt nach Feld umfärben, Verlauf (Helligkeit) bleibt.
  const W = c.width;
  for (let i = 0; i < p.length; i += 4) {
    const px = (i / 4) % W, py = Math.floor(i / 4 / W);
    f.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255);
    f.getHSL(hsl);
    if (py >= 384 && px < 128) {
      f.setHSL(dh, ds, Math.min(0.85, 0.18 + hsl.l * 0.55 * dl));         // Dachfelder → Dachfarbe
    } else if (py >= 256 && py < 384 && px >= 64 && px < 128) {
      f.setHSL(0.09, 0.14, Math.min(0.85, hsl.l * 0.95));                 // Steinfeld → warmes Grau-Beige
    } else if (py >= 256 && py < 384 && px >= 448) {
      f.setHSL(0.07, 0.35, hsl.l * 0.5);                                  // lila Zierfeld → dunkles Holz
    }
    p[i] = f.r * 255; p[i + 1] = f.g * 255; p[i + 2] = f.b * 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;
  t.magFilter = THREE.NearestFilter;  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export function hausMaterial(dach = "rot") {
  if (!materialien[dach]) {
    materialien[dach] = new THREE.MeshStandardMaterial({ map: umgefaerbt(dach), roughness: 0.85, metalness: 0 });
    texturiereBau(materialien[dach], "haus");   // Claude 19.12.: Dachziegel, Putz, Mauerwerk als Feinstruktur (landschaft.js)
  }
  return materialien[dach];
}

// ---------------------------------------------------------------- Haus zusammensetzen
const SEITE = { px: 0, mx: Math.PI, pz: -Math.PI / 2, mz: Math.PI / 2 };   // Wandplatte liegt an +X der Zelle

export function baueHaus({ breite = 3, tiefe = 2, stockwerke = 2, art = "fachwerk", zufall = Math.random, hohesDach = false } = {}) {
  const teile = [];
  const setze = (name, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) => {
    const g = vorlagen[name].clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    teile.push(g);
  };
  const wahl = liste => liste[Math.floor(zufall() * liste.length) % liste.length];
  const x0 = -(breite - 1) / 2, z0 = -(tiefe - 1) / 2;
  const türZelle = Math.floor(breite / 2);

  // ---- Wände je Stockwerk rundum
  for (let s = 0; s < stockwerke; s++) {
    const holz = art === "fachwerk" && (s > 0 || stockwerke === 1);
    const glatt = holz ? "wall-wood" : "wall";
    const fenster = holz ? ["wall-wood-window-glass", "wall-wood-window-shutters", "wall-wood-window-small", "wall-wood-detail-cross", "wall-wood-detail-diagonal"]
      : ["wall-window-stone", "wall-window-shutters", "wall-window-small", "wall-window-glass", "wall"];
    const wand = (x, z, seite, vorne, i) => {
      let name;
      if (s === 0 && vorne && i === türZelle) name = holz ? "wall-wood-door" : wahl(["wall-door", "wall-doorway-round"]);
      else name = zufall() < 0.7 ? wahl(fenster) : glatt;
      setze(name, x, s, z, SEITE[seite]);
    };
    for (let i = 0; i < breite; i++) {
      wand(x0 + i, z0 + tiefe - 1, "pz", true, i);
      wand(x0 + i, z0, "mz", false, i);
    }
    for (let j = 0; j < tiefe; j++) {
      wand(x0 + breite - 1, z0 + j, "px", false, j);
      wand(x0, z0 + j, "mx", false, j);
    }
    // Eckpfosten verdecken die Stoßfugen
    const pfosten = holz ? "pillar-wood" : "pillar-stone";
    for (const [px, pz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) setze(pfosten, px * breite / 2, s, pz * tiefe / 2, 0, 0.6, 1, 0.6);
  }

  // ---- Giebeldach über die längere Seite (Teile quer auf die Hausbreite gestreckt, Neigung bleibt)
  const firstEntlangX = breite >= tiefe;
  const laenge = firstEntlangX ? breite : tiefe, quer = firstEntlangX ? tiefe : breite;
  const dach = hohesDach ? "roof-high-gable" : "roof-gable", ende = dach + "-end";
  const dachH = (hohesDach ? 1.11 : 0.57) * quer * DACH_STEIL;
  for (let k = 0; k < laenge; k++) {
    const name = k === 0 || k === laenge - 1 ? ende : dach;
    const pos = -(laenge - 1) / 2 + k;
    // Kenney-Giebelteil: First entlang X; „-end“ schließt die Stirnseite – am anderen Ende gedreht
    const drehEnde = k === laenge - 1 && laenge > 1 ? Math.PI : 0;
    if (firstEntlangX) setze(name, pos, stockwerke, 0, drehEnde, 1, quer * DACH_STEIL, quer);
    else setze(name, 0, stockwerke, pos, Math.PI / 2 + drehEnde, 1, quer * DACH_STEIL, quer);
  }
  // ---- Schornstein (durchs Dach) und Schmuck
  if (zufall() < 0.8) {
    const sx = firstEntlangX ? (laenge / 2 - 0.8) * (zufall() < 0.5 ? 1 : -1) : quer * 0.18;
    const sz = firstEntlangX ? quer * 0.18 : (laenge / 2 - 0.8) * (zufall() < 0.5 ? 1 : -1);
    setze("chimney", sx - 0.32, stockwerke - 0.2, sz, 0, 1, 0.55 + dachH * 0.75, 1);
    setze("chimney-top", sx - 0.32, stockwerke + 0.35 + dachH * 0.75, sz);
  }
  if (stockwerke > 1 && zufall() < 0.35) setze(wahl(["banner-red", "banner-green"]), x0 + (zufall() < 0.5 ? 0 : breite - 1), 1, z0 + tiefe - 1 + 0.02, SEITE.pz);
  if (zufall() < 0.5) setze("overhang", x0 + türZelle, 0.05, z0 + tiefe - 1, SEITE.pz);

  const geometrie = mergeGeometries(teile);
  geometrie.scale(RASTER, RASTER, RASTER);
  geometrie.computeBoundingBox();
  return { geometrie, hoehe: (stockwerke + dachH) * RASTER, grundriss: { breite: breite * RASTER, tiefe: tiefe * RASTER } };
}

// ---------------------------------------------------------------- Kirche (Wahrzeichen am Markt)
// Steinernes Schiff (3 × 6 Zellen, 2 hohe Geschosse, Rundbogenfenster) unter einem durchgehenden hohen Giebeldach;
// davor (+Z) ein Turm (2 × 2 Zellen, 5 Geschosse) mit Rundbogenportal, Glockenstube (Rundbogenfenster rundum) und
// spitzer Haube. Ursprung = Mitte des gesamten Grundrisses (8 Zellen lang), Turm/Portal zeigt nach +Z.
export function baueKirche({ zufall = Math.random } = {}) {
  const teile = [];
  const setze = (name, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) => {
    const g = vorlagen[name].clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    teile.push(g);
  };
  const B = 3, T = 6, S = 2;                       // Schiff: Breite, Länge, Geschosse
  const xs = [-1, 0, 1], zs = [-3.5, -2.5, -1.5, -0.5, 0.5, 1.5];   // Zellmitten des Schiffs (Kanten z −4 … 2)
  const tx = [-0.5, 0.5], tz = [2.5, 3.5], TS = 5;  // Turm (Kanten x ±1, z 2 … 4), 5 Geschosse
  // ---- Schiff: Längsseiten unten kleine Fenster im Wechsel, oben Rundbogenfenster; Rückseite mit Rundfenster oben
  for (let st = 0; st < S; st++) {
    zs.forEach((z, i) => {
      const name = st === 1 ? "wall-window-round" : (i % 2 ? "wall-window-small" : "wall");
      setze(i === 2 && st === 0 ? "wall-doorway-round" : name, 1, st, z, SEITE.px);   // Seitenportal rechts
      setze(name, -1, st, z, SEITE.mx);
    });
    xs.forEach((x) => {
      setze(st === 1 && x === 0 ? "wall-window-round" : "wall", x, st, -3.5, SEITE.mz);
      setze("wall", x, st, 1.5, SEITE.pz);           // Stirnseite zum Turm (seitlich sichtbar)
    });
    for (const [px, pz] of [[1.5, 2], [-1.5, 2], [1.5, -4], [-1.5, -4]]) setze("pillar-stone", px, st, pz, 0, 0.6, 1, 0.6);
  }
  // Dach über die Länge (Z): Endstücke schließen die Giebel
  for (let k = 0; k < T; k++) {
    const name = k === 0 || k === T - 1 ? "roof-high-gable-end" : "roof-high-gable";
    const drehEnde = k === T - 1 ? Math.PI : 0;
    setze(name, 0, S, zs[k], Math.PI / 2 + drehEnde, 1, B * DACH_STEIL, B);
  }
  // ---- Turm
  for (let st = 0; st < TS; st++) {
    const glocke = st === TS - 1;
    tx.forEach((x) => {
      const vorn = st === 0 ? (x < 0 ? "wall-doorway-round" : "wall") : glocke ? "wall-window-round" : st % 2 ? "wall-window-small" : "wall";
      setze(st === 0 && x > 0 ? "wall-doorway-round" : vorn, x, st, 3.5, SEITE.pz);
      if (st >= S) setze(glocke ? "wall-window-round" : "wall", x, st, 2.5, SEITE.mz);   // unten ist das Schiff dahinter
    });
    tz.forEach((z) => {
      const name = glocke ? "wall-window-round" : st % 2 ? "wall-window-small" : "wall";
      setze(name, 0.5, st, z, SEITE.px);
      setze(name, -0.5, st, z, SEITE.mx);
    });
    for (const [px, pz] of [[1, 2], [-1, 2], [1, 4], [-1, 4]]) setze("pillar-stone", px, st, pz, 0, 0.7, 1, 0.7);
  }
  setze("roof-high-point", 0, TS, 3, 0, 2.15, 4.5, 2.15);   // spitze Turmhaube
  const geometrie = mergeGeometries(teile);
  geometrie.scale(RASTER, RASTER, RASTER);
  geometrie.computeBoundingBox();
  return { geometrie, hoehe: (TS + 4.5) * RASTER, grundriss: { breite: B * RASTER, tiefe: 8 * RASTER } };
}
