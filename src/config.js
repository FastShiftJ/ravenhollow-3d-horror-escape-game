/**
 * Zentrale Spielkonstanten und Schwierigkeitsstufen.
 *
 * Kreaturwerte (monster.js):
 *  walk/chase  Geschwindigkeit in m/s (Spieler: gehen 2,5 · rennen 4,6)
 *  hearing     Multiplikator der Hörweite
 *  sight       Sichtweite in m, wenn der Spieler Licht hat
 *  searchTime  Sekunden, die sie nach verlorener Spur sucht
 *  grace       Sekunden bis sie zu Rundenbeginn erwacht
 *  discover    Multiplikator für die Entdeckungschance in Verstecken
 *  pressure    Wahrscheinlichkeit, bei der Patrouille in die Nähe der Spieler zu ziehen
 */
export const DIFFICULTY = {
  easy: {
    id: 'easy', name: 'Leicht', desc: 'Langsame Kreatur, schlechtes Gehör, viele Batterien.',
    batteries: 5, drain: 1 / 300,
    monster: { walk: 1.25, chase: 3.5, hearing: 0.7, sight: 12, searchTime: 14, grace: 50, discover: 0.6, pressure: 0.12 },
  },
  normal: {
    id: 'normal', name: 'Normal', desc: 'Die Kreatur hört gut. Batterien sind knapp.',
    batteries: 3, drain: 1 / 220,
    monster: { walk: 1.45, chase: 4.0, hearing: 1.0, sight: 15, searchTime: 20, grace: 35, discover: 1.0, pressure: 0.25 },
  },
  nightmare: {
    id: 'nightmare', name: 'Albtraum', desc: 'Schnell, aufmerksam, gnadenlos. Eine einzige Ersatzbatterie.',
    batteries: 1, drain: 1 / 170,
    monster: { walk: 1.7, chase: 4.45, hearing: 1.4, sight: 18, searchTime: 28, grace: 20, discover: 1.35, pressure: 0.42 },
  },
};

export const FUSES_NEEDED = 3;
export const MUSICBOX_DURATION = 14; // Sekunden Melodie, bis das Geheimfach aufspringt
export const MAX_PLAYERS = 4;
export const PLAYER_COLORS = ['#FF7A1A', '#4FC3F7', '#B388FF', '#69F0AE'];

/** Am Boden: so lange können Teammitglieder wiederbeleben (Sekunden) */
export const DOWN_TIME = 30;
/** So lange muss man [E] halten, um jemanden wiederzubeleben */
export const REVIVE_TIME = 3;
/** Fangreichweite der Kreatur (horizontal, Meter) */
export const CATCH_RANGE = 1.0;
