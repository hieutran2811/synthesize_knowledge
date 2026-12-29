---
title: "Spring Core – IoC & Dependency Injection"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-28
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring Core – IoC & Dependency Injection

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Đọc bài **[Spring Core](../../springboot/spring_core.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="what-spring-core-la-gi"></span>IoC/DI là gì | [Spring Core](../../springboot/spring_core.md#1-van-e-ma-container-giai-quyet) |
| <span id="how-ioc-container"></span>Container khởi động thế nào | [Spring Core](../../springboot/spring_core.md#2-container-khoi-ong-qua-nhung-buoc-nao) |
| <span id="applicationcontext-vs-beanfactory"></span>ApplicationContext và BeanFactory | [Spring Core](../../springboot/spring_core.md#1-van-e-ma-container-giai-quyet) |
| <span id="how-bean-lifecycle"></span>Vòng đời bean (thứ tự đo được) | [Spring Core](../../springboot/spring_core.md#3-vong-oi-mot-bean-theo-ung-thu-tu-o-uoc) |
| <span id="how-bean-definition-3-cach"></span>Khai báo bean và tên bean | [Spring Core](../../springboot/spring_core.md#4-khai-bao-bean-ba-cach-va-ten-bean) |
| <span id="cach-1-component-scan-hien-ai-pho-bien-nhat"></span>@Component và component scan | [Spring Core](../../springboot/spring_core.md#4-khai-bao-bean-ba-cach-va-ten-bean) |
| <span id="cach-2-bean-trong-configuration-explicit-full-control"></span>@Bean trong @Configuration | [Spring Core](../../springboot/spring_core.md#4-khai-bao-bean-ba-cach-va-ten-bean) |
| <span id="cach-3-xml-legacy-it-dung"></span>XML (không còn trình bày; dùng @Configuration) | [Spring Core](../../springboot/spring_core.md#4-khai-bao-bean-ba-cach-va-ten-bean) |
| <span id="how-bean-scopes"></span>Scope | [Spring Core](../../springboot/spring_core.md#6-scope-singleton-prototype-va-cai-bay-o-giua) |
| <span id="how-dependency-injection-3-loai"></span>Constructor, setter hay field | [Spring Core](../../springboot/spring_core.md#51-constructor-setter-hay-field) |
| <span id="constructor-injection-recommended"></span>Constructor injection | [Spring Core](../../springboot/spring_core.md#51-constructor-setter-hay-field) |
| <span id="setter-injection-optional-dependencies"></span>Setter injection | [Spring Core](../../springboot/spring_core.md#51-constructor-setter-hay-field) |
| <span id="field-injection-khong-khuyen-nghi"></span>Field injection | [Spring Core](../../springboot/spring_core.md#51-constructor-setter-hay-field) |
| <span id="how-autowired-resolution"></span>Spring chọn bean nào để tiêm | [Spring Core](../../springboot/spring_core.md#5-spring-chon-bean-nao-e-tiem) |
| <span id="how-conditional-profile"></span>@Conditional và @Profile | [Spring Core](../../springboot/spring_core.md#9-conditional-va-profile) |
| <span id="how-circular-dependency"></span>Vòng phụ thuộc | [Spring Core](../../springboot/spring_core.md#7-vong-phu-thuoc) |
| <span id="how-applicationevent-observer-pattern"></span>Sự kiện trong container | [Spring Core](../../springboot/spring_core.md#8-su-kien-trong-container) |
| <span id="why-tai-sao-iocdi-quan-trong"></span>Vì sao thiết kế như vậy | [Spring Core](../../springboot/spring_core.md#10-vi-sao-thiet-ke-nhu-vay) |
| <span id="compare-spring-ioc-vs-manual-di-vs-service-locator"></span>Vấn đề container giải quyết | [Spring Core](../../springboot/spring_core.md#1-van-e-ma-container-giai-quyet) |
| <span id="trade-offs"></span>Vì sao thiết kế như vậy | [Spring Core](../../springboot/spring_core.md#10-vi-sao-thiet-ke-nhu-vay) |
| <span id="real-world-usage-production"></span>Bảng chẩn đoán | [Spring Core](../../springboot/spring_core.md#11-bang-chan-oan) |
| <span id="1-multi-datasource-configuration"></span>Hai bean cùng kiểu: @Primary, @Qualifier | [Spring Core](../../springboot/spring_core.md#5-spring-chon-bean-nao-e-tiem) |
| <span id="2-feature-toggle-voi-conditionalonproperty"></span>Profile và property bật tính năng | [Spring Core](../../springboot/springboot_core.md#62-profile) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Spring Core](../../springboot/spring_core.md#hoc-tiep) |
