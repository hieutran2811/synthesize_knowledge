---
title: "Design Patterns – Structural (Cấu trúc)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1) và JDK 11 (Temurin 11.0.33.1); Spring Framework 7.1 (AOP proxy); số đo lab J47, J34, J22, J30; khung \"Java 11 khác gì\""
source_count: 8
---

# Design Patterns – Structural (Cấu trúc)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Composition](../oop/composition.md), [Reflection](../core/reflection_annotations.md) · Học tiếp: [Behavioral](behavioral.md), [Enterprise patterns](patterns_enterprise.md).

**Bài này dành cho ai:** người dùng Spring hằng ngày (mọi `@Transactional`, `@Cacheable` đều là proxy), người bọc thư viện bên ngoài, và người muốn hiểu vì sao "gọi method trong cùng lớp thì annotation không chạy".

**Học xong bạn làm được:**

1. Giải thích proxy chặn lời gọi thế nào, và vì sao lời gọi qua `this` không bị chặn.
2. Phân biệt adapter, decorator, proxy và facade theo **ý định**, dù code của chúng trông giống nhau.
3. Biết khi nào flyweight tiết kiệm bộ nhớ thật, bằng số đo.

Nguồn: [Javadoc `Proxy`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Proxy.html), [Spring: AOP proxying](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html), [Spring: `@Transactional`](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html), [Javadoc `Integer`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html). Số đo lấy từ lab **J47** (`docs/java/labs/java/StructuralLab.java`), lần chạy `t11-lab-2026-12-26-r30`, trên cả JDK 21 và JDK 11.

<span id="what-structural-patterns-la-gi"></span>

## 1. Một ý tưởng chung: bọc một object bằng object khác

Phần lớn pattern cấu trúc có cùng hình dạng: một object **giữ tham chiếu** tới object khác và chuyển lời gọi sang nó. Chúng khác nhau ở **lý do bọc**:

| Pattern | Bọc để làm gì | Interface bên ngoài so với bên trong |
|---|---|---|
| Adapter | Cho hai interface không khớp nói chuyện được | **Khác** |
| Decorator | Thêm hành vi, có thể chồng nhiều lớp | Giống |
| Proxy | Kiểm soát truy cập: giao dịch, cache, bảo mật, nạp lười | Giống |
| Facade | Che một hệ phức tạp sau một API gọn | Mới, đơn giản hơn |
| Bridge | Tách "cái gì" khỏi "làm bằng cách nào" để hai phía đổi độc lập | Hai hệ interface |
| Composite | Đối xử một nhóm như một phần tử | Giống |
| Flyweight | Dùng chung object bất biến để tiết kiệm bộ nhớ | Giống |

Đọc code thì hỏi "lớp bọc này **muốn** gì", không hỏi "nó trông thế nào", vì decorator và proxy có thể giống nhau từng dòng.

<span id="7-proxy"></span>
<span id="what_6"></span>
<span id="how-static-proxy"></span>
<span id="how-jdk-dynamic-proxy-runtime"></span>

## 2. Proxy: chỉ thấy những gì đi qua nó

JDK tạo proxy lúc chạy bằng `java.lang.reflect.Proxy`: bạn đưa một danh sách **interface** và một `InvocationHandler`, JDK sinh một lớp cài đặt các interface đó và chuyển mọi lời gọi sang handler ([Javadoc `Proxy`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Proxy.html)).

Lab J47 tạo proxy cho `OrderService` với hai method; bản cài đặt có `place()` gọi `audit()` qua `this`:

```java
class OrderServiceImpl implements OrderService {
    public void place() { audit(); }   // gọi qua this, không qua proxy
    public void audit() { }
}
```

| Lời gọi từ bên ngoài | Handler thấy |
|---|---|
| `proxy.place()` | Chỉ `place`. Lời gọi `audit()` bên trong **không** đi qua proxy |
| `proxy.audit()` | `audit` |
| `proxy instanceof OrderServiceImpl` | `false`: proxy chỉ là một `OrderService` |
| `Proxy.newProxyInstance(..., OrderServiceImpl.class, ...)` | `IllegalArgumentException: ... is not an interface` |

JDK 11 và JDK 21 cho kết quả giống hệt.

