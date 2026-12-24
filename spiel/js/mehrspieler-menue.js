// mehrspieler-menue.js – Etappe 6b4: „Mit Freunden" – Raumliste + Anfragen
// (kein Raum-Code mehr, Alex 10.12.), Raum-Bildschirm (Raummaster nimmt an/
// lehnt ab/entfernt, Teamwahl, Einstellungen, Los!).
// Gleicher Stil wie das Einstellungsmenü (Liste statt Raster), auf dem Handy
// quer UND hoch bedienbar. Der Netzwerk-Teil liegt in netz.js; diese Datei ist
// nur Oberfläche + Raum-Logik.
import { serverUrl, vergissWieder, laeseWieder, istLokal } from "./netz.js";
import { VERSION } from "./version.js";
//
// Rückwärts an main.js: beiLos(n), beiEreignis(e), beiZustand(daten),
// beiVerbindungVerloren().

const MODI = [
  { wert: "stadt", text: "Kampf um die Stadt" },
  { wert: "tdm", text: "Team-Death-Match" },
  { wert: "ei", text: "Goldenes Ei" },
];
const MODUS_KURZ = { stadt: "Stadt", tdm: "TDM", ei: "Goldenes Ei" };
const DAUERN = [5, 10, 15, 20, 30];
const TDM_ZIELE = [10, 20, 30];
const EI_ZIELE = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const SCHWIERIGKEITEN = [{ wert: "leicht", text: "Leicht" }, { wert: "normal", text: "Normal" }, { wert: "schwer", text: "Schwer" }];
const BOTS = [
  { wert: "keine", text: "keine" },
  { wert: "gleich", text: "gleich viele" },
  { wert: "gleichPlus", text: "gleich viele +" },
];
/** Text auf n Zeichen kürzen, ohne ein Emoji zu zerschneiden (slice zählt halbe Zeichen – der Name endete dann mit „�“, 24.12.) */
const kuerze = (text, n) => [...String(text || "").trim()].slice(0, n).join("");
const merke = (name, wert) => { try { localStorage.setItem(name, wert); } catch { /* Speicher gesperrt (privater Modus) */ } };

function knopf(text, aktiv, klicke, zusatzKlasse) {
  const b = document.createElement("button");
  b.className = "wahl-knopf " + (zusatzKlasse || "");
  b.textContent = text;
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", aktiv ? "true" : "false");
  if (aktiv) b.setAttribute("aria-pressed", "true");
  if (klicke) b.addEventListener("click", klicke);
  return b;
}

