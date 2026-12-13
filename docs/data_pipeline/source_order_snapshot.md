---
title: "Source order và snapshot — LSN, command ID, version và hàng rào lịch sử"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022 và Debezium SQL Server function/direct; codec tham chiếu không thay adapter/config đã kiểm chứng"
source_count: 8
---

# Source order và snapshot — LSN, command ID, version và hàng rào lịch sử

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [source CDC](sqlserver_debezium.md), [contracts](pipeline_contracts.md).

Câu hỏi trọng tâm: **khi cùng entity có hai bản đến đích không theo thứ tự, dựa vào đâu biết bản nào hiệu lực?** Cần xác định thứ tự nguồn trước rồi mới chọn kiểu dữ liệu version. Chọn một UInt64 hoặc `now()` trước không tạo ra hợp đồng order.

## 1. Bốn lớp thông tin cần tách

| Thông tin | Ví dụ/công việc | Không thay được |
|---|---|---|
| Entity | Source/database/schema/table + PK được chuẩn hóa | Identity một lần thay đổi |
| Source history | Lịch sử hợp lệ sau bootstrap/restore được xác định | Một epoch lớn tùy ý gán cho mọi event |
| Position/order | Vị trí commit, thay đổi trong transaction và số thứ tự event | Timestamp nhận, batch index hoặc offset khác partition |
| Operation/payload | Create/update/delete và before/after | Chỉ một số version không nói được row đã xóa |

Order dùng để so trong **cùng phạm vi lịch sử nguồn đã xác nhận**. Restore SQL Server, đổi connector history hoặc phát lại qua pipeline mới cần xác minh còn cùng lịch sử; không so hai LSN tùy ý từ hai bản restore như một timeline liên tục.

## 2. LSN được biểu diễn ra sao?

