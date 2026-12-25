---
title: "Logging – Java/Spring"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "SLF4J 2.0.20, Logback 1.6.8 (bản Spring Boot 4.2.1 quản lý); tài liệu SLF4J manual, Logback manual (configuration, appenders, MDC), Spring Boot reference (logging); JDK 21 (Temurin 21.0.12.1 trong image build `maven:3.9-eclipse-temurin-21` của lab); số đo lab J26 (run r16); khung \"Java 11 khác gì\""
source_count: 8
---

# Logging – Java/Spring

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Lambda](lambda.md) (chi phí của lambda), [Virtual threads](../modern/virtual_threads.md) · Học tiếp: [Errors](errors.md), [Performance tuning](performance_tuning.md).

**Bài này dành cho ai:** người viết `log.info(...)` mỗi ngày và cần log làm được ba việc khi có sự cố: **có mặt** (không bị rơi), **tìm được** (lọc theo request, theo người dùng), và **không làm chậm** ứng dụng.

**Học xong bạn làm được:**

1. Giải thích SLF4J, Logback, Log4j 2 là gì và vì sao code chỉ nên gọi SLF4J.
2. Viết câu log không tốn gì khi mức log đang tắt, và luôn giữ stack trace của exception.
3. Cấu hình `AsyncAppender` mà biết chính xác nó bỏ log nào khi quá tải.
4. Gắn mã request vào mọi dòng log bằng MDC, kể cả khi việc chạy sang thread khác.

Số đo lấy từ lab **J26** (`docs/java/labs/libapp/src/main/java/lab/LogLab.java`, SLF4J 2.0.20 + Logback 1.6.8, đúng bản Spring Boot 4.2.1 dùng), lần chạy `t11-lab-2026-12-25-r16`; phần `AsyncAppender` ở §6 lấy từ lần chạy r17 (có vòng khởi động, hai thứ tự cấu hình và bộ đếm sự kiện bị bỏ). Image build của lab chạy Temurin 21.0.12.1.

<span id="1-logging-architecture-overview"></span>
<span id="what-logging-facade-vs-implementation"></span>
<span id="how-ecosystem"></span>
<span id="why-tai-sao-dung-facade"></span>

## 1. Facade và implementation

Logging trong Java có hai tầng:

| Tầng | Là gì | Ví dụ |
|---|---|---|
| **Facade** (mặt tiền) | API mà code gọi: `Logger`, `info`, `debug` | SLF4J |
| **Implementation** | Thứ thật sự định dạng và ghi log ra console, file, mạng | Logback (mặc định của Spring Boot), Log4j 2, `java.util.logging` |

Code ứng dụng và thư viện chỉ gọi SLF4J. Ứng dụng chọn **một** implementation lúc đóng gói. Nhờ vậy một thư viện không ép ứng dụng dùng hệ log của nó, và toàn bộ log của ứng dụng cùng thư viện đi chung một cấu hình. Các "cầu nối" (`jul-to-slf4j`, `log4j-to-slf4j`, `jcl-over-slf4j`) dẫn log của thư viện cũ dùng API khác vào cùng chỗ.

Lỗi hay gặp: có **hai** implementation trên classpath (SLF4J 2 in cảnh báo và chọn một), hoặc **không có** cái nào (SLF4J 2 in cảnh báo và bỏ mọi log). Cả hai đều in ra lúc khởi động, nên hãy đọc dòng đầu của log.

<span id="2-slf4j-api"></span>
<span id="how-su-dung"></span>
<span id="how-log-levels-thu-tu-tang-dan"></span>

## 2. Mức log và chi phí của một dòng log đang tắt

Năm mức theo thứ tự tăng dần: `TRACE` < `DEBUG` < `INFO` < `WARN` < `ERROR`. Logger chỉ ghi những dòng có mức **bằng hoặc cao hơn** mức đã cấu hình.

