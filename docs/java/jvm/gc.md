---
title: "Garbage Collection (GC) – JVM Memory Management"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "HotSpot JDK 21 (Eclipse Temurin 21.0.13.1+2, Linux x64, container); số đo lab J0, J3; HotSpot GC Tuning Guide 21; khung \"Java 11 khác gì\" đối chiếu Temurin 11.0.33.1+1"
source_count: 13
---

# Garbage Collection (GC) – JVM Memory Management

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Runtime Data Areas](runtime_data_areas.md) · Học tiếp: [JIT](jit_compiler.md), [Performance tuning](../core/performance_tuning.md).

**Bài này dành cho ai:** người cần chọn GC và kích thước heap cho một dịch vụ, đọc được GC log, hoặc đang điều tra độ trễ tăng vọt và bộ nhớ tăng dần.

**Học xong bạn làm được:**

1. Giải thích vì sao HotSpot chia heap theo thế hệ, và một object đi từ lúc `new` tới lúc bị thu hồi qua những đâu.
2. Chọn giữa Serial, Parallel, G1 và ZGC cho một yêu cầu cụ thể, dựa trên số đo pause và thông lượng.
3. Biết JVM tự chọn GC và heap thế nào trong container, và vì sao một pod 1 CPU lại chạy Serial GC.

