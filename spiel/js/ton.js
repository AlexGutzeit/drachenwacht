// ton.js – Geräusche, vollständig im Browser erzeugt (Web Audio, keine Tondateien → keine Lizenzfragen):
// Wind (Tempo/Boost), Flügelschlag (je Abschlag), Wasser- und Feuerstrahl (eigener + nahe Drachen), Brände in der
// Nähe (Prasseln + Grollen), Zischen beim Löschen, Aufprall. Startet beim ersten Tipp/Tastendruck (Browser-Regel).
// erzeugeTon({ strahlen }) → { aktualisiere(dt, lage), stumm(an), istStumm() }
//   lage = { laeuft, spieler, drachen, kamera, haeuser, erschuetterung }

const SPEICHER = "drachenwacht-ton", SPEICHER_LAUT = "drachenwacht-lautstaerke";

export function erzeugeTon({ strahlen: strahlenStart }) {
  let strahlen = strahlenStart;
  let ctx = null, master = null, bereit = false;
  let stummAn = false;
  let lautstaerke = 0.9;
  try {
    stummAn = localStorage.getItem(SPEICHER) === "aus";
    const l = parseFloat(localStorage.getItem(SPEICHER_LAUT)); if (l >= 0 && l <= 1) lautstaerke = l;
  } catch {}
  const pegel = () => (stummAn ? 0 : lautstaerke);
  const schleifen = {};
  let weiss = null, braun = null;
  const hissWarte = [];            // Positionen frischer Lösch-Treffer (für Zischen)

  // ---------------------------------------------------------------- Aufbau (erst nach einer Nutzergeste)
  function starte() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const komp = ctx.createDynamicsCompressor();
    komp.threshold.value = -14; komp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = pegel();
    master.connect(komp); komp.connect(ctx.destination);
    // Rauschpuffer: weiß (Zischen, Wind) und braun (Grollen, Feuer)
    const n = ctx.sampleRate * 2;
    weiss = ctx.createBuffer(1, n, ctx.sampleRate); braun = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = weiss.getChannelData(0), b = braun.getChannelData(0);
    let letzt = 0;
    for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; letzt = (letzt + 0.02 * w[i]) / 1.02; b[i] = letzt * 3.5; }
    // Dauerschleifen: Quelle → Filter → Lautstärke
    const schleife = (puffer, typ, freq, q = 0.7) => {
      const q0 = ctx.createBufferSource(); q0.buffer = puffer; q0.loop = true;
      q0.playbackRate.value = 0.9 + Math.random() * 0.2;
      const f = ctx.createBiquadFilter(); f.type = typ; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      q0.connect(f); f.connect(g); g.connect(master); q0.start();
      return { f, g };
    };
    schleifen.wind = schleife(weiss, "bandpass", 500, 0.6);
    schleifen.windTief = schleife(braun, "lowpass", 180);
    schleifen.wasser = schleife(weiss, "bandpass", 2600, 0.5);
    schleifen.wasserTief = schleife(weiss, "lowpass", 900);
    schleifen.feuer = schleife(braun, "lowpass", 700);
    schleifen.feuerHell = schleife(weiss, "bandpass", 1400, 0.9);
    schleifen.brand = schleife(braun, "lowpass", 420);
    bereit = true;
  }
  const geste = () => starte();
  for (const ev of ["pointerdown", "keydown", "touchstart"]) addEventListener(ev, geste, { passive: true });
  addEventListener("keydown", (e) => { if (e.code === "KeyM") stumm(!stummAn); });

  function stumm(an) {
    stummAn = !!an;
    try { localStorage.setItem(SPEICHER, stummAn ? "aus" : "an"); } catch {}
    if (master) master.gain.setTargetAtTime(pegel(), ctx.currentTime, 0.05);
    zeigeKnoepfe();
  }
  function setzeLautstaerke(v) {
    lautstaerke = Math.max(0, Math.min(1, v));
    try { localStorage.setItem(SPEICHER_LAUT, String(lautstaerke)); } catch {}
    if (master) master.gain.setTargetAtTime(pegel(), ctx.currentTime, 0.05);
  }

  // Bedienung: Knopf im Pausenmenü (#pause-ton), Schalter + Regler in den Einstellungen (#schalter-ton, #ton-lautstaerke)
  const knopfPause = document.getElementById("pause-ton");
  const schalter = document.getElementById("schalter-ton");
  const regler = document.getElementById("ton-lautstaerke");
  function zeigeKnoepfe() {
    if (knopfPause) { knopfPause.textContent = stummAn ? "Ton: aus" : "Ton: an"; knopfPause.setAttribute("aria-checked", String(!stummAn)); }
    if (schalter) { schalter.textContent = stummAn ? "Aus" : "An"; schalter.setAttribute("aria-checked", String(!stummAn)); }
    if (regler) regler.value = Math.round(lautstaerke * 100);
  }
  knopfPause?.addEventListener("click", () => { starte(); stumm(!stummAn); });
  schalter?.addEventListener("click", () => { starte(); stumm(!stummAn); });
  regler?.addEventListener("input", () => { starte(); setzeLautstaerke(regler.value / 100); if (stummAn && regler.value > 0) stumm(false); });
  zeigeKnoepfe();

  const ziel = (param, wert, zeit = 0.08) => param.setTargetAtTime(wert, ctx.currentTime, zeit);

  // ---------------------------------------------------------------- Einzelgeräusche
  function stoss({ puffer = weiss, typ = "bandpass", von = 1000, bis = von, q = 0.8, dauer = 0.2, lautst = 0.3, pan = 0, angriff = 0.01 }) {
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = puffer;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = typ; f.Q.value = q;
    f.frequency.setValueAtTime(von, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, bis), t + dauer);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lautst, t + angriff); g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    let ende = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); ende = p; }
    s.connect(f); f.connect(g); ende.connect(master);
    s.start(t, Math.random() * 1.5, dauer + 0.05);
  }
  function dumpf(lautst = 0.5, freq = 60) {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(freq * 1.6, t); o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.35);
    g.gain.setValueAtTime(lautst, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.45);
  }

  // Treffer aus den Strahlen: Wasser auf Feuer/brennendes Haus → Zischen (gesammelt, je Bild begrenzt)
  const beiTreffer = (e) => {
    if (e.art === "wasser" && (e.ziel.typ === "feuer" || e.ziel.typ === "haus") && hissWarte.length < 12) hissWarte.push(e.pos);
  };
  strahlen.beiTreffer(beiTreffer);
  /** Claude 12.12.: neue Welt (Mehrspieler-Runde) – dieselbe Ton-Instanz hört auf die neuen Strahlen. Vorher wurde je
   *  Runde ein weiterer Ton samt AudioContext und Tasten-Abos angelegt, der die alte Welt im Speicher hielt. */
  function setzeStrahlen(s) { if (s && s !== strahlen) { strahlen = s; strahlen.beiTreffer(beiTreffer); hissWarte.length = 0; } }

  // ---------------------------------------------------------------- pro Bild
  let fluegelVor = 0, fluegelRichtung = 0, erschVor = 0, hissZeit = 0;
  const _r = { x: 0, z: 0 };
  function aktualisiere(dt, lage) {
    if (!bereit) return;
    const { laeuft, spieler, drachen = [], kamera, haeuser = [], erschuetterung = 0 } = lage;
    const aktiv = laeuft && spieler && !stummAn;
    if (!aktiv) { for (const s of Object.values(schleifen)) ziel(s.g.gain, 0, 0.15); return; }
    const kp = kamera.position;
    // Kamera-Rechts (für Links/Rechts-Verteilung)
    const e = kamera.matrixWorld.elements; _r.x = e[0]; _r.z = e[2];
    const pan = (x, z) => { const dx = x - kp.x, dz = z - kp.z, l = Math.hypot(dx, dz) || 1; return (dx * _r.x + dz * _r.z) / l; };

    const fz = lage.flug || spieler.flug.info();     // letzter Flugzustand (mit boostAktiv)
    const tempo = fz.tempo || 0;
    // Wind: wächst mit dem Tempo, Boost heller
    const w = Math.max(0, Math.min(1, (tempo - 10) / 38));
    ziel(schleifen.wind.g.gain, 0.04 + 0.22 * w * w + (fz.boostAktiv ? 0.05 : 0));
    ziel(schleifen.wind.f.frequency, 380 + tempo * 22 + Math.random() * 60);
    ziel(schleifen.windTief.g.gain, 0.05 + 0.18 * w);

    // Strahlen: eigener voll, andere Drachen nach Entfernung
    let wasserL = 0, feuerL = 0;
    for (const d of drachen) {
      if (!d.lebt || !d.eingabe || !d.eingabe.spucken) continue;
      const p = d.gruppe.position, ab = Math.hypot(p.x - kp.x, p.y - kp.y, p.z - kp.z);
      const f = d === spieler ? 1 : Math.max(0, 1 - ab / 140) ** 2 * 0.7;
      if (f <= 0) continue;
      if (d.art === "wasser") {
        const leer = d === spieler && strahlen.vorrat(d.id).tank <= 0.01;
        wasserL += f * (leer ? 0.15 : 1);
      } else {
        const leer = d === spieler && strahlen.vorrat(d.id).glut <= 0.01;
        feuerL += f * (leer ? 0.15 : 1);
      }
    }
    ziel(schleifen.wasser.g.gain, Math.min(0.35, wasserL * 0.22), 0.05);
    ziel(schleifen.wasserTief.g.gain, Math.min(0.25, wasserL * 0.14), 0.05);
    ziel(schleifen.feuer.g.gain, Math.min(0.6, feuerL * 0.42), 0.05);
    ziel(schleifen.feuerHell.g.gain, Math.min(0.2, feuerL * 0.1), 0.05);
    if (feuerL > 0) ziel(schleifen.feuer.f.frequency, 550 + Math.random() * 300, 0.03);   // Fauchen

    // Brände in der Nähe: Grollen + Prasseln (zufällig, Rate nach Nähe und Stärke)
    let brand = 0, naechster = null, naechstAb = 1e9;
    for (const h of haeuser) {
      if (!h.feuer || h.feuer <= 0.02) continue;
      const ab = Math.hypot(h.position.x - kp.x, h.position.z - kp.z);
      const f = h.feuer / (1 + (ab / 35) ** 2);
      brand += f;
      if (ab < naechstAb) { naechstAb = ab; naechster = h; }
    }
    ziel(schleifen.brand.g.gain, Math.min(0.4, brand * 0.25), 0.3);
    let knacks = brand * 14 * dt;
    while (knacks > 0 && naechster) {
      if (Math.random() < knacks) stoss({ von: 2000 + Math.random() * 3500, q: 3, dauer: 0.02 + Math.random() * 0.05,
        lautst: 0.05 + Math.random() * Math.min(0.25, brand * 0.15), pan: pan(naechster.position.x, naechster.position.z) });
      knacks -= 1;
    }

    // Zischen beim Löschen (gebündelt, höchstens ~8 je Sekunde)
    hissZeit -= dt;
    if (hissWarte.length && hissZeit <= 0) {
      const p = hissWarte[0];
      const ab = Math.hypot(p[0] - kp.x, p[1] - kp.y, p[2] - kp.z);
      const f = Math.max(0, 1 - ab / 160);
      if (f > 0) stoss({ typ: "highpass", von: 3500, bis: 6000, q: 0.5, dauer: 0.5 + Math.random() * 0.4,
        lautst: 0.06 + 0.22 * f * Math.min(1, hissWarte.length / 4), pan: pan(p[0], p[2]), angriff: 0.03 });
      hissWarte.length = 0;
      hissZeit = 0.12;
    }

    // Flügelschlag: Abschlag beginnt, wenn die Flügelspitze oben umkehrt → Rauschen „wusch“ + tiefer Druck
    const fp = spieler.modell.fluegelPunkte ? spieler.modell.fluegelPunkte() : null;
    if (fp && fp.length >= 3) {
      const y = fp[2].y, dy = y - fluegelVor;
      const richtung = dy > 0.02 ? 1 : dy < -0.02 ? -1 : fluegelRichtung;
      if (fluegelRichtung === 1 && richtung === -1 && y > 1.5) {
        stoss({ puffer: braun, typ: "lowpass", von: 900, bis: 160, q: 0.6, dauer: 0.32, lautst: 0.32, angriff: 0.04 });
        dumpf(0.12, 55);
      }
      fluegelRichtung = richtung; fluegelVor = y;
    }

    // Aufprall (Erschütterung springt hoch)
    if (erschuetterung > erschVor + 0.25) { dumpf(0.5, 50); stoss({ puffer: braun, typ: "lowpass", von: 600, bis: 120, dauer: 0.4, lautst: 0.4 }); }
    erschVor = erschuetterung;
  }

  return { aktualisiere, stumm, setzeLautstaerke, setzeStrahlen, istStumm: () => stummAn };
}
