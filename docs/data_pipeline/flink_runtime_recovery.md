---
title: "Flink runtime và recovery — task, key groups, changelog và checkpoint cut"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Flink runtime khái niệm; code JDBC legacy được đọc tại commit cố định, chưa xác nhận sink JAR người dùng"
source_count: 12
---

# Flink runtime và recovery — task, key groups, changelog và checkpoint cut

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Flink processing](flink_processing.md).

Bài này đi sâu hơn các tên operator: record chạy ở đâu, state thuộc ai, khi checkpoint cắt lịch sử ở đâu và external write nào còn nằm ngoài điểm cắt đó.

## 1. Từ logical graph tới công việc trên máy

Logical transformations được lập thành đồ thị thực thi với parallel subtasks. Một task có thể chứa operator chain; shuffle tạo kết nối dữ liệu giữa các owner khác. TaskManager chạy tasks và dùng memory/network resources; JobManager quản lý execution/recovery. Nguồn: [Flink architecture](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/flink-architecture/).

```text
Source subtask 0 ─┐          ┌─ key owner 0 ─┐
                 ├─ shuffle ┤               ├─ sink writers
Source subtask 1 ─┘          └─ key owner 1 ─┘
```

Đường chain có thể tránh một số serialization/network giữa các bước, đổi lại tài nguyên và scheduling phụ thuộc cùng task. Tách operator không tự miễn chi phí: thêm biên dữ liệu/shuffle có thể tăng network/serialization và thay failure behavior. Kiểm tra graph runtime trước khi chọn parallelism.

## 2. Task lifecycle, thread và công việc bị chặn

