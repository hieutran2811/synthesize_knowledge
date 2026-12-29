---
title: "Spring Boot Testing – Chiến lược kiểm thử từ Unit đến Production"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1 (TestContext), JUnit 6.1.3, Mockito 5.24.0, Testcontainers 2.0.5 với SQL Server 2022 CU28, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 13
---
# Spring Boot Testing – Chiến lược kiểm thử từ Unit đến Production

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Testing trong Java](../java/core/testing.md) (JUnit, Mockito, AssertJ), [Spring Boot Data](springboot_data.md) (transaction, lazy loading) · Học tiếp: [Spring Boot Production](springboot_production.md)

**Bài này dành cho ai:** người viết test cho ứng dụng Spring Boot và muốn bộ test vừa nhanh vừa bắt được lỗi thật. JUnit và Mockito ở mức thư viện nằm ở bài [Testing trong Java](../java/core/testing.md). Bài này nói về những gì Spring thêm vào: context cache, slice, transaction trong test, database thay thế và Testcontainers. Người mới đọc mục 1–4. Người đã đi làm đọc mục 3 (vì sao bộ test chậm), mục 5–6 (test xanh nhưng production lỗi) và mục 7 (H2 so với database thật).

**Học xong bạn làm được:**

1. Nhìn một bộ test và đoán nó dựng bao nhiêu application context, và sửa để dựng ít hơn.
2. Chỉ ra ba cách một test Spring Boot "xanh" vẫn che một lỗi sẽ xảy ra ở production.
3. Chọn đúng tầng test (unit, slice, full context, container) cho từng loại rủi ro.

