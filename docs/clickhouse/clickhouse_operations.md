---
title: "ClickHouse operations — chẩn đoán, backup, restore và upgrade"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Self-managed 25.8; native restore/replica lag lab trên 25.8.1.5101; upgrade/power/disk loss chưa nghiệm thu"
source_count: 8
---

# ClickHouse Operations

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [cluster internals](clickhouse_cluster_internals.md), [lifecycle](clickhouse_lifecycle_internals.md).

Bài I11, I13–I14 chọn hành động dựa vào bằng chứng. **RPO** là mức dữ liệu có thể chấp nhận mất theo thời gian/cut; **RTO** là thời gian cần khôi phục dịch vụ đủ đúng. Replica còn sống, query trả thành công và backup tạo xong là ba tín hiệu khác nhau.

## 1. Replication – ReplicatedMergeTree

### 1.1 How Replication Works

Cơ chế/ACK/Keeper canonical ở [cluster](clickhouse_cluster_internals.md). Khi incident, ghi rõ phạm vi một bảng/shard/replica hay toàn service; đừng restart tất cả node trước khi lưu queue, lỗi và phần dữ liệu đã query-visible.

### 1.2 ReplicatedMergeTree Setup

Lưu DDL và macros/path/replica name, topology, Keeper endpoints, authentication và effective settings. Hai replica của cùng bảng cần nhận diện cùng replicated table nhưng có replica identity khác. Không reuse Keeper path cho hai bảng khác chỉ vì schema giống nhau. [Replication reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication) là nguồn cấu hình; [compose lab](labs/compose.yaml) là môi trường riêng.

### 1.3 Replication Status & Lag

```sql
SELECT database, table, is_readonly, is_session_expired,
       queue_size, absolute_delay, total_replicas, active_replicas
FROM system.replicas;
SELECT database, table, type, num_tries, last_exception
FROM system.replication_queue
ORDER BY create_time LIMIT 30;
```

