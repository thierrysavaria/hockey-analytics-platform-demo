// Value-proportional percentile, computed CLIENT-SIDE with exact half-away-from-zero
// rounding on the 6-dp exported values -- mirrors mart.v_weight_set_metric_percentile
// (migrations 007/008/017/022), NOT PERCENT_RANK. Validated app==DB, 0 mismatch.
// Kept dependency-free so it stays trivially portable and testable.

const si = x => Math.round(x * 1e6);                    // 6-dp value -> exact integer

// round A/B to the nearest integer, half AWAY from zero (Postgres round()); B > 0.
const rhafz = (A, B) => A >= 0 ? Math.floor((2*A + B) / (2*B))
                               : -Math.floor((-2*A + B) / (2*B));

/**
 * @param {number} val    the player's value
 * @param {number} cmax   max over the qualified pool for this metric
 * @param {number} cmin   min over the qualified pool
 * @param {boolean} higher higher-is-better?
 * @returns {number|null} percentile 0-100 (1 dp), or null where the DB returns NULL
 */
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
