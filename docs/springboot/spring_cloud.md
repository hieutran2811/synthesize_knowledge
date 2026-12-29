---
title: "Spring Cloud & Microservices (Deep Dive)"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Cloud 2026.0.1 (Spring Cloud Commons, Context, LoadBalancer 5.1.1) trên Spring Boot 4.2.1, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 18
---
# Spring Cloud & Microservices (Deep Dive)

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Boot Production](springboot_production.md), [HTTP client trong Java](../java/core/networking_http.md) · Học tiếp: [Spring Boot Messaging](springboot_messaging.md), [Enterprise patterns](../java/patterns/patterns_enterprise.md) (saga, outbox, circuit breaker)

**Bài này dành cho ai:** người tách hệ thống thành nhiều service Spring Boot, hoặc đang bảo trì một hệ thống dùng Spring Cloud (Config Server, Eureka, OpenFeign, Gateway). Bài giải thích mỗi module giải quyết bài toán gì, mặc định nào gây bất ngờ, và khi nào Kubernetes đã làm sẵn việc đó. Người mới đọc mục 1–2. Người đã đi làm đọc mục 3 (refresh cấu hình không tới mọi bean), mục 4 (load balancer vẫn gửi request tới instance đã chết) và mục 9 (Spring Cloud hay Kubernetes).

**Học xong bạn làm được:**

1. Chọn đúng release train Spring Cloud cho phiên bản Spring Boot đang dùng.
2. Biết bean nào nhận giá trị mới sau khi refresh cấu hình và bean nào không, và viết cấu hình cho đúng.
3. Quyết định dùng module Spring Cloud hay tính năng sẵn có của Kubernetes cho cấu hình, tìm service và cân bằng tải.

