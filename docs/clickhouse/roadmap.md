---
title: "ClickHouse — lộ trình internals, Feynman và nghiệm thu T01"
topic: clickhouse
level: mixed
review_status: in_review
content_updated: 2026-12-11
last_verified: null
version_scope: "T01: MergeTree self-managed; source v25.8.1.5101-lts; Cloud đối chiếu kiến trúc; production manifest chưa xác nhận"
source_count: 0
---

# ClickHouse — lộ trình hiểu internals theo Feynman


> Thuật ngữ: [Glossary](glossary.md) · Phương pháp: [I01–I16](../learning_framework.md) · Điều phối: [kế hoạch toàn kho](../MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap).

Mục tiêu là tự phân tích hành vi, giải thích lựa chọn thiết kế, dự đoán/rủi ro và chọn giải pháp có phép kiểm chứng. Dùng cùng dữ liệu tenant/order/event xuyên các bài; đầu ra không dừng ở định nghĩa thuật ngữ.

**T01 đã được agent reviewer độc lập chấp nhận nội dung và delta runtime (`accepted_docs`, r6 ngày 2026-12-11).** Đã rà 16 tài liệu gốc, viết lại 8 bài danh mục/tham khảo và bổ sung 3 bài internals; hiện topic có 19 tài liệu. Các bài đều giữ `in_review`, chưa cấp `last_verified` mới. Source-reading baseline là v25.8.1.5101-lts, không là tuyên bố về bản mới nhất/production đã triển khai.

Sau khi Docker Desktop hoạt động, đã chạy đủ 7 SQL fixtures S01–S06/C01 và hai ca Keeper C02/C03 trên image 25.8.1.5101 có actual digest. Đã sửa topology XML gây DDL worker tranh identity, phân biệt readiness của Keeper với data session và đối soát write timeout mà không retry. [Lab](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) lưu cả lần lỗi và lần đạt. C04–C07, debugger trace, performance đại diện và pipeline production còn `runtime_pending`; tests guard không thay các bằng chứng đó.

## 1. Kiến thức đầu vào và kết quả cần đạt

Biết bảng/cột/SELECT/GROUP BY và phân biệt RAM/đĩa. Bài [fundamentals](clickhouse_fundamentals.md) xây khái niệm trước part/mark/state; [SQL/types](clickhouse_sql.md) giải thích miền giá trị/NULL/time và row cardinality. Thuật ngữ mới được nối với ví dụ tại bài chính, glossary để tra lại.

Sau vòng học bạn cần tự làm được: trace một read/write kể cả crash/ACK mất; phân biệt layout/index/codec; bảo vệ latest/delete/aggregate; so phương án key/batch/index/JOIN; kiểm tra replica/Keeper/read route; thiết kế restore/access test và quyết định có điều kiện trên bài toán mới. Không lấy số trang hoặc một bài giảng trôi chảy làm bằng chứng.

Nếu đang học pipeline người dùng, nối với [SQL Server 2022 → CDC/Debezium → Kafka → Flink → JDBC/HTTP 8123](../data_pipeline/roadmap.md). Mục tiêu **p95 commit → query đúng ≤10 giây** là yêu cầu chưa được đo; không dùng ACK, merge hay một lab một node để tuyên bố đã đạt.

## 2. Đường học và nhiệm vụ

| Mốc | Bài chính | Đầu ra người học phải tự tạo |
|---|---|---|
| 1 mô hình | [Fundamentals](clickhouse_fundamentals.md), [types](clickhouse_sql.md) | Tự giảng columnar, key/partition/NULL/time; tìm một workload không phù hợp |
| 2 cấu trúc và cơ chế đọc | [Storage](clickhouse_storage_internals.md), [query](clickhouse_query_execution.md), [performance](clickhouse_performance.md) | Vẽ range/mark/block; dự đoán pruning/JOIN/state/spill rồi chọn metric bác bỏ |
| 3 nghĩa của dữ liệu | [Engines](clickhouse_engines.md), [functions](clickhouse_functions.md), [lifecycle](clickhouse_lifecycle_internals.md) | Lần update/delete/replay; phân biệt mergeable state và idempotency |
| 4 đường ghi | [Write](clickhouse_write_consistency.md), [ingestion](clickhouse_ingestion_formats.md) | Vẽ buffer/batch/ACK/unknown outcome; so client/server batching theo p95 |
| 5 nhiều node | [Cluster](clickhouse_cluster_internals.md), [operations](clickhouse_operations.md), [security](clickhouse_security.md) | Lần route/replication/coordination, read lag, deny path và restore cut |
| 6 mã nguồn và bằng chứng | [Source walkthrough](clickhouse_source_walkthrough.md), [lab](clickhouse_internals_lab.md) | Nối input/state/output của tag cố định với EXPLAIN/log; giữ dự đoán và output thật riêng |
| 7 ra quyết định | [Design cases](clickhouse_reasoning_cases.md), [production capstone](clickhouse_production.md) | Hai giả thuyết/giải pháp, cost/risk, phép phân biệt, tiêu chí dừng và điều kiện đổi quyết định |

