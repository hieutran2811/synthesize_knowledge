---
title: "Java Serialization & Insecure Deserialization (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Java Object Serialization Specification SE 21; JDK 21 API (Serializable, ObjectInputStream, ObjectInputFilter); JEP 290, JEP 415; HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J35, J24, J18, J32; khung \"Java 11 khác gì\""
source_count: 12
---

# Java Serialization & Insecure Deserialization (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [I/O §8](io_nio.md), [Records](../modern/records.md) · Học tiếp: [Jackson](json_jackson.md), [Reflection](reflection_annotations.md).

**Bài này dành cho ai:** người gặp `implements Serializable` trong code cũ, trong session web, trong cache, và muốn biết khi nào nó an toàn, khi nào nó làm hỏng dữ liệu sau một lần nâng phiên bản, và vì sao nó đứng sau nhiều lỗ hổng chạy lệnh từ xa.

**Học xong bạn làm được:**

1. Giải thích bằng số đo vì sao giải tuần tự hóa (deserialization) là một "constructor ẩn" bỏ qua kiểm tra dữ liệu.
2. Giữ được dữ liệu đã ghi khi lớp thay đổi (`serialVersionUID`), và biết khi nào không giữ được.
3. Quyết định có dùng Java serialization hay chuyển sang JSON/Protobuf, và nếu buộc phải dùng thì phòng thủ thế nào.

Đặc tả: [Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/serial-arch.html), mục [lớp và `serialVersionUID`](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/class.html), mục [đọc object](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/input.html); javadoc [`Serializable`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/Serializable.html), [`ObjectInputFilter`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/ObjectInputFilter.html). Số đo lấy từ lab **J35** (`docs/java/labs/java/SerialLab.java` và `serial_evolution/`), lần chạy `t11-lab-2026-12-26-r24`, cùng **J24**, **J18**, **J32**.

<span id="what-serialization-la-gi"></span>

## 1. Serialization là ghi cả đồ thị object thành byte

Java serialization biến một object, **cùng mọi object nó trỏ tới**, thành một dãy byte (`ObjectOutputStream.writeObject`), và dựng lại từ dãy byte đó (`ObjectInputStream.readObject`). Nó được thiết kế năm 1997 cho RMI (gọi method từ xa) để gửi object qua mạng mà không phải viết code chuyển đổi.

Tiện lợi đó có giá. Dãy byte không chỉ chứa **dữ liệu** mà còn chứa **tên lớp** của từng object: lab J35 tìm thấy chuỗi `SerialLab$Line` ngay trong byte của một đơn hàng. Bên đọc dựng lại object của **bất kỳ lớp nào được ghi trong byte**. Mọi vấn đề lớn của Java serialization đều bắt nguồn từ hai điểm này.

<span id="how-co-che-hoat-ong"></span>
<span id="object-graph-rule-lan-truyen"></span>
<span id="transient-loai-field-khoi-serialization"></span>

## 2. Ghi gì, đọc lại thế nào

Khi ghi, `ObjectOutputStream` đi qua đồ thị: object gốc, các field của nó, object mà field trỏ tới, và cứ thế. Mỗi object chỉ ghi một lần; lần gặp lại được ghi bằng một tham chiếu ngược, nên vòng tham chiếu không làm lặp vô hạn. Mọi lớp trên đường đi phải `implements Serializable`, nếu không thì ném `NotSerializableException`.

Khi đọc, có một điều bất ngờ. **Lab J35**:

```text
fields|transient_after=null|static_after=changed after write|lo=1|hi=2
ctor|range_ctor_calls_during_read=0|base_ctor_calls_during_read=1
```

- Field `transient` không được ghi: đọc lại ra `null`. Field `static` thuộc về lớp, không thuộc object, nên cũng không được ghi (đọc lại thấy giá trị hiện tại trong JVM, `changed after write`).
- **Constructor của lớp `Range` không chạy** khi đọc (0 lần). Thay vào đó, JVM chạy constructor không tham số của lớp cha **đầu tiên không** `Serializable` (ở đây là `Base`: 1 lần), rồi điền thẳng các field từ byte vào object ([đặc tả, mục đọc object](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/input.html)).

## 3. Một constructor ẩn bỏ qua kiểm tra

