---
title: "Tổng Hợp Kiến Thức SQL Server"
topic: sqlserver
level: beginner
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed, disk-based rowstore; lab ghim image mssql/server:2022-CU28-GDR1-ubuntu-22.04; 2025 (17.x) chỉ ở mục ghi rõ; Azure SQL có default khác (ví dụ RCSI bật sẵn)"
source_count: 4
---

# Tổng Hợp Kiến Thức SQL Server

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Học tiếp: [Architecture](fundamentals/architecture.md), rồi [Transactions](fundamentals/transactions.md).

**Bài này dành cho ai:** người biết lập trình và SQL cơ bản (`SELECT`, `INSERT`, `UPDATE`, `JOIN`), chưa từng vận hành SQL Server.

**Học xong bạn làm được:**

1. Giải thích bằng lời của mình một `UPDATE` đi qua những chặng nào trước khi client nhận "OK", và "OK" đó bảo đảm điều gì.
2. Nói được bốn ý tưởng nền của SQL Server, và cái giá của từng ý tưởng.
3. Nhìn một triệu chứng (log phình, query chậm, session bị chặn) và biết đọc bài nào trước.

Bài chịu trách nhiệm I01 và một phần I05 (lần theo một UPDATE) trong [ma trận roadmap](roadmap.md). Mọi default trong bài là của **SQL Server 2022 (16.x)** và được liên kết tới trang Microsoft Learn bản 2022 (`view=sql-server-ver16`). SQL Server không công khai mã nguồn engine, nên nguồn chính là tài liệu kiến trúc của Microsoft cộng với những gì quan sát được qua DMV trên lab.

<span id="1-sql-server-la-gi-va-no-phu-hop-o-au"></span>

## 1. SQL Server giải bài toán gì?

SQL Server là hệ quản trị cơ sở dữ liệu quan hệ (RDBMS) của Microsoft. Ứng dụng nói chuyện với nó bằng T-SQL qua giao thức TDS (cổng mặc định 1433). Bài toán gốc của nó là **OLTP**: rất nhiều transaction nhỏ, mỗi transaction đọc hoặc sửa vài dòng, và mỗi lần trả "OK" phải đúng.

Hình dung bảng đơn hàng của một hệ thống kế toán:

| Cột | Kiểu | Kích thước |
|---|---|---|
| `OrderID` | `BIGINT` | 8 byte |
| `TenantID` | `INT` | 4 byte |
| `Amount` | `DECIMAL(18,2)` | 9 byte |
| `Status` | `VARCHAR(20)` | tới 22 byte |
| `UpdatedAt` | `DATETIME2(3)` | 7 byte |

Ba yêu cầu xảy ra cùng lúc:

- Hàng trăm người dùng sửa đơn hàng mỗi giây.
- Báo cáo cuối ngày đọc hàng triệu dòng.
- Máy mất điện bất cứ lúc nào, nhưng đơn hàng nào đã báo "OK" thì không được mất.

**Phép tính bằng tay:** mỗi dòng khoảng 50 byte, một page dữ liệu là 8 KiB. Một page chứa được khoảng **150 dòng** (8.060 byte dữ liệu ÷ khoảng 50 byte, trừ phần quản lý mỗi dòng). Bảng 100 triệu đơn hàng cần khoảng 670.000 page, tức khoảng **5 GB**. Nếu máy có 16 GB RAM thì bảng nằm gọn trong bộ nhớ. Nếu bảng to 200 GB thì không, và câu hỏi "page nào đang ở RAM" quyết định tốc độ.

<span id="2-kien-truc-o-muc-ban-o"></span>

## 2. Bốn ý tưởng nền, và cái giá của từng ý tưởng

