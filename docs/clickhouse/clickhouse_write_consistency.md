---
title: "ClickHouse write path — ACK, retry, merge và replication"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Self-managed MergeTree/ReplicatedMergeTree/Distributed; default đối chiếu source v25.8.1.5101-lts; hợp đồng ghi phải kiểm tra lại trên release đang chạy"
source_count: 15
---

# ClickHouse write path — ACK, retry, merge và replication

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Storage internals](clickhouse_storage_internals.md).

**Bài này dành cho ai:** người đã biết part được tạo thế nào ([storage](clickhouse_storage_internals.md)) và cần viết code ghi dữ liệu vào ClickHouse an toàn: không mất, không trùng.

**Học xong bạn làm được:**

1. Với một cấu hình ghi cụ thể, chỉ ra chính xác "OK" mà client nhận được xác nhận điều gì, và chưa xác nhận điều gì.
2. Khi INSERT bị timeout, quyết định có nên gửi lại không, và gửi lại thế nào để không tạo bản trùng.
3. Giải thích một INSERT vào bảng replicated đi qua Keeper và tới replica khác như thế nào, kèm những gì xảy ra khi một bước lỗi.

Bài chịu trách nhiệm I05, I07–I11 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts** ([Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp), [MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp)). Trên hệ thống thật hãy kiểm tra bằng `system.settings` và `system.merge_tree_settings`.

**ACK** (acknowledgement) là phản hồi "OK" mà server gửi cho client. Câu hỏi trung tâm của bài: **OK này xác nhận việc gì?**

## 1. Hình dung: gửi bưu kiện

Bạn gửi một bưu kiện. Biên nhận có thể mang những nghĩa rất khác nhau:

| Biên nhận nói | Trong ClickHouse |
|---|---|
| "Đã nhận ở quầy, chưa xếp vào kho" | Async insert với `wait_for_async_insert=0`: dữ liệu mới nằm trong RAM |
| "Đã xếp vào kho chi nhánh A" | INSERT đồng bộ: part đã commit trên node nhận |
| "Đã xếp vào kho A, và kho B đã có bản sao" | `insert_quorum=2`: hai replica đã có part |
| Bạn không nhận được biên nhận | Timeout: bưu kiện **có thể** đã vào kho, cũng có thể chưa |

Giới hạn của hình ảnh này: "đã xếp vào kho" chưa có nghĩa là sống sót qua mất điện, vì mặc định ClickHouse không fsync (mục 3.3). Nó cũng không nói gì về việc người khác **đọc** có thấy bưu kiện hay chưa.

## 2. Sáu mốc của một lần ghi

```text
M0 Client gửi batch
M1 Server nhận, parse, kiểm tra kiểu
M2 Part được commit trên node nhận      → SELECT trên node đó thấy dữ liệu
M3 Byte thật sự nằm trên thiết bị lưu trữ → sống sót qua mất điện
M4 Replica khác đã fetch part           → SELECT trên replica khác thấy dữ liệu
M5 Mọi materialized view đích đã ghi xong
```

Mỗi cấu hình trả OK ở một mốc khác nhau:

| Cấu hình | OK được trả sau mốc | Chưa bảo đảm |
|---|---|---|
| `async_insert=1, wait_for_async_insert=0` | M1 (đã vào buffer RAM) | M2–M5: node crash là mất |
| `async_insert=1, wait_for_async_insert=1` (default khi bật async) | M2 (buffer đã flush thành part) | M3, M4 |
| INSERT đồng bộ vào `MergeTree` (default) | M2, kèm MV đồng bộ (M5 trên node đó) | M3, M4 |
| INSERT đồng bộ vào `ReplicatedMergeTree` (default `insert_quorum=0`) | M2 + đăng ký part trong Keeper | M3, và M4 ở replica khác |
| `ReplicatedMergeTree` + `insert_quorum=2` | M4 với 2 replica | M3 (fsync), M4 với replica thứ ba trở đi |
| `Distributed`, default `distributed_foreground_insert=0` | Dữ liệu ghi vào **hàng đợi trên đĩa của initiator** | Còn chưa tới shard nào cả |

Chỉ cần nhớ bảng này là đã tránh được phần lớn sự cố mất dữ liệu và đọc thiếu dữ liệu trong thực tế.

## 3. Ghi đồng bộ vào MergeTree

### 3.1 Đường đi

