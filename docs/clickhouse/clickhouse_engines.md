---
title: "ClickHouse Table Engines — chọn hợp đồng dữ liệu trước tên engine"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Họ MergeTree self-managed; thuật toán merge đối chiếu source v25.8.1.5101-lts; S01/S02 đã chạy trên 25.8.1.5101; không suy default Cloud"
source_count: 17
---

# ClickHouse Table Engines

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [write path](clickhouse_write_consistency.md).

**Bài này dành cho ai:** người đã biết part và merge ([storage](clickhouse_storage_internals.md)), cần chọn engine cho một bảng thật: lưu sự kiện, giữ trạng thái mới nhất từ CDC, hay giữ số liệu tổng hợp sẵn.

**Học xong bạn làm được:**

1. Với cùng một chuỗi dòng đầu vào, dự đoán kết quả của từng engine **trước merge**, **sau merge** và khi đọc bằng `FINAL`.
2. Chọn engine dựa trên ý nghĩa dữ liệu (lịch sử, trạng thái mới nhất, hay tổng đóng góp), không dựa vào tên engine.
3. Nhận ra các bẫy làm sai số liệu: version không ổn định, key chứa cột hay thay đổi, replay, MV không tự sửa.

Bài chịu trách nhiệm I02, I06–I08 và I15 trong [ma trận roadmap](roadmap.md). Quy tắc chọn dòng được đối chiếu trực tiếp với thuật toán merge ở tag **v25.8.1.5101-lts**.

## 1. Chọn ý nghĩa dữ liệu trước, tên engine sau

Ba dòng đến lần lượt cho đơn hàng `id=7`:

```text
(id=7, version=1, amount=100)     tạo đơn
(id=7, version=2, amount=120)     sửa số tiền
(id=7, version=2, amount=120)     consumer gửi lại (replay) dòng thứ hai
```

"Đúng" phụ thuộc vào câu hỏi nghiệp vụ:

| Câu hỏi | Đáp án đúng | Engine thường dùng |
|---|---|---|
| "Đã nhận những sự kiện nào?" (audit) | 3 dòng, hoặc 2 nếu replay được loại | `MergeTree` + danh tính sự kiện |
| "Đơn hàng 7 hiện có số tiền bao nhiêu?" (latest state) | 120 | `ReplacingMergeTree(version)` |
| "Tổng doanh thu?" (aggregate) | 120, không phải 340 hay 220 | `SummingMergeTree`/`AggregatingMergeTree` **với dữ liệu delta đúng** |

Engine không biết nghiệp vụ của bạn. Nó chỉ áp **một quy tắc gộp dòng cố định khi merge**. Chọn sai ý nghĩa thì engine "đúng" vẫn cho số sai.

## 2. MergeTree: không gộp gì cả

```sql
CREATE TABLE order_events
(
    tenant_id UInt32,
    id        UInt64,
    ts        DateTime('UTC'),
    amount    Decimal(18, 2)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (tenant_id, ts, id);
```

Merge của `MergeTree` chỉ sắp lại dòng: 3 dòng vào là 3 dòng ra, kể cả dòng trùng. Đây là engine cho **lịch sử bất biến**: log, click, giao dịch đã chốt. Nguồn: [MergeTree reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/mergetree).

Chống trùng do retry phải làm ở đường ghi (insert dedup, xem [write path mục 5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication)), không phải ở engine. Lưu ý: `MergeTree` không replicated mặc định **không** dedup.

## 3. ReplacingMergeTree: giữ phiên bản mới nhất

### 3.1 Quy tắc chính xác

```sql
CREATE TABLE current_orders
(
    tenant_id UInt32,
    id        UInt64,
    version   UInt64,
    amount    Decimal(18, 2)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (tenant_id, id);
```

Khi merge, với mỗi nhóm dòng có **cùng toàn bộ sorting key** `(tenant_id, id)`, engine giữ lại đúng một dòng:

