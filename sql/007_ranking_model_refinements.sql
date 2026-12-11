-- ============================================================================
-- 007_ranking_model_refinements.sql
-- Five changes agreed before the first build:
--
--   1. core.manpower PP/SH switch to the vendor's own pooled endpoint
--      (situation filter alone, no skater-state filter) for the weighted model's own fetch --
--      by design Granular per-situation pulls (migration 005) are
--      untouched.
--   2. core.qualification_gate -- a population-level minimum TOI/games per
--      (position_group, manpower_code), used to keep small-sample players
--      out of the percentile POPULATION, not just off the final rank.
--   3. mart.v_player_metric_percentile rewritten: population-gated, and
--      percentile is now top-anchored linear scaling (100 * value / best
--      value in cohort) instead of PERCENT_RANK -- rewards a truly elite
--      outlier instead of compressing everyone toward rank order alone.
--   4. core.roster_stint gets a trigger keeping stint dates inside the
--      referenced season's date range (a CHECK constraint can't reference
--      another table, hence the trigger).
--   5. core.weight_set gets a partial unique index stopping two conflicting
--      *active* sets for the same (position_group, manpower_code, archetype)
--      slot -- while still allowing e.g. F and D to deliberately share one
--      weight_set's worth of values for a given manpower.
--   6. core.event gains promoted columns for fields that were going to be
--      buried in the `attributes` JSONB catch-all but turned out to matter:
--      possession context, play section, flags, and the as-pulled player
--      identity snapshot (jersey/position/name at the time of the event).
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. PP/SH pooled endpoint
-- ---------------------------------------------------------------------------
UPDATE core.manpower
   SET skater_state = NULL,
       description = 'Power play, all skater states pooled (5v4+5v3+4v3) via the vendor''s own aggregate'
 WHERE manpower_code = 'PP';

UPDATE core.manpower
   SET skater_state = NULL,
       description = 'Short-handed, all skater states pooled (4v5+3v5+3v4) via the vendor''s own aggregate'
 WHERE manpower_code = 'SH';


-- ---------------------------------------------------------------------------
-- 2. Population-level qualification gate
--
-- Distinct from core.weight_set's gate: this one decides who's even IN the
-- percentile population, not just whose rank is displayed. The thresholds are
-- set per deployment by the coaching staff and are not published here; every
-- row below is a zero (no gate) so the table loads and the logic can be read.
-- ---------------------------------------------------------------------------
CREATE TABLE core.qualification_gate (
    position_group  TEXT NOT NULL REFERENCES core.position_group(position_group),
    manpower_code   TEXT NOT NULL REFERENCES core.manpower(manpower_code),
    min_toi_minutes NUMERIC NOT NULL DEFAULT 0,
    min_games       INT     NOT NULL DEFAULT 0,
    PRIMARY KEY (position_group, manpower_code)
);

COMMENT ON TABLE core.qualification_gate IS
    'Minimum TOI/games for a player to be INCLUDED in the percentile population '
    'itself, not just hidden from the final rank. Values are deployment-specific '
    'and not published; zero here means no gate.';

INSERT INTO core.qualification_gate (position_group, manpower_code, min_toi_minutes, min_games) VALUES
    ('F','AS',0,0), ('F','ES',0,0), ('F','PP',0,0), ('F','SH',0,0),
    ('D','AS',0,0), ('D','ES',0,0), ('D','PP',0,0), ('D','SH',0,0);


-- ---------------------------------------------------------------------------
-- 3. Percentile view rewrite -- population gate + top-anchored scaling.
--
-- Anchor scaling: for higher_is_better, pctile = 100 * value / best_value
-- in the (gated) cohort. For lower_is_better, pctile = 100 * best_value /
-- value (best_value = the minimum). A tie at the anchor always reads 100 --
-- written explicitly rather than relying on division, since best/best = 1
-- would otherwise break if best_value is exactly 0 (e.g., a player with zero
-- turnovers) and 0/0 is NULL, not 100.
--
-- CAVEAT: this scaling assumes non-negative metric values (true for the
-- per-20 / rate / percentage metrics the pilot uses). A metric that can go
-- negative (e.g. a net differential) would need different handling --
-- revisit when real metrics land in Session 3 if any turn out to be signed.
--
-- Gated-out rows are NOT dropped: value/toi/games stay visible (per the
-- "structurally missing, not zero" rule), only pctile is NULL and
-- `qualified` is FALSE, so a card can show "small sample, no percentile"
-- instead of nothing at all.
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS mart.v_player_metric_percentile CASCADE;

