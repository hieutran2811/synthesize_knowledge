---
title: "Tổng Hợp Kiến Thức Java"
topic: java
level: mixed
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 LTS (Eclipse Temurin 21.0.13.1+2) làm chuẩn, đối chiếu Java 11 (Temurin 11.0.33.1+1); bản đồ toàn topic Java; số đo từ lab J0–J14 của topic"
source_count: 12
---

# Tổng Hợp Kiến Thức Java

> Thuật ngữ: [Glossary](glossary.md) · Lộ trình: [Roadmap](roadmap.md) · Bắt đầu đi sâu: [Runtime Data Areas](jvm/runtime_data_areas.md).

**Bài này dành cho ai:** người mới vào topic Java của repo này, hoặc người đã viết Java nhiều năm nhưng muốn một bức tranh có hệ thống về những gì xảy ra bên dưới code, để ra quyết định kỹ thuật (cấu hình JVM, chọn thread model, thiết kế truy cập database) bằng số đo thay vì kinh nghiệm truyền miệng.

**Học xong bạn làm được:**

1. Lần theo một request Java từ mã nguồn tới mã máy, bộ nhớ và database, và chỉ ra mỗi chặng thuộc bài nào.
2. Kể mười điều quan trọng nhất về JVM và thư viện chuẩn, mỗi điều kèm một số đo.
3. Biết nâng Java 11 lên 21 được gì và phải kiểm gì.

Topic này lấy **JDK 21 LTS** làm chuẩn, kèm khung "Java 11 khác gì" ở từng bài. Mọi con số trong bài đến từ lab của topic: [`run_lab.py`](labs/run_lab.py) (JVM, J0–J10, J13, J14) và [`run_db_lab.py`](labs/run_db_lab.py) (JDBC và Hibernate trên SQL Server, J11–J12).

<span id="1-java-overview"></span>
<span id="what-java-la-gi"></span>
<span id="why-tai-sao-dung-java"></span>
<span id="components-jdk-jre-jvm"></span>
<span id="compare-java-vs-cac-ngon-ngu-khac"></span>
<span id="how-hoat-ong"></span>

## 1. Java chạy thế nào: lần theo một request

Một dịch vụ Spring nhận request "lấy 100 đơn hàng của khách X":

