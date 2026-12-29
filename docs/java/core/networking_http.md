---
title: "Networking & HTTP Client (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1) và JDK 11 (Temurin 11.0.33.1), java.net.http.HttpClient; mã nguồn jdk21u jdk-21.0.13+9 và jdk11u jdk-11.0.29+7; Spring Framework 7.1 (RestClient, WebClient); số đo lab J41; khung \"Java 11 khác gì\""
source_count: 18
---

# Networking & HTTP Client (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [I/O và NIO](io_nio.md), [Virtual threads](../modern/virtual_threads.md) · Học tiếp: [gRPC & Protobuf](grpc_protobuf.md), [Observability](observability.md).

**Bài này dành cho ai:** người viết code gọi API khác qua HTTP (thanh toán, hóa đơn, dịch vụ nội bộ) và muốn biết client mặc định của JDK làm gì khi mạng chậm, server treo hay tải tăng đột ngột.

**Học xong bạn làm được:**

1. Kể các chặng của một HTTP call và chỉ ra chặng nào được timeout nào chặn.
2. Giải thích `HttpClient` giữ kết nối như thế nào, vì sao phải dùng chung một client, và vì sao mặc định không có giới hạn số kết nối.
3. Cấu hình một client đủ an toàn cho production: connect timeout, request timeout, redirect, retry có điều kiện.