Mỗi mốc theo vòng: tự giảng từ trí nhớ → ghi câu/bước chưa giải thích được → đọc lại mục/nguồn đúng chỗ → viết lại → dự đoán biến thể trước đối chiếu/lab. Đáp án thu gọn giúp thử trước. Hãy lưu bản giải thích đầu, chỗ vướng, bản sửa và kết quả; agent review tài liệu không thay bài làm của người học.

## 3. Ma trận I01–I16 và bằng chứng

“Có bài” là coverage nội dung, khác kiểm chứng nguồn, runtime và review. Không gộp các trục thành một dấu hoàn thành.

| ID | Trang chịu trách nhiệm | Đã có nội dung/bằng chứng | Còn cần để nghiệm thu runtime hoặc deployment |
|---|---|---|---|
| I01 bài toán/ranh giới | [Fundamentals](clickhouse_fundamentals.md), [production](clickhouse_production.md) | OLAP/OLTP, audit/latest/aggregate, workload/ràng buộc | Workload/query/SLO user và benchmark đại diện |
| I02 mô hình/thuật ngữ | [Glossary](glossary.md), [types](clickhouse_sql.md), [engines](clickhouse_engines.md) | Phân biệt unit dữ liệu, key/version, NULL/precision/time; ví dụ đối nghịch | Driver/source schema round-trip thực tế |
| I03 kiến trúc | [Cluster](clickhouse_cluster_internals.md), [fundamentals](clickhouse_fundamentals.md) | Local/shard/replica/initiator/Keeper; data/control plane; đối chiếu SharedMergeTree | Topology/config thật; Cloud runtime ngoài scope self-managed |
| I04 cấu trúc | [Storage](clickhouse_storage_internals.md), [functions](clickhouse_functions.md), [source](clickhouse_source_walkthrough.md) | Part/mark/block/serialization/codec; state/source symbols; S01/S03 đã chạy | File/codec/IO inspection sâu trên binary |
| I05 trace yêu cầu | [Write](clickhouse_write_consistency.md), [query](clickhouse_query_execution.md), [source](clickhouse_source_walkthrough.md) | Trace normal/failure, input/state/output và quyền sở hữu | Query ID→parts/log/runtime trace chưa chạy |
| I06 thuật toán/lựa chọn | [Performance](clickhouse_performance.md), [functions](clickhouse_functions.md) | minmax/set/bloom/text, projection/JOIN/spill; S04 EXPLAIN đã thấy pruning/projection choice | Dữ liệu skew/concurrency/spill, bloom/set/text và benchmark đại diện |
| I07 lifecycle | [Lifecycle](clickhouse_lifecycle_internals.md) | MV/state, backfill/fence, mutation/delete/TTL/cleanup; S02/S03 đã chạy | Lightweight delete, tombstone cleanup, deadlines/erase footprint cần test riêng |
| I08 correctness/concurrency | [Engines](clickhouse_engines.md), [write](clickhouse_write_consistency.md), [lifecycle](clickhouse_lifecycle_internals.md) | Atomic scope, version/tie/key/partition/filter, replay/retraction và row visibility | Concurrent interleavings/ACK loss/source round-trip chưa chạy |
| I09 phân tán | [Cluster](clickhouse_cluster_internals.md), [operations](clickhouse_operations.md) | Hai loại quorum, queue/fetch, Distributed read/DDL; C01–C03 có output/recovery/reconciliation | C04–C05, multi-shard và network faults chưa chạy |
| I10 tài nguyên | [Performance](clickhouse_performance.md), [production](clickhouse_production.md) | Models bytes/groups/parts/RAM/IO/catch-up; tránh tuning vô điều kiện | Đại lượng thật dưới concurrency/merge pressure; không có số benchmark |
| I11 recovery | [Operations](clickhouse_operations.md), [lifecycle](clickhouse_lifecycle_internals.md) | RPO/RTO, backup chain/restore cut; S06 native restore, C01–C03 phục hồi đã chạy | Crash/power/disk/backup dependency drills và RPO/RTO đại diện chưa chạy |
| I12 security/isolation | [Security](clickhouse_security.md) | Identity→roles→object→row/column; S05 positive/negative local path đã chạy | C07, view/remote/dictionary/role paths và TLS chưa chạy |
| I13 quan sát/chẩn đoán | [Query](clickhouse_query_execution.md), [operations](clickhouse_operations.md), [lab](clickhouse_internals_lab.md) | Metric gắn giả thuyết cạnh tranh; logging/missing data/limits được nêu | Output runtime/queries/dashboards từ manifest thật |
| I14 phiên bản/triển khai | [Source](clickhouse_source_walkthrough.md), [operations](clickhouse_operations.md), [lab](clickhouse_internals_lab.md) | Tag/commit source, actual lab build/digest; upgrade/rollback plan | Deployed production build và C06; chưa chứng minh downgrade |
| I15 tích hợp/trade-off | [Ingestion](clickhouse_ingestion_formats.md), [production](clickhouse_production.md), [pipeline](../data_pipeline/roadmap.md) | JDBC/HTTP, CDC version, schema/backfill, S3 vs disk, BI/dbt/Spark contracts | Từng artifact/adapter manifest; production p95/fault/typing chưa chạy |
| I16 thí nghiệm/source | [Source](clickhouse_source_walkthrough.md), [lab](clickhouse_internals_lab.md), [cases](clickhouse_reasoning_cases.md) | Đã đọc source write/read/replacement/DDL identity; 7 SQL fixtures + C02/C03 output thật/digest và guard tests | Debugger trace, C04–C07 và bài làm người học còn thiếu |