Lag có thể do network/fetch/merge/disk hoặc coordination. `absolute_delay` là metric implementation, không thay độ trễ commit SQL Server → query đúng; queue rỗng cũng không chứng minh source còn phát đủ dữ liệu. Nguồn: [replicas](https://clickhouse.com/docs/reference/system-tables/replicas), [replication_queue](https://clickhouse.com/docs/reference/system-tables/replication_queue).

### 1.4 Handling Readonly Mode

Đối chiếu Keeper session/majority, network/DNS/TLS, disk và metadata/log lỗi trước. Chỉ thực hiện recovery metadata theo runbook đúng loại hỏng và bản backup đã có; không xóa local parts hoặc Keeper subtree để “đỡ readonly”. Có thể mất dữ liệu hoặc làm cluster nhận diện sai lịch sử. Lệnh force restore không phải bước đầu cho mọi incident.

## 2. Sharding & Distributed Tables

<span id="21-distributed-engine"></span>
<span id="22-sharding-key-design"></span>
<span id="23-insert-behavior"></span>


Dùng `system.clusters` để đọc topology đã cấu hình và `system.distribution_queue` để đọc backlog gửi. `system.parts` không có một cột `shard_num` tự sinh cho mọi query local; muốn so các shard cần query từng node hoặc dùng cluster function và gắn hostname/identity rõ.

```sql
SELECT hostName(), database, table, sum(rows) AS physical_rows
FROM system.parts WHERE active AND database LIKE 'knowledge_clickhouse%'
GROUP BY hostName(), database, table;
```

Số physical rows không là số entity latest của ReplacingMergeTree. Distributed queue có thể còn dữ liệu sau ACK; xem setting foreground/fsync tại [cluster](clickhouse_cluster_internals.md). Không suy default từ tên setting legacy trong ví dụ cũ.

## 3. ON CLUSTER – Distributed DDL

Theo dõi từng host/task/status/error trong `system.distributed_ddl_queue`, kiểm tra `DESCRIBE` schema trên từng node. Không lọc một chuỗi trạng thái tự đoán như `ERROR` nếu enum/schema thực tế khác; đọc `DESCRIBE TABLE system.distributed_ddl_queue` trên build. Nguồn: [distributed_ddl_queue](https://clickhouse.com/docs/reference/system-tables/distributed_ddl_queue).

Timeout → lưu task ID và quan sát node đã/chưa thực hiện → hoàn tất hoặc sửa theo migration plan. Chạy lại DDL không idempotent tùy ý có thể tạo lỗi khác; điều kiện IF EXISTS/IF NOT EXISTS không xác nhận mọi node đã cùng schema.

## 4. Backup & Recovery

### 4.1 BACKUP / RESTORE (v22.4+)

Tên mục giữ để điều hướng từ bản cũ; baseline topic là 25.8, không dùng nhãn lịch sử này làm bảo đảm mọi feature backup ở mọi release. Native backup chọn objects/cut/đích, lưu dữ liệu và metadata theo hợp đồng. Incremental cần giữ base chain; mất base/credential/key có thể làm backup sau vô dụng. Nguồn: [backup overview](https://clickhouse.com/docs/concepts/features/backup-restore/overview), [backup to disk](https://clickhouse.com/docs/concepts/features/backup-restore/local-disk).

```sql
-- Chỉ trong container lab có disk 'backups' đã cấu hình.
BACKUP TABLE knowledge_clickhouse_lifecycle.mutable TO Disk('backups', 't01-mutable.zip');
RESTORE TABLE knowledge_clickhouse_lifecycle.mutable AS knowledge_clickhouse_lifecycle.restored
FROM Disk('backups', 't01-mutable.zip');
```

[06_backup.sql](labs/06_backup.sql) dùng tên mới và đối chiếu row/tổng; không overwrite bảng live. Một backup cục bộ cùng disk/node có thể giúp rollback dữ liệu nhưng không bảo vệ mất cả thiết bị; production cần failure domain khác, quyền/retention và thử restore.

Quy trình nghiệm thu: manifest/version + source cut → backup artifact/hash/chain → restore đích riêng → kiểm tra DDL/row/aggregate/permissions/dependencies → đo thời gian đủ đúng → chỉ cutover nếu đạt. With CDC, ghi connector/source position và khả năng replay; copy một bảng CH không tự checkpoint Flink/Kafka cùng cut.

### 4.2 FREEZE – Hardlink Snapshot

FREEZE giữ một snapshot theo cơ chế filesystem/table, không tự upload, không mặc nhiên có đủ DDL/access/Keeper/config và không bảo vệ việc mất volume chứa hardlink. Cần copy/retention/restore protocol riêng. Không copy file part đang đổi trạng thái hoặc xóa thư mục dữ liệu bằng tay để làm lab. Nguồn: [FREEZE PARTITION](https://clickhouse.com/docs/reference/statements/alter/partition).

### 4.3 clickhouse-backup Tool

Công cụ ngoài core có release/config/compatibility riêng. Nếu chọn, pin artifact và đọc nguồn của nhà phát triển, so restore với native backup; không chạy image không pin hay coi tên “backup” là chứng minh khôi phục được. Topic hiện cung cấp native restore lab; adapter ngoài chưa có runtime evidence và không nằm trong nghiệm thu native lab.

## 5. ALTER & Mutations

<span id="51-schema-changes"></span>
<span id="52-mutations-updatedelete"></span>
<span id="53-column-codec-changes"></span>


ADD/DEFAULT metadata, rewrite type/codec, materialize index/projection và UPDATE/DELETE có chi phí/lifecycle khác nhau. Theo dõi mutation/merge/free space theo [lifecycle](clickhouse_lifecycle_internals.md). Killed mutation hoặc client timeout không tự undo phần đã thực hiện. Giữ baseline DDL/data/cut để rebuild nếu cần.

Mô hình disk: part nguồn + kết quả tạm + backup/shadow + growth khi ingest cùng tồn tại. Một bảng đang dùng 100 đơn vị không chứng minh thêm 10 đơn vị là đủ cho mọi rewrite. Đo peak và đặt stop condition trước thay đổi lớn.

## 6. System Tables – Observability

| Cần phân biệt | Quan sát | Giới hạn |
|---|---|---|
| Pruning kém / cache / CPU | EXPLAIN, query_log/ProfileEvents, IO/CPU metrics | Query log không bằng physical disk counters |
| Ghi vụn / merge thiếu tài nguyên | parts/part_log/merges, insert rate, disk IO | Active parts không là số request |
| Source không phát / replica lag | source progress + Kafka/Flink + replicas | CH lag đơn lẻ không bao phủ E2E |
| DDL chưa xong / sai schema | distributed_ddl_queue, SHOW CREATE từng node | Một node đúng không chứng minh cả cluster |
| Mutation/TTL debt | mutations/merges/parts/DDL | Accepted khác finished; TTL không là hard deadline |
| Backup có / restore được | backups/log + restore đối soát | Replica không thay backup |

Mọi incident nên có query/event ID, thời gian/timezone, node/build, scope, hai giả thuyết và phép phân biệt. Xem [query execution](clickhouse_query_execution.md) và topic [observability](../prometheus_grafana/roadmap.md); không mở dashboard mọi metric mà không câu hỏi.

## 7. Monitoring – Prometheus & Grafana

<span id="71-prometheus-exporter"></span>
<span id="72-key-metrics-to-alert-on"></span>
<span id="73-useful-queries-for-dashboard"></span>


Exporter/endpoint chỉ là đường đưa số đo ra; auth/network, scrape/cardinality, retention, reset/missing sample và alert window phải có thiết kế. Dùng rate/backlog/age và correctness probe theo SLO, không chỉ CPU. Chốt mức baseline của workload trước đặt ngưỡng; tránh các “queue > 100 là incident” không có arrival/capacity.

### Upgrade và đường quay lại

Pin from/to build, kiểm tra release notes/settings/schema/projections/aggregate-state/backup compatibility, thử restore/replay trên copy. Rolling upgrade tạo mixed-version window nên cần hợp đồng tương thích; binary downgrade không bảo đảm undo metadata/data format đã đổi. Nguồn: [upgrade guidance](https://clickhouse.com/docs/operations/update).

Nếu chưa chứng minh downgrade, đường quay lại có thể là phục hồi bản backup cũ sang cluster cũ và replay theo fence, với RPO/RTO được đo. Không hứa “chỉ đổi tag image là rollback” cho mọi migration.

## 8. Tự giảng và tình huống mới

Tự giảng replica khác backup ở đâu; đọc lại mục 1/4 nếu vướng. Dự đoán DROP nhầm bảng được replicate; bác bỏ “backup thành công nên RTO đã đạt”; biến thể mất node có cả data lẫn local backup.

??? note "Đối chiếu sau khi tự làm"

    Replication có thể lan cả lỗi thao tác; restore và đối soát mới chứng minh RTO trong môi trường đã đo. Local backup cùng failure domain có thể cùng mất. Viết lại kế hoạch với đích backup khác, quyền/keys/chain và source replay; thêm trường hợp đổi schema để tìm phần restore còn thiếu.

Bài quyết định: query vẫn phục vụ nhưng replica queue tăng trong lúc mutation lớn. So dừng mutation, giảm ingest, giảm query concurrency hoặc thêm tài nguyên; nêu tác động freshness/correctness, bằng chứng phân biệt IO với coordination và tiêu chí dừng/đối soát. Không chọn restart toàn cluster trước đo.
