---
title: "ClickHouse — lộ trình internals, Feynman và nghiệm thu T01"
topic: clickhouse
level: mixed
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "T01: MergeTree self-managed; default và source đối chiếu v25.8.1.5101-lts; Cloud chỉ đối chiếu kiến trúc; production manifest chưa xác nhận"
source_count: 0
---

# ClickHouse — lộ trình hiểu internals theo Feynman

> Thuật ngữ: [Glossary](glossary.md) · Phương pháp: [khung I01–I16](../learning_framework.md) · Điều phối: [kế hoạch toàn kho](../MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap).

## 1. Lộ trình này dành cho ai và dẫn tới đâu

**Đầu vào:** biết lập trình, biết SQL cơ bản (`SELECT`, `WHERE`, `GROUP BY`), phân biệt được RAM và đĩa. Không cần biết ClickHouse hay hệ phân tán.

**Đầu ra:** sau lộ trình, bạn tự làm được những việc sau trên một bài toán **chưa có lời giải sẵn**:

1. Lần một lần ghi và một lần đọc qua từng cấu trúc dữ liệu: part, granule, mark, block nén, Keeper. Kể cả khi crash hay mất ACK ở giữa.
2. Chọn engine, sorting key, partition và kiểu dữ liệu theo **ý nghĩa** của số liệu (lịch sử, mới nhất, tổng hợp).
3. Dự đoán một thay đổi (key, batch, index, số replica) chuyển chi phí đi đâu, và chọn phép đo có thể **bác bỏ** dự đoán đó.
4. So ít nhất hai phương án, chọn có điều kiện, và nêu điều gì sẽ khiến bạn đổi quyết định.

Mọi bài dùng chung một bộ dữ liệu ví dụ (tenant, đơn hàng, sự kiện) để kiến thức nối liền nhau. Mọi default được ghi kèm phiên bản và link tới file source ở tag **v25.8.1.5101-lts** (một số chỗ có số dòng cụ thể).

## 2. Đường học

