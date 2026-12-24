---
title: "Glossary ClickHouse"
topic: clickhouse
level: mixed
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Thuật ngữ MergeTree self-managed và pipeline; default theo source v25.8.1.5101-lts như các bài chính"
source_count: 0
---

# Glossary ClickHouse

Bảng tra nhanh. Mỗi thuật ngữ có một câu định nghĩa, một điểm dễ nhầm, và link tới **mục giải thích đầy đủ**. Học theo thứ tự ở [roadmap](roadmap.md); glossary chỉ dùng để tra lại.

## Mô hình và lưu trữ

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| OLAP | Workload đọc và tổng hợp rất nhiều dòng, ít cột | Một bảo đảm latency | [fundamentals §3](clickhouse_fundamentals.md#3-khi-nao-nen-va-khong-nen-chon-clickhouse) |
| OLTP | Workload giao dịch nhỏ, chính xác trên từng bản ghi | Mọi database hướng dòng | [fundamentals §3](clickhouse_fundamentals.md#3-khi-nao-nen-va-khong-nen-chon-clickhouse) |
| Columnar | Giá trị cùng cột lưu cạnh nhau; query chỉ đọc cột cần | Mỗi cột luôn có một file riêng | [fundamentals §4](clickhouse_fundamentals.md#4-tu-create-table-toi-file-tren-ia) |
| Storage engine | Quy tắc bảng lưu, đọc và gộp dữ liệu | Định dạng file | [engines](clickhouse_engines.md) |
| MergeTree | Họ engine lưu dữ liệu thành các part đã sort và gộp dần ở nền | B-tree; unique index | [storage](clickhouse_storage_internals.md) |
| Partition | Nhóm dữ liệu theo `PARTITION BY`; đơn vị quản lý và giới hạn của merge | Shard; công cụ tăng tốc chính | [performance §3](clickhouse_performance.md#3-partitioning-strategy) |
| Part | Một thư mục chứa dữ liệu đã sort của **một** partition; tên dạng `partition_min_max_level` | Một INSERT luôn bằng một part | [storage §5](clickhouse_storage_internals.md#5-tu-insert-en-part-ma-reader-nhin-thay) |
| Trạng thái part | Temporary → PreActive → Active → Outdated → Deleting | Part inactive xóa tay được | [storage §5.2](clickhouse_storage_internals.md#52-vong-oi-trang-thai-cua-part) |
| Wide / Compact | Part mỗi cột một file / mọi cột chung một file; ngưỡng 10 MiB | Hai kiểu query khác nhau | [storage §3.6](clickhouse_storage_internals.md#36-wide-va-compact) |
| Granule | Nhóm dòng liên tiếp (mặc định 8.192), đơn vị chọn để đọc | Block nén; đơn vị byte đọc | [storage §2](clickhouse_storage_internals.md#2-sau-on-vi-can-phan-biet) |
| Sparse primary index | Lưu khóa ở đầu mỗi granule; nằm trong RAM | Index trỏ đúng từng dòng | [fundamentals §5](clickhouse_fundamentals.md#5-index-thua-bo-qua-du-lieu-ma-khong-oc-no) |
| Mark | Mỗi granule × mỗi cột: 2 offset (trong file nén, trong block giải nén); file mark lưu thêm số dòng của granule | Giá trị khóa | [storage §3.3](clickhouse_storage_internals.md#33-mark-ba-con-so-cho-moi-granule) |
| Compressed block | Đơn vị nén trong file `.bin`, 64 KiB – 1 MiB trước khi nén, có checksum | Granule | [storage §3.2](clickhouse_storage_internals.md#32-file-bin-chuoi-block-nen) |
| Sorting key | `ORDER BY` của bảng: thứ tự dòng trong mỗi part | `ORDER BY` của SELECT | [storage §4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key) |
| Primary key | Các cột ghi vào index thưa; tiền tố của sorting key; **không** bảo đảm duy nhất | Unique constraint | [storage §4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key) |
| Binary search / generic exclusion search | Hai cách chọn granule: khoảng khóa liền mạch / chia đoạn và loại dần | Luôn tìm nhị phân | [source §4](clickhouse_source_walkthrough.md#4-uong-oc-chon-granule-bang-primary-index) |
| Merge | Gộp các part **liền nhau** trong cùng partition thành part lớn hơn | `SELECT FINAL` | [storage §7](clickhouse_storage_internals.md#7-merge) |
| Write amplification | Tổng byte ghi ra (dữ liệu gốc + mọi lần merge) so với dữ liệu gốc | Số part | [storage §7.2](clickhouse_storage_internals.md#72-chon-part-nao-e-merge) |
| Codec | Cách biến đổi và nén một cột (LZ4, ZSTD, Delta…) | LowCardinality | [storage §3.5](clickhouse_storage_internals.md#35-codec-bien-oi-truoc-khi-nen) |
| LowCardinality | Kiểu thay chuỗi lặp bằng mã + từ điển; tốt dưới khoảng 10.000 giá trị | Mã hóa bảo mật | [SQL §1.1](clickhouse_sql.md#11-lowcardinality-dictionary-encoding) |
| Nullable | Thêm stream "null map"; dùng khi NULL có nghĩa | Không tốn gì | [SQL §1.2](clickhouse_sql.md#12-nullable-use-sparingly) |
| Skip index | Bản tóm tắt mỗi vùng (minmax, set, bloom) để loại vùng chắc chắn không khớp | Index luôn làm query nhanh | [performance §2](clickhouse_performance.md#2-skip-indexes-secondary-indexes) |
| Projection | Bản dữ liệu thứ hai trong mỗi part, sort hay tổng hợp theo cách khác | MV tự do; luôn được chọn | [performance §5](clickhouse_performance.md#5-projections-alternative-sort-orders) |
| Pruning | Bỏ vùng dữ liệu không thể khớp trước khi đọc | Đã lọc xong từng dòng | [performance](clickhouse_performance.md) |

## Đọc và thực thi

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| Predicate | Điều kiện chọn dòng, ví dụ `tenant_id = 7` | Index | [storage §6](clickhouse_storage_internals.md#6-tu-predicate-en-byte-uoc-oc) |
| Query plan / pipeline | Các bước logic / đồ thị processor chạy song song | Một thread mỗi bước | [query §1](clickhouse_query_execution.md#1-tu-sql-toi-cac-buoc-thuc-thi) |
| Processor | Một bước xử lý có cổng vào ra; executor cấp thread khi nó sẵn sàng | Thread riêng | [query §1.2](clickhouse_query_execution.md#12-pipeline-mot-day-chuyen-co-nhanh) |
| Chunk | Khối cột trong RAM khi xử lý, tối đa khoảng 65.000 dòng | Granule; block nén | [query §1.2](clickhouse_query_execution.md#12-pipeline-mot-day-chuyen-co-nhanh) |
| Vectorized / SIMD | Xử lý cả mảng giá trị mỗi lần gọi hàm / một lệnh CPU cho nhiều giá trị | Một lệnh cho cả query | [query §1.3](clickhouse_query_execution.md#13-vectorized-execution) |
| Backpressure | Bước sau chưa nhận thì bước trước dừng | Buffer vô hạn | [query §1.2](clickhouse_query_execution.md#12-pipeline-mot-day-chuyen-co-nhanh) |
| PREWHERE | Đọc cột lọc trước; bỏ granule không còn dòng khớp trước khi đọc cột lớn | Primary index | [query §3](clickhouse_query_execution.md#3-prewhere-oc-cot-loc-truoc) |
| Aggregate state | Thông tin tạm đủ để gộp và tính kết quả (`avg` = tổng + số lượng) | Kết quả cuối | [functions §1](clickhouse_functions.md#1-vi-sao-function-quan-trong) |
| Two-level aggregation | Hash table chia 256 ngăn khi vượt 100.000 nhóm, để gộp song song | Spill | [query §2.3](clickhouse_query_execution.md#23-two-level-chia-256-ngan-e-gop-song-song) |
| Spill | Ghi dữ liệu tạm ra đĩa khi RAM vượt ngưỡng (mặc định 50%) | Không bao giờ OOM | [query §2.4](clickhouse_query_execution.md#24-mo-hinh-ram-va-spill) |
| Build / probe side | Phía dựng hash table / phía đi tra trong JOIN | Luôn là bảng bên phải | [query §4](clickhouse_query_execution.md#4-join) |
| Cardinality | Số giá trị khác nhau | Tổng số dòng | [SQL §1.1](clickhouse_sql.md#11-lowcardinality-dictionary-encoding) |
| Grain | Mỗi dòng đại diện cho cái gì (đơn hàng, đơn hàng × tag) | — | [SQL §2](clickhouse_sql.md#2-arrays-mang) |
| Mergeable / idempotent | Chia kiểu gì gộp lại cũng đúng / thêm hai lần vẫn đúng | Cùng một tính chất | [functions §3.3](clickhouse_functions.md#33-mergeable-khong-co-nghia-la-idempotent) |
| Short-circuit | `if`/`and`/`or` chỉ tính nhánh được chọn với hàm có thể lỗi hoặc nặng | Luôn tính cả hai nhánh | [functions §8](clickhouse_functions.md#8-string-conditional-type-conversion) |

## Ghi, phân tán và tính đúng

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| ACK | Phản hồi "OK"; xác nhận đúng **một mốc** tùy cấu hình | Đã fsync, mọi replica đã có | [write §2](clickhouse_write_consistency.md#2-sau-moc-cua-mot-lan-ghi) |
| Batch / block | Nhóm dòng client gửi / khối server xử lý (khoảng 1 triệu dòng) | Một part | [ingestion](clickhouse_ingestion_formats.md) |
| Async insert | Server gom nhiều INSERT nhỏ trước khi tạo part | Replication bất đồng bộ | [write §4](clickhouse_write_consistency.md#4-async-insert-server-gom-batch-ho) |
| Insert deduplication | Bỏ batch gửi lại y hệt nhờ `block_id`; cửa sổ 1.000 block / 7 ngày | Unique theo business key | [write §5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication) |
| block_id | `partition_id` + hash nội dung part; lưu ở `/blocks` trong Keeper | Business ID | [write §5.2](clickhouse_write_consistency.md#52-insert-deduplication-hoat-ong-the-nao) |
| Idempotency | Lặp một thao tác không nhân đôi tác dụng | Có retry là an toàn | [write §5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication) |
| ReplacingMergeTree | Giữ dòng có version lớn nhất (bằng nhau thì dòng sau) cho mỗi sorting key, khi merge hoặc `FINAL` | Chặn trùng lúc INSERT | [engines §3](clickhouse_engines.md#3-replacingmergetree-giu-phien-ban-moi-nhat) |
| FINAL | Áp quy tắc gộp của engine **lúc đọc** | `OPTIMIZE TABLE ... FINAL` (ép merge vật lý) | [engines §3.2](clickhouse_engines.md#32-ba-cach-oc-latest) |
| Mutation | `ALTER UPDATE/DELETE`: viết lại part ở nền; lệnh trả OK khi mới xếp hàng | Sửa tức thì | [lifecycle §3](clickhouse_lifecycle_internals.md#3-mutation-alter-update-va-alter-delete) |
| Lightweight DELETE | Ghi cột ẩn `_row_exists`; byte bị bỏ khi merge | Xóa vật lý ngay | [lifecycle §4](clickhouse_lifecycle_internals.md#4-lightweight-delete-va-lightweight-update) |
| Patch part | Phần nhỏ chứa giá trị mới của lightweight UPDATE (BETA ở 25.8) | Mutation | [lifecycle §4.2](clickhouse_lifecycle_internals.md#42-lightweight-update-beta-trong-258) |
| TTL | Điều kiện tuổi; xóa hay chuyển qua merge nền, trễ tới vài giờ | Đồng hồ xóa đúng giây | [lifecycle §5](clickhouse_lifecycle_internals.md#5-ttl-ieu-kien-het-han-khong-phai-ong-ho-hen-gio) |
| Incremental MV | Trigger chạy query trên **từng block mới insert** | View tự làm mới | [lifecycle §1](clickhouse_lifecycle_internals.md#1-incremental-mv-chi-nhin-thay-block-moi) |
| Refreshable MV | Chạy lại toàn bộ query theo lịch, thay bảng đích | Incremental MV | [performance §4](clickhouse_performance.md#4-materialized-views-incremental-aggregation) |
| Tombstone | Dòng đánh dấu "đã xóa", giữ lại để chặn bản cũ đến muộn | Byte đã bị xóa khắp nơi | [lifecycle §6](clickhouse_lifecycle_internals.md#6-tombstone-va-du-lieu-bi-gui-lai-muon) |
| Retraction | Rút lại đóng góp cũ (trừ 100) trước khi thêm mới (cộng 120) | Lọc dòng đã xóa | [lifecycle §1.3](clickhouse_lifecycle_internals.md#13-ba-cach-lam-ung) |
| Fence / cutover | Mốc cắt có thứ tự chứng minh được / chuyển reader sang bảng mới | Timestamp tự gán | [lifecycle §2](clickhouse_lifecycle_internals.md#2-backfill-dung-bang-ich-cho-du-lieu-a-co) |
| CDC | Change Data Capture: đọc nhật ký thay đổi của database nguồn, phát mỗi thay đổi thành một sự kiện | Đồng bộ định kỳ bằng query | [production §3](clickhouse_production.md#3-kafka-clickhouse-pipeline) |
| LSN | Log Sequence Number: số thứ tự tăng dần của bản ghi trong nhật ký giao dịch nguồn; dùng làm version | Thời gian nhận dữ liệu | [engines §3.4](clickhouse_engines.md#34-bon-bay-thuong-gap) |
| Offset (Kafka) | Vị trí của một message trong partition Kafka; consumer lưu offset để biết đọc tới đâu | Version nghiệp vụ | [ingestion §8](clickhouse_ingestion_formats.md#8-insert-deduplication) |
| Shard / replica | Một phần dữ liệu / bản sao của một shard | Như nhau | [cluster §1](clickhouse_cluster_internals.md#1-bon-vai-tro-va-ba-chuc-nang-khong-thay-the-nhau) |
| Initiator | Node nhận query phân tán, chia việc và gộp kết quả | Write leader | [cluster §5](clickhouse_cluster_internals.md#5-oc-phan-tan-u-du-lieu-va-moi-toi-au) |
| Keeper | Dịch vụ điều phối dùng Raft; giữ metadata, log, block_id; fsync mỗi thay đổi | Kho dữ liệu dòng | [cluster §2](clickhouse_cluster_internals.md#2-keeper) |
| Quorum (Keeper) / `insert_quorum` | Đa số node Keeper / số data replica phải có part trước OK | Cùng một khái niệm | [cluster §2.3](clickhouse_cluster_internals.md#23-hai-loai-quorum-khac-nhau) |
| Readonly replica | Bảng replicated không ghi được khi mất session Keeper | Bảng hỏng | [cluster §4](clickhouse_cluster_internals.md#4-mat-session-keeper-bang-chuyen-readonly) |
| Replication lag | Replica khác chưa fetch part mới | Ghi thất bại | [cluster §5](clickhouse_cluster_internals.md#5-oc-phan-tan-u-du-lieu-va-moi-toi-au) |
| Distributed table | Định tuyến đọc ghi tới các shard; không lưu dữ liệu | Replication | [write §7](clickhouse_write_consistency.md#7-ghi-qua-bang-distributed) |
| Invariant | Điều luôn đúng trong phạm vi đã nêu | Lời khuyên tối ưu | [storage §9](clickhouse_storage_internals.md#9-bat-bien-va-cach-quan-sat) |
| RPO / RTO | Được mất tối đa bao nhiêu dữ liệu / khôi phục xong trong bao lâu | Có replica là đạt | [operations](clickhouse_operations.md) |

## Bảo mật

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| Authentication / authorization | Bạn là ai / bạn được làm gì | Một bước | [security §1](clickhouse_security.md#1-mo-hinh-bao-mat) |
| Role | Nhóm quyền; quyền hiệu lực là hợp của mọi role đang bật | Giới hạn quyền | [security §3](clickhouse_security.md#3-roles-privileges-rbac) |
| Row policy | Server tự thêm điều kiện lọc dòng theo user/role; chỉ cho SELECT | Chặn INSERT sai tenant | [security §4](clickhouse_security.md#4-row-policies) |
| `users_without_row_policies_can_read_rows` | Default `true`: user không có policy thấy **mọi dòng** | An toàn mặc định | [security §4.2](clickhouse_security.md#42-bay-lon-nhat-user-khong-co-policy-thay-moi-dong) |
| SQL SECURITY | View đọc bảng gốc bằng quyền người chạy (INVOKER) hay người tạo (DEFINER) | Cấp view là đủ che | [security §7](clickhouse_security.md#7-column-level-security) |
| Quota / constraint | Giới hạn tổng sử dụng theo thời gian / giới hạn giá trị settings | Cách ly tài nguyên hoàn toàn | [security §5–6](clickhouse_security.md#5-quotas) |
