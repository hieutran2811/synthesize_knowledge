---
title: "Tổng Hợp Kiến Thức SQL Server"
topic: sqlserver
level: mixed
review_status: in_review
content_updated: 2026-12-11
last_verified: null
version_scope: "SQL Server 2022 self-managed là profile người dùng; 2025 đối chiếu riêng; patch/edition/OS chưa xác nhận; T02 đang rà"
source_count: 8
---
# Tổng Hợp Kiến Thức SQL Server

> 📖 Tra cứu nhanh: [SQL Server Glossary](glossary.md) · Mục lục đầy đủ: [roadmap.md](roadmap.md)
>
> Phạm vi người dùng: **SQL Server 2022 (16.x)**; các mục **2025 (17.x)** thuộc profile khác. T02 đang rà đủ 17 tài liệu, chưa có runtime SQL Server hay review topic hoàn tất. Bản hiện tại đã sửa lớp tổng quan/durability/isolation; các bài được liên kết vẫn cần đọc xét và kiểm chứng trong T02.

---

## 1. SQL Server là gì, và nó phù hợp ở đâu

SQL Server là hệ quản trị cơ sở dữ liệu quan hệ của Microsoft, dùng T-SQL và giao thức kết nối TDS. Nó có bản chạy trên Windows và Linux/container nhưng danh sách tính năng/hỗ trợ không hoàn toàn giống nhau. Đối chiếu [edition và tính năng SQL Server 2022 trên Linux](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-editions-and-components-2022?view=sql-server-ver16) theo profile thực; không dùng một lab Developer để suy mọi capability có trong edition production.

Điểm mạnh thực tế khiến nó được chọn:

| Điểm mạnh | Chi tiết |
|---|---|
| Query planning và chẩn đoán | Query Store, IQP và execution plan hỗ trợ chọn/so sánh cách thực thi theo điều kiện tính năng |
| HA/DR đầy đủ trong một sản phẩm | Always On AG với readable secondary, FCI, log shipping |
| Bảo mật nhiều lớp có sẵn | TDE, Always Encrypted, RLS, DDM, Ledger, Audit |
| HTAP thực dụng | Rowstore + columnstore trên cùng bảng, batch mode |
| Hệ sinh thái enterprise | Tích hợp tốt với .NET/Java, AD/Entra ID, Azure |

Điểm cần cân nhắc: license theo core là chi phí đáng kể, và một số tính năng quan trọng chỉ có ở Enterprise Edition (nhưng ít hơn nhiều so với trước 2016 SP1 — partitioning, columnstore, In-Memory OLTP đã có ở Standard).

---

## 2. Kiến trúc ở mức bản đồ

```text
Client (JDBC / ODBC / ADO.NET / sqlcmd)
   │  TDS trên TCP 1433, bọc TLS
   ▼
SNI → SQLOS (cooperative scheduling: scheduler / worker / task)
   │
   ├── Relational Engine
   │      Parser → Algebrizer → Optimizer (cost-based) → Execution
   │      ↑ plan cache, statistics, Query Store
   │
   └── Storage Engine
          Access Methods → Buffer Manager → Transaction Manager → Lock Manager
                  │                                 │
                  ▼                                 ▼
        Data files (.mdf/.ndf)              Log file (.ldf)  ← WAL: durability ở đây
                  │
                  └── tempdb: sort, hash spill, #temp, version store
```

Ba câu chốt để nhớ toàn bộ sơ đồ này:

