---
title: "JSON Processing với Jackson (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Jackson 2.21.9 (com.fasterxml.jackson) và 3.1.9 (tools.jackson), annotations 2.21, các bản Spring Boot 4.2.1 quản lý; JSTEP-2 (thay đổi mặc định của Jackson 3); Spring Boot 3.5 và 4 (cấu hình mapper tự động); JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J36, J34; khung \"Java 11 khác gì\""
source_count: 12
---

# JSON Processing với Jackson (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Reflection](reflection_annotations.md), [Records](../modern/records.md) · Học tiếp: [Bean Validation](bean_validation.md), [Serialization](serialization.md).

**Bài này dành cho ai:** người đọc và ghi JSON hằng ngày qua Spring hay `ObjectMapper`, chuẩn bị nâng lên Spring Boot 4 (Jackson 3), và muốn biết những chỗ hành vi **đổi mà không báo lỗi**.

**Học xong bạn làm được:**

1. Giải thích Jackson biến một object thành JSON và ngược lại như thế nào, và vì sao phải dùng chung một `ObjectMapper`.
2. Liệt kê các mặc định khác nhau giữa Jackson 2 và Jackson 3, kèm hậu quả cụ thể, trước khi nâng cấp.
3. Đọc JSON không tin cậy an toàn: giới hạn tài nguyên, kiểu đa hình theo tên logic, số tiền không mất chính xác.

