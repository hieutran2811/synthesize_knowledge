---
title: "ClickHouse lifecycle — MV, mutation, TTL và trạng thái đã xóa"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "MergeTree/ReplicatedMergeTree; default đối chiếu source v25.8.1.5101-lts; S02/S03 trên 25.8.1.5101; lightweight UPDATE là BETA; deadline nền và erase footprint chưa nghiệm thu"
source_count: 11
---

# ClickHouse lifecycle — MV, mutation, TTL và trạng thái đã xóa

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [engines](clickhouse_engines.md), [functions/state](clickhouse_functions.md).

**Bài này dành cho ai:** người đã ghi được dữ liệu vào ClickHouse, giờ phải làm những việc **sau** lần INSERT đầu tiên: sửa, xóa, hết hạn, tổng hợp sẵn, backfill, và xử lý dữ liệu bị gửi lại.

**Học xong bạn làm được:**

1. Chọn đúng cơ chế sửa hoặc xóa (mutation, lightweight DELETE/UPDATE, version mới, DROP PARTITION) theo tần suất, độ trễ và chi phí I/O.
2. Giải thích vì sao bảng đích của MV không tự sửa khi bảng nguồn thay đổi, và thiết kế backfill không mất hay trùng dữ liệu.
3. Xác định khi nào được phép dọn tombstone mà không làm dữ liệu đã xóa "sống lại".

Bài chịu trách nhiệm I07, I08, I11, I15 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts**.

Ba thuật ngữ dùng xuyên bài:

- **Mutation**: thay đổi dữ liệu đã có, thực hiện bằng cách viết lại part ở nền.
- **Tombstone**: dòng đánh dấu "entity này đã xóa", được giữ lại để bản cũ đến muộn không làm entity sống lại.
- **Retraction**: rút lại một đóng góp đã cộng trước đó. Ví dụ: đơn đổi từ 100 thành 120 thì bảng tổng phải trừ 100 rồi cộng 120.

Ví dụ chung: đơn hàng 7 tạo với 100, sửa thành 120, chuyển từ nhóm A sang nhóm B, bị xóa, rồi một bản cũ bị gửi lại.

## 1. Incremental MV chỉ nhìn thấy block mới

### 1.1 Cơ chế

```text
INSERT block B vào nguồn
   ├─→ nguồn: tạo part từ B
   └─→ MV: chạy SELECT của MV trên RIÊNG block B → INSERT kết quả vào bảng đích

Sau đó: merge / mutation / TTL / DELETE ở nguồn  ──✗──→  MV không chạy lại
```

MV là một **trigger trên INSERT**, không phải một view tự làm mới. Nó không biết gì về dữ liệu đã có trước khi tạo MV, cũng không biết về thay đổi xảy ra sau khi insert. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view).

### 1.2 Lần ví dụ: CDC đi qua MV cộng tổng

Bảng nguồn `orders` là `ReplacingMergeTree(version)`. MV cộng `amount` vào `SummingMergeTree`.

| Bước | Nguồn (`FINAL`) | Bảng đích của MV | Đúng với "doanh thu hiện tại"? |
|---|---|---|---|
| Insert v1 = 100 | 100 | 100 | Đúng |
| Insert v2 = 120 | 120 | 100 + 120 = **220** | **Sai** |
| Merge nguồn, chỉ còn v2 | 120 | **220** | Sai |
| Replay v2 | 120 | **340** | Sai |

Bảng đích **đúng** với câu hỏi "tổng các payload đã được insert", và **sai** với câu hỏi "doanh thu hiện tại". [Lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) trên 25.8.1.5101 đo đúng hiện tượng: nguồn sau merge 200, MV 300. Đổi `SummingMergeTree` thành `AggregatingMergeTree` không sửa được, vì vấn đề nằm ở **dữ liệu đầu vào** của MV, không nằm ở engine đích.

### 1.3 Ba cách làm đúng

