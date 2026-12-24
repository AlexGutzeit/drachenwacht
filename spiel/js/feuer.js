// feuer.js – Testfeuer (Vorstufe für brennende Häuser in Etappe 4).
// erzeugeFeuer(pos, staerke 0..1): lodernde Flammen + Rauch an einem Punkt.
// Wasser, das darauf trifft, senkt die Stärke **prozedural nach der
// getroffenen Wassermenge** (wasserTreffer bekommt eine gewichtete
// menge: zentraler Treffer > Randtropfen), Feuer erhöht sie. Beim
// Löschen steigt eine große Dampfsäule; bei 0 erlischt es (letzter Rauch).
// Licht kommt aus dem Vorrat (lichter.js, Zuordnung macht main.js über
// strahlen.lichtQuellen()).

import * as THREE from "three";

// Flammen-/Rauch-Erzeugerrate je Stärke
const FLAMMEN_RATE = 150;
const RAUCH_RATE = 18;
// Wirkung je WIRKMENGE-Einheit (Partikel tragen menge = Strahlwirkung/s /
// Partikelrate, s. strahlen.js) – nicht je Trefferzahl. Kalibriert auf die
// alte Wirkung: voller Strahl auf ein Feuer ≈ 2 Stärke/s direkt; ein guter
// direkter Überflug senkt ein volles Feuer um ~0,5; der Feuerstrahl
// entfacht in einem Anflug.
const WASSER_WIRKUNG = 6;          // Stärke je Wassermenge (Direkttreffer)
const NAeheWIRKUNG_FAKTOR = 0.9;   // Spray am Rand wirkt schwächer
const NAEHE_WASSER_WIRKUNG = 8;    // Überflug-Wirkung je Wassermenge
const NAEHE_FEUER_WIRKUNG = 21;    // Brandspray je Flammenpartikel-Menge
const FEUER_WIRKUNG = 21;          // Stärke je Flammenmenge (Direkttreffer)

// ---- Etappe 4: Brandherde an Häusern
const HERDEN_FLAMMEN_RATE = 55;    // Flammen je Herd und Sekunde (bei Stärke 1)
const HERDEN_RAUCH_RATE = 16;      // Rauch je Herd und Sekunde
// Leistungsbudget (Auftrag Etappe 4): viele gleichzeitige Brände dürfen
// die Bildrate nicht einbrechen lassen. Je aktiver Flammenpartikel-Pool
// wird die Herden-Rate gedrosselt; Testfeuer bleiben ungedrosselt.
const FLAMMEN_BUDGET_STUFE1 = 900; // active ab hier: Herden 55 % Rate
const FLAMMEN_BUDGET_STUFE2 = 1400; // active ab hier: Herden 25 % Rate

