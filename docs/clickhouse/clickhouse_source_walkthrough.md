---
title: "ClickHouse source walkthrough — một write và một read trên release cố định"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Source v25.8.1.5101-lts, release commit 4f2b50b8c9293522f2e9b593de8f709290fa8312; đã đọc source và chạy image cùng release; chưa có debugger trace trên binary"
source_count: 14
---

# ClickHouse source walkthrough — một write và một read trên release cố định

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [write path](clickhouse_write_consistency.md), [query execution](clickhouse_query_execution.md).

**Bài này dành cho ai:** người đã hiểu cơ chế qua các bài trước và muốn **tự kiểm chứng trong code**: hành vi mà tài liệu mô tả nằm ở dòng code nào, và có đúng như mô tả không.

**Học xong bạn làm được:**

1. Mở đúng file và hàm của một bước trong đường ghi hay đường đọc, rồi chỉ ra đầu vào, trạng thái và đầu ra.
2. Đọc một đoạn code ngắn và trả lời một câu hỏi cụ thể. Ví dụ: version bằng nhau thì dòng nào thắng?
3. Biết giới hạn của việc đọc code: đọc source không thay được output chạy thật.

Bài chịu trách nhiệm I04–I08 và I16 trong [ma trận roadmap](roadmap.md).

## 1. Phạm vi và quy tắc

