---
title: "JVM Runtime Data Areas & Bytecode"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "HotSpot JDK 21 (Eclipse Temurin 21.0.13.1+2, Linux x64, container); khung \"Java 11 khác gì\" đối chiếu Temurin 11.0.33.1+1; đặc tả JVMS SE 21"
source_count: 6
---

# JVM Runtime Data Areas & Bytecode

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Tổng quan Java](../java_knowledge.md) · Học tiếp: [ClassLoader](classloader.md), [GC](gc.md), [JIT](jit_compiler.md).

**Bài này dành cho ai:** người viết Java hằng ngày nhưng chưa từng nhìn vào bên trong JVM, muốn hiểu "biến này nằm ở đâu", "vì sao container bị OOMKilled dù `-Xmx` còn trống", và đọc được một stack trace hay một đoạn bytecode.

**Học xong bạn làm được:**

1. Chỉ ra một biến cục bộ, một object, một class và một đoạn code đã biên dịch nằm ở vùng nhớ nào, và vùng nào dùng chung giữa các thread.
2. Tính được bộ nhớ tối thiểu một tiến trình Java cần trong container: heap cộng phần ngoài heap.
3. Đọc một đoạn `javap -c` đơn giản và một stack trace, biết mỗi dòng nói gì.

Bài dùng HotSpot của **JDK 21** (Temurin 21.0.13.1+2) làm chuẩn; con số mặc định lấy từ lab J0 (`-XX:+PrintFlagsFinal` trong container) và mã nguồn tag [`jdk-21.0.13+9`](https://github.com/openjdk/jdk21u/tree/jdk-21.0.13+9). Chỗ nào Java 11 khác, bài ghi rõ.

<span id="what-jvm-runtime-data-areas-la-gi"></span>
<span id="why-hieu-runtime-areas-e-lam-gi"></span>

## 1. Một chương trình Java chạy trong những vùng nhớ nào

Đặc tả JVM ([JVMS SE 21 §2.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.5)) định nghĩa sáu vùng dữ liệu lúc chạy. Cách nhớ đơn giản nhất là chia theo câu hỏi "ai được thấy nó":

| Vùng | Riêng từng thread hay dùng chung | Chứa gì | Hết chỗ thì |
|---|---|---|---|
| **pc register** | Riêng | Địa chỉ lệnh bytecode đang chạy | Không bao giờ hết |
| **JVM stack** | Riêng | Một *frame* cho mỗi lời gọi method: biến cục bộ, toán hạng | `StackOverflowError` |
| **Native method stack** | Riêng | Frame của code native (JNI) | `StackOverflowError` |
| **Heap** | Chung | Mọi object và mảng | `OutOfMemoryError: Java heap space` |
| **Method area** | Chung | Thông tin class, method, code bytecode | `OutOfMemoryError: Metaspace` |
| **Run-time constant pool** | Chung, theo từng class | Hằng số và tham chiếu tượng trưng của class | (nằm trong method area) |

Ví dụ bằng tay với đoạn code này:

```java
class Order { long id; int amount; }

void handle(long id) {            // id: biến cục bộ, nằm trong frame của handle()
    Order o = new Order();        // o: tham chiếu nằm trong frame; object Order nằm trên heap
    o.id = id;
    process(o);                   // gọi process(): thêm một frame mới lên đỉnh stack
}
```

- `id` và `o` là **biến cục bộ**: nằm trong frame của `handle()` trên stack của thread đang chạy. Thread khác không thấy chúng.
- Object `Order` nằm trên **heap**. Nó không thuộc về thread nào; ai giữ tham chiếu thì dùng được.
- Thông tin "class `Order` có hai field `id`, `amount`" và bytecode của `handle()` nằm trong **method area** (HotSpot gọi phần cài đặt của nó là *Metaspace*).

**Dễ nhầm:**

- "Kiểu nguyên thủy nằm trên stack, object nằm trên heap" chỉ đúng với **biến cục bộ**. Field `long id` của `Order` là kiểu nguyên thủy nhưng nằm trên heap, bên trong object.
- Đặc tả chỉ nói object được cấp phát trên heap. JIT có thể bỏ hẳn việc cấp phát nếu object không thoát khỏi method (escape analysis, §5.2): lab J4 đo được 0 byte cấp phát sau khi JIT.

<span id="how-java-stack-thread-stack"></span>
<span id="stack-frame"></span>
<span id="how-pc-register-program-counter"></span>

## 2. Stack: mỗi lời gọi method là một frame

Mỗi thread có một JVM stack riêng. Gọi một method là đẩy một frame; method trả về (hoặc ném exception ra ngoài) là bỏ frame đó. Một frame có ba phần:

| Phần | Chứa gì | Ví dụ với `handle(42L)` |
|---|---|---|
| Mảng biến cục bộ | `this` (nếu là instance method), tham số, biến cục bộ | slot 0 = `this`, slot 1–2 = `id` (`long` chiếm 2 slot), slot 3 = `o` |
| Stack toán hạng | Giá trị tạm khi tính toán | đẩy `o`, đẩy `id`, rồi lệnh `putfield` lấy cả hai ra |
| Tham chiếu tới constant pool | Để giải tên method, field | `process`, `Order.id` |

**pc register** của thread trỏ vào lệnh bytecode đang chạy trong frame trên cùng. Khi thread đang chạy code native, giá trị của nó không xác định ([JVMS §2.5.1](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.5.1)).

<span id="stack-size-stackoverflowerror"></span>

### 2.1 Kích thước stack và `StackOverflowError`

Mặc định mỗi thread có **1 MB** stack trên Linux x64 (`ThreadStackSize = 1024` KB, lab J0, cả JDK 21 lẫn 11). Đệ quy quá sâu làm stack đầy và JVM ném `StackOverflowError`.

Phép tính bằng tay: 200 thread × 1 MB = 200 MB không gian địa chỉ dành cho stack. Phần thực sự dùng (RSS) nhỏ hơn nhiều, vì hệ điều hành chỉ cấp trang nhớ khi stack chạm tới. Nhưng 200 MB này là lý do một pool vài nghìn platform thread tốn bộ nhớ đáng kể, và là động lực của virtual thread ([Virtual threads](../modern/virtual_threads.md)).

**Dễ nhầm:** `-Xss` đổi kích thước stack cho thread mới tạo. Tăng `-Xss` để "chữa" `StackOverflowError` chỉ che đi một đệ quy không có điểm dừng.

<span id="how-heap"></span>
<span id="object-allocation"></span>

## 3. Heap: nơi mọi object sống

Heap là vùng dùng chung lớn nhất. Mọi `new` (trừ khi JIT loại bỏ được) lấy chỗ ở đây, và GC dọn các object không còn ai tham chiếu ([GC](gc.md)).

### 3.1 Kích thước heap mặc định trong container

JDK 21 đọc giới hạn bộ nhớ của container (cgroup) và tính heap từ đó. **Lab J0**, Temurin 21.0.13.1+2, không đặt `-Xmx`:

| Giới hạn container | Heap tối đa (`MaxHeapSize`) | Heap ban đầu (`InitialHeapSize`) | GC được chọn |
|---|---|---|---|
| 1 CPU, 1 GB | 256 MB | 16 MB | Serial |
| 1 CPU, 2 GB | 512 MB | 32 MB | Serial |
| 2 CPU, 1 GB | 256 MB | 16 MB | Serial |
| 2 CPU, 2 GB | 512 MB | 32 MB | G1 |
| 4 CPU, 8 GB | 2.048 MB | 128 MB | G1 |

Hai quy tắc đọc ra từ bảng, khớp với mã nguồn:

- Heap tối đa = **25%** giới hạn bộ nhớ (`MaxRAMPercentage = 25.0`, [gc_globals.hpp](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/hotspot/share/gc/shared/gc_globals.hpp)); heap ban đầu = 1,5625% (`InitialRAMPercentage`).
- GC được chọn theo "server-class machine" ([GC §3](gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao)).

Java 11 (Temurin 11.0.33.1+1) cho **đúng cùng các con số** ở cả năm cấu hình.

<span id="1-jvm-memory-sizing-cho-container-kubernetes"></span>

### 3.2 Heap không phải toàn bộ bộ nhớ của tiến trình

Container bị kernel giết (OOMKilled) theo **tổng** bộ nhớ của tiến trình, không theo heap. Ngoài heap, một JVM còn dùng:

| Phần ngoài heap | Mặc định đo được (lab J0, JDK 21) | Lớn lên khi |
|---|---|---|
| Metaspace (class, method) | Không giới hạn (`MaxMetaspaceSize` = giá trị lớn nhất) | Nạp nhiều class, sinh class động |
| Code cache (code JIT đã biên dịch) | Dành sẵn 240 MB (`ReservedCodeCacheSize`) | Nhiều method nóng |
| Stack của các thread | 1 MB mỗi thread | Nhiều thread |
| Cấu trúc của GC, buffer native (`ByteBuffer.allocateDirect`, NIO, thư viện native) | — | Tùy collector và ứng dụng |

Đây là lý do đặt `-Xmx` bằng đúng giới hạn container là sai: heap đầy thì phần ngoài heap không còn chỗ, và tiến trình bị giết mà không có `OutOfMemoryError` nào để đọc. Mặc định 25% của JDK là an toàn nhưng thường lãng phí; giá trị hay gặp trong thực tế là `-XX:MaxRAMPercentage` khoảng 50–75 tùy lượng bộ nhớ ngoài heap của ứng dụng. Con số đó là kinh nghiệm, không phải đặc tả: đo bằng Native Memory Tracking (`-XX:NativeMemoryTracking=summary` rồi `jcmd <pid> VM.native_memory summary`) trên chính ứng dụng của bạn trước khi chọn.

**Dễ nhầm:** `-XX:MaxRAMPercentage` chỉ có tác dụng khi **không** đặt `-Xmx`. Đặt cả hai thì `-Xmx` thắng.

<span id="how-method-area-metaspace"></span>
<span id="java-7-permgen-permanent-generation"></span>
<span id="java-8-metaspace-native-memory"></span>
<span id="runtime-constant-pool"></span>

## 4. Method area, Metaspace và constant pool

Method area giữ thông tin của từng class đã nạp: tên, field, method, bytecode và **run-time constant pool** (bảng hằng số và tham chiếu tượng trưng như "method `process` của class `Service`"). Đặc tả không quy định cài đặt.

Trong HotSpot, từ JDK 8 phần này nằm ở **Metaspace**, cấp phát từ bộ nhớ native; trước đó là *PermGen* nằm trong heap và có kích thước cố định ([JEP 122](https://openjdk.org/jeps/122)). Hệ quả thực tế:

- Mặc định Metaspace **không có trần**. Một ứng dụng sinh class liên tục (proxy, script engine, classloader bị rò) làm tiến trình lớn dần cho tới khi container bị giết.
- Đặt `-XX:MaxMetaspaceSize` biến lỗi đó thành `OutOfMemoryError: Metaspace` có thể chẩn đoán được. Class được dọn khỏi Metaspace chỉ khi **classloader** của nó bị GC thu hồi ([ClassLoader §5](classloader.md#5-khi-nao-class-uoc-do-khoi-bo-nho)).

<span id="string-pool-string-interning"></span>

**String pool** (bảng các chuỗi đã `intern()`, gồm mọi literal trong code) nằm trong heap của HotSpot hiện đại. `intern()` thủ công trên dữ liệu người dùng làm bảng này phình; JDK 21 có tùy chọn `-XX:+UseStringDeduplication` để GC gộp mảng ký tự trùng nhau mà không đổi ngữ nghĩa của `==`.

<span id="how-native-method-stack-jni"></span>

**Native method stack** dùng khi Java gọi code C/C++ qua JNI (hoặc Foreign Function API). Lỗi ở đây thường làm sập cả tiến trình (`hs_err_pid*.log`), không thành exception Java.

<span id="how-bytecode-intermediate-language"></span>
<span id="class-file-structure"></span>
<span id="bytecode-instructions"></span>

## 5. Bytecode: thứ JVM thực sự chạy

`javac` biên dịch `.java` thành `.class` chứa **bytecode**: lệnh cho một máy ảo dùng stack, không phụ thuộc CPU. Xem bằng `javap -c`:

```java
static int add(int a, int b) { return a + b; }
```

```text
static int add(int, int);
  Code:
     0: iload_0      // đẩy biến cục bộ slot 0 (a) lên stack toán hạng
     1: iload_1      // đẩy b
     2: iadd         // lấy hai giá trị ra, cộng, đẩy kết quả
     3: ireturn      // trả về giá trị trên đỉnh stack
```

Bốn nhóm lệnh hay gặp: nạp/lưu biến (`iload`, `astore`), số học (`iadd`), object (`new`, `getfield`, `putfield`), và gọi method (`invokestatic`, `invokevirtual`, `invokeinterface`, `invokespecial`, `invokedynamic`).

<span id="invokedynamic-lambda-implementation"></span>

`invokedynamic` cho phép quyết định *cách gọi* lúc chạy. `javac` dùng nó cho lambda (lần đầu chạy, JVM sinh một class cài đặt interface) và cho nối chuỗi từ JDK 9 ([JEP 280](https://openjdk.org/jeps/280)). Vì vậy lambda đầu tiên của một kiểu chạy chậm hơn các lần sau.

### 5.1 Từ bytecode tới mã máy

JVM bắt đầu bằng cách **thông dịch** bytecode. Method chạy đủ nhiều thì JIT biên dịch nó sang mã máy: lab J4 thấy method nóng được C1 biên dịch ở tier 3 rồi C2 ở tier 4 ([JIT](jit_compiler.md)). Mã máy nằm trong **code cache**, ngoài heap.

### 5.2 Một object tốn bao nhiêu byte

Lab J4 tắt escape analysis để buộc JVM cấp phát thật: 10 triệu lần `new Point(x, y)` (record có hai `int`) tốn **240.000.000 byte**, tức **24 byte** mỗi object. Cách hiểu con số đó trên HotSpot 64-bit với compressed oops (mặc định bật khi heap dưới 32 GB; lab J0 đo `UseCompressedOops = true`):

| Phần | Byte |
|---|---|
| Header (mark word 8 + con trỏ class nén 4) | 12 |
| Hai field `int` | 8 |
| Đệm để chia hết cho 8 | 4 |
| **Tổng** | **24** |

Bảng chia nhỏ là cách tính phổ biến của HotSpot, dùng để giải thích con số 24 đo được; muốn xem layout chính xác của một class cụ thể, dùng thư viện JOL (Java Object Layout). Bài học thực dụng: một `Integer` đóng gói tốn khoảng 16 byte để giữ 4 byte dữ liệu, nên `List<Integer>` một triệu phần tử nặng gấp nhiều lần `int[]`.

<span id="how-reading-stack-traces"></span>

## 6. Đọc stack trace

Stack trace là ảnh chụp các frame của thread tại lúc exception được tạo:

```text
java.lang.IllegalStateException: order 42 has no items
    at com.shop.OrderService.validate(OrderService.java:88)     ← frame trên cùng: nơi ném
    at com.shop.OrderService.place(OrderService.java:41)
    at com.shop.OrderController.create(OrderController.java:27)
    ...
Caused by: java.sql.SQLException: ...                            ← exception gốc được bọc lại
    at ...
```

Đọc từ trên xuống: dòng đầu là nơi exception được **tạo**, các dòng dưới là ai đã gọi tới đó. Khối `Caused by:` là exception gốc; nguyên nhân thật thường nằm ở khối `Caused by` cuối cùng.

**Dễ nhầm:** stack trace có thể **rỗng**. HotSpot có tối ưu `OmitStackTraceInFastThrow` (mặc định bật): khi cùng một chỗ ném `NullPointerException` hay `ArithmeticException` rất nhiều lần và đã được JIT biên dịch, JVM ném lại một exception dựng sẵn không có stack trace. Lab J6: 200.000 lần NPE ở cùng một dòng, 142.658 lần không có stack trace; lần đầu không có stack trace là lần thứ 3.073 (run r1 in chỉ số đếm từ 0: `first_empty_at=3072`); sau đó phần lớn (không phải tất cả) lần ném không có stack trace; chạy với `-XX:-OmitStackTraceInFastThrow` thì không lần nào rỗng. Log production đầy `NullPointerException` mà không có dòng `at ...` nào là dấu hiệu này: tìm lần xuất hiện **đầu tiên** của lỗi trong log.

<span id="components-runtime-areas-summary"></span>

## 7. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Stack riêng cho từng thread | JVMS: mỗi thread có JVM stack riêng, tạo cùng lúc với thread | Không cần đồng bộ khi đọc ghi biến cục bộ, nên biến cục bộ luôn an toàn với thread |
| Heap dùng chung, có GC | JVMS: heap tạo lúc JVM khởi động và được quản lý tự động | Đổi lấy việc không phải giải phóng tay; cái giá là pause và chi phí CPU của GC |
| Metaspace thay PermGen | JEP 122: bỏ giới hạn cố định khó chọn của PermGen | Đổi lỗi "PermGen đầy" khó lường thành tăng bộ nhớ native, nên cần trần ở mức container |
| Bytecode dựa trên stack | Đặc tả: bộ lệnh độc lập phần cứng | Dễ sinh và dễ kiểm chứng; hiệu năng đến từ JIT, không từ bộ lệnh |

## 8. Hỏng ở vùng nào thì thấy gì

| Hiện tượng | Vùng | Nguyên nhân hay gặp | Bước đầu tiên |
|---|---|---|---|
| `StackOverflowError` | Stack | Đệ quy không dừng, vòng gọi giữa hai bean | Đọc các frame lặp lại trong stack trace |
| `OutOfMemoryError: Java heap space` | Heap | Giữ tham chiếu quá lâu (cache không giới hạn, collection tĩnh), heap quá nhỏ | Heap dump (`-XX:+HeapDumpOnOutOfMemoryError`) |
| `OutOfMemoryError: Metaspace` | Metaspace | Classloader bị rò, sinh class liên tục | `jcmd <pid> VM.classloader_stats` |
| `OutOfMemoryError: unable to create native thread` | Ngoài heap, giới hạn của OS | Quá nhiều thread | Đếm thread (`jcmd <pid> Thread.print`) |
| Container bị OOMKilled, không có log OOM | Tổng tiến trình | `-Xmx` quá sát giới hạn, bộ nhớ ngoài heap lớn | Native Memory Tracking |
| Log đầy NPE không có stack trace | — | `OmitStackTraceInFastThrow` | Tìm lần xuất hiện đầu tiên |

<span id="real-world-usage-production"></span>
<span id="2-diagnose-memory-leak-voi-jmap-mat"></span>
<span id="3-bytecode-instrumentation-apm-agents"></span>

## 9. Trong production

- **Đặt trần cho mọi vùng lớn:** heap (`-XX:MaxRAMPercentage` hoặc `-Xmx`), Metaspace (`-XX:MaxMetaspaceSize`), và để khoảng trống cho phần còn lại.
- **Luôn bật heap dump khi OOM** và ghi ra volume có đủ chỗ: `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps`. Phân tích bằng Eclipse MAT, nhìn vào "dominator tree" để thấy object nào giữ phần lớn heap.
- **Agent APM** (OpenTelemetry Java agent và tương tự) sửa bytecode lúc class được nạp (`java.lang.instrument`). Chúng làm tăng Metaspace và thời gian khởi động; tính vào ngân sách bộ nhớ.

!!! note "Java 11 khác gì"
    Với các vùng nhớ trong bài, Java 11 giống Java 21: lab J0 cho cùng heap mặc định, cùng GC được chọn và cùng `ThreadStackSize` ở cả năm cấu hình container. Khác biệt lớn nằm ở phần khác: Java 21 có virtual thread (stack nằm trên heap, nhỏ và co giãn), generational ZGC, và record (giúp viết `Point` ở §5.2 gọn hơn).

## 10. Tự giải thích theo Feynman

1. Một thread gọi `handle(42L)` ở §1 và giữa chừng thread khác đọc `o.id`. Có thể không? Vì sao?
2. Container giới hạn 2 GB, ứng dụng không đặt `-Xmx`. Heap tối đa bao nhiêu, GC nào được chọn, và đổi thành 1 CPU thì sao?
3. Đồng nghiệp đặt `-Xmx2g` cho container 2 GB "để tận dụng hết". Điều gì có thể xảy ra, và vì sao log ứng dụng không có gì?
4. `List<Integer>` một triệu phần tử so với `int[]` một triệu phần tử: ước lượng bộ nhớ mỗi cái.
5. Log production toàn `java.lang.NullPointerException` không kèm dòng `at`. Giải thích và cách tìm chỗ lỗi.

**Sai câu nào thì đọc lại:** câu 1 → §1, §2 · câu 2 → §3.1 · câu 3 → §3.2 · câu 4 → §5.2 · câu 5 → §6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Biến `o` nằm trong frame của thread đầu, thread khác **không thấy biến đó**. Nhưng object `Order` nằm trên heap: nếu thread đầu chuyển tham chiếu cho thread khác (đưa vào hàng đợi, field dùng chung) thì thread kia đọc được `o.id`. Thấy giá trị mới hay cũ là chuyện của Java Memory Model ([JMM](java_memory_model.md)).

??? note "Đáp án 2"

    Heap tối đa 512 MB (25% của 2 GB), heap ban đầu 32 MB. Với 2 CPU và 2 GB, máy đạt "server-class" nên JVM chọn **G1**. Đổi thành 1 CPU thì heap vẫn 512 MB nhưng GC thành **Serial** (lab J0), vì quy tắc server-class cần ít nhất 2 CPU.

??? note "Đáp án 3"

    Heap được phép lớn tới 2 GB, bằng toàn bộ giới hạn. Metaspace, code cache, stack của thread và buffer native cần thêm vài trăm MB, nên khi heap lớn lên, tổng tiến trình vượt 2 GB và kernel giết tiến trình (OOMKilled). JVM bị giết từ bên ngoài nên không kịp ghi `OutOfMemoryError`. Chọn heap nhỏ hơn giới hạn và đo phần ngoài heap bằng Native Memory Tracking.

??? note "Đáp án 4"

    `int[]`: khoảng 4 MB (4 byte mỗi phần tử cộng header nhỏ). `List<Integer>`: mỗi `Integer` khoảng 16 byte (12 header + 4 dữ liệu), cộng một tham chiếu 4 byte trong mảng nội bộ của `ArrayList` (compressed oops), tức khoảng 20 MB, gấp khoảng 5 lần. Giá trị từ -128 tới 127 được lấy từ cache `Integer` nên không tạo object mới, nhưng dữ liệu thực tế thường vượt khoảng đó.

??? note "Đáp án 5"

    `OmitStackTraceInFastThrow`: sau khi một chỗ ném NPE đã nóng và được JIT biên dịch, JVM ném exception dựng sẵn không có stack trace (lab J6: lần đầu ở lần thứ 3.073, sau đó phần lớn các lần ném). Tìm lần xuất hiện **đầu tiên** của lỗi trong log (lúc đó stack trace còn đầy đủ), hoặc chạy với `-XX:-OmitStackTraceInFastThrow` trong lúc điều tra.

## 11. Thử trên máy của bạn

Lab của topic: [`docs/java/labs/run_lab.py`](../labs/run_lab.py), chạy các chương trình trong `docs/java/labs/java/` trên image `eclipse-temurin:21-jdk` và `eclipse-temurin:11-jdk`:

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J0,J4,J6
```

Tự thử nhanh:

```bash
docker run --rm --cpus=1 --memory=1g eclipse-temurin:21-jdk java -XX:+PrintFlagsFinal -version | grep -E "MaxHeapSize|UseSerialGC|UseG1GC"
javap -c -p YourClass.class        # xem bytecode
```

## 12. Học tiếp

- [ClassLoader](classloader.md): class vào method area thế nào, và vì sao classloader rò làm Metaspace phình.
- [GC](gc.md): heap được dọn ra sao, chọn collector nào.
- [JIT](jit_compiler.md): bytecode thành mã máy, escape analysis.
- [Java Memory Model](java_memory_model.md): object trên heap được nhìn thấy giữa các thread khi nào.

<span id="ghi-chu-jvm-deep-dive-hoan-thanh"></span>
