---
title: "ClickHouse cluster internals — routing, replication, Keeper và ranh giới ACK"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "ReplicatedMergeTree + Distributed self-managed; default đối chiếu source v25.8.1.5101-lts; lab C01–C03 trên 25.8.1.5101; multi-shard, network fault và Cloud chưa nghiệm thu"
source_count: 13
---

# ClickHouse cluster internals — routing, replication, Keeper và ranh giới ACK

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [fundamentals](clickhouse_fundamentals.md), [write path](clickhouse_write_consistency.md).

**Bài này dành cho ai:** người sắp vận hành hoặc thiết kế ClickHouse trên nhiều máy, và cần trả lời được: máy nào chết thì còn ghi được không, còn đọc được không, và đọc có đủ dữ liệu không.

**Học xong bạn làm được:**

1. Vẽ được ai giữ dữ liệu, ai giữ metadata, ai điều phối trong một cluster có shard, replica và Keeper.
2. Với từng kiểu lỗi (mất một replica, mất một Keeper, mất majority Keeper, mất initiator), dự đoán ghi và đọc còn hoạt động thế nào.
3. Chọn cấu hình đọc và ghi theo yêu cầu: đủ dữ liệu, mới nhất, hay luôn trả lời được.

Bài chịu trách nhiệm I03, I08–I11, I14 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts**. Mô hình là self-managed; ClickHouse Cloud khác ở mục 7.

## 1. Bốn vai trò và ba chức năng không thay thế nhau

```text
                          client
                            │
                   initiator (node nhận query)
                    + bảng Distributed
              ┌─────────────┴─────────────┐
          Shard 1                      Shard 2              ← mỗi shard: MỘT PHẦN dữ liệu
     ┌───────┴───────┐            ┌───────┴───────┐
   A1  ⇄ part ⇄  A2             B1  ⇄ part ⇄  B2            ← replica: BẢN SAO trong shard
     ╲             ╱              ╲             ╱
      ╲───────── Keeper ensemble (3 node, Raft) ─────────╱  ← metadata + log điều phối
```

| Vai trò | Giữ gì | Không giữ gì |
|---|---|---|
| **Shard** | Một phần dữ liệu, chia theo sharding key | Bản sao của shard khác |
| **Replica** | Bản đầy đủ của shard đó | Dữ liệu shard khác |
| **Initiator** | Không giữ gì lâu dài; chia query ra các shard và gộp kết quả | — |
| **Keeper** | Tên part, log replication, block_id dedup, hàng đợi DDL | **Byte dữ liệu** |

Ba **chức năng** thường bị nhầm là của nhau:

| Chức năng | Do ai làm | Nếu thiếu |
|---|---|---|
| Sao chép dữ liệu | Engine `ReplicatedMergeTree` của **từng bảng local** | Bảng chỉ có một bản, dù cluster có nhiều node |
| Định tuyến đọc và ghi qua nhiều shard | Engine `Distributed` | Client phải tự gửi tới đúng shard |
| Sao chép **DDL** (CREATE, ALTER) | `ON CLUSTER`, hoặc database engine `Replicated` | Phải chạy DDL trên từng node |

