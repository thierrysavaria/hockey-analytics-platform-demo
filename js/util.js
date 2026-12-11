// Small shared helpers, no dependencies.

/** HTML-escape a value for safe insertion into innerHTML. */
export function esc(s){
  return String(s == null ? '' : s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
}

/** minutes (e.g. 14.933) -> "m:ss" (e.g. "14:56"); "—" for null. */
export function fmtTOI(min){
  if(min == null) return '—';
  const m = Math.floor(min), s = Math.round((min - m) * 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Brand colors for the demo's invented teams, keyed by team name exactly as
 *  it appears in the exported board JSON. Picked as the darker shade of each
 *  made-up palette because the badge always renders white text on it, so a
 *  light fill would fail contrast. */
const TEAM_COLORS = {
  // Atlantic Collegiate Hockey (ACH)
  'Northgate Chargers': '#CC0000',
  'Ashford Knights': '#1C3F6E',
  'Brookfield Bison': '#6B3F1D',
  'Cedar Falls Cyclones': '#2F5D8C',
  'Fairhaven Admirals': '#00205B',
  'Granite Bay Quarrymen': '#4A5568',
  'Kingsport Ironmen': '#7A1231',
  'Lakeshore Mariners': '#006747',
  'Silverton Prospectors': '#8C6B1F',
  'Westmoor Gryphons': '#5B2C83',
  // Northern Junior League (NJL)
  'Eastbrook Otters': '#1F6F78',
  'Glenmara Grizzlies': '#5C3A21',
  'Harrow Valley Hawks': '#0B3D2E',
  'Maplecrest Lumberjacks': '#9A2A1A',
  'Port Alder Pilots': '#18365F',
  'Redstone Rangers': '#8C1D40',
  'Stonebridge Sentinels': '#3A3F4B',
  'Thornwood Timberwolves': '#2E4A2A',
  'Vermilion Vipers': '#A3322A',
  'Whitecliff Wanderers': '#41556E',
};

/** Team badge color: brand color when known (see TEAM_COLORS above),
 *  otherwise a deterministic hash so an unmapped/future team is at least
 *  stable rather than random-per-render. */
export function teamColor(t){
  if(!t) return '#8996A8';
  if(TEAM_COLORS[t]) return TEAM_COLORS[t];
  let h = 0;
  for(let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 42% 38%)`;
}
