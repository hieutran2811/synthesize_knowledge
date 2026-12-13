---
title: "Schema và state evolution — giữ nghĩa dữ liệu khi kiểu, khóa và job thay đổi"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022, Debezium converter/CDC schema, Flink state, JDBC/ClickHouse; mapping phải kiểm tra theo artifact thực tế"
source_count: 6
---

# Schema và state evolution — giữ nghĩa dữ liệu khi kiểu, khóa và job thay đổi

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [contracts](pipeline_contracts.md), [source order](source_order_snapshot.md), [Flink runtime](flink_runtime_recovery.md).

“Parse được” chưa có nghĩa giữ đúng dữ liệu. Một decimal bị chuyển qua float, datetime mất timezone hoặc key được serialize khác có thể đi hết pipeline không báo lỗi nhưng làm sai tiền, order hoặc tenant. Cần kiểm tra cả giá trị, identity, state và lịch sử replay.

## 1. Sáu schema đang tham gia

```text
SQL table + CDC capture schema
  → Debezium logical types/envelope
  → converter/schema registry wire representation
  → Flink logical type + serializer/state schema
  → JDBC parameter binding
  → ClickHouse columns/engine/query semantics
```

Schema history của connector phục vụ diễn giải nguồn theo lịch sử; Schema Registry quản lý schema/compatibility của dữ liệu transport; state serializer quyết định restore Flink; target DDL quyết định lưu/đọc đích. Một cái pass không thay kiểm tra các cái còn lại.

## 2. Mapping theo nghĩa trước rồi mới chọn type

| Nhóm dữ liệu | Hợp đồng cần chốt | Ca biên phải có |
|---|---|---|
| Số nguyên/ID | Signedness, width, domain và identity | 0, âm nếu hợp lệ, max/min, ID lớn hơn exact range của float |
| Decimal/money | Precision/scale/rounding và đơn vị tiền | Null, âm, scale tối đa, overflow, giá trị rất nhỏ/lớn |
| datetime2 | Timezone được ứng dụng quy ước, precision và range | Fractional seconds, nửa đêm/ngày đổi, thời gian không có timezone |
| datetimeoffset | Instant và offset có cần giữ riêng không | Hai offset cùng instant, DST nếu có vùng thời gian |
| String/Unicode | Encoding, normalization/collation và so sánh key | Tiếng Việt, emoji, rỗng/null, trailing spaces, case |
| UUID/binary | Text/binary representation và byte order thống nhất | Round-trip key, composite key serialization |
| rowversion | Binary token đúng phạm vi database, không phải đồng hồ | Delete, restore, multiple updates/transactions |
| Source position | Bề rộng và comparator theo query mode/history | Missing/null, overflow, command ID, serial, replay |

Không dùng một mapping table chung cho mọi converter/driver. Ghi actual schema + wire bytes hoặc canonical decode cho golden records.

## 3. Decimal: mất chính xác có thể xảy ra trước JDBC

