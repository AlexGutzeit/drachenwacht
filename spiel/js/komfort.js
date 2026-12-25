// komfort.js – Claude 12.12.2026: Dinge rund ums Spiel, die nichts an den Regeln ändern:
// Fehleranzeige (statt eingefrorenem Bild), Vollbild, Bildschirm wach halten, Radar/Kompass.

// ---------------------------------------------------------------- Fehleranzeige
/** Zeigt EINMAL einen Kasten mit „Seite neu laden“, wenn die Seite abstürzt oder das Gerät die Grafik anhält.
 *  Vorher blieb in beiden Fällen einfach das Bild stehen. */
export function installiereFehlerAnzeige(leinwand) {
  let gezeigt = false;
  function zeige(titel, text) {
    if (gezeigt) return;
    gezeigt = true;
    const k = document.createElement("div");
    k.id = "fehler-kasten";
    k.setAttribute("role", "alert");
    const h = document.createElement("b"); h.textContent = titel;
    const p = document.createElement("span"); p.textContent = text;
    const neu = document.createElement("button"); neu.textContent = "Seite neu laden";
    neu.addEventListener("click", () => location.reload());
    const zu = document.createElement("button"); zu.textContent = "Weiter"; zu.className = "leise";
    zu.addEventListener("click", () => k.remove());
    k.append(h, p, neu, zu);
    document.body.appendChild(k);
  }
  let fehlerZahl = 0;
  window.addEventListener("error", (e) => {
    // Lade-Fehler einzelner Dateien (Bilder) haben kein e.error – nur echte Skriptfehler zählen, und erst der dritte
    // binnen kurzer Zeit (ein einzelner Ausrutscher friert das Spiel nicht ein)
    if (!e.error) return;
    if (++fehlerZahl >= 3) zeige("Im Spiel ist ein Fehler aufgetreten.", "Wenn das Bild steht oder etwas nicht mehr reagiert, hilft Neuladen.");
    setTimeout(() => { fehlerZahl = Math.max(0, fehlerZahl - 1); }, 5000);
  });
  if (leinwand) {
    leinwand.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      zeige("Das Gerät hat die Grafik angehalten.", "Das passiert bei knappem Speicher oder nach langer Pause im Hintergrund.");
    });
  }
  return { zeige };
}

// ---------------------------------------------------------------- Vollbild
/** Knöpfe schalten das Vollbild um; wo der Browser es nicht kann (iPhone), verschwinden sie. */
export function installiereVollbild(knoepfe) {
  const wurzel = document.documentElement;
  const kann = !!(wurzel.requestFullscreen || wurzel.webkitRequestFullscreen);
  const an = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function zeige() {
    for (const k of knoepfe) {
      if (!k) continue;
      k.hidden = !kann;
      k.setAttribute("aria-checked", String(an()));
      k.textContent = k.dataset.kurz ? (an() ? "An" : "Aus") : (an() ? "Vollbild verlassen" : "Vollbild");
    }
  }
  async function schalte() {
    try {
      if (an()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        await (wurzel.requestFullscreen || wurzel.webkitRequestFullscreen).call(wurzel, { navigationUI: "hide" });
        // Handy: quer festhalten, wo es geht (Android) – Fehler egal
        try { await screen.orientation.lock("landscape"); } catch { /* nicht überall erlaubt */ }
      }
    } catch { /* abgelehnt */ }
    zeige();
  }
  for (const k of knoepfe) if (k) k.addEventListener("click", schalte);
  document.addEventListener("fullscreenchange", zeige);
  document.addEventListener("webkitfullscreenchange", zeige);
  zeige();
  return { kann, schalte };
}

