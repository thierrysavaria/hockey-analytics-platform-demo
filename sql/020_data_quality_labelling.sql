-- ============================================================================
-- 020_data_quality_labeling.sql
-- Three labeling corrections to mart.v_data_quality (no logic elsewhere changes).
--
-- 1. UNIT FIX: the "below TOI gate" check counted ROWS in player_rating
--    (players x cohort_types), so its count sat next to a QUALIFIED-PLAYERS count
--    and didn't reconcile against the roster. Now it counts DISTINCT PLAYERS and
--    the check name says so.
-- 2. REFRAME: goalies_missing_shots_against was worded as "a failure". Goalies
--    gate on TOI (the goalie weight set sets min_shots_against to 0, a
--    no-op for qualification), so a missing shots_against does NOT block the
--    goalie model -- it only leaves a goalie card field blank. Reworded as
--    card-context, not a blocker, so it stops resurfacing as an outstanding item.
-- 3. NEW: metrics_direction_unverified surfaces how many catalogd metrics have
--    an UNconfirmed higher/lower-is-better. That is the whole-model latent-risk
--    measure -- such a metric cannot enter a weight set (the loader aborts) and
--    must never be highlighted as a "strength" -- and it was not reported anywhere.
--
-- v_data_quality is a leaf delivery view; DROP + CREATE, nothing depends on it.
-- ============================================================================
DROP VIEW mart.v_data_quality;

CREATE VIEW mart.v_data_quality AS
 SELECT 'players_missing_birthdate'::text AS check_name, count(*)::text AS value,
    'age cohorts unavailable for these'::text AS impact
   FROM core.player WHERE player.birthdate IS NULL
UNION ALL
 SELECT 'players_unverified_identity'::text, count(*)::text,
    'matched by fuzzy fallback, not a stable source id'::text
   FROM core.player WHERE player.identity_confidence = 'unverified'::text
UNION ALL
 SELECT 'players_missing_position'::text, count(*)::text,
    'excluded from all percentile cohorts'::text
   FROM core.player WHERE player.position_group IS NULL
UNION ALL
 SELECT 'ratings_below_50pct_coverage'::text, count(*)::text,
    'rating computed on under half the intended (non-PP/SH) weight'::text
   FROM mart.player_rating WHERE player_rating.coverage_pct < 50::numeric
UNION ALL
 -- (1) distinct PLAYERS, not rows -- the name carries the unit now.
 SELECT 'players_below_toi_gate'::text, count(DISTINCT player_rating.player_key)::text,
    'distinct players with qualified = false (counts players, not player x cohort rows); shown only if you ignore qualified = false'::text
   FROM mart.player_rating WHERE NOT player_rating.qualified
UNION ALL
 SELECT 'cohorts_below_reliable_size'::text,
    count(DISTINCT ROW(player_rating.weight_set_id, player_rating.cohort_type, player_rating.cohort_key))::text,
    'ranking pool itself is smaller than min_cohort_size -- treat ranks as directional, not definitive'::text
   FROM mart.player_rating WHERE NOT player_rating.cohort_reliable
UNION ALL
 SELECT 'weight_metrics_empty_or_thin_pool'::text, count(*)::text,
    'every percentile for this (weight_set, metric) is undefined or unreliable -- qualified pool empty or < min_cohort_size'::text
   FROM ( SELECT pct.weight_set_id, pct.metric_id, max(pct.cohort_n) AS n
            FROM mart.v_weight_set_metric_percentile pct
           WHERE pct.cohort_type = 'all'
           GROUP BY pct.weight_set_id, pct.metric_id) x
     JOIN core.weight_set ws ON ws.weight_set_id = x.weight_set_id
  WHERE COALESCE(x.n, 0) = 0 OR x.n < ws.min_cohort_size
UNION ALL
 -- (3) latent model-risk measure: metrics we don't yet trust the DIRECTION of.
 SELECT 'metrics_direction_unverified'::text,
    (count(*) FILTER (WHERE NOT direction_verified))::text || ' of ' || count(*)::text,
    'direction (higher/lower-is-better) unconfirmed: cannot enter a weight set and must not be shown as a strength -- the whole-model latent-risk measure'::text
   FROM core.metric
UNION ALL
 -- (2) reframed: card context, NOT a qualification blocker.
 SELECT 'goalies_missing_shots_against'::text, count(DISTINCT pmv.player_key)::text,
    'card-context only: goalies gate on TOI (min_shots_against = 0 is a no-op), so this does NOT block the goalie model -- populating it just fills a goalie-card field'::text
   FROM core.player_metric_value pmv
     JOIN core.player p ON p.player_key = pmv.player_key
  WHERE p.position_group = 'G'::text AND pmv.shots_against IS NULL;
