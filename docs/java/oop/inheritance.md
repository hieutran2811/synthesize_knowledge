---
title: "Inheritance (Kế Thừa)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.1.4, §8.4.8, §9.4.1, §12.5; JDK 21 API (AbstractCollection, Stack, Properties); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J29, J30; khung \"Java 11 khác gì\""
source_count: 12
---

# Inheritance (Kế Thừa)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Object methods](../core/object_methods.md) · Học tiếp: [Polymorphism](polymorphism.md), [Composition over Inheritance](composition.md).

**Bài này dành cho ai:** người đã viết `class X extends Y` để "dùng lại code", rồi gặp một lỗi kỳ lạ khi lớp cha thay đổi, hoặc khi constructor gọi một method của lớp con.

**Học xong bạn làm được:**

1. Kể đúng thứ tự các bước khi tạo một object có lớp cha, và tránh được lỗi field `null` trong constructor.
2. Giải thích vì sao một lớp con có thể hỏng khi lớp cha chỉ đổi **cách cài đặt**, không đổi điều nó hứa.
3. Quyết định khi nào kế thừa là đúng, khi nào nên dùng composition, và khi nào nên khóa lớp bằng `final`.

Đặc tả: [JLS SE 21 §8.1.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.4) (lớp cha), [JLS §12.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html#jls-12.5) (tạo object), [JLS §8.4.8](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.8) (kế thừa method). Số đo lấy từ lab **J29** (`DispatchLab.java`, lần chạy `t11-lab-2026-12-26-r18`) và **J30** (`InheritLab.java` và ba file trong `compile_fail/`, lần chạy `t11-lab-2026-12-26-r21`).

<span id="what-inheritance-la-gi"></span>

## 1. Kế thừa là hai lời hứa cùng lúc

Khi viết `class Square extends Shape`, bạn nhận hai thứ:

1. **Dùng lại code:** `Square` có sẵn mọi field và method không `private` của `Shape`.
2. **Một lời hứa với người dùng:** ở mọi chỗ cần `Shape`, đưa `Square` vào đều phải chạy đúng (quan hệ "là một").

Thứ (1) dễ thấy. Thứ (2) mới là phần khó, và hầu hết lỗi do kế thừa đến từ việc chỉ nghĩ tới (1).

Java chỉ cho kế thừa **một** lớp, và mọi lớp cuối cùng đều kế thừa `java.lang.Object`. Một lớp có thể cài nhiều interface (§6).

<span id="how-co-che-hoat-ong"></span>
<span id="1-constructor-chaining"></span>

## 2. Một object có lớp cha được tạo ra như thế nào

Một object `Child` trong heap là **một** khối bộ nhớ chứa header, rồi các field của `Parent`, rồi các field của `Child`. Không có object `Parent` riêng nằm "bên trong".

Khi bạn viết `new Child()`, các bước diễn ra theo thứ tự ([JLS §12.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html#jls-12.5)):

1. JVM cấp phát đủ chỗ cho mọi field (của cả cha và con) và **đặt tất cả về 0/`null`/`false`**.
2. Constructor của `Child` được gọi. Lệnh đầu tiên của nó luôn là gọi constructor của lớp cha (`super(...)`; nếu bạn không viết, javac tự thêm `super()`).
3. Constructor của `Parent` chạy: các biểu thức khởi tạo field của `Parent`, rồi thân constructor `Parent`.
4. Quay lại `Child`: các biểu thức khởi tạo field của `Child` (như `items = new ArrayList<>()`), rồi phần còn lại của thân constructor `Child`.

Bước 3 xảy ra **trước** bước 4. Nếu constructor của `Parent` gọi một method mà `Child` override, method đó chạy khi field của `Child` vẫn đang là giá trị 0 của bước 1.

**Lab J29:**

```java
static class Parent { Parent() { init(); } void init() { } }
static class Child extends Parent {
    List<String> items = new ArrayList<>();
    String seenInInit;
    @Override void init() { seenInInit = "items=" + items; }
}
```

```text
ctor|child_field_seen_in_overridden_init=items=null|after_ctor=items=[]
```

!!! warning "Dễ nhầm"
    "Field đã khai báo `= new ArrayList<>()` thì không bao giờ `null`." Sai trong đúng một khoảng thời gian: từ lúc constructor lớp cha bắt đầu đến lúc nó kết thúc. Lab J29 đọc được `null` trong khoảng đó. Quy tắc: constructor chỉ gọi method `private`, `final` hoặc `static` của chính nó.

<span id="2-super-keyword"></span>
<span id="3-method-resolution-vtable-virtual-method-table"></span>
<span id="4-field-shadowing-vs-method-overriding"></span>

## 3. `super`, override và những gì không override được

- `super.m()` gọi **đúng** bản của lớp cha, không tra bảng theo object (javac dùng lệnh `invokespecial`, [JVMS §6.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5.invokespecial)). Dùng khi lớp con muốn thêm vào hành vi của cha thay vì thay thế.
- Một lời gọi bình thường `m()` thì được chọn theo lớp thật của object, qua vtable. Cơ chế này và chi phí của nó nằm ở [Polymorphism §3–4](polymorphism.md).
- Field trùng tên ở lớp con **không** override field của cha mà tạo field thứ hai (lab J29: `field_via_parent_ref=parent`). Method `static` và `private` cũng không override được. Bảng đầy đủ ở [Polymorphism §3.2](polymorphism.md).

<span id="5-covariant-return-type-java-5"></span>
<span id="6-quy-tac-override"></span>

## 4. Luật override, và các lỗi javac bắt cho bạn

Override hợp lệ khi cùng tên và cùng kiểu tham số, kèm các điều kiện của [JLS §8.4.8.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.8.3). **Lab J30** cho javac biên dịch ba file sai và ghi lại lỗi:

| File | Lỗi javac 21 in ra | Luật |
|---|---|---|
| `WeakerAccess.java` | `attempting to assign weaker access privileges` | Không được thu hẹp quyền truy cập: ai giữ biến kiểu cha vẫn phải gọi được |
| `OverrideTypo.java` | `method does not override or implement a method from a supertype` | `equals(OverrideTypo)` là overload, không phải override `equals(Object)`; `@Override` biến nhầm lẫn thành lỗi |
| `DefaultDiamond.java` | `inherits unrelated defaults` | Hai interface cùng cho default method, lớp phải tự chọn (§6) |

Kiểu trả về được phép hẹp hơn (covariant return, từ Java 5). javac thêm một **bridge method** mang kiểu trả về cũ để code biên dịch theo kiểu cha vẫn gọi đúng: lab J29 thấy `Child` có 2 method `copy`, một là bridge trả về `Parent`.

<span id="7-final-trong-inheritance"></span>

## 5. `final`: khóa lại những gì không định cho kế thừa

- `final class` (ví dụ `String`, mọi `record`): không ai kế thừa được.
- `final` method: lớp con không override được method đó.

`final` chủ yếu là một **quyết định thiết kế**: nó nói "lớp này không được viết để kế thừa", nên người viết không phải giữ những bảo đảm ở §7 cho lớp con. Về hiệu năng, JIT không cần `final` để inline một method chỉ có một bản cài đặt đang nạp: phân tích cây lớp (CHA) đã làm việc đó ([Polymorphism §4](polymorphism.md)).

<span id="10-diamond-problem-tai-sao-java-khong-co-multiple-class-inheritance"></span>

## 6. Không có đa kế thừa lớp, nhưng có default method

Java không cho một lớp kế thừa hai lớp, vì hai lớp cha có thể cùng có field và method trùng tên, và không có cách hiển nhiên để chọn. Interface không có field instance, nên một lớp cài nhiều interface là an toàn. Từ Java 8, interface có **default method** (method có thân), nên câu hỏi "chọn bản nào" quay lại một phần. Luật của Java ([JLS §8.4.8.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.8.4), [§9.4.1.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.4.1.3)):

1. **Lớp thắng interface:** nếu lớp (hoặc lớp cha của nó) có method, default method bị bỏ qua. Lab J30: `class Mixed extends Base implements Greeter`, `Base.hi()` và `Greeter.hi()` cùng có, kết quả `class_method_wins=Base.method`.
2. **Interface con thắng interface cha:** default ở interface cụ thể hơn được chọn.
3. **Còn lại mơ hồ thì phải tự chọn:** hai interface không liên quan cùng cho default `hi()` là lỗi biên dịch (lab J30, `DefaultDiamond.java`). Lớp phải override và có thể gọi một bản cụ thể bằng `A.super.hi()`.

Luật 1 có một hệ quả khi nâng phiên bản thư viện: nếu thư viện thêm default method vào interface mà lớp của bạn đã có method cùng chữ ký, bản của bạn vẫn thắng. Chạy đúng, nhưng có thể không phải hành vi thư viện mong.

<span id="11-fragile-base-class-problem"></span>

## 7. Lớp cha mong manh: lớp con phụ thuộc vào cách cài đặt

Bạn muốn đếm số phần tử từng được thêm vào một `HashSet`, nên viết:

```java
class CountingSet<E> extends HashSet<E> {
    int added;
    @Override public boolean add(E e) { added++; return super.add(e); }
    @Override public boolean addAll(Collection<? extends E> c) { added += c.size(); return super.addAll(c); }
}
```

**Lab J30**, thêm 3 phần tử bằng `addAll`:

```text
counting|subclass_added=6|subclass_size=3|composition_added=3|composition_size=3
```

Đếm ra 6. `super.addAll` của `HashSet` (kế thừa từ `AbstractCollection`) duyệt từng phần tử và gọi `add`; lời gọi `add` đó được dispatch tới bản override của `CountingSet`, nên mỗi phần tử bị đếm hai lần. Javadoc của [`AbstractCollection.addAll`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/AbstractCollection.html#addAll(java.util.Collection)) mô tả việc gọi `add` này ở phần ghi chú cài đặt (`@implSpec`), không phải lời hứa của interface `Set`.

Đây là **fragile base class**: lớp con đúng hay sai phụ thuộc vào việc lớp cha gọi method nào của chính nó (self-use). Lớp cha đổi cách cài đặt mà vẫn giữ nguyên lời hứa cũng đủ làm lớp con hỏng. Bản viết bằng composition (giữ một `HashSet` bên trong, chuyển tiếp lời gọi) đếm đúng 3, vì `HashSet` bên trong gọi `add` của chính nó chứ không gọi bản của lớp bọc. Chi tiết cách viết ở [Composition over Inheritance](composition.md).

<span id="real-world-usage-production"></span>
<span id="2-exception-hierarchy"></span>

**Chính JDK cũng mắc lỗi này.** Lab J30 dùng hai lớp có từ Java 1.0:

```text
stack|pop_order_after_add_at_0=2,1,99
properties|get=30|getProperty=null
```

- `Stack extends Vector`: vì kế thừa `Vector`, `Stack` có cả `add(0, x)` để chèn vào **đáy** ngăn xếp, phá ý nghĩa "vào sau ra trước". Javadoc của [`Stack`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Stack.html) khuyên dùng `Deque` (ví dụ `ArrayDeque`) thay thế.
- `Properties extends Hashtable<Object,Object>`: `put("timeout", 30)` được chấp nhận vì `Hashtable.put` nhận mọi object, nhưng `getProperty("timeout")` trả `null` vì nó chỉ trả giá trị kiểu `String`. Javadoc của [`Properties`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Properties.html) gọi việc dùng `put` là "strongly discouraged".

Một chỗ kế thừa làm tốt: cây exception. `IOException` là `Exception`, `FileNotFoundException` là `IOException`. Lớp con thật sự "là một" lớp cha, không thêm hay bớt lời hứa nào, và `catch (IOException e)` bắt đúng mọi lớp con ([Errors](../core/errors.md)).

<span id="8-object-class-goc-cua-moi-class"></span>
<span id="equals-va-hashcode"></span>
<span id="tostring"></span>
<span id="clone-it-dung-nhieu-bay"></span>
<span id="3-equalshashcode-trong-entity"></span>

## 8. Kế thừa từ `Object`: `equals`, `hashCode`, `toString`, `clone`

Mọi lớp nhận năm method từ `Object` mà người ta hay override. Hợp đồng và các lỗi đo được (trùng lặp trong `HashSet`, mất key trong `HashMap`, `equals` không đối xứng khi lớp con thêm field) nằm ở [Object methods](../core/object_methods.md). Điều riêng của kế thừa: một lớp con thêm field vào `equals` gần như không thể giữ được tính đối xứng với lớp cha. Đó là lý do nên dùng `getClass() != o.getClass()` thay vì `instanceof` khi lớp không `final`, hoặc khóa lớp lại.

`clone()` dựa vào kế thừa (`Cloneable` không có method nào, `Object.clone` sao chép nông). Copy constructor hoặc static factory dễ đúng hơn.

<span id="9-instanceof-va-casting"></span>

Ép kiểu xuống và `instanceof`: xem [Polymorphism §5](polymorphism.md).

<span id="why-tai-sao-dung-inheritance"></span>
<span id="when-khi-nao-nen-dung-inheritance"></span>
<span id="compare-inheritance-vs-composition"></span>
<span id="trade-offs"></span>
<span id="1-abstract-template-spring-jpa"></span>

## 9. Khi nào kế thừa là lựa chọn đúng

| Tình huống | Chọn | Vì sao |
|---|---|---|
| Lớp con thật sự "là một" lớp cha, ở mọi chỗ dùng (exception, cây AST) | Kế thừa | Lời hứa (2) ở §1 đúng tự nhiên |
| Chỉ muốn dùng lại vài method của một lớp có sẵn | Composition | Tránh phụ thuộc vào self-use (§7) |
| Lớp của thư viện bạn không kiểm soát | Composition | Bạn không biết phiên bản sau gọi method nào của chính nó |
| Khung xử lý cố định, vài bước thay đổi (Template Method) | Abstract class với method `final` cho khung | Lớp con chỉ điền đúng các bước được mở |
| Lớp không định cho ai kế thừa | `final` | Không phải giữ bảo đảm cho lớp con không lường trước |

Nếu bạn viết một lớp **cho người khác kế thừa**, hãy ghi rõ method nào gọi method nào của chính nó (như `AbstractCollection` làm với `@implSpec`), và đừng gọi method có thể override từ constructor.

Trong JPA, `@MappedSuperclass` (ví dụ lớp cha chứa `id`, `createdAt`) là kế thừa để dùng lại cấu trúc field. Nó an toàn khi lớp cha không chứa logic mà lớp con có thể phá. Phần `equals`/`hashCode` cho entity xem [Object methods](../core/object_methods.md).

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Chỉ một lớp cha | JLS §8.1.4 | Không có xung đột field/method giữa nhiều lớp cha | Dùng lại code từ nhiều nguồn phải qua composition hoặc default method |
| Constructor cha chạy trước khởi tạo field con | JLS §12.5 | Lớp con luôn thấy phần của cha đã sẵn sàng | Method override gọi từ constructor cha thấy field con chưa gán (lab J29) |
| Lớp thắng default method | JLS §8.4.8.4 | Thêm default vào interface không làm hỏng lớp đã có method | Thư viện không ép được hành vi mới lên lớp đã có method trùng chữ ký |
| Lớp con thấy toàn bộ method có thể override | JLS §8.4.8 | Mở rộng linh hoạt | Fragile base class (lab J30) |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `NullPointerException` hoặc giá trị 0 trong method lớp con, chỉ khi tạo object | Constructor lớp cha gọi method lớp con override (§2) | Lab J29; đặt breakpoint ở method đó và xem stack có constructor cha |
| Số đếm, tổng gấp đôi sau khi gọi một method "gộp" (`addAll`, `putAll`) | Lớp cha gọi lại method bạn override (§7) | Lab J30; đọc `@implSpec` của lớp cha; chuyển sang composition |
| Lớp con chạy khác đi sau khi nâng phiên bản thư viện, dù không đổi code | Lớp cha đổi self-use, hoặc thêm method trùng tên với method của bạn | So mã nguồn hai phiên bản của lớp cha |
| `inherits unrelated defaults` | Hai interface cùng có default method trùng chữ ký | Override và gọi `A.super.m()` |
| `Properties.getProperty` trả `null` dù vừa `put` | Giá trị không phải `String` | Lab J30; dùng `setProperty` |

## 12. Tự giải thích theo Feynman

1. Kế thừa cho bạn hai thứ. Thứ nào hay bị quên, và vì sao nó quan trọng hơn?
2. Kể bốn bước khi chạy `new Child()`, rồi chỉ ra bước nào làm method override gọi từ constructor cha thấy `null`.
3. Vì sao `CountingSet.addAll` đếm ra 6 khi thêm 3 phần tử, còn bản composition đếm ra 3?
4. `Stack` kế thừa `Vector`. Lấy một ví dụ code hợp lệ phá ý nghĩa của ngăn xếp.
5. Lớp cài hai interface cùng có default `hi()`. javac nói gì, và bạn sửa thế nào?
6. **Dự đoán (chưa chạy trong lab):** đổi `CountingSet` để chỉ override `add` (bỏ override `addAll`). Thêm 3 phần tử bằng `addAll` thì `added` bằng bao nhiêu? Kết quả đó đúng nhờ điều gì, và vì sao vẫn là một lựa chọn rủi ro?
7. **Phát biểu sai:** "đánh dấu `final` làm method nhanh hơn vì JIT mới inline được". Sửa lại cho đúng.
8. **Đổi một dữ kiện:** lớp `Base` có `hi()` và lớp `Mixed extends Base implements Greeter`, với `Greeter` có default `hi()`. Phiên bản mới của thư viện xóa `hi()` khỏi `Base`. `new Mixed().hi()` giờ trả gì?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §7 · câu 4 → §7 · câu 5 → §6 · câu 6 → §7 · câu 7 → §5 · câu 8 → §6.

??? note "Đáp án"
    1. Dùng lại code thì ai cũng thấy; lời hứa "dùng lớp con ở mọi chỗ cần lớp cha đều chạy đúng" hay bị quên. Nó quan trọng hơn vì code gọi (viết theo kiểu cha) tin vào lời hứa đó; lớp con phá lời hứa thì code gọi sai mà không ai sửa code gọi.
    2. (1) cấp phát và đặt mọi field về 0/`null`; (2) gọi constructor `Child`, lệnh đầu tiên là `super()`; (3) khởi tạo field và chạy thân constructor `Parent`; (4) khởi tạo field `Child` rồi chạy phần còn lại. Method override chạy ở bước 3, trước bước 4, nên thấy `null` (lab J29: `items=null`).
    3. `HashSet.addAll` (từ `AbstractCollection`) gọi `add` cho từng phần tử; `add` được dispatch tới bản override, cộng thêm 1 mỗi lần, cộng với `c.size()` đã cộng ở `addAll`: 3 + 3 = 6 (lab J30). Bản composition gọi `addAll` của một `HashSet` riêng; `HashSet` đó gọi `add` của chính nó, không gọi bản của lớp bọc.
    4. `stack.push(1); stack.push(2); stack.add(0, 99);` rồi `pop` ba lần ra `2, 1, 99` (lab J30): phần tử 99 vào sau nhưng ra cuối cùng.
    5. `inherits unrelated defaults` (lab J30). Override `hi()` trong lớp, trong đó chọn rõ một bản bằng `A.super.hi()` hoặc viết hành vi mới.
    6. `added = 3`: `addAll` của lớp cha gọi `add` ba lần, mỗi lần được đếm một lần. Kết quả đúng chỉ nhờ `AbstractCollection.addAll` đang gọi `add`; nếu một phiên bản sau tối ưu `addAll` để không gọi `add` nữa, số đếm thành 0 mà code của bạn không đổi gì. (Suy luận từ lab J30 và `@implSpec` của `AbstractCollection`; lab chưa chạy biến thể này.)
    7. JIT inline được cả method không `final` nếu chỉ có một bản cài đặt đang nạp (CHA) hoặc nếu type profile thấy 1–2 lớp ([Polymorphism §4](polymorphism.md)). `final` là quyết định thiết kế: nó ngăn lớp con, và nhờ đó người viết không phải giữ bảo đảm self-use.
    8. `"Greeter.default"`: khi lớp và các lớp cha không còn `hi()`, default method của interface được dùng. Code của `Mixed` không đổi nhưng hành vi đổi. (Suy luận từ luật ở §6; lab J30 chỉ chạy ca `Base` có `hi()`.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (lớp cha gọi hay không gọi lại method của chính nó, lớp hay interface có method, có `final` hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (J29: lần chạy `t11-lab-2026-12-26-r18`; J30: lần chạy `t11-lab-2026-12-26-r21`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J29,J30
```

- **J29** in thứ tự khởi tạo (`ctor`) và bridge method (`bridge`).
- **J30** chạy `InheritLab` (đếm, `Stack`, `Properties`, Rectangle/Square, default method) rồi biên dịch `DefaultDiamond.java`, `WeakerAccess.java`, `OverrideTypo.java` và kiểm thông báo lỗi.

Tự thử thêm (chưa chạy trong lab): biến thể ở câu 6, và biến thể ở câu 8 (xóa `hi()` khỏi `Base`).

!!! note "Java 11 khác gì"
    Các luật kế thừa, thứ tự khởi tạo và default method giống hệt trên Java 11. Khác biệt duy nhất liên quan ở đây: `record` (luôn `final`) có từ Java 16 ([JEP 395](https://openjdk.org/jeps/395)), và `sealed` (chỉ cho một danh sách lớp con) từ Java 17 ([Sealed classes](../modern/sealed_classes.md)). Trên Java 11, cách gần nhất để giới hạn lớp con là constructor package-private.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [Polymorphism](polymorphism.md): JVM chọn method override thế nào, và chi phí của việc chọn.
- [Composition over Inheritance](composition.md): viết lại `CountingSet` bằng composition.
- [Abstraction](abstraction.md): abstract class hay interface.
- [SOLID](solid.md): nguyên lý Liskov là cách nói chính xác của lời hứa (2) ở §1.