**Nguồn:** [Spring Cloud – release trains](https://spring.io/projects/spring-cloud), [Spring Cloud Commons – Common abstractions](https://docs.spring.io/spring-cloud-commons/reference/spring-cloud-commons/common-abstractions.html), [Application context services (refresh)](https://docs.spring.io/spring-cloud-commons/reference/spring-cloud-commons/application-context-services.html), [Spring Cloud LoadBalancer](https://docs.spring.io/spring-cloud-commons/reference/spring-cloud-commons/loadbalancer.html), [mã nguồn `ConfigurationPropertiesRebinder` 5.1.1](https://github.com/spring-cloud/spring-cloud-commons/blob/v5.1.1/spring-cloud-context/src/main/java/org/springframework/cloud/context/properties/ConfigurationPropertiesRebinder.java), [Spring Cloud Config](https://docs.spring.io/spring-cloud-config/reference/), [Spring Cloud Netflix (Eureka)](https://docs.spring.io/spring-cloud-netflix/reference/), [Spring Cloud OpenFeign](https://docs.spring.io/spring-cloud-openfeign/reference/), [Spring Framework 7.1 – REST clients](https://docs.spring.io/spring-framework/reference/7.1/integration/rest-clients.html), [Spring Cloud CircuitBreaker](https://docs.spring.io/spring-cloud-circuitbreaker/reference/), [Spring Cloud Gateway](https://docs.spring.io/spring-cloud-gateway/reference/), [Spring Cloud Stream](https://docs.spring.io/spring-cloud-stream/reference/), [Spring Cloud Kubernetes](https://docs.spring.io/spring-cloud-kubernetes/reference/). Số đo: lab B21 trong [run_lab.py](labs/run_lab.py) (project `labs/cloudapp`), lần chạy `t12-lab-2026-12-29-r8`; lab J41, J49 của topic Java.

---

## 1. Tách thành nhiều service thì phát sinh bài toán gì

Một ứng dụng nguyên khối gọi method của chính nó. Tách thành 10 service thì mỗi lời gọi đó thành một request mạng, và xuất hiện những câu hỏi trước đây không có:

| Bài toán | Module Spring Cloud | Kubernetes có sẵn gì | Mục |
|---|---|---|---|
| Cấu hình cho 10 service, đổi lúc chạy | Config Server, `@RefreshScope` | ConfigMap, Secret | 3 |
| Service A tìm địa chỉ service B | Eureka, Consul (discovery) | DNS của Service | 4 |
| Chia request cho nhiều instance của B | Spring Cloud LoadBalancer | kube-proxy, Service | 4 |
| Gọi B gọn như gọi method | OpenFeign (đã ngừng phát triển tính năng), HTTP Service Clients của Spring | | 5 |
| B chậm hay sập, A không được kéo theo | Spring Cloud CircuitBreaker (Resilience4j) | Service mesh (một phần) | 6 |
| Một cổng vào cho client bên ngoài | Spring Cloud Gateway | Ingress, Gateway API | 7 |
| Gửi sự kiện giữa các service | Spring Cloud Stream | | 8 |

Cột ba là lý do nhiều hệ thống chạy trên Kubernetes chỉ dùng một phần Spring Cloud. Mục 9 so sánh kỹ hơn.

## 2. Release train phải khớp Spring Boot

Spring Cloud phát hành theo **release train**: một BOM gom các module (Commons, Config, Gateway, LoadBalancer...) đã được kiểm với nhau, và chỉ chạy với một dải phiên bản Spring Boot. Theo start.spring.io và trang dự án Spring Cloud:

| Spring Boot | Release train |
|---|---|
| 4.2.x | **2026.0.x** (lab dùng 2026.0.1; các module bên trong là 5.1.x) |
| 4.0.x, 4.1.x | 2025.1.x (Oakwood) |
| 3.5.x | 2025.0.x (Northfields) |
| 3.4.x | 2024.0.x (Moorgate) |
| 2.6.x, 2.7.x | 2021.0.x (Jubilee) |

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.cloud</groupId>
      <artifactId>spring-cloud-dependencies</artifactId>
      <version>2026.0.1</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Lệch phiên bản, Spring Cloud kiểm tra lúc khởi động và dừng ứng dụng với thông báo "Spring Boot [x] is not compatible with this Spring Cloud release train" (tài liệu Spring Cloud Commons). Có thể tắt kiểm tra bằng `spring.cloud.compatibility-verifier.enabled=false`, nhưng việc đó chỉ dời lỗi sang lúc chạy. Nâng Spring Boot thì nâng release train cùng lúc.

## 3. Cấu hình lúc chạy: refresh không tới mọi bean

**Config Server** là một service Spring Boot phục vụ cấu hình cho các service khác từ Git, Vault hay database; mỗi service đọc qua `spring.config.import=configserver:http://config:8888`. Đổi cấu hình rồi gọi `POST /actuator/refresh` trên service thì Spring Cloud đọc lại các nguồn cấu hình, so với giá trị cũ, và áp giá trị mới. Spring Cloud Bus phát lệnh refresh tới mọi instance qua broker.

Câu hỏi quan trọng: **bean nào thấy giá trị mới?** Lab B21 đọc `app.greeting` từ một file import (`spring.config.import=optional:file:...`), đổi file từ `hello` thành `bonjour`, rồi gọi refresh:

| Cách đọc cấu hình | Sửa file, chưa refresh | Sau `POST /actuator/refresh` |
|---|---|---|
| `Environment.getProperty("app.greeting")` | hello | bonjour |
| `@Value` trong bean singleton thường | hello | **hello**: không đổi |
| `@Value` trong bean `@RefreshScope` | hello | bonjour |
| `@ConfigurationProperties` kiểu JavaBean (có setter) | hello | bonjour |
| `@ConfigurationProperties` kiểu **record** | hello | **hello**: không đổi |

Endpoint refresh trả về danh sách khóa đã đổi: `["app.greeting"]`.

Vì sao có hai dòng không đổi:

- `@Value` được gán **một lần** khi bean được tạo. Bean singleton không bị tạo lại, nên giữ giá trị cũ. `@RefreshScope` bọc bean trong một proxy; refresh xóa bean thật phía sau, lần gọi kế tiếp tạo bean mới với giá trị mới.
- Với `@ConfigurationProperties`, Spring Cloud gọi `destroyBean` rồi `initializeBean` trên **chính instance cũ** (mã nguồn `ConfigurationPropertiesRebinder` 5.1.1), tức chạy lại bước gán thuộc tính. Bean JavaBean được gán lại qua setter. Record được tạo qua constructor và không có setter nào, nên không có gì để gán lại (suy luận từ mã nguồn; lab đo kết quả).

Hệ quả thực tế: cấu hình cần đổi lúc chạy (ngưỡng, cờ tính năng) nên nằm trong `@ConfigurationProperties` kiểu JavaBean hoặc bean `@RefreshScope`; record hợp với cấu hình chỉ đọc lúc khởi động. Refresh cũng **không** tạo lại các thứ đã dựng sẵn từ cấu hình cũ: pool kết nối database, client HTTP đã cấu hình timeout. Đổi những thứ đó thì nên deploy lại.

**Trên Kubernetes**, ConfigMap và Secret thường thay Config Server: mount thành file hoặc biến môi trường, đổi thì rollout lại pod. Cách này đơn giản và luôn nhất quán (mọi instance cùng phiên bản cấu hình); đổi lại, mỗi lần đổi là một lần khởi động lại.

## 4. Tìm service và cân bằng tải phía client

Với **discovery** (Eureka, Consul), mỗi instance tự đăng ký địa chỉ của mình với một registry, và client lấy danh sách instance từ registry. **Spring Cloud LoadBalancer** chạy ngay trong client: nó chọn một instance trong danh sách cho mỗi request. Đánh dấu một `RestClient.Builder` bằng `@LoadBalanced`, rồi gọi `http://backend/...`: tên `backend` được thay bằng địa chỉ của một instance.

Lab B21: hai instance `A` và `B` khai báo tĩnh trong cấu hình (`spring.cloud.discovery.client.simple.instances.backend[n].uri`), 6 lời gọi qua `@LoadBalanced RestClient`, rồi dừng `B` và gọi thêm 6 lần:

| Tình huống | Kết quả 6 lời gọi |
|---|---|
| Cả hai chạy | A: 3, B: 3 (load balancer mặc định là `RoundRobinLoadBalancer`) |
| B đã dừng | A: 3, **lỗi: 3** (`ClosedChannelException`) |

Load balancer vẫn chia đều theo vòng tròn, kể cả cho instance đã chết, vì nó chỉ biết danh sách mà discovery đưa cho. Danh sách đó cập nhật khi nào phụ thuộc vào nguồn:

- **Danh sách tĩnh** (như lab): không bao giờ tự cập nhật.
- **Eureka:** instance gửi heartbeat định kỳ; registry chỉ xóa instance sau khi lỡ heartbeat một thời gian, và client còn giữ bản sao danh sách trong cache. Trong khoảng đó, request vẫn tới instance đã chết.
- **Cache của LoadBalancer:** mặc định giữ danh sách 35 giây (tài liệu Spring Cloud LoadBalancer).

Cách giảm lỗi: bật health check của LoadBalancer (`HealthCheckServiceInstanceListSupplier` kiểm định kỳ từng instance), thêm retry cho lời gọi idempotent, và để instance tự hủy đăng ký khi tắt (graceful shutdown, mục 6 bài [Production](springboot_production.md)). Trên Kubernetes, gọi thẳng tên Service (`http://backend`) và để kube-proxy chia tải; Kubernetes gỡ pod không ready khỏi Service, nên không cần Eureka.

## 5. HTTP client: OpenFeign và HTTP Service Clients

OpenFeign cho phép khai báo client HTTP bằng interface có annotation, Spring tự sinh phần cài đặt. Từ release train 2022.0, Spring Cloud coi OpenFeign là **feature-complete**: chỉ sửa lỗi, không thêm tính năng, và khuyên chuyển sang **HTTP Service Clients** của Spring Framework. Đây là cùng ý tưởng (interface + `@HttpExchange`) nhưng chạy trên `RestClient` hay `WebClient`:

```java
@HttpExchange("/orders")
interface OrderClient {
    @GetExchange("/{id}")
    Order get(@PathVariable String id);
}
// Spring Framework 7: khai báo nhóm bằng @ImportHttpServices(group = "orders", types = OrderClient.class) để có bean, hoặc dựng thủ công:
OrderClient client = HttpServiceProxyFactory
        .builderFor(RestClientAdapter.create(restClientBuilder.baseUrl("http://backend").build()))
        .build().createClient(OrderClient.class);
```

Dù dùng loại nào, câu hỏi quan trọng nhất là **timeout**. Lab J41 của topic Java đo rằng `HttpClient` của JDK mặc định không có request timeout: một service chậm giữ thread của bạn vô hạn. Đặt connect timeout và read timeout cho mọi client gọi service khác ([HTTP client trong Java](../java/core/networking_http.md#5-timeout-hai-loai-ca-hai-mac-inh-eu-khong-co)).

## 6. Chịu lỗi: circuit breaker, retry, timeout

Service B chậm thì thread của A chờ B, pool của A cạn, và A cũng chậm theo: lỗi lan ngược lên. **Circuit breaker** đếm lỗi của lời gọi tới B; tỉ lệ lỗi vượt ngưỡng thì "ngắt mạch" (OPEN), trả lỗi ngay không gọi B nữa, sau một lúc mới thử lại vài lời gọi (HALF_OPEN). Spring Cloud CircuitBreaker là lớp trừu tượng; bản cài đặt thường dùng là Resilience4j.

Lab J49 của topic Java đo mặc định của Resilience4j 2.4.0, và những mặc định này áp dụng khi dùng qua Spring Cloud:

| Mặc định | Hệ quả (lab J49) |
|---|---|
| Cần **100** lời gọi trong cửa sổ trước khi tính tỉ lệ lỗi | 10 lỗi liên tiếp vẫn để mạch `CLOSED`: service ít lưu lượng hầu như không bao giờ ngắt mạch |
| Ngưỡng "chậm" 60 giây | Lời gọi 30 giây vẫn được tính là nhanh |
| Retry thử lại **mọi** exception, 3 lần | Lỗi dữ liệu (không bao giờ thành công) cũng bị thử lại |

Đặt lại cả ba cho từng lời gọi: kích thước cửa sổ và số lời gọi tối thiểu theo lưu lượng thật, ngưỡng chậm bằng mức độ trễ chấp nhận được, retry chỉ cho lỗi tạm thời và chỉ cho lời gọi idempotent. Chi tiết ở bài [Enterprise patterns](../java/patterns/patterns_enterprise.md#8-circuit-breaker-ngung-goi-mot-dich-vu-ang-hong).

## 7. API Gateway

Client bên ngoài (app di động, trình duyệt) không nên biết 10 service nội bộ. **Spring Cloud Gateway** là một service đứng trước, định tuyến request theo đường dẫn, header hay host, và làm các việc chung: xác thực token, giới hạn tần suất, thêm header, retry, circuit breaker. Gateway có hai biến thể: **Server WebFlux** (reactive, chạy trên Netty) và **Server Web MVC** (servlet, hợp với nhóm quen Spring MVC và virtual thread). Trên Kubernetes, Ingress controller hay Gateway API làm được phần định tuyến; Spring Cloud Gateway đáng dùng khi logic ở cổng cần code Java (gộp response, quy tắc xác thực riêng).

## 8. Sự kiện giữa các service: Spring Cloud Stream

Spring Cloud Stream cho bạn viết `Function<Order, Invoice>` hay `Consumer<Order>`, rồi gắn nó vào Kafka hay RabbitMQ bằng cấu hình (binder), không viết code của từng broker. Đổi broker thì đổi binder. Đổi lại, những thứ quyết định độ tin cậy (ack, retry, dead letter, outbox, consumer idempotent) vẫn phải hiểu ở tầng broker, và lớp trừu tượng có thể che chúng. Những điều này có số đo ở bài [Spring Boot Messaging](springboot_messaging.md).

**Tracing** giữa các service không cần Spring Cloud nữa: từ Spring Boot 3, Micrometer Tracing thay Spring Cloud Sleuth (bài [Production](springboot_production.md) mục 5).

## 9. Spring Cloud, Kubernetes hay service mesh

| Việc | Spring Cloud (trong ứng dụng) | Kubernetes | Service mesh (Istio, Linkerd) |
|---|---|---|---|
| Cấu hình | Config Server, refresh không khởi động lại | ConfigMap/Secret, rollout lại | |
| Tìm service | Eureka, Consul | DNS của Service | Dựa trên Kubernetes |
| Cân bằng tải | Trong client, biết từng instance | kube-proxy, ở tầng kết nối | Sidecar, ở tầng request, nhiều thuật toán |
| Retry, timeout, circuit breaker | Code hoặc cấu hình Java, theo từng lời gọi | | Cấu hình ngoài ứng dụng, mọi ngôn ngữ |
| mTLS giữa service | Tự cấu hình | | Có sẵn |
| Cái giá | Chỉ cho Java/Spring; thêm service phải vận hành (Config Server, Eureka) | Đã có nếu chạy Kubernetes | Thêm sidecar mỗi pod, độ phức tạp vận hành cao |

**Chọn nhanh:** chạy trên Kubernetes thì dùng Service và ConfigMap của Kubernetes, giữ Resilience4j (hoặc mesh) cho chịu lỗi, và chỉ thêm Spring Cloud Gateway hay Config Server khi có nhu cầu cụ thể. Không chạy trên Kubernetes (VM, nhiều trung tâm dữ liệu) thì Eureka hay Consul cùng Config Server là bộ đầy đủ.

## 10. Vì sao thiết kế như vậy

| Quyết định | Lý do của người thiết kế | Cái giá bạn trả |
|---|---|---|
| Release train ràng buộc dải Spring Boot | Các module được kiểm cùng nhau trên một bản Boot | Nâng Boot là nâng cả Spring Cloud |
| Refresh chỉ tạo lại bean `@RefreshScope` | Tạo lại mọi bean là khởi động lại ứng dụng | `@Value` trong singleton và record giữ giá trị cũ |
| Load balancer trong client | Không cần thêm hop mạng, biết từng instance | Chỉ tốt bằng danh sách instance nó có; danh sách cũ là gửi tới instance chết |
| Circuit breaker cần đủ số lời gọi mới tính | Tránh ngắt mạch vì vài lỗi ngẫu nhiên | Service ít lưu lượng không được bảo vệ nếu giữ mặc định |
| OpenFeign đóng băng tính năng | Spring Framework đã có HTTP Service Clients cùng ý tưởng | Hệ thống cũ nên lên kế hoạch chuyển |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Ứng dụng không khởi động sau khi nâng Spring Boot, báo "not compatible with this Spring Cloud release train" | Release train cũ | Bảng ở mục 2 |
| Đã refresh, một số chỗ vẫn dùng giá trị cũ | `@Value` trong singleton, hoặc `@ConfigurationProperties` kiểu record | Chuyển sang JavaBean hoặc `@RefreshScope` |
| Refresh trả `[]` dù đã sửa cấu hình | Nguồn cấu hình chưa đổi (cache của Config Server, sai profile hay label) | Gọi thẳng Config Server xem giá trị |
| Sau khi một instance tắt, một phần request lỗi trong vài chục giây | Danh sách instance còn cũ (Eureka, cache 35 giây, danh sách tĩnh) | Health check của LoadBalancer, retry, hủy đăng ký khi tắt |
| Service gọi sang bị treo lâu khi phía sau chậm | Không có timeout | Connect và read timeout cho client |
| Circuit breaker không bao giờ mở dù lỗi liên tục | Chưa đủ 100 lời gọi trong cửa sổ | `minimumNumberOfCalls`, `slidingWindowSize` |

## 12. Tự kiểm tra kiểu Feynman

1. Giải thích vì sao gọi `/actuator/refresh` xong, bean dùng `@Value` vẫn thấy giá trị cũ, còn `Environment` đã thấy giá trị mới.
2. Hai `@ConfigurationProperties` cùng prefix, một là JavaBean, một là record. Sau refresh, cái nào đổi và vì sao?
3. Instance B vừa tắt. Vì sao client dùng Spring Cloud LoadBalancer vẫn gửi request tới B, và có những cách nào để giảm?
4. Hệ thống chạy trên Kubernetes. Bạn có cần Eureka không? Lý do?
5. Vì sao một service chỉ nhận vài request mỗi phút gần như không bao giờ được circuit breaker mặc định bảo vệ?
6. **Dự đoán (chưa chạy trong lab):** lab B21, ca refresh, thêm một bean `@RefreshScope` khác giữ một `RestClient` có base URL lấy từ cấu hình. Đổi base URL rồi refresh. Lời gọi kế tiếp đi tới đâu?
7. **Phát biểu sai:** "Spring Cloud LoadBalancer tự bỏ qua instance đã chết." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B21, ca load balancer, nhưng có 3 instance và dừng 1. Trong 6 lời gọi, bao nhiêu lời gọi lỗi?

**Sai câu nào thì đọc lại:** câu 1, 2, 6 → mục 3; câu 3, 7, 8 → mục 4; câu 4 → mục 4, 9; câu 5 → mục 6.

??? note "Đáp án"
    1. `Environment` đọc lại nguồn cấu hình khi refresh. `@Value` chỉ được gán một lần lúc tạo bean; bean singleton không bị tạo lại nên giữ giá trị cũ. Lab B21: sau refresh, `Environment` là `bonjour`, `@Value` trong singleton vẫn `hello`, `@Value` trong `@RefreshScope` là `bonjour`. (Đã đo.)
    2. JavaBean đổi, record không. Refresh gán lại thuộc tính trên instance cũ qua setter; record được bind một lần qua constructor và không có setter. Lab B21: JavaBean `bonjour`, record vẫn `hello`. (Kết quả đã đo; cơ chế suy ra từ mã nguồn `ConfigurationPropertiesRebinder`.)
    3. LoadBalancer chọn trong danh sách instance nó có; danh sách đó chưa cập nhật (danh sách tĩnh, Eureka chưa xóa, cache 35 giây). Lab B21: sau khi B dừng, 3 trong 6 lời gọi vẫn tới B và lỗi. Giảm bằng health check của LoadBalancer, retry cho lời gọi idempotent, hủy đăng ký khi tắt. (Đã đo phần lỗi; các cách giảm theo tài liệu LoadBalancer.)
    4. Thường không. Kubernetes có DNS cho Service và tự gỡ pod không ready khỏi Service; gọi `http://ten-service` là đủ. Eureka chỉ thêm một service phải vận hành. (Suy luận từ cách Service của Kubernetes hoạt động.)
    5. Resilience4j mặc định cần 100 lời gọi trong cửa sổ mới tính tỉ lệ lỗi. Vài request mỗi phút thì cửa sổ không bao giờ đủ. Lab J49: 10 lỗi liên tiếp vẫn `CLOSED`. (Đã đo ở topic Java.)
    6. Suy luận, chưa đo: tới base URL mới. Refresh xóa bean `@RefreshScope`; lần gọi kế tiếp tạo bean mới, dựng `RestClient` mới với base URL mới. Một `RestClient` dựng trong singleton thường thì vẫn gọi URL cũ.
    7. LoadBalancer mặc định không biết instance nào chết; nó chia theo vòng tròn trên danh sách được cung cấp. Lab B21: instance đã dừng vẫn nhận 3/6 lời gọi. Chỉ khi bật health check, hoặc khi nguồn discovery xóa instance, nó mới thôi gửi tới. (Đã đo.)
    8. Suy luận, chưa đo: khoảng 2. Vòng tròn qua 3 instance, 6 lời gọi chia 2–2–2, phần của instance đã dừng lỗi.

**Sau khi đối chiếu:** nếu sai câu 1, 2 hoặc 6, hãy viết ra mỗi giá trị cấu hình được đọc **lúc nào** (lúc tạo bean, lúc mỗi lần gọi, hay lúc refresh) và nằm trong object **nào**. Refresh chỉ đổi những gì được đọc lại sau thời điểm refresh.

## 13. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B21
```

Kết quả chính (r8): sau refresh, `Environment`, `@RefreshScope` và `@ConfigurationProperties` kiểu JavaBean thấy `bonjour`, còn `@Value` trong singleton và `@ConfigurationProperties` kiểu record vẫn `hello`; LoadBalancer chia 3–3 cho hai instance, và khi một instance dừng thì 3/6 lời gọi lỗi. Thử thêm: câu 6 và 8 ở mục 12.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7 (release train 2021.0.x):** Spring Cloud Sleuth cho tracing; Netflix Ribbon đã bị loại từ 2020.0, thay bằng Spring Cloud LoadBalancer; OpenFeign còn phát triển tính năng; refresh hoạt động như mục 3.
    - **Boot 3.0–3.5 (2022.0.x tới 2025.0.x):** Sleuth bị bỏ, dùng Micrometer Tracing; OpenFeign thành feature-complete từ 2022.0; Spring Framework 6 có HTTP interface client (`@HttpExchange`). Từ release train 2023.0 (Boot 3.2), `@LoadBalanced` áp dụng được cho `RestClient.Builder` (Spring Cloud Commons 4.1.0) và Spring Cloud Gateway có biến thể Web MVC.
    - **Boot 4 (2025.1.x cho 4.0–4.1, 2026.0.x cho 4.2):** module bên trong mang số 5.x; `RestClient` là client chặn được khuyên dùng (`RestTemplate` deprecated từ Spring Framework 7.1); lab B21 đo `@LoadBalanced RestClient.Builder` trên 2026.0.1.

## Học tiếp

- [Spring Boot Production](springboot_production.md): probe, graceful shutdown, metric.
- [Enterprise patterns](../java/patterns/patterns_enterprise.md): saga, outbox, circuit breaker, bulkhead, có số đo.
- [Spring Boot Messaging](springboot_messaging.md): outbox và consumer idempotent cho sự kiện giữa service.
