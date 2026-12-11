# Warehouse migrations

Ten migrations from the production hockey analytics warehouse (Postgres), selected because they
carry the architectural decisions rather than because they are a complete history — the real
project has over a hundred.

Sanitized for publication: the program, the data vendor, the coaching staff and one player name are
replaced with fictional equivalents, and everything that is configuration rather than architecture is
removed: qualification thresholds, the list of metrics a weight set uses, vendor ids and vendor query
parameter names. Those values are set per deployment and are not published. The comments, which is where
most of the reasoning lives, are otherwise left as written. They reference the project's internal
engineering notes (`the design notes`), which are not published here.

## Layout

Three schemas, data flowing one direction:

| Schema | Holds | Rule |
|---|---|---|
| `raw` | as-pulled payloads plus a provenance log | append-only, never edited |
| `core` | canonical entities and tidy facts | the single source of truth |
| `mart` | views and materialised views for delivery | derived only, safe to drop and rebuild |

## The migrations

| File | What it establishes |
|---|---|
| `001_core_entities.sql` | Leagues, seasons, teams, players, identity crosswalks, roster stints. Manpower is a first-class dimension, not a column suffix — which is what lets one card scroll all-strengths / even-strength / power-play / short-handed instead of maintaining four workbooks. |
| `002_metrics_and_facts.sql` | The metric catalog and the long-format fact tables. `higher_is_better` is `NOT NULL` with no default, on purpose. |
| `003_weighted_model.sql` | Weight sets — a coach's opinion about which metrics matter, versioned as data rather than hardcoded as a formula, so last season's rankings stay reproducible after someone changes their mind. |
| `004_delivery_views.sql` | The card feed and ranking board views that replaced the spreadsheet pivot step. |
| `007_ranking_model_refinements.sql` | The qualification gate, applied to the percentile *population* and not just the final rank, plus the switch to value-proportional percentiles over rank-order ones. |
| `008_lower_is_better_percentile_fix.sql` | A genuine bug and its fix: the lower-is-better formula collapsed every player in a cohort to zero as soon as one player posted an exact zero. |
| `013_metric_direction_verified.sql` | A metric whose direction nobody has confirmed cannot enter a weight set. The loader aborts rather than guessing. |
| `017_weight_set_scoped_percentiles.sql` | Percentiles scoped to the weight set's own qualified pool, so moving a gate moves the pool and therefore every score. |
| `019_materialize_card_percentiles.sql` | A 196-second card query, why Postgres could not prune it, and the refresh model that makes materialising it cheap. |
| `020_data_quality_labeling.sql` | Data-quality checks, including a count of metrics whose direction is still unconfirmed — the model's latent-risk measure. |

## Reading order

For the architecture: `002` → `003` → `007`.

For the engineering judgment, which is probably the more interesting read: `008` → `019` → `013`.
