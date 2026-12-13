---
title: "ClickHouse storage internals — từ dòng dữ liệu đến part, mark và merge"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "MergeTree self-managed; mô hình Wide/Compact và sparse index; không mô tả SharedMergeTree Cloud"
source_count: 11
---

# ClickHouse storage internals — từ dòng dữ liệu đến part, mark và merge

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Fundamentals](clickhouse_fundamentals.md).

Bài này chịu trách nhiệm cho cấu trúc lưu trữ và vòng đời part (I04, I05, I07). Sau bài, bạn cần giải thích được vì sao đổi `ORDER BY` làm thay đổi lượng dữ liệu phải đọc, và vì sao tăng số lần insert có thể tăng công việc nền dù tổng số dòng không đổi.

Code-level trace có tag cố định ở [source walkthrough](clickhouse_source_walkthrough.md); TTL/mutation/state ở [lifecycle](clickhouse_lifecycle_internals.md). Mô hình dưới đây là MergeTree self-managed, không đồng nhất file layout với SharedMergeTree Cloud.

## 1. Một kho hồ sơ có nhiều tập đã xếp thứ tự

Hình dung mỗi đợt nhận hồ sơ được xếp rồi đóng thành một tập. Mục lục ghi vài điểm mốc giúp tìm vùng có khả năng chứa hồ sơ cần; khi có nhiều tập nhỏ, người quản kho gộp chúng thành tập lớn hơn.

Ánh xạ: tập hồ sơ là **part**; vùng dòng giữa các mốc là **granule**; primary index lưu giá trị khóa tại mốc; **mark** giúp tìm vị trí đọc trong dữ liệu cột. Giới hạn: một part chứa nhiều cột và metadata; một vùng logic không tương ứng đúng một lần đọc đĩa. Các part được xếp thứ tự riêng, không phải một tệp duy nhất được sắp xếp toàn cục.

## 2. Phân biệt sáu đơn vị trước khi lần luồng

| Đơn vị | Chứa/biểu diễn gì | Không nên nhầm với |
|---|---|---|
| Partition | Nhóm dữ liệu theo biểu thức `PARTITION BY`; ranh giới quản lý và merge | Shard hoặc một file |
| Part | Một tập dữ liệu đã sắp xếp kèm metadata; thuộc một partition | Toàn bộ partition |
| Granule | Vùng dòng logic dùng khi chọn phạm vi đọc | Buffer thực thi hoặc block nén |
| Primary index entry | Giá trị primary key ở đầu granule | Con trỏ tới từng dòng hay ràng buộc unique |
| Mark | Thông tin vị trí để tìm dữ liệu tương ứng trong stream cột | Giá trị primary key |
| Compressed block | Khối byte nén phải đọc/giải nén | Một granule có kích thước cố định |

Trong Wide part, dữ liệu cột được lưu thành các file riêng; Compact gom dữ liệu cột vào một file. Cả hai vẫn dùng mô hình dữ liệu cột. Kích thước granule chịu ảnh hưởng của `index_granularity` và `index_granularity_bytes`; không kết luận mọi granule luôn có 8.192 dòng. Xem [MergeTree: data storage](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/mergetree).

### Serialization và codec là hai lớp

