---
title: "ClickHouse operations — chẩn đoán, backup, restore và upgrade"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Self-managed 25.8; metric và default đối chiếu source v25.8.1.5101-lts; native restore và replica lag đã chạy lab 25.8.1.5101; upgrade, mất điện, mất đĩa chưa nghiệm thu"
source_count: 13
---

# ClickHouse Operations

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [cluster internals](clickhouse_cluster_internals.md), [lifecycle](clickhouse_lifecycle_internals.md).

**Bài này dành cho ai:** người trực vận hành ClickHouse: nhận cảnh báo, chẩn đoán sự cố, làm backup và restore, nâng cấp phiên bản.

**Học xong bạn làm được:**

1. Với một cảnh báo (replica trễ, too many parts, readonly), chạy đúng query chẩn đoán và phân biệt ít nhất hai nguyên nhân.
2. Thiết kế backup đạt RPO/RTO và **chứng minh** được bằng một lần restore thật.
3. Lập kế hoạch nâng cấp có đường quay lại, và biết vì sao "đổi lại tag image" chưa chắc là rollback.

Bài chịu trách nhiệm I11, I13, I14 trong [ma trận roadmap](roadmap.md). Metric và default lấy từ source **v25.8.1.5101-lts**.

Hai thuật ngữ:

- **RPO** (Recovery Point Objective): được phép mất tối đa bao nhiêu dữ liệu, tính theo thời gian. RPO 1 giờ nghĩa là chấp nhận mất dữ liệu của tối đa 1 giờ gần nhất.
- **RTO** (Recovery Time Objective): phải khôi phục xong trong bao lâu, tính tới lúc dịch vụ **chạy đúng**, không phải lúc process khởi động.

Ba tín hiệu thường bị nhầm là một: "replica còn sống", "query trả kết quả" và "backup tạo xong". Không tín hiệu nào chứng minh hai tín hiệu kia.

## 1. Replication – ReplicatedMergeTree

### 1.1 How Replication Works