| Ý tưởng | Nó làm gì | Cái giá |
|---|---|---|
| **Page 8 KiB và buffer pool** | Dữ liệu nằm trên đĩa theo page 8 KiB. Page cần dùng được nạp vào RAM (buffer pool) và giữ lại cho lần sau. | Dữ liệu lớn hơn RAM thì phải đọc đĩa. Mọi dòng, kể cả dòng bạn không cần, đi cùng page của nó. |
| **Ghi log trước (WAL)** | Mỗi thay đổi được ghi thành log record vào file log trước. Commit chỉ cần log đã xuống đĩa, page dữ liệu ghi sau. | Mỗi commit bền vững phải chờ một lần ghi log. File log là nút cổ chai khi commit dày. |
| **Lock (và tùy chọn row version)** | Session ghi giữ lock để người khác không thấy hoặc không đè thay đổi nửa vời. | Session phải chờ nhau (blocking), có thể vòng chờ nhau (deadlock). Row version thì tốn chỗ lưu. |
| **Optimizer theo chi phí, plan được cache** | Mỗi câu SQL được biên dịch thành một plan dựa trên thống kê dữ liệu; plan được giữ lại để dùng lại. | Thống kê sai thì plan sai. Plan tốt cho tham số này có thể tệ cho tham số khác (parameter sniffing). |

Sơ đồ trách nhiệm:

```text
Client (JDBC / ODBC / ADO.NET / sqlcmd)
   │  TDS trên TCP 1433, có thể bọc TLS
   ▼
SQLOS: lập lịch công việc (scheduler, worker, task) và cấp bộ nhớ
   │
   ├── Relational Engine: "làm gì"
   │      Parse → Algebrize → Optimize (dùng thống kê) → Execute
   │      plan cache, Query Store
   │
   └── Storage Engine: "dữ liệu đúng và bền"
          Access Methods → Buffer Manager → Lock Manager → Log Manager
                 │                                          │
                 ▼                                          ▼
        Data file (.mdf/.ndf), page 8 KiB           Log file (.ldf), ghi tuần tự
                 │
                 └── tempdb: bảng tạm, sort/hash tràn ra đĩa, version store
```

Đây là bản đồ trách nhiệm, không phải chuỗi gọi hàm thật. Mã nguồn engine không công khai.

**Dễ nhầm:**

- Commit thành công **không** có nghĩa page dữ liệu đã nằm trên đĩa. Nó có nghĩa log đã nằm trên đĩa. Page được checkpoint hoặc lazy writer ghi sau.
- `READ COMMITTED` mặc định của SQL Server 2022 (bản cài trên máy) **dùng lock** để đọc, không dùng row version. Azure SQL Database thì bật RCSI sẵn. Hai môi trường này cư xử khác nhau với cùng một đoạn code.

## 3. Lần theo một UPDATE từ đầu tới cuối

Đơn hàng 42 đang có `Amount = 100`. Ứng dụng gửi:

```sql
UPDATE Sales.Orders SET Amount = 120 WHERE OrderID = 42;
```

| Bước | Chuyện gì xảy ra | Nếu máy sập ngay sau bước này |
|---|---|---|
| 1 | Câu SQL tới qua TDS. Engine tìm plan trong plan cache; nếu chưa có thì biên dịch. | Không có gì thay đổi. |
| 2 | Plan đi xuống clustered index theo `OrderID`: khoảng 3–4 page từ gốc tới lá. Page nào chưa ở RAM thì đọc từ đĩa. | Không có gì thay đổi. |
| 3 | Lấy lock: U rồi X trên key 42; intent lock (IX) trên page và bảng. | Không có gì thay đổi. |
| 4 | Sửa dòng **trong RAM**. Page thành "dirty". Một log record ("dòng 42: 100 → 120") được ghi vào log buffer trong RAM. | Mất, đúng như mong đợi vì chưa commit. |
| 5 | Commit. Với chế độ mặc định (fully durable), engine **chờ log buffer được ghi xuống file log**. | Sau khi khởi động lại, recovery đọc log và làm lại (redo) thay đổi. Dữ liệu là 120. |
| 6 | Trả "OK" cho client. Nhả lock. | Như bước 5. |
| 7 | Một lúc sau, checkpoint ghi page dirty xuống data file. | Như bước 5, chỉ là recovery có ít việc hơn. |
| 8 | Nếu database bật CDC, capture job đọc log record và ghi vào change table. | Change table có thể chưa có dòng này; capture tiếp tục từ log sau khi khởi động. |

Từ bảng này rút ra ba điều:

