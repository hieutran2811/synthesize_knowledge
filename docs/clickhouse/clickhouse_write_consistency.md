---
title: "ClickHouse write path — ACK, retry, merge và replication"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Self-managed MergeTree/ReplicatedMergeTree; settings và hợp đồng ghi phải kiểm tra trên release chạy thực tế"
source_count: 7
---

# ClickHouse write path — ACK, retry, merge và replication

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Storage internals](clickhouse_storage_internals.md).

Bài này nối I05, I07–I11: theo một đợt ghi từ client tới dữ liệu có thể đọc, rồi hỏi “OK này xác nhận việc gì?”. **ACK** là phản hồi xác nhận ở một giai đoạn cụ thể; cần biết giai đoạn đó trước khi quyết định retry hoặc đọc sang replica khác.

## 1. Nhận bưu kiện và giao bưu kiện là hai mốc

Hình dung quầy nhận có thể xác nhận “đã nhận vào khay” hoặc “đã chuyển vào kho”. Nếu cần bản sao ở kho thứ hai, phải chờ thêm một công việc nữa. Ví von này giúp phân biệt buffer, part đã ghi và replica; nó không định nghĩa bảo đảm fsync, transaction hoặc đọc nhất quán.

## 2. Theo một đợt ghi

```text
Client giữ payload và định danh lần ghi
    ↓ gửi
Node nhận: kiểm tra và xử lý theo chế độ insert
    ├─ synchronous → đường tạo part
    └─ async_insert → buffer cục bộ → flush → đường tạo part
                                          ↓
                         công bố dữ liệu theo giao thức engine
                           ├─ local: active parts cho reader
                           └─ replicated: phối hợp metadata/Keeper
                              và truyền part giữa các replica
```

Sơ đồ chỉ biểu diễn trách nhiệm, không phải thứ tự từng syscall hay giao thức commit. Chi tiết tạo part ở [storage](clickhouse_storage_internals.md), local source path ở [walkthrough](clickhouse_source_walkthrough.md) và replicated/Distributed path ở [cluster](clickhouse_cluster_internals.md). Không coi một buffer flush là một part: dữ liệu có thể được chia theo partition/block.

### Async insert: chuyển nơi gom batch

Nhiều request nhỏ có thể được gom trên server. Với `wait_for_async_insert=1`, client chờ flush hoàn tất; với `=0`, phản hồi có thể đến khi dữ liệu vẫn trong buffer. Buffer có thể khác nhau theo node, hình dạng insert và settings; không giả định mọi client trên cluster chia sẻ một buffer. Nguồn: [asynchronous inserts](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts).

```sql
INSERT INTO events
SETTINGS async_insert = 1, wait_for_async_insert = 1
VALUES (1, '2026-12-01 10:00:00', 100);
```

Đây là mẫu minh họa, cần schema ba cột tương ứng. Thay `wait_for_async_insert` thay đổi mốc xác nhận; không tự bật replication hoặc bảo đảm unique theo business ID. Tránh đo “insert nhanh” chỉ bằng thời gian trả OK khi hai phép đo đang chờ các mốc khác nhau.

## 3. Phạm vi bảo đảm cần nêu riêng

| Câu hỏi | Cách hiểu đúng trong phạm vi bài |
|---|---|
| Một insert có atomic không? | Phụ thuộc engine, block và partition; không lấy tên câu SQL làm ranh giới transaction |
| OK đồng nghĩa chống mất điện? | Ghi qua filesystem và đồng bộ xuống thiết bị là hai mốc; cần kiểm tra fsync và storage |
| OK đồng nghĩa mọi replica đã có? | Không với replication bất đồng bộ thông thường; xét quorum và đường ghi |
| Retry có chắc không trùng? | Cần điều kiện dedup của engine/release, cửa sổ lưu định danh và payload ổn định |
| Primary key có giữ business ID duy nhất? | MergeTree không dùng primary key để từ chối khóa trùng |
| Ghi Distributed có transaction toàn cluster? | Không suy ra atomicity xuyên shard từ insert thành công ở một shard |