<span id="how-cglib-proxy-subclass-based"></span>

**Spring dùng chính cơ chế này.** `@Transactional`, `@Cacheable`, `@Async`, `@PreAuthorize` hoạt động nhờ một proxy đặt trước bean. Spring tạo proxy bằng JDK proxy khi bean cài interface, hoặc bằng lớp con sinh lúc chạy (CGLIB) để proxy được cả lớp không có interface; Spring Boot mặc định dùng lớp con ([AOP proxying](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html), [Abstraction](../oop/abstraction.md)). Cả hai kiểu có chung hệ quả mà tài liệu Spring nhấn mạnh: **lời gọi trong cùng object (self-invocation) không đi qua proxy**.

```java
@Service
class InvoiceService {
    public void importAll(List<Row> rows) { rows.forEach(this::importOne); }  // this.importOne: không qua proxy
    @Transactional(propagation = REQUIRES_NEW)
    public void importOne(Row r) { ... }    // annotation không có tác dụng với lời gọi ở trên
}
```

Chữa bằng cách tách `importOne` sang bean khác, hoặc gọi qua bean được inject chính nó. Thêm một hệ quả của proxy dạng lớp con: method `final` hay `private` không ghi đè được, nên cũng không bị chặn ([`@Transactional`](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)).

!!! warning "Dễ nhầm"
    "`@Transactional` trên một method `public` thì luôn có giao dịch". Lab J47 cho thấy proxy chỉ thấy lời gọi **đi qua nó**. Gọi method đó từ một method khác trong cùng lớp, annotation bị bỏ qua mà không có cảnh báo nào. Lỗi này chỉ lộ khi dữ liệu không được rollback.

<span id="how-virtual-proxy-lazy-initialization"></span>
<span id="real-world_6"></span>

**Proxy nạp lười.** Hibernate thay quan hệ `LAZY` bằng một proxy lớp con; dữ liệu chỉ được nạp khi gọi method. Proxy chặn **lời gọi method**, không chặn **truy cập field**: đọc thẳng field của proxy ra `null` ([JPA & Hibernate §4.1](../data/jpa_hibernate.md)). Chi phí gọi qua `Method.invoke` của JDK proxy đo ở [Reflection](../core/reflection_annotations.md).

<span id="4-decorator"></span>
<span id="what_3"></span>
<span id="how_3"></span>
<span id="java-io-la-vi-du-decorator-ien-hinh"></span>

## 3. Decorator: chồng hành vi, thứ tự quan trọng

Decorator cài **cùng interface** với object nó bọc và thêm việc trước hoặc sau lời gọi. Vì interface giống nhau, decorator chồng được nhiều lớp. `java.io` là ví dụ kinh điển:

```java
Reader r = new BufferedReader(                 // thêm bộ đệm và readLine()
               new InputStreamReader(          // adapter: byte → ký tự
                   new GZIPInputStream(        // giải nén
                       Files.newInputStream(p)),
                   StandardCharsets.UTF_8));
```

<span id="lambda-based-decorator-modern-approach"></span>
<span id="real-world_3"></span>

Với interface hàm, decorator là phép **ghép hàm**. Lab J47 ghép ba bước `trim`, `upper`, `tag` (thêm dấu ngoặc vuông) trên chuỗi `"  vat "`:

| Cách ghép | Kết quả |
|---|---|
| `trim.andThen(upper).andThen(tag)` | `[VAT]` |
| `tag.andThen(trim)` | `[  vat ]`: `trim` chạy sau khi đã thêm ngoặc, nên không còn khoảng trắng ở hai đầu để cắt |
| `tag.compose(trim)` | `[vat]`: `compose` chạy **tham số trước** |

Thứ tự là một phần của hành vi. Bộ lọc "ghi log rồi mới kiểm quyền" khác "kiểm quyền rồi mới ghi log" (request bị từ chối có được ghi log không?). Trong Spring, thứ tự của các proxy chồng lên nhau (giao dịch, cache, bảo mật) được đặt bằng `@Order` hoặc thuộc tính `order` của từng tính năng.

<span id="1-adapter"></span>
<span id="what"></span>
<span id="how"></span>
<span id="object-adapter-vs-class-adapter"></span>
<span id="real-world"></span>

