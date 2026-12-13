# Backlog và nghiệm thu MVP dự thảo

[Quay về lộ trình](README.md) · [Discovery](discovery.md)

Chưa phải yêu cầu đã được khách hàng xác nhận. Dùng để ước lượng và đối chiếu sau phỏng vấn; thay đổi khi phát hiện nhu cầu khác. Mỗi mục triển khai cần liên kết câu trả lời discovery, commit/PR và bằng chứng kiểm thử.

## 1. Vai trò dự kiến

| Khả năng | Nhân viên | Chủ cửa hàng |
|---|---|---|
| Tạo, xem, tìm đơn | Có | Có |
| Cập nhật tiến độ và ghi nhận thanh toán | Có, theo quy tắc đã chốt | Có |
| Hủy đơn trước khi giao, bắt buộc lý do | Có, cần xác nhận khi phỏng vấn | Có |
| Quản lý danh mục/giá mặc định | Không | Có |
| Xem tổng hợp, quản lý tài khoản | Không | Có |

Đây là quyền xử lý trên server, phải kiểm tra cả khi người dùng tự gửi request. MVP phục vụ một cửa hàng; không có tenant hoặc người mua đăng nhập.

## 2. Các phần bắt buộc

| ID | Nhu cầu | Tiêu chí nghiệm thu chính |
|---|---|---|
| US-01 | Chủ cửa hàng cấp quyền cho nhân viên | Tạo và khóa tài khoản; tài khoản bị khóa không tiếp tục thao tác bằng session cũ; không có tài khoản dùng chung mặc định |
| US-02 | Người dùng đăng nhập an toàn | Đăng nhập/đăng xuất; chưa đăng nhập không xem đơn; nhân viên bị từ chối khi gọi chức năng riêng của chủ cửa hàng |
| US-03 | Chủ cửa hàng quản lý danh mục | Có mã, tên, giá và trạng thái hoạt động; đổi tên/giá không làm thay đổi đơn cũ; mặt hàng ngừng bán vẫn xuất hiện trong lịch sử |
| US-04 | Nhân viên ghi một đơn có nhiều mặt hàng | Có mã đơn duy nhất, thông tin liên hệ và dòng hàng; giá/tên được chụp lại lúc tạo; tổng tiền do server tính; dữ liệu không hợp lệ không tạo đơn dở dang |
| US-05 | Nhân viên theo dõi tiến độ | Chỉ chuyển trạng thái theo quy tắc; mỗi thay đổi có người thực hiện, thời gian, giá trị cũ/mới và lý do nếu hủy; trạng thái và lịch sử ghi trong cùng transaction |
| US-06 | Nhân viên ghi nhận thanh toán thủ công | Trạng thái thanh toán tách khỏi tiến độ; lưu người/thời gian ghi nhận; quy tắc hủy đơn đã thu tiền được xác nhận trước khi code |
| US-07 | Nhân viên tìm đơn đang cần xử lý | Tìm theo mã đơn/số điện thoại, lọc theo thời gian/trạng thái; phân trang và thứ tự ổn định; thể hiện rõ khi không có kết quả |
| US-08 | Chủ cửa hàng biết tình hình bán hàng | Xem số đơn theo trạng thái và tổng tiền theo định nghĩa đã chốt; khoảng ngày/múi giờ rõ ràng; test đối chiếu với tập dữ liệu mẫu |

US-08 là mục đầu tiên giảm phạm vi nếu thiếu thời gian: có thể chỉ giữ số đơn theo trạng thái. Không gọi “tổng giá trị đơn” là “doanh thu” hoặc “tiền đã thu” khi chưa định nghĩa rõ.

## 3. Quy tắc đề xuất cần xác nhận

```text
NEW → CONFIRMED → SHIPPED → COMPLETED
  └→ CANCELLED
        ↑
CONFIRMED ───────┘

Thanh toán: UNPAID | PAID — độc lập với tiến độ giao hàng
```

