// ton.js – Geräusche, vollständig im Browser erzeugt (Web Audio, keine Tondateien → keine Lizenzfragen).
// Claude 19.12.2026 (Alex: „nimm dir die Sounds noch einmal vor und verbessere sie“): neu aufgebaut. Vorher gab es nur
// Wind, Flügelschlag, die beiden Strahlen, Brandgrollen, Zischen und den Aufprall. Jetzt dazu: Böen und Pfeifen im
// Wind, Auf- und Abschlag der Flügel, Einsatz und „leer“ bei den Strahlen, Einsturz und Hämmern beim Wiederaufbau,
// Dampf, Tornados (heulend bzw. fauchend, mit Entstehen), Katapult (Abschuss, Einschlag), Treffer, Herzschlag bei
// wenig Leben, Drachenschrei beim Abschuss, Ei (aufgenommen, verloren, abgeliefert), Rundensignale (Horn, Glocke zur
// Schlussminute, Ticken der letzten Sekunden, Sieg/Niederlage), Tornado-Ruf und Umgebung (Vögel, Seeufer, Wasserfall,
// Lava). Alles hängt nur am SICHTBAREN Zustand – der Ton ändert nichts am Spiel und läuft im Mehrspieler genauso.
// Startet beim ersten Tipp/Tastendruck (Browser-Regel).
// erzeugeTon({ strahlen }) → { aktualisiere(dt, lage), ereignis(typ, daten), stumm(an), setzeLautstaerke, … }
//   lage = { laeuft, spieler, drachen, kamera, haeuser, flug, erschuetterung,
//            tornados, katapult, ei, dampf, runde: {rest}, feedback, ruf, orte: {see, wasserfall, lava} }

import { tageszeitWerte } from "./tageszeit.js";
import { erzeugeKlang } from "./klang.js";   // echte Aufnahmen + Musik (Claude 22.12.); fehlt eine Datei, spielt der alte, gerechnete Klang

const SPEICHER = "drachenwacht-ton", SPEICHER_LAUT = "drachenwacht-lautstaerke", SPEICHER_MUSIK = "drachenwacht-musik";

