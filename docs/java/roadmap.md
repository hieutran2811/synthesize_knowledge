---
title: "Roadmap Tổng Hợp Kiến Thức Java"
topic: java
level: mixed
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 LTS (Eclipse Temurin 21.0.13.1+2, mã nguồn tag jdk-21.0.13+9) làm chuẩn, đối chiếu Java 11 (Temurin 11.0.33.1+1); Hibernate 6.6.59, HikariCP 6.3.3, mssql-jdbc 12.10.2 cho phần dữ liệu làn sóng A; Spring Boot 4.2.1 (Spring Data JPA 4.2.1, Hibernate 7.4.18, mssql-jdbc 13.6.3, Logback 1.6.8, SLF4J 2.0.20, JUnit 6.1.3, Mockito 5.24.0, AssertJ 3.27.7) cho các bài làn sóng B dùng thư viện; làn sóng C: Jackson 2.21.9/3.1.9, Hibernate Validator 9.1.6, gRPC 1.84.1, Protobuf 4.36.2, Kafka 4.4.0 (client và broker), Spring Kafka/AMQP 4.2.1, RabbitMQ 4.4.2, Micrometer 1.18.1, OpenTelemetry 1.68.0, Reactor 3.9.1, Resilience4j 2.4.0, GraalVM CE 21.0.2"
source_count: 0
---

# Roadmap Tổng Hợp Kiến Thức Java

> Thuật ngữ: [Glossary](glossary.md) · Bắt đầu: [Tổng quan](java_knowledge.md).

Trang này có ba phần: **đường học** (đọc theo thứ tự nào, tự kiểm thế nào), **trạng thái từng bài** của topic, và **bằng chứng** (lab, review) ở cuối cho người bảo trì.

## 1. Đường học

Đường học dưới đây đi qua các bài đã viết lại theo chuẩn hiện tại (nguồn ghim phiên bản, số đo lab, phần tự giải thích). Trả lời được câu tự kiểm thì qua mốc.

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 0 | [Tổng quan](java_knowledge.md) | Lần theo một request: chặng nào làm 30 giây đầu sau deploy chậm? |
| 1 | [Runtime Data Areas](jvm/runtime_data_areas.md) | Container 2 GB, không đặt `-Xmx`: heap tối đa bao nhiêu, và vì sao `-Xmx2g` dẫn tới OOMKilled? |
| 2 | [ClassLoader](jvm/classloader.md) | Vì sao `ClassCastException: X cannot be cast to X` không phải lỗi của JVM? |
| 3 | [JIT](jvm/jit_compiler.md) | Vì sao micro-benchmark tự viết ra 0,3 ns mỗi lần gọi là không đáng tin? |
| 4 | [GC](jvm/gc.md) | Pod `limits.cpu: 1` chạy GC nào, và vì sao ZGC vẫn có độ trễ cao khi object sống vừa đủ lâu? |
| 5 | [Java Memory Model](jvm/java_memory_model.md) | Vì sao vòng `while (!stop)` dừng được với `-Xint` mà không dừng khi có JIT? |
| 6 | [Concurrency](core/concurrency.md) | Pool `core 5, max 50` với hàng đợi không giới hạn có tối đa bao nhiêu thread? |
| 7 | [Concurrency nâng cao](core/concurrency_advanced.md) | Vì sao `LongAdder` nhanh hơn `AtomicLong`, và khi nào không dùng được nó? |
| 8 | [Virtual threads](modern/virtual_threads.md) | 200 virtual thread chặn trong `synchronized` trên 2 carrier mất bao lâu, trên JDK 21? |
| 9 | [Collections internals](core/collections_internals.md) | `new HashMap<>(1000)` nhận 1.000 phần tử: có resize không? |
| 10 | [Exceptions](core/exceptions.md) | `return` trong `finally` làm gì với exception đang bay? |
| 11 | [JDBC](data/jdbc.md) | Hai nguyên nhân khiến chèn 10.000 dòng bằng autocommit chậm gấp khoảng 100 lần batch? |
| 12 | [JPA/Hibernate](data/jpa_hibernate.md) | Vì sao `persist` 10.000 entity với `batch_size=50` vẫn chạy 10.000 câu INSERT? |
| 13 | [Performance tuning](core/performance_tuning.md) | Dịch vụ chậm: bạn đo gì trước khi đổi GC? |
| 14 | [Tình huống suy luận](java_reasoning_cases.md) | Tự giải ba tình huống A–C trước khi mở phần đối chiếu, đạt các tiêu chí tự đánh giá |

**Chặng 2: thư viện lõi và Java hiện đại (làn sóng B).** Đọc sau chặng 1. Các mốc 15–20 về ngôn ngữ có thể đọc theo thứ tự bất kỳ; mốc 26–29 nên đọc sau mốc 10–12.

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 15 | [Generics](core/generics.md) | Vì sao `ClassCastException` do heap pollution nổ ở dòng **đọc** phần tử, không ở dòng đã nhét sai kiểu vào? |
| 16 | [Lambda](core/lambda.md) | Lambda có capture biến tốn bao nhiêu byte mỗi lần tạo khi được lưu lại, và vì sao dùng ngay tại chỗ thì có thể là 0? |
| 17 | [Stream API](core/streams.md) | Vì sao `parallel().forEach(list::add)` mất phần tử mà không báo lỗi, và `sorted()` làm gì với tính lười? |
| 18 | [Records](modern/records.md) | Giải tuần tự hóa một record có chạy phần kiểm tra trong compact constructor không? Vì sao hai record chứa mảng cùng nội dung lại không `equals`? |
| 19 | [Sealed classes](modern/sealed_classes.md) | Thêm một lớp con vào sealed interface: những `switch` nào gãy biên dịch, những `switch` nào vẫn im lặng? |
| 20 | [Pattern matching](modern/pattern_matching.md) | Type pattern lồng trong record pattern có khớp thành phần `null` không, và khi nào? |
| 21 | [String](core/strings.md) | Vì sao `s += c` trong vòng 40.000 lần cấp phát khoảng 800 MB, và vì sao `(\w+,?){1,50}$` có thể treo một thread? |
| 22 | [equals/hashCode](core/object_methods.md) | Sửa field tham gia `hashCode` sau khi đưa object vào `HashSet`: `contains` và `remove` trả gì? |
| 23 | [Collections](core/collections.md) | `TreeSet` với comparator chỉ so độ dài: thêm `"ab"`, `"cd"`, `"efg"` thì còn mấy phần tử? |
| 24 | [java.time](core/datetime.md) | Vì sao `YYYY-MM-dd` in ngày 28/12/2026 thành 2027, và vì sao giờ trong container lệch 7 giờ so với máy dev? |
| 25 | [I/O và NIO](core/io_nio.md) | Vì sao `Files.lines` không đóng làm service gãy sau khoảng 120 lời gọi khi giới hạn 128 file, dù GC có dọn? |
| 26 | [Error](core/errors.md) | Một worker thread chết vì `OutOfMemoryError`: JVM còn chạy không, và nên đặt cờ nào cho container? |
| 27 | [Logging](core/logging.md) | Một dòng `log.debug("x=" + x)` đang tắt tốn gì? `AsyncAppender` mặc định bỏ dòng nào khi hàng đợi gần đầy? |
| 28 | [Testing](core/testing.md) | Vì sao một test pass khi chạy riêng nhưng fail khi chạy cả lớp, và strict stubs của Mockito bắt lỗi gì? |
| 29 | [Spring Data JPA](data/spring_data_jpa.md) | Vì sao `save()` 100 entity có id tự gán chạy 200 câu SQL, và trang cuối của `Page` đắt hơn keyset ở đâu? |

