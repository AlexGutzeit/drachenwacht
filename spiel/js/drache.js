// drache.js – Drachenmodell aus glTF („Dragon Flying Cycle“ von RedCoreTimber, CC BY 4.0, siehe modelle/drache/license.txt)
// Wasserdrache = Original (türkis/weiß), Feuerdrache = dasselbe Modell, Textur rot-orange/cremegelb umgefärbt.
// Die Flugschleife (ein Flügelschlag in 2,5 s) läuft per AnimationMixer; Gleiten, Maul, Hals und Schwanz-Ruder
// werden pro Bild über das Skelett dazugemischt.
//
// Schnittstelle (unverändert gegenüber dem prozeduralen Vorgänger):
//   erzeugeDrache({art}) → { gruppe, aktualisiere(dt, z), setzeSichtbar, setzePose, gelenkInfo,
//                            fluegelspitzen, schwanzInfo, maulAnker, maulOffen(), art }
// Konvention: Kopf zeigt +Z, linker Flügel = +X (aus Sicht des Drachen), oben = +Y.

import * as THREE from "three";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
import { clone as klonSkelett } from "../vendor/addons/utils/SkeletonUtils.js";
import { bekleideHaut, baueMaulschein } from "./drachenhaut.js";   // Schuppen, Durchlicht, nass/rußig (Claude 23.12., nur Zeichnung)

const MASSSTAB = 6;               // Modell ~2,15 m lang → ~13 m
const CLIP_HZ = 1 / 2.5;          // ein Flügelschlag pro Clip-Durchlauf
const GLEIT_ZEIT = 0.54;          // Anteil der Schleife: Flügel ausgebreitet, waagrecht
const POSE_ZEIT = { abschlag: 0.5, aufschlag: 0.1, gleiten: GLEIT_ZEIT };
const KOPF_VORZEICHEN = -1;       // Kopfgelenk: lokale Z-Achse zeigt zur Seite (+X) → negativ = Schnauze hoch
const HALS_HEBEN = 0.9;           // rad, auf die Halsglieder verteilt (Kopf schaut nach vorn statt nach unten)

// ---------------------------------------------------------------- Vorlage einmal laden
const vorlage = await new GLTFLoader().loadAsync(new URL("../modelle/drache/scene.gltf", import.meta.url).href);
const clipFlug = vorlage.animations[0];
const animiert = new Set(clipFlug.tracks.map(t => t.name.split(".")[0]));
const texturen = {};

function texturFuer(art, original) {
  if (art !== "feuer") return original;
  if (texturen.feuer) return texturen.feuer;
  // Umfärben: Türkis → Rot-Orange, Weiß/Grau → warmes Cremegelb, Dunkles bleibt dunkel (leicht warm)
  const bild = original.image;
  const c = document.createElement("canvas");
  c.width = bild.width; c.height = bild.height;
  const g = c.getContext("2d");
  g.drawImage(bild, 0, 0);
  const daten = g.getImageData(0, 0, c.width, c.height);
  const p = daten.data;
  const farbe = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  for (let i = 0; i < p.length; i += 4) {
    farbe.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255);
    farbe.getHSL(hsl);
    if (hsl.s > 0.18) {
      // Schuppen/Flügelknochen: türkis (h≈0,48) → rot-orange (h≈0,03), etwas satter
      farbe.setHSL(0.03 + (hsl.h - 0.48) * 0.25, Math.min(1, hsl.s * 1.15), hsl.l * 0.92);
    } else {
      // Bauch/Flughaut: neutral → warmes Creme
      farbe.setHSL(0.11, 0.45 * Math.min(1, hsl.l * 1.2), hsl.l * 0.97);
    }
    p[i] = farbe.r * 255; p[i + 1] = farbe.g * 255; p[i + 2] = farbe.b * 255;
  }
  g.putImageData(daten, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = original.flipY; t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = original.wrapS; t.wrapT = original.wrapT; t.anisotropy = 4;
  texturen.feuer = t;
  return t;
}

