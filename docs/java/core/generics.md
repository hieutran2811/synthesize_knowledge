---
title: "Generics (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §4.5–4.8, §4.12.2, §9.6.4.7; javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J15, J19; khung \"Java 11 khác gì\""
source_count: 11
---

# Generics (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Collections internals](collections_internals.md) · Học tiếp: [Lambda](lambda.md), [Stream API](streams.md).

**Bài này dành cho ai:** người đã viết `List<String>` hằng ngày nhưng chưa chắc vì sao `List<Object>` không nhận được `List<String>`, vì sao không viết được `new T()`, và vì sao một lỗi `ClassCastException` lại nổ ở chỗ chẳng liên quan.

**Học xong bạn làm được:**

1. Viết class và method generic có ràng buộc, và chọn đúng `? extends` hay `? super` cho tham số.
2. Giải thích type erasure làm gì với code của bạn lúc biên dịch và lúc chạy.
3. Nhận ra heap pollution, và biết vì sao lỗi của nó xuất hiện xa nơi gây ra.

Đặc tả: [JLS SE 21 chương 4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.6). Số đo lấy từ lab **J15** (`docs/java/labs/java/GenericsLab.java`) và **J19** (các file trong `docs/java/labs/compile_fail/`, biên dịch bằng javac 21), lần chạy `t11-lab-2026-12-25-r9`.

<span id="what-generics-la-gi"></span>

## 1. Generics giải quyết vấn đề gì

Trước Java 5, một `List` chứa `Object`. Muốn lấy ra một `String` thì phải ép kiểu, và ép sai chỉ lộ ra lúc chạy:

```java
List names = new ArrayList();          // trước Java 5
names.add("An");
names.add(42);                         // không ai ngăn
String first = (String) names.get(1);  // ClassCastException lúc chạy
```

Generics chuyển kiểm tra đó sang **lúc biên dịch**. `List<String>` nói với trình biên dịch "chỉ chứa String", nên `names.add(42)` là lỗi biên dịch và `names.get(0)` trả về `String`, không cần ép kiểu.

Ý cần nhớ ngay từ đầu: kiểm tra này là **của trình biên dịch**. Lúc chạy, JVM gần như không biết tham số kiểu là gì (§5). Mọi thứ trong bài xoay quanh hệ quả của điều đó.

<span id="how-type-parameters"></span>
<span id="naming-convention"></span>
<span id="generic-class"></span>
<span id="generic-interface"></span>
<span id="generic-method"></span>

## 2. Khai báo class, interface và method generic

```java
public class Box<T> {                       // T: tham số kiểu của class
    private T value;
    public void set(T v) { value = v; }
    public T get() { return value; }
}

public interface Repository<T, ID> {        // nhiều tham số kiểu
    Optional<T> findById(ID id);
}

public static <T> T firstOrDefault(List<T> list, T fallback) {   // method generic: <T> đứng trước kiểu trả về
    return list.isEmpty() ? fallback : list.get(0);
}
```

Quy ước đặt tên: `T` (type), `E` (element), `K`, `V` (key, value), `R` (result). Đây là quy ước, không phải luật.

Phần lớn thời gian bạn không phải ghi tham số kiểu khi gọi: trình biên dịch **suy ra** từ đối số và từ chỗ gán. `new ArrayList<>()` (dấu "kim cương") lấy kiểu từ vế trái; `firstOrDefault(names, "?")` suy ra `T = String`.

<span id="how-bounded-type-parameters"></span>
<span id="upper-bound-t-extends-sometype"></span>
<span id="multiple-bounds-thu-tu-quan-trong"></span>

## 3. Ràng buộc: khi cần gọi method của T

Với `<T>` trơn, trong thân method bạn chỉ gọi được method của `Object`. Muốn so sánh hai giá trị thì phải nói T so sánh được:

```java
public static <T extends Comparable<? super T>> T max(List<T> list) {
    T best = list.get(0);
    for (T x : list) if (x.compareTo(best) > 0) best = x;
    return best;
}
```