**Chặng 3: hướng đối tượng, nền tảng, tích hợp và design pattern (làn sóng C).** Mốc 30–35 nên đọc trước 50–55; mốc 45–49 nên đọc sau mốc 11–13 và 26–27.

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 30 | [Polymorphism](oop/polymorphism.md) | Vì sao một chỗ gọi interface gặp 3 lớp cài đặt chậm hơn chỗ gặp 2 lớp, và khi nào điều đó đáng quan tâm? |
| 31 | [Inheritance](oop/inheritance.md) | Vì sao lớp con của `HashSet` đếm `addAll` 3 phần tử thành 6? |
| 32 | [Abstraction](oop/abstraction.md) | Thêm một method abstract vào interface đã phát hành: lớp cài đặt cũ chưa biên dịch lại gặp lỗi gì, vào lúc nào? |
| 33 | [Encapsulation](oop/encapsulation.md) | Field `private final List` vẫn bị sửa từ ngoài bằng cách nào, và JDK 21 khác JDK 11 ở reflection sâu vào JDK ra sao? |
| 34 | [Composition](oop/composition.md) | Lớp bọc tránh được những rủi ro nào của kế thừa, và nó có giới hạn gì? |
| 35 | [SOLID](oop/solid.md) | Vì sao `List.of` vi phạm Liskov có chủ ý, và kiểm Liskov bằng test thế nào? |
| 36 | [Enums](core/enums.md) | Chèn một hằng enum vào giữa danh sách: dữ liệu lưu bằng ordinal và `switch` đã biên dịch gặp chuyện gì? |
| 37 | [Nested classes](core/nested_classes.md) | Khi nào lớp lồng vẫn giữ object bao ngoài dù không dùng nó, kể cả với javac 21? |
| 38 | [Reflection & Annotations](core/reflection_annotations.md) | `Method.invoke` so với `MethodHandle` trong field `static final` tốn bao nhiêu, và vì sao reflection thấy `arg0`? |
| 39 | [Serialization](core/serialization.md) | Vì sao sửa 4 byte của dữ liệu đã serialize tạo được object vi phạm kiểm tra trong constructor? |
| 40 | [Jackson](core/json_jackson.md) | Nâng Spring Boot 3 lên 4: mặc định Jackson nào đổi với mapper Boot tự cấu hình, mặc định nào đã như vậy từ Boot 3, và cái nào đổi mà không báo lỗi? |
| 41 | [Bean Validation](core/bean_validation.md) | Vì sao `@Size` và `@Email` cho qua `null`, và object lồng thiếu `@Valid` thì sao? |
| 42 | [Modules](modern/java_modules.md) | Split package trên class path và module path khác nhau thế nào; `jlink` nhỏ được bao nhiêu? |
| 43 | [GraalVM native image](modern/graalvm_native.md) | Vì sao bản build GraalVM mặc định có thể vẫn cần JVM, và native image thật được gì? |
| 44 | [Build tools](build/build_tools.md) | Vì sao `dependencyManagement` không sửa được xung đột phiên bản viết thẳng trong POM, và lỗi lộ ra lúc nào? |
| 45 | [Networking & HTTP](core/networking_http.md) | `HttpClient` mặc định thiếu những timeout nào, và 50 request đồng thời tới một host mở bao nhiêu kết nối? |
| 46 | [gRPC & Protobuf](core/grpc_protobuf.md) | Dùng lại số field với kiểu khác thì chuyện gì xảy ra, và server có dừng khi client hết deadline không? |
| 47 | [Messaging](core/messaging.md) | Auto-commit làm mất message khi nào, và Spring Kafka, Spring AMQP mặc định xử lý message lỗi thế nào? |
| 48 | [Observability](core/observability.md) | Vì sao không được lấy trung bình p95 của các instance, và vì sao trace đứt khi đi qua executor? |
| 49 | [Reactive](core/reactive.md) | Vì sao `retry()` có thể trừ tiền ba lần, và chặn trên `Schedulers.parallel()` làm gì với cả ứng dụng? |
| 50 | [Creational](patterns/creational.md) | Cách tạo singleton nào chống được cả reflection lẫn serialization mà không cần thêm code? |
| 51 | [Structural](patterns/structural.md) | Vì sao `@Transactional` bị bỏ qua khi method được gọi qua `this`? |
| 52 | [Behavioral](patterns/behavioral.md) | Sự kiện Spring chạy trên thread nào, và một listener lỗi ảnh hưởng gì tới publisher? |
| 53 | [Enterprise patterns](patterns/patterns_enterprise.md) | Circuit breaker Resilience4j mặc định cần bao nhiêu lời gọi mới mở, và retry mặc định thử lại exception nào? |
| 54 | [Patterns với Java hiện đại](patterns/patterns_modern_java.md) | Sealed type + `switch` bảo vệ bạn tới đâu khi thêm kiểu mới, và khi nào gặp `MatchException`? |
| 55 | [Anti-patterns](patterns/antipatterns.md) | Ba cách viết có `synchronized` mà vẫn mất lần cộng là gì? |

