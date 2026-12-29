---
title: "Spring Boot Production – Deep Dive"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Micrometer 1.18.1, Tomcat 11.0.30, Java 21 (Temurin 21.0.12.1); có khung Boot 2.7 / 3.x khác gì"
source_count: 18
---
# Spring Boot Production – Deep Dive

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Boot Core](springboot_core.md), [Spring Boot Web](springboot_web.md), [Observability trong Java](../java/core/observability.md) · Học tiếp: [Spring Cloud](spring_cloud.md), [Scheduling & Async](springboot_scheduling.md) (job khi tắt ứng dụng)

**Bài này dành cho ai:** người đưa ứng dụng Spring Boot lên server hay Kubernetes và chịu trách nhiệm cho nó chạy ổn. Bài trả lời ba câu hỏi người vận hành luôn hỏi: ứng dụng còn sống và sẵn sàng không, nó đang làm gì, và tắt hay deploy lại có làm mất request không. Người mới đọc mục 1–3. Người đã đi làm đọc mục 3 (liveness khác readiness), mục 4.2 (tag làm nổ số chuỗi thời gian), mục 6 (graceful shutdown) và mục 8 (khởi động nhanh hơn với CDS).

**Học xong bạn làm được:**

1. Cấu hình liveness và readiness probe sao cho một dịch vụ phía sau bị sập không làm Kubernetes khởi động lại hàng loạt pod.
2. Thiết kế metric có tag đúng, đo được percentile gộp nhiều instance mà không làm Prometheus quá tải.
3. Deploy không mất request, và biết cái giá thời gian của từng lựa chọn đóng gói và khởi động.

