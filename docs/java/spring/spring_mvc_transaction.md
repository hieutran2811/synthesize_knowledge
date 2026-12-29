---
title: "Spring MVC & Spring Transaction"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-28
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring MVC & Spring Transaction

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Phần Spring MVC nằm ở bài **[Spring Boot Web](../../springboot/springboot_web.md)**, phần transaction ở bài **[Spring Boot Data](../../springboot/springboot_data.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="phan-1-spring-mvc"></span>Phần Spring MVC | [Spring Boot Web](../../springboot/springboot_web.md#1-mot-request-i-qua-nhung-au) |
| <span id="what-spring-mvc-la-gi"></span>Một request đi qua những đâu | [Spring Boot Web](../../springboot/springboot_web.md#1-mot-request-i-qua-nhung-au) |
| <span id="how-request-lifecycle-dispatcherservlet"></span>DispatcherServlet và các chặng | [Spring Boot Web](../../springboot/springboot_web.md#1-mot-request-i-qua-nhung-au) |
| <span id="how-controller"></span>Thiết kế REST API | [Spring Boot Web](../../springboot/springboot_web.md#3-thiet-ke-rest-api) |
| <span id="restcontroller"></span>Resource, method, mã trạng thái | [Spring Boot Web](../../springboot/springboot_web.md#3-thiet-ke-rest-api) |
| <span id="request-binding-annotations"></span>Validation: 400 hay 500 (đo được) | [Spring Boot Web](../../springboot/springboot_web.md#5-validation-400-hay-500) |
| <span id="how-responseentity"></span>Lỗi trả về cho client | [Spring Boot Web](../../springboot/springboot_web.md#4-loi-tra-ve-cho-client) |
| <span id="how-controlleradvice-global-exception-handling"></span>Error contract với ProblemDetail (đo được) | [Spring Boot Web](../../springboot/springboot_web.md#4-loi-tra-ve-cho-client) |
| <span id="how-filter-vs-interceptor-vs-aop"></span>Filter, interceptor, advice: ai thấy exception (đo được) | [Spring Boot Web](../../springboot/springboot_web.md#6-filter-interceptor-va-controlleradvice-ai-thay-exception) |
| <span id="phan-2-spring-transaction"></span>Phần transaction | [Spring Boot Data](../../springboot/springboot_data.md#3-transactional-lam-gi) |
| <span id="what-transactional-la-gi"></span>@Transactional làm gì | [Spring Boot Data](../../springboot/springboot_data.md#3-transactional-lam-gi) |
| <span id="how-propagation-lan-truyen-transaction"></span>Propagation và cái giá của REQUIRES_NEW (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#5-propagation-va-cai-gia-cua-requires_new) |
| <span id="how-isolation-levels"></span>Isolation và readOnly | [Spring Boot Data](../../springboot/springboot_data.md#6-isolation-va-readonly) |
| <span id="how-rollback-rules"></span>Quy tắc rollback (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#4-quy-tac-rollback) |
| <span id="how-readonly-optimization"></span>readOnly | [Spring Boot Data](../../springboot/springboot_data.md#6-isolation-va-readonly) |
| <span id="how-transactionaleventlistener"></span>Sự kiện sau commit (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#7-su-kien-sau-commit-transactionaleventlistener) |
| <span id="how-pitfalls-anti-patterns"></span>Bảng chẩn đoán | [Spring Boot Data](../../springboot/springboot_data.md#16-bang-chan-oan) |
| <span id="1-self-invocation-aop-proxy-problem"></span>Self-invocation | [Spring AOP](../../springboot/spring_aop.md#4-self-invocation-loi-hay-gap-nhat) |
| <span id="2-transaction-khong-active-vi-method-private"></span>Cái gì thực sự được bọc | [Spring AOP](../../springboot/spring_aop.md#3-cai-gi-thuc-su-uoc-boc) |
| <span id="3-exception-bi-catch-lam-mat-rollback"></span>Exception bị bắt ở tầng trên (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#4-quy-tac-rollback) |
| <span id="4-transactional-tren-bean-method-trong-configuration"></span>Cái gì thực sự được bọc | [Spring AOP](../../springboot/spring_aop.md#3-cai-gi-thuc-su-uoc-boc) |
| <span id="5-long-transaction-voi-external-calls"></span>Transaction dài và lời gọi ra ngoài | [Spring Boot Data](../../springboot/springboot_data.md#8-transaction-dai-va-loi-goi-ra-ngoai) |
| <span id="real-world-usage-production"></span>Checklist production | [Spring Boot Data](../../springboot/springboot_data.md#16-bang-chan-oan) |
| <span id="1-service-layer-voi-transaction-strategy"></span>Transaction dài và lời gọi ra ngoài | [Spring Boot Data](../../springboot/springboot_data.md#8-transaction-dai-va-loi-goi-ra-ngoai) |
| <span id="2-cors-configuration"></span>CORS (bài Spring Security) | [Spring Security](../../springboot/spring_security.md#10-cors-va-header-bao-mat) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Spring Boot Data](../../springboot/springboot_data.md#hoc-tiep) |