Ví dụ dạng connector dùng là `00000027:00000758:0003`: ba phần hexadecimal có bề rộng 8, 8, 4 ký tự, tổng 20 hex digit = 10 byte = 80 bit. Lớp [Debezium Lsn](https://github.com/debezium/debezium/blob/main/debezium-connector-sqlserver/src/main/java/io/debezium/connector/sqlserver/Lsn.java) có biểu diễn/so sánh riêng; adapter phải theo đúng build đang chạy.

Trong mô hình với format cố định này, có thể parse thành số không dấu thay vì so chuỗi chưa chuẩn hóa. So chuỗi chỉ có nghĩa nếu cùng width/case/collation và quy tắc đã chứng minh; cắt mất phần đầu hoặc ép vào 64 bit có thể làm hai vị trí khác thành một.

```text
LSN = (phần_32_bit_đầu << 48)
    | (phần_32_bit_giữa << 16)
    | phần_16_bit_cuối
```

Đây là mô tả codec cho chuỗi trên, không biến LSN thành timestamp hoặc business sequence. Zero, null và thiếu position cần có chính sách riêng; không tự thay metadata thiếu bằng 0 để mọi record đều đi qua.

## 3. Function và direct không được dùng chung công thức thiếu trường

[Tài liệu Debezium SQL Server](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html) phân biệt `data.query.mode` và vị trí CDC; mode/build thực tế phải nằm trong manifest. Ví dụ nguồn hiện tại mô tả `direct` xét thêm `__$command_id`, trong khi ví dụ envelope cũ có thể chỉ hiện commit/change/serial.

Các profile tham chiếu trong bài:

```text
function: (commit_lsn, change_lsn, event_serial_no)
direct:   (commit_lsn, command_id, change_lsn, event_serial_no)
```

Trình tự command/change phải đối chiếu comparator của connector, không tự đặt theo tên field. Điểm đọc code: [TxLogPosition.compareTo](https://github.com/debezium/debezium/blob/main/debezium-connector-sqlserver/src/main/java/io/debezium/connector/sqlserver/TxLogPosition.java) và [SqlServerOffsetContext](https://github.com/debezium/debezium/blob/main/debezium-connector-sqlserver/src/main/java/io/debezium/connector/sqlserver/SqlServerOffsetContext.java). Các link `main` là điểm tìm symbol, chưa phải bằng chứng cho JAR người dùng.

`event_serial_no` phân biệt event dùng cùng vị trí theo profile. Nó không phải bộ đếm global dùng một mình. Update before/after trong CT và đổi PK cần được diễn giải theo connector; raw CDC row count không bằng số Debezium business envelopes.

Nếu output/converter/SMT không còn đủ metadata cho direct profile, codec phải từ chối hoặc adapter cần nguồn metadata đã kiểm chứng. Không mặc định command ID bằng 0 chỉ để tiếp tục ghi. Đổi mode giữa chừng là một thay đổi hợp đồng cần kế hoạch rebuild/bridge.

## 4. Codec tham chiếu có thể chứng minh điều gì?

[Mã codec và kiểm tra](labs/source_order.py) dùng profile rõ ràng và giữ scope `(history_id, query_mode)`. Quy tắc bit của **mô hình**:

| Profile | Các ô bit từ lớn tới nhỏ | Bề rộng |
|---|---|---|
| Function | commit 80, change 80, serial 64 | 224 bit |
| Direct | commit 80, command 32, change 80, serial 64 | 256 bit |

Serial được kiểm tra trong miền số nguyên không âm signed-64; command trong miền không âm signed-32 của profile. Cùng scope, ghép các ô có width cố định theo thứ tự từ lớn tới nhỏ giữ phép so lexicographic: field trước khác nhau quyết định trước mọi tổ hợp field sau. Giải mã bằng shift/mask khôi phục các field. Đây là chứng minh toán của codec, không chứng minh connector phát đủ dữ liệu hoặc engine/driver hỗ trợ version đó.

Một tuple lớn có thể vượt precision decimal của lớp trung gian. Đặc biệt không suy Flink SQL DECIMAL(38) chứa được mọi số 256 bit. Có thể cần byte/string canonical, BigInteger và adapter/UDF phù hợp; JDBC phải round-trip không mất số. Kiểm tra server/driver với [ClickHouse integer types](https://clickhouse.com/docs/sql-reference/data-types/int-uint) và [Flink data types](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/table/types/).

`UInt256` chỉ là ứng viên biểu diễn đủ bit; **chưa có phép thử** ReplacingMergeTree/JDBC trên manifest cụ thể trong batch này. Lựa chọn khác là lưu các thành phần chuẩn hóa rồi dùng `argMax(..., tuple(...))` ở query, có trade-off chi phí đọc. Không rút gọn bằng hash, timestamp hoặc modulo vì chúng không giữ thứ tự.

## 5. Snapshot không phải một streaming event thiếu LSN

Một snapshot row nói “giá trị được đọc theo giao thức snapshot”; metadata của nó có thể không đủ profile streaming. Codec tham chiếu cố ý không nhận `op=r` hoặc gán version ngầm cho snapshot. Cần chọn một giao thức bootstrap, rồi adapter mới được tạo order hợp lệ.

### Initial snapshot

Mô hình cần chứng minh là state cơ sở tại ranh giới được connector xác định, sau đó stream thay đổi đúng từ ranh giới thích hợp. Không thay bằng “SELECT toàn bảng xong, bắt đầu đọc Kafka từ latest”. Cách lock/isolation, schema snapshot và restart phụ thuộc mode/build; phải theo [connector snapshot](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html).

### Incremental snapshot và cửa sổ va chạm

Hình dung đọc chunk PK `[1..100]` trong lúc order 7 đổi. Đọc được bản 100 rồi nhận CDC bản 120 là một va chạm cần được giải quyết; không phát snapshot cũ muộn để nó thắng state mới. Debezium dùng giao thức chunk/window và xử lý collision theo cơ chế connector. Đây khác watermark event-time của Flink. Tham khảo [incremental snapshot](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html#sqlserver-incremental-snapshots).

```text
Mở window chunk → đọc/buffer snapshot rows
  ↕ thay đổi streaming cùng key cần được hòa theo giao thức
Đóng window → chỉ phát kết quả còn hợp lệ theo cơ chế snapshot
```

Sơ đồ là mô hình giải thích, không phải reimplementation. Tự phát snapshot từ job khác không được hưởng giao thức collision này chỉ vì cũng dùng key và một cột thời gian.

## 6. Epoch và hàng rào cutover

Epoch dùng để phân biệt một đợt build/history, không để làm bản cũ trở nên mới hơn. Cách có thể đối soát khi chưa có merge protocol đúng:

1. Tạo đích và job state riêng cho history/build mới; không sửa marker/version live.
2. Dùng snapshot/stream của connector theo giao thức đã chọn và lưu source fence/progress.
3. Bắt kịp, đối soát latest/delete/aggregate tại cut nhất quán; kiểm tra p95 ≤ 10 giây trên phần live.
4. Chuyển reader/writer theo kế hoạch, giữ đường quay lại và ranh giới ownership.

Đừng gán epoch mới lớn hơn cho một snapshot cũ rồi trộn vào cùng ReplacingMergeTree: row bị delete trong live có thể bị hồi sinh. Code tham chiếu cấm so position khác history/mode để buộc quyết định này xuất hiện rõ ràng.

## 7. Bài tập dự đoán và phản ví dụ

1. Hai event cùng commit LSN nhưng change LSN khác: dùng commit đơn lẻ mất gì?
2. Direct mode: command 2 có change LSN nhỏ hơn command 1 trong một ví dụ giả lập. Comparator ưu tiên field nào? Cần nguồn nào để quyết định?
3. Bác bỏ “serial số lớn hơn là mới hơn trên toàn database”.
4. Nếu chỉ parse và pack streaming metadata đúng, đã giải quyết snapshot/rebuild chưa?
5. Phương án A giữ full tuple, B cấp sequence trong Flink: B phải recover state và side effect thế nào để replay không được sequence mới sai?

??? note "Đối chiếu sau khi tự làm"

    Commit đơn lẻ không phân biệt mọi event trong transaction. Direct profile của bài đặt command trước change theo comparator được tham chiếu; phải xác minh lại đúng build, không lấy ví dụ giả làm log thực tế. Serial chỉ có nghĩa gắn vị trí/scope. Codec giữ thứ tự streaming trong một history/profile, không xử lý snapshot/collision/cutover. Sequence cấp tại Flink còn cần giao thức restore và sự ổn định khi output đã tới đích; counter không checkpoint hoặc cấp lại theo thời gian xử lý có thể làm stale event thắng. Viết lại hợp đồng rồi tự thêm ca đổi PK và replay.

## 8. Điều kiện áp dụng và bằng chứng còn thiếu

Codec có test ngoại tuyến; adapter raw envelope, connector build/query mode, field availability, snapshot protocol, JDBC round-trip và engine type support phải được kiểm tra riêng. [Lab tích hợp](validation_lab.md) ghi ca cần chạy. Bước tiếp: [Connect/Kafka internals](kafka_connect_internals.md).
