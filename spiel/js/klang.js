// klang.js – echte Aufnahmen räumlich abspielen, dazu die Musik (Claude 22.12.2026, Alex: „hört sich sehr steril und langweilig an“).
// ton.js entscheidet, WAS wann zu hören ist; dieses Modul lädt die Dateien aus klang/ (im Hintergrund) und spielt sie ab:
//   einmal(gruppe, {ort, …})  Einzelklang an einem Ort: Richtung (auch hinten/oben), Entfernung macht leiser UND dumpfer, laute
//                             Ereignisse kommen mit Schallverzögerung an (340 m/s). Gibt false zurück, solange die Datei fehlt –
//                             dann nimmt ton.js seinen alten, gerechneten Klang.
//   schleife(name, {…})       Dauergeräusch mit regelbarer Lautstärke, Tonhöhe und Ort (false, solange die Datei fehlt)
//   musik                     zwei Stimmungen (ruhig/kampf), weich übergeblendet; gestreamt statt im Speicher
// Herkunft und Lizenz (CC0) jeder Datei: klang/QUELLEN.md

const EINZELN = ["vulkan-knall", "vulkan-grollen", "glocken", "donner-1", "donner-2", "donner-3", "ruf-feuer", "ruf-wasser", "einschlag-1", "einschlag-2", "einsturz-1", "einsturz-2", "katapult", "zuenden-1", "zuenden-2", "platsch", "knurren", "schrei",
  "hammer-1", "hammer-2", "hammer-3", "fluegel-1", "fluegel-2", "fluegel-3", "fluegel-4", "gleiten-1", "gleiten-2", "schaf-1", "schaf-2", "schaf-3", "wilhelm-1"];
const SCHLEIFEN = ["regen", "tornado-wasser", "brand", "feuerstrahl", "wasserstrahl", "lava", "wasserfall", "wind", "tornado", "dampf", "voegel"];
const MUSIK = { ruhig: ["musik-ruhig-1", "musik-ruhig-2"], kampf: ["musik-kampf-1", "musik-kampf-2", "musik-kampf-3"] };
const SCHALL = 340, SCHALL_MAX = 0.05;          // m/s; höchstens so viele Sekunden später als das Bild (Alex 24.12.: Einschlag hören, wenn man ihn sieht – vorher bis 2,6 s)
const STIMMEN_MAX = 26;      // gleichzeitige Einzelklänge
const ORDNER = "klang/";