Nguồn: [Jackson 3.0 release notes](https://github.com/FasterXML/jackson/wiki/Jackson-Release-3.0), [JSTEP-2](https://github.com/FasterXML/jackson-future-ideas/wiki/JSTEP-2) (danh sách mặc định đổi ở 3.0 và lý do), [Deserialization Features](https://github.com/FasterXML/jackson-databind/wiki/Deserialization-Features), [`StreamReadConstraints` 2.21](https://github.com/FasterXML/jackson-core/blob/2.21/src/main/java/com/fasterxml/jackson/core/StreamReadConstraints.java), [Spring Boot: JSON](https://docs.spring.io/spring-boot/reference/features/json.html). Số đo lấy từ lab **J36** (`docs/java/labs/dataapp/src/main/java/lab/JsonLab.java`), lần chạy `t11-lab-2026-12-26-r24` (các dòng enum, thứ tự property, token thừa và mapper dựng theo Spring Boot 3: lần chạy `r32`; lần `r31` giữ lại vì kiểm tra enum in nhầm `toString`): cùng một input chạy qua Jackson 2.21.9 và 3.1.9 với cấu hình mặc định.

<span id="what-jackson-la-gi"></span>
<span id="components-3-module-loi"></span>

## 1. Jackson gồm ba tầng

| Tầng | Artifact (2.x / 3.x) | Làm gì |
|---|---|---|
| Đọc/ghi token | `jackson-core` (`com.fasterxml.jackson.core` / `tools.jackson.core`) | Tách JSON thành token (`{`, tên field, số, chuỗi...) và ngược lại |
| Annotation | `jackson-annotations` (`com.fasterxml.jackson.annotation`, **dùng chung** cho cả 2.x và 3.x) | `@JsonProperty`, `@JsonTypeInfo`... |
| Ánh xạ object | `jackson-databind` (`com.fasterxml.jackson.databind` / `tools.jackson.databind`) | Dùng reflection để nối token với field/constructor của lớp Java |

Jackson 3 đổi tên package (trừ annotation), nên Jackson 2 và 3 chạy được **cùng lúc** trong một ứng dụng; lab J36 làm đúng như vậy để so hai bản. Spring Boot 4.2.1 quản lý cả hai (2.21.9 và 3.1.9) và mặc định dùng Jackson 3 ([Spring Boot: JSON](https://docs.spring.io/spring-boot/reference/features/json.html)).

<span id="how-3-cach-xu-ly-json"></span>
<span id="1-data-binding-pho-bien-nhat-pojo-json"></span>
<span id="2-tree-model-jsonnode-khi-cau-truc-ongkhong-biet-truoc"></span>
<span id="3-streaming-api-kiem-soat-token-va-dung-it-bo-nho-file-json-lon"></span>

## 2. Ba cách xử lý JSON

1. **Data binding** (`mapper.readValue(json, Order.class)`): JSON thành object Java có kiểu. Cách phổ biến nhất.
2. **Cây** (`mapper.readTree(json)` trả `JsonNode`): khi cấu trúc chưa biết trước hoặc chỉ cần vài field.
3. **Streaming** (`JsonParser` đọc từng token): khi file JSON lớn hơn bộ nhớ, ví dụ một mảng hàng triệu dòng. Bạn chỉ giữ một phần tử mỗi lúc.

Data binding chạy thế nào: lần đầu gặp lớp `Order`, Jackson dùng reflection đọc bản mô tả lớp (field, getter, constructor, annotation) và dựng một **bộ chuyển đổi** cho lớp đó, rồi lưu lại. Các lần sau chỉ dùng bộ chuyển đổi đã lưu. Đây là cùng nguyên tắc "tìm một lần, lưu lại" ở [Reflection §5](reflection_annotations.md).

<span id="how-objectmapper-cau-hinh-thread-safety"></span>

## 3. Dùng chung một `ObjectMapper`

Bộ chuyển đổi ở §2 được lưu **trong mapper**. Tạo mapper mới cho mỗi lần gọi là vứt bỏ chúng và dựng lại từ đầu. **Lab J36**, ghi một record nhỏ 20.000 lần (vòng thứ 3; µs mỗi lần ghi):

| | Mapper dùng chung | Mapper mới mỗi lần |
|---|---|---|
| Jackson 2 | 0,2 | 11,4 |
| Jackson 3 | 0,6 | 18,1 |

Chậm hơn khoảng 30–60 lần. `ObjectMapper` an toàn khi nhiều thread dùng chung **sau khi** đã cấu hình xong. Jackson 3 làm điều này chặt hơn: mapper được tạo bằng builder (`JsonMapper.builder()...build()`) và không đổi cấu hình được sau đó. Trong Spring, hãy inject mapper do framework tạo thay vì `new ObjectMapper()`.

<span id="unknown-field-strict-hay-tolerant"></span>
<span id="how-java-time-optional-bay-thuong-gap"></span>

## 4. Mặc định khác nhau giữa Jackson 2 và 3

Đây là phần cần đọc trước khi nâng cấp. **Lab J36**, cấu hình mặc định, cùng input:

| Input | Jackson 2.21.9 | Jackson 3.1.9 |
|---|---|---|
| JSON có field lạ `"extra":2` | `UnrecognizedPropertyException` | Bỏ qua, đọc được `Item[id=1, name=a]` |
| `{"qty":null}` vào field `int qty` | `qty = 0` | `MismatchedInputException` |
| `{}` vào field `int qty` (thiếu field) | `qty = 0` | `qty = 0` |
| Ghi `LocalDate`, `Instant` không cấu hình gì | `InvalidDefinitionException` (cần module `jsr310`) | `{"day":"2026-12-26","at":"2026-12-26T01:02:03Z"}` |
| Ghi `LocalDate`, `Instant` với module `jsr310` | `{"day":[2026,12,26],"at":1798246923.000000000}` | (như trên) |

Lab J36 (lần chạy `t11-lab-2026-12-26-r32`) đo thêm ba thay đổi ít người để ý:

| Input | Jackson 2.21.9 | Jackson 3.1.9 |
|---|---|---|
| Ghi enum `PAID` có `toString()` trả `"paid-status"` | `"PAID"` (theo tên) | `"paid-status"` (theo `toString`) |
| Đọc `"PAID"` vào enum đó | `PAID` | `InvalidFormatException` |
| Ghi class có field khai báo `zeta` rồi `alpha` | `{"zeta":1,"alpha":2}` | `{"alpha":2,"zeta":1}` (sắp theo chữ cái) |
| Đọc `{"id":1,"name":"a"} {"id":2}` (thừa token phía sau) | Đọc object đầu, bỏ phần sau | `MismatchedInputException` |

Các thay đổi này khớp với danh sách trong [JSTEP-2](https://github.com/FasterXML/jackson-future-ideas/wiki/JSTEP-2): `FAIL_ON_UNKNOWN_PROPERTIES` thành `false` ("JSON producers and consumers often evolve independently"), `FAIL_ON_NULL_FOR_PRIMITIVES` thành `true`, `WRITE_DATES_AS_TIMESTAMPS` thành `false` (ghi ngày giờ dạng chuỗi ISO-8601), cùng `READ_ENUMS_USING_TO_STRING`/`WRITE_ENUMS_USING_TO_STRING`, `SORT_PROPERTIES_ALPHABETICALLY` và `FAIL_ON_TRAILING_TOKENS` thành `true`.

**Bảng trên là mapper "trần"** (`new ObjectMapper()`, `JsonMapper.builder().build()`). Hậu quả khi nâng cấp phụ thuộc mapper nào ứng dụng thật sự dùng:

Cột trái theo lab J36; cột phải theo tài liệu Spring Boot 3.5 và 4 (mã nguồn `JacksonAutoConfiguration` của Boot 4.2.1 giữ mặc định của Jackson 3 trừ khi bật `use-jackson2-defaults`), không phải số đo của lab.

| Đổi gì khi lên Jackson 3 | Code tự tạo mapper trần | Mapper Spring Boot tự cấu hình (Boot 3 → Boot 4) |
|---|---|---|
| Field lạ bị bỏ qua | **Đổi**: lỗi gõ sai của bên gọi không còn bị bắt | Không đổi: Boot 3 đã tắt `FAIL_ON_UNKNOWN_PROPERTIES` ([Spring Boot 3.5](https://docs.spring.io/spring-boot/3.5/how-to/spring-mvc.html)) |
| Ngày giờ ghi chuỗi ISO | **Đổi**: client parse mảng/số cũ sẽ hỏng | Không đổi: Boot 3 đã tắt `WRITE_DATES_AS_TIMESTAMPS` và đăng ký module `jsr310` |
| `null` cho kiểu nguyên thủy | **Đổi**, có báo lỗi (`MismatchedInputException`) | **Đổi**, có báo lỗi |
| Enum ghi và đọc theo `toString` | **Đổi, không báo gì** khi ghi; đọc tên cũ thì lỗi | **Đổi**, như cột trái |
| Property sắp theo chữ cái | **Đổi, không báo gì** | **Đổi, không báo gì** |
| Thừa token phía sau | **Đổi**, có báo lỗi | **Đổi**, có báo lỗi |

Lab J36 dựng thêm một mapper Jackson 2 theo đúng mô tả của tài liệu Boot 3.5 (tắt hai tính năng trên, đăng ký `JavaTimeModule`): nó đọc được JSON có field lạ và ghi ngày `"2026-12-26"`, giống Jackson 3; còn `null` cho `int` vẫn thành 0 (lần chạy r32). Spring Boot 4 có thuộc tính `spring.jackson.use-jackson2-defaults=true` để dùng các mặc định "gần nhất có thể" với những gì Boot đã dùng cho Jackson 2 ([Spring Boot: Jackson](https://docs.spring.io/spring-boot/how-to/spring-mvc.html)). Mapper ứng dụng dùng có thể đã bị cấu hình thêm ở chỗ khác; cách chắc chắn là in giá trị thật (`mapper.isEnabled(...)`), không đoán.

!!! warning "Dễ nhầm"
    "Nâng Spring Boot lên 4 thì field lạ bắt đầu bị bỏ qua và ngày giờ đổi định dạng." Với mapper Boot tự cấu hình, hai điều đó **đã đúng từ Boot 3**. Thứ đổi thật khi lên Boot 4 là enum theo `toString` và thứ tự property: cả hai **không báo lỗi gì**, ứng dụng chạy nhưng JSON ra khác đi (lab J36, r32). Còn code tự `new ObjectMapper()` thì đổi theo mọi dòng của bảng đầu. Viết test so khớp JSON của các API quan trọng trên cả hai bản trước khi nâng.

<span id="how-cac-annotation-cot-loi"></span>
<span id="object-bat-bien-record"></span>

## 5. Annotation hay dùng và record

| Annotation | Làm gì |
|---|---|
| `@JsonProperty("order_id")` | Tên field trong JSON khác tên trong Java |
| `@JsonIgnore` | Không ghi, không đọc field này |
| `@JsonInclude(NON_NULL)` | Không ghi field có giá trị `null` |
| `@JsonFormat(pattern = ...)` | Định dạng ngày giờ, số |
| `@JsonCreator` | Chỉ constructor/factory dùng để tạo object khi đọc |

**Record** được hỗ trợ sẵn ở cả hai bản: lab J36 ghi rồi đọc lại `Item[id=7, name=b]` không cần annotation nào. Jackson đọc qua constructor chuẩn của record, nên kiểm tra trong compact constructor chạy khi đọc JSON. Đây là cách tốt để làm DTO bất biến ([Records](../modern/records.md)).

<span id="how-custom-serializer-deserializer"></span>

Khi một kiểu không ánh xạ thẳng được (tiền tệ tự viết, định dạng ngày đặc biệt của đối tác), viết `JsonSerializer`/`JsonDeserializer` riêng (Jackson 3 đổi tên thành `ValueSerializer`/`ValueDeserializer`) và đăng ký qua module. Giữ chúng nhỏ và có test.

## 6. Số: tiền, số lớn, số thực

**Lab J36**:

```text
float_into_object|j2=Double|j3=Double
bigdecimal_scale|j2={"amount":1.10}|j3={"amount":1.10}
big_long|j2={"id":9007199254740993}|j3={"id":9007199254740993}
```

- Đọc số thực vào kiểu không rõ (`Map`, `Object`) cho ra `Double`: `0.1` đã thành số nhị phân gần đúng. Với tiền, luôn đọc vào field kiểu `BigDecimal` (hoặc bật `USE_BIG_DECIMAL_FOR_FLOATS`).
- `BigDecimal("1.10")` được ghi giữ nguyên số chữ số thập phân (`1.10`).
- Số `long` 9007199254740993 được ghi đúng là số. Nhưng JavaScript lưu mọi số bằng `double`, chỉ chính xác tới 2⁵³ (9007199254740992): trình duyệt đọc số này thành 9007199254740992. ID 64 bit gửi cho frontend nên ghi dạng chuỗi.

<span id="how-polymorphic-typing-va-rui-ro-bao-mat"></span>
<span id="default-typing-lo-hong-rce"></span>

## 7. Kiểu đa hình: dùng tên logic, không dùng tên lớp

Khi field có kiểu là interface (`Payment`) và JSON có thể là `Card` hoặc `Bank`, Jackson cần một trường chỉ loại. **Lab J36** với `@JsonTypeInfo(use = Id.NAME, property = "type")` và danh sách `@JsonSubTypes`:

```text
poly_written|j2={"type":"card","last4":"1111"}|j3={"type":"card","last4":"1111"}
poly_known|j2=Card[last4:4242]|j3=Card[last4:4242]
poly_unknown|j2=InvalidTypeIdException|j3=InvalidTypeIdException
```

Tên `"card"` do bạn đặt, và chỉ những tên trong danh sách được chấp nhận: `"wire"` bị từ chối.

Cách nguy hiểm là để JSON mang **tên lớp Java** (`Id.CLASS`) hoặc bật "default typing" cho mọi kiểu `Object`. Khi đó dữ liệu đầu vào chọn lớp nào được tạo, giống hệt vấn đề của Java serialization ([Serialization §6](serialization.md)). Nhiều lỗ hổng của Jackson 2 đến từ cấu hình này với một lớp "gadget" nằm sẵn trên classpath. Từ 2.10, cấu hình default typing phải kèm một `PolymorphicTypeValidator` liệt kê kiểu được phép, vì cách chặn theo danh sách cấm "has proven insufficient" ([Jackson 2.10 release notes](https://github.com/FasterXML/jackson/wiki/Jackson-Release-2.10)). Quy tắc: dùng `Id.NAME` với danh sách đóng; nếu kiểu cha là sealed interface, danh sách đó trùng với `permits`.

<span id="how-gioi-han-tai-nguyen-khi-oc-json-khong-tin-cay"></span>

## 8. Giới hạn tài nguyên khi đọc JSON không tin cậy

Một request JSON có thể được viết để làm cạn bộ nhớ hoặc CPU: một số dài hàng triệu chữ số (parse `BigDecimal` rất tốn), một chuỗi khổng lồ, hay mảng lồng nhau hàng chục nghìn tầng (tràn stack). Từ 2.15, Jackson có `StreamReadConstraints` với giới hạn mặc định. **Lab J36** đọc các giá trị mặc định và thử vượt chúng:

| Giới hạn | Jackson 2.21.9 | Jackson 3.1.9 |
|---|---|---|
| Độ dài một số (chữ số) | 1.000 | 1.000 |
| Độ dài một chuỗi (ký tự) | 20.000.000 | 100.000.000 |
| Độ sâu lồng nhau | 1.000 | **500** |
| Độ dài cả tài liệu | không giới hạn (`-1`) | không giới hạn (`-1`) |

Số 1.001 chữ số và mảng lồng 1.001 tầng bị cả hai bản từ chối (`StreamConstraintsException`). Mảng lồng **501** tầng: Jackson 2 đọc được, Jackson 3 từ chối. Dữ liệu hợp lệ của bạn hiếm khi sâu như vậy, nhưng nếu có (cây danh mục, JSON sinh tự động), nâng cấp sẽ làm nó lỗi.

Không có giới hạn mặc định cho cả tài liệu: hãy giới hạn kích thước body ở tầng web server/gateway.

<span id="compare-jackson-vs-cac-thu-vien-khac"></span>
<span id="when-chon-cach-xu-ly-nao"></span>
<span id="trade-offs"></span>

## 9. Chọn cách nào

| Tình huống | Chọn | Vì sao |
|---|---|---|
| API REST, DTO biết trước | Data binding với record | Kiểu rõ, ít code |
| JSON lạ, chỉ cần vài field | `JsonNode` | Không phải viết lớp cho cả cấu trúc |
| File hoặc response hàng trăm MB | Streaming `JsonParser` | Bộ nhớ không phụ thuộc kích thước |
| Thư viện nhỏ, không cần Jackson | Gson, JSON-B (Yasson) | Ít phụ thuộc hơn; mặc định và tính năng khác Jackson |
| Hiệu năng cực cao | Sinh code lúc biên dịch (ví dụ DSL-JSON) | Không dùng reflection lúc chạy |

<span id="real-world-usage"></span>

Ví dụ thực tế:

- **Nâng Spring Boot 3 lên 4:** viết test so khớp JSON vào/ra của các endpoint chính chạy trên cả hai bản; quyết định rõ cho các mặc định đổi ở bảng thứ hai của §4 (enum, thứ tự property, `null` cho kiểu nguyên thủy, token thừa), hoặc bật `spring.jackson.use-jackson2-defaults` trong giai đoạn chuyển; tìm cả những chỗ code tự tạo mapper trần.
- **Tích hợp với đối tác gửi thêm field mới:** mặc định của Jackson 3 (bỏ qua field lạ) giúp không gãy khi đối tác thêm field; nhưng hãy log hoặc đếm field lạ nếu cần phát hiện thay đổi hợp đồng.
- **Tiền và ID:** `BigDecimal` cho tiền, chuỗi cho ID 64 bit gửi tới JavaScript.

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lưu bộ chuyển đổi theo lớp trong mapper | Kiến trúc databind | Nhanh sau lần đầu | Mapper mới mỗi lần thì chậm 30–60 lần (lab J36) |
| Jackson 3 bỏ qua field lạ | JSTEP-2 | Không gãy khi bên gửi thêm field | Lỗi gõ sai tên field không bị bắt |
| Jackson 3 từ chối `null` cho primitive | JSTEP-2 | Không âm thầm biến `null` thành 0 | Client cũ gửi `null` bị lỗi |
| Jackson 3 ghi ngày giờ dạng ISO | JSTEP-2 | Dễ đọc, đúng chuẩn | Client parse số/mảng cũ bị hỏng |
| Giới hạn đọc mặc định (2.15+) | `StreamReadConstraints` | Chống JSON được viết để làm cạn tài nguyên | Dữ liệu hợp lệ quá sâu/dài bị từ chối (lab J36) |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `UnrecognizedPropertyException` | Jackson 2 với field lạ (mặc định) | Lab J36; `@JsonIgnoreProperties(ignoreUnknown = true)` hoặc cấu hình mapper |
| Sau khi nâng cấp, field gõ sai không còn bị báo lỗi | Jackson 3 bỏ qua field lạ (với mapper trần; mapper Boot đã bỏ qua từ Boot 3) | Lab J36; bật lại `FAIL_ON_UNKNOWN_PROPERTIES` nếu cần |
| Sau khi lên Spring Boot 4, enum trong JSON đổi giá trị hoặc thứ tự field đổi | Jackson 3 dùng `toString` cho enum và sắp property theo chữ cái | Lab J36 (r32); `spring.jackson.use-jackson2-defaults` hoặc cấu hình lại hai tính năng |
| `MismatchedInputException` khi field `int` nhận `null` | Jackson 3, `FAIL_ON_NULL_FOR_PRIMITIVES = true` | Lab J36; dùng `Integer` hoặc sửa client |
| `InvalidDefinitionException: Java 8 date/time type ... not supported` | Jackson 2 thiếu module `jsr310` | Lab J36; đăng ký `JavaTimeModule` |
| Frontend đọc sai ngày giờ sau nâng cấp | Mapper trần đổi từ số/mảng sang ISO | Lab J36; so response trước và sau |
| `StreamConstraintsException` | Số, chuỗi hoặc độ sâu vượt giới hạn | Lab J36; kiểm dữ liệu, chỉ nới giới hạn khi chắc chắn |
| CPU cao trong `ObjectMapper.<init>` hoặc tạo serializer | Tạo mapper mỗi lần gọi | Lab J36; dùng chung một mapper |
| Đọc JSON ra `LinkedHashMap` thay vì đối tượng | Truyền `List.class`, mất kiểu generic | `TypeReference<List<Order>>` ([Reflection §2](reflection_annotations.md)) |

## 12. Tự giải thích theo Feynman

1. Kể ba tầng của Jackson và nói tầng nào dùng chung giữa bản 2 và bản 3.
2. Vì sao tạo `ObjectMapper` mới cho mỗi lần gọi chậm hơn hàng chục lần? Trả lời bằng chữ "bộ chuyển đổi".
3. Liệt kê ba mặc định đổi giữa Jackson 2 và 3, mỗi cái kèm một hậu quả thực tế.
4. Vì sao không nên đọc số tiền vào `Map` hay `Object`?
5. `@JsonTypeInfo(use = Id.NAME)` khác `Id.CLASS` thế nào về an toàn?
6. **Dự đoán (chưa chạy trong lab):** một client gửi `{"id":1,"name":"a","nmae":"b"}` (gõ sai) tới một API Spring Boot 4 dùng Jackson 3 mặc định, với DTO là record `Item(long id, String name)`. API nhận được gì? Còn với Spring Boot 3 (Jackson 2) và mapper mặc định của thư viện?
7. **Phát biểu sai:** "Jackson 3 an toàn hơn Jackson 2 ở mọi giới hạn đọc". Sửa lại bằng bảng ở §8.
8. **Đổi một dữ kiện:** field `qty` trong lab J36 đổi từ `int` sang `Integer`. Kết quả của dòng `{"qty":null}` trên Jackson 3 thay đổi thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2, §3 · câu 3 → §4 · câu 4 → §6 · câu 5 → §7 · câu 6 → §4 · câu 7 → §8 · câu 8 → §4.

??? note "Đáp án"
    1. `jackson-core` (token), `jackson-annotations` (annotation), `jackson-databind` (ánh xạ object). `jackson-annotations` dùng chung, vẫn ở package `com.fasterxml.jackson.annotation`.
    2. Mapper lưu bộ chuyển đổi dựng bằng reflection cho mỗi lớp. Mapper mới phải dựng lại từ đầu mỗi lần (lab J36: 11,4 so với 0,2 µs với Jackson 2; 18,1 so với 0,6 µs với Jackson 3).
    3. Field lạ: 2 báo lỗi, 3 bỏ qua (lỗi gõ sai không bị bắt). `null` cho primitive: 2 cho 0, 3 báo lỗi (client cũ gửi `null` bị hỏng). Ngày giờ: 2 với module ghi số/mảng, 3 ghi chuỗi ISO (client parse định dạng cũ bị hỏng). Tất cả đo ở lab J36.
    4. Số thực vào kiểu không rõ thành `Double` (lab J36), một số nhị phân gần đúng: `0.1` không biểu diễn chính xác được. Đọc vào `BigDecimal` để giữ đúng giá trị.
    5. `Id.NAME` chỉ chấp nhận các tên trong danh sách bạn khai báo (lab J36: `"wire"` bị từ chối). `Id.CLASS` để JSON mang tên lớp Java, nên dữ liệu đầu vào chọn lớp được tạo, mở đường cho gadget như Java serialization.
    6. Spring Boot 4 / Jackson 3: field `nmae` bị bỏ qua, API nhận `Item[id=1, name=a]` mà không báo gì. Spring Boot 3: **cũng bỏ qua**, vì mapper Boot tự cấu hình đã tắt `FAIL_ON_UNKNOWN_PROPERTIES`. Chỉ mapper trần của Jackson 2 mới ném `UnrecognizedPropertyException`. (Suy luận từ lab J36, r24 và r32: mapper trần và mapper dựng theo tài liệu Boot 3.5; lab chưa chạy qua Spring MVC.)
    7. Jackson 3 chặt hơn ở độ sâu lồng nhau (500 so với 1.000) nhưng **lỏng hơn** ở độ dài chuỗi (100 triệu so với 20 triệu ký tự); giới hạn số giống nhau (1.000), và cả hai không giới hạn kích thước tài liệu (lab J36).
    8. Với `Integer`, `null` là giá trị hợp lệ: Jackson 3 đọc được và `qty = null`, không ném lỗi. `FAIL_ON_NULL_FOR_PRIMITIVES` chỉ áp cho kiểu nguyên thủy. (Suy luận từ tên và mô tả của tính năng trong JSTEP-2; lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (Jackson 2 hay 3, kiểu nguyên thủy hay đối tượng, tên logic hay tên lớp) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`, phần mở rộng ở `r32`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J36
```

Project Maven `dataapp/` được build trong image `maven:3.9-eclipse-temurin-21` (JDK 21.0.12.1). `JsonLab` in mỗi dòng theo dạng `j2=...|j3=...`, rồi đo mapper dùng chung và mapper mới trong ba vòng.

Tự thử thêm (chưa chạy trong lab): câu 6 qua một controller Spring Boot thật, và câu 8.

!!! note "Java 11 khác gì"
    Jackson 2.x chạy trên Java 8 trở lên, nên dự án Java 11 dùng Jackson 2 với các mặc định ở cột trái của bảng §4. Jackson 3 cần Java 17 ([Jackson 3.0 release notes](https://github.com/FasterXML/jackson/wiki/Jackson-Release-3.0)), Spring Boot 4 cũng vậy: nâng lên Spring Boot 4 nghĩa là đồng thời rời Java 11 và đổi các mặc định JSON. Record (DTO bất biến đọc qua constructor) cần Java 16.

<span id="ghi-chu-chu-e-tiep-theo"></span>
<span id="tai-lieu-chinh-thuc-e-kiem-tra-theo-majorminor-version"></span>

## 14. Học tiếp

- [Bean Validation](bean_validation.md): kiểm dữ liệu sau khi Jackson đã đọc xong.
- [Serialization](serialization.md): vì sao kiểu đa hình theo tên lớp nguy hiểm.
- [Reflection](reflection_annotations.md): type token và chi phí của reflection.
- Tài liệu chính thức theo phiên bản: [jackson-docs](https://github.com/FasterXML/jackson-docs).