## 4. Adapter: nối hai interface không khớp

Adapter đổi interface của một object sang interface mà code của bạn mong đợi. Ví dụ trong JDK:

- `InputStreamReader` đổi `InputStream` (byte) thành `Reader` (ký tự), theo một charset.
- `Arrays.asList(array)` đổi mảng thành `List`. Đó là **view** trên mảng: `set` sửa luôn mảng, còn `add` ném `UnsupportedOperationException` vì mảng không đổi kích thước được ([Collections](../core/collections.md), lab J22).

Adapter dạng **object** (giữ tham chiếu, như hai ví dụ trên) là cách dùng bình thường trong Java. Adapter dạng **lớp** (kế thừa lớp cần chuyển đổi) bị giới hạn vì Java chỉ có đơn kế thừa, và dính vào chi tiết lớp cha ([Composition](../oop/composition.md), lab J30).

Trong ứng dụng, adapter là chỗ đặt ranh giới với hệ thống bên ngoài: một `InvoiceGateway` của bạn, cài đặt bằng một adapter gọi SDK của nhà cung cấp. Đổi nhà cung cấp thì chỉ viết adapter mới.

<span id="5-facade"></span>
<span id="what_4"></span>
<span id="how_4"></span>
<span id="real-world_4"></span>

## 5. Facade và bridge

**Facade** đưa một API gọn trước một hệ thống nhiều bước. `JdbcTemplate` của Spring là facade trên JDBC: một lời gọi `query(sql, mapper, args)` thay cho chuỗi mở kết nối, chuẩn bị câu lệnh, gán tham số, đọc `ResultSet`, đóng tài nguyên, đổi `SQLException`. Facade không cấm dùng API bên dưới; nó chỉ làm đường thường đi trở nên ngắn.

<span id="2-bridge"></span>
<span id="what_1"></span>
<span id="how_1"></span>
<span id="real-world_1"></span>

**Bridge** tách một khái niệm thành hai hệ phân cấp đổi độc lập: **API** mà code dùng, và **cài đặt** cắm vào bên dưới. Hai ví dụ có sẵn:

- **SLF4J:** code gọi API `org.slf4j.Logger`; cài đặt (Logback, Log4j 2) cắm vào lúc chạy ([Logging](../core/logging.md)).
- **JDBC:** code gọi `java.sql.*`; driver của từng database là cài đặt ([JDBC](../data/jdbc.md)).

Bridge cho phép thay cài đặt mà không đụng vào hàng nghìn chỗ gọi API.

<span id="3-composite"></span>
<span id="what_2"></span>
<span id="how_2"></span>
<span id="real-world_2"></span>

## 6. Composite và flyweight

**Composite** cho một nhóm phần tử cùng interface với một phần tử, để code duyệt cây mà không cần biết nút nào là lá. Ví dụ: một hóa đơn gồm dòng hàng và nhóm dòng hàng, cả hai đều có `total()`; nhóm thì cộng `total()` của các phần tử con. Cây quá sâu mà duyệt đệ quy thì có thể gặp `StackOverflowError` ([Errors](../core/errors.md)).

<span id="6-flyweight"></span>
<span id="what_5"></span>
<span id="how_5"></span>
<span id="real-world_5"></span>

**Flyweight** dùng chung các object **bất biến** thay vì tạo bản mới mỗi lần. `Integer.valueOf` là flyweight có sẵn: [Javadoc](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html) cam kết cache −128..127. Lab J47 gán 1 triệu `Integer` vào một mảng (để escape analysis không loại được phép boxing) và đo số byte thread đã cấp phát:

| Giá trị | Byte cấp phát cho 1 triệu lần boxing (JDK 21 / 11) |
|---|---|
| `i % 100` (trong cache) | **792** / 816: gần như không cấp phát gì |
| `1000 + i % 100` (ngoài cache, chỉ 100 giá trị khác nhau) | **16.000.792** / 16.000.816: 16 byte mỗi object |
| Cùng hai dãy với `Long.valueOf` (lần chạy `r31`) | Trong cache **792** / 816; ngoài cache **24.000.792** / 24.000.816: 24 byte mỗi `Long` (header 12 byte + 8 byte giá trị, làm tròn lên bội số 8) |