- `T extends Comparable<...>`: T phải cài `Comparable`, nên gọi được `compareTo`. Từ khóa luôn là `extends`, kể cả khi ràng buộc là interface.
- `? super T` ở trong cho phép T so sánh được nhờ một kiểu cha. Ví dụ `LocalDate` cài `Comparable<ChronoLocalDate>`, không phải `Comparable<LocalDate>`: nếu viết `<T extends Comparable<T>>` thì `max(List<LocalDate>)` không biên dịch được (lab J19, `StrictComparable.java`: "method strict ... cannot be applied to given types"), còn `Comparable<? super T>` thì được.
- Nhiều ràng buộc: `<T extends Number & Comparable<T>>`. Nếu có một class trong danh sách thì nó phải đứng **đầu**, các interface theo sau ([JLS §4.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.4)).

<span id="how-wildcards"></span>
<span id="1-unbounded-wildcard"></span>
<span id="2-upper-bounded-wildcard-extends-t-producer"></span>
<span id="3-lower-bounded-wildcard-super-t-consumer"></span>
<span id="pecs-producer-extends-consumer-super"></span>

## 4. Bất biến, wildcard và quy tắc PECS

### 4.1 `List<String>` không phải `List<Object>`

`String` là `Object`, nhưng `List<String>` **không** là `List<Object>`. Lab J19, javac 21 từ chối:

```text
Invariance.java:5: error: incompatible types: ArrayList<String> cannot be converted to List<Object>
```

Lý do: nếu cho phép, đoạn sau sẽ biên dịch được và phá kiểu.

```java
List<String> names = new ArrayList<>();
List<Object> objs = names;   // giả sử được phép
objs.add(42);                // hợp lệ với List<Object>
String s = names.get(0);     // nhưng names giờ chứa một Integer
```

Tính chất này gọi là **bất biến** (invariant). Mảng thì ngược lại, **hiệp biến** (covariant): `Object[] a = new String[1]` biên dịch được, và cái giá là kiểm tra lúc chạy. Lab J15: `a[0] = 1` ném `ArrayStoreException: java.lang.Integer`. Generics chọn bắt lỗi lúc biên dịch; mảng chọn bắt lúc chạy.

### 4.2 Wildcard: nới lỏng có kiểm soát

| Viết | Đọc ra được | Ghi vào được | Dùng khi |
|---|---|---|---|
| `List<?>` | `Object` | chỉ `null` | Chỉ cần đọc như Object, hoặc gọi `size()`, `clear()` |
| `List<? extends Number>` | `Number` | chỉ `null` | Danh sách là **nguồn** cung cấp giá trị |
| `List<? super Integer>` | `Object` | `Integer` | Danh sách là **đích** nhận giá trị |

Vì sao không thêm được vào `List<? extends Number>`: biến đó có thể đang trỏ tới một `List<Double>`; trình biên dịch không biết, nên không cho thêm `Integer`.

**PECS** (Producer Extends, Consumer Super): tham số chỉ cung cấp giá trị thì dùng `extends`, chỉ nhận giá trị thì dùng `super`. Chữ ký trong JDK theo đúng quy tắc này:

```java
// java.util.Collections
public static <T> void copy(List<? super T> dest, List<? extends T> src)
```

`src` cung cấp T (extends), `dest` nhận T (super), nên copy được một `List<Integer>` vào một `List<Number>`.

**Dễ nhầm:** wildcard dành cho **tham số** của method. Đặt wildcard ở **kiểu trả về** (`List<? extends Number> load()`) đẩy sự khó chịu sang mọi người gọi, vì họ không thêm được gì vào kết quả.

<span id="how-type-erasure"></span>
<span id="he-qua-cua-type-erasure"></span>

## 5. Type erasure: điều gì còn lại lúc chạy

Trình biên dịch kiểm tra kiểu xong rồi **xóa** tham số kiểu ([JLS §4.6](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.6)): `List<String>` thành `List`, `T` thành ràng buộc của nó (`Object` nếu không có). Để bù lại, nó làm hai việc:

1. **Chèn lệnh ép kiểu** ở chỗ dùng: `String s = list.get(0)` thực chất là `String s = (String) list.get(0)`.
2. **Sinh bridge method** khi một class cài interface generic. `Money implements Comparable<Money>` có `compareTo(Money)`; nhưng sau khi xóa, interface đòi `compareTo(Object)`. Trình biên dịch sinh thêm `compareTo(Object)` gọi sang `compareTo(Money)`.

**Lab J15** quan sát cả hai, cùng điều còn giữ lại:

```text
erasure|same_class=true|class=java.util.ArrayList                 ← List<String> và List<Integer> cùng một class
bridge|param=Money|bridge=false|synthetic=false                    ← method bạn viết
bridge|param=Object|bridge=true|synthetic=true                     ← bridge do javac sinh
signature|field_generic_type=java.util.List<java.lang.String>      ← khai báo field vẫn giữ chữ ký generic
```

Dòng cuối quan trọng: erasure xóa tham số kiểu khỏi **object lúc chạy**, nhưng **khai báo** (field, tham số method, lớp cha) vẫn giữ chữ ký generic trong file `.class`. Đó là cách Jackson, Spring hay Hibernate đọc được `List<Order>` của một field qua reflection. Thủ thuật `new TypeReference<List<Order>>() {}` của Jackson dựa vào đúng điều này: lớp con vô danh ghi lại kiểu cha đầy đủ.

### 5.1 Những gì erasure không cho làm

| Không viết được | Vì sao | Cách thay |
|---|---|---|
| `new T()` | Lúc chạy không biết T là gì | Nhận `Supplier<T>` hoặc `Class<T>` |
| `new T[10]`, `new List<String>[10]` | Mảng cần biết kiểu phần tử lúc chạy | `List<T>`, hoặc `(T[]) new Object[n]` trong code nội bộ có kiểm soát |
| `o instanceof List<String>` với `o` kiểu `Object` | Không còn `String` để kiểm (từ Java 16 vẫn được nếu kiểu tĩnh đã là `Collection<String>`, §7) | `o instanceof List<?>` |
| Hai overload `f(List<String>)` và `f(List<Integer>)` | Cùng chữ ký sau khi xóa | Đặt tên khác nhau |
| Field `static T` | Mọi `Box<...>` dùng chung một class | Tham số kiểu ở method static |
| `List<int>` | Tham số kiểu phải là kiểu tham chiếu | `List<Integer>` (boxing, xem [Runtime Data Areas §5.2](../jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte)) hoặc `int[]` |

