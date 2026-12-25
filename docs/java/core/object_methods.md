---
title: "Object Contract Methods: equals / hashCode / Comparable / clone (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "javadoc Object, Comparable, Comparator, Cloneable, Integer, BigDecimal, Objects SE 21; HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J21 (run r10), J18 (run r9), J12; khung \"Java 11 khác gì\""
source_count: 5
---

# Object Contract Methods: equals / hashCode / Comparable / clone (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Strings](strings.md) · Học tiếp: [Collections](collections.md), [Collections internals](collections_internals.md), [Records](../modern/records.md).

**Bài này dành cho ai:** người đã viết `equals`/`hashCode` (hoặc để IDE, Lombok sinh) và muốn biết chính xác `HashSet`, `TreeSet`, `List.contains` dùng chúng ra sao, để không gặp loại lỗi tệ nhất: dữ liệu sai mà không có exception nào.

**Học xong bạn làm được:**

1. Viết `equals`, `hashCode`, `compareTo` đúng hợp đồng, và biết khi nào để record hay công cụ sinh.
2. Giải thích vì sao một phần tử "biến mất" khỏi `HashSet` mà vẫn còn ở đó.
3. Chọn cách so sánh đúng cho `BigDecimal`, `Integer`, entity JPA.

Đặc tả: [javadoc `Object`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html) (hợp đồng `equals`/`hashCode`), [`Comparable`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Comparable.html), [`Comparator`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Comparator.html). Số đo lấy từ lab **J21** (`docs/java/labs/java/ObjectLab.java`), lần chạy `t11-lab-2026-12-25-r10`.

<span id="what-contract-methods-la-gi"></span>

## 1. Vì sao gọi là "hợp đồng"

`HashMap`, `HashSet`, `TreeMap`, `List.contains`, `List.indexOf`, `remove(Object)` không biết gì về class của bạn. Chúng chỉ gọi `equals`, `hashCode`, `compareTo` và **tin** kết quả. Javadoc của `Object` và `Comparable` ghi những điều các method này phải thỏa; collection được viết dựa trên giả định đó.

Khi hợp đồng bị vi phạm, collection không kiểm được và không báo lỗi. Nó trả kết quả sai: thêm trùng, tìm không thấy, xóa không được, sắp xếp lộn. Mọi dòng trong bảng dưới đều là số đo thật của lab J21, không có dòng nào ném exception:

| Vi phạm | Hậu quả đo được (lab J21) |
|---|---|
| Có `equals`, thiếu `hashCode` | `HashSet` chứa 2 phần tử "bằng nhau"; `contains` một bản bằng nhau trả `false` |
| Đổi field dùng trong `hashCode` sau khi đã thêm vào `HashSet` | `contains` và `remove` trả `false`, nhưng iterator vẫn thấy phần tử |
| `equals` không đối xứng | `List.of(cp).contains(p)` là `true`, `List.of(p).contains(cp)` là `false` |
| `compare` bằng phép trừ | Mảng sắp xếp ra `[0, 2147483647, -1, 1, -2147483648]` |
| `compareTo` không nhất quán với `equals` | Cùng hai số, `HashSet` giữ 2, `TreeSet` giữ 1 |

<span id="how-equals-contract-5-quy-tac"></span>

## 2. `equals`: năm quy tắc

Javadoc `Object.equals` đòi, với mọi tham chiếu khác `null` `x`, `y`, `z`:

1. **Phản xạ:** `x.equals(x)` là `true`.
2. **Đối xứng:** `x.equals(y)` đúng khi và chỉ khi `y.equals(x)` đúng.
3. **Bắc cầu:** `x.equals(y)` và `y.equals(z)` thì `x.equals(z)`.
4. **Nhất quán:** gọi lại nhiều lần cho cùng kết quả, nếu không field nào dùng trong so sánh bị đổi.
5. **Khác `null`:** `x.equals(null)` là `false`.

Mặc định, `Object.equals` so **địa chỉ** (`this == obj`), đúng cho mọi object không có khái niệm "giá trị".