Ngoài cache, 1 triệu lần boxing tạo 1 triệu object dù chỉ có 100 giá trị khác nhau. Một flyweight tự viết (một `Map<Integer, Integer>` hay mảng 100 phần tử) sẽ đưa con số đó về gần 0. Flyweight chỉ an toàn khi object **bất biến**, vì mọi chỗ dùng chung cùng một instance. Và đừng so sánh flyweight bằng `==` trừ khi chính bạn kiểm soát cache ([Creational §4](creational.md)).

<span id="compare-structural-patterns"></span>
<span id="trade-offs-tong-hop"></span>

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| JDK proxy chỉ cho interface | Javadoc `Proxy` | Không phụ thuộc thư viện sinh bytecode | Lớp không có interface không proxy được (lab J47) |
| Proxy đứng ngoài object | Mô hình proxy | Thêm giao dịch, cache mà không sửa lớp | Self-invocation bỏ qua proxy (lab J47) |
| Proxy dạng lớp con (Spring Boot mặc định) | Spring AOP | Proxy được lớp không có interface | Method `final`/`private` không bị chặn |
| Decorator cùng interface | Mô hình decorator | Chồng được nhiều lớp, thứ tự tùy ý | Thứ tự sai cho kết quả khác mà vẫn biên dịch (lab J47) |
| Cache `Integer` −128..127 | Javadoc `Integer` | 1 triệu lần boxing số nhỏ gần như không cấp phát (lab J47) | Số ngoài khoảng tốn 16 byte mỗi lần; `==` hành xử khác nhau |

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `@Transactional`, `@Cacheable`, `@Async` không có tác dụng | Gọi qua `this` trong cùng bean | Lab J47; đặt breakpoint và xem stack có lớp proxy không; tách bean |
| Annotation trên method `private` hoặc `final` không chạy | Proxy dạng lớp con không ghi đè được | Đọc khai báo method |
| `ClassCastException: $Proxy... cannot be cast to ...Impl` | JDK proxy chỉ cài interface | Lab J47 (`is_impl=false`); inject theo interface |
| Field của entity đọc ra `null` dù database có dữ liệu | Đọc field trên proxy Hibernate | [JPA & Hibernate §4.1](../data/jpa_hibernate.md); gọi getter |
| `UnsupportedOperationException` khi `add` vào list từ `Arrays.asList` | Adapter là view kích thước cố định | Lab J22; `new ArrayList<>(Arrays.asList(...))` |
| Bộ lọc hay decorator cho kết quả lạ | Thứ tự ghép sai | Lab J47; viết test cho thứ tự |
| Nhiều object `Integer`/`Long` giống nhau chiếm heap | Boxing ngoài vùng cache | Lab J47; dùng kiểu nguyên thủy hoặc flyweight |

## 9. Tự giải thích theo Feynman

1. Adapter, decorator, proxy đều "bọc một object". Chúng khác nhau ở đâu?
2. Vì sao `proxy.place()` trong lab J47 không làm handler thấy `audit`?
3. Một method `@Transactional(propagation = REQUIRES_NEW)` được gọi trong vòng lặp ở một method khác cùng lớp. Bao nhiêu giao dịch mới được mở?
4. `tag.andThen(trim)` và `tag.compose(trim)` khác nhau thế nào? Dùng kết quả lab J47 để trả lời.
5. Vì sao 1 triệu lần boxing `1000 + i % 100` tốn khoảng 16 MB còn `i % 100` gần như không tốn gì?
6. **Dự đoán (chưa chạy trong lab):** trong lab J47, thay `this.audit()` trong `place()` bằng một field `self` được gán chính là proxy sau khi tạo, rồi gọi `self.audit()`. Handler thấy gì sau `proxy.place()`?
7. **Phát biểu sai:** "Spring luôn dùng JDK proxy, nên chỉ cần lớp có interface là mọi annotation đều chạy". Sửa lại.
8. **Đổi một dữ kiện:** chạy lại phần flyweight của lab J47 với cờ `-XX:AutoBoxCacheMax=2000`. Dòng `Integer` ngoài cache và dòng `Long` ngoài cache đổi thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §2 · câu 4 → §3 · câu 5 → §6 · câu 6 → §2 · câu 7 → §2 · câu 8 → §6.

