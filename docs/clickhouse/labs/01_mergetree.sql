-- Disposable single-node lab. Fails if the database already exists.
-- No implicit reset. Record the exact image digest and SELECT version().
SELECT version() AS clickhouse_version;
CREATE DATABASE knowledge_clickhouse_lab;

CREATE TABLE knowledge_clickhouse_lab.events_by_tenant
(
    event_id UInt64,
    tenant_id UInt32,
    event_time DateTime('UTC'),
    amount UInt64,
    payload String
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(event_time)
ORDER BY (tenant_id, event_time, event_id)
SETTINGS index_granularity = 1024, index_granularity_bytes = 0;

CREATE TABLE knowledge_clickhouse_lab.events_by_time
(
    event_id UInt64,
    tenant_id UInt32,
    event_time DateTime('UTC'),
    amount UInt64,
    payload String
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(event_time)
ORDER BY (event_time, tenant_id, event_id)
SETTINGS index_granularity = 1024, index_granularity_bytes = 0;

INSERT INTO knowledge_clickhouse_lab.events_by_tenant
SETTINGS async_insert = 0
SELECT number, toUInt32(number % 16),
       toDateTime('2026-12-01 00:00:00', 'UTC') + toIntervalSecond(number),
       toUInt64(number % 100), concat(repeat('x', 128), toString(number))
FROM numbers(262144);

INSERT INTO knowledge_clickhouse_lab.events_by_time
SETTINGS async_insert = 0
SELECT * FROM knowledge_clickhouse_lab.events_by_tenant;

SELECT 'A: same data, different layouts' AS step;
SELECT 'tenant' AS layout, count() AS rows, sum(amount) AS total
FROM knowledge_clickhouse_lab.events_by_tenant
UNION ALL
SELECT 'time' AS layout, count() AS rows, sum(amount) AS total
FROM knowledge_clickhouse_lab.events_by_time;

SELECT throwIf(count() != 262144, 'Unexpected tenant row count')
FROM knowledge_clickhouse_lab.events_by_tenant;
SELECT throwIf(count() != 262144, 'Unexpected time row count')
FROM knowledge_clickhouse_lab.events_by_time;

SELECT table, name, partition, part_type, active, level, rows, marks
FROM system.parts
WHERE database = 'knowledge_clickhouse_lab'
ORDER BY table, active DESC, name;

SELECT 'B: compare selected granules' AS step;
EXPLAIN indexes = 1
SELECT sum(amount) FROM knowledge_clickhouse_lab.events_by_tenant
WHERE tenant_id = 7;
EXPLAIN indexes = 1
SELECT sum(amount) FROM knowledge_clickhouse_lab.events_by_time
WHERE tenant_id = 7;

SELECT 'C: same answer from both layouts' AS step;
SELECT 'tenant' AS layout, sum(amount) AS total
FROM knowledge_clickhouse_lab.events_by_tenant WHERE tenant_id = 7
UNION ALL
SELECT 'time' AS layout, sum(amount) AS total
FROM knowledge_clickhouse_lab.events_by_time WHERE tenant_id = 7;

SELECT 'D: pipeline; names/counts can vary' AS step;
EXPLAIN PIPELINE
SELECT tenant_id, sum(amount)
FROM knowledge_clickhouse_lab.events_by_tenant
GROUP BY tenant_id SETTINGS max_threads = 2;

CREATE TABLE knowledge_clickhouse_lab.versions
(
    id UInt64,
    version UInt64,
    amount UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- If anything fails after STOP, run START MERGES for this lab table.
SYSTEM STOP MERGES knowledge_clickhouse_lab.versions;
INSERT INTO knowledge_clickhouse_lab.versions SETTINGS async_insert = 0
VALUES (7, 1, 10);
INSERT INTO knowledge_clickhouse_lab.versions SETTINGS async_insert = 0
VALUES (7, 2, 20);
INSERT INTO knowledge_clickhouse_lab.versions SETTINGS async_insert = 0
VALUES (8, 1, 30);

SELECT 'E: physical rows versus replacement at read time' AS step;
SELECT * FROM knowledge_clickhouse_lab.versions ORDER BY id, version;
SELECT * FROM knowledge_clickhouse_lab.versions FINAL ORDER BY id;

SELECT throwIf(count() != 3 OR sum(amount) != 60, 'Unexpected physical versions')
FROM knowledge_clickhouse_lab.versions;
SELECT throwIf(count() != 2 OR sum(amount) != 50, 'Unexpected FINAL replacement')
FROM knowledge_clickhouse_lab.versions FINAL;

SYSTEM START MERGES knowledge_clickhouse_lab.versions;
SELECT 'Done; this lab does not test replication or crash recovery.' AS step;
