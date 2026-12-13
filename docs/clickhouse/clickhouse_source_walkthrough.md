---
title: "ClickHouse source walkthrough — một write và một read trên release cố định"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Source v25.8.1.5101-lts, release commit 4f2b50b8c9293522f2e9b593de8f709290fa8312; chưa trace runtime trên binary người dùng"
source_count: 6
---

# ClickHouse source walkthrough — một write và một read trên release cố định

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [query pipeline](clickhouse_query_execution.md).

Bài I04–I08, I16 tập đọc code để kiểm tra một cơ chế, không học thuộc tên class. Đầu vào cụ thể: INSERT ba row vào MergeTree local và SELECT lọc tenant/group sum. **Symbol** là tên hàm/class dùng để tìm code; **snapshot** là tập trạng thái dữ liệu được reader giữ theo phạm vi engine, không tự là checkpoint của toàn pipeline.

## 1. Phạm vi và bằng chứng

Chọn [release v25.8.1.5101-lts](https://github.com/ClickHouse/ClickHouse/releases/tag/v25.8.1.5101-lts), commit [4f2b50b8c9293522f2e9b593de8f709290fa8312](https://github.com/ClickHouse/ClickHouse/commit/4f2b50b8c9293522f2e9b593de8f709290fa8312). Đây là **baseline lịch sử để đối chiếu code**, không gọi là bản mới nhất, bản production người dùng hoặc patch được khuyến nghị hiện nay. Mọi triển khai cần pin binary/artifact/digest và đối chiếu lại hỗ trợ, security fixes và compatibility.

Đã đọc source được liên kết theo tag dưới đây và chạy image server cùng release, có actual digest, SQL/EXPLAIN và fault output tại [lab](clickhouse_internals_lab.md). Chưa tự build/debugger hoặc thu call trace chứng minh từng nhánh source trên binary; binary của pipeline người dùng vẫn chưa xác nhận. Code-reading evidence, SQL runtime output và E2E system evidence là ba trục riêng. Các tài liệu online không cố định version chỉ hỗ trợ định hướng; khi khác code/binary phải mở finding thay vì ghép hai cơ chế thành một.

## 2. Write local: Chunk → partition blocks → temp part → commit

Nguồn: [MergeTreeSink.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSink.cpp).

| Điểm vào | Input/state | Output/trách nhiệm |
|---|---|---|
| `onStart` | Storage + context/settings | Kiểm tra delay/reject insert trước đường ghi theo cơ chế |
| `consume` | Chunk cột | Lấy block, gọi `splitBlockIntoParts`, xử lý các partition blocks và temp parts |
| `writeNewTempPart` | Block có partition | Gọi writer tạo biểu diễn part tạm |
| `finishDelayedChunk` | Part/stream đang trì hoãn | Finalize, gọi `commitPart`, ghi part log/counters khi được thêm |
| `onFinish` | Công việc còn giữ | Hoàn tất delayed chunk nếu không canceled |

Đây là tuyến **MergeTree local**. Không suy nó bao trùm async HTTP buffer, MV transaction hoặc ReplicatedMergeTree/Keeper. Khi tìm lời giải về mất ACK phải đi thêm lớp request/response; một hàm trả thành công nội bộ chưa là caller đã biết kết quả.

Câu hỏi kiểm tra: nếu crash khi temp part chưa công bố, reader có nên coi nó active không? Nếu commit xong nhưng response mất, việc gọi lại cùng SQL có cùng identity ở lớp dedup không? Trả lời cần cả state storage lẫn protocol caller.

## 3. Writer: vì sao một block có thể sinh nhiều part?

Nguồn: [MergeTreeDataWriter.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeDataWriter.cpp).

Tìm `splitBlockIntoParts`: kiểm tra block theo metadata, tính partition expression và chia row thành block tương ứng. Theo `writeTempPart`/`writeTempPartImpl` để thấy lựa chọn/type/layout, sorting/permutation và các stream/metadata trước finalize. Không mặc định “một request → một block → một part” hoặc chỉ đúng Wide files trên mọi kích thước.

Ví dụ lần bằng tay: ba row có partition January, January, February. Chưa cần biết tên part cuối, đã suy được một part không chứa cả hai partition. Đổi số request nhưng giữ số row có thể đổi metadata/merge debt; đó là suy luận chi phí, không là benchmark.

Bằng chứng runtime cần nối: query ID → `system.part_log`/`system.parts` → partition/rows/type/level. Không tự sửa file part để ép quan sát, không dùng việc nhìn thấy file tạm làm bằng chứng query-visible.

## 4. Read: ranges đã chọn → read work → pipeline

Nguồn: [ReadFromMergeTree.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/ReadFromMergeTree.cpp).

Tìm `initializePipeline`, `getAnalysisResult` và `spreadMarkRanges`. Kết quả phân tích có parts/ranges/marks; code kiểm tra limits, ghi counters lựa chọn và xây các nguồn/pipeline đọc phù hợp. Phần xử lý có nhánh theo FINAL, order và parallel-read strategy; không phải một đường cố định đúng N thread.

```text
SQL/plan analysis → selected parts/ranges
→ read work theo strategy → chunk cột → filter/aggregate/merge/output
```

`EXPLAIN indexes=1` là phép quan sát lựa chọn range/marks; `EXPLAIN PIPELINE` là phép quan sát cấu trúc thực thi. Query log/ProfileEvents cho công việc thực tế khi logging bật. Byte đọc logic, block giải nén và IO vật lý khác nhau, nên code có “selected marks giảm” chưa chứng minh latency giảm đúng tỷ lệ.

Giả thuyết trước lab: đổi sort `(tenant,time)` thành `(time,tenant)` có thể làm filter riêng tenant đọc nhiều vùng hơn. Nếu trái dự đoán, lưu DDL/EXPLAIN rồi kiểm tra distribution/optimizer/parts; không chọn một symbol khác để hợp thức hóa số giả.

## 5. Replacement là một thuật toán khác với INSERT dedup

Nguồn: [ReplacingSortedAlgorithm.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/Merges/Algorithms/ReplacingSortedAlgorithm.cpp).

Đọc `merge` và phần chọn/emit row, version column, deletion/cleanup branch. Thuật toán hòa các nguồn đã sort theo nhóm key và version theo contract; nó không giữ một ledger business event vô hạn hoặc gọi target MV để retract payload cũ. Chọn latest row và xóa tombstone vật lý là hai quyết định khác nhau.

Trace với key=7, versions 1/2 rồi delete 3; hỏi state nào phải còn để ngăn stale v1. Thêm amount vào sorting key làm nhóm khác trước cả bước chọn version. Liên hệ [engines](clickhouse_engines.md), [lifecycle](clickhouse_lifecycle_internals.md); đừng đọc tên “Replacing” rồi suy mọi update/delete có đúng semantics nguồn.

## 6. Quy trình đọc sâu hơn mà không bịa call graph

1. Pin tag/commit và binary manifest; tìm symbol được bài nêu ở đúng revision.
2. Đặt input nhỏ và invariant; ghi field/state ai sở hữu, lifetime và điểm công bố.
3. Tìm caller/callee thật bằng công cụ source, ghi nhánh/setting quyết định; không nối hai class chỉ vì tên tương tự.
4. Ghi một điểm lỗi trước/sau side effect và caller có thể biết gì.
5. Dùng phép thử/plan/log để bác bỏ mô hình; lưu chỗ chưa nối được với runtime.

Chưa đọc hết parser/analyzer, compressed stream serialization, scheduler/executor, replicated commit hoặc Cloud implementation. Các symbol trên là walkthrough có scope cụ thể, không tuyên bố audit toàn codebase. [Inventory/coverage trong roadmap](roadmap.md) chỉ ra bài và phép thử tiếp theo.

## 7. Feynman và phản biện

Đóng code, vẽ quyền sở hữu một chunk/part khi đi qua mục 2–4. Nếu chỉ nhớ tên hàm mà không nói input/output, đọc lại bảng. Dự đoán insert hai partition; bác bỏ “commitPart trả true nên client đã nhận ACK”; biến thể đổi local table sang ReplicatedMergeTree và liệt kê phần code/protocol cần kiểm tra thêm.

??? note "Đối chiếu sau khi tự làm"

    Hai partition cần biểu diễn part riêng; một bước commit local không mô tả mạng/response hay các side effects khác. Replicated path cần coordination, transfer/queues/quorum/read route, không chỉ gọi tên local symbol. Viết lại mô hình bằng lời của mình, rồi đặt crash trước/sau finalize và nêu bằng chứng đủ để phân biệt hai trường hợp.
