# Drachenwacht – Mehrspieler-Protokoll (Etappe 6c)

JSON-Nachrichten über WebSocket `ws://127.0.0.1:8790/ws` (Port aus `PORT`).
Jede Nachricht ist ein Objekt mit Feld `t` (Typ). Nachrichten > 4 kB werden
abgelehnt (ws `maxPayload`), max. 40 Nachrichten/s je Client (Rest verwerfen).
`GET /gesund` (gleicher Port) liefert JSON mit Räumen, Spielerzahl und Speicher.

**Kein Raum-Code mehr** (Alex 10.12.): Räume haben einen Namen („Raum von
<Ersteller>“; interne Id bleibt, sie ist für Menschen unbrauchbar). Wer
„Mit Freunden“ wählt, sieht die offenen Räume und fragt an; der Raummaster
lässt herein. `beitreten{code}` entfällt.

## Client → Server

| t | Felder | Bedeutung |
|---|---|---|
| `erstelle` | `name` (1–16 Zeichen, ohne Steuer-/unsichtbare Zeichen und ohne `< > & " '`; nicht „Raum“), optional `v` (Version aus `spiel/js/version.js`) | Raum eröffnen; Absender wird Raummaster |
| `liste` | – | Raumliste anfordern (Client öffnet „Mit Freunden“) |
| `anfragen` | `raum` (interne Id), `name` | Anfrage beim Raummaster stellen (nur aus dem Menü, nicht aus einem Raum; höchstens 10 offene Anfragen je Raum, ein Spieler höchstens eine) |
| `anfrageZurueck` | – | eigene offene Anfrage zurücknehmen |
| `annehmen` | `spieler` (Id der **Anfrage**) | nur Raummaster; Anfragender kommt ins kleinere Team |
| `ablehnen` | `spieler` (Id der **Anfrage**) | nur Raummaster; Anfragender erfährt „abgelehnt“ |
| `entfernen` | `spieler` (Id eines **Spielers**) | nur Raummaster; entfernt den Mitspieler aus dem Raum (er erfährt „entfernt“) |
| `team` | `team`: `wasser`\|`feuer` | Teamwahl vor dem Start (neu Beitretenende: kleineres Team) |
| `einstellungen` | optional: `modus` (stadt\|tdm\|ei), `dauerMin` (5/10/15/20/30; tdm fest 10), `ziel` (TDM-Abschüsse), `stadtZaehlt` (wird ignoriert – Stadtbonus seit 10.12. abgeschafft), `eiZiel` (1–9), `schwierigkeit` (leicht\|normal\|schwer), `bots` (`{art: keine\|gleich\|gleichPlus, plus: 0–3}`), `botErsatz` (bool, Standard an: Bot übernimmt nach Verbindungsabbruch) | nur Raummaster |
| `raumname` | `name` (1–28 Zeichen, ohne Steuerzeichen und `< > & " ' \``) | nur Raummaster; neuer Raumname (Standard „Raum von <Name>“) – an alle im Raum und in die Raumliste |
| `start` | – | nur Raummaster; startet den Raum-Worker |
| `lage` | `pos:[x,y,z]`, `yaw`, `pitch`, `roll`, `tempo`, `spucken` (bool), optional `vn`/`vk` (Zielkreis-Katapult: −1..1) | eigene Drachen-Lage, ~20×/s; ungültige Werte werden still verworfen |
| `abheben` | – | aus dem Nest abheben (Nest-Phase) |
| `wieder` | `schluessel` (aus `los`) | Etappe 6c: Wiederverbinden während der Runde; Server antwortet mit `los` (+ `wieder:true`) und `chat{verlauf}` |
| `chat` | `text` (1–200 Zeichen) | Etappe 6c: Chat-Nachricht (Flutbremse 1/s, Server kürzt Steuerzeichen weg) |
| `zurueck` | – | Etappe 6c: „Zurück in den Raum“ vom Endbildschirm (nur zwischen den Runden) |
| `verlassen` | – | Raum verlassen |
| `zurueckInRaum` | `schluessel` (aus `raumSchluessel`) | Claude 11.12.: nach Verbindungsabbruch im wartenden Raum ohne neue Anfrage zurück (Name, Team, Raummaster bleiben). Antwort: `raum` – oder `raumWeg`, wenn die Frist (`DW_LOBBY_GNADE`, 90 s) vorbei/der Raum zu/die Runde schon gestartet ist |