1. **Có cột version:** giữ dòng có `version` lớn nhất.
2. **Version bằng nhau, hoặc không khai báo version:** giữ dòng **đến sau cùng**. Source dùng phép so sánh `>=` với chú thích *"we select the last row for the same version values"* ([ReplacingSortedAlgorithm.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/Merges/Algorithms/ReplacingSortedAlgorithm.cpp)).

Lần ví dụ ở mục 1 (ba dòng, ba INSERT riêng):

| Thời điểm | `SELECT *` thấy | `SELECT ... FINAL` thấy |
|---|---|---|
| Ngay sau 3 INSERT (3 part) | 3 dòng: 100, 120, 120 | 1 dòng: v2, 120 |
| Sau khi merge gộp cả 3 part | 1 dòng: v2, 120 | 1 dòng: v2, 120 |
| Sau khi merge chỉ gộp 2 part đầu | 2 dòng: 120 (đã gộp), 120 (bản replay) | 1 dòng |

Hàng cuối là điều nhiều người bất ngờ: **merge không có thời hạn và không bắt buộc gộp hết.** Hai part rất lớn có thể không bao giờ được merge với nhau ([storage mục 7.2](clickhouse_storage_internals.md#72-chon-part-nao-e-merge)). Vì thế mọi query cần "latest" phải tự hòa giải lúc đọc.

### 3.2 Ba cách đọc "latest"

```sql
-- (a) FINAL: áp quy tắc engine ngay lúc đọc
SELECT * FROM current_orders FINAL WHERE tenant_id = 7;

-- (b) argMax: tự viết quy tắc chọn
SELECT tenant_id, id,
       argMax(tuple(amount), version).1 AS amount
FROM current_orders
WHERE tenant_id = 7
GROUP BY tenant_id, id;

-- (c) LIMIT BY: lấy dòng đầu mỗi nhóm sau khi sort
SELECT * FROM current_orders
WHERE tenant_id = 7
ORDER BY tenant_id, id, version DESC
LIMIT 1 BY tenant_id, id;
```

| Cách | Đúng khi | Lưu ý |
|---|---|---|
| `FINAL` | Luôn theo đúng quy tắc engine (mục 3.1) | Phải đọc cả cột key, version, và mọi part chứa key đó. Tốn hơn đọc thường. Không nên mặc định là chậm hơn `argMax`: trong [E6](clickhouse_measurements.md#e6-oc-trang-thai-moi-nhat-thuong-final-argmax) (2 triệu id, 2–3 version, 5 part, một node), FINAL nhanh hơn khoảng 2,8 lần và tốn RAM ít hơn khoảng 6 lần; sau merge thì gần như miễn phí. Một bộ dữ liệu không đủ để thành quy tắc: đo cả hai trên bảng của bạn |
| `argMax` | Version không bao giờ bằng nhau | Khi version bằng nhau, dòng được chọn **không** chắc giống `FINAL`. Gói nhiều cột vào `tuple` để mọi cột lấy từ cùng một dòng |
| `LIMIT 1 BY` | Như `argMax` | Cần sort; tốn RAM khi nhiều nhóm |

Setting `do_not_merge_across_partitions_select_final = 1` cho FINAL xử lý từng partition độc lập. Chỉ an toàn khi mọi phiên bản của một entity luôn nằm cùng một partition (mục 3.4).

### 3.3 Xóa: cột `is_deleted`

```sql
ENGINE = ReplacingMergeTree(version, is_deleted)   -- is_deleted UInt8: 0 hoặc 1
```

| Thao tác | Kết quả |
|---|---|
| Insert dòng mới nhất với `is_deleted = 1` | Đánh dấu entity đã xóa (tombstone) |
| `SELECT ... FINAL` | Entity **không hiện**: đọc FINAL bật chế độ cleanup ([ReadFromMergeTree.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/ReadFromMergeTree.cpp)) |
| Merge nền thông thường | **Giữ** dòng tombstone. Đây là điều cần thiết: nếu bản `version=1` cũ đến muộn, tombstone `version=3` vẫn thắng |
| Dọn tombstone vật lý | Cần `allow_experimental_replacing_merge_with_cleanup` (mặc định `false`, đang thử nghiệm) và `OPTIMIZE ... FINAL CLEANUP` |

Giá trị `is_deleted` khác 0 và 1 làm merge báo lỗi `INCORRECT_DATA`. Khi nào dọn tombstone là an toàn được bàn ở [lifecycle mục 6](clickhouse_lifecycle_internals.md#6-tombstone-va-du-lieu-bi-gui-lai-muon). Nguồn: [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

### 3.4 Bốn bẫy thường gặp

1. **Đưa cột hay thay đổi vào `ORDER BY`.** Ví dụ `ORDER BY (tenant_id, status, id)`: đơn đổi `status` thì key mới khác key cũ, nên thành **hai entity**, và không bao giờ được gộp. Sorting key chỉ chứa danh tính không đổi.
2. **Partition theo cột hay thay đổi.** Merge không gộp qua partition. `PARTITION BY toYYYYMM(updated_at)` làm bản sửa tháng 1 và bản gốc tháng 12 không bao giờ gặp nhau. Hãy partition theo thời điểm **tạo** entity, hoặc theo cột không đổi.
3. **Dùng thời gian nhận dữ liệu làm version.** Hai consumer nhận lệch thứ tự thì bản cũ có thể có thời gian nhận mới hơn. Version phải đến từ **thứ tự ở nguồn**: LSN (Log Sequence Number: số thứ tự tăng dần mà database nguồn gán cho mỗi bản ghi trong nhật ký giao dịch), sequence, hoặc `updated_at` của nguồn nếu được bảo đảm tăng. Cách ánh xạ LSN của SQL Server nằm ở [source-order pipeline](../data_pipeline/source_order_snapshot.md).
4. **Tin rằng ReplacingMergeTree sửa luôn bảng tổng hợp.** Một MV cộng `amount` đã cộng cả 100 lẫn 120. Merge ở bảng nguồn không trừ lại ở bảng đích ([write path mục 9](clickhouse_write_consistency.md#9-cac-cong-viec-nen-khong-phai-update), [Lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10)).

## 4. SummingMergeTree: cộng dồn đóng góp

```sql
CREATE TABLE revenue_daily
(
    tenant_id UInt32,
    day       Date,
    revenue   Decimal(18, 2),
    orders    Int64
)
ENGINE = SummingMergeTree
ORDER BY (tenant_id, day);
```

Quy tắc khi merge, với mỗi nhóm cùng sorting key ([SummingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/summingmergetree), [SummingSortedAlgorithm.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/Merges/Algorithms/SummingSortedAlgorithm.cpp)):

- Cột số **không thuộc key** được cộng lại. Có thể chỉ định danh sách cột cần cộng: `SummingMergeTree((revenue, orders))`.
- Dòng mà **mọi cột cộng đều bằng 0** bị bỏ.
- Cột không thuộc key mà cũng không cộng được (ví dụ String) giữ **một giá trị bất kỳ** trong nhóm. Đừng lưu "latest" ở đây.

Hai dòng `(7, 2026-12-24, 100)` và `(7, 2026-12-24, 120)` nghĩa là **tổng 220**, không phải "100 được sửa thành 120". Muốn sửa đơn từ 100 thành 120, pipeline phải gửi **delta**: `-100` rồi `+120`, hoặc gộp thành `+20`. Điều này đòi hỏi:

- Kiểu có dấu: `Decimal` hoặc `Int64`. Với `UInt` thì `-100` bị tràn số.
- Pipeline biết giá trị cũ chính xác.
- Replay không gửi lại delta hai lần. Engine không có cơ chế nào chống điều này.

Đọc luôn phải `GROUP BY` và `sum` lại, vì có thể còn nhiều part chưa merge:

```sql
SELECT tenant_id, day, sum(revenue), sum(orders)
FROM revenue_daily
GROUP BY tenant_id, day;
```

## 5. AggregatingMergeTree: lưu trạng thái tổng hợp

### 5.1 Vì sao cần "state"

Trung bình không cộng dồn được. Part A có trung bình 10 trên 100 dòng, part B có trung bình 90 trên 1 dòng. Trung bình hai số trung bình là 50, nhưng đúng phải là `(1000 + 90) / 101 ≈ 10,8`. Muốn gộp đúng thì phải giữ **(tổng, số lượng)** chứ không phải kết quả cuối. Cặp đó gọi là **aggregate state**.

```sql
CREATE TABLE latency_hourly
(
    service String,
    hour    DateTime,
    avg_ms  AggregateFunction(avg, Float64),
    p95_ms  AggregateFunction(quantile(0.95), Float64),
    users   AggregateFunction(uniq, UInt64)
)
ENGINE = AggregatingMergeTree
ORDER BY (service, hour);

CREATE MATERIALIZED VIEW latency_hourly_mv TO latency_hourly AS
SELECT service,
       toStartOfHour(ts)          AS hour,
       avgState(ms)               AS avg_ms,
       quantileState(0.95)(ms)    AS p95_ms,
       uniqState(user_id)         AS users
FROM requests
GROUP BY service, hour;

-- Đọc: hậu tố -Merge gộp các state còn lại rồi tính kết quả
SELECT service, hour,
       avgMerge(avg_ms), quantileMerge(0.95)(p95_ms), uniqMerge(users)
FROM latency_hourly
GROUP BY service, hour;
```

Luồng: mỗi block insert vào `requests` → MV tính `...State` cho block đó → ghi vào `latency_hourly` → merge nền gộp các state cùng key → reader dùng `...Merge` để gộp nốt phần còn lại. Kiểu state phải khớp chính xác hàm và tham số: state của `quantile(0.95)` không gộp được với `quantile(0.99)`. Nguồn: [AggregatingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/aggregatingmergetree), [functions/combinators](clickhouse_functions.md).

### 5.2 SimpleAggregateFunction: khi kết quả cũng là state

Với `sum`, `min`, `max`, `any`, gộp hai kết quả trung gian bằng chính phép đó vẫn cho kết quả đúng: `max(max(A), max(B)) = max(A ∪ B)`. Những cột này dùng `SimpleAggregateFunction(max, Float64)`: lưu như số thường, đọc trực tiếp được, nhẹ hơn `AggregateFunction`. `avg`, `quantile` và `uniq` không có tính chất này. Nguồn: [SimpleAggregateFunction](https://clickhouse.com/docs/reference/data-types/simpleaggregatefunction).

### 5.3 Mergeable không có nghĩa là idempotent

State gộp được (*mergeable*) **không** có nghĩa là gộp hai lần vẫn đúng (*idempotent*). Replay một block thì `sumState` cộng thêm một lần nữa. Riêng `uniqState` thì không đổi vì đếm phần tử phân biệt, nhưng đó là tính chất của từng hàm, không phải của engine. Phân tích chi tiết ở [functions](clickhouse_functions.md).

## 6. CollapsingMergeTree và VersionedCollapsingMergeTree

### 6.1 CollapsingMergeTree

Ứng dụng tự gửi cặp "hủy rồi thay": dòng `sign = -1` hủy trạng thái cũ, dòng `sign = +1` ghi trạng thái mới. Merge xóa các cặp `+1/-1` cùng key.

```text
(id=7, amount=100, sign=+1)     tạo đơn
(id=7, amount=100, sign=-1)     hủy trạng thái cũ (phải chép ĐÚNG giá trị cũ)
(id=7, amount=120, sign=+1)     trạng thái mới
→ sau merge: (id=7, amount=120, sign=+1)
```

Đọc đúng mà không cần chờ merge: `SELECT sum(amount * sign) ... HAVING sum(sign) > 0`. Engine đòi ứng dụng biết giá trị cũ, và đòi các dòng đến đúng thứ tự (dòng hủy sau dòng được hủy). Mất dòng hủy hoặc replay một dòng `+1` thì sai tổng, và engine không phát hiện được. Nguồn: [CollapsingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/collapsingmergetree).

### 6.2 VersionedCollapsingMergeTree

Thêm cột version để ghép cặp hủy theo `(key, version)`, nên các dòng đến **sai thứ tự** vẫn ghép đúng. Khi sửa v1 thành v2: dòng hủy mang `version = 1` (trỏ vào bản cũ), dòng mới mang `version = 2`. Gán v2 cho cả hai dòng là sai. Nguồn: [VersionedCollapsingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/versionedcollapsingmergetree).

So với `ReplacingMergeTree`: nhóm Collapsing cho phép **tổng hợp đúng mà không cần FINAL** (chỉ cần `sum(x * sign)`). Đổi lại, producer phải giữ trạng thái cũ để sinh dòng hủy.

## 7. Integration Engines

<span id="71-kafka-engine"></span>
<span id="72-s3-engine"></span>
<span id="73-postgresql-engine"></span>
<span id="74-jdbc-mysql-engine"></span>

Các engine này không lưu dữ liệu trong part MergeTree. Chúng đọc hoặc ghi hệ thống khác.

| Engine | Dữ liệu và tiến độ nằm ở đâu | Bẫy cần kiểm tra |
|---|---|---|
| `Kafka` | Kafka log và consumer group; một MV chuyển từng block sang bảng MergeTree đích | Offset commit và việc ghi vào bảng đích là hai bước, nên replay có thể tạo trùng; message lỗi định dạng phải có chính sách xử lý rõ |
| `S3` / hàm `s3()` | Object storage | Quyền truy cập, chi phí request, file bị sửa trong lúc đọc. Khác hẳn **S3 disk** của MergeTree (part lưu trên S3) |
| `PostgreSQL` / `MySQL` | Server ngoài; mỗi query gửi qua kết nối | Tạo tải lên nguồn; không có transaction chung với ClickHouse |
| `JDBC` (bridge) | ClickHouse gọi ra DB ngoài qua bridge | Ngược chiều với **Flink dùng JDBC ghi vào ClickHouse qua HTTP 8123** |

Nguồn: [integration engines](https://clickhouse.com/docs/reference/engines/table-engines/integrations), [Kafka](https://clickhouse.com/docs/reference/engines/table-engines/integrations/kafka), [S3](https://clickhouse.com/docs/reference/engines/table-engines/integrations/s3), [PostgreSQL](https://clickhouse.com/docs/reference/engines/table-engines/integrations/postgresql). Pipeline thực tế của dự án nằm ở [data pipeline](../data_pipeline/roadmap.md).

## 8. Special Engines

<span id="81-dictionary-engine"></span>
<span id="82-buffer-engine"></span>
<span id="83-null-engine"></span>

| Engine | Làm gì | Khi dùng | Bẫy |
|---|---|---|---|
| `Dictionary` | Bảng tra cứu nạp vào RAM, tự làm mới theo lịch | Tra dimension nhanh thay cho JOIN | Làm mới có độ trễ; không phải snapshot nhất quán với bảng fact |
| `Buffer` | Gom dòng trong RAM rồi flush sang bảng đích | Hệ thống cũ chưa có async insert | Mất khi server crash; không atomic. Thường nên dùng async insert |
| `Null` | Bỏ dữ liệu, nhưng MV gắn vào vẫn chạy | Chỉ giữ dữ liệu đã biến đổi ở bảng đích, không giữ raw | Không có raw để rebuild hay đối soát |
| `Memory` | Giữ toàn bộ trong RAM | Dữ liệu tạm, nhỏ | Mất khi restart |
| `Distributed` | Định tuyến tới bảng local ở các shard | Mọi cluster nhiều shard | Không lưu dữ liệu, không tạo replication ([write path mục 7](clickhouse_write_consistency.md#7-ghi-qua-bang-distributed)) |

Nguồn: [special engines](https://clickhouse.com/docs/reference/engines/table-engines/special), [dictionaries](https://clickhouse.com/docs/concepts/dictionaries). Họ `Log` (`TinyLog`, `Log`, `StripeLog`) dành cho bảng nhỏ, ghi một lần; không có index, merge hay replication. Xem [Log family](https://clickhouse.com/docs/reference/engines/table-engines/log-family).

## 9. Bảng chọn engine

| Bạn cần | Chọn | Đọc bằng | Chi phí chuyển sang |
|---|---|---|---|
| Lịch sử sự kiện bất biến | `MergeTree` | Query thường | Dedup phải làm ở đường ghi |
| Trạng thái mới nhất từ CDC | `ReplacingMergeTree(version, is_deleted)` | `FINAL` hoặc `argMax` | Hòa giải lúc đọc; version phải đến từ thứ tự nguồn |
| Tổng cộng được, nguồn gửi delta | `SummingMergeTree` | `GROUP BY` + `sum` | Pipeline phải tính delta đúng và không replay |
| Tổng hợp phức tạp (avg, quantile, uniq) | `AggregatingMergeTree` + MV | `...Merge` | Lưu state; không tự sửa khi nguồn thay đổi |
| Tổng hợp đúng cả khi sửa, không muốn FINAL | `VersionedCollapsingMergeTree` | `sum(x * sign)` | Producer phải phát dòng hủy |
| Báo cáo latest cộng tổng hợp | **Hai bảng:** Replacing cho latest; tổng hợp tính từ latest theo lịch, hoặc delta có state ở pipeline | | Xem [tình huống C](clickhouse_reasoning_cases.md) |

Lab đã chạy: [S01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) (plain 3 dòng, tổng 60; FINAL 2 dòng, tổng 50) và [S02](labs/02_mv_versions.sql) (nguồn sau merge 200, MV vẫn 300). Hai lab này không kiểm thử mọi engine trong bài.

## 10. Vì sao "gộp khi merge" thay vì "sửa khi ghi"

| | Sửa khi ghi (B-tree, OLTP) | Gộp khi merge (họ MergeTree) |
|---|---|---|
| Ghi một bản sửa | Tìm dòng cũ, khóa, sửa tại chỗ | Append một dòng mới |
| Đọc ngay sau ghi | Luôn thấy bản mới, một bản duy nhất | Có thể thấy nhiều bản; cần FINAL/argMax |
| Ghi hàng triệu dòng mỗi giây | Tra index cho từng dòng là nút cổ chai | Ghi tuần tự theo cột |
| Quy tắc gộp | Ứng dụng tùy ý | Cố định theo engine |

Đây là suy luận từ cơ chế: chi phí "tìm và sửa" được dời từ đường ghi sang merge nền và đường đọc. Lựa chọn này hợp khi tỉ lệ sửa thấp so với tổng dữ liệu, và khi query chấp nhận được chi phí hòa giải. Nó **không** hợp khi phần lớn dòng bị sửa liên tục và mọi lần đọc cần thấy bản mới ngay. Khi đó nguồn sự thật nên ở OLTP.

## 11. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Giải thích cho người chỉ biết Excel vì sao ba dòng `id=7` ở mục 1 cho ba đáp án "đúng" khác nhau, và engine nào cho đáp án nào.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Latest ở mục 3, tổng ở mục 4–5, dòng hủy ở mục 6.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** `ReplacingMergeTree(version)`, hai dòng `(id=7, v=2, amount=120)` và `(id=7, v=2, amount=130)` đến lần lượt. `FINAL` trả gì? `argMax(amount, version)` trả gì?
2. **Bác bỏ:** "Đã dùng ReplacingMergeTree thì MV cộng doanh thu sẽ tự đúng sau khi merge."
3. **Đổi điều kiện:** `ORDER BY (tenant_id, region, id)` và khách đổi `region` từ A sang B. Đọc FINAL thấy gì?
4. **Đổi điều kiện:** `PARTITION BY toYYYYMM(updated_at)`. Bản v1 vào tháng 11, bản v2 vào tháng 12. Merge có gộp không? `FINAL` có ra một dòng không?
5. **Thiết kế:** CDC từ PostgreSQL gửi insert/update/delete của bảng `orders`. Dashboard cần (a) chi tiết đơn hiện tại, (b) doanh thu theo ngày. Chọn engine cho từng nhu cầu.

??? note "Đối chiếu sau khi tự làm"

    1. **`FINAL` trả 130**: version bằng nhau thì giữ dòng đến sau (so sánh `>=` trong `ReplacingSortedAlgorithm`). **`argMax` không bảo đảm** cùng kết quả, vì với hai giá trị version bằng nhau, hàm có thể trả 120 hoặc 130. Bài học: version bằng nhau nhưng payload khác là dấu hiệu nguồn có vấn đề. Pipeline CDC nên phát hiện trường hợp này thay vì để tie-break quyết định.
    2. **Sai.** MV chạy trên **từng block insert** vào nguồn, nên đã cộng cả 100 lẫn 120. Merge ở bảng nguồn chỉ thay đổi part của bảng nguồn, không gửi gì sang bảng đích. [Lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10): nguồn còn 200, MV vẫn 300.
    3. **Thấy hai dòng**: `(…, A, 7)` và `(…, B, 7)` là hai sorting key khác nhau, nên là hai entity, và không bao giờ được gộp. Doanh thu bị đếm đôi. Sửa: bỏ `region` khỏi `ORDER BY`, chỉ giữ danh tính không đổi `(tenant_id, id)`.
    4. **Merge không gộp**, vì hai partition khác nhau. **`FINAL` vẫn ra một dòng** với mặc định `do_not_merge_across_partitions_select_final = 0`: FINAL hòa giải theo key xuyên partition, nhưng phải tốn công đọc cả hai partition mỗi lần. Bật setting đó lên `1` để FINAL nhanh hơn thì kết quả **sai** (hai dòng). Sửa gốc: partition theo `created_at` (không đổi) thay vì `updated_at`.
    5. **(a)** `ReplacingMergeTree(lsn, is_deleted)`, `ORDER BY (tenant_id, order_id)`, version là thứ tự nguồn (LSN), đọc bằng `FINAL`. **(b)** Không cộng thẳng mọi bản update, vì sẽ cộng trùng. Có ba lựa chọn: (i) tính doanh thu từ bảng (a) bằng `FINAL` theo lịch (refreshable MV hoặc job), độ trễ bằng chu kỳ chạy; (ii) pipeline (ví dụ Flink) giữ giá trị cũ, phát delta `-cũ/+mới` vào `SummingMergeTree`, phải bảo đảm không replay trùng delta; (iii) `VersionedCollapsingMergeTree`. Chọn theo yêu cầu độ trễ và khả năng giữ state ở pipeline: xem [tình huống C](clickhouse_reasoning_cases.md).

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó thêm một biến thể: đơn hàng bị xóa (`is_deleted = 1`, v3), rồi một bản v1 cũ bị replay. Dự đoán `FINAL` trả gì trước và sau khi merge, rồi đối chiếu với [lifecycle mục 6](clickhouse_lifecycle_internals.md#6-tombstone-va-du-lieu-bi-gui-lai-muon).
