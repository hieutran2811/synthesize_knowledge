---
title: "SOLID Principles"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Liskov & Wing 1994; R. C. Martin, Principles of OOD; JDK 21 API (Collection optional operations, Stack, Properties, Arrays.asList); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J22, J29, J30; khung \"Java 11 khác gì\""
source_count: 3
---

# SOLID Principles

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Polymorphism](polymorphism.md), [Composition over Inheritance](composition.md) · Học tiếp: [Design patterns: Behavioral](../patterns/behavioral.md), [Anti-patterns](../patterns/antipatterns.md).

**Bài này dành cho ai:** người đã thuộc năm chữ cái S-O-L-I-D nhưng khó trả lời "đoạn code này vi phạm nguyên lý nào, và sửa thì được gì, mất gì".

**Học xong bạn làm được:**

1. Nhận ra từng vi phạm qua **triệu chứng** cụ thể trong code (một lớp đổi vì nhiều lý do, một chuỗi `if instanceof`, một lớp con ném `UnsupportedOperationException`...).
2. Kiểm nguyên lý Liskov bằng test chạy được, không chỉ bằng cảm giác.
3. Biết khi nào **không** áp dụng một nguyên lý, vì cái giá lớn hơn cái được.

Nguồn: R. C. Martin, [The Principles of OOD](http://butunclebob.com/ArticleS.UncleBob.PrinciplesOfOod) (nơi năm nguyên lý được gom lại); B. Liskov và J. Wing, [A Behavioral Notion of Subtyping](https://www.cs.cmu.edu/~wing/publications/LiskovWing94.pdf) (1994, định nghĩa chính xác của "L"); javadoc [`Collection`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Collection.html) (các "optional operation"). Số đo lấy từ lab **J30** (lần chạy `t11-lab-2026-12-26-r21`), **J22** và **J29**.

<span id="what-solid-la-gi"></span>

## 1. SOLID là năm cách giảm chi phí thay đổi

Mỗi nguyên lý trả lời một câu hỏi: **khi yêu cầu thay đổi, bao nhiêu chỗ trong code phải sửa, và sửa có làm hỏng chỗ khác không?**

| Chữ | Nguyên lý | Một câu | Triệu chứng khi vi phạm |
|---|---|---|---|
| S | Single Responsibility | Một lớp chỉ có một lý do để thay đổi | Một lớp bị sửa bởi nhiều yêu cầu không liên quan |
| O | Open/Closed | Thêm hành vi bằng code mới, không sửa code đã chạy | Thêm một loại mới phải sửa nhiều `if/switch` rải rác |
| L | Liskov Substitution | Lớp con dùng được ở mọi chỗ cần lớp cha | Lớp con ném lỗi hoặc làm sai ở chỗ lớp cha chạy đúng |
| I | Interface Segregation | Người dùng không phải phụ thuộc vào method họ không dùng | Lớp cài đặt có nhiều method `throw new UnsupportedOperationException()` |
| D | Dependency Inversion | Logic chính phụ thuộc vào hợp đồng, không vào chi tiết | Không test được logic nghiệp vụ nếu không có database thật |

Đây là **kinh nghiệm thiết kế**, không phải luật. Mỗi nguyên lý có cái giá (thêm lớp, thêm interface, thêm một bước đọc), và đáng trả khi phần đó của hệ thống thật sự thay đổi thường xuyên.

<span id="s-single-responsibility-principle-srp"></span>
<span id="what"></span>
<span id="how-nhan-biet-vi-pham-srp"></span>
<span id="how-cohesion-la-thuoc-o"></span>
<span id="real-world-usage"></span>

## 2. S: một lý do để thay đổi

"Một trách nhiệm" dễ hiểu sai thành "một method" hay "làm một việc nhỏ". Định nghĩa của Martin là **một lý do để thay đổi**, tức một nguồn yêu cầu: một phòng ban, một quy định, một hệ thống bên ngoài.

```java
class InvoiceService {
    Money total(Invoice i) { ... }          // đổi khi quy tắc tính thuế đổi (phòng kế toán)
    String renderPdf(Invoice i) { ... }     // đổi khi mẫu in đổi (phòng marketing)
    void save(Invoice i) { ... }            // đổi khi schema database đổi (đội hạ tầng)
}
```

Ba nguồn yêu cầu, ba lý do để sửa cùng một file, và một thay đổi mẫu in có thể vô tình làm hỏng phép tính thuế. Tách thành `InvoiceCalculator`, `InvoicePdfRenderer`, `InvoiceRepository`.

**Cách nhận biết:** nhìn lịch sử git. Một lớp mà các commit sửa nó đến từ nhiều yêu cầu không liên quan là ứng viên tách. Một thước đo gần đúng là **độ kết dính** (cohesion): các method của lớp có dùng chung các field không. Nếu chia được các field thành hai nhóm mà mỗi nhóm chỉ do một nhóm method dùng, lớp đó đang chứa hai lớp.

**Đừng tách quá tay:** một lớp 40 dòng chỉ đổi vì một lý do thì không cần chia nhỏ hơn.

<span id="o-openclosed-principle-ocp"></span>
<span id="what_1"></span>
<span id="how-vi-pham-ocp"></span>
<span id="how-co-che-at-ocp"></span>
<span id="real-world-usage_1"></span>

## 3. O: mở để thêm, đóng để sửa

Muốn thêm hình thức thanh toán mới mà không sửa code tính phí đã chạy ổn:

```java
// Vi phạm: thêm loại mới phải sửa method này (và mọi switch tương tự)
Money fee(Payment p) {
    switch (p.type()) { case CARD: ...; case BANK: ...; default: throw ... }
}

// Theo OCP: mỗi loại là một object cài hợp đồng; thêm loại = thêm lớp
interface FeeRule { Money fee(Payment p); }
Map<PaymentType, FeeRule> rules;        // đăng ký lúc khởi động
```

Cơ chế đạt OCP là **đa hình**: code gọi phụ thuộc vào hợp đồng, phần cài đặt thêm vào sau ([Polymorphism](polymorphism.md)).

**Giới hạn quan trọng:** không thiết kế nào "đóng" với mọi loại thay đổi. Override làm việc thêm **loại** rẻ nhưng thêm **thao tác** đắt (phải sửa mọi lớp); `switch` trên sealed type thì ngược lại, và trình biên dịch nhắc bạn mọi chỗ cần sửa ([Polymorphism §6](polymorphism.md), [Sealed classes](../modern/sealed_classes.md)). Áp dụng OCP nghĩa là **đoán hướng thay đổi** và làm hướng đó rẻ. Đoán sai thì bạn có thêm interface mà không ai cài thêm.

<span id="l-liskov-substitution-principle-lsp"></span>
<span id="what_2"></span>
<span id="how-vi-pham-lsp-noi-tieng-rectanglesquare"></span>

## 4. L: lớp con phải giữ lời hứa của lớp cha

Liskov và Wing định nghĩa: kiểu con S thay được kiểu cha T nếu **mọi tính chất chứng minh được cho object kiểu T cũng đúng cho object kiểu S**. Nói cách khác, code viết theo T không thể phân biệt được đang nhận một S.

**Lab J30**, ví dụ kinh điển:

```java
static int resize(Rectangle r) { r.setWidth(5); r.setHeight(4); return r.area(); }   // người gọi mong 20
```

```text
liskov|rectangle_area=20|square_area=16
```

`Square` giữ ràng buộc của nó (hai cạnh bằng nhau) bằng cách đổi cả hai cạnh trong mỗi setter. Kết quả: `resize` nhận `Square` cho 16. Trong toán học, hình vuông **là** hình chữ nhật; trong code có setter, không phải, vì lời hứa "đổi chiều rộng không đổi chiều cao" của `Rectangle` không còn đúng.

Cách sửa không phải là thêm `if (r instanceof Square)` vào `resize` (đó là vi phạm OCP). Cách sửa là bỏ quan hệ kế thừa: làm cả hai bất biến (không có setter, "đổi kích thước" trả object mới), hoặc để cả hai cùng cài một interface `Shape` chỉ có `area()`.

<span id="how-quy-tac-lsp-contract"></span>

### 4.1 Bốn quy tắc kiểm được

Lớp con giữ lời hứa khi:

1. **Không đòi hỏi nhiều hơn** (điều kiện trước không chặt hơn): method cha nhận mọi số dương thì method con không được chỉ nhận số chẵn.
2. **Không cho ít hơn** (điều kiện sau không lỏng hơn): method cha hứa trả list không rỗng thì method con cũng vậy.
3. **Giữ ràng buộc** (invariant) của lớp cha.
4. **Không ném loại lỗi mới** mà người gọi lớp cha không lường trước. Java kiểm được một phần cho checked exception (method override không được khai báo checked exception rộng hơn); unchecked exception thì không.

!!! warning "Dễ nhầm"
    "Code biên dịch được thì lớp con thay được lớp cha." Không: javac chỉ kiểm **chữ ký** (tên, kiểu tham số, kiểu trả về, checked exception). Nó không kiểm **hành vi**. `Square` biên dịch hoàn hảo và vẫn phá `resize` (lab J30). Liskov là về hành vi, nên phải kiểm bằng test.

### 4.2 Chính JDK đánh đổi Liskov có chủ ý

- `List.of(...)` và `Collections.unmodifiableList(...)` cài interface `List` nhưng ném `UnsupportedOperationException` khi `add`. `Arrays.asList` cho `set` nhưng không cho `add` (lab J22, [Collections §3](../core/collections.md)). Javadoc của `Collection` gọi các method này là **optional operation**: hợp đồng của `List` tự nói "`add` có thể không được hỗ trợ". Đây là đánh đổi có chủ ý để không phải có hai interface `List` và `ReadOnlyList`, và cái giá là lỗi chỉ lộ ra lúc chạy.
- `Stack` và `Properties` thì là sai thật (lab J30, [Inheritance §7](inheritance.md)): chúng mở những thao tác phá ý nghĩa của chính chúng.

<span id="how-test-lsp"></span>

### 4.3 Kiểm Liskov bằng một bộ test dùng chung

Viết test cho **hợp đồng** một lần, rồi chạy nó trên mọi lớp cài đặt:

```java
abstract class ShapeContractTest {
    abstract Rectangle create();
    @Test void widthDoesNotChangeHeight() {
        Rectangle r = create(); r.setHeight(4); r.setWidth(5);
        assertEquals(4, r.height());
    }
}
class RectangleTest extends ShapeContractTest { Rectangle create() { return new Rectangle(); } }
class SquareTest extends ShapeContractTest { Rectangle create() { return new Square(); } }   // fail: phát hiện vi phạm
```

Mọi lớp mới cài `Rectangle` chỉ cần thêm một lớp test vài dòng ([Testing](../core/testing.md)).

<span id="i-interface-segregation-principle-isp"></span>
<span id="what_3"></span>
<span id="how-vi-pham-isp"></span>
<span id="how-role-interface"></span>
<span id="real-world-usage_2"></span>

## 5. I: interface nhỏ theo vai trò

Một interface `Printer` có `print`, `scan`, `fax`. Máy in rẻ chỉ in được, nên lớp của nó phải cài `scan` và `fax` bằng cách ném lỗi; mọi người dùng `Printer` chỉ để in cũng bị kéo theo phụ thuộc vào `scan` và `fax`.

Cách sửa: tách theo **vai trò** người dùng cần: `Printing`, `Scanning`. Máy đa năng cài cả hai. Một method chỉ cần in thì nhận `Printing`.

JDK có ví dụ tốt và ví dụ đánh đổi:

- Tốt: `Iterable` chỉ có `iterator()` (và default `forEach`); vòng lặp `for-each` chỉ cần đúng chừng đó. Các functional interface trong `java.util.function` mỗi cái một method.
- Đánh đổi: `Collection` gộp đọc và ghi vào một interface, nên mới cần các "optional operation" ở §4.2. Nếu tách `ReadableCollection` và `MutableCollection`, sẽ có thêm nhiều kiểu cho người học.

Dấu hiệu vi phạm ISP: lớp cài đặt có method rỗng hoặc ném `UnsupportedOperationException`, và lớp test phải mock nhiều method không liên quan.

<span id="d-dependency-inversion-principle-dip"></span>
<span id="what_4"></span>
<span id="how-vi-pham-dip"></span>
<span id="how-ioc-container-spring"></span>

## 6. D: logic chính không phụ thuộc vào chi tiết

```java
// Vi phạm: logic nghiệp vụ tự tạo chi tiết hạ tầng
class OrderService {
    private final JdbcOrderDao dao = new JdbcOrderDao("jdbc:sqlserver://...");
}

// Theo DIP: logic phụ thuộc hợp đồng của chính nó; chi tiết được truyền vào
class OrderService {
    private final OrderRepository repo;              // interface do tầng nghiệp vụ định nghĩa
    OrderService(OrderRepository repo) { this.repo = repo; }
}
```

Chữ "đảo ngược" nằm ở chỗ **ai sở hữu interface**: `OrderRepository` thuộc tầng nghiệp vụ, và tầng hạ tầng (JDBC, JPA) cài theo nó. Mũi tên phụ thuộc trong mã nguồn chỉ từ hạ tầng vào nghiệp vụ, ngược với chiều gọi lúc chạy.

Lợi ích đo được ngay: test `OrderService` bằng một repository trong bộ nhớ, không cần database. Spring là công cụ ráp các object theo cách này (constructor injection), nhưng DIP là quyết định về **hướng phụ thuộc**, không phải về việc dùng framework.

**Không cần DIP** cho thứ ổn định và không có tác dụng phụ: không ai tạo interface cho `String` hay `LocalDate`.

<span id="why-tai-sao-can-solid"></span>
<span id="compare-solid-ap-dung-theo-muc-o"></span>
<span id="trade-offs"></span>

## 7. Áp dụng tới mức nào

| Nguyên lý | Đáng áp dụng khi | Cái giá | Dấu hiệu làm quá tay |
|---|---|---|---|
| S | Lớp bị sửa bởi nhiều nguồn yêu cầu | Thêm lớp, thêm bước tìm code | Lớp chỉ vài dòng, mỗi lớp gọi đúng một lớp khác |
| O | Hướng thay đổi đã rõ (thêm loại thanh toán mỗi quý) | Thêm interface, thêm chỗ đăng ký | Interface chỉ một cài đặt sau nhiều năm |
| L | Luôn, khi đã dùng kế thừa | Đôi khi phải bỏ kế thừa | (Không có: vi phạm L luôn là lỗi tiềm ẩn) |
| I | Interface có nhiều nhóm người dùng khác nhau | Nhiều interface nhỏ | Mỗi method một interface khi chỉ có một người dùng |
| D | Logic nghiệp vụ gọi hạ tầng (DB, HTTP, hàng đợi) | Một interface và một bước ráp | Interface cho cả lớp tiện ích thuần |

Chi phí lúc chạy của thêm interface gần như bằng 0 khi chỗ gọi chỉ thấy 1–2 lớp (lab J29, [Polymorphism §4](polymorphism.md)). Cái giá thật là **chi phí đọc hiểu**: mỗi lớp trung gian là một bước nhảy khi lần theo code.

### 7.1 Vì sao thiết kế như vậy

| Nguyên tắc | Ràng buộc nó giải | Được gì | Chi phí chuyển sang đâu |
|---|---|---|---|
| S | Nhiều nguồn yêu cầu cùng sửa một lớp | Thay đổi khu trú, ít xung đột khi nhiều người cùng sửa | Nhiều lớp nhỏ, phải biết tìm đúng chỗ |
| O | Thêm loại mới diễn ra thường xuyên | Thêm lớp mới thay vì sửa code đã chạy | Thêm thao tác mới lại đắt; sealed + `switch` đánh đổi theo hướng ngược lại (§3) |
| L | Bên gọi chỉ biết kiểu cha | Thay lớp con không làm hỏng bên gọi | Hợp đồng phải viết kỹ; JDK chấp nhận vi phạm có chủ ý để giữ một interface `List` (§4.2) |
| I | Nhiều nhóm người dùng chung một interface | Không ai bị kéo vào method mình không dùng | Nhiều interface hơn để đặt tên và tìm |
| D | Logic chính bị trói vào hạ tầng | Test bằng bản giả, đổi hạ tầng không sửa nghiệp vụ | Thêm một tầng interface; quá tay thành interface chỉ có một cài đặt (§7) |

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên lý | Hướng sửa |
|---|---|---|
| Một file bị sửa trong mọi sprint, bởi các yêu cầu không liên quan | S | Tách theo nguồn yêu cầu |
| Thêm một loại mới phải sửa nhiều `switch`/`if instanceof` | O | Override hoặc map đăng ký; hoặc sealed + `switch` để trình biên dịch nhắc |
| Lớp con ném `UnsupportedOperationException` hoặc cho kết quả khác ở chỗ lớp cha đúng | L | Bỏ kế thừa; chạy test hợp đồng chung (§4.3) |
| Lớp cài đặt có method rỗng; mock phải giả nhiều method không liên quan | I | Tách interface theo vai trò |
| Không test được logic mà không có database/HTTP thật | D | Interface do tầng nghiệp vụ sở hữu, truyền vào qua constructor |

## 9. Tự giải thích theo Feynman

1. Năm nguyên lý cùng trả lời một câu hỏi. Đó là câu hỏi gì?
2. "Một lý do để thay đổi" khác "làm một việc nhỏ" thế nào? Dùng ví dụ `InvoiceService`.
3. Lab J30: vì sao `Square` biên dịch được mà vẫn vi phạm Liskov? Kể hai cách sửa không dùng `instanceof`.
4. Vì sao không thiết kế nào "đóng" với mọi thay đổi? Liên hệ với override và sealed `switch`.
5. Trong DIP, cái gì bị "đảo ngược"?
6. **Dự đoán (chưa chạy trong lab):** chạy bộ test hợp đồng ở §4.3 với một lớp `ImmutableRectangle` không có setter (thay đổi kích thước trả object mới) sau khi sửa test cho phù hợp. Có lớp nào fail không, và vì sao `Square` bất biến không còn vi phạm?
7. **Phát biểu sai:** "`List.of` vi phạm Liskov nên là thiết kế sai của JDK". Sửa lại cho chính xác.
8. **Đổi một dữ kiện:** một interface `Printer` chỉ có đúng một người dùng (một method gửi bản in) và một lớp cài đặt. Có nên tách theo ISP không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §4 · câu 4 → §3 · câu 5 → §6 · câu 6 → §4, §4.3 · câu 7 → §4.2 · câu 8 → §5, §7.

??? note "Đáp án"
    1. "Khi yêu cầu thay đổi, bao nhiêu chỗ phải sửa, và sửa có làm hỏng chỗ khác không?" (Định nghĩa ở §1, không phải số đo.)
    2. "Một lý do để thay đổi" là một nguồn yêu cầu. `InvoiceService` có ba method đều "nhỏ", nhưng đổi theo ba nguồn (kế toán, marketing, hạ tầng), nên có ba lý do và nên tách. (Lập luận từ §2, không đo.)
    3. javac chỉ kiểm chữ ký; `Square` có đúng chữ ký của `Rectangle` nhưng phá lời hứa "đổi chiều rộng không đổi chiều cao" (lab J30: 16 thay vì 20). Sửa: làm cả hai bất biến (thay kích thước trả object mới), hoặc để hai lớp cùng cài `Shape` chỉ có `area()` thay vì kế thừa nhau.
    4. Mọi thiết kế làm một hướng thay đổi rẻ và hướng kia đắt: override rẻ cho thêm loại, đắt cho thêm thao tác; sealed `switch` ngược lại. OCP là chọn hướng dự đoán sẽ thay đổi nhiều. (Lập luận từ §3, không đo.)
    5. Hướng của phụ thuộc trong mã nguồn: interface thuộc tầng nghiệp vụ, tầng hạ tầng cài theo nó, nên mã nguồn hạ tầng phụ thuộc vào nghiệp vụ, ngược chiều gọi lúc chạy.
    6. Không fail: không còn setter, nên không còn lời hứa "đổi một cạnh không đổi cạnh kia" để phá. `Square` bất biến chỉ hứa những gì nó giữ được (diện tích, hai cạnh bằng nhau), và một `Square` là một hình chữ nhật hợp lệ về mặt giá trị. (Suy luận từ định nghĩa Liskov–Wing; lab chưa chạy bộ test này.)
    7. `List.of` dựa vào hợp đồng của `Collection`, nơi `add` được ghi là "optional operation" có thể ném `UnsupportedOperationException`. Vì vậy nó không phá lời hứa đã viết; nó dời lỗi sang lúc chạy để đổi lấy một interface `List` duy nhất. Đây là đánh đổi có chủ ý, khác với `Stack`/`Properties`. (Đọc từ Javadoc `Collection.add`, §4.2; không đo.)
    8. Không: ISP giải quyết việc nhiều nhóm người dùng bị kéo vào method họ không dùng. Một người dùng, một cài đặt thì tách chỉ thêm file (§7, cột "làm quá tay"). (Lập luận từ §5 và §7, không đo.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số nguồn yêu cầu, có setter hay bất biến, số người dùng của interface) và dự đoán kết luận thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r21`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J30
```

Dòng `liskov` là ví dụ Rectangle/Square; dòng `stack` và `properties` là hai vi phạm trong JDK.

Tự thử thêm (chưa chạy trong lab): viết bộ test hợp đồng ở §4.3 cho `Rectangle`, `Square` và biến thể bất biến ở câu 6.

!!! note "Java 11 khác gì"
    SOLID không phụ thuộc phiên bản. Hai công cụ mới giúp áp dụng dễ hơn: `record` (Java 16) làm value object bất biến, tránh loại vi phạm Liskov do setter; `sealed` + `switch` có kiểm tra đầy đủ (Java 17/21) cho hướng "thêm thao tác" của OCP mà trình biên dịch nhắc khi thiếu ([Sealed classes](../modern/sealed_classes.md)).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Design patterns: Behavioral](../patterns/behavioral.md): Strategy, Template Method, Observer là các cách cụ thể đạt O và D.
- [Anti-patterns](../patterns/antipatterns.md): God class (vi phạm S), interface "phòng xa" (O và D làm quá tay).
- [Testing](../core/testing.md): test hợp đồng chung cho Liskov.
