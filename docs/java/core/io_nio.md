---
title: "Java I/O & NIO (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "javadoc java.io, java.nio, java.nio.file (Files, WatchService, FileChannel, ByteBuffer, MappedByteBuffer, ObjectInputFilter) SE 21; JEP 400, JEP 290, JEP 415; mã nguồn tag jdk-21.0.13+9 (BufferedInputStream, BufferedWriter, jdk.internal.misc.VM); HotSpot JDK 21 (Temurin 21.0.13.1+2) và JDK 11 (Temurin 11); số đo lab J24 (run r12; r17 chạy lại phần charset để ghi lỗi `javac` và phiên bản JDK); khung \"Java 11 khác gì\""
source_count: 12
---

# Java I/O & NIO (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Strings §8](strings.md#8-tu-chuoi-sang-byte-luon-can-mot-charset), [Exceptions](exceptions.md) · Học tiếp: [Virtual threads](../modern/virtual_threads.md), [JVM: các vùng nhớ](../jvm/runtime_data_areas.md).

**Bài này dành cho ai:** người đọc ghi file, xử lý upload, đọc cấu hình, và muốn biết vì sao cùng một vòng đọc file lúc mất vài mili giây lúc mất cả giây, vì sao file ghi ra rỗng, vì sao service báo "Too many open files" sau vài ngày chạy, và vì sao chữ tiếng Việt thành dấu `?`.

**Học xong bạn làm được:**

1. Chọn đúng API (`java.io`, `java.nio`, `java.nio.file`) và đúng cách đọc cho kích thước dữ liệu.
2. Đóng tài nguyên đúng, và biết vì sao "để GC đóng" không phải là một chiến lược.
3. Xử lý charset và tên file tiếng Việt mà không phụ thuộc vào máy chạy.
4. Hiểu bộ nhớ ngoài heap mà NIO dùng, và vì sao Java serialization nguy hiểm.

Đặc tả: [javadoc `Files`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/file/Files.html), [`ByteBuffer`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/ByteBuffer.html), [`FileChannel`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/channels/FileChannel.html). Số đo lấy từ lab **J24** (`docs/java/labs/java/IoLab.java` và `docs/java/labs/java11/CharsetLab.java`), lần chạy `t11-lab-2026-12-25-r12`, container 2 CPU; phần charset chạy trên cả JDK 21 (Temurin 21.0.13.1+2) và JDK 11 (Temurin 11.0.33.1+1), lần chạy r17 ghi thêm dòng lỗi của `javac` và phiên bản từng image.

<span id="what-java-io-la-gi"></span>
<span id="compare-io-vs-nio-vs-nio2"></span>

## 1. Ba thế hệ API

| API | Từ | Ý tưởng | Dùng cho |
|---|---|---|---|
| `java.io` | Java 1.0 | **Stream**: dòng byte hoặc ký tự đi một chiều, đọc chặn | Đọc ghi tuần tự; vẫn là nền của hầu hết thư viện |
| `java.nio` | Java 1.4 | **Channel + buffer**: đọc vào một vùng nhớ, có chế độ không chặn và **selector** | Server mạng, file lớn, truy cập ngẫu nhiên |
| `java.nio.file` (NIO.2) | Java 7 | **`Path` + `Files`**: API file hiện đại, ngoại lệ rõ ràng, thuộc tính file, duyệt thư mục | Mọi thao tác file trong code mới |

Code mới làm việc với file nên bắt đầu từ `Path` và `Files`. `java.io.File` vẫn chạy nhưng báo lỗi kém (nhiều method trả `false` thay vì nói vì sao thất bại).

<span id="how-javaio-stream-based-io"></span>
<span id="hierarchy"></span>
<span id="byte-stream-binary-data"></span>
<span id="character-stream-text-data-voi-charset"></span>

## 2. Byte và ký tự là hai thứ khác nhau

`java.io` chia làm hai họ:

- **Byte stream** (`InputStream`, `OutputStream`): ảnh, PDF, file nén, mọi thứ không phải văn bản.
- **Character stream** (`Reader`, `Writer`): văn bản. Bên dưới, ký tự vẫn phải được đổi ra byte, nên mọi `Reader`/`Writer` gắn với file đều có một **charset**.

Cầu nối giữa hai họ là `InputStreamReader` và `OutputStreamWriter`, và đây là chỗ charset được chọn. Các lớp được thiết kế để **lồng nhau**: `new BufferedReader(new InputStreamReader(new FileInputStream(f), UTF_8))` gồm nguồn byte, bộ đổi sang ký tự, và bộ đệm. Trong code mới, `Files.newBufferedReader(path)` gói cả ba (mặc định UTF-8).