- Phiên bản đầu chỉ hỗ trợ một loại tiền VND và số tiền nguyên không âm; không dùng số thực nhị phân để tính tiền.
- Tổng đơn = tổng dòng hàng + phí giao; mỗi dòng = đơn giá chụp tại thời điểm tạo × số lượng nguyên dương. Giảm giá để sau trừ khi discovery chứng minh là bắt buộc.
- Hàng chỉ sửa khi đơn còn NEW. Đơn đã xác nhận giữ nguyên dòng hàng và giá.
- Hủy phải có lý do; chỉ cho phép trước SHIPPED. Đổi trả sau giao để sau MVP.
- Nếu có nhu cầu hủy đơn đã PAID, phải chốt cách ghi nhận hoàn tiền/đối soát; không tự đổi PAID thành UNPAID để che lịch sử. Nếu để sau, MVP chặn thao tác và có quy trình xử lý thủ công được chấp nhận.
- Không xóa cứng đơn có lịch sử. Bấm gửi lặp lại phải được chống ở server bằng một cơ chế idempotency; chỉ khóa nút trên UI chưa đủ.
- Khi hai người cập nhật cùng phiên bản đơn, một người thành công; người còn lại nhận thông báo xung đột và tải lại dữ liệu. Không ghi đè âm thầm.
- Múi giờ hiển thị và cách tính ngày báo cáo phải được chốt. Dữ liệu thời gian lưu theo một quy ước thống nhất.

## 4. Bộ kịch bản kiểm chứng tối thiểu

| ID | Tình huống | Kết quả cần chứng minh |
|---|---|---|
| AT-01 | Tạo đơn nhiều dòng, thay đổi giá danh mục sau đó | Đơn và tổng tiền cũ giữ nguyên |
| AT-02 | Số lượng âm, giá bị sửa trên request hoặc thiếu trường bắt buộc | Server từ chối theo hợp đồng; không lưu một phần đơn |
| AT-03 | Double click hoặc gửi lại cùng yêu cầu tạo đơn | Chỉ có một đơn; request khác dữ liệu không bị coi nhầm là cùng yêu cầu |
| AT-04 | Đơn NEW bị yêu cầu chuyển thẳng COMPLETED | Bị từ chối; trạng thái/lịch sử không thay đổi |
| AT-05 | Hai nhân viên cùng sửa một phiên bản | Không lost update; trạng thái và audit nhất quán |
| AT-06 | Nhân viên gọi URL/request quản trị trực tiếp | Bị từ chối và không có thay đổi dữ liệu |
| AT-07 | Chủ cửa hàng khóa nhân viên đang đăng nhập | Request tiếp theo của nhân viên không còn thực hiện được thao tác được bảo vệ |
| AT-08 | Giao hàng khi chưa thu tiền; hủy đơn đã thu tiền | Tiến độ và thanh toán độc lập; hành vi hủy đúng quy tắc đã xác nhận |
| AT-09 | Restart ứng dụng/database; thử khôi phục backup | Dữ liệu bền vững; backup khôi phục được vào môi trường riêng và được đối chiếu |
| AT-10 | Người dùng thực hiện một ca làm việc trên điện thoại | Tạo, tìm, cập nhật và đối soát được theo tài liệu; ghi lại thời gian, lỗi và phản hồi |

Tự động hóa test nghiệp vụ, transaction, quyền và concurrency quan trọng. Angular bổ sung test Reactive Forms, hiển thị lỗi từ API và phản hồi khi session hết hạn. Một luồng UI xuyên suốt dùng Angular/backend thật và UAT bổ sung bằng chứng về trải nghiệm; không cần chạy mọi tổ hợp qua trình duyệt.

Các kiểm tra tích hợp frontend/backend bắt buộc:

- Truy cập trực tiếp và refresh `/orders/123` vẫn tải được ứng dụng; API 404 không bị chuyển thành Angular HTML.
- Session hết hạn trả 401 để UI chuyển về đăng nhập; thiếu quyền trả 403 và không làm người dùng tưởng đã lưu thành công.
- Lấy token CSRF đúng vòng đời; thao tác sau login/logout hoạt động, còn request thiếu/sai token bị từ chối.
- UI hiển thị lỗi từng trường, trạng thái đang gửi và xung đột cập nhật; nhập liệu phía client không thay thế validation và kiểm soát quyền trên server.

## 5. Bài tập sau phát hành

- **Phản hồi:** khách hàng muốn thêm ghi chú nội bộ. Phân tích ai được đọc/sửa, ảnh hưởng đến lịch sử, nghiệm thu rồi phát hành v1.0.1.
- **Sự cố giả lập trên staging:** bản mới lỗi sau deploy. Phát hiện, quay về cặp image frontend/backend trong release manifest trước, kiểm tra schema tương thích và smoke test; ghi thời gian, nguyên nhân và hành động phòng ngừa.
- **Hồ sơ bàn giao:** URL, phiên bản, hướng dẫn theo vai trò, tài khoản được bàn giao qua kênh riêng, giới hạn, backup/restore, cách hỗ trợ và biên bản nghiệm thu giả lập.
- **Retrospective:** ba quyết định hiệu quả, ba điều cần thay đổi, so sánh ước lượng/thực tế và liên kết đến tài liệu kiến thức tương ứng.
