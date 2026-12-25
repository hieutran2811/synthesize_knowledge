---
title: "Glossary – Bảng thuật ngữ Java"
topic: java
level: mixed
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "Thuật ngữ của các bài Java đã viết lại (JDK 21, đối chiếu Java 11); bảng cuối giữ nguyên thuật ngữ cũ của các bài chưa viết lại, chưa rà soát"
source_count: 0
---

# Glossary – Bảng thuật ngữ Java

> Đọc cùng: [Tổng quan](java_knowledge.md) · [Roadmap](roadmap.md).

Các bảng theo chữ cái chứa thuật ngữ **đã rà soát** cùng các bài đã viết lại: mỗi dòng có nghĩa, chỗ dễ nhầm (thường kèm số đo lab) và link tới đúng mục giải thích. Thuật ngữ của các bài chưa viết lại nằm ở [bảng cuối](#thuat-ngu-tu-cac-bai-chua-viet-lai-chua-ra-soat), giữ nguyên từ bản cũ và **chưa được rà soát** theo chuẩn hiện tại.

## A

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **ABA problem** | Giá trị đổi A→B→A khiến CAS tưởng chưa có gì thay đổi | Vô hại với bộ đếm; nguy hiểm với cấu trúc liên kết tái dùng node | [Concurrency nâng cao §2](core/concurrency_advanced.md#2-compare-and-swap) |
| **Allocation (cấp phát)** | Lấy chỗ trên heap cho object mới | JIT có thể bỏ hẳn cấp phát nhờ escape analysis (lab J4: 0 byte) | [JIT §3.2](jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat) |
| **Allocation stall (ZGC)** | Thread ứng dụng phải chờ vì ZGC chưa giải phóng kịp chỗ để cấp phát | Không phải pause nhưng request vẫn đứng: lab J3 kịch bản B, khoảng 4,8 s trong 10 s | [GC §4](jvm/gc.md#4-so-o-mot-tai-bon-collector) |
| **ArrayDeque** | Hàng đợi hai đầu bằng mảng vòng | Lựa chọn mặc định cho stack và queue một thread, thay `Stack`/`LinkedList` | [Collections internals §4](core/collections_internals.md#4-arraydeque-hang-oi-hai-au-bang-mang-vong) |
| **ArrayList** | Danh sách trên mảng, tăng 1,5 lần khi đầy | `new ArrayList<>()` có dung lượng 0, lần `add` đầu cấp 10 | [Collections internals §2.1](core/collections_internals.md#21-arraylist-tang-15-lan) |
| **AtomicLong / AtomicInteger** | Biến có thao tác đọc-sửa-ghi nguyên tử | `incrementAndGet` là lệnh cộng nguyên tử của CPU (một lệnh trên x86); chậm khoảng 3 lần so với `LongAdder` khi nhiều thread cùng cộng vì tranh dòng cache (lab J9) | [Concurrency nâng cao §3](core/concurrency_advanced.md#3-longadder-chia-nho-e-het-tranh-chap) |

## B

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Batch (JDBC)** | Gửi nhiều câu lệnh trong một lượt bằng `addBatch`/`executeBatch` | 10.000 dòng: khoảng 60 ms so với khoảng 7 s autocommit (lab J11) | [JDBC §5](data/jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o) |
| **Batch fetch** | Hibernate nạp quan hệ LAZY theo nhóm id | `default_batch_fetch_size=25`: 101 câu SQL thành 5 (lab J12) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **Bootstrap / platform / app class loader** | Ba loader dựng sẵn từ JDK 9 | `String.class.getClassLoader()` là `null` (bootstrap) | [ClassLoader §3](jvm/classloader.md#3-ba-loader-co-san-va-mo-hinh-uy-quyen-cho-cha) |
| **Bucket (HashMap)** | Ô của mảng `table`, chứa các node cùng vị trí băm | Thành cây khi vượt 8 node và bảng có ít nhất 64 ô | [Collections internals §1.3](core/collections_internals.md#13-bucket-thanh-cay) |
| **Bytecode** | Lệnh cho máy ảo dùng stack, nội dung của file `.class` | Không phụ thuộc CPU; tốc độ đến từ JIT | [Runtime Data Areas §5](jvm/runtime_data_areas.md#5-bytecode-thu-jvm-thuc-su-chay) |

## C

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **C1 / C2** | Hai trình biên dịch JIT của HotSpot: C1 nhanh, C2 tối ưu mạnh | Đường thường gặp: thông dịch → C1 cấp 3 → C2 cấp 4 | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Carrier thread** | Platform thread chạy các virtual thread | Mặc định số carrier = số CPU, tối đa 256 | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **CAS (compare-and-swap)** | Lệnh CPU: đặt giá trị mới chỉ khi giá trị hiện tại bằng giá trị kỳ vọng | Thất bại thì thử lại; tranh chấp cao thì tốn CPU | [Concurrency nâng cao §2](core/concurrency_advanced.md#2-compare-and-swap) |
| **CDS (Class Data Sharing)** | Archive dựng sẵn các class JDK, ánh xạ thẳng vào bộ nhớ | `java -version` nạp 394 class, đều từ CDS (lab J7) | [ClassLoader §1](jvm/classloader.md#1-classloader-lam-gi) |
| **Checked exception** | Exception compiler buộc khai báo hoặc bắt | Mọi lớp con của `Throwable` trừ `RuntimeException`, `Error` | [Exceptions §3](core/exceptions.md#3-checked-hay-unchecked) |
| **Code cache** | Vùng ngoài heap chứa mã máy JIT đã biên dịch | Mặc định dành sẵn 240 MB; đầy thì JIT ngừng biên dịch | [JIT §4](jvm/jit_compiler.md#4-deoptimization-khi-cuoc-sai) |
| **Common pool (ForkJoinPool.commonPool)** | Pool dùng chung của `parallelStream` (cùng thread gọi) và của `supplyAsync` khi pool có hơn 1 thread | Số thread = số CPU − 1, tối thiểu 1 (lab J8, J14) | [Concurrency §4](core/concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo) |
| **CompletableFuture** | Kết quả bất đồng bộ ghép được (`thenCombine`, `allOf`) | Không truyền executor: chạy trên common pool từ 3 CPU, tạo một thread mỗi tác vụ trên 1–2 CPU (lab J14) | [Concurrency §4](core/concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo) |
| **Compressed oops** | Tham chiếu 32-bit trên JVM 64-bit khi heap dưới 32 GB | Bật mặc định; một tham chiếu tốn 4 byte | [Runtime Data Areas §5.2](jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte) |
| **ConcurrentHashMap** | Map an toàn với thread | Mỗi lời gọi nguyên tử, chuỗi `get` rồi `put` thì không (lab J9) | [Concurrency §5](core/concurrency.md#5-bao-ve-du-lieu-dung-chung) |
| **ConcurrentModificationException** | Iterator phát hiện collection bị sửa trong lúc duyệt | Chỉ "best-effort": xóa phần tử áp chót không ném lỗi mà bỏ sót phần tử cuối (lab J10) | [Collections internals §3](core/collections_internals.md#3-iterator-fail-fast-bao-ve-tot-nhat-co-the) |
| **Connection pool** | Tập kết nối database mở sẵn để mượn và trả | Với virtual thread, pool là giới hạn đồng thời thật (lab J11) | [JDBC §6](data/jdbc.md#6-connection-pool-hikaricp) |

## D

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Data race** | Hai thread truy cập cùng biến, ít nhất một ghi, không có happens-before | Kết quả có thể cũ, lạ, hoặc không bao giờ thấy giá trị mới | [JMM §2](jvm/java_memory_model.md#2-happens-before-inh-nghia-va-cac-quy-tac) |
| **Deadlock** | Các thread giữ khóa và chờ khóa của nhau, không ai thoát được | `ThreadMXBean.findDeadlockedThreads` tìm ra (lab J9); thread dump in "Found one Java-level deadlock" | [Concurrency §8](core/concurrency.md#8-deadlock-livelock-starvation) |
| **Deoptimization** | Bỏ mã JIT khi giả định của nó sai, quay về thông dịch | `made not entrant` trong `PrintCompilation` | [JIT §4](jvm/jit_compiler.md#4-deoptimization-khi-cuoc-sai) |
| **Dirty checking** | Hibernate tự phát hiện field entity bị sửa và sinh UPDATE lúc flush | Tốn chi phí so sánh theo số entity trong session | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |

## E

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Escape analysis** | C2 chứng minh object không thoát khỏi method và bỏ việc cấp phát | Tắt bằng `-XX:-DoEscapeAnalysis`: 24 byte mỗi lời gọi (lab J4) | [JIT §3.2](jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat) |

## F

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Fail-fast iterator** | Iterator ném ConcurrentModificationException khi phát hiện sửa đổi | Không phải cơ chế an toàn đa luồng | [Collections internals §3](core/collections_internals.md#3-iterator-fail-fast-bao-ve-tot-nhat-co-the) |
| **Final field** | Field `final` được bảo đảm thấy đã gán khi constructor không làm lộ `this` | Bảo đảm chỉ cho chính field, không cho nội dung object nó trỏ tới | [JMM §6](jvm/java_memory_model.md#6-field-final) |
| **Flush (Hibernate)** | Gửi thay đổi của persistence context thành SQL | `persist` chưa chắc đã có `INSERT` | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |
| **ForkJoinPool** | Pool cho việc tính toán chia đôi, có work stealing | Không dành cho việc chặn I/O | [Concurrency nâng cao §4](core/concurrency_advanced.md#4-forkjoin-va-work-stealing) |
| **Full GC** | Lần dọn dừng toàn bộ cả heap | Xuất hiện khi Old đầy nhanh, ví dụ object sống vừa đủ lâu bị đẩy lên Old (lab J3 kịch bản B) | [GC §6](jvm/gc.md#6-oc-gc-log) |

## G

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **G1 (Garbage-First)** | GC mặc định trên máy server-class, chia heap thành region | Mục tiêu pause mặc định 200 ms | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |
| **GC log** | Log của mọi lần GC (`-Xlog:gc*`): loại, heap trước/sau, thời gian dừng | Heap sau GC tăng dần là dấu hiệu rò hoặc dữ liệu sống tăng | [GC §6](jvm/gc.md#6-oc-gc-log) |
| **GC roots** | Điểm xuất phát để xác định object còn sống: stack, field static, JNI | Object không tới được từ gốc là rác | [GC §1](jvm/gc.md#1-gc-lam-gi-va-cai-gia-la-gi) |
| **Generational hypothesis** | Phần lớn object chết trẻ | Lý do chia heap thành young và old | [GC §2.1](jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai) |

## H

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Happens-before** | Quan hệ bảo đảm mọi thứ A ghi được B nhìn thấy | Chỉ được tạo bởi các quy tắc của JLS §17.4.5 | [JMM §2](jvm/java_memory_model.md#2-happens-before-inh-nghia-va-cac-quy-tac) |
| **Heap dump** | Ảnh chụp toàn bộ object trên heap | Phân tích bằng Eclipse MAT, dominator tree | [GC §8](jvm/gc.md#8-ro-bo-nho-trong-java) |
| **Heap** | Vùng nhớ dùng chung chứa mọi object và mảng | Mặc định tối đa 25% giới hạn container (lab J0) | [Runtime Data Areas §3](jvm/runtime_data_areas.md#3-heap-noi-moi-object-song) |
| **HikariCP** | Pool kết nối JDBC mặc định của Spring Boot | Pool nhỏ thường nhanh hơn pool lớn | [JDBC §6](data/jdbc.md#6-connection-pool-hikaricp) |
| **Humongous object (G1)** | Object từ nửa region trở lên, cấp phát vào region riêng | Region 1 MB thì mảng 600 KB đã là humongous | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |

## I

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **IDENTITY (id generator)** | Database sinh id khi INSERT | Hibernate tắt chèn theo lô (lab J12: 2.000 câu) | [JPA/Hibernate §6](data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching) |
| **Inlining** | Chép thân method được gọi vào chỗ gọi | Method dưới 35 byte luôn inline; method nóng tới 325 byte | [JIT §3.1](jvm/jit_compiler.md#31-inlining-chep-than-method-vao-cho-goi) |
| **Interrupt** | Yêu cầu một thread dừng: đặt cờ và đánh thức method chặn | Bắt `InterruptedException` mà bỏ qua là mất yêu cầu dừng | [Concurrency §2.1](core/concurrency.md#21-vong-oi-cua-thread) |

## J

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **JFR (Java Flight Recorder)** | Bộ ghi sự kiện có sẵn trong JDK: CPU, cấp phát, GC, khóa | Cấu hình mặc định tốn vài phần trăm (lab J13) | [Performance tuning §2](core/performance_tuning.md#2-jfr-hop-en-co-san-trong-jdk) |
| **JIT (just-in-time compiler)** | Biên dịch method nóng sang mã máy lúc chạy | Lý do của warmup | [JIT §1](jvm/jit_compiler.md#1-vi-sao-can-jit) |
| **JMH** | Thư viện micro-benchmark của OpenJDK | Đo bằng `nanoTime` tự viết thường sai vì JIT | [Performance tuning §4](core/performance_tuning.md#4-micro-benchmark-dung-jmh-hoac-ung-tin-con-so) |
| **JMM (Java Memory Model)** | Hợp đồng về việc thread nào thấy lần ghi nào | Không đổi từ Java 5 | [JMM §1](jvm/java_memory_model.md#1-van-e-mot-thread-ghi-thread-khac-co-thay-khong) |
| **Join fetch** | Nạp quan hệ cùng truy vấn bằng JOIN trong JPQL | 101 câu SQL thành 1 (lab J12) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **JVM stack / stack frame** | Stack riêng của mỗi thread, một frame cho mỗi lời gọi method | Mặc định 1 MB mỗi thread (lab J0) | [Runtime Data Areas §2](jvm/runtime_data_areas.md#2-stack-moi-loi-goi-method-la-mot-frame) |

## L

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Lazy loading** | Hoãn nạp quan hệ tới lúc dùng, qua proxy | Gây N+1 và `LazyInitializationException` khi dùng không chủ đích | [JPA/Hibernate §4.1](data/jpa_hibernate.md#41-lazyinitializationexception-va-bay-proxy) |
| **Load factor** | Ngưỡng tỉ lệ đầy để HashMap resize, mặc định 0,75 | `new HashMap<>(200)` vẫn resize trước 200 phần tử | [Collections internals §1.2](core/collections_internals.md#12-khi-nao-resize) |
| **LongAdder** | Bộ đếm chia thành nhiều ô để giảm tranh chấp | `sum()` không phải ảnh chụp nguyên tử | [Concurrency nâng cao §3](core/concurrency_advanced.md#3-longadder-chia-nho-e-het-tranh-chap) |
| **Lost update / race condition** | Hai thread đọc rồi ghi đè lên nhau | `int++` 4 thread mất 7.000–13.000 lần (lab J2) | [Concurrency §5](core/concurrency.md#5-bao-ve-du-lieu-dung-chung) |

## M

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **MaxRAMPercentage** | Phần trăm giới hạn bộ nhớ dùng làm heap tối đa, mặc định 25 | Không có tác dụng khi đã đặt `-Xmx` | [Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh) |
| **Metaspace** | Vùng nhớ native chứa thông tin class (thay PermGen từ JDK 8) | Mặc định không có trần | [Runtime Data Areas §4](jvm/runtime_data_areas.md#4-method-area-metaspace-va-constant-pool) |

## N

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **@Nationalized** | Annotation Hibernate đánh dấu cột NVARCHAR, gán bằng `setNString` | Cần khi `sendStringParametersAsUnicode=false` (lab J12) | [JPA/Hibernate §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) |
| **N+1 query** | Một truy vấn chính rồi một truy vấn cho mỗi dòng kết quả | Phát hiện bằng Hibernate statistics (lab J12: 101 câu) | [JPA/Hibernate §4](data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| **Native Memory Tracking** | Theo dõi bộ nhớ ngoài heap của JVM (`-XX:NativeMemoryTracking`) | Dùng trước khi chọn `MaxRAMPercentage` | [Runtime Data Areas §3.2](jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh) |

## O

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **OmitStackTraceInFastThrow** | Tối ưu của HotSpot: ném exception dựng sẵn không stack trace khi chỗ ném đã nóng | Lab J6: 142.658 trên 200.000 NPE không có stack trace, lần đầu khoảng lần thứ 2.000–3.000 | [Runtime Data Areas §6](jvm/runtime_data_areas.md#6-oc-stack-trace) |
| **OSR (on-stack replacement)** | Thay mã đang chạy giữa vòng lặp bằng mã JIT | Dấu `%` trong `PrintCompilation` | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |

## P

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Parallel GC** | GC dừng toàn bộ, nhiều thread dọn, ưu tiên thông lượng | Mặc định của Java 8 | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **Parent delegation** | Loader hỏi loader cha trước khi tự tìm class | Ứng dụng không thể thay `java.lang.String` | [ClassLoader §3](jvm/classloader.md#3-ba-loader-co-san-va-mo-hinh-uy-quyen-cho-cha) |
| **Persistence context** | Bảng entity được quản lý trong một session Hibernate | Cache cấp 1 và dirty checking | [JPA/Hibernate §3](data/jpa_hibernate.md#3-persistence-context-hibernate-nho-gi-trong-mot-session) |
| **Pinning (virtual thread)** | Virtual thread không unmount được khi chặn, giữ luôn carrier | JDK 21: trong `synchronized` và code native (lab J5: 10 s so với 100 ms) | [Virtual threads §4.1](modern/virtual_threads.md#41-pinning-tren-jdk-21) |
| **Platform thread** | Thread Java gắn 1-1 với thread hệ điều hành | Stack mặc định 1 MB | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **PreparedStatement** | Câu lệnh có tham số, giá trị gửi riêng với SQL | Chống SQL injection và dùng lại plan | [JDBC §3](data/jdbc.md#3-preparedstatement-an-toan-va-co-plan-dung-lai) |
| **PriorityQueue** | Binary heap trong mảng | Duyệt for-each không theo thứ tự ưu tiên | [Collections internals §5](core/collections_internals.md#5-priorityqueue-binary-heap-trong-mang) |
| **Proxy (Hibernate)** | Class con sinh lúc chạy thay cho entity chưa nạp | Đọc field trực tiếp trên proxy ra `null` (lab J12) | [JPA/Hibernate §4.1](data/jpa_hibernate.md#41-lazyinitializationexception-va-bay-proxy) |

## R

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Region (G1)** | Đơn vị chia heap của G1, cùng kích thước | 1 MB với heap 512 MB–2 GB (lab J0) | [GC §6.1](jvm/gc.md#61-g1-hoat-ong-the-nao-o-muc-u-dung) |

## S

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Safe publication** | Công bố object sao cho thread khác thấy trạng thái đã khởi tạo | Năm cách: static init, volatile, final, khóa, collection an toàn | [JMM §5](jvm/java_memory_model.md#5-cong-bo-an-toan-mot-object) |
| **sendStringParametersAsUnicode** | Thuộc tính mssql-jdbc quyết định gửi chuỗi dạng nvarchar hay varchar | Mặc định `true`: mọi `String` thành `nvarchar(4000)` (lab J12) | [JPA/Hibernate §7](data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) |
| **SEQUENCE (id generator)** | Hibernate lấy trước một khối id từ sequence | Cho phép chèn theo lô: 41 câu thay vì 2.000 (lab J12) | [JPA/Hibernate §6](data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching) |
| **Serial GC** | GC dừng toàn bộ, một thread dọn | JVM tự chọn khi dưới 2 CPU hoặc dưới khoảng 1,8 GB (lab J0) | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **Server-class machine** | Máy có ít nhất 2 CPU và 2 GB − 256 MB bộ nhớ | Quyết định G1 hay Serial | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **Shenandoah** | GC pause thấp, dọn song song | Có trong bản Temurin 21 | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |
| **StackOverflowError** | Stack của thread đầy, thường do đệ quy không dừng | Tăng `-Xss` chỉ che lỗi | [Runtime Data Areas §2.1](jvm/runtime_data_areas.md#21-kich-thuoc-stack-va-stackoverflowerror) |
| **Suppressed exception** | Exception từ `close()` được gắn vào exception chính | Đọc bằng `getSuppressed()` | [Exceptions §5](core/exceptions.md#5-try-with-resources-va-suppressed-exception) |

## T

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **ThreadLocal** | Giá trị riêng cho mỗi thread | Rò và lẫn dữ liệu giữa request nếu không `remove()` trong pool | [Concurrency nâng cao §5](core/concurrency_advanced.md#5-threadlocal) |
| **ThreadPoolExecutor** | Pool thread có core, max, hàng đợi | Chỉ vượt core khi hàng đợi từ chối (lab J8) | [Concurrency §3](core/concurrency.md#3-threadpoolexecutor-pool-khong-chay-nhu-ten-goi) |
| **Tiered compilation** | Biên dịch theo nhiều cấp 0–4 | Ngưỡng cấp 3: 200 lần gọi, cấp 4: 5.000 | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Treeify** | Bucket HashMap chuyển từ danh sách sang cây đỏ đen | Khóa không `Comparable` thì cây tra chậm gần 900 lần (lab J1) | [Collections internals §1.3](core/collections_internals.md#13-bucket-thanh-cay) |
| **try-with-resources** | Tự đóng `AutoCloseable` theo thứ tự ngược khi khối kết thúc | Lỗi `close()` không che lỗi chính | [Exceptions §5](core/exceptions.md#5-try-with-resources-va-suppressed-exception) |

## U

Chưa có thuật ngữ đã rà soát cho chữ này; xem bảng cuối.

## V

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Virtual thread** | Thread nhẹ do JVM lập lịch trên vài carrier | Giúp việc chờ I/O, không giúp việc tính | [Virtual threads §2](modern/virtual_threads.md#2-co-che-mount-unmount-carrier) |
| **volatile** | Biến mà mọi lần đọc thấy lần ghi gần nhất | Không làm `++` nguyên tử | [JMM §3](jvm/java_memory_model.md#3-volatile-u-cho-co-khong-u-cho-em) |

## W

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Warmup** | Thời gian đầu chạy chậm khi method còn thông dịch hoặc ở C1 | Vòng đo đầu của lab J4 còn cấp phát 450 KB | [JIT §2](jvm/jit_compiler.md#2-nam-cap-o-va-uong-i-thuong-gap) |
| **Work stealing** | Worker rảnh lấy việc từ hàng đợi của worker khác | Cơ chế của ForkJoinPool | [Concurrency nâng cao §4](core/concurrency_advanced.md#4-forkjoin-va-work-stealing) |

## Y-Z

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Young / Old generation** | Hai thế hệ của heap: object mới và object sống lâu | Tuổi tối đa trước khi lên Old: 15 | [GC §2.1](jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai) |
| **ZGC** | GC dọn gần như hoàn toàn song song, pause dưới mili giây | JDK 21: phải thêm `-XX:+ZGenerational`; pause dưới 0,5 ms nhưng có thể allocation stall (lab J3) | [GC §3](jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao) |

## Thuật ngữ từ các bài chưa viết lại (chưa rà soát)

Giữ nguyên từ bản trước 2026-12-25. Khi một bài được viết lại, thuật ngữ của nó được rà soát và chuyển lên các bảng chữ cái ở trên.

| Thuật ngữ | Nghĩa | Giải thích ngắn |
|---|---|---|
| **Access modifier** | Phạm vi truy cập | Từ khóa `private`, `protected`, `public` hoặc package-private quy định code nào được dùng một member. |
| **Adapter Pattern** | Mẫu bộ chuyển đổi | Bọc và dịch một interface hiện có sang interface mà client mong đợi. |
| **ADT (Algebraic Data Type)** | Kiểu dữ liệu đại số | Model một giá trị bằng các cách kết hợp kiểu; sealed hierarchy thường biểu diễn lựa chọn “A hoặc B”. |
| **Age (object age)** | Tuổi của object | Số lần một object sống sót qua các đợt dọn rác Young GC. Đủ "già" thì được chuyển sang Old Gen. |
| **Aggregate root** | Gốc aggregate | Entity làm cổng bảo vệ invariant và điều phối thay đổi bên trong một aggregate. |
| **Aggregator POM** | POM tổng hợp | POM khai báo `<modules>` để gom nhiều Maven module vào cùng một reactor build. |
| **Allowlist** | Danh sách cho phép | Chỉ chấp nhận class, subtype hoặc giá trị đã được liệt kê rõ; mọi trường hợp khác bị từ chối mặc định. |
| **Anemic Domain Model** | Mô hình miền thiếu hành vi | Domain object chủ yếu chứa getter/setter trong khi business rule bị đẩy hết ra service. |
| **Anti-pattern** | Mẫu giải pháp phản tác dụng | Cách làm lặp lại có vẻ hợp lý nhưng tạo hậu quả lớn hơn lợi ích trong bối cảnh sử dụng. |
| **Artifact** | Sản phẩm build | File hoặc metadata được định danh bằng tọa độ dependency, thường là JAR, WAR hoặc POM. |
| **Atomic** | Nguyên tử / bất khả chia cắt | Thao tác chạy "một phát ăn ngay", không thể bị xen giữa chừng → không lo dữ liệu sai khi nhiều luồng cùng chạy. |
| **AtomicStampedReference / AtomicMarkableReference** | Tham chiếu nguyên tử kèm phiên bản/dấu | Ghép reference với stamp hoặc boolean mark để CAS phát hiện thêm trạng thái như ABA. |
| **AutoCloseable** | Tài nguyên có thể tự đóng | Contract có method `close()` để try-with-resources tự giải phóng resource khi rời block. |
| **Backpressure** | Điều tiết ngược | Consumer báo lượng dữ liệu nó xử lý được để producer không đẩy nhanh hơn sức chứa. |
| **Binary heap** | Heap nhị phân | Cây gần hoàn chỉnh lưu trong mảng, duy trì quan hệ cha–con để lấy min/max ở gốc. |
| **BlockingQueue** | Hàng đợi có thể chặn | Queue thread-safe khiến producer chờ khi đầy và consumer chờ khi rỗng. |
| **BOM (Bill of Materials)** | Bảng kê phiên bản | POM/platform tập trung version của một họ artifact; không tự thêm dependency vào project. |
| **Bridge Pattern** | Mẫu cầu nối | Tách abstraction và implementation thành hai hierarchy có thể phát triển và kết hợp độc lập. |
| **Build cache** | Bộ nhớ đệm build | Tái sử dụng output của task có cùng input thay vì thực thi lại. |
| **Build tool** | Công cụ dựng dự án | Tự động hóa compile, test, package, quản lý dependency và publish artifact. |
| **Bulkhead Pattern** | Mẫu vách ngăn | Cô lập quota tài nguyên để lỗi ở một dependency không làm cạn tài nguyên của phần khác. |
| **Call stack** | Ngăn xếp lời gọi | Chuỗi stack frame từ method hiện tại ngược về các method đã gọi nó; exception được truyền ngược dọc chuỗi này. |
| **Canonical constructor** | Constructor chuẩn của record | Constructor nhận đầy đủ component theo đúng thứ tự và là nơi duy trì invariant của record. |
| **Circuit Breaker Pattern** | Mẫu cầu dao | Ngắt tạm lời gọi tới dependency đang lỗi để fail fast và cho hệ thống thời gian hồi phục. |
| **Circular buffer** | Bộ đệm vòng | Mảng mà con trỏ đầu/cuối chạy vòng để tái sử dụng chỗ trống, nền tảng của ArrayDeque. |
| **ClassLoader** | Bộ nạp lớp | Thành phần tìm, kiểm tra và đưa bytecode của class vào JVM. |
| **Classpath** | Đường dẫn lớp/thư viện | Tập vị trí JVM/compiler dùng để tìm class và resource ở một giai đoạn build hoặc runtime. |
| **Cohesion** | Độ gắn kết | Mức độ các field và method trong một module cùng phục vụ một mục đích liên quan. |
| **Colored pointers** | Con trỏ "tô màu" | Kỹ thuật của ZGC: nhét vài bit trạng thái GC vào ngay địa chỉ con trỏ để biết object đã xử lý hay chưa. |
| **Compact / Mark-Compact** | Dồn nén | Sau khi đánh dấu object sống, dồn chúng về một phía heap cho liền mạch → hết phân mảnh. |
| **Comparable** | Thứ tự tự nhiên | Interface để chính class định nghĩa một cách so sánh qua `compareTo`. |
| **Comparator** | Bộ so sánh bên ngoài | Object/lambda định nghĩa ordering thay thế hoặc bổ sung cho natural ordering. |
| **Composite Pattern** | Mẫu hợp thể | Tổ chức object thành cây và cho leaf/composite dùng chung một contract. |
| **Composition** | Hợp thành | Object chứa và ủy quyền cho dependency theo quan hệ “có một”, thay vì kế thừa theo quan hệ “là một”. |
| **Concurrency** | Tính đồng thời | Nhiều task cùng tiến triển trong một khoảng thời gian, không nhất thiết chạy cùng một thời điểm. |
| **Concurrent** | Chạy song song (đồng thời) | GC làm việc *cùng lúc* với ứng dụng thay vì bắt ứng dụng dừng lại. Đối lập với stop-the-world. |
| **Condition** | Điều kiện chờ của lock | Hàng chờ gắn với `Lock`, cho phép thread `await()` và được thread khác `signal()`. |
| **Configuration cache** | Bộ đệm cấu hình Gradle | Tái sử dụng kết quả giai đoạn cấu hình khi build và plugin đáp ứng yêu cầu tương thích. |
| **Constructor chaining** | Chuỗi gọi constructor | Quá trình constructor lớp con gọi constructor lớp cha trước khi khởi tạo phần riêng của nó. |
| **Contention** | Tranh chấp tài nguyên | Nhiều thread cùng cạnh tranh lock, CPU cache line hoặc tài nguyên hữu hạn. |
| **Continuation** | Phần việc có thể tạm dừng/tiếp tục | Trạng thái thực thi được JVM lưu lại khi virtual thread unmount và khôi phục khi chạy tiếp. |
| **Copying (algorithm)** | Thuật toán sao chép | Dọn rác bằng cách copy object còn sống sang vùng mới, rồi xóa sạch vùng cũ — nhanh, không phân mảnh. |
| **CopyOnWriteArrayList** | List sao chép khi ghi | Collection phù hợp đọc nhiều ghi ít; mỗi lần ghi tạo mảng snapshot mới cho iterator. |
| **CountDownLatch** | Chốt đếm ngược | Cho một hay nhiều thread chờ đến khi bộ đếm một chiều giảm về 0. |
| **CQRS** | Phân tách lệnh và truy vấn | Tách model/path ghi khỏi model/path đọc để mỗi phía tối ưu theo nhu cầu riêng. |
| **Custom serializer / deserializer** | Bộ ghi/đọc dữ liệu tùy biến | Code tự định nghĩa cách một type được chuyển sang hoặc dựng từ định dạng ngoài; phải kiểm tra input như tại một trust boundary. |
| **CyclicBarrier** | Hàng rào tái sử dụng | Cho một nhóm thread chờ nhau tại checkpoint rồi cùng tiếp tục sang vòng kế tiếp. |
| **Data binding** | Ánh xạ dữ liệu | Tự động chuyển giữa cấu trúc dữ liệu ngoài như JSON và object/DTO Java. |
| **Decorator Pattern** | Mẫu trang trí | Bọc object để bổ sung hành vi trong khi vẫn giữ contract tương thích với object được bọc. |
| **Defensive copy** | Bản sao phòng vệ | Sao chép dữ liệu mutable khi nhận hoặc trả ra để caller không sửa được state nội bộ. |
| **Delegation** | Ủy quyền | Object chuyển một phần công việc cho object cộng tác thông qua method của dependency. |
| **Denial of Service (DoS)** | Từ chối dịch vụ | Làm cạn CPU, bộ nhớ, thread hoặc tài nguyên khác khiến hệ thống không phục vụ được request hợp lệ. |
| **Dependency Injection (DI)** | Tiêm phụ thuộc | Truyền dependency từ bên ngoài vào object thay vì để object tự khởi tạo dependency. |
| **Dependency Inversion Principle (DIP)** | Nguyên lý đảo ngược phụ thuộc | Module chính sách và chi tiết cùng phụ thuộc abstraction; chi tiết triển khai hướng về contract. |
| **Dependency locking** | Khóa phiên bản phụ thuộc | Ghi lại version đã resolve để các lần build sau không tự thay đổi dependency ngoài ý muốn. |
| **Dependency mediation** | Hòa giải phiên bản phụ thuộc | Quy tắc chọn một version khi dependency graph yêu cầu nhiều version của cùng module. |
| **Dependency scope** | Phạm vi phụ thuộc | Quy định dependency xuất hiện trên compile/test/runtime classpath và có truyền tiếp hay không. |
| **Deserialization** | Giải tuần tự hóa | Dựng lại dữ liệu hoặc object từ chuỗi byte/văn bản; input phải được xem là chưa tin cậy tại boundary. |
| **Double logging** | Ghi log trùng lỗi | Cùng một exception bị log ở nhiều layer rồi ném tiếp, tạo nhiều bản ghi cho một sự cố và làm nhiễu cảnh báo. |
| **Downcasting** | Ép kiểu xuống | Ép reference từ type cha về type con; cần kiểm tra vì có thể gây `ClassCastException`. |
| **DTO (Data Transfer Object)** | Đối tượng truyền dữ liệu | Object dùng để mang dữ liệu giữa các tầng hoặc qua API, thường không chứa business logic phức tạp. |
| **Dynamic dispatch** | Phân phối động | JVM chọn overridden instance method theo kiểu thực của object tại runtime. |
| **Eden** | Vườn địa đàng (khu sinh) | Vùng trong Young Gen nơi mọi object mới `new` được đặt vào đầu tiên. |
| **Eligible for GC** | Đủ điều kiện bị dọn | Object không còn ai tham chiếu tới → GC được phép thu hồi. |
| **Encapsulation** | Đóng gói | Gom state và behavior vào class, đồng thời kiểm soát cách code bên ngoài tương tác với chúng. |
| **EnumMap** | Map theo enum | Map dùng mảng/index theo enum key, thường gọn và nhanh hơn HashMap tương ứng. |
| **EnumSet** | Set theo enum | Set biểu diễn enum bằng bit vector, hiệu quả khi tập phần tử thuộc cùng một enum type. |
| **Error** | Lỗi nghiêm trọng ngoài luồng xử lý thông thường | Nhánh `Throwable` thường báo vấn đề JVM/môi trường mà ứng dụng không nên bắt rộng rồi tiếp tục như bình thường. |
| **Event Sourcing** | Lưu nguồn sự kiện | Lưu chuỗi domain event và dựng state bằng replay thay vì chỉ lưu state hiện tại. |
| **Exception** | Ngoại lệ | Object mô tả tình huống bất thường; khi được `throw`, nó làm JVM tìm `catch` phù hợp dọc call stack. |
| **Exception chaining / translation** | Nối chuỗi / chuyển đổi ngoại lệ | Đổi exception sang abstraction của layer hiện tại nhưng giữ exception gốc trong `cause` để truy vết. |
| **Exception swallowing** | Nuốt exception | Bắt lỗi nhưng xóa hoặc che tín hiệu thất bại mà không xử lý có chủ đích. |
| **Exchanger** | Điểm trao đổi hai thread | Cho đúng hai thread gặp nhau để hoán đổi object tại một điểm đồng bộ. |
| **ExecutorService** | Dịch vụ thực thi task | Quản lý việc submit, chạy và shutdown nhóm task tách biệt khỏi cách tạo thread. |
| **Exhaustive matching** | So khớp đầy đủ trường hợp | Compiler xác nhận `switch` đã xử lý mọi subtype/case có thể xảy ra. |
| **Externalizable** | Tuần tự hóa do class tự kiểm soát | Contract buộc class tự ghi/đọc toàn bộ serial form và có public no-arg constructor; linh hoạt nhưng dễ sai. |
| **Extrinsic state** | Trạng thái ngoại tại | Phần state phụ thuộc từng context sử dụng, được truyền vào flyweight thay vì lưu dùng chung. |
| **Facade Pattern** | Mẫu mặt tiền | Cung cấp API đơn giản cho một subsystem phức tạp mà không nhất thiết che kín API cấp thấp. |
| **Field shadowing** | Che khuất field | Lớp con khai báo field trùng tên lớp cha; field được chọn theo kiểu khai báo, không đa hình. |
| **Finalization / finalize()** | Dọn dẹp cuối đời | Cơ chế cũ cho object tự dọn tài nguyên trước khi bị thu hồi — đã lỗi thời, thay bằng `Cleaner`. |
| **Flyweight Pattern** | Mẫu hạng ruồi | Chia sẻ intrinsic state giữa rất nhiều object nhỏ để giảm bộ nhớ. |
| **Fork/Join Framework** | Khung chia để trị song song | Chia task lớn thành task con, chạy trên ForkJoinPool rồi ghép kết quả. |
| **Fragmentation** | Phân mảnh bộ nhớ | Chỗ trống nằm rải rác xen kẽ, tổng thì đủ nhưng không khe nào đủ lớn cho object to. |
| **Functional interface** | Interface hàm | Interface chỉ có một abstract method, có thể được triển khai bằng lambda hoặc method reference. |
| **Future** | Kết quả sẽ có | Handle để chờ, lấy kết quả hoặc yêu cầu hủy một computation bất đồng bộ. |
| **G1 GC (Garbage First)** | GC ưu tiên rác | GC chia heap thành nhiều "region" nhỏ, dọn region nhiều rác nhất trước. Mặc định từ Java 9. |
| **Gadget chain** | Chuỗi mảnh code có thể bị lợi dụng | Chuỗi hành vi từ các class sẵn có bị kích hoạt bởi input độc hại, có thể dẫn tới RCE hoặc tác động khác. |
| **Garbage Collection (GC)** | Thu gom rác bộ nhớ | Cơ chế tự động thu hồi bộ nhớ của object không còn dùng. |
| **GAV (Group–Artifact–Version)** | Tọa độ Maven | Bộ ba định danh một artifact và version cụ thể trong repository. |
| **GC Root** | Gốc dò tìm | Điểm gốc chắc chắn đang hoạt động (biến cục bộ, static, thread...) mà GC bắt đầu lần theo để xác định object nào còn sống. |
| **Generational GC** | GC phân thế hệ | Chia object theo "tuổi" (Young/Old) để dọn khu trẻ thường xuyên, khu già ít khi. |
| **God Object** | Đối tượng ôm đồm | Class tập trung quá nhiều trách nhiệm và nguồn thay đổi không liên quan. |
| **Gradle Daemon** | Tiến trình Gradle thường trú | JVM nền chạy build và giữ cache/trạng thái để giảm chi phí khởi động ở các lần sau. |
| **Gradle Platform** | Nền tảng ràng buộc version | Tập dependency constraints tham gia vào quá trình resolve version của Gradle. |
| **Gradle Wrapper** | Bộ chạy Gradle cố định version | Script và metadata giúp developer/CI tải, kiểm tra và chạy đúng Gradle version của dự án. |
| **HashMap** | Map dựa trên bảng băm | Map key-value lookup trung bình O(1), dùng bucket và có thể treeify collision trong Java 8+. |
| **HashSet** | Set dựa trên bảng băm | Set không trùng dựa trên HashMap, không bảo đảm thứ tự phần tử. |
| **HotSpot** | (Tên JVM của Oracle) | Máy ảo Java phổ biến nhất, nơi các cơ chế GC/JIT này được triển khai. |
| **Idempotency** | Tính lũy đẳng | Xử lý cùng request/event nhiều lần vẫn tạo hiệu ứng nghiệp vụ tương đương một lần. |
| **Idempotency key** | Khóa chống thực thi trùng | Mã ổn định gắn với một operation để lần retry cùng mã nhận lại kết quả cũ thay vì tạo hiệu ứng lần nữa. |
| **IdentityHashMap** | Map theo danh tính object | So sánh key bằng `==` và `System.identityHashCode()` thay vì `equals()`/`hashCode()`. |
| **Immutable** | Bất biến | Trạng thái không đổi sau khi tạo; với record, tính bất biến mặc định chỉ là bất biến nông. |
| **Information hiding** | Che giấu thông tin | Giấu chi tiết triển khai để caller chỉ phụ thuộc vào API cần thiết. |
| **InheritableThreadLocal** | Biến thread-local có kế thừa | Child thread nhận giá trị ban đầu từ parent lúc được tạo; không phù hợp để truyền context qua thread pool tái sử dụng. |
| **Inheritance** | Kế thừa | Class con nhận và mở rộng hành vi của class cha, tạo quan hệ subtype “is-a”. |
| **Insecure deserialization** | Giải tuần tự hóa không an toàn | Dựng object từ dữ liệu không đáng tin mà thiếu giới hạn/allowlist, có thể kích hoạt gadget hoặc làm cạn tài nguyên. |
| **Interface Segregation Principle (ISP)** | Nguyên lý phân tách interface | Client chỉ nên phụ thuộc vào các operation nó thực sự sử dụng. |
| **Interpreter** | Trình thông dịch | Chạy bytecode từng lệnh; khởi động nhanh nhưng chậm hơn native code đã được JIT tối ưu. |
| **Interruption** | Tín hiệu yêu cầu dừng hợp tác | Cơ chế báo cho thread nên dừng/chuyển hướng; task phải kiểm tra hoặc xử lý `InterruptedException`. |
| **Intrinsic lock** | Khóa nội tại | Monitor gắn với object/class và được chiếm qua `synchronized`. |
| **Intrinsic state** | Trạng thái nội tại | Phần state ổn định, không phụ thuộc context và có thể chia sẻ giữa nhiều flyweight. |
| **Invariant** | Điều kiện bất biến nghiệp vụ | Quy tắc phải luôn đúng đối với state hợp lệ của object, ví dụ số dư không âm. |
| **invokedynamic** | Lệnh gọi liên kết động | Bytecode trì hoãn việc chọn cách thực thi tới runtime; được dùng để triển khai lambda. |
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
| **Liskov Substitution Principle (LSP)** | Nguyên tắc thay thế Liskov | Object type con phải thay được type cha mà không phá hành vi đúng hay hợp đồng đã hứa. |
| **Livelock** | Khóa sống | Thread không bị chặn nhưng liên tục phản ứng/nhường nhau nên không tạo tiến triển hữu ích. |
| **Load barrier** | Rào chắn khi đọc | (ZGC) đoạn kiểm tra tí hon chạy kèm mỗi lần đọc con trỏ, tự sửa con trỏ nếu object vừa bị dời. |
| **Lock-free** | Không khóa ở cấp thuật toán | Ít nhất một operation có thể tiến triển dù thread khác bị trì hoãn; thường dựa trên CAS/retry. |
| **Magic number/string** | Giá trị bí ẩn | Literal mang ý nghĩa nghiệp vụ nhưng không có tên hoặc type giải thích mục đích. |
| **Major GC** | Dọn rác khu già | Đợt dọn Old Generation, chậm hơn Minor GC. |
| **Marker interface** | Interface đánh dấu | Interface không cần method, dùng sự hiện diện của nó để báo một đặc tính cho runtime/framework, như `Serializable`. |
| **Mark-Sweep** | Đánh dấu – quét | Thuật toán GC: đánh dấu object sống rồi quét xóa object không được đánh dấu. |
| **Maven Reactor** | Bộ điều phối đa module Maven | Thu thập module của một build và sắp thứ tự theo quan hệ phụ thuộc. |
| **Maven Wrapper** | Bộ chạy Maven cố định version | Script và metadata để dự án dùng Maven version thống nhất mà máy không cần cài sẵn. |
| **Memory barrier / fence** | Hàng rào bộ nhớ | Ranh giới buộc các thao tác đọc/ghi tuân theo thứ tự và visibility cần thiết giữa các core CPU. |
| **Memory leak** | Rò rỉ bộ nhớ | Object đáng lẽ thành rác nhưng vẫn bị giữ tham chiếu → không được dọn → bộ nhớ phình dần tới OOM. |
| **Method overriding** | Ghi đè phương thức | Lớp con cung cấp implementation mới cho instance method có cùng signature từ lớp cha/interface. |
| **Minor GC / Young GC** | Dọn rác khu trẻ | Đợt dọn nhanh chỉ quét Young Generation. |
| **Monitor** | Bộ giám sát khóa | Cơ chế khóa/chờ nội tại đứng sau `synchronized`, `wait()` và `notify()`. |
| **Multi-catch** | Bắt nhiều loại ngoại lệ | Một `catch` xử lý nhiều exception không có quan hệ kế thừa trực tiếp bằng cú pháp `A | B`. |
| **Native code** | Mã máy bản địa | Lệnh chạy trực tiếp trên CPU cụ thể, thường do JIT tạo từ bytecode. |
| **Native serialization** | Tuần tự hóa object gốc của Java | Cơ chế `ObjectOutputStream`/`ObjectInputStream` ghi và dựng object graph Java cùng serial form riêng. |
| **Null sentinel** | `null` làm tín hiệu | Dùng `null` cho nhiều trạng thái như vắng mặt, lỗi hoặc chưa tải khiến contract mơ hồ. |
| **Object** | Đối tượng | Một thực thể dữ liệu tạo ra bằng `new`, chiếm chỗ trong heap. |
| **Object graph** | Đồ thị object | Một object cùng mọi object có thể đi tới qua reference, bao gồm shared reference và vòng tham chiếu. |
| **ObjectInputFilter** | Bộ lọc giải tuần tự hóa Java | Filter JEP 290 kiểm tra class và giới hạn độ sâu, reference, byte hoặc array trước/trong khi `readObject()`. |
| **ObjectMapper** | Bộ ánh xạ chính của Jackson | Thành phần cấu hình và thực hiện data binding/tree/streaming integration; nên cấu hình xong rồi tái sử dụng. |
| **ObjectReader / ObjectWriter** | Bộ đọc / ghi Jackson đã cấu hình | Object bất biến, có thể tái sử dụng cho một type hoặc policy cụ thể mà không mutate mapper dùng chung. |
| **OOM (OutOfMemoryError)** | Hết bộ nhớ | Lỗi khi JVM không còn chỗ cấp phát object mới. |
| **Open/Closed Principle (OCP)** | Nguyên lý mở/đóng | Thiết kế mở cho extension nhưng hạn chế sửa phần ổn định đã hoạt động. |
| **Optimistic read** | Đọc lạc quan | Đọc không giữ read lock trước, sau đó validate để biết có writer chen vào hay không. |
| **Outbox Pattern** | Mẫu hộp thư đi | Ghi event vào bảng outbox cùng transaction với dữ liệu nghiệp vụ rồi relay bất đồng bộ. |
| **Overloading** | Nạp chồng phương thức | Nhiều method cùng tên nhưng khác danh sách tham số; compiler chọn overload tại compile-time. |
| **Overriding** | Ghi đè phương thức | Subtype thay implementation của instance method và được chọn bằng dynamic dispatch ở runtime. |
| **Parallelism** | Tính song song | Nhiều task thực sự chạy cùng lúc, thường nhờ nhiều CPU core. |
| **Parent POM** | POM cha | POM được module con kế thừa properties, plugin management và dependency management. |
| **PermGen** | Vùng vĩnh viễn (cũ) | Vùng lưu metadata class trước Java 8, đã bị Metaspace thay thế. |
| **Phaser** | Hàng rào nhiều giai đoạn | Đồng bộ các party qua nhiều phase và cho phép đăng ký/rời nhóm động. |
| **Pointer bump** | Dịch con trỏ | Cách cấp phát siêu nhanh: chỉ dời con trỏ tới ô trống kế tiếp (như `++`). |
| **Polymorphic typing** | Ánh xạ kiểu đa hình | Chọn subtype cụ thể từ type metadata; cần allowlist hẹp khi input có thể bị kiểm soát từ bên ngoài. |
| **Polymorphism** | Đa hình | Một abstraction hoặc lời gọi có nhiều implementation/hình thái tùy kiểu và ngữ cảnh. |
| **Primitive Obsession** | Ám ảnh kiểu nguyên thủy | Dùng String/số cho domain concept có invariant hoặc ý nghĩa riêng thay vì Value Object. |
| **Promote / Promotion** | Thăng cấp | Chuyển object đủ "già" từ Young Gen sang Old Gen. |
| **Proxy Pattern** | Mẫu đại diện | Đặt object cùng contract trước subject thật để kiểm soát truy cập, lazy-load, cache hoặc chèn advice. |
| **RCE (Remote Code Execution)** | Thực thi mã từ xa | Khả năng attacker khiến hệ thống chạy code/lệnh do họ kiểm soát qua một lỗ hổng từ xa. |
| **ReadWriteLock** | Khóa đọc–ghi | Cho nhiều reader cùng vào nhưng writer cần quyền độc quyền. |
| **Record** | Lớp biểu diễn dữ liệu cô đọng | Class đặc biệt tự sinh constructor, accessor, `equals`, `hashCode` và `toString` từ các component. |
| **Red-black tree** | Cây đỏ-đen | Cây tìm kiếm tự cân bằng dùng trong TreeMap và bucket HashMap bị treeify. |
| **ReentrantLock** | Khóa tái nhập linh hoạt | Lock tường minh hỗ trợ timeout, interruption, fairness và nhiều `Condition`; phải unlock trong `finally`. |
| **Reference** | Tham chiếu | "Sợi dây" trỏ từ chỗ này tới một object; còn dây thì object còn sống. |
| **Reject-list** | Danh sách từ chối | Chặn các class/giá trị đã biết là xấu; thường yếu hơn allowlist vì trường hợp nguy hiểm mới có thể chưa được liệt kê. |
| **Relocation** | Dời chỗ object | Việc GC di chuyển object sang vị trí mới (ZGC làm việc này song song với ứng dụng). |
| **Repository Pattern** | Mẫu kho lưu trữ | Abstraction theo ngôn ngữ domain để truy xuất/lưu aggregate mà không lộ persistence. |
| **Reproducible build** | Build tái lập | Cùng đầu vào và môi trường đã kiểm soát tạo ra artifact tương đương qua các lần build. |
| **Retry** | Thử lại | Thực hiện lại operation sau failure tạm thời, thường kèm giới hạn lần thử, backoff, jitter và idempotency. |
| **Role interface** | Interface theo vai trò | Interface nhỏ mô tả đúng nhóm năng lực mà một loại client cần sử dụng. |
| **Root cause** | Nguyên nhân gốc | Exception hoặc sự kiện ban đầu gây ra chuỗi lỗi được wrap/chuyển tiếp qua nhiều layer. |
| **Saga Pattern** | Mẫu Saga | Chuỗi local transaction có bước bù để quản lý tiến trình nghiệp vụ phân tán. |
| **Sealed class/interface** | Lớp/interface niêm phong | Type giới hạn chính xác các subtype được phép kế thừa hoặc triển khai. |
| **Semaphore** | Bộ đếm giấy phép | Giới hạn số thread được đồng thời sử dụng một tài nguyên; không tự giới hạn tốc độ theo thời gian. |
| **Serialization** | Tuần tự hóa | Chuyển dữ liệu hoặc object thành dạng byte/văn bản để lưu trữ hay truyền đi. |
| **Serialization Proxy Pattern** | Mẫu đại diện tuần tự hóa | Ghi một proxy ổn định thay cho object thật rồi gọi constructor/domain API khi đọc để tái lập invariant. |
| **serialVersionUID** | Mã phiên bản serial form | Giá trị dùng để kiểm tra tương thích giữa class Serializable hiện tại và dữ liệu đã ghi trước đó. |
| **Service Locator** | Bộ định vị dịch vụ | Global registry cho business object tự tìm dependency, khiến dependency bị ẩn. |
| **Set** | Tập hợp không trùng | Collection không cho duplicate; implementation quyết định hash, thứ tự chèn hoặc sorting. |
| **Sift-down** | Đẩy phần tử xuống | Bước sửa heap sau khi lấy root, đổi chỗ phần tử với child phù hợp cho tới khi đúng heap property. |
| **Sift-up** | Đẩy phần tử lên | Bước sửa heap sau khi chèn, đưa phần tử lên qua parent cho tới khi đúng heap property. |
| **Single Responsibility Principle (SRP)** | Nguyên lý đơn trách nhiệm | Một module nên có một nguồn hoặc actor tạo ra lý do thay đổi. |
| **Singleton overuse** | Lạm dụng singleton | Dùng global instance quá mức, đặc biệt với mutable state và dependency ẩn. |
| **Snapshot Pattern** | Mẫu ảnh chụp | Lưu state tại một version để giảm số event cần replay; event log vẫn là nguồn sự thật. |
| **Soft reference** | Tham chiếu mềm | GC chỉ dọn khi sắp hết bộ nhớ. Hợp cho cache. |
| **SOLID** | Bộ năm nguyên lý thiết kế | Nhóm SRP, OCP, LSP, ISP và DIP giúp đánh giá khả năng thay đổi của thiết kế OOP. |
| **Spliterator** | Bộ lặp có thể tách | Iterator hỗ trợ chia dữ liệu thành các đoạn để stream xử lý song song. |
| **Stack trace** | Dấu vết ngăn xếp | Danh sách các lời gọi method tại thời điểm lỗi, dùng để lần ngược nơi exception phát sinh và truyền qua. |
| **StampedLock** | Khóa dùng stamp | Lock không tái nhập hỗ trợ read/write và optimistic read; phải validate hoặc mở khóa bằng đúng stamp. |
| **Starvation** | Bỏ đói | Một thread liên tục không được cấp CPU/lock/tài nguyên dù hệ thống vẫn có tiến triển. |
| **Stop-the-world (STW)** | Tạm dừng toàn bộ | GC bắt mọi thread ứng dụng đứng im để dọn an toàn → ứng dụng "khựng" trong lúc đó. |
| **Strategy Pattern** | Mẫu chiến lược | Đóng gói thuật toán thành object để có thể thay thế hành vi qua composition. |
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
| **transient** | Field không thuộc default serial form | Từ khóa loại field instance khỏi cơ chế serialization mặc định; custom hook vẫn có thể tự ghi nó. |
| **Transitive dependency** | Phụ thuộc bắc cầu | Dependency được kéo vào vì một dependency trực tiếp khác cần nó. |
| **TreeMap** | Map dựa trên cây | Map giữ key theo thứ tự và hỗ trợ range/navigation query với chi phí O(log n). |
| **Trust boundary** | Ranh giới tin cậy | Điểm dữ liệu đi từ nguồn có mức tin cậy khác vào hệ thống, nơi cần xác thực, giới hạn và validation. |
| **Type metadata** | Thông tin nhận diện kiểu | Dữ liệu giúp binder chọn subtype cụ thể; nếu nhận tên class quá rộng từ input có thể tạo rủi ro. |
| **TypeReference** | Mô tả generic type cho Jackson | Giữ thông tin như `List<User>` để Jackson không mất phần generic do type erasure. |
| **Unchecked exception** | Ngoại lệ không bị compiler bắt buộc xử lý | `RuntimeException` mà caller không buộc phải `catch`/khai báo; API vẫn nên document failure quan trọng. |
| **Unit of Work** | Đơn vị công việc | Theo dõi thay đổi entity trong một transaction và commit như một đơn vị nhất quán. |
| **Unknown-field policy** | Chính sách xử lý field lạ | Quyết định reject hay bỏ qua property JSON chưa biết theo contract và trust boundary cụ thể. |
| **Upcasting** | Ép kiểu lên | Xem object type con qua reference type cha; diễn ra ngầm định và luôn an toàn về kiểu. |
| **Update policy** | Chính sách kiểm tra cập nhật | Quy định repository client kiểm tra metadata/artifact mới thường xuyên đến mức nào. |
| **Version Catalog** | Danh mục phiên bản Gradle | Gom alias và version dependency type-safe; không tự ép version cuối cùng khi resolve xung đột. |
| **Visibility** | Khả năng nhìn thấy thay đổi | Bảo đảm một thread đọc được giá trị mới do thread khác ghi. |
| **Vtable (Virtual Method Table)** | Bảng phương thức ảo | Bảng ánh xạ slot method tới implementation mà JVM dùng để hỗ trợ dynamic dispatch. |
| **Weak Generational Hypothesis** | Giả thuyết phân thế hệ | Quan sát: hầu hết object "chết trẻ", chỉ số ít sống lâu. |
| **WeakHashMap** | Map giữ key yếu | Map dùng weak key để entry có thể tự biến mất khi key không còn strong reference. |
| **Weakly consistent iterator** | Iterator nhất quán yếu | Iterator concurrent không fail-fast và có thể thấy một phần thay đổi trong lúc duyệt. |
| **Weak reference** | Tham chiếu yếu | Không ngăn GC thu hồi object; object có thể bị dọn khi GC chạy, không được đảm bảo thời điểm cụ thể. Dùng cho `WeakHashMap`. |
| **Wither method** | Phương thức tạo bản sao có thay đổi | Trả về value object mới với một component được đổi, không mutate object gốc. |
| **Work-stealing** | Trộm việc | Worker rảnh lấy task từ deque của worker khác để cân bằng tải trong ForkJoinPool. |
| **Write-only property** | Thuộc tính chỉ nhận khi đọc input | Jackson có thể nhận field từ JSON nhưng không ghi nó ra output; không có nghĩa dữ liệu được che khỏi log/debugger. |
| **Young Generation** | Khu "trẻ" | Vùng heap chứa object mới sinh (gồm Eden + 2 Survivor). |
