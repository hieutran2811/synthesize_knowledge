---
title: "Reactive Programming – Project Reactor & Spring WebFlux"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Project Reactor 3.9.1 (reactor-core, reactor-test; BOM 2026.0.1), Spring Framework 7.1 (WebFlux, R2DBC), các bản Spring Boot 4.2.1 quản lý; Reactive Streams 1.0.4; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J45; khung \"Java 11 khác gì\""
source_count: 22
---

# Reactive Programming – Project Reactor & Spring WebFlux

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Concurrency nâng cao](concurrency_advanced.md), [Virtual threads](../modern/virtual_threads.md), [Streams](streams.md) · Học tiếp: [Networking & HTTP](networking_http.md), [Observability](observability.md).

**Bài này dành cho ai:** người đọc hoặc viết code `Mono`/`Flux` trong một ứng dụng Spring WebFlux, và người đang phải quyết định có nên dùng reactive hay chỉ cần virtual thread của JDK 21.

**Học xong bạn làm được:**

1. Giải thích vì sao một chuỗi `Mono`/`Flux` không làm gì cho tới khi có người subscribe, và vì sao `retry()` có thể gửi một yêu cầu thanh toán ba lần.
2. Chỉ ra đoạn code nào đang chặn một thread không được phép chặn, và sửa bằng scheduler đúng.
3. So sánh reactive với virtual thread bằng số đo, rồi chọn mô hình cho một dịch vụ cụ thể.