Task có chu kỳ khởi tạo → xử lý → hoàn tất/hủy/lỗi với cleanup; operator có state lifecycle riêng. Cơ chế mailbox của runtime phối hợp xử lý input và các công việc điều khiển theo implementation, không có nghĩa mọi call I/O blocking đều trở thành async. [Task lifecycle](https://nightlies.apache.org/flink/flink-docs-stable/docs/internals/task_lifecycle/) là điểm đọc trước source code.

Nếu đường `invoke/processElement` gọi JDBC blocking, cùng đường thực thi có thể phải chờ request/flush. Số slot trống không chữa được một hot subtask đang chờ. Muốn async phải quản lý capacity, thứ tự completion, lỗi, in-flight checkpoint/replay và semantics output; thêm thread mà không có giao thức có thể chuyển từ chậm sang sai.

## 3. Key group là cầu nối giữa key và rescale

Keyed state gắn với key và được phân bố qua key groups tới subtasks. Khi đổi parallelism trong phạm vi hỗ trợ, state phải được tái gán owner đúng; không phải mỗi task tự có bản sao mọi key. [Stateful processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/) giải thích keyed/operator state và rescaling.

Hệ quả suy luận: cùng một key nóng vẫn cần owner xử lý logic đó; thêm subtasks không tự chia nó. Muốn chia aggregate phải chứng minh phép combine có tính chất phù hợp và xử lý update/retraction đúng. UIDs, max parallelism và serializer compatibility phải được kiểm tra trong kế hoạch savepoint/upgrade.

## 4. Lần changelog và state bằng tay

Giả sử input được normalize đúng source version; operator duy trì latest state và tổng current amount theo nhóm:

| Input | State order 7 trước → sau | Đóng góp cần thay |
|---|---|---|
| Create A=100 | Không có → A=100 | +100 ở A |
| Update A=120 | A=100 → A=120 | −100 ở A, +120 ở A |
| Update B=150 | A=120 → B=150 | −120 ở A, +150 ở B |
| Delete | B=150 → marker version mới | −150 ở B |
| Replay update cũ | Marker mới → giữ marker | Không thay tổng |

Thuật toán khái niệm:

```text
đọc current theo entity
kiểm tra history/order/duplicate/conflict
nếu event có hiệu lực mới:
    thu hồi đóng góp current sống (nếu có)
    đặt state mới hoặc delete fence
    thêm đóng góp state mới sống (nếu có)
    phát output theo hợp đồng snapshot hay delta đã chọn
```

Với Table/SQL, planner/operator changelog thực hiện công việc theo mode được hỗ trợ; với DataStream tự viết, ứng dụng chịu trách nhiệm. Không áp thuật toán này cho business fact append-only rồi xóa nhầm lịch sử. [Dynamic tables](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/sql-table-concepts/dynamic_tables/) giúp giải thích UPDATE_BEFORE/AFTER và sink requirements.

## 5. Output version không luôn là source version lớn nhất

Giả sử group A chứa order 7 và 8. Snapshot tổng đầu ra thay đổi khi bất kỳ member nào đổi. Nếu version output chỉ lấy source version của **order vừa cập nhật**, version local của order 8 có thể nhỏ hơn order 7 dù group total mới hơn. Group snapshot có thể bị đích coi là cũ và bỏ.

Muốn ghi versioned group snapshots, cần hợp đồng order của output group, recover determinism và publication tương ứng. Muốn phát delta, cần bảo vệ identity/order/exactness của từng delta ở sink. Checkpoint managed state không tự giải cả hai lựa chọn khi JDBC side effects có thể replay. Đây là quyết định thiết kế, không có một `MAX(version)` áp dụng cho mọi aggregate.

## 6. Checkpoint là một điểm cắt phân tán

Checkpoint thu source progress và state sao cho khi replay từ điểm cắt, managed state có thể được dựng lại theo giao thức. Nó không chụp cả SQL Server/Kafka/ClickHouse thành một transaction chung. Nguồn: [checkpoint concepts](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/checkpoints/).

Lần ví dụ hai input trước/sau barrier C:

```text
A: a1 a2 |C| a3
B: b1 ... b2 |C| b3
Operator state ở cut C phải phản ánh phần input thuộc trước C
```

Trong aligned protocol, chờ input/barrier còn thiếu có thể tạo alignment delay; phần sau barrier ở kênh đã tới không được trộn tùy ý vào state của cut. Unaligned protocol có thể snapshot cả channel state phù hợp thay vì chờ theo cách đó. Xem [checkpointing](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/checkpointing/).

Phân biệt synchronous work để tạo snapshot với asynchronous upload/persist và checkpoint completion. State local đúng chưa đủ nếu artifact khôi phục không bền; artifact đã lên storage của một task chưa đủ nếu checkpoint toàn job chưa complete.

## 7. Ba timeline phục hồi có kết quả khác nhau

| Timeline | Khi restore completed checkpoint C | Điều cần bảo vệ |
|---|---|---|
| X chưa gửi, in-flight được recover/replay đúng | X được xử lý/ghi lại | Không mất do buffer ngoài giao thức |
| X đã ghi đích, C+1 chưa complete | X có thể được ghi lại | Output idempotency/transaction theo phạm vi đích |
| C+1 complete nhưng X chỉ nằm ở volatile buffer không recover | Source có thể không đọc X lại | Lỗi thiết kế có thể mất output |

Không phải “retry nhiều hơn” giải cả ba. Bài [sink JDBC](clickhouse_sink.md) và [storage/protocol](sink_protocol_storage.md) phân biệt các hợp đồng.

## 8. Đọc source code một đường JDBC thật

Để có một ví dụ kiểm chứng được, đọc **legacy implementation tại commit** `8e0496a5a9727087b38c2fc412a397a232ee0f5f`, không coi đó là JAR hiện tại của người dùng:

1. [GenericJdbcSinkFunction](https://apache.googlesource.com/flink-connector-jdbc/+/8e0496a5a9727087b38c2fc412a397a232ee0f5f/flink-connector-jdbc/src/main/java/org/apache/flink/connector/jdbc/internal/GenericJdbcSinkFunction.java): theo `invoke` tới write và `snapshotState` tới flush.
2. [JdbcOutputFormat](https://apache.googlesource.com/flink-connector-jdbc/+/8e0496a5a9727087b38c2fc412a397a232ee0f5f/flink-connector-jdbc/src/main/java/org/apache/flink/connector/jdbc/internal/JdbcOutputFormat.java): theo buffer count, interval flush, lỗi nền và đường retry/executeBatch.

Trong ví dụ đó, flush tại snapshot giúp giải thích vì sao checkpoint có thể chờ JDBC. Nó không làm flush và coordinator completion thành một transaction với database ngoài. Suy luận từ hai mốc: sau khi flush đã gây side effect nhưng trước global completion, crash vẫn có thể dẫn tới replay. Khả năng XA là một API/giao thức riêng trong [Flink JDBC docs](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/).

Nhiệm vụ đọc code: ghi commit, chuỗi symbol, vị trí clear buffer, vị trí exception được propagate và dữ liệu có thể replay. Sau đó tìm lớp tương ứng trong **artifact thực tế**, so điểm khác và thiết kế E04/E06 trong [fault matrix](validation_lab.md). Chưa có artifact đó nên chưa thể kết luận ví dụ legacy mô tả mọi behavior hiện hành.

## 9. State size, TTL và checkpoint cost

Ước lượng đầu: số key × bytes state/key + indexes/serialization/backend overhead; với join, còn history/timers/buffer. Cardinality tăng có thể làm state lớn dù throughput không đổi. Incremental snapshot không có nghĩa mọi checkpoint hoặc restore đều miễn phí; data churn, compaction và storage băng thông có thể chi phối. Xem [large state tuning](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/large_state_tuning/).

TTL là thay đổi miền dữ liệu mà operator còn nhớ. Nếu quên state của một entity còn sống, update có thể mất before contribution. Nếu quên delete fence rồi replay cũ, row có thể sống lại. Nếu quên dimension history, temporal join có thể không còn đáp án đúng. Trước khi giảm TTL để qua checkpoint, nêu recovery/late-data horizon và nguồn có thể rebuild.

## 10. Event-time join và tính xác định khi replay

“Order thuộc nhóm nào?” có thể là nhóm lúc giao dịch hoặc nhóm hiện tại. Temporal/history-based join cần version/time đủ cho ý nghĩa thứ nhất. Lookup vào external dimension hiện tại có thể cho kết quả khác khi replay cùng event ngày hôm sau.

Ví dụ: order lúc 10:00 thuộc nhóm A; dimension đổi 10:05 sang B; job replay lúc 10:10. Nếu lookup lấy B nhưng báo cáo yêu cầu lịch sử A, checkpoint đúng cũng không sửa được sai semantics. Chọn giữ history, versioned input, snapshot enrichment hoặc chấp nhận current-view với hợp đồng rõ. [Flink joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/joins/) nêu điều kiện các kiểu join.

## 11. Chẩn đoán bằng bằng chứng

| Tín hiệu | Giả thuyết có thể đúng | Phép phân biệt |
|---|---|---|
| Một subtask busy cao, phần còn lại idle | Hot key/partition, không phải thiếu toàn bộ CPU | Key/partition distribution, graph và per-subtask rates |
| Alignment cao, upload thấp | Input chậm/backpressure | Channel/subtask progress và sink latency |
| State upload cao | State lớn/churn hoặc storage chậm | Checkpoint bytes/duration, backend/storage metrics |
| JDBC flush tăng, upstream backpressured | Sink/server/network giới hạn | Batch age/ACK, driver errors, ClickHouse/proxy metrics |

[Backpressure monitoring](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/monitoring/back_pressure/) là nguồn đọc metric. Cùng một triệu chứng timeout có thể có nhiều nguyên nhân; đổi mỗi giả thuyết một biến và bảo vệ correctness/SLO.

## 12. Feynman và bài chuyển giao

Đóng bài, vẽ checkpoint C và một JDBC write nằm sau C. Dự đoán sau crash: state, Kafka read position, physical rows, latest total và MV total có giống nhau không? Bác bỏ “managed state exactly-once nghĩa là mỗi lần gọi external HTTP chỉ chạy một lần”. Sau đó tự chọn giữa output group snapshot và delta khi có replay/đổi nhóm; nêu bằng chứng cần bổ sung.

??? note "Đối chiếu sau khi tự làm"

    Managed state có thể trở lại cut C và replay, trong khi external write còn tồn tại. Physical rows có thể tăng; latest đúng phụ thuộc identity/order/query; MV/delta append-only có thể nhân đóng góp. Snapshot output cần version/order ở phạm vi group; delta cần identity/exactness của từng tác động. Hai cách chuyển chi phí và rủi ro khác nhau. Viết lại quyết định rồi thử trường hợp dimension đổi giữa hai lần replay.

Bước tiếp: [sink protocol/storage](sink_protocol_storage.md).
