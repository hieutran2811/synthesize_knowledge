---
title: "Hướng dẫn đóng góp"
topic: governance
level: mixed
review_status: in_review
content_updated: 2026-12-10
last_verified: 2026-08-10
version_scope: "Không phụ thuộc phiên bản"
source_count: 0
---

# Hướng dẫn đóng góp

## Luồng làm việc

1. Chọn một mục trong [backlog bảo trì](MAINTENANCE_BACKLOG.md).
2. Chỉ sửa một phạm vi kiến thức rõ ràng trong mỗi pull request.
3. Đối chiếu nguồn chính thức cho chi tiết phụ thuộc phiên bản.
4. Chạy script đồng bộ và validation.
5. Dùng Conventional Commits mô tả đúng mục đích thay đổi.

## Lệnh kiểm tra

```powershell
pwsh -File scripts/Sync-Docs.ps1
pwsh -File scripts/Test-Docs.ps1 -Strict
python -m unittest discover -s scripts/tests -p 'test_*.py' -v
python -m unittest discover -s docs/data_pipeline/labs -p '*.py' -v
python -m mkdocs build --strict
```

Xem [quy chuẩn biên soạn](rule.md) để biết yêu cầu metadata, nguồn, glossary và Definition of Done.

Validation trả lỗi cho sai cấu trúc/metadata, nguồn đếm lệch và link file hỏng. Cảnh báo về phạm vi `unspecified`, bài lớn hoặc thiếu nguồn vẫn được giữ trong backlog; `-Strict` không biến chúng thành bằng chứng nội dung đã đạt. Build strict kiểm tra thêm link tới từng mục nhờ cấu hình `validation.links.anchors`. Không ghi đè `content_updated` đã có bằng ngày footer cũ khi chạy đồng bộ; ngày đối chiếu nguồn `last_verified` được quản lý riêng.

## Bài internals và phạm vi chủ đề

Đầu ra cần đánh giá là năng lực suy luận và ra quyết định kỹ thuật: giải thích vì sao thiết kế phù hợp với workload, suy ra hành vi, phân biệt các nguyên nhân và chọn giải pháp có kiểm chứng. Mỗi chủ đề cần tình huống chưa giải sẵn với phương án thay thế, dự đoán, rủi ro, điều kiện đạt/dừng và điều kiện đổi quyết định; hướng dẫn cụ thể ở [khung suy luận](learning_framework.md).

Rà [khung I01–I16](learning_framework.md), dùng [mẫu bài internals](internal_article_template.md), rồi cập nhật ma trận trong roadmap: bài nào chịu trách nhiệm giải thích, bằng chứng nào đã có và phần nào còn thiếu. Bài phải lần được yêu cầu qua các trạng thái, nêu ranh giới bảo đảm, điểm lỗi và cách quan sát; phần Feynman có dự đoán, phát biểu sai và biến thể với đối chiếu tách riêng. Ghi rõ lab đã/chưa chạy. Không đổi `review_status` chỉ vì đã thêm heading, nguồn hoặc vượt qua build.

## Review độc lập sau mỗi topic lớn

Theo yêu cầu của người dùng và [kế hoạch toàn dự án](MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap), mỗi topic lớn cần một agent reviewer độc lập sau khi bản nội dung sẵn sàng. Reviewer không tham gia biên soạn topic đó, chỉ đọc/review; tác giả sửa finding và gửi lại để reviewer xác minh. Không tự nhận review của tác giả là review độc lập.

### Chuẩn bị bản review

