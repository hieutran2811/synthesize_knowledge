---
title: "Backlog bảo trì nội dung"
topic: governance
level: mixed
review_status: in_review
content_updated: 2026-12-11
last_verified: 2026-08-10
version_scope: "Baseline lịch sử 2026-08-10; audit và kế hoạch triển khai ngày 2026-12-10"
source_count: 1
---

# Backlog bảo trì nội dung

Backlog này theo dõi chất lượng và khả năng duy trì, không dùng số lượng file mới làm thước đo tiến độ.

## Kế hoạch bổ sung toàn dự án và review độc lập

**Phạm vi kế hoạch ngày 2026-12-10:** hoàn thiện 21 chủ đề hiện có theo [rule](rule.md), [I01–I16](learning_framework.md) và [mẫu bài internals](internal_article_template.md). “Đầy đủ” nghĩa là mọi cơ chế, bài hiện có và chiều áp dụng trong phạm vi đã công bố đều có nơi giải thích, bằng chứng và điều kiện nghiệm thu; không hứa bao phủ mọi tính năng của mọi phiên bản. Bắt đầu bằng ClickHouse và chuỗi dữ liệu đang sử dụng, rồi mở rộng sang các nền tảng liên quan. Mỗi topic lớn phải qua **một agent reviewer độc lập** trước khi được chấp nhận.