/** Zeichen-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (three zieht je Objekt eine Kennung). */
function nurZeichnung(fn) { const alt = Math.random; let z = 4711; Math.random = () => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return z / 4294967296; }; try { return fn(); } finally { Math.random = alt; } }

// ---------------------------------------------------------------- Drache erzeugen
export function erzeugeDrache({ art = "wasser" } = {}) {
  const feuer = art === "feuer";
  const gruppe = new THREE.Group();          // Fluglage (setzt drachen.js)
  const inhalt = new THREE.Group();          // Auf und Ab im Flügeltakt
  gruppe.add(inhalt);

  const modell = klonSkelett(vorlage.scene);
  modell.scale.setScalar(MASSSTAB);
  modell.position.y = -0.4 * MASSSTAB;       // Hüfte in den Ursprung
  inhalt.add(modell);

  const knochen = {};
  const materialien = [], haut = { nass: 0, russ: 0, regler: [] };
  modell.traverse(o => {
    if (o.isBone) knochen[o.name.replace(/_\d+$/, "")] = o;
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = true;
      const m = o.material.clone();
      m.map = texturFuer(art, m.map);
      m.metalness = 0.05;
      m.roughness = 0.62;
      m.side = THREE.DoubleSide;
      if (feuer) { m.emissive = new THREE.Color(0xff5a1a); m.emissiveIntensity = 0.12; }
      haut.regler.push(bekleideHaut(m, art));
      o.material = m;
      materialien.push(m);
    }
  });
  const K = n => knochen[n];
  const ruhe = new Map();
  for (const b of Object.values(knochen)) ruhe.set(b, b.quaternion.clone());

  // ---- Animation: Flugschleife + Standbild zum Gleiten
  const mixer = new THREE.AnimationMixer(modell);
  const aktFlug = mixer.clipAction(clipFlug);
  const aktGleit = mixer.clipAction(clipFlug.clone());
  aktFlug.play();
  aktGleit.play(); aktGleit.timeScale = 0; aktGleit.time = GLEIT_ZEIT * clipFlug.duration;
  aktGleit.setEffectiveWeight(0);
  // Drachen nicht im Gleichtakt: Startphase je Drache verschieden
  aktFlug.time = Math.random() * clipFlug.duration;

  // ---- Maul-Anker am Kopf (Spitze der Schnauze, +Z zeigt aus dem Maul)
  modell.updateMatrixWorld(true);
  const kopf = K("head1"), maulSchein = nurZeichnung(() => baueMaulschein(art));
  const maulAnker = new THREE.Object3D();
  kopf.add(maulAnker);
  {
    // Anker an der Schnauzenspitze; +Z zeigt in Schnauzenrichtung (vom Kopfgelenk zur Spitze),
    // damit der Strahl immer dorthin geht, wohin der Kopf schaut.
    const spitzeWelt = modell.localToWorld(new THREE.Vector3(0, 0.55, 0.99));
    const spitzeLokal = kopf.worldToLocal(spitzeWelt.clone());
    maulAnker.position.copy(spitzeLokal);
    const schnauze = spitzeLokal.clone().normalize();
    maulAnker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), schnauze);
    if (maulSchein) { maulAnker.add(maulSchein); maulAnker.updateMatrixWorld(true); const g = maulAnker.getWorldScale(new THREE.Vector3()).x || 1; maulSchein.userData.g = 1 / g; maulSchein.position.set(0, 0, -0.35 / g); }
  }
  const schwanzWurzel = K("tail1"), schwanzSpitze = K("tail8");
  const spitzeL = K("wing5_L"), spitzeR = K("wing5_R");
  const hals = ["neck2", "neck4", "neck6", "neck8"].map(K);
  const schwanz = ["tail2", "tail3", "tail4", "tail5", "tail6", "tail7", "tail8"].map(K);
  const kiefer = K("lower_jew1");

  // ---- Zustand
  let zeit = 0, flügelHz = 1, gleitAnteil = 0, maulWert = 0, poseFix = null;
  let prevYaw = 0, prevPitch = 0, gierRateGef = 0, nickRateGef = 0, letzterGier = 0, letzterNick = 0;
  const seg = schwanz.map(() => ({ seit: 0, seitV: 0, hoch: 0, hochV: 0 }));
  const _q = new THREE.Quaternion();
  const ACHSE_Y = new THREE.Vector3(0, 1, 0), ACHSE_Z = new THREE.Vector3(0, 0, 1);
  const _dir = new THREE.Vector3(), _gq = new THREE.Quaternion();

  // Zusatzdrehung um eine LOKALE Achse eines Knochens (auf die Animation obendrauf).
  // Nicht animierte Knochen erst auf die Ruhelage zurück, sonst summiert sich die Drehung Bild für Bild.
  const zurückgesetzt = new Set();
  function dreheLokal(b, achse, winkel) {
    if (!animiert.has(b.name) && !zurückgesetzt.has(b)) { b.quaternion.copy(ruhe.get(b)); zurückgesetzt.add(b); }
    if (winkel) b.quaternion.multiply(_q.setFromAxisAngle(achse, winkel));
  }

  function setzePose(name) {
    poseFix = name || null;
    if (poseFix) {
      aktFlug.time = POSE_ZEIT[poseFix] * clipFlug.duration;
      gleitAnteil = poseFix === "gleiten" ? 1 : 0;
      aktualisiere(0, { tempo: 25, pitch: 0 });
    }
  }

  /** @param z { tempo, nicken, boost, steigt, pitch, yaw, rolleRichtung, spucken } */
  function aktualisiere(dt, z) {
    zeit += dt;
    zurückgesetzt.clear();
    const pitch = z.pitch || 0;
    // Schweben: nie gleiten, kräftig schlagen (Schubhebel-Steuerung)
    const gleite = poseFix ? poseFix === "gleiten" : (!z.schwebt && !z.boost && !z.steigt && pitch < -0.045);
    gleitAnteil += ((gleite ? 1 : 0) - gleitAnteil) * Math.min(1, dt * (poseFix ? 8 : 2.2));

    // Schlagfrequenz eines großen Tiers: Reiseflug ~0,85–1,2 Hz, Boost/Steigen ~1,6 Hz
    const zielHz = z.schwebt ? 1.9 : z.boost || z.steigt ? 1.6 : 0.85 + 0.35 * THREE.MathUtils.clamp(((z.tempo || 25) - 15) / 30, 0, 1);
    flügelHz += (zielHz - flügelHz) * Math.min(1, dt * 2);
    aktFlug.timeScale = poseFix ? 0 : flügelHz / CLIP_HZ * (1 - gleitAnteil * 0.85);
    aktFlug.setEffectiveWeight(1 - gleitAnteil);
    aktGleit.setEffectiveWeight(gleitAnteil);
    mixer.update(dt);

    // Körper hebt sich beim Abschlag leicht
    const phase = (aktFlug.time / clipFlug.duration) * Math.PI * 2;
    inhalt.position.y = (1 - gleitAnteil) * 0.18 * Math.sin(phase - 2.2);
    inhalt.rotation.z = gleitAnteil > 0.05 ? Math.sin(zeit * 11) * 0.006 * gleitAnteil : 0;

    // ---- Maul und Hals: beim Spucken Maul auf, Kopf leicht nach vorn-unten; Hals folgt dem Nicken
    maulWert += ((z.spucken ? 1 : 0) - maulWert) * Math.min(1, dt * 9);
    dreheLokal(kiefer, ACHSE_Z, maulWert * 0.6);   // positiv = Unterkiefer klappt nach unten auf
    // Die Schwebe-Animation lässt den Kopf ~60° nach unten blicken → Hals anheben, damit der Kopf
    // im Flug nach vorn schaut (beim Spucken minimal tiefer, beim Nicken etwas mit).
    for (let i = 0; i < hals.length; i++) {
      const heben = HALS_HEBEN / hals.length;
      dreheLokal(hals[i], ACHSE_Z, heben + Math.sin(zeit * 2.4 - i * 0.7) * 0.012 + (z.nicken || 0) * 0.05 - maulWert * 0.03);
      dreheLokal(hals[i], ACHSE_Y, Math.sin(zeit * 1.9 - i * 0.9) * 0.015);
    }

    // Kopf stabil halten (wie ein Vogel im Flug): Schnauzenneigung gegenüber dem Körper auf den Sollwert
    // regeln, damit der Strahl nicht mit dem Flügelschlag auf und ab wedelt.
    gruppe.updateMatrixWorld(true);
    maulAnker.getWorldDirection(_dir);
    _dir.applyQuaternion(_gq.copy(gruppe.getWorldQuaternion(_gq)).invert());
    const neigung = Math.asin(THREE.MathUtils.clamp(_dir.y, -1, 1));
    // kopfExtra: beim langsamen Fliegen zielt der Kopf über die Körperneigung hinaus (flug.js)
    const soll = (maulWert > 0.5 ? -0.2 : -0.08) + (z.nicken || 0) * 0.08 + (z.kopfExtra || 0);
    dreheLokal(kopf, ACHSE_Z, KOPF_VORZEICHEN * (soll - neigung) * 0.9);

    // ---- Schwanz als Ruder: folgt Richtungsänderungen, federt zurück, pendelt langsam (tempounabhängig)
    if (dt > 0) {
      const yaw = Number.isFinite(z.yaw) ? z.yaw : prevYaw;
      const dYaw = Math.atan2(Math.sin(yaw - prevYaw), Math.cos(yaw - prevYaw));
      prevYaw = yaw;
      const gierRate = dYaw / dt, nickRate = (pitch - prevPitch) / dt;
      prevPitch = pitch;
      gierRateGef += (gierRate - gierRateGef) * Math.min(1, dt * 2.2);
      nickRateGef += (nickRate - nickRateGef) * Math.min(1, dt * 2.2);
      const gierKick = (gierRateGef - letzterGier) / dt, nickKick = (nickRateGef - letzterNick) / dt;
      letzterGier = gierRateGef; letzterNick = nickRateGef;
      const zielSeit = THREE.MathUtils.clamp(-gierKick * 0.11, -0.3, 0.3) - (z.rolleRichtung || 0) * 0.09;
      const zielHoch = THREE.MathUtils.clamp(nickKick * 0.035, -0.14, 0.14);
      for (let i = 0; i < seg.length; i++) {
        const s = seg[i];
        const steif = 70 - i * 8, dämpf = 2 * Math.sqrt(steif) * 0.3;
        s.seitV += (steif * (zielSeit - s.seit) - dämpf * s.seitV) * dt;
        s.hochV += (steif * (zielHoch - s.hoch) - dämpf * s.hochV) * dt;
        s.seit = THREE.MathUtils.clamp(s.seit + s.seitV * dt, -0.32, 0.32);
        s.hoch = THREE.MathUtils.clamp(s.hoch + s.hochV * dt, -0.25, 0.25);
      }
    }
    const ruhig = z.boost ? 0.7 : 1;
    for (let i = 0; i < schwanz.length; i++) {
      const pendel = Math.sin(zeit * (Math.PI * 2 / 2.6) - i * 0.45) * 0.022 * ruhig;
      const pendelH = Math.sin(zeit * (Math.PI * 2 / 3.1) - i * 0.5 + 1.2) * 0.012 * ruhig;
      dreheLokal(schwanz[i], ACHSE_Y, seg[i].seit + pendel);
      dreheLokal(schwanz[i], ACHSE_Z, seg[i].hoch + pendelH);
    }

    if (feuer) for (const m of materialien) m.emissiveIntensity = 0.05 + 0.03 * Math.sin(zeit * 5);
    if (maulSchein) { maulSchein.visible = maulWert > 0.03; maulSchein.material.opacity = maulWert * (feuer ? 0.85 : 0.45) * (0.85 + 0.15 * Math.sin(zeit * 31)); maulSchein.scale.setScalar((feuer ? 2.6 : 1.9) * (0.7 + 0.3 * maulWert) * (maulSchein.userData.g || 1)); }
  }

  function setzeSichtbar(s) { gruppe.visible = s; }

  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
  function ellbogen(seite) {
    K("arm1_" + seite).getWorldPosition(_a); K("arm3_" + seite).getWorldPosition(_b); K("arm5_" + seite).getWorldPosition(_c);
    const v1 = _b.clone().sub(_a).normalize(), v2 = _c.clone().sub(_b).normalize();
    return Math.acos(THREE.MathUtils.clamp(v1.dot(v2), -1, 1)) * 57.2958;
  }
  function gelenkInfo() {
    gruppe.updateMatrixWorld(true);
    return [{ seite: "links", ellbogenBeugung: +ellbogen("L").toFixed(1) }, { seite: "rechts", ellbogenBeugung: +ellbogen("R").toFixed(1) },
      { phase: +((aktFlug.time / clipFlug.duration) * Math.PI * 2).toFixed(2), gleitAnteil: +gleitAnteil.toFixed(2), poseFix, hz: +flügelHz.toFixed(2),
        maulSpalt: +K("upper_jew2").getWorldPosition(_a).distanceTo(K("lower_jew2").getWorldPosition(_b)).toFixed(2) }];
  }

  // Kollision: Flügelpunkte (Mitte und Spitze je Seite) in der AKTUELLEN Schlagstellung, als Weltversatz zur
  // Gruppenposition (der Flug addiert seine neue Position – so stimmt es auch einen Schritt später)
  const FLUEGEL_KNOCHEN = ["wing2_L", "wing3_L", "wing5_L", "wing2_R", "wing3_R", "wing5_R"].map(K).filter(Boolean);
  const _fpListe = FLUEGEL_KNOCHEN.map(() => new THREE.Vector3());
  function fluegelPunkte() {
    gruppe.updateMatrixWorld(true);
    FLUEGEL_KNOCHEN.forEach((b, i) => b.getWorldPosition(_fpListe[i]).sub(gruppe.position));
    return _fpListe;
  }

  function fluegelspitzen() {
    gruppe.updateMatrixWorld(true);
    const f = b => b.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(2));
    return { links: f(spitzeL), rechts: f(spitzeR) };
  }

  const _sr = new THREE.Vector3(), _st = new THREE.Vector3(), _sd = new THREE.Vector3();
  function schwanzInfo() {
    gruppe.updateMatrixWorld(true);
    schwanzWurzel.getWorldPosition(_sr); schwanzSpitze.getWorldPosition(_st);
    inhalt.worldToLocal(_sr); inhalt.worldToLocal(_st);
    _sd.subVectors(_st, _sr);
    const g = 57.29578;
    return {
      seitGrad: +(Math.atan2(_sd.x, -_sd.z) * g).toFixed(1),
      // Ruhelage zeigt ~39° nach hinten-unten → Neigung relativ zur Ruhe
      hochGrad: +(Math.atan2(_sd.y, Math.hypot(_sd.x, _sd.z)) * g + 39).toFixed(1),
    };
  }

  return { gruppe, aktualisiere, setzeSichtbar, setzePose, gelenkInfo,
    fluegelspitzen, fluegelPunkte, schwanzInfo, maulAnker, maulOffen: () => maulWert, art, haut };
}
