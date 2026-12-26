---
title: "Design Patterns – Behavioral (Hành vi)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1), JEP 441 (pattern matching cho switch), JEP 409 (sealed); Spring Framework 7.1 (application events); số đo lab J48, J49, J29, J10; khung \"Java 11 khác gì\""
source_count: 9
---

# Design Patterns – Behavioral (Hành vi)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Polymorphism](../oop/polymorphism.md), [Lambda](../core/lambda.md), [Sealed classes](../modern/sealed_classes.md) · Học tiếp: [Patterns với Java hiện đại](patterns_modern_java.md), [Enterprise patterns](patterns_enterprise.md).

**Bài này dành cho ai:** người viết logic nghiệp vụ có nhiều nhánh (tính phí, trạng thái đơn hàng, quy tắc duyệt), người dùng sự kiện trong Spring, và người cần chọn giữa visitor và `switch` trên sealed type.

**Học xong bạn làm được:**

1. Chọn đúng pattern cho bài toán "nhiều cách làm cùng một việc", "báo cho nhiều bên khi có chuyện", "trạng thái đổi theo quy tắc".
2. Tránh hai lỗi của observer: listener không bao giờ được giải phóng, và một listener lỗi làm hỏng cả luồng.
3. Giải thích vì sao sự kiện Spring mặc định chạy **đồng bộ** và hệ quả với giao dịch.