Đây là kế hoạch thực hiện, chưa phải thông báo đã bổ sung xong 21 chủ đề. [Audit bên dưới](#ra-soat-rule-ngay-2026-12-10) là baseline 404 tài liệu, 325 phạm vi chưa xác định, 77 ứng viên thiếu nguồn và 71 bài lớn; các số này là ảnh chụp audit, không tự thay bằng số 0 khi có thêm nội dung. Không áp thời hạn giả khi chưa kiểm kê độ khó, nguồn và môi trường cho từng topic.

### M0 — Chuẩn bị trước chủ đề đầu tiên

- [ ] Tạo danh sách toàn bộ file hiện có theo topic; với mỗi file ghi giữ/sửa/tách/hợp nhất/chuyển canonical, lý do, các chiều Ixx và bằng chứng cần bổ sung. Mọi file phải được xử lý hoặc ghi rõ lý do không áp dụng; không chỉ chọn vài bài mới để review.
- [ ] Lập sổ khẳng định cần kiểm chứng: đường dẫn/mục, nội dung khẳng định, nguồn chính thức, release/edition/topology, ngày đối chiếu và phép thử nếu cần. Ưu tiên correctness, durability, ordering, retry, bảo mật, default và giới hạn; số URL không thay sổ này.
- [ ] Chọn một baseline lab có version/image digest/JAR/config cụ thể và phạm vi reference riêng. Manifest của hệ thống người dùng vẫn để chưa xác nhận ở chỗ chưa có dữ kiện; không coi baseline lab là cấu hình production.
- [ ] Kiểm tra khả năng chạy Python/PowerShell, build và môi trường lab. Lần audit trước Docker daemon không khả dụng; kiểm tra lại khi thực hiện, không mặc định đã hết trở ngại hoặc tự sửa máy/dịch vụ production.
- [ ] Chuẩn bị hồ sơ bằng chứng và review theo [quy trình agent](contributing.md#review-oc-lap-sau-moi-topic-lon): file/hash, nguồn, lệnh/kết quả, agent ID, finding và lần kiểm tra lại. Giữ nguyên mọi chỉnh sửa đang có của người dùng; không yêu cầu commit mới chỉ để đóng băng bản review.

P0/P1 mới phát hiện được sửa ngay trong phạm vi bị ảnh hưởng, kể cả topic đang nằm cuối hàng đợi. Chưa mở thêm topic thư mục mới khi còn P0/P1 cùng lĩnh vực; kiến thức Debezium/Flink tiếp tục có trang chính trong `data_pipeline`, không nhân bản sang một cây tài liệu mới chỉ để đủ tên công nghệ.

### Thứ tự thực hiện và phạm vi từng topic lớn

Thứ tự dưới đây là mặc định thực hiện tuần tự. Mỗi hàng là một topic lớn và có **review riêng ngay khi hoàn tất bản biên soạn**, không đợi hết một đợt. Các bài nền chưa sửa vẫn có thể được liên kết như prerequisite, với trạng thái cần rà đã công bố; thứ tự triển khai không bắt người học bỏ qua kiến thức đầu vào.

| Đợt / ID | Topic lớn | Các batch phải hoàn thiện | Bằng chứng thực hành trọng tâm | Trạng thái |
|---|---|---|---|---|
| 1 / T01 | [ClickHouse](clickhouse/roadmap.md) | 8 bài cũ đã viết lại; storage/index/codec, projection/skip index, plan/JOIN/spill; MV/state/TTL/mutation; ACK/dedup/replacement; cluster/Keeper/restore; quyền và Cloud/self-managed | Source walkthrough; S01–S06/C01 đã chạy, C02/C03 có recovery/đối soát; phản ví dụ latest-state aggregate | viết lại toàn topic ngày 2026-12-24; review độc lập r8 kết luận accepted_docs sau hai vòng sửa; C04–C07/production p95 còn pending |
| 1 / T02 | [SQL Server](sqlserver/roadmap.md) | SQL Server 2022 là profile người dùng; buffer/WAL/recovery, page/index/planner, lock/latch/isolation, CDC/cleanup, HA/DR, JDBC/types, quyền và quan sát; tách bài 2025 khỏi bảo đảm 2022 | Theo COMMIT → log/CDC; plan/IO, tranh chấp transaction, retention gap và backup/restore trên lab | Viết lại từ 2026-12-24 theo văn phong đã duyệt: 15 bài, glossary, roadmap và bài tình huống suy luận mới. Lab L0–L17 trên 2022 CU28 (L16 trên 2025 CU11; L17 đo kiểu tham số từ Java bằng mssql-jdbc 12.10.2); một số đo khác Microsoft Learn (grow log 64 MB trên log nhỏ tạo 4 VLF). Review độc lập r1 → kiểm lại 2 lần → **accepted_docs** (`artifacts/reviews/T02_sqlserver/2026-12-24-r1/`). Còn runtime_pending: Debezium khi offset hết hạn, AG/FCI/log shipping, `Test-Docs.ps1 -Strict` (cần PowerShell 7). Khóa học tương tác 8 chương `interactive/sqlserver/` (engine dùng chung `interactive/engine/`) đã dựng 2026-12-25 và đạt `accepted_docs` ở review độc lập r2 (roadmap §6). Hibernate chạy thật đã đo 2026-12-25 trong lab J12 của topic Java.
| 1 / T03 | [Kafka](kafka/roadmap.md) | Broker/controller, log/segment/index/compaction, producer batching/idempotence/transaction, ISR/ACK, consumer assignment/offset/rebalance, Connect, Streams/ksqlDB/schema và vận hành | Mất ACK/retry, giảm ISR, rebalance/restore, retention/compaction và schema; phân biệt transaction Kafka với sink ngoài | Đang làm (2026-12-30): đợt K1 viết lại architecture, producers, consumers theo Kafka 4.4.0; lab K1–K12 chạy thật (`artifacts/runs/t03-lab-2026-12-29-r5`). Đợt K2 viết lại storage, replication, cluster operations; lab cụm K13–K23 (1 controller + 3 broker, `artifacts/runs/t03-cluster-2026-12-30-r1`…`-r3`). Đợt K3 viết lại Connect, Kafka Streams, Schema Registry, ksqlDB; lab hệ sinh thái K24–K37 (Connect + Debezium 3.8 trên Postgres 17, Streams 4.4, Schema Registry và ksqlDB 8.4.1, `artifacts/runs/t03-eco-2026-12-30-r1`…`-r3`). Đợt K4 viết lại production và event-driven architecture; lab vận hành K38–K41 (SASL/SCRAM + ACL, cấu hình động, giới hạn kích thước, key nóng; `artifacts/runs/t03-ops-2026-12-30-r1`). Tổng quan, roadmap (đường học, ma trận I01–I16, bảng lab), glossary 160 thuật ngữ và bài tình huống suy luận viết lại. Review độc lập r1 (`artifacts/reviews/T03_kafka/2026-12-30-r1/`): `changes_requested` (1 P1, 5 P2), sau kiểm lại lần 1 đạt `accepted_docs`; phần runtime còn chờ ghi trong roadmap. Khóa học tương tác `interactive/kafka` (8 chương) qua review r2 (`artifacts/reviews/T03_kafka/2026-12-30-r2/`): `changes_requested` (8 P2), sau kiểm lại đạt `accepted_docs` |
| 1 / T04 | [Data pipeline](data_pipeline/roadmap.md) | Rà toàn luồng SQL Server CDC → Debezium → Kafka → Flink → JDBC/HTTP 8123 → ClickHouse; bổ sung Debezium queue/snapshot/schema history/query mode, Flink task/state/backend/timer/watermark/checkpoint/shuffle/join/recovery, sink/aggregate/cutover | Manifest, codec/driver round-trip, các ca E01–E24 áp dụng; đối soát update/delete/đổi nhóm; đo **p95 commit → query đúng ≤ 10 giây**, không bỏ mẫu chưa tới; tách catch-up khỏi steady-state | Chờ T01–T03 |
| 2 / T05 | [Linux](linux/roadmap.md) | Process/thread/scheduler, virtual memory/page cache, filesystem/block IO/fsync, network/socket, systemd, quyền, shell/scripts, namespaces/cgroups, performance và recovery | Lần read/write/network; phân biệt CPU/RAM/IO pressure, quan sát giới hạn cgroup và phục hồi dữ liệu lab | Chờ T04 |
| 2 / T06 | [Git](git/roadmap.md) | Object graph/index/refs/reflog/pack/GC; merge/rebase/conflict; branching/review; tag/SemVer/release/hotfix/rollback; nguồn và phạm vi cho 7 file | Repo thử: lần HEAD/index/worktree, conflict, khôi phục commit và tag/release có kiểm chứng; không sửa lịch sử repo đang dùng | Chờ T05 |
| 2 / T07 | [Docker](docker/roadmap.md) | Image/layer/build/cache, runtime/namespaces/cgroups, filesystem/volume/network, Compose, secrets/security/supply chain, CI/CD/observability; bài orchestration trỏ canonical Kubernetes | So image/cache, giới hạn tài nguyên, volume durability và restart/network failure trên stack lab | Chờ T05–T06 |
| 2 / T08 | [Kubernetes](kubernetes/roadmap.md) | API/reconciliation/etcd/scheduler/kubelet, workload lifecycle, CNI/Service/DNS/Ingress, CSI/volume, requests/limits/autoscaling, RBAC, Helm/GitOps và production | Lần một rollout và network request; scheduling/probe/node failure, volume/restore và RBAC deny; lưu điều kiện recovery | Chờ T07 |
| 2 / T09 | [Prometheus/Grafana và observability](prometheus_grafana/roadmap.md) | Chia 42 file thành metrics/TSDB/PromQL, OTel/log/trace/profiling, Grafana/Mimir, SLO/alert/incident/capacity, telemetry governance/cost và các miền ứng dụng; tách bài lớn theo mục tiêu | Bộ dữ liệu có cardinality/reset/missing samples; trace pipeline freshness, alert và hai nguyên nhân cùng triệu chứng; kiểm chứng dashboard/rule bằng fixture và stack phù hợp | Chờ T04 và T08 |
| 2 / T10 | [Security](security/roadmap.md) | Chia 57 file: threat model/crypto/PKI/IAM/AD, app/API/network/cloud, secrets/supply chain/runtime, detection/incident/malware/vulnerability/testing, data/privacy/resilience, governance/program/people/risk/metrics; rà mọi file CTF và chương trình quản trị | Trace authn/authz/TLS và quyền bị từ chối; rotation/restore/incident drill trong lab; case governance có giả định, lựa chọn, bằng chứng kiểm soát và điều kiện thay đổi quyết định | Chờ T08–T09 |
| 3 / T11 | [Java](java/roadmap.md) | Chia 64 file thành OOP/patterns, core/collections/IO/types, JMM/concurrency, classloading/JIT/GC/JVM, modern/native/modules, data/JDBC/JPA, build/test/observability và Spring Framework; xử lý serialization và canonical Spring Boot | Trace allocation/GC, happens-before và concurrency counterexample, IO/JDBC, class loading/JIT; đọc source theo JDK/artifact đã pin và phép đo có môi trường | Ưu tiên được người dùng nâng lên ngay sau T02 (2026-12-24): làn sóng A (JVM, concurrency, virtual thread, collections internals, exceptions, performance, JDBC/JPA, tổng quan, roadmap, glossary) viết lại theo văn phong đã duyệt, ghim JDK 21 (Temurin 21.0.13) kèm khung "Java 11 khác gì". Đợt 1 (5 bài JVM), đợt 2 (concurrency, concurrency nâng cao, virtual thread, collections internals, exceptions) và đợt 3 (performance tuning, JDBC, JPA/Hibernate) xong 2026-12-25 cùng lab J0–J10, J13 (`docs/java/labs/run_lab.py`) và J11–J12 trên SQL Server (`docs/java/labs/run_db_lab.py`); tổng quan, roadmap (đường học 14 mốc, ma trận I01–I16, trạng thái 65 bài, bài tình huống suy luận mới) và glossary (90 thuật ngữ đã rà soát, bảng cũ giữ riêng là chưa rà soát) xong cùng ngày, cùng bài tình huống suy luận. Review độc lập r1 → kiểm lại lần 1: **`accepted_docs`** (2026-12-25, `artifacts/reviews/T11_java/2026-12-25-r1/`); còn chờ JMH, jcstress, async-profiler. Khóa học tương tác "Java từ đầu" (8 chương, `interactive/java/`, chỉ đóng gói 17 bài đã duyệt) review r2 → kiểm lại lần 1: **`accepted_docs`** (2026-12-25, `artifacts/reviews/T11_java/2026-12-25-r2/`); review này cũng sửa chỉ số NPE đầu tiên mất stack trace thành lần thứ 3.073 trong Exceptions và Runtime Data Areas. Làn sóng B (15 bài: generics, lambda, stream, record, sealed, pattern matching, strings, object methods, collections, date/time, I/O, errors, logging, testing, Spring Data JPA) viết lại trong ba đợt ngày 2026-12-25 cùng lab J15–J27 (`run_lab.py`) và J28 Spring Data JPA trên SQL Server (`run_db_lab.py`, Spring Boot 4.2.1); roadmap thêm chặng 2 (mốc 15–29), glossary lên 158 thuật ngữ đã rà soát. Review độc lập r3 (`artifacts/reviews/T11_java/2026-12-25-r3/`): `changes_requested` (5 P1, 25 P2, 41 P3); sửa cùng lần chạy lab r17 (J23–J27); kiểm lại lần 1 thêm một P2 (N1) do bản sửa; kiểm lại lần 2: **`accepted_docs`** (2026-12-25). Còn chờ: Testcontainers, test slice của Spring, ca mất điện của ghi file an toàn, cùng JMH/jcstress/async-profiler. Làn sóng C (26 bài: OOP ×6, enum, lớp lồng, reflection, serialization, Jackson, Bean Validation, module, GraalVM, build tool, HTTP, gRPC, messaging, observability, reactive, design pattern ×6) viết lại trong bốn đợt ngày 2026-12-26 cùng lab J29–J50 (`run_lab.py`; J43 chạy Kafka 4.4.0 và RabbitMQ 4.4.2 thật trong mạng Docker riêng); roadmap thêm chặng 3 (mốc 30–55), glossary lên 262 thuật ngữ đã rà soát (104 thuật ngữ làn sóng C). Review độc lập r4 (`artifacts/reviews/T11_java/2026-12-26-r4/`): `changes_requested` (2 P1, 6 P2, 16 P3); sửa cùng lần chạy lab r31 và r32; kiểm lại lần 1 thêm một P2 (N1) do bản sửa; kiểm lại lần 2: **`accepted_docs`** (2026-12-26). Còn chờ: self-invocation trong Spring thật, gRPC sau load balancer, Kafka exactly-once, Resilience4j theo thời gian thực, cùng JMH/jcstress/async-profiler/Testcontainers. Tiếp theo: chuyển `java/spring` sang T12. |
| 3 / T12 | [Spring Boot](springboot/roadmap.md) | Startup/auto-config/bean lifecycle/proxy, web/transaction/data/messaging/scheduling, thread/resource pools, test/production. **Quyết định 2026-12-24 của người dùng:** Spring Framework (IoC/DI, AOP, security, cloud) chuyển từ `java/spring` về đây; `java/spring/*` chỉ còn trang chuyển hướng giữ anchor cũ | Startup condition report, proxy/transaction self-invocation, rollback/retry/timeout, pool exhaustion, graceful shutdown và integration test | Đang làm (2026-12-28): đợt S1 (`spring_core`, `spring_aop`, `springboot_core`; lab B1–B8, lần chạy `t12-lab-2026-12-28-r4`) và đợt S2 (`springboot_web`, `spring_security` chuyển từ `java/spring`, `springboot_data` gộp transaction và cache; lab B9–B13 trong `labs/webapp`, lần chạy `t12-lab-2026-12-28-r5`) đã viết lại, chưa review. `java/spring/spring_security.md` và `spring_mvc_transaction.md` thành trang chuyển hướng. Đợt S3 (2026-12-29): `springboot_messaging`, `springboot_scheduling` (gộp `@Async` và phần scheduling của `java/spring/spring_cache_scheduling`, nay là trang chuyển hướng), `springboot_testing` viết lại, chưa review; lab B14–B16 trong `labs/asyncapp` (Spring Kafka trên broker Kafka 4.4 nhúng, scheduling/`@Async`/ShedLock, Spring Batch 6) và B17 trong `labs/testapp` (`mvn test`, Testcontainers với SQL Server 2022), lần chạy `t12-lab-2026-12-29-r6` (B15 chạy lại ở r7 vì runner cắt dòng). B17 có bằng chứng Testcontainers chạy thật, mục runtime_pending "Testcontainers" của T11 có thể dẫn sang đây khi review lại topic Java. Đợt S4 (2026-12-29): `springboot_production` viết lại, `spring_cloud` chuyển từ `java/spring` (file cũ thành trang chuyển hướng), chưa review; lab B18–B20 trong `labs/prodapp` (Actuator, Prometheus, graceful shutdown, layer và CDS) và B21 trong `labs/cloudapp` (Spring Cloud 2026.0.1: refresh, LoadBalancer), lần chạy `t12-lab-2026-12-29-r8`. Toàn bộ `java/spring/*` giờ là trang chuyển hướng. Glossary (105 thuật ngữ có link tới mục), roadmap (đường học 12 mốc, ma trận I01–I16, lab) và bài tình huống suy luận A–D đã viết (2026-12-29). Review độc lập r1 (2026-12-29, `artifacts/reviews/T12_springboot/2026-12-29-r1/`): 2 P1 và 6 P2, sửa qua hai lần kiểm lại (lab chạy thêm r9, r10), kết luận **`accepted_docs`**; runtime còn chờ: Kubernetes thật, export trace, AOT cache Java 25, Config Server/Eureka/Gateway, Kafka Streams, `@RetryableTopic`, Quartz, Batch skip/retry/partition, WireMock. Khóa học tương tác `interactive/springboot` (8 chương, phần thử tay theo số đo B1–B21) qua review r2 (`artifacts/reviews/T12_springboot/2026-12-29-r2/`): `accepted_docs`, 5 P2 đã sửa |
| 3 / T13 | [PostgreSQL](postgresql/roadmap.md) | Storage/buffer/WAL/checkpoint, MVCC/vacuum/visibility, index/planner, locking/isolation, partition, replication/slot/HA/PITR, types/JDBC/security/RLS và upgrade | Hai transaction, EXPLAIN/IO, dead tuples/cleanup, replication lag, PITR/restore và tenant access; không sao chép CDC SQL Server sang cơ chế PostgreSQL | Chờ T05 và T12 |
| 3 / T14 | [Redis](redis/roadmap.md) | Encoding/object/memory/event loop, expiration/eviction, persistence/fork/fsync, replication/Sentinel/Cluster, pipeline/Lua/transaction, caching/locks/streams và ranh giới bảo đảm | TTL/eviction, crash/restart/failover, hot key và duplicate delivery; phản ví dụ lock/cache invalidation; pin release thay vì mặc định nhãn trong roadmap đã đúng | Chờ T05 và T10 |
| 3 / T15 | [MongoDB](mongodb/roadmap.md) | BSON/WiredTiger/cache/checkpoint/journal, model/index/planner/aggregation, isolation/transaction, read/write concern, replica election, sharding/balancer, backup/security | Query/index, transaction conflict, failover/lag/concern và restore; migration/sharding skew có đối soát | Chờ T13–T14 |
| 3 / T16 | [Elasticsearch](elasticsearch/roadmap.md) | Analyzer/inverted index/doc values/Lucene segment, refresh/flush/translog/merge, routing/shard/replica/query/aggregation, mapping/cluster/security/tuning | Trace index → search visibility; mapping/analyzer, aggregation error, shard/replica failure và snapshot restore | Chờ T05, T09–T10 |
| 3 / T17 | [RabbitMQ](rabbitmq/roadmap.md) | Protocol/channel/exchange/routing, queue/quorum/persistence, publisher confirm/consumer ACK, credit/prefetch/redelivery, DLX/retry/topology/operations | Confirm mất phản hồi, consumer crash, redelivery, poison message/quorum failure; so semantics với Kafka theo workload | Chờ T03, T05 và T10 |
| 4 / T18 | [WebSocket](websocket/roadmap.md) | HTTP upgrade/frame/TCP/backpressure, server implementations, order/dedup/ACK/resume, auth/origin/rate limit, fan-out/presence/scale; so SSE/polling | Disconnect/reconnect, mất ACK/duplicate, slow client và auth expiry; ghi rõ bảo đảm của protocol so với ứng dụng | Chờ T10, T12 và T14 |
| 4 / T19 | [Angular](angular/roadmap.md) | Render/change detection/reactive graph/signals/zoneless, DI/lifecycle, router/forms/RxJS/state, HTTP/security/SSR, build/Nx, test/CDK/a11y/animation/i18n/microfrontend; rà API/default theo release | Trace state → render, computed/effect/async cancellation, SSR/hydration, network/error và accessibility; thay số bundle/hiệu năng vô điều kiện bằng phép đo hoặc bỏ khẳng định | Chờ T06, T10 và T18 |
| 4 / T20 | [AI](ai/roadmap.md) | Lập I01–I16 cho 10 file; ML/train/infer/loss/evaluation, neural/attention/Transformer/token/cache, prompting/RAG/rerank, agent/tool/state/permissions, production/eval/cost/security | Ví dụ số lần bằng tay, retrieval baseline và tập test giữ riêng; phân biệt lỗi retrieval/generation/tool, permission isolation, timeout/side effects và rollback; không đánh đồng output trôi chảy với bằng chứng | Chờ T09–T10 và T16 |
| 4 / T21 | [System Design](system_design/roadmap.md) | Fundamentals/network/storage/distribution, APIs/cache/queue/transactions, SaaS tenancy/identity/billing/catalog/feature flags/integration, case studies/estimation; chọn canonical cho pattern xuyên chủ đề | Capstone hợp nhất pipeline, tenant isolation, freshness/capacity/failover/cost; so ít nhất hai kiến trúc và chạy phép bác bỏ ở thành phần quyết định | Chờ T01–T20 |

Các mục I12 (bảo mật), I13 (quan sát) và I11 (recovery) phải được giải thích trong từng topic từ đầu; không trì hoãn chúng đến T09/T10. Bài quan sát/bảo mật chuyên ngành sở hữu cách vận hành sâu; bài công nghệ vẫn phải trình bày ranh giới cơ chế và link sang trang canonical. Với chủ đề rất lớn, review batch có thể diễn ra sớm, nhưng không thay review tổng thể của một agent độc lập khi đóng topic.

### Gói đầu ra bắt buộc cho mỗi topic

1. **Phạm vi và kiểm kê:** roadmap có learning path, prerequisites, đầu ra; ma trận I01–I16 gắn bài chính, nguồn, thực hành và phần thiếu/N/A có lý do. Mỗi file trong inventory được xử lý, gồm bài cũ và glossary; không chỉ review phần vừa viết.
2. **Bài giải thích:** từ ví dụ nhỏ tới mô hình/cấu trúc/thuật toán, lần yêu cầu và thay đổi trạng thái; giải thích lựa chọn theo ràng buộc, phương án thay thế và chi phí chuyển đi. Có correctness/concurrency, phân tán, tài nguyên, điểm lỗi/recovery và cách phân biệt nguyên nhân.
3. **Feynman và quyết định:** mỗi bài giải thích có tự giảng, chỉ chỗ đọc lại, dự đoán, bác bỏ phát biểu sai, biến thể và đối chiếu thu gọn. Mỗi topic có tình huống mới yêu cầu giả thuyết cạnh tranh, ít nhất hai giải pháp, rủi ro, phép bác bỏ, tiêu chí đạt/dừng và điều kiện đổi quyết định. Roadmap/glossary không cần giả làm bài internals dài.
4. **Nguồn và mã nguồn:** sổ khẳng định với nguồn chính thức nằm cạnh nội dung; ghi edition/topology/version và phân biệt fact/suy luận/ý định thiết kế. Với topic có implementation truy cập được, trace ít nhất một đường xử lý trên tag/commit cố định; với phần đóng hoặc governance, ghi N/A có lý do và dùng trace thực nghiệm/case làm bằng chứng phù hợp.
5. **Thực hành:** lab có manifest, dữ liệu/config/lệnh, dự đoán trước thử, output thực, giải thích sai lệch và cleanup/restore. Chọn phép thử có thể bác bỏ cơ chế; không tạo thêm test chỉ để khớp số heading hoặc tăng số ca. Khẳng định về SLO/hiệu năng thực tế cần phép đo đúng workload và cohort.
6. **Hồ sơ đóng topic:** bản inventory cuối, danh sách file/hash, lệnh/gate và kết quả, review report có agent ID, mọi finding và cách xử lý, phần runtime còn thiếu nếu có. Điều hướng/canonical/link cũ phải được giữ hoặc chuyển hướng khi tách/hợp nhất bài.

### Vòng triển khai và chốt review

`Chờ → đang biên soạn → sẵn sàng review → agent review độc lập → sửa finding → cùng reviewer kiểm tra lại → chấp nhận nội dung → hoàn tất bằng chứng bắt buộc → hoàn thành topic`.

Chỉ có một topic lớn ở bước biên soạn chính tại một thời điểm. Sau khi bản nội dung cùng các gate sẵn sàng, tạo **agent mới cho topic đó, không phải agent đã viết nội dung**, với context mới và nhiệm vụ chỉ đọc/review. Reviewer đọc rule, inventory, các bài, nguồn và bằng chứng; tự tìm phản ví dụ và xác minh điều quyết định thay vì chỉ đọc tóm tắt của tác giả. Quy trình, mức finding và mẫu giao việc nằm trong [hướng dẫn review](contributing.md#review-oc-lap-sau-moi-topic-lon).

- Finding vi phạm correctness, nguồn quan trọng, security, phạm vi bảo đảm, Feynman/DoD hoặc bỏ sót inventory phải được sửa; không cho qua bằng điểm trung bình. Reviewer kiểm tra lại trên bộ hash mới, gồm chỗ liên quan có thể bị ảnh hưởng.
- Sau khi reviewer chấp nhận nội dung, có thể chuyển sang topic kế tiếp nếu chỉ còn thiếu môi trường/dữ kiện runtime bên ngoài và phần đó được ghi **`runtime_pending`**, có phép thử cần chạy, phụ thuộc và điều kiện tiếp tục cụ thể. Không gọi topic này là hoàn thành, không đóng ô bằng chứng runtime hoặc tự nâng metadata lên `verified`.
- Một thiếu sót có thể sửa ngay trong repository không được gắn `runtime_pending` để bỏ qua. Nếu chưa thể review hết file hoặc agent không đủ bằng chứng, kết quả là `incomplete`, không phải chấp nhận ngầm.
- Bất kỳ sửa nội dung nào sau review phải được reviewer kiểm tra phần diff và ảnh hưởng liên quan; đổi version, invariant hoặc kết luận chính cần mở lại review topic. Agent chấp nhận không tự chứng minh người học đã thành thạo; bài làm của người học là trục bằng chứng riêng.

### Tiêu chí hoàn tất toàn kế hoạch

- [ ] 21/21 topic có inventory đã xử lý, ma trận, learning path, bài giải thích và bài quyết định đáp ứng scope đã công bố; đủ hồ sơ review độc lập và đã sửa các finding chặn DoD.
- [ ] Mọi cơ chế/default/giới hạn quan trọng có nguồn đối chiếu và phạm vi cụ thể; không còn `unspecified` hoặc ứng viên thiếu nguồn chưa được xử lý/giải trình trong phạm vi hoàn tất. `review_status` và `last_verified` phản ánh kiểm chứng thật, không nâng hàng loạt theo ngày chỉnh sửa.
- [ ] 71 bài lớn đã được đọc xét: tách/hợp nhất theo mục tiêu hoặc ghi lý do giữ, không cần ép số file trên 1.000 dòng về 0. Nội dung trùng có canonical và liên kết thay thế rõ.
- [ ] Validator/build strict và các tests phù hợp đạt trên phiên bản cuối; không coi warnings và nguồn URL đếm được là bằng chứng chất lượng. Baseline 12 tests quality/44 tests mô hình không phải quota bắt buộc cho nội dung mới.
- [ ] Không còn `runtime_pending` trên các bằng chứng đã quy định bắt buộc để đóng scope. Riêng pipeline người dùng: manifest đã xác nhận, các fault cases phù hợp và đối soát đạt, có kết quả **p95 ≤ 10 giây** theo hợp đồng đo. Nếu chưa có môi trường production đại diện, chỉ được ghi “nội dung/lab hoàn tất; SLO triển khai chưa nghiệm thu”.
- [ ] Review tích hợp cuối rà các khái niệm dễ mâu thuẫn giữa topic: checkpoint/commit/ACK, transaction/exactly-once, ordering/version/delete, time/schema, authn/authz/isolation, backup/restore và observability. Không dùng việc từng topic đạt để suy hệ thống ghép lại tự động đạt.

Chưa tạo lịch tự động hay deadline. Khi bắt đầu mỗi topic, cập nhật ngay hàng Txx, phạm vi batch, bằng chứng và review hiện tại trong roadmap của topic; kế hoạch này giữ vai trò điều phối toàn kho.

## Rà soát rule ngày 2026-12-10

**Kết luận: cấu trúc cơ bản đạt, toàn bộ nội dung chưa đạt Definition of Done.** Đợt này kiểm kê metadata của 404 tài liệu, cấu trúc/roadmap của 21 chủ đề, chạy validator và build; đọc đối chiếu các bài mẫu ở ClickHouse, data pipeline, AI, Angular và Git. Đây không phải fact-check từng khẳng định trong cả 404 tài liệu. Dùng [rule](rule.md), [khung I01–I16](learning_framework.md) và [Definition of Done](contributing.md) làm tiêu chí; phần chưa đọc sâu vẫn giữ trạng thái cần rà.

### Phát hiện, xử lý và điều kiện đóng

| ID / mức | Bằng chứng | Kết quả / việc còn phải làm |
|---|---|---|
| R01 / P1 | Build ban đầu trả mã 0 dù báo 171 link tới mục không tồn tại trong 35 file thuộc Angular, ClickHouse, Java, Spring Boot và WebSocket | Đã sửa 171 đích theo ID trong HTML, không đổi heading/cơ chế; bật `validation.links.anchors: warn` để build strict chặn tái diễn. [Cấu hình chính thức MkDocs](https://www.mkdocs.org/user-guide/configuration/#validation) phân biệt mức log của từng loại lỗi link |
| R02 / P1 | 325 file ghi `version_scope: "unspecified"`; validator hiện nhận diện 77 bài nhạy cảm theo phiên bản không có URL nguồn | Còn mở. Bổ sung phạm vi và nguồn cho từng khẳng định/default quan trọng, ưu tiên các batch P1 bên dưới. Số 77 là heuristic tìm ứng viên, không chứng minh mọi bài còn lại đã đủ nguồn hoặc đúng |
| R03 / P1 | Chỉ `clickhouse` và `data_pipeline` có đủ ID I01–I16 trong roadmap; 19 chủ đề còn lại chưa có ma trận | Còn mở. Đã ghi khoảng trống trên 19 roadmap. Khi chuyển từng chủ đề sang khung mới, phải chọn bài chính, ghi bằng chứng, phần thiếu hoặc lý do không áp dụng cho từng chiều; không thêm 16 hàng rỗng để coi là đạt |
| R04 / P1 | Ví dụ [Angular Signals/Zoneless](angular/angular_signals_zoneless.md) có cơ chế và bảng trade-off nhưng chưa có nhiệm vụ tự giảng, dự đoán/biến thể và đối chiếu tách riêng | Còn mở. Rà các bài giải thích cũ theo vòng Feynman và tình huống ra quyết định. Không suy từ heading What/Why/How rằng đã hoàn thành phương pháp; cũng không suy mọi bài đều thiếu chỉ vì không có từ “Feynman” |
| R05 / P1 | Nhiều roadmap cũ gọi dấu ✅ là “hoàn thành” dù bài vẫn `needs_review`, ví dụ [Git](git/roadmap.md), [Angular](angular/roadmap.md) | Đã làm rõ trên 19 roadmap: có nội dung khác đạt DoD; sửa các heading/chú thích hoàn thành gây hiểu nhầm. Không tự nâng trạng thái review |
| R06 / P1 | Validator cũ chỉ kiểm tra metadata có key, bỏ qua enum/date/source count; chuỗi `glossary.md` trong cây thư mục Java vẫn được xem là link hợp lệ | Đã kiểm tra giá trị, ngày, `verified` cần ngày kiểm chứng, source count, canonical glossary và ranh giới đường dẫn; thêm link thật đầu [Java roadmap](java/roadmap.md). Sửa vòng in lỗi dùng biến PowerShell `$Error` chỉ đọc. Có regression tests với fixture sai/đúng |
| R07 / P1 | Sync trước đây có thể ghi đè ngày `content_updated` mới bằng ngày footer cũ | Đã chỉ dùng footer để điền ngày còn `null`; có regression test ngày mới vẫn được giữ. Không tự điền `last_verified` |
| R08 / P2 | 71 bài trên 1.000 dòng | Còn mở theo hàng đợi chia nhỏ bên dưới; đây là tín hiệu cần đọc xét nhiều mục tiêu, không phải cứ vượt số dòng là sai rule |
| R09 / P1 | Pipeline có 44 tests mô hình; lab SQL ClickHouse và E01–E24 chưa có kết quả chạy stack thật, p95 ≤ 10 giây chưa được đo | Phạm vi bằng chứng đã được ghi đúng, không phải lỗi che giấu trạng thái. Đã đưa mô hình vào CI; hoàn tất phần runtime cần manifest và kết quả tích hợp riêng, không dùng test ngoại tuyến để chứng minh SLO |
| R10 / P2 | Bản build ban đầu sao chép 3 file `.pyc` từ `__pycache__` của lab; `.gitignore` không điều khiển file MkDocs xuất bản | Đã loại bytecode/cache khỏi artifact website qua `exclude_docs`, giữ nguyên 3 file Python để tải và chạy lab |

### Kiểm kê từng chủ đề sau rà cấu trúc

“Có ma trận” chỉ xác nhận bảng tồn tại, không xác nhận mọi chiều đã đủ nội dung hoặc lab đã chạy. Cột phạm vi đếm tất cả file trong chủ đề, gồm roadmap/glossary; tổng 325 file `unspecified` được giữ làm backlog, không điền phiên bản phỏng đoán.

| Chủ đề | Số file | Phạm vi `unspecified` | Ma trận I01–I16 |
|---|---:|---:|---|
| [AI](ai/roadmap.md) | 10 | 0 | Chưa có; đã có đường học và vòng Feynman |
| [Angular](angular/roadmap.md) | 16 | 16 | Chưa có |
| [ClickHouse](clickhouse/roadmap.md) | 16 | 8 | Có; S01–S06/C01–C03 đã chạy; C04–C07, benchmark và production p95 còn chờ |
| [Data pipeline](data_pipeline/roadmap.md) | 16 | 0 | Có; runtime/manifest/SLO còn thiếu bằng chứng |
| [Docker](docker/roadmap.md) | 18 | 18 | Chưa có |
| [Elasticsearch](elasticsearch/roadmap.md) | 10 | 10 | Chưa có |
| [Git](git/roadmap.md) | 7 | 7 | Chưa có |
| [Java](java/roadmap.md) | 64 | 64 | Chưa có |
| [Kafka](kafka/roadmap.md) | 15 | 12 | Chưa có |
| [Kubernetes](kubernetes/roadmap.md) | 12 | 12 | Chưa có |
| [Linux](linux/roadmap.md) | 17 | 17 | Chưa có |
| [MongoDB](mongodb/roadmap.md) | 11 | 8 | Chưa có |
| [PostgreSQL](postgresql/roadmap.md) | 14 | 5 | Chưa có |
| [Prometheus/Grafana](prometheus_grafana/roadmap.md) | 42 | 42 | Chưa có |
| [RabbitMQ](rabbitmq/roadmap.md) | 6 | 4 | Chưa có |
| [Redis](redis/roadmap.md) | 6 | 6 | Chưa có |
| [Security](security/roadmap.md) | 57 | 57 | Chưa có |
| [Spring Boot](springboot/roadmap.md) | 9 | 6 | Chưa có |
| [SQL Server](sqlserver/roadmap.md) | 17 | 2 | Chưa có |
| [System Design](system_design/roadmap.md) | 28 | 24 | Chưa có |
| [WebSocket](websocket/roadmap.md) | 7 | 7 | Chưa có |

Ngoài bảng có 6 trang cấp gốc. Ban đầu trạng thái toàn kho là 370 `needs_review`, 26 `in_review`, 8 `verified`. Rule, hướng dẫn đóng góp và backlog được chuyển về `in_review` khi sửa đợt này; không cấp ngày kiểm chứng mới cho nội dung chưa được đối chiếu đầy đủ. Các ngày `last_verified` cũ chỉ là lịch sử lần đối chiếu trước, không chứng minh nội dung vừa thêm đã verified.

### Kết quả kiểm tra và giới hạn

- Validator và build strict đạt sau sửa; bản build không còn báo 171 đích anchor hỏng nêu trên. Có 12 regression tests của quality checks và 44 tests mô hình CDC đạt ngoại tuyến; CI được cấu hình chạy cả hai bộ, chưa có kết quả CI từ xa cho thay đổi này.
- Validator hiện còn 473 cảnh báo: 325 phạm vi chưa xác định, 77 bài nhạy cảm thiếu URL nguồn và 71 bài lớn. Việc tăng so với 146 cảnh báo ban đầu đến từ kiểm tra phạm vi mới và sửa cách đọc regex tiếng Việt trên Windows PowerShell, không phải 327 lỗi nội dung mới phát sinh.
- Chưa chạy lab tích hợp, kiểm tra mọi URL ngoài mạng, fact-check toàn kho hay đánh giá bài làm của người học. Các gate cơ học không tự kết luận phần Feynman, ý định thiết kế, độ đầy đủ nguồn hoặc semantics production đã đạt.

## P1 — Hiểu internals bằng Feynman, thí điểm ClickHouse

- [x] Bổ sung [khung I01–I16](learning_framework.md), [mẫu bài](internal_article_template.md) và yêu cầu đóng góp để rà cấu trúc dữ liệu, luồng, thuật toán, tính đúng, lỗi và bằng chứng.
- [x] Lập [ma trận ClickHouse](clickhouse/roadmap.md) với trang chính, trạng thái bao phủ và khoảng trống cho từng chiều; bỏ dấu hoàn thành dựa trên file tồn tại.
- [x] Viết lại fundamentals/query pipeline, bổ sung storage, write/ACK/retry/replication, glossary và [lab](clickhouse/clickhouse_internals_lab.md) có dự đoán/đối chiếu.
- [x] Bổ sung yêu cầu lý giải thiết kế và quy trình từ cơ chế tới quyết định; thêm [tình huống ClickHouse](clickhouse/clickhouse_reasoning_cases.md) về part growth, lựa chọn layout và latest-state aggregate, có biến thể chưa giải sẵn.
- [x] Chạy SQL MV/version trên 25.8.1.5101, lưu source300/latest200 và source merge200/MV300; chưa nghiệm thu năng lực phân tích độc lập của người học theo giả thuyết, lựa chọn, dự đoán/rủi ro và điều kiện đổi quyết định.
- [x] Chạy 7 SQL fixtures trên patch/digest cụ thể sau khi Docker Desktop hoạt động; lưu output thật, sửa XML topology gây tranh DDL identity và readiness probe của fault harness. Kết quả từng lần ở hồ sơ T01; không suy mọi inline SQL đều đã thử.
- [x] T01 vòng biên soạn/review nội dung đầu (trước 2026-12-24): 19 tài liệu, 8 bài cũ viết lại, thêm lifecycle/cluster/source walkthrough; agent độc lập accepted_docs sau sửa F01–F03. Kết quả này **không** áp dụng cho bản viết lại.
- [x] T01 viết lại toàn topic ngày 2026-12-24 (văn phong Feynman cho người mới, tầng cài đặt): review độc lập r8 trả `changes_requested` (3 P1, 16 P2); sau hai vòng sửa (F01–F19, rồi N1–N3), cùng reviewer kết luận `accepted_docs`. Runtime C04–C07, debugger trace, p95 vẫn chờ; `Test-Docs.ps1 -Strict` chưa chạy vì thiếu PowerShell 7. Hồ sơ: `artifacts/reviews/T01_clickhouse/2026-12-24-r8/`.
- [x] T01 số đo tham chiếu (`clickhouse_measurements.md`, runner `labs/run_bench.py`, E0–E9 và E4b trên một node 25.8.1.5101, lần chạy r3) cùng các sửa theo số đo: review delta r9 trả `changes_requested` (2 P1), sau sửa và đo lại thì cùng reviewer kết luận `accepted_docs`. Nhiều node, cache lạnh, tải đồng thời vẫn chờ. Hồ sơ: `artifacts/reviews/T01_clickhouse/2026-12-24-r9/`.
- [ ] Nghiệm thu đủ runtime T01 theo [roadmap](clickhouse/roadmap.md): S01–S06/C01 và C02/C03 đã có kết quả, còn C04–C07, debugger trace/performance đại diện và production p95. Native restore nhỏ đã chạy; không thay mọi restore/upgrade drill.
- [ ] Áp dụng ma trận cho từng chủ đề khác khi rà tiếp; không mặc định các chủ đề cũ đã đáp ứng chỉ vì có roadmap/glossary.

## P1 — Pipeline thực tế SQL Server 2022 → Flink → ClickHouse

- [x] Lập [lộ trình xuyên tầng](data_pipeline/roadmap.md), glossary và ma trận internals theo SQL Server 2022, sink JDBC/HTTP 8123 đã xác nhận.
- [x] Bổ sung source CDC/Debezium, Kafka ordering/replay, Flink changelog/state/checkpoint/time/join và sink flush/ACK/version/delete.
- [x] Thêm capacity/retention/catch-up, schema evolution, security, recovery/backfill/đối soát và fault matrix.
- [x] Mở rộng thành 16 tài liệu: nhập môn, source-order/snapshot, Connect/Kafka internals, Flink runtime/recovery, sink protocol/storage, schema/state và design cases; nối lại đường học tổng quan → internals → quyết định.
- [x] Chạy ba mô hình tham chiếu ngoại tuyến: 44 tests đạt (15 latest-state, 20 source-order, 9 latency); ghi rõ không chứng minh giao thức trên stack thật.
- [x] Ghi yêu cầu độ trễ người dùng: p95 commit SQL Server → query ClickHouse đúng ≤ 10 giây; bổ sung ngân sách minh họa, hợp đồng đo và tiêu chí nghiệm thu.
- [ ] Đo mục tiêu p95 ≤ 10 giây trên workload thật, bao gồm mẫu quá deadline/chưa tới; chưa có bằng chứng runtime đạt.
- [ ] Điền manifest build/JAR/driver, DDL và effective settings; chốt cửa sổ thống kê, semantics update-delete cùng source-version mapping.
- [ ] Chạy các ca E01–E24 phù hợp trên môi trường lab/staging, lưu profile/history/checkpoint/offset/ACK và dữ liệu đối soát; chưa chạy tích hợp.

## P0 — Nền tảng repository

- [x] Chuyển nội dung khỏi cây Java sang `docs/`.
- [x] Tạo README, hướng dẫn đóng góp và quy chuẩn biên soạn.
- [x] Bổ sung glossary cho 19/19 chủ đề.
- [x] Thêm metadata và liên kết glossary cho tài liệu hiện có.
- [x] Thêm kiểm tra cấu trúc, link, metadata và code fence.
- [x] Dựng MkDocs và workflow build/deploy.
- [ ] Chủ sở hữu chọn giấy phép công bố; đây là quyết định pháp lý, không tự động suy đoán.

## P1 — Kiểm chứng nội dung

Mỗi batch chỉ chuyển `review_status` sang `verified` sau khi đối chiếu nguồn chính thức và ghi `last_verified`.

1. **Git và WebSocket:** bổ sung nguồn, phạm vi phiên bản và ngày kiểm chứng.
2. **Angular và Linux:** rà các file cũ thiếu nguồn hoặc freshness metadata.
3. **Java:** ưu tiên JVM, concurrency, serialization, networking và Spring integration.
4. **SQL Server và System Design:** thêm nguồn cho các khẳng định về version/default và tách fact khỏi heuristic.
5. **Security, PostgreSQL, Observability:** kiểm tra lại URL, version scope và runbook có tác động production cao.

Quality gate in cảnh báo chính xác danh sách file nhạy cảm theo phiên bản nhưng chưa có external source.

## P1 — Chia nhỏ tài liệu lớn

Baseline hiện có 71 tài liệu trên 1.000 dòng. Không tách máy móc theo số dòng; chỉ tách khi file có nhiều mục tiêu đọc hoặc nhiều lifecycle độc lập.

Ưu tiên:

1. `security/security_knowledge.md` — tách overview/index khỏi nội dung deep dive.
2. Các file observability trên 1.500 dòng — tách fundamentals, operations và runbook.
3. Các chương PostgreSQL — giữ chapter map và tách phần hands-on/runbook khi cần.
4. `docker/docker_knowledge.md`, `linux/linux_knowledge.md` và các overview lớn — chuyển thành landing page ngắn liên kết tới deep dive.

Mỗi lần tách phải giữ redirect/link từ vị trí cũ và chạy kiểm tra liên kết.

## P1 — Loại bỏ trùng phạm vi

- [x] Quy định `springboot/` là canonical cho Spring Boot application/production.
- [ ] Rà từng phần trùng giữa `java/spring/` và `springboot/`; thay nội dung trùng bằng summary và link canonical.
- [ ] Lập dependency map cho Docker → Kubernetes → Observability → Security.
- [ ] Chọn canonical page cho các pattern lặp lại như outbox, retry, circuit breaker và rate limiting.

## P2 — Trải nghiệm học tập

- [ ] Thêm `prerequisites`, `learning_outcomes` và `estimated_time` sau khi schema thí điểm ổn định.
- [ ] Chọn 20 tài liệu nền tảng để thêm bài thực hành có thể chạy lại.
- [ ] Thêm câu hỏi tự kiểm tra và tiêu chí hoàn thành cho năm learning path theo vai trò.
- [ ] Tạo lịch kiểm chứng theo volatility: hàng quý cho framework/cloud/security; nửa năm cho nền tảng ổn định.
- [ ] Phát hành `v1.0` khi các cảnh báo P0 bằng 0 và batch nội dung nền tảng đã được xác minh.