(Danh sách đầy đủ: [Restrictions on Generics, Java Tutorial](https://docs.oracle.com/javase/tutorial/java/generics/restrictions.html).)

<span id="how-heap-pollution-safevarargs"></span>

## 6. Heap pollution: lỗi nổ xa nơi gây ra

**Heap pollution** là khi một biến kiểu tham số hóa trỏ tới object không thuộc kiểu đó ([JLS §4.12.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.12.2)). Cách thường gặp nhất là đi qua **raw type** (kiểu không có tham số).

**Lab J15:**

```java
List<String> s = new ArrayList<>();
List raw = s;
raw.add(42);                 // dòng 22: chỉ có cảnh báo unchecked, chạy bình thường
Object o = s.get(0);         // dòng 24: không có lệnh ép kiểu nào, chạy bình thường
String x = s.get(0);         // dòng 27: lệnh ép kiểu do javac chèn vào thất bại
```

```text
pollution|size_after_raw_add=1
pollution|read_as_object_ok=true|value=42
pollution|cce_at_read=true|at=main:27|msg=class java.lang.Integer cannot be cast to class java.lang.String (...)
```

`ClassCastException` nổ ở **dòng 27**, nơi đọc, không phải dòng 22, nơi gây ra. Trong code thật, hai dòng đó có thể cách nhau vài lớp, vài giờ chạy, hoặc hai service (một list được nạp từ cache, deserialize sai kiểu). Stack trace chỉ vào nạn nhân, không chỉ vào thủ phạm.

Vì vậy cảnh báo `unchecked` của javac đáng được coi là lỗi: mỗi cảnh báo là một chỗ trình biên dịch nói "từ đây tôi không bảo đảm kiểu nữa".

**Varargs generic.** `static <T> List<T> listOf(T... xs)` tạo một mảng `T[]` lúc gọi, tức một mảng generic, chính thứ §5.1 cấm tạo trực tiếp; javac cảnh báo "possible heap pollution". Nếu method chỉ đọc mảng và không để nó lộ ra ngoài, đánh dấu `@SafeVarargs` để tắt cảnh báo; annotation này chỉ đặt được trên constructor và method `static`, `final` hoặc `private` (từ Java 9), tức những method không bị ghi đè ([JLS §9.6.4.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.6.4.7)); `List.of(E...)` của JDK làm vậy.

**Dễ nhầm:** `@SuppressWarnings("unchecked")` không làm code an toàn hơn, chỉ làm bạn không thấy chỗ mất bảo đảm. Dùng nó trên phạm vi nhỏ nhất (một biến, một method) kèm lời giải thích vì sao ép kiểu đó đúng.

<span id="how-reifiable-vs-non-reifiable-types"></span>
<span id="components-generics-voi-collections"></span>
<span id="type-safe-heterogeneous-container"></span>

## 7. Kiểu reifiable và mẫu "container an toàn kiểu"

Kiểu **reifiable** là kiểu còn đầy đủ thông tin lúc chạy: kiểu nguyên thủy, class không generic, raw type, `List<?>`, mảng của các kiểu đó ([JLS §4.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.7)). `List<String>` không reifiable. Mảng chỉ tạo được với kiểu phần tử reifiable: `new T[n]` và `new List<String>[n]` đều lỗi biên dịch.

Với `instanceof`, quy tắc đã đổi. Java 11 chỉ chấp nhận kiểu reifiable. Từ Java 16 ([JEP 394](https://openjdk.org/jeps/394), [JLS §15.20.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.20.2)), `instanceof` chấp nhận kiểu có tham số **nếu phép ép từ kiểu tĩnh của toán hạng là an toàn** (không unchecked). `c instanceof List<String>` với `c` kiểu `Collection<String>` biên dịch được, vì nếu `c` là một `List` thì nó chỉ có thể là `List<String>`. `o instanceof List<String>` với `o` kiểu `Object` vẫn lỗi: "Object cannot be safely cast to List<String>". (Tác giả kiểm cả hai bằng `javac` của Temurin 21.0.13 và với `--release 11` khi sửa bài; chưa đưa vào lab J19.)

Khi thật sự cần biết kiểu lúc chạy, truyền nó vào dưới dạng `Class<T>` (gọi là *type token*):

```java
public final class Settings {
    private final Map<Class<?>, Object> values = new HashMap<>();
    public <T> void put(Class<T> type, T value) { values.put(type, type.cast(value)); }
    public <T> T get(Class<T> type) { return type.cast(values.get(type)); }   // ép kiểu có kiểm tra
}
settings.put(Integer.class, 30);
int timeout = settings.get(Integer.class);
```

`type.cast` kiểm tra thật lúc chạy, nên sai kiểu nổ ngay tại `put`, không đợi tới lúc đọc như §6.

<span id="when-khi-nao-dung-gi"></span>
<span id="compare-generics-vs-raw-type-vs-object"></span>
<span id="trade-offs"></span>
<span id="real-world-usage-production"></span>
<span id="1-generic-repository"></span>
<span id="2-result-type-monadic-pattern"></span>
<span id="3-builder-voi-generics-va-self-referential-type"></span>

## 8. Vì sao Java chọn erasure, và cái giá

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Xóa tham số kiểu thay vì giữ lại lúc chạy | Đặc tả coi raw type là "nhượng bộ để tương thích với code cũ" ([JLS §4.8](https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.8)) | Code Java 5 dùng chung thư viện và class file với code cũ; theo suy luận của bài (đặc tả không nói về bộ nhớ), object không phải mang thông tin kiểu | Không `new T()`, không `instanceof List<String>` trên một `Object`, có heap pollution |
| Generics bất biến, mảng hiệp biến | Hệ quả của §4.1 | Lỗi kiểu của generics bắt được lúc biên dịch | Phải học wildcard |
| Chỉ kiểu tham chiếu làm tham số kiểu | Hệ quả của erasure (T thành Object) | Một bản code cho mọi kiểu | `List<Integer>` phải boxing: tốn bộ nhớ và cấp phát ([Stream API §5](streams.md#5-cai-gia-cua-boxing-va-primitive-stream)) |

Cột "Nguồn" tách điều đặc tả nói ra với điều suy ra từ cơ chế: hai dòng dưới là suy luận của bài này từ cách erasure hoạt động.

Ba mẫu hay gặp trong code thật, đều dựa trên những gì ở trên: repository generic (`Repository<T, ID>` ở §2); kiểu kết quả `Result<T, E>` thay cho exception ở luồng nghiệp vụ; builder có kiểu tự tham chiếu (`abstract class Builder<B extends Builder<B>>`) để method của lớp cha trả về đúng kiểu builder con.

## 9. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `ClassCastException` ở một dòng chỉ đọc từ collection | Heap pollution qua raw type hoặc ép kiểu unchecked ở chỗ khác | Tìm cảnh báo `unchecked` (`javac -Xlint:unchecked`), chỗ dùng raw type, chỗ deserialize vào `List` không kiểu |
| "incompatible types: List<String> cannot be converted to List<Object>" | Bất biến | Đổi tham số method sang `List<?>` hoặc `List<? extends Object>` |
| Không thêm được phần tử vào `List<? extends X>` | Wildcard producer chỉ cho đọc | Đổi sang `? super X` nếu method cần ghi |
| "name clash: ... have the same erasure" | Hai method khác nhau chỉ ở tham số kiểu | Đổi tên method |
| Jackson đọc `List<Order>` thành `List<LinkedHashMap>` | Truyền `List.class`: tham số kiểu đã bị xóa | Dùng `TypeReference<List<Order>>` hoặc kiểu field có chữ ký generic |

## 10. Tự giải thích theo Feynman

Trả lời bằng lời của bạn trước khi mở đáp án.

1. Vì sao `List<Integer>` không gán được cho `List<Number>`, trong khi `Integer[]` gán được cho `Number[]`?
2. Trong lab J15, vì sao `Object o = s.get(0)` chạy được mà `String x = s.get(0)` thì không, dù cùng lấy một phần tử?
3. Bạn viết `static double sum(List<Number> xs)`. Đồng nghiệp gọi với `List<Integer>` và không biên dịch được. Sửa chữ ký thế nào, và vì sao?
4. Sau erasure, làm sao Jackson biết một field `List<Order> orders` chứa `Order`?
5. Một phát biểu sai: "dùng `@SuppressWarnings("unchecked")` là xong, vì code vẫn chạy". Sai ở đâu?
6. **Dự đoán:** trong code của lab J15 (list đã bị nhét `42`), thay dòng 27 bằng hai dòng `CharSequence a = s.get(0);` và `Comparable<?> b = s.get(0);`. Dòng nào ném `ClassCastException`? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** biên dịch `boolean f(Collection<String> c) { return c instanceof List<String>; }` với `--release 11` thay vì Java 21. Kết quả ra sao, và vì sao?

**Sai câu nào thì đọc lại:** câu 1 → §4.1 · câu 2 → §6 · câu 3 → §4.2 · câu 4 → §5 · câu 5 → §6 · câu 6 → §5, §6 · câu 7 → §7.

??? note "Đáp án"
    1. Generics bất biến để lỗi kiểu bị bắt lúc biên dịch: nếu `List<Integer>` là `List<Number>` thì có thể thêm một `Double` vào list số nguyên. Mảng hiệp biến và trả giá bằng kiểm tra lúc chạy: lab J15 thấy `ArrayStoreException` khi ghi `Integer` vào một `String[]` nhìn qua biến `Object[]`.
    2. Gán vào `Object` không cần ép kiểu, nên không có kiểm tra nào. Gán vào `String` thì javac chèn lệnh ép kiểu `(String)`, và lệnh đó gặp một `Integer`. Lỗi nằm ở chỗ đọc (dòng 27), không ở chỗ `raw.add(42)` (dòng 22).
    3. `sum(List<? extends Number> xs)`: method chỉ đọc (list là nguồn), nên dùng `extends` theo PECS. Bên trong vẫn gọi được `x.doubleValue()` vì mọi phần tử là `Number`.
    4. Erasure xóa tham số kiểu khỏi object, nhưng khai báo field vẫn giữ chữ ký generic trong class file: lab J15 đọc được `java.util.List<java.lang.String>` từ `getGenericType()`. Jackson đọc chữ ký đó qua reflection.
    5. Code "vẫn chạy" cho tới khi một giá trị sai kiểu bị đọc ở chỗ khác, như lab J15: lỗi nổ xa nơi gây ra và stack trace chỉ sai chỗ. Cảnh báo unchecked là nơi bảo đảm kiểu chấm dứt; tắt nó mà không chứng minh ép kiểu đúng là giấu lỗi.
    6. Chỉ dòng `CharSequence` ném lỗi. `javac` chèn lệnh ép sang kiểu **đích** của phép gán, không phải sang `String`: `javap` cho thấy `checkcast CharSequence` và `checkcast Comparable`. `Integer` không phải `CharSequence` nên dòng đầu nổ; nhưng `Integer` là `Comparable`, nên dòng thứ hai chạy bình thường và giá trị sai kiểu đi tiếp, có thể nổ ở một nơi còn xa hơn. (Tác giả chạy thử trên Temurin 21.0.13 khi sửa bài; chưa có trong lab J15.)
    7. Lỗi biên dịch: "reifiable types in instanceof are not supported in -source 11". Java 11 chỉ chấp nhận kiểu reifiable trong `instanceof`; quy tắc "ép an toàn thì được" có từ Java 16 (§7). Khi hạ phiên bản, các `instanceof` kiểu này phải viết lại thành `c instanceof List<?>`.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (phiên bản Java, kiểu đích của phép gán, kiểu tĩnh của biến) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J15,J19
```

- **J15** in ra erasure, heap pollution, bridge method, `ArrayStoreException` và chữ ký generic của field.
- **J19** biên dịch từng file trong `docs/java/labs/compile_fail/`; `Invariance.java` phải bị từ chối với thông báo ở §4.1, `StrictComparable.java` với thông báo ở §3.

Tự thử thêm (chưa chạy trong lab): biên dịch `GenericsLab.java` với `javac -Xlint:unchecked` và đếm số cảnh báo; xóa dòng `@SuppressWarnings` để thấy javac chỉ đúng dòng `raw.add(42)`.

!!! note "Java 11 khác gì"
    Một thay đổi về generics: từ Java 16, `instanceof` chấp nhận kiểu có tham số khi phép ép từ kiểu tĩnh là an toàn (ví dụ `Collection<String>` sang `List<String>`, §7); Java 11 chỉ chấp nhận kiểu reifiable. Phần còn lại của generics không đổi. Vài cú pháp dùng trong bài đến muộn hơn Java 5 nhưng đều có trên 11: kim cương với lớp vô danh (Java 9), `var` (Java 10, [JEP 286](https://openjdk.org/jeps/286)), `List.of` (Java 9).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [Lambda & Functional Interface](lambda.md): functional interface là interface generic; wildcard xuất hiện trong mọi chữ ký của `java.util.function`.
- [Stream API](streams.md): cái giá của boxing khi tham số kiểu không nhận được `int`.
- [Collections internals](collections_internals.md): `HashMap<K, V>` bên trong.
