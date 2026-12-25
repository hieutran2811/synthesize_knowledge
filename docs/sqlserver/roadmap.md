---
title: "Roadmap – SQL Server Knowledge"
topic: sqlserver
level: mixed
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed là profile chính; lab ghim mssql/server:2022-CU28-GDR1-ubuntu-22.04 (16.0.4335.5); bài 2025 kiểm trên 2025-CU11-ubuntu-22.04 (17.0.5065.9)"
source_count: 0
---

# Roadmap – SQL Server Knowledge

> Tra cứu nhanh: [Glossary](glossary.md) · Bắt đầu: [Tổng quan](sqlserver_knowledge.md)

## 1. Lộ trình này dành cho ai và dẫn tới đâu

**Dành cho:** người biết lập trình và SQL cơ bản, chưa vận hành SQL Server; đặc biệt lập trình viên Java và kỹ sư dữ liệu làm việc với hệ OLTP và luồng CDC.

**Học xong toàn bộ, bạn làm được:**

1. Giải thích một `UPDATE` đi qua page, lock, log và CDC thế nào, và "OK" bảo đảm điều gì.
2. Chẩn đoán "database chậm" bằng wait stats, plan và Query Store, sửa đúng một thứ, đo lại.
3. Thiết kế index, isolation, partition, backup, HA và quyền truy cập cho một hệ thật, nêu được cái giá của từng lựa chọn.
4. Biết những gì phải đo trên chính hệ của mình: bộ bài có nhiều chỗ số đo khác tài liệu chính thức.

Mọi bài theo cùng nhịp: điều đúng trước, phép tính tay, "Dễ nhầm", bảng trade-off, 5 câu Feynman có đáp án và chỉ dẫn đọc lại. Một phần các khẳng định được đo bằng lab; mục 5 liệt kê rõ phần nào đã đo, phần nào chưa.

<span id="learning-path"></span>

## 2. Đường học

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 0 | [Tổng quan](sqlserver_knowledge.md) | Commit đã "OK", page chưa xuống đĩa, máy sập: dữ liệu còn không? |
| 1 | [Architecture](fundamentals/architecture.md) | Seek trên bảng 100 triệu dòng đọc mấy page? `PAGEIOLATCH` khác `PAGELATCH` thế nào? |
| 2 | [Transactions](fundamentals/transactions.md) | RCSI chữa được lost update không? Lỗi 1222 có rollback transaction không? |
| 3 | [Indexing](fundamentals/indexing.md) | Vì sao filtered index không được dùng khi ứng dụng gửi tham số? |
| 4 | [T-SQL nâng cao](fundamentals/tsql_advanced.md) | Vì sao lũy kế theo ngày ra cùng một số cho mọi dòng trong ngày? |
| 5 | [Query optimization](performance/query_optimization.md) | Procedure "lúc nhanh lúc chậm": chuỗi sự kiện nào gây ra? |
| 6 | [Monitoring](performance/monitoring_troubleshooting.md) | Vì sao số trong `dm_os_wait_stats` phải lấy hiệu theo cửa sổ? |
| 7 | [JDBC](integration/jdbc_java.md) | Cùng câu SQL nhanh trong SSMS, chậm từ Java: nêu hai nguyên nhân |
| 8 | [Data movement/CDC](integration/data_movement.md) | CDC chiếm bao nhiêu trong ngân sách p95 10 giây? Lỗi 313 nghĩa là gì? |
| 9 | [Partitioning](performance/partitioning.md) | Bỏ một tháng dữ liệu không tốn log thế nào? |
| 10 | [Backup](administration/backup_recovery.md) | Database FULL mới tạo, chưa full backup: khôi phục tới thời điểm được không? |
| 11 | [HA/DR](administration/ha_dr.md) | Vì sao AG 3 replica không thay được backup? |
| 12 | [Security](administration/security.md) | RLS chỉ có FILTER thì hỏng ở đâu? DDM bị dò thế nào? |
| 13 | [Linux và container](platform/linux_containers.md) | Container 4 GB, engine được bao nhiêu bộ nhớ, vì sao? |
| 14 | [SQL Server 2025](modern/sqlserver_2025.md) | Bật Optimized Locking cần gì? Vector index đang ở trạng thái nào? |
| 15 | [Tình huống suy luận](sqlserver_reasoning_cases.md) | Với mỗi tình huống: ba giả thuyết, phép đo phân biệt, quyết định và điều kiện đổi |

Tra cứu suốt quá trình: [Glossary](glossary.md).