Số đo lấy từ lab **J0** (cấu hình tự chọn) và **J3** (một tải cấp phát dưới bốn collector), Temurin 21.0.13.1+2, container 2 CPU / 2 GB. Nguồn chính: [HotSpot GC Tuning Guide 21](https://docs.oracle.com/en/java/javase/21/gctuning/available-collectors.html) và mã nguồn tag [`jdk-21.0.13+9`](https://github.com/openjdk/jdk21u/tree/jdk-21.0.13+9).

<span id="what-garbage-collection-la-gi"></span>
<span id="why-tai-sao-hieu-gc-quan-trong"></span>

## 1. GC làm gì, và cái giá là gì

Java không có `free()`. GC tự tìm object **không còn ai tham chiếu** và lấy lại chỗ. "Còn ai tham chiếu" được tính từ các **gốc** (GC roots): biến cục bộ trong stack của các thread, field static, tham chiếu từ code native. Object nào đi từ gốc theo chuỗi tham chiếu mà tới được thì còn sống; còn lại là rác.

Cái giá có hai dạng, và mỗi collector đổi cái này lấy cái kia:

| Cái giá | Nghĩa | Ai quan tâm |
|---|---|---|
| **Pause** | Thời gian mọi thread ứng dụng bị dừng (stop-the-world) | Dịch vụ có cam kết độ trễ (p99) |
| **Thông lượng** | Phần CPU dành cho GC thay vì cho ứng dụng | Batch, xử lý dữ liệu |
| **Bộ nhớ thừa** | Heap phải lớn hơn dữ liệu sống bao nhiêu để GC chạy thoải mái | Mọi người trả tiền RAM |

<span id="how-gc-algorithms-co-ban"></span>
<span id="1-mark-sweep"></span>
<span id="2-mark-compact"></span>
<span id="3-copying-young-gen"></span>

## 2. Ba cách dọn cơ bản

| Cách | Làm gì | Ưu | Nhược |
|---|---|---|---|
| Mark-sweep | Đánh dấu object sống, quét bỏ phần còn lại | Không di chuyển object | Bộ nhớ bị phân mảnh |
| Mark-compact | Đánh dấu rồi dồn object sống về một phía | Hết phân mảnh | Phải cập nhật mọi tham chiếu, tốn thời gian |
| Copying | Chép object sống sang vùng trống, bỏ cả vùng cũ | Nhanh khi ít object sống | Cần thêm một vùng trống |

<span id="4-generational-gc-hotspot-default"></span>
<span id="how-heap-layout-hotspot-jvm"></span>
<span id="young-generation"></span>
<span id="old-generation-tenured"></span>

### 2.1 Thế hệ: vì sao chia heap làm hai

Quan sát thực nghiệm (*giả thuyết thế hệ yếu*): **phần lớn object chết rất trẻ**. Một request tạo hàng nghìn object tạm, xong request là chúng thành rác. Vì vậy HotSpot chia heap:

| Vùng | Chứa gì | Dọn thế nào |
|---|---|---|
| **Young**: Eden + 2 Survivor | Object mới tạo | Thường xuyên, bằng copying: chỉ chép số ít object còn sống |
| **Old** (tenured) | Object đã sống qua nhiều lần dọn young | Hiếm hơn, tốn hơn |

Đường đi của một object: tạo ở Eden → sống sót qua một lần dọn young thì sang Survivor, tuổi tăng 1 → đủ tuổi (tối đa `MaxTenuringThreshold = 15`, lab J0) thì được đưa lên Old. Dọn young chỉ tốn thời gian theo số object **còn sống**, không theo số object chết: một Eden đầy rác dọn rất nhanh.

**Dễ nhầm:** "object sống lâu thì tốn GC" là ngược. Object sống lâu ở Old gần như không tốn gì cho tới khi Old đầy. Thứ tốn là object **sống vừa đủ lâu** để bị chép qua Survivor rồi lên Old rồi mới chết (cache ngắn hạn, buffer giữ qua nhiều request).

<span id="how-gc-implementations"></span>

## 3. Các collector trong JDK 21, và JVM tự chọn cái nào

| Collector | Bật bằng | Pause | Hợp với |
|---|---|---|---|
| <span id="serial-gc"></span>**Serial** | `-XX:+UseSerialGC` | Dừng toàn bộ, một thread dọn | Heap nhỏ, 1 CPU |
| <span id="parallel-gc-throughput-gc"></span>**Parallel** | `-XX:+UseParallelGC` | Dừng toàn bộ, nhiều thread dọn | Batch, ưu tiên thông lượng |
| <span id="g1-gc-garbage-first"></span>**G1** | `-XX:+UseG1GC` (mặc định trên server-class) | Dừng theo mục tiêu, mặc định 200 ms; phần đánh dấu Old chạy song song | Dịch vụ thông thường |
| <span id="zgc-z-garbage-collector"></span>**ZGC** | `-XX:+UseZGC`, thêm `-XX:+ZGenerational` trên JDK 21 | Dưới mili giây, gần như mọi việc chạy song song | Độ trễ thấp, heap lớn |
| <span id="shenandoah-gc"></span>**Shenandoah** | `-XX:+UseShenandoahGC` (có trong bản Temurin 21) | Thấp, song song | Độ trễ thấp |

**JVM tự chọn thế nào.** Mã nguồn ([gcConfig.cpp](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/hotspot/share/gc/shared/gcConfig.cpp), [os.cpp](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/hotspot/share/runtime/os.cpp)): nếu máy là **server-class**, tức ít nhất **2 CPU** và ít nhất **2 GB trừ 256 MB** bộ nhớ, thì chọn G1; nếu không, chọn Serial. Trong container, "CPU" và "bộ nhớ" là giới hạn của container.

**Lab J0:**

| Container | GC được chọn | Heap tối đa |
|---|---|---|
| 1 CPU, 1 GB | Serial | 256 MB |
| 1 CPU, 2 GB | **Serial** (thiếu CPU) | 512 MB |
| 2 CPU, 1 GB | **Serial** (thiếu bộ nhớ) | 256 MB |
| 2 CPU, 2 GB | G1 | 512 MB |
| 4 CPU, 8 GB | G1 | 2.048 MB |

Hệ quả thực tế: pod Kubernetes đặt `limits.cpu: 1` sẽ chạy **Serial GC** nếu không chỉ định GC, dù heap vài GB. Muốn G1 thì cấp ít nhất 2 CPU, hoặc chỉ định `-XX:+UseG1GC`.

!!! note "ZGC trên JDK 21"
    JDK 21 có ZGC thế hệ ([JEP 439](https://openjdk.org/jeps/439)) nhưng **không bật mặc định**: lab J0 (run r7) ghi `ZGenerational = false`. Phải thêm `-XX:+ZGenerational`. Từ JDK 23 chế độ thế hệ là mặc định ([JEP 474](https://openjdk.org/jeps/474)), và JDK 24 bỏ hẳn chế độ không thế hệ ([JEP 490](https://openjdk.org/jeps/490)).

## 4. Số đo: một tải, bốn collector

**Lab J3** (run `t11-lab-2026-12-25-r7`): chương trình giữ một "cửa sổ" gồm N object 1 KB, liên tục thay ngẫu nhiên một phần tử cũ bằng phần tử mới (phần tử cũ thành rác) và tạo thêm rác rất ngắn hạn. Heap cố định 768 MB (`-Xms768m -Xmx768m`), chạy 10 giây, container 2 CPU / 2 GB, mỗi cấu hình hai lần. Hai kịch bản chỉ khác N:

| Kịch bản | Cửa sổ | Dữ liệu sống | Một object trong cửa sổ sống khoảng (tính tay: N chia số thao tác mỗi giây) |
|---|---|---|---|
| **A: object chết rất trẻ** | 50.000 | Khoảng 50 MB | 5 ms |
| **B: object sống vừa đủ lâu** | 200.000 | Khoảng 200 MB (heap còn lại sau Full GC: 198–200 MB) | 60 ms |

Ở cả hai kịch bản, heap đều lớn hơn dữ liệu sống nhiều lần (B: khoảng 3,8 lần). Khác biệt nằm ở **tuổi thọ** của object.

**Kịch bản A** (lần 1 / lần 2):

| Collector | Thông lượng (triệu thao tác/giây) | Tổng thời gian dừng | Dừng lâu nhất | Allocation stall |
|---|---|---|---|---|
| Serial | 8,3 / 8,7 | 4,1 s / 4,2 s | 35,7 / 37,3 ms | — |
| Parallel | 7,6 / 9,6 | 3,6 s / 3,8 s | 21,4 / 17,5 ms | — |
| **G1** | **10,9 / 10,6** | 2,0 s / 2,0 s | 17,0 / 14,1 ms | — |
| **ZGC thế hệ** | 8,0 / 10,0 | **0,014 s / 0,013 s** | **0,42 / 0,09 ms** | 0 |

**Kịch bản B:**

| Collector | Thông lượng (triệu/giây) | Tổng thời gian dừng | Dừng lâu nhất | Full GC | Allocation stall (số lần; tổng; lâu nhất) |
|---|---|---|---|---|---|
| Serial | 3,8 / 3,5 | 7,0 s / 7,0 s | 106 / 95 ms | 60 / 56 | — |
| Parallel | 3,6 / 3,9 | 7,0 s / 7,0 s | 66 / 65 ms | 53 / 57 | — |
| G1 | 3,4 / 2,7 | 6,9 s / 6,9 s | 61 / 155 ms | 41 / 33 | — |
| ZGC thế hệ | 3,1 / 2,8 | 0,007 s / 0,007 s | 0,12 / 0,03 ms | 0 | **1.164 lần; 4,8 s; 66 ms** / **1.043 lần; 4,9 s; 68 ms** |

*Allocation stall* là khi một thread của ứng dụng muốn cấp phát mà ZGC chưa giải phóng kịp chỗ, nên thread đó **phải chờ**. Nó không phải safepoint pause (các thread khác vẫn chạy), nhưng với thread bị chặn thì kết quả như nhau: request đứng lại. GC log (`-Xlog:gc`) ghi mỗi lần stall thành một dòng `Allocation Stall (<tên thread>) <thời gian>ms`, và các chu kỳ GC bị stall kích hoạt hiện là `Minor Collection (Allocation Stall)` (có trong log đã lưu của r7).

**Đọc kết quả cho đúng:**

1. **Kịch bản A là trường hợp GC thích:** object chết trước lần dọn young kế tiếp, nên dọn young gần như chỉ bỏ rác. G1 có thông lượng cao nhất với pause dưới 17 ms; ZGC giữ pause dưới 0,5 ms, không có stall, đổi lại thông lượng không cao nhất vì việc dọn chạy song song và tranh CPU với ứng dụng.
2. **Kịch bản B làm mọi collector khổ, kể cả ZGC.** Object sống khoảng 60 ms, gần bằng khoảng cách giữa hai lần dọn young: mỗi lần dọn phải **chép** phần lớn cửa sổ sang Survivor, nhiều object bị đẩy lên Old rồi mới chết ở đó, Old đầy nhanh và kéo theo Full GC. Đây chính là trường hợp "object sống vừa đủ lâu" ở mục 2.1. Serial, Parallel, G1 dừng khoảng 7 trên 10 giây. ZGC không có pause dài, nhưng thread ứng dụng **bị chặn khoảng 4,8–4,9 giây** vì allocation stall, lần dài nhất khoảng 66–68 ms, ngang pause của G1.
3. **Bài học:** ZGC đổi pause lấy việc dọn song song; khi tốc độ tạo rác sống vừa vượt khả năng dọn, độ trễ quay lại dưới dạng stall. Cách chữa kịch bản B không phải chọn collector, mà là **giảm số object sống vừa đủ lâu hoặc giảm tốc độ cấp phát** (cache có giới hạn, tái dùng buffer, xử lý theo luồng thay vì gom), hoặc cho thêm heap để ZGC có khoảng đệm (hợp lý theo cơ chế nhưng lab chưa đo trường hợp heap lớn hơn). Khi theo dõi ZGC, luôn đếm cả `Allocation Stall`, không chỉ pause.
4. Đây là một tải tổng hợp trên 2 CPU, mỗi cấu hình hai lần, không phải benchmark; thứ tự giữa các collector có thể khác với ứng dụng của bạn. Phần đáng tin là các tính chất: pause của ZGC dưới mili giây, stall xuất hiện khi object sống vừa đủ lâu với tốc độ cấp phát cao, và collector dừng toàn bộ tốn phần lớn thời gian trong trường hợp đó.

<span id="how-reference-types"></span>

## 5. Bốn loại tham chiếu

| Loại | GC thu hồi khi | Dùng cho |
|---|---|---|
| Strong (mặc định) | Không còn đường tới từ gốc | Mọi thứ |
| `SoftReference` | Bộ nhớ thiếu (theo chính sách LRU của JVM) | Cache "nếu còn chỗ" (ít khi là lựa chọn tốt) |
| `WeakReference` | Ngay lần GC kế tiếp khi chỉ còn tham chiếu weak | `WeakHashMap`, metadata gắn vào object |
| `PhantomReference` | Sau khi object đã chết, để dọn tài nguyên | `Cleaner`, thay cho `finalize()` |

Nguồn: [`java.lang.ref`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ref/package-summary.html). `finalize()` đã bị đánh dấu sẽ bỏ ([JEP 421](https://openjdk.org/jeps/421)); dùng `try-with-resources` hoặc `Cleaner`.

**Dễ nhầm:** cache bằng `SoftReference` làm GC khó đoán: heap luôn trông đầy, và cache bị xóa hàng loạt đúng lúc áp lực cao. Một cache có giới hạn kích thước (Caffeine, hay `LinkedHashMap` có giới hạn) dễ kiểm soát hơn.

<span id="how-gc-monitoring-tuning"></span>
<span id="gc-log"></span>

## 6. Đọc GC log

Bật log (JDK 9+): `-Xlog:gc*:file=gc.log:time,uptime:filecount=5,filesize=20m`. Hai dòng G1 thật từ lab J3 (r7), một ở mỗi kịch bản của §4:

```text
[10.002s][info][gc] GC(276) Pause Young (Normal) (G1 Evacuation Pause) 496M->86M(768M) 9.208ms     ← kịch bản A
[10.012s][info][gc] GC(503) Pause Young (Normal) (G1 Evacuation Pause) 508M->434M(768M) 19.208ms   ← kịch bản B
```

| Phần | Nghĩa |
|---|---|
| `GC(276)` | Lần GC thứ 276 |
| `Pause Young (Normal)` | Dừng để dọn young |
| `496M->86M(768M)` | Heap đã dùng trước → sau (dung lượng heap) |
| `9.208ms` | Thời gian dừng |

So hai dòng: ở A, một lần dọn young bỏ được 410 MB vì gần như mọi thứ là rác, và mất 9 ms. Ở B, chỉ bỏ được 74 MB vì phần lớn object còn sống và phải chép, và mất gấp đôi thời gian. Tỉ lệ "heap trước → sau" của young GC là cách nhanh nhất để thấy object của bạn chết trẻ hay không.

Dấu hiệu cần chú ý: heap **sau** GC tăng dần qua thời gian (rò bộ nhớ hoặc dữ liệu sống tăng), xuất hiện `Pause Full` (G1 phải dừng toàn bộ để dọn: heap quá nhỏ so với dữ liệu sống, object sống vừa đủ lâu được đẩy lên Old quá nhanh như kịch bản B ở §4, hoặc object khổng lồ), thời gian dừng tăng theo heap đã dùng.

### 6.1 G1 hoạt động thế nào, ở mức đủ dùng

G1 chia heap thành các **region** bằng nhau (1 MB với heap 512 MB–2 GB, lab J0), region nào cũng có thể là Eden, Survivor, Old hay *humongous*. Mỗi lần dừng, nó chọn số region dọn được trong mục tiêu `MaxGCPauseMillis` (G1 đặt mặc định **200 ms**, [g1Arguments.cpp](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/hotspot/share/gc/g1/g1Arguments.cpp)), ưu tiên region nhiều rác nhất: đó là nghĩa của "Garbage-First". Khi Old chiếm khoảng 45% heap (`InitiatingHeapOccupancyPercent = 45`, và mặc định G1 tự điều chỉnh mốc này: `G1UseAdaptiveIHOP = true`), G1 bắt đầu đánh dấu Old song song với ứng dụng, rồi gộp region Old vào các lần dọn *mixed*.

**Object khổng lồ (humongous):** object lớn từ **nửa region** trở lên được cấp phát thẳng vào region riêng ([G1 guide](https://docs.oracle.com/en/java/javase/21/gctuning/garbage-first-g1-garbage-collector1.html)). Với region 1 MB, mảng 600 KB đã là humongous. Nhiều object như vậy làm phân mảnh và có thể dẫn tới Full GC; giảm kích thước buffer hoặc tăng `-XX:G1HeapRegionSize`.

<span id="heap-sizing"></span>
<span id="gc-tuning-process"></span>

## 7. Quy trình chỉnh GC

1. **Đặt mục tiêu bằng số:** p99 độ trễ, thông lượng, ngân sách RAM.
2. **Đo dữ liệu sống và tuổi thọ object:** heap sau Full GC hoặc sau các chu kỳ mixed, và tỉ lệ heap trước → sau của young GC (§6). Heap tối đa thường đặt khoảng 2–3 lần dữ liệu sống để GC có chỗ thở (con số kinh nghiệm, kiểm lại bằng log).
3. **Để mặc định trước** (G1 trên server-class). Chỉ đổi khi log cho thấy pause vượt mục tiêu.
4. **Đổi một thứ mỗi lần, đo lại.** Cờ chỉnh nhỏ của G1 hiếm khi đáng bằng việc giảm cấp phát hay sửa kích thước heap.
5. Cần pause dưới vài mili giây và chấp nhận tốn thêm CPU: thử ZGC thế hệ.

<span id="how-memory-leak-patterns"></span>
<span id="memory-leak-analysis"></span>

## 8. Rò bộ nhớ trong Java

GC không dọn object **vẫn còn được tham chiếu** dù ứng dụng không cần nữa. Các mẫu hay gặp:

| Mẫu | Ví dụ |
|---|---|
| Collection tĩnh lớn dần | `static Map<String, Session>` không bao giờ xóa |
| Cache không giới hạn | `HashMap` làm cache, không có giới hạn hay TTL |
| Listener không hủy đăng ký | Đăng ký vào event bus của singleton rồi quên |
| `ThreadLocal` trong thread pool | Thread sống mãi nên giá trị sống mãi |
| Classloader bị giữ | Redeploy nhiều lần ([ClassLoader §5](classloader.md#5-khi-nao-class-uoc-do-khoi-bo-nho)) |

Quy trình: thấy heap sau GC tăng đều → lấy heap dump (`jcmd <pid> GC.heap_dump /tmp/h.hprof`, hoặc tự động bằng `-XX:+HeapDumpOnOutOfMemoryError`) → mở bằng Eclipse MAT → "dominator tree" chỉ ra object giữ phần lớn heap → "path to GC roots" chỉ ra ai giữ nó.

<span id="components-gc-comparison"></span>
<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy, và trade-off

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Chia thế hệ | GC Tuning Guide: phần lớn object chết trẻ | Dọn young rẻ vì chỉ chép object sống |
| G1 mặc định từ JDK 9 | [JEP 248](https://openjdk.org/jeps/248): giới hạn pause tốt hơn với chi phí thông lượng chấp nhận được | Hợp với dịch vụ hơn Parallel, vốn tối ưu thông lượng |
| Serial dưới server-class | Mã nguồn gcConfig.cpp | Với 1 CPU, GC đa thread không có lợi; chi phí quản lý thấp |
| ZGC dọn song song | JEP 439: pause độc lập với kích thước heap | Đổi CPU và bộ nhớ thừa lấy pause; lab J3 thấy thông lượng không cao nhất |

| Muốn | Chọn | Chấp nhận |
|---|---|---|
| Thông lượng tối đa, chịu pause | Parallel | Pause tỉ lệ với heap |
| Cân bằng, ít chỉnh | G1 (mặc định) | Pause vài chục ms |
| Pause dưới mili giây | ZGC thế hệ | Tốn thêm CPU, cần heap dư |
| Heap rất nhỏ, 1 CPU | Serial | Pause dài nếu heap lớn |

## 10. Hỏng thì thấy gì

| Hiện tượng | Nguyên nhân hay gặp | Bước đầu |
|---|---|---|
| p99 tăng vọt định kỳ | Pause dài, Full GC | Đọc GC log quanh mốc thời gian đó |
| `OutOfMemoryError: Java heap space` | Rò, hoặc heap quá nhỏ cho dữ liệu sống | Heap dump |
| `OutOfMemoryError: GC overhead limit exceeded` (Parallel) | GC chạy gần như liên tục mà thu được rất ít | Như trên |
| CPU cao, GC chạy liên tục, young GC bỏ được rất ít (`508M->434M`) | Nhiều object sống vừa đủ lâu với tốc độ cấp phát cao: lab J3 kịch bản B, khoảng 70% thời gian là pause (Serial/Parallel/G1) | Giảm object sống vừa và tốc độ cấp phát (JFR để tìm nguồn); thêm heap (chưa đo trong lab) |
| ZGC: pause thấp mà độ trễ vẫn cao | Allocation stall (lab J3 kịch bản B: khoảng 4,8 s trong 10 s) | Đếm `Allocation Stall` trong GC log; giảm cấp phát, hoặc thêm heap (chưa đo trong lab) |
| Pod 1 CPU pause dài bất ngờ | JVM tự chọn Serial | Kiểm `-XX:+PrintFlagsFinal \| grep Use.*GC` |

<span id="real-world-usage-production"></span>
<span id="1-g1gc-config-spring-boot-production"></span>
<span id="2-zgc-config-latency-critical"></span>
<span id="3-gc-overhead-alert"></span>

## 11. Cấu hình tham khảo

```bash
# Dịch vụ thông thường, container ≥ 2 CPU: để G1 mặc định, chỉ định cỡ heap theo % và bật log + dump
java -XX:MaxRAMPercentage=60 \
     -Xlog:gc*:file=/logs/gc.log:time,uptime:filecount=5,filesize=20m \
     -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps -jar app.jar

# Độ trễ thấp, JDK 21
java -XX:+UseZGC -XX:+ZGenerational -XX:MaxRAMPercentage=60 -jar app.jar
```

`60` ở đây là ví dụ; chọn theo phần bộ nhớ ngoài heap đo được ([Runtime Data Areas §3.2](runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh)). Cảnh báo nên có: tỉ lệ thời gian GC trên tổng thời gian (vượt khoảng 10% trong nhiều phút là đáng xem), heap sau GC tăng đều, có Full GC.

!!! note "Java 11 khác gì"
    <span id="java-8-va-truoc"></span>Java 11 chọn GC và heap y hệt Java 21 trong cả năm cấu hình của lab J0 (G1 trên server-class, Serial dưới đó). Khác biệt: ZGC trên Java 11 chỉ là thử nghiệm (cần `-XX:+UnlockExperimentalVMOptions`) và không có chế độ thế hệ; ZGC sẵn sàng production từ JDK 15 ([JEP 377](https://openjdk.org/jeps/377)). G1 của 21 cũng đã được cải tiến qua nhiều bản. Java 8 thì mặc định là Parallel, không phải G1.

## 12. Tự giải thích theo Feynman

1. Vì sao dọn một Eden 500 MB đầy rác có thể chỉ mất vài mili giây?
2. Pod có `limits.cpu: 1`, `limits.memory: 4Gi`, không cấu hình JVM. GC nào chạy, heap tối đa bao nhiêu?
3. Dịch vụ thanh toán cần p99 dưới 50 ms, hiện chạy G1 và thỉnh thoảng có pause 300 ms kèm `Pause Full`. Bạn kiểm tra gì trước khi đổi sang ZGC?
4. Theo lab J3 kịch bản B, đổi Serial sang G1, rồi sang ZGC, có cứu được độ trễ không? Vì sao?
5. Một cache `SoftReference` làm heap luôn ở mức 95%. Có phải rò bộ nhớ không?

**Sai câu nào thì đọc lại:** câu 1 → §2.1 · câu 2 → §3 · câu 3 → §6, §6.1, §7 · câu 4 → §4 · câu 5 → §5.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Dọn young bằng copying: chỉ object **còn sống** bị chép sang Survivor, phần còn lại của Eden bị bỏ cả khối. Nếu chỉ vài MB còn sống thì chi phí theo vài MB đó, không theo 500 MB.

??? note "Đáp án 2"

    1 CPU thì không đạt server-class (cần ít nhất 2 CPU), nên JVM chọn **Serial**. Heap tối đa = 25% của 4 GiB = 1 GiB. Muốn G1 thì cấp ít nhất 2 CPU hoặc thêm `-XX:+UseG1GC`.

??? note "Đáp án 3"

    `Pause Full` ở G1 nghĩa là các cách dọn bình thường không theo kịp. Kiểm: heap sau GC có tăng đều không (rò, dữ liệu sống tăng); dữ liệu sống so với heap; tỉ lệ heap trước → sau của young GC (bỏ được ít như kịch bản B ở §4 nghĩa là object sống vừa đủ lâu và bị đẩy lên Old); có nhiều object humongous không (buffer lớn hơn nửa region); tỉ lệ cấp phát có tăng đột biến không. Sửa nguyên nhân trước; ZGC giúp khi pause là vấn đề còn lại, nhưng với cùng tải đó nó sinh allocation stall (lab J3: tới 66–68 ms một lần), nên phải đo cả stall trước khi kết luận.

??? note "Đáp án 4"

    **Không, theo cách khác nhau.** Serial, Parallel và G1 đều dừng khoảng 7 trên 10 giây và có hàng chục Full GC. ZGC không có pause dài (dưới 0,2 ms), nhưng thread ứng dụng bị allocation stall tổng cộng khoảng 4,8–4,9 giây, lần dài nhất khoảng 66–68 ms. Nguyên nhân chung là object sống vừa đủ lâu (khoảng 60 ms) với tốc độ cấp phát cao, không phải heap quá nhỏ (heap gấp khoảng 3,8 lần dữ liệu sống). Chữa bằng cách giảm cấp phát hoặc số object sống vừa, hoặc thêm heap; đổi collector chỉ đổi hình thức của độ trễ.

??? note "Đáp án 5"

    Chưa chắc. Soft reference chỉ bị xóa khi bộ nhớ thiếu, nên heap đầy là hành vi bình thường của nó. Rò thật là khi object bị **tham chiếu mạnh** mãi. Nhưng cache như vậy vẫn là lựa chọn kém: khó đoán và bị xóa hàng loạt lúc áp lực cao. Dùng cache có giới hạn kích thước.

## 13. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J0,J3
docker run --rm --cpus=1 --memory=4g eclipse-temurin:21-jdk java -XX:+PrintFlagsFinal -version | grep -E "Use(Serial|G1|Parallel|Z)GC "
```

## 14. Học tiếp

- [JIT](jit_compiler.md): escape analysis loại bỏ cấp phát trước khi GC phải dọn.
- [Performance tuning](../core/performance_tuning.md): đo cấp phát bằng JFR, giảm áp lực lên GC.
- [Virtual threads](../modern/virtual_threads.md): stack của virtual thread nằm trên heap.

<span id="ghi-chu-chu-e-tiep-theo"></span>