<span id="template-chuan"></span>

### 2.1 Mẫu chuẩn

```java
public final class Money {
    private final long amount;
    private final String currency;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;                         // nhanh, và thỏa phản xạ
        if (!(o instanceof Money m)) return false;          // cũng xử lý null
        return amount == m.amount && currency.equals(m.currency);
    }

    @Override
    public int hashCode() {
        return Objects.hash(amount, currency);              // cùng các field với equals
    }
}
```

`o instanceof Money m` là pattern matching (Java 16). Class là `final`, lý do ở mục 2.2.

<span id="getclass-vs-instanceof-bay-oi-xung-symmetry"></span>

### 2.2 Bẫy đối xứng: lớp con thêm field

Lab J21 có `Point(x, y)` với `equals` dùng `instanceof Point`, và lớp con `ColorPoint(x, y, color)` với `equals` dùng `instanceof ColorPoint` và so thêm `color`:

```java
Point p = new Point(1, 2);
ColorPoint cp = new ColorPoint(1, 2, "red");
p.equals(cp)   // true:  cp là một Point, x và y bằng nhau
cp.equals(p)   // false: p không phải ColorPoint
```

Hợp đồng đối xứng bị phá. Hậu quả phụ thuộc **ai gọi `equals` của ai**: `List.contains(o)` gọi `o.equals(phần tử)`, nên `List.of(cp).contains(p)` là `true` còn `List.of(p).contains(cp)` là `false`. Cùng dữ liệu, kết quả đổi theo thứ tự.

Không có cách viết `equals` nào vừa cho lớp con thêm field có ý nghĩa, vừa giữ được cả đối xứng lẫn bắc cầu. Ba lựa chọn thực tế:

| Cách | Khi nào | Cái giá |
|---|---|---|
| Class `final` (hoặc record) + `instanceof` | Lớp giá trị (tiền, tọa độ, mã) | Không kế thừa được |
| `getClass() != o.getClass()` | Phân cấp class mà mỗi lớp là một loại khác hẳn | Proxy (Hibernate, Mockito) có class khác class gốc, nên so với proxy luôn `false` |
| Dùng thành phần thay vì kế thừa | `ColorPoint` chứa một `Point` | Thêm một lớp bọc |

<span id="how-hashcode-contract-3-quy-tac"></span>

## 3. `hashCode`: ba quy tắc, và quy tắc quan trọng nhất

Javadoc `Object.hashCode` đòi:

1. Gọi nhiều lần trong một lần chạy, nếu không đổi field so sánh, phải ra cùng số.
2. **Hai object `equals` nhau phải có cùng `hashCode`.**
3. Hai object khác nhau **không bắt buộc** có hash khác nhau, nhưng hash khác nhau giúp bảng hash nhanh hơn.