CREATE VIEW mart.v_player_metric_percentile AS
WITH base AS (
    SELECT
        pmv.player_key,
        pmv.season_id,
        pmv.team_key,
        pmv.manpower_code,
        pmv.metric_id,
        pmv.value,
        pmv.toi_minutes,
        pmv.games_played,
        p.position_group,
        p.birth_year,
        m.higher_is_better,
        (COALESCE(pmv.toi_minutes, 0)  >= COALESCE(cq.min_toi_minutes, 0)) AND
        (COALESCE(pmv.games_played, 0) >= COALESCE(cq.min_games, 0))       AS qualified
    FROM core.player_metric_value pmv
    JOIN core.player  p ON p.player_key = pmv.player_key
    JOIN core.metric  m ON m.metric_id  = pmv.metric_id
    LEFT JOIN core.qualification_gate cq
           ON cq.position_group = p.position_group
          AND cq.manpower_code  = pmv.manpower_code
    WHERE pmv.value IS NOT NULL
      AND p.position_group IS NOT NULL
),
-- Cohort: all ages
anchored_all AS (
    SELECT
        b.*,
        'all'::TEXT AS cohort_type,
        'all'::TEXT AS cohort_key,
        CASE WHEN b.higher_is_better
             THEN MAX(b.value) FILTER (WHERE b.qualified)
                  OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group)
             ELSE MIN(b.value) FILTER (WHERE b.qualified)
                  OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group)
        END AS anchor_value,
        COUNT(*) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group) AS cohort_n
    FROM base b
),
-- Cohort: same birth year
anchored_age AS (
    SELECT
        b.*,
        'age'::TEXT        AS cohort_type,
        b.birth_year::TEXT AS cohort_key,
        CASE WHEN b.higher_is_better
             THEN MAX(b.value) FILTER (WHERE b.qualified)
                  OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year)
             ELSE MIN(b.value) FILTER (WHERE b.qualified)
                  OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year)
        END AS anchor_value,
        COUNT(*) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year) AS cohort_n
    FROM base b
    WHERE b.birth_year IS NOT NULL
)
SELECT
    player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played,
    qualified, cohort_type, cohort_key,
    CASE WHEN NOT qualified THEN NULL
         WHEN value = anchor_value THEN 100.0
         WHEN higher_is_better THEN ROUND((100.0 * value / NULLIF(anchor_value, 0))::NUMERIC, 1)
         ELSE                       ROUND((100.0 * anchor_value / NULLIF(value, 0))::NUMERIC, 1)
    END AS pctile,
    cohort_n
FROM anchored_all
UNION ALL
SELECT
    player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played,
    qualified, cohort_type, cohort_key,
    CASE WHEN NOT qualified THEN NULL
         WHEN value = anchor_value THEN 100.0
         WHEN higher_is_better THEN ROUND((100.0 * value / NULLIF(anchor_value, 0))::NUMERIC, 1)
         ELSE                       ROUND((100.0 * anchor_value / NULLIF(value, 0))::NUMERIC, 1)
    END AS pctile,
    cohort_n
FROM anchored_age;


