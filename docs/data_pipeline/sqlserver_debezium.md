---
title: "SQL Server 2022 CDC và Debezium — từ commit tới change event"
topic: data_pipeline
level: intermediate
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022; Debezium SQL Server connector, phải đối chiếu build/mode thực tế"
source_count: 7
---

# SQL Server 2022 CDC và Debezium — từ commit tới change event

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [contracts](pipeline_contracts.md).

Một row đã đổi ở SQL Server chưa chắc đã xuất hiện trong Kafka. Cần lần hai hoạt động khác nhau: SQL Server capture thay đổi vào **change table**, rồi Debezium đọc/phát event. Lỗi ở một hoạt động tạo dấu hiệu và cách phục hồi khác lỗi ở hoạt động còn lại.

## 1. Tách transaction log, capture và cleanup

```text
OLTP transaction → commit/log
                      ↓ capture bất đồng bộ
                CDC change tables
                      ↓ Debezium đọc phạm vi LSN
                event + source metadata

Cleanup thu hồi lịch sử change tables theo retention
```

Capture instance mô tả đối tượng/cột đang theo dõi; change table chứa dữ liệu và metadata thao tác. SQL Server 2022 CDC có capture/cleanup jobs theo mô hình SQL Server Agent, với lưu ý khi kết hợp replication. Xem [Microsoft CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16) và [quản trị CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/administer-and-monitor-change-data-capture-sql-server?view=sql-server-ver16).

Hệ quả để chẩn đoán: capture dừng có thể làm log không được giải phóng như mong đợi; Debezium dừng sau capture lại chủ yếu đe dọa cửa sổ lịch sử CT nó chưa đọc. Hai vấn đề có thể cùng tồn tại. Không kết luận mọi log growth đều do CDC; còn transaction dài, backup và nguyên nhân reuse khác.

## 2. Snapshot là cầu nối, không phải quét bảng tùy ý rồi đọc tiếp

### Từ OLTP log tới CDC: đi sâu vào trạng thái

SQL Server sửa data page trong bộ nhớ và ghi log theo cơ chế write-ahead; với chế độ commit bền đầy đủ, log durability và data-page flush là các mốc khác nhau. Checkpoint SQL Server hỗ trợ công việc lưu/khôi phục database, không phải Flink checkpoint. Phải kiểm tra durability configuration thực tế trước khi diễn giải COMMIT ACK. Nguồn: [transaction log architecture](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-log-architecture-and-management-guide?view=sql-server-ver16).

CDC capture đọc/diễn giải log, đưa thay đổi vào CT cùng metadata position/operation; cleanup lại thu hồi CT theo retention. Bản ghi log vật lý không ánh xạ đơn giản một-một sang một business event. Update có thể cần before/after trong CDC để connector tạo một envelope; net changes lại gộp theo nghĩa khác.

| State/vòng đời | Ai tiến mốc | Mục đích | Hệ quả nếu nhầm |
|---|---|---|---|
| Transaction log/recovery | SQL Server | Commit/recovery và các consumer liên quan | Tưởng data page đã flush là điều kiện duy nhất của COMMIT |
| Capture tiến tới LSN | CDC capture | Đưa thay đổi đã xử lý vào CT | Kafka chưa có event chưa nói capture hay Debezium lỗi |
| CT retained low/high range | Cleanup/capture | Phạm vi history có thể đọc | Resume ngoài range không được vá bằng tăng timeout |
| Connector offset/history | Debezium/deployment | Tiếp tục đọc/diễn giải đúng | Xóa offset riêng có thể tạo snapshot/replay không nhất quán |

Capture lag và retention headroom là hai đại lượng khác nhau. Giảm capture polling có thể giảm một phần chờ nhưng tăng công việc trên nguồn; không sửa được reader bị chặn hoặc downstream semantics sai. Xem [capture/cleanup mechanics](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/administer-and-monitor-change-data-capture-sql-server?view=sql-server-ver16).

### Isolation khi snapshot có ý nghĩa gì?

Snapshot phải có giao thức về dữ liệu/schema mà nó đọc trong lúc transaction khác chạy. Isolation/locking mode có thể đổi phạm vi nhất quán, blocking và tải/versioning ở nguồn; không chọn “ít lock nhất” rồi mặc định cùng guarantee. Chốt mode/build và thử concurrent update/delete, DDL, restart snapshot trên lab. Phần chunk/window/collision và các profile source order được giải thích tại [source order/snapshot](source_order_snapshot.md).