| Mức | Dùng cho |
|---|---|
| `ERROR` | Một thao tác thất bại và cần người xem (kèm exception) |
| `WARN` | Bất thường nhưng đã tự xử lý được (thử lại, dùng giá trị mặc định) |
| `INFO` | Sự kiện nghiệp vụ và vòng đời (khởi động, nhận đơn, gửi email) |
| `DEBUG` | Chi tiết để gỡ lỗi; thường tắt trong production |
| `TRACE` | Rất chi tiết (từng vòng lặp, từng byte) |

Một dòng `DEBUG` đang tắt có tốn gì không? Lab J26 đặt mức `INFO` rồi gọi 1 triệu dòng `debug` theo bốn cách (vòng 2 và 3 sau khi JIT đã khởi động):

| Cách viết | Cấp phát cho 1 triệu lời gọi bị tắt (lab J26) |
|---|---|
| `log.debug("order " + id + " total " + total)` | 47,9–71,9 MB |
| `log.debug("order {} total {}", id, total)` | 40,0 MB |
| `if (log.isDebugEnabled()) log.debug(...)` | **0** |
| `log.atDebug().addArgument(() -> id)...log()` (API fluent của SLF4J 2) | 8,4–32,0 MB |

Ba bài học:

1. **Nối chuỗi thì luôn trả giá**, vì chuỗi được dựng **trước** khi gọi `debug`, tức trước khi logger kịp kiểm mức.
2. **Placeholder `{}` không miễn phí khi tham số là kiểu nguyên thủy**: `id` (`int`) và `total` (`long`) phải đóng hộp thành `Integer` và `Long` để truyền vào `debug(String, Object, Object)`, mất khoảng 40 byte mỗi lời gọi. Với tham số đã là object (chuỗi, entity), placeholder gần như không tốn gì.
3. **Lambda của API fluent cũng là object**: mỗi lambda có biến capture tạo một object mới, trừ khi escape analysis của JIT loại bỏ được ([Lambda §4.1](lambda.md#41-cai-gia-cap-phat-va-escape-analysis)). Con số dao động mạnh: 8 tới 32 byte mỗi lời gọi ở vòng 2 và 3, có vòng chỉ 0,8 MB cho cả triệu lời gọi (r16, vòng đầu) hay 3,7 MB (r17, vòng đầu), tùy JIT bỏ được bao nhiêu cấp phát lúc đó.

Với log ở chỗ nóng (vòng lặp xử lý từng bản ghi, đường đi của mọi request), bọc bằng `isDebugEnabled()`. Ở các chỗ khác, `{}` là đủ và dễ đọc. Đừng bao giờ dùng `String.format` hay nối chuỗi trong câu log.

### 2.1 Exception: chỉ tham số cuối mới giữ stack trace

SLF4J coi tham số **cuối cùng** là exception nếu nó là `Throwable` và không có `{}` nào dành cho nó. Lab J26 ghi ba dòng với cùng một exception:

| Câu lệnh | Có stack trace? (lab J26) |
|---|---|
| `log.error("failed order {}", 42, ex)` | **có** |
| `log.error("failed order 42: " + ex)` | không (chỉ có `toString()` của exception) |
| `log.error("failed order {}: {}", 42, ex.getMessage())` | không |

Hai cách sau ghi lại "có lỗi" nhưng xóa mất "lỗi ở đâu". Quy tắc: exception luôn là tham số cuối. Logback nhận tham số cuối là `Throwable` làm exception kể cả khi bạn có dành một `{}` cho nó, nhưng cách viết rõ nhất vẫn là đặt nó cuối và không kèm `{}`.

<span id="3-logback-configuration"></span>
<span id="how-logback-springxml-spring-boot"></span>

## 3. Cấu hình Logback

**Không có file cấu hình thì sao?** Logback tự cấu hình ([manual, mục Configuration](https://logback.qos.ch/manual/configuration.html)): ghi ra console với mức gốc **DEBUG**. Lab J26 khởi động không có `logback.xml`: mức gốc là `DEBUG`, appender là `ConsoleAppender`. Một ứng dụng Java thuần đóng gói thiếu file cấu hình sẽ in mọi dòng `DEBUG` của mọi thư viện (driver, HTTP client) ra production.

Spring Boot thì khác: nó nạp cấu hình mặc định của riêng mình, ghi `ERROR`, `WARN` và `INFO` ([Spring Boot reference, Logging](https://docs.spring.io/spring-boot/reference/features/logging.html)). Đổi mức trong `application.yaml`:

```yaml
logging:
  level:
    root: INFO
    com.example.orders: DEBUG
    org.hibernate.SQL: DEBUG      # in SQL Hibernate sinh ra, chỉ khi điều tra
```

Cần nhiều hơn (appender riêng, cấu hình theo profile) thì dùng `logback-spring.xml` (không phải `logback.xml`), để dùng được `<springProfile>` và đọc thuộc tính Spring:

```xml
<configuration>
  <include resource="org/springframework/boot/logging/logback/defaults.xml"/>
  <property name="LOG_FILE" value="${LOG_FILE:-logs/app.log}"/>
  <include resource="org/springframework/boot/logging/logback/file-appender.xml"/>  <!-- định nghĩa appender FILE -->
  <appender name="ASYNC_FILE" class="ch.qos.logback.classic.AsyncAppender">
    <queueSize>4096</queueSize>
    <appender-ref ref="FILE"/>
  </appender>
  <springProfile name="prod">
    <root level="INFO"><appender-ref ref="ASYNC_FILE"/></root>
  </springProfile>
</configuration>
```

(Cấu hình này chưa chạy trong lab; `file-appender.xml` là file Spring Boot cung cấp sẵn.)

<span id="4-mdc-mapped-diagnostic-context"></span>
<span id="what-mdc-la-gi"></span>
<span id="how-mdc-voi-spring"></span>
<span id="how-mdc-trong-asyncvirtual-threads"></span>

## 4. MDC: gắn ngữ cảnh vào mọi dòng log

MDC (Mapped Diagnostic Context) là một map khóa → giá trị gắn với **thread hiện tại**. Đặt `MDC.put("requestId", id)` ở đầu request (trong một filter), rồi pattern `%X{requestId}` hay encoder JSON sẽ in giá trị đó trong **mọi** dòng log của request, kể cả dòng log trong thư viện. Khi có sự cố, lọc log theo một `requestId` là thấy toàn bộ câu chuyện của request đó.

Vì MDC gắn với thread, nó **không** tự đi theo việc sang thread khác. Lab J26:

| Tình huống | `MDC.get(...)` (lab J26) |
|---|---|
| Thread gọi đặt `requestId = r-1` | `r-1` |
| Tác vụ gửi vào thread pool | `null` |
| Tác vụ 1 trong pool đặt `user = alice` mà không xóa; tác vụ 2 chạy trên **cùng thread** | **`alice`** |
| Virtual thread khởi động từ thread có MDC | `null` |
| Chép bằng `getCopyOfContextMap` rồi `setContextMap` trong tác vụ | `r-1` |

Dòng thứ ba là lỗi nguy hiểm nhất: thread của pool được dùng lại, nên MDC sót của tác vụ trước **dán nhãn sai** cho log của tác vụ sau, gán hành động của người này cho người khác. Tài liệu Logback cũng ghi rằng thread con không tự thừa hưởng MDC của thread cha ([manual, mục MDC](https://logback.qos.ch/manual/mdc.html)).

Quy tắc:

- Luôn xóa MDC trong `finally` (`MDC.clear()` hoặc `MDC.remove(key)`) ở chỗ đã đặt nó.
- Khi chuyển việc sang thread khác, chép map MDC và đặt lại ở đầu tác vụ, xóa ở cuối. Spring có `TaskDecorator` cho executor để làm việc này một chỗ.
- Với tracing (Micrometer Tracing, OpenTelemetry), trace id được đưa vào MDC tự động và truyền qua các executor được bọc; nên dùng nó thay vì tự làm.

!!! warning "Dễ nhầm"
    "Virtual thread nhẹ, tạo từ thread hiện tại, nên nó mang theo MDC." Không: MDC của Logback là dữ liệu riêng của từng thread, và một virtual thread mới bắt đầu với MDC rỗng (lab J26: `null` trong virtual thread, cũng như trong thread của pool). Chỉ cách chép tường minh mới mang giá trị sang (lab J26: `r-1` khi chép).

<span id="5-structured-logging-json"></span>
<span id="what-structured-logging-la-gi"></span>
<span id="how-logstash-encoder-spring-boot"></span>
<span id="how-spring-boot-applicationyaml"></span>

## 5. Log có cấu trúc (JSON)

Log dạng văn bản đọc dễ bằng mắt nhưng khó lọc bằng máy: muốn tìm mọi dòng có `orderId=42` phải dùng regex. Log có cấu trúc ghi mỗi dòng là một object JSON với các trường riêng (`timestamp`, `level`, `logger`, `message`, các khóa MDC, stack trace), để hệ thống thu gom log lọc và tổng hợp theo trường.

Từ Spring Boot 3.4, không cần thư viện ngoài: đặt `logging.structured.format.console` (hoặc `.file`) thành `ecs` (Elastic Common Schema), `gelf` hoặc `logstash`. Trước đó, hoặc khi cần tùy biến nhiều, dùng [`logstash-logback-encoder`](https://github.com/logfellow/logstash-logback-encoder).

Ghi JSON ra **stdout** là cách phổ biến trong container: runtime của container thu log, một agent (Fluent Bit, Promtail, Elastic Agent) đẩy đi. Ứng dụng không phải quản lý file log, xoay vòng và dung lượng đĩa.

<span id="6-async-appender-performance"></span>
<span id="how-async-logging"></span>

## 6. `AsyncAppender`: nhanh hơn, nhưng phải biết nó bỏ gì

Ghi log đồng bộ nghĩa là thread nghiệp vụ chờ đĩa hay mạng ghi xong. `AsyncAppender` đặt sự kiện log vào một hàng đợi và một thread riêng ghi ra. [Tài liệu Logback](https://logback.qos.ch/manual/appenders-async-sift.html) ghi ba mặc định quan trọng: hàng đợi có **256** chỗ; khi chỉ còn dưới **20%** chỗ trống, nó **bỏ** các sự kiện `TRACE`, `DEBUG` và `INFO`, chỉ giữ `WARN` và `ERROR`; và `neverBlock = false`, tức khi hàng đợi đầy hẳn thì thread gọi **bị chặn**.

Lab J26 đặt `AsyncAppender` trước một appender chậm (1 ms mỗi sự kiện, như đĩa chậm hay endpoint log từ xa), rồi ghi thật nhanh 2.000 dòng `INFO` và 20 dòng `WARN`. Lần chạy r17 chạy một vòng khởi động không tính, rồi hai vòng với thứ tự cấu hình đảo nhau, và đếm số sự kiện bị bỏ:

| Cấu hình | Thread gọi mất (lab J26, r17) | `INFO` được ghi | `WARN` được ghi | Bị bỏ do ngưỡng (đếm được) |
|---|---|---|---|---|
| Mặc định | 1 ms | **207 và 358** / 2.000 | 20 / 20 | 1.793 và 1.642 |
| `neverBlock = true` | 0 ms | **317 và 256** / 2.000 | 20 / 20 | 1.683 và 1.744 |
| `discardingThreshold = 0` | **1.633 và 1.656 ms** | 2.000 / 2.000 | 20 / 20 | 0 |

**Vì sao "mặc định" và `neverBlock` giữ số `INFO` gần như nhau?** [Mã nguồn `AsyncAppenderBase`](https://github.com/qos-ch/logback/blob/v_1.6.8/logback-core/src/main/java/ch/qos/logback/core/AsyncAppenderBase.java) của Logback 1.6.8 làm hai bước theo thứ tự. Bước một: nếu hàng đợi đã dưới ngưỡng chỗ trống và sự kiện "bỏ được" (mức `INFO` trở xuống), bỏ ngay. Bước hai: đưa vào hàng đợi; `neverBlock` chỉ đổi bước này từ `put` (chờ khi đầy) sang `offer` (bỏ khi đầy). Vậy việc bỏ `INFO` xảy ra trước khi `neverBlock` có tác dụng, và bộ đếm của lab cho thấy mọi dòng mất ở cả hai cấu hình đều do ngưỡng, không dòng nào mất vì hàng đợi đầy hẳn. Số `INFO` giữ được phụ thuộc thread nền kịp rút bao nhiêu khỏi hàng đợi trong lúc bùng tải; nó rút cả mẻ một lần (`drainTo`), nên con số nhảy theo thời điểm. Lần chạy r16 (không khởi động trước, thứ tự cố định) cho 414 với mặc định và 207 với `neverBlock`: khác nhau vì thời điểm, không vì cấu hình.

Đây là một đánh đổi, không có cấu hình "đúng" cho mọi trường hợp:

- **Mặc định:** ứng dụng nhanh, nhưng khi bùng tải thì phần lớn log `INFO` biến mất (lab: 80–90%), đúng lúc bạn cần log nhất để điều tra.
- **Không bỏ (`discardingThreshold = 0`):** đủ log, nhưng thread nghiệp vụ chậm theo tốc độ ghi log (lab: hơn 1,6 giây).
- **`neverBlock = true`:** không làm `INFO` được giữ nhiều hơn; nó chỉ quyết định chuyện gì xảy ra khi hàng đợi **đầy hẳn**: không chặn, và bỏ cả `WARN`, `ERROR` (lab lần này không mất `WARN` vì hàng đợi chưa đầy hẳn lúc chúng tới).

**Logback không đếm số sự kiện bị bỏ.** Lab đếm bằng một lớp con ghi đè `isDiscardable`: method này chỉ được hỏi khi hàng đợi đã dưới ngưỡng, nên số lần nó trả `true` đúng bằng số sự kiện bị bỏ do ngưỡng (sự kiện mất vì `offer` khi đầy hẳn không đi qua đây). Trong production, một lớp con như vậy xuất số đếm thành metric, hoặc theo dõi `getRemainingCapacity()` và cảnh báo khi nó xuống thấp.

Với log nghiệp vụ cần giữ (kiểm toán, giao dịch tiền), đừng dựa vào log văn bản đi qua `AsyncAppender` mặc định: ghi vào database hay hàng đợi tin nhắn có bảo đảm. Theo dõi số sự kiện bị bỏ (bằng cách ở trên), và tăng `queueSize` nếu bùng tải là chuyện bình thường của hệ thống.

<span id="7-log-aggregation-elk-loki"></span>
<span id="how-elk-stack"></span>
<span id="how-loki-grafana-lightweight-alternative"></span>

## 7. Thu gom log tập trung

Với nhiều instance, đọc log từng máy là không khả thi. Hai hướng phổ biến:

| | ELK / Elastic Stack | Loki + Grafana |
|---|---|---|
| Cách lưu | Đánh chỉ mục toàn văn mọi trường | Chỉ đánh chỉ mục **nhãn** (service, môi trường); nội dung nén theo khối |
| Truy vấn | Tìm kiếm toàn văn mạnh, tổng hợp theo trường | Lọc theo nhãn rồi quét nội dung (LogQL) |
| Chi phí | Đắt hơn về lưu trữ và vận hành | Rẻ hơn nhiều; quét chậm hơn khi lọc theo nội dung |

Với cả hai, log JSON và một khóa tương quan (`requestId`, `traceId`) quan trọng hơn việc chọn công cụ. Với Loki, đừng đưa giá trị có số lượng lớn (user id, order id) vào nhãn: số dòng chỉ mục bùng nổ; để chúng trong nội dung JSON.

<span id="8-real-world-best-practices"></span>

## 8. Quy tắc thực tế

- **Một sự kiện, một dòng, đủ ngữ cảnh:** `log.info("order paid orderId={} amount={}", id, amount)`, không chia thành ba dòng.
- **Không log dữ liệu nhạy cảm:** mật khẩu, token, số thẻ, CCCD. Cẩn thận với `toString()` của record và `@Data` ([Object methods §6](object_methods.md#6-tostring)).
- **Exception luôn là tham số cuối** (mục 2.1), và chỉ log một lần: ở chỗ xử lý lỗi, không log rồi ném lại ở mỗi tầng.
- **`ERROR` phải có nghĩa là "cần người xem"**, để cảnh báo dựa trên số dòng `ERROR` không thành tiếng ồn.
- **Đổi mức log lúc chạy** khi điều tra: Spring Boot Actuator có endpoint `loggers` để đổi mức một package mà không khởi động lại.

<span id="compare-logback-vs-log4j-2"></span>

**Logback hay Log4j 2?** Logback là mặc định của Spring Boot và đủ cho hầu hết ứng dụng. Log4j 2 có async logger dựa trên hàng đợi không khóa (LMAX Disruptor), cho thông lượng cao hơn khi log rất nhiều ([tài liệu Log4j 2](https://logging.apache.org/log4j/2.x/manual/async.html)). Code gọi SLF4J thì đổi implementation chỉ là đổi dependency. Cả hai đều đã có lỗ hổng nghiêm trọng trong quá khứ (Log4Shell của Log4j 2 năm 2021 là ví dụ lớn nhất): giữ phiên bản mới, và không bật các tính năng tra cứu hay nạp cấu hình từ xa nếu không cần.

<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Facade (SLF4J) tách khỏi implementation | [SLF4J manual](https://www.slf4j.org/manual.html) | Thư viện không ép hệ log; một cấu hình cho cả ứng dụng | Có thể có hai hoặc không có implementation nào trên classpath |
| Placeholder `{}` thay vì nối chuỗi | SLF4J manual | Không dựng chuỗi khi mức log tắt | Vẫn đóng hộp tham số nguyên thủy (lab J26: 40 MB mỗi triệu lời gọi) |
| Throwable ở tham số cuối được hiểu là exception | SLF4J manual | Giữ stack trace mà không cần API riêng | Nối exception vào chuỗi thì mất stack trace (lab J26) |
| Logback không có cấu hình thì ghi `DEBUG` ra console | Logback manual (configuration) | Luôn thấy log khi mới bắt đầu | Thiếu file cấu hình thì production in `DEBUG` (lab J26) |
| `AsyncAppender` bỏ `INFO` khi gần đầy, chặn khi đầy hẳn | Logback manual (appenders) | Ứng dụng không bị log làm chậm trong lúc bình thường | Mất log khi bùng tải (lab J26: còn 207 tới 414 trên 2.000 `INFO` qua các lần đo) |
| MDC gắn với thread, không tự kế thừa | Logback manual (MDC) | Không rò ngữ cảnh sang thread không liên quan | Phải tự truyền qua executor; sót thì dán nhãn sai (lab J26) |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Production in đầy log `DEBUG` của thư viện | Ứng dụng Java thuần thiếu `logback.xml` | Dòng khởi động của Logback; kiểm file cấu hình trong JAR |
| Không có log nào, dù code gọi `log.info` | Không có implementation SLF4J, hoặc mức log quá cao | Cảnh báo của SLF4J lúc khởi động |
| Log lỗi không có stack trace | Exception bị nối vào chuỗi hoặc chỉ log `getMessage()` | Tìm câu log; đưa exception thành tham số cuối |
| Log `INFO` biến mất đúng lúc tải cao | `AsyncAppender` mặc định bỏ sự kiện khi hàng đợi gần đầy | So số dòng với số request; tăng `queueSize`, theo dõi số bị bỏ |
| Request chậm theo tốc độ ghi log | Appender đồng bộ, hoặc `discardingThreshold = 0` trên đích chậm | Profiler thấy thread nghiệp vụ chờ trong appender |
| Log của người dùng A mang `userId` của người dùng B | MDC không được xóa trong thread của pool | Kiểm `finally` có `MDC.clear()` |
| `requestId` trống trong log của tác vụ bất đồng bộ | MDC không được truyền sang thread khác | Dùng `TaskDecorator` hoặc tracing |
| CPU hay GC cao vì log dù mức `DEBUG` đang tắt | Nối chuỗi hoặc lambda trong câu log ở chỗ nóng | JFR cấp phát chỉ vào hàm có câu log |

## 11. Tự giải thích theo Feynman

1. Vì sao `log.debug("order " + id)` tốn bộ nhớ ngay cả khi `DEBUG` đang tắt, còn `if (log.isDebugEnabled())` thì không?
2. Lab J26 cho thấy `log.debug("order {} total {}", id, total)` vẫn cấp phát 40 byte mỗi lời gọi khi đã tắt. Byte đó ở đâu ra, và khi nào placeholder thật sự không tốn gì?
3. Một đồng nghiệp viết `log.error("Lỗi khi thanh toán: " + e)`. Sự cố xảy ra và log không giúp tìm ra dòng code nào. Giải thích và sửa.
4. Vì sao log của một người dùng lại mang `userId` của người khác, và vì sao lỗi này chỉ xảy ra khi có thread pool?
5. Hệ thống bùng tải và đội vận hành không tìm thấy log `INFO` của các đơn hàng bị lỗi trong khoảng thời gian đó. Giải thích bằng cấu hình mặc định của `AsyncAppender`, và nêu cái giá của từng cách sửa.
6. **Dự đoán (chưa chạy trong lab):** giữ nguyên mọi thứ của lab J26 (2.000 `INFO` rồi 20 `WARN`, appender 1 ms), chỉ tăng `queueSize` từ 256 lên 4.096. Bao nhiêu dòng `INFO` bị bỏ, và thread gọi có bị chặn không? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Bật `neverBlock = true` để không mất log `INFO` khi bùng tải."
8. **Đổi một dữ kiện:** chạy lại phép đo `DEBUG` bị tắt, nhưng hai tham số của `log.debug("order {} total {}", a, b)` đã là `String` thay vì `int` và `long`. Còn khoảng 40 MB cấp phát mỗi triệu lời gọi không?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §2 · câu 3 → §2.1 · câu 4 → §4 · câu 5 → §6 · câu 6 → §6 · câu 7 → §6 · câu 8 → §2.

??? note "Đáp án"
    1. Chuỗi được nối **trước** khi `debug` được gọi; logger chỉ kiểm mức bên trong `debug`, lúc chuỗi đã được dựng (lab J26: 48–72 MB mỗi triệu lời gọi). Câu `if` kiểm mức trước, nên khi tắt thì không có gì được tạo (lab: 0 byte).
    2. `id` là `int`, `total` là `long`; để truyền vào `debug(String, Object, Object)` chúng phải đóng hộp thành `Integer` và `Long` (khoảng 16 + 24 byte). Khi tham số đã là object (chuỗi, entity), không có gì phải tạo thêm.
    3. Nối exception vào chuỗi chỉ giữ `toString()` (loại và thông báo), mất stack trace (lab J26). Sửa: `log.error("Lỗi khi thanh toán orderId={}", orderId, e)`, exception là tham số cuối.
    4. MDC gắn với thread. Thread của pool được dùng lại cho nhiều tác vụ; tác vụ trước đặt `user` mà không xóa thì tác vụ sau trên cùng thread thấy giá trị cũ (lab J26: `alice` sót sang tác vụ kế). Không có pool thì mỗi việc có thread mới, MDC trống. Sửa: xóa MDC trong `finally`, và chép MDC có chủ đích khi chuyển việc sang thread khác.
    5. Hàng đợi mặc định 256 chỗ; khi còn dưới 20% chỗ trống, `TRACE`/`DEBUG`/`INFO` bị bỏ, chỉ giữ `WARN`/`ERROR` (lab J26: còn 207 tới 414 trên 2.000 dòng `INFO` qua các lần đo). Cách sửa: tăng `queueSize` (tốn bộ nhớ, chỉ hoãn vấn đề); `discardingThreshold = 0` (giữ hết nhưng thread nghiệp vụ bị chặn, lab: 1,6 giây); log quan trọng đi đường có bảo đảm (database, hàng đợi tin nhắn) thay vì log văn bản.
    6. Không dòng nào bị bỏ, và thread gọi không bị chặn. Ngưỡng bỏ là khi chỗ trống còn dưới 20% của 4.096, tức khi hàng đợi chứa hơn khoảng 3.277 sự kiện; cả đợt chỉ có 2.020 sự kiện, nên không bao giờ chạm ngưỡng và cũng không đầy. Cái giá: tới 4.096 sự kiện nằm trong bộ nhớ, và nếu tiến trình chết đột ngột thì chúng mất. Tăng `queueSize` hoãn vấn đề tới đợt bùng lớn hơn, không xóa nó. (Suy luận từ mã nguồn ở §6; lab chưa chạy.)
    7. Sai. Lab J26 (r17) cho `neverBlock = true` vẫn chỉ giữ 256 tới 317 trên 2.000 dòng `INFO`: việc bỏ `INFO` xảy ra ở bước kiểm ngưỡng, **trước** bước mà `neverBlock` điều khiển. `neverBlock` chỉ có tác dụng khi hàng đợi đầy hẳn, và khi đó nó còn bỏ cả `WARN` và `ERROR`. Muốn giữ đủ `INFO` thì `discardingThreshold = 0` (chấp nhận thread gọi bị chặn) hoặc tăng `queueSize`.
    8. Gần như không còn. Hai tham số đã là object nên không phải đóng hộp, và `debug(String, Object, Object)` là overload hai tham số nên không cần mảng varargs. Lời gọi bị tắt chỉ còn chi phí kiểm mức. (Suy luận, lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (kích thước hàng đợi, tốc độ appender, kiểu tham số, có pool hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r16`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J26
```

Runner build project `docs/java/labs/libapp` bằng Maven trong image `maven:3.9-eclipse-temurin-21` (dependency lưu trong volume `sk-java-lab-m2`) rồi chạy `lab.LogLab`. Chương trình in: cấu hình mặc định của Logback, cấp phát của bốn cách viết `debug` khi mức tắt, ba cách log exception, ba cấu hình `AsyncAppender` trước một appender chậm 1 ms, và năm tình huống MDC.

Tự thử thêm (chưa chạy trong lab): đổi `queueSize` của `AsyncAppender` lên 4.096 để xem bao nhiêu dòng `INFO` được giữ; và chạy cùng phép thử với Log4j 2 async logger thay cho Logback.

!!! note "Java 11 khác gì"
    SLF4J 2 cần Java 8 trở lên nên dùng được trên Java 11; dự án Spring Boot 2.x trên Java 11 thường dùng SLF4J 1.7 và Logback 1.2, không có API fluent (`atDebug()`), và nhiều mặc định của Logback giữ nguyên (cấu hình mặc định ghi `DEBUG`, `AsyncAppender` 256 chỗ và ngưỡng bỏ 20%), nhưng chưa đo lại trên các bản đó. Structured logging có sẵn chỉ có từ Spring Boot 3.4; trên Spring Boot 2.x dùng `logstash-logback-encoder`. Virtual thread (dòng MDC thứ tư) chỉ có từ Java 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Errors](errors.md): log gì khi gặp `Error`, và chỗ lỗi bị nuốt.
- [Virtual threads](../modern/virtual_threads.md): `ThreadLocal` (nền của MDC) trên virtual thread.
- [Performance tuning](performance_tuning.md): đọc JFR để tìm chi phí của log.
