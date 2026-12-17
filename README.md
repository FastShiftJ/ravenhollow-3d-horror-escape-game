# RAVENHOLLOW – Das Haus am Ende der Straße

Kooperatives 3D-Horror-Escape-Spiel (1–4 Spieler) für den Browser.
Fast-Shift_J Studios · Three.js · Vite · statisch hostbar (Cloudflare Pages).

> Stand: **Phase 2** – Haus, Steuerung, Taschenlampe, Gegenstände, Inventar und die
> komplette Escape-Kette (solo spielbar). Kreatur (Phase 3), Multiplayer (Phase 4)
> und Atmosphäre/Audio-Feinschliff (Phase 5) folgen.

## Die Escape-Kette

Positionen aller Gegenstände und der Tresorcode werden pro Runde über einen Seed
festgelegt (den der Host erzeugt) – jede Runde ist anders.

1. **Taschenlampe** im Wohnzimmer (Startraum). Batterien sind Verbrauchsgut (`R` wechselt).
2. **Kellerschlüssel** liegt in einer Schublade im Erd- oder Obergeschoss.
3. **Drei Sicherungen** im Haus verteilt → **Sicherungskasten** im Keller → Strom geht teilweise an.
4. **Tresor** im Arbeitszimmer (Tastenfeld braucht Strom). Die vier Ziffern stecken in
   Kalender (Küche) · Kinderzeichnung (Raben zählen) · Standuhr (Wohnzimmer) · Zettel.
5. **Brecheisen** im Tresor → Bretter vor der Dachbodenluke (Obergeschoss) abreißen.
6. **Spieluhr** auf dem Dachboden aufziehen – laut! – ein Geheimfach gibt den **Haustürschlüssel** frei.
7. **Hebel** im Keller hält das **Eisengitter** zum Heizungsraum offen: zu zweit hält einer
   den Hebel (E gedrückt halten), der andere geht durch. Solo: **Gusseisengewicht** an den Hebel hängen.
   Dahinter liegt der **Bolzenschneider**.
8. **Haustür**: Bretter (Brecheisen) → Ketten (Bolzenschneider) → Schloss (Schlüssel) → Flucht.
   Der Endbildschirm zeigt Zeit und Statistik.

## Lokal starten

```bash
npm install
npm run dev        # Entwicklungsserver mit Hot Reload (http://localhost:5173)
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal testen (http://localhost:4173)
```

Debug-Zugriff: `?debug` an die URL hängen → `window.__RH` ist das Spielobjekt.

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
| E | Interagieren (Türen, Schubladen, Gegenstände, Hinweise …) · am Hebel gedrückt halten |
| F | Taschenlampe |
| R | Batterie wechseln |
| Tab | Inventar anzeigen |
| 1–6 / Mausrad | Inventar-Slot wählen |
| Q | Gewählten Gegenstand ablegen |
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
  main.js              Spielzustand, Renderer, Hauptschleife, Interaktions-Routing
  puzzles.js           Autoritative Simulation: Seed-Setup, Regeln, Ziele (host-seitig)
  items.js             Gegenstände: Definitionen, Icons, Modelle, Darstellung
  audio.js             Prozedurale Geräusche, räumlich (PannerNode)
  config.js            Schwierigkeitsstufen und Konstanten
  settings.js          Einstellungen in localStorage (abgesichert)
  player.js            First-Person-Bewegung, Schleichen/Rennen, Geräusch-Pegel
  flashlight.js        Schatten werfende Taschenlampe mit Batterie
  interact.js          Anvisieren + Sichtlinienprüfung
  engine/physics.js    AABB-Kollisionswelt mit Stufen-Steigen
  engine/input.js      Tastatur, Maus, Pointer Lock
  world/house.js       Prozedurales Haus (Räume, Wände, Türen, Treppen, Luke)
  world/props.js       Prozedurale Möbel (+ Ablageorte, Verstecke, GLB-Anker)
  world/fixtures.js    Rätsel-Objekte: Schubladen, Sicherungskasten, Tresor, Hinweise,
                       Spieluhr, Hebel, Barrikaden, Deckenlampen
  world/builder.js     Geometrie-Verschmelzung nach Material (wenige Draw-Calls)
  world/materials.js   PBR-Materialbibliothek (+ MATERIAL_OVERRIDES für echte Texturen)
  world/textures.js    Prozedurale Texturen (Holzdielen, Tapete, Fliesen, …)
  util/rng.js          Seed-basierter Zufall
  ui/                  Menü, HUD, Einstellungen (Liquid Glass, #FF7A1A), Touch-Steuerung (touch.js/css)
```

### Eigene Modelle und Texturen

- **Texturen:** in `src/world/materials.js` unter `MATERIAL_OVERRIDES` Bild-URLs pro Material eintragen
  (z. B. `woodFloor: { map: 'textures/wood.jpg', normalMap: 'textures/wood_n.jpg' }`).
- **Gegenstände als GLB:** in `src/items.js` unter `ITEM_MODELS`.
- **Echte Sounds:** in `src/audio.js` unter `SOUND_FILES` eine URL pro Geräuschname eintragen.
- **Möbel als GLB:** in `src/world/props.js` unter `PROP_MODELS` eine URL pro Möbeltyp eintragen.
  Die Kollisionsboxen bleiben prozedural, die Platzierungen stehen in `house.props`.
