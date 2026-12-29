---
title: "Roadmap Tổng Hợp Kiến Thức Spring Boot Deep Dive"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Java 21; mỗi bài có khung Boot 2.7 / 3.x khác gì; số đo lab B1–B21"
source_count: 0
---
# Roadmap Tổng Hợp Kiến Thức Spring Boot Deep Dive

> Thuật ngữ: [Glossary](glossary.md) · Bắt đầu: [Spring Core](spring_core.md) · Luyện ra quyết định: [Tình huống suy luận](springboot_reasoning_cases.md)

Trang này có ba phần: **đường học** (đọc theo thứ tự nào, tự kiểm thế nào), **trạng thái từng bài** của topic, và **bằng chứng** (lab, review) ở cuối cho người bảo trì.

<span id="cau-truc-thu-muc"></span>
<span id="muc-luc"></span>
<span id="chu-thich-trang-thai"></span>

Topic này gồm cả Spring Framework (container, AOP, Security, Cloud) và Spring Boot. Theo quyết định ngày 2026-12-24, các bài Spring trước đây nằm ở `java/spring/` đã chuyển về đây; các file cũ ở `java/spring/` chỉ còn là trang chuyển hướng, giữ anchor cũ.

## 1. Đường học

Mỗi bài ghim Spring Boot 4.2.1 / Spring Framework 7.1.1 trên Java 21, có số đo lab và phần tự giải thích kiểu Feynman. Trả lời được câu tự kiểm thì qua mốc. Kiến thức Java cần trước: [Concurrency](../java/core/concurrency.md), [JDBC](../java/data/jdbc.md), [JPA/Hibernate](../java/data/jpa_hibernate.md).

**Chặng 1: container và Spring Boot.**

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 1 | [Spring Core](spring_core.md) | Vì sao bean `@Async` nằm trong vòng phụ thuộc trường có thể bị tạo hai lần mà không báo lỗi? |
| 2 | [Spring AOP](spring_aop.md) | Method `@Transactional` nào **không** có transaction dù annotation đặt đúng chỗ? Kể ít nhất hai ca |
| 3 | [Spring Boot Core](springboot_core.md) | File `application.properties` để cạnh jar có thắng file profile trong jar không? `timeout=30` cho kiểu `Duration` là bao lâu? |

**Chặng 2: web và bảo mật.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 4 | [Spring Boot Web](springboot_web.md) | Thêm `@Validated` lên controller thì tham số sai trả 400 hay 500? Bật virtual thread thì `threads.max=4` còn tác dụng không? |
| 5 | [Spring Security](spring_security.md) | Vì sao POST thiếu CSRF token lại trả 401, và quy tắc `permitAll` viết sau quy tắc rộng hơn thì sao? |

**Chặng 3: dữ liệu, message và việc nền.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 6 | [Spring Boot Data](springboot_data.md) | Method con ném exception, method cha bắt lại rồi chạy tiếp: dữ liệu nào còn? Pool tối thiểu bao nhiêu để REQUIRES_NEW không treo? |
| 7 | [Spring Boot Messaging](springboot_messaging.md) | `send()` có thể thất bại theo ba đường nào? Vì sao outbox vẫn có thể gửi một sự kiện hai lần? |
| 8 | [Scheduling & Async](springboot_scheduling.md) | Vì sao tăng `max-size` không làm `@Async` dùng thêm thread? Job Batch chạy lại sau khi pod khởi động lại có làm tiếp không? |

**Chặng 4: kiểm thử, vận hành và hệ phân tán.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 9 | [Spring Boot Testing](springboot_testing.md) | Bộ test 15 lớp dựng bao nhiêu context? Test `@Transactional` gọi cổng thật có rollback không? |
| 10 | [Spring Boot Production](springboot_production.md) | Liveness có nên kiểm database không? Vì sao CDS không giúp gì khi chạy fat jar? |
| 11 | [Spring Cloud](spring_cloud.md) | Bean nào **không** nhận giá trị mới sau `/actuator/refresh`? Instance đã dừng có còn nhận request từ LoadBalancer không? |
| 12 | [Tình huống suy luận](springboot_reasoning_cases.md) | Tự giải bốn tình huống A–D trước khi mở phần đối chiếu, đạt các tiêu chí tự đánh giá |

## 2. Ma trận kiến thức

Theo [khung chung](../learning_framework.md), mỗi topic phải trả lời 16 câu hỏi I01–I16. Trạng thái theo bốn mức của khung; "đã chạy" là phép kiểm tra lab có kết quả lưu trong `artifacts/runs`:

| Mục | Bài chịu trách nhiệm | Bằng chứng | Trạng thái | Khoảng trống còn lại |
|---|---|---|---|---|
| I01 bài toán và ranh giới | [Spring Core §1](spring_core.md#1-van-e-ma-container-giai-quyet), [Scheduling §1](springboot_scheduling.md#1-nam-cong-cu-nam-cau-hoi-khac-nhau), [Spring Cloud §9](spring_cloud.md#9-spring-cloud-kubernetes-hay-service-mesh) | Bảng chọn công cụ trong từng bài | Có bài + phép kiểm tra (đã chạy: B15, B21) | Không |
| I02 mô hình và thuật ngữ | [Glossary](glossary.md) | Mỗi thuật ngữ có link tới mục giải thích | Có bài + phép kiểm tra | Không |
| I03 kiến trúc và trách nhiệm | [Spring Core §2](spring_core.md#2-container-khoi-ong-qua-nhung-buoc-nao), [Security §2](spring_security.md#2-kien-truc-mot-chuoi-filter-ung-truoc-spring-mvc), [Data §1](springboot_data.md#1-data-layer-gom-nhung-manh-nao) | Lab B1 (thứ tự vòng đời), B10 (16 filter) | Có bài + phép kiểm tra (đã chạy: B1, B10) | Không |
| I04 cấu trúc dữ liệu và biểu diễn | [Boot Core §4](springboot_core.md#4-oc-cau-hinh-vao-code), [Production §4](springboot_production.md#4-metrics-voi-micrometer-va-prometheus) | Lab B7 (binding), B18 (chuỗi metric theo tag) | Có bài + phép kiểm tra (đã chạy: B7, B18) | Không |
| I05 đường đi của một yêu cầu | [Web §1](springboot_web.md#1-mot-request-i-qua-nhung-au), [Messaging §3](springboot_messaging.md#3-kafkatemplatesend-ba-cach-that-bai) | Lab B9 (thứ tự filter, interceptor, advice), B14 | Có bài + phép kiểm tra (đã chạy: B9, B14) | Không |
| I06 thuật toán và quyết định | [Boot Core §2](springboot_core.md#2-auto-configuration-tu-classpath-en-bean), [Spring Core §5](spring_core.md#5-spring-chon-bean-nao-e-tiem), [Security §5](spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) | Lab B6 (condition report), B8, B10 (quy tắc đầu tiên khớp) | Có bài + phép kiểm tra (đã chạy: B6, B8, B10) | Không |
| I07 vòng đời và công việc nền | [Spring Core §3](spring_core.md#3-vong-oi-mot-bean-theo-ung-thu-tu-o-uoc), [Scheduling](springboot_scheduling.md), [Production §6](springboot_production.md#6-graceful-shutdown-deploy-khong-mat-request) | Lab B1, B15, B16, B19 | Có bài + phép kiểm tra (đã chạy: B1, B15, B16, B19) | Quartz và misfire chỉ theo tài liệu, chưa chạy |
| I08 đồng thời và tính đúng | [Data §4–§5](springboot_data.md#4-quy-tac-rollback), [Messaging §4.3](springboot_messaging.md#43-retry-lap-lai-tac-dung-phu-a-commit), [Scheduling §5](springboot_scheduling.md#5-nhieu-instance-moi-instance-eu-chay-job) | Lab B11, B14 (idempotency), B15 (ShedLock) | Có bài + phép kiểm tra (đã chạy: B11, B14, B15) | Không |
| I09 phân tán và giao tiếp | [Messaging §6–§9](springboot_messaging.md#6-ghi-database-roi-gui-message-dual-write), [Spring Cloud §4](spring_cloud.md#4-tim-service-va-can-bang-tai-phia-client) | Lab B14 (dual write, outbox), B21 (LoadBalancer) | Một phần | Chưa chạy: Kafka Streams, `@RetryableTopic`, Config Server, Eureka, Gateway, saga; LoadBalancer chỉ đo với danh sách tĩnh |
| I10 tài nguyên và hiệu năng | [Web §2](springboot_web.md#2-thread-pool-cua-tomcat-bao-nhieu-request-chay-cung-luc), [Data §2](springboot_data.md#2-pool-ket-noi-hikaricp), [Scheduling §3](springboot_scheduling.md#3-async-executor-khong-bao-gio-lon-them), [Production §8](springboot_production.md#8-khoi-ong-nhanh-hon-cds-aot-cache-native-image) | Lab B9, B11, B13, B15, B20 | Có bài + phép kiểm tra (đã chạy: B9, B11, B13, B15, B20) | AOT cache (Java 25+) chưa đo |
| I11 lỗi và khôi phục | [Data §4](springboot_data.md#4-quy-tac-rollback), [Scheduling §7.3](springboot_scheduling.md#73-restart-sau-loi-jdbc-va-trong-bo-nho), [Production §6](springboot_production.md#6-graceful-shutdown-deploy-khong-mat-request) | Lab B11, B16 (restart Batch), B19 | Có bài + phép kiểm tra (đã chạy: B11, B16, B19) | Spring Batch skip/retry/partition chỉ theo tài liệu |
| I12 bảo mật và cách ly | [Spring Security](spring_security.md), [Production §2](springboot_production.md#2-actuator-spring-boot-mo-san-nhung-gi) | Lab B10, B18 (che giá trị `env`) | Có bài + phép kiểm tra (đã chạy: B10, B18) | JWT/resource server và OAuth2 chưa chạy |
| I13 quan sát và chẩn đoán | [Boot Core §2.4](springboot_core.md#24-hoi-spring-boot-vi-sao), [Production §3–§5](springboot_production.md#3-health-liveness-khac-readiness), bảng chẩn đoán cuối mỗi bài | Lab B6, B18 | Một phần | Export trace (OTLP, Zipkin) chưa chạy trong lab của topic; dựa vào lab J44 của topic Java |
| I14 phiên bản và triển khai | Khung "Boot 2.7 / 3.x khác gì" trong mỗi bài, [Spring Cloud §2](spring_cloud.md#2-release-train-phai-khop-spring-boot), [Production §7](springboot_production.md#7-ong-goi-jar-co-layer-va-anh-container) | Lab B20 (layer, CDS); đối chiếu mã nguồn Spring 5.3 và 6.1 ở [Scheduling §4](springboot_scheduling.md#4-tat-ung-dung-khi-job-ang-chay) | Có bài + phép kiểm tra (đã chạy: B20; đối chiếu mã nguồn ở tag) | Chưa có Kubernetes thật: probe, `preStop` và cửa sổ gỡ endpoint mới suy luận từ tài liệu |
| I15 tích hợp và đánh đổi | Bảng "Vì sao thiết kế như vậy" trong mỗi bài, [Testing §7](springboot_testing.md#7-h2-hay-database-that-testcontainers) | Lab B17 (H2 so với SQL Server) | Có bài + phép kiểm tra (đã chạy: B17) | WireMock chưa chạy |
| I16 thực nghiệm và đọc mã nguồn | Lab B1–B21 trong [run_lab.py](labs/run_lab.py), trích dẫn mã nguồn ở tag đã ghim trong từng bài | Mục 4 dưới đây | Có bài + phép kiểm tra (đã chạy: B1–B21) | B17 cần `--allow-docker-socket` |

## 3. Trạng thái từng bài

| Bài | Trạng thái | Lab |
|---|---|---|
| [Spring Core](spring_core.md) | Đã viết lại (đợt S1), chuyển từ `java/spring` | B1, B4, B5, B8 |
| [Spring AOP](spring_aop.md) | Đã viết lại (đợt S1), chuyển từ `java/spring` | B2, B3 |
| [Spring Boot Core](springboot_core.md) | Đã viết lại (đợt S1), gộp `java/spring/spring_boot` | B6, B7 |
| [Spring Boot Web](springboot_web.md) | Đã viết lại (đợt S2) | B9 |
| [Spring Security](spring_security.md) | Đã viết lại (đợt S2), chuyển từ `java/spring` | B10 |
| [Spring Boot Data](springboot_data.md) | Đã viết lại (đợt S2), gộp transaction và cache từ `java/spring` | B11, B12, B13 |
| [Spring Boot Messaging](springboot_messaging.md) | Đã viết lại (đợt S3) | B14 |
| [Scheduling & Async](springboot_scheduling.md) | Đã viết lại (đợt S3), gộp `@Async` và scheduling từ `java/spring` | B15, B16 |
| [Spring Boot Testing](springboot_testing.md) | Đã viết lại (đợt S3) | B17 |
| [Spring Boot Production](springboot_production.md) | Đã viết lại (đợt S4) | B18, B19, B20 |
| [Spring Cloud](spring_cloud.md) | Đã viết lại (đợt S4), chuyển từ `java/spring` | B21 |
| [Tình huống suy luận](springboot_reasoning_cases.md) | Mới | (dẫn chiếu B1–B21) |
| [Glossary](glossary.md) | Viết lại theo các bài trên | |

Mọi bài giữ `review_status: in_review` cho tới khi review độc lập chấp nhận.

<span id="quick-reference-spring-boot-versions"></span>

**Phiên bản tham chiếu** (theo trang System requirements của từng bản Spring Boot):

| Spring Boot | Spring Framework | Java | Ghi chú |
|---|---|---|---|
| 2.7.x | 5.3.x | 8+ | `javax.*`; hết hỗ trợ mã nguồn mở |
| 3.5.x | 6.2.x | 17–25 | `jakarta.*`; nhánh cuối của Boot 3 |
| 4.0.x, 4.1.x | 7.0.x | 17–27 | Module và starter tách nhỏ, Jackson 3, JUnit 6 |
| **4.2.x** | **7.1.x** | **17–27** | Bản ghim của topic (4.2.1, Java 21); Spring Cloud 2026.0.x |

<span id="dependency-map"></span>
<span id="spring-boot-3x"></span>
<span id="spring-boot-4x"></span>

**Starter đổi tên ở Boot 4** (gặp trong các bài): `spring-boot-starter-web` thành `spring-boot-starter-webmvc`; `RestClient` có `spring-boot-starter-restclient`; test tách theo công nghệ (`spring-boot-starter-webmvc-test`, `...-data-jpa-test`); batch tách `spring-boot-starter-batch` (kho metadata trong bộ nhớ) và `spring-boot-starter-batch-jdbc`; Kafka có `spring-boot-starter-kafka`. Mỗi bài liệt kê thay đổi riêng của nó trong khung "Boot 2.7 / 3.x khác gì".

## 4. Lab và số đo

| Project | Thí nghiệm | Lần chạy | Điểm chính |
|---|---|---|---|
| `labs/bootapp` | B1 vòng đời bean, B2 proxy, B3 self-invocation, B4 vòng phụ thuộc, B5 scope, B6 auto-configuration, B7 cấu hình ngoài, B8 chọn bean | `t12-lab-2026-12-28-r4` (r1–r3 giữ lại: giá trị kiểm đặt ở tầng thấp nhất, kiểm tra viết theo dự đoán sai, in nhầm điều kiện) | `BeanPostProcessor` tự viết chạy trước `@PostConstruct`; method `final` chạy trên proxy với field `null`; file cạnh jar thắng file profile trong jar |
| `labs/webapp` | B9 web, B10 Security, B11 transaction, B12 cache, B13 open-in-view | `t12-lab-2026-12-28-r5` | `@Validated` biến 400 thành 500; CSRF thiếu ra 401; REQUIRES_NEW treo pool 2; cache mặc định không giới hạn |
| `labs/asyncapp` | B14 Kafka, B15 scheduling/`@Async`/ShedLock, B16 Spring Batch | `t12-lab-2026-12-29-r6` (B14, B16), `r7` (B15; r6 giữ lại, runner cắt mất cuối dòng cron) | Dual write gửi message cho transaction đã rollback; scheduler 1 thread; `max-size` một mình không có tác dụng; kho Batch trong bộ nhớ ghi trùng khi restart |
| `labs/testapp` | B17 test bằng Maven Surefire, Testcontainers SQL Server | `t12-lab-2026-12-29-r6` | 6 context cho 15 lớp test; `RANDOM_PORT` không rollback; SQL Server và H2 trả lời khác nhau |
| `labs/prodapp` | B18 Actuator, B19 graceful shutdown, B20 layer và CDS | `t12-lab-2026-12-29-r8` | Liveness/readiness không chứa kiểm tra ngoài; `env` che mọi giá trị; CDS 1722 → 1022 ms với jar giải nén |
| `labs/cloudapp` | B21 Spring Cloud 2026.0.1 | `t12-lab-2026-12-29-r8` | Record `@ConfigurationProperties` không nhận giá trị mới sau refresh; instance đã dừng vẫn nhận request |
| `bootapp`, `asyncapp`, `prodapp` | B8 thêm ca `@Priority`/`@Fallback`, B15 thêm ca virtual thread, B19 ghi thời điểm request kết thúc (sau review r1) | `t12-lab-2026-12-29-r9`; B8 thêm ca `@Fallback` trùng tên tham số ở `r10` | Tên tham số thắng `@Priority`, nhưng với hai ứng viên bean `@Fallback` thua dù trùng tên; virtual thread làm `fixedRate` chạy chồng 11 lần còn `fixedDelay` vẫn chặn job khác; pha shutdown 1 giây cắt request ở mốc 1002 ms |

Mỗi lần chạy lưu ở `artifacts/runs/<run-id>/result.json` (đường dẫn máy đã được thay bằng `<repo>`); worklog từng đợt ở `artifacts/worklogs/T12_springboot/` (`batch_s1_claims.json` tới `batch_s4_claims.json`, `legacy_anchors.json`). B17 mount socket Docker vào container build để Testcontainers chạy SQL Server, chỉ chạy trên máy chấp nhận điều đó.

## 5. Hồ sơ nghiệm thu

- **Đợt S1 (2026-12-28, `7419877`):** Spring Core, Spring AOP, Spring Boot Core; lab B1–B8.
- **Đợt S2 (2026-12-28, `a53885f`):** Web, Security, Data; lab B9–B13.
- **Đợt S3 (2026-12-29, `3fdbd23`):** Messaging, Scheduling & Async, Testing; lab B14–B17.
- **Đợt S4 (2026-12-29, `b5cdff2`):** Production, Spring Cloud; lab B18–B21. Mọi file `java/spring/*` là trang chuyển hướng.
- Anchor cũ của mọi bài trong topic và của `java/spring/*` được giữ (`artifacts/worklogs/T12_springboot/legacy_anchors.json`, 506 id).
- **Review độc lập r1 (2026-12-29, `artifacts/reviews/T12_springboot/2026-12-29-r1/`):** `changes_requested` với 2 P1 (thứ tự chọn ứng viên đổi từ Spring 6.2: tên tham số trước `@Priority`; scheduler cho virtual thread làm `fixedRate` chạy chồng chính nó và không chữa được `fixedDelay`) và 6 P2 (phiên bản trong khung Boot 2.7/3.x của Security và Cloud, kết luận B19 vượt số đo, ba câu vượt lần chạy đã lưu, phép phân biệt ở tình huống A và giả thuyết thiếu ở tình huống C, cổng management và B17 chạy mặc định, ma trận thiếu cột trạng thái). Đã sửa: thêm ca vào B8, B15, B19 và chạy lại (r9); B17 giờ cần `--allow-docker-socket`. **Kiểm lại lần 1:** 7/8 đã sửa; F-01 còn một phần (vị trí của `@Fallback`) và một P2 mới (khung Security ghi Security 6.0 đã gỡ `authorizeRequests`). **Kiểm lại lần 2:** cả hai đã sửa (B8 thêm ca `@Fallback` trùng tên tham số, lần chạy r10), kết luận **`accepted_docs`**; P2 không chặn (câu về `@Fallback` chỉ đúng với hai ứng viên) đã sửa trước khi commit.
- Topic ở mức `accepted_docs`, chưa phải `accepted`. Phần chưa chạy runtime, ghi rõ trong từng bài: Kubernetes thật (probe, `preStop`), export trace, AOT cache trên Java 25, Config Server/Eureka/Gateway, Kafka Streams, `@RetryableTopic`, Quartz, Spring Batch skip/retry/partition, WireMock.

---

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [📖 Spring Boot Glossary – Bảng thuật ngữ](glossary.md)
- [Spring AOP (Aspect-Oriented Programming)](spring_aop.md)
- [Spring Cloud & Microservices (Deep Dive)](spring_cloud.md)
- [Spring Core – IoC & Dependency Injection](spring_core.md)
- [Spring Security – Authentication & Authorization](spring_security.md)
- [Spring Boot Core *(phần lõi)* & Internals *(cơ chế bên trong)*](springboot_core.md)
- [Spring Boot Data Layer – Deep Dive](springboot_data.md)
- [Spring Boot Messaging *(nhắn tin bất đồng bộ)* – Deep Dive](springboot_messaging.md)
- [Spring Boot Production – Deep Dive](springboot_production.md)
- [Spring Boot: tình huống suy luận và ra quyết định](springboot_reasoning_cases.md)
- [Spring Boot Scheduling & Batch – Deep Dive](springboot_scheduling.md)
- [Spring Boot Testing – Chiến lược kiểm thử từ Unit đến Production](springboot_testing.md)
- [Spring Boot Web Layer – REST, WebFlux, Security và Production](springboot_web.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
