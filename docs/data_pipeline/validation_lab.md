---
title: "Lab CDC — mô hình tham chiếu và nghiệm thu stack JDBC/HTTP"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Mô hình Python ngoại tuyến; SQL Server 2022 và fault tests trên stack thật cần manifest/version riêng"
source_count: 3
---

# Lab CDC — mô hình tham chiếu và nghiệm thu stack JDBC/HTTP

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [contracts](pipeline_contracts.md), [sink](clickhouse_sink.md), [operations](operations_recovery.md).

Lab có hai phạm vi bằng chứng: mô hình hợp đồng chuẩn hóa chạy ngoại tuyến và các phép thử tích hợp cần stack thật. Mô hình giúp phát hiện suy luận sai; nó không mô phỏng giao thức checkpoint, capture LSN, driver hoặc part/merge của sản phẩm.

## 1. Chạy mô hình tham chiếu

Chạy toàn bộ workbook ngoại tuyến bằng một lệnh:

```powershell
.venv/Scripts/python.exe -m unittest discover -s docs/data_pipeline/labs -p '*.py' -v
```

| Module | Phạm vi được kiểm tra | Phần không chứng minh |
|---|---|---|
| [reference_model.py](labs/reference_model.py) | Latest/group transitions, replay, delete fence, conflict và counterexamples | Không thực thi Flink/Kafka/ClickHouse |
| [source_order.py](labs/source_order.py) | Parse LSN, comparator profiles, pack/unpack, overflow, history/mode và metadata thiếu | Không chứng minh actual envelope adapter hoặc JDBC/engine hỗ trợ numeric type |
| [latency_report.py](labs/latency_report.py) | Cohort, nearest-rank p95, pending/late và invalid timestamp/identity | Không đo timestamp/query trên cluster thật, không chứng minh SLO production |

Yêu cầu Python 3.10+, chỉ dùng thư viện chuẩn. Từ thư mục gốc repository:

```powershell
python docs/data_pipeline/labs/reference_model.py
```

Hoặc dùng Python của môi trường tài liệu đã có:

```powershell
.venv/Scripts/python.exe docs/data_pipeline/labs/reference_model.py
```

[Mã mô hình và các ca kiểm tra](labs/reference_model.py) dùng version số minh họa do hợp đồng cung cấp. Nó **không** chuyển SQL Server LSN, không parse Debezium envelope và không kết nối dịch vụ. History/source epoch lẫn nhau bị từ chối thay vì tự đoán thứ tự.

## 2. Dự đoán trước khi chạy

Đọc chuỗi Orders ở [contracts](pipeline_contracts.md), đóng bài và viết bảng expected latest/group total sau từng bước. Dự đoán riêng:

| Ca | Kết quả cần bảo vệ hoặc lỗi cố ý chỉ ra |
|---|---|
| Insert/update/đổi nhóm/delete/recreate | Tổng lần lượt theo state, cuối cùng chỉ B=90 |
| Replay và đảo thứ tự | Hội tụ cùng latest nếu source order đúng và marker còn giữ |
| Cùng version, payload khác | Báo conflict, không chọn tùy ý |
| Cùng PK ở hai bảng/database | Không gộp nhầm entity |
| Decimal 1,10 + 2,20 | Kết quả chính xác 3,30 |
| ClickHouse đã có side effect, Flink restore mốc cũ | Row vật lý có thể tăng; latest logic vẫn cần đúng |
| Version theo thời gian nhận replay | Counterexample: row cũ có thể thắng row mới |
| Lọc delete trước latest | Counterexample: hồi sinh bản cũ |
| Cộng mọi payload hoặc replay vào aggregate append-only | Counterexample: 300/500 thay vì tổng latest 200 |
| Dọn delete fence trước replay | Counterexample: stale update được coi như row mới |

Các test counterexample **mong đợi phát hiện kết quả sai của phương án sai**, không cho rằng phương án đó đúng khi test xanh. Sau chạy, sửa lời giải thích và tạo một biến thể mới: đổi key, nullable decimal, hoặc version tie theo nghiệp vụ khác.

## 3. Trạng thái bằng chứng

Đã chạy ngày 2026-12-03 bằng Python 3.13.7: **44 tests đạt** trên ba module, gồm 15 ca latest-state, 20 ca source-order và 9 ca latency. Ca hội tụ kiểm tra 25 cách đảo thứ tự; ca pack/comparator kiểm tra 200 positions mỗi profile. Lệnh là unittest discover ở trên. Đây là kết quả mô hình hợp đồng, không phải kiểm thử sản phẩm.