Nguồn: [Reactor reference](https://projectreactor.io/docs/core/release/reference/), [Schedulers](https://projectreactor.io/docs/core/release/reference/coreFeatures/schedulers.html), [Error handling](https://projectreactor.io/docs/core/release/reference/coreFeatures/error-handling.html), [Hot vs cold](https://projectreactor.io/docs/core/release/reference/advancedFeatures/reactor-hotCold.html), [Testing](https://projectreactor.io/docs/core/release/reference/testing.html); [Reactive Streams 1.0.4](https://github.com/reactive-streams/reactive-streams-jvm/blob/v1.0.4/README.md); mã nguồn [`Schedulers`](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/core/scheduler/Schedulers.java), [`Queues`](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/util/concurrent/Queues.java), [`Operators`](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/core/publisher/Operators.java) (3.9.1); [Spring WebFlux](https://docs.spring.io/spring-framework/reference/web/webflux.html). Số đo lấy từ lab **J45** (`docs/java/labs/c3app/src/main/java/lab/ReactiveLab.java`), lần chạy `t11-lab-2026-12-26-r27`, giới hạn 4 CPU.

<span id="muc-luc"></span>
<span id="1-what-why-reactive-programming"></span>
<span id="11-problems-with-blocking-io"></span>

## 1. Vấn đề reactive muốn giải

Một service gọi DB 50 ms rồi gọi API khác 100 ms. Với mô hình mỗi request một platform thread, thread đó **nằm chờ** 150 ms mà không làm gì, nhưng vẫn giữ stack và một chỗ trong pool. 200 thread thì tối đa 200 request đang chờ cùng lúc, request thứ 201 xếp hàng.

Reactive giải bằng cách **không cho thread nằm chờ**. Thay vì "gọi DB rồi đợi kết quả", code nói "khi DB trả kết quả thì làm tiếp việc này". Thread rảnh tay đi phục vụ request khác. Một nhóm nhỏ thread (bằng số CPU) phục vụ hàng nghìn request đang chờ I/O.

Từ JDK 21 có cách thứ hai cho cùng vấn đề: **virtual thread** để code chặn như bình thường nhưng việc chặn rất rẻ ([Virtual threads](../modern/virtual_threads.md)). Lab J45 so hai cách ở §9.

<span id="12-reactive-streams-specification"></span>

## 2. Reactive Streams: bốn interface và một chữ `request`

Đặc tả [Reactive Streams](https://github.com/reactive-streams/reactive-streams-jvm/blob/v1.0.4/README.md) (có bản sao trong JDK là `java.util.concurrent.Flow`) gồm bốn interface:

| Interface | Vai trò |
|---|---|
| `Publisher<T>` | Nguồn dữ liệu, có `subscribe(Subscriber)` |
| `Subscriber<T>` | Bên nhận: `onSubscribe`, `onNext`, `onError`, `onComplete` |
| `Subscription` | Sợi dây nối hai bên: `request(n)` và `cancel()` |
| `Processor<T,R>` | Vừa nhận vừa phát |

Điểm cốt lõi là `request(n)`: **bên nhận nói được nhận bao nhiêu**, và bên phát không được gửi quá số đó. Đó là **backpressure**: bên nhận chậm thì bên phát phải chậm theo, thay vì dồn dữ liệu vào bộ nhớ (§6).

<span id="2-project-reactor-mono-flux"></span>
<span id="21-mono-0-or-1-element"></span>
<span id="22-flux-0-to-n-elements"></span>

## 3. `Mono`, `Flux` và "không có gì xảy ra cho tới khi subscribe"

Reactor có hai kiểu `Publisher`: `Mono<T>` (0 hoặc 1 phần tử) và `Flux<T>` (0 tới N phần tử). Viết `flux.map(...).filter(...)` chỉ **lắp ráp** một chuỗi các bước. Chưa có dữ liệu nào chạy cho tới khi ai đó gọi `subscribe()` (hoặc `block()`, hoặc framework subscribe hộ khi trả `Mono` từ controller).

Lab J45 đếm số lần một hàm có tác dụng phụ được gọi:

| Code | Gọi trước khi subscribe | Sau hai lần subscribe |
|---|---|---|
| `Mono.just(work())` | **1** (chạy ngay lúc lắp ráp) | Vẫn 1, cả hai lần nhận cùng giá trị |
| `Mono.fromCallable(this::work)` | **0** | **2**: chạy lại cho mỗi subscriber |

`Mono.just(x)` nhận một giá trị *đã tính xong*, nên `Mono.just(callPaymentApi())` gọi API ngay lúc dựng chuỗi, kể cả khi chuỗi không bao giờ được subscribe. Việc có tác dụng phụ phải bọc trong `fromCallable`, `defer` hay `fromSupplier`.

<span id="23-hot-vs-cold-publishers"></span>

**Subscribe lại nghĩa là chạy lại.** Phần lớn publisher là **cold**: mỗi subscriber kích hoạt lại toàn bộ chuỗi từ nguồn ([Hot vs cold](https://projectreactor.io/docs/core/release/reference/advancedFeatures/reactor-hotCold.html)). Lab J45:

| Code | Kết quả |
|---|---|
| Nguồn lỗi hai lần đầu, `.retry(2)` | Trả `charged`, nhưng hàm "trừ tiền" **chạy 3 lần** |
| `Mono.fromCallable(...).cache()`, 3 subscriber | Nguồn chạy **1 lần** |

`retry()` không "gửi lại kết quả": nó **subscribe lại từ đầu**. Mọi tác dụng phụ phía trên `retry` chạy lại. Gọi API thanh toán bên trên `retry` mà API không idempotent là trừ tiền nhiều lần.

<span id="3-operators-transform-combine"></span>
<span id="31-transform-operators"></span>
<span id="32-combine-operators"></span>
<span id="33-aggregation-operators"></span>

## 4. Toán tử: `flatMap` không giữ thứ tự

| Nhóm | Toán tử hay dùng | Ghi chú |
|---|---|---|
| Biến đổi từng phần tử | `map`, `filter`, `handle` | Đồng bộ, không gọi I/O trong đây |
| Gọi bất đồng bộ cho từng phần tử | `flatMap`, `concatMap`, `flatMapSequential` | Khác nhau ở thứ tự và độ song song |
| Ghép nhiều nguồn | `zip`, `merge`, `concat`, `Mono.when` | `zip` chờ đủ mọi nguồn |
| Gom | `collectList`, `reduce`, `buffer`, `window` | `collectList` giữ cả danh sách trong bộ nhớ |

Lab J45 cho 6 phần tử, phần tử `i` có độ trễ `(7 − i) × 20` ms (phần tử 1 chậm nhất):

| Toán tử | Thứ tự ra | Song song |
|---|---|---|
| `flatMap` | `[6, 5, 4, 3, 2, 1]`: theo thứ tự xong | Tối đa **256** inner cùng lúc (lab J45 đếm đỉnh: 256) |
| `concatMap` | `[1, 2, 3, 4, 5, 6]`: theo thứ tự vào | 1: chạy lần lượt |

Con số 256 là `Queues.SMALL_BUFFER_SIZE` ([mã nguồn](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/util/concurrent/Queues.java)). `flatMap` một danh sách 10.000 mã đơn hàng, mỗi mã gọi một API, nghĩa là bắn tới 256 lời gọi đồng thời vào API đó. Truyền tham số `concurrency` (`flatMap(f, 16)`) để giới hạn.

<span id="5-schedulers-threading"></span>

## 5. Scheduler: code chạy trên thread nào

Reactor không tự tạo thread. Mặc định, mọi bước chạy trên thread đã gọi `subscribe` hoặc thread đã phát tín hiệu. Đổi thread bằng scheduler ([Schedulers](https://projectreactor.io/docs/core/release/reference/coreFeatures/schedulers.html)):

| Scheduler | Số thread mặc định (lab J45, 4 CPU) | Dùng cho |
|---|---|---|
| `Schedulers.parallel()` | **4** = số CPU | Việc tính toán ngắn, **không bao giờ chặn** |
| `Schedulers.boundedElastic()` | **40** = 10 × số CPU (mỗi thread xếp hàng tối đa 100.000 việc) | Bọc code chặn bắt buộc phải gọi (JDBC, SDK cũ) |
| `Schedulers.single()` | 1 | Việc cần tuần tự |

(Mặc định đọc từ [`Schedulers` 3.9.1](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/core/scheduler/Schedulers.java), khớp số đo.)

`subscribeOn` đổi thread **của nguồn**, bất kể đặt ở đâu trong chuỗi. `publishOn` đổi thread **cho các bước phía sau nó**. Lab J45: `map` trước `publishOn` chạy trên `boundedElastic-1` (do `subscribeOn`), `map` sau `publishOn(parallel())` chạy trên `parallel-1`.

**Chặn trên thread không được chặn.** Lab J45 cho 100 việc, mỗi việc chờ 100 ms:

| Cách viết | Thời gian |
|---|---|
| `Thread.sleep` bên trong, `subscribeOn(parallel())` | **2.506 ms**: 4 thread, 25 lượt × 100 ms |
| `Thread.sleep` bên trong, `subscribeOn(boundedElastic())` | **303 ms**: 40 thread, 3 lượt |
| `Mono.delay(100 ms)`, không chặn | **102 ms** |

Trong WebFlux chạy trên Netty, các thread event loop đóng vai trò giống `parallel`: số lượng nhỏ (Reactor Netty 1.4.1 mặc định lấy số lớn hơn giữa số CPU và 4, theo [`LoopResources`](https://github.com/reactor/reactor-netty/blob/v1.4.1/reactor-netty-core/src/main/java/reactor/netty/resources/LoopResources.java)), và phục vụ **mọi** request. Một lời gọi JDBC hay `RestTemplate` trong controller WebFlux chặn một thread event loop, và mọi request khác xếp hàng sau nó. Đó là cách một ứng dụng reactive trở nên chậm hơn một ứng dụng thường.

!!! warning "Dễ nhầm"
    "Reactor luôn chặn được `block()` trên thread không cho phép chặn". Lab J45: `Mono.just(1).block()` trên thread `parallel` **chạy bình thường**, vì giá trị đã có sẵn nên không phải chờ. Chỉ khi thật sự phải chờ, như `Mono.delay(10 ms).block()`, Reactor mới ném `IllegalStateException: block()/blockFirst()/blockLast() are blocking, which is not supported in thread parallel-3`. Kiểm tra này chỉ bắt được `block()` của chính Reactor; `Thread.sleep` hay JDBC thì không ai bắt. Công cụ BlockHound dùng để tìm những lời gọi chặn như vậy trong test.

<span id="6-backpressure"></span>

## 6. Backpressure: bên nhận quyết định tốc độ

Lab J45 ghi lại các lời gọi `request(n)` mà nguồn nhận được:

| Chuỗi | Nguồn nhận |
|---|---|
| `Flux.range(1, 1000).blockLast()` | `request(9223372036854775807)` (`Long.MAX_VALUE`): "gửi hết đi" |
| `... .publishOn(single())` | `256`, rồi `192, 192, 192...` (6 lần cho 1.000 phần tử) |
| `... .limitRate(10)` | `10`, rồi `8, 8, 8...` |

`publishOn` có hàng đợi 256 phần tử. Khi đã tiêu thụ 3/4 thì xin thêm đúng chừng ấy: 256 − 256/4 = 192 (công thức `prefetch - (prefetch >> 2)` trong [`Operators`](https://github.com/reactor/reactor-core/blob/v3.9.1/reactor-core/src/main/java/reactor/core/publisher/Operators.java)). `limitRate(10)` áp cùng quy tắc với 10: xin 10, rồi 8.

Backpressure chỉ có tác dụng khi **nguồn chịu chậm lại**. `Flux.range` hay một query R2DBC thì chịu. Một nguồn theo thời gian thì không: lab J45 cho `Flux.interval(1 ms)` cấp cho một bên nhận mất 10 ms mỗi phần tử, hàng đợi 16:

| Cấu hình | Kết quả |
|---|---|
| Không xử lý tràn | `OverflowException: Could not emit tick 16` |
| `onBackpressureDrop()` | Chạy hết, **bỏ 440** phần tử; phần tử cuối được giữ là tick 372 |

Với nguồn không chậm lại được, bạn phải chọn rõ: bỏ (`Drop`), giữ phần tử mới nhất (`Latest`), hay đệm có giới hạn (`Buffer(n)`). Không chọn thì nhận lỗi.

<span id="4-error-handling"></span>

## 7. Lỗi kết thúc chuỗi

Theo đặc tả, `onError` là tín hiệu **cuối cùng**: sau nó không còn phần tử nào ([Error handling](https://projectreactor.io/docs/core/release/reference/coreFeatures/error-handling.html)). Lab J45, `Flux.range(1, 5).map(i -> 10 / (i - 3))` (phần tử 3 chia cho 0):

| Xử lý | Kết quả |
|---|---|
| `onErrorResume(e -> Mono.empty())` | `[-5, -10]`: phần tử 4 và 5 **không bao giờ được phát** |
| `onErrorContinue((e, v) -> {})` | `[-5, -10, 10, 5]`: bỏ phần tử lỗi, chạy tiếp |

`onErrorResume` thay *phần còn lại của chuỗi* bằng một publisher khác, chứ không phải chỉ phần tử lỗi. Muốn bỏ qua từng phần tử lỗi thì xử lý lỗi **bên trong** `flatMap` cho từng phần tử (`flatMap(x -> call(x).onErrorResume(e -> Mono.empty()))`). `onErrorContinue` làm được điều đó trong ví dụ này, nhưng chỉ một số toán tử hỗ trợ nó và tài liệu Reactor cảnh báo hành vi khó đoán; nên tránh.

`retry` có điều kiện thì dùng `retryWhen(Retry.backoff(3, Duration.ofMillis(200)))`, nhớ rằng nó subscribe lại từ nguồn (§3).

<span id="7-spring-webflux"></span>
<span id="71-annotated-controller-same-as-mvc"></span>
<span id="72-functional-router-webflux-native"></span>
<span id="73-webclient-reactive-http-client"></span>
<span id="8-r2dbc-reactive-database"></span>

## 8. Spring WebFlux, WebClient và R2DBC

```java
@RestController
class InvoiceController {
    private final WebClient tax;          // dùng chung, tạo một lần
    private final InvoiceRepository repo; // Spring Data R2DBC, trả Mono/Flux

    @GetMapping("/invoices/{id}")
    Mono<InvoiceView> get(@PathVariable long id) {
        return repo.findById(id)                                         // không chặn
                .flatMap(inv -> tax.get().uri("/rates/{c}", inv.country())
                        .retrieve().bodyToMono(Rate.class)
                        .timeout(Duration.ofSeconds(2))                  // WebClient không tự có timeout tổng
                        .map(rate -> InvoiceView.of(inv, rate)));
    }
}
```

- Controller trả `Mono`/`Flux`; framework subscribe khi request tới và hủy khi client ngắt kết nối. Có hai kiểu viết: annotation như Spring MVC, hoặc router dạng hàm (`RouterFunction`) ([Spring WebFlux](https://docs.spring.io/spring-framework/reference/web/webflux.html)).
- `WebClient` là client HTTP không chặn trên Reactor Netty ([Networking & HTTP §8](networking_http.md)).
- JDBC chặn. Truy cập DB trong WebFlux dùng **R2DBC** ([Spring: R2DBC](https://docs.spring.io/spring-framework/reference/data-access/r2dbc.html)). Bắt buộc dùng JDBC thì bọc bằng `Mono.fromCallable(...).subscribeOn(Schedulers.boundedElastic())`, và chấp nhận giới hạn 10 × số CPU thread của §5.
- **Context.** `ThreadLocal` (MDC, `SecurityContextHolder`, context của trace) không đi theo chuỗi reactive, vì các bước chạy trên các thread khác nhau. Reactor có `Context` riêng gắn vào subscription; Micrometer có thư viện context-propagation để nối hai thế giới ([Observability §7](observability.md)).

<span id="trade-offs-reactive-vs-imperative-vs-virtual-threads"></span>

## 9. Reactive hay virtual thread

Lab J45 chạy 10.000 việc, mỗi việc chờ 100 ms, theo ba cách trong cùng một JVM:

| Cách | Thời gian | Platform thread lúc đỉnh |
|---|---|---|
| Reactor: `flatMap(i -> Mono.delay(100 ms), 10.000)` | **241 ms** | 52 |
| Virtual thread: `newVirtualThreadPerTaskExecutor`, mỗi việc `Thread.sleep(100)` | **128 ms** | 57 |
| Pool 200 platform thread, mỗi việc `Thread.sleep(100)` | **5.033 ms** | 257 |

(Khoảng 50 thread là nền của JVM và các scheduler mà phần trước của lab đã tạo; pool 200 thêm đúng 200 thread.)

Với việc **chờ I/O**, virtual thread và reactive đạt cùng cỡ thông lượng, còn pool platform thread thì xếp hàng. Vậy reactive còn chỗ đứng ở đâu?

| Tiêu chí | Reactive (Reactor/WebFlux) | Virtual thread + code chặn |
|---|---|---|
| Nhiều I/O đồng thời | Tốt | Tốt (lab J45) |
| Code dễ đọc, stack trace, debug | Khó: stack trace là chuỗi toán tử | Như code thường |
| Backpressure, stream vô hạn, gộp nhiều nguồn sự kiện | Có sẵn (§6) | Tự làm bằng hàng đợi có giới hạn |
| `ThreadLocal`, thư viện cũ | Phải nối context | Chạy như cũ |
| Thư viện chặn (JDBC, SDK cũ) | Phải bọc `boundedElastic` | Dùng thẳng |
| Rủi ro | Một lời gọi chặn làm treo event loop (§5) | Chỗ bị ghim (`synchronized` trên JDK 21, [Virtual threads §5](../modern/virtual_threads.md)) |

Gợi ý mặc định cho dự án mới trên JDK 21: Spring MVC với virtual thread. Chọn reactive khi bài toán *thật sự* là luồng dữ liệu (streaming, server-sent events, gộp nhiều nguồn sự kiện có backpressure), hoặc khi hệ thống đã là WebFlux. Đây là khuyến nghị dựa trên bảng trên, không phải số đo tổng thể của một hệ thống thật.

<span id="9-testing-reactive-code"></span>

## 10. Kiểm thử code reactive

`StepVerifier` của `reactor-test` subscribe vào chuỗi và kiểm từng tín hiệu ([Testing](https://projectreactor.io/docs/core/release/reference/testing.html)). Với thời gian ảo, chuỗi có độ trễ dài được kiểm ngay lập tức. Lab J45: một `Mono.delay(1 giờ)` được kiểm trong **9 ms**:

```java
StepVerifier.withVirtualTime(() -> Mono.delay(Duration.ofHours(1)))
        .expectSubscription()
        .thenAwait(Duration.ofHours(1))   // tua đồng hồ ảo, không chờ thật
        .expectNext(0L)
        .verifyComplete();
```

Chuỗi phải được **tạo bên trong** supplier truyền cho `withVirtualTime`. Tạo sẵn bên ngoài thì nó dùng scheduler thật và test chờ thật.

## 11. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lắp ráp trước, chạy khi subscribe | Reactive Streams | Một chuỗi dùng lại được, hủy được | `Mono.just(sideEffect())` chạy sớm; subscribe lại là chạy lại (lab J45) |
| `retry` subscribe lại từ nguồn | Reactor | Không cần lưu trạng thái lỗi | Tác dụng phụ lặp (lab J45: 3 lần trừ tiền) |
| `parallel` = số CPU | `Schedulers` | Không có thread thừa cho việc tính toán | Một việc chặn làm nghẽn cả scheduler (lab J45: 2,5 giây) |
| `flatMap` song song 256 | `Queues` | Thông lượng cao mặc định | Bắn 256 lời gọi đồng thời vào dịch vụ đích |
| Xin thêm khi còn 1/4 hàng đợi | `Operators` | Ít lời gọi `request`, luồng đều | Thêm một hàng đợi 256 phần tử trong bộ nhớ |
| `onError` là tín hiệu cuối | Reactive Streams | Trạng thái rõ ràng | Một phần tử lỗi dừng cả chuỗi (lab J45) |

<span id="ghi-chu-keywords"></span>

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Không có gì xảy ra, không lỗi | Chuỗi không được subscribe | Lab J45; kiểm `Mono` có được trả về hay subscribe không |
| API bên ngoài bị gọi dù luồng không chạy tới | `Mono.just(call())` chạy lúc lắp ráp | Lab J45; đổi sang `fromCallable`/`defer` |
| Thanh toán hay email bị gửi nhiều lần | `retry` hoặc nhiều subscriber trên publisher cold | Lab J45; `cache()` hoặc idempotency key |
| Toàn bộ WebFlux chậm khi một endpoint chậm | Code chặn trên thread event loop hay `parallel` | Lab J45; thread dump thấy `reactor-http-nio` hay `parallel` đang chặn; BlockHound |
| `IllegalStateException: block()... not supported in thread` | `block()` phải chờ trên thread không cho chặn | Lab J45; bỏ `block()`, nối chuỗi |
| Dịch vụ đích quá tải khi xử lý danh sách lớn | `flatMap` song song 256 | Lab J45; truyền `concurrency` |
| `OverflowException` | Nguồn theo thời gian, bên nhận chậm | Lab J45; chọn chiến lược `onBackpressure*` |
| Một phần tử lỗi làm mất cả phần còn lại | `onErrorResume` ở cấp chuỗi | Lab J45; xử lý lỗi trong `flatMap` |
| Log mất trace id, `SecurityContext` rỗng | `ThreadLocal` không đi theo chuỗi reactive | [Observability §7](observability.md); context-propagation |

## 13. Tự giải thích theo Feynman

1. Vì sao `flux.map(...).filter(...)` không chạy gì cả? Cái gì làm nó chạy?
2. `Mono.just(callApi())` khác `Mono.fromCallable(this::callApi)` thế nào? Dùng số đo lab J45 để trả lời.
3. Vì sao `.retry(2)` có thể trừ tiền khách hàng ba lần?
4. `subscribeOn` và `publishOn` khác nhau thế nào? Đặt `subscribeOn` ở cuối chuỗi thì nó ảnh hưởng bước nào?
5. Vì sao 100 lời gọi `Thread.sleep(100)` trên `parallel` mất 2,5 giây với 4 CPU?
6. **Dự đoán (chưa chạy trong lab):** chạy lại dòng "pool 200 platform thread" của bảng §9, nhưng mỗi việc chờ 100 ms bằng `Mono.delay(...).block()` trên thread của pool đó. Thời gian xấp xỉ bao nhiêu, và có lỗi `IllegalStateException` không?
7. **Phát biểu sai:** "Reactive luôn nhanh hơn code chặn vì không có thread nào nằm chờ". Sửa lại bằng số đo của lab J45.
8. **Đổi một dữ kiện:** trong thí nghiệm `request` của lab J45, đổi `publishOn(single())` thành `publishOn(single(), 32)`. Dãy `request(n)` mà nguồn nhận được là gì?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §3 · câu 3 → §3, §7 · câu 4 → §5 · câu 5 → §5 · câu 6 → §5, §9 · câu 7 → §5, §9 · câu 8 → §6.

??? note "Đáp án"
    1. Toán tử chỉ lắp ráp chuỗi; dữ liệu chạy khi có subscriber (`subscribe()`, `block()`, hay framework subscribe khi controller trả `Mono`). Lab J45: `fromCallable` gọi 0 lần trước khi subscribe.
    2. `Mono.just` nhận giá trị đã tính, nên `callApi()` chạy ngay khi dựng chuỗi, một lần, kể cả khi không ai subscribe (lab J45: 1 lần trước subscribe). `fromCallable` chạy cho mỗi subscriber (lab J45: 0 lần trước, 2 lần sau hai subscribe).
    3. `retry` subscribe lại từ nguồn, nên mọi việc phía trên nó chạy lại. Lab J45: nguồn lỗi hai lần, `.retry(2)` thành công ở lần thứ ba, và hàm trừ tiền chạy 3 lần. Nếu hai lần đầu lỗi *sau khi* đã trừ tiền (timeout khi đọc kết quả), khách bị trừ ba lần.
    4. `subscribeOn` đổi thread của nguồn, ở đâu trong chuỗi cũng vậy, nên đặt ở cuối vẫn làm nguồn chạy trên scheduler đó. `publishOn` đổi thread cho các bước sau nó. Lab J45: bước trước `publishOn` chạy trên `boundedElastic-1`, bước sau chạy trên `parallel-1`.
    5. `parallel` có 4 thread (bằng số CPU). Mỗi thread bị `sleep` chặn 100 ms, nên 100 việc chạy thành 25 lượt × 100 ms = 2,5 giây (lab J45: 2.506 ms). `boundedElastic` có 40 thread: 3 lượt, 303 ms.
    6. Khoảng 5 giây, như dòng `Thread.sleep`: 10.000 việc / 200 thread × 100 ms. Không có `IllegalStateException`, vì thread của một pool tự tạo không phải thread "không cho chặn" của Reactor; `block()` chỉ bị từ chối trên thread của scheduler như `parallel` (lab J45). (Suy luận từ cơ chế đã đo; lab chưa chạy ca này.)
    7. Reactive giải được việc *chờ I/O* nhiều đồng thời, nhưng không nhanh hơn virtual thread ở việc đó (lab J45: 241 ms so với 128 ms cho 10.000 lần chờ), và chậm hơn hẳn khi có code chặn trên thread sai (2.506 ms so với 102 ms). Với việc tính toán thuần, reactive không giảm thời gian CPU nào.
    8. `32`, rồi `24, 24, 24...`: hàng đợi 32 phần tử, xin thêm khi đã dùng 3/4, tức 32 − 32/4 = 24. (Suy ra từ công thức `prefetch - (prefetch >> 2)` và dãy 256/192 đo ở lab J45; lab chưa chạy với 32.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (scheduler, prefetch, có `cache()` hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r27`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J45
```

`ReactiveLab` chạy trong container giới hạn 4 CPU, nên `parallel` có 4 thread và `boundedElastic` có 40. Các phép đo thời gian là đồng hồ tường của một lần chạy; hãy đọc theo tỷ lệ (2,5 giây so với 0,1 giây), không như benchmark.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; một ứng dụng WebFlux thật với một lời gọi JDBC trong controller, đo độ trễ của các endpoint khác khi endpoint đó bị gọi đồng thời.

!!! note "Java 11 khác gì"
    Reactor 3 chạy trên Java 8 trở lên ([README 3.9.1](https://github.com/reactor/reactor-core/blob/v3.9.1/README.md)), và các cơ chế ở §3–§7, §10 không phụ thuộc phiên bản JDK; lab J45 chỉ chạy trên JDK 21. Khác biệt lớn nằm ở §9: Java 11 **không có virtual thread**, nên lựa chọn thực tế chỉ còn reactive và pool platform thread (dòng 5 giây của bảng). Đó là lý do nhiều hệ thống chọn WebFlux trong thời Java 11. Khi lên JDK 21, đáng xem lại quyết định đó theo bảng §9. Spring WebFlux 7 và Spring Boot 4 cần Java 17.

## 15. Học tiếp

- [Virtual threads](../modern/virtual_threads.md): cách còn lại cho cùng bài toán, và chỗ bị ghim.
- [Networking & HTTP](networking_http.md): `WebClient`, `RestClient` và timeout.
- [Observability](observability.md): đưa trace id qua chuỗi reactive.
- [Concurrency nâng cao](concurrency_advanced.md): `CompletableFuture`, cách bất đồng bộ không cần thư viện.