// ---------------------------------------------------------------- Bildschirm wach halten
/** Solange gespielt oder im Raum gewartet wird, soll das Handy nicht einschlafen (sonst trennt der Server). */
export function erzeugeWachhalter() {
  let sperre = null, gewollt = false;
  async function hole() {
    if (!gewollt || sperre || !("wakeLock" in navigator) || document.hidden) return;
    try {
      sperre = await navigator.wakeLock.request("screen");
      sperre.addEventListener("release", () => { sperre = null; });
    } catch { sperre = null; }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) hole(); });
  return {
    setze(an) {
      if (an === gewollt) return;
      gewollt = an;
      if (an) hole();
      else if (sperre) { try { sperre.release(); } catch { /* egal */ } sperre = null; }
    },
    aktiv: () => !!sperre,
  };
}

// ---------------------------------------------------------------- Radar / Kompass
/** Kleines Rundbild oben rechts: Blickrichtung zeigt nach oben, „N“ wandert am Rand mit. Darauf Stadt, eigenes Nest,
 *  große Quelle, Katapult, Ei, Gefährten, Tornados und der Aufschlagpunkt eines Feuerballs. Gegner zeigt es NICHT.
 *  Welt: +Z ist „vorn“ bei yaw 0, +X liegt dann LINKS; Norden = −Z (wie die Ansagen „Aufschlag … m Südost“). */
