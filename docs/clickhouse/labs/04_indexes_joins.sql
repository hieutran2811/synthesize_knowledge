-- Same multiset, different correlation with the primary sorting key.
SELECT version();
CREATE DATABASE knowledge_clickhouse_query;
CREATE TABLE knowledge_clickhouse_query.correlated
(id UInt64, value UInt64, INDEX mm value TYPE minmax GRANULARITY 1)
ENGINE = MergeTree ORDER BY id
SETTINGS index_granularity=128, index_granularity_bytes=0;
CREATE TABLE knowledge_clickhouse_query.shuffled
(id UInt64, value UInt64, INDEX mm value TYPE minmax GRANULARITY 1)
ENGINE = MergeTree ORDER BY id
SETTINGS index_granularity=128, index_granularity_bytes=0;
INSERT INTO knowledge_clickhouse_query.correlated
SELECT number, intDiv(number,128) FROM numbers(16384);
INSERT INTO knowledge_clickhouse_query.shuffled
SELECT number, intDiv((number*131)%16384,128) FROM numbers(16384);
EXPLAIN indexes=1 SELECT count() FROM knowledge_clickhouse_query.correlated WHERE value=17;
EXPLAIN indexes=1 SELECT count() FROM knowledge_clickhouse_query.shuffled WHERE value=17;
SELECT throwIf(count()!=128, 'Correlated fixture mismatch')
FROM knowledge_clickhouse_query.correlated WHERE value=17;
SELECT throwIf(count()!=128, 'Shuffled fixture mismatch')
FROM knowledge_clickhouse_query.shuffled WHERE value=17;

CREATE TABLE knowledge_clickhouse_query.projected
(id UInt64, tenant UInt32, amount UInt64) ENGINE = MergeTree ORDER BY id;
INSERT INTO knowledge_clickhouse_query.projected
SELECT number, toUInt32(number%8), number%100 FROM numbers(16384);
ALTER TABLE knowledge_clickhouse_query.projected
ADD PROJECTION by_tenant (SELECT * ORDER BY (tenant,id));
SET mutations_sync=1;
ALTER TABLE knowledge_clickhouse_query.projected MATERIALIZE PROJECTION by_tenant;
EXPLAIN indexes=1 SELECT sum(amount) FROM knowledge_clickhouse_query.projected WHERE tenant=3;
SELECT throwIf(count()!=2048 OR sum(amount)!=104368, 'Projection-enabled answer changed')
FROM knowledge_clickhouse_query.projected WHERE tenant=3 SETTINGS optimize_use_projections=1;
SELECT throwIf(count()!=2048 OR sum(amount)!=104368, 'Projection-disabled answer changed')
FROM knowledge_clickhouse_query.projected WHERE tenant=3 SETTINGS optimize_use_projections=0;
SELECT sum(amount) FROM knowledge_clickhouse_query.projected WHERE tenant=3
SETTINGS optimize_use_projections=1;
SELECT sum(amount) FROM knowledge_clickhouse_query.projected WHERE tenant=3
SETTINGS optimize_use_projections=0;

CREATE TABLE knowledge_clickhouse_query.fact (id UInt64, amount Int64) ENGINE = Memory;
CREATE TABLE knowledge_clickhouse_query.dim (id UInt64, label String) ENGINE = Memory;
INSERT INTO knowledge_clickhouse_query.fact VALUES (1,100);
INSERT INTO knowledge_clickhouse_query.dim VALUES (1,'a'),(1,'b');
SELECT throwIf(sum(amount)!=200, 'ALL JOIN should expose two matching contributions')
FROM knowledge_clickhouse_query.fact AS f
ALL INNER JOIN knowledge_clickhouse_query.dim AS d ON f.id=d.id;
SELECT throwIf(sum(amount)!=100, 'ANY JOIN fixture should keep one contribution')
FROM knowledge_clickhouse_query.fact AS f
ANY INNER JOIN knowledge_clickhouse_query.dim AS d ON f.id=d.id;
-- ANY does not assert which label is chosen or imply historical correctness.
EXPLAIN PIPELINE SELECT f.id,d.label FROM knowledge_clickhouse_query.fact AS f
ALL INNER JOIN knowledge_clickhouse_query.dim AS d ON f.id=d.id SETTINGS join_algorithm='hash';
