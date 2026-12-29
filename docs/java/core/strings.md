---
title: "String – Deep Dive"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §3.10.5, §15.18.1, §15.29; javadoc String, Pattern, Normalizer SE 21; mã nguồn tag jdk-21.0.13+9 (String, StringUTF16, Pattern); HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J20 (run r13), J24 (run r12); khung \"Java 11 khác gì\""
source_count: 11
---

# String – Deep Dive

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [JVM: các vùng nhớ](../jvm/runtime_data_areas.md) · Học tiếp: [Object methods](object_methods.md), [I/O và NIO](io_nio.md).

**Bài này dành cho ai:** người viết Java hằng ngày, đã quen `String`, `+`, `split`, `matches`, và muốn biết vì sao cùng một dòng code lúc chạy nhanh lúc chạy chậm, vì sao hai chuỗi "giống hệt nhau" lại không bằng nhau, và vì sao chữ tiếng Việt hay gây lỗi.

**Học xong bạn làm được:**

1. Ước lượng một chuỗi chiếm bao nhiêu byte và biết vì sao văn bản tiếng Việt tốn gấp đôi.
2. Biết khi nào `==` trên chuỗi "tình cờ" đúng, và vì sao không bao giờ được dựa vào đó.
3. Nhận ra ba thứ gây chậm thật sự: nối chuỗi trong vòng lặp, `String.matches` lặp lại, và regex bùng nổ.
4. So sánh, đổi hoa thường và cắt chuỗi đúng với Unicode.

Đặc tả: [javadoc `String`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/String.html) và [JLS SE 21 chương 3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-3.html), [chương 15](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html). Số đo lấy từ lab **J20** (`docs/java/labs/java/StringLab.java`, `DedupLab.java`), lần chạy `t11-lab-2026-12-25-r13`, container 2 CPU; phần charset lấy từ lab **J24** (run r12).

<span id="what-string-trong-java"></span>
<span id="compact-strings-java-9"></span>

## 1. Bên trong một `String`

Một `String` trong JDK 21 là một object nhỏ giữ ba thứ: mảng `byte[] value` chứa ký tự, một byte `coder` cho biết mảng đang mã hóa kiểu gì, và một ô `hash` để nhớ `hashCode()` sau lần tính đầu.