Nguồn: [Javadoc `HttpClient` (21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.net.http/java/net/http/HttpClient.html), [module `java.net.http`](https://docs.oracle.com/en/java/javase/21/docs/api/java.net.http/module-summary.html) (các thuộc tính `jdk.httpclient.*`), [JEP 321](https://openjdk.org/jeps/321), mã nguồn [`ConnectionPool` (21)](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.net.http/share/classes/jdk/internal/net/http/ConnectionPool.java) và [`HttpClientImpl` (21)](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.net.http/share/classes/jdk/internal/net/http/HttpClientImpl.java). Số đo lấy từ lab **J41** (`docs/java/labs/java/HttpLab.java`), lần chạy `t11-lab-2026-12-26-r27` (ca request timeout khi kết nối bị treo: lần chạy `r31`): client và một server `com.sun.net.httpserver` chạy cùng container (4 CPU), trên JDK 21 và JDK 11.

<span id="what-java-networking-la-gi"></span>

## 1. Một HTTP call đi qua những chặng nào

Khi code gọi `client.send(request, ...)`, có tới sáu việc xảy ra, và mỗi việc có thể treo theo cách riêng:

| Chặng | Việc gì xảy ra | Treo khi nào | Cái gì chặn được |
|---|---|---|---|
| 1. Tìm địa chỉ | DNS đổi tên host thành IP | DNS chậm hoặc không trả lời | Không có timeout riêng trong `HttpClient` |
| 2. Kết nối TCP | Gửi SYN, chờ SYN-ACK | Server quá tải, firewall nuốt gói | `connectTimeout` (mặc định: không có); request timeout cũng tính cả chặng này khi phải mở kết nối mới |
| 3. Bắt tay TLS | Trao đổi khóa, kiểm chứng chỉ | Server chậm | Nằm trong request timeout |
| 4. Gửi request | Ghi header và body | Ít khi treo | Nằm trong request timeout |
| 5. Chờ response | Server xử lý, gửi status và header | Server chậm, treo | `HttpRequest.timeout` (mặc định: không có) |
| 6. Đọc body | Nhận phần còn lại | Body lớn hoặc đến nhỏ giọt | **Không** nằm trong request timeout (xem §5) |

Sau chặng 6, kết nối không đóng mà quay về một **pool** để request sau dùng lại, bỏ qua chặng 1–3. Phần lớn bài này xoay quanh hai câu hỏi: kết nối được giữ lại thế nào (§3), và chặng nào được chặn bằng timeout nào (§5).

<span id="how-tcp-socket-co-ban"></span>
<span id="mo-hinh-client-server-voi-blocking-socket"></span>

## 2. Socket: tầng dưới cùng

Mọi HTTP client cuối cùng đều dùng socket TCP. Một server viết thẳng bằng socket trông như sau:

```java
try (ServerSocket server = new ServerSocket(8080)) {
    while (true) {
        Socket client = server.accept();            // chặn tới khi có kết nối mới
        Thread.ofVirtual().start(() -> handle(client)); // JDK 21: mỗi kết nối một virtual thread
    }
}
```

`accept()` lấy kết nối từ **hàng đợi chấp nhận** (accept queue) do hệ điều hành giữ. Tham số `backlog` của `ServerSocket` đặt độ dài hàng đợi này. Khi hàng đợi đầy, Linux không trả lời gói SYN mới, nên phía client cứ gửi lại SYN và chờ. Lab J41 dùng đúng hiện tượng này để tạo một server "nuốt" kết nối (§5).

<span id="thread-per-connection-vs-nio-vs-virtual-threads"></span>

| Mô hình | Cách làm | Được | Mất |
|---|---|---|---|
| Một platform thread cho mỗi kết nối | `accept()` rồi tạo thread | Code thẳng, dễ đọc | Mỗi thread giữ stack riêng; vài nghìn kết nối là tốn bộ nhớ ([Virtual threads](../modern/virtual_threads.md)) |
| NIO `Selector` | Một thread theo dõi nhiều kênh | Ít thread | Code dạng sự kiện, khó đọc ([I/O và NIO](io_nio.md)) |
| Virtual thread cho mỗi kết nối (JDK 21) | Như dòng đầu, nhưng thread rẻ | Code thẳng mà vẫn nhiều kết nối | Cẩn thận chỗ bị ghim ([Virtual threads §5](../modern/virtual_threads.md)) |

<span id="udp-datagramsocket-khong-ket-noi-khong-am-bao"></span>

UDP (`DatagramSocket`) không có kết nối và không bảo đảm gói đến nơi, đến đúng thứ tự hay đến một lần. Ứng dụng nghiệp vụ hầu như không dùng trực tiếp; nó nằm bên dưới DNS và HTTP/3.

<span id="how-javanethttphttpclient-java-11"></span>
<span id="tao-client-reuse-1-instance"></span>
<span id="connection-pooling-reuse"></span>

## 3. `HttpClient` của JDK: một client, nhiều kết nối

`java.net.http.HttpClient` có từ JDK 11 ([JEP 321](https://openjdk.org/jeps/321)). Mỗi client giữ **một pool kết nối riêng**. Pool gom kết nối theo đích (host, cổng, có TLS hay không, có proxy hay không). Xong một request HTTP/1.1, kết nối được trả về pool và giữ trong một khoảng thời gian nhàn rỗi trước khi bị đóng.

| Thuộc tính trong mã nguồn | JDK 21 | JDK 11 | Ý nghĩa |
|---|---|---|---|
| `jdk.httpclient.keepalive.timeout` | **30 giây** | **1.200 giây** | Kết nối nhàn rỗi quá lâu thì bị đóng |
| `jdk.httpclient.connectionPoolSize` | 0 = **không giới hạn** | 0 = không giới hạn | Chỉ giới hạn số kết nối *nhàn rỗi* được giữ, không giới hạn số kết nối đang dùng |

(Đọc từ [`HttpClientImpl` 21](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.net.http/share/classes/jdk/internal/net/http/HttpClientImpl.java), [`ConnectionPool` 21](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.net.http/share/classes/jdk/internal/net/http/ConnectionPool.java) và [`ConnectionPool` 11](https://github.com/openjdk/jdk11u/blob/jdk-11.0.29%2B7/src/java.net.http/share/classes/jdk/internal/net/http/ConnectionPool.java).)

Lab J41 đếm số cổng nguồn khác nhau mà server thấy, tức số kết nối TCP client đã mở:

| Cách gọi | Kết nối mở (JDK 21 / 11) | Thời gian |
|---|---|---|
| Một client dùng chung, 20 request tuần tự | **1** / 1 | 89 ms / 94 ms (một lần chạy; r31: 70 / 112 ms) |
| Tạo client mới cho mỗi request, 20 request | **20** / 20 | 111 ms / 111 ms (r31: 83 / 121 ms) |
| Một client dùng chung, **50 request đồng thời** tới cùng host | **50** / 50 | Server thấy 50 request cùng lúc |

Ba điều rút ra:

- **Dùng chung một client** cho cả ứng dụng. Client mới thì kết nối mới, nghĩa là lặp lại chặng 1–3. Trên loopback, bắt tay TCP gần như miễn phí nên chênh lệch thời gian chỉ ở mức nhiễu đo; số kết nối mới là phần đáng tin. Qua mạng thật có TLS, mỗi kết nối mới tốn thêm vài vòng đi về: khoảng chênh sẽ lớn hơn nhiều (suy luận, lab không đo qua mạng thật).
- **Không có giới hạn theo host.** 50 request đồng thời mở 50 kết nối. Nếu đích là một dịch vụ nhỏ, một đợt tăng tải phía bạn thành một đợt tăng kết nối phía họ. Muốn giới hạn thì tự làm, ví dụ bằng `Semaphore` quanh lời gọi.
- **HTTP/2 qua TLS khác:** nhiều request đi chung một kết nối (multiplexing), nên bảng trên chỉ đúng với HTTP/1.1.

!!! warning "Dễ nhầm"
    "Client mặc định dùng HTTP/2" không có nghĩa là request đi bằng HTTP/2. `HttpClient.newHttpClient()` *ưu tiên* HTTP/2. Với `https`, hai bên thỏa thuận qua ALPN. Với `http` thường, client gửi kèm header `Upgrade: h2c` để hỏi server có muốn nâng cấp không. Lab J41: cả 20 request đều mang `Upgrade: h2c`, server không hỗ trợ, nên response vẫn là `HTTP_1_1`. Cơ chế nâng cấp này đã bị bỏ khỏi đặc tả HTTP/2 mới ([RFC 9113 §3.1](https://www.rfc-editor.org/rfc/rfc9113#section-3.1)); một số proxy xử lý header này không như mong đợi. Gọi `http` nội bộ thì nên đặt `.version(HttpClient.Version.HTTP_1_1)` cho rõ.

<span id="request-ong-bo-synchronous"></span>
<span id="request-bat-ong-bo-asynchronous-completablefuture"></span>
<span id="bodypublishers-gui-bodyhandlers-nhan"></span>

## 4. Gửi và nhận

```java
// Tạo một lần, dùng chung (static final hoặc một bean)
static final HttpClient CLIENT = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(3))              // chặng 2
        .followRedirects(HttpClient.Redirect.NORMAL)         // mặc định NEVER
        .build();

HttpRequest req = HttpRequest.newBuilder(URI.create("https://api.example.com/invoices/42"))
        .timeout(Duration.ofSeconds(5))                     // từ lúc gửi tới khi có status + header, kể cả kết nối mới (chặng 2–5)
        .header("Accept", "application/json")
        .build();

HttpResponse<String> resp = CLIENT.send(req, HttpResponse.BodyHandlers.ofString());      // chặn thread gọi
CompletableFuture<HttpResponse<String>> f = CLIENT.sendAsync(req, HttpResponse.BodyHandlers.ofString()); // không chặn
```

- `send` chặn thread gọi. Với virtual thread, chặn như vậy rẻ ([Virtual threads](../modern/virtual_threads.md)), nên code đồng bộ thường là lựa chọn dễ đọc nhất.
- `sendAsync` trả `CompletableFuture`. Phần xử lý tiếp theo (`thenApply`...) chạy trên executor của client, nếu bạn không truyền executor riêng ([Concurrency nâng cao](concurrency_advanced.md)).
- `BodyHandlers` quyết định body nằm ở đâu: `ofString()` / `ofByteArray()` đọc **toàn bộ** vào bộ nhớ; `ofInputStream()` / `ofLines()` đọc dần, nhưng bạn phải đóng stream, nếu không kết nối không về được pool; `ofFile(path)` ghi thẳng ra file; `discarding()` bỏ body.

<span id="websocket-java-11"></span>

WebSocket dùng `CLIENT.newWebSocketBuilder().buildAsync(uri, listener)`. Kết nối WebSocket sống lâu và không quay về pool.

<span id="how-production-concerns-bat-buoc-nho"></span>
<span id="timeout-luon-at-ca-connect-read"></span>

## 5. Timeout: hai loại, cả hai mặc định đều không có

Đây là phần quan trọng nhất của bài. Javadoc ghi rõ: client không đặt connect timeout thì `connectTimeout()` trả `Optional` rỗng, và request không đặt timeout thì không có giới hạn. Lab J41 đo cả hai phía:

| Ca | Không đặt timeout | Có đặt timeout |
|---|---|---|
| Server trả lời sau 3 giây | Thread gọi chờ đủ **3.001 ms** (server quyết định bạn chờ bao lâu) | `.timeout(500 ms)` → `HttpTimeoutException` sau **501 ms** |
| Server không nhận kết nối (hàng đợi `accept` đầy) | Sau 4 giây quan sát vẫn **đang chờ** | `.connectTimeout(1 s)` → `HttpConnectTimeoutException` sau **1.001 ms** |
| Cùng server, chỉ đặt request timeout | | `.timeout(1 s)` trên request → cũng `HttpConnectTimeoutException`, sau **1.000 ms** (r31; JDK 11: 1.002 ms) |
| `HttpURLConnection` cũ | `getConnectTimeout() = 0`, `getReadTimeout() = 0`: 0 nghĩa là chờ mãi | Phải gọi `setConnectTimeout` / `setReadTimeout` |

JDK 11 cho kết quả giống hệt. Ở ca kết nối, Linux tự gửi lại SYN theo cấu hình hệ điều hành, nên "chờ mãi" thực tế là chờ tới khi kernel bỏ cuộc, thường cỡ hơn một phút. Đó là thời gian cho các lần gửi lại mặc định của Linux; lab chỉ quan sát 4 giây đầu.

!!! warning "Dễ nhầm"
    Request timeout không chặn chặng 6. Trong mã nguồn JDK 21 ([`MultiExchange`](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/java.net.http/share/classes/jdk/internal/net/http/MultiExchange.java)), timer của request bị hủy ngay khi nhận được status và header, trước khi đọc body. Một server gửi header nhanh rồi gửi body nhỏ giọt sẽ không bị `timeout(...)` cắt. Muốn chặn cả thời gian đọc body thì đặt giới hạn bên ngoài, ví dụ `sendAsync(...).orTimeout(...)`. (Đọc từ mã nguồn; lab J41 chưa đo ca body chậm.)

Hậu quả khi thiếu timeout không dừng ở một request chậm. Mỗi lời gọi treo giữ một thread (hoặc virtual thread) và một kết nối. Khi đích treo hẳn, thread và kết nối dồn lại cho tới khi pool của chính bạn cạn, và lỗi lan ngược về phía người gọi bạn.

<span id="tlshttps"></span>

## 6. Redirect, proxy và TLS

- **Redirect:** mặc định `Redirect.NEVER`. Lab J41: endpoint trả 302 thì client trả về đúng 302 cho code của bạn; đặt `Redirect.NORMAL` thì client đi theo và trả 200. `NORMAL` không đi từ `https` sang `http`.
- **Proxy:** mặc định dùng `ProxySelector.getDefault()`, tức đọc các thuộc tính hệ thống `http.proxyHost`, `https.proxyHost`...
- **TLS:** mặc định dùng `SSLContext.getDefault()` và kiểm tên host trong chứng chỉ. Đừng tắt việc kiểm tra này để "cho chạy được". Muốn tin một CA nội bộ thì thêm CA đó vào truststore và truyền `SSLContext` riêng vào `HttpClient.newBuilder().sslContext(...)`.

<span id="how-httpurlconnection-legacy-nen-tranh"></span>

## 7. `HttpURLConnection`: API cũ

`HttpURLConnection` có từ JDK 1.1. Nó không hỗ trợ HTTP/2, không có API bất đồng bộ, và timeout mặc định bằng 0 (chờ mãi; lab J41). Code cũ vẫn dùng nó, gián tiếp qua `RestTemplate` với `SimpleClientHttpRequestFactory`. Gặp code như vậy, việc đầu tiên là kiểm tra đã đặt hai timeout chưa.

<span id="compare-cac-http-client-tang-cao-javaspring"></span>
<span id="restclient-spring-61-boot-32-thay-the-resttemplate-hien-ai"></span>
<span id="webclient-reactive-non-blocking"></span>
<span id="openfeign-declarative-chi-khai-interface"></span>

## 8. Client tầng cao trong Spring

Spring không tự nói chuyện với mạng. Mỗi client của Spring đặt lên một thư viện HTTP bên dưới, và **timeout, pool, HTTP/2 là của thư viện bên dưới đó** ([Spring Framework: REST clients](https://docs.spring.io/spring-framework/reference/integration/rest-clients.html)).

| Client | Kiểu gọi | Thư viện bên dưới thường gặp | Khi dùng |
|---|---|---|---|
| `RestClient` (Spring 6.1+) | Đồng bộ, API dạng chuỗi | JDK `HttpClient`, Apache HttpClient 5, Jetty, Reactor Netty | Ứng dụng Spring MVC mới |
| `RestTemplate` | Đồng bộ | `HttpURLConnection` nếu không cấu hình khác | Code cũ. Spring Framework 7.1 (Boot 4.2) đánh dấu `@Deprecated(forRemoval = true)` ([Javadoc](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/web/client/RestTemplate.html)) |
| `WebClient` | Reactive (`Mono`/`Flux`) | Reactor Netty | Ứng dụng WebFlux, gọi song song nhiều API ([Reactive](reactive.md)) |
| HTTP service client (`@HttpExchange`) | Khai báo interface | `RestClient` hoặc `WebClient` | Nhiều endpoint của cùng một dịch vụ |
| OpenFeign (Spring Cloud) | Khai báo interface | Tùy cấu hình | Dự án đang dùng Spring Cloud |

```java
RestClient rest = RestClient.builder()
        .requestFactory(new JdkClientHttpRequestFactory(CLIENT))  // dùng lại HttpClient đã cấu hình ở §4
        .baseUrl("https://api.example.com")
        .build();
Invoice inv = rest.get().uri("/invoices/{id}", 42).retrieve().body(Invoice.class);
```

Lỗi hay gặp: tạo `RestClient` hay `WebClient` mới trong từng method. Mỗi lần như vậy có thể kéo theo một pool kết nối mới, đúng như dòng "client mới cho mỗi request" ở §3.

<span id="resilience-retry-circuit-breaker-timeout"></span>

## 9. Retry và circuit breaker

`HttpClient` của JDK **không tự retry** lỗi của ứng dụng: 500 là một response bình thường, bạn tự đọc status. Khi thêm retry, cần trả lời ba câu:

1. **Có an toàn để làm lại không?** `GET` thường an toàn. `POST /payments` thì không, trừ khi API nhận một khóa idempotency để server nhận ra lần gửi lặp.
2. **Làm lại bao nhiêu lần, cách nhau bao lâu?** Lùi dần (backoff) có độ ngẫu nhiên, và có tổng thời gian tối đa. Retry ngay lập tức khi đích đang quá tải chỉ làm nó quá tải thêm.
3. **Khi đích hỏng hẳn thì sao?** Circuit breaker (Resilience4j...) ngừng gọi một lúc, trả lỗi ngay, để thread và kết nối không bị giữ.

gRPC có sẵn cơ chế retry khai báo trong service config; [gRPC & Protobuf §6](grpc_protobuf.md) đo cơ chế này.

## 10. Nagle và delayed ACK: vì sao keep-alive có thể chậm thêm 40 ms

Lần chạy đầu của lab J41 cho một kết quả ngược đời: dùng chung client (1 kết nối) mất **1.007 ms** cho 20 request, còn tạo client mới mỗi lần chỉ mất **87 ms**. Đo từng request thì thấy mỗi request trên kết nối giữ lại mất **43–50 ms**.

Nguyên nhân nằm ở server, không ở client. Hai cơ chế cũ của TCP gặp nhau:

- **Nagle** ([RFC 896](https://www.rfc-editor.org/rfc/rfc896)): khi bên gửi còn dữ liệu chưa được xác nhận, gói nhỏ tiếp theo phải chờ ACK rồi mới gửi.
- **Delayed ACK** ([RFC 1122 §4.2.3.2](https://www.rfc-editor.org/rfc/rfc1122#section-4.2.3.2)): bên nhận không ACK ngay mà chờ một chút, để gộp ACK vào dữ liệu nó sắp gửi.

Server ghi response thành nhiều lần nhỏ. Lần ghi sau bị Nagle giữ lại để chờ ACK, còn client thì đang trì hoãn ACK: hai bên chờ nhau cho tới khi timer delayed ACK hết, cỡ 40 ms. Server thử nghiệm của JDK để Nagle bật theo mặc định; bật thuộc tính `sun.net.httpserver.nodelay=true` ([module `jdk.httpserver`](https://docs.oracle.com/en/java/javase/21/docs/api/jdk.httpserver/module-summary.html)) thì mỗi request còn **1 ms**, và dùng chung client không còn chậm hơn (89 so với 111 ms ở lần chạy đó; khác biệt cỡ này là nhiễu). Lab giữ cả hai lần đo.

Bài học không phải "tránh keep-alive", mà là: khi một con số đi ngược với lý thuyết, đo từng request và tìm cơ chế trước khi kết luận. Server production (Tomcat, Netty, Jetty) mặc định bật `TCP_NODELAY`; còn server tự viết trên socket thì phải tự bật bằng `socket.setTcpNoDelay(true)`.

<span id="when-chon-client-nao"></span>

## 11. Chọn client nào

| Tình huống | Chọn | Kèm theo |
|---|---|---|
| Thư viện, công cụ dòng lệnh, không dùng Spring | JDK `HttpClient` | Một client dùng chung, hai timeout |
| Ứng dụng Spring MVC mới | `RestClient` | Chọn rõ thư viện bên dưới và đặt timeout ở đó |
| Code cũ dùng `RestTemplate` | Chuyển dần sang `RestClient` trước khi `RestTemplate` bị gỡ ở một bản sau (hai lớp dùng chung request factory nên chuyển được từng chỗ) | Kiểm timeout của request factory ngay |
| Ứng dụng WebFlux, gọi song song nhiều API | `WebClient` | Không gọi `block()` trên thread event loop ([Reactive §5](reactive.md)) |
| Nhiều endpoint của một dịch vụ | HTTP service client hoặc Feign | Cấu hình timeout cho từng client |
| Dịch vụ nội bộ cần hợp đồng chặt, streaming | gRPC | [gRPC & Protobuf](grpc_protobuf.md) |

<span id="trade-offs"></span>

## 12. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Không có timeout mặc định | Javadoc `HttpClient`, `HttpRequest.Builder` | Không cắt nhầm các lời gọi dài hợp lệ (tải file lớn) | Quên đặt thì treo theo đích (lab J41) |
| Pool không giới hạn | `ConnectionPool` | Không tự xếp hàng request, không deadlock vì chờ pool | Tăng tải đột ngột thành tăng kết nối tới đích (lab J41: 50 → 50) |
| Giữ kết nối nhàn rỗi 30 giây (JDK 21) | `HttpClientImpl` | Ít kết nối "chết" do firewall cắt sau vài phút | Lưu lượng thưa thì phải bắt tay lại thường xuyên hơn JDK 11 |
| Không tự đi theo redirect | Javadoc `HttpClient` | Không bị dẫn sang host lạ mà không biết | Phải bật `NORMAL` nếu API dùng redirect |
| Request timeout dừng ở header | `MultiExchange` | Không cắt việc đọc body lớn hợp lệ | Body nhỏ giọt không bị cắt |

<span id="real-world-usage"></span>

## 13. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Thread dump có nhiều thread đứng ở `HttpClient.send` hay `SocketInputStream.read` | Không có request timeout, đích treo | Thread dump; tìm chỗ tạo request thiếu `.timeout` (lab J41) |
| Thread đứng ở `connect`, rất lâu mới lỗi | Không có connect timeout, đích không nhận kết nối | Lab J41; `ss -tn state syn-sent` trên máy gọi |
| Đích báo quá nhiều kết nối từ bạn lúc cao điểm | Pool không giới hạn, nhiều request đồng thời | Lab J41 (50 → 50); thêm `Semaphore` hoặc giới hạn ở request factory |
| Hàng nghìn cổng ở trạng thái `TIME_WAIT` | Tạo client mới cho mỗi request | `ss -tan state time-wait`; lab J41 (20 → 20) |
| Mỗi request trên kết nối giữ lại chậm khoảng 40 ms | Nagle + delayed ACK ở server hay client tự viết | §10; bật `TCP_NODELAY` |
| Nhận 301/302 thay vì dữ liệu | Redirect mặc định `NEVER` | Lab J41; `followRedirects(NORMAL)` |
| `SSLHandshakeException: PKIX path building failed` | Chứng chỉ do CA nội bộ ký, truststore không có | `keytool -list`; thêm CA vào truststore |
| Request vẫn treo dù đã đặt `.timeout` | Header đã về, body đến chậm | §5; thêm `orTimeout` quanh `sendAsync` |

## 14. Tự giải thích theo Feynman

1. Kể sáu chặng của một HTTP call và nói chặng nào được `connectTimeout` chặn, chặng nào được `HttpRequest.timeout` chặn.
2. Vì sao phải dùng chung một `HttpClient`? Trả lời bằng chữ "pool" và "bắt tay".
3. 50 request đồng thời tới cùng một host qua một client: mở bao nhiêu kết nối, và vì sao điều đó có thể làm hại dịch vụ đích?
4. `HttpClient.newHttpClient()` ưu tiên HTTP/2. Vì sao lab J41 vẫn nhận `HTTP_1_1`?
5. Vì sao keep-alive lại có thể chậm hơn mở kết nối mới trong lần đo đầu của lab J41?
6. **Dự đoán (chưa chạy trong lab):** đích là một server HTTPS ở xa, mỗi vòng đi về 30 ms. Ước lượng chênh lệch thời gian giữa "một client dùng chung" và "client mới cho mỗi request" cho 20 request tuần tự.
7. **Phát biểu sai:** "Đặt `.timeout(Duration.ofSeconds(5))` là request không bao giờ chạy quá 5 giây". Sửa lại.
8. **Đổi một dữ kiện:** chạy phần "50 request đồng thời" của lab J41 với `-Djdk.httpclient.connectionPoolSize=5`. Mở bao nhiêu kết nối, và sau khi 50 request xong thì pool giữ lại bao nhiêu?

**Sai câu nào thì đọc lại:** câu 1 → §1, §5 · câu 2 → §3 · câu 3 → §3 · câu 4 → §3 · câu 5 → §10 · câu 6 → §1, §3 · câu 7 → §5 · câu 8 → §3.

??? note "Đáp án"
    1. DNS, kết nối TCP, bắt tay TLS, gửi request, chờ response (status + header), đọc body. `connectTimeout` chỉ chặn chặng 2. `HttpRequest.timeout` chặn từ lúc gửi tới khi có status và header, gồm cả kết nối và TLS nếu phải mở kết nối mới (lab J41, r31: chỉ đặt `.timeout(1 s)` vẫn dừng sau 1.000 ms với `HttpConnectTimeoutException`), nhưng không chặn chặng 6 (§5, đọc từ mã nguồn).
    2. Mỗi client có pool riêng. Dùng chung thì request sau lấy lại kết nối đã mở, bỏ qua DNS, bắt tay TCP và TLS. Lab J41: 1 kết nối so với 20 kết nối cho 20 request.
    3. 50 kết nối (lab J41, cả JDK 21 và 11), vì pool không giới hạn số kết nối đang dùng. Dịch vụ nhỏ có giới hạn kết nối hoặc thread; một đợt tăng tải phía bạn có thể làm nó từ chối kết nối của mọi khách hàng khác.
    4. Đích là `http` thường. Client gửi header `Upgrade: h2c` để hỏi nâng cấp (lab J41: 20/20 request), server thử nghiệm không hỗ trợ nên trả lời bằng HTTP/1.1. HTTP/2 qua TLS thì thỏa thuận bằng ALPN.
    5. Server thử nghiệm để Nagle bật. Server ghi response thành nhiều lần nhỏ; lần ghi sau chờ ACK, còn client trì hoãn ACK, nên mỗi request mất 43–50 ms. Bật `sun.net.httpserver.nodelay=true` thì còn 1 ms (lab J41).
    6. Client mới mỗi lần: mỗi request thêm khoảng 1 vòng đi về cho TCP và 1–2 vòng cho TLS 1.3/1.2, tức khoảng 60–90 ms × 20 = 1,2–1,8 giây chênh lệch, chưa kể CPU cho bắt tay. Dùng chung client thì chỉ trả chi phí này một lần. (Suy luận từ số vòng đi về của bắt tay; lab J41 chạy trên loopback nên không đo được.)
    7. Timeout chỉ tính tới lúc nhận status và header. Body đến chậm sau đó không bị cắt (§5, đọc từ `MultiExchange`); thời gian DNS cũng không có timeout riêng. Muốn chặn tổng thời gian thì bọc `sendAsync(...).orTimeout(...)`.
    8. Vẫn mở 50 kết nối: `jdk.httpclient.connectionPoolSize` chỉ giới hạn số kết nối **nhàn rỗi** pool giữ lại, không giới hạn số kết nối đang dùng (`ConnectionPool`: kiểm tra `MAX_POOL_SIZE` chỉ nằm ở đường trả kết nối về pool). Sau khi 50 request xong, pool giữ tối đa 5 kết nối và đóng phần còn lại. Muốn giới hạn số kết nối đồng thời thì tự dùng `Semaphore`. (Suy luận từ mã nguồn `ConnectionPool` 21; lab J41 chưa chạy với thuộc tính này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (HTTP/1.1 hay HTTP/2, có timeout hay không, JDK 11 hay 21) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 15. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r27`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J41
```

`HttpLab` dựng một server `com.sun.net.httpserver` trên `127.0.0.1` với ba endpoint (`/fast`, `/slow?ms`, `/moved`), rồi gọi bằng `HttpClient`. Runner chạy chương trình ba lần: JDK 21 có `-Dsun.net.httpserver.nodelay=true` (lần đo chính), JDK 21 không có cờ này (minh họa Nagle ở §10), và JDK 11 có cờ. Ca connect timeout dùng một `ServerSocket` có `backlog` = 1 mà không bao giờ gọi `accept()`.

Tự thử thêm (chưa chạy trong lab): câu 6 với một server HTTPS thật ở xa; một server gửi header rồi gửi body nhỏ giọt để thấy `.timeout` không cắt.

!!! note "Java 11 khác gì"
    `HttpClient` có từ JDK 11 với cùng API, cùng mặc định không timeout và pool không giới hạn (lab J41 chạy trên cả hai bản). Hai khác biệt: kết nối nhàn rỗi được giữ 1.200 giây trên JDK 11 so với 30 giây trên JDK 21; và JDK 21 thêm `close()`, `shutdown()`, `shutdownNow()` (`HttpClient` là `AutoCloseable` từ 21; lab J41: false trên 11). Trên JDK 11, client không đóng được chủ động, nên càng phải dùng chung một client thay vì tạo mới. Virtual thread để gọi `send` đồng bộ rẻ chỉ có từ JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 16. Học tiếp

- [gRPC & Protobuf](grpc_protobuf.md): deadline, retry khai báo và HTTP/2 multiplexing.
- [Observability](observability.md): đo thời gian từng lời gọi ra ngoài và theo vết qua nhiều dịch vụ.
- [Virtual threads](../modern/virtual_threads.md): vì sao `send` đồng bộ trên virtual thread là đủ cho đa số ứng dụng.
- [Reactive](reactive.md): `WebClient` và mô hình không chặn.
