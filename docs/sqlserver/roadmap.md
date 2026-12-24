---
title: "Roadmap – SQL Server Knowledge"
topic: sqlserver
level: mixed
review_status: in_review
content_updated: 2026-12-11
last_verified: null
version_scope: "T02: SQL Server 2022 self-managed là profile người dùng; edition/patch/OS chưa pin; 2025 tách riêng; đang biên soạn"
source_count: 0
---
# Roadmap – SQL Server Knowledge

> 📖 Tra cứu nhanh: [SQL Server Glossary](glossary.md)

> **T02 bắt đầu ngày 2026-12-11:** kiểm kê 17 tài liệu/9116 dòng trước sửa; dấu ✅ chỉ cho biết có nội dung cũ, không là đạt Definition of Done. Bài tổng quan đã bắt đầu sửa durability/isolation/CDC và Feynman; ma trận dưới là phân công cùng khoảng trống, chưa xác nhận mọi bài đạt. Xem [khung chung](../learning_framework.md) và [backlog](../MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap).
>
> Profile chính: **SQL Server 2022 (16.x)**, bản thân edition/CU/OS/compatibility level còn cần xác nhận. **2025 (17.x)** là bài đối chiếu riêng, không gán tính năng/default của nó cho hệ người dùng. Chưa nghiệm thu runtime SQL Server hay review độc lập toàn topic.

## T02 — ma trận triển khai I01–I16

Inventory trước sửa và hash nằm tại `artifacts/worklogs/T02_sqlserver/inventory.json`; ứng viên rủi ro và nguồn bắt đầu tại `initial_risks_and_sources.json`. Mọi file đều được đưa vào phạm vi, gồm roadmap/glossary/modern; không chỉ review bài mới. Trạng thái hiện tại là **một phần**, chưa có topic acceptance.

**2026-12-24:** bắt đầu viết lại toàn topic theo văn phong đã duyệt ở ClickHouse (khẳng định trước, phép tính tay, "Dễ nhầm", Feynman 5 câu). Đợt 1 xong: [Tổng quan](sqlserver_knowledge.md), [Architecture](fundamentals/architecture.md), [Transactions](fundamentals/transactions.md); 17 khẳng định đối chiếu Microsoft Learn bản 2022 ghi ở `artifacts/worklogs/T02_sqlserver/batch1_rewrite_claims.json`, trong đó 4 chỗ bản cũ sai hoặc lỗi thời đã sửa (IFI cho log, VLF 2022, tempdb đầy khi có version store, điều kiện LAQ). 408 anchor cũ được giữ (`legacy_anchors.json`). Đợt 2 xong: [Indexing](fundamentals/indexing.md), [Query optimization](performance/query_optimization.md), [Partitioning](performance/partitioning.md), [Monitoring](performance/monitoring_troubleshooting.md). Lab `labs/run_lab.py` **đã chạy** trên 2022 CU28 (16.0.4335.5, digest ghi trong `artifacts/worklogs/T02_sqlserver/batch2_rewrite_claims.json`): 8 khẳng định được xác nhận bằng số đo; 2 số đo **khác tài liệu** (grow log 64 MB tạo 4 VLF chứ không phải 1; lock escalation xảy ra quanh 6.250 lock chứ không phải 5.000) đã được đưa vào bài kèm số liệu. Đợt 3 xong: [T-SQL](fundamentals/tsql_advanced.md), [Data movement/CDC](integration/data_movement.md), [JDBC](integration/jdbc_java.md); lab CDC đo độ trễ commit tới change table khoảng 5 giây, log bị giữ khi capture dừng kể cả ở SIMPLE, và lỗi 313 khi consumer chậm hơn retention (`batch3_rewrite_claims.json`). Đợt 4 xong: [Backup](administration/backup_recovery.md), [HA/DR](administration/ha_dr.md), [Security](administration/security.md), [Linux/container](platform/linux_containers.md), [2025](modern/sqlserver_2025.md); lab đo pseudo-simple, PITR, RLS/DDM trên 2022 và kiểm các tính năng 2025 trên image 2025-CU11 (vector index còn preview). Chưa chạy: Always On AG, FCI, log shipping (`batch4_rewrite_claims.json`). Còn lại: đối chiếu glossary/roadmap và review độc lập.