Tài liệu [transactional support](https://clickhouse.com/docs/concepts/features/operations/insert/transactions) nêu các trường hợp: một block vào một partition của một MergeTree table; nhiều partition; Distributed; Buffer; async insert. Thiết kế ứng dụng phải chọn đúng trường hợp, thay vì ghi “ClickHouse không có ACID” hoặc “INSERT luôn ACID” cho mọi đường ghi.

## 4. Timeout để lại một câu hỏi chưa có đáp án

Giả sử client gửi batch B, server ghi xong nhưng gói ACK bị mất. Client thấy timeout; database có thể đã chứa B. Gửi lại B mà không có cơ chế chống trùng có thể nhân đôi dữ liệu.

```text
Gửi B → server xử lý B → ACK bị mất
                   ↘ client không phân biệt được với lỗi trước commit
```

**Insert deduplication** nhận diện lần ghi lặp trong phạm vi hỗ trợ của engine/settings và một cửa sổ có hạn. Nó khác việc so business key của tất cả dòng đã lưu. Giữ payload/thứ tự và token theo hợp đồng dedup; không tái sử dụng một token cho dữ liệu nghiệp vụ khác. Async dedup và materialized view có khác biệt theo release; đối chiếu [deduplicating inserts on retries](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries), không sao chép default từ bài cũ.

Quy trình suy nghĩ khi timeout:

1. Xác định đã ghi trực tiếp vào local table, async buffer hay Distributed queue.
2. Giữ định danh lần ghi, payload và lỗi gốc; biết cửa sổ retry còn hiệu lực không.
3. Tra log/bằng chứng phía server nếu có; client timeout không chứng minh rollback.
4. Retry theo hợp đồng idempotency đã thiết kế; đối soát theo business ID nếu cần bảo đảm lâu hơn cửa sổ dedup.

## 5. ReplacingMergeTree giải quyết một việc khác

Ví dụ dữ liệu có `(id=7, version=1, amount=10)` rồi `(id=7, version=2, amount=20)`; sorting key là `id` và engine là `ReplacingMergeTree(version)`.

| Thời điểm đọc | Điều cần dự đoán |
|---|---|
| Chưa merge, `SELECT` thường | Có thể thấy cả hai phiên bản |
| `SELECT ... FINAL` | Áp dụng quy tắc hợp nhất lúc đọc cho dữ liệu được xét |
| Background merge | Hợp nhất các part được chọn; không có deadline thay cho hợp đồng truy vấn |

Định danh thay thế dựa trên toàn bộ sorting key; giá trị version dùng để chọn bản giữ lại. Nếu đổi một cột thuộc sorting key, có thể đã tạo một định danh khác. Merge nền không chạy xuyên partition; các bản của cùng thực thể nên được đưa vào cùng partition nếu trông chờ hợp nhất nền. Nguồn: [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

`FINAL` của SELECT là xử lý khi đọc; `OPTIMIZE TABLE ... FINAL` yêu cầu công việc merge vật lý. Không dùng hai tên này thay cho nhau. Cách chọn version, delete marker và tie-break phải được thiết kế rõ, không dựa vào may mắn “dòng insert sau chắc thắng”.

## 6. Replication: Keeper không chuyển từng dòng dữ liệu

Trong mô hình self-managed `ReplicatedMergeTree`, có thể ghi vào các replica đủ điều kiện; replication là bất đồng bộ, multi-master. Keeper phối hợp metadata/log; dữ liệu part được trao đổi giữa các replica. Không vẽ một ClickHouse leader duy nhất nhận mọi INSERT. Vai trò leader trong phối hợp tác vụ không tương đương write primary của một database khác. Nguồn: [replicated engines](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication).

```text
Shard A: replica A1 ← dữ liệu part → replica A2
                ↘ metadata/log ↙
                    Keeper

Shard B: dữ liệu thuộc một phân vùng khác của toàn bộ bảng
```

`insert_quorum` thay đổi yêu cầu xác nhận sao chép cho đường ghi được hỗ trợ. Nó không tự biến mọi lần đọc qua load balancer thành một phép đọc tuyến tính hóa; cần kiểm tra settings đọc, replica được chọn và tình trạng lag.

Với `Distributed`, phân biệt node khởi tạo, hàng đợi gửi nếu dùng background insert, node chứa local table và replication của local table. Xem [Distributed engine](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed). Hai tầng queue/replication có thể tạo hai loại độ trễ khác nhau.

## 7. Những công việc nền không nên gộp thành một từ “update”

| Cơ chế | Xử lý gì | Sai lầm cần tránh |
|---|---|---|
| Merge | Hợp nhất part theo quy tắc engine | Tưởng có lịch chắc chắn để mọi duplicate biến mất |
| Mutation cổ điển | `ALTER ... UPDATE/DELETE` tạo phiên bản dữ liệu đã biến đổi | Tưởng mỗi dòng được sửa tức thì tại chỗ |
| TTL | Chính sách tuổi dữ liệu được thực hiện qua công việc nền phù hợp | Dùng như deadline xóa pháp lý mà chưa đo độ trễ |
| Incremental materialized view | Chạy phép biến đổi trên block mới được insert | Tưởng merge/dedup ở source tự đảo ngược aggregate đã ghi |

Ví dụ MV cộng số tiền của mọi version được insert: merge ReplacingMergeTree ở source không tự trừ version cũ khỏi target. Cần thiết kế aggregate theo semantics mong muốn. Nguồn về trigger và dữ liệu đầu vào: [incremental materialized views](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view). [Lab S02/S03](clickhouse_internals_lab.md) đã có output phản ví dụ MV và classic mutation/forced TTL nhỏ; chi tiết vận hành ở [operations](clickhouse_operations.md) và background deadlines vẫn cần nghiệm thu riêng.

## 8. Bảng lỗi: thu bằng chứng trước khi đổi settings

| Triệu chứng | Hai giả thuyết cần phân biệt | Quan sát khởi đầu |
|---|---|---|
| Timeout khi insert | Chưa ghi / đã ghi nhưng mất ACK | Query ID, log server, batch/token và đối soát |
| Nhiều part nhỏ | Ghi nhỏ nhiều / partition quá vụn | `system.parts`, pattern insert, partition distribution |
| Replica trả thiếu dữ liệu mới | Replication lag / dữ liệu đã route sang shard khác | `system.replicas`, `system.replication_queue`, topology |
| Đọc thấy nhiều version | Chưa áp dụng replacement / sorting key không ổn định | DDL, `SELECT FINAL`, version và partition |
| Source đúng nhưng số tổng hợp tăng đôi | MV xử lý các phiên bản / retry chưa dedup đúng | DDL source/MV/target, payload và đường retry |

Replication phục vụ khả dụng, không thay backup có thể khôi phục tại thời điểm cần. Xóa nhầm có thể được sao chép sang các replica.

## 9. Bài tập Feynman

Đóng bài, vẽ một request và chỉ đúng vị trí trả ACK. Sau đó:

1. Dự đoán: async insert trả OK khi `wait_for_async_insert=0`, rồi node crash trước flush. Dữ liệu đã chắc có trên đĩa chưa?
2. Bác bỏ: “Có ReplacingMergeTree thì retry không bao giờ tạo số liệu trùng”.
3. Biến thể: ghi A1 thành công rồi đọc A2 ngay, có được dùng kết quả đó để kết luận ghi thất bại không?
4. Biến thể khác: cùng `id`, nhưng version mới thay cột nằm trong `ORDER BY`. Còn là một nhóm replacement không?

Chỗ vướng: ACK → mục 2–3; timeout/dedup → mục 4; replacement → mục 5; replica → mục 6; MV → mục 7.

??? note "Đối chiếu sau khi tự làm"

    1. Chưa; phản hồi mới xác nhận mốc buffer trong tình huống này.
    2. Replacement là quy tắc hợp nhất theo key, khác insert dedup. SELECT thường có thể thấy nhiều version và MV đã xử lý từng block insert.
    3. Không. Có thể là lag hoặc routing; phải xác định hợp đồng ACK/đọc và node chứa dữ liệu.
    4. Không nếu toàn bộ sorting key khác. Version không biến hai key khác nhau thành cùng một nhóm.

    Viết lại lời giải thích đã sửa. Tự đặt một điểm crash khác trong sơ đồ và nêu bằng chứng cần có để quyết định retry.


## 10. Thực nghiệm và giới hạn

[Lab](clickhouse_internals_lab.md) kiểm tra part và replacement ở một node; không chứng minh fsync, quorum hay khả năng phục hồi cluster. Các phần này còn cần fault-injection và restore drill được theo dõi trong [ma trận roadmap](roadmap.md). Bước tiếp: [query execution](clickhouse_query_execution.md).

Để dùng cơ chế này khi chọn kiến trúc, làm [tình huống C về latest state và tổng hợp](clickhouse_reasoning_cases.md): so xử lý khi đọc, luồng delta và snapshot theo yêu cầu đúng dữ liệu, freshness, retry và chi phí. Không dừng ở việc biết `ReplacingMergeTree` hay MV là gì.
