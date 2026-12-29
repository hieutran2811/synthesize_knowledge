---
title: "Spring Security – Authentication & Authorization"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Security 7.2.1 (Spring Boot 4.2.1, Spring Framework 7.1.1), Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 11
---
# Spring Security – Authentication & Authorization

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Boot Web](springboot_web.md), [Spring AOP](spring_aop.md) · Học tiếp: [Spring Boot Data](springboot_data.md), [Spring Boot Testing](springboot_testing.md)

**Bài này dành cho ai:** người cấu hình đăng nhập, phân quyền hoặc JWT cho một ứng dụng Spring Boot. Người mới đọc mục 1–5 theo thứ tự. Người đã đi làm đọc mục 5 (quy tắc nào thắng), mục 6 (vì sao thiếu CSRF token lại ra 401) và mục 7–8 (method security, context ở thread khác).

**Học xong bạn làm được:**

1. Vẽ filter chain mặc định và chỉ ra filter nào trả 401, filter nào trả 403.
2. Viết quy tắc phân quyền đúng thứ tự, và đọc được vì sao một quy tắc "không ăn".
3. Chọn đúng giữa session, JWT và opaque token, và biết khi nào được tắt CSRF.

**Nguồn:** [Spring Security 7.2 – Architecture](https://docs.spring.io/spring-security/reference/7.2/servlet/architecture.html), [Authentication architecture](https://docs.spring.io/spring-security/reference/7.2/servlet/authentication/architecture.html), [Authorize HTTP requests](https://docs.spring.io/spring-security/reference/7.2/servlet/authorization/authorize-http-requests.html), [Method security](https://docs.spring.io/spring-security/reference/7.2/servlet/authorization/method-security.html), [CSRF](https://docs.spring.io/spring-security/reference/7.2/features/exploits/csrf.html), [Password storage](https://docs.spring.io/spring-security/reference/7.2/features/authentication/password-storage.html), [Concurrency support](https://docs.spring.io/spring-security/reference/7.2/servlet/integrations/concurrency.html), [CORS](https://docs.spring.io/spring-security/reference/7.2/servlet/integrations/cors.html), [OAuth 2.0 resource server – JWT](https://docs.spring.io/spring-security/reference/7.2/servlet/oauth2/resource-server/jwt.html), [Spring Boot 4.2 – Spring Security](https://docs.spring.io/spring-boot/4.2/reference/web/spring-security.html), [CVE-2025-22228](https://spring.io/security/cve-2025-22228). Số đo: lab B10 trong [run_lab.py](labs/run_lab.py) (project `labs/webapp`), lần chạy `t12-lab-2026-12-28-r5`.

---

## 1. Bảo mật trả lời hai câu hỏi

- **Xác thực (authentication):** bạn là ai? Kết quả là một object `Authentication` chứa danh tính (principal) và các quyền (authority).
- **Phân quyền (authorization):** bạn có được làm việc này không? Câu hỏi này chỉ có nghĩa sau khi đã biết bạn là ai, kể cả khi câu trả lời là "người lạ" (anonymous).

Hai câu hỏi cho ra hai mã lỗi khác nhau, và client phản ứng khác nhau với mỗi mã:

| Mã | Nghĩa | Client nên làm |
|---|---|---|
| 401 Unauthorized | Chưa xác thực, hoặc xác thực sai | Đăng nhập lại, lấy token mới |
| 403 Forbidden | Đã biết bạn là ai, nhưng bạn không có quyền | Không thử lại; báo người dùng thiếu quyền |

Tên "Unauthorized" của 401 là tên lịch sử dễ gây nhầm; nghĩa thật của nó là "unauthenticated".

## 2. Kiến trúc: một chuỗi filter đứng trước Spring MVC

Spring Security không nằm trong controller. Nó là một **servlet filter** đứng trước `DispatcherServlet` (chặng 3 trong [bài Web](springboot_web.md)), nên chặn được cả URL không có controller nào.

```
Tomcat → DelegatingFilterProxy → FilterChainProxy → SecurityFilterChain (nhiều filter) → DispatcherServlet
```

- `DelegatingFilterProxy` là filter servlet chuẩn, chỉ chuyển việc sang một bean Spring.
- `FilterChainProxy` giữ một hoặc nhiều `SecurityFilterChain`. Mỗi chain có một `RequestMatcher`; với mỗi request, **chỉ chain đầu tiên khớp được dùng**. Nhờ vậy `/api/**` có thể dùng JWT không trạng thái, còn `/admin/**` dùng form login có session.
- Mỗi `SecurityFilterChain` là một danh sách filter theo thứ tự cố định.

Lab B10 in ra chain mà Spring Boot tạo khi bạn chưa cấu hình gì. Có **16 filter**, theo thứ tự này:

| # | Filter | Việc chính |
|---|---|---|
| 1–2 | `DisableEncodeUrlFilter`, `WebAsyncManagerIntegrationFilter` | Không đưa session id vào URL; truyền context sang request async |
| 3 | `SecurityContextHolderFilter` | Nạp `SecurityContext` (từ session nếu có) vào thread hiện tại |
| 4 | `HeaderWriterFilter` | Thêm header bảo mật vào response |
| 5 | **`CsrfFilter`** | Từ chối request thay đổi dữ liệu không có CSRF token |
| 6 | `LogoutFilter` | Xử lý `/logout` |
| 7 | `UsernamePasswordAuthenticationFilter` | Xử lý form login (`POST /login`) |
| 8–10 | `DefaultResourcesFilter`, `DefaultLoginPageGeneratingFilter`, `DefaultLogoutPageGeneratingFilter` | Trang login và logout mặc định |
| 11 | **`BasicAuthenticationFilter`** | Đọc header `Authorization: Basic ...` |
| 12–13 | `RequestCacheAwareFilter`, `SecurityContextHolderAwareRequestFilter` | Nhớ URL trước khi login; `request.isUserInRole` |
| 14 | `AnonymousAuthenticationFilter` | Chưa ai xác thực thì gắn danh tính "anonymous" |
| 15 | **`ExceptionTranslationFilter`** | Bắt lỗi phân quyền, quyết định trả 401 (chưa xác thực) hay 403 (thiếu quyền) |
| 16 | **`AuthorizationFilter`** | Áp quy tắc `authorizeHttpRequests` |

Hai điều đáng nhớ từ thứ tự này. `CsrfFilter` (5) chạy **trước** mọi filter xác thực (7, 11), nên lúc nó từ chối thì request chưa có danh tính; mục 6 cho thấy hệ quả. Và quyết định 401 hay 403 nằm ở `ExceptionTranslationFilter`: chưa xác thực (kể cả anonymous) thì gọi `AuthenticationEntryPoint` (401, hoặc chuyển tới trang login), đã xác thực mà thiếu quyền thì gọi `AccessDeniedHandler` (403).

Kết quả xác thực được giữ trong `SecurityContextHolder`, mặc định là một `ThreadLocal` (lab B10 in ra `ThreadLocalSecurityContextHolderStrategy`). Mọi code chạy trên cùng thread đọc được danh tính mà không cần truyền tham số. Mục 8 cho thấy cái giá của cách này.

## 3. Spring Boot cấu hình sẵn những gì

Thêm `spring-boot-starter-security` mà không viết gì thêm, lab B10 đo được:

| Hành vi mặc định | Số đo (B10, r5) |
|---|---|
| Một người dùng tên `user`, mật khẩu ngẫu nhiên | `password_generated=true`, mật khẩu dài 36 ký tự (UUID), in ở mức WARN khi khởi động |
| Mọi URL đều cần xác thực | `GET /hello` không đăng nhập → 401 |
| Có HTTP Basic | Response 401 kèm `WWW-Authenticate: Basic realm="Realm"`; gửi đúng mật khẩu → 200 |
| Có form login và trang login sinh sẵn | Filter 7–10 trong bảng mục 2 |
| CSRF bật | `POST /hello` có Basic đúng mật khẩu nhưng không có CSRF token → **401** |

Khi bạn khai báo bean `SecurityFilterChain` của riêng mình, chain mặc định biến mất. Khi khai báo `UserDetailsService` (hoặc cấu hình OAuth2), người dùng `user` sinh sẵn biến mất. Mật khẩu sinh sẵn chỉ để thử trên máy; nó đổi mỗi lần khởi động và nằm trong log.

## 4. Xác thực: ai kiểm mật khẩu, mật khẩu lưu thế nào

Filter xác thực (Basic, form, bearer token) không tự kiểm mật khẩu. Nó tạo một `Authentication` "chưa xác thực" rồi đưa cho `AuthenticationManager`. Cài đặt mặc định là `ProviderManager`, giữ một danh sách `AuthenticationProvider` và hỏi lần lượt. Với tên và mật khẩu, provider là `DaoAuthenticationProvider`: lấy người dùng từ `UserDetailsService`, rồi so mật khẩu bằng `PasswordEncoder`.

**Không bao giờ lưu mật khẩu dạng có thể giải ngược.** `PasswordEncoder` mặc định là `DelegatingPasswordEncoder`, lưu thuật toán ngay trong chuỗi hash để có thể đổi thuật toán sau này mà người dùng cũ vẫn đăng nhập được. Lab B10 đo:

| Hành vi | Số đo (B10, r5) |
|---|---|
| Hash mới có tiền tố | `{bcrypt}$2a$10$...`: thuật toán BCrypt, cost 10 |
| Thời gian băm một mật khẩu | 46 ms (4 CPU giới hạn trong container) |
| Băm cùng mật khẩu hai lần | Ra hai chuỗi khác nhau (salt ngẫu nhiên), `matches` vẫn đúng |
| Hash lưu không có tiền tố `{...}` | `matches` ném `IllegalArgumentException` |
| `{noop}pw` | Khớp với `pw`: mật khẩu dạng thô, chỉ dùng thử |
| Mật khẩu dài 73 byte | `encode` ném `IllegalArgumentException: password cannot be more than 72 bytes` |

46 ms là cố ý: kẻ trộm được bảng hash cũng phải tốn 46 ms cho mỗi lần đoán. Hệ quả cho bạn: **mỗi request có Basic auth tốn 46 ms CPU chỉ để kiểm mật khẩu**. Basic auth cho API gọi liên tục là lựa chọn đắt; dùng token (mục 9) để chỉ kiểm mật khẩu một lần lúc đăng nhập.

Giới hạn 72 byte là của thuật toán BCrypt. Từ bản vá CVE-2025-22228 (Spring Security 6.4.4 và 6.3.8, mã nguồn `BCrypt.java`), Spring Security từ chối thay vì cắt bớt; 7.2 giữ hành vi đó. Các bản trước bản vá có lỗi: `matches` trả `true` cho mật khẩu dài hơn 72 ký tự miễn là 72 ký tự đầu giống nhau (ảnh hưởng 6.4.0–6.4.3, 6.3.0–6.3.7 và các dòng cũ hơn, theo thông báo của Spring). Tiếng Việt có dấu tốn 2–3 byte mỗi ký tự trong UTF-8, nên 72 byte có thể chỉ là khoảng 30 ký tự.

## 5. Phân quyền theo URL: quy tắc đầu tiên khớp sẽ thắng

`authorizeHttpRequests` là một danh sách quy tắc, được xét **từ trên xuống, dừng ở quy tắc đầu tiên khớp**. Lab B10 thử hai thứ tự cho cùng hai quy tắc:

```java
// BroadFirst: quy tắc rộng đứng trước
.requestMatchers("/admin/**").hasRole("ADMIN")
.requestMatchers("/admin/public").permitAll()      // không bao giờ tới được
.anyRequest().authenticated()

// SpecificFirst: quy tắc hẹp đứng trước
.requestMatchers("/admin/public").permitAll()
.requestMatchers("/admin/**").hasRole("ADMIN")
.anyRequest().authenticated()
```

| Request | BroadFirst | SpecificFirst |
|---|---|---|
| `GET /admin/public`, không đăng nhập | **401** | 200 |
| `GET /admin/public`, người dùng thường | **403** | 200 |
| `GET /admin`, không đăng nhập | 401 | 401 |
| `GET /admin`, `alice` (`roles("ADMIN")`) | 200 | 200 |
| `GET /admin`, `bob` (`authorities("ADMIN")`) | **403** | **403** |

Spring Security không báo lỗi gì cho thứ tự BroadFirst; quy tắc thứ hai chỉ đơn giản là không bao giờ được xét. Ngoại lệ duy nhất được chặn: viết `requestMatchers` **sau** `anyRequest()` làm ứng dụng không khởi động, với lỗi `Can't configure requestMatchers after anyRequest` (đã đo).

Dòng cuối của bảng là bẫy thứ hai. `hasRole("ADMIN")` thực chất kiểm authority `ROLE_ADMIN`. `roles("ADMIN")` tự thêm tiền tố `ROLE_`, còn `authorities("ADMIN")` thì không, nên `bob` có authority `ADMIN` mà vẫn bị 403. Khi quyền lấy từ database hay từ claim của JWT, hãy thống nhất: hoặc lưu có tiền tố và dùng `hasRole`, hoặc lưu không tiền tố và dùng `hasAuthority`.

!!! warning "Dễ nhầm"
    "Quy tắc cụ thể hơn sẽ thắng" là sai. Spring Security không so độ cụ thể của mẫu URL; nó chỉ đi từ trên xuống. Luôn viết quy tắc hẹp trước, rộng sau, và kết thúc bằng `anyRequest()`. Viết test cho từng quy tắc quan trọng (bài [Testing](springboot_testing.md)).

## 6. CSRF, và vì sao thiếu token lại ra 401

**CSRF (cross-site request forgery):** trang độc hại khiến trình duyệt của nạn nhân gửi request tới trang của bạn. Trình duyệt tự gửi kèm cookie phiên, nên request trông như của chính nạn nhân. Phòng thủ: yêu cầu một token mà trang độc hại không đọc được, gửi kèm mọi request thay đổi dữ liệu (`POST`, `PUT`, `PATCH`, `DELETE`).

Khi nào cần: tài liệu Spring Security khuyên **bật CSRF cho mọi request mà trình duyệt của người dùng có thể gửi**. Dịch vụ chỉ phục vụ client không phải trình duyệt, xác thực bằng header (`Authorization: Bearer ...`) chứ không bằng cookie, thì có thể tắt. Nếu API dùng cookie để xác thực thì vẫn cần CSRF, dù client là JavaScript.

Lab B10 cho thấy một hành vi gây hiểu nhầm:

| Cấu hình | `POST /hello`, Basic đúng mật khẩu, không có CSRF token |
|---|---|
| Mặc định của Boot | **401** |
| Chain tự viết, có `httpBasic`, CSRF bật | **401** |
| Như trên, thêm `.requestMatchers("/error").permitAll()` | **403** |

Lỗi CSRF đúng ra là 403. Nó thành 401 vì hai cơ chế cộng lại:

1. `CsrfFilter` chạy trước `BasicAuthenticationFilter` (mục 2), nên khi nó từ chối, request **chưa** được xác thực. Nó gọi `AccessDeniedHandler`, handler này gọi `sendError(403)`.
2. `sendError` khiến Tomcat chuyển request nội bộ sang `/error` (dispatch kiểu `ERROR`). Từ Spring Security 6, `AuthorizationFilter` **phân quyền cả các dispatch nội bộ**. Request lúc này vẫn là anonymous, mà `/error` cần xác thực, nên kết quả là 401.

Khi `/error` được mở, dispatch thứ hai đi qua và client nhận đúng 403. Thứ tự filter và ba mã trạng thái là số đo; chuỗi sự kiện ở giữa là suy luận từ thứ tự đó và từ mục "All dispatches are authorized" trong tài liệu Spring Security. Cách sửa tài liệu gợi ý: `.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()` hoặc mở `/error`. Lỗi `/admin` của `bob` vẫn ra đúng 403 vì `bob` đã được xác thực ở dispatch đầu, và context đó được giữ sang dispatch `ERROR`.

Hệ quả thực tế: client nhận 401 sẽ tưởng sai mật khẩu và đi lấy token mới, trong khi nguyên nhân là thiếu CSRF token.

## 7. Phân quyền theo method: `@PreAuthorize`

Ngoài quy tắc URL, bạn có thể đặt quyền ngay trên method service: `@PreAuthorize("hasRole('ADMIN')")`. Cơ chế là proxy AOP (bài [Spring AOP](spring_aop.md)), nên nó có đủ các giới hạn của proxy. Lab B10 gọi một method `@PreAuthorize("hasRole('ADMIN')")` với người dùng chỉ có `ROLE_USER`:

| Cấu hình | Gọi trực tiếp | Gọi qua `this` từ method khác cùng class | Không có `Authentication` |
|---|---|---|---|
| Không có `@EnableMethodSecurity` | **Chạy bình thường** | Chạy | Chạy |
| Có `@EnableMethodSecurity` | `AuthorizationDeniedException` | **Chạy bình thường** | `AuthenticationCredentialsNotFoundException` |

Hai bẫy, đều đã đo. Thiếu `@EnableMethodSecurity` thì annotation bị bỏ qua hoàn toàn, không cảnh báo (bean không được bọc proxy, lab in `proxy=plain`). Và gọi qua `this` thì đi vòng qua proxy, nên kiểm tra quyền không chạy. Vì vậy đừng dựa vào `@PreAuthorize` làm lớp bảo vệ duy nhất; quy tắc URL vẫn là hàng rào đầu tiên.

## 8. `SecurityContext` không tự đi sang thread khác

Vì context nằm trong `ThreadLocal`, code chạy ở thread khác không thấy danh tính. Lab B10 đặt người dùng `alice` ở thread chính rồi đọc lại ở nơi khác:

| Nơi đọc | Kết quả |
|---|---|
| Thread chính | `alice` |
| `new Thread(...)` | `null` |
| Thread pool thường (`Executors.newFixedThreadPool`) | `null` |
| Cùng pool đó, bọc trong `DelegatingSecurityContextExecutor` | `alice` |

Hệ quả: một method `@Async` hay một tác vụ đưa vào executor thì không biết ai đang gọi, và `@PreAuthorize` trong đó coi như chưa đăng nhập. Cách sửa: bọc executor bằng `DelegatingSecurityContextExecutor` (hoặc phiên bản cho `ExecutorService`, `TaskExecutor`), hoặc truyền danh tính thành tham số tường minh. Có chiến lược `MODE_INHERITABLETHREADLOCAL` cho thread con, nhưng nó không áp cho thread pool, vì thread trong pool được tạo một lần rồi dùng lại cho nhiều người dùng.

## 9. Session, JWT hay opaque token

Sau khi đăng nhập, mỗi request tiếp theo phải chứng minh lại danh tính. Ba cách:

| Cách | Lưu trạng thái ở đâu | Thu hồi (đăng xuất, khóa tài khoản) | Phù hợp |
|---|---|---|---|
| Session + cookie | Server (bộ nhớ, Redis) | Tức thì: xóa session | Ứng dụng web phục vụ trình duyệt; cần CSRF |
| JWT (token tự chứa) | Trong token, có chữ ký | **Khó:** token còn hạn thì vẫn dùng được, trừ khi kiểm thêm danh sách thu hồi | API giữa các dịch vụ, nhiều instance, không muốn tra cứu mỗi request |
| Opaque token | Máy chủ cấp token | Tức thì: máy chủ đánh dấu token hết hiệu lực | Khi thu hồi tức thì quan trọng hơn chi phí tra cứu |

Với JWT, ứng dụng của bạn thường là **resource server**: chỉ kiểm chữ ký và hạn của token do một máy chủ xác thực (authorization server) cấp. Spring Boot cấu hình sẵn khi có starter `spring-boot-starter-security-oauth2-resource-server` (tên ở Boot 4) và thuộc tính `spring.security.oauth2.resourceserver.jwt.issuer-uri`: nó tải khóa công khai của máy chủ xác thực và kiểm mọi request có `Authorization: Bearer`. Đừng tự viết filter kiểm JWT; filter tự viết hay quên kiểm thuật toán, hạn hoặc `audience`. Theo mặc định, claim `scope` thành authority có tiền tố `SCOPE_`, nên lại gặp bẫy tiền tố ở mục 5. Lab chưa đo phần JWT; nội dung mục này theo tài liệu Spring Security.

Đặt hạn JWT ngắn (vài phút) kèm refresh token là cách cân bằng phổ biến: token bị lộ chỉ dùng được trong thời gian ngắn, còn refresh token thì lưu và thu hồi được ở server.

## 10. CORS và header bảo mật

**CORS** quyết định trang ở domain khác có được gọi API của bạn bằng JavaScript không. Trình duyệt gửi request "preflight" (`OPTIONS`) trước, **không kèm cookie hay header xác thực**. Nếu Spring Security chặn request đó vì chưa xác thực, CORS hỏng. Vì vậy cấu hình CORS trong Spring Security (`http.cors(...)` cùng một bean `CorsConfigurationSource`) để nó xử lý preflight trước khi xác thực, như tài liệu Spring Security yêu cầu. Liệt kê domain cụ thể; `allowedOrigins("*")` không dùng được cùng `allowCredentials(true)`.

`HeaderWriterFilter` thêm các header bảo mật mặc định như chống đoán kiểu nội dung, chống nhúng trang vào frame, không cache response có dữ liệu, và HSTS khi chạy HTTPS. Lab chưa kiểm danh sách header; xem mục Headers trong tài liệu Spring Security trước khi đổi.

## 11. Vì sao thiết kế như vậy

| Thiết kế | Vì sao | Cái giá |
|---|---|---|
| Bảo mật là filter, không nằm trong MVC | Chặn được mọi URL, kể cả không có controller, file tĩnh, `/error` | Lỗi xảy ra trước khi `@ControllerAdvice` thấy request |
| Mặc định chặn mọi thứ | An toàn khi quên cấu hình | Lần đầu thêm starter, mọi endpoint ra 401 |
| Quy tắc đầu tiên khớp thắng | Đơn giản, dự đoán được | Sai thứ tự là quy tắc im lặng không chạy |
| Phân quyền cả dispatch `ERROR`, `FORWARD` | Không để lọt dữ liệu qua đường chuyển tiếp nội bộ | Lỗi CSRF hiện thành 401 (mục 6) |
| `SecurityContext` trong `ThreadLocal` | Không phải truyền danh tính qua mọi tầng | Mất danh tính ở thread khác (mục 8) |
| BCrypt chậm có chủ đích | Đoán mật khẩu từ bảng hash bị lộ rất tốn kém | 46 ms CPU mỗi lần kiểm (mục 4) |

## 12. Bảng chẩn đoán

| Triệu chứng | Nghi phạm | Kiểm tra |
|---|---|---|
| Mọi endpoint ra 401 sau khi thêm starter | Cấu hình mặc định của Boot | Khai báo `SecurityFilterChain` của bạn |
| `permitAll` cho một URL nhưng vẫn 401/403 | Có quy tắc rộng hơn đứng trước | Đọc thứ tự `requestMatchers` từ trên xuống |
| `POST` ra 401 dù mật khẩu đúng | Thiếu CSRF token, và `/error` chưa được mở | Mở `/error` để thấy 403 thật; thêm token hoặc tắt CSRF nếu là API không dùng cookie |
| Người dùng có quyền `ADMIN` vẫn 403 với `hasRole("ADMIN")` | Thiếu tiền tố `ROLE_` | Log `authentication.getAuthorities()`; dùng `hasAuthority` hoặc thêm tiền tố |
| `@PreAuthorize` không chặn gì | Thiếu `@EnableMethodSecurity`, hoặc gọi qua `this` | Kiểm tra bean có phải proxy (`AopUtils.isAopProxy`) |
| Trong `@Async` không biết người dùng là ai | `SecurityContext` không sang thread khác | Bọc executor bằng `DelegatingSecurityContextExecutor` |
| Preflight `OPTIONS` ra 401 | CORS không cấu hình trong Spring Security | `http.cors(...)` |
| Đăng nhập chậm, CPU cao khi nhiều request Basic | BCrypt chạy mỗi request | Chuyển sang session hoặc token |

## 13. Tự kiểm tra kiểu Feynman

1. Giải thích bằng lời thường sự khác nhau giữa 401 và 403, và client nên phản ứng thế nào với mỗi mã.
2. Vì sao `CsrfFilter` đứng trước các filter xác thực lại khiến lỗi CSRF hiện thành 401?
3. Bạn viết `.requestMatchers("/api/**").authenticated()` rồi `.requestMatchers("/api/health").permitAll()`. `/api/health` không đăng nhập ra gì? Sửa thế nào?
4. Một method `@PreAuthorize` gọi từ controller thì bị chặn, nhưng gọi từ một method khác cùng service thì không. Vì sao?
5. Tại sao BCrypt cố tình chậm, và điều đó ảnh hưởng thế nào nếu API dùng HTTP Basic cho mọi request?
6. **Dự đoán (chưa chạy trong lab):** trong lab B10, thêm `.csrf(c -> c.disable())` vào chain SpecificFirst. `POST /hello` của `carol` với Basic đúng mật khẩu ra mã gì?
7. **Phát biểu sai:** "JWT an toàn hơn session vì không lưu gì ở server." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** trong lab B10, thread pool được thay bằng một executor tạo virtual thread mỗi tác vụ (`Executors.newVirtualThreadPerTaskExecutor()`), không bọc gì. Tác vụ đọc `SecurityContext` thấy gì?

**Sai câu nào thì đọc lại:** câu 1, 2 → mục 1, 2, 6; câu 3 → mục 5; câu 4 → mục 7; câu 5 → mục 4; câu 6 → mục 6; câu 7 → mục 9; câu 8 → mục 8.

??? note "Đáp án"
    1. 401: hệ thống chưa biết bạn là ai, hoặc thông tin đăng nhập sai; client nên đăng nhập lại. 403: hệ thống biết bạn là ai nhưng bạn không có quyền; thử lại vô ích. Lab B10: không đăng nhập vào `/admin` ra 401, `carol` (chỉ `ROLE_USER`) ra 403. (Đã đo.)
    2. Lúc `CsrfFilter` từ chối, request chưa qua `BasicAuthenticationFilter` nên vẫn là anonymous. `sendError(403)` chuyển request sang `/error`, và dispatch đó lại bị phân quyền; anonymous vào `/error` cần xác thực thì ra 401. Lab B10: mở `/error` thì cùng request ra 403. (Ba mã đã đo; chuỗi sự kiện là suy luận từ thứ tự filter và tài liệu.)
    3. 401, vì `/api/**` khớp trước và đòi xác thực; quy tắc `permitAll` không bao giờ được xét. Đổi thứ tự: `/api/health` trước, `/api/**` sau. Lab B10 đo đúng mẫu này với `/admin/public`. (Đã đo mẫu tương tự.)
    4. `@PreAuthorize` chạy trong proxy AOP. Controller giữ tham chiếu tới proxy nên lời gọi đi qua kiểm tra quyền. Method trong cùng service gọi qua `this`, tức object thật, nên không qua proxy. Lab B10: `user_direct=AuthorizationDeniedException`, `user_via_this=secret`. (Đã đo.)
    5. Để kẻ có bảng hash bị lộ phải tốn nhiều thời gian cho mỗi lần đoán. Lab B10: 46 ms mỗi lần với cost 10 trên 4 CPU. Với Basic cho mọi request, mỗi request tốn từng ấy CPU chỉ để kiểm mật khẩu, nên 100 request mỗi giây ăn gần 5 giây CPU mỗi giây. (Số 46 ms đã đo; phép nhân là suy luận.)
    6. Suy luận, chưa đo: 200. Không còn `CsrfFilter`, request đi tới `BasicAuthenticationFilter`, xác thực thành công, và `/hello` chỉ cần `authenticated()`. (Suy luận.)
    7. JWT chỉ chuyển trạng thái từ server sang token. Cái giá là khó thu hồi: token bị lộ vẫn dùng được tới khi hết hạn, trừ khi server kiểm thêm danh sách thu hồi (tức lại có trạng thái). Mỗi cách có điểm mạnh riêng: session thu hồi tức thì, JWT không cần tra cứu mỗi request. (Theo mục 9; không đo.)
    8. Suy luận, chưa đo: `null`. Virtual thread vẫn là thread, có `ThreadLocal` riêng, và executor không tự sao chép context của thread tạo ra nó. Cần bọc bằng `DelegatingSecurityContextExecutor` như với pool thường. (Suy luận từ ca thread thường đã đo.)

**Sau khi đối chiếu:** nếu sai câu 2 hoặc 6, hãy vẽ lại 16 filter ở mục 2 và đi theo request qua từng filter, ghi lại lúc nào request có danh tính.

## 14. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B10
```

Kết quả chính (r5): chain mặc định 16 filter với `CsrfFilter` đứng trước `BasicAuthenticationFilter`; BroadFirst trả 401 cho `/admin/public`, SpecificFirst trả 200; `bob` với `authorities("ADMIN")` bị 403; `@PreAuthorize` bị bỏ qua khi thiếu `@EnableMethodSecurity` và khi gọi qua `this`; `POST` thiếu CSRF ra 401, mở `/error` thì ra 403. Thử thêm: câu 6 ở mục 13.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7 (Security 5.7/5.8):** `WebSecurityConfigurerAdapter` đã deprecated, thay bằng bean `SecurityFilterChain`. Cách viết phổ biến là `authorizeRequests` với `antMatchers` và `@EnableGlobalMethodSecurity(prePostEnabled = true)`, nhưng `authorizeHttpRequests` (có từ Security 5.5) và `@EnableMethodSecurity` (từ 5.6) đã dùng được. Dispatch `ERROR` mặc định không bị phân quyền.
    - **Boot 3.0 (Security 6.0):** bỏ hẳn `WebSecurityConfigurerAdapter` và `antMatchers` (thay bằng `requestMatchers`); `authorizeRequests` và `@EnableGlobalMethodSecurity` vẫn còn nhưng bị đánh dấu deprecated, cách viết được khuyên là `authorizeHttpRequests` và `@EnableMethodSecurity` (với `prePostEnabled` bật sẵn); phân quyền mọi loại dispatch; lambda DSL là cách viết chính. Từ Security 6.3, method security từ chối bằng `AuthorizationDeniedException` (lớp con của `AccessDeniedException`).
    - **Spring Security 6.4.0–6.4.3, 6.3.0–6.3.7 và các dòng cũ hơn:** dính CVE-2025-22228 nếu dùng BCrypt; bản vá 6.4.4 và 6.3.8 (Boot 3.4.4 trở lên) bắt đầu từ chối mật khẩu trên 72 byte.
    - **Boot 4 (Security 7):** `authorizeRequests` bị gỡ từ Security 7.0 (`@EnableGlobalMethodSecurity` tới 7.2.1 vẫn còn, deprecated); starter OAuth2 đổi tên thành `spring-boot-starter-security-oauth2-*`; BCrypt vẫn từ chối mật khẩu trên 72 byte như từ bản vá 6.4.4 (lab B10 đo trên 7.2.1).

## Học tiếp

- [Spring Boot Data](springboot_data.md): transaction, pool kết nối, cache.
- [Spring Boot Testing](springboot_testing.md): test quy tắc phân quyền bằng MockMvc.
- [Spring AOP](spring_aop.md): vì sao `@PreAuthorize` có cùng giới hạn với `@Transactional`.
