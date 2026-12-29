---
title: "Spring Boot — tình huống suy luận và ra quyết định"
topic: springboot
level: advanced
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Java 21; số liệu trong đề là giả định để luyện suy luận, các cơ chế dẫn chiếu bài đã có số đo lab B1–B21"
source_count: 0
---
# Spring Boot: tình huống suy luận và ra quyết định

> Thuật ngữ: [Glossary](glossary.md) · Đọc sau khi xong chặng 4 của [roadmap](roadmap.md#1-uong-hoc).

**Bài này dành cho ai:** người đã đọc các bài của topic và muốn luyện bước khó nhất: từ một triệu chứng trên production, dựng nhiều giả thuyết cạnh tranh, chọn phép đo phân biệt được chúng, rồi ra quyết định có điều kiện. Mỗi tình huống cố ý trải qua nhiều bài, vì sự cố thật hiếm khi chỉ nằm trong một tầng.

**Cách dùng:** với mỗi tình huống, **tự viết** ra giấy trước khi mở phần đối chiếu: (1) ít nhất ba giả thuyết; (2) với mỗi giả thuyết, một phép đo cho kết quả **khác nhau** giữa các giả thuyết; (3) quyết định, rủi ro, tiêu chí dừng; (4) điều kiện khiến bạn đổi quyết định. Khung đầy đủ ở [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu).

Số liệu trong đề là giả định; cơ chế trỏ về các mục đã có số đo lab.

## Tình huống A: database chập chờn, mọi pod bị khởi động lại

**Bối cảnh.** Dịch vụ đặt hàng (Spring Boot 4.2, 6 pod trên Kubernetes, HikariCP mặc định) dùng một SQL Server chung. Tối qua database bị failover, mất kết nối khoảng 40 giây. Trong khoảng đó:

- Cả 6 pod đều bị Kubernetes khởi động lại, một số pod bị khởi động lại hai lần.
- Sau khi database đã ổn, dịch vụ thêm 2–3 phút nữa mới phục vụ bình thường.
- Dashboard cho thấy p99 của mọi endpoint, kể cả `/catalog` (không dùng database), lên khoảng 30 giây trước khi pod bị giết.
- Cấu hình probe: `livenessProbe` và `readinessProbe` cùng trỏ vào `/actuator/health`, `periodSeconds: 10`, `failureThreshold: 3`.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu A: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Liveness trỏ vào health tổng, mà health tổng chứa kiểm tra `db` ([Production §3](springboot_production.md#3-health-liveness-khac-readiness)) | Database DOWN làm `/actuator/health` thành 503 trên mọi pod cùng lúc, Kubernetes giết cả 6 | Lab B18: kiểm tra phụ thuộc DOWN làm health tổng 503 trong khi nhóm liveness vẫn 200. Xem event `Liveness probe failed: HTTP probe failed with statuscode: 503` trùng mốc failover |
    | H2. Thread Tomcat bị giữ chờ kết nối: pool cạn, mỗi request chờ tới `connection-timeout` 30 giây ([Data §2](springboot_data.md#2-pool-ket-noi-hikaricp)) | p99 khoảng 30 giây; `/catalog` chậm theo vì không còn thread Tomcat rảnh | Metric `hikaricp_connections_pending` tăng vọt; thread dump thấy thread `http-nio-*` chờ trong `HikariPool.getConnection` |
    | H3. Pod khởi động lại trong lúc database còn chưa ổn nên khởi động thất bại hoặc chậm, bị liveness giết lần nữa | Lần khởi động lại thứ hai; log có lỗi kết nối lúc khởi động | Event của pod: `Back-off restarting`, thời gian từ lúc khởi động tới lúc bị giết |
    | H4. Open-in-view giữ kết nối suốt request, làm pool cạn nhanh hơn khi truy vấn chậm ([Data §9](springboot_data.md#9-open-in-view-mac-inh-giu-ket-noi-suot-request)) | Số kết nối active bằng số request đang chạy, kể cả request đang làm việc không dính database | Lab B13: 8 request chậm giữ 8 kết nối với open-in-view, 0 khi tắt. So `hikaricp_connections_active` với số request đang xử lý |

    Phép đo đầu tiên nên là **event của Kubernetes cùng mốc thời gian**: lý do giết pod (`Liveness probe failed` với 503 hay timeout). Phép đo này chỉ phân biệt được H1 với H2 khi database **từ chối** kết nối nhanh: kiểm tra `db` trả DOWN ngay, probe nhận 503 (H1), còn timeout thì nghiêng về H2. Trong lúc failover, kết nối thường **treo**: kiểm tra `db` chờ trong `getConnection` tới `connection-timeout` (30 giây, lab B11), vượt xa `timeoutSeconds` mặc định 1 giây của probe, nên H1 cũng hiện ra dưới dạng timeout. Khi đó cần phép đo thứ hai: gọi thẳng `/actuator/health` và `/actuator/health/liveness` trên một pod. Nếu chỉ health tổng chậm hay lỗi, đó là H1. Nếu cả hai cùng chậm, thread Tomcat đã cạn (H2); thread dump của request probe thấy nó xếp hàng chờ thread.

??? note "Đối chiếu A: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** liveness trỏ vào `/actuator/health/liveness`, readiness vào `/actuator/health/readiness`. Lab B18: hai nhóm này mặc định không chứa kiểm tra `db`, nên database sập không làm pod bị giết. Đưa actuator sang `management.server.port` riêng, để probe vẫn được trả lời khi thread Tomcat của ứng dụng đã hết.
    - **Tiếp theo:** đặt `spring.datasource.hikari.connection-timeout` ngắn (vài giây) để request thất bại nhanh thay vì giữ thread 30 giây; tắt open-in-view; trả lỗi rõ ràng (503 kèm thông báo) khi không lấy được kết nối.
    - **Rủi ro:** liveness không còn kiểm database nên một pod "sống nhưng hỏng" (ví dụ kẹt pool vĩnh viễn do lỗi code) sẽ không tự khởi động lại; cần cảnh báo trên `hikaricp_connections_pending` kéo dài.
    - **Tiêu chí dừng:** giải thích được cả ba quan sát: mọi pod cùng bị giết (H1), `/catalog` cũng chậm (H2), và chậm phục hồi (H3: khởi động lại hàng loạt cùng lúc, cộng thời gian khởi động).
    - **Điều kiện đổi quyết định:** nếu event cho thấy probe hết thời gian chờ chứ không phải 503, trọng tâm là H2: cổng management riêng và timeout ngắn quan trọng hơn việc tách nhóm probe.

## Tình huống B: email xác nhận cho đơn không tồn tại, có đơn nhận ba email

**Bối cảnh.** Dịch vụ đặt hàng ghi đơn vào database rồi gửi sự kiện `ORDER_PLACED` lên Kafka trong cùng một method `@Transactional`. Dịch vụ email nghe topic này, ghi bản ghi "đã gửi" vào bảng `emails` rồi gọi nhà cung cấp email. Ngoài ra, một job `@Scheduled(cron = "0 */5 * * * *")` quét các đơn chưa thanh toán sau 30 phút và gửi email nhắc. Hệ thống chạy 3 pod. Khách hàng phản ánh:

- Có email xác nhận cho đơn mà bộ phận chăm sóc không tìm thấy trong hệ thống.
- Có đơn nhận 2–3 email xác nhận giống hệt nhau, thường vào lúc nhà cung cấp email chậm.
- Email nhắc thanh toán luôn đến đúng 3 lần.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu B: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Dual write: `send()` trong transaction rồi transaction rollback (thanh toán bị từ chối, lỗi validate) ([Messaging §6](springboot_messaging.md#6-ghi-database-roi-gui-message-dual-write)) | Email cho đơn không có trong database; tỉ lệ tương ứng tỉ lệ rollback | Lab B14: transaction rollback để lại 0 đơn và 1 message đã giao. Đối chiếu ID đơn trong topic với bảng `orders` |
    | H2. Retry của listener lặp lại tác dụng phụ đã commit: ghi `emails` và gọi nhà cung cấp, rồi một bước sau lỗi hoặc hết thời gian ([Messaging §4.3](springboot_messaging.md#43-retry-lap-lai-tac-dung-phu-a-commit)) | Email trùng xuất hiện khi nhà cung cấp chậm; số bản trùng tới 10 (số lần thử của `DefaultErrorHandler`) | Lab B14: 3 lần chạy listener cho 1 message tạo 3 dòng. Log listener: cùng offset được xử lý nhiều lần |
    | H3. Rebalance của consumer group: xử lý một lô quá `max.poll.interval.ms`, partition chuyển sang pod khác và lô được giao lại ([Messaging §4.1](springboot_messaging.md#41-container-lam-gi)) | Trùng theo cả lô, cùng lúc có log rebalance | Log `Revoking`/`Assigned partitions` trùng mốc thời gian với các bản trùng |
    | H4. Job nhắc thanh toán chạy trên cả 3 pod, không có khóa ([Scheduling §5](springboot_scheduling.md#5-nhieu-instance-moi-instance-eu-chay-job)) | Đúng 3 email nhắc mỗi đơn, đều đặn | Lab B15: hai instance không khóa chạy mỗi nhịp hai lần. Đếm email nhắc theo đơn và so với số pod |

    H4 gần như chắc chắn vì con số "đúng 3" trùng số pod. Với email trùng ngẫu nhiên, phân biệt H2 và H3 bằng log rebalance: có rebalance thì nghiêng về H3, không có thì H2.

??? note "Đối chiếu B: quyết định, rủi ro, điều kiện đổi"

    - **H1:** bỏ `send()` khỏi transaction, dùng outbox: ghi sự kiện vào bảng `outbox` trong cùng transaction, poller gửi sau commit. Lab B14: transaction rollback thì 0 message.
    - **H2, H3 và cả outbox:** outbox giao ít nhất một lần (lab B14: poller lỗi sau khi gửi thì có 2 bản), nên dịch vụ email phải idempotent theo ID sự kiện: chèn ID vào bảng có khóa chính trong cùng transaction với bản ghi "đã gửi", và chỉ gọi nhà cung cấp khi chèn được. Lab B14: consumer idempotent giữ 1 dòng dù listener chạy 3 lần. Gửi kèm khóa idempotency cho nhà cung cấp email nếu họ hỗ trợ, vì lời gọi ra ngoài không rollback được.
    - **H4:** thêm ShedLock cho job, `lockAtMostFor` lớn hơn thời gian quét dài nhất; và đánh dấu "đã nhắc" trên đơn để chạy lại không gửi lần nữa.
    - **Rủi ro:** outbox thêm độ trễ (lab B14: khoảng 150 ms với poller 200 ms) và thêm bảng phải dọn; khóa idempotency cần được giữ đủ lâu để phủ khoảng thời gian có thể giao lại.
    - **Tiêu chí dừng:** mỗi loại phản ánh có đúng một cơ chế giải thích, và phép đo của cơ chế đó khớp (ID đơn không có trong database; offset xử lý nhiều lần; số email nhắc bằng số pod).
    - **Điều kiện đổi quyết định:** nếu email trùng vẫn còn sau khi consumer idempotent, kiểm tra xem khóa chống trùng có phải là offset không (bản gửi lại từ outbox có offset mới) và chuyển sang ID sự kiện.

## Tình huống C: bộ test từ 6 phút lên 40 phút, và lúc xanh lúc đỏ

**Bối cảnh.** Dự án có khoảng 400 lớp test. Sáu tháng trước, CI chạy hết trong 6 phút; nay mất 40 phút. Một số test đỏ khi chạy cả bộ nhưng xanh khi chạy riêng. Những gì đã thay đổi trong sáu tháng:

- Nhiều lớp test thêm `@MockitoBean` cho đúng những gì lớp đó cần.
- Một số test được thêm `@DirtiesContext` "cho chắc" sau khi gặp lỗi dữ liệu lẫn nhau.
- Test API chuyển từ `MockMvc` sang `@SpringBootTest(webEnvironment = RANDOM_PORT)` gọi HTTP thật, vẫn để `@Transactional` trên lớp test.
- Test repository chuyển sang SQL Server qua Testcontainers, mỗi lớp test khai báo một container `static` riêng.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu C: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Mỗi tổ hợp `@MockitoBean` khác nhau là một context mới ([Testing §3](springboot_testing.md#3-context-cache-vi-sao-bo-test-cham)) | Số lần dựng context gần bằng số tổ hợp mock; thời gian tăng theo số lớp có mock riêng | Lab B17: thêm một `@MockitoBean` là context mới. Đếm dòng "Started ... in" trong log test |
    | H2. `@DirtiesContext` vứt context đang được dùng chung, các lớp sau phải dựng lại | Sau mỗi lớp có `@DirtiesContext`, lớp kế tiếp cùng cấu hình dựng lại context | Lab B17: lớp sau `@DirtiesContext` nhận context mới. Đếm số lớp có annotation này |
    | H3. Test qua cổng thật không rollback, dữ liệu ở lại và lẫn giữa các test ([Testing §6](springboot_testing.md#6-transactional-trong-test-mockmvc-rollback-cong-that-thi-khong)) | Test đỏ tùy thứ tự chạy; số dòng trong bảng tăng dần qua các test | Lab B17: `@Transactional` + `RANDOM_PORT` để lại 1 dòng ở test kế tiếp, `MockMvc` để lại 0 |
    | H4. Mỗi lớp test khởi động container SQL Server riêng ([Testing §7](springboot_testing.md#7-h2-hay-database-that-testcontainers)) | Thời gian tăng khoảng vài giây cho mỗi lớp repository | Lab B17: lớp test SQL Server mất 5,3 giây, phần lớn là khởi động container. Đếm container được tạo trong một lần chạy CI |
    | H5. Vượt giới hạn 32 context của cache, context bị đóng rồi dựng lại | Context dựng lại cho cấu hình đã từng gặp | Log `DefaultContextCache` (mức DEBUG) báo eviction; tổng số tổ hợp cấu hình vượt 32 |
    | H6. Container `static` của một lớp test bị dừng khi lớp đó xong, nhưng context trong cache vẫn trỏ tới nó ([Testing §7](springboot_testing.md#7-h2-hay-database-that-testcontainers)) | Lớp test chạy sau, cùng cấu hình, lỗi kết nối database khi chạy cả bộ; chạy riêng thì xanh | Lỗi của lớp đỏ là lỗi kết nối (`Connection refused` tới cổng của container cũ); so container ID lúc dựng context với container đang chạy |

    "Lúc xanh lúc đỏ" có hai ứng viên phân biệt được bằng loại lỗi: H3 cho lỗi dữ liệu (thấy dòng của test khác), H6 cho lỗi kết nối. H3 còn giải thích vì sao người ta đã thêm `@DirtiesContext` (H2) để chữa nó, tức là hai giả thuyết nối nhau. Đo đầu tiên: số context được dựng trong một lần chạy (H1, H2, H5), rồi số container được tạo (H4).

??? note "Đối chiếu C: quyết định, rủi ro, điều kiện đổi"

    - **Gom cấu hình:** vài lớp cơ sở dùng chung một bộ `@MockitoBean`, để mọi lớp test con có cùng khóa cache.
    - **Bỏ `@DirtiesContext` dùng để dọn dữ liệu:** test gọi cổng thật tự dọn dữ liệu của mình (`@AfterEach`, hoặc ID riêng cho mỗi test); test API không cần Tomcat thật thì quay lại `MockMvc` để được rollback.
    - **Một container dùng chung:** khai báo container trong một lớp cấu hình dùng chung (bean `@ServiceConnection` hoặc `@ImportTestcontainers`), để container sống cùng context và không khởi động lại cho mỗi lớp.
    - **Rủi ro:** dùng chung context và container nghĩa là dùng chung trạng thái; test nào sửa dữ liệu dùng chung mà không dọn sẽ làm đỏ test khác. Đi kèm quy ước dọn dữ liệu rõ ràng.
    - **Tiêu chí dừng:** số context giảm về cỡ số tổ hợp cấu hình thực sự khác nhau; test đỏ theo thứ tự biến mất khi chạy với thứ tự ngẫu nhiên.
    - **Điều kiện đổi quyết định:** nếu số context đã nhỏ mà vẫn chậm, chuyển sang đo thời gian dựng mỗi context (bean nào khởi động lâu, có cần `@SpringBootTest` không hay một slice là đủ).

## Tình huống D: job nhập dữ liệu đêm ghi trùng sau khi pod bị khởi động lại

**Bối cảnh.** Một ứng dụng web Spring Boot 4.2 (2 pod) kèm job Spring Batch nhập file giao dịch mỗi đêm, kích hoạt bằng `@Scheduled(cron = "0 0 2 * * *")`. Dự án dùng `spring-boot-starter-batch`. Đêm qua, lúc 2 giờ 20, node bị bảo trì nên pod bị khởi động lại khi job đang chạy dở. Sáng nay:

- Bảng giao dịch có khoảng 40% dòng bị trùng.
- Log cho thấy job chạy ba lần trong đêm: lúc 2 giờ (pod A), lúc 2 giờ (pod B), và lúc 2 giờ 22 ngay khi pod A khởi động lại, không theo lịch cron nào.
- Nhóm vận hành đã thử chạy lại job bằng tay với cùng tham số ngày, và job chạy lại từ đầu thay vì làm tiếp.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu D: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Không có khóa, cả hai pod cùng chạy job lúc 2 giờ ([Scheduling §5](springboot_scheduling.md#5-nhieu-instance-moi-instance-eu-chay-job)) | Hai lần chạy cùng mốc, mỗi pod một lần | Lab B15: hai instance không khóa đều chạy mỗi nhịp |
    | H2. Spring Boot chạy job ngay khi khởi động (`spring.batch.job.enabled` mặc định `true`) ([Scheduling §7.4](springboot_scheduling.md#74-spring-boot-chay-job-ngay-khi-khoi-ong)) | Lần chạy lúc 2 giờ 22 trùng thời điểm pod khởi động, không theo cron | Lab B16: bảng đích đã có đủ dữ liệu ngay khi ứng dụng khởi động xong |
    | H3. Kho metadata của Batch là kho trong bộ nhớ vì chỉ có `spring-boot-starter-batch` ([Scheduling §7.2](springboot_scheduling.md#72-spring-boot-4-hai-loai-job-repository)) | Chạy lại với cùng tham số bắt đầu từ đầu; không có bảng `BATCH_*` trong database | Lab B16: kho trong bộ nhớ xử lý lại cả 100 dòng sau "khởi động lại" và ghi trùng 50; kho JDBC chỉ làm 50 dòng còn lại. Kiểm lớp của `JobRepository` (`ResourcelessJobRepository`) |
    | H4. Writer không idempotent: chèn thẳng thay vì upsert theo khóa nghiệp vụ | Mọi lần chạy lặp lại đều tạo dòng trùng | Đếm trùng theo mã giao dịch; xem câu SQL của writer |
    | H5. Pod bị ngắt giữa chừng khi tắt, chunk dở dang ([Scheduling §4](springboot_scheduling.md#4-tat-ung-dung-khi-job-ang-chay)) | Lần chạy dở dừng ở một chunk; nếu metadata còn, restart làm tiếp từ chunk đó | Lab B15: đóng context chờ job tối đa `timeout-per-shutdown-phase` (30 giây), quá thì ngắt |

    Ba lần chạy có ba nguyên nhân khác nhau: hai lần lúc 2 giờ là H1, lần lúc 2 giờ 22 là H2, còn việc trùng thay vì làm tiếp là H3 cộng H4.

??? note "Đối chiếu D: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** `spring.batch.job.enabled=false` trong ứng dụng web; kích hoạt job có chủ đích bằng `@Scheduled` + ShedLock; chuyển sang `spring-boot-starter-batch-jdbc` để metadata nằm trong database. Lab B16: với kho JDBC, chạy lại cùng tham số làm tiếp từ chunk lỗi, và chạy lại một lần đã xong thì bị từ chối (`JobInstanceAlreadyCompleteException`).
    - **Writer idempotent:** upsert theo mã giao dịch, để cả restart ở mức chunk lẫn chạy lại nhầm đều không tạo trùng.
    - **Dọn dữ liệu hôm qua:** xóa trùng theo mã giao dịch trước khi chạy job mới, trong một transaction có kiểm tra số dòng.
    - **Rủi ro:** ShedLock bỏ qua lần chạy khi pod giữ khóa chết; với kho JDBC, lần chạy dở để lại JobExecution trạng thái `STARTED` cần xử lý (đánh dấu thất bại rồi restart) trước khi job mới chạy được.
    - **Tiêu chí dừng:** mỗi lần chạy trong log có đúng một nguyên nhân; chạy thử khởi động lại pod giữa chừng trên môi trường kiểm thử cho kết quả không trùng.
    - **Điều kiện đổi quyết định:** nếu job cần chạy bù khi bị lỡ (pod giữ khóa chết lúc 2 giờ), ShedLock không đủ; chuyển sang Quartz với JDBC store và misfire instruction phù hợp ([Scheduling §6](springboot_scheduling.md#6-quartz-lich-uoc-luu-lai)).

## Tự đánh giá

| Tiêu chí | Đạt khi |
|---|---|
| Giả thuyết | Ít nhất ba, mỗi cái dẫn tới một **dự đoán khác nhau** đo được |
| Phép đo | Chọn phép đo phân biệt được giả thuyết, không phải phép đo chỉ xác nhận một cái |
| Quyết định | Có rủi ro, tiêu chí dừng, và điều kiện khiến bạn đổi hướng |
| Dẫn chứng | Mỗi lập luận trỏ về một cơ chế trong bộ bài, kèm số đo lab nếu có |

Mức độ, theo [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu): **chưa chứng minh → làm được với gợi ý → tự làm trên ví dụ đã học → tự làm trên tình huống mới và biết sửa khi bị bác bỏ**.