Những ca SQL Server/Debezium/Kafka/Flink/JDBC/ClickHouse bên dưới **chưa chạy** và chưa đủ dữ kiện để dựng đúng artifact/DDL hiện tại của người dùng. Không dùng test Python để kết luận sink đã exactly-once hoặc mọi cấu hình đã tương thích. Mô hình nhỏ giữ cả evidence version cũ để bắt conflict; production phải thiết kế retention/audit riêng, không sao việc giữ vô hạn vào keyed state.

## 4. Manifest cho lần chạy tích hợp

Ghi thêm `data.query.mode`, schema metadata thực tế gồm command ID nếu profile cần, source history/snapshot protocol và cách chuẩn hóa version. Không coi stable doc hoặc codec profile là bằng chứng user JAR có đúng behavior đó. [Bài source order](source_order_snapshot.md) và [bài đọc code JDBC](flink_runtime_recovery.md) chỉ cách tách các bằng chứng.

Điền [bảng kiểm kê](roadmap.md): SQL Server 2022 edition/CU; Debezium version/mode/offset/history; Kafka broker/client; Flink + source/sink JARs; ClickHouse server + JDBC driver; HTTP URL/proxy/LB bỏ credential; DDL; job graph/UIDs/backend/checkpoint store; effective flush/retry/timeout/async settings; semantics và SLO.

Dùng database/topic/job/table riêng, dữ liệu giả lập có thể xóa, hạn chế tải và quyền cần thiết. Không reset offset, xóa state, disable CDC hay fault-inject trên production như bước học mặc định. Mọi phép thử có hướng khôi phục writer, connector và dữ liệu lab.

## 5. Fault matrix trên stack thật

Trước mỗi phép thử: ghi expected outcome, checkpoint/source positions, ID entity/event và thời điểm lỗi. Khôi phục rồi đối soát tại cut nhất quán, lưu cả raw/latest/aggregate.

| ID | Thao tác có kiểm soát | Dữ kiện và kết quả phải kiểm tra |
|---|---|---|
| E01 | Commit insert/update/delete ở SQL Server lab | Trace CT → Debezium → key/partition/offset → Flink → JDBC → query; không chỉ count row |
| E02 | Snapshot đồng thời update/delete | Snapshot cũ không thắng live; không bỏ row tại cầu nối; giữ source metadata |
| E03 | Restart Debezium sau publish trước source progress bền | Có thể replay theo capability; downstream cùng identity không nhân tác dụng |
| E04 | Dừng Flink sau sink ACK trước checkpoint complete | Restore đúng checkpoint; replay không làm latest/delta/MV sai theo hợp đồng riêng |
| E05 | Mất response HTTP sau server đã xử lý | Driver báo timeout/unknown; retry không lùi version hoặc ghi sai aggregate |
| E06 | Writer có in-flight khi checkpoint | Không complete mốc làm mất record; audit buffer/recover/flush implementation |
| E07 | Send delete rồi replay update cũ | Marker/version/query không hồi sinh; thử trước/sau merge và qua node route thực tế |
| E08 | Tăng partition/rescale và gây hot key | Order/version/state recover vẫn đúng; đo skew, backlog và checkpoint |
| E09 | Thêm cột/đổi decimal/time mapping | Capture/history/format/state/JDBC/DDL cùng hiểu; old records còn replay được |
| E10 | Tạo poison record/schema không hỗ trợ | Fail/quarantine có trace, alert và replay; không mất âm thầm để lag xanh |
| E11 | CT hoặc Kafka history không còn đủ | Phát hiện gap, không tuyên bố đầy đủ; rebuild theo latest/audit semantics |
| E12 | Đổi key, chuyển nhóm hoặc partition field | Key cũ/đóng góp cũ được hủy đúng; mọi version cùng entity không bị tách sai |
| E13 | Lookup dimension đổi giữa hai lần replay | Semantics hiện tại/lịch sử và determinism được xác định |
| E14 | Restore checkpoint/savepoint cùng artifact manifest | State/source progress hợp lệ; không reset riêng group offset rồi mặc định đúng |
| E15 | Sink chậm trong burst, sau đó phục hồi | Đo μ−λ, catch-up, oldest retained position, ACK/freshness và merge pressure |
| E16 | Sai credential/TLS/tenant permissions ở lab | Thất bại rõ ràng, không leak dữ liệu; secrets không vào log/quarantine |
| E17 | Nhiều event cùng commit/change position, query mode function/direct | Comparator đúng profile, command/serial không bị bỏ; thiếu metadata phải báo rõ |
| E18 | Round-trip source-order lớn qua Flink/JDBC/ClickHouse | Không truncate/float/scale mất bit; storage/query/engine type được kiểm chứng riêng |
| E19 | Đổi history sau restore hoặc đổi query mode | Không tự so/gộp lịch sử khác; bridge/rebuild/cutover có protocol |
| E20 | Hai member khác nhau cập nhật cùng group aggregate | Output group order đúng; không dùng nhầm version local của member làm version group |
| E21 | Transaction nguồn chạm nhiều bảng/topic và sink nhiều bảng/shard | Chốt eventual hay atomic-publication semantics; không đoán global order/atomic visibility |
| E22 | Schema wire tương thích nhưng state/JDBC type thay đổi | Restore, decimal/time/key semantics và old-record replay đều đúng |
| E23 | Một phần event chưa query-visible khi chốt cohort | Không bỏ mẫu; p95 không báo pass từ riêng phần đã tới, probe/clock contract rõ |
| E24 | Lưu lượng thấp rồi burst khi query analytics đồng thời | Tuổi batch, queue/backend/merge và p95 end-to-end được đo; không chỉ benchmark ACK |

