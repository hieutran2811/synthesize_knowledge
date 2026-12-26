---
title: "Glossary – Bảng thuật ngữ Java"
topic: java
level: mixed
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Thuật ngữ của các bài Java đã viết lại (JDK 21, đối chiếu Java 11); bảng cuối giữ nguyên thuật ngữ cũ của các bài chưa viết lại, chưa rà soát"
source_count: 0
---

# Glossary – Bảng thuật ngữ Java

> Đọc cùng: [Tổng quan](java_knowledge.md) · [Roadmap](roadmap.md).

Các bảng theo chữ cái chứa thuật ngữ **đã rà soát** cùng các bài đã viết lại: mỗi dòng có nghĩa, chỗ dễ nhầm (thường kèm số đo lab) và link tới đúng mục giải thích. Thuật ngữ của các bài chưa viết lại nằm ở [bảng cuối](#thuat-ngu-tu-cac-bai-chua-viet-lai-chua-ra-soat), giữ nguyên từ bản cũ và **chưa được rà soát** theo chuẩn hiện tại. Các thuật ngữ trỏ tới bài làn sóng B (chặng 2 của [roadmap](roadmap.md)) đã qua review độc lập r3 (`accepted_docs`). Các thuật ngữ trỏ tới bài làn sóng C (chặng 3: OOP, enum, lớp lồng, reflection, serialization, Jackson, Bean Validation, module, GraalVM, build tool, HTTP, gRPC, messaging, observability, reactive, design pattern) được thêm ngày 2026-12-26 và đã qua review độc lập r4 (`accepted_docs`).

## A

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **ABA problem** | Giá trị đổi A→B→A khiến CAS tưởng chưa có gì thay đổi | Vô hại với bộ đếm; nguy hiểm với cấu trúc liên kết tái dùng node | [Concurrency nâng cao §2](core/concurrency_advanced.md#2-compare-and-swap) |
| **Access modifier** | Mức truy cập `private`, package-private, `protected`, `public` của một thành viên | `private` chỉ chặn trình biên dịch; reflection vẫn mở được trong cùng module (lab J31) | [Encapsulation §2](oop/encapsulation.md#2-bon-muc-truy-cap) |
| **Adapter / facade / bridge** | Adapter đổi interface; facade đưa API gọn trước hệ phức tạp; bridge tách API khỏi cài đặt | Phân biệt theo ý định, code có thể giống nhau | [Structural §4](patterns/structural.md#4-adapter-noi-hai-interface-khong-khop) |
| **Allocation (cấp phát)** | Lấy chỗ trên heap cho object mới | JIT có thể bỏ hẳn cấp phát nhờ escape analysis (lab J4: 0 byte) | [JIT §3.2](jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat) |
| **Allocation stall (ZGC)** | Thread ứng dụng phải chờ vì ZGC chưa giải phóng kịp chỗ để cấp phát | Không phải pause nhưng request vẫn đứng: lab J3 kịch bản B, khoảng 4,8 s trong 10 s | [GC §4](jvm/gc.md#4-so-o-mot-tai-bon-collector) |
| **Anemic domain model** | Entity chỉ có getter/setter, quy tắc nằm rải ở service | DTO và projection chỉ chở dữ liệu thì anemic là đúng | [Anti-patterns §3](patterns/antipatterns.md#3-anemic-domain-model-entity-chi-co-getter-setter) |
| **Anti-pattern** | Cách làm trông hợp lý, hay lặp lại, nhưng hại nhiều hơn lợi | Thường qua được test đơn giản; hậu quả lộ khi tải tăng hay dữ liệu lớn | [Anti-patterns §1](patterns/antipatterns.md#1-anti-pattern-la-gi-va-oc-bai-nay-the-nao) |
| **Application event (Spring)** | Sự kiện publish qua `ApplicationEventPublisher`, nhận bằng `@EventListener` | Mặc định đồng bộ trên thread của publisher; exception của listener tới publisher (lab J49) | [Behavioral §3](patterns/behavioral.md#3-observer-ai-giu-ai) |
| **ArrayDeque** | Hàng đợi hai đầu bằng mảng vòng | Lựa chọn mặc định cho stack và queue một thread, thay `Stack`/`LinkedList` | [Collections internals §4](core/collections_internals.md#4-arraydeque-hang-oi-hai-au-bang-mang-vong) |
| **ArrayList** | Danh sách trên mảng, tăng 1,5 lần khi đầy | `new ArrayList<>()` có dung lượng 0, lần `add` đầu cấp 10 | [Collections internals §2.1](core/collections_internals.md#21-arraylist-tang-15-lan) |
| **AsyncAppender (Logback)** | Appender đưa sự kiện log vào hàng đợi để một thread riêng ghi ra | Còn dưới 20% của 256 chỗ thì bỏ `TRACE`, `DEBUG`, `INFO`, trước cả bước `neverBlock` điều khiển; lab J26 giữ 207–414 trên 2.000 dòng INFO, và Logback không đếm số dòng bỏ | [Logging §6](core/logging.md#6-asyncappender-nhanh-hon-nhung-phai-biet-no-bo-gi) |
| **AtomicLong / AtomicInteger** | Biến có thao tác đọc-sửa-ghi nguyên tử | `incrementAndGet` là lệnh cộng nguyên tử của CPU (một lệnh trên x86); chậm khoảng 3 lần so với `LongAdder` khi nhiều thread cùng cộng vì tranh dòng cache (lab J9) | [Concurrency nâng cao §3](core/concurrency_advanced.md#3-longadder-chia-nho-e-het-tranh-chap) |
| **Auto-commit (Kafka)** | Client tự commit vị trí đã `poll()` theo chu kỳ | Commit vị trí đã **lấy**, không phải đã xử lý: tắt giữa chừng mất 7/10 message (lab J43) | [Messaging §3](core/messaging.md#3-consumer-mac-inh-nao-lam-mat-mac-inh-nao-lam-lap) |

## B

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Backpressure / request(n)** | Bên nhận báo được nhận bao nhiêu phần tử | `publishOn` xin 256 rồi 192 mỗi lần; nguồn theo thời gian không chậm lại được thì `OverflowException` (lab J45) | [Reactive §6](core/reactive.md#6-backpressure-ben-nhan-quyet-inh-toc-o) |
| **Batch (JDBC)** | Gửi nhiều câu lệnh trong một lượt bằng `addBatch`/`executeBatch` | 10.000 dòng: khoảng 60 ms so với khoảng 7 s autocommit (lab J11) | [JDBC §5](data/jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o) |
| **Batch fetch** | Hibernate nạp quan hệ LAZY theo nhóm id | `default_batch_fetch_size=25`: 101 câu SQL thành 5 (lab J12) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **Bootstrap / platform / app class loader** | Ba loader dựng sẵn từ JDK 9 | `String.class.getClassLoader()` là `null` (bootstrap) | [ClassLoader §3](jvm/classloader.md#3-ba-loader-co-san-va-mo-hinh-uy-quyen-cho-cha) |
| **Boxing / unboxing** | Chuyển giữa kiểu nguyên thủy và object bọc (`long` ↔ `Long`) | Cộng 10 triệu số qua `Stream<Long>` cấp khoảng 480 MB, tức hai object `Long` 24 byte mỗi phần tử; `LongStream` chỉ 240 byte (lab J17) | [Stream §5](core/streams.md#5-cai-gia-cua-boxing-va-primitive-stream) |
| **Bridge method** | Method do `javac` sinh để class cài interface generic vẫn khớp chữ ký sau erasure | Thấy trong reflection (`isBridge() = true`) và stack trace, nhưng không có trong mã nguồn | [Generics §5](core/generics.md#5-type-erasure-ieu-gi-con-lai-luc-chay) |
| **Bucket (HashMap)** | Ô của mảng `table`, chứa các node cùng vị trí băm | Thành cây khi vượt 8 node và bảng có ít nhất 64 ô | [Collections internals §1.3](core/collections_internals.md#13-bucket-thanh-cay) |
| **Buffered stream** | `BufferedInputStream`, `BufferedWriter`…: gom nhiều lần đọc ghi nhỏ thành một lời gọi hệ điều hành | `read()` trần trên file 4 MB chậm khoảng 17 lần; `BufferedWriter` không đóng để lại file 0 byte (lab J24) | [I/O §3](core/io_nio.md#3-vi-sao-can-buffer-moi-lan-oc-tran-la-mot-lan-goi-he-ieu-hanh) |
| **Builder** | Đặt tham số theo tên rồi `build()` một object bất biến đã kiểm tra | Quên field bắt buộc chỉ lộ lúc chạy; record thay được khi ít field và đều bắt buộc | [Creational §3](patterns/creational.md#3-builder-at-tham-so-theo-ten) |
| **Bulkhead** | Giới hạn số lời gọi đồng thời tới mỗi đích | Resilience4j mặc định 25, không chờ: 30 lời gọi thì 5 bị từ chối ngay (lab J49) | [Enterprise patterns §9](patterns/patterns_enterprise.md#9-bulkhead-mot-ich-cham-khong-uoc-chiem-het-tai-nguyen) |
| **Bytecode** | Lệnh cho máy ảo dùng stack, nội dung của file `.class` | Không phụ thuộc CPU; tốc độ đến từ JIT | [Runtime Data Areas §5](jvm/runtime_data_areas.md#5-bytecode-thu-jvm-thuc-su-chay) |

## C

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **C1 / C2** | Hai trình biên dịch JIT của HotSpot: C1 nhanh, C2 tối ưu mạnh | Đường thường gặp: thông dịch → C1 cấp 3 → C2 cấp 4 | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Canonical constructor (record)** | Constructor nhận đủ mọi thành phần của record, đúng thứ tự khai báo | Giải tuần tự hóa một record đi qua constructor này, nên phần kiểm tra dữ liệu vẫn chạy (lab J18), khác class thường | [Records §4](modern/records.md#4-serialization-i-qua-constructor-chuan) |
| **Capture (lambda)** | Lambda dùng biến cục bộ của method bao ngoài | Lambda có capture được lưu lại tốn 16 byte mỗi lần tạo; dùng ngay tại chỗ thì escape analysis có thể bỏ cấp phát (lab J16) | [Lambda §5](core/lambda.md#5-capture-va-effectively-final) |
| **Cardinality (metric)** | Số tổ hợp giá trị tag khác nhau của một metric | Mỗi tổ hợp là một chuỗi thời gian: 100.000 `userId` thành 100.000 meter, 63 MB heap (lab J44) | [Observability §3](core/observability.md#3-tag-va-so-chuoi-thoi-gian) |
| **Carrier thread** | Platform thread chạy các virtual thread | Mặc định số carrier = số CPU, tối đa 256 | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **CAS (compare-and-swap)** | Lệnh CPU: đặt giá trị mới chỉ khi giá trị hiện tại bằng giá trị kỳ vọng | Thất bại thì thử lại; tranh chấp cao thì tốn CPU | [Concurrency nâng cao §2](core/concurrency_advanced.md#2-compare-and-swap) |
| **Catastrophic backtracking** | Regex thử số cách ghép tăng theo hàm mũ khi chuỗi không khớp | JDK 21 chặn được `(a+)+b` nhưng không chặn `(\w+,?){1,50}$`: 53 ms lên 2.854 ms khi độ dài tăng 20→26 (lab J20); dạng possessive `\w++` chạy 0 ms | [String §7.2](core/strings.md#72-backtracking-bung-no-jdk-21-chan-uoc-mot-phan) |
| **CDS (Class Data Sharing)** | Archive dựng sẵn các class JDK, ánh xạ thẳng vào bộ nhớ | `java -version` nạp 394 class, đều từ CDS (lab J7) | [ClassLoader §1](jvm/classloader.md#1-classloader-lam-gi) |
| **Charset mặc định** | Bảng mã dùng khi code không ghi charset | Từ JDK 18 là UTF-8 (JEP 400); JDK 11 lấy theo locale, với `LC_ALL=C` "Tiếng Việt" còn 10 byte. Tên file vẫn theo locale cả trên JDK 21 (lab J24) | [I/O §6](core/io_nio.md#6-charset-noi-du-lieu-tieng-viet-hong-am-tham) |
| **Checked exception** | Exception compiler buộc khai báo hoặc bắt | Mọi lớp con của `Throwable` trừ `RuntimeException`, `Error` | [Exceptions §3](core/exceptions.md#3-checked-hay-unchecked) |
| **Circuit breaker** | Ngừng gọi một đích đang hỏng: CLOSED, OPEN, HALF_OPEN | Resilience4j mặc định cần 100 lời gọi mới tính tỷ lệ lỗi: 10 lỗi liên tiếp vẫn CLOSED (lab J49) | [Enterprise patterns §8](patterns/patterns_enterprise.md#8-circuit-breaker-ngung-goi-mot-dich-vu-ang-hong) |
| **Code cache** | Vùng ngoài heap chứa mã máy JIT đã biên dịch | Mặc định dành sẵn 240 MB; đầy thì JIT ngừng biên dịch | [JIT §4](jvm/jit_compiler.md#4-deoptimization-khi-cuoc-sai) |
| **Cold / hot publisher** | Cold: mỗi subscriber chạy lại từ nguồn; hot: subscriber nhận dữ liệu đang phát | `retry` subscribe lại nguồn cold: hàm trừ tiền chạy 3 lần (lab J45) | [Reactive §3](core/reactive.md#3-mono-flux-va-khong-co-gi-xay-ra-cho-toi-khi-subscribe) |
| **Common pool (ForkJoinPool.commonPool)** | Pool dùng chung của `parallelStream` (cùng thread gọi) và của `supplyAsync` khi pool có hơn 1 thread | Số thread = số CPU − 1, tối thiểu 1 (lab J8, J14) | [Concurrency §4](core/concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo) |
| **Compact constructor (record)** | Constructor của record không liệt kê tham số, dùng để kiểm tra và chuẩn hóa trước khi field được gán | Không gán field trong đó; muốn chuẩn hóa thì gán lại tham số, field nhận giá trị mới ở cuối | [Records §2](modern/records.md#2-kiem-tra-du-lieu-compact-constructor) |
| **Compact strings** | Từ Java 9, `String` lưu 1 byte mỗi ký tự khi mọi ký tự thuộc Latin-1, ngược lại 2 byte (UTF-16) | Một ký tự ngoài Latin-1 như `ạ` hay `đ` đẩy cả chuỗi sang 2 byte mỗi ký tự | [String §1](core/strings.md#1-ben-trong-mot-string) |
| **Comparable / Comparator** | `Comparable`: thứ tự tự nhiên do class tự định nghĩa; `Comparator`: thứ tự đặt từ bên ngoài | So bằng phép trừ thì tràn số (lab J21 sắp sai `{MIN, 1, -1, MAX, 0}`); thứ tự không nhất quán với `equals` làm `TreeSet` và `HashSet` khác kích thước (`BigDecimal` 1.0 và 1.00) | [equals/hashCode §4](core/object_methods.md#4-comparable-va-comparator) |
| **CompletableFuture** | Kết quả bất đồng bộ ghép được (`thenCombine`, `allOf`) | Không truyền executor: chạy trên common pool từ 3 CPU, tạo một thread mỗi tác vụ trên 1–2 CPU (lab J14) | [Concurrency §4](core/concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo) |
| **Composition / delegation** | Lớp giữ một object khác và chuyển lời gọi sang nó thay vì kế thừa | Lớp bọc không biết lời gọi nội bộ của object bên trong (lỗi "self problem") | [Composition §4](oop/composition.md#4-viet-lop-boc-chuyen-tiep-va-hai-gioi-han) |
| **Compressed oops** | Tham chiếu 32-bit trên JVM 64-bit khi heap dưới 32 GB | Bật mặc định; một tham chiếu tốn 4 byte | [Runtime Data Areas §5.2](jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte) |
| **ConcurrentHashMap** | Map an toàn với thread | Mỗi lời gọi nguyên tử, chuỗi `get` rồi `put` thì không (lab J9) | [Concurrency §5](core/concurrency.md#5-bao-ve-du-lieu-dung-chung) |
| **ConcurrentModificationException** | Iterator phát hiện collection bị sửa trong lúc duyệt | Chỉ "best-effort": xóa phần tử áp chót không ném lỗi mà bỏ sót phần tử cuối (lab J10) | [Collections internals §3](core/collections_internals.md#3-iterator-fail-fast-bao-ve-tot-nhat-co-the) |
| **Connect timeout / request timeout** | Connect: chờ bắt tay TCP; request: từ lúc gửi tới khi có status và header, kể cả kết nối mới | JDK `HttpClient` mặc định không có cả hai (lab J41); request timeout không chặn body đến chậm | [HTTP §5](core/networking_http.md#5-timeout-hai-loai-ca-hai-mac-inh-eu-khong-co) |
| **Connection pool** | Tập kết nối database mở sẵn để mượn và trả | Với virtual thread, pool là giới hạn đồng thời thật (lab J11) | [JDBC §6](data/jdbc.md#6-connection-pool-hikaricp) |
| **Constructor chaining** | Constructor lớp con gọi constructor lớp cha (`super(...)`) trước khi khởi tạo field của mình | Lớp cha gọi method bị override trong constructor thì lớp con thấy field của nó còn `null` (lab J29) | [Inheritance §2](oop/inheritance.md#2-mot-object-co-lop-cha-uoc-tao-ra-nhu-the-nao) |
| **Context caching (Spring test)** | Spring dùng lại `ApplicationContext` giữa các lớp test có cùng cấu hình, tối đa 32 context | Mỗi tổ hợp `@MockitoBean`, profile hay thuộc tính khác nhau là một lần khởi động context mới; lab chưa đo thời gian | [Testing §6](core/testing.md#6-test-voi-spring-slice-va-cache-context) |
| **Context propagation (trace)** | Chuyển span hiện tại sang chỗ chạy tiếp theo | Mất khi qua executor thường, `CompletableFuture`, virtual thread; giữ được với `Context.taskWrapping` (lab J44) | [Observability §7](core/observability.md#7-context-khong-tu-i-qua-thread) |
| **CQRS** | Tách mô hình ghi và mô hình đọc | Mô hình đọc luôn trễ; cần đo độ trễ và đối soát | [Enterprise patterns §4](patterns/patterns_enterprise.md#4-cqrs-tach-mo-hinh-oc-khoi-mo-hinh-ghi) |

## D

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Data race** | Hai thread truy cập cùng biến, ít nhất một ghi, không có happens-before | Kết quả có thể cũ, lạ, hoặc không bao giờ thấy giá trị mới | [JMM §2](jvm/java_memory_model.md#2-happens-before-inh-nghia-va-cac-quy-tac) |
| **Dead letter topic / queue** | Nơi chứa message xử lý thất bại để xem lại | Spring Kafka mặc định không có DLT; tên đổi từ `.DLT` sang `-dlt` ở 3.3 (lab J43) | [Messaging §4](core/messaging.md#4-spring-kafka-listener-container-va-xu-ly-loi) |
| **Deadline (gRPC)** | Mốc thời gian chung cho cả chuỗi lời gọi, truyền qua header `grpc-timeout` | Không có mặc định; server biết bị hủy nhưng vẫn làm tiếp nếu code không kiểm (lab J42) | [gRPC §6](core/grpc_protobuf.md#6-deadline-retry-va-gioi-han-kich-thuoc) |
| **Deadlock** | Các thread giữ khóa và chờ khóa của nhau, không ai thoát được | `ThreadMXBean.findDeadlockedThreads` tìm ra (lab J9); thread dump in "Found one Java-level deadlock" | [Concurrency §8](core/concurrency.md#8-deadlock-livelock-starvation) |
| **Decorator** | Bọc object cùng interface để thêm hành vi, chồng được nhiều lớp | Thứ tự ghép đổi kết quả (lab J47: `[VAT]` so với `[  vat ]`) | [Structural §3](patterns/structural.md#3-decorator-chong-hanh-vi-thu-tu-quan-trong) |
| **Default method** | Method có thân trong interface (Java 8+) | Thêm default method thì lớp cũ chưa biên dịch lại vẫn chạy; thêm method abstract thì gọi tới nó ném `AbstractMethodError` (lab J30) | [Abstraction §3.1](oop/abstraction.md#31-them-method-vao-interface-a-phat-hanh) |
| **Defensive copy** | Sao chép dữ liệu khả biến khi nhận vào hoặc trả ra để giữ bất biến | Record chỉ bất biến "nông": thành phần mảng vẫn bị sửa từ ngoài nếu không copy (lab J18) | [Records §3](modern/records.md#3-nhung-gi-record-khong-cho-lam-va-bat-bien-nong) |
| **Deoptimization** | Bỏ mã JIT khi giả định của nó sai, quay về thông dịch | `made not entrant` trong `PrintCompilation` | [JIT §4](jvm/jit_compiler.md#4-deoptimization-khi-cuoc-sai) |
| **Dependency inversion (DIP)** | Logic chính phụ thuộc vào abstraction, chi tiết cài đặt cũng phụ thuộc vào abstraction đó | Khác dependency injection: DI là một cách thực hiện DIP | [SOLID §6](oop/solid.md#6-d-logic-chinh-khong-phu-thuoc-vao-chi-tiet) |
| **Dependency mediation** | Cách build tool chọn một phiên bản khi cây phụ thuộc có nhiều bản | Maven: gần nhất thắng, lặng lẽ; Gradle: cao nhất thắng. Lệch phiên bản lộ thành `NoSuchMethodError` lúc chạy (lab J40) | [Build tools §3](build/build_tools.md#3-maven-chon-phien-ban-nearest-wins) |
| **Dependency scope** | `compile`, `provided`, `runtime`, `test`: phụ thuộc có mặt ở bước nào | `provided` không được đóng gói; thiếu ở runtime thì `NoClassDefFoundError` | [Build tools §2](build/build_tools.md#2-maven-toa-o-va-vong-oi) |
| **dependencyManagement / BOM** | Khai báo phiên bản tập trung cho phụ thuộc; BOM là một POM chỉ chứa khai báo đó | Không ghi đè phiên bản viết thẳng trong `<dependencies>` của chính POM đó (lab J40) | [Build tools §4](build/build_tools.md#4-sua-xung-ot-cai-gi-co-tac-dung-cai-gi-khong) |
| **Derived query (Spring Data)** | Truy vấn sinh từ tên method repository, như `findByStatusOrderByIdAsc` | Không nạp quan hệ lazy: 50 đơn hàng rồi đọc khách hàng là 51 câu SQL (lab J28) | [Spring Data JPA §2](data/spring_data_jpa.md#2-truy-van-sinh-tu-ten-method) |
| **Direct buffer** | `ByteBuffer` cấp phát ngoài heap Java | Giới hạn mặc định là `Runtime.maxMemory()` (bằng `-Xmx` với G1, thấp hơn một chút với Parallel) và không nằm trong heap dump; lab J24 báo "Cannot reserve … direct buffer memory" sau 64 MB | [I/O §7.2](core/io_nio.md#72-direct-buffer-nam-ngoai-heap-va-co-gioi-han-rieng) |
| **Dirty checking** | Hibernate tự phát hiện field entity bị sửa và sinh UPDATE lúc flush | Tốn chi phí so sánh theo số entity trong session | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |
| **DST gap / overlap** | Giờ không tồn tại (đồng hồ nhảy tới) và giờ xảy ra hai lần (đồng hồ lùi) khi đổi giờ mùa hè | `ZonedDateTime` dời 02:30 ngày 8/3/2026 ở New York thành 03:30 (lab J23); Việt Nam hiện không đổi giờ nhưng độ lệch đã đổi trong lịch sử (+08:00 năm 1970) | [java.time §3](core/datetime.md#3-gio-mua-he-gio-khong-ton-tai-va-gio-co-hai-lan) |
| **Dynamic dispatch / vtable** | Gọi method ảo: JVM tra bảng method của lớp thật của object | C2 chỉ inline khi chỗ gọi gặp tối đa 2 lớp; từ 3 lớp, lời gọi khoảng 1,6 so với 0,66 ns (lab J29) | [Polymorphism §3.1](oop/polymorphism.md#31-bang-method-ao-vtable) |
| **Dynamic proxy (JDK)** | Lớp sinh lúc chạy cài một danh sách interface, chuyển mọi lời gọi sang `InvocationHandler` | Chỉ cho interface; lời gọi qua `this` bên trong object thật không đi qua proxy (lab J47) | [Reflection §4](core/reflection_annotations.md#4-dynamic-proxy-object-gia-ung-truoc-object-that) |

## E

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Effectively final** | Biến cục bộ không bị gán lại sau khi khởi tạo, dù không ghi `final` | Lambda chỉ capture giá trị nên không sửa được biến bao ngoài; `javac` báo lỗi (lab J19) | [Lambda §5](core/lambda.md#5-capture-va-effectively-final) |
| **@EntityGraph** | Chỉ định quan hệ cần nạp cùng câu truy vấn của repository | Chữa N+1 của derived query: 51 câu còn 1 (lab J28) | [Spring Data JPA §7](data/spring_data_jpa.md#7-n1-tren-truy-van-sinh-tu-ten-method) |
| **EnumSet / EnumMap** | Set và Map chuyên cho khóa enum, lưu bằng bit hay mảng theo thứ tự hằng | Nhanh và gọn hơn `HashSet`/`HashMap`; `values()` cấp mảng mới mỗi lần gọi (lab J32) | [Enums §6](core/enums.md#6-enumset-enummap-va-chi-phi-cua-values) |
| **Error (`java.lang.Error`)** | Lỗi của JVM hay môi trường mà ứng dụng thường không phục hồi được: OOM, `StackOverflowError`, lỗi liên kết | `catch (Exception e)` không bắt; `executor.submit` và `runAsync` giữ nó trong `Future`, handler không được gọi (lab J25) | [Error §1](core/errors.md#1-error-khac-exception-o-au) |
| **Escape analysis** | C2 chứng minh object không thoát khỏi method và bỏ việc cấp phát | Tắt bằng `-XX:-DoEscapeAnalysis`: 24 byte mỗi lời gọi (lab J4) | [JIT §3.2](jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat) |
| **Event sourcing** | Lưu chuỗi sự kiện, trạng thái là kết quả cộng dồn | Truy vấn trạng thái cần mô hình đọc riêng; khó xóa dữ liệu cá nhân | [Enterprise patterns §5](patterns/patterns_enterprise.md#5-event-sourcing-luu-su-kien-thay-vi-luu-trang-thai) |
| **Exception swallowing** | Bắt exception rồi bỏ qua hay trả `null` | Lỗi lộ ra ở chỗ khác thành NPE với `cause = null` (lab J50) | [Anti-patterns §7](patterns/antipatterns.md#7-nuot-exception) |
| **ExceptionInInitializerError** | Bọc exception ném ra trong khởi tạo tĩnh của class | Chỉ có ở lần đầu; các lần sau là `NoClassDefFoundError: Could not initialize class`, không kèm lỗi gốc (lab J25) | [Error §5.2](core/errors.md#52-khoi-tao-tinh-that-bai-loi-that-chi-xuat-hien-mot-lan) |
| **Exhaustive switch** | `switch` mà trình biên dịch chứng minh đã phủ mọi giá trị (sealed, enum) | Thêm `default` là mất kiểm tra: lớp con mới rơi vào `default` mà không có lỗi biên dịch | [Sealed §4](modern/sealed_classes.md#4-switch-ay-u-trinh-bien-dich-em-ho-ban) |
| **ExitOnOutOfMemoryError** | Cờ JVM kết thúc tiến trình với mã 3 ngay lần OOM đầu tiên | Không có cờ này, OOM trong một worker chỉ giết thread đó và service chạy "nửa sống" (lab J25) | [Error §3](core/errors.md#3-sau-mot-outofmemoryerror-jvm-lam-gi) |

## F

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Fail-fast iterator** | Iterator ném ConcurrentModificationException khi phát hiện sửa đổi | Không phải cơ chế an toàn đa luồng | [Collections internals §3](core/collections_internals.md#3-iterator-fail-fast-bao-ve-tot-nhat-co-the) |
| **Fallback image** | Bản build GraalVM vẫn cần JVM khi không dựng được native image đầy đủ | GraalVM 21 mặc định tạo nó mà không báo lỗi; luôn dùng `--no-fallback` (lab J39) | [GraalVM §4](modern/graalvm_native.md#4-cai-bay-ban-build-native-nhung-van-can-jvm) |
| **Field number (Protobuf)** | Số định danh field trên dây; tên field không được gửi | Dùng lại số với kiểu khác làm field cũ đọc ra rỗng mà không báo lỗi (lab J42); dùng `reserved` | [gRPC §2](core/grpc_protobuf.md#2-sua-proto-ma-khong-lam-hong-client-cu) |
| **Field presence (proto3)** | Khả năng biết field có được gửi hay không | Scalar proto3 thường không phân biệt 0 với "không gửi" (lab J42); khai báo `optional` | [gRPC §2](core/grpc_protobuf.md#2-sua-proto-ma-khong-lam-hong-client-cu) |
| **Field shadowing / static hiding** | Lớp con khai báo field hoặc method `static` trùng tên với lớp cha | Không phải override: kết quả phụ thuộc kiểu biến, không phụ thuộc object (lab J29) | [Polymorphism §3.2](oop/polymorphism.md#32-nhung-gi-khong-a-hinh) |
| **Final field** | Field `final` được bảo đảm thấy đã gán khi constructor không làm lộ `this` | Bảo đảm chỉ cho chính field, không cho nội dung object nó trỏ tới | [JMM §6](jvm/java_memory_model.md#6-field-final) |
| **flatMap / concatMap** | `flatMap` chạy song song tối đa 256 và trả theo thứ tự xong; `concatMap` lần lượt, giữ thứ tự | `flatMap` một danh sách lớn bắn 256 lời gọi đồng thời vào dịch vụ đích (lab J45) | [Reactive §4](core/reactive.md#4-toan-tu-flatmap-khong-giu-thu-tu) |
| **Flush (Hibernate)** | Gửi thay đổi của persistence context thành SQL | `persist` chưa chắc đã có `INSERT` | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |
| **Flyweight** | Dùng chung object bất biến thay vì tạo mới | 1 triệu `Integer.valueOf` trong vùng cache cấp 792 byte, ngoài vùng 16 MB (lab J47) | [Structural §6](patterns/structural.md#6-composite-va-flyweight) |
| **ForkJoinPool** | Pool cho việc tính toán chia đôi, có work stealing | Không dành cho việc chặn I/O | [Concurrency nâng cao §4](core/concurrency_advanced.md#4-forkjoin-va-work-stealing) |
| **Fragile base class** | Lớp con phụ thuộc vào cách lớp cha cài đặt, không chỉ vào hợp đồng | Lớp con của `HashSet` đếm `addAll` 3 phần tử thành 6; lớp bọc đếm đúng 3 (lab J30) | [Inheritance §7](oop/inheritance.md#7-lop-cha-mong-manh-lop-con-phu-thuoc-vao-cach-cai-at) |
| **Full GC** | Lần dọn dừng toàn bộ cả heap | Xuất hiện khi Old đầy nhanh, ví dụ object sống vừa đủ lâu bị đẩy lên Old (lab J3 kịch bản B) | [GC §6](jvm/gc.md#6-oc-gc-log) |
| **Functional interface** | Interface có đúng một method trừu tượng; lambda và method reference là giá trị của nó | `@FunctionalInterface` chỉ để trình biên dịch kiểm; method `default`, `static` và các method public của `Object` khai báo lại (như `equals` của `Comparator`) không tính | [Lambda §3](core/lambda.md#3-cac-interface-co-san-trong-javautilfunction) |

## G

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **G1 (Garbage-First)** | GC mặc định trên máy server-class, chia heap thành region | Mục tiêu pause mặc định 200 ms | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |
| **Gadget chain / insecure deserialization** | Chuỗi lớp có sẵn trên classpath bị dữ liệu đầu vào điều khiển khi deserialize, dẫn tới chạy lệnh | Chặn bằng `ObjectInputFilter` theo allowlist, tốt nhất là không deserialize dữ liệu không tin cậy | [Serialization §6](core/serialization.md#6-vi-sao-oc-byte-khong-tin-cay-dan-toi-chay-lenh-tu-xa) |
| **GAV / artifact** | Tọa độ `groupId:artifactId:version` định danh một artifact Maven | Hai tọa độ khác nhau là hai artifact khác nhau với build tool, kể cả khi cùng code: mediation không gộp được chúng | [Build tools §2](build/build_tools.md#2-maven-toa-o-va-vong-oi) |
| **GC log** | Log của mọi lần GC (`-Xlog:gc*`): loại, heap trước/sau, thời gian dừng | Heap sau GC tăng dần là dấu hiệu rò hoặc dữ liệu sống tăng | [GC §6](jvm/gc.md#6-oc-gc-log) |
| **GC roots** | Điểm xuất phát để xác định object còn sống: stack, field static, JNI | Object không tới được từ gốc là rác | [GC §1](jvm/gc.md#1-gc-lam-gi-va-cai-gia-la-gi) |
| **Generational hypothesis** | Phần lớn object chết trẻ | Lý do chia heap thành young và old | [GC §2.1](jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai) |
| **God object** | Một lớp biết và làm quá nhiều việc | Tách theo lý do thay đổi; dấu hiệu tách đúng: mỗi lớp mới cần ít dependency hơn | [Anti-patterns §2](patterns/antipatterns.md#2-god-object-mot-lop-biet-va-lam-moi-thu) |

## H

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **h2c** | HTTP/2 không mã hóa, thỏa thuận bằng header `Upgrade: h2c` | Cơ chế nâng cấp đã bị bỏ khỏi RFC 9113; `HttpClient` vẫn gửi header này với `http` thường (lab J41) | [HTTP §3](core/networking_http.md#3-httpclient-cua-jdk-mot-client-nhieu-ket-noi) |
| **Happens-before** | Quan hệ bảo đảm mọi thứ A ghi được B nhìn thấy | Chỉ được tạo bởi các quy tắc của JLS §17.4.5 | [JMM §2](jvm/java_memory_model.md#2-happens-before-inh-nghia-va-cac-quy-tac) |
| **Heap dump** | Ảnh chụp toàn bộ object trên heap | Phân tích bằng Eclipse MAT, dominator tree | [GC §8](jvm/gc.md#8-ro-bo-nho-trong-java) |
| **Heap** | Vùng nhớ dùng chung chứa mọi object và mảng | Mặc định tối đa 25% giới hạn container (lab J0) | [Runtime Data Areas §3](jvm/runtime_data_areas.md#3-heap-noi-moi-object-song) |
| **Heap pollution** | Biến kiểu generic trỏ tới object sai kiểu tham số, thường qua raw type hay varargs | `ClassCastException` nổ ở dòng đọc phần tử, xa nơi gây ra (lab J15: dòng 27 thay vì dòng 22) | [Generics §6](core/generics.md#6-heap-pollution-loi-no-xa-noi-gay-ra) |
| **Hidden class** | Class sinh lúc chạy, không tìm được theo tên, dỡ được khi không còn dùng (JDK 15+, JEP 371) | Lambda dùng nó qua `LambdaMetafactory`; sinh quá nhiều vẫn làm đầy Metaspace (lab J25) | [Lambda §4](core/lambda.md#4-ben-trong-lambda-thanh-object-nhu-the-nao) |
| **HikariCP** | Pool kết nối JDBC mặc định của Spring Boot | Pool nhỏ thường nhanh hơn pool lớn | [JDBC §6](data/jdbc.md#6-connection-pool-hikaricp) |
| **Humongous object (G1)** | Object từ nửa region trở lên, cấp phát vào region riêng | Region 1 MB thì mảng 600 KB đã là humongous | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |

## I

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Idempotency / idempotency key** | Làm lại một thao tác cho cùng kết quả; khóa giúp bên nhận nhận ra lần lặp | Bắt buộc với message "ít nhất một lần", retry và saga | [Messaging §5](core/messaging.md#5-exactly-once-thuc-ra-la-gi) |
| **IDENTITY (id generator)** | Database sinh id khi INSERT | Hibernate tắt chèn theo lô (lab J12: 2.000 câu) | [JPA/Hibernate §6](data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching) |
| **Immutable / unmodifiable** | Bất biến: không ai sửa được; unmodifiable: không sửa được qua tham chiếu này | `Collections.unmodifiableList` là view, vẫn đổi theo list gốc; `List.copyOf` là bản sao (lab J22) | [Collections §3](core/collections.md#3-view-hay-ban-sao) |
| **Inlining** | Chép thân method được gọi vào chỗ gọi | Method dưới 35 byte luôn inline; method nóng tới 325 byte | [JIT §3.1](jvm/jit_compiler.md#31-inlining-chep-than-method-vao-cho-goi) |
| **Inner class / this$0** | Lớp lồng không `static` giữ tham chiếu ẩn tới object bao ngoài | javac 21 bỏ `this$0` không dùng, nhưng vẫn giữ cho lớp `Serializable` và khi biên dịch với `--release 11` (lab J33) | [Nested classes §3](core/nested_classes.md#3-lop-long-giu-object-bao-ngoai-ro-bo-nho) |
| **Instant / LocalDateTime** | `Instant`: một điểm trên dòng thời gian; `LocalDateTime`: ngày giờ trên lịch, không có múi giờ | Lưu thời điểm sự kiện bằng `LocalDateTime` là mất thông tin múi giờ | [java.time §1](core/datetime.md#1-hai-loai-thoi-gian-khac-han-nhau) |
| **Integer cache** | `Integer.valueOf` trả object dùng chung cho -128..127 | `==` giữa hai `Integer` đúng với 127, sai với 128 (lab J21) | [equals/hashCode §8](core/object_methods.md#8-equals-va-objectsequals) |
| **Interrupt** | Yêu cầu một thread dừng: đặt cờ và đánh thức method chặn | Bắt `InterruptedException` mà bỏ qua là mất yêu cầu dừng | [Concurrency §2.1](core/concurrency.md#21-vong-oi-cua-thread) |
| **Invariant** | Điều luôn đúng với một object hợp lệ, ví dụ `lo <= hi` | Getter trả field khả biến làm invariant bị phá từ bên ngoài (lab J31); serialization tạo object không qua constructor (lab J35) | [Encapsulation §1](oop/encapsulation.md#1-ong-goi-la-giu-loi-hua-ve-du-lieu) |
| **invokedynamic** | Lệnh bytecode liên kết lời gọi lúc chạy qua bootstrap method | Lambda dùng nó với `LambdaMetafactory`; nối chuỗi từ Java 9 dùng với `StringConcatFactory` (JEP 280) | [Lambda §4](core/lambda.md#4-ben-trong-lambda-thanh-object-nhu-the-nao) |
| **isolation.level** | `read_uncommitted` (mặc định) hay `read_committed` khi đọc message của producer giao dịch | Mặc định đọc cả message của giao dịch đã hủy (lab J43: 8 so với 3) | [Messaging §5](core/messaging.md#5-exactly-once-thuc-ra-la-gi) |

## J

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Jackson 3** | Dòng Jackson mới, package `tools.jackson`, Spring Boot 4 dùng mặc định | Với mapper trần: field lạ bị bỏ qua và ngày giờ ghi ISO (không báo gì), `null` cho kiểu nguyên thủy thì báo `MismatchedInputException`. Với mapper Spring Boot, hai điều đầu đã đúng từ Boot 3; thứ đổi thầm lặng khi lên Boot 4 là enum theo `toString` và thứ tự property (lab J36) | [Jackson §4](core/json_jackson.md#4-mac-inh-khac-nhau-giua-jackson-2-va-3) |
| **Java serialization** | Ghi cả đồ thị object thành byte bằng `ObjectOutputStream` và đọc lại | Đọc lại không chạy constructor của lớp: sửa 4 byte tạo được object có `lo = 100 > hi = 2` (lab J35) | [Serialization §3](core/serialization.md#3-mot-constructor-an-bo-qua-kiem-tra) |
| **JFR (Java Flight Recorder)** | Bộ ghi sự kiện có sẵn trong JDK: CPU, cấp phát, GC, khóa | Cấu hình mặc định tốn vài phần trăm (lab J13) | [Performance tuning §2](core/performance_tuning.md#2-jfr-hop-en-co-san-trong-jdk) |
| **JIT (just-in-time compiler)** | Biên dịch method nóng sang mã máy lúc chạy | Lý do của warmup | [JIT §1](jvm/jit_compiler.md#1-vi-sao-can-jit) |
| **jlink / jdeps** | `jdeps` liệt kê module JDK ứng dụng cần; `jlink` dựng runtime chỉ chứa chúng | Runtime 53 MB so với JDK 295 MB, kể cả khi ứng dụng không dùng module (lab J38) | [Modules §6](modern/java_modules.md#6-jdeps-va-jlink-runtime-nho-ke-ca-khi-khong-dung-module) |
| **JMH** | Thư viện micro-benchmark của OpenJDK | Đo bằng `nanoTime` tự viết thường sai vì JIT | [Performance tuning §4](core/performance_tuning.md#4-micro-benchmark-dung-jmh-hoac-ung-tin-con-so) |
| **JMM (Java Memory Model)** | Hợp đồng về việc thread nào thấy lần ghi nào | Không đổi từ Java 5 | [JMM §1](jvm/java_memory_model.md#1-van-e-mot-thread-ghi-thread-khac-co-thay-khong) |
| **Join fetch** | Nạp quan hệ cùng truy vấn bằng JOIN trong JPQL | 101 câu SQL thành 1 (lab J12) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **JVM stack / stack frame** | Stack riêng của mỗi thread, một frame cho mỗi lời gọi method | Mặc định 1 MB mỗi thread (lab J0) | [Runtime Data Areas §2](jvm/runtime_data_areas.md#2-stack-moi-loi-goi-method-la-mot-frame) |

## K

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Keep-alive / connection pool (HTTP)** | Giữ kết nối TCP sau một request để dùng lại | `HttpClient` không giới hạn số kết nối tới một host: 50 request đồng thời mở 50 kết nối (lab J41) | [HTTP §3](core/networking_http.md#3-httpclient-cua-jdk-mot-client-nhieu-ket-noi) |
| **Keyset pagination** | Phân trang bằng điều kiện `WHERE id > :lastId` thay vì `OFFSET` | Trang cuối: keyset 1,3 ms so với `Page` 19,7 ms (lab J28); không nhảy được tới trang bất kỳ | [Spring Data JPA §5.2](data/spring_data_jpa.md#52-trang-cang-sau-cang-cham-dung-keyset) |

## L

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Lazy evaluation (stream)** | Thao tác trung gian chỉ chạy khi có thao tác kết thúc, và chỉ chạy đủ cho kết quả | `sorted()` phải đọc hết đầu vào: `map` chạy 1.000.000 lần thay vì 7 (lab J17) | [Stream §2](core/streams.md#2-tinh-luoi-khong-co-thao-tac-ket-thuc-thi-khong-co-gi-chay) |
| **Lazy loading** | Hoãn nạp quan hệ tới lúc dùng, qua proxy | Gây N+1 và `LazyInitializationException` khi dùng không chủ đích | [JPA/Hibernate §4.1](data/jpa_hibernate.md#41-lazyinitializationexception-va-bay-proxy) |
| **Linkage error** | Lỗi khi JVM nối lời gọi với class hay method lúc chạy: `NoClassDefFoundError`, `NoSuchMethodError`… | `NoSuchMethodError` do hai phiên bản thư viện chỉ nổ khi dòng đó chạy, không nổ lúc khởi động (lab J25) | [Error §5](core/errors.md#5-loi-lien-ket-class-nguyen-nhan-that-thuong-nam-o-cho-khac) |
| **Liskov substitution (LSP)** | Lớp con dùng thay lớp cha được mà không phá kỳ vọng của bên gọi | Chính JDK đánh đổi có chủ ý: `List.of(...)` ném `UnsupportedOperationException` khi `add` | [SOLID §4](oop/solid.md#4-l-lop-con-phai-giu-loi-hua-cua-lop-cha) |
| **Load factor** | Ngưỡng tỉ lệ đầy để HashMap resize, mặc định 0,75 | `new HashMap<>(200)` vẫn resize trước 200 phần tử | [Collections internals §1.2](core/collections_internals.md#12-khi-nao-resize) |
| **Lock on the wrong object** | Khóa trên object không phải object chung của mọi thread | Khóa trên `new Object()`, `Integer` bị gán lại hay `this` của instance khác nhau đều mất lần cộng; số mất đổi nhiều giữa các lần chạy (lab J50, r31: 2–62%) | [Anti-patterns §12](patterns/antipatterns.md#12-loi-ong-thoi-kiem-roi-lam-va-khoa-sai-oi-tuong) |
| **LongAdder** | Bộ đếm chia thành nhiều ô để giảm tranh chấp | `sum()` không phải ảnh chụp nguyên tử | [Concurrency nâng cao §3](core/concurrency_advanced.md#3-longadder-chia-nho-e-het-tranh-chap) |
| **Lost update / race condition** | Hai thread đọc rồi ghi đè lên nhau | `int++` 4 thread mất 7.000–13.000 lần (lab J2) | [Concurrency §5](core/concurrency.md#5-bao-ve-du-lieu-dung-chung) |

## M

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **ManagedChannel** | Kết nối logic của gRPC client, dùng chung cho nhiều lời gọi qua HTTP/2 | Tạo channel mới mỗi lời gọi chậm khoảng 2,4 lần (lab J42); L4 load balancer gửi mọi lời gọi về một backend | [gRPC §5](core/grpc_protobuf.md#5-client-channel-va-stub) |
| **Marker interface** | Interface không có method, chỉ đánh dấu một khả năng (`Serializable`, `Cloneable`) | Nhãn được kiểm lúc chạy (`ObjectOutputStream` kiểm `Serializable`); `Cloneable` thậm chí không khai báo `clone()` ([Creational §6](patterns/creational.md#6-prototype-va-vi-sao-clone-thuong-sai)) | [Abstraction §3.2](oop/abstraction.md#32-marker-interface-va-functional-interface) |
| **MatchException** | Exception khi `switch` đã kiểm đủ nhánh lúc biên dịch gặp giá trị mới lúc chạy (Java 21) | Hằng enum hay lớp con sealed mới mà code gọi chưa biên dịch lại (lab J32: `--release 17` ném `IncompatibleClassChangeError`) | [Enums §5](core/enums.md#5-khi-danh-sach-hang-thay-oi) |
| **MaxRAMPercentage** | Phần trăm giới hạn bộ nhớ dùng làm heap tối đa, mặc định 25 | Không có tác dụng khi đã đặt `-Xmx` | [Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh) |
| **MDC (Mapped Diagnostic Context)** | Bảng khóa–giá trị theo thread, gắn vào mọi dòng log | Không xóa trong thread pool thì tác vụ sau mang nhãn của tác vụ trước (lab J26) | [Logging §4](core/logging.md#4-mdc-gan-ngu-canh-vao-moi-dong-log) |
| **Metaspace** | Vùng nhớ native chứa thông tin class (thay PermGen từ JDK 8) | Mặc định không có trần | [Runtime Data Areas §4](jvm/runtime_data_areas.md#4-method-area-metaspace-va-constant-pool) |
| **Method reference** | Cú pháp `Class::method` hay `obj::method` thay cho lambda chỉ gọi một method | `obj::method` đánh giá `obj` ngay lúc tạo: `obj` null thì NPE ở dòng tạo, không phải dòng gọi | [Lambda §2](core/lambda.md#2-cu-phap-va-method-reference) |
| **MethodHandle** | Tham chiếu tới method, gọi qua `invokeExact`, JIT tối ưu được | Để trong field `static final` thì nhanh ngang gọi trực tiếp (khoảng 0,22 ns), so với `Method.invoke` khoảng 4,8 ns (lab J34) | [Reflection §5](core/reflection_annotations.md#5-reflection-ton-bao-nhieu) |
| **Mock / stub / spy / fake** | Các loại test double: mock ghi nhận lời gọi, stub trả giá trị đặt sẵn, spy bọc object thật, fake là cài đặt đơn giản chạy được | Mock chưa stub trả `null`, 0, `false`, list rỗng, `Optional.empty`, không ném lỗi (lab J27) | [Testing §4](core/testing.md#4-mock-stub-spy-hay-fake) |
| **@Modifying (Spring Data)** | Đánh dấu một `@Query` là UPDATE hay DELETE | Đi vòng persistence context: entity đã nạp vẫn giữ giá trị cũ, trừ khi `clearAutomatically = true` (lab J28) | [Spring Data JPA §9.1](data/spring_data_jpa.md#91-bulk-update-i-vong-qua-persistence-context) |
| **Module (JPMS)** | Đơn vị khai báo trong `module-info.java`: tên, `requires`, `exports` | Reflection vào package không `opens` bị chặn; hai module cùng package bị từ chối (lab J38) | [Modules §2](modern/java_modules.md#2-module-infojava-mot-module-khai-bao-gi) |
| **Mono / Flux** | Publisher của Reactor: 0–1 phần tử và 0–N phần tử | Không chạy cho tới khi subscribe; `Mono.just(x)` tính `x` ngay lúc lắp ráp (lab J45) | [Reactive §3](core/reactive.md#3-mono-flux-va-khong-co-gi-xay-ra-cho-toi-khi-subscribe) |
| **Mutation testing** | Đo chất lượng test bằng cách sửa nhỏ code (mutant) và xem test có fail không | Coverage cao vẫn có thể không kiểm gì; mutation testing bắt được assert thiếu | [Testing §10](core/testing.md#10-coverage-va-mutation-testing) |

## N

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Nagle / delayed ACK** | Nagle giữ gói nhỏ chờ ACK; delayed ACK hoãn ACK để gộp | Gặp nhau trên kết nối keep-alive làm mỗi request chậm khoảng 40–50 ms (lab J41) | [HTTP §10](core/networking_http.md#10-nagle-va-delayed-ack-vi-sao-keep-alive-co-the-cham-them-40-ms) |
| **@Nationalized** | Annotation Hibernate đánh dấu cột NVARCHAR, gán bằng `setNString` | Cần khi `sendStringParametersAsUnicode=false` (lab J12) | [JPA/Hibernate §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) |
| **N+1 query** | Một truy vấn chính rồi một truy vấn cho mỗi dòng kết quả | Phát hiện bằng Hibernate statistics (lab J12: 101 câu) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **Native image / closed world** | GraalVM biên dịch trước toàn bộ ứng dụng thành file chạy, giả định mọi lớp biết lúc build | Reflection cần khai báo trong `reflect-config.json`; khởi động 1–5 ms so với 41–46 ms (lab J39) | [GraalVM §1](modern/graalvm_native.md#1-bien-dich-truoc-toan-bo-trong-mot-the-gioi-ong) |
| **Native Memory Tracking** | Theo dõi bộ nhớ ngoài heap của JVM (`-XX:NativeMemoryTracking`) | Dùng trước khi chọn `MaxRAMPercentage` | [Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh) |
| **Nestmates** | Cơ chế JDK 11+ cho các lớp lồng truy cập `private` của nhau trực tiếp | Biên dịch với `--release 8` vẫn sinh method cầu nối `access$...` (lab J33) | [Nested classes §4](core/nested_classes.md#4-truy-cap-private-giua-cac-lop-long-tu-access000-toi-nestmates) |
| **@NotNull / @NotEmpty / @NotBlank** | Ba mức kiểm "có giá trị": khác `null`; khác rỗng; có ký tự không phải khoảng trắng | `@Size`, `@Email` và hầu hết constraint khác coi `null` là hợp lệ (lab J37) | [Bean Validation §2](core/bean_validation.md#2-hau-het-constraint-bo-qua-null) |

## O

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **ObjectInputFilter** | Bộ lọc lớp được phép khi giải tuần tự hóa Java (JEP 290) | Lab J24: mẫu `java.util.Date;!*` từ chối `StringBuilder`. Tốt hơn cả là không giải tuần tự hóa dữ liệu không tin cậy | [I/O §8](core/io_nio.md#8-java-serialization-tien-nhung-nguy-hiem) |
| **ObjectMapper** | Đối tượng trung tâm của Jackson, giữ cấu hình và bộ chuyển đổi đã dựng cho mỗi lớp | Tạo mới mỗi lần gọi chậm 30–60 lần so với dùng chung (lab J36) | [Jackson §3](core/json_jackson.md#3-dung-chung-mot-objectmapper) |
| **Observer / listener leak** | Nguồn sự kiện giữ danh sách listener và gọi từng cái | Quên hủy đăng ký giữ 50/50 màn hình trong bộ nhớ; giữ yếu thì lambda bị GC thu (lab J48) | [Behavioral §3](patterns/behavioral.md#3-observer-ai-giu-ai) |
| **Offset / consumer group** | Offset: số thứ tự message trong partition; group: nhóm consumer chia partition và commit offset chung | Group mới mặc định đọc từ `latest`: bỏ qua message có sẵn (lab J43: 0/10) | [Messaging §1](core/messaging.md#1-kafka-trong-mot-hinh-log-offset-group) |
| **OmitStackTraceInFastThrow** | Tối ưu của HotSpot: ném exception dựng sẵn không stack trace khi chỗ ném đã nóng | Lab J6: 142.658 trên 200.000 NPE không có stack trace, lần đầu khoảng lần thứ 2.000–3.000 | [Runtime Data Areas §6](jvm/runtime_data_areas.md#6-oc-stack-trace) |
| **Open EntityManager in View (OSIV)** | Spring Boot mặc định giữ `EntityManager` mở suốt request web | N+1 xảy ra lúc serialize JSON, ngoài service, và kết nối database bị giữ lâu hơn | [Spring Data JPA §13](data/spring_data_jpa.md#13-open-entitymanager-in-view) |
| **Optional** | Kiểu trả về cho giá trị có thể vắng | Javadoc nói nó "chủ yếu" dành cho kiểu trả về; làm field hay tham số không bị cấm nhưng là phản mẫu phổ biến; `get()` khi vắng ném `NoSuchElementException` | [Stream §6](core/streams.md#6-optional-gia-tri-tra-ve-co-the-vang) |
| **Ordinal (enum)** | Số thứ tự của hằng enum theo vị trí khai báo | Lưu ordinal xuống DB rồi chèn hằng mới vào giữa: dữ liệu cũ đọc ra hằng khác (lab J32); lưu bằng tên | [Enums §5](core/enums.md#5-khi-danh-sach-hang-thay-oi) |
| **OSR (on-stack replacement)** | Thay mã đang chạy giữa vòng lặp bằng mã JIT | Dấu `%` trong `PrintCompilation` | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Outbox** | Ghi sự kiện vào bảng trong cùng giao dịch với dữ liệu, rồi chuyển ra broker | Tiến trình chuyển có thể gửi lặp: bên nhận vẫn phải idempotent | [Enterprise patterns §7](patterns/patterns_enterprise.md#7-outbox-ghi-db-va-phat-su-kien-ma-khong-mat) |
| **OutOfMemoryError** | JVM không cấp được bộ nhớ ở một vùng | Thông báo cho biết vùng: `Java heap space`, `Metaspace`, `unable to create native thread`, direct buffer…; lab J25 không tái hiện được `GC overhead limit exceeded` | [Error §2](core/errors.md#2-outofmemoryerror-moi-thong-bao-la-mot-vung-nho-khac-nhau) |
| **Overload / override** | Overload: cùng tên, khác tham số, javac chọn lúc biên dịch; override: lớp con thay cài đặt, JVM chọn lúc chạy | Overload chọn theo **kiểu khai báo** của tham số, không theo object thật (lab J29) | [Polymorphism §2](oop/polymorphism.md#2-overload-javac-chon-tu-kieu-khai-bao) |

## P

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Page / Slice (Spring Data)** | `Page` thường chạy thêm câu đếm để biết tổng số trang; `Slice` chỉ lấy dư một dòng để biết có trang sau | `Page` bỏ câu đếm khi trang vừa lấy chưa đầy; lab J28 (trang đầy): `Page` 2 câu SQL, `Slice` 1 câu, nhưng trang cuối `Slice` vẫn 10,6 ms vì `OFFSET` | [Spring Data JPA §5.1](data/spring_data_jpa.md#51-page-em-slice-thi-khong) |
| **Parallel GC** | GC dừng toàn bộ, nhiều thread dọn, ưu tiên thông lượng | Mặc định của Java 8 | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **Parallel stream** | Stream chia việc cho common pool | Side effect vào `ArrayList` mất phần tử mà không báo lỗi (lab J17: 57–66%, tỉ lệ đổi theo lần chạy); chỉ nhanh khi việc đủ lớn | [Stream §7](core/streams.md#7-parallel-stream-khi-nao-nhanh-khi-nao-sai) |
| **-parameters** | Cờ javac giữ tên tham số trong file `.class` | Không có cờ thì reflection thấy `arg0`, `arg1` (lab J34) | [Reflection §2](core/reflection_annotations.md#2-reflection-chi-thay-nhung-gi-con-trong-file-class) |
| **Parent delegation** | Loader hỏi loader cha trước khi tự tìm class | Ứng dụng không thể thay `java.lang.String` | [ClassLoader §3](jvm/classloader.md#3-ba-loader-co-san-va-mo-hinh-uy-quyen-cho-cha) |
| **Pattern (type pattern, record pattern)** | `instanceof` hay `case` vừa kiểm kiểu vừa lấy giá trị; record pattern mở luôn các thành phần | Type pattern lồng bao trọn kiểu của thành phần thì khớp cả `null` (lab J18) | [Pattern matching §4](modern/pattern_matching.md#4-record-pattern-mo-record-ngay-trong-ieu-kien) |
| **PECS** | Producer `extends`, consumer `super`: chọn wildcard theo chiều dữ liệu đi | `List<String>` không phải `List<Object>`: generics bất biến, khác mảng | [Generics §4](core/generics.md#4-bat-bien-wildcard-va-quy-tac-pecs) |
| **Percentile / histogram** | Percentile tính trong ứng dụng; histogram xuất số đếm theo bucket để backend tính | Không lấy trung bình percentile được: 491 so với 1.006 ms (lab J44); chỉ histogram gộp được | [Observability §4](core/observability.md#4-percentile-con-so-de-bi-oc-sai-nhat) |
| **permits / non-sealed** | `permits` liệt kê lớp con được phép; mỗi lớp con phải là `final`, `sealed` hoặc `non-sealed` | `non-sealed` mở lại cho mọi lớp kế thừa phía dưới | [Sealed §2](modern/sealed_classes.md#2-quy-tac-permits-va-ba-lua-chon-cho-lop-con) |
| **Persistable (Spring Data)** | Interface để entity tự báo mới hay cũ qua `isNew()` | Không có nó, `save()` entity có id tự gán gọi `merge`: SELECT rồi INSERT, 200 câu cho 100 dòng (lab J28) | [Spring Data JPA §4](data/spring_data_jpa.md#4-save-persist-hay-merge-va-vi-sao-co-the-ton-gap-oi) |
| **Persistence context** | Bảng entity được quản lý trong một session Hibernate | Cache cấp 1 và dirty checking | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |
| **Pinning (virtual thread)** | Virtual thread không unmount được khi chặn, giữ luôn carrier | JDK 21: trong `synchronized` và code native (lab J5: 10 s so với 100 ms) | [Virtual threads §4.1](modern/virtual_threads.md#41-pinning-tren-jdk-21) |
| **Platform thread** | Thread Java gắn 1-1 với thread hệ điều hành | Stack mặc định 1 MB | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **Polymorphic typing (Jackson)** | Ghi kèm tên kiểu để đọc lại đúng lớp con (`@JsonTypeInfo`) | `Id.NAME` chỉ nhận tên khai báo; `Id.CLASS` để dữ liệu chọn lớp được tạo, mở đường cho gadget | [Jackson §7](core/json_jackson.md#7-kieu-a-hinh-dung-ten-logic-khong-dung-ten-lop) |
| **Prefetch (RabbitMQ)** | Số message chưa ack mà một consumer được giữ | Spring AMQP mặc định 250 (lab J43) | [Messaging §7](core/messaging.md#7-spring-amqp-mac-inh-cua-listener-container) |
| **PreparedStatement** | Câu lệnh có tham số, giá trị gửi riêng với SQL | Chống SQL injection và dùng lại plan | [JDBC §3](data/jdbc.md#3-preparedstatement-an-toan-va-co-plan-dung-lai) |
| **Primitive obsession** | Dùng `String`, `long`, `double` cho khái niệm nghiệp vụ | Tiền bằng `double` sai dần; `BigDecimal` 4.0 và 4.00 khác nhau theo `equals` (lab J21) | [Anti-patterns §4](patterns/antipatterns.md#4-primitive-obsession-moi-thu-la-string-long-double) |
| **PriorityQueue** | Binary heap trong mảng | Duyệt for-each không theo thứ tự ưu tiên | [Collections internals §5](core/collections_internals.md#5-priorityqueue-binary-heap-trong-mang) |
| **Projection (Spring Data)** | Repository trả interface hay DTO chỉ chứa các cột cần | Kết quả không được quản lý: sửa nó không ghi xuống database | [Spring Data JPA §6](data/spring_data_jpa.md#6-projection-chi-lay-cac-cot-can) |
| **Prototype / clone()** | Tạo object mới bằng sao chép | `clone()` sao chép nông: bản sao dùng chung list với bản gốc (lab J46) | [Creational §6](patterns/creational.md#6-prototype-va-vi-sao-clone-thuong-sai) |
| **Proxy (Hibernate)** | Class con sinh lúc chạy thay cho entity chưa nạp | Đọc field trực tiếp trên proxy ra `null` (lab J12) | [JPA/Hibernate §4.1](data/jpa_hibernate.md#41-lazyinitializationexception-va-bay-proxy) |
| **Proxy (pattern) / self-invocation** | Object đứng trước object thật để kiểm soát truy cập; self-invocation là gọi qua `this` | Lời gọi qua `this` không đi qua proxy, nên `@Transactional` bị bỏ qua (lab J47) | [Structural §2](patterns/structural.md#2-proxy-chi-thay-nhung-gi-i-qua-no) |

## R

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Raw type** | Dùng kiểu generic không có tham số (`List` thay vì `List<String>`) | Tắt kiểm tra kiểu; nguồn chính của heap pollution | [Generics §6](core/generics.md#6-heap-pollution-loi-no-xa-noi-gay-ra) |
| **readResolve / serialization proxy** | Method thay object vừa đọc bằng object khác; mẫu proxy ghi một lớp đại diện | `readResolve` giữ được singleton khi deserialize (lab J46) | [Serialization §5](core/serialization.md#5-cac-cach-tuy-bien-xep-theo-o-an-toan) |
| **Rebalance / max.poll.interval.ms** | Chia lại partition khi consumer vào, rời hay bị coi là chết | Xử lý lâu hơn `max.poll.interval.ms` thì `commitSync` ném `CommitFailedException` (lab J43) | [Messaging §3](core/messaging.md#3-consumer-mac-inh-nao-lam-mat-mac-inh-nao-lam-lap) |
| **Record** | Class mang dữ liệu: `javac` sinh field `private final`, constructor chuẩn, accessor, `equals`/`hashCode`/`toString` | Thành phần mảng so sánh theo địa chỉ: hai record có mảng cùng nội dung không bằng nhau (lab J18) | [Records §1](modern/records.md#1-mot-dong-khai-bao-nam-thu-uoc-sinh-ra) |
| **Region (G1)** | Đơn vị chia heap của G1, cùng kích thước | 1 MB với heap 512 MB–2 GB (lab J0) | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |
| **Reifiable type** | Kiểu còn đủ thông tin lúc chạy: `String`, `List<?>`, mảng của kiểu reifiable | Không viết được `new T[]`; với `instanceof`, Java 11 chỉ nhận kiểu reifiable, còn từ Java 16 `c instanceof List<String>` được khi `c` đã là `Collection<String>` (vẫn không được với `Object`) | [Generics §7](core/generics.md#7-kieu-reifiable-va-mau-container-an-toan-kieu) |
| **Repository / Unit of Work** | Repository: interface giống collection cho aggregate; Unit of Work: theo dõi thay đổi rồi ghi một lần | Persistence context JPA là unit of work: sửa entity không gọi `save()` vẫn được ghi (lab J28) | [Enterprise patterns §3](patterns/patterns_enterprise.md#3-unit-of-work-ghi-lai-nhung-gi-a-oi-ghi-xuong-mot-lan) |
| **Reproducible build** | Build lại cùng mã nguồn ra cùng byte | Cần wrapper ghim phiên bản tool và một nguồn phiên bản duy nhất (BOM, bỏ `<version>` rải rác), rồi build một lần và dùng cùng artifact cho mọi môi trường | [Build tools §8](build/build_tools.md#8-quan-tri-phu-thuoc-trong-du-an-that) |
| **Requeue (RabbitMQ)** | Đưa message bị reject quay lại queue | Spring AMQP mặc định requeue: một message lỗi được giao 18.805 lần trong 3 giây (lab J43) | [Messaging §7](core/messaging.md#7-spring-amqp-mac-inh-cua-listener-container) |
| **Result type (sealed)** | Kết quả thành công hoặc lỗi mô tả bằng sealed interface + record | Hợp cho lỗi nghiệp vụ dự kiến; lỗi hệ thống vẫn nên là exception | [Patterns hiện đại §10](patterns/patterns_modern_java.md#10-ket-hop-ket-qua-nhieu-dang-va-su-kien) |
| **Retention (annotation)** | `SOURCE`, `CLASS`, `RUNTIME`: annotation còn tới đâu | Chỉ `RUNTIME` thấy được bằng reflection (lab J34: 1 trong 3) | [Reflection §2](core/reflection_annotations.md#2-reflection-chi-thay-nhung-gi-con-trong-file-class) |
| **Retry (Resilience4j)** | Gọi lại khi lỗi theo số lần và khoảng chờ | Mặc định 3 lần, 500 ms, thử lại mọi exception kể cả lỗi dữ liệu (lab J49) | [Enterprise patterns §8](patterns/patterns_enterprise.md#8-circuit-breaker-ngung-goi-mot-dich-vu-ang-hong) |

## S

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Safe publication** | Công bố object sao cho thread khác thấy trạng thái đã khởi tạo | Năm cách: static init, volatile, final, khóa, collection an toàn | [JMM §5](jvm/java_memory_model.md#5-cong-bo-an-toan-mot-object) |
| **Saga** | Chuỗi giao dịch cục bộ, mỗi bước có bước bù | Không có cô lập; bước bù không thu hồi được email đã gửi | [Enterprise patterns §6](patterns/patterns_enterprise.md#6-saga-giao-dich-dai-qua-nhieu-dich-vu) |
| **Sampling (trace)** | Chọn giữ một phần trace | Spring Boot mặc định 10%; span con theo quyết định của cha (lab J44: 0/9.021) | [Observability §8](core/observability.md#8-lay-mau-trace-nao-uoc-giu) |
| **Sealed class / interface** | Kiểu chỉ cho phép một danh sách lớp con xác định | Kết hợp với record thành kiểu "hoặc cái này, hoặc cái kia" để `switch` kiểm đủ | [Sealed §1](modern/sealed_classes.md#1-ai-uoc-phep-ke-thua-mot-danh-sach-ong) |
| **sendStringParametersAsUnicode** | Thuộc tính mssql-jdbc quyết định gửi chuỗi dạng nvarchar hay varchar | Mặc định `true`: mọi `String` thành `nvarchar(4000)` (lab J12) | [JPA/Hibernate §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) |
| **SEQUENCE (id generator)** | Hibernate lấy trước một khối id từ sequence | Cho phép chèn theo lô: 41 câu thay vì 2.000 (lab J12) | [JPA/Hibernate §6](data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching) |
| **Serial GC** | GC dừng toàn bộ, một thread dọn | JVM tự chọn khi dưới 2 CPU hoặc dưới khoảng 1,8 GB (lab J0) | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **serialVersionUID** | Số phiên bản của lớp `Serializable` | Không khai báo thì JVM tự tính từ cấu trúc lớp: thêm một field là dữ liệu cũ đọc lỗi (lab J35) | [Serialization §4](core/serialization.md#4-serialversionuid-khi-lop-thay-oi) |
| **Server-class machine** | Máy có ít nhất 2 CPU và 2 GB − 256 MB bộ nhớ | Quyết định G1 hay Serial | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **Service locator / dependency injection** | Locator: code tự lấy dependency từ một registry; DI: dependency được truyền vào | Locator giấu dependency khỏi constructor và làm test khó | [Anti-patterns §5](patterns/antipatterns.md#5-service-locator-va-singleton-tu-viet) |
| **Shenandoah** | GC pause thấp, dọn song song | Có trong bản Temurin 21 | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **SimpleDateFormat** | Lớp định dạng ngày cũ, giữ trạng thái bên trong | Dùng chung giữa 8 thread: 72.742/160.000 kết quả sai mà không có exception (lab J23); dùng `DateTimeFormatter` | [java.time §5.1](core/datetime.md#51-simpledateformat-khong-uoc-dung-chung-giua-cac-thread) |
| **Singleton (holder, enum)** | Một instance cho cả ứng dụng; holder khởi tạo lười, enum do ngôn ngữ bảo vệ | Holder thường bị nhân bản bằng reflection và deserialize; enum thì không (lab J46) | [Creational §2](patterns/creational.md#2-singleton-nam-cach-viet-hai-cach-pha) |
| **SLF4J / Logback** | SLF4J là facade (API) code gọi tới; Logback là implementation ghi log | Không có file cấu hình, Logback log từ mức DEBUG (lab J26) | [Logging §1](core/logging.md#1-facade-va-implementation) |
| **SOLID** | Năm nguyên tắc S, O, L, I, D để giảm chi phí thay đổi | Áp dụng máy móc sinh ra interface một cài đặt và lớp không cần thiết | [SOLID §1](oop/solid.md#1-solid-la-nam-cach-giam-chi-phi-thay-oi) |
| **Span / trace / traceparent** | Span là một chặng; trace là cây span; `traceparent` là header W3C mang trace id giữa dịch vụ | Cờ `03` = đã lấy mẫu + trace id ngẫu nhiên (lab J44) | [Observability §6](core/observability.md#6-trace-span-context-va-traceparent) |
| **Split package** | Cùng một package nằm ở hai JAR hay module | Class path chấp nhận và lấy lớp nào tới trước; module path từ chối khi khởi động (lab J38) | [Modules §3](modern/java_modules.md#3-module-trong-lab-ba-van-e-thanh-loi-som) |
| **StackOverflowError** | Stack của thread đầy, thường do đệ quy không dừng | Tăng `-Xss` chỉ che lỗi | [Runtime Data Areas §2.1](jvm/runtime_data_areas.md#21-kich-thuoc-stack-va-stackoverflowerror) |
| **State pattern** | Hành vi đổi theo trạng thái, quy tắc chuyển trạng thái gom một chỗ | Enum khi trạng thái không mang dữ liệu; sealed + record khi có | [Behavioral §7](patterns/behavioral.md#7-state-trang-thai-quyet-inh-hanh-vi) |
| **Static factory** | Method static trả object thay constructor (`of`, `valueOf`) | Được phép trả object có sẵn: `Integer` 127 cùng object, 128 thì không (lab J46) | [Creational §4](patterns/creational.md#4-static-factory-va-factory-method) |
| **StepVerifier / virtual time** | Công cụ test của Reactor; thời gian ảo tua được đồng hồ | Một `Mono.delay(1 giờ)` được kiểm trong 9 ms (lab J45); chuỗi phải tạo bên trong supplier | [Reactive §10](core/reactive.md#10-kiem-thu-code-reactive) |
| **Strategy** | Đặt mỗi cách làm sau một interface để chọn lúc chạy | Lambda không capture được dùng chung, không tốn cấp phát (lab J16) | [Behavioral §2](patterns/behavioral.md#2-strategy-mot-interface-nhieu-cach-lam) |
| **StreamReadConstraints** | Giới hạn khi đọc JSON: độ sâu, độ dài chuỗi, độ dài số | Jackson 3 sâu tối đa 500 (Jackson 2: 1.000) nhưng chuỗi tới 100 triệu (Jackson 2: 20 triệu) (lab J36) | [Jackson §8](core/json_jackson.md#8-gioi-han-tai-nguyen-khi-oc-json-khong-tin-cay) |
| **Strict stubs (Mockito)** | Chế độ mặc định của `MockitoExtension`: stub không dùng tới làm test fail | Code production gọi với tham số khác thì fail ngay với `PotentialStubbingProblem`; gọi ngay trong file test thì chỉ báo `UnnecessaryStubbingException` ở cuối (lab J27, r17) | [Testing §3.2](core/testing.md#32-stub-va-vi-sao-strict-stubs-lam-test-fail) |
| **String deduplication** | GC cho các `String` cùng nội dung dùng chung một mảng `byte[]` | Khác `intern`: vẫn là các object khác nhau, `==` vẫn false; JDK 11 chỉ có với G1, từ JDK 18 có cả với Serial, Parallel, ZGC | [String §3](core/strings.md#3-string-pool-va-intern) |
| **String pool / intern** | Bảng chuỗi dùng chung cho literal và `intern()` | `==` giữa hai literal đúng, giữa chuỗi tạo lúc chạy thì sai; so nội dung bằng `equals` | [String §3](core/strings.md#3-string-pool-va-intern) |
| **Structured logging** | Log mỗi dòng là một object JSON với các trường riêng | Từ Spring Boot 3.4 bật bằng `logging.structured.format.console`, không cần thư viện ngoài | [Logging §5](core/logging.md#5-log-co-cau-truc-json) |
| **subscribeOn / publishOn** | `subscribeOn` đổi thread của nguồn; `publishOn` đổi thread cho các bước sau | Code chặn trên `parallel` (4 thread) làm 100 lần chờ mất 2,5 giây (lab J45) | [Reactive §5](core/reactive.md#5-scheduler-code-chay-tren-thread-nao) |
| **Suppressed exception** | Exception từ `close()` được gắn vào exception chính | Đọc bằng `getSuppressed()` | [Exceptions §5](core/exceptions.md#5-try-with-resources-va-suppressed-exception) |

## T

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Terminal / intermediate operation** | Thao tác kết thúc (`collect`, `forEach`) chạy dây chuyền; thao tác trung gian (`map`, `filter`) chỉ khai báo | Stream chỉ dùng một lần: thao tác kết thúc thứ hai ném `IllegalStateException` | [Stream §3](core/streams.md#3-cac-loai-thao-tac) |
| **Test instance per method (JUnit)** | JUnit tạo một instance mới của lớp test cho mỗi test method | Field không chia sẻ giữa các test; thứ tự chạy mặc định không theo bảng chữ cái (lab J27: `b > c > a`) | [Testing §2.1](core/testing.md#21-moi-test-method-co-mot-instance-rieng) |
| **Testcontainers** | Thư viện chạy database thật trong Docker cho test | Bản 2.x dùng `org.testcontainers.mssqlserver.MSSQLServerContainer` (không generic); lớp cũ trong package `containers` đã deprecated; lab chưa chạy | [Testing §7](core/testing.md#7-testcontainers-database-that-trong-test) |
| **ThreadLocal** | Giá trị riêng cho mỗi thread | Rò và lẫn dữ liệu giữa request nếu không `remove()` trong pool | [Concurrency nâng cao §5](core/concurrency_advanced.md#5-threadlocal) |
| **ThreadPoolExecutor** | Pool thread có core, max, hàng đợi | Chỉ vượt core khi hàng đợi từ chối (lab J8) | [Concurrency §3](core/concurrency.md#3-threadpoolexecutor-pool-khong-chay-nhu-ten-goi) |
| **Tiered compilation** | Biên dịch theo nhiều cấp 0–4 | Ngưỡng cấp 3: 200 lần gọi, cấp 4: 5.000 | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **transient** | Field không được ghi khi serialize | Đọc lại nhận giá trị mặc định (`null`, 0), không chạy khởi tạo field (lab J35) | [Serialization §2](core/serialization.md#2-ghi-gi-oc-lai-the-nao) |
| **Transitive dependency** | Phụ thuộc của phụ thuộc, được kéo vào tự động | Quy tắc enforcer `dependencyConvergence` biến xung đột thành lỗi build (lab J40) | [Build tools §3](build/build_tools.md#3-maven-chon-phien-ban-nearest-wins) |
| **Treeify** | Bucket HashMap chuyển từ danh sách sang cây đỏ đen | Khóa không `Comparable` thì cây tra chậm gần 900 lần (lab J1) | [Collections internals §1.3](core/collections_internals.md#13-bucket-thanh-cay) |
| **TreeSet / TreeMap** | Tập và map sắp thứ tự bằng cây đỏ-đen | Duy nhất theo comparator chứ không theo `equals`: comparator so độ dài làm `"ab"` và `"cd"` thành một phần tử (lab J22) | [Collections §5](core/collections.md#5-treeset-va-treemap-duy-nhat-theo-comparator) |
| **try-with-resources** | Tự đóng `AutoCloseable` theo thứ tự ngược khi khối kết thúc | Lỗi `close()` không che lỗi chính | [Exceptions §5](core/exceptions.md#5-try-with-resources-va-suppressed-exception) |
| **Type erasure** | `javac` xóa tham số kiểu sau khi kiểm, bytecode chỉ còn kiểu thô | Không biết `T` lúc chạy; `List<String>` và `List<Integer>` là cùng một class | [Generics §5](core/generics.md#5-type-erasure-ieu-gi-con-lai-luc-chay) |
| **TypeReference** | Cách giữ kiểu generic đầy đủ khi đọc JSON (`new TypeReference<List<Order>>() {}`) | Truyền `List.class` thì nhận list của `LinkedHashMap` | [Reflection §2](core/reflection_annotations.md#2-reflection-chi-thay-nhung-gi-con-trong-file-class) |
| **typeSwitch** | Bootstrap method mà javac dùng để biên dịch `switch` có pattern | Nhánh sau tốn hơn nhánh trước khi dữ liệu chỉ có một kiểu (lab J48: 0,32 so với 1,14 ns) | [Behavioral §8](patterns/behavioral.md#8-visitor-hay-switch-tren-sealed-type) |

## U

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **UncaughtExceptionHandler** | Handler JVM gọi khi một thread chết vì exception chưa bắt | Không được gọi cho tác vụ chạy qua `submit` hay `runAsync`, vì lỗi nằm trong `Future` (lab J25) | [Error §7](core/errors.md#7-error-trong-thread-pool-loi-bien-mat) |
| **Unnamed variable `_`** | `_` cho thành phần hay biến không dùng tới | Preview trên Java 21 (JEP 443), chính thức từ Java 22 (JEP 456) | [Pattern matching §6](modern/pattern_matching.md#6-bien-khong-ten-_) |
| **Upcast / downcast** | Upcast: coi object như kiểu cha (luôn an toàn); downcast: ép về kiểu con (có thể `ClassCastException`) | Downcast sai kiểu chỉ lỗi lúc chạy (`ClassCastException`); `instanceof` có pattern kiểm và ép trong một bước | [Polymorphism §5](oop/polymorphism.md#5-upcast-downcast-va-instanceof) |

## V

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **@Valid (cascade)** | Yêu cầu validate cả object lồng bên trong | Thiếu `@Valid` thì object con không được kiểm, không có lỗi nào (lab J37) | [Bean Validation §4](core/bean_validation.md#4-khong-co-valid-thi-khong-i-sau) |
| **Validation group** | Nhóm constraint áp theo ngữ cảnh (tạo mới, cập nhật) | Không chỉ định nhóm thì chỉ nhóm `Default` chạy | [Bean Validation §5](core/bean_validation.md#5-nhom-luat-khac-nhau-theo-ngu-canh) |
| **View (collection)** | Collection phản ánh collection gốc thay vì sao chép | `Arrays.asList` đổi được phần tử nhưng `add` ném `UnsupportedOperationException`; `subList` hỏng sau khi list gốc đổi cấu trúc (lab J22) | [Collections §3](core/collections.md#3-view-hay-ban-sao) |
| **Virtual thread** | Thread nhẹ do JVM lập lịch trên vài carrier | Giúp việc chờ I/O, không giúp việc tính | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **volatile** | Biến mà mọi lần đọc thấy lần ghi gần nhất | Không làm `++` nguyên tử | [JMM §3](jvm/java_memory_model.md#3-volatile-u-cho-co-khong-u-cho-em) |

## W

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Warmup** | Thời gian đầu chạy chậm khi method còn thông dịch hoặc ở C1 | Vòng đo đầu của lab J4 còn cấp phát 450 KB | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Week-based year (`YYYY`)** | Năm theo tuần trong `DateTimeFormatter`, theo `WeekFields` của locale | `Locale.US` và `vi-VN` in 28/12/2026 thành 2027; `Locale.UK` in 1/1/2027 thành 2026 (lab J23, r17); năm lịch là `yyyy` hoặc `uuuu` | [java.time §5.2](core/datetime.md#52-yyyy-khong-phai-nam) |
| **Wither method** | Method trả bản sao của record với một field khác (`withAmount`) | Record bất biến nông: thành phần `List` vẫn sửa được nếu không chép phòng thủ | [Patterns hiện đại §5](patterns/patterns_modern_java.md#5-builder-record-va-method-with) |
| **Work stealing** | Worker rảnh lấy việc từ hàng đợi của worker khác | Cơ chế của ForkJoinPool | [Concurrency nâng cao §4](core/concurrency_advanced.md#4-forkjoin-va-work-stealing) |

## Y-Z

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Young / Old generation** | Hai thế hệ của heap: object mới và object sống lâu | Tuổi tối đa trước khi lên Old: 15 | [GC §2.1](jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai) |
| **ZGC** | GC dọn gần như hoàn toàn song song, pause dưới mili giây | JDK 21: phải thêm `-XX:+ZGenerational`; pause dưới 0,5 ms nhưng có thể allocation stall (lab J3) | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **ZoneId / ZoneOffset** | `ZoneId` là bộ luật múi giờ (`Asia/Ho_Chi_Minh`); `ZoneOffset` là độ lệch cố định (`+07:00`) | Container Temurin mặc định UTC, lệch 7 giờ so với máy dev ở Việt Nam (lab J23) | [java.time §2](core/datetime.md#2-mui-gio-la-mot-bo-luat-khong-phai-mot-con-so) |

## Thuật ngữ từ các bài chưa viết lại (chưa rà soát)

Giữ nguyên từ bản trước 2026-12-25. Khi một bài được viết lại, thuật ngữ của nó được rà soát và chuyển lên các bảng chữ cái ở trên.

| Thuật ngữ | Nghĩa | Giải thích ngắn |
|---|---|---|
| **ADT (Algebraic Data Type)** | Kiểu dữ liệu đại số | Model một giá trị bằng các cách kết hợp kiểu; sealed hierarchy thường biểu diễn lựa chọn “A hoặc B”. |
| **Age (object age)** | Tuổi của object | Số lần một object sống sót qua các đợt dọn rác Young GC. Đủ "già" thì được chuyển sang Old Gen. |
| **Aggregate root** | Gốc aggregate | Entity làm cổng bảo vệ invariant và điều phối thay đổi bên trong một aggregate. |
| **Aggregator POM** | POM tổng hợp | POM khai báo `<modules>` để gom nhiều Maven module vào cùng một reactor build. |
| **Allowlist** | Danh sách cho phép | Chỉ chấp nhận class, subtype hoặc giá trị đã được liệt kê rõ; mọi trường hợp khác bị từ chối mặc định. |
| **Atomic** | Nguyên tử / bất khả chia cắt | Thao tác chạy "một phát ăn ngay", không thể bị xen giữa chừng → không lo dữ liệu sai khi nhiều luồng cùng chạy. |
| **AtomicStampedReference / AtomicMarkableReference** | Tham chiếu nguyên tử kèm phiên bản/dấu | Ghép reference với stamp hoặc boolean mark để CAS phát hiện thêm trạng thái như ABA. |
| **AutoCloseable** | Tài nguyên có thể tự đóng | Contract có method `close()` để try-with-resources tự giải phóng resource khi rời block. |
| **Binary heap** | Heap nhị phân | Cây gần hoàn chỉnh lưu trong mảng, duy trì quan hệ cha–con để lấy min/max ở gốc. |
| **BlockingQueue** | Hàng đợi có thể chặn | Queue thread-safe khiến producer chờ khi đầy và consumer chờ khi rỗng. |
| **Build cache** | Bộ nhớ đệm build | Tái sử dụng output của task có cùng input thay vì thực thi lại. |
| **Build tool** | Công cụ dựng dự án | Tự động hóa compile, test, package, quản lý dependency và publish artifact. |
| **Call stack** | Ngăn xếp lời gọi | Chuỗi stack frame từ method hiện tại ngược về các method đã gọi nó; exception được truyền ngược dọc chuỗi này. |
| **Circular buffer** | Bộ đệm vòng | Mảng mà con trỏ đầu/cuối chạy vòng để tái sử dụng chỗ trống, nền tảng của ArrayDeque. |
| **ClassLoader** | Bộ nạp lớp | Thành phần tìm, kiểm tra và đưa bytecode của class vào JVM. |
| **Classpath** | Đường dẫn lớp/thư viện | Tập vị trí JVM/compiler dùng để tìm class và resource ở một giai đoạn build hoặc runtime. |
| **Cohesion** | Độ gắn kết | Mức độ các field và method trong một module cùng phục vụ một mục đích liên quan. |
| **Colored pointers** | Con trỏ "tô màu" | Kỹ thuật của ZGC: nhét vài bit trạng thái GC vào ngay địa chỉ con trỏ để biết object đã xử lý hay chưa. |
| **Compact / Mark-Compact** | Dồn nén | Sau khi đánh dấu object sống, dồn chúng về một phía heap cho liền mạch → hết phân mảnh. |
| **Concurrency** | Tính đồng thời | Nhiều task cùng tiến triển trong một khoảng thời gian, không nhất thiết chạy cùng một thời điểm. |
| **Concurrent** | Chạy song song (đồng thời) | GC làm việc *cùng lúc* với ứng dụng thay vì bắt ứng dụng dừng lại. Đối lập với stop-the-world. |
| **Condition** | Điều kiện chờ của lock | Hàng chờ gắn với `Lock`, cho phép thread `await()` và được thread khác `signal()`. |
| **Configuration cache** | Bộ đệm cấu hình Gradle | Tái sử dụng kết quả giai đoạn cấu hình khi build và plugin đáp ứng yêu cầu tương thích. |
| **Contention** | Tranh chấp tài nguyên | Nhiều thread cùng cạnh tranh lock, CPU cache line hoặc tài nguyên hữu hạn. |
| **Continuation** | Phần việc có thể tạm dừng/tiếp tục | Trạng thái thực thi được JVM lưu lại khi virtual thread unmount và khôi phục khi chạy tiếp. |
| **Copying (algorithm)** | Thuật toán sao chép | Dọn rác bằng cách copy object còn sống sang vùng mới, rồi xóa sạch vùng cũ — nhanh, không phân mảnh. |
| **CopyOnWriteArrayList** | List sao chép khi ghi | Collection phù hợp đọc nhiều ghi ít; mỗi lần ghi tạo mảng snapshot mới cho iterator. |
| **CountDownLatch** | Chốt đếm ngược | Cho một hay nhiều thread chờ đến khi bộ đếm một chiều giảm về 0. |
| **Custom serializer / deserializer** | Bộ ghi/đọc dữ liệu tùy biến | Code tự định nghĩa cách một type được chuyển sang hoặc dựng từ định dạng ngoài; phải kiểm tra input như tại một trust boundary. |
| **CyclicBarrier** | Hàng rào tái sử dụng | Cho một nhóm thread chờ nhau tại checkpoint rồi cùng tiếp tục sang vòng kế tiếp. |
| **Data binding** | Ánh xạ dữ liệu | Tự động chuyển giữa cấu trúc dữ liệu ngoài như JSON và object/DTO Java. |
| **Denial of Service (DoS)** | Từ chối dịch vụ | Làm cạn CPU, bộ nhớ, thread hoặc tài nguyên khác khiến hệ thống không phục vụ được request hợp lệ. |
| **Dependency locking** | Khóa phiên bản phụ thuộc | Ghi lại version đã resolve để các lần build sau không tự thay đổi dependency ngoài ý muốn. |
| **Double logging** | Ghi log trùng lỗi | Cùng một exception bị log ở nhiều layer rồi ném tiếp, tạo nhiều bản ghi cho một sự cố và làm nhiễu cảnh báo. |
| **DTO (Data Transfer Object)** | Đối tượng truyền dữ liệu | Object dùng để mang dữ liệu giữa các tầng hoặc qua API, thường không chứa business logic phức tạp. |
| **Eden** | Vườn địa đàng (khu sinh) | Vùng trong Young Gen nơi mọi object mới `new` được đặt vào đầu tiên. |
| **Eligible for GC** | Đủ điều kiện bị dọn | Object không còn ai tham chiếu tới → GC được phép thu hồi. |
| **Encapsulation** | Đóng gói | Gom state và behavior vào class, đồng thời kiểm soát cách code bên ngoài tương tác với chúng. |
| **Exception** | Ngoại lệ | Object mô tả tình huống bất thường; khi được `throw`, nó làm JVM tìm `catch` phù hợp dọc call stack. |
| **Exception chaining / translation** | Nối chuỗi / chuyển đổi ngoại lệ | Đổi exception sang abstraction của layer hiện tại nhưng giữ exception gốc trong `cause` để truy vết. |
| **Exchanger** | Điểm trao đổi hai thread | Cho đúng hai thread gặp nhau để hoán đổi object tại một điểm đồng bộ. |
| **ExecutorService** | Dịch vụ thực thi task | Quản lý việc submit, chạy và shutdown nhóm task tách biệt khỏi cách tạo thread. |
| **Externalizable** | Tuần tự hóa do class tự kiểm soát | Contract buộc class tự ghi/đọc toàn bộ serial form và có public no-arg constructor; linh hoạt nhưng dễ sai. |
| **Extrinsic state** | Trạng thái ngoại tại | Phần state phụ thuộc từng context sử dụng, được truyền vào flyweight thay vì lưu dùng chung. |
| **Finalization / finalize()** | Dọn dẹp cuối đời | Cơ chế cũ cho object tự dọn tài nguyên trước khi bị thu hồi — đã lỗi thời, thay bằng `Cleaner`. |
| **Fork/Join Framework** | Khung chia để trị song song | Chia task lớn thành task con, chạy trên ForkJoinPool rồi ghép kết quả. |
| **Fragmentation** | Phân mảnh bộ nhớ | Chỗ trống nằm rải rác xen kẽ, tổng thì đủ nhưng không khe nào đủ lớn cho object to. |
| **Future** | Kết quả sẽ có | Handle để chờ, lấy kết quả hoặc yêu cầu hủy một computation bất đồng bộ. |
| **G1 GC (Garbage First)** | GC ưu tiên rác | GC chia heap thành nhiều "region" nhỏ, dọn region nhiều rác nhất trước. Mặc định từ Java 9. |
| **Garbage Collection (GC)** | Thu gom rác bộ nhớ | Cơ chế tự động thu hồi bộ nhớ của object không còn dùng. |
| **GC Root** | Gốc dò tìm | Điểm gốc chắc chắn đang hoạt động (biến cục bộ, static, thread...) mà GC bắt đầu lần theo để xác định object nào còn sống. |
| **Generational GC** | GC phân thế hệ | Chia object theo "tuổi" (Young/Old) để dọn khu trẻ thường xuyên, khu già ít khi. |
| **Gradle Daemon** | Tiến trình Gradle thường trú | JVM nền chạy build và giữ cache/trạng thái để giảm chi phí khởi động ở các lần sau. |
| **Gradle Platform** | Nền tảng ràng buộc version | Tập dependency constraints tham gia vào quá trình resolve version của Gradle. |
| **Gradle Wrapper** | Bộ chạy Gradle cố định version | Script và metadata giúp developer/CI tải, kiểm tra và chạy đúng Gradle version của dự án. |
| **HashMap** | Map dựa trên bảng băm | Map key-value lookup trung bình O(1), dùng bucket và có thể treeify collision trong Java 8+. |
| **HashSet** | Set dựa trên bảng băm | Set không trùng dựa trên HashMap, không bảo đảm thứ tự phần tử. |
| **HotSpot** | (Tên JVM của Oracle) | Máy ảo Java phổ biến nhất, nơi các cơ chế GC/JIT này được triển khai. |
| **IdentityHashMap** | Map theo danh tính object | So sánh key bằng `==` và `System.identityHashCode()` thay vì `equals()`/`hashCode()`. |
| **Information hiding** | Che giấu thông tin | Giấu chi tiết triển khai để caller chỉ phụ thuộc vào API cần thiết. |
| **InheritableThreadLocal** | Biến thread-local có kế thừa | Child thread nhận giá trị ban đầu từ parent lúc được tạo; không phù hợp để truyền context qua thread pool tái sử dụng. |
| **Inheritance** | Kế thừa | Class con nhận và mở rộng hành vi của class cha, tạo quan hệ subtype “is-a”. |
| **Interface Segregation Principle (ISP)** | Nguyên lý phân tách interface | Client chỉ nên phụ thuộc vào các operation nó thực sự sử dụng. |
| **Interpreter** | Trình thông dịch | Chạy bytecode từng lệnh; khởi động nhanh nhưng chậm hơn native code đã được JIT tối ưu. |
| **Interruption** | Tín hiệu yêu cầu dừng hợp tác | Cơ chế báo cho thread nên dừng/chuyển hướng; task phải kiểm tra hoặc xử lý `InterruptedException`. |
| **Intrinsic lock** | Khóa nội tại | Monitor gắn với object/class và được chiếm qua `synchronized`. |
| **Intrinsic state** | Trạng thái nội tại | Phần state ổn định, không phụ thuộc context và có thể chia sẻ giữa nhiều flyweight. |
| **I/O-bound** | Bị giới hạn bởi thời gian chờ I/O | Workload dành phần lớn thời gian chờ database, mạng hoặc file thay vì tính toán trên CPU. |
| **IoC (Inversion of Control)** | Đảo ngược quyền điều khiển | Framework hoặc composition root quản lý việc tạo, nối và vòng đời object thay cho business object. |
| **Jackson** | Hệ sinh thái xử lý dữ liệu cho Java | Bộ thư viện thường dùng để parse, tạo và ánh xạ JSON với object Java qua streaming, tree model hoặc data binding. |
| **JAR hell** | Địa ngục JAR | Xung đột, thiếu hoặc trùng version thư viện làm classpath khó dự đoán. |
| **JNI (Java Native Interface)** | Cầu nối mã native | Cho phép Java gọi mã C/C++; các reference từ đây cũng là GC Root. |
| **JSON (JavaScript Object Notation)** | Định dạng dữ liệu văn bản | Biểu diễn object, array và giá trị nguyên thủy theo cấu trúc dễ trao đổi giữa nhiều ngôn ngữ. |
| **JsonNode / MissingNode** | Node cây JSON / node báo thiếu | `JsonNode` biểu diễn một phần của tree model; `path()` trả `MissingNode` khi không có field thay vì Java `null`. |
| **Latency** | Độ trễ | Thời gian phản hồi một yêu cầu. GC pause dài làm latency tăng đột biến. |
| **Leaky abstraction** | Abstraction bị rò | Contract để lộ chi tiết triển khai mà caller buộc phải biết hoặc có thể làm hỏng. |
| **LinkedHashMap** | Map giữ thứ tự liên kết | HashMap bổ sung linked list để giữ insertion/access order, thường dùng làm nền LRU local. |
| **LinkedList** | Danh sách liên kết đôi | List/Deque gồm node rời rạc; nối đầu/cuối O(1) nhưng truy cập index O(n). |
| **Livelock** | Khóa sống | Thread không bị chặn nhưng liên tục phản ứng/nhường nhau nên không tạo tiến triển hữu ích. |
| **Load barrier** | Rào chắn khi đọc | (ZGC) đoạn kiểm tra tí hon chạy kèm mỗi lần đọc con trỏ, tự sửa con trỏ nếu object vừa bị dời. |
| **Lock-free** | Không khóa ở cấp thuật toán | Ít nhất một operation có thể tiến triển dù thread khác bị trì hoãn; thường dựa trên CAS/retry. |
| **Magic number/string** | Giá trị bí ẩn | Literal mang ý nghĩa nghiệp vụ nhưng không có tên hoặc type giải thích mục đích. |
| **Major GC** | Dọn rác khu già | Đợt dọn Old Generation, chậm hơn Minor GC. |
| **Mark-Sweep** | Đánh dấu – quét | Thuật toán GC: đánh dấu object sống rồi quét xóa object không được đánh dấu. |
| **Maven Reactor** | Bộ điều phối đa module Maven | Thu thập module của một build và sắp thứ tự theo quan hệ phụ thuộc. |
| **Maven Wrapper** | Bộ chạy Maven cố định version | Script và metadata để dự án dùng Maven version thống nhất mà máy không cần cài sẵn. |
| **Memory barrier / fence** | Hàng rào bộ nhớ | Ranh giới buộc các thao tác đọc/ghi tuân theo thứ tự và visibility cần thiết giữa các core CPU. |
| **Memory leak** | Rò rỉ bộ nhớ | Object đáng lẽ thành rác nhưng vẫn bị giữ tham chiếu → không được dọn → bộ nhớ phình dần tới OOM. |
| **Minor GC / Young GC** | Dọn rác khu trẻ | Đợt dọn nhanh chỉ quét Young Generation. |
| **Monitor** | Bộ giám sát khóa | Cơ chế khóa/chờ nội tại đứng sau `synchronized`, `wait()` và `notify()`. |
| **Multi-catch** | Bắt nhiều loại ngoại lệ | Một `catch` xử lý nhiều exception không có quan hệ kế thừa trực tiếp bằng cú pháp `A | B`. |
| **Native code** | Mã máy bản địa | Lệnh chạy trực tiếp trên CPU cụ thể, thường do JIT tạo từ bytecode. |
| **Native serialization** | Tuần tự hóa object gốc của Java | Cơ chế `ObjectOutputStream`/`ObjectInputStream` ghi và dựng object graph Java cùng serial form riêng. |
| **Null sentinel** | `null` làm tín hiệu | Dùng `null` cho nhiều trạng thái như vắng mặt, lỗi hoặc chưa tải khiến contract mơ hồ. |
| **Object** | Đối tượng | Một thực thể dữ liệu tạo ra bằng `new`, chiếm chỗ trong heap. |
| **Object graph** | Đồ thị object | Một object cùng mọi object có thể đi tới qua reference, bao gồm shared reference và vòng tham chiếu. |
| **ObjectReader / ObjectWriter** | Bộ đọc / ghi Jackson đã cấu hình | Object bất biến, có thể tái sử dụng cho một type hoặc policy cụ thể mà không mutate mapper dùng chung. |
| **Open/Closed Principle (OCP)** | Nguyên lý mở/đóng | Thiết kế mở cho extension nhưng hạn chế sửa phần ổn định đã hoạt động. |
| **Optimistic read** | Đọc lạc quan | Đọc không giữ read lock trước, sau đó validate để biết có writer chen vào hay không. |
| **Parallelism** | Tính song song | Nhiều task thực sự chạy cùng lúc, thường nhờ nhiều CPU core. |
| **Parent POM** | POM cha | POM được module con kế thừa properties, plugin management và dependency management. |
| **PermGen** | Vùng vĩnh viễn (cũ) | Vùng lưu metadata class trước Java 8, đã bị Metaspace thay thế. |
| **Phaser** | Hàng rào nhiều giai đoạn | Đồng bộ các party qua nhiều phase và cho phép đăng ký/rời nhóm động. |
| **Pointer bump** | Dịch con trỏ | Cách cấp phát siêu nhanh: chỉ dời con trỏ tới ô trống kế tiếp (như `++`). |
| **Polymorphism** | Đa hình | Một abstraction hoặc lời gọi có nhiều implementation/hình thái tùy kiểu và ngữ cảnh. |
| **Promote / Promotion** | Thăng cấp | Chuyển object đủ "già" từ Young Gen sang Old Gen. |
| **RCE (Remote Code Execution)** | Thực thi mã từ xa | Khả năng attacker khiến hệ thống chạy code/lệnh do họ kiểm soát qua một lỗ hổng từ xa. |
| **ReadWriteLock** | Khóa đọc–ghi | Cho nhiều reader cùng vào nhưng writer cần quyền độc quyền. |
| **Red-black tree** | Cây đỏ-đen | Cây tìm kiếm tự cân bằng dùng trong TreeMap và bucket HashMap bị treeify. |
| **ReentrantLock** | Khóa tái nhập linh hoạt | Lock tường minh hỗ trợ timeout, interruption, fairness và nhiều `Condition`; phải unlock trong `finally`. |
| **Reference** | Tham chiếu | "Sợi dây" trỏ từ chỗ này tới một object; còn dây thì object còn sống. |
| **Reject-list** | Danh sách từ chối | Chặn các class/giá trị đã biết là xấu; thường yếu hơn allowlist vì trường hợp nguy hiểm mới có thể chưa được liệt kê. |
| **Relocation** | Dời chỗ object | Việc GC di chuyển object sang vị trí mới (ZGC làm việc này song song với ứng dụng). |
| **Role interface** | Interface theo vai trò | Interface nhỏ mô tả đúng nhóm năng lực mà một loại client cần sử dụng. |
| **Root cause** | Nguyên nhân gốc | Exception hoặc sự kiện ban đầu gây ra chuỗi lỗi được wrap/chuyển tiếp qua nhiều layer. |
| **Semaphore** | Bộ đếm giấy phép | Giới hạn số thread được đồng thời sử dụng một tài nguyên; không tự giới hạn tốc độ theo thời gian. |
| **Set** | Tập hợp không trùng | Collection không cho duplicate; implementation quyết định hash, thứ tự chèn hoặc sorting. |
| **Sift-down** | Đẩy phần tử xuống | Bước sửa heap sau khi lấy root, đổi chỗ phần tử với child phù hợp cho tới khi đúng heap property. |
| **Sift-up** | Đẩy phần tử lên | Bước sửa heap sau khi chèn, đưa phần tử lên qua parent cho tới khi đúng heap property. |
| **Single Responsibility Principle (SRP)** | Nguyên lý đơn trách nhiệm | Một module nên có một nguồn hoặc actor tạo ra lý do thay đổi. |
| **Singleton overuse** | Lạm dụng singleton | Dùng global instance quá mức, đặc biệt với mutable state và dependency ẩn. |
| **Snapshot Pattern** | Mẫu ảnh chụp | Lưu state tại một version để giảm số event cần replay; event log vẫn là nguồn sự thật. |
| **Soft reference** | Tham chiếu mềm | GC chỉ dọn khi sắp hết bộ nhớ. Hợp cho cache. |
| **Spliterator** | Bộ lặp có thể tách | Iterator hỗ trợ chia dữ liệu thành các đoạn để stream xử lý song song. |
| **Stack trace** | Dấu vết ngăn xếp | Danh sách các lời gọi method tại thời điểm lỗi, dùng để lần ngược nơi exception phát sinh và truyền qua. |
| **StampedLock** | Khóa dùng stamp | Lock không tái nhập hỗ trợ read/write và optimistic read; phải validate hoặc mở khóa bằng đúng stamp. |
| **Starvation** | Bỏ đói | Một thread liên tục không được cấp CPU/lock/tài nguyên dù hệ thống vẫn có tiến triển. |
| **Stop-the-world (STW)** | Tạm dừng toàn bộ | GC bắt mọi thread ứng dụng đứng im để dọn an toàn → ứng dụng "khựng" trong lúc đó. |
| **Streaming API** | API xử lý tuần tự | Đọc/ghi từng token hoặc phần tử mà không cần giữ toàn bộ document trong bộ nhớ. |
| **Strong reference** | Tham chiếu mạnh | Tham chiếu mặc định; còn nó thì GC không bao giờ dọn object. |
| **Structural Pattern** | Mẫu cấu trúc | Nhóm pattern tổ chức và kết nối class/object thành cấu trúc lớn hơn. |
| **Structured concurrency** | Đồng thời có cấu trúc | Tổ chức task con trong scope của task cha để quản lý chờ, hủy và lỗi theo một vòng đời rõ ràng. |
| **Survivor (S0/S1)** | Khu sống sót | Hai vùng nhỏ trong Young Gen, luân phiên chứa object sống sót sau mỗi Minor GC. |
| **Synchronization** | Đồng bộ hóa | Cơ chế khóa để nhiều thread truy cập an toàn; tốn thời gian chờ. |
| **Task DAG** | Đồ thị tác vụ không chu trình | Mô tả dependency và thứ tự giữa các task build mà không tạo vòng chờ. |
| **Tenuring threshold** | Ngưỡng lên lão | Số tuổi tối thiểu (mặc định 15) để object được thăng cấp sang Old Gen. |
| **Thread confinement** | Giới hạn dữ liệu trong một thread | Bảo đảm object không được chia sẻ sang thread khác nên không cần đồng bộ truy cập. |
| **Thread lifecycle** | Vòng đời thread | Tập trạng thái NEW, RUNNABLE, BLOCKED, WAITING, TIMED_WAITING và TERMINATED cùng các chuyển đổi. |
| **ThreadLocalMap** | Map riêng trong Thread | Cấu trúc nội bộ giữ weak key là ThreadLocal và strong value cho từng thread. |
| **Throughput** | Thông lượng | Tỷ lệ thời gian CPU dành cho công việc thật (thay vì cho GC). |
| **TLAB (Thread Local Allocation Buffer)** | Bộ đệm cấp phát riêng luồng | Mỗi thread có một "khay" riêng trong Eden để cấp phát object không phải tranh khóa. |
| **Token bucket** | Xô token giới hạn tốc độ | Request phải lấy token; token được bù theo thời gian nên cho phép burst trong giới hạn. |
| **Trust boundary** | Ranh giới tin cậy | Điểm dữ liệu đi từ nguồn có mức tin cậy khác vào hệ thống, nơi cần xác thực, giới hạn và validation. |
| **Type metadata** | Thông tin nhận diện kiểu | Dữ liệu giúp binder chọn subtype cụ thể; nếu nhận tên class quá rộng từ input có thể tạo rủi ro. |
| **Unchecked exception** | Ngoại lệ không bị compiler bắt buộc xử lý | `RuntimeException` mà caller không buộc phải `catch`/khai báo; API vẫn nên document failure quan trọng. |
| **Unknown-field policy** | Chính sách xử lý field lạ | Quyết định reject hay bỏ qua property JSON chưa biết theo contract và trust boundary cụ thể. |
| **Update policy** | Chính sách kiểm tra cập nhật | Quy định repository client kiểm tra metadata/artifact mới thường xuyên đến mức nào. |
| **Version Catalog** | Danh mục phiên bản Gradle | Gom alias và version dependency type-safe; không tự ép version cuối cùng khi resolve xung đột. |
| **Visibility** | Khả năng nhìn thấy thay đổi | Bảo đảm một thread đọc được giá trị mới do thread khác ghi. |
| **Weak Generational Hypothesis** | Giả thuyết phân thế hệ | Quan sát: hầu hết object "chết trẻ", chỉ số ít sống lâu. |
| **WeakHashMap** | Map giữ key yếu | Map dùng weak key để entry có thể tự biến mất khi key không còn strong reference. |
| **Weakly consistent iterator** | Iterator nhất quán yếu | Iterator concurrent không fail-fast và có thể thấy một phần thay đổi trong lúc duyệt. |
| **Weak reference** | Tham chiếu yếu | Không ngăn GC thu hồi object; object có thể bị dọn khi GC chạy, không được đảm bảo thời điểm cụ thể. Dùng cho `WeakHashMap`. |
| **Work-stealing** | Trộm việc | Worker rảnh lấy task từ deque của worker khác để cân bằng tải trong ForkJoinPool. |
| **Write-only property** | Thuộc tính chỉ nhận khi đọc input | Jackson có thể nhận field từ JSON nhưng không ghi nó ra output; không có nghĩa dữ liệu được che khỏi log/debugger. |
| **Young Generation** | Khu "trẻ" | Vùng heap chứa object mới sinh (gồm Eden + 2 Survivor). |