| ID | Bài chính | Việc cần hoàn tất / bằng chứng còn thiếu |
|---|---|---|
| I01 bài toán/ranh giới | [Tổng quan](sqlserver_knowledge.md), [2025](modern/sqlserver_2025.md) | Invariant OLTP/OLAP, giới hạn edition/platform; tổng quan đã sửa một phần, workload user chưa pin |
| I02 mô hình/kiểu | [Glossary](glossary.md), [T-SQL](fundamentals/tsql_advanced.md), [JDBC](integration/jdbc_java.md) | Page/log/row/version/LSN, NULL/time/precision/collation và driver round-trip; chưa rà đủ |
| I03 kiến trúc | [Architecture](fundamentals/architecture.md), [platform](platform/linux_containers.md) | Network/query/SQLOS/storage trách nhiệm, không giả serial call graph; OS/engine capability chưa audit |
| I04 biểu diễn | [Architecture](fundamentals/architecture.md), [index](fundamentals/indexing.md) | Rowstore page/extent/B+tree, columnstore/delta/delete bitmap; quan sát file/page/plan chưa chạy |
| I05 trace yêu cầu | [Architecture](fundamentals/architecture.md), [data movement](integration/data_movement.md) | UPDATE→log/commit→capture→change table; mới sửa bản đồ tổng quan, cần trace thực nghiệm |
| I06 thuật toán | [Optimizer](performance/query_optimization.md), [index](fundamentals/indexing.md) | Estimate/plan reuse/join/grant/spill/feedback theo compat; source và counterexamples chưa đủ |
| I07 lifecycle | [Architecture](fundamentals/architecture.md), [partition](performance/partitioning.md), [CDC](integration/data_movement.md) | Checkpoint/ghost/version/ADR cleanup, stats/index lifecycle và CDC retention; cần phép thử nhỏ |
| I08 concurrency | [Transactions](fundamentals/transactions.md), [T-SQL](fundamentals/tsql_advanced.md) | Lock/latch/RCSI/SNAPSHOT, lost update/deadlock/MERGE/timeout; bỏ khuyến nghị tuyệt đối, kiểm tra hai session |
| I09 phân tán | [HA/DR](administration/ha_dr.md), [JDBC](integration/jdbc_java.md) | Harden/redo/ACK, failover/listener, retry và unknown outcome; topology/fault evidence chưa có |
| I10 tài nguyên | [Optimizer](performance/query_optimization.md), [monitoring](performance/monitoring_troubleshooting.md), [platform](platform/linux_containers.md) | CPU/worker/memory/IO/log/tempdb/PVS pressure, mô hình và metrics bác bỏ; không dùng preset vô điều kiện |
| I11 recovery | [Backup](administration/backup_recovery.md), [HA/DR](administration/ha_dr.md), [architecture](fundamentals/architecture.md) | Crash/ADR, backup chain/cert/log/fence, restore/failover và RPO/RTO có môi trường; chưa chạy |
| I12 security | [Security](administration/security.md), [JDBC](integration/jdbc_java.md) | Auth/ownership chain/RLS/DDM/TDE/AE/TLS/permissions, positive và deny tests theo identity; chưa nghiệm thu |
| I13 quan sát | [Monitoring](performance/monitoring_troubleshooting.md), [optimizer](performance/query_optimization.md) | Wait delta/query plan/Query Store/DMV/XEvents nối giả thuyết cạnh tranh; chưa có log runtime |
| I14 phiên bản | [Platform](platform/linux_containers.md), [2025](modern/sqlserver_2025.md), [roadmap này](roadmap.md) | Sửa scope metadata bị cụt, edition/CU/compat support matrix, image/JAR/digest; chưa pin lab/deployment |
| I15 tích hợp | [Data movement](integration/data_movement.md), [JDBC](integration/jdbc_java.md), [pipeline](../data_pipeline/roadmap.md) | CT/CDC/outbox, snapshot/retention/schema/types và retry; canonical giao thức xuyên hệ ở pipeline |
| I16 thực nghiệm/source | [Architecture](fundamentals/architecture.md), [transactions](fundamentals/transactions.md), [CDC](integration/data_movement.md) | Core engine đóng source: N/A cho audit symbol/call graph; thay bằng vendor contract + plan/DMV/CDC transition có pin build. Chưa có runtime output |

