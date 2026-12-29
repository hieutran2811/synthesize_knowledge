---
title: "📖 Spring Boot Glossary – Bảng thuật ngữ"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Thuật ngữ của các bài Spring Boot đã viết lại (Spring Boot 4.2.1, Spring Framework 7.1.1, Java 21); số đo lab B1–B21"
source_count: 0
---
# 📖 Spring Boot Glossary – Bảng thuật ngữ

> Đọc cùng: [Roadmap](roadmap.md) · [Tình huống suy luận](springboot_reasoning_cases.md).

Mỗi dòng có nghĩa của thuật ngữ, chỗ dễ nhầm (thường kèm số đo lab) và link tới đúng mục giải thích trong các bài của topic. Tổng cộng 105 thuật ngữ. Thuật ngữ Java nền (JVM, concurrency, JDBC, JPA) nằm ở [glossary Java](../java/glossary.md).

## A

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Ack mode (Spring Kafka)** | Khi nào listener container commit offset | Mặc định `BATCH`: commit sau cả lô một lần `poll()`, nên sập giữa lô thì cả lô được giao lại (lab B14) | [Messaging §4.1](springboot_messaging.md#41-container-lam-gi) |
| **Actuator** | Bộ endpoint vận hành dưới `/actuator`: health, metrics, env, loggers... | Mặc định chỉ mở `health` qua HTTP; `env`, `metrics`, `prometheus` trả 404 (lab B18) | [Production §2](springboot_production.md#2-actuator-spring-boot-mo-san-nhung-gi) |
| **After-commit listener** | `@TransactionalEventListener(phase = AFTER_COMMIT)`: chạy sau khi transaction commit | Ghi dữ liệu trong listener này bị mất nếu thiếu `REQUIRES_NEW` (lab B11) | [Data §7](springboot_data.md#7-su-kien-sau-commit-transactionaleventlistener) |
| **AOT cache** | Cache của JVM lưu class đã nạp và liên kết từ một lần chạy huấn luyện (JEP 483) | Spring Boot hỗ trợ cho Java 25 trở lên; Java 21 dùng CDS | [Production §8](springboot_production.md#8-khoi-ong-nhanh-hon-cds-aot-cache-native-image) |
| **Application event** | Sự kiện publish qua `ApplicationEventPublisher`, nhận bằng `@EventListener` | Chạy đồng bộ trên thread người phát, trong cùng JVM: không phải messaging | [Messaging §1](springboot_messaging.md#1-ba-kieu-gui-tin-trong-mot-ung-dung-spring-boot) |
| **ApplicationContext** | Container giữ bean, cấu hình, sự kiện của ứng dụng | Trong test, context được cache theo cấu hình; mỗi khác biệt là một context mới (lab B17) | [Spring Core §2](spring_core.md#2-container-khoi-ong-qua-nhung-buoc-nao) |
| **Aspect** | Lớp gom code xuyên ngang (log, transaction, bảo mật) áp vào nhiều method | Chỉ chạy khi lời gọi đi qua proxy | [Spring AOP §5](spring_aop.md#5-viet-mot-aspect) |
| **@Async** | Đưa lời gọi method sang executor qua proxy, người gọi không chờ | Gọi qua `this` chạy ngay trên thread người gọi; method `void` ném exception thì người gọi không biết (lab B15) | [Scheduling §3.3](springboot_scheduling.md#33-exception-va-self-invocation) |
| **Auto-configuration** | Spring Boot tạo bean theo classpath, property và bean có sẵn | Lùi lại khi bạn tự khai báo bean cùng loại; xem lý do bằng condition report (lab B6) | [Boot Core §2](springboot_core.md#2-auto-configuration-tu-classpath-en-bean) |
| **Availability state** | Trạng thái liveness (`CORRECT`/`BROKEN`) và readiness (`ACCEPTING_TRAFFIC`/`REFUSING_TRAFFIC`) Spring Boot quản lý | Chuyển sang `REFUSING_TRAFFIC` ngay lúc context bắt đầu đóng (lab B19) | [Production §6](springboot_production.md#6-graceful-shutdown-deploy-khong-mat-request) |

## B

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **BCrypt** | Hàm băm mật khẩu có hệ số chi phí, mặc định của `DelegatingPasswordEncoder` | Chỉ dùng 72 byte đầu; từ bản vá CVE-2025-22228 (Security 6.4.4, 6.3.8) bị từ chối thay vì cắt bớt (lab B10 trên 7.2.1) | [Security §4](spring_security.md#4-xac-thuc-ai-kiem-mat-khau-mat-khau-luu-the-nao) |
| **Bean** | Object do container tạo, nối và quản lý vòng đời | Cùng một lớp có thể có nhiều bean khác tên | [Spring Core §4](spring_core.md#4-khai-bao-bean-ba-cach-va-ten-bean) |
| **BeanPostProcessor** | Móc của container chạy trước và sau bước khởi tạo của mọi bean | Bản tự viết chạy **trước** `@PostConstruct`, vì các post-processor nội bộ được dời xuống cuối (lab B1) | [Spring Core §3](spring_core.md#3-vong-oi-mot-bean-theo-ung-thu-tu-o-uoc) |

## C

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **CDS (Class Data Sharing)** | Archive lưu class đã nạp để JVM ánh xạ thẳng vào bộ nhớ ở lần chạy sau | Chỉ có tác dụng với jar đã giải nén: 1722 → 1022 ms; với fat jar thì JVM báo không dùng được archive (lab B20) | [Production §8](springboot_production.md#8-khoi-ong-nhanh-hon-cds-aot-cache-native-image) |
| **CGLIB proxy** | Proxy tạo bằng lớp con của lớp bean; mặc định của Spring Boot | Method `final` không bị chặn và chạy trên proxy với field `null` (lab B2) | [Spring AOP §2](spring_aop.md#2-hai-loai-proxy-va-loai-nao-uoc-chon) |
| **Chunk (Spring Batch)** | Đọc N mục, xử lý, ghi cả N trong một transaction | Lỗi giữa chunk thì cả chunk rollback: lỗi ở dòng 57 với chunk 10 để lại 50 dòng (lab B16) | [Scheduling §7.1](springboot_scheduling.md#71-bon-khai-niem) |
| **Circuit breaker** | Ngừng gọi dịch vụ đang hỏng khi tỉ lệ lỗi vượt ngưỡng, thử lại sau một lúc | Resilience4j mặc định cần 100 lời gọi trong cửa sổ mới tính tỉ lệ (lab J49) | [Spring Cloud §6](spring_cloud.md#6-chiu-loi-circuit-breaker-retry-timeout) |
| **Condition report** | Báo cáo auto-configuration nào chạy, nào không, và vì sao | Bật bằng `--debug` hoặc endpoint `conditions` | [Boot Core §2.4](springboot_core.md#24-hoi-spring-boot-vi-sao) |
| **@ConditionalOnMissingBean** | Chỉ tạo bean khi chưa có bean cùng loại | Cơ chế giúp auto-configuration lùi lại khi bạn tự khai báo bean | [Boot Core §2.2](springboot_core.md#22-ieu-kien-quyet-inh-cai-nao-chay) |
| **@ConfigurationProperties** | Gom một nhóm property thành một kiểu có kiểm tra | Kiểu record không nhận giá trị mới sau `/actuator/refresh`, kiểu JavaBean thì có (lab B21) | [Boot Core §4.1](springboot_core.md#41-configurationproperties-nhom-property-thanh-mot-kieu) |
| **Connection pool (HikariCP)** | Tập kết nối database giữ sẵn để cho mượn | Mặc định 10 kết nối, chờ tối đa 30 giây rồi lỗi (lab B11) | [Data §2](springboot_data.md#2-pool-ket-noi-hikaricp) |
| **Consumer idempotent** | Consumer xử lý cùng một sự kiện nhiều lần mà kết quả như một lần | Khóa chống trùng là ID sự kiện, không phải offset; retry 3 lần giữ 1 dòng (lab B14) | [Messaging §4.3](springboot_messaging.md#43-retry-lap-lai-tac-dung-phu-a-commit) |
| **Context cache (test)** | Spring TestContext giữ application context đã dựng để dùng lại giữa các lớp test | Khóa gồm cả bean bị mock và property; tối đa 32 context; 15 lớp test dựng 6 context (lab B17) | [Testing §3](springboot_testing.md#3-context-cache-vi-sao-bo-test-cham) |
| **Cron (Spring)** | Biểu thức lịch 6 trường: giây phút giờ ngày tháng thứ | Biểu thức 5 trường kiểu Unix bị từ chối; không ghi `zone` thì theo múi giờ JVM, container thường UTC (lab B15) | [Scheduling §2.5](springboot_scheduling.md#25-cron-6-truong-va-mui-gio) |
| **CSRF** | Tấn công giả mạo request từ trang khác dùng cookie của nạn nhân | POST thiếu token trả 401 chứ không phải 403 khi `/error` chưa mở (lab B10) | [Security §6](spring_security.md#6-csrf-va-vi-sao-thieu-token-lai-ra-401) |

## D

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **@DataJpaTest** | Slice test dựng entity, repository, `EntityManager` | Mặc định thay database cấu hình sẵn bằng database nhúng, và mỗi test chạy trong transaction che lỗi lazy (lab B17) | [Testing §5](springboot_testing.md#5-datajpatest-database-bi-thay-va-transaction-che-loi) |
| **Dead letter topic** | Topic nhận message không xử lý được sau hết số lần thử | Không cấu hình thì `DefaultErrorHandler` bỏ qua message sau 10 lần, offset vẫn commit (lab J43) | [Messaging §4.2](springboot_messaging.md#42-khi-listener-nem-exception) |
| **DefaultErrorHandler** | Error handler mặc định của Spring Kafka: thử lại tại chỗ rồi bỏ qua | Thử lại lặp lại mọi tác dụng phụ đã commit trước exception (lab B14) | [Messaging §4.2](springboot_messaging.md#42-khi-listener-nem-exception) |
| **@DirtiesContext** | Đánh dấu context của test là bẩn, đóng sau lớp hoặc method test | Lớp sau cùng cấu hình phải dựng lại context (lab B17); hay bị dùng sai để chữa dữ liệu lẫn giữa test | [Testing §3](springboot_testing.md#3-context-cache-vi-sao-bo-test-cham) |
| **Dual write** | Ghi database và gửi message như hai thao tác độc lập | Transaction rollback vẫn để lại message đã gửi: 0 đơn, 1 message (lab B14) | [Messaging §6](springboot_messaging.md#6-ghi-database-roi-gui-message-dual-write) |

## E

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **EmbeddedKafkaKraftBroker** | Broker Kafka KRaft chạy trong JVM của test (`spring-kafka-test`) | Tự ghi địa chỉ vào thuộc tính hệ thống `spring.kafka.bootstrap-servers`, đè default properties (lab B14) | [Testing §8](springboot_testing.md#8-bien-http-va-broker) |
| **@EnableMethodSecurity** | Bật kiểm quyền theo method (`@PreAuthorize`...) | Thiếu annotation này thì `@PreAuthorize` bị bỏ qua hoàn toàn (lab B10) | [Security §7](spring_security.md#7-phan-quyen-theo-method-preauthorize) |
| **Executor (`applicationTaskExecutor`)** | Thread pool Spring Boot tạo cho `@Async` và request bất đồng bộ của MVC | 8 thread, hàng đợi không giới hạn, nên `max-size` một mình không đổi gì (lab B15) | [Scheduling §3.2](springboot_scheduling.md#32-vi-sao-max-size-mot-minh-khong-co-tac-dung) |
| **Externalized configuration** | Cấu hình đọc từ nhiều nguồn ngoài mã: file, biến môi trường, tham số | File `application.properties` cạnh jar thắng file profile đóng gói trong jar (lab B7) | [Boot Core §6.1](springboot_core.md#61-ai-thang-khi-mot-property-uoc-at-nhieu-noi) |

## F

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Fat jar (executable jar)** | Một jar chứa ứng dụng cùng mọi thư viện, chạy bằng `java -jar` | Chia 4 layer; layer `application` chỉ 136 KB trong jar 57,7 MB (lab B20) | [Production §7](springboot_production.md#7-ong-goi-jar-co-layer-va-anh-container) |
| **Filter chain (Security)** | Chuỗi servlet filter của Spring Security đứng trước Spring MVC | Mặc định 16 filter; bảo mật xảy ra trước controller (lab B10) | [Security §2](spring_security.md#2-kien-truc-mot-chuoi-filter-ung-truoc-spring-mvc) |
| **fixedRate / fixedDelay** | Nhịp `@Scheduled` tính từ lúc bắt đầu / lúc kết thúc lần trước | Với scheduler mặc định, một method không chạy chồng với chính nó trừ khi thêm `@Async`; bật virtual thread thì `fixedRate` chạy chồng tới 11 lần (lab B15) | [Scheduling §2.3](springboot_scheduling.md#23-fixedrate-fixeddelay-va-chay-chong) |
| **Flyway / Liquibase** | Công cụ migration schema có phiên bản | Có công cụ migration thì `ddl-auto` mặc định `none`; đổi schema theo kiểu mở rộng rồi thu hẹp vì bản cũ và bản mới chạy song song lúc deploy | [Data §13](springboot_data.md#13-migration-schema-flyway-va-liquibase) |

## G

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Graceful shutdown** | Khi tắt, server ngừng nhận kết nối mới và chờ request đang chạy | Mặc định từ Boot 3.4; request 2 giây đang chạy vẫn xong, `close()` 1814 ms (lab B19) | [Production §6](springboot_production.md#6-graceful-shutdown-deploy-khong-mat-request) |

## H

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **hasRole / hasAuthority** | Kiểm vai trò (thêm tiền tố `ROLE_`) / kiểm quyền nguyên văn | Người dùng có quyền `ADMIN` (không tiền tố) bị `hasRole("ADMIN")` từ chối (lab B10) | [Security §5](spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) |
| **Health group** | Nhóm kiểm tra health có đường dẫn riêng, như `liveness`, `readiness` | Mặc định không chứa kiểm tra database hay dịch vụ ngoài (lab B18) | [Production §3](springboot_production.md#3-health-liveness-khac-readiness) |
| **HealthIndicator** | Bean kiểm một thành phần và trả UP/DOWN | Một kiểm tra báo DOWN làm `/actuator/health` tổng thành 503 (lab B18) | [Production §3](springboot_production.md#3-health-liveness-khac-readiness) |
| **Histogram (metric)** | Bucket đếm request theo khoảng thời gian, dùng để tính percentile gộp | Mặc định không xuất; bật thêm khoảng 70 chuỗi bucket cho mỗi mẫu URL (lab B18) | [Production §4.3](springboot_production.md#43-percentile-gop-nhieu-instance-can-histogram) |
| **HTTP Service Client** | Client HTTP khai báo bằng interface `@HttpExchange`, Spring tạo phần cài đặt | Được khuyên thay OpenFeign; vẫn phải đặt timeout | [Spring Cloud §5](spring_cloud.md#5-http-client-openfeign-va-http-service-clients) |

## I

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Isolation level** | Mức cô lập của transaction: thấy thay đổi của transaction khác tới đâu | Mặc định là của database (SQL Server: READ COMMITTED) | [Data §6](springboot_data.md#6-isolation-va-readonly) |

## J

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **JobInstance / JobExecution** | Một lần chạy nghiệp vụ (tên job + tham số định danh) / một lần thử của nó | Chạy lại cùng tham số sau khi đã xong thì bị từ chối (`JobInstanceAlreadyCompleteException`, lab B16) | [Scheduling §7.1](springboot_scheduling.md#71-bon-khai-niem) |
| **JobRepository (Spring Batch)** | Nơi lưu metadata của job: lần chạy, vị trí đã xử lý | Chỉ có `spring-boot-starter-batch` thì là kho trong bộ nhớ: restart xử lý lại từ đầu và ghi trùng (lab B16) | [Scheduling §7.2](springboot_scheduling.md#72-spring-boot-4-hai-loai-job-repository) |
| **JWT** | Token tự chứa thông tin, ký bởi bên phát, kiểm được không cần gọi lại | Không thu hồi được trước khi hết hạn; dùng resource server, không tự viết filter | [Security §9](spring_security.md#9-session-jwt-hay-opaque-token) |

## K

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Kafka transaction** | Transaction của Kafka bao các bản ghi gửi đi và offset của consumer | Không bao database: không làm việc ghi database và gửi message thành nguyên tử | [Messaging §6](springboot_messaging.md#6-ghi-database-roi-gui-message-dual-write) |
| **KafkaTemplate** | API gửi message của Spring Kafka | `send()` ném ngay với lỗi phía producer, chặn tới `max.block.ms` khi không có broker, chỉ thất bại trong future với lỗi phía broker (lab B14) | [Messaging §3](springboot_messaging.md#3-kafkatemplatesend-ba-cach-that-bai) |

## L

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Layered jar** | Jar chia layer theo tần suất thay đổi để ảnh container dùng lại được cache | Thứ tự: `dependencies`, `spring-boot-loader`, `snapshot-dependencies`, `application` (lab B20) | [Production §7](springboot_production.md#7-ong-goi-jar-co-layer-va-anh-container) |
| **Lazy initialization** | Chỉ tạo bean khi được dùng lần đầu | Bean lỗi không chặn khởi động; lỗi dời sang request đầu tiên (lab B6) | [Boot Core §7](springboot_core.md#7-khoi-ong-nhanh-hon-lazy-init-va-cac-lua-chon-khac) |
| **LazyInitializationException** | Đọc quan hệ lazy khi persistence context đã đóng | Không xảy ra trong `@DataJpaTest` (có transaction của test) nhưng xảy ra ở service không có transaction (lab B17) | [Testing §5](springboot_testing.md#5-datajpatest-database-bi-thay-va-transaction-che-loi) |
| **Listener container** | Vòng lặp của Spring Kafka/AMQP: lấy message, gọi listener, commit | Mỗi `@KafkaListener` một container; `concurrency` vượt số partition thì consumer thừa ngồi không (lab B14) | [Messaging §4.1](springboot_messaging.md#41-container-lam-gi) |
| **Liveness / readiness probe** | Kubernetes hỏi: có cần khởi động lại không / có nên gửi request không | Trỏ liveness vào health tổng thì một dịch vụ ngoài sập làm mọi pod bị khởi động lại (lab B18) | [Production §3](springboot_production.md#3-health-liveness-khac-readiness) |
| **LoadBalancer (Spring Cloud)** | Chọn một instance cho mỗi request ngay trong client | Mặc định vòng tròn; instance đã dừng vẫn nhận request nếu danh sách chưa cập nhật (lab B21) | [Spring Cloud §4](spring_cloud.md#4-tim-service-va-can-bang-tai-phia-client) |
| **lockAtMostFor / lockAtLeastFor** | Thời gian tối đa / tối thiểu ShedLock giữ khóa | `lockAtMostFor` ngắn hơn thời gian job thì hai instance chạy chồng (lab B15) | [Scheduling §5.1](springboot_scheduling.md#51-shedlock-lam-gi) |

## M

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Management port** | `management.server.port`: cổng riêng cho actuator | Probe vẫn được trả lời khi thread Tomcat của ứng dụng đã hết | [Production §2](springboot_production.md#2-actuator-spring-boot-mo-san-nhung-gi) |
| **Micrometer** | API đo lường trung lập; Spring Boot đo sẵn HTTP, JVM, pool | Tag `uri` theo mẫu URL nên 50 mã đơn vẫn 1 chuỗi (lab B18) | [Production §4.1](springboot_production.md#41-tag-theo-mau-url-khong-theo-gia-tri) |
| **@MockitoBean** | Thay một bean trong context test bằng mock Mockito (Spring Framework 6.2+) | Mỗi tổ hợp mock khác nhau là một context mới; `@MockBean` đã bị gỡ ở Boot 4 (lab B17) | [Testing §3](springboot_testing.md#3-context-cache-vi-sao-bo-test-cham) |
| **MockMvc** | Gọi `DispatcherServlet` trong bộ nhớ, không qua Tomcat | Chạy trên thread của test nên tham gia transaction của test và được rollback (lab B17) | [Testing §6](springboot_testing.md#6-transactional-trong-test-mockmvc-rollback-cong-that-thi-khong) |

## N

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **N+1** | Một truy vấn lấy danh sách cộng N truy vấn lấy quan hệ của từng phần tử | Lazy loading trong vòng lặp; sửa bằng `join fetch`, entity graph, batch fetch (lab J12) | [Data §10](springboot_data.md#10-hieu-nang-truy-van-jpa-n1-projection-truy-van-ong) |
| **Native image** | Ứng dụng biên dịch trước thành file chạy được, không cần JVM (GraalVM) | Khởi động mili giây nhưng build lâu, không có JIT, reflection phải khai báo (lab J39) | [Production §8](springboot_production.md#8-khoi-ong-nhanh-hon-cds-aot-cache-native-image) |

## O

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Open-in-view** | Giữ persistence context (và kết nối) mở suốt request web | Bật mặc định; 8 request chậm giữ 8 kết nối, tắt đi thì 0 (lab B13) | [Data §9](springboot_data.md#9-open-in-view-mac-inh-giu-ket-noi-suot-request) |
| **OpenFeign** | Client HTTP khai báo bằng interface của Spring Cloud | Feature-complete từ 2022.0: chỉ sửa lỗi; chuyển sang HTTP Service Clients | [Spring Cloud §5](spring_cloud.md#5-http-client-openfeign-va-http-service-clients) |
| **Outbox** | Ghi sự kiện vào bảng `outbox` cùng transaction với dữ liệu, poller gửi sau | Giao ít nhất một lần: poller lỗi sau khi gửi thì có 2 bản (lab B14) | [Messaging §7](springboot_messaging.md#7-outbox-ghi-su-kien-vao-database-truoc) |

## P

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **@PreAuthorize** | Kiểm quyền bằng biểu thức trước khi chạy method | Bị bỏ qua khi thiếu `@EnableMethodSecurity` hoặc khi gọi qua `this` (lab B10) | [Security §7](spring_security.md#7-phan-quyen-theo-method-preauthorize) |
| **@Primary / @Priority / @Fallback** | Cách phân định khi có nhiều bean cùng kiểu | Thứ tự từ Spring 6.2: `@Primary`, ứng viên duy nhất không `@Fallback`, tên tham số, rồi `@Priority`; tham số `smsNotifier` nhận bean `smsNotifier` dù bean kia có `@Priority` cao hơn, nhưng với hai ứng viên, bean `@Fallback` thua dù trùng tên (lab B8) | [Spring Core §5](spring_core.md#5-spring-chon-bean-nao-e-tiem) |
| **ProblemDetail** | Body lỗi theo RFC 9457 (`type`, `title`, `status`, `detail`) | Bật `problemdetails` chỉ đổi format cho exception của Spring MVC, không cho exception của bạn (lab B9) | [Web §4](springboot_web.md#4-loi-tra-ve-cho-client) |
| **Profile** | Nhóm cấu hình và bean bật theo môi trường | File profile trong jar thua file `application.properties` để cạnh jar (lab B7) | [Boot Core §6.2](springboot_core.md#62-profile) |
| **Propagation** | Cách method `@Transactional` tham gia transaction đang có | `REQUIRES_NEW` cần kết nối thứ hai: pool 2 với hai luồng thì treo tới hết timeout (lab B11) | [Data §5](springboot_data.md#5-propagation-va-cai-gia-cua-requires_new) |
| **Prototype scope** | Mỗi lần xin là một bean mới | Tiêm vào singleton thì chỉ tạo một lần; scoped proxy tạo mới cho mỗi lời gọi method (lab B5) | [Spring Core §6](spring_core.md#6-scope-singleton-prototype-va-cai-bay-o-giua) |
| **Proxy** | Object đứng trước bean thật, chặn lời gọi để thêm hành vi | Lời gọi qua `this` không đi qua proxy | [Spring AOP §2](spring_aop.md#2-hai-loai-proxy-va-loai-nao-uoc-chon) |

## Q

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Quartz** | Scheduler lưu Job và Trigger, có thể trong database | Spring Boot mặc định lưu trong bộ nhớ: khởi động lại là mất lịch; `misfireThreshold` 60 giây | [Scheduling §6](springboot_scheduling.md#6-quartz-lich-uoc-luu-lai) |

## R

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **RANDOM_PORT** | `@SpringBootTest` khởi động Tomcat thật trên cổng ngẫu nhiên | Request chạy trên thread của Tomcat, transaction của test không rollback được dữ liệu (lab B17) | [Testing §6](springboot_testing.md#6-transactional-trong-test-mockmvc-rollback-cong-that-thi-khong) |
| **Readiness state** | Ứng dụng có đang nhận traffic không (`ACCEPTING_TRAFFIC`/`REFUSING_TRAFFIC`) | Readiness thất bại thì Kubernetes gỡ pod khỏi load balancer, không giết pod | [Production §3](springboot_production.md#3-health-liveness-khac-readiness) |
| **@RefreshScope** | Bean được tạo lại sau `/actuator/refresh` | Chỉ bean này (và `@ConfigurationProperties` JavaBean) thấy giá trị mới; `@Value` trong singleton giữ giá trị cũ (lab B21) | [Spring Cloud §3](spring_cloud.md#3-cau-hinh-luc-chay-refresh-khong-toi-moi-bean) |
| **Relaxed binding** | Một property khớp nhiều cách viết: `max-attempts`, `MAX_ATTEMPTS`... | Biến môi trường `LAB_RETRY_MAXATTEMPTS` và `LAB_RETRY_MAX_ATTEMPTS` đều gán được (lab B7) | [Boot Core §6.3](springboot_core.md#63-bien-moi-truong-va-relaxed-binding) |
| **Release train** | BOM gom các module Spring Cloud đã kiểm cùng nhau | Boot 4.2.x đi với 2026.0.x; lệch thì ứng dụng không khởi động | [Spring Cloud §2](spring_cloud.md#2-release-train-phai-khop-spring-boot) |
| **ResourcelessJobRepository** | Kho metadata Batch trong bộ nhớ, chỉ giữ một lần chạy | Tài liệu Batch: không dùng khi cần restart; lab B16 ghi trùng 50 dòng sau restart | [Scheduling §7.3](springboot_scheduling.md#73-restart-sau-loi-jdbc-va-trong-bo-nho) |
| **Rollback rule** | Exception nào làm transaction rollback | Mặc định chỉ unchecked exception và `Error`; exception checked vẫn commit (lab B11) | [Data §4](springboot_data.md#4-quy-tac-rollback) |

## S

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Saga** | Chuỗi transaction cục bộ qua nhiều service, mỗi bước có hành động bù | Mỗi bước là một bài toán dual write: cần outbox và consumer idempotent | [Messaging §9](springboot_messaging.md#9-saga-mot-nghiep-vu-trai-qua-nhieu-service) |
| **Scheduler (`TaskScheduler`)** | Bộ lập lịch chạy các method `@Scheduled` | Mặc định 1 thread: một job chậm làm trễ mọi job khác (lab B15) | [Scheduling §2.1](springboot_scheduling.md#21-spring-boot-tao-gi) |
| **SecurityContext** | Nơi giữ người dùng đã xác thực, mặc định trong `ThreadLocal` | Không tự sang thread khác: `@Async` hay executor thấy `null` (lab B10) | [Security §8](spring_security.md#8-securitycontext-khong-tu-i-sang-thread-khac) |
| **Self-invocation** | Method gọi method khác của cùng bean qua `this` | Bỏ qua proxy: `@Transactional`, `@Async`, `@Cacheable`, `@PreAuthorize` đều không chạy (lab B3) | [Spring AOP §4](spring_aop.md#4-self-invocation-loi-hay-gap-nhat) |
| **@ServiceConnection** | Spring Boot lấy URL, user, mật khẩu thẳng từ container Testcontainers | Thay cho `@DynamicPropertySource`; có từ Boot 3.1 | [Testing §7](springboot_testing.md#7-h2-hay-database-that-testcontainers) |
| **ShedLock** | Khóa dùng chung để chỉ một instance chạy job mỗi lần | Instance không lấy được khóa bỏ qua lần đó, không chạy bù (lab B15) | [Scheduling §5.1](springboot_scheduling.md#51-shedlock-lam-gi) |
| **show-values (env)** | Thuộc tính quyết định `/actuator/env` có hiện giá trị không | Mặc định `never` từ Boot 3.0: mọi giá trị bị che, kể cả giá trị thường (lab B18) | [Production §2](springboot_production.md#2-actuator-spring-boot-mo-san-nhung-gi) |
| **Shutdown phase timeout** | `spring.lifecycle.timeout-per-shutdown-phase`: thời gian chờ tối đa của mỗi pha khi tắt | Mặc định 30 giây; hết thì request và job đang chạy bị ngắt (lab B15, B19) | [Production §6](springboot_production.md#6-graceful-shutdown-deploy-khong-mat-request) |
| **SimpleAsyncTaskScheduler** | Scheduler Spring Boot dùng khi bật virtual thread | `fixedRate`/cron giao mỗi lần cho thread mới mà không chờ lần trước; `fixedDelay` chung một thread (lab B15) | [Scheduling §2.2](springboot_scheduling.md#22-mot-job-cham-lam-tre-moi-job-khac) |
| **Singleton scope** | Một bean cho cả container; mặc định | Không phải singleton của JVM: mỗi context một bản | [Spring Core §6](spring_core.md#6-scope-singleton-prototype-va-cai-bay-o-giua) |
| **Slice test** | Test chỉ dựng một tầng: `@WebMvcTest`, `@DataJpaTest`... | Phụ thuộc ngoài tầng phải mock: thiếu thì `NoSuchBeanDefinitionException` (lab B17) | [Testing §4](springboot_testing.md#4-slice-chi-dung-mot-tang) |
| **SmartLifecycle** | Bean có pha start/stop theo thứ tự `phase` cùng container | Executor và scheduler dùng pha stop để chờ task đang chạy khi tắt (Spring 6.1+) | [Scheduling §4](springboot_scheduling.md#4-tat-ung-dung-khi-job-ang-chay) |
| **Starter** | Dependency gom các thư viện và auto-configuration cho một công nghệ | Boot 4 đổi tên nhiều starter (`spring-boot-starter-webmvc`...) | [Boot Core §3](springboot_core.md#3-starter-va-tu-viet-auto-configuration) |

## T

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Testcontainers** | Thư viện chạy database, broker thật trong Docker cho test | Chạy trong container trên Docker Desktop cần `TESTCONTAINERS_HOST_OVERRIDE`; SQL Server trả lời khác H2 (lab B17) | [Testing §7](springboot_testing.md#7-h2-hay-database-that-testcontainers) |
| **Thread pool (Tomcat)** | Thread xử lý request của Tomcat | Mặc định 200; bật virtual thread thì `threads.max` bị bỏ qua (lab B9) | [Web §2](springboot_web.md#2-thread-pool-cua-tomcat-bao-nhieu-request-chay-cung-luc) |
| **Tracing sampling** | Tỉ lệ request được ghi trace | Spring Boot mặc định 10% (lab J44 đo cùng tỉ lệ) | [Production §5](springboot_production.md#5-tracing-theo-mot-request-qua-nhieu-service) |
| **@Transactional** | Proxy mở, commit, rollback transaction quanh method | Không có tác dụng qua `this`, trên method `final`; exception bị bắt ở tầng trên vẫn làm rollback cả transaction (lab B3, B11) | [Data §3](springboot_data.md#3-transactional-lam-gi) |
| **@TransactionalEventListener** | Listener chạy theo pha của transaction (mặc định sau commit) | Không chạy khi transaction rollback (lab B11) | [Data §7](springboot_data.md#7-su-kien-sau-commit-transactionaleventlistener) |

## U

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **UnexpectedRollbackException** | Commit thất bại vì transaction đã bị đánh dấu chỉ được rollback | Method con lỗi, method cha bắt rồi chạy tiếp: mất cả dữ liệu của method cha (lab B11) | [Data §4](springboot_data.md#4-quy-tac-rollback) |

## V

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **@Validated** | Bật kiểm tra ràng buộc cho tham số method qua proxy | Đặt lên controller thì tham số sai trả 500 thay vì 400 (lab B9) | [Web §5](springboot_web.md#5-validation-400-hay-500) |
| **@Value** | Tiêm một property vào field hoặc tham số | Gán một lần lúc tạo bean; không đổi sau refresh nếu bean là singleton (lab B21) | [Boot Core §4.2](springboot_core.md#42-value-hay-configurationproperties) |
| **Virtual thread (Spring Boot)** | `spring.threads.virtual.enabled=true`: Tomcat, `@Async`, scheduler chạy trên virtual thread | Chỗ nghẽn dời sang pool database; `max-size` và `threads.max` không còn tác dụng; job `@Scheduled` `fixedRate` chạy chồng chính nó (lab B9, B15) | [Web §2](springboot_web.md#2-thread-pool-cua-tomcat-bao-nhieu-request-chay-cung-luc) |

## W

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **WebFlux** | Ngăn xếp web reactive, không chặn thread | Không nhanh hơn MVC khi code vẫn gọi API chặn; virtual thread thường là lựa chọn đơn giản hơn | [Web §7](springboot_web.md#7-spring-mvc-hay-webflux) |
| **@WebMvcTest** | Slice test chỉ dựng tầng Spring MVC và `MockMvc` | 127 bean so với 234 của context đầy đủ; không có repository, không có `DataSource` (lab B17) | [Testing §4](springboot_testing.md#4-slice-chi-dung-mot-tang) |
