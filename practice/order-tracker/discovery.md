# Tuần 1 — khám phá nhu cầu khách hàng

[Quay về lộ trình](README.md) · [Backlog dự thảo](backlog.md)

Mục đích: chuyển lời kể của khách hàng thành vấn đề, quy tắc và tiêu chí nghiệm thu. Chưa cần thiết kế database ở bước này.

## 1. Lời mở đầu của khách hàng giả lập

> Chị là chủ cửa hàng Mộc Nhỏ. Bên chị có ba bạn phụ bán hàng. Khách nhắn tin hoặc gọi điện thì các bạn ghi đơn vào bảng tính. Có hôm khách hỏi mà không ai chắc đơn đã gửi chưa, có đơn lại quên cập nhật đã thu tiền. Chị muốn mở điện thoại lên là biết những đơn nào còn cần xử lý. Chị không muốn nhập liệu phức tạp hơn bây giờ.

Đây là lời thoại được tạo cho bài tập, không phải yêu cầu từ khách hàng thật. Số lượng đơn, ngân sách, quyền hạn và mục tiêu phải được hỏi và ghi lại.

## 2. Cách thực hiện phỏng vấn

Bạn đặt câu hỏi theo nhóm, mỗi lượt khoảng 3–5 câu. Trợ lý trả lời trong vai khách hàng dựa trên kịch bản nhất quán. Sau mỗi lượt, bạn tóm tắt điều đã hiểu và điều còn chưa rõ. Khi cần tư vấn kỹ thuật, chuyển vai rõ ràng rồi quay lại phỏng vấn.

Ưu tiên hỏi về một đơn cụ thể đã có vấn đề, thay vì chỉ hỏi khách muốn những tính năng nào.

## 3. Danh sách câu hỏi gợi ý

| Nhóm | Cần tìm hiểu |
|---|---|
| Vấn đề và giá trị | Một sự cố gần đây diễn ra thế nào? Bao lâu/lần? Ai mất thời gian, tiền hoặc mất khách? Điều gì quan trọng nhất cần cải thiện? |
| Quy trình hiện tại | Ai nhận, xác nhận, đóng gói, giao và đối soát đơn? Tại thời điểm nào cần cập nhật? Có thể xem một bảng tính mẫu giả lập không? |
| Dữ liệu | Một đơn có những trường gì? Nhiều mặt hàng được tính thế nào? Có phí giao, giảm giá, khách thiếu thông tin hoặc mặt hàng ngừng bán không? |
| Ngoại lệ | Khách đổi ý sau khi đóng gói thì sao? Đã giao nhưng chưa thu tiền có xảy ra không? Ai sửa giá, hủy đơn hoặc sửa đơn nhầm? |
| Thanh toán | Đã trả tiền và đã giao hàng có độc lập không? Có trả trước/trả một phần/hoàn tiền không? Thông tin nào phải giữ để đối soát? |
| Quyền | Ai thấy tổng tiền? Nhân viên được sửa đơn của nhau không? Ai tạo/khóa tài khoản? Có dùng tài khoản chung không? |
| Quy mô và thiết bị | Số đơn/ngày, số người cùng thao tác, dữ liệu lịch sử? Máy tính hay điện thoại? Mạng mất thì quy trình thay thế là gì? |
| Bàn giao | Ngày cần dùng, ngân sách hạ tầng, người nghiệm thu, hướng dẫn mong muốn, ai giữ tài khoản hosting/domain và ai hỗ trợ sau bàn giao? |
| Chất lượng | Mất tối đa bao nhiêu dữ liệu thì chấp nhận? Dừng dịch vụ bao lâu? Cần giữ dữ liệu trong bao lâu? Tìm đơn trong khoảng thời gian nào? |
| Thước đo | Dùng thử bao lâu? Kết quả nào chứng minh đã giải quyết vấn đề? Có thể đo trước/sau bằng cùng một tập kịch bản không? |

## 4. Ghi chép phỏng vấn

Thêm từng dòng sau mỗi lượt. Giữ riêng lời khách nói và diễn giải của người phân tích.

| ID | Câu hỏi | Câu trả lời giả lập | Quan sát/diễn giải | Còn cần xác nhận |
|---|---|---|---|---|
| Q-01 | Chưa phỏng vấn | — | — | — |

## 5. Product brief cần tự viết

- **Người dùng và người quyết định:** ai sử dụng, ai nghiệm thu, ai vận hành?
- **Vấn đề ưu tiên:** mô tả sự cố, ảnh hưởng và ví dụ từ phỏng vấn.
- **Quy trình hiện tại / mong muốn:** khoảng 5–8 bước mỗi luồng, có người chịu trách nhiệm.
- **Kết quả mong muốn:** tối đa ba kết quả có thể đo, kèm baseline, tập dữ liệu và phương pháp đo.
- **Phạm vi v1 / để sau:** liên hệ từng mục với vấn đề; phân biệt mong muốn và bắt buộc.
- **Quy tắc nghiệp vụ:** trạng thái, tiền, sửa/hủy, quyền, ngoại lệ.
- **Ràng buộc:** 10 giờ/tuần, mục tiêu 8 tuần; thiết bị, chi phí, tài nguyên và người hỗ trợ.
- **Chất lượng:** mục tiêu phản hồi trên dữ liệu/tải xác định, downtime chấp nhận, RPO (mức mất dữ liệu tối đa), RTO (thời gian khôi phục mục tiêu).
- **Giả định/rủi ro/câu hỏi mở:** mỗi mục có cách xác nhận và hạn xử lý.

Không cần tài liệu dài. Product brief khoảng một trang, kèm bảng quy tắc nếu cần.

## 6. Điều kiện hoàn thành tuần 1

- [ ] Có ghi chép phỏng vấn; các điểm quan trọng có bằng chứng từ câu trả lời giả lập.
- [ ] Tách được vấn đề khỏi giải pháp khách đề xuất.
- [ ] Biết khác biệt giữa trạng thái xử lý đơn và trạng thái thanh toán.
- [ ] Có ít nhất một luồng bình thường, hai ngoại lệ và ma trận quyền.
- [ ] Có tiêu chí thành công và chất lượng đo được; ghi rõ mục nào mới là giả định.
- [ ] Đã chỉnh backlog theo phỏng vấn, chốt ưu tiên và phần để sau với khách hàng giả lập.
- [ ] Một yêu cầu mới như thanh toán online được xử lý bằng phân tích giá trị/chi phí và quyết định phạm vi, thay vì tự thêm vào lịch.

## 7. Bắt đầu buổi phỏng vấn

Bạn có thể bắt đầu: “Bạn đóng vai chủ cửa hàng Mộc Nhỏ theo kịch bản này. Tôi sẽ phỏng vấn để phân tích nhu cầu. Hãy trả lời bằng ngôn ngữ của người vận hành cửa hàng và giữ nhất quán các câu trả lời.” Sau đó tự viết nhóm câu hỏi đầu tiên.
