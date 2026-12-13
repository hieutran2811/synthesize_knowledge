-- Native backup/restore; requires the compose backup disk configuration.
-- New database and destination; no overwrite or implicit cleanup.
CREATE DATABASE knowledge_clickhouse_backup;
CREATE TABLE knowledge_clickhouse_backup.original (id UInt64, amount Int64)
ENGINE = MergeTree ORDER BY id;
INSERT INTO knowledge_clickhouse_backup.original VALUES (1,10),(2,20);
BACKUP TABLE knowledge_clickhouse_backup.original TO Disk('backups','t01-native.zip');
SET mutations_sync=1;
ALTER TABLE knowledge_clickhouse_backup.original UPDATE amount=100 WHERE id=1;
RESTORE TABLE knowledge_clickhouse_backup.original AS knowledge_clickhouse_backup.restored
FROM Disk('backups','t01-native.zip');
SELECT throwIf(count()!=2 OR sum(amount)!=30, 'Restored backup does not match the backup cut')
FROM knowledge_clickhouse_backup.restored;
SELECT throwIf(sum(amount)!=120, 'Live source after backup should differ from restored cut')
FROM knowledge_clickhouse_backup.original;
SELECT name,engine FROM system.tables WHERE database='knowledge_clickhouse_backup';
SELECT * FROM system.backups;