**Nguồn:** [Spring Boot 4.2 – Endpoints](https://docs.spring.io/spring-boot/4.2/reference/actuator/endpoints.html), [Metrics](https://docs.spring.io/spring-boot/4.2/reference/actuator/metrics.html), [Tracing](https://docs.spring.io/spring-boot/4.2/reference/actuator/tracing.html), [Observability](https://docs.spring.io/spring-boot/4.2/reference/actuator/observability.html), [Graceful shutdown](https://docs.spring.io/spring-boot/4.2/reference/web/graceful-shutdown.html), [Efficient deployments](https://docs.spring.io/spring-boot/4.2/reference/packaging/efficient.html), [AOT cache và CDS](https://docs.spring.io/spring-boot/4.2/reference/packaging/aot-cache.html), [Efficient container images](https://docs.spring.io/spring-boot/4.2/reference/packaging/container-images/efficient-images.html), [Dockerfiles](https://docs.spring.io/spring-boot/4.2/reference/packaging/container-images/dockerfiles.html), [Deploying to the cloud](https://docs.spring.io/spring-boot/4.2/how-to/deployment/cloud.html), [GraalVM native images](https://docs.spring.io/spring-boot/4.2/reference/packaging/native-image/introducing-graalvm-native-images.html), [Kubernetes – Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/), [Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/), [Prometheus – Naming](https://prometheus.io/docs/practices/naming/), [Histograms and summaries](https://prometheus.io/docs/practices/histograms/), [Micrometer – Naming meters](https://docs.micrometer.io/micrometer/reference/concepts/naming.html), [JEP 350: Dynamic CDS archives](https://openjdk.org/jeps/350), [JEP 483: AOT class loading](https://openjdk.org/jeps/483). Số đo: lab B18, B19, B20 trong [run_lab.py](labs/run_lab.py) (project `labs/prodapp`), lần chạy `t12-lab-2026-12-29-r8` (dòng graceful với pha 1 giây của B19: `t12-lab-2026-12-29-r9`); lab J0, J39, J44 của topic Java; lab B9, B11 của topic này.

---

## 1. Ba câu hỏi của người vận hành

<span id="cach-tu-duy-truoc-khi-cau-hinh"></span>
<span id="muc-luc"></span>

Chạy trên máy dev, bạn nhìn log và biết ngay chuyện gì xảy ra. Trên production có 6 pod sau một load balancer; không ai đọc log từng pod. Người vận hành và nền tảng (Kubernetes, Prometheus) cần ứng dụng tự trả lời:

| Câu hỏi | Công cụ của Spring Boot | Mục |
|---|---|---|
| Còn sống không? Có nhận request được không? | Actuator health, liveness và readiness probe | 2, 3 |
| Đang làm gì, nhanh hay chậm, lỗi bao nhiêu? | Micrometer metrics, tracing | 4, 5 |
| Tắt hay deploy lại có làm mất request không? | Graceful shutdown, trạng thái readiness | 6 |
| Ảnh build to bao nhiêu, khởi động mất bao lâu? | Jar có layer, CDS, AOT cache, native image | 7, 8 |

## 2. Actuator: Spring Boot mở sẵn những gì

<span id="1-actuator-endpoint-va-health"></span>
<span id="what-how-why-components"></span>
<span id="11-cau-hinh-nen-tang"></span>

Thêm `spring-boot-starter-actuator`, ứng dụng có thêm các endpoint dưới `/actuator`. Lab B18 gọi chúng với cấu hình mặc định:

| Gọi | Kết quả |
|---|---|
| `GET /actuator` | Danh sách link: chỉ `health`, `health-path`, `self` |
| `GET /actuator/health` | 200, `{"groups":["liveness","readiness"],"status":"UP"}`: không có chi tiết |
| `GET /actuator/health/liveness` | 200: probe có sẵn **dù không chạy trên Kubernetes** |
| `GET /actuator/env`, `/actuator/metrics`, `/actuator/prometheus` | 404: có trong ứng dụng nhưng không mở qua HTTP |

Mặc định chỉ `health` được mở qua HTTP và JMX. Mở thêm bằng `management.endpoints.web.exposure.include=health,info,prometheus`. Đừng dùng `*` ở production: `env`, `configprops`, `heapdump`, `threaddump`, `loggers` cho kẻ tấn công biết nhiều thứ, và `loggers` còn cho đổi mức log từ xa.

<span id="14-bao-mat-actuator"></span>

**`/actuator/env` che mọi giá trị.** Lab B18 mở `env` rồi đọc hai thuộc tính: `app.db-password=hunter2-secret` và `app.region=hanoi`. **Cả hai** đều hiện `******`. Từ Spring Boot 3, `show-values` mặc định là `never`: mọi giá trị đều bị che, không chỉ những khóa có chữ "password". Muốn xem, đặt `management.endpoint.env.show-values=when-authorized` kèm vai trò, và đặt endpoint sau Spring Security.

**Cổng riêng cho actuator.** `management.server.port=8081` đưa mọi endpoint actuator sang cổng khác cổng ứng dụng. Tách cổng tự nó **không** chặn ai: mọi pod trong cluster vẫn gọi tới được, và Service, Ingress hay `hostNetwork` có thể đưa nó ra ngoài. Cổng này chỉ an toàn khi không được đưa vào Service hay Ingress công khai, có NetworkPolicy chỉ cho Kubernetes và Prometheus gọi vào, hoặc khi đặt `management.server.address` về địa chỉ nội bộ. Cách này đơn giản hơn viết quy tắc Spring Security cho từng endpoint.

<span id="13-endpoint-actuator-tuy-chinh"></span>

**Endpoint của riêng bạn.** `@Endpoint(id = "feature-flags")` với method `@ReadOperation` tạo `/actuator/feature-flags`, đi theo cùng cơ chế mở endpoint và bảo mật. Bản thân Boot có endpoint `sbom`, trả danh sách thư viện (Software Bill of Materials) để quét lỗ hổng.

## 3. Health: liveness khác readiness

<span id="12-health-indicator-tuy-chinh"></span>
<span id="khi-dung-va-quy-tac-thiet-ke-health-check"></span>
<span id="so-sanh-va-trade-off"></span>
<span id="production-note"></span>
<span id="6-kubernetes-probe-va-graceful-shutdown"></span>
<span id="61-what-how-why-components"></span>
<span id="62-cau-hinh-probe"></span>

Kubernetes hỏi hai câu khác nhau, và phản ứng khác nhau:

| Probe | Câu hỏi | Trả lời "không" thì Kubernetes làm gì |
|---|---|---|
| Liveness | Tiến trình có bị kẹt không, có cần khởi động lại không? | **Giết container và khởi động lại** |
| Readiness | Lúc này có nên gửi request tới pod này không? | Bỏ pod khỏi danh sách nhận traffic, giữ pod chạy |

Spring Boot gom các kiểm tra vào `/actuator/health` (mỗi kiểm tra là một `HealthIndicator`). Lab B18 bật hiện các thành phần và thêm một kiểm tra tự viết cho dịch vụ thanh toán:

| Tình huống | `/actuator/health` | `/actuator/health/liveness` | `/actuator/health/readiness` |
|---|---|---|---|
| Mọi thứ ổn; thành phần: `db`, `diskSpace`, `ping`, `ssl`, `livenessState`, `readinessState`, `paymentHealth` | 200 UP | 200 UP | 200 UP |
| Kiểm tra thanh toán báo DOWN | **503 DOWN** | **200 UP** | **200 UP** |
| Như trên, nhưng nhóm readiness có thêm `paymentHealth` | | 200 UP | **503 DOWN** |

Dòng hai là mặc định đúng, và là lý do phải tách hai probe. Nhóm liveness và readiness mặc định chỉ chứa trạng thái của chính ứng dụng (`livenessState`, `readinessState`), không chứa kiểm tra database hay dịch vụ ngoài. Nếu trỏ liveness probe vào `/actuator/health` tổng, thì khi dịch vụ thanh toán sập, **mọi pod** cùng trả 503, Kubernetes khởi động lại tất cả, mà khởi động lại không chữa được dịch vụ bên ngoài. Kết quả là một sự cố nhỏ thành sự cố toàn hệ thống.

Quy tắc thiết kế:

- **Liveness:** không bao giờ phụ thuộc thứ gì bên ngoài tiến trình. Dùng `/actuator/health/liveness`.
- **Readiness:** chỉ thêm kiểm tra cho thứ mà thiếu nó pod **này** không phục vụ được gì (dòng ba của bảng), qua `management.endpoint.health.group.readiness.include`. Nếu mọi pod đều phụ thuộc cùng một database, đưa database vào readiness nghĩa là database sập thì mọi pod rời khỏi load balancer, và người dùng nhận lỗi kết nối thay vì một trang lỗi có nghĩa. Thường tốt hơn là để pod nhận request và trả lỗi rõ ràng.
- **Kiểm tra phải nhanh và rẻ:** probe chạy vài giây một lần trên mọi pod. Một `HealthIndicator` gọi API chậm làm probe hết thời gian chờ.
- **Khởi động chậm:** readiness tự trả "chưa sẵn sàng" cho tới khi context khởi động xong; nếu khởi động lâu hơn `initialDelaySeconds + failureThreshold × periodSeconds` của liveness, thêm `startupProbe`.

```yaml
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 8081 }
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 8081 }
  periodSeconds: 5
  failureThreshold: 2
```

Chi tiết từng thành phần (`show-details`, `show-components`) mặc định là `never`: lab B18 không thấy lý do `timeout` của kiểm tra thanh toán trong body. Bật `when-authorized` để người vận hành xem được mà người ngoài không thấy.

## 4. Metrics với Micrometer và Prometheus

<span id="2-micrometer-va-prometheus"></span>
<span id="what-how-why-components_1"></span>
<span id="21-dependency"></span>
<span id="observability"></span>

Spring Boot đo sẵn request HTTP, JVM (heap, GC, thread), pool kết nối HikariCP, executor, cache. Thêm `micrometer-registry-prometheus` và mở endpoint `prometheus` thì Prometheus đọc được tất cả qua `/actuator/prometheus`. Cơ chế của Micrometer (meter, tag, percentile) và cách đọc sai p95 đã có số đo ở bài [Observability trong Java](../java/core/observability.md). Mục này nói về những gì Spring Boot sinh ra.

### 4.1 Tag theo mẫu URL, không theo giá trị

Lab B18 gọi `/orders/1` tới `/orders/50`. Prometheus chỉ có **một** chuỗi `http_server_requests_seconds_count`, với tag `uri="/orders/{id}"`: Spring Boot dùng mẫu URL trong `@GetMapping`, không dùng URL thật. Nhờ vậy 50 hay 50 triệu đơn hàng vẫn là một chuỗi.

### 4.2 Một tag theo ID là một chuỗi theo ID

<span id="22-metric-nghiep-vu-tuy-chinh"></span>
<span id="23-timed-counted-qua-aop"></span>

Lab B18 có endpoint đếm lượt xem bằng `registry.counter("orders.viewed", "order", id)`, tức tag theo mã đơn. Gọi với 1 000 mã khác nhau: Prometheus có **1 000** chuỗi `orders_viewed_total`, và output của `/actuator/prometheus` nặng 53 KB. (Lần chạy có histogram nhưng không có tag theo mã đơn nặng khoảng 25 KB; hai lần chạy khác nhau ở hai chỗ, nên con số này chỉ cho thấy độ lớn, không phải phần chênh của riêng tag.) Mỗi chuỗi Prometheus giữ trong bộ nhớ và trên đĩa; tag theo user ID, order ID hay email nhanh chóng tạo hàng triệu chuỗi, làm Prometheus chậm rồi sập. Quy tắc: giá trị tag phải thuộc một tập nhỏ, biết trước (trạng thái, loại thanh toán, mã lỗi). ID cụ thể thuộc về log và trace.

```java
// đúng: tag có ít giá trị
registry.counter("payments", "method", p.method(), "outcome", ok ? "success" : "declined").increment();
// sai: một chuỗi cho mỗi khách hàng
registry.counter("payments", "customer", p.customerId()).increment();
```

`@Timed` và `@Counted` đo một method mà không cần viết code đếm, nhưng là AOP: cần bean proxy và không có tác dụng khi gọi qua `this` ([Spring AOP](spring_aop.md)).

### 4.3 Percentile gộp nhiều instance cần histogram

<span id="24-prometheus-grafana-setup"></span>
<span id="25-alerting-rules"></span>
<span id="khi-dung-so-sanh-va-trade-off"></span>
<span id="production-note_1"></span>

Mặc định Spring Boot chỉ xuất số đếm, tổng thời gian và giá trị lớn nhất của request. Lab B18: **0** dòng `_bucket` cho `/orders/{id}`. Không có bucket thì Prometheus không tính được p95 cho **cả hệ thống**. Lấy trung bình p95 của từng instance là sai, và bài Observability có ví dụ số cho thấy sai thế nào. Bật `management.metrics.distribution.percentiles-histogram.http.server.requests=true`: lab B18 có **69** dòng bucket cho một mẫu URL. Giờ thì `histogram_quantile(0.95, sum by (le) (rate(http_server_requests_seconds_bucket[5m])))` tính đúng p95 gộp. Đổi lại, mỗi chuỗi request nhân thêm khoảng 70 chuỗi bucket, nên chỉ bật cho metric cần percentile, và giữ tag ít giá trị (mục 4.2).

Vài cảnh báo nên có từ ngày đầu (PromQL, cần chỉnh ngưỡng theo hệ thống):

| Cảnh báo | Biểu thức gợi ý |
|---|---|
| Tỉ lệ lỗi 5xx cao | `sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m])) / sum(rate(http_server_requests_seconds_count[5m])) > 0.02` |
| p95 chậm | `histogram_quantile(0.95, sum by (le) (rate(http_server_requests_seconds_bucket[5m]))) > 0.5` |
| Pool kết nối cạn | `hikaricp_connections_pending > 0` kéo dài vài phút |
| Heap gần đầy sau GC | `jvm_memory_used_bytes{area="heap"} / jvm_memory_max_bytes{area="heap"} > 0.9` |

## 5. Tracing: theo một request qua nhiều service

<span id="3-opentelemetry-tracing"></span>
<span id="what-how-why-components_2"></span>
<span id="31-auto-configuration-tren-spring-boot-35"></span>
<span id="32-span-tuy-chinh"></span>
<span id="33-context-propagation"></span>
<span id="so-sanh-khi-dung-va-trade-off"></span>
<span id="production-note_2"></span>

Metric cho biết "p95 tăng"; trace cho biết request **nào** chậm và chậm ở chặng nào (database, service khác, hàng đợi). Spring Boot dùng Micrometer Observation: mỗi request HTTP, lời gọi `RestClient`, truy vấn JDBC tạo một span, và trace ID được truyền sang service sau qua header `traceparent`. Thêm `micrometer-tracing-bridge-otel` cùng exporter (OTLP, Zipkin) là gửi được trace đi.

Ba mặc định quan trọng:

- **Chỉ 10% request được lấy mẫu** (tài liệu Spring Boot; lab J44 của topic Java đo đúng tỉ lệ này). Đặt `management.tracing.sampling.probability` theo lưu lượng và chi phí lưu trữ.
- **Trace ID có trong log** khi có tracing, nên từ một dòng log lỗi tìm được cả trace.
- **Context không tự đi qua thread.** Executor thường, `CompletableFuture` và virtual thread tự tạo đều làm mất trace context (lab J44). Dùng executor do Spring quản lý kèm context propagation (`ContextExecutorService`, hoặc `TaskDecorator` như mục 3.3 bài [Scheduling & Async](springboot_scheduling.md)).

Phần này không có số đo riêng trong lab Spring Boot; cơ chế và số đo nằm ở bài [Observability trong Java](../java/core/observability.md) mục 6–8.

## 6. Graceful shutdown: deploy không mất request

<span id="63-graceful-shutdown"></span>
<span id="khi-dung-loi-thuong-gap-trade-off-va-production-note"></span>
<span id="reliability"></span>

Mỗi lần deploy, pod cũ nhận `SIGTERM`. Lab B19 mô phỏng đúng lúc đó: một request mất 2 giây đang chạy, 300 ms sau thì context đóng, 300 ms sau nữa có một request mới tới:

| Cấu hình | Request đang chạy | `close()` mất | Request mới trong lúc tắt |
|---|---|---|---|
| Mặc định (graceful) | **Hoàn thành, 200** | 1814 ms | Bị từ chối ngay (`ConnectException`) |
| `server.shutdown=immediate` | Bị cắt (`IOException`) | 24 ms | Bị từ chối ngay |
| Graceful, `spring.lifecycle.timeout-per-shutdown-phase=1s` | Bị cắt (`IOException`) ở mốc **1002 ms** sau khi `close()` bắt đầu | 1007 ms | Bị từ chối ngay |

Hai dòng đầu lấy từ lần chạy r8; dòng ba từ r9, khi lab đã ghi lại thời điểm request kết thúc và gửi request bằng POST. Ở r8, request là GET và client HTTP của JDK báo `ConnectException` cho ca này: khi server đóng kết nối, client tự gửi lại GET (method idempotent) trên kết nối mới và bị từ chối, nên lỗi thật bị che (suy luận từ việc đổi sang POST làm lỗi thành `IOException`). Trong cả ba ca, trạng thái readiness chuyển sang `REFUSING_TRAFFIC` ngay lúc `close()` bắt đầu (lab B19 ghi lại sự kiện này).

Từ Spring Boot 3.4, graceful shutdown bật mặc định cho Tomcat, Jetty và Reactor Netty. Khi tắt, server ngừng nhận kết nối mới, chờ request đang chạy xong, tối đa `spring.lifecycle.timeout-per-shutdown-phase` (mặc định 30 giây), rồi mới đóng hẳn. Đây cũng là pha mà job `@Scheduled` đang chạy được chờ (mục 4 bài [Scheduling & Async](springboot_scheduling.md)).

**Vẫn có thể mất request vì Kubernetes.** Khi pod bị xóa, hai việc diễn ra **song song**: kubelet gửi `SIGTERM` cho container, còn control plane gỡ pod khỏi danh sách endpoint của Service. Load balancer và kube-proxy trên các node cần một lúc mới cập nhật. Nếu ứng dụng đóng cổng trước khi chúng cập nhật xong, request mới vẫn được gửi tới và nhận lỗi kết nối, đúng như cột cuối của bảng. Cách thường dùng là thêm `preStop` chờ vài giây để danh sách endpoint kịp cập nhật trước khi `SIGTERM` tới (suy luận từ tài liệu Pod lifecycle của Kubernetes, lab không chạy Kubernetes):

```yaml
spec:
  terminationGracePeriodSeconds: 45          # lớn hơn preStop + timeout-per-shutdown-phase
  containers:
    - name: app
      lifecycle:
        preStop:
          sleep: { seconds: 10 }             # chờ endpoint được gỡ khỏi load balancer
```

`terminationGracePeriodSeconds` (mặc định 30 giây) tính **cả** thời gian `preStop`; hết hạn thì Kubernetes gửi `SIGKILL` dù ứng dụng đang tắt dở.

## 7. Đóng gói: jar có layer và ảnh container

<span id="5-docker-layered-jar"></span>
<span id="51-what-how-why-components"></span>
<span id="52-build-layered-jar"></span>
<span id="53-dockerfile"></span>
<span id="54-cache-build-va-supply-chain"></span>
<span id="so-sanh-va-trade-off_1"></span>
<span id="khi-dung-va-production-note_1"></span>
<span id="deployment"></span>

`spring-boot-maven-plugin` đóng gói ứng dụng thành **một** file jar chứa mọi thư viện (executable jar). Lab B20 với ứng dụng nhỏ (Spring MVC, Actuator, JPA, H2, Prometheus): jar nặng 57,7 MB. Jar này chia sẵn bốn **layer**, theo thứ tự thay đổi từ ít tới nhiều:

| Layer | Kích thước (lab B20) | Đổi khi nào |
|---|---|---|
| `dependencies` | 56 292 KB | Khi nâng phiên bản thư viện |
| `spring-boot-loader` | 700 KB | Khi nâng Spring Boot |
| `snapshot-dependencies` | 4 KB | Khi thư viện SNAPSHOT đổi |
| `application` | **136 KB** | Mỗi lần sửa code |

Copy cả jar vào một layer Docker thì mỗi lần sửa một dòng code phải đẩy lại 57 MB. Tách theo layer thì lần build sau chỉ layer `application` (136 KB) đổi; registry và node đã có sẵn 56 MB thư viện.

```dockerfile
FROM eclipse-temurin:21-jre AS builder
WORKDIR /builder
COPY target/app.jar app.jar
RUN java -Djarmode=tools -jar app.jar extract --layers --launcher --destination extracted

FROM eclipse-temurin:21-jre
RUN useradd --system --uid 1001 app
USER app
WORKDIR /application
COPY --from=builder /builder/extracted/dependencies/ ./
COPY --from=builder /builder/extracted/spring-boot-loader/ ./
COPY --from=builder /builder/extracted/snapshot-dependencies/ ./
COPY --from=builder /builder/extracted/application/ ./
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
```

Ba thói quen cho ảnh production: chạy bằng user không phải root; ghim ảnh nền theo digest để build lặp lại được; quét thư viện bằng SBOM (endpoint `sbom` hoặc khi build). Cloud Native Buildpacks (`mvn spring-boot:build-image`) làm sẵn việc tách layer mà không cần Dockerfile. JVM trong container tự chọn GC và heap theo giới hạn CPU và RAM: với 1 CPU hoặc dưới khoảng 1,8 GB RAM, JVM chọn Serial GC, và heap mặc định chỉ bằng 25% giới hạn RAM (lab J0, bài [GC](../java/jvm/gc.md#3-cac-collector-trong-jdk-21-va-jvm-tu-chon-cai-nao)).

## 8. Khởi động nhanh hơn: CDS, AOT cache, native image

<span id="84-cds-va-aot-cache-tren-jvm"></span>
<span id="performance"></span>

Mỗi lần khởi động, JVM đọc, kiểm tra và nạp hàng nghìn class. **CDS** (Class Data Sharing) lưu kết quả nạp class vào một file archive; lần sau JVM ánh xạ thẳng file đó vào bộ nhớ. Spring Boot hỗ trợ một "lần chạy huấn luyện": chạy ứng dụng tới khi context khởi động xong rồi thoát (`-Dspring.context.exit=onRefresh`), ghi archive, và dùng archive đó cho các lần sau. Lab B20 đo 5 lần mỗi cách (thời gian thực của cả tiến trình, tới khi context web khởi động xong, trung vị):

| Cách chạy | Thời gian khởi động (trung vị) | Class nạp từ archive / tổng |
|---|---|---|
| `java -jar app.jar` (fat jar) | 1 859 ms | |
| Jar đã giải nén (`extract`) | 1 722 ms | 1 279 / 12 948 (chỉ class của JDK có sẵn trong CDS mặc định) |
| Jar đã giải nén + archive CDS | **1 022 ms** | **12 234 / 12 770** |
| Fat jar + cùng archive | 1 972 ms | 1 282 / 13 097: JVM báo `Unable to use shared archive` |

Đọc bảng:

- CDS giảm khoảng 40% thời gian khởi động của ứng dụng này. Archive nặng 76 MB, và phải tạo lại mỗi khi đổi code hoặc đổi bản JDK.
- Archive **chỉ có tác dụng với jar đã giải nén**, đúng như tài liệu Spring Boot ghi. Dùng với fat jar thì JVM không dùng được archive và chạy như không có nó.
- Bản thân việc giải nén không nhanh hơn rõ rệt trong lab (1722 ms so với 1859 ms, cùng cỡ dao động giữa các lần đo); lợi ích chính của nó là mở đường cho CDS và tách layer.

```bash
java -Djarmode=tools -jar app.jar extract --destination application
cd application
java -XX:ArchiveClassesAtExit=app.jsa -Dspring.context.exit=onRefresh -jar app.jar     # lần chạy huấn luyện, lúc build ảnh
java -XX:SharedArchiveFile=app.jsa -jar app.jar                                         # production
```

**AOT cache** (JEP 483, Java 24 trở lên) là bản kế nhiệm của CDS: ngoài class đã nạp còn lưu class đã liên kết sẵn. Spring Boot 4.2 hỗ trợ nó cho Java 25 trở lên (`-XX:AOTCacheOutput=app.aot` khi huấn luyện, `-XX:AOTCache=app.aot` khi chạy). Lab ghim Java 21 nên chưa đo AOT cache.

<span id="4-graalvm-native-image"></span>
<span id="41-what-how-why-components"></span>
<span id="42-build-setup"></span>
<span id="43-reflection-hints"></span>
<span id="44-kiem-thu-native-image"></span>
<span id="45-native-so-voi-jvm-so-sanh-va-trade-off"></span>
<span id="khi-dung-va-production-note"></span>

**Native image** (GraalVM) biên dịch trước cả ứng dụng thành file chạy được, không cần JVM. Lab J39 của topic Java: chương trình nhỏ khởi động trong 1–5 ms so với 41–46 ms trên JVM, RAM đỉnh khoảng 9 MB so với 41 MB. Đổi lại, build tốn hàng chục giây và hơn 1 GB RAM, không có JIT nên thông lượng khi chạy lâu có thể thấp hơn, và mọi reflection phải khai báo trước. Spring Boot làm phần lớn việc khai báo qua bước xử lý AOT. Khi nào chọn cái nào:

| Nhu cầu | Lựa chọn |
|---|---|
| Service chạy lâu, ưu tiên thông lượng | JVM, thêm CDS hoặc AOT cache nếu cần khởi động nhanh hơn |
| Scale từ 0 (serverless), khởi động phải tính bằng mili giây | Native image |
| Chưa chắc | Bắt đầu với CDS: không đổi code, không đổi cách chạy |

Chi tiết và bẫy "native nhưng vẫn cần JVM" (fallback image) nằm ở bài [GraalVM native image](../java/modern/graalvm_native.md#4-cai-bay-ban-build-native-nhung-van-can-jvm).

## 9. JVM, thread và pool trong production

<span id="8-tuning-jvm-va-hikaricp"></span>
<span id="81-what-how-why-jvm-trong-container"></span>
<span id="82-components-tuning-hikaricp"></span>
<span id="83-metric-hikaricp-trong-prometheus"></span>
<span id="85-khi-dung-so-sanh-va-trade-off"></span>
<span id="7-virtual-thread-spring-boot-32"></span>
<span id="71-what-how-why-bat-virtual-thread"></span>
<span id="72-cach-blocking-io-thay-oi"></span>
<span id="73-components-va-gioi-han-can-giu"></span>
<span id="74-pinning-theo-phien-ban-jdk"></span>
<span id="75-virtual-thread-so-voi-reactive-so-sanh-va-trade-off"></span>
<span id="khi-dung-va-production-note_2"></span>

Các con số quyết định ứng dụng chịu tải được bao nhiêu đã có số đo ở các bài khác. Bảng này gom lại để kiểm trước khi lên production:

| Thứ cần kiểm | Mặc định | Số đo và bài liên quan |
|---|---|---|
| Thread Tomcat | 200 thread, hàng đợi kết nối 100 | Lab B9, [Spring Boot Web](springboot_web.md) |
| Virtual thread (`spring.threads.virtual.enabled`) | Tắt | Bật thì `server.tomcat.threads.max` bị bỏ qua, chỗ nghẽn dời sang pool database (lab B9) |
| Pool kết nối HikariCP | 10 kết nối, chờ tối đa 30 giây | Lab B11, [Spring Boot Data](springboot_data.md) |
| Virtual thread bị ghim trong `synchronized` (JDK 21) | | Lab J5, [Virtual threads](../java/modern/virtual_threads.md) |
| GC và heap trong container | Serial GC khi 1 CPU, heap 25% RAM | Lab J0, [GC](../java/jvm/gc.md) |

Hai nguyên tắc: đặt `-XX:MaxRAMPercentage` (thường 70–75%) thay vì để heap 25%, chừa phần còn lại cho metaspace, thread stack và bộ đệm ngoài heap; và theo dõi `hikaricp_connections_pending`, vì pool cạn là nguyên nhân hay gặp nhất của độ trễ tăng vọt dưới tải.

## 10. Vì sao thiết kế như vậy

<span id="summary-spring-boot-production-stack"></span>

| Quyết định | Lý do của người thiết kế | Cái giá bạn trả |
|---|---|---|
| Chỉ mở `health` | Endpoint khác lộ cấu hình, heap, thread | Phải chủ động mở `prometheus`, `info` |
| Che mọi giá trị của `env` | Không đoán được khóa nào là bí mật | Gỡ lỗi cấu hình khó hơn |
| Liveness/readiness không chứa kiểm tra ngoài | Lỗi bên ngoài không chữa được bằng khởi động lại | Phải tự quyết thêm kiểm tra nào vào readiness |
| Tag HTTP theo mẫu URL | Giữ số chuỗi nhỏ | Muốn theo dõi một ID cụ thể phải dùng log hoặc trace |
| Không xuất histogram mặc định | Mỗi histogram nhân số chuỗi lên hàng chục lần | Không tính được percentile gộp nếu không bật |
| Graceful shutdown mặc định, giới hạn 30 giây | Deploy không cắt request đang chạy | Tắt ứng dụng chậm hơn; phải chỉnh `terminationGracePeriodSeconds` |
| CDS cần jar giải nén và lần chạy huấn luyện | Archive gắn với đúng đường dẫn class đã ghi | Thêm bước trong pipeline build; archive 76 MB |

## 11. Bảng chẩn đoán

<span id="86-production-checklist-ghi-chu-van-hanh"></span>
<span id="security"></span>

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Database (hay dịch vụ ngoài) chập chờn, mọi pod cùng bị khởi động lại | Liveness probe trỏ vào `/actuator/health` tổng | Đổi sang `/actuator/health/liveness` |
| Pod bị khởi động lại liên tục khi mới deploy | Khởi động lâu hơn khoảng chờ của liveness | Thêm `startupProbe`, hoặc rút ngắn thời gian khởi động (CDS) |
| Prometheus chậm, tốn bộ nhớ, scrape hết thời gian chờ | Tag có quá nhiều giá trị (ID, email) | Đếm chuỗi theo tên metric; bỏ tag theo ID |
| Không vẽ được p95 cho cả service | Chưa bật histogram | `percentiles-histogram` cho metric cần percentile |
| Log lỗi có trace ID nhưng không tìm thấy trace | Chỉ 10% được lấy mẫu | Tăng `sampling.probability` hoặc lấy mẫu theo lỗi ở collector |
| Mỗi lần deploy có vài lỗi 502/connection refused | Pod đóng cổng trước khi load balancer gỡ nó | Thêm `preStop`; kiểm `terminationGracePeriodSeconds` |
| Deploy chậm thêm đúng 30 giây | Request hoặc job dài giữ pha shutdown | Request nào dài; job có tôn trọng interrupt không |
| Thêm CDS mà khởi động không nhanh hơn | Chạy fat jar thay vì jar giải nén, hoặc archive cũ | Log có `Unable to use shared archive` không |
| OOMKilled dù heap chưa đầy | Bộ nhớ ngoài heap (thread, metaspace) vượt giới hạn container | `MaxRAMPercentage`, số thread |

**Checklist trước khi lên production:** liveness và readiness trỏ vào đúng nhóm; actuator ở cổng riêng hoặc sau Security, chỉ mở endpoint cần thiết; metric không có tag theo ID; histogram cho metric cần percentile; cảnh báo cho tỉ lệ lỗi, p95, pool kết nối; `preStop` và `terminationGracePeriodSeconds` đủ dài; ảnh container tách layer, chạy bằng user không phải root; cân nhắc CDS nếu thời gian khởi động quan trọng.

## 12. Tự kiểm tra kiểu Feynman

1. Giải thích cho người mới vì sao liveness probe không nên kiểm tra database.
2. Endpoint `/orders/{id}` được gọi với một triệu mã đơn khác nhau. Prometheus có bao nhiêu chuỗi `http_server_requests_seconds_count` cho nó, và vì sao?
3. Vì sao không thể tính p95 của cả hệ thống từ p95 của từng instance, và cần bật gì để tính được?
4. Ứng dụng đã bật graceful shutdown mà mỗi lần deploy vẫn có vài request lỗi kết nối. Giải thích dòng thời gian và cách sửa.
5. Vì sao archive CDS không giúp gì khi chạy `java -jar app.jar`?
6. **Dự đoán (chưa chạy trong lab):** lab B19, nhưng request đang chạy mất 40 giây với cấu hình mặc định. `close()` mất bao lâu, và request kết thúc ra sao?
7. **Phát biểu sai:** "`/actuator/env` chỉ che những thuộc tính có tên chứa password hay secret." Sửa lại cho đúng với Spring Boot 4.2.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B18, ca kiểm tra thanh toán báo DOWN, nhưng Kubernetes dùng `/actuator/health` cho cả liveness lẫn readiness. Chuyện gì xảy ra với 6 pod của service?

**Sai câu nào thì đọc lại:** câu 1, 8 → mục 3; câu 2 → mục 4.1, 4.2; câu 3 → mục 4.3; câu 4, 6 → mục 6; câu 5 → mục 8; câu 7 → mục 2.

??? note "Đáp án"
    1. Liveness trả "không" thì Kubernetes giết và khởi động lại container. Database sập không chữa được bằng khởi động lại ứng dụng; nếu liveness kiểm database thì mọi pod cùng bị khởi động lại, thêm tải khởi động vào đúng lúc hệ thống đang yếu. Lab B18: kiểm tra phụ thuộc báo DOWN làm `/actuator/health` thành 503, còn nhóm liveness mặc định vẫn 200. (Đã đo phần Spring Boot; phản ứng của Kubernetes theo tài liệu probe.)
    2. Một chuỗi (cho mỗi tổ hợp method, status, outcome). Spring Boot gắn tag `uri` theo mẫu `/orders/{id}`, không theo URL thật. Lab B18: 50 mã đơn, 1 chuỗi. (Đã đo.)
    3. Percentile không cộng hay lấy trung bình được: p95 của hai instance không nói gì về p95 của toàn bộ request. Cần histogram (các bucket đếm request theo khoảng thời gian) để cộng bucket của mọi instance rồi mới tính percentile. Lab B18: mặc định 0 dòng bucket; bật `percentiles-histogram` thì 69 dòng. (Đã đo phần bucket; phần trung bình p95 sai có số đo ở bài Observability của Java.)
    4. Lúc pod bị xóa, `SIGTERM` tới ứng dụng song song với việc gỡ pod khỏi endpoint của Service. Ứng dụng ngừng nhận kết nối ngay, trong khi load balancer chưa cập nhật nên vẫn gửi request tới và nhận lỗi kết nối. Lab B19: request mới trong lúc tắt bị từ chối ngay (`ConnectException`). Sửa bằng `preStop` chờ vài giây, và `terminationGracePeriodSeconds` đủ dài. (Phần ứng dụng đã đo; phần Kubernetes suy luận từ tài liệu Pod lifecycle.)
    5. Archive ghi lại class theo đúng đường dẫn classpath lúc huấn luyện (jar đã giải nén cùng thư mục `lib/`). Fat jar nạp thư viện từ jar lồng bên trong qua class loader riêng, không khớp với archive. Lab B20: JVM báo `Unable to use shared archive`, chỉ 1 282 class từ archive, khởi động 1 972 ms; với jar giải nén là 12 234 class và 1 022 ms. (Đã đo.)
    6. Suy luận, chưa đo: `close()` mất khoảng 30 giây (giới hạn mặc định của pha shutdown), rồi server bị đóng hẳn và request bị cắt. Lab B19 đo đúng hành vi này với giới hạn 1 giây: request bị cắt ở mốc 1002 ms sau khi `close()` bắt đầu, `close()` mất 1007 ms (r9).
    7. Từ Spring Boot 3, `show-values` mặc định là `never`: **mọi** giá trị bị thay bằng `******`. Lab B18: cả `app.db-password` lẫn `app.region=hanoi` đều bị che. (Đã đo.)
    8. Suy luận, chưa đo: cả 6 pod trả 503. Readiness thất bại nên cả 6 bị gỡ khỏi load balancer, người dùng không vào được service nào; liveness thất bại nên Kubernetes khởi động lại cả 6, liên tục, cho tới khi dịch vụ thanh toán phục hồi. Lab B18 cho thấy `/actuator/health` thành 503 khi một kiểm tra phụ thuộc báo DOWN.

**Sau khi đối chiếu:** nếu sai câu 1, 4 hoặc 8, hãy vẽ dòng thời gian của một lần deploy và một lần dịch vụ ngoài sập: Kubernetes hỏi gì, ứng dụng trả lời gì, và Kubernetes làm gì với câu trả lời đó.

## 13. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B18,B19,B20
```

Kết quả chính (r8): chỉ `health` được mở, probe có sẵn ngoài Kubernetes; kiểm tra phụ thuộc báo DOWN làm health tổng thành 503 nhưng liveness và readiness vẫn 200; `env` che cả giá trị thường; 50 mã đơn thành 1 chuỗi metric, 1 000 mã đơn làm tag thành 1 000 chuỗi; không có bucket histogram nếu không bật; graceful shutdown chờ request 2 giây chạy xong, `immediate` cắt ngay; layer `application` chỉ 136 KB trong jar 57,7 MB; CDS đưa khởi động từ 1 722 ms xuống 1 022 ms với jar giải nén và không có tác dụng với fat jar. Thử thêm: câu 6 và 8 ở mục 12.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7:** probe liveness/readiness chỉ tự bật khi phát hiện chạy trên Kubernetes (hoặc đặt `management.endpoint.health.probes.enabled=true`); graceful shutdown phải bật bằng `server.shutdown=graceful` (mặc định là `immediate`); `/actuator/env` che theo tên khóa (chứa `password`, `secret`, `key`...); tracing dùng Spring Cloud Sleuth.
    - **Boot 3.0–3.5:** Micrometer Tracing thay Sleuth; `/actuator/env` che mọi giá trị (`show-values` mặc định `never`) từ 3.0; hỗ trợ CDS qua `-Djarmode=tools` từ 3.3; từ 3.4 graceful shutdown bật mặc định.
    - **Boot 4:** module actuator tách nhỏ (`spring-boot-health`, `spring-boot-micrometer-metrics`...), `HealthIndicator` chuyển sang package `org.springframework.boot.health.contributor`; các nhóm probe liveness/readiness được bật tự động ở mọi nơi (lab B18 đo ngoài Kubernetes); AOT cache cho Java 25 trở lên.

## Học tiếp

<span id="ghi-chu-phien-ban-va-nguon-kiem-chung"></span>

- [Observability trong Java](../java/core/observability.md): Micrometer, percentile, trace và lấy mẫu, có số đo.
- [Spring Cloud](spring_cloud.md): cấu hình tập trung, gọi service khác, load balancing phía client.
- [GraalVM native image](../java/modern/graalvm_native.md): native image và bẫy fallback.
