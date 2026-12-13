# Đóng góp nội dung

## Quy trình

1. Chọn một issue hoặc mục trong `docs/MAINTENANCE_BACKLOG.md`.
2. Chỉ sửa một phạm vi kiến thức rõ ràng trong mỗi pull request.
3. Ưu tiên tài liệu chính thức, tiêu chuẩn, RFC và tài liệu nhà cung cấp gốc.
4. Chạy `scripts/Sync-Docs.ps1`, sau đó `scripts/Test-Docs.ps1 -Strict`, các regression tests trong `scripts/tests`, các reference tests trong `docs/data_pipeline/labs` và `mkdocs build --strict`; xem [lệnh đầy đủ](docs/contributing.md).
5. Dùng Conventional Commits, ví dụ `docs(kafka): clarify consumer rebalance trade-offs`.

## Definition of Done

Một tài liệu được coi là hoàn thành khi:

- có metadata hợp lệ và một H1 duy nhất;
- nêu phạm vi phiên bản hoặc ghi rõ nội dung không phụ thuộc phiên bản;
- giải thích What, Why, How, When và trade-off ở mức phù hợp;
- với bài internals, đáp ứng [khung I01–I16](docs/learning_framework.md): lần luồng, trạng thái, ranh giới bảo đảm, điểm lỗi, phép kiểm tra và bài tự giảng/biến thể; cập nhật hàng tương ứng trong ma trận roadmap;
- lý giải lựa chọn thiết kế và chi phí chuyển đi so với phương án thay thế; chủ đề có tình huống mới yêu cầu phân tích nguyên nhân, so giải pháp, dự đoán tác động/rủi ro và đặt phép kiểm chứng cùng điều kiện đổi quyết định;
- có ví dụ hoặc tình huống production khi chủ đề cần;
- liên kết tới glossary của chủ đề;
- các khẳng định nhạy cảm theo phiên bản có nguồn chính thức;
- có `content_updated` và chỉ đặt `last_verified` sau khi thực sự đối chiếu nguồn;
- mọi liên kết và quality gate đều vượt qua.

Có thể dùng [mẫu bài internals](docs/internal_article_template.md). Ghi rõ thí nghiệm đã chạy hay chưa; kiểm tra cấu trúc/build không thay việc kiểm chứng cơ chế hoặc đánh giá khả năng giải thích.

Mỗi topic lớn trong [kế hoạch bổ sung](docs/MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap) phải qua [một agent reviewer độc lập](docs/contributing.md#review-oc-lap-sau-moi-topic-lon); tác giả sửa finding, reviewer xác minh lại trước khi chấp nhận. Ghi riêng phần tài liệu đã đạt và bằng chứng runtime còn thiếu.

## Trạng thái rà soát

- `needs_review`: chưa được kiểm chứng theo quy trình hiện tại.
- `in_review`: đang được đối chiếu nguồn và ví dụ.
- `verified`: đã đối chiếu các khẳng định quan trọng với nguồn được liệt kê vào ngày `last_verified`.
- `deprecated`: chỉ giữ để hỗ trợ migration hoặc lịch sử.

Không tự động đổi `needs_review` thành `verified` chỉ vì đã sửa format, thêm metadata hoặc chạy link checker.

## Quy tắc phạm vi

- `docs/springboot/` là nguồn canonical cho Spring Boot application và production practice.
- `docs/java/spring/` tập trung vào Spring Framework và tích hợp trong hệ sinh thái Java; nội dung Spring Boot trùng lặp phải trỏ về tài liệu canonical.
- Không mở chủ đề mới khi vẫn còn lỗi P0/P1 trong backlog cùng lĩnh vực.