1. **Fully durable commit chờ log được flush; data page có thể được ghi sau.** WAL bảo vệ thứ tự log/data; delayed durability cho phép báo commit trước khi log được flush, đổi lại rủi ro mất phần chưa bền. Nguồn: [log architecture](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-log-architecture-and-management-guide?view=sql-server-ver16), [durability modes](https://learn.microsoft.com/en-us/sql/relational-databases/logs/control-transaction-durability?view=sql-server-ver16).
2. **Data/index pages có kích thước 8 KiB; không phải mọi IO/log record đều 8 KiB.** Một IO có thể phục vụ nhiều page; log file có cấu trúc khác data file. Nguồn: [pages/extents](https://learn.microsoft.com/en-us/sql/relational-databases/pages-and-extents-architecture-guide?view=sql-server-ver16).
3. **Plan dựa vào dữ liệu ước lượng và những access path khả dụng.** Estimate sai là một giả thuyết cần so với actual rows; còn phải xét index, grant/spill, concurrency và tài nguyên. Nguồn: [index architecture/design](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-index-design-guide?view=sql-server-ver16).

Chi tiết: [architecture.md](fundamentals/architecture.md).

---

## 3. Bản đồ 14 chủ đề

| Nhóm | Chủ đề | Trả lời câu hỏi |
|---|---|---|
| **Fundamentals** | [architecture](fundamentals/architecture.md) | Engine hoạt động thế nào? Nghẽn ở đâu? |
| | [tsql_advanced](fundamentals/tsql_advanced.md) | Viết SQL diễn đạt được bài toán mà không thành cursor? |
| | [indexing](fundamentals/indexing.md) | Index nào là đúng, và đọc plan thế nào? |
| | [transactions](fundamentals/transactions.md) | Nhiều người ghi cùng lúc thì đảm bảo gì? |
| **Performance** | [query_optimization](performance/query_optimization.md) | Vì sao query này chậm *lúc này*? |
| | [monitoring_troubleshooting](performance/monitoring_troubleshooting.md) | Bình thường là thế nào, và giờ khác ở đâu? |
| | [partitioning](performance/partitioning.md) | Quản lý bảng hàng tỉ row thế nào? |
| **Administration** | [backup_recovery](administration/backup_recovery.md) | Mất dữ liệu thì lấy lại được không, trong bao lâu? |
| | [ha_dr](administration/ha_dr.md) | Mất node/site thì hệ thống còn chạy không? |
| | [security](administration/security.md) | Ai thấy được gì, và có bằng chứng không? |
| **Platform** | [linux_containers](platform/linux_containers.md) | Chạy trên Linux/Docker/K8s thế nào? |
| **Integration** | [data_movement](integration/data_movement.md) | Dữ liệu vào/ra và phát sự kiện thế nào? |
| | [jdbc_java](integration/jdbc_java.md) | Từ Java/Spring Boot dùng cho đúng? |
| **Modern** | [sqlserver_2025](modern/sqlserver_2025.md) | Version mới đáng nâng cấp vì gì? |

---

## 4. Mười điều quan trọng nhất trong toàn bộ tài liệu

Nếu chỉ nhớ được mười điều, đây là mười điều có tác động lớn nhất trong thực tế:

1. **Chọn isolation theo invariant và interleaving của ứng dụng.** RCSI cung cấp snapshot theo statement cho READ COMMITTED, có thể giảm xung đột đọc/ghi dữ liệu nhưng không loại mọi lock hay writer contention; cần đo version retention và kiểm tra logic từng dựa vào blocking. Nguồn: [locking/row versioning](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16). → [transactions.md](fundamentals/transactions.md)
2. **Kiểm tra Query Store capture/retention và dữ liệu thực đang có.** Nó hỗ trợ so lịch sử query/plan/runtime, không thay mọi telemetry hoặc lưu mọi execution bất kể cấu hình. Nguồn: [Query Store](https://learn.microsoft.com/en-us/sql/relational-databases/performance/monitoring-performance-by-using-the-query-store?view=sql-server-ver16). → [query_optimization.md](performance/query_optimization.md)
3. **FULL recovery cần chiến lược log backup và theo dõi nguyên nhân giữ log.** Backup không tự giải quyết transaction dài, capture/replication bị kẹt hoặc storage không đủ. → [backup_recovery.md](administration/backup_recovery.md)
4. **Implicit conversion là một giả thuyết khi có index nhưng vẫn scan.** Kiểm tra kiểu parameter/cột, plan, cardinality và độ chọn lọc; không gán thứ hạng nguyên nhân khi chưa đo. → [jdbc_java.md](integration/jdbc_java.md)
5. **Thiết kế index từ query shape theo ESR**, không từ danh sách cột. → [indexing.md](fundamentals/indexing.md) mục 2
6. **Transaction phải ngắn và không bao trọn lời gọi bên ngoài.** Đây là nguyên nhân blocking phổ biến nhất. → [transactions.md](fundamentals/transactions.md) mục 2.2
7. **Retry theo trạng thái transaction và khả năng lặp an toàn của toàn công việc.** Phân biệt deadlock victim, lock timeout, update conflict và mất response sau commit; rollback/đối soát trước retry, tránh lặp tác dụng bên ngoài. → [transactions.md](fundamentals/transactions.md), [JDBC](integration/jdbc_java.md)
8. **Đo restore, không chỉ đo backup.** RTO công bố phải dựa trên thời gian restore đã đo. → [backup_recovery.md](administration/backup_recovery.md) mục 8
9. **Always On không thay thế backup.** Thao tác xóa sai có thể được sao chép; tốc độ và cut phục hồi phải đo theo cấu hình, không gán một độ trễ cố định. → [ha_dr.md](administration/ha_dr.md)
10. **Tuning theo tổng thời gian, không theo thời gian trung bình.** Query 5ms chạy 2000 lần/giây tốn nhiều hơn query 60s chạy một lần. → [query_optimization.md](performance/query_optimization.md) mục 10

---

## 5. Bảng tra sự cố → chủ đề

| Triệu chứng | Nghi phạm đầu tiên | Đọc |
|---|---|---|
| Query chậm dần theo thời gian | Statistics cũ, fragmentation, dữ liệu tăng vượt index | [indexing](fundamentals/indexing.md), [query_optimization](performance/query_optimization.md) |
| Cùng procedure, tham số này nhanh tham số kia chậm | Parameter sniffing | [query_optimization](performance/query_optimization.md) mục 3 |
| "Hôm qua chạy 2 giây, hôm nay 3 phút" | Plan hồi quy | [query_optimization](performance/query_optimization.md) mục 4 |
| Nhiều session `suspended` với `LCK_M_*` | Blocking | [transactions](fundamentals/transactions.md) mục 5, 12 |
| Deadlock lặp lại | Thứ tự truy cập object, thiếu index | [transactions](fundamentals/transactions.md) mục 7 |
| Transaction log tăng không dừng | Thiếu `BACKUP LOG`, transaction dài, CDC/replication dừng | [architecture](fundamentals/architecture.md) mục 7.2, [backup_recovery](administration/backup_recovery.md) |
| tempdb đầy | Version store do transaction đọc dài, hoặc hash/sort spill | [architecture](fundamentals/architecture.md) mục 8 |
| `ASYNC_NETWORK_IO` cao | Ứng dụng xử lý chậm hoặc fetch size sai | [jdbc_java](integration/jdbc_java.md) mục 5 |
| Kết nối reset ngẫu nhiên | `max-lifetime` của pool > timeout firewall | [jdbc_java](integration/jdbc_java.md) mục 6.2 |
| Rất nhiều query nhỏ giống nhau | Hibernate N+1 | [jdbc_java](integration/jdbc_java.md) mục 8.3 |
| Xóa dữ liệu cũ mất hàng giờ | Chưa partition | [partitioning](performance/partitioning.md) mục 8 |
| Pod SQL Server bị restart lúc tải cao | `MSSQL_MEMORY_LIMIT_MB` quá gần container limit | [linux_containers](platform/linux_containers.md) mục 4.2 |
| Restore thất bại trên server mới | Thiếu certificate TDE | [backup_recovery](administration/backup_recovery.md) mục 4.2 |
| Secondary AG tụt hậu hàng giờ | Query dài trên secondary chặn redo | [ha_dr](administration/ha_dr.md) mục 2.4 |
| Dữ liệu đích lệch dần so với nguồn | Version Change Tracking đã bị cleanup | [data_movement](integration/data_movement.md) mục 3 |

---

## 6. Checklist instance production

Bản tổng hợp; chi tiết từng mục ở file tương ứng.

```text
Cấu hình engine
□ max server memory đặt tường minh, chừa cho OS
□ MAXDOP/cost threshold dựa trên topology, workload và phép đo, không áp preset vô điều kiện
□ tempdb: nhiều file bằng nhau, pre-size, trên storage nhanh
□ Autogrowth theo MB tuyệt đối
□ Instant File Initialization bật

Độ bền
□ Recovery model đúng ý định; FULL thì CÓ job BACKUP LOG
□ PAGE_VERIFY CHECKSUM; backup WITH CHECKSUM
□ DBCC CHECKDB có lịch VÀ có alert khi lỗi
□ Certificate TDE/backup đã backup ra ngoài, mật khẩu trong Vault
□ DR drill hàng tháng (tự động) + hàng quý (có người)

Concurrency
□ Isolation đã chọn theo invariant/interleaving; RCSI được thử nếu phù hợp
□ Cân nhắc ADR nếu có transaction dài hoặc cần RTO ổn định
□ Ứng dụng phân loại lỗi, trạng thái transaction và unknown outcome trước retry

Quan sát
□ Query Store bật, SIZE_BASED_CLEANUP_MODE = AUTO
□ Baseline wait stats / file I/O thu định kỳ vào bảng
□ XEvents: deadlock + blocked process report ghi ra file
□ Alert: backup trễ, log reuse wait, transaction mở lâu, suspect_pages, failed login

Bảo mật
□ sa disabled; không ứng dụng nào chạy bằng sysadmin/db_owner
□ TLS bắt buộc, client verify certificate
□ TDE bật cho production
□ xp_cmdshell / OLE Automation / Ad Hoc Distributed Queries tắt
□ Audit sự kiện quyền hạn, log chuyển ra SIEM ngoài server

Ứng dụng (Java)
□ applicationName đặt tên service
□ sendStringParametersAsUnicode khớp schema
□ socketTimeout, queryTimeout, cancelQueryTimeout đặt tường minh
□ open-in-view = false; pool size dựa trên đo lường
□ Integration test dùng Testcontainers với image SQL Server thật
```

---

## 7. So sánh nhanh với engine khác

| | SQL Server | PostgreSQL | Oracle | MySQL (InnoDB) |
|---|---|---|---|---|
| MVCC mặc định | Không (locking); bật RCSI | Có | Có | Có |
| Undo/version ở đâu | tempdb, hoặc PVS (ADR) | Trong heap + vacuum | UNDO tablespace | Undo tablespace |
| Công cụ lịch sử plan | Query Store (rất mạnh) | `pg_stat_statements` + extension | AWR/ASH | Performance Schema |
| Columnstore tích hợp | Có | Extension | Có (In-Memory) | Không |
| HA tích hợp | Always On AG | Streaming replication + tooling ngoài | Data Guard/RAC | Group Replication |
| Mã hóa client-side | Always Encrypted | Extension | TDE + Data Redaction | Không tương đương |
| Chi phí license | Theo core, đáng kể | Miễn phí | Cao | Miễn phí / thương mại |

Khi port ứng dụng, phải kiểm tra isolation thực của từng database và transaction. Không suy chỉ bật RCSI sẽ giữ mọi semantics của engine nguồn hoặc loại mọi blocking. Bảng so sánh trên là định hướng đọc, chưa thay hồ sơ compatibility/edition của T02.

---

## 8. Ghi chú – phương pháp học

Thứ tự đề xuất và lối đi theo vai: xem [roadmap.md](roadmap.md) mục Learning path.

Ba nguyên tắc xuyên suốt toàn bộ tài liệu:

1. **Đo trước, sửa sau.** Ghi `logical reads`, `CPU time`, `elapsed time` trước và sau mỗi thay đổi. "Nhanh hơn" không phải một kết luận kiểm chứng được.
2. **Sửa một thứ mỗi lần.** Bật ba tính năng cùng lúc rồi thấy hiệu năng đổi thì không biết cái nào có tác dụng.
3. **Biện pháp tạm phải có ngày review.** Force plan, hint, `OPTION (RECOMPILE)` đều cần lý do, phép đo và điều kiện gỡ.

### Lần một thay đổi xuyên nguồn và CDC

Tenant7 có order42, amount100; transaction đổi amount thành120. **Dirty page** là data page trong RAM đã sửa và chưa ghi bản tương ứng xuống data file; **log record** mô tả thay đổi phục vụ recovery. Bản đồ ở mục2 là trách nhiệm, không là call graph đã debug.

```text
UPDATE → tìm/sửa row theo plan và concurrency contract
       → tạo log, dirty pages → commit theo durability mode → response
Transaction log → capture process CDC → change tables → consumer
```

CDC đọc thông tin từ transaction log và đưa vào change tables qua capture process; consumer đọc thay đổi trong khoảng LSN hợp lệ. **LSN** là vị trí trong log, không là timestamp chung của cả pipeline. Commit, change table xuất hiện, Debezium phát record và ClickHouse query đúng là các mốc riêng. Nguồn: [CDC data flow](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16).

Vì vậy pipeline SQL Server2022 → CDC/Debezium → Kafka → Flink → JDBC/HTTP8123 → ClickHouse cần đối soát từng frontier, order/replay/delete và query visibility. Mục tiêu p95 commit→query đúng ≤10 giây chưa được đo. Phần xuyên hệ thống ở [pipeline](../data_pipeline/roadmap.md); cơ chế capture tại [SQL Server/Debezium](../data_pipeline/sqlserver_debezium.md).

### Tự giảng, dự đoán và sửa mô hình

Đóng bài, giải thích UPDATE order42 từ amount100 thành120 qua page/log/commit/capture. Nếu nhầm bền vững với data file mới, quay lại mục2; nếu nhầm reader visibility với commit, đọc mục4 và bài transaction; nếu lấy commit làm CDC ACK, đọc luồng ngay trên.

Trước khi mở đối chiếu: fully durable commit đã trả thành công nhưng data page tương ứng chưa flush, crash lúc này có nhất thiết mất update không? Bác bỏ “RCSI làm mọi giao dịch hết blocking”. Biến thể: delayed durability bật, còn capture dừng lâu hơn validity window — hai rủi ro khác nhau ở tầng nào?

??? note "Đối chiếu sau khi tự làm"

    Fully durable commit dựa vào log đã flush theo contract, không đợi data page tương ứng. RCSI không loại writer conflicts hoặc mọi lock. Delayed durability thay điều kiện bền của commit; capture/retention thay khả năng xuất/đọc change history. Viết lại bằng lời của mình, rồi thêm trường hợp response commit bị mất: nêu hai outcome có thể và bằng chứng cần trước retry.

Core engine SQL Server không có source công khai để tự dựng call graph như ClickHouse. T02 dùng kiến trúc chính thức cùng plan/DMV/CDC transitions thực nghiệm; chưa có SQL Server runtime output trong đợt này. Không dùng source-reading của client hoặc build tài liệu thay bằng chứng engine và năng lực người học.

---

*Cập nhật lần cuối: 2026-12-11*