Đây là đường đã lần ở [storage mục 5](clickhouse_storage_internals.md#5-tu-insert-en-part-ma-reader-nhin-thay): parse → chia partition → sort → ghi thư mục `tmp_insert_*` → commit (đổi tên, trạng thái `PreActive → Active`) → trả OK. Một request lớn được chia thành các block khoảng 1 triệu dòng (`max_insert_block_size` = 1.048.449), mỗi block có thể thành nhiều part.

### 3.2 Phạm vi atomic

Theo [transactional support](https://clickhouse.com/docs/concepts/features/operations/insert/transactions):

| Trường hợp | Atomic? |
|---|---|
| Một block vào một partition của một bảng MergeTree | Có: cả block hiện ra, hoặc không gì cả |
| Một INSERT chạm nhiều partition | Atomic **từng partition**, không atomic cả câu lệnh |
| INSERT lớn hơn một block | Không atomic cả câu: có thể có block đã commit, block sau lỗi |
| INSERT vào bảng `Distributed` | Không atomic xuyên shard |
| Bảng `Buffer` | Không atomic, không bền |

Hệ quả thực tế: nếu batch có 3 triệu dòng và lỗi giữa chừng, **một phần** có thể đã nằm trong bảng. Gửi lại cả batch thì cần cơ chế chống trùng (mục 5).

### 3.3 "OK" chưa có nghĩa là bền khi mất điện

Mặc định `fsync_after_insert = false` và `fsync_part_directory = false`. Server ghi file qua page cache của hệ điều hành rồi trả OK. Mất điện trước khi OS ghi xuống đĩa thì part mới có thể mất hoặc hỏng. Lúc khởi động, server chỉ kiểm tra file của part có đủ và đúng kích thước; part không đạt bị chuyển vào `detached/`. Nội dung hỏng mà kích thước không đổi chỉ lộ ra khi đọc hoặc khi chạy `CHECK TABLE` ([storage mục 10](clickhouse_storage_internals.md#10-crash-giua-chung-thi-sao)).

ClickHouse mặc định dựa vào **replication** (nhiều máy, nhiều nguồn điện) thay vì fsync từng insert. Đây là suy luận từ default, không phải trích dẫn tác giả. Nếu chỉ có một node và không chấp nhận mất dữ liệu đã ACK, phải bật fsync và đo lại throughput trên storage thật.

## 4. Async insert: server gom batch hộ

### 4.1 Vì sao cần

Mỗi INSERT tạo ít nhất một part. Ứng dụng có hàng nghìn client, mỗi client gửi vài dòng, sẽ chạm ngưỡng too many parts ([storage mục 5.3](clickhouse_storage_internals.md#53-vi-sao-nhieu-insert-nho-la-co-hai)). Có hai cách gom: client tự gom batch, hoặc bật async insert để server gom. Nguồn: [asynchronous inserts](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts).

### 4.2 Cơ chế

```text
Client 1: INSERT ... 5 dòng ─┐
Client 2: INSERT ... 3 dòng ─┼─→ buffer trong RAM của NODE NHẬN, tách theo
Client 3: INSERT ... 7 dòng ─┘   (bảng, dạng câu INSERT, settings)
                                   │ flush khi đạt một trong các ngưỡng
                                   ▼
                       một lần ghi → một (hoặc vài) part
```

Ngưỡng flush (default 25.8):

| Setting | Default | Ý nghĩa |
|---|---|---|
| `async_insert_max_data_size` | 10 MiB | Buffer đủ lớn thì flush |
| `async_insert_max_query_number` | 450 | Đủ số câu INSERT thì flush |
| `async_insert_busy_timeout_max_ms` | 200 ms | Dữ liệu đầu tiên chờ tối đa bấy lâu |
| `async_insert_use_adaptive_busy_timeout` | `true` | Tự điều chỉnh thời gian chờ trong khoảng từ `async_insert_busy_timeout_min_ms` (50 ms) tới mức tối đa ở trên |

Hai điều dễ bỏ sót:

- **Buffer nằm trên từng node.** Client gửi qua load balancer tới 3 node thì có 3 buffer riêng, nên số part ít nhất gấp 3 lần so với gom về một chỗ.
- **Buffer tách theo dạng câu lệnh và settings.** Hai client gửi cùng bảng nhưng khác danh sách cột hoặc khác settings sẽ không được gom chung.

### 4.3 `wait_for_async_insert`: chọn mốc ACK

```sql
INSERT INTO events
SETTINGS async_insert = 1, wait_for_async_insert = 1
VALUES (7, '2026-12-24 10:00:00', 100);
```

- `wait_for_async_insert = 1` (default): client chờ tới khi buffer được flush thành part (mốc M2). Lỗi lúc flush, ví dụ sai kiểu dữ liệu, được trả về đúng client đó. Latency INSERT tăng thêm tối đa khoảng 200 ms theo default.
- `wait_for_async_insert = 0`: OK ngay khi dữ liệu vào buffer (mốc M1). Node crash trước khi flush thì **mất dữ liệu đã được xác nhận**. Lỗi lúc flush chỉ hiện trong log server và `system.asynchronous_insert_log`, client không biết. Chỉ dùng khi chấp nhận mất dữ liệu, ví dụ metric có thể bỏ sót.

Hai cấu hình này trả OK ở hai mốc khác nhau. Vì vậy so sánh "insert nhanh hơn" giữa chúng mà chỉ đo thời gian trả OK là so hai thứ khác nhau.

**Số đo** ([E2](clickhouse_measurements.md#e2-async-insert)): mỗi INSERT 10 dòng. Với 8 client song song, mỗi client 100 INSERT: ghi đồng bộ tạo **800 part**, mỗi INSERT khoảng 2 ms; async `wait = 1` tạo **100 part** nhưng mỗi INSERT chờ khoảng **170 ms**; async `wait = 0` tạo **3 part** và trả OK ngay. Với **một client gửi tuần tự** 100 INSERT và `wait = 1`: vẫn **100 part**, mỗi INSERT chờ thêm khoảng 59 ms. Async insert chỉ gom được khi có **nhiều INSERT đồng thời**.

## 5. Timeout, retry và insert deduplication

### 5.1 Vấn đề: kết quả không xác định

```text
Client gửi batch B ──→ server commit part (M2) ──→ gói OK bị mất trên mạng
                                                    ↓
                                    client thấy timeout
```

Client không phân biệt được "server chưa ghi" với "server đã ghi nhưng OK bị mất". Gửi lại B thì có thể tạo bản trùng, không gửi lại thì có thể mất B. Đây là bài toán chung của mọi hệ phân tán, không riêng ClickHouse.

### 5.2 Insert deduplication hoạt động thế nào

Với `ReplicatedMergeTree`, theo [ReplicatedMergeTreeSink.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/ReplicatedMergeTreeSink.cpp) và [IMergeTreeDataPart.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/IMergeTreeDataPart.cpp):

1. Mỗi part mới từ INSERT được gán một **block_id** = `partition_id` + `_` + **hash nội dung dữ liệu** của part.
2. Lúc commit, server tạo node `<zookeeper_path>/blocks/<block_id>` trong Keeper, **cùng một giao dịch** với việc đăng ký part.
3. Nếu node đó đã tồn tại thì block này đã được ghi trước đó. Server bỏ qua part mới và vẫn **trả OK** cho client.

Keeper chỉ giữ một số block_id gần nhất:

| Setting | Default | Nghĩa |
|---|---|---|
| `insert_deduplicate` | `true` | Bật dedup cho bảng replicated |
| `replicated_deduplication_window` | 1.000 | Giữ block_id của 1.000 block gần nhất |
| `replicated_deduplication_window_seconds` | 604.800 (7 ngày) | Và không giữ quá 7 ngày |
| `non_replicated_deduplication_window` | **0** | `MergeTree` thường **không** dedup |

**Hệ quả quan trọng:**

- **Bảng `MergeTree` không replicated mặc định không chống trùng khi retry.** Muốn có thì phải đặt `non_replicated_deduplication_window` > 0 trong settings của bảng.
- **Hash được tính trên dữ liệu của part sau khi parse và sort**, không phải trên byte của request ([IMergeTreeDataPart.cpp#L2520](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/IMergeTreeDataPart.cpp#L2520)). Vì vậy cùng tập dòng gửi theo thứ tự khác, hoặc bằng format khác, vẫn có thể ra cùng block_id. Nhưng chỉ cần **tập dòng của một block** khác đi thì hash khác: client gom lại batch khác (thêm vài dòng mới) hoặc batch bị chia block khác thì không còn dedup. Quy tắc thực dụng: **retry đúng batch gốc, cùng ranh giới batch.** Hệ quả ngược: hai batch hợp lệ khác nhau mà sau khi sort cho ra cùng dữ liệu cũng bị coi là trùng.
- **Hai batch hợp lệ có nội dung giống hệt nhau sẽ bị coi là trùng.** Ví dụ hai sự kiện thật cùng giá trị trong cùng một phút, mỗi sự kiện gửi thành một batch. Lúc đó dùng `insert_deduplication_token` để tự đặt danh tính cho batch thay vì dựa vào hash.
- **Cửa sổ là hữu hạn.** Retry sau 1.000 block khác, hoặc sau 7 ngày, có thể tạo bản trùng. Muốn bảo đảm lâu hơn thì phải đối soát theo business ID ở tầng ứng dụng.
- **Async insert:** dedup mặc định tắt (`async_insert_deduplicate = false`).
- **Materialized view:** nếu block bị dedup ở bảng nguồn thì toàn bộ INSERT bị bỏ, kể cả phần đẩy sang MV. Bảng đích của MV không tự dedup riêng (`deduplicate_blocks_in_dependent_materialized_views = false`). Chi tiết ở [deduplicating inserts on retries](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries).

### 5.3 Quy trình khi gặp timeout

1. **Xác định đường ghi:** bảng local, async buffer, hay hàng đợi Distributed? Mỗi đường có mốc ACK khác nhau (mục 2).
2. **Giữ nguyên batch gốc:** cùng tập dòng, cùng ranh giới batch, và cùng `insert_deduplication_token` nếu có dùng.
3. **Retry trong cửa sổ dedup** nếu bảng có dedup. Server tự bỏ bản trùng và trả OK.
4. **Không có dedup** (MergeTree thường, async không dedup): trước khi retry, đối soát bằng query theo business ID hoặc theo khoảng dữ liệu của batch, hoặc thiết kế bảng đích chịu được trùng (`ReplacingMergeTree` theo business key).
5. **Timeout phía client không chứng minh server đã rollback.** [Lab C03](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) ghi một ca timeout khi Keeper mất majority: sau khi phục hồi, dòng đó **không** có. Đó là quan sát của một lần chạy, không phải hợp đồng cho mọi timeout.

## 6. Replication: đường đi qua Keeper

### 6.1 Lần một INSERT vào ReplicatedMergeTree

Giả sử shard có hai replica A1, A2, và client ghi vào A1. Nguồn: [replicated tables](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication), [ReplicatedMergeTreeSink.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/ReplicatedMergeTreeSink.cpp).

```text
A1: parse → sort → ghi part tạm trên đĩa A1
A1 → Keeper: MỘT multi-request (tất cả hoặc không gì cả):
      • tạo /blocks/<block_id>                  (dedup, mục 5.2)
      • đăng ký part dưới /replicas/A1/parts/
      • thêm log entry GET_PART vào /log/log-NNNN
A1: commit part cục bộ → trả OK cho client        ← mặc định ACK ở đây

A2 (bất đồng bộ): đọc /log → chép entry vào /replicas/A2/queue
A2: thực hiện GET_PART → tải part từ A1 qua cổng interserver (mặc định 9009)
A2: commit part → SELECT trên A2 giờ mới thấy dữ liệu
```

Ba điều rút ra:

- **Dữ liệu dòng không đi qua Keeper.** Keeper chỉ giữ metadata: tên part, log entry, block_id. Byte của part đi thẳng giữa các replica.
- **Multi-master.** Ghi vào A2 cũng được, và A2 sẽ ghi log để A1 fetch. Không có một "write leader" cố định cho mọi INSERT.
- **Merge cũng được điều phối qua log.** Replica nào chọn được một merge sẽ ghi entry `MERGE_PARTS` vào log. Các replica khác hoặc tự thực hiện merge giống hệt (cùng part nguồn, cùng kết quả), hoặc fetch part đã merge. Các loại entry khác gồm `MUTATE_PART`, `DROP_RANGE`, `REPLACE_RANGE` ([ReplicatedMergeTreeLogEntry.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/ReplicatedMergeTreeLogEntry.h)).

### 6.2 insert_quorum: chờ nhiều replica hơn

| Setting | Default | Nghĩa |
|---|---|---|
| `insert_quorum` | 0 | Số replica phải có part trước khi trả OK. 0 = chỉ replica nhận ghi. `auto` = majority |
| `insert_quorum_timeout` | 600.000 ms | Chờ tối đa 10 phút |
| `insert_quorum_parallel` | `true` | Cho phép nhiều INSERT quorum chạy song song |
| `select_sequential_consistency` | 0 | Bật lên thì SELECT chỉ chạy trên replica có mọi dữ liệu đã đạt quorum. **Chỉ hoạt động khi `insert_quorum_parallel = 0`** |

Theo mô tả trong source, nếu không đủ `insert_quorum` replica ghi thành công trong thời gian chờ, INSERT bị coi là thất bại và block bị xóa khỏi các replica đã ghi.

Đánh đổi: `insert_quorum=2` bảo vệ trước việc mất **một** máy ngay sau ACK, đổi lại INSERT chậm hơn (chờ fetch). Khi chỉ còn một replica sống thì INSERT lỗi: bạn đổi khả dụng ghi lấy độ bền. Quorum này **không** làm mọi SELECT qua load balancer thấy dữ liệu mới nhất.

**Đọc ngay sau ghi cần thêm điều kiện.** Theo mô tả trong [Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp#L1872), `select_sequential_consistency = 1` **không hoạt động** khi `insert_quorum_parallel` đang ở default `true`. Lý do: các INSERT song song có thể đạt quorum trên những bộ replica khác nhau, nên không replica nào chắc chắn có đủ mọi lần ghi. Muốn dùng nó thì phải đặt `insert_quorum_parallel = 0`. Cái giá: khi một INSERT quorum chưa xong, INSERT khác vào **cùng bảng** bị **từ chối bằng exception**, không được server xếp hàng. Client phải tự tuần tự hóa các lần ghi, hoặc retry (kèm dedup) khi bị từ chối, nên throughput ghi giảm. Các cách khác: client đọc đúng replica vừa ghi (sticky), hoặc `SYSTEM SYNC REPLICA` trước khi đọc (chỉ hợp cho batch hay test).

Quorum của Keeper (3 node cần 2 sống) là một khái niệm **khác** `insert_quorum` của data replica. Xem [cluster internals](clickhouse_cluster_internals.md).

## 7. Ghi qua bảng Distributed

Bảng `Distributed` không lưu dữ liệu. Nó nhận INSERT trên initiator rồi chuyển tới các shard theo sharding key. Nguồn: [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed).

```text
Mặc định (distributed_foreground_insert = 0):
  initiator ghi batch vào thư mục hàng đợi trên ĐĨA CỦA INITIATOR → trả OK
  luồng nền gửi dần tới từng shard → shard ghi vào bảng local → replica fetch

distributed_foreground_insert = 1:
  initiator gửi tới mọi shard và chờ → trả OK khi mọi shard đã ghi
  (với internal_replication = true: mỗi shard ít nhất một replica)
```

- Mặc định, OK chỉ có nghĩa là "nằm trong hàng đợi của initiator". Initiator chết mất đĩa thì dữ liệu chưa gửi bị mất. Theo dõi hàng đợi bằng `system.distribution_queue`.
- `internal_replication = true`: Distributed chỉ ghi vào **một** replica mỗi shard, để `ReplicatedMergeTree` tự sao chép. Đặt `false` trong khi bảng local là Replicated thì Distributed tự ghi vào mọi replica, chồng lên cơ chế replication. Tài liệu không khuyến nghị cấu hình này, vì không có gì kiểm tra các replica còn giống nhau khi một lần ghi thất bại giữa chừng.
- Nhiều đội chọn ghi thẳng vào bảng local của từng shard (client tự định tuyến) để có ACK rõ nghĩa và tránh một tầng hàng đợi.

## 8. ReplacingMergeTree giải quyết việc khác với dedup

Insert dedup (mục 5) bỏ **batch** được gửi lại. `ReplacingMergeTree` gộp các **dòng cùng sorting key** khi merge. Hai cơ chế khác nhau:

| | Insert dedup | ReplacingMergeTree |
|---|---|---|
| Nhận diện bằng | Hash của batch hoặc token | Toàn bộ sorting key |
| Xảy ra lúc | INSERT | Merge nền, hoặc lúc đọc với `FINAL` |
| Phạm vi | Cửa sổ 1.000 block / 7 ngày | Trong cùng partition, không giới hạn thời gian |
| Đọc ngay sau khi ghi | Không bao giờ thấy bản trùng | **Có thể thấy** cả bản cũ lẫn bản mới cho tới khi merge |

Ví dụ: `(id=7, version=1, amount=10)` rồi `(id=7, version=2, amount=20)`, `ORDER BY id`, `ReplacingMergeTree(version)`:

| Đọc lúc | Kết quả |
|---|---|
| Trước merge, `SELECT` thường | Có thể thấy 2 dòng |
| `SELECT ... FINAL` | 1 dòng, `version=2`: gộp ngay lúc đọc |
| Sau khi merge nền gộp hai part | 1 dòng. Nhưng merge không có thời hạn; có thể không bao giờ gộp hai part rất lớn |

`SELECT ... FINAL` gộp lúc đọc. `OPTIMIZE TABLE ... FINAL` ép merge vật lý, rất tốn I/O. Không dùng tên này thay tên kia. Thiết kế version, delete và các bẫy liên quan nằm ở [engines](clickhouse_engines.md).

## 9. Các công việc nền không phải "update"

| Cơ chế | Làm gì | Hiểu nhầm thường gặp |
|---|---|---|
| Merge | Gộp part theo quy tắc engine | "Sau vài giây mọi bản trùng sẽ biến mất" |
| Mutation (`ALTER ... UPDATE/DELETE`) | Viết lại các part bị ảnh hưởng ở nền | "Lệnh trả OK nghĩa là đã sửa xong" (mặc định `mutations_sync = 0`: không chờ) |
| TTL | Xóa hoặc chuyển dữ liệu quá hạn qua merge nền | "Row hết hạn đúng giây đó thì biến mất" |
| Incremental materialized view | Chạy query trên **block vừa insert**, ghi sang bảng đích | "Merge hoặc dedup ở bảng nguồn sẽ tự sửa bảng đích" |

Ví dụ: MV cộng `amount` của mọi version được insert. Bảng nguồn là `ReplacingMergeTree`, và merge chỉ giữ version 2. Nhưng bảng đích đã cộng cả 10 lẫn 20: merge ở nguồn không trừ ngược ở đích. [Lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) đã đo đúng hiện tượng này: nguồn còn 200 nhưng MV ra 300. Cách thiết kế đúng nằm ở [lifecycle](clickhouse_lifecycle_internals.md).

## 10. Dừng ở giữa thì sao

| Điểm lỗi | Trạng thái còn lại | Client biết gì | Hành động đúng |
|---|---|---|---|
| Server lỗi khi parse (sai kiểu) | Không có part nào từ block lỗi | Nhận lỗi rõ ràng | Sửa dữ liệu; block trước đó trong cùng request có thể đã commit |
| Crash khi đang ghi `tmp_insert_*` | Thư mục tạm, bị dọn sau | Mất kết nối, không xác định | Retry cùng batch; có dedup thì an toàn |
| Commit Keeper xong, OK mất trên mạng | Part đã có, block_id đã ghi | Timeout | Retry cùng batch: server nhận ra block_id và bỏ qua |
| Keeper chập chờn khi đang commit | Server **tự retry** thao tác Keeper: `insert_keeper_max_retries` = 20, chờ tăng dần từ 100 ms tới 10 s. Nếu kết nối mất đúng lúc commit, server kiểm tra lại Keeper xem part đã được đăng ký chưa | INSERT chờ lâu hơn rồi thành công, hoặc lỗi | Timeout phía client có thể ngắn hơn tổng thời gian server retry, nên client thấy timeout trong khi server vẫn đang thử. Đặt timeout client lớn hơn thời gian retry, hoặc đối soát trước khi retry |
| Keeper mất majority khi đang commit | Bảng không ghi được (có thể readonly) | Lỗi hoặc timeout | Không retry dồn dập; khôi phục Keeper, chờ `is_readonly = 0`, rồi đối soát ([cluster](clickhouse_cluster_internals.md)) |
| OK xong, A1 mất đĩa trước khi A2 fetch | Part chỉ từng có trên A1 | Đã nhận OK | Dữ liệu **mất** với `insert_quorum=0`. Đây là lý do có `insert_quorum` |
| Async, `wait=0`, node crash trước flush | Buffer RAM mất | Đã nhận OK | Không phục hồi được từ ClickHouse; cần replay từ nguồn (Kafka, log) |
| Distributed: initiator chết, đĩa hàng đợi mất | Batch chưa gửi bị mất | Đã nhận OK | Replay từ nguồn và đối soát từng shard |

## 11. Vì sao ClickHouse chọn cách này

| Lựa chọn | Phương án thay thế | Được gì | Trả giá gì | Loại phát biểu |
|---|---|---|---|---|
| Replication bất đồng bộ, multi-master, Keeper chỉ giữ metadata | Đồng thuận (Raft/Paxos) cho từng lần ghi dữ liệu | INSERT không chờ mạng tới các replica; byte lớn không đi qua tầng đồng thuận | Ngay sau ACK, dữ liệu chỉ có trên một máy; replica khác đọc trễ | Cơ chế theo [replication docs](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication); đánh đổi là suy luận |
| Dedup theo hash, cửa sổ hữu hạn | Unique index trên business key | Không phải tra index cho từng dòng lúc ghi; chi phí theo số **batch**, không theo số dòng | Chỉ bắt được retry giống hệt, trong cửa sổ; uniqueness lâu dài là việc của ứng dụng | Suy luận từ cơ chế |
| Không fsync mặc định | fsync từng insert | Throughput ghi cao hơn trên đa số storage | Node đơn mất điện có thể mất dữ liệu đã ACK | Default trong source; động cơ là suy luận |
| Async insert là tùy chọn | Luôn gom ở server | Người dùng tự chọn giữa latency, độ bền và số part | Phải hiểu `wait_for_async_insert` để không mất dữ liệu | Theo [async insert docs](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts) |

**Khi nào nên chọn khác:** cần mọi lần đọc thấy ngay dữ liệu vừa ghi, cần uniqueness tuyệt đối theo business key, hoặc cần transaction nhiều bảng. Lúc đó hãy giữ nguồn sự thật ở một database OLTP và đưa dữ liệu sang ClickHouse cho phân tích.

## 12. Bảng triệu chứng: thu bằng chứng trước khi đổi settings

| Triệu chứng | Hai giả thuyết | Bằng chứng phân biệt |
|---|---|---|
| INSERT timeout | Chưa ghi / đã ghi nhưng mất OK | `system.query_log` theo `query_id`, `system.part_log`, đếm theo business ID |
| Too many parts | Ghi nhỏ lẻ / partition quá vụn | `system.parts` group theo `partition_id`; kích thước batch thực tế |
| Replica thiếu dữ liệu mới | Replication lag / dữ liệu nằm ở shard khác | `system.replicas` (`absolute_delay`, `queue_size`), `system.replication_queue`; sharding key |
| Thấy nhiều version | Chưa merge / sorting key không ổn định giữa các version | DDL, so `SELECT` với `SELECT ... FINAL`, partition của từng version |
| Số tổng hợp tăng gấp đôi | MV cộng mọi version / retry không được dedup | DDL nguồn, MV và đích; log retry; `non_replicated_deduplication_window` |
| OK nhưng shard không có dữ liệu | Còn nằm trong hàng đợi Distributed | `system.distribution_queue` trên initiator |

Replication phục vụ khả dụng, **không thay backup**: một lệnh `DELETE`, `TRUNCATE`, `DROP PARTITION` hay `DROP TABLE ... ON CLUSTER` nhầm được áp dụng trên mọi replica. Xem [operations](clickhouse_operations.md).

## 13. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Vẽ sơ đồ mục 6.1 và đánh dấu chỗ trả OK với ba cấu hình: MergeTree đồng bộ, Replicated không quorum, async với `wait=0`.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Mốc ACK ở mục 2, dedup ở mục 5, replication ở mục 6, Distributed ở mục 7.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** bảng `MergeTree` (không replicated), client timeout rồi gửi lại y hệt batch. Sau đó có bao nhiêu bản?
2. **Bác bỏ:** "Dùng `ReplacingMergeTree` thì retry không bao giờ làm số liệu tăng gấp đôi."
3. **Đổi điều kiện:** service Kafka consumer gom 5.000 dòng một batch. Khi retry, nó gom lại từ offset cũ nhưng lần này được 5.200 dòng (có thêm tin mới). Dedup còn hoạt động không? Sửa thế nào?
4. **Đổi điều kiện:** ghi vào A1 thành công, rồi đọc ngay qua load balancer và không thấy dữ liệu. Có kết luận được là ghi thất bại không?
5. **Quyết định:** dữ liệu thanh toán, một shard hai replica, yêu cầu "mất một máy bất kỳ ngay sau OK vẫn không mất dữ liệu". Cấu hình gì, và trả giá gì?

??? note "Đối chiếu sau khi tự làm"

    1. **Có thể là 2 bản.** `non_replicated_deduplication_window` mặc định 0, nên MergeTree thường không dedup. Nếu lần đầu đã commit thì lần retry tạo thêm một part giống hệt. Sửa: đặt `non_replicated_deduplication_window` (ví dụ 1000) trong `SETTINGS` của bảng, dùng `ReplicatedMergeTree`, hoặc đối soát trước khi retry.
    2. **Sai.** `ReplacingMergeTree` chỉ gộp lúc merge hoặc lúc đọc với `FINAL`. `SELECT` thường trước merge vẫn thấy 2 bản. Quan trọng hơn: mọi MV đã cộng **cả hai lần insert**, và merge ở nguồn không trừ lại ở đích. Muốn không trùng ở mọi tầng thì phải chặn ngay từ đầu (dedup hoặc token), không trông vào merge.
    3. **Không.** Hash của batch 5.200 dòng khác hash của batch 5.000 dòng, nên ClickHouse coi đây là batch mới, và 5.000 dòng đầu bị ghi hai lần. Sửa, theo một trong hai cách: (a) consumer ghi lại ranh giới offset của từng batch và retry **đúng** ranh giới đó; (b) đặt `insert_deduplication_token` từ danh tính ổn định, ví dụ `topic-partition-offsetĐầu-offsetCuối`, và giữ nguyên nội dung batch khi retry. Cả hai đều đòi consumer xác định batch một cách tất định.
    4. **Không.** Load balancer có thể đã đưa query tới A2, nơi chưa fetch part (lag replication). Cũng có thể dữ liệu thuộc shard khác. Kiểm tra: query trực tiếp A1 và A2, xem `system.replicas.absolute_delay` và `queue_size` trên A2. Nếu A1 có còn A2 chưa thì đó là lag, không phải ghi lỗi. [Lab C01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) dừng fetch trên một replica và đo đúng tình huống này.
    5. **`insert_quorum = 2`** (hoặc `auto` với 2 replica) để OK chỉ trả về khi cả hai replica đã có part. Trả giá: (a) latency INSERT tăng thêm thời gian fetch; (b) khi một replica chết, **mọi INSERT lỗi** cho tới khi nó trở lại, vì ghi ít khả dụng hơn; (c) vẫn chưa chống được mất điện đồng thời cả hai máy nếu không bật fsync. Nếu yêu cầu là "không bao giờ dừng ghi" thì mâu thuẫn với yêu cầu độ bền. Lúc đó cần 3 replica, `insert_quorum = 2`, hoặc một nguồn replay được (Kafka) cộng với đối soát. Đọc ngay sau ghi cần thêm điều kiện: `select_sequential_consistency = 1` chỉ hoạt động khi `insert_quorum_parallel = 0`, khi đó INSERT đồng thời vào cùng bảng bị từ chối, nên client phải tự tuần tự hóa hoặc retry (mục 6.2). Nếu throughput ghi không chịu được điều đó, cho client đọc sticky đúng replica vừa ghi.

    **Bước 4.** Viết lại sơ đồ ở Bước 1 với mọi mốc ACK. Tự đặt thêm một điểm crash, ví dụ initiator Distributed chết sau OK, rồi nêu bằng chứng cần có trước khi quyết định replay.

## 14. Thực nghiệm và giới hạn

[Lab](clickhouse_internals_lab.md) đã chạy trên 25.8.1.5101: part và replacement trên một node (S01), MV không trừ ngược (S02), lag replica (C01), mất một Keeper voter và mất majority (C02/C03). Lab **chưa** chứng minh fsync và mất điện, ca proxy làm mất OK sau khi ghi (C04), hay nhiều shard. Các ca này được theo dõi trong [ma trận roadmap](roadmap.md).

Học tiếp: [query execution](clickhouse_query_execution.md). Khi cần chọn kiến trúc, làm [tình huống C về latest state và tổng hợp](clickhouse_reasoning_cases.md): so xử lý lúc đọc, luồng delta và snapshot theo yêu cầu đúng dữ liệu, độ trễ, retry và chi phí.
