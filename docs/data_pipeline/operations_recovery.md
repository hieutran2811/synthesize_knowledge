---
title: "Vận hành pipeline CDC — freshness, capacity, schema và phục hồi"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022 → Debezium → Kafka → Flink → ClickHouse JDBC/HTTP; mục tiêu p95 end-to-end ≤ 10 giây, chưa có số đo môi trường thật"
source_count: 9
---

# Vận hành pipeline CDC — freshness, capacity, schema và phục hồi

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [sink](clickhouse_sink.md).

Một pipeline chạy không lỗi có thể vẫn sai dữ liệu hoặc không phục hồi kịp. Runbook cần bảo vệ ba mục tiêu riêng: đúng semantics, đủ tươi và phục hồi được trong cửa sổ lịch sử còn giữ. Các số dưới đây là ví dụ tính toán, không phải kết quả hệ thống của bạn.

Để nối runbook với cơ chế sâu hơn: [Connect/Kafka queues và offsets](kafka_connect_internals.md), [Flink task/state/checkpoint](flink_runtime_recovery.md), [HTTP/parts/query](sink_protocol_storage.md), [schema/state/cutover](schema_state_evolution.md). Các [bài thiết kế](design_cases.md) yêu cầu tự chọn giải pháp thay vì chỉ tra triệu chứng.

## 1. Đo freshness theo đường nhân quả

**Yêu cầu người dùng đã chốt: p95 ≤ 10 giây**, từ commit SQL Server đến khi truy vấn ClickHouse trả trạng thái/kết quả đúng theo hợp đồng. Nó không yêu cầu mọi event đều dưới 10 giây và không thay tiêu chí không mất/sai dữ liệu. Cần báo thêm tỷ lệ quá 10 giây, event chưa tới đích và worst-case để không che phần đuôi.

Chọn event/entity và lưu các mốc thời gian có nghĩa rõ: commit/source → Debezium publish → Kafka arrival → Flink processing → sink send/ACK → query-visible theo hợp đồng. Phân biệt source timestamp với business timestamp; đồng hồ không đồng bộ làm phép trừ giữa máy có sai số.

```text
Freshness được quan sát = query-visible time − mốc nguồn đã chọn
```

Đo trực tiếp phân bố end-to-end nếu có thể; cộng p99 từng tầng không cho p99 chính xác của toàn luồng. Synthetic canary dùng key riêng có thể đo đường đi nhưng phải chọn query thể hiện version/delete đúng; một `SELECT count(*)` thấy row vật lý chưa chứng minh latest/aggregate đã đúng.

### Hợp đồng đo p95 trong 10 giây

- Ghi cửa sổ thống kê, số mẫu, tải/concurrency, key skew, query path/cache/replica và cách gán mẫu theo cohort commit; hiện chưa có lựa chọn cửa sổ được xác nhận.
- Dùng timestamp commit/source đã xác minh semantics, không lấy thời gian nghiệp vụ do ứng dụng tự ghi rồi coi là commit. Ghi sai số đồng hồ; nếu dùng thời điểm nhận kết quả COMMIT ở client thì phải nêu đó là phép đo thay thế và giới hạn của nó.
- Với canary, chờ đúng version/payload; delete cần xác nhận trạng thái trước đó đã hiện rồi mới đo chuyển sang không còn hiệu lực. Vắng row từ đầu không chứng minh delete đã truyền xong.
- Nếu polling query, ghi chu kỳ polling và query latency; lần đầu quan sát đúng chỉ cho cận trên thời gian visibility theo phép đo. Probe phải đủ nhỏ so với ngân sách và không tự làm quá tải đích.
- Không bỏ mẫu chưa tới đích hoặc quarantine để p95 đẹp hơn. Khi cohort chưa đủ kết quả, ghi mẫu còn chờ/quá deadline và trạng thái chưa đủ bằng chứng; chỉ thống kê các event đã tới sẽ có survivor bias.
- Với các update bị version mới hơn vượt qua trước khi probe thấy, không gán “đã thấy” tùy ý: kiểm tra lineage/audit và semantics superseded riêng. Canary có thể dùng entity/version không bị thay tiếp trong lúc đo.
- Đo thời gian recovery/catch-up riêng. Không tự loại thời gian sự cố khỏi SLO freshness nếu chưa có thỏa thuận về phạm vi đo.

### Ngân sách thiết kế ban đầu, chưa phải cấu hình đã kiểm chứng