Quy tắc 2 là quy tắc hay bị vi phạm nhất. `HashSet.contains(x)` tính `x.hashCode()` để chọn **bucket**, rồi chỉ gọi `equals` trên các phần tử trong bucket đó ([Collections internals §1.1](collections_internals.md#11-tu-khoa-toi-bucket)). Lớp chỉ override `equals` mà giữ `hashCode` mặc định (dựa trên địa chỉ) thì hai object bằng nhau gần như luôn có hash khác nhau. Dù tình cờ rơi cùng một bucket (với 16 bucket, khoảng 1/16 khả năng), `HashMap` so hash đã lưu của phần tử trước khi gọi `equals`, nên `equals` vẫn không được gọi. Lab J21: `HashSet` chứa **2** object "bằng nhau", và `contains(new NoHash("A"))` trả `false`.

<span id="cach-tinh-hashcode-tot"></span>

### 3.1 Tính hash tốt

- Dùng **đúng những field** mà `equals` dùng; ít hơn thì vẫn đúng nhưng va chạm nhiều hơn, nhiều hơn thì sai.
- `Objects.hash(a, b, c)` gọn nhưng tạo một mảng varargs mỗi lần gọi. Ở chỗ nóng (khóa của map rất lớn, gọi hàng triệu lần), viết tay `31 * h + ...` hoặc dùng record.
- Record ([Records §1](../modern/records.md#1-mot-dong-khai-bao-nam-thu-uoc-sinh-ra)) sinh `equals` và `hashCode` đúng hợp đồng từ các thành phần.

### 3.2 Khóa bị đổi sau khi đã vào `HashSet`

Lab J21 thêm `MutableKey("A")` vào `HashSet`, rồi đổi field của chính object đó thành `"B"`:

| Sau khi đổi field | Kết quả (lab J21) |
|---|---|
| `set.contains(k)` | `false` |
| `set.remove(k)` | `false` |
| `set.size()` | 1 |
| Duyệt bằng iterator, có gặp `k` không? | Có |

Object vẫn nằm trong bucket tính từ hash **cũ**; mọi lần tra mới dùng hash **mới** và tìm sai chỗ. Nó không xóa được nữa, tức là một rò rỉ bộ nhớ nếu set sống lâu (cache, registry). Quy tắc: field dùng trong `equals`/`hashCode` phải bất biến, hoặc ít nhất không bao giờ đổi khi object đang là khóa.

!!! warning "Dễ nhầm"
    "Phần tử biến mất vì GC đã dọn nó." Không: set vẫn giữ tham chiếu, nên object vẫn sống và iterator vẫn gặp nó (lab J21). Nó chỉ nằm ở một bucket mà không lần tra nào tìm tới. Vì vậy đây là rò rỉ bộ nhớ, không phải mất dữ liệu, và heap dump sẽ thấy nó.

<span id="how-comparable-vs-comparator"></span>

## 4. `Comparable` và `Comparator`

`compareTo(o)` (của `Comparable`, "thứ tự tự nhiên" của class) và `compare(a, b)` (của `Comparator`, thứ tự tách rời) trả số **âm** nếu bên trái nhỏ hơn, **0** nếu bằng, **dương** nếu lớn hơn. Chỉ dấu có ý nghĩa, độ lớn thì không.

<span id="quy-uoc-tra-ve-bay-tran-so"></span>

### 4.1 Bẫy tràn số

Viết `(a, b) -> a - b` cho ngắn là sai khi hiệu vượt quá `int`. Lab J21: `Integer.MIN_VALUE - 1` tràn thành số **dương**, nên comparator kết luận `MIN_VALUE` lớn hơn 1. Sắp xếp mảng `{MIN_VALUE, 1, -1, MAX_VALUE, 0}`:

| Comparator | Kết quả (lab J21) |
|---|---|
| `(a, b) -> a - b` | `[0, 2147483647, -1, 1, -2147483648]` |
| `Comparator.naturalOrder()` | `[-2147483648, -1, 0, 1, 2147483647]` |

Lỗi này chỉ hiện với giá trị cực trị nên test thông thường hay bỏ sót. Dùng `Integer.compare(a, b)`, `Long.compare`, hoặc dựng comparator bằng `Comparator.comparing(Order::total).thenComparing(Order::id)`.

<span id="consistency-voi-equals"></span>

### 4.2 Nhất quán với `equals`

Javadoc `Comparable` "khuyến nghị mạnh" `compareTo` trả 0 khi và chỉ khi `equals` trả `true`, và nêu chính `BigDecimal` là ngoại lệ: `4.0` và `4.00` bằng nhau theo `compareTo` nhưng khác nhau theo `equals` (khác *scale*). Lab J21 với `1.0` và `1.00`:

| | Kết quả (lab J21) |
|---|---|
| `equals` | `false` |
| `compareTo` | 0 |
| `new HashSet<>(List.of(a, b)).size()` | 2 |
| `new TreeSet<>(List.of(a, b)).size()` | 1 |

`HashSet` dùng `equals`, `TreeSet` dùng `compareTo`, nên cùng dữ liệu cho hai câu trả lời. Với tiền: so sánh bằng `compareTo(...) == 0`, làm khóa map thì chuẩn hóa trước bằng `stripTrailingZeros()` hoặc `setScale(2, RoundingMode.HALF_UP)` (`setScale(2)` không truyền `RoundingMode` ném `ArithmeticException` khi phải làm tròn) (lab J21: sau `stripTrailingZeros()` thì `equals` trả `true`).

Cùng hiện tượng xảy ra khi bạn tự đưa comparator chỉ so một phần dữ liệu vào `TreeSet` hay `TreeMap`: hai phần tử khác nhau mà `compare` trả 0 bị coi là một ([Collections §5](collections.md#5-treeset-va-treemap-duy-nhat-theo-comparator)).

<span id="how-clone-cloneable-va-vi-sao-nen-tranh"></span>

## 5. `clone()`: vì sao nên tránh

`Cloneable` là một interface **không có method**; nó chỉ bật hành vi của `Object.clone()` (protected), vốn chép từng field sang object mới. Chép field nghĩa là chép **tham chiếu**: lab J21 clone một object có `List<String> tags`, thêm phần tử vào list của bản sao, và bản gốc cũng thấy phần tử đó (`same_list_object=true`).

Thêm vào đó, `clone()` không gọi constructor (bỏ qua kiểm tra dữ liệu), ném checked exception `CloneNotSupportedException`, và không hợp với field `final`.

<span id="thay-the-clone-bang-copy-constructor-copy-factory-effective-java-item-13"></span>

**Thay thế:**

- **Copy constructor hoặc copy factory:** `new Order(other)`, `Order.copyOf(other)`, tự quyết định chép sâu hay nông từng field.
- **Collection:** `new ArrayList<>(list)` (chép nông, sửa được) hoặc `List.copyOf(list)` (chép, không sửa được).
- **Dữ liệu bất biến:** record, và tạo bản mới có một field khác bằng một method "with" (`order.withStatus(PAID)`). Không cần chép thứ không ai sửa được.

<span id="how-tostring"></span>

## 6. `toString()`

Mặc định `Object.toString()` in `TênClass@hashHex`, vô ích khi đọc log. Nên override cho các lớp xuất hiện trong log và thông báo lỗi.

Một điều quan trọng hơn: **`toString` hay đi thẳng vào log**. Record tự sinh `toString` in **mọi** thành phần (lab J18: `Point[x=1, y=2]`). Một `record LoginRequest(String user, String password)` sẽ in mật khẩu ra log ở lần đầu tiên ai đó viết `log.info("req={}", req)`. Với dữ liệu nhạy cảm (mật khẩu, token, số thẻ, CCCD), override `toString` để che, hoặc đừng đặt chúng trong object hay bị log.

<span id="when-khi-nao-tu-override-vs-e-cong-cu-sinh"></span>

## 7. Tự viết, để record sinh, hay để Lombok sinh

| Tình huống | Chọn | Lý do |
|---|---|---|
| Lớp giá trị bất biến (DTO, tiền, khóa tổng hợp) | Record | Đúng hợp đồng, không phải bảo trì |
| Lớp giá trị cần kế thừa hoặc field sửa được | IDE sinh, rồi đọc lại | Kiểm field nào dùng, field nào bất biến |
| Lombok `@EqualsAndHashCode`, `@Data` | Được, trừ entity JPA | Trên entity, nó dùng mọi field, kể cả quan hệ lazy và id sinh sau |
| Entity JPA | Viết tay theo id (mục 7.1) | Id do database cấp sau khi lưu |
| Không có khái niệm "giá trị" (service, connection) | Không override | So địa chỉ là đúng |

<span id="bay-equalshashcode-trong-jpa-entity"></span>

### 7.1 Entity JPA: id được cấp sau khi lưu

Entity có id tự tăng (`IDENTITY`, `SEQUENCE`) mang `id = null` cho tới khi được lưu. Nếu `hashCode` tính từ id, hash **đổi** ngay lúc lưu, và mọi `HashSet` đang giữ entity đó rơi vào đúng tình huống của mục 3.2. Lab J21 mô phỏng điều này mà không cần Hibernate: thêm entity (id `null`) vào `HashSet`, gán id 42, rồi `contains` trả `false` dù size vẫn là 1.

Cách viết an toàn thường dùng:

```java
@Override
public boolean equals(Object o) {
    if (this == o) return true;
    if (!(o instanceof Customer other)) return false;      // instanceof: chấp nhận proxy lớp con
    return id != null && id.equals(other.getId());        // getter: proxy chưa nạp có field null
}

@Override
public int hashCode() {
    return Customer.class.hashCode();                      // hằng số: không đổi khi id được gán
}
```

Hai entity chưa lưu không bao giờ bằng nhau (trừ khi là cùng object). `hashCode` không đổi qua vòng đời, đổi lại mọi entity cùng loại chung một bucket: chấp nhận được vì các set entity trong một session thường nhỏ. Nếu entity có **khóa tự nhiên** bất biến (mã số thuế, mã sản phẩm), so theo khóa đó tốt hơn. Vì sao phải dùng getter mà không đọc thẳng field: [JPA/Hibernate §4](../data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) (lab J12, field của proxy đọc ra `null`).

<span id="compare-vs-equals-vs-objectsequals"></span>

## 8. `==`, `equals` và `Objects.equals`

| Biểu thức | So gì | Khi `a` là `null` |
|---|---|---|
| `a == b` | Địa chỉ (với object), giá trị (với kiểu nguyên thủy) | `true` nếu `b` cũng `null` |
| `a.equals(b)` | Theo hợp đồng của class | `NullPointerException` |
| `Objects.equals(a, b)` | `a == b`, hoặc `a.equals(b)` nếu `a` khác `null` | An toàn |

**Bẫy của wrapper:** `Integer.valueOf` (dùng khi autoboxing) luôn cache các giá trị từ −128 tới 127 ([javadoc `Integer.valueOf`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html)). Lab J21: `Integer.valueOf(127) == Integer.valueOf(127)` là `true`, nhưng với 128 là `false`. Code so hai `Integer` bằng `==` chạy đúng với số nhỏ trong test rồi sai khi id hay số lượng vượt 127. Giới hạn trên của cache chỉnh được bằng `-XX:AutoBoxCacheMax` (thuộc tính `java.lang.Integer.IntegerCache.high`), nên `==` còn đổi kết quả theo cờ JVM. Luôn dùng `equals` hoặc unbox về `int`.

<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| `equals`/`hashCode` là method do lớp tự cài, collection chỉ tin | Javadoc `Object` | Collection tổng quát, nhanh, không cần biết class | Vi phạm hợp đồng cho kết quả sai, không có exception (lab J21) |
| `equals` mặc định so địa chỉ | Javadoc `Object` | Đúng cho object không có "giá trị"; không tốn gì | Lớp giá trị phải tự override |
| `compareTo` chỉ "khuyến nghị" nhất quán với `equals` | Javadoc `Comparable` | `BigDecimal` phân biệt được scale | `HashSet` và `TreeSet` trả lời khác nhau (lab J21: 2 và 1) |
| `Cloneable` là interface đánh dấu | Javadoc `Cloneable` | Có từ Java 1.0 | Chép nông, bỏ qua constructor, checked exception |
| Cache `Integer` từ −128 tới 127 | Javadoc `Integer.valueOf` | Autoboxing số nhỏ không cấp phát | `==` trên `Integer` đúng hay sai tùy giá trị (lab J21) |
| Record sinh `equals`/`hashCode`/`toString` từ thành phần | JLS §8.10.3, [javadoc `Record`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Record.html) | Lớp giá trị đúng hợp đồng mà không viết gì | `toString` in mọi thành phần, kể cả dữ liệu nhạy cảm |

<span id="real-world-usage"></span>

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `HashSet`/`HashMap` có bản ghi trùng | `equals` có, `hashCode` thiếu hoặc dùng field khác | Kiểm hai object bằng nhau có cùng `hashCode` không |
| Không xóa được phần tử khỏi set, bộ nhớ tăng dần | Field trong `hashCode` bị đổi sau khi thêm | Tìm setter của field đó; heap dump thấy set lớn dần |
| Entity "biến mất" khỏi `Set` sau `save` | `hashCode` theo id, id được cấp khi lưu | Hash trước và sau `save` khác nhau |
| `contains` cho kết quả khác nhau khi đổi thứ tự dữ liệu | `equals` không đối xứng (lớp con thêm field) | Gọi `a.equals(b)` và `b.equals(a)` |
| Sắp xếp sai chỉ với vài giá trị lớn | Comparator bằng phép trừ | Thử với `Integer.MIN_VALUE` và `MAX_VALUE` |
| Cùng dữ liệu, `HashSet` và `TreeSet` cho số phần tử khác nhau | `compareTo` không nhất quán với `equals` (`BigDecimal`, comparator một phần) | So `equals` và `compareTo` của hai phần tử |
| `Integer` so `==` đúng trong test, sai trong production | Cache −128…127 | Thử với 128 |
| Mật khẩu hoặc token xuất hiện trong log | `toString` sinh tự động in mọi field | Tìm record/`@Data` có field nhạy cảm |

## 11. Tự giải thích theo Feynman

1. Lớp `NoHash` của lab J21 có `equals` đúng nhưng không có `hashCode`. Vì sao `HashSet` vẫn giữ hai bản "bằng nhau", dù `equals` trả `true`?
2. Sau khi đổi field của khóa, `contains` và `remove` đều trả `false`, nhưng duyệt set vẫn thấy phần tử. Giải thích bằng bucket.
3. Vì sao `(a, b) -> a - b` sắp xếp đúng với hầu hết dữ liệu test nhưng vẫn là lỗi?
4. Một team dùng `BigDecimal` làm khóa `HashMap` tiền theo mệnh giá. Có thể sai thế nào, và sửa ra sao?
5. Vì sao entity JPA nên có `hashCode` là hằng số theo class, dù điều đó làm mọi entity rơi chung một bucket?
6. **Dự đoán (chưa chạy trong lab):** `Money` viết `equals` bằng `getClass() != o.getClass()`. Hibernate trả về một proxy của `Money` (một lớp con sinh lúc chạy) có cùng `amount` và `currency`. `money.equals(proxy)` trả gì? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Hai object có cùng `hashCode` thì `equals` nhau, nên so `hashCode` là đủ để biết hai object bằng nhau."
8. **Đổi một dữ kiện:** chạy phần cache `Integer` của lab J21 với `-XX:AutoBoxCacheMax=1000`. `Integer.valueOf(128) == Integer.valueOf(128)` giờ trả gì?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §3.2 · câu 3 → §4.1 · câu 4 → §4.2 · câu 5 → §7.1 · câu 6 → §2.2 · câu 7 → §3 · câu 8 → §8.

??? note "Đáp án"
    1. `HashSet` chọn bucket bằng `hashCode()` trước, rồi mới gọi `equals` trên các phần tử cùng bucket. `hashCode` mặc định dựa trên địa chỉ, nên hai object gần như luôn có hash khác nhau; kể cả khi tình cờ cùng bucket, `HashMap` so hash trước khi gọi `equals`, nên `equals` không được gọi (lab J21: size 2, `contains` trả `false`).
    2. Phần tử nằm ở bucket tính từ hash cũ. `contains`/`remove` tính hash mới và tìm ở bucket khác, nên không thấy. Iterator đi qua mọi bucket nên vẫn gặp nó. Phần tử không xóa được nữa (lab J21).
    3. Hiệu của hai `int` có thể tràn: `Integer.MIN_VALUE - 1` thành số dương, nên comparator trả sai dấu. Chỉ giá trị gần cực trị mới lộ lỗi (lab J21 sắp xếp sai với `MIN_VALUE` và `MAX_VALUE`). Dùng `Integer.compare`.
    4. `1.0` và `1.00` khác nhau theo `equals`/`hashCode` (khác scale), nên thành hai khóa khác nhau: tổng theo mệnh giá bị tách đôi (lab J21: `HashSet` giữ 2). Chuẩn hóa scale trước khi làm khóa (`setScale(2, RoundingMode.HALF_UP)` hoặc `stripTrailingZeros()`), hoặc dùng `TreeMap` nếu muốn bằng theo giá trị.
    5. Id được database cấp lúc lưu, nên hash theo id đổi ngay lúc đó và entity "biến mất" khỏi set (lab J21 mô phỏng: `contains` trả `false`). Hash hằng số không bao giờ đổi; cái giá là mọi entity cùng loại chung bucket, chấp nhận được vì set entity trong một session thường nhỏ. Có khóa tự nhiên bất biến thì so theo khóa đó tốt hơn.
    6. `false`. Proxy là một lớp con nên `getClass()` khác `Money.class`, và phép so class thất bại trước khi nhìn tới field. Đây là cái giá của cách `getClass()` ghi ở §2.2. Với `instanceof` cộng getter thì proxy được chấp nhận. Lưu ý: Hibernate không tạo được proxy cho class `final`, nên một entity cần nạp lười không được khai báo `final`; lời khuyên "class `final`" ở §2.2 dành cho lớp giá trị, không dành cho entity. (Suy luận từ cơ chế; lab chưa chạy với proxy thật.)
    7. Sai chiều. Quy tắc chỉ đi một chiều: `equals` nhau thì **phải** cùng hash; cùng hash thì **chưa chắc** `equals`. Va chạm hash là chuyện bình thường: `"Aa".hashCode()` và `"BB".hashCode()` đều bằng 2112. Bảng hash dùng hash để thu hẹp chỗ tìm, rồi vẫn phải gọi `equals` để quyết định.
    8. `true`. Javadoc `Integer.valueOf` nói giới hạn trên của cache chỉnh được; với `-XX:AutoBoxCacheMax=1000`, các giá trị tới 1000 dùng chung object. Bài học không đổi: code so `Integer` bằng `==` giờ sai ở 1001 thay vì 128, tức lỗi chỉ bị đẩy đi xa hơn. (Suy luận, lab chưa chạy cờ này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (kiểu của khóa, cách viết `equals`, cờ JVM) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r10`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J21
```

`ObjectLab` in một dòng cho mỗi vi phạm: thiếu `hashCode`, khóa bị đổi, `equals` không đối xứng, comparator bằng phép trừ, `BigDecimal` trong `HashSet` và `TreeSet`, entity có id cấp sau, `clone` nông, và cache `Integer`.

Tự thử thêm (chưa chạy trong lab): chạy `ObjectLab` với `-XX:AutoBoxCacheMax=1000` để thấy `Integer.valueOf(128) == Integer.valueOf(128)` đổi thành `true`; và chạy phần entity với Hibernate thật trong lab cơ sở dữ liệu (`run_db_lab.py`) thay vì mô phỏng.

!!! note "Java 11 khác gì"
    Hợp đồng `equals`/`hashCode` có từ Java 1.0, `Comparable` từ Java 1.2, và không đổi tới nay. Khác biệt chỉ ở cú pháp: `o instanceof Money m` (pattern matching, Java 16) trên Java 11 phải viết `if (!(o instanceof Money)) return false; Money m = (Money) o;`; record (Java 16) không có, nên lớp giá trị phải viết tay hoặc dùng Lombok. Lab J21 chạy trên JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Collections](collections.md): các hợp đồng của chính collection (view, null, thứ tự).
- [Collections internals §1](collections_internals.md#1-hashmap-tu-ben-trong): bucket, resize và cây trong `HashMap`.
- [Records](../modern/records.md): lớp giá trị sinh sẵn các method trên.
