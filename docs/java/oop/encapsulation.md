---
title: "Encapsulation (Đóng Gói)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §6.6, §17.5; JDK 21 API (Collections, List.copyOf, Field.set); JEP 396, JEP 403; javac và HotSpot JDK 21 (Temurin 21.0.13.1+2) và JDK 11 (Temurin 11.0.33.1+1); số đo lab J31; khung \"Java 11 khác gì\""
source_count: 8
---

# Encapsulation (Đóng Gói)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Abstraction](abstraction.md) · Học tiếp: [Records](../modern/records.md), [Composition over Inheritance](composition.md).

**Bài này dành cho ai:** người viết `private` cho mọi field kèm getter và setter cho từng field, và muốn biết như vậy đã "đóng gói" chưa.

**Học xong bạn làm được:**

1. Phân biệt điều `private` bảo vệ (code khác không gọi tên field được) với điều nó không bảo vệ (getter làm lộ object bên trong, reflection).
2. Viết một lớp giữ được ràng buộc dữ liệu của nó, kể cả khi người gọi giữ tham chiếu tới list hay `Date` đã truyền vào.
3. Chọn mức truy cập (`private`, package-private, `protected`, `public`) để phần cài đặt đổi được mà không ai bị ảnh hưởng.

Đặc tả: [JLS SE 21 §6.6](https://docs.oracle.com/javase/specs/jls/se21/html/jls-6.html#jls-6.6) (kiểm soát truy cập), [JLS §17.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.5) (field `final`). Số đo lấy từ lab **J31** (`docs/java/labs/java/EncapLab.java` và `java11/JdkReflectLab.java`), lần chạy `t11-lab-2026-12-26-r18`.

<span id="what-encapsulation-la-gi"></span>

## 1. Đóng gói là giữ lời hứa về dữ liệu

Máy ATM không cho bạn mở ngăn tiền. Bạn chỉ có nút "Rút", và nút đó kiểm số dư trước khi trả tiền. Nhờ vậy ngân hàng luôn giữ được một điều: **số dư không bao giờ âm**.

Một lớp được đóng gói tốt cũng vậy. Nó có những **ràng buộc** (invariant) phải luôn đúng, ví dụ:

- `Order`: tổng tiền bằng tổng các dòng; không thêm dòng sau khi đã thanh toán.
- `DateRange`: ngày bắt đầu không sau ngày kết thúc.

Đóng gói là sắp xếp để **chỉ code của chính lớp đó** thay đổi được trạng thái, nên chỉ một chỗ phải kiểm ràng buộc. `private` là công cụ, ràng buộc mới là mục đích.

<span id="how-access-modifiers"></span>
<span id="quy-tac-thuc-te"></span>
<span id="cap-5-package-private-nhu-cong-cu-thiet-ke"></span>

## 2. Bốn mức truy cập

| Mức | Ai truy cập được ([JLS §6.6](https://docs.oracle.com/javase/specs/jls/se21/html/jls-6.html#jls-6.6)) | Dùng cho |
|---|---|---|
| `private` | Chỉ trong lớp (và các lớp lồng cùng lớp ngoài cùng) | Mọi field; method phụ trợ |
| *(không ghi gì)*: package-private | Mọi lớp cùng package | Lớp và method cài đặt mà chỉ package này dùng |
| `protected` | Cùng package **và** lớp con ở package khác | Bước mà lớp con được phép thay (Template Method) |
| `public` | Mọi nơi (trong module, nếu package được `exports`) | Hợp đồng bạn cam kết giữ |

Hai điều hay bị nhầm:

- `protected` **rộng hơn** package-private, không hẹp hơn: nó gồm cả package lẫn lớp con.
- Package-private là công cụ thiết kế tốt nhất bị bỏ quên. Một package `payment` có thể chỉ để `PaymentService` là `public`, còn `BankClient`, `FeeCalculator` là package-private: đổi tên hay xóa chúng không ảnh hưởng ai ngoài package.

Từ Java 9, module thêm một tầng: lớp `public` trong package **không** được `exports` vẫn không truy cập được từ module khác ([Java modules](../modern/java_modules.md)).

<span id="how-cac-cap-o-encapsulation"></span>
<span id="cap-1-che-giau-field-bang-private"></span>
<span id="cap-2-tranh-tra-ve-reference-cua-mutable-object"></span>
<span id="4-pitfall-datecollection-leak"></span>

## 3. `private` chỉ chặn trình biên dịch

`private` nghĩa là code bên ngoài không viết được `order.lines`. Nó **không** ngăn người khác có tham chiếu tới chính object `lines`. **Lab J31**:

```java
class Order {
    private final List<String> lines = new ArrayList<>();
    List<String> leakyLines() { return lines; }                          // trả chính list bên trong
    List<String> viewLines() { return Collections.unmodifiableList(lines); }
    List<String> copyLines() { return List.copyOf(lines); }
}
```

```text
getter|count_after_caller_adds_through_getter=2
views|view_size_after_owner_adds=3|copy_size_after_owner_adds=2|view_add=UnsupportedOperationException|copyOf_of_immutable_is_same_instance=true
date|booking_start_changed_by_caller=true
```

- `leakyLines().add(...)` thêm được dòng **vượt qua mọi kiểm tra** của `Order`: số dòng thành 2. Field `private final` không giúp gì, vì `final` chỉ khóa **biến**, không khóa object mà biến trỏ tới.
- `Collections.unmodifiableList` là một **cửa sổ chỉ đọc** nhìn vào list gốc: người gọi không `add` được (`UnsupportedOperationException`), nhưng khi `Order` thêm dòng thì cửa sổ thấy ngay (3 phần tử).
- `List.copyOf` là **bản chụp**: giữ nguyên 2 phần tử. Nếu list truyền vào đã là list bất biến (`List.of`), `copyOf` trả lại **chính object đó**, không tốn bản sao ([`List.copyOf`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html#copyOf(java.util.Collection))).
- Một `Date` truyền vào constructor rồi giữ nguyên: người gọi đổi `Date` của họ thì `Booking` đổi theo.

Quy tắc **sao chép phòng thủ**: sao chép object có thể thay đổi **khi nhận vào** (constructor, setter) và **khi trả ra** (getter), hoặc dùng kiểu bất biến ngay từ đầu (`LocalDate` thay cho `Date`, `List.copyOf`).

| Trả ra | Người gọi sửa được? | Thấy thay đổi sau này của chủ? | Chi phí |
|---|---|---|---|
| Chính field | Có | Có | Không |
| `unmodifiableList` | Không | Có | Một object bọc nhỏ |
| `List.copyOf` | Không | Không | Sao chép (trừ khi nguồn đã bất biến) |

!!! warning "Dễ nhầm"
    "`private final List` là bất biến." Không: `final` chỉ cấm gán lại biến; nội dung list vẫn thay đổi được bởi bất kỳ ai có tham chiếu tới nó (lab J31). Muốn bất biến thì nội dung cũng phải bất biến (`List.copyOf`) và không được trả ra chính list có thể sửa.

<span id="cap-3-immutable-object-bat-bien-hoan-toan"></span>
<span id="cap-4-records-java-16-immutable-value-object-ngan-gon"></span>

## 4. Bất biến: đóng gói mạnh nhất

Một object **bất biến** không đổi trạng thái sau khi tạo xong, nên ràng buộc chỉ cần kiểm **một lần**, trong constructor. Công thức:

1. Mọi field `private final`.
2. Không có method thay đổi trạng thái; "thay đổi" là trả về object mới (`money.plus(other)`).
3. Lớp `final` (để lớp con không thêm trạng thái thay đổi được).
4. Sao chép phòng thủ mọi thành phần có thể thay đổi, khi nhận vào và khi trả ra.

Thêm một lợi ích ít người biết: field `final` có bảo đảm riêng trong mô hình bộ nhớ. Một thread khác thấy object **sau khi** constructor kết thúc thì chắc chắn thấy giá trị đúng của các field `final`, kể cả khi object được chia sẻ không qua đồng bộ ([JLS §17.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.5), xem [Java memory model](../jvm/java_memory_model.md)). Object bất biến vì thế chia sẻ an toàn giữa các thread.

`record` (Java 16) viết sẵn bước 1–3: field `private final`, lớp `final`, accessor, `equals`/`hashCode`/`toString` ([Records](../modern/records.md)). Bước 4 vẫn là việc của bạn: một record chứa mảng hay `ArrayList` vẫn bị sửa qua accessor (lab J18).

## 5. Reflection mở được `private`, và giới hạn của nó

Reflection cho phép đọc và ghi field `private` lúc chạy. **Lab J31**:

```text
reflect_private|count_after_reflective_replace=3
reflect_final|constant_field_now=99|constant_getter_returns=10|assigned_getter_returns=99
reflect_record|set_record_field=IllegalAccessException
```

- Field `private` của lớp **của bạn** (chạy từ class path) mở được bằng `setAccessible(true)`: lab thay cả list bên trong.
- Field `private final` gán trong constructor cũng đổi được (`assigned_getter_returns=99`). `final` không phải hàng rào bảo mật.
- Nhưng field `private final int constant = 10` là một **hằng biên dịch**: javac chép số 10 thẳng vào getter. Reflection đổi được field thành 99, getter vẫn trả 10. Hai chỗ đọc cùng một field cho hai kết quả khác nhau.
- Field của **record** không đổi được kể cả với `setAccessible(true)`: [`Field.set`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Field.html#set(java.lang.Object,java.lang.Object)) chỉ cho ghi field `final` khi lớp khai báo không phải hidden class và **không phải record**.

**Field của chính JDK** thì khác giữa các phiên bản. Lab J31 thử mở `ArrayList.elementData`:

| JVM | Kết quả |
|---|---|
| JDK 11 | Mở được (`opened_capacity_17`), in cảnh báo `WARNING: An illegal reflective access operation has occurred` |
| JDK 21 | `InaccessibleObjectException` |
| JDK 21 với `--add-opens java.base/java.util=ALL-UNNAMED` | Mở được |

JDK 16 đổi mặc định sang từ chối ([JEP 396](https://openjdk.org/jeps/396)), JDK 17 bỏ luôn tùy chọn nới lỏng ([JEP 403](https://openjdk.org/jeps/403)). Thư viện cũ (một số bản Lombok, mock framework, serializer) dựa vào việc này sẽ hỏng khi nâng lên Java 17+; cách sửa đúng là nâng thư viện, `--add-opens` chỉ là giải pháp tạm.

<span id="why-tai-sao-can-encapsulation"></span>
<span id="when-khi-nao-can-ap-dung-chat-hon"></span>
<span id="compare-gettersetter-vs-tell-dont-ask"></span>

## 6. Getter và setter cho mọi field không phải là đóng gói

Một lớp có `getX()`/`setX()` cho mọi field chỉ khác một lớp `public` field ở chỗ dài hơn: ai cũng đặt được bất kỳ giá trị nào, nên ràng buộc không có chỗ nào giữ.

Cách ngược lại gọi là **"tell, don't ask"**: thay vì hỏi dữ liệu rồi tự quyết định, hãy **bảo object làm việc**, để object tự kiểm ràng buộc.

```java
// Hỏi rồi tự làm: ràng buộc nằm rải ở người gọi
if (account.getBalance() >= amount) account.setBalance(account.getBalance() - amount);

// Bảo object làm: ràng buộc nằm một chỗ
account.withdraw(amount);   // tự kiểm số dư, tự ném lỗi nếu không đủ
```

Khi nào getter/setter vẫn hợp lý: lớp chỉ chở dữ liệu qua ranh giới (DTO cho JSON, entity cho JPA), nơi framework cần đọc và ghi từng field. Với những lớp đó, giữ logic nghiệp vụ ở chỗ khác hoặc dùng record cho DTO.

<span id="compare-encapsulation-trong-java-vs-ngon-ngu-khac"></span>

So với ngôn ngữ khác: Python không có `private` thật (quy ước dấu `_`); C# và Kotlin có property (getter/setter viết gọn) và Kotlin có `internal` (tương tự module). Ý tưởng giống nhau ở mọi nơi: đóng gói là việc **thiết kế** ai được thay đổi gì, không phải từ khóa.

<span id="trade-offs"></span>

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Kiểm soát truy cập lúc biên dịch | JLS §6.6 | Không tốn gì lúc chạy | Không chặn được tham chiếu bị lộ hay reflection (lab J31) |
| `final` khóa biến, không khóa object | JLS §4.12.4 | Đơn giản, áp dụng cho mọi kiểu | `private final List` vẫn bị sửa nội dung |
| Field `final` có bảo đảm khởi tạo giữa các thread | JLS §17.5 | Object bất biến chia sẻ an toàn | Ghi đè `final` bằng reflection làm mất bảo đảm đó |
| JDK chặn reflection vào nội bộ (JDK 16–17) | JEP 396, JEP 403 | JDK tự do đổi phần cài đặt; an toàn hơn | Thư viện cũ dựa vào nội bộ JDK hỏng khi nâng cấp |

<span id="real-world-usage-production"></span>
<span id="1-lombok-giam-boilerplate"></span>
<span id="2-ddd-value-object"></span>
<span id="3-spring-encapsulation-o-tang-service"></span>

Ví dụ thực tế:

- **Lombok:** `@Data` sinh getter cho mọi field, setter cho mọi field không `final`, và `equals`/`hashCode` trên mọi field, tức là đúng mô hình "mọi field mở" ở §6. `@Value` sinh lớp bất biến (field `private final`, lớp `final`). Với Java 16+, record làm được việc của `@Value` mà không cần thư viện.
- **Value object (DDD):** `Money(BigDecimal amount, Currency currency)` là record bất biến; mọi phép tính trả `Money` mới và kiểm cùng loại tiền.
- **Tầng service trong Spring:** inject qua constructor vào field `private final`; lớp cài đặt nội bộ để package-private; chỉ interface hoặc lớp dùng chung là `public`.

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Dữ liệu của object đổi mà không có method nào của nó được gọi | Getter trả chính list/map/`Date` bên trong, hoặc constructor giữ object người gọi truyền vào | Lab J31; tìm `return this.field` với kiểu có thể thay đổi |
| `UnsupportedOperationException` khi thêm vào list lấy từ getter | Getter trả `unmodifiableList`/`List.copyOf` (đúng thiết kế) | Gọi method nghiệp vụ của chủ thay vì sửa list |
| List "chỉ đọc" vẫn thay đổi khi duyệt | Đó là view (`unmodifiableList`), chủ vẫn đang sửa list gốc | Lab J31; dùng `List.copyOf` nếu cần bản chụp |
| `InaccessibleObjectException` sau khi nâng lên Java 17+ | Thư viện dùng reflection vào nội bộ JDK | Lab J31; nâng thư viện; tạm thời `--add-opens` đúng package |
| Đổi field `final` bằng reflection nhưng code vẫn thấy giá trị cũ | Field là hằng biên dịch, javac đã chép giá trị vào chỗ dùng | Lab J31 (`constant_getter_returns=10`) |

## 9. Tự giải thích theo Feynman

1. Dùng ví dụ ATM, giải thích vì sao mục đích của đóng gói là ràng buộc, còn `private` chỉ là công cụ.
2. `protected` và package-private, cái nào rộng hơn? Cho một ví dụ truy cập được bằng `protected` mà không được bằng package-private.
3. Lab J31: `leakyLines().add(...)` làm số dòng thành 2 dù field là `private final`. Giải thích từng từ khóa đã không ngăn được điều gì.
4. Khác nhau giữa `unmodifiableList` và `List.copyOf` khi chủ object thêm phần tử sau đó?
5. Vì sao object bất biến chia sẻ an toàn giữa các thread mà không cần khóa?
6. **Dự đoán (chưa chạy trong lab):** một record `Team(String name, List<String> members)` được tạo bằng `new Team("A", list)` với `list` là `ArrayList`. Người gọi `list.add("x")` sau đó. `team.members().size()` thay đổi không? Nếu compact constructor gán `members = List.copyOf(members)` thì sao?
7. **Phát biểu sai:** "field `final` không thể thay đổi, kể cả bằng reflection". Sửa lại bằng ba kết quả của lab J31.
8. **Đổi một dữ kiện:** trên Java 21, không có `--add-opens`, ứng dụng định nghĩa `class MyList extends ArrayList<String>` rồi gọi `MyList.class.getSuperclass().getDeclaredField("elementData").setAccessible(true)`. Kế thừa từ `ArrayList` có giúp mở được field đó không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3 · câu 4 → §3 · câu 5 → §4 · câu 6 → §3, §4 · câu 7 → §5 · câu 8 → §5.

??? note "Đáp án"
    1. ATM giữ một ràng buộc (số dư không âm) bằng cách chỉ cho bạn một nút "Rút" có kiểm tra. `private` giống việc khóa ngăn tiền: nó là cách để mọi thay đổi phải qua nút đó. Nếu lớp vẫn để lộ đường khác (getter trả object bên trong), khóa ngăn tiền không còn ý nghĩa.
    2. `protected` rộng hơn: gồm cả package lẫn lớp con ở package khác. Ví dụ: lớp `com.app.web.MyController extends com.lib.BaseController` gọi được method `protected` của `BaseController`, nhưng không gọi được method package-private của nó.
    3. `private` chỉ cấm code ngoài viết `order.lines`; getter đã trả ra chính object. `final` chỉ cấm gán lại biến `lines`, không cấm `add` vào list mà nó trỏ tới (lab J31: `count_after_caller_adds_through_getter=2`).
    4. View `unmodifiableList` thấy phần tử mới (lab J31: 3); bản chụp `List.copyOf` thì không (vẫn 2). Cả hai đều chặn người gọi `add`.
    5. Trạng thái không đổi sau constructor, nên không có ghi đồng thời để tranh chấp; và JLS §17.5 bảo đảm thread khác thấy đúng giá trị field `final` sau khi constructor kết thúc.
    6. Không có compact constructor: kích thước tăng, vì record giữ chính `ArrayList` người gọi truyền vào. Có `List.copyOf`: không đổi, vì record giữ bản chụp bất biến. (Suy luận từ lab J18, J31; lab chưa chạy đúng ví dụ này.)
    7. Field `final` gán trong constructor đổi được (`assigned_getter_returns=99`); field là hằng biên dịch đổi được về mặt field nhưng code dùng nó vẫn thấy giá trị cũ (`constant_getter_returns=10`); field của record thì không đổi được (`IllegalAccessException`).
    8. Không: vẫn `InaccessibleObjectException`. Quy tắc đóng gói mạnh xét lớp **khai báo** field (`java.util.ArrayList`, nằm trong module `java.base` không mở package `java.util`), không xét lớp con do ai viết. Muốn mở thì vẫn phải `--add-opens java.base/java.util=ALL-UNNAMED`; lab J31 (r18) đo đúng cờ đó mở được field trên Java 21, và không có cờ thì ném `InaccessibleObjectException`. (Suy luận từ JEP 403 và Javadoc `AccessibleObject.setAccessible`; lab chưa chạy biến thể lớp con.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (trả field, view hay bản chụp; field hằng hay gán trong constructor; lớp thường hay record) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r18`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J31
```

- `EncapLab` chạy trên JDK 21: getter, view, bản chụp, `Date`, reflection vào field `private`, `final` và record.
- `java11/JdkReflectLab.java` được biên dịch và chạy trên JDK 11, JDK 21, và JDK 21 với `--add-opens`.

Tự thử thêm (chưa chạy trong lab): ví dụ record `Team` ở câu 6, có và không có `List.copyOf` trong compact constructor.

!!! note "Java 11 khác gì"
    `List.copyOf` có từ Java 10, nên dùng được trên Java 11. `record` cần Java 16. Khác biệt lớn nhất đo được: trên Java 11, reflection vào nội bộ JDK vẫn chạy (chỉ in cảnh báo), trên Java 17+ thì bị chặn (lab J31). Code chạy tốt trên Java 11 có thể hỏng ở điểm này khi nâng lên 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Records](../modern/records.md): lớp bất biến viết gọn, và phần sao chép phòng thủ vẫn là việc của bạn.
- [Composition over Inheritance](composition.md): giữ object bên trong và chỉ mở đúng các thao tác cần.
- [Java modules](../modern/java_modules.md): đóng gói ở cấp package và module.