| Cách | Cơ chế | Độ trễ | Cái giá |
|---|---|---|---|
| **Delta từ pipeline** | Pipeline (ví dụ Flink) giữ giá trị cũ, phát `-100, +120`; MV chỉ cộng delta | Gần thời gian thực | Pipeline phải giữ state, và replay không được nhân delta |
| **Tính từ bảng latest theo lịch** | Refreshable MV hoặc job: `SELECT ... FROM orders FINAL GROUP BY ...` thay toàn bộ bảng đích | Bằng chu kỳ chạy (ví dụ 5 phút) | Mỗi lần chạy scan lại bảng latest |
| **Collapsing** | Nguồn ghi dòng hủy `sign = -1` cho bản cũ; MV cộng `amount * sign` | Gần thời gian thực | Producer phải biết bản cũ ([engines mục 6](clickhouse_engines.md#6-collapsingmergetree-va-versionedcollapsingmergetree)) |

### 1.4 MV có JOIN

MV có `JOIN` chỉ chạy khi bảng **bên trái** (bảng trong `FROM` của MV) nhận insert. Sửa bảng dimension bên phải không làm gì với các dòng đã tính. Bảng đích giữ tên khách **tại thời điểm insert**, không phải tên hiện tại. Điều này có thể đúng (lịch sử) hoặc sai (báo cáo theo tên mới), tùy yêu cầu.

### 1.5 Lỗi một nhánh MV

Một INSERT vào nguồn có 3 MV. MV thứ 2 lỗi (ví dụ sai kiểu). Mặc định INSERT báo lỗi, nhưng nguồn và MV thứ 1 **có thể đã ghi xong**. Retry cả INSERT có thể tạo bản trùng ở những nơi đã ghi. Kiểm tra phạm vi transaction ở [transactions](https://clickhouse.com/docs/guides/developer/transactional), và chuẩn bị cách dựng lại bảng đích từ nguồn. `materialized_views_ignore_errors = 1` cho phép nguồn vẫn ghi dù MV lỗi, đổi lại bảng đích thiếu dữ liệu một cách lặng lẽ.

## 2. Backfill: dựng bảng đích cho dữ liệu đã có

Tạo MV mới trên bảng đã có 1 tỷ dòng và vẫn đang nhận ghi. Cần tính cho cả dữ liệu cũ lẫn dữ liệu mới, **không thiếu, không trùng**.

```text
Thời gian ──────────────────────────────────────────────────────→
            dữ liệu cũ          │ cut (fence) │   dữ liệu mới (live)
         ← backfill INSERT SELECT →            ← MV xử lý →
```

- **`POPULATE`** (tạo MV kèm tính dữ liệu cũ) **không** an toàn khi nguồn đang nhận ghi. Theo tài liệu, dòng được insert trong lúc MV đang được tạo sẽ không vào bảng đích, và tài liệu khuyến nghị không dùng `POPULATE`.
- **Cách an toàn 1, dừng ghi có kiểm soát:** dừng producer, tạo MV, `INSERT INTO target SELECT ... FROM source`, rồi mở lại producer.
- **Cách an toàn 2, theo một mốc cắt (fence):**
    1. Tạo MV với điều kiện `WHERE event_time >= T` (chỉ xử lý dữ liệu mới).
    2. Đợi chắc chắn mọi dữ liệu có `event_time < T` đã đến. Dữ liệu đến muộn là điểm khó nhất.
    3. `INSERT INTO target SELECT ... FROM source WHERE event_time < T`.
    4. Đối soát: tổng của bảng đích bằng tổng tính trực tiếp từ nguồn.

Mốc cắt phải dựa trên một cột mà **thứ tự và tính đầy đủ** đã được chứng minh, như LSN nguồn hay offset Kafka. Thời gian ingest tự gán không đủ. Nguồn: [backfilling](https://clickhouse.com/docs/data-modeling/backfilling).

## 3. Mutation: ALTER UPDATE và ALTER DELETE

### 3.1 Cơ chế

```sql
ALTER TABLE orders UPDATE status = 'cancelled' WHERE id = 7;
ALTER TABLE orders DELETE WHERE tenant_id = 9;
```

1. Lệnh được ghi lại thành một mutation có số thứ tự: file `mutation_N.txt` trong thư mục bảng với MergeTree thường, hoặc `/mutations` trong Keeper với bảng replicated.
2. Lệnh **trả OK ngay** (`mutations_sync = 0`): mutation mới chỉ được **xếp hàng**.
3. Ở nền, **mọi part** được tạo trước mutation đều được **xét**, và nhận tên mới có hậu tố mutation, ví dụ `202612_1_5_2` thành `202612_1_5_2_6`. Part **không có dòng khớp** điều kiện thì chỉ được clone (hardlink) sang tên mới, không viết lại gì (ProfileEvent `MutationUntouchedParts`). Part **có** dòng khớp thì mới bị viết lại.
4. Với Wide part, chỉ các cột bị đổi được viết lại; cột còn lại được **hardlink** sang part mới. Compact part phải viết lại toàn bộ. Nguồn: [MutateTask.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MutateTask.cpp).

Hệ quả: `UPDATE ... WHERE id = 7` sửa **một dòng**, nhưng vẫn phải **đọc cột `id` của mọi part** để biết part nào chứa id 7, rồi **viết lại cột `status` của cả part** chứa dòng đó (part có thể chứa hàng triệu dòng). Chi phí tính theo dung lượng dữ liệu phải quét và kích thước part bị chạm, không theo số dòng bị sửa. Nguồn: [MutateTask.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MutateTask.cpp).

```sql
SELECT mutation_id, command, create_time, parts_to_do, is_done, latest_fail_reason
FROM system.mutations
WHERE table = 'orders' AND NOT is_done;
```

### 3.2 Giới hạn và bẫy

| Điểm | Nội dung |
|---|---|
| Không sửa được cột key | Không `UPDATE` được cột thuộc sorting key hay partition key. Đổi key phải tạo bảng mới |
| Giới hạn hàng đợi | Có từ `number_of_mutations_to_delay` = 500 mutation chưa xong thì INSERT bị làm chậm; từ `number_of_mutations_to_throw` = 1.000 thì INSERT bị từ chối |
| Chờ xong | `mutations_sync = 1` chờ trên replica hiện tại; `= 2` chờ mọi replica. Timeout lúc chờ **không** hủy mutation |
| Hủy | `KILL MUTATION` dừng các part chưa xử lý; part **đã viết lại thì giữ nguyên**, không hoàn tác |
| Không phải transaction | Trong lúc chạy, một số part đã mutate, số khác chưa, và query thấy kết quả lẫn lộn. `apply_mutations_on_fly = 1` (mặc định tắt) áp mutation chưa xong ngay lúc đọc |
| Thứ tự với INSERT | Dữ liệu insert **sau** khi tạo mutation không bị mutation đó tác động |

Nguồn: [ALTER UPDATE](https://clickhouse.com/docs/reference/statements/alter/update), [ALTER DELETE](https://clickhouse.com/docs/reference/statements/alter/delete), [system.mutations](https://clickhouse.com/docs/reference/system-tables/mutations).

**Quy tắc thực dụng:** mutation dành cho việc **hiếm và hàng loạt** (sửa dữ liệu lỗi, xóa theo yêu cầu pháp lý). Gọi `ALTER UPDATE` cho từng đơn hàng mỗi khi trạng thái đổi sẽ nhanh chóng chạm giới hạn 500/1.000 và làm đĩa luôn bận. Với cập nhật thường xuyên, dùng version mới với `ReplacingMergeTree` ([engines mục 3](clickhouse_engines.md#3-replacingmergetree-giu-phien-ban-moi-nhat)).

### 3.3 ALTER khác không phải lúc nào cũng viết lại dữ liệu

| Lệnh | Việc thật sự xảy ra |
|---|---|
| `ADD COLUMN x DEFAULT 0` | Chỉ đổi metadata; part cũ trả giá trị mặc định khi đọc |
| `MATERIALIZE COLUMN x` | Mutation: ghi giá trị thật vào mọi part |
| `MODIFY COLUMN x <kiểu mới>` | Mutation: viết lại cột |
| `ADD INDEX` / `ADD PROJECTION` | Chỉ áp dụng cho part mới; `MATERIALIZE ...` để tính cho part cũ |
| `MODIFY TTL` | Có thể kích hoạt tính lại TTL trên mọi part (`materialize_ttl_after_modify`) |

## 4. Lightweight DELETE và lightweight UPDATE

### 4.1 Lightweight DELETE

```sql
DELETE FROM orders WHERE tenant_id = 9;
```

Cơ chế ([lightweight delete](https://clickhouse.com/docs/concepts/features/operations/delete/lightweight-delete)):

1. Với mỗi part chứa dòng khớp, ghi một cột ẩn **`_row_exists`**: 1 = còn, 0 = đã xóa. Chỉ viết cột này; các cột khác được hardlink.
2. Mọi query tự thêm điều kiện `_row_exists = 1`, nên dòng bị xóa biến mất khỏi kết quả.
3. Byte thật của dòng bị xóa vẫn nằm trong part cho tới khi part đó được **merge**. Lúc merge, dòng có `_row_exists = 0` bị bỏ.

`lightweight_deletes_sync` mặc định **2**: lệnh chờ tới khi mọi replica đã áp xong mask. Bảng có projection thì lệnh **báo lỗi** theo mặc định ([performance mục 5](clickhouse_performance.md#5-projections-alternative-sort-orders)).

### 4.2 Lightweight UPDATE (BETA trong 25.8)

```sql
UPDATE orders SET status = 'cancelled' WHERE id = 7;
```

Lệnh này ghi một **patch part** nhỏ chứa giá trị mới. Query đọc áp patch ngay (`apply_patch_parts = true`), nên giá trị mới hiện ra lập tức. Merge về sau gộp patch vào part chính. Bảng phải bật `enable_block_number_column` và `enable_block_offset_column` (mặc định tắt). Tính năng đang ở mức BETA (`enable_lightweight_update`), nên cần thử kỹ trên phiên bản chạy thật trước khi dựa vào nó. Nguồn: [UPDATE statement](https://clickhouse.com/docs/reference/statements/update).

### 4.3 "Không hiện khi SELECT" khác "đã xóa khỏi mọi nơi"

Với yêu cầu xóa dữ liệu cá nhân (GDPR), phải xác định phạm vi:

| Nơi còn dữ liệu | Sau lightweight DELETE | Cách xử lý |
|---|---|---|
| Kết quả SELECT | Đã ẩn | — |
| Byte trong part đang Active | **Còn**, tới khi merge | `OPTIMIZE ... FINAL` trên partition liên quan, hoặc `ALTER ... DELETE` (viết lại part ngay) |
| Part Outdated chờ dọn | Còn tới 480 giây | Chờ |
| Replica khác | Áp mask theo replication | Kiểm tra trên từng replica |
| Backup | **Còn** | Chính sách giữ backup; hoặc xóa có chọn lọc khi restore |
| Kafka, file raw, bảng staging | **Còn** | Ngoài phạm vi ClickHouse |
| Bảng đích của MV | **Còn**: MV không nhận DELETE | Xóa riêng ở từng bảng đích |

Đừng hứa "một lệnh DELETE là xong". Viết quy trình xóa có danh sách từng nơi và cách kiểm chứng.

## 5. TTL: điều kiện hết hạn, không phải đồng hồ hẹn giờ

```sql
ALTER TABLE events MODIFY TTL
    event_time + INTERVAL 30 DAY TO VOLUME 'cold',   -- chuyển sang ổ rẻ
    event_time + INTERVAL 365 DAY DELETE;            -- xóa
```

### 5.1 Cơ chế

```text
Lúc ghi part: tính min/max TTL của part, lưu vào metadata
Merge nền:    khi now() > hạn TTL của part, part được chọn cho một merge TTL
              → viết lại part không còn dòng quá hạn (hoặc chuyển part sang volume khác)
Giới hạn:     merge_with_ttl_timeout = 14.400 giây (4 giờ): khoảng chờ tối thiểu
              trước khi lặp lại merge TTL xóa
```

Theo default, dòng quá hạn có thể **còn hiện thêm vài giờ** sau hạn. Nếu báo cáo tuyệt đối không được trả dòng quá hạn, thêm điều kiện vào query (`WHERE event_time > now() - INTERVAL 365 DAY`) thay vì trông vào TTL. Nguồn: [TTL](https://clickhouse.com/docs/concepts/features/operations/delete/ttl).

### 5.2 Hai tối ưu hay quên

- **`ttl_only_drop_parts = 1`**: nếu TTL trùng ranh giới partition (partition theo tháng, TTL theo tháng), chỉ xóa nguyên part khi **mọi dòng** đều hết hạn, không viết lại part. Rẻ hơn hẳn. Mặc định `false`.
- **TTL rollup** (`GROUP BY ... SET ...`): thay vì xóa, gộp dữ liệu cũ thành dòng tổng hợp. Khóa GROUP BY phải là tiền tố của primary key.

TTL cũng không xóa dữ liệu ở bảng đích của MV. Bảng đích cần TTL riêng.

## 6. Tombstone và dữ liệu bị gửi lại muộn

### 6.1 Vì sao không được xóa tombstone sớm

```text
v1 (alive, amount=100) → v2 (is_deleted=1) → bản v1 cũ bị replay
Giữ v2:         FINAL chọn v2 (version cao nhất) → đã xóa → entity không hiện  ✓
Đã dọn v2 sớm:  FINAL chỉ còn thấy v1                → entity SỐNG LẠI           ✗
```

`ReplacingMergeTree(version, is_deleted)` giữ tombstone qua merge thông thường; dọn vật lý cần cleanup thử nghiệm ([engines mục 3.3](clickhouse_engines.md#33-xoa-cot-is_deleted)). Câu hỏi là **khi nào** dọn thì an toàn.

### 6.2 Điều kiện an toàn để dọn

Tombstone chỉ được dọn khi **không còn nguồn nào** có thể gửi lại version cũ hơn nó:

| Nguồn có thể gửi bản cũ | Câu hỏi |
|---|---|
| Kafka | Retention bao lâu? Consumer có thể reset offset về đầu không? |
| Snapshot CDC ban đầu | Có thể chạy lại snapshot không? |
| Retry của producer | Retry tối đa bao lâu? |
| Backup và restore | Restore một bản cũ rồi replay tiếp thì sao? |
| Job backfill | Có đọc từ archive cũ không? |

Cần phân biệt hai trường hợp:

- **Replay đầy đủ theo thứ tự** (reset offset Kafka về 20 ngày trước và đọc lại hết): sự kiện xóa cũng được phát lại **sau** bản cũ, nên tombstone được ghi lại với version cao hơn. Trong lúc replay, entity có thể **sống lại tạm thời**, rồi biến mất khi tới sự kiện xóa. Báo cáo chạy đúng lúc đó sẽ sai, nhưng trạng thái cuối vẫn đúng.
- **Bản cũ đến mà không có sự kiện xóa đi sau** thì entity **sống lại vĩnh viễn**. Các nguồn điển hình: retry lẻ của producer gửi lại một bản cũ; restore một snapshot hay backup cũ hơn thời điểm xóa; replay có lọc (chỉ phát lại một số partition hay khoảng thời gian); topic Kafka dạng compacted đã dọn mất bản ghi xóa; job backfill đọc từ archive cũ.

Vì vậy, tombstone phải sống lâu hơn **khoảng thời gian dài nhất mà một bản cũ có thể đến một mình**, không chỉ lâu hơn retention của Kafka. Nếu không bảo đảm được, phải có cơ chế chặn khác: fence theo LSN nguồn, hoặc từ chối mọi bản có version nhỏ hơn mốc đã ghi nhận.

Không trộn một snapshot cũ vào bảng đang chạy chỉ vì gán cho nó số "epoch" lớn hơn. Hãy dựng bảng mới, đối soát tại một mốc cắt, rồi chuyển reader sang. Thứ tự nguồn canonical nằm ở [pipeline](../data_pipeline/source_order_snapshot.md).

## 7. Chọn cơ chế

| Nhu cầu | Cơ chế | Độ trễ thấy kết quả | Chi phí I/O |
|---|---|---|---|
| Trạng thái đổi liên tục (CDC) | Version mới + `ReplacingMergeTree` | Ngay (đọc `FINAL`) | Thấp lúc ghi; tốn lúc đọc |
| Sửa hàng loạt hiếm khi | `ALTER UPDATE` | Phút tới giờ | Quét mọi part; viết lại cột ở các part có dòng khớp |
| Sửa vài dòng, cần thấy ngay | Lightweight `UPDATE` (BETA) | Ngay | Nhỏ; patch được gộp khi merge |
| Xóa theo điều kiện | Lightweight `DELETE` | Ngay sau khi lệnh xong | Ghi `_row_exists`; byte còn tới khi merge |
| Xóa phải viết lại ngay | `ALTER DELETE` | Phút tới giờ | Viết lại part |
| Xóa theo tuổi | TTL (+ `ttl_only_drop_parts`) | Trễ tới vài giờ | Thấp nếu xóa nguyên part |
| Xóa theo tháng | `DROP PARTITION` | Ngay | Gần như 0 |

## 8. Bảng triệu chứng

| Triệu chứng | Giả thuyết A | Giả thuyết B | Bằng chứng phân biệt |
|---|---|---|---|
| Tổng của MV tăng sau replay | MV cộng payload lặp | GROUP BY key của MV sai | So raw theo ID/version với bảng đích; DDL của MV |
| DELETE mãi chưa xong | Mutation tồn đọng, I/O nặng | Replica hoặc Keeper có sự cố | `system.mutations` (`parts_to_do`, `latest_fail_reason`), `system.merges`, `system.replication_queue` |
| Dữ liệu quá hạn vẫn còn | Chưa tới lượt merge TTL (4 giờ) | Biểu thức TTL hoặc timezone sai | DDL, `system.parts` (`delete_ttl_info_min/max`), `now()` và timezone server |
| Dòng đã xóa xuất hiện lại | Tombstone bị dọn sớm | Version, key hoặc partition sai | Lịch sử version của entity; `SELECT ... FINAL` so với không FINAL |
| INSERT bị từ chối vì mutation | Quá nhiều mutation nhỏ (≥ 1.000) | Một mutation lỗi kẹt cả hàng | `system.mutations` lọc `NOT is_done` |

[Lab S03](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) đã chạy trên 25.8.1.5101: avg state, mutation cổ điển (tổng 31 thành 11) và TTL ép chạy (giữ dòng tương lai). Lab **chưa** đo độ trễ TTL nền, lightweight DELETE/UPDATE hay phạm vi xóa trong backup.

## 9. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Giải thích cho đồng nghiệp vì sao merge ở bảng nguồn không trừ lại ở bảng đích của MV, dùng bảng ở mục 1.2.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. MV ở mục 1, backfill ở mục 2, mutation ở mục 3–4, TTL ở mục 5, tombstone ở mục 6.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** đơn 7 có amount 100 ở nhóm A, đổi sang nhóm B với amount 120. Bảng tổng theo nhóm cần nhận những delta nào?
2. **Bác bỏ:** "TTL đã xóa dòng live sau 7 ngày, nên xóa tombstone sau 7 ngày cũng an toàn."
3. **Đổi điều kiện:** mỗi lần trạng thái đơn đổi, app gọi `ALTER TABLE orders UPDATE status = ... WHERE id = ...`. Có 50 lần đổi mỗi giây. Chuyện gì xảy ra?
4. **Đổi điều kiện:** tạo MV mới với `POPULATE` trên bảng đang nhận 10.000 dòng/giây. Rủi ro gì?
5. **Quyết định:** khách yêu cầu xóa toàn bộ dữ liệu của họ (GDPR) trong 30 ngày. Lập kế hoạch.

??? note "Đối chiếu sau khi tự làm"

    1. **Hai delta:** `(A, -100)` và `(B, +120)`. Chỉ gửi `(B, +120)` thì nhóm A vẫn giữ 100 nhầm. Chỉ gửi `(B, +20)` thì sai cả hai nhóm. Muốn làm vậy, pipeline phải biết cả **nhóm cũ** lẫn **giá trị cũ**, tức phải giữ state theo entity. Không có state đó thì dựng tổng từ bảng latest theo lịch (mục 1.3).
    2. **Sai.** TTL của dòng live và thời gian sống của tombstone trả lời hai câu hỏi khác nhau. Tombstone phải sống lâu hơn cửa sổ replay dài nhất của **mọi** nguồn (Kafka, snapshot, backup). Ví dụ Kafka giữ 30 ngày, tombstone chỉ giữ 7 ngày. Replay **đầy đủ** từ ngày 20 thì sự kiện xóa cũng được phát lại, nên entity chỉ sống lại tạm thời. Nhưng một bản cũ đến **một mình** (retry lẻ, restore snapshot cũ, replay có lọc, topic compacted) sau 7 ngày sẽ làm entity sống lại vĩnh viễn. TTL nền không biết những bản cũ đó sẽ đến. Phải kéo dài thời gian giữ tombstone, chặn replay bằng fence, hoặc dựng lại riêng.
    3. Mỗi lệnh tạo một mutation; 50 lệnh mỗi giây thì sau 20 giây đã có 1.000 mutation chưa xong, và **INSERT bị từ chối** (`number_of_mutations_to_throw` = 1.000). Mỗi mutation lại quét cột `id` của mọi part và viết lại cột `status` của cả part chứa đơn đó, nên đĩa quá tải. Sửa: insert version mới vào `ReplacingMergeTree` thay vì UPDATE. Nếu bắt buộc UPDATE thì xét lightweight UPDATE (BETA), và chỉ sau khi thử tải.
    4. Theo tài liệu, dòng insert trong lúc MV đang được tạo và populate sẽ **không** vào bảng đích, tức bị thiếu. Với 10.000 dòng/giây và một lần populate kéo dài vài phút, có thể thiếu hàng triệu dòng mà không có lỗi nào. Chưa kể không có bước nào kiểm tra tổng sau đó. Dùng cách mốc cắt ở mục 2, kèm bước đối soát.
    5. Kế hoạch có các bước: (a) liệt kê mọi nơi chứa dữ liệu của khách theo bảng mục 4.3, gồm mọi bảng đích của MV; (b) `ALTER TABLE ... DELETE WHERE tenant_id = X` trên từng bảng, hoặc `DROP PARTITION` nếu partition theo tenant, để byte bị xóa thật chứ không chỉ bị ẩn; (c) chờ mutation xong trên mọi replica (`mutations_sync = 2` hoặc theo dõi `system.mutations`); (d) xử lý backup: hết hạn theo chính sách hoặc ghi nhận ngoại lệ; (e) xóa ở Kafka, raw và staging; (f) kiểm chứng bằng count = 0 trên mọi bảng và mọi replica; (g) giữ biên bản. Thời hạn 30 ngày phải tính cả thời gian giữ backup.

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó tự tạo một biến thể: restore bảng nguồn từ backup 3 ngày trước rồi replay Kafka. Dự đoán entity nào có thể sống lại và phép kiểm tra nào phát hiện được.

**Bài toán thiết kế:** so ba phương án cho bảng doanh thu theo nhóm từ CDC: (1) delta có state ở Flink; (2) refreshable MV từ bảng latest; (3) VersionedCollapsing. Nêu yêu cầu độ trễ, tài nguyên, replay và retention, khả năng rút lại, cách rollback và đối soát, và dữ kiện nào khiến bạn đổi phương án. Đối chiếu tại [tình huống C](clickhouse_reasoning_cases.md).
