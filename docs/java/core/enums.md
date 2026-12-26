---
title: "Enums Deep Dive"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.9, §14.11; Java Object Serialization Specification (SE 21) §1.12; JDK 21 API (Enum, EnumSet, EnumMap, MatchException); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2), javac --release 17; số đo lab J32; khung \"Java 11 khác gì\""
source_count: 8
---

# Enums Deep Dive

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Inheritance](../oop/inheritance.md) · Học tiếp: [Sealed classes](../modern/sealed_classes.md), [Collections internals](collections_internals.md).

**Bài này dành cho ai:** người dùng `enum Status { NEW, PAID }` hằng ngày, và muốn biết vì sao thêm một hằng vào giữa danh sách có thể làm sai dữ liệu đã lưu, hay vì sao một `switch` cũ ném exception sau khi nâng phiên bản thư viện.

**Học xong bạn làm được:**

1. Giải thích một enum được biên dịch thành gì, và vì sao mỗi hằng là một object duy nhất trong JVM.
2. Lưu enum xuống database và đọc lên an toàn khi danh sách hằng thay đổi.
3. Chọn `EnumSet`/`EnumMap` thay cho `HashSet`/`HashMap`, và dùng enum cho singleton, máy trạng thái, bảng tra cứu.

Đặc tả: [JLS SE 21 §8.9](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.9) (enum), [Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/serial-arch.html) (mục "Serialization of Enum Constants"), javadoc [`Enum`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Enum.html), [`EnumSet`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/EnumSet.html), [`EnumMap`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/EnumMap.html). Số đo lấy từ lab **J32** (`docs/java/labs/java/EnumLab.java` và thư mục `enum_evolution/`), lần chạy `t11-lab-2026-12-26-r19`.

<span id="what-enum-la-gi"></span>

## 1. Enum là một lớp có số object cố định

Trước Java 5, người ta viết `static final int NEW = 0, PAID = 1`. Hàm `ship(int status)` nhận cả số 42, và in ra log thì chỉ thấy số.

Enum thay bằng một **lớp** mà JVM chỉ tạo đúng các object bạn liệt kê:

```java
enum Status { NEW, PAID, SHIPPED, CANCELLED }
```

`Status` là một kiểu thật: `ship(Status s)` không nhận được giá trị nào ngoài bốn object đó (và `null`). Vì mỗi hằng là **một object duy nhất**, so sánh bằng `==` là đúng và nhanh.

<span id="how-compiler-bien-enum-thanh-gi"></span>

## 2. javac biến enum thành gì

**Lab J32** chạy `javap -p` trên lớp đã biên dịch:

```text
final class EnumLab$Status extends java.lang.Enum<EnumLab$Status> {
  public static final EnumLab$Status NEW;
  public static final EnumLab$Status PAID;
  public static final EnumLab$Status SHIPPED;
  public static final EnumLab$Status CANCELLED;
  private static final EnumLab$Status[] $VALUES;
  public static EnumLab$Status[] values();
  public static EnumLab$Status valueOf(java.lang.String);
  private EnumLab$Status();
  private static EnumLab$Status[] $values();
  static {};
}
```

Đọc từng dòng:

1. Một lớp `final`, kế thừa `java.lang.Enum`. Bạn không tự viết `extends Enum` được; chỉ javac làm.
2. Mỗi hằng là một field `public static final`. Khối `static {}` tạo bốn object khi lớp được khởi tạo lần đầu, mỗi object mang **tên** (`"PAID"`) và **số thứ tự** (`ordinal`, bắt đầu từ 0 theo thứ tự khai báo).
3. `$VALUES` giữ mảng tất cả hằng. `values()` trả về một **bản sao** của mảng này (§6).
4. Constructor là `private`. `javap` in nó không có tham số, nhưng thật ra nó nhận thêm tên và ordinal ở dạng ẩn: lab J32 tìm được nó bằng `getDeclaredConstructor(String.class, int.class)`.

Vì khối `static {}` chạy đúng một lần cho mỗi class loader ([Class loader](../jvm/classloader.md)), mỗi hằng là một object duy nhất trong phạm vi đó.

<span id="how-cac-method-ke-thua-tu-enum"></span>

## 3. Những gì kế thừa từ `Enum`

