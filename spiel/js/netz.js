// netz.js – Etappe 6b2: Mehrspieler-Verbindung des Browsers zum Spielserver.
// Verbindet per WebSocket (Protokoll: server/PROTOKOLL.md), leitet Nachrichten
// weiter und puffert/interpoliert die Zustände fremder Drachen, damit sie bei
// 20 Zuständen/s flüssig fliegen (Position linear, Winkel auf kürzestem Weg,
// Darstellung ~100 ms in der Vergangenheit).
//
// Server-Adresse: Standard ist die Seite selbst mit "ws" am Ende des Pfads
// (https://…/drachenwacht/ → wss://…/drachenwacht/ws). Zum Testen per
// ?server=ws://127.0.0.1:8879/ws überschreibbar.

// ---------------------------------------------------------------- Verbindung
export function erzeugeNetz() {
  let ws = null;
  const nachrichtFns = new Set();
  const closeFns = new Set();

  function verteile(n) {
    for (const fn of nachrichtFns) {
      try { fn(n); } catch (e) { console.error("netz: Handler-Fehler", e); }
    }
  }

  return {
    istVerbunden: () => !!ws && ws.readyState === WebSocket.OPEN,
    /** Verbindet auf; liefert die WS-Instanz (Promise). */
    verbinde(url) {
      return new Promise((resolve, reject) => {
        // Claude 12.12.: eine alte Verbindung nicht offen liegen lassen (Wiederverbinden baute sonst jedes Mal
        // eine weitere auf; ihre Ereignisse werden abgehängt, damit ihr „close“ nichts mehr auslöst)
        if (ws) { const alt = ws; alt.onopen = alt.onerror = alt.onmessage = alt.onclose = null; try { alt.close(); } catch {} }
        try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
        // höchstens 10 s auf den Aufbau warten (22.12.) – sonst hinge ein Versuch im toten Netz minutenlang
        const dieser = ws, frist = setTimeout(() => { if (dieser.readyState === WebSocket.CONNECTING) { try { dieser.close(); } catch {} } reject(new Error("Zeitüberschreitung")); }, 10000);
        ws.onopen = () => { clearTimeout(frist); resolve(dieser); };
        ws.onerror = () => { clearTimeout(frist); reject(new Error("Verbindung fehlgeschlagen")); };
        ws.onmessage = (m) => {
          let n = null;
          try { n = JSON.parse(m.data); } catch { return; }
          if (n && n.t) verteile(n);
        };
        ws.onclose = (e) => { for (const fn of closeFns) { try { fn(e); } catch {} } };
      });
    },
    sende(o) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
    },
    beiNachricht(fn) { nachrichtFns.add(fn); },
    beiClose(fn) { closeFns.add(fn); },
    schliesse() { try { if (ws) ws.close(); } catch {} },
  };
}

/** Läuft die Seite auf dem eigenen Rechner (Entwicklung/Tests)? */
export function istLokal() {
  return ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);
}

/** Standard-Server-Adresse aus der Seiten-URL (?server= überschreibt). */
export function serverUrl() {
  // Claude 12.12.: ?server= nur beim lokalen Testen – online ließ sich die Seite sonst per Link an einen
  // fremden Spielserver hängen (der dann Namen/Wertung/Chat liefert)
  const param = new URLSearchParams(location.search).get("server");
  if (param && istLokal()) return param;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const pfad = location.pathname.replace(/\/[^/]*$/, "/");   // Verzeichnis der Seite
  return `${proto}//${location.host}${pfad}ws`;
}

// ---------------------------------------------------------------- Etappe 6c: Wiederverbinden
// Beim „los“ schickt der Server einen geheimen Schlüssel (Raum + Drache).
// Der Client merkt ihn sich (sessionStorage UND localStorage mit Ablauf) und
// meldet sich nach einem Neuladen/Verbindungsabbriss mit `wieder{schluessel}`
// wieder an – solange die Runde läuft (der Server macht den Schlüssel am
// Rundenende ungültig).
const WIEDER_SCHLUESSEL = "dwWieder";

