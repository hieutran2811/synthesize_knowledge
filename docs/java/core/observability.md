---
title: "Observability – Micrometer, Prometheus, OpenTelemetry"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Micrometer 1.18.1 (registry Prometheus), Micrometer Tracing 1.8.1, OpenTelemetry Java SDK 1.68.0, các bản Spring Boot 4.2.1 quản lý; W3C Trace Context; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J44; khung \"Java 11 khác gì\""
source_count: 22
---

# Observability – Micrometer, Prometheus, OpenTelemetry

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Logging](logging.md), [Concurrency nâng cao](concurrency_advanced.md) · Học tiếp: [Performance tuning](performance_tuning.md), [Messaging](messaging.md).

**Bài này dành cho ai:** người thêm metric và trace vào service Spring, đọc dashboard Grafana để quyết định có sự cố hay không, và muốn biết những con số trên dashboard **có nghĩa là gì và không có nghĩa là gì**.

**Học xong bạn làm được:**

1. Chọn đúng loại meter, đặt tag không làm nổ số time series, và đọc tên metric phía Prometheus.
2. Giải thích vì sao không được lấy trung bình các p95, và cấu hình histogram để tính được p95 của cả cụm.
3. Theo vết một request qua nhiều thread và nhiều service, và biết khi nào trace bị đứt hay bị bỏ do lấy mẫu.