Thứ tự batch: tổng quan/architecture/transactions → index/T-SQL/optimizer → CDC/JDBC → lifecycle/diagnostics/platform → backup/HA/security/2025 → reconcile glossary/roadmap và review toàn bộ 17 file bởi một agent độc lập. Khi có lab phải lưu prediction trước, actual build/digest/config, output, sai lệch và cleanup; không dùng unit tests/build làm bằng chứng engine. Mục tiêu pipeline **p95 commit→query đúng ≤10 giây** được nghiệm thu riêng theo [hợp đồng pipeline](../data_pipeline/pipeline_contracts.md).

## Cấu trúc thư mục

Với hệ đang dùng SQL Server 2022 → CDC/Debezium → Kafka → Flink → ClickHouse JDBC/HTTP, đọc [lộ trình xuyên pipeline](../data_pipeline/roadmap.md) và [source capture/snapshot/recovery](../data_pipeline/sqlserver_debezium.md). Phạm vi này tách SQL Server CDC với PostgreSQL replication slot và với các tính năng riêng của SQL Server 2025.

```text
sqlserver/
├── roadmap.md                                   ← file này
├── glossary.md                                  ← thuật ngữ A–Z + mã lỗi thường gặp
├── sqlserver_knowledge.md                       ← tổng quan, learning path, bản đồ chủ đề
├── fundamentals/
│   ├── architecture.md                          ← SQLOS, buffer pool, log, tempdb, page/extent
│   ├── tsql_advanced.md                         ← CTE, window, APPLY, MERGE, JSON, temporal
│   ├── indexing.md                              ← clustered/nonclustered, columnstore, plan, statistics
│   └── transactions.md                          ← isolation, lock, deadlock, RCSI, Optimized Locking
├── performance/
│   ├── query_optimization.md                    ← parameter sniffing, Query Store, IQP, In-Memory OLTP
│   ├── monitoring_troubleshooting.md            ← DMV, XEvents, baseline, runbook, CHECKDB
│   └── partitioning.md                          ← partition function/scheme, sliding window, SWITCH
├── administration/
│   ├── backup_recovery.md                       ← RPO/RTO, backup types, PITR, piecemeal, DR drill
│   ├── ha_dr.md                                 ← Always On AG, FCI, log shipping, failover runbook
│   └── security.md                              ← auth, RBAC, RLS, DDM, TDE, Always Encrypted, audit
├── platform/
│   └── linux_containers.md                      ← Linux, mssql-conf, Docker, Kubernetes, Arc
├── integration/
│   ├── data_movement.md                         ← bulk load, Change Tracking, CDC, Debezium, Outbox
│   └── jdbc_java.md                             ← JDBC, HikariCP, Spring Boot, JPA/Hibernate
└── modern/
    └── sqlserver_2025.md                        ← json gốc, REGEXP_*, vector/AI, CES, OPPO
```

---

## Mục lục