## 4. Inventory: mọi bài gốc và trang chính

<span id="roadmap-tong-hop-kien-thuc-clickhouse-co-ban-en-nang-cao"></span>
<span id="cau-truc-thu-muc"></span>
<span id="muc-luc"></span>
<span id="bo-sung-2026-06-lap-gap-chuyen-gia-4-cum"></span>
<span id="chu-thich-trang-thai"></span>
<span id="quick-reference-clickhouse-vs-alternatives"></span>
<span id="clickhouse-architecture-overview"></span>
<span id="mergetree-engine-family"></span>

Không chỉ bổ sung bài mới. Mỗi hàng dưới là một trong 16 tài liệu gốc đã triage; raw inventory/hash trước sửa lưu tại `artifacts/worklogs/T01_clickhouse/inventory.json` trong repository. Ledger nguồn và manifest review cùng topic được lưu dưới worklogs/reviews, không bịa liên kết tới report chưa tồn tại.

| File hiện có | Xử lý T01 | Trách nhiệm/canonical và kiểm tra còn thiếu |
|---|---|---|
| [fundamentals](clickhouse_fundamentals.md) | Giữ và reconcile | Nền tảng, prerequisite, nối Cloud/source/lifecycle; không quảng cáo latency chung |
| [storage](clickhouse_storage_internals.md) | Bổ sung | Serialization/codec, part/mark/merge; source và file/IO lab |
| [write](clickhouse_write_consistency.md) | Reconcile | Chỉnh sơ đồ trách nhiệm local/replicated; ACK/dedup/timeout canonical |
| [query](clickhouse_query_execution.md) | Reconcile | Tách link master tìm kiếm với source trace pin; JOIN/pipeline/cache |
| [engines](clickhouse_engines.md) | Viết lại | Gỡ DDL ghép sai/giới hạn không nguồn; key/latest/delete/delta/state |
| [SQL/types](clickhouse_sql.md) | Viết lại | Decimal/time/NULL/array/JSON/CTE/JOIN/SAMPLE; gỡ hàm/semantics sai |
| [functions](clickhouse_functions.md) | Viết lại | Avg state có trọng số, combinators, distinct/quantile; mergeable khác idempotent |
| [ingestion](clickhouse_ingestion_formats.md) | Viết lại | Batch/block/part, tuổi buffer, JDBC/HTTP, format rejects/schema và dedup |
| [performance](clickhouse_performance.md) | Viết lại | Range/index/projection/JOIN/spill và phép đo có đối chứng |
| [operations](clickhouse_operations.md) | Viết lại | Replica/DDL/queue diagnostics, backup/restore, upgrade và stop/rollback |
| [production](clickhouse_production.md) | Viết lại | Semantics workload, canonical integration, tenancy/cost và capstone |
| [security](clickhouse_security.md) | Viết lại | Bỏ giả định RBAC tự replicate, policy map sai kiểu, view/masking/default tuyệt đối |
| [lab](clickhouse_internals_lab.md) | Mở rộng | Runner, manifests, S01–S06/C01 + các ca pending; giữ dự đoán/quan sát riêng |
| [cases](clickhouse_reasoning_cases.md) | Giữ và reconcile | Ba case + biến thể chưa giải sẵn; cập nhật lệnh runner canonical |
| [glossary](glossary.md) | Bổ sung | State/projection/tombstone/fence/security/recovery; đúng một glossary topic |
| roadmap này | Viết lại | Learning path, I01–I16, inventory, tiến độ/bằng chứng/review riêng |

