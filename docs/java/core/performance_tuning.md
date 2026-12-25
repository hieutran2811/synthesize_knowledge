---
title: "Java Performance Tuning & Profiling"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "HotSpot JDK 21 (Eclipse Temurin 21.0.13.1+2, container); JFR theo tài liệu công cụ jfr của JDK 21; tổng hợp số đo lab J0–J14 của topic"
source_count: 3
---

# Java Performance Tuning & Profiling

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [GC](../jvm/gc.md), [JIT](../jvm/jit_compiler.md) · Học tiếp: [JDBC](../data/jdbc.md), [Concurrency](concurrency.md).

**Bài này dành cho ai:** người được giao "làm cho dịch vụ nhanh hơn" hoặc đang điều tra độ trễ, CPU, bộ nhớ của một ứng dụng Java, và muốn một quy trình có bằng chứng thay vì đổi cờ JVM theo bài viết trên mạng.

**Học xong bạn làm được:**

1. Đi theo quy trình đo → giả thuyết → sửa một thứ → đo lại, và biết dừng ở đâu.
2. Dùng JFR để thấy CPU và cấp phát đi đâu, và biết nó tốn bao nhiêu.
3. Nhận ra các mẫu chậm phổ biến nhất, mỗi mẫu có số đo từ lab của topic này.

<span id="muc-luc"></span>

## 1. Quy trình trước, công cụ sau

1. **Đặt mục tiêu bằng số:** "p99 dưới 300 ms ở 200 request/giây", không phải "nhanh hơn".
2. **Đo hiện trạng dưới tải giống thật.** Ghi lại CPU, bộ nhớ, GC log, độ trễ theo phân vị.
3. **Tìm nơi thời gian thực sự đi:** chờ I/O (database, API), chờ khóa, CPU, hay GC. Mỗi loại có công cụ riêng (§2).
4. **Sửa một thứ**, đo lại cùng tải. Ghi kết quả, kể cả khi không cải thiện.
5. **Dừng** khi đạt mục tiêu.

Trong dịch vụ thông thường, phần lớn thời gian nằm ở **I/O và cách gọi database**, không ở mã Java. Lab của topic cho thấy độ lớn: chèn 10.000 dòng bằng autocommit tốn khoảng 7 giây, bằng batch khoảng 60 ms (J11); một trang danh sách 100 dòng có thể chạy 101 câu SQL thay vì 1 (J12). Tối ưu vòng lặp Java hiếm khi cho chênh lệch cỡ đó.

<span id="3-jfr-jmc-java-flight-recorder"></span>
<span id="31-java-flight-recorder"></span>
<span id="32-analyzing-jfr-with-jcmdcode"></span>

## 2. JFR: hộp đen có sẵn trong JDK

Java Flight Recorder ghi sự kiện từ bên trong JVM: mẫu CPU theo method, mẫu cấp phát theo class, GC, khóa, I/O, thread. Có sẵn trong JDK, không cần agent.

```bash
java -XX:StartFlightRecording=filename=rec.jfr,settings=profile -jar app.jar   # ghi từ lúc khởi động
jcmd <pid> JFR.start duration=60s filename=/tmp/rec.jfr                        # ghi trên tiến trình đang chạy
jfr print --events jdk.ExecutionSample rec.jfr                                 # đọc bằng dòng lệnh
```

Công cụ `jfr` đọc file ghi ([tài liệu jfr, JDK 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jfr.html)); JDK Mission Control mở cùng file bằng giao diện.

**Lab J13,** ghi JFR trên tải cấp phát của lab GC (heap rộng), mỗi cấu hình hai lần:

| Cấu hình | Thông lượng (triệu thao tác/giây) |
|---|---|
| Không JFR | 12,47 / 12,39 |
| `settings=default` | 12,37 / 11,36 |
| `settings=profile` (lấy mẫu dày hơn) | 11,53 / 11,75 |

