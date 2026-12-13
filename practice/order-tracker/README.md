# Order Tracker — từ nhu cầu khách hàng đến bàn giao

Bài thực hành end to end cho một người, dự kiến 8 tuần × 10 giờ/tuần. Bài toán đã chọn: theo dõi đơn hàng cho cửa hàng nhỏ. Stack đã chọn: Angular + TypeScript cho frontend, Java/Spring Boot cung cấp REST API và PostgreSQL lưu dữ liệu.

Trạng thái: lập kế hoạch và bắt đầu discovery. Chưa có ứng dụng, môi trường deploy hay khách hàng thật. Các con số nghiệp vụ bên dưới là giả lập; phạm vi MVP là đề xuất cần được kiểm tra qua phỏng vấn.

## 1. Kết quả cần đạt

Bạn có thể giải thích và chứng minh chuỗi: vấn đề của khách hàng → yêu cầu → quyết định thiết kế → chức năng → kiểm thử → bản phát hành → phản hồi sau sử dụng.

Kết quả cuối gồm ứng dụng dùng được qua HTTPS, dữ liệu bền vững, tài khoản theo vai trò, pipeline kiểm thử/build, bản phát hành có thể quay lui, bản sao lưu đã thử khôi phục và bộ tài liệu bàn giao. Khách hàng giả lập thực hiện một ca làm việc bằng tài liệu hướng dẫn.

## 2. Khách hàng giả lập

**Cửa hàng Mộc Nhỏ** bán đồ gia dụng qua tin nhắn và điện thoại. Một chủ cửa hàng và ba nhân viên dùng chung bảng tính để theo dõi khoảng 20–40 đơn/ngày. Nhân viên thường hỏi nhau đơn nào đã xác nhận, đã gửi, đã hủy và khách đã trả tiền chưa.

Phạm vi ban đầu là công cụ nội bộ cho một cửa hàng. Người mua không có tài khoản trong MVP. Một đơn hàng chứa thông tin khách, các mặt hàng và lịch sử xử lý. Mọi dữ liệu khách dùng trong bài tập đều là giả lập.

Đọc [kịch bản phỏng vấn](discovery.md) trước khi coi những ý tưởng trong [backlog](backlog.md) là yêu cầu đã chốt.

## 3. Cách học và phối hợp

- Bạn đóng vai BA, developer và người chịu trách nhiệm phát hành. Bạn viết bản phân tích, giải thích quyết định và demo từng mốc.
- Trợ lý có thể đóng vai chủ cửa hàng, người review hoặc người nghiệm thu; mỗi lượt nói rõ vai đang dùng. Câu trả lời trong vai khách hàng là dữ liệu mô phỏng.
- Mỗi quyết định quan trọng ghi ngắn: vấn đề, lựa chọn, lý do, đánh đổi và dấu hiệu cần xem lại.
- Khi dùng AI viết code, tự giải thích được luồng xử lý, bổ sung một tình huống lỗi và kiểm chứng trước khi nhận thay đổi.
- Mỗi tuần dành khoảng 6 giờ làm đầu ra chính, 2 giờ kiểm thử/review/tài liệu và 2 giờ dự phòng. Lịch là ước lượng, không phải cam kết giao hàng.
- Cuối tuần ghi: dự kiến/thực tế, điều chưa hiểu, bằng chứng hoàn thành và phạm vi cần cắt. Tính năng mới phải đổi lấy thời gian hoặc một tính năng khác.

## 4. Lộ trình 8 tuần

| Tuần | Công việc chính | Đầu ra và điều kiện qua mốc |
|---|---|---|
| 1 | Phỏng vấn, vẽ quy trình hiện tại, tìm vấn đề ưu tiên | Product brief một trang; câu hỏi và câu trả lời; phạm vi và tiêu chí thành công được khách hàng giả lập xác nhận |
| 2 | Wireframe, quy tắc nghiệp vụ, ERD, hợp đồng REST API, khởi tạo Angular/backend và CI | Một lát cắt Angular → API → PostgreSQL chạy được; migration, kiểm thử và build cả hai ứng dụng chạy trong CI; mỗi yêu cầu có cách nghiệm thu |
| 3 | Đăng nhập, vai trò, danh mục và tạo đơn | Luồng đăng nhập → tạo → xem đơn; Angular form hiển thị lỗi validation từ API; có test quyền, session/CSRF và test lưu dữ liệu |
| 4 | Trạng thái, lịch sử, tìm kiếm, sửa đồng thời | Luồng vận hành đơn hoàn chỉnh; transition không hợp lệ và ghi đè đồng thời được xử lý |
| 5 | Hoàn thiện Angular UI, test frontend/backend, deploy staging | Luồng UI xuyên suốt qua API thật; khách hàng giả lập thử các kịch bản; staging qua HTTPS dùng dữ liệu riêng; ghi nhận và sửa lỗi chặn sử dụng |
| 6 | Quy trình release, giám sát, backup/restore và rollback | Deploy đúng cặp image frontend/backend đã kiểm tra; biết cách phát hiện lỗi; diễn tập restore và quay về cặp phiên bản trước trên staging |
| 7 | UAT, hướng dẫn sử dụng, release v1.0 và bàn giao | Checklist nghiệm thu đạt; phát hành lên môi trường giao khách; khách giả lập hoàn thành ca làm việc; có release note và runbook |
| 8 | Pilot, xử lý một phản hồi và một sự cố giả lập | Bản v1.0.1, biên bản sự cố ngắn, số đo pilot và retrospective liên kết với kiến thức đã dùng |