Nếu chỉ quét bảng lúc 10:00 rồi bắt stream lúc 10:05, update trong khoảng giữa có thể bị thiếu hoặc trùng. Giao thức snapshot cần nối dữ liệu cơ sở với vị trí stream và schema phù hợp. Initial/incremental snapshot có cách xử lý đồng thời khác nhau; `r` là read event của snapshot, không phải một business insert mới.

[Debezium SQL Server connector](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html) mô tả snapshot/stream, metadata và schema changes. Không tự phát snapshot bằng script SELECT riêng rồi gắn timestamp nhận tại sink làm latest version. Trước khi backfill vào bảng live, phải giải quyết trường hợp row snapshot cũ đến sau update/delete mới. Cách dễ đối soát hơn khi chưa có giao thức hòa đúng là xây bảng mới trong một epoch riêng, nối snapshot/stream theo connector rồi cutover có kiểm chứng.

## 3. Đọc envelope theo trách nhiệm

CDC all-changes và net-changes trả lời hai câu hỏi khác nhau: một bên theo các thay đổi, một bên gộp trạng thái ròng trong khoảng. Không dùng net-changes làm nguồn lịch sử đầy đủ cho audit/aggregate theo từng sự kiện. Before/after của SQL Server CDC cũng không tương ứng hai business events độc lập; Debezium biểu diễn update theo envelope của connector. Xem [bài data movement](../sqlserver/integration/data_movement.md) để đối chiếu hàm đọc CDC.

Event được giản lược để minh họa, không đại diện schema JSON cố định của mọi converter:

```json
{
  "op": "u",
  "before": {"OrderID": 7, "Amount": "100.00"},
  "after": {"OrderID": 7, "Amount": "120.00"},
  "source": {
    "db": "Sales", "schema": "dbo", "table": "Orders",
    "commit_lsn": "...", "change_lsn": "...", "event_serial_no": "...",
    "snapshot": false
  }
}
```

| Thành phần | Cần giữ để làm gì | Điều cần thử |
|---|---|---|
| Kafka key | Entity identity và routing | PK/composite key, đổi khóa, bảng không có PK |
| `op` | Phân biệt create/update/delete/read | Không đổi delete thành insert payload rỗng |
| before/after | Dựng state mới hoặc thu hồi đóng góp cũ | Converter/SMT có giữ đủ field cần không? |
| Source metadata | Order, trace/replay và nguồn schema | Phân biệt null khi snapshot với metadata streaming |
| Envelope/source timestamp | Tách thời gian nguồn và thời gian connector | Đồng hồ lệch; không dùng timestamp tới đích làm source order |

Một thay đổi nguồn có thể được phát lại ở Kafka offset khác. Giao thức identity/order phải đọc đúng metadata connector của release và xét nhiều event trong cùng transaction/LSN; một trường `ts_ms` hoặc commit LSN đơn lẻ chưa mặc nhiên duy nhất. Không hash metadata rồi coi giá trị hash giữ thứ tự. Đặc biệt phải kiểm kê `data.query.mode`: profile `direct` có thể cần command ID ngoài commit/change/serial. [Bài source order](source_order_snapshot.md) có giải thích comparator, codec tham chiếu và giới hạn snapshot/history; không bỏ qua trường cần thiết vì envelope mẫu cũ không hiển thị nó.

## 4. Delete, tombstone và đổi khóa

Delete envelope mang semantics thay đổi row; Kafka tombstone value null phục vụ semantics key/compaction. Chúng không thay cho nhau. Flink phải có nhánh xử lý envelope delete; nếu SMT unwrap bỏ envelope hoặc bỏ delete/tombstone thì format downstream phải tương ứng, không tiếp tục dùng parser Debezium như chưa biến đổi.

Đổi primary key cần được kiểm chứng trên connector: trace key cũ/key mới, delete/create và metadata liên quan nếu có; downstream phải xóa hiệu lực key cũ và tạo key mới. Không coi đổi tenant/nhóm là tự động an toàn cho partition/sorting key của ClickHouse. Thử chuỗi update key → delete → replay trước khi chốt schema.

## 5. Source offset và schema history là hai trạng thái phải phục hồi

