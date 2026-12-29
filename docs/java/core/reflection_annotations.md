---
title: "Reflection & Annotations"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §9.6.4.2; JDK 21 API (java.lang.reflect, java.lang.invoke, Proxy); JEP 118, JEP 416; javac 21 -parameters; HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J34, J31; khung \"Java 11 khác gì\""
source_count: 10
---

# Reflection & Annotations

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Generics](generics.md), [Encapsulation](../oop/encapsulation.md) · Học tiếp: [Jackson](json_jackson.md), [Bean Validation](bean_validation.md).

**Bài này dành cho ai:** người dùng Spring, Jackson, Hibernate mỗi ngày, thấy các annotation "tự chạy", và muốn biết framework đọc chúng ra sao, tốn bao nhiêu, và vì sao đôi khi chúng "không có tác dụng".

**Học xong bạn làm được:**

1. Giải thích reflection đọc được gì từ một lớp đã biên dịch (và không đọc được gì), dựa trên file `.class`.
2. Biết vì sao một annotation không được framework thấy, và vì sao tên tham số đôi khi là `arg0`.
3. Chọn giữa gọi trực tiếp, `Method.invoke` và `MethodHandle` khi viết code chạy nhiều lần.

Đặc tả: [JLS SE 21 §9.6.4.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.6.4.2) (`@Retention`), javadoc [`java.lang.reflect.Proxy`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Proxy.html), [`MethodHandle`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/invoke/MethodHandle.html), [JEP 416](https://openjdk.org/jeps/416) (reflection được viết lại trên method handle, JDK 18). Số đo lấy từ lab **J34** (`docs/java/labs/java/ReflectLab.java`), lần chạy `t11-lab-2026-12-26-r24`.

<span id="what-reflection-la-gi"></span>
<span id="components-reflection-api-overview"></span>

## 1. Reflection là đọc bản mô tả lớp lúc chạy

Khi javac biên dịch một lớp, file `.class` không chỉ chứa bytecode. Nó còn chứa một **bản mô tả**: tên lớp, lớp cha, danh sách field và method với kiểu của chúng, các annotation được giữ lại, chữ ký generic. JVM nạp bản mô tả đó thành một object `Class<?>`.

Reflection là API để đọc bản mô tả đó (và hành động theo nó) lúc chạy:

| Bạn có | Lấy bằng | Làm được |
|---|---|---|
| Lớp | `obj.getClass()`, `Foo.class`, `Class.forName("...")` | Hỏi tên, lớp cha, interface, modifier |
| Field | `getDeclaredField("name")` | Đọc, ghi giá trị trên một object |
| Method | `getMethod("add", int.class, int.class)` | Gọi trên một object (`invoke`) |
| Constructor | `getDeclaredConstructor(...)` | Tạo object (`newInstance`) |

Hình dung một kho hàng có **phiếu nhập kho** cho mỗi kiện hàng. Code bình thường mở thẳng kiện hàng mà nó biết trước. Reflection là đọc phiếu nhập kho của một kiện **chưa biết trước**, rồi mở nó theo những gì phiếu ghi. Đó là lý do framework dùng reflection: Jackson không biết trước lớp `Order` của bạn, nhưng đọc được nó có những field nào.

<span id="how-class-object"></span>
<span id="how-fields"></span>
<span id="how-methods"></span>
<span id="how-constructors"></span>

## 2. Reflection chỉ thấy những gì còn trong file `.class`

Đây là chìa khóa để hiểu mọi giới hạn. **Lab J34**:

```text
retention|visible_annotations=1|has_runtime=true
params|first=arg0|named_present=false             (biên dịch không có -parameters)
params|first=left|named_present=true              (biên dịch có -parameters)
generic|field_generic_type=java.util.List<java.lang.String>|runtime_class=java.util.ArrayList|type_token=java.util.List<java.lang.String>
```

Ba điều rút ra:

1. **Annotation chỉ thấy được nếu là `RUNTIME`.** Method `add` gắn ba annotation, với `@Retention` lần lượt là `SOURCE`, `CLASS`, `RUNTIME`. Reflection chỉ thấy 1. `SOURCE` bị javac bỏ đi; `CLASS` được ghi vào file nhưng JVM không đưa ra cho reflection ([JLS §9.6.4.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.6.4.2)). Một annotation tự viết mà quên `@Retention(RUNTIME)` thì framework không bao giờ thấy nó.
2. **Tên tham số chỉ có khi biên dịch với `-parameters`.** Không có cờ đó, reflection thấy `arg0`. Từ Java 8, javac ghi được tên tham số vào file ([JEP 118](https://openjdk.org/jeps/118)), nhưng mặc định không ghi. Spring dùng tên tham số để ánh xạ `@PathVariable`, `@RequestParam` không ghi tên. Với Maven, `-parameters` đến từ POM cha `spring-boot-starter-parent` ([Spring Boot Maven plugin: using](https://docs.spring.io/spring-boot/maven-plugin/using.html)), không phải từ `spring-boot-maven-plugin`: project chỉ import BOM `spring-boot-dependencies` mà không dùng POM cha thì phải tự thêm; plugin Gradle của Spring Boot thì tự cấu hình. Từ Spring Framework 6.1, Spring không còn đọc tên tham số từ thông tin debug trong bytecode nữa ([Spring Framework 6.1 release notes](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-6.1-Release-Notes)), nên thiếu `-parameters` là lỗi lúc chạy; Spring 5.x và 6.0 vẫn đọc được từ thông tin debug.
3. **Kiểu generic của khai báo còn, của object thì không.** Field `List<String> names` vẫn mang chữ ký `java.util.List<java.lang.String>` trong file, nên reflection đọc được. Nhưng object thật chỉ là `java.util.ArrayList`: phần `<String>` đã bị xóa khi biên dịch ([Generics](generics.md)).

<span id="how-generic-types-type-tokens"></span>

Mẹo "super type token" khai thác điểm 3: `new TypeRef<List<String>>() {}` tạo một **lớp con vô danh** mà lớp cha của nó được khai báo với `List<String>`. Chữ ký đó nằm trong file của lớp con, nên đọc lại được (lab: `type_token=java.util.List<java.lang.String>`). Jackson (`TypeReference`) và Spring (`ParameterizedTypeReference`) dùng đúng cách này để biết bạn muốn đọc JSON thành `List<Order>` chứ không phải `List` trơn.

<span id="how-annotations"></span>
<span id="inh-nghia-annotation"></span>
<span id="oc-annotation-tai-runtime"></span>
<span id="annotation-processing-compile-time"></span>

## 3. Annotation tự nó không làm gì

Annotation chỉ là **dữ liệu gắn vào khai báo**. `@Transactional` không tự mở transaction; có một đoạn code khác đọc nó rồi làm việc đó. Có hai thời điểm để đọc:

| Khi nào | Ai đọc | Ví dụ | Cần retention |
|---|---|---|---|
| Lúc biên dịch | Annotation processor chạy trong javac | Lombok, MapStruct, Hibernate Validator annotation processor | `SOURCE` là đủ |
| Bước build riêng | Plugin build khởi động application context lúc build và sinh code | Spring AOT (`process-aot`) | Cần `RUNTIME`, vì nó đọc annotation bằng reflection |
| Lúc chạy | Framework dùng reflection | Spring (`@Autowired`, `@Transactional`), Jackson, JPA, Bean Validation | `RUNTIME` |

Đọc lúc biên dịch không tốn gì lúc chạy và lỗi lộ ra sớm, nhưng chỉ sinh được code mới, không sửa được code đã có (Lombok là ngoại lệ, dùng API nội bộ của javac). Đọc lúc chạy linh hoạt hơn nhưng tốn thời gian khởi động và không được trình biên dịch kiểm.

**Dễ nhầm:** "annotation không có tác dụng" thường không phải lỗi framework mà là annotation được đặt ở chỗ framework không đọc: `@Transactional` trên method `private` hoặc được gọi từ chính lớp đó (proxy không chặn được, §4), `@Valid` thiếu ở field lồng nhau ([Bean Validation](bean_validation.md)), hoặc annotation tự viết thiếu `@Retention(RUNTIME)`.

<span id="how-dynamic-proxy"></span>

## 4. Dynamic proxy: object giả đứng trước object thật

`java.lang.reflect.Proxy` tạo **lúc chạy** một lớp mới cài một danh sách interface, và chuyển **mọi** lời gọi tới một `InvocationHandler` do bạn viết. **Lab J34**:

```text
proxy|greet=hi An|toString=proxy|handler_calls=2|proxy_class=$Proxy2|class_proxy=IllegalArgumentException:java.util.ArrayList is not an interface
```

- Cả `greet` lẫn `toString` (method của `Object`) đều đi qua handler: 2 lần gọi. `equals` và `hashCode` cũng vậy, nên một handler viết vội có thể làm `proxy.equals(proxy)` trả `false`.
- Proxy JDK **chỉ** cài được interface. Muốn proxy một lớp, framework sinh lớp con bằng thư viện bytecode (CGLib, ByteBuddy); Spring Boot mặc định làm vậy ([Abstraction §6](../oop/abstraction.md)).

Đây là cơ chế phía sau `@Transactional`, `@Cacheable`, repository của Spring Data, mock của Mockito: một object đứng trước object thật, chặn lời gọi, làm thêm việc rồi chuyển tiếp. Hệ quả quan trọng: lời gọi **từ bên trong** object thật (`this.save()`) không đi qua proxy, nên annotation trên method đó bị bỏ qua.

<span id="how-methodhandles-reflection-alternative"></span>

## 5. Reflection tốn bao nhiêu

**Lab J34** gọi cùng một method `add(int, int)` 20 triệu lần theo bốn cách (vòng thứ 3, sau khi JIT đã chạy nóng; ns mỗi lời gọi):

| Cách gọi | ns/lời gọi | Ghi chú |
|---|---|---|
| Gọi trực tiếp `target.add(i, 1)` | 0,22 | JIT inline |
| `MethodHandle` lưu trong field `static final`, `invokeExact` | 0,22 | JIT coi như hằng, inline được như gọi trực tiếp |
| `Method.invoke` với `Method` đã lưu sẵn | 4,8 | Đóng gói đối số vào `Object[]`, boxing `int`, kiểm quyền truy cập |
| `getMethod(...)` rồi `invoke` **mỗi lần gọi** | 24 | Thêm chi phí tìm method theo tên và tạo object `Method` mới |

(Các vòng đầu cho số lớn hơn vì JIT chưa biên dịch xong; vòng 1 của lời gọi trực tiếp là 1,65 ns. Đây là số đo không dùng JMH: tin vào thứ tự độ lớn.)

Từ JDK 18, `Method.invoke` được cài đặt lại trên `MethodHandle` ([JEP 416](https://openjdk.org/jeps/416)), nhưng vẫn chậm hơn một method handle lưu ở `static final`, vì JIT không biết trước `Method` nào sẽ được gọi. Hai quy tắc thực dụng:

1. **Đừng tìm method trong vòng lặp.** Tìm một lần, lưu `Method`/`Field` (hoặc `MethodHandle`) lại. Đây là chênh lệch lớn nhất (24 so với 4,8 ns), và là cách các framework làm: Jackson và Spring tìm và lưu mô tả của mỗi lớp một lần.
2. **Code tự viết cần gọi động trong vòng lặp nóng:** dùng `MethodHandle` lưu ở `static final`. Còn lại, chi phí vài ns của `invoke` không đáng lo so với một truy vấn database.

<span id="how-setaccessible-va-module-system"></span>

## 6. `setAccessible` và module

`setAccessible(true)` cho phép reflection vượt qua `private`. Với lớp của bạn chạy từ class path, nó luôn được phép; với nội bộ của JDK, từ JDK 17 thì bị chặn (lab J31: `InaccessibleObjectException`, xem [Encapsulation §5](../oop/encapsulation.md)). Với module tự viết, một package phải được `opens` thì framework mới đọc được field `private` trong đó ([Java modules](../modern/java_modules.md)). Đây là lý do khi chuyển ứng dụng sang module, các thư viện dùng reflection (Hibernate, Jackson) cần `opens` cho package entity/DTO.

<span id="why-tai-sao-reflection-quan-trong"></span>
<span id="when-khi-nao-dung-reflection"></span>
<span id="trade-offs"></span>

## 7. Khi nào nên và không nên dùng reflection

| Tình huống | Nên | Vì sao |
|---|---|---|
| Viết thư viện làm việc với lớp **chưa biết trước** (mapper, validator, DI) | Reflection, có cache | Không có cách nào khác lúc chạy |
| Code nghiệp vụ gọi một method biết trước | Gọi trực tiếp | Trình biên dịch kiểm kiểu, IDE tìm được chỗ dùng, nhanh nhất |
| Chọn hành vi theo tên lấy từ cấu hình | `Map<String, Handler>` đăng ký sẵn | Không cần reflection; lỗi tên sai lộ ra ngay lúc khởi động |
| Sinh code lặp lại cho mỗi lớp (mapper DTO) | Annotation processor (MapStruct) | Chi phí bằng 0 lúc chạy, lỗi lúc biên dịch |
| Native image (GraalVM) | Hạn chế reflection theo tên động | Cần khai báo trước, nếu không lớp bị loại khỏi image ([GraalVM](../modern/graalvm_native.md)) |

Cái giá của reflection, ngoài thời gian chạy: mất kiểm tra của trình biên dịch (đổi tên method thì code reflection gãy lúc chạy), IDE không tìm thấy chỗ dùng, và khó với native image.

<span id="real-world-usage-production"></span>
<span id="1-generic-object-mapper-nhu-jackson-on-gian"></span>
<span id="2-custom-validator-framework"></span>
<span id="3-methodhandle-cache-high-performance"></span>

Ba mẫu dùng thực tế:

- **Mapper chung (kiểu Jackson thu nhỏ):** duyệt `getDeclaredFields()` một lần cho mỗi lớp, lưu danh sách field vào một `ClassValue` hoặc `ConcurrentHashMap<Class<?>, ...>`, rồi dùng lại cho mọi object của lớp đó.
- **Validator tự viết:** đọc annotation `RUNTIME` trên field, kiểm giá trị. Bean Validation đã làm việc này đầy đủ; chỉ tự viết khi có lý do rõ.
- **Cache `MethodHandle`:** một bộ điều phối gọi handler theo tên lệnh, tìm `MethodHandle` một lần lúc khởi động, lưu trong map bất biến.

## 8. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Ba mức retention | JLS §9.6.4.2 | Annotation chỉ dùng lúc biên dịch không làm nặng file và lúc chạy | Quên `RUNTIME` thì framework không thấy (lab J34) |
| Tên tham số không ghi mặc định | JEP 118 | File nhỏ hơn, không lộ tên nội bộ | Framework thấy `arg0` nếu build thiếu `-parameters` |
| Generic xóa ở object, giữ ở khai báo | JLS §4.6, lab J34 | Tương thích với code trước Java 5 | Phải dùng type token để giữ kiểu đầy đủ |
| Proxy JDK chỉ cho interface | `Proxy` javadoc | Cơ chế đơn giản, không sinh lớp con | Proxy lớp cần thư viện ngoài |
| `Method.invoke` trên method handle | JEP 416 (JDK 18) | Một cơ chế chung, dễ bảo trì | Vẫn chậm hơn `MethodHandle` hằng (lab J34) |

## 9. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Annotation tự viết "không có tác dụng" | Thiếu `@Retention(RUNTIME)` | Lab J34; `method.getAnnotations()` trả rỗng |
| Spring báo không xác định được tên tham số, hoặc thấy `arg0` | Biên dịch thiếu `-parameters` (Spring 6.1+ không còn đọc tên từ thông tin debug) | Lab J34; kiểm POM cha hoặc cấu hình compiler plugin |
| `@Transactional`/`@Cacheable` không chạy | Gọi qua `this` (không qua proxy), hoặc method `private` | Đặt breakpoint, xem stack có lớp proxy không |
| Đọc JSON ra `List` các `LinkedHashMap` thay vì `List<Order>` | Truyền `List.class`, mất kiểu generic | Dùng `TypeReference<List<Order>>` (type token, §2) |
| CPU cao ở `Class.getMethod`/`getDeclaredFields` trong profiler | Tìm method/field mỗi lần gọi | Lab J34 (24 ns so với 4,8 ns); cache lại |
| `InaccessibleObjectException` | Reflection vào package không mở (JDK hoặc module) | [Encapsulation §5](../oop/encapsulation.md); `--add-opens` hoặc `opens` |

## 10. Tự giải thích theo Feynman

1. Dùng ví dụ phiếu nhập kho, giải thích reflection là gì và vì sao Jackson cần nó.
2. Một method có ba annotation với retention `SOURCE`, `CLASS`, `RUNTIME`. Reflection thấy mấy cái, và vì sao?
3. Vì sao reflection đọc được `List<String>` của một **field** nhưng không đọc được của một **object** `ArrayList`?
4. Dynamic proxy chuyển những lời gọi nào tới handler? Vì sao `@Transactional` không chạy khi method được gọi qua `this`?
5. Xếp bốn cách gọi ở §5 theo chi phí, và nói cách nào là lỗi phổ biến nhất trong code thật.
6. **Dự đoán (chưa chạy trong lab):** đổi `MethodHandle` ở lab J34 từ field `static final` sang một biến local tạo lại bằng `lookup().findVirtual` **trong** vòng lặp. Thời gian mỗi lời gọi gần với dòng nào ở bảng §5?
7. **Phát biểu sai:** "từ JDK 18 reflection dùng method handle, nên `Method.invoke` nhanh bằng gọi trực tiếp". Sửa lại bằng số đo của lab J34.
8. **Đổi một dữ kiện:** ứng dụng Spring Boot 3.2 (Spring Framework 6.1) của bạn bỏ POM cha `spring-boot-starter-parent`, chỉ import BOM và tự viết cấu hình `maven-compiler-plugin`. Chuyện gì có thể hỏng ở các controller dùng `@PathVariable Long id` (không ghi tên trong annotation)?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §2 · câu 4 → §4 · câu 5 → §5 · câu 6 → §5 · câu 7 → §5 · câu 8 → §2.

??? note "Đáp án"
    1. File `.class` chứa bản mô tả lớp (như phiếu nhập kho ghi kiện hàng có gì). Reflection đọc bản mô tả đó lúc chạy. Jackson không biết trước lớp `Order` của bạn, nên đọc bản mô tả để biết có những field/accessor nào rồi ghi hoặc đọc JSON theo đó.
    2. Một: chỉ `RUNTIME`. `SOURCE` bị javac bỏ; `CLASS` được ghi vào file nhưng JVM không đưa cho reflection (lab J34: `visible_annotations=1`).
    3. Chữ ký generic của khai báo field được ghi vào file `.class`; còn object chỉ mang lớp thật `ArrayList`, phần `<String>` bị xóa khi biên dịch (lab J34).
    4. Mọi lời gọi trên interface, kể cả `toString`, `equals`, `hashCode` (lab J34: `handler_calls=2` cho `greet` và `toString`). Gọi qua `this` là gọi thẳng object thật, không đi qua object proxy đứng trước, nên không có ai mở transaction.
    5. Trực tiếp ≈ `MethodHandle` hằng (0,22 ns) < `Method.invoke` đã cache (4,8 ns) < tìm method mỗi lần (24 ns). Lỗi phổ biến nhất là tìm method/field mỗi lần gọi.
    6. Gần dòng "tìm method mỗi lần" hoặc chậm hơn: `findVirtual` phải tìm method, kiểm quyền và tạo object handle mới mỗi lần, và JIT không coi handle đó là hằng nên không inline. (Suy luận từ lab J34; lab chưa chạy biến thể này.)
    7. Lab J34 đo `Method.invoke` khoảng 4,8 ns so với 0,22 ns của gọi trực tiếp, tức chậm hơn khoảng 20 lần. JEP 416 thống nhất cơ chế, không xóa chi phí đóng gói đối số và kiểm tra; chỉ `MethodHandle` hằng mới gần bằng gọi trực tiếp.
    8. `-parameters` đến từ POM cha, nên cấu hình mới thiếu nó; tên tham số trong file thành `arg0`, và Spring 6.1+ không còn đọc tên từ thông tin debug, nên không biết `id` ứng với biến đường dẫn nào: request lỗi lúc chạy dù code không đổi. Trên Spring 5.x/6.0 (Spring Boot 2.x, 3.0, 3.1) lỗi này không xảy ra vì Spring còn đọc thông tin debug mà Maven mặc định biên dịch kèm. Sửa bằng thêm `-parameters` hoặc ghi tên rõ `@PathVariable("id")`. (Suy luận từ lab J34 và release notes của Spring Framework 6.1; lab chưa chạy Spring MVC.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (retention, có hay không `-parameters`, interface hay lớp cho proxy, cache hay không cache) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J34
```

`ReflectLab` được biên dịch hai lần (có và không có `-parameters`); lần chạy in retention, tên tham số, chữ ký generic, proxy, rồi đo bốn cách gọi trong ba vòng.

Tự thử thêm (chưa chạy trong lab): biến thể ở câu 6.

!!! note "Java 11 khác gì"
    API reflection, `-parameters`, type token và proxy giống nhau trên Java 11. Hai khác biệt: trên Java 11, `Method.invoke` dùng cơ chế cũ (sinh bytecode "accessor" sau vài lần gọi) chứ chưa dựa trên method handle như từ JDK 18 ([JEP 416](https://openjdk.org/jeps/416)); và reflection vào nội bộ JDK vẫn chạy được kèm cảnh báo (lab J31). Dự án Java 11 thường ở Spring 5.x, vốn còn đọc tên tham số từ thông tin debug, nên thiếu `-parameters` chưa gây lỗi; nâng lên Spring Framework 6.1 (Spring Boot 3.2) là lúc lỗi này lộ ra. Lab J34 chỉ đo trên JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [Jackson](json_jackson.md): một thư viện dựa hoàn toàn vào reflection và type token.
- [Bean Validation](bean_validation.md): đọc annotation `RUNTIME` để kiểm dữ liệu.
- [GraalVM native image](../modern/graalvm_native.md): vì sao reflection phải khai báo trước.
- [Java modules](../modern/java_modules.md): `opens` cho reflection.