**Theo vai:**

| Vai | Đọc trước | Có thể bỏ qua lúc đầu |
|---|---|---|
| Backend developer | Mốc 0, 1, 6, 8, 11, 12, 13, rồi 17, 22, 24, 26–29, rồi 40, 41, 45–53 | 2, 7, 19, 37, 42 |
| Người vận hành, DevOps | Mốc 0, 1, 3, 4, 13, rồi 24–27, rồi 42–45, 47, 48 | 9, 10, 12, 15–20, 30–35 |
| Người viết thư viện, hạ tầng | Mốc 1–7, 9, rồi 15–23, rồi 30–44, 54 | 11, 12, 29, 53 |

<span id="nen-tang-java"></span>
<span id="jvm-internals"></span>
<span id="java-core-api"></span>
<span id="data-access"></span>
<span id="modern-java-1621"></span>

## 2. Ma trận kiến thức

Theo [khung chung](../learning_framework.md), mỗi topic phải trả lời 16 câu hỏi I01–I16. Trạng thái cho phần đã viết lại:

| Mục | Bài chịu trách nhiệm | Bằng chứng |
|---|---|---|
| I01 bài toán và ranh giới | [Tổng quan §5](java_knowledge.md#5-khi-nao-java-la-lua-chon-tot), [Virtual threads §7](modern/virtual_threads.md#7-khi-nao-nen-dung) | Lab J5; quyết định có điều kiện ở [Reactive §9](core/reactive.md#9-reactive-hay-virtual-thread) (lab J45), [Enterprise patterns §1](patterns/patterns_enterprise.md#1-tam-pattern-ba-nhom-van-e) |
| I02 mô hình và thuật ngữ | [Glossary](glossary.md), [Runtime Data Areas §1](jvm/runtime_data_areas.md#1-mot-chuong-trinh-java-chay-trong-nhung-vung-nho-nao) | 262 thuật ngữ có link tới mục giải thích |
| I03 kiến trúc | [Runtime Data Areas](jvm/runtime_data_areas.md), [ClassLoader §3](jvm/classloader.md#3-ba-loader-co-san-va-mo-hinh-uy-quyen-cho-cha), [Modules](modern/java_modules.md), [GraalVM](modern/graalvm_native.md) | Lab J7, J38, J39 |
| I04 cấu trúc dữ liệu | [Collections internals](core/collections_internals.md), [Runtime Data Areas §5.2](jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte), [Collections §7](core/collections.md#7-chon-collection-nao), [String §1](core/strings.md#1-ben-trong-mot-string) | Lab J1, J4, J10, J20, J22 |
| I05 đường đi của một yêu cầu | [Tổng quan §1](java_knowledge.md#1-java-chay-the-nao-lan-theo-mot-request), [JDBC](data/jdbc.md), [HTTP](core/networking_http.md), [gRPC](core/grpc_protobuf.md) | Lab J11, J41, J42 |
| I06 thuật toán | [JIT §2–3](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap), [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung), [Concurrency §3](core/concurrency.md#3-threadpoolexecutor-pool-khong-chay-nhu-ten-goi) | Lab J4, J8, J29, J45; mã nguồn jdk-21.0.13+9, Reactor 3.9.1, Resilience4j 2.4.0 |
| I07 vòng đời, công việc nền | [GC](jvm/gc.md), [ClassLoader §5](jvm/classloader.md#5-khi-nao-class-uoc-do-khoi-bo-nho), [Messaging](core/messaging.md) (commit, rebalance) | Lab J3, J7, J43 |
| I08 đồng thời và tính đúng | [JMM](jvm/java_memory_model.md), [Concurrency](core/concurrency.md), [Stream §7](core/streams.md#7-parallel-stream-khi-nao-nhanh-khi-nao-sai), [java.time §5](core/datetime.md#5-inh-dang-datetimeformatter-va-hai-bay) (`SimpleDateFormat` dùng chung) | Lab J2, J9, J17, J23, J45, J50; [Anti-patterns](patterns/antipatterns.md) |
| I09 phân tán và giao tiếp | [JDBC §6–7](data/jdbc.md#6-connection-pool-hikaricp), [HTTP](core/networking_http.md), [gRPC](core/grpc_protobuf.md), [Messaging](core/messaging.md), [Enterprise patterns](patterns/patterns_enterprise.md) | Lab J11, J41, J42, J43 (Kafka và RabbitMQ thật), J49 |
| I10 tài nguyên và hiệu năng | [Performance tuning](core/performance_tuning.md), [GC §4](jvm/gc.md#4-so-o-mot-tai-bon-collector) | Lab J3, J11, J12, J13, J39, J44 |
| I11 lỗi và khôi phục | [Exceptions](core/exceptions.md), [Runtime Data Areas §8](jvm/runtime_data_areas.md#8-hong-o-vung-nao-thi-thay-gi), [Error](core/errors.md) | Lab J6, J25, J43 (dead letter), J49 (circuit breaker, retry, bulkhead), J50 |
| I12 bảo mật và cách ly | [JDBC §3](data/jdbc.md#3-preparedstatement-an-toan-va-co-plan-dung-lai) (SQL injection), [ClassLoader §4](jvm/classloader.md#4-danh-tinh-cua-class-ten-cong-loader) (cách ly), [I/O §8](core/io_nio.md#8-java-serialization-tien-nhung-nguy-hiem) (giải tuần tự hóa, `ObjectInputFilter`) | [Serialization](core/serialization.md), [Jackson](core/json_jackson.md), [Bean Validation](core/bean_validation.md), [Modules](modern/java_modules.md); lab J35–J38. Bảo mật ứng dụng rộng hơn thuộc topic Security |
| I13 quan sát và chẩn đoán | [Performance tuning §2–3](core/performance_tuning.md#2-jfr-hop-en-co-san-trong-jdk), [GC §6](jvm/gc.md#6-oc-gc-log), [Logging](core/logging.md) | Lab J13, J26, J44; [Observability](core/observability.md) |
| I14 phiên bản | Khung "Java 11 khác gì" ở mọi bài, [Tổng quan §4](java_knowledge.md#4-nang-java-11-len-21-uoc-gi-phai-kiem-gi), [I/O §6](core/io_nio.md#6-charset-noi-du-lieu-tieng-viet-hong-am-tham) (charset mặc định) | Lab J0, J14, J24 chạy cả JDK 11 và 21; J19 biên dịch bằng javac 21 với `--release 11` và `--release 17`; J31, J33, J41, J47 chạy cả hai JDK; mặc định đổi theo phiên bản thư viện: Jackson 3 (J36), tên DLT từ Spring Kafka 3.3 (J43) |
| I15 tích hợp và đánh đổi | [JPA/Hibernate](data/jpa_hibernate.md), [JDBC §8](data/jdbc.md#8-jdbc-thuan-jdbctemplate-hay-orm), [Spring Data JPA](data/spring_data_jpa.md), [Testing §4](core/testing.md#4-mock-stub-spy-hay-fake) | Lab J12, J27, J28, J40; [Build tools](build/build_tools.md), [Messaging](core/messaging.md), các bài design pattern |
| I16 thực nghiệm và mã nguồn | Mọi bài: mục "Thử trên máy của bạn" | Lab J0–J50; mã nguồn tag jdk-21.0.13+9 và tag của từng thư viện đã ghim |

Phần **vận dụng** (từ triệu chứng tới quyết định có điều kiện, [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu)) của I06, I08, I10, I13, I15 nằm ở [Tình huống suy luận](java_reasoning_cases.md).

<span id="cau-truc-thu-muc"></span>
<span id="muc-luc-noi-dung-hien-co"></span>
<span id="chu-thich-trang-thai"></span>
<span id="oop-huong-oi-tuong"></span>
<span id="design-patterns-gof"></span>
<span id="spring-framework"></span>
<span id="advanced-topics-bo-sung"></span>
<span id="production-infrastructure-bo-sung"></span>
<span id="bo-sung-2026-06-core-language-data-cloud-build-lap-gap-chuyen-gia"></span>

## 3. Trạng thái từng bài

"Đã viết lại" nghĩa là bài theo chuẩn hiện tại; các bài còn lại giữ nội dung cũ (`review_status: needs_review`, chưa ghim phiên bản, chưa có nguồn) cho tới làn sóng của chúng. Thư mục `spring/` sẽ chuyển sang topic Spring Boot, nơi giữ bản chuẩn về Spring.

| Bài | Trạng thái |
|---|---|
| [Build Tools: Maven & Gradle (Deep Dive)](build/build_tools.md) | Đã viết lại (làn sóng C) |
| [Bean Validation / Hibernate Validator (Deep Dive)](core/bean_validation.md) | Đã viết lại (làn sóng C) |
| [Collections Framework (Deep Dive)](core/collections.md) | Đã viết lại (làn sóng B) |
| [Collections Internals – Advanced Deep Dive](core/collections_internals.md) | Đã viết lại (làn sóng A) |
| [Concurrency & Multithreading (Deep Dive)](core/concurrency.md) | Đã viết lại (làn sóng A) |
| [Concurrency nâng cao: ForkJoin, lock-free và các mẫu an toàn](core/concurrency_advanced.md) | Đã viết lại (làn sóng A) |
| [Date/Time API (java.time)](core/datetime.md) | Đã viết lại (làn sóng B) |
| [Enums Deep Dive](core/enums.md) | Đã viết lại (làn sóng C) |
| [Java Error – Deep Dive](core/errors.md) | Đã viết lại (làn sóng B) |
| [Exception Handling (Deep Dive)](core/exceptions.md) | Đã viết lại (làn sóng A) |
| [Generics (Deep Dive)](core/generics.md) | Đã viết lại (làn sóng B) |
| [gRPC & Protobuf – Java](core/grpc_protobuf.md) | Đã viết lại (làn sóng C) |
| [Java I/O & NIO (Deep Dive)](core/io_nio.md) | Đã viết lại (làn sóng B) |
| [JSON Processing với Jackson (Deep Dive)](core/json_jackson.md) | Đã viết lại (làn sóng C) |
| [Lambda & Functional Interface (Deep Dive)](core/lambda.md) | Đã viết lại (làn sóng B) |
| [Logging – Java/Spring](core/logging.md) | Đã viết lại (làn sóng B) |
| [Messaging – Spring Kafka & Spring AMQP](core/messaging.md) | Đã viết lại (làn sóng C) |
| [Nested & Inner Classes (Deep Dive)](core/nested_classes.md) | Đã viết lại (làn sóng C) |
| [Networking & HTTP Client (Deep Dive)](core/networking_http.md) | Đã viết lại (làn sóng C) |
| [Object Contract Methods: equals / hashCode / Comparable / clone (Deep Dive)](core/object_methods.md) | Đã viết lại (làn sóng B) |
| [Observability – Micrometer, Prometheus, OpenTelemetry](core/observability.md) | Đã viết lại (làn sóng C) |
| [Java Performance Tuning & Profiling](core/performance_tuning.md) | Đã viết lại (làn sóng A) |
| [Reactive Programming – Project Reactor & Spring WebFlux](core/reactive.md) | Đã viết lại (làn sóng C) |
| [Reflection & Annotations](core/reflection_annotations.md) | Đã viết lại (làn sóng C) |
| [Java Serialization & Insecure Deserialization (Deep Dive)](core/serialization.md) | Đã viết lại (làn sóng C) |
| [Stream API (Deep Dive)](core/streams.md) | Đã viết lại (làn sóng B) |
| [String – Deep Dive](core/strings.md) | Đã viết lại (làn sóng B) |
| [Java Testing – JUnit 6, Mockito, Integration Testing](core/testing.md) | Đã viết lại (làn sóng B) |
| [JDBC & Connection Pooling](data/jdbc.md) | Đã viết lại (làn sóng A) |
| [JPA & Hibernate](data/jpa_hibernate.md) | Đã viết lại (làn sóng A) |
| [Spring Data JPA](data/spring_data_jpa.md) | Đã viết lại (làn sóng B) |
| [Glossary – Bảng thuật ngữ Java](glossary.md) | Đã viết lại (làn sóng A) |
| [Tổng Hợp Kiến Thức Java](java_knowledge.md) | Đã viết lại (làn sóng A) |
| [JVM ClassLoader (Deep Dive)](jvm/classloader.md) | Đã viết lại (làn sóng A) |
| [Garbage Collection (GC) – JVM Memory Management](jvm/gc.md) | Đã viết lại (làn sóng A) |
| [Java Memory Model (JMM)](jvm/java_memory_model.md) | Đã viết lại (làn sóng A) |
| [JIT Compiler & JVM Performance (Deep Dive)](jvm/jit_compiler.md) | Đã viết lại (làn sóng A) |
| [JVM Runtime Data Areas & Bytecode](jvm/runtime_data_areas.md) | Đã viết lại (làn sóng A) |
| [GraalVM Native Image – Java](modern/graalvm_native.md) | Đã viết lại (làn sóng C) |
| [Java Module System (JPMS) – Java 9+](modern/java_modules.md) | Đã viết lại (làn sóng C) |
| [Pattern Matching (Java 16 → 21)](modern/pattern_matching.md) | Đã viết lại (làn sóng B) |
| [Records (Java 16)](modern/records.md) | Đã viết lại (làn sóng B) |
| [Sealed Classes & Interfaces (Java 17)](modern/sealed_classes.md) | Đã viết lại (làn sóng B) |
| [Virtual Threads – Project Loom (Java 21)](modern/virtual_threads.md) | Đã viết lại (làn sóng A) |
| [Abstraction (Trừu Tượng)](oop/abstraction.md) | Đã viết lại (làn sóng C) |
| [Composition over Inheritance](oop/composition.md) | Đã viết lại (làn sóng C) |
| [Encapsulation (Đóng Gói)](oop/encapsulation.md) | Đã viết lại (làn sóng C) |
| [Inheritance (Kế Thừa)](oop/inheritance.md) | Đã viết lại (làn sóng C) |
| [Polymorphism (Đa Hình)](oop/polymorphism.md) | Đã viết lại (làn sóng C) |
| [SOLID Principles](oop/solid.md) | Đã viết lại (làn sóng C) |
| [Anti-patterns trong Java](patterns/antipatterns.md) | Đã viết lại (làn sóng C) |
| [Design Patterns – Behavioral (Hành vi)](patterns/behavioral.md) | Đã viết lại (làn sóng C) |
| [Design Patterns – Creational (Khởi tạo)](patterns/creational.md) | Đã viết lại (làn sóng C) |
| [Enterprise & Architectural Patterns](patterns/patterns_enterprise.md) | Đã viết lại (làn sóng C) |
| [Design Patterns với Modern Java (Java 16–21)](patterns/patterns_modern_java.md) | Đã viết lại (làn sóng C) |
| [Design Patterns – Structural (Cấu trúc)](patterns/structural.md) | Đã viết lại (làn sóng C) |
| [Roadmap Tổng Hợp Kiến Thức Java](roadmap.md) | Đã viết lại (làn sóng A) |
| [Java — tình huống suy luận và ra quyết định](java_reasoning_cases.md) | Mới (làn sóng A) |
| [Spring AOP (Aspect-Oriented Programming)](spring/spring_aop.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring Boot (Auto-configuration, Starters, Actuator)](spring/spring_boot.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring Cache, Scheduling & Async (Deep Dive)](spring/spring_cache_scheduling.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring Cloud & Microservices (Deep Dive)](spring/spring_cloud.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring Core – IoC & Dependency Injection](spring/spring_core.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring MVC & Spring Transaction](spring/spring_mvc_transaction.md) | Chuyển sang topic Spring Boot (T12) |
| [Spring Security – Authentication & Authorization](spring/spring_security.md) | Chuyển sang topic Spring Boot (T12) |

## 4. Lab và số đo

| Runner | Thí nghiệm | Lần chạy | Điểm chính |
|---|---|---|---|
| [`run_lab.py`](labs/run_lab.py) | J0 cấu hình tự chọn (JDK 21 và 11), cờ JIT/ZGC, helpful NPE, bản build | `t11-lab-2026-12-25-r7` (r3: lần trước khi thêm các cờ; r1, r2 trước khi sửa cách ghi phiên bản JDK 11) | Dưới 2 CPU hoặc dưới khoảng 1,8 GB: Serial; heap 25%; build 21.0.13.1+2 và 11.0.33.1+1 |
| | J1 HashMap treeify | r1 | Resize 16→32→64 trước khi thành cây |
| | J2 JMM | r1 | Cờ không `volatile` không bao giờ được thấy khi có JIT |
| | J3 bốn GC, hai kịch bản tuổi thọ object, có đếm allocation stall | r7 (r2, r1 trước khi đếm stall) | Kịch bản B: Serial/Parallel/G1 khoảng 70% thời gian là pause; ZGC pause dưới 0,2 ms nhưng khoảng 4,8 s allocation stall |
| | J4 JIT, escape analysis | r1 | 0 byte so với 24 byte mỗi lời gọi |
| | J5 virtual thread, pinning | r1 | 141 ms so với 5 s; pinning 10 s so với 100 ms |
| | J6 exception | r1 | Stack trace đắt khoảng 2,6 lần; NPE mất stack trace sau khoảng 3.000 lần |
| | J7 class loading | r4 | Hai loader, hai class; dỡ class theo loader |
| | J8–J10 pool, tranh chấp, collections (4 CPU) | r5 | Pool không vượt core; `LongAdder` nhanh khoảng 3 lần; bỏ sót phần tử khi xóa trong for-each |
| | J13 JFR | r6 | Overhead vài phần trăm |
| | J14 `CompletableFuture`, `parallelStream` theo số CPU (JDK 21 và 11) | r7 | 1–2 CPU: `runAsync` một thread mỗi tác vụ; `parallelStream` = thread gọi + worker |
| | J15–J19 generics, lambda, stream, record, sealed/pattern (javac 21; J19 thêm `--release 11` và `--release 17`) | r9 (r8: trước khi thêm phép thử `null` lồng và `StrictComparable`) | Heap pollution nổ ở dòng đọc; lambda lưu lại 16 byte mỗi lần; `parallel().forEach(list::add)` mất 57–66% phần tử; 9 file mẫu biên dịch lỗi đúng như bài nói |
| | J20 String: compact strings, nối chuỗi, regex, dedup | r13 (J20 của r10 bị thay vì Python đọc sai codepage) | `s += c` 40.000 vòng cấp 801,8 MB so với 189 KB; `(\w+,?){1,50}$` 53→2.854 ms khi n 20→26 |
| | J21–J23 equals/hashCode, collections API, java.time | r10; J23 chạy lại ở r17 (thêm `WeekFields` theo ba locale; `SimpleDateFormat` sai 77.921/160.000 lần này) | Key bị sửa: `contains`/`remove` false; `Map.of` 4 thứ tự trong 5 JVM; `SimpleDateFormat` dùng chung sai 72.742/160.000; `YYYY` ra 2027 |
| | J24 I/O, charset (JDK 21 và 11 với `LC_ALL=C`) | r12 (r11: mất dòng `javac` do dấu gạch đứng không có ngoặc kép trong `sh`, được giữ lại); r17 chạy lại phần charset để ghi dòng lỗi của `javac` và phiên bản từng image | `read()` trần chậm khoảng 17 lần; `Files.lines` không đóng gãy ở lời gọi 123/128; JDK 11 làm "Tiếng Việt" còn 10 byte |
| | J25 Error: các loại OOM, OOM trong worker, khởi tạo tĩnh, lỗi liên kết, thread pool nuốt `Error` | r14; r17 thêm dòng `Heap Region Size: 1M`, phép đối chứng `-Xint` cho `StackOverflowError` và tác vụ định kỳ (dừng hẳn sau một lần lỗi) | G1 chỉ chứa 15/32 MB mảng 1 MB; JVM sống tiếp sau OOM của worker; `ExitOnOutOfMemoryError` thoát mã 3 |
| | J26–J27 SLF4J/Logback, JUnit 6, Mockito, AssertJ (image build chạy Temurin 21.0.12.1) | r16 (r15: một kiểm tra quá chặt với API fluent, được giữ lại); r17 chạy lại `AsyncAppender` (vòng khởi động, hai thứ tự, đếm sự kiện bị bỏ) và strict stubs (lời gọi từ lớp production ở file riêng) | Logback không cấu hình log DEBUG; nối chuỗi khi DEBUG tắt 48–72 MB/1 triệu lời gọi; `AsyncAppender` giữ 207–414/2.000 INFO, mọi dòng mất đều do ngưỡng chứ không do `neverBlock`; code production gọi sai tham số stub ném `PotentialStubbingProblem`; thứ tự test mặc định `b > c > a` |
| | J29–J33 OOP, enum, lớp lồng (J31, J33 chạy cả JDK 21 và 11) | r18–r23 (r18 J32 và r22 J33 giữ lại: kiểm tra viết theo dự đoán sai); r31 thêm cờ `TypeProfileWidth` trên hai JDK (J29) và `--release 17`/`18` (J33) | Chỗ gọi gặp từ 3 lớp không còn inline (1,6 so với 0,66 ns); lớp con `HashSet` đếm 6 thay vì 3; `AbstractMethodError` khi interface thêm method abstract; chèn hằng enum làm dữ liệu ordinal sai và `switch` ném `MatchException`; javac 21 chỉ bỏ `this$0` thừa từ `--release 18`, và luôn giữ nó cho lớp `Serializable` |
| | J34–J40 reflection, serialization, Jackson 2 và 3, Bean Validation, module, GraalVM native image, Maven | r24, r26 (r25: thiết kế đầu của J39 đo nhầm bản fallback, giữ lại); J36 mở rộng ở r32 (r31: kiểm tra enum in nhầm `toString`, giữ lại); J38 đếm `jmods` ở r31 | `Method.invoke` 4,8 ns so với `MethodHandle` 0,22 ns; sửa 4 byte phá invariant; Jackson 3 bỏ qua field lạ, từ chối `null` cho primitive, dùng `toString` cho enum và sắp property theo chữ cái, nhưng mapper Spring Boot 3 đã bỏ qua field lạ và ghi ngày ISO; `jlink` 53 MB so với 295 MB; GraalVM mặc định tạo bản fallback; `dependencyManagement` không ghi đè phiên bản viết thẳng |
| | J41–J45 `HttpClient` (JDK 21 và 11), gRPC/Protobuf, Kafka và RabbitMQ thật trong mạng Docker riêng, Micrometer/OpenTelemetry, Reactor | r27 (J41, J42, J44, J45; J43 của r27 dừng vì lỗi chương trình lab và có một kiểm tra `acks` viết sai, giữ lại), r28 và r29 (J43); r31 chạy lại J41 (request timeout khi kết nối bị treo) và J44 (kiểm tra bucket có cận trên) | `HttpClient` không có timeout, không giới hạn kết nối theo host; request timeout cũng chặn bước kết nối; Nagle của server thử nghiệm thêm khoảng 50 ms mỗi request; dùng lại số field Protobuf mất dữ liệu im lặng; auto-commit mất 7/10; Spring AMQP requeue 18.805 lần trong 3 giây; trung bình p95 491 so với 1.006 ms; 10.000 lần chờ: reactive 241 ms, virtual thread 128 ms, pool 5.033 ms |
| | J46–J50 design pattern và anti-pattern (J47 cả JDK 21 và 11; J49 Spring events và Resilience4j 2.4.0) | r30; r31 chạy lại J47 (thêm `Long`: 24 byte mỗi object) và J50 (ba vòng) | Chỉ singleton enum chống được reflection và serialization; self-invocation không qua proxy; listener Spring chạy đồng bộ; circuit breaker mặc định cần 100 lời gọi; khóa sai đối tượng luôn mất lần cộng, 2–62% tùy cách khóa và lần chạy |
| [`run_db_lab.py`](labs/run_db_lab.py) | J11 JDBC, HikariCP + virtual thread | `t11-dblab-2026-12-25-r3` | Batch nhanh khoảng 100 lần autocommit; pool 10 kết nối là giới hạn |
| | J12 Hibernate thật | r3 (r1 lỗi build, r2 dừng ở NPE của proxy, đều được giữ lại) | N+1 101→1→5; IDENTITY tắt batching; `@JdbcTypeCode` vẫn gửi `nvarchar` |
| | J28 Spring Data JPA (Spring Boot 4.2.1, Hibernate 7.4.18, image build Temurin 21.0.12.1) | `t11-dblab-2026-12-25-r5` (r4: không nhận ra `count_big`, được giữ lại) | `save()` id tự gán: 200 câu cho 100 dòng; trang cuối `Page` 19,7 ms, `Slice` 10,6 ms, keyset 1,3 ms; `deleteAll` 101 câu; `@Modifying` để entity cũ |

Lần chạy r1 và r2 được tạo bằng phiên bản runner cũ hơn (bước `javac` còn bỏ qua lỗi); các lần sau dùng runner hiện tại. Kết quả nằm ở `artifacts/runs/t11-*`; khẳng định và nguồn của từng đợt ở `artifacts/worklogs/T11_java/batch*_rewrite_claims.json` (làn sóng A), `waveB_batch*_claims.json` (làn sóng B) và `waveC_batch*_claims.json` (làn sóng C). Số đo thời gian không dùng JMH: đọc như tỉ lệ; số đếm (byte, câu SQL, lần mất cập nhật) là phần đáng tin.

**Chưa chạy:** micro-benchmark bằng JMH; kiểm thử đa luồng bằng jcstress; async-profiler; Testcontainers và test slice của Spring (bài Testing chỉ dẫn tài liệu); self-invocation với `@Transactional` trong Spring thật (lab J47 dùng JDK proxy); gRPC sau load balancer với nhiều backend; Kafka exactly-once từ đầu tới cuối; Resilience4j theo thời gian thực với lưu lượng thấp.

## 5. Hồ sơ nghiệm thu

- **Làn sóng A (16 bài, 2026-12-25):** viết lại theo văn phong đã duyệt ở topic ClickHouse; anchor cũ của cả 16 bài được giữ (`artifacts/worklogs/T11_java/legacy_anchors.json`). Commit theo đợt: JVM, rồi concurrency/collections/exceptions, rồi performance/JDBC/JPA, rồi tổng quan/roadmap/glossary.
- **Review độc lập r1 (2026-12-25, `artifacts/reviews/T11_java/2026-12-25-r1/`):** `changes_requested` với 3 P1 (ZGC khi heap chật bỏ qua allocation stall; `supplyAsync` trên 1–2 CPU tạo một thread mỗi tác vụ chứ không dùng common pool; thiếu bài tình huống suy luận), 7 P2 và các P3. Đã sửa: lab J3 đếm stall và chạy lại (r7), thêm J14, viết lại các mục liên quan, thêm [bài tình huống](java_reasoning_cases.md). **Kiểm lại lần 1:** `accepted_docs`, cả 10 finding P1/P2 đã sửa đúng, reviewer tự chạy lại J14 ra cùng số; 9 gợi ý P3 còn lại đã sửa trước khi commit. Chưa đạt `accepted` vì còn bằng chứng runtime chưa chạy: JMH, jcstress, async-profiler, và các làn sóng B, C.
- **Làn sóng B (15 bài, 2026-12-25):** viết lại theo cùng khuôn trong ba đợt: generics/lambda/stream/record/sealed/pattern matching; strings/object methods/collections/date-time/I/O; errors/logging/testing/Spring Data JPA. Anchor cũ được giữ (`artifacts/worklogs/T11_java/legacy_anchors_waveB.json`); lab J15–J28. **Review độc lập r3 (2026-12-25, `artifacts/reviews/T11_java/2026-12-25-r3/`):** `changes_requested` với 5 P1 (ghi file an toàn khi mất điện thiếu `force`; quy tắc `instanceof` với kiểu có tham số đổi từ Java 16; strict stubs khi gọi từ code production là `PotentialStubbingProblem`; bốn khẳng định gán cho lab nhưng lab không tạo ra; phần Feynman thiếu câu dự đoán, phát biểu sai và đổi điều kiện), 25 P2 và 41 gợi ý P3. Đã sửa kèm lần chạy lab r17 (J23–J27). **Kiểm lại lần 1:** `changes_requested` với một P2 mới do chính bản sửa (N1: keyset nhanh nhờ index theo đúng thứ tự sắp xếp, không phải nhờ index trên cột lọc; reviewer chạy lại J28 không có index trên `status` để chứng minh). **Kiểm lại lần 2:** **`accepted_docs`**. Chưa đạt `accepted` vì còn bằng chứng runtime chưa chạy: Testcontainers và test slice của Spring, JMH, jcstress, async-profiler, ca mất điện của công thức ghi file an toàn, và các câu Feynman được ghi là suy luận.
- **Làn sóng C (26 bài, 2026-12-26):** viết lại trong bốn đợt: OOP, enum, lớp lồng (`e173498`); reflection, serialization, Jackson, Bean Validation, module, GraalVM, build tool (`70a09ef`); HTTP, gRPC, messaging, observability, reactive (`796ba7b`); design pattern và anti-pattern (`f5ce0f4`). Anchor cũ được giữ (`artifacts/worklogs/T11_java/legacy_anchors_waveC.json`, 697 id); lab J29–J50; khẳng định và nguồn ở `waveC_batch*_claims.json`. **Review độc lập r4 (2026-12-26, `artifacts/reviews/T11_java/2026-12-26-r4/`):** `changes_requested` với 2 P1 (khác biệt Jackson 2/3 bị trình bày như thay đổi khi nâng Spring Boot 3 lên 4, trong khi mapper Boot 3 đã bỏ qua field lạ và ghi ngày ISO; hai số gán cho lab nhưng không có trong lần chạy nào: cờ `TypeProfileWidth` và số `jmods`), 6 P2 và 16 P3. Đã sửa kèm lần chạy lab r31 (J29 đọc cờ JVM, J33 `--release 17`/`18`, J38 đếm `jmods`, J41 request timeout khi kết nối bị treo, J44 kiểm tra bucket có cận trên, J47 thêm `Long`, J50 ba vòng; J36 của r31 giữ lại vì kiểm tra enum in nhầm `toString`) và r32 (J36: enum, thứ tự property, token thừa, mapper dựng theo Spring Boot 3). **Kiểm lại lần 1:** `changes_requested` với một P2 mới do chính bản sửa (N1: câu 8 mới của Composition dự đoán sai và ghi sai rằng lab J24 chưa đo ca đó) và ba P3. **Kiểm lại lần 2:** **`accepted_docs`**. Chưa đạt `accepted` vì còn bằng chứng runtime chưa chạy: self-invocation `@Transactional` trong Spring thật, gRPC sau load balancer nhiều backend, Kafka exactly-once từ đầu tới cuối, Resilience4j theo thời gian thực với lưu lượng thấp, cùng JMH, jcstress, async-profiler, Testcontainers và các câu Feynman được ghi là suy luận.
- Mọi bài giữ `review_status: in_review` cho tới khi review độc lập chấp nhận.

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [Build Tools: Maven & Gradle (Deep Dive)](build/build_tools.md)
- [Bean Validation / Hibernate Validator (Deep Dive)](core/bean_validation.md)
- [Collections Framework (Deep Dive)](core/collections.md)
- [Collections Internals – Advanced Deep Dive](core/collections_internals.md)
- [Concurrency & Multithreading (Deep Dive)](core/concurrency.md)
- [Concurrency Advanced – Fork/Join, Lock-free, Patterns](core/concurrency_advanced.md)
- [Date/Time API (java.time)](core/datetime.md)
- [Enums Deep Dive](core/enums.md)
- [Java Error – Deep Dive](core/errors.md)
- [Exception Handling (Deep Dive)](core/exceptions.md)
- [Generics (Deep Dive)](core/generics.md)
- [gRPC & Protobuf – Java](core/grpc_protobuf.md)
- [Java I/O & NIO (Deep Dive)](core/io_nio.md)
- [JSON Processing với Jackson (Deep Dive)](core/json_jackson.md)
- [Lambda & Functional Interface (Deep Dive)](core/lambda.md)
- [Logging – Java/Spring](core/logging.md)
- [Messaging – Spring Kafka & Spring AMQP](core/messaging.md)
- [Nested & Inner Classes (Deep Dive)](core/nested_classes.md)
- [Networking & HTTP Client (Deep Dive)](core/networking_http.md)
- [Object Contract Methods: equals / hashCode / Comparable / clone (Deep Dive)](core/object_methods.md)
- [Observability – Micrometer, Prometheus, OpenTelemetry](core/observability.md)
- [Java Performance Tuning & Profiling](core/performance_tuning.md)
- [Reactive Programming – Project Reactor & Spring WebFlux](core/reactive.md)
- [Reflection & Annotations](core/reflection_annotations.md)
- [Java Serialization & Insecure Deserialization (Deep Dive)](core/serialization.md)
- [Stream API (Deep Dive)](core/streams.md)
- [String – Deep Dive](core/strings.md)
- [Java Testing – JUnit 6, Mockito, Integration Testing](core/testing.md)
- [JDBC & Connection Pooling](data/jdbc.md)
- [JPA & Hibernate](data/jpa_hibernate.md)
- [Spring Data JPA](data/spring_data_jpa.md)
- [Glossary – Bảng thuật ngữ Java](glossary.md)
- [Tổng Hợp Kiến Thức Java](java_knowledge.md)
- [Java: tình huống suy luận và ra quyết định](java_reasoning_cases.md)
- [JVM ClassLoader (Deep Dive)](jvm/classloader.md)
- [Garbage Collection (GC) – JVM Memory Management](jvm/gc.md)
- [Java Memory Model (JMM)](jvm/java_memory_model.md)
- [JIT Compiler & JVM Performance (Deep Dive)](jvm/jit_compiler.md)
- [JVM Runtime Data Areas & Bytecode](jvm/runtime_data_areas.md)
- [GraalVM Native Image – Java](modern/graalvm_native.md)
- [Java Module System (JPMS) – Java 9+](modern/java_modules.md)
- [Pattern Matching (Java 16 → 21)](modern/pattern_matching.md)
- [Records (Java 16)](modern/records.md)
- [Sealed Classes & Interfaces (Java 17)](modern/sealed_classes.md)
- [Virtual Threads – Project Loom (Java 21)](modern/virtual_threads.md)
- [Abstraction (Trừu Tượng)](oop/abstraction.md)
- [Composition over Inheritance](oop/composition.md)
- [Encapsulation (Đóng Gói)](oop/encapsulation.md)
- [Inheritance (Kế Thừa)](oop/inheritance.md)
- [Polymorphism (Đa Hình)](oop/polymorphism.md)
- [SOLID Principles](oop/solid.md)
- [Anti-patterns trong Java](patterns/antipatterns.md)
- [Design Patterns – Behavioral (Hành vi)](patterns/behavioral.md)
- [Design Patterns – Creational (Khởi tạo)](patterns/creational.md)
- [Enterprise & Architectural Patterns](patterns/patterns_enterprise.md)
- [Design Patterns với Modern Java (Java 16–21)](patterns/patterns_modern_java.md)
- [Design Patterns – Structural (Cấu trúc)](patterns/structural.md)
- [Spring AOP (Aspect-Oriented Programming)](spring/spring_aop.md)
- [Spring Boot (Auto-configuration, Starters, Actuator)](spring/spring_boot.md)
- [Spring Cache, Scheduling & Async (Deep Dive)](spring/spring_cache_scheduling.md)
- [Spring Cloud & Microservices (Deep Dive)](spring/spring_cloud.md)
- [Spring Core – IoC & Dependency Injection](spring/spring_core.md)
- [Spring MVC & Spring Transaction](spring/spring_mvc_transaction.md)
- [Spring Security – Authentication & Authorization](spring/spring_security.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