| Chặng | Chuyện gì xảy ra | Đọc ở |
|---|---|---|
| 1. Biên dịch | `javac` biến `.java` thành bytecode trong `.class`, đóng gói vào jar | [Runtime Data Areas §5](jvm/runtime_data_areas.md#5-bytecode-thu-jvm-thuc-su-chay) |
| 2. Khởi động | JVM đọc giới hạn của container và tự chọn GC, cỡ heap (2 CPU / 2 GB → G1, heap tối đa 512 MB) | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| 3. Nạp class | ClassLoader nạp class khi lần đầu cần; class của JDK đến từ CDS archive | [ClassLoader](jvm/classloader.md) |
| 4. Chạy | Bytecode được thông dịch, method nóng được C1 rồi C2 biên dịch sang mã máy | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| 5. Thread | Tomcat giao request cho một thread (platform, hoặc virtual trên Java 21) | [Virtual threads](modern/virtual_threads.md) |
| 6. Bộ nhớ | Biến cục bộ nằm trên stack của thread; object nằm trên heap | [Runtime Data Areas §1](jvm/runtime_data_areas.md#1-mot-chuong-trinh-java-chay-trong-nhung-vung-nho-nao) |
| 7. Database | Mượn kết nối từ HikariCP, Hibernate sinh SQL, driver gửi qua mạng | [JDBC](data/jdbc.md), [JPA](data/jpa_hibernate.md) |
| 8. Dọn dẹp | Object tạm của request thành rác, GC dọn ở lần dọn young kế tiếp | [GC §2.1](jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai) |

Hai chặng thường quyết định độ trễ nhất là 7 (database) và 5 (thread chờ I/O); chặng 4 (JIT) quyết định vì sao vài chục giây đầu sau khi khởi động chậm hơn.

## 2. Bản đồ topic

Topic có 65 bài. Bảng dưới chia theo lớp kiến thức; cột trạng thái cho biết bài đã được viết lại theo chuẩn hiện tại (nguồn ghim phiên bản, số đo, phần tự kiểm tra) hay chưa. Chi tiết theo từng bài ở [Roadmap](roadmap.md).

| Lớp | Bài chính | Trạng thái |
|---|---|---|
| JVM bên trong | [Runtime Data Areas](jvm/runtime_data_areas.md), [ClassLoader](jvm/classloader.md), [JIT](jvm/jit_compiler.md), [GC](jvm/gc.md), [Java Memory Model](jvm/java_memory_model.md) | Đã viết lại, đã review (làn sóng A) |
| Đồng thời | [Concurrency](core/concurrency.md), [Concurrency nâng cao](core/concurrency_advanced.md), [Virtual threads](modern/virtual_threads.md) | Đã viết lại, đã review (làn sóng A) |
| Thư viện lõi | [Collections internals](core/collections_internals.md), [Exceptions](core/exceptions.md) | Đã viết lại, đã review (làn sóng A) |
| | [Collections](core/collections.md), [Strings](core/strings.md), [equals/hashCode](core/object_methods.md), [Generics](core/generics.md), [Lambda](core/lambda.md), [Streams](core/streams.md), [IO/NIO](core/io_nio.md), [Date/time](core/datetime.md), [Error](core/errors.md), [Logging](core/logging.md), [Testing](core/testing.md) | Đã viết lại, đã review (làn sóng B) |
| | [Enums](core/enums.md), [Nested classes](core/nested_classes.md), [Reflection](core/reflection_annotations.md), [Serialization](core/serialization.md), [Jackson](core/json_jackson.md), [Bean Validation](core/bean_validation.md) | Đã viết lại, chờ review (làn sóng C) |
| Hiệu năng | [Performance tuning](core/performance_tuning.md) | Đã viết lại, đã review (làn sóng A) |
| Truy cập dữ liệu | [JDBC](data/jdbc.md), [JPA/Hibernate](data/jpa_hibernate.md) | Đã viết lại, đã review (làn sóng A) |
| | [Spring Data JPA](data/spring_data_jpa.md) | Đã viết lại, đã review (làn sóng B) |
| Tích hợp và vận hành | [HTTP client](core/networking_http.md), [gRPC](core/grpc_protobuf.md), [Messaging](core/messaging.md), [Observability](core/observability.md), [Reactive](core/reactive.md) | Đã viết lại, chờ review (làn sóng C) |
| OOP và mẫu thiết kế | [OOP](oop/abstraction.md) (6 bài), [SOLID](oop/solid.md), [Patterns](patterns/creational.md) (6 bài), [Anti-patterns](patterns/antipatterns.md) | Đã viết lại, chờ review (làn sóng C) |
| Java hiện đại | [Records](modern/records.md), [Sealed classes](modern/sealed_classes.md), [Pattern matching](modern/pattern_matching.md) | Đã viết lại, đã review (làn sóng B) |
| | [Modules](modern/java_modules.md), [GraalVM](modern/graalvm_native.md), [Build tools](build/build_tools.md) | Đã viết lại, chờ review (làn sóng C) |
| Vận dụng | [Tình huống suy luận](java_reasoning_cases.md) | Mới, đã review (làn sóng A) |
| Spring Framework | thư mục `spring/` | Sẽ chuyển sang topic Spring Boot |

<span id="1-encapsulation-ong-goi"></span>
<span id="10-stream-api"></span>
<span id="11-concurrency-multithreading"></span>
<span id="12-io-nio"></span>
<span id="13-design-patterns"></span>
<span id="14-java-memory-model-garbage-collection"></span>
<span id="2-inheritance-ke-thua"></span>
<span id="2-oop"></span>
<span id="3-data-types-variables"></span>
<span id="3-polymorphism-a-hinh"></span>
<span id="4-abstraction-truu-tuong"></span>
<span id="4-control-flow"></span>
<span id="5-arrays-strings"></span>
<span id="6-collections-framework"></span>
<span id="7-exception-handling"></span>
<span id="8-generics"></span>
<span id="9-lambda-functional-interface"></span>
<span id="adapter"></span>
<span id="arrays"></span>
<span id="builder"></span>
<span id="compare-abstract-class-vs-interface"></span>
<span id="compare-checked-vs-unchecked"></span>
<span id="compare-io-vs-nio"></span>
<span id="compare-stream-vs-loop"></span>
<span id="compare-string-vs-stringbuilder-vs-stringbuffer"></span>
<span id="compare-switch-expression-vs-switch-statement"></span>
<span id="compare-var-java-10-local-variable-type-inference"></span>
<span id="components-hierarchy"></span>
<span id="components-hierarchy_1"></span>
<span id="components-race-condition-deadlock"></span>
<span id="decorator"></span>
<span id="factory-method-abstract-factory"></span>
<span id="ghi-chu-chu-e-tiep-theo"></span>
<span id="ghi-chu-chu-e-tiep-theo_1"></span>
<span id="ghi-chu-chu-e-tiep-theo_2"></span>
<span id="ghi-chu-chu-e-tiep-theo_3"></span>
<span id="ghi-chu-chu-e-tiep-theo_4"></span>
<span id="how"></span>
<span id="how-4-tinh-chat-oop"></span>
<span id="how-ac-iem"></span>
<span id="how-autoboxing-unboxing"></span>
<span id="how-behavioral-hanh-vi"></span>
<span id="how-break-continue-return"></span>
<span id="how-cac-cau-truc-quan-trong"></span>
<span id="how-cac-operation-quan-trong"></span>
<span id="how-cau-lenh-ieu-kien"></span>
<span id="how-closure-effectively-final"></span>
<span id="how-collectors"></span>
<span id="how-concurrent-collections"></span>
<span id="how-creational-tao-oi-tuong"></span>
<span id="how-cu-phap"></span>
<span id="how-cu-phap_1"></span>
<span id="how-custom-exception"></span>
<span id="how-executor-framework"></span>
<span id="how-functional-interface"></span>
<span id="how-garbage-collection-process"></span>
<span id="how-gc-algorithms-java-11-21"></span>
<span id="how-immutability"></span>
<span id="how-io-streams"></span>
<span id="how-jmm-happens-before"></span>
<span id="how-jvm-memory-areas"></span>
<span id="how-locks-javautilconcurrentlocks"></span>
<span id="how-memory-leaks-trong-java"></span>
<span id="how-nio2-javaniofile-java-7"></span>
<span id="how-optional"></span>
<span id="how-parallel-stream"></span>
<span id="how-pipeline"></span>
<span id="how-primitive-types"></span>
<span id="how-string-pool"></span>
<span id="how-structural-cau-truc"></span>
<span id="how-synchronization"></span>
<span id="how-tao-thread"></span>
<span id="how-thread-states"></span>
<span id="how-type-erasure"></span>
<span id="how-variable-scopes"></span>
<span id="how-vong-lap"></span>
<span id="how-wildcard"></span>
<span id="how_1"></span>
<span id="javautilconcurrentatomic"></span>
<span id="list-thu-tu-cho-phep-trung"></span>
<span id="map-key-value-key-khong-trung"></span>
<span id="observer"></span>
<span id="proxy"></span>
<span id="queue-deque"></span>
<span id="real-world-usage"></span>
<span id="real-world-usage_1"></span>
<span id="real-world-usage_2"></span>
<span id="real-world-usage_3"></span>
<span id="real-world-usage_4"></span>
<span id="real-world-usage_5"></span>
<span id="real-world-usage_6"></span>
<span id="real-world-usage_7"></span>
<span id="real-world-usage_8"></span>
<span id="real-world-usage_9"></span>
<span id="set-khong-trung-thu-tu-tuy"></span>
<span id="singleton"></span>
<span id="strategy"></span>
<span id="strings"></span>
<span id="synchronized-keyword"></span>
<span id="template-method"></span>
<span id="trade-offs"></span>
<span id="trade-offs_1"></span>
<span id="trade-offs_10"></span>
<span id="trade-offs_11"></span>
<span id="trade-offs_2"></span>
<span id="trade-offs_3"></span>
<span id="trade-offs_4"></span>
<span id="trade-offs_5"></span>
<span id="trade-offs_6"></span>
<span id="trade-offs_7"></span>
<span id="trade-offs_8"></span>
<span id="trade-offs_9"></span>
<span id="volatile-keyword"></span>
<span id="what"></span>
<span id="what-oop-la-gi"></span>
<span id="what_1"></span>
<span id="what_10"></span>
<span id="what_11"></span>
<span id="what_12"></span>
<span id="what_2"></span>
<span id="what_3"></span>
<span id="what_4"></span>
<span id="what_5"></span>
<span id="what_6"></span>
<span id="what_7"></span>
<span id="what_8"></span>
<span id="what_9"></span>
<span id="why"></span>
<span id="why-tai-sao-dung-oop"></span>
<span id="why_1"></span>
<span id="why_2"></span>
<span id="why_3"></span>

## 3. Mười điều quan trọng nhất, mỗi điều một số đo

1. **JVM tự chọn cấu hình theo container, và chọn khá dè dặt.** Heap tối đa mặc định chỉ 25% giới hạn bộ nhớ; dưới 2 CPU hoặc dưới khoảng 1,8 GB thì GC là Serial (lab J0, giống nhau trên Java 11 và 21). → [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao)
2. **Heap không phải toàn bộ bộ nhớ.** Metaspace, code cache (dành sẵn 240 MB), stack 1 MB mỗi thread cũng nằm trong giới hạn container; `-Xmx` bằng giới hạn là đường tới OOMKilled. → [Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh)
3. **Object sống vừa đủ lâu làm khổ mọi collector, kể cả ZGC.** Object sống khoảng 60 ms với tốc độ cấp phát cao: Serial, Parallel, G1 dừng khoảng 7 trên 10 giây; ZGC không có pause dài nhưng thread ứng dụng bị allocation stall khoảng 4,8 giây (lab J3). Heap ở đây vẫn gấp 3,8 lần dữ liệu sống. → [GC §4](jvm/gc.md#4-so-o-mot-tai-bon-collector)
4. **JIT làm cả tối ưu lẫn "phép màu" khó hiểu.** Escape analysis đưa cấp phát về 0 byte (lab J4); cùng cơ chế tối ưu đó làm một thread không bao giờ thấy cờ không `volatile` (lab J2). → [JIT §3](jvm/jit_compiler.md#3-hai-toi-uu-quan-trong-nhat), [JMM §1](jvm/java_memory_model.md#1-van-e-mot-thread-ghi-thread-khac-co-thay-khong)
5. **Một lần chạy đúng không chứng minh code đa luồng đúng.** `int++` từ 4 thread mất 7.000–13.000 trên 4 triệu lần cộng; `computeIfAbsent` đúng, kiểm-rồi-ghi trên `ConcurrentHashMap` thì sai (lab J2, J9). → [Concurrency §5](core/concurrency.md#5-bao-ve-du-lieu-dung-chung)
6. **Thread pool không chạy như tên gọi.** Hàng đợi không giới hạn làm pool không bao giờ vượt `core` thread (lab J8). → [Concurrency §3](core/concurrency.md#3-threadpoolexecutor-pool-khong-chay-nhu-ten-goi)
7. **Virtual thread giải bài toán chờ, không giải bài toán tính.** 10.000 tác vụ chờ 100 ms: 5 giây trên pool 200 thread, 141 ms trên virtual thread; nhưng `synchronized` quanh I/O trên JDK 21 ghim carrier (10 giây so với 100 ms, lab J5). → [Virtual threads](modern/virtual_threads.md)
8. **Phần lớn thời gian của dịch vụ nằm ở database.** Chèn 10.000 dòng: khoảng 7 giây bằng autocommit, khoảng 60 ms bằng batch (lab J11); một trang 100 dòng có thể chạy 101 câu SQL (N+1, lab J12). → [JDBC §5](data/jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o), [JPA §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot)
9. **Annotation không phải lúc nào cũng làm điều bạn nghĩ.** `@JdbcTypeCode(VARCHAR)` vẫn gửi `nvarchar(4000)`; id IDENTITY tắt chèn theo lô của Hibernate (lab J12). → [JPA §6, §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi)
10. **Đo trước khi tối ưu, và đo đúng cách.** JFR bật với cấu hình mặc định tốn khoảng vài phần trăm (lab J13); micro-benchmark tự viết bị JIT làm sai lệch, nên tin con số đếm hơn con số thời gian. → [Performance tuning](core/performance_tuning.md)

## 4. Nâng Java 11 lên 21: được gì, phải kiểm gì

| Thay đổi | Từ bản | Ý nghĩa thực tế |
|---|---|---|
| Virtual thread ([JEP 444](https://openjdk.org/jeps/444)) | 21 | Hàng nghìn tác vụ chờ I/O mà không cần pool lớn hay code bất đồng bộ |
| ZGC thế hệ ([JEP 439](https://openjdk.org/jeps/439)) | 21 (phải bật) | Pause dưới mili giây cho dịch vụ nhạy độ trễ |
| Record ([JEP 395](https://openjdk.org/jeps/395)), sealed class ([JEP 409](https://openjdk.org/jeps/409)), pattern matching cho `instanceof` ([JEP 394](https://openjdk.org/jeps/394)) và `switch` ([JEP 441](https://openjdk.org/jeps/441)), record pattern ([JEP 440](https://openjdk.org/jeps/440)) | 16–21 | Mô hình dữ liệu bất biến gọn hơn, kiểm tra đủ trường hợp lúc biên dịch |
| Switch expression ([JEP 361](https://openjdk.org/jeps/361)), text block ([JEP 378](https://openjdk.org/jeps/378)) | 14, 15 | Code gọn hơn |
| Sequenced collections ([JEP 431](https://openjdk.org/jeps/431)) | 21 | `getFirst()`, `getLast()`, `reversed()` chung cho list, deque, linked map/set |
| Helpful NullPointerException ([JEP 358](https://openjdk.org/jeps/358)) | Bật mặc định trên 21 (đo được), không có trên 11 | Thông báo NPE nói rõ biến nào `null` ([Exceptions](core/exceptions.md)) |
| UTF-8 mặc định ([JEP 400](https://openjdk.org/jeps/400)) | 18 | **Phải kiểm:** code đọc ghi file không chỉ định charset từng dựa vào charset của hệ điều hành |

Không đổi: cách JVM tự chọn GC và heap trong container (lab J0 cho kết quả giống hệt), Java Memory Model, cơ chế của `HashMap`, `ThreadPoolExecutor`. Phần lớn thư viện phổ biến chạy trên cả hai; Hibernate 6 và Spring Boot 3 đòi namespace `jakarta.*` thay `javax.*` ([JPA](data/jpa_hibernate.md)), đó thường là phần tốn công nhất khi nâng cấp cả nền tảng.

## 5. Khi nào Java là lựa chọn tốt

| Hợp | Lý do | Cân nhắc |
|---|---|---|
| Dịch vụ chạy lâu, logic nghiệp vụ nhiều, nhiều người cùng làm | JIT cho hiệu năng ổn định cao, hệ sinh thái lớn (Spring, Hibernate, công cụ quan sát như JFR) | Warmup sau mỗi lần khởi động ([JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap)) |
| Nhiều tác vụ chờ I/O | Virtual thread trên Java 21 | Pinning trên 21, pool kết nối là giới hạn mới ([JDBC §6.2](data/jdbc.md#62-virtual-thread-pool-ket-noi-thanh-gioi-han-that)) |
| CLI, serverless khởi động lạnh thường xuyên | — | Khởi động và warmup là điểm yếu; cân nhắc GraalVM native image: khởi động 1–5 ms so với 41–46 ms, nhưng phải build với `--no-fallback` và khai báo reflection (lab J39, [GraalVM](modern/graalvm_native.md), [JIT §7](jvm/jit_compiler.md#7-thong-dich-jit-va-aot)) |
| Môi trường bộ nhớ rất hạn chế | — | JVM cần thêm bộ nhớ ngoài heap; đo bằng Native Memory Tracking |

## 6. Lộ trình học

Thứ tự khuyên dùng cho phần đã viết lại: Runtime Data Areas → ClassLoader → JIT → GC → Java Memory Model → Concurrency → Concurrency nâng cao → Virtual threads → Collections internals → Exceptions → JDBC → JPA/Hibernate → Performance tuning → Tình huống suy luận. Sau đó là chặng 2 (thư viện lõi và Java hiện đại, làn sóng B) và chặng 3 (OOP, nền tảng, tích hợp, design pattern, làn sóng C). Mỗi mốc có câu tự kiểm ở [Roadmap §1](roadmap.md#1-uong-hoc).

## 7. Tự giải thích theo Feynman

1. Lần theo bảng §1: một request chậm 2 giây ngay sau khi deploy nhưng 50 ms sau đó. Những chặng nào có thể giải thích?
2. Pod 1 CPU, 2 GB, không cấu hình JVM. Kể ba điều bạn biết về JVM đó mà không cần đo.
3. Vì sao "chạy test 100 lần đều đúng" không chứng minh một class đa luồng là đúng?
4. Bật virtual thread cho dịch vụ gọi database có làm database nhận nhiều truy vấn đồng thời hơn không? Điều gì giới hạn?
5. Nâng một dịch vụ từ Java 11 lên 21: kể hai thứ phải kiểm và hai thứ được lợi.

**Sai câu nào thì đọc lại:** câu 1 → §1, [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) · câu 2 → §3 · câu 3 → [JMM §1](jvm/java_memory_model.md#1-van-e-mot-thread-ghi-thread-khac-co-thay-khong) · câu 4 → [JDBC §6.2](data/jdbc.md#62-virtual-thread-pool-ket-noi-thanh-gioi-han-that) · câu 5 → §4.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Chặng 4: method còn thông dịch hoặc ở C1, chưa lên C2 (warmup). Chặng 3: nạp class lần đầu (kể cả class sinh lúc chạy của proxy, Hibernate). Chặng 7: pool kết nối mới tạo, kết nối đầu tiên phải bắt tay. Cách giảm: warmup trước khi nhận tải, đủ CPU cho thread biên dịch.

??? note "Đáp án 2"

    GC là **Serial** (1 CPU không đạt server-class); heap tối đa **512 MB** (25% của 2 GB); có 2 thread biên dịch JIT tranh 1 CPU với ứng dụng trong lúc warmup. Common pool chỉ có 1 worker, nên `supplyAsync` không truyền executor sẽ tạo một thread mới cho mỗi tác vụ (lab J14), còn `parallelStream` chạy 2 luồng (thread gọi + 1 worker).

??? note "Đáp án 3"

    Lỗi đa luồng phụ thuộc thời điểm, số nhân và việc JIT đã tối ưu chưa. Lab J2 chỉ thấy cờ không `volatile` bị "kẹt" khi có JIT; với trình thông dịch thì chạy đúng. Tính đúng phải lập luận bằng happens-before, không bằng số lần chạy thử.

??? note "Đáp án 4"

    Ứng dụng sẽ có nhiều request **muốn** truy vấn đồng thời hơn, nhưng pool kết nối (ví dụ 10) vẫn giới hạn số truy vấn thực sự chạy cùng lúc. Lab J11: 100 virtual thread qua pool 10 kết nối chạy thành 10 đợt, và với timeout 500 ms thì 76 lời gọi bị timeout chờ kết nối.

??? note "Đáp án 5"

    Phải kiểm: charset mặc định đổi thành UTF-8 (JEP 400); `synchronized` quanh I/O nếu bật virtual thread (pinning); và nếu nâng cả Spring Boot 3 / Hibernate 6 thì namespace `jakarta.*`. Được lợi: virtual thread, ZGC thế hệ, record và pattern matching, thông báo NPE chi tiết.

## 8. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py                     # xem các thí nghiệm JVM
python docs/java/labs/run_db_lab.py                  # xem các thí nghiệm database
```

## 9. Học tiếp

- [Roadmap](roadmap.md): lộ trình chi tiết và trạng thái từng bài.
- [Runtime Data Areas](jvm/runtime_data_areas.md): bài đầu tiên của lộ trình.
