// The single mutable app-state object, shared by every board module.
export const STATE = {
  data: null,          // the loaded board JSON
  byCode: {},          // metric_code -> metric
  families: [],        // ordered area names
  playerId: null,      // currently shown player
  view: 'cards',       // 'cards' | 'rankings'
  rankKey: '__rating', // rankings sort key: '__rating' | '__area:<fam>' | metric_code
  boards: [],          // manifest of available boards (Forwards, Defensemen, ...)
  boardId: null,       // active board id
  season: null,
  seasons: [],         // season labels from boards.json, newest first
  gates: {minToi:0, minGames:0, minCohort:0, birthYear:'all', classYear:'all',
          ppMinToi:0, ppMinGames:0, shMinToi:0, shMinGames:0},
  weights: {},         // metric_code -> weight
  extraFamilies: new Set(),  // areas with no weighted metric yet, manually revealed via "+ Add area"
  rankGatesOpen: false,
};

export const DEFAULT_PLAYER = {
  F: 'Trey Ostergaard', D: 'Zeke Dubois',
  ACH: {F: 'Trey Ostergaard', D: 'Zeke Dubois', G: 'Archer Caldwell'},
  NJL: {F: 'Jett Vicario', D: 'Thatcher Nakamura', G: 'Vaughn Eklund'},
};
