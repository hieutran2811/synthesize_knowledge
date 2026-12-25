---
title: "Java Testing – JUnit 6, Mockito, Integration Testing"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JUnit 6.1.3 (Jupiter API, giống JUnit 5 về cách viết), Mockito 5.24.0, AssertJ 3.27.7 (bản Spring Boot 4.2.1 quản lý); JUnit User Guide 6.1.3, ghi chú phát hành JUnit 6.0.0, javadoc Mockito 5.24.0, Spring Boot và Spring Framework reference (testing); JDK 21 (Temurin 21.0.12.1 trong image build của lab); số đo lab J27 (run r16; strict stubs chạy lại ở r17), J28 (dblab r5); khung \"Java 11 khác gì\""
source_count: 15
---

# Java Testing – JUnit 6, Mockito, Integration Testing

<span id="java-testing-junit-5-mockito-integration-testing"></span>

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Object methods](object_methods.md), [Date/Time §6](datetime.md#6-mui-gio-mac-inh-va-vi-sao-khong-nen-phu-thuoc-vao-no) · Học tiếp: [Spring Data JPA](../data/spring_data_jpa.md), [Errors](errors.md).

<span id="muc-luc"></span>

**Bài này dành cho ai:** người đã viết test với JUnit và Mockito, và gặp những thứ làm test mất tin cậy: test pass trên máy này fail trên máy kia, test "xanh" mà bug vẫn lọt, bộ test chạy mất nửa tiếng. Bài giải thích các công cụ **thực sự** làm gì, để bạn viết test bắt được lỗi thật.

**Học xong bạn làm được:**

1. Giải thích vòng đời và thứ tự chạy test của JUnit, và vì sao test không được chia sẻ trạng thái.
2. Dùng Mockito đúng: biết mock trả gì khi chưa stub, và vì sao strict stubs làm test fail.
3. Chọn giữa mock, fake, test slice của Spring và database thật trong container.
4. Đọc thông báo lỗi của assertion nhanh hơn, và biết coverage nói gì và không nói gì.

Đặc tả: [JUnit User Guide](https://docs.junit.org/current/user-guide/), [javadoc Mockito](https://javadoc.io/static/org.mockito/mockito-core/5.24.0/org.mockito/org/mockito/Mockito.html). Số đo lấy từ lab **J27** (`docs/java/labs/libapp/src/main/java/lab/TestLab.java`, chạy các lớp test qua JUnit Platform Launcher), lần chạy `t11-lab-2026-12-25-r16`.

<span id="7-test-strategy-best-practices"></span>
<span id="71-test-pyramid"></span>

## 1. Test để làm gì, và nên có loại test nào

Một test tốt **fail khi code sai** và **pass khi code đúng**, lần nào chạy cũng vậy. Test chỉ pass (vì không kiểm gì) hay lúc pass lúc fail (vì phụ thuộc thứ tự, thời gian, mạng) còn tệ hơn không có test, vì nó cho cảm giác an toàn giả.

| Loại | Kiểm gì | Tốc độ | Số lượng nên có |
|---|---|---|---|
| Unit test | Một class hay một hàm, phụ thuộc thay bằng mock/fake | Mili giây | Nhiều nhất |
| Test tích hợp | Code của bạn cộng một thứ thật: database, HTTP, hàng đợi | Giây | Vừa phải, cho các chỗ nối |
| Test đầu-cuối | Cả hệ thống như người dùng thấy | Chục giây tới phút | Ít, cho luồng quan trọng nhất |

Hình "kim tự tháp" (nhiều unit, ít đầu-cuối) là gợi ý về **chi phí**, không phải luật. Code chủ yếu là gọi database (một repository, một truy vấn báo cáo) thì test tích hợp với database thật bắt được nhiều lỗi hơn hàng chục unit test dùng mock.

<span id="1-junit-5-testing-framework"></span>
<span id="11-architecture"></span>

## 2. JUnit: kiến trúc và vòng đời

JUnit gồm ba phần: **Platform** (nền để chạy test, mà IDE, Maven, Gradle gọi vào), **Jupiter** (API để viết test: `@Test`, `@BeforeEach`...) và các **engine** (Jupiter, hoặc Vintage cho test JUnit 4 cũ). JUnit 6 giữ nguyên API Jupiter của JUnit 5, nên code test viết như nhau. Những thay đổi cần biết khi nâng từ 5 lên 6 ([ghi chú phát hành 6.0.0](https://docs.junit.org/6.0.0/release-notes/)): cần Java 17 trở lên; Platform, Jupiter và Vintage dùng chung một số phiên bản (không còn Platform 1.x đi với Jupiter 5.x); các module dùng chú thích nullability của JSpecify; các API và hành vi đã deprecated ở 5.x bị gỡ, cùng `junit-platform-runner`; và engine **Vintage bị deprecated**: nó chỉ nên dùng tạm trong lúc chuyển test JUnit 4 sang Jupiter.

<span id="12-core-annotations"></span>

### 2.1 Mỗi test method có một instance riêng

Theo [User Guide](https://docs.junit.org/6.1.3/writing-tests/test-instance-lifecycle.html), JUnit tạo **một instance mới của lớp test cho mỗi test method**, để test chạy độc lập. Lab J27 chạy một lớp có 3 test, mỗi test tăng một field `counter`: có **3** instance khác nhau, và `counter` lớn nhất là **1**. Field thường của lớp test không mang trạng thái từ test này sang test khác. Field `static` thì có, và đó là nguồn của lỗi ở mục 2.2.

| Annotation | Chạy khi nào |
|---|---|
| `@BeforeEach` / `@AfterEach` | Trước và sau mỗi test (trên instance mới) |
| `@BeforeAll` / `@AfterAll` | Một lần cho cả lớp (method `static`, trừ khi dùng `@TestInstance(PER_CLASS)`) |
| `@DisplayName`, `@Nested`, `@Tag`, `@Disabled`, `@Timeout` | Đặt tên, nhóm, lọc, bỏ qua, giới hạn thời gian |

### 2.2 Thứ tự chạy: cố định nhưng không theo bảng chữ cái

[User Guide](https://docs.junit.org/6.1.3/writing-tests/test-execution-order.html) nói thứ tự mặc định "tất định nhưng cố ý không hiển nhiên": cùng một bộ test thì chạy cùng thứ tự, nhưng thứ tự đó không phải thứ tự trong file hay thứ tự tên. Lab J27 có lớp `OrderDependentTests`: `a_addsItem` thêm một phần tử vào một list `static`, `b_seesOneItem` kiểm list có đúng 1 phần tử.

| Thứ tự | Kết quả của `b_seesOneItem` (lab J27) |
|---|---|
| Theo tên (`a` rồi `b` rồi `c`) | pass |
| Ngược tên (`c` rồi `b` rồi `a`) | **fail** |
| Mặc định, hai lần chạy | `b > c > a` cả hai lần |

Ở thứ tự mặc định của lab, `b` chạy **đầu tiên**, tức là test này fail ngay. Nhưng chỉ cần đổi tên một method, thêm một test, hay đổi phiên bản JUnit là thứ tự đổi: một test "luôn xanh" có thể đỏ mà code không đổi gì. Quy tắc: test không được phụ thuộc nhau. Để bắt lỗi này, chạy CI với `junit.jupiter.testmethod.order.default=org.junit.jupiter.api.MethodOrderer$Random`.

<span id="13-parameterized-tests"></span>

### 2.3 Test tham số hóa

`@ParameterizedTest` chạy một method với nhiều bộ dữ liệu (`@CsvSource`, `@ValueSource`, `@MethodSource`). Lab J27: một method với 3 dòng `@CsvSource` cho **3** lần chạy riêng trong báo cáo, mỗi dòng pass hay fail độc lập. Dùng cho các giá trị biên (0, âm, rất lớn, `null`, chuỗi rỗng, ngày cuối tháng) thay vì viết một vòng lặp trong một test: vòng lặp dừng ở lần fail đầu tiên và báo cáo chỉ có một dòng.

<span id="14-extensions-custom-annotations"></span>

### 2.4 Extension

`@ExtendWith(...)` gắn hành vi vào vòng đời test: `MockitoExtension` tạo mock, `SpringExtension` dựng context Spring. Có thể gộp nhiều annotation thành một annotation riêng (ví dụ `@IntegrationTest` gồm `@SpringBootTest`, `@Tag("integration")` và cấu hình chung), để cả nhóm test dùng chung một cấu hình, và nhờ vậy dùng chung một context đã cache (mục 6).

<span id="2-mockito-mocking-framework"></span>
<span id="21-setup-basic-mocking"></span>

## 3. Mockito

### 3.1 Mock trả gì khi chưa stub

Một mock là object giả: mọi method đều có mặt nhưng không làm gì, và trả về một giá trị mặc định. Lab J27 gọi các method chưa stub trên một mock:

| Kiểu trả về | Giá trị (lab J27) |
|---|---|
| `String` | `null` |
| `int` | 0 |
| `boolean` | `false` |
| `List<String>` | list **rỗng** |
| `Optional<String>` | `Optional.empty()` |
| `Integer` | **0** (không phải `null`) |

Mockito cố ý trả collection rỗng và `Optional.empty()` để code đang test không ném `NullPointerException` vì những thứ test không quan tâm.

!!! warning "Dễ nhầm"
    "Quên stub thì mock sẽ ném lỗi, nên mình sẽ biết." Không: method chưa stub lặng lẽ trả giá trị rỗng (bảng trên), test vẫn chạy tiếp và có thể pass. Strict stubs (mục 3.2) chỉ bắt stub **thừa** hoặc gọi **sai tham số**, không bắt stub **thiếu**. Mặt trái: một repository giả trả list rỗng làm code "chạy đúng" ở nhánh "không có dữ liệu", và test pass mà không hề kiểm nhánh chính. Kiểm xem test có thật sự đi qua dữ liệu bạn nghĩ không.

<span id="22-stubbing-when-then"></span>

### 3.2 Stub, và vì sao strict stubs làm test fail

`when(repo.find(1)).thenReturn(order)` quy định mock trả gì cho đúng lời gọi đó. `MockitoExtension` bật **strict stubs** ([javadoc `Strictness`](https://javadoc.io/static/org.mockito/mockito-core/5.24.0/org.mockito/org/mockito/quality/Strictness.html)). Lab J27 (lần chạy r17), với `PriceClient` là một lớp "production" ở file riêng gọi `priceOf`:

| Test | Kết quả (lab J27, r17) |
|---|---|
| Stub `priceOf("A")` rồi không gọi | fail ở cuối test, `UnnecessaryStubbingException` |
| Stub `"A"`, code production (`PriceClient`, file khác) gọi `priceOf("B")` | fail **ngay tại lời gọi**, `PotentialStubbingProblem` |
| Stub `"A"`, chính file test gọi `priceOf("B")` | lời gọi trả 0, rồi cuối test fail với `UnnecessaryStubbingException` |
| Stub `"A"`, code production gọi `priceOf("A")` | pass |

Dòng hai và ba khác nhau chỉ vì **chỗ viết lời gọi**. Mockito bỏ qua kiểm tra lệch tham số khi stub và lời gọi nằm trong cùng một file nguồn, vì cho rằng đó là code test cố ý gọi (lớp `DefaultStubbingLookupListener` của Mockito); khi đó lỗi chỉ lộ ra ở cuối như một stub thừa. Trong test thật, lời gọi đến từ code production, tức dòng hai: test fail ngay, với thông báo chỉ cả dòng stub lẫn dòng gọi. Lần chạy r16 chỉ có dạng gọi trong file test, nên chỉ thấy `UnnecessaryStubbingException`.

Strict stubs bắt hai lỗi thật: stub thừa còn sót lại sau khi code đổi (test không còn kiểm điều nó tưởng là đang kiểm), và code gọi với tham số khác test nghĩ. Đừng tắt nó bằng `lenient()` cho cả lớp; nếu một stub thật sự chỉ dùng ở vài test, đặt nó trong các test đó.

Stub cho method `void` hay cho spy dùng dạng `doReturn(x).when(mock).method()` / `doThrow(...)`.

<span id="23-verification"></span>
<span id="24-argumentcaptor-capture-inspect"></span>

### 3.3 Kiểm lời gọi và bắt tham số

`verify(mailer).send(any())` kiểm một lời gọi đã xảy ra; `verify(mailer, never()).send(any())`, `times(2)` kiểm số lần. `ArgumentCaptor` bắt tham số thật để kiểm chi tiết:

```java
ArgumentCaptor<Email> captor = ArgumentCaptor.forClass(Email.class);
verify(mailer).send(captor.capture());
assertThat(captor.getValue().to()).isEqualTo("a@example.com");
```

Chỉ `verify` những tương tác là **kết quả** của hành vi (gửi email, ghi sự kiện), không `verify` mọi lời gọi nội bộ: test sẽ gãy mỗi lần bạn đổi cách cài đặt mà hành vi không đổi.

<span id="25-spy-partial-mocking"></span>
<span id="26-mockedstatic-mockedconstruction-mockito-34"></span>

### 3.4 Spy, lớp `final`, method `static`

**Spy** bọc một object thật: method chưa stub chạy code thật. Cần spy thường là dấu hiệu class làm quá nhiều việc.

Từ Mockito 5, mock maker mặc định là **inline** (sửa bytecode của chính lớp): mock được lớp `final`, record và (trong khối `try (MockedStatic<...> m = mockStatic(...))`) method `static`. Lab J27 stub thành công một method của lớp `final`.

Cái giá trên Java 21: để sửa bytecode, Mockito tự gắn một Java agent lúc chạy. Lab J27 ghi lại ở stderr:

```
Mockito is currently self-attaching to enable the inline-mock-maker. This will no longer work in future releases of the JDK. ...
WARNING: A Java agent has been loaded dynamically (.../byte-buddy-agent-1.17.7.jar)
```

Dòng thứ hai là cảnh báo của JDK 21 về agent nạp động ([JEP 451](https://openjdk.org/jeps/451)); một bản JDK sau sẽ chặn mặc định. Cách sửa theo [javadoc Mockito](https://javadoc.io/static/org.mockito/mockito-core/5.24.0/org.mockito/org/mockito/Mockito.html) mục 0.3: khai báo Mockito làm `-javaagent` trong cấu hình Surefire.

<span id="4-test-doubles-mock-vs-stub-vs-spy-vs-fake"></span>

## 4. Mock, stub, spy hay fake

| Loại | Là gì | Dùng khi |
|---|---|---|
| **Stub** | Trả dữ liệu dựng sẵn | Cần đầu vào cho code đang test |
| **Mock** | Stub cộng kiểm lời gọi | Kết quả của hành vi là một lời gọi ra ngoài (gửi email, ghi sự kiện) |
| **Spy** | Object thật, chặn một vài method | Code cũ khó tách |
| **Fake** | Cài đặt đơn giản nhưng **chạy thật** (repository trong bộ nhớ, đồng hồ cố định) | Phụ thuộc có logic (lưu rồi đọc lại) mà mock thì phải stub từng bước |

Lỗi phổ biến là **mock quá tay**: test stub mọi phụ thuộc và verify mọi lời gọi, nên nó chỉ kiểm rằng code gọi các method theo đúng thứ tự đã viết, không kiểm kết quả. Ưu tiên kiểm **kết quả** (giá trị trả về, trạng thái sau), dùng fake cho phụ thuộc có trạng thái, và chỉ mock biên ra ngoài hệ thống. Thời gian là một phụ thuộc: tiêm `Clock` và dùng `Clock.fixed(...)` trong test ([Date/Time §6](datetime.md#6-mui-gio-mac-inh-va-vi-sao-khong-nen-phu-thuoc-vao-no)).

<span id="3-assertj-fluent-assertions"></span>

## 5. AssertJ: thông báo lỗi đáng đọc

Khi test fail, thông báo lỗi là thứ đầu tiên bạn đọc. Lab J27 so cùng một phép so sánh list sai:

`assertEquals(List.of("a", "b", "c"), actual)` của JUnit cho **1** dòng:

```
expected: <[a, b, c]> but was: <[a, c, d]>
```

`assertThat(actual).containsExactly("a", "b", "c")` của AssertJ cho **9** dòng, nói thẳng phần thiếu và phần thừa:

```
Expecting actual:
  ["a", "c", "d"]
to contain exactly (and in same order):
  ["a", "b", "c"]
but some elements were not found:
  ["b"]
and others were not expected:
  ["d"]
```

Với list hàng trăm phần tử, khác biệt đó là vài giây thay vì vài phút dò bằng mắt. `SoftAssertions` gom nhiều kiểm tra và báo **tất cả** chỗ sai một lần: lab J27 có 3 kiểm tra sai và thông báo nêu đủ "3 failures", thay vì dừng ở cái đầu tiên.

<span id="5-spring-test-slices"></span>
<span id="51-webmvctest-controller-layer-only"></span>
<span id="52-datajpatest-repository-layer-only"></span>
<span id="53-springboottest-full-integration"></span>

## 6. Test với Spring: slice, và cache context

Spring Boot có các **test slice** chỉ dựng phần context cần thiết ([Spring Boot reference, Testing](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)):

| Annotation | Dựng gì | Ghi chú |
|---|---|---|
| `@WebMvcTest(OrderController.class)` | Một controller, MVC, `MockMvc` | Service thay bằng `@MockitoBean` |
| `@DataJpaTest` | Entity, repository, `DataSource` | Mặc định: dùng database nhúng nếu có trên classpath, mỗi test **rollback** khi kết thúc. Từ Spring Boot 4, nó nằm trong module `spring-boot-data-jpa-test`, package `org.springframework.boot.data.jpa.test.autoconfigure`; dự án Boot 2, 3 import từ `org.springframework.boot.test.autoconfigure.orm.jpa` |
| `@SpringBootTest` | Cả ứng dụng | Chậm nhất; dùng cho test tích hợp thật |

Hai điều cần biết với `@DataJpaTest`:

- **Rollback che lỗi lúc commit.** Hibernate chỉ ghi xuống database khi flush (thường lúc commit). Test rollback có thể không bao giờ flush, nên vi phạm ràng buộc hay câu SQL sai không lộ ra. Gọi `entityManager.flush()` trong test, hoặc kiểm bằng một truy vấn sau đó. Lab J28 cho thấy chính cơ chế này theo chiều ngược lại: sửa entity mà không gọi `save()` vẫn được ghi lúc commit ([Spring Data JPA §8](../data/spring_data_jpa.md#8-dirty-checking-sua-ma-khong-goi-save)).
- **Database nhúng (H2) không phải SQL Server.** Kiểu dữ liệu, collation, cú pháp phân trang và cách gửi tham số chuỗi đều khác (lab J12 về `nvarchar`, [JPA/Hibernate §7](../data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi)). Test repository nên chạy với đúng loại database của production (mục 7).

**Cache context.** Spring [cache và dùng lại](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html) `ApplicationContext` cho mọi lớp test có **cùng cấu hình**, tối đa 32 context. Mỗi tổ hợp `@MockitoBean`, profile, thuộc tính khác nhau là một khóa cache khác, tức một lần khởi động context mới. Bộ test chậm thường không phải vì test chậm, mà vì mỗi lớp test khai báo một bộ mock hơi khác nhau. Gom cấu hình vào một lớp cơ sở hay annotation chung. (Lab chưa đo thời gian khởi động context.)

<span id="6-testcontainers-integration-testing"></span>
<span id="61-database-integration"></span>
<span id="62-multi-container-tests"></span>
<span id="63-reusable-base-test-class"></span>

## 7. Testcontainers: database thật trong test

[Testcontainers](https://java.testcontainers.org/modules/databases/mssqlserver/) khởi động một container (SQL Server, Kafka, Redis) cho test và dọn nó khi xong. Với Spring Boot, `@ServiceConnection` tự nối `DataSource` vào container ([Spring Boot reference, Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)):

```java
@SpringBootTest
@Testcontainers
class OrderRepositoryIT {
    @Container
    @ServiceConnection
    static MSSQLServerContainer db = new MSSQLServerContainer("mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04").acceptLicense();
}
```

Với Testcontainers 2.x, lớp trên là `org.testcontainers.mssqlserver.MSSQLServerContainer` trong artifact `org.testcontainers:testcontainers-mssqlserver`, và không còn tham số generic. Lớp cũ `org.testcontainers.containers.MSSQLServerContainer<SELF>` vẫn còn trong bản 2.0.5 nhưng đã bị đánh dấu deprecated (tác giả kiểm bằng `javap` trên jar 2.0.5; lab chưa chạy Testcontainers).

Dùng **đúng image và phiên bản** của production. Khởi động SQL Server mất vài giây tới vài chục giây, nên dùng chung một container cho cả bộ test: một lớp cơ sở có field `static` khởi động một lần (mẫu "singleton container"). Nhiều container (database cộng Kafka) thì khởi động song song. Lab của topic này không chạy Testcontainers (nó cần Docker bên trong container build); nó chạy SQL Server trực tiếp bằng `run_db_lab.py`, cùng ý tưởng: kiểm với database thật.

<span id="72-test-naming-structure"></span>

## 8. Đặt tên và cấu trúc một test

- **Tên nói hành vi:** `refundFailsWhenOrderIsAlreadyShipped`, không phải `testRefund2`. Báo cáo fail khi đó tự giải thích.
- **Ba phần:** chuẩn bị (given), hành động (when), kiểm (then). Một hành vi cho mỗi test.
- **Dữ liệu tối thiểu:** chỉ những field ảnh hưởng tới hành vi; phần còn lại dựng bằng một builder hay factory dùng chung, để người đọc thấy ngay dữ liệu nào quan trọng.

<span id="73-common-anti-patterns"></span>

## 9. Những thói quen làm test mất tin cậy

| Thói quen | Hậu quả | Thay bằng |
|---|---|---|
| Chia sẻ trạng thái `static` giữa các test | Pass hay fail tùy thứ tự (lab J27) | Dựng lại trạng thái trong `@BeforeEach` |
| `Thread.sleep` để chờ việc bất đồng bộ | Chậm, và vẫn fail trên máy CI chậm | Chờ có điều kiện (Awaitility), hoặc gọi đồng bộ trong test |
| Dùng `LocalDate.now()` trong code nghiệp vụ | Test hỏng vào ngày cuối tháng hay cuối năm | Tiêm `Clock` |
| Mock mọi thứ, verify mọi lời gọi | Test gãy khi refactor, không kiểm kết quả | Kiểm kết quả; fake cho phụ thuộc có trạng thái |
| Test repository trên H2 cho database SQL Server | Pass trong test, lỗi trên production | Testcontainers với image của production |
| `lenient()` cho cả lớp để tắt strict stubs | Stub thừa che lỗi | Đặt stub trong đúng test dùng nó |

<span id="74-test-coverage-mutation-testing"></span>

## 10. Coverage và mutation testing

**Coverage** ([JaCoCo](https://www.eclemma.org/jacoco/)) đo dòng và nhánh nào **đã chạy** trong lúc test. Nó cho biết code nào **chắc chắn chưa** được kiểm, nhưng không cho biết code đã chạy có được **kiểm** hay không: một test gọi hàm mà không assert gì vẫn làm coverage 100%.

**Mutation testing** ([PIT](https://pitest.org/)) sửa code một cách có chủ đích (đổi `>` thành `>=`, xóa một lời gọi, trả `null`) rồi chạy lại test. Bộ test tốt phải fail với mỗi bản sửa ("giết" mutant). Mutant sống sót chỉ ra chỗ có code chạy mà không bị kiểm. Mutation testing chậm, nên chạy cho phần nghiệp vụ quan trọng (tính tiền, phân quyền), không cho toàn bộ dự án. (Lab chưa chạy JaCoCo hay PIT.)

## 11. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Instance mới cho mỗi test method | JUnit User Guide (test instance lifecycle) | Field thường không rò giữa các test (lab J27: 3 instance) | Muốn chia sẻ phải dùng `static` hoặc `PER_CLASS`, và đó là chỗ rò |
| Thứ tự tất định nhưng không hiển nhiên | JUnit User Guide (test execution order) | Chạy lại được; không ai dựa vào thứ tự trong file | Test phụ thuộc thứ tự vẫn có thể "tình cờ" pass (lab J27) |
| Mock trả rỗng thay vì `null` | Javadoc Mockito (`RETURNS_DEFAULTS`) | Ít `NullPointerException` vô nghĩa | Test có thể đi nhánh "không có dữ liệu" mà không ai biết (lab J27) |
| Strict stubs trong `MockitoExtension` | Javadoc Mockito (`Strictness`) | Bắt stub thừa và tham số sai (lab J27) | Test fail vì lý do "không liên quan" lúc đầu khó hiểu |
| Mock maker inline mặc định | Mockito 5 release notes, javadoc mục 0.3 | Mock được lớp `final`, `static` (lab J27) | Tự gắn agent, JDK 21 cảnh báo (lab J27), JDK sau sẽ chặn |
| `@DataJpaTest` rollback mỗi test | Spring Boot reference | Test độc lập, không phải dọn dữ liệu | Không flush thì không thấy lỗi lúc commit |
| Cache context theo cấu hình | Spring Framework reference | Context dựng một lần cho nhiều lớp test | Cấu hình khác nhau một chút là một context mới |

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Test pass khi chạy riêng, fail khi chạy cả bộ (hoặc ngược lại) | Trạng thái `static` dùng chung, thứ tự chạy | Chạy với `MethodOrderer$Random` vài lần |
| `UnnecessaryStubbingException` | Stub không được dùng (kể cả khi chính file test gọi với tham số khác) | Đọc dòng stub trong thông báo; so tham số thật |
| `PotentialStubbingProblem` | Code production gọi mock với tham số khác stub | Thông báo có cả dòng stub và dòng gọi; sửa tham số, hoặc stub đúng giá trị code thật dùng |
| Test xanh nhưng bug lọt qua | Mock trả rỗng, code đi nhánh "không có dữ liệu"; không assert kết quả | Mutation testing; thêm assert trên kết quả |
| Cảnh báo `A Java agent has been loaded dynamically` | Mockito tự gắn agent trên JDK 21 | Cấu hình Mockito làm `-javaagent` trong Surefire |
| Bộ test Spring chạy rất chậm | Nhiều cấu hình context khác nhau, mỗi cái khởi động lại | Đếm số lần context khởi động trong log; gom `@MockitoBean` |
| Repository pass test trên H2, lỗi trên SQL Server | Khác biệt SQL và kiểu dữ liệu | Chạy cùng test với Testcontainers |
| Test liên quan thời gian fail vào cuối tháng hoặc cuối năm | Gọi `now()` trực tiếp | Tiêm `Clock`, test với `Clock.fixed` |

## 13. Tự giải thích theo Feynman

1. Lab J27 cho thấy 3 test có 3 instance khác nhau của lớp test. Điều đó bảo vệ bạn khỏi lỗi gì, và vì sao field `static` thì không được bảo vệ?
2. Thứ tự mặc định của lab là `b > c > a`, và nó giống nhau ở hai lần chạy. Vì sao JUnit không chạy theo thứ tự tên cho dễ đoán?
3. Một test dùng mock repository chưa stub `findAll()`, và test vẫn pass. Mock đã trả gì, và test có thể đã bỏ sót điều gì?
4. Vì sao strict stubs làm test fail khi một stub không được dùng, dù kết quả của test vẫn đúng?
5. Một repository có truy vấn phân trang chạy đúng trong `@DataJpaTest` với H2 nhưng lỗi trên production SQL Server. Kể hai lý do có thể, và cách để bộ test bắt được lỗi này.
6. **Dự đoán (chưa chạy trong lab):** trong lab J27, đặt `@MockitoSettings(strictness = Strictness.LENIENT)` cho lớp `StrictStubsTests`. Bốn test cho kết quả gì? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Coverage 100% nghĩa là bộ test đã đủ tốt."
8. **Đổi một dữ kiện:** chạy `OrderDependentTests` của lab J27 với `@TestMethodOrder(MethodOrderer.Random.class)` thay vì thứ tự mặc định. Test phụ thuộc thứ tự pass hay fail?

**Sai câu nào thì đọc lại:** câu 1 → §2.1 · câu 2 → §2.2 · câu 3 → §3.1 · câu 4 → §3.2 · câu 5 → §6, §7 · câu 6 → §3.2 · câu 7 → §10 · câu 8 → §2.2.

??? note "Đáp án"
    1. Field thường của lớp test bắt đầu mới ở mỗi test, nên một test không thể để lại dữ liệu cho test khác qua field (lab J27: `counter` lớn nhất là 1). Field `static` thuộc về lớp, không thuộc instance, nên nó sống qua mọi test của lớp; dữ liệu một test để lại làm test khác pass hay fail tùy thứ tự.
    2. Nếu chạy theo tên, người viết sẽ vô tình dựa vào thứ tự đó (đặt tên `a_`, `b_` để "setup" trước). Thứ tự cố ý không hiển nhiên nhưng tất định thì vẫn chạy lại được khi điều tra, mà không ai có lý do để dựa vào nó. Lab J27: test phụ thuộc thứ tự pass theo tên, fail theo thứ tự ngược.
    3. Mock trả list rỗng (lab J27). Code có thể đã đi nhánh "không có dữ liệu" và trả kết quả rỗng; nếu test không kiểm chính xác kết quả với dữ liệu thật, nhánh chính không hề được kiểm.
    4. Stub không dùng nghĩa là test không còn kiểm điều người viết nghĩ: hoặc code đã đổi và không gọi phụ thuộc đó nữa, hoặc code gọi với tham số khác (lab J27, r17: code production gọi `"B"` khi stub `"A"` thì fail ngay tại lời gọi với `PotentialStubbingProblem`). Strict stubs biến sự lệch đó thành một lần fail rõ ràng.
    5. (a) Cú pháp phân trang và câu SQL của dialect H2 khác SQL Server (`OFFSET ... FETCH`, `TOP`), hoặc một hàm chỉ H2 có. (b) Kiểu dữ liệu và cách gửi tham số khác: chuỗi gửi dạng `nvarchar` làm mất index trên cột `varchar` của SQL Server (lab J12, L17). Cách bắt: chạy test repository trên SQL Server thật bằng Testcontainers với image của production.
    6. Cả bốn pass. Ở chế độ `LENIENT`, Mockito không báo stub thừa và không kiểm lệch tham số: lời gọi `"B"` lặng lẽ trả 0 dù từ code production hay từ file test. Đó là lý do không nên tắt strict stubs cho cả lớp; nếu một stub thật sự chỉ dùng ở vài test, dùng `lenient()` cho riêng stub đó. (Suy luận từ javadoc `Strictness`; lab chưa chạy.)
    7. Sai. Coverage chỉ đo dòng nào đã **chạy**, không đo dòng nào đã được **kiểm**: một test gọi method mà không có assert nào vẫn đẩy coverage lên 100%. Mutation testing (§10) đo đúng điều đó: sửa nhỏ code và xem có test nào fail không.
    8. Lúc pass, lúc fail, tùy thứ tự rút ra ở mỗi lần chạy. Đó chính là mục đích: thứ tự ngẫu nhiên làm lộ phụ thuộc thứ tự mà thứ tự mặc định (tất định, `b > c > a` trong lab) có thể che mãi. JUnit ghi lại seed đã dùng, nên lần fail lặp lại được bằng cách đặt đúng seed đó. (Suy luận từ User Guide; lab chỉ chạy thứ tự theo tên, đảo tên và mặc định.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (chế độ strictness, chỗ viết lời gọi, thứ tự test, database của test) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r16`; strict stubs chạy lại ở r17 với lời gọi từ một lớp production ở file riêng):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J27
```

Runner build `docs/java/labs/libapp` bằng Maven rồi chạy `lab.TestLab`. Chương trình dùng JUnit Platform Launcher để chạy các lớp trong `lab.tests` (thứ tự theo tên, ngược tên, mặc định hai lần; vòng đời; strict stubs; tham số hóa) và in kết quả từng test; rồi in giá trị mặc định của mock, kết quả mock lớp `final`, và hai thông báo lỗi của JUnit và AssertJ. Stderr của JVM được lưu để thấy cảnh báo agent.

Tự thử thêm (chưa chạy trong lab): chạy `OrderDependentTests` với `MethodOrderer$Random` vài lần; thêm Mockito làm `-javaagent` và xác nhận cảnh báo biến mất; chạy một `@DataJpaTest` với Testcontainers trên máy có Docker.

!!! note "Java 11 khác gì"
    JUnit 6 cần Java 17 ([User Guide](https://docs.junit.org/current/user-guide/)), nên dự án Java 11 dùng JUnit 5.x, với cùng API Jupiter, cùng vòng đời và cùng quy tắc thứ tự. Mockito 5 cần Java 11 (Mockito 4 còn chạy trên Java 8); trên Java 11 không có cảnh báo agent nạp động (JEP 451 là của JDK 21). Spring Boot 2.x dùng `@MockBean` thay cho `@MockitoBean`. Lab J27 chỉ chạy trên JDK 21.

<span id="ghi-chu-keywords-tiep-theo"></span>

## 15. Học tiếp

- [Spring Data JPA](../data/spring_data_jpa.md): những gì test repository cần kiểm.
- [Errors](errors.md): `AssertionError` và lỗi bị nuốt trong executor.
- [Date/Time](datetime.md): `Clock` để test logic thời gian.