/** {schluessel, ablauf} für die laufende Runde merken. */
export function speichereWieder(o) {
  const daten = JSON.stringify(o);
  try { sessionStorage.setItem(WIEDER_SCHLUESSEL, daten); } catch {}
  try { localStorage.setItem(WIEDER_SCHLUESSEL, daten); } catch {}
}

/** Gültigen gespeicherten Schlüssel holen (sonst null – abgelaufen/fehlend). */
export function laeseWieder() {
  let roh = null;
  try { roh = sessionStorage.getItem(WIEDER_SCHLUESSEL) || localStorage.getItem(WIEDER_SCHLUESSEL); } catch {}
  if (!roh) return null;
  try {
    const o = JSON.parse(roh);
    if (!o || typeof o.schluessel !== "string" || !(Date.now() < o.ablauf)) return null;
    return o;
  } catch { return null; }
}

export function vergissWieder() {
  try { sessionStorage.removeItem(WIEDER_SCHLUESSEL); } catch {}
  try { localStorage.removeItem(WIEDER_SCHLUESSEL); } catch {}
}

// ---------------------------------------------------------------- Interpolation
/** Kürzester Weg zwischen zwei Winkeln (Bogenmaß), Ergebnis im Bereich um a. */
function lerpWinkel(a, b, t) {
  const zw = Math.PI * 2;
  let d = (b - a) % zw;
  if (d > Math.PI) d -= zw;
  if (d < -Math.PI) d += zw;
  return a + d * t;
}

/**
 * Puffert die Drachenzustände aller clients und liefert die Lage
 * VERZÖGERUNG SEKUNDEN in der Vergangenheit, zwischen zwei Zuständen
 * interpoliert. Aufruf: interp.neuerZustand(daten.drachen) bei jedem
 * "zustand"; interp.lage(id, performance.now()) pro Bild.
 */
export function erzeugeInterpolation(verzoegerungSek = 0.1) {
  const puffer = new Map();        // serverDracheId -> [{t, p, y, pi, r}]
  const MAX_EINTRÄGE = 20;

  function neuerZustand(drachen) {
    const jetzt = performance.now();
    for (const s of drachen) {
      let list = puffer.get(s.i);
      if (!list) { list = []; puffer.set(s.i, list); }
      list.push({ t: jetzt, p: s.p, y: s.y, pi: s.pi, r: s.r });
      if (list.length > MAX_EINTRÄGE) list.splice(0, list.length - MAX_EINTRÄGE);
    }
  }

  function vergessen(ids) {
    for (const id of ids) puffer.delete(id);
  }

  /** {pos:[x,y,z], yaw, pitch, roll} – null, wenn für die Id noch nichts da ist. */
  function lage(id, jetztMs) {
    const list = puffer.get(id);
    if (!list || list.length === 0) return null;
    const z = jetztMs - verzoegerungSek * 1000;
    if (list.length === 1 || z <= list[0].t) return { pos: list[0].p, yaw: list[0].y, pitch: list[0].pi, roll: list[0].r };
    const letzter = list[list.length - 1];
    if (z >= letzter.t) return { pos: letzter.p, yaw: letzter.y, pitch: letzter.pi, roll: letzter.r };
    let a = list[0], b = list[list.length - 1];
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].t <= z && list[i + 1].t >= z) { a = list[i]; b = list[i + 1]; break; }
    }
    const spanne = b.t - a.t;
    const t = spanne > 0 ? (z - a.t) / spanne : 1;
    return {
      pos: [a.p[0] + (b.p[0] - a.p[0]) * t,
            a.p[1] + (b.p[1] - a.p[1]) * t,
            a.p[2] + (b.p[2] - a.p[2]) * t],
      yaw: lerpWinkel(a.y, b.y, t),
      pitch: lerpWinkel(a.pi, b.pi, t),
      roll: lerpWinkel(a.r, b.r, t),
    };
  }

  return { neuerZustand, lage, vergessen };
}
