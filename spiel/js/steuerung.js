// steuerung.js – Tastatur, Maus und Touch -> einheitliche Eingabe.
// Form: { nicken: -1..1, kurve: -1..1, rolle: -1|0|1, boost: bool, spucken: bool,
//         looping: bool }
// Pause (P/Esc) und Zeigersperre werden über Callbacks gemeldet.

// Claude 24.12.: Ein Notebook mit Touchbildschirm ist kein Handy – es bekam keine Maussteuerung und Handy-Knöpfe statt Tastenhinweisen. Handy = Finger als Haupteingabe
// oder gar keine Maus. Wer am Notebook wirklich tippt, schaltet die Knöpfe damit ein (siehe unten).
export function istTouchGeraet() {
  if (!(("ontouchstart" in window) || navigator.maxTouchPoints > 0)) return false;
  const m = (q) => !!window.matchMedia && window.matchMedia(q).matches;
  return m("(pointer: coarse)") || !m("(any-pointer: fine)");
}

export function erzeugeSteuerung({ onPause, aufZeigersperre, aufAbheben, aufTornadoRuf, aufGreifen, aufAnsicht } = {}) {
  const eingabe = { nicken: 0, kurve: 0, rolle: 0, boost: false, spucken: false, looping: false };
  const tasten = new Set();
  const touch = { knueppelNicken: 0, knueppelKurve: 0, boost: false, spucken: false, rolle: 0, looping: false };
  let mausAktiv = false;
  let ueberschreibung = null;   // feste Eingabe über die Prüfschnittstelle
  let flugzeug = false;         // Höhensteuerung wie Flugzeug (Knüppel ziehen = steigen)
  // Schubhebel (Testflug): Wert 0..1 bleibt stehen; Touch-Hebel rechts, Umschalt/Strg/Mausrad am Rechner
  let schubAn = false, schub = 0.8, letzteSchubZeit = performance.now();
  const SCHUB_SCHWEBEN = 0.15, SCHUB_BOOST = 0.88;

  // Rollen-Wunsch wird zwischengespeichert, damit ein sehr kurzer Tap nicht
  // zwischen zwei Simulationsschritten verloren geht. Die Flugphysik meldet
  // über rolleGeloest, dass sie den Wunsch übernommen hat -> dann verwerfen.
  let rollePuffer = 0;          // -1 | 0 | 1
  let rollePufferBis = 0;       // performance.now() in ms
  let rollNr = 0, rollSeite = 0;      // jeder echte Tastendruck zählt einmal (Ringen im Griff) – nicht das Loslassen, sonst zählte „eine Taste halten, die andere hämmern“ doppelt
  function fordereRolle(r) { rollNr++; rollSeite = r; rollePuffer = r; rollePufferBis = performance.now() + 500; }
  function verbraucheRollePuffer() { rollePuffer = 0; rollePufferBis = 0; }

  // Looping-Wunsch analog zur Rolle (die Flanke erkennt flug.js)
  let loopingPuffer = false;
  let loopingPufferBis = 0;
  function fordereLooping() { loopingPuffer = true; loopingPufferBis = performance.now() + 500; }
  function verbraucheLoopingPuffer() { loopingPuffer = false; loopingPufferBis = 0; }

  const leinwand = document.getElementById("spielfeld");

  // ---------------------------------------------------------------- Tastatur
  const relevant = new Set(["KeyW", "KeyS", "KeyA", "KeyD",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "KeyQ", "KeyE", "KeyR", "KeyT", "KeyG", "KeyV", "ShiftLeft", "ShiftRight", "Space", "KeyP", "Escape"]);

  // Claude 22.12.: In Textfeldern (Name, Raumname, Chat) gehören die Tasten der Seite – die Leertaste war dort wirkungslos. Ebenso
  // Leertaste/Pfeile auf Knöpfen und Reglern der Menüs (Klasse „bildschirm“); Knöpfe über dem Spiel zählen nicht dazu.
  const gehoertDerSeite = (e) => {
    const z = e.target;
    if (!z || !z.closest) return false;
    if (z.closest("input, textarea, select, [contenteditable]")) return e.code !== "Escape";
    return (e.code === "Space" || e.code.startsWith("Arrow")) && !!z.closest(".bildschirm");
  };
  window.addEventListener("keydown", (e) => {
    if (gehoertDerSeite(e)) return;
    // Strg ist der Schubhebel zurück: Browser-Kürzel (Strg+S, Strg+D, Strg+R …) sollen im Flug nicht dazwischenfunken
    if (e.ctrlKey && schubAn && relevant.has(e.code) && !document.querySelector(".bildschirm:not([hidden])")) e.preventDefault();
    if (relevant.has(e.code)) {
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if ((e.code === "KeyQ" || e.code === "KeyE") && !e.repeat) fordereRolle(e.code === "KeyQ" ? -1 : 1);
      if (e.code === "KeyR" && !e.repeat) fordereLooping();
      if (e.code === "KeyT" && !e.repeat && aufTornadoRuf) aufTornadoRuf();   // Tornado-Ruf (Claude 13.12.)
      if (e.code === "KeyG" && !e.repeat && aufGreifen) aufGreifen();         // Greifen (Claude 23.12.2026)
      if (e.code === "KeyV" && !e.repeat && aufAnsicht) aufAnsicht();         // Ego-Ansicht an/aus (Claude 25.12.2026)
      if (e.code === "KeyP") { if (e.repeat) return; onPause && onPause(); return; }
      if (e.code === "Escape") {
        if (mausAktiv) { beendeZeigersperre(); return; }
        onPause && onPause(); return;
      }
      tasten.add(e.code);
    }
  });
  window.addEventListener("keyup", (e) => tasten.delete(e.code));
  window.addEventListener("keydown", (e) => { if (schubAn && (e.code === "ControlLeft" || e.code === "ControlRight" || e.code === "KeyC") && !gehoertDerSeite(e)) tasten.add(e.code); });
  // Strg+W schließt den Tab und lässt sich nicht abfangen – solange Strg gedrückt ist, fragt der Browser wenigstens nach
  window.addEventListener("beforeunload", (e) => { if (schubAn && (tasten.has("ControlLeft") || tasten.has("ControlRight")) && !document.querySelector(".bildschirm:not([hidden])")) { e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("wheel", (e) => { if (schubAn && !document.querySelector(".bildschirm:not([hidden])")) setzeSchub(schub - Math.sign(e.deltaY) * 0.05); }, { passive: true });
  window.addEventListener("blur", () => tasten.clear());

  // ---------------------------------------------------------------- Maus (optional)
  let zeigersperreBis = 0;     // kurz nach Sperre-Signal Clicks ignoriern
  let maustasteSpucken = false; // linke Maustaste halten (mit Zeigersperre)
  leinwand.addEventListener("mousedown", (e) => {
    if (!mausAktiv) return;
    if (e.button === 0) maustasteSpucken = true;
    if (e.button === 2) fordereLooping();   // Rechtsklick = Looping
  });
  // Rechtsklick-Menü unterdrücken (sonst stört es bei Zeigersperre)
  leinwand.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) maustasteSpucken = false;
  });
  leinwand.addEventListener("click", () => {
    if (performance.now() < zeigersperreBis) return;   // Release-Click ignorieren
    if (!mausAktiv && !istTouchGeraet()) {
      zeigersperreBis = performance.now() + 400;
      leinwand.requestPointerLock?.();
    }
  });
  document.addEventListener("pointerlockchange", () => {
    mausAktiv = document.pointerLockElement === leinwand;
    if (mausAktiv) zeigersperreBis = performance.now() + 400;
    aufZeigersperre && aufZeigersperre(mausAktiv);
  });
  document.addEventListener("mousemove", (e) => {
    if (!mausAktiv) return;
    // Claude 12.12.: Mausweg aufsummieren (260 px = voller Ausschlag) – wie ein gedachter Knüppel, der in
    // aktuelleEingabe() zur Mitte zurückfedert. Vorher galt nur der letzte Einzelschritt: die Wirkung hing von der
    // Abtastrate der Maus ab, und der letzte Wert blieb nach dem Anhalten stehen (Drache driftete).
    eingabe.kurve = THREE_Klammer(eingabe.kurve - e.movementX / 260);
    eingabe.nicken = THREE_Klammer(eingabe.nicken - e.movementY / 260); // Maus hoch = hoch nicken
  });

  function THREE_Klammer(v) { return Math.max(-1, Math.min(1, v)); }

  function beendeZeigersperre() { document.exitPointerLock?.(); }

  // ---------------------------------------------------------------- Touch
  const touchUi = document.getElementById("touch-ui");
  const knueppelBasis = document.getElementById("knueppel-basis");
  const knueppelGriff = document.getElementById("knueppel-griff");

  const zeigeTouch = () => { touchUi.style.display = "block"; document.body.classList.add("touch"); };
  if (istTouchGeraet()) zeigeTouch();
  else window.addEventListener("pointerdown", function erster(e) { if (e.pointerType !== "touch") return; window.removeEventListener("pointerdown", erster, true); zeigeTouch(); }, true);

  // Steuerknüppel (Linke Hand) – Mehrfingerfähig über Pointer-IDs
  let knueppelZeiger = null;
  function knueppelStart(e) {
    knueppelZeiger = e.pointerId;
    knueppelBasis.setPointerCapture(e.pointerId);
    knueppelBewege(e);
  }
  function knueppelBewege(e) {
    if (e.pointerId !== knueppelZeiger) return;
    const rect = knueppelBasis.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    let dx = (e.clientX - cx) / (rect.width / 2);
    let dy = (e.clientY - cy) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    touch.knueppelKurve = THREE_Klammer(-dx); // links = +1 wie Tastatur/Maus
    touch.knueppelNicken = THREE_Klammer(-dy);
    knueppelGriff.style.transform = `translate(calc(-50% + ${dx * 34}px), calc(-50% + ${dy * 34}px))`;
  }
  function knueppelEnde(e) {
    if (e.pointerId !== knueppelZeiger) return;
    knueppelZeiger = null;
    touch.knueppelKurve = 0; touch.knueppelNicken = 0;
    knueppelGriff.style.transform = "translate(-50%, -50%)";
  }
  knueppelBasis.addEventListener("pointerdown", knueppelStart);
  knueppelBasis.addEventListener("pointermove", knueppelBewege);
  knueppelBasis.addEventListener("pointerup", knueppelEnde);
  knueppelBasis.addEventListener("pointercancel", knueppelEnde);

  // Rechte Hand: Knöpfe
  function bindeKnopf(id, setze) {
    const el = document.getElementById(id);
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); el.classList.add("aktiv"); setze(true, e); });
    const lose = (e) => { el.classList.remove("aktiv"); setze(false, e); };
    el.addEventListener("pointerup", lose);
    el.addEventListener("pointercancel", lose);
    el.addEventListener("pointerleave", lose);
  }
  bindeKnopf("knopf-boost", (an) => { touch.boost = an; });

  // Schubhebel: Ziehen setzt den Wert, er bleibt nach dem Loslassen stehen (kein Zurückfedern)
  const hebel = document.getElementById("schubhebel"), hebelGriff = document.getElementById("schub-griff");
  let hebelZeiger = null;
  function hebelSetzeAus(e) {
    const r = hebel.getBoundingClientRect();
    setzeSchub(1 - (e.clientY - r.top - 18) / (r.height - 36));
  }
  if (hebel) {
    hebel.addEventListener("pointerdown", (e) => { e.preventDefault(); hebelZeiger = e.pointerId; hebel.setPointerCapture(e.pointerId); hebelSetzeAus(e); });
    hebel.addEventListener("pointermove", (e) => { if (e.pointerId === hebelZeiger) hebelSetzeAus(e); });
    const los = (e) => { if (e.pointerId === hebelZeiger) hebelZeiger = null; };
    hebel.addEventListener("pointerup", los); hebel.addEventListener("pointercancel", los);
  }
  function setzeSchub(v) {
    schub = Math.max(0, Math.min(1, v));
    if (hebelGriff) hebelGriff.style.bottom = `calc(${(schub * 100).toFixed(1)}% - ${(schub * 36).toFixed(1)}px)`;
    if (hebel) hebel.dataset.bereich = schub < SCHUB_SCHWEBEN ? "schweben" : schub >= SCHUB_BOOST ? "boost" : "normal";
  }
  function setzeSchubhebel(an) {
    schubAn = !!an;
    document.body.classList.toggle("schubhebel", schubAn);
    setzeSchub(schub);
  }
  bindeKnopf("knopf-spucken", (an) => { touch.spucken = an; });
  bindeKnopf("knopf-rolle-l", (an) => { touch.rolle = an ? -1 : 0; if (an) fordereRolle(-1); });
  bindeKnopf("knopf-rolle-r", (an) => { touch.rolle = an ? 1 : 0; if (an) fordereRolle(1); });
  bindeKnopf("knopf-looping", (an) => { touch.looping = an; if (an) fordereLooping(); });
  bindeKnopf("knopf-ansicht", (an) => { if (an && aufAnsicht) aufAnsicht(); });
  bindeKnopf("knopf-pause", (an) => { if (an && onPause) onPause(); });   // Handy: Pause (wie P/Esc)

  // Hochformat-Hinweis (Spiel bleibt bedienbar)
  const hinweis = document.getElementById("hochformat-hinweis");
  function pruefeAusrichtung() {
    const hoch = window.innerHeight > window.innerWidth && istTouchGeraet();
    hinweis.style.display = hoch ? "flex" : "none";
  }
  pruefeAusrichtung();
  window.addEventListener("resize", pruefeAusrichtung);
  hinweis.addEventListener("click", () => { hinweis.style.display = "none"; });

  // ---------------------------------------------------------------- Gamepad (Claude 12.12.)
  // Übliche Belegung: linker Stick = Nase/Kurve, A = Spucken, LB/RB = Rolle, Y = Looping, RT/LT = Schubhebel vor/zurück
  // (ohne Schubhebel-Steuerung: RT = Boost), B = Abheben am Katapult, Start = Pause.
  const pad = { nicken: 0, kurve: 0, spucken: false, boost: false, schubRate: 0, rolle: 0, looping: false };
  const padVorher = {}; let padRolle = 0, padZeit = -1e9, tastenZeit = 0;      // zuletzt gedrückte Rollrichtung; womit wird gerade gespielt?
  window.addEventListener("keydown", () => { tastenZeit = performance.now(); });
  function liesPad() {
    pad.nicken = 0; pad.kurve = 0; pad.spucken = false; pad.boost = false; pad.schubRate = 0; pad.rolle = 0; pad.looping = false;
    let liste = null;
    try { liste = navigator.getGamepads ? navigator.getGamepads() : null; } catch { liste = null; }
    if (!liste) return;
    for (const g of liste) {
      if (!g || !g.connected || !g.buttons || g.buttons.length < 4) continue;
      const tot = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const b = (i) => !!(g.buttons[i] && g.buttons[i].pressed);
      const w = (i) => (g.buttons[i] ? g.buttons[i].value || (g.buttons[i].pressed ? 1 : 0) : 0);
      const flanke = (i) => { const jetzt = b(i), vor = padVorher[g.index + ":" + i]; padVorher[g.index + ":" + i] = jetzt; return jetzt && !vor; };
      pad.kurve += -tot(g.axes[0] || 0);
      pad.nicken += -tot(g.axes[1] || 0);
      if (b(0)) pad.spucken = true;
      if (w(7) > 0.5 && !schubAn) pad.boost = true;
      pad.schubRate += w(7) - w(6);
      if (flanke(4)) { padRolle = -1; fordereRolle(-1); }
      if (flanke(5)) { padRolle = 1; fordereRolle(1); }
      if (b(4) && b(5)) pad.rolle = padRolle; else if (b(4)) pad.rolle = -1; else if (b(5)) pad.rolle = 1;      // beide: der zuletzt gedrückte zählt (Ringen im Griff)
      if (g.buttons.some(x => x.pressed) || Math.abs(g.axes[0] || 0) > 0.3 || Math.abs(g.axes[1] || 0) > 0.3) padZeit = performance.now();
      if (flanke(3)) fordereLooping();
      if (b(3)) pad.looping = true;
      if (flanke(1) && aufAbheben) aufAbheben();
      if (flanke(2) && aufTornadoRuf) aufTornadoRuf();   // X: Tornado-Ruf
      if (flanke(11) && aufGreifen) aufGreifen();        // rechter Stick gedrückt: Greifen
      if (flanke(8) && aufAnsicht) aufAnsicht();         // View/Select: Ego-Ansicht
      if (flanke(9) && onPause) onPause();
    }
  }
  // Start-Knopf muss auch in der Pause wirken (dort fragt niemand die Eingabe ab)
  let letztesPadLesen = 0;
  setInterval(() => { if (performance.now() - letztesPadLesen > 150) liesPad(); }, 120);

  // ---------------------------------------------------------------- Aggregation
  function aktuelleEingabe() {
    if (ueberschreibung) return ueberschreibung;
    letztesPadLesen = performance.now();
    liesPad();

    let nicken = 0, kurve = 0, rolle = 0;
    if (tasten.has("KeyW") || tasten.has("ArrowUp")) nicken += 1;
    if (tasten.has("KeyS") || tasten.has("ArrowDown")) nicken -= 1;
    if (tasten.has("KeyA") || tasten.has("ArrowLeft")) kurve += 1;
    if (tasten.has("KeyD") || tasten.has("ArrowRight")) kurve -= 1;
    if (tasten.has("KeyQ")) rolle -= 1;
    if (tasten.has("KeyE")) rolle += 1;
    if (rolle === 0) rolle = touch.rolle;
    if (rolle === 0) rolle = pad.rolle;
    if (rolle === 0 && rollePuffer !== 0 && performance.now() < rollePufferBis) rolle = rollePuffer;
    const nickRoh = nicken + touch.knueppelNicken + (mausAktiv ? eingabe.nicken : 0) + pad.nicken;
    const looping = tasten.has("KeyR") || touch.looping || pad.looping ||
      (loopingPuffer && performance.now() < loopingPufferBis);

    // Schubhebel per Tastatur: Umschalt schiebt vor, Strg zieht zurück (Hebel bleibt stehen)
    const jetzt = performance.now(), dtS = Math.min(0.1, (jetzt - letzteSchubZeit) / 1000); letzteSchubZeit = jetzt;
    // Maus-Knüppel federt zurück (Halbwert ~0,25 s)
    if (mausAktiv) { const f = Math.exp(-dtS * 2.8); eingabe.kurve *= f; eingabe.nicken *= f; }
    else { eingabe.kurve = 0; eingabe.nicken = 0; }
    if (schubAn) {
      if (tasten.has("ShiftLeft") || tasten.has("ShiftRight")) setzeSchub(schub + dtS * 0.7);
      if (tasten.has("ControlLeft") || tasten.has("ControlRight") || tasten.has("KeyC")) setzeSchub(schub - dtS * 0.7);
      if (pad.schubRate) setzeSchub(schub + dtS * 0.7 * Math.max(-1, Math.min(1, pad.schubRate)));
    }
    return {
      // Nicken: +"hoch". Tastatur W = hoch (+1). Mausbewegung relativ: Maus nach vorn = hoch.
      // "Flugzeug" kehrt Tastatur, Knüppel und Maus um (Knüppel ziehen = steigen).
      nicken: THREE_Klammer(flugzeug ? -nickRoh : nickRoh),
      kurve: THREE_Klammer(kurve + touch.knueppelKurve + (mausAktiv ? eingabe.kurve : 0) + pad.kurve),
      rolle, rollNr, rollSeite, nickenRoh: THREE_Klammer(nickRoh),      // nickenRoh: Zielkreis am Katapult, ohne „wie Flugzeug“
      boost: schubAn ? false : (tasten.has("ShiftLeft") || tasten.has("ShiftRight") || touch.boost || pad.boost),
      ...(schubAn ? { schub } : {}),
      spucken: tasten.has("Space") || touch.spucken || maustasteSpucken || pad.spucken,
      looping,
    };
  }

  function setzeUeberschreibung(obj) { ueberschreibung = obj ? { ...obj } : null; }
  function setzeFlugzeug(an) { flugzeug = !!an; }
  function holeFlugzeug() { return flugzeug; }

  return {
    amPad: () => padZeit > tastenZeit,          // für die Tastenhinweise
    aktuelleEingabe, beendeZeigersperre, setzeUeberschreibung, istTouch: istTouchGeraet(),
    verbraucheRollePuffer, verbraucheLoopingPuffer, setzeFlugzeug, holeFlugzeug,
    setzeSchubhebel, setzeSchub, holeSchub: () => schub, schubhebelAn: () => schubAn,
  };
}