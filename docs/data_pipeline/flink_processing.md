---
title: "Flink internals cho CDC — changelog, state, checkpoint và thời gian"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Flink DataStream/Table API và Kafka/JDBC connectors; APIs/settings cần đối chiếu artifact build thực tế"
source_count: 12
---

# Flink internals cho CDC — changelog, state, checkpoint và thời gian

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Kafka](kafka_transport.md).

Flink cần nhớ điều gì giữa hai event? Ai sở hữu trạng thái đó sau rescale/restart? Đường học bắt đầu từ một update 100 → 120, không bắt đầu bằng danh sách settings checkpoint.

Bài này là bản đồ cơ chế; [runtime/recovery](flink_runtime_recovery.md) đi tiếp vào task/key groups, state transition, output group version, checkpoint cut và một source-code walkthrough JDBC có commit cố định.

## 1. Dataflow và nơi công việc thật xảy ra

```text
Kafka partitions → source readers → decode/normalize
  → keyBy(entity) / shuffle → stateful operators
  → repartition nếu cần → sink writer/buffer → JDBC/HTTP
```

Job là đồ thị operator với parallel subtasks; JobManager điều phối, TaskManagers chạy tasks. Operator chaining có thể nối bước trong cùng task, còn shuffle chuyển record qua network tới owner key. Slot là cơ chế quản lý tài nguyên, không suy ra mỗi slot luôn là một core/thread riêng. Nền: [Flink overview](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/overview/).

Tăng parallelism không tự chia được một hot entity thành nhiều owner mà vẫn giữ nguyên semantics state theo key. Nếu bottleneck là HTTP sink/ClickHouse, tăng source parallelism có thể chỉ tăng buffer và áp lực nền.

## 2. Changelog không phải append-only JSON

| Input/logic | Trạng thái cần phản ánh | Lỗi nếu chỉ thêm after image |
|---|---|---|
| Insert amount 100 | Tạo state/đóng góp 100 | Chưa thấy lỗi trên happy path |
| Update 100 → 120 | Thay state; tổng cũ phải được thay | Tổng thành 220 thay vì 120 |
| Đổi nhóm A → B | Thu hồi ở A, thêm ở B | A vẫn giữ đóng góp cũ |
| Delete | Hủy hiệu lực state/đóng góp | Row tiếp tục tồn tại |

Trong Table API/SQL, dynamic tables có thể phát insert/update-before/update-after/delete; sink cần hỗ trợ đúng changelog mode. [Dynamic tables](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/sql-table-concepts/dynamic_tables/) giải thích quan hệ bảng liên tục và changelog. Không bỏ `UPDATE_BEFORE`/`DELETE` chỉ để một append-only sink nhận được input.

Debezium format chuyển envelope thành changelog theo hợp đồng của format. Duplicate từ nguồn có thể làm stateful query sai; [Flink Debezium format](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/table/formats/debezium/) mô tả khả năng normalize/dedup với cấu hình và primary key phù hợp. `PRIMARY KEY ... NOT ENFORCED` là khai báo cho planner, không tự kiểm tra tính duy nhất dữ liệu nguồn.

Nếu dùng DataStream tự parse JSON, bạn chịu trách nhiệm normalize before/after/delete, version và state transition. `keyBy` một mình không cài hộ thuật toán latest/dedup.

## 3. Keyed state, thuật toán và invariant

Một mô hình latest-state tự viết có thể dùng state `latest[entity] = (source_order, payload, deleted)`:

```text
event mới hơn → cập nhật state và phát thay đổi theo hợp đồng
event cũ hơn → không được làm state lùi
cùng identity/order, cùng payload → replay, không nhân tác dụng
cùng identity/order, payload khác → xung đột, cần báo lỗi/đối soát
delete mới nhất → vẫn giữ mốc delete để chặn stale event
```

Đây là mô hình ứng dụng, không phải thuật toán mặc định của mọi Flink operator. Các invariant chỉ có ích khi source order được định nghĩa đúng, kể cả snapshot/rebuild. Khi cập nhật aggregate, phải dùng state cũ để tính retraction và state mới để tính đóng góp; nếu output là delta, cả duplicate output sau recovery cũng cần hợp đồng sink.

State backend quản lý biểu diễn state; checkpoint storage giữ artifact khôi phục. Chúng là hai trách nhiệm khác nhau. Heap và embedded database backend có đánh đổi truy cập/serialization, RAM/local disk/compaction và checkpoint; chọn theo state size/access pattern cùng phép đo. Tham khảo [working with state](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/state/) và [state backends](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/state_backends/).

### State TTL là quyết định tính đúng

Nếu xóa state chống trùng/delete sau 1 giờ nhưng cho phép replay event 2 ngày trước, event cũ có thể được coi là mới. TTL không phải retention lịch sử ở Kafka và không tự được điều khiển theo watermark. Cần ràng buộc TTL với replay horizon và semantics ứng dụng, hoặc giữ hàng rào version ở đích. Chọn TTL nhỏ để giảm RAM có thể làm mất khả năng xử lý update/late join đúng; ghi rủi ro này trong quyết định.

## 4. Checkpoint và barrier bằng một ví dụ hai input

Giả sử operator nhận kênh A và B. Với aligned checkpoint, khi barrier C tới A trước B, operator phải xử lý/đợi theo giao thức để không trộn phần trước/sau mốc của các input trong snapshot. Snapshot kết hợp state và source progress thành một điểm khôi phục nhất quán; coordinator chỉ hoàn tất checkpoint khi các thành phần cần thiết xác nhận theo giao thức.

```text
A: a1 a2 |barrier C| a3 ...
B: b1 b2 b3 ... |barrier C| b4 ...
             ↓ aligned cut + operator state
checkpoint C completed → mốc dùng để recover
```