Bots: `keine` (auch ungleich), `gleich` (beide Teams auf die Größe des größeren,
mind. 3), `gleichPlus` (+N). Nie mehr als 6 je Team. Mit Bots „gleich“/„gleichPlus“
darf ein Team leer bleiben (Bots füllen es); nur bei Bots „keine“ brauchen beide
Teams einen Menschen (6b3). Nur mit `DW_TEST=1` zusätzlich: `testTornado{art}`
und `testFeuere{x,z}` lösen im Raum Tornado/Feuerball aus (pi-tests/51).

## Server → Client

| t | Felder | Bedeutung |
|---|---|---|
| `raeume` | `liste:[{id, name, master, spieler, modus, max}]` | Raumliste – nur Räume, die auf Mitspieler warten (zustand `wartet`, nicht voll, mindestens ein Spieler; ein leerer Raum verschwindet sofort aus der Liste und schließt nach `DW_LEERZEIT`). Wer einen Raum verlässt oder entfernt wird, bekommt sie sofort. Geht an alle, die in keinem Raum sind, bei jeder Änderung (und auf `liste{}`) |
| `anfrage` | `raum`, `raumName`, `name` (Anfragender), `master` (Raummaster), optional `zustand`: `abgelehnt`\|`aufgeloest`\|`gestartet` | ohne `zustand`: Anfrage angenommen wartet auf Antwort („Warte auf …“); mit `zustand`: Outcome für den Anfragenden |
| `raum` | `id`, `name`, `du`, `leiter`, `spieler:[{id,name,team,z}]`, `einstellungen`, `zustand`, optional `anfragen:[{id,name}]` (nur Raummaster), optional `wertung` (Ende-Details der letzten Runde, Etappe 6c) | Raumübersicht (bei Beitritt/Änderung). `z` = Status je Spieler: `raum` im Raum \| `wertung` = „📊 schaut die Wertung an“ |
| `entfernt` | – | Raummaster hat dich aus dem Raum entfernt |
| `raumSchluessel` | `schluessel` | geheimer Raum-Schlüssel für `zurueckInRaum` (beim Beitritt, nach jeder Rückkehr und nach dem Rundenende neu) |
| `raumWeg` | – | Rückkehr nicht möglich – Platz ist weg |
| `los` | `seed`, `modus`, `dauer`, `dracheId`, `team`, `art`, `schluessel`, optional `wieder: true` | Runde started – eigene Drache-Id + geheimer Wiederverbindungs-Schlüssel (≥ 16 Bytes, nur je laufende Runde gültig) |
| `chat` | `von`, `text`, `zeit` – oder `verlauf:[…]` (beim Beitritt/Wiederkehren) | Etappe 6c: Chat (letzte 50 je Raum, nur im Speicher) |
| `zustand` | `daten` (Welt-Abbild, 20×/s) | siehe unten |
| `ereignis` | `e` (Kern-Ereignis, u. a. `abschuss`, `rundenende`, `rundenwechsel`, `hinweis`, `katapultEinschlag{pos}`) | Spielereignisse |
| `fehler` | `text` | Ablehnung/Fehler (Runde läuft, voll, ungültige Einstellung …) |

Geht der Raummaster: der nächste Spieler wird Raummaster (neues `raum{leiter}`
an alle; offene Anfragen bleiben bei ihm). Raum leer → offene Anfragende
erfahren `anfrage{…, zustand:"aufgeloest"}`.

### Etappe 6c: Rundenende, Abbruch, Wiederverbinden
- **Rundenende** (bzw. Match-Ende beim Ei): der Server beendet den Worker,
  der Raum ist wieder `wartet` und steht wieder in der Liste; alle Spieler
  bekommen den Status `wertung` und die Ende-Details (`wertung` im `raum{}`);
  `zurueck{}` setzt den Status auf `raum`. Startet der Raummaster, werden
  alle mitgenommen.
