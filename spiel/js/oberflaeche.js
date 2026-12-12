// oberflaeche.js – HUD, Start-/Pause-Bildschirm, FPS-Anzeige, Qualitätsstufe.

export function erzeugeOberflaeche() {
  const el = {
    start: document.getElementById("start-bildschirm"),
    pause: document.getElementById("pause-bildschirm"),
    hud: document.getElementById("hud"),
    stadtProzent: document.getElementById("stadt-prozent"),
    stadtFill: document.getElementById("stadt-balken-fill"),
    boostFill: document.getElementById("boost-balken-fill"),
    tankText: document.getElementById("tank-text"),
    tankFill: document.getElementById("tank-balken-fill"),
    hudWurzel: document.getElementById("hud"),
    fps: document.getElementById("fps-anzeige"),
    startKnopf: document.getElementById("start"),
    weiterKnopf: document.getElementById("weiter"),
    einstellungen: document.getElementById("einstellungen-bildschirm"),
    einstellungenKnopf: document.getElementById("einstellungen"),
    einstellungenPauseKnopf: document.getElementById("einstellungen-pause"),
    einstellungenZurueck: document.getElementById("einstellungen-zurueck"),
    anleitung: document.getElementById("anleitung-bildschirm"),
    schalterFlugzeug: document.getElementById("schalter-flugzeug"),
    schalterZielhilfe: document.getElementById("schalter-zielhilfe"),
    lebenFill: document.getElementById("leben-balken-fill"),
    trefferBlende: document.getElementById("treffer-blende"),
    trefferZeichen: document.getElementById("treffer-zeichen"),
    abschussMeldungen: document.getElementById("abschuss-meldungen"),
    einstiegAnzeige: document.getElementById("einstieg-anzeige"),
    hinweisAnzeige: document.getElementById("hinweis-anzeige"),
    feindBalkenWurzel: document.getElementById("feind-balken-wurzel"),
    nestHinweis: document.getElementById("nest-hinweis"),
    katapultAnzeige: document.getElementById("katapult-anzeige"),
    katapultAbbrechen: document.getElementById("katapult-abbrechen"),
    // Etappe 4: Modus „Kampf um die Stadt“
    rundenZeit: document.getElementById("runden-zeit"),
    ende: document.getElementById("ende-bildschirm"),
    endeTitel: document.getElementById("ende-titel"),
    endeText: document.getElementById("ende-text"),
    endeStats: document.getElementById("ende-stats"),
    endeNochMalKnopf: document.getElementById("ende-nochmal"),
    endeHauptmenueKnopf: document.getElementById("ende-hauptmenue"),
    startStadtKnopf: document.getElementById("start-stadt"),
    pauseWertung: document.getElementById("pause-wertung"),
    endeWertung: document.getElementById("ende-wertung"),
    teamKnopfe: {
      wasser: document.getElementById("team-wasser"),
      feuer: document.getElementById("team-feuer"),
    },
    schwierigkeitKnopfe: {
      leicht: document.getElementById("sw-leicht"),
      normal: document.getElementById("sw-normal"),
      schwer: document.getElementById("sw-schwer"),
    },
    // Etappe 5b: Rundenlänge + Tornado-Ladebalken
    dauerKnopfe: [5, 10, 15, 20, 30].map(m => ({
      min: m, knopf: document.getElementById("dauer-" + m),
    })).filter(x => x.knopf),
    tornadoAnzeige: document.getElementById("tornado-anzeige"),
    // Etappe 5e: Modus-Wahl + TDM-HUD
    tdmStand: document.getElementById("tdm-stand"),
    tdmEinstellungen: document.getElementById("tdm-einstellungen"),
    dauerZeile: document.getElementById("dauer-zeile"),
    modusKnopfe: {
      stadt: document.getElementById("modus-stadt"),
      tdm: document.getElementById("modus-tdm"),
      ei: document.getElementById("modus-ei"),
    },
    tdmZielKnopfe: {
      10: document.getElementById("tdm-ziel-10"),
      20: document.getElementById("tdm-ziel-20"),
      30: document.getElementById("tdm-ziel-30"),
    },
    tdmStadtKnopf: document.getElementById("tdm-stadt"),
    // Etappe 5f: Goldenes Ei
    eiStand: document.getElementById("ei-stand"),
    eiPfeil: document.getElementById("ei-pfeil"),
    eiEinstellungen: document.getElementById("ei-einstellungen"),
    eiZielKnopfe: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({
      n, knopf: document.getElementById("ei-ziel-" + n),
    })).filter(x => x.knopf),
    eiZwischen: document.getElementById("ei-zwischen-bildschirm"),
    eiZwischenTitel: document.getElementById("ei-zwischen-titel"),
    eiZwischenText: document.getElementById("ei-zwischen-text"),
    eiWeiterKnopf: document.getElementById("ei-weiter"),
    eiZwischenHauptmenue: document.getElementById("ei-zwischen-hauptmenue"),
  };

  // Team-/Schwierigkeitswahl auf dem Startbildschirm
  let teamWahl = "wasser";
  let schwierigkeitWahl = "normal";
  function setzeTeamWahl(art) {
    teamWahl = art === "feuer" ? "feuer" : "wasser";
    for (const [a, k] of Object.entries(el.teamKnopfe)) {
      k.setAttribute("aria-checked", a === teamWahl ? "true" : "false");
    }
  }
  function setzeSchwierigkeit(s) {
    schwierigkeitWahl = ["leicht", "normal", "schwer"].includes(s) ? s : "normal";
    for (const [n, k] of Object.entries(el.schwierigkeitKnopfe)) {
      k.setAttribute("aria-checked", n === schwierigkeitWahl ? "true" : "false");
    }
  }
  setzeTeamWahl("wasser");
  setzeSchwierigkeit("normal");
  // Etappe 5b: Rundenlänge (5/10/15/20/30 min, Standard 5)
  let dauerWahl = 5;
  function setzeDauer(min) {
    dauerWahl = [5, 10, 15, 20, 30].includes(min) ? min : 5;
    for (const d of el.dauerKnopfe) {
      d.knopf.setAttribute("aria-checked", d.min === dauerWahl ? "true" : "false");
    }
  }
  for (const d of el.dauerKnopfe) {
    d.knopf.addEventListener("click", () => setzeDauer(d.min));
  }
  setzeDauer(5);
  el.teamKnopfe.wasser.addEventListener("click", () => setzeTeamWahl("wasser"));
  el.teamKnopfe.feuer.addEventListener("click", () => setzeTeamWahl("feuer"));
  for (const [n, k] of Object.entries(el.schwierigkeitKnopfe)) {
    k.addEventListener("click", () => setzeSchwierigkeit(n));
  }

  // ---- Etappe 5e: Modus-Wahl (Stadt / TDM / Ei) + TDM-Einstellungen
  let modusWahl = "stadt";        // "stadt" | "tdm" | "ei"
  let tdmZiel = 20;
  let tdmStadt = false;           // „Stadt zählt mit“ – Alex 10.12. abgeschafft (Knopf entfernt)
  // Etappe 5f: Runden-Ziel im Ei-Modus (1–9, Standard 3)
  let eiZiel = 3;
  function setzeEiZiel(n) {
    eiZiel = Math.max(1, Math.min(9, Math.round(n) || 3));
    for (const z of el.eiZielKnopfe) {
      if (z.knopf) z.knopf.setAttribute("aria-checked", String(z.n === eiZiel));
    }
  }
  for (const z of el.eiZielKnopfe) {
    z.knopf.addEventListener("click", () => setzeEiZiel(z.n));
  }
  setzeEiZiel(3);
  // Claude 12.12.: Startbildschirm in zwei Seiten – Hauptmenü und Einzelspieler-Wahl
  function zeigeStartSeite(seite) {
    const einzel = seite === "einzel";
    const menue = document.getElementById("start-menue");
    const wahl = document.getElementById("einzel-wahl");
    if (menue) menue.hidden = einzel;
    if (wahl) wahl.hidden = !einzel;
    if (el.start) el.start.scrollTop = 0;
  }
  const startSeite = () => (document.getElementById("einzel-wahl")?.hidden === false ? "einzel" : "menue");
  document.getElementById("einzelspieler")?.addEventListener("click", () => zeigeStartSeite("einzel"));
  document.getElementById("einzel-zurueck")?.addEventListener("click", () => zeigeStartSeite("menue"));
  window.addEventListener("keydown", (e) => {   // Esc auf der Einzelspieler-Wahl = Zurück
    if (e.code === "Escape" && el.start && !el.start.hidden && startSeite() === "einzel") zeigeStartSeite("menue");
  });

  // Einleitung auf dem Startbildschirm je Modus (Alex 12.12.)
  const MODUS_TEXT = {
    stadt: "Feuerdrachen wollen die Stadt niederbrennen, Wasserdrachen wollen sie retten. " +
      "Wähle dein Team – drei gegen drei, Seite an Seite mit zwei Gefährten. Löschen oder anzünden, Katapult, Tornado: " +
      "Am Ende zählt, ob noch mindestens die Hälfte der Stadt steht.",
    tdm: "Feuer gegen Wasser – drei gegen drei, Seite an Seite mit zwei Gefährten. Die Stadt ist diesmal nur Kulisse: " +
      "Es zählen allein die Abschüsse. Spucken, ausweichen, den eigenen Tornado aufladen: Wer zuerst das Ziel erreicht, " +
      "gewinnt – sonst nach 10 Minuten das Team mit mehr Abschüssen.",
    ei: "Auf dem Marktplatz liegt ein goldenes Drachenei. Schnapp es dir und bring es ins eigene Nest – " +
      "drei gegen drei, Seite an Seite mit zwei Gefährten. Der Träger ist langsamer und kann nicht boosten; " +
      "wird er abgeschossen, fällt das Ei herunter. Wer zuerst die eingestellten Rundensiege hat, gewinnt.",
  };
  function setzeModusWahl(m) {
    modusWahl = ["tdm", "ei"].includes(m) ? m : "stadt";
    if (el.modusKnopfe.stadt) el.modusKnopfe.stadt.setAttribute("aria-checked", String(modusWahl === "stadt"));
    if (el.modusKnopfe.tdm) el.modusKnopfe.tdm.setAttribute("aria-checked", String(modusWahl === "tdm"));
    if (el.modusKnopfe.ei) el.modusKnopfe.ei.setAttribute("aria-checked", String(modusWahl === "ei"));
    if (el.tdmEinstellungen) el.tdmEinstellungen.hidden = modusWahl !== "tdm";
    if (el.eiEinstellungen) el.eiEinstellungen.hidden = modusWahl !== "ei";
    if (el.dauerZeile) el.dauerZeile.hidden = modusWahl === "tdm";   // TDM: fest 10 min
    const g = document.getElementById("start-geschichte");
    if (g) g.textContent = MODUS_TEXT[modusWahl];
  }
  function setzeTdmZiel(z) {
    tdmZiel = [10, 20, 30].includes(z) ? z : 20;
    for (const [n, k] of Object.entries(el.tdmZielKnopfe)) {
      if (k) k.setAttribute("aria-checked", String(+n === tdmZiel));
    }
  }
  function setzeTdmStadt(an) {
    tdmStadt = !!an;
    if (el.tdmStadtKnopf) {
      el.tdmStadtKnopf.setAttribute("aria-checked", String(tdmStadt));
      el.tdmStadtKnopf.textContent = tdmStadt ? "An" : "Aus";
    }
  }
  el.modusKnopfe.stadt?.addEventListener("click", () => setzeModusWahl("stadt"));
  el.modusKnopfe.tdm?.addEventListener("click", () => setzeModusWahl("tdm"));
  el.modusKnopfe.ei?.addEventListener("click", () => setzeModusWahl("ei"));
  for (const [n, k] of Object.entries(el.tdmZielKnopfe)) {
    k?.addEventListener("click", () => setzeTdmZiel(+n));
  }
  el.tdmStadtKnopf?.addEventListener("click", () => setzeTdmStadt(!tdmStadt));
  setzeModusWahl("stadt");
  setzeTdmZiel(20);
  setzeTdmStadt(true);

  // Claude 12.12. (Alex): Bildraten-Anzeige als Einstellung (vorher nur mit ?fps=1); dahinter die laufende Grafikstufe
  let zeigeFps = new URLSearchParams(location.search).get("fps") === "1";
  let fpsZusatz = "", fpsText = "";
  if (zeigeFps) el.fps.hidden = false;
  function setzeFpsAnzeige(an) { zeigeFps = !!an; el.fps.hidden = !zeigeFps; }
  function setzeFpsZusatz(text) { fpsZusatz = text || ""; }

  // Claude 12.12.: Kurz-Steuerhilfe auf dem Startbildschirm entfernt (Alex: steht in der Anleitung)

  // Kurzer Hinweis (z. B. „zu tief für Looping“), blendet nach ~1,6 s aus
  let hinweisBis = 0;
  function zeigeHinweis(text) {
    el.hinweisAnzeige.textContent = text;
    el.hinweisAnzeige.hidden = false;
    hinweisBis = performance.now() + 1600;
  }
  function pruefeHinweis() {
    if (!el.hinweisAnzeige.hidden && performance.now() > hinweisBis) {
      el.hinweisAnzeige.hidden = true;
    }
  }

  // Etappe 5a: großer Hinweis „Tippen oder Taste drücken zum Abheben“
  let nestHinweisAn = false;
  function zeigeNestHinweis(an) {
    an = !!an;
    if (an === nestHinweisAn) return;
    nestHinweisAn = an;
    if (el.nestHinweis) el.nestHinweis.hidden = !an;
  }

  // ---- Etappe 5a: Wertungstabelle (Pausen- und Ende-Bildschirm)
  /** Tabelle je Drache + Teamsummen + Rundenstand bauen (HTML-String). */
  /** Claude 12.12.: Text für HTML entschärfen – Spielernamen kommen im Mehrspieler von anderen Leuten
   *  (vorher roh eingesetzt: vier Namen zu je 16 Zeichen ergaben zusammen ausführbaren Code). */
  function esc(v) {
    return String(v === null || v === undefined ? "" : v).replace(/[&<>"'`]/g, (c) => "&#" + c.charCodeAt(0) + ";");
  }
  const zahl = (v) => (Number.isFinite(+v) ? String(Math.round(+v)) : "0");

  function baueWertungHtml(w) {
    if (!w || !w.zeilen || w.zeilen.length === 0) return "";
    const r = w.runde || {};
    // Claude 12.12.: Spalten je Modus – im TDM zählen keine Häuser, beim Ei das Ei
    const modus = r.modus || (w.tdm ? "tdm" : String(r.regel || "").startsWith("Goldenes Ei") ? "ei" : "stadt");
    const spalten = modus === "tdm" ? [["abschuesse", "Abschüsse"], ["tode", "Tode"]]
      : modus === "ei" ? [["abschuesse", "Abschüsse"], ["tode", "Tode"], ["eiAufgenommen", "Ei geholt"], ["eiAbgeliefert", "abgeliefert"]]
      : [["abschuesse", "Abschüsse"], ["tode", "Tode"], ["entzuendet", "entzündet"], ["geloescht", "gelöscht"]];
    const team = (t) => (t === "feuer" ? "feuer" : "wasser");
    let html = '<div class="wertung-rollo">' +
      '<table class="wertung-tabelle"><thead><tr>' +
      "<th>Drache</th><th>Team</th>" + spalten.map(s => `<th>${s[1]}</th>`).join("") + "</tr></thead><tbody>";
    for (const z of w.zeilen) {
      html += `<tr class="team-${team(z.team)}"><td class="wertung-name">${esc(z.name)}</td>` +
        `<td>${team(z.team) === "wasser" ? "Wasser" : "Feuer"}</td>` +
        spalten.map(s => `<td>${zahl(z[s[0]])}</td>`).join("") + "</tr>";
    }
    html += "</tbody><tfoot>";
    for (const t of ["wasser", "feuer"]) {
      const s = (w.teamsummen && w.teamsummen[t]) || {};
      html += `<tr class="team-${t} wertung-summe"><td>Summe ${t === "wasser" ? "Wasser" : "Feuer"}</td><td></td>` +
        spalten.map(sp => `<td>${zahl(s[sp[0]])}</td>`).join("") + "</tr>";
    }
    html += "</tfoot></table></div>";
    const rest = Math.max(0, Math.round(+r.zeitRest || 0));
    const m = Math.floor(rest / 60), s2 = rest % 60;
    const uhr = `⏳ ${m}:${String(s2).padStart(2, "0")}`;
    const erg = r.ergebnis ? ` · Ergebnis: <b>${ergebnisText(r.ergebnis)}</b>` : "";
    if (w.tdm) {
      const t = w.tdm;
      html += `<div class="wertung-stand"><b>Team-Death-Match:</b> ⚔ Wasser ${zahl(t.teamAbschuesse && t.teamAbschuesse.wasser)} : ` +
        `${zahl(t.teamAbschuesse && t.teamAbschuesse.feuer)} Feuer · Ziel ${zahl(t.ziel)} · ${uhr}${erg}</div>`;
      return html;
    }
    html += `<div class="wertung-stand">Rundenstand: ${uhr} · ` +
      (modus === "ei" ? "" : `🏘 ${zahl(r.stadtProzent)} % der Stadt · `) + `Regel: ${esc(r.regel)}${erg}</div>`;
    return html;
  }

  function ergebnisText(e) {
    return e === "wasser" ? "Wasser" : e === "feuer" ? "Feuer" : e === "unentschieden" ? "Unentschieden" : "";
  }

  /** Pausen-Bildschirm: Wertung einblenden (leer = bei freiem Flug). */
  function zeigeWertungPanel(wertung) {
    if (!el.pauseWertung) return;
    const html = baueWertungHtml(wertung);
    el.pauseWertung.innerHTML = html || "<p class='geschichte'>Keine Runde aktiv.</p>";
  }

  // ---- Etappe 5a: Katapult-HUD (Feuerteam) + Abbrechen-Knopf
  /** Claude 11.12.: Leiste oben in fester Reihenfolge (Uhr → TDM-/Ei-Stand → Katapult → Tornado) –
   *  ein Element rückt unter das unterste sichtbare der genannten, statt sie zu verdecken. */
  function reiheUnter(element, ids) {
    const jetzt = performance.now();
    if (element._reiheZeit && jetzt - element._reiheZeit < 300) return;   // nicht jedes Bild Layout erzwingen
    element._reiheZeit = jetzt;
    element.style.top = "";
    const basis = element.getBoundingClientRect().top;
    let unter = 0;
    for (const id of ids) {
      const e = document.getElementById(id);
      if (!e || e.hidden) continue;
      const r = e.getBoundingClientRect();   // (offsetParent taugt nicht: bei position:fixed immer null)
      if (r.width === 0 || r.height === 0) continue;
      // nur Elemente in derselben Spalte (waagerecht überlappend) zählen
      const me = element.getBoundingClientRect();
      if (r.right < me.left || r.left > me.right) continue;
      unter = Math.max(unter, r.bottom);
    }
    if (unter + 6 > basis) element.style.top = Math.round(unter + 6) + "px";
  }
  let letzterKatapultText = "";
  function zeigeKatapult(k) {
    if (!el.katapultAnzeige) return;
    if (!k) {
      el.katapultAnzeige.hidden = true;
      letzterKatapultText = "";
      return;
    }
    el.katapultAnzeige.hidden = false;
    reiheUnter(el.katapultAnzeige, ["runden-zeit", "tdm-stand", "ei-stand"]);
    const text = k.bereit ? "Katapult bereit" :
      `Katapult lädt: ${Math.ceil((1 - k.ladung) * k.ladezeit)} s`;
    if (text !== letzterKatapultText) {
      letzterKatapultText = text;
      el.katapultAnzeige.textContent = text;
      el.katapultAnzeige.classList.toggle("laedt", !k.bereit);
    }
  }
  /** Claude 11.12.: am Katapult geparkt → „Abheben“-Knopf, Flug-Knöpfe weg;
   *  im Zielmodus heißt „Spucken“ „Feuer!“. zeigeKatapultZiel(an) bleibt
   *  für alte Aufrufer: an = Zielmodus (und damit auch geparkt). */
  let katapultPlatzZustand = "";
  function zeigeKatapultPlatz(geparkt, zielen) {
    const z = (geparkt ? "p" : "") + (zielen ? "z" : "");
    if (z === katapultPlatzZustand) return;
    katapultPlatzZustand = z;
    if (el.katapultAbbrechen) el.katapultAbbrechen.hidden = !geparkt;
    document.body.classList.toggle("am-katapult", !!geparkt);
    document.body.classList.toggle("katapult-ziel", !!zielen);
    const sp = document.getElementById("knopf-spucken");
    if (sp) sp.textContent = zielen ? "Feuer!" : "Spucken";
  }
  function zeigeKatapultZiel(an) {
    zeigeKatapultPlatz(!!an, !!an);
  }

  function zeigeBildschirm(zustand) {
    document.body.classList.toggle("im-menue", zustand !== "laeuft" && zustand !== "netz");
    el.start.hidden = zustand !== "start";
    el.pause.hidden = zustand !== "pause";
    el.einstellungen.hidden = zustand !== "einstellungen";
    if (el.anleitung) el.anleitung.hidden = zustand !== "anleitung";
    el.ende.hidden = zustand !== "ende";
    if (el.eiZwischen) el.eiZwischen.hidden = zustand !== "zwischen";
    el.hud.hidden = zustand === "start" || zustand === "einstellungen" || zustand === "anleitung" || zustand === "zwischen"
      || zustand === "mehrspieler" || zustand === "raum";
    if (zustand !== "ende" && el.rundenZeit) el.rundenZeit.hidden = true;
    // Claude 11.12.: Spiel-Anzeigen (Tornado, Katapult, Hinweis) schienen über Ende-/Zwischenbildschirm durch
    if (zustand !== "laeuft" && zustand !== "netz") {
      if (el.tornadoAnzeige) el.tornadoAnzeige.hidden = true;
      if (el.katapultAnzeige) el.katapultAnzeige.hidden = true;
      if (el.hinweisAnzeige) el.hinweisAnzeige.hidden = true;
    }
    if (zustand !== "laeuft" && el.tdmStand) el.tdmStand.hidden = true;
    // Etappe 5f: Ei-HUD nur im laufenden Ei-Spiel
    if (el.eiStand && zustand !== "laeuft") el.eiStand.hidden = true;
    if (el.eiPfeil && zustand !== "laeuft") el.eiPfeil.hidden = true;
    if (zustand !== "läuft" && zustand !== "laeuft" && el.nestHinweis) {
      el.nestHinweis.hidden = true;
      if (typeof nestHinweisAn !== "undefined") nestHinweisAn = false;
    }
  }

  // ---- Etappe 4: Runden-Anzeige und Ende-Bildschirm
  let letzteRundenZeitText = "";
  function zeigeRundenZeit(sek, verlaengerung = false) {
    if (!el.rundenZeit) return;
    if (sek === null || sek === undefined) { el.rundenZeit.hidden = true; return; }
    el.rundenZeit.hidden = false;
    const m = Math.floor(Math.max(0, sek) / 60);
    const s = Math.floor(Math.max(0, sek) % 60);
    // Alex 10.12.: Verlängerung (TDM-Gleichstand bzw. Ei unterwegs) statt 0:00
    const text = verlaengerung ? "Verlängerung" : `${m}:${String(s).padStart(2, "0")}`;
    if (text !== letzteRundenZeitText) {
      letzteRundenZeitText = text;
      el.rundenZeit.textContent = text;
    }
  }

  function zeigeEnde({ text, stadtProzent, stats, sieg, ergebnis, wertung: w, tdm, ei, sofortGrenze = 20 }) {
    el.endeTitel.textContent = text;
    el.endeTitel.style.color = sieg ? "#8fe08a" : ergebnis === "unentschieden" ? "#d8d0a0" : "#e07850";
    if (tdm && ergebnis) {
      // Etappe 5e: Team-Death-Match – Stand + Stadtbonus aufschlüsseln
      const stand = `Abschüsse: ${tdm.teamAbschuesse.wasser} : ${tdm.teamAbschuesse.feuer} (Ziel ${tdm.ziel})`;
      const bonus = "";   // Alex 10.12.: Stadtbonus abgeschafft
      const werText = ergebnis === "unentschieden" ? "Unentschieden!"
        : `${ergebnis === "wasser" ? "Wasser" : "Feuer"} hat gewonnen.`;
      el.endeText.textContent = stand + bonus + " · " + werText +
        (sieg ? " Euer Team hat gewonnen." : ergebnis === "unentschieden" ? "" : " Euer Team hat verloren.");
    } else if (ei && ergebnis) {
      // Alex 10.12.: beim Ei zählen nur die Eier
      el.endeText.textContent = `Gewonnene Runden: 💧 ${ei.rundenSiege.wasser} : ${ei.rundenSiege.feuer} 🔥 (Ziel ${ei.ziel}). ` +
        (ergebnis === "unentschieden" ? "Unentschieden – keine Seite hat mehr Runden geholt."
          : sieg ? "Euer Team hat gewonnen." : "Euer Team hat verloren.");
    } else {
      const wer = ergebnis === "wasser" ? "Wasser" : "Feuer";
      // Regel: unter 20 % sofort Feuer, sonst am Ende ab 50 % Wasser (modus.js)
      const lage = ergebnis === "wasser" ? `${stadtProzent} % der Stadt stehen noch – mehr als die Hälfte.`
        : stadtProzent < sofortGrenze ? `Nur noch ${stadtProzent} % der Stadt stehen – unter ${sofortGrenze} % ist sie sofort verloren.`
        : `Nur noch ${stadtProzent} % der Stadt stehen – weniger als die Hälfte.`;
      el.endeText.textContent = lage + " " + (sieg ? "Euer Team hat gewonnen." : "Euer Team hat verloren.") +
        ` (${wer} ${ergebnis === "wasser" ? "verteidigte" : "eroberte"} die Stadt)`;
    }
    el.endeStats.textContent =
      `Eigene Abschüsse: ${stats.abschuesse} · ` +
      (stats.entzuendet + stats.geloescht > 0
        ? (stats.entzuendet >= stats.geloescht
            ? `Häuser entzündet: ${stats.entzuendet}`
            : `Häuser gelöscht: ${stats.geloescht}`)
        : "Häuser: –");
    if (el.endeWertung) el.endeWertung.innerHTML = baueWertungHtml(w);
    zeigeBildschirm("ende");
    el.rundenZeit.hidden = true;
  }

  let letzteStadtProzent = -1;
  let letzteLeben = -1;
  let letzteMeldungen = "";
  let letzteEinstiegText = null;
  // Etappe 5e: TDM-Stand-Zeile (oben) – nur aktualisieren, wenn sich was ändert
  let letzteTdmText = "";
  /** TDM-HUD: „Wasser 7 : 5 Feuer · Ziel 20“ (null = aus). */
  function zeigeTdmStand(r) {
    if (!el.tdmStand) return;
    if (!r || r.modus !== "tdm" || !r.laeuft) { el.tdmStand.hidden = true; return; }
    const text = `💧 ${r.teamAbschuesse.wasser} : ${r.teamAbschuesse.feuer} 🔥 · Ziel ${r.ziel}`;
    if (text !== letzteTdmText) {
      letzteTdmText = text;
      el.tdmStand.textContent = text;
    }
    el.tdmStand.hidden = false;
  }

  // ---- Etappe 5f: Goldenes Ei – HUD-Zeile + Randpfeil + Zwischenbildschirm
  let letzteEiText = "";
  /** Ei-HUD: „Runde 2 · 💧 1 : 0 🔥 · Ziel 3“ + Ei-Ort + Pfeil (null = aus). */
  function zeigeEi(d) {
    if (!el.eiStand) return;
    if (!d) { el.eiStand.hidden = true; if (el.eiPfeil) el.eiPfeil.hidden = true; return; }
    const kopf = `Runde ${zahl(d.rundeNr)} · 💧 ${zahl(d.siege.wasser)} : ${zahl(d.siege.feuer)} 🔥 · Ziel ${zahl(d.ziel)}`;
    const text = kopf + "|" + d.wo;
    if (text !== letzteEiText) {
      letzteEiText = text;
      el.eiStand.textContent = kopf;
      const klein = document.createElement("small");
      klein.textContent = d.wo;
      el.eiStand.appendChild(klein);
    }
    el.eiStand.hidden = false;
    // Pfeil am Bildschirmrand (Ei nicht im Blick)
    if (el.eiPfeil) {
      if (!d.pfeil) { el.eiPfeil.hidden = true; }
      else {
        const w = window.innerWidth, h = window.innerHeight;
        const cx = w / 2, cy = h / 2;
        const rad = Math.min(w, h) * 0.42;
        const a = d.pfeil.winkel;
        el.eiPfeil.style.left = (cx + Math.sin(a) * rad - 15) + "px";
        el.eiPfeil.style.top = (cy - Math.cos(a) * rad - 18) + "px";
        el.eiPfeil.style.transform = `rotate(${a}rad)`;
        el.eiPfeil.hidden = false;
      }
    }
  }

  /** Kurzer Zwischenbildschirm mit dem Rundenstand (Ei-Match). */
  function zeigeRundenende(details) {
    if (!el.eiZwischen) return;
    const ei = details.ei;
    if (el.eiZwischenTitel) {
      el.eiZwischenTitel.textContent = ei && ei.letzteRunde
        ? `Runde ${ei.rundeNr} vorbei`
        : "Runde vorbei";
    }
    if (el.eiZwischenText && ei && ei.letzteRunde) {
      const lr = ei.letzteRunde;
      const name = (t) => t === "wasser" ? "Wasser" : "Feuer";
      // Alex 10.12.: beim Ei zählen nur die Eier – ohne Ablieferung ist die Runde unentschieden
      el.eiZwischenText.innerHTML =
        (lr.ablieferte ? `🥚 ${name(lr.ablieferte)} hat das Ei abgeliefert.<br><b>${name(lr.ablieferte)} gewinnt die Runde.</b>`
          : `Niemand hat das Ei abgeliefert.<br><b>Die Runde ist unentschieden.</b>`) +
        `<br>Match: 💧 ${ei.rundenSiege.wasser} : ${ei.rundenSiege.feuer} 🔥 · Ziel ${ei.ziel}`;
    }
  }
  // Feind-Balken: kleine poolte HTML-Überlagerungen (pro Drache einer)
  const feindBalken = new Map();   // id -> {el, fill}

  function aktualisiereKampfHud({ leben, trefferMarke, rotRand, meldungen, einstiegSek, feinde }) {
    // eigener Gesundheitsbalken
    const lp = Math.round(leben * 100);
    if (lp !== letzteLeben) {
      letzteLeben = lp;
      el.lebenFill.style.width = lp + "%";
      el.lebenFill.style.background = lp > 60
        ? "linear-gradient(90deg,#3ec46e,#7fe89a)"
        : lp > 30
          ? "linear-gradient(90deg,#cfae3a,#e8d060)"
          : "linear-gradient(90deg,#c04a32,#e07850)";
    }
    // Treffer-Markierung im Fadenkreuz + roter Rand
    el.trefferZeichen.style.opacity = trefferMarke ? "1" : "0";
    el.trefferBlende.style.opacity = rotRand ? "1" : "0";
    // Abschussmeldungen (oben rechts, verschwinden nach 5 s – der Kampf
    // liefert nur aktive Meldungen)
    const mText = meldungen.join("|");
    if (mText !== letzteMeldungen) {
      letzteMeldungen = mText;
      el.abschussMeldungen.innerHTML = "";
      for (const m of meldungen) {
        const d = document.createElement("div");
        d.className = "abschuss-meldung";
        d.textContent = m;
        el.abschussMeldungen.appendChild(d);
      }
    }
    // Wiedereinstieg-Countdown
    if (einstiegSek !== null && einstiegSek !== undefined) {
      el.einstiegAnzeige.hidden = false;
      const text = "Wiedereinstieg in " + einstiegSek + " …";
      if (text !== letzteEinstiegText) {
        letzteEinstiegText = text;
        el.einstiegAnzeige.textContent = text;
      }
    } else {
      el.einstiegAnzeige.hidden = true;
      letzteEinstiegText = null;
    }
    // kleine Gesundheitsbalken über anderen Drachen (bis ~150 m)
    const seen = new Set();
    for (const f of feinde || []) {
      let b = feindBalken.get(f.id);
      if (!b) {
        const d2 = document.createElement("div");
        d2.className = "feind-balken";
        const fill = document.createElement("div");
        d2.appendChild(fill);
        el.feindBalkenWurzel.appendChild(d2);
        b = { el: d2, fill };
        feindBalken.set(f.id, b);
      }
      seen.add(f.id);
      b.el.style.display = "block";
      b.el.style.left = f.x + "px";
      b.el.style.top = f.y + "px";
      b.fill.style.width = Math.round(f.anteil * 100) + "%";
      b.fill.style.background = f.art === "feuer"
        ? "linear-gradient(90deg,#e05a20,#ffb040)"
        : "linear-gradient(90deg,#2f8fd8,#6fd0e8)";
    }
    for (const [id, b] of feindBalken) {
      if (!seen.has(id)) b.el.style.display = "none";
    }
  }

  function aktualisiereHud({ stadt, boost, tank, glut, art, dt, fps, stadtSichtbar }) {
    pruefeHinweis();
    // Etappe 5e: Stadtbalken (Beschriftung + Balken) nur, wenn die Stadt zählt
    const stadtBalkenEl = document.getElementById("stadt-balken");
    if (stadtBalkenEl) {
      stadtBalkenEl.hidden = stadtSichtbar === false;
      if (stadtBalkenEl.previousElementSibling) stadtBalkenEl.previousElementSibling.hidden = stadtSichtbar === false;
    }
    if (stadt.zustandProzent !== letzteStadtProzent && stadtSichtbar !== false) {
      letzteStadtProzent = stadt.zustandProzent;
      el.stadtProzent.textContent = stadt.zustandProzent + " %";
      el.stadtFill.style.width = stadt.zustandProzent + "%";
      // Farbe: grün -> gelb -> rot
      const p = stadt.zustandProzent;
      el.stadtFill.style.background = p > 66
        ? "linear-gradient(90deg,#59c26e,#8fe08a)"
        : p > 33
          ? "linear-gradient(90deg,#cfae3a,#e8d060)"
          : "linear-gradient(90deg,#c04a32,#e07850)";
    }
    el.boostFill.style.width = Math.round(boost * 100) + "%";
    // Etappe 2: Wasser- bzw. Glut-Balken je nach Spielerart
    // Ein Balken für beide Arten: Wasserdrache zeigt den Tank, Feuerdrache die Glut
    const vorrat = art === "feuer" ? glut : tank;
    if (vorrat !== undefined) {
      el.tankFill.style.width = Math.round(vorrat * 100) + "%";
    }
    if (zeigeFps && fps !== undefined) {
      const neu = `${Math.round(fps)} B/s` + (fpsZusatz ? ` · ${fpsZusatz}` : "");
      if (neu !== fpsText) { fpsText = neu; el.fps.textContent = neu; }
    }
  }

  function zeigeArtModus(art) {
    el.hudWurzel.classList.toggle("feuer-modus", art === "feuer");
    el.tankText.textContent = art === "feuer" ? "Glut" : "Wasser";
  }

  function zeigeSchalterFlugzeug(an) {
    el.schalterFlugzeug.setAttribute("aria-checked", an ? "true" : "false");
    el.schalterFlugzeug.textContent = an ? "An" : "Aus";
  }

  function zeigeSchalterZielhilfe(an) {
    el.schalterZielhilfe.setAttribute("aria-checked", an ? "true" : "false");
    el.schalterZielhilfe.textContent = an ? "An" : "Aus";
  }

  // Etappe 5b: Tornado-Ladebalken für BEIDE Teams („Wassertornado lädt 60 %“)
  let tornadoLetzterText = "";
  function zeigeTornado(daten, eigen) {
    if (!el.tornadoAnzeige) return;
    if (!daten) { el.tornadoAnzeige.hidden = true; return; }
    const zeilen = [];
    for (const art of ["wasser", "feuer"]) {
      const d = daten[art];
      const name = art === "wasser" ? "Wassertornado" : "Feuertornado";
      const farbe = art === "wasser" ? "#4ec3e8" : "#ff8a3c";
      // Claude 12.12.: Abklingzeit nach dem Zerfall (grauer, rückwärts laufender Balken)
      if (d && d.kraft === null && d.abklingen > 0) {
        const anteil = Math.min(1, d.abklingen / 30);
        zeilen.push(`<div class="tornado-ein"><span>${name} wieder in ${Math.ceil(d.abklingen)} s</span>` +
          `<div class="balken"><div class="fuellung" style="width:${Math.round(anteil * 100)}%;background:#6b7c88"></div></div></div>`);
        continue;
      }
      // Claude 12.12. (Alex): Die KI-Gefährten beginnen jetzt auch selbst zu kreisen – im EIGENEN Team zeigen, wenn
      // schon jemand kreist oder dorthin unterwegs ist, aber noch welche fehlen („1 von 2 dabei“): dann weiß man,
      // dass Mitkreisen hilft. Kommt 20 s lang niemand, bricht die KI ab (ki.js TORNADO_ALLEIN_MAX).
      if (d && art === eigen && d.kraft === null && d.kreiser > 0 && d.kreiser < d.noetig) {
        zeilen.push(`<div class="tornado-ein"><span>${name}: ${zahl(d.kreiser)} von ${zahl(d.noetig)} dabei</span>` +
          `<div class="balken"><div class="fuellung" style="width:${Math.round(Math.min(1, d.ladung || 0) * 100)}%;background:${farbe}"></div></div></div>`);
        continue;
      }
      if (!d || (d.ladung <= 0 && !d.kraft)) continue;
      const wert = d.kraft !== null ? d.kraft : d.ladung;
      const text = d.kraft !== null
        ? `${name} ${Math.round(d.kraft * 100)} %`
        : `${name} lädt ${Math.round(d.ladung * 100)} %`;
      zeilen.push(`<div class="tornado-ein"><span>${text}</span>` +
        `<div class="balken"><div class="fuellung" style="width:${Math.round(wert * 100)}%;background:${farbe}"></div></div></div>`);
    }
    const html = zeilen.join("");
    if (html !== tornadoLetzterText) {
      tornadoLetzterText = html;
      el.tornadoAnzeige.innerHTML = html;
    }
    el.tornadoAnzeige.hidden = !html;
    if (html) reiheUnter(el.tornadoAnzeige, ["runden-zeit", "tdm-stand", "ei-stand", "katapult-anzeige"]);
  }

  return {
    zeigeBildschirm, aktualisiereHud, aktualisiereKampfHud, zeigeHinweis, setzeFpsAnzeige, setzeFpsZusatz,
    zeigeSchalterFlugzeug, zeigeSchalterZielhilfe, zeigeArtModus,
    zeigeRundenZeit, zeigeEnde, zeigeNestHinweis, zeigeWertungPanel,
    zeigeKatapult, zeigeKatapultZiel, zeigeKatapultPlatz, zeigeTornado, zeigeTdmStand,
    wahl: () => ({ team: teamWahl, schwierigkeit: schwierigkeitWahl, dauerMin: dauerWahl,
      modus: modusWahl, tdmZiel, tdmStadtZaehlt: tdmStadt, eiZiel }),
    setzeModusWahl, setzeTdmZiel, setzeTdmStadt, zeigeStartSeite, startSeite,
    zeigeEi, zeigeRundenende,
    eiWeiterKnopf: el.eiWeiterKnopf, eiZwischenHauptmenue: el.eiZwischenHauptmenue,
    startKnopf: el.startKnopf, weiterKnopf: el.weiterKnopf,
    startStadtKnopf: el.startStadtKnopf,
    endeNochMalKnopf: el.endeNochMalKnopf, endeHauptmenueKnopf: el.endeHauptmenueKnopf,
    einstellungenKnopf: el.einstellungenKnopf, einstellungenPauseKnopf: el.einstellungenPauseKnopf,
    einstellungenZurueck: el.einstellungenZurueck, schalterFlugzeug: el.schalterFlugzeug,
    schalterZielhilfe: el.schalterZielhilfe,
  };
}