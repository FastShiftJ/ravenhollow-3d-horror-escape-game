# RAVENHOLLOW – Das Haus am Ende der Straße

Kooperatives 3D-Horror-Escape-Spiel (1–4 Spieler) für den Browser.
Fast-Shift_J Studios · Three.js · Vite · statisch hostbar (Cloudflare Pages).

> Stand: **Phase 1** – Haus, First-Person-Steuerung, Taschenlampe.
> Gegenstände/Rätsel (Phase 2), Kreatur (Phase 3), Multiplayer (Phase 4) und
> Atmosphäre/Audio (Phase 5) folgen; dieses README wird mit jeder Phase erweitert.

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
| Maus | Umsehen (Klick ins Bild fängt die Maus) |
| Shift | Rennen (laut, verbraucht Ausdauer) |
| Strg oder C | Schleichen (C als Alternative, weil Strg+W unter Windows/Linux den Tab schließt) |
| E | Interagieren (Türen, Luke) |
| F | Taschenlampe |
| Esc | Pause |

## Projektstruktur

```
src/
  main.js              Spielzustand, Renderer, Hauptschleife
  settings.js          Einstellungen in localStorage (abgesichert)
  player.js            First-Person-Bewegung, Schleichen/Rennen, Geräusch-Pegel
  flashlight.js        Schatten werfende Taschenlampe mit Batterie
  interact.js          Anvisieren + Sichtlinienprüfung
  engine/physics.js    AABB-Kollisionswelt mit Stufen-Steigen
  engine/input.js      Tastatur, Maus, Pointer Lock
  world/house.js       Prozedurales Haus (Räume, Wände, Türen, Treppen, Luke)
  world/props.js       Prozedurale Möbel (+ Ablageorte, Verstecke, GLB-Anker)
  world/builder.js     Geometrie-Verschmelzung nach Material (wenige Draw-Calls)
  world/materials.js   PBR-Materialbibliothek (+ MATERIAL_OVERRIDES für echte Texturen)
  world/textures.js    Prozedurale Texturen (Holzdielen, Tapete, Fliesen, …)
  util/rng.js          Seed-basierter Zufall
  ui/                  Menü, HUD, Einstellungen (Liquid Glass, #FF7A1A)
```

### Eigene Modelle und Texturen

- **Texturen:** in `src/world/materials.js` unter `MATERIAL_OVERRIDES` Bild-URLs pro Material eintragen
  (z. B. `woodFloor: { map: 'textures/wood.jpg', normalMap: 'textures/wood_n.jpg' }`).
- **Möbel als GLB:** in `src/world/props.js` unter `PROP_MODELS` eine URL pro Möbeltyp eintragen.
  Die Kollisionsboxen bleiben prozedural, die Platzierungen stehen in `house.props`.