### Fundamentals

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 1 | Architecture & Storage Engine – SQLOS scheduling, buffer pool, WAL & VLF, ADR, tempdb, page/extent, row format, compression, triage wait stats | [fundamentals/architecture.md](fundamentals/architecture.md) | ✅ 2022 / 2025 | Cơ bản |
| 2 | T-SQL Advanced – set-based thinking, CTE & recursive, window function (ROWS vs RANGE, gaps & islands), APPLY, MERGE an toàn, OUTPUT, error handling, dynamic SQL, temporal table, JSON, hàm mới theo version | [fundamentals/tsql_advanced.md](fundamentals/tsql_advanced.md) | ✅ 2022 / 2025 | Trung cấp |
| 3 | Indexing & Execution Plans – thiết kế từ query shape, ESR, clustered key, INCLUDE & Key Lookup, filtered index, columnstore, đọc plan, statistics, bảo trì & kiểm toán index | [fundamentals/indexing.md](fundamentals/indexing.md) | ✅ 2022 / 2025 | Trung cấp |
| 4 | Transactions, Locking & Isolation – ACID, lock mode & escalation, 6 isolation level, RCSI, blocking runbook, lost update & optimistic concurrency, deadlock, Optimized Locking | [fundamentals/transactions.md](fundamentals/transactions.md) | ✅ 2022 / 2025 | Trung cấp |

### Performance

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 5 | Query Optimization – plan cache & recompile, parameter sniffing (6 cách xử lý), Query Store & force plan, Query Store hints, IQP theo version, memory grant & song song hóa, In-Memory OLTP, anti-pattern | [performance/query_optimization.md](performance/query_optimization.md) | ✅ 2022 / 2025 | Nâng cao |
| 6 | Monitoring & Troubleshooting – bản đồ DMV, wait stats theo cửa sổ, Extended Events, baseline vào bảng, điều tra tại thời điểm, CHECKDB & corruption, Prometheus/Grafana, runbook "database chậm" | [performance/monitoring_troubleshooting.md](performance/monitoring_troubleshooting.md) | ✅ 2022 / 2025 | Nâng cao |
| 7 | Partitioning & bảng rất lớn – partition function/scheme, RANGE RIGHT, elimination, aligned index, sliding window & SWITCH, nén theo partition, incremental statistics, các cách không cần partition | [performance/partitioning.md](performance/partitioning.md) | ✅ 2022 / 2025 | Nâng cao |

### Administration

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 8 | Backup & Recovery – RPO/RTO, recovery model, full/diff/log/tail-log/filegroup, backup ra S3 & Azure, encryption & certificate, chuỗi restore, PITR, page & piecemeal restore, verify, DR drill | [administration/backup_recovery.md](administration/backup_recovery.md) | ✅ 2022 / 2025 | Nâng cao |
| 9 | High Availability & DR – Always On AG (sync/async, readable secondary, contained AG, distributed AG), FCI, log shipping với restore delay, failover runbook, bảo trì không downtime | [administration/ha_dr.md](administration/ha_dr.md) | ✅ 2022 / 2025 | Nâng cao |
| 10 | Security – authentication & orphaned user, RBAC & ownership chaining, TLS, Row-Level Security, Dynamic Data Masking, TDE & EKM, Always Encrypted, Ledger table, Audit, cứng hóa bề mặt tấn công | [administration/security.md](administration/security.md) | ✅ 2022 / 2025 | Nâng cao |

### Platform

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 11 | SQL Server trên Linux, Docker & Kubernetes – SQLPAL, mssql-conf, cứng hóa OS, Docker & compose & Testcontainers, StatefulSet, HA trong K8s, backup bằng CronJob, NetworkPolicy, Azure Arc | [platform/linux_containers.md](platform/linux_containers.md) | ✅ 2022 / 2025 | Trung cấp |

### Integration

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 12 | Data Movement, CDC & Integration – minimal logging & bulk load, Change Tracking vs CDC, Debezium → Kafka, Change Event Streaming, Outbox pattern, linked server & data virtualization, replication | [integration/data_movement.md](integration/data_movement.md) | ✅ 2022 / 2025 | Nâng cao |
| 13 | SQL Server từ Java – connection string & driver 12.x, kiểu dữ liệu & implicit conversion, PreparedStatement & TVP, fetch size, HikariCP, transaction & retry, JPA/Hibernate (SEQUENCE, N+1), Always Encrypted, quan sát hai phía | [integration/jdbc_java.md](integration/jdbc_java.md) | ✅ Boot 3.5 / 4.1 | Trung cấp |

### Modern