Nguồn: [JEP 441](https://openjdk.org/jeps/441), [JEP 409](https://openjdk.org/jeps/409), [Javadoc `SwitchBootstraps`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/runtime/SwitchBootstraps.html), [Spring: application events](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html), [Javadoc `Flow`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Flow.html). Số đo lấy từ lab **J48** (`docs/java/labs/java/BehavioralLab.java`) và **J49** (`docs/java/labs/c3app/src/main/java/lab/PatternsLab.java`, Spring Framework 7.1), lần chạy `t11-lab-2026-12-26-r30`.

<span id="what-behavioral-patterns-la-gi"></span>

## 1. Nhóm hành vi giải bài toán gì

Pattern cấu trúc trả lời "object nào chứa object nào". Pattern hành vi trả lời "**ai làm việc gì, và ai được báo**". Bảng dưới gom chúng theo câu hỏi thường gặp trong code nghiệp vụ:

| Câu hỏi trong code | Pattern | Dạng hiện đại trong Java |
|---|---|---|
| Có nhiều cách làm cùng một việc, chọn lúc chạy | Strategy | Lambda, `Map<Key, Strategy>`, bean theo tên |
| Khi có chuyện, báo cho nhiều bên không biết nhau | Observer | Sự kiện Spring, message broker |
| Khung xử lý cố định, vài bước thay đổi | Template method | Callback (`JdbcTemplate`), default method |
| Gói một yêu cầu để xếp hàng, ghi lại, hoàn tác | Command | Record + `Runnable`, message |
| Nhiều bên lần lượt xử lý hoặc từ chối | Chain of responsibility | Filter chain của servlet, Spring Security |
| Hành vi đổi theo trạng thái | State | Enum hoặc sealed type + `switch` |
| Thêm thao tác mới trên một cây kiểu cố định | Visitor | `switch` trên sealed type |
| Nhiều object nói chuyện qua một trung gian | Mediator | Event bus, `ApplicationEventPublisher` |
| Duyệt một tập không lộ cấu trúc bên trong | Iterator | `Iterable`, stream |

<span id="1-strategy"></span>
<span id="what"></span>
<span id="how"></span>
<span id="real-world"></span>

## 2. Strategy: một interface, nhiều cách làm

Strategy đặt mỗi cách làm sau một interface chung, để chỗ gọi chọn cách làm lúc chạy mà không có chuỗi `if/else` dài:

```java
interface FeePolicy { BigDecimal fee(Invoice inv); }

@Component("domestic") class DomesticFee implements FeePolicy { ... }
@Component("export")   class ExportFee   implements FeePolicy { ... }

@Service
class Billing {
    private final Map<String, FeePolicy> policies;      // Spring inject mọi bean FeePolicy theo tên bean
    Billing(Map<String, FeePolicy> policies) { this.policies = policies; }
    BigDecimal fee(Invoice inv) { return policies.get(inv.kind()).fee(inv); }
}
```

Interface chỉ có một method là một interface hàm, nên strategy đơn giản viết được bằng lambda ([Patterns với Java hiện đại §1](patterns_modern_java.md)). Chi phí gọi qua interface phụ thuộc số lớp cài đặt mà chỗ gọi gặp: từ 3 lớp trở lên, JIT không còn inline được ([Polymorphism](../oop/polymorphism.md), lab J29). Khác biệt này chỉ đáng kể trong vòng lặp nóng hàng chục triệu lần.

<span id="2-observer"></span>
<span id="what_1"></span>
<span id="how_1"></span>
<span id="push-vs-pull-model"></span>

## 3. Observer: ai giữ ai

Observer cho một nguồn sự kiện giữ **danh sách listener** và gọi từng cái khi có sự kiện. Nguồn không cần biết listener là ai. Có hai kiểu truyền dữ liệu: **push** (sự kiện mang sẵn dữ liệu) và **pull** (sự kiện chỉ báo "có thay đổi", listener tự đọc lại). Push dễ dùng; pull tránh gửi dữ liệu cũ khi listener xử lý chậm.

Cái giá ẩn của observer là **danh sách listener giữ tham chiếu mạnh tới listener**. Lab J48 cho 50 màn hình (mỗi cái giữ 256 KB) đăng ký `screen::onEvent` vào một bus:

| Thời điểm | Số màn hình còn sống sau GC |
|---|---|
| Ứng dụng bỏ hết tham chiếu tới màn hình | **50**: bus vẫn giữ chúng qua method reference |
| Đã gọi hủy đăng ký, nhưng vẫn giữ danh sách các "handle hủy" (lambda) | **50**: mỗi handle bắt giữ listener của nó |
| Hủy đăng ký và bỏ luôn các handle | 0 |

Rò bộ nhớ kiểu này hay gặp ở cache, bus nội bộ, listener đăng ký vào singleton.

Dùng `WeakReference` để bus không giữ listener là cách sửa nghe hợp lý nhưng sai theo kiểu khác. Lab J48: 50 màn hình **vẫn được ứng dụng giữ**, nhưng bus chỉ giữ yếu method reference `screen::onEvent`. Method reference là một object riêng, không ai giữ mạnh, nên bị GC thu: trước khi gọi GC chủ động chỉ còn 39/50 listener nhận được sự kiện, sau GC còn **0**. Cách đúng là hủy đăng ký tường minh: listener trả về một handle, gọi nó khi đối tượng hết vòng đời (`close()`, `@PreDestroy`).

**Một listener lỗi.** Lab J48 với vòng lặp đơn giản `for (l : listeners) l.accept(e)` và ba listener A, B (ném lỗi), C: chạy được **A, B**; C không bao giờ chạy, và publisher nhận exception. Muốn các listener độc lập thì bọc từng lời gọi trong `try/catch`, hoặc gửi bất đồng bộ.

<span id="modern-spring-applicationevent"></span>

**Sự kiện Spring chạy đồng bộ.** Lab J49 với `ApplicationContext.publishEvent` và ba `@EventListener` (`@Order` 1, 2, 3; listener thứ hai ném lỗi):

| Quan sát | Kết quả |
|---|---|
| Listener chạy trên thread nào | `main`: cùng thread với publisher |
| Listener chạy | `audit`, `email`; `stock` (thứ ba) **không chạy** |
| Publisher nhận gì | `IllegalStateException` của listener thứ hai |

Mặc định multicaster của Spring gọi lần lượt từng listener trên thread của publisher ([Spring: application events](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html)). Hệ quả thực tế:

- Listener chậm làm chậm request đã publish sự kiện.
- Listener lỗi làm hỏng request, và nếu publisher nằm trong giao dịch thì giao dịch đó rollback.
- Listener chạy **trước** khi giao dịch của publisher commit. Gửi email "đặt hàng thành công" trong một `@EventListener` có thể gửi cho một đơn hàng rồi bị rollback. Dùng `@TransactionalEventListener` (mặc định chạy sau commit) cho việc chỉ nên xảy ra khi dữ liệu đã chắc chắn, và `@Async` nếu không muốn chặn publisher.

!!! warning "Dễ nhầm"
    "Sự kiện là bất đồng bộ nên publisher không bị ảnh hưởng". Với Spring mặc định thì ngược lại: lab J49 cho thấy listener chạy trên cùng thread, exception của listener về thẳng tới publisher, và listener sau nó không chạy. Sự kiện trong một JVM chỉ là một lời gọi method gián tiếp; muốn tách rời thật thì cần `@Async` hoặc message broker ([Messaging](../core/messaging.md)).

<span id="3-template-method"></span>
<span id="what_2"></span>
<span id="how_2"></span>
<span id="real-world_1"></span>

## 4. Template method và callback

Template method đặt khung thuật toán trong lớp cha (`final`), và để vài bước cho lớp con ghi đè. Rủi ro lớn nhất là lớp cha gọi method có thể ghi đè **từ constructor**: lớp con chạy trước khi field của nó được khởi tạo ([Inheritance](../oop/inheritance.md), lab J29).

Spring chuộng biến thể **callback**: khung là một lớp có sẵn, phần thay đổi truyền vào dưới dạng interface hàm. `JdbcTemplate.query(sql, rowMapper)` lo mở kết nối, chạy câu lệnh, đóng tài nguyên; bạn chỉ đưa `RowMapper`. Cách này là strategy chứ không phải kế thừa, nên tránh được các vấn đề của lớp cha giòn ([Composition](../oop/composition.md)).

<span id="4-command"></span>
<span id="what_3"></span>
<span id="how_3"></span>
<span id="real-world_2"></span>

## 5. Command: gói một yêu cầu thành dữ liệu

Command biến "hãy làm X với tham số Y" thành một object. Khi yêu cầu là dữ liệu, bạn làm được những việc không làm được với một lời gọi method: **xếp hàng** (executor nhận `Runnable`), **ghi lại** (audit log), **gửi đi** (message), **làm lại** (retry), **hoàn tác** (nếu command biết cách đảo).

Trong Java hiện đại, command thường là một record (dữ liệu) cộng một handler (hành vi), và sealed interface liệt kê đủ các loại command ([Patterns với Java hiện đại §2](patterns_modern_java.md)). Khi command đi qua mạng, nó trở thành message, kèm các vấn đề mất và lặp ở [Messaging](../core/messaging.md): handler phải idempotent.

<span id="5-chain-of-responsibility"></span>
<span id="what_4"></span>
<span id="how_4"></span>
<span id="real-world_3"></span>

## 6. Chain of responsibility

Một chuỗi handler, mỗi handler hoặc xử lý rồi chuyển tiếp, hoặc dừng chuỗi. Ví dụ thật: filter chain của servlet, filter chain của Spring Security (xác thực, CSRF, phân quyền), interceptor của gRPC ([gRPC & Protobuf §8](../core/grpc_protobuf.md)).

Hai điều quyết định chuỗi đúng hay sai: **thứ tự** (kiểm quyền trước hay sau ghi log, như ở [Structural §3](structural.md)), và **ai dừng chuỗi** (một filter quên gọi `chain.doFilter` là request biến mất, không có lỗi nào).

<span id="6-state"></span>
<span id="what_5"></span>
<span id="how_5"></span>
<span id="real-world_4"></span>

## 7. State: trạng thái quyết định hành vi

Khi hành vi của một đơn hàng phụ thuộc trạng thái (nháp, đã gửi, đã thanh toán, đã hủy), chuỗi `if (status == ...)` rải khắp code làm bảng chuyển trạng thái không nằm ở đâu cả. Pattern state gom quy tắc chuyển trạng thái về một chỗ:

```java
enum OrderStatus {
    DRAFT     { OrderStatus submit() { return SUBMITTED; } },
    SUBMITTED { OrderStatus pay()    { return PAID; }   OrderStatus cancel() { return CANCELLED; } },
    PAID, CANCELLED;
    OrderStatus submit() { throw new IllegalStateException(this + " cannot submit"); }
    OrderStatus pay()    { throw new IllegalStateException(this + " cannot pay"); }
    OrderStatus cancel() { throw new IllegalStateException(this + " cannot cancel"); }
}
```

Enum hợp khi trạng thái không mang dữ liệu riêng. Khi mỗi trạng thái mang dữ liệu khác nhau (`Paid(Instant at, String txId)`), dùng sealed interface + record ([Patterns với Java hiện đại §5](patterns_modern_java.md)). Lưu trạng thái xuống database bằng **tên**, không bằng thứ tự (ordinal): chèn hằng mới vào giữa enum làm thứ tự cũ đọc ra sai ([Enums](../core/enums.md)).

<span id="7-visitor"></span>
<span id="what_6"></span>
<span id="how_6"></span>
<span id="real-world_5"></span>

## 8. Visitor hay `switch` trên sealed type

Visitor cho phép thêm thao tác mới (tính thuế, xuất XML) trên một cây kiểu cố định mà không sửa từng lớp, bằng "double dispatch": mỗi lớp có `accept(visitor)` gọi lại `visitor.visit(this)`. Code dài, và thêm một kiểu mới buộc sửa mọi visitor.

Từ JDK 21, `switch` có pattern trên sealed interface làm cùng việc ngắn hơn, và trình biên dịch **kiểm đủ các trường hợp** ([JEP 441](https://openjdk.org/jeps/441), [JEP 409](https://openjdk.org/jeps/409)): thêm một kiểu vào `permits` là mọi `switch` thiếu nhánh không biên dịch được ([Pattern matching](../modern/pattern_matching.md), lab J19).

Bên dưới, javac biên dịch `switch` pattern thành một lệnh `invokedynamic` tới `SwitchBootstraps.typeSwitch` (lab J48: `javap` thấy lệnh này), tức là việc chọn nhánh được quyết định lúc chạy ([Javadoc `SwitchBootstraps`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/runtime/SwitchBootstraps.html)). Lab J48 so `switch` trên 8 record với gọi method ảo, nanosecond cho mỗi phần tử:

| Dữ liệu | `switch` | Gọi method ảo |
|---|---|---|
| Toàn bộ là kiểu ở nhánh đầu | 0,32 | 1,32 |
| Toàn bộ là kiểu ở nhánh cuối | 1,14 | 1,15 |
| Trộn ngẫu nhiên 8 kiểu | 7,49 | 11,65 |

Ba điều đọc được, với lưu ý đây là đo đồng hồ một lần, không phải JMH: nhánh càng về sau càng tốn hơn khi dữ liệu chỉ có một kiểu (0,32 so với 1,14); khi dữ liệu trộn nhiều kiểu thì cả hai đều chậm hẳn (dự đoán nhánh sai, chỗ gọi đa hình) và `switch` không chậm hơn method ảo. Cột "gọi method ảo" không phải phép đo sạch cho lời gọi một lớp: sáu ca chạy lần lượt qua cùng một method đo trong cùng JVM, nên profile của JIT từ ca trước ảnh hưởng ca sau, và 1,32 ns ở đây cao hơn hẳn 0,6–0,8 ns mà lab J29 đo cho lời gọi đã inline (J29 chạy mỗi ca một JVM riêng). Trong code nghiệp vụ, chọn theo **độ rõ và kiểm tra lúc biên dịch**, không theo vài nanosecond.

<span id="8-mediator"></span>
<span id="what_7"></span>
<span id="how_7"></span>
<span id="real-world_6"></span>

## 9. Mediator và iterator

**Mediator** cho nhiều object nói chuyện qua một trung gian thay vì gọi thẳng nhau. `ApplicationEventPublisher` của Spring là một mediator: module đặt hàng publish `OrderPlaced`, module kho và module email lắng nghe, ba module không phụ thuộc nhau lúc biên dịch. Cái giá: luồng điều khiển khó lần theo hơn (ai xử lý sự kiện này?), và mọi hệ quả của §3 về đồng bộ và giao dịch.

<span id="9-iterator"></span>
<span id="what_8"></span>
<span id="how_8"></span>

**Iterator** cho duyệt một tập mà không lộ cấu trúc bên trong. Iterator của các collection trong `java.util` là **fail-fast**: sửa collection trong lúc duyệt bằng cách khác `iterator.remove()` thường ném `ConcurrentModificationException`, nhưng không được bảo đảm. Có trường hợp vòng lặp kết thúc lặng lẽ và bỏ sót phần tử ([Collections internals](../core/collections_internals.md), lab J10).

<span id="compare-behavioral-patterns"></span>
<span id="real-world-production-summary"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Danh sách listener giữ tham chiếu mạnh | Mô hình observer | Listener không biến mất bất ngờ | Quên hủy đăng ký là rò bộ nhớ (lab J48: 50/50) |
| Listener giữ yếu | `WeakReference` | Không rò | Lambda và method reference bị thu ngay (lab J48: còn 0) |
| Sự kiện Spring đồng bộ | Tài liệu Spring | Thứ tự rõ, cùng giao dịch, dễ debug | Listener chậm hay lỗi làm hỏng publisher (lab J49) |
| `switch` pattern qua `typeSwitch` | JEP 441, `SwitchBootstraps` | Kiểm đủ nhánh lúc biên dịch, code ngắn | Nhánh sau tốn hơn nhánh trước khi dữ liệu chỉ một kiểu (lab J48) |
| Callback thay cho kế thừa | Spring `JdbcTemplate` | Không dính vào chi tiết lớp cha | Thêm một interface hàm cho mỗi điểm mở rộng |

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Heap tăng dần, heap dump thấy listener cũ | Listener không hủy đăng ký, hoặc handle hủy bị giữ | Lab J48; tìm đường từ GC root tới listener |
| Listener thỉnh thoảng không nhận sự kiện | Bus giữ yếu lambda hay method reference | Lab J48; hủy đăng ký tường minh |
| Một listener lỗi làm hỏng request | Sự kiện Spring đồng bộ | Lab J49; `try/catch` trong listener, `@Async`, hoặc `@TransactionalEventListener` |
| Email gửi cho đơn hàng đã rollback | `@EventListener` chạy trước commit | Lab J49 (cùng thread); dùng `@TransactionalEventListener` |
| Request chậm khi có listener nặng | Listener chạy trên thread của publisher | Lab J49; thread dump |
| Thêm kiểu mới mà quên xử lý ở một chỗ | Visitor hay `if/instanceof` không kiểm đủ | Chuyển sang `switch` trên sealed type (lab J19) |
| Trạng thái đọc từ DB bị lệch sau khi thêm hằng enum | Lưu enum bằng thứ tự | [Enums](../core/enums.md); lưu bằng tên |
| `ConcurrentModificationException` hoặc bỏ sót phần tử | Sửa collection trong lúc duyệt | Lab J10; `removeIf` hoặc `iterator.remove()` |

## 12. Tự giải thích theo Feynman

1. Strategy và state đều là "một interface, nhiều cài đặt". Khác nhau ở chỗ ai chọn cài đặt và khi nào?
2. Vì sao 50 màn hình trong lab J48 vẫn sống sau khi ứng dụng bỏ hết tham chiếu tới chúng?
3. Vì sao chuyển bus sang `WeakReference` làm listener biến mất dù màn hình vẫn còn?
4. Sự kiện Spring mặc định chạy trên thread nào? Hệ quả với giao dịch của publisher là gì?
5. Khi nào `switch` trên sealed type tốt hơn visitor? Lý do chính có phải là tốc độ không?
6. **Dự đoán (chưa chạy trong lab):** trong lab J49, thêm `@Async` cho listener thứ hai và bật `@EnableAsync`. Thứ tự chạy, thread và exception publisher nhận thay đổi thế nào?
7. **Phát biểu sai:** "Iterator của `ArrayList` luôn ném `ConcurrentModificationException` khi collection bị sửa trong lúc duyệt". Sửa lại.
8. **Đổi một dữ kiện:** trong lab J48, chuyển kiểu `S7` lên làm nhánh đầu tiên của `switch`. Dòng "toàn bộ là kiểu ở nhánh cuối" (vẫn dùng dữ liệu `S7`) thay đổi thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §2, §7 · câu 2 → §3 · câu 3 → §3 · câu 4 → §3 · câu 5 → §8 · câu 6 → §3 · câu 7 → §9 · câu 8 → §8.

??? note "Đáp án"
    1. Strategy: chỗ gọi (hoặc cấu hình) chọn cài đặt từ bên ngoài, thường một lần cho mỗi lời gọi. State: object tự đổi cài đặt của chính nó khi trạng thái chuyển, theo quy tắc chuyển trạng thái nằm bên trong.
    2. Bus giữ method reference `screen::onEvent`, và method reference giữ tham chiếu tới màn hình. Còn đường từ bus tới màn hình thì GC không thu được (lab J48: 50/50 sống). Kể cả các handle hủy, nếu còn bị giữ, cũng giữ listener.
    3. `screen::onEvent` tạo một object mới mà chỉ bus giữ, và giữ yếu. Màn hình được ứng dụng giữ, nhưng object method reference thì không ai giữ mạnh, nên GC thu nó (lab J48: 39/50 nhận được trước khi gọi GC, 0 sau GC).
    4. Trên thread của publisher (lab J49: `main`). Listener chạy bên trong giao dịch của publisher, trước khi commit; exception của listener về tới publisher và có thể làm giao dịch rollback; listener chậm làm request chậm.
    5. Khi tập kiểu cố định (sealed) và thường thêm thao tác mới: `switch` ngắn hơn và trình biên dịch kiểm đủ nhánh. Lý do chính là độ rõ và kiểm tra lúc biên dịch; lab J48 cho thấy khác biệt tốc độ chỉ vài nanosecond và không nhất quán theo một hướng.
    6. Listener thứ hai chạy trên thread của executor bất đồng bộ; publisher không nhận exception của nó nữa (exception đi tới `AsyncUncaughtExceptionHandler`, mặc định chỉ ghi log), và listener thứ ba vẫn chạy trên thread của publisher. Thứ tự giữa listener hai và ba không còn bảo đảm. (Suy luận từ tài liệu Spring về `@Async`; lab J49 chỉ chạy cấu hình mặc định.)
    7. Fail-fast chỉ là cố gắng, không phải cam kết: có trường hợp vòng lặp kết thúc mà không ném gì và bỏ sót phần tử, ví dụ xóa phần tử áp chót (lab J10). Đừng dựa vào exception để phát hiện lỗi; dùng `removeIf` hoặc `iterator.remove()`.
    8. Dòng đó sẽ nhanh gần như dòng "nhánh đầu" (khoảng 0,3 ns thay vì 1,1 ns), vì kiểu được kiểm đầu tiên giờ chính là kiểu của dữ liệu. (Suy luận từ việc chi phí tăng theo vị trí nhánh ở lab J48; lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (tham chiếu mạnh hay yếu, đồng bộ hay `@Async`, vị trí nhánh) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r30`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J48,J49
```

`BehavioralLab` đếm màn hình còn sống bằng `WeakReference` sau ba lần `System.gc()`, và đo `switch` so với method ảo bằng đồng hồ trong vòng thứ sáu sau khi JIT đã khởi động; runner chạy thêm `javap` để thấy lệnh `typeSwitch`. `PatternsLab` dựng một `AnnotationConfigApplicationContext` thật của Spring Framework 7.1 với ba `@EventListener`.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; `@TransactionalEventListener` với một giao dịch thật bị rollback.

!!! note "Java 11 khác gì"
    Strategy, observer, command, chain, iterator và sự kiện Spring giống nhau trên Java 11. Khác biệt nằm ở §7–§8: sealed interface (JDK 17) và `switch` có pattern (JDK 21) không có trên Java 11, nên visitor hoặc chuỗi `instanceof` vẫn là cách chính, và trình biên dịch không kiểm đủ nhánh cho bạn. Record để làm command hay trạng thái mang dữ liệu cần JDK 16.

## 14. Học tiếp

- [Patterns với Java hiện đại](patterns_modern_java.md): lambda, record, sealed type thay đổi strategy, command, visitor, state.
- [Enterprise patterns](patterns_enterprise.md): saga, outbox và circuit breaker.
- [Messaging](../core/messaging.md): khi observer và command phải đi qua mạng.
- [Anti-patterns](antipatterns.md): các lỗi lặp lại quanh những pattern này.