export function erzeugeMehrspielerMenue({ netz, beiLos, beiEreignis, beiZustand, beiVerbindungVerloren, beiStartseite, beiRundeWeg, wertungHtml }) {
  const elMs = document.getElementById("mehrspieler-bildschirm");
  const elRaum = document.getElementById("raum-bildschirm");
  const elFehler = document.getElementById("ms-fehler");
  const elName = document.getElementById("ms-name");
  const elRaeume = document.getElementById("ms-raeume");
  const elWarte = document.getElementById("ms-warte");
  const elRaumName = document.getElementById("raum-name-text");
  const elAnfragen = document.getElementById("raum-anfragen");
  const elSpieler = document.getElementById("raum-spieler");
  const elEinstellungen = document.getElementById("raum-einstellungen");
  const elHinweis = document.getElementById("raum-hinweis");
  const elStart = document.getElementById("raum-start");
  const elVerlassen = document.getElementById("raum-verlassen");
  const elZurueck = document.getElementById("ms-zurueck");
  // Etappe 6c: Chat (Raum + Endbildschirm), „Letzte Wertung“, „Zurück in den Raum“
  const elChatRaumListe = document.getElementById("raum-chat-liste");
  const elChatRaumText = document.getElementById("raum-chat-text");
  const elChatEndeListe = document.getElementById("ende-chat-liste");
  const elChatEndeText = document.getElementById("ende-chat-text");
  const elWertung = document.getElementById("raum-wertung");
  const elWertungKnopf = document.getElementById("raum-wertung-knopf");

  let raumDaten = null;     // letzte "raum"-Nachricht
  // Claude 11.12.: Raum-Schlüssel (vom Server) – nach einem Verbindungsabbruch im wartenden Raum ohne neue Anfrage
  // zurück (App-Wechsel am Handy: Android legt die App schlafen, der Server trennt sie nach ~30–45 s)
  let raumSchluessel = null;
  let rueckkehrTimer = null, rueckkehrBis = 0;
  let raumListe = [];       // letzte "raeume"-Nachricht
  let warteAuf = null;      // {name, raum} – laufende Anfrage
  let verbunden = false, nachrichtDa = false;      // nachrichtDa: Es kam etwas vom Server – auch nach Wiederverbinden oder Neuladen (sonst blieb ein zweiter Abbruch unbemerkt, 23.12.)
  let seitStartSichtbar = false;
  let endeSichtbar = false;   // Etappe 6c: Endbildschirm (Wertung) – Raum-Bilder nicht darüberlegen
  let chatNachrichten = [];   // letzte Chat-Nachrichten dieses Raums

  // Name merken (Browser)
  try { elName.value = localStorage.getItem("dwName") || ""; } catch { /* gesperrt: ohne gemerkten Namen */ }
  elName.addEventListener("input", () => { merke("dwName", kuerze(elName.value, 16)); if (elName.value.trim() && nameFehlt) { nameFehlt = false; zeigeFehler(""); } });
  elName.addEventListener("keydown", (e) => { if (e.key === "Enter") elName.blur(); });      // schließt am Handy die Tastatur
  let nameFehlt = false;

  function zeigeFehler(text) {
    elFehler.textContent = text || "";
    elFehler.hidden = !text;
  }

  // Claude 24.12.: Im Raum und auf dem Endbild war keine Fehlermeldung des Servers zu sehen (die Zeile liegt im Mehrspieler-Bildschirm) –
  // „Los!“ mit leerem Gegnerteam tat scheinbar nichts. Jetzt kurz als Band oben, egal wie weit gescrollt ist.
  const elMeldung = document.getElementById("ms-meldung");
  let meldungZeit = null;
  function zeigeMeldung(text) {
    clearTimeout(meldungZeit); elMeldung.textContent = text || ""; elMeldung.hidden = !text;
    if (text) meldungZeit = setTimeout(() => { elMeldung.hidden = true; }, 3000 + 45 * text.length);
  }

  /** Seite und Server haben verschiedene Stände: Hinweis + Knopf „Neu laden“ in der Fehlerzeile. */
  function zeigeNeuladen() {
    zeigeFehler("Es gibt eine neue Spielversion – bitte die Seite neu laden. ");
    if (elFehler.querySelector("button")) return;
    const b = document.createElement("button");
    b.id = "ms-neuladen"; b.textContent = "Neu laden";
    b.addEventListener("click", () => location.reload());
    elFehler.appendChild(b);
  }

  /** Der Spieler geht selbst zurück auf die Startseite. (Nicht in zeige(null): das ruft auch der Rundenstart auf – 24.12.) */
  function zurStartseite() { zeige(null); if (beiStartseite) beiStartseite(); }

  function zeige(welcher) {
    // Claude 10.12.: Raum/Raumliste schließen den Endbildschirm (er schien sonst dahinter durch, auch nach „Entfernen“)
    if (welcher === "mehrspieler" || welcher === "raum") {
      const ende = document.getElementById("ende-bildschirm");
      if (ende) ende.hidden = true;
      const hud = document.getElementById("hud");   // Lebens-/Stadtbalken nicht hinter dem Raum durchscheinen lassen
      if (hud) hud.hidden = true;
      endeSichtbar = false;
    }
    elMs.hidden = welcher !== "mehrspieler";
    elRaum.hidden = welcher !== "raum";
    document.getElementById("start-bildschirm").hidden = welcher !== null;
    // Etappe 6b3: Schubhebel/Touch-Knöpfe hinter dem Menü verdecken – ausblenden
    document.body.classList.toggle("ms-menue", welcher === "mehrspieler" || welcher === "raum");
    if (welcher !== "raum") zeigeMeldung("");
    if (welcher === "mehrspieler") {
      zeigeFehler("");
      // Etappe 6b4: frische Raumliste anfordern (ggf. erst verbinden)
      ladeRaeumeListe();
    }
  }

  // Claude 24.12.: nur EIN Verbindungsaufbau zugleich. Wer gleich nach dem Öffnen auf „Neuen Raum eröffnen“ tippte, baute einen zweiten auf;
  // der erste brach still ab und meldete nach 10 s „Kein Spielserver erreichbar“, obwohl alles lief.
  let aufbau = null;
  function sorgeFuerVerbindung() {
    if (verbunden && netz.istVerbunden()) return Promise.resolve();
    if (!aufbau) aufbau = netz.verbinde(serverUrl()).then(() => { verbunden = true; }).finally(() => { aufbau = null; });
    return aufbau;
  }

  /** Etappe 6b4: verbinden (falls nötig) und die Raumliste anfordern. */
  async function ladeRaeumeListe() {
    try { await sorgeFuerVerbindung(); } catch {
      if (!elMs.hidden) zeigeFehler("Kein Spielserver erreichbar. Später wieder versuchen.");
      return;
    }
    const w = laeseWieder(); if (w && !raumDaten) netz.sende({ t: "wieder", schluessel: w.schluessel });      // die eigene Runde läuft noch: gleich zurück
    netz.sende({ t: "liste" });
  }

  function name() {
    const n = kuerze(elName.value, 16);
    if (!n) { zeigeFehler("Bitte zuerst deinen Namen eingeben (1–16 Zeichen)."); nameFehlt = true; elName.focus(); return null; }
    return n;
  }

  async function verbindeUndSende(nachricht) {
    const warOffen = !elMs.hidden;
    zeigeFehler("");
    try {
      if (!verbunden || !netz.istVerbunden()) {
        zeigeFehler("Verbinde zum Spielserver …");
        await sorgeFuerVerbindung();
        zeigeFehler("");
      }
    } catch {
      zeigeFehler("Kein Spielserver erreichbar. Später wieder versuchen.");
      return false;
    }
    if (warOffen && elMs.hidden) return false;      // inzwischen „Zurück“ gedrückt – dann auch nichts mehr eröffnen oder anfragen
    willRaum = true;
    netz.sende(nachricht);
    return true;
  }
  // Will ich in einen Raum? Eine Raum-Nachricht, die beim Verlassen schon unterwegs war (oder ein „Annehmen“ kurz nach dem Zurücknehmen),
  // holte einen sonst in den verlassenen Raum zurück (24.12.)
  let willRaum = false, inRunde = false;

  // ------------------------------------------------------------ Lobby: Raumliste
  // Claude 11.12. (Alex): „Zurück“ ins Hauptmenü nimmt eine offene Anfrage mit zurück – vorher blieb sie beim
  // Raummaster stehen, und er konnte jemanden „annehmen“, der längst im Hauptmenü war
  elZurueck.addEventListener("click", () => {
    if (warteAuf) { netz.sende({ t: "anfrageZurueck" }); zeigeWarte(null); }
    willRaum = false;
    zurStartseite();
  });
  document.getElementById("ms-erstellen").addEventListener("click", async () => {
    const n = name(); if (!n || eroeffnet > Date.now()) return;
    eroeffnet = Date.now() + 1500;      // Doppeltipp: der zweite Wunsch brachte nur „Du bist schon in einem Raum“
    await verbindeUndSende({ t: "erstelle", name: n, v: VERSION });
  });
  let eroeffnet = 0;

  /** Raumliste zeichnen: Name, Spielerzahl/12, Modus + „Anfragen". */
  function zeigeRaeumeListe() {
    elRaeume.textContent = "";
    if (warteAuf) return;                     // während der Anfrage: Warte-Hinweis
    if (!raumListe.length) {
      const p = document.createElement("p");
      p.className = "ms-leer";
      p.textContent = "Gerade ist kein offener Raum dabei – eröffne selbst einen, deine Freunde finden dich dann hier.";
      elRaeume.appendChild(p);
      return;
    }
    for (const r of raumListe) {
      const zeile = document.createElement("div");
      zeile.className = "einstellungs-zeile";
      const span = document.createElement("span");
      span.className = "einstellungs-text";
      span.innerHTML = `<b></b><small></small>`;
      span.querySelector("b").textContent = r.name;
      span.querySelector("small").textContent =
        `${r.spieler}/${r.max} Spieler · ${MODUS_KURZ[r.modus] || r.modus} · bei ${r.master}`;
      zeile.appendChild(span);
      const reihe = document.createElement("span");
      reihe.className = "ms-knopf-reihe";
      reihe.appendChild(knopf("Anfragen", false, async () => {
        const n = name(); if (!n) return;
        await verbindeUndSende({ t: "anfragen", raum: r.id, name: n, v: VERSION });
      }));
      zeile.appendChild(reihe);
      elRaeume.appendChild(zeile);
    }
  }

  /** Warte-Anzeige („Warte auf <Master> …" + Zurück) ein/aus. */
  function zeigeWarte(auf) {
    warteAuf = auf;
    elWarte.hidden = !auf;
    elWarte.textContent = "";
    elRaeume.hidden = !!auf;
    if (!auf) { zeigeRaeumeListe(); return; }
    const s = document.createElement("span");
    s.textContent = `Warte auf ${auf.name} …  `;
    elWarte.appendChild(s);
    const b = document.createElement("button");
    b.id = "ms-anfrage-zurueck";
    b.textContent = "Anfrage zurücknehmen";   // Claude 11.12. (Alex): vorher zweimal „Zurück“ untereinander
    b.addEventListener("click", () => {
      netz.sende({ t: "anfrageZurueck" }); willRaum = false;
      zeigeWarte(null);
    });
    elWarte.appendChild(b);
  }

  // ------------------------------------------------------------ Etappe 6c: Chat
  /** Eine Chat-Nachricht (oder den Verlauf) in beide Listen schreiben –
   *  Text IMMER als Text einsetzen (textContent), nie als HTML. */
  function chatZeile(m) {
    for (const liste of [elChatRaumListe, elChatEndeListe]) {
      if (!liste) continue;
      const z = document.createElement("div");
      z.className = "chat-zeile";
      const von = document.createElement("span");
      von.className = "chat-von";
      von.textContent = m.von;
      z.appendChild(von);
      z.appendChild(document.createTextNode(m.text));
      liste.appendChild(z);
      while (liste.childNodes.length > 50) liste.removeChild(liste.firstChild);
      liste.scrollTop = liste.scrollHeight;
    }
  }
  /** Beide Chatlisten ans Ende rollen, sobald sie zu sehen sind (verborgen lässt sich nichts rollen) */
  function nachUnten() { requestAnimationFrame(() => { for (const l of [elChatRaumListe, elChatEndeListe]) if (l) l.scrollTop = l.scrollHeight; }); }
  function chatZuruecksetzen(verlauf) {
    chatNachrichten = verlauf || [];
    for (const liste of [elChatRaumListe, elChatEndeListe]) if (liste) liste.textContent = "";
    for (const m of chatNachrichten) chatZeile(m);
  }
  let chatZuletzt = 0;
  function chatSenden(eingabeFeld) {
    const text = kuerze(eingabeFeld.value, 200);
    if (!text) return;
    // Der Text bleibt stehen, wenn er gerade nicht ankommen kann (vorher war er weg, ohne dass ihn jemand sah)
    if (!netz.istVerbunden()) { zeigeMeldung("Gerade keine Verbindung – gleich noch einmal senden."); return; }
    if (Date.now() - chatZuletzt < 1050) { zeigeMeldung("Langsamer – höchstens eine Nachricht pro Sekunde."); return; }
    chatZuletzt = Date.now();
    eingabeFeld.value = "";
    netz.sende({ t: "chat", text });
  }
  document.getElementById("raum-chat-senden").addEventListener("click", () => chatSenden(elChatRaumText));
  document.getElementById("ende-chat-senden").addEventListener("click", () => chatSenden(elChatEndeText));
  elChatRaumText.addEventListener("keydown", (e) => { if (e.key === "Enter") chatSenden(elChatRaumText); });
  elChatEndeText.addEventListener("keydown", (e) => { if (e.key === "Enter") chatSenden(elChatEndeText); });

  // ------------------------------------------------------------ Etappe 6c: Letzte Wertung
  /** Die Wertung der letzten Runde als einfache Text-Tabelle zeigen
   *  (gleiche Angaben wie Pause/Ende: Abschüsse, Tode, Häuser, Summen). */
  elWertungKnopf.addEventListener("click", () => {
    if (!elWertung.hidden) { elWertung.hidden = true; return; }
    zeigeLetzteWertung(raumDaten && raumDaten.wertung);
  });
  function zeigeLetzteWertung(w) {
    elWertung.textContent = "";
    if (!w) { elWertung.hidden = false; elWertung.textContent = "Keine Wertung vorhanden."; return; }
    const titel = document.createElement("b");
    titel.textContent = (w.text || "Rundenende") + " – letzte Wertung";
    elWertung.appendChild(titel);
    if (w.wertung && wertungHtml) {      // dieselbe Tabelle wie auf dem Endbildschirm (Spalten je Modus; Namen werden dort entschärft)
      const kasten = document.createElement("div"); kasten.innerHTML = wertungHtml(w.wertung); elWertung.appendChild(kasten);
    } else if (w.wertung && Array.isArray(w.wertung.zeilen)) {
      const t = document.createElement("table");
      t.className = "wertung-tabelle";
      const kopf = document.createElement("tr");
      for (const sp of ["Drache", "Team", "Abschüsse", "Tode", "entzündet", "gelöscht"]) {
        const th = document.createElement("th"); th.textContent = sp; kopf.appendChild(th);
      }
      t.appendChild(kopf);
      for (const z of w.wertung.zeilen) {
        const tr = document.createElement("tr");
        for (const v of [z.name, z.team === "wasser" ? "Wasser" : "Feuer",
            String(z.abschuesse), String(z.tode), String(z.entzuendet), String(z.geloescht)]) {
          const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
        }
        t.appendChild(tr);
      }
      elWertung.appendChild(t);
      if (w.wertung.teamsummen) {
        for (const team of ["wasser", "feuer"]) {
          const s = w.wertung.teamsummen[team];
          if (!s) continue;
          const p = document.createElement("div");
          p.textContent = `Summe ${team === "wasser" ? "Wasser" : "Feuer"}: ` +
            `${s.abschuesse} Abschüsse · ${s.tode} Tode`;
          elWertung.appendChild(p);
        }
      }
    }
    elWertung.hidden = false;
  }

  // ------------------------------------------------------------ Raum
  elVerlassen.addEventListener("click", () => {
    netz.sende({ t: "verlassen" }); willRaum = false; entwurfName = null; fragtNach = null;
    raumDaten = null;
    raumSchluessel = null; merkeRaum();
    stoppeRueckkehr();
    zurStartseite();
  });

  // ------------------------------------------------------------ Rückkehr in den Raum (Claude 11.12.)
  function rueckkehrHinweis(text) {
    let el = document.getElementById("raum-verbindung");
    if (!el) {
      el = document.createElement("p");
      el.id = "raum-verbindung";
      el.setAttribute("role", "status");
      elRaum.insertBefore(el, elRaum.children[1] || null);
    }
    el.textContent = text || "";
    el.hidden = !text;
  }
  function stoppeRueckkehr() {
    if (rueckkehrTimer) { clearTimeout(rueckkehrTimer); rueckkehrTimer = null; }
    rueckkehrHinweis("");
  }
  async function versucheRueckkehr() {
    rueckkehrTimer = null;
    if (!raumSchluessel || !raumDaten) return stoppeRueckkehr();
    if (Date.now() > rueckkehrBis) {
      // aufgegeben – zurück zur Raumliste
      raumDaten = null; raumSchluessel = null; stoppeRueckkehr();
      zeige("mehrspieler");
      zeigeFehler("Die Verbindung zum Raum ist abgerissen. Bitte neu anfragen oder einen Raum eröffnen.");
      return;
    }
    try {
      await sorgeFuerVerbindung();
      if (!raumSchluessel) return;      // inzwischen verlassen
      netz.sende({ t: "zurueckInRaum", schluessel: raumSchluessel });
    } catch { /* nächster Versuch */ }
    rueckkehrTimer = setTimeout(versucheRueckkehr, 3000);
  }
  function starteRueckkehr() {
    if (rueckkehrTimer || !raumSchluessel || !raumDaten) return;
    rueckkehrBis = Date.now() + 85000;   // Server hält den Platz 90 s
    rueckkehrHinweis("Verbindung unterbrochen – verbinde neu …");
    rueckkehrTimer = setTimeout(versucheRueckkehr, 300);
  }
  // App wieder im Vordergrund: sofort versuchen (nicht auf den Timer warten)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && rueckkehrTimer) { clearTimeout(rueckkehrTimer); rueckkehrTimer = setTimeout(versucheRueckkehr, 100); }
  });
  // Claude 12.12.: „Los!“ während die Verbindung gerade neu aufgebaut wird (App-Wechsel am Handy) ging lautlos
  // verloren – der Wunsch wird gemerkt und gesendet, sobald der Raum wieder da ist
  let startWunsch = 0;
  elStart.addEventListener("click", () => {
    if (netz.istVerbunden()) { netz.sende({ t: "start" }); return; }
    startWunsch = Date.now();
    rueckkehrHinweis("Verbindung unterbrochen – die Runde startet, sobald sie wieder steht …");
  });

  /** Einstellungen-Zeile: Text links, Wahl-Knöpfe rechts (Raummaster klickt). */
  function einstellungsZeile(text, kleinText, wahl, aktivWert, werte) {
    const zeile = document.createElement("div");
    zeile.className = "einstellungs-zeile";
    const span = document.createElement("span");
    span.className = "einstellungs-text";
    span.textContent = text;
    if (kleinText) {
      const k = document.createElement("small");
      k.textContent = kleinText;
      span.appendChild(k);
    }
    zeile.appendChild(span);
    const reihe = document.createElement("span");
    reihe.className = "einstellungs-knoepfe";
    reihe.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end";
    for (const w of werte) {
      const wert = w.wert !== undefined ? w.wert : w;
      const t = w.text !== undefined ? w.text : String(w);
      const aktiv = wert === aktivWert;
      reihe.appendChild(knopf(t, aktiv, raummaster() ? () => netz.sende(wahl(wert)) : null));
    }
    zeile.appendChild(reihe);
    return zeile;
  }

  const raummaster = () => raumDaten && raumDaten.leiter === raumDaten.du;

  let entwurfName = null;      // angefangener, noch nicht übernommener Raumname
  let fragtNach = null;        // Spieler-Id, bei der gerade „entfernen? Ja/Nein“ steht
  function zeigeEinstellungen(e) {
    // Raumname-Eingabe beim Neuzeichnen nicht zurücksetzen, solange der Raummaster tippt
    const alt = document.getElementById("raum-name-eingabe");
    const tippt = alt && document.activeElement === alt ? { pos: alt.selectionStart } : null;
    elEinstellungen.textContent = "";
    if (!e) return;
    const master = raummaster();
    const kopf = document.createElement("div");
    kopf.className = "einstellungs-zeile";
    kopf.innerHTML = master
      ? "<span class='einstellungs-text'>Einstellungen<small>Nur du (Raummaster) kannst sie ändern.</small></span>"
      : "<span class='einstellungs-text'>Einstellungen<small>Der Raummaster stellt ein.</small></span>";
    elEinstellungen.appendChild(kopf);
    // Alex 11.12.: Raummaster gibt dem Raum einen Namen (Standard „Raum von <Name>“)
    if (master && raumDaten) {
      const zeile = document.createElement("div");
      zeile.className = "einstellungs-zeile";
      const span = document.createElement("span");
      span.className = "einstellungs-text";
      span.innerHTML = "Raumname<small>So steht er in der Raumliste</small>";
      const reihe = document.createElement("span");
      reihe.className = "einstellungs-knoepfe";
      reihe.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end";
      const eingabe = document.createElement("input");
      eingabe.className = "ms-eingabe"; eingabe.type = "text"; eingabe.maxLength = 28; eingabe.id = "raum-name-eingabe";
      eingabe.autocomplete = "off"; eingabe.setAttribute("aria-label", "Raumname"); eingabe.enterKeyHint = "done";
      // Angefangener Name bleibt stehen, auch wenn der Raum neu gezeichnet wird, während das Feld nicht mehr angewählt ist (24.12.)
      eingabe.value = entwurfName !== null ? entwurfName : (raumDaten.name || "");
      eingabe.addEventListener("input", () => { entwurfName = eingabe.value; });
      const uebernehmen = () => {
        const v = eingabe.value.trim().replace(/\s+/g, " ");
        if (!v || v === raumDaten.name) { entwurfName = null; eingabe.value = raumDaten.name || ""; if (!v) zeigeMeldung("Der Raum braucht einen Namen (1–28 Zeichen)."); return; }
        netz.sende({ t: "raumname", name: v });
      };
      eingabe.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { uebernehmen(); eingabe.blur(); } });
      reihe.append(eingabe, knopf("Übernehmen", false, uebernehmen));
      zeile.append(span, reihe);
      elEinstellungen.appendChild(zeile);
      if (tippt) { eingabe.focus({ preventScroll: true }); try { eingabe.setSelectionRange(tippt.pos, tippt.pos); } catch {} }
    }
    elEinstellungen.appendChild(einstellungsZeile("Modus", "", (wert) => ({ t: "einstellungen", modus: wert }), e.modus, MODI));
    if (e.modus !== "tdm") {
      elEinstellungen.appendChild(einstellungsZeile("Rundenlänge", "Minuten", (wert) => ({ t: "einstellungen", dauerMin: wert }), e.dauerMin, DAUERN));
    }
    if (e.modus === "tdm") {
      elEinstellungen.appendChild(einstellungsZeile("Ziel", "Abschüsse", (wert) => ({ t: "einstellungen", ziel: wert }), e.ziel, TDM_ZIELE));
    }
    if (e.modus === "ei") {
      elEinstellungen.appendChild(einstellungsZeile("Runden", "gewonnene Runden", (wert) => ({ t: "einstellungen", eiZiel: wert }), e.eiZiel, EI_ZIELE));
    }
    elEinstellungen.appendChild(einstellungsZeile("Schwierigkeit", "der Bots", (wert) => ({ t: "einstellungen", schwierigkeit: wert }), e.schwierigkeit, SCHWIERIGKEITEN));
    elEinstellungen.appendChild(einstellungsZeile("Bots", "fehlende Plätze auffüllen", (wert) => ({ t: "einstellungen", bots: { art: wert, plus: e.bots ? e.bots.plus : 0 } }), e.bots ? e.bots.art : "keine", BOTS));
    if (e.bots && e.bots.art === "gleichPlus") {
      const plusWerte = [0, 1, 2, 3].map(n => ({ wert: n, text: "+" + n }));
      elEinstellungen.appendChild(einstellungsZeile("Bots dazu", "je Team obendrauf", (wert) => ({ t: "einstellungen", bots: { art: "gleichPlus", plus: wert } }), e.bots.plus, plusWerte));
    }
    // Alex 11.12.: opt-out – Bot übernimmt den Drachen eines Spielers, dessen Verbindung weg ist (nach 15 s)
    elEinstellungen.appendChild(einstellungsZeile("Bot bei Abbruch", "übernimmt nach 15 s den Drachen, bis du zurück bist",
      (wert) => ({ t: "einstellungen", botErsatz: wert }), e.botErsatz !== false,
      [{ wert: true, text: "An" }, { wert: false, text: "Aus" }]));
  }

  /** Anfragen-Abschnitt (nur Raummaster): Name + Annehmen/Ablehnen. */
  function zeigeAnfragen(n) {
    const anfragen = (n.anfragen || []);
    elAnfragen.textContent = "";
    if (!anfragen.length || !raummaster()) { elAnfragen.hidden = true; return; }
    elAnfragen.hidden = false;
    const kopf = document.createElement("div");
    kopf.className = "einstellungs-zeile";
    kopf.innerHTML = "<span class='einstellungs-text'>Anfragen<small>Wer will rein?</small></span>";
    elAnfragen.appendChild(kopf);
    for (const a of anfragen) {
      const zeile = document.createElement("div");
      zeile.className = "einstellungs-zeile";
      const span = document.createElement("span");
      span.className = "einstellungs-text";
      span.innerHTML = "<b></b>";
      span.querySelector("b").textContent = a.name;
      zeile.appendChild(span);
      const reihe = document.createElement("span");
      reihe.className = "ms-knopf-reihe";
      reihe.appendChild(knopf("Annehmen", false, () => netz.sende({ t: "annehmen", spieler: a.id })));
      reihe.appendChild(knopf("Ablehnen", false, () => netz.sende({ t: "ablehnen", spieler: a.id })));
      zeile.appendChild(reihe);
      elAnfragen.appendChild(zeile);
    }
  }

  function zeigeRaum(n) {
    // Etappe 6c: solange der Endbildschirm (Wertung) sichtbar ist, nur die
    // Daten aktualisieren – der Bildschirm bleibt auf der Wertung.
    if (entwurfName !== null && n.name === entwurfName.trim().replace(/\s+/g, " ")) entwurfName = null;      // übernommen
    raumDaten = n;
    if (endeSichtbar) return;
    zeigeWarte(null);   // Claude 10.12.: alte „Warte auf …“-Zeile aus der Anfrage weg
    const warZu = elRaum.hidden; zeige("raum"); if (warZu) nachUnten();
    elRaumName.textContent = n.name;
    const masterId = n.leiter;
    // Spielerliste nach Team (Raummaster: neben jedem Mitspieler „Entfernen“;
    // Etappe 6c: Status je Spieler – 📊 schaut die Wertung an)
    elSpieler.textContent = "";
    // Alex 11.12.: Überschrift wie bei Anfragen/Einstellungen (eigener Kasten je Bereich)
    const teamKopf = document.createElement("div");
    teamKopf.className = "einstellungs-zeile";
    teamKopf.innerHTML = "<span class='einstellungs-text'>Teams<small>Wer spielt auf welcher Seite</small></span>";
    elSpieler.appendChild(teamKopf);
    for (const team of ["wasser", "feuer"]) {
      const block = document.createElement("div");
      block.className = "einstellungs-zeile";
      const span = document.createElement("span");
      span.className = "einstellungs-text";
      const icon = team === "wasser" ? "💧" : "🔥";
      // Alex 11.12.: jeder Spieler eine eigene Zeile; Raummaster hat je Mitspieler ein kleines rotes „×“ mit Rückfrage
      span.innerHTML = `<b>${icon} ${team === "wasser" ? "Wasser" : "Feuer"}</b>`;
      const imTeam = n.spieler.filter(s => s.team === team);
      if (!imTeam.length) { const leer = document.createElement("small"); leer.textContent = "– frei –"; span.appendChild(leer); }
      for (const s of imTeam) {
        const z = document.createElement("small");
        z.className = "ms-spieler";
        const name = document.createElement("span");
        name.textContent = `${s.name}${s.id === masterId ? " 👑" : ""}${s.id === n.du ? " (du)" : ""}` +
          (s.z === "wertung" ? " 📊 schaut die Wertung an" : "") +
          (s.z === "weg" ? " 📶 Verbindung weg …" : "");   // Claude 11.12.: wartet 90 s auf Rückkehr
        z.appendChild(name);
        if (raummaster() && s.id !== n.du) {
          const x = document.createElement("button");
          x.className = "ms-x"; x.textContent = "×"; x.title = `${s.name} entfernen`;
          x.setAttribute("aria-label", `${s.name} entfernen`);
          const fragen = () => {
            fragtNach = s.id;
            // Rückfrage in der Zeile: „Name entfernen? Ja / Nein“
            x.hidden = true;
            const frage = document.createElement("span");
            frage.className = "ms-frage";
            frage.append(`${s.name} entfernen? `);
            const ja = document.createElement("button"); ja.className = "ms-ja"; ja.textContent = "Ja";
            const nein = document.createElement("button"); nein.className = "ms-nein"; nein.textContent = "Nein";
            ja.addEventListener("click", () => netz.sende({ t: "entfernen", spieler: s.id }));
            nein.addEventListener("click", () => { fragtNach = null; frage.remove(); x.hidden = false; });
            frage.append(ja, nein);
            z.appendChild(frage);
          };
          x.addEventListener("click", fragen);
          z.appendChild(x);
          if (fragtNach === s.id) fragen();      // Rückfrage überlebt das Neuzeichnen (jede Raum-Nachricht nahm sie einem unter dem Finger weg)
        }
        span.appendChild(z);
      }
      block.appendChild(span);
      const reihe = document.createElement("span");
      reihe.className = "ms-knopf-reihe";
      const eigenes = n.spieler.find(s => s.id === n.du);
      if (eigenes && eigenes.team !== team) {
        // Alex 11.12.: „hierher“ war unklar → ausgeschrieben
        reihe.appendChild(knopf(`Zu ${team === "wasser" ? "Wasser" : "Feuer"} wechseln`, false, () => netz.sende({ t: "team", team })));
      }
      if (reihe.childNodes.length) block.appendChild(reihe);
      elSpieler.appendChild(block);
    }
    zeigeAnfragen(n);
    zeigeEinstellungen(n.einstellungen);
    // Claude 11.12.: Untertitel je Rolle (der Raummaster las sonst „Warte hier – der Raummaster nimmt … an“)
    const untertitel = document.getElementById("raum-untertitel");
    if (untertitel) untertitel.textContent = raummaster()
      ? "Du bist Raummaster: Anfragen annehmen, einstellen und starten."
      : "Warte hier – der Raummaster startet die Runde.";
    elHinweis.textContent = n.zustand === "laeuft" ? "Die Runde läuft …" :
      raummaster() ? (raummasterBotsFüllen()
        ? "Ein Team darf leer bleiben – Bots füllen es. Dann: Los!"
        : "Beide Teams brauchen mindestens einen Spieler. Dann: Los!")
        : "Warte, bis der Raummaster startet.";
    elStart.hidden = !raummaster();
    // Etappe 6c: „Letzte Wertung“ – nur wenn es eine gibt
    elWertungKnopf.hidden = !n.wertung;
    if (!n.wertung) elWertung.hidden = true;
  }

  /** Füllen Bots „gleich“/„gleich + N“ ein leeres Team? (Etappe 6b3) */
  function raummasterBotsFüllen() {
    return !!raumDaten && raumDaten.einstellungen && raumDaten.einstellungen.bots &&
      ["gleich", "gleichPlus"].includes(raumDaten.einstellungen.bots.art);
  }

  // ------------------------------------------------------------ Nachrichten
  netz.beiNachricht((n) => {
    nachrichtDa = true;
    switch (n.t) {
      case "raeume":
        raumListe = n.liste || [];
        // Claude 12.12.: der Server läuft schon mit einem neueren Stand (offener Tab von vor dem Update)
        if (n.v && n.v !== VERSION) zeigeNeuladen();
        if (!elRaum.hidden) return;
        zeigeRaeumeListe();
        break;
      case "anfrage":
        if (n.zustand === "abgelehnt") {
          zeigeWarte(null);
          zeigeFehler(`${n.master} hat deine Anfrage abgelehnt.`);
        } else if (n.zustand === "gestartet") {
          zeigeWarte(null);
          zeigeFehler("Die Runde hat gerade ohne dich begonnen. Frag danach noch einmal an.");
        } else if (n.zustand === "aufgeloest") {
          zeigeWarte(null);
          zeigeFehler("Der Raum wurde aufgelöst – es ist niemand mehr drin.");
        } else {
          zeigeWarte({ name: n.master, raum: n.raum });
          zeigeFehler("");
        }
        break;
      case "entfernt":
        // Raummaster hat uns entfernt
        willRaum = false; inRunde = false; entwurfName = null; fragtNach = null;
        if (beiRundeWeg) beiRundeWeg();
        zeige("mehrspieler");
        raumDaten = null; raumSchluessel = null; stoppeRueckkehr(); merkeRaum();
        zeigeFehler(n.grund === "leerlauf" ? "Der Raum wurde geschlossen – es hat sich zu lange nichts getan."
          : n.grund === "fehler" ? "Die Runde ist wegen eines Serverfehlers abgebrochen – bitte einen neuen Raum eröffnen."
          : "Der Raummaster hat dich aus dem Raum entfernt.");
        break;
      case "raum":
        if (nachLaden) { nachLaden = false; if (document.getElementById("start-bildschirm").hidden) willRaum = false; }      // spielt inzwischen allein: nicht hineinplatzen
        if (!willRaum) { if (n.zustand !== "laeuft") netz.sende({ t: "verlassen" }); break; }
        stoppeRueckkehr();
        // Claude 24.12.: Verlässt ein Mitspieler die laufende Runde, kommt auch eine Raum-Nachricht – sie legte bei allen anderen den Raum-Bildschirm über das Spiel
        if (inRunde && n.zustand === "laeuft") { raumDaten = n; break; }
        zeigeRaum(n);
        if (startWunsch && Date.now() - startWunsch < 20000 && raummaster() && n.zustand === "wartet") netz.sende({ t: "start" });
        startWunsch = 0;
        break;
      case "raumSchluessel": raumSchluessel = n.schluessel; merkeRaum(); break;
      case "raumWeg":
        // Claude 11.12.: Rückkehr nicht mehr möglich (Raum zu, Frist vorbei, Runde läuft schon)
        raumDaten = null; raumSchluessel = null; stoppeRueckkehr(); merkeRaum(); willRaum = false;
        if (nachLaden) { nachLaden = false; break; }      // stiller Versuch nach dem Neuladen
        zeige("mehrspieler");
        zeigeFehler("Du warst zu lange weg – dein Platz im Raum ist nicht mehr frei.");
        break;
      case "chat":
        // Etappe 6c: einzelne Nachricht ({von,text,zeit}) oder Verlauf ({verlauf})
        if (Array.isArray(n.verlauf)) chatZuruecksetzen(n.verlauf);
        else { chatNachrichten.push(n); if (chatNachrichten.length > 50) chatNachrichten.shift(); chatZeile(n); }
        break;
      case "fehler":
        if (/Schlüssel/.test(n.text || "")) { vergissWieder(); break; }   // Etappe 6c: Schlüssel abgelaufen (die Runde ist vorbei – keine Meldung nötig)
        if (n.neuladen) { zeigeNeuladen(); break; }
        if (!elRaum.hidden || endeSichtbar) zeigeMeldung(n.text);
        else { zeigeFehler(n.text); if (elMs.hidden === false && !warteAuf) netz.sende({ t: "liste" }); }      // z. B. „Raum nicht gefunden“: Liste gleich auffrischen
        break;
      case "los":
        willRaum = true; inRunde = true; elWertung.hidden = true; seitStartSichtbar = true;
        endeSichtbar = false;
        zeige(null);
        beiLos(n);
        break;
      case "zustand": beiZustand(n.daten); break;
      case "ereignis":
        if (n.e && n.e.typ === "rundenende") { endeSichtbar = true; inRunde = false; nachUnten(); }   // Etappe 6c: Wertung bleibt
        beiEreignis(n.e);
        break;
    }
  });
  netz.beiClose((ereignis) => {
    const warVerbunden = verbunden || nachrichtDa; nachrichtDa = false;
    // Der Server hat uns bewusst abgewiesen (voll, zu viele Verbindungen): Meldung stehen lassen, nicht sofort wieder anklopfen (lief sonst im Kreis)
    if (ereignis && (ereignis.code === 1013 || ereignis.code === 1008) && !elMs.hidden) { verbunden = false; willRaum = false; zeigeWarte(null); if (elFehler.hidden) zeigeFehler("Der Spielserver nimmt gerade niemanden mehr auf – später wieder versuchen."); return; }
    verbunden = false;
    inRunde = inRunde && !(ereignis && ereignis.code === 4001);
    if (ereignis && ereignis.code === 4001 && !elRaum.hidden) { raumDaten = null; raumSchluessel = null; willRaum = false; zeige("mehrspieler"); zeigeFehler("Der Raum ist jetzt in einem anderen Fenster offen."); return; }
    const abgeloest = !!ereignis && ereignis.code === 4001;   // in einem anderen Fenster weitergespielt (22.12.) – nicht zurückholen
    // Claude 11.12.: im wartenden Raum (vor/nach der Runde) selbst zurückkehren
    if (!abgeloest && raumDaten && raumDaten.zustand !== "laeuft" && raumSchluessel) {
      seitStartSichtbar = false;
      starteRueckkehr();
      return;
    }
    if (warVerbunden && (seitStartSichtbar || raumDaten)) {
      seitStartSichtbar = false;
      beiVerbindungVerloren(ereignis);
      return;
    }
    // Claude 24.12.: Abriss in der Raumliste – vorher stand „Warte auf …“ für immer da und die Liste blieb auf dem alten Stand
    if (warVerbunden && !elMs.hidden) {
      const hatteAnfrage = !!warteAuf; willRaum = false; zeigeWarte(null);
      neuVerbinden(hatteAnfrage ? "Die Verbindung war kurz weg – bitte noch einmal anfragen." : "");
    }
  });
  async function neuVerbinden(hinweis) {
    zeigeFehler("Verbindung unterbrochen – verbinde neu …");
    for (let i = 0; i < 40 && !elMs.hidden; i++) {
      try { await sorgeFuerVerbindung(); netz.sende({ t: "liste" }); zeigeFehler(hinweis); return; } catch { await new Promise(r => setTimeout(r, 3000)); }
    }
    if (!elMs.hidden) { raumListe = []; zeigeRaeumeListe(); zeigeFehler("Kein Spielserver erreichbar. Später wieder versuchen."); }
  }

  // ------------------------------------------------------------ Nach dem Neuladen zurück in den wartenden Raum (Claude 24.12.)
  // Der Schlüssel lag nur im Arbeitsspeicher: Wer im Raum neu lud (oder dessen Handy den Tab verwarf), kam 90 s lang weder zurück noch in einen neuen Raum
  let nachLaden = false;
  function merkeRaum() { try { if (raumSchluessel) sessionStorage.setItem("dwRaum", JSON.stringify({ s: raumSchluessel })); else sessionStorage.removeItem("dwRaum"); } catch { /* gesperrt */ } }
  (async () => {
    let s = null; try { s = JSON.parse(sessionStorage.getItem("dwRaum") || "null"); } catch { /* egal */ }
    if (!s || !s.s || laeseWieder()) return;
    try { await sorgeFuerVerbindung(); if (raumDaten || !elMs.hidden) return; nachLaden = true; willRaum = true; netz.sende({ t: "zurueckInRaum", schluessel: s.s }); } catch { /* kein Netz */ }
  })();

  // ------------------------------------------------------------ Test-/Debug-Haken
  const pruefHaken = {
    oeffne: () => zeige("mehrspieler"),
    name: (n) => { elName.value = n; merke("dwName", n); },
    erstelle: (n) => { elName.value = n; document.getElementById("ms-erstellen").click(); },
    // Etappe 6b4: Anfrage statt Code
    frageAn: async (raumId, n) => { elName.value = n; await verbindeUndSende({ t: "anfragen", raum: raumId, name: n.trim().slice(0, 16), v: VERSION }); },
    anfrageZurueck: () => netz.sende({ t: "anfrageZurueck" }),
    annehmen: (id) => netz.sende({ t: "annehmen", spieler: id }),
    ablehnen: (id) => netz.sende({ t: "ablehnen", spieler: id }),
    entfernen: (id) => netz.sende({ t: "entfernen", spieler: id }),
    team: (t) => { if (raumDaten) netz.sende({ t: "team", team: t }); },
    stelle: (o) => { if (raumDaten) netz.sende({ t: "einstellungen", ...o }); },
    starte: () => { if (raumDaten) netz.sende({ t: "start" }); },
    verlassen: () => { netz.sende({ t: "verlassen" }); willRaum = false; raumDaten = null; raumSchluessel = null; stoppeRueckkehr(); zurStartseite(); },
    raumSchluessel: () => raumSchluessel,
    info: () => raumDaten,
    raeume: () => raumListe,
    warteAuf: () => warteAuf,
    fehlerText: () => (elMeldung.hidden ? elFehler.textContent : elMeldung.textContent),
    // Etappe 6c: Chat + Endbildschirm + „Zurück in den Raum“
    sage: (text) => netz.sende({ t: "chat", text: String(text).slice(0, 200) }),
    chat: () => chatNachrichten.slice(),
    endeSichtbar: () => endeSichtbar,
    zurueckInDenRaum: () => { endeSichtbar = false; netz.sende({ t: "zurueck" }); },
    letzteWertungZeigen: () => elWertungKnopf.click(),
  };

  if (istLokal() || new URLSearchParams(location.search).has("debug")) window.__ms = pruefHaken;

  // Claude 12.12.: zurueckInDenRaum gehört zur Schnittstelle – main.js ruft es beim Knopf „Zurück in den Raum“
  // (vorher gab es die Funktion nur am Prüf-Haken window.__ms; der Knopf selbst lief ins Leere)
  return { zeige, hatRaum: () => !!raumDaten, zurueckInDenRaum: pruefHaken.zurueckInDenRaum };
}