| # | Chủ đề | File | Trạng thái | Level |
|---|---|---|---|---|
| 14 | SQL Server 2025 – Optimized Locking (TID + LAQ), kiểu `json` gốc & JSON index, họ `REGEXP_*`, `vector`/DiskANN/`AI_GENERATE_EMBEDDINGS`, Change Event Streaming, Fabric mirroring, OPPO, tempdb resource governance, quy trình nâng cấp | [modern/sqlserver_2025.md](modern/sqlserver_2025.md) | ✅ 2025 (17.x) | Nâng cao |

---

## Learning path

```text
Cơ bản
  architecture → tsql_advanced → indexing

Trung cấp (làm việc thực tế)
  transactions → jdbc_java → linux_containers

Nâng cao (vận hành production)
  query_optimization → monitoring_troubleshooting → backup_recovery → security

Chuyên sâu / theo nhu cầu
  partitioning        (bảng rất lớn, vòng đời dữ liệu)
  ha_dr               (yêu cầu RPO/RTO chặt)
  data_movement       (tích hợp, event-driven)
  sqlserver_2025      (đánh giá nâng cấp)
```

### Lối đi theo vai

| Vai | Thứ tự đề xuất |
|---|---|
| **Java backend developer** | tsql_advanced → indexing → transactions → jdbc_java → query_optimization |
| **DevOps / SRE** | architecture → linux_containers → monitoring_troubleshooting → backup_recovery → ha_dr |
| **DBA** | toàn bộ, theo learning path trên |
| **Data engineer** | architecture → indexing → partitioning → data_movement → sqlserver_2025 |

---

## Key concepts → file

| Khái niệm | File |
|---|---|
| Buffer pool, WAL, VLF, tempdb, ADR, wait stats triage | [architecture.md](fundamentals/architecture.md) |
| CTE, window function, APPLY, MERGE, OUTPUT, temporal table, JSON | [tsql_advanced.md](fundamentals/tsql_advanced.md) |
| ESR, clustered key, INCLUDE, filtered index, columnstore, statistics, execution plan | [indexing.md](fundamentals/indexing.md) |
| Isolation level, RCSI, lock escalation, deadlock, ROWVERSION, Optimized Locking | [transactions.md](fundamentals/transactions.md) |
| Parameter sniffing, Query Store, force plan, IQP, memory grant, MAXDOP | [query_optimization.md](performance/query_optimization.md) |
| DMV, Extended Events, baseline, DBCC CHECKDB, alert, runbook | [monitoring_troubleshooting.md](performance/monitoring_troubleshooting.md) |
| Partition function/scheme, SWITCH, sliding window, incremental statistics | [partitioning.md](performance/partitioning.md) |
| RPO/RTO, recovery model, PITR, tail-log, piecemeal restore, DR drill | [backup_recovery.md](administration/backup_recovery.md) |
| Always On AG, readable secondary, FCI, log shipping, failover | [ha_dr.md](administration/ha_dr.md) |
| RBAC, RLS, DDM, TDE, Always Encrypted, Ledger, Audit, TLS | [security.md](administration/security.md) |
| mssql-conf, Docker, StatefulSet, Testcontainers, Azure Arc | [linux_containers.md](platform/linux_containers.md) |
| Bulk load, Change Tracking, CDC, Debezium, Outbox, data virtualization | [data_movement.md](integration/data_movement.md) |
| JDBC driver, HikariCP, JPA, N+1, SQLServerBulkCopy, retry | [jdbc_java.md](integration/jdbc_java.md) |
| Kiểu `json`, `REGEXP_*`, `vector`, CES, OPPO, nâng compat level | [sqlserver_2025.md](modern/sqlserver_2025.md) |

---

## Quick reference: version & compatibility level