<span id="tai-sao-can-buffering"></span>

## 3. Vì sao cần buffer: mỗi lần đọc trần là một lần gọi hệ điều hành

`FileInputStream.read()` không có bộ đệm: **mỗi lần gọi** là một lời gọi xuống hệ điều hành để lấy **một byte**. Một lời gọi hệ thống tốn cỡ trăm nano giây; nhân với vài triệu byte là cả giây. `BufferedInputStream` đọc một khối (mặc định 8.192 byte, theo mã nguồn JDK 21) rồi trả từng byte từ bộ nhớ.

Lab J24 đọc một file 4 MB theo bốn cách (vòng 2 và 3 của r12; lần chạy r17 cho 718–720, 42–43, 1 và 2–3 ms). File vừa được chính lab ghi ra nên nằm sẵn trong page cache của hệ điều hành: các con số đo chi phí lời gọi hệ thống và sao chép, không đo tốc độ đĩa. Thời gian đo theo mili giây nguyên, nên "1 ms" là giới hạn độ phân giải.

| Cách đọc 4 MB | Thời gian (lab J24) |
|---|---|
| `FileInputStream.read()` từng byte | 755–761 ms |
| `BufferedInputStream.read()` từng byte | 44 ms |
| `read(byte[8192])` vào mảng tự quản lý | 1 ms |
| `Files.readAllBytes` | 1–4 ms |

Ghi cũng vậy: ghi 1 triệu byte từng byte một mất 595–597 ms không buffer, 11–17 ms qua `BufferedOutputStream`.

Hai bài học. Một: **không bao giờ đọc ghi từng byte trên stream trần**, kể cả `InputStream` từ socket hay từ request HTTP. Hai: kể cả có buffer, xử lý từng byte qua một lời gọi method vẫn chậm hơn đọc theo khối khoảng 20–40 lần (con số 1 ms chạm giới hạn độ phân giải nên không tính chính xác hơn được); đọc theo khối khi tự xử lý dữ liệu nhị phân.

!!! warning "Dễ nhầm"
    "`BufferedWriter` đã ghi rồi thì file có dữ liệu." Lab J24 ghi 100 ký tự qua `BufferedWriter` chưa đóng: kích thước file vẫn là **0**; sau `close()` mới là 100. Dữ liệu nằm trong bộ đệm của JVM tới khi đầy, `flush()` hoặc `close()`. Tiến trình bị kill trước lúc đó thì mất dữ liệu. `BufferedWriter` của JDK 21 bắt đầu với bộ đệm 8.192 ký tự (512 nếu chạy trên virtual thread, rồi tăng dần), theo mã nguồn.

## 4. Đóng tài nguyên: try-with-resources, không phải GC

Mỗi file hay socket đang mở giữ một **file descriptor** của hệ điều hành, và mỗi tiến trình chỉ có một số lượng giới hạn (xem bằng `ulimit -n`; giá trị mặc định tùy hệ điều hành, runtime container và cấu hình, nên đừng đoán mà hãy đọc nó trong môi trường chạy thật). Javadoc của `Files.lines`, `Files.list`, `Files.walk` ghi rõ stream trả về giữ file mở và **phải được đóng**, thường bằng try-with-resources.

Lab J24 gọi `Files.lines(path).count()` 500 lần mà không đóng:

| Đo | Kết quả (lab J24) |
|---|---|
| File descriptor còn mở ngay sau vòng lặp | 26 |
| Sau khi gọi `System.gc()` | 0 |
| Cùng vòng lặp với try-with-resources | thêm 0 |

Vì sao chỉ còn 26 chứ không phải 500? Mỗi channel bị bỏ quên có một *Cleaner*: khi GC thấy channel không còn ai tham chiếu, nó đóng file descriptor. Vòng lặp tạo rác nên GC chạy giữa chừng và dọn bớt. Nghe như vô hại, nhưng **thời điểm GC chạy không liên quan gì tới số file đang mở**. Lab J24 chạy lại với giới hạn 128 file descriptor (`docker --ulimit nofile=128:128`):

| Với giới hạn 128 file | Kết quả (lab J24) |
|---|---|
| Không đóng | Gãy ở lời gọi thứ **123**: `FileSystemException: Too many open files` |
| try-with-resources | Chạy đủ 2.000 lời gọi |

Trên service thật, heap lớn và ít rác nghĩa là GC chạy thưa, file descriptor tích lại tới giới hạn, và lỗi xuất hiện sau vài giờ hay vài ngày, ở một chỗ không liên quan (một request khác không mở được socket). Luôn đóng bằng try-with-resources:

```java
try (Stream<String> lines = Files.lines(path)) {
    return lines.filter(l -> !l.isBlank()).count();
}
```

<span id="how-nio2-javaniofile-high-level-file-api"></span>
<span id="path"></span>
<span id="files-utility-class"></span>

## 5. NIO.2: `Path` và `Files`

`Path` là một đường dẫn (chưa chắc file đã tồn tại). `Files` là các thao tác:

| Việc | Gọi | Lưu ý |
|---|---|---|
| Đọc file nhỏ thành chuỗi | `Files.readString(p)` (Java 11) | Nạp cả file vào bộ nhớ |
| Đọc từng dòng file lớn | `Files.lines(p)` trong try-with-resources, hoặc `Files.newBufferedReader(p)` | Mặc định UTF-8 |
| Ghi chuỗi | `Files.writeString(p, s)` | Mặc định UTF-8, ghi đè |
| Sao chép, di chuyển | `Files.copy`, `Files.move(src, dst, ATOMIC_MOVE)` | `ATOMIC_MOVE` chỉ nguyên tử trong cùng một hệ thống file |
| Duyệt thư mục | `Files.list`, `Files.walk` trong try-with-resources | Giữ thư mục mở |
| Thuộc tính | `Files.size`, `getLastModifiedTime`, `readAttributes` | Một lần gọi đọc nhiều thuộc tính |

**Ghi file thay cho file cũ.** Có hai mức bảo đảm khác nhau, và nhiều người tưởng làm được mức thứ nhất là có luôn mức thứ hai.