??? note "Đáp án"
    1. Adapter đổi interface (bên ngoài khác bên trong). Decorator giữ nguyên interface và thêm hành vi, chồng được nhiều lớp. Proxy giữ nguyên interface để kiểm soát truy cập (giao dịch, cache, quyền, nạp lười). Khác nhau ở ý định, code có thể giống nhau.
    2. Handler chỉ nhận những lời gọi đi qua đối tượng proxy. Bên trong `place()`, `audit()` là `this.audit()`, và `this` là object thật chứ không phải proxy (lab J47: handler chỉ thấy `place`).
    3. Không có giao dịch mới nào cho từng lần gọi: lời gọi qua `this` không đi qua proxy giao dịch, nên `REQUIRES_NEW` bị bỏ qua và mọi lần chạy trong giao dịch của method ngoài (nếu có). Cơ chế đo ở lab J47 với JDK proxy; Spring mô tả đúng hệ quả này trong tài liệu AOP proxying. (Lab chưa chạy với Spring thật.)
    4. `andThen` chạy hàm hiện tại trước rồi mới tới tham số: thêm ngoặc trước, `trim` không còn khoảng trắng ở hai đầu để cắt, kết quả `[  vat ]`. `compose` chạy tham số trước: `trim` rồi mới thêm ngoặc, kết quả `[vat]` (lab J47).
    5. `Integer.valueOf` trả object có sẵn trong cache cho −128..127, nên `i % 100` không tạo object mới (792 byte cho cả vòng lặp). `1000 + ...` nằm ngoài cache: mỗi lần tạo một object 16 byte, 1 triệu lần là 16.000.000 byte (lab J47).
    6. Handler thấy `place` rồi `audit`, vì `self.audit()` đi qua proxy. Đây là cách "tự inject chính mình" mà Spring cũng dùng được. (Suy luận từ cơ chế đã đo; lab chưa chạy biến thể này.)
    7. Spring dùng JDK proxy khi bean có interface **và** cấu hình không ép dùng lớp con; Spring Boot mặc định dùng lớp con (CGLIB) cho cả lớp có interface. Dù kiểu nào, self-invocation vẫn không qua proxy, và với lớp con thì method `final`/`private` không bị chặn.
    8. Dòng `Integer` ngoài cache về gần 0 byte, vì cờ này nới cache của `Integer` tới 2000, nên 1000..1099 đã nằm trong cache. Dòng `Long` không đổi (khoảng 24 MB): cờ chỉ áp cho `Integer`, còn cache của `Long` cố định −128..127. (Suy luận từ mã nguồn `Integer.IntegerCache` và `Long.LongCache`; lab J47 chỉ chạy cấu hình mặc định.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (gọi qua `this` hay qua proxy, `andThen` hay `compose`, trong hay ngoài vùng cache) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r30`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J47
```

`StructuralLab` được giữ ở cú pháp Java 11 để chạy trên cả hai JDK. Số byte cấp phát đọc bằng `com.sun.management.ThreadMXBean.getThreadAllocatedBytes` cho thread hiện tại, lấy ở vòng đo thứ ba sau khi JIT đã biên dịch vòng lặp.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; một bean Spring thật có `@Transactional(REQUIRES_NEW)` gọi qua `this`, đếm giao dịch bằng log của transaction manager.

!!! note "Java 11 khác gì"
    Lab J47 chạy trên cả JDK 11 và JDK 21 với kết quả như nhau: JDK proxy, self-invocation, cache của `Integer` và ghép hàm không đổi giữa hai bản. Khác biệt nằm ở Spring: dự án Java 11 thường ở Spring Boot 2.x, cũng mặc định dùng proxy lớp con, nên hệ quả ở §2 áp dụng y hệt.

## 11. Học tiếp

- [Behavioral](behavioral.md): observer, strategy và các pattern về hành vi.
- [Enterprise patterns](patterns_enterprise.md): circuit breaker và bulkhead cũng là proxy quanh lời gọi ra ngoài.
- [Reflection](../core/reflection_annotations.md): chi phí của dynamic proxy.
- [Creational](creational.md): static factory và cache.
