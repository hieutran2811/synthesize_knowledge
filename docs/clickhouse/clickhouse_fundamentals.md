---
title: "ClickHouse Fundamentals — mô hình dễ hiểu trước internals"
topic: clickhouse
level: beginner
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "MergeTree self-managed; default đối chiếu source v25.8.1.5101-lts; ClickHouse Cloud (SharedMergeTree) có default và kiến trúc lưu trữ khác"
source_count: 13
---

# ClickHouse Fundamentals

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Học tiếp: [Storage internals](clickhouse_storage_internals.md).

**Bài này dành cho ai:** người biết lập trình và SQL cơ bản (`SELECT`, `WHERE`, `GROUP BY`), chưa từng dùng ClickHouse.

**Học xong bạn làm được:**

1. Giải thích bằng lời của mình vì sao ClickHouse tổng hợp hàng tỷ dòng nhanh, và cái giá phải trả cho tốc độ đó.
2. Nhìn một workload và nói được nó hợp hay không hợp với ClickHouse, kèm lý do cơ chế.
3. Đọc một câu `CREATE TABLE` và dự đoán: dữ liệu nằm trên đĩa ra sao, câu query nào đọc ít, câu nào đọc nhiều.

Bài chịu trách nhiệm I01–I03 trong [ma trận roadmap](roadmap.md). Mọi con số mặc định trong bài lấy từ source **v25.8.1.5101-lts** và được liên kết tới **file** source ở tag đó (một số chỗ có số dòng cụ thể). Bản khác có thể đổi default, nên với hệ thống thật hãy kiểm tra bằng `system.merge_tree_settings` và `system.settings`.

## 1. ClickHouse giải bài toán gì?

Hình dung bảng `events` có **1 tỷ dòng**, mỗi dòng là một sự kiện của một khách hàng doanh nghiệp (tenant):

| Cột | Kiểu | Kích thước mỗi giá trị |
|---|---|---|
| `tenant_id` | `UInt32` | 4 byte |
| `event_time` | `DateTime` | 4 byte |
| `event_type` | `LowCardinality(String)` | nhỏ, giá trị lặp nhiều |
| `amount` | `Decimal(18,2)` | 8 byte |
| `payload` | `String` | trung bình khoảng 1 KB |

Dashboard hỏi: *"Tổng `amount` của từng tenant hôm nay là bao nhiêu?"* Câu hỏi này chỉ cần 3 cột (`tenant_id`, `event_time`, `amount`), nhưng phải duyệt rất nhiều dòng.

**Phép tính bằng tay, trước khi nén:**

- Nếu đọc nguyên dòng, mỗi dòng khoảng 1 KB, tức khoảng **1 TB** cho 1 tỷ dòng.
- Nếu chỉ đọc 3 cột cần, mỗi dòng 16 byte, tức khoảng **16 GB**.

Riêng việc chọn cột đã giảm dữ liệu cần đọc khoảng 60 lần. Thêm nén và bỏ qua những vùng không thuộc "hôm nay" thì con số còn nhỏ hơn nhiều. Đây là phép tính minh họa, không phải benchmark.

