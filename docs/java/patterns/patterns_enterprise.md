---
title: "Enterprise & Architectural Patterns"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Resilience4j 2.4.0; Spring Data JPA và Spring Framework theo Spring Boot 4.2.1; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J49, J28, J43; khung \"Java 11 khác gì\""
source_count: 23
---

# Enterprise & Architectural Patterns

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Spring Data JPA](../data/spring_data_jpa.md), [Messaging](../core/messaging.md) · Học tiếp: [Anti-patterns](antipatterns.md), [SQL Server: Data movement](../../sqlserver/integration/data_movement.md).

**Bài này dành cho ai:** người thiết kế service có database, gọi dịch vụ khác và phát sự kiện; người được đề xuất dùng CQRS, event sourcing hay saga và cần biết cái giá trước khi đồng ý.

**Học xong bạn làm được:**

1. Giải thích repository và unit of work làm gì trong Spring Data JPA, và vì sao "sửa entity mà không gọi `save()`" vẫn ghi xuống database.
2. Nói rõ khi nào **không** nên dùng CQRS, event sourcing hay saga.
3. Cấu hình circuit breaker, retry và bulkhead với số liệu thật thay vì dùng mặc định.

Nguồn: [Fowler: Repository](https://martinfowler.com/eaaCatalog/repository.html), [Unit of Work](https://martinfowler.com/eaaCatalog/unitOfWork.html), [CQRS](https://martinfowler.com/bliki/CQRS.html), [Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html), [Circuit Breaker](https://martinfowler.com/bliki/CircuitBreaker.html); [microservices.io: Saga](https://microservices.io/patterns/data/saga.html), [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html); [Azure: Bulkhead](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead); [Resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker), [Retry](https://resilience4j.readme.io/docs/retry), [Bulkhead](https://resilience4j.readme.io/docs/bulkhead). Số đo lấy từ lab **J49** (`docs/java/labs/c3app/src/main/java/lab/PatternsLab.java`, Resilience4j 2.4.0), lần chạy `t11-lab-2026-12-26-r30`; phần JPA dẫn lab J28, phần messaging dẫn lab J43.

<span id="tong-quan"></span>

## 1. Tám pattern, ba nhóm vấn đề

| Nhóm vấn đề | Pattern | Có sẵn ở đâu |
|---|---|---|
| Đọc ghi database mà không trộn SQL vào nghiệp vụ | Repository, Unit of Work | Spring Data JPA, `EntityManager` |
| Một mô hình dữ liệu không phục vụ tốt cả đọc lẫn ghi, hay cần lịch sử | CQRS, Event Sourcing | Tự thiết kế; thư viện chuyên dụng |
| Nhiều dịch vụ, không có giao dịch chung, dịch vụ khác có thể chậm hay chết | Saga, Outbox, Circuit Breaker, Bulkhead | Tự thiết kế; Resilience4j; Debezium |

Ba pattern đầu nhóm hai là **quyết định kiến trúc lớn**, đắt để thêm và rất đắt để gỡ. Bốn pattern nhóm ba thì gần như bắt buộc khi đã có nhiều dịch vụ, và rẻ hơn nhiều so với hậu quả khi thiếu.

<span id="1-repository-pattern"></span>
<span id="what"></span>
<span id="how"></span>
<span id="repository-vs-dao"></span>

## 2. Repository: một collection giả của entity

Repository cho nghiệp vụ một interface giống một collection trong bộ nhớ (`findById`, `save`, `findByCustomer`), và giấu SQL, ánh xạ phía sau ([Fowler: Repository](https://martinfowler.com/eaaCatalog/repository.html)). Spring Data sinh cài đặt từ interface ([Spring Data JPA](../data/spring_data_jpa.md)).

DAO và repository thường bị dùng lẫn. Khác biệt hữu ích khi đọc code: DAO hướng theo **bảng** (một DAO một bảng, method thẳng vào câu lệnh), còn repository hướng theo **aggregate** của nghiệp vụ (một `OrderRepository` lưu cả đơn hàng lẫn các dòng của nó).

Cái giá của sự "giống collection": collection trong bộ nhớ không có N+1, không có giao dịch, không có độ trễ mạng, còn repository thì có. Lab J28 đếm câu SQL thật: `save()` với id tự gán tốn 200 câu cho 100 dòng (mỗi dòng một `SELECT` rồi một `INSERT`), và `deleteAll()` tốn 101 câu cho 100 dòng ([Spring Data JPA](../data/spring_data_jpa.md)).

<span id="2-unit-of-work-pattern"></span>
<span id="what_1"></span>
<span id="how-jpa-entitymanager-la-unit-of-work"></span>

## 3. Unit of Work: ghi lại những gì đã đổi, ghi xuống một lần

Unit of Work theo dõi mọi object đã đọc, thêm, sửa, xóa trong một phiên làm việc, rồi ghi tất cả xuống database khi phiên kết thúc ([Fowler: Unit of Work](https://martinfowler.com/eaaCatalog/unitOfWork.html)). Trong JPA, `EntityManager` cùng persistence context **chính là** unit of work: nó giữ bản chụp của mỗi entity đã nạp, và lúc flush so bản hiện tại với bản chụp để sinh `UPDATE` ([JPA & Hibernate §3](../data/jpa_hibernate.md)).

Hệ quả đo được ở lab J28: sửa một entity đã nạp trong giao dịch mà **không gọi `save()`** thì thay đổi vẫn được ghi; còn với giao dịch `readOnly` thì không ([Spring Data JPA §8](../data/spring_data_jpa.md)). `save()` không phải lệnh "ghi ngay". Nó chỉ đưa entity vào unit of work nếu entity chưa ở đó.

<span id="custom-unit-of-work-non-jpa"></span>

Ngoài JPA (JDBC thuần, `JdbcTemplate`), không có unit of work tự động: mỗi câu lệnh chạy ngay, và giao dịch Spring chỉ gom chúng vào cùng một commit. Tự viết một unit of work hiếm khi đáng công; dùng giao dịch và gọi ghi tường minh là đủ.

<span id="3-cqrs-command-query-responsibility-segregation"></span>
<span id="what_2"></span>
<span id="implementation"></span>

## 4. CQRS: tách mô hình đọc khỏi mô hình ghi

CQRS dùng **hai mô hình**: mô hình ghi giữ quy tắc nghiệp vụ và tính nhất quán; mô hình đọc là dữ liệu dựng sẵn theo đúng hình dạng màn hình cần ([Fowler: CQRS](https://martinfowler.com/bliki/CQRS.html)). Mô hình đọc có thể nằm ở bảng khác, database khác (ví dụ một kho phân tích dạng cột), cập nhật từ sự kiện của mô hình ghi.

<span id="khi-dung-cqrs"></span>
<span id="khi-khong-dung-cqrs"></span>

| Nên dùng khi | Không nên dùng khi |
|---|---|
| Truy vấn đọc khác hẳn cấu trúc ghi (báo cáo tổng hợp nhiều bảng, tìm kiếm toàn văn) | Màn hình chủ yếu là thêm, sửa, xem từng bản ghi |
| Tải đọc lớn gấp nhiều lần tải ghi và cần mở rộng riêng | Người dùng cần thấy ngay điều mình vừa ghi |
| Đã có sẵn luồng sự kiện để cập nhật mô hình đọc | Nhóm chưa vận hành được luồng sự kiện và đối soát |

Cái giá lớn nhất là **mô hình đọc luôn trễ** so với mô hình ghi. Người dùng lưu xong, quay lại danh sách, không thấy bản ghi của mình. Mọi hệ thống CQRS cần trả lời: trễ tối đa bao lâu, đo thế nào, và khi luồng cập nhật mất sự kiện thì đối soát lại ra sao ([Messaging](../core/messaging.md): consumer có thể mất hoặc lặp message).

<span id="4-event-sourcing"></span>
<span id="what_3"></span>
<span id="implementation_1"></span>
<span id="event-store-jdbc-implementation"></span>
<span id="snapshot-pattern-performance"></span>

## 5. Event Sourcing: lưu sự kiện thay vì lưu trạng thái

Event sourcing không lưu "số dư hiện tại = 500" mà lưu chuỗi sự kiện `Deposited(1000)`, `Withdrawn(500)`, và trạng thái hiện tại là kết quả cộng dồn chuỗi đó ([Fowler: Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html)). Bảng sự kiện chỉ thêm, không sửa, không xóa.

| Được | Mất |
|---|---|
| Lịch sử đầy đủ, kiểm toán được từng thay đổi | Truy vấn "mọi tài khoản có số dư > 1 triệu" cần mô hình đọc riêng (gần như bắt buộc đi kèm CQRS) |
| Dựng lại trạng thái tại một thời điểm bất kỳ | Đổi cấu trúc sự kiện là việc khó: sự kiện cũ nằm đó mãi, mọi phiên bản phải đọc được |
| Sự kiện là nguồn để phát ra ngoài | Xóa dữ liệu cá nhân khi khách hàng yêu cầu mâu thuẫn với "không bao giờ xóa" |

Chuỗi sự kiện dài làm việc dựng trạng thái chậm; cách xử lý là lưu **snapshot** định kỳ rồi chỉ cộng các sự kiện sau snapshot. Sealed interface và record hợp để mô tả các loại sự kiện ([Patterns với Java hiện đại](patterns_modern_java.md)).

<span id="5-saga-pattern-distributed-transactions"></span>
<span id="what_4"></span>
<span id="choreography-saga-event-driven-decentralized"></span>
<span id="orchestration-saga-centralized-coordinator"></span>

## 6. Saga: giao dịch dài qua nhiều dịch vụ

Đặt hàng chạm ba dịch vụ: đơn hàng, kho, thanh toán, mỗi cái một database. Không có giao dịch chung. Saga thay giao dịch lớn bằng **một chuỗi giao dịch cục bộ**, mỗi bước có một **bước bù** (compensation) để đảo kết quả nếu bước sau thất bại ([microservices.io: Saga](https://microservices.io/patterns/data/saga.html)):

```text
Tạo đơn (PENDING) → Giữ hàng → Trừ tiền → Xác nhận đơn
                                 └ thất bại → Trả hàng về kho → Hủy đơn
```

| Kiểu | Cách điều phối | Hợp khi | Khó ở đâu |
|---|---|---|---|
| Choreography | Mỗi dịch vụ nghe sự kiện của bước trước rồi phát sự kiện của mình | 2–3 bước, ít nhánh | Không ai nắm toàn cảnh; luồng nằm rải rác trong nhiều dịch vụ |
| Orchestration | Một bộ điều phối gọi lần lượt và giữ trạng thái của saga | Nhiều bước, nhiều nhánh bù | Bộ điều phối là một dịch vụ phải vận hành, và giữ trạng thái bền vững |

Ba điều saga **không** cho bạn: tính cô lập (dịch vụ khác thấy đơn PENDING, thấy hàng đã giữ trước khi saga xong), đảo ngược tuyệt đối (email đã gửi không thu hồi được, bước bù chỉ gửi thêm email "đã hủy"), và miễn phí khỏi lặp (mọi bước và bước bù phải idempotent vì message có thể đến hai lần, [Messaging](../core/messaging.md)).

<span id="6-outbox-pattern-reliable-event-publishing"></span>
<span id="problem"></span>
<span id="solution-write-event-to-db-in-same-transaction-outbox-table"></span>
<span id="outbox-table-schema"></span>
<span id="debezium-cdc-production-alternative"></span>

## 7. Outbox: ghi DB và phát sự kiện mà không mất

Mỗi bước saga phải vừa ghi database của mình vừa phát sự kiện, và hai việc đó không chung giao dịch. Outbox ghi sự kiện vào một bảng trong **cùng giao dịch** với dữ liệu nghiệp vụ, rồi một tiến trình khác chuyển bảng đó ra broker ([microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)). Vấn đề "ghi xong mà gửi chưa xong" được giải thích ở [Messaging §8](../core/messaging.md). Cách làm đúng trên SQL Server, gồm CDC với Debezium và những chỗ dễ sai, nằm ở [SQL Server: Outbox pattern](../../sqlserver/integration/data_movement.md#7-outbox-pattern-khi-can-su-kien-nghiep-vu); bài này không lặp lại.

<span id="7-circuit-breaker-pattern"></span>
<span id="what_5"></span>
<span id="manual-implementation"></span>

## 8. Circuit breaker: ngừng gọi một dịch vụ đang hỏng

Khi dịch vụ đích hỏng, cứ tiếp tục gọi thì mỗi lời gọi tốn trọn timeout, giữ thread và kết nối, và dịch vụ đích không có thời gian hồi phục. Circuit breaker đếm kết quả gần đây và chuyển giữa ba trạng thái ([Fowler: Circuit Breaker](https://martinfowler.com/bliki/CircuitBreaker.html)):

```text
CLOSED (gọi bình thường) ──tỷ lệ lỗi ≥ ngưỡng──▶ OPEN (từ chối ngay)
      ▲                                             │ hết thời gian chờ
      └──── các lời gọi thử thành công ── HALF_OPEN ◀┘ (cho vài lời gọi thử)
```

<span id="resilience4j-production"></span>

Mặc định của Resilience4j 2.4.0 ([`CircuitBreakerConfig`](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-circuitbreaker/src/main/java/io/github/resilience4j/circuitbreaker/CircuitBreakerConfig.java)), lab J49 đọc lại:

| Tham số | Mặc định |
|---|---|
| Ngưỡng tỷ lệ lỗi | 50% |
| Kiểu cửa sổ, kích thước | Đếm theo số lời gọi, 100 lời gọi gần nhất |
| **Số lời gọi tối thiểu trước khi tính tỷ lệ** | **100** |
| Thời gian ở OPEN | 60 giây |
| Số lời gọi thử ở HALF_OPEN | 10 |
| Ngưỡng lời gọi chậm | 60 giây |

Hệ quả của dòng in đậm, lab J49 với breaker mặc định và mọi lời gọi đều lỗi:

| Sau | Trạng thái |
|---|---|
| 10 lời gọi lỗi liên tiếp | Vẫn **CLOSED** |
| Lời gọi lỗi thứ 100 | OPEN |
| Lời gọi tiếp theo | Bị từ chối ngay (`CallNotPermittedException`) |

!!! warning "Dễ nhầm"
    "Có circuit breaker thì đích hỏng sẽ bị chặn ngay". Với mặc định của Resilience4j 2.4.0, breaker chỉ tính tỷ lệ lỗi khi đã có 100 lời gọi trong cửa sổ: lab J49 thấy 10 lỗi liên tiếp vẫn `CLOSED`, tới lời gọi lỗi thứ 100 mới mở. Breaker mặc định cũng gần như không bao giờ mở vì **chậm** (ngưỡng 60 giây), và retry mặc định thử lại mọi exception. Cấu hình theo lưu lượng thật, đặt ngưỡng chậm theo mục tiêu độ trễ, và luôn kèm timeout.

Một dịch vụ nhận 5 request mỗi phút cho một đích nào đó sẽ cần 20 phút lỗi liên tục trước khi breaker mặc định mở. Cấu hình theo lưu lượng thật: lab J49 với cửa sổ 10, tối thiểu 10, chờ 500 ms, 3 lời gọi thử, cho 10 lời gọi mà 5 lỗi chuyển trạng thái đúng chuỗi `CLOSED → OPEN → HALF_OPEN → CLOSED`. Lời gọi trong lúc OPEN bị từ chối, và lời gọi đầu tiên sau thời gian chờ được cho qua để thử.

Ngưỡng lời gọi chậm mặc định 60 giây nghĩa là breaker mặc định gần như không bao giờ mở vì **chậm**, chỉ vì **lỗi**. Dịch vụ đích treo mà client có timeout dài là đúng kiểu sự cố breaker mặc định không bắt được. Đặt `slowCallDurationThreshold` theo mục tiêu độ trễ thật, và luôn kèm timeout ([Networking & HTTP §5](../core/networking_http.md)).

**Retry đi cùng breaker.** Mặc định Resilience4j Retry ([`RetryConfig`](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-retry/src/main/java/io/github/resilience4j/retry/RetryConfig.java)) thử **3 lần**, mỗi lần cách **500 ms**, và thử lại với **mọi** exception. Lab J49: một lời gọi luôn ném `IllegalArgumentException` (số hóa đơn sai) bị thử đủ 3 lần, mất 1.001 ms, rồi mới báo lỗi: thử lại một lỗi dữ liệu không bao giờ thành công. Liệt kê rõ exception được thử lại (`retryExceptions` hoặc `retryOnException`), chỉ thử lại thao tác idempotent, và nhớ rằng retry nhân số lời gọi tới một đích đang khó khăn.

<span id="8-bulkhead-pattern"></span>
<span id="what_6"></span>

## 9. Bulkhead: một đích chậm không được chiếm hết tài nguyên

Tên lấy từ vách ngăn trong thân tàu: một khoang thủng không làm chìm cả tàu ([Azure: Bulkhead](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead)). Trong service, bulkhead giới hạn số lời gọi đồng thời tới **mỗi** đích, để một đích treo không giữ hết thread hay kết nối của bạn.

Mặc định Resilience4j Bulkhead ([`BulkheadConfig`](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-bulkhead/src/main/java/io/github/resilience4j/bulkhead/BulkheadConfig.java)): tối đa **25** lời gọi đồng thời, chờ **0** ms. Lab J49 cho 30 lời gọi cùng lúc, mỗi lời gọi mất 300 ms: **25** được nhận, **5** bị từ chối ngay bằng `BulkheadFullException`. Từ chối ngay là có chủ ý: chờ thì lại giữ thread, đúng điều bulkhead muốn tránh.

TimeLimiter của Resilience4j mặc định cắt sau 1 giây (lab J49 đọc lại giá trị này). Thứ tự ghép khi dùng nhiều lớp là một quyết định thiết kế (retry bên ngoài breaker thì mỗi lần thử được breaker đếm; ngược lại thì không), như mọi decorator ([Structural §3](structural.md)).

<span id="so-sanh-enterprise-patterns"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Unit of work ghi theo thay đổi đã theo dõi | Fowler, JPA | Không phải gọi ghi từng chỗ | Ghi cả thay đổi bạn không định ghi (lab J28) |
| CQRS: mô hình đọc riêng | Fowler | Truy vấn đọc nhanh, mở rộng riêng | Đọc luôn trễ, cần đối soát |
| Event sourcing: chỉ thêm sự kiện | Fowler | Lịch sử đầy đủ | Truy vấn trạng thái cần mô hình đọc; khó xóa dữ liệu |
| Saga thay giao dịch phân tán | microservices.io | Mỗi dịch vụ giữ database riêng | Không cô lập; bước bù không đảo được mọi thứ |
| Breaker cần 100 lời gọi tối thiểu | Resilience4j | Không mở vì vài lỗi ngẫu nhiên | Lưu lượng thấp thì gần như không bao giờ mở (lab J49) |
| Retry mặc định thử mọi exception | Resilience4j | Dùng ngay không cần cấu hình | Thử lại lỗi dữ liệu vô ích, tốn thời gian (lab J49: 1.001 ms) |
| Bulkhead không chờ | Resilience4j | Không giữ thread khi đầy | Đợt tăng tải ngắn bị từ chối (lab J49: 5/30) |

<span id="ghi-chu"></span>

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Thay đổi được ghi dù không gọi `save()` | Unit of work flush entity đã sửa | Lab J28; `readOnly` hoặc tách DTO |
| Người dùng lưu xong không thấy bản ghi trong danh sách | Mô hình đọc CQRS trễ | Đo độ trễ cập nhật mô hình đọc |
| Đích hỏng nhiều phút mà breaker vẫn CLOSED | `minimumNumberOfCalls = 100` với lưu lượng thấp | Lab J49; đặt theo lưu lượng thật |
| Đích treo, breaker không mở | Ngưỡng lời gọi chậm 60 giây, timeout dài | Lab J49 (`slow_call_threshold_s=60`); đặt ngưỡng chậm và timeout |
| Lỗi dữ liệu mất thêm 1 giây mới trả về | Retry mặc định thử lại mọi exception | Lab J49; giới hạn exception được thử lại |
| `BulkheadFullException` lúc cao điểm | Mặc định 25 lời gọi, không chờ | Lab J49; tính lại theo số thread và độ trễ đích |
| Đơn hàng kẹt ở trạng thái PENDING | Saga mất sự kiện hoặc bước bù lỗi | Tìm theo mã saga trong log và outbox |
| Sự kiện của giao dịch đã rollback vẫn được phát | Gửi sự kiện trong giao dịch thay vì qua outbox | [Messaging §8](../core/messaging.md) |

## 12. Tự giải thích theo Feynman

1. Repository khác DAO ở đâu? Vì sao "repository giống collection" là một phép so sánh có giới hạn?
2. Giải thích vì sao sửa một entity đã nạp mà không gọi `save()` vẫn ghi xuống database.
3. Nêu hai tình huống không nên dùng CQRS.
4. Saga không cho bạn ba thứ mà giao dịch database cho. Đó là gì?
5. Vì sao circuit breaker mặc định của Resilience4j vẫn CLOSED sau 10 lỗi liên tiếp?
6. **Dự đoán (chưa chạy trong lab):** một service gọi dịch vụ thanh toán 5 lần mỗi phút, dùng breaker mặc định. Dịch vụ thanh toán trả lỗi 100% từ 10 giờ sáng. Khoảng mấy giờ breaker mở?
7. **Phát biểu sai:** "Retry mặc định của Resilience4j an toàn vì chỉ thử lại lỗi mạng". Sửa lại.
8. **Đổi một dữ kiện:** trong thí nghiệm bulkhead của lab J49, đặt `maxWaitDuration` = 400 ms (mỗi lời gọi vẫn mất 300 ms). Bao nhiêu trong 30 lời gọi được nhận?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §3 · câu 3 → §4 · câu 4 → §6 · câu 5 → §8 · câu 6 → §8 · câu 7 → §8 · câu 8 → §9.

??? note "Đáp án"
    1. DAO hướng theo bảng và câu lệnh; repository hướng theo aggregate nghiệp vụ và cho interface giống collection. Phép so sánh có giới hạn vì collection trong bộ nhớ không có N+1, giao dịch hay độ trễ mạng; lab J28 cho thấy `save()` với id tự gán tốn 200 câu SQL cho 100 dòng.
    2. Persistence context là unit of work: nó giữ bản chụp của entity đã nạp và lúc flush (trước commit) so sánh để sinh `UPDATE`. `save()` chỉ đưa entity vào unit of work; entity đã ở đó thì không cần (lab J28). Với giao dịch `readOnly`, Hibernate không flush nên thay đổi bị bỏ.
    3. Màn hình chủ yếu thêm, sửa, xem từng bản ghi; người dùng cần thấy ngay điều vừa ghi; nhóm chưa vận hành được luồng sự kiện và đối soát.
    4. Cô lập (dịch vụ khác thấy trạng thái trung gian), đảo ngược tuyệt đối (bước bù không thu hồi được email hay thông báo đã gửi), và việc mỗi bước chạy đúng một lần (message có thể lặp, nên mọi bước phải idempotent).
    5. Breaker chỉ tính tỷ lệ lỗi khi đã có ít nhất `minimumNumberOfCalls` = 100 lời gọi trong cửa sổ (lab J49: mở ở lời gọi thứ 100). Trước đó, dù 100% lỗi, nó vẫn CLOSED.
    6. Khoảng 10 giờ 20 phút: cần 100 lời gọi lỗi, với 5 lời gọi mỗi phút là 20 phút. Suốt 20 phút đó mỗi lời gọi vẫn tốn trọn timeout. (Suy luận từ hành vi đo ở lab J49; lab không chạy theo thời gian thực.)
    7. Retry mặc định thử lại **mọi** exception (`DEFAULT_RECORD_FAILURE_PREDICATE` luôn trả true trong mã nguồn 2.4.0), kể cả lỗi dữ liệu. Lab J49: `IllegalArgumentException` bị thử 3 lần, mất 1.001 ms. Phải liệt kê exception được thử lại và chỉ thử thao tác idempotent.
    8. 30: 25 lời gọi chạy ngay; 5 lời gọi còn lại chờ, và sau 300 ms có 25 chỗ được trả, nằm trong 400 ms chờ, nên cả 5 đều được nhận. (Suy luận từ cách bulkhead dùng semaphore có thời gian chờ; lab J49 chỉ chạy mặc định 0 ms.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (lưu lượng, ngưỡng tối thiểu, exception được thử lại, thời gian chờ) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r30`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J49
```

`PatternsLab` nằm trong project `c3app/` (Resilience4j 2.4.0 khai báo thẳng vì Spring Boot không quản lý thư viện này). Nó đọc lại cấu hình mặc định bằng `ofDefaults()`, đếm số lời gọi tới khi breaker mở, ghi lại các lần chuyển trạng thái qua event publisher của breaker, và cho 30 virtual thread cùng gọi qua bulkhead.

Tự thử thêm (chưa chạy trong lab): câu 8; breaker với cửa sổ theo thời gian (`TIME_BASED`) và lời gọi chậm; thứ tự ghép retry bên trong hay bên ngoài breaker.

!!! note "Java 11 khác gì"
    Resilience4j 2.x cần Java 17 ([Resilience4j: getting started](https://resilience4j.readme.io/docs/getting-started)); dự án Java 11 dùng dòng 1.7.x, với cùng các khái niệm và phần lớn cùng mặc định, nhưng nên đọc lại cấu hình của đúng bản đang dùng. Các pattern còn lại (repository, unit of work, CQRS, saga, outbox) không phụ thuộc phiên bản JDK. Thí nghiệm bulkhead trong lab dùng virtual thread, chỉ có từ JDK 21; trên Java 11 dùng thread thường cho cùng kết quả.

## 14. Học tiếp

- [Anti-patterns](antipatterns.md): những lỗi thiết kế lặp đi lặp lại.
- [Messaging](../core/messaging.md): mất và lặp message, nền tảng của saga và outbox.
- [SQL Server: Data movement](../../sqlserver/integration/data_movement.md): CDC, Debezium và outbox trên SQL Server.
- [Networking & HTTP](../core/networking_http.md): timeout, thứ phải có trước khi nói tới circuit breaker.