1. **Người đọc không bao giờ thấy file ghi dở**, kể cả khi tiến trình bị kill giữa chừng: ghi ra file tạm **cùng thư mục**, đóng, rồi `Files.move(tmp, target, ATOMIC_MOVE)`. Đổi tên trong cùng một hệ thống file là nguyên tử. Theo [javadoc `Files.move`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/file/Files.html#move(java.nio.file.Path,java.nio.file.Path,java.nio.file.CopyOption...)), khi có `ATOMIC_MOVE` thì các tùy chọn khác (kể cả `REPLACE_EXISTING`) bị bỏ qua, và việc thay file đích đang có hay ném lỗi tùy hệ điều hành; trên Linux, đổi tên thay thế file đích.
2. **Dữ liệu còn sau khi mất điện hay hệ điều hành sập:** `flush` và `close` chỉ đưa dữ liệu vào page cache của hệ điều hành, chưa chắc đã xuống đĩa. Phải gọi [`FileChannel.force(true)`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/channels/FileChannel.html#force(boolean)) trên file tạm **trước** khi đổi tên. Trên Linux, sau khi đổi tên còn phải mở thư mục cha bằng `FileChannel.open(dir, READ)` và gọi `force` để mục thư mục mới được ghi xuống; bước này không làm được trên Windows. Không có bước `force`, sau khi mất điện file có thể rỗng hoặc cụt trên một số hệ thống file.

```java
Path tmp = Files.createTempFile(target.getParent(), "cfg", ".tmp");
try (FileChannel ch = FileChannel.open(tmp, WRITE)) {
    ch.write(ByteBuffer.wrap(bytes));
    ch.force(true);                                    // mức 2: dữ liệu xuống đĩa trước khi đổi tên
}
Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE); // mức 1: người đọc thấy file cũ hoặc file mới
try (FileChannel dir = FileChannel.open(target.getParent(), READ)) {
    dir.force(true);                                   // mức 2, chỉ trên Linux: ghi mục thư mục
}
```

(Chưa chạy trong lab: không giả lập được mất điện trong container.)

<span id="watchservice-file-system-events"></span>

**`WatchService`** báo khi file trong một thư mục thay đổi. Javadoc [`WatchService`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/file/WatchService.html) cảnh báo rằng sự kiện nào được báo, báo kịp hay không, theo thứ tự nào đều "phụ thuộc cài đặt"; cài đặt đơn giản thì định kỳ quét hệ thống file, và với file không nằm trên ổ cục bộ thì có phát hiện được thay đổi hay không cũng tùy cài đặt. Đừng xây logic cần chính xác trên nó; với file cấu hình trên ổ mạng hay volume gắn từ máy khác, so `getLastModifiedTime` định kỳ đáng tin hơn.

## 6. Charset: nơi dữ liệu tiếng Việt hỏng âm thầm

Mọi chỗ đổi byte thành ký tự (đọc file, đọc request, `new String(bytes)`) cần một charset. Không truyền thì Java dùng charset mặc định. [JEP 400](https://openjdk.org/jeps/400) (Java 18) đổi charset mặc định thành UTF-8 trên mọi nền tảng; trước đó nó lấy từ locale của hệ điều hành.

Image `eclipse-temurin` đặt sẵn `LANG=en_US.UTF-8`, nên mọi thứ chạy đúng. Lab J24 chạy cùng chương trình với `LANG=C LC_ALL=C`, giống nhiều image tối giản không cài locale:

| | JDK 11, UTF-8 | JDK 11, `C` | JDK 21, UTF-8 | JDK 21, `C` |
|---|---|---|---|---|
| Charset mặc định | UTF-8 | **US-ASCII** | UTF-8 | UTF-8 |
| `"Tiếng Việt"` ghi bằng `FileWriter` | 14 byte, đúng | **10 byte**, chữ có dấu thành `?` | 14 byte | 14 byte |
| Đọc lại bằng charset mặc định khớp? | có | **không** | có | có |
| `sun.jnu.encoding` (charset của tên file) | UTF-8 | ANSI_X3.4-1968 | UTF-8 | **ANSI_X3.4-1968** |
| Tạo file tên `Tiếng.txt` | được | **`InvalidPathException`** | được | **`InvalidPathException`** |
| `javac` không có `-encoding` đọc file nguồn có chữ Việt | được | **lỗi biên dịch** (`unmappable character (0xE1) for encoding US-ASCII`, r17) | được | được |

Ba điều rút ra:

1. **Trên JDK 11 với locale không phải UTF-8, chữ tiếng Việt mất ngay khi ghi file**, không có exception. Bản ghi bị thay bằng `?` không khôi phục được.
2. **JEP 400 không đổi charset của tên file.** Theo JEP, `sun.jnu.encoding` (charset `java.nio.file` dùng cho đường dẫn) vẫn theo nền tảng; trên JDK 21 với `LC_ALL=C`, tạo file có tên tiếng Việt vẫn ném `InvalidPathException`.
3. **Trình biên dịch cũng phụ thuộc locale trên JDK 11**: build trên CI không có locale UTF-8 sẽ fail khi mã nguồn có chữ Việt (trong chuỗi hay comment) nếu không đặt `-encoding UTF-8` (Maven: `project.build.sourceEncoding`).

Cách làm đúng: truyền `StandardCharsets.UTF_8` ở mọi chỗ đổi byte sang ký tự; đặt `LANG=C.UTF-8` (hoặc một locale UTF-8) trong Dockerfile của mọi image chạy Java; tránh tên file có dấu trong dữ liệu trao đổi giữa các hệ thống.

<span id="how-javanio-channel-buffer-selector"></span>
<span id="channel-bidirectional-io"></span>
<span id="bytebuffer-state-machine"></span>

## 7. NIO cấp thấp: buffer, bộ nhớ ngoài heap, selector

### 7.1 `ByteBuffer`: một mảng có ba con trỏ

`ByteBuffer` có `capacity` (kích thước), `position` (chỗ đọc ghi tiếp theo) và `limit` (giới hạn đọc ghi). Ghi vào làm `position` tăng; `flip()` đặt `limit = position`, `position = 0` để chuyển sang đọc; `clear()` hay `compact()` để ghi tiếp. Quên `flip()` là lỗi kinh điển: đọc ra 0 byte, hoặc đọc ra rác.

Một **channel** (`FileChannel`, `SocketChannel`) đọc vào và ghi ra từ buffer, có thể đọc ghi ở vị trí bất kỳ trong file, và (với socket) chạy được ở chế độ không chặn.

### 7.2 Direct buffer nằm ngoài heap, và có giới hạn riêng

`ByteBuffer.allocateDirect(n)` cấp bộ nhớ **ngoài heap**, để hệ điều hành đọc ghi thẳng vào mà không phải chép qua một mảng Java. Netty, các driver cơ sở dữ liệu và client HTTP dùng nhiều direct buffer.

Giới hạn tổng của direct buffer là `-XX:MaxDirectMemorySize`. Không đặt cờ đó thì giới hạn **bằng heap tối đa** (`Runtime.maxMemory()`, theo `jdk.internal.misc.VM` trong mã nguồn JDK 21). Lab J24 chạy với `-Xmx64m` và cấp từng khối 16 MB: được đúng 64 MB, khối tiếp theo ném `OutOfMemoryError: Cannot reserve 16777216 bytes of direct buffer memory (allocated: 67108864, limit: 67108864)`.

Hệ quả khi định cỡ container: bộ nhớ của tiến trình Java là heap **cộng** direct buffer (tới bằng heap nữa) cộng metaspace, stack của thread, code cache. Đặt `-Xmx` sát giới hạn container (ví dụ 90%) không để lại chỗ cho phần ngoài heap, và tiến trình có thể bị OOM killer dừng dù heap còn trống ([JVM: các vùng nhớ §3.2](../jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh)).

<span id="how-memory-mapped-files"></span>

### 7.3 Memory-mapped file và sao chép không qua JVM

`FileChannel.map(...)` trả một `MappedByteBuffer` ánh xạ thẳng một vùng file vào bộ nhớ: đọc ghi buffer là đọc ghi file, hệ điều hành lo nạp trang. Hợp với file lớn truy cập ngẫu nhiên (index, file dữ liệu cố định). Javadoc [`MappedByteBuffer`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/MappedByteBuffer.html) ghi vùng ánh xạ còn hiệu lực **cho tới khi buffer bị GC thu hồi**: trên Java 21 không có cách gỡ ánh xạ chủ động bằng API này, nên trên Windows không xóa được file đang được ánh xạ.

`FileChannel.transferTo` sao chép từ file sang channel khác (file, socket). Javadoc nói nó "có thể hiệu quả hơn nhiều" so với vòng đọc ghi, vì nhiều hệ điều hành chuyển byte thẳng từ cache của hệ thống file mà không chép qua bộ nhớ của ứng dụng. `InputStream.transferTo(out)` (Java 9) là bản tiện dụng cho stream.

<span id="selector-non-blocking-io-multiplexing"></span>

### 7.4 Selector: một thread theo dõi nhiều socket

Với channel không chặn, một `Selector` cho một thread hỏi "socket nào đã sẵn sàng đọc hay ghi" trên hàng nghìn kết nối. Đó là nền của Netty và connector NIO của Tomcat. Code ứng dụng hiếm khi dùng selector trực tiếp; từ Java 21, viết code chặn bình thường trên [virtual thread](../modern/virtual_threads.md) cho cùng khả năng mở rộng mà dễ đọc hơn nhiều.

<span id="serialization"></span>

## 8. Java serialization: tiện nhưng nguy hiểm

`ObjectOutputStream`/`ObjectInputStream` ghi và dựng lại cả đồ thị object. Vấn đề: khi giải tuần tự hóa, JVM tạo object của **bất kỳ lớp nào** có trong dữ liệu và chạy các method đặc biệt của chúng (`readObject`...). Dữ liệu từ bên ngoài có thể ghép các lớp có sẵn trên classpath thành một chuỗi hành động nguy hiểm (*gadget chain*), dẫn tới chạy lệnh từ xa. Nhiều lỗ hổng nghiêm trọng của các thư viện Java đến từ đây.

Từ Java 9 ([JEP 290](https://openjdk.org/jeps/290)), [`ObjectInputFilter`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/ObjectInputFilter.html) cho phép chỉ chấp nhận danh sách lớp được phép; Java 17 ([JEP 415](https://openjdk.org/jeps/415)) thêm bộ lọc theo ngữ cảnh cho cả JVM. Lab J24 ghi một `Date` rồi một `StringBuilder`, đọc lại với bộ lọc `java.util.Date;!*`: object đầu được đọc, object thứ hai bị từ chối với `InvalidClassException: filter status: REJECTED`.

Lời khuyên: **không giải tuần tự hóa dữ liệu không tin cậy bằng Java serialization**. Dùng JSON hay Protobuf với kiểu đích rõ ràng. Bắt buộc dùng (hệ thống cũ, RMI) thì đặt bộ lọc danh sách cho phép, qua code hoặc thuộc tính `jdk.serialFilter`. Record được giải tuần tự hóa qua constructor chuẩn nên vẫn chạy kiểm tra dữ liệu ([Records §4](../modern/records.md#4-serialization-i-qua-constructor-chuan)).

<span id="when-chon-io-api-nao"></span>

## 9. Chọn API nào

| Việc | Chọn | Tránh |
|---|---|---|
| Đọc file cấu hình nhỏ | `Files.readString(p)` | `FileReader` không charset |
| Xử lý file lớn từng dòng | `Files.lines` / `newBufferedReader` trong try-with-resources | `readAllLines` (nạp cả file) |
| Dữ liệu nhị phân tuần tự | `BufferedInputStream`, hoặc `read(byte[])` theo khối | `read()` từng byte trên stream trần |
| Ghi file quan trọng | File tạm, `force`, rồi `Files.move(ATOMIC_MOVE)`; trên Linux `force` cả thư mục | Ghi đè trực tiếp; đổi tên mà không `force` rồi tin là "an toàn khi mất điện" |
| Sao chép file, gửi file qua socket | `Files.copy`, `FileChannel.transferTo` | Vòng đọc ghi tự viết |
| File lớn truy cập ngẫu nhiên | `FileChannel` + đọc theo vị trí, hoặc `map` | Đọc lại từ đầu |
| Server mạng nhiều kết nối | Netty, hoặc code chặn trên virtual thread | Một platform thread cho mỗi kết nối |
| Lưu và gửi object | JSON, Protobuf | Java serialization với dữ liệu không tin cậy |

<span id="real-world-usage-production"></span>

## 10. Ba mẫu thực tế

<span id="1-config-file-watcher-auto-reload"></span>

**Nạp lại cấu hình khi file đổi.** Một tác vụ định kỳ so `Files.getLastModifiedTime`; khi đổi thì đọc file mới, kiểm tra hợp lệ, rồi mới thay cấu hình đang dùng (giữ cấu hình cũ nếu file mới hỏng). `WatchService` dùng được trên ổ cục bộ, nhưng không nên là cơ chế duy nhất (mục 5). Phía ghi file cấu hình nên dùng file tạm cộng `ATOMIC_MOVE` để bên đọc không gặp file ghi dở (mức 1 ở mục 5); thêm `force` nếu file phải còn nguyên sau khi mất điện.

<span id="2-large-csv-processing"></span>

**File CSV lớn.** `Files.newBufferedReader(p, UTF_8)` trong try-with-resources, xử lý từng dòng hoặc từng lô, không nạp cả file. Kiểm và bỏ BOM ở đầu file (file xuất từ Excel hay có). Dùng thư viện CSV thật cho dấu ngoặc kép và xuống dòng trong ô; `split(",")` làm mất cột rỗng ở cuối ([Strings §6](strings.md#6-nhung-method-hay-dung-va-cho-chung-can)).

<span id="3-file-upload-voi-efficient-copy"></span>

**Nhận file upload.** Giới hạn kích thước trước khi đọc. Chép stream vào file tạm bằng `Files.copy(in, tmp)` hoặc `in.transferTo(out)`, không nạp cả file vào `byte[]`. Đặt tên file lưu trữ bằng id do hệ thống sinh, không dùng tên người dùng gửi lên (tránh `../` và tránh tên có dấu, mục 6). Kiểm loại file theo nội dung, không theo đuôi.

<span id="trade-offs"></span>

## 11. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Stream trần không có buffer, buffer là lớp bọc riêng | Javadoc `java.io` | Ghép tùy ý; không tốn bộ nhớ khi không cần | Quên bọc thì chậm khoảng 17 lần (lab J24: 755 ms so với 44 ms) |
| Đóng tài nguyên là việc của người gọi; GC chỉ dọn phòng hờ | Javadoc `Files.lines` | Thời điểm giải phóng xác định được | Quên đóng thì gãy khi chạm giới hạn (lab J24: ở lời gọi thứ 123) |
| Charset mặc định UTF-8, tên file vẫn theo nền tảng | JEP 400 | Nội dung file giống nhau trên mọi máy | Tên file có dấu vẫn hỏng với `LC_ALL=C` (lab J24) |
| Direct buffer ngoài heap, giới hạn mặc định bằng heap | Mã nguồn `jdk.internal.misc.VM` jdk-21.0.13+9 | I/O không phải chép qua mảng Java | Tiến trình dùng tới gấp đôi heap; OOM với thông báo riêng (lab J24) |
| Vùng ánh xạ sống tới khi GC thu hồi buffer | Javadoc `MappedByteBuffer` | An toàn: không truy cập được vùng đã gỡ | Không gỡ ánh xạ chủ động được |
| Serialization dựng mọi lớp có trong dữ liệu; bộ lọc là tùy chọn | JEP 290, JEP 415 | Tương thích ngược với dữ liệu cũ | Lỗ hổng khi đọc dữ liệu không tin cậy |

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Đọc file vài MB mất cả giây, CPU hệ thống (system time) cao | `read()` từng byte trên stream trần | `strace -c` hay `perf` thấy rất nhiều lời gọi `read`; profiler thấy thời gian trong `FileInputStream.read`/native |
| File ghi ra rỗng hoặc thiếu phần cuối | Chưa `close`/`flush` `BufferedWriter` | Kích thước file trước và sau khi đóng |
| `Too many open files` sau vài giờ hoặc vài ngày | Stream từ `Files.lines`/`list`/`walk` hoặc socket không đóng | `ls /proc/<pid>/fd \| wc -l` tăng dần |
| Chữ có dấu thành `?` trong file | Charset mặc định không phải UTF-8 (JDK cũ, locale `C`) | In `Charset.defaultCharset()` trên máy đó |
| `InvalidPathException` với tên file tiếng Việt | Locale không phải UTF-8, kể cả trên JDK 21 | In `sun.jnu.encoding` |
| Build fail trên CI với "unmappable character" | `javac` đọc nguồn theo locale (JDK 11): lab J24 (r17) ghi `unmappable character (0xE1) for encoding US-ASCII` với `LC_ALL=C` | Đặt `-encoding UTF-8` (Maven: `project.build.sourceEncoding`) |
| `OutOfMemoryError: Cannot reserve ... direct buffer memory` | Direct buffer chạm giới hạn (mặc định bằng heap) | Đặt `-XX:MaxDirectMemorySize` và tìm chỗ giữ buffer |
| Container bị OOM kill dù heap còn trống | Bộ nhớ ngoài heap (direct, metaspace, thread) | Native Memory Tracking (`-XX:NativeMemoryTracking=summary`) |
| Không xóa được file trên Windows | File đang được ánh xạ hoặc còn stream mở | Tìm `map(...)` hoặc stream chưa đóng |

## 13. Tự giải thích theo Feynman

1. Vì sao đọc 4 MB từng byte bằng `FileInputStream` mất khoảng 750 ms, mà qua `BufferedInputStream` chỉ còn 44 ms, dù cả hai đều gọi `read()` 4 triệu lần?
2. Lab J24 để 500 stream không đóng, và chỉ 26 file descriptor còn mở. Vậy tại sao vẫn phải dùng try-with-resources?
3. JEP 400 đã đổi charset mặc định sang UTF-8. Vì sao lab J24 vẫn không tạo được file `Tiếng.txt` trên JDK 21?
4. Một service có `-Xmx1g` chạy trong container 1,2 GB và bị kill vì hết bộ nhớ, dù heap chỉ dùng 600 MB. Kể hai nơi bộ nhớ có thể đã đi.
5. Vì sao giải tuần tự hóa một mảng byte nhận từ request có thể dẫn tới chạy lệnh trên server, dù code chỉ gọi `readObject()`?
6. **Dự đoán (chưa chạy trong lab):** lab đọc một file đã nằm sẵn trong page cache. Nếu file 4 MB chưa có trong cache và nằm trên một ổ đọc khoảng 100 MB/s, tỉ lệ giữa `read()` trần và `BufferedInputStream` lớn hơn hay nhỏ hơn khoảng 17 lần đo được? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "GC sẽ đóng file giúp mình, nên quên `close()` chỉ làm tốn thêm chút tài nguyên."
8. **Đổi một dữ kiện:** chạy lại phần direct buffer của lab J24 với `-Xmx64m -XX:+UseParallelGC` thay vì G1. Giới hạn trong thông báo lỗi còn đúng 67.108.864 byte không?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §4 · câu 3 → §6 · câu 4 → §7.2 · câu 5 → §8 · câu 6 → §3 · câu 7 → §4 · câu 8 → §7.2.

??? note "Đáp án"
    1. Với stream trần, mỗi `read()` là một lời gọi xuống hệ điều hành để lấy một byte. Với `BufferedInputStream`, cứ 8.192 lần `read()` mới có một lần gọi hệ điều hành; các lần còn lại chỉ đọc từ một mảng trong JVM (lab J24: 755–761 ms so với 44 ms).
    2. Con số 26 là do GC tình cờ chạy giữa vòng lặp và Cleaner đóng các channel đã thành rác. Thời điểm GC chạy phụ thuộc lượng rác, không phụ thuộc số file đang mở: với giới hạn 128 file, lab J24 gãy ở lời gọi thứ 123 với `Too many open files`, còn try-with-resources chạy đủ 2.000.
    3. JEP 400 chỉ đổi charset của **nội dung** (`file.encoding`). Tên file mã hóa theo `sun.jnu.encoding`, vẫn lấy từ locale; với `LC_ALL=C` đó là ASCII, nên chữ `ế` trong tên file không mã hóa được (lab J24: `InvalidPathException`).
    4. Direct buffer (giới hạn mặc định bằng `Runtime.maxMemory()`, tức gần 1 GB nữa; với G1, bộ thu gom mà container của lab J24 chọn, con số này bằng đúng `-Xmx`), metaspace, stack của các thread, code cache, bộ nhớ của GC. `-Xmx` chỉ giới hạn heap; container giới hạn cả tiến trình.
    5. `readObject()` tạo object của mọi lớp được ghi trong dữ liệu và chạy các method đặc biệt của chúng. Kẻ tấn công chọn và sắp xếp các lớp có sẵn trên classpath sao cho chuỗi các method đó làm việc nguy hiểm. Bộ lọc danh sách cho phép (lab J24: lớp không trong danh sách bị `REJECTED`) hoặc không dùng Java serialization là cách chặn.
    6. Nhỏ hơn. Cả hai cách đều phải lấy 4 MB từ đĩa một lần, khoảng 40 ms ở 100 MB/s (hệ điều hành còn đọc trước theo khối, nên `read()` trần không gây 4 triệu lần truy cập đĩa). Thời gian đó cộng như nhau vào cả hai: khoảng 720 + 40 so với 43 + 40 ms, tức khoảng 9 lần thay vì 17. Đĩa càng chậm, tỉ lệ càng nhỏ; nhưng khoảng 680 ms chênh lệch tuyệt đối vẫn còn nguyên. Đây là suy luận, lab chưa đo.
    7. Sai ở hai chỗ. Cleaner chỉ chạy khi GC chạy, và GC chạy theo lượng rác chứ không theo số file đang mở: với giới hạn 128 file, lab J24 gãy ở lời gọi thứ 123. Và Cleaner chỉ đóng file descriptor, không `flush` buffer của Java: `BufferedWriter` không đóng để lại file 0 byte (lab J24). Quên `close()` vừa có thể làm sập service, vừa có thể làm mất dữ liệu.
    8. Không đúng nữa: giới hạn sẽ thấp hơn một chút. Giới hạn mặc định là `Runtime.maxMemory()`; với Parallel GC, con số này không tính một vùng survivor nên nhỏ hơn `-Xmx`, còn với G1 thì bằng `-Xmx`. Đây là suy luận từ mã nguồn, lab chưa chạy biến thể này.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (giới hạn file, bộ thu gom, locale, loại ổ đĩa) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r12`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J24
```

`IoLab` in: bốn cách đọc và hai cách ghi, kích thước file trước và sau khi đóng `BufferedWriter`, số file descriptor (sau vòng lặp, sau GC, với try-with-resources), kết quả bộ lọc serialization, và (chạy riêng với `-Xmx64m`) giới hạn direct buffer. Runner chạy thêm `IoLab fdlimit` trong container có giới hạn 128 file, và `CharsetLab` trên JDK 11 và 21, mỗi bản với locale mặc định và `LC_ALL=C`.

Tự thử thêm (chưa chạy trong lab): đo `FileChannel.transferTo` so với vòng đọc ghi 8 KB khi chép một file vài trăm MB; và chạy `IoLab` với `-XX:NativeMemoryTracking=summary` rồi `jcmd <pid> VM.native_memory` để thấy direct buffer trong báo cáo bộ nhớ ngoài heap.

!!! note "Java 11 khác gì"
    Khác biệt lớn nhất là charset: trên Java 11, charset mặc định lấy từ locale, nên `FileWriter`, `FileReader`, `new String(bytes)`, `getBytes()` không tham số làm hỏng chữ tiếng Việt khi locale không phải UTF-8 (lab J24: 14 byte thành 10, chữ có dấu thành `?`), và `javac` cũng đọc mã nguồn theo locale.

    **Khi nâng từ 11 lên 18 trở lên** trên máy mà charset mặc định không phải UTF-8 (ví dụ Windows với cp1252 hay cp1258), file mà bản cũ đã ghi bằng charset mặc định sẽ bị bản mới đọc như UTF-8 và hỏng chữ. [JEP 400](https://openjdk.org/jeps/400) đưa ra hai công cụ chuyển đổi: `-Dfile.encoding=COMPAT` để tạm giữ hành vi cũ, và thuộc tính hệ thống `native.encoding` cho biết charset của nền tảng. Trước khi nâng, tìm mọi `new FileReader`, `new FileWriter`, `new Scanner(...)`, `getBytes()` và `new String(bytes)` không truyền charset, rồi ghi charset rõ ràng.

    `Files.readString`/`writeString` và `Path.of` có từ Java 11; `InputStream.transferTo` từ Java 9. `BufferedWriter` bắt đầu nhỏ trên virtual thread là hành vi của JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 15. Học tiếp

- [Virtual threads](../modern/virtual_threads.md): I/O chặn mà vẫn mở rộng được.
- [JVM: các vùng nhớ §3.2](../jvm/runtime_data_areas.md#32-heap-khong-phai-toan-bo-bo-nho-cua-tien-trinh): bộ nhớ ngoài heap.
- [Strings §8](strings.md#8-tu-chuoi-sang-byte-luon-can-mot-charset): chuỗi, byte và charset.
