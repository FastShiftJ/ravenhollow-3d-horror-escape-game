# RAVENHOLLOW – Das Haus am Ende der Straße

Kooperatives 3D-Horror-Escape-Spiel (1–4 Spieler) für den Browser.
Fast-Shift_J Studios · Three.js · Vite · statisch hostbar (Cloudflare Pages).

> Stand: **Phase 5 (komplett)** – Haus, Steuerung (Tastatur/Maus und Touch), Taschenlampe,
> Gegenstände, Inventar, komplette Escape-Kette, die Kreatur „Der Hausherr“ mit
> Verstecken, Wiederbeleben und Game Over, Koop-Multiplayer für 2–4 Spieler
> mit Roomcode, Lobby, Chat und Pings sowie Atmosphäre: Gewitter, Post-Processing,
> Sanity-Effekte, räumliche Klangkulisse und dynamische Auflösung. Dazu sechs
> Häuser von klein bis riesig (siehe „Die Häuser“).
> Dazu **sechs Häuser** in drei Größen (klein, mittel, riesig).

## Die Häuser

Im Hauptmenü wählst du das Haus für Solo-Runden (die Wahl wird gespeichert). Im Koop
wählt der Host das Haus in der Lobby; alle Mitspieler bauen es automatisch mit.

| Haus | Größe | Etagen | Fläche | Sicherungen | Besonderheit |
|---|---|---|---|---|---|
| Krähenkate | klein | 1 + Keller + Dachboden | 12 × 12 m | 2 | eng, wenige Verstecke, Luke im Flur |
| Das Witwenhaus | klein | 2 + Keller + Dachboden | 13 × 12 m | 2 | schmal und hoch |
| Ravenhollow | mittel | 2 + Keller + Dachboden | 16 × 12 m | 3 | das Original, von Hand eingerichtet |
| Altes Pfarrhaus | mittel | 2 + Keller + Dachboden | 18 × 14 m | 3 | Bibliothek, Waschküche, lange Flure |
| Herrenhaus Düsterwald | riesig | 3 + Keller + Dachboden | 24 × 18 m | 4 | Dienstbotenetage, Ahnengalerie |
| Villa Schwarzwasser | riesig | 2 + Keller + Dachboden | 30 × 16 m | 4 | zwei Flügel mit Durchgangszimmern |

Die Escape-Kette ist in jedem Haus vollständig. Größere Häuser brauchen mehr Sicherungen
und haben dafür zusätzliche Batterien. Die Kreatur schläft zu Rundenbeginn in einem der
hinteren Schlafräume.

**Eigene Häuser:** in `src/world/layouts.js` einen Eintrag in `HOUSE_SPECS` anlegen. Ein Haus
wird als Zellraster links und rechts des Flurs beschrieben (Spaltenbreiten, Zeilentiefen,
Raum-IDs). Türen, Fenster, Treppen, Keller, Dachboden und Möbel entstehen automatisch
(`src/world/furnish.js`). Pflicht-Räume sind `living`, `study`, `kitchen` und `kids`.

## Die Escape-Kette

Positionen aller Gegenstände und der Tresorcode werden pro Runde über einen Seed
festgelegt (den der Host erzeugt) – jede Runde ist anders.

1. **Taschenlampe** hat jeder Spieler von Anfang an (Slot 1, eingeschaltet). Batterien sind Verbrauchsgut (`R` wechselt).
2. **Kellerschlüssel** liegt in einer Schublade im Erd- oder Obergeschoss.
3. **Sicherungen** (2–4, je nach Haus) im Haus verteilt → **Sicherungskasten** im Keller → Strom geht teilweise an.
4. **Tresor** im Arbeitszimmer (Tastenfeld braucht Strom). Die vier Ziffern stecken in
   Kalender · Kinderzeichnung (Raben zählen) · Standuhr · Zettel.
5. **Brecheisen** im Tresor → Bretter vor der Dachbodenluke (oberste Etage) abreißen.
6. **Spieluhr** auf dem Dachboden aufziehen – laut! – ein Geheimfach gibt den **Haustürschlüssel** frei.
7. **Hebel** im Keller hält das **Eisengitter** zum Heizungsraum offen: zu zweit hält einer
   den Hebel (E gedrückt halten), der andere geht durch. Solo: **Gusseisengewicht** an den Hebel hängen.
   Dahinter liegt der **Bolzenschneider**.