| Method | Làm gì | Lưu ý (lab J32) |
|---|---|---|
| `name()` | Tên đúng như khai báo | Ổn định khi thêm hằng mới; là thứ nên lưu xuống DB |
| `ordinal()` | Vị trí khai báo, từ 0 | `PAID.ordinal() = 1`; **đổi** khi chèn hằng ở trước (§5) |
| `compareTo` | So theo ordinal | `NEW.compareTo(PAID) = -1`; `final`, không override được |
| `equals`, `hashCode` | `equals` là `==`; `hashCode` là identity hash của object | `final`; `hashCode` không phải giá trị ổn định để lưu (§7) |
| `valueOf(String)` | Tìm hằng theo tên, **phân biệt hoa thường** | `valueOf("paid")` ném `IllegalArgumentException: No enum constant EnumLab.Status.paid` |
| `values()` | Mảng mọi hằng theo thứ tự khai báo | Mỗi lần gọi một mảng mới (`values_same_array=false`) |

<span id="valueof-nem-exception-voi-input-la"></span>

**Dễ nhầm:** đọc enum từ request hay file cấu hình bằng `Status.valueOf(input)` sẽ ném exception với mọi giá trị lạ, kể cả chỉ khác hoa thường. Hãy chuẩn hóa đầu vào và bắt lỗi ở ranh giới, hoặc tự viết một hàm tra cứu trả `Optional<Status>`.

<span id="how-enum-voi-field-constructor-method"></span>
<span id="how-constant-specific-body-moi-constant-la-anonymous-subclass"></span>
<span id="how-enum-implements-interface"></span>

## 4. Enum có field, method, và thân riêng cho từng hằng

Enum là lớp, nên có field, constructor và method:

```java
enum Currency {
    VND(0), USD(2);
    private final int decimals;
    Currency(int decimals) { this.decimals = decimals; }
    int decimals() { return decimals; }
}
```

Mỗi hằng còn có thể có **thân riêng** override method:

```java
enum Op {
    PLUS  { int apply(int a, int b) { return a + b; } },
    TIMES { int apply(int a, int b) { return a * b; } };
    abstract int apply(int a, int b);
}
```

Lab J32: `Op.PLUS.getClass()` là `EnumLab$Op$1`, một **lớp con vô danh** của `Op`; `getDeclaringClass()` mới trả về `EnumLab$Op`. Vì vậy khi cần "lớp của enum" (ví dụ để tạo `EnumSet`), dùng `getDeclaringClass()`, không dùng `getClass()`. Theo JLS SE 21 §8.9, enum có thân riêng không còn là `final` mà là **sealed** ngầm định, với các lớp vô danh đó là lớp con được phép.

Enum cài được interface, nên có thể đứng sau một hợp đồng: `enum Op implements IntBinaryOperator`.

<span id="trade-offs-pitfalls"></span>
<span id="khong-bao-gio-persist-ordinal"></span>

## 5. Khi danh sách hằng thay đổi

Đây là phần gây lỗi dữ liệu thật trong production. **Lab J32** mô phỏng: `App` được biên dịch với `Status` bản 1 (`NEW, PAID, SHIPPED`), rồi chạy với bản 2 (`NEW, PENDING, PAID, SHIPPED, REFUNDED`) mà không biên dịch lại `App`.

| Quan sát | Bản 1 | Bản 2, `App` biên dịch với `--release 21` | Bản 2, `App` biên dịch với `--release 17` |
|---|---|---|---|
| `switch` thường trên `PAID` | `paid` | `paid` | `paid` |
| `PAID.ordinal()` | 1 | **2** | 2 |
| Giá trị ordinal 1 đã lưu (từ bản 1) giờ đọc ra | `PAID` | **`PENDING`** | `PENDING` |
| Hằng mới `REFUNDED` vào `switch` thường | (không có) | nhánh `default` | nhánh `default` |
| Hằng mới vào `switch` biểu thức không có `default` | (không có) | **`MatchException`** | **`IncompatibleClassChangeError`** |

Ba bài học:

1. **Không bao giờ lưu ordinal.** Chèn một hằng vào giữa làm mọi dòng đã lưu với ordinal 1 đổi nghĩa thành `PENDING`, không có lỗi nào được báo. Với JPA, `@Enumerated` mặc định là `ORDINAL`; luôn ghi `@Enumerated(EnumType.STRING)`, hoặc lưu một mã riêng do bạn đặt và đổi bằng `AttributeConverter`.
2. **`switch` khớp theo tên lúc chạy, không theo ordinal lúc biên dịch.** Khi enum nằm ở file khác, javac sinh một lớp phụ (lab: `App$1.class`, chứa mảng `$SwitchMap$Status`) và điền mảng đó lúc chạy bằng ordinal **hiện tại** của từng hằng. Nhờ vậy sắp xếp lại hằng không làm `switch` sai. (Khi enum nằm trong cùng lớp ngoài cùng với `switch`, javac `switch` thẳng trên `ordinal()` vì hai thứ luôn được biên dịch cùng nhau; lab J32 thấy đúng như vậy trong `EnumLab`.)
3. **Hằng mới làm `switch` biểu thức "đầy đủ" ném lỗi lúc chạy.** javac chấp nhận `switch` biểu thức không `default` vì nó phủ đủ các hằng **lúc biên dịch**, và tự thêm một nhánh ẩn ném lỗi cho trường hợp còn lại: [`MatchException`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/MatchException.html) từ Java 21, `IncompatibleClassChangeError` trước đó. Lỗi chỉ hiện khi biên dịch lại thì javac báo thiếu nhánh.

!!! warning "Dễ nhầm"
    "Thêm hằng vào cuối enum thì an toàn." An toàn cho ordinal đã lưu (các ordinal cũ không đổi), nhưng **không** an toàn cho `switch` biểu thức đã biên dịch ở nơi khác: lab J32 ném `MatchException` với hằng `REFUNDED` thêm ở cuối. Enum của một thư viện dùng chung là một hợp đồng: thêm hằng cũng là thay đổi hợp đồng.

<span id="components-enumset-enummap-cuc-ky-hieu-qua"></span>
<span id="enumset-set-cua-enum-cai-at-bang-bit-vector"></span>
<span id="enummap-map-co-key-la-enum-cai-at-bang-mang"></span>

## 6. `EnumSet`, `EnumMap` và chi phí của `values()`

Vì mỗi hằng có một ordinal nhỏ và cố định, tập hợp và bảng theo enum có thể dùng **chỉ số** thay vì băm:

- **`EnumSet`** là một dãy bit: bit thứ *i* bật nghĩa là hằng có ordinal *i* nằm trong tập. Javadoc: "represented internally as bit vectors". Lab J32: với enum 4 hằng, lớp cài đặt là `RegularEnumSet` (một `long`); với enum 65 hằng là `JumboEnumSet` (mảng `long`). `contains`, `add`, hợp và giao là phép toán bit.
- **`EnumMap`** là một mảng giá trị đánh chỉ số theo ordinal. Javadoc: "represented internally as arrays", và duyệt theo thứ tự khai báo hằng. Lab J32 thấy `EnumMap` luôn duyệt `[NEW, PAID, SHIPPED, CANCELLED]`, còn thứ tự của `HashMap` với cùng key thay đổi giữa các lần chạy (§7).

Lab J32 cũng đo thời gian 20 triệu lần `get` trên `EnumMap` và `HashMap`, nhưng các vòng cho kết quả ngược chiều nhau (11–31 ms so với 21–44 ms), nên không rút ra được tỉ lệ tốc độ. Lý do đáng tin để chọn `EnumMap` là **thứ tự cố định**, không cần `hashCode`, và ít bộ nhớ hơn, không phải con số thời gian.

**`values()` tốn một mảng mỗi lần gọi.** Lab J32 đo bộ nhớ cấp phát:

```text
values_alloc|round=0|escaping_bytes_per_call=32|local_bytes_per_call_x1000=11076
values_alloc|round=2|escaping_bytes_per_call=32|local_bytes_per_call_x1000=0
```

Khi mảng kết quả được lưu ra ngoài, mỗi lần gọi cấp 32 byte (mảng 4 tham chiếu). Khi chỉ dùng tại chỗ (`values().length`), JIT xóa được việc cấp phát nhờ escape analysis sau khi chạy nóng (vòng 2: 0 byte). Trong vòng lặp nóng gọi `values()` để tra theo ordinal, hãy lưu mảng một lần vào một field `static final` riêng.

<span id="how-singleton-bang-enum-effective-java-item-3"></span>

## 7. Singleton, serialization và `hashCode`