Cơ chế nằm ở [cluster internals](clickhouse_cluster_internals.md) và [write path mục 6](clickhouse_write_consistency.md#6-replication-uong-i-qua-keeper). Nguyên tắc khi có sự cố: **ghi lại hiện trạng trước khi hành động**. Lưu `system.replicas`, `system.replication_queue` và log lỗi, rồi mới restart. Restart xóa mất bằng chứng về trạng thái queue và session.

### 1.2 ReplicatedMergeTree Setup

```sql
CREATE TABLE events ON CLUSTER prod
(
    tenant_id UInt32, event_time DateTime('UTC'), amount Decimal(18,2)
)
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/events', '{replica}')
PARTITION BY toYYYYMM(event_time)
ORDER BY (tenant_id, event_time);
```

- Tham số 1 là **đường dẫn trong Keeper**. Mọi replica của **cùng shard** phải dùng cùng đường dẫn; `{shard}` được thay bằng macro trên từng server.
- Tham số 2 là **tên replica**, khác nhau trên mỗi server (`{replica}`).
- Hai bảng **khác nhau** không được dùng chung đường dẫn Keeper, dù schema giống hệt.

Lưu lại cho mỗi cluster: DDL, macros, cấu hình `remote_servers`, địa chỉ Keeper, và effective settings. Nguồn: [replication reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication). Môi trường thử nghiệm: [compose lab](labs/compose.yaml).

### 1.3 Replication Status & Lag

```sql
-- Mỗi bảng replicated trên node này
SELECT database, table, is_readonly, is_session_expired,
       queue_size, inserts_in_queue, merges_in_queue,
       absolute_delay, active_replicas, total_replicas
FROM system.replicas
ORDER BY absolute_delay DESC;

-- Việc đang chờ, và vì sao lỗi
SELECT database, table, type, create_time, num_tries, last_exception, postpone_reason
FROM system.replication_queue
ORDER BY create_time
LIMIT 30;
```

| Quan sát | Nguyên nhân thường gặp | Hướng xử lý |
|---|---|---|
| `inserts_in_queue` cao, `last_exception` lỗi mạng | Không fetch được part từ replica khác | Kiểm tra mạng, cổng interserver 9009, DNS |
| `merges_in_queue` cao, đĩa bận | Merge không theo kịp | Giảm tải ghi; kiểm tra I/O |
| `num_tries` rất lớn ở một entry | Một part hỏng hoặc thiếu ở mọi nơi | Đọc `last_exception`; có thể cần xử lý part đó riêng |
| `is_session_expired = 1` | Mất session Keeper | Xem mục 1.4 |

`absolute_delay` đo độ trễ **giữa các replica**. Nó không đo độ trễ từ lúc commit ở SQL Server tới lúc query thấy được. Queue rỗng cũng không chứng minh nguồn vẫn đang gửi đủ dữ liệu. Nguồn: [system.replicas](https://clickhouse.com/docs/reference/system-tables/replicas), [system.replication_queue](https://clickhouse.com/docs/reference/system-tables/replication_queue).

### 1.4 Handling Readonly Mode

Bảng chuyển `is_readonly = 1` khi mất session Keeper ([cluster mục 4](clickhouse_cluster_internals.md#4-mat-session-keeper-bang-chuyen-readonly)). Thứ tự chẩn đoán:

1. **Keeper có majority không?** Kiểm tra leader và follower trên từng node Keeper.
2. **Server này có kết nối được Keeper không?** Xem mạng, DNS, TLS và log lỗi Keeper của server.
3. **Đĩa có đầy không?** Đĩa đầy cũng có thể làm bảng không ghi được.
4. **Metadata có bị mất không?** Chỉ khi Keeper **thật sự mất** metadata của bảng (ví dụ ensemble được dựng lại từ đầu) thì mới dùng `SYSTEM RESTORE REPLICA`.

**Không** xóa part local hay cây thư mục trong Keeper để "chữa" readonly. Làm vậy có thể khiến replica quên lịch sử part, hoặc tải lại toàn bộ dữ liệu từ replica khác.

## 2. Sharding & Distributed Tables

<span id="21-distributed-engine"></span>
<span id="22-sharding-key-design"></span>
<span id="23-insert-behavior"></span>

Cơ chế định tuyến và ghi qua Distributed nằm ở [cluster mục 5–6](clickhouse_cluster_internals.md#5-oc-phan-tan-u-du-lieu-va-moi-toi-au). Phần vận hành:

```sql
-- Topology đang hiệu lực (sau khi merge config)
SELECT cluster, shard_num, replica_num, host_name, port, is_local
FROM system.clusters WHERE cluster = 'prod';

-- Hàng đợi ghi chưa gửi tới shard (trên initiator)
SELECT database, table, data_files, formatReadableSize(data_compressed_bytes) AS pending,
       error_count, last_exception
FROM system.distribution_queue;

-- So số dòng giữa các node
SELECT hostName() AS node, table, sum(rows) AS physical_rows
FROM clusterAllReplicas('prod', system.parts)
WHERE active AND database = 'analytics'
GROUP BY node, table ORDER BY table, node;
```

- `physical_rows` là số dòng vật lý. Với `ReplacingMergeTree` thì con số này không bằng số entity mới nhất.
- `distribution_queue` có dữ liệu nghĩa là INSERT đã OK nhưng shard chưa nhận ([write path mục 7](clickhouse_write_consistency.md#7-ghi-qua-bang-distributed)).
- **Thiết kế sharding key:** `rand()` chia đều nhưng mất khả năng JOIN local. Khóa nghiệp vụ (`tenant_id`, `user_id`) giữ dữ liệu liên quan cùng shard, nhưng tenant lớn tạo shard nóng. Một cách phổ biến là `cityHash64(tenant_id, user_id)`.

## 3. ON CLUSTER – Distributed DDL

```sql
SELECT entry, host, port, status, exception_code, query_create_time
FROM system.distributed_ddl_queue
WHERE query_create_time > now() - INTERVAL 1 HOUR
ORDER BY query_create_time DESC;
```

Initiator chờ tối đa 180 giây (`distributed_ddl_task_timeout`). Timeout **không** phải rollback: host chưa xong vẫn tiếp tục ở nền ([cluster mục 6.2](clickhouse_cluster_internals.md#62-on-cluster-khong-phai-ong-thoi)). Nguồn: [distributed_ddl_queue](https://clickhouse.com/docs/reference/system-tables/distributed_ddl_queue).

**Khi DDL timeout:** (1) lưu `entry` (ID của task); (2) xem host nào đã xong, host nào lỗi, host nào còn chạy; (3) với host lỗi, đọc `exception_code`; (4) kiểm tra schema thật trên từng node bằng `SHOW CREATE TABLE` qua `clusterAllReplicas`. Chạy lại một DDL không idempotent (ví dụ `RENAME`) có thể tạo lỗi mới. `IF NOT EXISTS` giúp chạy lại an toàn hơn, nhưng không chứng minh mọi node đã có **cùng** schema.

## 4. Backup & Recovery

### 4.1 BACKUP / RESTORE (v22.4+)

Tên mục giữ để các liên kết cũ không gãy. Baseline của topic là 25.8.

```sql
-- Backup đầy đủ
BACKUP TABLE analytics.events TO S3('https://bucket.s3.amazonaws.com/ch/events_full', '<key>', '<secret>');

-- Backup gia tăng: chỉ lưu part mới so với bản full
BACKUP TABLE analytics.events TO S3('https://bucket.s3.amazonaws.com/ch/events_inc_1', '<key>', '<secret>')
SETTINGS base_backup = S3('https://bucket.s3.amazonaws.com/ch/events_full', '<key>', '<secret>');

-- Restore sang tên KHÁC để đối soát, không ghi đè bảng đang chạy
RESTORE TABLE analytics.events AS analytics.events_restored
FROM S3('https://bucket.s3.amazonaws.com/ch/events_inc_1', '<key>', '<secret>');

-- Tiến độ và lỗi
SELECT id, name, status, error, start_time, end_time FROM system.backups ORDER BY start_time DESC;
```

**Backup gồm gì:** part dữ liệu (đọc từ snapshot các part đang Active) và DDL. Part bất biến, nên backup không cần dừng ghi. Dữ liệu insert **sau** thời điểm backup lấy danh sách part sẽ không có trong backup. Nguồn: [backup overview](https://clickhouse.com/docs/concepts/features/backup-restore/overview), [backup to disk](https://clickhouse.com/docs/concepts/features/backup-restore/local-disk).

**Backup gia tăng là một chuỗi.** Bản `inc_3` cần `inc_2`, `inc_1` và bản `full`. Mất bản full, hoặc mất khóa truy cập bucket, thì cả chuỗi vô dụng. Chính sách giữ backup phải giữ trọn chuỗi.

**Backup không tự chứa:** user và quyền (phải backup riêng, hoặc dùng `BACKUP ... ALL` theo hỗ trợ của phiên bản), cấu hình server, vị trí đọc của Kafka/CDC tại cùng thời điểm. Muốn restore rồi replay tiếp từ Kafka, phải ghi lại **offset nguồn tương ứng** với thời điểm backup.

[Lab S06](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) trên 25.8.1.5101 ([06_backup.sql](labs/06_backup.sql)): restore sang bảng mới ra 2 dòng, tổng 30, trong khi bảng live đã đổi thành 120. Kết quả đúng tại thời điểm backup.

**Quy trình chứng minh RTO:**

```text
1. Ghi lại phiên bản, DDL, thời điểm backup, offset nguồn
2. Backup → kiểm tra status = BACKUP_CREATED; lưu kích thước, thời gian
3. Restore vào môi trường RIÊNG → đo thời gian
4. Đối soát: số dòng, tổng tiền theo ngày, quyền truy cập, MV và dictionary phụ thuộc
5. Replay nguồn từ offset đã ghi → đối soát với nguồn
6. RTO = tổng thời gian bước 3–5. Chỉ chuyển traffic khi bước 4–5 đạt
```

Backup nằm **cùng đĩa hoặc cùng máy** với dữ liệu thì không bảo vệ khỏi mất máy. Đích backup phải ở vùng lỗi (failure domain) khác.

### 4.2 FREEZE – Hardlink Snapshot

`ALTER TABLE events FREEZE PARTITION 202612` tạo **hardlink** của các part vào thư mục `shadow/`. Lệnh xong gần như ngay lập tức, không tốn dung lượng thêm lúc đầu. Nhưng nó:

- Nằm **cùng đĩa**: mất đĩa thì mất cả snapshot.
- Không tự upload đi đâu.
- Không có DDL, user hay cấu hình.
- Giữ part cũ sống mãi tới khi xóa `shadow/`, nên đĩa đầy dần khi part gốc bị merge.

FREEZE là **nguyên liệu** cho một công cụ backup (copy `shadow/` đi nơi khác), không phải backup hoàn chỉnh. Nguồn: [FREEZE PARTITION](https://clickhouse.com/docs/reference/statements/alter/partition).

### 4.3 clickhouse-backup Tool

`clickhouse-backup` là công cụ mã nguồn mở bên ngoài, dựa trên FREEZE, có upload và retention. Nếu dùng: ghim phiên bản công cụ, đọc tương thích với phiên bản ClickHouse, và **thử restore định kỳ**. Lab của topic chỉ kiểm chứng backup native (mục 4.1); công cụ ngoài chưa có bằng chứng chạy thật.

### 4.4 Replica không phải backup

| Sự cố | Replica cứu được? | Backup cứu được? |
|---|---|---|
| Một máy chết | **Có** | Có, nhưng chậm hơn |
| `DROP TABLE ... ON CLUSTER`, `TRUNCATE`, `DROP PARTITION` nhầm | **Không**: lệnh được thực hiện hoặc sao chép trên mọi replica | Có |
| `DROP TABLE` thường trên **một** node | Có: chỉ node đó mất bảng, replica khác còn dữ liệu (mục 8, câu 1) | Có |
| `DELETE` sai điều kiện | Không | Có |
| Pipeline ghi dữ liệu sai 3 ngày | Không | Có, nếu backup đủ cũ, cộng replay có chọn lọc |
| Ransomware hoặc mất cả datacenter | Không, nếu cùng nơi | Có, nếu backup ở nơi khác và không bị xóa theo |

## 5. ALTER & Mutations

<span id="51-schema-changes"></span>
<span id="52-mutations-updatedelete"></span>
<span id="53-column-codec-changes"></span>

Lệnh nào chỉ đổi metadata, lệnh nào viết lại dữ liệu, và các giới hạn mutation nằm ở [lifecycle mục 3](clickhouse_lifecycle_internals.md#3-mutation-alter-update-va-alter-delete). Phần vận hành:

```sql
-- Mutation đang chạy hoặc lỗi
SELECT database, table, mutation_id, command, parts_to_do, is_done, latest_fail_reason
FROM system.mutations WHERE NOT is_done;

-- Dừng một mutation (part đã viết lại thì giữ nguyên, không hoàn tác)
KILL MUTATION WHERE database = 'analytics' AND mutation_id = '0000000042';
```

**Dự trù dung lượng trước thay đổi lớn:**

```text
Đỉnh dung lượng ≈ dữ liệu hiện tại
                + part mới đang viết (tới cỡ phần bị mutation chạm tới)
                + part Outdated chờ dọn (tới 8 phút)
                + snapshot shadow/ hoặc backup local (nếu có)
                + dữ liệu mới ghi vào trong lúc chạy
```

Bảng 1 TB mà đổi kiểu một cột chiếm 30% dung lượng thì có thể cần thêm khoảng 300 GB **trong lúc chạy**. Đặt điều kiện dừng trước (ví dụ đĩa còn dưới 15% thì `KILL MUTATION`), và có sẵn bản DDL và dữ liệu gốc để dựng lại.

## 6. System Tables – Observability

| Câu hỏi | Bảng chính | Lưu ý |
|---|---|---|
| Query nào chậm, đọc gì, dùng bao nhiêu RAM? | `system.query_log` (`ProfileEvents`) | Ghi trễ vài giây; mỗi node một log |
| Đang chạy gì ngay lúc này? | `system.processes` | Mất khi query xong |
| Part có quá nhiều không? | `system.parts`, `system.part_log` | `part_log` bật sẵn trong `config.xml` mặc định; kiểm tra lại nếu dùng config tùy chỉnh |
| Merge và mutation đang làm gì? | `system.merges`, `system.mutations` | |
| Replica trễ không? | `system.replicas`, `system.replication_queue` | |
| Async insert có lỗi không? | `system.asynchronous_insert_log` | Lỗi khi `wait=0` chỉ thấy ở đây |
| Lỗi nào hay xảy ra? | `system.errors` | Đếm theo mã lỗi từ lúc server khởi động |
| Backup ra sao? | `system.backups` | |
| DDL phân tán tới đâu? | `system.distributed_ddl_queue` | |

**Mẫu ghi sự cố:** query ID hoặc event ID; thời gian kèm múi giờ; node và phiên bản; phạm vi (một bảng, một shard hay toàn hệ thống); hai giả thuyết và phép thử phân biệt; hành động và kết quả. Chi tiết chẩn đoán query nằm ở [query execution mục 7](clickhouse_query_execution.md#7-chan-oan-oc-nhieu-hay-xu-ly-nang). Thiết kế giám sát chung nằm ở topic [observability](../prometheus_grafana/roadmap.md).

## 7. Monitoring – Prometheus & Grafana

<span id="71-prometheus-exporter"></span>
<span id="72-key-metrics-to-alert-on"></span>
<span id="73-useful-queries-for-dashboard"></span>

### Bật endpoint

ClickHouse có sẵn endpoint Prometheus, nhưng **tắt theo mặc định** (khối `<prometheus>` bị comment trong [config.xml](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/programs/server/config.xml)). Bật bằng:

```xml
<prometheus>
    <endpoint>/metrics</endpoint>
    <port>9363</port>
    <metrics>true</metrics>                     <!-- system.metrics: giá trị tức thời -->
    <events>true</events>                       <!-- system.events: bộ đếm tăng dần -->
    <asynchronous_metrics>true</asynchronous_metrics>
</prometheus>
```

Cổng này không có xác thực riêng. Giới hạn truy cập bằng mạng hoặc firewall.

### Metric nên cảnh báo

| Metric | Nguồn | Ý nghĩa | Gợi ý cảnh báo |
|---|---|---|---|
| `MaxPartCountForPartition` | asynchronous_metrics | Số part lớn nhất trong một partition | Tiến gần `parts_to_delay_insert` (1.000) |
| `DelayedInserts` | metrics | Số INSERT đang bị làm chậm | > 0 kéo dài |
| `RejectedInserts` | events (bộ đếm) | INSERT bị từ chối vì too many parts | `rate` > 0 |
| `ReadonlyReplica` | metrics | Số bảng replicated đang readonly | > 0 |
| `ReplicasMaxAbsoluteDelay` | asynchronous_metrics | Độ trễ replica lớn nhất (giây) | Vượt ngưỡng freshness của bạn |
| `ReplicasMaxQueueSize` | asynchronous_metrics | Hàng đợi replication lớn nhất | Tăng liên tục |
| `NumberOfDetachedParts` | asynchronous_metrics | Part bị tách ra (thường do hỏng) | > 0 thì cần xem |
| `DistributedFilesToInsert` | metrics | File chờ gửi qua Distributed | Tăng liên tục |
| `DuplicatedInsertedBlocks` | events | Block bị dedup khi retry | Tăng đột biến: có thể đang retry nhiều |

Tên metric lấy từ source (`CurrentMetrics.cpp`, `ProfileEvents.cpp`, `ServerAsynchronousMetrics.cpp` ở tag v25.8.1.5101-lts).

**Đặt ngưỡng từ baseline.** Đo một tuần bình thường trước, rồi đặt ngưỡng theo yêu cầu freshness và tốc độ ghi. "Queue > 100 là sự cố" không có nghĩa gì nếu không biết bình thường queue bao nhiêu. Ngoài metric hệ thống, nên có **probe đúng dữ liệu**: định kỳ ghi một dòng có đánh dấu rồi đo thời gian tới lúc query thấy được.

### Upgrade và đường quay lại

**Trước khi nâng cấp:**

1. Ghim phiên bản nguồn và đích. Đọc changelog của **mọi** bản ở giữa: các mục "Backward Incompatible Change" và setting đổi default.
2. Đặt `compatibility = '<phiên bản cũ>'` (ví dụ `'24.8'`) trong profile để bản mới giữ các default của bản cũ, rồi gỡ dần sau khi đã kiểm tra.
3. Thử trên bản sao: restore backup, chạy query thật, so kết quả; kiểm tra MV, projection và aggregate state đọc được.

**Khi nâng cấp cuốn chiếu (rolling):** có giai đoạn các node chạy hai phiên bản khác nhau. Nâng cấp từng replica một, chờ replica đó bắt kịp (`absolute_delay` về 0), rồi mới sang replica tiếp. Nguồn: [upgrade guidance](https://clickhouse.com/docs/operations/update).

**Rollback không đơn giản.** Bản mới có thể ghi part hoặc metadata theo định dạng bản cũ không đọc được. "Đổi lại tag image" chỉ an toàn nếu chưa có dữ liệu nào được ghi bằng định dạng mới. Nếu chưa chứng minh được downgrade, đường quay lại thật sự là: restore backup đã chụp **trước** khi nâng cấp sang cluster bản cũ, rồi replay nguồn từ offset tương ứng. Đo RPO/RTO của đường này trước khi bắt đầu.

## 8. Tự giảng và tình huống mới

**Bước 1.** Đóng bài. Giải thích cho đồng nghiệp vì sao "có 3 replica" không thay được backup, dùng bảng ở mục 4.4.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Replica ở mục 1, backup ở mục 4, mutation ở mục 5, giám sát ở mục 7.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** một kỹ sư chạy `DROP TABLE events` trên một replica của bảng `ReplicatedMergeTree`. Replica còn lại có cứu được dữ liệu không?
2. **Bác bỏ:** "`system.backups` báo `BACKUP_CREATED`, nên RTO đã đạt."
3. **Đổi điều kiện:** backup local lưu trên đĩa thứ hai của cùng máy. Máy cháy nguồn. RPO thực tế là bao nhiêu?
4. **Chẩn đoán:** cảnh báo `ReplicasMaxAbsoluteDelay` tăng dần trong lúc một mutation lớn đang chạy. Hai giả thuyết và cách phân biệt?
5. **Quyết định:** cần nâng cấp từ 24.8 lên 25.8 cho cluster 2 shard × 2 replica. Lập kế hoạch có điều kiện dừng.

??? note "Đối chiếu sau khi tự làm"

    1. **Tùy cách drop.** `DROP TABLE` trên một replica chỉ xóa bảng ở **node đó**, và xóa replica đó khỏi metadata Keeper; replica kia vẫn còn dữ liệu. Nhưng `DROP TABLE ... ON CLUSTER`, `TRUNCATE` hay `DELETE` thì được sao chép sang mọi replica, và chỉ backup mới cứu được. Bài học: phân quyền DDL chặt và luôn có backup, không trông vào replica.
    2. **Sai.** `BACKUP_CREATED` chỉ chứng minh file backup đã ghi xong. RTO chỉ được chứng minh khi **restore** vào môi trường riêng, **đối soát** dữ liệu, quyền truy cập và phụ thuộc, và **đo thời gian** toàn bộ quy trình. Backup chưa từng restore thử thì xem như chưa có.
    3. Backup cháy cùng máy, nên RPO là **toàn bộ dữ liệu của node đó**, trừ khi replica ở máy khác còn sống. Nếu đó là node duy nhất thì mất hết. Backup phải nằm ở failure domain khác: object storage ở vùng khác, hoặc tối thiểu là máy khác.
    4. **Giả thuyết A:** mutation chiếm I/O đĩa, nên fetch và merge của replication bị chậm. Bằng chứng: `system.merges` có mutation lớn đang chạy, `OSWriteBytes` cao, và `replication_queue` có entry `GET_PART` chờ với `postpone_reason` liên quan tới tài nguyên. **Giả thuyết B:** vấn đề ở Keeper hoặc mạng. Bằng chứng: `last_exception` có lỗi Keeper hay timeout mạng, `is_session_expired`. Phân biệt: nếu tạm dừng mutation (`KILL MUTATION`, chấp nhận chạy lại sau) mà độ trễ giảm thì là A. Điều kiện dừng: độ trễ vượt SLA freshness, hoặc đĩa còn dưới 15%.
    5. Kế hoạch gợi ý: (a) đọc changelog 24.9 tới 25.8, liệt kê thay đổi không tương thích và default đổi; (b) backup đầy đủ, ghi offset nguồn; (c) restore sang cluster thử, nâng cấp, chạy bộ query hồi quy, so kết quả; (d) đặt `compatibility = '24.8'` trong profile lúc đầu; (e) nâng cấp **một replica mỗi shard**, chờ `absolute_delay` về 0 và kiểm tra query, rồi tới replica còn lại; (f) điều kiện dừng: lỗi query mới, độ trễ vượt SLA, `ReadonlyReplica` > 0; (g) đường lui: nếu dừng khi mới nâng một replica, đưa traffic về replica cũ; nếu đã nâng hết, đường lui là restore backup bước (b) sang cluster bản cũ rồi replay từ offset. Đo thời gian đường lui này trên môi trường thử trước.

    **Bước 4.** Viết lại kế hoạch backup cho hệ thống của bạn: đích, chuỗi gia tăng, khóa truy cập, offset nguồn, và lịch restore thử. Sau đó thêm một biến thể: đổi schema giữa hai lần backup. Tìm xem restore còn thiếu bước nào.

**Bài quyết định:** query vẫn chạy nhưng replication queue tăng trong lúc một mutation lớn chạy. So các phương án: dừng mutation, giảm tải ghi, giảm số query đồng thời, hoặc thêm tài nguyên. Nêu tác động lên freshness và tính đúng, bằng chứng phân biệt I/O với vấn đề điều phối, và tiêu chí dừng hoặc đối soát. Không restart toàn cluster trước khi đo.