| Version | Build | Compat level | Bổ sung đáng chú ý |
|---|---|---|---|
| SQL Server 2017 | 14.x | 140 | Linux, adaptive join, memory grant feedback (batch mode), Automatic Plan Correction |
| SQL Server 2019 | 15.x | 150 | ADR, batch mode on rowstore, scalar UDF inlining, resumable index create, in-memory tempdb metadata |
| SQL Server 2022 | 16.x | 160 | PSP optimization, CE/DOP feedback, Query Store hints, contained AG, Ledger table, backup ra S3-compatible, snapshot backup bằng T-SQL, `GREATEST`/`DATETRUNC`/`GENERATE_SERIES`/`WINDOW` |
| SQL Server 2025 | 17.x | 170 | Optimized Locking, kiểu `json` + JSON index, `REGEXP_*`, `vector` + DiskANN, external model, Change Event Streaming, Fabric mirroring, OPPO, tempdb resource governance |

> ⚠️ Bảng này là ảnh chụp tại **2026-07-30**. Luôn kiểm tra tài liệu chính thức và support policy trước khi chọn version cho production.

```sql
-- Đang chạy version nào
SELECT SERVERPROPERTY('ProductVersion')  AS Build,
       SERVERPROPERTY('ProductLevel')    AS ProductLevel,
       SERVERPROPERTY('Edition')         AS Edition,
       SERVERPROPERTY('EngineEdition')   AS EngineEdition;

-- Compat level và các thiết lập quan trọng của từng database
SELECT name, compatibility_level, recovery_model_desc,
       is_read_committed_snapshot_on,
       is_accelerated_database_recovery_on,
       is_query_store_on
FROM sys.databases WHERE database_id > 4;
```

---

## Chú thích trạng thái

- ✅ Đã có nội dung; trạng thái kiểm chứng xem `review_status` của từng bài.
- 🟡 Đã có nội dung nhưng cần rà soát/version hóa
- 🔄 Đang làm
- ⬜ Chưa làm

---

## Liên kết sang package khác

| Chủ đề liên quan | Package |
|---|---|
| Spring Boot data layer, testing, messaging | [springboot](../springboot/roadmap.md) |
| Debezium, Kafka Connect, event-driven architecture | [kafka](../kafka/roadmap.md) |
| Dashboard & alert cho metric SQL Server | [prometheus_grafana](../prometheus_grafana/roadmap.md) |
| Container, image, compose | [docker](../docker/roadmap.md) |
| StatefulSet, PV/PVC, NetworkPolicy | [kubernetes](../kubernetes/roadmap.md) |
| Cứng hóa OS, storage, systemd | [linux](../linux/roadmap.md) |
| Threat modeling, OWASP, DevSecOps | [security](../security/roadmap.md) |
| So sánh mô hình document vs quan hệ | [mongodb](../mongodb/roadmap.md) |
| Phân tích theo cột (OLAP) so với columnstore | [clickhouse](../clickhouse/roadmap.md) |

---

*Cập nhật lần cuối: 2026-12-03*

---

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [SQL Server Backup & Recovery](administration/backup_recovery.md)
- [SQL Server High Availability & Disaster Recovery](administration/ha_dr.md)
- [SQL Server Security](administration/security.md)
- [SQL Server Architecture & Storage Engine](fundamentals/architecture.md)
- [SQL Server Indexing & Execution Plans](fundamentals/indexing.md)
- [SQL Server Transactions, Locking & Isolation](fundamentals/transactions.md)
- [T-SQL Advanced](fundamentals/tsql_advanced.md)
- [SQL Server Glossary](glossary.md)
- [Data Movement, CDC & Integration](integration/data_movement.md)
- [SQL Server từ Java: JDBC, Spring Boot & JPA](integration/jdbc_java.md)
- [SQL Server 2025: JSON gốc, Regex, Vector/AI & Optimized Locking](modern/sqlserver_2025.md)
- [SQL Server Monitoring & Troubleshooting](performance/monitoring_troubleshooting.md)
- [Table Partitioning & Quản lý bảng rất lớn](performance/partitioning.md)
- [SQL Server Query Optimization](performance/query_optimization.md)
- [SQL Server trên Linux, Docker & Kubernetes](platform/linux_containers.md)
- [Tổng Hợp Kiến Thức SQL Server](sqlserver_knowledge.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