Tác giả chốt phạm vi từ inventory và I01–I16, chạy [các gate ở trên](#lenh-kiem-tra), rồi ghi danh sách **toàn bộ file trong scope và hash SHA-256**, nguồn cùng lab output/config/version. Có thể lưu manifest/report dưới `artifacts/reviews/<topic>/<date-rN>/` và ghi tóm tắt cùng liên kết trong roadmap; đường dẫn này là quy ước, chưa có report thì không tạo liên kết giả. Bao gồm ảnh hưởng ở file ngoài topic như canonical links hoặc bài pipeline. Không cần commit nếu working tree còn thay đổi của người dùng; hash của working tree là bản được review.

Tạo agent mới với context mới (`fork_turns: none` nếu công cụ hỗ trợ); đưa scope, rule và đường dẫn bằng chứng, không đưa kết luận tự đánh giá “đã đúng/đầy đủ” để làm tiền đề. Không dùng lại tác giả làm reviewer cho chính topic đó. Một reviewer theo topic được giữ để kiểm tra lại các vòng sửa; nếu phải đổi agent thì ghi lý do và agent mới đọc lại hồ sơ/phạm vi cần thiết.

### Nhiệm vụ reviewer

- Đối chiếu **từng file trong inventory** và mọi hàng I01–I16, ghi đã đọc/thiếu/không áp dụng có lý do. Topic lớn có thể đọc theo batch nhưng kết luận cuối phải bao phủ toàn scope, không chỉ lấy mẫu bài mới.
- Tự đối chiếu các khẳng định quan trọng với nguồn chính thức đúng version; tự lần một input qua cấu trúc/trạng thái và điểm lỗi. Link main/master chỉ là điểm vào khi chưa pin, không là bằng chứng cho mọi build.
- Thử giải bài Feynman/tình huống trước khi đọc đáp án; tìm ít nhất một điều kiện khiến kết luận không còn đúng. Kiểm tra lời giải, lý do thiết kế, trade-off và phép bác bỏ nối được thành chuỗi nguyên nhân.
- Kiểm tra nguồn/output lab có thật, đúng manifest và đúng phạm vi kết luận; tự chạy lại phép thử trọng yếu khi có môi trường. Không có môi trường thì ghi rõ giới hạn, không dựng output hoặc mặc định test ngoại tuyến chứng minh runtime.
- Chỉ ra vị trí và hậu quả của finding, đề xuất hướng sửa hoặc bằng chứng cần thu; không chỉ chấm “chưa sâu”. Bất đồng phải quay về rule/cơ chế/nguồn/phép thử, không ép reviewer đồng ý chỉ để đóng topic.

| Mức | Ví dụ | Điều kiện xử lý |
|---|---|---|
| P0 | Hướng dẫn có thể gây mất dữ liệu/lộ bí mật hoặc bảo đảm correctness sai nghiêm trọng | Dừng đóng topic, sửa ngay và review ảnh hưởng |
| P1 | Sai cơ chế/version, thiếu nguồn cho khẳng định quyết định, bỏ cơ chế hoặc file trong scope, thiếu vòng Feynman/đối chiếu, gán verified hoặc lab đã chạy khi chưa có bằng chứng | Bắt buộc sửa và reviewer kiểm tra lại |
| P2 | Chỗ khó hiểu/điều hướng/trùng lặp, thiếu chi tiết phụ hoặc cải tiến tổ chức | Sửa nếu vi phạm DoD; phần thuần cải tiến có thể mở backlog với lý do, phạm vi và điều kiện xử lý cụ thể |

### Report và quyết định

Report cần có: topic/scope và danh sách hash đã review; agent ID/ngày/vòng; bảng coverage file/Ixx; findings `(ID, mức, file:mục/dòng, rule, bằng chứng, tác động, hướng sửa)`; lệnh đã chạy và kết quả/giới hạn; kết luận; phần runtime thiếu; bảng tác giả trả lời và reviewer xác nhận từng finding. Manifest chỉ có hash không thay danh sách coverage đã đọc. Nếu file đổi sau review, cập nhật hash và mở review diff/ảnh hưởng; thay kết luận cơ chế hoặc version cần review lại topic.

Kết luận dùng `changes_requested`, `incomplete`, `accepted_docs` hoặc `accepted`:

- `changes_requested`: còn finding chặn DoD; sửa và gửi lại cùng agent.
- `incomplete`: review chưa đủ scope/bằng chứng, không phải chấp nhận.
- `accepted_docs`: nội dung trong scope đạt, không còn finding chặn; có thể còn `runtime_pending` được định danh. Muốn chuyển topic tiếp theo phải ghi phép thử, phụ thuộc và điều kiện chạy lại; chưa gọi topic hoàn thành.
- `accepted`: nội dung đạt và bằng chứng runtime bắt buộc của scope đủ. Đây là trạng thái review topic, không tự chuyển mọi file thành `review_status: verified` hoặc chứng minh người học đã hiểu.

Chỉ điền `last_verified` khi khẳng định quan trọng của **file đó** đã đối chiếu đủ theo rule. Không cho qua P0/P1 hoặc tiêu chí bắt buộc bằng điểm trung bình; không dùng `runtime_pending` cho phần có thể sửa ngay trong repository. Khi chưa có môi trường triển khai đại diện, việc review tài liệu có thể hoàn tất còn SLO của hệ thống vẫn chờ nghiệm thu riêng.

### Mẫu giao việc cho agent độc lập

```text
Bạn là reviewer độc lập cho topic <Txx/tên>, chỉ đọc và review, không sửa file.
Đọc docs/rule.md, docs/learning_framework.md, docs/contributing.md và roadmap topic.
Scope/inventory: <đường dẫn>; manifest SHA-256: <đường dẫn>.
Nguồn và bằng chứng/lệnh lab: <đường dẫn>; giới hạn môi trường đã biết: <mô tả>.
Review từng file và I01–I16; tự kiểm chứng các khẳng định quan trọng/điểm lỗi,
thử bài Feynman và tình huống, tìm phản ví dụ, kiểm tra canonical/điều hướng.
Nêu findings P0/P1/P2 với vị trí, rule, bằng chứng, tác động và hướng sửa.
Ghi rõ coverage đã đọc, điều chưa kiểm chứng, lệnh thật đã chạy và kết quả.
Kết luận changes_requested/incomplete/accepted_docs/accepted theo hướng dẫn.
Không coi tóm tắt của tác giả, số heading, số nguồn hoặc build pass là chứng minh.
Không spawn thêm agent và không thao tác production.
```

