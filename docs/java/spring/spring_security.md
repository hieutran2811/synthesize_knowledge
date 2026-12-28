---
title: "Spring Security – Authentication & Authorization"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-28
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring Security – Authentication & Authorization

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Đọc bài **[Spring Security](../../springboot/spring_security.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="muc-luc"></span>Mục lục | [Spring Security](../../springboot/spring_security.md#1-bao-mat-tra-loi-hai-cau-hoi) |
| <span id="1-architecture-security-filter-chain"></span>Kiến trúc: filter chain | [Spring Security](../../springboot/spring_security.md#2-kien-truc-mot-chuoi-filter-ung-truoc-spring-mvc) |
| <span id="11-how-spring-security-works"></span>16 filter mặc định (đo được) | [Spring Security](../../springboot/spring_security.md#2-kien-truc-mot-chuoi-filter-ung-truoc-spring-mvc) |
| <span id="12-securityfilterchain-configuration-spring-security-6"></span>Cấu hình SecurityFilterChain | [Spring Security](../../springboot/spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) |
| <span id="2-authentication-xac-thuc"></span>Xác thực | [Spring Security](../../springboot/spring_security.md#4-xac-thuc-ai-kiem-mat-khau-mat-khau-luu-the-nao) |
| <span id="21-userdetailsservice"></span>UserDetailsService và AuthenticationManager | [Spring Security](../../springboot/spring_security.md#4-xac-thuc-ai-kiem-mat-khau-mat-khau-luu-the-nao) |
| <span id="22-login-endpoint-form-json"></span>Mặc định của Spring Boot: form login, Basic | [Spring Security](../../springboot/spring_security.md#3-spring-boot-cau-hinh-san-nhung-gi) |
| <span id="3-jwt-authentication-stateless-api"></span>Session, JWT hay opaque token | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="31-jwt-token-service"></span>JWT và resource server | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="32-jwt-authentication-filter"></span>Không tự viết filter JWT | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="4-authorization-phan-quyen"></span>Phân quyền theo URL | [Spring Security](../../springboot/spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) |
| <span id="41-url-based-authorization"></span>Quy tắc đầu tiên khớp thắng (đo được) | [Spring Security](../../springboot/spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) |
| <span id="42-spel-expressions"></span>hasRole và hasAuthority | [Spring Security](../../springboot/spring_security.md#5-phan-quyen-theo-url-quy-tac-au-tien-khop-se-thang) |
| <span id="5-method-security"></span>Method security (đo được) | [Spring Security](../../springboot/spring_security.md#7-phan-quyen-theo-method-preauthorize) |
| <span id="51-getting-current-user"></span>SecurityContext và thread | [Spring Security](../../springboot/spring_security.md#8-securitycontext-khong-tu-i-sang-thread-khac) |
| <span id="6-oauth2-oidc"></span>OAuth 2.0 | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="61-resource-server-validate-jwt-from-auth-server"></span>Resource server kiểm JWT | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="62-oauth2-client-login-with-google-github"></span>OAuth 2.0 client | [Spring Security](../../springboot/spring_security.md#9-session-jwt-hay-opaque-token) |
| <span id="7-csrf-cors-security-headers"></span>CSRF, CORS, header | [Spring Security](../../springboot/spring_security.md#6-csrf-va-vi-sao-thieu-token-lai-ra-401) |
| <span id="71-csrf-configuration"></span>CSRF, và vì sao thiếu token ra 401 (đo được) | [Spring Security](../../springboot/spring_security.md#6-csrf-va-vi-sao-thieu-token-lai-ra-401) |
| <span id="72-cors-configuration"></span>CORS | [Spring Security](../../springboot/spring_security.md#10-cors-va-header-bao-mat) |
| <span id="73-security-headers"></span>Header bảo mật | [Spring Security](../../springboot/spring_security.md#10-cors-va-header-bao-mat) |
| <span id="8-password-encoding-crypto"></span>Lưu mật khẩu | [Spring Security](../../springboot/spring_security.md#4-xac-thuc-ai-kiem-mat-khau-mat-khau-luu-the-nao) |
| <span id="81-passwordencoder"></span>PasswordEncoder, BCrypt, giới hạn 72 byte (đo được) | [Spring Security](../../springboot/spring_security.md#4-xac-thuc-ai-kiem-mat-khau-mat-khau-luu-the-nao) |
| <span id="82-audit-logging"></span>Bảng chẩn đoán | [Spring Security](../../springboot/spring_security.md#12-bang-chan-oan) |
| <span id="trade-offs-ghi-chu"></span>Vì sao thiết kế như vậy | [Spring Security](../../springboot/spring_security.md#11-vi-sao-thiet-ke-nhu-vay) |