Constructor của `Range` từ chối `lo > hi`. Nhưng deserialization không gọi constructor đó, nên nó tin vào bất cứ giá trị nào có trong byte. **Lab J35** ghi một `Range(1, 2)` hợp lệ, rồi sửa 4 byte cuối của dãy byte (vị trí của field `lo`):

```text
forged|lo=100|hi=2|invariant_holds=false
forged_checked|result=InvalidObjectException:lo > hi
```

- Lớp `Range` thường: đọc ra object `lo=100, hi=2`, một object mà constructor **không bao giờ** cho tạo.
- Lớp `CheckedRange` có `readObject` tự kiểm lại ràng buộc sau `defaultReadObject()`: dữ liệu sửa bị từ chối.

Bài học: với mọi lớp `Serializable`, **byte là một đường tạo object thứ hai**. Mọi kiểm tra trong constructor phải được lặp lại ở `readObject`, hoặc dùng các cách ở §5 để bắt dữ liệu đi qua constructor.

!!! warning "Dễ nhầm"
    "Field `final` và constructor kiểm tra nên object của tôi luôn hợp lệ." Không, với lớp `Serializable`: deserialization điền field `final` trực tiếp mà không qua constructor (lab J35: `lo=100, hi=2`). Ngoại lệ là record và enum: record đi qua constructor chuẩn (lab J18), enum được tra theo tên (lab J32).

<span id="serialversionuid-version-cua-class"></span>

## 4. `serialVersionUID`: khi lớp thay đổi

Mỗi lớp serializable có một số phiên bản 64 bit, `serialVersionUID`. Khi đọc, số trong byte phải bằng số của lớp hiện tại, nếu không thì ném `InvalidClassException`. Nếu bạn không khai báo, JVM **tự tính** từ hình dạng của lớp: tên, modifier, interface, field, constructor, method ([đặc tả, mục 4.6](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/class.html)).

**Lab J35** ghi một `Account` bản 1 ra file, rồi đọc bằng bản 2 (thêm field `currency`):

| Bản 1 → bản 2 | Kết quả |
|---|---|
| Không khai báo `serialVersionUID` | `InvalidClassException: local class incompatible: stream classdesc serialVersionUID = 2499488923309753672, local class serialVersionUID = -5449989612384644210` |
| Cả hai khai báo `serialVersionUID = 1L` | Đọc được; field mới `currency = null` |

Thêm một field là đủ để số tự tính thay đổi, và mọi dữ liệu cũ (session lưu trên đĩa, cache, hàng đợi) không đọc được nữa. Javadoc của `Serializable` "strongly recommended" khai báo số này, vì cách tính mặc định "highly sensitive to class details that may vary depending on compiler implementations".

Khai báo `serialVersionUID` cố định không làm mọi thay đổi trở nên an toàn. Thêm field thì được (giá trị mặc định), thêm một lớp vào cây kế thừa cũng được; nhưng đổi kiểu một field, chuyển một lớp lên hay xuống trong cây kế thừa, hay xóa `Serializable` khỏi một lớp trong đồ thị vẫn làm hỏng việc đọc ([đặc tả, mục 5.6](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/version.html)).

<span id="how-tuy-bien-qua-trinh-serialization"></span>
<span id="writeobject-readobject-hook-tuy-bien"></span>
<span id="externalizable-kiem-soat-hoan-toan"></span>
<span id="writereplace-readresolve-trao-object"></span>
<span id="serialization-proxy-pattern-buoc-du-lieu-i-qua-constructor"></span>
<span id="how-record-serialization-java-16"></span>

## 5. Các cách tùy biến, xếp theo độ an toàn

| Cách | Làm gì | Dùng khi |
|---|---|---|
| `readObject` / `writeObject` (`private`) | Gọi `defaultReadObject()` rồi tự kiểm hoặc tự ghi thêm | Kiểm lại ràng buộc (§3), bỏ qua field nhạy cảm |
| `writeReplace` / `readResolve` | Thay object được ghi hoặc được đọc bằng object khác | Singleton (lab J32: lớp có `readResolve` đọc lại ra đúng instance) |
| **Serialization proxy** | `writeReplace` ghi một lớp nhỏ chỉ chứa dữ liệu; `readResolve` của lớp nhỏ gọi **constructor thật** | Muốn mọi object được tạo qua constructor |
| `Externalizable` | Tự ghi và đọc toàn bộ; cần constructor `public` không tham số | Hiếm khi cần: dễ sai hơn các cách trên |
| **Record** | Luôn đọc qua constructor chuẩn | Lớp dữ liệu mới (lab J18) |
| **Enum** | Chỉ ghi tên, đọc lại bằng `valueOf` | Hằng số (lab J32) |