- **Verbindung weg während der Runde**: der Drache fliegt im Worker von
  selbst zum eigenen Nest (Rückflug angreifbar, im Nest sicher); nach
  `DW_BOTZEIT` s (15) übernimmt eine Bot-Steuerung. `wieder{schluessel}`
  ordnet die Verbindung dem Spieler zu (Bot gibt ab; `los` mit `wieder:true`).
  Raum während der Runde leer → `DW_LEERZEIT_RUNDE` s (120) warten, dann zu.

### `zustand.daten` (kompakt, 20×/s; kurze Feldnamen sparen Daten)
- `drachen`: je Drache `{i, a (0=wasser/1=feuer), t (Team), p:[x,y,z], y (yaw), pi (pitch), r (roll), te (Tempo), ph (Phase: n=fest/nest, f=flug, s=sturz, t=todt, w=wartet, p=geparkt), g (Gesundheit), sp (spuckt), v ([Tank, Glut] 0..1 – nur bei Spielerdrachen; der Client übernimmt den eigenen Wert in seine Anzeige)}`
- `haeuser`: nur **geänderte** Häuser (`{i, z (zustand), f (Feuer), g (Gesundheit), a (Aufbau)}`);
  `hv: 1` → Liste enthält ALLE Häuser (alle ~2 s)
- `tornados`, `katapult` (`{b, l, s, x, y, z, f}`; `f` = fliegende Feuerbälle
  `[{i (Schuss-Id), v:[x,y,z] (Start), n:[x,y,z] (Ziel), t (0..1, Bahn = Parabel
  mit Scheitel 130 m – Client rechnet die Position nach)]`), `ei` (`{z, t, p}`),
  `runde` (`{modus, laeuft, zeitRest, rundeNr, rundenSiege}`), `zeit`
- `tl`: Tornado-Anzeige je Team – `w`/`f` Ladung (0..1), `aw`/`af` Abklingzeit nach dem Zerfall (s),
  `kw`/`kf` wie viele gerade mitmachen (kreisen oder als KI dorthin fliegen), `nw`/`nf` wie viele es braucht,
  `rw`/`rf` Restzeit eines laufenden Tornado-Rufs, `sw`/`sf` so lange ist kein neuer Ruf möglich (s)
- Client → Server `tornadoRuf` (ohne Felder): ruft das eigene Team zum Tornado; der Server prüft (Runde läuft,
  Drache lebt, kein eigener Tornado aktiv/abklingend, 40 s Abstand je Team) und meldet das Ergebnis über `tl`
- `griff` (Greifen, seit 24.12.2026): `{g: [[Angreifer, Opfer, Gegenwehr 0..1], …], t: [[Opfer, vx, vy, vz, Rest s], …] (taumelt nach dem Loslassen),
  p: [[Drache, Restpause s], …]}`. Der Server entscheidet; der Client hängt das Opfer nur an die richtige Stelle
- Server → Client `ereignis{e:{typ:"meldung", text}}`: Abschussmeldung für alle („X hat Y gelöscht.“). `los` trägt `namen:[[dracheId, name]]`; `entfernt` kann `grund:"fehler"` haben (Runde wegen Serverfehler abgebrochen).
- Client → Server `greif` (ohne Felder): die Greiftaste – packt zu oder lässt los, je nach Lage. Höchstens 25/s,
  mehr wird still verworfen. Während ein Drache gepackt ist oder taumelt, zählen seine eigenen Lagemeldungen nicht
- Client → Server `ringen{s}`: ein Druck beim Kräftemessen im Griff: `-1`/`1` = Rolle links/rechts, nur der Wechsel zählt – der Gepackte
  befreit sich damit, der Packende hält damit fest. Auf Dauer 20/s (kurze Schwälle bis 5), wirksam alle 0,09 s. `lage` trägt dazu `au` (Ausdauer 0..1)
- Client → Server `spass{wer: "schaf"|"mensch", i, an, v?}`: Schaf oder Bewohner hochgenommen/losgelassen (nur Bild, keine Spielwirkung);
  wird geprüft und als `ereignis{typ:"spass", d, wer, i, an, v}` an alle im Raum weitergereicht (je Richtung höchstens 5/s)