Các mốc pause/fault phụ thuộc connector/API/version. “Tắt process đúng lúc” chưa chứng minh đã trúng cửa sổ: cần hook/log/query/batch evidence để xác nhận điểm lỗi. Nếu không trúng mốc thì kết quả là chưa xác định, không tính ca đã pass.

## 6. Bộ dữ liệu biên tối thiểu

PK composite, key đổi, cùng PK khác bảng; nhiều event cùng transaction; update liên tiếp cùng millisecond; decimal gần giới hạn/âm/null; Unicode và payload lớn; datetime2/datetimeoffset/UTC và precision; snapshot/read; delete key không còn trong state cục bộ; recreate; event tới muộn; duplicate ở Kafka offset mới; schema cũ trong replay; transaction nhiều bảng; một tenant chiếm phần lớn lưu lượng.

Định nghĩa expected output bằng mô hình nghiệp vụ độc lập với implementation. Khi test update đổi nhóm, tổng cuối đúng chưa đủ: cần kiểm tra nhóm cũ và nhóm mới; khi test delete, cần đối soát cả absence lẫn stale replay.

## 7. Mẫu biên bản và tiêu chí đạt

### Nghiệm thu mục tiêu p95 ≤ 10 giây

Đo từ SQL Server commit đến query ClickHouse đúng theo [hợp đồng đo](operations_recovery.md), với cửa sổ, cohort, cỡ mẫu và tải được ghi rõ. Bao phủ tải bình thường, ít dữ liệu (để lộ chờ batch), burst, hot key và query analytics đồng thời; không chỉ test throughput trung bình. Insert/update/delete và aggregate chỉ áp dụng theo semantics thực tế đã chốt.

Mỗi lần chạy báo p50/p95/p99, tỷ lệ quá 10 giây, số mẫu chưa tới/quarantine, sai số thời gian/probe và correctness. **Đạt mục tiêu latency khi p95 đo hợp lệ ≤ 10 giây; đạt nghiệm thu pipeline còn cần correctness và phục hồi đúng.** Lần chạy thiếu mẫu hoặc bỏ các event chưa tới không được đánh dấu đạt. Phép thử failover/recovery có kết quả catch-up riêng, không tự miễn trừ các event đó khỏi SLO.

Các test Python ở trên không đo latency hoặc chứng minh đạt 10 giây; mục tiêu này chưa được kiểm chứng trên stack thật.

```text
Case ID, mục tiêu, invariant không được vi phạm:
Manifest/DDL/job/config và checksum artifact:
Expected source changes/latest/group totals:
Source LSN/history và Kafka ranges:
Checkpoint ID/state, batch/query IDs:
Điểm fault dự kiến / bằng chứng đã trúng:
Raw output / latest output / aggregate / quarantine:
Freshness, catch-up, retained-history headroom:
Commit timestamp semantics, visibility query/probe và sai số đồng hồ:
Cửa sổ/cohort/số mẫu/tải; p50/p95/p99 và tỷ lệ quá 10 giây:
Mẫu chưa tới/quarantine; correctness và kết luận SLO p95 ≤ 10 giây:
Sai khác và giả thuyết cạnh tranh:
Quyết định giữ/đổi giải pháp, tiêu chí dừng và cách đối soát:
```

