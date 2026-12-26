---
title: "gRPC & Protobuf – Java"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "gRPC Java 1.84.1, Protobuf Java 4.36.2 (protoc 4.36.2, plugin protoc-gen-grpc-java 1.84.1), các bản Spring Boot 4.2.1 quản lý; Spring gRPC 1.1; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J42; khung \"Java 11 khác gì\""
source_count: 27
---

# gRPC & Protobuf – Java

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Networking & HTTP](networking_http.md), [Serialization](serialization.md) · Học tiếp: [Messaging](messaging.md), [Observability](observability.md).

**Bài này dành cho ai:** người thiết kế hoặc gọi API nội bộ bằng gRPC, cần sửa file `.proto` mà không làm hỏng client cũ, và muốn biết gRPC làm gì khi server chậm hay lỗi.

**Học xong bạn làm được:**

1. Tính bằng tay số byte của một message Protobuf và giải thích vì sao thêm field thì an toàn còn dùng lại số field thì không.
2. Đặt deadline, retry và giới hạn kích thước đúng chỗ, và biết mặc định của từng thứ.
3. Chọn giữa gRPC, REST và messaging cho một luồng gọi cụ thể.

Nguồn: [Protobuf: proto3](https://protobuf.dev/programming-guides/proto3/), [Encoding](https://protobuf.dev/programming-guides/encoding/), [Field presence](https://protobuf.dev/programming-guides/field_presence/), [JSON mapping](https://protobuf.dev/programming-guides/json/), [Dos and Don'ts](https://protobuf.dev/programming-guides/dos-donts/); [gRPC over HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md), [Deadlines](https://grpc.io/docs/guides/deadlines/), [Retry](https://grpc.io/docs/guides/retry/), [Status codes](https://grpc.io/docs/guides/status-codes/). Số đo lấy từ lab **J42** (`docs/java/labs/c3app/src/main/java/lab/GrpcLab.java`, `c3app/src/main/proto/order.proto`), lần chạy `t11-lab-2026-12-26-r27`: server và client gRPC chạy trên `localhost` qua Netty (HTTP/2 thật), 4 CPU.

<span id="1-protocol-buffers-protobuf"></span>
<span id="what-protobuf-la-gi"></span>

## 1. Protobuf: dữ liệu không mang tên field

JSON gửi kèm tên của mọi field: `{"id":42,"note":"gift"}`. Protobuf thì không. Hai bên giữ chung một file `.proto`, trong đó mỗi field có một **số**. Trên dây chỉ còn số field, kiểu mã hóa và giá trị.

```proto
syntax = "proto3";
message OrderV2 {
  int64 id = 1;
  string note = 2;
  int32 qty = 3;               // scalar proto3 thường: 0 và "không đặt" trông giống nhau
  optional string coupon = 4;  // "optional" sinh thêm hasCoupon()
}
```

Mỗi field trên dây bắt đầu bằng một **tag** = `(số field << 3) | kiểu dây` ([Encoding](https://protobuf.dev/programming-guides/encoding/)). Kiểu dây 0 là varint (số nguyên mã hóa 7 bit mỗi byte), kiểu 2 là "độ dài + dữ liệu" (chuỗi, bytes, message con). Với số field từ 1 tới 15, tag nằm gọn trong 1 byte.

Tính tay message của lab J42, `id = 42, note = "gift", qty = 5, coupon = "SALE"`:

| Field | Tag | Giá trị | Byte |
|---|---|---|---|
| `id = 42` | `1 << 3 | 0` = `0x08` | varint `42` (1 byte) | 2 |
| `note = "gift"` | `2 << 3 | 2` = `0x12` | độ dài `4` + 4 byte | 6 |
| `qty = 5` | `3 << 3 | 0` = `0x18` | varint `5` | 2 |
| `coupon = "SALE"` | `4 << 3 | 2` = `0x22` | độ dài `4` + 4 byte | 6 |
| **Tổng** | | | **16** |

Lab J42 đo đúng 16 byte. Cùng dữ liệu đó ở dạng JSON gọn, `{"id":"42","note":"gift","qty":5,"coupon":"SALE"}`, là 48 byte (đếm tay), vì phải mang cả tên field và dấu ngoặc. Lab J42 đo một ca nhỏ hơn: message chỉ có `id = 9007199254740993` là 9 byte Protobuf so với 25 byte JSON.

<span id="how-proto-file-syntax"></span>

## 2. Sửa `.proto` mà không làm hỏng client cũ

Vì trên dây chỉ có số field, **số field là hợp đồng**, còn tên field chỉ là nhãn cho code. Lab J42 cho ba bên đọc cùng dữ liệu:

| Thí nghiệm | Kết quả lab J42 | Nghĩa là |
|---|---|---|
| Service cũ (biết `OrderV1`: `id`, `note`) đọc message `OrderV2` rồi chuyển tiếp nguyên vẹn | Service cũ thấy `id = 42` và giữ **2 field lạ**; bên nhận cuối đọc lại được `qty = 5`, `coupon = "SALE"` | Thêm field mới là an toàn; proto3 giữ field lạ khi parse rồi ghi lại |
| `qty = 0` so với không đặt `qty` | Cả hai đều 2 byte và `equals` = `true` | Scalar proto3 không phân biệt được "bằng 0" với "không gửi" |
| `coupon = ""` so với không đặt | `hasCoupon()` = `true` so với `false` | Khai báo `optional` khi cần biết field có được gửi hay không |
| Một bản sửa dùng lại số 1 cho field `string id` | `id` đọc ra **chuỗi rỗng**, giá trị cũ thành 1 field lạ, **không có exception** | Đổi kiểu hay dùng lại số field làm mất dữ liệu trong im lặng |

Quy tắc rút ra, khớp với [Dos and Don'ts](https://protobuf.dev/programming-guides/dos-donts/):

- Thêm field mới với số mới: an toàn cả hai chiều.
- Xóa field: đánh dấu `reserved 3; reserved "qty";` để không ai dùng lại số hay tên đó.
- Không đổi kiểu của một số field đã dùng, không dùng lại số đã xóa.
- Đổi tên field: an toàn cho dạng nhị phân, nhưng **không** an toàn cho JSON mapping, vì JSON dùng tên.

!!! warning "Dễ nhầm"
    "Protobuf báo lỗi khi dữ liệu sai schema". Lab J42 cho thấy điều ngược lại: field bị dùng lại số với kiểu khác bị bỏ sang danh sách field lạ, còn field mới thì nhận giá trị mặc định. Không có exception nào. Lỗi chỉ lộ ra khi ai đó thấy dữ liệu trống.

**JSON mapping.** `JsonFormat` của `protobuf-java-util` in `OrderV2{id = 9007199254740993, qty = 0}` thành `{"id":"9007199254740993"}` (lab J42): số `int64` thành **chuỗi**, và field bằng giá trị mặc định bị bỏ. Lý do là JavaScript chỉ biểu diễn chính xác số nguyên tới 2^53 ([JSON mapping](https://protobuf.dev/programming-guides/json/)). Frontend đọc JSON này phải chờ chuỗi, không phải số.

<span id="how-code-generation"></span>

## 3. Từ `.proto` tới code Java

`protoc` sinh lớp message (builder, parser), còn plugin `protoc-gen-grpc-java` sinh lớp `XxxGrpc` chứa stub cho client và lớp cơ sở cho server. Lab J42 dùng `protobuf-maven-plugin` với `os-maven-plugin` để tải đúng bản `protoc` cho hệ điều hành; cấu hình đầy đủ ở `docs/java/labs/c3app/pom.xml`.

Phiên bản phải khớp nhau: `protoc` và `protobuf-java` cùng bản (lab: 4.36.2), plugin gRPC cùng bản với thư viện gRPC (lab: 1.84.1). Code sinh bởi `protoc` mới chạy với runtime cũ hơn thường không được.

<span id="2-grpc-server-implementation"></span>
<span id="how-unary-streaming-server"></span>

## 4. Một lời gọi gRPC trên dây

gRPC chạy trên HTTP/2 ([gRPC over HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)). Mỗi lời gọi là một **stream** HTTP/2:

1. Client gửi header: `:path = /lab.Worker/Run`, `content-type: application/grpc`, và `grpc-timeout` nếu có deadline.
2. Mỗi message đi trong một khung: 1 byte cờ nén, 4 byte độ dài, rồi các byte Protobuf.
3. Server trả message rồi kết thúc bằng **trailer** `grpc-status` (và `grpc-message` nếu có). Status nằm ở trailer, nên một response có thể gửi xong dữ liệu rồi mới báo lỗi.

Nhiều stream đi chung một kết nối TCP. Đó là lý do một `ManagedChannel` đủ cho cả ứng dụng.

| Kiểu RPC | Khai báo | Dùng khi |
|---|---|---|
| Unary | `rpc Run(Work) returns (Done)` | Hỏi một câu, nhận một câu trả lời |
| Server streaming | `returns (stream Update)` | Server đẩy nhiều cập nhật |
| Client streaming | `rpc Upload(stream Chunk) returns (Summary)` | Client gửi nhiều phần |
| Bidirectional | `rpc Chat(stream Msg) returns (stream Msg)` | Hai bên gửi xen kẽ |

Với streaming, HTTP/2 có **flow control**: bên nhận chưa đọc thì bên gửi phải chờ ([Flow control](https://grpc.io/docs/guides/flow-control/)). Trong grpc-java, server nên kiểm `isReady()` của `ServerCallStreamObserver` trước khi đẩy tiếp, nếu không message dồn trong bộ nhớ.

<span id="how-spring-boot-grpc-config"></span>

**Spring.** Spring Boot 4.2.1 quản lý [Spring gRPC](https://docs.spring.io/spring-grpc/reference/server.html) 1.1.2, dự án chính thức của Spring: nó dựng server từ các bean `BindableService` và tạo channel từ cấu hình. Code cũ hay dùng `net.devh:grpc-spring-boot-starter`, một thư viện cộng đồng độc lập.

<span id="3-grpc-client"></span>
<span id="how-stub-types"></span>

## 5. Client: channel và stub

```java
ManagedChannel channel = Grpc.newChannelBuilder("orders:9090", TlsChannelCredentials.create()).build(); // một lần, dùng chung
WorkerGrpc.WorkerBlockingStub stub = WorkerGrpc.newBlockingStub(channel)
        .withDeadlineAfter(500, TimeUnit.MILLISECONDS);   // stub rẻ, deadline gắn vào stub mới mỗi lần gọi
Done d = stub.run(work);
```

| Stub | Gọi thế nào |
|---|---|
| `newBlockingStub` | Chặn thread tới khi có kết quả; hợp với virtual thread |
| `newStub` (async) | Truyền `StreamObserver`, nhận callback |
| `newFutureStub` | Trả `ListenableFuture` (chỉ cho unary) |

Lab J42 đo 200 lời gọi unary: dùng chung channel **686 µs** mỗi lời gọi, tạo channel mới cho mỗi lời gọi **1.673 µs**, chậm gấp khoảng 2,4 lần ngay trên loopback. Qua mạng thật có TLS, mỗi channel mới còn tốn thêm vài vòng đi về để bắt tay (suy luận). Channel phải được `shutdown()` khi ứng dụng dừng.

!!! warning "Dễ nhầm"
    Một kết nối HTTP/2 sống lâu nghĩa là load balancer tầng TCP (L4) gửi **mọi** lời gọi của một client về cùng một backend. Thêm backend mới không làm tải chia đều. Cách xử lý là cân bằng tải phía client (name resolver trả nhiều địa chỉ, policy `round_robin`) hoặc proxy hiểu HTTP/2 như Envoy ([gRPC load balancing](https://grpc.io/blog/grpc-load-balancing/)). Lab J42 chỉ có một server nên không đo hiện tượng này.

<span id="5-deadline-retry-resilience"></span>
<span id="how-deadline-propagation"></span>

## 6. Deadline, retry và giới hạn kích thước

**Deadline.** gRPC không có deadline mặc định ([Deadlines](https://grpc.io/docs/guides/deadlines/)). Lab J42:

| Ca | Kết quả |
|---|---|
| Server làm 2 giây, client không đặt deadline | Client chờ đủ **2.002 ms** |
| Cùng server, client đặt `withDeadlineAfter(300 ms)` | `DEADLINE_EXCEEDED` sau **303 ms** |
| Server có thấy client bỏ cuộc không? | Có (`Context.isCancelled()` = true), nhưng **vẫn làm hết 2 giây** vì code không kiểm tra |
| Service A (deadline 1.000 ms) gọi tiếp service B trong cùng `Context` | B thấy còn **999 ms**; không có deadline thì B thấy "không có" |

Deadline là một **mốc thời gian**, không phải một khoảng: khi A gọi B trong cùng `Context`, grpc-java tự gửi phần thời gian còn lại qua header `grpc-timeout`. Nhờ vậy cả chuỗi dừng cùng lúc thay vì B tiếp tục làm việc cho một lời gọi A đã bỏ. Nhưng việc dừng **trong** server là trách nhiệm của code: vòng lặp dài hay lời gọi DB phải kiểm `Context.current().isCancelled()` hoặc đăng ký listener hủy ([Cancellation](https://grpc.io/docs/guides/cancellation/)).

<span id="how-retry-policy-trong-service-config"></span>

**Retry.** Lab J42, server trả `UNAVAILABLE` hai lần đầu rồi mới thành công:

| Cấu hình client | Kết quả | Server nhận bao nhiêu lần |
|---|---|---|
| Không có retry policy | `UNAVAILABLE` tới thẳng code gọi | 1 |
| Service config `retryPolicy {maxAttempts: 3, retryableStatusCodes: [UNAVAILABLE]}` | `OK` | 3 |

Retry khai báo trong service config ([Retry](https://grpc.io/docs/guides/retry/), [service config](https://github.com/grpc/grpc/blob/master/doc/service_config.md)), không cần viết vòng lặp. Mọi lần thử dùng chung **một** deadline. Chỉ liệt kê mã lỗi mà làm lại là an toàn: `UNAVAILABLE` thường nghĩa là lời gọi chưa được xử lý, nhưng **không phải lúc nào cũng vậy** (kết nối có thể đứt sau khi server đã chạy xong handler); tài liệu gRPC ghi rõ không phải lúc nào cũng an toàn khi thử lại thao tác không idempotent ([Status codes](https://grpc.io/docs/guides/status-codes/)). `DEADLINE_EXCEEDED` càng không, vì server có thể đã làm xong. Chỉ bật retry cho method idempotent, hoặc method nhận khóa idempotency ([Networking & HTTP §9](networking_http.md)).

**Giới hạn kích thước.** Mặc định mỗi message nhận vào tối đa **4 MiB** (`GrpcUtil.DEFAULT_MAX_MESSAGE_SIZE` trong [mã nguồn 1.84.1](https://github.com/grpc/grpc-java/blob/v1.84.1/core/src/main/java/io/grpc/internal/GrpcUtil.java)). Lab J42: response 3 MiB thành công; 5 MiB thì `RESOURCE_EXHAUSTED: gRPC message exceeds maximum size 4194304`; nâng `withMaxInboundMessageSize(8 MiB)` thì thành công. Giới hạn áp ở **bên nhận**. Dữ liệu lớn nên chia thành stream nhiều message nhỏ thay vì nâng giới hạn.

<span id="how-grpc-status-codes"></span>

## 7. Lỗi: status code và chuyện lộ thông tin

gRPC có 17 status code ([Status codes](https://grpc.io/docs/guides/status-codes/)). Lab J42 cho server lỗi theo hai cách:

| Server làm gì | Client nhận |
|---|---|
| `onError(Status.UNAVAILABLE.withDescription("try again"))` | `UNAVAILABLE`, mô tả `try again` |
| Ném `IllegalStateException("db password=... rejected")` không bắt | `UNKNOWN`, mô tả `Application error processing RPC` |

Exception không bắt **không** gửi message của nó sang client; câu "Application error processing RPC" có sẵn trong [`ServerImpl`](https://github.com/grpc/grpc-java/blob/v1.84.1/core/src/main/java/io/grpc/internal/ServerImpl.java). Nhưng lab J42 thấy toàn bộ message, kể cả chuỗi giả lập mật khẩu, nằm trong **log của server** ở mức `SEVERE`. Không gửi sang client không có nghĩa là không lộ: đừng đưa dữ liệu nhạy cảm vào message của exception.

Nên ánh xạ exception sang status rõ ràng (một `ServerInterceptor`, hoặc exception handler của Spring gRPC), để client phân biệt được `NOT_FOUND`, `INVALID_ARGUMENT`, `UNAVAILABLE`... và quyết định có retry hay không.

<span id="4-interceptors-cross-cutting-concerns"></span>
<span id="how-server-interceptor"></span>

## 8. Interceptor

Interceptor là chỗ đặt việc chung cho mọi lời gọi, giống filter của HTTP:

```java
class AuthInterceptor implements ServerInterceptor {
    static final Metadata.Key<String> AUTH = Metadata.Key.of("authorization", Metadata.ASCII_STRING_MARSHALLER);
    public <Q, R> ServerCall.Listener<Q> interceptCall(ServerCall<Q, R> call, Metadata headers, ServerCallHandler<Q, R> next) {
        if (!valid(headers.get(AUTH))) {
            call.close(Status.UNAUTHENTICATED.withDescription("missing token"), new Metadata());
            return new ServerCall.Listener<>() { };
        }
        return next.startCall(call, headers);
    }
}
```

Việc hay đặt ở interceptor: xác thực, ghi log, đo thời gian ([Observability](observability.md)), ánh xạ exception sang status, đặt deadline mặc định cho client.

<span id="6-compare-trade-offs"></span>
<span id="compare-grpc-vs-rest-vs-graphql"></span>

## 9. Chọn gRPC, REST hay messaging

| Tiêu chí | gRPC | REST/JSON | Messaging ([Messaging](messaging.md)) |
|---|---|---|---|
| Hợp đồng | `.proto` bắt buộc, sinh code | Tùy (OpenAPI nếu có) | Schema của message |
| Kích thước dữ liệu | Nhỏ (lab J42: 9 byte so với 25 byte JSON cho cùng một `id`) | Lớn hơn, đọc được bằng mắt | Tùy định dạng |
| Gọi từ trình duyệt | Cần gRPC-Web và proxy | Trực tiếp | Không |
| Streaming hai chiều | Có sẵn | Không (cần WebSocket/SSE) | Mô hình khác |
| Bên nhận phải đang chạy | Có | Có | Không |
| Công cụ debug | `grpcurl`, cần file `.proto` | `curl` | Công cụ của broker |
| Cân bằng tải | Cần L7 hoặc phía client | L4 là đủ | Broker lo |

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Trên dây chỉ có số field | Encoding | Nhỏ, đọc nhanh, đổi tên field tự do | Dùng lại số field làm mất dữ liệu trong im lặng (lab J42) |
| Parser giữ field lạ | proto3 | Service ở giữa không làm rơi field mới | Không ai báo khi schema hai bên lệch |
| Scalar proto3 không có "chưa đặt" | Field presence | Message nhỏ, code đơn giản | Không phân biệt 0 với "không gửi" nếu không khai báo `optional` |
| Không có deadline mặc định | Deadlines | Không cắt nhầm lời gọi dài hợp lệ | Quên đặt thì client treo theo server (lab J42) |
| Deadline là mốc thời gian, truyền theo `Context` | Deadlines | Cả chuỗi dịch vụ dừng cùng lúc | Code phải tự kiểm hủy, nếu không vẫn làm việc thừa (lab J42) |
| Giới hạn 4 MiB | `GrpcUtil` | Chặn message khổng lồ làm cạn bộ nhớ | Payload lớn hợp lệ bị từ chối (lab J42) |
| Exception không bắt → `UNKNOWN` không kèm message | `ServerImpl` | Không lộ chi tiết nội bộ cho client | Client không phân loại được lỗi; message vẫn vào log server |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Sau khi deploy, một field luôn rỗng hoặc bằng 0 | Số field bị dùng lại với kiểu khác, hoặc client chưa có field mới | Lab J42; so `.proto` hai bên, dùng `reserved` |
| Không phân biệt được "không gửi" với 0 | Scalar proto3 không có presence | Lab J42; khai báo `optional` hoặc dùng wrapper |
| Frontend đọc sai ID lớn | JSON mapping in `int64` thành chuỗi | Lab J42 (`"9007199254740993"`) |
| Client treo khi server chậm | Không đặt deadline | Lab J42; thread dump thấy lời gọi blocking stub |
| `DEADLINE_EXCEEDED` mà server vẫn tốn CPU | Server không kiểm `Context.isCancelled()` | Lab J42 |
| `UNKNOWN: Application error processing RPC` | Exception không bắt ở server | Lab J42; xem log `SEVERE` của server |
| `RESOURCE_EXHAUSTED: gRPC message exceeds maximum size` | Message nhận vào vượt 4 MiB | Lab J42; chia stream hoặc nâng giới hạn có chủ ý |
| Thêm backend mà tải không chia đều | L4 load balancer giữ kết nối HTTP/2 lâu dài | Đếm lời gọi theo backend; dùng `round_robin` hoặc proxy L7 |
| `UNAVAILABLE` thỉnh thoảng, không tự hồi phục | Không có retry policy | Lab J42; thêm service config |

## 12. Tự giải thích theo Feynman

1. Tính tay số byte của message `id = 42, note = "gift"` (không có field khác) và giải thích từng byte.
2. Vì sao thêm field mới vào `.proto` là an toàn với một service cũ chỉ chuyển tiếp message?
3. Bạn cần biết khách hàng có gửi `discount` hay không, kể cả khi `discount = 0`. Khai báo field thế nào?
4. Deadline khác timeout thế nào khi service A gọi B rồi B gọi C?
5. Vì sao server vẫn làm hết 2 giây dù client đã nhận `DEADLINE_EXCEEDED` sau 300 ms?
6. **Dự đoán (chưa chạy trong lab):** client có retry policy `maxAttempts: 3`, `initialBackoff: 0.05s` (như lab J42) cho `UNAVAILABLE` và deadline 300 ms; server lần nào cũng trả `UNAVAILABLE` sau 200 ms. Server nhận bao nhiêu lần gọi, và client nhận mã lỗi nào?
7. **Phát biểu sai:** "Exception ở server gRPC không bao giờ lộ ra ngoài vì client chỉ thấy `UNKNOWN`". Sửa lại.
8. **Đổi một dữ kiện:** trong lab J42, field `id` của `OrderBroken` đổi từ `string` sang `int32` (cùng kiểu dây varint với `int64`). Kết quả đọc dữ liệu cũ khác gì?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §2 · câu 4 → §6 · câu 5 → §6 · câu 6 → §6 · câu 7 → §7 · câu 8 → §1, §2.

??? note "Đáp án"
    1. 8 byte: `0x08` (field 1, varint) + `0x2A` (42); `0x12` (field 2, độ dài) + `0x04` + 4 byte `g i f t`. Lab J42 đo message có thêm `qty` và `coupon` là 16 byte, khớp với bảng §1.
    2. Service cũ parse và giữ field lạ, rồi ghi lại khi chuyển tiếp. Lab J42: service `OrderV1` thấy 2 field lạ, và bên nhận cuối vẫn đọc được `qty = 5`, `coupon = "SALE"`.
    3. `optional int64 discount = N;` (hoặc wrapper `google.protobuf.Int64Value`). Lab J42: `optional` cho `hasCoupon()` phân biệt `""` với "không gửi"; scalar thường thì 0 và "không gửi" giống nhau đến từng byte.
    4. Timeout là "chờ tối đa X kể từ bây giờ", mỗi chặng tự đặt. Deadline là một mốc thời gian chung; grpc-java truyền phần còn lại qua `grpc-timeout`. Lab J42: A có 1.000 ms, B thấy còn 999 ms. C sẽ thấy ít hơn nữa, và cả chuỗi dừng cùng lúc.
    5. Server biết lời gọi đã bị hủy (`isCancelled()` = true) nhưng `Thread.sleep` không kiểm tra điều đó. gRPC không dừng code của bạn; nó chỉ báo. Code phải tự kiểm hoặc đăng ký listener hủy.
    6. Server nhận 2 lần: lần 1 kết thúc ở 200 ms; grpc-java chờ một khoảng ngẫu nhiên tới `initialBackoff` (tối đa 50 ms), nên lần 2 bắt đầu khoảng 200–250 ms và bị cắt khi tổng deadline 300 ms hết, trước khi có lần 3. Nếu `initialBackoff` từ 0,1 s trở lên, lần 2 có thể không kịp bắt đầu. Client nhận `DEADLINE_EXCEEDED`, không phải `UNAVAILABLE`. (Suy luận từ quy tắc mọi lần thử dùng chung một deadline trong [Retry](https://grpc.io/docs/guides/retry/); lab J42 chưa chạy ca này.)
    7. Client chỉ thấy `UNKNOWN: Application error processing RPC`, nhưng message đầy đủ của exception được ghi vào log của server ở mức `SEVERE` (lab J42). Ai đọc được log là đọc được message. Không đưa dữ liệu nhạy cảm vào message của exception, và ánh xạ exception sang status rõ ràng.
    8. Kiểu dây của `int32` là varint, giống `int64`, nên parser đọc được và `id = 42` khi giá trị nằm trong khoảng `int32`; không còn field lạ. Giá trị vượt `int32` bị cắt bớt bit cao mà không báo lỗi. (Suy luận từ bảng kiểu dây trong [Encoding](https://protobuf.dev/programming-guides/encoding/); lab J42 chỉ chạy biến thể `string`.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (kiểu field, có `optional` hay không, có deadline hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r27`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J42
```

Project Maven `c3app/` được build trong image `maven:3.9-eclipse-temurin-21`; bước build chạy `protoc` để sinh code từ `order.proto`. `GrpcLab` làm phần Protobuf bằng các lớp sinh ra, rồi dựng một server gRPC (Netty) trên cổng ngẫu nhiên và gọi nó qua `localhost`. Log của server được lưu riêng để kiểm việc message của exception đi đâu.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; hai server sau một load balancer L4 để thấy tải không chia đều.

!!! note "Java 11 khác gì"
    gRPC Java 1.84 hỗ trợ Java 8 trở lên ([README 1.84.1](https://github.com/grpc/grpc-java/blob/v1.84.1/README.md)), nên dự án Java 11 dùng được cùng dòng thư viện; định dạng Protobuf trên dây và các quy tắc deadline, retry ở trên không phụ thuộc phiên bản JDK. Lab J42 chỉ chạy trên JDK 21. Khác biệt nằm ở phần quanh nó: Spring gRPC 1.x cần Spring Boot 4, tức Java 17 trở lên; dự án Java 11 thường dùng `grpc-spring-boot-starter` của cộng đồng hoặc tự dựng server. Blocking stub trên virtual thread chỉ có từ JDK 21; trên Java 11, blocking stub chiếm một platform thread mỗi lời gọi.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [Networking & HTTP](networking_http.md): kết nối, timeout và Nagle ở tầng dưới gRPC.
- [Messaging](messaging.md): khi bên nhận không cần đang chạy.
- [Observability](observability.md): đo và theo vết lời gọi gRPC qua nhiều dịch vụ.
- [Serialization](serialization.md): vì sao định dạng có schema an toàn hơn Java serialization.