Unaligned checkpoint đưa cả dữ liệu in-flight phù hợp vào snapshot để tránh chờ alignment theo cách thông thường; đổi lại tăng dữ liệu cần lưu/khôi phục và không làm một sink chậm trở nên nhanh. Chi tiết cấu hình/giới hạn: [checkpointing](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/checkpointing/). Không bật để chữa mọi timeout mà chưa tách alignment time, snapshot/upload time và sink flush time.

Checkpoint EXACTLY_ONCE nói về tác động lên managed state trong phạm vi giao thức, không nói mỗi event chỉ được chạy code một lần. HTTP side effect có thể đã xảy ra rồi bị phát lại. Điều kiện toàn luồng ở [fault tolerance](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/).

## 5. Ranh giới cuối: JDBC sink không nằm trong trí nhớ Flink

Timeline cần tự lần:

```text
checkpoint C đã hoàn tất
→ đọc event X → cập nhật operator state → JDBC gửi batch B
→ ClickHouse nhận/ghi B → ACK tới sink
→ job chết trước khi checkpoint C+1 hoàn tất
→ restore C, đọc lại X → có thể gửi B' lần nữa
```

Flink state quay lại C; ClickHouse không tự quay lại C. Sink phải có transaction phối hợp được hoặc output idempotent theo hợp đồng. [Flink JDBC](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/) phân biệt sink thường và exactly-once dựa trên XA. Không áp dụng ví dụ XA PostgreSQL/MySQL sang ClickHouse HTTP chỉ vì cùng giao diện JDBC. Bài [sink](clickhouse_sink.md) phân tích đường đang dùng.

Với sink/custom async writer, phải biết buffer/in-flight được flush, chờ ACK hoặc ghi vào recoverable state khi checkpoint như thế nào. Nếu checkpoint báo xong trong khi record chỉ nằm ở một buffer volatile không được recover, có cửa sổ mất dữ liệu. `flush on checkpoint` có thể là một điều kiện cần trong implementation cụ thể; nó không tự giải quyết cửa sổ ghi thành công rồi replay.

## 6. Event time và watermark

Source commit time, thời gian nghiệp vụ trong row, thời gian connector và processing time có nghĩa khác nhau. Window theo ngày thanh toán cần chọn đúng timestamp và timezone; update hôm nay có thể sửa doanh số tháng trước.

Watermark là tiến độ ước lượng của event time; nhiều input thường bị giới hạn bởi input chậm/idle theo cấu hình. Nó không phải commit barrier và không chứng minh mọi event cũ đã tới. Idleness có thể giúp tiến độ khi partition rảnh, nhưng khi partition quay lại với event cũ phải có late-event policy. Xem [time](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/) và [watermarks](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/event-time/generating_watermarks/).

Không dùng watermark để bỏ update/delete lịch sử khi mục tiêu là latest state đầy đủ, trừ khi nghiệp vụ chấp nhận cửa sổ sửa hữu hạn và có đối soát/backfill. Late policy có thể là cập nhật lại, side output/quarantine hoặc rebuild; mỗi cách có chi phí.

## 7. Stateful join và enrichment

| Kiểu công việc | Cần quyết định | Rủi ro |
|---|---|---|
| Regular streaming join | Giữ hai phía và xử lý update/retraction thế nào | State tăng nếu không có ranh giới; TTL có thể bỏ match cần thiết |
| Interval/window join | Khoảng thời gian và late policy | Match ngoài khoảng bị loại theo thiết kế |
| Temporal/versioned join | Enrich theo version tại thời gian nào | Cần history/key/time phù hợp; không giống luôn lấy dimension mới nhất |
| Lookup JDBC/HTTP | Tra dimension lúc xử lý | Replay có thể lấy giá trị khác; cache và external failure ảnh hưởng determinism |

[Flink joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/joins/) nêu điều kiện từng loại. Ví dụ tên khách hàng đổi sau khi thanh toán: báo cáo muốn tên tại giao dịch hay tên hiện tại? Trả lời nghiệp vụ trước khi chọn join. Checkpoint không làm external lookup tùy thời điểm trở nên deterministic.

## 8. Backpressure, rescale và upgrade

Sink bị chậm → buffer/network chật → operator trước bị chặn → source đọc chậm → Kafka lag/retention risk tăng. Chọn tín hiệu theo từng subtask để thấy hot key; nhìn CPU trung bình cả job có thể che một owner đang nghẽn.

Rescale phải giữ mapping/key groups/state compatible; stable operator UIDs, max parallelism và serializer/schema là một phần của kế hoạch. [Savepoints](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/savepoints/) phục vụ thao tác có điều kiện; không mặc định savepoint khôi phục được sau mọi sửa code/state, và không sao lưu ClickHouse. Chạy restore test cùng artifact/JAR manifest trước cutover.

## 9. Tự giảng và chẩn đoán

Checkpoint timeout nhưng CPU trung bình thấp. Đặt ba giả thuyết: alignment do một input chậm, upload state chậm, JDBC flush/ACK chậm. Mỗi giả thuyết cần tín hiệu nào? Sau đó bác bỏ “bật exactly-once checkpoint là tổng ClickHouse không thể trùng”.

??? note "Đối chiếu sau khi tự làm"

    So start delay/alignment, snapshot/upload, checkpoint failures và per-subtask busy/backpressured time với sink batch latency/in-flight. State snapshot nhanh không chứng minh JDBC ACK nhanh; unaligned không loại bỏ giới hạn sink. Flink có thể replay khi restore trong khi side effect đích còn giữ. Viết hai kế hoạch thử khác nhau và nêu điều kiện dừng nếu freshness hoặc tính đúng xấu đi.

Bước tiếp: [JDBC/HTTP và ClickHouse](clickhouse_sink.md).