export function erzeugeRadar(canvas, { reichweite = 520 } = {}) {
  if (!canvas) return { zeichne() {}, zeige() {} };
  const g = canvas.getContext("2d");
  let groesse = 0;
  function passeAn() {
    const css = canvas.clientWidth || 96;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (Math.round(css * dpr) !== groesse) { groesse = Math.round(css * dpr); canvas.width = groesse; canvas.height = groesse; }
  }
  const FARBE = { wasser: "#5ec8f0", feuer: "#ff8a3c" };
  function zeichne({ pos, yaw, punkte, zeit }) {
    if (canvas.hidden || !g) return;
    passeAn();
    const R = groesse / 2, r = R - 3 * (groesse / 96);
    const e = groesse / 96;                     // Einheit (bei 96 px Kantenlänge = 1)
    g.clearRect(0, 0, groesse, groesse);
    g.save();
    g.translate(R, R);
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = "rgba(8,18,30,0.55)"; g.fill();
    g.lineWidth = 1.5 * e; g.strokeStyle = "rgba(160,210,230,0.7)"; g.stroke();
    // Entfernungsring auf halber Reichweite
    g.beginPath(); g.arc(0, 0, r * 0.5, 0, Math.PI * 2); g.strokeStyle = "rgba(160,210,230,0.18)"; g.lineWidth = e; g.stroke();
    const s = Math.sin(yaw), c = Math.cos(yaw);
    /** Welt-Versatz → Bild (rechts = +x, oben = −y), am Rand geklemmt */
    const ort = (dx, dz, rand = 0.9) => {
      let bx = -dx * c + dz * s, by = dx * s + dz * c;     // rechts, vorn
      const d = Math.hypot(bx, by) / reichweite;
      const f = d > rand ? rand / d : 1;
      return [bx / reichweite * f * r, -by / reichweite * f * r, d > rand];
    };
    // Norden (−Z)
    {
      const [nx, ny] = ort(0, -reichweite * 10, 1);
      g.fillStyle = "#e8f4fa"; g.font = `bold ${11 * e}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("N", nx * 0.86, ny * 0.86);
    }
    for (const p of punkte) {
      const [x, y, fern] = ort(p.x - pos.x, p.z - pos.z);
      g.globalAlpha = fern ? 0.6 : 1;
      const k = (p.klein ? 0.7 : 1) * e;
      if (p.art === "stadt") {
        g.fillStyle = "#f0e6d0";
        g.fillRect(x - 3.5 * k, y - 1 * k, 7 * k, 5 * k);
        g.beginPath(); g.moveTo(x - 5 * k, y - 1 * k); g.lineTo(x, y - 6 * k); g.lineTo(x + 5 * k, y - 1 * k); g.closePath(); g.fill();
      } else if (p.art === "nest") {
        g.fillStyle = FARBE[p.team] || "#fff";
        g.beginPath(); g.moveTo(x, y - 5 * k); g.lineTo(x + 4.5 * k, y + 4 * k); g.lineTo(x - 4.5 * k, y + 4 * k); g.closePath(); g.fill();
        g.strokeStyle = "#0a1420"; g.lineWidth = e; g.stroke();
      } else if (p.art === "quelle") {
        g.fillStyle = FARBE[p.team] || "#fff";
        g.beginPath(); g.arc(x, y, 4 * k, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(255,255,255,0.85)"; g.beginPath(); g.arc(x - 1.2 * k, y - 1.2 * k, 1.3 * k, 0, Math.PI * 2); g.fill();
      } else if (p.art === "katapult") {
        g.strokeStyle = p.bereit ? "#ffd27a" : "#9a8a70"; g.lineWidth = 2 * e;
        g.strokeRect(x - 3.5 * k, y - 3.5 * k, 7 * k, 7 * k);
        g.beginPath(); g.moveTo(x - 3.5 * k, y + 3.5 * k); g.lineTo(x + 3.5 * k, y - 3.5 * k); g.stroke();
      } else if (p.art === "ei") {
        g.fillStyle = "#ffd94a";
        g.beginPath(); g.ellipse(x, y, 3.4 * k, 4.6 * k, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#7a5a00"; g.lineWidth = e; g.stroke();
      } else if (p.art === "freund") {
        g.fillStyle = FARBE[p.team] || "#fff";
        g.beginPath(); g.arc(x, y, 2.4 * e, 0, Math.PI * 2); g.fill();
      } else if (p.art === "tornado") {
        g.strokeStyle = FARBE[p.team] || "#fff"; g.lineWidth = 1.6 * e;
        const dreh = (zeit || 0) * 4;
        g.beginPath(); g.arc(x, y, 4.2 * e, dreh, dreh + 4.2); g.stroke();
        g.beginPath(); g.arc(x, y, 2 * e, dreh + 2, dreh + 5.5); g.stroke();
      } else if (p.art === "einschlag") {
        g.strokeStyle = (Math.floor((zeit || 0) * 4) % 2) ? "#ff4030" : "#ffd27a"; g.lineWidth = 2.2 * e;
        g.beginPath(); g.moveTo(x - 4 * e, y - 4 * e); g.lineTo(x + 4 * e, y + 4 * e); g.moveTo(x + 4 * e, y - 4 * e); g.lineTo(x - 4 * e, y + 4 * e); g.stroke();
      }
    }
    g.globalAlpha = 1;
    // eigener Drache: Pfeil nach oben in der Mitte
    g.fillStyle = "#ffffff";
    g.beginPath(); g.moveTo(0, -6 * e); g.lineTo(4.2 * e, 5 * e); g.lineTo(0, 2.4 * e); g.lineTo(-4.2 * e, 5 * e); g.closePath(); g.fill();
    g.restore();
  }
  return { zeichne, zeige: (an) => { canvas.hidden = !an; } };
}

// ---------------------------------------------------------------- Zurück-Taste (Handy)
/** Alex 12.12.: Die Zurück-Taste des Handys verließ mitten im Spiel sofort die Seite. Jetzt wirkt sie wie die
 *  Pause-Taste (einmal = Pause, noch einmal = weiter) bzw. geht in Unterseiten eine Ebene zurück; die Seite verlässt
 *  sie erst vom Hauptmenü aus. Was „zurück“ jeweils heißt, bestimmt der Aufrufer (zurueck()).
 *  Technik: Solange man NICHT im Hauptmenü ist, liegen bis zu SOLL zusätzliche Einträge im Browser-Verlauf. Die
 *  Zurück-Taste verbraucht je einen (Ereignis „popstate“), und wir führen stattdessen zurueck() aus.
 *  Wichtig (Chrome überspringt Einträge, die eine Seite OHNE Fingertipp anlegt): Einträge entstehen nur direkt nach
 *  einem ECHTEN Tipp/Klick/Tastendruck (isTrusted) und höchstens einer je Geste. Beim Spielen füllt jedes Loslassen
 *  des Fingers den Vorrat wieder auf; vier Stück reichen für Pause–weiter–Pause–weiter ganz ohne Berührung dazwischen.
 *  Erst ein fünfter Druck ohne jede Berührung würde die Seite verlassen. */
export function installiereZurueckTaste({ istHauptmenue, zurueck }) {
  const SOLL = 4;
  const marke = (st) => (st && +st.drachenwacht) || 0;   // jeder Zusatz-Eintrag trägt seine Nummer (1…SOLL), der Grundeintrag 0
  let tiefe = marke(history.state);                      // nach „Neu laden“ liegen sie evtl. noch da
  let selbst = false;                                    // das nächste popstate haben wir selbst ausgelöst
  const haupt = () => { try { return !!istHauptmenue(); } catch { return true; } };
  /** Zurück im Hauptmenü: Zusatz-Einträge herausnehmen, damit EIN Druck die Seite verlässt. */
  function raeumeAuf() {
    if (!haupt() || tiefe <= 0 || selbst) return;
    const n = tiefe; tiefe = 0; selbst = true;
    // käme (aus welchem Grund auch immer) kein popstate, bliebe „selbst“ sonst für immer stehen und nichts ginge mehr
    setTimeout(() => { selbst = false; }, 1500);
    // Claude 25.12.: Fiel das Neuladen genau mit einem frischen Eintrag zusammen (F5 loslassen!), zählte Chrome bei history.go(-n) einen Schritt zu weit und verließ das Spiel.
    // Deshalb den Grundeintrag über seinen Schlüssel ansteuern; gibt es keinen, bleibt alles liegen. Ältere Browser ohne diese Schnittstelle zählen weiter.
    try {
      const nav = window.navigation;
      if (nav?.traverseTo && nav.currentEntry) {
        const hier = nav.currentEntry.index, ziel = nav.entries().slice(Math.max(0, hier - n), hier).find(e => e.sameDocument);      // ein Eintrag kann beim Neuladen verloren gehen: dann der früheste, der noch zum Spiel gehört
        if (!ziel) { selbst = false; return; }
        const r = nav.traverseTo(ziel.key); r.committed.catch(() => { selbst = false; }); r.finished.catch(() => {});
      } else history.go(-n);
    } catch { selbst = false; }
  }
  /** Nach einer Nutzergeste: einen Eintrag nachlegen (bis SOLL) bzw. im Hauptmenü aufräumen. */
  let zuletzt = -1e9;
  function nachGeste() {
    if (selbst) return;
    if (haupt()) { raeumeAuf(); return; }
    // ein Tipp löst „pointerup“ UND „click“ aus – trotzdem nur EIN Eintrag je Geste (den zweiten würde Chrome überspringen)
    const jetzt = performance.now();
    if (jetzt - zuletzt < 300) return;
    if (tiefe < SOLL) { zuletzt = jetzt; try { history.pushState({ drachenwacht: tiefe + 1 }, ""); tiefe++; } catch { /* gesperrter Rahmen */ } }
  }
  window.addEventListener("popstate", (ev) => {
    // Claude 13.12. (Nachprüfung): Die Tiefe steht im Eintrag selbst – nicht „eins abziehen“. So stimmt die Zählung
    // auch, wenn der Browser Einträge überspringt, und die VORWÄRTS-Taste (ebenfalls ein popstate!) wird erkannt:
    // vorher zählte sie als „Zurück“ und schaltete die Pause um.
    const vorher = tiefe;
    tiefe = marke(ev.state);
    if (selbst) { selbst = false; return; }
    if (tiefe >= vorher) return;                       // vorwärts (oder kein Schritt zurück): nichts tun
    if (haupt()) { raeumeAuf(); return; }
    try { zurueck(); } catch (e) { console.error("Zurück-Taste:", e); }
    setTimeout(raeumeAuf, 0);
  });
  for (const art of ["click", "pointerup", "keyup"]) {
    window.addEventListener(art, (ev) => { if (ev.isTrusted) setTimeout(nachGeste, 0); }, true);
  }
  setTimeout(raeumeAuf, 0);
  return { tiefe: () => tiefe };
}
