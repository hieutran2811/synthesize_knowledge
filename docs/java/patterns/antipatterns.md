---
title: "Anti-patterns trong Java"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1); Spring Framework và Spring Data JPA theo Spring Boot 4.2.1; số đo lab J50, J9, J12, J20, J21, J25, J31, J46, J49; khung \"Java 11 khác gì\""
source_count: 10
---

# Anti-patterns trong Java

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Creational](creational.md), [Behavioral](behavioral.md), [Concurrency](../core/concurrency.md) · Học tiếp: [Enterprise patterns](patterns_enterprise.md), [Performance tuning](../core/performance_tuning.md).

**Bài này dành cho ai:** người review code, người tiếp quản một codebase cũ và cần biết chỗ nào đáng sửa trước, và người muốn giải thích cho đồng đội "vì sao cách này có hại" bằng con số thay vì bằng cảm giác.

**Học xong bạn làm được:**

1. Nhận ra 13 anti-pattern hay gặp qua dấu hiệu cụ thể trong code.
2. Nói được thiệt hại của mỗi cái, phần lớn kèm số đo lab.
3. Chọn cách sửa đúng mức, không thay một anti-pattern bằng một cái khác.

Nguồn: [Fowler: Anemic Domain Model](https://martinfowler.com/bliki/AnemicDomainModel.html), [Fowler: Inversion of Control và Service Locator](https://martinfowler.com/articles/injection.html), [Javadoc `Object`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html), [JLS §17.1 (synchronization)](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.1), [value-based classes](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/doc-files/ValueBased.html). Số đo mới lấy từ lab **J50** (`docs/java/labs/java/AntiLab.java`), lần chạy `t11-lab-2026-12-26-r30`; các số khác dẫn từ lab của từng bài liên quan.

<span id="tai-sao-hoc-anti-patterns"></span>

## 1. Anti-pattern là gì và đọc bài này thế nào

Anti-pattern là một cách làm **trông hợp lý, hay được lặp lại, nhưng gây hại nhiều hơn lợi**. Nó nguy hiểm chính vì trông hợp lý: code biên dịch, test đơn giản qua, hậu quả chỉ lộ khi tải tăng, dữ liệu lớn, hay nhiều người cùng sửa.

Mỗi mục dưới đây có ba phần: **dấu hiệu** (thấy gì trong code), **thiệt hại** (kèm số đo nếu có), **cách sửa**. Bảng tổng hợp ở §14 xếp chúng theo mức thiệt hại, để biết sửa cái nào trước.

<span id="1-god-object-god-class"></span>
<span id="what"></span>
<span id="dau-hieu"></span>
<span id="refactor"></span>

## 2. God object: một lớp biết và làm mọi thứ

**Dấu hiệu.** `OrderService` dài vài nghìn dòng, inject hơn chục dependency, có method cho đặt hàng, thanh toán, gửi email, xuất báo cáo. Mọi tính năng mới đều "tiện thì thêm vào đây".

**Thiệt hại.** Mỗi thay đổi đụng vào một lớp mà ai cũng sửa, nên xung đột merge và lỗi lan nhiều. Test phải dựng hơn chục mock. Lớp càng lớn càng khó tách vì mọi method dùng chung vài field.

**Sửa.** Tách theo **lý do thay đổi** (nguyên tắc trách nhiệm đơn nhất, [SOLID](../oop/solid.md)): `OrderPlacement`, `PaymentService`, `OrderNotifier`. Dấu hiệu đã tách đúng: mỗi lớp mới chỉ cần một phần nhỏ dependency cũ.

<span id="2-anemic-domain-model"></span>
<span id="what_1"></span>
<span id="dau-hieu_1"></span>
<span id="refactor-rich-domain-model"></span>

## 3. Anemic domain model: entity chỉ có getter, setter

**Dấu hiệu.** `Order` chỉ có field và getter/setter; mọi quy tắc ("không hủy đơn đã giao", "tổng = cộng các dòng") nằm rải trong nhiều service ([Fowler: Anemic Domain Model](https://martinfowler.com/bliki/AnemicDomainModel.html)).

**Thiệt hại.** Quy tắc bị chép ở nhiều chỗ và lệch nhau. Không gì ngăn code gọi `order.setStatus(CANCELLED)` cho một đơn đã giao.

**Sửa.** Đưa quy tắc về object sở hữu dữ liệu: `order.cancel()` tự kiểm trạng thái và ném lỗi nếu không hợp lệ ([Behavioral §7](behavioral.md)); bỏ setter cho field có quy tắc. Không phải lớp nào cũng cần "giàu": DTO và projection chỉ chở dữ liệu thì anemic là đúng.

<span id="3-primitive-obsession"></span>
<span id="what_2"></span>
<span id="dau-hieu_2"></span>
<span id="refactor-value-objects"></span>

## 4. Primitive obsession: mọi thứ là `String`, `long`, `double`

**Dấu hiệu.** `void transfer(String from, String to, double amount, String currency)`; mã khách hàng, mã hóa đơn, email đều là `String`.

**Thiệt hại.** Đổi chỗ `from` và `to` vẫn biên dịch. `double` không biểu diễn chính xác `0.1`, nên tiền tính sai dần. `BigDecimal` thì có bẫy riêng: `4.0` và `4.00` bằng nhau theo `compareTo` nhưng khác nhau theo `equals`, nên `HashSet` giữ 2 phần tử còn `TreeSet` giữ 1 (lab J21, [Object methods](../core/object_methods.md)).

**Sửa.** Value object bằng record: `record CustomerId(String value)`, `record Money(BigDecimal amount, String currency)` có kiểm tra trong compact constructor và quy ước scale cố định ([Patterns với Java hiện đại §5](patterns_modern_java.md)). Trình biên dịch sẽ bắt lỗi đổi chỗ tham số.

<span id="4-service-locator"></span>
<span id="what_3"></span>
<span id="dau-hieu_3"></span>
<span id="refactor-constructor-injection"></span>

## 5. Service locator và singleton tự viết

**Dấu hiệu.** `ServiceLocator.get(PaymentGateway.class)`, `ApplicationContextHolder.getBean(...)`, hoặc `PaymentGateway.getInstance()` rải trong code nghiệp vụ.

**Thiệt hại.** Dependency bị giấu: nhìn constructor không biết lớp cần gì, test phải dựng cả locator. Singleton tự viết giữ trạng thái toàn cục mà test này để lại cho test sau. Còn nữa, singleton không phải enum có thể bị nhân bản bằng reflection hoặc deserialize (lab J46: holder thường tạo được bản thứ hai theo cả hai cách) ([Creational §2](creational.md)). [Fowler](https://martinfowler.com/articles/injection.html) so sánh service locator với dependency injection và chỉ ra đúng điểm này: với locator, mọi lớp phụ thuộc vào locator.

<span id="5-singleton-overuse"></span>
<span id="what_4"></span>
<span id="dau-hieu_4"></span>
<span id="problems"></span>
<span id="refactor_1"></span>

**Sửa.** Constructor injection: mọi dependency hiện trên chữ ký constructor, field `final`, test truyền bản giả trực tiếp. Để container quản lý vòng đời; bean mặc định đã là singleton theo container.

<span id="6-magic-numbers-magic-strings"></span>
<span id="dau-hieu_5"></span>
<span id="refactor_2"></span>

## 6. Magic number và magic string

**Dấu hiệu.** `if (status == 3)`, `if (type.equals("VAT10"))`, `Thread.sleep(30000)` không giải thích.

**Thiệt hại.** Người đọc không biết `3` nghĩa là gì; đổi ý nghĩa phải tìm mọi chỗ dùng. Gõ sai `"VAT1O"` (chữ O thay số 0) vẫn biên dịch.

**Sửa.** Enum cho tập giá trị cố định ([Enums](../core/enums.md)): lưu xuống DB bằng tên chứ không bằng thứ tự. Hằng có tên cho số có ý nghĩa (`MAX_RETRY`, `Duration.ofSeconds(30)`), và cấu hình bên ngoài cho số cần đổi theo môi trường.

<span id="7-exception-swallowing"></span>
<span id="dau-hieu_6"></span>
<span id="refactor_3"></span>

## 7. Nuốt exception

**Dấu hiệu.** `catch (Exception e) { }`, `catch (Exception e) { return null; }`, `catch (Exception e) { log.error("lỗi"); }` không kèm `e`.

**Thiệt hại, đo ở lab J50.** Một method đọc tên khách hàng gặp lỗi kết nối DB, bắt `Exception` rồi trả `null`. Lỗi lộ ra ở chỗ khác:

```text
NullPointerException cause=null
message=Cannot invoke "String.length()" because "<local9>" is null
```

Exception cuối cùng là `NullPointerException` ở **bên gọi**, với `cause` = `null`: lỗi gốc "connection reset by db" đã mất hẳn. Ai debug sẽ đi tìm lỗi null thay vì lỗi kết nối. (Thông báo NPE chi tiết ghi `<local9>` thay vì tên biến vì lab biên dịch không có `-g`, nên JVM chỉ biết số thứ tự của biến cục bộ; ở lần chạy r31, sau khi `main` được viết lại với ba vòng đo, cùng biến đó thành `<local3>`. Xem [Exceptions](../core/exceptions.md).)

Có những chỗ nuốt exception mà không cần ai viết `catch` rỗng: `executor.submit(...)` giữ mọi lỗi trong `Future`, nên không ai gọi `get()` thì lỗi không bao giờ hiện ra (lab J25: handler được gọi 0 lần, [Errors](../core/errors.md)); `DefaultErrorHandler` của Spring Kafka bỏ qua message sau 10 lần thử (lab J43, [Messaging §4](../core/messaging.md)).

**Sửa.** Chỉ bắt exception khi làm được gì với nó. Bọc lại thì giữ cause: `throw new CustomerLookupException(id, e)`. Ghi log thì truyền `e` làm tham số cuối để có stack trace ([Logging](../core/logging.md)). Không chuyển exception thành `null`; nếu "không có" là kết quả hợp lệ, trả `Optional`.

<span id="8-null-overuse-null-as-sentinel"></span>
<span id="dau-hieu_7"></span>
<span id="refactor_4"></span>

## 8. Lạm dụng `null`

**Dấu hiệu.** Method trả `null` cho "không tìm thấy", "lỗi" và "chưa nạp" cùng lúc; collection trả `null` thay vì rỗng; tham số `null` mang nghĩa đặc biệt.

**Thiệt hại.** Bên gọi không biết `null` nghĩa là gì, và một lần quên kiểm là một NPE (như lab J50 ở §7).

**Sửa.** Trả collection rỗng (`List.of()`). Dùng `Optional` cho **giá trị trả về** có thể vắng, không dùng cho field hay tham số. Trạng thái có nhiều dạng thì mô tả bằng sealed type thay vì field có thể `null` ([Patterns với Java hiện đại §6](patterns_modern_java.md)).

<span id="9-premature-optimization-anti-patterns"></span>
<span id="over-caching"></span>
<span id="premature-multi-threading"></span>

## 9. Tối ưu sớm

**Dấu hiệu.** Cache tự viết bằng `HashMap` "cho nhanh"; tách thread pool riêng cho việc chỉ mất vài mili giây; viết code khó đọc để tránh một lời gọi method.

**Thiệt hại.** Cache không giới hạn kích thước là rò bộ nhớ có tên khác; cache không có thời hạn trả dữ liệu cũ. Thread pool thêm vào làm tăng chuyển ngữ cảnh và làm mất context của log và trace ([Observability §7](../core/observability.md)). Thường không có số đo nào chứng minh chỗ đó là nút thắt.

**Sửa.** Đo trước (JFR, profiler, metric) rồi tối ưu đúng chỗ ([Performance tuning](../core/performance_tuning.md)). Cần cache thì dùng thư viện có giới hạn kích thước và thời hạn (Caffeine) thay vì `HashMap` tự viết.

<span id="10-leaky-abstractions"></span>
<span id="returning-internal-collections-defensive-copy-missing"></span>
<span id="refactor_5"></span>

## 10. Lộ trạng thái bên trong

**Dấu hiệu.** Getter trả thẳng `List`, `Map`, `Date` hay mảng là field `private` của object.

**Thiệt hại.** Bên ngoài sửa được trạng thái mà không qua quy tắc nào. Lab J31: gọi `add` trên list do getter trả về làm số dòng của object thành 2, dù field là `private final` ([Encapsulation](../oop/encapsulation.md)). `private` chỉ ngăn truy cập **tên** field, không ngăn sửa **object** mà field trỏ tới; `final` chỉ ngăn gán lại field.

**Sửa.** Trả bản sao bất biến (`List.copyOf(lines)`) hoặc view chỉ đọc; nhận vào thì chép phòng thủ. Dùng kiểu bất biến (`LocalDate` thay `Date`, record với thành phần bất biến).

<span id="11-string-building-anti-patterns"></span>
<span id="string-concatenation-in-loop"></span>

## 11. Nối chuỗi trong vòng lặp

**Dấu hiệu.** `s += line;` trong vòng lặp chạy nhiều lần.

**Thiệt hại.** Mỗi vòng tạo một chuỗi mới và chép toàn bộ chuỗi cũ sang, nên tổng số byte chép tăng theo bình phương số vòng. Lab J20: 40.000 vòng `s += c` mất 78 ms và cấp phát **801,8 MB**; `StringBuilder` mất 0,3 ms và 189 KB ([Strings](../core/strings.md)). Nối chuỗi trong **một** biểu thức (`a + b + c`) thì không sao: javac tự tối ưu.

**Sửa.** `StringBuilder`, `String.join`, `Collectors.joining`.

<span id="12-concurrent-anti-patterns"></span>
<span id="non-atomic-check-then-act"></span>

## 12. Lỗi đồng thời: kiểm rồi làm, và khóa sai đối tượng

**Kiểm rồi làm không nguyên tử.** `if (!map.containsKey(k)) map.put(k, create())` trên `ConcurrentHashMap`: từng lời gọi an toàn, nhưng khoảng giữa hai lời gọi thì không. Lab J9: 3.168–3.861 lần tạo cho 2.000 khóa, so với đúng 2.000 lần khi dùng `computeIfAbsent` ([Concurrency](../core/concurrency.md)).

<span id="synchronized-on-wrong-object"></span>

**Khóa sai đối tượng.** `synchronized` chỉ bảo vệ khi **mọi** thread khóa **cùng một** object ([JLS §17.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.1)). Lab J50, 4 thread mỗi thread tăng biến đếm 1 triệu lần (kết quả đúng: 4.000.000):

| Khóa trên | Kết quả |
|---|---|
| `new Object()` tạo mới mỗi lần | **3.070.875** (r31, ba vòng: 1,5–3,9 triệu) |
| Một field `Integer` rồi `boxed++` trong khối khóa | **2.697.490** |
| Method `synchronized` của 4 instance `Worker` khác nhau (mỗi thread một instance), cùng tăng một biến `static` | **3.114.051** |
| Một `static final Object LOCK` dùng chung | **4.000.000** |

Dòng thứ hai bất ngờ nhất: `boxed++` tạo một `Integer` **mới** và gán lại field, nên mỗi lần tăng, thread sau khóa trên một object khác thread trước. Đặc tả còn cấm đồng bộ trên các lớp value-based như `Integer` ([value-based classes](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/doc-files/ValueBased.html)). Dòng thứ ba là lỗi kinh điển: `synchronized` trên method instance khóa `this`, nên bốn instance là bốn khóa riêng cho một biến dùng chung.

!!! warning "Dễ nhầm"
    "Đã có `synchronized` thì an toàn". Lab J50 cho thấy ba cách viết có `synchronized` vẫn mất lần tăng ở mọi vòng đo; số mất đổi rất nhiều giữa các lần chạy (r31, ba vòng: khóa trên `new Object()` mất từ 2% tới 62%, trên field `Integer` khoảng 33–34%, method `synchronized` của nhiều instance 25–38%). Câu hỏi đúng không phải "có khóa không", mà là "mọi thread có khóa **cùng một object** khi chạm vào **cùng dữ liệu** không". Khóa nên là một field `private final` không bao giờ gán lại; hoặc dùng `AtomicLong`, `LongAdder` ([Concurrency nâng cao](../core/concurrency_advanced.md)).

<span id="13-jpa-anti-patterns"></span>
<span id="lazyinitializationexception-in-wrong-context"></span>
<span id="n1-in-loop"></span>

## 13. Anti-pattern với JPA

**N+1.** Nạp danh sách đơn hàng rồi đọc khách hàng của từng đơn trong vòng lặp. Lab J12: 100 đơn thuộc 100 khách hàng sinh **101** câu SQL; `join fetch` còn 1 câu, batch fetch 25 còn 5 câu ([JPA & Hibernate §4](../data/jpa_hibernate.md)).

**Sửa `LazyInitializationException` sai chỗ.** Lỗi này báo quan hệ LAZY được đọc khi session đã đóng. Hai cách "sửa" hay gặp đều tạo vấn đề lớn hơn: đổi quan hệ thành `EAGER` (mọi truy vấn đều nạp quan hệ, kể cả khi không cần, và N+1 chuyển sang chỗ khác), hoặc dựa vào Open EntityManager in View (Spring Boot bật mặc định cho ứng dụng web), làm truy vấn lười chạy cả lúc render view, ngoài service, và giữ kết nối DB suốt request ([Spring Data JPA](../data/spring_data_jpa.md)). Sửa đúng là nạp đủ dữ liệu **trong** service (`join fetch`, entity graph, projection DTO), và cân nhắc tắt `spring.jpa.open-in-view`.

**Gọi `save()` cho entity đang được quản lý**, và `deleteAll()` cho bảng lớn (lab J28: 101 câu SQL cho 100 dòng): xem [Spring Data JPA](../data/spring_data_jpa.md) và [Enterprise patterns §3](patterns_enterprise.md).

<span id="tong-hop-anti-patterns"></span>

## 14. Tổng hợp: sửa cái nào trước

| Anti-pattern | Thiệt hại khi xảy ra | Số đo | Ưu tiên |
|---|---|---|---|
| Khóa sai đối tượng, kiểm rồi làm | Dữ liệu sai, khó tái hiện | Lab J50: mất 2–62% tùy cách khóa và lần chạy; lab J9: tạo trùng | Cao |
| Nuốt exception | Lỗi gốc biến mất, debug sai hướng | Lab J50: NPE không có cause; lab J25: 0 lần báo lỗi | Cao |
| N+1, EAGER, Open EntityManager in View | Chậm theo lượng dữ liệu, cạn kết nối | Lab J12: 101 câu | Cao với màn hình nhiều dữ liệu |
| Lộ trạng thái bên trong | Quy tắc bị vượt qua | Lab J31 | Trung bình |
| Primitive obsession (tiền bằng `double`) | Tính tiền sai | Lab J21 (`BigDecimal` scale) | Cao với tiền |
| Nối chuỗi trong vòng lặp | Chậm, cấp phát lớn | Lab J20: 801,8 MB | Thấp tới trung bình |
| Singleton tự viết, service locator | Khó test, trạng thái rò giữa test | Lab J46 | Trung bình |
| God object, anemic model, magic number | Chi phí bảo trì tăng dần | Không đo được bằng lab | Sửa dần khi chạm vào |
| Tối ưu sớm | Code phức tạp không vì lý do gì | Không đo được bằng lab | Không thêm mới |

### 14.1 Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Số đếm, tổng tiền lệch nhẹ lúc tải cao, không tái hiện được ở máy dev | Khóa sai đối tượng, kiểm rồi làm | Lab J50, J9; tìm `synchronized` trên field không `final`, trên `this`, hay chuỗi `get` rồi `put` |
| `NullPointerException` ở chỗ dùng kết quả, không có cause | Exception bị nuốt thành `null` | Lab J50; tìm `catch` trả `null` hoặc rỗng |
| Lỗi của tác vụ nền không bao giờ hiện trong log | `submit` giữ lỗi trong `Future` | Lab J25 |
| Màn hình danh sách chậm dần theo số dòng | N+1 | Lab J12; đếm câu SQL mỗi request |
| `LazyInitializationException`, hoặc kết nối DB bị giữ suốt request | Nạp dữ liệu ngoài service; Open EntityManager in View | [Spring Data JPA](../data/spring_data_jpa.md) |
| Quy tắc nghiệp vụ bị vượt qua dù field là `private` | Getter trả collection khả biến | Lab J31 |
| Cấp phát lớn ở đoạn dựng chuỗi | `+=` trong vòng lặp | Lab J20; JFR allocation profiling |
| Test chạy riêng thì đúng, chạy chung thì sai | Singleton hay field `static` giữ trạng thái giữa các test | Chạy test với thứ tự khác ([Testing](../core/testing.md)) |
| Tiền lệch vài đồng, hay `HashSet` và `TreeSet` cho số phần tử khác nhau | `double` cho tiền; `BigDecimal` khác scale | Lab J21 |

## 15. Vì sao thiết kế như vậy: những cách này cứ lặp lại vì đâu

| Cách làm | Vì sao trông hợp lý | Vì sao có hại |
|---|---|---|
| `catch` rồi trả `null` | Chương trình "không chết" | Lỗi chuyển thành NPE ở chỗ khác, mất cause (lab J50) |
| `synchronized` trên method | Một từ khóa, trông an toàn | Khóa `this`, không bảo vệ dữ liệu dùng chung giữa các instance (lab J50) |
| Khóa trên field đang đổi | "Khóa đúng biến mình sửa" | Mỗi lần gán lại là một khóa khác (lab J50) |
| `EAGER` để hết `LazyInitializationException` | Lỗi biến mất ngay | Nạp thừa mọi nơi, N+1 chuyển chỗ |
| Getter trả field | Ngắn, IDE sinh sẵn | Bên ngoài sửa trạng thái (lab J31) |
| `s += x` trong vòng lặp | Đọc dễ | Chi phí tăng theo bình phương (lab J20) |

<span id="ghi-chu"></span>

## 16. Tự giải thích theo Feynman

1. Anti-pattern khác lỗi thông thường ở đâu? Vì sao nó khó bị phát hiện?
2. Trong lab J50, vì sao `synchronized (boxed) { boxed++; }` mất nhiều lần tăng nhất?
3. Vì sao bốn instance `Worker` có method `synchronized` vẫn mất số lần tăng?
4. Một method bắt `Exception` rồi trả `null`. Người debug thấy lỗi gì, ở đâu, và thiếu thông tin gì? Dùng kết quả lab J50.
5. Vì sao đổi quan hệ sang `EAGER` không phải cách sửa đúng cho `LazyInitializationException`?
6. **Dự đoán (chưa chạy trong lab):** chạy lại dòng "một `static final Object LOCK`" của lab J50, nhưng thay bằng `AtomicInteger.incrementAndGet()` không khóa. Kết quả và thời gian thay đổi thế nào?
7. **Phát biểu sai:** "Field `private final List<Line> lines` thì không ai sửa được danh sách dòng". Sửa lại bằng số đo.
8. **Đổi một dữ kiện:** trong lab J50, field `boxed` đổi thành `static final AtomicInteger`, và khối khóa thành `synchronized (boxed) { boxed.incrementAndGet(); }`. Kết quả còn mất lần tăng không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §12 · câu 3 → §12 · câu 4 → §7 · câu 5 → §13 · câu 6 → §12 · câu 7 → §10 · câu 8 → §12.

??? note "Đáp án"
    1. Lỗi thông thường thì sai ngay, còn anti-pattern trông hợp lý, biên dịch được và qua test đơn giản. Hậu quả chỉ lộ khi tải tăng, dữ liệu lớn hay nhiều người cùng sửa, nên thường bị lặp lại.
    2. `boxed++` tạo một `Integer` mới rồi gán lại field. Thread đang chờ khóa object cũ, khi vào được thì field đã trỏ tới object khác, và thread khác có thể đang khóa object mới. Hai thread ở trong khối khóa cùng lúc (lab J50: 2.697.490 trên 4.000.000).
    3. `synchronized` trên method instance khóa `this`. Bốn instance là bốn khóa riêng, nên bốn thread không chặn nhau khi cùng tăng biến `static` (lab J50: 3.114.051).
    4. Người debug thấy `NullPointerException` ở bên gọi, tại dòng dùng kết quả, với `cause` = `null`. Thiếu hoàn toàn lỗi gốc (mất kết nối DB) và stack trace của nó (lab J50).
    5. `EAGER` làm mọi truy vấn nạp quan hệ, kể cả khi không cần, nên tốn thêm truy vấn hay join ở khắp nơi, và N+1 chỉ chuyển chỗ. Lỗi thật là nạp dữ liệu ngoài phạm vi session; sửa bằng cách nạp đủ trong service (`join fetch`, entity graph, projection).
    6. Kết quả vẫn đúng 4.000.000, vì `incrementAndGet` nguyên tử. Thời gian thường nhanh hơn khối `synchronized` khi tranh chấp vừa phải, và khi nhiều thread cùng tăng thì `LongAdder` còn nhanh hơn. (Suy luận từ lab J9 trong [Concurrency nâng cao](../core/concurrency_advanced.md), vốn đo `AtomicLong`, `LongAdder` và `synchronized`; lab J50 chưa chạy biến thể này.)
    7. `private` chỉ ngăn truy cập tên field, `final` chỉ ngăn gán lại field. Getter trả thẳng list thì bên ngoài vẫn sửa được object list. Lab J31: `add` qua getter làm số dòng thành 2. Trả `List.copyOf(lines)`.
    8. Không mất. Field `final` không bao giờ trỏ tới object khác, nên mọi thread khóa cùng một object; `incrementAndGet` lại nguyên tử sẵn, nên khối khóa thậm chí là thừa. (Suy luận từ cơ chế ở §12; lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (khóa trên object nào, field có `final` không, trả `null` hay ném lại) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 17. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r30`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J50
```

`AntiLab` chạy 4 thread, mỗi thread tăng biến đếm 1 triệu lần với từng cách khóa, trong container 4 CPU. Lần chạy `r31` chạy ba vòng liên tiếp để thấy độ dao động: khóa trên `new Object()` cho 3.925.206, 1.514.781 và 1.541.037; trên field `Integer` 2.678.910, 2.671.431 và 2.635.339; method `synchronized` của bốn instance 2.766.424, 2.985.853 và 2.486.695; khóa dùng chung luôn đúng 4.000.000. Vì vậy chỉ đọc theo hướng: ba cách khóa sai luôn ra ít hơn 4.000.000, khóa dùng chung luôn đúng.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; biên dịch `AntiLab` với `-g` để thông báo NPE hiện tên biến thay vì `<local9>`.

!!! note "Java 11 khác gì"
    Mọi anti-pattern ở đây tồn tại y hệt trên Java 11, và các cơ chế (khóa, boxing, nuốt exception, N+1) không đổi. Hai khác biệt nhỏ: thông báo NPE chi tiết (như dòng `Cannot invoke "String.length()"...` ở §7, [JEP 358](https://openjdk.org/jeps/358)) không có trên JDK 11, vốn chỉ in `java.lang.NullPointerException` ([Exceptions](../core/exceptions.md), lab J0); record cho value object ở §4 cần Java 16, nên trên Java 11 dùng lớp `final` bất biến.

## 18. Học tiếp

- [Enterprise patterns](patterns_enterprise.md): circuit breaker, retry và bulkhead đặt đúng mặc định.
- [Concurrency](../core/concurrency.md) và [Concurrency nâng cao](../core/concurrency_advanced.md): khóa, atomic và collection đồng thời.
- [JPA & Hibernate](../data/jpa_hibernate.md): N+1 và proxy nạp lười.
- [Performance tuning](../core/performance_tuning.md): đo trước khi tối ưu.
