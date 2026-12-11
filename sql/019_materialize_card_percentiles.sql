-- ============================================================================
-- 019_materialize_card_percentiles.sql
-- Materialize the card percentiles so a card opens instantly.
--
-- WHY: mart.v_player_card_percentile (migration 018) computes per-metric window
-- aggregates (cohort max/min/count over the qualified pool) across the WHOLE
-- population and every one of ~2,350 metrics. Postgres can't prune that when you
-- filter to one player, so a single-player card query measured 196 SECONDS. That
-- is unusable interactively and slow even for a Tableau extract. Same fix the
-- board already uses: materialize it, index it, refresh it offline.
--
-- REFRESH MODEL (important, and cheaper than it looks): a percentile does NOT
-- depend on the weight VALUES, nor on WHICH metrics are weighted -- the card shows
-- every metric regardless. It depends only on (a) the facts and (b) the qualified
-- POOL, i.e. the weight set's gate/active-set/position. So this matview only needs
-- refreshing after an INGEST or a GATE change -- NOT after a pure weight-tuning
-- edit. That keeps weight iteration fast: refresh player_rating (10s) for the
-- board and leave the card matview alone until data or a gate actually moves.
--
-- The SELECT below is copied VERBATIM from migration 018's view -- it must stay
-- byte-for-byte in step with the pool/formula in 017's v_weight_set_metric_percentile
-- (that lockstep is what guarantees card.pctile == board.pctile, proven 23,693/23,693).
-- ============================================================================

DROP VIEW mart.v_player_card_feed;
DROP VIEW mart.v_player_card_percentile;

CREATE MATERIALIZED VIEW mart.v_player_card_percentile AS
WITH base AS (
        SELECT ws.weight_set_id, ws.name AS weight_set_name,
            pmv.player_key, pmv.season_id, pmv.team_key,
            pmv.manpower_code, pmv.metric_id, pmv.value, pmv.toi_minutes,
            pmv.games_played, pmv.shots_against, p.position_group, p.birth_year,
            m.higher_is_better,
            (COALESCE(gate.toi, 0::numeric) >= ws.min_toi_minutes
             AND COALESCE(gate.games, 0) >= ws.min_games
             AND COALESCE(gate.shots, 0::numeric) >= ws.min_shots_against) AS qualified
           FROM core.player_metric_value pmv
             JOIN core.player p ON p.player_key = pmv.player_key
             JOIN core.metric m ON m.metric_id = pmv.metric_id
             JOIN core.weight_set ws
               ON ws.position_group = p.position_group AND ws.is_active
             LEFT JOIN LATERAL (
                 SELECT max(g.toi_minutes) AS toi, max(g.games_played) AS games,
                        max(g.shots_against) AS shots
                   FROM core.player_metric_value g
                  WHERE g.player_key = pmv.player_key AND g.season_id = pmv.season_id
                    AND g.manpower_code = ws.manpower_code) gate ON true
          WHERE pmv.value IS NOT NULL AND p.position_group IS NOT NULL
        ), anchored_all AS (
        SELECT b.weight_set_id, b.weight_set_name, b.player_key, b.season_id,
            b.team_key, b.manpower_code, b.metric_id, b.value, b.toi_minutes,
            b.games_played, b.shots_against, b.position_group, b.birth_year,
            b.higher_is_better, b.qualified,
            'all'::text AS cohort_type, 'all'::text AS cohort_key,
            max(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_max,
            min(b.value) FILTER (WHERE b.qualified) OVER w AS cohort_min,
            count(*) FILTER (WHERE b.qualified) OVER w AS cohort_n
           FROM base b
          WINDOW w AS (PARTITION BY b.weight_set_id, b.season_id, b.manpower_code,
                                    b.metric_id, b.position_group)
        ), anchored_age AS (
        SELECT b.weight_set_id, b.weight_set_name, b.player_key, b.season_id,
            b.team_key, b.manpower_code, b.metric_id, b.value, b.toi_minutes,
            b.games_played, b.shots_against, b.position_group, b.birth_year,
            b.higher_is_better, b.qualified,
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
 SELECT weight_set_id, weight_set_name, player_key, season_id, team_key,
    manpower_code, metric_id, position_group, birth_year, value, toi_minutes,
    games_played, shots_against, qualified, cohort_type, cohort_key,
        CASE
            WHEN NOT qualified THEN NULL::numeric
            WHEN higher_is_better AND value = cohort_max THEN 100.0
            WHEN higher_is_better THEN round(100.0 * value / NULLIF(cohort_max, 0::numeric), 1)
            WHEN value = cohort_min THEN 100.0
            ELSE round(100.0 * (cohort_max - value) / NULLIF(cohort_max - cohort_min, 0::numeric), 1)
        END AS pctile,
    cohort_n
   FROM unioned;

-- Unique key enables REFRESH ... CONCURRENTLY later (no read outage during refresh).
CREATE UNIQUE INDEX idx_card_pct_pk ON mart.v_player_card_percentile
    (weight_set_id, player_key, season_id, metric_id, manpower_code, cohort_type, cohort_key);
-- Card queries filter by player first; this makes a card open an index scan.
CREATE INDEX idx_card_pct_player ON mart.v_player_card_percentile
    (player_key, season_id, cohort_type);

CREATE VIEW mart.v_player_card_feed AS
 SELECT p.player_key, p.full_name, p.birthdate, p.birth_year, p.shoots,
    p.position_group, p.nhl_draft, t.canonical_name AS team, s.label AS season,
    pct.manpower_code, pct.cohort_type, pct.cohort_key,
    m.metric_code, m.display_name AS metric, m.unit, m.higher_is_better,
    m.direction_verified,
    pct.value AS raw_value, pct.pctile AS cohort_percentile, pct.qualified,
    pct.cohort_n AS cohort_size, pct.toi_minutes, pct.games_played, pct.shots_against,
    pct.weight_set_id, pct.weight_set_name AS weight_set
   FROM mart.v_player_card_percentile pct
     JOIN core.player p ON p.player_key = pct.player_key
     JOIN core.metric m ON m.metric_id = pct.metric_id
     JOIN core.season s ON s.season_id = pct.season_id
     LEFT JOIN core.team t ON t.team_key = pct.team_key;