**Nguồn:** [Spring Boot 4.2 – Testing Spring Boot applications](https://docs.spring.io/spring-boot/4.2/reference/testing/spring-boot-applications.html), [Testcontainers](https://docs.spring.io/spring-boot/4.2/reference/testing/testcontainers.html), [Spring Framework 7.1 – Context caching](https://docs.spring.io/spring-framework/reference/7.1/testing/testcontext-framework/ctx-management/caching.html), [Transaction management in tests](https://docs.spring.io/spring-framework/reference/7.1/testing/testcontext-framework/tx.html), [`@MockitoBean`](https://docs.spring.io/spring-framework/reference/7.1/testing/annotations/integration-spring/annotation-mockitobean.html), [Spring Security – Testing](https://docs.spring.io/spring-security/reference/servlet/test/index.html), [Testcontainers – Configuration](https://java.testcontainers.org/features/configuration/), [Testcontainers – Docker-in-Docker patterns](https://java.testcontainers.org/supported_docker_environment/continuous_integration/dind_patterns/), [SQL Server – Collation](https://learn.microsoft.com/en-us/sql/relational-databases/collations/collation-and-unicode-support), [H2 features](https://www.h2database.com/html/features.html), [WireMock](https://wiremock.org/docs/), [Awaitility](https://github.com/awaitility/awaitility), [mã nguồn `EmbeddedKafkaKraftBroker` 4.2.1](https://github.com/spring-projects/spring-kafka/blob/v4.2.1/spring-kafka-test/src/main/java/org/springframework/kafka/test/EmbeddedKafkaKraftBroker.java). Số đo: lab B17 trong [run_lab.py](labs/run_lab.py) (project `labs/testapp`: 15 lớp test chạy bằng Maven Surefire, SQL Server 2022 qua Testcontainers), lần chạy `t12-lab-2026-12-29-r6`; lab B14 (broker Kafka nhúng); lab J25–J27 của topic Java (JUnit, Mockito).

---

## 1. Bốn tầng test và cái giá của mỗi tầng

<span id="what-spring-boot-testing-la-gi"></span>
<span id="why-vi-sao-khong-chi-dung-springboottest-cho-moi-thu"></span>
<span id="components-cac-tang-kiem-thu"></span>

Mỗi tầng test trả lời một câu hỏi khác, và tốn một khoảng thời gian khác:

| Tầng | Khởi động gì | Bắt được lỗi gì | Thời gian dựng (lab B17) |
|---|---|---|---|
| Unit test | Không có Spring; gọi `new` | Logic trong một lớp | Không đáng kể |
| Slice (`@WebMvcTest`, `@DataJpaTest`...) | Một phần context: chỉ bean của một tầng | Mapping HTTP, JSON, query của repository | Vài trăm mili giây |
| Full context (`@SpringBootTest`) | Cả ứng dụng, 234 bean trong lab | Cấu hình, kết nối giữa các bean | 1,99 giây cho context đầu tiên |
| Container (Testcontainers) | Thêm database hay broker thật trong Docker | Khác biệt giữa H2 và database thật, SQL riêng của từng hãng | 5,3 giây cho lớp test SQL Server, phần lớn là khởi động container |

Dồn mọi thứ vào `@SpringBootTest` thì bộ test chậm, và lỗi ở một bean không liên quan làm hỏng hàng trăm test. Chỉ dùng unit test thì không ai kiểm cấu hình và SQL. Phần còn lại của bài là cách chọn tầng cho đúng, và những chỗ mỗi tầng nói dối.

## 2. Unit test: không cần Spring

<span id="how-unit-test-khong-khoi-ong-spring"></span>

Lớp viết theo constructor injection test được bằng `new` và mock của Mockito, không cần container nào:

```java
@Test
void rejectsOrderOverCreditLimit() {
    CustomerRepo repo = mock(CustomerRepo.class);
    given(repo.findById(7L)).willReturn(Optional.of(new Customer(7L, 1_000)));
    var service = new OrderService(repo);                     // không có @Autowired, không có context

    assertThatThrownBy(() -> service.place(7L, 5_000)).isInstanceOf(CreditLimitExceeded.class);
}
```

Phần lớn logic nghiệp vụ nên được test ở tầng này. Strict stubs của Mockito, giá trị mặc định của mock và thứ tự chạy test của JUnit có số đo ở bài [Testing trong Java](../java/core/testing.md) (lab J27).

## 3. Context cache: vì sao bộ test chậm

<span id="context-cache-va-test-performance"></span>

Dựng một application context tốn thời gian (1,99 giây cho context đầu tiên trong lab, lâu hơn nhiều ở ứng dụng thật). Spring TestContext giữ context đã dựng trong một **cache tĩnh** suốt lần chạy Maven, và dùng lại cho mọi lớp test có **cùng cấu hình**. Khóa của cache gồm: lớp cấu hình, property thêm vào, profile, kiểu môi trường web, các bean bị thay bằng mock, và một số tùy biến khác. Khác một thứ là context mới.

Lab B17 chạy 6 lớp test `@SpringBootTest` theo thứ tự chữ cái và ghi lại context mà mỗi lớp nhận:

| Lớp test | Khác lớp A1 ở đâu | Context | Thời gian lớp test |
|---|---|---|---|
| A1 | (lớp đầu tiên) | Dựng mới, #1 | 1,99 s |
| A2 | Không khác | **Dùng lại #1** | 0,008 s |
| A3 | Có một `@MockitoBean` | Dựng mới, #2 | 0,39 s |
| A4 | Có `properties = "lab.flag=on"` | Dựng mới, #3 | 0,30 s |
| A5 | Không khác, nhưng có `@DirtiesContext` | Dùng lại #1, rồi **đóng #1** sau lớp | 0,02 s |
| A6 | Không khác | Dựng mới, #4 (vì #1 đã bị đóng) | 0,19 s |

Cả bộ 15 lớp test dựng 6 context đầy đủ: 4 ở bảng trên, thêm một cho test dùng MockMvc và một cho test dùng cổng thật (mục 6).

**Hệ quả.** Mỗi `@MockitoBean` khác nhau, mỗi property riêng, mỗi `@DirtiesContext` là một lần dựng context. Bộ test 300 lớp mà có 80 tổ hợp cấu hình thì dựng 80 context. Cache mặc định giữ tối đa **32** context (theo tài liệu Spring); vượt thì context ít dùng nhất bị đóng và có thể phải dựng lại. Cách giữ bộ test nhanh:

- Gom mock vào vài lớp cơ sở dùng chung thay vì mỗi lớp test một bộ `@MockitoBean` riêng.
- Tránh `@DirtiesContext`; nếu test làm bẩn dữ liệu, dọn dữ liệu thay vì vứt cả context.
- Đừng để Surefire chạy mỗi lớp test trong một JVM riêng (`forkCount` với `reuseForks=false`), vì cache nằm trong bộ nhớ JVM.

## 4. Slice: chỉ dựng một tầng

<span id="how-test-slices"></span>
<span id="boot-35-va-boot-41"></span>
<span id="webmvctest-mvc-boundary"></span>

`@WebMvcTest(CustomerController.class)` chỉ dựng những bean phục vụ tầng web: controller, `@ControllerAdvice`, converter, filter, cấu hình Spring MVC. Không có `@Service`, repository hay `DataSource`. Lab B17:

| Test | Kết quả |
|---|---|
| `@WebMvcTest` không mock gì | Context **không dựng được**: `NoSuchBeanDefinitionException: No qualifying bean of type 'app.CustomerService'` |
| `@WebMvcTest` + `@MockitoBean CustomerService` trả về 42 | `GET /customers/count` trả `{"count":42}`; context có **127** bean (so với 234 của context đầy đủ), không có repository, không có `DataSource` |

Mỗi phụ thuộc của controller phải được thay bằng mock, nên slice kiểm đúng một việc: request HTTP được ánh xạ, kiểm tra và chuyển thành JSON thế nào.

!!! warning "Dễ nhầm"
    "Slice chỉ quét các lớp thuộc tầng web." Lab B17 lúc đầu viết service là lớp lồng (`static class`) bên trong lớp `@SpringBootApplication`, và slice vẫn dựng chúng: Spring xử lý lớp lồng của một lớp cấu hình như cấu hình con, không qua bộ lọc của slice. Service đó cần repository, nên mọi `@WebMvcTest` đều lỗi, kể cả test đã mock. Tương tự, đặt `@EnableJpaRepositories` hay `@EnableScheduling` lên lớp chính thì mọi slice đều phải dựng phần đó. Giữ lớp `@SpringBootApplication` trống và để cấu hình ở lớp `@Configuration` riêng.

<span id="dataredistest-va-component-ngoai-slice"></span>
<span id="jsontest-serialization-contract"></span>
<span id="restclienttest-outbound-client-mapping"></span>

**Các slice khác.** Từ Boot 4, mỗi slice nằm trong module test riêng, cùng tên với module chính:

| Slice | Module (starter) | Dựng gì |
|---|---|---|
| `@WebMvcTest` | `spring-boot-starter-webmvc-test` | Tầng Spring MVC, `MockMvc` |
| `@DataJpaTest` | `spring-boot-starter-data-jpa-test` | Entity, repository, `EntityManager`, database nhúng (mục 5) |
| `@JdbcTest`, `@DataJdbcTest` | `spring-boot-starter-jdbc-test`, `...-data-jdbc-test` | `JdbcTemplate` hoặc Spring Data JDBC |
| `@JsonTest` | `spring-boot-starter-jackson-test` | `ObjectMapper` và module Jackson: kiểm hợp đồng JSON |
| `@RestClientTest` | `spring-boot-starter-restclient-test` | `RestClient`/`RestTemplate` với server giả `MockRestServiceServer` |
| `@DataRedisTest` | `spring-boot-starter-data-redis-test` | Repository Redis (cần Redis thật, thường qua Testcontainers) |

Bean ngoài phạm vi slice (ví dụ một `@Component` mà repository cần) thì đưa vào bằng `@Import`.

## 5. `@DataJpaTest`: database bị thay và transaction che lỗi

<span id="datajpatest-repository-voi-database-that"></span>

Hai mặc định của `@DataJpaTest` làm test khác production.

**Database bị thay.** `application.properties` của lab trỏ tới `jdbc:h2:mem:appdb`. Bên trong `@DataJpaTest`, `DataSource` thật là `EmbeddedDataSourceProxy`, URL không phải `appdb` mà là một database nhúng khác (lab B17). Mặc định, `@AutoConfigureTestDatabase` thay mọi `DataSource` cấu hình sẵn bằng database nhúng. Muốn test trên database thật thì ghi `@AutoConfigureTestDatabase(replace = Replace.NONE)` và cung cấp database đó (mục 7).

**Mỗi test chạy trong một transaction, rollback ở cuối.** Tiện cho việc dọn dữ liệu, nhưng che một lỗi rất hay gặp. Lab B17 làm cùng một việc ở hai nơi: lấy một `Author` rồi đọc collection `books` (lazy):

| Nơi chạy | Kết quả |
|---|---|
| Trong `@DataJpaTest` (có transaction của test) | Đọc được 2 cuốn sách |
| Qua `LibraryService` không có `@Transactional`, gọi từ `@SpringBootTest` không có transaction | `LazyInitializationException` |

Trong test, persistence context còn mở suốt method test nên lazy loading chạy được. Ở production, service không có transaction thì persistence context đóng ngay sau `findById`, và lần đọc `books` nổ. Test repository bằng `@DataJpaTest` là đúng; nhưng muốn test **service** đúng như production, gọi nó từ test không có `@Transactional`. Open-in-view (bài [Spring Boot Data](springboot_data.md) mục 9) là lớp che thứ hai, ở tầng web.

## 6. `@Transactional` trong test: MockMvc rollback, cổng thật thì không

<span id="how-mockmvc-webtestclient-va-live-server"></span>
<span id="ba-muc-setup-mvc"></span>
<span id="chon-webenvironment"></span>
<span id="mockmvc-va-live-http"></span>

Hai lớp test của lab B17 cùng có `@Transactional`, cùng gửi `POST /customers`, rồi test thứ hai trong lớp đếm dòng vừa tạo:

| Cách gọi | Dòng thấy ngay trong test | Dòng thấy ở test kế tiếp |
|---|---|---|
| `@SpringBootTest` + `@AutoConfigureMockMvc`, gọi qua `MockMvc` | 1 | **0**: đã rollback |
| `@SpringBootTest(webEnvironment = RANDOM_PORT)`, gọi HTTP thật | 1 | **1**: dữ liệu ở lại |

`MockMvc` gọi `DispatcherServlet` **trên chính thread của test**, nên controller và repository tham gia transaction của test, và transaction đó rollback ở cuối. Với `RANDOM_PORT`, Tomcat thật nhận request trên **thread của nó**, mở transaction riêng và commit; transaction của test không biết gì về nó. Tài liệu Spring Boot ghi rõ trường hợp này. Dữ liệu ở lại làm test sau thấy dữ liệu của test trước, và kết quả phụ thuộc thứ tự chạy. Với test dùng cổng thật, dọn dữ liệu chủ động (xóa bảng trong `@AfterEach`, hoặc mỗi test dùng ID riêng).

| `webEnvironment` | Server | Dùng khi |
|---|---|---|
| `MOCK` (mặc định) + `MockMvc` | Không có server thật | Phần lớn test tầng web: nhanh, rollback được |
| `RANDOM_PORT` | Tomcat thật, cổng ngẫu nhiên | Cần filter của servlet container, HTTP client thật, WebSocket |
| `NONE` | Không có tầng web | Test service, job, listener |

<span id="async-mvc"></span>
<span id="webflux-voi-webtestclient"></span>

Endpoint trả `CompletableFuture` hay `DeferredResult` thì `MockMvc` cần thêm bước `asyncDispatch(...)` để lấy kết quả. Ứng dụng WebFlux dùng `WebTestClient` thay cho `MockMvc`.

## 7. H2 hay database thật: Testcontainers

<span id="how-testcontainers-va-serviceconnection"></span>
<span id="h2-va-postgresql-testcontainer"></span>
<span id="mock-fake-stub-server-va-container"></span>

H2 nhanh và không cần cài gì, nên được dùng làm database test. Nhưng H2 không phải SQL Server hay PostgreSQL. Lab B17 lưu một khách hàng tên `alice`, rồi gọi **cùng một** method repository `findByName` trên hai database:

| Database | `findByName("ALICE")` | `findByName("alice ")` (thừa một khoảng trắng cuối) |
|---|---|---|
| H2 (database nhúng mặc định) | 0 kết quả | 0 kết quả |
| SQL Server 2022, collation mặc định, qua Testcontainers | **1** kết quả | **1** kết quả |

Collation mặc định của SQL Server khi cài với locale tiếng Anh (Mỹ) là `SQL_Latin1_General_CP1_CI_AS` (theo trang Collation của Microsoft; lab dùng image mặc định và không in collation ra), và `CI` nghĩa là không phân biệt hoa thường. Khi so sánh bằng `=`, SQL Server cũng bỏ qua khoảng trắng ở cuối chuỗi (quy tắc so sánh chuỗi của SQL-92; lab chỉ đo kết quả). Hệ quả theo cả hai chiều: kiểm tra trùng tên chạy đúng trên H2 nhưng trên SQL Server lại coi `Alice` và `alice` là một; hoặc test viết theo SQL Server thì đỏ trên H2. Cú pháp riêng (`TOP`, `MERGE`, hint), kiểu dữ liệu, khóa và isolation cũng khác. Test repository và migration nên chạy trên đúng loại database của production.

```java
@DataJpaTest(properties = "spring.jpa.hibernate.ddl-auto=create-drop")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)   // đừng thay bằng H2
@Testcontainers
class CustomerRepoSqlServerTest {
    @Container
    @ServiceConnection                                    // Spring Boot tự lấy URL, user, mật khẩu từ container
    static MSSQLServerContainer sql =
            new MSSQLServerContainer("mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04").acceptLicense();
    ...
}
```

`@ServiceConnection` thay cho việc tự đặt `spring.datasource.url` bằng `@DynamicPropertySource`. Khi database không phải loại nhúng, Spring Boot không tự tạo bảng, nên lab đặt `ddl-auto=create-drop` cho test; dự án thật nên chạy migration Flyway hoặc Liquibase để test luôn cả migration.

<span id="container-dung-chung-va-lifecycle"></span>
<span id="cleanup-database"></span>

**Vòng đời container.** `@Container` trên field `static` khởi động container một lần cho cả lớp test và dừng nó khi lớp test xong. Nhưng context cache có thể giữ application context lâu hơn và đưa nó cho lớp test khác, trong khi database mà context trỏ tới đã dừng; tài liệu Spring Boot cảnh báo đúng điểm này. Cách thường dùng: khai báo container trong một lớp cấu hình dùng chung (bean `@ServiceConnection`, hoặc `@ImportTestcontainers`) để container sống cùng context. Container dùng chung thì dữ liệu cũng dùng chung: mỗi test tự dọn bảng của mình, hoặc dùng transaction rollback khi test không gọi qua cổng thật.

**Testcontainers cần Docker.** Khi bản thân bộ test chạy trong một container (CI chạy trong Docker, hay lab này), có hai bước cấu hình:

1. Mount socket Docker vào container chạy test để Testcontainers tạo được container anh em.
2. Chỉ cho Testcontainers cách tới cổng của container anh em.

Khi dựng lab B17 trên Docker Desktop (các lần chạy thử trước r6, không lưu kết quả; worklog `batch_s3_claims.json` ghi lại), Testcontainers kết nối tới cổng của container Ryuk qua `172.17.0.1` và bị từ chối (`Connection refused`). Đặt `TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal` thì chạy được, và runner của lab đặt sẵn biến này. Testcontainers còn chạy thêm container `testcontainers/ryuk`; container này dọn các container test khi JVM kết thúc, kể cả khi test bị giết giữa chừng. Mount socket Docker cho container chạy test nghĩa là trao cho nó quyền điều khiển Docker engine, nên chỉ làm trên máy hoặc runner CI dành riêng cho việc build.

## 8. Biên HTTP và broker

<span id="how-wiremock-cho-http-boundary"></span>

**Gọi HTTP ra ngoài.** Mock `RestClient` thì không kiểm được URL, header, mã lỗi và JSON thật. WireMock dựng một HTTP server giả chạy thật trên một cổng: test cấu hình "nhận `GET /rates/USD` thì trả 503 sau 2 giây" và kiểm client xử lý timeout, retry, lỗi đúng chưa. `@RestClientTest` với `MockRestServiceServer` nhẹ hơn nhưng không đi qua mạng thật.

<span id="embedded-kafka-va-kafka-testcontainer"></span>

**Kafka.** Hai lựa chọn:

| Lựa chọn | Cách chạy | Ưu | Nhược |
|---|---|---|---|
| `@EmbeddedKafka` (`spring-kafka-test`) | Broker KRaft chạy ngay trong JVM của test | Không cần Docker, khởi động vài giây | Cùng JVM, cấu hình broker có thể khác production |
| Testcontainers Kafka | Image Kafka thật trong Docker | Đúng phiên bản và cấu hình production | Cần Docker, chậm hơn |

Lab B14 dùng broker nhúng (`EmbeddedKafkaKraftBroker`) và đo được rằng nó tự ghi địa chỉ vào thuộc tính hệ thống `spring.kafka.bootstrap-servers` (mã nguồn 4.2.1, dòng 118 và 267). Nhờ đó Spring Boot tự kết nối tới broker nhúng, không cần ánh xạ thủ công như hướng dẫn cũ. Mặt trái: thuộc tính hệ thống này đè lên `spring.kafka.bootstrap-servers` đặt bằng `application.properties` hay default properties. Lab B14 phải truyền tham số dòng lệnh (`--spring.kafka.bootstrap-servers=...`) mới đổi được địa chỉ trong một ca thử.

<span id="async-va-eventual-consistency"></span>

**Kết quả bất đồng bộ.** Listener Kafka, `@Async`, job `@Scheduled` cho kết quả sau một lúc. `Thread.sleep(2000)` thì hoặc chậm, hoặc chập chờn. Dùng Awaitility: `await().atMost(5, SECONDS).until(() -> repo.count() == 1)`, tức là chờ tới khi điều kiện đúng, tối đa 5 giây. Lab B14 và B15 dùng đúng cách này (vòng chờ có giới hạn) để đếm message và số lần chạy.

## 9. Test Spring Security

<span id="how-spring-security-test"></span>
<span id="userrole-va-csrf"></span>
<span id="jwt-resource-server"></span>

`spring-security-test` cho `MockMvc` những công cụ để giả người dùng mà không cần đăng nhập thật:

```java
mvc.perform(post("/admin/reports").with(user("alice").roles("ADMIN")).with(csrf()))
   .andExpect(status().isOk());
mvc.perform(get("/api/orders").with(jwt().authorities(new SimpleGrantedAuthority("SCOPE_orders.read"))))
   .andExpect(status().isOk());
```

Những điểm test hay bỏ sót, đều có số đo ở bài [Spring Security](spring_security.md):

- POST thiếu CSRF token trả **401** chứ không phải 403 khi `/error` chưa được mở (mục 6). Test chỉ kiểm "không phải 200" sẽ không nhận ra.
- Quy tắc URL đầu tiên khớp sẽ thắng (mục 5): nên có test cho từng URL nhạy cảm với từng vai trò, gồm cả người dùng chưa đăng nhập.
- `@PreAuthorize` bị bỏ qua nếu thiếu `@EnableMethodSecurity` (mục 7): một test gọi method với người dùng không đủ quyền sẽ bắt được.

`@WithMockUser` trên method test làm cùng việc với `user(...)`, nhưng không áp dụng cho request đi qua cổng thật (`RANDOM_PORT`): người dùng giả nằm trong `SecurityContext` của thread test, còn request chạy trên thread của Tomcat (suy luận từ cơ chế `ThreadLocal` ở mục 8 bài Security, chưa đo).

## 10. Chiến lược cho cả bộ test

<span id="how-integration-test-strategy"></span>
<span id="when-dung-loai-test-nao"></span>
<span id="compare-nhung-lua-chon-de-nham"></span>

| Rủi ro cần bắt | Tầng phù hợp |
|---|---|
| Logic tính toán, quy tắc nghiệp vụ | Unit test |
| Ánh xạ URL, kiểm tra đầu vào, mã lỗi, JSON | `@WebMvcTest` |
| Query của repository, mapping entity | `@DataJpaTest` trên database **thật** (Testcontainers) |
| Migration schema | Test khởi động với Flyway/Liquibase trên Testcontainers |
| Cấu hình, kết nối giữa các bean, bảo mật toàn ứng dụng | Vài `@SpringBootTest` |
| Gọi dịch vụ ngoài: timeout, retry, lỗi | WireMock |
| Listener, job, việc bất đồng bộ | Test có broker nhúng hoặc container, chờ bằng Awaitility |

<span id="parallel-execution"></span>

**Chạy song song.** JUnit chạy song song được các method và lớp test (`junit.jupiter.execution.parallel.enabled=true`), nhưng các test dùng chung một context thì dùng chung database và bean singleton. Test sửa dữ liệu dùng chung hoặc trạng thái tĩnh sẽ chập chờn. Chạy song song an toàn hơn ở mức nhiều JVM (Surefire `forkCount`), đổi lại mỗi JVM có context cache riêng.

<span id="production-chien-luoc-cicd-va-chat-luong-test"></span>
<span id="pipeline-goi-y"></span>

**Pipeline gợi ý:**

1. Mỗi commit: unit test và slice không cần Docker (vài chục giây).
2. Mỗi pull request: thêm test Testcontainers (database, broker) và vài `@SpringBootTest`.
3. Trước khi phát hành: test đầu cuối trên môi trường giống production.

## 11. Vì sao thiết kế như vậy

<span id="trade-offs"></span>

| Quyết định | Lý do của người thiết kế | Cái giá bạn trả |
|---|---|---|
| Cache context theo cấu hình | Dựng context tốn hàng giây; dùng lại làm bộ test nhanh hơn nhiều lần | Mỗi khác biệt nhỏ (một mock, một property) là một context mới |
| Test `@Transactional` rollback ở cuối | Không phải tự dọn dữ liệu | Che `LazyInitializationException`; không áp dụng cho request qua cổng thật |
| `@DataJpaTest` thay bằng database nhúng | Test chạy được không cần cài database | Kết quả khác database thật (hoa thường, khoảng trắng, cú pháp) |
| Slice chỉ dựng một tầng | Nhanh, cô lập lỗi | Phải mock mọi phụ thuộc; không kiểm được kết nối giữa các tầng |
| `MockMvc` không qua Tomcat | Nhanh, chạy trên thread của test | Không kiểm filter, cấu hình của servlet container |
| Testcontainers dùng Docker thật | Đúng phiên bản và hành vi production | Chậm hơn, cần Docker; trong CI phải mount socket hoặc dùng Docker từ xa |

## 12. Bảng chẩn đoán

<span id="checklist-production-grade"></span>

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Bộ test chậm dần theo số lớp test | Mỗi lớp một tổ hợp mock/property riêng, cache phải dựng nhiều context | Đếm số lần "Started ... in" trong log test; gom cấu hình |
| Test xanh, production `LazyInitializationException` | Test có transaction, production không | Gọi service từ test không có `@Transactional` |
| Test chạy riêng thì xanh, chạy cả bộ thì đỏ | Dữ liệu ở lại từ test dùng cổng thật, hoặc `@DirtiesContext` thiếu/thừa | Test có `RANDOM_PORT` không; có tự dọn dữ liệu không |
| `@WebMvcTest` lỗi `NoSuchBeanDefinitionException` | Phụ thuộc của controller chưa được mock | Thêm `@MockitoBean` |
| Mọi slice cùng lỗi một bean không liên quan | `@Enable...` hoặc lớp lồng nằm trên lớp chính | Dọn lớp `@SpringBootApplication` |
| Query đúng trên H2, sai trên SQL Server | Collation, khoảng trắng cuối, cú pháp riêng | Chạy test repository trên Testcontainers |
| Testcontainers: `Could not connect to Ryuk` khi chạy trong container | Không tới được cổng của container anh em | `TESTCONTAINERS_HOST_OVERRIDE`, mạng của CI |
| Test bất đồng bộ lúc xanh lúc đỏ | `Thread.sleep` cố định | Awaitility với thời hạn |

**Checklist:** phần lớn test là unit test; test repository và migration chạy trên đúng loại database của production; số tổ hợp cấu hình `@SpringBootTest` được giữ ít; không có `@DirtiesContext` để chữa test làm bẩn dữ liệu; test service không dựa vào transaction của test; test dùng cổng thật tự dọn dữ liệu; quy tắc bảo mật có test cho từng vai trò.

## 13. Tự kiểm tra kiểu Feynman

1. Giải thích vì sao thêm một `@MockitoBean` vào một lớp test có thể làm cả bộ test chậm thêm vài giây.
2. Test repository dùng `@DataJpaTest` đọc collection lazy thành công, nhưng production báo `LazyInitializationException`. Giải thích bằng lời thường.
3. Hai lớp test cùng có `@Transactional`. Lớp gọi qua `MockMvc` để lại 0 dòng, lớp gọi HTTP qua cổng ngẫu nhiên để lại 1 dòng. Vì sao?
4. Kể hai câu truy vấn cho kết quả khác nhau trên H2 và trên SQL Server với collation mặc định.
5. Vì sao `@WebMvcTest` không dựng được khi controller cần một service mà test không mock?
6. **Dự đoán (chưa chạy trong lab):** lab B17, thêm lớp test A7 giống hệt A3 (cùng `@SpringBootTest`, cùng một `@MockitoBean CustomerService`). Bộ test dựng bao nhiêu context đầy đủ?
7. **Phát biểu sai:** "`@DataJpaTest` chạy trên database khai báo trong `application.properties`." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B17, ca SQL Server, nhưng cột `name` dùng collation `Latin1_General_CS_AS` (phân biệt hoa thường). `findByName("ALICE")` và `findByName("alice ")` trả bao nhiêu kết quả?

**Sai câu nào thì đọc lại:** câu 1, 6 → mục 3; câu 2, 7 → mục 5; câu 3 → mục 6; câu 4, 8 → mục 7; câu 5 → mục 4.

??? note "Đáp án"
    1. Tập bean bị thay bằng mock là một phần khóa của context cache. Lớp test có `@MockitoBean` khác với mọi lớp trước nên không dùng lại được context nào, Spring phải dựng context mới. Lab B17: lớp A3 có một `@MockitoBean` nhận context mới (0,39 s), trong khi A2 cùng cấu hình với A1 dùng lại context trong 0,008 s. (Đã đo.)
    2. `@DataJpaTest` mở một transaction cho mỗi test, nên persistence context còn mở suốt test và collection lazy được nạp khi đọc. Service ở production không có transaction thì persistence context đóng ngay sau khi lấy entity. Lab B17: trong `@DataJpaTest` đọc được 2 cuốn; qua service không có transaction thì `LazyInitializationException`. (Đã đo.)
    3. `MockMvc` gọi controller trên chính thread của test, nên dữ liệu ghi nằm trong transaction của test và bị rollback. Với cổng ngẫu nhiên, Tomcat xử lý request trên thread riêng, với transaction riêng đã commit. Lab B17: 0 dòng và 1 dòng ở test kế tiếp. (Đã đo.)
    4. Lab B17 đo hai câu: `findByName("ALICE")` khi đã lưu `alice` (SQL Server 1 kết quả, H2 0) và `findByName("alice ")` có khoảng trắng cuối (SQL Server 1, H2 0). (Đã đo.)
    5. Slice chỉ dựng bean của tầng web; `@Service` không được dựng. Controller nhận service qua constructor, nên Spring không tạo được controller. Lab B17: `NoSuchBeanDefinitionException` cho `app.CustomerService`. (Đã đo.)
    6. Suy luận, chưa đo: vẫn 6. A7 cùng cấu hình với A3 (cùng tập bean bị mock), nên dùng lại context của A3 từ cache.
    7. Mặc định, `@AutoConfigureTestDatabase` thay `DataSource` cấu hình sẵn bằng một database nhúng. Lab B17: cấu hình là `jdbc:h2:mem:appdb`, nhưng test chạy trên một database nhúng khác, qua `EmbeddedDataSourceProxy`. Muốn dùng database thật thì đặt `replace = Replace.NONE`. (Đã đo.)
    8. Suy luận, chưa đo: `findByName("ALICE")` trả 0 vì collation phân biệt hoa thường. `findByName("alice ")` vẫn trả 1, vì quy tắc bỏ qua khoảng trắng cuối khi so sánh bằng `=` không phụ thuộc chuyện phân biệt hoa thường.

**Sau khi đối chiếu:** nếu sai câu 2 hoặc 3, hãy vẽ cho mỗi test: thread nào chạy code, transaction nào đang mở, và transaction đó kết thúc bằng commit hay rollback. Đa số test "xanh nhưng sai" đến từ chỗ thread và transaction trong test khác production.

## 14. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B17 --allow-docker-socket
```

B17 cần Docker và mount socket Docker vào container build (Testcontainers khởi động SQL Server 2022 bên cạnh), nên runner chỉ chạy nó khi có cờ `--allow-docker-socket`. Kết quả chính (r6): 15 lớp test dựng 6 context đầy đủ; MockMvc rollback, cổng thật để lại dữ liệu; lazy loading chạy trong `@DataJpaTest`, nổ ngoài transaction; slice thiếu mock báo `NoSuchBeanDefinitionException`, có mock thì 127 bean và không có `DataSource`; `@DataJpaTest` không dùng database cấu hình sẵn; SQL Server tìm thấy `ALICE` và `alice `, H2 thì không. Lớp D1 cố ý lỗi để ghi lại thông báo, nên Maven báo 1 lỗi trên 17 test. Thử thêm: câu 6 và 8 ở mục 13.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7:** JUnit 5; `@MockBean` của Spring Boot (thay bean bằng mock, cũng làm đổi khóa cache); Testcontainers 1.x, nối database bằng `@DynamicPropertySource` vì chưa có `@ServiceConnection`.
    - **Boot 3.0–3.5:** `@ServiceConnection` có từ Boot 3.1; `@MockitoBean` của Spring Framework có từ 6.2 (Boot 3.4), `@MockBean` bị đánh dấu deprecated; `MockMvcTester` (AssertJ) có từ Spring 6.2.
    - **Boot 4 (Spring 7, JUnit 6):** `@MockBean` bị gỡ, dùng `@MockitoBean`; slice tách thành module riêng (`spring-boot-starter-webmvc-test`, `...-data-jpa-test`) với package mới, ví dụ `org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest`; Testcontainers 2.x đổi tên artifact thành `testcontainers-<module>` (ví dụ `testcontainers-mssqlserver`) và package thành `org.testcontainers.<module>`.

## Học tiếp

<span id="nguon-chinh-thuc"></span>
<span id="ghi-chu-chu-e-tiep-theo"></span>

- [Testing trong Java](../java/core/testing.md): JUnit, Mockito, AssertJ ở mức thư viện, có số đo.
- [Spring Boot Production](springboot_production.md): kiểm tra sức khỏe và cấu hình trước khi phát hành.
- [Spring Boot Messaging](springboot_messaging.md): những gì test listener cần kiểm (retry, idempotency).
