---
title: "JIT Compiler & JVM Performance (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "HotSpot JDK 21 (Eclipse Temurin 21.0.13.1+2, Linux x64, 2 CPU / 2 GB container); ngưỡng và cấp độ theo mã nguồn tag jdk-21.0.13+9; khung \"Java 11 khác gì\""
source_count: 5
---

# JIT Compiler & JVM Performance (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Runtime Data Areas](runtime_data_areas.md) · Học tiếp: [GC](gc.md), [Performance tuning](../core/performance_tuning.md).

**Bài này dành cho ai:** người thấy ứng dụng Java "chậm lúc đầu rồi nhanh dần", hoặc đọc micro-benchmark tự viết ra kết quả vô lý, và muốn hiểu JVM biến bytecode thành mã máy ra sao.

**Học xong bạn làm được:**

1. Kể các cấp độ biên dịch của HotSpot (0 tới 4) và khi nào một method lên cấp.
2. Giải thích hai tối ưu có tác động lớn nhất: inlining và escape analysis, kèm số đo.
3. Tránh ba lỗi kinh điển khi đo hiệu năng Java: không warmup, code bị loại bỏ, đo lẫn lần biên dịch.

Số đo lấy từ lab **J4** (Temurin 21.0.13.1+2, container 2 CPU / 2 GB); ngưỡng lấy từ `-XX:+PrintFlagsFinal` và mã nguồn tag [`jdk-21.0.13+9`](https://github.com/openjdk/jdk21u/tree/jdk-21.0.13+9).

<span id="what-jit-compiler-la-gi"></span>

## 1. Vì sao cần JIT

JVM bắt đầu bằng cách **thông dịch** bytecode: đọc từng lệnh và làm theo. Đơn giản, khởi động ngay, nhưng chậm. **JIT** (just-in-time compiler) quan sát method nào chạy nhiều, rồi biên dịch riêng những method đó sang mã máy, dựa trên những gì đã thấy lúc chạy (kiểu thật của object, nhánh nào hay đi).

Ý chính: JIT **đánh cược** dựa trên quan sát. Ví dụ chỉ thấy một kiểu cài đặt của interface, nó biên dịch như thể chỉ có kiểu đó. Nếu sau đó giả định sai, mã máy bị bỏ và method quay về thông dịch (deoptimization, §4).

<span id="how-tiered-compilation-java-7"></span>
<span id="how-thresholds"></span>

## 2. Năm cấp độ và đường đi thường gặp

Mã nguồn HotSpot ([compilationPolicy.hpp](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/hotspot/share/compiler/compilationPolicy.hpp)) định nghĩa:

| Cấp | Ai biên dịch | Đặc điểm |
|---|---|---|
| 0 | Interpreter | Thông dịch, có đếm số lần gọi |
| 1 | C1 | Tối ưu đầy đủ của C1, không thu profile (method tầm thường) |
| 2 | C1 | Chỉ đếm lời gọi và vòng lặp |
| 3 | C1 | Thu profile đầy đủ: kiểu thật, nhánh |
| 4 | C2 | Tối ưu mạnh dựa trên profile |

Đường thường gặp: **0 → 3 → 4**. Method được gọi quá `Tier3InvocationThreshold = 200` lần (hoặc gọi ít hơn nhưng có vòng lặp nhiều) thì lên cấp 3; quá `Tier4InvocationThreshold = 5000` lần ở cấp 3 thì lên C2. Các giá trị khác (đếm vòng lặp, ngưỡng tối thiểu) xem bằng `-XX:+PrintFlagsFinal` (các cờ `-XX` được mô tả ở [trang man của `java`](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)); lab J0 (run r7) ghi `Tier3BackEdgeThreshold = 60000`, `Tier4BackEdgeThreshold = 40000`. Ngưỡng thực tế còn co giãn theo độ bận của hàng đợi biên dịch.

**Lab J4,** `-XX:+PrintCompilation` cho method nóng `JitLab::hot`:

```text
  81       3       JitLab::hot (17 bytes)                       ← C1, cấp 3
  84       4       JitLab::hot (17 bytes)                       ← C2, cấp 4
  81       3       JitLab::hot (17 bytes)   made not entrant    ← bản cấp 3 bị bỏ, từ giờ dùng bản C2
```

Container 2 CPU có `CICompilerCount = 2` thread biên dịch, 4 CPU có 3 (lab J0). Biên dịch chạy ở thread nền, song song với ứng dụng: trên máy ít CPU, giai đoạn warmup tranh CPU với chính ứng dụng.

<span id="6-on-stack-replacement-osr"></span>

**On-stack replacement (OSR):** một method chỉ gọi một lần nhưng có vòng lặp chạy hàng triệu vòng (như `main`) vẫn được biên dịch: JIT thay mã đang chạy **ngay giữa vòng lặp**. Trong `PrintCompilation`, dòng OSR có dấu `%`.

<span id="warmup-time"></span>

**Warmup:** vì vậy vài chục giây đầu sau khi khởi động, ứng dụng chậm hơn hẳn. Lab J4: vòng đo đầu tiên (10 triệu lời gọi) còn cấp phát 450.792 byte vì method chưa lên C2; từ vòng thứ hai trở đi là 0.

<span id="how-jit-optimizations"></span>
<span id="1-method-inlining-quan-trong-nhat"></span>

## 3. Hai tối ưu quan trọng nhất

### 3.1 Inlining: chép thân method vào chỗ gọi

Gọi method tốn chi phí (đẩy frame, nhảy), và quan trọng hơn: nó là bức tường che tầm nhìn của bộ tối ưu. **Inlining** chép thân method được gọi vào chỗ gọi, nhờ đó mọi tối ưu khác thấy được cả hai phía.

Ngưỡng mặc định (lab J0, run r7, JDK 21): method dưới **35 byte** bytecode được inline ngay (`MaxInlineSize`); method nóng được inline tới **325 byte** (`FreqInlineSize`); tối đa **15** tầng lồng nhau (`MaxInlineLevel`).

<span id="small-methods-de-inline"></span>
<span id="giu-monomorphic-call-sites"></span>
<span id="7-devirtualization"></span>

**Devirtualization:** `list.size()` với `List` là interface. Nếu profile chỉ thấy `ArrayList` ở chỗ gọi này (*monomorphic*), C2 inline thẳng `ArrayList.size()` kèm một phép kiểm tra kiểu rẻ. Hai kiểu (*bimorphic*) vẫn inline được; nhiều hơn (*megamorphic*) thì quay về gọi ảo. Đây là lý do getter nhỏ và setter gần như miễn phí, và lý do một chỗ gọi nhận quá nhiều kiểu khác nhau có thể chậm đi bất ngờ.

<span id="2-escape-analysis"></span>

### 3.2 Escape analysis: object không thoát thì không cần cấp phát

Nếu C2 chứng minh một object **không thoát** khỏi method (không được trả về, không gán vào field, không truyền cho code không inline được), nó có thể bỏ việc cấp phát và giữ các field trong thanh ghi (*scalar replacement*).

**Lab J4:** `hot(i)` tạo `new Point(i, i + 1)` rồi chỉ đọc hai field. Mỗi vòng đo gồm 10 triệu lời gọi:

| Cấu hình | Byte cấp phát mỗi vòng (sau warmup) | Thời gian mỗi vòng |
|---|---|---|
| Mặc định (`DoEscapeAnalysis = true`) | **0** | 3–4 ms |
| `-XX:-DoEscapeAnalysis` | **240.000.000** (24 byte × 10 triệu) | 21–29 ms |

Object không bao giờ được tạo ra, nên GC không có gì để dọn. Đổi lại, tối ưu này mong manh: chỉ cần object được đưa vào một collection hay một field, nó thoát, và cấp phát quay lại.

<span id="3-loop-optimizations"></span>
<span id="4-constant-folding-propagation"></span>
<span id="5-dead-code-elimination"></span>

### 3.3 Các tối ưu khác

| Tối ưu | Ý tưởng |
|---|---|
| Gộp hằng số (constant folding) | `x * 60 * 60` thành `x * 3600` lúc biên dịch |
| Loại code chết | Kết quả không ai dùng thì không tính |
| Tối ưu vòng lặp | Đưa phép tính không đổi ra ngoài vòng, bỏ kiểm tra biên mảng khi chứng minh được |
| Khóa: loại bỏ, gộp | Lock trên object không thoát thì bỏ; nhiều lock liên tiếp trên cùng object thì gộp |

**Dễ nhầm:** "đưa phép tính không đổi ra ngoài vòng" chính là lý do lab J2 thấy một thread đọc biến không `volatile` **không bao giờ** thấy giá trị mới: C2 được phép đọc biến một lần rồi lặp mãi ([Java Memory Model §3](java_memory_model.md#3-volatile-u-cho-co-khong-u-cho-em)).

<span id="how-deoptimization"></span>

## 4. Deoptimization: khi cược sai

Mã C2 dựa trên giả định ("chỉ có `ArrayList`", "nhánh này chưa bao giờ đi"). Khi giả định sai, JVM **bỏ** mã đó (`made not entrant` trong log), quay về thông dịch hoặc C1, rồi biên dịch lại với profile mới. Một lần thì không sao; lặp đi lặp lại (nạp class mới làm hỏng giả định, chỗ gọi đổi kiểu theo giai đoạn) thì CPU tốn cho biên dịch. Theo dõi bằng `-XX:+PrintCompilation` hoặc sự kiện `jdk.Deoptimization` của JFR.

<span id="3-code-cache-exhaustion-warning"></span>

**Code cache đầy:** mã máy nằm trong code cache, ngoài heap (`ReservedCodeCacheSize` = 240 MB, `SegmentedCodeCache = true`, lab). Khi đầy, JVM ghi cảnh báo *"CodeCache is full. Compiler has been disabled"*, các method mới phải chạy thông dịch, và ứng dụng chậm hẳn. Hiếm gặp, chủ yếu với ứng dụng rất lớn hoặc sinh code liên tục.

<span id="when-hieu-jit-e-viet-code-hieu-qua-hon"></span>
<span id="2-jmh-microbenchmark-ung-cach"></span>

## 5. Đo hiệu năng Java cho đúng

Ba cái bẫy, đều do JIT:

| Bẫy | Chuyện gì xảy ra | Cách tránh |
|---|---|---|
| Không warmup | Đo lúc method còn thông dịch hoặc ở C1 | Chạy vài vòng bỏ đi trước khi đo (lab J4 bỏ vòng đầu) |
| Code chết | Kết quả không dùng tới, C2 bỏ luôn phép tính, thời gian gần 0 | Dùng kết quả (cộng dồn rồi in ra, như `sum` trong J4); JMH có `Blackhole` |
| Đo lẫn biên dịch, GC | Một vòng chậm bất thường vì JIT hay GC chen vào | Lặp nhiều vòng, nhìn trung vị; in `-Xlog:gc` và `PrintCompilation` kèm theo |

Cho benchmark nghiêm túc, dùng **JMH**: nó lo warmup, fork JVM riêng, chống code chết. Các lab trong topic này không dùng JMH, nên con số thời gian của chúng chỉ đọc như tỉ lệ; con số đếm (byte cấp phát, số lần) mới đáng tin.

<span id="how-jvm-profiling-tools"></span>
<span id="java-flight-recorder-jfr"></span>
<span id="async-profiler"></span>
<span id="jvm-diagnostic-flags"></span>

## 6. Công cụ nhìn vào JIT và CPU

| Công cụ | Dùng khi | Ghi chú |
|---|---|---|
| `-XX:+PrintCompilation` | Xem method nào được biên dịch, cấp mấy, có deopt không | Có sẵn, rẻ |
| **JFR** (`-XX:StartFlightRecording`) | Profile CPU, cấp phát, lock, GC trong production | Có sẵn trong JDK, overhead thấp, mở bằng JDK Mission Control ([JFR API](https://docs.oracle.com/en/java/javase/21/jfapi/)) |
| async-profiler | Flame graph CPU và cấp phát chính xác, kể cả code native | Công cụ ngoài, cần quyền perf trên Linux |
| `jcmd <pid> Compiler.codecache` | Tình trạng code cache | |

<span id="components-graalvm"></span>
<span id="compare-interpreter-vs-jit-vs-aot"></span>

## 7. Thông dịch, JIT và AOT

| | Thông dịch | JIT (HotSpot) | AOT (GraalVM native image) |
|---|---|---|---|
| Khởi động | Nhanh | Nhanh, nhưng chậm trong lúc warmup | Rất nhanh, không warmup |
| Hiệu năng ổn định | Chậm | Cao nhất, nhờ profile thật | Thường thấp hơn JIT đỉnh, trừ khi có profile |
| Bộ nhớ | Thấp | Cần thêm code cache, thread biên dịch | Thấp |
| Hạn chế | — | — | Reflection, proxy, class sinh lúc chạy phải khai báo trước |

AOT hợp với CLI và serverless (khởi động là chính). Dịch vụ chạy lâu thường được lợi từ JIT. Chi tiết ở [GraalVM native](../modern/graalvm_native.md).

## 8. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Hai trình biên dịch, nhiều cấp | Mã nguồn compilationPolicy: C1 nhanh để có mã máy sớm, cấp 3 thu profile cho C2 | Có cả khởi động nhanh lẫn hiệu năng đỉnh, đổi lại phức tạp và tốn CPU lúc warmup |
| Tối ưu dựa trên quan sát, có deopt | Mô tả cấp 4: "C2 with full profile guided optimization" | Tối ưu mạnh hơn trình biên dịch tĩnh được, vì biết kiểu thật lúc chạy |
| Escape analysis | Cờ `DoEscapeAnalysis` bật mặc định | Bù cho việc Java bắt mọi object nằm trên heap |

<span id="trade-offs"></span>

## 9. Trade-off

| Lựa chọn | Được | Mất |
|---|---|---|
| Để mặc định (tiered) | Khởi động và hiệu năng đỉnh đều tốt | Warmup tốn CPU |
| `-XX:TieredStopAtLevel=1` (chỉ C1) | Khởi động nhanh, ít CPU, ít bộ nhớ (hợp tool, test) | Mất hiệu năng đỉnh của C2 |
| GraalVM native image | Khởi động tức thì, bộ nhớ thấp | Build lâu, hạn chế reflection, hiệu năng đỉnh thường thấp hơn |
| Gom logic vào method khổng lồ | — | Vượt ngưỡng inline (325 byte), mất tối ưu |

<span id="real-world-usage-production"></span>
<span id="1-jvm-tuning-cho-low-latency"></span>

## 10. Trong production

- **Warmup trước khi nhận tải:** gửi request mẫu trước khi đưa instance vào load balancer, hoặc tăng tải từ từ. Readiness probe báo sẵn sàng ngay khi port mở là để instance lạnh nhận tải đầy đủ.
- **Đừng đặt CPU limit quá thấp:** 1 CPU nghĩa là thread biên dịch tranh CPU với request trong suốt warmup (lab J0: `CICompilerCount = 2` ngay cả khi chỉ có 1 CPU).
- **Profile bằng JFR trước khi "tối ưu":** hầu hết method không đáng tối ưu; phần nóng thường ở I/O, khóa và cấp phát.

!!! note "Java 11 khác gì"
    Cơ chế tiered, C1, C2, các cấp 0–4 giống nhau. Java 11 còn có trình biên dịch thử nghiệm Graal JIT (`-XX:+UseJVMCICompiler`) và AOT thử nghiệm `jaotc`; cả hai đã bị gỡ khỏi OpenJDK từ JDK 17 ([JEP 410](https://openjdk.org/jeps/410)). Với code thông thường, khác biệt hiệu năng giữa C2 của 11 và 21 nhỏ hơn khác biệt do GC và virtual thread.

## 11. Tự giải thích theo Feynman

1. Một API chậm trong 30 giây đầu sau mỗi lần deploy rồi bình thường. Giải thích bằng các cấp biên dịch, và nêu hai cách giảm.
2. Benchmark tự viết đo một hàm tính toán ra 0,3 ns mỗi lần. Chuyện gì có thể đã xảy ra?
3. Vì sao lab J4 với `-XX:-DoEscapeAnalysis` cấp phát đúng 240 MB cho 10 triệu lời gọi?
4. Đồng nghiệp gộp năm method nhỏ thành một method 600 byte "cho đỡ tốn lời gọi". Có nhanh hơn không?
5. Log có cảnh báo "CodeCache is full. Compiler has been disabled". Hậu quả và hướng xử lý?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §5 · câu 3 → §3.2 · câu 4 → §3.1 · câu 5 → §4.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Lúc đầu method chạy thông dịch, rồi lên C1 cấp 3 (thu profile, chậm hơn mã cuối), rồi mới lên C2. Hai cách: warmup bằng request mẫu trước khi nhận tải thật; đảm bảo đủ CPU để thread biên dịch không tranh với request. (Các cách nâng cao hơn: CDS cho ứng dụng để nạp class nhanh, hoặc AOT.)

??? note "Đáp án 2"

    Kết quả hàm không được dùng nên C2 loại bỏ luôn phép tính (code chết), hoặc giá trị đầu vào là hằng số nên phép tính được gộp lúc biên dịch. Dùng kết quả (cộng dồn và in ra), cho đầu vào thay đổi, và tốt nhất dùng JMH với `Blackhole`.

??? note "Đáp án 3"

    Không có escape analysis, mỗi `new Point(x, y)` thực sự cấp phát một object 24 byte (header 12 + hai `int` 8 + đệm 4, xem [Runtime Data Areas §5.2](runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte)). 10 triệu × 24 = 240.000.000 byte.

??? note "Đáp án 4"

    Thường là **chậm hơn**. Method nhỏ vốn được inline miễn phí (dưới 35 byte luôn inline, method nóng tới 325 byte). Method 600 byte vượt ngưỡng nên không được inline vào chỗ gọi, các tối ưu xuyên method mất đi. Viết method nhỏ, rõ ràng; để JIT gộp.

??? note "Đáp án 5"

    Code cache (240 MB mặc định) đã đầy nên JIT ngừng biên dịch method mới: chúng chạy thông dịch, CPU tăng, độ trễ tăng. Kiểm bằng `jcmd <pid> Compiler.codecache`; nếu ứng dụng thật sự lớn thì tăng `-XX:ReservedCodeCacheSize`, còn nếu code cache đầy dần theo thời gian thì tìm nguồn sinh code liên tục (class động, deopt lặp lại).

## 12. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J4
java -XX:+PrintCompilation -cp . YourMain | grep YourClass
```

## 13. Học tiếp

- [GC](gc.md): object không bị escape analysis loại bỏ sẽ được dọn thế nào.
- [Java Memory Model](java_memory_model.md): vì sao tối ưu của JIT làm thay đổi những gì thread khác nhìn thấy.
- [Performance tuning](../core/performance_tuning.md): quy trình đo và tối ưu ở mức ứng dụng.

<span id="ghi-chu-chu-e-tiep-theo"></span>
