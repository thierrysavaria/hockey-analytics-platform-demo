-- ============================================================================
-- 017_weight_set_scoped_percentiles.sql
-- Ratings' percentiles are computed over the WEIGHT SET's qualified pool.
--
-- THE CHANGE: today mart.player_rating reads mart.v_player_metric_percentile,
-- whose cohort (max/min/n) is filtered by core.qualification_gate -- a global
-- position+manpower gate (see core.qualification_gate). So each metric's percentile
-- pool is that metric's own manpower gate, and it does NOT respond to the weight
-- set's own min_toi/min_games/min_shots. This adds
-- mart.v_weight_set_metric_percentile: the SAME value-proportional formula
-- (migrations 007/008 -- kept exactly, per coach: best=100, others PROPORTIONAL,
-- not rank-order), but the pool is the weight set's qualified players (clearing
-- the set's own gate, TOI read from the set's OWN manpower_code -- the same
-- denominator lookup player_rating already uses). A player the set's gate
-- excludes is now fully ABSENT from every other player's denominator, and the
-- pool -- hence the percentile -- shifts when the gate shifts the pool's extremes.
--
-- SCOPE DECISION (flagged to coach): the CARD feed (v_player_card_feed via
-- v_player_metric_percentile) is LEFT on the position+manpower gate over ALL
-- metrics, because the donut card shows metrics outside any weight set. So
-- ratings are weight-set-gated; card metric-bars remain position+manpower-gated.
-- They coincide for a metric only when the set's gate == that manpower's gate.
-- ============================================================================

