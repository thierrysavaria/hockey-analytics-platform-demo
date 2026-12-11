-- ============================================================================
-- 013_metric_direction_verified.sql
-- Guard against an unverified-direction metric silently entering a weight set.
--
-- WHY: Stats-page metrics arrive with NO directionality, so their
-- higher_is_better is a DEFAULT (true), not a fact. If such a metric is weighted
-- before a human confirms its direction, the model can reward the wrong behavior
-- and look perfectly healthy. This adds an explicit gate: direction_verified must
-- be TRUE before the weight-set loader will accept a metric.
-- ============================================================================
ALTER TABLE core.metric
    ADD COLUMN direction_verified BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN core.metric.direction_verified IS
    'TRUE only when higher_is_better has been confirmed (source directionality, or '
    'a human sign-off). The weight-set loader refuses metrics where this is FALSE.';

-- comparison export ships a `directionality` field per metric -> source-verified.
UPDATE core.metric SET direction_verified = TRUE WHERE tap = 'comparison_export';

-- SOO/SOT directions confirmed by the coach: SOO higher, SOT lower.
UPDATE core.metric SET direction_verified = TRUE WHERE tap = 'soo_sot';

-- The Stats-page metrics used by the first forward weight set had their directions
-- confirmed by a human against an elite player's values. The list is deployment-
-- specific and not published; the placeholders below show the shape. Every OTHER
-- stats metric stays FALSE until reviewed.
UPDATE core.metric SET direction_verified = TRUE
 WHERE tap = 'stats' AND metric_code IN (
    'metric_01',
    'metric_02',
    'metric_03'
);
