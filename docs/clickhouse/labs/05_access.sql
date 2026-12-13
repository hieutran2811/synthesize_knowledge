-- Lab-only identities and PUBLIC fixture passwords; never production credentials.
-- Run as the disposable container's lab_admin; all objects must be absent.
CREATE DATABASE knowledge_clickhouse_security;
CREATE TABLE knowledge_clickhouse_security.events
(tenant_id UInt32, id UInt64, amount Int64, secret String)
ENGINE = MergeTree ORDER BY (tenant_id,id);
INSERT INTO knowledge_clickhouse_security.events VALUES
(1,1,10,'fixture-a'), (2,2,20,'fixture-b');
CREATE ROLE t01_reader;
GRANT SELECT(tenant_id,id,amount) ON knowledge_clickhouse_security.events TO t01_reader;
CREATE USER t01_a IDENTIFIED WITH sha256_password BY 't01-public-fixture-only' HOST LOCAL;
CREATE USER t01_b IDENTIFIED WITH sha256_password BY 't01-public-fixture-only' HOST LOCAL;
GRANT t01_reader TO t01_a,t01_b;
SET DEFAULT ROLE t01_reader TO t01_a,t01_b;
CREATE ROW POLICY t01_a_policy ON knowledge_clickhouse_security.events
FOR SELECT USING tenant_id=1 TO t01_a;
CREATE ROW POLICY t01_b_policy ON knowledge_clickhouse_security.events
FOR SELECT USING tenant_id=2 TO t01_b;
CREATE SETTINGS PROFILE t01_profile SETTINGS max_threads=2 MAX 2 TO t01_reader;
-- The Python runner connects as each user and verifies visible rows plus
-- ACCESS_DENIED for the secret column, INSERT and CREATE USER.
-- It separately requires SETTING_CONSTRAINT_VIOLATION for a setting override.