Bản ghi 8 giây nặng khoảng 4 MB. Đọc từ bản ghi `profile`: **2.325** mẫu cấp phát là `byte[]` (đúng thứ chương trình tạo ra), và mẫu CPU chỉ vào `GcLab.main`. Overhead đo được là khoảng 1–9% với `default`, 5–8% với `profile`, trên một tải cấp phát dày đặc; tải thông thường thường nhẹ hơn. `default` đủ rẻ để bật liên tục với file ghi vòng; `profile` dùng khi đang điều tra.

<span id="4-async-profiler-cpu-memory-profiling"></span>
<span id="42-jcmd-jvm-diagnostics"></span>

## 3. Các công cụ khác

| Công cụ | Trả lời câu hỏi |
|---|---|
| `jcmd <pid> Thread.print` | Thread đang chờ gì? Có deadlock không? ([Concurrency §8](concurrency.md#8-deadlock-livelock-starvation)) |
| `jcmd <pid> GC.heap_dump` + Eclipse MAT | Ai giữ phần lớn heap? ([GC §8](../jvm/gc.md#8-ro-bo-nho-trong-java)) |
| `jcmd <pid> VM.native_memory summary` | Bộ nhớ ngoài heap đi đâu? (cần `-XX:NativeMemoryTracking=summary`) |
| `-Xlog:gc*` | Pause bao lâu, GC chiếm bao nhiêu thời gian? |
| async-profiler | Flame graph CPU, cấp phát, khóa, kể cả code native |

<span id="5-jmh-microbenchmarking"></span>
<span id="51-setup-basic-benchmark"></span>
<span id="52-benchmark-modes"></span>
<span id="53-jmh-pitfalls"></span>

## 4. Micro-benchmark: dùng JMH, hoặc đừng tin con số

Đo một đoạn code nhỏ bằng `System.nanoTime()` gần như luôn sai vì JIT: chưa warmup, code chết bị loại bỏ, hằng số bị gộp ([JIT §5](../jvm/jit_compiler.md#5-o-hieu-nang-java-cho-ung)). [JMH](https://openjdk.org/projects/code-tools/jmh/) lo warmup, chạy fork riêng, chống loại bỏ code chết (`Blackhole`), và có nhiều chế độ (thông lượng, thời gian trung bình, thời gian từng lần). Các lab của topic này **không** dùng JMH: con số thời gian của chúng chỉ đọc như tỉ lệ; con số đếm (byte cấp phát, số câu SQL, số lần mất cập nhật) mới đáng tin.

<span id="6-common-performance-anti-patterns"></span>
<span id="61-memory-allocation"></span>
<span id="62-collection-usage"></span>
<span id="63-synchronization"></span>

## 5. Các mẫu chậm phổ biến, có số đo

| Mẫu | Số đo trong topic | Cách sửa |
|---|---|---|
| Ghi database từng dòng, autocommit | 6,7–7,4 s so với 58–68 ms bằng batch (J11) | Transaction + batch ([JDBC §5](../data/jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o)) |
| N+1 qua ORM | 101 câu so với 1 câu (J12) | `join fetch`, batch fetch ([JPA §4](../data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot)) |
| Id IDENTITY khi chèn hàng loạt qua Hibernate | 2.000 câu, 410–463 ms so với 41–42 câu, 37–51 ms với SEQUENCE (J12) | SEQUENCE ([JPA §6](../data/jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching)) |
| Tham số chuỗi `nvarchar` trên cột `VARCHAR` | Mất seek trên SQL Server ([SQL Server từ Java](../../sqlserver/integration/jdbc_java.md)) | Cấu hình driver + `@Nationalized` |
| Exception làm luồng điều khiển | Khoảng 2,3 µs mỗi lần ném ở độ sâu 50 frame (J6) | Kiểm tra trước khi làm |
| `LinkedList.get(i)` | Chậm từ vài trăm tới hàng chục nghìn lần so với `ArrayList` (J10: 603–15.657 lần; mẫu số rất nhỏ nên dao động) | `ArrayList` |
| Bộ đếm `AtomicLong` bị tranh chấp | Chậm khoảng 3 lần so với `LongAdder` (J9) | `LongAdder` |
| Pool với hàng đợi không giới hạn | Không bao giờ vượt `core` thread (J8) | Hàng đợi có giới hạn |
| `synchronized` quanh I/O trên virtual thread (JDK 21) | 10 s so với 100 ms (J5) | `ReentrantLock` |
| Nhiều object sống vừa đủ lâu, cấp phát nhanh | Khoảng 70% thời gian là pause với Serial/Parallel/G1; khoảng 4,8 s allocation stall với ZGC (J3) | Giảm cấp phát và object sống vừa; thêm heap |

<span id="8-memory-optimization-patterns"></span>

**Cấp phát:** giảm cấp phát thường cải thiện cả CPU lẫn GC. Ba nguồn hay gặp: boxing (`List<Integer>`, `Map<Long, ...>`: mỗi phần tử là một object, xem [Runtime Data Areas §5.2](../jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte)), chuỗi được tạo rồi bỏ trong vòng lặp, và mảng hay buffer tạm cấp phát lại cho mỗi request. JIT đã tự loại bỏ một phần cấp phát nhờ escape analysis (lab J4: 0 byte sau warmup), nên hãy dùng JFR để thấy cấp phát còn lại thực sự ở đâu trước khi sửa.

<span id="1-jvm-tuning-key-flags"></span>
<span id="11-memory-flags"></span>
<span id="12-diagnostic-flags"></span>
<span id="13-production-recommended-jvm-flags"></span>

## 6. Cờ JVM: ít hơn bạn nghĩ

Trên JDK 21, phần lớn cờ "tuning" cũ không còn cần. Những cờ đáng đặt có chủ đích:

| Cờ | Vì sao | Số đo liên quan |
|---|---|---|
| `-XX:MaxRAMPercentage=<n>` (hoặc `-Xmx`) | Mặc định heap chỉ 25% giới hạn container | J0 |
| Chọn GC rõ ràng khi container dưới 2 CPU hoặc dưới khoảng 1,8 GB | Nếu không, JVM tự chọn Serial | J0 ([GC §3](../jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao)) |
| `-Xlog:gc*:file=...` | Có GC log khi sự cố xảy ra | J3 |
| `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=...` | Có heap dump khi OOM | |
| `-XX:StartFlightRecording=...,settings=default` (tùy chọn) | Có dữ liệu để xem lại sau sự cố | J13: overhead nhỏ |

Cờ chỉnh nhỏ của GC và JIT (ngưỡng biên dịch, kích thước vùng...) chỉ nên đổi khi có số đo cho thấy cần, và đổi từng cờ một.

<span id="2-gc-tuning-garbage-collector-selection"></span>
<span id="21-gc-selection-guide"></span>
<span id="22-gc-tuning-workflow"></span>

## 7. Chọn và chỉnh GC

Tóm tắt từ [GC §4, §7](../jvm/gc.md#4-so-o-mot-tai-bon-collector): để G1 mặc định cho dịch vụ thông thường; cần pause dưới mili giây thì thử ZGC thế hệ (`-XX:+UseZGC -XX:+ZGenerational` trên JDK 21; lab J3: pause dưới 0,5 ms) và theo dõi cả `Allocation Stall`, vì khi object sống vừa đủ lâu với tốc độ cấp phát cao, độ trễ của ZGC quay lại dưới dạng stall (lab J3: khoảng 4,8 s trong 10 s). Trường hợp đó không collector nào chữa được; phải giảm cấp phát.

<span id="7-hikaricp-database-performance"></span>

## 8. Database: nơi thời gian thường nằm

Trước khi tối ưu mã Java, kiểm tra theo thứ tự: số câu SQL mỗi request (N+1), cách ghi (batch, transaction), thời gian chờ lấy kết nối từ pool, kiểu tham số, rồi mới tới plan của từng truy vấn. Pool kết nối và virtual thread ở [JDBC §6](../data/jdbc.md#6-connection-pool-hikaricp); plan và index ở topic SQL Server.

## 9. Vì sao làm như vậy

| Nguyên tắc | Lý do |
|---|---|
| Đo trước khi sửa | Trực giác về điểm nóng thường sai; JFR rẻ (J13) |
| Sửa một thứ mỗi lần | Không thì không biết thay đổi nào có tác dụng |
| Ưu tiên I/O và database | Chênh lệch ở đó là cỡ 10–100 lần (J11, J12) |
| Tin con số đếm hơn con số thời gian của micro-benchmark tự viết | JIT làm sai lệch phép đo thời gian ([JIT §5](../jvm/jit_compiler.md#5-o-hieu-nang-java-cho-ung)) |

!!! note "Java 11 khác gì"
    JFR có sẵn và miễn phí từ JDK 11 ([JEP 328](https://openjdk.org/jeps/328)), nên quy trình trong bài áp dụng cho cả Java 11. Khác biệt chính là lựa chọn: Java 21 có virtual thread và ZGC thế hệ, hai thay đổi có thể đổi hẳn cách giải một bài toán độ trễ.

<span id="ghi-chu-keywords"></span>

## 10. Tự giải thích theo Feynman

1. Dịch vụ chậm; đồng nghiệp đề xuất đổi GC sang ZGC ngay. Bạn làm gì trước?
2. Vì sao một micro-benchmark tự viết bằng `nanoTime` cho kết quả 0,3 ns mỗi lần gọi là không đáng tin?
3. Có nên bật JFR liên tục trên production không? Dựa vào số đo nào?
4. Một job nạp dữ liệu chạy 2 giờ. Ba câu hỏi đầu tiên bạn kiểm tra là gì?
5. Container 1 CPU, 2 GB, không cấu hình JVM. Hai điều gì về heap và GC bạn biết ngay mà không cần đo?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §4 · câu 3 → §2 · câu 4 → §5, §8 · câu 5 → §6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Đo thời gian đi đâu: GC log (GC chiếm bao nhiêu, pause bao lâu), JFR (CPU, khóa, I/O), metric pool kết nối và số câu SQL mỗi request. Chỉ đổi GC nếu bằng chứng cho thấy pause là vấn đề; nếu GC bận vì object sống vừa đủ lâu và cấp phát nhanh thì đổi GC không cứu được: lab J3 thấy ZGC chuyển pause thành khoảng 4,8 s allocation stall.

??? note "Đáp án 2"

    JIT có thể đã loại bỏ phép tính (kết quả không dùng tới) hoặc gộp nó thành hằng số; phép đo còn có thể rơi vào lúc code chưa được biên dịch. Dùng JMH, hoặc ít nhất dùng kết quả và cho dữ liệu đầu vào thay đổi.

??? note "Đáp án 3"

    Thường là nên, với `settings=default` và file ghi có giới hạn. Lab J13 đo overhead khoảng 1–9% với `default` trên một tải cấp phát rất dày đặc (thường nhẹ hơn trên tải thật), đổi lại có dữ liệu để xem lại ngay sau sự cố.

??? note "Đáp án 4"

    Ghi có theo batch và trong transaction không (lab J11: khoảng 100 lần chênh lệch)? Nếu qua Hibernate, id có phải IDENTITY không (lab J12: tắt batching) và session có giữ quá nhiều entity không? Có đọc hay ghi từng dòng theo kiểu N+1 không? Sau đó mới tới plan truy vấn và mã Java.

??? note "Đáp án 5"

    Heap tối đa là 512 MB (25% của 2 GB), và GC là **Serial** vì 1 CPU không đạt server-class (lab J0). Nếu cần G1, cấp ít nhất 2 CPU hoặc chỉ định `-XX:+UseG1GC`; đặt `-XX:MaxRAMPercentage` theo lượng bộ nhớ ngoài heap.

## 11. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J13
python docs/java/labs/run_db_lab.py --run --output artifacts/runs/<thư-mục-mới> --docker-data D:/
```

## 12. Học tiếp

- [GC](../jvm/gc.md), [JIT](../jvm/jit_compiler.md): cơ chế đằng sau các cờ.
- [JDBC](../data/jdbc.md), [JPA/Hibernate](../data/jpa_hibernate.md): nơi phần lớn thời gian nằm.
