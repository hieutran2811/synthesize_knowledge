-- One data shard, two replicas, three Keeper voters. Not a multi-shard test.
CREATE DATABASE knowledge_clickhouse_cluster ON CLUSTER t01;
CREATE TABLE knowledge_clickhouse_cluster.events ON CLUSTER t01
(id UInt64, amount Int64)
ENGINE = ReplicatedMergeTree('/t01/replicated/{shard}/events','{replica}')
ORDER BY id;
INSERT INTO knowledge_clickhouse_cluster.events VALUES (1,10);
-- The runner connects to ch2 for SYNC, stops fetches on ch2, writes id=2
-- on ch1, checks ch2 still lacks id=2, then START FETCHES/SYNC in finally.
