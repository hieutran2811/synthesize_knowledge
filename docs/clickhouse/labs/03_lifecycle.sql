-- Disposable single-node fixture. No implicit reset; database must not exist.
SELECT version();
CREATE DATABASE knowledge_clickhouse_lifecycle;

CREATE TABLE knowledge_clickhouse_lifecycle.raw
(id UInt64, bucket UInt8, value Float64)
ENGINE = MergeTree ORDER BY id;
CREATE TABLE knowledge_clickhouse_lifecycle.states
(bucket UInt8, s AggregateFunction(avg, Float64))
ENGINE = AggregatingMergeTree ORDER BY bucket;
CREATE MATERIALIZED VIEW knowledge_clickhouse_lifecycle.mv
TO knowledge_clickhouse_lifecycle.states
AS SELECT bucket, avgState(value) AS s
FROM knowledge_clickhouse_lifecycle.raw GROUP BY bucket;
INSERT INTO knowledge_clickhouse_lifecycle.raw VALUES (1,1,10);
INSERT INTO knowledge_clickhouse_lifecycle.raw VALUES (2,1,20),(3,1,30);
SELECT throwIf(avgMerge(s) != 20, 'avgState/avgMerge did not preserve weights')
FROM knowledge_clickhouse_lifecycle.states;

CREATE TABLE knowledge_clickhouse_lifecycle.mutable
(id UInt64, amount Int64) ENGINE = MergeTree ORDER BY id;
INSERT INTO knowledge_clickhouse_lifecycle.mutable VALUES (1,10),(2,20);
SET mutations_sync = 1;
ALTER TABLE knowledge_clickhouse_lifecycle.mutable UPDATE amount=11 WHERE id=1;
SELECT throwIf(sum(amount) != 31, 'Classic UPDATE not observed after wait')
FROM knowledge_clickhouse_lifecycle.mutable;
ALTER TABLE knowledge_clickhouse_lifecycle.mutable DELETE WHERE id=2;
SELECT throwIf(count() != 1 OR sum(amount) != 11, 'Classic DELETE not observed')
FROM knowledge_clickhouse_lifecycle.mutable;

CREATE TABLE knowledge_clickhouse_lifecycle.ttl_demo
(id UInt64, ts DateTime('UTC')) ENGINE = MergeTree ORDER BY id
TTL ts + INTERVAL 1 DAY;
INSERT INTO knowledge_clickhouse_lifecycle.ttl_demo VALUES
(1, '2020-01-01 00:00:00'), (2, '2099-01-01 00:00:00');
-- Force the tiny lab workload; does not demonstrate a background TTL deadline.
ALTER TABLE knowledge_clickhouse_lifecycle.ttl_demo MATERIALIZE TTL;
SELECT throwIf(count() != 1 OR min(id) != 2, 'TTL materialization result differs')
FROM knowledge_clickhouse_lifecycle.ttl_demo;
SELECT mutation_id, command, parts_to_do, is_done, latest_fail_reason
FROM system.mutations WHERE database='knowledge_clickhouse_lifecycle';