- Ereignisse `griff{a, o}`, `griffEnde{a, o, wie: los|gerissen|schmerz|aufschlag|tot}`, `griffAufschlag{a, o, beide, pos, tempo (= Härte m/s), wo: fels|bau|see|lava, fremd, schaden}`, `griffGefangen{a, o}`
- `rundenende.details.verlauf` (nur Stadtmodus): `{schritt: 5, werte: [100, …]}` – Stadt in % alle 5 s (Kurve am Ende)


Eigene Gesundheit/Phase des eigenen Drachen stehen in `zustand.drachen`
(Eintrag `id === dracheId` aus `los`). Der Server entscheidet Treffer/Tod/
Wiedereinstieg; der Client übernimmt das (6b2).

## Hauptthread ↔ Raum-Worker (intern, `node:worker_threads`)
`start{konfig}`, `lage{id,…}`, `abheben{id}`, `verlassen{id}`, `stop` ↔
`los{drachen:[{id,dracheId,…}]}`, `zustand{daten}`, `ereignis{e}`,
`statistik{schritte,msMittel,msMax,rssMB}` (alle 5 s), `fehler{text}`.
Etappe 6c zusätzlich Hauptthread → Worker: `abgeschnitten{id}` (Heimflug),
`botUebernehmen{id}`, `wiedergekommen{id}`.

## Umgebungsvariablen (Server)
`PORT` (8790), `DW_MAX_RAEUME` (2), `DW_LEERZEIT` (60 s bis Schließung eines
leeren Raums), `DW_ALTER_LADER=1` (Node-20-Ladepfad in den Workern).
Etappe 6c: `DW_BOTZEIT` (15 s bis Bot-Übernahme), `DW_LEERZEIT_RUNDE` (120 s;
leerer Raum während der Runde), `DW_CHATPAUSE` (1000 ms Chat-Flutbremse je
Spieler), `DW_TEST=1` (zusätzlich `testTornado`/`testFeuere` und kurze
Test-Rundenlängen `dauerMin` 0.25/0.5/1).


## Lebenszeichen

Der Server schickt jeder Verbindung alle `DW_HERZSCHLAG_MS` (Standard 15 000) ein WebSocket-Ping; Browser antworten
selbst. Bleiben zwei Antworten aus, trennt der Server die Verbindung (wie ein Verbindungsabbruch: im Raum → Platz frei,
in der Runde → Heimflug + Bot; im wartenden Raum bleibt der Spieler 90 s als „weg“ (`z: "weg"`) und kann mit `zurueckInRaum` zurück). So belegen tote Verbindungen (Handy weg, Netzwechsel) keinen Platz.


## Grenzen und Schutz (Claude 12.12.2026)

- Namen (Spieler und Raum): ohne `< > & " ' \`` und Rückstrich, ohne Steuer- und unsichtbare Zeichen; Spielernamen
  nicht „Raum“, „Server“, „System“, „Du“. Gleiche Namen im Raum bekommen eine Nummer („Alex 2“).
- `erstelle`/`anfragen` dürfen `v` (Version) mitschicken; passt sie nicht, antwortet der Server mit
  `fehler{text, neuladen:true}`. `raeume{…, v}` nennt die Version des Servers.
- `entfernt{grund:"leerlauf"}`: der Raum wurde geschlossen, weil sich `DW_RAUM_LEERLAUF` s nichts getan hat.
- Rundenende ohne verbundene Spieler schließt den Raum.
- Weitere Umgebungsvariablen: `DW_MAX_VERBINDUNGEN` (300), `DW_MAX_PRO_ADRESSE` (40), `DW_RAEUME_PRO_ADRESSE`
  (= `DW_MAX_RAEUME`), `DW_RAUM_LEERLAUF` (1800 s), `DW_PROXY=1` (Adresse aus `X-Forwarded-For`),
  `DW_ORIGINS` (erlaubte Herkunft, kommagetrennt), `DW_VERSION_PFLICHT=1`.
- `lage`: die Position wird zusätzlich auf den Boden angehoben (nie unter dem Gelände).