Mọi link trỏ tới [release v25.8.1.5101-lts](https://github.com/ClickHouse/ClickHouse/releases/tag/v25.8.1.5101-lts), commit [4f2b50b8c9293522f2e9b593de8f709290fa8312](https://github.com/ClickHouse/ClickHouse/commit/4f2b50b8c9293522f2e9b593de8f709290fa8312). Đây là **mốc cố định để đối chiếu**, không phải bản mới nhất hay bản khuyến nghị cho production.

Ba loại bằng chứng, không thay được nhau:

| Loại | Có trong topic | Chứng minh được |
|---|---|---|
| Đọc source ở tag cố định | Có (bài này) | Code **có** nhánh xử lý đó |
| Output SQL chạy trên image cùng release | Có ([lab](clickhouse_internals_lab.md)) | Hành vi **quan sát được** trên dữ liệu thử |
| Debugger hay trace trên binary | **Chưa** | Nhánh nào **thật sự chạy** với một input |

Link `master` trong tài liệu online chỉ dùng để tìm. Code ở `master` có thể đã khác bản bạn chạy.

**Cách đọc code không bị lạc:** đặt một input nhỏ (3 dòng) và một câu hỏi cụ thể trước. Theo dữ liệu đi qua từng hàm, ghi lại ai sở hữu dữ liệu và lúc nào nó được công bố. Không nối hai class với nhau chỉ vì tên giống nhau.

## 2. Đường ghi: MergeTree trên một node

Input: `INSERT` 3 dòng, hai dòng tháng 1 và một dòng tháng 2, vào bảng `PARTITION BY toYYYYMM(ts)`.

### 2.1 Nhận chunk, chia theo partition

[MergeTreeSink.cpp#L74](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSink.cpp#L74):

```cpp
void MergeTreeSink::consume(Chunk & chunk)
{
    if (num_blocks_processed > 0)
        storage.delayInsertOrThrowIfNeeded(nullptr, context, false);   // (1)

    auto block = getHeader().cloneWithColumns(chunk.getColumns());
    ...
    auto part_blocks = MergeTreeDataWriter::splitBlockIntoParts(        // (2)
        std::move(block), max_parts_per_block, metadata_snapshot, context);
```

1. `delayInsertOrThrowIfNeeded`: chỗ thực thi ngưỡng **too many parts** (1.000 thì làm chậm, 3.000 thì từ chối). Nó được gọi **trước** khi ghi block.
2. `splitBlockIntoParts`: tính biểu thức partition cho từng dòng rồi chia block. Với input của ta: một block tháng 1 (2 dòng) và một block tháng 2 (1 dòng). `max_parts_per_block` là giới hạn 100 partition mỗi block ([ingestion mục 1](clickhouse_ingestion_formats.md#1-write-path-vi-sao-batch-quan-trong)).

### 2.2 Sort và ghi part tạm

[MergeTreeDataWriter.cpp#L625](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataWriter.cpp#L625):

```cpp
    /// Sort
    IColumn::Permutation perm;
    if (!sort_description.empty())
    {
        if (!isAlreadySorted(block, sort_description))
        {
            stableGetPermutation(block, sort_description, perm);   // tính thứ tự, chưa di chuyển dữ liệu
            perm_ptr = &perm;
        }
        ...
```

Writer không sắp xếp lại từng cột ngay. Nó tính một **hoán vị** (permutation): mảng chỉ số cho biết dòng nào đứng trước. Mỗi cột sau đó được ghi theo hoán vị này. Nếu block **đã sort sẵn** thì bỏ qua bước tính hoán vị. Client gửi dữ liệu đã sort theo `ORDER BY` sẽ tiết kiệm được CPU ở đây. Kết quả là một thư mục `tmp_insert_*`.

### 2.3 Đặt mark và cắt block nén

[MergeTreeDataPartWriterWide.cpp#L380](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataPartWriterWide.cpp#L380), hàm `getCurrentMarksForColumn`:

```cpp
        /// There could already be enough data to compress into the new block.
        if (stream.compressed_hashing.offset() >= min_compress_block_size)
            stream.compressed_hashing.next();                     // đóng block nén hiện tại

        stream_with_mark.mark.offset_in_compressed_file = stream.plain_hashing.count();
        stream_with_mark.mark.offset_in_decompressed_block = stream.compressed_hashing.offset();
```

Đây là bằng chứng code cho [storage mục 3.2–3.3](clickhouse_storage_internals.md#32-file-bin-chuoi-block-nen). Ở **đầu mỗi granule**, nếu bộ đệm đã có từ 64 KiB trở lên thì đóng block nén. Sau đó mark ghi hai offset: vị trí trong file nén, và vị trí trong block đã giải nén.

### 2.4 Commit: từ part tạm thành part active

[MergeTreeSink.cpp#L223](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSink.cpp#L223):

```cpp
bool MergeTreeSink::commitPart(MergeTreeMutableDataPartPtr & part, const String & deduplication_token)
{
    MergeTreeData::Transaction transaction(storage, ...);
    {
        auto lock = storage.lockParts();                                  // (1)
        auto block_holder = storage.fillNewPartName(part, lock);          // (2)

        auto * deduplication_log = storage.getDeduplicationLog();         // (3)
        if (settings[insert_deduplicate] && deduplication_log)
        {
            const String block_id = part->getNewPartBlockID(deduplication_token);
            auto res = deduplication_log->addPart(block_id, part->info);
            if (!res.second)
            {
                ProfileEvents::increment(ProfileEvents::DuplicatedInsertedBlocks);
                return false;                                             // bản trùng: bỏ qua
            }
        }
        added = storage.renameTempPartAndAdd(part, transaction, lock, ...);  // (4)
        transaction.commit(&lock);                                        // (5)
    }
```

1. **Khóa danh sách part.** Mọi thay đổi tập part (insert, merge) đều đi qua khóa này.
2. **Đặt tên part**, cấp số block tăng dần, tức phần `_1_1_` trong tên `202601_1_1_0`.
3. **Dedup cho MergeTree không replicated.** `deduplication_log` chỉ tồn tại khi `non_replicated_deduplication_window` > 0, mà mặc định là 0 ([write path mục 5.2](clickhouse_write_consistency.md#52-insert-deduplication-hoat-ong-the-nao)). Đây là bằng chứng code vì sao MergeTree thường mặc định không chống trùng.
4. **Đổi tên** `tmp_insert_*` thành tên thật, đưa part vào danh sách ở trạng thái `PreActive`.
5. **Commit**: part thành `Active`, và SELECT mới bắt đầu thấy dữ liệu.

Đoạn code ở bước (4) có một comment `FIXME` mô tả một race giữa đổi tên part và merge đang chạy. Comment này giải thích vì sao đổi tên chưa được làm bên trong transaction. Đọc những comment như vậy giúp hiểu ràng buộc đồng thời mà tài liệu người dùng không nhắc tới.

**Câu hỏi kiểm tra:** crash giữa bước (4) và (5) thì part ở trạng thái nào? Client có nhận OK không? Trả lời cần cả trạng thái lưu trữ ([storage mục 10](clickhouse_storage_internals.md#10-crash-giua-chung-thi-sao)) lẫn giao thức với client. `commitPart` trả `true` mới chỉ là trong server; client có thể vẫn chưa nhận được gì.

## 3. Đường ghi replicated: điểm commit nằm ở Keeper

[ReplicatedMergeTreeSink.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/ReplicatedMergeTreeSink.cpp) khác MergeTree ở chỗ commit. Hai đoạn chính:

```cpp
// Đường INSERT: ReplicatedMergeTreeSink::consume  (dòng ~362-367)
if (deduplicate)
{
    /// We add the hash from the data and partition identifier to deduplication ID.
    /// That is, do not insert the same data to the same partition twice.
    block_id = temp_part->part->getNewPartBlockID(block_dedup_token);
}

// log entry cho replica khác  (dòng ~818)
ops.emplace_back(zkutil::makeCreateRequest(
        storage.zookeeper_path + "/log/log-",
        log_entry.toString(),
        zkutil::CreateMode::PersistentSequential));
```

`getNewPartBlockID` ([IMergeTreeDataPart.cpp#L2527](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/IMergeTreeDataPart.cpp#L2527)) tạo chuỗi `partition_id` + `_` + hai số 64 bit của một **SipHash128**. Không có token thì hash được tính trên **checksum dữ liệu của part đã sort** (`computeTotalChecksumDataOnly`), không phải trên byte của request. Có `insert_deduplication_token` thì hash được tính trên token.

Trong cùng file còn một đoạn tạo block_id khác ở dòng ~590, dùng `getTotalChecksumHex()`. Đoạn đó thuộc `writeExistingPart`, đường **ATTACH** một part có sẵn, không phải đường INSERT. Đây là ví dụ cho quy tắc ở mục 1: theo dữ liệu đi qua hàm nào, đừng lấy đoạn code đầu tiên khớp từ khóa.

Các thao tác Keeper (tạo `/blocks/<block_id>`, đăng ký part, thêm log entry) được gom vào một **multi-request**: tất cả cùng thành công, hoặc không cái nào. Node `/blocks/<block_id>` đã tồn tại thì đó là bản trùng. Đây là cơ chế đằng sau [write path mục 5–6](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication).

## 4. Đường đọc: chọn granule bằng primary index

Input: `SELECT sum(amount) WHERE tenant_id = 2` trên bảng `ORDER BY (tenant_id, event_time)`.

Hàm `markRangesFromPKRange` ([MergeTreeDataSelectExecutor.cpp#L1346](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataSelectExecutor.cpp#L1346)) chọn **một trong hai thuật toán**:

### 4.1 Tìm nhị phân: khi điều kiện là một khoảng khóa liền mạch

[Dòng 1615](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataSelectExecutor.cpp#L1615):

```cpp
        /// In case when SELECT's predicate defines a single continuous interval of keys,
        /// we can use binary search algorithm to find the left and right endpoint key marks of such interval.
        res.search_algorithm = MarkRanges::SearchAlgorithm::BinarySearch;
```

`tenant_id = 2` trên khóa `(tenant_id, …)` là một khoảng liền: mọi khóa từ `(2, -∞)` tới `(2, +∞)`. Tìm nhị phân hai đầu khoảng là đủ.

### 4.2 Generic exclusion search: các trường hợp còn lại

[Dòng 1555](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataSelectExecutor.cpp#L1555):

```cpp
        /// There will always be disjoint suspicious segments on the stack, the leftmost one at the top (back).
        /// At each step, take the left segment and check if it fits.
        /// If fits, split it into smaller ones and put them on the stack. If not, discard it.
        /// If the segment is already of one mark length, add it to response and discard it.
        std::vector<MarkRange> ranges_stack = { {0, marks_count - ...} };
        ...
        size_t step = (range.end - range.begin - 1) / settings[merge_tree_coarse_index_granularity] + 1;
```

Lần bằng tay với 64 granule và `merge_tree_coarse_index_granularity = 8` (mặc định):

```text
Ngăn xếp: [0,64)
Lấy [0,64): dùng khóa ở hai đầu, kiểm tra "có thể có dòng khớp không?" → có → chia 8 đoạn: [0,8) [8,16) … [56,64)
Lấy [0,8):  có thể khớp? KHÔNG → bỏ cả 8 granule, không đọc
Lấy [8,16): có thể khớp? có  → chia tiếp: [8,9) [9,10) … [15,16)
Lấy [8,9):  đoạn 1 granule, có thể khớp → thêm vào kết quả
...
```

Đây là cách lọc theo **cột thứ hai** của khóa (ví dụ chỉ `event_time`) vẫn loại được vùng. Một đoạn bị loại khi giá trị khóa ở hai đầu cho thấy điều kiện chắc chắn sai. Khi cột đứng trước có nhiều giá trị khác nhau, hai đầu đoạn hầu như luôn "có thể khớp", nên gần như không loại được gì. Điều này khớp với [storage mục 4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key).

**Quan sát được:** khi log ở mức trace, server ghi `Running binary search on index range for part ...` hoặc `Used generic exclusion search ... with N steps`. Có thể so hai dòng log này khi đổi điều kiện WHERE.

Sau khi có danh sách mark range, [ReadFromMergeTree.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/ReadFromMergeTree.cpp) (`getAnalysisResult`, `spreadMarkRanges`, `initializePipeline`) chia các range cho các luồng đọc và dựng pipeline. Có nhánh riêng cho `FINAL`, cho đọc theo thứ tự và cho các chiến lược đọc song song.

## 5. ReplacingMergeTree: ai thắng khi version bằng nhau?

[ReplacingSortedAlgorithm.cpp#L202](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/Merges/Algorithms/ReplacingSortedAlgorithm.cpp#L202):

```cpp
        /// A non-strict comparison, since we select the last row for the same version values.
        if (version_column_number == -1
            || selected_row.empty()
            || current->all_columns[version_column_number]->compareAt(
                current->getRow(), selected_row.row_num, ...) >= 0)
        {
            max_pos = current_pos;
            setRowRef(selected_row, current);
        }
```

Ba điều rút ra trực tiếp từ đoạn code:

- **Không có cột version** (`version_column_number == -1`): mỗi dòng mới luôn thay dòng đã chọn, nên dòng **cuối cùng** thắng.
- **Version bằng nhau**: so sánh `>=`, nên dòng **đến sau** thắng.
- Thuật toán chỉ nhìn các dòng cùng sorting key trong các part đang merge. Nó không gọi MV, không trừ gì ở bảng khác.

Phần xử lý `is_deleted` ở đầu file (dòng ~59): dòng có `is_deleted = 1` chỉ bị bỏ khi `cleanup` bật. Đọc `FINAL` bật `cleanup` ([ReadFromMergeTree.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/ReadFromMergeTree.cpp)); merge nền thì không, trừ khi bật setting thử nghiệm. Đây là bằng chứng cho [engines mục 3.3](clickhouse_engines.md#33-xoa-cot-is_deleted).

## 6. Quy trình tự đọc sâu hơn

1. **Ghim** tag/commit cùng phiên bản binary đang chạy. Tìm symbol ở đúng tag đó.
2. **Đặt input nhỏ và một câu hỏi.** Ví dụ: "3 dòng, 2 partition: có mấy part?"
3. **Theo dữ liệu**, không theo tên class. Ghi: hàm nào nhận gì, trả gì, giữ trạng thái gì, công bố lúc nào.
4. **Đặt một điểm lỗi** trước hoặc sau một tác dụng phụ (ghi file, đổi tên, commit Keeper). Hỏi: lúc đó client biết gì?
5. **Kiểm chứng bằng chạy thật:** `EXPLAIN`, log trace, `system.part_log`. Ghi lại chỗ đọc code chưa khớp với output.

**Phạm vi chưa đọc:** parser và analyzer, serialize chi tiết từng kiểu, scheduler của executor, merge selector (ngoài comment thiết kế đã trích ở [storage mục 7.2](clickhouse_storage_internals.md#72-chon-part-nao-e-merge)), đường fetch part giữa replica, SharedMergeTree của Cloud.

## 7. Feynman và phản biện

**Bước 1.** Đóng code. Vẽ dữ liệu 3 dòng (2 tháng) đi qua mục 2.1 → 2.4, ghi tên hàm và trạng thái ở mỗi bước.

**Bước 2.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** bảng `MergeTree` (không replicated), gửi cùng một INSERT hai lần. Theo code mục 2.4, lần thứ hai có bị bỏ không?
2. **Bác bỏ:** "`commitPart` trả `true` nên client đã nhận OK."
3. **Đổi điều kiện:** `WHERE tenant_id IN (2, 5)`. Theo mục 4, dùng tìm nhị phân hay exclusion search?
4. **Đọc code:** không khai báo version, hai dòng cùng khóa ở hai part. Part nào thắng khi merge?

??? note "Đối chiếu sau khi tự làm"

    1. **Không bị bỏ** với setting mặc định: `deduplication_log` chỉ có khi `non_replicated_deduplication_window` > 0, mà default là 0. Với window > 0, `block_id` giống nhau thì `addPart` trả `false`, `DuplicatedInsertedBlocks` tăng, và part bị bỏ.
    2. **Sai.** `commitPart` chạy trong server. Sau đó còn phải gửi response qua mạng, và response có thể bị mất ([write path mục 5.1](clickhouse_write_consistency.md#51-van-e-ket-qua-khong-xac-inh)). Ngoài ra, MV và các block khác trong cùng request có thể chưa xong.
    3. **Exclusion search**: `IN (2, 5)` là **hai** khoảng rời nhau, không phải một khoảng liền (`matchesExactContinuousRange` sai). Thuật toán vẫn hiệu quả vì đoạn của tenant 3 và 4 bị loại theo từng nhóm. Kiểm chứng bằng log trace.
    4. Dòng được merge đọc **sau cùng** trong luồng đã sort thắng (không có version thì luôn thay). Các nguồn được trộn theo thứ tự part, nên thường là dòng của part có số block lớn hơn, tức insert sau. Đây là suy luận từ code; kiểm chứng bằng một fixture nhỏ.

    **Bước 3.** Chuyển input từ `MergeTree` sang `ReplicatedMergeTree`. Liệt kê những phần code ở mục 3 bạn cần đọc thêm để trả lời: "crash sau khi Keeper commit nhưng trước khi trả OK thì sao?"