Angular bổ sung công việc về TypeScript, form, HTTP, kiểm thử và hai luồng build. Cuối tuần 2, đối chiếu tốc độ thực tế để điều chỉnh lịch nếu cần. Nếu bị chậm, giảm báo cáo và độ cầu kỳ của giao diện trước. Giữ luồng đơn hàng cốt lõi, kiểm soát quyền, migration, kiểm thử, backup/restore và nghiệm thu. Chỉ thêm giai đoạn mở rộng sau khi hoàn tất bàn giao MVP.

## 5. Kiến trúc khởi điểm

```text
Trình duyệt chạy Angular SPA
    │ HTTPS, cùng origin
    ▼
Reverse proxy / web server
    ├── / và frontend routes → Angular static files
    └── /api/** → Spring Boot REST API
                     ├── identity: đăng nhập và quyền
                     ├── catalog: danh mục mặt hàng
                     └── orders: tạo đơn, trạng thái và lịch sử
                              │
                              ▼
                         PostgreSQL
```

Hai ứng dụng frontend/backend, backend chia module theo nghiệp vụ và dùng một database. Source dự kiến đặt trong `frontend/`, `backend/` và `infra/` cùng repository của ứng dụng. Chốt phiên bản Angular/Node.js/TypeScript và JDK/Spring Boot/PostgreSQL tương thích, còn được hỗ trợ tại thời điểm khởi tạo; ghi lại phiên bản và khóa dependency để build lặp lại.

Frontend dùng standalone components, Router, Reactive Forms và HttpClient; chia feature `auth`, `catalog`, `orders`. Dùng service và signals cho trạng thái giao diện khi cần. Hợp đồng API ghi rõ DTO, validation, phân trang, định dạng lỗi và phản hồi xung đột; trạng thái loading, empty, error và session hết hạn phải có cách xử lý trên UI.

Spring Security quản lý đăng nhập bằng session cookie có HttpOnly, Secure trong production và SameSite phù hợp. Angular gọi URL tương đối `/api/...`; production phục vụ frontend/API cùng origin, development dùng Angular dev proxy chuyển `/api` đến backend. Đồng bộ cơ chế CSRF của Angular/Spring Security, gồm bước lấy token trước thao tác thay đổi dữ liệu và lấy token mới sau login/logout. Cookie session giữ HttpOnly; nếu dùng cookie CSRF cho Angular đọc thì đó là cookie riêng. Route guard hỗ trợ điều hướng; backend luôn kiểm tra quyền cho từng request.

Migration có version; PostgreSQL được dùng cho integration test bằng Testcontainers. Frontend có test form, xử lý lỗi HTTP và một luồng end to end đăng nhập → tạo → xử lý đơn với backend thật.

Deploy dự kiến bằng Docker Compose trên một máy chủ Linux. Chọn nhà cung cấp và ngân sách trước khi tạo tài nguyên trả phí. Development, staging và môi trường giao khách có cấu hình, credential và dữ liệu riêng; staging có thể chạy tạm để tiết kiệm. Một máy chủ có thể đáp ứng bài tập nhưng là điểm lỗi chung, cần chấp nhận downtime và có kế hoạch phục hồi.

Image frontend chứa Angular đã build và cấu hình web server; image backend chứa Spring Boot. Frontend routes cần fallback về `index.html` để tải trực tiếp URL như `/orders/123`; `/api/**` và asset bị thiếu phải giữ đúng phản hồi lỗi. API không trả trang login HTML khi session hết hạn: trả 401/403 để Angular xử lý. Ghi cặp image digest vào release manifest; dùng cùng artifact từ staging đến môi trường giao khách, tránh build lại frontend theo từng URL API.

## 6. Giới hạn MVP

Phải có: đăng nhập cho chủ cửa hàng/nhân viên; danh mục mặt hàng; tạo và xem đơn; cập nhật trạng thái; ghi nhận thanh toán thủ công; tìm/lọc đơn; lịch sử thay đổi; tổng hợp đơn đơn giản cho chủ cửa hàng. Hành vi cụ thể nằm trong backlog và phải được xác nhận ở tuần 1.

Để sau v1: cửa hàng trực tuyến cho người mua, thanh toán online, tích hợp vận chuyển, đồng bộ mạng xã hội, ảnh sản phẩm, tồn kho/giữ hàng tự động, đổi trả một phần và nhiều cửa hàng. Microservices, Kafka, Redis, Kubernetes, SSO và SCIM chỉ được thêm khi một yêu cầu cụ thể chứng minh cần thiết.