Trong triển khai Connect, worker quản lý internal topics; Debezium còn cần schema history phù hợp với offset để diễn giải dữ liệu lịch sử. Schema history không phải Schema Registry. Tham khảo [Debezium state storage](https://debezium.io/documentation/reference/stable/configuration/storage.html) và [Kafka Connect](../kafka/streams/connect.md).

Không lấy một runbook PostgreSQL về replication slot/WAL áp thẳng cho SQL Server. Với SQL Server, phải kiểm tra change-table LSN range, capture instances và schema history. Tăng `tasks.max` không tự phân chia được một source stream theo mọi kiểu connector; chỉ scale theo khả năng được connector hỗ trợ và kết quả đo.

## 6. Mất lịch sử và schema evolution

| Tình huống | Vì sao đáng chú ý | Quyết định cần bằng chứng |
|---|---|---|
| Debezium offline vượt CT retention | Vị trí cần resume có thể đã bị cleanup | Kiểm tra min/max LSN và saved source offset; xác định re-snapshot/rebuild thay vì nhảy offset |
| Thêm/đổi cột nguồn | Capture schema, envelope và downstream mapping có thể lệch | Quy trình capture-instance/schema-history và expand/contract xuyên pipeline |
| Đổi decimal/time type | Đọc được JSON chưa chắc giá trị còn chính xác | Test scale, overflow, timezone và null xuyên converter/Flink/JDBC/ClickHouse |
| AG failover hoặc restore DB | Khả năng truy cập CDC và lịch sử nguồn có thể đổi | Theo build/deployment được hỗ trợ; không coi endpoint mới chứng minh lineage cũ còn đúng |

Lịch sử bị cleanup không thể tạo lại đầy đủ mọi business event chỉ bằng snapshot hiện tại. Snapshot có thể dựng latest state, nhưng không phục hồi audit hoặc các fact đã biến mất khỏi bảng nguồn. Nêu rõ loại sản phẩm dữ liệu đang khôi phục.

## 7. Quan sát nguồn trước khi tuning

Các truy vấn sau chỉ đọc metadata; chạy trong database nguồn thích hợp, cần quyền tương ứng. Capture instance phải lấy từ cấu hình thực tế.

```sql
SELECT name, is_cdc_enabled, log_reuse_wait_desc
FROM sys.databases
WHERE database_id = DB_ID();

SELECT capture_instance, start_lsn, source_object_id
FROM cdc.change_tables;

SELECT sys.fn_cdc_get_max_lsn() AS captured_max_lsn;
-- Thay tên instance theo hệ thống:
SELECT sys.fn_cdc_get_min_lsn(N'dbo_Orders') AS retained_min_lsn;

EXEC sys.sp_cdc_help_jobs;
```

Đối chiếu saved source offset bằng định dạng/semantics được connector hỗ trợ; không so chuỗi LSN chưa chuẩn hóa rồi kết luận có gap. Chưa bật CDC/không đủ quyền cũng là lý do query không chạy, không phải bằng chứng CDC rỗng. Chỉ đổi `maxtrans/maxscans/pollinginterval` sau khi biết capture là bottleneck và còn tài nguyên nguồn; [job parameters](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sys-sp-cdc-change-job-transact-sql?view=sql-server-ver16) không phải các núm tăng throughput miễn phí.

## 8. Tự giảng và lựa chọn

Kafka không có event mới nhưng OLTP vẫn update. Hãy đặt hai giả thuyết: capture chưa tiến và Debezium chưa publish. Nêu dữ liệu phân biệt, rồi dự đoán rủi ro nếu chỉ tăng CT retention. Nếu saved offset đã cũ hơn lịch sử CT còn giữ, bạn có thể cam kết phục hồi audit bằng snapshot không?

??? note "Đối chiếu sau khi tự làm"

    So source commits/capture progress với connector source position, task lỗi và Kafka output. Retention thêm thời gian để đọc CT còn tồn tại, không sửa capture dừng và không khôi phục lịch sử đã bị dọn. Snapshot hiện tại có thể hỗ trợ rebuild latest nhưng không tái tạo mọi thay đổi quá khứ. Viết kế hoạch phục hồi theo mục tiêu dữ liệu, giữ bằng chứng gap và chọn đối soát/cutover thay vì chỉ reset offset.

Bước tiếp: [Kafka transport](kafka_transport.md).