`coder` có hai giá trị. Đây là **compact strings** ([JEP 254](https://openjdk.org/jeps/254), từ Java 9):

- **LATIN1:** mọi ký tự nằm trong bảng Latin-1 (mã 0–255), nên mỗi ký tự tốn **1 byte**.
- **UTF16:** chỉ cần **một** ký tự ngoài Latin-1, cả chuỗi chuyển sang mỗi ký tự **2 byte**.

Lab J20 tạo hai chuỗi 1.000 ký tự từ mảng `char[]`, một chuỗi toàn chữ `a`, một chuỗi giống hệt nhưng ký tự cuối là `ệ`:

| Chuỗi 1.000 ký tự | Byte cấp phát (lab J20) |
|---|---|
| Toàn `a` | 1.040 |
| 999 chữ `a` và 1 chữ `ệ` | 3.056 |
| Toàn `a`, chạy với `-XX:-CompactStrings` | 2.040 |

Vì sao là 3.056 mà không phải khoảng 2.040? Mã nguồn `StringUTF16.compress` của JDK 21 cấp trước một mảng Latin-1 1.000 byte rồi chép từng ký tự vào. Gặp `ệ`, nó bỏ mảng đó và cấp mảng UTF-16 2.000 byte. Chuỗi giữ lại khoảng 2.040 byte, nhưng tổng cấp phát là 3.056 byte; mảng 1.000 byte bị bỏ thành rác ngay.

!!! warning "Dễ nhầm"
    "Tiếng Việt có dấu thì vẫn là Latin-1." Chỉ đúng với một phần: `à`, `á`, `â`, `ã`, `é`, `ê`, `ô`, `ú` có trong Latin-1, nhưng `ă`, `đ`, `ơ`, `ư` và hầu hết chữ có hai dấu (`ệ`, `ạ`, `ả`, `ữ`) thì không. Gần như mọi đoạn văn tiếng Việt thật sự đều lưu theo UTF-16, tức 2 byte mỗi ký tự.

<span id="how-string-pool-immutability"></span>
<span id="tai-sao-string-immutable"></span>
<span id="why-string-la-immutable"></span>

## 2. Bất biến, và vì sao điều đó quan trọng

`String` không có method nào đổi nội dung của chính nó. `toUpperCase`, `replace`, `substring` đều trả về **chuỗi mới**. Thiết kế này đem lại bốn thứ:

1. **Chia sẻ an toàn:** nhiều biến, nhiều thread cùng trỏ tới một chuỗi mà không cần khóa.
2. **Nhớ được `hashCode`:** nội dung không đổi nên hash tính một lần rồi dùng lại. Đó là lý do `String` làm khóa `HashMap` rất rẻ.
3. **An toàn khi làm tham số:** tên file, URL, tên class truyền vào một API không thể bị bên gọi sửa sau khi API đã kiểm tra.
4. **Dùng chung được trong pool**, mục tiếp theo.

Cái giá: mỗi lần "sửa" là một lần cấp phát. Mục 3 cho thấy cái giá đó lớn thế nào khi đặt trong vòng lặp.

<span id="string-pool-string-interning"></span>

## 3. String pool, `==` và `intern`

JLS §3.10.5 quy định mọi **literal** chuỗi giống nhau trong chương trình trỏ tới **cùng một object** (literal được *interned*). JLS §15.29 thêm: biểu thức hằng như `"a" + "b"`, hay `fa + "b"` với `fa` là biến `final` gán bằng literal, được trình biên dịch tính sẵn, nên kết quả cũng là literal đã interned.

Lab J20:

```java
String ab = "ab";
final String fa = "a";
String va = "a";
ab == fa + "b"           // true:  biểu thức hằng, tính lúc biên dịch
ab == va + "b"           // false: nối lúc chạy, tạo object mới
ab.equals(va + "b")      // true
ab == (va + "b").intern() // true
```

Quy tắc rút ra: **`==` trên chuỗi so địa chỉ, không so nội dung**. Nó đúng "tình cờ" khi cả hai phía là hằng, và sai ngay khi một phía đến từ input, database hay phép nối lúc chạy. Luôn dùng `equals` (hoặc `Objects.equals` nếu có thể `null`).

`intern()` đưa một chuỗi vào pool và trả về bản trong pool. Nó hiếm khi đáng dùng trong code ứng dụng: pool là một bảng hash trong JVM, và chuỗi interned sống tới khi không còn ai tham chiếu.

**String deduplication là một việc khác.** Với `-XX:+UseStringDeduplication` ([JEP 192](https://openjdk.org/jeps/192), đưa vào G1 từ 8u20; từ JDK 18 dùng được cả với Serial, Parallel và ZGC theo [ghi chú phát hành JDK 18](https://www.oracle.com/java/technologies/javase/18-relnote-issues.html); chỉ áp dụng cho chuỗi đã sống qua vài lần GC), bộ thu gom cho các chuỗi cùng nội dung **dùng chung một mảng `byte[]`**, nhưng chúng vẫn là các object `String` khác nhau. Lab J20 giữ 500.000 chuỗi cùng nội dung:

| Cấu hình | Heap đã dùng sau 6 lần GC (lab J20) |
|---|---|
| G1, không dedup | 43.398 KB |
| G1 + `-XX:+UseStringDeduplication` | 16.021 KB |

Hai chuỗi bất kỳ trong danh sách vẫn `!=` nhau ở cả hai cấu hình. Dedup tiết kiệm bộ nhớ khi heap đầy chuỗi lặp (mã trạng thái, tên tỉnh, JSON key), mà không đổi ngữ nghĩa của `==`.

<span id="how-string-concatenation-internals"></span>
<span id="how-stringbuilder-vs-stringbuffer"></span>

## 4. Nối chuỗi: một biểu thức thì rẻ, một vòng lặp thì không

Từ Java 9 ([JEP 280](https://openjdk.org/jeps/280)), `a + b + c` được biên dịch thành một lệnh `invokedynamic` tới `StringConcatFactory`. Lúc chạy lần đầu, JVM sinh ra một cách nối tối ưu: tính trước tổng độ dài, cấp đúng một mảng, chép các phần vào. Với **một biểu thức**, `+` nhanh ngang `StringBuilder`; không cần đổi code cũ sang `StringBuilder` cho đẹp.

Vấn đề là **vòng lặp**. `s += c` ở mỗi vòng tạo một chuỗi mới và chép toàn bộ chuỗi cũ sang. Vòng thứ `i` chép `i` ký tự, nên tổng số byte chép tăng theo bình phương số vòng. Lab J20:

| Số vòng | `s += c`: thời gian / cấp phát | `StringBuilder`: thời gian / cấp phát |
|---|---|---|
| 10.000 | 11 ms / 50,6 MB | 0,6 ms / 47 KB |
| 20.000 | 20 ms / 200,9 MB | 0,4 ms / 94 KB |
| 40.000 | 78 ms / 801,8 MB | 0,3 ms / 189 KB |

Cột thời gian là **một lần đo**, không khởi động JIT trước, nên chỉ đọc như độ lớn: thời gian của `StringBuilder` *giảm* khi số vòng tăng là dấu hiệu JIT đang khởi động, không phải builder nhanh hơn với chuỗi dài. Cột byte cấp phát mới là số đáng tin. Gấp đôi số vòng thì `+=` cấp phát gấp bốn; `StringBuilder` chỉ gấp đôi. Với 40.000 ký tự, `+=` đã cấp gần 0,8 GB cho một chuỗi kết quả 40 KB. Trong một service, toàn bộ chỗ đó là việc cho GC.

**`StringBuilder` hay `StringBuffer`?** `StringBuffer` có từ Java 1.0, mọi method đều `synchronized`. Một builder hầu như luôn là biến cục bộ của một thread, nên khóa đó vô ích. Dùng `StringBuilder`; `StringBuffer` chỉ còn trong API cũ (ví dụ `Matcher.appendReplacement` trước Java 9).

!!! warning "Dễ nhầm"
    "JIT sẽ tự tối ưu `+=` trong vòng lặp." Lab J20 chạy với JIT bật sẵn, và số byte cấp phát vẫn tăng theo bình phương: mỗi vòng thật sự cần một chuỗi mới vì `String` bất biến.

<span id="how-string-methods-essential"></span>

## 5. Độ dài, Unicode và chữ hoa

### 5.1 `length()` đếm đơn vị UTF-16, không đếm ký tự

Ký tự ngoài mặt phẳng cơ bản (emoji, một số chữ Hán hiếm) cần **hai** `char` (một cặp *surrogate*). Lab J20: `"😀".length()` bằng **2**, `codePointCount` bằng **1**, và `"😀".substring(0, 1)` trả về một nửa cặp surrogate, không phải ký tự hợp lệ. Cắt chuỗi theo `length()` để giới hạn độ dài hiển thị (tên, tin nhắn) có thể làm hỏng emoji ở đầu cắt; dùng `codePoints()` hoặc `offsetByCodePoints`.

### 5.2 Hai chuỗi trông giống hệt nhưng không bằng nhau

Unicode cho phép viết `ệ` theo hai cách: một ký tự dựng sẵn (dạng **NFC**), hoặc chữ `e` cộng các dấu kết hợp (dạng **NFD**). Lab J20:

| | `"Việt"` dạng NFC | `"Việt"` dạng NFD |
|---|---|---|
| `length()` | 4 | 6 |
| `equals` nhau? | không | |
| Sau `Normalizer.normalize(..., NFC)` | bằng nhau | |

Dạng NFD hay đến từ tên file trên macOS, từ văn bản dán từ một số trình soạn thảo, hoặc từ bàn phím của vài hệ điều hành. Hệ quả: tìm kiếm không thấy, khóa trùng trong database, so sánh tên đăng nhập sai. Cách chữa: chuẩn hóa về NFC bằng [`Normalizer`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/text/Normalizer.html) **ở biên** (khi nhận input), trước khi lưu hay so sánh.

### 5.3 Chữ hoa phụ thuộc ngôn ngữ

`toUpperCase()` không tham số dùng locale mặc định của JVM. Lab J20: `"title".toUpperCase(Locale.forLanguageTag("tr"))` cho `TİTLE` (chữ I có dấu chấm của tiếng Thổ Nhĩ Kỳ), và chuỗi đó **không bằng** `"TITLE"`. Một server chạy với locale `tr` sẽ làm hỏng mọi phép so sánh mã, tên header hay tên enum viết hoa kiểu này. Với định danh kỹ thuật, luôn dùng `toUpperCase(Locale.ROOT)` hoặc `equalsIgnoreCase`.

<span id="how-text-blocks-java-15"></span>
<span id="how-stringformat-formatted-output"></span>

## 6. Những method hay dùng và chỗ chúng cắn

**`split` nhận regex và bỏ chuỗi rỗng ở cuối.** Lab J20:

| Lời gọi | Số phần tử | Vì sao |
|---|---|---|
| `"a.b.c".split(".")` | 0 | `.` là regex "mọi ký tự": mọi phần đều rỗng và bị bỏ |
| `"a.b.c".split(Pattern.quote("."))` | 3 | Dấu chấm theo nghĩa đen |
| `"a,b,,".split(",")` | 2 | Hai chuỗi rỗng ở cuối bị bỏ |
| `"a,b,,".split(",", -1)` | 4 | Giới hạn âm giữ mọi phần |

Với dữ liệu CSV có cột cuối có thể rỗng, `split(",")` làm mất cột mà không báo lỗi; dùng giới hạn `-1`, hoặc tốt hơn là một thư viện CSV thật vì CSV còn có dấu ngoặc kép.

**Các method thêm từ Java 11:** `strip()` (bỏ khoảng trắng theo định nghĩa Unicode; `trim()` chỉ bỏ ký tự mã ≤ 32), `isBlank()`, `lines()`, `repeat(n)`. Java 12 thêm `indent`, `transform`; Java 15 thêm `formatted`.

**Text block** (`"""`, [JEP 378](https://openjdk.org/jeps/378), Java 15) viết chuỗi nhiều dòng (SQL, JSON) mà không cần `\n` và dấu `+`. Trình biên dịch bỏ phần thụt lề chung và khoảng trắng cuối dòng; kết quả vẫn là một `String` bình thường, đã interned như mọi literal.

**`String.format` và `formatted`** dùng locale mặc định cho số và ngày. Với dữ liệu gửi cho máy khác đọc (log máy đọc, file trao đổi), truyền `Locale.ROOT` rõ ràng.

<span id="how-regular-expressions"></span>
<span id="pattern-matcher"></span>

## 7. Regex: biên dịch một lần, và cẩn thận với backtracking

### 7.1 `String.matches` biên dịch lại regex ở mỗi lần gọi

`s.matches(regex)` chính là `Pattern.compile(regex).matcher(s).matches()`. Gọi nó trong vòng lặp là biên dịch lại cùng một regex hàng nghìn lần. Lab J20 kiểm 200.000 địa chỉ email:

| Cách | Thời gian (vòng 2–3) | Cấp phát |
|---|---|---|
| `s.matches("...")` trong vòng lặp | 57–62 ms | 380,8 MB |
| `Pattern` biên dịch sẵn, `pattern.matcher(s).matches()` | 32–33 ms | 41,6 MB |

Lưu `Pattern` vào một hằng `static final`: [`Pattern`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/regex/Pattern.html) an toàn đa luồng, còn `Matcher` thì không, nên mỗi lần dùng tạo `Matcher` mới.

<span id="common-regex-patterns"></span>
<span id="lookahead-lookbehind"></span>

### 7.2 Backtracking bùng nổ: JDK 21 chặn được một phần

Engine regex của Java thử lần lượt từng cách khớp và **quay lui** khi thất bại. Một nhóm "mập mờ" bị lặp lại, tức nhóm có nhiều cách chia cùng một đoạn input, có thể tạo ra số cách thử tăng theo hàm mũ với độ dài input. Nếu regex kiểm input từ người dùng, đó là một lỗ hổng từ chối dịch vụ (ReDoS).

Ví dụ kinh điển `(a+)+b` trên chuỗi toàn `a` **không còn chậm** trên JDK 21: lab J20 đo 0 ms ở mọi độ dài. Mã nguồn `Pattern.java` (tag jdk-21.0.13+9) giải thích vì sao: với vòng lặp **greedy không giới hạn** (`*`, `+`, `{n,}`) của một nhóm không tất định, engine ghi nhớ các vị trí đã thử và thất bại, rồi không thử lại. Tối ưu này **bị tắt** khi regex có backreference (`\1`), và **không áp dụng** cho vòng lặp có giới hạn trên `{n,m}` hay vòng lặp lazy.

Lab J20 dùng một mẫu có giới hạn, `(\w+,?){1,50}$`, trên chuỗi `aaa…a!` (không khớp). Mỗi ô là một lần đo, không khởi động trước; lần chạy r10 cho 54, 269, 714 và 2.824 ms ở cột giữa, nên chỉ nên đọc tỉ lệ:

| Độ dài phần `a` | `(a+)+b` | `(\w+,?){1,50}$` | `(\w++,?){1,50}$` |
|---|---|---|---|
| 20 | 0 ms | 53 ms | 0 ms |
| 22 | 0 ms | 281 ms | 0 ms |
| 24 | 0 ms | 708 ms | 0 ms |
| 26 | 0 ms | 2.854 ms | 0 ms |

Cứ thêm 2 ký tự, mẫu thứ hai chậm thêm khoảng 2,5 đến 5 lần. Ngoại suy (chưa đo): với 40 ký tự, khoảng 2.854 ms × 4⁷, tức hơn mười giờ. Mẫu thứ ba chỉ đổi `\w+` thành **lượng từ possessive** `\w++` (ăn hết và không bao giờ nhả lại), nên mỗi nhóm chỉ còn một cách chia; kết quả khớp giống hệt, thời gian 0 ms.

Cách phòng: giới hạn độ dài input **trước** khi chạy regex; tránh nhóm lặp mà bên trong cũng lặp (`(x+)+`, `(\w+\s?)*`); dùng possessive (`++`, `*+`) hoặc nhóm nguyên tử `(?>...)` khi không cần quay lui; kiểm regex trên input dài và không khớp, vì đó mới là trường hợp xấu nhất.

**Lookahead và lookbehind** (`(?=...)`, `(?!...)`, `(?<=...)`, `(?<!...)`) kiểm một điều kiện mà không "ăn" ký tự. Ví dụ `^(?=.*\d)(?=.*[A-Z]).{8,}$` đòi mật khẩu có số và chữ hoa. Java chỉ cho lookbehind có độ dài giới hạn được.

<span id="how-charset-encoding"></span>

## 8. Từ chuỗi sang byte luôn cần một charset

Một `String` là các ký tự; file, socket và database lưu **byte**. Mỗi lần đổi qua lại (`getBytes`, `new String(bytes)`, `FileReader`, `InputStreamReader`) đều dùng một charset. Không truyền charset thì Java dùng charset mặc định.

Từ Java 18 ([JEP 400](https://openjdk.org/jeps/400)), charset mặc định là UTF-8 trên mọi nền tảng. Trước đó nó phụ thuộc locale của hệ điều hành. Lab J24 chạy cùng chương trình trong container với `LC_ALL=C` (giống nhiều image tối giản không cài locale):

| | JDK 11, `LC_ALL=C` | JDK 21, `LC_ALL=C` |
|---|---|---|
| Charset mặc định | US-ASCII | UTF-8 |
| `"Tiếng Việt"` ghi bằng `FileWriter` | 10 byte, chữ có dấu thành `?` | 14 byte, đúng |
| Tạo file tên `Tiếng.txt` | `InvalidPathException` | `InvalidPathException` |

Dòng cuối là điều JEP 400 không đổi: tên file vẫn mã hóa theo `sun.jnu.encoding`, tức theo locale. Chi tiết ở [I/O §6](io_nio.md#6-charset-noi-du-lieu-tieng-viet-hong-am-tham).

Quy tắc: **luôn truyền charset rõ ràng** (`StandardCharsets.UTF_8`) ở mọi chỗ đổi chuỗi sang byte, kể cả trên Java 21, vì code có thể chạy trên JVM cũ hơn và vì code rõ ý hơn.

<span id="components-string-performance-guide"></span>

## 9. Hướng dẫn hiệu năng, tóm tắt

| Tình huống | Làm | Tránh | Bằng chứng |
|---|---|---|---|
| Nối trong vòng lặp | `StringBuilder` (đặt dung lượng ban đầu nếu biết) | `s += x` | Lab J20: 801,8 MB so với 189 KB |
| Nối trong một biểu thức | `+` bình thường | Đổi sang `StringBuilder` cho "nhanh" | JEP 280 |
| Kiểm regex lặp lại | `static final Pattern` | `String.matches` trong vòng lặp | Lab J20: 380,8 MB so với 41,6 MB |
| Regex trên input người dùng | Giới hạn độ dài, possessive, kiểm với input dài không khớp | Nhóm lặp lồng nhau có giới hạn `{n,m}` | Lab J20: 2.854 ms ở 26 ký tự |
| Nhiều chuỗi trùng nội dung sống lâu | Xem xét string dedup (JDK 11: chỉ G1; JDK 18 trở lên: cả Serial, Parallel, ZGC) | `intern()` thủ công khắp nơi | Lab J20 (G1): 43.398 KB xuống 16.021 KB |
| So sánh định danh | `equals`, `Locale.ROOT` | `==`, `toUpperCase()` không locale | Lab J20 |

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| `String` bất biến | Javadoc `String` | Chia sẻ an toàn, nhớ hash, an toàn khi làm tham số | Mỗi lần "sửa" là một lần cấp phát (lab J20: `+=` bình phương) |
| Compact strings: 1 byte nếu đủ, 2 byte nếu không | JEP 254 | Chuỗi Latin-1 (định danh, JSON key) tốn nửa bộ nhớ | Thêm nhánh `coder` trong mọi method; một ký tự ngoài Latin-1 làm cả chuỗi gấp đôi; khi dựng từ `char[]` còn kèm một lần cấp phát bỏ đi (lab J20: 3.056 byte) |
| Literal được interned | JLS §3.10.5 | Các literal giống nhau dùng chung một object | `==` "tình cờ" đúng làm người ta tin nhầm vào nó |
| `+` qua `invokedynamic` | JEP 280 | Chiến lược nối được chọn lúc chạy, cải tiến được mà không cần biên dịch lại | Không cứu được vòng lặp |
| Ghi nhớ vị trí trong vòng lặp regex không giới hạn | Mã nguồn `Pattern.java` jdk-21.0.13+9 (suy ra từ code, javadoc không cam kết) | `(a+)+b` không còn bùng nổ | Mẫu `{n,m}`, lazy, có backreference vẫn bùng nổ; không được dựa vào tối ưu này |
| Charset mặc định UTF-8 | JEP 400 | Cùng một chương trình cho cùng byte trên mọi máy | Tên file và `System.out` vẫn theo locale |

<span id="real-world-usage-production"></span>

## 11. Ba mẫu thực tế

<span id="1-efficient-csv-builder"></span>

**Dựng file xuất lớn.** Một `StringBuilder` có dung lượng ban đầu ước lượng được (số dòng × độ dài dòng trung bình), hoặc ghi thẳng ra `BufferedWriter` thay vì dựng cả file trong bộ nhớ. Ghi bằng UTF-8 rõ ràng; nếu người nhận mở bằng Excel, thêm BOM là quyết định của định dạng, không phải của Java.

<span id="2-input-sanitization-voi-regex"></span>

**Kiểm input bằng regex.** `static final Pattern`, giới hạn độ dài trước, chuẩn hóa NFC rồi mới kiểm, và chọn regex không có nhóm lặp lồng nhau. Với email, URL, số điện thoại, ưu tiên thư viện kiểm chuyên dụng hoặc một regex đơn giản cộng kiểm tra nghiệp vụ, thay vì một regex "hoàn hảo" dài 200 ký tự.

<span id="3-template-engine-on-gian"></span>

**Ghép chuỗi theo mẫu.** Text block cộng `formatted(...)` đủ cho thông báo và SQL tĩnh. Không ghép giá trị người dùng vào SQL bằng chuỗi: dùng tham số `PreparedStatement` ([JDBC §3](../data/jdbc.md)). Không ghép vào HTML: dùng engine template có escape.

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| GC chạy dày, JFR cấp phát chỉ vào `byte[]` trong một hàm dựng chuỗi | `+=` trong vòng lặp | Xem hàm trong JFR allocation; đổi sang `StringBuilder` |
| CPU 100% ở một request, stack kẹt trong `java.util.regex.Pattern$Loop` hoặc `$GroupCurly` | Regex bùng nổ với input dài | Lấy thread dump; thử regex với input dài không khớp |
| Tìm kiếm không thấy bản ghi "giống hệt" | NFC và NFD khác nhau | So `length()` hai chuỗi; chuẩn hóa NFC |
| So sánh mã viết hoa sai chỉ trên một máy | Locale mặc định khác (`tr`) | In `Locale.getDefault()`; dùng `Locale.ROOT` |
| `?` thay cho chữ có dấu trong file | Charset mặc định không phải UTF-8 (JVM cũ, `LC_ALL=C`) | In `Charset.defaultCharset()`; truyền UTF-8 rõ ràng |
| `if (status == "ACTIVE")` lúc đúng lúc sai | So địa chỉ, không so nội dung | Đổi sang `equals`; bật cảnh báo của IDE/linter |
| Cột cuối của CSV biến mất | `split` bỏ chuỗi rỗng ở cuối | Dùng `split(",", -1)` hoặc thư viện CSV |

## 13. Tự giải thích theo Feynman

1. Vì sao một chuỗi 1.000 ký tự có một chữ `ệ` làm JVM cấp phát 3.056 byte, trong khi chuỗi toàn `a` chỉ tốn 1.040?
2. Một đồng nghiệp nói: "`==` trên chuỗi chạy đúng mà, test của tôi pass." Giải thích vì sao test đó có thể pass và vì sao code vẫn sai.
3. Gấp đôi số vòng `s += c` thì số byte cấp phát tăng bao nhiêu lần, và vì sao?
4. Trên JDK 21, `(a+)+b` chạy 0 ms nhưng `(\w+,?){1,50}$` chạy gần 3 giây với 26 ký tự. Điều gì khác nhau giữa hai mẫu?
5. Hai tên khách hàng hiển thị giống hệt nhau nhưng `equals` trả `false`. Kể hai nguyên nhân có thể có và cách phân biệt.
6. **Dự đoán (chưa chạy trong lab):** thêm một backreference vào mẫu kinh điển, thành `(a+)+\1b`, rồi chạy trên chuỗi 26 chữ `a`. Vẫn 0 ms hay vài giây trở lên? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Gọi `intern()` cho mọi chuỗi đọc từ database vừa tiết kiệm bộ nhớ, vừa cho phép so sánh bằng `==` cho nhanh."
8. **Đổi một dữ kiện:** chạy `DedupLab` với `-XX:+UseParallelGC -XX:+UseStringDeduplication`, một lần trên JDK 21 và một lần trên JDK 11. Heap sau GC có giảm như với G1 không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §3 · câu 3 → §4 · câu 4 → §7.2 · câu 5 → §5.2 · câu 6 → §7.2 · câu 7 → §3 · câu 8 → §3.

??? note "Đáp án"
    1. Một ký tự ngoài Latin-1 buộc cả chuỗi lưu theo UTF-16, mỗi ký tự 2 byte (2.000 byte). JDK 21 còn thử nén Latin-1 trước, nên đã cấp một mảng 1.000 byte rồi bỏ đi khi gặp `ệ`. Chuỗi giữ khoảng 2.040 byte, tổng cấp phát 3.056.
    2. Test thường so hai literal hoặc hai hằng: chúng là cùng một object trong pool (JLS §3.10.5, §15.29), nên `==` đúng. Khi một phía đến từ input, database hay phép nối lúc chạy, đó là object mới và `==` trả `false` dù nội dung giống (lab J20).
    3. Khoảng bốn lần (lab J20: 50,6 MB, 200,9 MB, 801,8 MB). Vòng thứ `i` chép toàn bộ `i` ký tự cũ sang chuỗi mới, nên tổng là 1 + 2 + … + n, tức tỉ lệ với n².
    4. JDK 21 ghi nhớ vị trí đã thất bại cho vòng lặp greedy **không giới hạn** của nhóm, nên `(a+)+` không thử lại. `{1,50}` là vòng lặp **có giới hạn**: tối ưu không áp dụng, và nhóm `\w+,?` có thể chia chuỗi `aaa` theo rất nhiều cách khi dấu phẩy là tùy chọn. Đổi sang `\w++` bỏ sự mập mờ đó.
    5. (a) Một chuỗi dạng NFC, một chuỗi dạng NFD: `length()` khác nhau, chuẩn hóa NFC thì bằng. (b) Khoảng trắng khác loại (khoảng trắng không ngắt dòng U+00A0, khoảng trắng ở cuối): `strip()` hoặc in mã từng ký tự để thấy. Kiểm bằng cách in `codePoints()` của cả hai.
    6. Vài giây trở lên, và tăng theo hàm mũ. Mã nguồn `Pattern.java` của JDK 21 tắt việc ghi nhớ vị trí thất bại khi regex có backreference, vì kết quả của nhóm giờ phụ thuộc phần đã khớp trước đó. Không còn tối ưu, `(a+)+` lại thử mọi cách chia chuỗi `a`. Đây là suy luận từ mã nguồn; lab chưa chạy mẫu này.
    7. Sai cả hai vế. `intern()` là một lần tra bảng hash trong JVM cho mỗi chuỗi, và chuỗi interned vẫn chiếm bộ nhớ như cũ tới khi không còn ai tham chiếu; nếu phần lớn giá trị khác nhau thì chỉ tốn thêm. Còn `==` chỉ đúng khi **mọi** đường đi tới chuỗi đều đã intern: một chỗ quên intern (input, phép nối) là sai, như lab J20 cho thấy với `va + "b"`. Muốn bớt chuỗi trùng thì dùng string dedup của GC; muốn so sánh thì dùng `equals`.
    8. Trên JDK 21: có, gần giống G1, vì từ JDK 18 Parallel GC cũng hỗ trợ dedup. Trên JDK 11: không, vì dedup khi đó chỉ có với G1, nên cờ không có tác dụng với Parallel. Đây là suy luận từ ghi chú phát hành; lab chỉ đo G1 trên JDK 21.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (phiên bản JDK, bộ thu gom, locale, độ dài input) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r13` cho J20, `r12` cho J24):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J20,J24
```

`StringLab` in: byte cấp phát của chuỗi Latin-1 và UTF-16 (có và không có compact strings), ba kích thước `+=` so với `StringBuilder`, các phép so sánh `==`, độ dài emoji và NFC/NFD, chữ hoa tiếng Thổ Nhĩ Kỳ, bốn lời gọi `split`, bảng backtracking và `String.matches` so với `Pattern` biên dịch sẵn. `DedupLab` chạy hai lần, có và không có `-XX:+UseStringDeduplication`.

Tự thử thêm (chưa chạy trong lab): thêm backreference vào `(a+)+b`, ví dụ `(a+)+\1b`, để thấy tối ưu ghi nhớ bị tắt và mẫu kinh điển bùng nổ trở lại.

!!! note "Java 11 khác gì"
    Compact strings, `invokedynamic` cho `+`, `strip`/`isBlank`/`lines`/`repeat` đều đã có trên Java 11. Khác biệt: text block (Java 15) và `formatted` (Java 15) không có; charset mặc định trên Java 11 theo locale, nên trong container `LC_ALL=C` nó là US-ASCII và chữ có dấu thành `?` (lab J24); ngay cả `javac` của JDK 11 cũng đọc file nguồn bằng US-ASCII trong locale đó và báo lỗi biên dịch với chữ tiếng Việt trong code, nên luôn đặt `-encoding UTF-8` (Maven: `project.build.sourceEncoding`). Khi nâng từ 11 lên 18 trở lên trên máy có charset mặc định khác UTF-8, dữ liệu cũ ghi bằng charset mặc định sẽ bị đọc như UTF-8: xem cách chuyển đổi (`-Dfile.encoding=COMPAT`, `native.encoding`) ở [I/O §6](io_nio.md#6-charset-noi-du-lieu-tieng-viet-hong-am-tham). String dedup trên JDK 11 chỉ có với G1.

<span id="ghi-chu-java-core-bo-sung-hoan-thanh"></span>

## 15. Học tiếp

- [Object methods](object_methods.md): `equals`/`hashCode` mà `String` làm đúng và class của bạn phải làm theo.
- [I/O và NIO §6](io_nio.md#6-charset-noi-du-lieu-tieng-viet-hong-am-tham): charset ở biên file, tên file và locale.
- [Performance tuning §5](performance_tuning.md#5-cac-mau-cham-pho-bien-co-so-o): đọc JFR để tìm chỗ cấp phát chuỗi.