-- 1. Weight-set-scoped percentile: one row per (weight_set, player, metric,
--    cohort). Pool = players clearing THIS weight set's gate.
CREATE VIEW mart.v_weight_set_metric_percentile AS
WITH base AS (
        SELECT ws.weight_set_id, pmv.player_key, pmv.season_id, pmv.team_key,
            pmv.manpower_code, pmv.metric_id, pmv.value, pmv.toi_minutes,
            pmv.games_played, pmv.shots_against, p.position_group, p.birth_year,
            m.higher_is_better,
            -- qualified = clears THIS weight set's gate, TOI/games/shots read
            -- from the set's OWN manpower (AS set -> total AS ice time).
            (COALESCE(gate.toi, 0::numeric) >= ws.min_toi_minutes
             AND COALESCE(gate.games, 0) >= ws.min_games
             AND COALESCE(gate.shots, 0::numeric) >= ws.min_shots_against) AS qualified
           FROM core.player_metric_value pmv
             JOIN core.player p ON p.player_key = pmv.player_key
             JOIN core.metric m ON m.metric_id = pmv.metric_id
             JOIN core.weight_set ws
               ON ws.position_group = p.position_group AND ws.is_active
             JOIN core.weight_set_metric wsm
               ON wsm.weight_set_id = ws.weight_set_id
              AND wsm.metric_id = pmv.metric_id
              AND wsm.source_manpower_code = pmv.manpower_code
             LEFT JOIN LATERAL (
                 SELECT max(g.toi_minutes) AS toi, max(g.games_played) AS games,
                        max(g.shots_against) AS shots
                   FROM core.player_metric_value g
                  WHERE g.player_key = pmv.player_key AND g.season_id = pmv.season_id
                    AND g.manpower_code = ws.manpower_code) gate ON true
          WHERE pmv.value IS NOT NULL AND p.position_group IS NOT NULL
        ), anchored_all AS (
        SELECT b.weight_set_id, b.player_key, b.season_id, b.team_key, b.manpower_code,
            b.metric_id, b.value, b.toi_minutes, b.games_played, b.shots_against,
            b.position_group, b.birth_year, b.higher_is_better, b.qualified,
            'all'::text AS cohort_type, 'all'::text AS cohort_key,
            max(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_max,
            min(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_min,
            count(*) FILTER (WHERE b.qualified) OVER w AS cohort_n
           FROM base b
          WINDOW w AS (PARTITION BY b.weight_set_id, b.season_id, b.manpower_code,
                                    b.metric_id, b.position_group)
        ), anchored_age AS (
        SELECT b.weight_set_id, b.player_key, b.season_id, b.team_key, b.manpower_code,
            b.metric_id, b.value, b.toi_minutes, b.games_played, b.shots_against,
            b.position_group, b.birth_year, b.higher_is_better, b.qualified,
            'age'::text AS cohort_type, b.birth_year::text AS cohort_key,
            max(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_max,
            min(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_min,
            count(*) FILTER (WHERE b.qualified) OVER w AS cohort_n
           FROM base b
          WHERE b.birth_year IS NOT NULL
          WINDOW w AS (PARTITION BY b.weight_set_id, b.season_id, b.manpower_code,
                                    b.metric_id, b.position_group, b.birth_year)
        ), unioned AS (
         SELECT * FROM anchored_all
         UNION ALL
         SELECT * FROM anchored_age
        )
 SELECT weight_set_id, player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played, shots_against,
    qualified, cohort_type, cohort_key,
        CASE
            WHEN NOT qualified THEN NULL::numeric
            WHEN higher_is_better AND value = cohort_max THEN 100.0
            WHEN higher_is_better THEN round(100.0 * value / NULLIF(cohort_max, 0::numeric), 1)
            WHEN value = cohort_min THEN 100.0
            ELSE round(100.0 * (cohort_max - value) / NULLIF(cohort_max - cohort_min, 0::numeric), 1)
        END AS pctile,
    cohort_n
   FROM unioned;

-- 2. Rebuild player_rating to read the weight-set-scoped percentile. Everything
--    else (coverage-over-core, no_pp/no_sh flags, gate lateral) is migration 016
--    logic, unchanged -- only the percentile source + its join key change.
DROP MATERIALIZED VIEW mart.player_rating CASCADE;

CREATE MATERIALIZED VIEW mart.player_rating AS
WITH scored AS (
        SELECT pct.player_key, pct.season_id, pct.team_key, ws.manpower_code,
            pct.cohort_type, pct.cohort_key, ws.weight_set_id,
            sum(pct.pctile * wsm.weight) AS weighted_points,
            sum(wsm.weight) FILTER (WHERE pct.pctile IS NOT NULL) AS weight_covered,
            sum(wsm.weight) FILTER (WHERE pct.pctile IS NOT NULL
                 AND wsm.source_manpower_code NOT IN ('PP','SH')) AS core_covered,
            count(*) FILTER (WHERE pct.pctile IS NOT NULL) AS metrics_used
           FROM mart.v_weight_set_metric_percentile pct
             JOIN core.weight_set ws
               ON ws.weight_set_id = pct.weight_set_id AND ws.is_active
             JOIN core.weight_set_metric wsm
               ON wsm.weight_set_id = pct.weight_set_id
              AND wsm.metric_id = pct.metric_id
              AND wsm.source_manpower_code = pct.manpower_code
          GROUP BY pct.player_key, pct.season_id, pct.team_key, ws.manpower_code,
                   pct.cohort_type, pct.cohort_key, ws.weight_set_id
        ), gated AS (
        SELECT s.player_key, s.season_id, s.team_key, s.manpower_code, s.cohort_type,
            s.cohort_key, s.weight_set_id, s.weighted_points, s.weight_covered,
            s.core_covered, s.metrics_used,
            ws.min_toi_minutes, ws.min_games, ws.min_shots_against, ws.min_cohort_size,
            ( SELECT sum(w2.weight) FROM core.weight_set_metric w2
                  WHERE w2.weight_set_id = s.weight_set_id
                    AND w2.source_manpower_code NOT IN ('PP','SH')) AS core_total,
            tg.toi_minutes, tg.games_played, tg.shots_against,
            ( SELECT max(pv.toi_minutes) FROM core.player_metric_value pv
                  WHERE pv.player_key = s.player_key AND pv.season_id = s.season_id
                    AND pv.manpower_code = 'PP') AS pp_toi,
            ( SELECT max(pv.toi_minutes) FROM core.player_metric_value pv
                  WHERE pv.player_key = s.player_key AND pv.season_id = s.season_id
                    AND pv.manpower_code = 'SH') AS sh_toi
           FROM scored s
             JOIN core.weight_set ws ON ws.weight_set_id = s.weight_set_id
             LEFT JOIN LATERAL (
                 SELECT max(pv.toi_minutes)  AS toi_minutes,
                        max(pv.games_played) AS games_played,
                        max(pv.shots_against) AS shots_against
                   FROM core.player_metric_value pv
                  WHERE pv.player_key = s.player_key AND pv.season_id = s.season_id
                    AND pv.manpower_code = ws.manpower_code) tg ON true
        ), qualified_rows AS (
        SELECT g.*,
            COALESCE(g.toi_minutes, 0::numeric) >= g.min_toi_minutes
                AND COALESCE(g.games_played, 0) >= g.min_games
                AND COALESCE(g.shots_against, 0::numeric) >= g.min_shots_against AS is_qualified
           FROM gated g
        )
 SELECT player_key, season_id, team_key, manpower_code, weight_set_id, cohort_type,
    cohort_key, toi_minutes, games_played, shots_against, metrics_used,
    round(100.0 * core_covered / NULLIF(core_total, 0::numeric), 1) AS coverage_pct,
    round(weighted_points / NULLIF(weight_covered, 0::numeric), 2) AS rating,
    COALESCE(pp_toi, 0::numeric) < 20 AS no_pp_data,
    COALESCE(sh_toi, 0::numeric) < 20 AS no_sh_data,
        CASE
            WHEN is_qualified THEN rank() OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key, is_qualified ORDER BY (weighted_points / NULLIF(weight_covered, 0::numeric)) DESC)
            ELSE NULL::bigint
        END AS cohort_rank,
    count(*) FILTER (WHERE is_qualified) OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key) AS cohort_n,
    is_qualified AS qualified,
    count(*) FILTER (WHERE is_qualified) OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key) >= min_cohort_size AS cohort_reliable
   FROM qualified_rows;

CREATE UNIQUE INDEX idx_player_rating_pk ON mart.player_rating
    (player_key, season_id, manpower_code, weight_set_id, cohort_type, cohort_key);
CREATE INDEX idx_player_rating_team ON mart.player_rating (team_key, season_id);

-- 3. Dependent views (v_ranking_board verbatim from 016; v_data_quality gains a
--    check for weight-set metrics whose qualified pool is empty or below reliable size).
CREATE VIEW mart.v_ranking_board AS
 SELECT r.season_id, s.label AS season, r.manpower_code, ws.name AS weight_set,
    ws.position_group, ws.archetype, r.cohort_type, r.cohort_key, r.cohort_rank,
    r.cohort_n, r.cohort_reliable, r.rating, r.coverage_pct, r.qualified,
    r.no_pp_data, r.no_sh_data,
    p.full_name, p.birth_year, p.shoots, p.nhl_draft, t.canonical_name AS team,
    r.toi_minutes, r.games_played, r.shots_against
   FROM mart.player_rating r
     JOIN core.player p ON p.player_key = r.player_key
     JOIN core.weight_set ws ON ws.weight_set_id = r.weight_set_id
     JOIN core.season s ON s.season_id = r.season_id
     LEFT JOIN core.team t ON t.team_key = r.team_key;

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
 SELECT 'ratings_below_toi_gate'::text, count(*)::text,
    'shown only if you ignore qualified = false'::text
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
 SELECT 'goalies_missing_shots_against'::text, count(DISTINCT pmv.player_key)::text,
    'shot gate silently passes everyone for these goalies -- this is a failure, not a warning (spec_goalies.md 3)'::text
   FROM core.player_metric_value pmv
     JOIN core.player p ON p.player_key = pmv.player_key
  WHERE p.position_group = 'G'::text AND pmv.shots_against IS NULL;