Serialization proxy là cách viết tay của điều record làm sẵn: dữ liệu đọc từ byte phải đi qua constructor, nên kiểm tra không bị bỏ qua.

<span id="insecure-deserialization-rui-ro-dan-toi-rce-nghiem-trong"></span>
<span id="vi-sao-deserialize-du-lieu-khong-tin-cay-rce"></span>
<span id="gadget-chain-kinh-ien"></span>
<span id="noi-lo-hong-hay-an-nau"></span>

## 6. Vì sao đọc byte không tin cậy dẫn tới chạy lệnh từ xa

Ghép hai điểm ở §1 lại: **bên gửi chọn lớp nào được tạo**, và việc tạo object chạy code. Khi đọc, JVM gọi `readObject` của các lớp đó; khi đưa object vào `HashMap` để dựng lại đồ thị, nó gọi `hashCode` và `equals`. Kẻ tấn công không cần đưa code mới vào. Họ chỉ cần **sắp xếp các lớp đã có trên classpath** (của JDK, của các thư viện phổ biến) sao cho chuỗi lời gọi đó, mỗi bước vô hại, cuối cùng gọi tới một method chạy lệnh hệ điều hành. Chuỗi đó gọi là **gadget chain**.

Năm 2015, các chuỗi dùng lớp có sẵn của Apache Commons Collections cho thấy hàng loạt máy chủ ứng dụng Java (đọc byte serialization qua RMI, JMX, HTTP) bị chạy lệnh từ xa mà không cần đăng nhập. Điểm cần nhớ: lỗ hổng **không** nằm trong code của bạn hay của thư viện; nó nằm ở chỗ bạn đọc byte từ nguồn không tin cậy.

Những chỗ hay ẩn việc đọc byte serialization:

- Session web lưu sang Redis hoặc đĩa bằng bộ chuyển đổi mặc định của JDK.
- Cache phân tán và hàng đợi tin nhắn (ví dụ `ObjectMessage` của JMS) dùng Java serialization.
- RMI, JMX từ xa, các giao thức gọi từ xa cũ dựa trên `ObjectInputStream`.
- Cookie hay tham số ẩn chứa object đã mã hóa base64.

<span id="how-phong-thu-insecure-deserialization"></span>
<span id="1-tot-nhat-khong-deserialize-du-lieu-khong-tin-cay"></span>
<span id="2-jep-290-serialization-filter-java-9-backport-8u121"></span>
<span id="3-look-ahead-deserialization-kiem-tra-class-truoc-khi-dung-giai-phap-cu"></span>
<span id="4-phong-thu-chieu-sau"></span>

## 7. Phòng thủ