### Lối đi theo vai

| Vai | Thứ tự đề xuất |
|---|---|
| Java backend | 0 → 1 → 2 → 3 → 4 → 7 → 5 |
| DevOps / SRE | 0 → 1 → 13 → 6 → 10 → 11 |
| Kỹ sư dữ liệu (CDC → Kafka → ClickHouse) | 0 → 1 → 2 → 8 → 9 → 10, rồi [pipeline](../data_pipeline/roadmap.md) |
| DBA | Toàn bộ theo thứ tự |

Với hệ SQL Server 2022 → CDC/Debezium → Kafka → Flink → ClickHouse, đọc tiếp [lộ trình pipeline](../data_pipeline/roadmap.md) và [SQL Server → Debezium](../data_pipeline/sqlserver_debezium.md).

<span id="t02-ma-tran-trien-khai-i01i16"></span>

## 3. Ma trận I01–I16

Khung chung ở [learning framework](../learning_framework.md).

Trạng thái theo bốn mức của learning framework: **Thiếu**, **Một phần**, **Có bài + phép kiểm tra** (ghi phép kiểm tra đã chạy hay chưa), **Không áp dụng**.

| ID | Bài chính | Trạng thái | Phép kiểm tra / khoảng trống còn lại |
|---|---|---|---|
| I01 bài toán, ranh giới | [Tổng quan](sqlserver_knowledge.md), [2025](modern/sqlserver_2025.md) | Có bài + phép kiểm tra | Feynman và tình huống; chưa có lab so sánh với engine khác |
| I02 mô hình, kiểu | [T-SQL](fundamentals/tsql_advanced.md), [JDBC](integration/jdbc_java.md), [Glossary](glossary.md) | Có bài + phép kiểm tra | L6, L11 đã chạy; L17 đo kiểu tham số từ Java (mssql-jdbc); Hibernate chạy thật đo ở lab J12 của topic Java (2026-12-25) |
| I03 kiến trúc | [Architecture](fundamentals/architecture.md), [Linux](platform/linux_containers.md) | Có bài + phép kiểm tra | Engine đóng mã nguồn: tài liệu Microsoft + DMV; L0–L2 đã chạy |
| I04 biểu diễn | [Architecture](fundamentals/architecture.md), [Indexing](fundamentals/indexing.md) | Có bài + phép kiểm tra | L1, L3/L3b đã chạy; columnstore chưa có lab |
| I05 lần theo một yêu cầu | [Tổng quan §3](sqlserver_knowledge.md#3-lan-theo-mot-update-tu-au-toi-cuoi) | Có bài + phép kiểm tra | L12 đo chặng CDC; chưa đo từng chặng commit bằng XEvents |
| I06 thuật toán | [Query optimization](performance/query_optimization.md), [Indexing](fundamentals/indexing.md) | Một phần | L8 đã tách CE với tự cập nhật thống kê (r9); IQP/PSP/Query Store chưa có lab |
| I07 vòng đời | [Partitioning](performance/partitioning.md), [Data movement](integration/data_movement.md) | Có bài + phép kiểm tra | L7, L12, L13 đã chạy; Change Tracking quá hạn chưa tái hiện được |
| I08 concurrency | [Transactions](fundamentals/transactions.md) | Có bài + phép kiểm tra | L4b, L5, L10 đã chạy |
| I09 phân tán | [HA/DR](administration/ha_dr.md), [JDBC](integration/jdbc_java.md) | Một phần | Chưa có lab AG, FCI, log shipping |
| I10 tài nguyên | [Monitoring](performance/monitoring_troubleshooting.md), [Linux](platform/linux_containers.md) | Một phần | Bộ nhớ container đo (L0); memory grant, MAXDOP chưa có lab |
| I11 recovery | [Backup](administration/backup_recovery.md), [Architecture §11](fundamentals/architecture.md#11-sap-may-o-tung-chang-thi-sao) | Có bài + phép kiểm tra | L14 đã chạy; page/piecemeal restore và crash recovery thật chưa chạy |
| I12 bảo mật | [Security](administration/security.md) | Có bài + phép kiểm tra | L15 đã chạy; DENY mức bảng với GRANT mức cột đã đo (r10); TDE, Always Encrypted, Ledger, Audit chưa chạy |
| I13 quan sát | [Monitoring](performance/monitoring_troubleshooting.md), [Tình huống](sqlserver_reasoning_cases.md) | Một phần | Có tình huống suy luận; XEvents, baseline, Query Store chưa có lab |
| I14 phiên bản | [Linux](platform/linux_containers.md), [2025](modern/sqlserver_2025.md) | Có bài + phép kiểm tra | Image và build ghim; L16 chạy trên 2025 CU11 |
| I15 tích hợp | [Data movement](integration/data_movement.md), [Tình huống C](sqlserver_reasoning_cases.md#tinh-huong-c-bao-cao-o-he-ich-lech-so-voi-sql-server) | Có bài + phép kiểm tra | L12 đã chạy; Debezium chưa chạy trong topic này ([pipeline](../data_pipeline/roadmap.md)) |
| I16 thực nghiệm | Mục 5 | Có bài + phép kiểm tra | Engine đóng mã nguồn: thay đọc source bằng lab ghim build |

<span id="key-concepts-file"></span>
<span id="cau-truc-thu-muc"></span>
<span id="muc-luc"></span>
<span id="fundamentals"></span>
<span id="performance"></span>
<span id="administration"></span>
<span id="platform"></span>
<span id="integration"></span>
<span id="modern"></span>

## 4. Bản đồ khái niệm và phiên bản

| Khái niệm | Bài |
|---|---|
| Page, B-tree, buffer pool, WAL, VLF, tempdb, ADR, wait stats | [Architecture](fundamentals/architecture.md) |
| Lock, isolation, RCSI, escalation, deadlock, retry, version store | [Transactions](fundamentals/transactions.md) |
| ESR, clustered key, INCLUDE, filtered index, columnstore, thống kê, plan | [Indexing](fundamentals/indexing.md) |
| Set-based, window, APPLY, MERGE, OUTPUT, xử lý lỗi, temporal, JSON | [T-SQL](fundamentals/tsql_advanced.md) |
| Parameter sniffing, Query Store, IQP, memory grant, MAXDOP | [Query optimization](performance/query_optimization.md) |
| DMV, Extended Events, baseline, CHECKDB, runbook | [Monitoring](performance/monitoring_troubleshooting.md) |
| Partition, loại partition, SWITCH, TRUNCATE partition | [Partitioning](performance/partitioning.md) |
| RPO/RTO, recovery model, PITR, COPY_ONLY, piecemeal | [Backup](administration/backup_recovery.md) |
| AG, hai hàng đợi, readable secondary, FCI, log shipping | [HA/DR](administration/ha_dr.md) |
| Quyền, RLS, DDM, TDE, Always Encrypted, Ledger, Audit | [Security](administration/security.md) |
| mssql-conf, Docker, Kubernetes, bộ nhớ container | [Linux và container](platform/linux_containers.md) |
| Bulk load, Change Tracking, CDC, Debezium, Outbox | [Data movement](integration/data_movement.md) |
| Driver, kiểu tham số, pool, retry, Hibernate | [JDBC](integration/jdbc_java.md) |
| Optimized Locking, `json`, regex, vector, nâng compat | [SQL Server 2025](modern/sqlserver_2025.md) |

<span id="quick-reference-version-compatibility-level"></span>

### Phiên bản và compat level

| Phiên bản | Build | Compat | Bổ sung đáng chú ý |
|---|---|---|---|
| 2017 | 14.x | 140 | Linux, adaptive join, memory grant feedback (batch mode) |
| 2019 | 15.x | 150 | ADR, batch mode on rowstore, scalar UDF inlining, UTF-8 collation |
| 2022 | 16.x | 160 | PSP, CE/DOP feedback, Query Store hints, IFI cho log ≤ 64 MB, contained AG, Ledger, backup S3, `GENERATE_SERIES`/`DATETRUNC`/`WINDOW` |
| 2025 | 17.x | 170 | Optimized Locking (cần ADR), kiểu `json` + JSON index, `REGEXP_*`, `\|\|`, `vector`; **preview**: vector index DiskANN, Change Event Streaming |

Bản đang dùng: `SELECT SERVERPROPERTY('ProductVersion'), SERVERPROPERTY('ProductUpdateLevel'), SERVERPROPERTY('Edition');`

## 5. Lab và số đo

Runner: [`labs/run_lab.py`](labs/run_lab.py). Mỗi lần chạy dùng một container mới, không mở cổng, mật khẩu `sa` ngẫu nhiên chỉ nằm trong môi trường của container; kết quả lưu ở `artifacts/runs/t02-lab-2026-12-24-r*`. Từ r9, runner ghi lỗi SQL của từng thí nghiệm (`sql_errors`), từ chối chạy khi ổ còn dưới 10 GB, và xóa container khi xong (trừ khi `--keep`). r9 chạy lại L3, L8, L15 sau review; r10 chạy lại riêng L15 với case DENY/GRANT đã tách đúng. Sau lần kiểm lại thứ nhất: runner tách lỗi SQL mong đợi khỏi lỗi bất thường (`sql_errors_unexpected`), ghi `checks` (True = đúng điều bài viết), gom bộ đọc plan thành hàm có unit test, xóa container cả khi bị ngắt lúc chờ server, và kiểm dung lượng cả ổ chứa Docker (`--docker-data`). r11 chạy lại L3, L6–L9, L15, L17; r12 chạy lại L9 sau khi sửa bộ dò filtered index: `checks` của L9 trong r11 (`parameter_does_not = false`) **sai do lỗi bộ dò** (nó tính cả danh sách `UnmatchedIndexes`), số đọc của r11 vẫn đúng; lần chạy r12 đầu tiên dùng bộ dò quá chặt, báo sai, đã bị xóa rồi chạy lại cùng tên. Đây là lỗi quy trình đã được reviewer ghi nhận; từ nay lần chạy hỏng được giữ lại với tên riêng (ví dụ `r12-invalid`), không ghi đè; r13 chạy L16 trên 2025 có thêm ca "chung batch"; r14 và r15 chạy L17 có thêm ca ghi rồi đọc lại chuỗi tiếng Việt (r15 là bản cuối, tên check đã chuẩn hóa).

| Nhóm | Thí nghiệm | Bài dùng |
|---|---|---|
| Lưu trữ | L1 B-tree và seek/scan · L2 default database mới · L3/L3b VLF | Architecture, Tổng quan |
| Concurrency | L4/L4b lock escalation · L5 RCSI hai session · L10 deadlock | Transactions |
| Plan | L6 chuyển kiểu theo collation · L8 CE với khóa tăng dần · L9 filtered index | Indexing, JDBC |
| Java | L17 kiểu tham số chuỗi từ mssql-jdbc 12.10.2 (Java 21), ghi rồi đọc lại chuỗi tiếng Việt vào cột `NVARCHAR` | JDBC, Tình huống A |
| Vòng đời | L7 loại partition, TRUNCATE partition · L12 CDC · L13 Change Tracking | Partitioning, Data movement |
| T-SQL | L11 frame, temporal, `\|\|`, `GENERATE_SERIES`, `NOT IN` | T-SQL |
| Vận hành | L14 backup/PITR · L15 RLS/DDM/DENY | Backup, Security |
| 2025 | L16 trên image 2025-CU11 | SQL Server 2025 |

**Số đo khác tài liệu chính thức** (trên 2022 CU28): grow log 64 MB tạo 4 VLF (tài liệu: 1), ghi ở [Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung). Điểm escalate quanh 6.250 lock thì **khớp** tài liệu (kiểm mỗi 1.250 lock, tối thiểu 5.000).

<span id="chu-thich-trang-thai"></span>

### Chưa chạy

Các phần dưới đây có trong bài nhưng **chưa có phép đo**; bài ghi chúng theo tài liệu Microsoft hoặc là kinh nghiệm.

| Hạng mục | Bài | Lý do |
|---|---|---|
| Always On AG, FCI, log shipping, failover | HA/DR | Cần nhiều node, certificate, endpoint |
| Query Store, PSP, IQP (feedback), force plan, Query Store hints, OPPO | Query optimization, 2025 | Cần workload lặp và thời gian quan sát |
| Extended Events, baseline, runbook | Monitoring | Chưa dựng phiên XEvents trong lab |
| Memory grant, spill, MAXDOP | Query optimization | Chưa có lab tải song song |
| Columnstore, batch mode (kể cả plan của L11) | Indexing, T-SQL | Chưa chụp plan |
| TDE, Always Encrypted, Ledger, Audit | Security | Cần certificate, key store và đích audit |
| Piecemeal restore, page restore, backup S3 | Backup | Cần nhiều filegroup / object storage |
| Change Event Streaming, gọi mô hình AI/REST, giới hạn tempdb theo workload | Data movement, 2025 | Cần dịch vụ Azure hoặc endpoint thật |
| Manifest Kubernetes | Linux và container | Chưa có cluster |
| Hibernate thật (entity, `@Nationalized`, batch, N+1) | JDBC | **Đã chạy** 2026-12-25 trong lab J12 của topic Java (`docs/java/labs/run_db_lab.py`, run `t11-dblab-2026-12-25-r3`): xác nhận `@JdbcTypeCode(VARCHAR)` vẫn gửi `nvarchar(4000)`, `@Nationalized` giữ tiếng Việt khi `sendStringParametersAsUnicode=false`, cột không đánh dấu mất ký tự |
| Change Tracking với version quá hạn | Data movement | Không tái hiện được trong thời gian lab |

## 6. Hồ sơ nghiệm thu

**2026-12-24:** viết lại toàn bộ 15 bài nội dung, glossary và roadmap theo văn phong đã duyệt ở ClickHouse; 408 anchor cũ được giữ (`artifacts/worklogs/T02_sqlserver/legacy_anchors.json`). Khẳng định và số đo của từng đợt ở `artifacts/worklogs/T02_sqlserver/batch{1,2,3,4}_rewrite_claims.json`. Gate đã chạy: `mkdocs build --strict` (kiểm cả anchor), unit test, kiểm mọi link Microsoft Learn trả 200. `Test-Docs.ps1` chưa chạy được vì máy chưa có PowerShell 7.

**Review độc lập r1 (2026-12-24):** `changes_requested` với 4 finding P1 (DENY/GRANT theo cột, diễn giải L8, thiếu tình huống suy luận và bước Feynman, khẳng định edition/version không nguồn) và 12 P2; báo cáo ở `artifacts/reviews/T02_sqlserver/2026-12-24-r1/review.json`. **Kiểm lại lần 1:** F01–F05, F07–F16 đã sửa, F06 sửa một phần, thêm 2 finding P2 (N01: rebuild `ONLINE` không chữa log đầy; N02: `@JdbcTypeCode(VARCHAR)` không đổi kiểu tham số) và 4 P3; kết luận `changes_requested`. Đã sửa cả và đo N02 bằng lab L17. **Kiểm lại lần 2:** `accepted_docs`; reviewer tự chạy lại L9, L17 và ra đúng số; 5 gợi ý P3 đã sửa. Còn `runtime_pending`: Debezium khi offset hết hạn, AG/FCI/log shipping, `Test-Docs.ps1 -Strict` (cần PowerShell 7). Mọi file giữ `review_status: in_review` cho tới khi các phần runtime xong.

**Khóa học tương tác (2026-12-25):** `interactive/sqlserver/` gồm 8 chương dạng sơ đồ từng bước, dựng từ chính các bài và số đo lab ở trên; tài liệu trong khóa học được build từ các file Markdown này bằng `interactive/engine/build_docs.py sqlserver`. Cùng đợt này, glossary được bổ sung link tới mục giải thích cho 45 thuật ngữ còn thiếu (trước đó chỉ 52/97 thuật ngữ có link); đây là thay đổi sau lần `accepted_docs` và nằm trong phạm vi review của khóa học. Review độc lập r2 (`artifacts/reviews/T02_sqlserver/2026-12-25-r2/`): `changes_requested` với 1 P1 (chương 8 ghi "số đo bác bỏ" `@JdbcTypeCode` trong khi chưa chạy Hibernate thật), 5 P2 (số tầng B-tree, điều kiện 4 VLF, khôi phục khi không có log backup, một ca L17 đã đo bị ghi là suy ra, một khẳng định chưa có nguồn) và 1 P3 về test. Kiểm lại lần 1: nội dung đã sửa đúng, nhưng bản tài liệu đóng gói trong khóa học chưa được build lại sau lần sửa roadmap cuối (1 test hỏng); kết luận `changes_requested`. Kiểm lại lần 2: `accepted_docs`, không còn finding. Khóa học giữ nguyên các mục `runtime_pending` của topic.

<span id="lien-ket-sang-package-khac"></span>

### Liên kết sang chủ đề khác

| Chủ đề | Package |
|---|---|
| CDC → Kafka → Flink → ClickHouse | [data_pipeline](../data_pipeline/roadmap.md), [kafka](../kafka/roadmap.md), [clickhouse](../clickhouse/roadmap.md) |
| Spring Boot, JPA, testing | [springboot](../springboot/roadmap.md) |
| Dashboard và cảnh báo | [prometheus_grafana](../prometheus_grafana/roadmap.md) |
| Container, Kubernetes, Linux | [docker](../docker/roadmap.md), [kubernetes](../kubernetes/roadmap.md), [linux](../linux/roadmap.md) |
| Bảo mật nói chung | [security](../security/roadmap.md) |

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