**Singleton bằng enum** (`enum Registry { INSTANCE; ... }`) chặn được hai cách tạo object thứ hai mà singleton bằng lớp thường không chặn. Lab J32:

```text
serial|enum_same_instance=true|class_singleton_same_instance=false|readResolve_singleton_same_instance=true
reflect|new_enum_constant=IllegalArgumentException:Cannot reflectively create enum objects
```

- **Serialization:** dạng tuần tự hóa của một hằng enum **chỉ là tên**; khi đọc lại, `ObjectInputStream` gọi `Enum.valueOf` để lấy chính object đã có (đặc tả serialization, mục "Serialization of Enum Constants"). Singleton bằng lớp thường đọc lại thành object **mới**, trừ khi bạn viết `readResolve`.
- **Reflection:** `Constructor.newInstance` từ chối tạo object enum.

**`hashCode` của enum là identity hash**, không dựa vào tên. Lab J32 chạy cùng chương trình ba lần:

```text
hash|before=0|NEW=705927765|...|hashmap_order=[CANCELLED, PAID, SHIPPED, NEW]
hash|before=0|NEW=705927765|...|hashmap_order=[CANCELLED, PAID, SHIPPED, NEW]
hash|before=1000|NEW=486898233|...|hashmap_order=[SHIPPED, CANCELLED, PAID, NEW]
```

Hai lần chạy giống hệt nhau cho **cùng** giá trị: ở chế độ mặc định (`-XX:hashCode=5`), identity hash của HotSpot được sinh bằng "Marsaglia's xor-shift scheme with thread-specific state" ([`synchronizer.cpp`, JDK 21.0.13](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/hotspot/share/runtime/synchronizer.cpp)), tức một bộ sinh số giả ngẫu nhiên theo từng thread, nên cùng một chuỗi yêu cầu cho cùng kết quả. Chỉ cần chương trình xin identity hash cho 1.000 object khác trước đó, giá trị đổi và **thứ tự duyệt `HashMap` cũng đổi**. Vì vậy đừng lưu `hashCode` của enum, đừng dựa vào thứ tự của `HashMap<Enum, ...>`, và dùng `EnumMap` khi cần thứ tự ổn định.

<span id="compare-enum-vs-intstring-constants-kieu-cu"></span>
<span id="trade-offs-tong-quat"></span>

## 8. Enum, hằng `int`/`String`, hay sealed type

| Cần | Chọn | Vì sao |
|---|---|---|
| Tập giá trị cố định, mỗi giá trị không mang dữ liệu riêng theo từng object | `enum` | Kiểu an toàn, `switch` đầy đủ, `EnumSet`/`EnumMap` |
| Mỗi loại mang dữ liệu **khác nhau** (`Card` có số thẻ, `Bank` có tên ngân hàng) | sealed interface + record | Mỗi loại có field riêng ([Sealed classes](../modern/sealed_classes.md)) |
| Giá trị do bên ngoài quản lý, thay đổi không cần phát hành code (danh mục sản phẩm) | Bảng trong DB | Enum đòi biên dịch lại khi thêm giá trị |
| Cờ bit gộp nhiều lựa chọn | `EnumSet` | Gọn như `int` cờ bit, nhưng an toàn kiểu |

Hằng `int`/`String` chỉ còn hợp lý ở ranh giới với hệ thống khác (mã trạng thái HTTP, mã lỗi của đối tác), và nên được đổi sang enum ngay khi vào hệ thống.

<span id="real-world-usage"></span>
<span id="state-machine-voi-enum"></span>
<span id="strategylookup-table"></span>

## 9. Ba mẫu dùng thực tế

**Máy trạng thái:** mỗi trạng thái biết các trạng thái kế tiếp hợp lệ.

```java
enum OrderState {
    NEW, PAID, SHIPPED, CANCELLED;
    private static final Map<OrderState, Set<OrderState>> NEXT = new EnumMap<>(Map.of(
            NEW, EnumSet.of(PAID, CANCELLED), PAID, EnumSet.of(SHIPPED, CANCELLED),
            SHIPPED, EnumSet.noneOf(OrderState.class), CANCELLED, EnumSet.noneOf(OrderState.class)));
    boolean canMoveTo(OrderState next) { return NEXT.get(this).contains(next); }
}
```

