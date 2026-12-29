---
title: "Spring Boot (Auto-configuration, Starters, Actuator)"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-28
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring Boot (Auto-configuration, Starters, Actuator)

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Đọc bài **[Spring Boot Core](../../springboot/springboot_core.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="what-spring-boot-la-gi"></span>Spring Boot thêm gì vào Spring | [Spring Boot Core](../../springboot/springboot_core.md#1-spring-boot-them-gi-vao-spring) |
| <span id="how-springbootapplication"></span>@SpringBootApplication và danh sách ứng viên | [Spring Boot Core](../../springboot/springboot_core.md#21-danh-sach-ung-vien) |
| <span id="how-auto-configuration-co-che-ben-trong"></span>Auto-configuration | [Spring Boot Core](../../springboot/springboot_core.md#2-auto-configuration-tu-classpath-en-bean) |
| <span id="qua-trinh"></span>Danh sách ứng viên | [Spring Boot Core](../../springboot/springboot_core.md#21-danh-sach-ung-vien) |
| <span id="vi-du-datasourceautoconfiguration"></span>Ví dụ DataSourceAutoConfiguration | [Spring Boot Core](../../springboot/springboot_core.md#22-ieu-kien-quyet-inh-cai-nao-chay) |
| <span id="conditional-annotations"></span>Các @Conditional... | [Spring Boot Core](../../springboot/springboot_core.md#22-ieu-kien-quyet-inh-cai-nao-chay) |
| <span id="how-starters"></span>Starter | [Spring Boot Core](../../springboot/springboot_core.md#3-starter-va-tu-viet-auto-configuration) |
| <span id="common-starters"></span>Starter thường dùng (tên mới ở Boot 4) | [Spring Boot Core](../../springboot/springboot_core.md#1-spring-boot-them-gi-vao-spring) |
| <span id="how-configuration-properties"></span>Đọc cấu hình vào code | [Spring Boot Core](../../springboot/springboot_core.md#4-oc-cau-hinh-vao-code) |
| <span id="applicationproperties-vs-applicationyml"></span>Thứ tự nguồn cấu hình | [Spring Boot Core](../../springboot/springboot_core.md#61-ai-thang-khi-mot-property-uoc-at-nhieu-noi) |
| <span id="configurationproperties-strongly-typed-config"></span>@ConfigurationProperties | [Spring Boot Core](../../springboot/springboot_core.md#41-configurationproperties-nhom-property-thanh-mot-kieu) |
| <span id="how-profiles"></span>Profile | [Spring Boot Core](../../springboot/springboot_core.md#62-profile) |
| <span id="how-externalized-configuration-priority-order"></span>Ai thắng khi một property được đặt nhiều nơi | [Spring Boot Core](../../springboot/springboot_core.md#61-ai-thang-khi-mot-property-uoc-at-nhieu-noi) |
| <span id="how-spring-boot-actuator"></span>Actuator (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="built-in-endpoints"></span>Endpoint của Actuator (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="custom-health-indicator"></span>Health indicator (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="custom-info-endpoint"></span>Info endpoint (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="how-springapplication-customization"></span>Vòng đời ứng dụng, sự kiện và runner | [Spring Boot Core](../../springboot/springboot_core.md#5-vong-oi-ung-dung-su-kien-va-runner) |
| <span id="why-tai-sao-spring-boot"></span>Spring Boot thêm gì vào Spring | [Spring Boot Core](../../springboot/springboot_core.md#1-spring-boot-them-gi-vao-spring) |
| <span id="compare-spring-boot-2-vs-3"></span>Boot 2.7 / 3.x khác gì (cuối bài) | [Spring Boot Core](../../springboot/springboot_core.md#hoc-tiep) |
| <span id="trade-offs"></span>Vì sao thiết kế như vậy | [Spring Boot Core](../../springboot/springboot_core.md#9-vi-sao-thiet-ke-nhu-vay) |
| <span id="real-world-usage-production"></span>Bảng chẩn đoán | [Spring Boot Core](../../springboot/springboot_core.md#10-bang-chan-oan) |
| <span id="1-graceful-shutdown"></span>Graceful shutdown (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="2-custom-starter-library"></span>Tự viết starter | [Spring Boot Core](../../springboot/springboot_core.md#3-starter-va-tu-viet-auto-configuration) |
| <span id="3-build-info-trong-cicd"></span>Build info (bài Production) | [Spring Boot Production](../../springboot/springboot_production.md) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Spring Boot Core](../../springboot/springboot_core.md#hoc-tiep) |