Phân bổ sau là giả thuyết để xác định tầng đang tiêu thời gian trên **cùng timeline một event**. Không phải các percentile độc lập và không chứng minh p95 toàn luồng bằng cách cộng p95 từng tầng.

| Đoạn | Ngân sách minh họa | Điều cần quan sát |
|---|---|---|
| SQL Server commit → CDC có thay đổi | 2,0 giây | Capture progress, chu kỳ đọc/chờ, tải log reader |
| CDC → Debezium → Kafka | 1,5 giây | Poll/queue/publish và broker ACK |
| Kafka → xử lý Flink xong | 1,5 giây | Consumer backlog, shuffle/state/join và backpressure |
| Sink buffer → JDBC/HTTP → server nhận/flush | 2,0 giây | Tuổi batch thực tế, request/ACK, retry và server async buffer |
| Đích có dữ liệu → query xác nhận đúng | 1,0 giây | Query path, version/delete, replica/cache và probe |
| Dự phòng biến động | 2,0 giây | Burst, scheduling và sai số đo trong giới hạn cho phép |
| Tổng mục tiêu | 10,0 giây | Đo p95 end-to-end trực tiếp mới quyết định đạt/chưa đạt |

Ví dụ trên cùng timeline: 4 giây chờ capture + 4 giây tuổi batch + 3 giây xử lý/query đã thành 11 giây dù từng tầng không báo lỗi. Để giảm về mục tiêu, phải tìm phần chờ nào đổi được mà vẫn giữ throughput và tính đúng; tăng parallelism không tự giảm mọi thời gian chờ.

Không suy `flush interval=2 giây` bảo đảm tuổi batch luôn 2 giây: scheduling/backpressure, driver và request đang chạy cũng tiêu thời gian. Kiểm tra effective capture polling theo [CDC operations](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/administer-and-monitor-change-data-capture-sql-server?view=sql-server-ver16) và flush behavior theo [Flink JDBC](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/). Không đặt checkpoint interval bằng 10 giây chỉ vì SLO là 10 giây; checkpoint cadence, khả năng replay và thời điểm query-visible có quan hệ phụ thuộc implementation nhưng không đồng nhất.

## 2. Dashboard cần tách từng lớp

| Lớp | Tín hiệu cần ghép | Câu hỏi phân biệt |
|---|---|---|
| SQL Server capture | Job health/errors, capture progress/age, log reuse/size, CT low/high LSN | OLTP commit mới đã xuất hiện trong CT chưa? |
| Debezium/Connect | Task status/errors, source progress, queue pressure, snapshot status, publish rate | Capture đã tiến nhưng connector chưa publish vì đâu? |
| Kafka | Log start/end và consumed positions từng partition, retained age, ISR/produce errors | Có backlog/skew, mất phạm vi replay hay broker instability? |
| Flink | Records/bytes, busy/backpressured/idle theo subtask, state/checkpoint size/time/failures, watermark | Một hot key, state growth, alignment, storage hay sink đang giới hạn? |
| JDBC/HTTP | Batch rows/bytes/age, in-flight, ACK latency, retries/timeouts, SQL exceptions, proxy errors | Server chậm, mạng/LB hay driver/flush semantics? |
| ClickHouse | Query/part/merge load, active parts, memory/I/O, replication lag nếu có | Ghi đang đợi buffer/merge/resource hay dữ liệu query sai? |
| Chất lượng dữ liệu | Missing/excess/stale/deleted-resurrected keys, decimal/group totals, quarantine age | Health xanh nhưng contract nào đang vi phạm? |