export function erzeugeFeuerSystem({ szene, partikel, hohen }) {
  const liste = [];
  let naechsteId = 1;
  let zeit = 0;
  const tmp = new THREE.Vector3();
  // Rückmeldung an das Haus-Feuersystem (brennen.js): Treffer auf einen
  // Brandherd eines Hauses melden sich hier, nicht als Stärkeänderung.
  let hausBrandCb = null;   // (hausId, art: "wasser"|"feuer", wirkmenge, pos)

  /** Feuer an pos (Array oder Vector3) mit Stärke 0..1; gibt die id zurück. */
  function erzeugeFeuer(pos, staerke = 1) {
    const p = Array.isArray(pos) ? new THREE.Vector3(...pos) : pos.clone();
    // etwas über Grund/Wasser setzen
    const grund = Math.max(hohen.hill(p.x, p.z), 0);
    if (p.y < grund + 0.2) p.y = grund + 0.2;
    const f = {
      id: naechsteId++,
      pos: p,
      staerke: THREE.MathUtils.clamp(staerke, 0, 1),
      brennt: staerke > 0,
      gebunden: false,     // true, solange main das Licht gerade nutzt
      aufwind: 0,
      zuletztTreffer: -10, hausId: null,
    };
    if (!f.brennt) f.letzterRauch = 0;
    liste.push(f);
    return f.id;
  }

  function finde(id) {
    return liste.find(f => f.id === id) || null;
  }

  /** Fester Brandherd eines Hauses (Etappe 4): Flammen/Rauch auf Dach oder
   *  Fenster; die Stärke setzt brennen.js pro Schritt (f.staerke).
   *  Treffer melden sich über hausBrandCb an das Haussystem zurück. */
  function erzeugeBrandHerde(hausId, pos) {
    const f = {
      id: naechsteId++,
      pos: Array.isArray(pos) ? new THREE.Vector3(...pos) : pos.clone(),
      staerke: 0,
      brennt: false,
      gebunden: false,
      aufwind: 0,
      zuletztTreffer: -10,
      hausId,            // != null -> kein Testfeuer, Wirkung geht an das Haus
      fest: true,        // wird nie wie ein erloschenes Testfeuer entfernt
    };
    liste.push(f);
    return f;
  }

  /** Alle Brandherde eines Hauses entfernen. */
  function entferneBrandHerde(hausId) {
    for (let i = liste.length - 1; i >= 0; i--) {
      if (liste[i].hausId === hausId) liste.splice(i, 1);
    }
  }

  /** Wie viel Wasser/Feuer hat einen Brandherd getroffen? Rückmeldung
   *  geht an brennen.js (Wirkmenge wie bei Testfeuern berechnet). */
  function setzeHausBrandCb(cb) { hausBrandCb = cb; }

  /** Wasser-Treffer: senkt die Stärke nach der (gewichteten) Wassermenge,
   *  erzeugt einen Dampfstoß. Gibt true zurück, wenn das Feuer gerade
   *  noch brannte (fürs Treffer-Ereignis). */
  function wasserTreffer(f, menge, pos) {
    if (!f.brennt) return false;
    if (f.hausId !== null) {
      // Brandherd eines Hauses: die Wirkung zählt fürs HAUS (brennen.js,
      // dort einheitlich kalibriert), nicht für die lokale Stärke.
      dampfStoss(f.pos, 0.6 + f.staerke * 0.6);
      if (hausBrandCb) hausBrandCb(f.hausId, "wasser", menge, [f.pos.x, f.pos.y, f.pos.z]);
      return true;
    }
    f.staerke = Math.max(0, f.staerke - WASSER_WIRKUNG * menge);
    dampfStoss(f.pos, 0.6 + f.staerke * 0.6);
    if (f.staerke <= 0) {
      f.brennt = false;
      f.zuletztTreffer = zeit;   // Erlöschen merken -> letzter Rauch darf bleiben
      dampfSaeule(f.pos);
    }
    return true;
  }

  /** Feuer-Treffer: verstärkt das Feuer (gewichtete menge). */
  function feuerTreffer(f, menge) {
    if (f.hausId !== null) {
      if (hausBrandCb) hausBrandCb(f.hausId, "feuer", menge, [f.pos.x, f.pos.y, f.pos.z]);
      return;
    }
    if (!f.brennt) { f.brennt = true; f.staerke = 0.05; }
    f.staerke = Math.min(1, f.staerke + FEUER_WIRKUNG * menge);
  }

  /** Wassernähe-Wirkung: Wasser, das in der Nähe eines Feuers aufs Land
   *  trifft (Spray beim Überflug), löscht teilweise – die Wirkung hängt
   *  von der getroffenen Wassermenge ab (zentral > Rand), nicht von der
   *  Trefferzahl. Rückgabe: wirksam gewordene Feuer. */
  function wasserNaeheWirkung(pos, menge) {
    for (const f of liste) {
      if (!f.brennt) continue;
      const r = 1.3 + f.staerke * 0.8;
      const dx = pos[0] - f.pos.x, dy = pos[1] - f.pos.y, dz = pos[2] - f.pos.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const reichweite = r + 4.0;
      if (d > reichweite) continue;
      const fall = d <= r ? 1 : 1 - (d - r) / 4.0;
      f.staerke = Math.max(0, f.staerke - NAEHE_WASSER_WIRKUNG * NAeheWIRKUNG_FAKTOR * fall * (menge || 0));
      if (Math.random() < 0.3) dampfStoss(f.pos, 0.5);
      if (f.staerke <= 0) {
        f.brennt = false;
        f.zuletztTreffer = zeit;
        dampfSaeule(f.pos);
      }
    }
  }

  /** Feuerstrahl-Brandspray: Feuer, das in der Nähe eines Feuers aufs
   *  Land trifft, entfacht/verstärkt es teilweise. */
  function feuerNaeheWirkung(pos, menge) {
    for (const f of liste) {
      const r = 1.3 + f.staerke * 0.8;
      const dx = pos[0] - f.pos.x, dy = pos[1] - f.pos.y, dz = pos[2] - f.pos.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const reichweite = r + 3.0;
      if (d > reichweite) continue;
      const fall = d <= r ? 1 : 1 - (d - r) / 3.0;
      if (!f.brennt) { f.brennt = true; f.staerke = 0.05; }
      f.staerke = Math.min(1, f.staerke + NAEHE_FEUER_WIRKUNG * 0.6 * fall * (menge || 0));
    }
  }

  function streuung(r) {
    const a = Math.random() * Math.PI * 2;
    const s = r * Math.sqrt(Math.random());
    return new THREE.Vector3(Math.cos(a) * s, 0, Math.sin(a) * s);
  }

  function dampfEinzel(p) {
    partikel.dampf.spawn({
      x: p.x, y: p.y, z: p.z,
      vx: (Math.random() - 0.5) * 1.2, vy: 1.2 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 1.2,
      groesse: 1.2 + Math.random() * 0.9, grow: 2.8, leben: 2 + Math.random() * 1.6,
      r: 0.62, g: 0.64, b: 0.66, r1: 0.8, g1: 0.82, b1: 0.85,
      deckkraft: 0.4, fadeStart: 0.3, ohneKollision: true,
    });
  }

  function dampfStoss(p, staerke) {
    const n = Math.round(2 + staerke * 4);
    for (let i = 0; i < n; i++) dampfEinzel(tmp.copy(p).add(streuung(0.5)));
  }

  /** Große Dampfsäule beim Erlöschen eines Feuers. */
  function dampfSaeule(p) {
    for (let i = 0; i < 16; i++) {
      const off = streuung(0.9);
      partikel.dampf.spawn({
        x: p.x + off.x, y: p.y + Math.random() * 1.2, z: p.z + off.z,
        vx: (Math.random() - 0.5) * 1.2, vy: 3.5 + Math.random() * 3.0, vz: (Math.random() - 0.5) * 1.2,
        groesse: 1.6 + Math.random() * 1.2, grow: 2.8,
        leben: 3.0 + Math.random() * 1.8,
        r: 0.95, g: 0.96, b: 0.98, r1: 0.78, g1: 0.8, b1: 0.84,
        deckkraft: 0.55, fadeStart: 0.3, ohneKollision: true,
      });
    }
  }

  /** Pro Simulationsschritt: Flammen/Rauch erzeugen, abgebrannte Feuer
   *  nach dem letzten Rauch aus der Liste nehmen. */
  function aktualisiere(dt) {
    zeit += dt;
    // Leistungsbudget: viele aktive Flammenpartikel -> Herden drosseln
    const aktiveFeuer = partikel.feuer.anzahl();
    const herdenDrossel = aktiveFeuer > FLAMMEN_BUDGET_STUFE2 ? 0.25
      : aktiveFeuer > FLAMMEN_BUDGET_STUFE1 ? 0.55 : 1;
    for (let i = liste.length - 1; i >= 0; i--) {
      const f = liste[i];
      f.gebunden = false;
      if (f.brennt) {
        const s = f.staerke;
        const p = f.pos;
        const drossel = f.fest ? herdenDrossel : 1;
        // Flammen: additive Partikel, weiß-gelb -> rot (kollidieren nicht,
        // sonst träfe jede Flamme sofort ihre eigene Feuerkugel)
        // Hausflammen zeichnet im Browser braende.js – hier gar nicht erst erzeugen (bis zu 900 unsichtbare Teilchen je Schritt; Löschwasser schlucken sie seit 23.12. nicht mehr)
        let n = f.fest && partikel.brandBild ? 0 : (f.fest ? HERDEN_FLAMMEN_RATE : FLAMMEN_RATE) * s * dt * drossel;
        let ganz = Math.floor(n);
        if (Math.random() < n - ganz) ganz++;
        for (let k = 0; k < ganz; k++) {
          // Flammenzungen (Sprite mit Spitze nach oben, kaum gedreht): unten gelb-weiß, oben rot verlöschend
          const off = streuung(0.5 + s * 0.9);
          const gross = (1.6 + Math.random() * 1.6) * (0.6 + s * 0.8);
          partikel.feuer.spawn({
            x: p.x + off.x, y: p.y + 0.2 + gross * 0.25, z: p.z + off.z,
            vx: (Math.random() - 0.5) * 0.8, vy: 2.6 + Math.random() * 3.2 * (0.6 + s), vz: (Math.random() - 0.5) * 0.8,
            groesse: gross, grow: 0.5,
            leben: 0.45 + Math.random() * 0.45,
            rot: (Math.random() - 0.5) * 0.35, rotV: (Math.random() - 0.5) * 0.5,
            r: 1.0, g: 0.78, b: 0.32, r1: 0.85, g1: 0.18, b1: 0.03,
            deckkraft: 0.75, fadeStart: 0.35, ohneKollision: true,
          });
        }
        // Glut-Schein am Fuß (wenige große, weiche Teilchen → Volumen statt Einzelzungen)
        if (!(f.fest && partikel.brandBild) && Math.random() < dt * 8 * s * drossel) {
          partikel.feuer.spawn({
            x: p.x, y: p.y + 0.6, z: p.z, vx: 0, vy: 0.8, vz: 0,
            groesse: 3.5 + s * 3, grow: 0.3, leben: 0.5, rot: Math.PI, rotV: 0,
            r: 0.9, g: 0.35, b: 0.06, r1: 0.6, g1: 0.12, b1: 0.02,
            deckkraft: 0.28, fadeStart: 0.2, ohneKollision: true,
          });
        }
        // Rauch
        let rn = f.fest && partikel.brandBild ? 0 : (f.fest ? HERDEN_RAUCH_RATE : RAUCH_RATE) * s * dt * drossel;      // im Browser zeichnet braende.js den Rauch
        let rg = Math.floor(rn);
        if (Math.random() < rn - rg) rg++;
        for (let k = 0; k < rg; k++) {
          const off = streuung(0.3 + s * 0.5);
          partikel.dampf.spawn({
            x: p.x + off.x, y: p.y + (f.fest ? 0.6 : 2.2) + Math.random() * 1.5, z: p.z + off.z,
            vx: (Math.random() - 0.5) * 0.9, vy: 2.0 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 0.9,
            groesse: 1.4 + Math.random() * 1.1, grow: 3.0, leben: 2.4 + Math.random() * 1.6,
            r: 0.3, g: 0.29, b: 0.28, r1: 0.6, g1: 0.61, b1: 0.64,
            deckkraft: f.fest && partikel.brandBild ? 0 : 0.4, fadeStart: 0.25, ohneKollision: true,
          });
        }
      } else if (!f.fest) {
        // Erlöschen: nach dem letzten Rauch aus der Liste nehmen
        if (zeit - f.zuletztTreffer > 3) liste.splice(i, 1);
      }
    }
  }

  /** Licht-Quellen für den Vorrat (max. 2 nutzt main). */
  function lichtQuellen(out) {
    for (const f of liste) {
      if (f.brennt && !f.gebunden) {
        out.push({
          pos: tmp.copy(f.pos).setY(f.pos.y + 1.2).clone(),
          farbe: 0xff7a30, staerke: f.staerke, reiche: 26 + f.staerke * 20, versatz: f.id * 3.1,
        });
      }
    }
    return out;
  }

  function raeume() { liste.length = 0; }

  return {
    liste,   // direkte Liste (für Broadphase in strahlen.js)
    erzeugeFeuer, erzeugeBrandHerde, entferneBrandHerde, setzeHausBrandCb,
    finde, wasserTreffer, feuerTreffer, wasserNaeheWirkung, feuerNaeheWirkung,
    aktualisiere, lichtQuellen, raeume, dampfSaeule, dampfEinzel, streuung,
    info: (id) => {
      const f = finde(id);
      return f ? { staerke: +f.staerke.toFixed(3), brennt: f.brennt } : null;
    },
  };
}