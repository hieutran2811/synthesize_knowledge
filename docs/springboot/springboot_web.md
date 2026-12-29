---
title: "Spring Boot Web Layer – REST, WebFlux, Security và Production"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1 (Spring MVC), Tomcat 11.0.30, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 9
---
# Spring Boot Web Layer – REST, WebFlux, Security và Production

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Boot Core](springboot_core.md), [Spring AOP](spring_aop.md), [HTTP client](../java/core/networking_http.md) · Học tiếp: [Spring Security](spring_security.md), [Spring Boot Data](springboot_data.md)

**Bài này dành cho ai:** người viết REST API bằng Spring MVC. Người mới đọc mục 1–5 theo thứ tự. Người đã đi làm đọc mục 2 (thread pool của Tomcat), mục 4–5 (lỗi và validation trả gì cho client) và mục 6 (filter, interceptor, advice thấy exception lúc nào).

**Học xong bạn làm được:**

1. Lần theo một request từ socket tới controller và chỉ ra chặng nào trả 400, 401, 404, 500.
2. Tính được số request đồng thời Tomcat phục vụ được, và biết chuyện gì xảy ra khi bật virtual thread.
3. Thiết kế error contract và validation để client nhận đúng mã lỗi, không lộ thông tin nội bộ.

<span id="nguon-chinh-thuc"></span>
**Nguồn:** [Spring Boot 4.2 – Servlet web applications](https://docs.spring.io/spring-boot/4.2/reference/web/servlet.html), [Application properties](https://docs.spring.io/spring-boot/4.2/appendix/application-properties/index.html), [Spring Framework 7.1 – DispatcherServlet](https://docs.spring.io/spring-framework/reference/7.1/web/webmvc/mvc-servlet.html), [Validation](https://docs.spring.io/spring-framework/reference/7.1/web/webmvc/mvc-controller/ann-validation.html), [Error responses](https://docs.spring.io/spring-framework/reference/7.1/web/webmvc/mvc-ann-rest-exceptions.html), [Interception](https://docs.spring.io/spring-framework/reference/7.1/web/webmvc/mvc-servlet/handlermapping-interceptor.html), [API versioning](https://docs.spring.io/spring-framework/reference/7.1/web/webmvc-versioning.html), [Tomcat 11 – HTTP connector](https://tomcat.apache.org/tomcat-11.0-doc/config/http.html), [RFC 9457 – Problem Details](https://www.rfc-editor.org/rfc/rfc9457). Số đo: lab B9 trong [run_lab.py](labs/run_lab.py) (project `labs/webapp`), lần chạy `t12-lab-2026-12-28-r5`.

---

## 1. Một request đi qua những đâu

<span id="what-spring-boot-web-layer-la-gi"></span>
<span id="why-vi-sao-phai-thiet-ke-web-layer-co-chu-ich"></span>
<span id="components-request-lifecycle"></span>

Web layer là phần biến một request HTTP thành một lời gọi method Java, rồi biến kết quả (hoặc exception) thành response. Nó không chứa nghiệp vụ. Nhưng mọi quyết định ở đây (mã lỗi, định dạng lỗi, giới hạn đồng thời, timeout) là **hợp đồng với client**, và sửa hợp đồng sau khi đã có client thì rất đắt.

Một request `POST /orders` đi qua các chặng sau. Cột cuối là thứ client nhận được nếu chặng đó từ chối:

| # | Chặng | Làm gì | Từ chối thì client nhận |
|---|---|---|---|
| 1 | Tomcat acceptor/poller | Nhận kết nối TCP, đọc request khi có dữ liệu | Kết nối bị từ chối hoặc treo, nếu đã quá `max-connections` và hàng đợi đầy |
| 2 | Tomcat worker thread | Lấy một thread trong pool để xử lý request | Request phải chờ trong hàng đợi (mục 2) |
| 3 | Servlet filter chain | Các `Filter`, gồm cả Spring Security (`FilterChainProxy`) | 401, 403 (xem [Spring Security](spring_security.md)) |
| 4 | `DispatcherServlet` → `HandlerMapping` | Tìm controller method khớp URL và HTTP method | 404, 405 |
| 5 | `HandlerInterceptor.preHandle` | Kiểm tra theo từng handler | Tùy interceptor |
| 6 | Argument resolver | Đọc path, query, body; chuyển kiểu; validate | 400 |
| 7 | Controller method | Gọi service | Exception → mục 4 |
| 8 | Return value handler | Chuyển object thành JSON bằng message converter (Jackson 3) | 406, 500 |
| 9 | `afterCompletion`, filter trả về | Dọn dẹp, ghi log | Không đổi được response nữa nếu đã gửi |

Hai hệ quả quan trọng. Thứ nhất, mỗi chặng chỉ thấy những gì chặng trước để lọt qua: Spring Security từ chối ở chặng 3 thì controller advice ở chặng 7 không bao giờ thấy request. Thứ hai, mỗi chặng có cách xử lý lỗi riêng. Mục 4 và 6 cho thấy hệ quả này bằng số đo.

## 2. Thread pool của Tomcat: bao nhiêu request chạy cùng lúc

Với Spring MVC trên Tomcat, **mỗi request đang xử lý giữ một worker thread** từ đầu đến cuối, kể cả lúc thread chỉ ngồi chờ database hay dịch vụ khác. Vì vậy số request xử lý đồng thời bị chặn bởi số thread. Lab B9 đọc cấu hình connector khi Spring Boot khởi động với giá trị mặc định:

| Thuộc tính Boot | Mặc định (B9, r5) | Nghĩa |
|---|---|---|
| `server.tomcat.threads.max` | 200 | Số worker thread tối đa |
| `server.tomcat.threads.min-spare` | 10 | Số thread giữ sẵn |
| `server.tomcat.accept-count` | 100 | Hàng đợi kết nối của hệ điều hành khi không còn thread nhận |
| `server.tomcat.max-connections` | 8192 | Số kết nối Tomcat giữ mở cùng lúc |
| connection timeout | 60000 ms | Chờ dòng request đầu tiên sau khi kết nối |

Lab B9 gửi **16 request đồng thời**, mỗi request ngủ 300 ms trong controller (giả lập một lời gọi chậm):

| Cấu hình | Thời gian cho 16 request | Số thread khác nhau |
|---|---|---|
| Mặc định (200 thread) | 361 ms | 16 |
| `threads.max=4` | 1208 ms (4 đợt × 300 ms) | 4 |
| `threads.max=4` + `spring.threads.virtual.enabled=true` | 304 ms | 16 virtual thread |

Hàng thứ hai là định luật Little: **thông lượng tối đa ≈ số thread / thời gian xử lý mỗi request**. Với 4 thread và 300 ms, tối đa khoảng 13 request mỗi giây; request thứ 5 trở đi xếp hàng. Với 200 thread và 300 ms là khoảng 660 request mỗi giây. Nếu endpoint chậm lên 3 giây vì database, con số rơi xuống 66 request mỗi giây cho **toàn bộ** ứng dụng, kể cả endpoint nhanh, vì endpoint nhanh cũng phải chờ thread.

Hàng thứ ba cho thấy một điều tài liệu thuộc tính của Boot có ghi nhưng dễ bỏ qua: khi bật virtual thread, Tomcat dùng `VirtualThreadExecutor` và **`threads.max` không còn tác dụng** (lab đọc ra `maxThreads=-1`). Mỗi request có virtual thread riêng.

!!! warning "Dễ nhầm"
    Virtual thread không làm database nhanh hơn. Nó chỉ dời chỗ nghẽn: trước đây 200 thread Tomcat chặn bớt lưu lượng, giờ hàng nghìn request cùng lao vào pool kết nối, mà pool mặc định của HikariCP chỉ có **10 kết nối** ([Spring Boot Data](springboot_data.md), lab B11). Request phải chờ kết nối, và sau 30 giây (timeout mặc định) thì lỗi. Bật virtual thread thì phải đặt giới hạn đồng thời ở chỗ khác: bulkhead, semaphore, hay giới hạn ở gateway.

Chọn `threads.max` thế nào: đo thời gian xử lý thật (p95) và số request mỗi giây cần phục vụ, nhân lại để ra số thread cần, rồi kiểm tra pool kết nối và RAM theo cùng con số đó. Tăng thread mà không tăng pool kết nối chỉ làm request xếp hàng ở chỗ khác.

## 3. Thiết kế REST API

<span id="how-thiet-ke-rest-api"></span>
<span id="resource-method-va-status-code"></span>
<span id="dto-pagination-va-entity-boundary"></span>

REST xoay quanh **resource** (danh từ, ví dụ `/orders/42`) và **HTTP method** (động từ có ngữ nghĩa chuẩn). Ngữ nghĩa chuẩn quan trọng vì proxy, cache và client thư viện đều dựa vào nó, ví dụ client tự retry `GET` và `PUT` nhưng không tự retry `POST`.

| Method | Dùng cho | Idempotent | Mã thành công hay dùng |
|---|---|---|---|
| `GET /orders/42` | Đọc | Có | 200; 404 nếu không có |
| `POST /orders` | Tạo mới | Không | 201 kèm header `Location` |
| `PUT /orders/42` | Thay toàn bộ | Có | 200 hoặc 204 |
| `PATCH /orders/42` | Sửa một phần | Tùy cách thiết kế | 200 hoặc 204 |
| `DELETE /orders/42` | Xóa | Có | 204 |

Mã lỗi cũng là hợp đồng: 400 (request sai), 401 (chưa xác thực), 403 (đã xác thực nhưng không có quyền), 404, 409 (xung đột trạng thái, ví dụ đơn đã thanh toán), 422 (đúng cú pháp nhưng sai nghiệp vụ, nếu nhóm dùng), 429 (quá giới hạn), 500 (lỗi phía server). Client dựa vào mã để quyết định thử lại hay không: 5xx và 429 có thể thử lại, 4xx thì không.

**Đừng trả entity JPA ra ngoài.** Ba lý do: thêm một field vào entity là đổi hợp đồng API mà không ai để ý; serialize một quan hệ lazy sẽ chạy query ngoài ý muốn hoặc lỗi (mục open-in-view trong [Spring Boot Data](springboot_data.md)); và nhận entity làm `@RequestBody` cho phép client gán cả những field không được phép (mass assignment). Dùng DTO (thường là `record`) cho cả request và response.

Phân trang: `Page` đếm tổng số dòng bằng một câu `COUNT` riêng, còn `Slice` và keyset không đếm. Số đo và cách chọn nằm ở [Spring Data JPA](../java/data/spring_data_jpa.md).

## 4. Lỗi trả về cho client

<span id="how-error-contract-voi-problemdetail"></span>
<span id="business-exception-hierarchy"></span>
<span id="success-wrapper-va-problemdetail"></span>

Khi controller ném exception, Spring MVC tìm một `HandlerExceptionResolver` xử lý được. Thứ tự gồm: method `@ExceptionHandler` (trong controller hoặc `@ControllerAdvice`), rồi resolver cho các exception chuẩn của Spring MVC, rồi `@ResponseStatus`. Nếu không resolver nào xử lý, exception đi ra servlet container, và Spring Boot chuyển request sang đường dẫn `/error` để dựng body lỗi.

Lab B9 gọi các tình huống lỗi hay gặp với cấu hình mặc định và với `spring.mvc.problemdetails.enabled=true`:

| Tình huống | Mặc định | Bật ProblemDetail |
|---|---|---|
| Thiếu `@RequestParam` | 400, JSON `error,path,status,timestamp` | 400, `application/problem+json`, `detail` nêu tên tham số |
| Sai kiểu (`x=abc` cho `int`) | 400, JSON Boot | 400, problem+json, nêu tên tham số |
| Body `@Valid` sai | 400, JSON Boot | 400, problem+json, `detail` = "Invalid request content." |
| JSON hỏng | 400, JSON Boot | 400, problem+json |
| Exception của ứng dụng (`IllegalStateException`) | 500, JSON Boot | **500, vẫn JSON Boot** |
| URL không tồn tại | 404, JSON Boot | 404, problem+json |
| Exception có `@ExceptionHandler` riêng | 409, đúng như handler trả | 409, như cũ |

Ba điều rút ra từ bảng:

1. **Body mặc định không có chi tiết.** Boot chỉ trả `timestamp`, `status`, `error`, `path`. Lab kiểm: message của exception (giả lập chứa mật khẩu database) **không** xuất hiện trong body. Lý do là `spring.web.error.include-message`, `include-binding-errors`, `include-stacktrace` đều mặc định `never`. Đây là mặc định an toàn; đừng đổi sang `always` ở production.
2. **ProblemDetail chỉ áp cho exception chuẩn của Spring MVC.** Bật thuộc tính, Boot đăng ký một `ResponseEntityExceptionHandler` lo các exception như thiếu tham số, sai kiểu, body sai. Exception của chính ứng dụng vẫn đi đường `/error` và nhận body cũ. Muốn mọi lỗi cùng một định dạng, bạn phải tự viết handler.
3. **Lỗi validation không liệt kê field nào sai,** ở cả hai chế độ. Client cần biết field nào sai thì bạn phải tự đưa vào body.

Một error contract đủ dùng cho hầu hết API: dùng định dạng RFC 9457 (`type`, `title`, `status`, `detail`, `instance`) cộng thêm một mã lỗi ổn định cho máy đọc và danh sách lỗi theo field:

```java
@RestControllerAdvice
class ApiErrors extends ResponseEntityExceptionHandler {   // giữ phần xử lý exception chuẩn của Spring MVC

    @ExceptionHandler(BusinessException.class)
    ProblemDetail business(BusinessException e) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(e.status(), e.getMessage()); // message do bạn viết, an toàn để lộ
        pd.setProperty("code", e.code());                   // ví dụ ORDER_ALREADY_PAID: client so sánh mã, không so sánh câu chữ
        return pd;
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException e,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        ProblemDetail pd = e.getBody();
        pd.setProperty("errors", e.getFieldErrors().stream()
                .map(f -> Map.of("field", f.getField(), "message", String.valueOf(f.getDefaultMessage()))).toList());
        return ResponseEntity.status(status).body(pd);
    }
}
```

Exception nghiệp vụ nên có một lớp cha (`BusinessException` mang `status` và `code`), các lớp con theo tình huống (`OrderAlreadyPaid` → 409, `OrderNotFound` → 404). Exception còn lại (lỗi lập trình, lỗi hạ tầng) để rơi xuống 500 với body không có chi tiết, và ghi log đầy đủ ở server.

Có nên bọc mọi response thành công trong `{"success": true, "data": ...}`? HTTP đã có mã trạng thái để báo thành công hay thất bại; lớp bọc thêm một nguồn sự thật thứ hai có thể mâu thuẫn với mã (200 kèm `success: false`). Chỉ dùng khi bị ràng buộc bởi client cũ.

## 5. Validation: 400 hay 500

<span id="how-validation-ung-ranh-gioi"></span>

Spring MVC 7.1 có hai cơ chế validation, và lab B9 cho thấy chúng trả mã khác nhau:

| Cách viết | Cơ chế | Exception | Mã (B9, r5) |
|---|---|---|---|
| `@Valid @RequestBody OrderReq req` | Bean Validation trên object | `MethodArgumentNotValidException` | 400 |
| `@RequestParam @Min(1) int n`, class **không** có `@Validated` | Method validation có sẵn của Spring MVC (từ 6.1) | `HandlerMethodValidationException` | 400 |
| Như trên, nhưng class controller có `@Validated` | Method validation qua proxy AOP | `ConstraintViolationException` | **500** |

Hàng cuối là bẫy thật. Trước Spring 6.1, muốn validate `@RequestParam` thì phải đặt `@Validated` lên class controller, nên rất nhiều code cũ có annotation này. Từ 6.1, nó làm validation chạy qua proxy AOP (bài [Spring AOP](spring_aop.md)) thay vì cơ chế của Spring MVC. Exception ném ra không phải loại Spring MVC biết, nên rơi xuống 500. Tài liệu Spring Framework ghi rõ: muốn dùng cơ chế có sẵn thì **bỏ `@Validated` ở mức class** của controller. Spring Boot còn có thuộc tính `spring.validation.method.adapt-constraint-violations` (mặc định `false`) để chuyển `ConstraintViolation` sang dạng kết quả validation của Spring; lab chưa đo thuộc tính này.

Validate ở đâu: kiểm định dạng (bắt buộc, độ dài, khoảng giá trị) ở web layer bằng annotation. Kiểm nghiệp vụ (tồn kho đủ không, đơn đã thanh toán chưa) ở service, vì nó cần dữ liệu và phải đúng dù được gọi từ REST, message hay job. Chi tiết về Bean Validation (nhóm, `@Valid` lồng nhau, `null` hợp lệ với `@Size`) nằm ở [Bean Validation](../java/core/bean_validation.md).

## 6. Filter, Interceptor và `@ControllerAdvice`: ai thấy exception

<span id="how-filter-interceptor-va-controlleradvice"></span>

Ba công cụ nằm ở ba tầng khác nhau. Lab B9 gắn cả ba vào cùng một ứng dụng và ghi lại thứ tự chạy cho hai trường hợp:

**Exception có `@ExceptionHandler` xử lý (409):**

```
filter.before > interceptor.preHandle > controller > advice > interceptor.afterCompletion:ex=null > filter.after:status=409
```

**Exception không ai xử lý (500):**

```
filter.before > interceptor.preHandle > controller > interceptor.afterCompletion:ex=UnhandledEx > filter.exception:ServletException/UnhandledEx
```

Đọc kỹ hai dòng này:

- Khi advice đã xử lý, interceptor nhận `ex=null` và filter chỉ thấy mã 409. **Đếm lỗi trong interceptor hay filter bằng tham số exception sẽ bỏ sót mọi lỗi đã được xử lý.** Muốn đếm lỗi, đọc mã trạng thái, hoặc dùng metric `http.server.requests` có sẵn.
- `postHandle` không chạy trong cả hai trường hợp, vì controller không trả về bình thường.
- Exception không ai xử lý đi ra filter dưới dạng `ServletException` bọc exception gốc.

| Việc | Đặt ở đâu | Lý do |
|---|---|---|
| Xác thực, phân quyền | Spring Security (filter) | Phải chặn trước khi tới controller, kể cả URL không có controller |
| Correlation id, MDC, đo thời gian toàn request | `Filter` (`OncePerRequestFilter`) | Bao trọn cả security và lỗi 404 |
| Kiểm tra cần biết handler nào (annotation trên method) | `HandlerInterceptor` | Chỉ interceptor nhận được `handler` |
| Chuyển exception thành response | `@RestControllerAdvice` | Một chỗ cho mọi controller |
| Việc xuyên ngang ở tầng service (transaction, retry) | AOP | Không phụ thuộc HTTP |

## 7. Spring MVC hay WebFlux

<span id="how-spring-mvc-hay-webflux"></span>
<span id="functional-endpoint-trong-webflux"></span>

WebFlux dùng một số ít thread event loop và không chặn thread khi chờ I/O, nên cần ít thread hơn cho cùng số kết nối. Cái giá: mọi thư viện trên đường đi phải non-blocking (driver R2DBC thay JDBC, `WebClient` thay `RestClient`), stack trace khó đọc, và context (transaction, security, MDC) phải truyền theo kiểu reactive. WebFlux còn có kiểu khai báo route bằng hàm (functional endpoint, `RouterFunction`) thay cho annotation.

Từ Java 21, virtual thread cho Spring MVC phần lớn lợi ích về số thread mà vẫn giữ code tuần tự. Bài [Reactive](../java/core/reactive.md) đo cùng một tải: 10.000 lần chờ 100 ms mất 241 ms với Reactor, 128 ms với virtual thread. Quy tắc chọn:

| Tình huống | Chọn |
|---|---|
| API CRUD, JDBC/JPA, nhóm quen code tuần tự | Spring MVC (thêm virtual thread nếu nhiều I/O chờ) |
| Streaming (SSE, WebSocket nhiều kết nối), gateway, backpressure | WebFlux |
| Đã có toàn bộ stack reactive (R2DBC, client reactive) | WebFlux |

Không trộn: gọi code blocking (JDBC, `Thread.sleep`) trong WebFlux làm nghẽn event loop của cả ứng dụng.

## 8. Gọi HTTP ra ngoài

<span id="how-goi-http-bang-restclient-va-webclient"></span>
<span id="restclient-synchronous"></span>
<span id="webclient-reactivenon-blocking"></span>
<span id="restclient-va-webclient"></span>

| Client | Kiểu | Trạng thái trong Spring Framework 7.1 |
|---|---|---|
| `RestClient` | Đồng bộ, API fluent | Khuyến nghị cho Spring MVC |
| `WebClient` | Reactive | Cho WebFlux hoặc khi cần gọi song song kiểu reactive |
| HTTP interface (`@HttpExchange`) | Khai báo interface, Spring sinh cài đặt | Dùng trên `RestClient` hoặc `WebClient` |
| `RestTemplate` | Đồng bộ, API cũ | Deprecated, sẽ bị gỡ (xem [HTTP client](../java/core/networking_http.md)) |

Ba quy tắc khi gọi dịch vụ khác: **luôn đặt timeout** (kết nối và đọc), vì thiếu timeout thì một dịch vụ chậm giữ worker thread của bạn mãi mãi (mục 2); **dùng chung một client** cho mỗi dịch vụ đích để tái sử dụng kết nối; và **chỉ thử lại thao tác idempotent**, có giới hạn số lần và có backoff. Số đo cho các quy tắc này (timeout mặc định của JDK HttpClient, chi phí tạo client mới) nằm ở bài [HTTP client](../java/core/networking_http.md); circuit breaker và retry nằm ở [Enterprise patterns](../java/patterns/patterns_enterprise.md).

## 9. Những việc còn lại của một API production

<span id="how-api-versioning"></span>
<span id="how-openapi-va-api-documentation"></span>
<span id="how-rate-limiting"></span>
<span id="rate-limit-va-proxy"></span>
<span id="how-http-compression-http2-va-transport"></span>

- **Version API.** Spring Framework 7 có hỗ trợ version sẵn: cấu hình một chiến lược (header, query, path hay media type) rồi khai báo `version` trên mapping. Khi đã bật mà request không có version, framework trả 400, trừ khi bạn đặt version mặc định. Trước bản 7, nhóm thường tự làm bằng prefix `/v1/`. Dù cách nào, quy tắc vẫn là: chỉ tăng version khi phá hợp đồng (bỏ field, đổi nghĩa); thêm field mới thì không cần.
- **Tài liệu API.** OpenAPI sinh từ code (thư viện springdoc) giữ tài liệu khớp code. Đưa file OpenAPI vào CI để phát hiện thay đổi phá hợp đồng. Thư viện này không thuộc Spring; kiểm tra phiên bản tương thích Boot 4 trước khi dùng.
- **Giới hạn tốc độ (rate limit).** Spring không có sẵn. Đặt ở gateway hoặc reverse proxy nếu có; trong ứng dụng thì dùng thư viện token bucket, lưu trạng thái ở Redis nếu chạy nhiều instance. Trả 429 kèm `Retry-After`. Sau proxy, IP client nằm trong `X-Forwarded-For`; chỉ tin header này khi proxy là của bạn (thuộc tính `server.request.header.forwarded.strategy` trong Boot 4.2; tên cũ là `server.forward-headers-strategy`).
- **Nén và HTTP/2.** `server.compression.enabled` mặc định `false`; bật thì chỉ nén response từ 2 KB trở lên với các kiểu text, JSON, XML. `server.http2.enabled` mặc định `false`. Nếu có reverse proxy đã làm hai việc này thì không cần bật ở ứng dụng.

## 10. JWT, CORS, CSRF: chuyển sang bài Spring Security

<span id="how-jwt-va-oauth-20-resource-server"></span>
<span id="jwt-va-opaque-token"></span>
<span id="how-cors-ung-voi-spring-security"></span>
<span id="security"></span>

Xác thực bằng JWT, OAuth 2.0 resource server, CORS và CSRF đều chạy trong filter chain của Spring Security (chặng 3 ở mục 1). Chúng được giải thích cùng số đo ở bài [Spring Security](spring_security.md): vì sao thiếu CSRF token lại ra 401 chứ không phải 403, quy tắc nào thắng khi khai báo chồng nhau, và JWT khác opaque token ở chỗ thu hồi.

## 11. Vì sao thiết kế như vậy

<span id="when-chon-cong-cu-nao"></span>
<span id="compare-cac-lua-chon-de-nham"></span>
<span id="trade-offs"></span>

| Thiết kế | Vì sao | Cái giá |
|---|---|---|
| Một worker thread cho mỗi request | Code tuần tự dễ viết, dễ debug, transaction và security gắn theo thread | Số request đồng thời bị chặn bởi số thread (mục 2) |
| Virtual thread bỏ qua `threads.max` | Virtual thread rẻ, giới hạn số lượng không còn ý nghĩa | Mất "van" tự nhiên; phải giới hạn ở chỗ khác |
| Body lỗi mặc định không có message | Message exception hay chứa SQL, tên bảng, dữ liệu | Client không biết sai gì nếu bạn không tự viết error contract |
| ProblemDetail phải bật tay | Giữ tương thích với client đang đọc body cũ | Hai định dạng lỗi cùng tồn tại nếu bật nửa vời |
| Validation có sẵn của MVC thay cho `@Validated` | Trả 400 đúng nghĩa, không cần proxy | Code cũ có `@Validated` trên controller trả 500 |
| Filter ngoài Spring MVC, interceptor trong | Filter bọc cả security và 404; interceptor biết handler | Mỗi tầng thấy một phần sự thật về lỗi (mục 6) |

## 12. Bảng chẩn đoán

<span id="production-checklist-trien-khai"></span>
<span id="api-contract"></span>
<span id="resilience-va-outbound-http"></span>
<span id="observability-va-test"></span>

| Triệu chứng | Nghi phạm | Kiểm tra |
|---|---|---|
| Mọi endpoint chậm cùng lúc, CPU thấp | Hết worker thread vì một endpoint chờ I/O lâu | Thread dump: nhiều thread `http-nio-*` cùng chờ một chỗ; metric `tomcat.threads.busy` (cần bật `server.tomcat.mbeanregistry.enabled`, mặc định `false`) |
| Bật virtual thread xong lại timeout kết nối DB | Pool HikariCP 10 kết nối bị hàng nghìn request tranh | Metric `hikaricp.connections.pending`; lỗi `SQLTransientConnectionException` |
| Client nhận 500 khi tham số sai | `@Validated` trên class controller | Tìm `@Validated` ở controller; exception trong log là `ConstraintViolationException` |
| Client nhận body lỗi không có chi tiết | Mặc định `spring.web.error.include-*` = `never` | Viết `@RestControllerAdvice` với ProblemDetail (mục 4) |
| Bật ProblemDetail nhưng lỗi 500 vẫn định dạng cũ | ProblemDetail chỉ lo exception chuẩn của MVC | Thêm handler cho exception của ứng dụng |
| Đếm lỗi trong filter thấy ít hơn thực tế | Exception đã được advice xử lý, filter không thấy | Đếm theo mã trạng thái |
| `404` cho URL chắc chắn có controller | Controller không được quét, hoặc sai HTTP method (405) | Log mapping khi khởi động ở mức `DEBUG` cho `org.springframework.web` |
| Request treo khi gọi dịch vụ khác | Thiếu read timeout | Cấu hình client; thread dump thấy chờ `SocketInputStream.read` |

Checklist trước khi lên production: error contract thống nhất và có test; không trả entity; mọi client HTTP có timeout; `threads.max` và pool kết nối được tính theo cùng một tải; có metric `http.server.requests` theo URI mẫu (không theo URI thật, để tránh bùng số chuỗi metric); có test cho mã lỗi của từng endpoint.

## 13. Tự kiểm tra kiểu Feynman

1. Giải thích bằng lời thường vì sao một endpoint chậm có thể làm chậm cả endpoint nhanh trong cùng ứng dụng Spring MVC.
2. Ứng dụng có `threads.max=200`, mỗi request mất trung bình 50 ms. Thông lượng tối đa khoảng bao nhiêu? Nếu database chậm làm mỗi request mất 2 giây thì sao?
3. Vì sao Spring Boot không đưa message của exception vào body lỗi theo mặc định?
4. Bật `spring.mvc.problemdetails.enabled=true` rồi thì mọi lỗi đã theo RFC 9457 chưa? Lab B9 cho thấy gì?
5. Một interceptor ghi log "lỗi" khi `afterCompletion` nhận exception khác `null`. Nó bỏ sót những lỗi nào?
6. **Dự đoán (chưa chạy trong lab):** lab B9 với `threads.max=4` nhưng gửi 16 request tới endpoint ngủ 300 ms bằng virtual thread **trong controller** (controller tự tạo virtual thread rồi chờ nó). Thời gian tổng thay đổi thế nào so với 1208 ms?
7. **Phát biểu sai:** "Thêm `@Validated` lên class controller để chắc chắn `@Min` trên `@RequestParam` được kiểm." Sửa lại cho đúng với Spring Framework 7.1.
8. **Đổi một dữ kiện (chưa chạy trong lab):** trong lab B9, controller `/conflict` ném exception có `@ResponseStatus(HttpStatus.CONFLICT)` thay vì có `@ExceptionHandler`. Interceptor `afterCompletion` nhận `ex` là gì?

**Sai câu nào thì đọc lại:** câu 1, 2, 6 → mục 2; câu 3, 4 → mục 4; câu 5, 8 → mục 6; câu 7 → mục 5.

??? note "Đáp án"
    1. Mỗi request đang xử lý giữ một worker thread, kể cả lúc chỉ chờ. Endpoint chậm giữ thread lâu, nên khi nhiều request chậm tới cùng lúc, pool hết thread và request của endpoint nhanh cũng phải xếp hàng. Lab B9: 4 thread, 16 request 300 ms mất 1208 ms, tức 4 đợt. (Đã đo cơ chế xếp hàng.)
    2. Khoảng 200 / 0,05 = 4.000 request mỗi giây (giới hạn bởi thread; CPU có thể hết trước). Với 2 giây: 200 / 2 = 100 request mỗi giây. (Tính theo định luật Little; lab đo cùng quy luật ở quy mô nhỏ.)
    3. Message exception thường chứa thông tin nội bộ: câu SQL, tên bảng, đường dẫn file, có khi cả dữ liệu người dùng. `spring.web.error.include-message` mặc định `never`. Lab B9: message giả lập chứa mật khẩu không xuất hiện trong body ở cả hai chế độ. (Đã đo.)
    4. Chưa. ProblemDetail chỉ áp cho exception chuẩn của Spring MVC (thiếu tham số, sai kiểu, body sai, 404). Lab B9: `IllegalStateException` của ứng dụng vẫn trả JSON Boot với `error,path,status,timestamp`; controller có `@Validated` vẫn trả 500 dạng cũ. (Đã đo.)
    5. Mọi lỗi đã được `@ExceptionHandler` xử lý: khi đó `afterCompletion` nhận `ex=null`. Lab B9, ca `/conflict`: 409 nhưng `ex=null`. Nó chỉ thấy exception không ai xử lý. (Đã đo.)
    6. Suy luận, chưa đo: gần như không đổi, vẫn khoảng 1,2 giây. Worker thread của Tomcat vẫn bị giữ trong lúc controller chờ virtual thread con, nên vẫn chỉ 4 request chạy cùng lúc. Cái cần là Tomcat chạy request trên virtual thread (`spring.threads.virtual.enabled`), không phải controller tự tạo. (Suy luận.)
    7. Từ Spring Framework 6.1, constraint đặt thẳng lên tham số được Spring MVC tự kiểm và trả 400 (`HandlerMethodValidationException`). Thêm `@Validated` ở class làm validation chạy qua proxy AOP và ném `ConstraintViolationException`, thành 500. Lab B9: `/qty?n=0` → 400, `/vqty?n=0` (class có `@Validated`) → 500. Câu đúng cho Spring 5.x/6.0. (Đã đo trên 7.1.1.)
    8. Suy luận, chưa đo: `@ResponseStatus` cũng được một `HandlerExceptionResolver` (`ResponseStatusExceptionResolver`) xử lý, nên `afterCompletion` nhận `ex=null` giống ca có `@ExceptionHandler`, và filter thấy mã 409. Khác biệt: resolver này gọi `sendError`, nên body do đường `/error` của Boot dựng. (Suy luận từ thứ tự resolver.)

**Sau khi đối chiếu:** nếu sai câu 6 hoặc 8, hãy vẽ lại bảng chặng ở mục 1 và đánh dấu: thread nào bị giữ ở chặng nào, và exception dừng lại ở chặng nào.

## 14. Thử trên máy

Lab B9 nằm trong project `labs/webapp`, chạy bằng runner chung:

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B9
```

Kết quả chính (r5): 16 request 300 ms mất 361 ms với mặc định, 1208 ms với 4 thread, 304 ms khi bật virtual thread dù vẫn đặt 4 thread; body lỗi mặc định chỉ có `error,path,status,timestamp`; `@Validated` trên class đổi 400 thành 500. Thử thêm: đổi `threads.max` thành 8 và dự đoán thời gian trước khi chạy (nên ra khoảng 600 ms).

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7:** `javax.servlet`, `javax.validation`; chưa có `ProblemDetail`. `@Validated` trên controller là cách duy nhất để kiểm `@RequestParam`.
    - **Boot 3.0 (Spring 6.0):** chuyển sang `jakarta.*`; thêm `ProblemDetail` và `spring.mvc.problemdetails.enabled`. Spring Security 6 bắt đầu phân quyền cả dispatch `ERROR`.
    - **Boot 3.2 (Spring 6.1):** method validation có sẵn trong Spring MVC (mục 5); virtual thread qua `spring.threads.virtual.enabled`; thêm `RestClient`.
    - **Boot 4 (Spring 7):** starter đổi tên `spring-boot-starter-web` → `spring-boot-starter-webmvc`; nhóm `server.error.*` đổi thành `spring.web.error.*`, `server.forward-headers-strategy` thành `server.request.header.forwarded.strategy` (tên ở 4.2); Jackson 3; hỗ trợ version API sẵn có; `RestTemplate` bị deprecated ở 7.1.

## Học tiếp

<span id="ghi-chu-chu-e-tiep-theo"></span>

- [Spring Security](spring_security.md): filter chain, quy tắc phân quyền, CSRF, JWT.
- [Spring Boot Data](springboot_data.md): pool kết nối, transaction, open-in-view.
- [HTTP client](../java/core/networking_http.md): timeout và tái sử dụng kết nối khi gọi dịch vụ khác.
