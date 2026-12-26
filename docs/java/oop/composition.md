---
title: "Composition over Inheritance"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.4.8; JDK 21 API (AbstractSet, Stack, Properties, java.io decorators, Collections); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J24, J29, J30, J31; khung \"Java 11 khác gì\""
source_count: 6
---

# Composition over Inheritance

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Inheritance](inheritance.md) · Học tiếp: [SOLID](solid.md), [Design patterns: Structural](../patterns/structural.md).

**Bài này dành cho ai:** người đã nghe "ưu tiên composition hơn kế thừa" nhưng chưa thấy một ví dụ mà kế thừa thật sự sai, và chưa biết viết lớp bọc (wrapper) thế nào cho đúng.

**Học xong bạn làm được:**

1. Chỉ ra bằng số đo vì sao một lớp con của `HashSet` đếm sai còn lớp bọc thì đếm đúng.
2. Viết một lớp chuyển tiếp (forwarding) và biết hai giới hạn của nó: định danh và "vấn đề `this`".
3. Đọc được chuỗi lớp bọc của `java.io` và chuỗi filter của web framework như những ví dụ composition.

Nguồn: [`AbstractCollection.addAll`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/AbstractCollection.html#addAll(java.util.Collection)) (gọi lại `add`), [`Stack`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Stack.html), [`Properties`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Properties.html), [`FilterInputStream`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/FilterInputStream.html) (lớp cha của các lớp bọc trong `java.io`), [`Collections.unmodifiableList`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Collections.html#unmodifiableList(java.util.List)). Số đo lấy từ lab **J30** (`docs/java/labs/java/InheritLab.java`, lần chạy `t11-lab-2026-12-26-r21`), cùng **J24**, **J29** và **J31** đã nêu ở các bài liên quan.

<span id="what-composition-over-inheritance-la-gi"></span>

## 1. "Có một" thay cho "là một"

- **Kế thừa** nói "`CountingSet` **là một** `HashSet`": nó nhận toàn bộ method của `HashSet`, và chạy trong cùng object.
- **Composition** nói "`CountingSet` **có một** `HashSet`": nó giữ một object `HashSet` trong field, và tự quyết định method nào chuyển tiếp sang object đó.

Hình dung một nhà hàng. Đầu bếp kế thừa công thức của thầy thì nấu mọi món y như thầy, kể cả món thầy sửa lại năm sau. Đầu bếp **thuê** một người phụ bếp thì chỉ giao đúng việc thái rau, và đổi người phụ bếp lúc nào cũng được.

<span id="why-tai-sao-nen-prefer-composition"></span>
<span id="1-fragile-base-class-problem"></span>

## 2. Bằng chứng: cùng một bộ đếm, hai cách viết

Bài toán: đếm số phần tử từng được thêm vào một set. **Lab J30** chạy cả hai cách, thêm 3 phần tử bằng `addAll`:

```text
counting|subclass_added=6|subclass_size=3|composition_added=3|composition_size=3
```

Bản kế thừa đếm ra 6 vì `HashSet.addAll` gọi lại `add` cho từng phần tử, và lời gọi đó đi tới bản override của lớp con (giải thích từng bước ở [Inheritance §7](inheritance.md)). Bản composition:

```java
class ForwardingCountingSet<E> extends AbstractSet<E> {
    private final Set<E> inner = new HashSet<>();      // "có một" HashSet
    int added;
    @Override public boolean add(E e) { added++; return inner.add(e); }
    @Override public boolean addAll(Collection<? extends E> c) { added += c.size(); return inner.addAll(c); }
    @Override public Iterator<E> iterator() { return inner.iterator(); }
    @Override public int size() { return inner.size(); }
}
```

`inner.addAll` vẫn gọi `add` cho từng phần tử, nhưng đó là `add` của **chính `inner`**, không phải của lớp bọc. Lớp bọc không còn phụ thuộc vào việc `HashSet` gọi method nào của nó.

<span id="2-tight-coupling-voi-superclass"></span>
<span id="3-co-inh-tai-compile-time"></span>
<span id="4-kho-test"></span>

## 3. Bốn cái giá của kế thừa mà composition tránh được

1. **Phụ thuộc vào cách cài đặt của lớp cha** (lab J30 ở trên).
2. **Nhận cả những method bạn không muốn.** `Stack` kế thừa `Vector` nên có `add(0, x)` chèn vào đáy ngăn xếp; `Properties` kế thừa `Hashtable` nên nhận `put("timeout", 30)` mà `getProperty` không đọc được (lab J30: `pop_order_after_add_at_0=2,1,99`, `getProperty=null`). Lớp bọc chỉ mở đúng những method nó tự viết.
3. **Cố định lúc biên dịch.** Lớp cha ghi trong `extends`, không đổi được lúc chạy. Object bên trong của composition là một field: truyền vào constructor một `HashSet`, `TreeSet` hay `LinkedHashSet` đều được.
4. **Khó thay khi test.** Không thay được lớp cha bằng bản giả; còn object bên trong thì truyền bản giả vào được.

<span id="how-delegation-nen-tang-cua-composition"></span>
<span id="3-effective-java-wrapper-class-pattern"></span>

## 4. Viết lớp bọc: chuyển tiếp và hai giới hạn

Cách viết lớp bọc dùng được nhiều lần: một lớp **chuyển tiếp** cài interface và chuyển mọi lời gọi sang object bên trong, rồi lớp có hành vi riêng kế thừa lớp chuyển tiếp đó. Kế thừa lớp chuyển tiếp thì an toàn, vì nó không tự gọi method nào của chính nó.

```java
class ForwardingSet<E> implements Set<E> {
    private final Set<E> s;
    ForwardingSet(Set<E> s) { this.s = s; }
    public boolean add(E e) { return s.add(e); }
    public int size() { return s.size(); }
    // ... chuyển tiếp mọi method khác của Set
}
```

Chi phí lúc chạy: một object thêm, và một lời gọi thêm cho mỗi thao tác. Lời gọi chuyển tiếp nhỏ nên thường được JIT inline ([Polymorphism §4](polymorphism.md), lab J29). Chi phí thật nằm ở **số dòng code**: phải viết lại mọi method của interface. IDE sinh được ("Generate delegate methods"), Lombok có `@Delegate`.

Hai giới hạn cần biết:

- **Định danh:** lớp bọc và object bên trong là hai object. `wrapper == inner` là `false`; `equals` thì phụ thuộc cách bạn viết (các lớp `AbstractSet` so sánh theo nội dung, nên vẫn bằng nhau).
- **Vấn đề `this` (callback):** nếu object bên trong tự đăng ký **chính nó** ở đâu đó (ví dụ truyền `this` cho một bộ phát sự kiện), lời gọi về sau sẽ đi thẳng tới object bên trong và **bỏ qua lớp bọc**. Lớp bọc không biết điều đó xảy ra. Composition hợp nhất với object không đưa `this` ra ngoài.

!!! warning "Dễ nhầm"
    "Composition là luôn tốt hơn kế thừa." Không: nếu lớp con thật sự "là một" lớp cha ở mọi chỗ dùng và lớp cha được viết để kế thừa (ghi rõ self-use, hoặc là lớp khung như `AbstractList`), kế thừa ngắn hơn và đúng. Cảnh báo dành cho việc kế thừa **lớp cụ thể không viết cho mục đích đó**, nhất là lớp của thư viện bạn không kiểm soát.

<span id="how-mixin-qua-interface-default-method-java-8"></span>

## 5. Ghép hành vi bằng interface và default method

Default method (Java 8) cho phép "trộn" hành vi vào nhiều lớp mà không kế thừa lớp:

```java
interface Auditable {
    Instant createdAt();
    default boolean isOlderThan(Duration d) { return createdAt().isBefore(Instant.now().minus(d)); }
}
```

Giới hạn: interface không có field instance, nên default method chỉ làm việc trên những method khác của interface. Hành vi cần trạng thái riêng thì vẫn phải là một object được giữ trong field (composition). Luật xung đột khi hai interface cùng có default method ở [Inheritance §6](inheritance.md).

<span id="how-dependency-injection-la-composition"></span>
<span id="how-strategy-pattern-composition-of-behavior"></span>

## 6. Dependency injection và strategy đều là composition

- **Dependency injection:** `OrderService` nhận `PaymentGateway` và `OrderRepository` qua constructor và giữ trong field `private final`. Spring chỉ là người tạo và truyền các object đó. Đổi cổng thanh toán là đổi object truyền vào, không sửa `OrderService`.
- **Strategy:** truyền hành vi như một object. `list.sort(Comparator.comparing(Order::total))` không cần lớp con của `List` cho mỗi cách sắp xếp. Một `Map<PaymentType, FeeRule>` chọn quy tắc tính phí lúc chạy.

Cả hai đều cho được điều kế thừa không cho: **đổi hành vi lúc chạy**, theo cấu hình hoặc theo dữ liệu.

<span id="real-world-usage-production"></span>
<span id="1-java-io-composition-decorator-pattern"></span>
<span id="2-spring-security-filter-chain-composition"></span>

## 7. Composition trong chính JDK và framework

**`java.io` là một chuỗi lớp bọc (Decorator):**

```java
Reader r = new BufferedReader(                       // thêm buffer
        new InputStreamReader(                       // byte -> ký tự theo charset
            new FileInputStream(path), UTF_8));      // đọc byte từ file
```

Mỗi lớp nhận một stream, thêm đúng một khả năng, và tự nó cũng là một stream. Ghép thêm hay bỏ bớt một tầng không phải viết lớp mới. Tầng buffer có giá trị đo được: lab J24 đọc một file 4 MB từng byte mất khoảng 755–761 ms qua `FileInputStream` trần và 44 ms qua `BufferedInputStream` ([I/O §3](../core/io_nio.md)). Nếu `java.io` dùng kế thừa, bạn sẽ cần một lớp cho mỗi tổ hợp (file có buffer, file có buffer và charset...).

**Lớp bọc chỉ đọc của `Collections`:** `Collections.unmodifiableList(list)` bọc list gốc và ném lỗi ở mọi method thay đổi. Lab J31 cho thấy cả ưu điểm (không tốn bản sao) lẫn hệ quả (thay đổi của list gốc vẫn hiện qua lớp bọc), xem [Encapsulation §3](encapsulation.md).

**Chuỗi filter của web framework:** một request đi qua danh sách filter (xác thực, ghi log, nén...). Mỗi filter giữ tham chiếu tới phần còn lại của chuỗi và quyết định có gọi tiếp hay không. Thêm một bước bảo mật là thêm một object vào danh sách, không sửa các filter khác.

<span id="components-khi-nao-thuc-su-nen-dung-inheritance"></span>
<span id="compare-inheritance-vs-composition"></span>
<span id="trade-offs"></span>

## 8. Chọn cái nào

| Câu hỏi | Kế thừa | Composition |
|---|---|---|
| Lớp mới thật sự "là một" lớp cũ ở mọi chỗ dùng? | Có thể | Không cần |
| Lớp cũ là của thư viện, không viết để kế thừa? | Rủi ro (lab J30) | An toàn |
| Cần đổi phần bên trong lúc chạy hoặc khi test? | Không được | Được |
| Muốn mở ít method hơn lớp cũ? | Không được (nhận hết) | Được |
| Số dòng code | Ít | Nhiều hơn (chuyển tiếp) |
| Định danh, callback qua `this` | Một object | Hai object; có thể bị bỏ qua (§4) |

Danh sách đầy đủ khi nào kế thừa là đúng ở [Inheritance §9](inheritance.md).

### 8.1 Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lớp con override được mọi method không `final` của lớp cha | Ngữ nghĩa kế thừa của Java | Tái dùng nhanh, thay từng điểm | Lớp con phụ thuộc cách lớp cha tự gọi chính nó (lab J30: đếm 6 thay vì 3) |
| Lớp bọc chỉ chuyển tiếp qua API public | Mẫu composition | Chỉ phụ thuộc hợp đồng; thay object bên trong lúc chạy hay khi test | Phải viết method chuyển tiếp; object bên trong tự đưa `this` ra ngoài thì lớp bọc không thấy (§4) |
| Default method trong interface | Java 8 | Ghép hành vi mà không cần lớp cha chung | Không có trạng thái; hai default trùng tên phải tự giải (lab J30: lỗi biên dịch) |
| JIT inline lời gọi chuyển tiếp | HotSpot | Lớp bọc gần như miễn phí (lab J29: dưới 1 ns) | Chỗ gọi gặp từ 3 lớp mất inline (lab J29) |

## 9. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Lớp con của collection đếm hoặc kiểm sai sau `addAll`/`putAll` | Lớp cha gọi lại method bạn override | Lab J30; chuyển sang lớp bọc |
| Lớp con có những method "không nên có" | Kế thừa lớp cụ thể quá rộng (như `Stack`, `Properties`) | Liệt kê method public của lớp con; bọc lại và chỉ mở method cần |
| Lớp bọc không thấy một số lời gọi | Object bên trong đã đưa `this` ra ngoài (callback) | Tìm chỗ object bên trong truyền `this` |
| `wrapper == original` là `false` trong một `IdentityHashMap` | Hai object khác nhau | Dùng `equals` theo nội dung, hoặc luôn dùng lớp bọc |

## 10. Tự giải thích theo Feynman

1. Dùng ví dụ nhà hàng, giải thích "là một" và "có một".
2. Lab J30: vì sao lớp bọc đếm đúng 3 trong khi lớp con đếm 6, dù cả hai đều gọi `addAll` của một `HashSet`?
3. Kể bốn cái giá của kế thừa ở §3, mỗi cái một câu.
4. "Vấn đề `this`" là gì? Cho một ví dụ lớp bọc bị bỏ qua.
5. Vì sao `java.io` dùng lớp bọc thay vì kế thừa? Ước lượng số lớp cần có nếu dùng kế thừa cho 3 khả năng (buffer, charset, nén) có thể bật/tắt độc lập.
6. **Dự đoán (chưa chạy trong lab):** lớp bọc `ForwardingCountingSet` nhận vào một `Set` qua constructor thay vì tự tạo `HashSet`. Người gọi giữ tham chiếu tới set gốc và `add` thẳng vào đó 2 phần tử. `added` và `size()` của lớp bọc là bao nhiêu?
7. **Phát biểu sai:** "composition chậm hơn kế thừa vì thêm một lời gọi cho mỗi thao tác". Sửa lại.
8. **Đổi một dữ kiện:** giữ `BufferedInputStream` nhưng đọc file 4 MB bằng `read(byte[8192])` thay vì từng byte. So với `read(byte[8192])` trên `FileInputStream` trần (lab J24: 1 ms), bản có buffer nhanh hơn, chậm hơn, hay ngang?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §7 · câu 6 → §4 · câu 7 → §4 · câu 8 → §7.

??? note "Đáp án"
    1. Đầu bếp kế thừa công thức của thầy: nấu đúng mọi thứ thầy nấu, và đổi theo khi thầy đổi. Đầu bếp thuê phụ bếp: chỉ giao việc cần, đổi người được. Kế thừa là "là một" (nhận toàn bộ, chung một object); composition là "có một" (giữ một object và chọn việc giao). (Phép so sánh minh họa, không đo.)
    2. `HashSet.addAll` gọi `add` của chính object đang chạy. Với lớp con, object đó là `CountingSet` nên `add` override chạy và đếm thêm; với lớp bọc, object đó là `inner` (một `HashSet` thường) nên không đếm thêm (lab J30: 6 so với 3).
    3. Phụ thuộc self-use của lớp cha; nhận cả method không muốn; cố định lúc biên dịch; khó thay lớp cha khi test. (Tóm tắt §3; lab J30 đo ca lớp cha tự gọi chính nó.)
    4. Object bên trong tự đưa `this` cho bên ngoài (đăng ký listener, truyền vào callback). Lời gọi về sau đi thẳng tới object bên trong, lớp bọc không đếm, không ghi log được. Ví dụ: một `Connection` tự đăng ký vào pool bằng `this`; lớp bọc ghi log quanh nó không thấy các lời gọi pool thực hiện. (Lập luận từ §4, không đo.)
    5. Mỗi tầng thêm đúng một khả năng và tự nó là một stream, nên ghép tùy ý. Kế thừa cần một lớp cho mỗi tổ hợp: 3 khả năng bật/tắt độc lập là 2³ = 8 tổ hợp, tức thêm khoảng 7 lớp con (trừ trường hợp không có gì). (Phép đếm tổ hợp, không đo.)
    6. `added = 0` vì lời gọi không qua lớp bọc; `size() = 2` vì lớp bọc chuyển tiếp `size` sang set gốc. Đây là cùng loại vấn đề với view ở lab J31: ai còn giữ object bên trong thì thay đổi được nó mà lớp bọc không biết. (Suy luận; lab J30 chỉ chạy bản tự tạo `HashSet`.)
    7. Lời gọi chuyển tiếp nhỏ thường được JIT inline, nên chi phí gần như bằng 0 (lab J29 đo lời gọi inline ở mức dưới 1 ns). Chi phí thật của composition là số dòng code chuyển tiếp, không phải thời gian chạy.
    8. Ngang: khi yêu cầu đọc lớn bằng hoặc hơn bộ đệm (mặc định 8.192 byte) và không dùng mark/reset, `BufferedInputStream` đọc thẳng vào mảng của bên gọi, không chép qua bộ đệm của nó ([mã nguồn JDK 21](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.base/share/classes/java/io/BufferedInputStream.java), nhánh "If the requested length is at least as large as the buffer"). Lớp bọc chỉ có ích khi bên gọi đọc từng byte hay khối nhỏ: lab J24 đo 755–761 ms đọc từng byte không buffer, 44 ms từng byte có buffer, và 1 ms `read(byte[8192])` không buffer. (Suy luận từ mã nguồn; lab J24 chưa chạy `read(byte[8192])` qua `BufferedInputStream`.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (lớp bọc tự tạo hay nhận object bên trong, object bên trong có đưa `this` ra ngoài không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r21`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J30
```

Dòng `counting` so sánh lớp con và lớp bọc; dòng `stack` và `properties` cho thấy hai lớp JDK kế thừa quá rộng.

Tự thử thêm (chưa chạy trong lab): biến thể ở câu 6 (lớp bọc nhận set từ người gọi).

!!! note "Java 11 khác gì"
    Không có khác biệt về cơ chế: lớp bọc, default method (Java 8) và các ví dụ JDK ở đây đều giống trên Java 11. Record (Java 16) làm lớp bọc bất biến ngắn hơn, nhưng record không kế thừa được lớp nào, nên với record thì composition là cách duy nhất để dùng lại code của lớp khác.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [SOLID](solid.md): Open/Closed và Dependency Inversion dựa trên composition.
- [Design patterns: Structural](../patterns/structural.md): Decorator, Adapter, Proxy là các dạng composition.
- [Encapsulation](encapsulation.md): lớp bọc chỉ đọc và khi nào nó vẫn để lộ thay đổi.