1. **Không đọc Java serialization từ nguồn không tin cậy.** Dùng JSON hoặc Protobuf với **kiểu đích do bạn chỉ định** ([Jackson](json_jackson.md)). Đây là biện pháp duy nhất loại bỏ cả lớp lỗ hổng.
2. **Nếu buộc phải dùng: bộ lọc danh sách cho phép.** Từ Java 9 ([JEP 290](https://openjdk.org/jeps/290)), `ObjectInputFilter` kiểm từng lớp **trước khi** tạo object. Lab J24 đọc với bộ lọc `java.util.Date;!*`: `Date` được nhận, `StringBuilder` bị từ chối (`filter status: REJECTED`), xem [I/O §8](io_nio.md). Java 17 ([JEP 415](https://openjdk.org/jeps/415)) thêm bộ lọc theo ngữ cảnh cho toàn JVM. Đặt bộ lọc cho cả JVM bằng thuộc tính `jdk.serialFilter`, và giới hạn độ sâu, số object, kích thước mảng.
3. **Kỹ thuật cũ "look-ahead"** (lớp con của `ObjectInputStream` override `resolveClass` để từ chối lớp lạ) là tiền thân của bộ lọc; với Java 9+ hãy dùng `ObjectInputFilter`.
4. **Phòng thủ nhiều lớp:** gỡ thư viện không dùng khỏi classpath (bớt gadget), chạy với quyền tối thiểu, và theo dõi bản vá của thư viện.

<span id="when-khi-nao-dung-java-serialization"></span>
<span id="compare-java-serialization-vs-cac-inh-dang-khac"></span>
<span id="trade-offs"></span>

## 8. So với các định dạng khác

Lab J35 ghi cùng một đơn hàng (3 dòng) theo hai cách:

```text
size|java_serialization_bytes=308|json_bytes=178|stream_mentions_class_names=true
```

| Tiêu chí | Java serialization | JSON (Jackson) | Protobuf |
|---|---|---|---|
| Kích thước (lab J35) | 308 byte | 178 byte | (chưa đo) |
| Chứa tên lớp Java | Có | Không (trừ khi bật kiểu đa hình theo tên lớp) | Không |
| Bên đọc chọn kiểu đích | Không: byte chọn | Có | Có (từ file `.proto`) |
| Đọc được từ ngôn ngữ khác | Không | Có | Có |
| Đổi lớp mà vẫn đọc dữ liệu cũ | Khó (§4) | Dễ (bỏ qua field lạ tùy cấu hình) | Dễ (theo số thứ tự field) |
| Viết thêm code | Không | Ít | Cần file `.proto` |

Java serialization chỉ còn hợp lý khi cả hai đầu là cùng một ứng dụng Java, dữ liệu không đến từ bên ngoài, và không cần sống qua nhiều phiên bản (ví dụ: sao chép object sâu trong bộ nhớ, dù copy constructor vẫn rõ ràng hơn).

<span id="real-world-usage"></span>

Ví dụ thực tế: cấu hình Spring Session hoặc cache Redis dùng bộ chuyển đổi JSON thay cho bộ chuyển đổi JDK mặc định, vừa tránh rủi ro ở §6 vừa tránh lỗi `InvalidClassException` sau mỗi lần sửa lớp ở §4.

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Ghi tên lớp vào byte, bên đọc tạo đúng lớp đó | Đặc tả serialization | Dựng lại đồ thị object bất kỳ không cần code | Bên gửi chọn lớp được tạo: gốc của gadget chain (§6) |
| Không gọi constructor của lớp serializable | Đặc tả, mục đọc object | Tạo được object không có constructor không tham số | Bỏ qua kiểm tra dữ liệu (lab J35) |
| `serialVersionUID` tự tính khi thiếu | Đặc tả, mục 4.6 | Phát hiện lớp đã đổi | Thêm một field là không đọc được dữ liệu cũ (lab J35) |
| Bộ lọc thay vì cấm | JEP 290, JEP 415 | Giữ tương thích cho hệ thống cũ | Phải tự liệt kê lớp được phép; sai là vẫn hở |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `InvalidClassException: local class incompatible` sau khi phát hành | Lớp đổi hình dạng, không khai báo `serialVersionUID` | Lab J35; so hai số trong thông báo |
| `NotSerializableException` | Một object trong đồ thị không `Serializable` | Tên lớp có trong thông báo; đánh dấu field đó `transient` nếu không cần ghi |
| Field ra `null` sau khi đọc lại | Field `transient` hoặc mới thêm | Lab J35 |
| Object không hợp lệ xuất hiện dù constructor kiểm tra | Dữ liệu đến qua deserialization | Lab J35; thêm `readObject` kiểm lại hoặc dùng record |
| `InvalidClassException: filter status: REJECTED` | Bộ lọc chặn một lớp | Lab J24; thêm lớp đó vào danh sách nếu thật sự cần |
| Công cụ quét bảo mật cảnh báo "unsafe deserialization" | Có `ObjectInputStream.readObject` trên dữ liệu từ ngoài | Tìm mọi chỗ đọc; chuyển sang JSON hoặc đặt bộ lọc |

## 11. Tự giải thích theo Feynman

1. Hai điểm nào ở §1 là gốc của mọi vấn đề lớn của Java serialization?
2. Lab J35: khi đọc lại một `Range`, constructor nào chạy, constructor nào không? Vì sao?
3. Kể lại thí nghiệm sửa byte ở §3 và giải thích vì sao `CheckedRange` chặn được còn `Range` thì không.
4. Vì sao thêm một field làm hỏng việc đọc dữ liệu cũ khi không khai báo `serialVersionUID`?
5. Gadget chain là gì? Vì sao lỗ hổng không cần code của kẻ tấn công nằm trên máy chủ?
6. **Dự đoán (chưa chạy trong lab):** trong lab J35, bản 2 của `Account` (có `serialVersionUID = 1L`) đổi field `balance` từ `long` sang `String`. Đọc dữ liệu bản 1 thì sao?
7. **Phát biểu sai:** "khai báo `serialVersionUID` là đủ để mọi thay đổi lớp đều tương thích". Sửa lại bằng số đo và đặc tả.
8. **Đổi một dữ kiện:** thay `Range` bằng `record Range(int lo, int hi)` với compact constructor kiểm `lo <= hi`, rồi làm lại thí nghiệm sửa byte. Kết quả khác thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §6 · câu 6 → §4 · câu 7 → §4 · câu 8 → §3, §5.

??? note "Đáp án"
    1. Byte chứa tên lớp của từng object, và bên đọc tạo object của bất kỳ lớp nào được ghi trong byte.
    2. Constructor của `Range` không chạy (0 lần); constructor không tham số của `Base`, lớp cha đầu tiên không `Serializable`, chạy 1 lần. Đặc tả cho JVM tạo object rồi điền field từ byte, chỉ chạy constructor của phần không serializable (lab J35).
    3. Ghi một `Range(1, 2)` hợp lệ, sửa 4 byte cuối (field `lo`) thành 100, đọc lại: `Range` cho `lo=100, hi=2` vì không có gì kiểm; `CheckedRange` có `readObject` kiểm lại sau `defaultReadObject()` nên ném `InvalidObjectException` (lab J35).
    4. Khi thiếu khai báo, JVM tính `serialVersionUID` từ hình dạng lớp (gồm danh sách field). Thêm field làm số thay đổi, nên số trong byte cũ khác số của lớp mới: `InvalidClassException` (lab J35).
    5. Một chuỗi các lớp có sẵn trên classpath mà khi được tạo và dựng lại (qua `readObject`, `hashCode`, `equals`) gọi nhau thành một hành động nguy hiểm. Kẻ tấn công chỉ gửi byte chọn và sắp xếp các lớp đó; code chạy là code có sẵn.
    6. Đọc thất bại với `InvalidClassException` báo kiểu field không khớp, dù `serialVersionUID` giống nhau: đặc tả coi đổi kiểu field nguyên thủy là thay đổi không tương thích. (Suy luận từ đặc tả, mục 5.6; lab chưa chạy biến thể này.)
    7. `serialVersionUID` chỉ cho phép thử đọc; thay đổi phải nằm trong danh sách "tương thích" của đặc tả. Lab J35: thêm field thì được (giá trị mặc định `null`). Đổi kiểu field, chuyển lớp lên hay xuống trong cây kế thừa, bỏ `Serializable` vẫn không tương thích; thêm lớp vào cây kế thừa thì đặc tả xếp vào loại tương thích.
    8. Byte sửa bị từ chối: record được đọc qua constructor chuẩn, nên compact constructor chạy và ném `IllegalArgumentException` (thường được bọc thành `InvalidObjectException`). Lab J18 đã đo việc constructor chuẩn được gọi khi đọc record; lab chưa chạy thí nghiệm sửa byte trên record.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (lớp thường hay record, có hay không `readObject`, có hay không `serialVersionUID`, loại thay đổi của lớp) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J35
```

- `SerialLab` in field `transient`/`static`, số lần constructor chạy, kết quả sửa byte, và kích thước so với JSON.
- `serial_evolution/` ghi `Account` bản 1 rồi đọc bằng bản 2, với và không có `serialVersionUID`.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8.

!!! note "Java 11 khác gì"
    Cơ chế serialization giống nhau trên Java 11. Java 11 đã có bộ lọc `ObjectInputFilter` và `jdk.serialFilter` (Java 9, [JEP 290](https://openjdk.org/jeps/290)); bộ lọc theo ngữ cảnh cho toàn JVM ([JEP 415](https://openjdk.org/jeps/415)) cần Java 17. Record (đọc qua constructor chuẩn) cần Java 16, nên trên Java 11 phải dùng serialization proxy hoặc `readObject` để có cùng bảo đảm.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Jackson](json_jackson.md): định dạng thay thế, và chỗ JSON cũng có rủi ro tương tự (kiểu đa hình theo tên lớp).
- [Records](../modern/records.md): serialization đi qua constructor chuẩn.
- [Enums](enums.md): serialization chỉ ghi tên.