Bảng chuyển trạng thái nằm một chỗ; `EnumMap` và `EnumSet` vừa nhanh vừa giữ thứ tự khai báo.

**Bảng tra cứu theo mã bên ngoài:** khi đối tác gửi mã `"01"`, `"02"`, lưu mã đó trong một field của hằng và dựng một `Map<String, PaymentMethod>` tĩnh một lần, thay vì dựa vào `name()` hay `ordinal()`.

**Strategy:** thân riêng cho từng hằng (§4) hoặc một field kiểu lambda (`PLUS((a, b) -> a + b)`), khi tập chiến lược cố định và nhỏ.

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Mỗi hằng là một object duy nhất, tạo trong `static {}` | JLS §8.9 | `==` đúng; singleton an toàn | Thêm giá trị phải biên dịch và phát hành lại |
| Serialization chỉ ghi tên | Đặc tả serialization | Đọc lại ra đúng object; đổi field không phá dữ liệu đã ghi | Đổi tên hằng làm dữ liệu cũ không đọc được |
| `switch` qua `$SwitchMap` điền lúc chạy | javac (lab J32) | Sắp xếp lại hằng không làm `switch` sai | Một lớp phụ và một lần tra mảng |
| `switch` biểu thức đầy đủ có nhánh ẩn ném lỗi | JLS §15.28, JEP 441 | Không cần `default`; javac nhắc khi biên dịch lại | Code chưa biên dịch lại ném `MatchException` (lab J32) |
| `hashCode` là identity hash | `Enum.hashCode` (`final`) | Nhanh, không cần tính | Không ổn định giữa các lần chạy khi chương trình khác đi |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Dữ liệu cũ hiển thị sai trạng thái sau khi phát hành bản mới | Lưu ordinal và có hằng mới chèn vào giữa | Lab J32; kiểm `@Enumerated`, đổi sang `STRING` và chuyển dữ liệu |
| `MatchException` (hoặc `IncompatibleClassChangeError`) ở một `switch` không đổi code | Enum có hằng mới, code chứa `switch` chưa biên dịch lại | Lab J32; biên dịch lại, javac chỉ chỗ thiếu nhánh |
| `IllegalArgumentException: No enum constant ...` | `valueOf` với giá trị lạ hoặc khác hoa thường | Chuẩn hóa đầu vào; bắt lỗi ở ranh giới |
| `EnumSet.noneOf(x.getClass())` lỗi với một số hằng | Hằng có thân riêng, `getClass()` trả lớp vô danh | Lab J32; dùng `getDeclaringClass()` |
| Thứ tự duyệt map theo enum khác nhau giữa các môi trường | `HashMap` dùng identity hash của enum | Lab J32; dùng `EnumMap` |

## 12. Tự giải thích theo Feynman

1. Vì sao so sánh hai hằng enum bằng `==` là đúng, còn với `String` thì không nên?
2. Đọc lại output `javap` ở §2 và kể bốn thứ javac đã thêm vào mà bạn không viết.
3. Lab J32: sau khi chèn `PENDING` trước `PAID`, vì sao `switch` trên `PAID` vẫn ra `paid` nhưng giá trị ordinal 1 đã lưu đọc ra `PENDING`?
4. Vì sao `EnumSet` nhanh hơn `HashSet` cho enum, xét theo cách lưu trữ?
5. Hai cách tạo object thứ hai của một singleton lớp thường mà singleton enum chặn được là gì?
6. **Dự đoán (chưa chạy trong lab):** đổi tên hằng `PAID` thành `PAID_FULL` trong bản 2 của lab, rồi đọc lại một hằng đã serialize từ bản 1 (chứa tên `"PAID"`). Chuyện gì xảy ra? Còn với cột DB lưu `@Enumerated(STRING)`?
7. **Phát biểu sai:** "`hashCode` của một hằng enum thay đổi mỗi lần khởi động JVM". Sửa lại bằng kết quả của lab J32.
8. **Đổi một dữ kiện:** trong lab J32, hằng mới được thêm vào **cuối** enum thay vì giữa. Hàng nào trong bảng ở §5 thay đổi, hàng nào không?

**Sai câu nào thì đọc lại:** câu 1 → §1, §2 · câu 2 → §2 · câu 3 → §5 · câu 4 → §6 · câu 5 → §7 · câu 6 → §7, §5 · câu 7 → §7 · câu 8 → §5.