| Mốc | Đọc | Bạn phải tự làm được (không nhìn bài) |
|---|---|---|
| **0. Chạm tay** | [Fundamentals §11](clickhouse_fundamentals.md#11-thu-tren-may-cua-ban-tuy-chon) | Tạo bảng, insert hai lần, đọc `system.parts`, giải thích tên part |
| **1. Mô hình** | [Fundamentals](clickhouse_fundamentals.md), [SQL/types](clickhouse_sql.md) | Giải thích 4 ý tưởng tạo tốc độ cùng cái giá của từng ý tưởng; chọn kiểu cho tiền, thời gian, NULL; chỉ ra một workload **không** hợp |
| **2. Lưu trữ và đọc** | [Storage](clickhouse_storage_internals.md), [query execution](clickhouse_query_execution.md), [performance](clickhouse_performance.md) | Vẽ part → granule → mark → block nén; ước lượng RAM của GROUP BY; dự đoán skip index có giúp không |
| **3. Nghĩa của dữ liệu** | [Engines](clickhouse_engines.md), [functions](clickhouse_functions.md), [lifecycle](clickhouse_lifecycle_internals.md) | Dự đoán kết quả trước, sau merge và với `FINAL`; giải thích vì sao MV không tự sửa; phân biệt mergeable với idempotent |
| **4. Đường ghi** | [Write path](clickhouse_write_consistency.md), [ingestion](clickhouse_ingestion_formats.md) | Chỉ ra OK xác nhận mốc nào với từng cấu hình; thiết kế retry không trùng; nêu các default lặng lẽ đổi dữ liệu |
| **5. Nhiều máy và vận hành** | [Cluster](clickhouse_cluster_internals.md), [operations](clickhouse_operations.md), [security](clickhouse_security.md) | Dự đoán ghi và đọc khi mất từng thành phần; chứng minh RTO bằng restore; viết bộ deny test |
| **6. Kiểm chứng** | [Source walkthrough](clickhouse_source_walkthrough.md), [lab](clickhouse_internals_lab.md), [số đo tham chiếu](clickhouse_measurements.md) | Chỉ ra dòng code của một hành vi; chạy một fixture với dự đoán ghi trước; nói được độ lớn của từng đánh đổi (gấp 2 hay gấp 100) và đại lượng nào đáng tin |
| **7. Ra quyết định** | [Reasoning cases](clickhouse_reasoning_cases.md), [production](clickhouse_production.md) | Giải tình huống A–D và capstone theo khuôn 8 bước; đổi một ràng buộc rồi tự phân tích lại |

**Vòng học ở mỗi mốc (Feynman):** đọc → đóng bài, tự giảng cho người chưa biết → gạch dưới chỗ không giải thích được → đọc lại đúng mục → viết lại → làm câu hỏi cuối bài **trước** khi mở đối chiếu → tự tạo một biến thể. Lưu bản giải thích đầu, chỗ vướng và bản đã sửa. Một bài giảng trôi chảy hay việc nhớ tên thuật ngữ chưa phải bằng chứng đã hiểu.

Nếu bạn đang làm pipeline của dự án, học tiếp [SQL Server 2022 → CDC/Debezium → Kafka → Flink → JDBC/HTTP 8123](../data_pipeline/roadmap.md). Mục tiêu **p95 từ commit tới query thấy ≤ 10 giây** chưa được đo; cách lập ngân sách độ trễ nằm ở [production §3.2](clickhouse_production.md#32-ngan-sach-o-tre-cho-p95-10-giay).

## 3. Ma trận I01–I16

"Có nội dung" là phạm vi bài viết. Nó khác với kiểm chứng nguồn, kết quả chạy thật và review độc lập; bốn trục này không gộp thành một dấu hoàn thành.

| ID | Bài chính | Nội dung đã có | Còn thiếu để nghiệm thu runtime hoặc triển khai |
|---|---|---|---|
| I01 bài toán và ranh giới | [Fundamentals §3](clickhouse_fundamentals.md#3-khi-nao-nen-va-khong-nen-chon-clickhouse), [cases D](clickhouse_reasoning_cases.md) | OLAP/OLTP theo cơ chế; bảng hợp hay không hợp; so với hệ khác | Workload, query và SLO thật của dự án |
| I02 mô hình và thuật ngữ | [Glossary](glossary.md), [SQL](clickhouse_sql.md), [engines](clickhouse_engines.md) | Đơn vị dữ liệu; kiểu; NULL; thời gian; 4 nghĩa của số liệu | Round-trip kiểu qua driver thật |
| I03 kiến trúc | [Cluster §1](clickhouse_cluster_internals.md#1-bon-vai-tro-va-ba-chuc-nang-khong-thay-the-nhau), [fundamentals §8](clickhouse_fundamentals.md#8-nhieu-may-shard-replica-va-keeper) | Shard, replica, initiator, Keeper; control và data plane; SharedMergeTree | Topology thật; Cloud runtime ngoài phạm vi |
| I04 cấu trúc dữ liệu | [Storage §2–3](clickhouse_storage_internals.md#2-sau-on-vi-can-phan-biet), [query §2](clickhouse_query_execution.md#2-group-by-ben-trong-hash-table-chuyen-biet) | File part; định dạng block nén; mark (2 offset, file lưu thêm số dòng); stream của Nullable/LowCardinality; hash table theo kiểu khóa; two-level 256 ngăn | Xem file và I/O trực tiếp trên binary |
| I05 đường đi yêu cầu | [Write §2–6](clickhouse_write_consistency.md#2-sau-moc-cua-mot-lan-ghi), [source §2–4](clickhouse_source_walkthrough.md#2-uong-ghi-mergetree-tren-mot-node) | Ghi qua consume → split → sort → commit, có trích code; điểm commit Keeper; đọc qua chọn mark range | Trace query ID → part → log trên runtime |
| I06 thuật toán | [Source §4–5](clickhouse_source_walkthrough.md#4-uong-oc-chon-granule-bang-primary-index), [storage §7.2](clickhouse_storage_internals.md#72-chon-part-nao-e-merge), [performance](clickhouse_performance.md) | Binary search và exclusion search; merge selector; Replacing tie-break; JOIN; skip index; S01/S04 đã chạy; [số đo E3, E5–E7, E9](clickhouse_measurements.md) trên một node | Dữ liệu lệch thật, tải đồng thời, cache lạnh |
| I07 vòng đời | [Lifecycle](clickhouse_lifecycle_internals.md) | MV; backfill; mutation (hardlink); lightweight DELETE/UPDATE; TTL; tombstone; S02/S03 đã chạy | Độ trễ TTL nền; lightweight DELETE/UPDATE; xóa trong backup |
| I08 tính đúng | [Engines](clickhouse_engines.md), [write §3, §5](clickhouse_write_consistency.md#3-ghi-ong-bo-vao-mergetree), [lifecycle](clickhouse_lifecycle_internals.md) | Phạm vi atomic; dedup; version; mergeable và idempotent; default lặng lẽ đổi dữ liệu | Các thứ tự xen kẽ đồng thời; mất ACK (C04) |
| I09 phân tán | [Cluster](clickhouse_cluster_internals.md) | Hai loại quorum; default của Keeper; readonly; chọn replica khi đọc; DDL; C01–C03 đã chạy | C04–C05; nhiều shard; chia mạng |
| I10 tài nguyên | [Query §2.4](clickhouse_query_execution.md#24-mo-hinh-ram-va-spill), [performance §7](clickhouse_performance.md#7-memory-parallelism-settings), [production §7](clickhouse_production.md#7-cost-optimization) | Mô hình RAM; ngưỡng spill; mô hình bắt kịp; [số đo E1, E2, E4](clickhouse_measurements.md) cho batch, async insert, RAM của GROUP BY và spill | Tải đồng thời nhiều query; giải thích RAM đỉnh khi spill (E4); storage chậm |
| I11 khôi phục | [Operations §4](clickhouse_operations.md#4-backup-recovery), [storage §10](clickhouse_storage_internals.md#10-crash-giua-chung-thi-sao) | Crash từng bước; `broken-on-start`; không fsync; quy trình chứng minh RTO; S06 đã chạy | Mất điện, mất đĩa; RPO/RTO đại diện |
| I12 bảo mật | [Security](clickhouse_security.md) | Đường đi query; default nguy hiểm của row policy; SQL SECURITY; TLS mọi đường; deny test; S05 đã chạy | C07: TLS, view, remote, dictionary |
| I13 quan sát | [Query §7](clickhouse_query_execution.md#7-chan-oan-oc-nhieu-hay-xu-ly-nang), [operations §6–7](clickhouse_operations.md#6-system-tables-observability) | Bảng triệu chứng hai giả thuyết; metric cảnh báo đã kiểm tra tên; probe end-to-end | Dashboard và output từ manifest thật |
| I14 phiên bản | [Operations §7](clickhouse_operations.md#7-monitoring-prometheus-grafana), [source §1](clickhouse_source_walkthrough.md#1-pham-vi-va-quy-tac) | Tag cố định; `compatibility`; rolling upgrade; rollback thật | C06; downgrade chưa chứng minh |
| I15 tích hợp | [Ingestion](clickhouse_ingestion_formats.md), [production §3–5](clickhouse_production.md#3-kafka-clickhouse-pipeline) | Batch; format; JDBC/HTTP; kiến trúc 3 bảng cho CDC; ngân sách độ trễ; dbt/BI/Spark | Manifest adapter; p95 thật |
| I16 thí nghiệm và source | [Source](clickhouse_source_walkthrough.md), [lab](clickhouse_internals_lab.md) | Trích code ở tag cố định; 7 SQL fixture cùng C02/C03 có output thật | Debugger trace; C04–C07; bài làm của người học |

## 4. Inventory: mọi bài gốc và trang chính

<span id="roadmap-tong-hop-kien-thuc-clickhouse-co-ban-en-nang-cao"></span>
<span id="cau-truc-thu-muc"></span>
<span id="muc-luc"></span>
<span id="bo-sung-2026-06-lap-gap-chuyen-gia-4-cum"></span>
<span id="chu-thich-trang-thai"></span>
<span id="quick-reference-clickhouse-vs-alternatives"></span>
<span id="clickhouse-architecture-overview"></span>
<span id="mergetree-engine-family"></span>

| Bài | Vai trò | Lần viết lại 2026-12-24 |
|---|---|---|
| [Fundamentals](clickhouse_fundamentals.md) | Nhập môn, thực hành đầu tiên | Thêm phép tính bằng tay, file part, index thưa, bảng chọn công nghệ |
| [SQL/types](clickhouse_sql.md) | Kiểu, NULL, thời gian, grain | Khoảng giá trị; default lặng lẽ; bẫy JOIN và ROLLUP |
| [Storage](clickhouse_storage_internals.md) | Part, granule, mark, block nén, merge | Định dạng byte; vòng đời part; merge selector; crash |
| [Write path](clickhouse_write_consistency.md) | ACK, dedup, replication | Sáu mốc ACK; `block_id`; đường đi qua Keeper; bảng lỗi |
| [Query execution](clickhouse_query_execution.md) | Pipeline, GROUP BY, JOIN | Hash table theo kiểu khóa; two-level; ngưỡng spill; build side |
| [Engines](clickhouse_engines.md) | Chọn engine theo nghĩa dữ liệu | Tie-break theo code; `is_deleted`; bốn bẫy |
| [Functions](clickhouse_functions.md) | State, combinator, độ chính xác | Thuật toán của `uniq` và `quantile`; mergeable và idempotent |
| [Performance](clickhouse_performance.md) | Key, skip index, projection, MV | Quy trình đo bác bỏ được; projection và delete |
| [Lifecycle](clickhouse_lifecycle_internals.md) | MV, mutation, TTL, tombstone | Hardlink; `_row_exists`; patch part; GDPR |
| [Ingestion](clickhouse_ingestion_formats.md) | Batch, format, lỗi parse | Mô hình độ trễ batch; default nguy hiểm |
| [Cluster](clickhouse_cluster_internals.md) | Keeper, replica, đọc và ghi phân tán | Default của Keeper; readonly; chọn replica |
| [Operations](clickhouse_operations.md) | Chẩn đoán, backup, nâng cấp | Quy trình RTO; metric cảnh báo; rollback |
| [Security](clickhouse_security.md) | Quyền, row policy, TLS | User không có policy thấy mọi dòng; deny test |
| [Production](clickhouse_production.md) | Bài tổng hợp đầu-cuối | Kiến trúc 3 bảng; ngân sách độ trễ; capstone |
| [Reasoning cases](clickhouse_reasoning_cases.md) | Luyện ra quyết định | Thêm tình huống D (chọn công nghệ) |
| [Source walkthrough](clickhouse_source_walkthrough.md) | Đọc code ở tag cố định | Trích code thật cho ghi, đọc, Replacing |
| [Lab](clickhouse_internals_lab.md) | Fixture có dự đoán và output thật | Bảng fixture → bài cơ chế; Feynman mới |
| [Số đo tham chiếu](clickhouse_measurements.md) | Độ lớn của các trade-off trên một node | **Mới 2026-12-24**: E0–E9 và E4b chạy thật (lần r3), có chỗ bác bỏ bài viết (`null_as_default` với JSON số, mức tăng RAM theo luồng, spill, FINAL so với argMax) |
| [Glossary](glossary.md) | Tra cứu | Thêm thuật ngữ internals, link tới mục giải thích |

Inventory gốc của 16 tài liệu trước T01 (hash trước khi sửa) lưu ở `artifacts/worklogs/T01_clickhouse/inventory.json`. Cả 89 legacy anchor trong `legacy_anchors.json` cùng 89 mục đích của chúng được giữ lại, và đã kiểm tra trên site build ngày 2026-12-24.

## 5. Phần runtime còn chờ

| Nhóm | Đang thiếu | Hành động khi đủ điều kiện |
|---|---|---|
| SQL/type/index/state/mutation/TTL/access/restore | S01–S06 đạt; chưa thử mọi ví dụ inline, driver, lightweight DELETE/UPDATE | Mở rộng fixture theo từng khẳng định; ví dụ ở [lab §6](clickhouse_internals_lab.md#6-tu-giang-va-bai-chuyen-giao) |
| Replica/Keeper/ACK/queue | C01–C03 có output; C04–C05 cần proxy và mô hình lỗi | Fault có phục hồi và đối soát; timeout không phải bằng chứng rollback |
| TLS, mọi đường quyền, nâng cấp | CA, cert, identity; build nguồn và đích; chuỗi backup | C06–C07 với deny test đúng mã lỗi |
| Performance, JOIN, spill, codec, I/O | Một node, dữ liệu tổng hợp, cache nóng đã đo ([E0–E9](clickhouse_measurements.md)); còn thiếu phân bố lệch thật, tải đồng thời, cache lạnh, storage chậm, nhiều node | So EXPLAIN, byte, CPU, RAM, I/O, latency; có điều kiện dừng |
| Pipeline dự án | Manifest SQL Server, connector, JAR, driver, DDL; staging đại diện | Fault và đối soát E01–E24; nghiệm thu p95 ≤ 10 giây riêng ở T04 |

Không mở quyền hệ thống, khởi động dịch vụ production hay dựng số đo giả để lấp ô này.

## 6. Hồ sơ nghiệm thu

Mục này dành cho người review. Người học có thể bỏ qua.

### Trạng thái hiện tại

- **Viết lại 2026-12-24.** 17 bài được viết lại theo văn phong dễ hiểu hơn và bổ sung tầng cài đặt. Bài lab sửa phần mở đầu, phần Feynman và thêm ghi chú ở mục 1; hồ sơ chạy giữ nguyên. Mọi default mới được đối chiếu với source v25.8.1.5101-lts trước khi viết.
- **Review độc lập r8 (2026-12-24).** Kết quả `accepted_docs` của vòng r6 (bên dưới) chỉ áp dụng cho **bản trước khi viết lại**. Bản viết lại được một reviewer độc lập mới review theo [quy trình](../contributing.md#review-oc-lap-sau-moi-topic-lon): lần đầu `changes_requested` (3 P1, 16 P2: F01–F19). Lần kiểm tra lại xác nhận F01–F19 đã sửa, nhưng nêu thêm N1 (P1) cùng N2, N3 (P2) do lần sửa gây ra. Cả ba đã được sửa, và lần kiểm tra cuối (recheck 2) của cùng reviewer kết luận **`accepted_docs`**: không còn finding chặn nghiệm thu nội dung. Topic **chưa** ở mức `accepted`, vì runtime C04–C07, debugger trace và p95 production còn chờ (mục 5). Kết luận này không tự chuyển file nào sang `verified`. Hồ sơ: `artifacts/reviews/T01_clickhouse/2026-12-24-r8/` (`review.json`, `recheck_review.json`, `recheck2_review.json` và các manifest).
- **Thay đổi sau review r8 (2026-12-24):** thêm [số đo tham chiếu](clickhouse_measurements.md) và sửa các khẳng định bị số đo bác bỏ: `input_format_null_as_default = 0` không chặn `null` ở cột số trong JSON (ingestion, SQL, lab); mô hình RAM của GROUP BY theo luồng và spill (query); FINAL so với argMax chỉ đúng cho bộ dữ liệu đã đo (engines). Kèm runner `labs/run_bench.py` và test `scripts/tests/test_clickhouse_bench.py`. Review delta r9 trả `changes_requested` (2 P1: query condition cache làm sai E7; tiền đề sai về `numbers_mt` ở E4); đã sửa runner, đo lại thành r3 (thêm E4b), viết lại diễn giải. Lần kiểm tra lại của cùng reviewer kết luận **`accepted_docs`** (một P2 nhỏ về số part ở E1 đã sửa). Hồ sơ: `artifacts/reviews/T01_clickhouse/2026-12-24-r9/`.
- **Gate:** build `mkdocs --strict` đạt và 30 unit test đạt sau khi viết lại. `scripts/Test-Docs.ps1 -Strict` chưa chạy được trên máy biên soạn vì thiếu PowerShell 7.
- **Metadata:** mọi bài giữ `in_review`, chưa cấp `last_verified`.

### Bằng chứng runtime (không đổi khi viết lại)

- **Source-reading:** tag và commit ở [source walkthrough](clickhouse_source_walkthrough.md); chưa có debugger hay build runtime.
- **Lab:** 7 SQL fixture, runner không reset hay xóa bằng chứng, Compose 2 replica và 3 Keeper voter.
- **Runtime:** `artifacts/runs/t01-runtime-2026-12-10-r3/result.json` là lần cuối đạt 7 fixture và C01. Hash đầu vào và log dừng stack cũ ở `artifacts/worklogs/T01_clickhouse/final_sql_execution.json`. `t01-keeper-faults-2026-12-10-r3/result.json` đạt C02/C03 trên stack r2: C03 ghi `timeout_unknown`; sau phục hồi, id lỗi có count 0 trên cả hai replica, không retry; các lần ghi đã biết có count 3, tổng 70. Không suy ra timeout luôn là rollback. Preflight và mọi lần thất bại được giữ nguyên.

### Lịch sử review trước khi viết lại

Inventory `artifacts/worklogs/T01_clickhouse/inventory.json`; ledger khẳng định `claims.json`; 89 legacy heading ID `legacy_anchors.json` cùng thư mục. Gate trước runtime: 23 test chất lượng và runner cộng 44 test mô hình CDC, validator 407 docs / 21 topic với 463 cảnh báo baseline, build strict đạt.

Review nội dung vòng 3: `artifacts/reviews/T01_clickhouse/2026-12-10-r3/review.json`; manifest và trạng thái cuối vòng 4: `artifacts/reviews/T01_clickhouse/2026-12-10-r4/`. F01 sửa trạng thái source-reading và runtime; F02 sửa nghĩa `uniqArray` và thêm phản ví dụ; F03 đưa legacy anchor về đúng mục.

Review runtime r6: `artifacts/reviews/T01_clickhouse/2026-12-11-r6/review.json`, xác nhận 59 hash và đóng F04–F06 (không suy health probe của r2 sang r1; sửa trace DDLWorker và config so với entry Keeper còn lưu; thống nhất trạng thái S02 trong bài tình huống). Gate sau sửa ở `artifacts/worklogs/T01_clickhouse/runtime_recheck_gates.json`; 30 test chất lượng và runner cộng 44 test mô hình CDC đạt trong `runtime_gates.json`.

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
