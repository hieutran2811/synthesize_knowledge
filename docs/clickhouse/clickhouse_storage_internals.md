---
title: "ClickHouse storage internals — từ dòng dữ liệu đến part, mark và merge"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "MergeTree self-managed; default và cấu trúc file đối chiếu source v25.8.1.5101-lts; không mô tả SharedMergeTree Cloud"
source_count: 17
---

# ClickHouse storage internals — từ dòng dữ liệu đến part, mark và merge

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Fundamentals](clickhouse_fundamentals.md).

**Bài này dành cho ai:** người đã đọc [Fundamentals](clickhouse_fundamentals.md), biết part, granule và sparse index ở mức ý tưởng, và muốn biết chúng nằm trên đĩa thế nào.

**Học xong bạn làm được:**

1. Lần từng byte mà một query đọc: từ primary index, qua mark, tới block nén trong file `.bin`.
2. Giải thích một INSERT đi qua những trạng thái nào trước khi reader nhìn thấy, và crash ở từng bước để lại gì.
3. Giải thích merge chọn part nào, vì sao, và chi phí của nó; từ đó chẩn đoán "quá nhiều part" hay "đĩa đầy khi merge".

Bài chịu trách nhiệm I04, I05, I07 và một phần I11 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts**; trên hệ thống thật hãy kiểm tra bằng `system.merge_tree_settings`. Phần đọc code theo tag cố định nằm ở [source walkthrough](clickhouse_source_walkthrough.md); TTL, mutation và aggregate state nằm ở [lifecycle](clickhouse_lifecycle_internals.md).

## 1. Hình dung: một kho hồ sơ

Mỗi đợt nhận hồ sơ, thủ kho xếp theo thứ tự rồi đóng thành một **tập**. Cứ vài chục hồ sơ, thủ kho ghi một dòng vào **mục lục**: "từ đây bắt đầu khách hàng số 7, ngày 24/12". Khi kho có quá nhiều tập mỏng, thủ kho gộp vài tập thành một tập dày hơn, vẫn giữ thứ tự.

| Trong kho | Trong ClickHouse |
|---|---|
| Một tập hồ sơ đã xếp | **Part** |
| Một đoạn hồ sơ giữa hai dòng mục lục | **Granule** |
| Mục lục | **Primary index** (`primary.cidx`) |
| Số trang để lật tới đúng đoạn | **Mark** (`*.cmrk2`) |
| Gộp tập mỏng thành tập dày | **Merge** |

Giới hạn của hình ảnh này: một tập hồ sơ giữ nguyên dòng, còn part lại **tách từng cột ra file riêng** (mục 3). Các tập cũng được xếp thứ tự **riêng từng tập**: kho không có một thứ tự chung cho mọi tập.

## 2. Sáu đơn vị cần phân biệt

| Đơn vị | Là gì | Kích thước điển hình (default 25.8) | Không phải |
|---|---|---|---|
| **Partition** | Nhóm dữ liệu theo biểu thức `PARTITION BY` | Do bạn chọn, ví dụ một tháng | Shard, hay một file |
| **Part** | Một thư mục chứa dữ liệu đã sort của **một** partition | Từ vài KB tới hàng trăm GB | Toàn bộ partition |
| **Granule** | Một đoạn dòng liên tiếp trong part, đơn vị chọn để đọc | 8.192 dòng, hoặc ít hơn nếu vượt 10 MiB | Đơn vị byte đọc từ đĩa |
| **Primary index entry** | Giá trị khóa của dòng đầu mỗi granule | Mỗi granule một entry | Con trỏ tới từng dòng |
| **Mark** | Địa chỉ để nhảy tới đầu một granule trong file của **một cột** | Mỗi granule × mỗi cột một mark | Giá trị khóa |
| **Compressed block** | Đơn vị nén/giải nén trong file `.bin` | 64 KiB – 1 MiB trước khi nén | Granule |

Điểm dễ nhầm nhất là **granule ≠ compressed block**. Granule đếm theo **dòng** và giống nhau cho mọi cột của part. Block nén đếm theo **byte** và mỗi cột tự chia block riêng. Mục 3.2 cho thấy hai đơn vị này khớp với nhau thế nào.

## 3. Bên trong một part: lần từng byte

### 3.1 Tám dòng bằng tay

Dùng bảng `ORDER BY (tenant_id, event_time)`. Để vẽ được bằng tay, giả định **mỗi granule có 2 dòng** (default thật là 8.192):