## 7. Tiêu chí ship

- [ ] Các kịch bản bắt buộc trong backlog có bằng chứng kiểm thử/nghiệm thu; không còn lỗi chặn luồng chính, sai tiền, mất dữ liệu hoặc vượt quyền.
- [ ] CI kiểm thử và build Angular/backend; tạo hai image gắn với commit/release; phát hành đúng cặp image đã kiểm tra trên staging và lưu release manifest.
- [ ] Tải trực tiếp/refresh frontend route hoạt động; UI xử lý loading, validation, xung đột, 401/403 và lỗi kết nối API; request thiếu/sai CSRF token bị backend từ chối.
- [ ] URL HTTPS hoạt động; credential không nằm trong Git; database không mở trực tiếp ra Internet; có quy trình cấp/đổi/khóa tài khoản.
- [ ] Chạy thử migration trên dữ liệu mẫu; ghi rõ phiên bản ứng dụng cũ tương thích schema nào. Rollback ứng dụng không tự đồng nghĩa rollback database.
- [ ] Có log lỗi không lộ mật khẩu/thông tin khách, health check, cách xem số lỗi và một phép kiểm tra từ bên ngoài để phát hiện dịch vụ ngừng hoạt động.
- [ ] Backup nằm ngoài máy chủ ứng dụng, có retention; đã khôi phục vào database riêng và kiểm tra số đơn, tổng tiền, lịch sử. Đo thời gian thực tế so với mục tiêu đã thống nhất ở tuần 1.
- [ ] Có hướng dẫn sử dụng, release note, giới hạn đã biết, cách liên hệ hỗ trợ và runbook deploy/rollback/restore.
- [ ] Chủ cửa hàng giả lập tự thực hiện một ca làm việc; ghi nhận kết quả, lỗi và quyết định chấp nhận phát hành.
- [ ] Thực hiện một vòng phản hồi sau phát hành. Báo cáo thành công bằng dữ liệu pilot mô phỏng, phân biệt rõ với số liệu khách hàng thật.

## 8. Liên hệ với kho kiến thức

| Quyết định hoặc bài tập | Tài liệu để đối chiếu |
|---|---|
| Làm rõ yêu cầu, ước lượng quy mô | [Framework và estimation](../../docs/system_design/fundamentals/interview_framework_estimation.md) |
| Chọn ranh giới module | [Microservices và modular monolith](../../docs/system_design/advanced/microservices.md) |
| Validation, lỗi và HTTP | [Spring Boot Web](../../docs/springboot/springboot_web.md) |
| Angular components, routing và form | [Angular Fundamentals](../../docs/angular/angular_fundamentals.md), [Routing và Forms](../../docs/angular/angular_routing_forms.md) |
| Gọi API, trạng thái và lỗi trên UI | [Angular HTTP](../../docs/angular/angular_http_communication.md), [State Management](../../docs/angular/angular_state_management.md) |
| Kiểm thử và deploy frontend | [Angular Testing](../../docs/angular/angular_testing.md), [Angular Production](../../docs/angular/angular_performance_production.md) |
| Transaction, migration, lost update | [Spring Boot Data](../../docs/springboot/springboot_data.md), [PostgreSQL MVCC](../../docs/postgresql/fundamentals/transactions_mvcc.md) |
| Authentication và authorization | [Spring Security](../../docs/java/spring/spring_security.md), [B2B identity](../../docs/system_design/saas/b2b_identity_authorization.md) — dùng phần phân biệt khái niệm |
| Integration test | [Spring Boot Testing](../../docs/springboot/springboot_testing.md) |
| Cấu hình, đóng gói và vận hành | [Spring Boot Production](../../docs/springboot/springboot_production.md), [Compose Production](../../docs/docker/compose/compose_production.md) |
| Khôi phục dữ liệu | [PostgreSQL backup và recovery](../../docs/postgresql/operations/backup_pitr_upgrade.md) |

Mỗi tuần chỉ đọc phần cần cho quyết định đang làm. Bổ sung một ghi chú: đã dùng kiến thức nào, bằng chứng nó hữu ích và đánh đổi đã chấp nhận.

## 9. Tài liệu chính thức dùng khi triển khai

- [Angular HTTP và XSRF/CSRF](https://angular.dev/best-practices/security).
- [Angular deployment và frontend route fallback](https://angular.dev/tools/cli/deployment).
- [Spring Security CSRF và tích hợp SPA](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html).
- [Integration test Spring Boot/PostgreSQL với Testcontainers](https://docs.docker.com/guides/testcontainers-java-spring-boot-rest-api/).
- [Docker Compose trong production](https://docs.docker.com/compose/how-tos/production/).

Các nguồn trên hỗ trợ cách triển khai; lịch học, phạm vi và tiêu chí bàn giao là đề xuất riêng cho bài tập này.