8. **Haustür**: Bretter (Brecheisen) → Ketten (Bolzenschneider) → Schloss (Schlüssel) → Flucht.
   Der Endbildschirm zeigt Zeit und Statistik.

## Der Hausherr (Kreatur)

Die Kreatur läuft beim Host (solo im eigenen Browser) als Teil der Simulation
(`src/monster.js`, `MonsterAI`). Clients stellen nur ihren Zustand dar (`MonsterView`).

| Zustand | Verhalten |
|---|---|
| Ruhend | Zu Rundenbeginn regungslos im Obergeschoss (Schonfrist je Schwierigkeit). Wer ihr zu nahe kommt, laut ist oder ihr ins Gesicht leuchtet, weckt sie sofort. |
| Patrouille | Läuft Wegpunkte ab und zieht je nach Schwierigkeit in die Nähe der Spieler. |
| Misstrauisch | Hat etwas gehört oder in der Ferne gesehen und sieht nach. |
| Jagd | Verfolgt einen Spieler, reißt Türen auf und fängt ihn bei Berührung. |
| Suche | Spur verloren: durchkämmt die Umgebung und öffnet Verstecke. |

- **Hören:** Rennen, zugeschlagene Türen, fallengelassene schwere Gegenstände, Bretter,
  Ketten, die Spieluhr … Lautstärke und Entfernung zählen, Decken und Böden dämpfen.
  Schleichen ist fast lautlos.
- **Sehen:** Sichtkegel mit Sichtlinie (geschlossene Türen blockieren). Mit Taschenlampe
  oder in beleuchteten Räumen sieht sie weit, im Dunkeln nur wenige Meter.
  Ferne Sichtungen machen sie erst misstrauisch, aus der Nähe beginnt sofort die Jagd.
- **Taschenlampe:** Leuchtet man ihr in die Augen, bemerkt sie das – auch aus einem Versteck heraus.
- **Navigation:** Wegpunkt-Netz (`src/world/nav.js`), automatisch aus der Kollisionsgeometrie
  erzeugt; Türen, Treppen und die Dachbodenleiter sind Kanten mit Bedingungen.
  Verschlossene Türen und das Gitter sind für sie unpassierbar, die Leiter nur bei offener Luke.
- **Verstecke:** 6 Schränke und 2 Betten (E). Dort sieht sie dich nicht; bei der Suche öffnet
  sie aber Verstecke. Hat sie gesehen, wie du hineingehst, schaut sie fast sicher nach.
- **Gefangen:** Solo ist das Game Over. Im Koop liegt man am Boden, Teammitglieder können
  30 s lang wiederbeleben (E gedrückt halten, 3 s), danach Zuschauermodus.
  Sind alle gefangen: Game Over.
- **Feedback:** Herzschlag und roter Rand bei Nähe, flackernde Taschenlampe, schwere
  Schritte und Atmen als räumlicher Klang.

| Schwierigkeit | Gehen / Jagen | Gehör | Sicht | Schonfrist | Batterien |
|---|---|---|---|---|---|
| Leicht | 1,25 / 3,5 m/s | 0,7× | 12 m | 50 s | 5 |
| Normal | 1,45 / 4,0 m/s | 1,0× | 15 m | 35 s | 3 |
| Albtraum | 1,7 / 4,45 m/s | 1,4× | 18 m | 20 s | 1 |

Zum Vergleich: Der Spieler geht 2,5 m/s und rennt 4,6 m/s (begrenzt durch Ausdauer).

## Atmosphäre & Grafik

- **Licht:** Nur die eigene Taschenlampe wirft Schatten (Performance). Mitspieler-Lampen,
  Mondlicht durch die Ritzen der vernagelten Fenster und die Deckenlampen (nach dem Strom)
  sind schattenlose Lichter. Lampen brummen, setzen aus und spielen verrückt, wenn die Kreatur
  in der Nähe ist.
- **Gewitter:** Blitze zucken durch die Fenster, der Donner folgt je nach Entfernung 0,4–3 s später.
  Die Blitze werden aus Seed und Spielzeit berechnet – im Koop sehen alle dieselben Blitze,
  ohne zusätzliche Netzwerkpakete.
- **Staub & Lichtkegel:** Schwebender Staub, der nur im Lichtkegel aufleuchtet, und ein weicher
  Lichtkegel (additive Geometrie statt teurem Raymarching).