Đạt một ca khi invariant đúng, lỗi/replay có bằng chứng và kết quả sau phục hồi khớp expected tại cut đã chọn. Đạt throughput nhưng thiếu delete hoặc bỏ quarantine chưa replay không được dùng để bù cho correctness. Chỉ công bố guarantee đúng phạm vi connector/query/MV đã thử.

## 8. Bài toán chuyển giao chưa có đáp án mẫu

Một update làm order đổi tenant; cùng lúc backfill phát snapshot cũ, HTTP timeout tạo retry và Flink recover từ checkpoint trước update. Hãy thiết kế identity/order, routing/key, latest query, aggregate correction, recovery/cutover và phép thử phân biệt ít nhất hai phương án. Nêu phần nào chưa thể quyết định nếu thiếu sink implementation hoặc giao thức snapshot.

Sau khi tự làm, dùng [khung suy luận](../learning_framework.md) để tìm bước thiếu bằng chứng; không ghép các nhãn “CDC”, “checkpoint”, “ReplacingMergeTree” thành chứng minh đúng toàn luồng.

## 9. Tính báo cáo latency từ cohort của phép đo

[latency_report.py](labs/latency_report.py) nhận JSONL theo hợp đồng minh họa dưới đây, sau khi bạn đã xác minh commit timestamp và query visibility. Ví dụ hai event giả lập, không phải số đo thực tế:

```json
{"event_id":"order7-v2","commit_ms":1000,"visible_ms":9000}
{"event_id":"order8-v1","commit_ms":2000,"visible_ms":null}
```

Lưu thành `cohort.jsonl` tại thư mục làm việc rồi chạy:

```powershell
.venv/Scripts/python.exe docs/data_pipeline/labs/latency_report.py --input cohort.jsonl --as-of-ms 15000
```

Ở ví dụ, event thứ hai quá deadline và còn pending; báo cáo giữ denominator=2, không cung cấp p95 hoàn chỉnh và trả `INCOMPLETE`. Đừng xóa dòng null để chỉ còn event đầu 8 giây rồi báo đạt. `PASS` của calculator chỉ là kiểm tra nearest-rank p95 trên cohort đầy đủ bạn cung cấp, không chứng minh sample size, đồng hồ, semantics query hoặc tính đại diện workload.

Nếu cần exit code chặn một pipeline nghiệm thu, phải bổ sung policy CLI theo hệ CI cụ thể; CLI hiện xuất báo cáo, không tự coi trạng thái PASS/FAIL/INCOMPLETE là deployment decision.

## 10. Workbook đọc code và ra quyết định

1. Chọn một event, profile/history và pipeline graph; ghi input/state/output cần theo.
2. Chọn release tag/commit đúng artifact; ghi các symbol đi qua, không chỉ link repo.
3. Xác định nơi enqueue, flush, clear buffer, save source/state progress và propagate exception.
4. Đặt crash trước/sau một điểm; dự đoán replay và external side effect.
5. Chọn quan sát/runtime hook có thể xác nhận hoặc bác bỏ dự đoán.
6. Thử một biến thể chưa giải sẵn trong [design cases](design_cases.md), so hai phương án theo p95/correctness/cost.
7. Viết lại lời giải thích và quyết định khi bằng chứng trái dự đoán.

Bài [runtime](flink_runtime_recovery.md) có một JDBC example đọc tại commit cố định. [Source order](source_order_snapshot.md), [Connect/Kafka](kafka_connect_internals.md), [storage protocol](sink_protocol_storage.md) cung cấp đường đi còn lại. Runtime/fault evidence vẫn phải thu trên stack lab/staging của manifest cụ thể.

Nguồn giao thức dùng để thiết kế fault tests: [Flink fault tolerance](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/), [Flink JDBC](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/), [ClickHouse JDBC](https://clickhouse.com/docs/integrations/language-clients/java/jdbc). Chúng cung cấp điều kiện cần kiểm tra, không thay kết quả chạy trên manifest của bạn.
