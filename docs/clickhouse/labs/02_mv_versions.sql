-- Disposable single-node lab; no implicit reset.
-- Expected values are predictions until this script is run and output saved.
SELECT version() AS clickhouse_version;
CREATE DATABASE knowledge_clickhouse_decision_lab;

CREATE TABLE knowledge_clickhouse_decision_lab.states
(
    id UInt64,
    version UInt64,
    amount UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

CREATE TABLE knowledge_clickhouse_decision_lab.totals
(
    bucket UInt8,
    amount UInt64
)
ENGINE = SummingMergeTree
ORDER BY bucket;

CREATE MATERIALIZED VIEW knowledge_clickhouse_decision_lab.totals_mv
TO knowledge_clickhouse_decision_lab.totals
AS SELECT toUInt8(0) AS bucket, sum(amount) AS amount
FROM knowledge_clickhouse_decision_lab.states
GROUP BY bucket;

-- Keep source versions observable before the explicit merge.
SYSTEM STOP MERGES knowledge_clickhouse_decision_lab.states;
INSERT INTO knowledge_clickhouse_decision_lab.states SETTINGS async_insert = 0
VALUES (7, 1, 100);
INSERT INTO knowledge_clickhouse_decision_lab.states SETTINGS async_insert = 0
VALUES (7, 2, 120);
INSERT INTO knowledge_clickhouse_decision_lab.states SETTINGS async_insert = 0
VALUES (8, 1, 80);

SELECT 'Before source merge' AS step;
SELECT count(), sum(amount) FROM knowledge_clickhouse_decision_lab.states;
SELECT count(), sum(amount) FROM knowledge_clickhouse_decision_lab.states FINAL;
SELECT sum(amount) FROM knowledge_clickhouse_decision_lab.totals;

SELECT throwIf(count() != 3 OR sum(amount) != 300, 'Unexpected source payload total')
FROM knowledge_clickhouse_decision_lab.states;
SELECT throwIf(count() != 2 OR sum(amount) != 200, 'Unexpected latest-state total')
FROM knowledge_clickhouse_decision_lab.states FINAL;
SELECT throwIf(sum(amount) != 300, 'Unexpected incremental MV total')
FROM knowledge_clickhouse_decision_lab.totals;

SYSTEM START MERGES knowledge_clickhouse_decision_lab.states;
-- Three-row demonstration only; not a production maintenance recommendation.
OPTIMIZE TABLE knowledge_clickhouse_decision_lab.states FINAL;

SELECT 'After source merge; target does not undo old contributions' AS step;
SELECT count(), sum(amount) FROM knowledge_clickhouse_decision_lab.states;
SELECT sum(amount) FROM knowledge_clickhouse_decision_lab.totals;
SELECT throwIf(count() != 2 OR sum(amount) != 200, 'Unexpected merged source')
FROM knowledge_clickhouse_decision_lab.states;
SELECT throwIf(sum(amount) != 300, 'Source merge unexpectedly changed target total')
FROM knowledge_clickhouse_decision_lab.totals;