- **Post-Processing** (`src/fx/post.js`): dezenter Bloom (Mittel/Hoch), Filmkorn, Vignette,
  Entsättigung und chromatische Aberration bei Gefahr – zusammengefasst in einem einzigen
  Vollbild-Shader am Ende.
- **Sanity:** Im Dunkeln (ohne Lampe, kein Strom im Raum), im Versteck und in der Nähe der Kreatur
  sinken die Nerven: Vignette zieht sich zu, das Bild wird farblos und körnig, kurze
  Schwarzblenden, Flüstern aus wechselnden Richtungen. Licht beruhigt wieder. Rein optisch/akustisch.
- **Klang** (alles prozedural über die Web Audio API, räumlich per HRTF-PannerNode):
  Regen, Wind in Böen, tiefes Brummen, das mit der Gefahr anschwillt, Donner, knarzendes Holz
  und Klopfen in den Wänden, Schritte und Atem der Kreatur mit Richtung, Herzschlag bei Nähe.
- **Barrierefreiheit:** Einstellung „Starke Bildeffekte“ ausschalten schwächt Blitze, Filmkorn,
  Flackern und Aberration deutlich ab. `prefers-reduced-motion` stoppt Menü-Animationen.

### Performance

- Haus aus wenigen verschmolzenen Meshes (ein Draw-Call pro Material), nur 1 Schattenlicht.
- **Dynamische Auflösung:** Fällt die Bildrate im Spiel unter ~48 FPS, sinkt die Render-Auflösung
  schrittweise (bis 60 %), und steigt wieder, wenn Luft ist.
- Qualitätsstufen: *Niedrig* (Pixel-Ratio 0,75, 512er Schatten, kein Bloom, kein MSAA),
  *Mittel* (1,0, 1024er Schatten, Bloom, 4× MSAA), *Hoch* (1,5, 1024er Schatten, Bloom, 4× MSAA).
  Touch-Geräte rendern höchstens mit Pixel-Ratio 1.
- „FPS anzeigen“ in den Einstellungen zeigt Bildrate, Draw-Calls und aktuellen Raum.

## Lokal starten

```bash
npm install
npm run dev        # Entwicklungsserver mit Hot Reload (http://localhost:5173)
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal testen (http://localhost:4173)
```

Debug-Zugriff: `?debug` an die URL hängen → `window.__RH` ist das Spielobjekt.

## Multiplayer (Koop mit Roomcode)

**Ablauf:** „Raum erstellen“ erzeugt einen 6-stelligen Code (Großbuchstaben und Ziffern
ohne O/0/I/1, z. B. `K7XQ2M`). Mitspieler geben ihn unter „Raum beitreten“ ein oder öffnen
den Einladungslink `…/?room=K7XQ2M` und landen direkt in der Lobby. Dort setzen sie sich
auf „Bereit“; der Host wählt die Schwierigkeit und startet die Runde (alleine geht auch).
Nach der Runde holt der Host alle mit „Zurück zur Lobby“ wieder zusammen.

