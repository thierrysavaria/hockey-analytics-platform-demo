// Value-proportional percentile, computed client-side to match the database formula.

const si = x => Math.round(x * 1e6);                    // 6-dp value -> exact integer

// round A/B to the nearest integer, half AWAY from zero (Postgres round()); B > 0.
const rhafz = (A, B) => A >= 0 ? Math.floor((2*A + B) / (2*B))
                               : -Math.floor((-2*A + B) / (2*B));

export function pctVP(val, cmax, cmin, higher){
  const V = si(val), MX = si(cmax), MN = si(cmin);
  if(higher){
    if(V === MX) return 100.0;
    if(MX === 0) return null;                           // DB: NULLIF(max,0) -> NULL
    let A = 1000 * V, B = MX; if(B < 0){ A = -A; B = -B; }
    return rhafz(A, B) / 10;
  } else {
    if(V === MN) return 100.0;
    if(MX === MN) return null;                          // DB: NULLIF(max-min,0) -> NULL
    return rhafz(1000 * (MX - V), (MX - MN)) / 10;      // B = MX-MN > 0 here
  }
}
