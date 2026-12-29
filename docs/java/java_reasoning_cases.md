---
title: "Java — tình huống suy luận và ra quyết định"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDK 21 (đối chiếu Java 11) trong container; số liệu trong đề là giả định để luyện suy luận, các cơ chế dẫn chiếu bài đã có số đo lab J0–J14"
source_count: 0
---

# Java: tình huống suy luận và ra quyết định

> Thuật ngữ: [Glossary](glossary.md) · Đọc sau khi xong mốc 13 của [roadmap](roadmap.md#1-uong-hoc).

**Bài này dành cho ai:** người đã đọc các bài nền của topic, muốn luyện bước khó nhất: từ một triệu chứng, dựng nhiều giả thuyết cạnh tranh, chọn phép đo để phân biệt chúng, rồi ra quyết định có điều kiện.

**Cách dùng:** với mỗi tình huống, **tự viết** ra giấy trước khi mở phần đối chiếu: (1) ít nhất ba giả thuyết; (2) với mỗi giả thuyết, một phép đo cho kết quả **khác nhau** giữa các giả thuyết; (3) quyết định, rủi ro, tiêu chí dừng; (4) điều kiện khiến bạn đổi quyết định. Khung đầy đủ ở [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu).

Số liệu trong đề là giả định; cơ chế trỏ về các mục đã có số đo lab.

## Tình huống A: dời xuống pod nhỏ hơn, p99 tăng vọt

**Bối cảnh.** Một dịch vụ Spring Boot trên Java 21 chạy ổn định trên pod 4 CPU / 8 GB với `-Xmx4g`, p99 80 ms. Để giảm chi phí, nhóm hạ cấu hình xuống `limits.cpu: 1`, `limits.memory: 2Gi`, đồng thời **bỏ** `-Xmx` "để JVM tự tính". Sau một tuần:

- p99 lên 900 ms, có những đợt 2–3 giây, ngẫu nhiên trong ngày.
- CPU trung bình 60%, nhưng metric throttling của container thường xuyên khác 0.
- Có một API mới gọi ba dịch vụ khác bằng `CompletableFuture.supplyAsync(...)` không truyền executor.
- Số thread của tiến trình dao động mạnh, có lúc vài trăm.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu A: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. JVM tự chọn **Serial GC** vì 1 CPU không đạt server-class ([GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao)) | Pause dài (young pause theo lượng dữ liệu sống ở young, full pause theo dữ liệu sống của cả heap); p99 xấu theo nhịp GC | `-XX:+PrintFlagsFinal` hoặc `jcmd <pid> VM.flags` thấy `UseSerialGC`; GC log có `Pause Young (Allocation Failure)` dài |
    | H2. Heap mặc định chỉ **512 MB** (25% của 2 GiB) trong khi trước đây 4 GB ([Runtime Data Areas §3.1](jvm/runtime_data_areas.md#31-kich-thuoc-heap-mac-inh-trong-container)) | GC dày, có thể Full GC; heap sau GC sát trần | GC log: tần suất GC, heap trước → sau, `Pause Full` |
    | H3. `supplyAsync` không executor trên 1 CPU **tạo một thread mỗi tác vụ** ([Concurrency §4](core/concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo)) | Số thread tăng theo request đang chờ; bộ nhớ ngoài heap tăng; tranh CPU | Thread dump: nhiều thread `Thread-N`; số thread so với số request đồng thời |
    | H4. **CPU throttling**: thread biên dịch JIT, GC và ứng dụng cùng tranh 1 CPU ([JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap)) | Độ trễ tăng mạnh khi có việc nền (warmup, GC) dù CPU trung bình không cao | Metric `nr_throttled`/`throttled_time` của cgroup tăng cùng lúc với các đợt p99 xấu |

    Phép đo đầu tiên nên là **GC log cùng mốc thời gian với các đợt p99 xấu**: pause dài trùng mốc nghiêng về H1/H2; không trùng thì xem throttling (H4) và số thread (H3).

??? note "Đối chiếu A: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** đặt lại cấu hình JVM có chủ đích thay vì để mặc định: chọn GC rõ ràng, đặt `-XX:MaxRAMPercentage` theo lượng bộ nhớ ngoài heap đo bằng Native Memory Tracking ([Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh)). Truyền executor có giới hạn cho `supplyAsync` (hoặc virtual thread) để khử H3.
    - **Phương án thay thế:** giữ 2 CPU (đạt server-class, G1 tự chọn, thread biên dịch không tranh hết CPU của ứng dụng) với ít pod hơn. Thường rẻ hơn là chịu p99 xấu.
    - **Rủi ro:** G1 trên 1 CPU vẫn tranh CPU với ứng dụng; tăng heap mà không đo bộ nhớ ngoài heap có thể dẫn tới OOMKilled.
    - **Tiêu chí dừng:** một nhóm giả thuyết giải thích được **cả** thời điểm bắt đầu (đổi cấu hình pod) **và** tính ngẫu nhiên trong ngày. H1/H2 giải thích nhịp theo GC; H4 giải thích các đợt trùng với việc nền; H3 giải thích theo tải của API mới.
    - **Điều kiện đổi quyết định:** nếu GC log sạch (pause ngắn, không Full GC) và throttling thấp, chuyển trọng tâm sang các phụ thuộc bên ngoài (pool kết nối, dịch vụ được gọi).

## Tình huống B: bật virtual thread, throughput không tăng

**Bối cảnh.** Dịch vụ đặt hàng (Spring Boot 3.2, Java 21, HikariCP `maximumPoolSize=20`, `connectionTimeout=30000`) bật `spring.threads.virtual.enabled=true` với kỳ vọng tăng throughput. Kết quả trong tải thử:

- Throughput gần như không đổi.
- Lỗi `Connection is not available, request timed out after 30000ms` xuất hiện, trước đây không có.
- p99 tăng từ 300 ms lên 4 giây.
- Một thư viện ký số nội bộ cũ được gọi trong mỗi request; nó dùng `synchronized` quanh một lời gọi HTTP tới dịch vụ ký.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu B: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. **Pool kết nối là giới hạn mới**: hàng trăm virtual thread cùng xin 20 kết nối ([JDBC §6.2](data/jdbc.md#62-virtual-thread-pool-ket-noi-thanh-gioi-han-that)) | Thời gian chờ mượn kết nối tăng vọt; database không bận hơn | Metric HikariCP: số thread đang chờ, thời gian chờ; số truy vấn đồng thời ở database |
    | H2. **Pinning**: `synchronized` quanh HTTP ghim carrier trên JDK 21 ([Virtual threads §4.1](modern/virtual_threads.md#41-pinning-tren-jdk-21)) | Số carrier (bằng số CPU) bị chiếm hết bởi lời gọi ký; mọi virtual thread khác đứng | `-Djdk.tracePinnedThreads=short` hoặc JFR `jdk.VirtualThreadPinned` trỏ vào thư viện ký |
    | H3. **Database đã bão hòa** từ trước, virtual thread chỉ làm hàng đợi dài hơn | Wait của database tăng (lock, IO); thời gian thực thi truy vấn tăng | Thời gian thực thi phía database so với trước khi bật |
    | H4. Việc chính là **tính toán**, không phải chờ ([Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier)) | CPU gần 100% | Profile CPU bằng JFR |

    Phép đo đầu tiên: **JFR một phút dưới tải** có cả `jdk.VirtualThreadPinned` (H2) lẫn mẫu CPU (H4), cộng metric chờ kết nối của HikariCP (H1). Ba nguồn này tách được ba giả thuyết trong một lần đo.

??? note "Đối chiếu B: quyết định, rủi ro, điều kiện đổi"

    - **Nếu H2:** đổi `synchronized` quanh I/O trong thư viện ký sang `ReentrantLock`, hoặc nâng thư viện. Lab J5: 200 tác vụ chặn trong `synchronized` trên 2 carrier mất 10 giây, với `ReentrantLock` mất 100 ms.
    - **Nếu H1:** **không** tăng pool lên hàng trăm. Giữ pool theo khả năng database, đặt `connectionTimeout` theo SLA để từ chối nhanh (lab J11: timeout 500 ms từ chối 76 trên 100 thay vì để tất cả chờ), và giới hạn đồng thời ở tầng ứng dụng bằng `Semaphore`.
    - **Rủi ro:** tăng pool chuyển hàng đợi sang database (H3) và làm mọi truy vấn chậm hơn.
    - **Điều kiện đổi quyết định:** nếu không có pinning, chờ kết nối thấp và CPU cao (H4), virtual thread không phải công cụ đúng cho dịch vụ này; cân nhắc tắt lại.

## Tình huống C: job nạp dữ liệu qua JPA chạy 3 giờ

**Bối cảnh.** Job đêm nạp 500.000 giao dịch từ file vào SQL Server bằng Spring Data JPA: đọc file, với mỗi dòng gọi `customerRepository.findByCode(code)` để lấy khách hàng, tạo entity `Transaction`, rồi `saveAll` theo lô 1.000. Entity dùng `@GeneratedValue(strategy = IDENTITY)`; `hibernate.jdbc.batch_size=50` đã đặt. Job chạy 3 giờ, heap tăng dần rồi GC chạy liên tục ở cuối job. Cột `Customer.code` là `VARCHAR(20)` có index, collation `SQL_Latin1_General_CP1_CI_AS`.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu C: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. **IDENTITY tắt chèn theo lô** dù đã đặt `batch_size` ([JPA §6](data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching)) | 500.000 câu INSERT riêng lẻ | Hibernate statistics: số câu lệnh chuẩn bị bằng số dòng (lab J12: 2.000 câu cho 2.000 entity) |
    | H2. **Truy vấn từng dòng** `findByCode`: 500.000 lượt đi về; tham số `nvarchar` làm mất seek trên cột `VARCHAR` ([JPA §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi)) | Một nửa thời gian là SELECT; mỗi SELECT quét index | Plan cache: khai báo `(@P0 nvarchar(4000))`, logical reads mỗi lần cao; đếm số SELECT |
    | H3. **Persistence context phình**: session giữ mọi entity đã lưu, dirty checking chậm dần ([JPA §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session)) | Thời gian mỗi lô tăng dần; heap sau GC tăng đều | Đo thời gian từng lô; heap sau GC theo thời gian |
    | H4. **Object sống vừa đủ lâu** (entity giữ trong session, buffer) làm GC bận ([GC §4](jvm/gc.md#4-so-o-mot-tai-bon-collector)) | Young GC bỏ được ít; nhiều Full GC | GC log: tỉ lệ heap trước → sau của young GC |

    Thường nhiều giả thuyết cùng đúng. Đo **Hibernate statistics cho một lô** trước (số câu SELECT, INSERT, thời gian flush), rồi GC log.

??? note "Đối chiếu C: quyết định, rủi ro, điều kiện đổi"

    - **H3:** `flush()` rồi `clear()` sau mỗi lô, hoặc dùng `StatelessSession`. Đây cũng là cách chữa H4 nếu nguồn object sống vừa là session.
    - **H1:** chuyển sang SEQUENCE với `allocationSize` (lab J12: 41 câu thay vì 2.000, nhanh khoảng 10 lần), hoặc bỏ ORM cho job này và dùng JDBC batch trong transaction (lab J11: 10.000 dòng trong khoảng 60 ms so với khoảng 7 s autocommit).
    - **H2:** nạp trước bảng ánh xạ `code → id` một lần vào bộ nhớ (nếu vừa) hoặc truy vấn theo lô; sửa kiểu tham số (`sendStringParametersAsUnicode=false` kèm `@Nationalized` cho mọi cột `NVARCHAR`).
    - **Rủi ro:** đổi chiến lược id là thay đổi schema (sequence, migration dữ liệu); tắt unicode mà sót một cột `NVARCHAR` thì mất ký tự tiếng Việt không báo lỗi (lab J12). Đổi từng thứ một và đo lại sau mỗi bước.
    - **Điều kiện đổi quyết định:** nếu số câu lệnh đã thấp (batch chạy được) mà vẫn chậm, chuyển trọng tâm sang database (lock, log, index trên bảng đích).

## Tự đánh giá

| Tiêu chí | Đạt khi |
|---|---|
| Giả thuyết | Ít nhất ba, mỗi cái dẫn tới một **dự đoán khác nhau** đo được |
| Phép đo | Chọn phép đo phân biệt được giả thuyết, không phải phép đo chỉ xác nhận một cái |
| Quyết định | Có rủi ro, tiêu chí dừng, và điều kiện khiến bạn đổi hướng |
| Dẫn chứng | Mỗi lập luận trỏ về một cơ chế trong bộ bài, kèm số đo lab nếu có |

Mức độ, theo [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu): **chưa chứng minh → làm được với gợi ý → tự làm trên ví dụ đã học → tự làm trên tình huống mới và biết sửa khi bị bác bỏ**.