Tên metric/API phụ thuộc build; lưu mapping tên thật trong manifest. Nguồn tham chiếu: [CDC operations](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/administer-and-monitor-change-data-capture-sql-server?view=sql-server-ver16), [KafkaSource](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/), [Flink checkpointing](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/checkpointing/), [ClickHouse query_log](https://clickhouse.com/docs/reference/system-tables/query_log).

## 3. Capacity và retention phải bao gồm catch-up

Đặt λ là tốc độ vào, μ là khả năng xử lý bền vững sau recovery, cùng đơn vị record/giây cho cùng một đoạn pipeline. Với backlog B không đổi semantics:

```text
Nếu μ > λ: catch-up time xấp xỉ B / (μ − λ)
Nếu μ ≤ λ: không thể bắt kịp chỉ bằng tiếp tục chạy như cũ
```

Ví dụ ngừng 4 giờ, λ=1.000/s → B≈14,4 triệu record. Khi phục hồi μ=1.500/s, tốc độ giảm backlog chỉ 500/s, cần khoảng 8 giờ. Đây là mô hình đơn giản bỏ qua skew, checkpoint/merge/retry và biến động tải. Nếu μ đo lúc không có query analytics mà thực tế phải chia tài nguyên, dự báo có thể quá lạc quan.

Thiết kế retention theo outage, phát hiện, sửa/deploy, đọc lại và catch-up cùng safety margin, rồi kiểm chứng **oldest unconsumed position còn đọc được ở từng thời điểm**. Không dùng một con số retention chung cho mọi tầng. CDC CT, Kafka raw/archive, Flink checkpoint/savepoint và delete fences bảo vệ các dạng lịch sử khác nhau. Kafka có thể hấp thụ lag Flink trong khi Debezium vẫn đọc CT tốt; sink chậm không lập tức đồng nghĩa CT đã gap.

Backpressure và retry giúp hệ thống không vượt tài nguyên tức thời nhưng không tạo capacity mới. Muốn scale phải biết bottleneck: partition reader count, hot key/state, serialization, JDBC concurrency hay ClickHouse I/O/merge. Theo dõi cả byte rate và cardinality; số row/s ngang nhau có thể mang payload/state rất khác.

## 4. Ba tình huống chẩn đoán

### A. Kafka lag thấp, báo cáo tăng sau mỗi Flink restart

Đặt giả thuyết: replay tạo side effect trùng; duplicate changelog làm aggregate sai; version dùng processing time; hoặc query/MV cộng mọi version. Trace một entity qua source identity → Kafka positions → checkpoint → JDBC batch → raw/latest/aggregate. So [failure matrix sink](clickhouse_sink.md); không chữa bằng cách bật auto-commit offset sớm.

### B. Checkpoint chậm, Kafka backlog tăng

Phân biệt alignment/in-flight, state upload và sink flush. Nếu JDBC chậm đồng thời server active parts/merge pressure tăng, tăng task parallelism có thể làm tình hình xấu hơn. Thử một biến với giới hạn in-flight/batch phù hợp, theo dõi freshness, checkpoint và part rate; nếu state backend/upload mới là bottleneck thì xử lý ở đó.

### C. Row đã delete xuất hiện lại sau backfill

Kiểm tra version nguồn so với version nhận tại sink, marker còn tồn tại không, query có lọc marker trước latest không, key/partition có đổi không. Nếu backfill không dùng cùng giao thức source order, đưa vào staging/epoch riêng và đối soát/cutover thay vì tiếp tục đẩy row vào live.

Trong cả ba trường hợp, viết ít nhất hai phương án, dự đoán hiệu ứng chính/tác dụng phụ, tiêu chí đạt/dừng và cách sửa dữ liệu đã sai. Giảm lỗi tương lai không tự sửa lịch sử.

## 5. Schema evolution xuyên sáu tầng

| Thay đổi | Cần kiểm tra trước triển khai |
|---|---|
| Thêm nullable/default cột | CDC capture schema, Debezium history, converter/schema compatibility, Flink serializer/planner và JDBC binding |
| Đổi decimal scale/precision | Overflow/rounding/representation trên cả before/after và target; tránh float trung gian |
| Đổi timestamp/timezone | SQL Server datetime2 không mang timezone; datetimeoffset có nghĩa khác; chốt UTC conversion và precision |
| Rename/drop cột | Producer/consumer expand-contract, lịch sử replay còn đọc được không, thời điểm bỏ cột ở target |
| Thay key hoặc partition | Namespace/order/routing và state migration; stale key cũ cần bị hủy hiệu lực |
| Đổi job/state schema | Savepoint/serializer/UID compatibility; restore thử đúng artifact trước cutover |

Triển khai thay đổi theo khả năng đọc cả dữ liệu cũ/mới, test golden records và replay trước khi thu hồi schema cũ. Schema Registry compatibility không tự migrate capture instance hoặc state. Tham khảo [Debezium SQL Server](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html), [Flink savepoints](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/savepoints/), [Schema Registry](../kafka/ecosystem/schema_registry.md).

## 6. Runbook recovery/replay/backfill

1. **Giữ bằng chứng:** manifest, checkpoint ID/path, source offsets/history, Kafka ranges từng partition, JDBC batch/query IDs, DDL và lỗi gốc. Kiểm soát writer lỗi để hạn chế sai lệch tiếp nếu cần.
2. **Xác định điểm khôi phục:** nguồn lịch sử nào còn đủ, state nào compatible, đích đã đi xa hơn checkpoint ở đâu; giữ ranh giới epoch/lịch sử nguồn.
3. **Chọn chiến lược:** replay vào cùng đích chỉ khi semantics idempotent còn hiệu lực; nếu không, xây staging/new table/new job độc lập với live.
4. **Đọc lại có giới hạn:** bảo vệ OLTP/broker/ClickHouse, kiểm tra μ−λ và oldest retained positions, giữ quarantine có thể replay.
5. **Đối soát tại cut nhất quán:** dùng quiescent test hoặc source fence/snapshot và vector positions có giao thức; không so hai hệ đang thay đổi ở hai thời điểm tùy ý.
6. **Cutover:** định nghĩa các writer/readers chuyển ở mốc nào, cách xử lý live events đến trong backfill, kiểm tra canary và yêu cầu freshness.
7. **Rollback/đối soát:** giữ đường quay lại và dữ liệu trước cutover; nếu aggregate đã sai thì rebuild/correction có kiểm chứng, không chỉ rollback binary.

Reset Debezium offset, xóa history topic, reset Kafka group và bỏ checkpoint đều thay đổi điểm đọc/trạng thái; không dùng như bước “refresh” mặc định. Chưa đủ lịch sử thì tuyên bố gap và chọn kế hoạch khôi phục theo sản phẩm latest/audit/aggregate.

## 7. Đối soát dữ liệu có ý nghĩa

So theo entity namespace và semantics latest tại cùng cut: key thiếu/thừa, version lùi, delete chưa áp dụng, payload/decimal/time khác, aggregate theo nhóm và đổi nhóm. Count bằng nhau không chứng minh hai tập bằng nhau; total bằng nhau có thể che hai lỗi bù nhau. Dùng sample có chiến lược lẫn partitioned checksums/totals, xác minh canonicalization nếu dùng checksum; hash không tự chứng minh toàn bộ bằng nhau.

Raw records, CDC operations và row count nguồn không có tỷ lệ 1:1 cố định vì snapshot, before/after, tombstone, fan-out, filter và replay. Lưu lineage và lý do drop/filter có thể truy tìm. Đối soát delete bắt buộc có danh sách/fence đáng tin, không chỉ SELECT các row đang còn ở nguồn.

## 8. Bảo mật và phạm vi quyền

- Source reader chỉ có quyền CDC/snapshot cần thiết; tách người quản trị enable/cleanup với người đọc thường trực.
- Kafka data/internal/schema-history/quarantine topics chứa metadata hoặc PII: ACL, retention, encryption và quyền replay phải rõ.
- Secrets không nằm trong repo/JDBC URL được log; ghi driver/version/settings mà không lộ credential.
- HTTP 8123 trong mô tả hiện tại không tự chứng minh đường truyền có TLS. Kiểm kê hop Flink → proxy/LB → server và chốt TLS/certificate/network isolation phù hợp; không đồng nhất đổi cổng với mã hóa.
- ClickHouse writer và reader có quyền/cách ly tenant phù hợp; delete logic ở analytical table chưa đồng nghĩa mọi raw/archive/backup đã đáp ứng yêu cầu xóa dữ liệu.

Nguồn HTTP/TLS: [ClickHouse HTTP interface](https://clickhouse.com/docs/concepts/features/connect-to-clickhouse/protocols/http). Phạm vi bảo mật chi tiết tham khảo [SQL Server](../sqlserver/administration/security.md), [Kafka operations](../kafka/operations/production.md), [ClickHouse security](../clickhouse/clickhouse_security.md).

## 9. Bài toán chuyển giao

Giữ λ không đổi nhưng JDBC ACK p99 tăng và checkpoint thất bại định kỳ. Phương án A tăng retries; B giảm writer concurrency và tăng batch có giới hạn tuổi; C tăng tài nguyên đích. Chưa có dữ kiện chọn duy nhất: hãy yêu cầu đúng phép đo, dự đoán cả freshness/retention và nêu điều gì khiến loại từng phương án.

??? note "Hướng đối chiếu, không phải cấu hình đáp án"

    Nếu server chưa thiếu tài nguyên mà proxy timeout/driver là nguyên nhân, scale server có thể không giúp. Nếu part/merge pressure là bottleneck, nhiều retry/writer có thể tăng áp lực. Nếu batch tuổi đã vượt freshness, tăng batch không giới hạn có thể vi phạm yêu cầu. Chọn phép thử nhỏ theo giả thuyết, giữ dữ liệu đúng và khả năng replay. Cập nhật quyết định khi metric/bằng chứng trái dự đoán.

Bước tiếp: [lab và nghiệm thu](validation_lab.md).
