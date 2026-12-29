---
title: "Spring Cache, Scheduling & Async (Deep Dive)"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-29
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Boot 4.2.1, Spring Framework 7.1.1)"
source_count: 0
---
# Spring Cache, Scheduling & Async (Deep Dive)

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Phần scheduling và `@Async` nằm ở bài **[Scheduling & Async](../../springboot/springboot_scheduling.md)**, phần cache ở mục 11 bài **[Spring Boot Data](../../springboot/springboot_data.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="what-ba-tinh-nang-cross-cutting-cua-spring"></span>Năm công cụ chạy việc theo lịch và việc nền | [Scheduling & Async](../../springboot/springboot_scheduling.md#1-nam-cong-cu-nam-cau-hoi-khac-nhau) |
| <span id="phan-1-spring-cache-abstraction"></span>Phần cache | [Spring Boot Data](../../springboot/springboot_data.md#11-cache-mac-inh-cua-spring-boot-va-cac-bay) |
| <span id="how-bat-dung"></span>Bật và dùng cache | [Spring Boot Data](../../springboot/springboot_data.md#11-cache-mac-inh-cua-spring-boot-va-cac-bay) |
| <span id="how-key-ieu-kien-spel"></span>Khóa cache, điều kiện SpEL | [Spring Boot Data](../../springboot/springboot_data.md#11-cache-mac-inh-cua-spring-boot-va-cac-bay) |
| <span id="components-cachemanager-nha-cung-cap"></span>CacheManager mặc định của Spring Boot (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#11-cache-mac-inh-cua-spring-boot-va-cac-bay) |
| <span id="pitfalls-cache"></span>Các bẫy của cache (đo được) | [Spring Boot Data](../../springboot/springboot_data.md#11-cache-mac-inh-cua-spring-boot-va-cac-bay) |
| <span id="phan-2-scheduling"></span>Phần scheduling | [Scheduling & Async](../../springboot/springboot_scheduling.md#2-scheduled-mot-thread-cho-ca-ung-dung) |
| <span id="how-scheduled"></span>Spring Boot tạo scheduler gì (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#21-spring-boot-tao-gi) |
| <span id="fixedrate-vs-fixeddelay"></span>fixedRate, fixedDelay và chạy chồng (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#23-fixedrate-fixeddelay-va-chay-chong) |
| <span id="cron-6-truong-spring-giay-phut-gio-ngay-thang-thu"></span>Cron: 6 trường và múi giờ (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#25-cron-6-truong-va-mui-gio) |
| <span id="pitfall-pool-mac-inh-chi-1-thread"></span>Một job chậm làm trễ mọi job khác (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#22-mot-job-cham-lam-tre-moi-job-khac) |
| <span id="pitfall-lon-nhat-chay-nhieu-instance-job-chay-trung"></span>Nhiều instance và ShedLock (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#5-nhieu-instance-moi-instance-eu-chay-job) |
| <span id="phan-3-async-async"></span>Phần @Async | [Scheduling & Async](../../springboot/springboot_scheduling.md#3-async-executor-khong-bao-gio-lon-them) |
| <span id="how-bat-dung_1"></span>Executor Spring Boot tạo cho @Async (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#31-spring-boot-tao-gi) |
| <span id="pitfalls-async"></span>Exception và self-invocation (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#33-exception-va-self-invocation) |
| <span id="virtual-threads-spring-boot-32-java-21"></span>Virtual thread cho scheduler và executor (đo được) | [Scheduling & Async](../../springboot/springboot_scheduling.md#32-vi-sao-max-size-mot-minh-khong-co-tac-dung) |
| <span id="compare-async-vs-message-queue-vs-reactive"></span>Chọn công cụ | [Scheduling & Async](../../springboot/springboot_scheduling.md#8-vi-sao-thiet-ke-nhu-vay) |
| <span id="trade-offs"></span>Vì sao thiết kế như vậy | [Scheduling & Async](../../springboot/springboot_scheduling.md#8-vi-sao-thiet-ke-nhu-vay) |
| <span id="real-world-usage"></span>Bảng chẩn đoán và checklist | [Scheduling & Async](../../springboot/springboot_scheduling.md#9-bang-chan-oan) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Scheduling & Async](../../springboot/springboot_scheduling.md#hoc-tiep) |
