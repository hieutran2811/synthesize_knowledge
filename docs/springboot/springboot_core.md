---
title: "Spring Boot Core *(phần lõi)* & Internals *(cơ chế bên trong)*"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Boot 4.2.1 (Spring Framework 7.1.1), Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 6
---
# Spring Boot Core *(phần lõi)* & Internals *(cơ chế bên trong)*

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Core](spring_core.md), [Spring AOP](spring_aop.md) · Học tiếp: [Spring Boot Web](springboot_web.md), [Spring Boot Production](springboot_production.md)

**Bài này dành cho ai:** người đã chạy được một ứng dụng Spring Boot nhưng chưa biết vì sao thêm một dependency là có `DataSource`, vì sao giá trị trong `application.properties` bị một biến môi trường đè, hay vì sao ứng dụng khởi động chậm. Người mới đọc từ mục 1; người đã đi làm đọc mục 2 (auto-configuration), mục 6 (thứ tự nguồn cấu hình) và mục 7 (khởi động).

**Học xong bạn làm được:**

1. Giải thích một bean do Spring Boot tạo ra từ đâu, vì sao nó lùi lại khi bạn tự khai báo, và đọc được condition report để biết vì sao một auto-configuration không chạy.
2. Đoán đúng giá trị cuối cùng của một property khi nó được đặt ở nhiều nơi (file trong jar, file cạnh jar, profile, biến môi trường, `-D`, `--arg`).
3. Chọn giữa `@Value` và `@ConfigurationProperties`, và biết các lỗi cấu hình nào làm ứng dụng dừng ngay lúc khởi động (điều bạn muốn) thay vì chạy với giá trị sai.