export function erzeugeKlang({ ctx, ziel, hall }) {
  const puffer = new Map(), gruppen = new Map();
  let geladen = 0, fehler = 0, gestartet = false, stimmen = 0;
  for (const n of EINZELN) { const g = n.replace(/-\d+$/, ""); if (!gruppen.has(g)) gruppen.set(g, []); gruppen.get(g).push(n); }

  // Wo beginnt der Klang wirklich? Viele Aufnahmen haben Vorlauf (Katapult 1,28 s, Einschlag bis 0,46 s). hoerbar = Stille davor, kraeftig = der Schlag selbst
  const ansatz = new Map();
  function messeAnsatz(b) {
    const d = b.getChannelData(0), w = Math.max(1, Math.round(b.sampleRate * 0.005)), n = Math.min(Math.floor(d.length / w), 1600), e = new Float32Array(n); let m = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let k = i * w; k < (i + 1) * w; k++) s += d[k] * d[k]; e[i] = Math.sqrt(s / w); if (e[i] > m) m = e[i]; }
    let h = 0, k = 0; while (h < n && e[h] < m * 0.12) h++; while (k < n && e[k] < m * 0.6) k++; return { hoerbar: h * 0.005, kraeftig: Math.min(2.5, k * 0.005) };
  }
  async function lade(name) {
    try {
      const a = await fetch(`${ORDNER}${name}.mp3`);
      if (!a.ok) throw new Error(String(a.status));
      const b = await ctx.decodeAudioData(await a.arrayBuffer()); ansatz.set(name, messeAnsatz(b)); puffer.set(name, b); geladen++;
    } catch { fehler++; }
  }
  /** Alle Klänge laden – in kleinen Gruppen nacheinander, damit Spiel und Netz nicht stocken. */
  async function ladeAlle() {
    if (gestartet) return;
    gestartet = true;
    const l = [...EINZELN, ...SCHLEIFEN];
    for (let i = 0; i < l.length; i += 3) await Promise.all(l.slice(i, i + 3).map(lade));
  }

  // ---------------------------------------------------------------- Ohr = Kamera
  const ohr = { x: 0, y: 0, z: 0 };
  function setzeOhr(kamera) {
    const e = kamera.matrixWorld.elements, l = ctx.listener, t = ctx.currentTime;
    ohr.x = e[12]; ohr.y = e[13]; ohr.z = e[14];
    if (l.positionX) {
      const s = (p, v) => p.setTargetAtTime(v, t, 0.03);
      s(l.positionX, e[12]); s(l.positionY, e[13]); s(l.positionZ, e[14]);
      s(l.forwardX, -e[8]); s(l.forwardY, -e[9]); s(l.forwardZ, -e[10]);
      s(l.upX, e[4]); s(l.upY, e[5]); s(l.upZ, e[6]);
    } else { l.setPosition(e[12], e[13], e[14]); l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
  }
  const abstand = (o) => Math.hypot(o[0] - ohr.x, o[1] - ohr.y, o[2] - ohr.z);
  function verschiebe(p, o, sanft) {
    if (!p.positionX) { p.setPosition(o[0], o[1], o[2]); return; }
    for (const [k, v] of [["positionX", o[0]], ["positionY", o[1]], ["positionZ", o[2]]]) if (sanft) p[k].setTargetAtTime(v, ctx.currentTime, sanft); else p[k].value = v;
  }
  function raum(ort, genau) {
    const p = ctx.createPanner();
    p.panningModel = genau ? "HRTF" : "equalpower";
    p.distanceModel = "linear"; p.rolloffFactor = 0;       // Entfernung rechnen wir selbst (Lautstärke + Dumpfheit)
    verschiebe(p, ort, 0);
    return p;
  }
  /** Luft schluckt hohe Töne: je weiter, desto dumpfer (Grenzfrequenz in Hz). */
  const dumpfheit = (ab) => Math.max(420, 19000 / (1 + (ab / 75) ** 1.35));

  // ---------------------------------------------------------------- Einzelklänge
  const einzelG = ctx.createGain(); einzelG.connect(ziel); const laufend = new Set();      // eigener Regler: bei Pause und Rundenende ausblenden
  function einzelnAus() { const l = [...laufend]; laufend.clear(); for (const [q, g] of l) { try { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, 0.25); q.stop(ctx.currentTime + 1.2); } catch { /* schon zu Ende */ } } }
  const zuletzt = new Map();
  /** weite = Entfernung (m), in der er noch ein Viertel so laut ist; verzoegert = der Schall braucht (kurz) seine Zeit;
   *  schlag = der kräftige Moment der Aufnahme fällt genau auf jetzt + ab (Einschlag, Hammer, Knall); sonst wird nur die Stille am Anfang übersprungen; roh = unverändert ab dem Dateianfang. */
  let protokoll = null;      // Prüfhilfe (test/gleichlauf.mjs): wann wird welcher Klang laut?
  function einmal(gruppe, { ort = null, laut = 1, weite = 90, tempo = 1, streuung = 0.05, hallA = 0.15, verzoegert = false, ab = 0, genau = false, schlag = false, roh = false } = {}) {
    const namen = gruppen.get(gruppe);
    if (!namen) return false;
    let name = namen[Math.floor(Math.random() * namen.length)];
    if (namen.length > 1 && name === zuletzt.get(gruppe)) name = namen[(namen.indexOf(name) + 1) % namen.length];   // nie zweimal dasselbe hintereinander
    const b = puffer.get(name);
    if (!b) return false;
    const d = ort ? abstand(ort) : 0, l = laut / (1 + 3 * (d / weite) ** 2);
    if (l < 0.004 || stimmen >= STIMMEN_MAX) return true;  // unhörbar oder zu viele zugleich – gilt als erledigt
    zuletzt.set(gruppe, name); stimmen++;
    const q = ctx.createBufferSource(); q.buffer = b; q.playbackRate.value = tempo * (1 + (Math.random() * 2 - 1) * streuung);
    const an = ansatz.get(name), vor = roh || !an ? 0 : schlag ? Math.max(0, an.kraeftig - 0.012) : Math.max(0, an.hoerbar - 0.01), t0 = ctx.currentTime + ab + (verzoegert ? Math.min(SCHALL_MAX, d / SCHALL) : 0);
    const g = ctx.createGain(); if (vor > 0) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(l, t0 + 0.006); } else g.gain.value = l; q.connect(g);
    let ende = g;
    if (ort) {
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = dumpfheit(d); f.Q.value = 0.3;
      const p = raum(ort, genau); g.connect(f); f.connect(p); ende = p;
    }
    ende.connect(einzelG);
    if (hall && hallA) { const h = ctx.createGain(); h.gain.value = hallA * (1 + Math.min(1.6, d / 160)); ende.connect(h); h.connect(hall); }   // fern: mehr Hall als direkter Schall
    const eintrag = [q, g]; laufend.add(eintrag); q.onended = () => { stimmen--; laufend.delete(eintrag); ende.disconnect(); };
    q.start(t0, vor); if (protokoll) protokoll.push({ name, bild: t0, laut: t0 + ((an ? an.kraeftig : 0) - vor) / q.playbackRate.value, jetzt: ctx.currentTime, wand: performance.now() });
    return true;
  }

  // ---------------------------------------------------------------- Dauergeräusche
  const S = new Map();
  function schleife(name, { laut = 0, tempo = 1, ort = null, hell = 0, zeit = 0.12 } = {}) {
    let s = S.get(name);
    if (!s) {
      const b = puffer.get(name);
      if (!b) return false;
      if (laut <= 0.0005) return true;
      s = { q: ctx.createBufferSource(), g: ctx.createGain(), f: ctx.createBiquadFilter(), p: ort ? raum(ort, false) : null, soll: 0 };
      s.q.buffer = b; s.q.loop = true; s.q.loopStart = 0.1; s.q.loopEnd = b.duration - 0.1;      // vorn/hinten 0,1 s Wiederholung gegen die MP3-Lücke
      s.g.gain.value = 0; s.f.type = "lowpass"; s.f.frequency.value = 18000;
      s.q.connect(s.f); s.f.connect(s.g);
      if (s.p) { s.g.connect(s.p); s.p.connect(ziel); } else s.g.connect(ziel);
      s.q.start(0, 0.1 + Math.random() * (b.duration - 0.3));
      S.set(name, s);
    }
    const t = ctx.currentTime;
    s.g.gain.setTargetAtTime(laut, t, zeit); s.soll = laut;
    s.q.playbackRate.setTargetAtTime(tempo, t, 0.2);
    s.f.frequency.setTargetAtTime(hell || (ort ? dumpfheit(abstand(ort)) : 18000), t, 0.2);
    if (s.p && ort) verschiebe(s.p, ort, 0.12);
    return true;
  }
  function alleSchleifenAus(zeit = 0.15) { for (const s of S.values()) { s.g.gain.setTargetAtTime(0, ctx.currentTime, zeit); s.soll = 0; } }

  // ---------------------------------------------------------------- Musik
  const musikG = ctx.createGain(); musikG.gain.value = 0; musikG.connect(ziel);
  const stuecke = new Map(), dran = { ruhig: 0, kampf: 0 };
  let mLaut = 0.5, stimmung = null, aktuell = null, geduckt = 0;
  function stueck(name) {
    let s = stuecke.get(name);
    if (s) return s;
    const el = new Audio(`${ORDNER}${name}.mp3`); el.preload = "auto";
    const g = ctx.createGain(); g.gain.value = 0;
    ctx.createMediaElementSource(el).connect(g); g.connect(musikG);
    s = { el, g, name, halt: 0 }; stuecke.set(name, s);
    el.addEventListener("ended", () => {                   // Stück zu Ende: das nächste derselben Stimmung
      if (aktuell !== s || !stimmung) return;
      dran[stimmung] = (dran[stimmung] + 1) % MUSIK[stimmung].length; aktuell = null; spiele();
    });
    return s;
  }
  function blendeAus(s, zeit) { s.g.gain.setTargetAtTime(0, ctx.currentTime, zeit); clearTimeout(s.halt); s.halt = setTimeout(() => s.el.pause(), zeit * 5000); }
  let nochmalAb = 0;
  function spiele() {
    const s = stueck(MUSIK[stimmung][dran[stimmung]]);
    if (s === aktuell) return;
    if (aktuell) blendeAus(aktuell, 0.9);
    clearTimeout(s.halt); aktuell = s;
    if (s.el.ended) s.el.currentTime = 0;
    s.g.gain.setTargetAtTime(1, ctx.currentTime, 0.9);
    s.el.play().catch(() => { if (aktuell === s) { aktuell = null; nochmalAb = performance.now() + 1500; } });      // z. B. iPhone ohne Tippen: später noch einmal
  }
  const musik = {
    /** "ruhig" | "kampf" | null (aus) */
    setze(neu) {
      if (mLaut <= 0.01) neu = null;
      if (neu === stimmung) { if (neu && !aktuell && nochmalAb && performance.now() > nochmalAb) { nochmalAb = 0; spiele(); } return; }
      const vorher = stimmung; stimmung = neu;
      if (neu) { if (vorher) dran[neu] = (dran[neu] + 1) % MUSIK[neu].length; spiele(); }
      else if (aktuell) { blendeAus(aktuell, 0.5); aktuell = null; }
    },
    /** je Bild; ducken (0…1) nimmt die Musik unter lauten Ereignissen kurz zurück */
    aktualisiere(dt) {
      geduckt = Math.max(0, geduckt - dt * 0.45);
      musikG.gain.setTargetAtTime(mLaut * 0.55 * (1 - 0.65 * Math.min(1, geduckt)), ctx.currentTime, geduckt > 0.8 ? 0.05 : 0.35);
    },
    ducke(wie = 1) { geduckt = Math.max(geduckt, wie); },
    setzeLaut(v) { mLaut = Math.max(0, Math.min(1, v)); if (mLaut <= 0.01) musik.setze(null); },
    info: () => ({ stimmung, stueck: aktuell ? aktuell.name : null, zeit: aktuell ? +aktuell.el.currentTime.toFixed(1) : 0, laut: mLaut, geduckt: +geduckt.toFixed(2) }),
  };

  return { protokolliere: (an = true) => { protokoll = an ? [] : null; return protokoll; }, 
    ladeAlle, einzelnAus, setzeOhr, einmal, schleife, alleSchleifenAus, musik, abstand, hat: (n) => puffer.has(n),
    info: () => ({ geladen, fehler, stimmen, schleifen: Object.fromEntries([...S].map(([n, s]) => [n, +s.soll.toFixed(3)])) }),
  };
}