-- ---------------------------------------------------------------------------
-- Rebuild mart.player_rating on top of the new percentile view.
--
-- weight_covered/metrics_used now explicitly exclude rows where pctile is
-- NULL (population-gated out) -- otherwise an ungated metric would still
-- count toward the coverage denominator while contributing zero points,
-- silently dragging a player's rating down instead of just being absent.
-- ---------------------------------------------------------------------------
CREATE MATERIALIZED VIEW mart.player_rating AS
WITH scored AS (
    SELECT
        pct.player_key,
        pct.season_id,
        pct.team_key,
        pct.manpower_code,
        pct.cohort_type,
        pct.cohort_key,
        ws.weight_set_id,
        SUM(pct.pctile * wsm.weight)                              AS weighted_points,
        SUM(wsm.weight)  FILTER (WHERE pct.pctile IS NOT NULL)     AS weight_covered,
        MAX(pct.toi_minutes)                                       AS toi_minutes,
        MAX(pct.games_played)                                      AS games_played,
        COUNT(*) FILTER (WHERE pct.pctile IS NOT NULL)             AS metrics_used
    FROM mart.v_player_metric_percentile pct
    JOIN core.weight_set        ws  ON ws.manpower_code  = pct.manpower_code
                                   AND ws.position_group = pct.position_group
                                   AND ws.is_active
    JOIN core.weight_set_metric wsm ON wsm.weight_set_id = ws.weight_set_id
                                   AND wsm.metric_id     = pct.metric_id
    GROUP BY 1,2,3,4,5,6,7
),
gated AS (
    SELECT s.*,
           ws.min_toi_minutes,
           ws.min_games,
           (SELECT SUM(weight) FROM core.weight_set_metric w2
             WHERE w2.weight_set_id = s.weight_set_id) AS weight_total
    FROM scored s
    JOIN core.weight_set ws ON ws.weight_set_id = s.weight_set_id
)
SELECT
    player_key,
    season_id,
    team_key,
    manpower_code,
    weight_set_id,
    cohort_type,
    cohort_key,
    toi_minutes,
    games_played,
    metrics_used,
    ROUND(100.0 * weight_covered / NULLIF(weight_total, 0), 1) AS coverage_pct,
    ROUND(weighted_points / NULLIF(weight_covered, 0), 2)      AS rating,
    CASE WHEN (toi_minutes >= min_toi_minutes AND games_played >= min_games)
         THEN RANK() OVER (
            PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key,
                         (toi_minutes >= min_toi_minutes AND games_played >= min_games)
            ORDER BY weighted_points / NULLIF(weight_covered, 0) DESC
         )
    END                                                        AS cohort_rank,
    COUNT(*) FILTER (WHERE toi_minutes >= min_toi_minutes AND games_played >= min_games)
        OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key)
                                                               AS cohort_n,
    (toi_minutes >= min_toi_minutes AND games_played >= min_games) AS qualified
FROM gated;

CREATE UNIQUE INDEX idx_player_rating_pk ON mart.player_rating
    (player_key, season_id, manpower_code, weight_set_id, cohort_type, cohort_key);
CREATE INDEX idx_player_rating_team ON mart.player_rating (team_key, season_id);


-- ---------------------------------------------------------------------------
-- Delivery views that read from the two objects just dropped/rebuilt.
-- v_player_card_feed now also surfaces `qualified` so a card can label a
-- small-sample manpower instead of just showing a blank percentile.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_player_card_feed AS
SELECT
    p.player_key,
    p.full_name,
    p.birthdate,
    p.birth_year,
    p.shoots,
    p.position_group,
    p.nhl_draft,
    t.canonical_name        AS team,
    s.label                 AS season,
    pct.manpower_code,
    pct.cohort_type,
    pct.cohort_key,
    m.metric_code,
    m.display_name          AS metric,
    m.unit,
    m.higher_is_better,
    pct.value               AS raw_value,
    pct.pctile              AS cohort_percentile,
    pct.qualified,
    pct.cohort_n            AS cohort_size,
    pct.toi_minutes,
    pct.games_played
FROM mart.v_player_metric_percentile pct
JOIN core.player p ON p.player_key = pct.player_key
JOIN core.metric m ON m.metric_id  = pct.metric_id
JOIN core.season s ON s.season_id  = pct.season_id
LEFT JOIN core.team t ON t.team_key = pct.team_key;

CREATE VIEW mart.v_ranking_board AS
SELECT
    r.season_id,
    s.label                 AS season,
    r.manpower_code,
    ws.name                 AS weight_set,
    ws.position_group,
    ws.archetype,
    r.cohort_type,
    r.cohort_key,
    r.cohort_rank,
    r.cohort_n,
    r.rating,
    r.coverage_pct,
    r.qualified,
    p.full_name,
    p.birth_year,
    p.shoots,
    p.nhl_draft,
    t.canonical_name        AS team,
    r.toi_minutes,
    r.games_played
FROM mart.player_rating r
JOIN core.player     p  ON p.player_key    = r.player_key
JOIN core.weight_set ws ON ws.weight_set_id = r.weight_set_id
JOIN core.season     s  ON s.season_id     = r.season_id
LEFT JOIN core.team  t  ON t.team_key      = r.team_key;