export function erzeugeTon({ strahlen: strahlenStart }) {
  let strahlen = strahlenStart;
  let ctx = null, master = null, hall = null, messer = null, bereit = false, klang2 = null;
  let musikLaut = 0.5, kampfZeit = 0;
  let stummAn = false;
  let lautstaerke = 0.9;
  try {
    stummAn = localStorage.getItem(SPEICHER) === "aus";
    const l = parseFloat(localStorage.getItem(SPEICHER_LAUT)); if (l >= 0 && l <= 1) lautstaerke = l;
    const mu = parseFloat(localStorage.getItem(SPEICHER_MUSIK)); if (mu >= 0 && mu <= 1) musikLaut = mu;
  } catch {}
  const pegel = () => (stummAn ? 0 : lautstaerke);
  const S = {};                    // Dauerschleifen
  let weiss = null, braun = null, rosa = null;
  const hissWarte = [];            // Positionen frischer Lösch-Treffer (für Zischen)
  const zaehler = {};              // wie oft welches Einzelgeräusch ausgelöst wurde (Prüfung)
  const zaehle = (n) => { zaehler[n] = (zaehler[n] || 0) + 1; };
  const zuf = (a, b) => a + Math.random() * (b - a);
  const klemme = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------------------------------------------------------------- Aufbau (erst nach einer Nutzergeste)
  function starte() {
    if (ctx) { if (ctx.state === "suspended" && !document.hidden) ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const komp = ctx.createDynamicsCompressor();
    komp.threshold.value = -16; komp.ratio.value = 5; komp.attack.value = 0.004; komp.release.value = 0.22;
    master = ctx.createGain(); master.gain.value = pegel();
    messer = ctx.createAnalyser(); messer.fftSize = 2048;
    const grenze = ctx.createDynamicsCompressor();          // letzte Stufe: fängt Spitzen ab (Einschlag + Ruf + Musik zugleich), nichts übersteuert
    grenze.threshold.value = -5; grenze.knee.value = 2; grenze.ratio.value = 20; grenze.attack.value = 0.001; grenze.release.value = 0.12;
    const aus = ctx.createGain(); aus.gain.value = 0.72;    // der Verdichter hebt von selbst an (makeup) – wieder zurücknehmen
    master.connect(komp); komp.connect(grenze); grenze.connect(aus); aus.connect(messer); messer.connect(ctx.destination);
    // Rauschen: weiß (Zischen), rosa (Wind, Wasser – klingt natürlicher als weiß), braun (Grollen, Feuer)
    const n = ctx.sampleRate * 3;
    weiss = ctx.createBuffer(1, n, ctx.sampleRate); braun = ctx.createBuffer(1, n, ctx.sampleRate); rosa = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = weiss.getChannelData(0), b = braun.getChannelData(0), r = rosa.getChannelData(0);
    let letzt = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 2 - 1;
      w[i] = x; letzt = (letzt + 0.02 * x) / 1.02; b[i] = letzt * 3.5;
      b0 = 0.99765 * b0 + x * 0.0990460; b1 = 0.96300 * b1 + x * 0.2965164; b2 = 0.57000 * b2 + x * 1.0526913;   // Paul Kellet
      r[i] = (b0 + b1 + b2 + x * 0.1848) * 0.22;
    }
    // Nahtstellen der Schleifen glätten (sonst knackt es alle 3 s leise)
    for (const d of [w, b, r]) for (let i = 0; i < 2000; i++) { const f = i / 2000; d[n - 2000 + i] = d[n - 2000 + i] * (1 - f) + d[i] * f; }
    // Hall: kurzer, dunkler Raum aus abklingendem Rauschen – gibt Schlägen und Rufen Weite (Tal zwischen Bergen)
    const hl = Math.floor(ctx.sampleRate * 1.9), hp = ctx.createBuffer(2, hl, ctx.sampleRate);
    for (let k = 0; k < 2; k++) { const d = hp.getChannelData(k); let tp = 0;
      for (let i = 0; i < hl; i++) { const t = i / hl; tp += ((Math.random() * 2 - 1) - tp) * (0.55 - 0.45 * t); d[i] = tp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1); } }
    const falter = ctx.createConvolver(); falter.buffer = hp;
    hall = ctx.createGain(); hall.gain.value = 0.55;
    hall.connect(falter); falter.connect(master);

    // Dauerschleifen: Quelle → Filter → Lautstärke (→ Links/Rechts)
    const schleife = (puffer, typ, freq, q = 0.7, mitPan = false) => {
      const q0 = ctx.createBufferSource(); q0.buffer = puffer; q0.loop = true; q0.loopStart = 2000 / ctx.sampleRate; q0.loopEnd = puffer.duration;      /* die geglättete Naht geht auf Probe 2000 über, nicht auf 0 (24.12.) */
      q0.playbackRate.value = zuf(0.9, 1.1);
      const f = ctx.createBiquadFilter(); f.type = typ; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      q0.connect(f); f.connect(g);
      let p = null;
      if (mitPan && ctx.createStereoPanner) { p = ctx.createStereoPanner(); g.connect(p); p.connect(master); } else g.connect(master);
      q0.start(0, Math.random() * 2);
      return { f, g, p, q: q0 };
    };
    S.wind = schleife(rosa, "bandpass", 500, 0.5);
    S.windTief = schleife(braun, "lowpass", 170);
    S.pfeifen = schleife(weiss, "bandpass", 2100, 9);            // Fahrtwind pfeift bei hohem Tempo
    S.wasser = schleife(weiss, "bandpass", 2600, 0.5);
    S.wasserTief = schleife(rosa, "lowpass", 900);
    S.feuer = schleife(braun, "lowpass", 700);
    S.feuerHell = schleife(weiss, "bandpass", 1400, 0.9);
    S.brand = schleife(braun, "lowpass", 420, 0.7, true);
    S.dampf = schleife(weiss, "highpass", 2600, 0.4, true);
    S.tornadoW = schleife(rosa, "bandpass", 380, 1.6, true);
    S.tornadoWHell = schleife(weiss, "bandpass", 3200, 0.6, true);
    S.tornadoF = schleife(braun, "lowpass", 520, 0.9, true);
    S.tornadoFHell = schleife(weiss, "bandpass", 1700, 1.2, true);
    S.see = schleife(rosa, "lowpass", 700, 0.5, true);
    S.fall = schleife(rosa, "bandpass", 1100, 0.3, true);
    S.lava = schleife(braun, "lowpass", 150, 1.2, true);
    klang2 = erzeugeKlang({ ctx, ziel: master, hall }); klang2.musik.setzeLaut(musikLaut); klang2.ladeAlle();
    bereit = true;
  }
  const geste = () => starte();
  for (const ev of ["pointerdown", "keydown", "touchstart"]) addEventListener(ev, geste, { passive: true });
  addEventListener("keydown", (e) => { if (e.code === "KeyM" && !e.repeat && !(e.target && e.target.closest && e.target.closest("input, textarea, select"))) stumm(!stummAn); });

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
  const regler = document.getElementById("ton-lautstaerke"), musikRegler = document.getElementById("musik-lautstaerke");
  function zeigeKnoepfe() {
    if (knopfPause) { knopfPause.textContent = stummAn ? "Ton: aus" : "Ton: an"; knopfPause.setAttribute("aria-checked", String(!stummAn)); }
    if (schalter) { schalter.textContent = stummAn ? "Aus" : "An"; schalter.setAttribute("aria-checked", String(!stummAn)); }
    if (regler) regler.value = Math.round(lautstaerke * 100);
    if (musikRegler) musikRegler.value = Math.round(musikLaut * 100);
  }
  knopfPause?.addEventListener("click", () => { starte(); stumm(!stummAn); });
  schalter?.addEventListener("click", () => { starte(); stumm(!stummAn); });
  regler?.addEventListener("input", () => { starte(); setzeLautstaerke(regler.value / 100); if (stummAn && regler.value > 0) stumm(false); });
  musikRegler?.addEventListener("input", () => { starte(); musikLaut = musikRegler.value / 100; try { localStorage.setItem(SPEICHER_MUSIK, String(musikLaut)); } catch {} if (klang2) klang2.musik.setzeLaut(musikLaut); });
  zeigeKnoepfe();

  const ziel = (param, wert, zeit = 0.08) => param.setTargetAtTime(wert, ctx.currentTime, zeit);

  // ---------------------------------------------------------------- Bausteine für Einzelgeräusche
  /** Ausgang eines Einzelgeräuschs: Links/Rechts, trocken zum Master und anteilig in den Hall. */
  function ausgang(knoten, pan = 0, hallAnteil = 0) {
    let ende = knoten;
    if (ctx.createStereoPanner && pan) { const p = ctx.createStereoPanner(); p.pan.value = klemme(pan, -1, 1); knoten.connect(p); ende = p; }
    ende.connect(master);
    if (hallAnteil > 0 && hall) { const h = ctx.createGain(); h.gain.value = hallAnteil; ende.connect(h); h.connect(hall); }
  }
  /** Rauschstoß mit gleitendem Filter. */
  function stoss({ puffer = weiss, typ = "bandpass", von = 1000, bis = von, q = 0.8, dauer = 0.2, lautst = 0.3, pan = 0, angriff = 0.01, ab = 0, hallA = 0 }) {
    if (lautst <= 0.002) return;
    const t = ctx.currentTime + ab;
    const s = ctx.createBufferSource(); s.buffer = puffer; s.loop = true; s.loopStart = 2000 / ctx.sampleRate;      // lange Stöße rissen sonst ab, wenn der Vorrat zu Ende war
    s.playbackRate.value = zuf(0.8, 1.2);
    const f = ctx.createBiquadFilter(); f.type = typ; f.Q.value = q;
    f.frequency.setValueAtTime(von, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, bis), t + dauer);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lautst, t + angriff); g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    s.connect(f); f.connect(g); ausgang(g, pan, hallA);
    s.start(t, Math.random() * 2, dauer + 0.05);
  }
  /** Ton mit Tonhöhen- und Lautstärkeverlauf (Glocke, Horn, Schrei, Klopfen …). */
  function klang({ form = "sine", von = 440, bis = von, dauer = 0.3, lautst = 0.2, pan = 0, angriff = 0.008, ab = 0, hallA = 0, filter = 0, vibrato = 0, vibTempo = 7, halten = 0 }) {
    if (lautst <= 0.002) return;
    const t = ctx.currentTime + ab;
    const o = ctx.createOscillator(); o.type = form;
    o.frequency.setValueAtTime(von, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, bis), t + dauer);
    if (vibrato > 0) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = vibTempo; lg.gain.value = vibrato; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dauer + 0.1); }
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lautst, t + angriff);
    if (halten > 0) g.gain.setValueAtTime(lautst, t + Math.min(dauer * 0.9, angriff + halten));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    let k = o;
    if (filter > 0) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = filter; f.Q.value = 0.9; o.connect(f); k = f; }
    k.connect(g); ausgang(g, pan, hallA);
    o.start(t); o.stop(t + dauer + 0.05);
  }
  const dumpf = (lautst = 0.5, freq = 60, pan = 0, dauer = 0.4, ab = 0) =>
    klang({ von: freq * 1.6, bis: freq * 0.6, dauer, lautst, pan, angriff: 0.004, ab });
  /** Glockenschlag: einige unharmonische Teiltöne mit langem Ausklang. */
  function glocke(grund, lautst, ab = 0, pan = 0) {
    for (const [f, a, d] of [[1, 1, 2.6], [2.0, 0.55, 1.9], [2.76, 0.4, 1.4], [5.4, 0.22, 0.8], [8.9, 0.1, 0.5]])
      klang({ von: grund * f, dauer: d, lautst: lautst * a, ab, pan, angriff: 0.004, hallA: 0.5 });
  }
  /** Signalhorn: gefilterte Sägezähne (Grundton + Quinte leise), weich angeblasen. */
  function horn(freq, dauer, lautst, ab = 0) {
    klang({ form: "sawtooth", von: freq * 0.97, bis: freq, dauer, lautst, ab, angriff: 0.07, halten: dauer * 0.55, filter: freq * 3.2, hallA: 0.6, vibrato: freq * 0.006, vibTempo: 5 });
    klang({ form: "sawtooth", von: freq * 1.5, dauer, lautst: lautst * 0.3, ab, angriff: 0.09, halten: dauer * 0.5, filter: freq * 4, hallA: 0.6 });
  }

  // Treffer aus den Strahlen: Wasser auf Feuer/brennendes Haus → Zischen (gesammelt, je Bild begrenzt)
  const beiTreffer = (e) => {
    if (e.art === "wasser" && (e.ziel.typ === "feuer" || e.ziel.typ === "haus") && hissWarte.length < 12) hissWarte.push(e.pos.haus === undefined && e.ziel.typ === "haus" ? Object.assign([...e.pos], { haus: e.ziel.id }) : e.pos);
  };
  strahlen.beiTreffer(beiTreffer);
  /** Claude 12.12.: neue Welt (Mehrspieler-Runde) – dieselbe Ton-Instanz hört auf die neuen Strahlen. Vorher wurde je
   *  Runde ein weiterer Ton samt AudioContext und Tasten-Abos angelegt, der die alte Welt im Speicher hielt. */
  function setzeStrahlen(s) {
    if (s && s !== strahlen) { strahlen = s; strahlen.beiTreffer(beiTreffer); hissWarte.length = 0; }
    hausVor.clear(); lebtVor.clear(); tornadoVor.clear(); ersterBlick = true;
  }

  // ---------------------------------------------------------------- Gedächtnis für Zustandswechsel
  const hausVor = new Map(), lebtVor = new Map(), tornadoVor = new Map(), nassVor = new Map(), jetztS = () => performance.now() / 1000;
  let ersterBlick = true;          // beim ersten Bild nur merken, nichts abspielen
  const SCHLAG_LAUT = 0.52, SCHLAG_ANLAUF = 0.25;      // Phase des schnellsten Abschlags (gemessen 0,24 oben … 0,72 unten); Schwerpunkt der Aufnahmen in s
  let fluegelZuletzt = -9, hammerZuletzt = -9, erschVor = 0, hissZeit = 0;
  let wasserAn = false, feuerAn = false, leerZeit = 0;
  let boeZiel = 0, boe = 0, boeZeit = 0;
  let lebenVor = null, verlust = 0, trefferSperre = 0, herzZeit = 0, markeVor = false;
  let fbVor = 0, fbZiel = null, eiVor = null, restVor = null, liefVor = false, rufVor = {}, boostVor = false;
  let hammerZeit = 0, vogelZeit = 2, blubbZeit = 1, knisterZeit = 0, tropfZeit = 0, phaseVor = null;
  const _r = { x: 0, z: 0 };

  /** Einmalige Signale von außen (main.js): Rundenende mit Sieg/Niederlage. */
  function ereignis(typ, daten = {}) {
    if (!bereit || stummAn || hintergrund) return;
    if (typ === "start") { klang2.einzelnAus(); zaehle("rundenstart"); horn(196, 0.5, 0.15); horn(294, 1.0, 0.17, 0.5); return; }
    if (typ === "eiAb") { zaehle("eiAb"); const toene = daten.gut ? [523, 659, 784, 1047] : [523, 494, 415, 349]; toene.forEach((f, k) => { klang({ form: "triangle", von: f, dauer: 0.5, lautst: 0.14, ab: k * 0.13, hallA: 0.6 }); }); glocke(daten.gut ? 1047 : 349, 0.06, 0.4); return; }
    if (typ === "ende") {
      zaehle(daten.sieg ? "sieg" : "niederlage");
      if (daten.sieg) { horn(294, 0.35, 0.16); horn(392, 0.35, 0.16, 0.3); horn(494, 0.4, 0.16, 0.6); horn(587, 1.2, 0.2, 0.95); glocke(587, 0.07, 0.95); }
      else if (daten.sieg === false) { horn(294, 0.55, 0.15); horn(262, 0.55, 0.15, 0.5); horn(220, 1.5, 0.17, 1.0); dumpf(0.25, 48, 0, 1.2, 1.0); }
      else { horn(294, 0.6, 0.14); horn(294, 1.1, 0.14, 0.65); }
    }
  }

  // ---------------------------------------------------------------- pro Bild
  function aktualisiere(dt, lage) {
    if (!bereit) return;
    const { laeuft, spieler, drachen = [], kamera, haeuser = [], erschuetterung = 0 } = lage;
    const aktiv = laeuft && spieler && !stummAn;
    if (!aktiv) {
      for (const s of Object.values(S)) ziel(s.g.gain, 0, 0.15);
      klang2.alleSchleifenAus(); klang2.musik.setze(null); if (liefVor && !lage.ende) klang2.einzelnAus();      // langes Grollen, Glocken und Rufe laufen nicht in die Pause oder die nächste Runde
      liefVor = false; wasserAn = feuerAn = false;
      return;
    }
    const kp = kamera.position; klang2.setzeOhr(kamera);
    /** Dauergeräusch: Aufnahme, wenn geladen – sonst bleibt der gerechnete Klang (gibt 1/0 als Faktor für den alten zurück) */
    const statt = (name, o) => (klang2.schleife(name, o) ? 0 : 1);
    // Kamera-Rechts (für Links/Rechts-Verteilung)
    const e = kamera.matrixWorld.elements; _r.x = e[0]; _r.z = e[2];
    const pan = (x, z) => { const dx = x - kp.x, dz = z - kp.z, l = Math.hypot(dx, dz) || 1; return (dx * _r.x + dz * _r.z) / l; };
    const abstand = (x, y, z) => Math.hypot(x - kp.x, y - kp.y, z - kp.z);
    const naehe = (ab, weite) => { const f = Math.max(0, 1 - ab / weite); return f * f; };
    const merkenNur = ersterBlick || !liefVor || !!lage.schnitt;      // nach Start/Pause/Weltwechsel: Zustände nur übernehmen
    const zeitJetzt = ctx.currentTime;

    const imFlug = spieler.lebt && spieler.phase === "flug", fz = imFlug ? lage.flug || spieler.flug.info() : { tempo: 0 };     // letzter Flugzustand (mit boostAktiv); tot, im Nest oder am Katapult kein Fahrtwind
    const tempo = (fz.tempo || 0) + Math.min(35, fz.stoss || 0), man = lage.manoever || {};

    // ---- Wind: wächst mit dem Tempo, dazu Böen (langsames Auf und Ab) und Pfeifen bei hohem Tempo
    boeZeit -= dt;
    if (boeZeit <= 0) { boeZiel = Math.random(); boeZeit = zuf(1.2, 3.5); }
    boe += (boeZiel - boe) * Math.min(1, dt * 0.9);
    const w = klemme((tempo - 8) / 40, 0, 1);
    const altWind = statt("wind", { laut: 0.10 + (0.62 * w * w + (fz.boostAktiv ? 0.18 : 0) + 0.55 * klemme((tempo - 52) / 40, 0, 1)) * (0.75 + 0.5 * boe) + 0.05 * boe, tempo: 0.86 + 0.34 * w + 0.05 * boe, hell: 900 + tempo * 150 });
    ziel(S.wind.g.gain, altWind * (0.035 + (0.20 * w * w + (fz.boostAktiv ? 0.05 : 0)) * (0.75 + 0.5 * boe) + 0.02 * boe), 0.12);
    ziel(S.wind.f.frequency, 330 + tempo * 20 + boe * 140, 0.15);
    ziel(S.windTief.g.gain, 0.045 + 0.17 * w * (0.8 + 0.4 * boe), 0.15);
    const pfeif = klemme((tempo - 34) / 16, 0, 1);
    ziel(S.pfeifen.g.gain, altWind * 0.018 * pfeif * pfeif * (0.6 + 0.8 * boe), 0.2);
    ziel(S.pfeifen.f.frequency, 1700 + tempo * 22 + boe * 260, 0.25);
    if (fz.boostAktiv && !boostVor && !merkenNur) { zaehle("boost"); stoss({ puffer: rosa, von: 300, bis: 2400, q: 0.7, dauer: 0.5, lautst: 0.16, angriff: 0.12 }); }
    boostVor = !!fz.boostAktiv;
    if ((man.rolle || man.looping) && !merkenNur) { zaehle("manoever"); stoss({ puffer: rosa, von: 1800, bis: 260, q: 0.6, dauer: man.looping ? 0.9 : 0.45, lautst: 0.2, angriff: 0.08 }); }

    // ---- Strahlen: eigener voll, andere Drachen nach Entfernung; Einsatz-Geräusch und „leer“ für den eigenen
    let wasserL = 0, feuerL = 0, eigenLeer = false, eigenSpuckt = false, wOrt = null, fOrt = null, wBest = 0, fBest = 0;
    for (const d of drachen) {
      // letzteEingabe = was wirklich gespuckt wird. Bis 24.12. stand hier die rohe Taste des eigenen Drachen: alle anderen waren stumm, und beim Zupacken rauschte ein Strahl, den es nicht gab
      if (!d.lebt || d.phase !== "flug" || !d.gruppe.visible || !d.letzteEingabe || !d.letzteEingabe.spucken) continue;
      const p = d.gruppe.position, ab = abstand(p.x, p.y, p.z);
      const f = d === spieler ? 1 : naehe(ab, 130) * 0.45;
      if (f <= 0) continue;
      const v = d === spieler ? strahlen.vorrat(d.id) : null;
      const leer = !!v && (d.art === "wasser" ? v.tank : v.glut) <= 0.01;
      if (d === spieler) { eigenSpuckt = true; eigenLeer = leer; }
      if (d.art === "wasser") { wasserL += f * (leer ? 0.05 : 1); if (f > wBest) { wBest = f; wOrt = [p.x, p.y, p.z]; } } else { feuerL += f * (leer ? 0.05 : 1); if (f > fBest) { fBest = f; fOrt = [p.x, p.y, p.z]; } }
    }
    const flattern = 0.82 + 0.18 * Math.sin(zeitJetzt * 53) * Math.sin(zeitJetzt * 7.3);   // Fauchen: schnelles Flattern
    const altW = statt("wasserstrahl", { laut: Math.min(1.1, wasserL * 0.8), ort: wOrt || [kp.x, kp.y, kp.z], tempo: 0.92, zeit: 0.06 }), altF = statt("feuerstrahl", { laut: Math.min(1.5, feuerL * 1.15) * (0.9 + 0.1 * flattern), ort: fOrt || [kp.x, kp.y, kp.z], tempo: 0.88, zeit: 0.05 });
    ziel(S.wasser.g.gain, altW * Math.min(0.33, wasserL * 0.2), 0.05);
    ziel(S.wasserTief.g.gain, altW * Math.min(0.26, wasserL * 0.15), 0.05);
    ziel(S.feuer.g.gain, altF * Math.min(0.6, feuerL * 0.42) * flattern, 0.03);
    ziel(S.feuerHell.g.gain, altF * Math.min(0.2, feuerL * 0.1), 0.05);
    if (feuerL > 0) ziel(S.feuer.f.frequency, 520 + Math.random() * 320, 0.03);
    if (wasserL > 0) ziel(S.wasser.f.frequency, 2300 + Math.random() * 700, 0.05);
    const eigenWasser = eigenSpuckt && !eigenLeer && spieler.art === "wasser", eigenFeuer = eigenSpuckt && !eigenLeer && spieler.art !== "wasser";
    if (eigenWasser && !wasserAn) { zaehle("wasserEinsatz"); stoss({ typ: "highpass", von: 1200, bis: 4200, q: 0.6, dauer: 0.22, lautst: 0.2, angriff: 0.015 }); }
    if (eigenFeuer && !feuerAn) { zaehle("feuerEinsatz"); dumpf(0.3, 70, 0, 0.3); stoss({ puffer: braun, typ: "lowpass", von: 1500, bis: 380, dauer: 0.35, lautst: 0.4, angriff: 0.02 }); }
    wasserAn = eigenWasser; feuerAn = eigenFeuer;
    // Spritzer im Wasserstrahl (einzelne Tropfen-Schwälle)
    tropfZeit -= dt;
    if (altW && wasserL > 0.2 && tropfZeit <= 0) { tropfZeit = zuf(0.04, 0.13); stoss({ von: zuf(1500, 5200), q: 4, dauer: zuf(0.03, 0.07), lautst: 0.04 * Math.min(1, wasserL), pan: zuf(-0.3, 0.3) }); }
    // Vorrat leer: trockenes Husten statt Strahl
    leerZeit -= dt;
    if (eigenSpuckt && eigenLeer && leerZeit <= 0) {
      leerZeit = 0.42; zaehle("leer");
      stoss({ puffer: braun, typ: "bandpass", von: spieler.art === "wasser" ? 900 : 420, bis: 200, q: 2, dauer: 0.12, lautst: 0.16 });
    }

    // ---- Brände in der Nähe: Grollen + Prasseln; Zünden, Einsturz, Hämmern, Fertigmeldung
    let brand = 0, naechster = null, naechstAb = 1e9, bauHaus = null, bauAb = 1e9;
    for (const h of haeuser) {
      const ab = Math.hypot(h.position.x - kp.x, h.position.z - kp.z);
      const vor = hausVor.get(h.id);
      if (vor !== h.zustand) {
        if (vor !== undefined && !merkenNur) {
          const f = naehe(ab, 420), p = pan(h.position.x, h.position.z);
          if (h.zustand === "zerstoert" && f > 0.01) {                       // Einsturz: Grollen + polterndes Gebälk
            zaehle("einsturz");
            if (klang2.einmal("einsturz", { ort: [h.position.x, h.position.y + 4, h.position.z], laut: 1.15, weite: 190, schlag: true, verzoegert: true, hallA: 0.35, genau: true, tempo: h.art === "kirche" ? 0.82 : 1 })) { klang2.musik.ducke(0.7 * f + 0.1); } else {
            dumpf(0.55 * f, 44, p, 0.9);
            stoss({ puffer: braun, typ: "lowpass", von: 900, bis: 90, dauer: 1.3, lautst: 0.5 * f, pan: p, hallA: 0.5 });
            for (let k = 0; k < 6; k++) stoss({ puffer: braun, typ: "bandpass", von: zuf(300, 900), bis: zuf(120, 300), q: 2, dauer: zuf(0.08, 0.2), lautst: 0.28 * f, pan: p, ab: zuf(0.05, 1.0) });
            }
          } else if (h.zustand === "brennt" && vor === "heil" && f > 0.05) {     // fängt Feuer: „wumm“
            zaehle("zuenden");
            if (!klang2.einmal("zuenden", { ort: [h.position.x, h.position.y + 5, h.position.z], laut: 0.9, weite: 110, schlag: true })) stoss({ puffer: braun, typ: "lowpass", von: 300, bis: 1300, dauer: 0.5, lautst: 0.3 * f, pan: p, angriff: 0.2 });
          } else if (h.zustand === "heil" && vor === "aufbau" && f > 0.05) {     // wieder aufgebaut: zwei helle Töne
            zaehle("fertig");
            klang({ von: 784, dauer: 0.5, lautst: 0.07 * f, pan: p, hallA: 0.5 }); klang({ von: 1175, dauer: 0.7, lautst: 0.07 * f, pan: p, ab: 0.14, hallA: 0.5 });
          }
        }
        hausVor.set(h.id, h.zustand);
      }
      if (h.zustand === "aufbau" && ab < bauAb) { bauAb = ab; bauHaus = h; }
      if (!h.feuer || h.feuer <= 0.02) continue;
      brand += h.feuer / (1 + (ab / 35) ** 2);
      if (ab < naechstAb) { naechstAb = ab; naechster = h; }
    }
    const altB = naechster || brand <= 0.01 ? statt("brand", { laut: Math.min(1.3, brand * 1.0), ort: naechster ? [naechster.position.x, naechster.position.y + 5, naechster.position.z] : [kp.x, kp.y - 20, kp.z], zeit: 0.35 }) : 1;
    ziel(S.brand.g.gain, (altB || 0.35) * Math.min(0.4, brand * 0.25) * (0.85 + 0.15 * Math.sin(zeitJetzt * 2.3)), 0.3);   // etwas gerechnetes Grollen bleibt darunter
    if (naechster && S.brand.p) ziel(S.brand.p.pan, pan(naechster.position.x, naechster.position.z) * 0.7, 0.3);
    knisterZeit -= dt;
    if (altB && naechster && brand > 0.01 && knisterZeit <= 0) {
      knisterZeit = zuf(0.5, 1.6) / Math.min(14, 1 + brand * 14);
      stoss({ von: zuf(1800, 5500), q: 3, dauer: zuf(0.015, 0.06), lautst: 0.05 + Math.random() * Math.min(0.25, brand * 0.15), pan: pan(naechster.position.x, naechster.position.z) });
      if (Math.random() < 0.08) stoss({ puffer: braun, typ: "bandpass", von: zuf(250, 500), bis: 160, q: 2, dauer: 0.12, lautst: Math.min(0.2, brand * 0.2), pan: pan(naechster.position.x, naechster.position.z) });   // Balken knackt
    }
    // ---- Zischen beim Löschen (gebündelt) und stehender Dampf
    hissZeit -= dt;
    // nur wo es brennt, zischt es (Wasser auf ein heiles Haus macht es bloß nass)
    if (hissWarte.length && lage.haeuser) for (let i = hissWarte.length - 1; i >= 0; i--) { const id = hissWarte[i].haus; if (id !== undefined && !lage.haeuser.some(h => h.id === id && h.zustand === "brennt")) hissWarte.splice(i, 1); }
    if (hissWarte.length && hissZeit <= 0) {
      const p = hissWarte[0];
      const f = Math.max(0, 1 - abstand(p[0], p[1], p[2]) / 160);
      if (f > 0) stoss({ typ: "highpass", von: 3500, bis: 6000, q: 0.5, dauer: zuf(0.5, 0.9),
        lautst: 0.06 + 0.22 * f * Math.min(1, hissWarte.length / 4), pan: pan(p[0], p[2]), angriff: 0.03 });
      hissWarte.length = 0;
      hissZeit = 0.12;
    }
    let dampfL = 0, dampfPan = 0, dampfOrt = null;
    for (const f of lage.dampf || []) {
      const l = f.staerke * naehe(abstand(f.pos[0], f.pos[1], f.pos[2]), 60 + f.radius * 2);
      if (l > dampfL) { dampfL = l; dampfPan = pan(f.pos[0], f.pos[2]); dampfOrt = f.pos; }
    }
    ziel(S.dampf.g.gain, statt("dampf", { laut: Math.min(0.7, dampfL * 0.8), ort: dampfOrt || [kp.x, kp.y, kp.z], zeit: 0.25 }) * Math.min(0.12, dampfL * 0.16) * (0.8 + 0.2 * Math.sin(zeitJetzt * 5.1)), 0.25);
    if (S.dampf.p) ziel(S.dampf.p.pan, dampfPan * 0.8, 0.3);

    // ---- Tornados: Wasser heult und rauscht, Feuer faucht und grollt; Entstehen mit Aufbrausen
    let tw = 0, tf = 0, twPan = 0, tfPan = 0, tOrt = null, tOrtW = null, tOrtF = null, tBest = 0;
    const gesehen = new Set();
    for (const t of lage.tornados || []) {
      const schl = t.art + "|" + Math.round(t.alter < 1 ? 0 : 1);   // Kennung reicht: je Art höchstens einer
      gesehen.add(t.art);
      const ab = Math.hypot(t.x - kp.x, t.z - kp.z), l = (0.35 + 0.65 * t.kraft) * naehe(Math.max(0, ab - t.radius), 380);
      if (!tornadoVor.has(t.art) && !merkenNur && t.alter < 3) {
        zaehle("tornado");
        const f = 0.35 + 0.65 * naehe(ab, 700), p = pan(t.x, t.z);
        stoss({ puffer: rosa, von: 160, bis: t.art === "wasser" ? 1900 : 900, q: 0.8, dauer: 1.6, lautst: 0.4 * f, pan: p, angriff: 0.9, hallA: 0.6 });
        dumpf(0.45 * f, 42, p, 1.4, 0.2);
      }
      tornadoVor.set(t.art, schl);
      if (l > tBest) { tBest = l; tOrt = [t.x, 25, t.z]; }
      if (t.art === "wasser") tOrtW = [t.x, 25, t.z]; else tOrtF = [t.x, 25, t.z];
      if (t.art === "wasser") { if (l > tw) { tw = l; twPan = pan(t.x, t.z); } } else if (l > tf) { tf = l; tfPan = pan(t.x, t.z); }
    }
    for (const a of [...tornadoVor.keys()]) if (!gesehen.has(a)) tornadoVor.delete(a);
    const dreh = Math.sin(zeitJetzt * 4.6), dreh2 = Math.sin(zeitJetzt * 2.9 + 1);
    // Alex 23.12.: „Tornado Geräusch ist für Feuer? Wasser würde nicht passen“ – Feuer: tiefer Sturm; Wasser: reißender Fluss im Sturm
    const mitF = statt("tornado", { laut: Math.min(1.4, tf * 1.5 + tw * 0.25) * (0.9 + 0.1 * dreh2), ort: tOrtF || tOrtW || [kp.x, kp.y, kp.z], tempo: tf > 0 ? 0.82 : 1.05, zeit: 0.2 }), mitW = statt("tornado-wasser", { laut: Math.min(1.4, tw * 1.5) * (0.9 + 0.1 * dreh), ort: tOrtW || [kp.x, kp.y, kp.z], tempo: 1, zeit: 0.2 });
    if (!mitF && !mitW) { tw *= 0.35; tf *= 0.35; }   // Aufnahme trägt, der gerechnete Klang färbt nur
    ziel(S.tornadoW.g.gain, Math.min(0.42, tw * 0.5) * (0.78 + 0.22 * dreh), 0.12);
    ziel(S.tornadoW.f.frequency, 330 + 150 * dreh2 + 120 * tw, 0.15);
    ziel(S.tornadoWHell.g.gain, Math.min(0.16, tw * 0.2) * (0.7 + 0.3 * dreh2), 0.12);
    ziel(S.tornadoF.g.gain, Math.min(0.5, tf * 0.6) * (0.75 + 0.25 * dreh) * flattern, 0.1);
    ziel(S.tornadoF.f.frequency, 420 + 180 * dreh2 + Math.random() * 120, 0.1);
    ziel(S.tornadoFHell.g.gain, Math.min(0.14, tf * 0.18) * (0.6 + 0.4 * Math.random()), 0.08);
    for (const [s, p] of [[S.tornadoW, twPan], [S.tornadoWHell, twPan], [S.tornadoF, tfPan], [S.tornadoFHell, tfPan]]) if (s.p) ziel(s.p.pan, klemme(p * 0.8 + 0.15 * dreh, -1, 1), 0.2);

    // ---- Katapult: Abschuss (neuer Feuerball) und Einschlag (Feuerball verschwindet)
    const fb = lage.katapult && lage.katapult.fb ? lage.katapult.fb : [];
    if (fb.length > fbVor && !merkenNur) {
      zaehle("katapultSchuss");
      const k = lage.katapult, f = 0.3 + 0.7 * naehe(Math.hypot((k.x || 0) - kp.x, (k.z || 0) - kp.z), 500), p = pan(k.x || 0, k.z || 0);
      if (!klang2.einmal("katapult", { ort: [k.x || 0, (k.y || 0) + 4, k.z || 0], laut: 1.3, weite: 200, schlag: true, verzoegert: true, hallA: 0.35 })) {
      klang({ form: "triangle", von: 170, bis: 55, dauer: 0.28, lautst: 0.5 * f, pan: p, angriff: 0.003, hallA: 0.5 });      // Wurfarm schlägt an
      stoss({ von: 2400, bis: 500, q: 1.2, dauer: 0.07, lautst: 0.3 * f, pan: p });
      klang({ form: "sawtooth", von: 85, bis: 150, dauer: 0.35, lautst: 0.1 * f, pan: p, filter: 700, vibrato: 14, vibTempo: 23, ab: 0.05 });   // Holz knarrt
      stoss({ puffer: rosa, von: 500, bis: 1800, q: 0.8, dauer: 0.9, lautst: 0.2 * f, pan: p, angriff: 0.3, ab: 0.05 });  // Feuerball zischt davon
      }
    }
    if (fb.length) { const b = fb[fb.length - 1]; fbZiel = b.n || fbZiel; }   // n = Zielpunkt [x, y, z] (katapult.js fluegeInfo)
    fbVor = fb.length;

    // ---- Kampf: eigener Treffer am Gegner (Tick), selbst getroffen (Schlag + Knurren), Herzschlag, Abschuss-Schrei
    const marke = !!(lage.feedback && lage.feedback.trefferMarke);
    if (marke && !markeVor && !merkenNur) { zaehle("treffer"); klang({ form: "triangle", von: 1500, bis: 900, dauer: 0.06, lautst: 0.08, angriff: 0.002 }); }
    markeVor = marke;
    trefferSperre -= dt;
    const leben = spieler.lebt ? spieler.gesundheit : 0;
    // Claude 24.12.: Verlust über gut 0,3 s zusammenzählen. Verglichen wurde je Ton-Takt (0,05 s) – im Tornado, in Flammen und bei Streifschüssen blieb es stumm
    verlust = Math.max(0, verlust * Math.exp(-dt * 3) + (lebenVor !== null && leben < lebenVor ? lebenVor - leben : 0));
    if (!spieler.lebt || merkenNur) verlust = 0;
    if (verlust > 1.5 && trefferSperre <= 0) {
      zaehle("getroffen"); trefferSperre = 0.55;
      const wucht = klemme(verlust / 12, 0.4, 1); verlust = 0;
      dumpf(0.3 * wucht, 85, 0, 0.18);
      if (wucht < 0.7 || !klang2.einmal("knurren", { laut: 0.55 * wucht, tempo: spieler.art === "wasser" ? 1.18 : 0.88, streuung: 0.1 })) klang({ form: "sawtooth", von: 150, bis: 85, dauer: 0.28, lautst: 0.12 * wucht, filter: 600, vibrato: 12, vibTempo: 31 });
    }
    lebenVor = leben;
    herzZeit -= dt;
    if (spieler.lebt && leben > 0 && leben < 30 && herzZeit <= 0) {
      herzZeit = 0.75 + leben / 100; zaehle("herz");
      dumpf(0.2, 58, 0, 0.16); dumpf(0.14, 50, 0, 0.18, 0.2);
    }
    for (const d of drachen) {
      const vor = lebtVor.get(d.id);
      const lebt = !!d.lebt && !d.netzTot;
      if (vor === true && !lebt && !merkenNur) {
        const p = d.gruppe.position, eigen = d === spieler, f = eigen ? 1 : naehe(abstand(p.x, p.y, p.z), 330);
        if (f > 0.01) {
          zaehle("schrei"); const echt = klang2.einmal("schrei", { ort: eigen ? null : [p.x, p.y, p.z], laut: 1.1, weite: 160, verzoegert: !eigen, tempo: d.art === "wasser" ? 1.22 : 0.84, hallA: 0.5, genau: true });
          const hoch = d.art === "wasser" ? 1.25 : 0.85, pp = eigen ? 0 : pan(p.x, p.z);
          if (!echt) { klang({ form: "sawtooth", von: 420 * hoch, bis: 110 * hoch, dauer: 1.0, lautst: 0.2 * f, pan: pp, filter: 1500, vibrato: 26, vibTempo: 17, angriff: 0.03, hallA: 0.7 });
          klang({ form: "square", von: 640 * hoch, bis: 150 * hoch, dauer: 0.8, lautst: 0.05 * f, pan: pp, filter: 2200, vibrato: 40, vibTempo: 23, hallA: 0.7 });
          stoss({ puffer: rosa, von: 2000, bis: 500, q: 1.2, dauer: 0.7, lautst: 0.1 * f, pan: pp, angriff: 0.05 }); }
          if (eigen) dumpf(0.4, 46, 0, 0.9, 0.15);
        }
      }
      lebtVor.set(d.id, lebt);
      // Platschen, wenn ein Drache ins Wasser taucht (Claude 23.12.)
      if (lage.wasserBei && d.lebt && d.gruppe.visible) {
        const p = d.gruppe.position, w = lage.wasserBei(p.x, p.z), nass = w !== null && w !== undefined && w !== false && p.y - (typeof w === "number" ? w : 0) < 1.7, v = nassVor.get(d.id);
        if (nass && v && !v.nass && jetztS() - v.zeit > 1.5 && !merkenNur) { klang2.einmal("platsch", { ort: d === spieler ? null : [p.x, p.y, p.z], laut: 0.75, weite: 70, verzoegert: d !== spieler, hallA: 0.2 }); zaehle("platsch"); nassVor.set(d.id, { nass, zeit: jetztS() }); }
        else nassVor.set(d.id, { nass, zeit: v ? v.zeit : -9 });
      }
    }

    // ---- Flügelschlag. Claude 24.12. (Alex: „nicht synchron zum echten Flügelschlag“): Der Ton hing an der Höhe EINER Flügelspitze in der Welt, 20×/s abgetastet – in Kurven kam er zu früh,
    // zu spät oder gar nicht, dazu rund 0,25 s Anlauf der Aufnahme. Jetzt zählt die Phase der Flügelbewegung (0..1): am lautesten beim schnellsten Abschlag, vorausgeplant und mit dem Takt gestreckt.
    const s = spieler.modell.schlag ? spieler.modell.schlag() : null, still = spieler.phase !== "flug" || !spieler.lebt || (lage.gegriffen && lage.gegriffen(spieler));
    if (s && s.jeS > 0.2 && s.kraft > 0.25 && !still) {
      const tempo = Math.max(0.85, Math.min(1.7, s.hz / 0.97)), start = ((SCHLAG_LAUT - SCHLAG_ANLAUF / tempo * s.jeS) % 1 + 1) % 1, rest = ((start - s.phase) % 1 + 1) % 1, bis = rest / s.jeS;
      if (bis < Math.max(0.075, dt + 0.03) && jetztS() - fluegelZuletzt > 0.55 / s.jeS) {
        fluegelZuletzt = jetztS(); const kraft = (1 - 0.45 * w) * Math.min(1, s.kraft * 1.15), ab = Math.max(0, bis - Math.min(0.06, ctx.outputLatency || 0)); zaehle("fluegel");
        if (!klang2.einmal(w > 0.72 ? "gleiten" : "fluegel", { laut: kraft, tempo, streuung: 0.04, hallA: 0.05, ab, roh: true })) {
          stoss({ puffer: braun, typ: "lowpass", von: zuf(820, 980), bis: 150, q: 0.6, dauer: 0.34, lautst: 0.32 * kraft, angriff: 0.04, ab: ab + 0.1 }); dumpf(0.12 * kraft, 55);
        }
      }
    }
    // Abheben aus dem Nest: zwei kräftige Schläge
    if (phaseVor === "nest" && spieler.phase === "flug" && !merkenNur) {
      zaehle("abheben");
      for (const ab of [0, 0.3]) { stoss({ puffer: braun, typ: "lowpass", von: 1000, bis: 140, dauer: 0.4, lautst: 0.4, angriff: 0.05, ab }); dumpf(0.2, 52, 0, 0.3, ab); }
    }
    phaseVor = spieler.phase;

    // ---- Aufprall (Erschütterung springt hoch)
    if (erschuetterung > erschVor + 0.25) { zaehle("aufprall"); dumpf(0.5, 50); stoss({ puffer: braun, typ: "lowpass", von: 600, bis: 120, dauer: 0.4, lautst: 0.4 }); stoss({ von: 1800, bis: 600, q: 1, dauer: 0.08, lautst: 0.15 }); }
    erschVor = erschuetterung;

    // ---- Goldenes Ei: aufgenommen, verloren, abgeliefert
    const ei = lage.ei || null, eiZ = ei ? ei.zustand + "|" + (ei.traeger ?? "") : null;
    if (ei && eiVor !== null && eiZ !== eiVor && !merkenNur) {
      const zVor = eiVor.split("|")[0];
      const eigenes = (id) => { const d = drachen.find(x => x.id === id); return !!d && d.team === spieler.team; };
      if (ei.zustand === "getragen") {
        zaehle("eiAuf");
        const hell = eigenes(ei.traeger) ? 1 : 0.84;
        klang({ von: 988 * hell, dauer: 0.5, lautst: 0.13, hallA: 0.5 }); klang({ von: 1319 * hell, dauer: 0.7, lautst: 0.11, ab: 0.09, hallA: 0.5 });
      } else if (ei.zustand === "liegt" && zVor === "getragen") {
        zaehle("eiFaellt");
        klang({ von: 700, bis: 300, dauer: 0.35, lautst: 0.12 }); dumpf(0.2, 70, 0, 0.25, 0.3);
      }
    }
    eiVor = eiZ;

    // ---- Rundensignale: Horn zum Beginn, Glocke zur Schlussminute, Ticken der letzten zehn Sekunden
    const rest = lage.runde && typeof lage.runde.rest === "number" ? lage.runde.rest : null;
    if (rest !== null && restVor !== null && !merkenNur) {
      if (restVor > 60 && rest <= 60) { zaehle("schlussminute"); glocke(392, 0.16); glocke(392, 0.14, 1.1); }
      if (rest <= 10 && rest > 0 && Math.ceil(rest) < Math.ceil(restVor)) {
        zaehle("ticken");
        klang({ form: "triangle", von: rest <= 3 ? 1250 : 940, bis: 700, dauer: 0.07, lautst: 0.13, angriff: 0.002, hallA: 0.3 });
      }
    }
    restVor = rest;
    // Tornado-Ruf des eigenen Teams: zwei kurze Hornstöße
    // Tornado-Ruf (Alex 22.12.): ein Drachenschrei über die ganze Karte – Feuer tief und rau, Wasser hoch und klar; auch die Gegner hören ihn
    for (const [art, r] of Object.entries(lage.rufe || {})) {
      if (r && !rufVor[art] && !merkenNur) {
        zaehle("ruf"); if (!r.eigen) zaehle("rufGegner");
        klang2.musik.ducke(0.8);
        if (!klang2.einmal("ruf-" + art, { ort: r.ort, laut: 1.15, weite: 520, verzoegert: true, hallA: 0.55, genau: true, streuung: 0.03 }) && r.eigen) { horn(330, 0.22, 0.14); horn(330, 0.22, 0.14, 0.3); horn(440, 0.5, 0.15, 0.6); }
      }
      rufVor[art] = !!r;
    }

    // ---- Umgebung: Vögel (nur wenn es ruhig ist), Seeufer, Wasserfall, Lava
    const o = lage.orte || {};
    const tz = tageszeitWerte(), ruhe = klemme(1 - (tz.regen || 0) * 2 - (tz.sterne || 0) * 0.9, 0, 1) * klemme(1 - brand * 4 - tw - tf, 0, 1) * klemme(1 - (kp.y - 60) / 80, 0, 1) * (1 - 0.6 * w);
    vogelZeit -= dt;
    const altV = statt("voegel", { laut: 0.55 * ruhe * ruhe, zeit: 1.2 });
    if (altV && ruhe > 0.3 && vogelZeit <= 0) {
      vogelZeit = zuf(1.5, 6) / ruhe; zaehle("vogel");
      const p = zuf(-0.9, 0.9), grund = zuf(2300, 4600), n = 2 + Math.floor(Math.random() * 4), art = Math.random();
      for (let k = 0; k < n; k++)
        klang({ von: grund * (art < 0.5 ? 1 : 1 + 0.12 * k), bis: grund * (art < 0.5 ? zuf(1.15, 1.4) : 0.8), dauer: zuf(0.05, 0.11), lautst: 0.022 * ruhe, pan: p, ab: k * zuf(0.09, 0.14), angriff: 0.01, hallA: 0.4 });
    }
    if (o.see) {
      const ab = Math.hypot(o.see.x - kp.x, o.see.z - kp.z), l = naehe(Math.max(0, ab - o.see.radius * 0.45), 130) * klemme(1 - kp.y / 70, 0, 1);
      ziel(S.see.g.gain, 0.07 * l * (0.55 + 0.45 * Math.sin(zeitJetzt * 0.9) * Math.sin(zeitJetzt * 0.37)), 0.3);
      if (S.see.p) ziel(S.see.p.pan, pan(o.see.x, o.see.z) * 0.6, 0.4);
    }
    if (o.wasserfall) {
      const l = naehe(abstand(o.wasserfall.x, o.wasserfall.y || 20, o.wasserfall.z), 190);
      ziel(S.fall.g.gain, statt("wasserfall", { laut: 1.1 * l, ort: [o.wasserfall.x, o.wasserfall.y || 20, o.wasserfall.z], zeit: 0.3 }) * 0.2 * l, 0.3); ziel(S.fall.f.frequency, 900 + 500 * l, 0.3);
      if (S.fall.p) ziel(S.fall.p.pan, pan(o.wasserfall.x, o.wasserfall.z) * 0.8, 0.3);
    }
    if (o.lava) {
      const ab = abstand(o.lava.x, o.lava.y || 5, o.lava.z), l = naehe(ab, 150);
      const altL = statt("lava", { laut: 1.1 * l, ort: [o.lava.x, o.lava.y || 5, o.lava.z], tempo: 0.8, zeit: 0.3 });
      ziel(S.lava.g.gain, (altL || 0.4) * 0.3 * l * (0.8 + 0.2 * Math.sin(zeitJetzt * 1.7)), 0.3);
      if (S.lava.p) ziel(S.lava.p.pan, pan(o.lava.x, o.lava.z) * 0.8, 0.3);
      blubbZeit -= dt;
      if (altL && l > 0.03 && blubbZeit <= 0) {
        blubbZeit = zuf(0.25, 1.3);
        klang({ von: zuf(70, 130), bis: zuf(150, 260), dauer: zuf(0.1, 0.22), lautst: 0.2 * l, pan: pan(o.lava.x, o.lava.z), angriff: 0.03 });   // Blase platzt
      }
    }

    // ---- Musik: ruhig im Flug, Kampf sobald etwas los ist (Strahl nah, Treffer, Gegner nah, viele Brände) und in der Schlussminute
    let gegnerNah = 1e9;
    for (const d of drachen) if (d.lebt && !d.netzTot && d.gruppe.visible && d.phase !== "wartet" && d.team !== spieler.team && !d.unverwundbar) { const p = d.gruppe.position; gegnerNah = Math.min(gegnerNah, abstand(p.x, p.y, p.z)); }
    const hitzig = eigenSpuckt || (lage.feedback && lage.feedback.wackeln > 0.3) || gegnerNah < 90 || brand > 0.9 || tw + tf > 0.25 || (rest !== null && rest <= 60);
    kampfZeit = hitzig ? Math.min(14, kampfZeit + dt * 3) : Math.max(0, kampfZeit - dt);            // träge: kein Hin und Her
    klang2.musik.setze(kampfZeit > 6 ? "kampf" : kampfZeit <= 0 || klang2.musik.info().stimmung !== "kampf" ? "ruhig" : "kampf");
    klang2.musik.aktualisiere(dt);
    klang2.schleife("regen", { laut: Math.max(tageszeitWerte().regen || 0, lage.regenHier || 0) * 0.42, zeit: 1.2 });          // Gewitter (Claude 23.12.)

    ersterBlick = false; liefVor = true;
  }

  /** Prüfung: was wurde ausgelöst, wie laut ist es gerade (Spitze und Mittel des Ausgangs, 0…1)? */
  function messung() {
    if (!messer) return null;
    const d = new Float32Array(messer.fftSize); messer.getFloatTimeDomainData(d);
    let spitze = 0, sum = 0;
    for (const v of d) { const a = Math.abs(v); if (a > spitze) spitze = a; sum += v * v; }
    const pegelS = {}; for (const [n, s] of Object.entries(S)) pegelS[n] = +s.g.gain.value.toFixed(3);
    return { spitze: +spitze.toFixed(3), mittel: +Math.sqrt(sum / d.length).toFixed(4), zustand: ctx.state, zaehler: { ...zaehler }, schleifen: pegelS, klang: klang2 ? klang2.info() : null, musik: klang2 ? klang2.musik.info() : null };
  }

  /** Prüfung: den Ausgang einige Sekunden aufnehmen (WebM/Opus als Base64) – zum Nachmessen und für die Geräuscherkennung. */
  async function aufnahme(sek) {
    if (!messer) return null;
    const z = ctx.createMediaStreamDestination(); messer.connect(z); const r = new MediaRecorder(z.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 128000 }), teile = [];
    r.ondataavailable = (e) => teile.push(e.data); const fertig = new Promise((ok) => { r.onstop = ok; }); r.start(); await new Promise((ok) => setTimeout(ok, sek * 1000)); r.stop(); await fertig; messer.disconnect(z);
    const a = new Uint8Array(await new Blob(teile).arrayBuffer()); let t = ""; for (let i = 0; i < a.length; i += 8192) t += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(t);
  }

  /** Einschlag des Feuerballs (main.js, im selben Augenblick wie das Bild) oder in der Luft abgefangen */
  function feuerball(was, ort) {
    if (!ctx || !klang2 || stummAn || hintergrund || !ort) return; zaehle(was); klang2.musik.ducke(was === "einschlag" ? 1 : 0.5);
    if (was === "einschlag") { if (!klang2.einmal("einschlag", { ort, laut: 1.5, weite: 330, schlag: true, verzoegert: true, hallA: 0.5, genau: true })) { dumpf(0.6, 38, 0, 1.1); stoss({ puffer: braun, typ: "lowpass", von: 2200, bis: 70, dauer: 1.6, lautst: 0.5, angriff: 0.005, hallA: 0.7 }); } }
    else { klang2.einmal("einschlag", { ort, laut: 0.6, weite: 200, tempo: 1.7, schlag: true, hallA: 0.3 }); klang2.einmal("platsch", { ort, laut: 1.0, weite: 200, tempo: 0.8 }); }      // es zischt und platzt in der Luft
  }
  /** Donner nach einem Blitz (wetter.js): kommt nach der Laufzeit des Schalls, nah kräftig, fern als Grollen. */
  /** Seite im Hintergrund: alles anhalten, bei Rückkehr weiter (Bildschleife und Ausblenden stehen dort ja still). */
  let hintergrund = false;
  function imHintergrund(an) { hintergrund = !!an; if (an) liefVor = false; if (!ctx) return;      // bei der Rückkehr erst neu ansehen – sonst knallte alles Verpasste zugleich
    try { if (an) ctx.suspend(); else ctx.resume(); } catch { /* nicht unterstützt */ } }
  /** Greifen (Claude 23.12.2026): Zupacken, Aufschlag, Schaf und Bewohner */
  function greif(was, ort) {
    if (!ctx || !klang2 || stummAn || hintergrund) return; const o = ort || null;
    if (was === "griff") { klang2.einmal("knurren", { ort: o, laut: 1.0, weite: 150, tempo: 0.8, streuung: 0.06 }); klang2.einmal("schrei", { ort: o, laut: 0.8, weite: 190, ab: 0.18, tempo: 1.12, streuung: 0.05 }); }
    else if (was === "aufschlag") { klang2.einmal("einschlag", { ort: o, laut: 0.75, weite: 220, tempo: 1.35, hallA: 0.3, streuung: 0.08, schlag: true }); dumpf(0.5, 45); }
    else if (was === "hammer") { if (!o || jetztS() - hammerZuletzt < 0.07 || klang2.abstand(o) > 170) return; hammerZuletzt = jetztS(); zaehle("hammer"); klang2.einmal("hammer", { ort: o, laut: 0.8, weite: 60, schlag: true, streuung: 0.06, hallA: 0.25 }); }      // genau beim sichtbaren Treffer (stadtleben.js)
    else if (was === "platsch") klang2.einmal("platsch", { ort: o, laut: 0.7, weite: 90, tempo: 1.3 });
    else if (was === "duell") { klang2.einmal("einschlag", { ort: o, laut: 0.7, weite: 260, tempo: 1.6, schlag: true, hallA: 0.3 }); klang2.einmal("platsch", { ort: o, laut: 0.9, weite: 220, tempo: 0.75 }); }      // Strahlenduell: die Strahlen krachen ineinander, es zischt
    else if (was === "duellEnde") { klang2.einmal("einschlag", { ort: o, laut: 1.7, weite: 420, tempo: 0.85, schlag: true, hallA: 0.65 }); klang2.einmal("donner", { ort: o, laut: 0.7, weite: 500, tempo: 1.5, ab: 0.06, hallA: 0.3 }); klang2.einmal("platsch", { ort: o, laut: 1.0, weite: 240, tempo: 0.6, ab: 0.05 }); if (!o) dumpf(1.0, 32); }
    else if (was === "knall") { for (const [ab, l] of [[0, 1], [0.13, 0.8]]) klang2.einmal("einschlag", { ort: o, laut: 1.6 * l, weite: 520, tempo: 1.25, ab, schlag: true, verzoegert: !!o, hallA: 0.45, streuung: 0.02 }); klang2.einmal("donner", { ort: o, laut: 0.8, weite: 600, tempo: 1.35, ab: 0.1, verzoegert: !!o, hallA: 0.5 }); if (!o) dumpf(0.9, 36); }      // Überschallknall: ein Doppelschlag, dann rollt er nach
    else if (was === "krach-einsturz") { /* klingt schon beim Wechsel des Hauses (oben: Einsturz) */ }
    else if (was === "krach-glocke" || was === "krach-glockeAuf") { const f = o ? Math.max(0, 1 - klang2.abstand(o) / 420) ** 2 : 1, p = 0; if (f > 0.01) { if (was === "krach-glocke") { zaehle("letzteGlocke"); glocke(196, 0.30 * f, 0, p); glocke(196, 0.16 * f, 1.7, p); } else glocke(233, 0.16 * f, 0, p); } }      // Der Kirchturm stürzt: Die Glocke schlägt ein letztes Mal, dann springt sie aus dem Stuhl
    else if (was === "krach-turmbruch") klang2.einmal("einsturz", { ort: o, laut: 0.7, weite: 300, tempo: 0.7, schlag: true, verzoegert: true, hallA: 0.4 });
    else if (was === "krach-turm") { klang2.einmal("einschlag", { ort: o, laut: 1.6, weite: 480, tempo: 0.55, schlag: true, verzoegert: true, hallA: 0.55 }); klang2.einmal("einsturz", { ort: o, laut: 1.5, weite: 420, tempo: 0.72, schlag: true, verzoegert: true, ab: 0.03, hallA: 0.5 }); klang2.einmal("einsturz", { ort: o, laut: 0.9, weite: 320, tempo: 0.95, schlag: true, verzoegert: true, ab: 0.75, hallA: 0.45 }); klang2.musik.ducke(0.7); }
    else if (was === "krach-wasser") klang2.einmal("platsch", { ort: o, laut: 1.1, weite: 200, tempo: 0.7, verzoegert: true, hallA: 0.25 });
    else if (was.startsWith("krach-")) { const m = was === "krach-mauer"; klang2.einmal("einschlag", { ort: o, laut: m ? 1.0 : 0.65, weite: 240, tempo: m ? 0.9 : 1.2, schlag: true, verzoegert: true, hallA: 0.35, streuung: 0.06 }); if (was !== "krach-boden") klang2.einmal("einsturz", { ort: o, laut: m ? 1.0 : 0.6, weite: 200, tempo: m ? 1.15 : 1.5, schlag: true, verzoegert: true, ab: 0.05, hallA: 0.3 }); }      // Bruchlandung (bruchlandung.js)
    else if (was === "bums") dumpf(0.18, 90);
    else if (was === "maeh") klang2.einmal("schaf", { ort: o, laut: 0.9, weite: 90, streuung: 0.09 });
    else if (was === "hilfe") klang2.einmal("wilhelm", { ort: o, laut: 0.8, weite: 120, streuung: 0.06, hallA: 0.25 });      // der Klassiker: der „Wilhelm Scream“
  }
  function donner(sek, weit, ort) { if (ctx && klang2 && !stummAn && !hintergrund) klang2.einmal("donner", { ort: [ort.x, ort.y, ort.z], laut: 1.5, weite: 1500, ab: Math.min(6, sek), hallA: 0.3, streuung: 0.12 }); }

  /** Vulkanausbruch (vulkanregie.js): der Boden bebt sofort, der Knall kommt, wenn die Fontäne hochschießt (0,35 s), dann langes Grollen. */
  function vulkan(staerke = 1, sturmglocke = false) {
    if (!ctx || !klang2 || stummAn || hintergrund) return; const o = tonVulkan || [230, 330, -1000];
    dumpf(0.55 * staerke, 34, 0, 2.6); klang2.einmal("vulkan-knall", { ort: o, laut: 1.5 * staerke, weite: 1500, ab: 0.35, schlag: true, hallA: 0.5, streuung: 0.03 }); klang2.einmal("vulkan-grollen", { ort: o, laut: 1.15 * staerke, weite: 1500, ab: 0.5, hallA: 0.4, streuung: 0.03 });
    if (sturmglocke) klang2.einmal("glocken", { ort: tonKirche, laut: 0.75, weite: 330, ab: 0.8, hallA: 0.45, streuung: 0 });
  }
  function glocken() { if (ctx && klang2 && !stummAn && !hintergrund) klang2.einmal("glocken", { ort: tonKirche, laut: 0.9, weite: 400, ab: 0.4, hallA: 0.45, streuung: 0, tempo: 1.12 }); }
  /** Wasser- und Feuertornado prallen aufeinander (tornadoprall.js): Dampfexplosion bzw. ein Blitz zwischen den Rüsseln */
  function tornadoPrall(was, ort, staerke = 1) {
    if (!ctx || !klang2 || stummAn || hintergrund) return; zaehle("prall-" + was);
    if (was === "knall") {
      const f = 1 / (1 + 3 * (klang2.abstand(ort) / 420) ** 2); klang2.musik.ducke(0.4 + 0.6 * f); dumpf(0.6 * staerke * f, 32, 0, 2.2);
      klang2.einmal("vulkan-knall", { ort, laut: 1.7 * staerke, weite: 700, tempo: 0.86, verzoegert: true, schlag: true, hallA: 0.5, streuung: 0.03 }); klang2.einmal("einschlag", { ort, laut: 1.2 * staerke, weite: 420, tempo: 0.8, verzoegert: true, schlag: true, hallA: 0.4 });
      klang2.einmal("platsch", { ort, laut: 1.3 * staerke, weite: 260, tempo: 0.55, verzoegert: true, ab: 0.05, hallA: 0.3 }); klang2.einmal("vulkan-grollen", { ort, laut: 0.8 * staerke, weite: 700, verzoegert: true, ab: 0.3, hallA: 0.4, streuung: 0.03 });
    } else klang2.einmal("donner", { ort, laut: 0.95 * staerke, weite: 420, tempo: 1.25, streuung: 0.12, verzoegert: true, schlag: true, hallA: 0.35 });
  }
  let tonVulkan = null, tonKirche = null;
  function setzeOrte(v, k) { tonVulkan = v; tonKirche = k; }

  let prot = null; const protokoll = (an) => { if (an && klang2 && !prot) prot = klang2.protokolliere(true); return prot; };      // Prüfhilfe (test/gleichlauf.mjs)
  return { feuerball, protokoll, vulkan, tornadoPrall, glocken, setzeOrte, imHintergrund, greif, donner, aufnahme, aktualisiere, ereignis, stumm, setzeLautstaerke, setzeStrahlen, messung, istStumm: () => stummAn };
}