SQL Server `decimal(p,s)` có precision/scale; nó khác float. Nếu converter hoặc code trung gian parse tiền qua double, binding BigDecimal ở cuối không khôi phục được số đã làm tròn. [SQL Server decimal](https://learn.microsoft.com/en-us/sql/t-sql/data-types/decimal-and-numeric-transact-sql?view=sql-server-ver16) là nguồn định nghĩa.

Ví dụ nguyên lý: số nguyên lớn hơn miền biểu diễn chính xác của floating point có thể bị đổi ngay khi decode, rồi mọi checksum/aggregate sau đó cùng mang lỗi. Test cả before/after, aggregation và correction; quy định currency/unit, rounding mode và xử lý overflow. Với change scale, một giá trị đọc được ở schema mới vẫn có thể sai nghĩa lịch sử cũ.

## 4. Thời gian và source order không hoán đổi

`datetime2` không chứa timezone; phải giữ quy ước của nguồn trước khi chuyển sang UTC. Source commit timestamp, business timestamp trong row và processing time khác nhau. [SQL Server datetime2](https://learn.microsoft.com/en-us/sql/t-sql/data-types/datetime2-transact-sql?view=sql-server-ver16) mô tả kiểu; không tự gắn UTC vào một local time chưa biết quy ước.

Với SLO p95 ≤ 10 giây, đo commit → query-visible theo [hợp đồng đo](operations_recovery.md), không đo business timestamp vốn có thể bị người dùng sửa hồi tố. Với window analytics, chọn business/event time theo nghiệp vụ và late policy. Với latest selection, giữ source order đủ mạnh thay vì chọn timestamp nhận lớn nhất.

[SQL Server rowversion](https://learn.microsoft.com/en-us/sql/t-sql/data-types/rowversion-transact-sql?view=sql-server-ver16) là token nhị phân, không lưu ngày/giờ. Nó không tự giải commit order toàn pipeline, snapshot/delete hoặc lịch sử sau restore. Cần hợp đồng cụ thể nếu định dùng nó ngoài mục đích concurrency/version stamping của ứng dụng.

## 5. Null, missing và default

Ba trạng thái có thể khác nhau: field thực sự null, field không có vì schema cũ, field bị SMT/filter bỏ. Default của target có thể che việc adapter quên bind cột; row vẫn insert nhưng giá trị sai.

Khi thêm cột, xác định cách đọc record cũ, snapshot cũ, state cũ và các version delete. Với latest snapshot, placeholder trên delete marker không được trở thành business value của row sống. Với aggregate, null có được bỏ qua, tính 0 hay báo lỗi phải là quyết định nghiệp vụ, không do vô tình dùng default.

## 6. Thay đổi key là thay đổi giao thức

Ví dụ entity key cũ là `(table, id)`, key mới thêm tenant. Nếu tenant có thể đổi, bạn có thể tạo entity khác, khiến state cũ/partition cũ/ClickHouse sort key cũ vẫn tồn tại. Cùng lúc key bytes của Kafka thay đổi có thể đổi routing/compaction.

Migration cần quyết định: stable business entity ID có thay đổi không; key cũ có delete/tombstone đúng không; state ownership có được migrate không; output latest có hủy key cũ không. Một ALTER cột không giải các phần này. Thử create → key change → delete → stale replay trên cả trước/sau cutover.

## 7. Source DDL và capture schema

SQL table đổi không đồng nghĩa mọi capture instance đang theo dõi tự có schema mới phù hợp. Debezium cần diễn giải event cũ/mới theo schema history và mode hỗ trợ. Quy trình transition capture instances/schema changes phải theo [SQL Server connector](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html), gồm giới hạn khi snapshot đang chạy.

Đừng xóa history/offset để “nhận schema mới” nếu chưa có protocol rebuild. Cần giữ schema đủ cho lịch sử còn được replay; snapshot chỉ schema không tự tạo lại business events đã bị cleanup.

## 8. Flink state schema và job upgrade

Restore cần state có thể ánh xạ lại vào operator/serializer tương thích. Đổi class/field type, state descriptor, UIDs, max parallelism hoặc planner-generated topology có thể ảnh hưởng khả năng restore. [State schema evolution](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/serialization/schema_evolution/) và [savepoints](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/savepoints/) mô tả các điều kiện.

State backend lưu gì khác với savepoint artifact tồn tại ở đâu. Có file savepoint chưa chứng minh binary mới đọc được, cũng chưa chứng minh source history còn đủ hoặc sink state đồng bộ. Khôi phục thử với artifact cụ thể và so semantics, không chỉ chờ job RUNNING.

## 9. Quy trình expand/contract có thể kiểm chứng

| Bước | Công việc | Điều kiện qua bước |
|---|---|---|
| Inventory | Capture schema, envelope/wire, state, JAR/driver, DDL, query consumers | Có manifest và golden records |
| Expand | Tạo khả năng đọc/lưu cả schema cần hỗ trợ | Old/new payload và replay qua adapter đúng |
| State/target prepare | Migrate state hoặc dựng job/table mới theo kế hoạch | Restore/backfill thử và query semantics đúng |
| Dual validation | So đối chứng tại cut, kiểm tra freshness/correctness | Không thiếu/thừa key, decimal/time/delete đúng |
| Cutover | Chuyển writer/reader với fence rõ | Không gap/duplicate side effect ngoài hợp đồng |
| Contract | Thu hồi schema/path cũ khi hết consumer/replay needs | Rollback/retention obligations đã giải quyết |

Đây là workflow thiết kế, không phải lệnh tự động áp dụng production. Cần owner, phạm vi thử và stop/rollback criteria cho từng bước. Đổi tất cả source/connector/job/driver/DDL cùng lúc làm khó xác định nguyên nhân khi fail.

## 10. Bootstrap/backfill cùng live: hai chiến lược để so

**Hòa vào live theo source protocol:** ít biểu diễn song song hơn, nhưng phải chứng minh source order, snapshot collision, delete và output version có thể so được. Cấp epoch mới tùy ý hoặc `now()` cho backfill không chứng minh điều đó.

**Build mới và cutover:** tạo job/state/table riêng, snapshot+stream theo protocol, bắt kịp và đối soát trước chuyển reader. Đổi lại cần thêm storage/capacity, kiểm soát live changes và publication/rollback. Không tự cho phép hai writer ghi không điều phối vào cùng target vì cùng dùng entity ID.

Chọn theo nghĩa dữ liệu, nguồn lịch sử còn giữ, thời gian/capacity rebuild và mục tiêu 10 giây trên live. Backfill không được làm pipeline live hết retention headroom mà không có kế hoạch.

## 11. Tự giảng và tình huống quyết định

Đóng bài, giải thích vì sao Schema Registry pass vẫn có thể restore Flink thất bại hoặc tiền ở ClickHouse sai. Sau đó phân tích yêu cầu đổi `decimal(18,2)` sang scale lớn hơn đồng thời thêm tenant vào key: tách hai migration, chọn thứ tự và golden cases nào?

??? note "Đối chiếu sau khi tự làm"

    Registry kiểm tra một hợp đồng wire; serializer state, capture history, binding và target precision là hợp đồng khác. Key migration tác động identity/routing/state, còn decimal migration tác động representation/aggregation; ghép chúng không giúp chứng minh từng phần. Tạo test old/new payload, exact round-trip, overflow/null và create/key-change/delete/replay; thử restore và query tại cut. Viết một kế hoạch rollback có đối soát dữ liệu đã ghi, không chỉ quay binary cũ.

Bước tiếp: [bài thiết kế và chẩn đoán](design_cases.md).