- Độ bền của "OK" nằm ở **file log**, không nằm ở data file.
- Commit nhanh hay chậm phụ thuộc vào **độ trễ ghi log**. Wait type `WRITELOG` đo đúng chỗ này.
- CDC, log backup, Always On và replication đều đọc cùng một file log. Nếu một trong số chúng đứng lại, log không được tái dùng và phình ra (xem `log_reuse_wait_desc` ở [Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung)).

<span id="lan-mot-thay-oi-xuyen-nguon-va-cdc"></span>

**Phép tính bằng tay về commit.** Giả sử mỗi lần ghi log xuống SSD mất 0,5 ms (con số giả định để minh họa, máy thật phải đo). Một session commit tuần tự thì tối đa khoảng 2.000 commit mỗi giây. Nhiều session commit cùng lúc thì engine gom log của chúng vào chung một lần ghi (group commit), nên tổng số commit mỗi giây cao hơn nhiều. Vì thế "gộp nhiều INSERT vào một transaction" giảm số lần chờ log, đổi lại transaction dài hơn và giữ lock lâu hơn.

**Delayed durability** là ngoại lệ có chủ đích. Commit trả "OK" trước khi log xuống đĩa; log buffer được ghi khi đầy hoặc khi có sự kiện flush. Đổi lại, sập máy có thể mất những commit đã báo "OK". Nguồn: [Control transaction durability](https://learn.microsoft.com/en-us/sql/relational-databases/logs/control-transaction-durability?view=sql-server-ver16).

Từ CDC trở đi là một chuỗi mốc khác hẳn: commit, change table có dòng, Debezium đọc được, và hệ đích query thấy dữ liệu đúng. **LSN** (Log Sequence Number) là vị trí trong file log, không phải đồng hồ chung của cả pipeline. Phần này đi tiếp ở [SQL Server/Debezium](../data_pipeline/sqlserver_debezium.md). Nguồn: [About CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16).

## 4. Khi nào nên và không nên chọn SQL Server

| Nhu cầu | Hợp? | Lý do theo cơ chế |
|---|---|---|
| OLTP: nhiều transaction nhỏ, cần ràng buộc và ACID | Rất hợp | Đúng bài toán gốc: B-tree index, lock theo dòng, log bền |
| Hệ sinh thái Microsoft, Windows/AD, .NET; cần HA có sẵn (Always On) | Hợp | Tích hợp sẵn; HA/DR nằm trong một sản phẩm |
| Báo cáo trên chính dữ liệu OLTP, quy mô vừa | Được | Columnstore index và batch mode giúp nhiều; nhưng báo cáo nặng tranh tài nguyên với OLTP |
| Phân tích hàng tỷ dòng, nhiều người xem dashboard cùng lúc | Thường kém hơn | Hệ cột chuyên dụng (ClickHouse) nén và quét tốt hơn; xem [ClickHouse Fundamentals](../clickhouse/clickhouse_fundamentals.md) |
| Ngân sách license thấp, không cần tính năng riêng của Microsoft | Cân nhắc | License theo core là chi phí lớn; PostgreSQL miễn phí |
| Hàng đợi tin nhắn tốc độ cao, cache | Không phải việc chính | Dùng được (mẫu `READPAST`), nhưng Kafka/RabbitMQ/Redis làm việc này rẻ hơn |

<span id="3-ban-o-14-chu-e"></span>

## 5. Bản đồ 14 chủ đề

| Nhóm | Chủ đề | Trả lời câu hỏi |
|---|---|---|
| **Fundamentals** | [architecture](fundamentals/architecture.md) | Page, buffer pool, log và tempdb hoạt động thế nào? |
| | [transactions](fundamentals/transactions.md) | Nhiều người đọc ghi cùng lúc thì bảo đảm được gì? |
| | [indexing](fundamentals/indexing.md) | Index nào đúng cho query nào, đọc plan thế nào? |
| | [tsql_advanced](fundamentals/tsql_advanced.md) | Viết SQL diễn đạt bài toán mà không thành vòng lặp từng dòng? |
| **Performance** | [query_optimization](performance/query_optimization.md) | Vì sao query này chậm *lúc này*? |
| | [monitoring_troubleshooting](performance/monitoring_troubleshooting.md) | Bình thường là thế nào, giờ khác ở đâu? |
| | [partitioning](performance/partitioning.md) | Quản lý bảng hàng tỷ dòng thế nào? |
| **Administration** | [backup_recovery](administration/backup_recovery.md) | Mất dữ liệu thì lấy lại được không, trong bao lâu? |
| | [ha_dr](administration/ha_dr.md) | Mất máy hoặc mất site thì còn chạy không? |
| | [security](administration/security.md) | Ai thấy được gì, có bằng chứng không? |
| **Platform** | [linux_containers](platform/linux_containers.md) | Chạy trên Linux, Docker, Kubernetes thế nào? |
| **Integration** | [data_movement](integration/data_movement.md) | Dữ liệu vào ra và phát sự kiện (CDC) thế nào? |
| | [jdbc_java](integration/jdbc_java.md) | Gọi từ Java/Spring cho đúng thế nào? |
| **Modern** | [sqlserver_2025](modern/sqlserver_2025.md) | Bản 2025 đổi gì, có đáng nâng cấp? |

<span id="4-muoi-ieu-quan-trong-nhat-trong-toan-bo-tai-lieu"></span>

## 6. Mười điều quan trọng nhất

1. **"OK" bền vững nằm ở file log.** Fully durable commit chờ log xuống đĩa; data page ghi sau. → [Architecture §7](fundamentals/architecture.md#7-transaction-log-noi-quyet-inh-o-ben)
2. **Transaction ngắn.** Transaction đang mở giữ lock, giữ log không cho tái dùng, và giữ row version không cho dọn. Đừng gọi HTTP bên trong transaction. → [Transactions §2.2](fundamentals/transactions.md#22-transaction-ngan-va-vi-sao)
3. **RCSI chỉ đổi cách đọc.** Nó bỏ chuyện người đọc chờ người ghi, nhưng người ghi vẫn khóa nhau, và lost update vẫn xảy ra. → [Transactions §4.3](fundamentals/transactions.md#43-rcsi-oc-ban-a-commit-thay-vi-cho-lock)
4. **FULL recovery thì phải có lịch `BACKUP LOG`.** Không có thì log tăng tới khi hết đĩa. → [Architecture §7.3](fundamentals/architecture.md#73-recovery-model-quyet-inh-khi-nao-log-uoc-don)
5. **Index thiết kế từ hình dạng query**, không từ danh sách cột. → [Indexing](fundamentals/indexing.md)
6. **Kiểu tham số phải khớp kiểu cột.** Java gửi chuỗi dạng `NVARCHAR` so với cột `VARCHAR` có thể làm mất index seek. → [JDBC](integration/jdbc_java.md)
7. **Retry theo trạng thái transaction.** Deadlock victim, lock timeout và update conflict đều đã rollback; mất response sau commit thì chưa biết kết quả, phải đối soát trước khi gửi lại. → [Transactions §7.4](fundamentals/transactions.md#74-retry-chi-an-toan-khi-ca-on-vi-cong-viec-lap-lai-uoc)
8. **Đo thời gian restore, không chỉ đo backup.** RTO công bố phải dựa trên lần restore đã đo. → [Backup](administration/backup_recovery.md)
9. **Always On không thay thế backup.** Lệnh xóa nhầm cũng được sao chép sang replica. → [HA/DR](administration/ha_dr.md)
10. **Tuning theo tổng thời gian.** Query 5 ms chạy 2.000 lần mỗi giây tốn nhiều hơn query 60 giây chạy một lần. → [Query optimization](performance/query_optimization.md)

<span id="5-bang-tra-su-co-chu-e"></span>

## 7. Bảng tra sự cố → bài cần đọc

| Triệu chứng | Nghi phạm đầu tiên | Đọc |
|---|---|---|
| Query chậm dần theo thời gian | Thống kê cũ, dữ liệu tăng vượt index | [indexing](fundamentals/indexing.md), [query_optimization](performance/query_optimization.md) |
| Cùng procedure, tham số này nhanh, tham số kia chậm | Parameter sniffing | [query_optimization](performance/query_optimization.md) |
| "Hôm qua 2 giây, hôm nay 3 phút" | Plan đổi (plan regression) | [query_optimization](performance/query_optimization.md) |
| Nhiều session `suspended` với wait `LCK_M_*` | Blocking | [transactions §5](fundamentals/transactions.md#5-blocking-tim-root-blocker-roi-moi-sua) |
| Deadlock lặp lại | Thứ tự truy cập ngược nhau, thiếu index | [transactions §7](fundamentals/transactions.md#7-deadlock) |
| File log tăng không dừng | Thiếu `BACKUP LOG`, transaction dài, CDC hoặc replica đứng | [architecture §7](fundamentals/architecture.md#7-transaction-log-noi-quyet-inh-o-ben) |
| tempdb đầy | Version store do transaction đọc dài; sort/hash tràn đĩa | [architecture §8](fundamentals/architecture.md#8-tempdb-tai-nguyen-dung-chung-de-thanh-iem-nghen) |
| Wait `ASYNC_NETWORK_IO` cao | Ứng dụng đọc kết quả chậm | [jdbc_java](integration/jdbc_java.md) |
| Rất nhiều query nhỏ giống nhau | Hibernate N+1 | [jdbc_java](integration/jdbc_java.md) |
| Xóa dữ liệu cũ mất hàng giờ | Chưa partition, xóa một lần quá lớn | [partitioning](performance/partitioning.md) |
| Container SQL Server bị restart lúc tải cao | Giới hạn bộ nhớ của SQL Server sát giới hạn container | [linux_containers](platform/linux_containers.md) |
| Restore thất bại trên server mới | Thiếu certificate TDE | [backup_recovery](administration/backup_recovery.md) |
| Secondary của AG tụt hậu hàng giờ | Query dài trên secondary chặn redo | [ha_dr](administration/ha_dr.md) |
| Đích nhận CDC thiếu thay đổi | Cleanup của CDC xóa trước khi consumer đọc | [data_movement](integration/data_movement.md) |

<span id="6-checklist-instance-production"></span>

## 8. Checklist cho một instance production

```text
Cấu hình engine
□ max server memory đặt rõ, chừa phần cho OS và thành phần ngoài buffer pool
□ MAXDOP và cost threshold for parallelism chọn theo phần cứng và phép đo
□ tempdb: nhiều data file bằng nhau, đặt sẵn kích thước, trên đĩa nhanh
□ Autogrowth theo MB cố định, không theo phần trăm

Độ bền
□ Recovery model đúng ý định; FULL thì có job BACKUP LOG
□ PAGE_VERIFY CHECKSUM; backup WITH CHECKSUM
□ DBCC CHECKDB có lịch và có cảnh báo khi lỗi
□ Certificate TDE và backup của nó cất ngoài server
□ Diễn tập restore định kỳ, ghi lại thời gian đo được

Concurrency
□ Isolation chọn theo bất biến nghiệp vụ, đã thử bằng hai session
□ Ứng dụng phân biệt lỗi 1205 / 1222 / 3960 và lỗi mất kết nối sau commit

Quan sát
□ Query Store bật (SQL Server 2022 bật sẵn cho database mới)
□ Thu baseline wait stats và độ trễ file theo chu kỳ
□ Extended Events: deadlock và blocked process report ghi ra file
□ Cảnh báo: backup trễ, log_reuse_wait, transaction mở lâu, suspect_pages

Bảo mật
□ sa bị tắt; ứng dụng không chạy bằng sysadmin hay db_owner
□ TLS bắt buộc, client kiểm tra certificate
□ xp_cmdshell tắt
```

Query Store bật mặc định cho database **mới tạo** trên SQL Server 2022; database nâng cấp từ bản cũ giữ cấu hình cũ. Nguồn: [Query Store](https://learn.microsoft.com/en-us/sql/relational-databases/performance/monitoring-performance-by-using-the-query-store?view=sql-server-ver16).

<span id="7-so-sanh-nhanh-voi-engine-khac"></span>

## 9. So sánh nhanh với engine khác

| | SQL Server 2022 | PostgreSQL | Oracle | MySQL (InnoDB) |
|---|---|---|---|---|
| Đọc mặc định | Lock (READ COMMITTED); RCSI phải bật | MVCC | MVCC | MVCC |
| Bản cũ của dòng nằm ở | tempdb (version store), hoặc trong database nếu bật ADR | Ngay trong bảng, dọn bằng VACUUM | UNDO tablespace | Undo log |
| Lịch sử plan | Query Store | `pg_stat_statements` và extension | AWR/ASH | Performance Schema |
| HA có sẵn | Always On AG | Streaming replication + công cụ ngoài | Data Guard/RAC | Group Replication |
| License | Theo core | Miễn phí | Cao | Miễn phí hoặc thương mại |

Khi chuyển ứng dụng giữa các engine, phải thử lại isolation bằng hai session thật. Bật RCSI không biến SQL Server thành PostgreSQL: chi tiết khác nhau ở cách xử lý xung đột ghi.

<span id="8-ghi-chu-phuong-phap-hoc"></span>

## 10. Phương pháp học

1. **Đo trước, sửa sau.** Ghi `logical reads`, `CPU time`, `elapsed time` trước và sau mỗi thay đổi.
2. **Sửa một thứ mỗi lần.** Bật ba tính năng cùng lúc thì không biết cái nào có tác dụng.
3. **Biện pháp tạm phải có ngày gỡ.** Force plan, hint, `OPTION (RECOMPILE)` đều cần lý do, phép đo và điều kiện gỡ.

Thứ tự đọc theo vai trò: [roadmap](roadmap.md).

<span id="tu-giang-du-oan-va-sua-mo-hinh"></span>

## 11. Tự giải thích theo Feynman

Đóng bài lại, tự trả lời từng câu rồi mới mở đáp án.

1. Commit đã trả "OK", page dữ liệu chưa được ghi xuống data file, máy mất điện. Sau khi bật lại, đơn hàng 42 là 100 hay 120?
2. Bảng 200 GB, RAM 32 GB. Query A đọc 50 page, query B đọc 50 page. Vì sao A mất 1 ms còn B mất 200 ms?
3. Bạn nghe "bật RCSI thì hết blocking". Câu đó đúng phần nào, sai phần nào?
4. File log tăng đều 10 GB mỗi ngày dù database chỉ có 5 GB. Liệt kê ba nguyên nhân có thể, và cột nào cho biết nguyên nhân thật.
5. Client gửi `UPDATE`, mạng đứt trước khi nhận "OK". Gửi lại ngay có an toàn không?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §2 và [Architecture §5](fundamentals/architecture.md#5-buffer-pool-va-bo-nho) · câu 3 → [Transactions §4.3](fundamentals/transactions.md#43-rcsi-oc-ban-a-commit-thay-vi-cho-lock) · câu 4 → [Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung) · câu 5 → [Transactions §7.4](fundamentals/transactions.md#74-retry-chi-an-toan-khi-ca-on-vi-cong-viec-lap-lai-uoc).

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: nếu database bật delayed durability, câu 1 còn trả lời "120" chắc chắn không, và mất tối đa bao nhiêu?

??? note "Đáp án 1"

    **120.** Fully durable commit chỉ trả "OK" sau khi log record đã nằm trên file log. Khi khởi động lại, recovery đọc log và làm lại (redo) thay đổi trên page. Data file chưa có 120 không quan trọng, vì log mới là nguồn sự thật cho những gì đã commit. Ngoại lệ là delayed durability: "OK" có thể trả trước khi log xuống đĩa, khi đó có thể mất.

??? note "Đáp án 2"

    Cùng 50 **logical reads** nhưng khác số **physical reads**. Page của A đã nằm trong buffer pool nên chỉ đọc RAM. Page của B không có trong RAM nên phải đọc đĩa. Vì vậy so sánh hai lần chạy nên dùng `logical reads` (ổn định), còn thời gian chạy thì phụ thuộc cache nóng hay lạnh.

??? note "Đáp án 3"

    **Đúng:** với RCSI, câu `SELECT` dưới READ COMMITTED đọc bản đã commit gần nhất từ version store thay vì chờ lock của người ghi. Người đọc không còn chờ người ghi.

    **Sai:** người ghi vẫn lấy lock X và vẫn chặn nhau. Deadlock giữa hai người ghi vẫn xảy ra. Lost update ("đọc 10, tính, ghi 7") vẫn xảy ra vì RCSI không biến đọc-tính-ghi thành một thao tác nguyên tử. Ngoài ra còn chi phí lưu version (tempdb) và 14 byte thêm vào mỗi dòng bị sửa.

??? note "Đáp án 4"

    Ba nguyên nhân hay gặp: recovery model FULL mà không có `BACKUP LOG`; một transaction mở rất lâu; một thành phần đọc log bị đứng (CDC capture job, replica của AG, replication). Cột `log_reuse_wait_desc` trong `sys.databases` cho biết lý do hiện tại log chưa được tái dùng: `LOG_BACKUP`, `ACTIVE_TRANSACTION`, `AVAILABILITY_REPLICA`, `REPLICATION`… Log lớn hơn dữ liệu là chuyện bình thường nếu dữ liệu bị sửa đi sửa lại nhiều lần.

??? note "Đáp án 5"

    **Chưa chắc.** Có hai khả năng: server chưa commit (an toàn để gửi lại), hoặc server đã commit nhưng "OK" bị mất trên đường về (gửi lại thì làm hai lần). Với `SET Amount = 120` gửi lại vô hại vì kết quả như nhau. Với `SET Amount = Amount + 20` gửi lại sẽ cộng hai lần. Cách an toàn: thao tác có định danh (idempotency key) hoặc đọc lại trạng thái để đối soát trước khi gửi lại.

## 12. Thử trên máy của bạn (tùy chọn)

Các khẳng định của bộ bài SQL Server được kiểm bằng runner `docs/sqlserver/labs/run_lab.py` trên image dưới đây (SQL Server 2022 CU28, 16.0.4335.5). Muốn tự thử bằng tay, cần Docker và khoảng 2 GB RAM:

```bash
docker run -d --name mssql-lab -e ACCEPT_EULA=Y -e MSSQL_PID=Developer \
  -e MSSQL_SA_PASSWORD='<mật-khẩu-đủ-mạnh>' -p 127.0.0.1:1433:1433 \
  mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04
```

```sql
CREATE DATABASE Lab;
GO
USE Lab;
CREATE TABLE dbo.Orders (OrderID BIGINT PRIMARY KEY, TenantID INT, Amount DECIMAL(18,2));
INSERT dbo.Orders SELECT TOP (100000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)), 1, 100
FROM sys.all_objects a CROSS JOIN sys.all_objects b;

SET STATISTICS IO ON;
SELECT Amount FROM dbo.Orders WHERE OrderID = 42;        -- dự đoán: 2 logical reads (100.000 dòng cần B-tree 2 tầng, suy từ lab L1)
SELECT SUM(Amount) FROM dbo.Orders WHERE TenantID = 1;   -- dự đoán: vài trăm logical reads (scan cả bảng)

SELECT name, recovery_model_desc, is_read_committed_snapshot_on, is_query_store_on
FROM sys.databases WHERE name = 'Lab';                   -- lab L2 trên bản Developer: FULL, 0, 1
```

Với bảng lớn hơn, lab L1 đo trên 2 triệu dòng: seek **3** logical reads, scan **9.534**. Câu cuối minh họa các default đáng nhớ. Database mới **thừa hưởng recovery model của database `model`**, nên câu trả lời tùy cấu hình của `model` trên instance đó; bản Developer thường là FULL, bản Express thường là SIMPLE. Nguồn: [model database](https://learn.microsoft.com/en-us/sql/relational-databases/databases/model-database?view=sql-server-ver16). RCSI mặc định tắt trên bản cài trên máy.

## 13. Học tiếp

- [Architecture](fundamentals/architecture.md): page, buffer pool, log, VLF, tempdb, row format.
- [Transactions](fundamentals/transactions.md): lock, isolation, RCSI, deadlock, retry.
- [Indexing](fundamentals/indexing.md): B-tree, seek và scan, thống kê, đọc plan.
- Liên chủ đề: [SQL Server CDC → Debezium](../data_pipeline/sqlserver_debezium.md) · [ClickHouse](../clickhouse/clickhouse_fundamentals.md).