-- Also cascaded away by the DROP VIEW above (depends on mart.player_rating)
-- and needs recreating identically -- unchanged from migration 004.
CREATE VIEW mart.v_data_quality AS
SELECT 'players_missing_birthdate' AS check_name,
       COUNT(*)::TEXT              AS value,
       'age cohorts unavailable for these'  AS impact
FROM core.player WHERE birthdate IS NULL
UNION ALL
SELECT 'players_unverified_identity', COUNT(*)::TEXT,
       'matched by fuzzy fallback, not a stable source id'
FROM core.player WHERE identity_confidence = 'unverified'
UNION ALL
SELECT 'players_missing_position', COUNT(*)::TEXT,
       'excluded from all percentile cohorts'
FROM core.player WHERE position_group IS NULL
UNION ALL
SELECT 'ratings_below_50pct_coverage', COUNT(*)::TEXT,
       'rating computed on under half the intended weight'
FROM mart.player_rating WHERE coverage_pct < 50
UNION ALL
SELECT 'ratings_below_toi_gate', COUNT(*)::TEXT,
       'shown only if you ignore qualified = false'
FROM mart.player_rating WHERE NOT qualified;


-- ---------------------------------------------------------------------------
-- 4. Roster stint season-boundary trigger.
--
-- A CHECK constraint can't reference core.season, so this needs a trigger.
-- Deliberately NOT enforcing "one open stint per player/season" -- dual
-- rostering etc. is allowed; the actual invariant asked for is "don't let
-- stint dates leak across a season boundary."
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.fn_roster_stint_within_season() RETURNS TRIGGER AS $$
DECLARE
    s_start DATE;
    s_end   DATE;
BEGIN
    SELECT start_date, end_date INTO s_start, s_end
    FROM core.season WHERE season_id = NEW.season_id;

    IF s_start IS NOT NULL AND NEW.start_date IS NOT NULL AND NEW.start_date < s_start THEN
        RAISE EXCEPTION 'roster_stint.start_date (%) is before season % start (%)',
            NEW.start_date, NEW.season_id, s_start;
    END IF;

    IF s_end IS NOT NULL AND NEW.end_date IS NOT NULL AND NEW.end_date > s_end THEN
        RAISE EXCEPTION 'roster_stint.end_date (%) is after season % end (%)',
            NEW.end_date, NEW.season_id, s_end;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_roster_stint_within_season
    BEFORE INSERT OR UPDATE ON core.roster_stint
    FOR EACH ROW EXECUTE FUNCTION core.fn_roster_stint_within_season();


-- ---------------------------------------------------------------------------
-- 5. Weight-set active-scope guard.
--
-- Stops two DIFFERENT weight sets both being active for the same
-- (position_group, manpower_code, archetype) slot. Does NOT stop F and D
-- from each carrying their own active row with identical weights -- that's
-- a legitimate, deliberate choice (e.g. PP forwards/D evaluated the same),
-- not a duplicate to block. COALESCE handles archetype IS NULL ("generic")
-- so two generic active sets for the same slot collide as intended --
-- Postgres unique indexes otherwise treat NULL <> NULL.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX idx_weight_set_active_scope ON core.weight_set
    (position_group, manpower_code, COALESCE(archetype, '__generic__'))
    WHERE is_active;


-- ---------------------------------------------------------------------------
-- 6. Promoted event-level columns (schema only -- the event-level ingest
-- tap itself is still Session 11 by design's build order). Raw
-- as-pulled player identity fields are kept alongside player_key, same
-- rationale as core.player_source_id.source_name: identity resolution may
-- not have matched yet, and jersey/position at the moment of the event can
-- differ from current roster state.
-- ---------------------------------------------------------------------------
ALTER TABLE core.event
    ADD COLUMN current_possession         TEXT,
    ADD COLUMN current_play_in_possession TEXT,
    ADD COLUMN is_possession_event        BOOLEAN,
    ADD COLUMN last_play_in_possession    TEXT,
    ADD COLUMN play_section               TEXT,
    ADD COLUMN event_type                 TEXT,
    ADD COLUMN flags                      TEXT[],
    ADD COLUMN player_jersey              TEXT,
    ADD COLUMN player_position            TEXT,
    ADD COLUMN player_first_name          TEXT,
    ADD COLUMN player_last_name           TEXT;