Nguồn: [replicated tables](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication), [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed), [Replicated database](https://clickhouse.com/docs/reference/engines/database-engines/replicated).

**Control plane và data plane:** Keeper là control plane, quyết định ai có part nào và việc gì cần làm. Đường truyền part giữa các replica và đường query là data plane. Mất control plane thì **thay đổi mới bị chặn** (ghi, merge, DDL), nhưng dữ liệu đã có thường vẫn đọc được.

## 2. Keeper

### 2.1 Keeper làm gì

ClickHouse Keeper là dịch vụ điều phối tương thích giao thức ZooKeeper, dùng thuật toán đồng thuận **Raft**. Một ensemble gồm 3 hoặc 5 node. Mọi thay đổi (tạo node, xóa node) phải được **đa số** (majority) xác nhận rồi mới có hiệu lực. Nguồn: [ClickHouse Keeper](https://clickhouse.com/docs/guides/sre/keeper/clickhouse-keeper).

| Ensemble | Majority | Chịu được mất |
|---|---|---|
| 1 node | 1 | 0 node: không có HA |
| 3 node | 2 | 1 node |
| 5 node | 3 | 2 node |

Số chẵn không có lợi: 4 node cần 3 để có majority, nên cũng chỉ chịu mất 1 node như 3 node.

### 2.2 Các default đáng nhớ

Theo [CoordinationSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Coordination/CoordinationSettings.cpp) và [ZooKeeperConstants.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Common/ZooKeeper/ZooKeeperConstants.h):

| Setting | Default | Ý nghĩa |
|---|---|---|
| `heart_beat_interval_ms` | 500 ms | Leader gửi heartbeat cho follower |
| `election_timeout_lower/upper_bound_ms` | 1.000 – 2.000 ms | Follower không nghe leader trong khoảng này thì đòi bầu leader mới |
| Session timeout phía client | 30.000 ms | ClickHouse server mất liên lạc với Keeper quá 30 giây thì session hết hạn |
| Operation timeout | 10.000 ms | Một thao tác với Keeper chờ tối đa 10 giây |
| `force_sync` | `true` | **Fsync mỗi thay đổi** trong Raft log |

Dòng cuối đáng chú ý: Keeper fsync từng thay đổi metadata, trong khi data part mặc định **không** fsync ([write path mục 3.3](clickhouse_write_consistency.md#33-ok-chua-co-nghia-la-ben-khi-mat-ien)). Metadata nhỏ nhưng phải đúng tuyệt đối. Byte dữ liệu thì lớn và được bảo vệ bằng nhiều replica.

Lab dùng cổng client 9181 và cổng Raft 9234 ([keeper.xml](labs/config/keeper.xml)). Đây là các giá trị thường gặp trong ví dụ cấu hình, không phải giá trị bắt buộc.

### 2.3 Hai loại quorum khác nhau

| | Quorum của Keeper | `insert_quorum` |
|---|---|---|
| Đếm cái gì | Node Keeper xác nhận một thay đổi metadata | **Data replica** đã có part |
| Mục đích | Metadata không bị mất hay mâu thuẫn | Dữ liệu sống sót khi mất một máy ngay sau ACK |
| Mặc định | Luôn bật (Raft) | 0: tắt |

"3 Keeper và 2 data replica" **không** có nghĩa có 5 bản sao của mỗi dòng. Có đúng 2 bản dữ liệu (A1, A2). Keeper chỉ giữ metadata.

## 3. Một INSERT đi qua cluster

Đường đi chi tiết (multi-request tạo block_id, part và log entry `GET_PART`, rồi replica khác fetch qua cổng 9009) đã có ở [write path mục 6](clickhouse_write_consistency.md#6-replication-uong-i-qua-keeper). Tóm tắt góc nhìn cluster:

```text
client → A1: ghi part cục bộ → Keeper (cần majority) → OK
                                          ↓ log
         A2: đọc log → queue → fetch part từ A1 → có dữ liệu
```

Ba hệ quả:

1. **Ghi cần Keeper.** Mất majority Keeper thì INSERT vào bảng replicated thất bại hoặc treo, dù A1 và A2 vẫn sống.
2. **Đọc ngay sau ghi có thể thiếu dữ liệu.** OK đến sau bước của A1; A2 có dữ liệu muộn hơn, tùy độ trễ fetch.
3. **Không có write leader.** Ghi vào A2 cũng được, và A1 sẽ fetch từ A2.

## 4. Mất session Keeper: bảng chuyển readonly

Khi một ClickHouse server mất session Keeper (Keeper chết, mạng đứt, hoặc server bị treo quá 30 giây):

```text
session hết hạn → các bảng Replicated trên server đó: is_readonly = 1
  - INSERT, ALTER, merge mới: lỗi (TABLE_IS_READ_ONLY, hoặc lỗi Keeper)
  - SELECT dữ liệu đã có: vẫn chạy
Keeper trở lại → server tạo session mới → khởi tạo lại trạng thái replica → is_readonly = 0
```

**Trước khi bảng chuyển readonly, INSERT tự retry.** Khi thao tác Keeper lỗi trong lúc INSERT, server thử lại tối đa `insert_keeper_max_retries` = 20 lần, khoảng chờ tăng dần từ 100 ms (`insert_keeper_retry_initial_backoff_ms`) tới 10 s (`insert_keeper_retry_max_backoff_ms`) ([Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp)). Nếu kết nối mất đúng lúc gửi lệnh commit, server kiểm tra lại Keeper xem part đã được đăng ký chưa, rồi mới kết luận. Hệ quả: một INSERT có thể treo hàng chục giây khi Keeper chập chờn, và client có timeout ngắn hơn sẽ thấy **timeout trong khi server vẫn đang thử**. Đây là một cách giải thích cho ca C03, nơi client timeout sau 50 giây khi mất majority.

**Kiểm tra phục hồi phải đủ hai lớp.** [Lab C02/C03](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) gặp lỗi `TOO_FEW_LIVE_REPLICAS` khi Keeper **đã có leader** nhưng data replica **chưa nối lại session**. Vì vậy:

1. Lớp Keeper: ensemble có leader và đủ majority. Lệnh `ruok` trả `imok` chỉ chứng tỏ process còn sống, chưa chứng tỏ có majority.
2. Lớp bảng, trên từng replica:

```sql
SELECT database, table, is_readonly, is_session_expired,
       active_replicas, total_replicas, queue_size, absolute_delay
FROM system.replicas;
```

Chỉ khi `is_readonly = 0`, `is_session_expired = 0` và `active_replicas` đủ thì mới cho ghi lại, và sau đó phải đối soát dữ liệu. Nguồn: [system.replicas](https://clickhouse.com/docs/reference/system-tables/replicas).

**Đừng xóa metadata trong Keeper để "chữa" readonly.** Làm vậy có thể khiến replica quên lịch sử part của chính nó. Khôi phục metadata (`SYSTEM RESTORE REPLICA`) chỉ dùng khi metadata thật sự mất, và theo runbook ở [operations](clickhouse_operations.md).

## 5. Đọc phân tán: đủ dữ liệu và mới tới đâu

### 5.1 Đường đi của một SELECT qua bảng Distributed

```text
1. Initiator phân tích query, gửi phần query tới MỘT replica của MỖI shard
2. Mỗi shard: đọc + lọc + aggregate cục bộ → gửi state trung gian về
3. Initiator: gộp state → kết quả cuối
```

Bước 2 gửi về **state trung gian**, không phải dòng thô. `sum` gửi tổng của từng nhóm, nên mạng chỉ chở lượng dữ liệu tỉ lệ với số nhóm. Đó là lý do GROUP BY phân tán thường rẻ hơn nhiều so với kéo dữ liệu thô về một chỗ.

### 5.2 Chọn replica nào để đọc

| Setting | Default | Ý nghĩa |
|---|---|---|
| `load_balancing` | `random` | Chọn ngẫu nhiên trong các replica có ít lỗi nhất |
| `prefer_localhost_replica` | `true` | Nếu initiator là một replica của shard thì đọc local |
| `max_replica_delay_for_distributed_queries` | 300 giây | Replica trễ hơn mức này bị tránh |
| `fallback_to_stale_replicas_for_distributed_queries` | `true` | Nếu mọi replica đều trễ thì **vẫn đọc** replica trễ |
| `skip_unavailable_shards` | `false` | Shard không trả lời thì query **lỗi**, không bỏ qua shard đó |

Hệ quả: với default, một query có thể đọc từ replica **trễ tới 300 giây** mà không báo gì. Bật `skip_unavailable_shards = 1` thì query trả kết quả **thiếu cả một shard** mà không có lỗi. Với báo cáo tài chính, cả hai điều này đều nguy hiểm.

### 5.3 Read-after-write: thấy ngay cái vừa ghi

| Cách | Cơ chế | Cái giá |
|---|---|---|
| Đọc đúng replica đã ghi | Client giữ "sticky" với một replica | Mất cân bằng tải; replica đó chết thì phải chuyển |
| `insert_quorum = N` + `insert_quorum_parallel = 0` + `select_sequential_consistency = 1` | Ghi chờ N replica; đọc chỉ dùng replica có mọi dữ liệu đã đạt quorum | Ghi chậm hơn; INSERT đồng thời vào cùng bảng **bị từ chối bằng exception** khi INSERT trước chưa đạt quorum, nên client phải tự tuần tự hóa hoặc retry; mất replica thì ghi lỗi. Với default `insert_quorum_parallel = 1`, `select_sequential_consistency` **không hoạt động** ([Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp#L1872)) |
| `SYSTEM SYNC REPLICA` trước khi đọc | Chờ replica xử lý xong queue | Chỉ hợp cho batch hoặc test, không dùng trên đường request |
| Chấp nhận trễ | Dashboard ghi rõ "dữ liệu tới thời điểm X" | Không đúng với nghiệp vụ cần số mới nhất |

`insert_quorum = 2` một mình **không** làm mọi SELECT qua load balancer thấy dữ liệu mới. Phải đi kèm điều kiện ở phía đọc.

### 5.4 Phép thử phân biệt lag với lỗi ghi

Cùng một ID: query trực tiếp A1, rồi A2, rồi qua Distributed; ghi lại thời gian và version. A1 có mà A2 chưa có thì là **lag replication**. Cả hai đều có mà dashboard vẫn không thấy thì kiểm tra **routing, cache hoặc query**. [Lab C01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10): khi `STOP FETCHES` trên ch2, ch1 có 2 dòng còn ch2 có 1; sau `START FETCHES` và `SYNC REPLICA`, ch2 có 2 dòng, tổng 30.

## 6. Ghi phân tán và DDL phân tán

### 6.1 Ghi qua Distributed

Mặc định OK chỉ có nghĩa là dữ liệu đã nằm trong **hàng đợi trên đĩa của initiator** ([write path mục 7](clickhouse_write_consistency.md#7-ghi-qua-bang-distributed)).

```text
OK (hàng đợi initiator) → gửi tới shard → shard OK → replica khác fetch
     ↑ initiator chết ở đây, mất đĩa thì mất dữ liệu chưa gửi
```

- `internal_replication = true`: mỗi shard chỉ ghi vào **một** replica, để replication lo phần còn lại. Đây là cấu hình đúng khi bảng local là Replicated.
- **Sharding key lệch** thì có shard nóng: `rand()` chia đều nhưng mất khả năng colocate; `user_id` giúp JOIN local nhưng user lớn sẽ dồn vào một shard.
- **Thêm shard không tự dời dữ liệu cũ.** Shard mới chỉ nhận dữ liệu ghi sau đó (qua trọng số trong cấu hình). ClickHouse self-managed **không** tự cân bằng lại: tải bị lệch cho tới khi bạn tự dời dữ liệu (ví dụ `INSERT ... SELECT` sang bảng mới) hoặc dữ liệu cũ hết hạn.

### 6.2 `ON CLUSTER`: không phải đồng thời

```sql
ALTER TABLE events ON CLUSTER prod ADD COLUMN source LowCardinality(String);
```

1. Initiator ghi task vào hàng đợi DDL trong Keeper.
2. Mỗi node tự đọc hàng đợi và thực thi, **vào thời điểm khác nhau**.
3. Initiator chờ tối đa `distributed_ddl_task_timeout` = **180 giây**, rồi trả về trạng thái từng host. Host chưa xong vẫn tiếp tục chạy ở nền.

Timeout **không** có nghĩa là rollback. Có thể có giai đoạn node 1 đã có cột mới còn node 2 chưa. Vì vậy, quy trình đổi schema an toàn là **expand, rồi migrate, rồi contract**: thêm cột trước (mọi node), đổi producer sau, xóa cột cũ cuối cùng. Nguồn: [distributed DDL](https://clickhouse.com/docs/reference/statements/distributed-ddl).

**Bài học từ lab:** cấu hình topology kế thừa `localhost:9000` trên hai process khiến DDL worker của cả hai tranh cùng một danh tính trong Keeper, và fixture bị timeout. Đọc [DDLWorker.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Interpreters/DDLWorker.cpp) cho thấy worker đọc danh sách host trong Keeper rồi lọc host "là mình". Một entry cũ còn lại trong Keeper không tự mất đi khi sửa XML. Chi tiết và cách sửa nằm ở [lab](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10).

## 7. ClickHouse Cloud: SharedMergeTree là mô hình khác

Trên Cloud, `SharedMergeTree` đặt part trên **object storage dùng chung**. Các compute replica không truyền part cho nhau; metadata được điều phối qua dịch vụ riêng. Hệ quả: thêm replica không cần copy dữ liệu, nhưng độ trễ object storage, cache cục bộ và chi phí request trở thành yếu tố chính. Nguồn: [SharedMergeTree](https://clickhouse.com/docs/products/cloud/features/infrastructure/shared-merge-tree).

Không áp cấu hình Keeper, disk hay ngưỡng part của self-managed lên Cloud. Ví dụ ngưỡng Wide part trên Cloud là 1 GiB thay vì 10 MiB. Lab của topic này chỉ nghiệm thu self-managed.

## 8. Ma trận lỗi

| Lỗi | Ghi | Đọc | Quan sát / phục hồi | Lab |
|---|---|---|---|---|
| A2 ngừng fetch | A1 vẫn ghi được (`insert_quorum = 0`); quorum 2 thì ghi lỗi | A2 trả dữ liệu cũ; Distributed có thể chọn A2 | `system.replicas.absolute_delay`, `queue_size`; `SYSTEM START FETCHES`, `SYNC REPLICA` | C01 đạt |
| Mất 1/3 Keeper | Bình thường (2/3 vẫn là majority) | Bình thường | Kiểm tra leader; ghi thử và đối soát | C02 đạt: quorum2 vẫn ghi, replica2 có 2 dòng |
| Mất 2/3 Keeper | **Lỗi hoặc treo** (server tự retry thao tác Keeper trước khi trả lỗi); bảng chuyển readonly sau khi session hết hạn | Đọc dữ liệu đã có vẫn được | Khôi phục majority → chờ session → `is_readonly = 0` → đối soát | C03 đạt: `timeout_unknown`, sau phục hồi dòng đó không có |
| Initiator chết sau OK của Distributed | OK đã trả mà dữ liệu chưa tới shard | Thiếu dữ liệu | `system.distribution_queue` khi node trở lại; replay từ nguồn nếu mất đĩa | Chưa chạy |
| Client timeout sau khi shard đã ghi | Kết quả không xác định | — | block_id dedup nếu retry y hệt; đối soát theo ID | C04 chưa chạy |
| Mạng chia đôi cluster | Phía có majority Keeper ghi được; phía còn lại readonly | Cả hai phía đọc được dữ liệu cũ | Không có split-brain về metadata nhờ Raft | Chưa chạy |
| Restore bản cũ rồi replay | Version và tombstone có thể lệch | — | Dựng bảng riêng, chốt mốc cắt, đối soát rồi đổi route | Chưa chạy |

[Compose của lab](labs/compose.yaml) có 2 data replica của 1 shard và 3 Keeper voter. Nó **không** có 2 shard, object storage, mất đĩa vật lý hay chia mạng. Kết quả lab chỉ áp dụng trong phạm vi đó.

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Phương án thay thế | Được gì | Trả giá | Loại phát biểu |
|---|---|---|---|---|
| Keeper chỉ giữ metadata; byte đi thẳng giữa replica | Đồng thuận cho cả dữ liệu (mỗi INSERT qua Raft) | Raft log nhỏ, nhanh; throughput dữ liệu không bị giới hạn bởi tầng đồng thuận | Ngay sau ACK, dữ liệu mới chỉ có trên một máy | Cơ chế theo [replication docs](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication); đánh đổi là suy luận |
| Multi-master, không write leader | Primary/replica như PostgreSQL | Ghi vào replica nào cũng được, không cần failover khi một replica chết | Merge và dedup phải phối hợp qua log | Theo replication docs |
| Distributed tách khỏi replication | Một engine làm cả hai | Ghép linh hoạt, ví dụ shard không replica cho dữ liệu tạm | Dễ cấu hình sai (`internal_replication`) | Suy luận |
| DDL qua hàng đợi, bất đồng bộ | DDL đồng bộ toàn cluster | Node chậm hoặc chết không chặn cả cluster | Có giai đoạn schema không đồng nhất giữa các node | Theo distributed DDL docs |

## 10. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Vẽ cluster 2 shard × 2 replica + 3 Keeper. Giải thích cho đồng nghiệp vì sao đó là 4 bản dữ liệu (2 shard × 2 replica), không phải 7.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Vai trò ở mục 1, Keeper ở mục 2, readonly ở mục 4, đọc ở mục 5, DDL ở mục 6.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** A2 ngừng fetch 10 phút. Query qua Distributed trả gì?
2. **Bác bỏ:** "`ON CLUSTER` đổi schema trên mọi node cùng lúc."
3. **Đổi điều kiện:** Keeper có 4 node trong 2 datacenter, mỗi nơi 2 node. Mạng giữa hai datacenter đứt. Chuyện gì xảy ra?
4. **Đổi điều kiện:** báo cáo tài chính chạy với `skip_unavailable_shards = 1` để "không bao giờ lỗi". Một shard chết. Rủi ro là gì?
5. **Quyết định:** hệ thống thanh toán yêu cầu (a) không mất dữ liệu đã OK khi mất một máy bất kỳ, (b) dashboard thấy dữ liệu trong 5 giây, (c) vẫn ghi được khi mất một máy. Thiết kế số replica và settings.

??? note "Đối chiếu sau khi tự làm"

    1. **Tùy replica được chọn.** Trễ 10 phút (600 giây) vượt `max_replica_delay_for_distributed_queries` = 300 giây, nên A2 bị tránh, và nếu A1 khỏe thì query đọc A1, dữ liệu đủ. Nếu A1 cũng trễ hoặc lỗi, `fallback_to_stale_replicas = true` sẽ cho đọc A2 và trả dữ liệu thiếu 10 phút **mà không báo lỗi**. Trong vòng 300 giây đầu, A2 vẫn có thể được chọn ngẫu nhiên, và kết quả thiếu dữ liệu mới.
    2. **Sai.** DDL đi qua hàng đợi trong Keeper, mỗi node tự thực thi vào thời điểm khác nhau. Initiator chờ 180 giây; node chưa xong vẫn tiếp tục chạy ở nền. Có giai đoạn schema khác nhau giữa các node, nên producer phải chịu được cả hai schema (expand trước, contract sau).
    3. **Cả hai phía đều mất majority**: mỗi phía có 2/4, mà 4 node cần 3. Toàn bộ cluster không ghi được vào bảng replicated, và các bảng chuyển readonly. Đây là lý do không dùng số chẵn và không chia đều qua 2 datacenter. Phương án: 3 node đặt ở 3 vị trí, hoặc 5 node chia 2-2-1 qua 3 vị trí.
    4. Query trả **thiếu toàn bộ dữ liệu của một shard**, và không có lỗi nào. Báo cáo ra số sai mà trông vẫn hợp lệ. Với báo cáo tài chính, đầy đủ quan trọng hơn khả dụng: để `skip_unavailable_shards = 0` cho query lỗi rõ ràng. Nếu cần trả lời một phần thì phải hiển thị rõ shard nào thiếu.
    5. Gợi ý: **3 replica mỗi shard**, `insert_quorum = 2`. Đáp (a): OK chỉ về khi 2 máy đã có part, nên mất một máy vẫn còn bản kia. Đáp (c): mất 1 trong 3 thì vẫn còn 2, đủ quorum. Với 2 replica và quorum 2 thì (a) và (c) mâu thuẫn. Đáp (b): `select_sequential_consistency = 1` chỉ có tác dụng khi `insert_quorum_parallel = 0`, khi đó INSERT đồng thời vào cùng bảng bị từ chối, nên client phải tự tuần tự hóa hoặc retry, và phải đo xem throughput ghi còn đủ không. Nếu không đủ: dashboard đọc sticky replica đã nhận ghi, hoặc chấp nhận trễ vài giây và cảnh báo theo `absolute_delay`. Cần 3 Keeper ở 3 vị trí lỗi khác nhau. Chi phí: lưu trữ gấp 3, và latency INSERT thêm thời gian fetch. Phải đo p95 thời gian fetch để biết có giữ được 5 giây không.

    **Bước 4.** Viết lại sơ đồ ở Bước 1, đánh dấu chỗ trả OK và chỗ đọc. Sau đó tự đề xuất hai phương án routing đọc cho dashboard (đọc sticky, hay quorum đọc), mỗi phương án kèm một phép thử bác bỏ và điều kiện khiến bạn đổi phương án.
