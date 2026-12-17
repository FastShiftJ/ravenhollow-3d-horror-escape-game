/**
 * Zentrale Spielkonstanten und Schwierigkeitsstufen.
 * Kreaturwerte werden ab Phase 3 von monster.js genutzt.
 */
export const DIFFICULTY = {
  easy: {
    id: 'easy', name: 'Leicht', desc: 'Langsame Kreatur, schlechtes Gehör, viele Batterien.',
    batteries: 5, drain: 1 / 300,
    monster: { walk: 1.25, chase: 3.4, hearing: 0.7, sight: 12, searchTime: 14 },
  },
  normal: {
    id: 'normal', name: 'Normal', desc: 'Die Kreatur hört gut. Batterien sind knapp.',
    batteries: 3, drain: 1 / 220,
    monster: { walk: 1.45, chase: 4.0, hearing: 1.0, sight: 15, searchTime: 20 },
  },
  nightmare: {
    id: 'nightmare', name: 'Albtraum', desc: 'Schnell, aufmerksam, gnadenlos. Eine einzige Ersatzbatterie.',
    batteries: 1, drain: 1 / 170,
    monster: { walk: 1.7, chase: 4.55, hearing: 1.4, sight: 18, searchTime: 28 },
  },
};

export const FUSES_NEEDED = 3;
export const MUSICBOX_DURATION = 14; // Sekunden Melodie, bis das Geheimfach aufspringt
export const MAX_PLAYERS = 4;
export const PLAYER_COLORS = ['#FF7A1A', '#4FC3F7', '#B388FF', '#69F0AE'];