Nguồn: [Micrometer: naming](https://docs.micrometer.io/micrometer/reference/concepts/naming.html), [histograms and percentiles](https://docs.micrometer.io/micrometer/reference/concepts/histogram-quantiles.html), [meter filters](https://docs.micrometer.io/micrometer/reference/concepts/meter-filters.html); [Prometheus: naming](https://prometheus.io/docs/practices/naming/), [histograms and summaries](https://prometheus.io/docs/practices/histograms/); [OpenTelemetry: sampling](https://opentelemetry.io/docs/concepts/sampling/), [Java API](https://opentelemetry.io/docs/languages/java/api/); [W3C Trace Context](https://github.com/w3c/trace-context/blob/main/spec/20-http_request_header_format.md); [Spring Boot: tracing](https://docs.spring.io/spring-boot/reference/actuator/tracing.html). Số đo lấy từ lab **J44** (`docs/java/labs/c3app/src/main/java/lab/ObsLab.java`), lần chạy `t11-lab-2026-12-26-r27`: Micrometer và OpenTelemetry SDK chạy trong một JVM, không có Prometheus server hay backend trace.

<span id="1-observability-overview"></span>
<span id="what-observability-la-gi"></span>
<span id="how-kien-truc"></span>

## 1. Ba loại tín hiệu, ba câu hỏi

| Tín hiệu | Trả lời câu hỏi | Rẻ hay đắt | Ví dụ |
|---|---|---|---|
| **Metric** | "Có chuyện gì không, và nặng tới đâu?" | Rẻ: vài con số mỗi chuỗi thời gian, không phụ thuộc số request | Số request mỗi giây, tỷ lệ lỗi, p95 độ trễ |
| **Trace** | "Request *này* chậm ở chặng nào?" | Đắt theo số request, nên thường lấy mẫu | Một request đi qua API, DB, Kafka |
| **Log** | "Chính xác chuyện gì đã xảy ra?" | Đắt theo dung lượng | Stack trace, giá trị lúc lỗi ([Logging](logging.md)) |

Quy trình điển hình: metric báo động (p95 tăng), trace chỉ ra chặng chậm (một query DB), log của chặng đó cho chi tiết. Ba tín hiệu nối với nhau nhờ **trace id** có trong cả trace lẫn log (MDC), và trong exemplar của metric nếu backend hỗ trợ.

Trong Spring Boot, Actuator cấu hình sẵn Micrometer cho metric và Micrometer Tracing cho trace. Code đo bằng Observation API sinh ra cả hai cùng lúc ([Spring Boot: observability](https://docs.spring.io/spring-boot/reference/actuator/observability.html)).

<span id="2-micrometer-metrics-facade"></span>
<span id="what-micrometer-la-gi"></span>
<span id="how-core-meter-types"></span>

## 2. Micrometer: một API, nhiều backend

Micrometer với metric giống SLF4J với log: code gọi API chung, một `MeterRegistry` chuyển sang định dạng của backend (Prometheus, OTLP, Datadog...).

| Meter | Lưu gì | Dùng cho |
|---|---|---|
| `Counter` | Một số chỉ tăng | Số đơn hàng, số lỗi. Tốc độ (rate) tính phía backend |
| `Gauge` | Giá trị hiện tại, đọc lúc scrape | Kích thước hàng đợi, số kết nối đang mở |
| `Timer` | Số lần, tổng thời gian, giá trị lớn nhất, tùy chọn histogram | Độ trễ của request, query |
| `DistributionSummary` | Như `Timer` nhưng cho đại lượng không phải thời gian | Kích thước payload |

**Tên phía Prometheus.** Micrometer đặt tên kiểu `http.server.requests` và registry đổi sang quy ước của backend. Lab J44, một `Timer` ghi một lần 25 ms và một `Counter`:

```text
http_server_requests_seconds_count{status="200",uri="/orders"} 1
http_server_requests_seconds_sum{status="200",uri="/orders"} 0.025
http_server_requests_seconds_max{status="200",uri="/orders"} 0.025
orders_created_total 1
```

Dấu chấm thành gạch dưới, timer thêm đơn vị `_seconds` và tách thành `_count`, `_sum`, `_max`; counter thêm `_total` ([Prometheus: naming](https://prometheus.io/docs/practices/naming/)). Mặc định timer **không có** bucket histogram nào: chỉ biết trung bình (`sum / count`) và giá trị lớn nhất, không biết p95 (§4).

<span id="how-tags-dimensions"></span>

## 3. Tag và số chuỗi thời gian

Mỗi tổ hợp giá trị tag khác nhau là **một chuỗi thời gian riêng**, với bộ nhớ riêng trong ứng dụng và trong Prometheus. Lab J44 tạo counter `orders` có tag `userId` cho 100.000 người dùng:

| Cấu hình | Số meter | Heap tăng | Kích thước một lần scrape |
|---|---|---|---|
| Tag `userId` không giới hạn | **100.000** | **63 MB** | **3.309 KB** |
| `MeterFilter.maximumAllowableTags("orders", "userId", 100, deny())` | 100 | (không đáng kể) | 3 KB |

Đó mới là một counter trong một instance. Prometheus scrape mỗi 15–30 giây và lưu mọi chuỗi; mười instance là mười lần. Tag phải có **tập giá trị nhỏ và biết trước**: `status`, `method`, `uri` dạng mẫu (`/orders/{id}`, không phải `/orders/42`), `outcome`. Mã người dùng, mã đơn hàng, email, câu SQL đầy đủ thì **không** bao giờ được làm tag; chúng thuộc về trace và log.

!!! warning "Dễ nhầm"
    "Spring tự lo tag `uri` nên không sợ nổ". Spring MVC dùng mẫu đường dẫn đã khai báo, nhưng request không khớp route nào, hay client tự dựng URL có tham số trong path cho `RestClient` mà không dùng biến URI, vẫn có thể sinh nhiều giá trị. Đặt một `MeterFilter` giới hạn cho các metric HTTP là lưới an toàn rẻ.

Lab J44 còn thử đăng ký `jobs` với tag `status`, rồi lại `jobs` với tag `status` và `region`: Micrometer 1.18 với registry Prometheus **chấp nhận cả hai** (các bản trước 1.13 thì từ chối lần đăng ký thứ hai, xem khung Java 11), và lần scrape có 2 dòng `jobs_total` với bộ nhãn khác nhau. Không có lỗi, nhưng một truy vấn cộng theo `region` sẽ bỏ sót chuỗi không có nhãn đó. Giữ bộ tag của một metric cố định ở mọi chỗ ghi.

<span id="how-spring-boot-actuator-auto-configuration"></span>

## 4. Percentile: con số dễ bị đọc sai nhất

Có hai cách lấy p95:

1. **Tính trong ứng dụng** (`publishPercentiles(0.95)`): mỗi instance tự tính p95 của chính nó rồi xuất ra một con số.
2. **Xuất histogram** (`publishPercentileHistogram()`): mỗi instance xuất số đếm theo từng bucket; backend cộng bucket của mọi instance rồi mới tính p95 ([Micrometer: histograms](https://docs.micrometer.io/micrometer/reference/concepts/histogram-quantiles.html), [Prometheus: histograms](https://prometheus.io/docs/practices/histograms/)).

Lab J44: instance A phục vụ 1.000 request mỗi request 10 ms; instance B phục vụ 100 request mỗi request 1.000 ms.

| Cách tính | p95 |
|---|---|
| p95 của A (tính trong ứng dụng) | 10,0 ms |
| p95 của B (tính trong ứng dụng) | 973,1 ms (giá trị gần đúng của thuật toán) |
| **Trung bình hai p95** (điều dashboard hay làm) | **491,5 ms** |
| p95 của cả 1.100 request | **1.000 ms** (đúng theo cách dựng dữ liệu: 55 request chậm nhất đều 1.000 ms); Micrometer ước lượng 1.006,1 ms |
| Cộng bucket của hai instance rồi đọc | Bucket có cận trên **1.073,7 ms** |

Trung bình hai p95 cho 491 ms, một con số không có request nào thật sự gặp. 5% request chậm nhất trong cả cụm mất khoảng 1 giây. Percentile **không cộng, không trung bình được**. Chỉ histogram mới gộp được qua nhiều instance, với sai số bằng độ rộng của bucket.

Spring Boot bật histogram cho một metric bằng `management.metrics.distribution.percentiles-histogram.http.server.requests=true` ([Spring Boot: metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html)). Cái giá là thêm khoảng vài chục chuỗi cho mỗi tổ hợp tag (lab J44: 60 bucket với khoảng 1 ms–10 s), nên càng phải giữ tag gọn (§3).

<span id="3-prometheus-scraping-alerting"></span>
<span id="how-prometheus-configuration"></span>
<span id="how-promql-prometheus-query-language"></span>
<span id="how-alerting-rules"></span>

## 5. Prometheus: scrape, rate, histogram_quantile

Prometheus **kéo** (scrape) endpoint `/actuator/prometheus` của mỗi instance theo chu kỳ. Ba truy vấn dùng nhiều nhất:

```promql
# Tốc độ request mỗi giây trong 5 phút gần nhất (counter chỉ tăng, rate() lo việc instance khởi động lại)
sum by (uri) (rate(http_server_requests_seconds_count[5m]))

# Tỷ lệ lỗi
sum(rate(http_server_requests_seconds_count{outcome="SERVER_ERROR"}[5m]))
  / sum(rate(http_server_requests_seconds_count[5m]))

# p95 của cả cụm: cộng bucket trước, rồi mới tính quantile
histogram_quantile(0.95, sum by (le) (rate(http_server_requests_seconds_bucket[5m])))
```

Quy tắc cảnh báo nên dựa trên triệu chứng người dùng thấy (tỷ lệ lỗi, p95 vượt mục tiêu trong vài phút liên tục), không dựa trên nguyên nhân (CPU 80%). Nguyên nhân dùng để chẩn đoán sau khi đã có cảnh báo.

<span id="4-distributed-tracing-opentelemetry"></span>
<span id="what-distributed-tracing-la-gi"></span>
<span id="how-opentelemetry-sdk"></span>

## 6. Trace: span, context và `traceparent`

Một **trace** là cây các **span**. Mỗi span là một chặng có thời điểm bắt đầu, kết thúc, thuộc tính và span cha. Mọi span của một request chung một **trace id** 16 byte.

Trong một JVM, span hiện tại nằm trong `Context` của OpenTelemetry, gắn với **thread hiện tại**. Span mới tạo ra lấy span trong `Context` hiện tại làm cha. Giữa các service, context đi theo header **`traceparent`** ([W3C Trace Context](https://github.com/w3c/trace-context/blob/main/spec/20-http_request_header_format.md)). Lab J44 in ra:

```text
traceparent: 00-abd6ae9582b2e2ef9c33289218510b69-c8cea666c6c134be-03
             │  │                                │                └ cờ: 01 = đã lấy mẫu, 02 = trace id sinh ngẫu nhiên (bit này chỉ có ở W3C Trace Context Level 2)
             │  │                                └ span id của span cha (8 byte)
             │  └ trace id (16 byte), trùng với trace id của span trong lab
             └ phiên bản
```

<span id="how-trace-context-propagation"></span>

## 7. Context không tự đi qua thread

Vì `Context` gắn với thread, công việc chuyển sang thread khác sẽ **không** mang theo span cha, trừ khi có ai chuyển hộ. Lab J44 mở một span "request", rồi tạo span con ở các chỗ khác nhau:

| Chỗ tạo span con | Kết quả |
|---|---|
| Cùng thread | Cùng trace |
| `ExecutorService` thường | **Trace mới**: span con mồ côi |
| `CompletableFuture.supplyAsync` (common pool) | **Trace mới** |
| Virtual thread (`newVirtualThreadPerTaskExecutor`) | **Trace mới** |
| `Context.taskWrapping(executor)` | Cùng trace |

Trên dashboard trace, các span mồ côi hiện thành những trace riêng chỉ có một span, nên request nhìn như "nhanh bất thường" vì phần chạy ở thread khác không nằm trong cây. Ba cách xử lý:

- Bọc executor: `Context.taskWrapping(executor)` ([OpenTelemetry Java API](https://opentelemetry.io/docs/languages/java/api/)), hoặc với Micrometer: `ContextExecutorService.wrap(...)` của context-propagation.
- Dùng Java agent của OpenTelemetry: agent tự gắn context vào các executor chuẩn ([Java agent](https://opentelemetry.io/docs/zero-code/java/agent/)). Lab J44 chỉ dùng SDK, không dùng agent.
- Với Spring, `@Async` và scheduler dùng `TaskDecorator`. MDC của log cũng mất theo đúng cách này ([Logging](logging.md)).

<span id="how-custom-spans"></span>

```java
Span span = tracer.spanBuilder("invoice.sign").setAttribute("invoice.type", "VAT").startSpan();
try (Scope scope = span.makeCurrent()) {     // span con tạo trong khối này lấy span này làm cha
    sign(invoice);
} catch (Exception e) {
    span.recordException(e);
    span.setStatus(StatusCode.ERROR);
    throw e;
} finally {
    span.end();                               // quên end() thì span không bao giờ được xuất
}
```

Thuộc tính của span được phép có giá trị đa dạng (mã hóa đơn chẳng hạn), vì trace không tạo chuỗi thời gian như metric. Dữ liệu cá nhân vẫn không nên đưa vào.

## 8. Lấy mẫu: trace nào được giữ

Ghi mọi trace thì tốn kém, nên hệ thống **lấy mẫu**. Quyết định đặt ở span gốc rồi truyền xuống qua cờ trong `traceparent` ([OpenTelemetry: sampling](https://opentelemetry.io/docs/concepts/sampling/)).

| Ai đặt | Mặc định |
|---|---|
| OpenTelemetry SDK (`SdkTracerProvider`) | `ParentBased{root: AlwaysOn}` (lab J44): giữ mọi trace gốc, span con theo span cha |
| Spring Boot | **10%** request ([Spring Boot: tracing](https://docs.spring.io/spring-boot/reference/actuator/tracing.html)), đổi bằng `management.tracing.sampling.probability` |

Lab J44 với `parentBased(traceIdRatioBased(0.1))` trên 10.000 request: **979** trace gốc được giữ (khoảng 10%), 1.958 span được xuất (mỗi trace một span gốc và một span con), và trong 9.021 request không được chọn, **không** span con nào được giữ. Span con luôn theo quyết định của cha, nên trace không bao giờ bị giữ nửa vời.

Hậu quả thực tế: với mặc định 10% của Spring Boot, một lỗi hiếm có khoảng 90% khả năng **không có trace**. Lấy mẫu theo đuôi (tail sampling, ở OpenTelemetry Collector) quyết định sau khi trace kết thúc, nên giữ được mọi trace lỗi hay chậm; đổi lại collector phải giữ trace trong bộ nhớ một lúc. Metric thì không bị lấy mẫu: tỷ lệ lỗi trên dashboard vẫn đúng dù trace thiếu.

<span id="5-grafana-dashboards"></span>
<span id="how-grafana-prometheus-tempo"></span>

## 9. Ghép lại: một stack điển hình

```text
ứng dụng ──/actuator/prometheus──▶ Prometheus ──▶ Grafana (dashboard, cảnh báo)
   │                                                ▲
   └──OTLP (trace)──▶ OpenTelemetry Collector ──▶ Tempo/Jaeger
   └──log có trace id──▶ Loki/Elasticsearch ─────────┘
```

Trên Grafana, từ một điểm bất thường trên biểu đồ độ trễ (exemplar mang trace id) mở được trace tương ứng, rồi từ trace mở log cùng trace id. Chuỗi này chỉ chạy khi cả ba tín hiệu cùng dùng một trace id, và khi trace đó **được lấy mẫu** (§8).

<span id="6-compare-trade-offs"></span>
<span id="compare-tracing-backends"></span>
<span id="compare-metrics-solutions"></span>

| Lựa chọn | Ưu | Nhược |
|---|---|---|
| Prometheus (kéo) | Đơn giản, biết ngay instance nào chết (scrape lỗi) | Cần đi tới được từng instance; job ngắn hạn phải đẩy qua Pushgateway |
| OTLP (đẩy) tới collector | Một giao thức cho metric, trace, log | Thêm một thành phần phải vận hành |
| Jaeger / Tempo / Zipkin | Lưu và tìm trace | Khác nhau ở cách lưu và giá; chọn theo hạ tầng sẵn có |

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Mỗi tổ hợp tag là một chuỗi | Mô hình dữ liệu Prometheus | Lọc, gộp theo mọi chiều | Tag nhiều giá trị làm nổ bộ nhớ (lab J44: 100.000 chuỗi, 63 MB) |
| Timer mặc định không có histogram | Micrometer | Rẻ | Không tính được p95 phía backend |
| Percentile tính trong ứng dụng | Micrometer | Chính xác cho một instance | Không gộp được (lab J44: 491 so với 1.006 ms) |
| Context gắn với thread | OpenTelemetry Java | Không phải truyền tham số qua mọi hàm | Mất khi đổi thread (lab J44) |
| Lấy mẫu ở gốc, con theo cha | Đặc tả sampling | Trace luôn trọn vẹn hoặc không có gì | Trace hiếm bị bỏ (Spring Boot: 90%) |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Heap tăng dần, `/actuator/prometheus` ngày càng lớn | Tag có nhiều giá trị (id, URL thô) | Lab J44; đếm chuỗi theo tên metric, thêm `MeterFilter` |
| Prometheus báo quá nhiều series, truy vấn chậm | Như trên, nhân với số instance | `count by (__name__)({__name__=~".+"})` |
| p95 trên dashboard thấp hơn nhiều so với người dùng than | Lấy trung bình các p95 của từng instance | Lab J44; dùng `histogram_quantile` trên bucket |
| Không có metric `_bucket` | Chưa bật percentile histogram | Lab J44; bật `percentiles-histogram` cho metric cần |
| Trace chỉ có một span dù request gọi DB | Context mất khi qua executor | Lab J44; bọc executor hoặc dùng agent |
| Log không có trace id ở phần chạy bất đồng bộ | MDC không đi qua thread | [Logging](logging.md); `TaskDecorator` |
| Lỗi có trên metric mà không tìm được trace | Lấy mẫu 10% mặc định của Spring Boot | Lab J44 (tỷ lệ giữ khoảng 10%); tail sampling ở collector |
| Một số chuỗi thiếu nhãn khi gộp | Cùng tên metric, bộ tag khác nhau | Lab J44; thống nhất bộ tag |

## 12. Tự giải thích theo Feynman

1. Metric, trace, log trả lời ba câu hỏi nào? Vì sao metric rẻ hơn trace?
2. Một `Timer` tên `http.server.requests` hiện ra những tên nào trên Prometheus, và mỗi tên cho biết gì?
3. Vì sao không được đặt `userId` làm tag? Dùng số đo lab J44 để trả lời.
4. Hai instance có p95 là 10 ms và 973 ms. Vì sao p95 của cả cụm không phải là 491 ms?
5. Vì sao span con tạo trong `CompletableFuture.supplyAsync` lại thuộc một trace khác?
6. **Dự đoán (chưa chạy trong lab):** service A (Spring Boot mặc định, lấy mẫu 10%) gọi service B (OpenTelemetry SDK mặc định, `ParentBased{root: AlwaysOn}`) qua HTTP có `traceparent`. Bao nhiêu phần trăm request có trace ở B?
7. **Phát biểu sai:** "Bật percentile histogram là p95 trên dashboard chính xác tuyệt đối". Sửa lại.
8. **Đổi một dữ kiện:** trong lab J44, đổi tag `userId` (100.000 giá trị) thành tag `tier` chỉ có 3 giá trị `free`, `pro`, `enterprise`. Số meter và kích thước scrape thay đổi thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §7 · câu 6 → §8 · câu 7 → §4 · câu 8 → §3.

??? note "Đáp án"
    1. Metric: có chuyện không và nặng tới đâu. Trace: request này chậm ở chặng nào. Log: chính xác chuyện gì xảy ra. Metric chỉ lưu vài con số cho mỗi chuỗi thời gian, không phụ thuộc số request; trace lưu dữ liệu cho từng request.
    2. `http_server_requests_seconds_count` (số lần), `_sum` (tổng giây), `_max` (lớn nhất trong khoảng gần đây) (lab J44); thêm `_bucket` nếu bật histogram. `sum / count` là thời gian trung bình.
    3. Mỗi giá trị tag là một chuỗi thời gian riêng. Lab J44: 100.000 người dùng thành 100.000 meter, 63 MB heap và 3,3 MB mỗi lần scrape, cho một metric trong một instance. `userId` thuộc về trace hoặc log.
    4. Percentile không trung bình được. A có 1.000 request nhanh, B có 100 request chậm; 5% chậm nhất của 1.100 request (55 request) đều thuộc B, nên p95 thật là đúng 1.000 ms (theo cách dựng dữ liệu; Micrometer ước lượng 1.006 ms ở lab J44). Trung bình 491 ms không ứng với request nào. Cần cộng bucket histogram rồi mới tính.
    5. `Context` của OpenTelemetry gắn với thread. `supplyAsync` chạy trên common pool, không mang context của thread gọi, nên span con không thấy span cha và bắt đầu trace mới (lab J44). Bọc executor bằng `Context.taskWrapping` hoặc dùng agent.
    6. Khoảng 10%. B dùng sampler theo cha: request có cờ "đã lấy mẫu" trong `traceparent` thì B giữ, không có thì B bỏ. Lab J44 cho thấy span con theo cha tuyệt đối (0 trong 9.021). B chỉ tự quyết khi không có `traceparent`. (Suy luận từ cách sampler `ParentBased` hoạt động; lab không chạy hai service.)
    7. Histogram chỉ biết request rơi vào bucket nào. `histogram_quantile` nội suy trong bucket, nên sai số bằng độ rộng bucket (lab J44: bucket có cận trên 1.073,7 ms cho p95 thật 1.000 ms). Bucket càng thưa, sai số càng lớn.
    8. 3 meter thay vì 100.000, scrape chỉ còn vài trăm byte cho metric này. Số meter bằng số tổ hợp tag, không phụ thuộc số lần ghi. (Suy ra từ cơ chế ở §3; lab đo ca 100.000 và ca giới hạn 100.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (số giá trị tag, percentile hay histogram, có bọc executor hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r27`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J44
```

`ObsLab` dùng `PrometheusMeterRegistry` và đọc chuỗi `scrape()` như Prometheus sẽ thấy, nhưng không chạy Prometheus server. Phần trace dùng `InMemorySpanExporter` của `opentelemetry-sdk-testing` để đếm span thay cho backend. Heap đo bằng `Runtime` sau vài lần `System.gc()`, nên chỉ là ước lượng.

Tự thử thêm (chưa chạy trong lab): câu 6 với hai service thật; Java agent của OpenTelemetry để thấy context tự đi qua executor; một Prometheus server thật scrape ứng dụng có 100.000 chuỗi.

!!! note "Java 11 khác gì"
    Micrometer 1.x ([README 1.18.1](https://github.com/micrometer-metrics/micrometer/blob/v1.18.1/README.md)) và OpenTelemetry Java SDK ([README 1.68.0](https://github.com/open-telemetry/opentelemetry-java/blob/v1.68.0/README.md)) chạy trên Java 8 trở lên, nên các cơ chế ở trên áp dụng cho Java 11; lab J44 chỉ chạy trên JDK 21. Khác biệt nằm ở Spring: Spring Boot 2.7 (Java 11) dùng Spring Cloud Sleuth cho trace, còn Spring Boot 3 trở đi dùng Micrometer Tracing và Observation API, với cấu hình `management.tracing.*`. Dòng "virtual thread" ở bảng §7 chỉ có trên JDK 21; trên Java 11, mọi executor đều là platform thread và context vẫn mất theo cùng cách. Spring Boot 2.7 đi kèm Micrometer 1.9 (2.7.18: 1.9.17), nơi registry Prometheus **từ chối** meter cùng tên mà khác bộ tag key ("Prometheus requires that all meters with the same name have the same set of tag keys", [mã nguồn 1.9.17](https://github.com/micrometer-metrics/micrometer/blob/v1.9.17/implementations/micrometer-registry-prometheus/src/main/java/io/micrometer/prometheus/PrometheusMeterRegistry.java)); mặc định lỗi này không ném ra, meter thứ hai chỉ không được xuất. Bit "trace id ngẫu nhiên" trong `traceparent` là của W3C Trace Context Level 2; thư viện cũ chỉ đặt bit "đã lấy mẫu".

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [Logging](logging.md): MDC, log có cấu trúc và chi phí của log.
- [Performance tuning](performance_tuning.md): đi từ một metric bất thường tới nguyên nhân trong JVM.
- [Messaging](messaging.md): đo độ trễ consumer và theo vết message qua Kafka.
- [Networking & HTTP](networking_http.md): độ trễ của lời gọi ra ngoài nằm ở chặng nào.