Ba trang mới là [lifecycle](clickhouse_lifecycle_internals.md), [cluster](clickhouse_cluster_internals.md) và [source walkthrough](clickhouse_source_walkthrough.md). Các mục cũ được giữ anchor tương thích hoặc có điều hướng về mục canonical khi thay bố cục; tách/hợp nhất không đồng nghĩa xóa đường đọc cũ.

## 5. Điều kiện chốt topic và phần runtime còn chờ

### Nội dung và review độc lập

Trước review phải có toàn scope/hash, ledger nguồn, kết quả gate/guard tests và bằng chứng preflight. Agent reviewer mới chỉ đọc/review toàn inventory, source/lab/code và các ảnh hưởng liên quan; tác giả sửa finding rồi cùng agent kiểm tra lại trên hash mới. Chưa có reviewer thì giữ “sẵn sàng review/chưa chấp nhận”, không tự chuyển thành accepted. Theo [quy trình](../contributing.md#review-oc-lap-sau-moi-topic-lon).

Mỗi finding ghi vị trí/rule/tác động/bằng chứng và điều kiện sửa. Những thiếu sót giải thích/nguồn/SQL/code có thể sửa trong repo không được gọi runtime_pending để né review. `accepted_docs` chỉ có thể được reviewer ghi khi không còn finding chặn, không tự nâng metadata file hay hoàn tất runtime.

### Runtime pending có điều kiện tiếp tục

| Nhóm | Môi trường/bằng chứng đang thiếu | Hành động khi đủ điều kiện |
|---|---|---|
| Native SQL/type/index/state/mutation/TTL/access/restore | S01–S06 đã đạt; chưa thử mọi inline SQL/type/driver và lifecycle variant | Mở rộng theo claim/manifest thực, không suy cả bài đạt từ một fixture |
| Replica/Keeper/ACK/queue | C01–C03 có output; C04–C05 cần proxy/queue/failure model và quyền chỉ trên lab | Fault có recovery/đối soát; không coi bounded timeout là rollback hoặc lost-ACK proof |
| TLS/mọi access path/upgrade | CA/cert/identity fixtures, from/to build + backup chain | C06–C07 và deny/restore/compatibility theo scope thực |
| Performance/JOIN spill/codec IO | Data distribution/hardware/cache/concurrency/settings cụ thể | So EXPLAIN/byte/CPU/RAM/IO/latency; giữ invariants và stop conditions |
| Pipeline người dùng | Manifest SQL Server/connector/JAR/driver/DDL, workload/cohort và staging đại diện | Fault/reconcile E01–E24 phù hợp; nghiệm thu p95 ≤10 giây riêng tại T04 |

Owner triển khai là tác giả T01/agent chính; reviewer xác minh bằng chứng khi có. Nếu thiếu runtime bên ngoài sau khi nội dung được reviewer chấp nhận, có thể chuyển T02 theo kế hoạch, giữ T01 chưa hoàn thành. Không mở quyền hệ thống/khởi động dịch vụ production hay dựng số đo giả để lấp ô này.

## 6. Hồ sơ bằng chứng hiện tại

- Source-reading: có tag/commit và các symbol/branch đã đọc tại [walkthrough](clickhouse_source_walkthrough.md); chưa debug/build runtime.
- Lab code/config: 7 SQL fixtures, runner không reset/xóa evidence, Compose 2 replicas/3 voters; runner Keeper riêng luôn cố phục hồi và đối soát unknown write.
- Runtime: `artifacts/runs/t01-runtime-2026-12-10-r3/result.json` là lần cuối đạt 7 SQL fixtures/C01, hash đầu vào và teardown stack cũ lưu trong `artifacts/worklogs/T01_clickhouse/final_sql_execution.json`; `t01-keeper-faults-2026-12-10-r3/result.json` đạt C02/C03 trên stack r2. C03 ghi `timeout_unknown`, sau recovery id lỗi có count0 trên cả hai replica, không retry; known writes count3/sum70. Không suy timeout luôn rollback. Preflight và mọi lần thất bại vẫn giữ nguyên.
- Source verification, review và gate mới nhất được cập nhật trong hồ sơ review thực; không dùng baseline gate của lượt trước để xác nhận nội dung vừa sửa. Reviewer `/root/review_clickhouse_t01` đã chấp nhận nội dung sau F01–F03 và delta runtime sau F04–F06. Phần runtime còn thiếu và năng lực người học chưa được nghiệm thu.

### Hồ sơ review T01

Inventory: `artifacts/worklogs/T01_clickhouse/inventory.json`; ledger khẳng định/vị trí tham chiếu: `claims.json`; 89 legacy heading IDs: `legacy_anchors.json` cùng thư mục. Ledger không tự cấp verified cho bài. Gate trước runtime: 23 tests quality/runner +44 tests mô hình CDC, validator 407 docs/21 topics với 463 cảnh báo baseline và build strict đạt. Gate mới/hash sau runtime lưu riêng để phân biệt với snapshot cũ; production p95 vẫn chưa được đo.

Report review nội dung vòng 3: `artifacts/reviews/T01_clickhouse/2026-12-10-r3/review.json`; manifest/trạng thái cuối vòng 4: `artifacts/reviews/T01_clickhouse/2026-12-10-r4/`. F01 sửa trạng thái source-reading/runtime, F02 sửa nghĩa uniqArray và thêm phản ví dụ, F03 đưa legacy anchors về đúng mục canonical. Reviewer đọc đủ scope và tự đối chiếu nguồn quan trọng; source review, lab output và file metadata vẫn là các trục riêng. `accepted_docs` không đóng topic khi các phép thử runtime bắt buộc còn chờ.

Review runtime r6: `artifacts/reviews/T01_clickhouse/2026-12-11-r6/review.json`, xác nhận 59 hash và đóng F04–F06: không suy health probe của r2 vào r1, sửa trace DDLWorker/config so với Keeper persistent entries, và thống nhất trạng thái S02 trong bài tình huống. Gate sau sửa lưu tại `artifacts/worklogs/T01_clickhouse/runtime_recheck_gates.json`; 30 tests quality/runner +44 tests mô hình CDC đạt trong `runtime_gates.json`. Validator/build strict đạt, 463 cảnh báo baseline vẫn còn. Bắt đầu T02 theo kế hoạch; T01 giữ các ca runtime còn chờ, không tự nâng topic thành hoàn tất.

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [ClickHouse cluster internals — routing, replication, Keeper và ranh giới ACK](clickhouse_cluster_internals.md)
- [ClickHouse Table Engines](clickhouse_engines.md)
- [ClickHouse Functions & Aggregate Combinators](clickhouse_functions.md)
- [ClickHouse Fundamentals](clickhouse_fundamentals.md)
- [ClickHouse Data Ingestion & Formats](clickhouse_ingestion_formats.md)
- [ClickHouse internals lab — dự đoán, quan sát và giải thích](clickhouse_internals_lab.md)
- [ClickHouse lifecycle — MV, mutation, TTL và trạng thái đã xóa](clickhouse_lifecycle_internals.md)
- [ClickHouse Operations](clickhouse_operations.md)
- [ClickHouse Performance Optimization](clickhouse_performance.md)
- [ClickHouse Production Patterns](clickhouse_production.md)
- [ClickHouse Query Execution Internals & Troubleshooting](clickhouse_query_execution.md)
- [ClickHouse — phân tích hành vi và lựa chọn giải pháp](clickhouse_reasoning_cases.md)
- [ClickHouse Security & Access Control](clickhouse_security.md)
- [ClickHouse source walkthrough — một write và một read trên release cố định](clickhouse_source_walkthrough.md)
- [ClickHouse SQL & Data Types](clickhouse_sql.md)
- [ClickHouse storage internals — từ dòng dữ liệu đến part, mark và merge](clickhouse_storage_internals.md)
- [ClickHouse write path — ACK, retry, merge và replication](clickhouse_write_consistency.md)
- [Glossary ClickHouse](glossary.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
