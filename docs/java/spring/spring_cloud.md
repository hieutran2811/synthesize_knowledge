---
title: "Spring Cloud & Microservices (Deep Dive)"
topic: java
level: mixed
review_status: deprecated
content_updated: 2026-12-29
last_verified: null
version_scope: "Trang chuyển hướng; nội dung chuẩn ở topic Spring Boot (Spring Cloud 2026.0.1, Spring Boot 4.2.1)"
source_count: 0
---
# Spring Cloud & Microservices (Deep Dive)

!!! note "Trang này đã chuyển"
    Nội dung Spring của lộ trình Java đã gộp vào topic Spring Boot, nơi có bản viết lại đã đối chiếu mã nguồn và có số đo. Đọc bài **[Spring Cloud](../../springboot/spring_cloud.md)**.

Các mục của bài cũ và nơi chúng nằm bây giờ (anchor cũ vẫn dùng được):

| Mục cũ | Ở đâu bây giờ |
|---|---|
| <span id="what-spring-cloud-la-gi"></span>Spring Cloud giải quyết bài toán gì | [Spring Cloud](../../springboot/spring_cloud.md#1-tach-thanh-nhieu-service-thi-phat-sinh-bai-toan-gi) |
| <span id="why-microservices-e-ra-van-e-gi"></span>Bài toán của microservices | [Spring Cloud](../../springboot/spring_cloud.md#1-tach-thanh-nhieu-service-thi-phat-sinh-bai-toan-gi) |
| <span id="components-buc-tranh-tong-the"></span>Bức tranh các module | [Spring Cloud](../../springboot/spring_cloud.md#1-tach-thanh-nhieu-service-thi-phat-sinh-bai-toan-gi) |
| <span id="how-config-server-cau-hinh-tap-trung"></span>Config Server và refresh (đo được) | [Spring Cloud](../../springboot/spring_cloud.md#3-cau-hinh-luc-chay-refresh-khong-toi-moi-bean) |
| <span id="refresh-config-runtime-khong-can-restart"></span>Bean nào nhận giá trị mới sau refresh (đo được) | [Spring Cloud](../../springboot/spring_cloud.md#3-cau-hinh-luc-chay-refresh-khong-toi-moi-bean) |
| <span id="how-service-discovery-eureka"></span>Discovery và Eureka | [Spring Cloud](../../springboot/spring_cloud.md#4-tim-service-va-can-bang-tai-phia-client) |
| <span id="how-spring-cloud-loadbalancer-client-side-lb"></span>LoadBalancer phía client (đo được) | [Spring Cloud](../../springboot/spring_cloud.md#4-tim-service-va-can-bang-tai-phia-client) |
| <span id="how-openfeign-declarative-http-client"></span>OpenFeign và HTTP Service Clients | [Spring Cloud](../../springboot/spring_cloud.md#5-http-client-openfeign-va-http-service-clients) |
| <span id="how-resilience4j-fault-tolerance"></span>Circuit breaker, retry, timeout | [Spring Cloud](../../springboot/spring_cloud.md#6-chiu-loi-circuit-breaker-retry-timeout) |
| <span id="circuit-breaker-3-trang-thai"></span>Ba trạng thái của circuit breaker | [Spring Cloud](../../springboot/spring_cloud.md#6-chiu-loi-circuit-breaker-retry-timeout) |
| <span id="cac-module-resilience4j"></span>Mặc định của Resilience4j (đo ở topic Java) | [Spring Cloud](../../springboot/spring_cloud.md#6-chiu-loi-circuit-breaker-retry-timeout) |
| <span id="how-spring-cloud-gateway-api-gateway"></span>API Gateway | [Spring Cloud](../../springboot/spring_cloud.md#7-api-gateway) |
| <span id="how-distributed-tracing"></span>Tracing giữa các service | [Spring Cloud](../../springboot/spring_cloud.md#8-su-kien-giua-cac-service-spring-cloud-stream) |
| <span id="how-spring-cloud-stream-event-driven-tom-tat"></span>Spring Cloud Stream | [Spring Cloud](../../springboot/spring_cloud.md#8-su-kien-giua-cac-service-spring-cloud-stream) |
| <span id="compare-spring-cloud-vs-service-mesh-istio"></span>Spring Cloud, Kubernetes hay service mesh | [Spring Cloud](../../springboot/spring_cloud.md#9-spring-cloud-kubernetes-hay-service-mesh) |
| <span id="when-khi-nao-can-spring-cloud"></span>Khi nào cần Spring Cloud | [Spring Cloud](../../springboot/spring_cloud.md#9-spring-cloud-kubernetes-hay-service-mesh) |
| <span id="trade-offs"></span>Vì sao thiết kế như vậy | [Spring Cloud](../../springboot/spring_cloud.md#10-vi-sao-thiet-ke-nhu-vay) |
| <span id="real-world-usage"></span>Bảng chẩn đoán | [Spring Cloud](../../springboot/spring_cloud.md#11-bang-chan-oan) |
| <span id="ghi-chu-chu-e-tiep-theo"></span>Học tiếp | [Spring Cloud](../../springboot/spring_cloud.md#hoc-tiep) |