??? note "Đáp án"
    1. Mỗi hằng chỉ có một object trong JVM (tạo một lần trong khối `static {}`), nên `==` so đúng danh tính và `equals` của `Enum` cũng chính là `==`. Hai `String` cùng nội dung có thể là hai object khác nhau.
    2. Lớp `final` kế thừa `Enum`; mỗi hằng là field `public static final`; mảng `$VALUES` cùng `values()` và `valueOf(String)`; constructor `private` có hai tham số ẩn (tên, ordinal) và khối `static {}` tạo các object.
    3. `switch` tra mảng `$SwitchMap$Status` được điền lúc chạy bằng ordinal hiện tại của từng hằng, nên vẫn khớp `PAID` dù ordinal của nó thành 2. Giá trị đã lưu là con số 1, và `values()[1]` giờ là `PENDING` (lab J32).
    4. `EnumSet` là một dãy bit đánh chỉ số theo ordinal: `contains` là một phép AND bit, không tính `hashCode`, không có bucket, và với tối đa 64 hằng chỉ là một `long` (lab J32: `RegularEnumSet`).
    5. Serialization (đọc lại thành object mới, trừ khi có `readResolve`) và reflection gọi constructor `private` (lab J32: enum ném `Cannot reflectively create enum objects`).
    6. Đọc lại thất bại: `ObjectInputStream` gọi `Enum.valueOf` với tên `"PAID"`, không có hằng nào tên đó, nên ném lỗi (thường được bọc thành `InvalidObjectException`). Cột DB lưu `STRING` cũng không ánh xạ được giá trị `"PAID"`. Đổi tên hằng là thay đổi phá dữ liệu, giống chèn hằng với ordinal. (Suy luận từ đặc tả serialization; lab chưa chạy ca đổi tên.)
    7. Lab J32 cho thấy hai lần chạy giống hệt nhau ra **cùng** giá trị (`NEW=705927765`). Giá trị chỉ đổi khi chương trình xin identity hash cho các object khác trước (1.000 object: `NEW=486898233`). Đúng ra phải nói: identity hash không được bảo đảm ổn định, và đổi khi chương trình (hoặc thư viện) chạy khác đi.
    8. Ordinal của hằng cũ không đổi, nên hàng "`PAID.ordinal()`" vẫn là 1 và "ordinal 1 đã lưu" vẫn đọc ra `PAID`. Hàng `switch` thường (vào `default`) và `switch` biểu thức (ném `MatchException`) vẫn như cũ, vì đó là do hằng mới, không do vị trí (lab J32 đã đo hằng `REFUNDED` ở cuối).

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (chèn giữa hay thêm cuối, lưu tên hay ordinal, `switch` thường hay biểu thức) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r19`; lần `r18` có một kiểm tra viết sai về vị trí `$SwitchMap`, được giữ lại làm bằng chứng):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J32
```

- `EnumLab` in các dòng ở §2–§7; chế độ `hash N` được chạy ba lần.
- `enum_evolution/` biên dịch `App` với `Status` bản 1, rồi chạy với bản 2, cả với `--release 21` lẫn `--release 17`.

Tự thử thêm (chưa chạy trong lab): đổi tên hằng như câu 6 và đọc lại một hằng đã serialize.

!!! note "Java 11 khác gì"
    Enum, `EnumSet`, `EnumMap` và cách serialization giống nhau trên Java 11. Khác ở `switch`: `switch` biểu thức (`case X ->`, trả giá trị) có từ Java 14 ([JEP 361](https://openjdk.org/jeps/361)), nên Java 11 chỉ có `switch` lệnh, và hằng mới luôn rơi vào `default` hoặc không vào nhánh nào. Với code biên dịch cho Java 14–20, hằng mới trong `switch` biểu thức ném `IncompatibleClassChangeError`; từ Java 21 là `MatchException` (lab J32, `--release 17` so với 21).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [Sealed classes](../modern/sealed_classes.md): khi mỗi loại mang dữ liệu khác nhau.
- [Collections internals](collections_internals.md): bucket và băm của `HashMap`, để so với `EnumMap`.
- [Nested classes](nested_classes.md): lớp vô danh, như thân riêng của từng hằng.
- [Serialization](serialization.md): vì sao enum là ngoại lệ an toàn trong serialization.