```text
Part 202612_1_1_0, đã sort:

granule   tenant_id   event_time   amount
G0        1           10:00        10
          1           10:01        20
G1        1           10:02        30
          1           10:03        40
G2        2           10:00         5
          2           10:01         6
G3        2           10:02         7
          2           10:03         8

primary.cidx:  G0=(1,10:00)  G1=(1,10:02)  G2=(2,10:00)  G3=(2,10:02)
```

Query `WHERE tenant_id = 2`:

1. Tìm nhị phân trong primary index. G2 bắt đầu bằng tenant 2. G1 bắt đầu bằng tenant 1, còn granule sau nó (G2) bắt đầu bằng tenant 2, nên G1 **có thể** chứa tenant 2 ở cuối. Vì vậy G1 cũng phải đọc.
2. Kết quả chọn: **G1, G2, G3**; G0 bị loại.
3. Đọc G1 xong, lọc từng dòng thì không dòng nào khớp. Đây là "đọc thừa" do index thưa: index chỉ chọn **ứng viên**, không bảo đảm mọi dòng trong granule đều khớp.

Khi granule có 8.192 dòng, phần đọc thừa ở ranh giới tối đa khoảng một granule mỗi đầu. Đó là cái giá của việc index chỉ tốn khoảng 1 MB cho 1 tỷ dòng (xem [Fundamentals mục 5](clickhouse_fundamentals.md#5-index-thua-bo-qua-du-lieu-ma-khong-oc-no)).

### 3.2 File `.bin`: chuỗi block nén

File dữ liệu của một cột, ví dụ `amount.bin`, là một chuỗi block nén nối tiếp nhau. Theo [CompressionInfo.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Compression/CompressionInfo.h), mỗi block có cấu trúc:

```text
┌──────────────────┬────────┬────────────────┬──────────────────┬───────────────┐
│ checksum 16 byte │ method │ compressed size│ uncompressed size│ dữ liệu nén   │
│ (CityHash128)    │ 1 byte │ 4 byte         │ 4 byte           │               │
└──────────────────┴────────┴────────────────┴──────────────────┴───────────────┘
                     method: 0x82 = LZ4, 0x90 = ZSTD, 0x91 = nhiều codec nối nhau
```

Checksum giúp phát hiện block hỏng khi đọc. Kích thước được ghi sẵn để reader biết cần cấp bao nhiêu bộ nhớ khi giải nén.

**Writer quyết định cắt block thế nào?** Đọc [MergeTreeDataPartWriterWide.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataPartWriterWide.cpp) (hàm `getCurrentMarksForColumn`), có hai quy tắc:

1. **Ở đầu mỗi granule**, nếu bộ đệm chưa nén đã có từ `min_compress_block_size` = **64 KiB** trở lên thì đóng block hiện tại và bắt đầu block mới.
2. Bộ đệm có giới hạn `max_compress_block_size` = **1 MiB**. Đầy thì nén và ghi ra, kể cả khi đang ở giữa granule.

Hệ quả với granule 8.192 dòng:

| Cột | Byte mỗi granule chưa nén | Quan hệ granule ↔ block |
|---|---|---|
| `tenant_id UInt32` | 8.192 × 4 = 32 KiB | Chưa đủ 64 KiB, nên **2 granule chung một block** |
| `amount Decimal(18,2)` | 8.192 × 8 = 64 KiB | Khoảng **1 granule một block** |
| `payload String` khoảng 1 KB | khoảng 8 MiB | **Một granule trải qua khoảng 8 block** |

Bảng này giải thích vì sao **không thể lấy số granule nhân kích thước để ra số byte đọc**. Đọc 1 granule `tenant_id` có thể phải giải nén cả block 64 KiB chứa 2 granule.

### 3.3 Mark: ba con số cho mỗi granule

Mỗi cột có một file mark, ví dụ `amount.cmrk2`. Mark **trong RAM** là struct `MarkInCompressedFile` gồm **hai offset** ([MarkInCompressedFile.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Formats/MarkInCompressedFile.h)). File `.mrk2`/`.cmrk2` trên đĩa lưu thêm **số dòng của granule**, vì từ khi có adaptive granularity mỗi granule có thể dài ngắn khác nhau ([MergeTreeMarksLoader.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeMarksLoader.cpp)). Vậy mỗi granule trong file có ba số:

| Số | Nghĩa | Dùng để |
|---|---|---|
| `offset_in_compressed_file` | Block nén chứa đầu granule bắt đầu ở byte thứ mấy của `.bin` | Seek tới block, đọc và giải nén |
| `offset_in_decompressed_block` | Sau khi giải nén, granule bắt đầu ở byte thứ mấy | Bỏ qua phần đầu block thuộc granule trước |
| số dòng của granule | Granule này có bao nhiêu dòng (adaptive granularity) | Biết đọc tới đâu thì dừng |

Ví dụ với `tenant_id`, granule G5 nằm ở **nửa sau** của block thứ ba (các offset dưới đây là số minh họa):

```text
mark[G5] = (offset_in_compressed_file = 41.200, offset_in_decompressed_block = 32.768, rows = 8.192)
→ seek tới byte 41.200 của tenant_id.bin → giải nén block → bỏ 32.768 byte đầu → đọc 8.192 giá trị
```

Đuôi `.cmrk2` có chữ `c` vì từ 25.8 file mark cũng được nén (`compress_marks = true`), và primary index cũng vậy (`compress_primary_key = true`, file `primary.cidx`). Part ghi bằng bản cũ dùng `.mrk2` và `primary.idx`. Reader nhận diện theo đuôi file nên vẫn đọc được cả hai.

### 3.4 Một cột có thể có nhiều stream

Kiểu phức tạp được **serialize** (chuyển thành byte) thành nhiều stream, mỗi stream có file `.bin` và mark riêng:

- `Nullable(T)`: một stream "null map" (dòng nào là NULL) và một stream giá trị.
- `Array(T)`: một stream kích thước mảng và một stream phần tử.
- `LowCardinality(String)`: một stream từ điển và một stream mã tham chiếu.

Vì thế `Nullable` không miễn phí: mỗi lần đọc cột phải đọc thêm null map. Đây là lý do trực tiếp của lời khuyên "chỉ dùng Nullable khi NULL có nghĩa nghiệp vụ" ở [SQL/types](clickhouse_sql.md).

### 3.5 Codec: biến đổi trước khi nén

Codec quyết định block được nén thế nào. Self-managed mặc định nén LZ4. Có thể khai báo riêng cho từng cột, ví dụ `event_time DateTime CODEC(Delta, ZSTD)`: Delta đổi `[1000, 1001, 1003]` thành `[1000, 1, 2]` (toàn số nhỏ, lặp nhiều), rồi ZSTD nén chuỗi đó. Kết quả tốt khi dữ liệu đã sort theo thời gian, kém hẳn nếu dữ liệu xáo trộn. Nguồn: [column codecs](https://clickhouse.com/docs/reference/statements/create/table#column-compression-codecs).

So sánh codec bằng `system.columns` (`data_compressed_bytes`, `data_uncompressed_bytes`) trên **cùng dữ liệu**. Đổi codec bằng `ALTER` chỉ áp dụng cho part mới ghi; part cũ giữ codec cũ cho tới khi được merge hoặc materialize lại.

### 3.6 Wide và Compact

| | Wide | Compact |
|---|---|---|
| Khi nào | Part từ `min_bytes_for_wide_part` = 10 MiB trở lên (self-managed) | Part nhỏ hơn |
| File | Mỗi stream một cặp `.bin` + mark | Mọi cột chung `data.bin` + một file mark |
| Lý do | Đọc vài cột không phải đụng cột khác | Part nhỏ mà mỗi cột một file thì quá nhiều file nhỏ |

Ngưỡng nằm trong [MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp). Bản Cloud dùng 1 GiB.

## 4. Sorting key và primary key

`ORDER BY` của bảng quyết định thứ tự dòng trong mỗi part. `PRIMARY KEY` quyết định những cột nào được ghi vào primary index. Không khai báo riêng thì primary key = sorting key. Khai báo riêng thì primary key phải là **tiền tố** của sorting key. Nguồn: [MergeTree reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/mergetree).

```sql
ORDER BY    (tenant_id, event_time, event_id)
PRIMARY KEY (tenant_id, event_time)
```

Lợi ích: dữ liệu vẫn sort theo `event_id` (tốt cho nén và cho `ReplacingMergeTree`, vốn dùng toàn bộ sorting key làm danh tính), nhưng primary index nhỏ hơn vì không chứa `event_id`. Cái giá: lọc theo `event_id` không dùng được primary index. Không cấu hình nào ở đây làm `event_id` trở thành duy nhất.

**Thứ tự cột trong key quyết định pruning:**

- Lọc theo **cột đầu**: ClickHouse tìm nhị phân trên index.
- Lọc theo **cột sau** mà không có cột đầu: ClickHouse dùng *generic exclusion search*. Hiệu quả phụ thuộc vào số giá trị khác nhau của cột đứng trước: cột trước ít giá trị thì vẫn loại được nhiều, cột trước nhiều giá trị (như `user_id`) thì gần như không loại được gì. Nguồn: [sparse primary indexes](https://clickhouse.com/docs/guides/best-practices/sparse-primary-indexes).

Vì vậy lời khuyên phổ biến là đặt cột ít giá trị và hay lọc lên trước. Đây là heuristic, không phải định lý: query quan trọng nhất của bạn mới là thứ quyết định.

## 5. Từ INSERT đến part mà reader nhìn thấy

### 5.1 Các bước

```text
1. Parse dữ liệu         → block cột trong RAM
2. Chia theo partition   → mỗi partition một block con          (một INSERT có thể thành nhiều part)
3. Sort theo sorting key → tính hoán vị, sắp lại các cột
4. Ghi part tạm          → thư mục tmp_insert_<tên>/: .bin, mark, primary index, checksums.txt
5. Commit                → đổi tên thành tên thật, trạng thái PreActive → Active (dưới khóa)
6. Trả OK cho client
```

Bước 2 làm theo `splitBlockIntoParts`, bước 4 theo `writeTempPart` trong [MergeTreeDataWriter.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataWriter.cpp), bước 5 theo `renameTempPartAndAdd` và `Transaction::commit` trong [MergeTreeData.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeData.cpp). Đường đi chi tiết theo code nằm ở [source walkthrough](clickhouse_source_walkthrough.md).

Đây là đường của **MergeTree trên một node**. Async insert thêm một bộ đệm trước bước 1. ReplicatedMergeTree thêm bước đăng ký part với Keeper ở bước 5. Hai đường này được giải thích ở [write path](clickhouse_write_consistency.md).

### 5.2 Vòng đời trạng thái của part

Theo [MergeTreeDataPartState.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataPartState.h):

```text
Temporary ──commit──→ PreActive ──→ Active ──bị merge/mutation thay thế──→ Outdated ──→ Deleting ──→ (xóa)
(đang ghi,            (đã trong danh   (SELECT mới     (chỉ SELECT đang chạy
 chưa ai thấy)         sách, chưa đọc)   dùng part này)  còn giữ; chờ xóa)
```

Hai điều cần nhớ:

- **Một SELECT giữ ảnh chụp (snapshot) tập part Active lúc bắt đầu.** Merge hoàn tất giữa chừng không làm query đó đọc sai: part cũ chuyển Outdated nhưng chưa bị xóa khi còn query dùng.
- Part Outdated còn nằm trên đĩa thêm `old_parts_lifetime` = **480 giây**. Đây là một lý do khiến dung lượng đĩa không giảm ngay sau merge.

### 5.3 Vì sao nhiều INSERT nhỏ là có hại

Cùng 64.000 dòng: ghi 1 lần tạo 1 part, ghi 64 lần (mỗi lần 1.000 dòng) tạo 64 part. 64 part nghĩa là 64 thư mục cùng hàng chục file mỗi thư mục, 64 lần đổi tên và commit, 64 bộ primary index cần nạp, và về sau merge phải đọc rồi ghi lại số dữ liệu đó thêm vài lần. Khi số part Active trong **một partition** vượt `parts_to_delay_insert` = 1.000, INSERT bị làm chậm. Vượt `parts_to_throw_insert` = 3.000 thì INSERT bị từ chối. Cách gom batch xem ở [ingestion](clickhouse_ingestion_formats.md). Số đo thật ([E1](clickhouse_measurements.md#e1-kich-thuoc-batch)): cùng 200.000 dòng, batch 100 dòng tạo **2.000 part** và chậm hơn khoảng **36 lần** so với một batch duy nhất.

## 6. Từ predicate đến byte được đọc

*Predicate* là điều kiện chọn dòng, ví dụ `tenant_id = 2`.

```text
Snapshot các part Active
  → 1. Loại part theo partition (minmax của cột partition)       bỏ cả part
  → 2. Primary index + skip index → danh sách mark range         bỏ granule
  → 3. Với mỗi cột cần: mark → seek → giải nén block              chỉ đọc cột cần
  → 4. PREWHERE: đọc cột lọc trước, chỉ đọc cột khác cho granule còn dòng khớp
  → 5. Lọc từng dòng → chuyển khối cột sang pipeline
```

`PREWHERE` (bước 4) tiết kiệm nhiều nhất khi điều kiện lọc loại được **trọn granule** của cột lớn. Nếu 1% dòng khớp nhưng rải đều trên mọi granule, cột `payload` vẫn phải đọc gần hết. Optimizer tự chuyển điều kiện WHERE phù hợp sang PREWHERE. Xem [PREWHERE](https://clickhouse.com/docs/concepts/features/performance/prewhere).

Mô hình chi phí để lập luận, không phải công thức dự đoán latency:

```text
Byte đọc ≈ Σ (theo cột cần đọc) số block nén chạm tới × kích thước block
         + metadata: primary index và mark của mọi part được xét
CPU     ≈ giải nén + lọc + phần pipeline phía sau
```

Mô hình này cho thấy hai loại query chậm khác hẳn nhau. **Nhiều part nhỏ** làm phần metadata trội lên. **Ít part nhưng pruning kém** làm phần block nén trội lên. Cách sửa của hai trường hợp khác nhau.

## 7. Merge

### 7.1 Merge thay đổi gì

Part A có `202612_1_1_0`, part B có `202612_2_2_0`, cả hai đã sort. Merge đọc **song song hai luồng đã sort**, trộn như bước cuối của merge sort, rồi ghi part mới:

```text
A: khóa [1, 3]     B: khóa [2, 4]
          ↓ trộn hai luồng đã sort
C = 202612_1_2_1: khóa [1, 2, 3, 4]      (min block 1, max block 2, level = max(level nguồn) + 1)

Trước:  A Active, B Active
Trong:  A, B vẫn Active; C ở thư mục tmp_merge_...
Sau:    C Active; A, B Outdated → xóa sau old_parts_lifetime
```

Với `MergeTree` thường, merge chỉ sắp lại dữ liệu. Với `ReplacingMergeTree`, `SummingMergeTree` v.v., bước trộn còn gộp các dòng cùng khóa theo quy tắc của engine ([engines](clickhouse_engines.md)).

Ba hệ quả trực tiếp:

1. **Merge cần dung lượng tạm** bằng khoảng kích thước part mới, vì A, B và C cùng tồn tại một lúc.
2. **Merge chỉ xảy ra trong cùng partition.** Partition quá nhỏ thì mỗi partition có ít part để gộp, và tổng số part toàn bảng vẫn cao.
3. **Merge chỉ gộp các part có số block liền nhau.** Tên `1_2` nghĩa là C phủ khoảng block 1 đến 2. Không thể gộp part `1_1` với `3_3` mà bỏ `2_2` ở giữa.

### 7.2 Chọn part nào để merge

Mặc định dùng `SimpleMergeSelector` (`merge_selector_algorithm = SIMPLE`). Comment đầu file [SimpleMergeSelector.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/Compaction/MergeSelectors/SimpleMergeSelector.h) là **ý định thiết kế do tác giả công bố**. Tóm tắt:

- Selector chọn một **dải part liền nhau** để merge, cân bằng hai mục tiêu ngược nhau:
    - **write amplification**: tổng byte ghi ra đĩa (dữ liệu gốc + mọi lần merge) so với dữ liệu gốc;
    - **số part** tại một thời điểm, vì nhiều part làm SELECT chậm.
- Merge sớm, merge nhiều thì ít part nhưng ghi lại dữ liệu nhiều lần. Merge muộn thì ngược lại.
- Nếu "cây merge" cân bằng, tổng công việc tỉ lệ `data_size × log(data_size)`. Nếu luôn gộp part mới vào một part khổng lồ, tổng công việc tỉ lệ `data_size²`.
- Tham số chính là `base`, tức tỉ lệ giữa tổng kích thước các part được gộp và part lớn nhất trong nhóm. `base` được điều chỉnh theo số part, kích thước và tuổi part. Part nhỏ và part mới được ưu tiên merge.
- Tác giả cũng ghi rằng bài toán này khác LSM của RocksDB: các part độc lập với nhau về dữ liệu, và khoảng khóa của các part có thể chồng lên nhau.

Hai giới hạn kích thước:

- `max_bytes_to_merge_at_max_space_in_pool` = **150 GiB**: part kết quả không vượt quá cỡ này khi pool merge rảnh.
- Khi pool merge bận (còn ít hơn `number_of_free_entries_in_pool_to_lower_max_size_of_merge` = 8 slot trống), giới hạn kích thước bị hạ xuống. Mục đích là chừa slot cho các merge nhỏ, để số part không tăng vọt.

Hệ quả: part đã rất lớn hầu như không còn được merge. Một bảng lâu năm luôn có nhiều part, mỗi part vài chục tới hơn 100 GiB. Đó là trạng thái bình thường, không phải lỗi.

### 7.3 Horizontal và vertical merge

- **Horizontal:** đọc mọi cột của các part nguồn cùng lúc, trộn và ghi. Đơn giản nhưng RAM tỉ lệ với số cột.
- **Vertical:** trước hết trộn các cột của sorting key và ghi lại thứ tự dòng, sau đó xử lý **từng cột còn lại** theo thứ tự đó. Tốn ít RAM hơn với bảng rộng.

Vertical được bật khi tổng số dòng từ `vertical_merge_algorithm_min_rows_to_activate` = 131.072 (16 × 8.192) và số cột ngoài key từ `vertical_merge_algorithm_min_columns_to_activate` = 11 trở lên. Theo dõi merge đang chạy bằng `system.merges` (cột `merge_algorithm`, `progress`, `memory_usage`).

## 8. Vì sao thiết kế như vậy

Bảng dưới đặt từng lựa chọn cạnh phương án thay thế. Cột "Nguồn" tách **ý định do tác giả công bố** khỏi **suy luận từ cơ chế** của người viết bài.

| Lựa chọn | Phương án thay thế | Công việc tiết kiệm | Chi phí chuyển sang | Nguồn |
|---|---|---|---|---|
| Mỗi INSERT ghi part mới đã sort | B-tree: chèn từng dòng vào đúng vị trí | Ghi tuần tự theo cột, nén cả khối; không khóa trang, không chia trang | Nhiều part; reader phải đọc nhiều nguồn; merge ghi lại dữ liệu | Suy luận từ cơ chế |
| Index thưa mỗi 8.192 dòng | Index mỗi dòng | Index nằm gọn trong RAM (khoảng 1 MB cho 1 tỷ dòng) | Đọc thừa tới khoảng một granule ở mỗi ranh giới; lookup một dòng không rẻ | Suy luận + [sparse index guide](https://clickhouse.com/docs/guides/best-practices/sparse-primary-indexes) |
| Merge nền, chọn bằng `SimpleMergeSelector` | Merge đồng bộ trước khi trả OK | INSERT trả nhanh, không chờ tổ chức lại | Công việc nền tích lũy; tốc độ trả OK không nói lên sức chịu tải bền vững | **Ý định công bố** trong `SimpleMergeSelector.h` |
| Block nén 64 KiB – 1 MiB, cắt ở ranh giới granule | Nén cả file, hoặc nén từng giá trị | Seek được tới granule mà vẫn có block đủ lớn để nén tốt | Đọc một granule có thể phải giải nén cả block | Suy luận từ `MergeTreeDataPartWriterWide.cpp` |

**Khi nào thiết kế này không còn phù hợp:** cần cập nhật từng dòng liên tục với độ trễ thấp, cần tra một dòng theo khóa với tần suất rất cao, hoặc dữ liệu đến thành vô số mẩu nhỏ không gom được. Cả ba trường hợp đều đi ngược ba lựa chọn đầu tiên của bảng. Xem cách chọn giải pháp ở [tình huống phân tích](clickhouse_reasoning_cases.md).

## 9. Bất biến và cách quan sát

*Bất biến* (invariant) là điều luôn đúng trong phạm vi đã nêu.

| Bất biến | Quan sát bằng | Hệ quả khi chẩn đoán |
|---|---|---|
| Một part chỉ thuộc một partition | `system.parts`: `partition_id`, `name` | INSERT chạm hai tháng tạo ít nhất hai part |
| Part không bị sửa tại chỗ; merge/mutation tạo part mới | `system.parts`: `active`, `level`; `system.part_log` | Đếm dòng logic chỉ cộng part `active = 1` |
| Merge chỉ gộp part liền nhau trong cùng partition | Tên part `partition_min_max_level` | Partition vụn làm merge kém hiệu quả |
| Primary index chọn ứng viên, không chọn đúng dòng | `EXPLAIN indexes = 1` (`Granules: x/y`) | Granule được chọn vẫn có thể chứa dòng không khớp |
| Layout có hai dạng | `system.parts`: `part_type` | Part nhỏ là Compact, không có file riêng cho từng cột |

```sql
-- Part hiện có, kèm kích thước nén và chưa nén
SELECT name, partition_id, part_type, active, level, rows, marks,
       formatReadableSize(data_compressed_bytes)   AS compressed,
       formatReadableSize(data_uncompressed_bytes) AS uncompressed
FROM system.parts
WHERE database = 'knowledge_clickhouse_lab' AND table = 'events_by_tenant'
ORDER BY active DESC, name;

-- Tỉ lệ nén theo cột
SELECT name, type, compression_codec,
       data_compressed_bytes, data_uncompressed_bytes
FROM system.columns
WHERE database = 'knowledge_clickhouse_lab' AND table = 'events_by_tenant';

-- Merge đang chạy
SELECT table, elapsed, progress, num_parts, result_part_name,
       merge_algorithm, formatReadableSize(memory_usage) AS mem
FROM system.merges;
```

Các cột được mô tả ở [system.parts](https://clickhouse.com/docs/reference/system-tables/parts). `system.part_log` ghi lịch sử tạo, merge và xóa part khi được bật, nên có thể phân biệt "sinh nhiều part" với "merge chậm". `system.parts` chỉ là ảnh chụp tại một thời điểm, không phân biệt được hai trường hợp này.

## 10. Crash giữa chừng thì sao

| Điểm dừng | Trạng thái còn lại trên đĩa | Reader thấy gì | Khôi phục |
|---|---|---|---|
| Đang ghi thư mục `tmp_insert_*` | Thư mục tạm dở dang | Không thấy: thư mục `tmp_` không bao giờ được nạp như part | Luồng dọn dẹp xóa thư mục tạm cũ hơn `temporary_directories_lifetime` (mặc định 86.400 giây). Client không nhận OK nên phải gửi lại |
| Đã đổi tên và commit, chưa gửi OK | Part hoàn chỉnh | Thấy dữ liệu | Client timeout nhưng dữ liệu **đã có**. Gửi lại có thể tạo bản trùng: xem dedup ở [write path](clickhouse_write_consistency.md) |
| Đã trả OK, mất điện trước khi OS ghi cache xuống đĩa | Phụ thuộc filesystem: part có thể thiếu hoặc hỏng | Lúc khởi động: chỉ part thiếu file hoặc sai kích thước bị phát hiện | Lúc nạp part, server chỉ kiểm tra các file liệt kê trong `checksums.txt` **có đủ** và **đúng kích thước**. Part thiếu file hay sai kích thước bị chuyển vào `detached/` với tiền tố `broken-on-start`. Nội dung bị hỏng mà kích thước không đổi thì **không** bị phát hiện lúc khởi động: nó chỉ lộ ra khi đọc (checksum của từng block nén), hoặc khi chạy `CHECK TABLE`. Nếu số part nghi hỏng vượt `max_suspicious_broken_parts` (100), bảng không tự nạp và cần người can thiệp ([IMergeTreeDataPart.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/IMergeTreeDataPart.cpp), `checkConsistencyBase`) |
| Đang merge | A, B Active; C dở dang trong `tmp_merge_*` | Thấy A, B như trước | Merge chạy lại sau; thư mục tạm bị dọn |

Dòng thứ ba quan trọng hơn vẻ ngoài. Mặc định `fsync_after_insert = false` và `fsync_part_directory = false` ([MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp)). Tức là "OK" của một node đơn **không** bảo đảm dữ liệu sống sót qua mất điện. Bảo vệ thường đến từ replication (nhiều máy), không phải từ fsync. Bật fsync thì bền hơn nhưng INSERT chậm hơn; cần đo trên storage thật.

Đừng xóa hay sửa tay file trong thư mục part trên hệ thống đang chạy. Part `Outdated` sẽ được server tự dọn. Muốn bỏ part hỏng thì dùng cơ chế `detached` và runbook ở [operations](clickhouse_operations.md).

## 11. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Vẽ lại tám dòng ở mục 3.1 cùng file `tenant_id.bin` và `tenant_id.cmrk2`, rồi giải thích cho một bạn chỉ biết mảng và file: query `tenant_id = 2` đọc những byte nào.

**Bước 2.** Gạch dưới chỗ bạn không nói được nguyên nhân. Đơn vị dữ liệu ở mục 2, byte trên đĩa ở mục 3, INSERT ở mục 5, merge ở mục 7, crash ở mục 10.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** đổi khóa thành `(event_time, tenant_id)`. Lọc một tenant trong cả ngày đọc nhiều hơn hay ít hơn, và vì sao?
2. **Bác bỏ:** "Granule có 8.192 dòng, cột UInt32, nên đọc một granule tốn đúng 32 KiB I/O."
3. **Dự đoán:** một INSERT 3 triệu dòng, dữ liệu thuộc 2 tháng. Có bao nhiêu part, tối thiểu bao nhiêu?
4. **Sự cố:** đĩa còn 5% thì merge bắt đầu lỗi. Có nên xóa tay part Outdated không? Cần thu thêm bằng chứng gì?
5. **Thiết kế:** bảng log có 40 cột, phần lớn query chỉ dùng 3 cột. Merge dùng thuật toán nào, và vì sao điều đó quan trọng cho RAM?

??? note "Đối chiếu sau khi tự làm"

    1. **Nhiều hơn.** Với `event_time` đứng đầu, dữ liệu của tenant 7 rải khắp mọi granule trong ngày, và `tenant_id` thành cột thứ hai. Index phải dùng generic exclusion search. Khi mỗi granule chứa nhiều tenant (mỗi giây có nhiều tenant ghi), gần như không loại được granule nào. Kiểm chứng: so `Granules: x/y` của `EXPLAIN indexes = 1` trên hai layout. [Lab S01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) đã đo 17/256 granule với tenant đứng trước, so với 256/256 khi đổi thứ tự.
    2. **Sai, theo hai hướng.** Thứ nhất, block nén của `tenant_id` thường chứa 2 granule (mục 3.2), nên phải giải nén cả block 64 KiB. Thứ hai, byte đọc từ đĩa là kích thước **sau nén**, có thể chỉ vài KiB. Còn chưa kể page cache có thể khiến không cần I/O nào. Phải phân biệt byte logic, byte nén và byte đọc vật lý.
    3. **Theo bất biến, tối thiểu 2 part** vì có 2 partition. **Với block mặc định, tối thiểu 3 part:** dữ liệu được chia thành các block khoảng 1 triệu dòng (`max_insert_block_size` = 1.048.449), tức 3 block, mỗi block tạo ít nhất một part. Mỗi block lại tách theo partition. Nếu dữ liệu đã sắp theo ngày, chỉ block chứa ranh giới tháng tách đôi, nên được 4 part. Nếu hai tháng trộn lẫn trong mọi block, được tới 6 part. Kiểm tra bằng `system.parts` hoặc `system.part_log` ngay sau INSERT.
    4. **Không.** Part Outdated có thể còn đang bị một SELECT dùng, và server sẽ tự xóa sau 480 giây. Xóa tay có thể làm hỏng query đang chạy hoặc trạng thái bảng. Cần thu: dung lượng thật của part Outdated so với Active (`system.parts`); merge nào đang chạy và cần bao nhiêu chỗ (`system.merges`); có mutation nào đang chiếm chỗ không (`system.mutations`); thư mục `detached/` có chiếm chỗ không. Hướng xử lý: giảm tốc ghi, đợi part Outdated bị dọn, thêm dung lượng, hoặc `DROP PARTITION` dữ liệu hết hạn theo chính sách. Nhớ rằng merge cần chỗ trống bằng khoảng kích thước part kết quả.
    5. **Vertical merge** (40 cột vượt ngưỡng 11 cột; giả định part đủ 131.072 dòng). Merge chỉ giữ cột key và thứ tự dòng trong bộ nhớ, rồi xử lý từng cột một, nên RAM không tăng theo 40 cột cùng lúc. Lợi ích này không liên quan tới việc query chỉ dùng 3 cột: query được lợi từ layout Wide (chỉ mở 3 cặp file), còn merge được lợi từ thuật toán vertical.

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó tự tạo biến thể: thêm cột `payload String` khoảng 2 KB mỗi dòng. Dự đoán số granule thay đổi thế nào (gợi ý: `index_granularity_bytes` = 10 MiB) và một granule `payload` trải qua bao nhiêu block nén.

## 12. Thực nghiệm và bước tiếp

[Lab internals](clickhouse_internals_lab.md) có phép thử đổi sorting key, quan sát part và đọc EXPLAIN, kèm output đã chạy trên 25.8.1.5101. Muốn tự nhìn file part: trên container lab, vào thư mục `/var/lib/clickhouse/store/` và tìm thư mục bảng; hoặc lấy đường dẫn trong cột `path` của `system.parts`. Chỉ làm trên máy lab.

Học tiếp: [write path](clickhouse_write_consistency.md) giải thích "OK" nghĩa là gì và dedup khi retry. [Query execution](clickhouse_query_execution.md) giải thích phần sau khi dữ liệu đã được đọc lên RAM.