Cột số/chuỗi/Nullable/LowCardinality có biểu diễn và các stream metadata khác nhau trước khi nén; mark giúp định vị trong stream/compressed block, không phải địa chỉ row nghiệp vụ. Codec như Delta biến đổi giá trị chênh lệch trước một codec nén như ZSTD/LZ4 theo tổ hợp hỗ trợ. Dữ liệu có locality khác có thể cho ratio/CPU khác; `LowCardinality` là type representation, không thay cho codec. Nguồn: [column codecs](https://clickhouse.com/docs/reference/statements/create/table#column-compression-codecs).

Quan sát `system.columns`/`system.parts` và `SHOW CREATE TABLE` để so byte compressed/uncompressed, part type và codec trên cùng dữ liệu. Đổi codec cho dữ liệu mới khác materialize/rewrite phần cũ. Không đo ratio của một part mới rồi suy toàn bộ lịch sử hoặc RAM execution đã đổi giống nhau.

### Vì sao dùng part đã sort, sparse index và merge nền?

Các cơ chế trên được mô tả trong [parts](https://clickhouse.com/docs/concepts/core-concepts/parts), [primary index](https://clickhouse.com/docs/concepts/core-concepts/primary-indexes) và [merges](https://clickhouse.com/docs/concepts/core-concepts/merges). Bảng dưới là **lý giải đánh đổi suy ra từ cơ chế**, không khẳng định ý định lịch sử của người thiết kế.

| Lựa chọn | Công việc được giảm/chuyển | Giá phải trả và lúc cần xem lại |
|---|---|---|
| Tạo sorted part mới thay vì chèn từng dòng vào một vùng đã sort | Có thể tổ chức một batch theo cột rồi ghi; không phải duy trì ngay một vùng sort chung cho toàn bảng | Phát sinh nhiều part; đọc phải xét nhiều nguồn và merge cần CPU/I/O/dung lượng tạm |
| Sparse index thay vì một entry cho mọi dòng | Ít mốc hơn để lưu/tìm; chọn vùng trước khi đọc | Phải đọc/lọc thêm dòng trong vùng ứng viên; một lookup rất chọn lọc chưa chắc rẻ |
| Merge nền thay vì chờ mọi part hợp nhất trước mỗi ACK | Tách một phần công việc tổ chức lại khỏi đường ghi trực tiếp | Có thể tích lũy công việc nền; tốc độ trả ACK không mô tả sức chịu tải bền vững |

Ví dụ số học, không phải benchmark: một part có 1.000.000 dòng, mỗi granule 1.000 dòng và mỗi khóa mốc giả định 16 byte thì phần giá trị khóa có cỡ `1.000 × 16 = 16.000 byte`. Một mô hình index giả định lưu khóa cho từng dòng sẽ có `1.000.000 × 16 = 16.000.000 byte`, trước các overhead khác. Cách ước lượng này bỏ qua layout/metadata và kích thước thật; nó chỉ làm rõ việc tiết kiệm mốc đổi lấy đọc ứng viên thừa.

Nếu giảm kích thước granule, dự đoán là có nhiều mốc hơn và cơ hội chọn vùng nhỏ hơn; chưa được kết luận latency luôn giảm vì còn metadata, block nén và workload. Nếu tăng batch, dự đoán là ít part mới hơn trong điều kiện cùng block/partition phù hợp, nhưng có thể tăng thời gian chờ hoặc RAM buffer. Đây là các giả thuyết cần thử.

Để chọn giải pháp khi các chi phí này trở thành vấn đề, xem [tình huống phân tích](clickhouse_reasoning_cases.md). Trước khi tuning, nêu rõ đang muốn giảm byte đọc, số part sinh, thời gian chờ hay rủi ro tính đúng; một thay đổi không tự tối ưu đồng thời tất cả.

## 3. Theo tám dòng bằng tay

Giả sử dữ liệu có `ORDER BY (tenant_id, event_time)`. Để vẽ bằng tay, đặt **granule minh họa là hai dòng**; đây không phải default hoặc kết quả benchmark.

```text
Part A, sau khi sort:
granule   tenant_id   event_time   amount
G0        1           10:00        10
          1           10:01        20
G1        1           10:02        30
          1           10:03        40
G2        2           10:00         5
          2           10:01         6
G3        2           10:02         7
          2           10:03         8

Primary index: (1,10:00), (1,10:02), (2,10:00), (2,10:02)
```

Với `tenant_id = 2`, index có thể bỏ nhiều vùng tenant 1 trước khi đọc giá trị `amount`. Vùng sát ranh giới có thể vẫn cần đọc và kiểm tra; index thưa tìm **ứng viên**, không chứng minh mỗi dòng trong vùng đều khớp.

Nếu chỉ lọc `event_time`, cùng một khoảng giờ xuất hiện lại trong nhiều tenant. Đây là lý do vị trí cột trong sorting key ảnh hưởng khả năng pruning. Không suy ra cột không đứng đầu hoàn toàn vô dụng; mức pruning phụ thuộc dữ liệu, điều kiện và cách đánh giá index. Đối chiếu bằng [primary indexes](https://clickhouse.com/docs/concepts/core-concepts/primary-indexes) và `EXPLAIN indexes = 1`.

### Sorting key và primary key

`ORDER BY` của MergeTree quyết định thứ tự lưu trong mỗi part. `PRIMARY KEY` quyết định biểu thức cho sparse index; khi khai báo riêng, nó phải là tiền tố của sorting key. Nếu không khai báo riêng, sorting key được dùng cho primary key.

Ví dụ `ORDER BY (tenant_id, event_time, event_id)` và `PRIMARY KEY (tenant_id, event_time)` giữ `event_id` trong thứ tự lưu nhưng không đưa nó vào index chính. Cả hai đều không bảo đảm duy nhất `event_id`. Chi tiết và điều kiện biểu thức nằm ở [MergeTree reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/mergetree).

## 4. Từ INSERT đến part có thể đọc

Luồng khái niệm cho ghi đồng bộ vào MergeTree thông thường:

```text
Payload → parse/kiểm tra kiểu → block dữ liệu
       → chia theo partition → sort theo sorting key
       → tạo stream cột + index/marks + metadata
       → ghi part mới → đưa vào tập active parts
```

Part được tạo từ dữ liệu mới thay vì sửa từng vị trí của part cũ. Một request có thể đi qua nhiều block hoặc partition và sinh nhiều part; async insert lại có thể gom nhiều request trước khi tạo part. Vì thế phải quan sát part thực tế, không lấy số request làm số part. Xem [table parts](https://clickhouse.com/docs/concepts/core-concepts/parts) và [write path](clickhouse_write_consistency.md).

Mô hình này giải thích một chi phí: cùng 64.000 dòng, chia thành nhiều lần ghi nhỏ có thể sinh thêm metadata, nhiều nguồn đọc và nhiều việc merge hơn. Đây là suy luận từ cấu trúc; kích thước batch phù hợp vẫn phải đo theo workload.

## 5. Từ predicate đến byte được đọc

Predicate là điều kiện chọn dòng, chẳng hạn `tenant_id = 2`.

```text
Snapshot của các active parts
  → loại partition/part không phù hợp nếu suy ra được
  → primary index và skip indexes chọn các khoảng ứng viên
  → marks tìm vị trí stream cột
  → đọc/giải nén block cần thiết
  → lọc dòng, có thể dùng PREWHERE
  → đưa cột sang pipeline
```

`PREWHERE` đọc cột lọc trước và trì hoãn đọc các cột khác. Lợi ích phụ thuộc phân bố dòng sống sót và block nén, không phải cam kết mỗi dòng bị loại tiết kiệm đúng số byte của dòng đó. Xem [PREWHERE](https://clickhouse.com/docs/concepts/features/performance/prewhere) và [pipeline](clickhouse_query_execution.md).

Mô hình chi phí để suy nghĩ:

```text
Chi phí đọc ≈ số vùng ứng viên × dữ liệu cột cần giải nén
             + chi phí mở/đọc metadata các part
             + công việc lọc và xử lý phía sau
```

Đây không phải công thức dự đoán latency. Cache, remote storage, codec và song song có thể thay đổi nút thắt.

## 6. Merge làm thay đổi trạng thái nào?

Giả sử A chứa khóa `[1,3]`, B chứa `[2,4]`. Merge có thể đọc hai luồng đã sort và tạo C chứa `[1,2,3,4]`; không chỉ nối file A rồi B.

```text
Trước: A(active), B(active)
Trong: A/B vẫn là dữ liệu nguồn; C đang được tạo
Sau:   C(active); A/B(inactive), thu hồi khi đủ điều kiện
```

Merge nền diễn ra trong cùng partition. Với MergeTree cơ bản, công việc là tổ chức lại dữ liệu; với engine như ReplacingMergeTree còn có quy tắc hợp nhất dòng. Dữ liệu đầu vào và đầu ra cùng tồn tại một thời gian nên cần dung lượng tạm. Xem [part merges](https://clickhouse.com/docs/concepts/core-concepts/merges).

Hai hệ quả cần tự suy ra:

- Chia partition quá vụn hạn chế các part có thể gộp cùng nhau.
- Ingestion nhanh hơn khả năng xử lý nền có thể làm số active parts tăng; thêm thread chưa chắc giúp nếu I/O đã bão hòa.

## 7. Điều phải giữ đúng và cách quan sát

| Điều kiện | Quan sát | Diễn giải |
|---|---|---|
| Một part thuộc một partition | `system.parts`: `partition`, `name` | Một INSERT chạm nhiều partition không tạo một part chứa tất cả |
| Part mới có thể thay part nguồn qua merge | `active`, `level`, `rows` | Không cộng cả active và inactive để tính số dòng logic |
| Primary index chọn ứng viên | `EXPLAIN indexes = 1` | Granule được chọn có thể vẫn chứa dòng không khớp |
| Layout vật lý có nhiều dạng | `part_type`, `marks`, `bytes_on_disk` | Không mặc định mọi part có file riêng cho từng cột |

```sql
SELECT name, partition, part_type, active, level, rows, marks,
       bytes_on_disk
FROM system.parts
WHERE database = 'knowledge_clickhouse_lab'
  AND table = 'events_by_tenant'
ORDER BY active DESC, name;
```

Các cột quan sát được mô tả trong [system.parts](https://clickhouse.com/docs/reference/system-tables/parts). Khi query chậm, phân biệt “nhiều part nhỏ” với “ít part nhưng đọc gần hết”: hai trường hợp có hướng xử lý khác nhau.

### Crash ở giữa

Không tự suy diễn “part bất biến” thành “không bao giờ mất dữ liệu”. Crash khi tạo part, khi công bố part và sau khi trả ACK thuộc các thời điểm khác nhau; còn phụ thuộc filesystem, fsync và replication. Phần [ranh giới ghi và ACK](clickhouse_write_consistency.md) tách các trường hợp này. Không sửa/xóa tay file part để thử trên hệ thống đang dùng.

## 8. Bài tập Feynman

Đóng bài rồi tự vẽ tám dòng ở mục 3. Trả lời trước khi mở đối chiếu:

1. Dự đoán: nếu đổi thứ tự thành `(event_time, tenant_id)`, lọc riêng một tenant trong cả ngày có thể phải xét nhiều vùng hơn vì sao?
2. Bác bỏ: “primary key chỉ tới đúng một dòng, nên trùng khóa sẽ bị từ chối”.
3. Biến thể: một INSERT ghi dữ liệu của hai tháng. Có thể suy ra chỉ có một part không?
4. Sự cố: đĩa đầy khi merge, có nên xóa ngay part inactive bằng tay không? Bạn còn thiếu bằng chứng gì để quyết định?

Chỗ vướng: đơn vị dữ liệu → mục 2; key/pruning → mục 3; INSERT → mục 4; vòng đời/dung lượng → mục 6–7.

??? note "Đối chiếu sau khi tự làm"

    1. Với thời gian đứng đầu, dữ liệu một tenant có thể trải ra qua nhiều nhóm thời gian; mức ảnh hưởng phải kiểm tra trên phân bố thật.
    2. Sparse index chỉ đánh dấu vùng; MergeTree không kiểm tra uniqueness bằng primary key.
    3. Part không chứa hai partition. Số part còn phụ thuộc block; không có phép đồng nhất request = part.
    4. Cần biết part nào đang được query/merge tham chiếu, dung lượng trống, lỗi merge và cơ chế thu hồi. Việc nhìn thấy `inactive` không cấp cho người dùng quyền xóa tay an toàn. Giảm áp lực ghi và điều tra theo runbook vận hành.

    Viết lại lời giải thích đã sửa, rồi tự tạo ví dụ chỉ lọc theo `event_id`. Dự đoán index chính có thể bỏ gì và dùng EXPLAIN để kiểm tra.


## 9. Thực nghiệm và bước tiếp

[Lab internals](clickhouse_internals_lab.md) có phép thử đổi sorting key, quan sát part và đọc EXPLAIN. Lab ghi riêng tình trạng đã/chưa chạy. Sau đó đọc [write consistency](clickhouse_write_consistency.md) và [query pipeline](clickhouse_query_execution.md).
