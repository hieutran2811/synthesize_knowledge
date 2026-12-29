---
title: "Bean Validation / Hibernate Validator (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Jakarta Validation 3.1 (jakarta.validation-api 3.1.1); Hibernate Validator 9.1.6.Final; Expressly 6.0.0; các bản Spring Boot 4.2.1 quản lý; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J37; khung \"Java 11 khác gì\""
source_count: 7
---

# Bean Validation / Hibernate Validator (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Reflection](reflection_annotations.md), [Jackson](json_jackson.md) · Học tiếp: [Encapsulation](../oop/encapsulation.md), [Testing](testing.md).

**Bài này dành cho ai:** người gắn `@NotNull`, `@Size` lên DTO và tin rằng dữ liệu đã được kiểm, rồi một ngày thấy một object lồng bên trong lọt qua mà không có lỗi nào.

**Học xong bạn làm được:**

1. Đoán đúng constraint nào chạy, constraint nào im lặng bỏ qua, cho một object bất kỳ.
2. Dùng đúng `@Valid` (đi sâu vào object lồng), nhóm kiểm tra (group), constraint cấp lớp và constraint trên tham số method.
3. Biết cái giá của validation và một rủi ro bảo mật khi đưa dữ liệu người dùng vào message lỗi.

Đặc tả: [Jakarta Validation 3.1](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1); cài đặt tham chiếu Hibernate Validator 9.1.6 (mã nguồn [`ExpressionLanguageFeatureLevel`](https://github.com/hibernate/hibernate-validator/blob/9.1.6.Final/engine/src/main/java/org/hibernate/validator/messageinterpolation/ExpressionLanguageFeatureLevel.java); trang tài liệu của Hibernate trả lỗi 526 khi soạn bài nên chưa dẫn được). Số đo lấy từ lab **J37** (`docs/java/labs/dataapp/src/main/java/lab/ValidationLab.java`), lần chạy `t11-lab-2026-12-26-r24`.

<span id="what-bean-validation-la-gi"></span>
<span id="components-kien-truc"></span>

## 1. Khai báo luật một lần, kiểm ở mọi nơi

Thay vì rải `if (name == null || name.isBlank()) throw ...` khắp các service, Bean Validation cho bạn **khai báo luật ngay trên dữ liệu** bằng annotation, rồi một bộ kiểm (`Validator`) đọc các annotation đó bằng reflection và trả về danh sách vi phạm.

| Thành phần | Vai trò |
|---|---|
| Đặc tả Jakarta Validation (`jakarta.validation.*`) | Định nghĩa annotation chuẩn và API (`Validator`, `ConstraintViolation`) |
| Hibernate Validator | Cài đặt thật của đặc tả (là "engine" mà Spring dùng) |
| Một cài đặt Expression Language (Expressly) | Thay biến trong message lỗi (`{min}`, `${validatedValue}`) |
| `ValidatorFactory` → `Validator` | Factory tốn kém, tạo một lần; `Validator` dùng chung giữa các thread |

Annotation tự nó không kiểm gì ([Reflection §3](reflection_annotations.md)): phải có ai đó gọi `validator.validate(obj)`. Trong Spring, việc gọi đó xảy ra khi tham số controller có `@Valid`, hoặc khi lớp có `@Validated` (qua proxy).

<span id="how-cac-constraint-built-in"></span>
<span id="phan-biet-notnull-vs-notempty-vs-notblank-hay-nham"></span>

## 2. Hầu hết constraint bỏ qua `null`

Đây là nguồn bất ngờ số một. **Lab J37**, ba field cùng nhận một giá trị, gắn `@NotNull`, `@NotEmpty`, `@NotBlank`:

| Giá trị | `@NotNull` | `@NotEmpty` | `@NotBlank` |
|---|---|---|---|
| `null` | vi phạm | vi phạm | vi phạm |
| `""` | hợp lệ | vi phạm | vi phạm |
| `"  "` (chỉ khoảng trắng) | hợp lệ | hợp lệ | vi phạm |
| `"a"` | hợp lệ | hợp lệ | hợp lệ |

Và một object có `@Size(min = 3) String code` cùng `@Email String email`, cả hai đều `null`:

```text
optional|null_size_and_email_violations=0
```

Không có vi phạm nào. Theo đặc tả ([constraint có sẵn](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1#builtinconstraints), ví dụ [`@Size`](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1#builtinconstraints-size)), các constraint như `@Size`, `@Email`, `@Pattern`, `@Min` coi `null` là **hợp lệ**: chúng chỉ kiểm khi có giá trị. Muốn bắt buộc có giá trị thì phải thêm `@NotNull` (hoặc `@NotBlank` với chuỗi). Thiết kế này để một field tùy chọn vẫn có định dạng được kiểm khi được điền.

<span id="how-chay-validation-thu-cong-khong-can-spring"></span>

## 3. Chạy thủ công, và cái giá

```java
ValidatorFactory factory = Validation.buildDefaultValidatorFactory();   // một lần cho cả ứng dụng
Validator validator = factory.getValidator();                            // dùng chung giữa các thread
Set<ConstraintViolation<Order>> violations = validator.validate(order);
```

**Lab J37** đo:

```text
cost|factory_ms=128|first_validate_ms=60|later_validate_us=7
```

- Tạo factory: khoảng 128 ms (nạp lớp, đọc cấu hình, khởi động EL).
- Lần `validate` đầu tiên cho một lớp: khoảng 60 ms, vì Hibernate Validator đọc annotation của lớp bằng reflection và lưu lại mô tả.
- Các lần sau: khoảng 7 µs cho một object có vài object lồng.

Cùng nguyên tắc với `ObjectMapper` ([Jackson §3](json_jackson.md)): **tạo factory một lần**. Tạo factory trong mỗi request là thêm hàng trăm mili giây.

<span id="how-valid-cascade-vs-validated-spring-groups"></span>
<span id="cascade-voi-valid"></span>
<span id="how-container-element-cascading-bean-validation-20"></span>

## 4. Không có `@Valid` thì không đi sâu

Bộ kiểm chỉ kiểm constraint trên **chính object** bạn đưa vào. Field trỏ tới object khác chỉ được kiểm sâu khi field đó có `@Valid` ([đặc tả: graph validation](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1#constraintdeclarationvalidationprocess-requirements-graphvalidation)). **Lab J37**, một `Order` có:

```java
public Customer plainCustomer = new Customer("");      // Customer.name có @NotBlank, nhưng field không có @Valid
@Valid public Customer validCustomer = new Customer("");
public List<@Valid Line> lines = List.of(new Line(1), new Line(-2));    // Line.qty có @Positive
public List<@NotNull String> tags = Arrays.asList("a", null);
```

```text
cascade|default_group=lines[1].qty,tags[1].<list element>,validCustomer.name
```

- `validCustomer.name` bị bắt; `plainCustomer.name` (cùng giá trị rỗng) **lọt qua** vì thiếu `@Valid`.
- Constraint trên **phần tử của collection** (từ Bean Validation 2.0) hoạt động: `List<@Valid Line>` kiểm từng `Line`, `List<@NotNull String>` kiểm từng chuỗi. Đường dẫn vi phạm chỉ rõ phần tử thứ mấy (`lines[1].qty`).

!!! warning "Dễ nhầm"
    "DTO có `@Valid` trên tham số controller thì mọi object bên trong đều được kiểm." Không: `@Valid` ở tham số chỉ kiểm object gốc. Mỗi field trỏ tới object khác (địa chỉ, khách hàng, danh sách dòng) cần `@Valid` riêng, nếu không thì constraint bên trong bị bỏ qua mà không báo gì (lab J37: `plainCustomer`).

<span id="validation-groups-rang-buoc-khac-nhau-theo-ngu-canh"></span>

## 5. Nhóm: luật khác nhau theo ngữ cảnh

Một DTO dùng cho cả "tạo mới" lẫn "cập nhật": khi tạo, `id` phải trống; khi cập nhật, `id` bắt buộc. Gán constraint vào một **nhóm** (một interface rỗng làm nhãn):

```java
@Null(groups = OnCreate.class) public Long id;
```

**Lab J37**:

```text
groups|on_create=id
```

Kiểm với nhóm mặc định thì `id = 5` không bị báo (dòng `cascade` ở §4 không có `id`); kiểm với `OnCreate` thì bị báo. Constraint không ghi `groups` thuộc nhóm `Default` ([đặc tả: nhóm](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1#constraintdeclarationvalidationprocess-groupsequence)). Trong Spring, chọn nhóm bằng `@Validated(OnCreate.class)` thay cho `@Valid`.

Nhóm hữu ích nhưng dễ rối: nếu cần nhiều hơn hai, ba nhóm, thường tách hai DTO riêng (`CreateOrderRequest`, `UpdateOrderRequest`) dễ hiểu hơn.

<span id="how-custom-constraint"></span>
<span id="cross-field-validation-rang-buoc-cap-class"></span>
<span id="how-method-validation-validate-tham-soreturn"></span>

## 6. Constraint tự viết, cấp lớp, và trên method

- **Constraint tự viết:** một annotation có `@Constraint(validatedBy = ...)` cộng một lớp cài `ConstraintValidator`. Dùng khi luật là nghiệp vụ (mã số thuế hợp lệ, mã sản phẩm tồn tại).
- **Cấp lớp (so sánh nhiều field):** đặt annotation lên **lớp** để validator nhận cả object. Lab J37: `@ValidRange` trên `Period(from=5, to=1)` cho 1 vi phạm, với đường dẫn rỗng (thuộc về cả object, không thuộc field nào).
- **Trên tham số và giá trị trả về của method:** `validator.forExecutables().validateParameters(...)`. Lab J37: `transfer(@Positive long amount)` với `-5` cho 1 vi phạm. Spring dùng cơ chế này khi lớp có `@Validated`, qua proxy, nên lời gọi qua `this` không được kiểm ([Reflection §4](reflection_annotations.md)).

## 7. Message lỗi: ngôn ngữ và một rủi ro bảo mật

<span id="how-i18n-message-interpolation"></span>

**Ngôn ngữ.** Message mặc định lấy theo `Locale` từ các file `ValidationMessages` đi kèm Hibernate Validator ([đặc tả: cách tạo message](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1#validationapi-message-defaultmessageinterpolation)). **Lab J37** với cùng vi phạm `@NotBlank`:

```text
locale|tag=en|message=must not be blank
locale|tag=fr|message=ne doit pas être vide
locale|tag=vi|message=must not be blank
```

Không có bản tiếng Việt đi kèm: với locale `vi`, message rơi về tiếng Anh. Muốn message tiếng Việt, tự thêm file `ValidationMessages_vi.properties` vào classpath, hoặc trả **mã lỗi** cho client và để frontend dịch.

**Rủi ro: đưa dữ liệu người dùng vào template.** Template message có thể chứa biểu thức Expression Language (`${...}`). Nếu một validator tự viết ghép giá trị người dùng nhập **vào template** (`buildConstraintViolationWithTemplate("rejected: " + value)`), người dùng có thể gửi một biểu thức và khiến nó được thực thi trên máy chủ. Đã có lỗ hổng thật dạng này trong các ứng dụng Java. **Lab J37** gửi `${1+1}`:

```text
echo|plain=rejected: abc|expression=rejected: ${1+1}
```

Biểu thức **không** được thực thi. Mã nguồn Hibernate Validator 9.1.6 ghi rõ: "For custom violations, the default is `NONE`" (EL tắt cho message tự dựng), còn message chuẩn của constraint dùng mức `BEAN_PROPERTIES`. Mặc định này có từ Hibernate Validator 6.2. Dù vậy, đừng ghép dữ liệu người dùng vào template: dùng tham số có tên (`addMessageParameter`) và đừng bật lại EL cho custom violation.

<span id="how-tich-hop-spring-xu-ly-loi"></span>
<span id="when-validation-at-o-tang-nao"></span>

## 8. Đặt validation ở tầng nào

| Tầng | Kiểm gì | Công cụ |
|---|---|---|
| Ranh giới vào (controller, consumer tin nhắn) | Hình dạng và định dạng dữ liệu: bắt buộc, độ dài, mẫu | `@Valid` trên DTO; lỗi trả 400 kèm danh sách field |
| Service | Luật nghiệp vụ cần dữ liệu khác (tồn kho đủ, khách hàng còn hoạt động) | Code thường, hoặc constraint tự viết |
| Domain (entity, value object) | Ràng buộc luôn đúng của object | Constructor kiểm tra ([Encapsulation](../oop/encapsulation.md)) |
| Database | Ràng buộc cuối cùng (`NOT NULL`, `UNIQUE`, `CHECK`) | Schema |

Trong Spring MVC, `@Valid @RequestBody` vi phạm sinh `MethodArgumentNotValidException` và mặc định trả 400; tự viết `@ControllerAdvice` để định dạng danh sách lỗi theo hợp đồng API. Hibernate/JPA cũng gọi Bean Validation trước khi ghi entity nếu có engine trên classpath (lab chưa đo phần này).

<span id="compare-declarative-bean-validation-vs-imperative-if-thu-cong"></span>
<span id="trade-offs"></span>

## 9. Khai báo hay viết `if` tay

| Tiêu chí | Bean Validation | `if` thủ công |
|---|---|---|
| Luật đơn giản trên một field | Ngắn, đọc ngay trên DTO | Dài, rải rác |
| Luật cần truy vấn DB hay gọi dịch vụ khác | Gượng ép | Tự nhiên |
| Danh sách **mọi** lỗi một lần | Có sẵn | Phải tự gom |
| Dễ bỏ sót | Thiếu `@Valid`, quên `@NotNull` cùng `@Size` (§2, §4) | Quên một nhánh `if` |
| Chi phí | Factory một lần; vài µs mỗi lần (lab J37) | Không đáng kể |

<span id="real-world-usage"></span>

Ví dụ thực tế: API tạo đơn hàng dùng record `CreateOrderRequest(@NotBlank String customerId, @NotEmpty List<@Valid LineRequest> lines)`, `LineRequest(@NotBlank String sku, @Positive int qty)`. Controller nhận `@Valid @RequestBody`; service kiểm tồn kho; entity `Order` tự kiểm tổng tiền không âm trong constructor.

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Constraint bỏ qua `null` (trừ họ `@NotNull`) | Đặc tả Jakarta Validation | Field tùy chọn vẫn được kiểm định dạng khi có giá trị | Quên `@NotNull` thì `null` lọt qua (lab J37) |
| Không tự đi sâu, cần `@Valid` | Đặc tả | Không kiểm nhầm cả đồ thị lớn, tránh vòng lặp | Object lồng thiếu `@Valid` bị bỏ qua âm thầm (lab J37) |
| Đọc annotation bằng reflection, lưu mô tả | Hibernate Validator | Lần sau chỉ vài µs | Lần đầu và factory tốn hàng chục, hàng trăm ms (lab J37) |
| EL tắt cho custom violation | HV 6.2+, mã nguồn 9.1.6 | Chặn tiêm biểu thức qua message | Muốn dùng biến trong message tự dựng phải bật có chủ ý |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Object lồng không hợp lệ vẫn được chấp nhận | Field thiếu `@Valid` | Lab J37; thêm `@Valid` cho field và cho phần tử collection |
| `@Size`/`@Email`/`@Pattern` không báo lỗi khi giá trị trống | Giá trị là `null`, các constraint này coi `null` là hợp lệ | Lab J37; thêm `@NotNull`/`@NotBlank` |
| Chuỗi chỉ có khoảng trắng lọt qua | Dùng `@NotEmpty` thay vì `@NotBlank` | Lab J37 |
| Constraint có `groups` không bao giờ chạy | Kiểm với nhóm `Default` | Lab J37; `@Validated(OnCreate.class)` |
| Validation trên method service không chạy | Thiếu `@Validated` trên lớp, hoặc gọi qua `this` | Kiểm proxy ([Reflection §4](reflection_annotations.md)) |
| Request đầu tiên chậm hơn hẳn | Factory hoặc lần validate đầu tạo trong request | Lab J37; tạo factory một lần, warm-up nếu cần |
| Message tiếng Anh dù locale tiếng Việt | Không có `ValidationMessages_vi` | Lab J37; thêm file hoặc trả mã lỗi |

## 12. Tự giải thích theo Feynman

1. Annotation `@NotNull` tự nó có kiểm gì không? Ai chạy việc kiểm trong một ứng dụng Spring?
2. Điền bảng `@NotNull`/`@NotEmpty`/`@NotBlank` với bốn giá trị `null`, `""`, `"  "`, `"a"` mà không nhìn §2.
3. Vì sao `@Size(min = 3)` trên một field `null` không báo lỗi? Đó là lỗi hay thiết kế?
4. Lab J37: vì sao `validCustomer.name` bị bắt còn `plainCustomer.name` thì không?
5. Kể lại vì sao ghép giá trị người dùng nhập vào template message là nguy hiểm, và Hibernate Validator 9 mặc định chặn thế nào.
6. **Dự đoán (chưa chạy trong lab):** field `List<Line> lines` (không có `@Valid` ở phần tử, không có ở field) chứa một `Line(qty = -2)`. Có vi phạm nào không? Nếu thêm `@Valid` ở **field** (`@Valid List<Line> lines`) thì sao?
7. **Phát biểu sai:** "tạo `Validator` mới trong mỗi request là chuyện nhỏ". Sửa lại bằng số đo của lab J37.
8. **Đổi một dữ kiện:** lab J37 chạy với locale `vi` nhưng có thêm file `ValidationMessages_vi.properties` chứa `jakarta.validation.constraints.NotBlank.message=không được để trống`. Message ra gì?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §2 · câu 4 → §4 · câu 5 → §7 · câu 6 → §4 · câu 7 → §3 · câu 8 → §7.

??? note "Đáp án"
    1. Không: annotation chỉ là dữ liệu. `Validator` đọc nó và kiểm khi có ai gọi `validate`. Trong Spring: khi tham số controller có `@Valid`/`@Validated`, hoặc khi lớp có `@Validated` (proxy kiểm tham số method).
    2. `null`: cả ba vi phạm. `""`: `@NotEmpty` và `@NotBlank` vi phạm. `"  "`: chỉ `@NotBlank`. `"a"`: không vi phạm (lab J37).
    3. Thiết kế của đặc tả: các constraint định dạng coi `null` là hợp lệ để field tùy chọn vẫn dùng được; bắt buộc có giá trị là việc của `@NotNull` (lab J37: 0 vi phạm).
    4. `validCustomer` có `@Valid` nên bộ kiểm đi vào object `Customer` và kiểm `@NotBlank name`; `plainCustomer` không có `@Valid` nên object bên trong không được kiểm (lab J37).
    5. Template có thể chứa biểu thức EL; nếu giá trị người dùng nằm trong template, họ gửi một biểu thức và máy chủ thực thi nó. Hibernate Validator đặt mức EL `NONE` cho custom violation theo mặc định (lab J37: `${1+1}` giữ nguyên, không thành `2`).
    6. Không có `@Valid` ở đâu: không vi phạm, `Line` không được kiểm. `@Valid` ở field `List`: theo đặc tả, `@Valid` trên một collection được áp cho các phần tử, nên `lines[...].qty` bị báo. (Suy luận từ đặc tả; lab J37 chỉ đo dạng `List<@Valid Line>`.)
    7. Lab J37: tạo factory khoảng 128 ms và lần validate đầu khoảng 60 ms, so với 7 µs cho các lần sau. Tạo mới mỗi request thêm khoảng 190 ms vào mỗi request.
    8. "không được để trống": Hibernate Validator tìm message theo locale trong `ValidationMessages` trên classpath trước bộ message đi kèm. (Suy luận từ cơ chế bundle theo locale; lab chưa chạy với file này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (có hay không `@Valid`, giá trị `null` hay rỗng, nhóm nào, locale nào) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J37
```

Project Maven `dataapp/` (Hibernate Validator 9.1.6.Final, Expressly 6.0.0) được build trong `maven:3.9-eclipse-temurin-21`. `ValidationLab` in chi phí, bảng `@NotNull`/`@NotEmpty`/`@NotBlank`, kết quả kiểm sâu, nhóm, constraint cấp lớp và method, message với `${1+1}`, và message theo ba locale.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8.

!!! note "Java 11 khác gì"
    Hibernate Validator 9 (Jakarta Validation 3.1) cần Java 17. Dự án Java 11 thường dùng Hibernate Validator 6.x với package `javax.validation` (Spring Boot 2) hoặc 8.0 với `jakarta.validation` (8.0 vẫn chạy Java 11). Các luật ở bài này (bỏ qua `null`, cần `@Valid`, nhóm, constraint cho phần tử collection từ Bean Validation 2.0) giống nhau; chuyển từ `javax.*` sang `jakarta.*` là thay đổi lớn nhất khi nâng cấp. Mặc định tắt EL cho custom violation có từ Hibernate Validator 6.2. Spring Boot 2.4 trở về trước đi kèm Hibernate Validator 6.1 (Boot 2.4.13: 6.1.7.Final), nơi EL trong template của custom violation **vẫn được tính**, nên rủi ro ở §7 (đưa dữ liệu người dùng vào template) còn nguyên; Spring Boot 2.5 trở đi dùng 6.2 trở lên.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [Encapsulation](../oop/encapsulation.md): ràng buộc luôn đúng thuộc về constructor của domain object.
- [Jackson](json_jackson.md): JSON được đọc trước, rồi mới tới validation.
- [Testing](testing.md): test cho từng luật validation.
