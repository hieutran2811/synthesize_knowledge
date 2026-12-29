---
title: "Spring AOP (Aspect-Oriented Programming)"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-28
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring AOP (Aspect-Oriented Programming)

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Đọc bài **[Spring AOP](../../springboot/spring_aop.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="what-spring-aop-la-gi"></span>AOP giải quyết gì | [Spring AOP](../../springboot/spring_aop.md#1-van-e-code-xuyen-ngang-nhieu-class) |
| <span id="components-khai-niem-aop"></span>Năm khái niệm | [Spring AOP](../../springboot/spring_aop.md#1-van-e-code-xuyen-ngang-nhieu-class) |
| <span id="how-proxy-based-aop"></span>Hai loại proxy | [Spring AOP](../../springboot/spring_aop.md#2-hai-loai-proxy-va-loai-nao-uoc-chon) |
| <span id="jdk-dynamic-proxy-vs-cglib"></span>JDK proxy và CGLIB (đo được) | [Spring AOP](../../springboot/spring_aop.md#2-hai-loai-proxy-va-loai-nao-uoc-chon) |
| <span id="how-aspect-syntax"></span>Viết một aspect | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="khai-bao-aspect"></span>Khai báo aspect | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="how-advice-types"></span>Năm loại advice | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="before-chay-truoc-method"></span>@Before | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="afterreturning-chay-sau-khi-method-tra-ve-khong-exception"></span>@AfterReturning | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="afterthrowing-chay-khi-method-throw-exception"></span>@AfterThrowing | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="after-chay-sau-method-du-co-exception-hay-khong-finally"></span>@After | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="around-bao-boc-hoan-toan-manh-nhat"></span>@Around | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="how-pointcut-expressions-aspectj-syntax"></span>Pointcut hay dùng | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="execution-khop-method-signature"></span>execution(...) | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="annotation-khop-annotation"></span>@annotation(...) | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="within-khop-classpackage"></span>within(...) | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="bean-khop-bean-name-spring-specific"></span>bean(...) | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="ket-hop-expressions"></span>Kết hợp pointcut | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="how-self-invocation-problem"></span>Self-invocation (đo được) | [Spring AOP](../../springboot/spring_aop.md#4-self-invocation-loi-hay-gap-nhat) |
| <span id="how-custom-annotations-voi-aop"></span>Aspect theo annotation tự định nghĩa | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="how-advice-ordering"></span>Thứ tự nhiều aspect | [Spring AOP](../../springboot/spring_aop.md#6-nhieu-aspect-tren-mot-method-thu-tu) |
| <span id="why-tai-sao-dung-aop"></span>Vì sao thiết kế như vậy | [Spring AOP](../../springboot/spring_aop.md#7-vi-sao-thiet-ke-nhu-vay) |
| <span id="when-khi-nao-dung-aop"></span>Cái gì thực sự được bọc | [Spring AOP](../../springboot/spring_aop.md#3-cai-gi-thuc-su-uoc-boc) |
| <span id="trade-offs"></span>Vì sao thiết kế như vậy | [Spring AOP](../../springboot/spring_aop.md#7-vi-sao-thiet-ke-nhu-vay) |
| <span id="real-world-usage-production"></span>Bảng chẩn đoán | [Spring AOP](../../springboot/spring_aop.md#8-bang-chan-oan) |
| <span id="1-audit-logging"></span>Ví dụ aspect @Around | [Spring AOP](../../springboot/spring_aop.md#5-viet-mot-aspect) |
| <span id="2-retry-voi-exponential-backoff"></span>Retry và thứ tự với transaction | [Spring AOP](../../springboot/spring_aop.md#6-nhieu-aspect-tren-mot-method-thu-tu) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Spring AOP](../../springboot/spring_aop.md#hoc-tiep) |