**Technik:**
- WebRTC-Datenkanäle über [PeerJS](https://peerjs.com). Der öffentliche PeerJS-Server
  (`0.peerjs.com`) vermittelt nur den Verbindungsaufbau; die Spieldaten laufen direkt
  zwischen den Browsern. PeerJS-ID des Hosts = `ravenhollow-` + Roomcode.
- **Host-autoritativ:** Der Host simuliert Kreatur, Gegenstände, Türen, Rätsel und den Seed
  und schickt den Spielzustand mit 20 Hz an alle (ca. 4 KB pro Paket). Clients senden ihre
  Position mit 20 Hz und Aktionsanfragen; erst die Bestätigung des Hosts zählt – so kann
  kein Gegenstand doppelt aufgehoben werden. Die eigene Bewegung bleibt lokal (keine Verzögerung),
  die Mitspieler werden mit 120 ms Puffer interpoliert.
- **Abbrüche:** Beide Seiten senden jede Sekunde ein Lebenszeichen. Wer 10 s stumm ist, gilt
  als getrennt. Verlässt ein Spieler den Raum, fallen seine Gegenstände an seiner Position
  zu Boden. Verlässt der Host den Raum, sehen alle „Host hat das Spiel verlassen“.
- Ist der Host-Tab im Hintergrund, läuft die Welt über einen Worker-Takt weiter.
- Fehlermeldungen: falscher Code, Raum voll (max. 4), Runde läuft schon, andere Spielversion,
  Verbindung blockiert (Firewall/VPN), Signalserver nicht erreichbar.

**Koop-Steuerung:**

| Taste | Aktion |
|---|---|
| Q (Blick auf Mitspieler) | Gewählten Gegenstand übergeben |
| Mittlere Maustaste oder G | Ping: Ort oder Gegenstand für alle markieren |
| T | Text-Chat (Enter senden, Esc abbrechen) |
| 7 · 8 · 9 · 0 | Rufe „Hier!“, „Lauf!“, „Gefunden!“, „Hilfe!“ (laut – die Kreatur hört mit) |
| E gedrückt halten | Gefangenen Mitspieler wiederbeleben (3 s, innerhalb von 30 s) |

Auf Touch-Geräten gibt es im Koop zusätzlich die Knöpfe „Ping“ und „Rufen“.
Im Koop pausiert das Pause-Menü die Welt nicht.

**Rätsel zu zweit:** Den Hebel im Keller kann ein Spieler gedrückt halten, während der andere
durch das Gitter in den Heizungsraum geht. Solo (oder wenn ihr keine Lust auf Absprachen habt)
hängt man stattdessen das Gewicht an den Hebel.

**Eigener Signalserver / Tests:** Mit `?peer=host:port` (oder einer vollen URL) nutzt das Spiel
einen anderen PeerJS-Server, z. B. für lokale Tests ohne Internet:

```bash
npx peerjs --port 9000          # Signalserver aus dem Paket „peer“ (devDependency)
# dann zwei Tabs: http://localhost:4173/?peer=localhost:9000
```

**Netzwerkhinweise:** Für Spieler in sehr restriktiven Netzen (Firmen-Firewall, manche
Mobilfunk-NATs) reicht STUN nicht; PeerJS bringt dafür einen öffentlichen TURN-Server mit.
Für eine stabile Produktion lohnt sich ein eigener TURN-Dienst (z. B. Cloudflare Calls TURN)
– einzutragen in `src/net.js` unter `ICE_SERVERS`.

**Umstieg auf Cloudflare Workers + Durable Objects:** Die gesamte Netzwerkschicht steckt in
`src/net.js` mit der Schnittstelle `createRoom()`, `joinRoom(code)`, `send(msg, to)`,
`onMessage(fn)` (+ `onPeerJoin`, `onPeerLeave`, `onClose`, `kick`, `close`). Eine
WebSocket-Variante, bei der ein Durable Object pro Roomcode die Nachrichten weiterreicht,
muss nur diese Funktionen nachbilden; `session.js` und das Spiel bleiben unverändert.

## Deployment auf Cloudflare Pages

- Build-Befehl: `npm run build`
- Ausgabeverzeichnis: `dist`
- Node-Version: 20 oder neuer

Der Build nutzt relative Pfade (`base: './'`) und läuft daher auch in Unterordnern.

## Steuerung

| Taste | Aktion |
|---|---|
| W A S D | Bewegen |
| Maus | Umsehen (Klick ins Bild fängt die Maus). Geht das nicht (z. B. in eingebetteten Seiten), mit gedrückter linker Maustaste ziehen |
| Shift | Rennen (laut, verbraucht Ausdauer) |
| Strg oder C | Schleichen (C als Alternative, weil Strg+W unter Windows/Linux den Tab schließt) |
| E | Interagieren (Türen, Schubladen, Gegenstände, Hinweise …) · Verstecken/Verlassen · am Hebel und beim Wiederbeleben gedrückt halten |
| F | Taschenlampe |
| R | Batterie wechseln |
| Tab | Inventar anzeigen |
| 1–6 / Mausrad | Inventar-Slot wählen |
| Q | Gewählten Gegenstand ablegen (im Koop: an den angeschauten Mitspieler übergeben) |
| Esc | Pause |

### Touch (Tablet & Handy)

Wird ein Touchscreen erkannt (oder das erste Mal getippt), erscheinen Bildschirm-Steuerelemente:

| Geste / Knopf | Aktion |
|---|---|
| Linke Bildschirmhälfte ziehen | Virtueller Joystick zum Bewegen (stufenlos) |
| Rechte Bildschirmhälfte wischen | Umsehen |
| Benutzen | Interagieren (am Hebel gedrückt halten) |
| Lampe · Batterie | Taschenlampe an/aus · Batterie wechseln |
| Rennen · Ducken | Umschalter (schließen sich gegenseitig aus) |
| Ablegen · Inventar | Gewählten Gegenstand ablegen · Inventar öffnen |
| Hotbar antippen | Slot wählen |
| ⏸ oben rechts | Pause |

Gespielt wird im Querformat; im Hochformat erscheint ein Hinweis zum Drehen.
Auf Touch-Geräten wird die Auflösung (Pixel-Ratio) auf 1 begrenzt, damit die Bildrate stabil bleibt.

## Projektstruktur

```
src/
  main.js              Spielzustand, Renderer, Hauptschleife, Interaktions-Routing, Koop-Ablauf
  net.js               Netzwerkschicht (PeerJS/WebRTC): createRoom, joinRoom, send, onMessage
  session.js           Koop-Protokoll: Lobby, Zustands-Sync, Anfragen, Lebenszeichen
  players.js           Mitspieler-Avatare mit Interpolation und Taschenlampen
  puzzles.js           Autoritative Simulation: Seed-Setup, Regeln, Ziele, Rundenende (host-seitig)
  monster.js           Kreatur-KI (MonsterAI, host-seitig) und Darstellung (MonsterView)
  items.js             Gegenstände: Definitionen, Icons, Modelle, Darstellung
  audio.js             Prozedurale Geräusche, räumlich (PannerNode)
  config.js            Schwierigkeitsstufen und Konstanten
  settings.js          Einstellungen in localStorage (abgesichert)
  player.js            First-Person-Bewegung, Schleichen/Rennen, Geräusch-Pegel
  flashlight.js        Schatten werfende Taschenlampe mit Batterie
  interact.js          Anvisieren + Sichtlinienprüfung
  engine/physics.js    AABB-Kollisionswelt mit Stufen-Steigen
  engine/input.js      Tastatur, Maus, Pointer Lock
  world/layouts.js     Häuser als Daten (HOUSE_SPECS) + Auflösung zu Räumen, Türen, Fenstern, Treppen
  world/house.js       Baut ein Haus aus seiner Definition (Wände, Türen, Treppen, Luke, Dach)
  world/furnish.js     Automatische Einrichtung je Raumtyp (Möbel an Wänden, Tische frei im Raum)
  world/props.js       Prozedurale Möbel (+ Ablageorte, Verstecke, GLB-Anker)
  world/fixtures.js    Rätsel-Objekte: Schubladen, Sicherungskasten, Tresor, Hinweise,
                       Spieluhr, Hebel, Barrikaden, Deckenlampen, Verstecke
  world/nav.js         Wegpunkt-Netz + A*-Suche für die Kreatur
  world/builder.js     Geometrie-Verschmelzung nach Material (wenige Draw-Calls)
  world/materials.js   PBR-Materialbibliothek (+ MATERIAL_OVERRIDES für echte Texturen)
  world/textures.js    Prozedurale Texturen (Holzdielen, Tapete, Fliesen, …)
  fx/post.js           Post-Processing (Bloom, Korn, Vignette, Aberration)
  fx/atmosphere.js     Gewitter/Blitze, Staub, Lichtkegel
  util/rng.js          Seed-basierter Zufall
  ui/                  Menü, HUD, Einstellungen (Liquid Glass, #FF7A1A), Touch-Steuerung (touch.js/css),
                       Lobby/Beitreten (lobby.js), Chat/Rufe/Pings (social.js)
```

### Eigene Modelle und Texturen

- **Texturen:** in `src/world/materials.js` unter `MATERIAL_OVERRIDES` Bild-URLs pro Material eintragen
  (z. B. `woodFloor: { map: 'textures/wood.jpg', normalMap: 'textures/wood_n.jpg' }`).
- **Gegenstände als GLB:** in `src/items.js` unter `ITEM_MODELS`.
- **Echte Sounds:** in `src/audio.js` unter `SOUND_FILES` eine URL pro Geräuschname eintragen.
- **Möbel als GLB:** in `src/world/props.js` unter `PROP_MODELS` eine URL pro Möbeltyp eintragen.
  Die Kollisionsboxen bleiben prozedural, die Platzierungen stehen in `house.props`.
- **Kreatur als GLB:** in `src/monster.js` `MONSTER_MODEL` setzen. Das Modell schaut nach +z,
  Füße auf y = 0. Animationen namens `idle`, `walk`, `run` und `check` werden automatisch
  passend zum Zustand abgespielt.