**Nguồn:** [Spring Boot 4.2 – Auto-configuration](https://docs.spring.io/spring-boot/4.2/reference/using/auto-configuration.html), [Creating your own auto-configuration](https://docs.spring.io/spring-boot/4.2/reference/features/developing-auto-configuration.html), [Externalized configuration](https://docs.spring.io/spring-boot/4.2/reference/features/external-config.html), [SpringApplication](https://docs.spring.io/spring-boot/4.2/reference/features/spring-application.html), [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide), mã nguồn `SpringApplication`, `ApplicationProperties`, `AopAutoConfiguration` ở tag [v4.2.1](https://github.com/spring-projects/spring-boot/tree/v4.2.1). Số đo: lab B1, B6, B7 trong [run_lab.py](labs/run_lab.py), lần chạy `t12-lab-2026-12-28-r4`.

---

## 1. Spring Boot thêm gì vào Spring

<span id="what-spring-boot-core-la-gi"></span>
<span id="why-tai-sao-can-spring-boot"></span>
<span id="components-ban-o-cac-co-che-cot-loi"></span>
<span id="compare-spring-framework-va-spring-boot"></span>

Spring Framework cho bạn container, AOP, transaction, MVC. Nó **không** quyết định giúp bạn dùng pool kết nối nào, chạy web server nào, đọc cấu hình từ đâu. Trước Spring Boot, mỗi dự án tự viết vài trăm dòng cấu hình cho những việc đó, và mỗi dự án viết một kiểu.

Spring Boot là một lớp quyết định sẵn đặt trên Spring:

| Cơ chế | Làm gì | Bạn thấy ở đâu |
|---|---|---|
| Starter | Một dependency kéo theo đúng bộ thư viện cho một việc, với phiên bản đã được thử cùng nhau | `spring-boot-starter-webmvc`, `spring-boot-starter-jdbc` |
| Quản lý phiên bản | `spring-boot-dependencies` ghim phiên bản cho vài trăm thư viện | Không cần ghi `<version>` cho Hibernate, Jackson, HikariCP |
| Auto-configuration | Đoán bean bạn cần từ những gì có trên classpath, và lùi lại khi bạn tự khai báo | Có `DataSource` mà không viết dòng nào |
| Cấu hình ngoài mã nguồn | Đọc property từ file, biến môi trường, `-D`, tham số dòng lệnh theo một thứ tự cố định | `application.properties`, `SPRING_DATASOURCE_URL` |
| Server nhúng | Tomcat/Jetty/Netty chạy bên trong ứng dụng | `java -jar app.jar` là chạy |
| Vận hành | Health, metrics, graceful shutdown, readiness | `/actuator/health` (xem [Production](springboot_production.md)) |

So với Spring thuần: mọi thứ Spring Boot làm, bạn đều tự làm được bằng `@Configuration`. Spring Boot không thêm năng lực mới cho container; nó thêm các **giá trị mặc định có lý do** và cách để đè chúng. Hiểu Spring Boot nghĩa là hiểu mặc định đó là gì và đè ở đâu.

Spring Boot 4 tách phần auto-configuration thành nhiều module nhỏ, mỗi công nghệ một module (`spring-boot-jdbc`, `spring-boot-webmvc`...), và package đổi theo (`org.springframework.boot.jdbc.autoconfigure`). Hệ quả đo được ở mục 2.1: classpath chỉ có ứng viên của những công nghệ bạn thực sự dùng.

## 2. Auto-configuration: từ classpath đến bean

<span id="how-1-auto-configuration-deep-dive"></span>

### 2.1 Danh sách ứng viên

<span id="11-spi-mechanism-co-che-phat-hien-extension-spring-boot-34"></span>

`@SpringBootApplication` gồm `@SpringBootConfiguration`, `@ComponentScan` và `@EnableAutoConfiguration`. Cái cuối import một `ImportSelector`. Selector này đọc mọi file `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` trên classpath; mỗi dòng trong file là tên một class auto-configuration.

Lab B6 đếm ứng viên trên classpath của bootapp, vốn chỉ có bốn dependency (`starter-jdbc`, `starter-aspectj`, `starter-validation`, `h2`): **26** class. Với Spring Boot 3, một file jar `spring-boot-autoconfigure` duy nhất chứa ứng viên của mọi công nghệ được hỗ trợ, nên con số lớn hơn nhiều; lab chưa đo trên Boot 3.

### 2.2 Điều kiện quyết định cái nào chạy

<span id="12-conditional-chain"></span>

Mỗi auto-configuration được gắn điều kiện. Ví dụ `DataSourceAutoConfiguration` (rút gọn):

```java
// spring-boot-jdbc 4.2.1, org.springframework.boot.jdbc.autoconfigure (đã lược bớt)
@AutoConfiguration(before = DataSourceInitializationAutoConfiguration.class)
@ConditionalOnClass({ DataSource.class, EmbeddedDatabaseType.class })    // có thư viện JDBC
@ConditionalOnMissingBean(type = "io.r2dbc.spi.ConnectionFactory")      // không phải ứng dụng R2DBC
@EnableConfigurationProperties(DataSourceProperties.class)
public final class DataSourceAutoConfiguration {
    @Configuration(proxyBeanMethods = false)
    @Conditional(PooledDataSourceCondition.class)                        // có HikariCP/Tomcat/DBCP2... hoặc đặt spring.datasource.type
    @ConditionalOnMissingBean({ DataSource.class, XADataSource.class })  // bạn chưa tự khai báo
    @Import({ DataSourceConfiguration.Hikari.class, DataSourceConfiguration.Tomcat.class, /* ... */ })
    protected static class PooledDataSourceConfiguration { }
}
```

| Điều kiện | Đúng khi | Xét lúc nào |
|---|---|---|
| `@ConditionalOnClass` | Class có trên classpath | Rất sớm, đọc bytecode, không nạp class |
| `@ConditionalOnMissingBean` | Chưa có bean kiểu đó | Sau khi đã đăng ký bean definition của bạn |
| `@ConditionalOnProperty` / `@ConditionalOnBooleanProperty` | Property có giá trị khớp | Khi đọc `Environment` |
| `@ConditionalOnBean` | Đã có bean kiểu đó | Phụ thuộc thứ tự, chỉ an toàn trong auto-configuration có `after = ...` |
| `@ConditionalOnWebApplication` | Ứng dụng là web (servlet hoặc reactive) | Theo `spring.main.web-application-type` |

Thứ tự là chìa khóa. Spring Boot xử lý bean definition của bạn (component scan, `@Bean`) **trước**, rồi mới xét auto-configuration. Vì vậy `@ConditionalOnMissingBean` trong auto-configuration nhìn thấy bean của bạn. Ngược lại, đặt `@ConditionalOnMissingBean` trong `@Configuration` của chính bạn thì kết quả phụ thuộc thứ tự quét, nên không đáng tin.

### 2.3 Lùi lại và loại bỏ

Lab B6 khởi động cùng một ứng dụng theo ba cách:

| Cách | Bean `DataSource` (B6, r4) | `PooledDataSourceConfiguration` | Số bean definition |
|---|---|---|---|
| Để Spring Boot tự làm | `HikariDataSource` | matched | 97 |
| Tự khai báo `@Bean DataSource` (`DriverManagerDataSource`) | `DriverManagerDataSource` | **not matched**: "@ConditionalOnMissingBean (types: javax.sql.DataSource,javax.sql.XADataSource; SearchStrategy: all) found beans of type..." | 93 |
| `spring.autoconfigure.exclude=...DataSourceAutoConfiguration` | Không có | không được xét | 64 |

Dòng hai là ý nghĩa của "auto-configuration lùi lại". Bạn không cần tắt gì cả; khai báo bean của mình là đủ. Dòng ba cho thấy loại bỏ một auto-configuration kéo theo cả chuỗi phụ thuộc vào nó (từ 97 xuống 64 bean definition: transaction manager, `JdbcTemplate`, khởi tạo SQL đều mất).

!!! warning "Dễ nhầm"
    "Tự khai báo một bean là tắt auto-configuration tương ứng." Chỉ tắt **phần** có `@ConditionalOnMissingBean` cho đúng kiểu đó. Khai báo `DataSource` riêng không làm mất `JdbcTemplate` hay transaction manager, vì chúng chỉ cần *một* `DataSource`, ai tạo cũng được. Nhưng property `spring.datasource.*` thì hết tác dụng, vì `DataSourceProperties` chỉ được dùng trong cấu hình bạn vừa thay thế.

### 2.4 Hỏi Spring Boot vì sao

<span id="13-debugging-auto-configuration"></span>

Chạy với `--debug` (hoặc `debug=true`) để in **condition evaluation report**: danh sách điều kiện đúng (positive matches) và sai (negative matches), mỗi dòng có lý do. Actuator có endpoint `/actuator/conditions` trả cùng nội dung dạng JSON. Trong code, `ConditionEvaluationReport.get(beanFactory)` cho cùng dữ liệu; lab B6 dùng cách này.

Con số lab B6 đọc được cho ứng dụng nhỏ này: **75** nguồn được xét (class auto-configuration, class lồng và method `@Bean` có điều kiện), **42** khớp hết, **33** không khớp, 7 class không có điều kiện. Gần một nửa số điều kiện là "không", và đó là chuyện bình thường. Khi một tính năng "không chạy", việc đầu tiên là tìm tên auto-configuration của nó trong phần negative matches.

## 3. Starter và tự viết auto-configuration

<span id="howcomponents-2-custom-starter-goi-dependency-va-auto-configuration-tai-su-dung"></span>
<span id="21-starter-structure"></span>

Một thư viện nội bộ dùng chung cho nhiều dịch vụ (ví dụ client gọi hệ thống thanh toán) nên đóng gói như cách Spring Boot làm:

| Phần | Chứa | Ghi chú |
|---|---|---|
| `acme-payment-autoconfigure` | Class `@AutoConfiguration`, class `@ConfigurationProperties`, file `META-INF/spring/...AutoConfiguration.imports` | Dependency của thư viện đánh dấu `optional` |
| `acme-payment-spring-boot-starter` | Không có code; chỉ là POM kéo `autoconfigure` + thư viện cần thiết | Thứ dịch vụ khai báo trong `pom.xml` |

```java
@AutoConfiguration
@ConditionalOnClass(PaymentClient.class)
@EnableConfigurationProperties(PaymentProperties.class)
public class PaymentAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean                      // dịch vụ nào cần khác thì tự khai báo, không phải fork thư viện
    PaymentClient paymentClient(PaymentProperties props, RestClient.Builder builder) {
        return new PaymentClient(builder.baseUrl(props.url()).build(), props.timeout());
    }
}
```

Ba quy tắc giữ auto-configuration lành mạnh: không dùng `@ComponentScan` bên trong (sẽ quét nhầm package của dịch vụ); mọi bean đều `@ConditionalOnMissingBean`; thêm `spring-boot-configuration-processor` để IDE gợi ý được property. Kiểm thử bằng `ApplicationContextRunner` của `spring-boot-test`, chạy được hàng chục tổ hợp điều kiện trong vài giây mà không cần khởi động ứng dụng thật.

## 4. Đọc cấu hình vào code

<span id="how-3-configurationproperties-deep"></span>

### 4.1 `@ConfigurationProperties`: nhóm property thành một kiểu

<span id="31-type-safe-binding"></span>
<span id="33-immutable-configurationproperties-cau-hinh-bat-bien"></span>

```java
@ConfigurationProperties("lab.retry")
@Validated
public record Retry(@Min(1) int maxAttempts,
                    Duration timeout,                                       // không ghi đơn vị = mili giây
                    @DurationUnit(ChronoUnit.SECONDS) Duration timeoutSeconds) {}
```

Record (hoặc class có constructor duy nhất) cho cấu hình bất biến: không ai đổi được giá trị sau khi khởi động. Lab B7 đọc `lab.retry.timeout=10` và `lab.retry.timeout-seconds=10`:

| Property | Kiểu Java | Giá trị đọc được (B7, r4) |
|---|---|---|
| `timeout=10` | `Duration` | `PT0.01S` (**10 mili giây**) |
| `timeout-seconds=10` với `@DurationUnit(SECONDS)` | `Duration` | `PT10S` |
| `max-attempts=0` với `@Min(1)` | `int` | Không khởi động: `BindValidationException` |

Dòng đầu là lỗi cấu hình kinh điển: ai đó ghi `timeout=30` với ý nghĩa 30 giây, và ứng dụng chạy với timeout 30 mili giây. Hãy luôn ghi đơn vị (`30s`, `500ms`) hoặc đặt `@DurationUnit`. `DataSize` có quy tắc tương tự, mặc định byte.

### 4.2 `@Value` hay `@ConfigurationProperties`

<span id="32-value-vs-configurationproperties"></span>
<span id="compare-value-va-configurationproperties"></span>

| | `@Value("${x.y}")` | `@ConfigurationProperties("x")` |
|---|---|---|
| Thiếu property | Không khởi động (lab B7: `PlaceholderResolutionException`), trừ khi có mặc định `${x.y:default}` | Field giữ giá trị mặc định của kiểu, không báo lỗi; muốn bắt buộc thì thêm `@NotNull`/`@NotBlank` cùng `@Validated` |
| Relaxed binding (`x.max-attempts`, `X_MAXATTEMPTS`) | Hạn chế | Đầy đủ |
| Kiểm tra hợp lệ | Không | `@Validated` + Bean Validation, lỗi lúc khởi động |
| SpEL (`#{...}`) | Có | Không |
| Gợi ý trong IDE | Không | Có, với configuration processor |

Dùng `@ConfigurationProperties` cho mọi nhóm cấu hình thật sự; `@Value` cho một giá trị lẻ cần SpEL. Điều quan trọng nhất ở cả hai là **giá trị sai phải làm ứng dụng không khởi động**. Ứng dụng không chạy thì bị phát hiện ngay lúc deploy; ứng dụng chạy với timeout sai thì chỉ bị phát hiện lúc có sự cố.

## 5. Vòng đời ứng dụng: sự kiện và runner

<span id="how-5-application-lifecycle-vong-oi-ung-dung-events"></span>
<span id="51-lifecycle-order"></span>

Lab B1 nghe mọi sự kiện của `SpringApplication` và ghi thứ tự (r4):

| # | Sự kiện / bước | Lúc này có gì |
|---|---|---|
| 1 | `ApplicationStartingEvent` | Chưa có `Environment`, chưa có log cấu hình |
| 2 | `ApplicationEnvironmentPreparedEvent` | `Environment` đã đọc xong mọi nguồn cấu hình (mục 6) |
| 3 | `ApplicationContextInitializedEvent` | Context đã tạo, chưa nạp bean definition |
| 4 | `ApplicationPreparedEvent` | Bean definition đã nạp, chưa tạo bean |
| 5 | Tạo bean, `SmartInitializingSingleton`, `SmartLifecycle.start()` | Xem [Spring Core, mục 2–3](spring_core.md#2-container-khoi-ong-qua-nhung-buoc-nao) |
| 6 | `ContextRefreshedEvent` | Mọi singleton đã sẵn sàng; web server đã nhận kết nối |
| 7 | `ApplicationStartedEvent`, rồi `AvailabilityChangeEvent: CORRECT` (liveness) | |
| 8 | `ApplicationRunner` (order 1), `CommandLineRunner` (order 2) | Hai loại runner xếp **chung** theo `@Order` |
| 9 | `ApplicationReadyEvent`, rồi `AvailabilityChangeEvent: ACCEPTING_TRAFFIC` (readiness) | Đây mới là lúc nên nhận traffic |
| 10 | `SpringApplication.run(...)` trả về | |

Hai hệ quả thực tế.

**Runner chạy trước khi ứng dụng "ready".** Một `CommandLineRunner` nạp cache mất 2 phút sẽ giữ readiness ở trạng thái chưa nhận traffic suốt 2 phút. Đó là điều tốt nếu bạn muốn chưa nhận request khi cache chưa có. Nhưng nếu runner treo hoặc ném exception thì ứng dụng không bao giờ ready (exception từ runner làm `run()` thất bại). Lưu ý web server đã mở cổng từ bước 6, nên load balancer chỉ kiểm cổng TCP sẽ gửi request tới sớm. Kubernetes phải dùng readiness probe `/actuator/health/readiness` (xem [Production](springboot_production.md)).

**Listener cho sự kiện 1–4 không thể là bean.** Lúc đó chưa có bean nào; phải đăng ký bằng `SpringApplication.addListeners(...)` (lab B1 làm cách này) hoặc khai báo trong file `META-INF/spring.factories`.

### 5.1 Sự kiện của riêng ứng dụng

<span id="52-custom-application-events"></span>

`ApplicationEventPublisher.publishEvent(new OrderPlaced(...))` và `@EventListener` dùng chung cơ chế với sự kiện ở trên. Listener chạy đồng bộ trên thread của người phát. Muốn chạy sau commit thì dùng `@TransactionalEventListener`; muốn tách thread thì dùng `@Async` cùng executor có giới hạn. Chi tiết ở [Spring Core, mục 8](spring_core.md#8-su-kien-trong-container).

## 6. Cấu hình nằm ngoài mã nguồn

<span id="howcomponents-6-externalized-configuration-cau-hinh-nam-ngoai-ma-nguon"></span>

### 6.1 Ai thắng khi một property được đặt nhiều nơi

<span id="61-propertysource-priority-o-uu-tien-nguon-property-cao-xuong-thap"></span>
<span id="how-8-propertysources-environment"></span>

`Environment` là một danh sách `PropertySource` xếp theo độ ưu tiên; khi đọc một key, Spring Boot lấy giá trị từ nguồn **đầu tiên** có key đó. Lab B7 đặt cùng key `lab.source` ở nhiều nơi rồi bỏ dần từng lớp:

| Các nguồn có `lab.source` | Giá trị thắng (B7, r4) |
|---|---|
| `setDefaultProperties(...)` + `application.properties` trong jar | `classpath:application.properties`: default properties là lớp **thấp nhất** |
| `application.properties` trong jar | `classpath:application.properties` |
| + `application-prod.properties` trong jar, bật profile `prod` | `classpath:application-prod.properties` |
| + `application.properties` cạnh nơi chạy (thư mục hiện tại) | `file:./application.properties` |
| File cạnh nơi chạy **và** profile `prod` trong jar | `file:./application.properties`: file cạnh jar **thắng** file profile trong jar |
| + biến môi trường `LAB_SOURCE=env` | `env` |
| + `-Dlab.source=sysprop` | `sysprop` |
| + `--lab.source=cli` | `cli` |

Lab còn in thứ tự các nguồn có key `lab.source`, từ cao xuống thấp, ở ca đầy đủ nhất: `cli, sysprop, env, file:application, classpath:application`. Thứ tự này khớp danh sách trong tài liệu Spring Boot: default properties → `@PropertySource` → file cấu hình → biến môi trường → system property → `SPRING_APPLICATION_JSON` → tham số dòng lệnh (sau đó là các nguồn chỉ có khi test).

Trong nhóm file cấu hình, tài liệu xếp: file trong jar < file profile trong jar < file ngoài jar < file profile ngoài jar. Dòng thứ năm của bảng là hệ quả ít người ngờ tới: một `application.properties` để quên cạnh file jar trên server sẽ đè mọi `application-prod.properties` đóng gói trong jar.

`@PropertySource` trên `@Configuration` chỉ được nạp lúc refresh context, nên quá muộn cho `logging.*` và `spring.main.*` (theo tài liệu).

### 6.2 Profile

<span id="howwhen-4-profiles-nhom-cau-hinh-theo-moi-truong"></span>
<span id="41-profile-configuration"></span>

Profile là tên một nhóm cấu hình: `--spring.profiles.active=prod` nạp thêm `application-prod.properties` (đè lên `application.properties`) và bật các bean `@Profile("prod")`. Lab B7 xác nhận `profiles=prod` và giá trị từ file profile.

Hai quy tắc giữ profile dễ hiểu: mỗi môi trường **một** profile chính (`dev`, `staging`, `prod`), đừng ghép năm profile để ra một môi trường; và đừng dùng profile để bật tắt tính năng nghiệp vụ. Tính năng thì dùng property (`@ConditionalOnBooleanProperty("feature.x.enabled")`) để đổi được mà không cần deploy lại với profile khác.

### 6.3 Biến môi trường và relaxed binding

Biến môi trường không chứa được dấu chấm hay gạch ngang. Tài liệu Spring Boot hướng dẫn đổi tên property sang tên biến môi trường như sau: thay `.` bằng `_`, **bỏ** `-`, rồi viết hoa. Ví dụ `lab.retry.max-attempts` thành `LAB_RETRY_MAXATTEMPTS`. Lab B7 đo hai cách viết:

| Biến môi trường | `maxAttempts` đọc được (B7, r4) |
|---|---|
| `LAB_RETRY_MAXATTEMPTS=7` (đúng quy tắc trong tài liệu) | 7 |
| `LAB_RETRY_MAX_ATTEMPTS=9` (gạch ngang thành gạch dưới) | 9: Spring Boot 4.2.1 cũng chấp nhận |

Cả hai đều chạy, nhưng hãy viết theo quy tắc trong tài liệu, vì đó là dạng được bảo đảm.

### 6.4 Bí mật và cấu hình từ xa

<span id="62-spring-cloud-config-server-integration"></span>
<span id="63-hashicorp-vault-dynamic-secrets"></span>
<span id="64-kubernetes-configmap-secret"></span>
<span id="65-jasypt-inline-property-encryption"></span>
<span id="66-secrets-management-trade-offs"></span>

Mật khẩu cơ sở dữ liệu, khóa API không được nằm trong file trong jar hay trong repository. Bảng dưới so các cách phổ biến; cách cài đặt chi tiết nằm ở [Production](springboot_production.md).

| Cách | Bí mật nằm ở đâu | Đổi bí mật cần gì | Rủi ro chính |
|---|---|---|---|
| Biến môi trường | Cấu hình deploy (Kubernetes Secret, biến của CI) | Khởi động lại | Lộ qua `/actuator/env` nếu mở endpoint, qua log in toàn bộ môi trường |
| File gắn vào container (`spring.config.import=configtree:/run/secrets/`) | File trong volume | Khởi động lại (hoặc đọc lại tùy ứng dụng) | Quyền đọc file trong container |
| Kubernetes Secret | etcd của cluster, chỉ được mã hóa base64 | Khởi động lại pod | Base64 **không** phải mã hóa; cần RBAC và bật mã hóa etcd |
| Spring Cloud Config Server | Một dịch vụ cấu hình tập trung (Git phía sau) | Refresh hoặc khởi động lại | Thêm một dịch vụ phải luôn sống lúc khởi động |
| HashiCorp Vault (Spring Cloud Vault) | Vault; có thể cấp mật khẩu DB tạm thời | Tự gia hạn hoặc cấp mới | Ứng dụng phải xử lý đúng việc mật khẩu hết hạn giữa chừng |
| Jasypt `ENC(...)` trong file | Bản mã nằm trong repository, khóa giải mã ở nơi khác | Mã hóa lại, deploy lại | Chỉ chuyển bài toán sang chỗ giữ khóa giải mã |

## 7. Khởi động nhanh hơn: lazy-init và các lựa chọn khác

<span id="trade-offs-7-startup-optimization-toi-uu-thoi-gian-khoi-ong"></span>

`spring.main.lazy-initialization=true` biến mọi bean thành lazy: chỉ tạo khi có người cần. Lab B6 đăng ký 300 bean `Widget` và một bean luôn ném exception trong constructor:

| | Eager (mặc định) | Lazy (B6, r4) |
|---|---|---|
| `Widget` được tạo lúc khởi động | 300 | 0 |
| Sau một lần `getBean("widget7")` | 300 | 1 |
| Bean lỗi trong constructor | **Không khởi động**: `IllegalStateException: cannot connect to payment gateway` | Khởi động thành công; lỗi `BeanCreationException` ở **lần dùng đầu tiên** |

Hàng cuối là cái giá của lazy-init. Lỗi cấu hình hay lỗi kết nối, lẽ ra chặn deploy, giờ thành lỗi ở request đầu tiên của người dùng, sau khi readiness đã báo xanh. Request đầu tiên cũng chậm hơn vì phải tạo bean. Thời gian khởi động lab đo được (62 ms so với 41 ms cho 300 bean rỗng) quá nhỏ và nhiễu để kết luận gì; lợi ích thật chỉ có với ứng dụng nhiều bean nặng.

| Cách | Giảm thời gian khởi động | Cái giá |
|---|---|---|
| Lazy-init toàn cục | Có, tùy số bean nặng | Lỗi lộ muộn; request đầu chậm |
| `@Lazy` cho vài bean nặng ít dùng | Có, có chọn lọc | Phải biết bean nào |
| Bỏ starter không dùng | Ít auto-configuration phải xét (lab B6: 26 ứng viên với 4 dependency) | Không |
| CDS (Class Data Sharing) / AOT cache của JVM | Giảm thời gian nạp class | Bước build thêm, cache theo phiên bản JDK |
| Native image (GraalVM) | Khởi động mili giây | Build lâu, reflection phải khai báo (xem [GraalVM native](../java/modern/graalvm_native.md)) |

Lazy-init hợp với môi trường dev và test, nơi khởi động nhanh quan trọng hơn bắt lỗi sớm. Trên production, hãy để eager.

## 8. `@Async` và `CompletableFuture`

<span id="howtrade-offs-9-async-completablefuture"></span>
<span id="91-setup"></span>
<span id="92-basic-async"></span>
<span id="93-custom-thread-pool-pool-thread-tuy-chinh"></span>
<span id="94-async-caveats"></span>
<span id="95-completablefuture-patterns"></span>

Phần này đã chuyển sang [Scheduling & Async, mục 3](springboot_scheduling.md#3-async-executor-khong-bao-gio-lon-them): executor mặc định Spring Boot tạo cho `@Async`, giới hạn hàng đợi, exception bị nuốt, và self-invocation. Hai điều cần nhớ ngay: `@Async` là proxy nên gọi qua `this` không bất đồng bộ ([Spring AOP, mục 4](spring_aop.md#4-self-invocation-loi-hay-gap-nhat)); `CompletableFuture.supplyAsync` không truyền executor thì chạy trên common pool (đo ở [Java concurrency nâng cao](../java/core/concurrency_advanced.md)).

## 9. Vì sao thiết kế như vậy

<span id="when-chon-co-che-nao"></span>

| Lựa chọn của Spring Boot | Được gì | Trả giá gì |
|---|---|---|
| Đoán bean từ classpath | Ứng dụng chạy được với gần như không cấu hình | Thêm một dependency có thể làm xuất hiện bean bạn không ngờ (ví dụ thêm thư viện JDBC là có `DataSource` và cần URL) |
| Lùi lại khi bạn tự khai báo | Đè được bất kỳ mặc định nào mà không fork | Thay một bean là mất luôn property `spring.*` tương ứng |
| Thứ tự nguồn cấu hình cố định | Một cách đè giống nhau cho mọi môi trường | File để quên cạnh jar âm thầm thắng file profile |
| Eager init mặc định | Lỗi lộ lúc deploy | Khởi động chậm hơn |
| Module nhỏ từ Boot 4 | Ít ứng viên, rõ phụ thuộc | Nâng cấp từ Boot 3 phải đổi tên starter, package |

## 10. Bảng chẩn đoán

<span id="production-checklist-van-hanh"></span>

| Triệu chứng | Nghi phạm đầu tiên | Kiểm tra |
|---|---|---|
| Tính năng Spring Boot "không chạy" | Một điều kiện sai | `--debug`, tìm auto-configuration trong negative matches |
| `spring.datasource.*` không có tác dụng | Bạn đã tự khai báo `DataSource` | Tìm `@Bean DataSource` trong code và thư viện nội bộ |
| Giá trị cấu hình khác với file `application-prod.properties` | Nguồn cao hơn đè: biến môi trường, `-D`, file cạnh jar | `/actuator/env/<key>` cho biết nguồn nào thắng |
| Timeout ngắn bất thường | `Duration` không ghi đơn vị (mili giây) | Ghi `30s`, hoặc `@DurationUnit` |
| Ứng dụng khởi động nhưng lỗi ở request đầu | Lazy-init che lỗi tạo bean | Tắt lazy-init, khởi động lại |
| Readiness chậm xanh sau deploy | Runner chạy lâu | Đo thời gian runner, chuyển việc nặng sang nền nếu chấp nhận được |
| `ClassNotFoundException` sau khi nâng lên Boot 4 | Package auto-configuration đổi theo module | Đối chiếu Spring Boot 4.0 Migration Guide; dùng `spring-boot-starter-classic` tạm thời |

## 11. Tự kiểm tra kiểu Feynman

1. Giải thích cho người mới: vì sao thêm `spring-boot-starter-jdbc` là có `DataSource` mà không viết dòng cấu hình nào?
2. Bạn tự khai báo `@Bean DataSource`. Còn `JdbcTemplate` không? Còn `spring.datasource.hikari.maximum-pool-size` có tác dụng không?
3. Server có `application.properties` cạnh file jar với `db.url=A`; trong jar có `application-prod.properties` với `db.url=B`; chạy với profile `prod`. Giá trị nào thắng, và vì sao đây là cái bẫy?
4. Ai đó ghi `client.timeout=30` cho một property kiểu `Duration`. Ứng dụng dùng timeout bao lâu?
5. Vì sao một `CommandLineRunner` chạy lâu làm readiness chậm, mà web server đã mở cổng?
6. **Dự đoán (chưa chạy trong lab):** đặt `lab.source` vừa trong biến `SPRING_APPLICATION_JSON` vừa bằng `-Dlab.source=x`. Giá trị nào thắng?
7. **Phát biểu sai:** "Bật lazy-initialization trên production là cách an toàn để khởi động nhanh hơn." Sửa lại.
8. **Đổi một dữ kiện (chưa chạy trong lab):** trong lab B6, bean lỗi có `@Lazy(false)` trong khi `spring.main.lazy-initialization=true`. Ứng dụng có khởi động không?

**Sai câu nào thì đọc lại:** câu 1–2 → mục 2; câu 3, 6 → mục 6.1; câu 4 → mục 4.1; câu 5 → mục 5; câu 7–8 → mục 7.

??? note "Đáp án"
    1. Starter kéo thư viện JDBC và HikariCP vào classpath. Danh sách auto-configuration có `DataSourceAutoConfiguration`; điều kiện `@ConditionalOnClass(DataSource.class)` đúng và `@ConditionalOnMissingBean(DataSource.class)` đúng (bạn chưa khai báo), nên nó tạo `HikariDataSource`. Lab B6: `datasource_class=HikariDataSource`, `pooled_config=matched`. (Đã đo.)
    2. `JdbcTemplate` vẫn có, vì nó chỉ cần một `DataSource`, ai tạo cũng được. `spring.datasource.hikari.*` thì hết tác dụng, vì cấu hình đọc các property đó (`PooledDataSourceConfiguration`) đã lùi lại. Lab B6 đo phần lùi lại (`not_matched`, `DriverManagerDataSource`); phần `JdbcTemplate` là suy luận từ điều kiện của `JdbcTemplateAutoConfiguration`. (Một phần đã đo.)
    3. `A` thắng. File ngoài jar có độ ưu tiên cao hơn file profile trong jar. Đây là bẫy vì người ta nghĩ profile luôn đè file thường, và một file để quên trên server sẽ âm thầm đè cấu hình prod. Lab B7: `file_vs_classpath_profile` ra `file:./application.properties`. (Đã đo.)
    4. 30 mili giây: `Duration` không ghi đơn vị được hiểu là mili giây. Lab B7: `timeout=10` thành `PT0.01S`. (Đã đo.)
    5. Runner chạy sau `ContextRefreshedEvent` (lúc này web server đã nhận kết nối) và trước `ApplicationReadyEvent`; readiness chỉ chuyển sang `ACCEPTING_TRAFFIC` sau `ApplicationReadyEvent`. Lab B1 đo đúng thứ tự này. (Đã đo thứ tự; trong lab B1 không có web server, nên phần "đã mở cổng" lấy theo tài liệu.)
    6. Suy luận, chưa đo: `SPRING_APPLICATION_JSON` đứng **trên** system property trong danh sách của tài liệu Spring Boot, nên giá trị trong JSON thắng `-D`. (Theo thứ tự trong tài liệu; lab chưa đo nguồn này.)
    7. Lazy-init làm lỗi tạo bean lộ ở request đầu tiên thay vì lúc khởi động; readiness đã xanh trong khi bean chưa tạo được. Lab B6: bean lỗi làm ứng dụng eager không khởi động, còn ứng dụng lazy thì khởi động và lỗi ở lần dùng đầu. Câu đúng: lazy-init hợp với dev/test; trên production nên để eager, chỉ `@Lazy` có chọn lọc. (Đã đo.)
    8. Suy luận, chưa đo: không khởi động. `@Lazy(false)` trên bean đè cấu hình lazy toàn cục, nên bean đó vẫn được tạo lúc khởi động và ném exception. Theo tài liệu `SpringApplication` về lazy initialization. (Suy luận.)

**Sau khi đối chiếu:** câu 3 và câu 6 là loại câu hỏi bạn sẽ gặp lúc 2 giờ sáng. Hãy nhớ thao tác `/actuator/env/<key>`: nó cho biết nguồn nào đang thắng, nên bạn không phải đoán.

## 12. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --only B1,B6,B7 --output artifacts/runs/t12-lab-<ngày>-r1 --docker-data D:/
```

Bài tập: thêm một ca vào `B7_CASES` trong runner với biến `SPRING_APPLICATION_JSON='{"lab":{"source":"json"}}'` và `-Dlab.source=sysprop`, rồi kiểm dự đoán ở câu 6.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Danh sách auto-configuration:** Boot 2.7 giới thiệu file `AutoConfiguration.imports` và vẫn đọc `spring.factories`; Boot 3.0 bỏ hẳn việc đọc auto-configuration từ `spring.factories`. Thư viện nội bộ viết cho Boot 2 mà chỉ có `spring.factories` sẽ **lặng lẽ không được nạp** trên Boot 3+.
    - **Module hóa (Boot 4):** starter đổi tên (`spring-boot-starter-web` thành `spring-boot-starter-webmvc`, `spring-boot-starter-aop` thành `spring-boot-starter-aspectj`), package auto-configuration đổi theo module. `spring-boot-starter-classic` giữ cách tổ chức cũ để nâng cấp từng bước (theo Spring Boot 4.0 Migration Guide).
    - **Cấu hình:** cách xử lý file cấu hình đổi ở Boot 2.4 (`spring.config.activate.on-profile`, `spring.config.import`); Boot 2.7 và 3.x giống Boot 4 ở thứ tự nguồn trong mục 6.1.
    - **Vòng phụ thuộc** cấm theo mặc định từ Boot 2.6 (xem [Spring Core, mục 7](spring_core.md#7-vong-phu-thuoc)).

## Học tiếp

<span id="ghi-chu-chu-e-tiep-theo"></span>

- [Spring Boot Web](springboot_web.md): auto-configuration của Spring MVC và Tomcat, thread pool của server.
- [Spring Boot Data](springboot_data.md): `DataSource`, HikariCP, transaction.
- [Spring Boot Production](springboot_production.md): actuator, health, readiness, graceful shutdown.
