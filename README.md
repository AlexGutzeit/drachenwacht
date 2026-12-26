# 🐉 Drachenwacht

Drachen über einer mittelalterlichen Stadt: **Feuerdrachen wollen sie niederbrennen, Wasserdrachen wollen sie retten.**
Ein 3D-Browserspiel mit three.js, spielbar mit Tastatur, Maus, Touch oder Gamepad, allein gegen KI-Drachen oder mit Freunden.

- **Drei Spielmodi mit je einem klaren Ziel.** Kampf um die Stadt, Team-Death-Match und Goldenes Ei
- **Zwei Ansichten.** Von hinten oder aus den Augen des Drachen, jederzeit im Flug umschaltbar
- **Drei gegen drei.** Allein mit zwei KI-Gefährten, im Mehrspieler füllen Bots die Teams auf
- **Mehrspieler mit Server.** Ein kleiner Node-Server rechnet die gemeinsame Welt, die Browser zeichnen und steuern
- **Läuft auch ohne Server.** Der Einzelspieler braucht nur einen statischen Webserver
- **Ausgeglichen.** Beide Strahlen fliegen und wirken gleich, je Modus über viele Runden KI gegen KI abgestimmt

> Lizenz des Codes: [MIT](LICENSE). Modelle (Häuser von McUles: nicht frei) und Bibliothek siehe [Danksagung](#-lizenz-und-danksagung).

![Wasserdrache löscht über der brennenden Stadt](bilder/flug.jpg)

| | |
|---|---|
| ![Wasser- und Feuertornado prallen über der Stadt aufeinander](bilder/tornados.jpg) | ![Ein Wasserdrache hat einen Feuerdrachen gepackt, beide stürzen ab](bilder/greifen.jpg) |
| Wasser- und Feuertornado prallen aufeinander | Im Sturz: Wer im Wechsel schneller drückt, gewinnt |

---

## Inhalt

- [🎯 Spielen](#-spielen)
  - [Spielmodi](#spielmodi) · [Bedienung](#bedienung) · [Waffen und Gefahren](#waffen-und-gefahren) ·
    [👥 Mehrspieler](#-mehrspieler)
- [🧱 Aufbau](#-aufbau)
- [🚀 Selbst betreiben](#-selbst-betreiben)
  - [Nur das Spiel](#nur-das-spiel) · [Mit Mehrspieler](#mit-mehrspieler) · [Einstellungen](#einstellungen-env-variablen)
- [🧪 Prüfen](#-prüfen)
- [📄 Lizenz und Danksagung](#-lizenz-und-danksagung)

---

## 🎯 Spielen

![Einzelspieler: Modus, Team, Schwierigkeit und Rundenlänge wählen](bilder/start.jpg)

Das Hauptmenü bietet **Einzelspieler**, **Mehrspieler**, **Einstellungen** und **Anleitung**. Im Einzelspieler
wählt man Modus, Team, Schwierigkeit und Rundenlänge; die Einleitung oben erklärt den gewählten Modus.

### Spielmodi

| Modus | Ziel | Ende |
|---|---|---|
| **Kampf um die Stadt** | Nur die Stadt zählt. Wasser löscht, Feuer zündet an. | Es zählt der Stand am Rundenende: ab 50 % der Stadt gewinnt Wasser, darunter Feuer (kein vorzeitiger Sieg); in der letzten Minute wird der Stand hervorgehoben, der Endbildschirm zeigt den Verlauf als Kurve |
| **Team-Death-Match** | Nur Abschüsse zählen. | Wer zuerst das Ziel (Standard 20) erreicht oder nach 10 min mehr hat; bei Gleichstand Verlängerung – der nächste Abschuss gewinnt (höchstens 2 min) |
| **Goldenes Ei** | Nur abgelieferte Eier zählen. Das Ei liegt auf dem Marktplatz und muss ins eigene Nest. | Wer abliefert, gewinnt die Runde; ohne Ablieferung unentschieden. Wird das Ei bei Zeitablauf getragen, läuft die Runde weiter, bis es ankommt oder fällt. Gewonnene Runden 1–9 (Standard 3) |

Abschüsse, Tode, gelöschte und entzündete Häuser stehen in jedem Modus in der Wertung. Stirbt ein Drache an einer
Gefahr (Flammen, See, Dampf, Tornado), zählt der Abschuss für den Gegner, der ihn in den letzten 5 s getroffen hat.
Stirbt er im gegnerischen Tornado ohne solchen Treffer, bekommt **jeder, der den Tornado mit aufgeladen hat**, den
Abschuss (im Team-Death-Match zählt fürs Team ein Punkt).

### Bedienung

Tastatur, Maus, Touch und Gamepad funktionieren nebeneinander, umschalten muss man nichts.

| | Tastatur/Maus | Handy/Tablet (Touch) | Gamepad |
|---|---|---|---|
| Nase hoch/runter · Kurve | W/S oder ↑/↓ · A/D oder ←/→ | **Joystick links** | **linker Stick** |
| Schubhebel (Schweben … Boost) | Umschalt schneller · Strg oder C langsamer · Mausrad | Hebel rechts (bleibt stehen) | RT vor · LT zurück |
| Spucken | Leertaste | Knopf „Spucken“ (halten) | A (halten) |
| Rolle links · rechts | Q · E | ◀ Rolle · Rolle ▶ | LB · RB |
| Looping | R | Looping ↻ | Y |
| Drachen packen · loslassen | Leertaste · Leertaste | „Zupacken!“ · „Loslassen“ | A · A |
| Festhalten bzw. befreien | Q/E im Wechsel | Rolle ◀ ▶ im Wechsel | LB/RB im Wechsel |
| Schaf oder Bewohner hochnehmen | G | kleiner Knopf erscheint in Reichweite | rechten Stick drücken |
| Tornado rufen | T | 🌪 rufen (neben der Karte) | X |
| Katapult (Feuer): zielen · schießen · abheben | WASD · Leertaste · Umschalt | Joystick · „Feuer!“ · „Abheben ↑“ | linker Stick · A · B |
| Ansicht: aus den Augen · von hinten | V | 👁 | View (Select) |
| Pause | P / Esc | ❚❚ | Start |

![Steuerung am Handy: Joystick links, Knöpfe und Schubhebel rechts](bilder/handy.jpg)

**Ego-Ansicht:** Mit V, View (Select) oder 👁 schaust du aus den Augen deines Drachen, die Schnauze unten im Bild. Gesteuert
und mit dem Fadenkreuz gezielt wird wie sonst auch. In Kurven neigt sich der Horizont nur leicht, Fassrolle und Looping dreht
der Blick ganz mit. Im Nest, beim Greifen, nach einem Abschuss und am Katapult zeigt das Spiel den Drachen weiter von außen. Die
Wahl bleibt gespeichert und steht auch in den Einstellungen unter „Ansicht“. Mit „Hörner im Bild“ ragen dort auf Wunsch links und rechts die eigenen Hörner ins Bild.

| | |
|---|---|
| ![Blick über die Schnauze des Feuerdrachen, die Flamme schießt auf die Stadt zu](bilder/ego-feuer.jpg) | ![Blick über die Schnauze des Wasserdrachen auf einen Feuertornado](bilder/ego-tornado.jpg) |
| Aus den Augen des Feuerdrachen | Als Wasserdrache vor einem Feuertornado |

**Joystick am Handy:** Der Kreis unten links steuert stufenlos: Je weiter man den Knopf aus der Mitte schiebt, desto
stärker neigt sich der Drache, beim Loslassen fliegt er geradeaus weiter. Mehrere Finger gleichzeitig sind möglich, also
lenken, spucken und Schub geben zugleich. Aus dem Nest startet man mit einem Tipp ins Bild. Am besten quer halten,
hochkant geht auch.

**Gamepad:** Anschließen (USB oder Bluetooth) und einen Knopf drücken, dann erkennt es der Browser. Die Tabelle nennt die
Xbox-Knöpfe. Bei PlayStation-Gamepads entsprechen A/B/X/Y den Knöpfen ✕/○/□/△, LB/RB heißen L1/R1 und LT/RT
L2/R2. Der Stick lenkt stufenlos, ein kleiner Bereich um die Mitte bleibt ohne Wirkung.

**Wie im Flugzeug:** In den Einstellungen lässt sich die Höhensteuerung umkehren (ziehen = steigen). Das gilt für Tastatur,
Maus, Joystick und Gamepad. Schaltet man dort die Schubhebel-Steuerung aus, gibt es stattdessen einen Boost-Knopf (Gamepad: RT).

**Zurück-Taste des Handys:** wirkt wie die Pause-Taste (einmal = Pause, noch einmal = weiterspielen). Die Runde
verlässt man nur über die Knöpfe „Hauptmenü“ bzw. „Runde verlassen“; erst vom Hauptmenü aus verlässt „Zurück“ die Seite.

Oben rechts zeigt ein kleines **Radar**, wo Stadt, eigenes Nest, Quelle, Katapult, Ei, Gefährten und Tornados liegen
(Gegner zeigt es nicht). In den Einstellungen: Ansicht, Grafikstufe (Automatisch/Niedrig/Mittel/Hoch/Sehr hoch/Extrem –
die Automatik richtet sich nach der Bildrate), Tageszeit, Bildraten-Anzeige, Radar, Vollbild, Ton.

![Nachts über der Stadt: Brände, Laternen und Lavaströme am Vulkan](bilder/nacht.jpg)

Eine ausführliche **Anleitung** (Steuerung, Katapult, Tornado, Modi, Schwierigkeit, Mehrspieler) gibt es im Spiel –
Knopf „Anleitung“ im Hauptmenü und im Pausenmenü.

Heilen und Auftanken geht nur an der großen Quelle des eigenen Teams: Wasser am See, Feuer über dem Lavafeld. Wasser
füllt den Tank auch am Brunnen auf dem Marktplatz, Feuer saugt Glut aus brennenden Häusern.

### Waffen und Gefahren

- **Strahlen:** gleiche Streuung, gleiches Tempo, gleiche Reichweite, gerade Flugbahn.
- **Greifen:** Wer einen Gegner von hinten oben anfliegt – nah dran, gleicher Kurs, nicht langsamer als er –, packt ihn mit
  „Spucken“ (der Knopf heißt dann „Zupacken!“), umklammert ihn und beißt ihm in den Hals. Beide stürzen ab. Noch einmal
  „Spucken“ lässt los. Schaden entsteht erst beim Aufprall und nach dessen Härte: Boden, Haus, Turm oder Stadtmauer. Wer
  sich in der Luft fängt, kommt fast heil davon. Im fremden Element (Feuer im See, Wasser in der Lava) schadet der Sturz
  zusätzlich, das eigene federt ihn ab. **Kräftemessen:** Beide drücken Rolle links und rechts im Wechsel – der eine hält
  damit fest, der andere befreit sich. Jeder Druck kostet Ausdauer. Danach 30 s Pause. Schafe und Bewohner lassen sich im
  Tiefflug zum Spaß hochnehmen – sie stehen wieder auf.
- **Tornado:** Kreist mindestens die Hälfte eines Teams 10 s gleichsinnig über der eigenen Quelle, zieht ein
  Tornado quer durch die Stadt (jeder weitere Kreisende: 2 s schneller, bis 6 s). Pro Team höchstens einer; nach
  seinem Zerfall 30 s Pause, bevor wieder geladen werden kann. Im eigenen Tornado trägt er dich nach oben, im gegnerischen wirbelt er dich herum,
  verletzt dich schwer (bis in die Wolke hinauf) und schleudert dich hinaus.
  Die KI-Gefährten beginnen einen Tornado auch von selbst, wenn er sich lohnt – mit oder ohne Mensch im Team; die
  Anzeige nennt dann z. B. „Wassertornado: 1 von 2 dabei“. Kommt 20 s lang niemand dazu, brechen sie ab und kämpfen
  weiter; fliegt ein Helfer auf die Quelle zu, warten sie bzw. kehren um.
  **Tornado rufen:** Mit „🌪 rufen“ in der Tornado-Anzeige (Taste T, Gamepad X) schickst du deine Gefährten sofort zur
  Quelle – auch wenn sie es selbst nicht für lohnend halten (höchstens alle 40 s).
- **Katapult (Feuer):** neben der Feuerhöhle, lädt jede Minute nach. Tief und dicht heranfliegen – der Drache setzt
  sich, man verschiebt einen Zielkreis über der Stadt und schießt; der Einschlag setzt im Umkreis alles in Brand.
  „Abheben“ startet sofort wieder, mit oder ohne Schuss. Ein Wasserdrache kann den Feuerball abfangen – er stirbt
  dabei, aber die Stadt bleibt verschont. Ein Wasserstrahl aufs Katapult löscht dessen Ladung (es dampft und muss
  neu laden).
- **Dampf und Flammen:** Wasserdrachen nehmen in großen Hausflammen Schaden und dicht über dem Lavafeld. Heißer Dampf
  schadet beiden Seiten gleich. Er entsteht überall, wo Wasser auf Feuer trifft: über gelöschten
  Bränden, über dem Lavafeld, am gelöschten Katapult, wo Wasser- und Feuerstrahl sich kreuzen – und als große Wolke,
  wenn Wasser- und Feuertornado sich begegnen (beide schwächen sich dann gegenseitig, mit Dampfexplosion, Druckwelle und Blitzen).
- **Druckwelle:** Prallen die Tornados aufeinander, drückt die Welle jeden Drachen weg – je näher, desto stärker, ohne
  Schaden (von der Seite weg, von vorn hoch, von hinten voran). Nah am Aufprall reißt sie ringende Drachen auseinander. Wer mit ihr fliegt oder sich hineindreht, **surft** auf
  ihr; wer dagegen lenkt, fängt sich schneller.
- **Überschall-Sturzflug:** Ab etwa 60 m Höhe mit Boost die Nase ganz nach unten: Flügel angelegt, fast senkrecht, bis zu
  doppeltes Boost-Tempo; aus gut 100 m mit Dampfkegel und Knall. Selbst hochziehen nimmt den Schwung mit, sonst fängt sich
  der Drache kurz vor dem Boden ab. Knapp über den Dächern fliegen die Ziegel. Die KI kann es auch.
- **Wunden und Bruchlandungen:** Löcher und Risse in der Flughaut, Rauch- oder Dampffahne unter halber Lebensenergie;
  Abgeschossene pflügen durch Felder, Dächer und die Stadtmauer (nur Bild, am Spiel ändert es nichts).
- **Einstürze:** Abgebrannte Häuser brechen in Stücke zusammen; brennt die Kirche nieder, kippt ihr Turm auf den Marktplatz
  und die Glocke schlägt ein letztes Mal (ebenfalls nur Bild).
- **Strahlenduell:** Speien sich ein Wasser- und ein Feuerdrache genau ins Maul, verkeilen sich die Strahlen. Rolle links
  und rechts im Wechsel (Q E, LB RB, Handy-Knöpfe) schiebt den Treffpunkt zum Gegner; das kostet Ausdauer. Wer verliert,
  nimmt Schaden und wird von der Explosion weggesprengt. Voll zur Seite lenken reißt einen los – mit halbem Schaden.
- **Film zur Runde:** Nach jeder Runde zeigt der Knopf auf dem Endbildschirm die besten Momente noch einmal, mit eigener
  Kamera, Zeitlupe und Untertiteln (weiter mit → oder Leertaste, Ende mit Esc). Auch im Mehrspieler.
- **Wiederaufbau:** Ruinen werden nach einer Wartezeit ohne Feuer wieder aufgebaut. Die Wartezeit ist je Haus
  verschieden (etwa eine halbe bis anderthalb Minuten), die Bauzeit beträgt gut eine Minute.
- **Auftakt:** Die KI beginnt ihren ersten Tornado und ihren ersten Katapultschuss in jeder Runde nach einer zufälligen
  Wartezeit (20–90 s) – keine Runde beginnt wie die andere.
- **Nässe:** Wasserstrahl und Wassertornado machen heile Häuser nass (je länger gesprüht, desto nasser; dunkle,
  glänzende Dächer). Nasse Häuser fangen schwerer Feuer, Brände springen nicht auf sie über, und Feuer muss sie erst
  trocknen. Die Nässe trocknet in 45 s ab. So kann Wasser vorarbeiten, statt nur Schäden zu beheben.

### Schwierigkeit

Gilt für **alle** KI-Drachen – Gegner und eigene Gefährten –, damit jede Stufe in sich fair bleibt. Sie verändert
Zielfehler, Reaktionszeit, Vorhalten und Ausweichen im Luftkampf sowie die Genauigkeit beim Anzünden und Löschen
(Leicht: ungenau und schwebt selten zum Zielen). Katapult und Tornado nutzen alle Stufen gleich.

### 👥 Mehrspieler

![Raum mit vier Spielern und einer offenen Anfrage, aus Sicht des Raummasters](bilder/raum.jpg)

- „Mehrspieler“ zeigt die offenen Räume. Ein Tipp schickt eine **Anfrage**, der **Raummaster** nimmt an oder lehnt ab
  (kein Code nötig). Er kann Mitspieler jederzeit entfernen (rotes ×, mit Rückfrage) und dem Raum einen Namen geben.
- Der Raummaster stellt Modus, Rundenlänge, Schwierigkeit und **Bots** ein: keine (auch ungleiche Teams), gleich viele
  oder gleich viele + N; Teams mit Bots haben mindestens 3 Drachen, höchstens 6.
- **Verbindung weg:** Der Drache fliegt heim (auf dem Rückflug angreifbar, im Nest sicher); nach 15 s übernimmt ein
  Bot – im Raum abschaltbar. Wer zurückkommt (Seite neu laden oder Netz wieder da), übernimmt seinen Drachen wieder.
- **Pause:** Im Einzelspieler gibt es dort „Hauptmenü“ (mit Rückfrage). Im Mehrspieler öffnet ❚❚ ein Menü über
  dem weiterlaufenden Spiel – dort kann man die Runde verlassen; je nach Raumeinstellung übernimmt ein Bot den Drachen.
- Verlässt der Raummaster den Raum, wird der verbundene Spieler, der am längsten dabei ist, neuer Raummaster
  (Ansage im Chat). Wer am Handy kurz die App wechselt, behält 90 s seinen Platz und kehrt selbst zurück.
- Der Server rechnet die Welt und prüft die gemeldeten Positionen auf ein plausibles Tempo – Teleportieren per
  manipuliertem Browser bringt nichts.
- **Nach der Runde** sieht jeder die Wertung und geht mit „Zurück in den Raum“ zurück, wann er will. Startet der
  Raummaster, sind alle dabei. Chat im Raum und auf dem Endbildschirm.

---

## 🧱 Aufbau

```
spiel/            das Spiel (statisch: index.html + ES-Module, keine Bauschritte)
  js/kern.js      Spielkern: Welt, Stadt, Drachen, KI, Kampf, Tornado, Katapult, Ei, Runden – ohne Darstellung
  js/main.js      Darstellung, Kamera, Steuerung, HUD, Ton; Einzelspieler rechnet den Kern im Browser
  js/ton.js       Geräusche und Musik (Web Audio, Aufnahmen in klang/); liest nur den Spielzustand
  js/griff.js     Greifen: Regeln für Zupacken, Sturzflug, Loslassen und Losreißen
  js/landschaft.js  reine Zierde: Ufer-Textur, Schilf, Spiegelung im See (nichts davon wirkt aufs Spiel)
  js/netz.js      Mehrspieler-Client: Verbindung, Zustand übernehmen, Interpolation (~100 ms)
  js/strahl-werte.js  gemeinsame Werte beider Strahlen
  js/komfort.js   Radar, Vollbild, Bildschirm wach halten, Fehleranzeige
  js/stadt-zierde.js  Zierwerk in der Stadt (Marktstände, Gärten, Obstwiesen) – nur Optik
  js/version.js   Kennung des Stands; Seite und Server vergleichen sie beim Beitritt
  vendor/         three.js
  modelle/        glTF-Modelle (mit Lizenzdateien)
  texturen/       Texturen für Gelände und Bauten (Poly Haven, CC0)
server/
  spielserver.mjs Räume, Anfragen, Chat, Wiederverbinden (WebSocket über das Paket ws)
  raum-worker.mjs ein Worker je Raum: rechnet denselben Spielkern mit 60 Hz, sendet 20× pro Sekunde den Zustand
  umgebung.mjs    kleine Browser-Attrappe, damit die Spielmodule in Node laufen
  sim.mjs         eine KI-Runde ohne Browser durchrechnen (Messwerte)
  PROTOKOLL.md    Nachrichten zwischen Browser und Server
tests/            Prüfungen ohne Browser: server, sicherheit, regeln, dampf-treffen, auftakt, bilanz (Balance-Messung)
dienst/           Beispiele für systemd und Caddy
```

Im Mehrspieler rechnet der **Server** die Welt (Häuser, Feuer, Treffer, Bots, Wertung). Jeder Browser steuert und
rechnet nur den eigenen Drachen und meldet dessen Lage; die anderen Drachen werden geglättet dargestellt.

---

## 🚀 Selbst betreiben

### Nur das Spiel

Den Ordner `spiel/` über einen beliebigen statischen Webserver ausliefern, zum Beispiel:

```sh
cd spiel && python3 -m http.server 8000
# dann http://localhost:8000/ öffnen
```

### Mit Mehrspieler

Voraussetzung: **Node.js ≥ 20**.

```sh
cd server
npm install          # nur das Paket ws
PORT=8790 node spielserver.mjs
```

Der Browser verbindet sich standardmäßig mit `wss://<host><Pfad des Spiels>ws` – liegt das Spiel unter
`https://spiele.example.org/drachenwacht/`, also mit `wss://spiele.example.org/drachenwacht/ws`. Ein Reverse-Proxy
leitet diesen Pfad an den Server (Pfad `/ws`) weiter, siehe [`dienst/Caddyfile.beispiel`](dienst/Caddyfile.beispiel)
und [`dienst/drachenwacht-server.service.beispiel`](dienst/drachenwacht-server.service.beispiel). Zum Ausprobieren
lässt sich die Adresse überschreiben: `index.html?server=ws://127.0.0.1:8790/ws` – das wirkt nur, wenn die Seite
selbst von `localhost` kommt (sonst könnte ein Link die Seite an einen fremden Server hängen).

Speicher: ein laufender Raum braucht etwa 200–300 MB, ein Rechenschritt auf einem älteren Mini-PC (i5-4200U) rund 8 ms.

### Einstellungen (env-Variablen)

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | 8790 | Port des Servers |
| `HOST` | 127.0.0.1 | Adresse, auf der er lauscht |
| `DW_MAX_RAEUME` | 2 | höchstens so viele Räume gleichzeitig (je ein Worker) |
| `DW_LEERZEIT` | 60 | s, bis ein leerer Raum ohne laufende Runde schließt |
| `DW_LEERZEIT_RUNDE` | 120 | s, bis ein Raum schließt, dessen Spieler während der Runde alle weg sind |
| `DW_BOTZEIT` | 15 | s nach einem Verbindungsabbruch, bis ein Bot übernimmt |
| `DW_RAUM_LEERLAUF` | 1800 | s, bis ein wartender Raum ohne jede Regung schließt |
| `DW_MAX_VERBINDUNGEN` | 300 | höchstens so viele Verbindungen insgesamt |
| `DW_MAX_PRO_ADRESSE` | 40 | höchstens so viele Verbindungen je Besucheradresse |
| `DW_RAEUME_PRO_ADRESSE` | wie `DW_MAX_RAEUME` | so viele Räume darf eine Adresse gleichzeitig eröffnen |
| `DW_PROXY` | – | `1`: Besucheradresse aus `X-Forwarded-For` nehmen (nur hinter einem eigenen Reverse-Proxy setzen!) |
| `DW_ORIGINS` | – | erlaubte Herkunft der Seite, kommagetrennt (z. B. `https://spiele.example.org`); leer = nicht prüfen |
| `DW_VERSION_PFLICHT` | – | `1`: Seiten mit anderem Stand (`spiel/js/version.js`) werden zum Neuladen aufgefordert |

### Sicherheit

- Alles, was vom Server kommt (Namen, Chat, Wertung), setzt die Seite nur als Text ein. Namen dürfen keine
  HTML-Zeichen, Steuer- oder unsichtbaren Zeichen enthalten; gleiche Namen im Raum werden unterscheidbar gemacht.
- Der Server prüft jede Nachricht (Größe, Häufigkeit, Wertebereiche), begrenzt Verbindungen und Räume je Adresse und
  schließt Räume, in denen niemand mehr ist. Die gemeldete Position wird auf Plausibilität geprüft (Tempo, nie unter
  dem Boden); Treffer, Vorrat, Häuser und Wertung rechnet nur der Server.
- Empfohlen: die Kopfzeilen und Grenzen aus [`dienst/Caddyfile.beispiel`](dienst/Caddyfile.beispiel) und die
  abgeschottete Einheit aus [`dienst/drachenwacht-server.service.beispiel`](dienst/drachenwacht-server.service.beispiel).

---

## 🧪 Prüfen

```sh
cd server && npm install && cd ..
node tests/server.mjs                                  # Server-Test (startet einen eigenen Server)
node tests/sicherheit.mjs                              # Namen, Grenzen je Adresse, Herkunft, Schrott-Nachrichten, Geisterraum
node tests/regeln.mjs                                  # Spielregeln ohne Browser (Tornado, Wiederaufbau, Ei, Katapult)
node tests/dampf-treffen.mjs                           # Dampf: Tornado gegen Tornado, Strahl gegen Strahl, Lava, Katapult löschen
node tests/greifen.mjs                                 # Greifen: Zupacken, Sturzflug, Loslassen, Losreißen
node tests/greifen-netz.mjs                            # Greifen im Mehrspieler (zwei Verbindungen, eigener Server)
node tests/schuetze.mjs                                # Abschüsse und Häuser zählen für den wirklichen Schützen
node tests/druckwelle.mjs                              # Druckwelle: Stoß nach Abstand und Richtung, Surfen, Mehrspieler
node tests/sturzflug.mjs                               # Überschall-Sturzflug: Auslösen, Abfangen, Schwung, KI, Mehrspieler
node tests/bruchlandung.mjs                            # Bruchlandung: Rutschen, Bresche, Häuser, See, Fristen
node tests/duell.mjs                                   # Strahlenduell: Auslösen, Schieben, Losreißen, Entladung, Netzabbild
node tests/durchsicht2.mjs                             # Duell und Katapult, Stoß im Netz, Rückkehrer, Nestplatz, Bruchlandung
node tests/auftakt.mjs                                 # zufälliger Auftakt der KI (erster Tornado/Katapultschuss)
node tests/bilanz.mjs stadt 30                         # Balance: 30 Runden KI gegen KI, wiederholbar (auch tdm, ei)
node server/sim.mjs --seed 1 --sekunden 120 --modus stadt   # KI-Runde ohne Browser, mit Messwerten
```

---

## 📄 Lizenz und Danksagung

Code: [MIT](LICENSE).

- **Drachenmodell:** „Dragon Flying Cycle“ (https://sketchfab.com/3d-models/dragon-flying-cycle-ae0831702eac462a9969ff4f8bd57710)
  von RedCoreTimber (https://sketchfab.com/RedCoreTimber), lizenziert unter
  [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Der Feuerdrache ist umgefärbt.
- **Wohnhäuser, Kirche und Rathaus** (`spiel/modelle/bauwerke/`): Modelle von **McUles** aus seiner eigenen
  Drachenwacht-Fassung, hier mit seiner freundlichen Erlaubnis verwendet. **Nicht unter der MIT-Lizenz und nicht
  frei** – wer sie anderswo verwenden möchte, fragt bitte ihn (siehe `LIZENZ-mcules.txt` im selben Ordner).
- **Texturen** (`spiel/texturen/`): „Leafy Grass“, „Rock Face 03“, „Sand 01“, „Clay Roof Tiles 02“,
  „White Rough Plaster“, „Medieval Blocks 03“, „Weathered Brown Planks“, „Roof Slates 02“, „Thatch Roof Angled“
  und „Medieval Red Brick“ von
  [Poly Haven](https://polyhaven.com), [CC0](https://creativecommons.org/publicdomain/zero/1.0/) (verkleinert auf 1024 bzw. 512 px). In `texturen/relief/` liegen die
  zugehörigen Reliefkarten (Neigung und Höhe in einem Bild zusammengefasst).
- **Klänge und Musik** (`spiel/klang/`): Aufnahmen von freesound.org, OpenGameArt und Wikimedia Commons, alle CC0 oder gemeinfrei –
  jede Datei mit Herkunft in `spiel/klang/QUELLEN.md`.
- **Bauteile der einfachen Häuser** (ohne Browser und als Rückfall): Kenney (www.kenney.nl), CC0 · **Mauer und
  Türme:** KayKit Medieval Builder Pack von Kay Lousberg (www.kaylousberg.com), CC0 · **Natur und Dorfbewohner:** Quaternius
  (quaternius.com), CC0 – Lizenzdateien in `spiel/modelle/`.
- **three.js:** © three.js authors, MIT.
