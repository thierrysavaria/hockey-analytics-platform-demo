// The single mutable app-state object, shared (imported) by every board module.
// Reset per board load in main.initApp() so switching Forwards <-> Defensemen
// never mixes metric sets.
export const STATE = {
  data: null,          // the loaded board JSON
  byCode: {},          // metric_code -> metric
  families: [],        // ordered area names
  playerId: null,      // currently shown player
  view: 'cards',       // 'cards' | 'rankings'
  rankKey: '__rating', // rankings sort key: '__rating' | '__area:<fam>' | metric_code
  boards: [],          // manifest of available boards (Forwards, Defensemen, ...)
  boardId: null,       // active board id
  // Active season label, e.g. '2025-26'. Boards are exported per season
  // (board_<id>_<season>.json) so a deep link from a pre-game report keeps
  // resolving to the season that report was built from, even after a newer
  // season's data lands. null until the manifest loads.
  season: null,
  seasons: [],         // season labels from boards.json, newest first
  gates: {minToi:0, minGames:0, minCohort:0, birthYear:'all', classYear:'all',
          ppMinToi:0, ppMinGames:0, shMinToi:0, shMinGames:0},
  weights: {},         // metric_code -> weight
  extraFamilies: new Set(),  // areas with no weighted metric yet, manually revealed via "+ Add area"
  // Is the Rankings view's filter panel expanded? Has to live here rather
  // than relying on the <details> element's own state: every setGate() call
  // ends in draw(), which re-renders the whole rankings view, so the element
  // is destroyed and rebuilt on each slider nudge -- without this it would
  // snap shut the instant you touched a filter.
  rankGatesOpen: false,
};

// Coach-preferred default player per board (falls back to the first if absent).
// Keyed by position for the generic fallback, and by league then position for
// an override on a specific league's board -- a league
// with no override here still falls through to the generic F/D entry below.
export const DEFAULT_PLAYER = {
  F: 'Trey Ostergaard', D: 'Zeke Dubois',
  ACH: {F: 'Trey Ostergaard', D: 'Zeke Dubois', G: 'Archer Caldwell'},
  NJL: {F: 'Jett Vicario', D: 'Thatcher Nakamura', G: 'Vaughn Eklund'},
};
