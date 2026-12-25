---
title: "SQL Server Glossary"
topic: sqlserver
level: mixed
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "SQL Server 2022 (16.x); mục ghi 2025 là SQL Server 2025 (17.x); mỗi thuật ngữ trỏ tới mục giải thích, số đo lab ghi trong bài tương ứng"
source_count: 0
---

# SQL Server Glossary

> Bảng tra nhanh cho bộ bài SQL Server. Mỗi dòng trỏ tới mục giải thích đầy đủ. Quay lại [roadmap](roadmap.md).

| Thuật ngữ | Nghĩa ngắn | Điểm cần nhớ |
|---|---|---|
| **ACID** | Atomicity, Consistency, Isolation, Durability | "Consistency" là ràng buộc kỹ thuật, không bảo đảm số liệu nghiệp vụ đúng ([Transactions §1](fundamentals/transactions.md#1-van-e-that-hai-nguoi-ghi-cung-luc)) |
| **ADR** (Accelerated Database Recovery) | Rollback và recovery dùng persistent version store trong database | Mặc định tắt trên 2022 và 2025; điều kiện của Optimized Locking ([Architecture §7.4](fundamentals/architecture.md#74-accelerated-database-recovery-adr)) |
| **AG** (Availability Group) | Nhóm database được sao chép giữa các replica | Không sao chép login, job, certificate ở `master`, trừ contained AG ([HA/DR §2.6](administration/ha_dr.md#26-nhung-gi-ag-khong-sao-chep)) |
| **AG listener** | Tên/IP ảo trỏ tới primary hiện tại | Ứng dụng kết nối qua listener, `multiSubnetFailover=true` ([HA/DR §8](administration/ha_dr.md#8-ung-dung-phai-lam-gi-e-failover-trong-suot)) |
| **Aligned index** | Index cùng partition scheme với bảng | Bắt buộc để `SWITCH`/`TRUNCATE` theo partition ([Partitioning §4.1](performance/partitioning.md#41-aligned-vs-non-aligned-index)) |
| **Always Encrypted** | Mã hóa ở client, server chỉ thấy ciphertext | DBA không đọc được; mất `LIKE`, khoảng, tổng hợp ([Security §8](administration/security.md#8-always-encrypted-server-khong-thay-plaintext)) |
| **ASYNC_NETWORK_IO** | Wait khi server chờ client lấy kết quả | Gần như luôn ở phía ứng dụng, không phải mạng chậm ([JDBC §5](integration/jdbc_java.md#5-oc-ket-qua-va-async_network_io)) |
| **Autogrowth** | Tự nới file khi hết chỗ | Theo MB cố định; mặc định 64 MB cho database mới trên 2022 ([Architecture §6.1](fundamentals/architecture.md#61-autogrowth-va-instant-file-initialization)) |
| **Batch mode** | Xử lý theo lô tới khoảng 900 dòng mỗi lần gọi | Columnstore; từ 2019 có trên rowstore (compat 150) ([Query optimization §5](performance/query_optimization.md#5-intelligent-query-processing-iqp)) |
| **B-tree** | Cấu trúc của index rowstore: gốc, tầng giữa, lá | Lab: 2 triệu dòng cần 3 tầng, seek đọc 3 page ([Architecture §4.1](fundamentals/architecture.md#41-page-8-kib-on-vi-oc-ghi-du-lieu)) |
| **Buffer pool** | Vùng RAM cache page dữ liệu và index | Logical read là đọc ở đây ([Architecture §5](fundamentals/architecture.md#5-buffer-pool-va-bo-nho)) |
| **BULK_LOGGED** | Recovery model ghi log tối thiểu cho thao tác bulk | Không khôi phục tới thời điểm bên trong khoảng đó ([Backup §2.1](administration/backup_recovery.md#21-bulk_logged-dung-ung-cach)) |
| **CDC** (Change Data Capture) | Capture job đọc log, ghi thay đổi trước/sau vào change table | Cần SQL Agent; độ trễ khoảng 5 giây với default; giữ log kể cả ở SIMPLE ([Data movement §4.2](integration/data_movement.md#42-co-che-va-van-hanh)) |
| **CE** (Cardinality estimation) | Ước lượng số dòng của optimizer | Lab L8, thống kê cũ + 50.000 dòng ngoài histogram: CE 70 ước lượng 1 dòng, CE 160 ước lượng 15.000; ở compat ≥ 130 ngưỡng tự cập nhật còn thấp hơn nhiều nên thống kê tự lấy mẫu lại (20.141 ở r9, 24.694 ở r11: thay đổi theo lần chạy vì lấy mẫu) ([Indexing §8.3](fundamentals/indexing.md#83-statistics-khong-giai-quyet-uoc-gi)) |
| **CES** (Change Event Streaming) | Engine gửi sự kiện thay đổi tới Event Hubs / Fabric | SQL Server 2025, **preview** ([Data movement §6](integration/data_movement.md#6-change-event-streaming-sql-server-2025)) |
| **Change Tracking** | Ghi khóa chính của dòng đã đổi | Đồng bộ, rẻ; chỉ trạng thái hiện tại; phải kiểm version còn hợp lệ ([Data movement §3](integration/data_movement.md#3-change-tracking-nhe-chi-cho-biet-cai-gi-a-oi)) |
| **Checkpoint** | Ghi page dirty xuống data file | Không liên quan độ bền của commit; database mới dùng indirect checkpoint, mục tiêu 60 giây (lab) ([Architecture §5.1](fundamentals/architecture.md#51-buffer-pool-lam-gi)) |
| **Clustered index** | Index có tầng lá là chính dữ liệu bảng | Tối đa một; khóa của nó nằm trong mọi nonclustered index ([Indexing §3](fundamentals/indexing.md#3-clustered-index-quyet-inh-thiet-ke-at-nhat)) |
| **Columnstore** | Lưu theo cột, nén cao | Rowgroup tối đa 1.048.576 dòng; kém cho tra một dòng ([Indexing §5](fundamentals/indexing.md#5-columnstore-index-cho-phan-tich)) |
| **Compatibility level** | Mức tương thích của database | Nâng là **thay đổi hiệu năng**; 2022 = 160, 2025 = 170 ([Query optimization §5](performance/query_optimization.md#5-intelligent-query-processing-iqp)) |
| **Contained AG** | AG có `master`/`msdb` riêng | 2022; login và job đi cùng khi failover ([HA/DR §2.7](administration/ha_dr.md#27-contained-availability-group-sql-server-2022)) |
| **Contained database user** | User xác thực trong database | Không thành orphaned khi failover hay restore ([Security §2.1](administration/security.md#21-cac-phuong-thuc)) |
| **Covering index** | Index chứa đủ mọi cột query cần | Plan không còn Key Lookup ([Indexing §4.3](fundamentals/indexing.md#43-covering-index-va-cach-kiem-chung)) |
| **CXPACKET / CXCONSUMER** | Wait giữa các thread song song | Triệu chứng, không phải nguyên nhân ([Query optimization §6.2](performance/query_optimization.md#62-song-song-hoa)) |
| **DBCC CHECKDB** | Kiểm tra toàn vẹn database | Có lịch **và** cảnh báo; `LastGoodCheckDbTime` cho biết lần sạch gần nhất ([Monitoring §7](performance/monitoring_troubleshooting.md#7-kiem-tra-tinh-toan-ven-du-lieu)) |
| **DDM** (Dynamic Data Masking) | Che giá trị ở tầng trả kết quả | **Không phải bảo mật**: lab dò ra giá trị bằng `WHERE ... BETWEEN` ([Security §6](administration/security.md#6-dynamic-data-masking-ddm)) |
| **Deadlock** | Hai transaction chờ nhau theo vòng | Dò mỗi 5 giây (xuống tới 100 ms khi dày); victim nhận 1205 ([Transactions §7](fundamentals/transactions.md#7-deadlock)) |
| **DENY** | Từ chối quyền tường minh | Thường thắng `GRANT`; ngoại lệ: `sysadmin`, và **DENY mức bảng không thắng GRANT mức cột** ([Security §3.2](administration/security.md#32-deny-thang-grant)) |
| **Differential backup** | Backup extent đã đổi từ full gần nhất | Full `COPY_ONLY` không làm gốc mới (lab) ([Backup §3.2](administration/backup_recovery.md#32-differential)) |
| **DiskANN / vector index** | Index xấp xỉ cho cột `vector` | 2025, **preview**: cần `PREVIEW_FEATURES` ([SQL Server 2025 §5.2](modern/sqlserver_2025.md#52-vector-index-diskann-ang-preview)) |
| **DMV / DMF** | Dynamic management view / function | Số cộng dồn reset khi restart ([Monitoring §2](performance/monitoring_troubleshooting.md#2-ban-o-dmv-can-biet)) |
| **DOP feedback** | Engine tự giảm DOP khi song song không giúp | 2022, compat 160, **phải tự bật** ([Query optimization §5](performance/query_optimization.md#5-intelligent-query-processing-iqp)) |
| **Dynamic partition elimination** | Loại partition lúc chạy từ giá trị biến/tham số | Lab: literal, biến, tham số đều chỉ đọc partition cần ([Partitioning §4](performance/partitioning.md#4-partition-elimination)) |
| **ESR** | Equality → Sort → Range | Thứ tự cột nên thử đầu tiên cho index ([Indexing §2.1](fundamentals/indexing.md#21-quy-tac-esr)) |
| **Extent** | 8 page liên tiếp, 64 KiB | Từ 2016, database người dùng và tempdb cấp phát uniform extent ([Architecture §4.2](fundamentals/architecture.md#42-extent-va-tranh-chap-tren-page-cap-phat)) |
| **Extended Events** | Cơ chế tracing hiện tại | Predicate hẹp; `ALLOW_SINGLE_EVENT_LOSS` ([Monitoring §4](performance/monitoring_troubleshooting.md#4-extended-events-cong-cu-tracing-hien-tai)) |
| **FCI** (Failover Cluster Instance) | Một instance di chuyển giữa các node, storage dùng chung | Storage là điểm hỏng duy nhất cho dữ liệu ([HA/DR §3](administration/ha_dr.md#3-failover-cluster-instance-fci)) |
| **Filtered index** | Index trên tập con dòng | Lab: không dùng được khi điều kiện là tham số trong plan được cache (10 so với 8.238 page), dùng lại được với `OPTION (RECOMPILE)`; plan liệt kê nó ở `UnmatchedIndexes` ([Indexing §4.2](fundamentals/indexing.md#42-filtered-index)) |
| **FILLFACTOR** | Phần trăm lấp đầy page lá khi build index | Thấp: ít page split, nhiều page hơn ([Indexing §9.2](fundamentals/indexing.md#92-fillfactor)) |
| **GAM / SGAM / PFS / IAM** | Page bản đồ cấp phát | 2022 giảm tranh chấp GAM/SGAM ([Architecture §4.2](fundamentals/architecture.md#42-extent-va-tranh-chap-tren-page-cap-phat)) |
| **HADR_SYNC_COMMIT** | Wait ở primary chờ secondary đồng bộ xác nhận | Tăng vọt: mạng hoặc đĩa log của secondary ([HA/DR §2.3](administration/ha_dr.md#23-giam-sat-hai-hang-oi-hai-y-nghia)) |
| **Heap** | Bảng không có clustered index | Forwarded record; hợp cho staging ([Indexing §3.4](fundamentals/indexing.md#34-heap-khi-nao-chap-nhan-uoc)) |
| **IFI** (Instant File Initialization) | Bỏ zero-out khi grow file | 2022: log grow ≤ 64 MB cũng dùng được; trên Linux tin error log, không tin DMV ([Architecture §6.1](fundamentals/architecture.md#61-autogrowth-va-instant-file-initialization)) |
| **Implicit conversion** | Engine tự đổi kiểu để so sánh | `NVARCHAR` gặp cột `VARCHAR`: mất seek với SQL collation, vẫn seek với Windows collation (lab) ([Indexing §7.4](fundamentals/indexing.md#74-warning-trong-plan-va-cach-xu-ly)) |
| **In-Memory OLTP** | Bảng memory-optimized, không lock | Ứng dụng phải làm lại khi gặp 41302/41305/41325/41301 ([Transactions §10](fundamentals/transactions.md#10-in-memory-oltp-concurrency-khong-co-lock)) |
| **Indirect checkpoint** | Ghi page dirty liên tục theo mục tiêu thời gian recovery | Mặc định cho database tạo từ 2016 ([Architecture §5.1](fundamentals/architecture.md#51-buffer-pool-lam-gi)) |
| **Intent lock** (IS/IX/SIX) | Lock ở tầng cao báo có lock bên dưới | Giúp phát hiện xung đột với lock mức bảng; còn `SELECT` dài chặn `ALTER TABLE` là do Sch-S xung đột Sch-M ([Transactions §3.2](fundamentals/transactions.md#32-phan-cap-va-intent-lock)) |
| **IQP** | Nhóm tính năng engine tự sửa lỗi ước lượng | Điều kiện compat và Query Store khác nhau theo từng tính năng ([Query optimization §5](performance/query_optimization.md#5-intelligent-query-processing-iqp)) |
| **Key lookup** | Quay lại clustered index lấy cột thiếu | Mỗi dòng 3–4 page; khử bằng `INCLUDE` ([Indexing §4.1](fundamentals/indexing.md#41-cau-truc-va-key-lookup)) |
| **LAQ** (Lock after qualification) | Chỉ lock dòng thật sự khớp điều kiện | Phần của Optimized Locking; **cần RCSI** ([Transactions §9](fundamentals/transactions.md#9-optimized-locking-sql-server-2025)) |
| **Ledger** | Bảng có bằng chứng mật mã chống sửa lịch sử | 2022; digest phải lưu ngoài ([Security §9](administration/security.md#9-ledger-sql-server-2022)) |
| **Lock escalation** | Đổi nhiều lock dòng thành lock bảng | Kiểm mỗi 1.250 lock, cần tối thiểu 5.000; lab: escalate khoảng 6.250 (khớp); `ROWLOCK` không ngăn ([Transactions §3.3](fundamentals/transactions.md#33-lock-escalation)) |
| **Logical read** | Đọc một page từ buffer pool | Thước đo tuning ổn định nhất ([Architecture §5.1](fundamentals/architecture.md#51-buffer-pool-lam-gi)) |
| **Log reuse wait** | `log_reuse_wait_desc`: vì sao log chưa được tái dùng | `LOG_BACKUP`, `ACTIVE_TRANSACTION`, `AVAILABILITY_REPLICA`, `REPLICATION` (cả CDC) ([Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung)) |
| **Lost update** | Hai session đọc cùng giá trị rồi ghi đè nhau | RCSI không chữa; dùng ghi tương đối hoặc `ROWVERSION` ([Transactions §6](fundamentals/transactions.md#6-lost-update-va-cach-bao-ve-bat-bien)) |
| **LSN** (Log Sequence Number) | Vị trí trong transaction log | Nền của recovery, backup, CDC, AG; không phải đồng hồ chung của pipeline ([Architecture §7.1](fundamentals/architecture.md#71-write-ahead-logging)) |
| **MAXDOP** | Số thread tối đa cho một query | Trên Linux container mặc định 0 (lab) ([Query optimization §6.2](performance/query_optimization.md#62-song-song)) |
| **Memory grant** | Bộ nhớ xin trước cho sort/hash | Tính từ độ dài **khai báo** của cột ([Query optimization §6.1](performance/query_optimization.md#61-memory-grant)) |
| **memorylimitmb** | Giới hạn bộ nhớ của engine trên Linux | Mặc định 80% bộ nhớ vật lý; lab: 3.277 MB trong container 4 GB ([Linux §2.2](platform/linux_containers.md#22-mssql-conf-cau-hinh-ngoai-t-sql)) |
| **MERGE** | Chèn/sửa/xóa trong một câu lệnh | Nguồn phải duy nhất; cần `HOLDLOCK` ([T-SQL §5](fundamentals/tsql_advanced.md#5-merge-va-bai-toan-upsert)) |
| **Minimal logging** | Ghi log tối thiểu cho nạp bulk | SIMPLE/BULK_LOGGED + `TABLOCK` ([Data movement §2.1](integration/data_movement.md#21-minimal-logging-ieu-kien-e-nap-nhanh)) |
| **Optimized Locking** | TID locking + LAQ | 2025, mặc định tắt, **cần ADR** (lab: lỗi 12133) ([Transactions §9](fundamentals/transactions.md#9-optimized-locking-sql-server-2025)) |
| **Orphaned user** | User trong database không khớp login | Login nối bằng SID, không bằng tên ([Security §2.2](administration/security.md#22-orphaned-user)) |
| **Outbox** | Ghi sự kiện nghiệp vụ cùng transaction với dữ liệu | Publisher không được đánh dấu đã gửi trước khi gửi ([Data movement §7](integration/data_movement.md#7-outbox-pattern-khi-can-su-kien-nghiep-vu)) |
| **Page** | Đơn vị đọc ghi 8 KiB | Header 96 byte; dòng in-row tối đa 8.060 byte ([Architecture §4.1](fundamentals/architecture.md#41-page-8-kib-on-vi-oc-ghi-du-lieu)) |
| **PAGEIOLATCH / PAGELATCH** | Chờ đọc page từ đĩa / chờ latch trên page đã ở RAM | Hai vấn đề khác nhau, cách chữa khác nhau ([Monitoring §3.1](performance/monitoring_troubleshooting.md#31-bang-tra-wait-pho-bien)) |
| **Parameter sniffing** | Plan biên dịch theo giá trị tham số lần đầu | Nguồn của "lúc nhanh lúc chậm" ([Query optimization §3](performance/query_optimization.md#3-parameter-sniffing-van-e-so-mot)) |
| **PITR** (point-in-time recovery) | Khôi phục tới một thời điểm | Cần FULL và chuỗi log liên tục; `STOPAT` theo giờ server ([Backup §5.2](administration/backup_recovery.md#52-khoi-phuc-toi-thoi-iem-point-in-time)) |
| **PLE** (Page Life Expectancy) | Số giây page dự kiến còn trong pool | Xu hướng mới là tín hiệu ([Architecture §5.2](fundamentals/architecture.md#52-cau-hinh-bo-nho)) |
| **Plan cache** | Vùng lưu execution plan | Plan dùng lại khi văn bản và kiểu tham số giống hệt ([Query optimization §2](performance/query_optimization.md#2-plan-cache-va-tai-su-dung-plan)) |
| **Pseudo-simple** | Database FULL chưa có full backup nào | Log tái dùng như SIMPLE; chưa khôi phục tới thời điểm được (lab) ([Backup §2](administration/backup_recovery.md#2-recovery-model-quyet-inh-nhung-gi-co-the-lam)) |
| **PSP optimization** | Nhiều plan cho một câu lệnh theo dải tham số | 2022, compat 160, tối đa 3 predicate ([Query optimization §3.4](performance/query_optimization.md#34-parameter-sensitive-plan-optimization-sql-server-2022)) |
| **PVS** (persistent version store) | Kho phiên bản dòng của ADR trong database | Database bật ADR thì version của RCSI cũng vào PVS, không vào tempdb ([Architecture §7.4](fundamentals/architecture.md#74-accelerated-database-recovery-adr)) |
| **Query Store** | Lịch sử plan, runtime, wait theo query | Bật mặc định cho database mới từ 2022 (READ_WRITE, AUTO, 1.000 MB) ([Query optimization §4.1](performance/query_optimization.md#41-bat-va-cau-hinh)) |
| **Query Store hints** | Gắn hint theo `query_id` | 2022; cho SQL do ORM sinh ([Query optimization §4.5](performance/query_optimization.md#45-query-store-hints-sql-server-2022)) |
| **RANGE / ROWS** (window frame) | Cửa sổ theo giá trị / theo vị trí | Mặc định RANGE gộp các dòng cùng giá trị (lab) ([T-SQL §3.2](fundamentals/tsql_advanced.md#32-rows-va-range-cai-bay-pho-bien-nhat)) |
| **RCSI** | READ COMMITTED đọc bằng row version | Người đọc không chờ người ghi (lab 0,19 s so với 2,26 s rồi lỗi); người ghi vẫn khóa nhau ([Transactions §4.3](fundamentals/transactions.md#43-rcsi-oc-ban-a-commit-thay-vi-cho-lock)) |
| **Recovery model** | SIMPLE / FULL / BULK_LOGGED | Database mới lấy theo `model` ([Architecture §7.3](fundamentals/architecture.md#73-recovery-model-quyet-inh-khi-nao-log-uoc-don)) |
| **RLS** (Row-Level Security) | Lọc và chặn dòng theo ngữ cảnh | Chỉ FILTER thì chèn chéo tenant được (lab); luôn kèm BLOCK; áp cả `sysadmin` ([Security §5](administration/security.md#5-row-level-security-rls)) |
| **ROWVERSION** | Số nhị phân 8 byte tự tăng khi dòng bị sửa | Token optimistic concurrency, không phải thời gian ([Transactions §6.2](fundamentals/transactions.md#62-rowversion-optimistic-concurrency)) |
| **RPO / RTO** | Lượng dữ liệu / thời gian ngừng tối đa chấp nhận | RTO phải dựa trên restore đã đo ([Backup §1](administration/backup_recovery.md#1-backup-khong-phai-muc-tieu-restore-moi-la-muc-tieu)) |
| **SARGable** | Điều kiện dùng được index seek | Hàm bọc cột làm mất seek ([Query optimization §8](performance/query_optimization.md#8-anti-pattern-query-va-cach-sua)) |
| **SESSION_CONTEXT** | Cặp khóa-giá trị theo session | `@read_only = 1` chống đổi (lỗi 15664); còn nguyên sau `REVERT`; còn nguyên khi kết nối quay về pool nếu pool không reset kết nối ([Security §5](administration/security.md#5-row-level-security-rls)) |
| **Signal wait** | Thời gian chờ CPU sau khi đã có tài nguyên | Cao: thiếu CPU ([Monitoring §3](performance/monitoring_troubleshooting.md#3-wait-stats-theo-cua-so-thoi-gian)) |
| **SQLOS** | Lớp lập lịch hợp tác của SQL Server | RUNNING / SUSPENDED / RUNNABLE ([Architecture §2](fundamentals/architecture.md#2-sqlos-tang-bi-bo-qua-nhieu-nhat)) |
| **SQLPAL** | Lớp ánh xạ API Windows sang Linux | Engine trên Linux là cùng engine ([Linux §1](platform/linux_containers.md#1-sql-server-tren-linux-hoat-ong-the-nao)) |
| **Statistics** | Phân bố dữ liệu cho ước lượng | Histogram chỉ cho cột đầu của khóa; ngưỡng tự cập nhật động từ compat 130 ([Indexing §8](fundamentals/indexing.md#8-thong-ke-nen-cua-moi-uoc-luong)) |
| **Temporal table** | Lịch sử phiên bản tự động | `ValidFrom` = lúc **transaction** bắt đầu (lab) ([T-SQL §9](fundamentals/tsql_advanced.md#9-temporal-table-lich-su-tu-ong)) |
| **TDE** | Mã hóa data, log, backup khi lưu | Không chặn người có `SELECT`; mã hóa cả tempdb; mất certificate là mất dữ liệu ([Security §7](administration/security.md#7-tde-ma-hoa-du-lieu-khi-luu)) |
| **tempdb** | Vùng tạm dùng chung cả instance | Đầy vì version store thì transaction đọc lâu nhất bị hy sinh (3966/3967) ([Architecture §8](fundamentals/architecture.md#8-tempdb-tai-nguyen-dung-chung-de-thanh-iem-nghen)) |
| **TID locking** | Lock trên ID transaction thay vì từng dòng | Phần của Optimized Locking; cần ADR ([Transactions §9](fundamentals/transactions.md#9-optimized-locking-sql-server-2025)) |
| **VLF** (Virtual Log File) | Đơn vị chia nhỏ của file log | Lab trên 2022 CU28: grow 64 MB tạo 4 VLF, khác tài liệu ghi 1 ([Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung)) |
| **WAL** (write-ahead logging) | Log xuống đĩa trước page dữ liệu | "OK" bền vững nằm ở log ([Architecture §7.1](fundamentals/architecture.md#71-write-ahead-logging)) |
| **Write skew** | Hai transaction sửa hai dòng khác nhau, cùng phá một bất biến | SNAPSHOT không chặn được ([Transactions §6.2](fundamentals/transactions.md#62-rowversion-optimistic-concurrency)) |
| **WRITELOG** | Wait chờ log xuống đĩa khi commit | Đĩa log chậm hoặc commit quá dày ([Architecture §7.1](fundamentals/architecture.md#71-write-ahead-logging)) |
| **XACT_ABORT** | Lỗi runtime hủy cả transaction | Không bật thì 1222 chỉ hủy câu lệnh, transaction vẫn mở ([Transactions §7.4](fundamentals/transactions.md#74-retry-chi-an-toan-khi-ca-on-vi-cong-viec-lap-lai-uoc)) |
| **XACT_STATE()** | 1 commit được / -1 đã hỏng / 0 không có | Dùng trong `CATCH` thay `@@TRANCOUNT` ([T-SQL §7](fundamentals/tsql_advanced.md#7-xu-ly-loi-va-transaction-ung-cach)) |

## Mã lỗi thường gặp và cách xử lý

| Mã | Nghĩa | Xử lý |
|---|---|---|
| **230** | Bị DENY quyền trên cột/đối tượng | Kiểm tra DENY; nhớ ngoại lệ GRANT theo cột vẫn thắng DENY theo bảng |
| **313** | "Insufficient number of arguments" khi đọc hàm CDC | Thực chất: LSN của consumer nhỏ hơn mức tối thiểu sau cleanup, **đã mất thay đổi**; snapshot lại ([Data movement §4.2](integration/data_movement.md#42-co-che-va-van-hanh)) |
| **343** | "Unknown object type" (ví dụ `VECTOR`) | Tính năng preview chưa bật, hoặc sai phiên bản; lỗi biên dịch nên bật ở batch riêng |
| **601** | Quét hủy giữa chừng do dữ liệu di chuyển (`NOLOCK`) | Bỏ `NOLOCK` |
| **823 / 824 / 825** | Lỗi IO / checksum sai / đọc lại mới được | Dữ liệu hỏng hoặc đĩa sắp hỏng: `suspect_pages`, CHECKDB |
| **1205** | Deadlock victim | Đã rollback; làm lại cả transaction, có jitter |
| **1222** | Hết `LOCK_TIMEOUT` | Chỉ hủy câu lệnh; **rollback trước** khi làm lại (trừ khi bật `XACT_ABORT`) |
| **3960** | Xung đột ghi dưới SNAPSHOT | Đã rollback; đọc lại rồi làm lại |
| **3966 / 3967** | Transaction bị hy sinh khi tempdb hết chỗ cho version store | Rút ngắn transaction đọc dài; tăng tempdb |
| **8672** | `MERGE` có nhiều dòng nguồn khớp một khóa | Gộp, khử trùng nguồn trước |
| **9002** | Transaction log đầy | Xem `log_reuse_wait_desc` |
| **12133** | Bật Optimized Locking khi chưa có ADR | Bật ADR trước |
| **13609** | Chuỗi JSON không hợp lệ (kiểu `json`, 2025) | Kiểm dữ liệu bằng `ISJSON` trước khi chuyển kiểu |
| **15664** | Đổi khóa session context đã đặt `read_only` | Đúng thiết kế; kết nối mang context phải bỏ khỏi pool |
| **33504** | Vi phạm block predicate của RLS | Đúng thiết kế: chặn ghi sang tenant khác |
| **41302 / 41305 / 41325 / 41301** | Xung đột In-Memory OLTP | Làm lại ở ứng dụng |
| **PKIX path building failed** (driver) | Không xác minh được certificate server | Đưa certificate vào truststore; không dùng `trustServerCertificate=true` trên production |