**Định nghĩa:** ClickHouse là hệ quản trị cơ sở dữ liệu **hướng cột** (columnar) dành cho **OLAP**, tức workload đọc và tổng hợp khối lượng lớn dữ liệu. Thiết kế tổng thể được mô tả trong [architecture overview](https://clickhouse.com/docs/resources/develop-contribute/introduction/architecture).

## 2. Bốn ý tưởng tạo ra tốc độ, và cái giá của từng ý tưởng

Đây là bảng quan trọng nhất của bài. Mỗi ý tưởng **tiết kiệm** một loại công việc và **chuyển** chi phí sang chỗ khác.

| # | Ý tưởng | Tiết kiệm được gì | Trả giá ở đâu |
|---|---|---|---|
| 1 | **Lưu theo cột**: giá trị cùng cột nằm cạnh nhau | Chỉ đọc cột cần; cùng kiểu dữ liệu nên nén tốt | Lấy đủ mọi cột của một dòng phải ghép từ nhiều nơi; sửa một dòng là việc đắt |
| 2 | **Sắp xếp dữ liệu và dùng index thưa** (sparse index) | Bỏ qua cả vùng lớn mà không cần đọc | Chỉ có lợi khi điều kiện lọc khớp thứ tự sắp xếp; chọn sai thứ tự thì khó đổi về sau |
| 3 | **Mỗi lần ghi tạo một "part" bất biến; ghép (merge) dần ở nền** | Ghi nhanh, không phải chèn vào giữa dữ liệu cũ, không khóa reader | Ghi lẻ tẻ tạo quá nhiều part; UPDATE/DELETE trở thành công việc nền |
| 4 | **Xử lý theo khối (vectorized), nhiều luồng song song** | Mỗi lệnh CPU xử lý nhiều giá trị; dùng hết các nhân CPU | `GROUP BY` và `JOIN` lớn cần nhiều RAM |

Phần còn lại của bài lần lượt giải thích từng ý tưởng: ý tưởng 1 ở mục 4, ý tưởng 2 ở mục 5, ý tưởng 3 ở mục 4 và 7, ý tưởng 4 ở mục 6.

**Dễ nhầm:**

- "Columnar nên query nào cũng nhanh." Sai. `SELECT *` lấy một bản ghi, hoặc lọc theo cột không nằm trong thứ tự sắp xếp, vẫn có thể phải đọc nhiều.
- "ClickHouse không có transaction / không có UPDATE." Cũng sai. Có `ALTER ... UPDATE` và lightweight `DELETE`. Một block INSERT vào một partition của bảng MergeTree cũng là atomic. Nhưng một câu INSERT lớn có thể bị chia thành nhiều block hoặc chạm nhiều partition, và khi đó không còn atomic như một khối. Tóm lại, các cơ chế này hoạt động khác cơ sở dữ liệu giao dịch. Xem [transactional support](https://clickhouse.com/docs/concepts/features/operations/insert/transactions) và [lifecycle](clickhouse_lifecycle_internals.md).

## 3. Khi nào nên và không nên chọn ClickHouse

**OLTP** (giao dịch) thao tác nhỏ, chính xác trên từng bản ghi: tạo đơn, trừ tồn kho, chuyển tiền. **OLAP** (phân tích) đọc và tổng hợp rất nhiều bản ghi. Một hệ thống thật thường có cả hai, mỗi loại ở một nơi.

| Workload | Hợp với ClickHouse? | Lý do theo cơ chế | Thường cân nhắc thêm |
|---|---|---|---|
| Dashboard tổng hợp sự kiện, log, metric theo thời gian | Rất hợp | Đọc ít cột, nhiều dòng, lọc theo thứ tự sắp xếp | — |
| Dữ liệu chủ yếu append, ít sửa | Hợp | Đúng mô hình part bất biến + merge | — |
| Trừ tồn kho và ghi đơn hàng trong cùng một transaction | Không hợp | Không có transaction nhiều câu lệnh, nhiều bảng như OLTP; UPDATE là công việc nền | PostgreSQL, MySQL, SQL Server |
| Tra một bản ghi theo id hàng nghìn lần mỗi giây, cần latency rất thấp và ổn định | Thường không hợp | Index thưa trỏ tới một nhóm khoảng 8.192 dòng, không trỏ tới đúng một dòng | Database OLTP, Redis/cache |
| Sửa cùng một bản ghi liên tục (trạng thái đơn hàng đổi nhiều lần) | Làm được, có điều kiện | Phải thiết kế theo phiên bản (`ReplacingMergeTree`), chấp nhận đọc thấy bản cũ cho tới khi merge hoặc khi dùng `FINAL` | Giữ nguồn sự thật ở OLTP, đẩy sang ClickHouse qua CDC (Change Data Capture: đọc nhật ký thay đổi của database nguồn và phát mỗi INSERT/UPDATE/DELETE thành một sự kiện) |
| Tìm kiếm full-text có xếp hạng mức độ liên quan | Hạn chế | Skip index cho text có hỗ trợ lọc, nhưng không có mô hình xếp hạng như search engine | Elasticsearch, OpenSearch |
| JOIN nhiều bảng lớn tùy ý, kiểu data warehouse cổ điển | Làm được, cần thiết kế | JOIN mặc định dựng hash table trong RAM; thường phải denormalize hoặc dùng dictionary | Thiết kế bảng rộng; xem [production](clickhouse_production.md) |

Cột "Thường cân nhắc thêm" là gợi ý để so sánh, không phải kết luận. Quyết định thật phải dựa trên workload và yêu cầu đúng dữ liệu của bạn. Cách lập luận xem tại [tình huống phân tích](clickhouse_reasoning_cases.md).

## 4. Từ CREATE TABLE tới file trên đĩa

### 4.1 Một bảng hoàn chỉnh

```sql
CREATE TABLE events
(
    tenant_id  UInt32,
    event_time DateTime('UTC'),
    event_type LowCardinality(String),
    amount     Decimal(18, 2),
    payload    String
)
ENGINE = MergeTree                     -- (1) họ engine lưu theo part + merge
PARTITION BY toYYYYMM(event_time)      -- (2) mỗi tháng là một partition
ORDER BY (tenant_id, event_time);      -- (3) thứ tự sắp xếp trong mỗi part
```

| Mệnh đề | Nghĩa | Ảnh hưởng chính |
|---|---|---|
| `ENGINE = MergeTree` | Cách bảng lưu và duy trì dữ liệu. Có các biến thể như `ReplacingMergeTree`, `SummingMergeTree` | Quy tắc gộp dòng khi merge; xem [engines](clickhouse_engines.md) |
| `PARTITION BY` | Chia dữ liệu thành nhóm quản lý; tháng 12/2026 có partition id `202612` | Xóa cả tháng bằng `DROP PARTITION`; merge **không bao giờ** ghép hai partition |
| `ORDER BY` | Thứ tự dòng trong mỗi part. Không khai báo `PRIMARY KEY` riêng thì đây cũng là primary key | Quyết định query nào bỏ qua được nhiều dữ liệu (mục 5) |

**Dễ nhầm:**

- Primary key của MergeTree **không bảo đảm duy nhất**. Chèn hai dòng cùng `(tenant_id, event_time)` thì cả hai cùng được lưu.
- `ORDER BY` của bảng là thứ tự lưu. `ORDER BY` trong `SELECT` là yêu cầu thứ tự kết quả. Muốn kết quả có thứ tự thì vẫn phải viết `ORDER BY` trong query.
- Partition không giúp lọc nhanh hơn sorting key. Chia partition quá nhỏ (theo ngày cho dữ liệu ít, hay theo tenant) tạo quá nhiều part. Partition chủ yếu là công cụ quản lý vòng đời dữ liệu.

### 4.2 Mỗi INSERT tạo part mới

Giả sử chạy hai lệnh INSERT riêng, đều chứa dữ liệu tháng 12/2026:

```text
INSERT #1 (3 dòng) → part 202612_1_1_0
INSERT #2 (2 dòng) → part 202612_2_2_0
merge nền          → part 202612_1_2_1  (5 dòng); hai part cũ chuyển inactive
```

Tên part có dạng `partition_minBlock_maxBlock_level`:

- `202612`: partition id.
- `1_1`, `2_2`: khoảng số thứ tự block mà part chứa. Mỗi INSERT được cấp một số tăng dần.
- `0`, `1`: level, tức số lần đã merge. Part mới từ INSERT có level 0; merge tạo level lớn hơn các part nguồn.

Quy tắc đặt tên này có trong [MergeTreePartInfo.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreePartInfo.cpp) và [table parts](https://clickhouse.com/docs/concepts/core-concepts/parts). Sau một mutation (`ALTER ... UPDATE/DELETE`, mục 7), tên part có thêm hậu tố là số mutation, ví dụ `202612_1_2_1_5`.

Ba quy tắc rút ra:

1. **Part không bao giờ bị sửa tại chỗ.** Merge đọc các part cũ, ghi part mới, rồi tráo. Part cũ còn trên đĩa thêm một thời gian (`old_parts_lifetime` mặc định 480 giây) trước khi bị xóa.
2. **Một part chỉ thuộc một partition.** Một INSERT chứa dữ liệu của hai tháng tạo ít nhất hai part.
3. **Ghi lẻ tẻ thì part tăng nhanh hơn tốc độ merge.** Khi số part active trong **một partition** vượt `parts_to_delay_insert` (mặc định 1000), INSERT bị làm chậm có chủ ý. Khi vượt `parts_to_throw_insert` (mặc định 3000), INSERT bị từ chối với lỗi `Too many parts`. Nguồn: [MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp).

Vì vậy ClickHouse [khuyến nghị](https://clickhouse.com/docs/best-practices/selecting-an-insert-strategy) mỗi lần insert ít nhất 1.000 dòng, lý tưởng là 10.000–100.000 dòng. Ứng dụng tạo nhiều request nhỏ có thể gom batch phía client, hoặc bật **async insert** để server gom hộ. Async insert mặc định tắt (`async_insert=0`), và khi bật thì mặc định client chờ tới lúc dữ liệu được ghi xuống (`wait_for_async_insert=1`), theo [Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp). Thời điểm trả "OK" và ý nghĩa của nó được phân tích ở [write path](clickhouse_write_consistency.md).

### 4.3 Bên trong một part

Một part là một thư mục. Có hai dạng:

| Dạng | Khi nào (mặc định self-managed 25.8) | Bên trong |
|---|---|---|
| **Wide** | Part từ 10 MiB trở lên (`min_bytes_for_wide_part`) | Mỗi cột một cặp file: `tenant_id.bin` (dữ liệu nén) và `tenant_id.cmrk2` (mark) |
| **Compact** | Part nhỏ hơn ngưỡng trên | Mọi cột chung một file `data.bin` và một file mark |

Ngoài ra mỗi part đều có `primary.cidx` (primary index, nén), `checksums.txt`, `columns.txt`, `count.txt` cùng vài file metadata khác. Phần mở rộng `.cmrk2` và `.cidx` có chữ `c` vì từ default 25.8, mark và primary index cũng được nén (`compress_marks`, `compress_primary_key` đều bằng `true`).

Trên ClickHouse Cloud, ngưỡng Wide là 1 GiB và dữ liệu nằm trên object storage, nên đừng áp nguyên bảng này cho Cloud.

```text
202612_1_2_1/              (Wide part, minh họa)
├── primary.cidx           giá trị (tenant_id, event_time) ở đầu mỗi granule
├── tenant_id.bin          giá trị tenant_id, chia thành các block nén
├── tenant_id.cmrk2        mark: chỉ chỗ bắt đầu của từng granule trong tenant_id.bin
├── amount.bin / amount.cmrk2
├── payload.bin / payload.cmrk2
├── ... (event_time, event_type)
├── count.txt              số dòng của part
├── columns.txt            danh sách cột và kiểu
└── checksums.txt          checksum từng file
```

Đây là hình dung ý tưởng 1 trên đĩa: query chỉ cần `tenant_id` và `amount` thì **không mở** `payload.bin`. Lưu ý rằng các part nhỏ khi mới thí nghiệm thường ở dạng Compact, nên bạn sẽ không thấy file riêng cho từng cột. Đó không phải lỗi.

## 5. Index thưa: bỏ qua dữ liệu mà không đọc nó

### 5.1 Granule: đơn vị chọn để đọc

ClickHouse không đánh index cho từng dòng. Sau khi sắp xếp, các dòng của part được chia thành từng nhóm liên tiếp gọi là **granule**, mặc định **8.192 dòng** (`index_granularity`). Nếu dòng quá to, granule được cắt sớm hơn để không vượt khoảng 10 MiB (`index_granularity_bytes`). Primary index chỉ lưu **giá trị khóa của dòng đầu mỗi granule**.

So sánh với bảng 1 tỷ dòng ở mục 1, khóa `(tenant_id, event_time)` dài 8 byte:

| Cách đánh index | Số mục | Kích thước phần khóa |
|---|---|---|
| Mỗi dòng một mục (kiểu B-tree) | 1.000.000.000 | khoảng 8 GB |
| Mỗi granule một mục (sparse) | khoảng 122.000 | khoảng 1 MB |

1 MB thì nằm gọn trong RAM. Theo comment trong [IMergeTreeDataPart.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/IMergeTreeDataPart.h), primary index được nạp vào RAM khi cần dùng, còn mark được giữ trong cache. Đó là điều kiện để bước chọn vùng đọc gần như không tốn I/O.

### 5.2 Lần một query bằng tay

Giả sử 1.000 tenant có lượng dữ liệu đều nhau. Mỗi tenant có khoảng 1 triệu dòng, và vì bảng sắp xếp theo `tenant_id` trước, các dòng đó nằm liền nhau trong khoảng **123 granule**.

```sql
SELECT sum(amount) FROM events WHERE tenant_id = 7;
```

1. **Tìm trong primary index.** Index đã sắp xếp theo `tenant_id`, nên ClickHouse dùng tìm kiếm nhị phân để tìm đoạn granule có thể chứa tenant 7: khoảng 123–124 granule trên tổng 122.000.
2. **Dùng mark để nhảy tới đúng chỗ trong file.** Mỗi mark là **hai con số**: vị trí của block nén trong file `.bin`, và vị trí bên trong block đó sau khi giải nén ([MarkInCompressedFile.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Formats/MarkInCompressedFile.h)). Nhờ vậy ClickHouse đọc đúng đoạn cần mà không giải nén cả file. (File mark trên đĩa còn lưu thêm số dòng của granule; chi tiết ở [storage mục 3.3](clickhouse_storage_internals.md#33-mark-ba-con-so-cho-moi-granule).)
3. **Đọc và lọc.** Chỉ đọc `tenant_id.bin` và `amount.bin` ở các vùng đó, giải nén, rồi lọc lại từng dòng. Granule ở ranh giới có thể chứa cả tenant 6 hoặc tenant 8, và các dòng đó bị loại ở bước này.

Kết quả: đọc khoảng **0,1%** số granule, và chỉ 2 trong 5 cột.

### 5.3 Khi index không giúp được nhiều

Đổi query thành lọc **chỉ theo thời gian**:

```sql
SELECT count() FROM events WHERE event_time >= '2026-12-24 00:00:00';
```

`event_time` đứng thứ hai trong khóa. Dữ liệu "hôm nay" nằm rải trong cả 1.000 đoạn của 1.000 tenant. ClickHouse không dùng tìm kiếm nhị phân được nữa mà chuyển sang **generic exclusion search**: xét từng khoảng giữa hai mark và loại những khoảng chắc chắn nằm ngoài điều kiện.

Theo [hướng dẫn sparse primary index](https://clickhouse.com/docs/guides/best-practices/sparse-primary-indexes), hiệu quả của cách này phụ thuộc vào **số giá trị khác nhau của cột đứng trước**:

- `tenant_id` chỉ có 1.000 giá trị, nên trong đoạn của mỗi tenant, `event_time` vẫn tăng dần và nhiều granule vẫn bị loại được.
- Nếu cột đầu là `user_id` với hàng trăm triệu giá trị, gần như mỗi granule chứa nhiều user khác nhau, `event_time` trong granule nào cũng gần như phủ toàn bộ khoảng thời gian, và gần như không loại được gì.

Ngoài ra `PARTITION BY toYYYYMM(event_time)` vẫn giúp ở mức thô: các partition tháng khác bị bỏ qua hoàn toàn.

**Quy tắc thiết kế rút ra:** đặt vào đầu `ORDER BY` những cột mà các query quan trọng **luôn** lọc theo. Nếu có hai nhóm query lọc theo hai chiều khác nhau, xem các lựa chọn projection hoặc bảng phụ trong [performance](clickhouse_performance.md).

**Kiểm tra bằng EXPLAIN, đừng chỉ đoán:**

```sql
EXPLAIN indexes = 1
SELECT sum(amount) FROM events WHERE tenant_id = 7;
```

Kết quả có dòng dạng `Granules: x/y`. Nếu `x` gần bằng `y` thì index không loại được gì. Xem [EXPLAIN](https://clickhouse.com/docs/reference/statements/explain).

## 6. Đường đi của một SELECT

Gắn các ý tưởng ở mục 2 vào từng bước, kèm loại công việc được tiết kiệm:

| Bước | Làm gì | Ý tưởng | Dữ liệu bị loại ở bước này |
|---|---|---|---|
| 1. Parse, analyze | Đọc SQL, giải quyết tên bảng/cột và kiểu | — | — |
| 2. Plan | Chọn các bước đọc, lọc, tổng hợp; có thể đẩy điều kiện xuống sớm (PREWHERE) | — | — |
| 3. Chọn part và granule | Bỏ partition không khớp, dùng primary index và skip index | 2 | Phần lớn dữ liệu |
| 4. Đọc cột | Chỉ mở file của cột cần, giải nén block | 1 | Các cột không dùng |
| 5. Lọc và tổng hợp | Xử lý từng khối khoảng 65.000 dòng (`max_block_size` mặc định 65.409) trên nhiều luồng | 4 | Dòng không khớp điều kiện |
| 6. Gộp kết quả | Gộp kết quả tạm của các luồng, sắp xếp nếu cần, trả về | 4 | — |

Ở bước 5, "vectorized" nghĩa là một hàm xử lý **cả mảng giá trị** của một cột thay vì gọi lại cho từng dòng. Cách này giảm chi phí gọi hàm và cho phép CPU dùng lệnh SIMD, mỗi lệnh xử lý nhiều giá trị cùng lúc. Mỗi luồng giữ **aggregate state** riêng cho từng nhóm `GROUP BY` (ví dụ tổng tạm theo từng tenant). Nhiều nhóm thì cần nhiều RAM, kể cả khi kết quả cuối chỉ vài dòng.

Chi tiết pipeline, processor và cách đo nằm ở [query execution](clickhouse_query_execution.md).

## 7. UPDATE và DELETE: vì sao khác OLTP

Vì part không được sửa tại chỗ (mục 4.2), muốn thay đổi dữ liệu cũ thì phải chọn một trong các cách sau:

| Cách | Hoạt động thế nào | Khi nào dùng | Cái giá |
|---|---|---|---|
| Ghi phiên bản mới (`ReplacingMergeTree`) | Chèn dòng mới cùng khóa với version lớn hơn; merge giữ bản mới nhất | Dữ liệu từ CDC, trạng thái thay đổi thường xuyên | Trước khi merge, query thường thấy cả bản cũ; cần `FINAL` hoặc `argMax` |
| `ALTER TABLE ... UPDATE/DELETE` (mutation) | Ghi lại các part bị ảnh hưởng ở nền | Sửa dữ liệu hiếm khi, hàng loạt | Tốn I/O vì viết lại cả part; không xong ngay lập tức |
| Lightweight `DELETE` | Đánh dấu dòng là đã xóa, dọn byte sau | Xóa theo điều kiện, cần ẩn dòng nhanh | Byte vẫn còn trên đĩa tới khi merge |
| `DROP PARTITION` | Bỏ cả một partition | Xóa theo tháng/ngày cho retention | Chỉ xóa theo ranh giới partition |

Đọc tiếp: [engines](clickhouse_engines.md) giải thích chọn engine theo ý nghĩa dữ liệu, [lifecycle](clickhouse_lifecycle_internals.md) giải thích mutation, TTL và tombstone.

## 8. Nhiều máy: shard, replica và Keeper

```text
                       Client
                         │
                Distributed table (node nhận query = initiator)
                ┌────────┴────────┐
             Shard 1           Shard 2          ← mỗi shard giữ MỘT PHẦN dữ liệu
          ┌────┴────┐       ┌────┴────┐
        A1  ⇄  A2         B1  ⇄  B2             ← replica: BẢN SAO trong cùng shard
             ╲   ╱             ╲   ╱               (⇄ là truyền part giữa replica)
          ClickHouse Keeper (3 node)            ← chỉ giữ metadata và log điều phối
```

| Vai trò | Giải quyết việc gì | Dễ nhầm |
|---|---|---|
| **Shard** | Dữ liệu quá lớn hoặc query quá nặng cho một máy, nên chia ra nhiều máy | Thêm shard mới không tự dời dữ liệu cũ sang |
| **Replica** (`ReplicatedMergeTree`) | Một máy chết thì vẫn còn bản sao để đọc và ghi | Replica **không** phải backup: lệnh xóa nhầm cũng được sao chép sang |
| **Distributed table** | Định tuyến INSERT/SELECT tới các shard rồi gộp kết quả | Bảng này tự nó không lưu dữ liệu và không tạo replication |
| **Keeper** | Điều phối: replica nào có part nào, việc merge nào cần làm | Dữ liệu dòng **không** đi qua Keeper; 3 Keeper và 2 replica không có nghĩa có 5 bản sao |

Replication là **bất đồng bộ và multi-master**: ghi vào replica nào cũng được. Mặc định, INSERT trả OK khi **replica nhận ghi** đã lưu xong. Các replica khác tải part về sau, nên đọc ngay ở replica khác có thể chưa thấy dữ liệu mới. Muốn chờ nhiều replica thì dùng `insert_quorum`, đổi lại ghi chậm hơn và có thể lỗi khi thiếu replica. Nguồn: [replicated tables](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication), [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed). Trên ClickHouse Cloud, SharedMergeTree đặt dữ liệu trên object storage dùng chung, nên các replica không truyền part cho nhau như sơ đồ trên.

Lần từng bước, kèm các ca lỗi, ở [cluster internals](clickhouse_cluster_internals.md).

## 9. Bản đồ nhân quả một trang

```text
Workload OLAP: đọc ít cột, nhiều dòng, chủ yếu append
  ├─ lưu theo cột ──────────→ đọc ít byte, nén tốt  ──→ giá: lấy cả dòng, sửa dòng đắt
  ├─ sắp xếp + index thưa ──→ bỏ qua cả vùng         ──→ giá: chỉ lợi cho filter theo key
  ├─ part bất biến + merge ─→ ghi nhanh, không khóa  ──→ giá: cần batch; UPDATE là việc nền
  └─ vectorized + song song → dùng hết CPU           ──→ giá: RAM cho GROUP BY/JOIN
```

Nếu tự vẽ lại được sơ đồ này từ trí nhớ và giải thích được từng mũi tên, bạn đã nắm phần nền.

## 10. Tự giải thích theo Feynman

**Bước 1. Tự giảng.** Đóng bài lại. Giải thích cho một người chỉ biết Excel vì sao câu `SELECT sum(amount) FROM events WHERE tenant_id = 7` trên 1 tỷ dòng lại đọc rất ít dữ liệu. Ghi ra giấy.

**Bước 2. Đánh dấu chỗ vướng.** Gạch dưới từ nào bạn dùng mà không giải thích được (granule? mark? part?). Chỗ nào bạn nói "vì nó nhanh" mà không có cơ chế? Đọc lại mục tương ứng: part ở mục 4, index ở mục 5, pipeline ở mục 6.

**Bước 3. Thử với các câu hỏi dưới đây, trả lời trước rồi mới mở đối chiếu.**

1. **Dự đoán:** thêm cột `payload` dài 10 KB mỗi dòng. Câu `sum(amount) WHERE tenant_id = 7` thay đổi bao nhiêu? Còn `SELECT * WHERE tenant_id = 7`?
2. **Bác bỏ:** "Đặt `id` làm primary key thì ClickHouse chặn được dòng trùng `id`."
3. **Đổi điều kiện:** một service gửi 500 INSERT mỗi giây, mỗi INSERT 1 dòng. Sau một lúc thì chuyện gì xảy ra? Có hai cách sửa nào?
4. **Đổi điều kiện:** đổi thành `ORDER BY (event_time, tenant_id)`. Query lọc theo tenant và query lọc theo thời gian thay đổi ra sao?
5. **Quyết định:** một team muốn chuyển bảng `orders` (cập nhật trạng thái liên tục, cần trừ tồn kho chính xác) từ PostgreSQL sang ClickHouse "cho nhanh". Bạn khuyên gì?

??? note "Đối chiếu sau khi tự làm"

    1. **Query `sum(amount)` gần như không đổi về lượng đọc.** Nó chỉ mở `tenant_id.bin` và `amount.bin`, không đụng `payload.bin`. Granule vẫn chọn như cũ, trừ khi dòng to làm granule bị cắt nhỏ hơn theo `index_granularity_bytes`. Khi đó số granule tăng nhưng tổng byte của hai cột cần đọc không đổi. **`SELECT *` thì đọc nhiều hơn hẳn**, vì phải đọc cả `payload.bin` ở mọi granule được chọn. Bài học: chi phí đi theo **cột được dùng**, không theo kích thước bảng.
    2. **Sai.** Primary key của MergeTree chỉ dùng để sắp xếp và dựng index thưa. Hai dòng cùng `id` đều được lưu. Muốn "giữ bản mới nhất" thì dùng `ReplacingMergeTree`, và kể cả vậy, trước khi merge vẫn có thể thấy cả hai dòng. Muốn duy nhất tuyệt đối thì phải chống trùng ở pipeline (xem [write path](clickhouse_write_consistency.md)).
    3. Mỗi INSERT tạo ít nhất một part, tức khoảng **30.000 part mỗi phút**. Merge không theo kịp. Khi một partition vượt 1.000 part active, INSERT bị làm chậm; vượt 3.000 thì INSERT bị từ chối với lỗi `Too many parts`. **Cách 1:** gom batch phía client, ví dụ mỗi giây hoặc mỗi 10.000 dòng thì gửi một lần; đổi lại dữ liệu xuất hiện trễ thêm tối đa khoảng 1 giây, và client phải giữ buffer an toàn khi crash. **Cách 2:** bật `async_insert=1` để server gom hộ, giữ `wait_for_async_insert=1` để "OK" vẫn có nghĩa là đã ghi. **Không** sửa bằng cách tăng `parts_to_throw_insert`: làm vậy chỉ che giấu việc merge đang tụt lại.
    4. **Lọc theo tenant sẽ tệ đi.** Dữ liệu một tenant giờ rải khắp mọi khoảng thời gian, `tenant_id` thành cột thứ hai, nên chỉ còn generic exclusion search. **Lọc theo khoảng thời gian thì tốt lên**, vì dùng được tìm kiếm nhị phân trên cột đầu. Không layout nào thắng cả hai, nên phải chọn theo query quan trọng hơn hoặc thêm projection. Kiểm chứng bằng `EXPLAIN indexes = 1`: so `Granules: x/y` giữa hai layout. [Lab S01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) đã đo 17/256 granule với layout tenant trước, so với 256/256 khi đổi thứ tự.
    5. **Không chuyển nguồn sự thật.** Trừ tồn kho cần transaction nhiều câu lệnh và kiểm tra ràng buộc tức thời. ClickHouse không có hợp đồng đó, và UPDATE là việc nền. Phương án hợp lý: giữ `orders` ở PostgreSQL, đẩy thay đổi sang ClickHouse (CDC) vào một bảng `ReplacingMergeTree` cho báo cáo. Đổi lại, báo cáo trễ vài giây và phải đọc bằng `FINAL`/`argMax`. Quyết định này đổi nếu team chỉ cần báo cáo, không cần ghi giao dịch. Cách lập luận đầy đủ: [tình huống C](clickhouse_reasoning_cases.md).

    **Bước 4. Viết lại.** Sau khi đối chiếu, viết lại lời giải thích ở Bước 1 bằng lời của bạn, sửa những chỗ sai. Sau đó tự tạo thêm một biến thể: bảng có cột `user_id` với 100 triệu giá trị, đặt ở đầu `ORDER BY`. Dự đoán query lọc theo thời gian sẽ chọn bao nhiêu phần granule, rồi kiểm chứng bằng mục 11.

## 11. Thử trên máy của bạn (tùy chọn)

Phần này là thực hành tối thiểu để nhìn thấy part và granule. Các dòng "Dự đoán" bên dưới được viết **trước** khi chạy, theo cơ chế ở trên. Sau đó toàn bộ phần này đã được chạy thật trên 25.8.1.5101 ([số đo E0](clickhouse_measurements.md#e0-thuc-hanh-o-fundamentals-chay-that)): **mọi dự đoán đều đúng**. INSERT 10 triệu dòng tạo 9 part; query lọc tenant 7 chọn 10/1222 granule. Hãy tự chạy và so.

```bash
docker run -d --name ch-fund clickhouse/clickhouse-server:25.8.1.5101
docker exec -it ch-fund clickhouse-client
```

Image này tắt truy cập mạng của user `default` nếu chưa đặt mật khẩu. `clickhouse-client` chạy bên trong container nên vẫn kết nối được.

```sql
-- 1. Tạo bảng như mục 4.1, rồi insert hai lần
INSERT INTO events VALUES
  (7, '2026-12-24 09:00:00', 'view', 10, 'a'),
  (7, '2026-12-24 09:01:00', 'buy',  20, 'b'),
  (9, '2026-12-24 09:02:00', 'view', 30, 'c');
INSERT INTO events VALUES
  (7, '2026-12-24 10:00:00', 'buy',  40, 'd'),
  (9, '2026-12-24 10:01:00', 'view', 50, 'e');

SELECT name, part_type, rows, level, active
FROM system.parts WHERE table = 'events' ORDER BY name;
-- Dự đoán: 202612_1_1_0 (3 dòng) và 202612_2_2_0 (2 dòng), part_type = Compact, level 0

OPTIMIZE TABLE events FINAL;   -- ép merge, chỉ dùng để học
SELECT name, rows, level, active
FROM system.parts WHERE table = 'events' ORDER BY name;
-- Dự đoán: 202612_1_2_1 active với 5 dòng; hai part cũ active = 0 cho tới khi bị dọn

-- 2. Dữ liệu đủ lớn để thấy pruning: 10 triệu dòng, 1.000 tenant, cùng một ngày
INSERT INTO events
SELECT number % 1000,
       toDateTime('2026-12-24 00:00:00', 'UTC') + intDiv(number, 1000),
       'view', number % 100, repeat('x', 100)
FROM numbers(10000000);

EXPLAIN indexes = 1 SELECT sum(amount) FROM events WHERE tenant_id = 7;
-- Dự đoán: chỉ vài granule được chọn trên tổng hơn 1.200
```

Câu INSERT cuối là **một** câu lệnh nhưng sẽ sinh khoảng 10 part. Lý do: với `INSERT ... SELECT`, server gom dữ liệu thành các block khoảng 1 triệu dòng (`min_insert_block_size_rows` = 1.048.449), mỗi block thành một part. Đây là ví dụ cho thấy "một INSERT = một part" chỉ là mô hình đơn giản. Hãy chạy lại câu `system.parts` để kiểm tra, và quan sát các part này tự được merge dần.

Nếu kết quả khác dự đoán, đừng sửa dự đoán cho khớp. Ghi lại phiên bản, câu lệnh và output, rồi tìm nguyên nhân: merge đã chạy chưa, có insert nào khác không, và kiểm tra default bằng `SELECT name, value FROM system.merge_tree_settings WHERE name LIKE 'index_granularity%'`.

Dọn dẹp: `docker rm -f ch-fund`.

## 12. Học tiếp

Theo thứ tự: [SQL và kiểu dữ liệu](clickhouse_sql.md) → [storage internals](clickhouse_storage_internals.md) (mark, block nén, merge chi tiết) → [write path](clickhouse_write_consistency.md) (ý nghĩa của "OK") → [query execution](clickhouse_query_execution.md) → [engines](clickhouse_engines.md). [Roadmap](roadmap.md) có lộ trình đầy đủ.
